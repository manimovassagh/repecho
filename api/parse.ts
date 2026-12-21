import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { json, methodNotAllowed, sameOrigin } from './_lib/http.js';
import { aiAvailable, llmParse } from './_lib/llm.js';
import { allow } from './_lib/ratelimit.js';
import { readSession } from './_lib/session.js';

const Body = z.object({
  text: z.string().trim().min(1).max(300),
  unit: z.enum(['kg', 'lb']),
  current: z.object({ id: z.string().max(64), title: z.string().max(120) }).nullable(),
  last_set: z
    .object({ exercise: z.string().max(120), weight: z.number().nullable(), reps: z.number().nullable() })
    .nullable(),
  candidates: z.array(z.object({ id: z.string().max(64), title: z.string().max(120) })).max(40),
});

// POST /api/parse -> { actions } for utterances the local parser was unsure about.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
  if (!sameOrigin(req)) return json(res, 403, { error: 'bad_origin' });
  // Only connected Hevy users can use the AI quota. No token refresh needed here.
  const s = readSession(req);
  if (!s) return json(res, 401, { error: 'not_connected' });
  if (!aiAvailable()) return json(res, 503, { error: 'ai_not_configured' });
  // GitHub Models' free tier is small and shared by all users: keep each user modest.
  if (!allow(`parse:${s.uid}`, 10, 60_000) || !allow(`parse-day:${s.uid}`, 150, 86_400_000)) {
    return json(res, 429, { error: 'slow_down' });
  }
  const body = Body.safeParse(req.body);
  if (!body.success) return json(res, 400, { error: 'invalid_request' });
  try {
    const actions = await llmParse(body.data);
    json(res, 200, { actions });
  } catch (e) {
    console.error('parse failed', e instanceof Error ? `${e.name}: ${e.message}` : e);
    json(res, 502, { error: 'ai_failed' });
  }
}
