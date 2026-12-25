// Runs the two small networks of the photo path on onnxruntime-web: Google's GNM Landmark Regressor (729 points on the head, each with its uncertainty) and the BlazeFace finder.
// Both are Apache 2.0; tools/photo/convert_glr.py rebuilt them as ONNX. Runs in a worker, on the page, and in node.
export const SIZE = 448, NL = 729;
const err = (code, cause) => Object.assign(new Error(''), { code, cause }); export { err as photoError };
export async function get(url, onBytes) {
  for (let k = 0; ; k++) try {
    const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); if (!onBytes || !r.body) { const b = await r.arrayBuffer(); onBytes?.(b.byteLength); return b; }
    const rd = r.body.getReader(), P = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; P.push(value); n += value.length; onBytes(value.length); } const o = new Uint8Array(n); n = 0; for (const p of P) { o.set(p, n); n += p.length; } return o.buffer;
  } catch (e) { if (k > 1) throw err('model', e); await new Promise(r => setTimeout(r, 500)); }
}
/** Weights as packed by convert_glr.py -> float32 bytes. */
function expand(J, buf) {
  const o = new Float32Array(J.size / 4), u = new Uint8Array(buf); let p = 0, at = 0, half; const q12 = v => v > 2047 ? v - 4096 : v;
  for (const [bits, ch, per, last] of J.layout) {
    if (bits === 16) { half ||= Float32Array.from({ length: 65536 }, (_, h) => { const e = h >> 10 & 31, m = h & 1023; return (h >> 15 ? -1 : 1) * (e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24); }); const h = new Uint16Array(buf, p, ch); for (let i = 0; i < ch; i++) o[at + i] = half[h[i]]; at += ch; p += ch * 2; }
    else {
      const s = new Float32Array(buf, p, ch), n = ch * per; p += ch * 4; const put = (i, v) => { const c = i / per | 0; o[at + (last ? (i - c * per) * ch + c : i)] = v * s[c]; };
      if (bits === 8) { const b = new Int8Array(buf, p, n); for (let i = 0; i < n; i++) put(i, b[i]); p += n; } else { for (let i = 0; i < n; i += 2, p += 3) { put(i, q12(u[p] | (u[p + 1] & 15) << 8)); if (i + 1 < n) put(i + 1, q12(u[p + 1] >> 4 | u[p + 2] << 4)); } } at += n;
    } p = p + 3 & ~3;
  } return new Uint8Array(o.buffer);
}
let ortP; const vendor = new URL('../../vendor/onnxruntime/', import.meta.url).href;
const runtime = add => ortP ||= (async () => {
  const ort = await import(vendor + 'ort.wasm.min.mjs'), W = ort.env.wasm; W.numThreads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency || 2) >> 1)) : 1; W.proxy = false; W.wasmPaths = { mjs: vendor + 'ort-wasm-simd-threaded.mjs' }; ort.env.logLevel = 'error';
  W.wasmBinary ||= await get(vendor + 'ort-wasm-simd-threaded.wasm', add); return ort;
})().catch(e => { ortP = null; throw e.code ? e : err('model', e); });
const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
export class Nets {
  /** @param {string} base address of the assets folder */
  constructor(base) { this.dir = base + 'photo/'; this.on = () => {}; this.got = 0; }
  _once(k, f) { return this[k] ||= f().catch(e => { this[k] = null; throw e.code ? e : err('model', e); }); }
  add = n => { this.got += n; this.on(Math.min(1, this.got / 27.9e6)); };
  async free() { for (const k of ['f', 'p']) { const x = this[k]; this[k] = null; (await x?.catch(() => {}))?.s.release(); } }
  /** The 729 points on the average head, which of them lie on the face, and their mirror images. */
  info() { return this._once('i', async () => { const J = JSON.parse(new TextDecoder().decode(await get(this.dir + 'points.json'))); return { tpl: Float32Array.from(J.tpl), face: Uint8Array.from(J.face, c => +c), mirror: Uint16Array.from(J.mirror) }; }); }
  finder() { return this._once('f', async () => { const [ort, m] = await Promise.all([runtime(this.add), get(this.dir + 'faces.onnx', this.add)]); return { ort, s: await ort.InferenceSession.create(new Uint8Array(m), opts) }; }); }
  points() { return this._once('p', async () => {
    const [ort, m, J, w] = await Promise.all([runtime(this.add), get(this.dir + 'glr.onnx', this.add), get(this.dir + 'glr.json').then(b => JSON.parse(new TextDecoder().decode(b))), get(this.dir + 'glr.bin', this.add)]);
    return { ort, s: await ort.InferenceSession.create(new Uint8Array(m), { ...opts, externalData: [{ path: 'w', data: expand(J, w) }] }) };
  }); }
  /** One look at a square of the photo. box = [x, y, side] in photo pixels -> points and one-sigma errors in photo pixels. */
  async look(photo, box, mirror) {
    const { ort, s } = await this.points(), t = new ort.Tensor('uint8', crop(photo, box, SIZE, 3, mirror), [1, SIZE, SIZE, 3]), r = await s.run({ [s.inputNames[0]]: t }), a = s.outputNames.map(n => r[n]).sort((x, y) => y.data.length - x.data.length), k = box[2] / SIZE, p = new Float32Array(NL * 2), e = new Float32Array(NL);
    for (let i = 0; i < NL; i++) { const j = mirror ? mirror[i] : i, x = a[0].data[j * 2]; p[i * 2] = box[0] + (mirror ? SIZE - 1 - x : x) * k; p[i * 2 + 1] = box[1] + a[0].data[j * 2 + 1] * k; e[i] = Math.sqrt(Math.max(0, a[1].data[j])) * k; } for (const q of a) q.dispose?.(); t.dispose?.(); return { p, s: e, box };
  }
  /** BlazeFace on a square of the photo -> candidate faces [{x, y, w, h, score, k: 6 points}] in photo pixels. */
  async faces(photo, box) {
    const { ort, s } = await this.finder(), N = 128, u = crop(photo, box, N, 3), x = Float32Array.from(u, v => v / 127.5 - 1), r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, N, N, 3]) }), a = s.outputNames.map(n => r[n].data).sort((p, q) => q.length - p.length), o = [], k = box[2] / N;
    for (let i = 0; i < 896; i++) { const v = a[1][i]; if (v < -.4) continue; const big = i < 512, g = big ? 16 : 8, c = big ? i >> 1 : (i - 512) / 6 | 0, ax = (c % g + .5) * N / g, ay = ((c / g | 0) + .5) * N / g, d = a[0].subarray(i * 16, i * 16 + 16), w = d[2] * k, h = d[3] * k; o.push({ x: box[0] + (d[0] + ax) * k - w / 2, y: box[1] + (d[1] + ay) * k - h / 2, w, h, score: 1 / (1 + Math.exp(-v)), k: Array.from({ length: 6 }, (_, j) => [box[0] + (d[4 + 2 * j] + ax) * k, box[1] + (d[5 + 2 * j] + ay) * k]) }); }
    return o;
  }
}
/** Square of a photo, resampled to n x n (averaged when shrinking, black outside), RGB bytes. */
export function crop({ width: W, height: H, data }, [x0, y0, side], n, ch = 3, mirror) {
  const k = side / n, out = new Uint8Array(n * n * ch), r = Math.max(1, k * .75), tap = (o, L) => { const T = []; for (let i = 0; i < n; i++) { const c = o + i * k + (k > 1 ? (k - 1) / 2 : 0), a = Math.ceil(c - r), b = Math.floor(c + r), w = []; let s = 0; for (let j = a; j <= b; j++) { const v = Math.max(0, 1 - Math.abs(j - c) / r); s += v; w.push(v); } T.push([a, w.map(v => v / s)]); } return T; };
  const X = tap(x0, W), Y = tap(y0, H), ya = Math.max(0, Y[0][0]), yb = Math.min(H, Y[n - 1][0] + Y[n - 1][1].length), T = new Float32Array(Math.max(0, yb - ya) * n * ch);
  for (let y = ya; y < yb; y++) for (let i = 0; i < n; i++) { const [a, w] = X[i], o = ((y - ya) * n + (mirror ? n - 1 - i : i)) * ch; for (let j = 0; j < w.length; j++) { const x = a + j; if (x < 0 || x >= W) continue; const p = (y * W + x) * 4; for (let c = 0; c < ch; c++) T[o + c] += w[j] * data[p + c]; } }
  for (let i = 0; i < n; i++) { const [a, w] = Y[i], o = i * n * ch; for (let q = 0; q < n * ch; q++) { let v = 0; for (let j = 0; j < w.length; j++) { const y = a + j; if (y >= ya && y < yb) v += w[j] * T[(y - ya) * n * ch + q]; } out[o + q] = v + .5; } }
  return out;
}
/** The square the landmark network wants around a set of points. */
export function around(p) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } const s = Math.max(c - a, d - b) * 1.2; return [(a + c - s) / 2, (b + d - s) / 2, s]; }
export const iou = (a, b) => { const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]), h = Math.min(a[1] + (a[3] ?? a[2]), b[1] + (b[3] ?? b[2])) - Math.max(a[1], b[1]), i = Math.max(0, w) * Math.max(0, h); return i / (a[2] * (a[3] ?? a[2]) + b[2] * (b[3] ?? b[2]) - i); };
