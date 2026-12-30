// The feet of somebody who stands. Each has its own place on the floor and keeps it while the body sways, turns, bows or crouches over it: hip, knee and ankle follow (core/legs.js).
// Once the body has gone too far for that, the feet go after it, one step at a time. Whoever wants the feet somewhere else says so with hold().
import { DEG, clamp, smooth } from '../core/math.js';
import { solveLeg, reach, ankleAt, qvec, qaxis, qrot } from '../core/legs.js';
import { spring } from './idle.js';
export const SIDES = ['left', 'right'], PARTS = ['leg', 'knee', 'foot', 'toe_base'];
const FAR = .07, ROUND = 30 * DEG, AGAIN = .35, WAIT = .8;    // how far a foot may be from where it belongs under the body (metres, radians); share of that which is enough while the other foot has only just stepped, and for how many seconds
const STEP = .35, HIGH = .04, HEEL = .3, OVER = .03, AHEAD = .1, LEAP = .6, WIDE = 50 * DEG; // a step: seconds, metres up, how far the heel leaves first (radians), how far the body leans over the foot that stands, how many seconds it aims ahead of a body that moves on; farther than LEAP nobody steps; how far a foot turns away from the other one in one step: beyond that heels meet
const TIGHT = 40 * DEG, GIVE = 6 * DEG;                       // how far an ankle bends with the heel on the floor, and how much farther before the heel has to follow
/** Carries foot f on along its step s, { t: seconds, from, high }, towards B; gives how much of it is done, 0 to 1. Also for a movement that begins in the middle of one (src/motion/plant.js). */
export function along(s, f, B, dt) {
  const A = s.from, u = Math.min(1, (s.t += dt) / STEP), k = smooth(.06, .94, u); f.x = A.x + (B.x - A.x) * k; f.z = A.z + (B.z - A.z) * k; f.yaw = A.yaw + (B.yaw - A.yaw) * k;
  f.up = A.up * (1 - k) + (s.high ?? HIGH) * Math.sin(Math.PI * u) ** 2; f.lift = A.lift * (1 - k) + (s.high === 0 ? 0 : HEEL * smooth(0, .3, u) * smooth(.85, .35, u)); f.down = false; if (u >= 1) f.up = f.lift = 0; return u;
}
const UP = [0, 1, 0], wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export class Feet {
  /** From now on human.update() bends the legs. */
  constructor(human) {
    this.h = human; this.ids = SIDES.map(s => PARTS.map(p => human.jointIndex[s + '_' + p])); this.names = SIDES.map(s => PARTS.map(p => s + '_' + p));
    this.free = false;                       // true: somebody else writes the joints of both legs into human.pose, in every frame
    this.goals = null; this.lean = [0, 0]; this.sway = [{ x: 0, v: 0 }, { x: 0, v: 0 }]; this.slack = 0; this.wish = { x: 0, z: 0, yaw: 0 }; this.pace = [0, 0, 0]; this.seen = -1; this.stand(); human.feet = this;
  }
  /** Both feet at once to where they belong under the body, side by side as at rest. */
  stand() { SIDES.forEach((s, i) => { this[s] = { ...this._home(i, this._spot(this.wish)), lift: 0, up: 0, down: true }; }); this.step = null; this.since = 9; this.pace.fill(0); }
  /** Ends a step that is on the way: for photos, where everybody stands still. */
  land() { const s = this.step; if (!s) return; Object.assign(this[SIDES[s.i]], s.to, { lift: 0, up: 0, down: true }); this.step = null; this.since = 0; }
  /** Somebody else says where the feet are (a movement, live capture): { left, right }, each a goal as for solveLeg() of core/legs.js, { ball, q, lift, follow }, or null for a foot that goes on standing. hold() ends it: a foot in the air comes down where it is. */
  hold(goals = null) {
    const was = this.goals; this.goals = goals; if (goals || !was) return; this.step = null; let air = null;
    SIDES.forEach((s, i) => { const g = was[s]; if (!g) return; const t = this._rest(i).toe, z = qrot(g.q, [0, 0, 1]), f = this[s]; f.x = g.ball[0] - t[0]; f.z = g.ball[2] - t[2]; f.yaw = this.wish.yaw + wrap(Math.atan2(z[0], z[2]) - this.wish.yaw); /* the heading of the body counts on after a whole turn */ f.up = Math.max(0, g.ball[1] - t[1]); f.lift = g.lift || 0; f.down = f.up < .002 && f.lift < .01; if (f.down) f.up = f.lift = 0; else if (air == null || f.up > this[SIDES[air]].up) air = i; });
    if (air != null) { SIDES.forEach((s, i) => { if (i !== air) Object.assign(this[s], { up: 0, lift: 0, down: true }); }); this._start(air); }
  }
  /** The joints of one leg at rest, with the axes of knee and toes. */
  _rest(i) {
    const { h } = this; if (this.seen !== h.shapeVersion || !this.rests) { this.seen = h.shapeVersion; const P = h.joints, A = h.a.axes, at = j => [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]], ax = (j, s) => [0, 1, 2].map(k => A[j * 9 + k] * s); this.hips = at(h.jointIndex.hips); this.rests = this.ids.map(([a, b, c, d]) => ({ leg: at(a), knee: at(b), foot: at(c), toe: at(d), hinge: ax(b, 1), roll: ax(d, -1) })); }
    return this.rests[i];
  }
  /** Where a foot belongs when the body stands at x, z and faces yaw: { x, z, yaw }, x and z as how far the ball of the foot is from its place at rest. */
  _home(i, { x, z, yaw }) { const { toe } = this._rest(i), h = this.hips, c = Math.cos(yaw), s = Math.sin(yaw), u = toe[0] - h[0], v = toe[2] - h[2]; return { x: h[0] + x + c * u + s * v - toe[0], z: h[2] + z - s * u + c * v - toe[2], yaw }; }
  /** Where this foot is to be: what somebody else says, or its own place (f: another one than the present). */
  _goal(i, f) { const g = this.goals?.[SIDES[i]]; if (g) return g; f ||= this[SIDES[i]]; const { toe } = this._rest(i); return { ball: [toe[0] + f.x, toe[1] + (f.up || 0), toe[2] + f.z], q: qaxis(UP, f.yaw), lift: f.lift || 0 }; }
  /** Whether this leg is ours to bend: not if one of its joints is held from outside. */
  _ours(i) { return !this.free && !this.names[i].some(n => this.h.held.has(n)); }
  /** Turn of the pelvis and place of a hip joint, as pose and root have them now. */
  _hip(i, q, r = this.h.root) { const a = this._rest(i).leg, h = this.hips, d = qrot(q, [a[0] - h[0], a[1] - h[1], a[2] - h[2]]); return [h[0] + d[0] + r[0], h[1] + d[1] + r[1], h[2] + d[2] + r[2]]; }
  /** How far the pelvis has to come down (below 0: may come up) so that the leg that carries is as straight as at rest and both feet stay flat: hips that move sideways or tilt sink a little. While the weight changes sides both knees stay soft, or they would snap straight one after the other. A foot in the middle of a step counts as if it slid over the floor. */
  drop(dt = 0) {
    const { h } = this, [a, , c] = h.root, q = qvec(this._hips()), S = []; for (const i of [0, 1]) if (this._ours(i)) {
      const { x, z, yaw } = this[SIDES[i]], r = this._rest(i), g = this._goal(i, { x, z, yaw }), f = ankleAt(r, g).at, p = this._hip(i, q, [a, 0, c]), y = p[1], flat = (p[0] - f[0]) ** 2 + (p[2] - f[2]) ** 2;
      for (let k = 0; k < 2; k++) p[1] = f[1] + Math.sqrt(Math.max(0, reach(r, g, p) ** 2 - flat)); S.push(y - p[1] - 3 * Math.max(0, g.ball[1] - r.toe[1]));
    }
    if (!S.length) return 0; const [s, t = s] = S, d = S.length > 1 ? Math.min(.02, Math.abs(s - t)) : 0; this.slack = Math.max(d, this.slack * Math.exp(-dt / 1.5)); const e = this.slack * .4; return .5 * (s + t + Math.sqrt((s - t) ** 2 + e * e));
  }
  _hips() { const o = this.h.jointIndex.hips * 3, p = this.h.pose; return [p[o], p[o + 1], p[o + 2]]; }
  /** Once per frame. wish: where the body is now, { x, z } metres from where it stands at rest, and which way the pelvis faces. Without the lean this class itself asks for (`lean`, metres for the root during a step). */
  update(dt, wish) {
    const w = this.wish, was = [w.x, w.z, w.yaw]; w.x = wish.x; w.z = wish.z; w.yaw += wrap(wish.yaw - w.yaw); if (dt > 0) [w.x, w.z, w.yaw].forEach((x, k) => { this.pace[k] += (clamp((x - was[k]) / dt, -2, 2) - this.pace[k]) * (1 - Math.exp(-dt * 10)); });
    if (this.goals || !this._ours(0) || !this._ours(1)) { this.step = null; this._down(dt); this._lean([0, 0], dt); return; } this.since += dt; if (!this.step) this._look(); const s = this.step; let to = [0, 0];
    if (s) {
      const f = this[SIDES[s.i]], g = this[SIDES[1 - s.i]], w = this._soon(Math.max(0, STEP - s.t - dt) + AHEAD), B = s.to = this._home(s.i, { ...w, yaw: g.yaw + clamp(w.yaw - g.yaw, -WIDE, WIDE) }), u = along(s, f, B, dt); const [x, z] = [0, 2].map(c => this._goal(1 - s.i).ball[c] - this._goal(s.i).ball[c]), l = Math.hypot(x, z) || 1; if (u < .7) to = [x / l * OVER, z / l * OVER];
      if (u >= 1) { f.down = g.down = true; this.step = null; this.since = 0; }
    }
    this._down(dt); this._lean(to, dt);
  }
  _lean(to, dt) { for (const k of [0, 1]) this.lean[k] = spring(this.sway[k], to[k], 9, 1, dt); }
  /** A step that somebody else has broken off: the foot comes down where it is, or it would hang in the air for good. */
  _down(dt) { const k = Math.exp(-dt * 14); for (const [i, s] of SIDES.entries()) { const f = this[s]; if (this.step?.i === i || f.down && !f.up) continue; f.up *= k; f.lift *= k; if (f.up < 2e-4) { f.up = f.lift = 0; f.down = true; } } }
  _soon(t) { const w = this.wish, p = this.pace; return this._spot({ x: w.x + p[0] * t, z: w.z + p[1] * t, yaw: w.yaw + clamp(p[2] * t, -.8, .8) }); }
  /** Which spot is meant by a body that is here now: somebody who only sways stands where people stand when they appear, and not two centimetres beside it for good. */
  _spot({ x, z, yaw }) { const a = wrap(yaw), k = Math.max(smooth(.03, .06, Math.hypot(x, z)), smooth(.2, .4, Math.abs(a))); return { x: x * k, z: z * k, yaw: yaw - a + a * k }; }
  /** Does a foot stand too far from where it belongs? The one that is further off goes first; if both are, the one on the side the body goes or turns to. */
  _look() {
    const w = this._spot(this.wish), far = SIDES.map((s, i) => { const f = this[s], g = this._home(i, w); return Math.max(Math.hypot(g.x - f.x, g.z - f.z) / FAR, Math.abs(g.yaw - f.yaw) / ROUND); }); if (Math.max(...far) > LEAP / FAR) { const p = [...this.pace]; this.stand(); this.pace = p; return; }
    const f = this.left, g = this._home(0, w), left = Math.cos(w.yaw) * (g.x - f.x) - Math.sin(w.yaw) * (g.z - f.z) + .2 * (g.yaw - f.yaw), i = far[0] + (left > 0 ? .05 : -.05) > far[1] ? 0 : 1;
    for (const k of [i, 1 - i]) if (far[k] > (this.since < WAIT && this.last !== k ? AGAIN : 1)) { this._start(k); return; }
  }
  _start(i) { this.last = i; const f = this[SIDES[i]]; this.step = { i, t: 0, from: { ...f }, to: this._home(i, this.wish) }; f.down = false; }
  /** One leg over its foot. An ankle does not bend for ever: who goes down deep with the hips over the feet comes up on the balls of the feet. Not where somebody else says how the foot stands. */
  _solve(i, q) {
    const R = this._rest(i), P = { q, p: this._hip(i, q) }, g = this._goal(i), toesUp = r => -(r.foot[0] * R.roll[0] + r.foot[1] * R.roll[1] + r.foot[2] * R.roll[2]), r = solveLeg(R, P, g), a = toesUp(r); if (a <= TIGHT || this.goals?.[SIDES[i]]) return r;
    const want = TIGHT + GIVE * (1 - Math.exp((TIGHT - a) / GIVE)); let lo = r.lift, hi = lo + 1, s = r; for (let k = 0; k < 16; k++) { g.lift = (lo + hi) / 2; s = solveLeg(R, P, g); if (toesUp(s) > want) lo = g.lift; else hi = g.lift; } return s;
  }
  /** Bends both legs so that the feet are where they should be, whatever pose and root say about the hips. human.update() calls it. A leg that is held by one joint hangs from the hips with the others as at rest. */
  apply() {
    const { h } = this; if (this.free) return; const q = qvec(this._hips()); for (const i of [0, 1]) if (!this._ours(i)) this.names[i].forEach((n, k) => { if (!h.held.has(n)) h.pose.fill(0, this.ids[i][k] * 3, this.ids[i][k] * 3 + 3); }); else { const r = this._solve(i, q), d = this.ids[i], p = h.pose; p.set(r.leg, d[0] * 3); p.set(r.knee, d[1] * 3); p.set(r.foot, d[2] * 3); p.set(r.toe, d[3] * 3); }
  }
}
