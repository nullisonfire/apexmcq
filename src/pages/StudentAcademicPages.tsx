import { LocalizedText as L } from '../components/LocalizedText';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Lock,
  Play,
  RotateCcw,
  Target,
  Unlock,
} from 'lucide-react';
import { PublicFooter, PublicHeader, StudentShell } from '../components/AppShells';
import { EmptyState, PerformanceLineChart } from '../components/CommonUI';
import {
  Button,
  ProgressBar,
  ProgressRing,
  SegmentedControl,
  StatusIndicator,
} from '../components/DesignSystem';
import { usePlatform } from '../context/PlatformContext';
import { hasClassAccess, isSubscriptionActive } from '../utils/platformLogic';
import type { ClassCategory } from '../types/platform';

export function StudentDashboardPage() {
  const {
    profile,
    firebaseUser,
    role,
    classes,
    subjects,
    chapters,
    subscriptions,
    attempts,
    favourites,
    questionHistory,
    announcements,
    navigate,
  } = usePlatform();

  const activeSubs = useMemo(() => subscriptions.filter((s) => isSubscriptionActive(s)), [subscriptions]);
  const unmasteredWrongCount = useMemo(
    () => questionHistory.filter((h) => h.wrongAttempts > 0 && !h.mastered).length,
    [questionHistory]
  );

  const totalAttemptedQuestions =
    attempts.reduce((acc, a) => acc + a.totalQuestions, 0) || profile?.totalQuestionsAttempted || 0;
  const totalCorrect =
    attempts.reduce((acc, a) => acc + a.correctCount, 0) || profile?.totalCorrectAnswers || 0;
  const totalIncorrect =
    attempts.reduce((acc, a) => acc + a.incorrectCount, 0) || profile?.totalIncorrectAnswers || 0;
  const overallAccuracy =
    totalAttemptedQuestions > 0 ? Math.round((totalCorrect / totalAttemptedQuestions) * 100) : 0;
  const averageScore =
    attempts.length > 0
      ? Math.round(attempts.reduce((a, b) => a + b.accuracyPercentage, 0) / attempts.length)
      : 0;

  const accessibleClasses = classes.filter((c) => hasClassAccess(c, subscriptions, role).granted);
  const recentChartPoints = [...attempts]
    .slice(0, 8)
    .reverse()
    .map((a, idx) => ({ label: `E${idx + 1}`, value: a.accuracyPercentage }));

  const nearestExpiry =
    activeSubs.length > 0
      ? [...activeSubs].sort((a, b) => Date.parse(a.expiryDate) - Date.parse(b.expiryDate))[0]
      : null;

  const activeAnnouncements = announcements.filter((a) => a.active).slice(0, 1);

  // Weak subject spotlight calculated from student's actual question history
  const weakSubjects = useMemo(() => {
    const map = new Map<string, { correct: number; total: number }>();
    for (const h of questionHistory) {
      const cur = map.get(h.subjectId) || { correct: 0, total: 0 };
      cur.correct += h.correctAttempts;
      cur.total += h.correctAttempts + h.wrongAttempts;
      map.set(h.subjectId, cur);
    }
    return [...map.entries()]
      .filter(([, v]) => v.total >= 2)
      .map(([subjectId, v]) => ({
        subjectId,
        name: subjects.find((s) => s.id === subjectId)?.name || subjectId,
        accuracy: Math.round((v.correct / v.total) * 100),
        total: v.total,
      }))
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 3);
  }, [questionHistory, subjects]);

  // Recently studied chapters from history
  const recentChapters = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; name: string; subjectId: string }> = [];
    for (const h of questionHistory) {
      if (seen.has(h.chapterId)) continue;
      seen.add(h.chapterId);
      const ch = chapters.find((c) => c.id === h.chapterId);
      if (ch) list.push({ id: ch.id, name: ch.name, subjectId: ch.subjectId });
      if (list.length >= 3) break;
    }
    return list;
  }, [chapters, questionHistory]);

  // Contextual next-best study action
  const focusAction = useMemo(() => {
    if (unmasteredWrongCount > 0) {
      return {
        eyebrow: 'Recommended Next Step',
        title: `Clear ${unmasteredWrongCount} unmastered mistake${unmasteredWrongCount === 1 ? '' : 's'}`,
        description:
          'Targeted mistake drills are the fastest way to raise exam accuracy before your next timed mock.',
        cta: 'Drill Wrong Questions',
        to: '/wrong-questions',
      };
    }
    if (attempts.length === 0) {
      return {
        eyebrow: 'Start Your Study Baseline',
        title: 'Take a 10-question Free Exam diagnostic',
        description:
          'Record your baseline accuracy across STEM, Bangla, and English with instant solution explanations.',
        cta: 'Start Free Exam',
        to: '/classes/free-exam',
      };
    }
    return {
      eyebrow: 'Keep Your Momentum',
      title: 'Launch a custom chapter examination',
      description:
        'Combine multiple chapters, toggle negative marking, and test yourself in shielded Exam Mode.',
      cta: 'Configure New Exam',
      to: '/exam/setup',
    };
  }, [attempts.length, unmasteredWrongCount]);

  return (
    <StudentShell
      title={`Welcome back, ${profile?.displayName || firebaseUser?.displayName || 'Scholar'}`}
      breadcrumb="Student Workspace / Overview"
      actions={
        <Button size="sm" onClick={() => navigate('/exam/setup')}>
          <Play className="w-3.5 h-3.5" />
          <span className="hidden sm:inline"><L>New Exam</L></span>
        </Button>
      }
    >
      <div className="space-y-6">
        {activeAnnouncements.map((ann) => (
          <div
            key={ann.id}
            className="bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/80 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-sky-950 dark:text-sky-100">{ann.title}</p>
              <p className="text-xs text-sky-800 dark:text-sky-300 mt-0.5 leading-relaxed">{ann.description}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/classes/free-exam')}
              className="text-xs font-semibold text-sky-800 dark:text-sky-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer w-fit"
            >
              Open Free Exam →
            </button>
          </div>
        ))}

        {/* Focus Strip + Mastery Ring + Unified KPI Band */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl overflow-hidden">
          <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-5 min-w-0">
              <ProgressRing
                value={overallAccuracy}
                size={84}
                strokeWidth={7}
                label="Accuracy"
                tone={overallAccuracy >= 75 ? 'emerald' : overallAccuracy >= 50 ? 'sky' : 'amber'}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                  {focusAction.eyebrow}
                </p>
                <h2 className="text-lg sm:text-xl font-bold font-display text-slate-900 dark:text-slate-100 mt-0.5">
                  {focusAction.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-xl leading-relaxed">
                  {focusAction.description}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
              <Button onClick={() => navigate(focusAction.to)}>
                <span>{focusAction.cta}</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Unified 4-metric KPI strip with crisp hairline dividers */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-[var(--border-hairline)] bg-slate-50/60 dark:bg-slate-950/40 divide-y sm:divide-y-0 divide-x-0 sm:divide-x divide-[var(--border-hairline)]">
            <div className="p-4 sm:px-6">
              <p className="text-xs text-slate-500 dark:text-slate-400"><L>Exams Completed</L></p>
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {attempts.length}
              </p>
            </div>
            <div className="p-4 sm:px-6 border-l border-[var(--border-hairline)] sm:border-l">
              <p className="text-xs text-slate-500 dark:text-slate-400"><L>Questions Answered</L></p>
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {totalAttemptedQuestions}
              </p>
            </div>
            <div className="p-4 sm:px-6">
              <p className="text-xs text-slate-500 dark:text-slate-400"><L>Correct / Wrong</L></p>
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                <span className="text-emerald-700 dark:text-emerald-400">{totalCorrect}</span>
                <span className="text-slate-400 mx-1">/</span>
                <span className="text-rose-600 dark:text-rose-400">{totalIncorrect}</span>
              </p>
            </div>
            <div className="p-4 sm:px-6 border-l border-[var(--border-hairline)] sm:border-l">
              <p className="text-xs text-slate-500 dark:text-slate-400"><L>Study Streak</L></p>
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {profile?.studyStreak ?? 1}d
              </p>
            </div>
          </div>
        </section>

        {/* Analytics & Access Split */}
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Accuracy Trend
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Average Score:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                    {averageScore}%
                  </span>{' '}
                  · Last {recentChartPoints.length} exams
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/analytics')}
                className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                Full Analytics →
              </button>
            </div>
            <PerformanceLineChart points={recentChartPoints} />
          </div>

          <div className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Subscription & Access
                </h2>
                <StatusIndicator
                  tone={nearestExpiry ? 'success' : 'info'}
                  label={nearestExpiry ? 'Active Pass' : 'Free Tier'}
                />
              </div>

              {nearestExpiry ? (
                <div className="mt-4 space-y-1.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {nearestExpiry.planName}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                    {nearestExpiry.accessScope === 'full' ? 'Full Platform' : `Class ${nearestExpiry.classId}`} · Expires{' '}
                    {new Date(nearestExpiry.expiryDate).toLocaleDateString()}
                  </p>
                </div>
              ) : (
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
                  Free Exam arena is open. Upgrade to unlock Classes 1–12, SSC, and HSC banks or redeem an Access Voucher.
                </p>
              )}

              <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                  <p className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                    {accessibleClasses.length}/{classes.length}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5"><L>Classes</L></p>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                  <p className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                    {favourites.length}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5"><L>Saved</L></p>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                  <p className="font-mono tabular-nums text-base font-bold text-amber-700 dark:text-amber-400">
                    {unmasteredWrongCount}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5"><L>To Review</L></p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Button size="sm" onClick={() => navigate('/plans')}>
                Explore Plans
              </Button>
              <Button size="sm" variant="secondary" onClick={() => navigate('/redeem-voucher')}>
                Redeem Voucher
              </Button>
            </div>
          </div>
        </div>

        {/* Practice Shortcuts, Weak Subjects & Recent History */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                Smart Practice & Weak Areas
              </h2>
              <button
                type="button"
                onClick={() => navigate('/classes')}
                className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                All Classes →
              </button>
            </div>

            {weakSubjects.length > 0 && (
              <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span><L>Subjects Needing Focus</L></span>
                </div>
                {weakSubjects.map((ws) => (
                  <div key={ws.subjectId} className="flex items-center justify-between gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => navigate(`/subjects/${ws.subjectId}/chapters`)}
                      className="font-medium text-slate-800 dark:text-slate-200 hover:text-sky-700 dark:hover:text-sky-400 truncate cursor-pointer"
                    >
                      {ws.name}
                    </button>
                    <span className="font-mono tabular-nums font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                      {ws.accuracy}% ({ws.total} Qs)
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-[var(--border-hairline)]">
              <div className="py-3 first:pt-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100"><L>Free Exam Diagnostic</L></p>
                  <p className="text-xs text-slate-500 dark:text-slate-400"><L>Open STEM, Bangla & English MCQs</L></p>
                </div>
                <Button size="sm" onClick={() => navigate('/classes/free-exam')}>
                  Practice
                </Button>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Retry Previous Wrong Questions
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {unmasteredWrongCount} unmastered items waiting
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => navigate('/wrong-questions')}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span><L>Review</L></span>
                </Button>
              </div>
              {recentChapters.length > 0
                ? recentChapters.slice(0, 2).map((rc) => (
                    <div key={rc.id} className="py-3 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400"><L>Recently Studied</L></p>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {rc.name}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/subjects/${rc.subjectId}/chapters`)}
                        className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Resume →
                      </button>
                    </div>
                  ))
                : subjects.slice(0, 2).map((sub) => (
                    <div key={sub.id} className="py-3 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {sub.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {sub.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/subjects/${sub.id}/chapters`)}
                        className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Chapters →
                      </button>
                    </div>
                  ))}
            </div>
          </div>

          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                Recent Examination History
              </h2>
              <button
                type="button"
                onClick={() => navigate('/history')}
                className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>
            {attempts.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center mx-auto">
                  <Target className="w-5 h-5" />
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xs mx-auto">
                  You haven’t completed an examination yet. Start a Free Exam to record your first benchmark.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {attempts.slice(0, 5).map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => navigate(`/results/${att.id}`)}
                    className="w-full text-left py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {att.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {att.mode === 'exam' ? 'Exam' : 'Practice'} · {att.correctCount}/{att.totalQuestions} ·{' '}
                        {new Date(att.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <span
                      className={`font-mono tabular-nums text-sm font-bold shrink-0 ${
                        att.accuracyPercentage >= 75
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : att.accuracyPercentage >= 50
                          ? 'text-sky-700 dark:text-sky-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {att.accuracyPercentage}%
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </StudentShell>
  );
}

export function ClassesPage() {
  const { classes, subjects, questions, subscriptions, role, firebaseUser, navigate } = usePlatform();
  const [categoryFilter, setCategoryFilter] = useState<'All' | ClassCategory>('All');

  const categories: Array<'All' | ClassCategory> = ['All', 'Free Exam', 'Primary & Junior', 'SSC', 'HSC'];
  const filtered = classes.filter(
    (c) => c.active && (categoryFilter === 'All' || c.category === categoryFilter)
  );

  const content = (
    <div className="space-y-6">
      <SegmentedControl
        ariaLabel="Filter academic classes by category"
        value={categoryFilter}
        onChange={setCategoryFilter}
        options={categories.map((cat) => ({
          id: cat,
          label: cat,
          count:
            cat === 'All'
              ? classes.filter((c) => c.active).length
              : classes.filter((c) => c.active && c.category === cat).length,
        }))}
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((cls) => {
          const access = hasClassAccess(cls, subscriptions, role);
          const subCount = subjects.filter((s) => s.classId === cls.id && s.active).length;
          const qCount = questions.filter((q) => q.classId === cls.id && q.status === 'active').length;

          return (
            <div
              key={cls.id}
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-sky-400/70 dark:hover:border-sky-600/70 rounded-xl p-5 sm:p-6 flex flex-col justify-between transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs mb-2.5">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">{cls.category}</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      access.granted
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {access.granted ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>
                      {access.reason === 'free'
                        ? 'Free Access'
                        : access.reason === 'full_subscription'
                        ? 'Full Pass'
                        : access.reason === 'class_subscription'
                        ? 'Unlocked'
                        : access.reason === 'staff'
                        ? 'Staff Access'
                        : 'Subscription Required'}
                    </span>
                  </span>
                </div>
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  {cls.name}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {cls.description}
                </p>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-4">
                  {subCount} {subCount === 1 ? 'Subject' : 'Subjects'} · {qCount} Questions
                </p>
              </div>

              <div className="mt-5 pt-4 border-t border-[var(--border-hairline)]">
                {access.granted ? (
                  <Button fullWidth size="sm" onClick={() => navigate(`/classes/${cls.id}`)}>
                    <span><L>Open Subjects</L></span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                ) : (
                  <Button fullWidth size="sm" variant="secondary" onClick={() => navigate('/plans')}>
                    Unlock Class / Full Plan
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  if (firebaseUser) {
    return (
      <StudentShell title="Classes & Free Exam" breadcrumb="Academic Catalog">
        {content}
      </StudentShell>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <div className="mb-7">
          <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100">
            Academic Classes & Free Exam
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-2xl">
            Free Exam content is open right now. Paid classes unlock immediately upon verified class or full-platform subscription.
          </p>
        </div>
        {content}
      </main>
      <PublicFooter />
    </div>
  );
}

export function ClassDetailPage({ classId }: { classId: string }) {
  const { classes, subjects, chapters, questions, questionHistory, subscriptions, role, firebaseUser, navigate } =
    usePlatform();
  const cls = classes.find((c) => c.id === classId);
  const access = cls ? hasClassAccess(cls, subscriptions, role) : { granted: false, reason: 'locked' as const };

  const classSubjects = subjects.filter((s) => s.classId === classId && s.active);

  const inner = !cls ? (
    <EmptyState
      title="Class Not Found"
      description="The requested academic class does not exist or has been deactivated."
      actionLabel="Back to Classes"
      onAction={() => navigate('/classes')}
    />
  ) : !access.granted ? (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-6 sm:p-8 max-w-2xl">
      <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 text-sm font-semibold mb-2">
        <Lock className="w-4 h-4" />
        <span><L>Paid Class Access Required</L></span>
      </div>
      <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
        Unlock {cls.name}
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
        Questions and chapters inside {cls.name} require an active {cls.name} Class Pass or a Full-Platform Subscription. Direct URL access is restricted for non-subscribers.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={() => navigate('/plans')}>View Subscription Plans</Button>
        <Button variant="secondary" onClick={() => navigate('/redeem-voucher')}>
          Redeem Access Voucher
        </Button>
      </div>
    </div>
  ) : (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {cls.category} · {cls.isFree ? 'Open Free Access' : 'Unlocked Subscription Access'}
          </p>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100 mt-1">
            {cls.name} Subjects
          </h2>
        </div>
        <button
          type="button"
          onClick={() => navigate('/classes')}
          className="text-sm font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
        >
          ← All Classes
        </button>
      </div>

      {classSubjects.length === 0 ? (
        <EmptyState
          title="No Active Subjects Yet"
          description="Administrators have not published subjects for this class yet."
          actionLabel="Explore Other Classes"
          onAction={() => navigate('/classes')}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {classSubjects.map((sub) => {
            const subChapters = chapters.filter((ch) => ch.subjectId === sub.id && ch.active);
            const subQuestions = questions.filter((q) => q.subjectId === sub.id && q.status === 'active');
            const historySet = new Set(questionHistory.filter((h) => h.subjectId === sub.id).map((h) => h.questionId));
            const masteredCount = questionHistory.filter((h) => h.subjectId === sub.id && h.mastered).length;
            const pct = subQuestions.length > 0 ? Math.round((historySet.size / subQuestions.length) * 100) : 0;

            return (
              <div
                key={sub.id}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-sky-400/70 dark:hover:border-sky-600/70 rounded-xl p-5 sm:p-6 flex flex-col justify-between transition-colors"
              >
                <div>
                  <div className="flex items-center gap-2 text-sky-700 dark:text-sky-400 text-xs font-mono tabular-nums mb-2">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {subChapters.length} Chapters · {subQuestions.length} Questions
                    </span>
                  </div>
                  <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                    {sub.name}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {sub.description}
                  </p>
                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>
                        Attempted {historySet.size}/{subQuestions.length}
                      </span>
                      <span>Mastered {masteredCount}</span>
                    </div>
                    <ProgressBar value={pct} label={`${sub.name} completion`} />
                  </div>
                </div>
                <Button
                  fullWidth
                  size="sm"
                  onClick={() => navigate(`/subjects/${sub.id}/chapters`)}
                  className="mt-5"
                >
                  <span><L>Select Chapters & Exam</L></span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (firebaseUser) {
    return (
      <StudentShell title={cls?.name || 'Class Details'} breadcrumb="Classes / Subjects">
        {inner}
      </StudentShell>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {inner}
      </main>
      <PublicFooter />
    </div>
  );
}

export function SubjectChaptersPage({ subjectId }: { subjectId: string }) {
  const {
    classes,
    subjects,
    chapters,
    questions,
    questionHistory,
    subscriptions,
    role,
    firebaseUser,
    setPendingExamConfig,
    navigate,
  } = usePlatform();

  const subject = subjects.find((s) => s.id === subjectId);
  const cls = classes.find((c) => c.id === subject?.classId);
  const access = cls ? hasClassAccess(cls, subscriptions, role) : { granted: false, reason: 'locked' as const };

  const subjectChapters = chapters.filter((ch) => ch.subjectId === subjectId && ch.active);
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([]);

  const toggleChapter = (id: string) => {
    setSelectedChapterIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const launchSetup = (chapterIds: string[], titleOverride?: string) => {
    if (!subject || !cls) return;
    setPendingExamConfig({
      classId: cls.id,
      subjectId: subject.id,
      chapterIds,
      questionCount: 20,
      durationMinutes: 20,
      mode: 'practice',
      difficulty: 'All',
      randomizeQuestions: true,
      randomizeOptions: true,
      includeAnswered: true,
      onlyWrongQuestions: false,
      excludeMastered: false,
      onlyUnanswered: false,
      title: titleOverride || `${subject.name} Examination`,
    });
    navigate('/exam/setup');
  };

  const inner = !subject || !cls ? (
    <EmptyState
      title="Subject Not Found"
      description="Could not find the requested subject."
      actionLabel="Back to Classes"
      onAction={() => navigate('/classes')}
    />
  ) : !access.granted ? (
    <EmptyState
      title={`Subscription Required for ${cls.name}`}
      description="Purchase a class-specific or full-platform subscription to unlock chapters in this subject."
      actionLabel="View Subscription Plans"
      onAction={() => navigate('/plans')}
    />
  ) : (
    <div className="space-y-6">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {cls.name} · {subjectChapters.length} Active Chapters
          </p>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100 mt-1">
            {subject.name}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{subject.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button size="sm" onClick={() => launchSetup([], `${subject.name} — All Chapters`)}>
            <Play className="w-3.5 h-3.5" />
            <span><L>All Chapters Exam</L></span>
          </Button>
          {selectedChapterIds.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                launchSetup(selectedChapterIds, `${subject.name} (${selectedChapterIds.length} Chapters)`)
              }
            >
              Configure Selected ({selectedChapterIds.length})
            </Button>
          )}
        </div>
      </div>

      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl divide-y divide-[var(--border-hairline)]">
        {subjectChapters.map((ch) => {
          const chQuestions = questions.filter((q) => q.chapterId === ch.id && q.status === 'active');
          const chHistory = questionHistory.filter((h) => h.chapterId === ch.id);
          const correctCount = chHistory.filter((h) => h.correctAttempts > 0).length;
          const accuracy = chHistory.length > 0 ? Math.round((correctCount / chHistory.length) * 100) : 0;
          const checked = selectedChapterIds.includes(ch.id);

          return (
            <div
              key={ch.id}
              className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                checked ? 'bg-sky-50/40 dark:bg-sky-950/20' : ''
              }`}
            >
              <label className="flex items-start gap-3.5 cursor-pointer flex-1 min-w-0">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleChapter(ch.id)}
                  className="mt-1 w-4 h-4 rounded border-slate-300 text-sky-700 focus:ring-sky-600 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{ch.name}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {ch.description}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-2">
                    {chQuestions.length} Questions · Attempted {chHistory.length} · Accuracy {accuracy}%
                  </p>
                </div>
              </label>

              <Button
                size="sm"
                variant="secondary"
                disabled={chQuestions.length === 0}
                onClick={() => launchSetup([ch.id], ch.name)}
                className="shrink-0 w-full sm:w-auto"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
                <span><L>Chapter Exam</L></span>
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );

  if (firebaseUser) {
    return (
      <StudentShell
        title={subject?.name || 'Subject Chapters'}
        breadcrumb={`${cls?.name || 'Class'} / Chapters`}
      >
        {inner}
      </StudentShell>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {inner}
      </main>
      <PublicFooter />
    </div>
  );
}
