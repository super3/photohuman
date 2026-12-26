// Finds the faces in a photo: BlazeFace over the whole picture and over tiles of it, then one look with the landmark network at each candidate, which throws out false alarms and gives the exact box and the turn of the head.
import { around, iou, photoError } from './glr.js';
/** Faces below this size (photo pixels, side of an equal square) cannot be modelled; turned further than this (degrees) they show too little; blind = share of the face that is covered or outside the picture. A face has a median sigma of 1 to 9 (in 448ths of the square), anything else more than 60. */
export const LIMITS = { size: 80, yaw: 66, pitch: 48, sigma: 15, blind: .3 };

// ---- the page's side: one worker for finding and fitting, or the same code on the page ----
let W = null, seq = 0, idle = 0, tail = Promise.resolve(); const jobs = new Map(), ids = new WeakMap(); let lastSent = null;
const start = () => W ||= (async () => {
  if (typeof Worker === 'undefined') return null; const src = new URL('./fit.worker.js', import.meta.url).href;
  for (const make of [() => new Worker(src, { type: 'module' }), () => new Worker(URL.createObjectURL(new Blob([`const q = []; onmessage = e => q.push(e); import(${JSON.stringify(src)}).then(() => q.forEach(e => self.onmessage(e)), e => setTimeout(() => { throw e; }));`], { type: 'text/javascript' })))]) {
    let w; try { w = make(); await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('no answer')), 20000); w.onmessage = () => { clearTimeout(t); ok(); }; w.onerror = e => { clearTimeout(t); no(new Error(e.message || 'worker')); }; w.postMessage({ ping: 1 }); });
      w.onmessage = ({ data: d }) => { const j = jobs.get(d.id); if (!j) return; if ('at' in d) return j.tell(d.at); jobs.delete(d.id); d.code ? j.no(photoError(d.code, d.text && new Error(d.text))) : j.ok(d.out); }; w.onerror = e => { e.preventDefault?.(); stop(new Error(e.message || 'worker')); }; return w; } catch (e) { w?.terminate(); console.info('photo worker:', e.message); }
  } return null;
})();
const stop = e => { const old = W; W = null; lastSent = null; old?.then(w => w?.terminate()); for (const j of jobs.values()) j.no(photoError('failed', e)); jobs.clear(); };
/** op: 'find' | 'fit' | 'warm'. Rejects with .code from docs/PHOTO.md. */
export async function run(op, photo, args, { base, signal, onProgress = () => {} } = {}) {
  base = new URL(base ?? 'assets/', globalThis.document?.baseURI || 'file:///').href; const gone = () => photoError('cancelled'); if (signal?.aborted) throw gone(); clearTimeout(idle); const w = await start(); if (signal?.aborted) throw gone();
  const rest = () => { if (jobs.size) return; clearTimeout(idle); idle = setTimeout(() => jobs.size || (w ? stop() : import('./fit.worker.js').then(m => m.drop())), 90000); };   // the networks take 150 MB: let go when no more photos come
  if (!w) { const job = {}; jobs.set(job, { no() {} }); const p = tail.then(async () => { if (signal?.aborted) throw gone(); return (await import('./fit.worker.js')).work(op, photo, args, base, onProgress, () => signal?.aborted); }).finally(() => { jobs.delete(job); rest(); }); tail = p.catch(() => {}); return p; }
  const id = ++seq; if (photo && !ids.has(photo)) ids.set(photo, id); const key = photo ? ids.get(photo) : 0, send = photo && lastSent !== key; lastSent = op === 'fit' ? null : key || lastSent;
  let cut; return new Promise((ok, no) => { cut = () => { jobs.delete(id); w.postMessage({ cancel: id }); no(gone()); }; jobs.set(id, { ok, no, tell: onProgress }); signal?.addEventListener('abort', cut, { once: true }); w.postMessage({ id, op, key, photo: send ? { width: photo.width, height: photo.height, data: photo.data, of: photo.of } : null, args, base }); })
    .finally(() => { signal?.removeEventListener('abort', cut); rest(); });
}
/** Photo -> [{ box: [x, y, w, h], score, yaw }], largest first. Every face also carries `points`, so that fitFace does not have to look again. */
export const findFaces = (photo, opts = {}) => run('find', photo, null, opts);
/** Downloads and starts the networks ahead of time. */
export const warm = opts => run('warm', null, null, opts);
/** Lets go of the networks at once, for work that needs the memory more. The next photo starts them again. */
export const release = () => { if (!jobs.size && W) { clearTimeout(idle); W.then(w => { if (!jobs.size) w ? stop() : import('./fit.worker.js').then(m => m.drop()); }); } };

