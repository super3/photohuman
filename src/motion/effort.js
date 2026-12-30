// How hard every muscle works at this moment, estimated from the movement alone. Plain numbers in, plain numbers out: no graphics, no other part of the engine, runs in node.
// The way: 19 parts of the body with their mass -> how fast they speed up -> what force that takes at every joint, from the hands, the head and the feet inwards -> how much of the strength of the joint that is
// -> shared among the muscles that can do it, so that the sum of the squares of their efforts is smallest -> some tension of the muscles on the other side -> muscles rise and fall at their own speed.
// An estimate, not a medical measurement. Tables and where they come from: src/motion/strength.js.
import { INDEX, GROUPS, TORQUE, FORCE, ANGLE, SPEED, PARTS, LEG, ARM, TRUNK, NECK, BLADE, AGAINST, TONE } from './strength.js';
const { sqrt, abs, min, max, exp, acos, atan2, sin, cos, ceil, PI } = Math, DEG = 180 / PI, G = 9.81, SIDES = ['left_', 'right_'];
const LEGS = 1.5, IN_LEGS = /^(hip|knee|plantar|dorsi|sole)/;  // moving legs can do more than a machine finds that holds one joint still at a time: with this the estimate of a walk, a run and a squat is about as high as measured muscle activity (docs/DESIGN.md)
const BELLY = 2;             // the same for the belly: to hold a plank takes all that a machine finds (1.4 Nm for each kg), yet the straight belly muscle is measured at 41 % at most there (Youdas and others 2018, quoted in PMC10908688)
const LAG = .038;           // seconds by which everything is looked at late, so that the shaking of the pose from picture to picture can be told from its movement
const RISE = .05, FALL = .1, EVEN = .05, STEEP = 5.4;   // seconds a muscle needs to tense and to let go; how long efforts that came with the movement are evened out, so they are as late as the rest; the most any effort changes in a second (under .1 in a picture at 60 a second)
const AIM = [.85, 0, .85, .45], PROP = .85, SQUEEZE = .4;    // how much of the way feet and palms on the floor push along their limbs instead of straight up: feet and palms sideways, feet and palms along the body. Feet assumed; palms so that the elbows give what Donkers 1993 measured in push-ups (23 Nm at 75 kg). Palms sideways: straight arms carry like props, so the push runs along them (PROP); with bent ones the chest pulls the hands together, so that it passes nearer to the elbow and the triceps have less to do (SQUEEZE). Both assumed
const PALM = .6;            // of what would turn the forearm of a hand on the floor: the rest is spared by where the palm presses, assumed
const SOLVED = 65 * 1.709 / (65 * .994);    // mass x height over strength of the woman the movements were solved for, see scale()
// parts, in the order of BODY in weigh.js: trunk 0 to 3, head 4, then arm, elbow, hand, leg, knee, foot, toes, left and right
const P = 19, ARM0 = 5, LEG0 = 8, SIDE = 7, POINTS = P * 4 + 2, KNOTS = POINTS + P + 1, FLOOR = KNOTS * 3, JOINT = ['hips', 'spine_1', 'spine_2', 'spine_3', 'head', ...SIDES.flatMap(s => ['arm', 'elbow', 'hand', 'leg', 'knee', 'foot', 'toe_base'].map(j => s + j))];
/** What `torque` holds, Nm the muscles give to the part further out: for either side [bends, draws in, turns in] of the hip, knee closing, toes up, sole in, [forwards, up to the side, turns] of the shoulder in the axes of the chest, elbow closing, hand bent in; then back and neck: [forwards, to their left, turned to their left]. */
export const TORQUES = [...SIDES.flatMap(s => ['hip_bend', 'hip_in', 'hip_turn', 'knee', 'ankle', 'sole', 'shoulder_x', 'shoulder_y', 'shoulder_z', 'elbow', 'wrist'].map(k => s + k)), 'trunk_x', 'trunk_side', 'trunk_turn', 'neck_x', 'neck_side', 'neck_turn'];
/** What `use` holds: share of its strength a joint needs, 0 to 1 and more. */
export const USES = [...SIDES.flatMap(s => ['hip', 'knee', 'ankle', 'shoulder', 'elbow', 'wrist'].map(k => s + k)), 'trunk', 'neck'];

/** a straight line between the points of a table [x, y, x, y, ...] */
const line = (T, x) => { let i = 2; while (i < T.length - 2 && x > T[i]) i += 2; const t = (x - T[i - 2]) / (T[i] - T[i - 2]); return T[i - 1] + (T[i + 1] - T[i - 1]) * (t < 0 ? 0 : t > 1 ? 1 : t); };
/** place of x among evenly unequal steps S: number of the step + how far into it */
const among = (S, x) => { let i = 1; while (i < S.length - 1 && x > S[i]) i++; const t = (x - S[i - 1]) / (S[i] - S[i - 1]); return i - 1 + (t < 0 ? 0 : t > .999999 ? .999999 : t); };
/** w > 0: the muscle shortens (rad/s) */
const pace = w => w > 0 ? 1 - SPEED.loss * min(1, w / SPEED.fast) : 1 + SPEED.gain * min(1, -w / SPEED.slow);
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const HIP_AT = [-20, 0, 30, 60, 90, 110], KNEE_AT = [0, 20, 40, 60, 90, 120], ANKLE_AT = [-20, 0, 20, 35];

/** Shares a load among muscles: the smallest sum of squares of a (0 to 1) with R a = M. n rows, m muscles, R by rows. Solved through the n prices of the rows (l): a = R^T l, cut at 0 and 1, a few rounds of Newton that always go downhill. What cannot be done stays undone, softly. l is where the last picture ended: it only saves rounds. */
const H = new Float64Array(64), Y = new Float64Array(8), D = new Float64Array(8), L1 = new Float64Array(8);
const cost = (R, M, l, n, m, soft) => { let f = 0; for (let i = 0; i < n; i++) f += (soft * l[i] / 2 - M[i]) * l[i]; for (let q = 0; q < m; q++) { let x = 0; for (let i = 0; i < n; i++) x += R[i * m + q] * l[i]; if (x > 0) f += x < 1 ? x * x / 2 : x - .5; } return f; };
export function share(R, M, a, l, n, m, soft = 1 / 30) {
  let f = cost(R, M, l, n, m, soft); for (let round = 0; round < 40; round++) {
    let e = 0; for (let i = 0; i < n; i++) { Y[i] = M[i] - soft * l[i]; for (let j = 0; j <= i; j++) H[i * n + j] = i === j ? soft : 0; }
    for (let q = 0; q < m; q++) { let x = 0; for (let i = 0; i < n; i++) x += R[i * m + q] * l[i]; if (x <= 0) continue; const c = x < 1 ? x : 1; for (let i = 0; i < n; i++) { const r = R[i * m + q]; if (!r) continue; Y[i] -= r * c; if (x < 1) for (let j = 0; j <= i; j++) H[i * n + j] += r * R[j * m + q]; } }
    for (let i = 0; i < n; i++) e += Y[i] * Y[i]; if (e < 1e-16) break;
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = H[i * n + j]; for (let k = 0; k < j; k++) s -= H[i * n + k] * H[j * n + k]; H[i * n + j] = i === j ? sqrt(s > 1e-12 ? s : 1e-12) : s / H[j * n + j]; }
    for (let i = 0; i < n; i++) { let s = Y[i]; for (let k = 0; k < i; k++) s -= H[i * n + k] * D[k]; D[i] = s / H[i * n + i]; } for (let i = n - 1; i >= 0; i--) { let s = D[i]; for (let k = i + 1; k < n; k++) s -= H[k * n + i] * D[k]; D[i] = s / H[i * n + i]; }
    let down = 0; for (let i = 0; i < n; i++) down += Y[i] * D[i]; let t = 1, g = 0; for (let k = 0; k < 12; k++, t /= 2) { for (let i = 0; i < n; i++) L1[i] = l[i] + t * D[i]; g = cost(R, M, L1, n, m, soft); if (g <= f - 1e-4 * t * down) break; } for (let i = 0; i < n; i++) l[i] = L1[i]; f = g;
  }
  for (let q = 0; q < m; q++) { let x = 0; for (let i = 0; i < n; i++) x += R[i * m + q] * l[i]; a[q] = x > 0 ? x < 1 ? x : 1 : 0; } return a;
}

