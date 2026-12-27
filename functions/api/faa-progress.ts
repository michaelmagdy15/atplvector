// Cloudflare Pages Function: GET/PUT /api/faa-progress
// Stores one FAA progress snapshot per authenticated Clerk user in D1.
interface Env {
  DB: any;
  CLERK_ISSUER?: string;
}

const DEFAULT_ISSUER = 'https://flowing-vulture-34.clerk.accounts.dev';

let jwksCache: { iss: string; keys: any[]; fetchedAt: number } | null = null;

const b64urlToBytes = (input: string): Uint8Array => {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
};

const decodeJsonPart = (part: string): any => {
  const bytes = b64urlToBytes(part);
  return JSON.parse(new TextDecoder().decode(bytes));
};

async function getJwks(issuer: string): Promise<any[]> {
  const now = Date.now();
  if (jwksCache && jwksCache.iss === issuer && now - jwksCache.fetchedAt < 60 * 60 * 1000) {
    return jwksCache.keys;
  }
  const res = await fetch(`${issuer}/.well-known/jwks.json`, { cf: { cacheEverything: true, cacheTtl: 3600 } } as any);
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const json: any = await res.json();
  const keys = Array.isArray(json?.keys) ? json.keys : [];
  jwksCache = { iss: issuer, keys, fetchedAt: now };
  return keys;
}

async function verifyClerkToken(request: Request, env: Env): Promise<string | null> {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header: any;
  let payload: any;
  try {
    header = decodeJsonPart(parts[0]);
    payload = decodeJsonPart(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== 'RS256') return null;

  const issuer = (env.CLERK_ISSUER || DEFAULT_ISSUER).replace(/\/$/, '');
  if (!payload || payload.iss !== issuer) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp < nowSec - 30) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) return null;
  if (typeof payload.sub !== 'string' || !payload.sub) return null;

  const keys = await getJwks(issuer);
  const jwk = keys.find((k: any) => k.kid === header.kid) || (keys.length === 1 ? keys[0] : null);
  if (!jwk) return null;

  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: jwk.alg || 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, b64urlToBytes(parts[2]), data);
    return ok ? payload.sub : null;
  } catch {
    return null;
  }
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

export async function onRequestGet(context: any): Promise<Response> {
  const env: Env = context.env;
  if (!env.DB) return jsonResponse({ error: 'D1 binding DB is not configured' }, 500);
  const userId = await verifyClerkToken(context.request, env);
  if (!userId) return jsonResponse({ error: 'Unauthorized' }, 401);

  const row = await env.DB.prepare('SELECT data, updated_at FROM faa_progress WHERE user_id = ?')
    .bind(userId)
    .first();
  if (!row) return jsonResponse({ data: null, updatedAt: 0 });

  let data: Record<string, string> = {};
  try {
    data = JSON.parse(row.data || '{}');
  } catch {
    data = {};
  }
  return jsonResponse({ data, updatedAt: Number(row.updated_at) || 0 });
}

export async function onRequestPut(context: any): Promise<Response> {
  const env: Env = context.env;
  if (!env.DB) return jsonResponse({ error: 'D1 binding DB is not configured' }, 500);
  const userId = await verifyClerkToken(context.request, env);
  if (!userId) return jsonResponse({ error: 'Unauthorized' }, 401);

  let body: any;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }
  const data = body?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return jsonResponse({ error: 'Missing data object' }, 400);
  }
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof key === 'string' && typeof value === 'string' && key.length <= 200) {
      clean[key] = value;
    }
  }
  const updatedAt = Number(body?.updatedAt) || Date.now();
  const serialized = JSON.stringify(clean);
  if (serialized.length > 8 * 1024 * 1024) {
    return jsonResponse({ error: 'Snapshot too large' }, 413);
  }

  await env.DB.prepare(
    `INSERT INTO faa_progress (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  )
    .bind(userId, serialized, updatedAt)
    .run();

  return jsonResponse({ ok: true, updatedAt });
}

export async function onRequest(context: any): Promise<Response> {
  if (context.request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      },
    });
  }
  if (context.request.method === 'GET') return onRequestGet(context);
  if (context.request.method === 'PUT' || context.request.method === 'POST') return onRequestPut(context);
  return jsonResponse({ error: 'Method not allowed' }, 405);
}
