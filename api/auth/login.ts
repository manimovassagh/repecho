import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { redirectUri, setCookie } from '../_lib/session.js';

// GET /api/auth/login -> redirect to Hevy's consent screen.
export default function handler(req: VercelRequest, res: VercelResponse) {
  const clientId = process.env.HEVY_CLIENT_ID;
  if (!clientId) {
    res.status(500).send('HEVY_CLIENT_ID is not configured');
    return;
  }
  const state = randomBytes(24).toString('base64url');
  setCookie(res, 'rs_state', state, 600);
  const url = new URL('https://hevy.com/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri(req));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (process.env.HEVY_SCOPES) url.searchParams.set('scope', process.env.HEVY_SCOPES);
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, url.toString());
}
