import { LocalizedText as L } from '../components/LocalizedText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Grid,
  Heart,
  Play,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { PublicFooter, PublicHeader, StudentShell } from '../components/AppShells';
import { EmptyState, MathText, SafeImage, SubjectBarChart } from '../components/CommonUI';
import {
  BottomSheet,
  Button,
  ProgressBar,
  ProgressRing,
  SegmentedControl,
} from '../components/DesignSystem';
import { usePlatform } from '../context/PlatformContext';
import {
  hasClassAccess,
  selectExamQuestions,
  type ExamGradingResult,
} from '../utils/platformLogic';
import {
  getAuthHeaders,
  makeId,
  persistExamResult,
  removeEntityDoc,
  sanitizeId,
  saveEntityDoc,
  upsertEntityDoc,
} from '../services/firestoreService';
import type { ExamConfig, ExamMode, QuestionDifficulty, UserQuestionHistory } from '../types/platform';

const PRESET_QUANTITIES: Array<number | 'ALL'> = [10, 20, 30, 50, 100, 'ALL'];

export function ExamSetupPage() {
  const {
    classes,
    subjects,
    chapters,
    questions,
    questionHistory,
    subscriptions,
    role,
    settings,
    firebaseUser,
    pendingExamConfig,
    setActiveExam,
    navigate,
    notify,
  } = usePlatform();

  const accessibleClasses = useMemo(
    () => classes.filter((c) => c.active && hasClassAccess(c, subscriptions, role).granted),
    [classes, role, subscriptions]
  );

  const initialClassId = pendingExamConfig?.classId || accessibleClasses[0]?.id || 'free-exam';
  const [classId, setClassId] = useState(initialClassId);
  const classSubjects = useMemo(
    () => subjects.filter((s) => s.classId === classId && s.active),
    [classId, subjects]
  );
  const [subjectId, setSubjectId] = useState(
    pendingExamConfig?.subjectId || classSubjects[0]?.id || ''
  );

  useEffect(() => {
    if (!classSubjects.some((s) => s.id === subjectId)) {
      setSubjectId(classSubjects[0]?.id || '');
    }
  }, [classSubjects, subjectId]);

  const subjectChapters = useMemo(
    () => chapters.filter((ch) => ch.subjectId === subjectId && ch.active),
    [chapters, subjectId]
  );

  const [chapterIds, setChapterIds] = useState<string[]>(pendingExamConfig?.chapterIds || []);
  const [questionCount, setQuestionCount] = useState<number | 'ALL'>(pendingExamConfig?.questionCount ?? 20);
  const [customQty, setCustomQty] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState<number>(pendingExamConfig?.durationMinutes ?? 15);
  const [mode, setMode] = useState<ExamMode>(
    pendingExamConfig?.mode || (settings.practiceModeEnabled ? 'practice' : 'exam')
  );
  const [difficulty, setDifficulty] = useState<'All' | QuestionDifficulty>(pendingExamConfig?.difficulty || 'All');
  const [randomizeQuestions, setRandomizeQuestions] = useState(pendingExamConfig?.randomizeQuestions ?? true);
  const [randomizeOptions, setRandomizeOptions] = useState(pendingExamConfig?.randomizeOptions ?? true);
  const [includeAnswered, setIncludeAnswered] = useState(pendingExamConfig?.includeAnswered ?? true);
  const [onlyWrongQuestions, setOnlyWrongQuestions] = useState(pendingExamConfig?.onlyWrongQuestions ?? false);
  const [excludeMastered, setExcludeMastered] = useState(pendingExamConfig?.excludeMastered ?? false);
  const [onlyUnanswered, setOnlyUnanswered] = useState(pendingExamConfig?.onlyUnanswered ?? false);
  const [launching, setLaunching] = useState(false);

  const historyMap = useMemo(() => {
    const m: Record<string, UserQuestionHistory> = {};
    for (const h of questionHistory) m[h.questionId] = h;
    return m;
  }, [questionHistory]);

  const effectiveQty: number | 'ALL' = useMemo(() => {
    if (customQty.trim()) {
      const n = Number(customQty);
      if (Number.isInteger(n) && n > 0) return n;
    }
    return questionCount;
  }, [customQty, questionCount]);

  const currentConfig: ExamConfig = useMemo(
    () => ({
      classId,
      subjectId,
      chapterIds,
      questionCount: effectiveQty,
      durationMinutes,
      mode,
      difficulty,
      randomizeQuestions,
      randomizeOptions,
      includeAnswered,
      onlyWrongQuestions,
      excludeMastered,
      onlyUnanswered,
      customQuestionIds: pendingExamConfig?.customQuestionIds,
      title:
        pendingExamConfig?.title ||
        `${subjects.find((s) => s.id === subjectId)?.name || 'Custom'} Examination`,
    }),
    [
      chapterIds,
      classId,
      difficulty,
      durationMinutes,
      effectiveQty,
      excludeMastered,
      includeAnswered,
      mode,
      onlyUnanswered,
      onlyWrongQuestions,
      pendingExamConfig?.customQuestionIds,
      pendingExamConfig?.title,
      randomizeOptions,
      randomizeQuestions,
      subjectId,
      subjects,
    ]
  );

  const eligibleCount = useMemo(() => {
    const check = selectExamQuestions(
      questions,
      { ...currentConfig, questionCount: 'ALL', randomizeQuestions: false, randomizeOptions: false },
      historyMap
    );
    return check.sourceQuestions.length;
  }, [currentConfig, historyMap, questions]);

  const plannedQuestions =
    effectiveQty === 'ALL' ? eligibleCount : Math.min(eligibleCount, effectiveQty);

  const startExam = async () => {
    if (launching) return;
    if (eligibleCount === 0) {
      notify('error', 'No questions match the selected filters. Adjust chapters or history filters.');
      return;
    }
    if (customQty.trim()) {
      const n = Number(customQty);
      if (!Number.isInteger(n) || n < 1 || n > eligibleCount) {
        notify('error', `Custom quantity must be between 1 and ${eligibleCount} eligible questions.`);
        return;
      }
    }

    setLaunching(true);
    try {
      const { questions: localPrepared, sourceQuestions } = selectExamQuestions(
        questions,
        currentConfig,
        historyMap
      );

      let sessionId = makeId('exam');
      let preparedQuestions = localPrepared;

      try {
        const headers = await getAuthHeaders('POST', '/api/exams/session');
        const res = await fetch('/api/exams/session', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            classId: currentConfig.classId,
            subjectId: currentConfig.subjectId,
            mode: currentConfig.mode,
            durationMinutes: currentConfig.durationMinutes,
            questions: sourceQuestions,
            randomizeQuestions: currentConfig.randomizeQuestions,
            randomizeOptions: currentConfig.randomizeOptions,
            questionCount: currentConfig.questionCount,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            sessionId?: string;
            preparedQuestions?: typeof localPrepared;
          };
          if (data.sessionId && Array.isArray(data.preparedQuestions) && data.preparedQuestions.length > 0) {
            sessionId = data.sessionId;
            preparedQuestions = data.preparedQuestions;
          }
        } else {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          if (res.status === 429 || res.status === 401 || res.status === 403) {
            notify('error', err.error || 'Unable to start examination session.');
            return;
          }
        }
      } catch {
        // Fallback to local selection if network interrupted
      }

      setActiveExam({
        sessionId,
        config: currentConfig,
        sourceQuestions,
        preparedQuestions,
        startedAtMs: Date.now(),
        title: currentConfig.title || 'MCQ Examination',
      });
      navigate(`/exam/${sessionId}`);
    } finally {
      setLaunching(false);
    }
  };

  const body = (
    <div className="grid lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="setup-class" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Academic Class
            </label>
            <select
              id="setup-class"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setChapterIds([]);
              }}
              className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {accessibleClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.category})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="setup-subject" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Subject
            </label>
            <select
              id="setup-subject"
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterIds([]);
              }}
              className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {classSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Chapter Selection */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Chapters ({chapterIds.length === 0 ? 'All Chapters Selected' : `${chapterIds.length} Selected`})
            </span>
            {chapterIds.length > 0 && (
              <button
                type="button"
                onClick={() => setChapterIds([])}
                className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Select All Chapters
              </button>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {subjectChapters.map((ch) => {
              const active = chapterIds.includes(ch.id);
              return (
                <label
                  key={ch.id}
                  className={`min-h-[44px] flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    active
                      ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/40 text-sky-900 dark:text-sky-100 font-semibold'
                      : 'border-[var(--border-hairline)] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() =>
                      setChapterIds((prev) =>
                        prev.includes(ch.id) ? prev.filter((x) => x !== ch.id) : [...prev, ch.id]
                      )
                    }
                    className="w-4 h-4 rounded border-slate-300 text-sky-700 shrink-0"
                  />
                  <span className="truncate">{ch.name}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Mode & Question Quantity */}
        <div className="grid sm:grid-cols-2 gap-6 pt-5 border-t border-[var(--border-hairline)]">
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Examination Mode
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!settings.practiceModeEnabled}
                onClick={() => setMode('practice')}
                className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors cursor-pointer press-subtle ${
                  mode === 'practice'
                    ? 'border-sky-600 bg-sky-50/80 dark:bg-sky-950/40'
                    : 'border-[var(--border-hairline)] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100"><L>Practice Mode</L></p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Instant answers & explanations
                </p>
              </button>
              <button
                type="button"
                disabled={!settings.examModeEnabled}
                onClick={() => setMode('exam')}
                className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors cursor-pointer press-subtle ${
                  mode === 'exam'
                    ? 'border-sky-600 bg-sky-50/80 dark:bg-sky-950/40'
                    : 'border-[var(--border-hairline)] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100"><L>Exam Mode</L></p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  Answers shielded until submit
                </p>
              </button>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Question Quantity
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_QUANTITIES.map((q) => (
                <button
                  key={String(q)}
                  type="button"
                  onClick={() => {
                    setQuestionCount(q);
                    setCustomQty('');
                  }}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                    !customQty && questionCount === q
                      ? 'bg-sky-700 border-sky-700 text-white'
                      : 'border-[var(--border-hairline)] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {q}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={Math.max(1, eligibleCount)}
                placeholder="Custom"
                aria-label="Custom question quantity"
                value={customQty}
                onChange={(e) => setCustomQty(e.target.value)}
                className="w-24 min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </div>

        {/* Duration, Difficulty & Smart Filters */}
        <div className="grid sm:grid-cols-2 gap-6 pt-5 border-t border-[var(--border-hairline)]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="setup-duration" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Duration (Min)
              </label>
              <input
                id="setup-duration"
                type="number"
                min={1}
                max={180}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value) || 15))}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="setup-diff" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Difficulty
              </label>
              <select
                id="setup-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'All' | QuestionDifficulty)}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="All"><L>All Levels</L></option>
                <option value="Easy"><L>Easy</L></option>
                <option value="Medium"><L>Medium</L></option>
                <option value="Hard"><L>Hard</L></option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs text-slate-700 dark:text-slate-300 content-center">
            <label className="flex items-center gap-2 min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={randomizeQuestions} onChange={(e) => setRandomizeQuestions(e.target.checked)} className="w-4 h-4 rounded" />
              <span><L>Randomize Qs</L></span>
            </label>
            <label className="flex items-center gap-2 min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={randomizeOptions} onChange={(e) => setRandomizeOptions(e.target.checked)} className="w-4 h-4 rounded" />
              <span><L>Shuffle Options</L></span>
            </label>
            <label className="flex items-center gap-2 min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={onlyWrongQuestions} onChange={(e) => setOnlyWrongQuestions(e.target.checked)} className="w-4 h-4 rounded" />
              <span><L>Wrong Only</L></span>
            </label>
            <label className="flex items-center gap-2 min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={onlyUnanswered} onChange={(e) => setOnlyUnanswered(e.target.checked)} className="w-4 h-4 rounded" />
              <span><L>Unanswered Only</L></span>
            </label>
            <label className="flex items-center gap-2 min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={excludeMastered} onChange={(e) => setExcludeMastered(e.target.checked)} className="w-4 h-4 rounded" />
              <span><L>Exclude Mastered</L></span>
            </label>
            <label className="flex items-center gap-2 min-h-[32px] cursor-pointer">
              <input type="checkbox" checked={includeAnswered} onChange={(e) => setIncludeAnswered(e.target.checked)} className="w-4 h-4 rounded" />
              <span><L>Include Answered</L></span>
            </label>
          </div>
        </div>
      </div>

      {/* Live Session Summary Card */}
      <aside className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6 space-y-5 lg:sticky lg:top-20">
        <div>
          <p className="text-xs font-semibold text-sky-700 dark:text-sky-400"><L>Ready to Launch</L></p>
          <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100 mt-0.5">
            Session Summary
          </h2>
        </div>

        <div className="space-y-2.5 text-sm border-y border-[var(--border-hairline)] py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400"><L>Eligible Bank</L></span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
              {eligibleCount} Qs
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400"><L>Questions to Load</L></span>
            <span className="font-mono tabular-nums font-bold text-sky-700 dark:text-sky-400">
              {plannedQuestions} Qs
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400"><L>Timer</L></span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {durationMinutes} min
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400"><L>Mode</L></span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {mode === 'exam' ? 'Exam (Shielded)' : 'Practice (Feedback)'}
            </span>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Questions are never duplicated to inflate counts. Draft selections auto-save locally if your connection blinks.
        </p>

        <Button
          fullWidth
          size="lg"
          loading={launching}
          disabled={eligibleCount === 0}
          onClick={startExam}
        >
          <Play className="w-4 h-4" />
          <span>Start Examination ({plannedQuestions} Qs)</span>
        </Button>
      </aside>
    </div>
  );

  if (firebaseUser) {
    return (
      <StudentShell title="Configure Examination" breadcrumb="Examination Engine / Setup">
        {body}
      </StudentShell>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" data-page-motion className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100">
            Configure Free Examination
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Customize chapters, mode, timer, and difficulty before starting.
          </p>
        </div>
        {body}
      </main>
      <PublicFooter />
    </div>
  );
}

export function ExamRunnerPage({ examId }: { examId: string }) {
  const {
    activeExam,
    setActiveExam,
    firebaseUser,
    profile,
    favourites,
    questionHistory,
    saveCompletedReview,
    refreshAllData,
    navigate,
    notify,
    confirm,
  } = usePlatform();

  const draftKey = `apexmcq_draft_${examId}`;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>(() => {
    try {
      const saved = sessionStorage.getItem(draftKey);
      return saved ? (JSON.parse(saved).answers ?? {}) : {};
    } catch {
      return {};
    }
  });
  const [markedForReview, setMarkedForReview] = useState<Record<string, boolean>>({});
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    (activeExam?.config.durationMinutes ?? 15) * 60
  );
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Incorrect answer key');
  const [reportSuggestion, setReportSuggestion] = useState('');

  // Auto-save progress against refresh/network interruption
  useEffect(() => {
    if (!activeExam) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ answers, currentIndex }));
    } catch {
      // ignore storage quota issues
    }
  }, [activeExam, answers, currentIndex, draftKey]);

  const handleFinalSubmit = useCallback(async () => {
    if (!activeExam || submitting || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const optionOrderMap: Record<string, number[]> = {};
      for (const pq of activeExam.preparedQuestions) {
        optionOrderMap[pq.id] = pq.originalOptionIndices;
      }
      const timeSpentSeconds = Math.max(1, Math.round((Date.now() - activeExam.startedAtMs) / 1000));

      const headers = await getAuthHeaders('POST', '/api/exams/grade');
      const res = await fetch('/api/exams/grade', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: activeExam.sessionId,
          questions: activeExam.sourceQuestions,
          optionOrderMap,
          selectedAnswers: answers,
          timeSpentSeconds,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Server grading failed.');
      }
      const grading = (await res.json()) as ExamGradingResult;
      const attemptId = makeId('att');
      const nowIso = new Date().toISOString();

      const attempt = {
        id: attemptId,
        sessionId: activeExam.sessionId,
        userId: firebaseUser?.uid || 'guest-free-exam',
        classId: activeExam.config.classId,
        subjectId: activeExam.config.subjectId,
        title: activeExam.title,
        mode: activeExam.config.mode,
        totalQuestions: grading.totalQuestions,
        correctCount: grading.correctCount,
        incorrectCount: grading.incorrectCount,
        unansweredCount: grading.unansweredCount,
        score: grading.score,
        maxScore: grading.maxScore,
        accuracyPercentage: grading.accuracyPercentage,
        timeSpentSeconds: grading.timeSpentSeconds,
        createdAt: nowIso,
      };

      if (firebaseUser && profile) {
        const existingHistMap = new Map(questionHistory.map((h) => [h.questionId, h]));
        const srcMap = new Map(activeExam.sourceQuestions.map((q) => [q.id, q]));

        await persistExamResult({
          session: {
            id: activeExam.sessionId,
            userId: firebaseUser.uid,
            classId: activeExam.config.classId,
            subjectId: activeExam.config.subjectId,
            title: activeExam.title,
            mode: activeExam.config.mode,
            durationMinutes: activeExam.config.durationMinutes,
            questionIds: activeExam.sourceQuestions.map((q) => q.id),
            status: 'submitted',
          },
          attempt,
          answers: grading.reviews.map((r) => ({
            id: makeId('ans'),
            attemptId,
            userId: firebaseUser.uid,
            questionId: r.questionId,
            selectedIndex: r.selectedIndex,
            correctIndex: r.correctIndex,
            isCorrect: r.isCorrect,
          })),
          historyUpdates: grading.reviews
            .filter((r) => !r.isUnanswered && srcMap.has(r.questionId))
            .map((r) => ({
              question: srcMap.get(r.questionId)!,
              selectedIndex: r.selectedIndex,
              isCorrect: r.isCorrect,
              existing: existingHistMap.get(r.questionId),
            })),
          userProfile: profile,
        });
        void refreshAllData().catch((refreshErr) => {
          console.warn('Post-submission refresh warning:', refreshErr);
        });
      }

      sessionStorage.removeItem(draftKey);
      saveCompletedReview({ attempt, grading, config: activeExam.config });
      setActiveExam(null);
      notify(
        'success',
        `Examination submitted. Score: ${grading.score}/${grading.maxScore} (${grading.accuracyPercentage}%).`
      );
      navigate(`/results/${attemptId}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Submission error.';
      notify('error', msg);
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }, [
    activeExam,
    answers,
    draftKey,
    firebaseUser,
    navigate,
    notify,
    profile,
    questionHistory,
    refreshAllData,
    saveCompletedReview,
    setActiveExam,
    submitting,
  ]);

  // Countdown timer
  useEffect(() => {
    if (!activeExam) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void handleFinalSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeExam, handleFinalSubmit]);

  // Keyboard navigation
  useEffect(() => {
    if (!activeExam) return;
    const q = activeExam.preparedQuestions[currentIndex];
    const onKey = (e: KeyboardEvent) => {
      if (reportModalOpen || paletteOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowRight') {
        setCurrentIndex((i) => Math.min(activeExam.preparedQuestions.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        const optIdx = Number(e.key) - 1;
        if (q && optIdx < q.options.length) {
          setAnswers((prev) => ({ ...prev, [q.id]: optIdx }));
        }
      } else if (e.key.toLowerCase() === 'm' && q) {
        setMarkedForReview((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeExam, currentIndex, reportModalOpen, paletteOpen]);

  if (!activeExam) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
        <EmptyState
          title="No Active Examination Session"
          description="Start a new exam from Exam Setup or the Free Exam arena."
          actionLabel="Go to Exam Setup"
          onAction={() => navigate('/exam/setup')}
        />
      </div>
    );
  }

  const total = activeExam.preparedQuestions.length;
  const currentQ = activeExam.preparedQuestions[currentIndex];
  const selectedIdx = answers[currentQ.id];
  const answeredCount = Object.keys(answers).length;
  const markedCount = Object.values(markedForReview).filter(Boolean).length;
  const isFavourited = favourites.some((f) => f.questionId === currentQ.id);
  const mins = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const secs = String(remainingSeconds % 60).padStart(2, '0');

  const timerToneClass =
    remainingSeconds < 60
      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
      : remainingSeconds < 300
      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
      : 'border-[var(--border-hairline)] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100';

  const triggerSubmitConfirm = () =>
    confirm({
      title: 'Submit Examination?',
      message: `You have answered ${answeredCount} of ${total} questions (${total - answeredCount} unanswered). Once submitted, answers are graded on the server.`,
      confirmLabel: 'Submit & Grade',
      onConfirm: handleFinalSubmit,
    });

  const toggleFavourite = async () => {
    if (!firebaseUser) {
      notify('info', 'Sign in with Google to save favourite questions.');
      return;
    }
    const favId = sanitizeId(`${firebaseUser.uid}_${currentQ.id}`);
    if (isFavourited) {
      await removeEntityDoc('favourites', favId);
      notify('info', 'Removed from favourites.');
    } else {
      await upsertEntityDoc(
        'favourites',
        favId,
        {
          id: favId,
          userId: firebaseUser.uid,
          questionId: currentQ.id,
          classId: currentQ.classId,
          subjectId: currentQ.subjectId,
          chapterId: currentQ.chapterId,
          difficulty: currentQ.difficulty,
        },
        {}
      );
      notify('success', 'Saved to Favourite Questions.');
    }
    void refreshAllData();
  };

  const submitQuestionReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      notify('info', 'Please sign in with Google to submit a question correction report.');
      return;
    }
    const id = makeId('rep');
    await saveEntityDoc(
      'question_reports',
      id,
      {
        id,
        questionId: currentQ.id,
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        reason: reportReason,
        suggestion: reportSuggestion.slice(0, 1000),
        status: 'pending',
      },
      true
    );
    setReportModalOpen(false);
    setReportSuggestion('');
    notify('success', 'Thank you! Your correction report has been sent to academic admins.');
  };

  const isPracticeRevealed =
    activeExam.config.mode === 'practice' && selectedIdx !== undefined && currentQ.correctIndex !== undefined;

  const renderPaletteGrid = (onSelect?: () => void) => (
    <div className="space-y-4">
      <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-2">
        {activeExam.preparedQuestions.map((pq, idx) => {
          const isAns = answers[pq.id] !== undefined;
          const isMark = markedForReview[pq.id];
          const isCurr = idx === currentIndex;
          const statusLabel = isCurr
            ? 'Current'
            : isMark
            ? 'Marked for review'
            : isAns
            ? 'Answered'
            : 'Unanswered';
          return (
            <button
              key={pq.id}
              type="button"
              aria-label={`Question ${idx + 1}, ${statusLabel}`}
              aria-current={isCurr ? 'step' : undefined}
              onClick={() => {
                setCurrentIndex(idx);
                onSelect?.();
              }}
              className={`min-h-[40px] rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer press-subtle ${
                isCurr
                  ? 'border-sky-600 ring-2 ring-sky-600/25 bg-sky-700 text-white'
                  : isMark
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
                  : isAns
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                  : 'border-[var(--border-hairline)] text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>

      {/* Explicit visual + text legend (never color-alone) */}
      <div className="pt-3.5 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-emerald-500/80 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums">Answered ({answeredCount})</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-amber-500/80 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums">Marked ({markedCount})</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-sky-700 shrink-0" aria-hidden="true" />
          <span>Current (Q{currentIndex + 1})</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded border border-slate-400 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums">Left ({total - answeredCount})</span>
        </span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      {/* Distraction-free Compact Exam Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md border-b border-[var(--border-hairline)] px-3 sm:px-6 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 leading-none mb-0.5">
            {activeExam.config.mode === 'exam' ? 'Timed Exam Mode (Answers Shielded)' : 'Practice Mode (Instant Feedback)'}
          </p>
          <h1 className="text-sm sm:text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate">
            {activeExam.title}
          </h1>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            aria-label={`Time remaining ${mins} minutes ${secs} seconds`}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-mono tabular-nums text-xs sm:text-sm font-semibold border ${timerToneClass}`}
          >
            <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>
              {mins}:{secs}
            </span>
            {remainingSeconds < 60 && <span className="hidden sm:inline text-[11px] font-sans"><L>Low</L></span>}
          </div>
          <Button size="sm" loading={submitting} onClick={triggerSubmitConfirm}>
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Grading…' : 'Submit'}</span>
          </Button>
        </div>
      </header>

      {/* Compositor Progress bar */}
      <ProgressBar
        value={(answeredCount / total) * 100}
        heightClass="h-1"
        label="Questions answered progress"
      />

      <main
        id="main-content" data-exam-focus
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-24 lg:pb-10 grid lg:grid-cols-12 gap-6 items-start"
      >
        {/* Reading-Optimized Question Canvas */}
        <section
          key={currentQ.id}
          className="lg:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-8 flex flex-col justify-between animate-fade-in"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--border-hairline)]">
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Q{currentIndex + 1}/{total}
                </span>{' '}
                · {currentQ.difficulty} · +{currentQ.marks}
                {currentQ.negativeMarks > 0 ? ` / -${currentQ.negativeMarks}` : ''}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMarkedForReview((p) => ({ ...p, [currentQ.id]: !p[currentQ.id] }))}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    markedForReview[currentQ.id]
                      ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      : 'border-[var(--border-hairline)] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{markedForReview[currentQ.id] ? 'Marked' : 'Review'}</span>
                </button>
                <button
                  type="button"
                  aria-label={isFavourited ? 'Remove from favourites' : 'Save to favourites'}
                  onClick={toggleFavourite}
                  className={`w-9 h-9 flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                    isFavourited
                      ? 'border-rose-300 bg-rose-50 dark:bg-rose-950/40 text-rose-600'
                      : 'border-[var(--border-hairline)] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Heart className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Report question issue"
                  onClick={() => setReportModalOpen(true)}
                  className="w-9 h-9 flex items-center justify-center rounded-lg border border-[var(--border-hairline)] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>

            <h2 className="mt-5 sm:mt-6 text-base sm:text-xl font-semibold text-slate-900 dark:text-slate-100 leading-relaxed max-w-[68ch]">
              <MathText text={currentQ.questionText} />
            </h2>

            {currentQ.imageUrl && (
              <div className="mt-4">
                <SafeImage
                  src={currentQ.imageUrl}
                  alt="Question diagram"
                  className="max-h-64 rounded-xl border border-[var(--border-hairline)] object-contain"
                />
              </div>
            )}

            <div className="mt-6 space-y-2.5 sm:space-y-3" role="radiogroup" aria-label="Answer options">
              {currentQ.options.map((opt, idx) => {
                const letter = String.fromCharCode(65 + idx);
                const isSelected = selectedIdx === idx;
                const isCorrectOpt = isPracticeRevealed && currentQ.correctIndex === idx;
                const isWrongSelected = isPracticeRevealed && isSelected && currentQ.correctIndex !== idx;

                let stateClasses =
                  'border-[var(--border-hairline)] hover:border-sky-400 dark:hover:border-sky-600 bg-white dark:bg-slate-950/70';
                if (isCorrectOpt) {
                  stateClasses =
                    'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100';
                } else if (isWrongSelected) {
                  stateClasses =
                    'border-rose-500 bg-rose-50/90 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100';
                } else if (isSelected) {
                  stateClasses =
                    'border-sky-600 bg-sky-50/90 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setAnswers((prev) => ({ ...prev, [currentQ.id]: idx }))}
                    className={`w-full min-h-[54px] text-left px-4 py-3.5 rounded-xl border transition-colors flex items-start gap-3.5 cursor-pointer press-subtle ${stateClasses}`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center text-xs font-mono font-bold shrink-0 mt-0.5 ${
                        isSelected
                          ? 'border-current bg-current/10'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="text-sm sm:text-base flex-1 leading-relaxed pt-0.5">
                      <MathText text={opt} />
                    </span>
                    {isCorrectOpt && <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1" />}
                    {isWrongSelected && <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-1" />}
                  </button>
                );
              })}
            </div>

            {isPracticeRevealed && currentQ.explanation && (
              <div className="mt-6 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-[var(--border-hairline)] text-sm animate-fade-in">
                <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  {selectedIdx === currentQ.correctIndex ? 'Correct Answer Explanation' : 'Solution & Explanation'}
                </p>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                  <MathText text={currentQ.explanation} />
                </p>
              </div>
            )}
          </div>

          {/* Desktop Action Bar */}
          <div className="mt-7 pt-5 border-t border-[var(--border-hairline)] hidden lg:flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft className="w-4 h-4" />
                <span><L>Previous</L></span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={selectedIdx === undefined}
                onClick={() =>
                  setAnswers((prev) => {
                    const next = { ...prev };
                    delete next[currentQ.id];
                    return next;
                  })
                }
              >
                Clear Answer
              </Button>
            </div>

            <Button
              size="sm"
              disabled={currentIndex === total - 1}
              onClick={() => setCurrentIndex((i) => Math.min(total - 1, i + 1))}
            >
              <span><L>Next Question</L></span>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          {/* Mobile Clear Answer helper */}
          {selectedIdx !== undefined && (
            <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] flex lg:hidden justify-end">
              <button
                type="button"
                onClick={() =>
                  setAnswers((prev) => {
                    const next = { ...prev };
                    delete next[currentQ.id];
                    return next;
                  })
                }
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                Clear Selected Answer
              </button>
            </div>
          )}
        </section>

        {/* Desktop Sticky Navigation Palette */}
        <aside className="hidden lg:block lg:col-span-4 space-y-4 lg:sticky lg:top-20">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                Question Palette
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {answeredCount}/{total} done
              </span>
            </div>
            {renderPaletteGrid()}
            <p className="mt-4 pt-3 border-t border-[var(--border-hairline)] text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Keyboard: <span className="font-mono">1–4</span> select · <span className="font-mono">←/→</span> move ·{' '}
              <span className="font-mono">M</span> mark review
            </p>
          </div>
        </aside>
      </main>

      {/* First-Class Mobile Exam Bottom Bar (Prev | Question Sheet | Next) */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md border-t border-[var(--border-hairline)] px-3 py-2 pb-safe">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={currentIndex === 0}
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
            className="min-h-[42px] px-3"
          >
            <ChevronLeft className="w-4 h-4" />
            <span><L>Prev</L></span>
          </Button>

          <button
            type="button"
            aria-label="Open question navigator"
            aria-expanded={paletteOpen}
            onClick={() => setPaletteOpen(true)}
            className="flex-1 min-h-[42px] px-3 rounded-lg border border-[var(--border-hairline)] bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Grid className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
            <span className="font-mono tabular-nums">
              Q{currentIndex + 1}/{total} · {answeredCount} ans
            </span>
          </button>

          {currentIndex < total - 1 ? (
            <Button
              size="sm"
              onClick={() => setCurrentIndex((i) => Math.min(total - 1, i + 1))}
              className="min-h-[42px] px-3"
            >
              <span><L>Next</L></span>
              <ChevronRight className="w-4 h-4" />
            </Button>
          ) : (
            <Button size="sm" onClick={triggerSubmitConfirm} className="min-h-[42px] px-3">
              <span><L>Finish</L></span>
              <Send className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Mobile Bottom Sheet Question Navigator */}
      <BottomSheet
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        title="Question Navigator"
        subtitle={`${answeredCount} of ${total} answered · ${markedCount} marked for review`}
      >
        {renderPaletteGrid(() => setPaletteOpen(false))}
        <div className="mt-5 pt-4 border-t border-[var(--border-hairline)]">
          <Button
            fullWidth
            onClick={() => {
              setPaletteOpen(false);
              triggerSubmitConfirm();
            }}
          >
            <Send className="w-4 h-4" />
            <span><L>Submit & Grade Examination</L></span>
          </Button>
        </div>
      </BottomSheet>

      {/* Report Question Bottom Sheet */}
      <BottomSheet
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        title="Report Question Issue"
        subtitle="Help academic editors fix answer keys, typos, or formatting."
      >
        <form onSubmit={submitQuestionReport} className="space-y-4">
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg p-3">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Reporting Question #{currentIndex + 1}</span>
          </div>
          <div>
            <label htmlFor="report-reason" className="block text-xs font-semibold mb-1.5">
              Issue Type
            </label>
            <select
              id="report-reason"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option><L>Incorrect answer key</L></option>
              <option><L>Typo or equation formatting</L></option>
              <option><L>Explanation unclear</L></option>
              <option><L>Duplicate question</L></option>
            </select>
          </div>
          <div>
            <label htmlFor="report-suggestion" className="block text-xs font-semibold mb-1.5">
              Correction Details
            </label>
            <textarea
              id="report-suggestion"
              rows={3}
              value={reportSuggestion}
              onChange={(e) => setReportSuggestion(e.target.value)}
              required
              placeholder="Describe the correction clearly…"
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setReportModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Submit Report
            </Button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}

export function ExamResultsPage({ attemptId }: { attemptId: string }) {
  const { completedReviews, attempts, chapters, firebaseUser, setPendingExamConfig, navigate } = usePlatform();
  const [reviewFilter, setReviewFilter] = useState<'all' | 'incorrect' | 'correct' | 'unanswered'>('all');

  const review = completedReviews[attemptId];
  const attempt = review?.attempt || attempts.find((a) => a.id === attemptId);

  const filteredReviews = useMemo(() => {
    if (!review) return [];
    return review.grading.reviews
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => {
        if (reviewFilter === 'incorrect') return !item.isCorrect && !item.isUnanswered;
        if (reviewFilter === 'correct') return item.isCorrect;
        if (reviewFilter === 'unanswered') return item.isUnanswered;
        return true;
      });
  }, [review, reviewFilter]);

  const inner = !attempt ? (
    <EmptyState
      title="Result Not Found"
      description="This attempt summary could not be located in your current session."
      actionLabel="View Exam History"
      onAction={() => navigate('/history')}
    />
  ) : (
    <div className="space-y-6">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-7">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-6 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-5">
            <ProgressRing
              value={attempt.accuracyPercentage}
              size={84}
              strokeWidth={7}
              label="Accuracy"
              tone={
                attempt.accuracyPercentage >= 75
                  ? 'emerald'
                  : attempt.accuracyPercentage >= 50
                  ? 'sky'
                  : 'amber'
              }
            />
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {attempt.mode === 'exam' ? 'Exam Mode Result' : 'Practice Mode Result'} ·{' '}
                {new Date(attempt.createdAt).toLocaleString()}
              </p>
              <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100 mt-1">
                {attempt.title}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            {review && review.grading.incorrectCount > 0 && (
              <Button
                size="sm"
                variant="root"
                onClick={() => {
                  const wrongIds = review.grading.reviews
                    .filter((r) => !r.isCorrect && !r.isUnanswered)
                    .map((r) => r.questionId);
                  setPendingExamConfig({
                    ...review.config,
                    customQuestionIds: wrongIds,
                    questionCount: wrongIds.length,
                    mode: 'practice',
                    title: `Retry Incorrect — ${attempt.title}`,
                  });
                  navigate('/exam/setup');
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Incorrect ({review.grading.incorrectCount})</span>
              </Button>
            )}
            <Button size="sm" onClick={() => navigate('/exam/setup')}>
              Start Similar Exam
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 mt-6">
          {[
            { label: 'Score', value: `${attempt.score} / ${attempt.maxScore}` },
            { label: 'Correct', value: String(attempt.correctCount), tone: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'Incorrect', value: String(attempt.incorrectCount), tone: 'text-rose-600 dark:text-rose-400' },
            { label: 'Unanswered', value: String(attempt.unansweredCount) },
            { label: 'Time Spent', value: `${attempt.timeSpentSeconds}s` },
          ].map((m) => (
            <div
              key={m.label}
              className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-[var(--border-hairline)]"
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">{m.label}</p>
              <p className={`text-lg font-bold font-mono tabular-nums mt-1 ${m.tone || 'text-slate-900 dark:text-slate-100'}`}>
                {m.value}
              </p>
            </div>
          ))}
        </div>
      </div>

      {review && (
        <>
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl p-5 sm:p-6">
            <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 mb-4">
              Chapter-Wise Performance
            </h3>
            <SubjectBarChart
              items={review.grading.chapterBreakdown.map((b) => ({
                label: chapters.find((c) => c.id === b.chapterId)?.name || b.chapterId,
                value: b.accuracy,
                subtitle: `${b.correct}/${b.total}`,
              }))}
            />
          </div>

          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                Question-by-Question Review
              </h3>
              <SegmentedControl
                ariaLabel="Filter question review by outcome"
                value={reviewFilter}
                onChange={setReviewFilter}
                options={[
                  { id: 'all', label: 'All', count: review.grading.reviews.length },
                  { id: 'incorrect', label: 'Incorrect', count: review.grading.incorrectCount },
                  { id: 'correct', label: 'Correct', count: review.grading.correctCount },
                  { id: 'unanswered', label: 'Skipped', count: review.grading.unansweredCount },
                ]}
              />
            </div>

            {filteredReviews.length === 0 ? (
              <EmptyState
                title="No Questions in This Filter"
                description="Switch tabs above to inspect other reviewed questions."
              />
            ) : (
              filteredReviews.map(({ item: r, originalIndex }) => (
                <div
                  key={r.questionId}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2.5">
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      Q{originalIndex + 1} · {r.difficulty} ·{' '}
                      {chapters.find((c) => c.id === r.chapterId)?.name || r.chapterId}
                    </span>
                    <span
                      className={`font-semibold ${
                        r.isCorrect
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : r.isUnanswered
                          ? 'text-slate-500'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {r.isCorrect ? 'Correct' : r.isUnanswered ? 'Unanswered' : 'Incorrect'} (
                      {r.marksEarned >= 0 ? `+${r.marksEarned}` : r.marksEarned})
                    </span>
                  </div>
                  <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                    <MathText text={r.questionText} />
                  </p>
                  <div className="mt-3.5 grid sm:grid-cols-2 gap-2 text-xs sm:text-sm">
                    {r.options.map((opt, optIdx) => {
                      const isCorrect = optIdx === r.correctIndex;
                      const isSelected = optIdx === r.selectedIndex;
                      return (
                        <div
                          key={optIdx}
                          className={`p-3 rounded-lg border ${
                            isCorrect
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 font-medium'
                              : isSelected
                              ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
                              : 'border-[var(--border-hairline)] text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-mono mr-2">{String.fromCharCode(65 + optIdx)}.</span>
                          <MathText text={opt} />
                          {isCorrect && <span className="ml-2 font-semibold text-xs"><L>(Correct)</L></span>}
                          {isSelected && !isCorrect && (
                            <span className="ml-2 font-semibold text-xs"><L>(Your Answer)</L></span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-3.5 pt-3 border-t border-[var(--border-hairline)] text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    <span className="font-semibold text-slate-900 dark:text-slate-100"><L>Explanation:</L> /span>
                    <MathText text={r.explanation} />
                  </p>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );

  if (firebaseUser) {
    return (
      <StudentShell title="Examination Results" breadcrumb="Examination Engine / Review">
        {inner}
      </StudentShell>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col">
      <PublicHeader />
      <main id="main-content" data-page-motion className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {inner}
      </main>
      <PublicFooter />
    </div>
  );
}
