// Performances written as key poses. A pose is reached at `t` seconds after easing in for `d` seconds, then held until the next one starts.
//  f: feelings and their strength, e: extra face controls, h: head [nod, turn, tilt] in degrees, g: eyes [to their left, down] in degrees (omit = look where the gaze setting says), b: blink going in, l: lean.
import { weights } from './face.js';
import { FEELINGS, zone } from './feelings.js';
import { clamp, DEG } from '../core/math.js';
const FEEL = [
  { t: 0, d: .01 },
  { t: .9, d: .6, e: { inner_brow_raiser: .22, outer_brow_raiser_l: .34, outer_brow_raiser_r: .22, upper_lid_raiser: .1 }, h: [-2, 5, 2] },
  { t: 1.9, d: .7, f: { Smile: .8 }, h: [1, 4, 4], b: 1 },
  { t: 3.1, d: .55, f: { Laugh: 1 }, h: [-6, 2, 5] },
  { t: 4.5, d: .5, f: { Laugh: .72 }, h: [3, -3, 2] },
  { t: 5.3, d: .6, f: { Smile: .45 }, h: [0, -5, -1], b: 1 },
  { t: 6.05, d: .28, f: { Surprise: 1 }, h: [-5, 0, 0], g: [0, -2], l: -.04 },
  { t: 7.2, d: .55, f: { Surprise: .35, Doubt: .4 }, h: [0, 5, -3] },
  { t: 7.9, d: .5, f: { Doubt: 1.05 }, h: [2, 9, -6], g: [-7, 0], b: 1 },
  { t: 9.3, d: .5, f: { Disgust: 1 }, h: [-3, -10, -4], g: [5, 3] },
  { t: 10.7, d: .6, f: { Angry: 1.05 }, h: [6, -1, 0], b: 1, l: .03 },
  { t: 12.2, d: .55, f: { Angry: .55, Sad: .3 }, h: [5, 3, 2], g: [8, 6] },
  { t: 13.4, d: .9, f: { Sad: 1.05 }, h: [9, 4, 5], g: [6, 12], b: 1.4, l: .05 },
  { t: 15.1, d: .7, f: { Sad: .8 }, h: [3, 0, 4] },
  { t: 16.3, d: .8, f: { Smile: .3, Sad: .22 }, h: [2, 0, 4], b: 1 },
  { t: 17.5, d: .8, f: { Smile: .75 }, h: [0, 1, 3] },
  { t: 19.2, d: .9 },
];
const ALL = [];
{ let t = 0; const k = (d, hold, o) => { t += d; ALL.push({ t, d, ...o }); t += hold; }; const G = [0, 0];
  k(.01, .3, { g: G });
  // brows and eyes
  k(.35, .3, { e: { inner_brow_raiser: 1, outer_brow_raiser: 1 }, g: G }); k(.35, .3, { e: { brow_lowerer: 1.05, lid_tightener: .2 }, g: G }); k(.3, .22, { e: { outer_brow_raiser_l: 1, inner_brow_raiser_l: .5, brow_lowerer_r: .6 }, g: G }); k(.3, .22, { e: { outer_brow_raiser_r: 1, inner_brow_raiser_r: .5, brow_lowerer_l: .6 }, g: G });
  k(.3, .25, { e: { upper_lid_raiser: 1, inner_brow_raiser: .3 }, g: G }); k(.28, .25, { e: { lid_tightener: 1, cheek_raiser: .8 }, g: G }); k(.14, .16, { e: { eyes_closed: 1 }, g: G }); k(.25, .12, { g: G }); k(.16, .2, { e: { eyes_closed_l: 1, cheek_raiser_l: .7, lip_corner_puller_l: .2 }, g: G }); k(.18, .2, { e: { eyes_closed_r: 1, cheek_raiser_r: .7, lip_corner_puller_r: .2 }, g: G });
  // looking around with the head still
  k(.18, .28, { g: [30, 0] }); k(.18, .28, { g: [-30, 0] }); k(.16, .26, { g: [0, -14] }); k(.18, .26, { g: [0, 27] }); k(.16, .1, { g: G });
  // nose, cheeks
  k(.28, .25, { e: { nose_wrinkler: 1.05, upper_lip_raiser: .3, brow_lowerer: .3 }, g: G }); k(.35, .3, { e: { cheek_puff: .95, lip_pressor: .3 }, g: G }); k(.22, .16, { e: { cheek_puff_l: 1, lip_pressor: .3 }, g: G }); k(.22, .16, { e: { cheek_puff_r: 1, lip_pressor: .3 }, g: G }); k(.3, .22, { e: { cheek_suck: 1, lip_pucker: .4 }, g: G });
  // mouth
  k(.35, .3, { e: { lip_corner_puller: 1, cheek_raiser: .7, upper_lip_raiser: .35, lower_lip_depressor: .4 }, g: G }); k(.32, .28, { e: { lip_pucker: 1.05 }, g: G }); k(.25, .16, { e: { lip_pucker: .8, mouth_left: .7 }, g: G }); k(.28, .16, { e: { lip_pucker: .8, mouth_right: .7 }, g: G }); k(.3, .25, { e: { lip_funneler: 1, jaw_drop: .22 }, g: G });
  k(.32, .26, { e: { lip_corner_depressor: 1, chin_raiser_b: .8, chin_raiser_t: .7 }, g: G }); k(.3, .26, { e: { lip_stretcher: 1, lower_lip_depressor: .7, upper_lip_raiser: .5 }, g: G }); k(.3, .22, { e: { lip_suck: 1 }, g: G }); k(.4, .38, { e: { jaw_drop: 1.02, inner_brow_raiser: .3, outer_brow_raiser: .3 }, g: G }); k(.28, .16, { e: { jaw_drop: .28, jaw_sideways_left: 1 }, g: G }); k(.3, .16, { e: { jaw_drop: .28, jaw_sideways_right: 1 }, g: G }); k(.28, .2, { e: { jaw_thrust: 1, lower_lip_depressor: .3 }, g: G });
  k(.3, .22, { e: { jaw_drop: .5, tongue_out: .9 }, g: G }); k(.2, .14, { e: { jaw_drop: .5, tongue_out: .9, tongue_left: .5 }, g: G }); k(.24, .14, { e: { jaw_drop: .5, tongue_out: .9, tongue_right: .5 }, g: G }); k(.24, .18, { e: { jaw_drop: .55, tongue_up: 1 }, g: G }); k(.3, .1, { g: G });
  // head
  k(.55, .2, { h: [0, 38, 0], g: [10, 0], b: 1 }); k(.85, .2, { h: [0, -38, 0], g: [-10, 0], b: 1 }); k(.55, .1, { h: [0, 0, 0] }); k(.45, .18, { h: [-20, 0, 0], g: [0, 9] }); k(.6, .18, { h: [23, 0, 0], g: [0, -6] }); k(.45, .05, {}); k(.45, .18, { h: [0, 0, 20] }); k(.6, .18, { h: [0, 0, -20] }); k(.6, .3, { b: 1 }); }
