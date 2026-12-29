// Puts feet where they belong: given the pelvis, bends hip, knee and ankle so that each foot stands on its goal. Pure functions; no engine, no DOM.
const { hypot, sin, cos, acos, atan2, min, max, sqrt } = Math;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], norm = a => { const l = hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// quaternions [x, y, z, w]; qaxis: a turn of w radians about the unit vector a; qvec and vecq: to and from axis times angle, as human.pose has it
export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]], qrot = (q, v) => { const t = cross(q, v), x = 2 * t[0], y = 2 * t[1], z = 2 * t[2]; return [v[0] + q[3] * x + q[1] * z - q[2] * y, v[1] + q[3] * y + q[2] * x - q[0] * z, v[2] + q[3] * z + q[0] * y - q[1] * x]; };
export const qaxis = (a, w) => { const s = sin(w / 2); return [a[0] * s, a[1] * s, a[2] * s, cos(w / 2)]; }, qvec = v => { const l = hypot(v[0], v[1], v[2]); return l < 1e-9 ? [0, 0, 0, 1] : qaxis([v[0] / l, v[1] / l, v[2] / l], l); };
export const vecq = q => { const m = q[3] < 0 ? -1 : 1, s = hypot(q[0], q[1], q[2]), k = m * (s < 1e-9 ? 2 : 2 * atan2(s, m * q[3]) / s); return [q[0] * k, q[1] * k, q[2] * k]; };
/** The shortest turn that takes direction a to direction b. */
const swing = (a, b) => { a = norm(a); b = norm(b); const c = cross(a, b), w = 1 + dot(a, b); if (w < 1e-6) return [1, 0, 0, 0]; const l = sqrt(dot(c, c) + w * w); return [c[0] / l, c[1] / l, c[2] / l, w / l]; };
const X = [1, 0, 0], TIP = 1.1, FOLD = 145 * Math.PI / 180; // how far a heel comes up (radians), how far a knee bends
/** How far apart hip and ankle may be. Within a centimetre of where the pelvis stands over this foot at rest: as far as at rest. Anywhere else the knee keeps a bend of about 7 degrees, because a leg stretched to the last millimetre snaps: from there one millimetre bends the knee by 6 degrees. `p`: place of the hip joint. */
export function reach(rest, goal, p) {
  const a = hypot(...sub(rest.foot, rest.leg)), b = .998 * (hypot(...sub(rest.knee, rest.leg)) + hypot(...sub(rest.foot, rest.knee))); if (a <= b) return b;
  const o = sub(qrot(qinv(goal.q), sub(p, goal.ball)), sub(rest.leg, rest.toe)), m = min(1, hypot(...o) / .01); return a + (b - a) * m * m * (3 - 2 * m);
}
/** Where the ankle is, and how the foot is turned, when the ball of the foot is on its goal and the heel up by `lift`. */
export function ankleAt(rest, goal, lift = goal.lift || 0) { const q = lift ? qmul(goal.q, qaxis(rest.roll || X, lift)) : goal.q; return { q, at: mad(goal.ball, qrot(q, sub(rest.foot, rest.toe)), 1) }; }
/** One leg.
 *  rest: places of the joints leg, knee, foot and toe at rest, and, if known, the axes about which the knee bends (hinge) and the heel comes up (roll), both pointing to the person's left.
 *  pelvis: { q, p }, its turn and the place of the hip joint in the world. goal: { ball, q, lift, follow }: place of the toe joint in the world, turn of the foot, how far the heel is up while the toes stay flat (radians), how much the knee points where the foot points (0..1, usually .8).
 *  Gives the turns of leg, knee, foot and toe as human.pose has them, the lift there is in the end (a heel comes up by itself before a foot leaves its place), the bend of the knee, and `miss`: how many metres the foot is short of its goal. */
export function solveLeg(rest, pelvis, goal) {
  const k = rest.hinge || X, u1 = sub(rest.knee, rest.leg), u2 = sub(rest.foot, rest.knee), D = reach(rest, goal, pelvis.p); let lift = goal.lift || 0, f, t, d;
  const place = l => { lift = l; f = ankleAt(rest, goal, l); t = sub(f.at, pelvis.p); d = hypot(t[0], t[1], t[2]); }; place(lift);
  if (d > D + 1e-9) {
    let a = lift, b = max(lift, TIP); place(b); if (d > D) { const g = .618; let x = a, y = b, u = y - g * (y - x), v = x + g * (y - x), at = l => { place(l); return d; }, du = at(u), dv = at(v); for (let i = 0; i < 24; i++) if (du < dv) { y = v; v = u; dv = du; u = y - g * (y - x); du = at(u); } else { x = u; u = v; du = dv; v = x + g * (y - x); dv = at(v); } place(b = (x + y) / 2); } // even on tiptoe too far: the heel that brings the foot nearest, or a leg one millimetre too short would throw it up all the way
    if (d <= D) { for (let i = 0; i < 20; i++) { place((a + b) / 2); if (d > D) a = lift; else b = lift; } place(b); }
  }
  let miss = max(0, d - D); d = min(d, D); const B1 = dot(u1, k), B2 = dot(u2, k), B = dot(u1, u2) - B1 * B2, C = dot(u1, cross(k, u2)), c = (d * d - dot(u1, u1) - dot(u2, u2)) / 2 - B1 * B2; // |u1 + turn(k, bend) u2| = d
  let bend = atan2(C, B) + acos(min(1, max(-1, c / hypot(B, C)))); if (bend > FOLD) { bend = FOLD; miss = hypot(...mad(u1, qrot(qaxis(k, bend), u2), 1)) - d; } if (Math.abs(bend) < 1e-7) bend = 0;
  const qk = qaxis(k, bend), v = mad(u1, qrot(qk, u2), 1), home = qinv(pelvis.q), tl = qrot(home, t); let ql = swing(v, tl);
  // turn about the line from hip to ankle until the knee points where the foot points
  const n = norm(tl), flat = a => norm(mad(a, n, -dot(a, n))), h = flat(qrot(ql, k)), w = flat(qrot(home, qrot(goal.q, k))); ql = qmul(qaxis(n, atan2(dot(cross(h, w), n), dot(h, w)) * (goal.follow ?? .8)), ql);
  const r = rest.roll || X; return { leg: vecq(ql), knee: [k[0] * bend, k[1] * bend, k[2] * bend], foot: vecq(qmul(qinv(qmul(pelvis.q, qmul(ql, qk))), f.q)), toe: [-r[0] * lift, -r[1] * lift, -r[2] * lift], lift, bend, miss };
}
