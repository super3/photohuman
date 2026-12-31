// Flesh while somebody moves: a muscle that works gets thicker and lifts the skin over it, and what is soft comes a moment later than its bone and goes a little further, with every step, when the body lands, starts or stops (docs/DESIGN.md, "Flesh").
// Flesh is plain numbers in, plain numbers out, and runs in node: 100 lifts and two offsets for each of 13 regions. Soft hands them to the skinning of human.js (FLESH in SKIN), which adds them in the rest pose, before the joints move a vertex.
// Loaded with the first movement. While nobody moves nothing of this runs, and the body is skinned as if this file did not exist.
import { W, SKIN } from '../core/human.js';
import { texture, freeTex, Program, FULL_VS, download } from '../core/gl.js';
import { MOST } from '../core/bend.js';
const { abs, exp, min, max, sqrt, hypot, floor, ceil, round, PI } = Math, clamp = (x, a, b) => min(b, max(a, x)), ease = x => (x = clamp(x, 0, 1), x * x * (3 - 2 * x));
export const GIVE = 1.1;   // how much everything soft gives: 1.2 = a fifth further than 1 everywhere, .75 = a quarter less, 0 = stiff; the rhythm stays the same. 1.1 was picked by eye from a film: a chest with about no support
const both = (name, o) => ['left', 'right'].map(s => ({ name: `${s}_${name}`, ...o, bone: o.bone.replace('*', s) })), plus = x => max(0, x), DOWN = [.5, 1, .35], ALONG = [.35, 1, .35];
/** One soft region hangs on one bone like a weight on a spring. soft: how much there is of it, 1 = an average amount, from the sliders of the body, the same sum for everybody: a flat firm chest hardly moves, whoever it belongs to. hz: swings a second of an average amount; twice as much is as heavy again on the same spring and swings slower and further. damp: 1 = nothing left to swing; what stretches it stiffens the brake as much as the spring, so a landing settles like a weight and does not spring back. bend: metres from rest at which the spring has become twice as stiff, so a run does not go six times as far as a walk. way: how much gives sideways, up and down, forwards. tied: TIED of its own; where a chest has little on it, that is muscle. late: LATE of its own; a foot that touches the ground jerks the shin more than flesh would show.
 *  wall: it lies on the trunk and slides along it. What pulls it off the wall makes it longer and narrower, what presses it on makes it flat and wide: it keeps its volume. tip: what is furthest from the wall is a second weight that hangs on the first, [its share of the weight of the first, its spring: how stiff compared with the first, bend]; it comes later and goes further. */
export const REGIONS = [
  ...both('chest', { wall: true, bone: 'spine_3', hz: 4.4, damp: .25, bend: .009, tip: [.8, 1.1, .007], tied: 1.6, way: [.5, 1, .6], soft: s => (22 + 27 * s('bust') + 8 * s('weight') + 5 * plus(s('weight')) - 16 * s('figure') - 6 * plus(s('muscle'))) / 46 }),
  { name: 'belly', wall: true, bone: 'spine_1', hz: 6.4, damp: .4, bend: .009, tip: [.6, 1.6, .006], way: [.5, 1, .8], soft: s => .35 + .55 * s('weight') + .25 * s('waist') - .3 * plus(s('muscle')) },
  ...both('buttock', { wall: true, bone: 'hips', hz: 8, damp: .4, bend: .009, tip: [.6, 1.6, .006], way: DOWN, soft: s => .6 + .4 * s('weight') + .25 * s('hips') - .1 * s('figure') - .3 * plus(s('muscle')) }),
  ...both('thigh', { bone: '*_leg', hz: 6.5, damp: .45, bend: .007, late: .025, way: ALONG, soft: s => .55 + .45 * s('weight') - .1 * s('figure') - .25 * plus(s('muscle')) }),
  ...both('calf', { bone: '*_knee', hz: 9, damp: .45, bend: .005, late: .03, way: ALONG, soft: s => .5 + .3 * s('weight') - .1 * s('figure') - .25 * plus(s('muscle')) }),
  ...both('arm', { bone: '*_arm', hz: 6, damp: .4, bend: .007, way: DOWN, soft: s => .4 + .5 * s('weight') + .3 * s('arms') - .1 * s('figure') - .4 * plus(s('muscle')) }),
  ...both('flank', { wall: true, bone: 'spine_1', hz: 5, damp: .4, bend: .008, way: DOWN, soft: s => .6 * s('weight') + .35 * s('waist') - .1 - .3 * plus(s('muscle')) })];
