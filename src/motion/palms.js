// Hands on the floor: while the movement says so a palm stays where it came down, flat, and the arm follows from there: first the collar bone gives, then the elbow bends as far as it has to, then the whole arm turns.
import { qmul, qinv, qrot, qvec, vecq, qaxis } from '../core/legs.js';
import { soft } from './turn.js';
const { hypot, acos, atan2, min, max, sqrt } = Math, SIDES = ['left', 'right'], IN = .12, OUT = .25, REACH = .995; // seconds until a hand lies flat, and until it is free again; how straight an arm may get
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = hypot(...a) || 1; return a.map(x => x / l); };
/** Part k of the shortest turn from direction a to direction b. */
const swing = (a, b, k = 1) => { a = norm(a); b = norm(b); const c = cross(a, b), l = hypot(...c), w = atan2(l, dot(a, b)) * k; return l < 1e-7 ? [0, 0, 0, 1] : qaxis(c.map(x => x / l), w); };
const mix = (a, b, k) => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((x, i) => x + (b[i] * s - x) * k), l = hypot(...q); return q.map(x => x / l); };
export class Palms {
  constructor(human) { this.h = human; this.seen = -1; this.w = [0, 0]; this.at = [null, null]; this.on = false; const I = human.jointIndex; this.trunk = ['hips', 'spine_1', 'spine_2', 'spine_3'].map(n => I[n]); this.ids = SIDES.map(s => ['shoulder', 'arm', 'elbow', 'hand'].map(p => I[`${s}_${p}`])); }
  /** What the person's own arms say: joints, the way the elbow bends, where the palm looks, the points that can touch the floor. */
  _bind() {
    const { h } = this; if (this.seen === h.shapeVersion && this.socket === h.socket) return; this.seen = h.shapeVersion; this.socket = h.socket; const J = h.joints, I = h.jointIndex, r = h.rest, at = j => [J[j * 3], J[j * 3 + 1], J[j * 3 + 2]], parts = SIDES.map(s => new Set(h.names.flatMap((n, j) => n.startsWith(s + '_hand') ? [j] : []))), P = [[], []];
    for (let i = h.nHead; i < h.nBody; i++) { let b = 0; for (let k = 1; k < 4; k++) if (h.skinW[i * 4 + k] > h.skinW[i * 4 + b]) b = k; const j = h.main[h.skinI[i * 4 + b]], k = parts[0].has(j) ? 0 : parts[1].has(j) ? 1 : -1; if (k >= 0) P[k].push(i); }
    this.arms = this.ids.map((id, k) => { const [c, b, e, w] = id.map(at), a = b.map((x, i) => x + h.arms[k].off[i] * h.socket) /* what the arm turns about */, s = SIDES[k], u = sub(e, a), v = sub(w, e), f = [at(I[s + '_hand_index_1']), at(I[s + '_hand_pinky_1'])]; let n = norm(cross(sub(f[0], w), sub(f[1], w))); if (n[0] * (k ? -1 : 1) > 0) n = n.map(x => -x); // at rest the palms look at the thighs
      const mid = f[0].map((x, i) => (x + f[1][i]) / 2 * .55 + w[i] * .45), L = P[k].map(i => sub([r[i * 3], r[i * 3 + 1], r[i * 3 + 2]], mid)); L.sort((x, y) => dot(y, n) - dot(x, n)); return { c, a, e, w, u, v, n, mid, bend: norm(cross(u, v)), skin: L.filter((x, i) => i < 90) }; });
  }
  /** One picture: which hands stand (player.hands). Gives whether there is anything to do. */
  update(on, dt) { for (let k = 0; k < 2; k++) { if (on[k] && !this.stands?.[k]) this.at[k] = null; this.w[k] = on[k] ? min(1, this.w[k] + dt / IN) : max(0, this.w[k] - dt / OUT); if (!this.w[k]) this.at[k] = null; } this.stands = [on[0], on[1]]; return this.on = this.w[0] + this.w[1] > 0; }
  /** After everything else has been put on the pose: brings the palms to where they stand. x, z: how far she has come, metres. */
  apply(h, x, z) {
    if (!this.on) return; this._bind(); const p = h.pose, J = h.joints, turn = j => qvec([p[j * 3], p[j * 3 + 1], p[j * 3 + 2]]), put = (j, q) => { const v = vecq(q); p[j * 3] = v[0]; p[j * 3 + 1] = v[1]; p[j * 3 + 2] = v[2]; }; let Q = [0, 0, 0, 1], O = null, last = null; for (const j of this.trunk) { const q = J.subarray(j * 3, j * 3 + 3); O = last ? add(O, qrot(Q, sub(q, last))) : add(q, h.root); Q = qmul(Q, turn(j)); last = [q[0], q[1], q[2]]; }
    for (let k = 0; k < 2; k++) {
      const w = soft(this.w[k]); if (!w) continue; const A = this.arms[k], [c, a, e, d] = this.ids[k], C = add(O, qrot(Q, sub(A.c, last))); let qc = qmul(Q, turn(c)), S = add(C, qrot(qc, sub(A.a, A.c))), qa = qmul(qc, turn(a)), E = add(S, qrot(qa, A.u)), qe = qmul(qa, turn(e)), H = add(E, qrot(qe, A.v)), qh = qmul(qe, turn(d)); // the arm as the movement has it
      const palm = add(H, qrot(qh, sub(A.mid, A.w))), flat = qmul(swing(qrot(qh, A.n), [0, -1, 0]), qh); if (!this.at[k]) this.at[k] = { x: palm[0] + x, z: palm[2] + z, q: flat }; const G = this.at[k]; let low = 0; for (const s of A.skin) low = min(low, qrot(G.q, s)[1]);
      const q = mix(qh, G.q, w), to = [palm[0] + (G.x - x - palm[0]) * w, palm[1] + (-low - palm[1]) * w, palm[2] + (G.z - z - palm[2]) * w], W = add(to, qrot(q, sub(A.w, A.mid))), lu = hypot(...A.u), lv = hypot(...A.v), most = (lu + lv) * REACH; h.fingers[k] = h.fingers[k] * (1 - w) - w;
      // the collar bone gives what is missing, up to a fifth of a radian
      let t = sub(W, S), l = hypot(...t); if (l > most) { const b = sub(S, C), g = swing(b, add(b, t.map(x => x * (l - most) / l * 1.6))), m = 2 * acos(min(1, Math.abs(g[3]))), s = m > .2 ? mix([0, 0, 0, 1], g, .2 / m) : g; qc = qmul(s, qc); put(c, qmul(qinv(Q), qc)); S = add(C, qrot(qc, sub(A.a, A.c))); qa = qmul(qc, turn(a)); t = sub(W, S); l = hypot(...t); }
      l = min(l, most); const b0 = acos(max(-1, min(1, dot(A.u, A.v) / lu / lv))), b1 = acos(max(-1, min(1, (l * l - lu * lu - lv * lv) / 2 / lu / lv))), qE = qaxis(A.bend, b1 - b0); put(e, qE); const v = qrot(qa, add(A.u, qrot(qE, A.v))); qa = qmul(swing(v, t), qa); put(a, qmul(qinv(qc), qa)); put(d, qmul(qinv(qmul(qa, qE)), q));
    }
  }
}
