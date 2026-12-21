import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export interface Session {
  at: string; // access token
  rt: string; // refresh token
  exp: number; // access token expiry, ms epoch
  uid: string;
  name: string;
  pic: string | null;
  iat: number; // when the user connected, ms epoch
}

/** Sessions older than this need a fresh Hevy login. */
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 60;

const COOKIE = 'ss';
const CHUNK = 3000; // stay well under the 4 KB per-cookie limit
const MAX_CHUNKS = 6;

/**
 * Cookie encryption key. SESSION_SECRET if set, otherwise derived from the Hevy
 * client secret (already a server-only secret), so no extra secret is needed.
 * Rotating either one signs everybody out, which is fine.
 */
function key(): Buffer {
  const own = process.env.SESSION_SECRET;
  if (own && own.length >= 16) return createHash('sha256').update(own).digest();
  const client = process.env.HEVY_CLIENT_SECRET;
  if (!client) throw new Error('HEVY_CLIENT_SECRET is not set');
  return createHash('sha256').update(`repecho-session-v1|${client}`).digest();
}

export function encrypt(obj: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}

export function decrypt<T>(s: string): T | null {
  try {
    const b = Buffer.from(s, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function parseCookies(req: VercelRequest): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const flags = 'Path=/; HttpOnly; Secure; SameSite=Lax';


function pushCookies(res: VercelResponse, cookies: string[]) {
  const prev = res.getHeader('Set-Cookie');
  const list = Array.isArray(prev) ? prev : prev ? [String(prev)] : [];
  res.setHeader('Set-Cookie', [...list, ...cookies]);
}

export function setCookie(res: VercelResponse, name: string, value: string, maxAge: number) {
  pushCookies(res, [`${name}=${encodeURIComponent(value)}; ${flags}; Max-Age=${maxAge}`]);
}

export function writeSession(res: VercelResponse, s: Session) {
  const blob = encrypt(s);
  const chunks: string[] = [];
  for (let i = 0; i < blob.length; i += CHUNK) chunks.push(blob.slice(i, i + CHUNK));
  const month = 60 * 60 * 24 * 30;
  const cookies = chunks.map((c, i) => `${COOKIE}${i}=${c}; ${flags}; Max-Age=${month}`);
  for (let i = chunks.length; i < MAX_CHUNKS; i++) cookies.push(`${COOKIE}${i}=; ${flags}; Max-Age=0`);
  pushCookies(res, cookies);
}

export function clearSession(res: VercelResponse) {
  const cookies: string[] = [];
  for (let i = 0; i < MAX_CHUNKS; i++) cookies.push(`${COOKIE}${i}=; ${flags}; Max-Age=0`);
  pushCookies(res, cookies);
}

export function readSession(req: VercelRequest): Session | null {
  const jar = parseCookies(req);
  let blob = '';
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const part = jar[`${COOKIE}${i}`];
    if (!part) break;
    blob += part;
  }
  const s = blob ? decrypt<Session>(blob) : null;
  if (!s || typeof s.rt !== 'string' || Date.now() - (s.iat ?? 0) > MAX_AGE_MS) return null;
  return s;
}

export function baseUrl(req: VercelRequest): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? 'http' : 'https'}://${host}`;
}

export function redirectUri(req: VercelRequest): string {
  return process.env.HEVY_REDIRECT_URI || `${baseUrl(req)}/api/auth/callback`;
}

export class TokenError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user_id?: string;
  username?: string;
  profile_pic?: string | null;
}

export async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const body = new URLSearchParams({
    ...params,
    client_id: process.env.HEVY_CLIENT_ID ?? '',
    client_secret: process.env.HEVY_CLIENT_SECRET ?? '',
  });
  const r = await fetch('https://hevy.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!r.ok) throw new TokenError(r.status, `token endpoint ${r.status}`);
  return (await r.json()) as TokenResponse;
}

/**
 * Returns a session with a valid access token, refreshing if needed.
 * Refresh tokens are single-use, so the new session is written to the cookie immediately.
 * Returns null (and clears the cookie) if the session is missing or the refresh token was rejected.
 * Throws on temporary failures (network, 5xx, 429) so a hiccup never logs the user out.
 */
export async function freshSession(req: VercelRequest, res: VercelResponse): Promise<Session | null> {
  const s = readSession(req);
  if (!s) return null;
  if (s.exp - Date.now() > 60_000) return s;
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.rt });
    const next: Session = {
      ...s,
      at: t.access_token,
      rt: t.refresh_token,
      exp: Date.now() + t.expires_in * 1000,
    };
    writeSession(res, next);
    return next;
  } catch (e) {
    if (e instanceof TokenError && (e.status === 400 || e.status === 401 || e.status === 403)) {
      clearSession(res);
      return null;
    }
    throw e;
  }
}
