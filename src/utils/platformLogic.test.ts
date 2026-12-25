import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSubscriptionExpiry,
  calculateVoucherDiscount,
  formatMathExpression,
  generateOrderNumber,
  gradeExamSubmission,
  hasClassAccess,
  hasPermission,
  selectExamQuestions,
  validateAccessVoucher,
  validateBulkJsonQuestions,
} from './platformLogic';
import type { Question, SubscriptionRecord, UserQuestionHistory, VoucherRecord } from '../types/platform';

const NOW = Date.parse('2026-11-25T10:00:00Z');
const FUTURE = '2027-06-01T00:00:00Z';
const PAST = '2026-01-01T00:00:00Z';

const sampleQuestions: Question[] = [
  {
    id: 'q1',
    classId: 'class-10',
    subjectId: 'sub-phy',
    chapterId: 'ch-1',
    questionText: 'What is Newton second law?',
    options: ['F = ma', 'E = mc^2', 'V = IR', 'P = VI'],
    correctIndex: 0,
    explanation: 'Force equals mass times acceleration.',
    difficulty: 'Easy',
    marks: 1,
    negativeMarks: 0.25,
    accessScope: 'class',
    status: 'active',
    creatorId: 'root',
    createdAt: PAST,
    updatedAt: PAST,
  },
  {
    id: 'q2',
    classId: 'class-10',
    subjectId: 'sub-phy',
    chapterId: 'ch-2',
    questionText: 'SI unit of resistance?',
    options: ['Volt', 'Ampere', 'Ohm', 'Watt'],
    correctIndex: 2,
    explanation: 'Ohm is the SI unit of electrical resistance.',
    difficulty: 'Medium',
    marks: 2,
    negativeMarks: 0.5,
    accessScope: 'class',
    status: 'active',
    creatorId: 'root',
    createdAt: PAST,
    updatedAt: PAST,
  },
];

test('RBAC: Root has all permissions, suspended admin has none, ordinary admin is granularly gated', () => {
  assert.equal(hasPermission('root', false, [], 'restore_backups'), true);
  assert.equal(hasPermission('admin', true, ['add_mcqs'], 'add_mcqs'), false);
  assert.equal(hasPermission('admin', false, ['add_mcqs', 'view_payments'], 'add_mcqs'), true);
  assert.equal(hasPermission('admin', false, ['add_mcqs', 'view_payments'], 'approve_payments'), false);
  assert.equal(hasPermission('student', false, ['add_mcqs'], 'add_mcqs'), false);
});

test('Subscription access: enforces Free Exam, class-specific isolation, full-platform access, and expiry', () => {
  const class10Sub: SubscriptionRecord = {
    id: 's1',
    userId: 'u1',
    planId: 'p1',
    planName: 'Class 10 Monthly',
    accessScope: 'class',
    classId: 'class-10',
    status: 'active',
    startDate: PAST,
    expiryDate: FUTURE,
    createdAt: PAST,
    updatedAt: PAST,
  };
  const expiredFull: SubscriptionRecord = {
    ...class10Sub,
    id: 's2',
    accessScope: 'full',
    classId: undefined,
    expiryDate: PAST,
  };
  const activeFull: SubscriptionRecord = {
    ...expiredFull,
    id: 's3',
    expiryDate: FUTURE,
  };

  assert.equal(hasClassAccess({ id: 'free-exam', isFree: true }, [], 'student', NOW).granted, true);
  assert.equal(hasClassAccess({ id: 'class-10', isFree: false }, [class10Sub], 'student', NOW).granted, true);
  assert.equal(hasClassAccess({ id: 'class-11', isFree: false }, [class10Sub], 'student', NOW).granted, false);
  assert.equal(hasClassAccess({ id: 'class-11', isFree: false }, [expiredFull], 'student', NOW).granted, false);
  assert.equal(hasClassAccess({ id: 'class-11', isFree: false }, [activeFull], 'student', NOW).granted, true);
});

test('Discount voucher: enforces percentage cap, never produces negative total, checks scope and limits', () => {
  const pctVoucher: VoucherRecord = {
    id: 'v1',
    code: 'APEX20',
    voucherType: 'discount',
    accessScope: 'full',
    discountType: 'percentage',
    discountValue: 20,
    maxDiscountAmount: 300,
    minOrderAmount: 500,
    maxRedemptions: 100,
    maxPerUser: 1,
    currentUsage: 10,
    startDate: PAST,
    expiryDate: FUTURE,
    active: true,
    createdAt: PAST,
    updatedAt: PAST,
  };

  const ok = calculateVoucherDiscount(pctVoucher, 2000, 'full', undefined, 0, 's@test.com', NOW);
  assert.equal(ok.valid, true);
  assert.equal(ok.discountAmount, 300);
  assert.equal(ok.finalAmount, 1700);

  const wrongScope = calculateVoucherDiscount(pctVoucher, 2000, 'class', 'class-10', 0, 's@test.com', NOW);
  assert.equal(wrongScope.valid, false);

  const fixedOverPrice: VoucherRecord = {
    ...pctVoucher,
    discountType: 'fixed',
    discountValue: 5000,
    maxDiscountAmount: undefined,
  };
  const clamped = calculateVoucherDiscount(fixedOverPrice, 1200, 'full', undefined, 0, 's@test.com', NOW);
  assert.equal(clamped.valid, true);
  assert.equal(clamped.finalAmount, 0);
});

