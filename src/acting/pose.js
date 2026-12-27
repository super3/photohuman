// The pose somebody holds: hips, trunk, head, both legs and both arms as settings (`pose.*` in centimetres and degrees), named poses made of them, and a hand that finds the hip on every build.
// Breathing, glances and small shifts of weight go on top of it (acting.js, body.js); where the feet stand and how the legs follow is worked out in core/legs.js.
import { DEG, ident, mul, rotAbout, xform, sub, add, scale, dot, cross, norm, len, clamp } from '../core/math.js';
import { spring } from './idle.js';
import { both } from './body.js';
import { Touch } from './touch.js';
const SIDES = [['L', 'Left'], ['R', 'Right']], F = 'pose.';
/** Settings: name -> [label, least, most, unit, hint]. Those of arms and legs come twice, with L and R at the end. */
const TRUNK = { aside: ['Hips aside', -14, 14, 'cm', 'Right or left, as they see it'], ahead: ['Hips forward', -20, 20, 'cm'], down: ['Lower the hips', 0, 60, 'cm', 'Bends both knees; the feet stay where they are'], tilt: ['Hip tilt', -16, 16, '°', 'Which hip is higher'], turn: ['Turn the hips', -60, 60, '°'], tip: ['Tip the hips', -20, 40, '°'], bend: ['Bend forward', -25, 60, '°'], lean: ['Lean sideways', -30, 30, '°'], twist: ['Twist the trunk', -45, 45, '°'] };
const HEAD = { nod: ['Down or up', -30, 30, '°'], look: ['Turn', -60, 60, '°'], cock: ['Tilt', -25, 25, '°'] };
const LEG = { out: ['Foot to the side', -28, 40, 'cm', 'Left: across the other foot'], step: ['Foot forward', -50, 60, 'cm'], lift: ['Lift the foot', 0, 80, 'cm'], toe: ['Turn the toes out', -30, 70, '°'], heel: ['Raise the heel', -25, 75, '°'], knee: ['Knee outwards', -35, 60, '°'] };
const ARM = { hip: ['Hand on the hip', 0, 1, ''], thigh: ['Hand on the thigh', 0, 1, ''], lap: ['Hand on the knee', 0, 1, '', 'For crouching'], hair: ['Hand in the hair', 0, 1, ''], arm: ['Arm away', -12, 170, '°'], fore: ['Arm forward', -50, 170, '°'], roll: ['Turn the arm', -90, 90, '°'], elbow: ['Elbow', 0, 145, '°'], palm: ['Turn the hand', -90, 90, '°'], wrist: ['Bend the wrist', -60, 60, '°'], lift: ['Shoulder', -10, 25, '°'], grip: ['Close the fingers', -1, 1, ''] };
const PAIRS = { ...LEG }; for (const k in ARM) PAIRS[k === 'lift' ? 'shrug' : k] = ARM[k]; // both have a lift
export const KEYS = [...Object.keys(TRUNK), ...Object.keys(HEAD), ...SIDES.flatMap(([s]) => Object.keys(PAIRS).map(k => k + s))];
const SIGNED = new Set(['aside', 'tilt', 'turn', 'lean', 'twist', 'look', 'cock']);
/** The same pose the other way round. */
export const mirror = p => Object.fromEntries(KEYS.map(k => { const o = /[LR]$/.test(k) ? k.slice(0, -1) + (k.endsWith('L') ? 'R' : 'L') : k; return [k, SIGNED.has(k) ? -(p[o] || 0) || 0 : p[o] || 0]; }));
/** Named poses; what is not mentioned is 0. The weight is on the left leg unless the name says otherwise. */
export const POSES = {
  Natural: {},
  'Relaxed hip': { aside: 5, tilt: 5, turn: -8, lean: 7, twist: 6, cock: 3, outL: -5, outR: -2, stepR: 11, toeR: 18, toeL: 5, heelR: 14, kneeR: -6, thighL: 1, thighR: 1, gripR: -0.2 },
  'Slim line': { aside: 2.5, tilt: 3, turn: 4, lean: 4, twist: -3, cock: 2, outL: -7, outR: -8, stepR: 10, toeR: 12, toeL: 6, heelR: 10, thighL: 1, thighR: 1, gripL: -.25, gripR: -.15, kneeR: -8 },
  Catalogue: { aside: 4, tilt: 4, turn: 6, lean: 6, twist: -5, cock: -5, nod: -2, outL: -3, outR: -4, stepR: 12, toeR: 14, toeL: 6, heelR: 16, kneeR: -8, thighL: 1, thighR: 1, gripL: -.1, gripR: -.2 },
  'Hand on hip': { aside: 4, tilt: 4, turn: -14, lean: 4, twist: 8, cock: -3, outL: -6, outR: -3, stepR: 15, toeR: 20, toeL: 4, heelR: 12, hipL: 1, kneeR: -6, thighR: 1, gripR: -0.2 },
  'Both hands on hips': { outL: 7, outR: 7, toeL: 8, toeR: 8, hipL: 1, hipR: 1, nod: -3 },
  Walking: { tilt: 5, turn: -10, twist: 14, lean: 5, outL: -8, outR: -7, stepL: 24, stepR: -26, heelR: 38, heelL: 0, foreR: 20, foreL: -22, elbowR: 22, elbowL: 10, armL: 4, armR: 4 },
  'Crossed step': { aside: 4, tilt: 6, turn: -16, lean: 8, twist: 14, outL: -7, outR: -20, stepR: 17, stepL: -3, toeR: 12, heelR: 12, toeL: 8, hipR: 1, thighL: 1, gripL: -0.2 },
  'Leg forward': { ahead: -5, tilt: 4, turn: -20, lean: 5, twist: 12, bend: -3, outL: -5, outR: -2, stepR: 38, toeR: 14, toeL: 22, heelR: 3, hipL: 1, thighR: 1, gripR: -0.2 },
  'Wide stance': { outL: 19, outR: 19, toeL: 16, toeR: 16, down: 1, nod: -4, thighL: 1, thighR: 1 },
  'Three-quarter': { turn: -38, twist: -4, look: 34, aside: 3, tilt: 5, lean: 7, outL: -4, stepL: -4, toeL: -24, outR: -2, stepR: 13, toeR: 48, heelR: 8, thighL: 1, thighR: 1 },
  'Hand in hair': { aside: 5, tilt: 5, turn: -10, lean: 7, twist: 4, cock: 6, nod: -4, outL: -5, stepR: 12, outR: -2, toeR: 18, heelR: 12, kneeR: -6, hairR: 1, gripR: .2, hipL: 1 },
  'Heel kicked up': { aside: 5, tilt: -3, turn: -12, lean: 3, twist: 10, bend: 3, outL: -8, stepR: -36, liftR: 34, heelR: 75, outR: -8, armL: 10, armR: 14, elbowL: 24, elbowR: 24, foreL: 12, wristL: -20, wristR: -20, kneeR: -20 },
  Crouch: { down: 38, ahead: -10, bend: 16, tip: 14, turn: -8, outL: 0, outR: 0, stepL: 12, stepR: -16, heelR: 34, toeL: 4, toeR: 4, kneeL: -9, kneeR: -9, nod: -12, lapL: 1, lapR: 1 },
};
export const full = p => Object.fromEntries(KEYS.map(k => [k, p[k] || 0]));

