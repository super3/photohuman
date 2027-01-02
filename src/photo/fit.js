// Fits Google's GNM head to the 729 points found in a photo, then makes the same person at rest in the engine's frame.
// The fit is a maximum-a-posteriori Levenberg-Marquardt over identity, expression, head and eye rotation, place, focal length and optical centre (pictures are often cropped). Terms follow the landmark fitter of GNM Prediction
// (weights from each point's own uncertainty, statistical priors, robust loss); what differs is that the priors are true standard deviations and that the photo itself says how much expression to expect.
import { get, around, iou, photoError } from './glr.js'; import { push, wings } from './wings.js'; import { lips, shift } from './lips.js'; import { joint } from './sides.js'; import { run, pose, settle, judge, angles, LIMITS } from './detect.js';
/** Photo + Face -> Fit, see docs/PHOTO.md. Rejects with .code 'too-small' | 'too-turned' | 'covered' | 'cut-off' | 'model' | 'failed' | 'cancelled'. */
export const fitFace = (photo, face, opts = {}) => run('fit', photo, face, opts);

const T = { float32: Float32Array, uint32: Uint32Array, int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array, int8: Int8Array };
const unpack = (m, buf, only) => Object.fromEntries(Object.entries(m.arrays).filter(([k]) => !only || only.test(k)).map(([k, a]) => { const r = new T[a.dtype](buf, a.off, a.shape.reduce((x, y) => x * y, 1)); return [k, a.scale ? Float32Array.from(r, v => v * a.scale) : r]; }));
const mul = (a, b) => { const o = new Float64Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
const tr = a => Float64Array.of(a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]), app = (a, x, y, z) => [a[0] * x + a[1] * y + a[2] * z, a[3] * x + a[4] * y + a[5] * z, a[6] * x + a[7] * y + a[8] * z];
const exp = ([x, y, z]) => { const t = Math.hypot(x, y, z), s = t < 1e-8 ? 1 : Math.sin(t) / t, c = t < 1e-8 ? .5 : (1 - Math.cos(t)) / (t * t); return Float64Array.of(1 - c * (y * y + z * z), c * x * y - s * z, c * x * z + s * y, c * x * y + s * z, 1 - c * (x * x + z * z), c * y * z - s * x, c * x * z - s * y, c * y * z + s * x, 1 - c * (x * x + y * y)); };
const log = R => { const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)), t = Math.acos(c), v = [R[7] - R[5], R[2] - R[6], R[3] - R[1]]; if (t < 1e-6) return v.map(x => x / 2); if (t < 3.1) { const k = t / (2 * Math.sin(t)); return v.map(x => x * k); } const d = [R[0], R[4], R[8]].map(x => Math.sqrt(Math.max(0, (x - c) / (1 - c)))), i = d.indexOf(Math.max(...d)), a = [0, 0, 0]; a[i] = d[i]; for (let j = 0; j < 3; j++) if (j !== i) a[j] = (R[i * 3 + j] + R[j * 3 + i]) / (2 * (1 - c) * d[i]); const s = v[0] * a[0] + v[1] * a[1] + v[2] * a[2] < 0 ? -1 : 1; return a.map(x => x * s * t); };

