import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp, type VerifiedTokenClaims } from './appFactory';
import { createSecurityStore } from './securityStore';
import type { Question, VoucherRecord } from '../src/types/platform';

interface TestDevice {
  deviceId: string;
  publicKeyJwk: JsonWebKey;
  privateKey: crypto.KeyObject;
}

function createTestDevice(prefix = 'dev'): TestDevice {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const publicKeyJwk = publicKey.export({ format: 'jwk' }) as JsonWebKey;
  const deviceId = `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
  return { deviceId, publicKeyJwk, privateKey };
}

function signDeviceRequest(
  device: TestDevice,
  sessionId: string,
  method: string,
  apiPath: string,
  tsOverride?: number
): Record<string, string> {
  const ts = String(tsOverride ?? Date.now());
  const cleanPath = apiPath.split('?')[0];
  const payload = `${ts}.${method.toUpperCase()}.${cleanPath}.${sessionId}`;
  const sig = crypto.sign('sha256', Buffer.from(payload, 'utf8'), {
    key: device.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return {
    'X-Apex-Session-Id': sessionId,
    'X-Apex-Device-Id': device.deviceId,
    'X-Apex-Sig-Ts': ts,
    'X-Apex-Device-Sig': sig.toString('base64'),
  };
}

const USERS: Record<string, VerifiedTokenClaims> = {
  'token-root': {
    uid: 'root-uid-1',
    email: 'root@apexmcq.edu',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-admin-sec': {
    uid: 'admin-sec-1',
    email: 'secadmin@apexmcq.edu',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-admin-limited': {
    uid: 'admin-lim-1',
    email: 'limited@apexmcq.edu',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-student-a': {
    uid: 'student-a-1',
    email: 'studenta@apexmcq.edu',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-student-b': {
    uid: 'student-b-2',
    email: 'studentb@apexmcq.edu',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-unverified': {
    uid: 'unverified-1',
    email: 'unverified@apexmcq.edu',
    emailVerified: false,
    signInProvider: 'google.com',
  },
};

const tokenVerifier = async (token: string): Promise<VerifiedTokenClaims | null> => {
  return USERS[token] || null;
};

interface TestHarness {
  baseUrl: string;
  server: http.Server;
  store: ReturnType<typeof createSecurityStore>;
  stateFile: string;
  close: () => Promise<void>;
}

async function startHarness(opts?: {
  trustedProxyHops?: number;
  sharedStateFile?: string;
  allowedOrigins?: string[];
}): Promise<TestHarness> {
  const stateFile =
    opts?.sharedStateFile ||
    path.join(os.tmpdir(), `apexmcq-sec-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
  const store = createSecurityStore({ filePath: stateFile });
  const { app } = createApp({
    securityStore: store,
    tokenVerifier,
    initialRootEmails: ['root@apexmcq.edu'],
    trustedProxyHops: opts?.trustedProxyHops ?? 1,
    allowedOrigins: opts?.allowedOrigins ?? ['https://trusted.apexmcq.edu'],
  });

  // Seed admin roles in store for deterministic RBAC tests
  store.mutate((s) => {
    s.roleDirectory['admin-sec-1'] = {
      role: 'admin',
      permissions: ['manage_security', 'use_ai_question_import', 'clear_cache', 'manage_backups'],
      suspended: false,
      updatedAt: new Date().toISOString(),
    };
    s.roleDirectory['admin-lim-1'] = {
      role: 'admin',
      permissions: ['view_analytics'],
      suspended: false,
      updatedAt: new Date().toISOString(),
    };
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    server,
    store,
    stateFile,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (!opts?.sharedStateFile && fs.existsSync(stateFile)) {
        try {
          fs.unlinkSync(stateFile);
        } catch {
          // ignore
        }
      }
    },
  };
}

async function apiJson(
  baseUrl: string,
  method: string,
  apiPath: string,
  opts?: {
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
  }
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    ...(opts?.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    ...(opts?.headers || {}),
  };
  const res = await fetch(`${baseUrl}${apiPath}`, {
    method,
    headers,
    body: opts?.rawBody ?? (opts?.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  return { status: res.status, headers: res.headers, data };
}

async function establishTestSession(
  baseUrl: string,
  token: string,
  device: TestDevice,
  extraHeaders?: Record<string, string>
): Promise<{ sessionId: string; status: number; data: Record<string, unknown> }> {
  const res = await apiJson(baseUrl, 'POST', '/api/security/session/establish', {
    token,
    headers: extraHeaders,
    body: {
      deviceId: device.deviceId,
      publicKeyJwk: device.publicKeyJwk,
      platform: 'Win32',
      language: 'en-US',
      timezone: 'Asia/Dhaka',
    },
  });
  return { sessionId: String(res.data.sessionId || ''), status: res.status, data: res.data };
}

function makeSampleQuestions(count = 5, scope: 'free' | 'class' = 'free'): Question[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `q-${idx + 1}`,
    classId: scope === 'free' ? 'free-exam' : 'class-10',
    subjectId: 'sub-phy',
    chapterId: `ch-${(idx % 3) + 1}`,
    questionText: `Sample Physics MCQ #${idx + 1}`,
    options: ['Option A', 'Option B', 'Option C', 'Option D'],
    correctIndex: idx % 4,
    explanation: `Detailed explanation #${idx + 1}`,
    difficulty: 'Medium',
    marks: 1,
    negativeMarks: 0.25,
    accessScope: scope,
    status: 'active',
    creatorId: 'root-uid-1',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }));
}

// ============================================================================
// 1. AUTHENTICATION, RBAC & IDOR SECURITY TESTS
// ============================================================================

test('Auth & RBAC: Rejects missing, invalid, and unverified tokens with 401', async () => {
  const h = await startHarness();
  try {
    const noAuth = await apiJson(h.baseUrl, 'POST', '/api/auth/verify');
    assert.equal(noAuth.status, 401);

    const badToken = await apiJson(h.baseUrl, 'POST', '/api/auth/verify', { token: 'forged-jwt' });
    assert.equal(badToken.status, 401);

    const unverified = await apiJson(h.baseUrl, 'POST', '/api/auth/verify', { token: 'token-unverified' });
    assert.equal(unverified.status, 401);
  } finally {
    await h.close();
  }
});

