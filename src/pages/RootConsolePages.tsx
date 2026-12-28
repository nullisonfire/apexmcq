import { LocalizedText as L } from '../components/LocalizedText';
import { translateUiText, useAppLanguage } from '../lib/i18n';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Crown,
  Database,
  FileText,
  GraduationCap,
  Headphones,
  KeyRound,
  LayoutDashboard,
  Lock,
  Mail,
  Megaphone,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  RotateCcw,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import {
  EmptyState,
  PerformanceLineChart,
  SkeletonRows,
  SubjectBarChart,
} from '../components/CommonUI';
import { Button, SlideDrawer } from '../components/DesignSystem';
import { LanguageToggle, PorikkhaBrand } from '../components/AppShells';
import {
  BackupsRestorePanel,
  CacheControlPanel,
  MaintenancePanel,
  PaymentAccountsPanel,
  PoliciesEditorPanel,
  SystemHealthPanel,
} from '../components/ConsoleOperationsPanels';
import {
  AdminAnnouncementsSection,
  AdminAuditLogsSection,
  AdminEmailsSection,
  AdminPaymentsSection,
  AdminUsersSection,
} from './AdminConsolePages';
import { AdminHijackReportsSection, RootSecurityCenterSection } from './SecurityConsolePages';
import { usePlatform } from '../context/PlatformContext';
import {
  createAuditLog,
  resetWholePlatformFirestore,
  seedInitialFirestoreIfEmpty,
  upsertEntityDoc,
} from '../services/firestoreService';
import { resetPlatformSecurityServer, syncRoleToSecurityServer } from '../services/securityApi';
import { ALL_PERMISSIONS, isSubscriptionActive } from '../utils/platformLogic';
import { FIREBASE_META } from '../lib/firebase';
import type { PermissionKey } from '../types/platform';

interface RootNavItem {
  label: string;
  to: string;
  sub: string;
  group: 'Governance' | 'Operations & Compliance' | 'Platform Oversight';
  icon: React.ComponentType<{ className?: string }>;
  badgeKey?: 'pendingPayments' | 'pendingReports';
}

const ROOT_NAV: RootNavItem[] = [
  // Governance
  { label: 'Executive Dashboard', to: '/root', sub: '', group: 'Governance', icon: LayoutDashboard },
  { label: 'Security Center', to: '/root/security', sub: 'security', group: 'Governance', icon: ShieldAlert },
  { label: 'Live Support Inbox', to: '/support/inbox', sub: 'support-inbox', group: 'Governance', icon: Headphones },
  { label: 'Admin Management', to: '/root/admins', sub: 'admins', group: 'Governance', icon: UserCog },
  { label: 'Permission Matrix', to: '/root/permissions', sub: 'permissions', group: 'Governance', icon: KeyRound },
  { label: 'Platform Settings', to: '/root/settings', sub: 'settings', group: 'Governance', icon: Settings },
  // Operations & Compliance
  { label: 'Payment Accounts', to: '/root/payments', sub: 'payments', group: 'Operations & Compliance', icon: CreditCard },
  { label: 'System Health', to: '/root/system-health', sub: 'system-health', group: 'Operations & Compliance', icon: Activity },
  { label: 'Maintenance Mode', to: '/root/maintenance', sub: 'maintenance', group: 'Operations & Compliance', icon: Wrench },
  { label: 'Cache Control', to: '/root/cache', sub: 'cache', group: 'Operations & Compliance', icon: Database },
  { label: 'Backups & Restore', to: '/root/backups', sub: 'backups', group: 'Operations & Compliance', icon: Archive },
  { label: 'Terms & Privacy Editor', to: '/root/policies', sub: 'policies', group: 'Operations & Compliance', icon: FileText },
  // Platform Oversight
  { label: 'All Users & Access', to: '/root/users', sub: 'users', group: 'Platform Oversight', icon: Users },
  { label: 'Hijack Reports', to: '/root/hijack-reports', sub: 'hijack-reports', group: 'Platform Oversight', icon: Shield },
  {
    label: 'Payment Verification',
    to: '/root/payment-verification',
    sub: 'payment-verification',
    group: 'Platform Oversight',
    icon: Wallet,
    badgeKey: 'pendingPayments',
  },
  { label: 'Announcements', to: '/root/announcements', sub: 'announcements', group: 'Platform Oversight', icon: Megaphone },
  { label: 'Email Center', to: '/root/emails', sub: 'emails', group: 'Platform Oversight', icon: Mail },
  { label: 'Audit Logs', to: '/root/audit-logs', sub: 'audit-logs', group: 'Platform Oversight', icon: ClipboardList },
];

const NAV_GROUPS: Array<RootNavItem['group']> = [
  'Governance',
  'Operations & Compliance',
  'Platform Oversight',
];

const PERMISSION_PRESETS: Array<{
  label: string;
  description: string;
  permissions: PermissionKey[];
}> = [
  {
    label: 'Content Moderator',
    description: 'Academic taxonomy, MCQs, JSON/AI imports, and question reports.',
    permissions: [
      'view_dashboard',
      'manage_classes',
      'manage_subjects',
      'manage_chapters',
      'add_mcqs',
      'edit_mcqs',
      'delete_mcqs',
      'import_json_questions',
      'use_ai_question_import',
      'approve_ai_imports',
    ],
  },
  {
    label: 'Finance Admin',
    description: 'Manual payment approvals, plans, vouchers, and payment accounts.',
    permissions: [
      'view_dashboard',
      'view_users',
      'view_payments',
      'approve_payments',
      'reject_payments',
      'manage_payment_instructions',
      'manage_subscription_plans',
      'create_vouchers',
    ],
  },
  {
    label: 'Support Admin',
    description: 'User support, access moderation, announcements, and email tools.',
    permissions: [
      'view_dashboard',
      'view_users',
      'manage_users',
      'revoke_user_access',
      'ban_users',
      'manage_announcements',
      'send_emails',
      'view_payments',
    ],
  },
  {
    label: `Full Admin (${ALL_PERMISSIONS.length}/${ALL_PERMISSIONS.length})`,
    description: 'Enables every granular admin permission in the matrix.',
    permissions: ALL_PERMISSIONS.map((p) => p.key),
  },
  {
    label: 'Clear All',
    description: 'Removes all delegated admin permissions.',
    permissions: [],
  },
];

