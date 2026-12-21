import type { VercelRequest, VercelResponse } from '@vercel/node';
import { json, methodNotAllowed, sameOrigin } from '../_lib/http.js';
import { clearSession } from '../_lib/session.js';

// POST /api/auth/logout -> forget the Hevy tokens (they live only in the cookie).
export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
  if (!sameOrigin(req)) return json(res, 403, { error: 'bad_origin' });
  clearSession(res);
  json(res, 200, { ok: true });
}
