// Names, skeleton and weights of an exported person: what other programs expect to find, made from what ours has. Follows the skeleton of src/core/human.js, so new joints and expressions come along by themselves.

/** Apple's 52 face shapes (ARKit, also used by most face tracking and avatar software) from our expressions. */
const both = (a, l) => [[l + 'Left', a.map(n => n + '_l')], [l + 'Right', a.map(n => n + '_r')]], ARKIT = Object.fromEntries([
  ...both(['brow_lowerer'], 'browDown'), ['browInnerUp', ['inner_brow_raiser_l', 'inner_brow_raiser_r']], ...both(['outer_brow_raiser'], 'browOuterUp'), ['cheekPuff', ['cheek_puff_l', 'cheek_puff_r']], ...both(['cheek_raiser'], 'cheekSquint'), ...both(['eyes_closed'], 'eyeBlink'), ...both(['eyes_look_down'], 'eyeLookDown'),
  ['eyeLookInLeft', ['eyes_look_right_l']], ['eyeLookInRight', ['eyes_look_left_r']], ['eyeLookOutLeft', ['eyes_look_left_l']], ['eyeLookOutRight', ['eyes_look_right_r']], ...both(['eyes_look_up'], 'eyeLookUp'), ...both(['lid_tightener'], 'eyeSquint'), ...both(['upper_lid_raiser'], 'eyeWide'),
  ['jawForward', ['jaw_thrust']], ['jawLeft', ['jaw_sideways_left']], ['jawRight', ['jaw_sideways_right']], ['jawOpen', ['jaw_drop']], ['mouthClose', ['lips_toward']], ...both(['dimpler'], 'mouthDimple'), ...both(['lip_corner_depressor'], 'mouthFrown'), ['mouthFunnel', ['lip_funneler_lb', 'lip_funneler_lt', 'lip_funneler_rb', 'lip_funneler_rt']], ['mouthLeft', ['mouth_left']], ['mouthRight', ['mouth_right']],
  ...both(['lower_lip_depressor'], 'mouthLowerDown'), ...both(['lip_pressor'], 'mouthPress'), ['mouthPucker', ['lip_pucker_l', 'lip_pucker_r']], ['mouthRollLower', ['lip_suck_lb', 'lip_suck_rb']], ['mouthRollUpper', ['lip_suck_lt', 'lip_suck_rt']], ['mouthShrugLower', ['chin_raiser_b']], ['mouthShrugUpper', ['chin_raiser_t']], ...both(['lip_corner_puller'], 'mouthSmile'), ...both(['lip_stretcher'], 'mouthStretch'), ...both(['upper_lip_raiser'], 'mouthUpperUp'), ...both(['nose_wrinkler'], 'noseSneer'), ['tongueOut', ['tongue_out']],
]);
/** The face shapes of the file: [{name, set: {expression: weight}}]. ARKit's names first, then each of ours that they lack or only know as part of a pair, under its own name. */
export function shapes(names) {
  const has = new Set(names), out = [], single = new Set(); for (const k in ARKIT) { const own = ARKIT[k].filter(n => has.has(n)); if (!own.length) continue; out.push({ name: k, set: Object.fromEntries(own.map(n => [n, 1])) }); if (own.length === 1) single.add(own[0]); }
  for (const n of names) if (!single.has(n)) out.push({ name: n, set: { [n]: 1 } }); return out;
}

// Names that Unity, Mixamo, Ready Player Me and most retargeting tools recognise.
const BONES = { hips: 'Hips', spine_1: 'Spine', spine_2: 'Spine1', spine_3: 'Spine2', leg: 'UpLeg', toe_base: 'ToeBase', neck: 'Neck', head: 'Head', eye: 'Eye', shoulder: 'Shoulder', arm: 'Arm', elbow: 'ForeArm', hand: 'Hand', wrist: 'Hand', upper_leg: 'UpLeg', hip: 'UpLeg', thigh: 'UpLeg', knee: 'Leg', shin: 'Leg', ankle: 'Foot', foot: 'Foot', toe: 'ToeBase', toes: 'ToeBase' };
const camel = s => s.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join('');
export function boneName(n) { const m = /^(left|right)_(.+)$|^(.+)_(l|r)$/.exec(n), side = m ? /^l/.test(m[1] || m[4]) ? 'Left' : 'Right' : '', k = m ? m[2] || m[3] : n; return side + (BONES[k] || camel(k)); }

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The skeleton in the current shape: {bones: [{name, own, parent, at}], weigh(i4, w4, x, y, z)}. A person without leg joints gets them here: hip, knee, ankle and ball of the foot, found from the
 *  body's own cross sections, and weigh() hands the pelvis's share of every point below on to them. */