export function RootConsoleRouter({ subPath }: { subPath: string }) {
  const {
    navigate,
    role,
    firebaseUser,
    authLoading,
    adminLoading,
    adminPayments,
    adminReports,
    settings,
    theme,
    toggleTheme,
    signInWithGoogle,
    refreshAdminData,
  } = usePlatform();

  const language = useAppLanguage();
  const t = (value: string) => translateUiText(value, language);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [selectedPermAdminUid, setSelectedPermAdminUid] = useState<string>('');
  const [syncing, setSyncing] = useState(false);

  const cleanSub = subPath.replace(/^\/+/, '').replace(/\/+$/, '');

  const pendingPaymentsCount = adminPayments.filter((p) => p.status === 'pending').length;
  const pendingReportsCount = adminReports.filter((r) => r.status === 'pending').length;

  const badgeCount = (key?: RootNavItem['badgeKey']) => {
    if (key === 'pendingPayments') return pendingPaymentsCount;
    if (key === 'pendingReports') return pendingReportsCount;
    return 0;
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6" data-console="root">
        <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-amber-700 dark:text-amber-400">
            <ShieldAlert className="w-5 h-5" />
            <p className="text-sm font-bold font-display"><L>Verifying Root Governance Session…</L></p>
          </div>
          <SkeletonRows rows={3} />
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-4 sm:p-6" data-console="root">
        <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 sm:p-8 text-center space-y-5 animate-fade-up">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-amber-700 dark:text-amber-400" />
          </div>
          <div>
            <p className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400 mb-1">
              Governance Control Center
            </p>
            <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
              Root Governance Sign-In
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
              Sign in with your verified Root Google account to manage Admins, granular permissions, backups, maintenance mode, and platform settings.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <Button fullWidth size="lg" variant="root" onClick={() => void signInWithGoogle()}>
              Sign In with Google
            </Button>
            <Button fullWidth size="sm" variant="secondary" onClick={() => navigate('/')}>
              Return to Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (role !== 'root') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <EmptyState
          title="Root Console Access Denied"
          description="Only Root Users authenticated via server environment configuration can access governance, permissions, backups, and maintenance controls."
          actionLabel={role === 'admin' ? 'Open Admin Console' : 'Return to Dashboard'}
          onAction={() => navigate(role === 'admin' ? '/admin' : '/dashboard')}
        />
      </div>
    );
  }

  const handleOpenPermissionsFor = (uid: string) => {
    setSelectedPermAdminUid(uid);
    navigate('/root/permissions');
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      await refreshAdminData();
    } finally {
      setSyncing(false);
    }
  };

  const activeNav =
    ROOT_NAV.find((item) => item.sub === cleanSub) ||
    (cleanSub === 'restore' ? ROOT_NAV.find((item) => item.sub === 'backups') : ROOT_NAV[0]);

  const renderView = () => {
    switch (cleanSub) {
      case '':
        return <RootDashboardSection onOpenSection={(to) => navigate(to)} />;
      case 'security':
        return <RootSecurityCenterSection />;
      case 'hijack-reports':
        return <AdminHijackReportsSection />;
      case 'admins':
        return <RootAdminsSection onConfigurePermissions={handleOpenPermissionsFor} />;
      case 'permissions':
        return (
          <RootPermissionsMatrixSection
            initialSelectedUid={selectedPermAdminUid}
            onSelectedUidChange={setSelectedPermAdminUid}
          />
        );
      case 'payments':
        return <PaymentAccountsPanel accent="amber" />;
      case 'settings':
        return <RootSettingsSection />;
      case 'system-health':
        return <SystemHealthPanel />;
      case 'maintenance':
        return <MaintenancePanel accent="amber" />;
      case 'cache':
        return <CacheControlPanel />;
      case 'backups':
      case 'restore':
        return <BackupsRestorePanel canCreate canRestore accent="amber" />;
      case 'policies':
        return <PoliciesEditorPanel accent="amber" />;
      case 'users':
        return <AdminUsersSection />;
      case 'payment-verification':
        return <AdminPaymentsSection />;
      case 'announcements':
        return <AdminAnnouncementsSection />;
      case 'emails':
        return <AdminEmailsSection />;
      case 'audit-logs':
        return <AdminAuditLogsSection />;
      default:
        return <RootDashboardSection onOpenSection={(to) => navigate(to)} />;
    }
  };

  const renderSidebarNav = (isMobile = false, isCollapsed = false) => (
    <nav aria-label="Root Console Navigation" className="flex-1 overflow-y-auto p-2.5 space-y-4">
      {NAV_GROUPS.map((group) => {
        const items = ROOT_NAV.filter((n) => n.group === group);
        return (
          <div key={group} className="space-y-0.5">
            {!isCollapsed && (
              <p className="px-3 pb-1 text-[11px] font-medium text-slate-500">
                {group}
              </p>
            )}
            {items.map((item) => {
              const Icon = item.icon;
              const isActive =
                cleanSub === item.sub || (item.sub === 'backups' && cleanSub === 'restore');
              const count = badgeCount(item.badgeKey);
              return (
                <button
                  key={item.to}
                  type="button"
                  title={isCollapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    if (isMobile) setSidebarOpen(false);
                    navigate(item.to);
                  }}
                  className={`w-full min-h-[38px] lg:min-h-[34px] flex items-center ${
                    isCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } gap-2 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer relative ${
                    isActive
                      ? 'bg-amber-600 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!isCollapsed && <span className="truncate">{t(item.label)}</span>}
                  </span>
                  {!isCollapsed && count > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                        isActive ? 'bg-amber-800 text-white' : 'bg-amber-600/20 text-amber-300'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                  {isCollapsed && count > 0 && (
                    <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex" data-console="root">
      {/* Executive Collapsible Root Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 border-r border-slate-800 bg-[#090d16] text-slate-100 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-[72px] px-3.5 flex items-center justify-between border-b border-slate-800 bg-gradient-to-r from-teal-500/10 to-blue-500/5">
          {!collapsed && (
            <button
              type="button"
              onClick={() => navigate('/root')}
              className="text-left pl-1 min-w-0 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2"><PorikkhaBrand compact /><span className="font-display font-bold text-sm text-amber-300 leading-tight truncate"><L>Root Governance</L></span></span>
              <p className="text-[11px] font-mono text-slate-400 truncate max-w-[165px]">
                {firebaseUser.email}
              </p>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand root sidebar' : 'Collapse root sidebar'}
            className="w-9 h-9 mx-auto lg:mx-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {renderSidebarNav(false, collapsed)}

        <div className="p-2.5 border-t border-slate-800 space-y-1">
          <button
            type="button"
            title={collapsed ? 'Open Admin Console' : undefined}
            onClick={() => navigate('/admin')}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-2 px-3'
            } py-2 rounded-lg text-xs font-medium text-indigo-300 hover:bg-slate-900 cursor-pointer`}
          >
            <Shield className="w-4 h-4 shrink-0" />
            {!collapsed && <span><L>Admin Console</L></span>}
          </button>
          <button
            type="button"
            title={collapsed ? 'Student Application' : undefined}
            onClick={() => navigate('/dashboard')}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-2 px-3'
            } py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-900 cursor-pointer`}
          >
            <GraduationCap className="w-4 h-4 shrink-0" />
            {!collapsed && <span><L>Student App</L></span>}
          </button>
        </div>
      </aside>

      {/* Mobile SlideDrawer */}
      <SlideDrawer
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        title="Root Governance"
        darkSurface
        headerContent={
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span className="font-display font-bold text-sm text-amber-400"><L>Root Governance</L></span>
          </div>
        }
        footerContent={
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                navigate('/admin');
              }}
              className="w-full min-h-[42px] flex items-center gap-2 px-3 rounded-lg text-xs font-medium text-indigo-300 hover:bg-slate-900 cursor-pointer"
            >
              <Shield className="w-4 h-4" />
              <span><L>Open Admin Console</L></span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                navigate('/dashboard');
              }}
              className="w-full min-h-[42px] flex items-center gap-2 px-3 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-900 cursor-pointer"
            >
              <GraduationCap className="w-4 h-4" />
              <span><L>Student Application</L></span>
            </button>
          </div>
        }
      >
        {renderSidebarNav(true, false)}
      </SlideDrawer>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[64px] sticky top-0 z-20 bg-white/90 dark:bg-[#0f172a]/90 backdrop-blur-xl border-b border-[var(--border-hairline)] px-3 sm:px-6 flex items-center justify-between gap-3 shadow-sm shadow-slate-900/[0.02]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open root navigation"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden touch-target -ml-2 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="hidden sm:block text-[11px] text-amber-700 dark:text-amber-400 font-semibold truncate leading-none mb-0.5">
                {t('Root Console')} / {t(activeNav?.group || 'Governance')}
              </p>
              <h1 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                {t(activeNav?.label || 'Root Control Center')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            {settings.maintenanceMode && (
              <button
                type="button"
                onClick={() => navigate('/root/maintenance')}
                className="hidden sm:inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span><L>Maintenance Active</L></span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing || adminLoading}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing || adminLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline"><L>Sync</L></span>
            </button>
            <button
              type="button"
              aria-label="Toggle theme"
              onClick={toggleTheme}
              className="w-9 h-9 flex items-center justify-center rounded-lg border border-[var(--border-hairline)] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main key={cleanSub} id="main-content" data-page-motion className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto animate-fade-in">
          {renderView()}
        </main>
      </div>
    </div>
  );
}

function RootDashboardSection({ onOpenSection }: { onOpenSection: (to: string) => void }) {
  const {
    adminUsers,
    adminUserRoles,
    adminSubscriptions,
    adminOrders,
    adminPayments,
    adminReports,
    adminAuditLogs,
    adminBackups,
    classes,
    subjects,
    chapters,
    questions,
    settings,
  } = usePlatform();

  const activeUsers = adminUsers.filter((u) => u.status === 'active').length;
  const bannedUsers = adminUsers.filter((u) => u.status === 'banned').length;
  const revokedUsers = adminUsers.filter((u) => u.status === 'revoked').length;
  const suspendedUsers = adminUsers.filter((u) => u.status === 'suspended').length;

  const activeFullSubs = adminSubscriptions.filter(
    (s) => s.accessScope === 'full' && isSubscriptionActive(s)
  ).length;
  const activeClassSubs = adminSubscriptions.filter(
    (s) => s.accessScope === 'class' && isSubscriptionActive(s)
  ).length;
  const expiredSubs = adminSubscriptions.filter((s) => !isSubscriptionActive(s)).length;

  const approvedPayments = adminPayments.filter((p) => p.status === 'approved');
  const pendingPayments = adminPayments.filter((p) => p.status === 'pending').length;
  const rejectedPayments = adminPayments.filter((p) => p.status === 'rejected').length;
  const totalRevenue = approvedPayments.reduce((acc, p) => acc + p.amountPaid, 0);

  const pendingReports = adminReports.filter((r) => r.status === 'pending').length;
  const rootCount = adminUserRoles.filter((r) => r.role === 'root' && !r.suspended).length;
  const adminCount = adminUserRoles.filter((r) => r.role === 'admin' && !r.suspended).length;

  const methodBreakdown = (['bKash', 'Nagad', 'Rocket', 'Upay', 'Bank Transfer'] as const).map((m) => {
    const count = approvedPayments.filter((p) => p.paymentMethod === m).length;
    const pct = approvedPayments.length > 0 ? Math.round((count / approvedPayments.length) * 100) : 0;
    return { label: m, value: pct, subtitle: `${count} approved` };
  });

  const classDistribution = useMemo(() => {
    const maxCount = Math.max(
      1,
      ...classes.map((c) => questions.filter((q) => q.classId === c.id).length)
    );
    return classes.slice(0, 8).map((c) => {
      const qCount = questions.filter((q) => q.classId === c.id).length;
      return {
        label: c.name,
        value: Math.round((qCount / maxCount) * 100),
        subtitle: `${qCount} MCQs`,
      };
    });
  }, [classes, questions]);

  const activeMcqs = questions.filter((q) => q.status === 'active').length;
  const draftMcqs = questions.filter((q) => q.status === 'draft').length;
  const freeMcqs = questions.filter((q) => q.accessScope === 'free').length;
  const totalExams = adminUsers.reduce((acc, u) => acc + (u.totalExamsAttempted || 0), 0);
  const totalAnswered = adminUsers.reduce((acc, u) => acc + (u.totalQuestionsAttempted || 0), 0);
  const totalCorrect = adminUsers.reduce((acc, u) => acc + (u.totalCorrectAnswers || 0), 0);
  const avgAccuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Executive Action Strip for Pending Queues */}
      {(pendingPayments > 0 || pendingReports > 0 || settings.maintenanceMode) && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
            <p className="font-bold"><L>Executive Attention Queue</L></p>
            <p>
              {pendingPayments} pending manual payment{pendingPayments === 1 ? '' : 's'} ·{' '}
              {pendingReports} open question report{pendingReports === 1 ? '' : 's'} ·{' '}
              Maintenance Mode is {settings.maintenanceMode ? 'ENABLED' : 'OFF'}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingPayments > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('/root/payment-verification')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold"
              >
                <span><L>Review Payments</L></span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {pendingReports > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('/admin/reports')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-950/60"
              >
                <span><L>Inspect Reports</L></span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 5 Categories of Executive KPIs */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500"><L>Registered Users</L></p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{adminUsers.length}</p>
          <p className="text-[11px] font-mono text-slate-500 mt-1.5">
            Act {activeUsers} · Ban {bannedUsers} · Rev {revokedUsers} · Susp {suspendedUsers}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500"><L>Active Subscriptions</L></p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">
            {activeFullSubs + activeClassSubs}
          </p>
          <p className="text-[11px] font-mono text-slate-500 mt-1.5">
            Full {activeFullSubs} · Class {activeClassSubs} · Exp {expiredSubs}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500"><L>Verified Revenue</L></p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            ৳{totalRevenue}
          </p>
          <p className="text-[11px] font-mono text-slate-500 mt-1.5">
            Orders {adminOrders.length} · Pend {pendingPayments} · Rej {rejectedPayments}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500"><L>Academic Bank</L></p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{questions.length} MCQs</p>
          <p className="text-[11px] font-mono text-slate-500 mt-1.5">
            {classes.length}C · {subjects.length}S · {chapters.length}Ch · {freeMcqs} Free · {draftMcqs} Draft ({activeMcqs} Act)
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500"><L>Student Engagement</L></p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{avgAccuracy}% Acc</p>
          <p className="text-[11px] font-mono text-slate-500 mt-1.5">
            {totalExams} Exams · {totalAnswered} Qs Answered
          </p>
        </div>
      </div>

      {/* Governance Quick Actions */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            title: 'Admin Governance',
            metric: `${rootCount} Root · ${adminCount} Admin`,
            to: '/root/admins',
          },
          {
            title: 'System Diagnostics',
            metric: `Cache v${settings.cacheVersion || 1} · ${settings.maintenanceMode ? 'Maint ON' : 'Live'}`,
            to: '/root/system-health',
          },
          {
            title: 'Verified Snapshots',
            metric: `${adminBackups.length} Backup${adminBackups.length === 1 ? '' : 's'} Saved`,
            to: '/root/backups',
          },
          {
            title: 'Audit Trail',
            metric: `${adminAuditLogs.length} Logged Events`,
            to: '/root/audit-logs',
          },
        ].map((card) => (
          <button
            key={card.to}
            type="button"
            onClick={() => onOpenSection(card.to)}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 rounded-xl p-4 transition-colors"
          >
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{card.title}</p>
            <p className="text-[11px] font-mono text-slate-500 mt-1">{card.metric}</p>
          </button>
        ))}
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-bold font-display mb-4"><L>Payment Method Breakdown</L></h2>
          <SubjectBarChart items={methodBreakdown} />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-base font-bold font-display mb-4"><L>Approved Payments Trend</L></h2>
          <PerformanceLineChart
            valueSuffix=" BDT"
            points={approvedPayments
              .slice(0, 8)
              .reverse()
              .map((p, i) => ({
                label: `P${i + 1}`,
                value: p.amountPaid,
              }))}
          />
        </div>
      </div>

      {/* Class Question Distribution & Recent Audit Logs */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold font-display"><L>Question Bank by Class</L></h2>
            <button
              type="button"
              onClick={() => onOpenSection('/admin/questions')}
              className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline"
            >
              Manage MCQs
            </button>
          </div>
          <SubjectBarChart items={classDistribution} />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold font-display"><L>Recent Governance Activity</L></h2>
            <button
              type="button"
              onClick={() => onOpenSection('/root/audit-logs')}
              className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline"
            >
              Full Audit Log
            </button>
          </div>
          {adminAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500"><L>No administrative audit events recorded yet.</L></p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {adminAuditLogs.slice(0, 7).map((log) => (
                <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {log.action}
                    </p>
                    <p className="text-slate-500 truncate mt-0.5">
                      {log.actorEmail} → {log.target}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {log.createdAt ? new Date(log.createdAt).toLocaleTimeString() : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RootAdminsSection({
  onConfigurePermissions,
}: {
  onConfigurePermissions: (uid: string) => void;
}) {
  const language = useAppLanguage();
  const t = (value: string) => translateUiText(value, language);
  const {
    adminUsers,
    adminUserRoles,
    adminPermissions,
    firebaseUser,
    refreshAdminData,
    notify,
    confirm,
  } = usePlatform();

  const [targetEmail, setTargetEmail] = useState('');
  const [selectedCandidateUid, setSelectedCandidateUid] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const rootCount = adminUserRoles.filter((r) => r.role === 'root' && !r.suspended).length;
  const privilegedRoles = adminUserRoles.filter((r) => r.role === 'root' || r.role === 'admin');
  const privilegedUids = new Set(privilegedRoles.map((r) => r.uid));
  const studentCandidates = adminUsers.filter((u) => !privilegedUids.has(u.uid));

  const getPermCount = (uid: string) => {
    const doc = adminPermissions.find((p) => p.uid === uid);
    return doc?.permissions?.length ?? 0;
  };

  const assignAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedUser =
      (selectedCandidateUid
        ? adminUsers.find((u) => u.uid === selectedCandidateUid)
        : undefined) ||
      adminUsers.find((u) => u.email.toLowerCase() === targetEmail.trim().toLowerCase());

    if (!resolvedUser) {
      notify(
        'error',
        'No registered user found with that email. Ask the user to sign in with Google once first.'
      );
      return;
    }

    const existingRole = adminUserRoles.find((r) => r.uid === resolvedUser.uid);
    if (existingRole?.role === 'root') {
      notify('info', `${resolvedUser.email} is already a Root User.`);
      return;
    }

    setSubmitting(true);
    try {
      const starterPerms: PermissionKey[] = [
        'view_dashboard',
        'view_users',
        'add_mcqs',
        'view_payments',
      ];
      const existingPermDoc = adminPermissions.find((p) => p.uid === resolvedUser.uid);

      await upsertEntityDoc(
        'user_roles',
        resolvedUser.uid,
        {
          uid: resolvedUser.uid,
          email: resolvedUser.email,
          role: 'admin',
          suspended: false,
          assignedBy: firebaseUser?.uid || 'root',
        },
        {
          role: 'admin',
          suspended: false,
          assignedBy: firebaseUser?.uid || 'root',
        }
      );

      await upsertEntityDoc(
        'admin_permissions',
        resolvedUser.uid,
        {
          uid: resolvedUser.uid,
          email: resolvedUser.email,
          permissions: existingPermDoc?.permissions?.length ? existingPermDoc.permissions : starterPerms,
          updatedBy: firebaseUser?.uid || 'root',
        },
        {
          permissions: existingPermDoc?.permissions?.length ? existingPermDoc.permissions : starterPerms,
          updatedBy: firebaseUser?.uid || 'root',
        }
      );

      const assignedPerms = existingPermDoc?.permissions?.length ? existingPermDoc.permissions : starterPerms;
      await syncRoleToSecurityServer({
        uid: resolvedUser.uid,
        role: 'admin',
        permissions: assignedPerms,
        suspended: false,
      });

      await createAuditLog(
        'admin_created',
        resolvedUser.email,
        'Assigned Admin role with starter permissions'
      );
      setTargetEmail('');
      setSelectedCandidateUid('');
      notify(
        'success',
        `${resolvedUser.email} is now an Admin. Configure their ${ALL_PERMISSIONS.length} permissions in the matrix.`
      );
      await refreshAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to assign Admin role.');
    } finally {
      setSubmitting(false);
    }
  };

  const promoteToRoot = (uid: string, email: string) => {
    confirm({
      title: `Promote ${email} to Root User?`,
      message:
        'Root Users hold full executive governance over all Admins, permissions, backups, maintenance mode, and platform settings.',
      confirmLabel: 'Promote to Root',
      onConfirm: async () => {
        try {
          await upsertEntityDoc(
            'user_roles',
            uid,
            {
              uid,
              email,
              role: 'root',
              suspended: false,
              assignedBy: firebaseUser?.uid || 'root',
            },
            {
              role: 'root',
              suspended: false,
              assignedBy: firebaseUser?.uid || 'root',
            }
          );
          await syncRoleToSecurityServer({
            uid,
            role: 'root',
            permissions: ALL_PERMISSIONS.map((p) => p.key),
            suspended: false,
          });
          await createAuditLog('root_promoted', email, 'Promoted existing Admin to Root User');
          notify('success', `${email} promoted to Root User.`);
          await refreshAdminData();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Promotion failed.');
        }
      },
    });
  };

  const toggleSuspend = async (
    uid: string,
    email: string,
    roleName: string,
    currentlySuspended: boolean
  ) => {
    if (roleName === 'root' && !currentlySuspended && rootCount <= 1) {
      notify('error', 'Protection Guard: Cannot suspend the final active Root User.');
      return;
    }
    try {
      await upsertEntityDoc(
        'user_roles',
        uid,
        {
          uid,
          email,
          role: roleName,
          suspended: !currentlySuspended,
          assignedBy: firebaseUser?.uid || 'root',
        },
        {
          suspended: !currentlySuspended,
          assignedBy: firebaseUser?.uid || 'root',
        }
      );
      const existingPerm = adminPermissions.find((p) => p.uid === uid)?.permissions ?? [];
      await syncRoleToSecurityServer({
        uid,
        role: roleName as 'root' | 'admin' | 'student',
        permissions: existingPerm,
        suspended: !currentlySuspended,
      });
      await createAuditLog('admin_suspend_toggled', email, `suspended=${!currentlySuspended}`);
      notify('info', `${email} ${!currentlySuspended ? 'suspended' : 'reinstated'}.`);
      await refreshAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update suspension status.');
    }
  };

  const demoteToStudent = (uid: string, email: string, roleName: string) => {
    if (roleName === 'root' && rootCount <= 1) {
      notify('error', 'Protection Guard: You cannot demote or remove the final active Root User.');
      return;
    }
    confirm({
      title: `Demote ${email} to Student?`,
      message:
        'This revokes all Console privileges immediately while keeping their student profile and exam history intact.',
      destructive: true,
      confirmLabel: 'Demote to Student',
      onConfirm: async () => {
        try {
          await upsertEntityDoc(
            'user_roles',
            uid,
            {
              uid,
              email,
              role: 'student',
              suspended: false,
              assignedBy: firebaseUser?.uid || 'root',
            },
            {
              role: 'student',
              suspended: false,
              assignedBy: firebaseUser?.uid || 'root',
            }
          );
          await syncRoleToSecurityServer({
            uid,
            role: 'student',
            permissions: [],
            suspended: false,
          });
          await createAuditLog('admin_demoted', email, `Demoted ${roleName} to student`);
          notify('info', `${email} demoted to Student.`);
          await refreshAdminData();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Failed to demote user.');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold font-display"><L>Assign New Administrator</L></h2>
          <p className="text-xs text-slate-500 mt-1">
            Select a registered student account or enter their verified Google email address. Ordinary Admins can never promote themselves to Root.
          </p>
        </div>

        <form onSubmit={assignAdmin} className="grid sm:grid-cols-12 gap-3">
          <select
            value={selectedCandidateUid}
            onChange={(e) => {
              const uid = e.target.value;
              setSelectedCandidateUid(uid);
              const found = studentCandidates.find((u) => u.uid === uid);
              if (found) setTargetEmail(found.email);
            }}
            className="sm:col-span-5 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="">Select registered user ({studentCandidates.length})…</option>
            {studentCandidates.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.displayName} ({u.email})
              </option>
            ))}
          </select>

          <input
            type="email"
            required
            placeholder="Or enter registered user email…"
            value={targetEmail}
            onChange={(e) => {
              setTargetEmail(e.target.value);
              setSelectedCandidateUid('');
            }}
            className="sm:col-span-4 px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />

          <button
            type="submit"
            disabled={submitting}
            className="sm:col-span-3 px-4 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
          >
            {submitting ? 'Assigning…' : 'Assign Admin Role'}
          </button>
        </form>
      </div>

      {/* Guard Banner */}
      <div className="bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex items-center justify-between text-xs">
        <span className="text-slate-600 dark:text-slate-300">
          Active Root Accounts: <strong className="font-mono">{rootCount}</strong> · Delegated Admins:{' '}
          <strong className="font-mono">
            {privilegedRoles.filter((r) => r.role === 'admin').length}
          </strong>
        </span>
        <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
          Final-Root Protection Active
        </span>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Account</L></th>
              <th className="py-3 px-4 font-semibold"><L>Role</L></th>
              <th className="py-3 px-4 font-semibold"><L>Permissions</L></th>
              <th className="py-3 px-4 font-semibold"><L>Status</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Governance Actions</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {privilegedRoles.map((r) => {
              const userProfile = adminUsers.find((u) => u.uid === r.uid);
              const isOnlyRoot = r.role === 'root' && !r.suspended && rootCount <= 1;
              const permCount = getPermCount(r.uid);

              return (
                <tr key={r.uid}>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {userProfile?.displayName || r.email.split('@')[0]}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">{r.email}</p>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-bold uppercase ${
                        r.role === 'root'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-indigo-700 dark:text-indigo-400'
                      }`}
                    >
                      {r.role === 'root' ? <Crown className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      {r.role}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono">
                    {r.role === 'root' ? (
                      <span className="text-emerald-700 dark:text-emerald-400"><L>ALL (Root)</L></span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onConfigurePermissions(r.uid)}
                        className="text-amber-700 dark:text-amber-400 font-semibold hover:underline"
                      >
                        {permCount} / {ALL_PERMISSIONS.length} enabled →
                      </button>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono">
                    <span
                      className={
                        r.suspended
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      }
                    >
                      {r.suspended ? 'SUSPENDED' : 'ACTIVE'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    {r.role === 'admin' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onConfigurePermissions(r.uid)}
                          className="text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                        >
                          Permissions
                        </button>
                        <button
                          type="button"
                          onClick={() => promoteToRoot(r.uid, r.email)}
                          className="text-amber-700 dark:text-amber-400 font-semibold hover:underline"
                        >
                          Promote Root
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={isOnlyRoot}
                      onClick={() => void toggleSuspend(r.uid, r.email, r.role, r.suspended)}
                      className="text-slate-700 dark:text-slate-300 font-semibold hover:underline disabled:opacity-40 disabled:no-underline"
                      title={isOnlyRoot ? 'Cannot suspend the final active Root User' : undefined}
                    >
                      {r.suspended ? 'Reinstate' : 'Suspend'}
                    </button>
                    <button
                      type="button"
                      disabled={isOnlyRoot}
                      onClick={() => demoteToStudent(r.uid, r.email, r.role)}
                      className="text-rose-600 font-semibold hover:underline disabled:opacity-40 disabled:no-underline"
                      title={isOnlyRoot ? 'Cannot demote the final active Root User' : undefined}
                    >
                      {r.role === 'root' ? 'Demote' : 'Remove Admin'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RootPermissionsMatrixSection({
  initialSelectedUid,
  onSelectedUidChange,
}: {
  initialSelectedUid: string;
  onSelectedUidChange: (uid: string) => void;
}) {
  const language = useAppLanguage();
  const t = (value: string) => translateUiText(value, language);
  const {
    adminUserRoles,
    adminPermissions,
    firebaseUser,
    refreshAdminData,
    notify,
    navigate,
  } = usePlatform();

  const admins = useMemo(
    () => adminUserRoles.filter((r) => r.role === 'admin'),
    [adminUserRoles]
  );

  const [selectedUid, setSelectedUid] = useState<string>(
    initialSelectedUid || admins[0]?.uid || ''
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (initialSelectedUid && admins.some((a) => a.uid === initialSelectedUid)) {
      setSelectedUid(initialSelectedUid);
    } else if ((!selectedUid || !admins.some((a) => a.uid === selectedUid)) && admins.length > 0) {
      setSelectedUid(admins[0].uid);
    }
  }, [admins, initialSelectedUid, selectedUid]);

  const currentAdmin = admins.find((a) => a.uid === selectedUid);
  const currentDoc = adminPermissions.find((p) => p.uid === selectedUid);
  const currentSet = new Set<PermissionKey>(currentDoc?.permissions || []);

  const persistPermissions = async (nextPerms: PermissionKey[], auditSummary: string, keyTag: string) => {
    if (!currentAdmin || !firebaseUser) return;
    setBusyKey(keyTag);
    try {
      await upsertEntityDoc(
        'admin_permissions',
        currentAdmin.uid,
        {
          uid: currentAdmin.uid,
          email: currentAdmin.email,
          permissions: nextPerms,
          updatedBy: firebaseUser.uid,
        },
        {
          permissions: nextPerms,
          updatedBy: firebaseUser.uid,
        }
      );
      await syncRoleToSecurityServer({
        uid: currentAdmin.uid,
        role: 'admin',
        permissions: nextPerms,
        suspended: currentAdmin.suspended,
      });
      await createAuditLog('permission_matrix_updated', currentAdmin.email, auditSummary);
      notify('success', `Saved permissions for ${currentAdmin.email} (${nextPerms.length}/${ALL_PERMISSIONS.length}).`);
      await refreshAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update permissions.');
    } finally {
      setBusyKey(null);
    }
  };

  const togglePerm = async (perm: PermissionKey) => {
    const next = new Set(currentSet);
    if (next.has(perm)) next.delete(perm);
    else next.add(perm);
    await persistPermissions(
      Array.from(next),
      `Toggled ${perm} -> ${next.has(perm)}`,
      perm
    );
  };

  const setGroupPermissions = async (
    grp: (typeof ALL_PERMISSIONS)[number]['group'],
    enable: boolean
  ) => {
    const groupKeys = ALL_PERMISSIONS.filter((p) => p.group === grp).map((p) => p.key);
    const next = new Set(currentSet);
    for (const k of groupKeys) {
      if (enable) next.add(k);
      else next.delete(k);
    }
    await persistPermissions(
      Array.from(next),
      `${enable ? 'Enabled' : 'Disabled'} all ${grp} permissions`,
      `grp:${grp}`
    );
  };

  if (admins.length === 0) {
    return (
      <EmptyState
        title="No Admins Assigned Yet"
        description="Assign an Admin by email on the Admin Management page to configure their 28 granular permissions."
        actionLabel="Go to Admin Management"
        onAction={() => navigate('/root/admins')}
      />
    );
  }

  const groups = ['Core', 'Users', 'Academic', 'Monetization', 'Operations'] as const;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold font-display"><L>Granular Permission Matrix</L></h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes take effect immediately: disabled capabilities hide Admin UI controls and block operations.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
              {currentSet.size} / {ALL_PERMISSIONS.length} enabled
            </span>
            <select
              value={selectedUid}
              onChange={(e) => {
                setSelectedUid(e.target.value);
                onSelectedUidChange(e.target.value);
              }}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {admins.map((a) => (
                <option key={a.uid} value={a.uid}>
                  {a.email} {a.suspended ? '(Suspended)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Role Presets */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
            Quick Permission Presets
          </p>
          <div className="flex flex-wrap gap-2">
            {PERMISSION_PRESETS.map((preset) => (
              <button
                key={t(preset.label)}
                type="button"
                disabled={busyKey !== null}
                title={t(preset.description)}
                onClick={() =>
                  void persistPermissions(
                    preset.permissions,
                    `Applied preset "${preset.label}" (${preset.permissions.length} perms)`,
                    `preset:${preset.label}`
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-950/30 text-xs font-medium transition-colors disabled:opacity-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {groups.map((grp) => {
        const groupPerms = ALL_PERMISSIONS.filter((p) => p.group === grp);
        const enabledInGroup = groupPerms.filter((p) => currentSet.has(p.key)).length;
        return (
          <div
            key={grp}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-xs font-bold font-display text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                {grp} Permissions ({enabledInGroup}/{groupPerms.length})
              </h3>
              <div className="flex items-center gap-3 text-[11px]">
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void setGroupPermissions(grp, true)}
                  className="font-semibold text-amber-700 dark:text-amber-400 hover:underline disabled:opacity-50"
                >
                  Enable All
                </button>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void setGroupPermissions(grp, false)}
                  className="font-semibold text-slate-500 hover:underline disabled:opacity-50"
                >
                  Disable All
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {groupPerms.map((p) => {
                const enabled = currentSet.has(p.key);
                return (
                  <label
                    key={p.key}
                    className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                      enabled
                        ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={busyKey !== null}
                      onChange={() => void togglePerm(p.key)}
                      className="mt-0.5 rounded border-slate-300 text-amber-700"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {p.label}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        {p.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RootSettingsSection() {
  const { settings, firebaseUser, classes, questions, refreshAllData, notify } = usePlatform();
  const [platformName, setPlatformName] = useState(settings.platformName);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [practiceEnabled, setPracticeEnabled] = useState(settings.practiceModeEnabled);
  const [examEnabled, setExamEnabled] = useState(settings.examModeEnabled);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetAcknowledged, setResetAcknowledged] = useState(false);
  const [reseedAfterReset, setReseedAfterReset] = useState(true);
  const [resettingPlatform, setResettingPlatform] = useState(false);
  const [resetProgressStep, setResetProgressStep] = useState('');

  useEffect(() => {
    setPlatformName(settings.platformName);
    setSupportEmail(settings.supportEmail);
    setPracticeEnabled(settings.practiceModeEnabled);
    setExamEnabled(settings.examModeEnabled);
  }, [
    settings.platformName,
    settings.supportEmail,
    settings.practiceModeEnabled,
    settings.examModeEnabled,
  ]);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await upsertEntityDoc(
        'system_settings',
        'global',
        {
          id: 'global',
          platformName: platformName.trim(),
          supportEmail: supportEmail.trim(),
          maintenanceMode: settings.maintenanceMode,
          maintenanceMessage: settings.maintenanceMessage,
          ...(settings.maintenanceEta ? { maintenanceEta: settings.maintenanceEta } : {}),
          practiceModeEnabled: practiceEnabled,
          examModeEnabled: examEnabled,
          cacheVersion: settings.cacheVersion || 1,
          updatedBy: firebaseUser?.uid || 'root',
        },
        {
          platformName: platformName.trim(),
          supportEmail: supportEmail.trim(),
          practiceModeEnabled: practiceEnabled,
          examModeEnabled: examEnabled,
          updatedBy: firebaseUser?.uid || 'root',
        }
      );
      await createAuditLog(
        'platform_settings_updated',
        'system_settings/global',
        `Updated settings (${platformName.trim()})`
      );
      notify('success', 'Firestore platform settings updated without redeployment.');
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save platform settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifySeed = async () => {
    if (!firebaseUser) return;
    setSeeding(true);
    try {
      const seeded = await seedInitialFirestoreIfEmpty(firebaseUser.uid);
      if (seeded) {
        await createAuditLog(
          'curriculum_seeded',
          'firestore',
          'Initialized starter classes, subjects, chapters, MCQs, plans, and policies'
        );
        notify('success', 'Default curriculum, subscription plans, and MCQs seeded to Firestore.');
        await refreshAllData();
      } else {
        notify(
          'info',
          `Firestore already contains ${classes.length} classes and ${questions.length} MCQs. No overwrite performed.`
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Curriculum verification failed.');
    } finally {
      setSeeding(false);
    }
  };

  const handleResetWholePlatform = async () => {
    if (!firebaseUser) return;
    if (resetConfirmText.trim() !== 'RESET WHOLE PLATFORM' || !resetAcknowledged) {
      notify('error', 'Type "RESET WHOLE PLATFORM" and confirm the warning checkbox first.');
      return;
    }
    setResettingPlatform(true);
    setResetProgressStep('Wiping server security state & caches…');
    try {
      await resetPlatformSecurityServer('RESET WHOLE PLATFORM');
      const result = await resetWholePlatformFirestore({
        rootUid: firebaseUser.uid,
        rootEmail: firebaseUser.email || 'root',
        reseedDefaults: reseedAfterReset,
        onProgress: (step) => setResetProgressStep(step),
      });
      setResetProgressStep('Reloading fresh platform state…');
      await refreshAllData();
      setResetConfirmText('');
      setResetAcknowledged(false);
      notify(
        'success',
        `Whole platform reset complete (${result.deletedDocs} records wiped${
          result.reseeded ? ', starter curriculum re-seeded' : ', clean blank slate'
        }).`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Platform reset encountered an error.');
    } finally {
      setResettingPlatform(false);
      setResetProgressStep('');
    }
  };

  return (
    <div className="space-y-6">
    <div className="grid lg:grid-cols-12 gap-6">
      <form
        onSubmit={saveSettings}
        className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div>
          <h2 className="text-base font-bold font-display">
            Editable Platform Settings (Firestore-Backed)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Stored in <span className="font-mono"><L>system_settings/global</L></span> so changes go live instantly without redeploying environment variables.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1"><L>Platform Display Name</L></label>
          <input
            value={platformName}
            onChange={(e) => setPlatformName(e.target.value)}
            required
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1"><L>Support Contact Email</L></label>
          <input
            type="email"
            value={supportEmail}
            onChange={(e) => setSupportEmail(e.target.value)}
            required
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div className="space-y-2.5 text-sm pt-2 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Examination Modes
          </p>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={practiceEnabled}
              onChange={(e) => setPracticeEnabled(e.target.checked)}
            />
            <span><L>Enable Practice Mode (instant feedback & step-by-step explanations)</L></span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={examEnabled}
              onChange={(e) => setExamEnabled(e.target.checked)}
            />
            <span><L>Enable Exam Mode (timed, answer-shielded board simulation)</L></span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save Platform Settings'}
        </button>
      </form>

      <div className="lg:col-span-5 space-y-6">
        {/* Infrastructure Metadata */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            <h3 className="text-sm font-bold font-display"><L>Connected Infrastructure</L></h3>
          </div>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500"><L>Firebase Project</L></dt>
              <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                {FIREBASE_META.projectId}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500"><L>Firestore Database</L></dt>
              <dd className="font-mono text-slate-700 dark:text-slate-300 truncate max-w-[190px]">
                {FIREBASE_META.firestoreDatabaseId}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500"><L>Cloud Storage Bucket</L></dt>
              <dd className="font-mono text-slate-700 dark:text-slate-300 truncate max-w-[190px]">
                {FIREBASE_META.storageBucket}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500"><L>Config Cache Version</L></dt>
              <dd className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                v{settings.cacheVersion || 1}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500"><L>Root Session</L></dt>
              <dd className="inline-flex items-center gap-1 font-mono text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span><L>Verified</L></span>
              </dd>
            </div>
          </dl>
        </div>

        {/* Starter Curriculum Bootstrap */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            <h3 className="text-sm font-bold font-display"><L>Curriculum Bootstrap Utility</L></h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Safely checks whether Firestore has starter Classes 1–12, SSC, HSC, Free Exam, plans, and sample MCQs. Existing documents are never overwritten.
          </p>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleVerifySeed()}
            className="w-full px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-50"
          >
            {seeding ? 'Verifying Firestore…' : 'Verify & Seed Default Curriculum'}
          </button>
        </div>
      </div>
    </div>

    {/* Danger Zone: Reset Whole Platform */}
    <section className="bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-900/80 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
          </div>
          <div>
            <h3 className="text-base font-bold font-display text-rose-700 dark:text-rose-400">
              Danger Zone: Reset Whole Platform
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-3xl leading-relaxed">
              Wipes all student &amp; admin accounts, role assignments, academic classes/subjects/chapters, MCQs, imports, reports, subscription plans, orders, payments, vouchers, exam attempts, announcements, emails, backups, receipts, and server security sessions/incidents so you can restart completely from scratch. Your active Root account and immutable audit log trail are preserved so you are never locked out.
            </p>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-rose-200/70 dark:border-rose-900/50">
        <div className="space-y-2.5 text-xs">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={reseedAfterReset}
              onChange={(e) => setReseedAfterReset(e.target.checked)}
              disabled={resettingPlatform}
              className="mt-0.5"
            />
            <span className="text-slate-700 dark:text-slate-300">
              <strong><L>Re-seed starter curriculum &amp; default plans</L></strong> after wipe (uncheck to start with a completely empty database).
            </span>
          </label>
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={resetAcknowledged}
              onChange={(e) => setResetAcknowledged(e.target.checked)}
              disabled={resettingPlatform}
              className="mt-0.5"
            />
            <span className="text-rose-700 dark:text-rose-300 font-medium">
              I understand this action permanently deletes all platform data and cannot be undone.
            </span>
          </label>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Type <code className="font-mono font-bold text-rose-600 dark:text-rose-400"><L>RESET WHOLE PLATFORM</L></code> to unlock
            </label>
            <input
              type="text"
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              disabled={resettingPlatform}
              placeholder="RESET WHOLE PLATFORM"
              className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-950"
            />
          </div>
          {resetProgressStep && (
            <p className="text-xs font-mono text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 animate-spin" />
              <span>{resetProgressStep}</span>
            </p>
          )}
          <button
            type="button"
            disabled={
              resettingPlatform ||
              !resetAcknowledged ||
              resetConfirmText.trim() !== 'RESET WHOLE PLATFORM'
            }
            onClick={() => void handleResetWholePlatform()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>{resettingPlatform ? 'Resetting Whole Platform…' : 'Reset Whole Platform'}</span>
          </button>
        </div>
      </div>
    </section>
    </div>
  );
}
