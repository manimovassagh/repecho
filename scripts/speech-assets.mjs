// Puts the on-device speech engine into public/speech (not committed: ~45 MB).
// Engine: vosk-browser (npm, Apache-2.0). Model: vosk-model-small-en-us-0.15 (Apache-2.0),
// downloaded once, checked against a pinned SHA-256 and repacked from .zip to .tar.gz.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, inflateRawSync } from 'node:zlib';

const URL_ = 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip';
const SHA256 = '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498';
const CACHE = 'node_modules/.cache/repecho/vosk-en-us-0.15.zip';
const OUT = 'public/speech';
const MODEL = `${OUT}/en-us-0.15.tar.gz`;

mkdirSync(OUT, { recursive: true });
for (const f of ['vosk.worker.js', 'vosk.wasm']) copyFileSync(`node_modules/@lichess-org/vosk-browser/dist/${f}`, `${OUT}/${f}`);
if (existsSync(MODEL)) process.exit(0);

const sha = (b) => createHash('sha256').update(b).digest('hex');
async function download() {
  if (existsSync(CACHE) && sha(readFileSync(CACHE)) === SHA256) return readFileSync(CACHE);
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(URL_, { signal: AbortSignal.timeout(180_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (sha(b) !== SHA256) throw new Error('checksum mismatch');
      mkdirSync('node_modules/.cache/repecho', { recursive: true });
      writeFileSync(CACHE, b);
      return b;
    } catch (e) {
      console.warn(`speech model download, attempt ${attempt}: ${e.message}`);
      if (attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
}

/** Files of a .zip (stored or deflated), from its central directory. */
function* unzip(b) {
  let p = b.readUInt32LE(b.lastIndexOf(Buffer.from('504b0506', 'hex')) + 16);
  while (b.readUInt32LE(p) === 0x02014b50) {
    const [method, size, name, extra, comment, at] = [b.readUInt16LE(p + 10), b.readUInt32LE(p + 20), b.readUInt16LE(p + 28), b.readUInt16LE(p + 30), b.readUInt16LE(p + 32), b.readUInt32LE(p + 42)];
    const path = b.toString('utf8', p + 46, p + 46 + name);
    const data = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    const raw = b.subarray(data, data + size);
    if (!path.endsWith('/')) yield { path, body: method === 8 ? inflateRawSync(raw) : raw };
    p += 46 + name + extra + comment;
  }
}
function tarEntry(path, body, type) {
  const h = Buffer.alloc(512);
  h.write(path, 0, 100);
  h.write(type === '5' ? '0000755' : '0000644', 100);
  h.write('0000000', 108);
  h.write('0000000', 116);
  h.write(body.length.toString(8).padStart(11, '0'), 124);
  h.write('00000000000', 136);
  h.write('        ', 148);
  h.write(type, 156);
  h.write('ustar\u000000', 257);
  h.write(h.reduce((a, c) => a + c, 0).toString(8).padStart(6, '0') + '\0 ', 148);
  return [h, body, Buffer.alloc((512 - (body.length % 512)) % 512)];
}

const files = [...unzip(await download())].map((f) => ({ ...f, path: f.path.replace(/^[^/]+/, 'model') }));
const dirs = [...new Set(files.flatMap((f) => f.path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))].sort();
const tar = Buffer.concat([...dirs.flatMap((d) => tarEntry(`${d}/`, Buffer.alloc(0), '5')), ...files.flatMap((f) => tarEntry(f.path, f.body, '0')), Buffer.alloc(1024)]);
writeFileSync(MODEL, gzipSync(tar, { level: 9 }));
console.log(`speech model ready: ${MODEL}`);