test('Auth & RBAC: Enforces student vs limited-admin vs security-admin vs root separation + IDOR exam grading protection', async () => {
  const h = await startHarness();
  try {
    // Student cannot call admin AI extraction or cache clear or root overview
    const stuCache = await apiJson(h.baseUrl, 'POST', '/api/cache/clear', {
      token: 'token-student-a',
      body: { scope: 'all' },
    });
    assert.equal(stuCache.status, 403);

    const stuRoot = await apiJson(h.baseUrl, 'GET', '/api/root/security/overview', {
      token: 'token-student-a',
    });
    assert.equal(stuRoot.status, 403);

    // Limited admin without clear_cache is denied
    const limCache = await apiJson(h.baseUrl, 'POST', '/api/cache/clear', {
      token: 'token-admin-limited',
      body: { scope: 'all' },
    });
    assert.equal(limCache.status, 403);

    // Admin with clear_cache is allowed, but still denied Root-only endpoints
    const secCache = await apiJson(h.baseUrl, 'POST', '/api/cache/clear', {
      token: 'token-admin-sec',
      body: { scope: 'questions' },
    });
    assert.equal(secCache.status, 200);

    const secRoot = await apiJson(h.baseUrl, 'GET', '/api/root/security/overview', {
      token: 'token-admin-sec',
    });
    assert.equal(secRoot.status, 403);

    // Root is allowed
    const rootOk = await apiJson(h.baseUrl, 'GET', '/api/root/security/overview', {
      token: 'token-root',
    });
    assert.equal(rootOk.status, 200);

    // Cross-user exam session IDOR check
    const qs = makeSampleQuestions(3, 'class');
    const created = await apiJson(h.baseUrl, 'POST', '/api/exams/session', {
      token: 'token-student-a',
      body: { classId: 'class-10', subjectId: 'sub-phy', mode: 'exam', questions: qs },
    });
    assert.equal(created.status, 201);
    const examSessionId = String(created.data.sessionId);

    // Student B attempting to grade Student A's exam session -> 403
    const crossGrade = await apiJson(h.baseUrl, 'POST', '/api/exams/grade', {
      token: 'token-student-b',
      body: { sessionId: examSessionId, selectedAnswers: { 'q-1': 0 }, timeSpentSeconds: 12 },
    });
    assert.equal(crossGrade.status, 403);
  } finally {
    await h.close();
  }
});

// ============================================================================
// 2. DISTRIBUTED RATE LIMITING, BURST, PROGRESSIVE COOLDOWN, CONCURRENCY & FAIL-CLOSED
// ============================================================================

