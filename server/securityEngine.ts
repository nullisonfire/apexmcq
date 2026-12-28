import crypto from 'node:crypto';
import type { Request } from 'express';
import type { SecurityStore } from './securityStore.ts';
import type {
  AccountRestrictionRecord,
  DeviceRecord,
  DeviceSignals,
  IpRestrictionRecord,
  RiskLevel,
  SecurityConfigRecord,
  SecurityEventRecord,
  SecurityEventType,
  SecurityIncident,
  SessionHijackReport,
  SessionRecord,
} from './securityTypes.ts';

const RUNTIME_SIGNING_SECRET =
  process.env.SESSION_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const REDACTED_KEYS = new Set([
  'authorization',
  'token',
  'idtoken',
  'password',
  'secret',
  'apikey',
  'api_key',
  'gemini_api_key',
  'smtp_pass',
  'cookie',
  'set-cookie',
  'privatekey',
  'reporttoken',
]);

export function hmacHash(value: string): string {
  return crypto.createHmac('sha256', RUNTIME_SIGNING_SECRET).update(value).digest('hex');
}

export function generateSecureId(prefix: string, bytes = 12): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
}

export function sanitizeMetadata(
  raw?: Record<string, unknown>
): Record<string, string | number | boolean> | undefined {
  if (!raw) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    const lk = k.toLowerCase();
    if (REDACTED_KEYS.has(lk) || lk.includes('token') || lk.includes('secret') || lk.includes('password')) {
      continue;
    }
    if (typeof v === 'string') {
      out[k] = v.slice(0, 240);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Strips prototype-pollution keys (__proto__, constructor, prototype) recursively.
 */
export function hasPrototypePollutionKeys(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasPrototypePollutionKeys(item));
  }
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasPrototypePollutionKeys((obj as Record<string, unknown>)[key])) {
      return true;
    }
  }
  return false;
}

const GOOGLE_INFRA_PROXY_IPV4_CIDRS: readonly string[] = [
  // Google Cloud Load Balancer / Health Check & GFE Proxies
  '35.190.0.0/15',
  '130.211.0.0/22',
  // Google Cloud Global External HTTP(S) Load Balancer / Serverless NEG VIP ranges
  '34.8.0.0/16',
  '34.36.0.0/16',
  '34.49.0.0/16',
  '34.54.0.0/16',
  '34.96.0.0/20',
  '34.98.64.0/18',
  '34.102.128.0/17',
  '34.107.128.0/17',
  '34.110.128.0/17',
  '34.111.0.0/16',
  '34.117.0.0/16',
  '34.120.0.0/16',
  '34.127.192.0/18',
  '34.149.0.0/16',
  '34.160.0.0/16',
  '35.186.192.0/18',
  '35.201.64.0/18',
  '35.227.192.0/18',
  '35.241.0.0/17',
  '35.244.128.0/17',
  // Google Front End (GFE) & Google Infrastructure Edge ranges (goog.json, non-VM)
  '64.233.160.0/19',
  '66.102.0.0/20',
  '66.249.64.0/19',
  '72.14.192.0/18',
  '74.125.0.0/16',
  '108.177.0.0/17',
  '142.250.0.0/15',
  '172.217.0.0/16',
  '173.194.0.0/16',
  '209.85.128.0/17',
  '216.58.192.0/19',
  '216.239.32.0/19',
];

const GOOGLE_INFRA_PROXY_IPV6_PREFIXES: readonly string[] = [
  '2600:1901:',
  '2001:4860:4',
  '2001:4860:7',
  '2607:f8b0:4',
  '2a00:1450:4',
  '2404:6800:4',
  '2800:3f0:4',
  '2c0f:fb50:4',
];

function isInternalProxyIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean || clean === 'unknown') return true;
  if (clean === '127.0.0.1' || clean === '::1' || clean === '::' || clean.startsWith('127.') || clean.startsWith('0.')) {
    return true;
  }
  if (clean.startsWith('10.') || clean.startsWith('192.168.') || clean.startsWith('169.254.')) return true;
  if (clean.startsWith('172.')) {
    const second = Number(clean.split('.')[1]);
    if (!Number.isNaN(second) && second >= 16 && second <= 31) return true;
  }
  // RFC 6598 Shared Address Space (100.64.0.0/10) — used by Cloud Run/Envoy/mesh load balancers
  if (clean.startsWith('100.')) {
    const second = Number(clean.split('.')[1]);
    if (!Number.isNaN(second) && second >= 64 && second <= 127) return true;
  }
  if (clean.includes(':')) {
    if (/^fe[89ab][0-9a-f]:/.test(clean) || /^f[cd][0-9a-f]{2}:/.test(clean)) return true;
  }
  return false;
}

function isGoogleInfraProxyIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean || clean === 'unknown') return false;

  const extraCidrs = (process.env.TRUSTED_PROXY_CIDRS || '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);

  if (clean.includes(':')) {
    if (GOOGLE_INFRA_PROXY_IPV6_PREFIXES.some((prefix) => clean.startsWith(prefix))) {
      return true;
    }
    return extraCidrs.some((cidr) => !cidr.includes('/') && clean === cidr.toLowerCase());
  }

  for (const cidr of GOOGLE_INFRA_PROXY_IPV4_CIDRS) {
    if (ipMatchesTarget(clean, cidr)) return true;
  }
  for (const cidr of extraCidrs) {
    if (ipMatchesTarget(clean, cidr)) return true;
  }
  return false;
}

function normalizeCandidateIp(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (cleaned.startsWith('[') && cleaned.includes(']')) {
    cleaned = cleaned.slice(1, cleaned.indexOf(']'));
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.slice(0, cleaned.lastIndexOf(':'));
  }
  if (cleaned.toLowerCase().startsWith('::ffff:')) {
    cleaned = cleaned.slice(7);
  }
  if (cleaned === '::1') return '127.0.0.1';
  if (!cleaned) return 'unknown';
  if (ipv4ToInt(cleaned) !== null) return cleaned;
  if (cleaned.includes(':') && /^[0-9a-fA-F:]+$/.test(cleaned)) return cleaned.toLowerCase();
  return 'unknown';
}

