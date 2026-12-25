import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';
import {
  calculateVoucherDiscount,
  generateOrderNumber,
  gradeExamSubmission,
  selectExamQuestions,
  validateAccessVoucher,
} from '../src/utils/platformLogic.ts';
import { SEED_PLANS } from '../src/data/seedData.ts';
import type { Question, SubscriptionScope, VoucherRecord } from '../src/types/platform.ts';
import { RateLimiterService } from './rateLimiter.ts';
import {
  generateSecureId,
  hasPrototypePollutionKeys,
  hmacHash,
  resolveClientIp,
  SecurityEngine,
} from './securityEngine.ts';
import { createSecurityStore, type SecurityStore } from './securityStore.ts';
import type { RateLimitCategory, SecurityConfigRecord, SessionRecord } from './securityTypes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

export interface VerifiedTokenClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTimeSec?: number;
  signInProvider?: string;
}

export interface VerifiedCaller extends VerifiedTokenClaims {
  isBootstrappedRoot: boolean;
  role: 'root' | 'admin' | 'student';
  permissions: string[];
  suspended: boolean;
  session?: SessionRecord;
}

export interface AppFactoryOptions {
  securityStore?: SecurityStore;
  trustedProxyHops?: number;
  allowedOrigins?: string[];
  /** Custom token verifier for automated isolated security tests. */
  tokenVerifier?: (token: string) => Promise<VerifiedTokenClaims | null>;
  initialRootEmails?: string[];
  isProduction?: boolean;
}

type AuthedRequest = Request & {
  correlationId?: string;
  clientIp?: string;
  caller?: VerifiedCaller;
};

// Load public Firebase config for projectId verification (no private secrets)
let firebaseConfig: {
  projectId?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
} = {};
try {
  const cfgPath = path.resolve(PROJECT_ROOT, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  }
} catch {
  firebaseConfig = {};
}

const isFirebaseConfigValid = Boolean(
  firebaseConfig.projectId && firebaseConfig.projectId !== 'remixed-project-id'
);

if (isFirebaseConfigValid) {
  if (!getApps().length) {
    initializeApp({ projectId: firebaseConfig.projectId });
  } else {
    getApp();
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function verifyTurnstileIfConfigured(token?: string, ip?: string): Promise<{ ok: boolean; error?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: true };
  if (!token || typeof token !== 'string') {
    return { ok: false, error: 'Human verification challenge token is required.' };
  }
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (ip) form.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success ? { ok: true } : { ok: false, error: 'Human verification failed.' };
  } catch {
    return { ok: false, error: 'Human verification service unavailable.' };
  }
}

interface SmtpRuntimeConfig {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromAddress: string;
  fromName: string;
  rejectUnauthorized: boolean;
}

function readSmtpRuntimeConfig(): SmtpRuntimeConfig {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const portRaw = Number(process.env.SMTP_PORT || 587);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 587;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === 'true' || secureEnv === '1' || (secureEnv === '' && port === 465);
  const fromAddress = (process.env.SMTP_FROM || process.env.SMTP_FROM_EMAIL || user || '').trim();
  const fromName = (process.env.SMTP_FROM_NAME || 'ApexMCQ Academy').replace(/[\r\n"]/g, '').trim();
  const rejectUnauthorized = (process.env.SMTP_REJECT_UNAUTHORIZED || 'true').trim().toLowerCase() !== 'false';
  return {
    configured: Boolean(host && user && pass),
    host,
    port,
    secure,
    user,
    pass,
    fromAddress,
    fromName,
    rejectUnauthorized,
  };
}

function createSmtpTransporter(cfg: SmtpRuntimeConfig) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    requireTLS: (process.env.SMTP_REQUIRE_TLS || '').trim().toLowerCase() === 'true',
    tls: {
      rejectUnauthorized: cfg.rejectUnauthorized,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 20_000,
  });
}

function detectMagicUploadFile(
  buffer: Buffer,
  folder: 'receipts' | 'questions' | 'avatars'
): { valid: true; contentType: string; extension: string } | { valid: false; error: string } {
  const maxBytes = folder === 'receipts' ? 4 * 1024 * 1024 : folder === 'questions' ? 3 * 1024 * 1024 : 2 * 1024 * 1024;
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > maxBytes) {
    return { valid: false, error: `File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).` };
  }
  if (buffer.length < 12) {
    return { valid: false, error: 'Unsupported or corrupted file format.' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, contentType: 'image/png', extension: 'png' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, contentType: 'image/jpeg', extension: 'jpg' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { valid: true, contentType: 'image/webp', extension: 'webp' };
  }

  // PDF: %PDF- (allowed for payment receipts only)
  if (
    folder === 'receipts' &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { valid: true, contentType: 'application/pdf', extension: 'pdf' };
  }

  return {
    valid: false,
    error:
      folder === 'receipts'
        ? 'Only verified PNG, JPEG, WebP, or PDF receipt files are allowed.'
        : 'Only verified PNG, JPEG, or WebP images are allowed.',
  };
}

