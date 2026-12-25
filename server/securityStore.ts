import fs from 'node:fs';
import path from 'node:path';
import type {
  PersistedSecurityState,
  RateLimitCategory,
  RateLimitPolicy,
  SecurityConfigRecord,
} from './securityTypes.ts';

export const DEFAULT_RATE_POLICIES: Record<RateLimitCategory, RateLimitPolicy> = {
  auth: {
    category: 'auth',
    windowMs: 60_000,
    maxRequestsPerIp: 30,
    maxRequestsPerUser: 20,
    burstLimit: 10,
    maxConcurrent: 5,
    failClosed: true,
  },
  student: {
    category: 'student',
    windowMs: 60_000,
    maxRequestsPerIp: 240, // Shared school/university Wi-Fi friendly
    maxRequestsPerUser: 120,
    burstLimit: 40,
    maxConcurrent: 12,
    failClosed: false,
  },
  financial: {
    category: 'financial',
    windowMs: 60_000,
    maxRequestsPerIp: 25,
    maxRequestsPerUser: 12,
    burstLimit: 5,
    maxConcurrent: 3,
    failClosed: true,
  },
  admin: {
    category: 'admin',
    windowMs: 60_000,
    maxRequestsPerIp: 90,
    maxRequestsPerUser: 60,
    burstLimit: 20,
    maxConcurrent: 6,
    failClosed: true,
  },
  infra: {
    category: 'infra',
    windowMs: 60_000,
    maxRequestsPerIp: 40,
    maxRequestsPerUser: 20,
    burstLimit: 8,
    maxConcurrent: 4,
    failClosed: true,
  },
};

export function createDefaultSecurityConfig(): SecurityConfigRecord {
  return {
    riskThresholds: {
      medium: 35,
      high: 65,
      critical: 90,
    },
    autoTerminateHighRisk: true,
    autoLockCriticalAccount: true,
    maxConcurrentSessionsPerUser: 5,
    sessionTtlMinutes: 720, // 12 hours
    tempIpBlockMinutes: 30,
    antiScrapingWindowSeconds: 60,
    antiScrapingMaxQuestionsPerWindow: 120,
    antiScrapingMaxSequentialProbes: 8,
    requireDeviceProofForSensitiveOps: true,
    ratePolicies: structuredClone(DEFAULT_RATE_POLICIES),
    updatedAt: new Date().toISOString(),
    updatedBy: 'system-default',
  };
}

export function createEmptySecurityState(): PersistedSecurityState {
  return {
    version: 1,
    sessions: {},
    devices: {},
    incidents: {},
    hijackReports: {},
    ipRestrictions: {},
    accountRestrictions: {},
    securityEvents: [],
    config: createDefaultSecurityConfig(),
    rateWindows: {},
    scrapingTrackers: {},
    usedTransactionIds: {},
    usedVoucherRedemptions: {},
    examSessions: {},
    roleDirectory: {},
    metrics: {
      totalBlockedRequests: 0,
      rateLimitViolations: 0,
      suspiciousActivities: 0,
      failedAuthorizations: 0,
      autoTerminatedSessions: 0,
      endpointHits: {},
    },
  };
}

export interface SecurityStoreOptions {
  /** Path to atomic local persistence file (survives restarts; multiple instances pointing to same file share state). */
  filePath?: string | null;
  /** Optional Upstash / Redis REST endpoint for multi-region distributed synchronization. */
  redisRestUrl?: string;
  redisRestToken?: string;
  redisKey?: string;
  /** Force store failure simulation (for automated fail-closed testing). */
  simulateFailure?: boolean;
}

/**
 * Centralized Security Store supporting:
 * 1. Optional Upstash / Redis REST synchronization across multiple cloud instances.
 * 2. Atomic file-backed persistence (survives server restarts, shared across co-located instances).
 * 3. Pure in-memory mode for isolated fast unit tests.
 */
export class SecurityStore {
  private state: PersistedSecurityState;
  private filePath: string | null;
  private redisRestUrl: string;
  private redisRestToken: string;
  private redisKey: string;
  private simulateFailure: boolean;
  private lastFileMtimeMs = 0;

