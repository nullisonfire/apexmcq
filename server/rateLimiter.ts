import type { SecurityStore } from './securityStore.ts';
import type { RateLimitCategory, RateLimitPolicy } from './securityTypes.ts';

export interface RateLimitCheckInput {
  category: RateLimitCategory;
  ip: string;
  userId?: string;
  routeKey: string;
  nowMs?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  statusCode: number;
  limit: number;
  remaining: number;
  resetSeconds: number;
  retryAfterSeconds: number;
  reason?: string;
  escalatedViolationCount?: number;
  shouldTempBanIp?: boolean;
  storeFailed?: boolean;
}

/**
 * Tracks active in-flight concurrent requests per (category, principal).
 */
export class ConcurrencyTracker {
  private active = new Map<string, number>();

  public acquire(key: string, maxConcurrent: number): boolean {
    const current = this.active.get(key) || 0;
    if (current >= maxConcurrent) {
      return false;
    }
    this.active.set(key, current + 1);
    return true;
  }

  public release(key: string): void {
    const current = this.active.get(key) || 0;
    if (current <= 1) {
      this.active.delete(key);
    } else {
      this.active.set(key, current - 1);
    }
  }

  public count(key: string): number {
    return this.active.get(key) || 0;
  }
}

export class RateLimiterService {
  private concurrency = new ConcurrencyTracker();
  private store: SecurityStore;

  constructor(store: SecurityStore) {
    this.store = store;
  }

  public acquireConcurrency(category: RateLimitCategory, principalKey: string): { acquired: boolean; maxConcurrent: number; release: () => void } {
    let maxConcurrent = 6;
    try {
      const state = this.store.read();
      maxConcurrent = state.config.ratePolicies[category]?.maxConcurrent ?? 6;
    } catch {
      maxConcurrent = 4;
    }
    const key = `${category}:${principalKey}`;
    const acquired = this.concurrency.acquire(key, maxConcurrent);
    return {
      acquired,
      maxConcurrent,
      release: () => {
        if (acquired) this.concurrency.release(key);
      },
    };
  }

