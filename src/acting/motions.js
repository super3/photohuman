// Head movements on request (shake, nod, hair flip). Each is a target curve; springs in acting.js turn it into motion with weight and overshoot.
import { smooth } from '../core/math.js';
const keys = K => t => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const [a, x] = K[i], [b, y] = K[i + 1], u = smooth(a, b, t); return x.map((v, k) => v + (y[k] - v) * u); };
// [nod, turn, tilt] radians; `lean` is how much of it the upper body joins in, `w`,`z` the spring; `lids` closes the eyes
export const MOTIONS = {
  shake: { label: 'Shake head', d: 1.75, w: 19, z: .8, lean: .06, at: (t, s) => { const e = smooth(0, .1, t) * (1 - smooth(1.05, 1.65, t)); return [.02 * e, s * .36 * e * Math.sin(2 * Math.PI * 1.62 * t), s * -.035 * e * Math.sin(2 * Math.PI * 1.62 * t + .6)]; }, face: { brow_lowerer: .16, lip_pressor: .14, inner_brow_raiser: .08 } },
  nod: { label: 'Nod', d: 1.5, w: 19, z: .78, lean: .1, at: keys([[0, [0, 0, 0]], [.12, [-.045, 0, 0]], [.36, [.27, .01, .01]], [.62, [-.03, 0, 0]], [.86, [.17, .01, 0]], [1.15, [0, 0, 0]], [1.5, [0, 0, 0]]]), face: { outer_brow_raiser: .1, lip_corner_puller: .12, cheek_raiser: .1, lid_tightener: .05 } },
  flip: { label: 'Hair flip', d: 1.95, w: 21, z: .62, lean: .3, at: (t, s) => { const v = FLIP(t); return [v[0], s * v[1], s * v[2]]; }, lids: t => smooth(.12, .34, t) * (1 - smooth(.78, .98, t)), face: { lip_corner_puller_l: .22, lip_corner_puller_r: .16, cheek_raiser: .2, outer_brow_raiser: .15 } },
};
const FLIP = keys([[0, [0, 0, 0]], [.4, [.46, -.36, -.3]], [.47, [.46, -.34, -.3]], [.76, [-.36, .4, .2]], [.98, [-.26, .28, .14]], [1.55, [0, .02, 0]], [1.95, [0, 0, 0]]]);
