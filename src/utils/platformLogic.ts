import type {
  AcademicClass,
  AccountRole,
  ExamConfig,
  PermissionKey,
  PermissionMeta,
  Question,
  SubscriptionRecord,
  SubscriptionScope,
  UserQuestionHistory,
  VoucherRecord,
} from '../types/platform';

export const ALL_PERMISSIONS: PermissionMeta[] = [
  { key: 'view_dashboard', label: 'View Dashboard', group: 'Core', description: 'Access admin overview analytics and operational KPIs.' },
  { key: 'view_users', label: 'View Users', group: 'Users', description: 'Search and inspect student profiles and activity.' },
  { key: 'manage_users', label: 'Manage Users', group: 'Users', description: 'Edit permitted student profile fields and notes.' },
  { key: 'revoke_user_access', label: 'Revoke User Access', group: 'Users', description: 'Revoke active subscriptions without deleting history.' },
  { key: 'ban_users', label: 'Ban Users', group: 'Users', description: 'Ban or unban accounts from accessing the platform.' },
  { key: 'manage_classes', label: 'Manage Classes', group: 'Academic', description: 'Create, reorder, and activate Classes 1–12 and Free Exam.' },
  { key: 'manage_subjects', label: 'Manage Subjects', group: 'Academic', description: 'Create and edit subjects under any class.' },
  { key: 'manage_chapters', label: 'Manage Chapters', group: 'Academic', description: 'Create, rename, reorder, and deactivate chapters.' },
  { key: 'add_mcqs', label: 'Add MCQs', group: 'Academic', description: 'Manually author and publish new MCQ items.' },
  { key: 'edit_mcqs', label: 'Edit MCQs', group: 'Academic', description: 'Modify existing questions, options, and explanations.' },
  { key: 'delete_mcqs', label: 'Delete MCQs', group: 'Academic', description: 'Archive or remove questions from the bank.' },
  { key: 'import_json_questions', label: 'Import JSON Questions', group: 'Academic', description: 'Validate and bulk import JSON question sets.' },
  { key: 'use_ai_question_import', label: 'Use AI Question Import', group: 'Academic', description: 'Extract MCQs from raw text using Gemini API.' },
  { key: 'approve_ai_imports', label: 'Approve AI Imports', group: 'Academic', description: 'Review and commit extracted AI questions to Firestore.' },
  { key: 'view_payments', label: 'View Payments', group: 'Monetization', description: 'Inspect order records and manual payment submissions.' },
  { key: 'approve_payments', label: 'Approve Payments', group: 'Monetization', description: 'Approve payments and activate student subscriptions.' },
  { key: 'reject_payments', label: 'Reject Payments', group: 'Monetization', description: 'Reject invalid submissions with reason notes.' },
  { key: 'manage_payment_instructions', label: 'Manage Payment Accounts', group: 'Monetization', description: 'Configure bKash, Nagad, Rocket, Upay, and Bank accounts.' },
  { key: 'manage_subscription_plans', label: 'Manage Subscription Plans', group: 'Monetization', description: 'Configure plan durations, prices, and promotions.' },
  { key: 'create_vouchers', label: 'Create Vouchers', group: 'Monetization', description: 'Generate Access Vouchers and Discount Vouchers.' },
  { key: 'manage_announcements', label: 'Manage Announcements', group: 'Operations', description: 'Publish global, class, or subscription announcements.' },
  { key: 'send_emails', label: 'Send Emails', group: 'Operations', description: 'Dispatch individual or bulk notifications via email.' },
  { key: 'clear_cache', label: 'Clear Cache', group: 'Operations', description: 'Invalidate application, question, and config caches.' },
  { key: 'view_health_checks', label: 'View Health Checks', group: 'Operations', description: 'Inspect backend, Firestore, Gemini, and SMTP health.' },
  { key: 'manage_maintenance_mode', label: 'Manage Maintenance Mode', group: 'Operations', description: 'Toggle platform-wide maintenance screen.' },
  { key: 'manage_backups', label: 'Manage Backups', group: 'Operations', description: 'Create and download platform snapshot backups.' },
  { key: 'restore_backups', label: 'Restore Backups', group: 'Operations', description: 'Verify and restore platform snapshots (Root guarded).' },
  { key: 'edit_policies', label: 'Edit Policies', group: 'Operations', description: 'Update Terms & Conditions and Privacy Policy versions.' },
  { key: 'manage_security', label: 'Manage Session Security & Hijack Reports', group: 'Operations', description: 'Inspect user hijack reports, view locked forensics, dismiss reports, and restrict attacker IPs/devices.' },
  { key: 'manage_support', label: 'Manage Live Support', group: 'Operations', description: 'Read and reply to student live-support conversations and attachments.' },
];

