import { timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { parseCookies, redirectUri, setCookie, tokenRequest, writeSession } from '../_lib/session.js';

function back(res: VercelResponse, error?: string) {
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, error ? `/?auth_error=${encodeURIComponent(error)}` : '/?connected=1');
}

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// GET /api/auth/callback?code=…&state=… (Hevy redirects here after consent)
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const q = req.query;
  const expected = parseCookies(req).rs_state;
  setCookie(res, 'rs_state', '', 0);
  if (typeof q.error === 'string') return back(res, q.error === 'access_denied' ? 'denied' : 'hevy_error');
  const code = typeof q.code === 'string' ? q.code : '';
  const state = typeof q.state === 'string' ? q.state : '';
  if (!code) return back(res, 'missing_code');
  if (!expected || !state || !same(expected, state)) return back(res, 'state_mismatch');
  try {
    const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(req) });
    if (!t.access_token || !t.refresh_token) return back(res, 'token_failed');
    writeSession(res, {
      at: t.access_token,
      rt: t.refresh_token,
      exp: Date.now() + (t.expires_in || 3600) * 1000,
      uid: String(t.user_id ?? ''),
      name: t.username ?? 'Hevy user',
      pic: t.profile_pic ?? null,
      iat: Date.now(),
    });
    back(res);
  } catch (e) {
    console.error('token exchange failed', e instanceof Error ? e.message : e);
    back(res, 'token_failed');
  }
}
