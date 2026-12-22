// A strict stand-in for Hevy (OAuth + API), plugged in below global fetch, so our real
// serverless functions run unchanged. It enforces the documented rules that are easy to
// break: single-use refresh tokens, expiring access tokens, page-size limits, valid sets.

import { ROUTINES, TEMPLATES } from './data.js';

export interface SavedSet {
  type: string;
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
}
export interface SavedWorkout {
  title: string;
  description: string;
  is_private: boolean;
  start_time: string;
  end_time: string;
  exercises: { exercise_template_id: string; superset_id: number | null; sets: SavedSet[] }[];
}

interface User {
  id: string;
  /** Seconds an access token lives. Anything under 60 makes our server refresh on every call. */
  ttl: number;
  access: string | null;
  refresh: string | null;
  usedRefresh: Set<string>;
  refreshes: number;
  reusedRefreshToken: boolean;
  workouts: SavedWorkout[];
  /** Status codes to answer the next POST /v1/workouts calls with. */
  failNext: number[];
  /** Milliseconds each POST /v1/workouts takes. */
  slowMs: number;
}

const users = new Map<string, User>();
let n = 0;

export function user(id: string): User {
  let u = users.get(id);
  if (!u) {
    u = { id, ttl: 3600, access: null, refresh: null, usedRefresh: new Set(), refreshes: 0, reusedRefreshToken: false, workouts: [], failNext: [], slowMs: 0 };
    users.set(id, u);
  }
  return u;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function issue(u: User) {
  u.access = `at.${u.id}.${++n}`;
  u.refresh = `rt.${u.id}.${n}`;
  return json(200, { access_token: u.access, refresh_token: u.refresh, token_type: 'Bearer', expires_in: u.ttl, user_id: u.id, username: u.id, profile_pic: null });
}

function token(form: URLSearchParams): Response {
  if (form.get('client_id') !== process.env.HEVY_CLIENT_ID || form.get('client_secret') !== process.env.HEVY_CLIENT_SECRET) return json(401, { error: 'invalid_client' });
  if (form.get('grant_type') === 'authorization_code') {
    const m = /^code\.(.+)$/.exec(form.get('code') ?? '');
    return m ? issue(user(m[1])) : json(400, { error: 'invalid_grant' });
  }
  const rt = form.get('refresh_token') ?? '';
  const u = users.get(rt.split('.')[1] ?? '');
  if (!u) return json(400, { error: 'invalid_grant' });
  if (rt !== u.refresh) {
    if (u.usedRefresh.has(rt)) u.reusedRefreshToken = true;
    return json(400, { error: 'invalid_grant' });
  }
  u.usedRefresh.add(rt);
  u.refreshes++;
  return issue(u);
}

const RPE = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const intOrNull = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0);

function invalid(w: SavedWorkout): string | null {
  if (!w?.title) return 'title';
  if (!(Date.parse(w.start_time) < Date.parse(w.end_time))) return 'times';
  if (!w.exercises?.length) return 'exercises';
  for (const e of w.exercises) {
    if (!TEMPLATES.some((t) => t.id === e.exercise_template_id)) return `unknown exercise ${e.exercise_template_id}`;
    if (!e.sets?.length) return 'empty exercise';
    for (const s of e.sets) {
      if (!['warmup', 'normal', 'failure', 'dropset'].includes(s.type)) return 'set type';
      if (s.weight_kg !== null && !(typeof s.weight_kg === 'number' && s.weight_kg >= 0)) return 'weight';
      if (![s.reps, s.duration_seconds, s.distance_meters].every(intOrNull)) return 'integer field';
      if (s.rpe !== null && !RPE.includes(s.rpe)) return 'rpe';
    }
  }
  return null;
}

function page(url: URL, max: number, key: string, items: unknown[]): Response {
  const size = Number(url.searchParams.get('pageSize') ?? max);
  const p = Number(url.searchParams.get('page') ?? 1);
  if (size > max || size < 1) return json(400, { error: 'Invalid page size' });
  return json(200, { page: p, page_count: Math.max(1, Math.ceil(items.length / size)), [key]: items.slice((p - 1) * size, p * size) });
}

async function api(url: URL, init: RequestInit): Promise<Response> {
  const auth = new Headers(init.headers).get('authorization') ?? '';
  const u = users.get(auth.split('.')[1] ?? '');
  if (!u || auth !== `Bearer ${u.access}`) return json(401, { error: 'unauthorized' });
  if (init.method === 'POST' && url.pathname === '/v1/workouts') {
    if (u.slowMs) await new Promise((r) => setTimeout(r, u.slowMs));
    const fail = u.failNext.shift();
    if (fail) return fail === 429 ? new Response('', { status: 429 }) : json(fail, { error: 'injected' });
    const { workout } = JSON.parse(String(init.body)) as { workout: SavedWorkout };
    const why = invalid(workout);
    if (why) return json(400, { error: why });
    u.workouts.push(workout);
    return json(201, { workout: [{ id: `w${u.workouts.length}` }] });
  }
  if (url.pathname === '/v1/exercise_templates') return page(url, 100, 'exercise_templates', TEMPLATES);
  if (url.pathname === '/v1/routines') return page(url, 10, 'routines', ROUTINES);
  return json(404, { error: 'not found' });
}

/** Canned GitHub Models answers, keyed by what was said. */
function ai(init: RequestInit): Response {
  const said = /<utterance>(.*)<\/utterance>/s.exec(String(init.body))?.[1] ?? '';
  if (said.includes('ai outage')) return json(500, { error: 'down' });
  const actions =
    said === 'that pressing thing on the bench sixty for ten'
      ? [{ kind: 'add_set', exercise_id: 'BENCH', weight: 60, unit: 'kg', reps: 10 }]
      : [{ kind: 'unknown' }];
  return json(200, { choices: [{ message: { content: JSON.stringify({ actions }) } }] });
}

/** Replaces global fetch: only these three hosts exist, anything else is a test failure. */
export async function fakeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin + url.pathname === 'https://hevy.com/api/token') return token(new URLSearchParams(String(init.body)));
  if (url.origin === 'https://api.hevyapp.com') return api(url, init);
  if (url.origin === 'https://models.github.ai') return ai(init);
  throw new Error(`Unexpected outgoing request to ${url.origin}${url.pathname}`);
}
