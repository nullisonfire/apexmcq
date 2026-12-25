import { LocalizedText as L } from '../components/LocalizedText';
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Laptop,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { StudentShell } from '../components/AppShells';
import { EmptyState, SkeletonRows } from '../components/CommonUI';
import { usePlatform } from '../context/PlatformContext';
import {
  acknowledgeSecurityIncident,
  clearMyEarlierSessions,
  deleteMySession,
  establishBoundDeviceSession,
  fetchMySecurityActivity,
  reportSecurityIncident,
  revokeMySession,
  revokeOtherSessions,
  type SecurityMePayload,
} from '../services/securityApi';

/**
 * Full-screen restricted interstitial displayed whenever the backend terminates
 * a session due to high-confidence session hijacking / device-binding failure.
 */
export function SessionCompromisedInterstitial() {
  const {
    compromisedAlert,
    clearCompromisedAlert,
    profile,
    reauthenticateWithGoogle,
    signOutUser,
    notify,
    navigate,
  } = usePlatform();

  const [busy, setBusy] = useState<'ack' | 'report' | null>(null);
  const [reportResult, setReportResult] = useState<{ reportId: string; message: string } | null>(null);

  if (!compromisedAlert) return null;

  const incident = compromisedAlert.incident;

  const handleThisWasMe = async () => {
    if (!incident) {
      clearCompromisedAlert();
      return;
    }
    setBusy('ack');
    try {
      const ok = await reauthenticateWithGoogle();
      if (!ok) return;
      await acknowledgeSecurityIncident(incident.id);
      notify('success', 'Identity verified via fresh sign-in. Incident marked as acknowledged (audit retained).');
      clearCompromisedAlert();
      navigate('/security');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to verify and acknowledge incident.');
    } finally {
      setBusy(null);
    }
  };

  const handleReportActivity = async () => {
    if (!incident) return;
    setBusy('report');
    try {
      const res = await reportSecurityIncident({
        incidentId: incident.id,
        oneTimeReportToken: compromisedAlert.oneTimeReportToken,
        reporterName: profile?.displayName || profile?.email || 'Account Owner',
      });
      setReportResult({ reportId: res.reportId, message: res.message });
      notify('success', 'Suspicious activity reported to security administrators with locked forensic evidence.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to submit hijack report.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-compromised-title"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-xl max-w-xl w-full p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-rose-100 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400" />
          </div>
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-rose-600 dark:text-rose-400 font-bold">
              Automated Session Protection Triggered
            </p>
            <h2
              id="session-compromised-title"
              className="text-xl font-bold font-display text-slate-900 dark:text-slate-100 mt-0.5"
            >
              Suspicious Session Activity Detected
            </h2>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {compromisedAlert.error ||
            'Your session was automatically terminated because a request did not match your cryptographically bound device or exhibited high-risk hijack indicators.'}
        </p>

        {incident && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2 text-xs">
            <div className="grid sm:grid-cols-2 gap-2">
              <div>
                <span className="text-slate-500"><L>Detected At:</L> /span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {new Date(incident.detectedAt).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-slate-500"><L>Suspicious IP:</L> /span>
                <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                  {incident.suspiciousIp}
                </span>
              </div>
            </div>
            <div>
              <span className="text-slate-500"><L>Observed Device / Client:</L> /span>
              <span className="font-mono text-slate-800 dark:text-slate-200">
                {incident.suspiciousDeviceInfo}
              </span>
            </div>
            <div>
              <span className="text-slate-500"><L>Detection Reason:</L> /span>
              <span className="text-slate-800 dark:text-slate-200">{incident.reason}</span>
            </div>
            <div className="pt-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
              Session Status: Automatically Terminated ({incident.id})
            </div>
          </div>
        )}

        {reportResult ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-xs text-emerald-900 dark:text-emerald-200 space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Hijack Report Submitted ({reportResult.reportId})</span>
            </div>
            <p>{reportResult.message}</p>
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await reauthenticateWithGoogle();
                  if (ok) {
                    clearCompromisedAlert();
                    navigate('/security');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-semibold"
              >
                Re-authenticate & Open Security Center
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            <div className="grid sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleThisWasMe()}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-semibold disabled:opacity-50"
              >
                {busy === 'ack' ? 'Verifying with Google…' : 'This was me (Re-verify)'}
              </button>
              <button
                type="button"
                disabled={busy !== null || !incident}
                onClick={() => void handleReportActivity()}
                className="px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {busy === 'report' ? 'Submitting Forensic Report…' : 'Report this activity'}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span><L>Choosing &ldquo;This was me&rdquo; requires fresh Google authentication.</L></span>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:underline"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span><L>Sign Out</L></span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * User-Facing Session Security & Activity Center (/security)
 */
export function StudentSecurityPage() {
  const {
    firebaseUser,
    profile,
    activeSecuritySessionId,
    reauthenticateWithGoogle,
    navigate,
    notify,
    confirm,
  } = usePlatform();

  const [data, setData] = useState<SecurityMePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadSecurity = useCallback(async () => {
    if (!firebaseUser) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const payload = await fetchMySecurityActivity();
      setData(payload);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load security activity.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, notify]);

  useEffect(() => {
    void loadSecurity();
  }, [loadSecurity]);

  if (!firebaseUser) {
    return (
      <StudentShell title="Account Security & Active Sessions" breadcrumb="Security Center">
        <div className="max-w-lg mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
            Sign In to Manage Active Sessions
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Sign in with your verified Google account to view bound devices, revoke sessions, or report suspicious activity.
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-5 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold"
          >
            Sign In with Google
          </button>
        </div>
      </StudentShell>
    );
  }

  const handleRevokeSession = (sessionId: string) => {
    confirm({
      title: 'Revoke Device Session?',
      message: 'This session will be terminated immediately on the server and will require fresh sign-in.',
      destructive: true,
      confirmLabel: 'Revoke Session',
      onConfirm: async () => {
        setBusyAction(sessionId);
        try {
          await revokeMySession(sessionId);
          notify('success', 'Session revoked.');
          await loadSecurity();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Failed to revoke session.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleRevokeOthers = () => {
    confirm({
      title: 'Sign Out All Other Devices?',
      message: 'All other active browser and device sessions will be terminated immediately while keeping this current session signed in.',
      destructive: true,
      confirmLabel: 'Sign Out Others',
      onConfirm: async () => {
        setBusyAction('revoke-others');
        try {
          const res = await revokeOtherSessions();
          notify('success', `Revoked ${res.revokedCount} other active session(s).`);
          await loadSecurity();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Failed to revoke other sessions.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleDeleteSession = (sessionId: string, status: string) => {
    confirm({
      title: 'Delete Earlier Session?',
      message:
        status === 'active'
          ? 'This will terminate the earlier session and remove it from your Active & Recent Sessions list. Any submitted security reports remain preserved.'
          : 'This will remove the old session record from your Active & Recent Sessions list so your dashboard stays clean. Any submitted security reports remain preserved.',
      destructive: true,
      confirmLabel: 'Delete Session',
      onConfirm: async () => {
        setBusyAction(`del-${sessionId}`);
        try {
          await deleteMySession(sessionId);
          notify('success', 'Removed session from your dashboard.');
          await loadSecurity();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Failed to delete session.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleClearEarlierSessions = (scope: 'inactive' | 'all_others') => {
    confirm({
      title: scope === 'inactive' ? 'Clear Ended Sessions?' : 'Delete All Earlier Sessions?',
      message:
        scope === 'inactive'
          ? 'Remove all revoked, expired, and ended sessions from your dashboard while keeping your current session and any active sessions.'
          : 'Terminate and remove all non-current sessions from your Active & Recent Sessions list, leaving only your current device session.',
      destructive: true,
      confirmLabel: scope === 'inactive' ? 'Clear Ended' : 'Delete All Earlier',
      onConfirm: async () => {
        setBusyAction(`clear-${scope}`);
        try {
          const res = await clearMyEarlierSessions(scope);
          notify('success', `Removed ${res.deletedCount} earlier session(s) from your dashboard.`);
          await loadSecurity();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Failed to clear earlier sessions.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleAcknowledge = async (incidentId: string) => {
    setBusyAction(`ack-${incidentId}`);
    try {
      const verified = await reauthenticateWithGoogle();
      if (!verified) return;
      await acknowledgeSecurityIncident(incidentId);
      notify('success', 'Re-verified with Google and marked incident as acknowledged (audit trail preserved).');
      await loadSecurity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not acknowledge incident.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReport = async (incidentId: string) => {
    setBusyAction(`rep-${incidentId}`);
    try {
      const res = await reportSecurityIncident({
        incidentId,
        reporterName: profile?.displayName || profile?.email || 'Account Owner',
      });
      notify('success', `Submitted hijack report (${res.reportId}). Security administrators have been alerted.`);
      await loadSecurity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBindSession = async () => {
    setBusyAction('bind');
    try {
      await establishBoundDeviceSession(false);
      notify('success', 'Cryptographic WebCrypto ECDSA P-256 device session bound.');
      await loadSecurity();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to establish device-bound session.');
    } finally {
      setBusyAction(null);
    }
  };

  const activeSessions = data?.sessions.filter((s) => s.status === 'active') ?? [];
  const earlierSessions = data?.sessions.filter((s) => !s.isCurrent) ?? [];
  const endedEarlierSessions = earlierSessions.filter((s) => s.status !== 'active');
  const openIncidents = data?.incidents.filter((i) => i.status === 'open') ?? [];

  return (
    <StudentShell
      title="Session Security & Devices"
      breadcrumb="Account / Security Center"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSecurity()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span><L>Refresh</L></span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null || activeSessions.length <= 1}
            onClick={handleRevokeOthers}
            className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
          >
            Sign Out Other Devices
          </button>
        </div>
      }
    >
      {loading && !data ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="space-y-6">
          {/* Device Binding Status Banner */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              </div>
              <div>
                <h2 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                  Cryptographic Device Binding Active (WebCrypto ECDSA P-256)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  This browser holds a non-exportable device key in IndexedDB and signs sensitive API calls. Stolen tokens replayed from another device or suspicious IP are automatically detected and terminated.
                </p>
              </div>
            </div>
            {!activeSecuritySessionId && (
              <button
                type="button"
                disabled={busyAction === 'bind'}
                onClick={() => void handleBindSession()}
                className="px-3.5 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                {busyAction === 'bind' ? 'Binding…' : 'Bind Current Device'}
              </button>
            )}
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500"><L>Active Sessions</L></p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{activeSessions.length}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500"><L>Registered Devices</L></p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data?.devices.length ?? 0}</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500"><L>Open Security Alerts</L></p>
              <p className={`text-2xl font-bold font-mono tabular-nums mt-1 ${openIncidents.length > 0 ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                {openIncidents.length}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500"><L>Submitted Hijack Reports</L></p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">{data?.reports.length ?? 0}</p>
            </div>
          </div>

          {/* Security Incidents & Suspicious Activity Alerts */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Suspicious Activity & Hijack Alerts
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {data?.incidents.length ?? 0} total
              </span>
            </div>

            {!data || data.incidents.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                No suspicious session incidents detected for your account. If an unrecognized device or IP attempts to reuse your session, it will appear here immediately with one-click reporting.
              </p>
            ) : (
              <div className="space-y-3">
                {data.incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      inc.status === 'open'
                        ? 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className="font-bold uppercase text-rose-700 dark:text-rose-400">
                            {inc.riskLevel} Risk ({inc.riskScore})
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="uppercase font-semibold text-slate-700 dark:text-slate-300">
                            {inc.status}
                          </span>
                          {inc.sessionTerminated && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                Session Terminated
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {inc.reason}
                        </p>
                        <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
                          IP: {inc.suspiciousIp} · Device: {inc.suspiciousDeviceInfo} ·{' '}
                          {new Date(inc.createdAt).toLocaleString()}
                        </p>
                      </div>

                      {inc.status === 'open' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleAcknowledge(inc.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {busyAction === `ack-${inc.id}` ? 'Re-verifying…' : 'This was me'}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleReport(inc.id)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                          >
                            {busyAction === `rep-${inc.id}` ? 'Reporting…' : 'Report this activity'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Active & Recent Sessions */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  <h2 className="text-base font-bold font-display"><L>Active & Recent Sessions</L></h2>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Delete routine earlier sessions to keep your security dashboard clean, or leave suspicious ones to report.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono text-slate-500">
                  {data?.sessions.length ?? 0} recorded
                </span>
                {endedEarlierSessions.length > 0 && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleClearEarlierSessions('inactive')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear Ended ({endedEarlierSessions.length})</span>
                  </button>
                )}
                {earlierSessions.length > 0 && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleClearEarlierSessions('all_others')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete All Earlier ({earlierSessions.length})</span>
                  </button>
                )}
              </div>
            </div>

            {!data || data.sessions.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No Bound Sessions Yet"
                  description="Sign in with Google or click Bind Current Device to initialize a cryptographic session."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold"><L>Device & Browser</L></th>
                      <th className="py-3 px-4 font-semibold"><L>Network IP</L></th>
                      <th className="py-3 px-4 font-semibold"><L>Risk</L></th>
                      <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                      <th className="py-3 px-4 font-semibold"><L>Last Active</L></th>
                      <th className="py-3 px-4 font-semibold text-right"><L>Action</L></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {data.sessions.map((s) => (
                      <tr key={s.sessionId}>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {s.browserFamily} {s.browserVersion} on {s.osFamily}
                            {s.isCurrent && (
                              <span className="ml-2 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                                (Current)
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{s.sessionId}</p>
                        </td>
                        <td className="py-3 px-4 font-mono">
                          <p>{s.lastIp}</p>
                          {s.initialIp !== s.lastIp && (
                            <p className="text-[11px] text-slate-500">Init: {s.initialIp}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">{s.riskScore}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-mono uppercase font-semibold ${
                              s.status === 'active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : s.status === 'compromised'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {s.status}
                          </span>
                          {s.revokedReason && (
                            <p className="text-[11px] text-slate-500 max-w-[200px] truncate">
                              {s.revokedReason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500">
                          {new Date(s.lastActiveAt).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {s.isCurrent ? (
                            <span className="text-[11px] font-mono text-slate-400"><L>Current device</L></span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-3">
                              {s.status === 'active' && (
                                <button
                                  type="button"
                                  disabled={busyAction === s.sessionId || busyAction === `del-${s.sessionId}`}
                                  onClick={() => handleRevokeSession(s.sessionId)}
                                  className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold hover:underline disabled:opacity-50"
                                >
                                  <LogOut className="w-3.5 h-3.5" />
                                  <span><L>Revoke</L></span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyAction === s.sessionId || busyAction === `del-${s.sessionId}`}
                                onClick={() => handleDeleteSession(s.sessionId, s.status)}
                                className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold hover:underline disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span><L>Delete</L></span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Registered WebCrypto Devices & Submitted Reports */}
          <div className="grid lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                <h2 className="text-sm font-bold font-display"><L>Registered Cryptographic Devices</L></h2>
              </div>
              {!data || data.devices.length === 0 ? (
                <p className="text-xs text-slate-500"><L>No devices bound yet.</L></p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {data.devices.map((d) => (
                    <div key={d.deviceIdHash} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {d.label}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          Key {d.deviceIdHash}… · IP {d.lastSeenIp}
                        </p>
                      </div>
                      <span
                        className={`font-mono uppercase font-semibold shrink-0 ${
                          d.blocked
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {d.blocked ? 'Blocked' : 'Verified'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-sm font-bold font-display"><L>Your Submitted Hijack Reports</L></h2>
              </div>
              {!data || data.reports.length === 0 ? (
                <p className="text-xs text-slate-500"><L>No suspicious activity reports submitted.</L></p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {data.reports.map((r) => (
                    <div key={r.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {r.id} · IP {r.suspiciousIp}
                        </p>
                        <p className="text-slate-500 truncate mt-0.5">{r.detectionReason}</p>
                      </div>
                      <span className="font-mono uppercase font-semibold text-indigo-700 dark:text-indigo-400 shrink-0">
                        {r.enforcementStatus}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </StudentShell>
  );
}