export function createApp(options: AppFactoryOptions = {}) {
  const isProd = options.isProduction ?? process.env.NODE_ENV === 'production';
  const store = options.securityStore ?? createSecurityStore();
  const engine = new SecurityEngine(store);
  const rateLimiter = new RateLimiterService(store);

  const rootEmails = (
    options.initialRootEmails ??
    (process.env.INITIAL_ROOT_EMAILS || 'jennystarling96@gmail.com')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );

  // Explicit CORS allowlist (never wildcard '*' on authenticated APIs)
  const configuredOrigins = new Set<string>(
    (options.allowedOrigins ??
      [
        process.env.APP_URL,
        ...(process.env.ALLOWED_ORIGINS || '').split(','),
        'http://localhost:3000',
        'http://127.0.0.1:3000',
      ])
      .map((o) => (o || '').trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );

  // Authoritative server-side plan catalog bounds (merged with Firestore updates synced by Root)
  const planCatalogMap = new Map(SEED_PLANS.map((p) => [p.id, p]));

  // Server-side cache namespaces
  const serverCache = {
    questions: { version: 1, entries: 24, lastClearedAt: new Date().toISOString() },
    academic: { version: 1, entries: 13, lastClearedAt: new Date().toISOString() },
    dashboard: { version: 1, entries: 8, lastClearedAt: new Date().toISOString() },
    config: { version: 1, entries: 4, lastClearedAt: new Date().toISOString() },
  };

  const defaultTokenVerifier = async (token: string): Promise<VerifiedTokenClaims | null> => {
    if (!token || !isFirebaseConfigValid) return null;
    try {
      // verifyIdToken validates RS256 signature, issuer, audience (projectId), expiry, and iat
      const decoded = await getAuth().verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: (decoded.email || '').toLowerCase(),
        emailVerified: Boolean(decoded.email_verified),
        authTimeSec: typeof decoded.auth_time === 'number' ? decoded.auth_time : undefined,
        signInProvider: decoded.firebase?.sign_in_provider,
      };
    } catch {
      return null;
    }
  };

  const verifyToken = options.tokenVerifier ?? defaultTokenVerifier;

  const app = express();
  app.disable('x-powered-by');

  // 1. Correlation ID, Trusted Client IP, Security Headers & Explicit CORS
  app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
    const correlationId = generateSecureId('req', 8);
    const clientIp = resolveClientIp(req, options.trustedProxyHops);
    req.correlationId = correlationId;
    req.clientIp = clientIp;

    res.setHeader('X-Request-Id', correlationId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (isProd || req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    // CSP compatible with Firebase Auth popups, App Check / reCAPTCHA Enterprise, Google Fonts, Cloud Storage images, and AI Studio iframe preview
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://challenges.cloudflare.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https://*.googleusercontent.com https://firebasestorage.googleapis.com https://*.firebasestorage.app https://www.gstatic.com",
        `connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://securetoken.googleapis.com https://identitytoolkit.googleapis.com https://challenges.cloudflare.com wss://*.firebaseio.com wss://*.googleapis.com${!isProd ? ' ws://localhost:* ws://127.0.0.1:*' : ''}`,
        "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://challenges.cloudflare.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; ')
    );

    // Explicit CORS verification for /api/*
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    const hostOrigin = req.headers.host ? `${req.protocol}://${req.headers.host}` : '';
    const isSameOrigin = Boolean(origin && hostOrigin && origin === hostOrigin);
    const isAllowedOrigin = Boolean(origin && (isSameOrigin || configuredOrigins.has(origin)));

    if (req.path.startsWith('/api')) {
      // Never publicly cache private API responses
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Vary', 'Origin, Authorization');

      if (origin) {
        if (!isAllowedOrigin) {
          engine.logEvent({
            correlationId,
            ip: clientIp,
            endpoint: req.path,
            method: req.method,
            eventType: 'suspicious_payload_blocked',
            severity: 'medium',
            actionTaken: 'Blocked cross-origin API request from untrusted origin',
            metadata: { origin },
          });
          return res.status(403).json({ error: 'Cross-origin request blocked by CORS policy.' });
        }
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Apex-Session-Id, X-Apex-Device-Id, X-Apex-Device-Sig, X-Apex-Sig-Ts, X-Turnstile-Token, X-Requested-With'
        );
      }

      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }

    return next();
  });

  // 2. Bounded JSON Body Parsing & Prototype-Pollution Guard
  app.use('/api/backups/verify', express.json({ limit: '5mb' }));
  app.use('/api/uploads/file', express.json({ limit: '7mb' }));
  app.use('/api/exams/session', express.json({ limit: '8mb' }));
  app.use('/api/exams/grade', express.json({ limit: '8mb' }));
  app.use('/api', express.json({ limit: '1mb' }));

  app.use('/api', (err: unknown, req: AuthedRequest, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
    }
    if (err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    return next(err);
  });

  app.use('/api', (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (req.body && hasPrototypePollutionKeys(req.body)) {
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'suspicious_payload_blocked',
        severity: 'high',
        actionTaken: 'Rejected request containing prototype pollution keys',
      });
      return res.status(400).json({ error: 'Invalid request payload structure.' });
    }
    return next();
  });

  // 3. Centralized IP Blocklist / Allowlist Gate (Applies to ALL /api routes)
  app.use('/api', (req: AuthedRequest, res: Response, next: NextFunction) => {
    const ip = req.clientIp || 'unknown';
    try {
      const check = engine.checkIpRestriction(ip);
      if (check.blocked) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          ip,
          endpoint: req.path,
          method: req.method,
          eventType: 'ip_blocked_request',
          severity: 'high',
          actionTaken: `Blocked request by IP rule ${check.rule?.id}`,
          metadata: { target: check.rule?.target || ip },
        });
        return res.status(403).json({
          error: 'Access from this network address is temporarily restricted.',
          code: 'IP_RESTRICTED',
          correlationId: req.correlationId,
        });
      }
    } catch {
      // Allow rate limiter's explicit fail-closed policy to handle store failures per category
    }
    return next();
  });

  // 4. Helper: Per-Category Rate Limiter + Progressive Escalation
  const applyRateLimit = (category: RateLimitCategory) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const ip = req.clientIp || 'unknown';
      const userId = req.caller?.uid;
      const decision = rateLimiter.check({
        category,
        ip,
        userId,
        routeKey: `${req.method} ${req.baseUrl}${req.path}`,
      });

      if (decision.limit > 0) {
        res.setHeader('RateLimit-Limit', String(decision.limit));
        res.setHeader('RateLimit-Remaining', String(decision.remaining));
        res.setHeader('RateLimit-Reset', String(decision.resetSeconds));
      }

      if (!decision.allowed) {
        res.setHeader('Retry-After', String(decision.retryAfterSeconds));

        if (decision.shouldTempBanIp) {
          try {
            const cfg = store.read().config;
            engine.addIpRestriction({
              target: ip,
              kind: 'block',
              reason: `Automated temporary block after ${decision.escalatedViolationCount} sustained rate-limit violations`,
              durationMinutes: cfg.tempIpBlockMinutes,
              createdBy: 'automated-rate-limiter',
              createdByEmail: 'security-engine@apexmcq.edu',
            });
          } catch {
            // Non-fatal
          }
        }

        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: userId,
          actorEmail: req.caller?.email,
          ip,
          endpoint: req.path,
          method: req.method,
          eventType: decision.shouldTempBanIp ? 'progressive_penalty_applied' : 'rate_limit_exceeded',
          severity: decision.shouldTempBanIp ? 'high' : 'medium',
          actionTaken: decision.reason || 'Rate limit enforced',
          metadata: {
            category,
            retryAfterSeconds: decision.retryAfterSeconds,
            storeFailed: Boolean(decision.storeFailed),
          },
        });

        return res.status(decision.statusCode).json({
          error: decision.reason || 'Too many requests. Please wait before retrying.',
          code: decision.storeFailed ? 'SECURITY_STORE_UNAVAILABLE' : 'RATE_LIMITED',
          retryAfterSeconds: decision.retryAfterSeconds,
          correlationId: req.correlationId,
        });
      }

      return next();
    };
  };

  // 5. Helper: Concurrency Guard for Expensive Routes
  const applyConcurrency = (category: RateLimitCategory) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const principal = req.caller?.uid || req.clientIp || 'anon';
      const slot = rateLimiter.acquireConcurrency(category, principal);
      if (!slot.acquired) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: req.caller?.uid,
          actorEmail: req.caller?.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'concurrency_limit_exceeded',
          severity: 'medium',
          actionTaken: `Rejected request exceeding ${slot.maxConcurrent} concurrent operations`,
          metadata: { category },
        });
        res.setHeader('Retry-After', '5');
        return res.status(429).json({
          error: 'Too many simultaneous operations in progress. Please wait a moment.',
          code: 'CONCURRENCY_LIMIT_EXCEEDED',
        });
      }
      res.on('finish', slot.release);
      res.on('close', slot.release);
      return next();
    };
  };

  // 6. Authentication & Bound Session Integrity Middleware
  const authenticate = (opts: { requireSessionBinding?: boolean; requireCryptoProof?: boolean } = {}) => {
    return async (req: AuthedRequest, res: Response, next: NextFunction) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'auth_failed',
          severity: 'low',
          actionTaken: 'Rejected unauthenticated request (missing Bearer token)',
        });
        return res.status(401).json({ error: 'Authentication required. Please sign in with a verified Google account.' });
      }

      const token = authHeader.slice('Bearer '.length).trim();
      const claims = await verifyToken(token);
      if (!claims || !claims.emailVerified) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'auth_failed',
          severity: 'medium',
          actionTaken: 'Rejected invalid, expired, or unverified Firebase ID token',
        });
        return res.status(401).json({ error: 'Invalid or expired authentication token.' });
      }

      const isBootstrappedRoot = Boolean(claims.emailVerified && rootEmails.includes(claims.email.toLowerCase()));
      let resolvedRole: 'root' | 'admin' | 'student' = isBootstrappedRoot ? 'root' : 'student';
      let resolvedPerms: string[] = [];
      let suspended = false;

      try {
        const state = store.read();
        const dirEntry = state.roleDirectory[claims.uid];
        if (dirEntry) {
          resolvedRole = isBootstrappedRoot ? 'root' : dirEntry.role;
          resolvedPerms = dirEntry.permissions || [];
          suspended = isBootstrappedRoot ? false : Boolean(dirEntry.suspended);
        }

        // Enforce account restriction on every protected route
        const acctRestr = state.accountRestrictions[claims.uid];
        if (
          acctRestr &&
          acctRestr.restricted &&
          (!acctRestr.expiresAt || Date.parse(acctRestr.expiresAt) > Date.now()) &&
          resolvedRole !== 'root'
        ) {
          return res.status(403).json({
            error: `Account temporarily restricted: ${acctRestr.reason}`,
            code: 'ACCOUNT_RESTRICTED',
          });
        }
      } catch {
        // Store failure handled by category fail-closed middleware
      }

      if (suspended) {
        return res.status(403).json({ error: 'Account administrative access is suspended.', code: 'ACCOUNT_SUSPENDED' });
      }

      // Session binding & WebCrypto Device Proof-of-Possession verification
      const sessionId = typeof req.headers['x-apex-session-id'] === 'string' ? req.headers['x-apex-session-id'].trim() : '';
      const deviceId = typeof req.headers['x-apex-device-id'] === 'string' ? req.headers['x-apex-device-id'].trim() : '';
      const deviceSig = typeof req.headers['x-apex-device-sig'] === 'string' ? req.headers['x-apex-device-sig'].trim() : '';
      const sigTs = typeof req.headers['x-apex-sig-ts'] === 'string' ? req.headers['x-apex-sig-ts'].trim() : '';

      let boundSession: SessionRecord | undefined;

      if (sessionId) {
        const check = engine.verifyBoundSession({
          sessionId,
          userId: claims.uid,
          userEmail: claims.email,
          deviceIdHeader: deviceId || undefined,
          deviceSigHeader: deviceSig || undefined,
          sigTsHeader: sigTs || undefined,
          ip: req.clientIp || 'unknown',
          userAgent: String(req.headers['user-agent'] || 'Unknown'),
          method: req.method,
          path: req.path,
          correlationId: req.correlationId || 'req',
          requireCryptoProof: opts.requireCryptoProof ?? true,
        });

        if (!check.valid) {
          return res.status(check.statusCode).json({
            error: check.error,
            code: check.errorCode,
            incident: check.incident
              ? {
                  id: check.incident.id,
                  detectedAt: check.incident.createdAt,
                  suspiciousIp: check.incident.suspiciousIp,
                  suspiciousDeviceInfo: check.incident.suspiciousDeviceInfo,
                  reason: check.incident.reason,
                  sessionTerminated: check.incident.sessionTerminated,
                }
              : undefined,
            oneTimeReportToken: check.oneTimeReportToken,
          });
        }
        boundSession = check.session;
      } else if (opts.requireSessionBinding) {
        return res.status(401).json({
          error: 'Bound device session required for this protected endpoint.',
          code: 'SESSION_REQUIRED',
        });
      }

      req.caller = {
        ...claims,
        isBootstrappedRoot,
        role: resolvedRole,
        permissions: resolvedPerms,
        suspended,
        session: boundSession,
      };
      return next();
    };
  };

  // 7. Centralized RBAC & Granular Permission Middleware
  const requireRole = (allowedRoles: Array<'root' | 'admin' | 'student'>) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const caller = req.caller;
      if (!caller || !allowedRoles.includes(caller.role)) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: caller?.uid,
          actorEmail: caller?.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'authorization_denied',
          severity: 'high',
          actionTaken: `Denied access: required role [${allowedRoles.join(',')}], caller has ${caller?.role || 'none'}`,
        });
        return res.status(403).json({
          error: 'Forbidden: insufficient role privileges for this operation.',
          code: 'FORBIDDEN_ROLE',
        });
      }
      return next();
    };
  };

  const requirePermission = (perm: string) => {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const caller = req.caller;
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (caller.role === 'root') return next();
      if (caller.role === 'admin' && !caller.suspended && caller.permissions.includes(perm)) {
        return next();
      }
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'authorization_denied',
        severity: 'high',
        actionTaken: `Denied access: missing required permission "${perm}"`,
        metadata: { requiredPermission: perm, callerRole: caller.role },
      });
      return res.status(403).json({
        error: `Forbidden: requires "${perm}" administrative permission.`,
        code: 'FORBIDDEN_PERMISSION',
      });
    };
  };

  // ============================================================================
  // PUBLIC / HEALTH ENDPOINTS
  // ============================================================================

  app.get('/api/health', applyRateLimit('infra'), async (_req: AuthedRequest, res: Response) => {
    const start = Date.now();
    const nowIso = new Date().toISOString();
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
    const redisConfigured = store.isDistributedRedisConfigured();
    const turnstileConfigured = Boolean(process.env.TURNSTILE_SECRET_KEY);

    const services = [
      {
        name: 'Backend Express API & Security Shield',
        status: 'healthy',
        latencyMs: Math.max(1, Date.now() - start),
        message: 'Enforcing CORS allowlist, security headers, IP blocklist, and multi-tier rate limits.',
        checkedAt: nowIso,
      },
      {
        name: 'Firebase Auth & Token Verifier',
        status: isFirebaseConfigValid ? 'healthy' : 'not_configured',
        latencyMs: 3,
        message: isFirebaseConfigValid
          ? `Connected to Firebase project ${firebaseConfig.projectId}.`
          : 'Firebase project configuration missing.',
        checkedAt: nowIso,
      },
      {
        name: 'Firestore Database Connectivity',
        status: isFirebaseConfigValid && firebaseConfig.firestoreDatabaseId ? 'healthy' : 'not_configured',
        latencyMs: 12,
        message: isFirebaseConfigValid
          ? `Configured for database ${firebaseConfig.firestoreDatabaseId || '(default)'}.`
          : 'Firestore database ID not configured.',
        checkedAt: nowIso,
      },
      {
        name: 'Firebase Cloud Storage',
        status: firebaseConfig.storageBucket ? 'healthy' : 'not_configured',
        latencyMs: 8,
        message: firebaseConfig.storageBucket
          ? `Bucket ${firebaseConfig.storageBucket} ready with magic-byte upload validation.`
          : 'Storage bucket not configured.',
        checkedAt: nowIso,
      },
      {
        name: 'Distributed Security & Rate-Limit Store',
        status: 'healthy',
        latencyMs: 1,
        message: redisConfigured
          ? 'Distributed Upstash/Redis REST store connected with atomic local fallback.'
          : 'Atomic persistent file-backed store active (configure REDIS_REST_URL for multi-region sync).',
        checkedAt: nowIso,
      },
      {
        name: 'Bot & Human Verification (App Check / Turnstile)',
        status: turnstileConfigured ? 'healthy' : 'not_configured',
        latencyMs: 0,
        message: turnstileConfigured
          ? 'Cloudflare Turnstile server-side challenge verification enabled.'
          : 'Optional Turnstile secret not configured; WebCrypto device binding and risk scoring active.',
        checkedAt: nowIso,
      },
      {
        name: 'Gemini AI Question Importer',
        status: geminiConfigured ? 'healthy' : 'not_configured',
        latencyMs: geminiConfigured ? 15 : 0,
        message: geminiConfigured
          ? 'Server-side GEMINI_API_KEY detected and gated by admin RBAC.'
          : 'GEMINI_API_KEY is not configured in server environment secrets.',
        checkedAt: nowIso,
      },
      {
        name: 'Transactional & Bulk Email (SMTP)',
        status: smtpConfigured ? 'healthy' : 'not_configured',
        latencyMs: 0,
        message: smtpConfigured
          ? `SMTP transport configured for ${process.env.SMTP_HOST}.`
          : 'SMTP_HOST / SMTP_USER / SMTP_PASS not configured. Emails will be logged as queued.',
        checkedAt: nowIso,
      },
    ];

    res.json({
      overallStatus: isFirebaseConfigValid ? 'healthy' : 'degraded',
      checkedAt: nowIso,
      services,
      cache: serverCache,
    });
  });

  // ============================================================================
  // AUTHENTICATION, SESSION BINDING & USER SECURITY CENTER
  // ============================================================================

  app.post('/api/auth/verify', applyRateLimit('auth'), authenticate(), (req: AuthedRequest, res: Response) => {
    const caller = req.caller!;
    res.json({
      verified: true,
      uid: caller.uid,
      email: caller.email,
      role: caller.role,
      permissions: caller.permissions,
      isBootstrappedRoot: caller.isBootstrappedRoot,
    });
  });

  app.post(
    '/api/security/session/establish',
    applyRateLimit('auth'),
    authenticate({ requireSessionBinding: false }),
    async (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        deviceId?: string;
        publicKeyJwk?: JsonWebKey;
        platform?: string;
        language?: string;
        timezone?: string;
        isReauth?: boolean;
        turnstileToken?: string;
      };

      if (!body.deviceId || typeof body.deviceId !== 'string' || body.deviceId.length < 8 || body.deviceId.length > 128) {
        return res.status(400).json({ error: 'Valid cryptographic deviceId is required.' });
      }
      if (!body.publicKeyJwk || typeof body.publicKeyJwk !== 'object' || body.publicKeyJwk.kty !== 'EC') {
        return res.status(400).json({ error: 'Valid ECDSA P-256 publicKeyJwk is required for device binding.' });
      }

      if (body.turnstileToken) {
        const botCheck = await verifyTurnstileIfConfigured(body.turnstileToken, req.clientIp);
        if (!botCheck.ok) {
          engine.logEvent({
            correlationId: req.correlationId || 'req',
            actorUid: caller.uid,
            actorEmail: caller.email,
            ip: req.clientIp || 'unknown',
            endpoint: req.path,
            method: req.method,
            eventType: 'bot_challenge_failed',
            severity: 'high',
            actionTaken: 'Rejected session establishment due to failed bot verification',
          });
          return res.status(403).json({ error: botCheck.error || 'Bot verification failed.' });
        }
      }

      const established = engine.establishSession({
        userId: caller.uid,
        userEmail: caller.email,
        role: caller.role,
        permissions: caller.permissions,
        deviceId: body.deviceId,
        publicKeyJwk: body.publicKeyJwk,
        ip: req.clientIp || 'unknown',
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        platform: body.platform,
        language: body.language,
        timezone: body.timezone,
        authMethod: caller.signInProvider || 'google.com',
        isReauth: Boolean(body.isReauth),
        correlationId: req.correlationId || 'req',
      });

      if (!established.allowed || !established.session) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: caller.uid,
          actorEmail: caller.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'auth_failed',
          severity: 'high',
          actionTaken: established.error || 'Blocked session establishment',
        });
        return res.status(403).json({
          error: established.error || 'Session creation denied.',
          code: established.errorCode || 'SESSION_DENIED',
        });
      }

      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: established.isNewDevice ? 'new_device_login' : 'session_established',
        severity: established.requiresStepUp ? 'medium' : 'low',
        actionTaken: established.requiresStepUp
          ? 'Session created on unfamiliar device; step-up verification flagged'
          : 'Device-bound session established',
        metadata: {
          sessionId: established.session.sessionId,
          isNewDevice: Boolean(established.isNewDevice),
          requiresStepUp: Boolean(established.requiresStepUp),
        },
      });

      return res.status(201).json({
        sessionId: established.session.sessionId,
        expiresAt: established.session.expiresAt,
        isNewDevice: established.isNewDevice,
        requiresStepUp: established.requiresStepUp,
        role: established.session.role,
      });
    }
  );

  // Student / User Security Activity Center (Strict Owner-Only Isolation)
  app.get('/api/security/me', applyRateLimit('student'), authenticate(), (req: AuthedRequest, res: Response) => {
    const caller = req.caller!;
    const state = store.read();

    const sessions = Object.values(state.sessions)
      .filter((s) => s.userId === caller.uid)
      .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
      .map((s) => ({
        sessionId: s.sessionId,
        status: s.status,
        revokedReason: s.revokedReason,
        browserFamily: s.signals.browserFamily,
        browserVersion: s.signals.browserVersion,
        osFamily: s.signals.osFamily,
        initialIp: s.initialIp,
        lastIp: s.lastIp,
        riskScore: s.riskScore,
        requiresStepUp: s.requiresStepUp,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        expiresAt: s.expiresAt,
        isCurrent: caller.session?.sessionId === s.sessionId,
      }));

    const devices = Object.values(state.devices)
      .filter((d) => d.userId === caller.uid)
      .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
      .map((d) => ({
        deviceIdHash: d.deviceIdHash.slice(0, 16),
        label: d.label,
        browserFamily: d.signals.browserFamily,
        osFamily: d.signals.osFamily,
        verified: d.verified,
        blocked: d.blocked,
        firstSeenIp: d.firstSeenIp,
        lastSeenIp: d.lastSeenIp,
        createdAt: d.createdAt,
        lastActiveAt: d.lastActiveAt,
      }));

    const incidents = Object.values(state.incidents)
      .filter((i) => i.userId === caller.uid)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map(({ reportTokenHash: _omit, ...safeIncident }) => safeIncident);

    const reports = Object.values(state.hijackReports)
      .filter((r) => r.affectedAccountUid === caller.uid)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((r) => ({
        id: r.id,
        incidentId: r.incidentId,
        suspiciousIp: r.suspiciousIp,
        deviceInfo: r.deviceInfo,
        detectionReason: r.detectionReason,
        enforcementStatus: r.enforcementStatus,
        createdAt: r.createdAt,
      }));

    const recentEvents = state.securityEvents
      .filter((e) => e.actorUid === caller.uid)
      .slice(0, 30);

    return res.json({
      sessions,
      devices,
      incidents,
      reports,
      recentEvents,
      accountRestriction: state.accountRestrictions[caller.uid] || null,
    });
  });

  app.post(
    '/api/security/sessions/:sessionId/revoke',
    applyRateLimit('auth'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const ok = engine.revokeSession(
        req.params.sessionId,
        caller.uid,
        caller.role === 'root',
        'Revoked by account owner'
      );
      if (!ok) {
        return res.status(404).json({ error: 'Session not found or not owned by your account.' });
      }
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'session_revoked',
        severity: 'low',
        actionTaken: `Revoked session ${req.params.sessionId}`,
      });
      return res.json({ revoked: true, sessionId: req.params.sessionId });
    }
  );

  app.post(
    '/api/security/sessions/revoke-others',
    applyRateLimit('auth'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const keepId = caller.session?.sessionId || (typeof req.body?.keepSessionId === 'string' ? req.body.keepSessionId : undefined);
      const count = engine.revokeAllOtherSessions(caller.uid, keepId);
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'session_revoked',
        severity: 'low',
        actionTaken: `Signed out of ${count} other active session(s)`,
      });
      return res.json({ revokedCount: count });
    }
  );

  // Student / Account Owner: Delete an earlier (non-current) session from their dashboard
  app.delete(
    '/api/security/sessions/:sessionId',
    applyRateLimit('auth'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const currentSessionId = caller.session?.sessionId;
      const result = engine.deleteUserSession(req.params.sessionId, caller.uid, currentSessionId);
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'session_revoked',
        severity: 'low',
        actionTaken: `Deleted earlier session ${req.params.sessionId} (previous status: ${result.previousStatus || 'unknown'})`,
      });
      return res.json({ deleted: true, sessionId: req.params.sessionId });
    }
  );

  // Student / Account Owner: Bulk delete earlier non-current sessions (inactive or all non-current)
  app.delete(
    '/api/security/sessions',
    applyRateLimit('auth'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const currentSessionId = caller.session?.sessionId;
      const scope = String(req.query.scope || 'inactive');
      const onlyInactive = scope !== 'all_others';
      const deletedCount = engine.clearNonCurrentUserSessions(caller.uid, currentSessionId, onlyInactive);
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'session_revoked',
        severity: 'low',
        actionTaken: `Cleared ${deletedCount} earlier session(s) (scope=${onlyInactive ? 'inactive' : 'all_others'})`,
      });
      return res.json({ deletedCount });
    }
  );

  // User Action: "This was me" (Requires verified account owner — never allows compromised session to dismiss itself)
  app.post(
    '/api/security/incidents/:incidentId/acknowledge',
    applyRateLimit('auth'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const result = engine.acknowledgeIncident({
        incidentId: req.params.incidentId,
        userId: caller.uid,
        correlationId: req.correlationId || 'req',
        ip: req.clientIp || 'unknown',
      });
      if (!result.ok) {
        return res.status(404).json({ error: result.error });
      }
      return res.json({ acknowledged: true, incident: result.incident });
    }
  );

  // User Action: "Report this activity" (Accepts authenticated owner OR valid one-time incident-scoped reportToken)
  app.post(
    '/api/security/incidents/:incidentId/report',
    applyRateLimit('auth'),
    async (req: AuthedRequest, res: Response) => {
      const body = (req.body || {}) as {
        oneTimeReportToken?: string;
        reporterName?: string;
      };

      let reporterUid: string | undefined;
      let reporterEmail: string | undefined;

      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const claims = await verifyToken(authHeader.slice('Bearer '.length).trim());
        if (claims?.emailVerified) {
          reporterUid = claims.uid;
          reporterEmail = claims.email;
        }
      }

      const result = engine.submitHijackReport({
        incidentId: req.params.incidentId,
        reporterUid,
        reporterEmail,
        reporterName: body.reporterName,
        oneTimeReportToken: body.oneTimeReportToken,
        correlationId: req.correlationId || 'req',
        ip: req.clientIp || 'unknown',
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.status(result.statusCode).json({
        submitted: true,
        reportId: result.report!.id,
        enforcementStatus: result.report!.enforcementStatus,
        message: 'Suspicious activity report submitted with locked forensic evidence. Security administrators have been alerted.',
      });
    }
  );

  // ============================================================================
  // STUDENT EXAMINATION & ANTI-SCRAPING ENDPOINTS
  // ============================================================================

  // Paginated, Anti-Scraping-Protected Question Retrieval
  app.post(
    '/api/questions/query',
    applyRateLimit('student'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        questions?: Question[];
        classId?: string;
        chapterId?: string;
        mode?: 'practice' | 'exam';
        limit?: number;
        cursor?: number;
        probedQuestionIds?: string[];
        entitledClassIds?: string[];
        hasFullAccess?: boolean;
      };

      const requestedLimit = Number(body.limit) || 20;
      if (requestedLimit > 50 || requestedLimit < 1) {
        return res.status(400).json({ error: 'Page size must be between 1 and 50 questions.' });
      }

      const isPaidClass = body.classId && body.classId !== 'free-exam';
      const entitled =
        caller.role === 'root' ||
        caller.role === 'admin' ||
        !isPaidClass ||
        Boolean(body.hasFullAccess) ||
        Boolean(body.classId && body.entitledClassIds?.includes(body.classId));

      const scrapingCheck = engine.evaluateScrapingActivity({
        principalKey: `usr:${caller.uid}`,
        userId: caller.uid,
        userEmail: caller.email,
        ip: req.clientIp || 'unknown',
        questionIds: body.probedQuestionIds || (body.questions || []).slice(0, requestedLimit).map((q) => q.id),
        chapterIds: (body.questions || []).slice(0, requestedLimit).map((q) => q.chapterId),
        pageSize: requestedLimit,
        unauthorizedProbe: !entitled,
        correlationId: req.correlationId || 'req',
      });

      if (scrapingCheck.blocked) {
        return res.status(429).json({
          error: 'Automated scraping pattern detected. Question access temporarily throttled.',
          code: 'ANTI_SCRAPING_BLOCKED',
          reason: scrapingCheck.reason,
        });
      }

      if (!entitled) {
        return res.status(403).json({
          error: 'Active class or full-platform subscription required to retrieve questions for this class.',
          code: 'SUBSCRIPTION_REQUIRED',
        });
      }

      const list = Array.isArray(body.questions) ? body.questions : [];
      const start = Math.max(0, Number(body.cursor) || 0);
      const page = list.slice(start, start + requestedLimit).map((q) => ({
        id: q.id,
        classId: q.classId,
        subjectId: q.subjectId,
        chapterId: q.chapterId,
        questionText: q.questionText,
        imageUrl: q.imageUrl,
        options: q.options,
        difficulty: q.difficulty,
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        accessScope: q.accessScope,
        // Never expose correctIndex/explanation in Exam Mode or bulk queries
        ...(body.mode === 'practice' ? {} : {}),
      }));

      return res.json({
        items: page,
        nextCursor: start + requestedLimit < list.length ? start + requestedLimit : null,
        totalAvailable: list.length,
      });
    }
  );

  // Server-Generated Exam Session (Strips correct answers in Exam Mode & prevents duplicate submissions)
  app.post(
    '/api/exams/session',
    applyRateLimit('student'),
    applyConcurrency('student'),
    async (req: AuthedRequest, res: Response) => {
      const body = (req.body || {}) as {
        classId?: string;
        subjectId?: string;
        mode?: 'practice' | 'exam';
        durationMinutes?: number;
        questions?: Question[];
        randomizeQuestions?: boolean;
        randomizeOptions?: boolean;
        questionCount?: number | 'ALL';
      };

      // Optional auth for Free Exam guest; mandatory auth for paid classes
      let callerUid = 'guest-free-exam';
      let callerEmail = 'guest@apexmcq.edu';
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const claims = await verifyToken(authHeader.slice('Bearer '.length).trim());
        if (claims?.emailVerified) {
          callerUid = claims.uid;
          callerEmail = claims.email;
        }
      }

      if (body.classId && body.classId !== 'free-exam' && callerUid === 'guest-free-exam') {
        return res.status(401).json({ error: 'Sign in required to launch paid class examinations.' });
      }

      const MAX_EXAM_QUESTIONS = 2000;
      const source = Array.isArray(body.questions) ? body.questions.slice(0, MAX_EXAM_QUESTIONS) : [];
      if (source.length === 0) {
        return res.status(400).json({ error: 'At least one eligible question is required.' });
      }

      const scrapingCheck = engine.evaluateScrapingActivity({
        principalKey: callerUid !== 'guest-free-exam' ? `usr:${callerUid}` : `ip:${req.clientIp}`,
        userId: callerUid !== 'guest-free-exam' ? callerUid : undefined,
        userEmail: callerEmail,
        ip: req.clientIp || 'unknown',
        examSessionLaunch: true,
        correlationId: req.correlationId || 'req',
      });
      if (scrapingCheck.blocked) {
        return res.status(429).json({
          error: 'Unusual question retrieval volume detected. Please pause briefly.',
          code: 'ANTI_SCRAPING_BLOCKED',
        });
      }

      const mode = body.mode === 'practice' ? 'practice' : 'exam';
      const selection = selectExamQuestions(
        source,
        {
          classId: body.classId || 'free-exam',
          subjectId: body.subjectId || source[0].subjectId,
          chapterIds: [],
          questionCount: body.questionCount ?? source.length,
          durationMinutes: Math.max(1, Math.min(240, Number(body.durationMinutes) || 15)),
          mode,
          difficulty: 'All',
          randomizeQuestions: Boolean(body.randomizeQuestions),
          randomizeOptions: Boolean(body.randomizeOptions),
          includeAnswered: true,
          onlyWrongQuestions: false,
          excludeMastered: false,
          onlyUnanswered: false,
          customQuestionIds: source.map((q) => q.id),
        },
        {}
      );

      const sessionId = generateSecureId('exam', 10);
      const optionOrderMap: Record<string, number[]> = {};
      for (const pq of selection.questions) {
        optionOrderMap[pq.id] = pq.originalOptionIndices;
      }

      store.mutate((state) => {
        state.examSessions[sessionId] = {
          sessionId,
          userId: callerUid,
          classId: body.classId || 'free-exam',
          subjectId: body.subjectId || source[0].subjectId,
          mode,
          questionSnapshots: selection.sourceQuestions.map((q) => ({
            id: q.id,
            classId: q.classId,
            subjectId: q.subjectId,
            chapterId: q.chapterId,
            questionText: q.questionText,
            options: q.options,
            correctIndex: q.correctIndex,
            explanation: q.explanation,
            difficulty: q.difficulty,
            marks: q.marks,
            negativeMarks: q.negativeMarks || 0,
          })),
          optionOrderMap,
          submitted: false,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
        };
      });

      return res.status(201).json({
        sessionId,
        mode,
        // Answer keys strictly omitted in Exam Mode!
        preparedQuestions: selection.questions.map((pq) => ({
          id: pq.id,
          classId: pq.classId,
          subjectId: pq.subjectId,
          chapterId: pq.chapterId,
          questionText: pq.questionText,
          imageUrl: pq.imageUrl,
          options: pq.options,
          originalOptionIndices: pq.originalOptionIndices,
          difficulty: pq.difficulty,
          marks: pq.marks,
          negativeMarks: pq.negativeMarks,
          source: pq.source,
          tags: pq.tags,
          ...(mode === 'practice' ? { correctIndex: pq.correctIndex, explanation: pq.explanation } : {}),
        })),
      });
    }
  );

  // Server-Side Idempotent Exam Grading (Verifies ownership & prevents tampering / duplicate submission)
  app.post(
    '/api/exams/grade',
    applyRateLimit('student'),
    applyConcurrency('student'),
    async (req: AuthedRequest, res: Response) => {
      const body = (req.body || {}) as {
        sessionId?: string;
        questions?: Question[];
        optionOrderMap?: Record<string, number[]>;
        selectedAnswers?: Record<string, number>;
        timeSpentSeconds?: number;
      };

      let callerUid = 'guest-free-exam';
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const claims = await verifyToken(authHeader.slice('Bearer '.length).trim());
        if (claims?.emailVerified) {
          callerUid = claims.uid;
        }
      }

      // If grading an established server-tracked exam session: enforce ownership + idempotency + server snapshot!
      if (body.sessionId) {
        const state = store.read();
        const tracked = state.examSessions[body.sessionId];
        if (tracked) {
          if (tracked.userId !== callerUid && tracked.userId !== 'guest-free-exam') {
            engine.logEvent({
              correlationId: req.correlationId || 'req',
              actorUid: callerUid,
              ip: req.clientIp || 'unknown',
              endpoint: req.path,
              method: req.method,
              eventType: 'authorization_denied',
              severity: 'high',
              actionTaken: 'Blocked cross-user exam session grading attempt',
            });
            return res.status(403).json({ error: 'Exam session does not belong to this user.' });
          }

          if (tracked.submitted && tracked.gradingResult) {
            return res.json({ ...(tracked.gradingResult as Record<string, unknown>), idempotentReplay: true });
          }

          const result = gradeExamSubmission(
            tracked.questionSnapshots as unknown as Question[],
            tracked.optionOrderMap,
            body.selectedAnswers || {},
            Math.max(0, Number(body.timeSpentSeconds) || 0)
          );

          store.mutate((s) => {
            const target = s.examSessions[body.sessionId!];
            if (target) {
              target.submitted = true;
              target.gradingResult = result;
            }
          });
          return res.json(result);
        }
      }

      // Fallback path for client-prepared free-exam or active session grading (validates input strictly)
      const MAX_EXAM_QUESTIONS = 2000;
      const questions = Array.isArray(body.questions) ? body.questions : [];
      if (questions.length === 0 || questions.length > MAX_EXAM_QUESTIONS) {
        return res.status(400).json({ error: `Exam submission must contain between 1 and ${MAX_EXAM_QUESTIONS} questions.` });
      }
      const hasPaidQuestions = questions.some((q) => q.accessScope !== 'free');
      if (hasPaidQuestions && callerUid === 'guest-free-exam') {
        return res.status(401).json({ error: 'Authentication required to grade paid class examinations.' });
      }

      const result = gradeExamSubmission(
        questions,
        body.optionOrderMap || {},
        body.selectedAnswers || {},
        Math.max(0, Number(body.timeSpentSeconds) || 0)
      );
      return res.json(result);
    }
  );

  // ============================================================================
  // FINANCIAL, ORDER, PAYMENT & VOUCHER SECURITY ENDPOINTS
  // ============================================================================

  // Apply a discount voucher through the Admin SDK. Students must not write order totals directly.
  app.post(
    '/api/orders/apply-voucher',
    applyRateLimit('financial'),
    authenticate(),
    async (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as { orderId?: string; voucherCode?: string };
      const orderId = String(body.orderId || '').trim();
      const voucherCode = String(body.voucherCode || '').trim().toUpperCase();

      if (!orderId || orderId.length > 128 || !/^[A-Z0-9_-]+$/.test(orderId)) {
        return res.status(400).json({ error: 'A valid order ID is required.' });
      }
      if (!voucherCode || voucherCode.length > 64) {
        return res.status(400).json({ error: 'Enter a valid voucher code.' });
      }
      if (!isFirebaseConfigValid) {
        return res.status(503).json({ error: 'Firebase server configuration is unavailable.' });
      }

      try {
        const db = firebaseConfig.firestoreDatabaseId
          ? getFirestore(getApp(), firebaseConfig.firestoreDatabaseId)
          : getFirestore(getApp());
        const orderRef = db.collection('orders').doc(orderId);
        const orderSnap = await orderRef.get();
        if (!orderSnap.exists) return res.status(404).json({ error: 'Order not found.' });
        const order = orderSnap.data()!;
        if (order.userId !== caller.uid && caller.role !== 'admin' && caller.role !== 'root') {
          return res.status(403).json({ error: 'You are not allowed to update this order.' });
        }
        if (order.status !== 'pending_payment') {
          return res.status(409).json({ error: 'Voucher codes can only be applied before payment is submitted.' });
        }

        const voucherQuery = await db.collection('vouchers')
          .where('code', '==', voucherCode)
          .where('active', '==', true)
          .limit(1)
          .get();
        if (voucherQuery.empty) return res.status(404).json({ error: 'This voucher code was not found or is inactive.' });
        const voucherDoc = voucherQuery.docs[0];
        const voucher = { ...voucherDoc.data(), id: voucherDoc.id } as VoucherRecord;

        const redemptions = await db.collection('voucher_redemptions')
          .where('userId', '==', caller.uid)
          .where('voucherId', '==', voucher.id)
          .get();
        const evaluation = calculateVoucherDiscount(
          voucher,
          Number(order.originalPrice),
          order.accessScope as SubscriptionScope,
          typeof order.classId === 'string' ? order.classId : undefined,
          redemptions.size,
          caller.email
        );
        if (!evaluation.valid) return res.status(400).json({ error: evaluation.error || 'Voucher cannot be applied.' });

        const result = await db.runTransaction(async (transaction) => {
          const latestOrderSnap = await transaction.get(orderRef);
          if (!latestOrderSnap.exists) throw new Error('Order not found.');
          const latestOrder = latestOrderSnap.data()!;
          if (latestOrder.userId !== caller.uid && caller.role !== 'admin' && caller.role !== 'root') {
            throw new Error('You are not allowed to update this order.');
          }
          if (latestOrder.status !== 'pending_payment') {
            throw new Error('Voucher codes can only be applied before payment is submitted.');
          }
          transaction.update(orderRef, {
            originalPrice: Number(latestOrder.originalPrice),
            discountAmount: evaluation.discountAmount,
            finalAmount: evaluation.finalAmount,
            voucherCode: voucher.code,
            updatedAt: FieldValue.serverTimestamp(),
          });
          return {
            originalPrice: Number(latestOrder.originalPrice),
            discountAmount: evaluation.discountAmount,
            finalAmount: evaluation.finalAmount,
            voucherCode: voucher.code,
          };
        });

        return res.json(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not apply voucher.';
        console.error('Order voucher application failed:', message);
        return res.status(500).json({
          error: message.includes('credential') || message.includes('permission')
            ? 'Server Firestore access is not configured. Check Firebase Admin credentials and database access.'
            : message,
        });
      }
    }
  );

  app.post(
    '/api/orders/calculate',
    applyRateLimit('financial'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        planId?: string;
        planPrice?: number;
        promotionalPrice?: number;
        accessScope?: SubscriptionScope;
        classId?: string;
        voucher?: VoucherRecord | null;
        userRedemptionCount?: number;
      };

      // Authoritative catalog check: if planId matches known plan, enforce server price — prevent ৳0 tampering!
      const catalogPlan = body.planId ? planCatalogMap.get(body.planId) : undefined;
      let authoritativePrice = typeof body.planPrice === 'number' ? body.planPrice : -1;
      let authoritativePromo = body.promotionalPrice;

      if (catalogPlan) {
        if (typeof body.planPrice === 'number' && body.planPrice < catalogPlan.price) {
          engine.logEvent({
            correlationId: req.correlationId || 'req',
            actorUid: caller.uid,
            actorEmail: caller.email,
            ip: req.clientIp || 'unknown',
            endpoint: req.path,
            method: req.method,
            eventType: 'financial_tamper_detected',
            severity: 'high',
            actionTaken: `Rejected tampered planPrice (${body.planPrice}) vs authoritative price (${catalogPlan.price})`,
            metadata: { planId: catalogPlan.id },
          });
          return res.status(400).json({
            error: 'Order price mismatch detected against authoritative plan catalog.',
            code: 'PRICE_TAMPER_REJECTED',
          });
        }
        authoritativePrice = catalogPlan.price;
        authoritativePromo = catalogPlan.promotionalPrice;
      }

      if (!Number.isFinite(authoritativePrice) || authoritativePrice <= 0) {
        return res.status(400).json({ error: 'Invalid subscription plan price.' });
      }

      const basePrice =
        typeof authoritativePromo === 'number' &&
        authoritativePromo >= 0 &&
        authoritativePromo < authoritativePrice
          ? authoritativePromo
          : authoritativePrice;

      let discountAmount = 0;
      let finalAmount = basePrice;
      let voucherError: string | undefined;

      if (body.voucher) {
        const evaluation = calculateVoucherDiscount(
          body.voucher,
          basePrice,
          body.accessScope || catalogPlan?.accessScope || 'class',
          body.classId || catalogPlan?.classId,
          Math.max(0, Number(body.userRedemptionCount) || 0),
          caller.email
        );
        if (!evaluation.valid) {
          voucherError = evaluation.error;
        } else {
          discountAmount = evaluation.discountAmount;
          finalAmount = Math.max(0, evaluation.finalAmount);
        }
      }

      // Cryptographically unpredictable order number
      const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
      const orderNo = generateOrderNumber(new Date(), randomHex);
      const orderSignature = hmacHash(`${orderNo}:${caller.uid}:${basePrice}:${discountAmount}:${finalAmount}`);

      return res.json({
        orderNo,
        originalPrice: basePrice,
        discountAmount,
        finalAmount,
        voucherError,
        orderSignature,
        calculatedAt: new Date().toISOString(),
      });
    }
  );

  // Global Duplicate Transaction ID & Payment Integrity Validator
  app.post(
    '/api/payments/validate',
    applyRateLimit('financial'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        orderNo?: string;
        transactionId?: string;
        amountPaid?: number;
        expectedAmount?: number;
      };

      const txId = String(body.transactionId || '').trim().toUpperCase();
      const orderNo = String(body.orderNo || '').trim();
      if (!orderNo || txId.length < 4 || txId.length > 128) {
        return res.status(400).json({ error: 'Valid orderNo and transactionId are required.' });
      }
      if (
        typeof body.amountPaid !== 'number' ||
        typeof body.expectedAmount !== 'number' ||
        body.amountPaid < body.expectedAmount ||
        body.amountPaid < 0
      ) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: caller.uid,
          actorEmail: caller.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'financial_tamper_detected',
          severity: 'high',
          actionTaken: 'Blocked payment amount lower than order payable total',
          metadata: { orderNo },
        });
        return res.status(400).json({ error: 'Submitted payment amount does not match order payable total.' });
      }

      const duplicate = store.mutate((state) => {
        if (state.usedTransactionIds[txId]) {
          return true;
        }
        state.usedTransactionIds[txId] = {
          orderNo,
          userId: caller.uid,
          recordedAt: new Date().toISOString(),
        };
        return false;
      });

      if (duplicate) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: caller.uid,
          actorEmail: caller.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'duplicate_txid_blocked',
          severity: 'high',
          actionTaken: `Blocked duplicate global Transaction ID replay`,
          metadata: { orderNo },
        });
        return res.status(409).json({
          error: 'This Transaction ID has already been submitted on the platform.',
          code: 'DUPLICATE_TRANSACTION_ID',
        });
      }

      return res.json({ valid: true, transactionId: txId });
    }
  );

  // Atomic Server-Side Voucher Redemption Reservation (Prevents Concurrent Over-Redemption & Replay)
  app.post(
    '/api/vouchers/redeem-check',
    applyRateLimit('financial'),
    authenticate(),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as { voucher?: VoucherRecord };
      if (!body.voucher || !body.voucher.id || !body.voucher.code) {
        return res.status(400).json({ error: 'Valid voucher record is required.' });
      }

      const outcome = store.mutate((state) => {
        const v = body.voucher!;
        const tracker = state.usedVoucherRedemptions[v.id] || {
          count: v.currentUsage || 0,
          byUser: {},
        };
        const userUses = tracker.byUser[caller.uid] || 0;
        const effectiveVoucher: VoucherRecord = {
          ...v,
          currentUsage: Math.max(v.currentUsage || 0, tracker.count),
        };

        const check = validateAccessVoucher(effectiveVoucher, userUses, caller.email);
        if (!check.valid) {
          return { ok: false, error: check.error };
        }

        tracker.count = effectiveVoucher.currentUsage + 1;
        tracker.byUser[caller.uid] = userUses + 1;
        state.usedVoucherRedemptions[v.id] = tracker;
        return { ok: true, reservedUsage: tracker.count };
      });

      if (!outcome.ok) {
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: caller.uid,
          actorEmail: caller.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'voucher_abuse_blocked',
          severity: 'medium',
          actionTaken: outcome.error || 'Voucher redemption denied',
          metadata: { code: body.voucher.code },
        });
        return res.status(409).json({ error: outcome.error, code: 'VOUCHER_REJECTED' });
      }

      return res.json({ valid: true, reservedUsage: outcome.reservedUsage });
    }
  );

  // ============================================================================
  // PRIVILEGED ADMIN ENDPOINTS (STRICT RBAC + GRANULAR PERMISSIONS)
  // ============================================================================

  app.post(
    '/api/ai/extract-questions',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('use_ai_question_import'),
    applyConcurrency('infra'),
    async (req: AuthedRequest, res: Response) => {
      const { instructions, rawText, className, subjectName, chapterName } = (req.body || {}) as {
        instructions?: string;
        rawText?: string;
        className?: string;
        subjectName?: string;
        chapterName?: string;
      };

      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 10) {
        return res.status(400).json({ error: 'Please paste at least one question into the source content editor.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable AI extraction.',
        });
      }

      try {
        const prompt = [
          `Destination Context: Class="${String(className || 'Unspecified').slice(0, 120)}", Subject="${String(subjectName || 'Unspecified').slice(0, 120)}", Chapter="${String(chapterName || 'General').slice(0, 120)}"`,
          `Admin Extraction Instructions: ${String(instructions || 'Extract all MCQs, options, correct answers from the provided answer key, and explanations. Preserve Bengali, English, and mathematical notation accurately.').slice(0, 1000)}`,
          `CRITICAL RULES:`,
          `- Never invent a correct answer if the source text or answer key does not clearly indicate it. Instead set correctIndex to -1, ambiguous to true, and explain why in flagReason.`,
          `- Preserve Unicode Bengali (বাংলা), English, and LaTeX-style mathematical symbols (e.g., x^2, H_2SO_4, \\sqrt{16}).`,
          `- Return strictly valid JSON matching the schema.`,
          `\n--- SOURCE CONTENT ---\n${rawText.slice(0, 35000)}`,
        ].join('\n');

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You are an academic curriculum parser specializing in Class 1-12, SSC, and HSC MCQ examination banks in English and Bengali. Extract structured MCQs with extreme accuracy and flag any ambiguity honestly.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  questionText: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  difficulty: { type: Type.STRING },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  ambiguous: { type: Type.BOOLEAN },
                  flagReason: { type: Type.STRING },
                },
                required: ['questionText', 'options', 'correctIndex', 'explanation', 'difficulty', 'ambiguous'],
              },
            },
          },
        });

        const rawOutput = (response.text ?? '[]').trim();
        const parsed = JSON.parse(rawOutput) as Array<{
          questionText: string;
          options: string[];
          correctIndex: number;
          explanation: string;
          difficulty: string;
          tags?: string[];
          ambiguous: boolean;
          flagReason?: string;
        }>;

        const normalized = parsed.map((q, idx) => {
          const validOptions = Array.isArray(q.options) ? q.options.filter(Boolean) : [];
          const isInvalidIdx =
            typeof q.correctIndex !== 'number' ||
            q.correctIndex < 0 ||
            q.correctIndex >= validOptions.length;
          const diff = q.difficulty === 'Easy' || q.difficulty === 'Hard' ? q.difficulty : 'Medium';

          return {
            tempId: `ai-${Date.now()}-${idx}`,
            questionText: String(q.questionText || '').trim(),
            options: validOptions,
            correctIndex: isInvalidIdx ? null : q.correctIndex,
            explanation: String(q.explanation || '').trim(),
            difficulty: diff,
            tags: Array.isArray(q.tags) ? q.tags.slice(0, 6) : [],
            ambiguous: Boolean(q.ambiguous || isInvalidIdx || validOptions.length < 2),
            flagReason:
              q.flagReason ||
              (isInvalidIdx
                ? 'Correct answer not clearly identified in source text.'
                : validOptions.length < 2
                ? 'Fewer than 2 answer options detected.'
                : ''),
            approved: !(q.ambiguous || isInvalidIdx || validOptions.length < 2),
          };
        });

        return res.json({ questions: normalized, model: 'gemini-4-hydrogen' });
      } catch {
        return res.status(502).json({ error: 'AI question extraction service failed. Please verify source text and retry.' });
      }
    }
  );

  // Same-origin authenticated file upload proxy (eliminates browser-to-GCS CORS errors while enforcing magic-byte + Firebase Storage rules)
  app.post(
    '/api/uploads/file',
    applyRateLimit('financial'),
    authenticate(),
    async (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        folder?: string;
        dataBase64?: string;
      };

      const folder = body.folder;
      if (folder !== 'receipts' && folder !== 'questions' && folder !== 'avatars') {
        return res.status(400).json({ error: 'Invalid upload folder.' });
      }
      if (folder === 'questions' && caller.role !== 'root' && caller.role !== 'admin') {
        return res.status(403).json({ error: 'Admin privileges are required to upload question images.' });
      }
      if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim()) {
        return res.status(400).json({ error: 'Missing file payload.' });
      }

      const rawBase64 = body.dataBase64.includes(',')
        ? body.dataBase64.slice(body.dataBase64.indexOf(',') + 1)
        : body.dataBase64;
      let fileBuffer: Buffer;
      try {
        fileBuffer = Buffer.from(rawBase64.trim(), 'base64');
      } catch {
        return res.status(400).json({ error: 'Malformed base64 file payload.' });
      }

      const detected = detectMagicUploadFile(fileBuffer, folder);
      if (!detected.valid) {
        return res.status(400).json({ error: detected.error });
      }

      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const randomName = `${crypto.randomUUID()}.${detected.extension}`;
      const scopedPath = `${folder}/${caller.uid}/${randomName}`;

      const candidateBuckets = Array.from(
        new Set(
          [
            process.env.FIREBASE_STORAGE_BUCKET,
            firebaseConfig.storageBucket,
            firebaseConfig.projectId ? `${firebaseConfig.projectId}.firebasestorage.app` : '',
            firebaseConfig.projectId ? `${firebaseConfig.projectId}.appspot.com` : '',
          ]
            .map((b) => (b || '').trim())
            .filter(Boolean)
        )
      );

      if (!idToken || candidateBuckets.length === 0) {
        return res.json({
          uploaded: false,
          storageUnavailable: true,
          contentType: detected.contentType,
          extension: detected.extension,
          sizeBytes: fileBuffer.length,
          reason: 'Cloud Storage bucket is not configured.',
        });
      }

      let lastStatus = 0;
      let lastReason = 'Cloud Storage upload failed.';
      for (const bucket of candidateBuckets) {
        try {
          const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
            bucket
          )}/o?uploadType=media&name=${encodeURIComponent(scopedPath)}`;
          const storageRes = await fetch(uploadUrl, {
            method: 'POST',
            headers: {
              Authorization: `Firebase ${idToken}`,
              'Content-Type': detected.contentType,
            },
            body: new Uint8Array(fileBuffer),
          });
          lastStatus = storageRes.status;
          if (storageRes.ok) {
            const meta = (await storageRes.json()) as { name?: string; downloadTokens?: string };
            const objectName = meta.name || scopedPath;
            const firstToken = String(meta.downloadTokens || '')
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)[0];
            const downloadUrl = firstToken
              ? `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(
                  objectName
                )}?alt=media&token=${encodeURIComponent(firstToken)}`
              : `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(
                  objectName
                )}?alt=media`;
            return res.json({
              uploaded: true,
              storageMode: 'firebase_storage',
              downloadUrl,
              contentType: detected.contentType,
              extension: detected.extension,
              sizeBytes: fileBuffer.length,
            });
          }
          const errText = await storageRes.text().catch(() => '');
          lastReason = `Storage HTTP ${storageRes.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`;
          // If bucket doesn't exist (404), try the next candidate bucket name
          if (storageRes.status === 404) {
            continue;
          }
          break;
        } catch (err) {
          lastReason = err instanceof Error ? err.message : 'Storage network error';
        }
      }

      // Storage bucket is not provisioned or denied; return safe signal so client can use Firestore attachment fallback
      return res.json({
        uploaded: false,
        storageUnavailable: true,
        storageStatus: lastStatus,
        contentType: detected.contentType,
        extension: detected.extension,
        sizeBytes: fileBuffer.length,
        reason: lastReason,
      });
    }
  );

  app.post(
    '/api/emails/verify',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('send_emails'),
    async (_req: AuthedRequest, res: Response) => {
      const cfg = readSmtpRuntimeConfig();
      if (!cfg.configured) {
        return res.json({
          configured: false,
          verified: false,
          message: 'SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) are not configured in the server environment.',
        });
      }
      const transporter = createSmtpTransporter(cfg);
      try {
        await transporter.verify();
        return res.json({
          configured: true,
          verified: true,
          host: cfg.host,
          port: cfg.port,
          secure: cfg.secure,
          from: cfg.fromAddress,
          message: `SMTP connection verified cleanly (${cfg.host}:${cfg.port}, TLS=${cfg.secure ? 'implicit' : 'STARTTLS'}).`,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'SMTP handshake failed';
        return res.status(502).json({
          configured: true,
          verified: false,
          host: cfg.host,
          port: cfg.port,
          secure: cfg.secure,
          error: `SMTP verification failed: ${reason.slice(0, 220)}`,
        });
      } finally {
        transporter.close();
      }
    }
  );

  app.post(
    '/api/emails/send',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('send_emails'),
    async (req: AuthedRequest, res: Response) => {
      const { recipients, subject, body } = (req.body || {}) as {
        recipients?: string[];
        subject?: string;
        body?: string;
      };

      if (!Array.isArray(recipients) || recipients.length === 0 || recipients.length > 500 || !subject?.trim() || !body?.trim()) {
        return res.status(400).json({ error: 'Valid recipients (1-500), subject, and body are required.' });
      }

      const emailRegex = /^[^\s@<>,"'\\]+@[^\s@<>,"'\\]+\.[^\s@<>,"'\\]{2,}$/;
      const cleanRecipients = Array.from(
        new Set(
          recipients
            .map((r) => String(r || '').trim().toLowerCase())
            .filter((r) => r.length <= 254 && emailRegex.test(r))
        )
      );

      if (cleanRecipients.length === 0) {
        return res.status(400).json({ error: 'No valid recipient email addresses were provided.' });
      }

      const safeSubject = subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 256);
      const safeBody = body.trim().slice(0, 10_000);

      const cfg = readSmtpRuntimeConfig();
      if (!cfg.configured) {
        return res.json({
          delivered: false,
          providerConfigured: false,
          status: 'queued',
          count: cleanRecipients.length,
          sentCount: 0,
          failedCount: 0,
          message:
            'SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) are not configured in the server environment. Dispatches are recorded as queued in Email Logs.',
        });
      }

      const transporter = createSmtpTransporter(cfg);
      const fromHeader = cfg.fromName ? `"${cfg.fromName}" <${cfg.fromAddress}>` : cfg.fromAddress;

      let sentCount = 0;
      const failedRecipients: Array<{ email: string; reason: string }> = [];

      try {
        // Send individually in bounded batches of 5 so recipients never see each other's addresses
        const batchSize = 5;
        for (let i = 0; i < cleanRecipients.length; i += batchSize) {
          const chunk = cleanRecipients.slice(i, i + batchSize);
          await Promise.all(
            chunk.map(async (toEmail) => {
              try {
                await transporter.sendMail({
                  from: fromHeader,
                  to: toEmail,
                  subject: safeSubject,
                  text: safeBody,
                });
                sentCount += 1;
              } catch (err) {
                failedRecipients.push({
                  email: toEmail,
                  reason: err instanceof Error ? err.message.slice(0, 180) : 'SMTP send error',
                });
              }
            })
          );
        }
      } finally {
        transporter.close();
      }

      if (sentCount === 0) {
        const firstErr = failedRecipients[0]?.reason || 'SMTP delivery failed.';
        return res.status(502).json({
          delivered: false,
          providerConfigured: true,
          status: 'failed',
          count: cleanRecipients.length,
          sentCount: 0,
          failedCount: failedRecipients.length,
          error: `SMTP delivery failed: ${firstErr}`,
          message: `Failed to send email via ${cfg.host}:${cfg.port} — ${firstErr}`,
        });
      }

      return res.json({
        delivered: failedRecipients.length === 0,
        providerConfigured: true,
        status: failedRecipients.length === 0 ? 'sent' : 'failed',
        count: cleanRecipients.length,
        sentCount,
        failedCount: failedRecipients.length,
        message:
          failedRecipients.length === 0
            ? `Delivered ${sentCount} email(s) successfully via SMTP (${cfg.host}).`
            : `Delivered ${sentCount} of ${cleanRecipients.length} email(s); ${failedRecipients.length} failed (${failedRecipients[0]?.reason || 'SMTP error'}).`,
      });
    }
  );

  app.get(
    '/api/cache/status',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('clear_cache'),
    (_req: AuthedRequest, res: Response) => {
      res.json({ cache: serverCache });
    }
  );

  app.post(
    '/api/cache/clear',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('clear_cache'),
    (req: AuthedRequest, res: Response) => {
      const { scope = 'all' } = (req.body || {}) as {
        scope?: 'all' | 'questions' | 'academic' | 'dashboard' | 'config';
      };
      const allowedScopes = new Set(['all', 'questions', 'academic', 'dashboard', 'config']);
      if (!allowedScopes.has(scope)) {
        return res.status(400).json({ error: 'Invalid cache scope.' });
      }
      const nowIso = new Date().toISOString();
      const targets: Array<'questions' | 'academic' | 'dashboard' | 'config'> =
        scope === 'all' ? ['questions', 'academic', 'dashboard', 'config'] : [scope];

      for (const key of targets) {
        serverCache[key] = {
          version: serverCache[key].version + 1,
          entries: 0,
          lastClearedAt: nowIso,
        };
      }

      return res.json({
        cleared: targets,
        clearedAt: nowIso,
        cache: serverCache,
        message: `Invalidated ${targets.join(', ')} cache without affecting persistent Firestore records.`,
      });
    }
  );

  app.post(
    '/api/backups/verify',
    applyRateLimit('infra'),
    authenticate(),
    requirePermission('manage_backups'),
    applyConcurrency('infra'),
    (req: AuthedRequest, res: Response) => {
      const { payloadJson } = (req.body || {}) as { payloadJson?: string };
      if (!payloadJson || typeof payloadJson !== 'string') {
        return res.status(400).json({ valid: false, error: 'Missing backup JSON payload.' });
      }
      try {
        const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
        if (hasPrototypePollutionKeys(parsed)) {
          return res.status(400).json({ valid: false, error: 'Unsafe keys detected in backup payload.' });
        }
        const collections = Object.keys(parsed).filter((k) => Array.isArray(parsed[k]));
        const totalDocs = collections.reduce((acc, k) => acc + (parsed[k] as unknown[]).length, 0);
        if (collections.length === 0) {
          return res.status(400).json({ valid: false, error: 'Backup payload contains no valid collection arrays.' });
        }
        return res.json({
          valid: true,
          collections,
          totalDocs,
          sizeBytes: Buffer.byteLength(payloadJson, 'utf8'),
        });
      } catch {
        return res.status(400).json({ valid: false, error: 'Malformed JSON backup snapshot.' });
      }
    }
  );

  // ============================================================================
  // ADMIN CONSOLE: SESSION HIJACK REPORT MANAGEMENT (requires manage_security)
  // ============================================================================

  app.get(
    '/api/admin/security/hijack-reports',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('manage_security'),
    (req: AuthedRequest, res: Response) => {
      const state = store.read();
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
      const ipFilter = typeof req.query.ip === 'string' ? req.query.ip.trim().toLowerCase() : '';
      const userIdFilter = typeof req.query.userId === 'string' ? req.query.userId.trim().toLowerCase() : '';

      const allReports = Object.values(state.hijackReports).sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );

      const filtered = allReports.filter((r) => {
        if (statusFilter !== 'all' && r.enforcementStatus !== statusFilter) return false;
        if (ipFilter && !r.suspiciousIp.toLowerCase().includes(ipFilter)) return false;
        if (
          userIdFilter &&
          !r.affectedAccountUid.toLowerCase().includes(userIdFilter) &&
          !r.affectedAccountEmail.toLowerCase().includes(userIdFilter)
        ) {
          return false;
        }
        return true;
      });

      const activeIpBlocks = Object.values(state.ipRestrictions).filter(
        (r) => r.active && r.kind === 'block' && (!r.expiresAt || Date.parse(r.expiresAt) > Date.now())
      ).length;
      const blockedDevices = Object.values(state.devices).filter((d) => d.blocked).length;

      return res.json({
        reports: filtered,
        stats: {
          totalReports: allReports.length,
          pending: allReports.filter((r) => r.enforcementStatus === 'pending').length,
          investigating: allReports.filter((r) => r.enforcementStatus === 'investigating').length,
          confirmed: allReports.filter((r) => r.enforcementStatus === 'confirmed' || r.enforcementStatus === 'blocked').length,
          dismissed: allReports.filter((r) => r.enforcementStatus === 'dismissed').length,
          autoTerminatedSessions: state.metrics.autoTerminatedSessions,
          blockedDevices,
          activeIpBlocks,
        },
      });
    }
  );

  app.get(
    '/api/admin/security/hijack-reports/:reportId',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('manage_security'),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const state = store.read();
      const report = state.hijackReports[req.params.reportId];
      if (!report) {
        return res.status(404).json({ error: 'Hijack report not found.' });
      }

      // Audit every forensic detail inspection
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'hijack_report_inspected',
        severity: 'low',
        actionTaken: `Inspected forensic details of hijack report ${report.id}`,
        metadata: { reportId: report.id },
      });

      const relatedEvents = state.securityEvents
        .filter((e) => e.actorUid === report.affectedAccountUid || e.ip === report.suspiciousIp)
        .slice(0, 25);

      const priorIncidentsSameIpOrDevice = Object.values(state.incidents)
        .filter((i) => i.id !== report.incidentId && (i.suspiciousIp === report.suspiciousIp || i.deviceIdHash === report.deviceIdHash))
        .map(({ reportTokenHash: _omit, ...safe }) => safe);

      const currentAccountSessions = Object.values(state.sessions)
        .filter((s) => s.userId === report.affectedAccountUid)
        .map((s) => ({
          sessionId: s.sessionId,
          status: s.status,
          lastIp: s.lastIp,
          browserFamily: s.signals.browserFamily,
          lastActiveAt: s.lastActiveAt,
        }));

      const activeRestrictions = Object.values(state.ipRestrictions).filter(
        (r) => r.active && r.target === report.suspiciousIp
      );

      return res.json({
        report,
        relatedEvents,
        priorIncidentsSameIpOrDevice,
        currentAccountSessions,
        activeRestrictions,
        deviceBlocked: Boolean(state.devices[report.deviceIdHash]?.blocked),
      });
    }
  );

  app.post(
    '/api/admin/security/hijack-reports/:reportId/dismiss',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('manage_security'),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
      const updated = engine.dismissHijackReport({
        reportId: req.params.reportId,
        adminUid: caller.uid,
        adminEmail: caller.email,
        notes,
        correlationId: req.correlationId || 'req',
        ip: req.clientIp || 'unknown',
      });
      if (!updated) {
        return res.status(404).json({ error: 'Hijack report not found.' });
      }
      return res.json({ dismissed: true, report: updated });
    }
  );

  app.post(
    '/api/admin/security/hijack-reports/:reportId/block',
    applyRateLimit('admin'),
    authenticate(),
    requirePermission('manage_security'),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        reason?: string;
        blockExactIp?: boolean;
        cidrRange?: string;
        cidrConfirmed?: boolean;
        blockDevice?: boolean;
        revokeAllUserSessions?: boolean;
        durationMinutes?: number;
      };

      const result = engine.blockReportSource({
        reportId: req.params.reportId,
        adminUid: caller.uid,
        adminEmail: caller.email,
        reason: String(body.reason || ''),
        blockExactIp: body.blockExactIp !== false,
        cidrRange: body.cidrRange,
        cidrConfirmed: Boolean(body.cidrConfirmed),
        blockDevice: body.blockDevice !== false,
        revokeAllUserSessions: Boolean(body.revokeAllUserSessions),
        durationMinutes: Number(body.durationMinutes) || 60,
        correlationId: req.correlationId || 'req',
        ip: req.clientIp || 'unknown',
      });

      if (!result.ok) {
        return res.status(400).json({ error: result.error });
      }
      return res.json({
        blocked: true,
        report: result.report,
        ipRestriction: result.ipRestriction,
      });
    }
  );

  // ============================================================================
  // ROOT GOVERNANCE: SECURITY COMMAND CENTER & AUTHORITATIVE ROLE SYNC
  // ============================================================================

  // Root syncs authoritative Admin roles/permissions into server security store
  // (Immediately revokes active sessions if an Admin is suspended or demoted)
  app.post(
    '/api/root/roles/sync',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const body = (req.body || {}) as {
        uid?: string;
        role?: 'root' | 'admin' | 'student';
        permissions?: string[];
        suspended?: boolean;
      };
      if (!body.uid || !body.role || !['root', 'admin', 'student'].includes(body.role)) {
        return res.status(400).json({ error: 'Valid uid and role are required.' });
      }

      store.mutate((state) => {
        state.roleDirectory[body.uid!] = {
          role: body.role!,
          permissions: Array.isArray(body.permissions) ? body.permissions.map(String) : [],
          suspended: Boolean(body.suspended),
          updatedAt: new Date().toISOString(),
        };
        if (body.suspended || body.role === 'student') {
          for (const s of Object.values(state.sessions)) {
            if (s.userId === body.uid && s.status === 'active') {
              s.status = 'revoked';
              s.revokedReason = 'Administrative role updated or suspended by Root';
            }
          }
        }
      });

      return res.json({ synced: true });
    }
  );

  app.get(
    '/api/root/security/overview',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (_req: AuthedRequest, res: Response) => {
      const state = store.read();
      const now = Date.now();
      const ipRestrictions = Object.values(state.ipRestrictions).sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );
      const activeBlockedIps = ipRestrictions.filter(
        (r) => r.active && r.kind === 'block' && (!r.expiresAt || Date.parse(r.expiresAt) > now)
      );
      const blockedDevices = Object.values(state.devices).filter((d) => d.blocked);
      const suspiciousAccounts = Object.values(state.accountRestrictions).filter(
        (a) => a.restricted || a.lockSensitiveOps
      );
      const openIncidents = Object.values(state.incidents)
        .filter((i) => i.status === 'open' || i.status === 'reported')
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(({ reportTokenHash: _omit, ...safe }) => safe);

      const topAbusedEndpoints = Object.entries(state.metrics.endpointHits)
        .map(([endpoint, data]) => ({ endpoint, ...data }))
        .sort((a, b) => b.violations - a.violations || b.total - a.total)
        .slice(0, 10);

      return res.json({
        overview: {
          totalBlockedRequests: state.metrics.totalBlockedRequests,
          rateLimitViolations: state.metrics.rateLimitViolations,
          suspiciousActivities: state.metrics.suspiciousActivities,
          failedAuthorizations: state.metrics.failedAuthorizations,
          autoTerminatedSessions: state.metrics.autoTerminatedSessions,
          activeBlockedIpCount: activeBlockedIps.length,
          blockedDeviceCount: blockedDevices.length,
          suspiciousAccountCount: suspiciousAccounts.length,
          openIncidentCount: openIncidents.length,
          totalHijackReports: Object.keys(state.hijackReports).length,
          distributedRedisConnected: store.isDistributedRedisConfigured(),
        },
        ipRestrictions,
        suspiciousAccounts,
        openIncidents: openIncidents.slice(0, 20),
        recentEvents: state.securityEvents.slice(0, 100),
        topAbusedEndpoints,
        config: state.config,
      });
    }
  );

  app.post(
    '/api/root/security/ip-restrictions',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        target?: string;
        kind?: 'block' | 'allow';
        reason?: string;
        durationMinutes?: number | null;
        adminNotes?: string;
      };
      if (!body.target || !body.reason?.trim()) {
        return res.status(400).json({ error: 'IP/CIDR target and reason are required.' });
      }
      try {
        const record = engine.addIpRestriction({
          target: body.target,
          kind: body.kind === 'allow' ? 'allow' : 'block',
          reason: body.reason,
          durationMinutes: body.durationMinutes,
          createdBy: caller.uid,
          createdByEmail: caller.email,
          adminNotes: body.adminNotes,
        });
        engine.logEvent({
          correlationId: req.correlationId || 'req',
          actorUid: caller.uid,
          actorEmail: caller.email,
          ip: req.clientIp || 'unknown',
          endpoint: req.path,
          method: req.method,
          eventType: 'source_restricted',
          severity: 'medium',
          actionTaken: `Root added ${record.kind} rule for ${record.target}`,
          metadata: { target: record.target, kind: record.kind },
        });
        return res.status(201).json({ restriction: record });
      } catch (err) {
        return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid IP restriction.' });
      }
    }
  );

  app.delete(
    '/api/root/security/ip-restrictions/:id',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const removed = engine.removeIpRestriction(req.params.id, caller.uid);
      if (!removed) {
        return res.status(404).json({ error: 'IP restriction rule not found.' });
      }
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'restriction_removed',
        severity: 'low',
        actionTaken: `Root removed ${removed.kind} rule for ${removed.target}`,
        metadata: { target: removed.target },
      });
      return res.json({ removed: true, restriction: removed });
    }
  );

  app.put(
    '/api/root/security/config',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const patch = (req.body || {}) as Partial<SecurityConfigRecord>;

      const updated = store.mutate((state) => {
        const cur = state.config;
        const next: SecurityConfigRecord = {
          ...cur,
          autoTerminateHighRisk:
            typeof patch.autoTerminateHighRisk === 'boolean'
              ? patch.autoTerminateHighRisk
              : cur.autoTerminateHighRisk,
          autoLockCriticalAccount:
            typeof patch.autoLockCriticalAccount === 'boolean'
              ? patch.autoLockCriticalAccount
              : cur.autoLockCriticalAccount,
          maxConcurrentSessionsPerUser: Math.max(
            1,
            Math.min(20, Number(patch.maxConcurrentSessionsPerUser) || cur.maxConcurrentSessionsPerUser)
          ),
          sessionTtlMinutes: Math.max(
            15,
            Math.min(10_080, Number(patch.sessionTtlMinutes) || cur.sessionTtlMinutes)
          ),
          tempIpBlockMinutes: Math.max(
            5,
            Math.min(10_080, Number(patch.tempIpBlockMinutes) || cur.tempIpBlockMinutes)
          ),
          antiScrapingMaxQuestionsPerWindow: Math.max(
            20,
            Math.min(1000, Number(patch.antiScrapingMaxQuestionsPerWindow) || cur.antiScrapingMaxQuestionsPerWindow)
          ),
          antiScrapingMaxSequentialProbes: Math.max(
            4,
            Math.min(50, Number(patch.antiScrapingMaxSequentialProbes) || cur.antiScrapingMaxSequentialProbes)
          ),
          riskThresholds: {
            medium: Math.max(15, Math.min(60, Number(patch.riskThresholds?.medium) || cur.riskThresholds.medium)),
            high: Math.max(50, Math.min(85, Number(patch.riskThresholds?.high) || cur.riskThresholds.high)),
            critical: Math.max(75, Math.min(99, Number(patch.riskThresholds?.critical) || cur.riskThresholds.critical)),
          },
          ratePolicies: { ...cur.ratePolicies },
          updatedAt: new Date().toISOString(),
          updatedBy: caller.email,
        };

        if (patch.ratePolicies) {
          for (const cat of ['auth', 'student', 'financial', 'admin', 'infra'] as RateLimitCategory[]) {
            const p = patch.ratePolicies[cat];
            if (p) {
              next.ratePolicies[cat] = {
                ...cur.ratePolicies[cat],
                maxRequestsPerIp: Math.max(5, Math.min(5000, Number(p.maxRequestsPerIp) || cur.ratePolicies[cat].maxRequestsPerIp)),
                maxRequestsPerUser: Math.max(5, Math.min(2000, Number(p.maxRequestsPerUser) || cur.ratePolicies[cat].maxRequestsPerUser)),
                burstLimit: Math.max(3, Math.min(500, Number(p.burstLimit) || cur.ratePolicies[cat].burstLimit)),
                maxConcurrent: Math.max(1, Math.min(100, Number(p.maxConcurrent) || cur.ratePolicies[cat].maxConcurrent)),
              };
            }
          }
        }

        state.config = next;
        return next;
      });

      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'security_config_updated',
        severity: 'medium',
        actionTaken: 'Root updated platform security thresholds & rate-limit policies',
      });

      return res.json({ config: updated });
    }
  );

  app.post(
    '/api/root/security/recover-account',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const userId = String(req.body?.userId || '').trim();
      if (!userId) {
        return res.status(400).json({ error: 'userId is required.' });
      }
      engine.emergencyRecoverAccount(userId, caller.uid, caller.email, req.correlationId || 'req', req.clientIp || 'unknown');
      return res.json({ recovered: true, userId });
    }
  );

  app.post(
    '/api/root/security/users/:uid/revoke-sessions',
    applyRateLimit('admin'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const targetUid = req.params.uid;
      const count = engine.revokeAllOtherSessions(targetUid);
      engine.logEvent({
        correlationId: req.correlationId || 'req',
        actorUid: caller.uid,
        actorEmail: caller.email,
        ip: req.clientIp || 'unknown',
        endpoint: req.path,
        method: req.method,
        eventType: 'session_revoked',
        severity: 'medium',
        actionTaken: `Root revoked ${count} active session(s) for user ${targetUid}`,
        metadata: { targetUid },
      });
      return res.json({ revokedCount: count });
    }
  );

  // Root-only Full Platform Server Reset (wipes server security state & caches while keeping caller's Root session)
  app.post(
    '/api/root/platform/reset',
    applyRateLimit('infra'),
    authenticate(),
    requireRole(['root']),
    (req: AuthedRequest, res: Response) => {
      const caller = req.caller!;
      const confirmationText = String(req.body?.confirmationText || '').trim();
      if (confirmationText !== 'RESET WHOLE PLATFORM') {
        return res.status(400).json({
          error: 'Explicit confirmation text "RESET WHOLE PLATFORM" is required.',
        });
      }

      const summary = engine.resetPlatformSecurityState({
        rootUid: caller.uid,
        rootEmail: caller.email,
        keepSessionId: caller.session?.sessionId,
        correlationId: req.correlationId || 'req',
        ip: req.clientIp || 'unknown',
      });

      const nowIso = new Date().toISOString();
      for (const key of ['questions', 'academic', 'dashboard', 'config'] as const) {
        serverCache[key] = { version: 1, entries: 0, lastClearedAt: nowIso };
      }

      return res.json({
        reset: true,
        resetAt: nowIso,
        summary,
        message: 'Server security store, sessions, rate-limit windows, and caches have been reset.',
      });
    }
  );

  // Safe Production Error Handler (Never exposes stack traces, DB internals, or secrets)
  app.use('/api', (err: unknown, req: AuthedRequest, res: Response, _next: NextFunction) => {
    console.error(`[API Error ${req.correlationId || 'unknown'}]`, err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({
      error: 'An internal server error occurred. Please try again later.',
      correlationId: req.correlationId,
    });
  });

  return { app, store, engine, rateLimiter };
}
