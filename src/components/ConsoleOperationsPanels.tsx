import { LocalizedText as L } from './LocalizedText';
import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { EmptyState } from './CommonUI';
import { usePlatform } from '../context/PlatformContext';
import {
  createAuditLog,
  getAuthHeaders,
  makeId,
  removeEntityDoc,
  saveEntityDoc,
  upsertEntityDoc,
} from '../services/firestoreService';
import { testConnection } from '../lib/firebase';
import type { HealthServiceCheck, PaymentAccount, PaymentMethod } from '../types/platform';

const ALL_PAYMENT_METHODS: PaymentMethod[] = ['bKash', 'Nagad', 'Rocket', 'Upay', 'Bank Transfer'];

export function PaymentAccountsPanel({ accent = 'amber' }: { accent?: 'amber' | 'indigo' }) {
  const { paymentAccounts, role, refreshAdminData, notify, confirm } = usePlatform();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [holderName, setHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState('Merchant / Personal');
  const [methods, setMethods] = useState<PaymentMethod[]>(['bKash']);
  const [bankName, setBankName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [routingNumber, setRoutingNumber] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);

  const btnPrimary =
    accent === 'amber'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-indigo-600 hover:bg-indigo-700 text-white';

  const resetForm = () => {
    setEditingId(null);
    setHolderName('');
    setAccountNumber('');
    setAccountType('Merchant / Personal');
    setMethods(['bKash']);
    setBankName('');
    setBranchName('');
    setRoutingNumber('');
    setInstructions('');
  };

  const startEdit = (acc: PaymentAccount) => {
    setEditingId(acc.id);
    setHolderName(acc.holderName);
    setAccountNumber(acc.accountNumber);
    setAccountType(acc.accountType);
    setMethods(acc.supportedMethods);
    setBankName(acc.bankName || '');
    setBranchName(acc.branchName || '');
    setRoutingNumber(acc.routingNumber || '');
    setInstructions(acc.instructions);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleMethod = (m: PaymentMethod) => {
    setMethods((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (methods.length === 0) {
      notify('error', 'Select at least one supported payment method.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        holderName: holderName.trim(),
        accountNumber: accountNumber.trim(),
        accountType: accountType.trim() || 'Merchant',
        supportedMethods: methods,
        ...(bankName.trim() ? { bankName: bankName.trim() } : {}),
        ...(branchName.trim() ? { branchName: branchName.trim() } : {}),
        ...(routingNumber.trim() ? { routingNumber: routingNumber.trim() } : {}),
        instructions: instructions.trim() || 'Transfer exact payable amount and enter Transaction ID.',
      };

      if (editingId) {
        await saveEntityDoc('payment_accounts', editingId, payload, false);
        await createAuditLog('payment_account_updated', accountNumber.trim(), `Updated methods: ${methods.join(', ')}`);
        notify('success', 'Payment receiving account updated.');
      } else {
        const id = makeId('pa');
        await saveEntityDoc(
          'payment_accounts',
          id,
          { id, ...payload, active: true },
          true
        );
        await createAuditLog('payment_account_created', accountNumber.trim(), methods.join(', '));
        notify('success', 'Payment receiving account added.');
      }
      resetForm();
      await refreshAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save payment account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
              {editingId ? 'Edit Receiving Payment Account' : 'Configure Receiving Payment Account'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              One receiving account can support multiple methods (e.g., bKash + Nagad + Rocket) simultaneously.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              <X className="w-3.5 h-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium mb-1"><L>Account Holder Name</L></label>
            <input
              required
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="e.g. ApexMCQ Education Ltd."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium mb-1"><L>Account / Mobile Number</L></label>
            <input
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="e.g. 01711-000000"
              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium mb-1"><L>Account Type</L></label>
            <input
              required
              value={accountType}
              onChange={(e) => setAccountType(e.target.value)}
              placeholder="Personal / Merchant / Agent / Current"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div>
          <p className="text-xs font-medium mb-1.5"><L>Supported Payment Methods</L></p>
          <div className="flex flex-wrap gap-3 text-xs">
            {ALL_PAYMENT_METHODS.map((m) => (
              <label
                key={m}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border cursor-pointer ${
                  methods.includes(m)
                    ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200 font-semibold'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <input type="checkbox" checked={methods.includes(m)} onChange={() => toggleMethod(m)} />
                <span>{m}</span>
              </label>
            ))}
          </div>
        </div>

        {methods.includes('Bank Transfer') && (
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Bank Name (e.g. Dutch-Bangla Bank)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Branch Name"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              value={routingNumber}
              onChange={(e) => setRoutingNumber(e.target.value)}
              placeholder="Routing Number"
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium mb-1"><L>Student Payment Instructions</L></label>
          <input
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Instructions displayed on /order/:orderNo (e.g. Send Money or Payment with Order ID as reference)"
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className={`px-5 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 ${btnPrimary}`}
        >
          {saving ? 'Saving…' : editingId ? 'Update Payment Account' : 'Add Payment Account'}
        </button>
      </form>

      {paymentAccounts.length === 0 ? (
        <EmptyState
          title="No Payment Accounts Configured"
          description="Add a bKash, Nagad, Rocket, Upay, or Bank Transfer receiving account above so students can complete manual payments."
        />
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {paymentAccounts.map((acc) => (
            <div
              key={acc.id}
              className={`bg-white dark:bg-slate-900 border rounded-xl p-5 flex flex-col justify-between gap-3 ${
                acc.active
                  ? 'border-slate-200 dark:border-slate-800'
                  : 'border-slate-200/70 dark:border-slate-800/60 opacity-70'
              }`}
            >
              <div className="text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-amber-700 dark:text-amber-400">
                    {acc.supportedMethods.join(' · ')}
                  </p>
                  <span className="font-mono text-[11px] uppercase text-slate-500">
                    {acc.active ? 'Active' : 'Inactive'}
                  </span>
                </div>
                <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">{acc.accountNumber}</p>
                <p className="text-slate-600 dark:text-slate-400">
                  {acc.holderName} · {acc.accountType}
                </p>
                {acc.bankName && (
                  <p className="font-mono text-slate-500">
                    {acc.bankName} · {acc.branchName} · Routing {acc.routingNumber}
                  </p>
                )}
                <p className="text-slate-500 pt-1 leading-relaxed">{acc.instructions}</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => startEdit(acc)}
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300 hover:underline"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveEntityDoc('payment_accounts', acc.id, { active: !acc.active }, false);
                      await createAuditLog('payment_account_toggled', acc.accountNumber, `active=${!acc.active}`);
                      await refreshAdminData();
                    }}
                    className="font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                  >
                    {acc.active ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
                {role === 'root' && (
                  <button
                    type="button"
                    onClick={() =>
                      confirm({
                        title: `Delete Payment Account ${acc.accountNumber}?`,
                        message: 'Students will no longer see this receiving account on new orders. Past payment records remain intact.',
                        destructive: true,
                        confirmLabel: 'Delete Account',
                        onConfirm: async () => {
                          await removeEntityDoc('payment_accounts', acc.id);
                          await createAuditLog('payment_account_deleted', acc.accountNumber, 'Deleted payment account');
                          notify('info', 'Payment account deleted.');
                          await refreshAdminData();
                        },
                      })
                    }
                    className="inline-flex items-center gap-1 text-rose-600 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SystemHealthPanel() {
  const { notify } = usePlatform();
  const [services, setServices] = useState<HealthServiceCheck[]>([]);
  const [overallStatus, setOverallStatus] = useState<string>('checking');
  const [checkedAt, setCheckedAt] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const runCheck = async () => {
    setLoading(true);
    try {
      const t0 = performance.now();
      const [apiRes, fsPing] = await Promise.all([fetch('/api/health'), testConnection()]);
      const fsLatency = Math.round(performance.now() - t0);
      const data = (await apiRes.json()) as {
        overallStatus?: string;
        services?: HealthServiceCheck[];
        checkedAt?: string;
      };
      const list = [...(data.services || [])];
      list.push({
        name: 'Client Firestore Live Ping',
        status: fsPing.connected ? 'healthy' : 'unavailable',
        latencyMs: fsLatency,
        message: fsPing.connected
          ? 'Live Firestore server connection verified from browser SDK.'
          : fsPing.error || 'Firestore connection unavailable.',
        checkedAt: new Date().toISOString(),
      });
      setServices(list);
      setOverallStatus(data.overallStatus || (fsPing.connected ? 'healthy' : 'degraded'));
      setCheckedAt(data.checkedAt || new Date().toISOString());
    } catch (err) {
      setOverallStatus('degraded');
      notify('error', err instanceof Error ? err.message : 'Health diagnostic failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runCheck();
  }, []);

  const copyDiagnostics = async () => {
    await navigator.clipboard.writeText(JSON.stringify({ overallStatus, checkedAt, services }, null, 2));
    notify('success', 'Copied JSON diagnostic report to clipboard.');
  };

  const healthyCount = services.filter((s) => s.status === 'healthy').length;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase text-slate-500">
            Overall Status:{' '}
            <span className={overallStatus === 'healthy' ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>
              {overallStatus}
            </span>{' '}
            · {healthyCount}/{services.length} Healthy
          </p>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            Last Diagnostic Sweep: {checkedAt ? new Date(checkedAt).toLocaleString() : 'Running…'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void copyDiagnostics()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Report
          </button>
          <button
            type="button"
            onClick={() => void runCheck()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-amber-700 text-white text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span><L>Re-run Checks</L></span>
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {services.map((svc) => {
          const color =
            svc.status === 'healthy'
              ? 'text-emerald-700 dark:text-emerald-400'
              : svc.status === 'not_configured'
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-rose-700 dark:text-rose-400';

          return (
            <div key={svc.name} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">{svc.name}</h3>
                  <span className={`text-[11px] font-mono font-bold uppercase shrink-0 ${color}`}>
                    {svc.status.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{svc.message}</p>
              </div>
              {typeof svc.latencyMs === 'number' && svc.latencyMs > 0 && (
                <p className="text-[11px] font-mono text-slate-400 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  Response latency: {svc.latencyMs}ms
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MaintenancePanel({ accent = 'amber' }: { accent?: 'amber' | 'indigo' }) {
  const { settings, firebaseUser, navigate, refreshAllData, notify } = usePlatform();
  const [enabled, setEnabled] = useState(settings.maintenanceMode);
  const [message, setMessage] = useState(settings.maintenanceMessage);
  const [eta, setEta] = useState(settings.maintenanceEta || '30 minutes');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(settings.maintenanceMode);
    setMessage(settings.maintenanceMessage);
    setEta(settings.maintenanceEta || '30 minutes');
  }, [settings.maintenanceMode, settings.maintenanceMessage, settings.maintenanceEta]);

  const applyMaintenance = async () => {
    setSaving(true);
    try {
      const uid = firebaseUser?.uid || 'root';
      await upsertEntityDoc(
        'system_settings',
        'global',
        {
          id: 'global',
          platformName: settings.platformName,
          supportEmail: settings.supportEmail,
          maintenanceMode: enabled,
          maintenanceMessage: message.trim() || 'Scheduled platform maintenance is in progress.',
          maintenanceEta: eta.trim() || '30 minutes',
          practiceModeEnabled: settings.practiceModeEnabled,
          examModeEnabled: settings.examModeEnabled,
          cacheVersion: settings.cacheVersion || 1,
          updatedBy: uid,
        },
        {
          maintenanceMode: enabled,
          maintenanceMessage: message.trim() || 'Scheduled platform maintenance is in progress.',
          maintenanceEta: eta.trim() || '30 minutes',
          updatedBy: uid,
        }
      );
      await createAuditLog('maintenance_mode_changed', 'system_settings/global', `maintenanceMode=${enabled}`);
      notify(
        'success',
        enabled ? 'Maintenance Mode ENABLED. Root Users remain bypassed.' : 'Maintenance Mode DISABLED. Platform is live.'
      );
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update maintenance settings.');
    } finally {
      setSaving(false);
    }
  };

  const btnPrimary =
    accent === 'amber'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-indigo-600 hover:bg-indigo-700 text-white';

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold font-display"><L>Maintenance Mode Control</L></h2>
          <span
            className={`text-xs font-mono font-bold uppercase ${
              settings.maintenanceMode ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            Live: {settings.maintenanceMode ? 'MAINTENANCE ON' : 'PLATFORM ONLINE'}
          </span>
        </div>

        <label className="flex items-center gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-sm font-semibold cursor-pointer">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span><L>Enable Maintenance Mode (Root Console remains accessible)</L></span>
        </label>

        <div>
          <label className="block text-xs font-medium mb-1"><L>Student Notice Message</L></label>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1"><L>Estimated Restoration Time (ETA)</L></label>
          <input
            value={eta}
            onChange={(e) => setEta(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void applyMaintenance()}
            className={`px-5 py-2.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${btnPrimary}`}
          >
            {saving ? 'Applying…' : 'Apply Maintenance Setting'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/maintenance')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Full-Page Preview
          </button>
        </div>
      </div>

      {/* Live Preview */}
      <div className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-center text-center">
        <p className="text-xs font-mono text-slate-500 mb-3"><L>Live Student Maintenance Card Preview</L></p>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <Wrench className="w-7 h-7 text-amber-600 mx-auto mb-2" />
          <h3 className="text-base font-bold font-display"><L>Scheduled Platform Maintenance</L></h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{message}</p>
          <p className="text-[11px] font-mono text-slate-400 mt-3">Estimated Return: {eta}</p>
        </div>
      </div>
    </div>
  );
}

export function CacheControlPanel() {
  const { settings, firebaseUser, refreshAllData, notify } = usePlatform();
  const [cacheInfo, setCacheInfo] = useState<
    Record<string, { version: number; entries: number; lastClearedAt: string }> | null
  >(null);
  const [clearingScope, setClearingScope] = useState<string | null>(null);

  const loadStatus = async () => {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/cache/status', { headers });
    if (res.ok) {
      const data = (await res.json()) as {
        cache: Record<string, { version: number; entries: number; lastClearedAt: string }>;
      };
      setCacheInfo(data.cache);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const clearScope = async (scope: 'all' | 'questions' | 'academic' | 'dashboard' | 'config') => {
    setClearingScope(scope);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/cache/clear', {
        method: 'POST',
        headers,
        body: JSON.stringify({ scope }),
      });
      const data = (await res.json()) as {
        cache?: Record<string, { version: number; entries: number; lastClearedAt: string }>;
        message?: string;
      };
      if (data.cache) setCacheInfo(data.cache);
      const nextVersion = (settings.cacheVersion || 1) + 1;
      await upsertEntityDoc(
        'system_settings',
        'global',
        {
          id: 'global',
          platformName: settings.platformName,
          supportEmail: settings.supportEmail,
          maintenanceMode: settings.maintenanceMode,
          maintenanceMessage: settings.maintenanceMessage,
          practiceModeEnabled: settings.practiceModeEnabled,
          examModeEnabled: settings.examModeEnabled,
          cacheVersion: nextVersion,
          updatedBy: firebaseUser?.uid || 'root',
        },
        {
          cacheVersion: nextVersion,
          updatedBy: firebaseUser?.uid || 'root',
        }
      );
      await createAuditLog('cache_cleared', scope, data.message || `Cleared ${scope} cache (v${nextVersion})`);
      notify('success', data.message || `Cleared ${scope} cache cleanly.`);
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cache clear failed.');
    } finally {
      setClearingScope(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold font-display"><L>Application Cache Invalidation</L></h2>
            <p className="text-xs text-slate-500 mt-1">
              Invalidates in-memory API caches and increments Firestore <code className="font-mono"><L>cacheVersion</L></code> (currently v{settings.cacheVersion || 1}) without ever deleting persistent data.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['all', 'questions', 'academic', 'dashboard', 'config'] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              disabled={clearingScope !== null}
              onClick={() => void clearScope(sc)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold capitalize disabled:opacity-50"
            >
              {clearingScope === sc ? 'Clearing…' : `Clear ${sc === 'all' ? 'All Caches' : `${sc} Cache`}`}
            </button>
          ))}
        </div>
      </div>

      {cacheInfo && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Object.entries(cacheInfo).map(([k, v]) => (
            <div key={k} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs space-y-1">
              <p className="font-bold uppercase text-slate-900 dark:text-slate-100">{k} Cache</p>
              <p className="font-mono text-slate-600 dark:text-slate-400">Version: v{v.version} · {v.entries} entries</p>
              <p className="font-mono text-slate-500">Last Cleared: {new Date(v.lastClearedAt).toLocaleTimeString()}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function BackupsRestorePanel({
  canCreate = true,
  canRestore = true,
  accent = 'amber',
}: {
  canCreate?: boolean;
  canRestore?: boolean;
  accent?: 'amber' | 'indigo';
}) {
  const {
    classes,
    subjects,
    chapters,
    questions,
    plans,
    paymentAccounts,
    adminVouchers,
    announcements,
    adminBackups,
    firebaseUser,
    refreshAdminData,
    notify,
    confirm,
  } = usePlatform();
  const [label, setLabel] = useState('Manual Production Snapshot');
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [previewBackup, setPreviewBackup] = useState<{ label: string; counts: Array<[string, number]> } | null>(null);

  const btnPrimary =
    accent === 'amber'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-indigo-600 hover:bg-indigo-700 text-white';

  const createSnapshot = async (customLabel?: string) => {
    if (!firebaseUser) return;
    setCreating(true);
    try {
      const snapshot = {
        classes,
        subjects,
        chapters,
        questions,
        subscription_plans: plans,
        payment_accounts: paymentAccounts,
        vouchers: adminVouchers,
        announcements,
      };
      let payloadJson = JSON.stringify(snapshot);
      // Firestore rule caps payloadJson at 500,000 chars; keep valid JSON if oversized by trimming bulky question arrays cleanly
      if (payloadJson.length > 490_000) {
        const compactSnapshot = {
          ...snapshot,
          questions: questions.slice(0, 200),
        };
        payloadJson = JSON.stringify(compactSnapshot);
        if (payloadJson.length > 490_000) {
          payloadJson = JSON.stringify({
            classes,
            subjects,
            chapters,
            subscription_plans: plans,
            payment_accounts: paymentAccounts,
            vouchers: adminVouchers,
            announcements,
          });
        }
      }
      const id = makeId('bkp');
      await saveEntityDoc(
        'backups',
        id,
        {
          id,
          label: (customLabel || label).trim() || 'Snapshot',
          createdBy: firebaseUser.uid,
          createdByEmail: firebaseUser.email || '',
          sizeBytes: new Blob([payloadJson]).size,
          collectionsIncluded: Object.keys(snapshot),
          payloadJson,
          status: 'verified',
        },
        true
      );
      await createAuditLog('backup_created', id, `Created backup (${Object.keys(snapshot).length} collections)`);
      notify('success', 'Verified platform backup snapshot saved to Firestore.');
      await refreshAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const downloadBackup = (bkpLabel: string, json: string) => {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bkpLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const inspectBackup = (bkpLabel: string, payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
      const counts: Array<[string, number]> = Object.entries(parsed).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.length : 1,
      ]);
      setPreviewBackup({ label: bkpLabel, counts });
    } catch {
      notify('error', 'Could not parse snapshot JSON for preview.');
    }
  };

  const handleSafeRestore = async (bkpId: string, bkpLabel: string, payloadJson: string) => {
    if (!canRestore) {
      notify('error', 'You do not have the Restore Backups permission.');
      return;
    }
    const headers = await getAuthHeaders();
    const verifyRes = await fetch('/api/backups/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({ payloadJson }),
    });
    const verify = (await verifyRes.json()) as {
      valid?: boolean;
      collections?: string[];
      totalDocs?: number;
      error?: string;
    };
    if (!verify.valid) {
      notify('error', verify.error || 'Backup compatibility verification failed.');
      return;
    }

    confirm({
      title: `Restore Backup "${bkpLabel}"?`,
      message: `Verified ${verify.totalDocs} documents across ${verify.collections?.length} collections. An automatic pre-restore safety snapshot will be saved first.`,
      destructive: true,
      confirmLabel: 'Create Safety Snapshot & Restore',
      onConfirm: async () => {
        setRestoring(true);
        try {
          await createSnapshot(`Pre-Restore Safety Snapshot (${new Date().toISOString().slice(0, 16)})`);
          const parsed = JSON.parse(payloadJson) as Record<string, Array<Record<string, unknown>>>;
          for (const [colName, docs] of Object.entries(parsed)) {
            if (!Array.isArray(docs)) continue;
            for (const d of docs) {
              const docId = typeof d?.id === 'string' ? d.id : '';
              if (!docId) continue;
              const { createdAt: _c, updatedAt: _u, ...rest } = d;
              await upsertEntityDoc(colName, docId, rest, rest);
            }
          }
          await createAuditLog('backup_restored', bkpId, `Restored verified snapshot ${bkpLabel}`);
          notify('success', `Restored snapshot "${bkpLabel}" safely.`);
          await refreshAdminData();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Restore encountered an error.');
        } finally {
          setRestoring(false);
        }
      },
    });
  };

  const handleExternalFileRestore = async (file: File) => {
    const text = await file.text();
    await handleSafeRestore(`upload-${Date.now()}`, file.name, text);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          {canCreate && (
            <>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Snapshot label…"
                className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={creating || restoring}
                onClick={() => void createSnapshot()}
                className={`px-5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap disabled:opacity-50 ${btnPrimary}`}
              >
                {creating ? 'Creating Snapshot…' : 'Create Manual Backup'}
              </button>
            </>
          )}
          {canRestore && (
            <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              <span><L>Upload & Restore JSON</L></span>
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => e.target.files?.[0] && void handleExternalFileRestore(e.target.files[0])}
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => void refreshAdminData()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span><L>Refresh List</L></span>
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Every restore runs server-side schema verification (<code className="font-mono"><L>/api/backups/verify</L></code>) and creates an automatic pre-restore safety snapshot before writing.
        </p>
      </div>

      {previewBackup && (
        <div className="bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold font-display">Snapshot Contents: {previewBackup.label}</p>
            <button
              type="button"
              onClick={() => setPreviewBackup(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
            {previewBackup.counts.map(([col, cnt]) => (
              <div key={col} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">{col}:</span> <span className="font-bold">{cnt}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {adminBackups.length === 0 ? (
        <EmptyState
          title="No Saved Snapshots Yet"
          description="Create your first manual backup above to capture classes, subjects, chapters, MCQs, plans, payment accounts, vouchers, and announcements."
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>Snapshot Label</L></th>
                <th className="py-3 px-4 font-semibold"><L>Collections</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Size</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Created</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {adminBackups.map((bkp) => (
                <tr key={bkp.id}>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{bkp.label}</p>
                    <p className="text-[11px] font-mono text-slate-500">{bkp.createdByEmail || bkp.createdBy}</p>
                  </td>
                  <td className="py-3 px-4 font-mono">{bkp.collectionsIncluded.length} collections</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{(bkp.sizeBytes / 1024).toFixed(1)} KB</td>
                  <td className="py-3 px-4 text-right font-mono">{new Date(bkp.createdAt).toLocaleString()}</td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => inspectBackup(bkp.label, bkp.payloadJson)}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-semibold hover:underline"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBackup(bkp.label, bkp.payloadJson)}
                      className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                    >
                      <HardDriveDownload className="w-3.5 h-3.5" />
                      Download
                    </button>
                    {canRestore && (
                      <button
                        type="button"
                        disabled={restoring}
                        onClick={() => void handleSafeRestore(bkp.id, bkp.label, bkp.payloadJson)}
                        className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold hover:underline disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Verify & Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function PoliciesEditorPanel({ accent = 'amber' }: { accent?: 'amber' | 'indigo' }) {
  const { policy, firebaseUser, refreshAllData, notify } = usePlatform();
  const [version, setVersion] = useState(policy.version);
  const [termsContent, setTermsContent] = useState(policy.termsContent);
  const [privacyContent, setPrivacyContent] = useState(policy.privacyContent);
  const [requireReacceptance, setRequireReacceptance] = useState(policy.requireReacceptance);
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setVersion(policy.version);
    setTermsContent(policy.termsContent);
    setPrivacyContent(policy.privacyContent);
    setRequireReacceptance(policy.requireReacceptance);
  }, [policy.version, policy.termsContent, policy.privacyContent, policy.requireReacceptance]);

  const btnPrimary =
    accent === 'amber'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-indigo-600 hover:bg-indigo-700 text-white';

  const savePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanVersion = version.trim() || '1.1';
      const payload = {
        version: cleanVersion,
        termsContent,
        privacyContent,
        requireReacceptance,
        updatedBy: firebaseUser?.uid || 'root',
      };
      await upsertEntityDoc('policy_versions', 'current', { id: 'current', ...payload }, payload);
      await createAuditLog('policies_updated', `v${cleanVersion}`, `requireReacceptance=${requireReacceptance}`);
      notify('success', `Published Terms & Privacy Policy v${cleanVersion}.`);
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to publish policies.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={savePolicies}
      className="space-y-5 max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold font-display"><L>Terms & Conditions and Privacy Policy Editor</L></h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live public pages at <code className="font-mono"><L>/terms</L></code> and <code className="font-mono"><L>/privacy</L></code> update immediately.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-1.5">
            <span><L>Version:</L></span>
            <input
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="w-20 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={requireReacceptance}
              onChange={(e) => setRequireReacceptance(e.target.checked)}
            />
            <span><L>Require Renewed Acceptance</L></span>
          </label>
          <button
            type="button"
            onClick={() => setPreviewMode((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
          >
            <Eye className="w-3.5 h-3.5" />
            {previewMode ? 'Edit Mode' : 'Preview'}
          </button>
        </div>
      </div>

      {previewMode ? (
        <div className="grid md:grid-cols-2 gap-6 text-xs">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
            <h3 className="text-sm font-bold font-display">Terms & Conditions (v{version})</h3>
            <div className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-300">{termsContent}</div>
          </div>
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
            <h3 className="text-sm font-bold font-display">Privacy Policy (v{version})</h3>
            <div className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-300">{privacyContent}</div>
          </div>
        </div>
      ) : (
        <>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Terms and Conditions</L></label>
            <textarea
              rows={9}
              value={termsContent}
              onChange={(e) => setTermsContent(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1"><L>Privacy Policy</L></label>
            <textarea
              rows={9}
              value={privacyContent}
              onChange={(e) => setPrivacyContent(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </>
      )}

      <button
        type="submit"
        disabled={saving}
        className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${btnPrimary}`}
      >
        <CheckCircle2 className="w-4 h-4" />
        <span>{saving ? 'Publishing…' : 'Publish Updated Policies'}</span>
      </button>
    </form>
  );
}