export const CLIPS = { feelings: { label: 'Feelings', keys: FEEL, still: .35 }, range: { label: 'Whole range', keys: ALL, still: 1 } };
const LEAD = { brow: -.06, lid: -.05, cheek: 0, mouth: .03, tongue: .02 }, ZN = Object.keys(LEAD), ease = u => { u = clamp(u); u = 1 - Math.pow(1 - u, 1.18); return u * u * u * (u * (u * 6 - 15) + 10); };
export class Clip {
  constructor(human, def) {
    this.def = def; const names = human.meta.expressions; this.zone = Uint8Array.from(names.map(n => ZN.indexOf(zone(n))));
    this.K = def.keys.map(k => { const e = new Float32Array(68), h = [0, 0, 0]; let lean = k.l || 0, sh = 0, laugh = 0; for (const n in k.f || {}) { const F = FEELINGS[n], s = k.f[n]; weights(human, F.face, e, s); (F.head || []).forEach((v, i) => h[i] += v * s * .6); lean += (F.lean || 0) * s; sh += (F.sh || 0) * s; laugh += (F.laugh || 0) * s; } weights(human, k.e || {}, e); (k.h || []).forEach((v, i) => h[i] += v * DEG); return { t: k.t, d: k.d, e, h, lean, sh, laugh, g: k.g ? k.g.map(v => v * DEG) : null, b: k.b }; });
    const L = this.K[this.K.length - 1]; this.len = L.t + .05; this.done = -1;
  }
  _at(t) { const K = this.K; let i = 0; while (i < K.length - 1 && t > K[i + 1].t - K[i + 1].d) i++; return [i, ease((t - (K[i].t - K[i].d)) / K[i].d)]; }
  /** Fills out: {e, h, lean, sh, laugh, gaze: [x,y] relative to the head or null, blink}. */
  sample(t, out) {
    const K = this.K, Z = ZN.map(z => this._at(t - LEAD[z])); for (let s = 0; s < 68; s++) { const [i, u] = Z[this.zone[s]], b = K[i].e[s], a = i ? K[i - 1].e[s] : 0; out.e[s] = a + (b - a) * u; }
    const mix = (t, f) => { const [i, u] = this._at(t), b = f(K[i]), a = i ? f(K[i - 1]) : 0; return a + (b - a) * u; }; for (let i = 0; i < 3; i++) out.h[i] = mix(t - .05, k => k.h[i]); out.lean = mix(t - .1, k => k.lean); out.sh = mix(t, k => k.sh); out.laugh = mix(t, k => k.laugh);
    const [i, u] = this._at(t + .04), k = K[i]; out.gaze = k.g; // the eyes jump by themselves, see Gaze
    out.blink = 0; if (i !== this.done && u > .1) { this.done = i; out.blink = k.b || 0; } return out;
  }
}
