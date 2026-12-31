// The stance of an exported person: finger joints that are fine enough to be seen from close by, and arms straight out to the sides with palms down (a T-pose), which other programs expect of a skeleton at rest.
// The app's body and clothes are made with hanging arms. Here every point is put where it has to be so that the skeleton, when it lowers the arms again, brings it back to exactly that shape.
import { fetchBytes } from '../core/human.js';
import { smooth } from '../core/math.js';
import { boneName, pack } from './rig.js';
const { sin, cos, max, min, PI } = Math, OUT = [[42, 14], [30, 8]] /* the thumb of a flat hand: degrees in front of the fingers and below them, up to its middle joint and from there on */, FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'], SPREAD = { index: 3, middle: 0, ring: -3, pinky: -8 } /* degrees away from the middle finger */, LIFT = 8.5; // degrees that a collarbone rises with the arm; the neutral stance lowered it by as much (CLAV in tools/bodykit.py)

/** Finger joints and which part of the hand each of them moves, from assets/fingers.bin (made by tools/finger_joints.py). */
export async function loadFingers(base) {
  const b = await fetchBytes(base + 'fingers.bin'), [n, m] = new Uint32Array(b, 0, 2); let o = 8; const take = (T, k) => { const a = new T(b, o, k); o += a.byteLength; return a; }; return { n, m, fitWgt: take(Float32Array, m * 16), fitIdx: take(Uint16Array, m * 16), at: take(Uint16Array, n), joint: take(Uint8Array, n * 4), weight: take(Uint8Array, n * 4) };
}
/** Puts them into the list of bones, in the current shape of H, in place of the finger joints the app moves by itself: those are made for hanging hands, and their knuckles sit too far out for a hand that is seen from close by. Gives share(v, I, W): hands the
 *  hand's part of the body's vertex v on to the fingers, joint numbers and weights (0..1) changed in place. Without a v (clothes) all of it stays with the hand. */
export function addFingers(H, bones, F) {
  const no = [], rest = v => [0, 1, 2].map(k => H.rest[v * 3 + k]); for (let j = 0; j < F.m; j++) {
    const at = [0, 0, 0]; for (let k = j * 16; k < j * 16 + 16; k++) rest(F.fitIdx[k]).forEach((x, c) => at[c] += x * F.fitWgt[k]); const side = j < F.m / 2 ? 'left' : 'right', i = j % 15, own = `${side}_hand_${FINGERS[i / 3 | 0]}_${i % 3 + 1}`; no[j] = bones.findIndex(b => b.own === own); if (no[j] >= 0) bones[no[j]].at = at; else no[j] = bones.push({ name: boneName(own), own, parent: i % 3 ? no[j - 1] : bones.findIndex(b => b.own === side + '_hand'), at }) - 1;
  }
  const place = new Map(), tip = Array.from({ length: F.m }, () => [0, 0, 0, 0, 0]); F.at.forEach((v, i) => place.set(v, i * 4));
  for (let pass = 0; pass < 2; pass++) F.at.forEach((v, i) => { // the end of each finger: the middle of the foremost 4 mm that follow its last joint
    const j = F.joint[i * 4]; if (j % 3 < 2 || F.weight[i * 4] < 200) return; const a = bones[no[j]].at, b = bones[no[j - 1]].at, p = rest(v), d = [0, 1, 2].reduce((s, k) => s + (p[k] - a[k]) * (a[k] - b[k]), 0) / Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), t = tip[j]; if (!pass) t[4] = max(t[4], d); else if (d > t[4] - .004) { for (let k = 0; k < 3; k++) t[k] += p[k]; t[3]++; }
  });
  for (let j = 2; j < F.m; j += 3) bones[no[j]].tip = tip[j].slice(0, 3).map(x => x / tip[j][3]);
  const hand = bones.map((b, j) => { const m = /^(.*_hand)(_|$)/.exec(b.own || ''); return m ? bones.findIndex(b => b.own === m[1]) : -1; });
  return (v, I, W) => {
    let k = -1; for (let q = 0; q < I.length; q++) { const h = hand[I[q]]; if (h < 0) continue; if (k < 0) { k = q; I[q] = h; } else { W[k] += W[q]; W[q] = 0; } } const o = place.get(v); if (k < 0 || o === undefined) return;
    for (let q = 0; q < 4; q++) { const w = F.weight[o + q] / 255; if (w) { I.push(no[F.joint[o + q]]); W.push(w); W[k] = max(0, W[k] - w); } }
  };
}

