import React, { Suspense, lazy } from 'react';
import { ShieldAlert, LogOut, Mail, ArrowLeft } from 'lucide-react';
import { ErrorBoundary } from './components/CommonUI';
import { LocalizedDomAttributes } from './components/LocalizedText';
import { OfflineBanner, PageSkeleton, SkipToContent } from './components/DesignSystem';
import { PlatformProvider, usePlatform } from './context/PlatformContext';
import { PublicHeader, PublicFooter } from './components/AppShells';
import {
  LoginPage,
  PolicyPage,
  ContactPage,
  MaintenancePage,
} from './pages/PublicPages';
import { PorikkhaLandingPage } from './pages/PorikkhaLanding';

// Route-level code splitting for fast initial LCP & mobile performance
const StudentDashboardPage = lazy(() =>
  import('./pages/StudentAcademicPages').then((m) => ({ default: m.StudentDashboardPage }))
);
const ClassesPage = lazy(() =>
  import('./pages/StudentAcademicPages').then((m) => ({ default: m.ClassesPage }))
);
const ClassDetailPage = lazy(() =>
  import('./pages/StudentAcademicPages').then((m) => ({ default: m.ClassDetailPage }))
);
const SubjectChaptersPage = lazy(() =>
  import('./pages/StudentAcademicPages').then((m) => ({ default: m.SubjectChaptersPage }))
);

const ExamSetupPage = lazy(() =>
  import('./pages/ExamEnginePages').then((m) => ({ default: m.ExamSetupPage }))
);
const ExamRunnerPage = lazy(() =>
  import('./pages/ExamEnginePages').then((m) => ({ default: m.ExamRunnerPage }))
);
const ExamResultsPage = lazy(() =>
  import('./pages/ExamEnginePages').then((m) => ({ default: m.ExamResultsPage }))
);

