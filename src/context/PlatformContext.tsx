import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, reauthenticateWithPopup, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured, testConnection } from '../lib/firebase';
import {
  clearActiveSession,
  getActiveSessionId,
  setCompromisedSessionListener,
  type CompromisedSessionAlert,
} from '../lib/deviceSecurity';
import { establishBoundDeviceSession, revokeMySession } from '../services/securityApi';
import {
  ensureUserBootstrapped,
  loadAdminOperationalData,
  loadPlatformPublicCatalog,
  loadStudentPersonalData,
  makeId,
  saveEntityDoc,
} from '../services/firestoreService';
import {
  SEED_ANNOUNCEMENTS,
  SEED_CHAPTERS,
  SEED_CLASSES,
  SEED_PAYMENT_ACCOUNTS,
  SEED_PLANS,
  SEED_POLICY,
  SEED_QUESTIONS,
  SEED_SETTINGS,
  SEED_SUBJECTS,
} from '../data/seedData';
import { hasPermission } from '../utils/platformLogic';
import type {
  AcademicClass,
  AccountRole,
  AdminPermissionDoc,
  AnnouncementRecord,
  AuditLogRecord,
  BackupRecord,
  Chapter,
  EmailLogRecord,
  EmailTemplateRecord,
  ExamAttempt,
  ExamConfig,
  FavouriteQuestion,
  NotificationRecord,
  OrderRecord,
  PaymentAccount,
  PaymentRecord,
  PermissionKey,
  PolicyAcceptanceRecord,
  PolicyVersionRecord,
  Question,
  QuestionImportRecord,
  QuestionReport,
  Subject,
  SubscriptionPlan,
  SubscriptionRecord,
  SystemSettingRecord,
  UserProfile,
  UserQuestionHistory,
  UserRoleDoc,
  VoucherRecord,
  VoucherRedemption,
} from '../types/platform';
import { ConfirmModal, ToastContainer, type ConfirmDialogState, type ToastItem } from '../components/CommonUI';
import type { ExamGradingResult } from '../utils/platformLogic';

export interface ActiveExamState {
  sessionId: string;
  config: ExamConfig;
  sourceQuestions: Question[];
  preparedQuestions: Array<{
    id: string;
    classId: string;
    subjectId: string;
    chapterId: string;
    questionText: string;
    imageUrl?: string;
    options: string[];
    originalOptionIndices: number[];
    difficulty: Question['difficulty'];
    marks: number;
    negativeMarks: number;
    source?: string;
    tags?: string[];
    correctIndex?: number;
    explanation?: string;
  }>;
  startedAtMs: number;
  title: string;
}

export interface CompletedAttemptReview {
  attempt: ExamAttempt;
  grading: ExamGradingResult;
  config: ExamConfig;
}