/** The parts of a body of which only the joints and the mass are known, in the form weigh() gives. */
function standard(at, mass, man) {
  const v = k => PARTS[k][0].map((w, i) => w + (PARTS[k][1][i] - w) * man), all = 2 * ['upperarm', 'forearm', 'hand', 'thigh', 'shank', 'foot'].reduce((s, k) => s + v(k)[0], 0) + ['head', 'chest', 'middle', 'pelvis'].reduce((s, k) => s + v(k)[0], 0), mid = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const rod = (joint, share, c, long, a, b) => { const e = a.map((x, i) => b[i] - x), n = Math.hypot(...e) || 1, u = e.map(x => x / n), r2 = (.055 * mass / 60) ** 2 / 2, l2 = (.3 * long) ** 2; return { joint, mass: share / all * mass, at: c, spread: [0, 1, 2].flatMap(i => [0, 1, 2].map(j => (i === j ? r2 : 0) + u[i] * u[j] * (l2 - r2))) }; };
  const J = n => at[n], len = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), up = [0, 1, 0], out = [], s1 = J('spine_1'), s2 = J('spine_2'), s3 = J('spine_3'), nk = J('neck'), k = len(nk, s1) / .4, legs = mid(J('left_leg'), J('right_leg'), .5);
  out.push(rod('hips', v('pelvis')[0], mid(legs, s1, .4), .2, legs, s1), rod('spine_1', v('middle')[0] / 2, mid(s1, s2, .5), .1, s1, s2), rod('spine_2', v('middle')[0] / 2, mid(s2, s3, .5), .1, s2, s3), rod('spine_3', v('chest')[0], mid(s3, nk, .4), .25, s3, nk), rod('head', v('head')[0], [nk[0], nk[1] + .14 * k, nk[2] + .02 * k], .24, nk, nk.map((x, i) => x + up[i])));
  for (const s of SIDES) { const A = J(s + 'arm'), E = J(s + 'elbow'), W = J(s + 'hand'), L = J(s + 'leg'), K = J(s + 'knee'), F = J(s + 'foot'), T = J(s + 'toe_base'), tip = mid(E, W, 1 + .06 * k / len(E, W));
    out.push(rod(s + 'arm', v('upperarm')[0], mid(A, E, v('upperarm')[1]), len(A, E), A, E), rod(s + 'elbow', v('forearm')[0], mid(E, W, v('forearm')[1]), len(E, W), E, W), rod(s + 'hand', v('hand')[0], tip, .15, W, tip), rod(s + 'leg', v('thigh')[0], mid(L, K, v('thigh')[1]), len(L, K), L, K), rod(s + 'knee', v('shank')[0], mid(K, F, v('shank')[1]), len(K, F), K, F), rod(s + 'foot', v('foot')[0] * .9, mid(F, T, .4), .15, F, T), rod(s + 'toe_base', v('foot')[0] * .1, T, .05, F, T)); }
  return out;
}

// scratch. V6: a place (0 to 2) and a turning force or turning speed (3 to 5); plain variables would leave garbage behind
const V6 = new Float64Array(6), TMP = new Float64Array(3), TMP2 = new Float64Array(100), F6 = new Float64Array(6), M3 = new Float64Array(3), AX = new Float64Array(6), AZ = new Float64Array(6), NONE = {}, INNER = 2 * INDEX.forearm_inner, OUTER = 2 * INDEX.forearm_outer, BELT = 2 * INDEX.rectus_abdominis, TWIST = 2 * INDEX.forearm_twist;
/** (x, y, z) as seen from the joint with matrix M; g and h: signs of the mirror for x and for y, z */
const seen = (o, i, M, x, y, z, g, h) => { o[i] = (M[0] * x + M[1] * y + M[2] * z) * g; o[i + 1] = (M[4] * x + M[5] * y + M[6] * z) * h; o[i + 2] = (M[8] * x + M[9] * y + M[10] * z) * h; };
/** the same for back and neck: forwards, to their left, turned to their left */
const back = (o, i, M) => { seen(TMP, 0, M, V6[3], V6[4], V6[5], 1, 1); o[i] = TMP[0]; o[i + 1] = -TMP[2]; o[i + 2] = TMP[1]; };
/** The straight belly muscle is one sheet with a seam in the middle: hardly any difference between its halves. */
const even = a => { const l = a[BELT], r = a[BELT + 1]; if (l >= 0 && r >= 0) { a[BELT] = l + .425 * (r - l); a[BELT + 1] = r - .425 * (r - l); } };
const angle = (ax, ay, az, bx, by, bz) => { const c = ax * bx + ay * by + az * bz; return acos(c < -1 ? -1 : c > 1 ? 1 : c) * DEG; };
/** 1 / (strength in a direction)^2 along one axis: x = how much of the direction, a and b = strength to either side */
const part = (x, a, b) => { const v = x / (x > 0 ? a : b); return v * v; };