/** The head model: averages, directions, joints. */
export class Head {
  static async load(base, on) { const d = base + 'photo/', [m, b] = await Promise.all([get(d + 'gnm.json'), get(d + 'gnm.bin', on)]); return new Head(JSON.parse(new TextDecoder().decode(m)), b); }
  constructor(meta, buf) {
    const a = this.a = unpack(meta, buf), n = this.n = meta.nHead, S = meta.arrays; this.idKeep = meta.identity; this.exKeep = meta.expression;
    const part = (name, on, first, flip) => { const o = []; for (const w of ['16', '8']) { const q = a[name + w]; if (!q) continue; const k = S[name + w].shape[0], v = S[name + w].shape[1]; for (let i = 0; i < k; i++) o.push({ on, flip, d: q.subarray(i * v * 3, (i + 1) * v * 3), s: a[name + w + 's'][i] }); } return o; };
    const right = a.eyeOn.map(v => a.mirror[v]); this.dirs = [...part('id'), ...part('iris', a.irisOn), ...part('eye', a.eyeOn), ...part('eye', right, 0, true), ...part('mouth', a.mouthOn), ...part('tongue', a.tongueOn)]; this.nz = meta.identity.length; this.ne = this.dirs.length - this.nz;
    let p = this.nz; this.groups = [['eye', a.eyeOn], ['eye', right], ['mouth'], ['tongue']].map(([k]) => { const c = S[k + '16'].shape[0] + S[k + '8'].shape[0]; return [p, p += c]; });
    // rows of all directions at the 729 points: (3 * 729) x (nz + ne)
    const L = a.lm, N = this.N = this.dirs.length, B = this.B = new Float64Array(L.length * 3 * N), at = new Map(); L.forEach((v, i) => at.set(v, [...(at.get(v) || []), i]));
    this.dirs.forEach((d, j) => { const put = (v, r) => { for (const i of at.get(v) || []) for (let c = 0; c < 3; c++) B[(i * 3 + c) * N + j] = d.d[r + c] * d.s * (d.flip && !c ? -1 : 1); }; if (d.on) d.on.forEach((v, r) => put(v, r * 3)); else for (const v of at.keys()) put(v, v * 3); });
    this.X0 = Float64Array.from({ length: L.length * 3 }, (_, i) => a.tpl[L[i / 3 | 0] * 3 + i % 3]); this.W = Float64Array.from({ length: L.length * 4 }, (_, i) => a.skin[(i & 3) * n + L[i >> 2]] / 65535);
    // points that count double: the outline of the cheekbones, jaw and chin, where few points hold the shape against the average face, and the irises, which say how far apart the eyes are
    this.trust = Float64Array.from(L, (v, i) => { const x = Math.abs(a.tpl[v * 3]), y = a.tpl[v * 3 + 1], z = a.tpl[v * 3 + 2]; if (this.W[i * 4 + 2] > .5 || this.W[i * 4 + 3] > .5) return 2; return a.lmMask[i] && (x > .06 && y > .244 && y < .309 && z > .006 && z < .076 || x > .038 && y > .189 && y < .239 && z > .016 || x < .025 && y > .169 && y < .189 && z < .111 || x < .014 && y > .183 && y < .199 && z > .104) ? 2 : 1; });
  }
  /** Head vertices at rest for the given numbers (identity, then expression if wanted). */
  shape(p, from = 0, to = p.length) { const X = Float64Array.from(this.a.tpl); for (let j = from; j < to; j++) { const w = p[j]; if (!w) continue; const { on, d, s, flip } = this.dirs[j], k = w * s; if (!on) for (let i = 0; i < d.length; i++) X[i] += k * d[i]; else for (let i = 0; i < on.length; i++) { const v = on[i] * 3; X[v] += (flip ? -k : k) * d[i * 3]; X[v + 1] += k * d[i * 3 + 1]; X[v + 2] += k * d[i * 3 + 2]; } } return X; }
  joints(p) { const J = Float64Array.from(this.a.joints); for (let k = 0; k < this.nz; k++) for (let i = 0; i < 12; i++) J[i] += p[k] * this.a.jointId[k * 12 + i]; return J; }
}
/** World rotation and place of the four joints. */
function chain(j, R, t) {
  const d = (a, b) => [j[a * 3] - j[b * 3], j[a * 3 + 1] - j[b * 3 + 1], j[a * 3 + 2] - j[b * 3 + 2]], add = (a, b) => a.map((x, i) => x + b[i]), H = mul(R[0], R[1]), P0 = [j[0] + t[0], j[1] + t[1], j[2] + t[2]], P1 = add(P0, app(R[0], ...d(1, 0)));
  return { G: [R[0], H, mul(H, R[2]), mul(H, R[3])], P: [P0, P1, add(P1, app(H, ...d(2, 1))), add(P1, app(H, ...d(3, 1)))] };
}
const KIDS = [[0, 1, 2, 3], [1, 2, 3], [2], [3]], PAR = [0, 0, 1, 1];
/** Priors, one sigma each. head, eye: how far they turn (rad); pair: how differently the two eyes turn; look, out: only sideways it is tighter, round what acting.js does with the eyes of somebody who looks at you (twice KAPPA, less the angle between the two lines of sight). Left free, wide-set eyes were taken for eyes that look outwards, and came out too close together once the person looked at the viewer. */
export const TUNE = { infl: 2.4, head: .15, eye: .3, pair: .08, look: .015, out: .105, focal: 1.35, spread: .25, centre: .2, robust: 3, kex: 1, adapt: 2, few: 12, neck: 20, rigid: 5, steps: 24 };
/**
 * q: 729 x 2 pixels, s: one sigma per point in pixels, size: [w, h].
 * opt.known = { m, L }: what other photos of the same person say about the identity (mean and information matrix, nz x nz) in place of the average face. opt.learn: also gives `L`, what is known about the identity afterwards, whatever pose, expression and lens were.
 * @returns p (identity then expression), R (4 local rotations), t, f, err (pixels per point)
 */