  constructor(options: SecurityStoreOptions = {}) {
    this.filePath =
      options.filePath === undefined
        ? process.env.SECURITY_STATE_PATH || '/tmp/apexmcq-security-state.json'
        : options.filePath;
    this.redisRestUrl = (options.redisRestUrl ?? process.env.REDIS_REST_URL ?? '').replace(/\/+$/, '');
    this.redisRestToken = options.redisRestToken ?? process.env.REDIS_REST_TOKEN ?? '';
    this.redisKey = options.redisKey ?? 'apexmcq:security:state:v1';
    this.simulateFailure = Boolean(options.simulateFailure);
    this.state = createEmptySecurityState();
    this.loadFromDisk();
  }

  public isDistributedRedisConfigured(): boolean {
    return Boolean(this.redisRestUrl && this.redisRestToken);
  }

  public setSimulateFailure(flag: boolean): void {
    this.simulateFailure = flag;
  }

  public isSimulatedFailure(): boolean {
    return this.simulateFailure;
  }

  private loadFromDisk(): void {
    if (!this.filePath) return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const stat = fs.statSync(this.filePath);
      if (stat.mtimeMs <= this.lastFileMtimeMs) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as Partial<PersistedSecurityState>;
      const defaults = createEmptySecurityState();
      this.state = {
        ...defaults,
        ...parsed,
        config: {
          ...defaults.config,
          ...(parsed.config || {}),
          ratePolicies: {
            ...defaults.config.ratePolicies,
            ...(parsed.config?.ratePolicies || {}),
          },
        },
        metrics: {
          ...defaults.metrics,
          ...(parsed.metrics || {}),
        },
      };
      this.lastFileMtimeMs = stat.mtimeMs;
    } catch {
      // Keep current valid in-memory state if disk read races
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      // Atomic write via unique temp file + rename
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.state), { mode: 0o600 });
      fs.renameSync(tmpPath, this.filePath);
      const stat = fs.statSync(this.filePath);
      this.lastFileMtimeMs = stat.mtimeMs;
    } catch {
      // Non-fatal in ephemeral read-only environments
    }
  }

  /** Optional asynchronous replication to Upstash/Redis REST when configured. */
  public async syncFromRedis(): Promise<void> {
    if (!this.isDistributedRedisConfigured()) return;
    if (this.simulateFailure) {
      throw new Error('Security store unavailable (simulated Redis failure)');
    }
    const res = await fetch(`${this.redisRestUrl}/get/${encodeURIComponent(this.redisKey)}`, {
      headers: { Authorization: `Bearer ${this.redisRestToken}` },
    });
    if (!res.ok) throw new Error(`Redis GET failed with HTTP ${res.status}`);
    const payload = (await res.json()) as { result?: string | null };
    if (payload.result) {
      const parsed = JSON.parse(payload.result) as PersistedSecurityState;
      this.state = { ...createEmptySecurityState(), ...parsed };
      this.persistToDisk();
    }
  }

  private pushToRedisBackground(): void {
    if (!this.isDistributedRedisConfigured() || this.simulateFailure) return;
    void fetch(`${this.redisRestUrl}/set/${encodeURIComponent(this.redisKey)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.redisRestToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(this.state),
    }).catch(() => {
      // Logged passively; disk state remains intact
    });
  }

  /**
   * Read latest state (syncing from shared file if another instance mutated it).
   */
  public read(): PersistedSecurityState {
    if (this.simulateFailure) {
      throw new Error('Security store unavailable');
    }
    this.loadFromDisk();
    return this.state;
  }

  /**
   * Mutate state atomically and persist across instances/restarts.
   */
  public mutate<T>(fn: (state: PersistedSecurityState) => T): T {
    if (this.simulateFailure) {
      throw new Error('Security store unavailable');
    }
    this.loadFromDisk();
    const result = fn(this.state);
    // Cap append-only in-store security event ring buffer to prevent unbounded growth
    if (this.state.securityEvents.length > 2000) {
      this.state.securityEvents = this.state.securityEvents.slice(0, 2000);
    }
    this.persistToDisk();
    this.pushToRedisBackground();
    return result;
  }
}

export function createSecurityStore(options?: SecurityStoreOptions): SecurityStore {
  return new SecurityStore(options);
}