test('Rate Limiting: Enforces 429, Retry-After, RateLimit headers, burst, progressive penalty, fail-closed 503, and 2-server shared store', async () => {
  const sharedFile = path.join(os.tmpdir(), `apexmcq-shared-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
  const h1 = await startHarness({ sharedStateFile: sharedFile });
  const h2 = await startHarness({ sharedStateFile: sharedFile });

  try {
    // Tighten financial policy for deterministic fast verification
    h1.store.mutate((s) => {
      s.config.ratePolicies.financial.maxRequestsPerIp = 4;
      s.config.ratePolicies.financial.maxRequestsPerUser = 4;
      s.config.ratePolicies.financial.burstLimit = 3;
      s.config.ratePolicies.financial.failClosed = true;
    });

    const ipHeaders = { 'X-Forwarded-For': '198.51.100.44' };
    // Send 2 requests to Server 1 and 1 to Server 2 (total 3 = burst limit)
    for (let i = 0; i < 2; i++) {
      const r = await apiJson(h1.baseUrl, 'POST', '/api/orders/calculate', {
        token: 'token-student-a',
        headers: ipHeaders,
        body: { planId: 'plan-full-1m', planPrice: 690 },
      });
      assert.equal(r.status, 200);
      assert.ok(r.headers.get('ratelimit-limit'));
      assert.ok(r.headers.get('ratelimit-remaining') !== null);
      assert.ok(r.headers.get('ratelimit-reset'));
    }

    const r3 = await apiJson(h2.baseUrl, 'POST', '/api/orders/calculate', {
      token: 'token-student-a',
      headers: ipHeaders,
      body: { planId: 'plan-full-1m', planPrice: 690 },
    });
    assert.equal(r3.status, 200);

    // 4th request hits Server 2 -> MUST see shared burst count from Server 1 + Server 2 and reject with 429!
    const r4 = await apiJson(h2.baseUrl, 'POST', '/api/orders/calculate', {
      token: 'token-student-a',
      headers: ipHeaders,
      body: { planId: 'plan-full-1m', planPrice: 690 },
    });
    assert.equal(r4.status, 429);
    assert.equal(r4.data.code, 'RATE_LIMITED');
    assert.ok(Number(r4.headers.get('retry-after')) >= 1);

    // Verify fail-closed 503 when shared store is unavailable on sensitive financial route
    h1.store.setSimulateFailure(true);
    const failClosed = await apiJson(h1.baseUrl, 'POST', '/api/orders/calculate', {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': '198.51.100.99' },
      body: { planId: 'plan-full-1m', planPrice: 690 },
    });
    assert.equal(failClosed.status, 503);
    assert.equal(failClosed.data.code, 'SECURITY_STORE_UNAVAILABLE');
    h1.store.setSimulateFailure(false);
  } finally {
    await h1.close();
    await h2.close();
    if (fs.existsSync(sharedFile)) fs.unlinkSync(sharedFile);
  }
});

// ============================================================================
// 3. ANTI-SCRAPING, EXAM ANSWER SHIELDING & FINANCIAL INTEGRITY
// ============================================================================

test('Anti-Scraping & Exam Integrity: Enforces page cap, Exam Mode answer shielding, and sequential/unauthorized probe blocking', async () => {
  const h = await startHarness();
  try {
    // Page size > 50 rejected
    const oversizedPage = await apiJson(h.baseUrl, 'POST', '/api/questions/query', {
      token: 'token-student-a',
      body: { classId: 'free-exam', limit: 200, questions: makeSampleQuestions(5, 'free') },
    });
    assert.equal(oversizedPage.status, 400);

    // Exam mode strictly omits correctIndex and explanation from response
    const examRes = await apiJson(h.baseUrl, 'POST', '/api/exams/session', {
      token: 'token-student-a',
      body: { classId: 'free-exam', subjectId: 'sub-phy', mode: 'exam', questions: makeSampleQuestions(4, 'free') },
    });
    assert.equal(examRes.status, 201);
    const prepared = examRes.data.preparedQuestions as Array<Record<string, unknown>>;
    assert.equal(prepared.length, 4);
    for (const q of prepared) {
      assert.equal('correctIndex' in q, false, 'Exam Mode must never expose correctIndex');
      assert.equal('explanation' in q, false, 'Exam Mode must never expose explanation');
    }

    // Repeated unauthorized paid-class probes trigger anti-scraping block (429 ANTI_SCRAPING_BLOCKED)
    let gotScrapingBlock = false;
    for (let i = 0; i < 12; i++) {
      const probe = await apiJson(h.baseUrl, 'POST', '/api/questions/query', {
        token: 'token-student-b',
        headers: { 'X-Forwarded-For': '203.0.113.55' },
        body: {
          classId: 'class-12',
          limit: 5,
          entitledClassIds: [],
          probedQuestionIds: [`q-${i * 5 + 1}`, `q-${i * 5 + 2}`, `q-${i * 5 + 3}`],
        },
      });
      if (probe.status === 429 && probe.data.code === 'ANTI_SCRAPING_BLOCKED') {
        gotScrapingBlock = true;
        break;
      }
      assert.equal(probe.status, 403);
    }
    assert.equal(gotScrapingBlock, true, 'Repeated unauthorized probes should trigger anti-scraping throttle');
  } finally {
    await h.close();
  }
});

test('Financial & Voucher Security: Blocks price tampering, duplicate TxID replay, and voucher over-redemption', async () => {
  const h = await startHarness();
  try {
    // Tampered planPrice (trying to buy plan-full-1m for ৳1) -> 400 PRICE_TAMPER_REJECTED
    const tamper = await apiJson(h.baseUrl, 'POST', '/api/orders/calculate', {
      token: 'token-student-a',
      headers: { 'X-Forwarded-For': '203.0.113.101' },
      body: { planId: 'plan-full-1m', planPrice: 1 },
    });
    assert.equal(tamper.status, 400);
    assert.equal(tamper.data.code, 'PRICE_TAMPER_REJECTED');

    // Underpaid manual payment rejected
    const underpay = await apiJson(h.baseUrl, 'POST', '/api/payments/validate', {
      token: 'token-student-a',
      headers: { 'X-Forwarded-For': '203.0.113.102' },
      body: { orderNo: 'ORD-2026-TEST1', transactionId: 'TXUNDERPAY1', amountPaid: 50, expectedAmount: 690 },
    });
    assert.equal(underpay.status, 400);

    // First valid TxID succeeds; second submission with same TxID by another student fails with 409
    const tx1 = await apiJson(h.baseUrl, 'POST', '/api/payments/validate', {
      token: 'token-student-a',
      headers: { 'X-Forwarded-For': '203.0.113.103' },
      body: { orderNo: 'ORD-2026-TEST2', transactionId: 'TXUNIQUE9988', amountPaid: 690, expectedAmount: 690 },
    });
    assert.equal(tx1.status, 200);

    const txReplay = await apiJson(h.baseUrl, 'POST', '/api/payments/validate', {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': '203.0.113.104' },
      body: { orderNo: 'ORD-2026-TEST3', transactionId: 'txunique9988', amountPaid: 690, expectedAmount: 690 },
    });
    assert.equal(txReplay.status, 409);
    assert.equal(txReplay.data.code, 'DUPLICATE_TRANSACTION_ID');

    // Voucher with maxRedemptions=1 cannot be over-redeemed concurrently
    const singleUseVoucher: VoucherRecord = {
      id: 'v-single-1',
      code: 'ONEONLY2026',
      voucherType: 'access',
      accessScope: 'full',
      durationMonths: 1,
      maxRedemptions: 1,
      maxPerUser: 1,
      currentUsage: 0,
      startDate: new Date(Date.now() - 86400_000).toISOString(),
      expiryDate: new Date(Date.now() + 86400_000).toISOString(),
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const [vRes1, vRes2] = await Promise.all([
      apiJson(h.baseUrl, 'POST', '/api/vouchers/redeem-check', {
        token: 'token-student-a',
        headers: { 'X-Forwarded-For': '203.0.113.105' },
        body: { voucher: singleUseVoucher },
      }),
      apiJson(h.baseUrl, 'POST', '/api/vouchers/redeem-check', {
        token: 'token-student-b',
        headers: { 'X-Forwarded-For': '203.0.113.106' },
        body: { voucher: singleUseVoucher },
      }),
    ]);
    const statuses = [vRes1.status, vRes2.status].sort();
    assert.deepEqual(statuses, [200, 409], 'Exactly one concurrent redemption should succeed and the second must be 409');
  } finally {
    await h.close();
  }
});

// ============================================================================
// 4. APPLICATION SECURITY: HEADERS, CORS, PROTOTYPE POLLUTION, BODY LIMIT, IP SPOOFING
// ============================================================================

test('App Security: Enforces CSP/headers, Cache-Control: no-store, CORS allowlist, prototype pollution guard, 413 body limit, and ignores forged X-Forwarded-For when trustedProxyHops=0', async () => {
  const h = await startHarness({ trustedProxyHops: 0, allowedOrigins: ['https://trusted.apexmcq.edu'] });
  try {
    // Headers & Cache-Control
    const health = await apiJson(h.baseUrl, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.ok(health.headers.get('content-security-policy')?.includes("object-src 'none'"));
    assert.ok(health.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
    assert.ok(!health.headers.get('content-security-policy')?.includes("'unsafe-eval'"));
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(health.headers.get('cache-control')?.includes('no-store'));

    // Untrusted CORS Origin rejected
    const badCors = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(badCors.status, 403);

    // An attacker cannot make an untrusted Origin appear same-origin by spoofing Host/X-Forwarded-Proto.
    const spoofedSameOrigin = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { Origin: 'https://evil-attacker.example', Host: 'evil-attacker.example', 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(spoofedSameOrigin.status, 403);

    // Trusted CORS Origin accepted
    const goodCors = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { Origin: 'https://trusted.apexmcq.edu' },
    });
    assert.equal(goodCors.status, 200);
    assert.equal(goodCors.headers.get('access-control-allow-origin'), 'https://trusted.apexmcq.edu');

    // Prototype pollution rejected
    const protoAttack = await apiJson(h.baseUrl, 'POST', '/api/orders/calculate', {
      token: 'token-student-a',
      rawBody: '{"planId":"plan-full-1m","__proto__":{"polluted":true}}',
    });
    assert.equal(protoAttack.status, 400);

    // Oversized JSON body > 1MB rejected with 413
    const huge = JSON.stringify({ data: 'A'.repeat(1_200_000) });
    const tooLarge = await apiJson(h.baseUrl, 'POST', '/api/orders/calculate', {
      token: 'token-student-a',
      rawBody: huge,
    });
    assert.equal(tooLarge.status, 413);

    // Forged X-Forwarded-For ignored when trustedProxyHops === 0
    // Block 198.51.100.77, then send a request forging X-Forwarded-For: 198.51.100.77 from 127.0.0.1 -> should NOT resolve to forged IP
    const addBlock = await apiJson(h.baseUrl, 'POST', '/api/root/security/ip-restrictions', {
      token: 'token-root',
      body: { target: '198.51.100.77', kind: 'block', reason: 'Spoof test' },
    });
    assert.equal(addBlock.status, 201);

    const forgedXff = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { 'X-Forwarded-For': '198.51.100.77' },
    });
    assert.equal(forgedXff.status, 200, 'When trustedProxyHops=0, forged X-Forwarded-For must be ignored');
  } finally {
    await h.close();
  }
});

// ============================================================================
// 5. ALL 24 SESSION HIJACKING PREVENTION, USER RECOVERY, ADMIN & ROOT TESTS
// ============================================================================

test('Session Hijacking Tests 1–12: Device binding, signature verification, replay guard, minor browser update tolerance, hijack auto-termination, user actions & isolation', async () => {
  const h = await startHarness({ trustedProxyHops: 1 });
  h.store.mutate((s) => {
    s.config.ratePolicies.auth.burstLimit = 50;
    s.config.ratePolicies.auth.maxRequestsPerIp = 100;
    s.config.ratePolicies.auth.maxRequestsPerUser = 100;
  });
  const deviceA = createTestDevice('devA');
  const deviceB = createTestDevice('devB');
  const legitIp = '203.0.113.10';
  const attackerIp = '198.51.100.200';
  const uaChrome124 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36';
  const uaChrome125 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36';
  const uaFirefoxLinux = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0';

  try {
    // [Test 1] Legitimate signed WebCrypto P-256 device session works cleanly
    const est = await establishTestSession(h.baseUrl, 'token-student-a', deviceA, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome124,
    });
    assert.equal(est.status, 201);
    assert.ok(est.sessionId);

    const okMe = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome124,
        ...signDeviceRequest(deviceA, est.sessionId, 'GET', '/api/security/me'),
      },
    });
    assert.equal(okMe.status, 200);
    assert.equal((okMe.data.sessions as unknown[]).length, 1);
    assert.equal((okMe.data.sessions as Array<{ initialIp: string }>)[0].initialIp, legitIp, 'Session history must record the visitor IP resolved from the trusted proxy chain.');

    // [Test 4] Routine minor browser version update (Chrome 124 -> 125) on same bound device does NOT terminate session
    const minorUpdate = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome125,
        ...signDeviceRequest(deviceA, est.sessionId, 'GET', '/api/security/me'),
      },
    });
    assert.equal(minorUpdate.status, 200, 'Minor browser update on bound device must NOT cause false positive termination');

    // [Test 3] Replayed stale signature timestamp (>5m old) rejected
    const staleTs = Date.now() - 10 * 60_000;
    const staleRes = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome125,
        ...signDeviceRequest(deviceA, est.sessionId, 'GET', '/api/security/me', staleTs),
      },
    });
    assert.equal(staleRes.status, 401);
    assert.equal(staleRes.data.code, 'SESSION_COMPROMISED');

    // [Test 2] Invalid device signature / mismatched device ID rejected & session terminated
    const est2 = await establishTestSession(h.baseUrl, 'token-student-a', deviceA, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome125,
    });
    const forgedSigRes = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': attackerIp,
        'User-Agent': uaFirefoxLinux,
        ...signDeviceRequest(deviceB, est2.sessionId, 'GET', '/api/security/me'),
      },
    });
    assert.equal(forgedSigRes.status, 401);
    assert.equal(forgedSigRes.data.code, 'SESSION_COMPROMISED');

    // [Test 5] Sudden browser family + OS + IP jump triggers high-risk auto-termination + oneTimeReportToken
    const est3 = await establishTestSession(h.baseUrl, 'token-student-a', deviceA, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome124,
    });
    const jumpRes = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': attackerIp,
        'User-Agent': uaFirefoxLinux,
        // Even if attacker somehow forwarded a signed header or omitted signature, OS+Browser+IP jump is high risk
        'X-Apex-Session-Id': est3.sessionId,
        'X-Apex-Device-Id': deviceA.deviceId,
      },
    });
    assert.equal(jumpRes.status, 401);
    assert.equal(jumpRes.data.code, 'SESSION_COMPROMISED');
    const incident = jumpRes.data.incident as { id: string; sessionTerminated: boolean };
    const oneTimeReportToken = String(jumpRes.data.oneTimeReportToken || '');
    assert.ok(incident?.id);
    assert.equal(incident.sessionTerminated, true);
    assert.ok(oneTimeReportToken.length > 10);

    // [Test 6] Terminated session cannot be reused on any subsequent request even with valid signature
    const reuseTerminated = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome124,
        ...signDeviceRequest(deviceA, est3.sessionId, 'GET', '/api/security/me'),
      },
    });
    assert.equal(reuseTerminated.status, 401);
    assert.equal(reuseTerminated.data.code, 'SESSION_COMPROMISED');

    // [Test 7] User revokes individual session & signs out all other devices
    const extra1 = await establishTestSession(h.baseUrl, 'token-student-a', deviceA, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome125,
    });
    const extra2 = await establishTestSession(h.baseUrl, 'token-student-a', deviceB, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome125,
    });
    assert.equal(extra2.data.isNewDevice, true);
    assert.equal(extra2.data.requiresStepUp, true, 'A new browser/device identity must be flagged even when it uses a known IP address.');
    const extra3 = await establishTestSession(h.baseUrl, 'token-student-a', deviceB, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome125,
    });
    assert.ok(extra3.sessionId);

    const revokeOne = await apiJson(h.baseUrl, 'POST', `/api/security/sessions/${extra2.sessionId}/revoke`, {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome125,
        ...signDeviceRequest(deviceA, extra1.sessionId, 'POST', `/api/security/sessions/${extra2.sessionId}/revoke`),
      },
    });
    assert.equal(revokeOne.status, 200);

    const revokeOthers = await apiJson(h.baseUrl, 'POST', '/api/security/sessions/revoke-others', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome125,
        ...signDeviceRequest(deviceA, extra1.sessionId, 'POST', '/api/security/sessions/revoke-others'),
      },
    });
    assert.equal(revokeOthers.status, 200);
    assert.ok(Number(revokeOthers.data.revokedCount) >= 1);

    // [Test 8] "This was me" acknowledges incident while preserving audit record (compromised session cannot call it)
    const compromisedAck = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${incident.id}/acknowledge`, {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': attackerIp,
        'X-Apex-Session-Id': est3.sessionId,
      },
    });
    assert.equal(compromisedAck.status, 401);

    const legitAck = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${incident.id}/acknowledge`, {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': legitIp,
        'User-Agent': uaChrome125,
        ...signDeviceRequest(deviceA, extra1.sessionId, 'POST', `/api/security/incidents/${incident.id}/acknowledge`),
      },
    });
    assert.equal(legitAck.status, 200);
    assert.equal(h.store.read().securityEvents.some((e) => e.eventType === 'incident_acknowledged'), true);

    // Trigger a fresh incident for [Tests 9, 10, 11] ("Report this activity" via one-time token)
    const est4 = await establishTestSession(h.baseUrl, 'token-student-a', deviceA, {
      'X-Forwarded-For': legitIp,
      'User-Agent': uaChrome124,
    });
    const jump2 = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': attackerIp,
        'User-Agent': uaFirefoxLinux,
        ...signDeviceRequest(deviceB, est4.sessionId, 'GET', '/api/security/me'),
      },
    });
    const inc2 = (jump2.data.incident as { id: string }).id;
    const token2 = String(jump2.data.oneTimeReportToken);

    // [Test 9] Report works via one-time report token WITHOUT even needing an active session
    const rep1 = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${inc2}/report`, {
      headers: { 'X-Forwarded-For': legitIp },
      body: { oneTimeReportToken: token2, reporterName: 'Student A' },
    });
    assert.equal(rep1.status, 201);
    const reportId = String(rep1.data.reportId);
    assert.ok(reportId);

    // [Test 10] Immutable forensic snapshot locked at submission time
    const storedReport = h.store.read().hijackReports[reportId];
    assert.ok(storedReport?.forensicSnapshot);
    assert.equal(storedReport.forensicSnapshot.suspiciousIp, attackerIp);
    assert.equal(storedReport.sessionId, est4.sessionId);
    assert.ok(storedReport.forensicSnapshot.evidenceLockedAt);

    // [Test 9b] Reusing consumed one-time token fails (403)
    const reuseToken = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${inc2}/report`, {
      headers: { 'X-Forwarded-For': legitIp },
      body: { oneTimeReportToken: token2 },
    });
    assert.equal(reuseToken.status, 403);

    // [Test 11] Authenticated duplicate report for same incident returns existing report safely (no duplicate clutter)
    const dupRep = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${inc2}/report`, {
      token: 'token-student-a',
      headers: { 'X-Forwarded-For': legitIp },
      body: {},
    });
    assert.equal(dupRep.status, 200);
    assert.equal(dupRep.data.reportId, reportId);
    assert.equal(Object.keys(h.store.read().hijackReports).length, 1);

    // [Test 12] Student B cannot see Student A's sessions/incidents or revoke Student A's session
    const stuBMe = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': '203.0.113.90' },
    });
    assert.equal(stuBMe.status, 200);
    assert.equal((stuBMe.data.sessions as unknown[]).length, 0);
    assert.equal((stuBMe.data.incidents as unknown[]).length, 0);

    const crossRevoke = await apiJson(h.baseUrl, 'POST', `/api/security/sessions/${extra1.sessionId}/revoke`, {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': '203.0.113.90' },
    });
    assert.equal(crossRevoke.status, 404);
  } finally {
    await h.close();
  }
});

