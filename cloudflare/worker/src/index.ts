interface R2ObjectBody {
  body: ReadableStream;
  httpEtag: string;
  writeHttpMetadata(headers: Headers): void;
}

interface R2BucketBinding {
  put(key: string, value: ArrayBuffer, options: { httpMetadata?: { contentType?: string; contentDisposition?: string }; customMetadata?: Record<string, string> }): Promise<{ size: number }>;
  get(key: string): Promise<R2ObjectBody | null>;
}

export interface Env {
  SUPPORT_FILES: R2BucketBinding;
  FIREBASE_PROJECT_ID: string;
  FIRESTORE_DATABASE_ID: string;
  ALLOWED_ORIGINS: string;
}

const MAX_BYTES = 30 * 1024 * 1024;
const ALLOWED_TYPES = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|webm|ogg|wav)|application\/(pdf|zip|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)|text\/plain)$/i;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const FILE_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

function corsHeaders(request: Request, env: Env): Headers {
  const origin = request.headers.get('Origin') || '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((item) => item.trim()).filter(Boolean);
  const headers = new Headers({
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-File-Name',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'private, no-store',
  });
  if (allowed.includes(origin)) headers.set('Access-Control-Allow-Origin', origin);
  return headers;
}

function response(request: Request, env: Env, body: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = corsHeaders(request, env);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (extra) new Headers(extra).forEach((value, key) => headers.set(key, value));
  return new Response(JSON.stringify(body), { status, headers });
}

async function authorizeConversation(request: Request, env: Env, conversationId: string): Promise<{ uid: string } | Response> {
  const authorization = request.headers.get('Authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return response(request, env, { error: 'Authentication required.' }, 401);

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(env.FIRESTORE_DATABASE_ID)}/documents/support_conversations/${encodeURIComponent(conversationId)}`;
  let result: Response;
  try {
    result = await fetch(url, { headers: { Authorization: `Bearer ${match[1]}` } });
  } catch {
    return response(request, env, { error: 'Could not verify conversation access.' }, 502);
  }
  if (result.status === 401) return response(request, env, { error: 'Your session has expired. Sign in again.' }, 401);
  if (result.status === 403 || result.status === 404) return response(request, env, { error: 'You do not have access to this support conversation.' }, 403);
  if (!result.ok) return response(request, env, { error: 'Conversation authorization is temporarily unavailable.' }, 502);
  const claims = await verifyFirebaseToken(match[1], env.FIREBASE_PROJECT_ID);
  if (!claims) return response(request, env, { error: 'Invalid or expired sign-in token.' }, 401);
  return { uid: claims.uid };
}

// Verify Firebase Auth ID tokens using Google's published Secure Token public keys.
async function verifyFirebaseToken(token: string, projectId: string): Promise<{ uid: string } | null> {
  try {
    const [encodedHeader, encodedPayload, signature] = token.split('.');
    if (!encodedHeader || !encodedPayload || !signature) return null;
    const decode = (value: string) => { const normalized = value.replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))) as Record<string, unknown>; };
    const header = decode(encodedHeader);
    const payload = decode(encodedPayload);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    const now = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}` ||
        typeof payload.sub !== 'string' || !payload.sub || typeof payload.exp !== 'number' || payload.exp <= now ||
        typeof payload.iat !== 'number' || payload.iat > now + 60) return null;

    const keyResponse = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    if (!keyResponse.ok) return null;
    const keySet = await keyResponse.json() as { keys?: Array<JsonWebKey & { kid?: string }> };
    const jwk = keySet.keys?.find((candidate) => candidate.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const data = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
    const normalizedSignature = signature.replace(/-/g, '+').replace(/_/g, '/');
    const sig = Uint8Array.from(atob(normalizedSignature + '='.repeat((4 - normalizedSignature.length % 4) % 4)), (char) => char.charCodeAt(0));
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
    return valid ? { uid: payload.sub } : null;
  } catch {
    return null;
  }
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'attachment';
}

function allowedOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin') || '';
  return env.ALLOWED_ORIGINS.split(',').map((item) => item.trim()).includes(origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      const headers = corsHeaders(request, env);
      if (!allowedOrigin(request, env)) return new Response(null, { status: 403, headers });
      return new Response(null, { status: 204, headers });
    }
    if (!allowedOrigin(request, env)) return response(request, env, { error: 'Origin not allowed.' }, 403);

    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 4 || !['upload', 'file'].includes(parts[0]) ||
        !ID_PATTERN.test(parts[1]) || !ID_PATTERN.test(parts[2]) || !FILE_PATTERN.test(parts[3])) {
      return response(request, env, { error: 'Not found.' }, 404);
    }
    const [action, conversationId, uploaderId, fileId] = parts;
    if (request.method !== (action === 'upload' ? 'PUT' : 'GET')) {
      return response(request, env, { error: 'Method not allowed.' }, 405);
    }

    const auth = await authorizeConversation(request, env, conversationId);
    if (auth instanceof Response) return auth;

    const key = `support/${conversationId}/${uploaderId}/${fileId}`;
    if (action === 'upload') {
      if (auth.uid !== uploaderId) return response(request, env, { error: 'Upload path does not match your account.' }, 403);
      const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      const size = Number(request.headers.get('Content-Length') || 0);
      if (!ALLOWED_TYPES.test(contentType)) return response(request, env, { error: 'This file type is not supported.' }, 415);
      if (size > MAX_BYTES) return response(request, env, { error: 'Files must be 30 MB or smaller.' }, 413);
      if (!request.body) return response(request, env, { error: 'Empty upload.' }, 400);
      const filename = safeName(request.headers.get('X-File-Name') || 'attachment');
      try {
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength === 0) return response(request, env, { error: 'Empty upload.' }, 400);
        if (bytes.byteLength > MAX_BYTES) return response(request, env, { error: 'Files must be 30 MB or smaller.' }, 413);
        const object = await env.SUPPORT_FILES.put(key, bytes, {
          httpMetadata: { contentType, contentDisposition: `inline; filename="${filename}"` },
          customMetadata: { uploaderId: auth.uid, originalName: filename },
        });
        return response(request, env, {
          key, size: object.size, contentType,
          url: `${url.origin}/file/${conversationId}/${uploaderId}/${fileId}`,
        }, 201);
      } catch {
        return response(request, env, { error: 'File upload failed. Please retry.' }, 502);
      }
    }

    const object = await env.SUPPORT_FILES.get(key);
    if (!object) return response(request, env, { error: 'File not found.' }, 404);
    const headers = corsHeaders(request, env);
    object.writeHttpMetadata(headers);
    headers.set('ETag', object.httpEtag);
    headers.set('Cache-Control', 'private, no-store');
    headers.set('Content-Disposition', 'inline');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(object.body, { status: 200, headers });
  },
};
