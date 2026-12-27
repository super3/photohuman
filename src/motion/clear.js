// Keeps hands and forearms out of hips, waist and thighs. The movements were solved on one body; whoever is broader or has longer arms would swing the hands through it. For each movement and person it is worked out once how much further
// out each upper arm has to be held at every moment (5 ms or so), and the player adds that turn to its pose. Seen from the side the body is a map: for each height and depth how far out it reaches. A hand over that map has to be farther out than it says.
import { quat, mul, about, rot, axis } from './turn.js';
const { min, max, floor, sin, cos } = Math, CELL = .024, NY = 90, NZ = 56, KEEP = .006, MOST = .45, PACE = 1, SIDES = ['left', 'right'];
export class Clear {
  constructor(human) { this.h = human; this.seen = -1; this.map = new Float32Array(NY * NZ); this.Q = new Float64Array(12); this.v = new Float64Array(3); }
  /** Which points count: skin and clothes of trunk and legs, and some of each hand and forearm. */
  _bind(p) {
    const { h } = this; if (this.seen === h.shapeVersion) return; this.seen = h.shapeVersion; const n = p.names.length, own = p.names.map(s => h.jointIndex[s]), has = new Int16Array(h.nJ).fill(-1); own.forEach((j, i) => { has[j] = i; }); for (let j = 0; j < h.nJ; j++) for (let k = j; has[j] < 0 && k >= 0; k = h.parents[k]) has[j] = has[k];
    this.own = own; this.dad = own.map(j => h.parents[j] < 0 ? -1 : has[h.parents[j]]); this.at = own.map(j => [h.joints[j * 3], h.joints[j * 3 + 1], h.joints[j * 3 + 2]]); this.T = new Float64Array(n * 4); this.P = new Float64Array(n * 3); const I = this.I = i => has[i < h.nJ ? i : h.helpers[i - h.nJ].of], W = h.skinW, L = this.body = [[], []], A = [[], []];
    for (let i = h.nHead; i < h.nGeo; i++) { let m = i * 4; for (let k = m + 1; k < i * 4 + 4; k++) if (W[k] > W[m]) m = k; const s = p.names[I(h.skinI[m])]; if (/^(hips|spine)/.test(s)) { L[0].push(i); L[1].push(i); } else if (/_(leg|knee)$/.test(s)) L[s[0] === 'l' ? 0 : 1].push(i); else if (/_(elbow|hand)$/.test(s)) A[s[0] === 'l' ? 0 : 1].push(i); }
    this.arm = A.map(a => { const every = max(1, floor(a.length / 220)); return a.filter((_, i) => i % every === 0); });
  }
  /** Where the joints carry point i. The root stays where it is: only what lies beside what counts. */
  _put(i, o) { const { h, I, T, P, at, v } = this, r = h.rest; o[0] = o[1] = o[2] = 0; let s = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const w = h.skinW[k]; if (!w) continue; const j = I(h.skinI[k]), a = at[j]; rot(T, j * 4, r[i * 3] - a[0], r[i * 3 + 1] - a[1], r[i * 3 + 2] - a[2], v); s += w; for (let c = 0; c < 3; c++) o[c] += w * (v[c] + P[j * 3 + c]); } for (let c = 0; c < 3; c++) o[c] /= s; return o; }
  /** Radians each upper arm has to go further out in this pose: into o at i (left) and i + 1. */
  need(p, pose, o, i, keep = KEEP) {
    const { T, P, Q, v, map, dad, at } = this, q = this.q ||= [0, 0, 0]; for (let j = 0; j < dad.length; j++) { const d = dad[j]; quat(pose, j * 3, Q); if (d < 0) { for (let k = 0; k < 4; k++) T[j * 4 + k] = Q[k]; for (let k = 0; k < 3; k++) P[j * 3 + k] = at[j][k]; continue; } mul(T, d * 4, Q, 0, T, j * 4); rot(T, d * 4, at[j][0] - at[d][0], at[j][1] - at[d][1], at[j][2] - at[d][2], v); for (let k = 0; k < 3; k++) P[j * 3 + k] = P[d * 3 + k] + v[k]; }
    for (let s = 0; s < 2; s++) {
      const way = s ? -1 : 1, S = p.names.indexOf(SIDES[s] + '_arm') * 3, Y = P[1] - 1, Z = P[2] - NZ * CELL / 2; map.fill(-9); for (const i of this.body[s]) { this._put(i, q); const a = floor((q[1] - Y) / CELL), b = floor((q[2] - Z) / CELL); if (a >= 0 && b >= 0 && a < NY && b < NZ) { const c = a * NZ + b, x = q[0] * way; if (x > map[c]) map[c] = x; } }
      const H = this._H ||= new Float64Array(4096), A = this.arm[s]; let n = 0, w = 0; for (const i of A) { this._put(i, q); H[n++] = q[0] * way - P[S] * way; H[n++] = q[1] - P[S + 1]; H[n++] = q[2]; }
      for (let turn = 0; turn < 4; turn++) { let more = 0; const c = cos(w), k = sin(w); for (let j = 0; j < n; j += 3) { const x = H[j] * c - H[j + 1] * k + P[S] * way, y = H[j] * k + H[j + 1] * c + P[S + 1], far = this._reach((y - Y) / CELL - .5, (H[j + 2] - Z) / CELL - .5); if (far < -8) continue; const m = (far + keep - x) / max(.15, P[S + 1] - y); if (m > more) more = m; } if (more < .002) break; w = min(MOST, w + more); }
      o[i + s] = w;
    }
  }
  /** How far out the body reaches there, between the middles of four cells; -9: there is none. */
  _reach(y, z) { const a = floor(y), b = floor(z), f = y - a, g = z - b; if (a < 0 || b < 0 || a > NY - 2 || b > NZ - 2) return -9; let s = 0, n = 0; for (let k = 0; k < 4; k++) { const x = this.map[(a + (k >> 1)) * NZ + b + (k & 1)], w = (k >> 1 ? f : 1 - f) * (k & 1 ? g : 1 - g); if (x > -8) { s += w * x; n += w; } } return n > .6 ? s / n : -9; }
  /** For a movement: one value for each arm at every one of n moments. Never less than its neighbours need, softly, and nothing for what a standing body has anyway. */
  _fit(p, c) {
    this._bind(p); c.wide = this.seen; const n = max(16, Math.ceil(c.seconds * (c.loop ? 20 : 10))), N = c.loop ? n : n + 1, O = new Float32Array(N * 2), kg = c.meta.load || 0, keep = KEEP + (kg ? .008 + .0035 * kg : 0); /* the heads of a dumbbell are thicker than a hand */ if (c.meta.hands) return O; /* hands on the floor stay there */ const pose = this._pose ||= new Float32Array(p.nP), R = this._R ||= new Float32Array(3), Z = this._Z ||= new Float32Array(2), buf = c.buf; c.buf = new Float32Array(c.k); // whoever asks may still be reading the clip's own
    pose.fill(0); this.need(p, pose, Z, 0); for (let i = 0; i < N; i++) { p._pick(c, i / n, pose, R, null, true); this.need(p, pose, O, i * 2, keep); } c.buf = buf; const at = (A, i, s) => A[(c.loop ? (i + N) % N : min(N - 1, max(0, i))) * 2 + s]; let M = O.map((x, i) => max(0, x - Z[i & 1]));
    const h = PACE * c.seconds / n; M = M.map((x, i) => max(at(M, (i >> 1) - 1, i & 1), x, at(M, (i >> 1) + 1, i & 1))); for (let k = 0; k < 2; k++) { for (let j = 0; j < 2 * N; j++) for (let s = 0; s < 2; s++) M[(j % N) * 2 + s] = max(at(M, j % N, s), at(M, j % N - 1, s) - h); for (let j = 2 * N - 1; j >= 0; j--) for (let s = 0; s < 2; s++) M[(j % N) * 2 + s] = max(at(M, j % N, s), at(M, j % N + 1, s) - h); } // out in time and in again without haste
    for (let k = 0; k < 3; k++) M = M.map((x, i) => (at(M, (i >> 1) - 1, i & 1) + 2 * x + at(M, (i >> 1) + 1, i & 1)) / 4); if (!c.loop) for (let i = 0; i < 3; i++) for (let s = 0; s < 2; s++) { M[i * 2 + s] *= i / 3; M[(N - 1 - i) * 2 + s] *= i / 3; } return M;
  }
  /** Once a picture: a changed body is measured again when it has been left alone for a moment, one movement at a time, and the arms go over to the new values softly. */
  tick(p, dt) { const v = this.h.shapeVersion; this.calm = v === this.last ? this.calm + dt : 0; this.last = v; let done = this.calm < .15; for (const n in p.clips) { const c = p.clips[n]; if (!c.out) continue; c.mix = min(1, c.mix + dt * 3); if (!done && c.wide !== v) { done = true; c.was = c.out; c.out = this._fit(p, c); c.mix = 0; } } }
  /** Somebody else is there now. */
  forget(p) { for (const n in p.clips) p.clips[n].out = null; }
  /** The values of a movement, worked out if there are none yet. */
  of(p, c) { if (!c.out) { c.out = c.was = this._fit(p, c); c.mix = 1; } return c.out; }
  /** Turns the arms of a pose out as far as movement c needs it at u (0 to 1), times w. */
  add(p, c, u, w, pose) {
    if (w <= 0) return; const M = this.of(p, c), L = c.was, m = c.mix, { Q } = this, N = M.length / 2, n = c.loop ? N : N - 1, x = (c.loop ? u - floor(u) : min(1, max(0, u))) * n, i = min(floor(x), N - 1), f = x - i, get = (j, s) => { const i = (c.loop ? (j + N) % N : min(N - 1, max(0, j))) * 2 + s; return m < 1 ? L[i] + (M[i] - L[i]) * m : M[i]; };
    for (let s = 0; s < 2; s++) { const f2 = f * f, f3 = f2 * f, a = w * max(0, (get(i - 1, s) * (-f3 + 2 * f2 - f) + get(i, s) * (3 * f3 - 5 * f2 + 2) + get(i + 1, s) * (-3 * f3 + 4 * f2 + f) + get(i + 2, s) * (f3 - f2)) / 2); if (a < 1e-5) continue; const o = p.arms[s].arm; about(0, 0, 1, s ? -a : a, Q, 0); quat(pose, o, Q, 4); mul(Q, 0, Q, 4, Q, 8); axis(Q, 8, pose, o); }
  }
}
