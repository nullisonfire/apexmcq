import { LocalizedText as L } from '../components/LocalizedText';
import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  HeartOff,
  Play,
  RotateCcw,
  Save,
  Search,
  Shield,
} from 'lucide-react';
import { StudentShell } from '../components/AppShells';
import { EmptyState, MathText, PerformanceLineChart, SubjectBarChart } from '../components/CommonUI';
import {
  Button,
  ProgressRing,
  SegmentedControl,
  StatusIndicator,
} from '../components/DesignSystem';
import { usePlatform } from '../context/PlatformContext';
import { removeEntityDoc, saveEntityDoc } from '../services/firestoreService';

export function HistoryPage() {
  const { attempts, classes, subjects, navigate } = usePlatform();
  const [search, setSearch] = useState('');

  const filtered = attempts.filter((a) =>
    a.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <StudentShell title="Examination History" breadcrumb="Student Workspace / History">
      <div className="space-y-4">
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search exams by title…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-[var(--bg-surface)]"
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="No Examination Attempts Recorded"
            description="Complete a Practice Mode or Timed Exam Mode session to build your study record."
            actionLabel="Start Free Exam"
            onAction={() => navigate('/classes/free-exam')}
          />
        ) : (
          <>
            {/* Mobile Structured Cards (Zero Horizontal Scroll) */}
            <div className="md:hidden space-y-3">
              {filtered.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => navigate(`/results/${att.id}`)}
                  className="w-full text-left bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2 press-subtle cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {att.title}
                    </p>
                    <span className="font-mono tabular-nums text-sm font-bold text-sky-700 dark:text-sky-400 shrink-0">
                      {att.accuracyPercentage}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {classes.find((c) => c.id === att.classId)?.name || att.classId} ·{' '}
                    {subjects.find((s) => s.id === att.subjectId)?.name || att.subjectId}
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span>
                      {att.mode === 'exam' ? 'Exam' : 'Practice'} · {att.score}/{att.maxScore}
                    </span>
                    <span>{new Date(att.createdAt).toLocaleDateString()}</span>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop Crisp Data Table */}
            <div className="hidden md:block bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[var(--border-hairline)] text-xs text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-950/40">
                  <tr>
                    <th className="py-3 px-4 font-semibold"><L>Examination</L></th>
                    <th className="py-3 px-4 font-semibold"><L>Class / Subject</L></th>
                    <th className="py-3 px-4 font-semibold"><L>Mode</L></th>
                    <th className="py-3 px-4 font-semibold text-right"><L>Score</L></th>
                    <th className="py-3 px-4 font-semibold text-right"><L>Accuracy</L></th>
                    <th className="py-3 px-4 font-semibold text-right"><L>Date</L></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {filtered.map((att) => (
                    <tr key={att.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        <button
                          type="button"
                          onClick={() => navigate(`/results/${att.id}`)}
                          className="hover:text-sky-700 dark:hover:text-sky-400 text-left cursor-pointer"
                        >
                          {att.title}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                        {classes.find((c) => c.id === att.classId)?.name || att.classId} ·{' '}
                        {subjects.find((s) => s.id === att.subjectId)?.name || att.subjectId}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                        {att.mode === 'exam' ? 'Exam Mode' : 'Practice Mode'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {att.score}/{att.maxScore}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400">
                        {att.accuracyPercentage}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                        {new Date(att.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </StudentShell>
  );
}

export function WrongQuestionsPage() {
  const { questionHistory, questions, subjects, chapters, setPendingExamConfig, navigate } = usePlatform();
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'unmastered' | 'all'>('unmastered');

  const questionMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const wrongItems = useMemo(() => {
    return questionHistory
      .filter((h) => h.wrongAttempts > 0)
      .filter((h) => (statusFilter === 'unmastered' ? !h.mastered : true))
      .filter((h) => (subjectFilter === 'all' ? true : h.subjectId === subjectFilter))
      .map((h) => ({ history: h, question: questionMap.get(h.questionId) }))
      .filter((x) => Boolean(x.question));
  }, [questionHistory, questionMap, statusFilter, subjectFilter]);

  const practiceAllWrong = () => {
    if (wrongItems.length === 0) return;
    const first = wrongItems[0].history;
    setPendingExamConfig({
      classId: first.classId,
      subjectId: first.subjectId,
      chapterIds: [],
      customQuestionIds: wrongItems.map((w) => w.history.questionId),
      questionCount: wrongItems.length,
      durationMinutes: Math.max(5, wrongItems.length),
      mode: 'practice',
      difficulty: 'All',
      randomizeQuestions: true,
      randomizeOptions: false,
      includeAnswered: true,
      onlyWrongQuestions: false,
      excludeMastered: false,
      onlyUnanswered: false,
      title: 'Previous Wrong Questions Mastery Drill',
    });
    navigate('/exam/setup');
  };

  return (
    <StudentShell
      title="Previous Wrong Questions"
      breadcrumb="Adaptive Mastery / Wrong Bank"
      actions={
        wrongItems.length > 0 ? (
          <Button size="sm" variant="root" onClick={practiceAllWrong}>
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Practice All ({wrongItems.length})</span>
          </Button>
        ) : null
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            ariaLabel="Filter wrong questions by mastery status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { id: 'unmastered', label: 'Unmastered Only' },
              { id: 'all', label: 'All Previously Wrong' },
            ]}
          />

          <select
            aria-label="Filter by subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-[var(--bg-surface)]"
          >
            <option value="all"><L>All Subjects</L></option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {wrongItems.length === 0 ? (
          <EmptyState
            title="Zero Unmastered Wrong Questions"
            description="Every question you miss during exams is saved here so you can retry it until mastered."
            actionLabel="Take an Exam"
            onAction={() => navigate('/exam/setup')}
          />
        ) : (
          <div className="space-y-4">
            {wrongItems.map(({ history, question }) => {
              if (!question) return null;
              return (
                <div
                  key={history.id}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2.5">
                    <span className="text-slate-500 dark:text-slate-400">
                      {subjects.find((s) => s.id === history.subjectId)?.name || history.subjectId} ·{' '}
                      {chapters.find((c) => c.id === history.chapterId)?.name || history.chapterId}
                    </span>
                    <StatusIndicator
                      tone={history.mastered ? 'success' : 'warning'}
                      label={history.mastered ? 'Mastered' : `Wrong ${history.wrongAttempts}x · Needs Retry`}
                    />
                  </div>
                  <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                    <MathText text={question.questionText} />
                  </p>
                  <div className="mt-3.5 grid sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                    <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/30">
                      <p className="font-semibold text-rose-700 dark:text-rose-400 text-xs">
                        Your Previous Answer
                      </p>
                      <p className="mt-1 text-slate-800 dark:text-slate-200">
                        <MathText text={question.options[history.lastSelectedIndex] || 'Unanswered'} />
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30">
                      <p className="font-semibold text-emerald-700 dark:text-emerald-400 text-xs">
                        Correct Answer
                      </p>
                      <p className="mt-1 text-slate-800 dark:text-slate-200">
                        <MathText text={question.options[question.correctIndex] || ''} />
                      </p>
                    </div>
                  </div>
                  <p className="mt-3.5 pt-3 border-t border-[var(--border-hairline)] text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    <span className="font-semibold text-slate-800 dark:text-slate-200"><L>Explanation:</L></span>
                    <MathText text={question.explanation} />
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}

export function FavouritesPage() {
  const {
    favourites,
    questions,
    classes,
    subjects,
    chapters,
    setPendingExamConfig,
    refreshAllData,
    navigate,
    notify,
  } = usePlatform();

  const [classFilter, setClassFilter] = useState('all');
  const [diffFilter, setDiffFilter] = useState('all');
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const items = favourites
    .filter((f) => (classFilter === 'all' ? true : f.classId === classFilter))
    .filter((f) => (diffFilter === 'all' ? true : f.difficulty === diffFilter))
    .map((f) => ({ fav: f, question: qMap.get(f.questionId) }))
    .filter((x) => Boolean(x.question));

  const saveNote = async (favId: string, note: string) => {
    await saveEntityDoc('favourites', favId, { personalNote: note.slice(0, 1000) }, false);
    notify('success', 'Personal study note saved.');
    void refreshAllData();
  };

  const removeFav = async (favId: string) => {
    await removeEntityDoc('favourites', favId);
    notify('info', 'Removed from favourites.');
    void refreshAllData();
  };

  const generateFavExam = () => {
    if (items.length === 0) return;
    const first = items[0].fav;
    setPendingExamConfig({
      classId: first.classId,
      subjectId: first.subjectId,
      chapterIds: [],
      customQuestionIds: items.map((i) => i.fav.questionId),
      questionCount: items.length,
      durationMinutes: Math.max(5, items.length),
      mode: 'practice',
      difficulty: 'All',
      randomizeQuestions: true,
      randomizeOptions: false,
      includeAnswered: true,
      onlyWrongQuestions: false,
      excludeMastered: false,
      onlyUnanswered: false,
      title: 'Favourite Questions Custom Exam',
    });
    navigate('/exam/setup');
  };

  return (
    <StudentShell
      title="Favourite Questions & Study Notes"
      breadcrumb="Student Workspace / Favourites"
      actions={
        items.length > 0 ? (
          <Button size="sm" onClick={generateFavExam}>
            <Play className="w-3.5 h-3.5" />
            <span>Exam ({items.length})</span>
          </Button>
        ) : null
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Filter favourites by class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-[var(--bg-surface)]"
          >
            <option value="all"><L>All Classes</L></option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter favourites by difficulty"
            value={diffFilter}
            onChange={(e) => setDiffFilter(e.target.value)}
            className="min-h-[42px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-[var(--bg-surface)]"
          >
            <option value="all"><L>All Difficulties</L></option>
            <option value="Easy"><L>Easy</L></option>
            <option value="Medium"><L>Medium</L></option>
            <option value="Hard"><L>Hard</L></option>
          </select>
        </div>

        {items.length === 0 ? (
          <EmptyState
            title="No Favourite Questions Yet"
            description="Bookmark important or tricky MCQs during an exam to build your personal revision sheet."
            actionLabel="Browse Classes"
            onAction={() => navigate('/classes')}
          />
        ) : (
          <div className="space-y-4">
            {items.map(({ fav, question }) => {
              if (!question) return null;
              const noteVal = notesDraft[fav.id] ?? fav.personalNote ?? '';
              return (
                <div
                  key={fav.id}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {classes.find((c) => c.id === fav.classId)?.name} ·{' '}
                      {subjects.find((s) => s.id === fav.subjectId)?.name} ·{' '}
                      {chapters.find((ch) => ch.id === fav.chapterId)?.name} · {fav.difficulty}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFav(fav.id)}
                      className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline font-medium cursor-pointer"
                    >
                      <HeartOff className="w-3.5 h-3.5" />
                      <span><L>Remove</L></span>
                    </button>
                  </div>
                  <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                    <MathText text={question.questionText} />
                  </p>
                  <p className="text-xs sm:text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                    Correct Answer: <MathText text={question.options[question.correctIndex]} />
                  </p>
                  <div className="pt-2 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      placeholder="Add a personal revision note for this question…"
                      value={noteVal}
                      onChange={(e) => setNotesDraft((p) => ({ ...p, [fav.id]: e.target.value }))}
                      className="flex-1 min-h-[42px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                    <Button size="sm" onClick={() => saveNote(fav.id, noteVal)}>
                      <Save className="w-3.5 h-3.5" />
                      <span><L>Save Note</L></span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </StudentShell>
  );
}

export function AnalyticsPage() {
  const { attempts, questionHistory, subjects, chapters, profile } = usePlatform();
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  const masteredCount = questionHistory.filter((h) => h.mastered).length;
  const totalAnswered = questionHistory.length;
  const masteryRatio = totalAnswered > 0 ? Math.round((masteredCount / totalAnswered) * 100) : 0;

  const subjectPerf = useMemo(() => {
    const map = new Map<string, { total: number; correct: number }>();
    for (const h of questionHistory) {
      const curr = map.get(h.subjectId) ?? { total: 0, correct: 0 };
      curr.total += h.correctAttempts + h.wrongAttempts;
      curr.correct += h.correctAttempts;
      map.set(h.subjectId, curr);
    }
    return Array.from(map.entries())
      .map(([subId, s]) => ({
        label: subjects.find((x) => x.id === subId)?.name || subId,
        value: s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0,
        subtitle: `${s.correct}/${s.total}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, [questionHistory, subjects]);

  const chapterPerf = useMemo(() => {
    const map = new Map<string, { total: number; correct: number }>();
    for (const h of questionHistory) {
      const curr = map.get(h.chapterId) ?? { total: 0, correct: 0 };
      curr.total += h.correctAttempts + h.wrongAttempts;
      curr.correct += h.correctAttempts;
      map.set(h.chapterId, curr);
    }
    return Array.from(map.entries())
      .map(([chId, s]) => ({
        label: chapters.find((x) => x.id === chId)?.name || chId,
        value: s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0,
        subtitle: `${s.correct}/${s.total}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, [chapters, questionHistory]);

  const limit = period === 'daily' ? 5 : period === 'weekly' ? 10 : 20;
  const trendPoints = [...attempts]
    .slice(0, limit)
    .reverse()
    .map((a, idx) => ({ label: `#${idx + 1}`, value: a.accuracyPercentage }));

  const strongest = chapterPerf.slice(0, 3);
  const weakest = [...chapterPerf].reverse().slice(0, 3);

  return (
    <StudentShell title="Personal Performance Analytics" breadcrumb="Student Workspace / Analytics">
      <div className="space-y-6">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <ProgressRing
              value={masteryRatio}
              size={84}
              strokeWidth={7}
              label="Mastered"
              tone={masteryRatio >= 75 ? 'emerald' : 'sky'}
            />
            <div>
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                Cumulative Mastery Index
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                {masteredCount} of {totalAnswered} unique questions mastered across {attempts.length} recorded exams.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:text-right border-t sm:border-t-0 pt-4 sm:pt-0 border-[var(--border-hairline)]">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400"><L>Study Streak</L></p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {profile?.studyStreak ?? 1} Days
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400"><L>Total Attempts</L></p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {attempts.length}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
              Accuracy Trend Over Time
            </h2>
            <SegmentedControl
              ariaLabel="Select analytics window"
              value={period}
              onChange={setPeriod}
              options={[
                { id: 'daily', label: 'Daily' },
                { id: 'weekly', label: 'Weekly' },
                { id: 'monthly', label: 'Monthly' },
              ]}
            />
          </div>
          <PerformanceLineChart points={trendPoints} />
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6">
            <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 mb-4">
              Subject-Wise Mastery
            </h2>
            <SubjectBarChart items={subjectPerf} />
          </div>

          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 space-y-6">
            <div>
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 mb-3">
                Strongest Chapters
              </h2>
              {strongest.length === 0 ? (
                <p className="text-xs text-slate-500"><L>Complete chapters to identify strengths.</L></p>
              ) : (
                <SubjectBarChart items={strongest} />
              )}
            </div>
            <div className="pt-4 border-t border-[var(--border-hairline)]">
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 mb-3">
                Focus Chapters (Weakest Topics)
              </h2>
              {weakest.length === 0 ? (
                <p className="text-xs text-slate-500"><L>No weak areas detected yet.</L></p>
              ) : (
                <SubjectBarChart items={weakest} />
              )}
            </div>
          </div>
        </div>
      </div>
    </StudentShell>
  );
}

export function NotificationsPage() {
  const { notifications, refreshAllData, notify } = usePlatform();

  const markRead = async (id: string) => {
    await saveEntityDoc('notifications', id, { read: true }, false);
    void refreshAllData();
  };

  const markAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => saveEntityDoc('notifications', n.id, { read: true }, false)));
    notify('success', 'All notifications marked as read.');
    void refreshAllData();
  };

  return (
    <StudentShell
      title="Notification Center"
      breadcrumb="Student Workspace / Notifications"
      actions={
        notifications.some((n) => !n.read) ? (
          <Button size="sm" variant="secondary" onClick={markAllRead}>
            <CheckCheck className="w-3.5 h-3.5" />
            <span><L>Mark All Read</L></span>
          </Button>
        ) : null
      }
    >
      {notifications.length === 0 ? (
        <EmptyState
          title="No Notifications Yet"
          description="Payment approvals, subscription activations, voucher redemptions, and announcements will appear here."
        />
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl divide-y divide-[var(--border-hairline)]">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                !n.read ? 'bg-sky-50/40 dark:bg-sky-950/20' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <Bell
                  className={`w-4 h-4 mt-1 shrink-0 ${
                    !n.read ? 'text-sky-700 dark:text-sky-400' : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {n.message}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400 mt-1.5">
                    {n.category} · {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap cursor-pointer self-start"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </StudentShell>
  );
}

export function ProfilePage() {
  const { profile, firebaseUser, role, policyAcceptance, theme, toggleTheme, refreshAllData, notify, navigate } =
    usePlatform();
  const [displayName, setDisplayName] = useState(profile?.displayName || firebaseUser?.displayName || '');
  const [emailPref, setEmailPref] = useState(profile?.emailNotificationsEnabled ?? true);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !displayName.trim()) return;
    setSaving(true);
    try {
      await saveEntityDoc(
        'users',
        firebaseUser.uid,
        {
          displayName: displayName.trim().slice(0, 120),
          emailNotificationsEnabled: emailPref,
        },
        false
      );
      notify('success', 'Profile preferences updated.');
      void refreshAllData();
    } finally {
      setSaving(false);
    }
  };

  return (
    <StudentShell title="Profile & Account Security" breadcrumb="Student Workspace / Profile">
      <div className="max-w-2xl space-y-6">
        <form
          onSubmit={handleSave}
          className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
            Personal Details & Notification Preferences
          </h2>
          <div>
            <label htmlFor="profile-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Display Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Verified Google Email (Read-only)
            </label>
            <input
              type="email"
              value={firebaseUser?.email || ''}
              readOnly
              className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-lg border border-[var(--border-hairline)] bg-slate-100 dark:bg-slate-950/60 text-slate-500"
            />
          </div>
          <label className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={emailPref}
              onChange={(e) => setEmailPref(e.target.checked)}
              className="mt-1 w-4 h-4 rounded border-slate-300 text-sky-700 shrink-0"
            />
            <span className="leading-relaxed">
              Receive promotional updates & study reminders by email (essential payment & security notices always delivered)
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-hairline)]">
            <Button variant="secondary" size="sm" onClick={toggleTheme}>
              Theme: {theme === 'dark' ? 'Dark' : 'Light'}
            </Button>
            <Button type="submit" loading={saving}>
              Save Changes
            </Button>
          </div>
        </form>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold font-display text-slate-900 dark:text-slate-100">
              <Shield className="w-4 h-4 text-sky-700 dark:text-sky-400" />
              <span><L>Account Security & Policy Record</L></span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/security')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              <span><L>Manage Sessions</L></span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Account Role:{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 uppercase">
              {role}
            </span>{' '}
            · Status:{' '}
            <span className="font-mono text-emerald-700 dark:text-emerald-400">
              {profile?.status || 'active'}
            </span>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Authentication Provider: Google Sign-In (Email Verified)
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Terms & Privacy Policy Accepted:{' '}
            {policyAcceptance
              ? `v${policyAcceptance.policyVersion} on ${new Date(policyAcceptance.updatedAt).toLocaleString()}`
              : 'Pending'}
          </p>
        </div>
      </div>
    </StudentShell>
  );
}
