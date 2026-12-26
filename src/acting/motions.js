// Movements on request: of the head (shake, nod, hair flip) and of the whole body (twist, turn around, raise arms). Each is a target curve; springs in acting.js and body.js turn it into motion with weight and overshoot.
import { smooth } from '../core/math.js';
const keys = K => t => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const [a, x] = K[i], [b, y] = K[i + 1], u = smooth(a, b, t); return x.map((v, k) => v + (y[k] - v) * u); };
// [nod, turn, tilt] radians; `lean` is how much of it the upper body joins in, `w`,`z` the spring; `lids` closes the eyes
export const MOTIONS = {
  shake: { label: 'Shake head', d: 1.75, w: 19, z: .8, lean: .06, at: (t, s) => { const e = smooth(0, .1, t) * (1 - smooth(1.05, 1.65, t)); return [.02 * e, s * .36 * e * Math.sin(2 * Math.PI * 1.62 * t), s * -.035 * e * Math.sin(2 * Math.PI * 1.62 * t + .6)]; }, face: { brow_lowerer: .16, lip_pressor: .14, inner_brow_raiser: .08 } },
  nod: { label: 'Nod', d: 1.5, w: 19, z: .78, lean: .1, at: keys([[0, [0, 0, 0]], [.12, [-.045, 0, 0]], [.36, [.27, .01, .01]], [.62, [-.03, 0, 0]], [.86, [.17, .01, 0]], [1.15, [0, 0, 0]], [1.5, [0, 0, 0]]]), face: { outer_brow_raiser: .1, lip_corner_puller: .12, cheek_raiser: .1, lid_tightener: .05 } },
  flip: { label: 'Hair flip', d: 1.95, w: 21, z: .62, lean: .3, at: (t, s) => { const v = FLIP(t); return [v[0], s * v[1], s * v[2]]; }, lids: t => smooth(.12, .34, t) * (1 - smooth(.78, .98, t)), face: { lip_corner_puller_l: .22, lip_corner_puller_r: .16, cheek_raiser: .2, outer_brow_raiser: .15 } },
};
/** Rises from a over b seconds, stays, and falls from c over d seconds. */
const hold = (t, a, b, c, d) => smooth(a, a + b, t) * (1 - smooth(c, c + d, t));
const path = K => { const f = keys(K.map(([t, v]) => [t, [v]])); return t => f(t)[0]; };
// how far the trunk has turned, in radians: a little to the other side first, then all the way
const TWIST = path([[0, 0], [.22, .04], [1.0, -.62], [1.25, -.62], [2.35, .62], [2.65, .62], [3.6, 0], [4.4, 0]]), TURN = { from: .3, d: 3.5, up: 1, down: 1.1 }, { sin, PI } = Math;
/** How far something has come after t seconds when its speed rises evenly from 0 to 1 within a. */
const run = (t, a) => t <= 0 ? 0 : t < a ? a * ((t / a) ** 3 - (t / a) ** 4 / 2) : t - a / 2;
/** Once round: gets going, turns evenly, slows down. The feet take four steps, so the speed swells and ebbs a little. */
const TURNED = t => { const u = Math.min(t - TURN.from, TURN.d), e = (run(u, TURN.up) - run(u - TURN.d + TURN.down, TURN.down)) / (TURN.d - (TURN.up + TURN.down) / 2); return 2 * PI * e - .04 * sin(8 * PI * e) * sin(PI * e); }, SPEED = t => (TURNED(t + .02) - TURNED(t - .02)) / .04;
Object.assign(MOTIONS, {
  twist: { label: 'Twist', d: 4.4, w: 12, z: .9, lean: 0, at: t => [.03 * hold(t, 0, .4, 3, .6), 0, 0], face: { lip_corner_puller: .1, cheek_raiser: .08 },
    body: t => { const v = TWIST(t), r = (TWIST(t + .05) - TWIST(t - .05)) / .1, a = Math.abs(r), on = hold(t, .1, .5, 3.1, .9); return { twist: v, side: -.03 * v, bow: .02 * on, rise: -.004 * on, outL: .1 * on + .09 * a, outR: .1 * on + .09 * a, fwdL: .16 * r + .1 * on, fwdR: -.16 * r + .1 * on, bendL: .22 * on + .1 * a, bendR: .22 * on + .1 * a }; } },
  turn: { label: 'Turn around', d: 4.9, w: 12, z: .9, lean: 0, at: () => [0, 0, 0], face: { lip_corner_puller: .12, cheek_raiser: .1 },
    body: t => { const w = SPEED(t) / 2.5, step = sin(4 * PI * (TURNED(t) / PI)), on = Math.min(1, w); return { turn: TURNED(t), twist: -.09 * hold(t, 0, .22, .3, .3) + .14 * w * (1 - smooth(1.5, 2.7, t)) - .08 * w * smooth(1.9, 3, t), side: .02 * step * on, shift: .012 * step * on, rise: .005 * on * (.5 - .5 * Math.cos(8 * TURNED(t))) - .003 * on, bow: .03 * on, outL: .15 * on, outR: .16 * on, fwdL: -.14 * w, fwdR: .2 * w, bendL: .24 * on, bendR: .28 * on }; } },
  raise: { label: 'Raise arms', d: 4.8, w: 7, z: .95, lean: .3, stiff: .6, at: t => [-.11 * hold(t, .5, .9, 2.7, .8) + .04 * hold(t, 3.2, .4, 3.8, .7), .05 * hold(t, .9, .7, 2.6, .8), .05 * hold(t, 1.1, .7, 2.6, .8)], lids: t => .85 * hold(t, 1.0, .4, 2.35, .35), face: { jaw_drop: .05, lip_stretcher: .12, brow_lowerer: .1, inner_brow_raiser: .15 },
    body: t => { const u = hold(t, .15, 1.2, 2.75, 1.15), v = hold(t, .3, 1.25, 2.65, 1.1), a = hold(t, .5, 1.1, 2.6, .9), b = hold(t, .65, 1.15, 2.5, .9); return { outL: 1.5 * u, outR: 1.46 * v, fwdL: .22 * u, fwdR: .25 * v, rollL: 1.15 * a, rollR: 1.1 * b, bendL: .95 * a, bendR: 1.05 * b, liftL: .2 * u, liftR: .2 * v, bow: -.07 * hold(t, .7, .9, 2.6, .9) + .02 * hold(t, 3.4, .4, 3.9, .7), rise: .006 * u, side: .03 * hold(t, 1.2, .6, 1.9, .9) }; } },
});
const FLIP = keys([[0, [0, 0, 0]], [.4, [.46, -.36, -.3]], [.47, [.46, -.34, -.3]], [.76, [-.36, .4, .2]], [.98, [-.26, .28, .14]], [1.55, [0, .02, 0]], [1.95, [0, 0, 0]]]);