const ALL = REGIONS.length, TOP = 1, UNDER = .4, LOOSE = .25, TIED = 1.25, FIRM = .1, MUCH = 1.6, FAR = 2.5;   // a close-fitting top is a second spring beside that of the chest: alone it would swing so often a second; what people wear under a loose one holds that much of it, and lets the chest go that much further before it gets stiff; a little is tied to the bone more firmly than its weight tells (power of the amount); less than FIRM of an average amount is not felt as soft, more than MUCH is not counted; never further than this many times `bend`
const HEAVY = 9.81, UP = [-.85, .95], BACK = .6, RISE = [.008, .014], FLAT = .008, TAUT = 1.5;   // metres a second and second; how high an upper arm points when it begins to draw the chest up and when it draws most (-1 hangs, 0 level, 1 straight up), less this much of how far it points backwards, which draws nothing; metres a chest goes up then: skin and muscle alone, and more with an average amount on them; metres it gets flatter; how much stiffer it is then
const FINE = 1 / 240, LATE = .0187, FADE = [.2, .5];   // seconds of one step of the springs; by how much the push of the bone comes late: evened out over that time, less half a picture, which is late by itself, so that noise in the data trembles nowhere and every number of pictures a second gives the same; seconds in which all this comes in when somebody sets off, and goes when they stand again
const LAG = .08, TONE = .04, HALF = .2, UNIT = 2.5e-5, LEAST = 1e-5;   // seconds in which a muscle takes on its shape; effort of somebody who just stands, which the body at rest shows already; effort that brings a muscle to two thirds of its thickness: most of it comes early (Hodges and others 2003); metres one step of the file stands for; metres nobody sees
const JUMP = .04, FAST = 14, SHORT = 2e-3;   // a bone that comes further than this in a picture (metres, and metres a second) has not moved, it has been put somewhere else; seconds below which a picture does not count: the first of a photo
/** What this effort does to the thickness, 0 to 1. */
export const rise = e => e > TONE ? 1 - exp((TONE - e) / HALF) : 0;
/** o = a direction of the room as the joint m sees it. */
const seen = (m, x, y, z, o) => { for (let k = 0; k < 3; k++) o[k] = m[k * 4] * x + m[k * 4 + 1] * y + m[k * 4 + 2] * z; return o; };

