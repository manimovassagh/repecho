import type { VercelRequest, VercelResponse } from '@vercel/node';

export function json(res: VercelResponse, status: number, body: unknown) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

export function methodNotAllowed(res: VercelResponse, allow: string) {
  res.setHeader('Allow', allow);
  json(res, 405, { error: 'method_not_allowed' });
}

/** Reject cross-site POSTs (cookies are SameSite=Lax, this is a second layer). */
export function sameOrigin(req: VercelRequest): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin fetches from some browsers omit it
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}
