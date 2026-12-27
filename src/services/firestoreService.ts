import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getSignedSecurityHeaders, validateUploadFile } from '../lib/deviceSecurity';
import { calculateVoucherDiscount, isSubscriptionActive } from '../utils/platformLogic';
import {
  SEED_ANNOUNCEMENTS,
  SEED_CHAPTERS,
  SEED_CLASSES,
  SEED_EMAIL_TEMPLATES,
  SEED_PAYMENT_ACCOUNTS,
  SEED_PLANS,
  SEED_POLICY,
  SEED_QUESTIONS,
  SEED_SETTINGS,
  SEED_SUBJECTS,
  SEED_VOUCHERS,
} from '../data/seedData';
import type {
  AcademicClass,
  AdminPermissionDoc,
  AnnouncementRecord,
  AuditLogRecord,
  BackupRecord,
  Chapter,
  EmailLogRecord,
  EmailTemplateRecord,
  ExamAnswerRecord,
  ExamAttempt,
  ExamSession,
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

function normalizeDoc<T>(data: DocumentData): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v instanceof Timestamp) {
      out[k] = v.toDate().toISOString();
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120) || `id-${Date.now()}`;
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}-${Date.now()}-${rand}`);
}

export async function getAuthHeaders(
  method = 'POST',
  apiPath = ''
): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  const deviceHeaders = apiPath ? await getSignedSecurityHeaders(method, apiPath) : {};
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...deviceHeaders,
  };
}

export async function fetchCollection<T>(
  colName: string,
  filters?: Array<[string, '==' | 'in', unknown]>,
  limitCount?: number
): Promise<T[]> {
  try {
    const colRef = collection(db, colName);
    const constraints: QueryConstraint[] = [];
    if (filters && filters.length > 0) {
      for (const [field, op, val] of filters) {
        constraints.push(where(field, op, val));
      }
    }
    if (typeof limitCount === 'number' && limitCount > 0) {
      constraints.push(limit(limitCount));
    }
    const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<T>(d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function fetchDocById<T>(colName: string, id: string): Promise<T | null> {
  try {
    const snap = await getDoc(doc(db, colName, id));
    if (!snap.exists()) return null;
    return normalizeDoc<T>(snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${colName}/${id}`);
  }
}

export async function createAuditLog(action: string, target: string, details: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const id = makeId('log');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      actorId: user.uid,
      actorEmail: user.email || 'unknown@apexmcq.edu',
      action: action.slice(0, 120),
      target: target.slice(0, 256),
      details: details.slice(0, 2000),
      ipMetadata: navigator.userAgent.slice(0, 250),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Audit log write skipped:', error);
  }
}

export async function createNotification(
  userId: string,
  title: string,
  message: string,
  category: NotificationRecord['category']
): Promise<void> {
  const id = makeId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      userId,
      title: title.slice(0, 160),
      message: message.slice(0, 1000),
      category,
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Notification write warning:', error);
  }
}