export function skeleton(H) {
  const joints = H.names, { parents } = H, at = j => [H.joints[j * 3], H.joints[j * 3 + 1], H.joints[j * 3 + 2]], bones = joints.map((n, j) => ({ name: boneName(n), own: n, parent: parents[j], at: at(j) }));
  if (joints.some(n => /leg|knee|thigh|shin/.test(n))) return { bones, weigh: () => {}, added: false };
  const root = parents.indexOf(-1), R = bones[root].at, B = []; for (let i = H.nHead; i < H.nBody; i++) { const x = H.rest[i * 3], y = H.rest[i * 3 + 1], z = H.rest[i * 3 + 2]; if (y < R[1] && Math.abs(x) < .22 && !arm(H, i)) B.push([x, y, z]); }
  const cut = (y, d, side) => { let x0 = 9, x1 = -9, z0 = 9, z1 = -9; for (const p of B) if (Math.abs(p[1] - y) < d && p[0] * side > 0) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); } return x1 > x0 ? [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0] : null; };
  const T = H.template; let low = -1; for (let i = H.nHead; i < H.nBody; i++) if (Math.abs(T[i * 3]) < .006 && T[i * 3 + 1] > .6 && (low < 0 || T[i * 3 + 1] < T[low * 3 + 1])) low = i; const fork = low < 0 ? R[1] * .86 : H.rest[low * 3 + 1]; // where the legs part
  const k = R[1] / .897, legs = {}; for (const [side, name] of [[1, 'Left'], [-1, 'Right']]) {
    const thigh = cut(fork - .03 * k, .012, side), hip = [thigh[0] * .93, fork + .075 * k, R[2] - .002], ankleY = .075 * k, ankle = cut(ankleY, .012, side), kneeY = ankleY + (hip[1] - ankleY) * .5, knee = cut(kneeY, .012, side); let toe = -9, heel = 9; for (const p of B) if (p[1] < .06 && p[0] * side > 0) { toe = Math.max(toe, p[2]); heel = Math.min(heel, p[2]); } let fx = 0, fn = 0, sole = 9; const bz = heel + (toe - heel) * .72; for (const p of B) if (p[1] < .06 && p[0] * side > 0 && Math.abs(p[2] - bz) < .015) { fx += p[0]; fn++; sole = Math.min(sole, p[1]); }
    const n = bones.length; bones.push({ name: name + 'UpLeg', parent: root, at: hip }, { name: name + 'Leg', parent: n, at: [knee[0], kneeY, knee[1] + .004] }, { name: name + 'Foot', parent: n + 1, at: [ankle[0], ankleY, heel + (toe - heel) * .27] }, { name: name + 'ToeBase', parent: n + 2, at: [fn ? fx / fn : ankle[0], .022 * k + (H.drop && fn ? sole : 0) /* in shoes with a heel the front of the foot is lower than a bare foot */, bz] }); legs[side] = { n, hip, kneeY, ankleY, ankleZ: heel + (toe - heel) * .27, bz };
  }
  const share = (x, y, z, L, side) => { // how much of the pelvis's share goes to [thigh, shin, foot, toes] of one leg: the groin runs outwards and up
    const d = (L.hip[1] + (Math.abs(x) - L.hip[0] * side) * .75 - .015 - y) * .8, leg = smooth(-.075 * k, .06 * k, d), shin = smooth(.055 * k, -.055 * k, y - L.kneeY), foot = Math.max(smooth(.03 * k, -.025 * k, y - L.ankleY), smooth(.03, .07, z - L.ankleZ) * smooth(.14, .10, y)), toes = smooth(-.018, .018, z - L.bz) * smooth(.12, .09, y); return [leg * (1 - shin), leg * shin * (1 - foot), leg * shin * foot * (1 - toes), leg * shin * foot * toes];
  };
  return { bones, added: true, weigh(I, W, x, y, z, loose) { // joint numbers and weights (0..1) of one point, changed in place. loose: what hangs over both legs, as a shirt does; trousers part where the legs do
    let h = 0; for (let k = 0; k < I.length; k++) if (I[k] === root) h += W[k]; if (h < .002 || y > R[1] + .2) return; const near = loose ? Math.min(.055 * k + .3 * Math.max(0, fork - y), .12 * k) : .012 + (.055 * k - .012) * smooth(fork - .035 * k, fork + .005 * k, y), left = smooth(-near, near, x); /* the change from one leg to the other is soft above the fork, or a raised thigh would tear the front open */ let sum = 0;
    for (const side of [1, -1]) { const part = side > 0 ? left : 1 - left; if (part > 0) share(x, y, z, legs[side], side).forEach((s, j) => { s *= part; sum += s; if (s > .002) { I.push(legs[side].n + j); W.push(h * s); } }); } for (let k = 0; k < I.length; k++) if (I[k] === root) W[k] *= 1 - sum;
  } };
}
const arm = (H, i) => { for (let k = 0; k < 4; k++) if (H.a.skinWgt[i * 4 + k] > 25 && /shoulder|arm|elbow|hand|wrist|finger|thumb|index|middle|ring|little|pinky/.test(H.meta.joints[H.a.skinIdx[i * 4 + k]])) return true; return false; };
/** The four strongest joints as bytes that add up to 255, written at vertex v. */
export function pack(I, W, J, B, v) {
  const o = I.map((j, k) => [j, W[k]]), m = new Map(); for (const [j, w] of o) m.set(j, (m.get(j) || 0) + w); const L = [...m].filter(a => a[1] > .003).sort((a, b) => b[1] - a[1]).slice(0, 4); if (!L.length) L.push([I[0] || 0, 1]); const s = L.reduce((q, a) => q + a[1], 0); let left = 255;
  L.forEach(([j, w], k) => { const b = k ? Math.min(left, Math.round(w / s * 255)) : 0; J[v * 4 + k] = b || !k ? j : 0; B[v * 4 + k] = b; left -= b; }); B[v * 4] = left; for (let k = L.length; k < 4; k++) J[v * 4 + k] = B[v * 4 + k] = 0;
}