export function hasPermission(
  role: AccountRole,
  suspended: boolean,
  permissions: PermissionKey[],
  required: PermissionKey
): boolean {
  if (suspended) return false;
  if (role === 'root') return true;
  if (role !== 'admin') return false;
  return permissions.includes(required);
}

export function isSubscriptionActive(sub: SubscriptionRecord, nowMs = Date.now()): boolean {
  if (sub.status !== 'active') return false;
  const expiryMs = Date.parse(sub.expiryDate);
  if (Number.isNaN(expiryMs)) return false;
  return expiryMs > nowMs;
}

export function hasClassAccess(
  classItem: Pick<AcademicClass, 'id' | 'isFree'>,
  subscriptions: SubscriptionRecord[],
  role: AccountRole = 'student',
  nowMs = Date.now()
): { granted: boolean; reason: 'free' | 'staff' | 'full_subscription' | 'class_subscription' | 'locked' } {
  if (classItem.isFree) {
    return { granted: true, reason: 'free' };
  }
  if (role === 'root' || role === 'admin') {
    return { granted: true, reason: 'staff' };
  }
  const activeSubs = subscriptions.filter((sub) => isSubscriptionActive(sub, nowMs));
  if (activeSubs.some((sub) => sub.accessScope === 'full')) {
    return { granted: true, reason: 'full_subscription' };
  }
  if (activeSubs.some((sub) => sub.accessScope === 'class' && sub.classId === classItem.id)) {
    return { granted: true, reason: 'class_subscription' };
  }
  return { granted: false, reason: 'locked' };
}

export interface VoucherEvaluationResult {
  valid: boolean;
  error?: string;
  discountAmount: number;
  finalAmount: number;
}

