// Hands of arms held out in front of the body, as in a squat: open, straight in the wrist, the palms down. The movements were solved without fingers and leave the forearm as it hangs, thumb up, which looks as if the hands held something.
// The turn is the forearm's own (the hand joint takes the skin of the whole forearm along), and it comes and goes with the arm: nothing of it is there while the arm hangs or the hand points up.
import { qmul, qinv, qrot, qvec, vecq, qaxis } from '../core/legs.js';
import { soft } from './turn.js';
const { hypot, acos, atan2, min, max, abs } = Math, SIDES = ['left', 'right'], MOVES = { squat: 1, jump: 1 }, RATE = 3, FLAT = .85, LOOSE = .4, TURN = .92;   // which movements; how fast it comes, 1/s; how straight the fingers are when the arm is level, and when it is not; how much of the way the palms go down
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = hypot(...a) || 1; return a.map(x => x / l); };
/** The shortest turn from direction a to direction b, both of length 1. */
const swing = (a, b) => { const c = cross(a, b), l = hypot(...c); return l < 1e-7 ? [0, 0, 0, 1] : qaxis(c.map(x => x / l), atan2(l, dot(a, b))); };
export class OpenHands {
  constructor(human) { this.h = human; this.w = 0; this.seen = -1; const I = human.jointIndex; this.chain = SIDES.map(s => ['hips', 'spine_1', 'spine_2', 'spine_3', s + '_shoulder', s + '_arm', s + '_elbow', s + '_hand'].map(n => I[n])); }
  /** What the person's own arms say: where the forearm, the fingers and the palm look at rest. */
  _bind() {
    const { h } = this; if (this.seen === h.shapeVersion) return; this.seen = h.shapeVersion; const J = h.joints, I = h.jointIndex, at = n => [0, 1, 2].map(i => J[I[n] * 3 + i]);
    this.arms = SIDES.map((s, k) => { const w = at(s + '_hand'), a = at(s + '_hand_index_1'), b = at(s + '_hand_pinky_1'), long = norm(sub(at(s + '_hand_middle_1'), w)); let n = cross(sub(a, w), sub(b, w)); if (n[0] * (k ? -1 : 1) > 0) n = n.map(x => -x); /* at rest the palms look at the thighs */ const d = dot(n, long); return { fore: norm(sub(w, at(s + '_elbow'))), long, n: norm(n.map((x, i) => x - d * long[i])) }; });
  }
  /** One picture. id: the movement that is on, or nothing. Gives whether there is anything to do. */
  update(id, dt) { const to = MOVES[(id || '').split('_')[0]] || 0; this.w += max(-RATE * dt, min(RATE * dt, to - this.w)); return this.w > 0; }
  reset() { this.w = 0; }
  /** After everything else has been put on the pose. */
  apply(h) {
    if (!this.w) return; this._bind(); const p = h.pose, w = soft(this.w);
    this.chain.forEach((C, k) => {
      const A = this.arms[k], d = C[7] * 3; let q = [0, 0, 0, 1]; for (let i = 0; i < 7; i++) { const j = C[i] * 3; q = qmul(q, qvec([p[j], p[j + 1], p[j + 2]])); }
      const f = qrot(q, A.fore), level = soft((hypot(f[0], f[2]) - .72) / .22), open = w * (LOOSE + (FLAT - LOOSE) * level); h.fingers[k] = h.fingers[k] * (1 - open) - open; if (!level) return;
      const own = qmul(q, qvec([p[d], p[d + 1], p[d + 2]])), s = qmul(swing(qrot(own, A.long), f), own), n = qrot(s, A.n), o = norm([f[0] * f[1], f[1] * f[1] - 1, f[2] * f[1]]) /* down, square to the forearm */, t = atan2(dot(cross(n, o), f), dot(n, o)), to = qmul(qaxis(f, t * TURN), s), g = qmul(qinv(own), to), a = 2 * acos(min(1, abs(g[3]))), l = hypot(g[0], g[1], g[2]) || 1, e = qaxis([g[0], g[1], g[2]].map(x => x / l * (g[3] < 0 ? -1 : 1)), a * w * level), v = vecq(qmul(qinv(q), qmul(own, e)));
      for (let i = 0; i < 3; i++) p[d + i] = v[i];
    });
  }
}
