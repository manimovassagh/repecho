import type { VercelRequest, VercelResponse } from '@vercel/node';
import { json } from './_lib/http.js';
import { aiAvailable } from './_lib/llm.js';
import { freshSession } from './_lib/session.js';

// GET /api/me -> who is connected (refreshes the Hevy token when needed).
export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const s = await freshSession(req, res);
    if (!s) return json(res, 200, { connected: false });
    json(res, 200, {
      connected: true,
      user: { id: s.uid, name: s.name, pic: s.pic },
      ai: aiAvailable(),
    });
  } catch (e) {
    console.error('session refresh failed', e instanceof Error ? e.message : e);
    json(res, 503, { error: 'hevy_unavailable' });
  }
}