export class Flesh {
  constructor(human) {
    this.lift = new Float32Array(100); this.soft = new Float32Array(ALL * 6); this.effort = new Float32Array(100); this.raised = [0, 0]; const three = () => [0, 0, 0], I = human.jointIndex;
    this.at = REGIONS.map(r => ({ r, j: I[r.bone], p: [0, 1, 0], n1: null, n2: null, last: three(), v: three(), a: three(), x: three(), u: three(), y: three(), w: three(), amount: 0 }));
    this.arms = ['left', 'right'].map((s, k) => { const j = I[s + '_arm'], l = human.a.axes.subarray(j * 9 + 6, j * 9 + 9), f = l[1] > 0 ? -1 : 1; return { j, hang: Array.from(l, x => f * x) }; }); this.trunk = I.spine_3; this.reset();
  }
  /** After every change of shape. `points`: the middle of each region at rest, three numbers each; `faces`: its skin seen as one flat piece, counted by the share, then the same counted by the square of the share: which way it faces, as long as it is large. */
  shape(human, points, faces) {
    const s = n => human.amount(n); this.at.forEach((a, i) => { for (let k = 0; k < 3; k++) a.p[k] = points[i * 3 + k]; const own = faces && a.r.wall, q = i * 3, r = (i + ALL) * 3; a.n1 = own ? faces.slice(q, q + 3) : null; a.n2 = own ? faces.slice(r, r + 3) : null; a.amount = a.r.soft(s) < FIRM / 2 ? 0 : clamp(a.r.soft(s), FIRM, MUCH); }); this.firm = clamp(1 + .25 * s('muscle') - .3 * max(0, s('weight')), .4, 1.25); this.reset();
  }
  /** The pose has been put somewhere else: everything is at rest there. */
  reset() { for (const a of this.at) { for (const k of ['x', 'u', 'y', 'w', 'a']) a[k].fill(0); a.seen = 0; } this.soft.fill(0); this.gate = 0; }
  /** How far the skin of region i with this share goes, metres. */
  go(i, share, o = [0, 0, 0]) { for (let k = 0; k < 3; k++) o[k] = share * (this.soft[i * 3 + k] + share * this.soft[(i + ALL) * 3 + k]); return o; }
  /** How far each arm draws its side of the chest up, 0 to 1: by where the upper arm points, seen from the trunk. */
  _arms(J) { const t = J[this.trunk], q = this._q ||= [0, 0, 0]; this.arms.forEach(({ j, hang: d }, k) => { const m = J[j]; seen(t, m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2], q); this.raised[k] = ease((q[1] + BACK * min(0, q[2]) - UP[0]) / (UP[1] - UP[0])); }); return this.raised; }
  /** One picture. J: matrices of the joints, dt: seconds of the movement, effort: 100 numbers (2 x group + 0 left, 1 right; what is not known counts as rest) or null, place: how far they have come over the floor, on: somebody moves (or it fades), still: muscles only, hold: how closely a top holds the chest, 0 to 1. Gives true while there is anything to see. */
  update(J, dt, effort, { place = null, on = true, still = false, hold = 0, life = 1 } = {}) {
    if (dt < SHORT) return this.any; const e = this.effort, q = 1 - exp(-dt / LAG); let most = 0; for (let g = 0; g < 100; g++) { e[g] += ((effort && effort[g] > 0 ? effort[g] : 0) - e[g]) * q; const l = this.lift[g] = rise(e[g]) * this.firm * life; if (l > most) most = l; } most *= 255 * UNIT; if (!effort && most < LEAST) { this.lift.fill(0); e.fill(0); most = 0; }
    this.gate = on ? min(1, this.gate + dt / FADE[0]) : max(0, this.gate - dt / FADE[1]); const G = still ? 0 : ease(this.gate) * life * GIVE, n = ceil(dt / FINE - .01), h = dt / n, arms = this._arms(J), S = this.soft, B = [0, 0, 0], now = [0, 0, 0], P = [0, 0, 0];
    this.at.forEach((s, i) => {
      const { r, p, last, v, a, x, u, y, w, n1, n2 } = s, m = J[s.j], o = i * 3, o2 = o + ALL * 3; let far = 0; for (let k = 0; k < 3; k++) { now[k] = m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k] + (place && k !== 1 ? place[k >> 1] : 0); far = max(far, abs(now[k] - last[k])); } if (s.seen && far > max(JUMP, FAST * dt)) { s.seen = 0; for (const q of [x, u, y, w, a]) q.fill(0); }
      for (let k = 0; k < 3; k++) { const f = (now[k] - last[k]) / dt; P[k] = s.seen > 1 ? (f - v[k]) / dt : 0; v[k] = s.seen ? f : 0; last[k] = now[k]; } if (s.seen < 2) s.seen++; const chest = i < 2, R = chest ? arms[i] : 0; if (!s.amount && !R || still) { for (const q of [x, u, y, w]) q.fill(0); S.fill(0, o, o + 3); S.fill(0, o2, o2 + 3); return; }
      // the push of the bone and the pull of the earth as the bone sees them; standing, it pulls down, which the body at rest shows already
      seen(m, -P[0], -P[1] - HEAVY, -P[2], B); B[1] += HEAVY; for (let k = 0; k < 3; k++) B[k] *= r.way[k];
      const A = s.amount || FIRM, w2 = (2 * PI * r.hz) ** 2 / A ** (r.tied || TIED), top = chest ? (2 * PI * TOP) ** 2 * (UNDER + (1 - UNDER) * hold) : 0, damp = 2 * r.damp / sqrt(w2 + top), near = 1 - exp(-h / max(.004, (r.late || LATE) - dt / 2)), wide = chest ? 1 + LOOSE * (1 - hold) : 1, [part, stiff, bend2] = r.tip || [0, 0, 1], taut = 1 + TAUT * R;
      const up = R * (RISE[0] + RISE[1] * min(1.2, s.amount)), side = (i ? -.2 : .2) * up, flat = R * R * FLAT * min(1.2, s.amount), b1 = (r.bend * wide) ** 2, b2 = (bend2 * wide) ** 2;
      for (let t = 0; t < n; t++) {
        const X = [x[0] - .6 * side, x[1] - .6 * up, x[2]], Y = [y[0] - .4 * side, y[1] - .4 * up, y[2] + flat], K1 = taut * w2 * (1 + (X[0] ** 2 + X[1] ** 2 + X[2] ** 2) / b1), K2 = taut * w2 * stiff * (1 + (Y[0] ** 2 + Y[1] ** 2 + Y[2] ** 2) / b2), Q1 = K1 + top, Q2 = (1 + part) * K2 + top;
        for (let k = 0; k < 3; k++) { a[k] += (B[k] - a[k]) * near; u[k] = (u[k] + h * (a[k] - Q1 * X[k] + part * K2 * Y[k])) / (1 + h * damp * Q1); if (part) { w[k] = (w[k] + h * (K1 * X[k] - Q2 * Y[k])) / (1 + h * damp * Q2); y[k] += h * w[k]; } x[k] += h * u[k]; }
      }
      const l = hypot(x[0], x[1] - .6 * up, x[2]), end = r.bend * wide * FAR; if (l > end) for (let k = 0; k < 3; k++) { const c = k === 1 ? .6 * up : 0; x[k] = c + (x[k] - c) * end / l; u[k] = 0; }
      for (let k = 0; k < 3; k++) { S[o + k] = x[k]; S[o2 + k] = part ? y[k] : 0; }
      if (n1) { // it slides along the wall as it is; how far the tip goes off the wall is made good round it: that comes in, by as much
        const l = hypot(n1[0], n1[2]), X = n1[0] / l, Z = n1[2] / l /* the way off the wall, level */, c = (X * n2[0] + Z * n2[2]) / l, d1 = x[0] * X + x[2] * Z, d2 = S[o2] * X + S[o2 + 2] * Z, flow = (x[0] - d1 * X) * n1[0] + x[1] * n1[1] + (x[2] - d1 * Z) * n1[2] + (S[o2] - d2 * X) * n2[0] + S[o2 + 1] * n2[1] + (S[o2 + 2] - d2 * Z) * n2[2], out = part ? (d1 + d2 + flow / l) / (1 - c) : 0, back = d1 + c * out + flow / l;
        S[o] -= back * X; S[o + 2] -= back * Z; S[o2] += (out - d2) * X; S[o2 + 2] += (out - d2) * Z;
      }
      for (let k = 0; k < 3; k++) { S[o + k] *= G; S[o2 + k] *= G; most = max(most, abs(S[o + k]), abs(S[o2 + k])); }
    }); return this.any = most > LEAST;
  }
}