export async function solve(H, q, s, size, opt = {}, tell = () => {}, pause = async () => {}) {
  const O = { ...TUNE, ...opt }, { B, X0, W, N, nz, groups, a } = H, L = q.length / 2, n = N + 18, mid = [size[0] / 2, size[1] / 2], sc = O.centre * Math.max(...size), f0 = O.f || O.focal * Math.max(...size), sf = O.f ? O.fs || 1e-4 : O.spread;
  const inv = new Float64Array(L); for (let i = 0; i < L; i++) inv[i] = H.trust[i] / (Math.max(s[i], 1e-3) * O.infl * (a.lmTongue[i] ? 4 : 1 + (O.neck - 1) * Math.min(1, 2 * W[i * 4])));
  const rows = L * 2, J = new Float64Array(rows * n), A = new Float64Array(n * n), b = new Float64Array(n), M = new Float64Array(n * n), kx = new Float64Array(N).fill(1); for (let i = nz; i < N; i++) kx[i] = O.kex; const rob = new Float64Array(L).fill(1);
  const at = (p, R, t, lf, pc) => { const cx = mid[0] + pc[0], cy = mid[1] + pc[1]; const X = Float64Array.from(X0); for (let r = 0; r < X.length; r++) { let v = 0; const o = r * N; for (let k = 0; k < N; k++) v += B[o + k] * p[k]; X[r] += v; } const j = H.joints(p), { G, P } = chain(j, R, t), f = f0 * Math.exp(lf), V = new Float64Array(L * 3), u = new Float64Array(L * 2); let ok = true;
    for (let i = 0; i < L; i++) { let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) { const w = W[i * 4 + k]; if (!w) continue; const v = app(G[k], X[i * 3] - j[k * 3], X[i * 3 + 1] - j[k * 3 + 1], X[i * 3 + 2] - j[k * 3 + 2]); x += w * (v[0] + P[k][0]); y += w * (v[1] + P[k][1]); z += w * (v[2] + P[k][2]); } if (z < .05) ok = false; V[i * 3] = x; V[i * 3 + 1] = y; V[i * 3 + 2] = z; u[i * 2] = x / z * f + cx; u[i * 2 + 1] = y / z * f + cy; } return { X, j, G, P, f, V, u, ok, cx, cy }; };
  const rv = R => R.map(log), sq = v => v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const known = O.known, pull = p => { const g = new Float64Array(nz); for (let k = 0; k < nz; k++) for (let j = 0; j < nz; j++) g[k] += known.L[k * nz + j] * (p[j] - known.m[j]); return g; }; // how hard the other photos pull
  let aim = 0; const apart = r => r[2].map((v, i) => v - r[3][i] - (i === 1 ? aim : 0)); // how differently the two eyes are turned, less what is usual for somebody who looks at one point near the camera
  const cost = (S, p, R, lf, pc) => { let c = lf * lf / (sf * sf) + (pc[0] ** 2 + pc[1] ** 2) / (sc * sc); for (let k = known ? nz : 0; k < N; k++) c += (p[k] / kx[k]) ** 2; if (known) { const g = pull(p); for (let k = 0; k < nz; k++) c += g[k] * (p[k] - known.m[k]); } const r = rv(R); c += sq(r[1]) / O.head ** 2 + (sq(r[2]) + sq(r[3])) / O.eye ** 2 + apart(r).reduce((s, v, i) => s + (v / (i === 1 ? O.look : O.pair)) ** 2, 0); for (let i = 0; i < L; i++) c += rob[i] * inv[i] * inv[i] * ((S.u[i * 2] - q[i * 2]) ** 2 + (S.u[i * 2 + 1] - q[i * 2 + 1]) ** 2); return c; };
  // start: upright head in front of the camera, size from the spread of the face points
  let p = new Float64Array(N), R = [O.start || exp([Math.PI, 0, 0]), exp([0, 0, 0]), exp([0, 0, 0]), exp([0, 0, 0])], lf = 0, pc = [0, 0], t = [0, 0, 1], S; { let mx = 0, my = 0, m = 0, d = 0, e = 0; const V0 = [0, 0, 0]; for (let i = 0; i < L; i++) if (a.lmMask[i]) { mx += q[i * 2]; my += q[i * 2 + 1]; m++; for (let k = 0; k < 3; k++) V0[k] += X0[i * 3 + k]; } mx /= m; my /= m; V0.forEach((v, k) => V0[k] = v / m); for (let i = 0; i < L; i++) if (a.lmMask[i]) { d += (q[i * 2] - mx) ** 2 + (q[i * 2 + 1] - my) ** 2; const v = app(R[0], X0[i * 3] - V0[0], X0[i * 3 + 1] - V0[1], X0[i * 3 + 2] - V0[2]); e += v[0] ** 2 + v[1] ** 2; } const z = f0 * Math.sqrt(e / d), j = a.joints, v = app(R[0], V0[0] - j[0], V0[1] - j[1], V0[2] - j[2]); t = [(mx - mid[0]) * z / f0 - v[0] - j[0], (my - mid[1]) * z / f0 - v[1] - j[1], z - v[2] - j[2]]; }
  if (known) p.set(known.m.subarray(0, nz)); S = at(p, R, t, lf, pc); let lam = 1e-3, last = 0, it = 0; const hist = [], nB = N; let full = null;
  for (; it < O.steps; it++) {
    const stiff = it < O.rigid, [e, o] = [S.P[2], S.P[3]]; aim = O.out - Math.hypot(e[0] - o[0], e[1] - o[1], e[2] - o[2]) / e[2]; if (O.adapt && it > O.rigid) for (const [g0, g1] of groups) { let e2 = 0; for (let k = g0; k < g1; k++) e2 += p[k] * p[k]; const v = Math.sqrt((e2 + O.adapt * O.kex ** 2) / (O.few + O.adapt)); for (let k = g0; k < g1; k++) kx[k] = v; }
    if (it > O.rigid + 1) for (let i = 0; i < L; i++) { const r2 = ((S.u[i * 2] - q[i * 2]) ** 2 + (S.u[i * 2 + 1] - q[i * 2 + 1]) ** 2) * (inv[i] * O.infl) ** 2 / 2; rob[i] = 1 / (1 + r2 / O.robust ** 2); }
    // ---- Jacobian: every row already divided by its sigma
    J.fill(0); const { X, j, G, P, f, V, u, cx, cy } = S, D = []; // D[k] = how joint k's place moves with identity, minus what its rotation takes back
    { const dj = k => { const o = new Float64Array(3 * nz); for (let z = 0; z < nz; z++) for (let c = 0; c < 3; c++) o[c * nz + z] = a.jointId[z * 12 + k * 3 + c]; return o; }, m3 = (g, x) => { const o = new Float64Array(3 * nz); for (let z = 0; z < nz; z++) for (let c = 0; c < 3; c++) o[c * nz + z] = g[c * 3] * x[z] + g[c * 3 + 1] * x[nz + z] + g[c * 3 + 2] * x[2 * nz + z]; return o; }, ad = (x, y, w) => x.map((v, i) => v + w * y[i]), e = [0, 1, 2, 3].map(dj), pp = [e[0]]; for (let k = 1; k < 4; k++) pp[k] = ad(pp[PAR[k]], m3(G[PAR[k]], ad(e[k], e[PAR[k]], -1)), 1); for (let k = 0; k < 4; k++) D[k] = ad(pp[k], m3(G[k], e[k]), -1); }
    const Q = new Float64Array(9), Dq = new Float64Array(3 * nz);
    for (let i = 0; i < L; i++) {
      const w0 = inv[i] * Math.sqrt(rob[i]), z = V[i * 3 + 2], g = f / z, X_ = X[i * 3], Y_ = X[i * 3 + 1], Z_ = X[i * 3 + 2]; Q.fill(0); Dq.fill(0); for (let k = 0; k < 4; k++) { const w = W[i * 4 + k]; if (!w) continue; for (let c = 0; c < 9; c++) Q[c] += w * G[k][c]; if (!stiff) for (let c = 0; c < 3 * nz; c++) Dq[c] += w * D[k][c]; }
      const turn = KIDS.map((ks, k) => { let x = 0, y = 0, zz = 0; for (const m of ks) { const w = W[i * 4 + m]; if (!w) continue; const v = app(G[m], X_ - j[m * 3], Y_ - j[m * 3 + 1], Z_ - j[m * 3 + 2]); x += w * (v[0] + P[m][0] - P[k][0]); y += w * (v[1] + P[m][1] - P[k][1]); zz += w * (v[2] + P[m][2] - P[k][2]); } return [x, y, zz]; });
      for (let r = 0; r < 2; r++) {
        const o = (i * 2 + r) * n, a0 = r ? 0 : g * w0, a1 = r ? g * w0 : 0, a2 = -(u[i * 2 + r] - (r ? cy : cx)) / z * w0;
        if (!stiff) { const b0 = a0 * Q[0] + a1 * Q[3] + a2 * Q[6], b1 = a0 * Q[1] + a1 * Q[4] + a2 * Q[7], b2 = a0 * Q[2] + a1 * Q[5] + a2 * Q[8], o0 = i * 3 * N, o1 = o0 + N, o2 = o1 + N; for (let k = 0; k < N; k++) J[o + k] = b0 * B[o0 + k] + b1 * B[o1 + k] + b2 * B[o2 + k]; for (let k = 0; k < nz; k++) J[o + k] += a0 * Dq[k] + a1 * Dq[nz + k] + a2 * Dq[2 * nz + k]; }
        for (let k = 0; k < (stiff ? 1 : 4); k++) { const [x, y, zz] = turn[k]; J[o + nB + k * 3] = a1 * -zz + a2 * y; J[o + nB + k * 3 + 1] = a0 * zz + a2 * -x; J[o + nB + k * 3 + 2] = a0 * -y + a1 * x; }
        J[o + nB + 12] = a0; J[o + nB + 13] = a1; J[o + nB + 14] = a2; if (!stiff) { J[o + nB + 15] = (u[i * 2 + r] - (r ? cy : cx)) * w0; J[o + nB + 16 + r] = w0; }
      }
    }
    // ---- normal equations with the priors
    A.fill(0); b.fill(0); const nzr = new Int32Array(n); for (let i = 0; i < rows; i++) { const o = i * n, e = (u[i] - q[i]) * inv[i >> 1] * Math.sqrt(rob[i >> 1]); let c = 0; for (let k = 0; k < n; k++) if (J[o + k]) nzr[c++] = k; for (let x = 0; x < c; x++) { const k = nzr[x], v = J[o + k], ok = k * n; b[k] -= v * e; for (let y = 0; y <= x; y++) A[ok + nzr[y]] += v * J[o + nzr[y]]; } }
    if (known) { const g = pull(p); for (let k = 0; k < nz; k++) { b[k] -= g[k]; for (let j = 0; j <= k; j++) A[k * n + j] += known.L[k * nz + j]; } } for (let k = known ? nz : 0; k < N; k++) { const w = 1 / (kx[k] * kx[k]); A[k * n + k] += w; b[k] -= p[k] * w; } { const w = 1 / (sf * sf), k = nB + 15; A[k * n + k] += w; b[k] -= lf * w; for (let c = 0; c < 2; c++) { const k = nB + 16 + c, w = 1 / (sc * sc); A[k * n + k] += w; b[k] -= pc[c] * w; } }
    const rr = rv(R), soft = (list, res, w0, w1 = w0) => { for (let c = 0; c < 3; c++) { const c0 = [], w = c === 1 ? w1 : w0; for (const [k, Gp, sg] of list) for (let x = 0; x < 3; x++) c0.push([nB + k * 3 + x, sg * Gp[x * 3 + c]]); for (const [x, v] of c0) { b[x] -= w * v * res[c]; for (const [y, v2] of c0) if (y <= x) A[x * n + y] += w * v * v2; } } };
    soft([[1, G[0], 1]], rr[1], 1 / O.head ** 2); soft([[2, G[1], 1]], rr[2], 1 / O.eye ** 2); soft([[3, G[1], 1]], rr[3], 1 / O.eye ** 2); soft([[2, G[1], 1], [3, G[1], -1]], apart(rr), 1 / O.pair ** 2, 1 / O.look ** 2);
    if (O.learn) full = A.slice(); const free = k => !stiff || k >= nB && k < nB + 3 || k >= nB + 12 && k < nB + 15, c0 = cost(S, p, R, lf, pc); let c1 = c0, hit = false;
    for (let k = 0; k < 8 && !hit; k++) {
      M.set(A); for (let x = 0; x < n; x++) { if (free(x)) M[x * n + x] *= 1 + lam; else { for (let y = 0; y < x; y++) M[x * n + y] = 0; for (let y = x + 1; y < n; y++) M[y * n + x] = 0; M[x * n + x] = 1; } } const d = Float64Array.from(b, (v, x) => free(x) ? v : 0); if (!cholesky(M, d, n)) { lam = Math.max(lam * 6, 1e-5); continue; }
      const p1 = p.map((v, x) => v + d[x]), l1 = lf + d[nB + 15], pc1 = [pc[0] + d[nB + 16], pc[1] + d[nB + 17]], t1 = t.map((v, x) => v + d[nB + 12 + x]), dl = [0, 1, 2, 3].map(k => exp([d[nB + k * 3], d[nB + k * 3 + 1], d[nB + k * 3 + 2]])), R1 = [mul(dl[0], R[0]), ...[1, 2, 3].map(k => { const g = G[PAR[k]]; return mul(tr(g), mul(dl[k], mul(g, R[k]))); })], S1 = at(p1, R1, t1, l1, pc1); c1 = S1.ok ? cost(S1, p1, R1, l1, pc1) : 1e30;
      if (c1 < c0 * (1 + 1e-9)) { p = p1; R = R1; t = t1; lf = l1; pc = pc1; S = S1; lam = Math.max(lam / 5, 1e-7); hit = true; } else lam = Math.max(lam * 6, 1e-5);
    }
    if (O.log) hist.push([it, c0, c1, lam]); tell((it + 1) / O.steps); await pause(); if (!hit) break; if (it > O.rigid + 4 && c0 - c1 < 1e-3 * c0) { if (++last > 1) break; } else last = 0;
  }
  const err = new Float32Array(L); for (let i = 0; i < L; i++) err[i] = Math.hypot(S.u[i * 2] - q[i * 2], S.u[i * 2 + 1] - q[i * 2 + 1]); return { p, R, t, f: S.f, c: [S.cx, S.cy], far: Math.hypot(...[0, 1, 2].map(c => (S.P[2][c] + S.P[3][c]) / 2)), u: S.u, err, rob, it, hist, kx, ...(O.learn && { L: marginal(full, n, nz) }) };
}
/** What a solved system says about its first m numbers when the others may be anything: A11 - A12 A22^-1 A21, from the lower triangle of A (n x n). */
export function marginal(A, n, m) {
  const o = n - m, C = new Float64Array(o * o), V = new Float64Array(o * m), L = new Float64Array(m * m); for (let i = 0; i < o; i++) { for (let j = 0; j <= i; j++) C[i * o + j] = A[(m + i) * n + m + j]; C[i * o + i] += 1e-9 * (1 + C[i * o + i]); for (let j = 0; j < m; j++) V[i * m + j] = A[(m + i) * n + j]; }
  for (let i = 0; i < o; i++) { for (let j = 0; j <= i; j++) { let s = C[i * o + j]; for (let k = 0; k < j; k++) s -= C[i * o + k] * C[j * o + k]; C[i * o + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / C[j * o + j]; } for (let j = 0; j < m; j++) { let s = V[i * m + j]; for (let k = 0; k < i; k++) s -= C[i * o + k] * V[k * m + j]; V[i * m + j] = s / C[i * o + i]; } }
  for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) { let s = A[i * n + j]; for (let k = 0; k < o; k++) s -= V[k * m + i] * V[k * m + j]; L[i * m + j] = L[j * m + i] = s; } return L;
}
/** In-place Cholesky solve of the lower triangle. */
function cholesky(A, b, n) {
  for (let i = 0; i < n; i++) { const oi = i * n; for (let j = 0; j <= i; j++) { const oj = j * n; let s = A[oi + j]; for (let k = 0; k < j; k++) s -= A[oi + k] * A[oj + k]; if (i === j) { if (!(s > 0)) return false; A[oi + i] = Math.sqrt(s); } else A[oi + j] = s / A[oj + j]; } }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; } for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; } return true;
}
/** All head vertices as they stand in the photo, camera space. */
export function posed(H, r) {
  const X = shift(push(H, H.shape(r.p), r.wing), r.lips), j = H.joints(r.p), { G, P } = chain(j, r.R, r.t), n = H.n, w = H.a.skin, o = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const s = w[k * n + i] / 65535; if (!s) continue; const v = app(G[k], X[i * 3] - j[k * 3], X[i * 3 + 1] - j[k * 3 + 1], X[i * 3 + 2] - j[k * 3 + 2]); for (let c = 0; c < 3; c++) o[i * 3 + c] += s * (v[c] + P[k][c]); } return o;
}
/** The engine's own body as it is right now. */
export async function body(base) { const [m, b] = await Promise.all([get(base + 'human.json'), get(base + 'human.bin')]), meta = JSON.parse(new TextDecoder().decode(m)); return { meta, a: unpack(meta, b, /^(base|joints|headToGeo|headFade|rGeo|lmIdx|lmWgt|exprOff|exprIdx|exprDelta|region|skinIdx|skinWgt|idx_(skin|eyeIn|teeth|tongue).*)$/) }; }
/** Where face shapes fade out down the neck: 0 where head skin meets body skin, 1 from the jaw up. The body brings this along as headFade; older ones do not. */
function fadeOf({ meta, a }) {
  if (a.headFade) return a.headFade; const n = meta.nHead, o = new Float32Array(n).fill(1), P = a.base, on = new Uint8Array(P.length / 3), rim = []; for (const i of a.idx_skinHead) on[a.rGeo[i]] = 1; for (const i of a.idx_skinBody) { const v = a.rGeo[i]; if (on[v] === 1) { on[v] = 3; rim.push(v); } }
  for (let i = 0; i < n; i++) if (on[i]) { let d = 1; for (const r of rim) d = Math.min(d, (P[i * 3] - P[r * 3]) ** 2 + (P[i * 3 + 1] - P[r * 3 + 1]) ** 2 + (P[i * 3 + 2] - P[r * 3 + 2]) ** 2); const t = Math.max(0, Math.min(1, (Math.sqrt(d) - .001) / .075)); o[i] = t * t * (3 - 2 * t); } return o;
}
/** How the resting face is made from the fitted numbers. own, deep: a careful fit leans a little towards the average face; so much of that is given back (in depth too) without the error against the official fits growing.
 *  mouth, eye: [size up to which an expression counts as the person's own face, share kept beyond, most that is kept] in the solver's units: 0.3-0.8 = a face at rest, 1-2 = smiling with closed lips, 3-5 = laughing.
 *  smile, squint: sizes at which a smile or a squint is fully taken out of the eyes; open: how far such eyes then go from the person's own opening towards the average one.
 *  frown: how much of the brows' lowering in the photo is undone (the engine's brow_lowerer), low: how much more for brows that sit lower than usual while the person squints, most: limit of both.
 *  lift: how far up (m) a smile may hold the upper lip at rest; a third of what is beyond stays. */
