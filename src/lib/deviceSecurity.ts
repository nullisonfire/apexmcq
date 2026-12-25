/**
 * Client-side Cryptographic Device Identity (WebCrypto ECDSA P-256 + IndexedDB),
 * In-Memory Bound Session Proof-of-Possession Signer, and Magic-Byte Upload Validator.
 *
 * Security design:
 * - Private key is generated with `extractable: false` so JavaScript / XSS cannot export raw key material.
 * - Stored in IndexedDB (not localStorage/sessionStorage).
 * - Bound session ID is held strictly in memory (never written to localStorage).
 */

const DB_NAME = 'apexmcq_device_keystore';
const STORE_NAME = 'device_keys';
const RECORD_KEY = 'primary_p256';

interface StoredDeviceIdentity {
  id: string;
  deviceId: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyJwk: JsonWebKey;
  createdAt: string;
}

let cachedIdentity: StoredDeviceIdentity | null = null;
let identityInitialization: Promise<StoredDeviceIdentity | null> | null = null;
let inMemorySessionId: string | null = null;
let activeCompromiseListener:
  | ((payload: CompromisedSessionAlert) => void)
  | null = null;

export interface CompromisedSessionAlert {
  error: string;
  code: string;
  incident?: {
    id: string;
    detectedAt: string;
    suspiciousIp: string;
    suspiciousDeviceInfo: string;
    reason: string;
    sessionTerminated: boolean;
  };
  oneTimeReportToken?: string;
}

export function setCompromisedSessionListener(
  listener: ((payload: CompromisedSessionAlert) => void) | null
): void {
  activeCompromiseListener = listener;
}

export function emitCompromisedSessionAlert(payload: CompromisedSessionAlert): void {
  inMemorySessionId = null;
  if (activeCompromiseListener) {
    activeCompromiseListener(payload);
  }
}

export function getActiveSessionId(): string | null {
  return inMemorySessionId;
}

export function setActiveSessionId(sessionId: string | null): void {
  inMemorySessionId = sessionId;
}

export function clearActiveSession(): void {
  inMemorySessionId = null;
}

function bytesToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dev-${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return `dev-${Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function openKeyDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredIdentity(): Promise<StoredDeviceIdentity | null> {
  const db = await openKeyDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(RECORD_KEY);
      getReq.onsuccess = () => {
        const rec = getReq.result as StoredDeviceIdentity | undefined;
        if (rec && rec.deviceId && rec.privateKey && rec.publicKeyJwk) {
          resolve(rec);
        } else {
          resolve(null);
        }
      };
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistIdentity(identity: StoredDeviceIdentity): Promise<boolean> {
  const db = await openKeyDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(identity);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

/**
 * Loads or generates a persistent non-exportable WebCrypto ECDSA P-256 device identity.
 */
async function initializeDeviceIdentityUnlocked(): Promise<StoredDeviceIdentity | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;

  const existing = await readStoredIdentity();
  if (existing) return existing;

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify']
  );
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const created: StoredDeviceIdentity = {
    id: RECORD_KEY,
    deviceId: generateDeviceId(),
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    publicKeyJwk,
    createdAt: new Date().toISOString(),
  };

  // Never cache an identity that IndexedDB failed to persist: it would change on
  // reload and no longer match the device registered to the server session.
  const saved = await persistIdentity(created);
  if (!saved) return null;

  return (await readStoredIdentity()) || null;
}

async function initializeDeviceIdentity(): Promise<StoredDeviceIdentity | null> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    const lockManager = (navigator as Navigator & {
      locks?: { request<T>(name: string, callback: () => Promise<T>): Promise<T> };
    }).locks;
    if (lockManager) {
      return lockManager.request('apexmcq-device-identity-v1', initializeDeviceIdentityUnlocked);
    }
  }

  // Fallback for browsers without Web Locks: re-read the persisted winner after
  // writing, and fail closed if storage cannot confirm a durable identity.
  return initializeDeviceIdentityUnlocked();
}

/**
 * Uses one shared initialization promise so simultaneous API requests cannot
 * generate competing device identities during first-time IndexedDB setup.
 */
export async function getOrCreateDeviceIdentity(): Promise<{
  deviceId: string;
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
} | null> {
  if (!cachedIdentity) {
    if (!identityInitialization) {
      identityInitialization = initializeDeviceIdentity()
        .then((identity) => {
          cachedIdentity = identity;
          return identity;
        })
        .finally(() => {
          identityInitialization = null;
        });
    }
    await identityInitialization;
  }

  if (!cachedIdentity) return null;
  return {
    deviceId: cachedIdentity.deviceId,
    publicKeyJwk: cachedIdentity.publicKeyJwk,
    privateKey: cachedIdentity.privateKey,
  };
}

/**
 * Signs an API request with the device's non-exportable P-256 private key.
 * Message format: `${timestampMs}.${METHOD}.${pathWithoutQuery}.${sessionId}`
 */
export async function getSignedSecurityHeaders(
  method: string,
  apiPath: string
): Promise<Record<string, string>> {
  const sessionId = inMemorySessionId;
  if (!sessionId) return {};

  const identity = await getOrCreateDeviceIdentity();
  if (!identity) {
    return { 'X-Apex-Session-Id': sessionId };
  }

  const cleanPath = apiPath.split('?')[0];
  const ts = String(Date.now());
  const payload = new TextEncoder().encode(
    `${ts}.${method.toUpperCase()}.${cleanPath}.${sessionId}`
  );

  try {
    const sigBuffer = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      identity.privateKey,
      payload
    );
    return {
      'X-Apex-Session-Id': sessionId,
      'X-Apex-Device-Id': identity.deviceId,
      'X-Apex-Sig-Ts': ts,
      'X-Apex-Device-Sig': bytesToBase64(sigBuffer),
    };
  } catch {
    return {
      'X-Apex-Session-Id': sessionId,
      'X-Apex-Device-Id': identity.deviceId,
    };
  }
}

export function getClientDeviceMetadata(): {
  platform: string;
  language: string;
  timezone: string;
} {
  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timezone = 'UTC';
  }
  return {
    platform: (navigator.platform || 'Web').slice(0, 64),
    language: (navigator.language || 'en-US').slice(0, 32),
    timezone: timezone.slice(0, 64),
  };
}

export interface ValidatedUpload {
  contentType: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
  extension: 'png' | 'jpg' | 'webp' | 'pdf';
}

const MAX_SIZE_BY_FOLDER: Record<'receipts' | 'questions' | 'avatars', number> = {
  receipts: 4 * 1024 * 1024,
  questions: 3 * 1024 * 1024,
  avatars: 2 * 1024 * 1024,
};

/**
 * Inspects real magic bytes of an uploaded File before allowing Cloud Storage upload.
 * Rejects SVG/HTML/JS/executable spoofing and enforces strict per-folder size limits.
 */
export async function validateUploadFile(
  file: File,
  folder: 'receipts' | 'questions' | 'avatars'
): Promise<ValidatedUpload> {
  if (!file || file.size === 0) {
    throw new Error('Uploaded file is empty.');
  }
  const maxBytes = MAX_SIZE_BY_FOLDER[folder];
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (head.length < 4) {
    throw new Error('File header is too small to verify.');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a;
  if (isPng) {
    return { contentType: 'image/png', extension: 'png' };
  }

  // JPEG: FF D8 FF
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (isJpeg) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }

  // WebP: RIFF....WEBP
  const isWebp =
    head.length >= 12 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50;
  if (isWebp) {
    return { contentType: 'image/webp', extension: 'webp' };
  }

  // PDF: %PDF- (25 50 44 46 2D) — strictly permitted for payment receipts only
  const isPdf =
    head.length >= 5 &&
    head[0] === 0x25 &&
    head[1] === 0x50 &&
    head[2] === 0x44 &&
    head[3] === 0x46 &&
    head[4] === 0x2d;
  if (isPdf) {
    if (folder !== 'receipts') {
      throw new Error('PDF uploads are only allowed for payment receipts.');
    }
    return { contentType: 'application/pdf', extension: 'pdf' };
  }

  throw new Error(
    folder === 'receipts'
      ? 'Unsupported or unrecognized file format. Upload a valid PNG, JPEG, WebP, or PDF receipt.'
      : 'Unsupported or unrecognized image format. Upload a valid PNG, JPEG, or WebP image.'
  );
}