// ---- which skin takes part ----
const PLACE = REGIONS.map(({ name }) => REGIONS.findIndex(r => r.name === name.replace(/^left|^right/, s => s === 'left' ? 'right' : 'left')));   // the region on the other side
/** assets/anatomy/flesh.bin (tools/motion/bake_flesh.py): for each vertex of the body two muscles with the lift each gives at full effort, in steps of the file, and two soft regions with their shares. */
export function decode(buf, human) {
  const { nBody: n, a: { base, mirror } } = human;
  const b = new Uint8Array(buf), h = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + 12)), k = h[3]; if (h[0] !== 2 || h[1] !== n || b.length !== 12 + 8 * k) throw new Error('flesh.bin is made for another body'); const o = { g: new Uint8Array(n * 2), l: new Uint8Array(n * 2), region: new Uint8Array(n * 2), share: new Uint8Array(n * 2) }, was = new Uint8Array(8);
  for (let v = 0, i = 0; v < n; v++) { const r = mirror[v], x = base[v * 3], y = base[r * 3]; if (!(x > y || x === y && v <= r)) continue; for (let c = 0; c < 8; c++) was[c] += b[12 + c * k + i]; i++; for (const w of r === v ? [v] : [v, r]) { const s = w === v ? 0 : 1; for (let c = 0; c < 2; c++) { const p = w * 2 + c, q = c * 2; if (was[q] < 255) { o.g[p] = was[q] ^ s; o.l[p] = was[q + 1]; } if (was[4 + q] < 255) { o.region[p] = s ? PLACE[was[4 + q]] : was[4 + q]; o.share[p] = was[5 + q]; } } } }
  return near(o, human);
}
/** The file was made for shoulders that stood further back (human.fore()). Where they press the skin in front of the armpits together, neighbours that are now close take part alike, or the smallest triangles would fold over. */
function near(o, h) {
  if (!h.fore) return o; const { nBody: n, a: { base: B, ring: R, mirror } } = h, G = h.fore().skin, close = new Set(), w = new Float64Array(n * 8), S = new Map(), get = (v, r) => S.get(v)?.[r] ?? (o.region[v * 2] === r ? o.share[v * 2] : 0) + (o.region[v * 2 + 1] === r ? o.share[v * 2 + 1] : 0);
  for (let v = 0; v < n; v++) { let less = 1; for (let k = v * 8; k < v * 8 + 8; k++) { const j = R[k], x = B[v * 3] - B[j * 3], y = B[v * 3 + 1] - B[j * 3 + 1], z = B[v * 3 + 2] - B[j * 3 + 2], l = x * x + y * y + z * z, m = x * x + y * y + (z + G[v] - G[j]) ** 2; if (l < 1e-12) continue; w[k] = 1 / Math.max(m, 1e-7); less = Math.min(less, m / l); } if (less < .7) close.add(v).add(mirror[v]); }
  for (let t = 0; t < 40; t++) for (const [v, a] of [...close].map(v => { let s = 0; const a = {}; for (let k = v * 8; k < v * 8 + 8; k++) s += w[k]; for (let c = v * 2; c < v * 2 + 2; c++) { const r = o.region[c]; if (r in a) continue; a[r] = 0; for (let k = v * 8; k < v * 8 + 8; k++) a[r] += w[k] / s * get(R[k], r); } return [v, a]; })) S.set(v, a);
  for (const v of close) for (let c = v * 2; c < v * 2 + 2; c++) if (o.share[c]) o.share[c] = Math.round((S.get(v)[o.region[c]] + get(mirror[v], o.region[mirror[v] * 2 + c % 2])) / 2); return o;
}
/** Which way each point of the body is lifted: straight out, evened out a little so that folds do not send neighbours apart. */
export function outwards({ nBody: n, a: { base: P, ring: R } }) {
  let N = new Float32Array(n * 3), M = new Float32Array(n * 3); const unit = (m, o, x, y, z) => { const l = hypot(x, y, z) || 1; m[o] = x / l; m[o + 1] = y / l; m[o + 2] = z / l; };
  for (let i = 0; i < n; i++) { const o = i * 3; let x = 0, y = 0, z = 0; for (let k = 0; k < 8; k++) { const p = R[i * 8 + k] * 3, q = R[i * 8 + (k + 1 & 7)] * 3, a = P[p] - P[o], b = P[p + 1] - P[o + 1], c = P[p + 2] - P[o + 2], d = P[q] - P[o], e = P[q + 1] - P[o + 1], f = P[q + 2] - P[o + 2]; x += b * f - c * e; y += c * d - a * f; z += a * e - b * d; } unit(N, o, x, y, z); }
  for (let t = 0; t < 3; t++) { for (let i = 0; i < n; i++) { let x = N[i * 3] * 4, y = N[i * 3 + 1] * 4, z = N[i * 3 + 2] * 4; for (let k = i * 8; k < i * 8 + 8; k++) { const o = R[k] * 3; x += N[o]; y += N[o + 1]; z += N[o + 2]; } unit(M, i * 3, x, y, z); } [N, M] = [M, N]; } return N;
}
/** For cloth that only lies near the skin: breasts slide up towards the collar when somebody leans on their hands or lands, by up to 3 cm, and come out where the cloth above them stays behind. So it goes along as much as the skin two centimetres further on does. */
function ahead(Q, H, R) {
  const n = H.length / 2, o = Uint8Array.from(H); for (let r = 0; r < 2; r++) { const was = o.slice(); for (let i = 0; i < n; i++) for (let c = i * 2; c < i * 2 + 2; c++) if (H[c] && Q[c] < 2) for (let k = i * 8; k < i * 8 + 8; k++) { const j = R[k] * 2; for (let e = j; e < j + 2; e++) if (Q[e] === Q[c]) o[c] = max(o[c], was[e]); } } return o;
}
/** What a garment takes over from the skin it is bound to: the two muscles that lift it most and the two soft regions, less the third, so that nothing jumps where two change places. Cloth that hangs further off than 20 mm goes along less, from 80 mm on not at all. hold: how closely it lies on and around the chest, 1 = everywhere within 3 mm, 0 = 10 mm off and more. */
export function covered({ g: G, l: L, region: Q, share: H }, N, P, { n, base, bindIdx: B, bindWgt: V, snug }, ring) {
  if (ring && !snug) H = ahead(Q, H, ring);
  const o = { g: new Uint8Array(n * 2), l: new Uint8Array(n * 2), region: new Uint8Array(n * 2), share: new Float32Array(n * 2), way: new Float32Array(n * 3), hold: 0 }, sum = new Float32Array(100), part = new Float32Array(REGIONS.length), used = [], order = REGIONS.map((_, i) => i); let chest = 0;
  for (let i = 0; i < n; i++) {
    used.length = 0; part.fill(0); let x = 0, y = 0, z = 0, a = base[i * 3], b = base[i * 3 + 1], c = base[i * 3 + 2];
    for (let k = i * 4; k < i * 4 + 4; k++) { const w = V[k], v = B[k]; if (!w) continue; a -= w * P[v * 3]; b -= w * P[v * 3 + 1]; c -= w * P[v * 3 + 2]; for (let e = v * 2; e < v * 2 + 2; e++) { part[Q[e]] += w * H[e]; if (L[e]) { if (!sum[G[e]]) used.push(G[e]); sum[G[e]] += w * L[e]; } } const t = w * (L[v * 2] + L[v * 2 + 1] + 1); x += t * N[v * 3]; y += t * N[v * 3 + 1]; z += t * N[v * 3 + 2]; }
    const l = hypot(x, y, z) || 1, off = (a * x + b * y + c * z) / l, f = clamp(1 - (off - .02) / .06, 0, 1); o.way[i * 3] = x / l; o.way[i * 3 + 1] = y / l; o.way[i * 3 + 2] = z / l; used.sort((p, q) => sum[q] - sum[p]); const less = used.length > 2 ? sum[used[2]] : 0; for (let k = 0; k < 2 && k < used.length; k++) { o.g[i * 2 + k] = used[k]; o.l[i * 2 + k] = round(f * (sum[used[k]] - less)); } for (const g of used) sum[g] = 0;
    order.sort((p, q) => part[q] - part[p] || p - q); for (let k = 0; k < 2; k++) { o.region[i * 2 + k] = order[k]; o.share[i * 2 + k] = f * (part[order[k]] - part[order[2]]); } if (part[0] + part[1] > 8) { chest++; o.hold += clamp(1 - (off - .003) / .007, 0, 1); }
  } o.hold /= chest || 1; return o;
}
/** Four numbers of 32 bits per vertex for the shader: direction (3 x 10 bits); muscle, lift, muscle, lift; region and share (/65535); the same for a second region. */
export function pack({ g, l, region, share }, way, n, out = new Uint32Array(n * 4), at = 0) { const q = x => round((x * .5 + .5) * 1023); for (let i = 0, o = at; i < n; i++, o += 4) { out[o] = q(way[i * 3]) | q(way[i * 3 + 1]) << 10 | q(way[i * 3 + 2]) << 20; out[o + 1] = (g[i * 2] | l[i * 2] << 8 | g[i * 2 + 1] << 16 | l[i * 2 + 1] << 24) >>> 0; for (let k = 0; k < 2; k++) out[o + 2 + k] = (region[i * 2 + k] | round(share[i * 2 + k] * 257) << 8) >>> 0; } return out; }

