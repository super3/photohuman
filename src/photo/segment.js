// Which pixels of a photo are hair, face, other skin, clothes or things worn (glasses, hats)?
// Google's selfie multiclass segmenter (256 x 256, Apache 2.0) looks at the photo twice, once with room for long hair and once close up (and again at places it is asked about);
// a guided filter then lets the soft masks follow the edges in the photo itself. Runs in segment.worker.js, or on the page when workers are blocked.
import { startWorker } from './worker.js';
const NAMES = ['back', 'hair', 'body', 'face', 'clothes', 'other'], N = 256, LOW = 384, { min, max, round, ceil, floor, hypot } = Math, sat = x => x < 0 ? 0 : x > 1 ? 1 : x;
const gone = s => { if (s?.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError', code: 'cancelled' }); };

/** Area average of box [x,y,w,h] of an RGBA picture, W x H pixels. */
export function shrink(src, sw, sh, [bx, by, bw, bh], W, H) {
  const o = new Uint8ClampedArray(W * H * 4), X = Array.from({ length: W }, (_, i) => span(bx + bw * i / W, bx + bw * (i + 1) / W, sw)), Y = Array.from({ length: H }, (_, i) => span(by + bh * i / H, by + bh * (i + 1) / H, sh));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let r = 0, g = 0, b = 0, n = 0; const [x0, x1] = X[x], [y0, y1] = Y[y]; for (let v = y0; v < y1; v++) for (let u = x0, k = (v * sw + x0) * 4; u < x1; u++, k += 4) { r += src[k]; g += src[k + 1]; b += src[k + 2]; n++; } const q = (y * W + x) * 4; o[q] = r / n; o[q + 1] = g / n; o[q + 2] = b / n; o[q + 3] = 255; }
  return o;
}
const span = (a, b, n) => { const s = min(n - 1, max(0, round(a))); return [s, min(n, max(s + 1, round(b)))]; };
/** Box [x,y,w,h] in whole pixels inside the photo. */
const inside = (x, y, w, h, W, H) => { const x0 = max(0, floor(x)), y0 = max(0, floor(y)); return [x0, y0, min(W, ceil(x + w)) - x0, min(H, ceil(y + h)) - y0]; };

/** Runs the network on 256 x 256 pictures: [Uint8ClampedArray] -> [[Float32Array x 6]]. more(results) may ask for further pictures, their results come after the others. The WebGL context the library makes for itself is given back afterwards. */
export async function classify(tiles, { lib, model, signal, more }) {
  const { ImageSegmenter } = await import(lib + 'vision_bundle.mjs'); gone(signal); const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(N, N) : document.createElement('canvas');
  const s = await ImageSegmenter.createFromOptions({ wasmLoaderPath: lib + 'vision_wasm_internal.js', wasmBinaryPath: lib + 'vision_wasm_internal.wasm' }, { baseOptions: { modelAssetPath: model, delegate: 'CPU' }, canvas, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
  const run = L => L.map(t => { gone(signal); const r = s.segment(new ImageData(t, N, N)), m = r.confidenceMasks.map(x => x.getAsFloat32Array().slice()); r.confidenceMasks.forEach(x => x.close?.()); return m; });
  try { const out = run(tiles); return more ? out.concat(run(more(out))) : out; } finally { s.close(); (canvas.getContext('webgl2') || canvas.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext(); }
}
const bil = (a, w, h, x, y) => { x = min(w - 1, max(0, x)); y = min(h - 1, max(0, y)); const i = min(w - 2, floor(x)), j = min(h - 2, floor(y)), u = x - i, v = y - j, k = j * w + i; return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + w] * (1 - u) + a[k + w + 1] * u) * v; };
/** Mean over (2r+1)^2 with borders shortened, in place through running sums. */
function mean(a, w, h, r, t) {
  for (let y = 0; y < h; y++) { let s = 0, n = 0; const o = y * w; for (let x = 0; x < min(r, w); x++) { s += a[o + x]; n++; } for (let x = 0; x < w; x++) { if (x + r < w) { s += a[o + x + r]; n++; } if (x - r - 1 >= 0) { s -= a[o + x - r - 1]; n--; } t[o + x] = s / n; } }
  for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = 0; y < min(r, h); y++) { s += t[y * w + x]; n++; } for (let y = 0; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; n--; } a[y * w + x] = s / n; } } return a;
}
/** Colour guided filter (He et al. 2013, fast form): masks on a small grid -> per-pixel linear models of the photo's colour. I: three planes 0..1, P: masks, all w x h. */
export function guide(I, P, w, h, r, eps) {
  const n = w * h, t = new Float32Array(n), avg = f => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = f(i); return mean(a, w, h, r, t); }, m = I.map(c => avg(i => c[i])), C = []; for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) { const v = avg(i => I[a][i] * I[b][i]); for (let i = 0; i < n; i++) v[i] -= m[a][i] * m[b][i]; C.push(v); }
  return P.map(p => {
    const mp = avg(i => p[i]), q = I.map((c, a) => { const v = avg(i => c[i] * p[i]); for (let i = 0; i < n; i++) v[i] -= m[a][i] * mp[i]; return v; }), A = [0, 1, 2, 3].map(() => new Float32Array(n));
    for (let i = 0; i < n; i++) { const a = C[0][i] + eps, b = C[1][i], c = C[2][i], d = C[3][i] + eps, e = C[4][i], f = C[5][i] + eps, x = q[0][i], y = q[1][i], z = q[2][i]; const A0 = d * f - e * e, A1 = c * e - b * f, A2 = b * e - c * d, k = 1 / (a * A0 + b * A1 + c * A2), u = (A0 * x + A1 * y + A2 * z) * k, v = (A1 * x + (a * f - c * c) * y + (b * c - a * e) * z) * k, s = (A2 * x + (b * c - a * e) * y + (a * d - b * b) * z) * k; A[0][i] = u; A[1][i] = v; A[2][i] = s; A[3][i] = mp[i] - u * m[0][i] - v * m[1][i] - s * m[2][i]; }
    return A.map(a => mean(a, w, h, r, t));
  });
}
/** Crop (RGBA) + coarse masks -> five full-resolution masks. */
export function refine(px, W, H, coarse) {
  const s = min(1, LOW / max(W, H)), w = max(8, round(W * s)), h = max(8, round(H * s)), lo = shrink(px, W, H, [0, 0, W, H], w, h), I = [0, 1, 2].map(c => Float32Array.from({ length: w * h }, (_, i) => Math.sqrt(lo[i * 4 + c] / 255))), P = coarse.map(({ at }) => { const p = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[y * w + x] = at((x + .5) / w, (y + .5) / h); return p; });
  const M = guide(I, P, w, h, 3, 6e-4), out = P.map(() => new Uint8Array(W * H)), k = P.length, v = new Float32Array(k), sq = Float32Array.from({ length: 256 }, (_, i) => Math.sqrt(i / 255));
  for (let y = 0; y < H; y++) { const fy = min(h - 1.001, max(0, (y + .5) * h / H - .5)), j = floor(fy), b = fy - j; for (let x = 0; x < W; x++) { const fx = min(w - 1.001, max(0, (x + .5) * w / W - .5)), i = floor(fx), a = fx - i, q = j * w + i, w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b, o = y * W + x, r = sq[px[o * 4]], g = sq[px[o * 4 + 1]], l = sq[px[o * 4 + 2]]; let sum = 0;
    for (let c = 0; c < k; c++) { const [A, B, C, D] = M[c], f = z => z[q] * w0 + z[q + 1] * w1 + z[q + w] * w2 + z[q + w + 1] * w3, z = sat((f(A) * r + f(B) * g + f(C) * l + f(D) - .06) / .88); v[c] = z; sum += z; } const n = 255 / max(1, sum, .7); for (let c = 0; c < k; c++) out[c][o] = v[c] * n + .5; } }
  return out;
}
/** A square piece of an RGBA picture as the network wants it, smooth also where it has to be enlarged. */
export function view(px, W, H, [bx, by, b]) {
  if (b >= N * 1.5) return shrink(px, W, H, [bx, by, b, b], N, N); const o = new Uint8ClampedArray(N * N * 4), at = (i, n) => { const v = min(n - 1.001, max(0, i)), k = floor(v); return [k, v - k]; };
  for (let y = 0; y < N; y++) { const [j, v] = at(by + (y + .5) * b / N - .5, H); for (let x = 0; x < N; x++) { const [i, u] = at(bx + (x + .5) * b / N - .5, W), k = (j * W + i) * 4, q = (y * N + x) * 4; for (let c = 0; c < 3; c++) o[q + c] = (px[k + c] * (1 - u) + px[k + 4 + c] * u) * (1 - v) + (px[k + W * 4 + c] * (1 - u) + px[k + W * 4 + 4 + c] * u) * v; o[q + 3] = 255; } }
  return o;
}
/** Everything after cropping; also what the worker runs. job: {px, W, H, tight:[x,y,w,h] in the crop, face:[x,y,w,h] in the crop, views: [[[x,y,side], ...]] in the crop} */
export async function work({ px, W, H, tight, face, views = [] }, o) {
  // the widest square of every place is looked at first, the others only where something is worn there: most ears are bare
  const T = [shrink(px, W, H, [0, 0, W, H], N, N), shrink(px, W, H, tight, N, N), ...views.map(v => view(px, W, H, v[0]))], worn = m => { for (let y = 92; y < 123; y++) for (let x = 113; x < 144; x++) if (m[5][y * N + x] > .15) return true; }, todo = [];
  const [A, B, ...R] = await classify(T, { ...o, more: r => views.flatMap((v, i) => worn(r[2 + i]) ? v.slice(1).map(q => { todo.push(i); return view(px, W, H, q); }) : []) }), near = views.map(() => []); R.forEach((m, i) => near[i < views.length ? i : todo[i - views.length]].push(Uint8Array.from(m[5], v => v * 255 + .5))); o.onProgress?.(.6); const [tx, ty, tw, th] = tight;
  // close-up where it reaches, faded out towards its border
  const at = c => (u, v) => { const a = bil(A[c], N, N, u * N - .5, v * N - .5), x = (u * W - tx) / tw, y = (v * H - ty) / th, e = min(x, y, 1 - x, 1 - y); if (e <= 0) return a; const b = bil(B[c], N, N, x * N - .5, y * N - .5), k = sat(e / .1); return a + (b - a) * k; };
  own(A, B, W, H, tight, face); const M = refine(px, W, H, [1, 3, 2, 4, 5].map(c => ({ at: at(c) }))); return { hair: M[0], face: M[1], body: M[2], clothes: M[3], other: M[4], near };
}
/** Hair of the people beside: keeps only what hangs together with this face. */
function own(A, B, W, H, [tx, ty, tw, th], [fx, fy, fw, fh]) {
  for (const [M, ox, oy, sx, sy] of [[A, 0, 0, W / N, H / N], [B, tx, ty, tw / N, th / N]]) {
    const keep = new Uint8Array(N * N), st = [], hot = i => M[1][i] + M[3][i] + M[5][i] > .5, cx = (fx + fw / 2 - ox) / sx, cy = (fy + fh / 2 - oy) / sy; for (let y = max(0, floor(cy - fh / sy * .3)); y < min(N, cy + fh / sy * .3); y++) for (let x = max(0, floor(cx - fw / sx * .25)); x < min(N, cx + fw / sx * .25); x++) { const i = y * N + x; if (hot(i) && !keep[i]) { keep[i] = 1; st.push(i); } } if (!st.length) continue;
    const far = fw / sx * 1.9; while (st.length) { const i = st.pop(), x = i % N, y = i / N | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, v = y + b, j = v * N + u; if (u < 0 || v < 0 || u >= N || v >= N || keep[j] || !hot(j) || Math.abs(u - cx) > far) continue; keep[j] = 1; st.push(j); } }
    const t = new Float32Array(N * N), k = mean(Float32Array.from(keep), N, N, 2, t); for (let i = 0; i < N * N; i++) { const f = sat(k[i] * 6); for (const c of [1, 3, 5]) M[c][i] *= f; } // loose strands a few pixels away still count
  }
}
/** segment(photo, face, {base, views}) -> Masks, see docs/PHOTO.md. `box` = [x, y, w, h] of the crop in the photo; masks have one value per photo pixel. `views`: places to look at more closely, each a list of squares [x, y, side], widest first, with the place in the middle and 40 % from the top; `near` has the things worn there, 256 x 256 per square, only the first one where nothing is. */
export async function segment(photo, face, { base = 'assets/', views = [], signal, onProgress } = {}) {
  gone(signal); const [x, y, w, h] = face.box, s = hypot(w, h) / 1.45, cx = x + w / 2, cy = y + h / 2, { width: PW, height: PH, data } = photo, box = inside(cx - s * 1.75, cy - s * 1.55, s * 3.5, s * 3.7, PW, PH), tb = inside(cx - s * .95, cy - s * 1.05, s * 1.9, s * 2.05, PW, PH);
  const [X, Y, W, H] = box, px = new Uint8ClampedArray(W * H * 4); for (let j = 0; j < H; j++) px.set(data.subarray(((Y + j) * PW + X) * 4, ((Y + j) * PW + X + W) * 4), j * W * 4);
  const job = { px, W, H, tight: [tb[0] - X, tb[1] - Y, tb[2], tb[3]], face: [x - X, y - Y, w, h], views: views.map(v => v.map(([a, b, c]) => [a - X, b - Y, c])) }, root = typeof document !== 'undefined' ? document.baseURI : import.meta.url, o = { lib: new URL('../../vendor/mediapipe/', import.meta.url).href, model: new URL(base + 'photo/seg.tflite', root).href };
  const m = await inWorker(job, o, signal, onProgress).catch(e => { if (e?.name === 'AbortError') throw e; console.info('segment: on the page, ' + (e?.message || e)); return work(job, { ...o, signal, onProgress }); }); gone(signal); return { width: W, height: H, box, ...m };
}
function inWorker(job, o, signal, onProgress) {
  return new Promise((ok, no) => {
    let w, t; const end = (f, v) => { clearTimeout(t); signal?.removeEventListener('abort', stop); w?.terminate(); f(v); }, stop = () => end(no, Object.assign(new Error('cancelled'), { name: 'AbortError', code: 'cancelled' })); signal?.addEventListener('abort', stop);
    try { w = startWorker(new URL('./segment.worker.js', import.meta.url).href, true); } catch (e) { return end(no, e); } t = setTimeout(() => end(no, new Error('no answer')), 8000);
    w.onerror = e => { e.preventDefault?.(); end(no, new Error(e.message || 'blocked')); }; w.onmessage = ({ data: d }) => { if (d.hello) { clearTimeout(t); try { w.postMessage({ job, o }); } catch (e) { end(no, e); } } else if (d.error) end(no, new Error(d.error)); else if (d.fraction) onProgress?.(d.fraction); else end(ok, d.masks); };
  });
}
