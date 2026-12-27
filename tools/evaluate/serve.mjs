// A small web server for the evaluation: serves any working copy (--root) as it is, keeps finished steps in a cache on disk, and takes pictures back from the page.
// The photo steps of the working copy are not changed: each of their five files is served behind a thin wrapper that first looks whether the same step has already been done on the same input by the same code.
import { createServer } from 'http'; import { readFile, writeFile, stat, readdir, utimes, unlink, mkdir } from 'fs/promises'; import { existsSync, readFileSync, readdirSync, statSync } from 'fs'; import path from 'path'; import { createHash } from 'crypto'; import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), MT = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
export const STEPS = { 'detect.js': 'findFaces', 'fit.js': 'fitFace', 'segment.js': 'segment', 'texture.js': 'bakeSkin', 'look.js': 'readLook' };
export const sha = (...x) => { const h = createHash('sha256'); for (const v of x) h.update(v); return h.digest('hex').slice(0, 32); };

/** Hash over a module and everything it imports or starts, so that a change anywhere in the code of a step makes that step new. */
export function codeHash(root, entry) {
  const seen = new Map(), walk = f => { if (seen.has(f) || !existsSync(f)) return; const s = readFileSync(f, 'utf8'); seen.set(f, sha(s)); for (const m of s.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]|new URL\(\s*['"](\.[^'"]+\.m?js)['"]/g)) walk(path.resolve(path.dirname(f), m[1] || m[2])); };
  walk(path.join(root, entry)); return sha([...seen].map(([f, h]) => path.relative(root, f) + h).sort().join());
}
/** What stands people as in the photo, lights and draws them. Always this copy's own, whatever --root says, or two versions of the app would be judged in different light. */
const PEN = { 'page.js': HERE, 'stand.js': path.join(HERE, '../../src/photo'), 'light.js': path.join(HERE, '../../src/photo') }, penOf = f => path.join(PEN[f] || HERE, f);
/** Files of the app that only measure, or show the result. */
const RULER = new Set(['likeness.js', 'likeness.worker.js', 'stand.js', 'light.js', 'again.js'].map(f => 'src/photo/' + f).concat('src/ui/likeness.js', 'assets/likeness'));
/** Everything in a working copy that can change a picture: [path, size, time] per file. */
function contents(root) { const L = [], walk = d => { for (const f of readdirSync(path.join(root, d)).sort()) { const p = d + '/' + f, s = statSync(path.join(root, p)); if (RULER.has(p)) continue; if (s.isDirectory()) walk(p); else L.push([p, s.size, s.mtimeMs]); } }; walk('src'); walk('assets'); return L; }
/** Hash over all of it and over this tool's own part in a picture. */
export const everything = root => sha([...contents(root).map(([p]) => p + sha(readFileSync(path.join(root, p)))), ...[...Object.keys(PEN), 'memo.js'].map(f => sha(readFileSync(penOf(f))))].join() + STILL);
/** Changes when a file is written, so that a run notices when somebody works on the copy it is measuring. */
export const stamp = root => contents(root).join();
/** Hash over the part of this tool that decides about light and drawing. */
export const drawing = () => sha(...Object.keys(PEN).map(f => readFileSync(penOf(f)))).slice(0, 16);
/** The search for the hair gives up after some seconds, so a busy computer would find other hair in the same photo than a free one. Here its clock stands still and it always finishes. */
const SEARCH = '/src/photo/hairmatch.js', STILL = 'const performance = { now: () => 0 };';
/** Hash over the data the photo steps read. */
function dataHash(root) { const L = ['assets/human.json', 'assets/human.bin', 'assets/tex/skin_bake.bin', ...readdirSync(path.join(root, 'assets/photo')).sort().map(f => 'assets/photo/' + f)]; return sha(...L.filter(f => existsSync(path.join(root, f))).map(f => sha(readFileSync(path.join(root, f))))); }

