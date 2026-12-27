// Pictures of photo and person -> numbers. Runs in Node with the ONNX Runtime the app ships (vendor/onnxruntime), one thread, so the same pictures always give the same numbers. All the measuring itself is in src/photo/likeness.js.
import { readFileSync, existsSync } from 'fs'; import { inflateSync } from 'zlib'; import { createHash } from 'crypto'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
import { APP, NETS, faceMatch, finder, headline, matcher, measure, regions, similarity, strangers, unpack } from '../../src/photo/likeness.js'; import { black } from '../../src/photo/stand.js'; import { present } from './models.mjs';
const HOME = fileURLToPath(new URL('../../', import.meta.url)); export const COHORT = fileURLToPath(new URL('cohort.json', import.meta.url)), STRANGERS = path.join(HOME, 'assets/likeness/strangers.json');

/** PNG file (8 bit, not interlaced, as browsers write them) -> { width, height, data: RGBA }. */
export function png(file) {
  const b = readFileSync(file), w = b.readUInt32BE(16), h = b.readUInt32BE(20), k = { 0: 1, 2: 3, 4: 2, 6: 4 }[b[25]], z = []; if (b.readUInt32BE(0) !== 0x89504E47 || b[24] !== 8 || !k || b[28]) throw new Error('cannot read ' + file); for (let i = 8; i < b.length;) { const n = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') z.push(b.subarray(i + 8, i + 8 + n)); i += n + 12; }
  const r = inflateSync(Buffer.concat(z)), s = w * k, p = new Uint8Array(s * h), o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) { const f = r[y * (s + 1)]; for (let x = 0; x < s; x++) { const i = y * s + x, a = x >= k ? p[i - k] : 0, u = y ? p[i - s] : 0, c = x >= k && y ? p[i - s - k] : 0; let v = r[y * (s + 1) + 1 + x]; if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += a + u >> 1; else if (f === 4) { const q = a + u - c, A = Math.abs(q - a), U = Math.abs(q - u), C = Math.abs(q - c); v += A <= U && A <= C ? a : U <= C ? u : c; } p[i] = v; } }
  for (let i = 0; i < w * h; i++) { const c = p.subarray(i * k); o[i * 4] = c[0]; o[i * 4 + 1] = c[k > 2 ? 1 : 0]; o[i * 4 + 2] = c[k > 2 ? 2 : 0]; o[i * 4 + 3] = k === 4 ? c[3] : k === 2 ? c[1] : 255; } return { width: w, height: h, data: o };
}
const plane = (im, c) => Float32Array.from({ length: im.width * im.height }, (_, i) => im.data[i * 4 + c] / 255);
export const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');

/** The renders of invented people that say what a stranger scores, see unpack() in likeness.js. */
export const cohort = (file = COHORT) => existsSync(file) ? unpack(JSON.parse(readFileSync(file, 'utf8'))) : null;
export function packCohort(L) { const nets = {}; for (const k in NETS) { const size = L[0].e[k].length, step = [], b = Buffer.alloc(size * L.length); L.forEach(({ e }, i) => { const s = Math.max(...e[k].map(Math.abs)) / 127; step.push(+s.toPrecision(6)); e[k].forEach((v, j) => b.writeInt8(Math.round(v / step[i]), i * size + j)); }); nets[k] = { size, step, data: b.toString('base64') }; } return { about: 'What three face networks make of the 3D persons made from photos of invented people. Only used to know how alike a photo is to a stranger. Made by evaluate.mjs --write-cohort.', who: L.map(({ id, photo, which }) => ({ id, photo, which })), nets }; }
/** The part of it that the app needs: no names, and only the networks it has. */
export const slim = J => ({ about: 'What two face networks make of 3D persons made from photos of invented people. Only used to know how alike a photo is to a stranger. Made by tools/evaluate/evaluate.mjs --write-cohort.', who: J.who.map(({ photo, which }) => ({ photo, which })), nets: Object.fromEntries(APP.map(k => [k, J.nets[k]])) });

