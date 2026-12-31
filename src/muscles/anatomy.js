// Bones and muscles in the body of whoever is on screen: reads assets/anatomy (CC BY-SA 4.0, see the licence there; this code is MIT), mirrors the left half, and moves everything into the present person.
// Pure: runs in the worker, on the page and in node. Whatever takes long is a generator, so the page can do it in slices; atOnce() runs one through.
//   const an = atOnce(decode(meta, bytes)), fit = new Fit(plain(human), an); atOnce(fit.bind()); atOnce(fit.run(state(human)))  -> an.rest, an.normal (3 numbers per vertex, standing)
// The shader then moves the vertices with the matrices of the body and those of stiff(), see src/muscles/body.js and assets/anatomy/FORMAT.md.
export const atOnce = it => { let s; while (!(s = it.next()).done); return s.value; };
/** Many servers do not compress .bin files, so the file itself is. A server that unpacks it on the way is fine as well. */
const unzip = async b => { const u = new Uint8Array(b); return u[0] === 31 && u[1] === 139 ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b; };
/** download: see core/gl.js. Gives [description, bytes]. */
export const fetchAnatomy = (url, download) => Promise.all([download(url + 'anatomy.json', r => r.json()), download(url + 'anatomy.bin.gz').then(unzip)]);
export function* decode(meta, buf) {
  const u8 = new Uint8Array(buf), n = meta.n, N = 2 * n, o = { meta, n: N, half: n };
  const get = (name, C) => { const a = meta.arrays[name], k = a.k, wide = a.bits === 16, r = new C(N * k), S = a.scale || 1; for (let c = 0; c < k; c++) { let at = a.off + c * n * (wide ? 2 : 1), v = 0; const add = a.add?.[c] || 0; for (let i = 0; i < n; i++, at++) { const z = wide ? u8[at] | u8[at + n] << 8 : u8[at]; v += z >>> 1 ^ -(z & 1); v = wide ? a.signed ? v << 16 >> 16 : v & 65535 : a.signed ? v << 24 >> 24 : v & 255; r[i * k + c] = v * S + add; } } r.copyWithin(n * k, 0, n * k); return r; };
  for (const [key, name, C] of [['base', 'pos', Float32Array], ['idx', 'idx', Uint8Array], ['wgt', 'wgt', Uint8Array], ['share', 'share', Uint8Array], ['v', 'v', Uint8Array], ['pq', 'pq', Float32Array], ['dir', 'dir', Int8Array], ['tint', 'tint', Uint8Array], ['ao', 'ao', Uint8Array]]) { o[key] = get(name, C); yield; }
  for (let i = n; i < N; i++) { o.base[i * 3] *= -1; for (let k = i * 4; k < i * 4 + 4; k++) o.idx[k] = meta.swap[o.idx[k]]; const x = o.dir[i * 2], y = o.dir[i * 2 + 1]; o.dir[i * 2] = -x; o.dir[i * 2 + 1] = y; }     // folded octahedron: turning x round turns only its first number round, also on the lower half
  yield;
  const T = meta.arrays.tri, m = T.n, tri = o.tri = new Uint32Array(m * 2); let top = 0; for (let i = 0; i < m; i++) { const c = u8[T.off + i] | u8[T.off + i + m] << 8; tri[i] = top - c; if (!c) top++; }
  for (let i = 0; i < m; i += 3) { tri[m + i] = tri[i + 2] + n; tri[m + i + 1] = tri[i + 1] + n; tri[m + i + 2] = tri[i] + n; }                     // the mirror image runs the other way round
  // per vertex: effort of which group (2 * group + 0 left / 1 right, 255 none), and of the muscle under it where it is a tendon sheet
  o.group = new Uint8Array(N).fill(255); o.under = new Uint8Array(N).fill(255); o.kind = new Uint8Array(N); const K = o.kinds = ['muscle', 'tendon', 'bone', 'cartilage', 'tooth'];
  for (const p of meta.parts) for (let h = 0; h < 2; h++) { const a = p.v[0] + h * n, b = a + p.v[1]; o.kind.fill(K.indexOf(p.kind), a, b); if (p.group >= 0) o.group.fill(p.group * 2 + h, a, b); if (p.under >= 0) o.under.fill(p.under * 2 + h, a, b); }
  // the two bones of the forearm are held at both ends, see stiff(): their points follow that alone; `ends`: those of the top (radius only: the ulna turns about the joint) and of the wrist
  o.ends = FOREARM.map((name, q) => { const p = meta.parts.find(p => p.name === name); if (!p) return null; const [a, m] = p.v, y = Array.from({ length: m }, (_, i) => a + i).sort((i, j) => o.base[i * 3 + 1] - o.base[j * 3 + 1]), few = m / 10 | 0; for (let h = 0; h < 2; h++) for (let i = a + h * n; i < a + h * n + m; i++) { o.idx.fill(0, i * 4, i * 4 + 4); o.wgt.fill(0, i * 4, i * 4 + 4); o.idx[i * 4] = 74 + q * 2 + h; o.wgt[i * 4] = 255; } return [q ? null : y.slice(-few), y.slice(0, few)]; });
  o.rest = o.base.slice(); o.normal = new Float32Array(N * 3); return o;
}
/** Index ranges of a layer (top, deep, bone, kept, join), [first, count]: left and right half. 'join' is what of 'kept' lies near the end of the skin that stays: not the bones of fingers, toes and what carries them, which know nothing of how far a hand is shut and would come out of it, and not the teeth. */
export const rangesOf = (an, layer) => {
  if (layer === 'join') return an.join ||= [0, an.tri.length / 2].flatMap(o => { const L = []; for (const p of an.meta.parts) { if (p.layer !== 'kept' || p.kind === 'tooth' || /phalanx|metacarp|metatars/i.test(p.name)) continue; const a = o + p.t[0] * 3, n = p.t[1] * 3, l = L[L.length - 1]; if (l && l[0] + l[1] === a) l[1] += n; else L.push([a, n]); } return L; });
  const [a, c] = an.meta.ranges[layer] || [0, 0]; return c ? [[a, c], [an.tri.length / 2 + a, c]] : [];
};
// ---- as the graphics chip wants it: textures ROW wide ----
export const ROW = 512;
/** What stays the same whatever the person: joints, weights, directions (from 0 = -1 to 254 = 1), and 12 bytes per vertex: place in its fibre in tenths of a millimetre (2 x 16 bit), way along the muscle, tendon, shade, -, muscle group, the one under it, kind, -. */
export function forChip(an) {
  const N = an.n, T = ROW * Math.ceil(N / ROW), pad = (C, a, k) => { const o = new C(T * k); o.set(a); return o; }, dir = new Uint8Array(T * 2), look = new ArrayBuffer(N * 12), d = new DataView(look); for (let i = 0; i < N * 2; i++) dir[i] = an.dir[i] + 127;
  for (let i = 0, o = 0; i < N; i++, o += 12) { d.setInt16(o, Math.round(an.pq[i * 2] * 1e4), true); d.setInt16(o + 2, Math.round(an.pq[i * 2 + 1] * 1e4), true); d.setUint8(o + 4, an.v[i]); d.setUint8(o + 5, an.tint[i]); d.setUint8(o + 6, an.ao[i]); d.setUint8(o + 8, an.group[i]); d.setUint8(o + 9, an.under[i]); d.setUint8(o + 10, an.kind[i]); }
  return { meta: an.meta, n: N, half: an.half, base: an.base, ends: an.ends, idx: pad(Uint8Array, an.idx, 4), wgt: pad(Uint8Array, an.wgt, 4), dir, look, tri: an.tri };
}
/** Places at rest with the normal in the fourth number, 12 bits each way of the folded octahedron. */
export function places(an) {
  const o = new Float32Array(ROW * Math.ceil(an.n / ROW) * 4), q = x => Math.round((x * .5 + .5) * 4095);
  for (let i = 0, k = 0; k < an.n * 3; i += 4, k += 3) { let x = an.normal[k], y = an.normal[k + 1]; const z = an.normal[k + 2], l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= l; y /= l; if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)]; o[i] = an.rest[k]; o[i + 1] = an.rest[k + 1]; o[i + 2] = an.rest[k + 2]; o[i + 3] = q(x) + 4096 * q(y); }
  return o;
}
const K = 8, R = 24, NEAR = .0035, FOREARM = ['radius', 'ulna'];
/** Bones that must not bend but do not simply follow one joint either: an.idx counts them behind the 70 joints and helpers. */
export const STIFF = [{ name: 'left_humerus', of: 'left_arm' }, { name: 'right_humerus', of: 'right_arm' }, { name: 'left_patella', of: 'left_leg' }, { name: 'right_patella', of: 'right_leg' }, ...FOREARM.flatMap(b => ['left', 'right'].map(s => ({ name: s + '_' + b, of: s + '_elbow' })))];
/** Their matrices for the present pose, 16 numbers each, column by column. Call after human.update() (it needs human.J) and give them to the shader behind uJ[70].
 *  The upper arm bone runs straight from the elbow to its socket on the shoulder blade. The arm's joint in the rig lies 27 mm below the real centre of the head of the bone, so a raised arm brings the two ends nearer to each other than the bone is long: it is drawn that much shorter (3 to 12 %), which nobody sees, instead of bent, which everybody does. seat: 1 = the head sits exactly in its socket, 0 = the bone stays with the flesh of the arm. Bones view .8, muscle view .2 (there the socket is covered, and a seated bone comes out through the deltoid).
 *  Radius and ulna run from the elbow to the wrist. When the hand turns over both ends at the wrist go with it, the radius turns about its own length as well, and the two cross.
 *  The kneecap glides over the end of the thigh bone, turns with half of the knee's bend and is drawn towards the joint the more the knee bends (18 mm at 115 degrees), because the skin over a bent knee loses that much. */