/** root: the copy that makes the people. ruler: the copy whose face finder and segmenter measure (always the same one, or two copies could not be compared). */
export async function serve({ root, ruler, cache, out, inputs, maxCacheMB = 150 }) {
  const mem = new Map(), data = dataHash(root), has = (f, name) => new RegExp(`export\\s+(?:const|async function|function)\\s+${name}\\b`).test(readFileSync(f, 'utf8')); await mkdir(cache, { recursive: true });
  const wrap = {}; for (const [f, name] of Object.entries(STEPS)) { const p = path.join(root, 'src/photo', f); if (existsSync(p) && has(p, name)) wrap['/src/photo/' + f] = `export * from './${f}?raw'; import { ${name} as real } from './${f}?raw'; import { memo } from '/__t/memo.js'; export const ${name} = memo('${name}', '${sha(codeHash(root, 'src/photo/' + f), data, name === 'readLook' ? STILL : '')}', real);`; }
  const code = sha(codeHash(root, 'src/photo/person.js'), data, 'person 1', STILL, readFileSync(path.join(HERE, 'memo.js')) /* raise the number when make() in page.js keeps something else */), stats = { hits: 0, made: 0 };
  const trim = async () => { const L = await Promise.all((await readdir(cache)).map(async f => { const s = await stat(path.join(cache, f)); return { f, n: s.size, t: s.mtimeMs }; })); let n = L.reduce((a, x) => a + x.n, 0); for (const x of L.sort((a, b) => a.t - b.t)) { if (n < maxCacheMB * 1e6) break; n -= x.n; await unlink(path.join(cache, x.f)).catch(() => {}); } };
  const send = (r, code, body = '', type = 'application/octet-stream') => { r.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); r.end(body); };
  const file = async (r, f) => existsSync(f) && statSync(f).isFile() ? send(r, 200, await readFile(f), MT[path.extname(f).toLowerCase()]) : send(r, 404);
  const srv = createServer(async (q, r) => { try {
    const [p, query] = q.url.split('?'), u = path.posix.normalize(decodeURIComponent(p));
    if (q.method === 'POST') {
      const b = []; for await (const x of q) b.push(x); const body = Buffer.concat(b);
      if (u.startsWith('/__c/')) { stats.made++; await writeFile(path.join(cache, path.basename(u)), body); await trim(); } else if (u.startsWith('/__o/')) { const f = path.join(out, u.slice(5)); await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, body); } else mem.set(u, body); return send(r, 200);
    }
    if (u.startsWith('/__c/')) { const f = path.join(cache, path.basename(u)); if (!existsSync(f)) return send(r, 204); stats.hits++; const now = new Date(); utimes(f, now, now).catch(() => {}); return send(r, 200, await readFile(f)); }
    if (mem.has(u)) return send(r, 200, mem.get(u)); if (u === '/evaluate.html') return file(r, path.join(HERE, 'page.html')); if (u.startsWith('/__t/')) return file(r, penOf(path.basename(u))); if (u.startsWith('/__o/')) return file(r, path.join(out, u.slice(5))); if (u.startsWith('/__in/')) return file(r, inputs[+u.slice(6)]); if (u.startsWith('/__r/')) return file(r, path.join(ruler, u.slice(5)));
    const own = u.match(/^\/assets\/env\/eval_\d+(\D.*)$/); if (own) return file(r, path.join(root, 'assets/env', JSON.parse(readFileSync(path.join(root, 'assets/env/index.json'), 'utf8')).envs[0].id + own[1])); // the made-up light has no room of its own; the engine gets the first one's and does not show it, the backdrop is plain
    if (u === SEARCH && existsSync(path.join(root, u))) return send(r, 200, STILL + await readFile(path.join(root, u), 'utf8'), MT['.js']);
    if (wrap[u] && query !== 'raw') return send(r, 200, wrap[u], MT['.js']); return file(r, path.join(root, u));
  } catch (e) { send(r, 500, String(e)); } }).listen(0, '127.0.0.1'); await new Promise(r => srv.on('listening', r));
  return { url: `http://localhost:${srv.address().port}/`, code, rulerCode: sha(codeHash(ruler, 'src/photo/detect.js'), codeHash(ruler, 'src/photo/segment.js'), dataHash(ruler)), stats, wrapped: Object.keys(wrap).length, close: () => srv.close() };
}
