export type AccountRole = 'root' | 'admin' | 'student';
export type AccountStatus = 'active' | 'suspended' | 'banned' | 'revoked';
export type ClassCategory = 'Primary & Junior' | 'SSC' | 'HSC' | 'Free Exam';
export type QuestionDifficulty = 'Easy' | 'Medium' | 'Hard';
export type AccessScope = 'free' | 'class' | 'full';
export type SubscriptionScope = 'class' | 'full';
export type QuestionStatus = 'active' | 'draft' | 'archived';
export type OrderStatus = 'pending_payment' | 'pending_verification' | 'paid' | 'rejected' | 'cancelled';
export type PaymentMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Upay' | 'Bank Transfer';
export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export type SubscriptionStatus = 'active' | 'expired' | 'cancelled' | 'revoked' | 'pending_verification';
export type ExamMode = 'practice' | 'exam';

export type PermissionKey =
  | 'view_dashboard'
  | 'view_users'
  | 'manage_users'
  | 'revoke_user_access'
  | 'ban_users'
  | 'manage_classes'
  | 'manage_subjects'
  | 'manage_chapters'
  | 'add_mcqs'
  | 'edit_mcqs'
  | 'delete_mcqs'
  | 'import_json_questions'
  | 'use_ai_question_import'
  | 'approve_ai_imports'
  | 'view_payments'
  | 'approve_payments'
  | 'reject_payments'
  | 'manage_payment_instructions'
  | 'manage_subscription_plans'
  | 'create_vouchers'
  | 'manage_announcements'
  | 'send_emails'
  | 'clear_cache'
  | 'view_health_checks'
  | 'manage_maintenance_mode'
  | 'manage_backups'
  | 'restore_backups'
  | 'edit_policies'
  | 'manage_security'
  | 'manage_support';

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  group: 'Core' | 'Users' | 'Academic' | 'Monetization' | 'Operations';
  description: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  status: AccountStatus;
  studyStreak: number;
  totalExamsAttempted: number;
  totalQuestionsAttempted: number;
  totalCorrectAnswers: number;
  totalIncorrectAnswers: number;
  emailNotificationsEnabled: boolean;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserRoleDoc {
  uid: string;
  email: string;
  role: AccountRole;
  suspended: boolean;
  assignedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPermissionDoc {
  uid: string;
  email: string;
  permissions: PermissionKey[];
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicClass {
  id: string;
  name: string;
  category: ClassCategory;
  description: string;
  isFree: boolean;
  active: boolean;
  displayOrder: number;
  subjectCount?: number;
  questionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Subject {
  id: string;
  classId: string;
  name: string;
  description: string;
  icon?: string;
  displayOrder: number;
  active: boolean;
  chapterCount?: number;
  questionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  classId: string;
  subjectId: string;
  name: string;
  description: string;
  displayOrder: number;
  active: boolean;
  questionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Question {
  id: string;
  classId: string;
  subjectId: string;
  chapterId: string;
  questionText: string;
  imageUrl?: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  difficulty: QuestionDifficulty;
  tags?: string[];
  source?: string;
  marks: number;
  negativeMarks?: number;
  accessScope: AccessScope;
  status: QuestionStatus;
  creatorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionImportRecord {
  id: string;
  importType: 'json' | 'ai';
  fileName: string;
  importedBy: string;
  importedByEmail?: string;
  classId?: string;
  subjectId?: string;
  totalQuestions: number;
  successfulImports: number;
  failedImports: number;
  duplicateCount: number;
  createdAt: string;
}

export interface QuestionReport {
  id: string;
  questionId: string;
  userId: string;
  userEmail?: string;
  reason: string;
  suggestion?: string;
  status: 'pending' | 'resolved' | 'dismissed';
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  accessScope: SubscriptionScope;
  classId?: string;
  durationMonths: number;
  price: number;
  promotionalPrice?: number;
  description: string;
  active: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  userEmail?: string;
  planId: string;
  planName: string;
  accessScope: SubscriptionScope;
  classId?: string;
  status: SubscriptionStatus;
  startDate: string;
  expiryDate: string;
  orderId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderRecord {
  id: string;
  orderNo: string;
  userId: string;
  userEmail?: string;
  planId: string;
  planName: string;
  accessScope: SubscriptionScope;
  classId?: string;
  durationMonths: number;
  originalPrice: number;
  discountAmount: number;
  finalAmount: number;
  voucherCode?: string;
  voucherId?: string;
  voucherRedemptionNumber?: number;
  voucherRedemptionId?: string;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  orderNo: string;
  userId: string;
  userEmail?: string;
  paymentMethod: PaymentMethod;
  receivingAccountId: string;
  receivingAccountNumber?: string;
  senderAccountNumber: string;
  transactionId: string;
  bankName?: string;
  amountPaid: number;
  receiptUrl?: string;
  status: PaymentStatus;
  rejectionReason?: string;
  internalNotes?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentAccount {
  id: string;
  holderName: string;
  accountNumber: string;
  accountType: string;
  supportedMethods: PaymentMethod[];
  bankName?: string;
  branchName?: string;
  routingNumber?: string;
  instructions: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VoucherRecord {
  id: string;
  code: string;
  voucherType: 'access' | 'discount';
  accessScope: SubscriptionScope;
  classId?: string;
  durationMonths?: number;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  maxDiscountAmount?: number;
  minOrderAmount?: number;
  maxRedemptions: number;
  maxPerUser: number;
  currentUsage: number;
  startDate: string;
  expiryDate: string;
  startAtMs?: number;
  expiryAtMs?: number;
  lastRedemptionId?: string;
  lastRedemptionUserId?: string;
  lastRedemptionOrderId?: string;
  lastRedemptionNumber?: number;
  active: boolean;
  allowedEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoucherRedemption {
  id: string;
  voucherId: string;
  voucherCode: string;
  voucherType: 'access' | 'discount';
  userId: string;
  userEmail?: string;
  orderId?: string;
  redemptionNumber?: number;
  createdAt: string;
}

export interface ExamConfig {
  classId: string;
  subjectId: string;
  chapterIds: string[];
  questionCount: number | 'ALL';
  durationMinutes: number;
  mode: ExamMode;
  difficulty: 'All' | QuestionDifficulty;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  includeAnswered: boolean;
  onlyWrongQuestions: boolean;
  excludeMastered: boolean;
  onlyUnanswered: boolean;
  customQuestionIds?: string[];
  title?: string;
}

export interface ExamSession {
  id: string;
  userId: string;
  classId: string;
  subjectId: string;
  title: string;
  mode: ExamMode;
  durationMinutes: number;
  questionIds: string[];
  status: 'in_progress' | 'submitted';
  createdAt: string;
  updatedAt: string;
}

export interface ExamAttempt {
  id: string;
  sessionId: string;
  userId: string;
  classId: string;
  subjectId: string;
  title: string;
  mode: ExamMode;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  score: number;
  maxScore: number;
  accuracyPercentage: number;
  timeSpentSeconds: number;
  createdAt: string;
}

export interface ExamAnswerRecord {
  id: string;
  attemptId: string;
  userId: string;
  questionId: string;
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  createdAt: string;
}

export interface FavouriteQuestion {
  id: string;
  userId: string;
  questionId: string;
  classId: string;
  subjectId: string;
  chapterId: string;
  difficulty: string;
  personalNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserQuestionHistory {
  id: string;
  userId: string;
  questionId: string;
  classId: string;
  subjectId: string;
  chapterId: string;
  lastSelectedIndex: number;
  correctIndex: number;
  wrongAttempts: number;
  correctAttempts: number;
  mastered: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  description: string;
  targetScope: 'global' | 'class' | 'subscription' | 'user';
  targetId?: string;
  displayType: 'banner' | 'modal' | 'notification';
  important: boolean;
  active: boolean;
  startTime?: string;
  expiryTime?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: 'payment' | 'subscription' | 'voucher' | 'announcement' | 'policy' | 'system';
  read: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmailLogRecord {
  id: string;
  recipientGroup: string;
  recipientEmail: string;
  subject: string;
  body: string;
  status: 'sent' | 'queued' | 'failed';
  sentBy: string;
  createdAt: string;
}

export interface EmailTemplateRecord {
  id: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface SystemSettingRecord {
  id: string;
  platformName: string;
  supportEmail: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  maintenanceEta?: string;
  practiceModeEnabled: boolean;
  examModeEnabled: boolean;
  cacheVersion: number;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
  ipMetadata?: string;
  createdAt: string;
}

export interface BackupRecord {
  id: string;
  label: string;
  createdBy: string;
  createdByEmail?: string;
  sizeBytes: number;
  collectionsIncluded: string[];
  payloadJson: string;
  status: 'verified' | 'restored';
  createdAt: string;
}

export interface PolicyVersionRecord {
  id: string;
  version: string;
  termsContent: string;
  privacyContent: string;
  requireReacceptance: boolean;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyAcceptanceRecord {
  id: string;
  userId: string;
  userEmail?: string;
  policyVersion: string;
  createdAt: string;
  updatedAt: string;
}

export interface HealthServiceCheck {
  name: string;
  status: 'healthy' | 'degraded' | 'unavailable' | 'not_configured';
  latencyMs?: number;
  message: string;
  checkedAt: string;
}

export interface ExtractedAiQuestion {
  tempId: string;
  questionText: string;
  options: string[];
  correctIndex: number | null;
  explanation: string;
  difficulty: QuestionDifficulty;
  tags: string[];
  ambiguous: boolean;
  flagReason?: string;
  approved: boolean;
  isDuplicate?: boolean;
}
