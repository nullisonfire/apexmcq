import { LocalizedText as L } from '../components/LocalizedText';
import { translateUiText, useAppLanguage } from '../lib/i18n';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Database,
  Download,
  Edit3,
  Eye,
  FileJson,
  FileText,
  Flag,
  FolderTree,
  GraduationCap,
  History,
  Headphones,
  LayoutDashboard,
  Mail,
  Megaphone,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Ticket,
  Trash2,
  Upload,
  Users,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { EmptyState, MathText, SkeletonRows } from '../components/CommonUI';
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
import { AdminHijackReportsSection } from './SecurityConsolePages';
import { usePlatform } from '../context/PlatformContext';
import {
  bulkCommitQuestions,
  createAuditLog,
  createNotification,
  getAuthHeaders,
  makeId,
  removeEntityDoc,
  resolveAttachmentUrl,
  sanitizeId,
  saveEntityDoc,
  uploadReceiptOrImage,
} from '../services/firestoreService';
import {
  calculateSubscriptionExpiry,
  isSubscriptionActive,
  validateBulkJsonQuestions,
} from '../utils/platformLogic';
import type {
  AcademicClass,
  AccessScope,
  AnnouncementRecord,
  Chapter,
  ClassCategory,
  EmailTemplateRecord,
  ExtractedAiQuestion,
  PaymentRecord,
  PermissionKey,
  Question,
  QuestionDifficulty,
  QuestionStatus,
  Subject,
  SubscriptionPlan,
  SubscriptionScope,
  UserProfile,
} from '../types/platform';

interface AdminNavItem {
  label: string;
  to: string;
  group: 'Core' | 'Academic' | 'Monetization' | 'Communications' | 'Operations';
  icon: React.ComponentType<{ className?: string }>;
  anyOf: PermissionKey[];
}

const ADMIN_NAV: AdminNavItem[] = [
  { label: 'Overview', to: '/admin', group: 'Core', icon: LayoutDashboard, anyOf: ['view_dashboard'] },
  { label: 'Users & Access', to: '/admin/users', group: 'Core', icon: Users, anyOf: ['view_users', 'manage_users'] },
  { label: 'Audit Logs', to: '/admin/audit-logs', group: 'Core', icon: Shield, anyOf: ['view_dashboard'] },

  { label: 'Classes', to: '/admin/classes', group: 'Academic', icon: GraduationCap, anyOf: ['manage_classes'] },
  { label: 'Subjects', to: '/admin/subjects', group: 'Academic', icon: BookOpen, anyOf: ['manage_subjects'] },
  { label: 'Chapters', to: '/admin/chapters', group: 'Academic', icon: FolderTree, anyOf: ['manage_chapters'] },
  { label: 'Question Bank', to: '/admin/questions', group: 'Academic', icon: ClipboardList, anyOf: ['add_mcqs', 'edit_mcqs', 'delete_mcqs'] },
  { label: 'JSON Bulk Import', to: '/admin/import/json', group: 'Academic', icon: FileJson, anyOf: ['import_json_questions'] },
  { label: 'Gemini AI Import', to: '/admin/import/ai', group: 'Academic', icon: Sparkles, anyOf: ['use_ai_question_import'] },
  { label: 'Import History', to: '/admin/import/history', group: 'Academic', icon: History, anyOf: ['import_json_questions', 'use_ai_question_import'] },
  { label: 'Reported Questions', to: '/admin/reports', group: 'Academic', icon: Flag, anyOf: ['edit_mcqs'] },

  { label: 'Payments & Orders', to: '/admin/payments', group: 'Monetization', icon: CreditCard, anyOf: ['view_payments', 'approve_payments', 'reject_payments'] },
  { label: 'Payment Accounts', to: '/admin/payment-accounts', group: 'Monetization', icon: CreditCard, anyOf: ['manage_payment_instructions'] },
  { label: 'Subscription Plans', to: '/admin/plans', group: 'Monetization', icon: CreditCard, anyOf: ['manage_subscription_plans'] },
  { label: 'Subscriptions', to: '/admin/subscriptions', group: 'Monetization', icon: Users, anyOf: ['view_users', 'manage_users'] },
  { label: 'Vouchers', to: '/admin/vouchers', group: 'Monetization', icon: Ticket, anyOf: ['create_vouchers'] },

  { label: 'Announcements', to: '/admin/announcements', group: 'Communications', icon: Megaphone, anyOf: ['manage_announcements'] },
  { label: 'Email Center', to: '/admin/emails', group: 'Communications', icon: Mail, anyOf: ['send_emails'] },

  { label: 'System Health', to: '/admin/system-health', group: 'Operations', icon: Activity, anyOf: ['view_health_checks'] },
  { label: 'Maintenance Mode', to: '/admin/maintenance', group: 'Operations', icon: Wrench, anyOf: ['manage_maintenance_mode'] },
  { label: 'Cache Control', to: '/admin/cache', group: 'Operations', icon: Database, anyOf: ['clear_cache'] },
  { label: 'Backups & Restore', to: '/admin/backups', group: 'Operations', icon: Archive, anyOf: ['manage_backups', 'restore_backups'] },
  { label: 'Terms & Privacy', to: '/admin/policies', group: 'Operations', icon: FileText, anyOf: ['edit_policies'] },
  { label: 'Hijack Reports', to: '/admin/security/session-hijack-reports', group: 'Operations', icon: ShieldAlert, anyOf: ['manage_security'] },
  { label: 'Live Support Inbox', to: '/support/inbox', group: 'Operations', icon: Headphones, anyOf: ['manage_support'] },
];