test('Access voucher: validates active status, expiry, usage limits, and allowed email', () => {
  const accessVoucher: VoucherRecord = {
    id: 'va1',
    code: 'FREE1M',
    voucherType: 'access',
    accessScope: 'full',
    durationMonths: 1,
    maxRedemptions: 5,
    maxPerUser: 1,
    currentUsage: 2,
    startDate: PAST,
    expiryDate: FUTURE,
    active: true,
    allowedEmail: 'student@school.edu',
    createdAt: PAST,
    updatedAt: PAST,
  };

  assert.equal(validateAccessVoucher(accessVoucher, 0, 'student@school.edu', NOW).valid, true);
  assert.equal(validateAccessVoucher(accessVoucher, 1, 'student@school.edu', NOW).valid, false);
  assert.equal(validateAccessVoucher(accessVoucher, 0, 'other@school.edu', NOW).valid, false);
});

test('Exam selection shields answers in Exam Mode, respects wrong-question filter, and never duplicates', () => {
  const history: Record<string, UserQuestionHistory> = {
    q1: {
      id: 'h1',
      userId: 'u1',
      questionId: 'q1',
      classId: 'class-10',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      lastSelectedIndex: 1,
      correctIndex: 0,
      wrongAttempts: 1,
      correctAttempts: 0,
      mastered: false,
      createdAt: PAST,
      updatedAt: PAST,
    },
  };

  const examSet = selectExamQuestions(
    sampleQuestions,
    {
      classId: 'class-10',
      subjectId: 'sub-phy',
      chapterIds: [],
      questionCount: 50,
      durationMinutes: 20,
      mode: 'exam',
      difficulty: 'All',
      randomizeQuestions: false,
      randomizeOptions: false,
      includeAnswered: true,
      onlyWrongQuestions: false,
      excludeMastered: false,
      onlyUnanswered: false,
    },
    history
  );

  assert.equal(examSet.questions.length, 2);
  assert.equal(examSet.questions[0].correctIndex, undefined);
  assert.equal(examSet.questions[0].explanation, undefined);

  const wrongOnly = selectExamQuestions(
    sampleQuestions,
    {
      classId: 'class-10',
      subjectId: 'sub-phy',
      chapterIds: [],
      questionCount: 'ALL',
      durationMinutes: 10,
      mode: 'practice',
      difficulty: 'All',
      randomizeQuestions: false,
      randomizeOptions: false,
      includeAnswered: true,
      onlyWrongQuestions: true,
      excludeMastered: false,
      onlyUnanswered: false,
    },
    history
  );
  assert.equal(wrongOnly.questions.length, 1);
  assert.equal(wrongOnly.questions[0].id, 'q1');
  assert.equal(wrongOnly.questions[0].correctIndex, 0);
});

test('Exam grading computes marks, negative marks, accuracy, and chapter breakdown accurately', () => {
  const result = gradeExamSubmission(
    sampleQuestions,
    { q1: [0, 1, 2, 3], q2: [0, 1, 2, 3] },
    { q1: 0, q2: 1 },
    120
  );
  assert.equal(result.correctCount, 1);
  assert.equal(result.incorrectCount, 1);
  assert.equal(result.unansweredCount, 0);
  assert.equal(result.score, 0.5); // +1 for q1, -0.5 for q2
  assert.equal(result.maxScore, 3);
  assert.equal(result.accuracyPercentage, 50);
  assert.equal(result.chapterBreakdown.length, 2);
});

test('Bulk JSON validation detects valid items, duplicates, and malformed entries', () => {
  const report = validateBulkJsonQuestions(
    [
      { questionText: 'What is Newton second law?', options: ['A', 'B'], correctIndex: 0, explanation: 'dup' },
      { questionText: 'বাংলাদেশের রাজধানী কোনটি?', options: ['ঢাকা', 'চট্টগ্রাম', 'খুলনা', 'রাজশাহী'], correctIndex: 0, explanation: 'ঢাকা' },
      { questionText: 'Broken item', options: ['Only one'], correctIndex: 0 },
    ],
    ['What is Newton second law?']
  );

  assert.equal(report.duplicates.length, 1);
  assert.equal(report.validItems.length, 1);
  assert.equal(report.invalid.length, 1);
});

test('Utility helpers: order number, subscription expiry, and math formatter', () => {
  const ord = generateOrderNumber(new Date('2026-11-25T00:00:00Z'), 'AB12CD');
  assert.match(ord, /^ORD-2026-\d{4}AB12CD$/);

  const exp = calculateSubscriptionExpiry('2026-01-15T00:00:00.000Z', 6);
  assert.ok(exp.startsWith('2026-07-15'));

  assert.equal(formatMathExpression('H_2O + CO_2 \\rightarrow x^2 + \\sqrt{16}'), 'H₂O + CO₂ → x² + √(16)');
  assert.equal(
    formatMathExpression('Evaluate \\sqrt{144} + \\log_{10}(1000) - 2^3'),
    'Evaluate √(144) + log₁₀(1000) - 2³'
  );
});