export function calculateVoucherDiscount(
  voucher: VoucherRecord,
  originalPrice: number,
  targetScope: SubscriptionScope,
  targetClassId: string | undefined,
  userRedemptionCount: number,
  userEmail: string,
  nowMs = Date.now()
): VoucherEvaluationResult {
  if (!voucher.active) {
    return { valid: false, error: 'This voucher is inactive.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (voucher.voucherType !== 'discount') {
    return { valid: false, error: 'This is an Access Voucher. Redeem it on the Redeem Voucher page.', discountAmount: 0, finalAmount: originalPrice };
  }
  const startMs = Date.parse(voucher.startDate);
  const expiryMs = Date.parse(voucher.expiryDate);
  if (!Number.isNaN(startMs) && nowMs < startMs) {
    return { valid: false, error: 'This voucher is not active yet.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (!Number.isNaN(expiryMs) && nowMs > expiryMs) {
    return { valid: false, error: 'This voucher has expired.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (voucher.currentUsage >= voucher.maxRedemptions) {
    return { valid: false, error: 'This voucher has reached its maximum total redemptions.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (userRedemptionCount >= voucher.maxPerUser) {
    return { valid: false, error: 'You have reached the per-user redemption limit for this voucher.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (voucher.allowedEmail && voucher.allowedEmail.trim().toLowerCase() !== userEmail.trim().toLowerCase()) {
    return { valid: false, error: 'This voucher is restricted to another account.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (voucher.accessScope === 'class' && (targetScope !== 'class' || (voucher.classId && voucher.classId !== targetClassId))) {
    return { valid: false, error: 'This voucher does not apply to the selected class plan.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (voucher.accessScope === 'full' && targetScope !== 'full') {
    return { valid: false, error: 'This voucher applies only to Full-Platform subscription plans.', discountAmount: 0, finalAmount: originalPrice };
  }
  if (typeof voucher.minOrderAmount === 'number' && originalPrice < voucher.minOrderAmount) {
    return { valid: false, error: `Minimum order amount of ৳${voucher.minOrderAmount} is required.`, discountAmount: 0, finalAmount: originalPrice };
  }

  let discount = 0;
  const val = voucher.discountValue ?? 0;
  if (voucher.discountType === 'percentage') {
    discount = Math.floor((originalPrice * val) / 100);
    if (typeof voucher.maxDiscountAmount === 'number' && voucher.maxDiscountAmount > 0) {
      discount = Math.min(discount, Math.floor(voucher.maxDiscountAmount));
    }
  } else {
    discount = Math.floor(val);
  }

  discount = Math.max(0, Math.min(originalPrice, discount));
  const finalAmount = Math.max(0, originalPrice - discount);
  return { valid: true, discountAmount: discount, finalAmount };
}

export function validateAccessVoucher(
  voucher: VoucherRecord,
  userRedemptionCount: number,
  userEmail: string,
  nowMs = Date.now()
): { valid: boolean; error?: string } {
  if (!voucher.active) return { valid: false, error: 'Voucher is inactive.' };
  if (voucher.voucherType !== 'access') return { valid: false, error: 'This is a Discount Voucher. Apply it when ordering a plan.' };
  const startMs = Date.parse(voucher.startDate);
  const expiryMs = Date.parse(voucher.expiryDate);
  if (!Number.isNaN(startMs) && nowMs < startMs) return { valid: false, error: 'Voucher is not active yet.' };
  if (!Number.isNaN(expiryMs) && nowMs > expiryMs) return { valid: false, error: 'Voucher has expired.' };
  if (voucher.currentUsage >= voucher.maxRedemptions) return { valid: false, error: 'Voucher redemption limit reached.' };
  if (userRedemptionCount >= voucher.maxPerUser) return { valid: false, error: 'You have already redeemed this voucher.' };
  if (voucher.allowedEmail && voucher.allowedEmail.trim().toLowerCase() !== userEmail.trim().toLowerCase()) {
    return { valid: false, error: 'This voucher is assigned to another email address.' };
  }
  return { valid: true };
}

export function calculateSubscriptionExpiry(startDateIso: string, durationMonths: number): string {
  const date = new Date(startDateIso);
  date.setMonth(date.getMonth() + Math.max(1, durationMonths));
  return date.toISOString();
}

export function generateOrderNumber(now = new Date(), randomHex?: string): string {
  const year = now.getUTCFullYear();
  const suffix = (randomHex ?? Math.random().toString(36).slice(2, 8)).toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 6);
  const tsPart = String(now.getTime()).slice(-4);
  return `ORD-${year}-${tsPart}${suffix}`;
}

export interface PreparedExamQuestion {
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
  // Included only in practice mode or after grading:
  correctIndex?: number;
  explanation?: string;
}

export function selectExamQuestions(
  allQuestions: Question[],
  config: ExamConfig,
  historyByQuestionId: Record<string, UserQuestionHistory>,
  rng: () => number = Math.random
): { questions: PreparedExamQuestion[]; sourceQuestions: Question[] } {
  let pool = allQuestions.filter((q) => q.status === 'active');

  if (config.customQuestionIds && config.customQuestionIds.length > 0) {
    const idSet = new Set(config.customQuestionIds);
    pool = pool.filter((q) => idSet.has(q.id));
  } else {
    if (config.classId) {
      pool = pool.filter((q) => q.classId === config.classId);
    }
    if (config.subjectId) {
      pool = pool.filter((q) => q.subjectId === config.subjectId);
    }
    if (config.chapterIds.length > 0) {
      const chSet = new Set(config.chapterIds);
      pool = pool.filter((q) => chSet.has(q.chapterId));
    }
  }

  if (config.difficulty !== 'All') {
    pool = pool.filter((q) => q.difficulty === config.difficulty);
  }

  pool = pool.filter((q) => {
    const h = historyByQuestionId[q.id];
    if (config.onlyWrongQuestions) {
      return Boolean(h && h.wrongAttempts > 0 && !h.mastered);
    }
    if (config.onlyUnanswered) {
      return !h;
    }
    if (config.excludeMastered && h?.mastered) {
      return false;
    }
    if (!config.includeAnswered && h) {
      return false;
    }
    return true;
  });

  // Deduplicate by question ID
  const seen = new Set<string>();
  const uniquePool: Question[] = [];
  for (const q of pool) {
    if (!seen.has(q.id)) {
      seen.add(q.id);
      uniquePool.push(q);
    }
  }

  const ordered = [...uniquePool];
  if (config.randomizeQuestions) {
    for (let i = ordered.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  }

  const limit = config.questionCount === 'ALL' ? ordered.length : Math.min(ordered.length, Math.max(1, config.questionCount));
  const selected = ordered.slice(0, limit);

  const prepared: PreparedExamQuestion[] = selected.map((q) => {
    const indices = q.options.map((_, idx) => idx);
    if (config.randomizeOptions) {
      for (let i = indices.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
    }
    const mappedOptions = indices.map((origIdx) => q.options[origIdx]);
    const mappedCorrectIndex = indices.indexOf(q.correctIndex);

    return {
      id: q.id,
      classId: q.classId,
      subjectId: q.subjectId,
      chapterId: q.chapterId,
      questionText: q.questionText,
      imageUrl: q.imageUrl,
      options: mappedOptions,
      originalOptionIndices: indices,
      difficulty: q.difficulty,
      marks: q.marks,
      negativeMarks: q.negativeMarks ?? 0,
      source: q.source,
      tags: q.tags,
      // Shield correct answer & explanation in Exam Mode!
      ...(config.mode === 'practice'
        ? { correctIndex: mappedCorrectIndex, explanation: q.explanation }
        : {}),
    };
  });

  return { questions: prepared, sourceQuestions: selected };
}

export interface GradedQuestionReview {
  questionId: string;
  chapterId: string;
  questionText: string;
  options: string[];
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  isUnanswered: boolean;
  explanation: string;
  difficulty: Question['difficulty'];
  marksEarned: number;
}

export interface ExamGradingResult {
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  score: number;
  maxScore: number;
  accuracyPercentage: number;
  timeSpentSeconds: number;
  avgSecondsPerQuestion: number;
  chapterBreakdown: Array<{ chapterId: string; total: number; correct: number; accuracy: number }>;
  reviews: GradedQuestionReview[];
}

export function gradeExamSubmission(
  questions: Question[],
  optionOrderMap: Record<string, number[]>,
  selectedDisplayIndexMap: Record<string, number>,
  timeSpentSeconds: number
): ExamGradingResult {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let score = 0;
  let maxScore = 0;

  const chapterMap = new Map<string, { total: number; correct: number }>();
  const reviews: GradedQuestionReview[] = [];

  for (const q of questions) {
    maxScore += q.marks;
    const order = optionOrderMap[q.id] ?? q.options.map((_, i) => i);
    const displayOptions = order.map((origIdx) => q.options[origIdx]);
    const correctDisplayIndex = order.indexOf(q.correctIndex);
    const selectedDisplayIndex = selectedDisplayIndexMap[q.id];
    const isUnanswered = selectedDisplayIndex === undefined || selectedDisplayIndex === null || selectedDisplayIndex < 0;
    const isCorrect = !isUnanswered && selectedDisplayIndex === correctDisplayIndex;

    let marksEarned = 0;
    if (isUnanswered) {
      unansweredCount += 1;
    } else if (isCorrect) {
      correctCount += 1;
      marksEarned = q.marks;
      score += q.marks;
    } else {
      incorrectCount += 1;
      const neg = q.negativeMarks ?? 0;
      marksEarned = -neg;
      score -= neg;
    }

    const chStat = chapterMap.get(q.chapterId) ?? { total: 0, correct: 0 };
    chStat.total += 1;
    if (isCorrect) chStat.correct += 1;
    chapterMap.set(q.chapterId, chStat);

    reviews.push({
      questionId: q.id,
      chapterId: q.chapterId,
      questionText: q.questionText,
      options: displayOptions,
      selectedIndex: isUnanswered ? -1 : selectedDisplayIndex,
      correctIndex: correctDisplayIndex,
      isCorrect,
      isUnanswered,
      explanation: q.explanation,
      difficulty: q.difficulty,
      marksEarned,
    });
  }

  const totalQuestions = questions.length;
  const accuracyPercentage = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const avgSecondsPerQuestion = totalQuestions > 0 ? Math.round(timeSpentSeconds / totalQuestions) : 0;

  const chapterBreakdown = Array.from(chapterMap.entries()).map(([chapterId, stat]) => ({
    chapterId,
    total: stat.total,
    correct: stat.correct,
    accuracy: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
  }));

  return {
    totalQuestions,
    correctCount,
    incorrectCount,
    unansweredCount,
    score: Number(score.toFixed(2)),
    maxScore: Number(maxScore.toFixed(2)),
    accuracyPercentage,
    timeSpentSeconds,
    avgSecondsPerQuestion,
    chapterBreakdown,
    reviews,
  };
}

export interface BulkImportValidationResult {
  validItems: Array<{
    questionText: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    difficulty: Question['difficulty'];
    tags: string[];
    source: string;
    marks: number;
    negativeMarks: number;
  }>;
  duplicates: Array<{ index: number; questionText: string }>;
  invalid: Array<{ index: number; reason: string }>;
}

export function validateBulkJsonQuestions(
  parsed: unknown,
  existingQuestionTexts: string[]
): BulkImportValidationResult {
  const result: BulkImportValidationResult = {
    validItems: [],
    duplicates: [],
    invalid: [],
  };

  if (!Array.isArray(parsed)) {
    result.invalid.push({ index: 0, reason: 'Root JSON structure must be an array of question objects.' });
    return result;
  }

  const existingNormalized = new Set(existingQuestionTexts.map((t) => t.trim().toLowerCase()));
  const seenInBatch = new Set<string>();

  parsed.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      result.invalid.push({ index: idx, reason: 'Item must be an object.' });
      return;
    }
    const item = raw as Record<string, unknown>;
    const qText = typeof item.questionText === 'string' ? item.questionText.trim() : '';
    const options = Array.isArray(item.options) ? item.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).map((o) => o.trim()) : [];
    const correctIndex = typeof item.correctIndex === 'number' ? item.correctIndex : -1;
    const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : '';
    const difficulty = item.difficulty === 'Easy' || item.difficulty === 'Medium' || item.difficulty === 'Hard' ? item.difficulty : 'Medium';

    if (!qText || qText.length > 2000) {
      result.invalid.push({ index: idx, reason: 'Missing or overly long questionText (1–2000 chars).' });
      return;
    }
    if (options.length < 2 || options.length > 6) {
      result.invalid.push({ index: idx, reason: 'Must contain between 2 and 6 non-empty string options.' });
      return;
    }
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
      result.invalid.push({ index: idx, reason: `Invalid correctIndex (${String(item.correctIndex)}) for ${options.length} options.` });
      return;
    }

    const normalized = qText.toLowerCase();
    if (existingNormalized.has(normalized) || seenInBatch.has(normalized)) {
      result.duplicates.push({ index: idx, questionText: qText });
      return;
    }
    seenInBatch.add(normalized);

    result.validItems.push({
      questionText: qText,
      options,
      correctIndex,
      explanation: explanation || 'Explanation provided in curriculum notes.',
      difficulty,
      tags: Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string').slice(0, 10) : [],
      source: typeof item.source === 'string' ? item.source.slice(0, 256) : 'Bulk JSON Import',
      marks: typeof item.marks === 'number' && item.marks > 0 ? item.marks : 1,
      negativeMarks: typeof item.negativeMarks === 'number' && item.negativeMarks >= 0 ? item.negativeMarks : 0,
    });
  });

  return result;
}

export function formatMathExpression(input: string): string {
  const superscripts: Record<string, string> = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
    '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
    '+': '⁺', '-': '⁻', 'n': 'ⁿ', 'x': 'ˣ', '(': '⁽', ')': '⁾',
  };
  const subscripts: Record<string, string> = {
    '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
    '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
    '+': '₊', '-': '₋', 'n': 'ₙ', 'x': 'ₓ', 'e': 'ₑ', 'a': 'ₐ',
  };

  const toSup = (str: string) =>
    str.split('').map((ch) => superscripts[ch] ?? ch).join('');
  const toSub = (str: string) =>
    str.split('').map((ch) => subscripts[ch] ?? ch).join('');

  let out = input
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
    .replace(/\\log_\{([^}]+)\}/g, (_, base: string) => `log${toSub(base)}`)
    .replace(/\\log_([0-9a-zA-Z])/g, (_, base: string) => `log${toSub(base)}`)
    .replace(/\\(log|ln|sin|cos|tan|sec|csc|cot|lim)/g, '$1')
    .replace(/\\pi/g, 'π')
    .replace(/\\theta/g, 'θ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\infty/g, '∞')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\leq|\\le\b/g, '≤')
    .replace(/\\geq|\\ge\b/g, '≥')
    .replace(/\\neq|\\ne\b/g, '≠')
    .replace(/\\rightarrow/g, '→')
    .replace(/\\rightleftharpoons/g, '⇌');

  out = out.replace(/\^\{([^}]+)\}/g, (_, grp: string) => toSup(grp));
  out = out.replace(/_\{([^}]+)\}/g, (_, grp: string) => toSub(grp));
  out = out.replace(/\^([0-9+\-nx])/g, (_, ch: string) => superscripts[ch] ?? `^${ch}`);
  out = out.replace(/_([0-9])/g, (_, ch: string) => subscripts[ch] ?? `_${ch}`);
  return out;
}