// 3 x 3 matrices, row by row
const times = (a, b) => a.map((_, i) => { const r = i - i % 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; }), turn = (m, v) => [0, 3, 6].map(r => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]), sub = (a, b) => a.map((x, k) => x - b[k]), unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const about = ([x, y, z], a) => { const s = sin(a), c = cos(a), t = 1 - c; return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]; }, ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** The shortest turn that takes direction a to direction b. */
const swing = (a, b) => { const x = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], s = Math.hypot(...x); return s < 1e-9 ? ONE : about(x.map(v => v / s), Math.atan2(s, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])); };

/** Raises the arms and straightens the fingers: changes `at` of the bones, and gives move(p), which takes the points and normals of a surface along (p: {P, N, idx, J, W, targets, cloth} as they go into the file, changed in place). */
export function raise(bones) {
  const find = n => bones.findIndex(b => b.own === n), was = bones.map(b => b.at.slice()), R = bones.map(() => ONE), set = bones.map(() => false);
  for (const [side, x] of [['left', 1], ['right', -1]]) {
    const n = t => find(`${side}_${t}`), out = [x, 0, 0], to = (a, b) => unit(sub(was[b], was[a])), put = (j, m) => { R[j] = m; set[j] = true; }, [S, A, E, D] = ['shoulder', 'arm', 'elbow', 'hand'].map(n); if ([S, A, E, D].includes(-1)) continue; const knuckle = n('hand_middle_1'), aim = (m, a, b, d = out) => times(swing(turn(m, to(a, b)), d), m);
    put(S, about([0, 0, 1], x * LIFT * PI / 180)); put(A, aim(R[S], A, E)); let fore = aim(R[A], E, D), hand = knuckle < 0 ? fore : aim(fore, D, knuckle);
    if (knuckle >= 0) { const w = turn(hand, sub(was[n('hand_pinky_1')], was[n('hand_index_1')])), roll = Math.atan2(w[1], -w[2]) * x; /* palms down: the knuckles lie level, with the index finger in front */ hand = times(about(out, roll), hand); fore = times(about(out, roll / 2), fore); } put(E, fore); put(D, hand);
    for (const f in SPREAD) { const j = n(`hand_${f}_1`); if (j < 0) continue; const a = SPREAD[f] * PI / 180, d = [x * cos(a), 0, sin(a)]; let m = hand; for (let k = 0; k < 3; k++) { m = times(swing(turn(m, unit(sub(k < 2 ? was[j + k + 1] : bones[j + 2].tip, was[j + k]))), d), m); put(j + k, m); } }
    const t = n('hand_thumb_1'); if (t >= 0) { let m = hand; for (let k = 0; k < 3; k++) { const [a, b] = OUT[min(k, 1)].map(v => v * PI / 180); m = times(swing(turn(m, unit(sub(k < 2 ? was[t + k + 1] : bones[t + 2].tip, was[t + k]))), [x * cos(a) * cos(b), -sin(b), sin(a) * cos(b)]), m); put(t + k, m); } }
  }
  bones.forEach((b, j) => { if (b.parent < 0) return; if (!set[j]) { R[j] = R[b.parent]; set[j] = set[b.parent]; } b.at = turn(R[b.parent], sub(was[j], was[b.parent])).map((v, k) => v + bones[b.parent].at[k]); }); // parents come first
  bones.forEach((b, j) => { if (b.tip) b.long = Math.hypot(...sub(b.tip, was[j])); });
  const back = bones.map((b, j) => { const m = R[j], r = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]], q = turn(r, b.at); return [...r, ...was[j].map((v, k) => v - q[k])]; }); // from the T-pose to hanging arms
  const there = bones.map((b, j) => { const q = turn(R[j], was[j]); return [...R[j], ...b.at.map((v, k) => v - q[k])]; }), trunk = bones.map((b, j) => !set[j] || /_shoulder$/.test(b.own)), tip = ['left', 'right'].map(s => was[find(s + '_arm')]?.[1] ?? 9), mix = (list, p, o, M) => { M.fill(0); for (let k = o; k < o + 4; k++) if (p.W[k]) { const b = list[p.J[k]], w = p.W[k] / 255; for (let c = 0; c < 12; c++) M[c] += b[c] * w; } };
  return p => {
    const { P, N, J, W } = p, n = P.length / 3, turned = new Map(), M = new Float64Array(12), F = new Float64Array(12), I = new Float64Array(9), before = p.targets ? null : facing(P, p.idx), slack = p.cloth && new Float32Array(n); for (let i = 0; i < n; i++) {
      let any = false, own = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (W[k]) { if (set[J[k]]) any = true; if (trunk[J[k]]) own += W[k] / 255; } if (!any) continue; mix(back, p, i * 4, M);
      const c0 = M[4] * M[8] - M[5] * M[7], c1 = M[5] * M[6] - M[3] * M[8], c2 = M[3] * M[7] - M[4] * M[6], d = 1 / (M[0] * c0 + M[1] * c1 + M[2] * c2); I.set([c0, M[2] * M[7] - M[1] * M[8], M[1] * M[5] - M[2] * M[4], c1, M[0] * M[8] - M[2] * M[6], M[2] * M[3] - M[0] * M[5], c2, M[1] * M[6] - M[0] * M[7], M[0] * M[4] - M[1] * M[3]]); for (let c = 0; c < 9; c++) I[c] *= d;
      // Under the arm the exact way back would blow the cloth up like a balloon. There it goes the straight way instead, which draws it from the side of the chest to the arm; with the arms down that place is out of sight.
      const o = i * 3, at = [P[o], P[o + 1], P[o + 2]], low = smooth(.03, -.05, at[1] - tip[at[0] > 0 ? 0 : 1]) * smooth(0, .12, own), exact = turn(I, [at[0] - M[9], at[1] - M[10], at[2] - M[11]]); let plain = exact; if (low) { mix(there, p, i * 4, F); plain = turn(F, at).map((v, k) => v + F[9 + k]); }
      const u = N[o], v = N[o + 1], w = N[o + 2]; for (let r = 0; r < 3; r++) P[o + r] = exact[r] + (plain[r] - exact[r]) * low; if (slack) slack[i] = low * smooth(0, .3, own) * smooth(0, .3, 1 - own); for (let r = 0; r < 3; r++) N[o + r] = M[r] * u + M[r + 3] * v + M[r + 6] * w; const l = 1 / (Math.hypot(N[o], N[o + 1], N[o + 2]) || 1); for (let r = 0; r < 3; r++) N[o + r] *= l; turned.set(i, [I.slice(), M.slice(0, 9), l]);
    }
    if (slack?.some(v => v)) even(P, p.idx, before.same, slack);
    if (before && turned.size) { const after = facing(P, p.idx, before.same); for (const [i, [, m, l]] of turned) { const a = before.of(i), b = after.of(i), o = i * 3; if (!a || !b) continue; const t = unit([0, 1, 2].map(r => m[r] * a[0] + m[r + 3] * a[1] + m[r + 6] * a[2])); N.set(unit(turn(swing(t, b), Array.from(N.subarray(o, o + 3)))), o); } } // normals follow the new surface: what the joints alone say is wrong where the cloth is drawn out
    for (const t of p.targets || []) t.at.forEach((i, k) => { const m = turned.get(i); if (!m) return; const o = k * 3, a = Array.from(t.P.subarray(o, o + 3)); t.P.set(turn(m[0], a), o); if (t.N) { const [u, v, w] = t.N.subarray(o, o + 3), q = m[1], l = m[2]; for (let r = 0; r < 3; r++) t.N[o + r] = (q[r] * u + q[r + 3] * v + q[r + 6] * w) * l; } });
  };
}
/** Pulls the folds of a hanging sleeve out of cloth that a raised arm stretches. slack: how much each point may give, 0..1. */
function even(P, idx, same, slack) {
  const n = slack.length, S = new Float64Array(n * 3), C = new Float64Array(n); for (let round = 0; round < 4; round++) {
    S.fill(0); C.fill(0); for (let i = 0; i < idx.length; i++) { const a = same[idx[i]], b = same[idx[i - i % 3 + (i + 1) % 3]]; for (const [u, v] of [[a, b], [b, a]]) if (slack[u]) { for (let k = 0; k < 3; k++) S[u * 3 + k] += P[v * 3 + k]; C[u]++; } }
    for (let u = 0; u < n; u++) if (C[u]) for (let k = 0; k < 3; k++) P[u * 3 + k] += (S[u * 3 + k] / C[u] - P[u * 3 + k]) * slack[u] * .6;
  }
  for (let i = 0; i < n; i++) if (slack[i]) for (let k = 0; k < 3; k++) P[i * 3 + k] = P[same[i] * 3 + k];
}
/** Which way the surface faces at every vertex: {of(i), same}. same: vertices in one place, which the cuts in a picture part, count as one. */
export function facing(P, idx, same) {
  if (!same) { const at = new Map(); same = Uint32Array.from({ length: P.length / 3 }, (_, i) => { const k = [0, 1, 2].map(c => Math.round(P[i * 3 + c] * 2e5)).join(); if (!at.has(k)) at.set(k, i); return at.get(k); }); }
  const S = new Float64Array(P.length); for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map(i => i * 3), u = [0, 1, 2].map(k => P[b + k] - P[a + k]), v = [0, 1, 2].map(k => P[c + k] - P[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (let q = 0; q < 3; q++) for (let k = 0; k < 3; k++) S[same[idx[t + q]] * 3 + k] += n[k]; }
  return { same, of: i => { const o = same[i] * 3, v = [S[o], S[o + 1], S[o + 2]]; return Math.hypot(...v) > 1e-14 ? unit(v) : null; } };
}

/** Joints and weights of a top with sleeves for wide movements. Below the shoulder the sleeve goes with the arm, the rest with the trunk, and they change over within a hand's breadth along the cloth around the seam between them. The app's own weights
 *  come from the nearest skin, which under a hanging arm is now the arm's, now the chest's. sheet: see cloth/sheet.js; k: {gI, gW} from skinOf(); at: the sheet's points at rest. */
export function sleeves(sheet, k, at, bones, count, near) {
  const { n, kind, next, carry } = sheet; if (!kind.some(v => v)) return k; const D = new Float32Array(n).fill(9), far = (i, j) => Math.hypot(at[i * 3] - at[j * 3], at[i * 3 + 1] - at[j * 3 + 1], at[i * 3 + 2] - at[j * 3 + 2]), list = [];
  for (let i = 0; i < n; i++) for (let q = next.at[i]; q < next.at[i + 1]; q++) { const j = next.L[q]; if (!kind[i] !== !kind[j]) { D[i] = Math.min(D[i], far(i, j) / 2); list.push(i); } }
  for (let h = 0; h < list.length; h++) { const i = list[h]; if (D[i] > .15) continue; for (let q = next.at[i]; q < next.at[i + 1]; q++) { const j = next.L[q], d = D[i] + far(i, j); if (!kind[i] === !kind[j] && d < D[j] - 1e-5) { D[j] = d; list.push(j); } } }
  const chest = bones.findIndex(b => b.own === 'spine_3'), arm = ['left_arm', 'right_arm'].map(o => bones.findIndex(b => b.own === o)), limb = bones.map(b => /_(arm|elbow|hand)/.test(b.own || '')), gI = k.gI.slice(), gW = k.gW.slice();
  for (let v = 0; v < count; v++) {
    let t = 0, d = 0, left = 0, high = 0; for (let q = 0; q < near; q++) { const c = carry[v * near + q], i = c & 4095, w = c >>> 12; if (!w) continue; t += w; d += w * (kind[i] ? D[i] : -D[i]); left += w * at[i * 3]; high += w * at[i * 3 + 1]; } if (!t) continue; d /= t; const I = [], w = [], sum = [0, 0]; for (let q = v * 4; q < v * 4 + 4; q++) if (gW[q]) { I.push(gI[q]); w.push(gW[q]); sum[limb[gI[q]] ? 1 : 0] += gW[q]; }
    const now = sum[1] / (sum[0] + sum[1]), low = smooth(-.01, -.09, high / t - bones[arm[left > 0 ? 0 : 1]].at[1]), a = Math.max(now + (smooth(-BAND, BAND, d) - now) * low, smooth(0, BAND * 1.1, d)); I.forEach((j, q) => w[q] *= limb[j] ? a / sum[1] : (1 - a) / sum[0]); if (!sum[1]) { I.push(arm[left > 0 ? 0 : 1]); w.push(a); } if (!sum[0]) { I.push(chest); w.push(1 - a); } pack(I, w, gI, gW, v);
  } return { gI, gW };
}
const BAND = .05;
/** Skin of the arms inside such sleeves goes with the arm too, or a raised arm would come through them; and deeper than a finger's breadth inside it makes room for the cloth, which lags a little behind the arm near the armpit.
 *  skin, tops: {P, N, J, W} as they go into the file, still with hanging arms; P, J and W of the skin are changed in place. */
export function inside(bones, skin, tops) {
  const C = .03, ROOM = .014, limb = bones.map(b => /_(arm|elbow|hand)/.test(b.own || '')), cells = new Map(), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512, cell = v => Math.floor(v / C), share = (c, i) => { let a = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (limb[c.J[k]]) a += c.W[k] / 255; return a; };
  const way = ['left', 'right'].map(s => { const [a, b] = ['_arm', '_elbow'].map(t => bones.find(b => b.own === s + t)?.at); return a && b ? unit(sub(b, a)) : [0, 0, 0]; });
  for (const c of tops) for (let i = 0; i < c.P.length / 3; i++) { if (share(c, i) < .5) continue; const k = key(...[0, 1, 2].map(k => cell(c.P[i * 3 + k]))); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([c, i * 3]); } if (!cells.size) return;
  for (let i = 0; i < skin.P.length / 3; i++) {
    const a = share(skin, i), to = smooth(.2, .7, a), o = i * 3; if (!a) continue; if (a < 1) { const I = [], w = []; for (let k = i * 4; k < i * 4 + 4; k++) if (skin.W[k]) { I.push(skin.J[k]); w.push(skin.W[k] * (limb[skin.J[k]] ? to / a : (1 - to) / (1 - a))); } pack(I, w, skin.J, skin.W, i); }
    const [x, y, z] = [0, 1, 2].map(k => cell(skin.P[o + k])); const [u, v, w] = way[skin.P[o] > 0 ? 0 : 1]; let best = C, hit = null, past = 0; for (let a = x - 1; a < x + 2; a++) for (let b = y - 1; b < y + 2; b++) for (let c = z - 1; c < z + 2; c++) for (const [t, q] of cells.get(key(a, b, c)) || []) { const e = t.P[q] - skin.P[o], f = t.P[q + 1] - skin.P[o + 1], g = t.P[q + 2] - skin.P[o + 2], d = Math.hypot(e, f, g); if (d < C) past = max(past, e * u + f * v + g * w); /* how far the sleeve goes on from here */ if (d < best && t.N[q] * skin.N[o] + t.N[q + 1] * skin.N[o + 1] + t.N[q + 2] * skin.N[o + 2] > .2) { best = d; hit = [t, q]; } }
    if (!hit) continue; const [t, q] = hit, room = [0, 1, 2].reduce((s, k) => s + (t.P[q + k] - skin.P[o + k]) * t.N[q + k], 0), need = ROOM * smooth(.006, .02, past); if (room < need && need) for (let k = 0; k < 3; k++) skin.P[o + k] -= t.N[q + k] * (need - room) * need / ROOM;
  }
}