export function stiff(human, an, seat = .8, out = new Float32Array(STIFF.length * 16)) {
  const { J, joints: P, jointIndex: I, pose } = human, M = an.meta.stiff, put = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]], write = (o, R, from, to) => { for (let c = 0; c < 3; c++) { for (let r = 0; r < 3; r++) out[o + c * 4 + r] = R[r * 3 + c]; out[o + c * 4 + 3] = 0; } for (let r = 0; r < 3; r++) out[o + 12 + r] = to[r] - R[r * 3] * from[0] - R[r * 3 + 1] * from[1] - R[r * 3 + 2] * from[2]; out[o + 15] = 1; };
  /** A bone that turns as matrix A does, then by the smallest turn that brings it from the line P - Q (at rest) onto the line p - q, then gets that length. */
  const between = (o, A, P, Q, p, q) => {
    const u = Q.map((x, i) => x - P[i]), L = Math.hypot(...u), a = [0, 1, 2].map(r => (A[r] * u[0] + A[4 + r] * u[1] + A[8 + r] * u[2]) / L), b = q.map((x, i) => x - p[i]), l = Math.hypot(...b); for (let i = 0; i < 3; i++) { u[i] /= L; b[i] /= l; }
    const h = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2], f = 1 / (1 + d), S = [d + h[0] * h[0] * f, h[0] * h[1] * f - h[2], h[0] * h[2] * f + h[1], h[0] * h[1] * f + h[2], d + h[1] * h[1] * f, h[1] * h[2] * f - h[0], h[0] * h[2] * f - h[1], h[1] * h[2] * f + h[0], d + h[2] * h[2] * f], R = new Array(9), k = l / L - 1;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[r * 3 + c] = S[r * 3] * A[c * 4] + S[r * 3 + 1] * A[c * 4 + 1] + S[r * 3 + 2] * A[c * 4 + 2] + b[r] * k * u[c]; write(o, R, P, p);
  }, mid = (L, s) => { const m = [0, 0, 0]; for (const v of L) for (let k = 0; k < 3; k++) m[k] += an.rest[(v + s * an.half) * 3 + k] / L.length; return m; };
  for (let s = 0; s < 2; s++) {
    const side = s ? 'right' : 'left', A = J[I[side + '_arm']], S = J[I[side + '_shoulder']], e = I[side + '_elbow'] * 3, E = [P[e], P[e + 1], P[e + 2]], c = [s ? -M.head[0] : M.head[0], M.head[1], M.head[2]]; // rest: elbow, centre of the head (its place among the points of the sphere, moved with them into this person)
    for (const v of M.on) for (let k = 0; k < 3; k++) c[k] += (an.rest[(v + s * an.half) * 3 + k] - an.base[(v + s * an.half) * 3 + k]) / M.on.length;
    const e1 = put(A, ...E), c0 = put(A, ...c); between(s * 16, A, E, c, e1, put(S, ...c).map((x, i) => c0[i] + (x - c0[i]) * seat)); // elbow and socket
    { const F = J[I[side + '_elbow']], W = J[human.nJ + human.helpers.findIndex(h => h.of === I[side + '_elbow'] && h.share === 1)], w = I[side + '_hand'], H = J[w], z = put(W, P[w * 3], P[w * 3 + 1], P[w * 3 + 2]); let less = 1.5; for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) less -= W[k] * H[k] / 2; /* 1 - cosine of how far the hand is bent */ less = Math.min(1, less) * .35;
    an.ends.forEach((e, q) => { if (!e) return; const Q = mid(e[1], s), O = e[0] ? mid(e[0], s) : E, to = put(W, ...Q); if (q) for (let k = 0; k < 3; k++) to[k] += (z[k] - to[k]) * less; between((4 + q * 2 + s) * 16, q ? F : W, O, Q, put(F, ...O), to); }); } // the joint and the wrist, which turns with the hand but does not bend with it; the skin of a wrist that is bent far back lies closer, and the end of the ulna goes in with it
    const t = I[side + '_leg'], n = I[side + '_knee'] * 3, H = J[t], w = [pose[n], pose[n + 1], pose[n + 2]], g = Math.hypot(...w), z = M.patella[0] * g, C = Math.cos(z), D = Math.sin(z), x = g > 1e-6 ? w.map(v => v / g) : [1, 0, 0], T = 1 - C, G = [C + x[0] * x[0] * T, x[0] * x[1] * T - x[2] * D, x[0] * x[2] * T + x[1] * D, x[0] * x[1] * T + x[2] * D, C + x[1] * x[1] * T, x[1] * x[2] * T - x[0] * D, x[0] * x[2] * T - x[1] * D, x[1] * x[2] * T + x[0] * D, C + x[2] * x[2] * T], B = new Array(9), p = [P[n], P[n + 1], P[n + 2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) B[r * 3 + c] = H[r] * G[c] + H[4 + r] * G[3 + c] + H[8 + r] * G[6 + c]; const d = M.knee.map((v, i) => (i || !s ? v : -v) * M.patella[1] * g * g); write((2 + s) * 16, B, p, put(H, ...p)); for (let r = 0; r < 3; r++) out[(2 + s) * 16 + 12 + r] -= B[r * 3] * d[0] + B[r * 3 + 1] * d[1] + B[r * 3 + 2] * d[2];
  } return out;
}
/** What Fit needs of the human, as plain data that can be sent to a worker. */
export const plain = h => ({ a: Object.fromEntries(['joints', 'joints2', 'ring', 'skinIdx', 'skinWgt', 'mirror', 'bodyDelta', 'bodyJoint', 'bodyJoint2', 'mixIdx', 'mixDelta'].map(k => [k, h.a[k]])), template: h.template, fore: h.fore(), names: h.names, jointIndex: h.jointIndex, helpers: h.helpers.map(({ of }) => ({ of })), nBody: h.nBody, sliders: h.meta.bodySliders, mix: (h.meta.bodyMix || []).map(m => m.name) });
/** The person as they stand now. */
export const state = h => ({ rest: h.rest.slice(0, h.nBody * 3), joints: h.joints.slice(), amounts: h.meta.bodySliders.map(n => h.amount(n)), mixed: h.mixed() });
export class Fit {
  /** human: plain(). Then bind() once, and run(state()) for every new shape. */
  constructor(human, an) { this.h = human; this.an = an; }
  *bind() {
    const { h: human, an } = this, { a, template: B, fore } = human, I = human.jointIndex, J = human.names, H = this.H = Uint16Array.from(an.meta.handles), nh = H.length, touch = [], tb = Uint8Array.from(atob(an.meta.touch), c => c.charCodeAt(0));
    for (let i = 0; i < human.nBody; i++) if (tb[i >> 3] >> (i & 7) & 1) touch.push(i); yield;
    const next = this.next = new Int16Array(J.length).fill(-1), link = (x, y) => { if (x in I && y in I) next[I[x]] = I[y]; };
    for (const s of ['left', 'right']) { for (const [x, y] of [['leg', 'knee'], ['knee', 'foot'], ['foot', 'toe_base'], ['shoulder', 'arm'], ['arm', 'elbow'], ['elbow', 'hand'], ['hand', 'hand_middle_1']]) link(`${s}_${x}`, `${s}_${y}`); for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (const i of [1, 2]) link(`${s}_hand_${f}_${i}`, `${s}_hand_${f}_${i + 1}`); }
    ['hips', 'spine_1', 'spine_2', 'spine_3', 'neck', 'head'].forEach((x, i, q) => i < 5 && link(x, q[i + 1])); this.trunk = Uint8Array.from(J, n => /^(hips|spine_\d|neck|head|left_eye|right_eye)$/.test(n) ? 1 : 0);
    this.J0 = new Float32Array(J.length * 3); this.J0.set(a.joints); this.J0.set(a.joints2, 48); this.T = new Float32Array((70 + STIFF.length) * 12);
    this.N0 = this._normals(B); const N0 = this.N0; yield;
    // nearest means near and of the same limb (four more numbers, 5 cm between limb and trunk): where the hanging arm lies in the skin of the trunk, muscles of the trunk keep to the skin of the trunk
    const part = Int8Array.from([...J, ...human.helpers.map(h => J[h.of]), ...STIFF.map(b => b.of)], m => /^left_(arm|elbow|hand)/.test(m) ? 0 : /^left_(leg|knee|foot|toe)/.test(m) ? 1 : /^right_(arm|elbow|hand)/.test(m) ? 2 : /^right_(leg|knee|foot|toe)/.test(m) ? 3 : -1), limb = (n, idx, wgt) => { const L = new Float32Array(n * 4); for (let i = 0; i < n; i++) { let s = 0; for (let k = i * 4; k < i * 4 + 4; k++) s += wgt[k]; for (let k = i * 4; k < i * 4 + 4; k++) { const p = part[idx[k]]; if (p >= 0) L[i * 4 + p] += .05 * wgt[k] / s; } } return L; };
    const LB = limb(human.nBody, a.skinIdx, a.skinWgt), LA = limb(an.half, an.idx, an.wgt), LH = new Float32Array(nh * 4); yield;
    // every handle stands for the skin around it
    const G = grid(B, touch, .02, LB); this.hv = new Uint16Array(nh * R); this.hw = new Float32Array(nh * R); const x = new Float32Array(nh * 3), near = [new Uint16Array(R), new Float32Array(R)];
    for (let h = 0; h < nh; h++) { if (!(h & 15)) yield; const v = H[h], c = G(B[v * 3], B[v * 3 + 1], B[v * 3 + 2], R, near, .2, LB, v); let s = 0; for (let k = 0; k < R; k++) { const q = near[0][k], w = k < c && dot(N0, q, N0, v) > .4 ? Math.exp(-near[1][k] / 3.24e-4) : 0; this.hv[h * R + k] = q; this.hw[h * R + k] = w; s += w; } for (let k = 0; k < R; k++) { const w = this.hw[h * R + k] /= s, q = this.hv[h * R + k]; for (let i = 0; i < 3; i++) x[h * 3 + i] += w * B[q * 3 + i]; for (let i = 0; i < 4; i++) LH[h * 4 + i] += w * LB[q * 4 + i]; } }
    // every point hangs on its eight nearest handles (left half, then mirrored)
    const n = an.half, bi = this.bi = new Uint16Array(an.n * K), bw = this.bw = new Float32Array(an.n * K), P = an.base, at = new Map(Array.from(H, (v, i) => [v, i])), mir = Uint16Array.from(H, v => at.get(a.mirror[v])), hs = grid(x, Array.from(H, (_, i) => i), .04, LH), nn = [new Uint16Array(K + 1), new Float32Array(K + 1)];
    this.hn = new Uint16Array(nh * K); for (let h = 0; h < nh; h++) { if (!(h & 127)) yield; hs(x[h * 3], x[h * 3 + 1], x[h * 3 + 2], K + 1, nn, 2, LH, h); this.hn.set(nn[0].subarray(1), h * K); }      // the handles beside each handle
    this.nv = new Uint16Array(an.n * 4); this.nw = new Float32Array(an.n * 4); const n4 = [new Uint16Array(4), new Float32Array(4)], far = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!(i & 127)) yield; hs(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], K + 1, nn, 2, LA, i); const reach = Math.sqrt(nn[1][K]); let s = 0; for (let k = 0; k < K; k++) { const d = Math.sqrt(nn[1][k]), w = ((Math.max(0, 1 - d / reach) + .02) / (d + .004)) ** 2; bi[i * K + k] = nn[0][k]; bw[i * K + k] = w; s += w; } for (let k = 0; k < K; k++) { bw[i * K + k] /= s; bi[(n + i) * K + k] = mir[bi[i * K + k]]; bw[(n + i) * K + k] = bw[i * K + k]; }
      const c = G(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 4, n4, .07, LA, i); far[i] = c ? Math.hypot(P[i * 3] - B[n4[0][0] * 3], P[i * 3 + 1] - B[n4[0][0] * 3 + 1], P[i * 3 + 2] - B[n4[0][0] * 3 + 2]) : 9; s = 0; for (let k = 0; k < c; k++) { const w = 1 / (Math.sqrt(n4[1][k]) + 1e-4) ** 2; this.nw[i * 4 + k] = w; s += w; } for (let k = 0; k < c; k++) { const v = n4[0][k]; this.nw[i * 4 + k] /= s; this.nv[i * 4 + k] = v; this.nv[(n + i) * 4 + k] = a.mirror[v]; this.nw[(n + i) * 4 + k] = this.nw[i * 4 + k]; }   // deeper than 7 cm: never near the skin, no weights
    }
    yield; this.d0 = new Float32Array(an.n); for (let i = 0; i < an.n; i++) this.d0[i] = this.nw[i * 4] && this._even(N0, i) && far[i % n] < .07 ? this._depth(B, N0, P, i) : -9; for (let i = 0; i < an.n; i++) if (this.d0[i] < (far[i % n] > .02 ? .4 * far[i % n] : 0)) this.d0[i] = -9;      // -9: the nearest skin looks in different directions, lies more beside than above, or is too far away: nothing is pressed there
    // everybody's shoulders and arms are further forward than on the template the muscles were fitted to (human.js, fore()): muscles and bones go along with the skin around them, before anything else
    const S = this.B = B.slice(), F = new Float32Array(nh); this.P = an.base.slice(); for (let i = 0; i < human.nBody; i++) S[i * 3 + 2] += fore.skin[i]; fore.joints.forEach((d, j) => { this.J0[j * 3 + 2] += d; }); for (let k = 0; k < nh * R; k++) F[k / R | 0] += this.hw[k] * fore.skin[this.hv[k]]; for (let k = 0; k < an.n * K; k++) this.P[(k / K | 0) * 3 + 2] += bw[k] * F[bi[k]];
    // what each slider does to the skin beyond moving the bones
    this.fat = []; for (let s = 0; s < human.sliders.length; s++) { yield; const V = new Float32Array(B.length), Q = this.J0.slice(), o = s * human.nBody * 3; for (let i = 0; i < V.length; i++) V[i] = S[i] + a.bodyDelta[o + i]; for (let i = 0; i < 48; i++) Q[i] += a.bodyJoint[s * 48 + i]; for (let i = 48; i < Q.length; i++) Q[i] += a.bodyJoint2[s * (Q.length - 48) + i - 48]; this.fat.push(this._rest(V, Q)); }
    this.E = new Float32Array(nh * 3); this.d = new Float32Array(an.n); this.need = new Float32Array(human.nBody); this.more = new Float32Array(human.nBody); a.bodyDelta = a.bodyJoint = a.bodyJoint2 = null; // several MB that are not needed again
  }
  _normals(P) { const { a, nBody } = this.h, r = a.ring, N = new Float32Array(nBody * 3); for (let i = 0; i < nBody; i++) { const o = i * 3; let x = 0, y = 0, z = 0; for (let k = 0; k < 8; k++) { const p = r[i * 8 + k] * 3, q = r[i * 8 + (k + 1 & 7)] * 3, ax = P[p] - P[o], ay = P[p + 1] - P[o + 1], az = P[p + 2] - P[o + 2], bx = P[q] - P[o], by = P[q + 1] - P[o + 1], bz = P[q + 2] - P[o + 2]; x += ay * bz - az * by; y += az * bx - ax * bz; z += ax * by - ay * bx; } const l = Math.hypot(x, y, z) || 1; N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l; } return N; }
  _depth(P, N, x, i) { let d = 0; const a = x[i * 3], b = x[i * 3 + 1], c = x[i * 3 + 2]; for (let k = i * 4; k < i * 4 + 4; k++) { const w = this.nw[k]; if (!w) return k === i * 4 ? .07 : d; const v = this.nv[k] * 3; d += w * ((P[v] - a) * N[v] + (P[v + 1] - b) * N[v + 1] + (P[v + 2] - c) * N[v + 2]); } return d; }
  /** Does the skin nearest to point i look in one direction? */
  _even(N, i) { let q = 0, r = 0, s = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const w = this.nw[k], v = this.nv[k] * 3; q += w * N[v]; r += w * N[v + 1]; s += w * N[v + 2]; } return Math.hypot(q, r, s) >= .85; }
  /** Base body -> this person, both standing: 3 x 4 numbers for each joint and helper. */
  _segments(J1) {
    const { J0, T, next, trunk } = this, n = next.length;
    for (let j = 0; j < n; j++) {
      const c = next[j], o = j * 12; let m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      if (c >= 0) {
        const u = [0, 1, 2].map(i => J0[c * 3 + i] - J0[j * 3 + i]), v = [0, 1, 2].map(i => J1[c * 3 + i] - J1[j * 3 + i]);
        if (trunk[j]) m[4] = v[1] / u[1];
        else { const a = Math.hypot(...u), b = Math.hypot(...v), l = b / a, w = Math.sqrt(l); for (let i = 0; i < 3; i++) { u[i] /= a; v[i] /= b; } const h = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], co = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], f = 1 / (1 + co), r = [co + h[0] * h[0] * f, h[0] * h[1] * f - h[2], h[0] * h[2] * f + h[1], h[0] * h[1] * f + h[2], co + h[1] * h[1] * f, h[1] * h[2] * f - h[0], h[0] * h[2] * f - h[1], h[1] * h[2] * f + h[0], co + h[2] * h[2] * f]; m = r.map((x, i) => x * w + v[i / 3 | 0] * u[i % 3] * (l - w)); }
      }
      for (let r = 0; r < 3; r++) { T[o + r * 4] = m[r * 3]; T[o + r * 4 + 1] = m[r * 3 + 1]; T[o + r * 4 + 2] = m[r * 3 + 2]; T[o + r * 4 + 3] = J1[j * 3 + r] - m[r * 3] * J0[j * 3] - m[r * 3 + 1] * J0[j * 3 + 1] - m[r * 3 + 2] * J0[j * 3 + 2]; }
    }
    this.h.helpers.forEach((h, i) => T.copyWithin((n + i) * 12, h.of * 12, h.of * 12 + 12)); STIFF.forEach((b, i) => { const j = this.h.jointIndex[b.of] * 12; T.copyWithin((70 + i) * 12, j, j + 12); }); return T;
  }
  /** What the skin at the handles does beyond following the bones. */
  _rest(P, J1) {
    const T = this._segments(J1), { a } = this.h, { B } = this, nh = this.H.length, E = new Float32Array(nh * 3);
    for (let h = 0; h < nh; h++) for (let k = h * R; k < h * R + R; k++) { const w = this.hw[k]; if (!w) continue; const v = this.hv[k]; let s = 0; for (let c = 0; c < 4; c++) s += a.skinWgt[v * 4 + c]; for (let r = 0; r < 3; r++) { let q = 0; for (let c = 0; c < 4; c++) { const g = a.skinWgt[v * 4 + c]; if (g) { const o = a.skinIdx[v * 4 + c] * 12 + r * 4; q += g / s * (T[o] * B[v * 3] + T[o + 1] * B[v * 3 + 1] + T[o + 2] * B[v * 3 + 2] + T[o + 3]); } } E[h * 3 + r] += w * (P[v * 3 + r] - q); } }
    return E;
  }
  /** Moves everything into the person of `state`. Call when human.shapeVersion has changed. */
  *run({ rest: P, joints, amounts, mixed }) {
    const { h: H, an, E } = this, N = this._normals(P), nh = this.H.length, M = an.meta, x = an.rest, B = this.P; E.set(this._rest(P, joints)); const T = this.T; yield;
    H.sliders.forEach((n, s) => { const a = amounts[s]; if (!a) return; const D = this.fat[s], [out, inn] = M.give[n]; for (let k = 0; k < nh; k++) { const v = this.H[k] * 3, o = k * 3, g = 1 - (a * (D[o] * N[v] + D[o + 1] * N[v + 1] + D[o + 2] * N[v + 2]) > 0 ? out : inn); for (let i = 0; i < 3; i++) E[o + i] -= g * a * D[o + i]; } });
    const { mixIdx: I, mixDelta: D } = H.a; mixed.forEach((w, s) => { if (!w) return; const g = 1 - M.giveMix[H.mix[s]], full = new Float32Array(H.nBody); for (let i = 0; i < I.length; i++) full[I[i]] = w * D[s * I.length + i]; for (let k = 0; k < nh; k++) for (let q = k * R; q < k * R + R; q++) E[k * 3 + 2] -= g * this.hw[q] * full[this.hv[q]]; });
    for (let t = 0; t < 3; t++) { const Q = E.slice(); for (let i = 0; i < nh; i++) for (let r = 0; r < 3; r++) { let s = 0; for (let k = i * K; k < i * K + K; k++) s += Q[this.hn[k] * 3 + r]; E[i * 3 + r] = Q[i * 3 + r] / 2 + s / (2 * K); } }      // in creases neighbouring handles can move very differently; muscles must not tear there
    for (let i = 0; i < an.n; i++) {
      if (!(i & 8191)) yield; const o = i * 3, X = B[o], Y = B[o + 1], Z = B[o + 2], s = an.share[i] / 255; let e0 = 0, e1 = 0, e2 = 0; for (let k = i * K; k < i * K + K; k++) { const w = this.bw[k], q = this.bi[k] * 3; e0 += w * E[q]; e1 += w * E[q + 1]; e2 += w * E[q + 2]; }
      let a = 0, b = 0, c = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const w = an.wgt[k] / 255; if (!w) continue; const t = an.idx[k] * 12; a += w * (T[t] * X + T[t + 1] * Y + T[t + 2] * Z + T[t + 3]); b += w * (T[t + 4] * X + T[t + 5] * Y + T[t + 6] * Z + T[t + 7]); c += w * (T[t + 8] * X + T[t + 9] * Y + T[t + 10] * Z + T[t + 11]); }
      x[o] = a + s * e0; x[o + 1] = b + s * e1; x[o + 2] = c + s * e2;
    }
    const { nv, nw, need, more } = this, d0 = this.d0.map((d, i) => d < -1 || this._even(N, i) ? d : -9), ring = H.a.ring, d = this.d;
    for (let r = 0; r < 4; r++) {              // too near the skin: noted at the nearest skin vertex, evened out over the skin, and everything under that spot goes in together, less the deeper it lies
      yield; let any = false; need.fill(0); for (let i = 0; i < an.n; i++) { if (d0[i] < -1) continue; d[i] = this._depth(P, N, x, i); const v = Math.min(.05, Math.min(NEAR, d0[i]) - d[i]); if (v > need[nv[i * 4]]) { need[nv[i * 4]] = v; any = true; } }
      if (!any) break; yield; for (let k = 0; k < 8; k++) { for (let i = 0, o = 0; i < need.length; i++) { let s = 0; for (let e = o + 8; o < e; o++) s += need[ring[o]]; s = need[i] / 2 + s / 16; more[i] = k < 5 && s < need[i] ? need[i] : s; } need.set(more); } yield;
      for (let i = 0; i < an.n; i++) { if (d0[i] < -1) continue; let p = 0, a = 0, b = 0, c = 0; for (let k = i * 4; k < i * 4 + 4 && nw[k]; k++) { const w = nw[k], v = nv[k]; p += w * need[v]; a += w * N[v * 3]; b += w * N[v * 3 + 1]; c += w * N[v * 3 + 2]; } if (!p) continue; p *= Math.exp(-Math.max(0, d[i] - Math.max(0, Math.min(NEAR, d0[i]))) / .018) / (Math.hypot(a, b, c) || 1); x[i * 3] -= a * p; x[i * 3 + 1] -= b * p; x[i * 3 + 2] -= c * p; }
    }
    yield; this._ribs(); yield; this._shade();
  }
  /** Muscles that work get thicker (src/motion/flesh.js): every point of one goes along with the skin over it, less the deeper it lies, so that nothing comes through. g, l: for each skin vertex two muscles (2 x group + side) and how far they lift it. Gives the same for each point here: muscle, lift, muscle, lift. Bones stay. */
  *swell({ g, l }) {
    const { an, nv, nw } = this, o = new Uint8Array(an.n * 4), sum = new Float32Array(100), used = [];
    for (let i = 0; i < an.n; i++) {
      if (!(i & 8191)) yield; if (an.kind[i] > 1) continue; used.length = 0; for (let k = i * 4; k < i * 4 + 4 && nw[k]; k++) for (let e = nv[k] * 2, z = e + 2; e < z; e++) if (l[e]) { if (!sum[g[e]]) used.push(g[e]); sum[g[e]] += nw[k] * l[e]; }
      used.sort((a, b) => sum[b] - sum[a]); const less = used.length > 2 ? sum[used[2]] : 0; for (let k = 0; k < 2 && k < used.length; k++) { o[i * 4 + k * 2] = used[k]; o[i * 4 + k * 2 + 1] = (sum[used[k]] - less) * an.share[i] / 255; } for (const m of used) sum[m] = 0;
    } return o;
  }
  /** The shoulder blade lies on the ribs, not in them: where a narrow back has pushed it into them, the ribs and what lies between them give way, softly. */
  _ribs() {
    const { an } = this, x = an.rest, CELL = .004, GAP = .003, WIDE = .035, list = f => Uint32Array.from(an.meta.parts.flatMap(p => f(p.name) ? Array.from({ length: p.v[1] }, (_, i) => p.v[0] + i) : [])), [blade, ribs] = this.back ||= [list(n => n === 'scapula'), list(n => / rib$|l intercostal|costal cartilage/.test(n))];   // metres: grid over the blade | room between the two | how far around a rib gives way
    for (const o of [0, an.half]) {
      const at = i => x.subarray((i + o) * 3, (i + o) * 3 + 3), m = [0, 0, 0], C = new Float64Array(9), key = (u, v) => Math.round(u / CELL) * 1000 + Math.round(v / CELL), low = new Map(), deep = new Map(); for (const i of blade) for (let k = 0; k < 3; k++) m[k] += at(i)[k] / blade.length;
      for (const i of blade) { const d = at(i).map((v, k) => v - m[k]); for (let k = 0; k < 9; k++) C[k] += d[k / 3 | 0] * d[k % 3]; } const t = C[0] + C[4] + C[8]; let N = [o ? -.6 : .6, 0, -.8]; for (let k = 0; k < 60; k++) { N = N.map((v, r) => t * v - C[r * 3] * N[0] - C[r * 3 + 1] * N[1] - C[r * 3 + 2] * N[2]); const l = Math.hypot(...N); N = N.map(v => v / l); }   // where the blade faces: the direction in which it is thin
      const l = Math.hypot(N[0], N[2]), U = [N[2] / l, -N[0] / l], V = [-N[1] * N[0] / l, l, -N[1] * N[2] / l], on = p => [key(p[0] * U[0] + p[2] * U[1], p[0] * V[0] + p[1] * V[1] + p[2] * V[2]), p[0] * N[0] + p[1] * N[1] + p[2] * N[2]];
      for (const i of blade) { const [k, h] = on(at(i)); for (const e of [0, 1, -1, 1000, -1000, 1001, 999, -999, -1001]) low.set(k + e, Math.min(low.get(k + e) ?? 9, h)); }
      for (const i of ribs) { const p = at(i), [k, h] = on(p), d = h + GAP - (low.get(k) ?? 9); if (d > 0 && d < .035 && !(deep.get(k)?.[3] > d)) deep.set(k, [p[0], p[1], p[2], d]); }
      const need = [...deep.values()]; if (need.length) for (const i of ribs) { const p = at(i); let e = 0; for (const q of need) { const r = ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) / WIDE ** 2; if (r < 6) e = Math.max(e, q[3] * Math.exp(-r)); } for (let k = 0; k < 3; k++) p[k] -= N[k] * e; }
    }
  }
  /** Normals of bones and muscles; along the middle both halves share theirs. */
  _shade() {
    const { an } = this, { rest: x, normal: N, tri: t, half: n, base: B } = an; N.fill(0);
    for (let i = 0; i < t.length; i += 3) { const p = t[i] * 3, q = t[i + 1] * 3, r = t[i + 2] * 3, ax = x[q] - x[p], ay = x[q + 1] - x[p + 1], az = x[q + 2] - x[p + 2], bx = x[r] - x[p], by = x[r + 1] - x[p + 1], bz = x[r + 2] - x[p + 2], u = ay * bz - az * by, v = az * bx - ax * bz, w = ax * by - ay * bx; for (const k of [p, q, r]) { N[k] += u; N[k + 1] += v; N[k + 2] += w; } }
    for (let i = 0; i < n; i++) if (Math.abs(B[i * 3]) < 1e-6) for (let k = 0; k < 3; k++) N[i * 3 + k] = N[(n + i) * 3 + k] = N[i * 3 + k] + N[(n + i) * 3 + k];
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  }
}
/** Where the person keeps the skin when the muscles show: 255 at head, hands and feet, 0 elsewhere, soft edges. One number per skin vertex, the same for everybody. */
export function keepSkin(human) {
  const { a, template: B, jointIndex: I, names, nBody, meta } = human, K = new Uint8Array(nBody), s = (p, q, x) => { const t = Math.min(1, Math.max(0, (x - p) / (q - p))); return t * t * (3 - 2 * t); }, J = n => { const i = I[n]; return i < 48 / 3 ? a.joints.subarray(i * 3, i * 3 + 3) : a.joints2.subarray(i * 3 - 48, i * 3 - 45); };
  const all = [...names, ...human.helpers.map(h => names[h.of])], arms = ['left', 'right'].map(q => { const h = J(q + '_hand'), e = J(q + '_elbow'), l = Math.hypot(h[0] - e[0], h[1] - e[1], h[2] - e[2]); return { h, d: [0, 1, 2].map(i => (h[i] - e[i]) / l), of: all.map(n => n.startsWith(q + '_elbow') || n.startsWith(q + '_hand')) }; });
  // the edge follows the jaw: under the chin, up to the ear, along the hair. It is no line but a stretch of skin that gets thinner, further along some fibres than along others.
  const JAW = [[-.045, 1.51, .034], [-.01, 1.512, .03], [.012, 1.516, .02], [.036, 1.504, .013], [.07, 1.48, .01], [.085, 1.468, .008], [.1, 1.45, .006]], jaw = z => { let n = 1; while (n < JAW.length - 1 && JAW[n][0] < z) n++; const [a, b] = [JAW[n - 1], JAW[n]], t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0]))); return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
  const uneven = a => .4 * Math.sin(3 * a + 1) + .35 * Math.sin(8 * a + 2.3) + .25 * Math.sin(19 * a);   // round a neck, a wrist or an ankle, -1 to 1
  for (let i = 0; i < nBody; i++) {
    const x = B[i * 3], y = B[i * 3 + 1], z = B[i * 3 + 2]; let k = 0; if (Math.abs(x) < .13) { const [at, w] = jaw(z); k = s(-w, w, y - at - .22 * w * uneven(Math.atan2(x, z - .02))); }
    for (const { h, d, of } of arms) { let w = 0, t = 0; for (let c = i * 4; c < i * 4 + 4; c++) { t += a.skinWgt[c]; if (of[a.skinIdx[c]]) w += a.skinWgt[c]; } if (w > t / 2) k = Math.max(k, s(-.056, .022, (x - h[0]) * d[0] + (y - h[1]) * d[1] + (z - h[2]) * d[2] - .007 * uneven(Math.atan2(z - h[2], (x - h[0]) * d[1] - (y - h[1]) * d[0])))); }
    if (y < .2) { const f = J(x > 0 ? 'left_foot' : 'right_foot'); k = Math.max(k, 1 - s(.06, .172, y + .009 * uneven(Math.atan2(x - f[0], z - f[2])))); } K[i] = Math.round(255 * k);
  }
  return K;
}
const dot = (A, i, B, j) => A[i * 3] * B[j * 3] + A[i * 3 + 1] * B[j * 3 + 1] + A[i * 3 + 2] * B[j * 3 + 2];
/** The k nearest of some points, each with four more numbers L: (x, y, z, k, [numbers, squared distances], reach, more numbers Q, at i) -> how many were found. */
function grid(P, list, s, L) {
  const M = new Map(), key = (a, b, c) => (a + 512) * 1048576 + (b + 512) * 1024 + c + 512; for (const i of list) { const q = key(Math.floor(P[i * 3] / s), Math.floor(P[i * 3 + 1] / s), Math.floor(P[i * 3 + 2] / s)), l = M.get(q); l ? l.push(i) : M.set(q, [i]); }
  return (x, y, z, k, [I, D], reach, Q, at) => {
    const a = Math.floor(x / s), b = Math.floor(y / s), c = Math.floor(z / s), top = Math.ceil(reach / s); let n = 0;
    for (let r = 0; r <= top; r++) {
      if (n === k && D[k - 1] < ((r - 1) * s) ** 2) break;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let l = -r; l <= r; l += Math.abs(i) === r || Math.abs(j) === r ? 1 : 2 * r || 1) { const q = M.get(key(a + i, b + j, c + l)); if (q) for (const v of q) { const d = (P[v * 3] - x) ** 2 + (P[v * 3 + 1] - y) ** 2 + (P[v * 3 + 2] - z) ** 2 + (L[v * 4] - Q[at * 4]) ** 2 + (L[v * 4 + 1] - Q[at * 4 + 1]) ** 2 + (L[v * 4 + 2] - Q[at * 4 + 2]) ** 2 + (L[v * 4 + 3] - Q[at * 4 + 3]) ** 2; if (n === k && d >= D[k - 1]) continue; let e = n < k ? n++ : k - 1; while (e > 0 && D[e - 1] > d) { D[e] = D[e - 1]; I[e] = I[e - 1]; e--; } D[e] = d; I[e] = v; } }
    }
    return n;
  };
}