export function AdminConsoleRouter({ subPath }: { subPath: string }) {
  const language = useAppLanguage();
  const t = (value: string) => translateUiText(value, language);
  const {
    path,
    navigate,
    role,
    can,
    authLoading,
    firebaseUser,
    signInWithGoogle,
    theme,
    toggleTheme,
    adminLoading,
    adminPayments,
    adminReports,
    refreshAdminData,
  } = usePlatform();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const cleanSub = subPath.replace(/^\/+/, '').replace(/\/+$/, '');

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] p-8 max-w-4xl mx-auto">
        <SkeletonRows rows={6} />
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-4 sm:p-6" data-console="admin">
        <div className="max-w-md w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 sm:p-8 text-center space-y-5 animate-fade-up">
          <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6 text-indigo-700 dark:text-indigo-400" />
          </div>
          <div>
            <p className="text-xs font-mono font-semibold text-indigo-700 dark:text-indigo-400 mb-1">
              Operational Workspace
            </p>
            <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
              Admin Console Sign-In
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
              Sign in with your authorized Admin or Root Google account to manage classes, questions, AI imports, payments, vouchers, and students.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <Button fullWidth size="lg" variant="admin" onClick={() => void signInWithGoogle()}>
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

  if (role !== 'admin' && role !== 'root') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <EmptyState
          title="Administrator Access Restricted"
          description="You do not have administrative privileges for this route. Contact the Root User if access is required."
          actionLabel="Return to Student Dashboard"
          onAction={() => navigate('/dashboard')}
        />
      </div>
    );
  }

  const hasAny = (perms: PermissionKey[]) => perms.some((p) => can(p));
  const allowedNav = ADMIN_NAV.filter((item) => hasAny(item.anyOf));
  const pendingPaymentsCount = adminPayments.filter((p) => p.status === 'pending').length;
  const pendingReportsCount = adminReports.filter((r) => r.status === 'pending').length;

  const renderSection = () => {
    if (adminLoading && cleanSub === '') return <SkeletonRows rows={6} />;
    switch (cleanSub) {
      case '':
        return can('view_dashboard') ? <AdminOverviewSection /> : <PermissionDenied />;
      case 'users':
        return hasAny(['view_users', 'manage_users']) ? <AdminUsersSection /> : <PermissionDenied />;
      case 'classes':
        return can('manage_classes') ? <AdminClassesSection /> : <PermissionDenied />;
      case 'subjects':
        return can('manage_subjects') ? <AdminSubjectsSection /> : <PermissionDenied />;
      case 'chapters':
        return can('manage_chapters') ? <AdminChaptersSection /> : <PermissionDenied />;
      case 'questions':
        return hasAny(['add_mcqs', 'edit_mcqs', 'delete_mcqs']) ? <AdminQuestionsSection /> : <PermissionDenied />;
      case 'import/json':
        return can('import_json_questions') ? <AdminJsonImportSection /> : <PermissionDenied />;
      case 'import/ai':
        return can('use_ai_question_import') ? <AdminAiImportSection /> : <PermissionDenied />;
      case 'import/history':
        return hasAny(['import_json_questions', 'use_ai_question_import']) ? (
          <AdminImportHistorySection />
        ) : (
          <PermissionDenied />
        );
      case 'reports':
        return can('edit_mcqs') ? <AdminReportsSection /> : <PermissionDenied />;
      case 'payments':
        return hasAny(['view_payments', 'approve_payments', 'reject_payments']) ? (
          <AdminPaymentsSection />
        ) : (
          <PermissionDenied />
        );
      case 'payment-accounts':
        return can('manage_payment_instructions') ? (
          <PaymentAccountsPanel accent="indigo" />
        ) : (
          <PermissionDenied />
        );
      case 'plans':
        return can('manage_subscription_plans') ? <AdminPlansSection /> : <PermissionDenied />;
      case 'subscriptions':
        return hasAny(['view_users', 'manage_users']) ? <AdminSubscriptionsSection /> : <PermissionDenied />;
      case 'vouchers':
        return can('create_vouchers') ? <AdminVouchersSection /> : <PermissionDenied />;
      case 'announcements':
        return can('manage_announcements') ? <AdminAnnouncementsSection /> : <PermissionDenied />;
      case 'emails':
        return can('send_emails') ? <AdminEmailsSection /> : <PermissionDenied />;
      case 'audit-logs':
        return can('view_dashboard') ? <AdminAuditLogsSection /> : <PermissionDenied />;
      case 'system-health':
        return can('view_health_checks') ? <SystemHealthPanel /> : <PermissionDenied />;
      case 'maintenance':
        return can('manage_maintenance_mode') ? <MaintenancePanel accent="indigo" /> : <PermissionDenied />;
      case 'cache':
        return can('clear_cache') ? <CacheControlPanel /> : <PermissionDenied />;
      case 'backups':
        return hasAny(['manage_backups', 'restore_backups']) ? (
          <BackupsRestorePanel
            canCreate={can('manage_backups')}
            canRestore={can('restore_backups')}
            accent="indigo"
          />
        ) : (
          <PermissionDenied />
        );
      case 'policies':
        return can('edit_policies') ? <PoliciesEditorPanel accent="indigo" /> : <PermissionDenied />;
      case 'security/session-hijack-reports':
        return can('manage_security') ? <AdminHijackReportsSection /> : <PermissionDenied />;
      default:
        return can('view_dashboard') ? <AdminOverviewSection /> : <PermissionDenied />;
    }
  };

  const groups: Array<AdminNavItem['group']> = ['Core', 'Academic', 'Monetization', 'Communications', 'Operations'];

  const renderNavItems = (closeDrawer?: () => void, isCollapsed = false) =>
    groups.map((grp) => {
      const items = allowedNav.filter((i) => i.group === grp);
      if (items.length === 0) return null;
      return (
        <div key={grp} className="pt-3 first:pt-0">
          {!isCollapsed && (
            <p className="px-3 pb-1 text-[11px] font-medium text-slate-400">{t(grp)}</p>
          )}
          <div className="space-y-0.5">
            {items.map((item) => {
              const Icon = item.icon;
              const active = path.split('?')[0] === item.to;
              const badge =
                item.to === '/admin/payments' && pendingPaymentsCount > 0
                  ? pendingPaymentsCount
                  : item.to === '/admin/reports' && pendingReportsCount > 0
                  ? pendingReportsCount
                  : 0;
              return (
                <button
                  key={item.to}
                  type="button"
                  title={isCollapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    closeDrawer?.();
                    navigate(item.to);
                  }}
                  className={`w-full min-h-[38px] lg:min-h-[34px] flex items-center ${
                    isCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } gap-2 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer relative ${
                    active
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!isCollapsed && <span className="truncate">{t(item.label)}</span>}
                  </span>
                  {!isCollapsed && badge > 0 && (
                    <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                      {badge}
                    </span>
                  )}
                  {isCollapsed && badge > 0 && (
                    <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      );
    });

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex" data-console="admin">
      {/* Desktop Collapsible Admin Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 border-r border-slate-800 bg-[#0f172a] text-slate-100 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-[72px] px-3.5 flex items-center justify-between border-b border-slate-800 bg-gradient-to-r from-blue-500/10 to-teal-400/5">
          {!collapsed && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="flex items-center gap-2 font-display font-bold text-sm tracking-tight text-white pl-1 cursor-pointer"
            >
              <Shield className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="inline-flex items-center gap-2"><PorikkhaBrand compact /><span><L>Admin Console</L></span></span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand admin sidebar' : 'Collapse admin sidebar'}
            className="w-9 h-9 mx-auto lg:mx-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Admin Console Navigation" className="flex-1 overflow-y-auto p-2.5">
          {renderNavItems(undefined, collapsed)}
        </nav>

        <div className="p-2.5 border-t border-slate-800 space-y-1">
          {role === 'root' && (
            <button
              type="button"
              title={collapsed ? 'Switch to Root Console' : undefined}
              onClick={() => navigate('/root')}
              className={`w-full flex items-center ${
                collapsed ? 'justify-center px-2' : 'gap-2 px-3'
              } py-2 rounded-lg text-xs font-semibold text-amber-300 hover:bg-slate-800 cursor-pointer`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0" />
              {!collapsed && <span><L>Root Console</L></span>}
            </button>
          )}
          <button
            type="button"
            title={collapsed ? 'Student Application' : undefined}
            onClick={() => navigate('/dashboard')}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-2 px-3'
            } py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer`}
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
        title="Admin Console"
        darkSurface
        headerContent={
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-400" />
            <span className="font-display font-bold text-sm text-white"><L>Admin Console</L></span>
          </div>
        }
        footerContent={
          <div className="space-y-1">
            {role === 'root' && (
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  navigate('/root');
                }}
                className="w-full min-h-[42px] flex items-center gap-2 px-3 rounded-lg text-xs font-semibold text-amber-300 hover:bg-slate-800 cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4" />
                <span><L>Root Console</L></span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                navigate('/dashboard');
              }}
              className="w-full min-h-[42px] flex items-center gap-2 px-3 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <GraduationCap className="w-4 h-4" />
              <span><L>Student Application</L></span>
            </button>
          </div>
        }
      >
        <nav aria-label="Admin Mobile Navigation">{renderNavItems(() => setSidebarOpen(false), false)}</nav>
      </SlideDrawer>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[64px] sticky top-0 z-20 bg-white/90 dark:bg-[#0f172a]/90 backdrop-blur-xl border-b border-[var(--border-hairline)] px-3 sm:px-6 flex items-center justify-between gap-3 shadow-sm shadow-slate-900/[0.02]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open admin navigation"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden touch-target -ml-2 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="hidden sm:block text-[11px] font-medium text-indigo-700 dark:text-indigo-400 truncate leading-none mb-0.5">
                Admin Console / {cleanSub || 'overview'}
              </p>
              <h1 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                {allowedNav.find((n) => n.to === path.split('?')[0])?.label || 'Administration'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            <button
              type="button"
              onClick={() => void refreshAdminData()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{adminLoading ? 'Syncing…' : 'Refresh'}</span>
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

        <main key={path} id="main-content" data-page-motion className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto animate-fade-in">
          {renderSection()}
        </main>
      </div>
    </div>
  );
}

function PermissionDenied() {
  return (
    <EmptyState
      title="Permission Disabled"
      description="The Root User has disabled this granular permission for your Admin account."
    />
  );
}

function AdminOverviewSection() {
  const {
    adminUsers,
    questions,
    adminPayments,
    adminSubscriptions,
    adminReports,
    adminAuditLogs,
    classes,
    subjects,
    chapters,
    navigate,
  } = usePlatform();
  const pendingPayments = adminPayments.filter((p) => p.status === 'pending');
  const pendingReports = adminReports.filter((r) => r.status === 'pending');
  const activeSubs = adminSubscriptions.filter((s) => isSubscriptionActive(s)).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Registered Users', value: String(adminUsers.length), sub: 'Student & staff accounts' },
          { label: 'Active Subscriptions', value: String(activeSubs), sub: `${adminSubscriptions.length} total records` },
          { label: 'Pending Payments', value: String(pendingPayments.length), sub: `${adminPayments.length} total submissions` },
          {
            label: 'Question Bank MCQs',
            value: String(questions.length),
            sub: `${classes.length}C · ${subjects.length}S · ${chapters.length}Ch`,
          },
        ].map((card) => (
          <div key={card.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {card.value}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">{card.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { title: 'Verify Manual Payments', desc: `${pendingPayments.length} awaiting review`, to: '/admin/payments' },
          { title: 'Question Bank Editor', desc: `${questions.filter((q) => q.status === 'draft').length} draft MCQs`, to: '/admin/questions' },
          { title: 'Gemini AI Importer', desc: '6-step extraction & approval', to: '/admin/import/ai' },
          { title: 'Question Reports', desc: `${pendingReports.length} open student flags`, to: '/admin/reports' },
        ].map((tile) => (
          <button
            key={tile.to}
            type="button"
            onClick={() => navigate(tile.to)}
            className="text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 transition-colors"
          >
            <p className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">{tile.title}</p>
            <p className="text-xs text-slate-500 mt-1">{tile.desc}</p>
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold font-display"><L>Pending Payment Queue</L></h2>
            <button type="button" onClick={() => navigate('/admin/payments')} className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
              Open Queue →
            </button>
          </div>
          {pendingPayments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4"><L>No manual payments waiting for verification.</L></p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {pendingPayments.slice(0, 5).map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold truncate">{p.orderNo} · ৳{p.amountPaid} ({p.paymentMethod})</p>
                    <p className="text-slate-500 truncate">{p.userEmail || p.userId} · TrxID: {p.transactionId}</p>
                  </div>
                  <button type="button" onClick={() => navigate('/admin/payments')} className="text-indigo-600 font-semibold shrink-0 hover:underline">
                    Review
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold font-display"><L>Recent Administrative Audit Activity</L></h2>
            <button type="button" onClick={() => navigate('/admin/audit-logs')} className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
              Full Log →
            </button>
          </div>
          {adminAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-4"><L>Administrative actions will be logged here automatically.</L></p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {adminAuditLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-indigo-700 dark:text-indigo-400 truncate">{log.action}</p>
                    <p className="text-slate-500 truncate">{log.actorEmail} · {log.details}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {new Date(log.createdAt).toLocaleDateString()}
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

export function AdminUsersSection() {
  const {
    adminUsers,
    adminUserRoles,
    adminSubscriptions,
    adminOrders,
    classes,
    can,
    refreshAdminData,
    notify,
    confirm,
  } = usePlatform();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [inspectUser, setInspectUser] = useState<UserProfile | null>(null);
  const [adminNoteDraft, setAdminNoteDraft] = useState('');
  const [grantUserId, setGrantUserId] = useState<string | null>(null);
  const [grantScope, setGrantScope] = useState<SubscriptionScope>('full');
  const [grantClassId, setGrantClassId] = useState('class-10');
  const [grantMonths, setGrantMonths] = useState(1);

  const filtered = adminUsers.filter((u) => {
    const matchesSearch =
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      u.displayName.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || u.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const openInspector = (u: UserProfile) => {
    setInspectUser(u);
    setAdminNoteDraft(u.adminNotes || '');
  };

  const saveAdminNote = async () => {
    if (!inspectUser) return;
    await saveEntityDoc('users', inspectUser.uid, { adminNotes: adminNoteDraft.trim() }, false);
    await createAuditLog('user_note_updated', inspectUser.email, 'Updated internal admin notes');
    notify('success', `Saved internal notes for ${inspectUser.email}.`);
    await refreshAdminData();
  };

  const updateUserStatus = (
    uid: string,
    email: string,
    nextStatus: 'active' | 'suspended' | 'banned' | 'revoked'
  ) => {
    confirm({
      title: `Change Account Status to "${nextStatus}"?`,
      message: `User ${email}'s learning history will be preserved. Account status will be set to ${nextStatus}.`,
      destructive: nextStatus === 'banned' || nextStatus === 'revoked',
      confirmLabel: `Set ${nextStatus}`,
      onConfirm: async () => {
        await saveEntityDoc('users', uid, { status: nextStatus }, false);
        if (nextStatus === 'revoked') {
          const userSubs = adminSubscriptions.filter((s) => s.userId === uid && s.status === 'active');
          await Promise.all(
            userSubs.map((s) => saveEntityDoc('subscriptions', s.id, { status: 'revoked' }, false))
          );
        }
        await createAuditLog(`user_${nextStatus}`, email, `Changed status of ${uid} to ${nextStatus}`);
        notify('success', `Updated ${email} status to ${nextStatus}.`);
        setInspectUser(null);
        await refreshAdminData();
      },
    });
  };

  const handleGrantSub = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = adminUsers.find((u) => u.uid === grantUserId);
    if (!target) return;
    const subId = makeId('sub');
    const start = new Date().toISOString();
    const expiry = calculateSubscriptionExpiry(start, grantMonths);
    await saveEntityDoc(
      'subscriptions',
      subId,
      {
        id: subId,
        userId: target.uid,
        userEmail: target.email,
        planId: 'manual-admin-grant',
        planName: `Admin Grant (${grantScope === 'full' ? 'Full Platform' : grantClassId})`,
        accessScope: grantScope,
        ...(grantScope === 'class' ? { classId: grantClassId } : {}),
        status: 'active',
        startDate: start,
        expiryDate: expiry,
      },
      true
    );
    await createNotification(
      target.uid,
      'Subscription Granted',
      `An administrator activated ${grantScope === 'full' ? 'Full-Platform' : grantClassId} access for ${grantMonths} month(s).`,
      'subscription'
    );
    await createAuditLog('subscription_granted', target.email, `Granted ${grantScope} for ${grantMonths}m`);
    setGrantUserId(null);
    notify('success', `Granted subscription to ${target.email}.`);
    await refreshAdminData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="all">All Statuses ({adminUsers.length})</option>
          <option value="active"><L>Active</L></option>
          <option value="suspended"><L>Suspended</L></option>
          <option value="revoked"><L>Revoked</L></option>
          <option value="banned"><L>Banned</L></option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No Matching Users" description="Try clearing the search query or status filter." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>User</L></th>
                <th className="py-3 px-4 font-semibold"><L>Role</L></th>
                <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Exams</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Active Subs</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((u) => {
                const activeSubsCount = adminSubscriptions.filter(
                  (s) => s.userId === u.uid && isSubscriptionActive(s)
                ).length;
                const userRole = adminUserRoles.find((r) => r.uid === u.uid)?.role || 'student';
                return (
                  <tr key={u.uid}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{u.displayName}</p>
                      <p className="text-slate-500 font-mono">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 font-mono uppercase font-semibold">{userRole}</td>
                    <td className="py-3 px-4 font-mono uppercase">{u.status}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{u.totalExamsAttempted || 0}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{activeSubsCount}</td>
                    <td className="py-3 px-4 text-right space-x-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openInspector(u)}
                        className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Inspect
                      </button>
                      {can('manage_users') && (
                        <button
                          type="button"
                          onClick={() => setGrantUserId(u.uid)}
                          className="text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                        >
                          Grant Sub
                        </button>
                      )}
                      {can('revoke_user_access') && (
                        <button
                          type="button"
                          onClick={() => updateUserStatus(u.uid, u.email, 'revoked')}
                          className="text-amber-700 dark:text-amber-400 font-semibold hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                      {can('ban_users') && (
                        <button
                          type="button"
                          onClick={() =>
                            updateUserStatus(u.uid, u.email, u.status === 'banned' ? 'active' : 'banned')
                          }
                          className="text-rose-600 dark:text-rose-400 font-semibold hover:underline"
                        >
                          {u.status === 'banned' ? 'Unban' : 'Ban'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* User Inspector Modal */}
      {inspectUser && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold font-display">{inspectUser.displayName}</h2>
                <p className="text-xs font-mono text-slate-500">
                  {inspectUser.email} · Status: {inspectUser.status.toUpperCase()}
                </p>
              </div>
              <button type="button" onClick={() => setInspectUser(null)} aria-label="Close inspector">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs font-mono">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500"><L>Exams Attempted</L></p>
                <p className="text-lg font-bold mt-0.5">{inspectUser.totalExamsAttempted || 0}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500"><L>Questions Answered</L></p>
                <p className="text-lg font-bold mt-0.5">{inspectUser.totalQuestionsAttempted || 0}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-slate-500"><L>Accuracy</L></p>
                <p className="text-lg font-bold mt-0.5">
                  {inspectUser.totalQuestionsAttempted > 0
                    ? `${Math.round((inspectUser.totalCorrectAnswers / inspectUser.totalQuestionsAttempted) * 100)}%`
                    : '—'}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Subscriptions ({adminSubscriptions.filter((s) => s.userId === inspectUser.uid).length})
              </p>
              {adminSubscriptions.filter((s) => s.userId === inspectUser.uid).length === 0 ? (
                <p className="text-slate-500"><L>No subscription records.</L></p>
              ) : (
                <div className="space-y-1.5">
                  {adminSubscriptions
                    .filter((s) => s.userId === inspectUser.uid)
                    .map((s) => (
                      <div key={s.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex justify-between">
                        <span>{s.planName} ({s.accessScope})</span>
                        <span className="font-mono uppercase">{s.status} · Exp {new Date(s.expiryDate).toLocaleDateString()}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Orders ({adminOrders.filter((o) => o.userId === inspectUser.uid).length})
              </p>
              {adminOrders.filter((o) => o.userId === inspectUser.uid).slice(0, 5).map((o) => (
                <div key={o.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex justify-between font-mono">
                  <span>{o.orderNo} · ৳{o.finalAmount}</span>
                  <span className="uppercase">{o.status}</span>
                </div>
              ))}
            </div>

            {can('manage_users') && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold"><L>Internal Admin Notes (Not visible to student)</L></label>
                <textarea
                  rows={2}
                  value={adminNoteDraft}
                  onChange={(e) => setAdminNoteDraft(e.target.value)}
                  placeholder="Add internal moderation or payment verification notes…"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap gap-2">
                    {(['active', 'suspended', 'revoked', 'banned'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => updateUserStatus(inspectUser.uid, inspectUser.email, st)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold capitalize hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Set {st}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void saveAdminNote()}
                    className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                  >
                    Save Notes
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Grant Subscription Modal */}
      {grantUserId && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleGrantSub} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <h2 className="text-base font-bold font-display"><L>Manually Grant Subscription</L></h2>
            <div>
              <label className="block text-xs font-medium mb-1"><L>Access Scope</L></label>
              <select
                value={grantScope}
                onChange={(e) => setGrantScope(e.target.value as SubscriptionScope)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="full"><L>Full-Platform Subscription</L></option>
                <option value="class"><L>Class-Specific Subscription</L></option>
              </select>
            </div>
            {grantScope === 'class' && (
              <div>
                <label className="block text-xs font-medium mb-1"><L>Target Class</L></label>
                <select
                  value={grantClassId}
                  onChange={(e) => setGrantClassId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {classes
                    .filter((c) => !c.isFree)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1"><L>Duration (Months)</L></label>
              <input
                type="number"
                min={1}
                max={36}
                value={grantMonths}
                onChange={(e) => setGrantMonths(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGrantUserId(null)} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white">
                Activate Subscription
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function AdminClassesSection() {
  const { classes, role, refreshAdminData, notify, confirm } = usePlatform();
  const [editing, setEditing] = useState<AcademicClass | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ClassCategory>('SSC');
  const [description, setDescription] = useState('');
  const [displayOrder, setDisplayOrder] = useState(classes.length + 1);
  const [isFree, setIsFree] = useState(false);

  const resetForm = () => {
    setEditing(null);
    setName('');
    setCategory('SSC');
    setDescription('');
    setDisplayOrder(classes.length + 1);
    setIsFree(false);
  };

  const startEdit = (c: AcademicClass) => {
    setEditing(c);
    setName(c.name);
    setCategory(c.category);
    setDescription(c.description);
    setDisplayOrder(c.displayOrder);
    setIsFree(c.isFree);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      await saveEntityDoc(
        'classes',
        editing.id,
        {
          name: name.trim(),
          category,
          description: description.trim() || `${name.trim()} academic MCQ curriculum.`,
          displayOrder,
          isFree,
        },
        false
      );
      await createAuditLog('class_updated', editing.id, `Updated class ${name.trim()}`);
      notify('success', `Updated class "${name.trim()}".`);
    } else {
      const id = sanitizeId(name.toLowerCase().replace(/\s+/g, '-'));
      await saveEntityDoc(
        'classes',
        id,
        {
          id,
          name: name.trim(),
          category,
          description: description.trim() || `${name.trim()} academic MCQ curriculum.`,
          isFree,
          active: true,
          displayOrder,
        },
        true
      );
      await createAuditLog('class_created', id, `Created class ${name.trim()} (${category})`);
      notify('success', `Class "${name.trim()}" created.`);
    }
    resetForm();
    await refreshAdminData();
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display">{editing ? `Edit Class: ${editing.name}` : 'Add Academic Class'}</h2>
          {editing && (
            <button type="button" onClick={resetForm} className="text-xs text-slate-500 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium mb-1"><L>Class Name</L></label>
            <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Admission Batch" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Category</L></label>
            <select value={category} onChange={(e) => setCategory(e.target.value as ClassCategory)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option><L>Primary & Junior</L></option>
              <option><L>SSC</L></option>
              <option><L>HSC</L></option>
              <option><L>Free Exam</L></option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Description</L></label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Brief overview" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Order</L></label>
            <input type="number" min={0} value={displayOrder} onChange={(e) => setDisplayOrder(Number(e.target.value) || 0)} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={isFree} onChange={(e) => setIsFree(e.target.checked)} />
              <span><L>Free</L></span>
            </label>
            <button type="submit" className="flex-1 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">
              {editing ? 'Save' : 'Add'}
            </button>
          </div>
        </div>
      </form>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Order</L></th>
              <th className="py-3 px-4 font-semibold"><L>Class</L></th>
              <th className="py-3 px-4 font-semibold"><L>Category</L></th>
              <th className="py-3 px-4 font-semibold"><L>Access</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {classes.map((c) => (
              <tr key={c.id}>
                <td className="py-3 px-4 font-mono">{c.displayOrder}</td>
                <td className="py-3 px-4">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</p>
                  <p className="text-[11px] text-slate-500 truncate max-w-xs">{c.description}</p>
                </td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{c.category}</td>
                <td className="py-3 px-4 font-mono">{c.isFree ? 'FREE' : 'PAID'}</td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button type="button" onClick={() => startEdit(c)} className="text-slate-700 dark:text-slate-300 font-semibold hover:underline">
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveEntityDoc('classes', c.id, { active: !c.active }, false);
                      await createAuditLog('class_toggled', c.id, `active=${!c.active}`);
                      await refreshAdminData();
                    }}
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    {c.active ? 'Active' : 'Inactive'}
                  </button>
                  {role === 'root' && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm({
                          title: `Delete Class "${c.name}"?`,
                          message: 'Deleting a class removes it from Firestore. Consider deactivating instead if students have history.',
                          destructive: true,
                          confirmLabel: 'Delete Class',
                          onConfirm: async () => {
                            await removeEntityDoc('classes', c.id);
                            await createAuditLog('class_deleted', c.id, c.name);
                            notify('info', `Deleted class ${c.name}.`);
                            await refreshAdminData();
                          },
                        })
                      }
                      className="text-rose-600 font-semibold hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminSubjectsSection() {
  const { classes, subjects, role, refreshAdminData, notify, confirm } = usePlatform();
  const [filterClassId, setFilterClassId] = useState('all');
  const [editing, setEditing] = useState<Subject | null>(null);
  const [classId, setClassId] = useState(classes[0]?.id || 'class-9');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const resetForm = () => {
    setEditing(null);
    setName('');
    setDescription('');
  };

  const startEdit = (s: Subject) => {
    setEditing(s);
    setClassId(s.classId);
    setName(s.name);
    setDescription(s.description);
  };

  const saveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      await saveEntityDoc(
        'subjects',
        editing.id,
        {
          classId,
          name: name.trim(),
          description: description.trim() || `${name.trim()} curriculum subject.`,
        },
        false
      );
      await createAuditLog('subject_updated', editing.id, `Updated subject ${name.trim()}`);
      notify('success', `Subject "${name.trim()}" updated.`);
    } else {
      const id = makeId('sub');
      await saveEntityDoc(
        'subjects',
        id,
        {
          id,
          classId,
          name: name.trim(),
          description: description.trim() || `${name.trim()} curriculum subject.`,
          displayOrder: subjects.filter((s) => s.classId === classId).length + 1,
          active: true,
        },
        true
      );
      await createAuditLog('subject_created', id, `Created subject ${name.trim()} under ${classId}`);
      notify('success', `Subject "${name.trim()}" created.`);
    }
    resetForm();
    await refreshAdminData();
  };

  const visibleSubjects = filterClassId === 'all' ? subjects : subjects.filter((s) => s.classId === filterClassId);

  return (
    <div className="space-y-6">
      <form onSubmit={saveSubject} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display">{editing ? `Edit Subject: ${editing.name}` : 'Add Subject'}</h2>
          {editing && (
            <button type="button" onClick={resetForm} className="text-xs text-slate-500 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium mb-1"><L>Class</L></label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Subject Name</L></label>
            <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Higher Mathematics" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Description</L></label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Topics covered" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">
            {editing ? 'Update Subject' : 'Add Subject'}
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-500">Showing {visibleSubjects.length} subject(s)</p>
        <select value={filterClassId} onChange={(e) => setFilterClassId(e.target.value)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <option value="all"><L>Filter: All Classes</L></option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Subject</L></th>
              <th className="py-3 px-4 font-semibold"><L>Class</L></th>
              <th className="py-3 px-4 font-semibold"><L>Description</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleSubjects.map((s) => (
              <tr key={s.id}>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">{s.name}</td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{classes.find((c) => c.id === s.classId)?.name || s.classId}</td>
                <td className="py-3 px-4 text-slate-500 max-w-xs truncate">{s.description}</td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button type="button" onClick={() => startEdit(s)} className="text-slate-700 dark:text-slate-300 font-semibold hover:underline">
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveEntityDoc('subjects', s.id, { active: !s.active }, false);
                      await refreshAdminData();
                    }}
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    {s.active ? 'Active' : 'Inactive'}
                  </button>
                  {role === 'root' && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm({
                          title: `Delete Subject "${s.name}"?`,
                          message: 'This permanently removes the subject record from Firestore.',
                          destructive: true,
                          confirmLabel: 'Delete Subject',
                          onConfirm: async () => {
                            await removeEntityDoc('subjects', s.id);
                            await createAuditLog('subject_deleted', s.id, s.name);
                            await refreshAdminData();
                          },
                        })
                      }
                      className="text-rose-600 font-semibold hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminChaptersSection() {
  const { classes, subjects, chapters, questions, role, refreshAdminData, notify, confirm } = usePlatform();
  const [filterSubId, setFilterSubId] = useState('all');
  const [editing, setEditing] = useState<Chapter | null>(null);
  const [subjectId, setSubjectId] = useState(subjects[0]?.id || '');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!subjectId && subjects[0]?.id) setSubjectId(subjects[0].id);
  }, [subjectId, subjects]);

  const resetForm = () => {
    setEditing(null);
    setName('');
    setDescription('');
  };

  const startEdit = (ch: Chapter) => {
    setEditing(ch);
    setSubjectId(ch.subjectId);
    setName(ch.name);
    setDescription(ch.description);
  };

  const saveChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    const sub = subjects.find((s) => s.id === subjectId);
    if (!sub || !name.trim()) return;
    if (editing) {
      await saveEntityDoc(
        'chapters',
        editing.id,
        {
          classId: sub.classId,
          subjectId: sub.id,
          name: name.trim(),
          description: description.trim() || 'Chapter practice syllabus.',
        },
        false
      );
      await createAuditLog('chapter_updated', editing.id, `Updated chapter ${name.trim()}`);
      notify('success', `Chapter "${name.trim()}" updated.`);
    } else {
      const id = makeId('ch');
      await saveEntityDoc(
        'chapters',
        id,
        {
          id,
          classId: sub.classId,
          subjectId: sub.id,
          name: name.trim(),
          description: description.trim() || 'Chapter practice syllabus.',
          displayOrder: chapters.filter((c) => c.subjectId === sub.id).length + 1,
          active: true,
        },
        true
      );
      await createAuditLog('chapter_created', id, `Created chapter ${name.trim()}`);
      notify('success', `Chapter "${name.trim()}" added.`);
    }
    resetForm();
    await refreshAdminData();
  };

  const visibleChapters = filterSubId === 'all' ? chapters : chapters.filter((ch) => ch.subjectId === filterSubId);

  return (
    <div className="space-y-6">
      <form onSubmit={saveChapter} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display">{editing ? `Edit Chapter: ${editing.name}` : 'Add Chapter'}</h2>
          {editing && (
            <button type="button" onClick={resetForm} className="text-xs text-slate-500 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium mb-1"><L>Subject</L></label>
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {classes.find((c) => c.id === s.classId)?.name} — {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Chapter Title</L></label>
            <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Chapter 4: Work & Energy" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1"><L>Description</L></label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Key learning outcomes" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">
            {editing ? 'Update Chapter' : 'Add Chapter'}
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-500">Showing {visibleChapters.length} chapter(s)</p>
        <select value={filterSubId} onChange={(e) => setFilterSubId(e.target.value)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <option value="all"><L>Filter: All Subjects</L></option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {classes.find((c) => c.id === s.classId)?.name} — {s.name}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Chapter</L></th>
              <th className="py-3 px-4 font-semibold"><L>Subject</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Questions</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleChapters.map((ch) => (
              <tr key={ch.id}>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">{ch.name}</td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{subjects.find((s) => s.id === ch.subjectId)?.name}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {questions.filter((q) => q.chapterId === ch.id).length}
                </td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button type="button" onClick={() => startEdit(ch)} className="text-slate-700 dark:text-slate-300 font-semibold hover:underline">
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveEntityDoc('chapters', ch.id, { active: !ch.active }, false);
                      await refreshAdminData();
                    }}
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    {ch.active ? 'Active' : 'Inactive'}
                  </button>
                  {role === 'root' && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm({
                          title: `Delete Chapter "${ch.name}"?`,
                          message: 'This permanently removes the chapter record.',
                          destructive: true,
                          confirmLabel: 'Delete Chapter',
                          onConfirm: async () => {
                            await removeEntityDoc('chapters', ch.id);
                            await createAuditLog('chapter_deleted', ch.id, ch.name);
                            await refreshAdminData();
                          },
                        })
                      }
                      className="text-rose-600 font-semibold hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminQuestionsSection() {
  const { classes, subjects, chapters, questions, firebaseUser, can, refreshAdminData, notify, confirm } = usePlatform();
  const [search, setSearch] = useState('');
  const [filterClass, setFilterClass] = useState('all');
  const [filterScope, setFilterScope] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [classId, setClassId] = useState(classes[0]?.id || 'free-exam');
  const classSubjects = subjects.filter((s) => s.classId === classId);
  const [subjectId, setSubjectId] = useState(classSubjects[0]?.id || subjects[0]?.id || '');
  const subChapters = chapters.filter((ch) => ch.subjectId === subjectId);
  const [chapterId, setChapterId] = useState(subChapters[0]?.id || chapters[0]?.id || '');

  const [questionText, setQuestionText] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState(0);
  const [explanation, setExplanation] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('Medium');
  const [accessScope, setAccessScope] = useState<AccessScope>('class');
  const [status, setStatus] = useState<QuestionStatus>('active');
  const [marks, setMarks] = useState(1);
  const [negativeMarks, setNegativeMarks] = useState(0.25);
  const [imageUrl, setImageUrl] = useState('');

  const resetEditor = () => {
    setEditingId(null);
    setQuestionText('');
    setOptions(['', '', '', '']);
    setCorrectIndex(0);
    setExplanation('');
    setDifficulty('Medium');
    setMarks(1);
    setNegativeMarks(0.25);
    setImageUrl('');
    setStatus('active');
  };

  const loadForEdit = (q: Question) => {
    setEditingId(q.id);
    setClassId(q.classId);
    setSubjectId(q.subjectId);
    setChapterId(q.chapterId);
    setQuestionText(q.questionText);
    const padded = [...q.options];
    while (padded.length < 4) padded.push('');
    setOptions(padded);
    setCorrectIndex(q.correctIndex);
    setExplanation(q.explanation || '');
    setDifficulty(q.difficulty);
    setAccessScope(q.accessScope);
    setStatus(q.status);
    setMarks(q.marks);
    setNegativeMarks(q.negativeMarks || 0);
    setImageUrl(q.imageUrl || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUploadImage = async (file: File) => {
    const url = await uploadReceiptOrImage(file, 'questions');
    setImageUrl(url);
    notify('success', 'Question image uploaded to Firebase Storage.');
  };

  const handleSaveQuestion = async (e: React.FormEvent, overrideStatus?: QuestionStatus) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!questionText.trim() || cleanOpts.length < 2) {
      notify('error', 'Question text and at least 2 options are required.');
      return;
    }
    const finalStatus = overrideStatus || status;
    const payload = {
      classId,
      subjectId: subjectId || classSubjects[0]?.id || 'sub-free-gen',
      chapterId: chapterId || subChapters[0]?.id || 'ch-free-phy',
      questionText: questionText.trim(),
      ...(imageUrl ? { imageUrl } : {}),
      options: cleanOpts,
      correctIndex: Math.min(correctIndex, cleanOpts.length - 1),
      explanation: explanation.trim() || 'Reviewed curriculum answer.',
      difficulty,
      marks,
      negativeMarks,
      accessScope,
      status: finalStatus,
    };

    if (editingId) {
      if (!can('edit_mcqs')) {
        notify('error', 'You do not have Edit MCQs permission.');
        return;
      }
      await saveEntityDoc('questions', editingId, payload, false);
      await createAuditLog('question_updated', editingId, `Updated MCQ (${accessScope}, ${finalStatus})`);
      notify('success', 'MCQ updated in Firestore.');
    } else {
      if (!can('add_mcqs')) {
        notify('error', 'You do not have Add MCQs permission.');
        return;
      }
      const id = makeId('q');
      await saveEntityDoc('questions', id, { id, ...payload, creatorId: firebaseUser.uid }, true);
      await createAuditLog('question_created', id, `Added MCQ (${accessScope}, ${finalStatus})`);
      notify('success', `MCQ saved as ${finalStatus}.`);
    }
    resetEditor();
    await refreshAdminData();
  };

  const filteredQuestions = questions.filter((q) => {
    if (filterClass !== 'all' && q.classId !== filterClass) return false;
    if (filterScope !== 'all' && q.accessScope !== filterScope) return false;
    if (filterStatus !== 'all' && q.status !== filterStatus) return false;
    if (search.trim() && !q.questionText.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-8">
      {(can('add_mcqs') || (editingId && can('edit_mcqs'))) && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleSaveQuestion(e)}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold font-display">
                {editingId ? 'Edit Existing MCQ' : 'Manual MCQ Editor (Unicode / বাংলা / Math)'}
              </h2>
              {editingId && (
                <button type="button" onClick={resetEditor} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
                  <X className="w-3.5 h-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <select
                value={classId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setClassId(cid);
                  const firstSub = subjects.find((s) => s.classId === cid);
                  setSubjectId(firstSub?.id || '');
                  const firstCh = chapters.find((ch) => ch.subjectId === firstSub?.id);
                  setChapterId(firstCh?.id || '');
                  setAccessScope(cid === 'free-exam' ? 'free' : 'class');
                }}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  const firstCh = chapters.find((ch) => ch.subjectId === e.target.value);
                  setChapterId(firstCh?.id || '');
                }}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {classSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {subChapters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
              </select>
            </div>

            <textarea
              rows={3}
              required
              placeholder="Write question text (supports বাংলা, x^2, H_2SO_4, \sqrt{16}, \log_{10}(100))…"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <div className="space-y-2">
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="correctOpt"
                    checked={correctIndex === idx}
                    onChange={() => setCorrectIndex(idx)}
                    aria-label={`Mark option ${idx + 1} as correct`}
                  />
                  <input
                    type="text"
                    required={idx < 2}
                    placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                    value={opt}
                    onChange={(e) => {
                      const next = [...options];
                      next[idx] = e.target.value;
                      setOptions(next);
                    }}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              ))}
            </div>

            <textarea
              rows={2}
              placeholder="Answer explanation…"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="w-full px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)} className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="Easy"><L>Easy</L></option>
                <option value="Medium"><L>Medium</L></option>
                <option value="Hard"><L>Hard</L></option>
              </select>
              <select value={accessScope} onChange={(e) => setAccessScope(e.target.value as AccessScope)} className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="free"><L>Scope: Free Exam</L></option>
                <option value="class"><L>Scope: Class Pass</L></option>
                <option value="full"><L>Scope: Full Pass</L></option>
              </select>
              <input type="number" step="0.25" value={marks} onChange={(e) => setMarks(Number(e.target.value) || 1)} placeholder="Marks" className="px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <input type="number" step="0.25" value={negativeMarks} onChange={(e) => setNegativeMarks(Number(e.target.value) || 0)} placeholder="Neg Marks" className="px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{imageUrl ? 'Diagram Attached' : 'Upload Diagram Image'}</span>
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && void handleUploadImage(e.target.files[0])} />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => void handleSaveQuestion(e, 'draft')}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  onClick={(e) => void handleSaveQuestion(e, 'active')}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  {editingId ? 'Update & Publish' : 'Publish MCQ'}
                </button>
              </div>
            </div>
          </form>

          {/* Live Student-Facing Preview */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <p className="text-xs font-mono text-slate-500">Live Student Preview · {difficulty} · {accessScope.toUpperCase()}</p>
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
              <MathText text={questionText || 'Your formatted MCQ preview will appear here…'} />
            </p>
            {imageUrl && <img src={imageUrl} alt="Question diagram" className="max-h-40 rounded-lg border border-slate-200 dark:border-slate-800 object-contain" />}
            <div className="space-y-2">
              {options.map((opt, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg border text-xs ${
                    idx === correctIndex
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 font-medium'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span className="font-mono mr-2">{String.fromCharCode(65 + idx)}.</span>
                  <MathText text={opt || `Option ${String.fromCharCode(65 + idx)}`} />
                </div>
              ))}
            </div>
            {explanation && (
              <p className="text-xs text-slate-600 dark:text-slate-400 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="font-semibold text-slate-800 dark:text-slate-200"><L>Explanation:</L></span>
                <MathText text={explanation} />
              </p>
            )}
          </div>
        </div>
      )}

      {/* Existing Question Bank Table with Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold font-display">Question Bank ({filteredQuestions.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select value={filterClass} onChange={(e) => setFilterClass(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="all"><L>All Classes</L></option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={filterScope} onChange={(e) => setFilterScope(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="all"><L>All Scopes</L></option>
              <option value="free"><L>Free</L></option>
              <option value="class"><L>Class</L></option>
              <option value="full"><L>Full</L></option>
            </select>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="all"><L>All Status</L></option>
              <option value="active"><L>Active</L></option>
              <option value="draft"><L>Draft</L></option>
              <option value="archived"><L>Archived</L></option>
            </select>
            <input
              type="text"
              placeholder="Search questions…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-52"
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>Question</L></th>
                <th className="py-3 px-4 font-semibold"><L>Class</L></th>
                <th className="py-3 px-4 font-semibold"><L>Scope</L></th>
                <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredQuestions.slice(0, 60).map((q) => (
                <tr key={q.id}>
                  <td className="py-3 px-4 max-w-md truncate font-medium text-slate-900 dark:text-slate-100">
                    <MathText text={q.questionText} />
                  </td>
                  <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                    {classes.find((c) => c.id === q.classId)?.name || q.classId}
                  </td>
                  <td className="py-3 px-4 font-mono uppercase">{q.accessScope}</td>
                  <td className="py-3 px-4 font-mono uppercase">{q.status}</td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    {can('edit_mcqs') && (
                      <button
                        type="button"
                        onClick={() => loadForEdit(q)}
                        className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    )}
                    {can('delete_mcqs') && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = q.status === 'archived' ? 'active' : 'archived';
                            await saveEntityDoc('questions', q.id, { status: nextStatus }, false);
                            await createAuditLog('question_status_changed', q.id, `Set status=${nextStatus}`);
                            await refreshAdminData();
                          }}
                          className="text-amber-700 dark:text-amber-400 font-semibold hover:underline"
                        >
                          {q.status === 'archived' ? 'Restore' : 'Archive'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            confirm({
                              title: 'Permanently Delete Question?',
                              message: 'This removes the MCQ permanently from Firestore. Use Archive instead if you want to keep past exam review references.',
                              destructive: true,
                              confirmLabel: 'Delete Permanently',
                              onConfirm: async () => {
                                await removeEntityDoc('questions', q.id);
                                await createAuditLog('question_deleted', q.id, q.questionText.slice(0, 80));
                                notify('info', 'Question permanently deleted.');
                                await refreshAdminData();
                              },
                            })
                          }
                          className="text-rose-600 font-semibold hover:underline"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AdminJsonImportSection() {
  const { classes, subjects, chapters, questions, firebaseUser, refreshAdminData, notify } = usePlatform();
  const [classId, setClassId] = useState(classes[0]?.id || 'free-exam');
  const filteredSubjects = subjects.filter((s) => s.classId === classId);
  const [subjectId, setSubjectId] = useState(filteredSubjects[0]?.id || subjects[0]?.id || '');
  const filteredChapters = chapters.filter((ch) => ch.subjectId === subjectId);
  const [chapterId, setChapterId] = useState(filteredChapters[0]?.id || chapters[0]?.id || '');
  const [accessScope, setAccessScope] = useState<AccessScope>(classId === 'free-exam' ? 'free' : 'class');
  const [fileName, setFileName] = useState('pasted-batch.json');
  const [rawJson, setRawJson] = useState('');
  const [validation, setValidation] = useState<ReturnType<typeof validateBulkJsonQuestions> | null>(null);
  const [committing, setCommitting] = useState(false);

  const handleClassChange = (cid: string) => {
    setClassId(cid);
    const firstSub = subjects.find((s) => s.classId === cid);
    setSubjectId(firstSub?.id || '');
    const firstCh = chapters.find((ch) => ch.subjectId === firstSub?.id);
    setChapterId(firstCh?.id || '');
    setAccessScope(cid === 'free-exam' ? 'free' : 'class');
  };

  const handleSubjectChange = (sid: string) => {
    setSubjectId(sid);
    const firstCh = chapters.find((ch) => ch.subjectId === sid);
    setChapterId(firstCh?.id || '');
  };

  const downloadSample = () => {
    const sample = [
      {
        questionText: 'What is the SI unit of Power?',
        options: ['Joule', 'Watt', 'Newton', 'Pascal'],
        correctIndex: 1,
        explanation: 'Power is energy per unit time: 1 Watt = 1 Joule/second.',
        difficulty: 'Easy',
        tags: ['Physics', 'Units'],
        marks: 1,
        negativeMarks: 0.25,
      },
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apexmcq-sample-questions.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleValidate = () => {
    try {
      const parsed = JSON.parse(rawJson);
      const report = validateBulkJsonQuestions(
        parsed,
        questions.map((q) => q.questionText)
      );
      setValidation(report);
    } catch {
      notify('error', 'Malformed JSON syntax. Check brackets and quotes.');
    }
  };

  const handleFileDrop = async (file: File) => {
    setFileName(file.name);
    const text = await file.text();
    setRawJson(text);
  };

  const commitValid = async () => {
    if (!validation || validation.validItems.length === 0 || !firebaseUser) return;
    setCommitting(true);
    try {
      const targetSub = subjectId || filteredSubjects[0]?.id || 'sub-free-gen';
      const targetCh = chapterId || filteredChapters[0]?.id || 'ch-free-phy';
      const itemsToCommit: Array<Omit<Question, 'createdAt' | 'updatedAt'>> = validation.validItems.map((item) => ({
        id: makeId('q'),
        classId,
        subjectId: targetSub,
        chapterId: targetCh,
        questionText: item.questionText,
        options: item.options,
        correctIndex: item.correctIndex,
        explanation: item.explanation,
        difficulty: item.difficulty,
        tags: item.tags,
        source: item.source,
        marks: item.marks,
        negativeMarks: item.negativeMarks,
        accessScope,
        status: 'active',
        creatorId: firebaseUser.uid,
      }));

      await bulkCommitQuestions(itemsToCommit, {
        id: makeId('imp'),
        importType: 'json',
        fileName,
        importedBy: firebaseUser.uid,
        importedByEmail: firebaseUser.email || '',
        classId,
        subjectId: targetSub,
        totalQuestions: validation.validItems.length + validation.duplicates.length + validation.invalid.length,
        successfulImports: itemsToCommit.length,
        failedImports: validation.invalid.length,
        duplicateCount: validation.duplicates.length,
      });

      await createAuditLog('bulk_json_import', fileName, `Imported ${itemsToCommit.length} questions`);
      notify('success', `Committed ${itemsToCommit.length} questions to Firestore.`);
      setRawJson('');
      setValidation(null);
      await refreshAdminData();
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold font-display"><L>JSON Bulk Question Import</L></h2>
          <button type="button" onClick={downloadSample} className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
            <Download className="w-3.5 h-3.5" />
            <span><L>Download Sample JSON Template</L></span>
          </button>
        </div>

        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          <select value={classId} onChange={(e) => handleClassChange(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={subjectId} onChange={(e) => handleSubjectChange(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            {filteredSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={chapterId} onChange={(e) => setChapterId(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            {filteredChapters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
          </select>
          <select value={accessScope} onChange={(e) => setAccessScope(e.target.value as AccessScope)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="free"><L>Free Exam</L></option>
            <option value="class"><L>Class Pass</L></option>
            <option value="full"><L>Full Pass</L></option>
          </select>
        </div>

        <label className="block border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950">
          <Upload className="w-5 h-5 mx-auto text-indigo-600 mb-1.5" />
          <p className="text-xs font-medium"><L>Upload JSON file or paste JSON array below</L></p>
          <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => e.target.files?.[0] && void handleFileDrop(e.target.files[0])} />
        </label>

        <textarea
          rows={7}
          placeholder='[{"questionText": "...", "options": ["A", "B", "C", "D"], "correctIndex": 0, "explanation": "..."}]'
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />

        <div className="flex justify-end gap-2">
          <button type="button" onClick={handleValidate} className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold">
            Validate & Preview Schema
          </button>
        </div>
      </div>

      {validation && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold font-display"><L>Validation Report</L></h3>
          <div className="grid grid-cols-3 gap-4 text-xs font-mono">
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300">
              Valid Ready: {validation.validItems.length}
            </div>
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
              Duplicates Skipped: {validation.duplicates.length}
            </div>
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300">
              Invalid Entries: {validation.invalid.length}
            </div>
          </div>

          {validation.invalid.length > 0 && (
            <div className="text-xs text-rose-700 dark:text-rose-400 space-y-1">
              {validation.invalid.map((err, i) => (
                <p key={i}>Row #{err.index + 1}: {err.reason}</p>
              ))}
            </div>
          )}

          {validation.validItems.length > 0 && (
            <button
              type="button"
              disabled={committing}
              onClick={commitValid}
              className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              {committing ? 'Committing Batch…' : `Approve & Import ${validation.validItems.length} Valid Questions`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AdminAiImportSection() {
  const { classes, subjects, chapters, questions, firebaseUser, can, refreshAdminData, notify } = usePlatform();
  const [classId, setClassId] = useState(classes[0]?.id || 'class-10');
  const filteredSubjects = subjects.filter((s) => s.classId === classId);
  const [subjectId, setSubjectId] = useState(filteredSubjects[0]?.id || subjects[0]?.id || '');
  const filteredChapters = chapters.filter((ch) => ch.subjectId === subjectId);
  const [chapterId, setChapterId] = useState(filteredChapters[0]?.id || chapters[0]?.id || '');
  const [accessScope, setAccessScope] = useState<AccessScope>(classId === 'free-exam' ? 'free' : 'class');
  const [instructions, setInstructions] = useState(
    'Extract all MCQs, identify options A–D, match the provided answer key and explanations accurately, preserve Bengali and math equations, and flag any ambiguous or missing answers.'
  );
  const [rawText, setRawText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedAiQuestion[]>([]);
  const [committing, setCommitting] = useState(false);

  const handleClassChange = (cid: string) => {
    setClassId(cid);
    const firstSub = subjects.find((s) => s.classId === cid);
    setSubjectId(firstSub?.id || '');
    const firstCh = chapters.find((ch) => ch.subjectId === firstSub?.id);
    setChapterId(firstCh?.id || '');
    setAccessScope(cid === 'free-exam' ? 'free' : 'class');
  };

  const handleSubjectChange = (sid: string) => {
    setSubjectId(sid);
    const firstCh = chapters.find((ch) => ch.subjectId === sid);
    setChapterId(firstCh?.id || '');
  };

  const handleExtract = async () => {
    if (rawText.trim().length < 10) {
      notify('error', 'Paste question text before running Gemini extraction.');
      return;
    }
    setExtracting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/ai/extract-questions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          instructions,
          rawText,
          className: classes.find((c) => c.id === classId)?.name,
          subjectName: subjects.find((s) => s.id === subjectId)?.name,
          chapterName: chapters.find((ch) => ch.id === chapterId)?.name,
        }),
      });
      const data = (await res.json()) as { questions?: ExtractedAiQuestion[]; error?: string };
      if (!res.ok || !data.questions) {
        throw new Error(data.error || 'Gemini extraction failed.');
      }
      const existingSet = new Set(questions.map((q) => q.questionText.trim().toLowerCase()));
      const enriched = data.questions.map((q) => ({
        ...q,
        isDuplicate: existingSet.has(q.questionText.trim().toLowerCase()),
      }));
      setExtracted(enriched);
      notify('success', `Gemini extracted ${enriched.length} MCQ(s). Review and explicitly approve before importing.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI extraction failed.';
      notify('error', msg);
    } finally {
      setExtracting(false);
    }
  };

  const handleApproveAndImport = async () => {
    if (!can('approve_ai_imports')) {
      notify('error', 'You do not have the "Approve AI Imports" permission.');
      return;
    }
    if (!firebaseUser) return;
    const approvedItems = extracted.filter(
      (q) => q.approved && q.correctIndex !== null && q.correctIndex >= 0 && q.options.length >= 2
    );
    if (approvedItems.length === 0) {
      notify('error', 'Select at least one valid question with a confirmed correct answer before importing.');
      return;
    }

    setCommitting(true);
    try {
      const targetSub = subjectId || filteredSubjects[0]?.id || 'sub-free-gen';
      const targetCh = chapterId || filteredChapters[0]?.id || 'ch-free-phy';
      const payload: Array<Omit<Question, 'createdAt' | 'updatedAt'>> = approvedItems.map((q) => ({
        id: makeId('q'),
        classId,
        subjectId: targetSub,
        chapterId: targetCh,
        questionText: q.questionText.trim(),
        options: q.options,
        correctIndex: q.correctIndex!,
        explanation: q.explanation || 'AI-extracted & admin-verified explanation.',
        difficulty: q.difficulty,
        tags: q.tags,
        source: 'Gemini AI Importer (Admin Approved)',
        marks: 1,
        negativeMarks: 0.25,
        accessScope,
        status: 'active',
        creatorId: firebaseUser.uid,
      }));

      await bulkCommitQuestions(payload, {
        id: makeId('imp'),
        importType: 'ai',
        fileName: `gemini-extract-${new Date().toISOString().slice(0, 10)}`,
        importedBy: firebaseUser.uid,
        importedByEmail: firebaseUser.email || '',
        classId,
        subjectId: targetSub,
        totalQuestions: extracted.length,
        successfulImports: payload.length,
        failedImports: extracted.length - payload.length,
        duplicateCount: extracted.filter((q) => q.isDuplicate).length,
      });

      await createAuditLog('ai_question_import_approved', `${classId}/${targetSub}`, `Approved & saved ${payload.length} AI questions`);
      notify('success', `Imported ${payload.length} admin-approved AI questions into Firestore.`);
      setExtracted([]);
      setRawText('');
      await refreshAdminData();
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-bold font-display"><L>Gemini AI Question Importer (6-Step Verified Pipeline)</L></h2>
          <p className="text-xs text-slate-500 mt-1">
            All Gemini calls execute strictly on the secure Node.js backend. Extracted MCQs are never saved until you review and explicitly approve them.
          </p>
        </div>

        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-medium mb-1"><L>1. Class</L></label>
            <select value={classId} onChange={(e) => handleClassChange(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1"><L>Subject</L></label>
            <select value={subjectId} onChange={(e) => handleSubjectChange(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {filteredSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1"><L>Chapter</L></label>
            <select value={chapterId} onChange={(e) => setChapterId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {filteredChapters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1"><L>Access Scope</L></label>
            <select value={accessScope} onChange={(e) => setAccessScope(e.target.value as AccessScope)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="free"><L>Free Exam</L></option>
              <option value="class"><L>Class Pass</L></option>
              <option value="full"><L>Full Pass</L></option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1"><L>2. Extraction Instructions for Gemini</L></label>
          <textarea
            rows={2}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1"><L>3. Paste Raw Questions, Options & Answer Key (English / বাংলা / Math)</L></label>
          <textarea
            rows={8}
            placeholder="Paste raw MCQs and answer keys here…"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <button
          type="button"
          disabled={extracting}
          onClick={handleExtract}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
        >
          <Sparkles className="w-4 h-4" />
          <span>{extracting ? 'Extracting Structured MCQs via Gemini…' : '4. Extract MCQs with Gemini'}</span>
        </button>
      </div>

      {extracted.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-sm font-bold font-display">
              5. Review Extracted Questions ({extracted.filter((q) => q.approved).length} / {extracted.length} Approved)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setExtracted((prev) =>
                    prev.map((q) => ({ ...q, approved: !q.ambiguous && q.correctIndex !== null }))
                  )
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Approve All Clean
              </button>
              <button
                type="button"
                disabled={committing || !can('approve_ai_imports')}
                onClick={handleApproveAndImport}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {committing ? 'Importing…' : '6. Commit Approved Questions'}
              </button>
            </div>
          </div>

          {extracted.map((q, idx) => (
            <div
              key={q.tempId}
              className={`bg-white dark:bg-slate-900 border rounded-xl p-5 space-y-3 ${
                q.ambiguous || q.isDuplicate
                  ? 'border-amber-400 dark:border-amber-700'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={q.approved}
                    onChange={(e) =>
                      setExtracted((prev) =>
                        prev.map((x) => (x.tempId === q.tempId ? { ...x, approved: e.target.checked } : x))
                      )
                    }
                  />
                  <span>Question #{idx + 1} · {q.difficulty}</span>
                </label>
                <div className="flex items-center gap-3 text-xs">
                  {q.isDuplicate && <span className="text-amber-700 dark:text-amber-400 font-semibold"><L>Possible Duplicate</L></span>}
                  {q.ambiguous && (
                    <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{q.flagReason || 'Ambiguous Answer'}</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setExtracted((prev) => prev.filter((x) => x.tempId !== q.tempId))}
                    className="text-rose-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={q.questionText}
                onChange={(e) =>
                  setExtracted((prev) =>
                    prev.map((x) => (x.tempId === q.tempId ? { ...x, questionText: e.target.value } : x))
                  )
                }
                className="w-full px-3 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />

              <div className="grid sm:grid-cols-2 gap-2">
                {q.options.map((opt, optIdx) => (
                  <div key={optIdx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`ai-correct-${q.tempId}`}
                      checked={q.correctIndex === optIdx}
                      onChange={() =>
                        setExtracted((prev) =>
                          prev.map((x) =>
                            x.tempId === q.tempId ? { ...x, correctIndex: optIdx, ambiguous: false } : x
                          )
                        )
                      }
                    />
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) =>
                        setExtracted((prev) =>
                          prev.map((x) => {
                            if (x.tempId !== q.tempId) return x;
                            const nextOpts = [...x.options];
                            nextOpts[optIdx] = e.target.value;
                            return { ...x, options: nextOpts };
                          })
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                ))}
              </div>

              <input
                type="text"
                placeholder="Explanation…"
                value={q.explanation}
                onChange={(e) =>
                  setExtracted((prev) =>
                    prev.map((x) => (x.tempId === q.tempId ? { ...x, explanation: e.target.value } : x))
                  )
                }
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminImportHistorySection() {
  const { adminImports } = usePlatform();
  if (adminImports.length === 0) {
    return (
      <EmptyState
        title="No Bulk Imports Recorded Yet"
        description="Committed JSON Bulk Imports and Gemini AI Question Extractions will appear here with audit counts."
      />
    );
  }
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
      <table className="w-full text-xs text-left">
        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
          <tr>
            <th className="py-3 px-4 font-semibold"><L>Source / File</L></th>
            <th className="py-3 px-4 font-semibold"><L>Type</L></th>
            <th className="py-3 px-4 font-semibold"><L>Imported By</L></th>
            <th className="py-3 px-4 font-semibold text-right"><L>Imported / Total</L></th>
            <th className="py-3 px-4 font-semibold text-right"><L>Duplicates</L></th>
            <th className="py-3 px-4 font-semibold text-right"><L>Date</L></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {adminImports.map((imp) => (
            <tr key={imp.id}>
              <td className="py-3 px-4 font-mono">{imp.fileName}</td>
              <td className="py-3 px-4 uppercase font-mono">{imp.importType}</td>
              <td className="py-3 px-4">{imp.importedByEmail || imp.importedBy}</td>
              <td className="py-3 px-4 text-right font-mono tabular-nums">{imp.successfulImports}/{imp.totalQuestions}</td>
              <td className="py-3 px-4 text-right font-mono tabular-nums">{imp.duplicateCount}</td>
              <td className="py-3 px-4 text-right font-mono">{new Date(imp.createdAt).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdminReportsSection() {
  const { adminReports, questions, refreshAdminData, notify } = usePlatform();
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'resolved' | 'dismissed'>('all');
  const [editingQ, setEditingQ] = useState<Question | null>(null);
  const [editQText, setEditQText] = useState('');
  const [editExpl, setEditExpl] = useState('');

  const filtered = statusFilter === 'all' ? adminReports : adminReports.filter((r) => r.status === statusFilter);

  const openQuickFix = (q: Question) => {
    setEditingQ(q);
    setEditQText(q.questionText);
    setEditExpl(q.explanation || '');
  };

  const saveQuickFix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQ) return;
    await saveEntityDoc(
      'questions',
      editingQ.id,
      { questionText: editQText.trim(), explanation: editExpl.trim() },
      false
    );
    await createAuditLog('reported_question_fixed', editingQ.id, 'Applied correction from report review');
    setEditingQ(null);
    notify('success', 'Question corrected in Firestore.');
    await refreshAdminData();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {(['all', 'pending', 'resolved', 'dismissed'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
              statusFilter === st
                ? 'bg-indigo-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No Question Reports Found" description="Student correction suggestions will appear here for review." />
      ) : (
        <div className="space-y-3">
          {filtered.map((rep) => {
            const q = questions.find((x) => x.id === rep.questionId);
            return (
              <div key={rep.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <p className="font-mono text-slate-500">
                    {rep.status.toUpperCase()} · Reported by {rep.userEmail || rep.userId} · {rep.reason}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {q ? <MathText text={q.questionText} /> : rep.questionId}
                  </p>
                  {rep.suggestion && <p className="text-slate-600 dark:text-slate-400">Suggestion: {rep.suggestion}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {q && (
                    <button
                      type="button"
                      onClick={() => openQuickFix(q)}
                      className="px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-400 text-xs font-semibold"
                    >
                      Quick Fix MCQ
                    </button>
                  )}
                  {rep.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await saveEntityDoc('question_reports', rep.id, { status: 'resolved' }, false);
                          await createAuditLog('report_resolved', rep.id, rep.questionId);
                          notify('success', 'Report marked as resolved.');
                          await refreshAdminData();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await saveEntityDoc('question_reports', rep.id, { status: 'dismissed' }, false);
                          await createAuditLog('report_dismissed', rep.id, rep.questionId);
                          notify('info', 'Report dismissed.');
                          await refreshAdminData();
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingQ && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={saveQuickFix} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4">
            <h2 className="text-base font-bold font-display"><L>Quick-Fix Reported MCQ</L></h2>
            <div>
              <label className="block text-xs font-medium mb-1"><L>Question Text</L></label>
              <textarea rows={3} required value={editQText} onChange={(e) => setEditQText(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1"><L>Explanation</L></label>
              <textarea rows={3} value={editExpl} onChange={(e) => setEditExpl(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingQ(null)} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white">
                Save Correction
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function AdminPaymentsSection() {
  const { adminPayments, adminOrders, firebaseUser, can, refreshAdminData, notify } = usePlatform();
  const [tab, setTab] = useState<'payments' | 'orders'>('payments');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [rejectTarget, setRejectTarget] = useState<PaymentRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<{
    orderNo: string;
    txId: string;
    url: string;
    loading: boolean;
    error?: string;
  } | null>(null);

  const openReceiptPreview = async (payment: PaymentRecord) => {
    if (!payment.receiptUrl) return;
    setReceiptPreview({ orderNo: payment.orderNo, txId: payment.transactionId, url: '', loading: true });
    try {
      const resolved = await resolveAttachmentUrl(payment.receiptUrl);
      setReceiptPreview({ orderNo: payment.orderNo, txId: payment.transactionId, url: resolved, loading: false });
    } catch (err) {
      setReceiptPreview({
        orderNo: payment.orderNo,
        txId: payment.transactionId,
        url: '',
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to load payment receipt.',
      });
    }
  };

  const filteredPayments = adminPayments.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    const q = search.toLowerCase();
    return (
      p.orderNo.toLowerCase().includes(q) ||
      (p.userEmail || '').toLowerCase().includes(q) ||
      p.senderAccountNumber.toLowerCase().includes(q) ||
      p.transactionId.toLowerCase().includes(q)
    );
  });

  const filteredOrders = adminOrders.filter((o) => {
    const q = search.toLowerCase();
    return (
      o.orderNo.toLowerCase().includes(q) ||
      (o.userEmail || '').toLowerCase().includes(q) ||
      o.planName.toLowerCase().includes(q)
    );
  });

  const handleApprove = async (payment: PaymentRecord) => {
    if (!can('approve_payments') || !firebaseUser) return;
    const order = adminOrders.find((o) => o.id === payment.orderId || o.orderNo === payment.orderNo);
    const startIso = new Date().toISOString();
    const expiryIso = calculateSubscriptionExpiry(startIso, order?.durationMonths || 1);
    const internalNote = notesMap[payment.id]?.trim();

    await saveEntityDoc(
      'payments',
      payment.id,
      {
        status: 'approved',
        reviewedBy: firebaseUser.uid,
        ...(internalNote ? { internalNotes: internalNote } : {}),
      },
      false
    );
    if (order) {
      await saveEntityDoc('orders', order.id, { status: 'paid' }, false);
    }

    const subId = makeId('sub');
    await saveEntityDoc(
      'subscriptions',
      subId,
      {
        id: subId,
        userId: payment.userId,
        userEmail: payment.userEmail || '',
        planId: order?.planId || 'verified-order',
        planName: order?.planName || `Order ${payment.orderNo}`,
        accessScope: order?.accessScope || 'full',
        ...(order?.classId ? { classId: order.classId } : {}),
        status: 'active',
        startDate: startIso,
        expiryDate: expiryIso,
        orderId: payment.orderNo,
      },
      true
    );

    await createNotification(
      payment.userId,
      `Payment Approved — ${payment.orderNo}`,
      `Your payment of ৳${payment.amountPaid} (${payment.transactionId}) has been approved. Subscription active until ${new Date(expiryIso).toLocaleDateString()}.`,
      'payment'
    );
    await createAuditLog('payment_approved', payment.orderNo, `Approved ৳${payment.amountPaid} (${payment.transactionId})`);
    notify('success', `Approved payment ${payment.transactionId} and activated subscription.`);
    await refreshAdminData();
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !can('reject_payments') || !firebaseUser) return;
    const internalNote = notesMap[rejectTarget.id]?.trim();
    await saveEntityDoc(
      'payments',
      rejectTarget.id,
      {
        status: 'rejected',
        rejectionReason: rejectReason.trim() || 'Transaction could not be matched.',
        ...(internalNote ? { internalNotes: internalNote } : {}),
        reviewedBy: firebaseUser.uid,
      },
      false
    );
    await saveEntityDoc('orders', rejectTarget.orderId, { status: 'rejected' }, false);
    await createNotification(
      rejectTarget.userId,
      `Payment Rejected — ${rejectTarget.orderNo}`,
      `Reason: ${rejectReason.trim() || 'Transaction could not be matched.'}. You may resubmit on your order page.`,
      'payment'
    );
    await createAuditLog('payment_rejected', rejectTarget.orderNo, `Rejected: ${rejectReason.trim()}`);
    setRejectTarget(null);
    setRejectReason('');
    notify('info', 'Payment rejected and student notified.');
    await refreshAdminData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab('payments')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
              tab === 'payments' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Payment Queue ({adminPayments.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
              tab === 'orders' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            All Orders ({adminOrders.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'payments' && (
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending' | 'approved' | 'rejected')} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="all"><L>All Statuses</L></option>
              <option value="pending"><L>Pending</L></option>
              <option value="approved"><L>Approved</L></option>
              <option value="rejected"><L>Rejected</L></option>
            </select>
          )}
          <div className="relative w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Order ID, email, sender, TrxID…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>
      </div>

      {tab === 'payments' ? (
        filteredPayments.length === 0 ? (
          <EmptyState title="No Payment Submissions Found" description="Manual bKash, Nagad, Rocket, Upay, and Bank Transfer submissions appear here." />
        ) : (
          <div className="space-y-3">
            {filteredPayments.map((p) => {
              const linkedOrder = adminOrders.find((o) => o.id === p.orderId || o.orderNo === p.orderNo);
              return (
                <div key={p.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1 text-xs">
                      <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {p.orderNo} · ৳{p.amountPaid} · {p.paymentMethod} · TrxID: {p.transactionId}
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">
                        Student: {p.userEmail || p.userId} · Sender: {p.senderAccountNumber} → To: {p.receivingAccountNumber}
                      </p>
                      {linkedOrder && (
                        <p className="text-slate-500">
                          Plan: {linkedOrder.planName} ({linkedOrder.durationMonths}m)
                          {linkedOrder.voucherCode ? ` · Voucher: ${linkedOrder.voucherCode} (-৳${linkedOrder.discountAmount})` : ''}
                        </p>
                      )}
                      <p className="text-slate-500 font-mono uppercase">
                        Status: {p.status} · {new Date(p.createdAt).toLocaleString()}
                      </p>
                      {p.rejectionReason && <p className="text-rose-600 dark:text-rose-400">Rejection Reason: {p.rejectionReason}</p>}
                      {p.internalNotes && <p className="text-slate-500 italic">Internal Note: {p.internalNotes}</p>}
                      {p.receiptUrl && (
                        <button
                          type="button"
                          onClick={() => void openReceiptPreview(p)}
                          className="text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span><L>View Uploaded Receipt</L></span>
                        </button>
                      )}
                    </div>

                    {p.status === 'pending' && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                        <input
                          type="text"
                          placeholder="Optional internal verification note…"
                          value={notesMap[p.id] || ''}
                          onChange={(e) => setNotesMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-52"
                        />
                        {can('approve_payments') && (
                          <button
                            type="button"
                            onClick={() => void handleApprove(p)}
                            className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span><L>Approve & Activate</L></span>
                          </button>
                        )}
                        {can('reject_payments') && (
                          <button
                            type="button"
                            onClick={() => setRejectTarget(p)}
                            className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs font-semibold"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span><L>Reject</L></span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filteredOrders.length === 0 ? (
        <EmptyState title="No Orders Created Yet" description="Student subscription orders appear here as soon as plans are selected." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>Order No</L></th>
                <th className="py-3 px-4 font-semibold"><L>Student</L></th>
                <th className="py-3 px-4 font-semibold"><L>Plan</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Final Amount</L></th>
                <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Created</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredOrders.map((o) => (
                <tr key={o.id}>
                  <td className="py-3 px-4 font-mono font-bold">{o.orderNo}</td>
                  <td className="py-3 px-4 font-mono">{o.userEmail || o.userId}</td>
                  <td className="py-3 px-4">{o.planName} ({o.durationMonths}m)</td>
                  <td className="py-3 px-4 text-right font-mono">
                    ৳{o.finalAmount}
                    {o.discountAmount > 0 && <span className="text-emerald-600 ml-1">(-৳{o.discountAmount})</span>}
                  </td>
                  <td className="py-3 px-4 font-mono uppercase">{o.status.replace('_', ' ')}</td>
                  <td className="py-3 px-4 text-right font-mono">{new Date(o.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rejectTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleReject} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <h2 className="text-base font-bold font-display">Reject Payment {rejectTarget.orderNo}</h2>
            <textarea
              rows={3}
              required
              placeholder="Provide a clear rejection reason for the student…"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white">
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      {receiptPreview && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold font-display">Payment Proof — {receiptPreview.orderNo}</h3>
                <p className="text-[11px] font-mono text-slate-500">TrxID: {receiptPreview.txId}</p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close receipt preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-[75vh] overflow-auto flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950">
              {receiptPreview.loading ? (
                <p className="text-xs text-slate-500 py-10"><L>Loading receipt proof…</L></p>
              ) : receiptPreview.error ? (
                <p className="text-xs text-rose-600 dark:text-rose-400 py-8">{receiptPreview.error}</p>
              ) : receiptPreview.url.startsWith('data:application/pdf') ||
                receiptPreview.url.toLowerCase().includes('.pdf') ? (
                <div className="space-y-3 text-center py-6">
                  <p className="text-xs text-slate-600 dark:text-slate-400"><L>PDF receipt ready to download.</L></p>
                  <a
                    href={receiptPreview.url}
                    download={`receipt-${receiptPreview.orderNo}.pdf`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 text-white text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span><L>Download PDF Receipt</L></span>
                  </a>
                </div>
              ) : (
                <img
                  src={receiptPreview.url}
                  alt={`Payment receipt for ${receiptPreview.orderNo}`}
                  className="max-w-full max-h-[65vh] rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AdminPlansSection() {
  const { plans, classes, role, refreshAdminData, notify, confirm } = usePlatform();
  const [editing, setEditing] = useState<SubscriptionPlan | null>(null);
  const [name, setName] = useState('');
  const [accessScope, setAccessScope] = useState<SubscriptionScope>('class');
  const [classId, setClassId] = useState('class-10');
  const [durationMonths, setDurationMonths] = useState(1);
  const [price, setPrice] = useState(400);
  const [promoPrice, setPromoPrice] = useState('');
  const [description, setDescription] = useState('');

  const resetForm = () => {
    setEditing(null);
    setName('');
    setAccessScope('class');
    setClassId('class-10');
    setDurationMonths(1);
    setPrice(400);
    setPromoPrice('');
    setDescription('');
  };

  const startEdit = (p: SubscriptionPlan) => {
    setEditing(p);
    setName(p.name);
    setAccessScope(p.accessScope);
    setClassId(p.classId || 'class-10');
    setDurationMonths(p.durationMonths);
    setPrice(p.price);
    setPromoPrice(typeof p.promotionalPrice === 'number' ? String(p.promotionalPrice) : '');
    setDescription(p.description);
  };

  const savePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload = {
      name: name.trim(),
      accessScope,
      ...(accessScope === 'class' ? { classId } : {}),
      durationMonths,
      price,
      ...(promoPrice.trim() ? { promotionalPrice: Number(promoPrice) } : {}),
      description: description.trim() || 'Configured subscription plan.',
    };
    if (editing) {
      await saveEntityDoc('subscription_plans', editing.id, payload, false);
      await createAuditLog('plan_updated', editing.id, `Updated plan ${name.trim()} at ৳${price}`);
      notify('success', 'Subscription plan updated.');
    } else {
      const id = makeId('plan');
      await saveEntityDoc(
        'subscription_plans',
        id,
        { id, ...payload, active: true, displayOrder: plans.length + 1 },
        true
      );
      await createAuditLog('plan_created', id, `Created plan ${name.trim()} at ৳${price}`);
      notify('success', 'Subscription plan saved to Firestore.');
    }
    resetForm();
    await refreshAdminData();
  };

  return (
    <div className="space-y-6">
      <form onSubmit={savePlan} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display">{editing ? `Edit Plan: ${editing.name}` : 'Create Subscription Plan'}</h2>
          {editing && (
            <button type="button" onClick={resetForm} className="text-xs text-slate-500 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Plan Name (e.g. Class 12 — 3 Months)" className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <select value={accessScope} onChange={(e) => setAccessScope(e.target.value as SubscriptionScope)} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="class"><L>Class-Specific Scope</L></option>
            <option value="full"><L>Full-Platform Scope</L></option>
          </select>
          {accessScope === 'class' ? (
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {classes.filter((c) => !c.isFree).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          ) : (
            <div className="px-3 py-2 text-xs text-slate-500 flex items-center"><L>All Paid Classes Included</L></div>
          )}
          <input type="number" min={1} value={durationMonths} onChange={(e) => setDurationMonths(Number(e.target.value) || 1)} placeholder="Months" className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <input type="number" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value) || 0)} placeholder="Price (৳)" className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <input type="number" min={0} value={promoPrice} onChange={(e) => setPromoPrice(e.target.value)} placeholder="Optional Promo Price (৳)" className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Plan description…" className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
            {editing ? 'Update Plan' : 'Create Plan'}
          </button>
        </div>
      </form>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Plan Name</L></th>
              <th className="py-3 px-4 font-semibold"><L>Scope</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Duration</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Price</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {plans.map((p) => (
              <tr key={p.id}>
                <td className="py-3 px-4 font-semibold">{p.name}</td>
                <td className="py-3 px-4 font-mono uppercase">{p.accessScope}{p.classId ? ` (${p.classId})` : ''}</td>
                <td className="py-3 px-4 text-right font-mono">{p.durationMonths}m</td>
                <td className="py-3 px-4 text-right font-mono">
                  ৳{p.promotionalPrice ?? p.price}
                  {p.promotionalPrice ? <span className="line-through text-slate-400 ml-1">৳{p.price}</span> : null}
                </td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button type="button" onClick={() => startEdit(p)} className="text-slate-700 dark:text-slate-300 font-semibold hover:underline">
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveEntityDoc('subscription_plans', p.id, { active: !p.active }, false);
                      await refreshAdminData();
                    }}
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    {p.active ? 'Active' : 'Inactive'}
                  </button>
                  {role === 'root' && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm({
                          title: `Delete Plan "${p.name}"?`,
                          message: 'Existing student subscriptions remain intact, but this plan will no longer be offered.',
                          destructive: true,
                          confirmLabel: 'Delete Plan',
                          onConfirm: async () => {
                            await removeEntityDoc('subscription_plans', p.id);
                            await createAuditLog('plan_deleted', p.id, p.name);
                            await refreshAdminData();
                          },
                        })
                      }
                      className="text-rose-600 font-semibold hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminSubscriptionsSection() {
  const { adminSubscriptions, refreshAdminData, notify } = usePlatform();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const filtered = adminSubscriptions.filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    const q = search.toLowerCase();
    return (
      (s.userEmail || '').toLowerCase().includes(q) ||
      s.planName.toLowerCase().includes(q) ||
      (s.orderId || '').toLowerCase().includes(q)
    );
  });

  const extendSub = async (subId: string, currentExpiry: string, months: number, userEmail?: string) => {
    const baseDate = Date.parse(currentExpiry) > Date.now() ? currentExpiry : new Date().toISOString();
    const nextExpiry = calculateSubscriptionExpiry(baseDate, months);
    await saveEntityDoc('subscriptions', subId, { status: 'active', expiryDate: nextExpiry }, false);
    await createAuditLog('subscription_extended', subId, `Extended ${userEmail || subId} by +${months}m until ${nextExpiry}`);
    notify('success', `Extended subscription by +${months} month(s).`);
    await refreshAdminData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, plan, or order…"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <option value="all"><L>All Statuses</L></option>
          <option value="active"><L>Active</L></option>
          <option value="expired"><L>Expired</L></option>
          <option value="revoked"><L>Revoked</L></option>
          <option value="cancelled"><L>Cancelled</L></option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No Subscriptions Found" description="Activated student passes and voucher subscriptions appear here." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>Student</L></th>
                <th className="py-3 px-4 font-semibold"><L>Plan & Scope</L></th>
                <th className="py-3 px-4 font-semibold"><L>Expiry</L></th>
                <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((sub) => (
                <tr key={sub.id}>
                  <td className="py-3 px-4 font-mono">{sub.userEmail || sub.userId}</td>
                  <td className="py-3 px-4">{sub.planName} ({sub.accessScope})</td>
                  <td className="py-3 px-4 font-mono">{new Date(sub.expiryDate).toLocaleDateString()}</td>
                  <td className="py-3 px-4 font-mono uppercase">{sub.status}</td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void extendSub(sub.id, sub.expiryDate, 1, sub.userEmail)}
                      className="text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                    >
                      +1m
                    </button>
                    <button
                      type="button"
                      onClick={() => void extendSub(sub.id, sub.expiryDate, 3, sub.userEmail)}
                      className="text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                    >
                      +3m
                    </button>
                    {sub.status === 'active' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await saveEntityDoc('subscriptions', sub.id, { status: 'revoked' }, false);
                          await createAuditLog('subscription_revoked', sub.id, `Revoked subscription for ${sub.userEmail}`);
                          notify('info', 'Subscription revoked.');
                          await refreshAdminData();
                        }}
                        className="text-rose-600 font-semibold hover:underline"
                      >
                        Revoke
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await saveEntityDoc('subscriptions', sub.id, { status: 'active' }, false);
                          await createAuditLog('subscription_reactivated', sub.id, `Reactivated for ${sub.userEmail}`);
                          notify('success', 'Subscription reactivated.');
                          await refreshAdminData();
                        }}
                        className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                      >
                        Reactivate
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

function AdminVouchersSection() {
  const { adminVouchers, adminVoucherRedemptions, classes, role, refreshAdminData, notify, confirm } = usePlatform();
  const [code, setCode] = useState('');
  const [voucherType, setVoucherType] = useState<'access' | 'discount'>('discount');
  const [accessScope, setAccessScope] = useState<SubscriptionScope>('full');
  const [classId, setClassId] = useState('class-10');
  const [durationMonths, setDurationMonths] = useState(1);
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState(20);
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('');
  const [allowedEmail, setAllowedEmail] = useState('');
  const [maxRedemptions, setMaxRedemptions] = useState(50);
  const [batchCount, setBatchCount] = useState(1);
  const [dateFieldsMigrationStarted, setDateFieldsMigrationStarted] = useState(false);

  // Migrate existing voucher documents to numeric date bounds enforced by Firestore rules.
  useEffect(() => {
    if (!role || adminVouchers.length === 0 || dateFieldsMigrationStarted) return;
    setDateFieldsMigrationStarted(true);
    const legacy = adminVouchers.filter((voucher) => {
      const item = voucher as VoucherRecord & { startAtMs?: number; expiryAtMs?: number };
      return typeof item.startAtMs !== 'number' || typeof item.expiryAtMs !== 'number';
    });
    if (legacy.length === 0) return;
    void Promise.all(legacy.map((voucher) => {
      const startAtMs = Date.parse(voucher.startDate);
      const expiryAtMs = Date.parse(voucher.expiryDate);
      if (!Number.isFinite(startAtMs) || !Number.isFinite(expiryAtMs)) {
        throw new Error(`Voucher ${voucher.code} has an invalid date and needs manual correction.`);
      }
      return saveEntityDoc('vouchers', voucher.id, { startAtMs, expiryAtMs }, false);
    })).then(() => {
      notify('success', `Updated date-security fields for ${legacy.length} existing voucher(s).`);
    }).catch((error) => {
      notify('error', error instanceof Error ? error.message : 'Could not update existing voucher date fields.');
    });
  }, [role, adminVouchers, notify, dateFieldsMigrationStarted]);

  const createVouchers = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = Math.min(20, Math.max(1, batchCount));
    const base = (code.trim() || 'APEX').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const start = new Date().toISOString();
    const expiry = calculateSubscriptionExpiry(start, 12);

    for (let i = 0; i < count; i += 1) {
      const finalCode = count === 1 ? base : `${base}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const id = sanitizeId(`vch-${finalCode.toLowerCase()}`);
      await saveEntityDoc(
        'vouchers',
        id,
        {
          id,
          code: finalCode,
          voucherType,
          accessScope,
          ...(accessScope === 'class' ? { classId } : {}),
          ...(voucherType === 'access'
            ? { durationMonths }
            : {
                discountType,
                discountValue,
                ...(maxDiscountAmount.trim() ? { maxDiscountAmount: Number(maxDiscountAmount) } : {}),
                ...(minOrderAmount.trim() ? { minOrderAmount: Number(minOrderAmount) } : {}),
              }),
          ...(allowedEmail.trim() ? { allowedEmail: allowedEmail.trim().toLowerCase() } : {}),
          maxRedemptions,
          maxPerUser: 1,
          currentUsage: 0,
          startDate: start,
          expiryDate: expiry,
          startAtMs: Date.parse(start),
          expiryAtMs: Date.parse(expiry),
          active: true,
        },
        true
      );
    }
    await createAuditLog('voucher_created', base, `Created ${count} ${voucherType} voucher(s)`);
    setCode('');
    setAllowedEmail('');
    setMaxDiscountAmount('');
    setMinOrderAmount('');
    notify('success', `Generated ${count} ${voucherType} voucher(s).`);
    await refreshAdminData();
  };

  const exportCsv = () => {
    const rows = [
      ['Code', 'Type', 'Scope', 'Value/Duration', 'Usage', 'MaxUsage', 'Status'],
      ...adminVouchers.map((v) => [
        v.code,
        v.voucherType,
        v.accessScope,
        v.voucherType === 'access' ? `${v.durationMonths}m` : `${v.discountValue}${v.discountType === 'percentage' ? '%' : 'BDT'}`,
        String(v.currentUsage),
        String(v.maxRedemptions),
        v.active ? 'Active' : 'Inactive',
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apexmcq-vouchers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={createVouchers} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid sm:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium mb-1"><L>Code / Batch Prefix</L></label>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required placeholder="e.g. SSC2026" className="w-full px-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1"><L>Voucher Type</L></label>
          <select value={voucherType} onChange={(e) => setVoucherType(e.target.value as 'access' | 'discount')} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="discount"><L>Discount Voucher</L></option>
            <option value="access"><L>Access Voucher (Instant)</L></option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1"><L>Scope</L></label>
          <select value={accessScope} onChange={(e) => setAccessScope(e.target.value as SubscriptionScope)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="full"><L>Full Platform</L></option>
            <option value="class"><L>Specific Class</L></option>
          </select>
        </div>
        {accessScope === 'class' ? (
          <div>
            <label className="block text-xs font-medium mb-1"><L>Target Class</L></label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {classes.filter((c) => !c.isFree).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium mb-1"><L>Batch Count (1–20)</L></label>
            <input type="number" min={1} max={20} value={batchCount} onChange={(e) => setBatchCount(Number(e.target.value) || 1)} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
        )}
        {voucherType === 'access' ? (
          <div>
            <label className="block text-xs font-medium mb-1"><L>Duration (Months)</L></label>
            <input type="number" min={1} value={durationMonths} onChange={(e) => setDurationMonths(Number(e.target.value) || 1)} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-medium mb-1"><L>Discount Mode</L></label>
              <select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'percentage' | 'fixed')} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="percentage"><L>Percentage (%)</L></option>
                <option value="fixed"><L>Fixed Amount (৳)</L></option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1"><L>Discount Value</L></label>
              <input type="number" min={1} value={discountValue} onChange={(e) => setDiscountValue(Number(e.target.value) || 10)} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1"><L>Max Cap / Min Order (৳)</L></label>
              <div className="grid grid-cols-2 gap-1.5">
                <input type="number" min={0} value={maxDiscountAmount} onChange={(e) => setMaxDiscountAmount(e.target.value)} placeholder="Max" className="px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="number" min={0} value={minOrderAmount} onChange={(e) => setMinOrderAmount(e.target.value)} placeholder="Min" className="px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
            </div>
          </>
        )}
        <div>
          <label className="block text-xs font-medium mb-1"><L>Max Redemptions</L></label>
          <input type="number" min={1} value={maxRedemptions} onChange={(e) => setMaxRedemptions(Number(e.target.value) || 1)} className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1"><L>Restrict Email (Optional)</L></label>
          <input type="email" value={allowedEmail} onChange={(e) => setAllowedEmail(e.target.value)} placeholder="Any student" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
          Generate Voucher(s)
        </button>
      </form>

      <div className="flex justify-between items-center">
        <h3 className="text-sm font-bold font-display">Vouchers ({adminVouchers.length})</h3>
        <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">
          <Download className="w-3.5 h-3.5" />
          <span><L>Export CSV</L></span>
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Code</L></th>
              <th className="py-3 px-4 font-semibold"><L>Type & Scope</L></th>
              <th className="py-3 px-4 font-semibold"><L>Benefit</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Usage</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Actions</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {adminVouchers.map((v) => (
              <tr key={v.id}>
                <td className="py-3 px-4 font-mono font-bold">
                  {v.code}
                  {v.allowedEmail && <span className="block text-[11px] font-normal text-slate-500">{v.allowedEmail}</span>}
                </td>
                <td className="py-3 px-4 uppercase font-mono">{v.voucherType} ({v.accessScope})</td>
                <td className="py-3 px-4 font-mono">
                  {v.voucherType === 'access' ? `${v.durationMonths} Month(s)` : `${v.discountValue}${v.discountType === 'percentage' ? '%' : '৳'} Off`}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">{v.currentUsage}/{v.maxRedemptions}</td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={async () => {
                      await saveEntityDoc('vouchers', v.id, { active: !v.active }, false);
                      await refreshAdminData();
                    }}
                    className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                  >
                    {v.active ? 'Active' : 'Inactive'}
                  </button>
                  {role === 'root' && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm({
                          title: `Delete Voucher ${v.code}?`,
                          message: 'Students will no longer be able to redeem this voucher.',
                          destructive: true,
                          confirmLabel: 'Delete Voucher',
                          onConfirm: async () => {
                            await removeEntityDoc('vouchers', v.id);
                            await createAuditLog('voucher_deleted', v.code, 'Deleted voucher');
                            await refreshAdminData();
                          },
                        })
                      }
                      className="text-rose-600 font-semibold hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Redemption Audit Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-bold font-display">Redemption History ({adminVoucherRedemptions.length})</h3>
        {adminVoucherRedemptions.length === 0 ? (
          <p className="text-xs text-slate-500"><L>No vouchers have been redeemed yet.</L></p>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-semibold"><L>Voucher Code</L></th>
                  <th className="py-2.5 px-4 font-semibold"><L>Type</L></th>
                  <th className="py-2.5 px-4 font-semibold"><L>Student</L></th>
                  <th className="py-2.5 px-4 font-semibold text-right"><L>Redeemed At</L></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {adminVoucherRedemptions.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono font-bold">{r.voucherCode}</td>
                    <td className="py-2.5 px-4 font-mono uppercase">{r.voucherType}</td>
                    <td className="py-2.5 px-4 font-mono">{r.userEmail || r.userId}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{new Date(r.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminAnnouncementsSection() {
  const { announcements, classes, refreshAdminData, notify, confirm } = usePlatform();
  const [editing, setEditing] = useState<AnnouncementRecord | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetScope, setTargetScope] = useState<'global' | 'class' | 'subscription' | 'user'>('global');
  const [targetId, setTargetId] = useState('');
  const [displayType, setDisplayType] = useState<'banner' | 'modal' | 'notification'>('banner');
  const [important, setImportant] = useState(true);

  const resetForm = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setTargetScope('global');
    setTargetId('');
    setDisplayType('banner');
    setImportant(true);
  };

  const startEdit = (a: AnnouncementRecord) => {
    setEditing(a);
    setTitle(a.title);
    setDescription(a.description);
    setTargetScope(a.targetScope);
    setTargetId(a.targetId || '');
    setDisplayType(a.displayType);
    setImportant(a.important);
  };

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: title.trim(),
      description: description.trim(),
      targetScope,
      ...(targetScope === 'class' || targetScope === 'user' ? { targetId: targetId.trim() || undefined } : {}),
      displayType,
      important,
    };
    if (editing) {
      await saveEntityDoc('announcements', editing.id, payload, false);
      await createAuditLog('announcement_updated', editing.id, title.trim());
      notify('success', 'Announcement updated.');
    } else {
      const id = makeId('ann');
      await saveEntityDoc('announcements', id, { id, ...payload, active: true }, true);
      await createAuditLog('announcement_published', id, title.trim());
      notify('success', 'Announcement published.');
    }
    resetForm();
    await refreshAdminData();
  };

  return (
    <div className="space-y-6">
      <form onSubmit={publish} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display">{editing ? 'Edit Announcement' : 'Publish Announcement'}</h2>
          {editing && (
            <button type="button" onClick={resetForm} className="text-xs text-slate-500 hover:underline">
              Cancel Edit
            </button>
          )}
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Announcement Title" className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <select value={targetScope} onChange={(e) => setTargetScope(e.target.value as 'global' | 'class' | 'subscription' | 'user')} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="global"><L>Global (All Users)</L></option>
            <option value="class"><L>Class-Specific</L></option>
            <option value="subscription"><L>Subscribed Users</L></option>
            <option value="user"><L>Specific User UID/Email</L></option>
          </select>
          <select value={displayType} onChange={(e) => setDisplayType(e.target.value as 'banner' | 'modal' | 'notification')} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value="banner"><L>Dismissible Banner</L></option>
            <option value="notification"><L>In-App Notification</L></option>
            <option value="modal"><L>Modal Announcement</L></option>
          </select>
        </div>

        {targetScope === 'class' && (
          <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="w-full sm:w-64 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
            <option value=""><L>Select Target Class…</L></option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {targetScope === 'user' && (
          <input value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="Target User UID or Email" className="w-full sm:w-80 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        )}

        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} required placeholder="Announcement message…" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} />
            <span><L>Mark as High-Priority Announcement</L></span>
          </label>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
            <Plus className="w-3.5 h-3.5" />
            <span>{editing ? 'Update Announcement' : 'Publish Announcement'}</span>
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {announcements.map((a) => (
          <div key={a.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-4">
            <div className="text-xs">
              <p className="font-bold text-slate-900 dark:text-slate-100">{a.title}</p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">{a.description}</p>
              <p className="font-mono text-slate-400 mt-1">
                {a.targetScope}{a.targetId ? ` (${a.targetId})` : ''} · {a.displayType} · {a.active ? 'ACTIVE' : 'INACTIVE'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs shrink-0">
              <button type="button" onClick={() => startEdit(a)} className="font-semibold text-slate-700 dark:text-slate-300 hover:underline">
                Edit
              </button>
              <button
                type="button"
                onClick={async () => {
                  await saveEntityDoc('announcements', a.id, { active: !a.active }, false);
                  await refreshAdminData();
                }}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                {a.active ? 'Deactivate' : 'Activate'}
              </button>
              <button
                type="button"
                onClick={() =>
                  confirm({
                    title: 'Delete Announcement?',
                    message: `"${a.title}" will be permanently removed.`,
                    destructive: true,
                    confirmLabel: 'Delete',
                    onConfirm: async () => {
                      await removeEntityDoc('announcements', a.id);
                      await createAuditLog('announcement_deleted', a.id, a.title);
                      await refreshAdminData();
                    },
                  })
                }
                className="font-semibold text-rose-600 hover:underline"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminEmailsSection() {
  const { adminUsers, adminSubscriptions, adminEmailTemplates, adminEmailLogs, firebaseUser, refreshAdminData, notify } = usePlatform();
  const [group, setGroup] = useState<'single' | 'all' | 'active' | 'subscribed'>('single');
  const [singleEmail, setSingleEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [verifyingSmtp, setVerifyingSmtp] = useState(false);
  const [smtpStatus, setSmtpStatus] = useState<{ ok: boolean; message: string } | null>(null);

  // Template manager state
  const [tplEditing, setTplEditing] = useState<EmailTemplateRecord | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');

  const recipients = useMemo(() => {
    if (group === 'single') return singleEmail.trim() ? [singleEmail.trim()] : [];
    if (group === 'all') return adminUsers.map((u) => u.email);
    if (group === 'active') return adminUsers.filter((u) => u.status === 'active').map((u) => u.email);
    const subUids = new Set(adminSubscriptions.filter((s) => isSubscriptionActive(s)).map((s) => s.userId));
    return adminUsers.filter((u) => subUids.has(u.uid)).map((u) => u.email);
  }, [adminSubscriptions, adminUsers, group, singleEmail]);

  const testSmtpConnection = async () => {
    setVerifyingSmtp(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/emails/verify', {
        method: 'POST',
        headers,
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        message?: string;
        error?: string;
      };
      const ok = Boolean(res.ok && data.verified);
      const msg = data.message || data.error || (ok ? 'SMTP connection verified.' : 'SMTP verification failed.');
      setSmtpStatus({ ok, message: msg });
      notify(ok ? 'success' : 'error', msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP connection test failed.';
      setSmtpStatus({ ok: false, message: msg });
      notify('error', msg);
    } finally {
      setVerifyingSmtp(false);
    }
  };

  const sendDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || recipients.length === 0) {
      notify('error', 'No valid recipients selected.');
      return;
    }
    setSending(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/emails/send', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recipients, subject, body }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        status?: 'sent' | 'queued' | 'failed';
        message?: string;
        error?: string;
      };
      const finalStatus: 'sent' | 'queued' | 'failed' = !res.ok
        ? 'failed'
        : data.status || 'queued';
      const logId = makeId('mail');
      await saveEntityDoc(
        'email_logs',
        logId,
        {
          id: logId,
          recipientGroup: group,
          recipientEmail: recipients.slice(0, 3).join(', ') + (recipients.length > 3 ? ` (+${recipients.length - 3})` : ''),
          subject: subject.trim(),
          body: body.trim(),
          status: finalStatus,
          sentBy: firebaseUser.email || firebaseUser.uid,
        },
        true
      );
      await createAuditLog('email_dispatched', `${group} (${recipients.length})`, `${finalStatus.toUpperCase()}: ${subject.trim()}`);
      if (finalStatus === 'sent') {
        notify('success', data.message || 'Email delivered via SMTP.');
      } else if (finalStatus === 'failed') {
        notify('error', data.error || data.message || 'SMTP email delivery failed.');
      } else {
        notify('info', data.message || 'Email queued.');
      }
      await refreshAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Email dispatch failed.');
    } finally {
      setSending(false);
    }
  };

  const saveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplSubject.trim()) return;
    if (tplEditing) {
      await saveEntityDoc(
        'email_templates',
        tplEditing.id,
        { name: tplName.trim(), subject: tplSubject.trim(), body: tplBody.trim() },
        false
      );
      notify('success', `Template "${tplName.trim()}" updated.`);
    } else {
      const id = makeId('tpl');
      await saveEntityDoc(
        'email_templates',
        id,
        { id, name: tplName.trim(), subject: tplSubject.trim(), body: tplBody.trim() },
        true
      );
      notify('success', `Template "${tplName.trim()}" saved.`);
    }
    setTplEditing(null);
    setTplName('');
    setTplSubject('');
    setTplBody('');
    await refreshAdminData();
  };

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-12 gap-6">
        <form onSubmit={sendDispatch} className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold font-display"><L>Individual & Bulk Email Dispatch</L></h2>
            {adminEmailTemplates.length > 0 && (
              <select
                aria-label="Apply email template"
                onChange={(e) => {
                  const tpl = adminEmailTemplates.find((t) => t.id === e.target.value);
                  if (tpl) {
                    setSubject(tpl.subject);
                    setBody(tpl.body);
                  }
                }}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value=""><L>Load Template…</L></option>
                {adminEmailTemplates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <select value={group} onChange={(e) => setGroup(e.target.value as 'single' | 'all' | 'active' | 'subscribed')} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="single"><L>Individual User Email</L></option>
              <option value="all">All Registered Users ({adminUsers.length})</option>
              <option value="active"><L>Active Users Only</L></option>
              <option value="subscribed"><L>Active Subscribers Only</L></option>
            </select>
            {group === 'single' ? (
              <input type="email" required value={singleEmail} onChange={(e) => setSingleEmail(e.target.value)} placeholder="student@example.com" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            ) : (
              <div className="px-3 py-2 font-mono text-slate-500">Matched recipients: {recipients.length}</div>
            )}
          </div>

          <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Email Subject" className="w-full px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          <textarea rows={6} required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Email content…" className="w-full px-3.5 py-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          {smtpStatus && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                smtpStatus.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
              }`}
            >
              {smtpStatus.message}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <button type="submit" disabled={sending} className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50">
              {sending ? 'Sending via SMTP…' : `Send Email (${recipients.length})`}
            </button>
            <button
              type="button"
              disabled={verifyingSmtp}
              onClick={() => void testSmtpConnection()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{verifyingSmtp ? 'Testing SMTP…' : 'Test SMTP Connection'}</span>
            </button>
          </div>
        </form>

        {/* Reusable Email Templates CRUD */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold font-display">{tplEditing ? 'Edit Template' : 'Email Templates'}</h3>
            {tplEditing && (
              <button
                type="button"
                onClick={() => {
                  setTplEditing(null);
                  setTplName('');
                  setTplSubject('');
                  setTplBody('');
                }}
                className="text-xs text-slate-500 hover:underline"
              >
                Cancel
              </button>
            )}
          </div>
          <form onSubmit={saveTemplate} className="space-y-2.5 text-xs">
            <input required value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template Name (e.g. Payment Approved)" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input required value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} placeholder="Default Subject" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <textarea rows={3} required value={tplBody} onChange={(e) => setTplBody(e.target.value)} placeholder="Template body…" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <button type="submit" className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800">
              {tplEditing ? 'Update Template' : 'Save New Template'}
            </button>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs max-h-48 overflow-y-auto">
            {adminEmailTemplates.map((t) => (
              <div key={t.id} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{t.name}</p>
                  <p className="text-[11px] text-slate-500 truncate">{t.subject}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setTplEditing(t);
                      setTplName(t.name);
                      setTplSubject(t.subject);
                      setTplBody(t.body);
                    }}
                    className="text-indigo-600 hover:underline"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await removeEntityDoc('email_templates', t.id);
                      await refreshAdminData();
                    }}
                    className="text-rose-600 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold"><L>Recipients</L></th>
              <th className="py-3 px-4 font-semibold"><L>Subject</L></th>
              <th className="py-3 px-4 font-semibold"><L>Status</L></th>
              <th className="py-3 px-4 font-semibold text-right"><L>Date</L></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {adminEmailLogs.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-500">
                  No email dispatches recorded yet.
                </td>
              </tr>
            ) : (
              adminEmailLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-3 px-4 font-mono">{log.recipientEmail}</td>
                  <td className="py-3 px-4">{log.subject}</td>
                  <td className="py-3 px-4 font-mono uppercase">{log.status}</td>
                  <td className="py-3 px-4 text-right font-mono">{new Date(log.createdAt).toLocaleString()}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminAuditLogsSection() {
  const { adminAuditLogs } = usePlatform();
  const [search, setSearch] = useState('');

  const filtered = adminAuditLogs.filter((log) => {
    const q = search.toLowerCase();
    return (
      log.actorEmail.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.target.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q)
    );
  });

  const exportCsv = () => {
    const rows = [
      ['Timestamp', 'Actor', 'Action', 'Target', 'Details'],
      ...filtered.map((l) => [
        l.createdAt,
        l.actorEmail,
        l.action,
        l.target,
        `"${(l.details || '').replace(/"/g, '""')}"`,
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apexmcq-audit-logs.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter audit logs by actor, action, target, or details…"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
        >
          <Download className="w-3.5 h-3.5" />
          Export Audit CSV
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No Audit Entries Found" description="Immutable security and administrative activity logs appear here." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold"><L>Actor</L></th>
                <th className="py-3 px-4 font-semibold"><L>Action</L></th>
                <th className="py-3 px-4 font-semibold"><L>Target</L></th>
                <th className="py-3 px-4 font-semibold"><L>Details</L></th>
                <th className="py-3 px-4 font-semibold text-right"><L>Timestamp</L></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((log) => (
                <tr key={log.id}>
                  <td className="py-3 px-4 font-mono">{log.actorEmail}</td>
                  <td className="py-3 px-4 font-mono font-semibold text-indigo-700 dark:text-indigo-400">{log.action}</td>
                  <td className="py-3 px-4 font-mono">{log.target}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">{log.details}</td>
                  <td className="py-3 px-4 text-right font-mono whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
