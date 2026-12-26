// Folds, pouches and hollows the fitted head does not have, read from how they shade in the photo (shape from shading). Pure functions, used by texture.js.
// The light is known by now, and so is how brightness changes when skin tilts a little: `gu`, `gv` say it for a height that rises along u or v. Hollows are darker than what surrounds them whatever the light, `VALLEY` says how much.
// Unknown is z, the steepness of the surface; the height is z divided by frequency (`rise`), so big and small folds are found equally well and a few rounds are enough.
import { blur } from './texture.js';
const F32 = n => new Float32Array(n), BANDS = [.8, 1.6, 3.2, 6.4, 12.8, 25.6, 51.2], GAIN = [.65, 1, 1.15, 1.15, 1.15, 1.15]; // blur radii in texels, an octave apart; pores and the finest lines are dark more than they are deep
/** Height for steepness: every octave of z times its own size, in texels. Wide octaves are done on coarser grids. The operator is as good as its own transpose. */
export function rise(z, w, h, from = 0) {
  const o = F32(w * h), f = 2 ** -(from > 2 ? 1 + (from > 4) : 0), end = from < 3 ? 3 : from < 5 ? 5 : BANDS.length - 1; let a = from ? z : blur(z, w, h, BANDS[0]);
  for (let j = from; j < end; j++) { const b = blur(a, w, h, f * Math.sqrt(BANDS[j + 1] ** 2 - BANDS[j] ** 2)), k = GAIN[j] * BANDS[j]; for (let i = 0; i < o.length; i++) o[i] += k * (a[i] - b[i]); a = b; }
  if (end < BANDS.length - 1) { const W = (w >> 1) + 1, H = (h >> 1) + 1; twice(rise(half(a, w, h, W, H), W, H, end), W, H, o, w, h); } return o;
}
const half = (a, w, h, W, H) => { const o = F32(W * H); for (let y = 0; y < H; y++) { const p = Math.min(h - 1, 2 * y) * w, q = Math.min(h - 1, 2 * y + 1) * w; for (let x = 0; x < W; x++) { const l = Math.min(w - 1, 2 * x), r = Math.min(w - 1, 2 * x + 1); o[y * W + x] = .25 * (a[p + l] + a[p + r] + a[q + l] + a[q + r]); } } return o; };
const twice = (a, W, H, o, w, h) => { for (let y = 0; y < h; y++) { const j = y >> 1, k = Math.min(H - 1, Math.max(0, j + (y & 1 ? 1 : -1))); for (let x = 0; x < w; x++) { const i = x >> 1, l = Math.min(W - 1, Math.max(0, i + (x & 1 ? 1 : -1))); o[y * w + x] += .5625 * a[j * W + i] + .1875 * (a[j * W + l] + a[k * W + i]) + .0625 * a[k * W + l]; } } };
/**
 * s: ln brightness that the smooth head does not explain, w: how far to trust it (0..1), gu, gv: change of s for a height that rises by one texel per texel along x or y (down), all w x h.
 * @returns { rise: height in texels, tilt: what tilting explains of s, deep: what depth explains of s }
 */