test('Session Hijacking Tests 13–24: Admin permission gating, forensic audit, dismiss, guarded IP/CIDR/device blocking, no UA-only bans, allowlist precedence, expiry, Root recovery & role-sync revocation', async () => {
  const h = await startHarness({ trustedProxyHops: 1 });
  const deviceVictim = createTestDevice('victim');
  const deviceAttacker = createTestDevice('attacker');
  const victimIp = '203.0.113.20';
  const attackerIp = '198.51.100.77';
  const subnetPeerIp = '198.51.100.88';
  const bystanderIp = '203.0.113.99';
  const attackerUa = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0';

  try {
    // Establish victim session & trigger hijack incident + report
    const victimEst = await establishTestSession(h.baseUrl, 'token-student-a', deviceVictim, {
      'X-Forwarded-For': victimIp,
    });
    // Also register attacker device once so we can verify device blocking
    await establishTestSession(h.baseUrl, 'token-student-b', deviceAttacker, {
      'X-Forwarded-For': attackerIp,
      'User-Agent': attackerUa,
    });

    const hijackAttempt = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': attackerIp,
        'User-Agent': attackerUa,
        ...signDeviceRequest(deviceAttacker, victimEst.sessionId, 'GET', '/api/security/me'),
      },
    });
    assert.equal(hijackAttempt.status, 401);
    const incId = (hijackAttempt.data.incident as { id: string }).id;
    const repToken = String(hijackAttempt.data.oneTimeReportToken);

    const submitRep = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${incId}/report`, {
      headers: { 'X-Forwarded-For': victimIp },
      body: { oneTimeReportToken: repToken, reporterName: 'Victim Student' },
    });
    assert.equal(submitRep.status, 201);
    const reportId = String(submitRep.data.reportId);

    // [Test 13] Student and Admin WITHOUT manage_security are denied hijack report endpoints (403)
    const stuReports = await apiJson(h.baseUrl, 'GET', '/api/admin/security/hijack-reports', {
      token: 'token-student-a',
      headers: { 'X-Forwarded-For': victimIp },
    });
    assert.equal(stuReports.status, 403);

    const limAdminReports = await apiJson(h.baseUrl, 'GET', '/api/admin/security/hijack-reports', {
      token: 'token-admin-limited',
      headers: { 'X-Forwarded-For': victimIp },
    });
    assert.equal(limAdminReports.status, 403);

    // [Test 14] Admin WITH manage_security can list/filter and inspect forensic detail (audited!)
    const listRes = await apiJson(h.baseUrl, 'GET', `/api/admin/security/hijack-reports?status=pending&ip=198.51.100`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
    });
    assert.equal(listRes.status, 200);
    assert.equal((listRes.data.reports as unknown[]).length, 1);

    const detailRes = await apiJson(h.baseUrl, 'GET', `/api/admin/security/hijack-reports/${reportId}`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
    });
    assert.equal(detailRes.status, 200);
    assert.equal(
      h.store.read().securityEvents.some((e) => e.eventType === 'hijack_report_inspected'),
      true,
      'Inspecting forensic report detail must emit an audit event'
    );

    // [Test 15] Admin can Dismiss a report while preserving audit log & forensic evidence
    const victimEstDismiss = await establishTestSession(h.baseUrl, 'token-student-a', deviceVictim, {
      'X-Forwarded-For': victimIp,
    });
    const hijack2 = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': '198.51.100.123',
        'User-Agent': attackerUa,
        ...signDeviceRequest(deviceAttacker, victimEstDismiss.sessionId, 'GET', '/api/security/me'),
      },
    });
    const rep2Res = await apiJson(h.baseUrl, 'POST', `/api/security/incidents/${(hijack2.data.incident as { id: string }).id}/report`, {
      headers: { 'X-Forwarded-For': victimIp },
      body: { oneTimeReportToken: hijack2.data.oneTimeReportToken },
    });
    const report2Id = String(rep2Res.data.reportId);

    const dismissRes = await apiJson(h.baseUrl, 'POST', `/api/admin/security/hijack-reports/${report2Id}/dismiss`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
      body: { notes: 'Verified user VPN travel' },
    });
    assert.equal(dismissRes.status, 200);
    assert.equal(h.store.read().hijackReports[report2Id].enforcementStatus, 'dismissed');
    assert.ok(h.store.read().hijackReports[report2Id].forensicSnapshot, 'Forensic evidence must remain intact after dismissal');

    // [Test 16] Block/Restrict requires documented reason
    const noReasonBlock = await apiJson(h.baseUrl, 'POST', `/api/admin/security/hijack-reports/${reportId}/block`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
      body: { reason: '', blockExactIp: true },
    });
    assert.equal(noReasonBlock.status, 400);

    // [Test 19a] CIDR block rejected unless cidrConfirmed === true
    const unconfirmedCidr = await apiJson(h.baseUrl, 'POST', `/api/admin/security/hijack-reports/${reportId}/block`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
      body: {
        reason: 'Confirmed malicious hosting subnet',
        blockExactIp: false,
        cidrRange: '198.51.100.0/24',
        cidrConfirmed: false,
      },
    });
    assert.equal(unconfirmedCidr.status, 400);

    // [Test 17 & 18] Block exact IP + attacker device -> blocks IP immediately (403 IP_RESTRICTED) AND blocks device (403 DEVICE_BLOCKED)
    const blockRes = await apiJson(h.baseUrl, 'POST', `/api/admin/security/hijack-reports/${reportId}/block`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
      body: {
        reason: 'Confirmed session hijack attack from attacker host',
        blockExactIp: true,
        blockDevice: true,
        revokeAllUserSessions: true,
        durationMinutes: 60,
      },
    });
    assert.equal(blockRes.status, 200);

    const attackerBlockedReq = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { 'X-Forwarded-For': attackerIp },
    });
    assert.equal(attackerBlockedReq.status, 403);
    assert.equal(attackerBlockedReq.data.code, 'IP_RESTRICTED');

    // Attacker device trying from a new IP -> 403 DEVICE_BLOCKED
    const attackerDeviceNewIp = await establishTestSession(h.baseUrl, 'token-student-b', deviceAttacker, {
      'X-Forwarded-For': '203.0.113.150',
      'User-Agent': attackerUa,
    });
    assert.equal(attackerDeviceNewIp.status, 403);
    assert.equal(attackerDeviceNewIp.data.code, 'DEVICE_BLOCKED');

    // [Test 20] Never allows User-Agent-only global bans: bystander using identical Firefox/Linux UA from clean IP works fine
    const bystanderReq = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { 'X-Forwarded-For': bystanderIp, 'User-Agent': attackerUa },
    });
    assert.equal(bystanderReq.status, 200);

    // [Test 19b] Confirmed CIDR block enforces subnet block across 198.51.100.0/24
    const confirmedCidr = await apiJson(h.baseUrl, 'POST', `/api/admin/security/hijack-reports/${reportId}/block`, {
      token: 'token-admin-sec',
      headers: { 'X-Forwarded-For': victimIp },
      body: {
        reason: 'Confirmed VPS range attack',
        blockExactIp: false,
        cidrRange: '198.51.100.0/24',
        cidrConfirmed: true,
        durationMinutes: 60,
      },
    });
    assert.equal(confirmedCidr.status, 200);

    const subnetBlocked = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { 'X-Forwarded-For': subnetPeerIp },
    });
    assert.equal(subnetBlocked.status, 403);

    // [Test 21] Allowlist takes precedence over Blocklist (Root allowlists subnetPeerIp -> bypasses CIDR block)
    const allowRes = await apiJson(h.baseUrl, 'POST', '/api/root/security/ip-restrictions', {
      token: 'token-root',
      headers: { 'X-Forwarded-For': victimIp },
      body: { target: subnetPeerIp, kind: 'allow', reason: 'Verified campus gateway override' },
    });
    assert.equal(allowRes.status, 201);

    const allowBypass = await apiJson(h.baseUrl, 'GET', '/api/health', {
      headers: { 'X-Forwarded-For': subnetPeerIp },
    });
    assert.equal(allowBypass.status, 200);

    // [Test 22] Temporary IP block expires automatically
    const tempIp = '203.0.113.222';
    const tempRuleRes = await apiJson(h.baseUrl, 'POST', '/api/root/security/ip-restrictions', {
      token: 'token-root',
      headers: { 'X-Forwarded-For': victimIp },
      body: { target: tempIp, kind: 'block', reason: 'Short temp ban', durationMinutes: 10 },
    });
    const tempRuleId = (tempRuleRes.data.restriction as { id: string }).id;
    assert.equal((await apiJson(h.baseUrl, 'GET', '/api/health', { headers: { 'X-Forwarded-For': tempIp } })).status, 403);

    // Simulate expiry passing
    h.store.mutate((s) => {
      s.ipRestrictions[tempRuleId].expiresAt = new Date(Date.now() - 5000).toISOString();
    });
    assert.equal((await apiJson(h.baseUrl, 'GET', '/api/health', { headers: { 'X-Forwarded-For': tempIp } })).status, 200);

    // [Test 23] Root Emergency Recovery clears account restriction, unblocks devices, revokes stale sessions & logs event
    h.store.mutate((s) => {
      s.accountRestrictions['student-b-2'] = {
        userId: 'student-b-2',
        email: 'studentb@apexmcq.edu',
        restricted: true,
        lockSensitiveOps: true,
        reason: 'Critical risk lock',
        riskScore: 95,
        updatedBy: 'automated-threat-engine',
        updatedAt: new Date().toISOString(),
      };
    });
    const lockedRes = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': bystanderIp },
    });
    assert.equal(lockedRes.status, 403);
    assert.equal(lockedRes.data.code, 'ACCOUNT_RESTRICTED');

    const recoverRes = await apiJson(h.baseUrl, 'POST', '/api/root/security/recover-account', {
      token: 'token-root',
      headers: { 'X-Forwarded-For': victimIp },
      body: { userId: 'student-b-2' },
    });
    assert.equal(recoverRes.status, 200);

    const recoveredMe = await apiJson(h.baseUrl, 'GET', '/api/security/me', {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': bystanderIp },
    });
    assert.equal(recoveredMe.status, 200);
    assert.equal(
      h.store.read().securityEvents.some(
        (e) => e.eventType === 'restriction_removed' && e.actionTaken.includes('student-b-2')
      ),
      true
    );

    // [Test 24] Root role sync immediately revokes active sessions of a demoted/suspended Admin
    const adminDevice = createTestDevice('adminDev');
    const adminEst = await establishTestSession(h.baseUrl, 'token-admin-sec', adminDevice, {
      'X-Forwarded-For': victimIp,
    });
    assert.equal(adminEst.status, 201);

    const syncSuspend = await apiJson(h.baseUrl, 'POST', '/api/root/roles/sync', {
      token: 'token-root',
      headers: { 'X-Forwarded-For': victimIp },
      body: { uid: 'admin-sec-1', role: 'admin', permissions: [], suspended: true },
    });
    assert.equal(syncSuspend.status, 200);
    assert.equal(h.store.read().sessions[adminEst.sessionId].status, 'revoked');

    const suspendedAdminCall = await apiJson(h.baseUrl, 'GET', '/api/admin/security/hijack-reports', {
      token: 'token-admin-sec',
      headers: {
        'X-Forwarded-For': victimIp,
        ...signDeviceRequest(adminDevice, adminEst.sessionId, 'GET', '/api/admin/security/hijack-reports'),
      },
    });
    assert.equal(suspendedAdminCall.status, 403);
    assert.equal(suspendedAdminCall.data.code, 'ACCOUNT_SUSPENDED');
  } finally {
    await h.close();
  }
});

test('Suite 5: Real Cloud Run Client IP Extraction, Student Session Deletion, Upload Magic-Byte Guard & Root Reset', async () => {
  // [Test 25] Auto-detects Google Cloud Run / GFE proxy via x-cloud-trace-context when trustedProxyHops is omitted,
  // strips trailing internal proxy IPs (169.254.x.x / 10.x.x.x), and ignores attacker-prepended spoofed IPs.
  const stateFileAuto = path.join(os.tmpdir(), `apexmcq-auto-ip-${Date.now()}.json`);
  const storeAuto = createSecurityStore({ filePath: stateFileAuto });
  const { app: autoApp } = createApp({
    securityStore: storeAuto,
    tokenVerifier,
    initialRootEmails: ['root@apexmcq.edu'],
    // Note: trustedProxyHops intentionally omitted to verify Cloud Run auto-detection
  });
  const autoServer = http.createServer(autoApp);
  await new Promise<void>((resolve) => autoServer.listen(0, '127.0.0.1', () => resolve()));
  const autoAddr = autoServer.address();
  assert.ok(autoAddr && typeof autoAddr === 'object');
  const autoUrl = `http://127.0.0.1:${autoAddr.port}`;

  try {
    const devA = createTestDevice('cloudrunA');
    const estCloud = await apiJson(autoUrl, 'POST', '/api/security/session/establish', {
      token: 'token-student-a',
      headers: {
        'X-Cloud-Trace-Context': '105445aa7843bc8bf206b12000100000/1;o=1',
        'X-Forwarded-For': '198.51.100.1, 203.0.113.77, 169.254.1.2',
        'X-Real-IP': '8.8.8.8',
        'CF-Connecting-IP': '8.8.4.4',
      },
      body: {
        deviceId: devA.deviceId,
        publicKeyJwk: devA.publicKeyJwk,
        platform: 'MacIntel',
        language: 'en-US',
        timezone: 'Asia/Kathmandu',
      },
    });
    assert.equal(estCloud.status, 201);
    const sid = String(estCloud.data.sessionId);
    assert.equal(
      storeAuto.read().sessions[sid].initialIp,
      '203.0.113.77',
      'Must record real user IP instead of GFE internal proxy IP, spoofed leftmost IP, or forged X-Real-IP/CF-Connecting-IP'
    );

    // Multi-hop Cloud Run + Global External LB + GFE public infra IPs + sidecar 169.254.169.126
    const devB = createTestDevice('cloudrunB');
    const estGfe = await apiJson(autoUrl, 'POST', '/api/security/session/establish', {
      token: 'token-student-a',
      headers: {
        'X-Cloud-Trace-Context': '205445aa7843bc8bf206b12000100000/1;o=1',
        'X-Forwarded-For': '198.51.100.9, 103.112.54.18, 35.191.12.4, 34.117.186.192, 169.254.169.126',
      },
      body: {
        deviceId: devB.deviceId,
        publicKeyJwk: devB.publicKeyJwk,
        platform: 'Win32',
        language: 'en-US',
        timezone: 'Asia/Kathmandu',
      },
    });
    assert.equal(estGfe.status, 201);
    const sidGfe = String(estGfe.data.sessionId);
    assert.equal(
      storeAuto.read().sessions[sidGfe].initialIp,
      '103.112.54.18',
      'Must strip trailing Google Cloud LB / GFE public IPs and internal proxy IPs while ignoring spoofed leftmost IP'
    );

    // Internal-only X-Forwarded-For (e.g. nginx appended 169.254.169.126) must fall through to RFC 7239 Forwarded
    const devC = createTestDevice('cloudrunC');
    const estForwarded = await apiJson(autoUrl, 'POST', '/api/security/session/establish', {
      token: 'token-student-b',
      headers: {
        'X-Cloud-Trace-Context': '305445aa7843bc8bf206b12000100000/1;o=1',
        'X-Forwarded-For': '169.254.169.126',
        Forwarded: 'for=_hidden, for="103.112.54.25";proto=https, for=130.211.2.4',
      },
      body: {
        deviceId: devC.deviceId,
        publicKeyJwk: devC.publicKeyJwk,
        platform: 'Linux x86_64',
        language: 'en-US',
        timezone: 'Asia/Kathmandu',
      },
    });
    assert.equal(estForwarded.status, 201);
    const sidFwd = String(estForwarded.data.sessionId);
    assert.equal(
      storeAuto.read().sessions[sidFwd].initialIp,
      '103.112.54.25',
      'Must fall through to RFC 7239 Forwarded header when X-Forwarded-For only contains internal proxy IP'
    );

    // IPv6 real client IP behind Google GFE IPv6 + internal proxy
    const devD = createTestDevice('cloudrunD');
    const estIpv6 = await apiJson(autoUrl, 'POST', '/api/security/session/establish', {
      token: 'token-student-b',
      headers: {
        'X-Cloud-Trace-Context': '405445aa7843bc8bf206b12000100000/1;o=1',
        'X-Forwarded-For': '2400:1a00:b011::42, 2600:1901:0:1234::, 169.254.169.126',
      },
      body: {
        deviceId: devD.deviceId,
        publicKeyJwk: devD.publicKeyJwk,
        platform: 'iPhone',
        language: 'en-US',
        timezone: 'Asia/Kathmandu',
      },
    });
    assert.equal(estIpv6.status, 201);
    const sidV6 = String(estIpv6.data.sessionId);
    assert.equal(
      storeAuto.read().sessions[sidV6].initialIp,
      '2400:1a00:b011::42',
      'Must strip Google GFE IPv6 and internal proxy IP to preserve real user IPv6'
    );
  } finally {
    await new Promise<void>((resolve) => autoServer.close(() => resolve()));
    if (fs.existsSync(stateFileAuto)) fs.unlinkSync(stateFileAuto);
  }

  // [Test 26, 27, 28] Student session deletion, upload magic-byte guard, and Root platform reset
  const h = await startHarness({ trustedProxyHops: 1 });
  try {
    const ipA = '203.0.113.81';
    const ipRoot = '203.0.113.99';

    // Student A creates two sessions (earlier + current)
    const devEarlier = createTestDevice('earlier');
    const devCurrent = createTestDevice('current');
    const estEarlier = await establishTestSession(h.baseUrl, 'token-student-a', devEarlier, {
      'X-Forwarded-For': ipA,
    });
    const estCurrent = await establishTestSession(h.baseUrl, 'token-student-a', devCurrent, {
      'X-Forwarded-For': ipA,
    });
    assert.equal(estEarlier.status, 201);
    assert.equal(estCurrent.status, 201);

    // Student A cannot delete their active current session
    const delSelf = await apiJson(h.baseUrl, 'DELETE', `/api/security/sessions/${estCurrent.sessionId}`, {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ipA,
        ...signDeviceRequest(devCurrent, estCurrent.sessionId, 'DELETE', `/api/security/sessions/${estCurrent.sessionId}`),
      },
    });
    assert.equal(delSelf.status, 400);

    // Student B cannot delete Student A's session (IDOR blocked)
    const delIdor = await apiJson(h.baseUrl, 'DELETE', `/api/security/sessions/${estEarlier.sessionId}`, {
      token: 'token-student-b',
      headers: { 'X-Forwarded-For': '203.0.113.82' },
    });
    assert.equal(delIdor.status, 404);

    // Student A CAN delete their earlier non-current session
    const delEarlier = await apiJson(h.baseUrl, 'DELETE', `/api/security/sessions/${estEarlier.sessionId}`, {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ipA,
        ...signDeviceRequest(devCurrent, estCurrent.sessionId, 'DELETE', `/api/security/sessions/${estEarlier.sessionId}`),
      },
    });
    assert.equal(delEarlier.status, 200);
    assert.equal(delEarlier.data.deleted, true);
    assert.equal(Boolean(h.store.read().sessions[estEarlier.sessionId]), false);
    assert.equal(Boolean(h.store.read().sessions[estCurrent.sessionId]), true);

    // [Test 27] Upload endpoint rejects forged SVG/HTML disguised as PNG & enforces folder RBAC
    const forgedSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
    const badUpload = await apiJson(h.baseUrl, 'POST', '/api/uploads/file', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ipA,
        ...signDeviceRequest(devCurrent, estCurrent.sessionId, 'POST', '/api/uploads/file'),
      },
      body: { folder: 'receipts', dataBase64: `data:image/png;base64,${forgedSvg}` },
    });
    assert.equal(badUpload.status, 400);

    // Student blocked from uploading to admin-only `questions` folder
    const validPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).toString('base64');
    const forbiddenFolder = await apiJson(h.baseUrl, 'POST', '/api/uploads/file', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ipA,
        ...signDeviceRequest(devCurrent, estCurrent.sessionId, 'POST', '/api/uploads/file'),
      },
      body: { folder: 'questions', dataBase64: `data:image/png;base64,${validPngBytes}` },
    });
    assert.equal(forbiddenFolder.status, 403);

    // [Test 28] Root Whole Platform Reset enforces Root role + confirmation phrase and preserves Root's active session
    const rootDev = createTestDevice('rootReset');
    const rootEst = await establishTestSession(h.baseUrl, 'token-root', rootDev, {
      'X-Forwarded-For': ipRoot,
    });
    assert.equal(rootEst.status, 201);

    const nonRootReset = await apiJson(h.baseUrl, 'POST', '/api/root/platform/reset', {
      token: 'token-student-a',
      headers: { 'X-Forwarded-For': ipA },
      body: { confirmationText: 'RESET WHOLE PLATFORM' },
    });
    assert.equal(nonRootReset.status, 403);

    const wrongPhraseReset = await apiJson(h.baseUrl, 'POST', '/api/root/platform/reset', {
      token: 'token-root',
      headers: {
        'X-Forwarded-For': ipRoot,
        ...signDeviceRequest(rootDev, rootEst.sessionId, 'POST', '/api/root/platform/reset'),
      },
      body: { confirmationText: 'wrong phrase' },
    });
    assert.equal(wrongPhraseReset.status, 400);

    const validReset = await apiJson(h.baseUrl, 'POST', '/api/root/platform/reset', {
      token: 'token-root',
      headers: {
        'X-Forwarded-For': ipRoot,
        ...signDeviceRequest(rootDev, rootEst.sessionId, 'POST', '/api/root/platform/reset'),
      },
      body: { confirmationText: 'RESET WHOLE PLATFORM' },
    });
    assert.equal(validReset.status, 200);
    assert.equal(validReset.data.reset, true);
    // Student session cleared, Root session preserved!
    assert.equal(Boolean(h.store.read().sessions[estCurrent.sessionId]), false);
    assert.equal(Boolean(h.store.read().sessions[rootEst.sessionId]), true);
  } finally {
    await h.close();
  }
});