export async function ensureUserBootstrapped(firebaseUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}): Promise<{
  profile: UserProfile;
  roleDoc: UserRoleDoc;
  permissions: PermissionKey[];
}> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').toLowerCase();

  // Check server bootstrap root status
  let isBootstrappedRoot = email === 'jennystarling96@gmail.com';
  try {
    const headers = await getAuthHeaders('POST', '/api/auth/verify');
    const res = await fetch('/api/auth/verify', { method: 'POST', headers });
    if (res.ok) {
      const json = (await res.json()) as { isBootstrappedRoot?: boolean };
      if (typeof json.isBootstrappedRoot === 'boolean') {
        isBootstrappedRoot = json.isBootstrappedRoot;
      }
    }
  } catch {
    // Fallback to known bootstrapped email check
  }

  let profile = await fetchDocById<UserProfile>('users', uid);
  if (!profile) {
    const payload = {
      uid,
      email,
      displayName: (firebaseUser.displayName || email.split('@')[0] || 'Student').slice(0, 120),
      ...(firebaseUser.photoURL ? { photoURL: firebaseUser.photoURL.slice(0, 512) } : {}),
      status: 'active' as const,
      studyStreak: 1,
      totalExamsAttempted: 0,
      totalQuestionsAttempted: 0,
      totalCorrectAnswers: 0,
      totalIncorrectAnswers: 0,
      emailNotificationsEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', uid), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
    }
    profile = {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  let roleDoc = await fetchDocById<UserRoleDoc>('user_roles', uid);
  if (!roleDoc) {
    const assignedRole = isBootstrappedRoot ? ('root' as const) : ('student' as const);
    const payload = {
      uid,
      email,
      role: assignedRole,
      suspended: false,
      assignedBy: isBootstrappedRoot ? 'env-bootstrap' : 'self-registration',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'user_roles', uid), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `user_roles/${uid}`);
    }
    roleDoc = {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  let permissions: PermissionKey[] = [];
  if (roleDoc.role === 'admin') {
    const permDoc = await fetchDocById<AdminPermissionDoc>('admin_permissions', uid);
    permissions = permDoc?.permissions ?? [];
  }

  // If Root user signs in and Firestore has no classes yet, seed initial platform data cleanly
  if (roleDoc.role === 'root') {
    await seedInitialFirestoreIfEmpty(uid);
  }

  return { profile, roleDoc, permissions };
}

export async function seedInitialFirestoreIfEmpty(rootUid: string): Promise<boolean> {
  try {
    const existingClasses = await getDocs(collection(db, 'classes'));
    if (!existingClasses.empty) return false;

    const batch1 = writeBatch(db);
    for (const c of SEED_CLASSES) {
      batch1.set(doc(db, 'classes', c.id), { ...c, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const s of SEED_SUBJECTS) {
      batch1.set(doc(db, 'subjects', s.id), { ...s, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const ch of SEED_CHAPTERS) {
      batch1.set(doc(db, 'chapters', ch.id), { ...ch, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    await batch1.commit();

    const batch2 = writeBatch(db);
    for (const q of SEED_QUESTIONS) {
      batch2.set(doc(db, 'questions', q.id), {
        ...q,
        creatorId: rootUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const p of SEED_PLANS) {
      batch2.set(doc(db, 'subscription_plans', p.id), { ...p, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const pa of SEED_PAYMENT_ACCOUNTS) {
      batch2.set(doc(db, 'payment_accounts', pa.id), { ...pa, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const v of SEED_VOUCHERS) {
      batch2.set(doc(db, 'vouchers', v.id), { ...v, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const a of SEED_ANNOUNCEMENTS) {
      batch2.set(doc(db, 'announcements', a.id), { ...a, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const t of SEED_EMAIL_TEMPLATES) {
      batch2.set(doc(db, 'email_templates', t.id), { ...t, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    batch2.set(doc(db, 'system_settings', 'global'), {
      ...SEED_SETTINGS,
      updatedBy: rootUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'policy_versions', 'current'), {
      ...SEED_POLICY,
      updatedBy: rootUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch2.commit();
    return true;
  } catch (error) {
    console.warn('Initial Firestore seed warning:', error);
    return false;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageForAttachment(file: File, maxDimension = 1280): Promise<{ dataUrl: string; contentType: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });
    const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas compression unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of [0.8, 0.68, 0.54, 0.42]) {
      const candidate = canvas.toDataURL('image/jpeg', quality);
      if (candidate.length <= 680_000) {
        return { dataUrl: candidate, contentType: 'image/jpeg' };
      }
    }
    throw new Error('Image is too large even after compression. Please choose a smaller screenshot.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function resolveAttachmentUrl(rawUrl: string): Promise<string> {
  if (!rawUrl) return '';
  if (!rawUrl.startsWith('attachment://')) return rawUrl;
  const attachmentId = rawUrl.slice('attachment://'.length).trim();
  if (!attachmentId) return '';
  const snap = await getDoc(doc(db, 'payment_attachments', attachmentId));
  if (!snap.exists()) {
    throw new Error('Attachment record could not be found.');
  }
  const data = snap.data() as { dataUrl?: string };
  if (!data.dataUrl) {
    throw new Error('Attachment data is unavailable.');
  }
  return data.dataUrl;
}

export async function uploadReceiptOrImage(file: File, folder: 'receipts' | 'questions' | 'avatars'): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required to upload files.');
  }
  // Inspect magic bytes and strict per-folder size limits before uploading
  const validated = await validateUploadFile(file, folder);
  const rawDataUrl = await readFileAsDataUrl(file);

  const token = await user.getIdToken();
  const signedHeaders = await getSignedSecurityHeaders('POST', '/api/uploads/file');
  const res = await fetch('/api/uploads/file', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...signedHeaders,
    },
    body: JSON.stringify({
      folder,
      dataBase64: rawDataUrl,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    uploaded?: boolean;
    downloadUrl?: string;
    storageUnavailable?: boolean;
    error?: string;
    reason?: string;
  };

  if (!res.ok) {
    throw new Error(payload.error || `File upload failed (HTTP ${res.status}).`);
  }

  if (payload.uploaded && payload.downloadUrl) {
    return payload.downloadUrl;
  }

  // Fallback when Firebase Cloud Storage bucket is not provisioned yet on the project:
  // Store a compressed, RBAC-protected attachment in Firestore `payment_attachments` so zero CORS errors occur.
  if (payload.storageUnavailable) {
    let attachmentDataUrl = rawDataUrl;
    let attachmentContentType: string = validated.contentType;

    if (validated.contentType.startsWith('image/')) {
      if (attachmentDataUrl.length > 680_000) {
        const compressed = await compressImageForAttachment(file);
        attachmentDataUrl = compressed.dataUrl;
        attachmentContentType = compressed.contentType;
      }
    } else if (attachmentDataUrl.length > 680_000) {
      throw new Error(
        'PDF receipt exceeds the fallback limit (500 KB). Please upload a PNG/JPEG screenshot of your payment receipt.'
      );
    }

    const attachmentId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    await setDoc(doc(db, 'payment_attachments', attachmentId), {
      id: attachmentId,
      userId: user.uid,
      folder,
      contentType: attachmentContentType,
      dataUrl: attachmentDataUrl,
      sizeBytes: attachmentDataUrl.length,
      createdAt: serverTimestamp(),
    });
    return `attachment://${attachmentId}`;
  }

  throw new Error(payload.error || payload.reason || 'Receipt upload failed. Please retry.');
}

const APPEND_ONLY_COLLECTIONS = new Set([
  'backups',
  'email_logs',
  'audit_logs',
  'question_imports',
  'voucher_redemptions',
  'exam_attempts',
  'exam_answers',
]);

export async function saveEntityDoc(colName: string, id: string, data: Record<string, unknown>, isNew: boolean): Promise<void> {
  const cleanData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) cleanData[k] = v;
  }
  const isAppendOnly = APPEND_ONLY_COLLECTIONS.has(colName);
  try {
    if (isNew) {
      await setDoc(doc(db, colName, id), {
        ...cleanData,
        createdAt: serverTimestamp(),
        ...(isAppendOnly ? {} : { updatedAt: serverTimestamp() }),
      });
    } else {
      await updateDoc(doc(db, colName, id), {
        ...cleanData,
        ...(isAppendOnly ? {} : { updatedAt: serverTimestamp() }),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `${colName}/${id}`);
  }
}

export async function upsertEntityDoc(
  colName: string,
  id: string,
  createData: Record<string, unknown>,
  updateData: Record<string, unknown>
): Promise<void> {
  const docRef = doc(db, colName, id);
  const existingSnap = await getDoc(docRef);
  if (existingSnap.exists()) {
    await saveEntityDoc(colName, id, updateData, false);
  } else {
    await saveEntityDoc(colName, id, createData, true);
  }
}

export async function removeEntityDoc(colName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}/${id}`);
  }
}

export async function applyDiscountVoucherAtomic(params: {
  orderId: string;
  voucherCode: string;
}): Promise<{
  originalPrice: number;
  discountAmount: number;
  finalAmount: number;
  voucherCode: string;
  voucherId: string;
  voucherRedemptionNumber: number;
  voucherRedemptionId: string;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in before applying a voucher.');
  const cleanCode = params.voucherCode.trim().toUpperCase();
  if (!cleanCode || cleanCode.length > 64) throw new Error('Enter a valid voucher code.');

  const voucherQuery = await getDocs(query(
    collection(db, 'vouchers'),
    where('code', '==', cleanCode),
    where('active', '==', true),
    limit(1)
  ));
  if (voucherQuery.empty) throw new Error('This voucher code was not found or is inactive.');

  const voucherRef = doc(db, 'vouchers', voucherQuery.docs[0].id);
  const orderRef = doc(db, 'orders', params.orderId);
  const usageId = `${voucherQuery.docs[0].id}_${user.uid}`;
  const usageRef = doc(db, 'voucher_user_usage', usageId);

  return runTransaction(db, async (transaction) => {
    const [orderSnap, voucherSnap, usageSnap] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(voucherRef),
      transaction.get(usageRef),
    ]);
    if (!orderSnap.exists()) throw new Error('Order not found.');
    if (!voucherSnap.exists()) throw new Error('This voucher is no longer available.');

    const order = normalizeDoc<OrderRecord>(orderSnap.data());
    const voucher = normalizeDoc<VoucherRecord>(voucherSnap.data());
    if (order.userId !== user.uid) throw new Error('You are not allowed to update this order.');
    if (order.status !== 'pending_payment') {
      throw new Error('Voucher codes can only be applied before payment is submitted.');
    }
    if (order.voucherCode || order.voucherId) {
      if (order.voucherCode === cleanCode && order.voucherId === voucher.id && order.voucherRedemptionId) {
        return {
          originalPrice: order.originalPrice,
          discountAmount: order.discountAmount,
          finalAmount: order.finalAmount,
          voucherCode: cleanCode,
          voucherId: voucher.id,
          voucherRedemptionNumber: order.voucherRedemptionNumber || 1,
          voucherRedemptionId: order.voucherRedemptionId,
        };
      }
      throw new Error('A voucher has already been applied to this order.');
    }
    if (voucher.code !== cleanCode || !voucher.active) {
      throw new Error('This voucher code changed or is no longer active. Please try again.');
    }
    if (voucher.voucherType !== 'discount') {
      throw new Error('This is an Access Voucher. Redeem it on the Redeem Voucher page.');
    }
    if (
      typeof voucher.startAtMs !== 'number' ||
      typeof voucher.expiryAtMs !== 'number' ||
      voucher.startAtMs > Date.now() ||
      voucher.expiryAtMs < Date.now()
    ) {
      throw new Error('This voucher is not currently within its valid date range. Please contact support if it should be active.');
    }

    const previousUsage = usageSnap.exists() ? Number(usageSnap.data().count || 0) : 0;
    const redemptionNumber = previousUsage + 1;
    const evaluation = calculateVoucherDiscount(
      voucher,
      Number(order.originalPrice),
      order.accessScope,
      order.classId,
      previousUsage,
      user.email || ''
    );
    if (!evaluation.valid) throw new Error(evaluation.error || 'Voucher cannot be applied.');

    const redemptionId = makeId('vred');
    if (redemptionId.length > 128 || usageId.length > 128) {
      throw new Error('Voucher identifiers are too long to redeem safely. Please contact support.');
    }
    const redemptionRef = doc(db, 'voucher_redemptions', redemptionId);
    const now = serverTimestamp();

    transaction.update(orderRef, {
      discountAmount: evaluation.discountAmount,
      finalAmount: evaluation.finalAmount,
      voucherCode: voucher.code,
      voucherId: voucher.id,
      voucherRedemptionNumber: redemptionNumber,
      voucherRedemptionId: redemptionId,
      updatedAt: now,
    });
    transaction.update(voucherRef, {
      currentUsage: voucher.currentUsage + 1,
      lastRedemptionId: redemptionId,
      lastRedemptionUserId: user.uid,
      lastRedemptionOrderId: order.id,
      lastRedemptionNumber: redemptionNumber,
      updatedAt: now,
    });
    transaction.set(usageRef, {
      id: usageId,
      voucherId: voucher.id,
      userId: user.uid,
      count: redemptionNumber,
      ...(usageSnap.exists() ? {} : { createdAt: now }),
      updatedAt: now,
    }, { merge: true });
    transaction.set(redemptionRef, {
      id: redemptionId,
      voucherId: voucher.id,
      voucherCode: voucher.code,
      voucherType: 'discount',
      userId: user.uid,
      userEmail: user.email || '',
      orderId: order.id,
      redemptionNumber,
      createdAt: now,
    });

    return {
      originalPrice: order.originalPrice,
      discountAmount: evaluation.discountAmount,
      finalAmount: evaluation.finalAmount,
      voucherCode: voucher.code,
      voucherId: voucher.id,
      voucherRedemptionNumber: redemptionNumber,
      voucherRedemptionId: redemptionId,
    };
  });
}

export async function redeemAccessVoucherAtomic(params: {
  voucher: VoucherRecord;
  userId: string;
  userEmail: string;
  startDate: string;
  expiryDate: string;
}): Promise<SubscriptionRecord> {
  const subId = makeId('sub');
  const batch = writeBatch(db);

  batch.update(doc(db, 'vouchers', params.voucher.id), {
    currentUsage: params.voucher.currentUsage + 1,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'voucher_redemptions', subId), {
    id: subId,
    voucherId: params.voucher.id,
    voucherCode: params.voucher.code,
    voucherType: 'access',
    userId: params.userId,
    userEmail: params.userEmail,
    createdAt: serverTimestamp(),
  });

  const subPayload = {
    id: subId,
    userId: params.userId,
    userEmail: params.userEmail,
    planId: `voucher-${params.voucher.code}`,
    planName: `Access Voucher (${params.voucher.code})`,
    accessScope: params.voucher.accessScope,
    ...(params.voucher.classId ? { classId: params.voucher.classId } : {}),
    status: 'active' as const,
    startDate: params.startDate,
    expiryDate: params.expiryDate,
    orderId: `VCH-${params.voucher.code}`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'subscriptions', subId), subPayload);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${subId}`);
  }

  await createNotification(
    params.userId,
    'Access Voucher Activated',
    `Voucher ${params.voucher.code} granted ${params.voucher.accessScope === 'full' ? 'Full-Platform' : 'Class'} access until ${new Date(params.expiryDate).toLocaleDateString()}.`,
    'voucher'
  );

  return {
    ...subPayload,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function bulkCommitQuestions(
  questions: Array<Omit<Question, 'createdAt' | 'updatedAt'>>,
  importRecord: Omit<QuestionImportRecord, 'createdAt'>
): Promise<void> {
  const chunkSize = 400;
  try {
    for (let i = 0; i < questions.length; i += chunkSize) {
      const slice = questions.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const q of slice) {
        const clean: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(q)) {
          if (v !== undefined) clean[k] = v;
        }
        batch.set(doc(db, 'questions', q.id), {
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await setDoc(doc(db, 'question_imports', importRecord.id), {
      ...importRecord,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'questions');
  }
}

export async function loadPlatformPublicCatalog(): Promise<{
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  plans: SubscriptionPlan[];
  paymentAccounts: PaymentAccount[];
  announcements: AnnouncementRecord[];
  settings: SystemSettingRecord;
  policy: PolicyVersionRecord;
  freeQuestions: Question[];
}> {
  try {
    const [classes, subjects, chapters, plans, paymentAccounts, announcements, settingsDoc, policyDoc, freeQuestions] =
      await Promise.all([
        fetchCollection<AcademicClass>('classes', [['active', '==', true]]),
        fetchCollection<Subject>('subjects', [['active', '==', true]]),
        fetchCollection<Chapter>('chapters', [['active', '==', true]]),
        fetchCollection<SubscriptionPlan>('subscription_plans', [['active', '==', true]]),
        fetchCollection<PaymentAccount>('payment_accounts', [['active', '==', true]]),
        fetchCollection<AnnouncementRecord>('announcements', [['active', '==', true]]),
        fetchDocById<SystemSettingRecord>('system_settings', 'global'),
        fetchDocById<PolicyVersionRecord>('policy_versions', 'current'),
        fetchCollection<Question>('questions', [['accessScope', '==', 'free']]),
      ]);

    // If Firestore is brand new (before Root has signed in and seeded), fall back cleanly to deterministic seed catalog for browsing
    if (classes.length === 0) {
      return {
        classes: SEED_CLASSES,
        subjects: SEED_SUBJECTS,
        chapters: SEED_CHAPTERS,
        plans: SEED_PLANS,
        paymentAccounts: SEED_PAYMENT_ACCOUNTS,
        announcements: SEED_ANNOUNCEMENTS,
        settings: settingsDoc ?? SEED_SETTINGS,
        policy: policyDoc ?? SEED_POLICY,
        freeQuestions: SEED_QUESTIONS.filter((q) => q.accessScope === 'free'),
      };
    }

    return {
      classes: classes.sort((a, b) => a.displayOrder - b.displayOrder),
      subjects: subjects.sort((a, b) => a.displayOrder - b.displayOrder),
      chapters: chapters.sort((a, b) => a.displayOrder - b.displayOrder),
      plans: plans.sort((a, b) => a.displayOrder - b.displayOrder),
      paymentAccounts,
      announcements,
      settings: settingsDoc ?? SEED_SETTINGS,
      policy: policyDoc ?? SEED_POLICY,
      freeQuestions: freeQuestions.length > 0 ? freeQuestions : SEED_QUESTIONS.filter((q) => q.accessScope === 'free'),
    };
  } catch (error) {
    console.warn('Public catalog load fell back to seed catalog:', error);
    return {
      classes: SEED_CLASSES,
      subjects: SEED_SUBJECTS,
      chapters: SEED_CHAPTERS,
      plans: SEED_PLANS,
      paymentAccounts: SEED_PAYMENT_ACCOUNTS,
      announcements: SEED_ANNOUNCEMENTS,
      settings: SEED_SETTINGS,
      policy: SEED_POLICY,
      freeQuestions: SEED_QUESTIONS.filter((q) => q.accessScope === 'free'),
    };
  }
}

export async function loadStudentPersonalData(
  uid: string,
  options?: { role?: 'root' | 'admin' | 'student' }
): Promise<{
  subscriptions: SubscriptionRecord[];
  orders: OrderRecord[];
  payments: PaymentRecord[];
  attempts: ExamAttempt[];
  favourites: FavouriteQuestion[];
  questionHistory: UserQuestionHistory[];
  notifications: NotificationRecord[];
  policyAcceptance: PolicyAcceptanceRecord | null;
  allActiveQuestions: Question[];
}> {
  const [
    subscriptions,
    orders,
    payments,
    attempts,
    favourites,
    questionHistory,
    notifications,
    policyAcceptance,
  ] = await Promise.all([
    fetchCollection<SubscriptionRecord>('subscriptions', [['userId', '==', uid]]),
    fetchCollection<OrderRecord>('orders', [['userId', '==', uid]]),
    fetchCollection<PaymentRecord>('payments', [['userId', '==', uid]]),
    fetchCollection<ExamAttempt>('exam_attempts', [['userId', '==', uid]]),
    fetchCollection<FavouriteQuestion>('favourites', [['userId', '==', uid]]),
    fetchCollection<UserQuestionHistory>('user_question_history', [['userId', '==', uid]]),
    fetchCollection<NotificationRecord>('notifications', [['userId', '==', uid]]),
    fetchDocById<PolicyAcceptanceRecord>('policy_acceptances', uid),
  ]);

  // Entitlement-scoped question loading: never load unentitled paid class questions into student browser memory!
  const isStaff = options?.role === 'root' || options?.role === 'admin';
  const activeSubs = subscriptions.filter((s) => isSubscriptionActive(s));
  const hasFullAccess = isStaff || activeSubs.some((s) => s.accessScope === 'full');
  const entitledClassIds = new Set<string>(['free-exam']);
  for (const s of activeSubs) {
    if (s.accessScope === 'class' && s.classId) {
      entitledClassIds.add(s.classId);
    }
  }

  let entitledQuestions: Question[] = [];
  if (hasFullAccess) {
    entitledQuestions = await fetchCollection<Question>('questions', [['status', '==', 'active']]);
  } else {
    const classList = Array.from(entitledClassIds).slice(0, 10);
    const fetched = await Promise.all(
      classList.map((cid) =>
        fetchCollection<Question>('questions', [
          ['classId', '==', cid],
          ['status', '==', 'active'],
        ])
      )
    );
    const dedup = new Map<string, Question>();
    for (const batch of fetched) {
      for (const q of batch) dedup.set(q.id, q);
    }
    entitledQuestions = Array.from(dedup.values());
  }

  const fallbackQuestions = hasFullAccess
    ? SEED_QUESTIONS
    : SEED_QUESTIONS.filter((q) => q.accessScope === 'free' || entitledClassIds.has(q.classId));

  return {
    subscriptions,
    orders: orders.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    payments: payments.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    attempts: attempts.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    favourites,
    questionHistory,
    notifications: notifications.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    policyAcceptance,
    allActiveQuestions: entitledQuestions.length > 0 ? entitledQuestions : fallbackQuestions,
  };
}

export async function loadAdminOperationalData(isRootUser: boolean): Promise<{
  users: UserProfile[];
  userRoles: UserRoleDoc[];
  adminPermissions: AdminPermissionDoc[];
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  questions: Question[];
  imports: QuestionImportRecord[];
  reports: QuestionReport[];
  plans: SubscriptionPlan[];
  subscriptions: SubscriptionRecord[];
  orders: OrderRecord[];
  payments: PaymentRecord[];
  paymentAccounts: PaymentAccount[];
  vouchers: VoucherRecord[];
  voucherRedemptions: VoucherRedemption[];
  announcements: AnnouncementRecord[];
  emailLogs: EmailLogRecord[];
  emailTemplates: EmailTemplateRecord[];
  auditLogs: AuditLogRecord[];
  backups: BackupRecord[];
}> {
  const safeFetch = async <T,>(col: string): Promise<T[]> => {
    try {
      return await fetchCollection<T>(col);
    } catch (err) {
      console.warn(`Admin fetch skipped for ${col}:`, err);
      return [];
    }
  };

  const [
    users,
    userRoles,
    adminPermissions,
    classes,
    subjects,
    chapters,
    questions,
    imports,
    reports,
    plans,
    subscriptions,
    orders,
    payments,
    paymentAccounts,
    vouchers,
    voucherRedemptions,
    announcements,
    emailLogs,
    emailTemplates,
    auditLogs,
    backups,
  ] = await Promise.all([
    safeFetch<UserProfile>('users'),
    safeFetch<UserRoleDoc>('user_roles'),
    isRootUser ? safeFetch<AdminPermissionDoc>('admin_permissions') : Promise.resolve([]),
    safeFetch<AcademicClass>('classes'),
    safeFetch<Subject>('subjects'),
    safeFetch<Chapter>('chapters'),
    safeFetch<Question>('questions'),
    safeFetch<QuestionImportRecord>('question_imports'),
    safeFetch<QuestionReport>('question_reports'),
    safeFetch<SubscriptionPlan>('subscription_plans'),
    safeFetch<SubscriptionRecord>('subscriptions'),
    safeFetch<OrderRecord>('orders'),
    safeFetch<PaymentRecord>('payments'),
    safeFetch<PaymentAccount>('payment_accounts'),
    safeFetch<VoucherRecord>('vouchers'),
    safeFetch<VoucherRedemption>('voucher_redemptions'),
    safeFetch<AnnouncementRecord>('announcements'),
    safeFetch<EmailLogRecord>('email_logs'),
    safeFetch<EmailTemplateRecord>('email_templates'),
    safeFetch<AuditLogRecord>('audit_logs'),
    safeFetch<BackupRecord>('backups'),
  ]);

  return {
    users,
    userRoles,
    adminPermissions,
    classes: classes.sort((a, b) => a.displayOrder - b.displayOrder),
    subjects: subjects.sort((a, b) => a.displayOrder - b.displayOrder),
    chapters: chapters.sort((a, b) => a.displayOrder - b.displayOrder),
    questions,
    imports: imports.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    reports: reports.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    plans: plans.sort((a, b) => a.displayOrder - b.displayOrder),
    subscriptions: subscriptions.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    orders: orders.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    payments: payments.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    paymentAccounts,
    vouchers,
    voucherRedemptions: voucherRedemptions.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    announcements,
    emailLogs: emailLogs.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    emailTemplates,
    auditLogs: auditLogs.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    backups: backups.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
  };
}

export async function persistExamResult(params: {
  session: Omit<ExamSession, 'createdAt' | 'updatedAt'>;
  attempt: Omit<ExamAttempt, 'createdAt'>;
  answers: Array<Omit<ExamAnswerRecord, 'createdAt'>>;
  historyUpdates: Array<{
    question: Question;
    selectedIndex: number;
    isCorrect: boolean;
    existing?: UserQuestionHistory;
  }>;
  userProfile: UserProfile;
}): Promise<void> {
  const uid = auth.currentUser?.uid || params.attempt.userId;
  if (!uid || uid !== params.attempt.userId) {
    throw new Error('Authentication session mismatch while submitting examination.');
  }

  const safeNum = (v: unknown, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const clampStr = (v: unknown, max: number, fallback = ''): string =>
    typeof v === 'string' ? v.slice(0, max) : fallback;

  const MAX_EXAM_QUESTIONS = 2000;
  const BATCH_CHUNK_SIZE = 400;

  const sessionId = sanitizeId(params.session.id);
  const attemptId = sanitizeId(params.attempt.id);
  const safeQuestionIds = params.session.questionIds
    .map((qId) => clampStr(qId, 128))
    .filter(Boolean)
    .slice(0, MAX_EXAM_QUESTIONS);
  if (safeQuestionIds.length === 0) {
    throw new Error('Cannot save an exam submission with no questions.');
  }

  const sessionPayload = {
    id: sessionId,
    userId: uid,
    classId: clampStr(params.session.classId, 128, 'free-exam'),
    subjectId: clampStr(params.session.subjectId, 128, ''),
    title: clampStr(params.session.title, 200, 'MCQ Examination'),
    mode: params.session.mode === 'practice' ? ('practice' as const) : ('exam' as const),
    durationMinutes: Math.max(1, safeNum(params.session.durationMinutes, 15)),
    questionIds: safeQuestionIds,
    status: 'submitted' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const attemptPayload = {
    id: attemptId,
    sessionId,
    userId: uid,
    classId: clampStr(params.attempt.classId, 128, 'free-exam'),
    subjectId: clampStr(params.attempt.subjectId, 128, ''),
    title: clampStr(params.attempt.title, 200, 'MCQ Examination'),
    mode: params.attempt.mode === 'practice' ? ('practice' as const) : ('exam' as const),
    totalQuestions: Math.max(0, safeNum(params.attempt.totalQuestions, safeQuestionIds.length)),
    correctCount: Math.max(0, safeNum(params.attempt.correctCount, 0)),
    incorrectCount: Math.max(0, safeNum(params.attempt.incorrectCount, 0)),
    unansweredCount: Math.max(0, safeNum(params.attempt.unansweredCount, 0)),
    score: safeNum(params.attempt.score, 0),
    maxScore: Math.max(0, safeNum(params.attempt.maxScore, 0)),
    accuracyPercentage: Math.max(0, Math.min(100, safeNum(params.attempt.accuracyPercentage, 0))),
    timeSpentSeconds: Math.max(0, safeNum(params.attempt.timeSpentSeconds, 1)),
    createdAt: serverTimestamp(),
  };

  const safeAnswers = params.answers.slice(0, MAX_EXAM_QUESTIONS).map((ans) => ({
    id: sanitizeId(ans.id),
    attemptId,
    userId: uid,
    questionId: clampStr(ans.questionId, 128),
    selectedIndex: safeNum(ans.selectedIndex, -1),
    correctIndex: safeNum(ans.correctIndex, -1),
    isCorrect: Boolean(ans.isCorrect),
    createdAt: serverTimestamp(),
  }));

  // 1. Primary atomic commit: exam_sessions + exam_attempts + first chunk of exam_answers
  const firstAnswerChunk = safeAnswers.slice(0, BATCH_CHUNK_SIZE);
  const coreBatch = writeBatch(db);
  coreBatch.set(doc(db, 'exam_sessions', sessionId), sessionPayload);
  coreBatch.set(doc(db, 'exam_attempts', attemptId), attemptPayload);
  for (const ans of firstAnswerChunk) {
    coreBatch.set(doc(db, 'exam_answers', ans.id), ans);
  }

  try {
    await coreBatch.commit();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isPermissionError = message.includes('permission') || message.includes('PERMISSION_DENIED');
    // Retry without rewriting exam_sessions if this sessionId was already submitted previously
    if (isPermissionError) {
      try {
        const retryBatch = writeBatch(db);
        retryBatch.set(doc(db, 'exam_attempts', attemptId), attemptPayload);
        for (const ans of firstAnswerChunk) {
          retryBatch.set(doc(db, 'exam_answers', ans.id), ans);
        }
        await retryBatch.commit();
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.WRITE, `exam_attempts/${attemptId}`);
      }
    } else {
      handleFirestoreError(error, OperationType.WRITE, `exam_attempts/${attemptId}`);
    }
  }

  // Commit any remaining exam_answers in chunks under Firestore's 500-op batch limit
  for (let i = BATCH_CHUNK_SIZE; i < safeAnswers.length; i += BATCH_CHUNK_SIZE) {
    const extraBatch = writeBatch(db);
    for (const ans of safeAnswers.slice(i, i + BATCH_CHUNK_SIZE)) {
      extraBatch.set(doc(db, 'exam_answers', ans.id), ans);
    }
    try {
      await extraBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `exam_answers`);
    }
  }

  // 2. Sync user_question_history using authoritative live Firestore state so stale client state
  //    never triggers setDoc/update permission errors on already-existing history documents.
  const updates = params.historyUpdates.slice(0, MAX_EXAM_QUESTIONS);
  if (updates.length > 0) {
    const liveHistoryById = new Map<string, { wrongAttempts: number; correctAttempts: number }>();
    try {
      const liveSnap = await getDocs(
        query(collection(db, 'user_question_history'), where('userId', '==', uid))
      );
      for (const d of liveSnap.docs) {
        const data = d.data();
        liveHistoryById.set(d.id, {
          wrongAttempts: safeNum(data.wrongAttempts, 0),
          correctAttempts: safeNum(data.correctAttempts, 0),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'user_question_history');
    }

    // Deduplicate by sanitized document ID and accumulate deltas cleanly
    const grouped = new Map<
      string,
      {
        question: Question;
        lastSelectedIndex: number;
        lastIsCorrect: boolean;
        wrongDelta: number;
        correctDelta: number;
      }
    >();
    for (const item of updates) {
      const hId = sanitizeId(`${uid}_${item.question.id}`);
      const prev = grouped.get(hId);
      if (prev) {
        prev.lastSelectedIndex = safeNum(item.selectedIndex, -1);
        prev.lastIsCorrect = Boolean(item.isCorrect);
        prev.wrongDelta += item.isCorrect ? 0 : 1;
        prev.correctDelta += item.isCorrect ? 1 : 0;
      } else {
        grouped.set(hId, {
          question: item.question,
          lastSelectedIndex: safeNum(item.selectedIndex, -1),
          lastIsCorrect: Boolean(item.isCorrect),
          wrongDelta: item.isCorrect ? 0 : 1,
          correctDelta: item.isCorrect ? 1 : 0,
        });
      }
    }

    const entries = Array.from(grouped.entries());
    for (let i = 0; i < entries.length; i += BATCH_CHUNK_SIZE) {
      const histBatch = writeBatch(db);
      for (const [hId, entry] of entries.slice(i, i + BATCH_CHUNK_SIZE)) {
        const existing = liveHistoryById.get(hId);
        if (existing) {
          const nextWrong = existing.wrongAttempts + entry.wrongDelta;
          const nextCorrect = existing.correctAttempts + entry.correctDelta;
          histBatch.update(doc(db, 'user_question_history', hId), {
            lastSelectedIndex: entry.lastSelectedIndex,
            wrongAttempts: nextWrong,
            correctAttempts: nextCorrect,
            mastered: entry.lastIsCorrect && nextCorrect >= 1,
            updatedAt: serverTimestamp(),
          });
        } else {
          histBatch.set(doc(db, 'user_question_history', hId), {
            id: hId,
            userId: uid,
            questionId: clampStr(entry.question.id, 128),
            classId: clampStr(entry.question.classId, 128, 'free-exam'),
            subjectId: clampStr(entry.question.subjectId, 128, ''),
            chapterId: clampStr(entry.question.chapterId, 128, ''),
            lastSelectedIndex: entry.lastSelectedIndex,
            correctIndex: safeNum(entry.question.correctIndex, 0),
            wrongAttempts: entry.wrongDelta,
            correctAttempts: entry.correctDelta,
            mastered: entry.lastIsCorrect,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await histBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'user_question_history');
      }
    }
  }

  // 3. Atomically increment aggregate user exam statistics
  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      await updateDoc(userRef, {
        totalExamsAttempted: increment(1),
        totalQuestionsAttempted: increment(attemptPayload.totalQuestions),
        totalCorrectAnswers: increment(attemptPayload.correctCount),
        totalIncorrectAnswers: increment(attemptPayload.incorrectCount),
        studyStreak: Math.max(1, safeNum(params.userProfile.studyStreak, 1)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.warn('User profile stats update skipped:', error);
  }
}

export async function resetWholePlatformFirestore(params: {
  rootUid: string;
  rootEmail: string;
  reseedDefaults: boolean;
  onProgress?: (step: string) => void;
}): Promise<{ deletedDocs: number; reseeded: boolean }> {
  const { rootUid, rootEmail, reseedDefaults, onProgress } = params;

  const fullWipeCollections = [
    'classes',
    'subjects',
    'chapters',
    'questions',
    'question_imports',
    'question_reports',
    'subscription_plans',
    'subscriptions',
    'orders',
    'payments',
    'payment_accounts',
    'vouchers',
    'voucher_redemptions',
    'exam_sessions',
    'exam_attempts',
    'exam_answers',
    'favourites',
    'user_question_history',
    'announcements',
    'notifications',
    'email_logs',
    'email_templates',
    'backups',
    'policy_acceptances',
    'payment_attachments',
    'admin_permissions',
  ];

  let deletedDocs = 0;

  const deleteCollectionDocs = async (colName: string, preserveDocIds?: Set<string>) => {
    const snap = await getDocs(collection(db, colName));
    const refs = snap.docs
      .filter((d) => !preserveDocIds?.has(d.id))
      .map((d) => d.ref);
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const r of refs.slice(i, i + 400)) {
        batch.delete(r);
      }
      await batch.commit();
      deletedDocs += Math.min(400, refs.length - i);
    }
  };

  for (const colName of fullWipeCollections) {
    onProgress?.(`Clearing ${colName.replace(/_/g, ' ')}…`);
    try {
      await deleteCollectionDocs(colName);
    } catch (err) {
      console.warn(`Reset skip/warning on ${colName}:`, err);
    }
  }

  // Delete all non-root users and non-root role assignments while preserving active Root user
  const preserveRoot = new Set([rootUid]);
  onProgress?.('Removing non-root user profiles & roles…');
  await deleteCollectionDocs('users', preserveRoot).catch((err) =>
    console.warn('Reset warning on users:', err)
  );
  await deleteCollectionDocs('user_roles', preserveRoot).catch((err) =>
    console.warn('Reset warning on user_roles:', err)
  );

  // Reset Root user's own practice/exam statistics back to 0
  onProgress?.('Resetting Root profile counters & global settings…');
  try {
    const rootRef = doc(db, 'users', rootUid);
    const rootSnap = await getDoc(rootRef);
    if (rootSnap.exists()) {
      await updateDoc(rootRef, {
        studyStreak: 0,
        totalExamsAttempted: 0,
        totalQuestionsAttempted: 0,
        totalCorrectAnswers: 0,
        totalIncorrectAnswers: 0,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Reset warning on root stats:', err);
  }

  // Reset global settings & policy document cleanly back to defaults
  await upsertEntityDoc(
    'system_settings',
    'global',
    {
      ...SEED_SETTINGS,
      updatedBy: rootUid,
    },
    {
      platformName: SEED_SETTINGS.platformName,
      supportEmail: SEED_SETTINGS.supportEmail,
      maintenanceMode: false,
      maintenanceMessage: SEED_SETTINGS.maintenanceMessage,
      maintenanceEta: SEED_SETTINGS.maintenanceEta || '30 minutes',
      practiceModeEnabled: true,
      examModeEnabled: true,
      cacheVersion: 1,
      updatedBy: rootUid,
    }
  );

  await upsertEntityDoc(
    'policy_versions',
    'current',
    {
      ...SEED_POLICY,
      updatedBy: rootUid,
    },
    {
      version: SEED_POLICY.version,
      termsContent: SEED_POLICY.termsContent,
      privacyContent: SEED_POLICY.privacyContent,
      requireReacceptance: false,
      updatedBy: rootUid,
    }
  );

  let reseeded = false;
  if (reseedDefaults) {
    onProgress?.('Re-seeding fresh starter curriculum & default plans…');
    reseeded = await seedInitialFirestoreIfEmpty(rootUid);
  }

  onProgress?.('Recording immutable audit log entry…');
  await createAuditLog(
    'platform_full_reset',
    'global',
    `Root (${rootEmail}) wiped ${deletedDocs} Firestore documents (reseedDefaults=${reseedDefaults})`
  );

  return { deletedDocs, reseeded };
}

