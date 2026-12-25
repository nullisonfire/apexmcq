export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type RateLimitCategory = 'auth' | 'student' | 'financial' | 'admin' | 'infra';

export type SecurityEventType =
  | 'auth_success'
  | 'auth_failed'
  | 'session_established'
  | 'session_refreshed'
  | 'session_revoked'
  | 'session_hijack_detected'
  | 'device_binding_mismatch'
  | 'new_device_login'
  | 'ip_drift_detected'
  | 'ua_change_detected'
  | 'rate_limit_exceeded'
  | 'progressive_penalty_applied'
  | 'concurrency_limit_exceeded'
  | 'ip_blocked_request'
  | 'anti_scraping_triggered'
  | 'authorization_denied'
  | 'financial_tamper_detected'
  | 'duplicate_txid_blocked'
  | 'voucher_abuse_blocked'
  | 'incident_acknowledged'
  | 'hijack_report_submitted'
  | 'hijack_report_inspected'
  | 'hijack_report_dismissed'
  | 'source_restricted'
  | 'restriction_removed'
  | 'security_config_updated'
  | 'suspicious_payload_blocked'
  | 'bot_challenge_required'
  | 'bot_challenge_failed';

export interface DeviceSignals {
  userAgent: string;
  browserFamily: string;
  browserVersion: string;
  osFamily: string;
  platform: string;
  language: string;
  timezone: string;
}

export interface DeviceRecord {
  deviceIdHash: string;
  rawDeviceIdHash?: string;
  userId: string;
  publicKeyJwk: JsonWebKey;
  label: string;
  signals: DeviceSignals;
  verified: boolean;
  blocked: boolean;
  blockedReason?: string;
  blockedBy?: string;
  blockedAt?: string;
  firstSeenIp: string;
  lastSeenIp: string;
  createdAt: string;
  lastActiveAt: string;
}

export interface SessionRecord {
  sessionId: string;
  sessionHash: string;
  userId: string;
  userEmail: string;
  role: 'root' | 'admin' | 'student';
  permissions: string[];
  deviceIdHash: string;
  authMethod: string;
  initialIp: string;
  lastIp: string;
  ipHistory: Array<{ ip: string; at: string }>;
  uaHistory: Array<{ ua: string; browserFamily: string; at: string }>;
  signals: DeviceSignals;
  status: 'active' | 'revoked' | 'compromised' | 'expired';
  revokedReason?: string;
  riskScore: number;
  requiresStepUp: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
}