function parseForwardedHeader(header: string | string[] | undefined): string[] {
  const combined = Array.isArray(header) ? header.join(',') : header;
  if (typeof combined !== 'string' || !combined.trim()) return [];
  const matches = Array.from(combined.matchAll(/for=("[^"]+"|[^;,\s]+)/gi));
  return matches
    .map((m) => normalizeCandidateIp(m[1] || ''))
    .filter((ip) => ip !== 'unknown');
}

function parseCommaIpList(header: string | string[] | undefined): string[] {
  const combined = Array.isArray(header) ? header.join(',') : header;
  if (typeof combined !== 'string' || !combined.trim()) return [];
  return combined
    .split(',')
    .map((part) => normalizeCandidateIp(part))
    .filter((ip) => ip !== 'unknown');
}

function selectClientFromChain(
  chain: string[],
  hops: number,
  stripGoogleInfra: boolean
): string | null {
  if (chain.length === 0) return null;
  let idx = Math.max(0, chain.length - hops);
  while (
    idx > 0 &&
    (isInternalProxyIp(chain[idx]) || (stripGoogleInfra && isGoogleInfraProxyIp(chain[idx])))
  ) {
    idx -= 1;
  }
  return chain[idx] || null;
}

/**
 * Strict Trusted-Proxy IP Resolution.
 * - Strictly respects explicit `trustedProxyHops` when provided (including 0 for direct connections/tests).
 * - Automatically recognizes Google Cloud Run / Google Front End (`K_SERVICE`, `CLOUD_RUN_JOB`,
 *   `x-cloud-trace-context`, or internal peer with forwarded headers) and strips both internal proxy hops
 *   (e.g. Cloud Run sandbox `169.254.169.126`, loopback, RFC1918, CGNAT) and trailing Google Cloud Load Balancer /
 *   GFE infrastructure hops while reading right-to-left so attacker-prepended X-Forwarded-For values are ignored.
 * - Never settles for an internal proxy IP from `X-Forwarded-For` without checking `Forwarded` (RFC 7239),
 *   Google/Envoy/CDN single-IP proxy headers, and `X-Original-Forwarded-For`.
 */
export function resolveClientIp(req: Request, trustedProxyHops?: number): string {
  const socketIp = normalizeCandidateIp(req.socket?.remoteAddress || req.ip || 'unknown');

  const isManagedCloudProxy = Boolean(
    process.env.K_SERVICE ||
      process.env.CLOUD_RUN_JOB ||
      req.headers['x-cloud-trace-context'] ||
      (isInternalProxyIp(socketIp) &&
        Boolean(req.headers['x-forwarded-proto'] || req.headers['forwarded'] || req.headers['x-forwarded-for']))
  );

  let hops: number;
  if (typeof trustedProxyHops === 'number') {
    hops = trustedProxyHops;
  } else {
    const envHopsRaw = (process.env.TRUSTED_PROXY_HOPS ?? '').trim();
    if (envHopsRaw !== '') {
      const parsed = Number(envHopsRaw);
      hops = Number.isFinite(parsed) ? parsed : 0;
    } else {
      hops = isManagedCloudProxy ? 1 : 0;
    }
  }

  if (hops <= 0) {
    return socketIp;
  }

  const stripGoogleInfra = isManagedCloudProxy && typeof trustedProxyHops !== 'number';
  const isInfraOrInternal = (ip: string): boolean =>
    isInternalProxyIp(ip) || (stripGoogleInfra && isGoogleInfraProxyIp(ip));

  // Explicit Cloudflare mode when TRUSTED_CF_PROXY=true
  if (process.env.TRUSTED_CF_PROXY === 'true') {
    for (const h of [req.headers['cf-connecting-ip'], req.headers['true-client-ip']]) {
      const cfIps = parseCommaIpList(h);
      const picked = selectClientFromChain(cfIps, 1, stripGoogleInfra);
      if (picked && !isInternalProxyIp(picked)) {
        return picked;
      }
    }
  }

  let fallbackIp: string | null = null;

  // 1. Primary chain: X-Forwarded-For (walked right-to-left to ignore attacker-prepended values)
  const xffParts = parseCommaIpList(req.headers['x-forwarded-for']);
  const xffPicked = selectClientFromChain(xffParts, hops, stripGoogleInfra);
  if (xffPicked) {
    if (!isInfraOrInternal(xffPicked)) {
      return xffPicked;
    }
    fallbackIp = xffPicked;
  }

  // 2. RFC 7239 Forwarded header (used by Google Cloud Run / GFE / Envoy)
  const forwardedParts = parseForwardedHeader(req.headers['forwarded']);
  const forwardedPicked = selectClientFromChain(forwardedParts, hops, stripGoogleInfra);
  if (forwardedPicked) {
    if (!isInfraOrInternal(forwardedPicked)) {
      return forwardedPicked;
    }
    if (!fallbackIp || (isInternalProxyIp(fallbackIp) && !isInternalProxyIp(forwardedPicked))) {
      fallbackIp = forwardedPicked;
    }
  }

  // 3. Google Cloud / Envoy trusted edge headers (set/overwritten by GFE / Cloud Run Envoy)
  for (const trustedEdgeHeader of [
    req.headers['x-appengine-user-ip'],
    req.headers['x-envoy-external-address'],
    req.headers['x-original-forwarded-for'],
  ]) {
    const edgeParts = parseCommaIpList(trustedEdgeHeader);
    const edgePicked = selectClientFromChain(edgeParts, 1, stripGoogleInfra);
    if (edgePicked && !isInfraOrInternal(edgePicked)) {
      return edgePicked;
    }
  }

  // 4. CDN / upstream reverse-proxy headers — ONLY consulted when XFF & Forwarded only yielded internal proxy IPs
  //    (e.g., nginx appended local 169.254.169.126 after upstream proxy stripped XFF), preventing direct spoofing.
  if (!fallbackIp || isInternalProxyIp(fallbackIp)) {
    for (const upstreamHeader of [
      req.headers['fastly-client-ip'],
      req.headers['cf-connecting-ip'],
      req.headers['true-client-ip'],
      req.headers['x-client-ip'],
      req.headers['x-real-ip'],
    ]) {
      const candidates = parseCommaIpList(upstreamHeader);
      const candidate = selectClientFromChain(candidates, 1, stripGoogleInfra);
      if (candidate && !isInfraOrInternal(candidate)) {
        return candidate;
      }
    }
  }

  return fallbackIp || socketIp;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = ((num << 8) | n) >>> 0;
  }
  return num;
}

export function isValidIpOrCidr(target: string): { valid: boolean; isCidr: boolean } {
  const trimmed = target.trim();
  if (!trimmed || trimmed.length > 64) return { valid: false, isCidr: false };

  if (trimmed.includes('/')) {
    const [ipPart, prefixStr] = trimmed.split('/');
    if (!ipPart || !prefixStr || !/^\d{1,2}$/.test(prefixStr)) {
      return { valid: false, isCidr: false };
    }
    const prefix = Number(prefixStr);
    if (ipv4ToInt(ipPart) === null || prefix < 8 || prefix > 32) {
      return { valid: false, isCidr: false };
    }
    return { valid: true, isCidr: true };
  }

  if (ipv4ToInt(trimmed) !== null) {
    return { valid: true, isCidr: false };
  }

  // Basic IPv6 literal check
  if (/^[0-9a-fA-F:]+$/.test(trimmed) && trimmed.includes(':')) {
    return { valid: true, isCidr: false };
  }

  return { valid: false, isCidr: false };
}

export function ipMatchesTarget(ip: string, target: string): boolean {
  const cleanIp = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const cleanTarget = target.trim();

  if (!cleanTarget.includes('/')) {
    return cleanIp === cleanTarget;
  }

  const [network, prefixStr] = cleanTarget.split('/');
  const ipNum = ipv4ToInt(cleanIp);
  const netNum = ipv4ToInt(network);
  const prefix = Number(prefixStr);
  if (ipNum === null || netNum === null || Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

/**
 * Parses User-Agent into family + version + OS so routine minor browser updates
 * (e.g., Chrome 124 -> 125) are NEVER treated as a hijack or permanent ban.
 */
export function parseDeviceSignals(
  userAgent: string,
  extra?: { platform?: string; language?: string; timezone?: string }
): DeviceSignals {
  const ua = (userAgent || 'Unknown').slice(0, 320);

  let browserFamily = 'Unknown';
  let browserVersion = '0';

  const edg = ua.match(/Edg\/([\d.]+)/);
  const opr = ua.match(/OPR\/([\d.]+)/);
  const firefox = ua.match(/Firefox\/([\d.]+)/);
  const chrome = ua.match(/Chrome\/([\d.]+)/);
  const safari = ua.match(/Version\/([\d.]+).*Safari/);

  if (edg) {
    browserFamily = 'Edge';
    browserVersion = edg[1];
  } else if (opr) {
    browserFamily = 'Opera';
    browserVersion = opr[1];
  } else if (firefox) {
    browserFamily = 'Firefox';
    browserVersion = firefox[1];
  } else if (chrome) {
    browserFamily = 'Chrome';
    browserVersion = chrome[1];
  } else if (safari) {
    browserFamily = 'Safari';
    browserVersion = safari[1];
  } else if (/curl/i.test(ua)) {
    browserFamily = 'curl';
    browserVersion = 'cli';
  } else if (/python|scrapy|httpclient|axios|node-fetch/i.test(ua)) {
    browserFamily = 'ScriptedClient';
    browserVersion = 'auto';
  }

  let osFamily = 'Unknown';
  if (/Windows NT/i.test(ua)) osFamily = 'Windows';
  else if (/Android/i.test(ua)) osFamily = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) osFamily = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) osFamily = 'macOS';
  else if (/Linux/i.test(ua)) osFamily = 'Linux';

  return {
    userAgent: ua,
    browserFamily,
    browserVersion,
    osFamily,
    platform: (extra?.platform || osFamily).slice(0, 64),
    language: (extra?.language || 'en-US').slice(0, 32),
    timezone: (extra?.timezone || 'UTC').slice(0, 64),
  };
}

/**
 * Verifies WebCrypto ECDSA P-256 Proof-of-Possession signature for a bound device.
 * Signed message format: `${timestampMs}.${method}.${path}.${sessionId}`
 */
export function verifyDeviceProofSignature(params: {
  publicKeyJwk: JsonWebKey;
  signatureBase64: string;
  timestampMs: number;
  method: string;
  path: string;
  sessionId: string;
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  const now = params.nowMs ?? Date.now();
  if (!Number.isFinite(params.timestampMs) || Math.abs(now - params.timestampMs) > 5 * 60 * 1000) {
    return { valid: false, reason: 'Signature timestamp outside allowed replay window (±5m).' };
  }

  try {
    const publicKey = crypto.createPublicKey({ key: params.publicKeyJwk as crypto.JsonWebKey, format: 'jwk' });
    const message = Buffer.from(
      `${params.timestampMs}.${params.method.toUpperCase()}.${params.path}.${params.sessionId}`,
      'utf8'
    );
    const sigBuf = Buffer.from(params.signatureBase64, 'base64');

    // WebCrypto ECDSA produces IEEE P1363 (raw r||s, 64 bytes for P-256); Node verify also accepts DER.
    const verifiedP1363 = crypto.verify(
      'sha256',
      message,
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
    if (verifiedP1363) return { valid: true };

    const verifiedDer = crypto.verify(
      'sha256',
      message,
      { key: publicKey, dsaEncoding: 'der' },
      sigBuf
    );
    return verifiedDer ? { valid: true } : { valid: false, reason: 'Invalid cryptographic device signature.' };
  } catch {
    return { valid: false, reason: 'Malformed device public key or signature.' };
  }
}

export function classifyRiskLevel(score: number, cfg: SecurityConfigRecord): RiskLevel {
  if (score >= cfg.riskThresholds.critical) return 'critical';
  if (score >= cfg.riskThresholds.high) return 'high';
  if (score >= cfg.riskThresholds.medium) return 'medium';
  return 'low';
}

export class SecurityEngine {
  private store: SecurityStore;

  constructor(store: SecurityStore) {
    this.store = store;
  }

  public logEvent(params: {
    correlationId: string;
    actorUid?: string;
    actorEmail?: string;
    ip: string;
    endpoint: string;
    method: string;
    eventType: SecurityEventType;
    severity: RiskLevel;
    actionTaken: string;
    metadata?: Record<string, unknown>;
  }): SecurityEventRecord {
    const rec: SecurityEventRecord = {
      id: generateSecureId('sevt', 8),
      correlationId: params.correlationId,
      timestamp: new Date().toISOString(),
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      ip: params.ip,
      endpoint: params.endpoint.slice(0, 160),
      method: params.method.toUpperCase(),
      eventType: params.eventType,
      severity: params.severity,
      actionTaken: params.actionTaken.slice(0, 200),
      metadata: sanitizeMetadata(params.metadata),
    };

    try {
      this.store.mutate((state) => {
        state.securityEvents.unshift(rec);
        if (params.severity === 'high' || params.severity === 'critical') {
          state.metrics.suspiciousActivities += 1;
        }
        if (params.eventType === 'authorization_denied' || params.eventType === 'auth_failed') {
          state.metrics.failedAuthorizations += 1;
        }
      });
    } catch {
      // Do not crash request flow if event logging fails while store is simulated down
    }
    return rec;
  }

  /**
   * Checks IP allowlist (takes precedence) then active non-expired IP/CIDR blocks.
   */
  public checkIpRestriction(ip: string): {
    blocked: boolean;
    allowlisted: boolean;
    rule?: IpRestrictionRecord;
  } {
    const state = this.store.read();
    const now = Date.now();
    const activeRules = Object.values(state.ipRestrictions).filter((r) => {
      if (!r.active) return false;
      if (r.expiresAt && Date.parse(r.expiresAt) <= now) return false;
      return true;
    });

    const allowRule = activeRules.find((r) => r.kind === 'allow' && ipMatchesTarget(ip, r.target));
    if (allowRule) {
      return { blocked: false, allowlisted: true, rule: allowRule };
    }

    const blockRule = activeRules.find((r) => r.kind === 'block' && ipMatchesTarget(ip, r.target));
    if (blockRule) {
      return { blocked: true, allowlisted: false, rule: blockRule };
    }

    return { blocked: false, allowlisted: false };
  }

  public addIpRestriction(params: {
    target: string;
    kind: 'block' | 'allow';
    reason: string;
    durationMinutes?: number | null; // null = permanent (explicit admin choice only)
    sourceIncidentId?: string;
    createdBy: string;
    createdByEmail: string;
    adminNotes?: string;
  }): IpRestrictionRecord {
    const validation = isValidIpOrCidr(params.target);
    if (!validation.valid) {
      throw new Error('Invalid IP address or CIDR range (IPv4 CIDR must be between /8 and /32).');
    }

    const nowIso = new Date().toISOString();
    const expiresAt =
      params.durationMinutes && params.durationMinutes > 0
        ? new Date(Date.now() + params.durationMinutes * 60_000).toISOString()
        : null;

    const record: IpRestrictionRecord = {
      id: generateSecureId('ipr', 8),
      target: params.target.trim(),
      kind: params.kind,
      isCidr: validation.isCidr,
      reason: params.reason.trim().slice(0, 300),
      sourceIncidentId: params.sourceIncidentId,
      createdBy: params.createdBy,
      createdByEmail: params.createdByEmail,
      adminNotes: params.adminNotes?.trim().slice(0, 500),
      active: true,
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.store.mutate((state) => {
      state.ipRestrictions[record.id] = record;
    });
    return record;
  }

  public removeIpRestriction(id: string, actorUid: string): IpRestrictionRecord | null {
    return this.store.mutate((state) => {
      const rule = state.ipRestrictions[id];
      if (!rule) return null;
      rule.active = false;
      rule.removedAt = new Date().toISOString();
      rule.removedBy = actorUid;
      rule.updatedAt = rule.removedAt;
      return rule;
    });
  }

  /**
   * Establishes a server-controlled, device-bound session after Firebase ID token verification.
   */
  public establishSession(params: {
    userId: string;
    userEmail: string;
    role: 'root' | 'admin' | 'student';
    permissions: string[];
    deviceId: string;
    publicKeyJwk: JsonWebKey;
    ip: string;
    userAgent: string;
    platform?: string;
    language?: string;
    timezone?: string;
    authMethod?: string;
    isReauth?: boolean;
    correlationId: string;
  }): {
    allowed: boolean;
    errorCode?: string;
    error?: string;
    session?: SessionRecord;
    isNewDevice?: boolean;
    requiresStepUp?: boolean;
  } {
    const deviceIdHash = hmacHash(`${params.userId}:${params.deviceId}`);
    const rawDeviceIdHash = hmacHash(params.deviceId);
    const signals = parseDeviceSignals(params.userAgent, {
      platform: params.platform,
      language: params.language,
      timezone: params.timezone,
    });
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    return this.store.mutate((state) => {
      // 1. Check blocked account restriction
      const acct = state.accountRestrictions[params.userId];
      if (acct && acct.restricted && (!acct.expiresAt || Date.parse(acct.expiresAt) > now)) {
        // Root accounts can never be permanently locked out by automated checks
        if (params.role !== 'root') {
          state.metrics.totalBlockedRequests += 1;
          return {
            allowed: false,
            errorCode: 'ACCOUNT_RESTRICTED',
            error: `Account temporarily restricted: ${acct.reason}`,
          };
        }
      }

      // 2. Check if this exact device binding (or raw device identifier) is blocked
      const existingDevice = state.devices[deviceIdHash];
      const rawDeviceBlocked = Object.values(state.devices).some(
        (d) => d.blocked && d.rawDeviceIdHash && d.rawDeviceIdHash === rawDeviceIdHash
      );
      if ((existingDevice && existingDevice.blocked) || rawDeviceBlocked) {
        state.metrics.totalBlockedRequests += 1;
        return {
          allowed: false,
          errorCode: 'DEVICE_BLOCKED',
          error: 'This device has been restricted due to a confirmed security incident.',
        };
      }

      const userDevices = Object.values(state.devices).filter((d) => d.userId === params.userId);
      const isNewDevice = !existingDevice;
      const hasPriorTrustedDevices = userDevices.some((d) => d.verified && !d.blocked);

      // Register or update device
      const deviceRec: DeviceRecord = existingDevice
        ? {
            ...existingDevice,
            rawDeviceIdHash,
            publicKeyJwk: params.publicKeyJwk,
            signals,
            lastSeenIp: params.ip,
            lastActiveAt: nowIso,
            verified: existingDevice.verified || Boolean(params.isReauth),
          }
        : {
            deviceIdHash,
            rawDeviceIdHash,
            userId: params.userId,
            publicKeyJwk: params.publicKeyJwk,
            label: `${signals.browserFamily} on ${signals.osFamily}`,
            signals,
            verified: !hasPriorTrustedDevices || Boolean(params.isReauth),
            blocked: false,
            firstSeenIp: params.ip,
            lastSeenIp: params.ip,
            createdAt: nowIso,
            lastActiveAt: nowIso,
          };

      state.devices[deviceIdHash] = deviceRec;

      // Enforce max concurrent active sessions per user (evict oldest active session)
      const activeUserSessions = Object.values(state.sessions)
        .filter((s) => s.userId === params.userId && s.status === 'active')
        .sort((a, b) => Date.parse(a.lastActiveAt) - Date.parse(b.lastActiveAt));

      while (activeUserSessions.length >= state.config.maxConcurrentSessionsPerUser) {
        const oldest = activeUserSessions.shift();
        if (oldest) {
          oldest.status = 'revoked';
          oldest.revokedReason = 'Evicted by maximum concurrent session policy';
        }
      }

      // New device login from a different IP when user already has trusted devices -> Medium risk step-up flag
      const knownIps = new Set(userDevices.map((d) => d.lastSeenIp));
      // A previously unseen browser/device key is a meaningful signal even when the
      // network IP is familiar (shared Wi-Fi and VPNs make IP-only checks unreliable).
      const suspiciousNewDevice =
        isNewDevice &&
        hasPriorTrustedDevices &&
        !params.isReauth;

      const sessionId = generateSecureId('sess', 16);
      const expiresAt = new Date(now + state.config.sessionTtlMinutes * 60_000).toISOString();

      const session: SessionRecord = {
        sessionId,
        sessionHash: hmacHash(sessionId),
        userId: params.userId,
        userEmail: params.userEmail,
        role: params.role,
        permissions: params.permissions,
        deviceIdHash,
        authMethod: params.authMethod || 'google.com',
        initialIp: params.ip,
        lastIp: params.ip,
        ipHistory: [{ ip: params.ip, at: nowIso }],
        uaHistory: [{ ua: signals.userAgent, browserFamily: signals.browserFamily, at: nowIso }],
        signals,
        status: 'active',
        riskScore: suspiciousNewDevice ? state.config.riskThresholds.medium : 0,
        requiresStepUp: suspiciousNewDevice,
        createdAt: nowIso,
        lastActiveAt: nowIso,
        expiresAt,
      };

      state.sessions[sessionId] = session;

      // Update role directory cache for server-side RBAC enforcement
      state.roleDirectory[params.userId] = {
        role: params.role,
        permissions: params.permissions,
        suspended: false,
        updatedAt: nowIso,
      };

      return {
        allowed: true,
        session,
        isNewDevice,
        requiresStepUp: suspiciousNewDevice,
      };
    });
  }

  /**
   * Validates session existence, ownership, expiration, revocation, cryptographic device proof,
   * and fingerprint/IP/UA drift with risk scoring and automatic high-confidence hijack termination.
   */
  public verifyBoundSession(params: {
    sessionId: string;
    userId: string;
    userEmail: string;
    deviceIdHeader?: string;
    deviceSigHeader?: string;
    sigTsHeader?: string;
    ip: string;
    userAgent: string;
    method: string;
    path: string;
    correlationId: string;
    requireCryptoProof?: boolean;
  }): {
    valid: boolean;
    statusCode: number;
    errorCode?: string;
    error?: string;
    session?: SessionRecord;
    incident?: SecurityIncident;
    oneTimeReportToken?: string;
    riskLevel?: RiskLevel;
  } {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const observedSignals = parseDeviceSignals(params.userAgent);

    return this.store.mutate((state) => {
      const session = state.sessions[params.sessionId];
      if (!session) {
        return {
          valid: false,
          statusCode: 401,
          errorCode: 'SESSION_NOT_FOUND',
          error: 'Session not found. Please sign in again.',
        };
      }

      // Cross-account session confusion guard
      if (session.userId !== params.userId) {
        state.metrics.totalBlockedRequests += 1;
        state.metrics.failedAuthorizations += 1;
        return {
          valid: false,
          statusCode: 403,
          errorCode: 'SESSION_OWNER_MISMATCH',
          error: 'Session does not belong to the authenticated account.',
        };
      }

      if (session.status === 'compromised') {
        state.metrics.totalBlockedRequests += 1;
        const existingInc = Object.values(state.incidents).find(
          (i) => i.sessionId === session.sessionId
        );
        return {
          valid: false,
          statusCode: 401,
          errorCode: 'SESSION_COMPROMISED',
          error: 'This session was automatically terminated due to suspected hijacking.',
          incident: existingInc,
        };
      }

      if (session.status === 'revoked') {
        state.metrics.totalBlockedRequests += 1;
        return {
          valid: false,
          statusCode: 401,
          errorCode: 'SESSION_REVOKED',
          error: 'This session has been revoked. Please sign in again.',
        };
      }

      if (Date.parse(session.expiresAt) <= now) {
        session.status = 'expired';
        return {
          valid: false,
          statusCode: 401,
          errorCode: 'SESSION_EXPIRED',
          error: 'Session expired. Please sign in again.',
        };
      }

      // Account restriction check
      const acct = state.accountRestrictions[params.userId];
      if (
        acct &&
        acct.restricted &&
        (!acct.expiresAt || Date.parse(acct.expiresAt) > now) &&
        session.role !== 'root'
      ) {
        state.metrics.totalBlockedRequests += 1;
        return {
          valid: false,
          statusCode: 403,
          errorCode: 'ACCOUNT_RESTRICTED',
          error: `Account access restricted: ${acct.reason}`,
        };
      }

      const device = state.devices[session.deviceIdHash];
      if (!device || device.blocked) {
        session.status = 'revoked';
        session.revokedReason = 'Bound device is blocked';
        state.metrics.totalBlockedRequests += 1;
        return {
          valid: false,
          statusCode: 403,
          errorCode: 'DEVICE_BLOCKED',
          error: 'Device binding is restricted.',
        };
      }

      // Compute multi-signal risk score for this request
      let deltaRisk = 0;
      const reasons: string[] = [];

      // Signal 1: Cryptographic Device Binding Proof (Strongest Proof-of-Possession Signal)
      const expectedDeviceHash = params.deviceIdHeader
        ? hmacHash(`${params.userId}:${params.deviceIdHeader}`)
        : '';

      if (!params.deviceIdHeader || expectedDeviceHash !== session.deviceIdHash) {
        deltaRisk += 75;
        reasons.push('Session presented from an unregistered or mismatched device identifier');
      } else if (params.requireCryptoProof !== false) {
        if (!params.deviceSigHeader || !params.sigTsHeader) {
          deltaRisk += 70;
          reasons.push('Missing cryptographic Proof-of-Possession device signature');
        } else {
          const sigCheck = verifyDeviceProofSignature({
            publicKeyJwk: device.publicKeyJwk,
            signatureBase64: params.deviceSigHeader,
            timestampMs: Number(params.sigTsHeader),
            method: params.method,
            path: params.path,
            sessionId: session.sessionId,
            nowMs: now,
          });
          if (!sigCheck.valid) {
            deltaRisk += 75;
            reasons.push(sigCheck.reason || 'Cryptographic device proof verification failed');
          }
        }
      }

      // Signal 2: User-Agent & Browser/OS Family comparison
      // Routine browser version updates (same family & same OS) add only +5 low-risk informational score
      const uaChanged = observedSignals.userAgent !== session.signals.userAgent;
      const browserFamilyChanged =
        observedSignals.browserFamily !== session.signals.browserFamily &&
        observedSignals.browserFamily !== 'Unknown' &&
        session.signals.browserFamily !== 'Unknown';
      const osFamilyChanged =
        observedSignals.osFamily !== session.signals.osFamily &&
        observedSignals.osFamily !== 'Unknown' &&
        session.signals.osFamily !== 'Unknown';

      if (browserFamilyChanged || osFamilyChanged) {
        deltaRisk += 35;
        reasons.push(
          `Browser/OS mismatch (expected ${session.signals.browserFamily}/${session.signals.osFamily}, observed ${observedSignals.browserFamily}/${observedSignals.osFamily})`
        );
      } else if (uaChanged) {
        // Minor browser update -> safe, track in history without locking out
        deltaRisk += 5;
      }

      // Signal 3: IP Address change
      // Auto-heal stale internal-proxy IPs (e.g. 169.254.169.126 recorded before proxy resolution) without false risk
      const upgradedFromInternalProxy = isInternalProxyIp(session.lastIp) && !isInternalProxyIp(params.ip);
      if (upgradedFromInternalProxy) {
        if (isInternalProxyIp(session.initialIp)) {
          session.initialIp = params.ip;
        }
        if (isInternalProxyIp(device.firstSeenIp)) {
          device.firstSeenIp = params.ip;
        }
        session.lastIp = params.ip;
      }

      const ipChanged = params.ip !== session.lastIp;
      if (ipChanged) {
        // Standalone IP change (e.g., mobile network switch) = low/moderate risk (+15), NOT an auto-ban
        deltaRisk += 15;
        if (session.ipHistory[session.ipHistory.length - 1]?.ip !== params.ip) {
          session.ipHistory.push({ ip: params.ip, at: nowIso });
          if (session.ipHistory.length > 20) session.ipHistory.shift();
        }
      }

      if (uaChanged && session.uaHistory[session.uaHistory.length - 1]?.ua !== observedSignals.userAgent) {
        session.uaHistory.push({
          ua: observedSignals.userAgent,
          browserFamily: observedSignals.browserFamily,
          at: nowIso,
        });
        if (session.uaHistory.length > 20) session.uaHistory.shift();
      }

      const nextScore = Math.min(100, Math.max(deltaRisk, deltaRisk > 20 ? session.riskScore + deltaRisk : deltaRisk));
      session.riskScore = nextScore;
      const riskLevel = classifyRiskLevel(nextScore, state.config);

      // HIGH / CRITICAL RISK -> Automatic Session Compromise Termination
      if (
        (riskLevel === 'high' || riskLevel === 'critical') &&
        state.config.autoTerminateHighRisk
      ) {
        session.status = 'compromised';
        session.revokedReason = reasons.join('; ') || 'High-confidence session compromise detected';
        state.metrics.totalBlockedRequests += 1;
        state.metrics.autoTerminatedSessions += 1;
        state.metrics.suspiciousActivities += 1;

        const oneTimeReportToken = generateSecureId('rpttok', 16);
        const incident: SecurityIncident = {
          id: generateSecureId('inc', 8),
          userId: session.userId,
          userEmail: session.userEmail,
          sessionId: session.sessionId,
          deviceIdHash: session.deviceIdHash,
          suspiciousRawDeviceHash: params.deviceIdHeader ? hmacHash(params.deviceIdHeader) : undefined,
          suspiciousIp: params.ip,
          suspiciousUserAgent: observedSignals.userAgent,
          suspiciousDeviceInfo: `${observedSignals.browserFamily} ${observedSignals.browserVersion} on ${observedSignals.osFamily}`,
          approximateLocation: isInternalProxyIp(params.ip) ? 'Internal / Local Proxy' : 'External Network (IP Logged)',
          reason: reasons.join(' · ') || 'Anomalous session reuse detected',
          riskLevel,
          riskScore: nextScore,
          sessionTerminated: true,
          status: 'open',
          reportTokenHash: hmacHash(oneTimeReportToken),
          reportTokenUsed: false,
          signalsSnapshot: {
            expectedBrowser: `${session.signals.browserFamily} ${session.signals.browserVersion}`,
            expectedOs: session.signals.osFamily,
            expectedIp: session.initialIp,
            observedBrowser: `${observedSignals.browserFamily} ${observedSignals.browserVersion}`,
            observedOs: observedSignals.osFamily,
            observedIp: params.ip,
          },
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        state.incidents[incident.id] = incident;

        // CRITICAL -> Revoke ALL active sessions + temporarily lock sensitive ops
        if (riskLevel === 'critical' && state.config.autoLockCriticalAccount && session.role !== 'root') {
          for (const s of Object.values(state.sessions)) {
            if (s.userId === session.userId && s.status === 'active') {
              s.status = 'revoked';
              s.revokedReason = `Revoked due to critical incident ${incident.id}`;
            }
          }
          state.accountRestrictions[session.userId] = {
            userId: session.userId,
            email: session.userEmail,
            restricted: false, // Keep account reachable for fresh re-auth & reporting
            lockSensitiveOps: true,
            reason: `Critical session compromise detected (${incident.id})`,
            riskScore: nextScore,
            expiresAt: new Date(now + 30 * 60_000).toISOString(),
            sourceIncidentId: incident.id,
            updatedBy: 'automated-threat-engine',
            updatedAt: nowIso,
          };
        }

        state.securityEvents.unshift({
          id: generateSecureId('sevt', 8),
          correlationId: params.correlationId,
          timestamp: nowIso,
          actorUid: session.userId,
          actorEmail: session.userEmail,
          ip: params.ip,
          endpoint: params.path,
          method: params.method,
          eventType: 'session_hijack_detected',
          severity: riskLevel,
          actionTaken: 'Session automatically terminated and incident created',
          metadata: {
            incidentId: incident.id,
            riskScore: nextScore,
            reason: incident.reason.slice(0, 180),
          },
        });

        return {
          valid: false,
          statusCode: 401,
          errorCode: 'SESSION_COMPROMISED',
          error: 'Suspicious session activity detected. Session has been automatically terminated.',
          incident,
          oneTimeReportToken,
          riskLevel,
        };
      }

      // Legitimate request (or low/medium drift): update last active metadata
      session.lastIp = params.ip;
      session.lastActiveAt = nowIso;
      if (riskLevel === 'medium') {
        session.requiresStepUp = true;
      }
      device.lastSeenIp = params.ip;
      device.lastActiveAt = nowIso;

      // Log IP or UA drift for forensic history when non-trivial
      if (ipChanged || browserFamilyChanged) {
        state.securityEvents.unshift({
          id: generateSecureId('sevt', 8),
          correlationId: params.correlationId,
          timestamp: nowIso,
          actorUid: session.userId,
          actorEmail: session.userEmail,
          ip: params.ip,
          endpoint: params.path,
          method: params.method,
          eventType: browserFamilyChanged ? 'ua_change_detected' : 'ip_drift_detected',
          severity: riskLevel,
          actionTaken: riskLevel === 'medium' ? 'Flagged for step-up verification' : 'Monitored',
          metadata: {
            riskScore: nextScore,
            browserFamily: observedSignals.browserFamily,
          },
        });
      }

      return {
        valid: true,
        statusCode: 200,
        session,
        riskLevel,
      };
    });
  }

  public revokeSession(sessionId: string, userId: string, isPrivileged: boolean, reason: string): boolean {
    return this.store.mutate((state) => {
      const session = state.sessions[sessionId];
      if (!session) return false;
      if (!isPrivileged && session.userId !== userId) return false;
      session.status = 'revoked';
      session.revokedReason = reason;
      return true;
    });
  }

  public revokeAllOtherSessions(userId: string, keepSessionId?: string): number {
    return this.store.mutate((state) => {
      let count = 0;
      for (const s of Object.values(state.sessions)) {
        if (s.userId === userId && s.status === 'active' && s.sessionId !== keepSessionId) {
          s.status = 'revoked';
          s.revokedReason = 'User signed out of all other devices';
          count += 1;
        }
      }
      return count;
    });
  }

  /**
   * Allows a student/user to permanently remove an earlier (non-current) session from their
   * Active & Recent Sessions list to keep their dashboard clean while preserving forensic reports.
   */
  public deleteUserSession(
    sessionId: string,
    userId: string,
    currentSessionId?: string
  ): { ok: boolean; statusCode: number; error?: string; previousStatus?: string } {
    return this.store.mutate((state) => {
      const session = state.sessions[sessionId];
      if (!session || session.userId !== userId) {
        return { ok: false, statusCode: 404, error: 'Session not found or not owned by your account.' };
      }
      if (currentSessionId && session.sessionId === currentSessionId) {
        return {
          ok: false,
          statusCode: 400,
          error: 'You cannot delete your active current session. Sign out instead.',
        };
      }
      const previousStatus = session.status;
      delete state.sessions[sessionId];
      return { ok: true, statusCode: 200, previousStatus };
    });
  }

  /**
   * Bulk removes earlier non-current sessions for the calling user.
   */
  public clearNonCurrentUserSessions(
    userId: string,
    currentSessionId?: string,
    onlyInactive = false
  ): number {
    return this.store.mutate((state) => {
      let removed = 0;
      for (const [id, session] of Object.entries(state.sessions)) {
        if (session.userId !== userId) continue;
        if (currentSessionId && id === currentSessionId) continue;
        if (onlyInactive && session.status === 'active') continue;
        delete state.sessions[id];
        removed += 1;
      }
      return removed;
    });
  }

  /**
   * Root-only full security store reset while preserving the active Root caller's session & role.
   */
  public resetPlatformSecurityState(params: {
    rootUid: string;
    rootEmail: string;
    keepSessionId?: string;
    correlationId: string;
    ip: string;
  }): { clearedSessions: number; clearedIncidents: number; clearedReports: number; clearedIpRules: number } {
    return this.store.mutate((state) => {
      const clearedSessions = Object.keys(state.sessions).length;
      const clearedIncidents = Object.keys(state.incidents).length;
      const clearedReports = Object.keys(state.hijackReports).length;
      const clearedIpRules = Object.keys(state.ipRestrictions).length;

      const preservedSession = params.keepSessionId ? state.sessions[params.keepSessionId] : undefined;
      const preservedDevice = preservedSession ? state.devices[preservedSession.deviceIdHash] : undefined;
      const preservedRole = state.roleDirectory[params.rootUid] || {
        role: 'root' as const,
        permissions: [],
        suspended: false,
        updatedAt: new Date().toISOString(),
      };

      state.sessions = preservedSession ? { [preservedSession.sessionId]: preservedSession } : {};
      state.devices = preservedDevice ? { [preservedDevice.deviceIdHash]: preservedDevice } : {};
      state.incidents = {};
      state.hijackReports = {};
      state.ipRestrictions = {};
      state.accountRestrictions = {};
      state.rateWindows = {};
      state.scrapingTrackers = {};
      state.usedTransactionIds = {};
      state.usedVoucherRedemptions = {};
      state.examSessions = {};
      state.roleDirectory = { [params.rootUid]: preservedRole };
      state.metrics = {
        totalBlockedRequests: 0,
        rateLimitViolations: 0,
        suspiciousActivities: 0,
        failedAuthorizations: 0,
        autoTerminatedSessions: 0,
        endpointHits: {},
      };
      state.securityEvents = [
        {
          id: generateSecureId('sevt', 8),
          correlationId: params.correlationId,
          timestamp: new Date().toISOString(),
          actorUid: params.rootUid,
          actorEmail: params.rootEmail,
          ip: params.ip,
          endpoint: '/api/root/platform/reset',
          method: 'POST',
          eventType: 'security_config_updated',
          severity: 'high',
          actionTaken: 'Root executed full platform reset (security state cleared)',
          metadata: {
            clearedSessions,
            clearedIncidents,
            clearedReports,
            clearedIpRules,
          },
        },
      ];

      return { clearedSessions, clearedIncidents, clearedReports, clearedIpRules };
    });
  }

  /**
   * "This was me" — Requires fresh authentication (verified caller + new session).
   * Retains the original incident in the audit history and marks it acknowledged.
   */
  public acknowledgeIncident(params: {
    incidentId: string;
    userId: string;
    correlationId: string;
    ip: string;
  }): { ok: boolean; error?: string; incident?: SecurityIncident } {
    return this.store.mutate((state) => {
      const inc = state.incidents[params.incidentId];
      if (!inc || inc.userId !== params.userId) {
        return { ok: false, error: 'Security incident not found for this account.' };
      }
      const nowIso = new Date().toISOString();
      inc.status = 'acknowledged';
      inc.acknowledgedAt = nowIso;
      inc.updatedAt = nowIso;

      // Lift temporary sensitive-op lock on verified reauthentication
      const acct = state.accountRestrictions[params.userId];
      if (acct && acct.sourceIncidentId === inc.id) {
        acct.lockSensitiveOps = false;
        acct.updatedBy = `user-reauth:${params.userId}`;
        acct.updatedAt = nowIso;
      }

      state.securityEvents.unshift({
        id: generateSecureId('sevt', 8),
        correlationId: params.correlationId,
        timestamp: nowIso,
        actorUid: params.userId,
        actorEmail: inc.userEmail,
        ip: params.ip,
        endpoint: '/api/security/incidents/acknowledge',
        method: 'POST',
        eventType: 'incident_acknowledged',
        severity: 'low',
        actionTaken: 'User confirmed activity via fresh reauthentication; incident retained for audit',
        metadata: { incidentId: inc.id },
      });

      return { ok: true, incident: inc };
    });
  }

  /**
   * "Report this activity" — Creates an immutable forensic SessionHijackReport.
   * Accepts EITHER an authenticated account owner OR a valid one-time incident-scoped report token
   * (so a user whose session was revoked can still report safely without altering forensic evidence).
   */
  public submitHijackReport(params: {
    incidentId: string;
    reporterUid?: string;
    reporterName?: string;
    reporterEmail?: string;
    oneTimeReportToken?: string;
    correlationId: string;
    ip: string;
  }): { ok: boolean; statusCode: number; error?: string; report?: SessionHijackReport } {
    return this.store.mutate((state) => {
      const inc = state.incidents[params.incidentId];
      if (!inc) {
        return { ok: false, statusCode: 404, error: 'Security incident not found.' };
      }

      const ownerAuthorized = Boolean(params.reporterUid && params.reporterUid === inc.userId);
      const tokenAuthorized = Boolean(
        params.oneTimeReportToken &&
          inc.reportTokenHash &&
          !inc.reportTokenUsed &&
          hmacHash(params.oneTimeReportToken) === inc.reportTokenHash
      );

      if (!ownerAuthorized && !tokenAuthorized) {
        return {
          ok: false,
          statusCode: 403,
          error: 'Unauthorized to submit a report for this incident.',
        };
      }

      // Prevent duplicate report tampering for same incident
      const existing = Object.values(state.hijackReports).find((r) => r.incidentId === inc.id);
      if (existing) {
        return { ok: true, statusCode: 200, report: existing };
      }

      const session = state.sessions[inc.sessionId];
      const nowIso = new Date().toISOString();

      // Lock forensic evidence strictly from server-side session & incident records (never client body!)
      const report: SessionHijackReport = {
        id: generateSecureId('hjr', 8),
        incidentId: inc.id,
        reporterUid: inc.userId,
        reporterName: (params.reporterName || inc.userEmail.split('@')[0] || 'Student').slice(0, 120),
        reporterEmail: inc.userEmail,
        affectedAccountUid: inc.userId,
        affectedAccountEmail: inc.userEmail,
        suspiciousIp: inc.suspiciousIp,
        userAgent: inc.suspiciousUserAgent,
        deviceInfo: inc.suspiciousDeviceInfo,
        deviceIdHash: inc.deviceIdHash,
        suspiciousRawDeviceHash: inc.suspiciousRawDeviceHash,
        sessionId: inc.sessionId,
        detectionReason: inc.reason,
        riskScore: inc.riskScore,
        riskLevel: inc.riskLevel,
        enforcementStatus: 'pending',
        forensicSnapshot: {
          originalSessionCreatedAt: session?.createdAt || inc.createdAt,
          expectedDeviceIdHash: session?.deviceIdHash || inc.deviceIdHash,
          expectedSignals: session?.signals || parseDeviceSignals('Unknown'),
          ipHistory: session ? [...session.ipHistory] : [{ ip: inc.suspiciousIp, at: inc.createdAt }],
          uaHistory: session ? [...session.uaHistory] : [],
          suspiciousIp: inc.suspiciousIp,
          suspiciousUserAgent: inc.suspiciousUserAgent,
          evidenceLockedAt: nowIso,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      state.hijackReports[report.id] = report;
      inc.status = 'reported';
      if (tokenAuthorized) inc.reportTokenUsed = true;
      inc.updatedAt = nowIso;

      state.securityEvents.unshift({
        id: generateSecureId('sevt', 8),
        correlationId: params.correlationId,
        timestamp: nowIso,
        actorUid: inc.userId,
        actorEmail: inc.userEmail,
        ip: params.ip,
        endpoint: '/api/security/incidents/report',
        method: 'POST',
        eventType: 'hijack_report_submitted',
        severity: 'high',
        actionTaken: `Formal hijack report ${report.id} filed with locked forensic evidence`,
        metadata: { reportId: report.id, incidentId: inc.id, suspiciousIp: inc.suspiciousIp },
      });

      return { ok: true, statusCode: 201, report };
    });
  }

  /**
   * Admin Action A: Dismiss Report (preserves forensic snapshot and audit trail; never hard deletes).
   */
  public dismissHijackReport(params: {
    reportId: string;
    adminUid: string;
    adminEmail: string;
    notes: string;
    correlationId: string;
    ip: string;
  }): SessionHijackReport | null {
    return this.store.mutate((state) => {
      const report = state.hijackReports[params.reportId];
      if (!report) return null;
      const nowIso = new Date().toISOString();
      report.enforcementStatus = 'dismissed';
      report.adminNotes = params.notes.trim().slice(0, 500) || 'Dismissed after review';
      report.reviewedBy = params.adminUid;
      report.reviewedByEmail = params.adminEmail;
      report.reviewedAt = nowIso;
      report.updatedAt = nowIso;

      const inc = state.incidents[report.incidentId];
      if (inc) {
        inc.status = 'resolved';
        inc.updatedAt = nowIso;
      }

      state.securityEvents.unshift({
        id: generateSecureId('sevt', 8),
        correlationId: params.correlationId,
        timestamp: nowIso,
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        ip: params.ip,
        endpoint: `/api/admin/security/hijack-reports/${report.id}/dismiss`,
        method: 'POST',
        eventType: 'hijack_report_dismissed',
        severity: 'low',
        actionTaken: `Report ${report.id} dismissed (forensic evidence preserved)`,
        metadata: { reportId: report.id, notes: report.adminNotes.slice(0, 120) },
      });

      return report;
    });
  }

  /**
   * Admin Action B: Guarded Block / Restrict Source.
   * Never creates a User-Agent-only ban. Requires explicit confirmation for CIDR blocks.
   */
  public blockReportSource(params: {
    reportId: string;
    adminUid: string;
    adminEmail: string;
    reason: string;
    blockExactIp: boolean;
    cidrRange?: string;
    cidrConfirmed?: boolean;
    blockDevice: boolean;
    revokeAllUserSessions: boolean;
    durationMinutes: number;
    correlationId: string;
    ip: string;
  }): { ok: boolean; error?: string; report?: SessionHijackReport; ipRestriction?: IpRestrictionRecord } {
    if (!params.reason.trim()) {
      return { ok: false, error: 'An administrative reason is required before applying a restriction.' };
    }
    if (params.cidrRange && !params.cidrConfirmed) {
      return {
        ok: false,
        error: 'Explicit shared-network confirmation is required before blocking a CIDR range.',
      };
    }

    return this.store.mutate((state) => {
      const report = state.hijackReports[params.reportId];
      if (!report) return { ok: false, error: 'Hijack report not found.' };
      const nowIso = new Date().toISOString();

      // 1. Revoke implicated session
      const implicatedSession = state.sessions[report.sessionId];
      if (implicatedSession) {
        implicatedSession.status = 'compromised';
        implicatedSession.revokedReason = `Confirmed hijack report ${report.id}`;
      }

      // 2. Optionally revoke all active sessions for affected account
      if (params.revokeAllUserSessions) {
        for (const s of Object.values(state.sessions)) {
          if (s.userId === report.affectedAccountUid && s.status === 'active') {
            s.status = 'revoked';
            s.revokedReason = `Fresh authentication required after report ${report.id}`;
          }
        }
      }

      // 3. Optionally block implicated device binding (target attacker device when distinct from victim's legitimate device)
      if (params.blockDevice) {
        const victimDev = state.devices[report.deviceIdHash];
        const attackerRawHash = report.suspiciousRawDeviceHash;
        let blockedDistinctAttacker = false;

        if (attackerRawHash && victimDev?.rawDeviceIdHash && attackerRawHash !== victimDev.rawDeviceIdHash) {
          for (const d of Object.values(state.devices)) {
            if (d.rawDeviceIdHash === attackerRawHash) {
              d.blocked = true;
              d.blockedReason = params.reason.trim().slice(0, 240);
              d.blockedBy = params.adminEmail;
              d.blockedAt = nowIso;
              blockedDistinctAttacker = true;
            }
          }
          if (!blockedDistinctAttacker) {
            const syntheticKey = `blocked_${attackerRawHash.slice(0, 24)}`;
            state.devices[syntheticKey] = {
              deviceIdHash: syntheticKey,
              rawDeviceIdHash: attackerRawHash,
              userId: 'suspicious-source',
              publicKeyJwk: { kty: 'EC' },
              label: report.deviceInfo,
              signals: parseDeviceSignals(report.userAgent),
              verified: false,
              blocked: true,
              blockedReason: params.reason.trim().slice(0, 240),
              blockedBy: params.adminEmail,
              blockedAt: nowIso,
              firstSeenIp: report.suspiciousIp,
              lastSeenIp: report.suspiciousIp,
              createdAt: nowIso,
              lastActiveAt: nowIso,
            };
            blockedDistinctAttacker = true;
          }
        }

        if (!blockedDistinctAttacker && victimDev) {
          victimDev.blocked = true;
          victimDev.blockedReason = params.reason.trim().slice(0, 240);
          victimDev.blockedBy = params.adminEmail;
          victimDev.blockedAt = nowIso;
        }
      }

      // 4. Configurable temporary IP or CIDR block
      let createdIpRule: IpRestrictionRecord | undefined;
      const targetIp = params.cidrRange?.trim() || (params.blockExactIp ? report.suspiciousIp : '');
      if (targetIp) {
        const val = isValidIpOrCidr(targetIp);
        if (!val.valid) {
          return { ok: false, error: 'Invalid IP or CIDR target specified.' };
        }
        const safeDuration = Math.max(5, Math.min(43_200, Number(params.durationMinutes) || 60));
        createdIpRule = {
          id: generateSecureId('ipr', 8),
          target: targetIp,
          kind: 'block',
          isCidr: val.isCidr,
          reason: `${params.reason.trim().slice(0, 240)} (Report ${report.id})`,
          sourceIncidentId: report.incidentId,
          createdBy: params.adminUid,
          createdByEmail: params.adminEmail,
          active: true,
          expiresAt: new Date(Date.now() + safeDuration * 60_000).toISOString(),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        state.ipRestrictions[createdIpRule.id] = createdIpRule;
      }

      report.enforcementStatus = 'blocked';
      report.adminNotes = params.reason.trim().slice(0, 500);
      report.reviewedBy = params.adminUid;
      report.reviewedByEmail = params.adminEmail;
      report.reviewedAt = nowIso;
      report.updatedAt = nowIso;

      const inc = state.incidents[report.incidentId];
      if (inc) {
        inc.status = 'resolved';
        inc.updatedAt = nowIso;
      }

      state.securityEvents.unshift({
        id: generateSecureId('sevt', 8),
        correlationId: params.correlationId,
        timestamp: nowIso,
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        ip: params.ip,
        endpoint: `/api/admin/security/hijack-reports/${report.id}/block`,
        method: 'POST',
        eventType: 'source_restricted',
        severity: 'high',
        actionTaken: `Confirmed hijack report ${report.id}; applied guarded source restrictions`,
        metadata: {
          reportId: report.id,
          blockedIp: createdIpRule?.target || 'none',
          blockDevice: params.blockDevice,
          revokeAllUserSessions: params.revokeAllUserSessions,
        },
      });

      return { ok: true, report, ipRestriction: createdIpRule };
    });
  }

  /**
   * Anti-Scraping Behavioral Analyzer:
   * Monitors question retrieval velocity, sequential ID probing, cross-chapter spread, and pagination depth.
   */
  public evaluateScrapingActivity(params: {
    principalKey: string;
    userId?: string;
    userEmail?: string;
    ip: string;
    questionIds?: string[];
    chapterIds?: string[];
    pageSize?: number;
    unauthorizedProbe?: boolean;
    examSessionLaunch?: boolean;
    correlationId: string;
  }): { blocked: boolean; riskScore: number; reason?: string } {
    const now = Date.now();
    return this.store.mutate((state) => {
      const cfg = state.config;
      const windowMs = cfg.antiScrapingWindowSeconds * 1000;
      const cutoff = now - windowMs;

      let tracker = state.scrapingTrackers[params.principalKey];
      if (!tracker) {
        tracker = { questionIds: [], unauthorizedProbes: [], paginationDepths: [] };
        state.scrapingTrackers[params.principalKey] = tracker;
      }

      tracker.questionIds = tracker.questionIds.filter((q) => q.at > cutoff);
      tracker.unauthorizedProbes = tracker.unauthorizedProbes.filter((t) => t > cutoff);
      tracker.paginationDepths = tracker.paginationDepths.slice(-20);

      if (params.questionIds) {
        for (let i = 0; i < params.questionIds.length; i += 1) {
          tracker.questionIds.push({
            id: params.questionIds[i],
            chapterId: params.chapterIds?.[i] || 'general',
            at: now,
          });
        }
      }

      if (params.unauthorizedProbe) {
        tracker.unauthorizedProbes.push(now);
      }
      if (typeof params.pageSize === 'number') {
        tracker.paginationDepths.push(params.pageSize);
      }

      let riskScore = 0;
      const reasons: string[] = [];

      // 1–2 & 4. Apply bulk velocity, sequential ID, and cross-chapter checks on query endpoints;
      // legitimate single-session exam launches ("ALL" questions in a subject/topic) must not trip false positives.
      if (!params.examSessionLaunch) {
        if (tracker.questionIds.length > cfg.antiScrapingMaxQuestionsPerWindow) {
          riskScore += 55;
          reasons.push(
            `Excessive question retrieval rate (${tracker.questionIds.length}/${cfg.antiScrapingMaxQuestionsPerWindow} in ${cfg.antiScrapingWindowSeconds}s)`
          );
        }

        const numericSuffixes = tracker.questionIds
          .slice(-15)
          .map((q) => {
            const m = q.id.match(/(\d+)$/);
            return m ? Number(m[1]) : null;
          })
          .filter((n): n is number => n !== null);
        let sequentialSteps = 0;
        for (let i = 1; i < numericSuffixes.length; i += 1) {
          if (numericSuffixes[i] === numericSuffixes[i - 1] + 1) {
            sequentialSteps += 1;
          }
        }
        if (sequentialSteps >= cfg.antiScrapingMaxSequentialProbes) {
          riskScore += 50;
          reasons.push(`Sequential question ID enumeration pattern detected (${sequentialSteps} consecutive probes)`);
        }

        const distinctChapters = new Set(tracker.questionIds.map((q) => q.chapterId)).size;
        if (distinctChapters >= 10 && tracker.questionIds.length >= 40) {
          riskScore += 35;
          reasons.push(`Unusual cross-chapter harvesting (${distinctChapters} distinct chapters)`);
        }
      }

      // 3. Repeated unauthorized resource probes (always enforced)
      if (tracker.unauthorizedProbes.length >= 5) {
        riskScore += 55;
        reasons.push(`Repeated unauthorized content probes (${tracker.unauthorizedProbes.length})`);
      }

      const blocked = riskScore >= cfg.riskThresholds.high;
      if (blocked) {
        state.metrics.totalBlockedRequests += 1;
        state.metrics.suspiciousActivities += 1;
        state.securityEvents.unshift({
          id: generateSecureId('sevt', 8),
          correlationId: params.correlationId,
          timestamp: new Date(now).toISOString(),
          actorUid: params.userId,
          actorEmail: params.userEmail,
          ip: params.ip,
          endpoint: '/api/questions',
          method: 'POST',
          eventType: 'anti_scraping_triggered',
          severity: riskScore >= cfg.riskThresholds.critical ? 'critical' : 'high',
          actionTaken: 'Blocked automated scraping burst',
          metadata: { riskScore, reason: reasons.join('; ').slice(0, 180) },
        });
      }

      return { blocked, riskScore, reason: reasons.join('; ') || undefined };
    });
  }

  /**
   * Emergency recovery helper for Root administrators: lifts IP/account/device restrictions.
   */
  public emergencyRecoverAccount(userId: string, rootUid: string, rootEmail: string, correlationId: string, ip: string): void {
    this.store.mutate((state) => {
      const nowIso = new Date().toISOString();
      const acct = state.accountRestrictions[userId];
      if (acct) {
        acct.restricted = false;
        acct.lockSensitiveOps = false;
        acct.updatedBy = rootEmail;
        acct.updatedAt = nowIso;
      }
      for (const dev of Object.values(state.devices)) {
        if (dev.userId === userId && dev.blocked) {
          dev.blocked = false;
          dev.blockedReason = undefined;
        }
      }
      state.securityEvents.unshift({
        id: generateSecureId('sevt', 8),
        correlationId,
        timestamp: nowIso,
        actorUid: rootUid,
        actorEmail: rootEmail,
        ip,
        endpoint: '/api/root/security/recover-account',
        method: 'POST',
        eventType: 'restriction_removed',
        severity: 'low',
        actionTaken: `Root lifted restrictions on account ${userId}`,
        metadata: { targetUserId: userId },
      });
    });
  }
}