export class Effort {
  /** rig: { names, parents, joints (places at rest, 3 per joint), axes (9 per joint, may be left out) }: a Human fits as it is. sliders: human.sliders.body (figure and muscle count). mass: kilograms, or what weigh(human) found, which is better. Make a new one when the shape has changed. */
  constructor(rig, sliders = {}, mass = 65) {
    const I = Object.fromEntries(rig.names.map((n, i) => [n, i])), R = this.rest = Float64Array.from(rig.joints), at = n => [...R.subarray(I[n] * 3, I[n] * 3 + 3)], far = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), A = rig.axes || rig.a?.axes, man = min(1, max(0, ((sliders.figure || 0) + 1) / 2));
    const parts = typeof mass === 'number' ? standard(Object.fromEntries(rig.names.map(n => [n, at(n)])), mass, man) : mass.parts, kg = this.mass = typeof mass === 'number' ? mass : mass.mass; this.reach = SIDES.map(s => far(at(s + 'arm'), at(s + 'elbow')) + far(at(s + 'elbow'), at(s + 'hand'))); this.leg = far(at('left_leg'), at('left_knee')) + far(at('left_knee'), at('left_foot')); const tall = this.height = this.leg / .799 * 1.709;
    // strength goes with the muscle, not with the fat: beyond 22 kg per square metre it grows with the .4th power of the mass; the slider for muscle adds up to a fifth. Assumed
    const lean = 22 * tall * tall; this.strong = (kg < lean ? kg : lean * (kg / lean) ** .4) * (1 + .2 * (sliders.muscle || 0)); this.cap = {}; for (const [k, [w, m]] of Object.entries({ ...TORQUE, ...FORCE })) this.cap[k] = (w + (m - w) * man) * this.strong * (IN_LEGS.test(k) ? LEGS : k === 'trunk_flexion' ? BELLY : 1);
    this.scale = min(1.6, max(.7, kg * tall * TORQUE.hip_extension[0] * LEGS / this.cap.hip_extension / SOLVED));   // a leg that was solved for a woman of 65 kg, in this body: effort e becomes 1 - (1 - e)^scale, which never passes 1
    // every part as four points of equal mass that turn and speed up exactly as the part does; the last two are what the hands hold
    const f = n => new Float64Array(n); this.m = f(P); this.p0 = f(POINTS * 3); this.inv = f(P * 9);
    parts.forEach(({ joint, mass: m, at: c, spread: s }, k) => {
      if (joint !== JOINT[k]) throw new Error('parts of the body in another order'); const a = sqrt(max(1e-8, s[0])), b = s[3] / a, d = sqrt(max(1e-8, s[4] - b * b)), e = s[6] / a, g = (s[7] - e * b) / d, h = sqrt(max(1e-8, s[8] - e * e - g * g)); this.m[k] = m;
      [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].forEach(([u, v, w], i) => this.p0.set([c[0] + a * u, c[1] + b * u + d * v, c[2] + e * u + g * v + h * w], k * 12 + i * 3));
      const [r, y, z] = [s[4] + s[8], s[0] + s[8], s[0] + s[4]], [u, v, w] = [-s[1], -s[2], -s[5]], det = r * (y * z - w * w) - u * (u * z - w * v) + v * (u * w - y * v); this.inv.set([y * z - w * w, v * w - u * z, u * w - v * y, v * w - u * z, r * z - v * v, u * v - r * w, u * w - v * y, u * v - r * w, r * y - u * u].map(x => x / det), k * 9); });
    const hand = s => at(s + 'hand'), palm = SIDES.map(s => { const h = hand(s), e = at(s + 'elbow'), l = far(h, e), f = I[s + 'hand_middle_1'] == null ? h.map((x, i) => x + (x - e[i]) / l * .08) : at(s + 'hand_middle_1'); return h.map((x, i) => x + (f[i] - x) * .32); }); // where the hand rests on a floor
    SIDES.forEach((s, k) => { const h = hand(s), e = at(s + 'elbow'), l = far(h, e); this.p0.set(h.map((x, i) => x + (x - e[i]) / l * .065 + (i ? 0 : (k ? 1 : -1) * .022)), P * 12 + k * 3); }); // middle of what a hand holds: people take it so that it does not turn the forearm
    // where a body can stand: heel and ball of the left foot, of the right foot, left and right palm; the joint that carries each
    this.stand = Float64Array.from([...SIDES.flatMap(s => [at(s + 'foot'), at(s + 'toe_base')].flatMap(([x, , z], k) => [x, 0, z + (k ? .01 : -.03)])), ...palm.flat()]); this.standOn = SIDES.flatMap(s => [I[s + 'foot'], I[s + 'toe_base']]).concat(I.left_hand, I.right_hand); this.weight = f(6); this.ground = f(6); this.press = f(6); this.up = f(6);
    const axis = (n, d) => A ? [...A.subarray(I[n] * 9, I[n] * 9 + 3)] : d; this.axes = SIDES.map((s, k) => ({ knee: axis(s + 'knee', [1, 0, 0]), elbow: axis(s + 'elbow', [-1, 0, 0]), hand: axis(s + 'hand', [0, 0, k ? 1 : -1]), ankle: [-.979, k ? -.174 : .174, k ? -.105 : .105], sole: [.121, k ? .605 : -.605, k ? .787 : -.787] })); // about what a joint bends, at rest; ankle and sole as in the leg model
    this.J = Int16Array.from(JOINT, n => I[n]); this.neckJ = I.neck; this.used = [...new Set([...this.J, this.neckJ])]; const mats = () => { const a = []; for (const j of this.used) a[j] = new Float64Array(16); return a; }; this.was = mats(); this.between = mats(); const dir = (a, b) => { const l = far(a, b); return a.map((x, i) => (b[i] - x) / l); }; this.foot0 = SIDES.map(s => angle(...dir(at(s + 'knee'), at(s + 'foot')), ...dir(at(s + 'foot'), at(s + 'toe_base'))));
    // the muscles: number of the group and its row of the table; those of the arm grow with the body
    const list = (o, g = x => x) => Object.entries(o).map(([k, v]) => ({ id: INDEX[k] * 2, ...g(v) })), k = tall / 1.71, big = v => v && v.map(x => x * k); this.legs = list(LEG); this.arms = list(ARM, v => ({ ...v, near: v.pull * (v.share ?? 1), from: big(v.from), to: big(v.to), round: v.round * k })); const row = v => ({ v }); this.trunk = list(TRUNK, row); this.neck = list(NECK, row); this.blade = list(BLADE, row);
    this.tone = f(100); GROUPS.forEach(([k], i) => this.tone.fill(TONE[k] ?? TONE.rest, i * 2, i * 2 + 2)); this.against = Float64Array.from(AGAINST.flatMap(([a, b, s]) => [INDEX[a] * 2, INDEX[b] * 2, s]));
    for (const k of ['x', 'v', 'a', 'p', 'last', 'pace', 'from', 'go', 'bend']) this[k] = f(FLOOR + 12); /* points, joints, floor: force and place, left and right */ this.w = f(P * 3); this.S = f(P * 6); this.D = f(32); this.C = f(6); this.W = f(26); this.col = f(24); this.F = f(24); this.price = [6, 6, 4, 4, 3, 3, 3, 3].map(f); this.ask = [3, 3, 3, 3, 3, 3].map(f); this.R = f(6 * 24); this.A = f(24); this.M = f(6); this.h = f(24 * 3); this.shift = f(2); this.load = f(2);
    this.torque = new Float32Array(TORQUES.length); this.use = new Float32Array(USES.length); this.want = f(100); this.goal = f(100); this.est = f(100); this.kept = f(100).fill(-1); this.given = f(100).fill(-1); this.brought = f(100); this.solved = null; this.trend = f(100); this.now = f(100); this.fix = 0; this.ready = false;
  }
  /** From the first picture on, and after every cut of the pose: this pose is taken as held still. Whoever knows the pictures before it gives them first: prime() with the oldest, update() with the rest. */
  prime(J, o, out) { this.ready = false; return this.update(J, 0, o, out); }
  /** One picture. J: human.J (a matrix per joint, by columns, from rest to now). dt: seconds of the MOVEMENT since the last call: half of them in slow motion; 0 while it is paused, then nothing changes.
   *  o.floor: what the file of the movement says about the floor, 10 numbers from o.floorAt on: for the left foot, then the right one, force sideways, up and forwards in body weights and where it acts, sideways and forwards from the root in leg lengths. Without it the feet and palms that are down share what the body needs.
   *  o.hands: how firmly each palm stands on the floor, [left, right], 0 to 1 (left out: seen from their height). o.load: kg in each hand, a number or [left, right].
   *  o.solved: 100 efforts that came with the movement, below 0 where it has none (see spread()); null in between. o.mix: how much they count; left out: they come and go within .2 seconds.
   *  o.place: [x, z] of the ground she has covered, if the pose stays at one place (engine.motion.place). out: Float32Array(100), 2 x group + side (0 left, 1 right). */
  update(J, dt, o = NONE, out = this.out ||= new Float32Array(100)) {
    if (this.ready && !(dt > 0)) { out.set(this.now); return out; } const { p, last } = this; this.solved = null; if (o.solved) { this.solved = this.brought; this.solved.set(o.solved); even(this.solved); } this._points(J, o); let cut = !this.ready || dt > .3; const far = 14 * dt + .02; for (let i = 0; i < POINTS * 3 && !cut; i += 3) if (abs(p[i] - last[i]) + abs(p[i + 1] - last[i + 1]) + abs(p[i + 2] - last[i + 2]) > far) cut = true; // nobody is that fast: the pose was changed by hand
    // fewer than 90 pictures a second: the way between two of them is gone in up to four smaller steps, or a foot that comes down would be missed
    const n = cut ? 1 : min(4, ceil(dt * 90 - .01)), h = cut ? 0 : dt / n, was = this.was, now = this.between; this._bow(cut ? 0 : dt);
    for (let i = 1; i <= n; i++) {
      this._follow(h); for (let s = 0; s < 2; s++) { const l = o.load, k = l == null ? 0 : typeof l === 'number' ? l : l[s] || 0; this.load[s] = cut ? k : this.load[s] + (k - this.load[s]) * (1 - exp(-h / .03)); }
      if (i < n) for (const j of this.used) { const a = was[j], b = J[j], c = now[j], t = i / n; for (let q = 0; q < 16; q++) c[q] = a[q] + (b[q] - a[q]) * t; }
      const M = this.mats = i < n ? now : J; this.press.fill(0); this._sums(M); this._floor(M, i < n ? this.toldBefore : this.told, o.hands); this._joints(M); this._muscles(); this._settle(h, o, i, n);
    }
    for (const j of this.used) was[j].set(J[j]); this.had = this.solved ? 1 : 0; if (this.solved) for (let i = 0; i < 100; i++) { const b = this.solved[i]; this.trend[i] = h && this.given[i] >= 0 && b >= 0 ? (b - this.given[i]) / dt : NaN; this.given[i] = b; } this.ready = true; out.set(this.now); return out;
  }
  /** Where the points of the parts, the joints and the push of the floor are now. */
  _points(J, { place, floor: F, floorAt = 0 }) {
    const { p, p0, last, rest: R, shift } = this, X = shift[0] = place ? place[0] : 0, Z = shift[1] = place ? place[1] : 0; last.set(p);
    for (let k = 0; k < P + 2; k++) { const m = J[this.J[k < P ? k : k === P ? ARM0 + 2 : ARM0 + SIDE + 2]], i0 = k < P ? k * 12 : P * 12 + (k - P) * 3, i1 = i0 + (k < P ? 12 : 3); for (let i = i0; i < i1; i += 3) { const x = p0[i], y = p0[i + 1], z = p0[i + 2]; p[i] = m[0] * x + m[4] * y + m[8] * z + m[12] + X; p[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; p[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14] + Z; } }
    for (let k = 0; k <= P; k++) { const j = k < P ? this.J[k] : this.neckJ, m = J[j], x = R[j * 3], y = R[j * 3 + 1], z = R[j * 3 + 2], i = (POINTS + k) * 3; p[i] = m[0] * x + m[4] * y + m[8] * z + m[12] + X; p[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; p[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14] + Z; }
    const h = POINTS * 3, B = this.mass * G; for (let s = 0; s < 2; s++) { const i = FLOOR + s * 6, q = floorAt + s * 5; if (F) { for (let c = 0; c < 3; c++) p[i + c] = F[q + c] * B; p[i + 3] = p[h] - R[0] + F[q + 3] * this.leg; p[i + 5] = p[h + 2] - R[2] + F[q + 4] * this.leg; } if (F && !this.told) this._afresh(i, i + 6); } this.toldBefore = this.told; this.told = !!F;
  }
  /** These numbers start afresh where they are now */
  _afresh(from, to) { for (let i = from; i < to; i++) { this.last[i] = this.x[i] = this.p[i]; this.v[i] = this.a[i] = this.pace[i] = 0; } }
  /** The way every point has gone since the last picture: a bow, bent as the last three pictures say. from: where it is on it, go: how fast, bend: how that changes. */
  _bow(h) {
    const { p, last, from, go, bend, pace: Q } = this, H = this.curve = h && this.before ? 2 / (h + this.before) : 0; this.before = h; if (!h) { Q.fill(0); return; }
    for (let i = 0; i < p.length; i++) { const s = (p[i] - last[i]) / h, k = bend[i] = (s - Q[i]) * H; from[i] = last[i]; go[i] = s - k * h / 2; Q[i] = s; }
  }
  /** Place, speed and speeding up of every point: a follower on a spring, damped so that it just does not swing; solved exactly for the bow, so the number of pictures a second hardly matters. All of it is late by LAG, the floor too, so it fits together. */
  _follow(h) {
    const { p, x, v, a, from, go, bend } = this; if (!h) { x.set(p); v.fill(0); a.fill(0); return; } const w = 2 / LAG, E = exp(-w * h);
    for (let i = 0; i < p.length; i++) { const k = bend[i], s0 = go[i], s1 = go[i] = s0 + k * h, c = 3 * k / w / w, at = from[i] + (s0 + s1) * h / 2, y = x[i] - from[i] + 2 * s0 / w - c, b = v[i] - s0 + 2 * k / w + w * y, q = (y + b * h) * E; from[i] = at; x[i] = at - 2 * s1 / w + c + q; v[i] = s1 - 2 * k / w + b * E - w * q; a[i] = w * w * (at - x[i]) - 2 * w * v[i]; }
  }
  /** For each part the force that moves it as it moves and carries its weight, the same force's turning about 0, and how fast it turns. */
  _sums(J) {
    const { m, x: p, a, v, w, S, inv, load } = this; for (let k = 0; k < P; k++) {
      const q = k * 6, i = k * 12, g = m[k] / 4; let fx = 0, fy = 0, fz = 0, nx = 0, ny = 0, nz = 0, lx = 0, ly = 0, lz = 0; const cx = (p[i] + p[i + 3] + p[i + 6] + p[i + 9]) / 4, cy = (p[i + 1] + p[i + 4] + p[i + 7] + p[i + 10]) / 4, cz = (p[i + 2] + p[i + 5] + p[i + 8] + p[i + 11]) / 4;
      for (let e = i; e < i + 12; e += 3) { const X = p[e], Y = p[e + 1], Z = p[e + 2], x = g * a[e], y = g * (a[e + 1] + G), z = g * a[e + 2]; fx += x; fy += y; fz += z; nx += Y * z - Z * y; ny += Z * x - X * z; nz += X * y - Y * x; const dx = X - cx, dy = Y - cy, dz = Z - cz; lx += dy * v[e + 2] - dz * v[e + 1]; ly += dz * v[e] - dx * v[e + 2]; lz += dx * v[e + 1] - dy * v[e]; }
      S[q] = fx; S[q + 1] = fy; S[q + 2] = fz; S[q + 3] = nx; S[q + 4] = ny; S[q + 5] = nz;
      const M = J[this.J[k]], n = k * 9, ux = (M[0] * lx + M[1] * ly + M[2] * lz) / 4, uy = (M[4] * lx + M[5] * ly + M[6] * lz) / 4, uz = (M[8] * lx + M[9] * ly + M[10] * lz) / 4, rx = inv[n] * ux + inv[n + 1] * uy + inv[n + 2] * uz, ry = inv[n + 3] * ux + inv[n + 4] * uy + inv[n + 5] * uz, rz = inv[n + 6] * ux + inv[n + 7] * uy + inv[n + 8] * uz; for (let c = 0; c < 3; c++) w[k * 3 + c] = M[c] * rx + M[4 + c] * ry + M[8 + c] * rz;
    }
    for (let s = 0; s < 2; s++) { const g = load[s], e = (P * 4 + s) * 3; if (g > 0) this._force(ARM0 + s * SIDE + 2, g * a[e], g * (a[e + 1] + G), g * a[e + 2], p[e], p[e + 1], p[e + 2]); }
  }
  /** Adds a force that a part must be given at a place; what comes from outside is taken off. */
  _force(k, x, y, z, X, Y, Z) { const S = this.S, q = k * 6; S[q] += x; S[q + 1] += y; S[q + 2] += z; S[q + 3] += Y * z - Z * y; S[q + 4] += Z * x - X * z; S[q + 5] += X * y - Y * x; }
  /** What the floor pushes, taken off the feet and hands. F: the movement says it */
  _floor(J, F, hands) {
    const { S, x: V, stand: C, standOn: on, weight: W, ground: g, up: U, shift } = this;
    if (F) { for (let s = 0; s < 2; s++) { const i = FLOOR + s * 6; if (V[i + 1] > 0) this._force(LEG0 + s * SIDE + 2, -V[i], -V[i + 1], -V[i + 2], V[i + 3], 0, V[i + 5]); } if (!hands || !(hands[0] || hands[1])) return; }
    // the body as a whole needs this force and this turning; whoever is down shares it: nearer to the middle of it, more of it. Smallest sum of squares, nobody pulls
    let fx = 0, fy = 0, fz = 0, nx = 0, nz = 0, sum = 0, mx = 0, mz = 0; for (let k = 0; k < P; k++) { const q = k * 6; fx += S[q]; fy += S[q + 1]; fz += S[q + 2]; nx += S[q + 3]; nz += S[q + 5]; }
    for (let i = 0; i < 6; i++) { const m = J[on[i]], x = C[i * 3], y = C[i * 3 + 1], z = C[i * 3 + 2], h = m[1] * x + m[5] * y + m[9] * z + m[13]; g[i] = m[0] * x + m[4] * y + m[8] * z + m[12] + shift[0]; U[i] = m[2] * x + m[6] * y + m[10] * z + m[14] + shift[1]; const w = W[i] = i < 4 ? F ? 0 : 1 - smooth(.02, .06, h) : hands ? hands[i - 4] : 1 - smooth(.045, .09, h); sum += w; mx += w * g[i]; mz += w * U[i]; }
    if (sum < 1e-3 || fy <= 0) return; mx /= sum; mz /= sum; const X = nz - mx * fy, Z = -nx - mz * fy; let live = 0;
    for (let round = 0; round < 3; round++) { // f = w (a + b x + c z); the three conditions are solved for a, b, c, the two of the turning softly: feet alone cannot do everything
      let s = 0, sx = 0, sz = 0, xx = 1e-4, zz = 1e-4, xz = 0; for (let i = 0; i < 6; i++) { const w = W[i], x = g[i] - mx, z = U[i] - mz; s += w; sx += w * x; sz += w * z; xx += w * x * x; zz += w * z * z; xz += w * x * z; } if (s < 1e-6) return;
      const A = xx - sx * sx / s, C = zz - sz * sz / s, D = xz - sx * sz / s, p = X - sx * fy / s, q = Z - sz * fy / s, d = A * C - D * D, b = (p * C - q * D) / d, c = (q * A - p * D) / d, a = (fy - b * sx - c * sz) / s; live = 0; let again = false; for (let i = 0; i < 6; i++) { let f = W[i] * (a + b * (g[i] - mx) + c * (U[i] - mz)); if (f < 0) { W[i] = 0; f = 0; again = true; } this.weight[i] = W[i]; F6[i] = f; live += f; } if (!again) break; }
    if (live <= 0) return; const all = min(1, sum / .3) / live; // whoever stands on two legs lets them lean against each other through the floor, so that the push runs along the leg; the same for two arms. AX, AZ: sideways push as a share of the weight on that place
    let feet = 0; for (let i = 0; i < 4; i++) feet += F6[i]; let lean = 0;
    for (let e = 4; e >= 0; e -= 4) { const to = e ? 6 : 4; let f = 0, x = 0, z = 0; for (let i = e; i < to; i++) { const q = (POINTS + (e ? ARM0 + (i - 4) * SIDE : LEG0 + (i >> 1) * SIDE)) * 3, r = max(.2, V[q + 1]), l = e >> 2; AX[i] = e ? this._props(q, i - 4, g[i]) : AIM[0] / r * (V[q] - g[i]); AZ[i] = AIM[2 + l] / r * (V[q + 2] - U[i]); f += F6[i]; x += AX[i] * F6[i]; z += AZ[i] * F6[i]; }
      if (!(f > 0)) continue; if (e && feet > 0) { lean = z; z = 0; } else z += lean; for (let i = e; i < to; i++) { AX[i] -= x / f; AZ[i] -= z / f; } } // hands may push along the body when feet hold against it
    for (let i = 0; i < 6; i++) { const f = F6[i] * all; if (f <= 0) continue; this.press[i] = f * fy; const m = J[on[i]], y = i < 4 ? 0 : max(0, m[1] * C[i * 3] + m[5] * C[i * 3 + 1] + m[9] * C[i * 3 + 2] + m[13] - .025); this._force(i < 4 ? LEG0 + (i >> 1) * SIDE + 2 : ARM0 + (i - 4) * SIDE + 2, -f * (fx + AX[i] * fy), -f * fy, -f * (fz + AZ[i] * fy), g[i], y, U[i]); }
  }
  /** How a palm at x pushes sideways, as a share of the weight on it: by how straight the arm is. q: its shoulder among the points. */
  _props(q, s, x) { const V = this.x, e = q + 3, w = q + 6, k = smooth(.8, .97, sqrt((V[q] - V[w]) ** 2 + (V[q + 1] - V[w + 1]) ** 2 + (V[q + 2] - V[w + 2]) ** 2) / this.reach[s]); return k * PROP * (V[q] - x) / max(.2, V[q + 1]) + (1 - k) * SQUEEZE * (V[e] - x) / max(.15, V[e + 1]); }
  /** Turning force the muscles give at the joint of part k to it and everything further out (j: another joint than its own) */
  _about(k, j = k) { const { S, x } = this, q = k * 6, i = (POINTS + j) * 3; V6[0] = x[i]; V6[1] = x[i + 1]; V6[2] = x[i + 2]; V6[3] = S[q + 3] - (V6[1] * S[q + 2] - V6[2] * S[q + 1]); V6[4] = S[q + 4] - (V6[2] * S[q] - V6[0] * S[q + 2]); V6[5] = S[q + 5] - (V6[0] * S[q + 1] - V6[1] * S[q]); }
  /** Of that, what turns about an axis that is fixed in part k */
  _on(M, a) { return V6[3] * (M[0] * a[0] + M[4] * a[1] + M[8] * a[2]) + V6[4] * (M[1] * a[0] + M[5] * a[1] + M[9] * a[2]) + V6[5] * (M[2] * a[0] + M[6] * a[1] + M[10] * a[2]); }
  _in(k, l) { const S = this.S; for (let c = 0; c < 6; c++) S[l * 6 + c] += S[k * 6 + c]; }
  /** Turning forces, angles and speeds of all joints, from hands, head and feet inwards. Right limbs are looked at in the mirror, so everything after this knows only a left side. */
  _joints(J) {
    const { torque: T, D, C, W, S, axes, J: N } = this, hips = J[N[0]], chest = J[N[3]];
    for (let s = 0; s < 2; s++) {
      const g = s ? -1 : 1, A = ARM0 + s * SIDE, L = LEG0 + s * SIDE, t = s * 11, d = s * 16, u = s * 10, ax = axes[s];
      this._in(L + 3, L + 2); this._about(L + 2); const fx = V6[0], fy = V6[1], fz = V6[2]; T[t + 4] = this._on(J[N[L + 1]], ax.ankle); T[t + 5] = this._on(J[N[L + 2]], ax.sole); this._in(L + 2, L + 1); this._about(L + 1); const kx = V6[0], ky = V6[1], kz = V6[2]; T[t + 3] = this._on(J[N[L]], ax.knee); this._in(L + 1, L); this._about(L);
      const lt = 1 / sqrt((kx - V6[0]) ** 2 + (ky - V6[1]) ** 2 + (kz - V6[2]) ** 2), ls = 1 / sqrt((fx - kx) ** 2 + (fy - ky) ** 2 + (fz - kz) ** 2), ux = (kx - V6[0]) * lt, uy = (ky - V6[1]) * lt, uz = (kz - V6[2]) * lt, vx = (fx - kx) * ls, vy = (fy - ky) * ls, vz = (fz - kz) * ls;
      seen(D, d, hips, ux, uy, uz, g, 1); seen(TMP, 0, hips, V6[3], V6[4], V6[5], 1, g); this._hip(T, t, d); D[d + 3] = atan2(D[d + 2], -D[d + 1]) * DEG; D[d + 4] = angle(ux, uy, uz, vx, vy, vz);
      this._turning(L, 0); seen(TMP, 0, hips, V6[3], V6[4], V6[5], 1, g); this._hip(W, u, d); this._turning(L + 1, L); W[u + 3] = this._on(J[N[L]], ax.knee); this._turning(L + 2, L + 1); W[u + 4] = this._on(J[N[L + 1]], ax.ankle);
      this._about(L + 3); const r = 1 / sqrt((V6[0] - fx) ** 2 + (V6[1] - fy) ** 2 + (V6[2] - fz) ** 2); D[d + 5] = this.foot0[s] - angle(vx, vy, vz, (V6[0] - fx) * r, (V6[1] - fy) * r, (V6[2] - fz) * r);
      this._about(A + 2); const hx = V6[0], hy = V6[1], hz = V6[2], sx = V6[3], sy = V6[4], sz = V6[5]; T[t + 10] = this._on(J[N[A + 2]], ax.hand); this._in(A + 2, A + 1); this._about(A + 1); const ex = V6[0], ey = V6[1], ez = V6[2], lf = 1 / sqrt((hx - ex) ** 2 + (hy - ey) ** 2 + (hz - ez) ** 2); T[t + 9] = this._on(J[N[A]], ax.elbow); const q = (P * 4 + s) * 3, X = this.x, lh = 1 / sqrt((X[q] - hx) ** 2 + (X[q + 1] - hy) ** 2 + (X[q + 2] - hz) ** 2); D[d + 10] = angle((hx - ex) * lf, (hy - ey) * lf, (hz - ez) * lf, (X[q] - hx) * lh, (X[q + 1] - hy) * lh, (X[q + 2] - hz) * lh); D[d + 14] = (sx * (hx - ex) + sy * (hy - ey) + sz * (hz - ez)) * lf;
      this._in(A + 1, A); this._about(A); const la = 1 / sqrt((ex - V6[0]) ** 2 + (ey - V6[1]) ** 2 + (ez - V6[2]) ** 2); seen(T, t + 6, chest, V6[3], V6[4], V6[5], 1, g); seen(D, d + 6, chest, (ex - V6[0]) * la, (ey - V6[1]) * la, (ez - V6[2]) * la, g, 1); D[d + 9] = angle((ex - V6[0]) * la, (ey - V6[1]) * la, (ez - V6[2]) * la, (hx - ex) * lf, (hy - ey) * lf, (hz - ez) * lf); seen(C, s * 3, chest, S[A * 6], S[A * 6 + 1], S[A * 6 + 2], g, 1);
      this._turning(A, 3); seen(W, u + 5, chest, V6[3], V6[4], V6[5], 1, g); this._turning(A + 1, A); W[u + 8] = this._on(J[N[A]], ax.elbow);
    }
    const neck = J[this.neckJ];
    this._about(4, P); back(T, 25, neck); this._turning(4, 3); back(W, 23, neck); this._in(4, 3); this._in(ARM0, 3); this._in(ARM0 + SIDE, 3); this._in(3, 2); this._in(2, 1); this._about(1); back(T, 22, J[N[1]]); this._turning(3, 0); back(W, 20, J[N[1]]);
  }
  /** what is in TMP, about the axes of the hip: bends about the line through both hips, draws in about what is at right angles to that and to the thigh (seen from the side), turns about the thigh */
  _hip(o, i, d) { const D = this.D, x = D[d], y = D[d + 1], z = D[d + 2], n = 1 / sqrt(y * y + z * z + 1e-9); o[i] = -TMP[0]; o[i + 1] = (y * TMP[2] - z * TMP[1]) * n; o[i + 2] = x * TMP[0] + y * TMP[1] + z * TMP[2]; }
  /** how fast part k turns against part l */
  _turning(k, l) { const w = this.w; V6[3] = w[k * 3] - w[l * 3]; V6[4] = w[k * 3 + 1] - w[l * 3 + 1]; V6[5] = w[k * 3 + 2] - w[l * 3 + 2]; }

  /** A joint that turns every way: rows 0 to 2 of R for m muscles with pull F and levers h. Weighed so that the busiest muscle is at full effort when the joint gives all it can (c) in the direction (x, y, z) that is asked for: what the muscles do to the sides has to be held by others, so adding up their pulls would promise too much. l: prices of the last picture, o: which joint. */
  _ball(m, x, y, z, c, o) {
    const { R, F, h, A } = this, u = c / this.strong; let s = 0; for (let q = 0; q < m; q++) { const v = h[q * 3] * x + h[q * 3 + 1] * y + h[q * 3 + 2] * z; if (v > 0) s += F[q] * v; } let k = u / (s || 1); for (let q = 0; q < m; q++) for (let i = 0; i < 3; i++) R[i * m + q] = k * F[q] * h[q * 3 + i];
    M3[0] = x * u * .2; M3[1] = y * u * .2; M3[2] = z * u * .2; share(R, M3, A, this.ask[o], 3, m, .003); let top = 0; for (let q = 0; q < m; q++) if (A[q] > top) top = A[q]; k = max(1, min(4, top * 5)); for (let q = 0; q < 3 * m; q++) R[q] *= k;
  }
  /** A joint that turns one way and back: row i of R from levers in col, strength a for + and b for -. */
  _hinge(i, m, a, b) { const { R, F, col } = this; let s = 0, t = 0; for (let q = 0; q < m; q++) { const v = F[q] * col[q]; if (v > 0) s += v; else t -= v; } a /= this.strong * (s || 1); b /= this.strong * (t || 1); for (let q = 0; q < m; q++) { const v = F[q] * col[q]; R[i * m + q] = v > 0 ? v * a : v * b; } }
  _put(list, s) { const { A, want } = this; for (let q = 0; q < list.length; q++) want[list[q].id + s] = A[q]; }

  /** How hard every muscle would have to work for these turning forces. */
  _muscles() {
    const { torque: T, use: U, D, C, W, R, A, F, M, h, col, cap: c, want, price, load } = this, u = 1 / this.strong; want.fill(0);
    for (let s = 0; s < 2; s++) { // legs. A straight knee and a hip that is bent back lie in their ligaments: those hold part of what would open them further (assumed)
      const t = s * 11, d = s * 16, w = s * 10, L = this.legs, m = L.length, flex = D[d + 3], knee = D[d + 4], foot = D[d + 5], shin = T[t + 3] > 0 ? T[t + 3] * (.35 + .65 * smooth(0, 20, knee)) : T[t + 3], a = T[t] > 0 ? T[t] * (1 - .5 * smooth(5, 25, -flex)) : T[t], b = T[t + 1], e = T[t + 2], n = sqrt(a * a + b * b + e * e), k = 1 / (n || 1), x = n ? a * k : 1, y = b * k, z = e * k;
      const hip = pace(W[w] * x + W[w + 1] * y + W[w + 2] * z) / sqrt(part(x, c.hip_flexion * line(ANGLE.hip_flexion, flex), c.hip_extension * line(ANGLE.hip_extension, flex)) + part(y, c.hip_adduction, c.hip_abduction) + part(z, c.hip_turn_in * line(ANGLE.hip_turn_in, flex), c.hip_turn_out)); U[s * 6] = n / hip;
      const ia = among(HIP_AT, flex), i0 = ia | 0, f = ia - i0; for (let q = 0; q < m; q++) { const g = L[q], H = g.hip; F[q] = g.pull; for (let i = 0; i < 3; i++) h[q * 3 + i] = H ? H[i0 * 3 + i] * (1 - f) + H[i0 * 3 + 3 + i] * f : 0; } this._ball(m, x, y, z, hip, s);
      const ka = among(KNEE_AT, knee), k0 = ka | 0, kf = ka - k0; for (let q = 0; q < m; q++) { const K = L[q].knee; col[q] = K ? K[k0] * (1 - kf) + K[k0 + 1] * kf : 0; } const shut = c.knee_flexion * pace(W[w + 3]), open = c.knee_extension * line(ANGLE.knee_extension, knee) * pace(-W[w + 3]); this._hinge(3, m, shut, open); U[s * 6 + 1] = shin > 0 ? shin / shut : -shin / open;
      const na = among(ANKLE_AT, foot), n0 = na | 0, nf = na - n0, up = c.dorsiflexion * pace(W[w + 4]), down = c.plantarflexion * line(ANGLE.plantarflexion, foot) * pace(-W[w + 4]); for (let r = 0; r < 2; r++) { for (let q = 0; q < m; q++) { const N = L[q].ankle; col[q] = N ? N[n0 * 2 + r] * (1 - nf) + N[n0 * 2 + 2 + r] * nf : 0; } this._hinge(4 + r, m, r ? c.sole_in : up, r ? c.sole_out : down); } U[s * 6 + 2] = T[t + 4] > 0 ? T[t + 4] / up : -T[t + 4] / down;
      for (let i = 0; i < 6; i++) M[i] = T[t + i] * u; M[0] = a * u; M[3] = shin * u; share(R, M, A, price[s], 6, m); this._put(L, s);
    }
    for (let s = 0; s < 2; s++) { // arms
      const t = s * 11, d = s * 16, w = s * 10, L = this.arms, m = L.length, a = T[t + 6], b = T[t + 7], e = T[t + 8], n = sqrt(a * a + b * b + e * e), k = 1 / (n || 1), x = n ? a * k : -1, y = b * k, z = e * k, dx = D[d + 6], dy = D[d + 7], dz = D[d + 8], lift = acos(max(-1, min(1, -dy))) * DEG;
      // the direction the hand would push: forwards, back, away from the body or in for an arm that hangs, up, down, in or out for one that is raised
      const px = y * dz - z * dy, py = z * dx - x * dz, pz = x * dy - y * dx, turn = x * dx + y * dy + z * dz, sl = sqrt(dx * dx + dz * dz + 1e-6), gx = dx / sl, gz = dz / sl, rise = -(px * gx + pz * gz) * dy + py * sl, side = pz * gx - px * gz, raise = c.shoulder_raise * line(ANGLE.shoulder_raise, lift), v = smooth(8, 45, lift);
      const arm = pace(W[w + 5] * x + W[w + 6] * y + W[w + 7] * z) / sqrt((1 - v) * (part(pz, c.shoulder_raise * 1.3, c.shoulder_lower) + part(px, c.shoulder_side * 1.3, c.shoulder_lower) + part(py, c.shoulder_lower, c.shoulder_lower)) + v * (part(rise, raise, c.shoulder_lower) + part(side, c.shoulder_push, c.shoulder_open)) + part(turn, c.shoulder_turn, c.shoulder_turn)); U[s * 6 + 3] = n / arm;
      this._levers(s, lift, sl); for (let q = 0; q < m; q++) F[q] = L[q].near; this._ball(m, x, y, z, arm, 2 + s);
      for (let q = 0; q < m; q++) { F[q] = L[q].pull; col[q] = L[q].elbow || 0; } const shut = c.elbow_flexion * line(ANGLE.elbow_flexion, D[d + 9]) * pace(W[w + 8]), open = c.elbow_extension * pace(-W[w + 8]); this._hinge(3, m, shut, open); U[s * 6 + 4] = T[t + 9] > 0 ? T[t + 9] / shut : -T[t + 9] / open;
      for (let i = 0; i < 4; i++) M[i] = T[t + 6 + i] * u; share(R, M, A, price[2 + s], 4, m); this._put(L, s);
      // hand and forearm: bending the wrist (one that is bent far back lies in its ligaments, assumed), turning the palm, holding on
      const hand = (T[t + 10] > 0 ? T[t + 10] * (1 - .6 * smooth(40, 80, D[d + 10])) : T[t + 10]) / c.wrist, held = load[s] * G / c.grip; U[s * 6 + 5] = abs(hand); want[INNER + s] = hand > 0 ? sqrt(hand * hand + .36 * held * held) : .6 * held; want[OUTER + s] = hand < 0 ? sqrt(hand * hand + .36 * held * held) : .6 * held; /* what closes the fingers bends the hand too */ want[TWIST + s] = abs(D[d + 14]) * (1 - (1 - PALM) * smooth(0, .05 * this.mass * G, this.press[4 + s])) / c.forearm_turn;
      // shoulder blade: carries the arm, pushes it forwards, turns upwards under a raised arm and has to be held there (.1, assumed)
      const B = this.blade, bm = B.length, need = max(0, rise * v + sqrt(px * px + pz * pz) * (1 - v)); for (let q = 0; q < bm; q++) for (let i = 0; i < 3; i++) R[i * bm + q] = B[q].v[i]; M[0] = C[s * 3 + 1] / c.shoulder_up; M[1] = C[s * 3 + 2] / c.shoulder_forward; M[2] = .6 * need * U[s * 6 + 3] + .1 * smooth(60, 160, lift); share(R, M, A, price[6 + s], 3, bm, .02); this._put(B, s);
    }
    this._middle(this.trunk, 22, 20, 12, c.trunk_flexion, c.trunk_extension, c.trunk_side, c.trunk_turn, price[4]); this._middle(this.neck, 25, 23, 13, c.neck_flexion, c.neck_extension, c.neck_side, c.neck_turn, price[5]);
  }
  /** Back and neck: the muscles of both sides together. */
  _middle(L, t, w, o, fore, aft, side, turn, l) {
    const { torque: T, W, R, A, F, M, h, want } = this, m = L.length, a = T[t], b = T[t + 1], e = T[t + 2], n = sqrt(a * a + b * b + e * e), k = 1 / (n || 1), x = n ? a * k : -1, y = b * k, z = e * k, c = pace(W[w] * x + W[w + 1] * y + W[w + 2] * z) / sqrt(part(x, fore, aft) + part(y, side, side) + part(z, turn, turn)); this.use[o] = n / c;
    for (let q = 0; q < m; q++) { const v = L[q].v; F[q] = F[m + q] = v[0]; h[q * 3] = h[(m + q) * 3] = v[1]; for (let i = 1; i < 3; i++) { h[q * 3 + i] = v[i + 1]; h[(m + q) * 3 + i] = -v[i + 1]; } } this._ball(2 * m, x, y, z, c, o - 8); for (let i = 0; i < 3; i++) M[i] = T[t + i] / this.strong; share(R, M, A, l, 3, 2 * m); for (let q = 0; q < m; q++) { want[L[q].id] = A[q]; want[L[q].id + 1] = A[m + q]; }
  }
  /** Levers of the muscles about the shoulder in this pose, in the axes of the chest: the straight line from where they leave to where they arrive, but never nearer to the middle of the ball than they lie on it. The shoulder blade goes along with a third of what the arm is lifted beyond 30 degrees. */
  _levers(s, lift, sl) {
    const { arms: L, h, D, J: N, mats: J } = this, d = s * 16, g = s ? -1 : 1, c = J[N[3]], a = J[N[ARM0 + s * SIDE]], w = max(0, lift - 30) / 3 / DEG, co = cos(w), si = sin(w), kx = -D[d + 8] / sl, kz = D[d + 6] / sl;
    for (let q = 0; q < L.length; q++) {
      const { from: O, to: E, round, blade } = L[q]; if (!O) { h[q * 3] = h[q * 3 + 1] = h[q * 3 + 2] = 0; continue; } let ox = O[0], oy = O[1], oz = O[2]; if (blade) { const e = (kx * ox + kz * oz) * (1 - co), x = ox * co - kz * oy * si + kx * e, y = oy * co + (kz * ox - kx * oz) * si, z = oz * co + kx * oy * si + kz * e; ox = x; oy = y; oz = z; }
      const x = E[0] * g, y = E[1], z = E[2], X = a[0] * x + a[4] * y + a[8] * z, Y = a[1] * x + a[5] * y + a[9] * z, Z = a[2] * x + a[6] * y + a[10] * z, ex = (c[0] * X + c[1] * Y + c[2] * Z) * g, ey = c[4] * X + c[5] * Y + c[6] * Z, ez = c[8] * X + c[9] * Y + c[10] * Z;
      const nx = ey * oz - ez * oy, ny = ez * ox - ex * oz, nz = ex * oy - ey * ox, n = sqrt(nx * nx + ny * ny + nz * nz), l = sqrt((ox - ex) ** 2 + (oy - ey) ** 2 + (oz - ez) ** 2), far = n / l, lo = sqrt(ox * ox + oy * oy + oz * oz), le = sqrt(ex * ex + ey * ey + ez * ez), bent = min(1, n / (lo * le) / .3), k = (far + max(0, round - far) * bent) / (n + 1e-9); h[q * 3] = nx * k; h[q * 3 + 1] = ny * k; h[q * 3 + 2] = nz * k;
    }
  }
  /** From what would be needed to what the muscles do: tension on the other side, tone, their own speed; then the efforts that came with the movement. */
  _settle(dt, o, step, steps) {
    const { want, goal, est, kept, given, trend, now, tone, against: X, scale } = this, S = this.solved; even(want); for (let i = 0; i < X.length; i += 3) for (let s = 0; s < 2; s++) TMP2[X[i] + s] += X[i + 2] * min(1, want[X[i + 1] + s]);
    const rise = exp(-dt / RISE), fall = exp(-dt / FALL), soft = exp(-dt / EVEN), most = STEEP * dt; if (o.mix != null) this.fix = o.mix; else { const to = S ? 1 : 0, d = to === this.had ? dt / .2 : 0; this.fix = dt ? this.fix + max(-d, min(d, to - this.fix)) : to; }
    for (let i = 0; i < 100; i++) {
      let g = want[i] + TMP2[i]; TMP2[i] = 0; g = max(tone[i], g < 1 ? g : 1); if (!dt) est[i] = g; else { const up = g > est[i], q = (up ? RISE : FALL) * (g - goal[i]) / dt; est[i] = min(1, max(0, g - q + (est[i] - goal[i] + q) * (up ? rise : fall))); } goal[i] = g; // exact for a goal that moves evenly between two pictures
      if (S) { const b = S[i], c = given[i]; if (b < 0) kept[i] = -1; else if (!dt || c < 0 || kept[i] < 0 || !this.had) kept[i] = b; else { const T = dt * steps, k = trend[i] === trend[i] ? this.curve * ((b - c) / T - trend[i]) / 2 : 0, u = dt * step, w = u - dt, e = c + (b - c) * step / steps + k * u * (u - T), r = e - c - (b - c) * (step - 1) / steps - k * w * (w - T), q = EVEN * r / dt; /* along a bow, as the points go */ kept[i] = e - q + (kept[i] - e + r + q) * soft; } } const a = kept[i] >= 0 ? est[i] + (1 - (1 - kept[i]) ** scale - est[i]) * this.fix : est[i]; now[i] = dt ? now[i] + max(-most, min(most, a - now[i])) : a;
    }
  }
}
/** Puts efforts that came with a movement in their places. keys: groups of the movement (index.json), from: left and right of each, from `at` on. Groups it does not have become -1. */
export function spread(keys, from, at = 0, out = new Float32Array(100)) { out.fill(-1); for (let i = 0; i < keys.length; i++) { const g = INDEX[keys[i]]; if (g == null) continue; out[2 * g] = from[at + 2 * i]; out[2 * g + 1] = from[at + 2 * i + 1]; } return out; }
