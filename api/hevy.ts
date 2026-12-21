import type { VercelRequest, VercelResponse } from '@vercel/node';
import { json, methodNotAllowed, sameOrigin } from './_lib/http.js';
import { allow } from './_lib/ratelimit.js';
import { clearSession, freshSession } from './_lib/session.js';
import { WorkoutBody } from './_lib/workoutSchema.js';

const API = 'https://api.hevyapp.com';

/** The only Hevy endpoints the browser can reach through us. */
const GET_ROUTES: Record<string, { params: string[] }> = {
  routines: { params: ['page', 'pageSize'] },
  exercise_templates: { params: ['page', 'pageSize'] },
  'workouts/count': { params: [] }, // read-workout is included in modify-workout
};

function intParam(v: unknown, min: number, max: number): string | null {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= min && n <= max ? String(n) : null;
}

// /api/hevy?path=routines&page=1&pageSize=10  (GET)
// /api/hevy?path=workouts                     (POST, body = { workout })
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const path = typeof req.query.path === 'string' ? req.query.path : '';
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, 'GET, POST');
  if (req.method === 'POST' && !sameOrigin(req)) return json(res, 403, { error: 'bad_origin' });

  let url: URL;
  let body: string | undefined;
  if (req.method === 'GET') {
    const route = GET_ROUTES[path];
    if (!route) return json(res, 404, { error: 'unknown_path' });
    url = new URL(`${API}/v1/${path}`);
    for (const p of route.params) {
      const v = intParam(req.query[p], 1, p === 'page' ? 1000 : 100);
      if (v) url.searchParams.set(p, v);
    }
  } else {
    if (path !== 'workouts') return json(res, 404, { error: 'unknown_path' });
    const parsed = WorkoutBody.safeParse(req.body);
    if (!parsed.success) return json(res, 400, { error: 'invalid_workout', issues: parsed.error.issues.slice(0, 5) });
    url = new URL(`${API}/v1/workouts`);
    body = JSON.stringify(parsed.data);
  }

  let s;
  try {
    s = await freshSession(req, res);
  } catch {
    return json(res, 503, { error: 'hevy_unavailable' });
  }
  if (!s) return json(res, 401, { error: 'not_connected' });
  // Keep one user from eating the shared per-IP Hevy quota (1000 req / 5 min).
  if (!allow(`hevy:${s.uid}`, 120, 5 * 60_000)) return json(res, 429, { error: 'slow_down' });

  let r: Response;
  try {
    r = await fetch(url, {
      method: req.method,
      headers: {
        authorization: `Bearer ${s.at}`,
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return json(res, 502, { error: 'hevy_unreachable' });
  }
  if (r.status === 401) {
    // Access revoked in Hevy: forget the tokens so the UI shows "Connect" again.
    clearSession(res);
    return json(res, 401, { error: 'not_connected' });
  }
  const text = await r.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: 'bad_upstream_response' };
  }
  if (!r.ok) console.warn('hevy', req.method, path, r.status, text.slice(0, 300));
  json(res, r.status, r.ok ? data : { error: 'hevy_error', status: r.status, detail: data });
}
