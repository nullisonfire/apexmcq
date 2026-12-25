# Security Specification (`security_spec.md`)

## 1. Data Invariants

1. **Root & Admin Role Integrity**: Only the bootstrapped Root User (`jennystarling96@gmail.com` with `email_verified == true`) or a user whose `/user_roles/$(request.auth.uid)` document has `role == 'root'` is recognized as Root. Ordinary users and Admins cannot create or modify `/user_roles/{userId}` or `/admin_permissions/{userId}`.
2. **PII Isolation**: `/users/{userId}` documents contain PII (`email`, `displayName`). Read access (`get` and `list`) is strictly confined to the document owner (`request.auth.uid == userId` or `resource.data.uid == request.auth.uid`) or an authorized Admin/Root. Blanket `isSignedIn()` reads on `/users` are strictly prohibited.
3. **Order & Payment Integrity**: An Order (`/orders/{orderId}`) or Payment (`/payments/{paymentId}`) can only be created by its authenticated owner (`incoming().userId == request.auth.uid`) with `email_verified == true`. Students cannot transition an order's `status` to `'paid'` or a payment's `status` to `'approved'`. Only an Admin/Root can approve or reject payments.
4. **Subscription Entitlement Guard**: Students cannot create or modify `/subscriptions/{subId}` directly except during a verified Access Voucher redemption or Root/Admin grant.
5. **Audit Log Tamper-Resistance**: `/audit_logs/{logId}` entries are append-only (`allow update, delete: if false;`) and readable strictly by Root or authorized Admins.
6. **Temporal & Schema Integrity**: Every string field enforces strict `.size()` bounds matching `firebase-blueprint.json`, every ID matches `^[a-zA-Z0-9_\-]+$`, and every write validates `createdAt == request.time` / `updatedAt == request.time`.

## 2. The "Dirty Dozen" Payloads

1. **Self-Privilege Escalation (Role Spoofing)**: Student writes `{ uid: "stu_1", email: "stu@test.com", role: "root", suspended: false }` to `/user_roles/stu_1`. -> `PERMISSION_DENIED`
2. **Unverified Root Email Spoof**: Attacker signs in with unverified `jennystarling96@gmail.com` (`email_verified: false`) and attempts to write to `/admin_permissions/adm_1`. -> `PERMISSION_DENIED`
3. **PII Blanket Read on `/users`**: Authenticated student `stu_1` calls `get(/users/stu_2)`. -> `PERMISSION_DENIED`
4. **Shadow Field Injection on `/users`**: Student `stu_1` updates `/users/stu_1` with `{ displayName: "Hacked", isRoot: true }`. -> `PERMISSION_DENIED`
5. **Self-Approving Payment**: Student `stu_1` updates `/payments/pay_1` setting `{ status: "approved" }`. -> `PERMISSION_DENIED`
6. **Negative Order Price Manipulation**: Student `stu_1` creates `/orders/ord_1` with `{ finalAmount: -500 }`. -> `PERMISSION_DENIED`
7. **ID Poisoning Attack**: User attempts to create `/favourites/bad$id!@#` with invalid characters. -> `PERMISSION_DENIED`
8. **1MB String Resource Exhaustion (Denial of Wallet)**: User submits a `questionReport` with a 50,000-character `suggestion` string (exceeding `maxLength: 1000`). -> `PERMISSION_DENIED`
9. **Audit Log Deletion / Tampering**: Admin attempts `delete(/audit_logs/log_1)` or `update(/audit_logs/log_1)`. -> `PERMISSION_DENIED`
10. **Cross-User Exam Attempt Scraping**: Student `stu_1` queries `/exam_attempts` without `where('userId', '==', 'stu_1')`. -> `PERMISSION_DENIED`
11. **Terminal State Unlocking**: Student attempts to modify `/exam_sessions/sess_1` after `status == 'submitted'`. -> `PERMISSION_DENIED`
12. **Client Timestamp Forgery**: Student creates `/orders/ord_1` with a past or future `createdAt` timestamp not equal to `request.time`. -> `PERMISSION_DENIED`
