import { auth } from '../lib/firebase';
import {
  clearActiveSession,
  emitCompromisedSessionAlert,
  getClientDeviceMetadata,
  getOrCreateDeviceIdentity,
  getSignedSecurityHeaders,
  setActiveSessionId,
  type CompromisedSessionAlert,
} from '../lib/deviceSecurity';
import type {
  AccountRestrictionRecord,
  IpRestrictionRecord,
  RateLimitCategory,
  RateLimitPolicy,
  SecurityConfigRecord,
  SecurityEventRecord,
  SecurityIncident,
  SessionHijackReport,
} from '../../server/securityTypes';

export type {
  AccountRestrictionRecord,
  IpRestrictionRecord,
  RateLimitCategory,
  RateLimitPolicy,
  SecurityConfigRecord,
  SecurityEventRecord,
  SecurityIncident,
  SessionHijackReport,
};

export interface StudentSessionView {
  sessionId: string;
  status: 'active' | 'revoked' | 'compromised' | 'expired';
  revokedReason?: string;
  browserFamily: string;
  browserVersion: string;
  osFamily: string;
  initialIp: string;
  lastIp: string;
  riskScore: number;
  requiresStepUp: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface StudentDeviceView {
  deviceIdHash: string;
  label: string;
  browserFamily: string;
  osFamily: string;
  verified: boolean;
  blocked: boolean;
  firstSeenIp: string;
  lastSeenIp: string;
  createdAt: string;
  lastActiveAt: string;
}

export interface StudentReportSummary {
  id: string;
  incidentId: string;
  suspiciousIp: string;
  deviceInfo: string;
  detectionReason: string;
  enforcementStatus: SessionHijackReport['enforcementStatus'];
  createdAt: string;
}

export interface SecurityMePayload {
  sessions: StudentSessionView[];
  devices: StudentDeviceView[];
  incidents: Array<Omit<SecurityIncident, 'reportTokenHash'>>;
  reports: StudentReportSummary[];
  recentEvents: SecurityEventRecord[];
  accountRestriction: AccountRestrictionRecord | null;
}

export interface AdminHijackReportsPayload {
  reports: SessionHijackReport[];
  stats: {
    totalReports: number;
    pending: number;
    investigating: number;
    confirmed: number;
    dismissed: number;
    autoTerminatedSessions: number;
    blockedDevices: number;
    activeIpBlocks: number;
  };
}

export interface AdminHijackReportDetailPayload {
  report: SessionHijackReport;
  relatedEvents: SecurityEventRecord[];
  priorIncidentsSameIpOrDevice: Array<Omit<SecurityIncident, 'reportTokenHash'>>;
  currentAccountSessions: Array<{
    sessionId: string;
    status: string;
    lastIp: string;
    browserFamily: string;
    lastActiveAt: string;
  }>;
  activeRestrictions: IpRestrictionRecord[];
  deviceBlocked: boolean;
}

export interface RootSecurityOverviewPayload {
  overview: {
    totalBlockedRequests: number;
    rateLimitViolations: number;
    suspiciousActivities: number;
    failedAuthorizations: number;
    autoTerminatedSessions: number;
    activeBlockedIpCount: number;
    blockedDeviceCount: number;
    suspiciousAccountCount: number;
    openIncidentCount: number;
    totalHijackReports: number;
    distributedRedisConnected: boolean;
  };
  ipRestrictions: IpRestrictionRecord[];
  suspiciousAccounts: AccountRestrictionRecord[];
  openIncidents: Array<Omit<SecurityIncident, 'reportTokenHash'>>;
  recentEvents: SecurityEventRecord[];
  topAbusedEndpoints: Array<{ endpoint: string; total: number; violations: number }>;
  config: SecurityConfigRecord;
}

/**
 * Authenticated fetch wrapper that attaches Firebase Bearer token + WebCrypto device PoP headers
 * and intercepts SESSION_COMPROMISED responses to trigger the security interstitial.
 */
export async function secureApiFetch<T>(
  apiPath: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    skipAuth?: boolean;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (!options.skipAuth) {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const signedHeaders = await getSignedSecurityHeaders(method, apiPath);
    Object.assign(headers, signedHeaders);
  }

  const res = await fetch(apiPath, {
    method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { error: text || `Request failed (${res.status})` };
  }

  if (
    !res.ok &&
    (parsed.code === 'SESSION_COMPROMISED' ||
      parsed.code === 'SESSION_REVOKED' ||
      parsed.code === 'DEVICE_BLOCKED')
  ) {
    if (parsed.code === 'SESSION_COMPROMISED') {
      emitCompromisedSessionAlert(parsed as unknown as CompromisedSessionAlert);
    } else {
      clearActiveSession();
    }
  }

  if (!res.ok) {
    throw new Error(String(parsed.error || `Security request failed (${res.status})`));
  }

  return parsed as T;
}

export async function establishBoundDeviceSession(isReauth = false): Promise<{
  sessionId: string;
  expiresAt: string;
  isNewDevice: boolean;
  requiresStepUp: boolean;
} | null> {
  if (!auth.currentUser) return null;
  const identity = await getOrCreateDeviceIdentity();
  if (!identity) return null;

  const meta = getClientDeviceMetadata();
  const data = await secureApiFetch<{
    sessionId: string;
    expiresAt: string;
    isNewDevice: boolean;
    requiresStepUp: boolean;
  }>('/api/security/session/establish', {
    method: 'POST',
    body: {
      deviceId: identity.deviceId,
      publicKeyJwk: identity.publicKeyJwk,
      platform: meta.platform,
      language: meta.language,
      timezone: meta.timezone,
      isReauth,
    },
  });

  if (data.sessionId) {
    setActiveSessionId(data.sessionId);
  }
  return data;
}

export async function fetchMySecurityActivity(): Promise<SecurityMePayload> {
  return secureApiFetch<SecurityMePayload>('/api/security/me', { method: 'GET' });
}

export async function revokeMySession(sessionId: string): Promise<{ revoked: boolean }> {
  return secureApiFetch<{ revoked: boolean }>(
    `/api/security/sessions/${encodeURIComponent(sessionId)}/revoke`,
    { method: 'POST' }
  );
}

export async function revokeOtherSessions(): Promise<{ revokedCount: number }> {
  return secureApiFetch<{ revokedCount: number }>('/api/security/sessions/revoke-others', {
    method: 'POST',
  });
}

export async function deleteMySession(
  sessionId: string
): Promise<{ deleted: boolean; sessionId: string }> {
  return secureApiFetch<{ deleted: boolean; sessionId: string }>(
    `/api/security/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

export async function clearMyEarlierSessions(
  scope: 'inactive' | 'all_others' = 'inactive'
): Promise<{ deletedCount: number }> {
  return secureApiFetch<{ deletedCount: number }>(
    `/api/security/sessions?scope=${encodeURIComponent(scope)}`,
    { method: 'DELETE' }
  );
}

export async function acknowledgeSecurityIncident(
  incidentId: string
): Promise<{ acknowledged: boolean }> {
  return secureApiFetch<{ acknowledged: boolean }>(
    `/api/security/incidents/${encodeURIComponent(incidentId)}/acknowledge`,
    { method: 'POST' }
  );
}

export async function reportSecurityIncident(params: {
  incidentId: string;
  oneTimeReportToken?: string;
  reporterName?: string;
}): Promise<{ submitted: boolean; reportId: string; message: string }> {
  return secureApiFetch<{ submitted: boolean; reportId: string; message: string }>(
    `/api/security/incidents/${encodeURIComponent(params.incidentId)}/report`,
    {
      method: 'POST',
      skipAuth: Boolean(params.oneTimeReportToken && !auth.currentUser),
      body: {
        oneTimeReportToken: params.oneTimeReportToken,
        reporterName: params.reporterName,
      },
    }
  );
}

export async function fetchAdminHijackReports(filters?: {
  status?: string;
  ip?: string;
  userId?: string;
}): Promise<AdminHijackReportsPayload> {
  const qs = new URLSearchParams();
  if (filters?.status && filters.status !== 'all') qs.set('status', filters.status);
  if (filters?.ip) qs.set('ip', filters.ip);
  if (filters?.userId) qs.set('userId', filters.userId);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  return secureApiFetch<AdminHijackReportsPayload>(
    `/api/admin/security/hijack-reports${queryStr}`,
    { method: 'GET' }
  );
}

export async function fetchAdminHijackReportDetail(
  reportId: string
): Promise<AdminHijackReportDetailPayload> {
  return secureApiFetch<AdminHijackReportDetailPayload>(
    `/api/admin/security/hijack-reports/${encodeURIComponent(reportId)}`,
    { method: 'GET' }
  );
}

export async function dismissAdminHijackReport(
  reportId: string,
  notes: string
): Promise<{ dismissed: boolean; report: SessionHijackReport }> {
  return secureApiFetch<{ dismissed: boolean; report: SessionHijackReport }>(
    `/api/admin/security/hijack-reports/${encodeURIComponent(reportId)}/dismiss`,
    { method: 'POST', body: { notes } }
  );
}

export async function blockAdminHijackReportSource(
  reportId: string,
  payload: {
    reason: string;
    blockExactIp: boolean;
    cidrRange?: string;
    cidrConfirmed?: boolean;
    blockDevice: boolean;
    revokeAllUserSessions: boolean;
    durationMinutes: number;
  }
): Promise<{ blocked: boolean; report: SessionHijackReport; ipRestriction?: IpRestrictionRecord }> {
  return secureApiFetch<{
    blocked: boolean;
    report: SessionHijackReport;
    ipRestriction?: IpRestrictionRecord;
  }>(`/api/admin/security/hijack-reports/${encodeURIComponent(reportId)}/block`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchRootSecurityOverview(): Promise<RootSecurityOverviewPayload> {
  return secureApiFetch<RootSecurityOverviewPayload>('/api/root/security/overview', {
    method: 'GET',
  });
}

export async function addRootIpRestriction(payload: {
  target: string;
  kind: 'block' | 'allow';
  reason: string;
  durationMinutes?: number | null;
  adminNotes?: string;
}): Promise<{ restriction: IpRestrictionRecord }> {
  return secureApiFetch<{ restriction: IpRestrictionRecord }>(
    '/api/root/security/ip-restrictions',
    { method: 'POST', body: payload }
  );
}

export async function removeRootIpRestriction(id: string): Promise<{ removed: boolean }> {
  return secureApiFetch<{ removed: boolean }>(
    `/api/root/security/ip-restrictions/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export async function updateRootSecurityConfig(
  patch: Partial<SecurityConfigRecord>
): Promise<{ config: SecurityConfigRecord }> {
  return secureApiFetch<{ config: SecurityConfigRecord }>('/api/root/security/config', {
    method: 'PUT',
    body: patch,
  });
}

export async function recoverAccountEmergency(userId: string): Promise<{ recovered: boolean }> {
  return secureApiFetch<{ recovered: boolean }>('/api/root/security/recover-account', {
    method: 'POST',
    body: { userId },
  });
}

export async function revokeUserSessionsAsRoot(uid: string): Promise<{ revokedCount: number }> {
  return secureApiFetch<{ revokedCount: number }>(
    `/api/root/security/users/${encodeURIComponent(uid)}/revoke-sessions`,
    { method: 'POST' }
  );
}

export async function resetPlatformSecurityServer(confirmationText: string): Promise<{
  reset: boolean;
  resetAt: string;
  message: string;
  summary: {
    clearedSessions: number;
    clearedIncidents: number;
    clearedReports: number;
    clearedIpRules: number;
  };
}> {
  return secureApiFetch('/api/root/platform/reset', {
    method: 'POST',
    body: { confirmationText },
  });
}

export async function syncRoleToSecurityServer(params: {
  uid: string;
  role: 'root' | 'admin' | 'student';
  permissions: string[];
  suspended: boolean;
}): Promise<void> {
  try {
    await secureApiFetch('/api/root/roles/sync', { method: 'POST', body: params });
  } catch (err) {
    console.warn('Role sync warning:', err);
  }
}

export async function validatePaymentServerSide(params: {
  orderNo: string;
  transactionId: string;
  amountPaid: number;
  expectedAmount: number;
}): Promise<{ valid: boolean; transactionId: string }> {
  return secureApiFetch<{ valid: boolean; transactionId: string }>('/api/payments/validate', {
    method: 'POST',
    body: params,
  });
}

export async function reserveVoucherServerSide(
  voucher: unknown
): Promise<{ valid: boolean; reservedUsage: number }> {
  return secureApiFetch<{ valid: boolean; reservedUsage: number }>('/api/vouchers/redeem-check', {
    method: 'POST',
    body: { voucher },
  });
}
