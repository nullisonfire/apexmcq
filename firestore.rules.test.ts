import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesText = fs.readFileSync('./firestore.rules', 'utf8');
const storageRulesText = fs.readFileSync('./storage.rules', 'utf8');

test('Dirty Dozen 1: Self-Privilege Escalation (Role Spoofing) blocked by role check on /user_roles', () => {
  assert.ok(rulesText.includes("isOwner(userId) && incoming().role == 'student'"), 'Students can only self-register as student role');
  assert.ok(rulesText.includes('match /user_roles/{userId}'));
});

test('Dirty Dozen 2: Unverified Root Email Spoof blocked by email_verified == true in isSignedIn()', () => {
  assert.ok(rulesText.includes('request.auth != null && request.auth.token.email_verified == true'));
});

test('Dirty Dozen 3: PII Blanket Read on /users blocked by owner or admin check', () => {
  assert.ok(rulesText.includes('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());'));
  assert.ok(rulesText.includes('allow list: if isSignedIn() && (existing().uid == request.auth.uid || isAdmin());'));
});

test('Dirty Dozen 4: Shadow Field Injection on /users blocked by hasOnly() and affectedKeys().hasOnly()', () => {
  assert.ok(rulesText.includes("data.keys().hasOnly(['uid', 'email', 'displayName', 'photoURL', 'status'"));
  assert.ok(rulesText.includes("incoming().diff(existing()).affectedKeys().hasOnly(['displayName', 'photoURL'"));
});

test('Dirty Dozen 5: Self-Approving Payment blocked — only non-owner Admin or Root can update /payments/{paymentId}', () => {
  assert.ok(rulesText.includes("incoming().status == 'pending'"));
  assert.ok(rulesText.includes('(existing().userId != request.auth.uid || isRoot())'));
  assert.ok(rulesText.includes("incoming().diff(existing()).affectedKeys().hasOnly(['status', 'rejectionReason', 'internalNotes', 'reviewedBy', 'updatedAt'])"));
});

test('Dirty Dozen 6: Order Price & Discount Manipulation blocked by bounds in isValidOrder', () => {
  assert.ok(rulesText.includes('data.originalPrice is number && data.originalPrice >= 0'));
  assert.ok(rulesText.includes('data.discountAmount is number && data.discountAmount >= 0 && data.discountAmount <= data.originalPrice'));
  assert.ok(rulesText.includes('data.finalAmount is number && data.finalAmount >= 0 && data.finalAmount <= data.originalPrice'));
});

test('Dirty Dozen 7: ID Poisoning Attack blocked by regex guard in isValidId', () => {
  assert.ok(rulesText.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
});

test('Dirty Dozen 8: 1MB String Resource Exhaustion blocked by maxLength bounds on strings', () => {
  assert.ok(rulesText.includes('data.suggestion is string && data.suggestion.size() <= 1000'));
  assert.ok(rulesText.includes('data.questionText is string && data.questionText.size() >= 1 && data.questionText.size() <= 2000'));
});

test('Dirty Dozen 9: Audit Log Tampering & Student Forgery blocked by isAdmin() create + immutable update/delete', () => {
  const auditSection = rulesText.slice(rulesText.indexOf('match /audit_logs/{logId}'), rulesText.indexOf('match /backups/{backupId}'));
  assert.ok(auditSection.includes('allow create: if isValidId(logId) && isAdmin()'));
  assert.ok(auditSection.includes('allow update, delete: if false;'));
});

test('Dirty Dozen 10: Cross-User Exam Attempt Scraping blocked by existing().userId == request.auth.uid', () => {
  const attemptSection = rulesText.slice(rulesText.indexOf('match /exam_attempts/{attemptId}'), rulesText.indexOf('match /exam_answers/{answerId}'));
  assert.ok(attemptSection.includes('existing().userId == request.auth.uid || isAdmin()'));
});

test('Dirty Dozen 11: Terminal State Unlocking blocked on /exam_sessions once submitted', () => {
  const sessionSection = rulesText.slice(rulesText.indexOf('match /exam_sessions/{sessionId}'), rulesText.indexOf('match /exam_attempts/{attemptId}'));
  assert.ok(sessionSection.includes("existing().status == 'in_progress'"));
});

test('Dirty Dozen 12: Client Timestamp Forgery blocked by request.time temporal integrity checks', () => {
  assert.ok(rulesText.includes('incoming().createdAt == request.time'));
  assert.ok(rulesText.includes('incoming().updatedAt == request.time'));
});

test('Hardening 13: Bulk Voucher Enumeration Scraping blocked by request.query.limit <= 1 on /vouchers', () => {
  const voucherSection = rulesText.slice(rulesText.indexOf('match /vouchers/{voucherId}'), rulesText.indexOf('match /voucher_redemptions/{redemptionId}'));
  assert.ok(voucherSection.includes('allow list: if isAdmin() || (isSignedIn() && existing().active == true && request.query.limit <= 1);'));
});

test('Hardening 14: Cloud Storage rules enforce default deny, user-scoped receipts, MIME allowlist, and no SVG uploads', () => {
  assert.ok(storageRulesText.includes('allow read, write: if false;'));
  assert.ok(storageRulesText.includes("['image/png', 'image/jpeg', 'image/webp']"));
  assert.ok(storageRulesText.includes("['image/png', 'image/jpeg', 'image/webp', 'application/pdf']"));
  assert.ok(!storageRulesText.includes('image/svg+xml'));
  assert.ok(storageRulesText.includes('match /receipts/{userId}/{fileName}'));
  assert.ok(storageRulesText.includes('match /backups/{allPaths=**}'));
});


test('Discount voucher application requires a linked atomic order, voucher, redemption, and user counter update', () => {
  assert.ok(rulesText.includes('function isValidDiscountVoucherOrderUpdate(orderId)'));
  assert.ok(rulesText.includes('function isValidDiscountVoucherCounterUpdate(voucherId)'));
  assert.ok(rulesText.includes('function isValidVoucherUserUsageMutation(usageId)'));
  assert.ok(rulesText.includes('voucherAfter.currentUsage == voucherBefore.currentUsage + 1'));
  assert.ok(rulesText.includes('previousUsage + 1 == slot'));
  assert.ok(rulesText.includes('orderAfter.voucherRedemptionId == redemptionId'));
});

test('Students cannot create discounted orders or change order base prices directly', () => {
  assert.ok(rulesText.includes('isValidOrderPlanPricing(incoming())'));
  assert.ok(rulesText.includes('incoming().discountAmount == 0'));
  assert.ok(rulesText.includes("!('voucherRedemptionId' in incoming())"));
  const orderSection = rulesText.slice(rulesText.indexOf('match /orders/{orderId}'), rulesText.indexOf('match /payments/{paymentId}'));
  assert.ok(orderSection.includes('isValidDiscountVoucherOrderUpdate(orderId)'));
});