export const REST = { own: 1.06, deep: 1.06, mouth: [.8, .5, 1.4], eye: [.4, .3, .65], smile: 1.8, squint: .8, open: .65, lift: 1e-3, frown: 1.25, low: .12, most: 1 };
/** Upper and lower lip where they meet, GNM vertices from the middle outwards. */
export const SEAM = [[12275, 12281], [10754, 10757], [4626, 4629], [10759, 10760], [4631, 4632], [10767, 10766], [4639, 4638], [10746, 10784], [4618, 4656]];
/** Size of the expression round the mouth in the solver's units: .3-.8 = a face at rest, 1-2 = smiling with closed lips, 3-5 = laughing. */
export const mouthOf = (H, p) => { let s = 0; for (let [k, e] = H.groups[2]; k < e; k++) s += p[k] ** 2; return Math.sqrt(s); };
/** A gentle smile is part of how somebody looks, and in the form of the lips alone it is lost: so much of one the person wears when nothing else is going on (acting.js). Not a laugh: that was for the camera. */
export const ease = (H, B, p) => Math.round(100 * Math.min(.22, Math.max(0, amount(H, B, p, 'lip_corner_puller') * 1.2 - .02))) / 100;
/** How much of one of the body's expressions, given without _l and _r, is in the fitted face: 1 = all of it. */
export function amount(H, B, p, name) {
  const E = B.a, back = B.back ||= new Map(Array.from(E.headToGeo, (g, i) => [g, i])), Y = H.shape(p), Z = H.shape(p, 0, H.nz), Q = ['_l', '_r'].map(s => { const k = B.meta.expressions.indexOf(name + s); let u = 0, v = 0; for (let i = E.exprOff[k]; i < E.exprOff[k + 1]; i++) { const g = back.get(E.exprIdx[i]); if (g == null) continue; for (let c = 0; c < 3; c++) { const d = E.exprDelta[i * 3 + c]; u += d * (Y[g * 3 + c] - Z[g * 3 + c]); v += d * d; } } return u / v; });
  return (Q[0] + Q[1]) / 2;
}
/** Fitted numbers -> head vertices at rest. A friendly closed mouth stays (it is what people recognise), open lips close, eyes narrowed by a smile, sun or a look down open again. */
export function resting(H, B, r) {
  const q = Float64Array.from(r.p), nz = H.nz, [eL, eR, mo, to] = H.groups, len = ([a, b]) => { let s = 0; for (let k = a; k < b; k++) s += r.p[k] ** 2; return Math.sqrt(s); }, keep = (g, [free, share, top]) => { const a = len(g), k = a > free ? Math.min(top, free + share * (a - free)) / a : 1; for (let i = g[0]; i < g[1]; i++) q[i] *= k; return a; };
  for (let k = 0; k < nz; k++) q[k] *= REST.own; const am = keep(mo, REST.mouth), ae = [keep(eL, REST.eye), keep(eR, REST.eye)]; for (let k = to[0]; k < to[1]; k++) q[k] = 0;
  // heights and openings read off the 68-point set, as sums over vertices, and how each direction changes them
  const { lmIdx, lmWgt, headToGeo } = B.a, back = B.back ||= new Map(Array.from(headToGeo, (g, i) => [g, i])), sum = L => L.flatMap(([k, s]) => [0, 1, 2].map(c => [back.get(lmIdx[k * 3 + c]), s * lmWgt[k * 3 + c]])), at = (X, P) => P.reduce((s, [v, w]) => s + w * X[v * 3 + 1], 0), row = ([a, b], P) => Float64Array.from({ length: b - a }, (_, i) => { const { on, d, s } = H.dirs[a + i]; return P.reduce((t, [v, w]) => { const j = on ? on.indexOf(v) : v; return j < 0 ? t : t + w * s * d[j * 3 + 1]; }, 0); });
  const own = q.slice(); own.fill(0, nz); const X0 = H.shape(own); let X = H.shape(q);
  { // lips: closed along the whole seam (SEAM), and the upper one not so far up that a smile on top of this would show the gums
    const M = sum([[61, 1 / 3], [62, 1 / 3], [63, 1 / 3]]), m = at(X0, M), up = at(X, M) - m, dq = new Float64Array(mo[1] - mo[0]), C = [...SEAM.map(([u, l]) => [[[u, 1], [l, -1]], -.0015, -.0002]), [M, -1, m + Math.min(up, REST.lift + .35 * (up - REST.lift))]].map(([P, lo, hi]) => { const c = row(mo, P); return { c, cc: c.reduce((s, v) => s + v * v, 0), v: at(X, P), lo, hi }; });
    for (let i = 0; i < 60; i++) for (const { c, cc, v, lo, hi } of C) { const y = c.reduce((s, x, k) => s + x * dq[k], v), d = Math.min(hi, Math.max(lo, y)) - y; if (d) c.forEach((x, k) => dq[k] += x * d / cc); } dq.forEach((v, k) => q[mo[0] + k] += v); }
  const E = B.a, k = ['brow_lowerer_l', 'brow_lowerer_r'].map(e => B.meta.expressions.indexOf(e)), squint = Math.max(0, amount(H, B, r.p, 'brow_lowerer'));   // how far the brows were pulled down
  [[eL, [[43, 1], [44, 1], [46, -1], [47, -1]]], [eR, [[37, 1], [38, 1], [40, -1], [41, -1]]]].forEach(([g, L], e) => { // lids: the person's own opening, less what a smile, a squint, low sun or a look down took from it
    const P = sum(L), T = at(H.a.tpl, P), o = at(X, P), o0 = Math.max(o, at(X0, P)), c = row(g, P), cc = c.reduce((s, v) => s + v * v, 0), look = Math.max(0, log(r.R[2 + e])[0]) / .3, s = Math.min(1, Math.max(am / REST.smile, (ae[e] - REST.eye[0]) / REST.squint, look, squint / .12)), want = Math.max(.62 * T, o + s * (o0 + REST.open * Math.max(0, T * 1.04 - o0) - o)); c.forEach((v, k) => q[g[0] + k] += v * (want - o) / cc); });
  X = H.shape(q); const T = H.a.tpl; { // brows: drawn down by sun or a frown they make anybody look angry at rest
    const P = sum([[20, .5], [23, .5], [36, -.25], [39, -.25], [42, -.25], [45, -.25]]), drop = Math.max(0, at(T, P) - at(X, P)) * 1e3, w = Math.min(REST.most, REST.frown * squint * Math.min(1, REST.eye[1] + .4) + REST.low * drop * Math.min(1, squint / .12)); k.forEach(k => { for (let i = E.exprOff[k]; i < E.exprOff[k + 1]; i++) { const g = back.get(E.exprIdx[i]); if (g != null) for (let c = 0; c < 3; c++) X[g * 3 + c] -= w * E.exprDelta[i * 3 + c]; } }); if (REST.say) REST.say(`brows ${squint.toFixed(2)} drop ${drop.toFixed(1)} raised ${w.toFixed(2)}`); }
  for (let i = 2; i < X.length; i += 3) X[i] = T[i] + (X[i] - T[i]) * REST.deep; return shift(push(H, X, r.wing), r.lips);
}
/** Head vertices at rest -> the person on the engine's body, ready for human.setPerson. Same steps as tools/people/bake_person.py. */
export function neutral(H, B, X) {
  const { a, meta } = B, T0 = H.a.tpl, g = a.headToGeo, fade = B.fade ||= fadeOf(B), tpl = a.base, out = Float32Array.from(tpl), set = k => Uint16Array.from(new Set(Array.from(a['idx_' + k], i => a.rGeo[i]))), eyes = [set('eyeInL'), set('eyeInR')], mean = (P, V) => { const m = [0, 0, 0]; for (const v of V) for (let c = 0; c < 3; c++) m[c] += P[v * 3 + c] / V.length; return m; };
  for (let i = 0; i < H.n; i++) for (let c = 0; c < 3; c++) out[g[i] * 3 + c] += (X[i * 3 + c] - T0[i * 3 + c]) * fade[g[i]];
  const m0 = eyes.map(V => mean(tpl, V)), m1 = eyes.map(V => mean(out, V)), sh = [0, 1, 2].map(c => (m1[0][c] - m0[0][c] + m1[1][c] - m0[1][c]) / 2); for (let v = 0; v < meta.nHead; v++) for (let c = 0; c < 3; c++) out[v * 3 + c] -= sh[c] * fade[v]; // eyes stay at the height the cameras and clothes expect
  const teeth = set('teeth'), lip = P => { let s = 0; for (let k = 61; k < 64; k++) for (let c = 0; c < 3; c++) s += P[a.lmIdx[k * 3 + c] * 3 + 2] * a.lmWgt[k * 3 + c]; return s / 3; }, gap = P => lip(P) - Array.from(teeth, v => P[v * 3 + 2]).sort((x, y) => y - x).slice(0, 40).reduce((x, y) => x + y, 0) / 40, back = Math.max(0, Math.min(.004, gap(tpl) * .9 - gap(out))); for (const v of new Set([...teeth, ...set('tongue')])) out[v * 3 + 2] -= back; // teeth behind the lips by as much as in the template
  const joints = Float32Array.from(a.joints), E = eyes.map((V, e) => { const c0 = meta.eyes[e], a0 = mean(tpl, V), a1 = mean(out, V); let x = 0, y = 0; for (const v of V) for (let c = 0; c < 3; c++) { const d = tpl[v * 3 + c] - a0[c]; x += (out[v * 3 + c] - a1[c]) * d; y += d * d; } const s = x / y, c1 = a1.map((v, c) => v - s * (a0[c] - c0[c])); joints.set(c1, meta.joints.indexOf(e ? 'right_eye' : 'left_eye') * 3); return [...c1, c0[3] * s]; });
  return { base: out, joints, eyes: E };
}
/** Turns the line of sight to the head into the z axis, so that yaw and pitch are what the picture shows even at its edge. */
/** From the few numbers of a fit { identity, expression, rotations, translation, wing, lips } once more all of its vertices: posed as in the photo, and base, the head at rest as fit() gave it; turn: how the head is turned. */
export function rebuild(H, B, f) { const p = new Float64Array(H.dirs.length); H.idKeep.forEach((k, i) => p[i] = f.identity[k]); let o = H.nz; for (const [k0, n] of H.exKeep) for (let i = 0; i < n; i++) p[o++] = f.expression[k0 + i]; const S = { p, R: [0, 3, 6, 9].map(i => exp(f.rotations.slice(i, i + 3))), t: Array.from(f.translation), wing: f.wing, lips: f.lips }; return { posed: posed(H, S), base: neutral(H, B, resting(H, B, S)).base, turn: chain(H.joints(p), S.R, S.t).G[1] }; }
const facing = S => { let x = 0, y = 0; const L = S.u.length / 2; for (let i = 0; i < L; i++) { x += (S.u[i * 2] - S.c[0]) / S.f / L; y += (S.u[i * 2 + 1] - S.c[1]) / S.f / L; } const l = Math.hypot(x, y); if (l < 1e-6) return exp([0, 0, 0]); const a = Math.atan(l); return exp([y / l * a, -x / l * a, 0]); };
/** Largest part of the face, in widths or heights of it, that lies beyond an edge of the picture. */
const beyond = ([x, y, w, h], { width: W, height: H }) => Math.max(-x / w, (x + w - W) / w, -y / h, (y + h - H) / h);
/** Everything after the points: refuse, solve, build. K = { nets, head(), body() } */
export async function fit(K, photo, face, tell = () => {}, gone = () => false) {
  const pause = async () => { await new Promise(r => setTimeout(r)); if (gone()) throw photoError('cancelled'); }, I = await K.nets.info(); let r = face?.points; if (!r) { const [x, y, w, h] = face.box, s = Math.max(w, h) * 1.9; r = await settle(K.nets, photo, [x + w / 2 - s / 2, y + h / 2 - s / 2, s], 3); } else if (photo.of /* found in the smaller copy */ || iou(around(r.p), r.box) < .85) r = await settle(K.nets, photo, around(r.p), 2); await pause(); tell(.1);
  // two more looks, mirrored and from a little further away: they average out part of the network's noise, and where they disagree the points count less
  const [x, y, w] = r.box, M = [r, await K.nets.look(photo, r.box, I.mirror)]; await pause(); M.push(await K.nets.look(photo, [x - w * .075, y - w * .075, w * 1.15])); const q = r.p.map((_, i) => (M[0].p[i] + M[1].p[i] + M[2].p[i]) / 3), sd = r.s.map((_, i) => Math.sqrt(M.reduce((s, m) => s + m.s[i] ** 2 + ((m.p[i * 2] - q[i * 2]) ** 2 + (m.p[i * 2 + 1] - q[i * 2 + 1]) ** 2) / 3, 0) / 3)), J = judge(I, { p: q, s: sd, box: r.box }, photo), size = Math.sqrt(J.box[2] * J.box[3]); await pause(); tell(.3);
  if (size < LIMITS.size) throw photoError('too-small'); if (Math.abs(J.yaw) > LIMITS.yaw || Math.abs(J.pitch) > LIMITS.pitch) throw photoError('too-turned'); if (J.blind > LIMITS.blind) throw photoError(beyond(J.box, photo) > .15 ? 'cut-off' : 'covered');
  const [H, B] = await Promise.all([K.head(), K.body()]); await pause(); tell(.45); const start = Float64Array.of(...J.R[0], ...J.R[1], ...J.R[2]), [W, h_, ox, oy] = photo.of || [photo.width, photo.height, 0, 0] /* a lens looks through the middle of the whole picture */, sides = face.sides || [], far_ = sides.length ? .18 : .4, here = { p: photo.of ? q.map((v, i) => v + (i & 1 ? oy : ox)) : q, s: sd, size: [W, h_], start, focal: photo.focal }, go = (v, o, f) => solve(H, v.p, v.s, v.size, { start: v.start || Float64Array.of(...pose(H.X0, v.p, I.face).R.flat()), ...(v.focal && { f: v.focal, fs: .05 }), ...o }, f, pause);
  let S = await go(here, { learn: sides.length > 0 }, f => tell(.45 + far_ * f)), beside = []; if (sides.length) { const J = await joint(H, S, here, sides, go, f => tell(.63 + .22 * f)); S = J.S; beside = J.sides; }
  const identity = new Float32Array(253), expression = new Float32Array(383); H.idKeep.forEach((k, i) => identity[k] = S.p[i]); let o = H.nz; for (const [k0, n] of H.exKeep) for (let i = 0; i < n; i++) expression[k0 + i] = S.p[o++];
  const e = Array.from(S.err).filter((_, i) => H.a.lmMask[i]).sort((x, y) => x - y), an = angles(mul(facing(S), mul(S.R[0], S.R[1]))); tell(.9); await pause(); const K_ = [S.f, S.f, S.c[0] - ox, S.c[1] - oy]; S.wing = wings(H, B, photo, posed(H, S), K_); await pause(); S.lips = lips(H, B, photo, posed(H, S), K_, chain(H.joints(S.p), S.R, S.t).G[1], SEAM); const N = neutral(H, B, resting(H, B, S)); return { identity, expression, rotations: Float32Array.from(S.R.flatMap(log)), translation: Float32Array.from(S.t), wing: S.wing, lips: S.lips, posed: posed(H, S), K: K_, size: [photo.width, photo.height], lm2d: Float32Array.from(q), errorPx: e[e.length >> 1], faceSize: size, mouth: mouthOf(H, S.p), smile: ease(H, B, S.p), far: S.far, sigma: J.sigma, yaw: an.yaw, pitch: an.pitch, ...(beside.length && { sides: beside.map(v => v.bad ? { side: v.side, bad: true } : { side: v.side, posed: posed(H, { ...v.fit, wing: S.wing, lips: S.lips }), K: [v.fit.f, v.fit.f, ...v.fit.c] }) }), ...N };
}