  public check(input: RateLimitCheckInput): RateLimitDecision {
    const now = input.nowMs ?? Date.now();

    let policy: RateLimitPolicy;
    try {
      const state = this.store.read();
      policy = state.config.ratePolicies[input.category];
    } catch {
      // Deliberate store failure behavior: fail-closed for critical categories (auth, financial, admin, infra)
      const critical = input.category !== 'student';
      return {
        allowed: !critical,
        statusCode: critical ? 503 : 200,
        limit: 0,
        remaining: 0,
        resetSeconds: 30,
        retryAfterSeconds: 30,
        reason: critical
          ? 'Security rate-limit store temporarily unavailable; critical operation paused for safety.'
          : undefined,
        storeFailed: true,
      };
    }

    const windowMs = policy.windowMs;
    const burstWindowMs = Math.min(10_000, windowMs);

    try {
      return this.store.mutate((state) => {
        // Track endpoint hits
        if (!state.metrics.endpointHits[input.routeKey]) {
          state.metrics.endpointHits[input.routeKey] = { total: 0, violations: 0 };
        }
        state.metrics.endpointHits[input.routeKey].total += 1;

        // Shared Wi-Fi Protection:
        // Authenticated users are primarily governed by their per-user bucket for student operations,
        // while IP bucket applies a higher shared-network ceiling so students at a school/university aren't blocked.
        const checks: Array<{ bucketKey: string; max: number; burst: number; isIpBucket: boolean }> = [
          {
            bucketKey: `ip:${input.category}:${input.ip}`,
            max: policy.maxRequestsPerIp,
            burst: policy.burstLimit * (input.category === 'student' ? 2 : 1),
            isIpBucket: true,
          },
        ];

        if (input.userId) {
          checks.push({
            bucketKey: `usr:${input.category}:${input.userId}`,
            max: policy.maxRequestsPerUser,
            burst: policy.burstLimit,
            isIpBucket: false,
          });
        }

        let strictestRemaining = Number.MAX_SAFE_INTEGER;
        let strictestLimit = policy.maxRequestsPerIp;
        let resetSeconds = Math.ceil(windowMs / 1000);

        for (const item of checks) {
          let entry = state.rateWindows[item.bucketKey];
          if (!entry) {
            entry = { timestamps: [], violations: 0, cooldownUntil: 0 };
            state.rateWindows[item.bucketKey] = entry;
          }

          // Active cooldown check
          if (entry.cooldownUntil > now) {
            const retryAfterSeconds = Math.max(1, Math.ceil((entry.cooldownUntil - now) / 1000));
            state.metrics.rateLimitViolations += 1;
            state.metrics.totalBlockedRequests += 1;
            state.metrics.endpointHits[input.routeKey].violations += 1;
            return {
              allowed: false,
              statusCode: 429,
              limit: item.max,
              remaining: 0,
              resetSeconds: retryAfterSeconds,
              retryAfterSeconds,
              reason: 'Progressive rate-limit cooldown active. Please wait before retrying.',
              escalatedViolationCount: entry.violations,
              shouldTempBanIp: entry.violations >= 4 && item.isIpBucket,
            };
          }

          // Prune expired sliding-window timestamps
          const cutoff = now - windowMs;
          entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

          const burstCutoff = now - burstWindowMs;
          const burstCount = entry.timestamps.filter((ts) => ts > burstCutoff).length;

          const overWindow = entry.timestamps.length >= item.max;
          const overBurst = burstCount >= item.burst;

          if (overWindow || overBurst) {
            entry.violations += 1;
            // Progressive penalty ladder: 15s -> 45s -> 120s -> 300s
            const cooldownStepsSec = [15, 45, 120, 300];
            const stepSec = cooldownStepsSec[Math.min(entry.violations - 1, cooldownStepsSec.length - 1)];
            entry.cooldownUntil = now + stepSec * 1000;

            state.metrics.rateLimitViolations += 1;
            state.metrics.totalBlockedRequests += 1;
            state.metrics.endpointHits[input.routeKey].violations += 1;

            return {
              allowed: false,
              statusCode: 429,
              limit: item.max,
              remaining: 0,
              resetSeconds: stepSec,
              retryAfterSeconds: stepSec,
              reason: overBurst
                ? 'Request burst limit exceeded. Please slow down.'
                : 'Rate limit exceeded for this operation.',
              escalatedViolationCount: entry.violations,
              shouldTempBanIp: entry.violations >= 4 && item.isIpBucket,
            };
          }

          entry.timestamps.push(now);
          const rem = Math.max(0, item.max - entry.timestamps.length);
          if (rem < strictestRemaining) {
            strictestRemaining = rem;
            strictestLimit = item.max;
            const oldest = entry.timestamps[0] ?? now;
            resetSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
          }
        }

        // Periodic cleanup of stale buckets (> 10 min idle)
        if (Object.keys(state.rateWindows).length > 1500) {
          for (const [k, v] of Object.entries(state.rateWindows)) {
            const latest = v.timestamps[v.timestamps.length - 1] || 0;
            if (now - latest > 600_000 && v.cooldownUntil < now) {
              delete state.rateWindows[k];
            }
          }
        }

        return {
          allowed: true,
          statusCode: 200,
          limit: strictestLimit,
          remaining: strictestRemaining === Number.MAX_SAFE_INTEGER ? strictestLimit : strictestRemaining,
          resetSeconds,
          retryAfterSeconds: 0,
        };
      });
    } catch {
      const critical = policy.failClosed;
      return {
        allowed: !critical,
        statusCode: critical ? 503 : 200,
        limit: policy.maxRequestsPerIp,
        remaining: 0,
        resetSeconds: 30,
        retryAfterSeconds: 30,
        reason: critical
          ? 'Security rate-limit store error; critical endpoint rejected safely.'
          : undefined,
        storeFailed: true,
      };
    }
  }
}