const HistoryPage = lazy(() =>
  import('./pages/StudentToolsPages').then((m) => ({ default: m.HistoryPage }))
);
const WrongQuestionsPage = lazy(() =>
  import('./pages/StudentToolsPages').then((m) => ({ default: m.WrongQuestionsPage }))
);
const FavouritesPage = lazy(() =>
  import('./pages/StudentToolsPages').then((m) => ({ default: m.FavouritesPage }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/StudentToolsPages').then((m) => ({ default: m.AnalyticsPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/StudentToolsPages').then((m) => ({ default: m.NotificationsPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/StudentToolsPages').then((m) => ({ default: m.ProfilePage }))
);

const PlansPage = lazy(() =>
  import('./pages/MonetizationPages').then((m) => ({ default: m.PlansPage }))
);
const OrderPaymentPage = lazy(() =>
  import('./pages/MonetizationPages').then((m) => ({ default: m.OrderPaymentPage }))
);
const RedeemVoucherPage = lazy(() =>
  import('./pages/MonetizationPages').then((m) => ({ default: m.RedeemVoucherPage }))
);
const SubscriptionsPage = lazy(() =>
  import('./pages/MonetizationPages').then((m) => ({ default: m.SubscriptionsPage }))
);

const AdminConsoleRouter = lazy(() =>
  import('./pages/AdminConsolePages').then((m) => ({ default: m.AdminConsoleRouter }))
);
const RootConsoleRouter = lazy(() =>
  import('./pages/RootConsolePages').then((m) => ({ default: m.RootConsoleRouter }))
);

const StudentSecurityPage = lazy(() =>
  import('./pages/SecurityPages').then((m) => ({ default: m.StudentSecurityPage }))
);
const LiveSupportPage = lazy(() =>
  import('./pages/LiveSupportPage').then((m) => ({ default: m.LiveSupportPage }))
);
const SessionCompromisedInterstitial = lazy(() =>
  import('./pages/SecurityPages').then((m) => ({ default: m.SessionCompromisedInterstitial }))
);

function BannedAccountScreen() {
  const { profile, settings, signOutUser } = usePlatform();
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicHeader />
      <main id="main-content" className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[var(--bg-surface)] border border-rose-200 dark:border-rose-900/60 rounded-2xl p-8">
          <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400 mb-4">
            <ShieldAlert className="w-7 h-7 shrink-0" />
            <h1 className="text-xl font-bold font-display">Account Suspended</h1>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-5">
            Access for <span className="font-mono text-slate-900 dark:text-slate-100">{profile?.email}</span> has
            been restricted by platform administration (status:{' '}
            <span className="font-semibold uppercase">{profile?.status}</span>). If you believe this is a mistake,
            please contact support with your registered email address.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
            {settings.supportEmail && (
              <a
                href={`mailto:${settings.supportEmail}`}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Mail className="w-4 h-4" />
                Contact Support
              </a>
            )}
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

function NotFoundPage({ path }: { path: string }) {
  const { navigate } = usePlatform();
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <PublicHeader />
      <main id="main-content" className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center">
          <p className="text-xs font-mono tracking-wider text-sky-700 dark:text-sky-400 mb-2">
            Error 404
          </p>
          <h1 className="text-3xl font-bold font-display mb-3">Page Not Found</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
            We could not find a route matching <span className="font-mono break-all">{path}</span>.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Return Home
          </button>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

function CompromisedGate() {
  const { compromisedAlert } = usePlatform();
  if (!compromisedAlert) return null;
  return (
    <Suspense fallback={null}>
      <SessionCompromisedInterstitial />
    </Suspense>
  );
}

function AppRouter() {
  const { path, settings, role, firebaseUser, profile, authLoading } = usePlatform();

  // Strip query string / trailing slash for clean route matching
  const rawPath = (path || '/').split('?')[0].split('#')[0];
  const cleanPath = rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath;

  // 1. Maintenance Mode Gate (Root users bypass automatically; /login allowed so Root can authenticate)
  if (
    settings.maintenanceMode &&
    role !== 'root' &&
    cleanPath !== '/maintenance' &&
    cleanPath !== '/login' &&
    !cleanPath.startsWith('/root')
  ) {
    return <MaintenancePage />;
  }

  // 2. Banned User Gate (Root users cannot be locked out)
  if (firebaseUser && profile?.status === 'banned' && role !== 'root' && cleanPath !== '/contact') {
    return <BannedAccountScreen />;
  }

  // 3. Explicit Maintenance preview route
  if (cleanPath === '/maintenance') {
    return <MaintenancePage />;
  }

  // Live Support is shared by students and explicitly permitted support staff.
  if (cleanPath === '/support' || cleanPath === '/support/inbox') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return <Suspense fallback={<PageSkeleton variant="student" />}><LiveSupportPage /></Suspense>;
  }

  // 4. Root Console (/root and /root/*)
  if (cleanPath === '/root' || cleanPath.startsWith('/root/')) {
    const subPath = cleanPath === '/root' ? '' : cleanPath.slice('/root/'.length);
    return (
      <Suspense fallback={<PageSkeleton variant="root" />}>
        <RootConsoleRouter subPath={subPath} />
      </Suspense>
    );
  }

  // 5. Admin Console (/admin and /admin/*)
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    const subPath = cleanPath === '/admin' ? '' : cleanPath.slice('/admin/'.length);
    return (
      <Suspense fallback={<PageSkeleton variant="admin" />}>
        <AdminConsoleRouter subPath={subPath} />
      </Suspense>
    );
  }

  // 6. Public routes (eagerly loaded for instant LCP)
  if (cleanPath === '/' || cleanPath === '') return <PorikkhaLandingPage />;
  if (cleanPath === '/login') return <LoginPage />;
  if (cleanPath === '/terms') return <PolicyPage kind="terms" />;
  if (cleanPath === '/privacy') return <PolicyPage kind="privacy" />;
  if (cleanPath === '/contact') return <ContactPage />;

  // 7. Monetization public/student routes
  if (cleanPath === '/plans') {
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <PlansPage />
      </Suspense>
    );
  }
  if (cleanPath === '/redeem-voucher') {
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <RedeemVoucherPage />
      </Suspense>
    );
  }

  // 8. Academic catalog & Exam engine (accessible to guests for Free Exam and preview; gated inside by accessScope)
  if (cleanPath === '/classes') {
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <ClassesPage />
      </Suspense>
    );
  }

  const classMatch = cleanPath.match(/^\/classes\/([^/]+)$/);
  if (classMatch) {
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <ClassDetailPage classId={decodeURIComponent(classMatch[1])} />
      </Suspense>
    );
  }

  const subjectMatch = cleanPath.match(/^\/subjects\/([^/]+)(?:\/chapters)?$/);
  if (subjectMatch) {
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <SubjectChaptersPage subjectId={decodeURIComponent(subjectMatch[1])} />
      </Suspense>
    );
  }

  if (cleanPath === '/exam/setup') {
    return (
      <Suspense fallback={<PageSkeleton variant="exam" />}>
        <ExamSetupPage />
      </Suspense>
    );
  }

  const examMatch = cleanPath.match(/^\/exam\/([^/]+)$/);
  if (examMatch) {
    return (
      <Suspense fallback={<PageSkeleton variant="exam" />}>
        <ExamRunnerPage examId={decodeURIComponent(examMatch[1])} />
      </Suspense>
    );
  }

  const resultsMatch = cleanPath.match(/^\/results\/([^/]+)$/);
  if (resultsMatch) {
    return (
      <Suspense fallback={<PageSkeleton variant="exam" />}>
        <ExamResultsPage attemptId={decodeURIComponent(resultsMatch[1])} />
      </Suspense>
    );
  }

  // 9. Authenticated Student & Order routes
  const orderMatch = cleanPath.match(/^\/order\/([^/]+)$/);
  if (orderMatch) {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <OrderPaymentPage orderNo={decodeURIComponent(orderMatch[1])} />
      </Suspense>
    );
  }

  if (cleanPath === '/dashboard') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <StudentDashboardPage />
      </Suspense>
    );
  }
  if (cleanPath === '/history') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <HistoryPage />
      </Suspense>
    );
  }
  if (cleanPath === '/wrong-questions') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <WrongQuestionsPage />
      </Suspense>
    );
  }
  if (cleanPath === '/favourites') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <FavouritesPage />
      </Suspense>
    );
  }
  if (cleanPath === '/analytics') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <AnalyticsPage />
      </Suspense>
    );
  }
  if (cleanPath === '/notifications') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <NotificationsPage />
      </Suspense>
    );
  }
  if (cleanPath === '/subscriptions') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <SubscriptionsPage />
      </Suspense>
    );
  }
  if (cleanPath === '/profile') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <ProfilePage />
      </Suspense>
    );
  }
  if (cleanPath === '/security') {
    if (!authLoading && !firebaseUser) return <LoginPage />;
    return (
      <Suspense fallback={<PageSkeleton variant="student" />}>
        <StudentSecurityPage />
      </Suspense>
    );
  }

  return <NotFoundPage path={cleanPath} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <PlatformProvider>
        <LocalizedDomAttributes />
        <SkipToContent />
        <AppRouter />
        <CompromisedGate />
        <OfflineBanner />
      </PlatformProvider>
    </ErrorBoundary>
  );
}