/** Axis and angle of a rotation matrix. */
const axisOf = m => { const v = [m[6] - m[9], m[8] - m[2], m[1] - m[4]], s = len(v) / 2, c = (m[0] + m[5] + m[10] - 1) / 2, a = Math.atan2(s, c); if (s > 1e-4) return scale(v, a / (2 * s)); if (c > 0) return scale(v, .5); const x = [0, 5, 10].map(k => Math.sqrt(Math.max(0, (m[k] + 1) / 2))); if (m[1] < 0) x[1] = -x[1]; if (m[2] < 0) x[2] = -x[2]; return scale(norm(x), Math.PI); };
const rot = v => rotAbout(v, [0, 0, 0]), dir = (m, v) => xform(m, v, 0), flip = m => { const o = ident(); for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) o[i * 4 + k] = m[k * 4 + i]; return o; };
const frame = (u, n) => { u = norm(u); n = norm(sub(n, scale(u, dot(u, n)))); const w = cross(n, u), o = ident(); [u, w, n].forEach((v, c) => { for (let r = 0; r < 3; r++) o[c * 4 + r] = v[r]; }); return o; }, onto = (u0, n0, u, n) => mul(frame(u, n), flip(frame(u0, n0)));
/** From one turn to another, by the share k. */
const between = (a, b, k) => k <= 0 ? a : k >= 1 ? b : both(axisOf(rot(scale(axisOf(mul(rot(b), flip(rot(a)))), k))), a);

