// Server-side integration tests: real handlers, fake request/response, fake Hevy (global fetch).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import callback from '../api/auth/callback.js';
import login from '../api/auth/login.js';
import logout from '../api/auth/logout.js';
import hevy from '../api/hevy.js';
import me from '../api/me.js';
import { encrypt, type Session } from '../api/_lib/session.js';

process.env.HEVY_CLIENT_ID = 'client-123';
process.env.HEVY_CLIENT_SECRET = 'test-secret-value';
process.env.APP_URL = 'https://repecho.test';
delete process.env.SESSION_SECRET;
delete process.env.GITHUB_MODELS_TOKEN;

interface Res {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: unknown;
  location?: string;
}

function mkRes(): VercelResponse & Res {
  const r: Res & Record<string, unknown> = { statusCode: 200, headers: {}, body: undefined };
  r.setHeader = (k: string, v: string | string[]) => ((r.headers[k.toLowerCase()] = v), r);
  r.getHeader = (k: string) => r.headers[k.toLowerCase()];
  r.status = (c: number) => ((r.statusCode = c), r);
  r.json = (b: unknown) => ((r.body = b), r);
  r.send = (b: unknown) => ((r.body = b), r);
  r.redirect = (c: number, url: string) => ((r.statusCode = c), (r.location = url), r);
  return r as unknown as VercelResponse & Res;
}

function mkReq(o: { method?: string; query?: Record<string, string>; cookies?: Record<string, string>; body?: unknown; origin?: string }): VercelRequest {
  const cookie = Object.entries(o.cookies ?? {}).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
  return {
    method: o.method ?? 'GET',
    query: o.query ?? {},
    body: o.body,
    headers: { host: 'repecho.test', cookie, ...(o.origin ? { origin: o.origin } : {}) },
  } as unknown as VercelRequest;
}

/** Cookies set by a response, as name -> value ('' for deleted). */
function setCookies(res: Res): Record<string, string> {
  const list = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const out: Record<string, string> = {};
  for (const c of list) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = decodeURIComponent(pair.slice(i + 1));
  }
  return out;
}