export function* solveFolds(s0, w0, gu0, gv0, W0, H0, { valley = .5, prior = .05, rounds = 8 } = {}) {
  // only the part of the picture where something is known, and a margin
  let xa = W0, xb = 0, ya = H0, yb = 0; for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) if (w0[y * W0 + x] > .02) { if (x < xa) xa = x; if (x > xb) xb = x; if (y < ya) ya = y; if (y > yb) yb = y; } const pad = 40; xa = Math.max(0, xa - pad); ya = Math.max(0, ya - pad); const W = Math.max(8, Math.min(W0, xb + pad) - xa), H = Math.max(8, Math.min(H0, yb + pad) - ya), cut = a => { const o = F32(W * H); for (let y = 0; y < H; y++) o.set(a.subarray((y + ya) * W0 + xa, (y + ya) * W0 + xa + W), y * W); return o; }, back0 = a => { const o = F32(W0 * H0); for (let y = 0; y < H; y++) o.set(a.subarray(y * W, y * W + W), (y + ya) * W0 + xa); return o; }, s = cut(s0), w = cut(w0), gu = cut(gu0), gv = cut(gv0);
  const n = W * H, X = F32(n), t = F32(n), dx = (h, o) => { for (let y = 1; y < H - 1; y++) for (let i = y * W + 1, e = i + W - 2; i < e; i++) o[i] = gu[i] * (h[i + 1] - h[i - 1]) * .5 + gv[i] * (h[i + W] - h[i - W]) * .5; return o; };
  const fwd = z => { const o = dx(rise(z, W, H), F32(n)); for (let i = 0; i < n; i++) o[i] += valley * z[i]; return o; };
  const back = r => { t.fill(0); for (let y = 1; y < H - 1; y++) for (let i = y * W + 1, e = i + W - 2; i < e; i++) { const a = r[i] * gu[i] * .5, b = r[i] * gv[i] * .5; t[i + 1] += a; t[i - 1] -= a; t[i + W] += b; t[i - W] -= b; } const o = rise(t, W, H); for (let i = 0; i < n; i++) o[i] += valley * r[i]; return o; };
  // conjugate gradients on (K'wK + prior) z = K'w s
  const ws = F32(n); for (let i = 0; i < n; i++) ws[i] = w[i] * s[i]; let r = back(ws), p = r.slice(), rr = 0; for (let i = 0; i < n; i++) rr += r[i] * r[i]; const r0 = rr;
  for (let k = 0; k < rounds && rr > 1e-4 * r0; k++) { const q = fwd(p); for (let i = 0; i < n; i++) q[i] *= w[i]; const A = back(q); let pa = 0; for (let i = 0; i < n; i++) { A[i] += prior * p[i]; pa += p[i] * A[i]; } const a = rr / (pa || 1e-9); let r2 = 0; for (let i = 0; i < n; i++) { X[i] += a * p[i]; r[i] -= a * A[i]; r2 += r[i] * r[i]; } const b = r2 / rr; rr = r2; for (let i = 0; i < n; i++) p[i] = r[i] + b * p[i]; yield (k + 1) / rounds; }
  const h = rise(X, W, H), tilt = dx(h, F32(n)), deep = F32(n); for (let i = 0; i < n; i++) deep[i] = valley * X[i]; return { rise: back0(h), tilt: back0(tilt), deep: back0(deep) };
}

/**
 * Where the skin has real creases, for a k x k picture: dark lines a centimetre long with brighter skin on both sides. The edge of a shadow has one bright side, spots and stubble are not long.
 * where: 0..1, what a line counts here; level: 0..1, how far only lines that run across count (upright ones on a forehead are strands of hair); noise: how much darker than its sides a line has to be.
 * @returns [near a line, how many lines there are around]
 */
export function creases(s, w, where, level, k, noise) {
  const n = k * k, b = F32(n), W1 = blur(w, k, k, 1.1), W4 = blur(w, k, k, 4), R = F32(n), V = [0, 1, 2, 3].map(() => F32(n)), m = 19, L = [0, 0, 0, 0], t = F32(7); for (let i = 0; i < n; i++) b[i] = s[i] * w[i]; blur(b, k, k, 1.1, b); for (let i = 0; i < n; i++) b[i] /= W1[i] + 1e-3;
  const mid = () => { for (let a = 1; a < 7; a++) { const v = t[a]; let j = a - 1; while (j >= 0 && t[j] > v) { t[j + 1] = t[j]; j--; } t[j + 1] = v; } return t[3]; }; // the middle one of seven places along the line: a mole is dark at two or three of them, a crease at most
  for (const d of [3, 6]) {
    const q = Math.round(d * .707), across = [d, d * k, q * k + q, q * k - q], along = [4, 8, 12].map(e => { const r = Math.round(.7 * e); return [e * k, e, r * k - r, r * k + r]; });
    for (let y = 7; y < k - 7; y++) for (let i = y * k + 7, e = i + k - 14; i < e; i++) if (W4[i]) for (let a = 0; a < 4; a++) V[a][i] = Math.max(-.1, Math.min(b[i + across[a]], b[i - across[a]]) - b[i]);
    for (let y = m; y < k - m; y++) for (let i = y * k + m, e = i + k - 2 * m; i < e; i++) { if (W4[i] <= .6 || !(w[i] * where[i])) continue; for (let a = 0; a < 4; a++) { const v = V[a]; t[0] = v[i]; let j = 1; for (const o of along) { t[j++] = v[i + o[a]]; t[j++] = v[i - o[a]]; } L[a] = mid(); } for (let a = 0; a < 4; a++) { const v = (L[a] - Math.max(0, L[a ^ 1])) * (a === 1 ? 1 : 1 - level[i]); if (v > R[i]) R[i] = v; } }
  }
  for (let i = 0; i < n; i++) R[i] = Math.max(0, R[i] - noise[i]) * w[i] * where[i]; return [6, 12].map(p => { const E = blur(R, k, k, p), W = blur(w, k, k, p); for (let i = 0; i < n; i++) E[i] /= W[i] + .05; return E; });
}