export class Pose {
  constructor(H) { this.h = H; this.touch = new Touch(H); this.s = Object.fromEntries(KEYS.map(k => [k, { x: 0, v: 0 }])); }
  /** Glides towards the settings. Gives the values now, in radians and metres. */
  update(dt, P) {
    const o = this.v ||= {}; for (const k of KEYS) { const u = (PAIRS[/[LR]$/.test(k) ? k.slice(0, -1) : ''] || TRUNK[k] || HEAD[k])[3], q = this.s[k], to = +P?.[k] || 0; let x = spring(q, to, 7, 1, dt); if (Math.abs(x - to) < (u ? .02 : .002) && Math.abs(q.v) < .5) { q.x = x = to; q.v = 0; } /* arrives, so that the shadows of the soles can be worked out */ const t = Math.abs(x) < 1e-5 ? 0 : x; o[k] = t * (u === 'cm' ? .01 : u === '°' ? DEG : 1); }
    /* The hips answer the feet: a foot that steps forward, stands on its toes or is lifted carries less, so the hip over the other one goes out and up, the trunk leans back over it, and the hip of the front foot comes along. The settings of hips and trunk go on top. */
    const free = s => Math.min(1, clamp(o['heel' + s] / .35) * .6 + clamp(o['lift' + s] / .1) * .6 + clamp(o['step' + s] / .3) * .4), w = free('R') - free('L'); o.aside += .035 * w; o.tilt += .10 * w; o.lean += .13 * w; o.turn += .07 * clamp((o.stepR - o.stepL) / .3, -1, 1);
    const S = this.h.legs.stance; Object.assign(S, { aside: o.aside, ahead: o.ahead, down: o.down, tilt: o.tilt, turn: o.turn, bend: o.tip }); SIDES.forEach(([s], e) => Object.assign(S.feet[e], { out: o['out' + s], ahead: o['step' + s], lift: Math.max(0, o['lift' + s]), turn: o['toe' + s], heel: o['heel' + s], knee: o['knee' + s] })); this.h.legs.solve();
    /* what body.js adds to its own channels */ this.arms = {}; for (const [s] of SIDES) { const a = o['arm' + s], f = o['fore' + s], up = Math.acos(clamp(Math.cos(a) * Math.cos(f), -1, 1)), own = Math.min(.5, .32 * Math.max(0, up - .4)), k = Math.max(o['hip' + s], o['hair' + s], 0), rest = o['hair' + s] > o['hip' + s] ? .42 : .2, share = Math.max(0, a) / (Math.max(0, a) + Math.abs(f) + 1e-6); /* a raised arm takes the collarbone along, or the shoulder caves in */ Object.assign(this.arms, { ['out' + s]: a - own * share, ['fwd' + s]: o['fore' + s], ['roll' + s]: o['roll' + s], ['bend' + s]: o['elbow' + s], ['lift' + s]: o['shrug' + s] + own + (rest - own) * k }); } this.yaw = o.turn + o.twist;
    /* for the camera: how far the head has moved, and how far a raised hand reaches over it */ const j = this.h.joints, I = this.h.jointIndex, G = this.h.legs; let m = G.base; for (const n of ['spine_1', 'spine_2', 'spine_3']) m = mul(m, rotAbout([o.bend / 3, o.twist / 3, -o.lean / 3], j.subarray(I[n] * 3, I[n] * 3 + 3))); const h = j.subarray(I.head * 3, I.head * 3 + 3); G.lead = sub(xform(m, h), h);
    G.over = Math.max(0, ...SIDES.map(([s]) => { const a = Math.max(o['arm' + s], o['fore' + s], o['hair' + s] * 1.9); return -.36 - .28 * Math.cos(a) - .42 * Math.cos(a + o['elbow' + s]); })); return o;
  }
  /** How the forearm and the hand turn on top of the bent elbow. */
  hand(e) { const [s] = SIDES[e], q = e ? -1 : 1, o = this.v, p = o['palm' + s] * q / 2; return { fore: p, hand: both([0, 0, -q * o['wrist' + s]], [0, p, 0]) }; }
  /** A place on the skin of this body that a hand can rest on: beside the waist, where the thigh begins, or on the thigh above the knee. */
  _spot(e, place) { const H = this.h, q = e ? -1 : 1, [y, z, x0, x1] = { hip: [1, .012, .08, 9], thigh: [.875, .04, .08, 9], lap: [.60, .2, .07, .12] }[place]; return (this.w ||= {})[place + e] ??= (() => { let best = 9, b = 0; for (let i = H.nHead; i < H.nBody; i++) { const o = i * 3, x = H.template[o] * q; if (x < x0 || x > x1 || H.a.skinIdx[i * 4] > 3) continue; const d = Math.hypot((H.template[o + 1] - y) * 1.5, H.template[o + 2] - z); if (d < best) { best = d; b = i; } } return b; })(); }
  /** Puts a hand on the knee, the thigh or the hip, or in the hair: turns for upper arm, forearm and hand, each against the bone before. J: matrix of the collarbone; now: what they would do otherwise. */
  rest(e, J, now) {
    const [s] = SIDES[e], H = this.h, q = e ? -1 : 1, I = H.jointIndex, at = n => Array.from(H.joints.subarray(I[n] * 3, I[n] * 3 + 3)), side = e ? 'right_' : 'left_', A = at(side + 'arm'), E = at(side + 'elbow'), W = at(side + 'hand'), P = H.J[0]; this.touch.update(['bend', 'twist', 'lean'].map(n => this.v[n].toFixed(3)).join());
    for (const place of ['lap', 'thigh', 'hip', 'hair']) {
      const k = clamp(this.v[place + s]), low = place === 'lap' || place === 'thigh', lap = place === 'lap', hair = place === 'hair'; if (k < 1e-3) continue; const M = H.J[5], eye = H.eyes[e], on = hair ? xform(M, [q * .125, eye[1] + .035, eye[2] - .075]) : H.posed(this._spot(e, place)), from = xform(J, A), l1 = len(sub(E, A)), l2 = len(sub(W, E)); const T = H.J[16 + e * 4], along = dir(T, [0, -1, 0]), top = dir(T, [0, 0, 1]), palm = low ? onto([0, -1, .15], [-q, 0, 0], [-q * .10, -1, .16], [-q, 0, -.40]) : onto([0, -1, .22], [-q, 0, 0], [-q * .42, -.42, .82], [-q, -.1, -.35]), hand = hair ? mul(rotOf(M), onto([0, -1, 0], [-q, 0, 0], [-q * .45, .62, -.62], [-q, -.35, .25])) : lap ? onto([0, -1, 0], [-q, 0, 0], add(along, scale(top, -.25)), scale(top, -1)) : mul(rotOf(P), palm); let far = low ? .02 : .03, v, d, a;
      for (let n = 0; n < 8; n++) { // out or in until the hand lies on skin or cloth; again, because the arm then reaches less far down
        let to = add(on, dir(P, low ? [q * far, 0, .02] : [q * far, .022, -.062])); if (hair) to = on; else if (lap) to = add(on, add(scale(top, .036), scale(along, -.085))); else if (low) { const w = dir(P, [0, -1, 0]), u = sub(to, from), b = dot(u, w), r = ((l1 + l2) * .982) ** 2 - dot(u, u) + b * b; if (r > 0) to = add(to, scale(w, clamp(Math.sqrt(r) - b, 0, .14))); } /* as far down the thigh as the arm reaches, nearly straight */
        v = sub(to, from); d = clamp(len(v), Math.abs(l1 - l2) + .02, (l1 + l2) * .995); a = norm(v); if (lap || hair) break; const in_ = this.touch.depth(e, hand, add(from, scale(a, d))) + .003; if (Math.abs(in_) < .001 || in_ < 0 && (!low || n > 3)) break; /* the last tries only go outwards */ if (n < 7) far = clamp(far + in_, -.03, low ? .14 : .07);
      }
      const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)); let p = dir(P, hair ? [q, .1, .35] : lap ? [q, -.35, -.2] : low ? [q * .6, 0, -.8] : [q, .1, -.55]); p = norm(sub(p, scale(a, dot(a, p)))); // the way the elbow points
      const el = add(from, add(scale(a, x), scale(p, y))), end = add(from, scale(a, d)), u = sub(el, from), f = sub(end, el);
      const up = low ? swing(sub(E, A), u) : swing(sub(E, A), u); /* without a turn about itself, which would wring the shoulder; the forearm takes that */ let fore = mul(swing(dir(up, sub(W, E)), f), up);
      const ax = norm(f), t = axisOf(mul(hand, flip(fore))), w = 2 * Math.atan(Math.tan(clamp(len(t), 0, 3.1) / 2) * dot(norm(t), ax)); fore = mul(rot(scale(ax, w * .75)), fore); /* most of the turn of the hand happens in the forearm */ const R = [rotOf(J), up, fore, hand]; now = now.map((b, i) => between(b, axisOf(mul(flip(R[i]), R[i + 1])), k));
    } return now;
  }
}
/** The smallest rotation from one direction to another. */
const swing = (a, b) => { a = norm(a); b = norm(b); const c = cross(a, b), l = len(c); return l < 1e-6 ? ident() : rot(scale(c, Math.atan2(l, dot(a, b)) / l)); };
const rotOf = m => { const o = Float32Array.from(m); o[12] = o[13] = o[14] = 0; return o; };
/** Controls for the panel, one group per part of the body. */
export const controls = () => { const C = (group, k, [label, min, max, unit, hint]) => ({ tab: 'Pose', group, key: F + k, label, type: 'range', min, max, step: unit ? .5 : .01, hint, show: v => unit ? `${Math.round(v)}${unit === '°' ? '°' : ' cm'}` : v.toFixed(2) }), all = (g, o, s = '', r = k => k) => Object.keys(o).map(k => C(g, r(k) + s, o[k])); return [...all('Hips and trunk', TRUNK), ...all('Head', HEAD), ...SIDES.flatMap(([s, n]) => all(`${n} leg`, LEG, s)), ...SIDES.flatMap(([s, n]) => all(`${n} arm`, ARM, s, k => k === 'lift' ? 'shrug' : k))]; };
