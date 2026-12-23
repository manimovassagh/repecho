// Serves the production build and runs the real functions in api/ the way Vercel does
// (same routes, same response headers from vercel.json), with fake Hevy behind them.

import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fakeFetch, user } from './fakeHevy.js';

const PORT = Number(process.env.E2E_PORT ?? 4174);
const ROOT = resolve(import.meta.dirname, '../..');
const DIST = join(ROOT, 'dist');

Object.assign(process.env, {
  HEVY_CLIENT_ID: 'e2e-client',
  HEVY_CLIENT_SECRET: 'e2e-not-a-real-secret',
  GITHUB_MODELS_TOKEN: 'e2e-not-a-real-token',
  APP_URL: `http://localhost:${PORT}`,
});
delete process.env.HEVY_REDIRECT_URI;
delete process.env.SESSION_SECRET;
globalThis.fetch = fakeFetch as typeof fetch;

type Handler = (req: unknown, res: unknown) => unknown;
const routes = new Map<string, Handler>();
async function loadApi(dir: string, prefix: string) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (f.name.startsWith('_')) continue;
    if (f.isDirectory()) await loadApi(join(dir, f.name), `${prefix}/${f.name}`);
    else if (f.name.endsWith('.ts')) routes.set(`${prefix}/${f.name.slice(0, -3)}`, (await import(pathToFileURL(join(dir, f.name)).href)).default);
  }
}
await loadApi(join(ROOT, 'api'), '/api');

const headers: { source: string; headers: { key: string; value: string }[] }[] = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).headers;
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const s = Buffer.concat(chunks).toString('utf8');
  try {
    return s ? JSON.parse(s) : undefined;
  } catch {
    return s;
  }
}

/** The bits of VercelRequest/VercelResponse our handlers use. */
function adapt(req: IncomingMessage, res: ServerResponse, url: URL, body: unknown) {
  const r = Object.assign(res, {
    status: (c: number) => ((res.statusCode = c), r),
    json: (b: unknown) => (res.setHeader('content-type', 'application/json'), res.end(JSON.stringify(b)), r),
    send: (b: unknown) => (res.end(String(b)), r),
    redirect: (c: number, to: string) => (res.writeHead(c, { location: to }).end(), r),
  });
  return [Object.assign(req, { query: Object.fromEntries(url.searchParams), body }), r] as const;
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    // Test control: read or change one fake Hevy user.
    if (url.pathname.startsWith('/__hevy/')) {
      const u = user(url.pathname.slice('/__hevy/'.length));
      if (req.method === 'POST') Object.assign(u, await readBody(req));
      res.setHeader('content-type', 'application/json').end(JSON.stringify({ ...u, usedRefresh: undefined }));
      return;
    }
    for (const rule of headers) if (new RegExp(`^${rule.source}$`).test(url.pathname)) for (const h of rule.headers) res.setHeader(h.key, h.value);
    const handler = routes.get(url.pathname);
    if (handler) {
      await handler(...adapt(req, res, url, await readBody(req)));
      return;
    }
    const file = join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end('server error');
  }
}).listen(PORT, () => console.log(`e2e server on http://localhost:${PORT}, functions: ${[...routes.keys()].join(' ')}`));