interface PlatformContextValue {
  // Navigation
  path: string;
  navigate: (to: string) => void;
  // Theme
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  // Auth & Role
  firebaseReady: boolean;
  firebaseStatus: { configured: boolean; connected: boolean; error?: string };
  authLoading: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  roleDoc: UserRoleDoc | null;
  role: AccountRole;
  permissions: PermissionKey[];
  can: (perm: PermissionKey) => boolean;
  signInWithGoogle: () => Promise<void>;
  reauthenticateWithGoogle: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
  activeSecuritySessionId: string | null;
  compromisedAlert: CompromisedSessionAlert | null;
  clearCompromisedAlert: () => void;
  // Public Catalog
  catalogLoading: boolean;
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  plans: SubscriptionPlan[];
  paymentAccounts: PaymentAccount[];
  announcements: AnnouncementRecord[];
  settings: SystemSettingRecord;
  policy: PolicyVersionRecord;
  questions: Question[];
  // Student State
  subscriptions: SubscriptionRecord[];
  orders: OrderRecord[];
  payments: PaymentRecord[];
  attempts: ExamAttempt[];
  favourites: FavouriteQuestion[];
  questionHistory: UserQuestionHistory[];
  notifications: NotificationRecord[];
  policyAcceptance: PolicyAcceptanceRecord | null;
  acceptCurrentPolicy: () => Promise<void>;
  // Exam runtime
  pendingExamConfig: ExamConfig | null;
  setPendingExamConfig: (cfg: ExamConfig | null) => void;
  activeExam: ActiveExamState | null;
  setActiveExam: (state: ActiveExamState | null) => void;
  completedReviews: Record<string, CompletedAttemptReview>;
  saveCompletedReview: (review: CompletedAttemptReview) => void;
  // Admin / Root operational datasets
  adminLoading: boolean;
  adminUsers: UserProfile[];
  adminUserRoles: UserRoleDoc[];
  adminPermissions: AdminPermissionDoc[];
  adminImports: QuestionImportRecord[];
  adminReports: QuestionReport[];
  adminSubscriptions: SubscriptionRecord[];
  adminOrders: OrderRecord[];
  adminPayments: PaymentRecord[];
  adminVouchers: VoucherRecord[];
  adminVoucherRedemptions: VoucherRedemption[];
  adminEmailLogs: EmailLogRecord[];
  adminEmailTemplates: EmailTemplateRecord[];
  adminAuditLogs: AuditLogRecord[];
  adminBackups: BackupRecord[];
  // Refresh helpers
  refreshAllData: () => Promise<void>;
  refreshAdminData: () => Promise<void>;
  // Feedback
  notify: (type: ToastItem['type'], message: string) => void;
  confirm: (dialog: ConfirmDialogState) => void;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

export function PlatformProvider({ children }: { children: React.ReactNode }) {
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('apexmcq_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {
      // ignore storage errors
    }
    return 'light';
  });

  const [firebaseStatus, setFirebaseStatus] = useState<{ configured: boolean; connected: boolean; error?: string }>({
    configured: isFirebaseConfigured,
    connected: isFirebaseConfigured,
  });

  const [authLoading, setAuthLoading] = useState(true);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roleDoc, setRoleDoc] = useState<UserRoleDoc | null>(null);
  const [permissions, setPermissions] = useState<PermissionKey[]>([]);
  const [activeSecuritySessionId, setActiveSecuritySessionId] = useState<string | null>(null);
  const [compromisedAlert, setCompromisedAlert] = useState<CompromisedSessionAlert | null>(null);

  // Public & Academic catalog
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [classes, setClasses] = useState<AcademicClass[]>(SEED_CLASSES);
  const [subjects, setSubjects] = useState<Subject[]>(SEED_SUBJECTS);
  const [chapters, setChapters] = useState<Chapter[]>(SEED_CHAPTERS);
  const [plans, setPlans] = useState<SubscriptionPlan[]>(SEED_PLANS);
  const [paymentAccounts, setPaymentAccounts] = useState<PaymentAccount[]>(SEED_PAYMENT_ACCOUNTS);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>(SEED_ANNOUNCEMENTS);
  const [settings, setSettings] = useState<SystemSettingRecord>(SEED_SETTINGS);
  const [policy, setPolicy] = useState<PolicyVersionRecord>(SEED_POLICY);
  const [questions, setQuestions] = useState<Question[]>(SEED_QUESTIONS);

  // Student personal data
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [favourites, setFavourites] = useState<FavouriteQuestion[]>([]);
  const [questionHistory, setQuestionHistory] = useState<UserQuestionHistory[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [policyAcceptance, setPolicyAcceptance] = useState<PolicyAcceptanceRecord | null>(null);

  // Exam state
  const [pendingExamConfig, setPendingExamConfig] = useState<ExamConfig | null>(null);
  const [activeExam, setActiveExam] = useState<ActiveExamState | null>(null);
  const [completedReviews, setCompletedReviews] = useState<Record<string, CompletedAttemptReview>>({});

  // Admin datasets
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminUserRoles, setAdminUserRoles] = useState<UserRoleDoc[]>([]);
  const [adminPermissions, setAdminPermissions] = useState<AdminPermissionDoc[]>([]);
  const [adminImports, setAdminImports] = useState<QuestionImportRecord[]>([]);
  const [adminReports, setAdminReports] = useState<QuestionReport[]>([]);
  const [adminSubscriptions, setAdminSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [adminOrders, setAdminOrders] = useState<OrderRecord[]>([]);
  const [adminPayments, setAdminPayments] = useState<PaymentRecord[]>([]);
  const [adminVouchers, setAdminVouchers] = useState<VoucherRecord[]>([]);
  const [adminVoucherRedemptions, setAdminVoucherRedemptions] = useState<VoucherRedemption[]>([]);
  const [adminEmailLogs, setAdminEmailLogs] = useState<EmailLogRecord[]>([]);
  const [adminEmailTemplates, setAdminEmailTemplates] = useState<EmailTemplateRecord[]>([]);
  const [adminAuditLogs, setAdminAuditLogs] = useState<AuditLogRecord[]>([]);
  const [adminBackups, setAdminBackups] = useState<BackupRecord[]>([]);

  // Feedback
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const notify = useCallback((type: ToastItem['type'], message: string) => {
    const id = makeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const confirm = useCallback((dialog: ConfirmDialogState) => {
    setConfirmDialog(dialog);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return;
    window.history.pushState({}, '', to);
    setPath(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('apexmcq_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshPublicCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const data = await loadPlatformPublicCatalog();
      setClasses(data.classes);
      setSubjects(data.subjects);
      setChapters(data.chapters);
      setPlans(data.plans);
      setPaymentAccounts(data.paymentAccounts);
      setAnnouncements(data.announcements);
      setSettings(data.settings);
      setPolicy(data.policy);
      setQuestions((prev) => (prev.length > data.freeQuestions.length && firebaseUser ? prev : data.freeQuestions));
    } finally {
      setCatalogLoading(false);
    }
  }, [firebaseUser]);

  const refreshAdminData = useCallback(async (overrideRole?: AccountRole) => {
    const effectiveRole = overrideRole ?? roleDoc?.role ?? 'student';
    if (effectiveRole !== 'root' && effectiveRole !== 'admin') return;
    setAdminLoading(true);
    try {
      const op = await loadAdminOperationalData(effectiveRole === 'root');
      setAdminUsers(op.users);
      setAdminUserRoles(op.userRoles);
      setAdminPermissions(op.adminPermissions);
      if (op.classes.length > 0) setClasses(op.classes);
      if (op.subjects.length > 0) setSubjects(op.subjects);
      if (op.chapters.length > 0) setChapters(op.chapters);
      if (op.questions.length > 0) setQuestions(op.questions);
      if (op.plans.length > 0) setPlans(op.plans);
      if (op.paymentAccounts.length > 0) setPaymentAccounts(op.paymentAccounts);
      if (op.announcements.length > 0) setAnnouncements(op.announcements);
      setAdminImports(op.imports);
      setAdminReports(op.reports);
      setAdminSubscriptions(op.subscriptions);
      setAdminOrders(op.orders);
      setAdminPayments(op.payments);
      setAdminVouchers(op.vouchers);
      setAdminVoucherRedemptions(op.voucherRedemptions);
      setAdminEmailLogs(op.emailLogs);
      setAdminEmailTemplates(op.emailTemplates);
      setAdminAuditLogs(op.auditLogs);
      setAdminBackups(op.backups);
    } catch (err) {
      console.error('Admin dataset refresh error:', err);
    } finally {
      setAdminLoading(false);
    }
  }, [roleDoc?.role]);

  const refreshAllData = useCallback(async () => {
    await refreshPublicCatalog();
    if (firebaseUser) {
      const personal = await loadStudentPersonalData(firebaseUser.uid, {
        role: roleDoc?.role ?? 'student',
      });
      setSubscriptions(personal.subscriptions);
      setOrders(personal.orders);
      setPayments(personal.payments);
      setAttempts(personal.attempts);
      setFavourites(personal.favourites);
      setQuestionHistory(personal.questionHistory);
      setNotifications(personal.notifications);
      setPolicyAcceptance(personal.policyAcceptance);
      setQuestions(personal.allActiveQuestions);
      if (roleDoc?.role === 'root' || roleDoc?.role === 'admin') {
        await refreshAdminData(roleDoc.role);
      }
    }
  }, [firebaseUser, refreshAdminData, refreshPublicCatalog, roleDoc?.role]);

  useEffect(() => {
    void testConnection().then((res) => {
      setFirebaseStatus({
        configured: isFirebaseConfigured,
        connected: res.connected,
        error: res.error,
      });
    });
    void refreshPublicCatalog();
  }, [refreshPublicCatalog]);

  useEffect(() => {
    setCompromisedSessionListener((alertPayload) => {
      setActiveSecuritySessionId(null);
      setCompromisedAlert(alertPayload);
    });
    return () => setCompromisedSessionListener(null);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        clearActiveSession();
        setActiveSecuritySessionId(null);
        setProfile(null);
        setRoleDoc(null);
        setPermissions([]);
        setSubscriptions([]);
        setOrders([]);
        setPayments([]);
        setAttempts([]);
        setFavourites([]);
        setQuestionHistory([]);
        setNotifications([]);
        setPolicyAcceptance(null);
        setAuthLoading(false);
        return;
      }

      try {
        // Establish cryptographic WebCrypto device-bound session on sign-in
        try {
          const established = await establishBoundDeviceSession(false);
          if (established?.sessionId) {
            setActiveSecuritySessionId(established.sessionId);
            if (established.requiresStepUp) {
              notify('info', 'New device login recorded. Review active sessions in Security & Sessions.');
            }
          }
        } catch (secErr) {
          console.warn('Device-bound session setup warning:', secErr);
        }

        const boot = await ensureUserBootstrapped({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
        });
        setProfile(boot.profile);
        setRoleDoc(boot.roleDoc);
        setPermissions(boot.permissions);

        const personal = await loadStudentPersonalData(user.uid, { role: boot.roleDoc.role });
        setSubscriptions(personal.subscriptions);
        setOrders(personal.orders);
        setPayments(personal.payments);
        setAttempts(personal.attempts);
        setFavourites(personal.favourites);
        setQuestionHistory(personal.questionHistory);
        setNotifications(personal.notifications);
        setPolicyAcceptance(personal.policyAcceptance);
        setQuestions(personal.allActiveQuestions);

        await refreshPublicCatalog();
        if (boot.roleDoc.role === 'root' || boot.roleDoc.role === 'admin') {
          await refreshAdminData(boot.roleDoc.role);
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to initialize account profile.';
        notify('error', msg);
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [notify, refreshAdminData, refreshPublicCatalog]);

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured) {
      notify('error', 'Firebase is not configured. Please review the Firebase Setup Guide.');
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
      notify('success', 'Signed in with Google successfully.');
      if (window.location.pathname === '/login' || window.location.pathname === '/') {
        navigate('/dashboard');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Google Sign-In failed.';
      notify('error', msg);
    }
  }, [navigate, notify]);

  const reauthenticateWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!isFirebaseConfigured) return false;
    try {
      if (auth.currentUser) {
        await reauthenticateWithPopup(auth.currentUser, googleProvider);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
      const established = await establishBoundDeviceSession(true);
      if (established?.sessionId) {
        setActiveSecuritySessionId(established.sessionId);
      }
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Re-authentication failed.';
      notify('error', msg);
      return false;
    }
  }, [notify]);

  const signOutUser = useCallback(async () => {
    const currentSid = getActiveSessionId();
    if (currentSid && auth.currentUser) {
      try {
        await revokeMySession(currentSid);
      } catch {
        // Proceed with local sign-out regardless
      }
    }
    clearActiveSession();
    setActiveSecuritySessionId(null);
    setCompromisedAlert(null);
    await signOut(auth);
    notify('info', 'You have been signed out.');
    navigate('/');
  }, [navigate, notify]);

  const clearCompromisedAlert = useCallback(() => {
    setCompromisedAlert(null);
  }, []);

  const acceptCurrentPolicy = useCallback(async () => {
    if (!firebaseUser) return;
    await saveEntityDoc(
      'policy_acceptances',
      firebaseUser.uid,
      {
        id: firebaseUser.uid,
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        policyVersion: policy.version,
      },
      !policyAcceptance
    );
    setPolicyAcceptance({
      id: firebaseUser.uid,
      userId: firebaseUser.uid,
      userEmail: firebaseUser.email || '',
      policyVersion: policy.version,
      createdAt: policyAcceptance?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    notify('success', `Accepted Terms & Privacy Policy v${policy.version}.`);
  }, [firebaseUser, notify, policy.version, policyAcceptance]);

  const saveCompletedReview = useCallback((review: CompletedAttemptReview) => {
    setCompletedReviews((prev) => ({ ...prev, [review.attempt.id]: review }));
    setAttempts((prev) => [review.attempt, ...prev.filter((a) => a.id !== review.attempt.id)]);
  }, []);

  const role: AccountRole = roleDoc?.role ?? 'student';
  const suspended = Boolean(roleDoc?.suspended);

  const can = useCallback(
    (perm: PermissionKey) => hasPermission(role, suspended, permissions, perm),
    [permissions, role, suspended]
  );

  const value = useMemo<PlatformContextValue>(
    () => ({
      path,
      navigate,
      theme,
      toggleTheme,
      firebaseReady: !authLoading,
      firebaseStatus,
      authLoading,
      firebaseUser,
      profile,
      roleDoc,
      role,
      permissions,
      can,
      signInWithGoogle,
      reauthenticateWithGoogle,
      signOutUser,
      activeSecuritySessionId,
      compromisedAlert,
      clearCompromisedAlert,
      catalogLoading,
      classes,
      subjects,
      chapters,
      plans,
      paymentAccounts,
      announcements,
      settings,
      policy,
      questions,
      subscriptions,
      orders,
      payments,
      attempts,
      favourites,
      questionHistory,
      notifications,
      policyAcceptance,
      acceptCurrentPolicy,
      pendingExamConfig,
      setPendingExamConfig,
      activeExam,
      setActiveExam,
      completedReviews,
      saveCompletedReview,
      adminLoading,
      adminUsers,
      adminUserRoles,
      adminPermissions,
      adminImports,
      adminReports,
      adminSubscriptions,
      adminOrders,
      adminPayments,
      adminVouchers,
      adminVoucherRedemptions,
      adminEmailLogs,
      adminEmailTemplates,
      adminAuditLogs,
      adminBackups,
      refreshAllData,
      refreshAdminData,
      notify,
      confirm,
    }),
    [
      acceptCurrentPolicy,
      activeExam,
      adminAuditLogs,
      adminBackups,
      adminEmailLogs,
      adminEmailTemplates,
      adminImports,
      adminLoading,
      adminOrders,
      adminPayments,
      adminPermissions,
      adminReports,
      adminSubscriptions,
      adminUserRoles,
      adminUsers,
      adminVoucherRedemptions,
      adminVouchers,
      announcements,
      attempts,
      authLoading,
      can,
      catalogLoading,
      chapters,
      classes,
      completedReviews,
      confirm,
      favourites,
      firebaseStatus,
      firebaseUser,
      navigate,
      notifications,
      notify,
      orders,
      path,
      paymentAccounts,
      payments,
      pendingExamConfig,
      permissions,
      plans,
      policy,
      policyAcceptance,
      profile,
      questionHistory,
      questions,
      refreshAdminData,
      refreshAllData,
      role,
      roleDoc,
      saveCompletedReview,
      settings,
      activeSecuritySessionId,
      clearCompromisedAlert,
      compromisedAlert,
      reauthenticateWithGoogle,
      signInWithGoogle,
      signOutUser,
      subjects,
      subscriptions,
      theme,
      toggleTheme,
    ]
  );

  const needsPolicyGate =
    Boolean(firebaseUser) &&
    !authLoading &&
    role === 'student' &&
    (!policyAcceptance || (policy.requireReacceptance && policyAcceptance.policyVersion !== policy.version));

  return (
    <PlatformContext.Provider value={value}>
      {children}

      {needsPolicyGate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="policy-gate-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-xl w-full p-6 shadow-2xl">
            <h2 id="policy-gate-title" className="text-xl font-bold font-display text-slate-900 dark:text-slate-100 mb-2">
              Accept Terms & Privacy Policy (v{policy.version})
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
              Before continuing on {settings.platformName}, please review and accept our current Terms & Conditions and Privacy Policy.
            </p>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs text-slate-700 dark:text-slate-300 space-y-4 mb-5 whitespace-pre-line">
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">Terms & Conditions</p>
                {policy.termsContent}
              </div>
              <hr className="border-slate-200 dark:border-slate-800" />
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">Privacy Policy</p>
                {policy.privacyContent}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={signOutUser}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Sign Out
              </button>
              <button
                type="button"
                onClick={acceptCurrentPolicy}
                className="px-5 py-2 text-sm font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 text-white transition-colors"
              >
                I Accept Terms & Privacy Policy
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </PlatformContext.Provider>
  );
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used within PlatformProvider');
  return ctx;
}