// ---- the work itself ----
/** Head pose from points under weak perspective: rows of the rotation (x right, y down, z away). */
export function pose(tpl, p, use) {
  let n = 0; const c = [0, 0, 0], m = [0, 0]; for (let i = 0; i < use.length; i++) if (use[i]) { n++; for (let k = 0; k < 3; k++) c[k] += tpl[i * 3 + k]; m[0] += p[i * 2]; m[1] += p[i * 2 + 1]; } for (let k = 0; k < 3; k++) c[k] /= n; m[0] /= n; m[1] /= n;
  const A = [0, 0, 0, 0, 0, 0], b = [[0, 0, 0], [0, 0, 0]]; for (let i = 0; i < use.length; i++) if (use[i]) { const x = tpl[i * 3] - c[0], y = tpl[i * 3 + 1] - c[1], z = tpl[i * 3 + 2] - c[2]; A[0] += x * x; A[1] += x * y; A[2] += x * z; A[3] += y * y; A[4] += y * z; A[5] += z * z; for (let r = 0; r < 2; r++) { const v = p[i * 2 + r] - m[r]; b[r][0] += x * v; b[r][1] += y * v; b[r][2] += z * v; } }
  const [a, d, e, f, g, h] = A, C = [f * h - g * g, e * g - d * h, d * g - e * f, a * h - e * e, d * e - a * g, a * f - d * d], D = a * C[0] + d * C[1] + e * C[2], S = b.map(v => [(C[0] * v[0] + C[1] * v[1] + C[2] * v[2]) / D, (C[1] * v[0] + C[3] * v[1] + C[4] * v[2]) / D, (C[2] * v[0] + C[4] * v[1] + C[5] * v[2]) / D]);
  const s = (Math.hypot(...S[0]) + Math.hypot(...S[1])) / 2, u = S[0].map(v => v / Math.hypot(...S[0])), k = u[0] * S[1][0] + u[1] * S[1][1] + u[2] * S[1][2]; let v = S[1].map((x, i) => x - k * u[i]); const l = Math.hypot(...v); v = v.map(x => x / l); const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return { R: [u, v, w], scale: s, c, m, ...angles([...u, ...v, ...w]) };
}
/** Turn to the person's left (yaw), nod down (pitch) and tilt, in degrees, from a rotation (row-major, model to camera with y down and z away). */
export const angles = r => { const d = 180 / Math.PI, f = [r[2], r[5], r[8]]; return { yaw: Math.atan2(f[0], -f[2]) * d, pitch: Math.asin(Math.max(-1, Math.min(1, f[1]))) * d, roll: Math.atan2(r[3], r[0]) * d }; };
const shrink = (p, f) => { if (f < 2) return p; const w = p.width / f | 0, h = p.height / f | 0, d = new Uint8Array(w * h * 4), n = f * f; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let j = 0; j < f; j++) { let q = ((y * f + j) * p.width + x * f) * 4 + c; for (let i = 0; i < f; i++, q += 4) s += p.data[q]; } d[(y * w + x) * 4 + c] = s / n; } return { width: w, height: h, data: d }; };
const merge = L => { const o = []; for (const f of L.sort((a, b) => b.score - a.score)) { const m = o.find(g => { const a = [f.x, f.y, f.w, f.h], b = [g.x, g.y, g.w, g.h], w = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), h = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y); return iou(a, b) > .3 || Math.max(0, w) * Math.max(0, h) > .6 * Math.min(f.w * f.h, g.w * g.h); }); if (m) m.n++; else o.push({ ...f, n: 1 }); } return o; };
/** Looks until the square settles, like Google's IterativeDetector. */
export async function settle(N, photo, box, passes = 3, same = .88) { let r; for (let k = 0; k < passes; k++) { r = await N.look(photo, box); const b = around(r.p); if (iou(b, box) > same) break; box = b; } return r; }
/** What the points say about a face. */
export function judge(I, r, photo) {
  const use = I.face, k = 448 / r.box[2]; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; let n = 0, out = 0; const s = []; for (let i = 0; i < use.length; i++) if (use[i]) { a = Math.min(a, r.p[i * 2]); c = Math.max(c, r.p[i * 2]); b = Math.min(b, r.p[i * 2 + 1]); d = Math.max(d, r.p[i * 2 + 1]); s.push(r.s[i] * k); n++; if (r.s[i] * k > 4 || photo && (r.p[i * 2] < 0 || r.p[i * 2 + 1] < 0 || r.p[i * 2] > photo.width || r.p[i * 2 + 1] > photo.height)) out++; } s.sort((x, y) => x - y);
  return { box: [a, b, c - a, d - b], sigma: s[s.length >> 1], blind: out / n, ...pose(I.tpl, r.p, use) };
}
export async function find(N, photo, tell = () => {}, gone = () => false) {
  const { width: w, height: h } = photo, S = Math.max(w, h), I = await N.info(); await N.finder(); const f = Math.max(1, Math.floor(S / 512)), P = [shrink(photo, f), f], f2 = Math.max(1, Math.floor(S / 1024)), Q = f2 === f ? P : [shrink(photo, f2), f2]; let L = [];
  const at = async (side, src) => { const nx = Math.max(1, Math.ceil((w - side) / (side / 2)) + 1), ny = Math.max(1, Math.ceil((h - side) / (side / 2)) + 1); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = nx > 1 ? (w - side) * i / (nx - 1) : (w - side) / 2, y = ny > 1 ? (h - side) * j / (ny - 1) : (h - side) / 2, k = src[1]; if (gone()) throw photoError('cancelled'); for (const c of await N.faces(src[0], [x / k, y / k, side / k])) { const o = { x: c.x * k, y: c.y * k, w: c.w * k, h: c.h * k, score: c.score }, m = side * .02, ex = o.x < x + m && x > 1 || o.y < y + m && y > 1 || o.x + o.w > x + side - m && x + side < w - 1 || o.y + o.h > y + side - m && y + side < h - 1; if (!ex) L.push(o); } } };
  await at(S, P); await at(S / 2, P); if (!L.length ? S > 500 : S > 1400 && !L.some(c => c.score > .8 && c.w > S * .22)) await at(Math.min(S / 3, 600), Q); /* a face of 80 pixels fills a good seventh of such a tile */ if (!L.length) await at(S * 1.6, P);
  let C = merge(L).filter(c => c.score > .55 || c.n > 1).sort((a, b) => b.w - a.w); const top = (C.find(c => c.score > .8) || C[0])?.w || 0; C = C.filter(c => c.w > top * .2).slice(0, 10); await N.points(); tell(.6); const O = [];
  const look = async (box, score, n) => { if (gone()) throw photoError('cancelled'); const r = await settle(N, photo, box, n, C.length > 2 ? .72 : .88), q = judge(I, r, photo); if (!(q.sigma < LIMITS.sigma)) return; const F = { box: q.box, score: Math.min(1, score) * Math.min(1, 3 / Math.max(3, q.sigma)), yaw: q.yaw, pitch: q.pitch, sigma: q.sigma, blind: q.blind, points: r }; const same = O.find(o => iou(o.box, F.box) > .35); if (!same) O.push(F); };
  for (const [i, c] of C.entries()) { await look([c.x + c.w / 2 - c.w * 1.12, c.y + c.h * .55 - c.w * 1.12, c.w * 2.24], c.score, 2); tell(.6 + .4 * (i + 1) / C.length); }
  if (!O.length) await look([(w - S) / 2, (h - S) / 2, S], .5, 4);          // a head seen from the side: the finder misses it, the landmark network does not
  tell(1); const fine = O.filter(o => o.blind <= LIMITS.blind && Math.abs(o.yaw) <= LIMITS.yaw && Math.abs(o.pitch) <= LIMITS.pitch); /* faces that would be refused are only worth showing when there is no other */ return (fine.length ? fine : O).filter(o => o.box[2] > 8).sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
}