test('Suite 6: ALL-mode exams support >100 sequentially-numbered questions across chapters without truncation or false anti-scraping blocks', async () => {
  const h = await startHarness({ trustedProxyHops: 1 });
  try {
    const ip = '203.0.113.140';
    const studentDev = createTestDevice('allExam');
    const studentEst = await establishTestSession(h.baseUrl, 'token-student-a', studentDev, {
      'X-Forwarded-For': ip,
    });
    assert.equal(studentEst.status, 201);

    // 150 sequentially-numbered questions across 12 chapters (>100 old cap, >120 velocity cap, >=10 cross-chapter cap)
    const manyQuestions = Array.from({ length: 150 }, (_, idx) => ({
      id: `q-seq-${String(idx + 1).padStart(4, '0')}`,
      classId: 'free-exam',
      subjectId: 'sub-bio',
      chapterId: `ch-${(idx % 12) + 1}`,
      questionText: `Question ${idx + 1}: Sample biology MCQ prompt`,
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctIndex: idx % 4,
      explanation: `Explanation ${idx + 1}`,
      difficulty: 'Medium',
      marks: 1,
      negativeMarks: 0,
      status: 'active',
      accessScope: 'free',
    }));

    // 1) Exam session creation returns all 150 questions without answer leaks or false 429
    const sessionRes = await apiJson(h.baseUrl, 'POST', '/api/exams/session', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ip,
        ...signDeviceRequest(studentDev, studentEst.sessionId, 'POST', '/api/exams/session'),
      },
      body: {
        classId: 'free-exam',
        subjectId: 'sub-bio',
        mode: 'exam',
        durationMinutes: 90,
        questionCount: 'ALL',
        randomizeQuestions: false,
        randomizeOptions: false,
        questions: manyQuestions,
      },
    });
    assert.equal(sessionRes.status, 201, `Expected 201, got ${sessionRes.status}: ${JSON.stringify(sessionRes.data)}`);
    const prepared = sessionRes.data.preparedQuestions as Array<Record<string, unknown>>;
    assert.equal(prepared.length, 150, 'All 150 questions must be returned when ALL is chosen');
    assert.equal(
      prepared.some((q) => 'correctIndex' in q || 'explanation' in q),
      false,
      'Exam Mode must strictly shield correctIndex and explanation'
    );

    // 2) Server-side grading handles all 150 answers accurately
    const selectedAnswers: Record<string, number> = {};
    for (const q of manyQuestions) {
      selectedAnswers[q.id] = q.correctIndex;
    }
    const gradeRes = await apiJson(h.baseUrl, 'POST', '/api/exams/grade', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ip,
        ...signDeviceRequest(studentDev, studentEst.sessionId, 'POST', '/api/exams/grade'),
      },
      body: {
        sessionId: sessionRes.data.sessionId,
        selectedAnswers,
        timeSpentSeconds: 900,
      },
    });
    assert.equal(gradeRes.status, 200);
    assert.equal(gradeRes.data.totalQuestions, 150);
    assert.equal(gradeRes.data.correctCount, 150);
    assert.equal(gradeRes.data.score, 150);

    // 3) Fallback grading path (without server sessionId) also accepts >100 questions
    const fallbackGradeRes = await apiJson(h.baseUrl, 'POST', '/api/exams/grade', {
      token: 'token-student-a',
      headers: {
        'X-Forwarded-For': ip,
        ...signDeviceRequest(studentDev, studentEst.sessionId, 'POST', '/api/exams/grade'),
      },
      body: {
        questions: manyQuestions,
        optionOrderMap: {},
        selectedAnswers,
        timeSpentSeconds: 600,
      },
    });
    assert.equal(fallbackGradeRes.status, 200);
    assert.equal(fallbackGradeRes.data.totalQuestions, 150);
    assert.equal(fallbackGradeRes.data.correctCount, 150);

    // 4) /api/questions/query anti-scraping still enforces 429 ANTI_SCRAPING_BLOCKED on repeated unauthorized probes
    const probeDev = createTestDevice('probeUser');
    const probeEst = await establishTestSession(h.baseUrl, 'token-student-b', probeDev, {
      'X-Forwarded-For': '203.0.113.141',
    });
    assert.equal(probeEst.status, 201);
    let sawAntiScraping429 = false;
    for (let i = 0; i < 12; i += 1) {
      const probeRes = await apiJson(h.baseUrl, 'POST', '/api/questions/query', {
        token: 'token-student-b',
        headers: {
          'X-Forwarded-For': '203.0.113.141',
          ...signDeviceRequest(probeDev, probeEst.sessionId, 'POST', '/api/questions/query'),
        },
        body: {
          classId: 'paid-class-1',
          isPaidClass: true,
          entitledClassIds: [],
          hasFullAccess: false,
          limit: 20,
          probedQuestionIds: [`paid-q-${i}`],
        },
      });
      if (probeRes.status === 429 && probeRes.data.code === 'ANTI_SCRAPING_BLOCKED') {
        sawAntiScraping429 = true;
        break;
      }
    }
    assert.equal(sawAntiScraping429, true, 'Unauthorized probes on /api/questions/query must still trigger ANTI_SCRAPING_BLOCKED');
  } finally {
    await h.close();
  }
});