// ---- on the graphics chip ----
export class Soft {
  constructor(engine, data) {
    const h = this.h = engine.human, { gl } = h, n = h.nBody; this.e = engine; this.data = data; this.way = outwards(h); this.f = new Flesh(h); this.on = this.asked = false; /* somebody moves; a gesture of somebody who stands */ this.rate = 1; this.seen = -1; this.lift = new Float32Array(100); this.pSkin = new Program(gl, 'skinning of flesh', FULL_VS, SKIN, { FLESH: 1 });
    this.tex = texture(gl, W, 256, 'RGBA32UI', new Uint32Array(W * 256 * 4)); this._put(0, n, pack(data, this.way, n)); this.calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.mid = REGIONS.map((_, r) => { const o = []; for (let i = 0; i < n * 2; i++) if (data.region[i] === r && data.share[i] > 128) o.push(i >> 1); return o; });
  }
  /** The same for legs that have their corrections (src/core/bend.js), made when these are there. */
  get pBend() { return this._bend ||= new Program(this.h.gl, 'skinning of flesh at bent legs', FULL_VS, SKIN, { FLESH: 1, BEND: MOST }); }
  _put(off, n, src) { const { gl } = this.h, y0 = off >> 9, y1 = (off + n - 1) >> 9, d = new Uint32Array(W * (y1 - y0 + 1) * 4); d.set(src, (off - y0 * W) * 4); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, W, y1 - y0 + 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, d); }
  /** The middle of each region at rest and which way it faces: its skin, counted by the share, seen as one flat piece. What moves along that piece leaves the volume as it is. */
  _lie() {
    const { h, data: D } = this, P = h.rest, R = h.a.ring, out = new Float32Array(ALL * 6), mid = []; for (const L of this.mid) for (let k = 0; k < 3; k++) { let s = 0; for (const i of L) s += P[i * 3 + k]; mid.push(s / L.length); }
    for (let i = 0; i < h.nBody; i++) { if (!D.share[i * 2]) continue; let x = 0, y = 0, z = 0; for (let k = 0; k < 8; k++) { const o = i * 3, p = R[i * 8 + k] * 3, q = R[i * 8 + (k + 1 & 7)] * 3, a = P[p] - P[o], b = P[p + 1] - P[o + 1], c = P[p + 2] - P[o + 2], d = P[q] - P[o], e = P[q + 1] - P[o + 1], f = P[q + 2] - P[o + 2]; x += b * f - c * e; y += c * d - a * f; z += a * e - b * d; } for (let k = i * 2; k < i * 2 + 2; k++) for (let c = 0, w = D.share[k] / 255; c < 2; c++, w *= D.share[k] / 255) { const o = (D.region[k] + c * ALL) * 3; out[o] += w * x; out[o + 1] += w * y; out[o + 2] += w * z; } }
    this.f.shape(h, mid, out);
  }
  /** Another shape, other clothes. */
  _fit() {
    const { h, data: D } = this; if (this.seen !== h.shapeVersion) { this.seen = h.shapeVersion; this._lie(); }
    if (this.had?.length === h.extras.length && h.extras.every((g, i) => this.had[i] === g && this.at[i] === g.off)) return; this.had = [...h.extras]; this.at = h.extras.map(g => g.off); this.hold = 0;
    for (const g of h.extras) { const c = g.flesh ||= covered(D, this.way, h.template, g, h.a.ring); this.hold = max(this.hold, c.hold); this._put(g.off, g.n, pack(c, c.way, g.n)); }
  }
  /** Called by human.update() when the joints are in place. Gives what the skinning needs, or null: nobody moves. */
  frame(dt) {
    const { f, e } = this, on = this.on || this.asked; if (!on && !f.any) return this.U = null; this._fit(); const m = e.motion, life = e.acting?.life ?? 1; dt = min(dt, .1) * this.rate;
    f.update(this.h.J, dt, this.on ? e.muscles?.own || m?.effort : null, { place: m?.place, on, still: this.calm?.matches, hold: this.hold, life }); for (let g = 0; g < 100; g++) this.lift[g] = f.lift[g] * UNIT; if (this.h.bend) this.pBend; return this.U = { tFlesh: this.tex, uLift: this.lift, uSoft: f.soft };
  }
  reset() { this.f.reset(); this.f.lift.fill(0); this.f.effort.fill(0); this.f.any = false; }
  free() { freeTex(this.h.gl, this.tex); }
}
/** Many servers do not compress .bin files, so the file itself is; one that unpacks it on the way is fine as well. */
const plain = async b => { const a = new Uint8Array(b); return a[0] !== 31 || a[1] !== 139 ? b : new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
/** For src/motion.js: fetches the file and hangs it on the body. */
export async function open(engine) { const s = new Soft(engine, decode(await plain(await download(engine.base + 'anatomy/flesh.bin')), engine.human)); engine.human.flesh = s; return s; }
