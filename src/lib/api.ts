// Browser -> our serverless API. Calls that may refresh the Hevy token are
// serialized (single flight): Hevy refresh tokens are single-use, so two
// parallel refreshes would log the user out.

import type { Action, ParseRequest } from '../../shared/types';

export class ApiError extends Error {
  constructor(public status: number, public code: string, public detail?: unknown) {
    super(code);
  }
}

let chain: Promise<unknown> = Promise.resolve();

function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { credentials: 'same-origin', ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  } catch {
    throw new ApiError(0, 'offline');
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, (data && data.error) || `http_${r.status}`, data?.detail ?? data);
  return data as T;
}

export interface Me {
  connected: boolean;
  user?: { id: string; name: string; pic: string | null };
  ai?: boolean;
}

export const getMe = () => serialized(() => request<Me>('/api/me'));

export function hevyGet<T>(path: string, params: Record<string, number> = {}): Promise<T> {
  const q = new URLSearchParams({ path, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  return serialized(() => request<T>(`/api/hevy?${q}`));
}

export function hevyPostWorkout<T>(body: unknown): Promise<T> {
  return serialized(() => request<T>('/api/hevy?path=workouts', { method: 'POST', body: JSON.stringify(body) }));
}

export const logout = () => serialized(() => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }));

/** Not serialized: it never refreshes tokens and must not wait behind Hevy calls. */
export const aiParse = (body: ParseRequest) =>
  request<{ actions: Action[] }>('/api/parse', { method: 'POST', body: JSON.stringify(body) });