const sessionCookie = (s: Partial<Session> = {}) => ({
  ss0: encrypt({ at: 'access-1', rt: 'refresh-1', exp: Date.now() + 3600_000, uid: 'u1', name: 'mani', pic: null, iat: Date.now(), ...s }),
});

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let respond: (url: string, init: RequestInit) => Response;
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  respond = () => new Response('{}', { status: 500 });
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const tokenJson = (n: number) =>
  new Response(
    JSON.stringify({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600, token_type: 'Bearer', user_id: 'u1', username: 'mani', profile_pic: 'https://x/p.jpg' }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

test('login redirects to Hevy with client id, redirect uri and a state cookie', () => {
  const res = mkRes();
  login(mkReq({}), res);
  assert.equal(res.statusCode, 302);
  const u = new URL(res.location!);
  assert.equal(u.origin + u.pathname, 'https://hevy.com/oauth/authorize');
  assert.equal(u.searchParams.get('client_id'), 'client-123');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://repecho.test/api/auth/callback');
  const state = u.searchParams.get('state')!;
  assert.ok(state.length >= 24);
  assert.equal(setCookies(res).rs_state, state);
  assert.match(String(res.headers['set-cookie']), /HttpOnly; Secure; SameSite=Lax/);
});

test('callback rejects a wrong state without calling Hevy', async () => {
  const res = mkRes();
  await callback(mkReq({ query: { code: 'c', state: 'evil' }, cookies: { rs_state: 'good' } }), res);
  assert.equal(res.location, '/?auth_error=state_mismatch');
  assert.equal(calls.length, 0);
});

test('callback reports a denied consent', async () => {
  const res = mkRes();
  await callback(mkReq({ query: { error: 'access_denied', state: 's' }, cookies: { rs_state: 's' } }), res);
  assert.equal(res.location, '/?auth_error=denied');
});

test('callback exchanges the code and stores an encrypted session', async () => {
  respond = () => tokenJson(1);
  const res = mkRes();
  await callback(mkReq({ query: { code: 'the-code', state: 's1' }, cookies: { rs_state: 's1' } }), res);
  assert.equal(res.location, '/?connected=1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://hevy.com/api/token');
  const form = new URLSearchParams(String(calls[0].init.body));
  assert.deepEqual(Object.fromEntries(form), {
    grant_type: 'authorization_code',
    code: 'the-code',
    client_id: 'client-123',
    client_secret: 'test-secret-value',
  });
  const jar = setCookies(res);
  assert.ok(jar.ss0 && !jar.ss0.includes('access-1'), 'tokens are encrypted');
  // The new cookie works for /api/me
  const res2 = mkRes();
  await me(mkReq({ cookies: { ss0: jar.ss0 } }), res2);
  assert.deepEqual(res2.body, { connected: true, user: { id: 'u1', name: 'mani', pic: 'https://x/p.jpg' }, ai: false });
});

test('callback shows an error when Hevy refuses the code', async () => {
  respond = () => new Response('{"error":"invalid_grant"}', { status: 400 });
  const res = mkRes();
  await callback(mkReq({ query: { code: 'c', state: 's' }, cookies: { rs_state: 's' } }), res);
  assert.equal(res.location, '/?auth_error=token_failed');
});

test('me: not connected without cookie, and tampered cookies are ignored', async () => {
  let res = mkRes();
  await me(mkReq({}), res);
  assert.deepEqual(res.body, { connected: false });
  res = mkRes();
  await me(mkReq({ cookies: { ss0: 'garbage' } }), res);
  assert.deepEqual(res.body, { connected: false });
});

test('me refreshes an expiring token once and writes the new single-use refresh token', async () => {
  respond = () => tokenJson(2);
  const res = mkRes();
  await me(mkReq({ cookies: sessionCookie({ exp: Date.now() + 10_000 }) }), res);
  assert.equal((res.body as { connected: boolean }).connected, true);
  assert.equal(calls.length, 1);
  const form = new URLSearchParams(String(calls[0].init.body));
  assert.equal(form.get('grant_type'), 'refresh_token');
  assert.equal(form.get('refresh_token'), 'refresh-1');
  assert.ok(setCookies(res).ss0, 'new session cookie written');
});

test('me logs out when the refresh token is rejected, but not on a Hevy outage', async () => {
  respond = () => new Response('', { status: 400 });
  let res = mkRes();
  await me(mkReq({ cookies: sessionCookie({ exp: 0 }) }), res);
  assert.deepEqual(res.body, { connected: false });
  assert.equal(setCookies(res).ss0, '');

  respond = () => new Response('', { status: 502 });
  res = mkRes();
  await me(mkReq({ cookies: sessionCookie({ exp: 0 }) }), res);
  assert.equal(res.statusCode, 503);
  assert.equal(setCookies(res).ss0, undefined, 'cookie kept on transient errors');
});

test('hevy proxy: only allow-listed paths, bearer token, sane params', async () => {
  respond = () => new Response(JSON.stringify({ page: 1, page_count: 1, routines: [] }), { status: 200 });
  let res = mkRes();
  await hevy(mkReq({ query: { path: 'routines', page: '1', pageSize: '10' }, cookies: sessionCookie() }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0].url, 'https://api.hevyapp.com/v1/routines?page=1&pageSize=10');
  assert.equal((calls[0].init.headers as Record<string, string>).authorization, 'Bearer access-1');

  res = mkRes();
  await hevy(mkReq({ query: { path: 'user/../workouts' }, cookies: sessionCookie() }), res);
  assert.equal(res.statusCode, 404);
  res = mkRes();
  await hevy(mkReq({ query: { path: 'routines' } }), res);
  assert.equal(res.statusCode, 401);
});

const validWorkout = {
  workout: {
    title: 'Push',
    description: '',
    start_time: '2026-12-01T10:00:00.000Z',
    end_time: '2026-12-01T11:00:00.000Z',
    is_private: false,
    exercises: [
      {
        exercise_template_id: 'D04AC939',
        superset_id: null,
        sets: [{ type: 'normal', weight_kg: 60, reps: 10, distance_meters: null, duration_seconds: null, custom_metric: null, rpe: null }],
      },
    ],
  },
};

test('hevy proxy validates and forwards new workouts', async () => {
  respond = () => new Response(JSON.stringify({ workout: [{ id: 'w1' }] }), { status: 201 });
  let res = mkRes();
  await hevy(mkReq({ method: 'POST', query: { path: 'workouts' }, body: validWorkout, cookies: sessionCookie(), origin: 'https://repecho.test' }), res);
  assert.equal(res.statusCode, 201);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), validWorkout);

  calls = [];
  res = mkRes();
  const bad = structuredClone(validWorkout);
  (bad.workout.exercises[0].sets[0] as Record<string, unknown>).rpe = 11;
  await hevy(mkReq({ method: 'POST', query: { path: 'workouts' }, body: bad, cookies: sessionCookie(), origin: 'https://repecho.test' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(calls.length, 0);

  res = mkRes();
  await hevy(mkReq({ method: 'POST', query: { path: 'workouts' }, body: validWorkout, cookies: sessionCookie(), origin: 'https://evil.example' }), res);
  assert.equal(res.statusCode, 403);
});

test('hevy proxy clears the session when Hevy revokes access', async () => {
  respond = () => new Response('', { status: 401 });
  const res = mkRes();
  await hevy(mkReq({ query: { path: 'routines' }, cookies: sessionCookie() }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(setCookies(res).ss0, '');
});

test('logout clears the session (POST only)', async () => {
  let res = mkRes();
  logout(mkReq({ method: 'GET' }), res);
  assert.equal(res.statusCode, 405);
  res = mkRes();
  logout(mkReq({ method: 'POST', origin: 'https://repecho.test' }), res);
  assert.equal(setCookies(res).ss0, '');
});