export interface SecurityIncident {
  id: string;
  userId: string;
  userEmail: string;
  sessionId: string;
  deviceIdHash: string;
  suspiciousRawDeviceHash?: string;
  suspiciousIp: string;
  suspiciousUserAgent: string;
  suspiciousDeviceInfo: string;
  approximateLocation: string;
  reason: string;
  riskLevel: RiskLevel;
  riskScore: number;
  sessionTerminated: boolean;
  status: 'open' | 'acknowledged' | 'reported' | 'resolved';
  acknowledgedAt?: string;
  reportTokenHash?: string;
  reportTokenUsed?: boolean;
  signalsSnapshot: {
    expectedBrowser: string;
    expectedOs: string;
    expectedIp: string;
    observedBrowser: string;
    observedOs: string;
    observedIp: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface SessionHijackReport {
  id: string;
  incidentId: string;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  affectedAccountUid: string;
  affectedAccountEmail: string;
  suspiciousIp: string;
  userAgent: string;
  deviceInfo: string;
  deviceIdHash: string;
  suspiciousRawDeviceHash?: string;
  sessionId: string;
  detectionReason: string;
  riskScore: number;
  riskLevel: RiskLevel;
  enforcementStatus: 'pending' | 'investigating' | 'confirmed' | 'dismissed' | 'blocked';
  forensicSnapshot: {
    originalSessionCreatedAt: string;
    expectedDeviceIdHash: string;
    expectedSignals: DeviceSignals;
    ipHistory: Array<{ ip: string; at: string }>;
    uaHistory: Array<{ ua: string; browserFamily: string; at: string }>;
    suspiciousIp: string;
    suspiciousUserAgent: string;
    evidenceLockedAt: string;
  };
  adminNotes?: string;
  reviewedBy?: string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IpRestrictionRecord {
  id: string;
  target: string; // Exact IP or CIDR (e.g. 203.0.113.5 or 203.0.113.0/24)
  kind: 'block' | 'allow';
  isCidr: boolean;
  reason: string;
  sourceIncidentId?: string;
  createdBy: string;
  createdByEmail: string;
  adminNotes?: string;
  active: boolean;
  expiresAt?: string | null; // ISO string or null for explicit permanent
  createdAt: string;
  updatedAt: string;
  removedAt?: string;
  removedBy?: string;
}

export interface AccountRestrictionRecord {
  userId: string;
  email: string;
  restricted: boolean;
  lockSensitiveOps: boolean;
  reason: string;
  riskScore: number;
  expiresAt?: string | null;
  sourceIncidentId?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface SecurityEventRecord {
  id: string;
  correlationId: string;
  timestamp: string;
  actorUid?: string;
  actorEmail?: string;
  ip: string;
  endpoint: string;
  method: string;
  eventType: SecurityEventType;
  severity: RiskLevel;
  actionTaken: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface RateLimitPolicy {
  category: RateLimitCategory;
  windowMs: number;
  maxRequestsPerIp: number;
  maxRequestsPerUser: number;
  burstLimit: number;
  maxConcurrent: number;
  failClosed: boolean;
}

export interface SecurityConfigRecord {
  riskThresholds: {
    medium: number;
    high: number;
    critical: number;
  };
  autoTerminateHighRisk: boolean;
  autoLockCriticalAccount: boolean;
  maxConcurrentSessionsPerUser: number;
  sessionTtlMinutes: number;
  tempIpBlockMinutes: number;
  antiScrapingWindowSeconds: number;
  antiScrapingMaxQuestionsPerWindow: number;
  antiScrapingMaxSequentialProbes: number;
  requireDeviceProofForSensitiveOps: boolean;
  ratePolicies: Record<RateLimitCategory, RateLimitPolicy>;
  updatedAt: string;
  updatedBy: string;
}

export interface ExamServerSession {
  sessionId: string;
  userId: string;
  classId: string;
  subjectId: string;
  mode: 'practice' | 'exam';
  questionSnapshots: Array<{
    id: string;
    classId: string;
    subjectId: string;
    chapterId: string;
    questionText: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    marks: number;
    negativeMarks: number;
  }>;
  optionOrderMap: Record<string, number[]>;
  submitted: boolean;
  gradingResult?: unknown;
  createdAt: string;
  expiresAt: string;
}

export interface RateWindowEntry {
  timestamps: number[];
  violations: number;
  cooldownUntil: number;
}

export interface ScrapingTrackerEntry {
  questionIds: Array<{ id: string; chapterId: string; at: number }>;
  unauthorizedProbes: number[];
  paginationDepths: number[];
}

export interface PersistedSecurityState {
  version: number;
  sessions: Record<string, SessionRecord>;
  devices: Record<string, DeviceRecord>;
  incidents: Record<string, SecurityIncident>;
  hijackReports: Record<string, SessionHijackReport>;
  ipRestrictions: Record<string, IpRestrictionRecord>;
  accountRestrictions: Record<string, AccountRestrictionRecord>;
  securityEvents: SecurityEventRecord[];
  config: SecurityConfigRecord;
  rateWindows: Record<string, RateWindowEntry>;
  scrapingTrackers: Record<string, ScrapingTrackerEntry>;
  usedTransactionIds: Record<string, { orderNo: string; userId: string; recordedAt: string }>;
  usedVoucherRedemptions: Record<string, { count: number; byUser: Record<string, number> }>;
  examSessions: Record<string, ExamServerSession>;
  roleDirectory: Record<string, { role: 'root' | 'admin' | 'student'; permissions: string[]; suspended: boolean; updatedAt: string }>;
  metrics: {
    totalBlockedRequests: number;
    rateLimitViolations: number;
    suspiciousActivities: number;
    failedAuthorizations: number;
    autoTerminatedSessions: number;
    endpointHits: Record<string, { total: number; violations: number }>;
  };
}
