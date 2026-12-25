// What trunk and arms do beyond breathing: the larger moves on request (motions.js) and, while somebody just stands there, a shift of weight now and then.
// Every channel is a target that a spring follows; arms have the softer ones, so they trail behind the trunk and swing out.
import { smooth, ident } from '../core/math.js';
import { spring, gauss, rand } from './idle.js';
/** Channels: [spring rate, damping]. turn: the whole body about its own axis (no spring, the curve is eased already); twist, bow, side: trunk to their left, forwards, to their left side;
 *  out, fwd, roll, bend: arm away from the body, forwards, about its own length (hand outwards), elbow; lift: collarbone. Those of the arms are pairs, left and right. rise, shift: metres. All angles in radians. */
const CHANNELS = { twist: [8, .85], bow: [7, .9], side: [6, .9], rise: [9, .9], shift: [6, .9], outL: [6.2, .72], outR: [6.2, .72], fwdL: [5.6, .66], fwdR: [5.6, .66], rollL: [7, .85], rollR: [7, .85], bendL: [6, .75], bendR: [6, .75], liftL: [7, .9], liftR: [7, .9] };
export const NAMES = Object.keys(CHANNELS), OTHER = n => n.endsWith('L') ? n.slice(0, -1) + 'R' : n.endsWith('R') ? n.slice(0, -1) + 'L' : n, SIDED = new Set(['turn', 'twist', 'side', 'shift']);
/** One rotation after another as a single axis-angle: first b, then a. */
export function both(a, b) {
  const q = v => { const l = Math.hypot(...v), s = l < 1e-9 ? .5 : Math.sin(l / 2) / l; return [v[0] * s, v[1] * s, v[2] * s, Math.cos(l / 2)]; }, A = q(a), B = q(b); let w = A[3] * B[3] - A[0] * B[0] - A[1] * B[1] - A[2] * B[2];
  const v = [A[3] * B[0] + A[0] * B[3] + A[1] * B[2] - A[2] * B[1], A[3] * B[1] - A[0] * B[2] + A[1] * B[3] + A[2] * B[0], A[3] * B[2] + A[0] * B[1] - A[1] * B[0] + A[2] * B[3]]; if (w < 0) { w = -w; v.forEach((x, i) => v[i] = -x); }
  const s = Math.hypot(...v), k = s < 1e-9 ? 2 : 2 * Math.atan2(s, w) / s; return v.map(x => x * k);
}
export class Body {
  constructor() { this.s = Object.fromEntries(NAMES.map(n => [n, { x: 0, v: 0 }])); this.turn = 0; this.busy = 0; this.next = rand(2, 5); this.pose = {}; this.frame = ident(); this.yaw = 0; this.last = 0; }
  /** Leaves every move at once. */
  still() { for (const n of NAMES) this.s[n].x = this.s[n].v = 0; this.turn = this.busy = 0; }
  /** moves: [{m, t, k, s}] as kept by acting.js; calm: 0..1, how much idle life; stiff: clothes that cannot move are worn, which would tear at the shoulder in a wide movement. */
  update(dt, moves, calm, stiff) {
    const goal = {}; let turn = 0, busy = 0; for (const m of moves) if (m.m.body) { const b = m.m.body(m.t), e = smooth(0, 1, m.k), k = e * (stiff ? m.m.stiff || 1 : 1), S = m.s; busy = Math.max(busy, e * smooth(0, .3, m.t) * (1 - smooth(m.m.d - .8, m.m.d, m.t))); if (b.turn) turn += b.turn * S; for (const n of NAMES) { const v = b[n]; if (v) { const o = S < 0 ? OTHER(n) : n; goal[o] = (goal[o] || 0) + v * k * (S < 0 && SIDED.has(n) ? -1 : 1); } } }
    this.busy = busy; if ((this.next -= dt) < 0) { // weight goes to the other leg, the arms settle anew
      const s = this.side = -(this.side || (rand() < .5 ? 1 : -1)), a = rand(.5, 1); this.next = rand(5, 13); this.pose = { shift: .011 * s * a, side: -.013 * s * a, twist: -.045 * s * a + gauss() * .015, bow: gauss() * .006, outL: rand(0, .035), outR: rand(0, .035), fwdL: gauss() * .035, fwdR: gauss() * .035, bendL: rand(0, .09), bendR: rand(0, .09), liftL: gauss() * .008, liftR: gauss() * .008 };
    }
    const idle = calm * (1 - busy); for (const n of NAMES) { const [w, z] = CHANNELS[n], s = busy ? 1 : .42; spring(this.s[n], (goal[n] || 0) + idle * (this.pose[n] || 0), w * s, z, dt); }
    this.turn = turn; const yaw = turn + this.s.twist.x; this.swing = yaw - this.yaw; if (Math.abs(this.swing) > 3) this.swing -= Math.sign(this.swing) * Math.round(Math.abs(this.swing) / 2 / Math.PI) * 2 * Math.PI; this.yaw = yaw; const c = Math.cos(yaw), q = Math.sin(yaw); this.frame.set([c, 0, -q, 0, 0, 1, 0, 0, q, 0, c, 0, 0, 0, 0, 1]); return this;
  }
  get(n) { return this.s[n].x; }
  /** Rotation of an upper arm. side: 1 left, -1 right; more: small extra swing [x, y, z]. */
  arm(side, more) { const L = side > 0 ? 'L' : 'R'; return both([0, 0, side * this.get('out' + L)], both([-this.get('fwd' + L), 0, 0], [more[0], more[1] + side * this.get('roll' + L), more[2]])); }
}
