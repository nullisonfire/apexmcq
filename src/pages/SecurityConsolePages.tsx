import { LocalizedText as L } from '../components/LocalizedText';
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { EmptyState, SkeletonRows } from '../components/CommonUI';
import { usePlatform } from '../context/PlatformContext';
import {
  addRootIpRestriction,
  blockAdminHijackReportSource,
  dismissAdminHijackReport,
  fetchAdminHijackReportDetail,
  fetchAdminHijackReports,
  fetchRootSecurityOverview,
  recoverAccountEmergency,
  removeRootIpRestriction,
  revokeUserSessionsAsRoot,
  updateRootSecurityConfig,
  type AdminHijackReportDetailPayload,
  type AdminHijackReportsPayload,
  type RateLimitCategory,
  type RootSecurityOverviewPayload,
  type SecurityConfigRecord,
} from '../services/securityApi';

/**
 * Admin Console: Session Hijack Report Management (/admin/security/session-hijack-reports)
 * Strictly requires `manage_security` granular permission (or Root).
 */
export function AdminHijackReportsSection() {
  const { notify } = usePlatform();
  const [payload, setPayload] = useState<AdminHijackReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [ipFilter, setIpFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');

  // Forensic detail inspector
  const [inspectDetail, setInspectDetail] = useState<AdminHijackReportDetailPayload | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  // Dismiss state
  const [dismissNotes, setDismissNotes] = useState('');

  // Guarded Block / Restrict Source state
  const [blockReason, setBlockReason] = useState('');
  const [blockExactIp, setBlockExactIp] = useState(true);
  const [cidrRange, setCidrRange] = useState('');
  const [cidrConfirmed, setCidrConfirmed] = useState(false);
  const [blockDevice, setBlockDevice] = useState(true);
  const [revokeAllUserSessions, setRevokeAllUserSessions] = useState(true);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [actionBusy, setActionBusy] = useState(false);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminHijackReports({
        status: statusFilter,
        ip: ipFilter.trim(),
        userId: userFilter.trim(),
      });
      setPayload(data);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load hijack reports.');
    } finally {
      setLoading(false);
    }
  }, [ipFilter, notify, statusFilter, userFilter]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const openForensicInspector = async (reportId: string) => {
    setInspectLoading(true);
    setDismissNotes('');
    setBlockReason('');
    setBlockExactIp(true);
    setCidrRange('');
    setCidrConfirmed(false);
    setBlockDevice(true);
    setRevokeAllUserSessions(true);
    setDurationMinutes(60);
    try {
      const detail = await fetchAdminHijackReportDetail(reportId);
      setInspectDetail(detail);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to inspect forensic report.');
    } finally {
      setInspectLoading(false);
    }
  };

  const handleDismiss = async () => {
    if (!inspectDetail) return;
    setActionBusy(true);
    try {
      await dismissAdminHijackReport(inspectDetail.report.id, dismissNotes.trim());
      notify('success', `Report ${inspectDetail.report.id} dismissed (forensic audit trail retained).`);
      setInspectDetail(null);
      await loadReports();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to dismiss report.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleBlockSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectDetail) return;
    if (blockReason.trim().length < 4) {
      notify('error', 'A documented reason (at least 4 characters) is required to apply restrictions.');
      return;
    }
    if (cidrRange.trim() && !cidrConfirmed) {
      notify('error', 'Please confirm the shared-network CIDR collateral warning before blocking a CIDR range.');
      return;
    }
    setActionBusy(true);
    try {
      await blockAdminHijackReportSource(inspectDetail.report.id, {
        reason: blockReason.trim(),
        blockExactIp,
        cidrRange: cidrRange.trim() || undefined,
        cidrConfirmed,
        blockDevice,
        revokeAllUserSessions,
        durationMinutes,
      });
      notify('success', `Enforced source restriction for report ${inspectDetail.report.id}.`);
      setInspectDetail(null);
      await loadReports();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to restrict source.');
    } finally {
      setActionBusy(false);
    }
  };

  const stats = payload?.stats;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Hijack Reports', value: stats?.totalReports ?? 0 },
          { label: 'Pending Review', value: stats?.pending ?? 0, highlight: (stats?.pending ?? 0) > 0 },
          { label: 'Auto-Terminated Sessions', value: stats?.autoTerminatedSessions ?? 0 },
          { label: 'Active IP Blocks', value: stats?.activeIpBlocks ?? 0 },
          { label: 'Blocked Devices', value: stats?.blockedDevices ?? 0 },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs text-slate-500">{card.label}</p>
            <p
              className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                card.highlight ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter hijack reports by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        >
          <option value="all"><L>All Statuses</L></option>
          <option value="pending"><L>Pending</L></option>
          <option value="investigating"><L>Investigating</L></option>
          <option value="confirmed"><L>Confirmed</L></option>
          <option value="blocked"><L>Blocked</L></option>
          <option value="dismissed"><L>Dismissed</L></option>
        </select>
        <input
          type="text"
          placeholder="Filter by IP address…"
          value={ipFilter}
          onChange={(e) => setIpFilter(e.target.value)}
          className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <input
          type="text"
          placeholder="Filter by User UID or Email…"
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 flex-1 min-w-[200px]"
        />
        <button
          type="button"
          onClick={() => void loadReports()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span><L>Refresh</L></span>
        </button>
      </div>

      {/* Reports Table */}
      {loading && !payload ? (
        <SkeletonRows rows={5} />
      ) : !payload || payload.reports.length === 0 ? (
        <EmptyState
          title="No Session Hijack Reports Found"
          description="When users report suspicious terminated sessions from their Security Center or compromise alert, immutable forensic reports appear here for admin review."
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>Report / Account</L></th>
                <th className="py-3 px-4 font-semibold"><L>Suspicious IP</L></th>
                <th className="py-3 px-4 font-semibold"><L>Device & Detection Reason</L></th>
                <th className="py-3 px-4 font-semibold"><L>Risk</L></th>
                <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {payload.reports.map((rep) => (
                <tr key={rep.id}>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {rep.affectedAccountEmail}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {rep.id} · {new Date(rep.createdAt).toLocaleString()}
                    </p>
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-rose-700 dark:text-rose-400">
                    {rep.suspiciousIp}
                  </td>
                  <td className="py-3 px-4 max-w-xs">
                    <p className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                      {rep.deviceInfo}
                    </p>
                    <p className="text-slate-500 truncate mt-0.5">{rep.detectionReason}</p>
                  </td>
                  <td className="py-3 px-4 font-mono uppercase">
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      {rep.riskLevel} ({rep.riskScore})
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono uppercase font-semibold">
                    {rep.enforcementStatus}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      disabled={inspectLoading}
                      onClick={() => void openForensicInspector(rep.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span><L>Inspect Forensics</L></span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Forensic Detail & Enforcement Modal */}
      {inspectDetail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <p className="text-xs font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                  Forensic Inspection (Audited) · {inspectDetail.report.id}
                </p>
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {inspectDetail.report.affectedAccountEmail}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reporter: {inspectDetail.report.reporterName} ({inspectDetail.report.reporterEmail}) · Evidence Locked:{' '}
                  {new Date(inspectDetail.report.forensicSnapshot.evidenceLockedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close forensic inspector"
                onClick={() => setInspectDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Locked Forensic Snapshot */}
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  Expected Bound Session Baseline
                </p>
                <p className="font-mono text-slate-600 dark:text-slate-400">
                  Session ID: {inspectDetail.report.sessionId}
                </p>
                <p className="font-mono text-slate-600 dark:text-slate-400">
                  Created: {new Date(inspectDetail.report.forensicSnapshot.originalSessionCreatedAt).toLocaleString()}
                </p>
                <p className="font-mono text-slate-600 dark:text-slate-400">
                  Browser/OS: {inspectDetail.report.forensicSnapshot.expectedSignals.browserFamily}{' '}
                  {inspectDetail.report.forensicSnapshot.expectedSignals.browserVersion} on{' '}
                  {inspectDetail.report.forensicSnapshot.expectedSignals.osFamily}
                </p>
                <p className="font-mono text-slate-600 dark:text-slate-400">
                  Device Key Hash: {inspectDetail.report.forensicSnapshot.expectedDeviceIdHash.slice(0, 20)}…
                </p>
              </div>

              <div className="p-4 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 space-y-1.5">
                <p className="font-bold text-rose-800 dark:text-rose-300">
                  Observed Suspicious Activity
                </p>
                <p className="font-mono text-rose-700 dark:text-rose-400 font-semibold">
                  Suspicious IP: {inspectDetail.report.forensicSnapshot.suspiciousIp}
                </p>
                <p className="font-mono text-slate-700 dark:text-slate-300 break-all">
                  UA: {inspectDetail.report.forensicSnapshot.suspiciousUserAgent}
                </p>
                <p className="text-slate-700 dark:text-slate-300">
                  Reason: {inspectDetail.report.detectionReason}
                </p>
                <p className="font-mono text-slate-600 dark:text-slate-400">
                  Prior Incidents Same IP/Device: {inspectDetail.priorIncidentsSameIpOrDevice.length} · Device Blocked:{' '}
                  {inspectDetail.deviceBlocked ? 'YES' : 'NO'}
                </p>
              </div>
            </div>

            {/* Guarded Enforcement Panel */}
            <form
              onSubmit={handleBlockSource}
              className="p-5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-950 space-y-4"
            >
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
                <Ban className="w-4 h-4" />
                <h3 className="text-sm font-bold font-display"><L>Block / Restrict Attacker Source</L></h3>
              </div>
              <p className="text-xs text-slate-500">
                Exact IP blocking, cryptographic device blocking, and session revocation are supported. Global User-Agent-only banning is strictly disabled to prevent collateral lockouts of legitimate students.
              </p>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blockExactIp}
                    onChange={(e) => setBlockExactIp(e.target.checked)}
                  />
                  <span>Block exact IP ({inspectDetail.report.suspiciousIp})</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blockDevice}
                    onChange={(e) => setBlockDevice(e.target.checked)}
                  />
                  <span><L>Block device key/fingerprint</L></span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revokeAllUserSessions}
                    onChange={(e) => setRevokeAllUserSessions(e.target.checked)}
                  />
                  <span><L>Revoke all active sessions for affected account</L></span>
                </label>
                <div className="flex items-center gap-2">
                  <label htmlFor="block-duration" className="text-slate-500 shrink-0">
                    Duration:
                  </label>
                  <select
                    id="block-duration"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  >
                    <option value={15}><L>15 Minutes (Temporary)</L></option>
                    <option value={60}><L>60 Minutes (Temporary)</L></option>
                    <option value={1440}><L>24 Hours</L></option>
                    <option value={10080}><L>7 Days</L></option>
                    <option value={-1}><L>Permanent (Explicit)</L></option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="block-reason" className="block font-medium mb-1">
                    Enforcement Reason (Required for Audit Trail)
                  </label>
                  <input
                    id="block-reason"
                    type="text"
                    required
                    placeholder="e.g. Confirmed session replay from external IP"
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="block-cidr" className="block font-medium mb-1">
                    Optional IPv4 CIDR Range (Use with Caution)
                  </label>
                  <input
                    id="block-cidr"
                    type="text"
                    placeholder="e.g. 203.0.113.0/24 (leave blank for exact IP)"
                    value={cidrRange}
                    onChange={(e) => setCidrRange(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              {cidrRange.trim() && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Shared-Network Collateral Warning
                  </p>
                  <p>
                    Blocking a CIDR subnet ({cidrRange.trim()}) can impact innocent students sharing a mobile carrier NAT, campus Wi-Fi, or ISP gateway. Prefer temporary exact-IP blocks unless sustained distributed abuse is confirmed.
                  </p>
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cidrConfirmed}
                      onChange={(e) => setCidrConfirmed(e.target.checked)}
                    />
                    <span><L>I understand the shared-network risk and confirm this CIDR restriction.</L></span>
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <input
                    type="text"
                    placeholder="Optional dismiss notes…"
                    value={dismissNotes}
                    onChange={(e) => setDismissNotes(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleDismiss()}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Dismiss Report
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                >
                  {actionBusy ? 'Applying…' : 'Block / Restrict Source'}
                </button>
              </div>
            </form>

            {/* Related Security Events */}
            {inspectDetail.relatedEvents.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Related Security Events ({inspectDetail.relatedEvents.length})
                </h3>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {inspectDetail.relatedEvents.map((ev) => (
                    <div key={ev.id} className="p-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold">{ev.eventType}</span>
                        <span className="text-slate-500 ml-2">{ev.actionTaken}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {ev.ip} · {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Root Console: Security Command Center (/root/security)
 * Full governance over IP/CIDR blocklists & allowlists, live security events,
 * rate-limit policies, risk thresholds, and emergency account recovery.
 */
export function RootSecurityCenterSection() {
  const { adminUsers, notify, confirm } = usePlatform();
  const [data, setData] = useState<RootSecurityOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'ip' | 'events' | 'policies' | 'recovery'>('overview');

  // IP Restriction Form
  const [ipTarget, setIpTarget] = useState('');
  const [ipKind, setIpKind] = useState<'block' | 'allow'>('block');
  const [ipReason, setIpReason] = useState('');
  const [ipDuration, setIpDuration] = useState<string>('60');
  const [ipBusy, setIpBusy] = useState(false);

  // Config draft
  const [cfgDraft, setCfgDraft] = useState<SecurityConfigRecord | null>(null);
  const [savingCfg, setSavingCfg] = useState(false);

  // Event severity filter
  const [sevFilter, setSevFilter] = useState('all');

  // Recovery form
  const [recoverUid, setRecoverUid] = useState('');
  const [recoverBusy, setRecoverBusy] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await fetchRootSecurityOverview();
      setData(payload);
      setCfgDraft(payload.config);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load Root Security Overview.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleAddIpRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ipTarget.trim() || !ipReason.trim()) return;
    setIpBusy(true);
    try {
      await addRootIpRestriction({
        target: ipTarget.trim(),
        kind: ipKind,
        reason: ipReason.trim(),
        durationMinutes: ipDuration === 'permanent' ? null : Number(ipDuration),
      });
      notify('success', `Added ${ipKind.toUpperCase()} rule for ${ipTarget.trim()}.`);
      setIpTarget('');
      setIpReason('');
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Invalid IP/CIDR rule.');
    } finally {
      setIpBusy(false);
    }
  };

  const handleRemoveIpRule = (id: string, target: string) => {
    confirm({
      title: `Remove Rule for ${target}?`,
      message: 'This IP/CIDR restriction will be deactivated immediately while keeping the audit record.',
      confirmLabel: 'Remove Rule',
      onConfirm: async () => {
        try {
          await removeRootIpRestriction(id);
          notify('success', `Deactivated rule for ${target}.`);
          await loadOverview();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Failed to remove rule.');
        }
      },
    });
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgDraft) return;
    setSavingCfg(true);
    try {
      const res = await updateRootSecurityConfig(cfgDraft);
      setCfgDraft(res.config);
      notify('success', 'Platform security thresholds and rate-limit policies updated.');
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save security config.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleRecoverUser = async () => {
    if (!recoverUid.trim()) return;
    setRecoverBusy(true);
    try {
      await recoverAccountEmergency(recoverUid.trim());
      notify('success', `Emergency recovery completed for ${recoverUid.trim()}. Account lock cleared & old sessions revoked.`);
      setRecoverUid('');
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Account recovery failed.');
    } finally {
      setRecoverBusy(false);
    }
  };

  const handleRevokeUserSessions = async () => {
    if (!recoverUid.trim()) return;
    setRecoverBusy(true);
    try {
      const res = await revokeUserSessionsAsRoot(recoverUid.trim());
      notify('success', `Revoked ${res.revokedCount} active session(s) for ${recoverUid.trim()}.`);
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Session revocation failed.');
    } finally {
      setRecoverBusy(false);
    }
  };

  if (loading && !data) {
    return <SkeletonRows rows={6} />;
  }

  const ov = data?.overview;
  const filteredEvents = (data?.recentEvents || []).filter(
    (e) => sevFilter === 'all' || e.severity === sevFilter
  );

  return (
    <div className="space-y-6">
      {/* Top KPI Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Blocked Requests', value: ov?.totalBlockedRequests ?? 0 },
          { label: 'Rate-Limit Violations', value: ov?.rateLimitViolations ?? 0 },
          { label: 'Auto-Terminated Sessions', value: ov?.autoTerminatedSessions ?? 0 },
          { label: 'Active IP Blocks', value: ov?.activeBlockedIpCount ?? 0 },
          { label: 'Hijack Reports', value: ov?.totalHijackReports ?? 0 },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs text-slate-500">{card.label}</p>
            <p className="text-2xl font-bold font-mono tabular-nums mt-1">{card.value}</p>
          </div>
        ))}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'overview', label: 'Overview & Endpoints', icon: Shield },
            { id: 'ip', label: 'IP / CIDR Lists', icon: Ban },
            { id: 'events', label: 'Security Event Log', icon: ShieldAlert },
            { id: 'policies', label: 'Rate Limits & Risk Config', icon: Sliders },
            { id: 'recovery', label: 'Emergency Recovery', icon: Unlock },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  tab === t.id
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span><L>Sync Telemetry</L></span>
        </button>
      </div>

      {/* TAB 1: Overview & Top Abused Endpoints */}
      {tab === 'overview' && data && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold font-display"><L>Top Rate-Limited & Active Endpoints</L></h2>
            {data.topAbusedEndpoints.length === 0 ? (
              <p className="text-xs text-slate-500"><L>No endpoint traffic telemetry recorded yet.</L></p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {data.topAbusedEndpoints.map((ep) => (
                  <div key={ep.endpoint} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="font-mono font-semibold truncate">{ep.endpoint}</span>
                    <span className="font-mono tabular-nums text-slate-500 shrink-0">
                      {ep.total} hits ·{' '}
                      <strong className={ep.violations > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>
                        {ep.violations} blocked
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold font-display">
              Store & Enforcement Architecture Status
            </h2>
            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span><L>Distributed Redis Sync</L></span>
                <span className="font-mono font-semibold">
                  {data.overview.distributedRedisConnected ? 'Upstash/Redis Connected' : 'Atomic File Store (Local)'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span><L>Failed Authorizations Logged</L></span>
                <span className="font-mono font-semibold">{data.overview.failedAuthorizations}</span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span><L>Suspicious / Locked Accounts</L></span>
                <span className="font-mono font-semibold">{data.overview.suspiciousAccountCount}</span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span><L>Open High-Risk Incidents</L></span>
                <span className="font-mono font-semibold">{data.overview.openIncidentCount}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: IP / CIDR Blocklist & Allowlist */}
      {tab === 'ip' && data && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddIpRule}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-bold font-display"><L>Add IP or CIDR Restriction / Allowlist Rule</L></h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Allowlist rules always take precedence over Blocklist rules (safeguarding trusted office/admin IPs). Use CIDR ranges cautiously to avoid blocking shared mobile/campus networks.
              </p>
            </div>
            <div className="grid sm:grid-cols-12 gap-3 text-xs">
              <select
                value={ipKind}
                onChange={(e) => setIpKind(e.target.value as 'block' | 'allow')}
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="block"><L>Block</L></option>
                <option value="allow"><L>Allowlist</L></option>
              </select>
              <input
                type="text"
                required
                placeholder="IP or CIDR (e.g. 203.0.113.9 or 203.0.113.0/24)"
                value={ipTarget}
                onChange={(e) => setIpTarget(e.target.value)}
                className="sm:col-span-3 px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                required
                placeholder="Documented reason…"
                value={ipReason}
                onChange={(e) => setIpReason(e.target.value)}
                className="sm:col-span-3 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={ipDuration}
                onChange={(e) => setIpDuration(e.target.value)}
                className="sm:col-span-2 px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="15"><L>15 min</L></option>
                <option value="60"><L>60 min</L></option>
                <option value="1440"><L>24 hours</L></option>
                <option value="10080"><L>7 days</L></option>
                <option value="permanent"><L>Permanent</L></option>
              </select>
              <button
                type="submit"
                disabled={ipBusy}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span><L>Add Rule</L></span>
              </button>
            </div>
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold"><L>Rule</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Target IP / CIDR</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Reason</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Expiry / State</L></th>
                  <th className="py-3 px-4 font-semibold text-right"><L>Action</L></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.ipRestrictions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No IP/CIDR blocklist or allowlist rules recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.ipRestrictions.map((rule) => (
                    <tr key={rule.id}>
                      <td className="py-3 px-4 font-mono uppercase font-bold">
                        <span
                          className={
                            rule.kind === 'allow'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {rule.kind}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold">{rule.target}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                        {rule.reason}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px]">
                        {!rule.active
                          ? 'Removed'
                          : rule.expiresAt
                          ? `Exp ${new Date(rule.expiresAt).toLocaleString()}`
                          : 'Permanent'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {rule.active && (
                          <button
                            type="button"
                            onClick={() => handleRemoveIpRule(rule.id, rule.target)}
                            className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold hover:underline"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span><L>Remove</L></span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Append-Only Security Event Log */}
      {tab === 'events' && data && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Append-only redacted security telemetry (secrets, tokens, and credentials are never stored).
            </p>
            <select
              value={sevFilter}
              onChange={(e) => setSevFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">All Severities ({data.recentEvents.length})</option>
              <option value="critical"><L>Critical</L></option>
              <option value="high"><L>High</L></option>
              <option value="medium"><L>Medium</L></option>
              <option value="low"><L>Low</L></option>
            </select>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold"><L>Time</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Event / Severity</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Actor / IP</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Endpoint</L></th>
                  <th className="py-3 px-4 font-semibold"><L>Action Taken</L></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredEvents.slice(0, 60).map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-mono font-semibold">{ev.eventType}</p>
                      <p
                        className={`font-mono text-[10px] uppercase font-bold ${
                          ev.severity === 'critical' || ev.severity === 'high'
                            ? 'text-rose-600 dark:text-rose-400'
                            : ev.severity === 'medium'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {ev.severity}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      <p>{ev.ip}</p>
                      {ev.actorEmail && <p className="text-slate-500">{ev.actorEmail}</p>}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      {ev.method} {ev.endpoint}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-xs">
                      {ev.actionTaken}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Rate-Limit Policies & Automated Risk Thresholds */}
      {tab === 'policies' && cfgDraft && (
        <form onSubmit={handleSaveConfig} className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold font-display"><L>Automated Threat Detection & Session Controls</L></h2>
            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-medium mb-1"><L>Medium Risk Threshold</L></label>
                <input
                  type="number"
                  value={cfgDraft.riskThresholds.medium}
                  onChange={(e) =>
                    setCfgDraft({
                      ...cfgDraft,
                      riskThresholds: { ...cfgDraft.riskThresholds, medium: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1"><L>High Risk Threshold (Auto-Terminate)</L></label>
                <input
                  type="number"
                  value={cfgDraft.riskThresholds.high}
                  onChange={(e) =>
                    setCfgDraft({
                      ...cfgDraft,
                      riskThresholds: { ...cfgDraft.riskThresholds, high: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1"><L>Critical Risk Threshold (Lock Account)</L></label>
                <input
                  type="number"
                  value={cfgDraft.riskThresholds.critical}
                  onChange={(e) =>
                    setCfgDraft({
                      ...cfgDraft,
                      riskThresholds: { ...cfgDraft.riskThresholds, critical: Number(e.target.value) },
                    })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1"><L>Max Concurrent Sessions / User</L></label>
                <input
                  type="number"
                  value={cfgDraft.maxConcurrentSessionsPerUser}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, maxConcurrentSessionsPerUser: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1"><L>Temp IP Auto-Block Duration (min)</L></label>
                <input
                  type="number"
                  value={cfgDraft.tempIpBlockMinutes}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, tempIpBlockMinutes: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1"><L>Anti-Scraping Max Questions / Window</L></label>
                <input
                  type="number"
                  value={cfgDraft.antiScrapingMaxQuestionsPerWindow}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, antiScrapingMaxQuestionsPerWindow: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfgDraft.autoTerminateHighRisk}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, autoTerminateHighRisk: e.target.checked })}
                />
                <span><L>Automatically terminate sessions on High-Risk hijack score</L></span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfgDraft.autoLockCriticalAccount}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, autoLockCriticalAccount: e.target.checked })}
                />
                <span><L>Lock sensitive operations on Critical-Risk anomaly</L></span>
              </label>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-bold font-display"><L>Per-Category Distributed Rate-Limit Policies</L></h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 px-3"><L>Category</L></th>
                    <th className="py-2 px-3"><L>Per-IP / Window</L></th>
                    <th className="py-2 px-3"><L>Per-User / Window</L></th>
                    <th className="py-2 px-3"><L>10s Burst Cap</L></th>
                    <th className="py-2 px-3"><L>Max Concurrent</L></th>
                    <th className="py-2 px-3"><L>Fail Policy</L></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(['auth', 'student', 'financial', 'admin', 'infra'] as RateLimitCategory[]).map((cat) => {
                    const p = cfgDraft.ratePolicies[cat];
                    return (
                      <tr key={cat}>
                        <td className="py-2.5 px-3 font-mono uppercase font-bold">{cat}</td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            value={p.maxRequestsPerIp}
                            onChange={(e) =>
                              setCfgDraft({
                                ...cfgDraft,
                                ratePolicies: {
                                  ...cfgDraft.ratePolicies,
                                  [cat]: { ...p, maxRequestsPerIp: Number(e.target.value) },
                                },
                              })
                            }
                            className="w-24 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            value={p.maxRequestsPerUser}
                            onChange={(e) =>
                              setCfgDraft({
                                ...cfgDraft,
                                ratePolicies: {
                                  ...cfgDraft.ratePolicies,
                                  [cat]: { ...p, maxRequestsPerUser: Number(e.target.value) },
                                },
                              })
                            }
                            className="w-24 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            value={p.burstLimit}
                            onChange={(e) =>
                              setCfgDraft({
                                ...cfgDraft,
                                ratePolicies: {
                                  ...cfgDraft.ratePolicies,
                                  [cat]: { ...p, burstLimit: Number(e.target.value) },
                                },
                              })
                            }
                            className="w-20 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            value={p.maxConcurrent}
                            onChange={(e) =>
                              setCfgDraft({
                                ...cfgDraft,
                                ratePolicies: {
                                  ...cfgDraft.ratePolicies,
                                  [cat]: { ...p, maxConcurrent: Number(e.target.value) },
                                },
                              })
                            }
                            className="w-20 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {p.failClosed ? 'Fail-Closed (503)' : 'Fail-Open'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingCfg}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{savingCfg ? 'Saving Policy…' : 'Save Security Policy'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 5: Emergency Account Recovery */}
      {tab === 'recovery' && data && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div>
              <h2 className="text-base font-bold font-display">
                Root Emergency Account Recovery & Session Containment
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Recover a falsely locked student or admin account (clears automated account restrictions, unblocks devices, and revokes stale sessions so the user can re-authenticate cleanly) or force-revoke all active sessions for a compromised user.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-12 gap-3 text-xs">
            <select
              value={recoverUid}
              onChange={(e) => setRecoverUid(e.target.value)}
              className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value=""><L>Select user account…</L></option>
              {adminUsers.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName} ({u.email})
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Or enter UID directly…"
              value={recoverUid}
              onChange={(e) => setRecoverUid(e.target.value)}
              className="sm:col-span-3 px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={recoverBusy || !recoverUid.trim()}
              onClick={() => void handleRecoverUser()}
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-semibold"
            >
              Emergency Recover
            </button>
            <button
              type="button"
              disabled={recoverBusy || !recoverUid.trim()}
              onClick={() => void handleRevokeUserSessions()}
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-semibold"
            >
              Revoke Sessions
            </button>
          </div>

          {data.suspiciousAccounts.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Currently Restricted / Flagged Accounts ({data.suspiciousAccounts.length})
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {data.suspiciousAccounts.map((acc) => (
                  <div key={acc.userId} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-mono font-semibold">
                        {acc.email} ({acc.userId})
                      </p>
                      <p className="text-slate-500">
                        Risk {acc.riskScore} · {acc.reason}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRecoverUid(acc.userId)}
                      className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span><L>Select for Recovery</L></span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