/** Paths of the networks; throws when one is missing. */
export function networks() { const have = present(), missing = Object.keys(have).filter(k => !have[k]); if (missing.length) throw Object.assign(new Error(`missing: ${missing.join(', ')}. Get the face networks first: node tools/evaluate/models.mjs`), { exit: 69 }); return have; }
/** Starts the networks (600 MB of memory). */
export async function judge(have = networks()) {
  const V = path.join(HOME, 'vendor/onnxruntime/'), ort = await import(pathToFileURL(V + 'ort.wasm.min.mjs').href); ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = pathToFileURL(V).href; ort.env.wasm.wasmBinary = readFileSync(V + 'ort-wasm-simd-threaded.wasm'); ort.env.logLevel = 'fatal';
  const find = await finder(ort, readFileSync(have['yunet.onnx'])), nets = {}; for (const k in NETS) nets[k] = await matcher(ort, readFileSync(have[NETS[k].file]), NETS[k]); const R = regions(JSON.parse(readFileSync(path.join(HOME, 'assets/photo/points.json'), 'utf8')));
  /** What all networks make of the face in a picture. */
  const look = async (im, what) => { const f = await find(im); if (!f) throw new Error(`the face matching found no face in ${what}`); const e = {}; for (const k in nets) e[k] = await nets[k](im, f.points); return e; };
  return { look, R };
}
export const alike = (a, b) => Object.fromEntries(Object.keys(NETS).map(k => [k, similarity(a[k], b[k], NETS[k])]));
export { strangers };
/** Shape by the second landmark network, which had no part in the fit: mean distance in mm of its 468 face points after shift, turn and scale. */
const second = (a, b, mm) => { if (!a || !b) return null; const n = 468, p = L => Array.from({ length: n }, (_, i) => [L[i * 2], L[i * 2 + 1]]), P = p(a), Q = p(b), m = L => [0, 1].map(c => L.reduce((s, x) => s + x[c], 0) / n), u = m(P), v = m(Q); let c = 0, d = 0, e = 0; for (let i = 0; i < n; i++) { const x = Q[i][0] - v[0], y = Q[i][1] - v[1], X = P[i][0] - u[0], Y = P[i][1] - u[1]; c += x * X + y * Y; d += x * Y - y * X; e += x * x + y * y; } c /= e; d /= e; let s = 0; for (let i = 0; i < n; i++) { const x = Q[i][0] - v[0], y = Q[i][1] - v[1]; s += (c * x - d * y + u[0] - P[i][0]) ** 2 + (d * x + c * y + u[1] - P[i][1]) ** 2; } return Math.sqrt(s / n) / mm; };

const WHO = { person: 'person', stranger: 'other person', double: 'other person with the right hair', skin: 'person with the wrong skin', head: 'person with the average head' };
/** How much light the skin needs to look as bright as in the photo, as one number: twice as much means skin half as light. What the light really was nobody knows, so it only says something about two versions on the same photo. */
export const brightness = g => Math.exp(.2126 * Math.log(g[0]) + .7152 * Math.log(g[1]) + .0722 * Math.log(g[2]));
const photoOf = (dir, view, picture) => { const m = png(path.join(dir, 'photo_mask.png')); return { picture, face: plane(m, 0), hair: plane(m, 1), points: view.photo.points }; }, viewOf = dir => JSON.parse(readFileSync(path.join(dir, 'view.json'), 'utf8'));
/** The ruler laid on itself: the photo (dir) against a second copy of the same photo (other), each found, cut out and measured on its own. */
export function twice(J, dir, other, { photo, copy, zeros }) { const v = viewOf(dir), raw = measure(photoOf(dir, v, photo.picture), photoOf(other, viewOf(other), copy.picture), plane(png(path.join(dir, 'photo_inside.png')), 0), J.R, v.px_per_mm), sim = alike(photo, copy); return { ...headline(raw, faceMatch(sim, zeros).percent), raw, similarity: sim }; }
/** One finished folder of capture.mjs -> { percent, parts, raw, ... } for the person (or for a control picture, name). */
export async function score(J, dir, name, { photo, zeros }) {
  const view = viewOf(dir), v = view[name]; if (!v) throw new Error(`there is no picture of the ${name}`); if (black(v)) throw new Error(`the skin of the ${WHO[name]} is black or nearly so: it returns ${(100 * v.skin).toFixed(1)} % of the light and would need ${Math.max(...v.gain).toFixed(1)} times as much`); const im = png(path.join(dir, name + '.png')), ex = png(path.join(dir, name + '_exact.png')), mask = png(path.join(dir, name + '_mask.png')), inside = plane(png(path.join(dir, 'photo_inside.png')), 0);
  const strands = plane(ex, 1), hair = plane(mask, 1).map((h, i) => Math.max(h, strands[i])); // the segmenter takes white hair for a hat, and the renderer does not know that very short hair is only painted on: together they see all of it
  const e = await J.look(im, `the picture of the ${WHO[name]}`), sim = alike(photo, e), match = faceMatch(sim, zeros), two = faceMatch(Object.fromEntries(APP.map(k => [k, sim[k]])), zeros).percent, raw = measure(photoOf(dir, view, photo.picture), { picture: im, face: plane(mask, 0), hair, points: v.points }, inside, J.R, view.px_per_mm); return { ...headline(raw, match.percent), app: { percent: headline(raw, two).percent, match: two }, match: { ...match, similarity: sim, zeros }, light: +brightness(v.gain).toFixed(3), gain: v.gain, raw: { ...raw, second: second(view.photo.second, v.second, view.px_per_mm) }, e };
}
