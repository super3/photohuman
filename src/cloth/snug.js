// Clothes that fit like a second skin (tank top, sport shorts; made by tools/bake_snug.py). Every point is bound to a place on the skin and stands off it along one direction, so it goes wherever the skin goes,
// on every build and in every movement. How far it stands off is worked out here for each build: a sheet pulled tight round the body, mostly sideways, that rests on the skin where the body is round and spans
// the hollows between the breasts, down the back and between the buttocks.
import { least } from '../core/human.js';
import { qmul, qinv, qvec, vecq } from '../core/legs.js';
const UP = .35, BUST = 1.6, SOFT = 30, ROUNDS = 70, OVER = 1.6, FREE = [.015, .05], MATS = 70;   // pull along the body, compared with round it, and how much more below the breasts, where such a top does not cling; rounds that even out the directions; rounds of the sheet, and how far each goes past its aim; metres from a free edge between which weights are evened out

/** What clothes.js needs to know of such a garment besides what every garment has. a: the unpacked file, m: its description. The weights are those of the skin below: a change to the body's skeleton needs no new file. */
export function snug(a, m, human) {
  const n = m.n, k = m.main, { skinIdx: I, skinWgt: V } = human.a, base = Float32Array.from(a.pos, (x, i) => x + m.centre[i % 3]), wgt = Float32Array.from(a.bindWgt, x => x / 65535), mate = Float32Array.from(a.mateWgt, x => x / 65535), rims = []; for (let i = 0; i < a.rims.length;) { const l = a.rims[i++]; rims.push(a.rims.subarray(i, i += l)); }
  const up = Float32Array.from({ length: k }, (_, i) => { const y = base[i * 3 + 1], z = base[i * 3 + 2], at = Math.max(0, 1 - ((y - 1.165) / .085) ** 2) * Math.min(1, Math.max(0, z / .05)); return UP + BUST * at; });
  // neighbours of each point of the sheet with the pull of each; at a free edge only those along the edge
  const near = new Int32Array(k * 8).fill(-1), pull = new Float32Array(k * 8), edge = new Uint8Array(k), put = (i, L, f) => { let s = 0; L.forEach((j, c) => { near[i * 8 + c] = j; s += pull[i * 8 + c] = f(j); }); for (let c = 0; c < L.length; c++) pull[i * 8 + c] /= s; }; for (const r of rims) r.forEach((i, c) => { edge[i] = 1; put(i, [r[(c + 1) % r.length], r[(c + r.length - 1) % r.length]], () => 1); });
  for (let i = 0; i < k; i++) if (!edge[i]) put(i, [...new Set(a.ring.subarray(i * 8, i * 8 + 8))].filter(j => j < k && j !== i), j => { const q = [0, 1, 2].map(c => base[j * 3 + c] - base[i * 3 + c]), l = Math.hypot(...q) || 1e-6; return (up[i] + (1 - up[i]) * (1 - (q[1] / l) ** 2)) / l; });
  // weights: exactly those of the skin where one sees skin beside the cloth, further in evened out along the cloth
  let W = new Float32Array(k * MATS), Z = new Float32Array(k * MATS); for (let i = 0; i < k; i++) for (let c = 0; c < 3; c++) for (let q = 0, b = a.bindIdx[i * 4 + c] * 4; q < 4; q++) W[i * MATS + I[b + q]] += wgt[i * 4 + c] * V[b + q];
  const rim = rims.flatMap(r => [...r]), free = Float32Array.from({ length: k }, (_, i) => { let d = 1; for (const j of rim) d = Math.min(d, (base[i * 3] - base[j * 3]) ** 2 + (base[i * 3 + 1] - base[j * 3 + 1]) ** 2 + (base[i * 3 + 2] - base[j * 3 + 2]) ** 2); const t = Math.min(1, Math.max(0, (Math.sqrt(d) - FREE[0]) / (FREE[1] - FREE[0]))); return t * t * (3 - 2 * t) * .6; });
  const deep = Uint8Array.from({ length: k }, (_, i) => Math.hypot(base[i * 3] / .055, (base[i * 3 + 1] - .74) / .075) < 1);
  for (let r = 0; r < 40; r++) { Z.set(W); for (let i = 0; i < k; i++) { if (!free[i] || r >= 8 && !deep[i]) continue; let c = 0; while (c < 8 && near[i * 8 + c] >= 0) c++; for (let q = 0; q < MATS; q++) { let s = 0; for (let e = 0; e < c; e++) s += W[near[i * 8 + e] * MATS + q]; Z[i * MATS + q] += free[i] * (s / c - W[i * MATS + q]); } } [W, Z] = [Z, W]; }
  const skinIdx = new Uint8Array(n * 4), skinWgt = new Uint8Array(n * 4), row = new Float32Array(MATS); for (let i = 0; i < n; i++) {
    if (i < k) row.set(W.subarray(i * MATS, i * MATS + MATS)); else { row.fill(0); for (let c = 0, e = (i - k) * 3; c < 3; c++) for (let q = 0; q < MATS; q++) row[q] += mate[e + c] * W[a.mateIdx[e + c] * MATS + q]; }
    let s = 0; const top = [0, 1, 2, 3].map(() => { let b = 0; for (let q = 1; q < MATS; q++) if (row[q] > row[b]) b = q; const v = row[b]; row[b] = -1; s += Math.max(0, v); return [b, Math.max(0, v)]; }); let rest = 255; for (let c = 3; c >= 0; c--) { const v = c ? Math.round(top[c][1] / s * 255) : rest; rest -= v; skinIdx[i * 4 + c] = v ? top[c][0] : top[0][0]; skinWgt[i * 4 + c] = v; }
  }
  return { base, bindWgt: wgt, skinIdx, skinWgt, round: round(a, base, k), snug: { k, near, pull, edge, least: a.least, mateIdx: a.mateIdx, mate, turn: a.turn, h: null } };
}

const AROUND = .024;   // metres
/** Eight points round every drawn point, about AROUND away and every 45 degrees: by how far they are from it now and at rest the shader knows how much the cloth is pushed together or stretched there, and which way (KNIT in src/materials/cloth.js). Two numbers of 16 bits in each of four. */
function round({ ring: R, rGeo, mateIdx }, b, k) {
  const near = new Uint32Array(k * 4), L = [], seen = new Int32Array(k).fill(-1), best = new Int32Array(8), how = new Float32Array(8), P = i => [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]], less = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], unit = p => { const l = Math.hypot(...p) || 1; return p.map(x => x / l); };
  for (let i = 0; i < k; i++) {
    const o = P(i), r = Array.from(R.subarray(i * 8, i * 8 + 8), j => less(P(j), o)); let n = [0, 0, 0]; r.forEach((p, e) => { const c = cross(p, r[e + 1 & 7]); n = n.map((x, q) => x + c[q]); }); n = unit(n); const u = unit(cross([0, 1, 0], n)), v = cross(n, u); L.length = 0; L.push(i); seen[i] = i; best.fill(-1); how.fill(1e9);
    for (let q = 0; q < L.length; q++) for (let e = L[q] * 8; e < L[q] * 8 + 8; e++) { const j = R[e]; if (j >= k || seen[j] === i) continue; seen[j] = i; const d = less(P(j), o), l = Math.hypot(...d); if (l > AROUND * 1.7) continue; L.push(j); const x = dot(d, u), y = dot(d, v), m = Math.hypot(x, y) || 1; for (let c = 0; c < 8; c++) { const a = c * Math.PI / 4, f = (x / m * l - AROUND * Math.cos(a)) ** 2 + (y / m * l - AROUND * Math.sin(a)) ** 2; if (f < how[c]) { how[c] = f; best[c] = j; } } }
    for (let c = 0; c < 4; c++) near[i * 4 + c] = (best[c] | best[c + 4] << 16) >>> 0;
  }
  const o = new Uint32Array(rGeo.length * 4); rGeo.forEach((g, i) => { const v = (g < k ? g : mateIdx[(g - k) * 3]) * 4; for (let c = 0; c < 4; c++) o[i * 4 + c] = near[v + c]; }); return o;
}

/** Lays it on the body as it is built now. N: directions of the skin; low: trousers that are worn under it and are not of this kind. */
export function lay({ rest }, g, N, low) {
  const { k, near, pull, edge, least, mateIdx: B, mate, turn } = g.snug, n = g.n, I = g.bindIdx, W = g.bindWgt, S = g.snug.at ||= new Float32Array(n * 3), D = new Float32Array(n * 3), M = new Float32Array(n * 3), lo = new Float32Array(k), h = g.snug.h ||= least.slice(), o = g.off * 3;
  for (let i = 0; i < n; i++) {   // the place on the skin, round between its corners and not flat, and the way out there
    const q = i * 3, p = [0, 0, 0], d = [0, 0, 0]; for (let c = 0; c < 3; c++) { const w = W[i * 4 + c], v = I[i * 4 + c] * 3; for (let r = 0; r < 3; r++) { p[r] += w * rest[v + r]; d[r] += w * N[v + r]; } }
    const s = [0, 0, 0]; for (let c = 0; c < 3; c++) { const w = W[i * 4 + c], v = I[i * 4 + c] * 3, e = w * ((p[0] - rest[v]) * N[v] + (p[1] - rest[v + 1]) * N[v + 1] + (p[2] - rest[v + 2]) * N[v + 2]); for (let r = 0; r < 3; r++) s[r] -= e * N[v + r]; }
    const l = Math.hypot(...d) || 1; for (let r = 0; r < 3; r++) { S[q + r] = p[r] + .7 * s[r]; D[q + r] = M[q + r] = d[r] / l; }
  }
  for (let r = 0; r < SOFT; r++) for (let i = 0; i < k; i++) { let x = 0, y = 0, z = 0, c = 0; for (; c < 8 && near[i * 8 + c] >= 0; c++) { const j = near[i * 8 + c] * 3; x += M[j]; y += M[j + 1]; z += M[j + 2]; } const q = i * 3; M[q] += .6 * (x / c - M[q]); M[q + 1] += .6 * (y / c - M[q + 1]); M[q + 2] += .6 * (z / c - M[q + 2]); }
  for (let i = 0; i < k; i++) { const q = i * 3, l = Math.hypot(M[q], M[q + 1], M[q + 2]) || 1; let s = 0; for (let r = 0; r < 3; r++) s += (M[q + r] /= l) * D[q + r]; lo[i] = least[i] / Math.max(.35, s); }
  if (low) over(g, rest, low, S, M, lo); for (let i = 0; i < k; i++) h[i] = Math.max(lo[i], h[i]);
  for (let r = 0; r < ROUNDS; r++) for (let i = 0; i < k; i++) { let s = 0; const q = i * 3, a = M[q], b = M[q + 1], c = M[q + 2]; for (let e = i * 8, m = e + 8; e < m && near[e] >= 0; e++) { const j = near[e], v = j * 3, w = pull[e], f = h[j]; s += w * ((S[v] + M[v] * f - S[q]) * a + (S[v + 1] + M[v + 1] * f - S[q + 1]) * b + (S[v + 2] + M[v + 2] * f - S[q + 2]) * c); } h[i] = Math.max(lo[i], h[i] + (edge[i] ? 1 : OVER) * (s - h[i])); }
  for (let i = 0; i < n; i++) {   // what is turned in at an edge lies that much below the outside
    let f = h[i]; const q = i * 3; if (i >= k) { const e = (i - k) * 3; f = 0; let x = 0, y = 0, z = 0; for (let c = 0; c < 3; c++) { const j = B[e + c], w = mate[e + c]; f += w * h[j]; x += w * M[j * 3]; y += w * M[j * 3 + 1]; z += w * M[j * 3 + 2]; } const l = Math.hypot(x, y, z) || 1; M[q] = x / l; M[q + 1] = y / l; M[q + 2] = z / l; f = Math.max(2e-4, f * turn[(i - k) * 2] - turn[(i - k) * 2 + 1]); }
    for (let r = 0; r < 3; r++) rest[o + q + r] = S[q + r] + M[q + r] * f;
  }
}
/** Over trousers that stand off the skin: at least 1.5 mm outside of them, 6 at the hem, because they fold in their own way when a leg bends. */
function over(g, rest, low, S, M, lo) {
  const { k } = g.snug, C = .012, H = new Map(), key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512; for (let i = 0; i < low.n; i++) if (low.base[i * 3 + 1] > .84) { const v = (low.off + i) * 3, c = key(...[0, 1, 2].map(r => Math.floor(rest[v + r] / C))); if (H.has(c)) H.get(c).push(v); else H.set(c, [v]); }
  for (let i = 0; i < k; i++) { const y = g.base[i * 3 + 1]; if (y > 1.09) continue; const q = i * 3, air = .0015 + .0045 * Math.min(1, Math.max(0, (.96 - y) / .05)); for (let t = 0; t < .036; t += C) { const u = [0, 1, 2].map(r => Math.floor((S[q + r] + M[q + r] * t) / C)); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const v of H.get(key(u[0] + a, u[1] + b, u[2] + c)) || []) { const x = rest[v] - S[q], y = rest[v + 1] - S[q + 1], z = rest[v + 2] - S[q + 2], f = x * M[q] + y * M[q + 1] + z * M[q + 2]; if (f > 0 && f < .04 && x * x + y * y + z * z - f * f < 8e-5) lo[i] = Math.max(lo[i], f + air); } } }
  const { near } = g.snug, was = lo.slice(); for (let r = 0; r < 24; r++) for (let i = 0; i < k; i++) { let s = 0, c = 0; for (; c < 8 && near[i * 8 + c] >= 0; c++) s += lo[near[i * 8 + c]]; lo[i] = Math.max(was[i], s / c); }   // from the waistband up it goes over softly
}

const DEG = Math.PI / 180, TAKE = .10, STEP = .0025, MOST = .06, CELL = .008;   // metres below the edge over which cloth that slides is taken up | how finely and how far down its new place is looked for | grid
/** Both arms at one of the poses of assets/arms.json, collar bones along with them (Player._girdle). */
function raise(h, lift, plane) {
  h.pose.fill(0); h.root.fill(0); h.socket = 1; h.arms.forEach((A, k) => { const f = k ? -1 : 1, d = [f * Math.sin(lift) * Math.cos(plane), -Math.cos(lift), Math.sin(lift) * Math.sin(plane)], t = h.parents[A.at / 3] * 3, up = Math.min(.42, Math.max(0, lift - 30 * DEG) / 5), s = [0, -f * up * .5 * Math.max(0, d[2]), f * up]; h.pose.set(s, t); h.pose.set(vecq(qmul(qinv(qvec(s)), least(A.hang, d))), A.at); }); h._rig();
}
/** The cloth beside one armhole: its lower edge from back to front, the points below it, and its triangles seen from the side in a grid. */
function beside(g, f) {
  const { base: b, rGeo: R, idx: T } = g, { k, edge, near: N, mateIdx: B } = g.snug, near = i => b[i * 3] * f > .09 && b[i * 3 + 1] > 1.12 && b[i * 3 + 1] < 1.42, arc = [], all = [], grid = new Map(), tri = []; for (let i = 0; i < k; i++) if (near(i)) { all.push(i); if (edge[i] && (arc[0] == null || b[i * 3 + 1] < b[arc[0] * 3 + 1])) arc[0] = i; }
  const first = arc[0]; for (const d of [-1, 1]) for (let i = first; ;) { const n = [0, 1].map(c => N[i * 8 + c]).find(j => (b[j * 3 + 2] - b[i * 3 + 2]) * d > 1e-5); if (n == null || !near(n) || b[n * 3 + 1] > 1.40) break; d > 0 ? arc.push(n) : arc.unshift(n); i = n; }   // from the lowest point both ways, as long as it goes back or forwards
  for (let t = 0; t < T.length; t += 3) { const v = [R[T[t]], R[T[t + 1]], R[T[t + 2]]]; if (!v.every(i => i < k && near(i))) continue; const n = tri.push(v) - 1, y = v.map(i => b[i * 3 + 1]), z = v.map(i => b[i * 3 + 2]); for (let p = Math.floor(Math.min(...y) / CELL); p <= Math.max(...y) / CELL; p++) for (let q = Math.floor(Math.min(...z) / CELL); q <= Math.max(...z) / CELL; q++) { const c = p * 1024 + q; if (grid.has(c)) grid.get(c).push(n); else grid.set(c, [n]); } }
  const under = []; for (let i = k; i < g.n; i++) if ([0, 1, 2].every(c => near(B[(i - k) * 3 + c]))) under.push(i);
  /** Which three points of the cloth lie at this height and depth, and how much each counts. */
  const find = (y, z, o) => { for (const n of grid.get(Math.floor(y / CELL) * 1024 + Math.floor(z / CELL)) || []) { const [p, q, r] = tri[n], y0 = b[p * 3 + 1], z0 = b[p * 3 + 2], a = b[q * 3 + 1] - y0, c = b[q * 3 + 2] - z0, d = b[r * 3 + 1] - y0, e = b[r * 3 + 2] - z0, D = a * e - c * d, u = ((y - y0) * e - (z - z0) * d) / D, v = ((z - z0) * a - (y - y0) * c) / D; if (u > -1e-3 && v > -1e-3 && u + v < 1.001) { o[0] = p; o[1] = q; o[2] = r; o[3] = 1 - u - v; o[4] = u; o[5] = v; return true; } } return false; };
  return { arc, all, under, list: [...all, ...under], find };
}
/** The edge under a raised arm. Bound to the skin alone it goes up with the armpit and stands up in a point at the side seam. But it is a band pulled tight: here it slides down along the body until it runs straight from back to chest, and the cloth below is taken up over a hand's breadth. Worked out for this build and for every pose of the arms that has a layer (`layers`, made by src/core/bend.js; `m`: assets/arms.json), and added to that layer. */
export function slip(h, g, layers, m) {
  const { base: b, skinIdx: I, skinWgt: V, off } = g, { k, mateIdx: B, mate } = g.snug, { rest, J } = h, was = h.pose.slice(), at = [...h.root], seen = h.prevHead.slice(), on = h.socket, S = g.snug.sides ||= [1, -1].map(f => beside(g, f)), X = new Float32Array(g.n * 3), M = new Float32Array(g.n * 9), D = new Float32Array(k * 3), A = new Float64Array(12), t = [];
  for (let ring = 1; ring < m.lift.length; ring++) for (const [plane, a] of m.planes[ring - 1].entries()) {
    raise(h, m.lift[ring] * DEG, a * DEG); S.forEach(({ arc, all, under, list, find }, side) => {
      const L = layers.find(L => L.ring === ring && L.plane === plane && (L.leg === 'left') === !side); if (!L || arc.length < 5) return;
      const d0 = L.d, f0 = L.scale; for (const i of list) {
        const v = i * 3, u = (off + i) * 3, x = rest[u] + d0[v] * f0, y = rest[u + 1] + d0[v + 1] * f0, w = rest[u + 2] + d0[v + 2] * f0, o = i * 9; A.fill(0); let s = 0; for (let e = i * 4; e < i * 4 + 4; e++) { const q = V[e]; if (!q) continue; const j = J[I[e]]; s += q; for (let r = 0; r < 3; r++) { A[r] += q * j[r]; A[3 + r] += q * j[4 + r]; A[6 + r] += q * j[8 + r]; A[9 + r] += q * j[12 + r]; } }
        for (let r = 0; r < 12; r++) A[r] /= s; for (let r = 0; r < 3; r++) { X[v + r] = A[r] * x + A[3 + r] * y + A[6 + r] * w + A[9 + r]; M[o + r * 3] = A[r]; M[o + r * 3 + 1] = A[3 + r]; M[o + r * 3 + 2] = A[6 + r]; }
      }
      // the straight way: as high as the edge at most, and nowhere bent upwards
      const N = arc.length, y = arc.map(i => X[i * 3 + 1]), x = [0]; for (let i = 1; i < N; i++) x.push(x[i - 1] + Math.hypot(X[arc[i] * 3] - X[arc[i - 1] * 3], X[arc[i] * 3 + 2] - X[arc[i - 1] * 3 + 2]) + 1e-5); const low = []; for (let i = 0; i < N; i++) { while (low.length > 1) { const p = low[low.length - 2], q = low[low.length - 1]; if ((y[q] - y[p]) * (x[i] - x[p]) >= (y[i] - y[p]) * (x[q] - x[p])) low.pop(); else break; } low.push(i); }
      const way = new Float32Array(N); for (let e = 1; e < low.length; e++) for (let i = low[e - 1] + 1; i < low[e]; i++) { const p = low[e - 1], q = low[e], to = y[p] + (y[q] - y[p]) * (x[i] - x[p]) / (x[q] - x[p]), v = arc[i] * 3; let d = STEP, h0 = y[i]; for (; d < MOST; d += STEP) { if (!find(b[v + 1] - d, b[v + 2], t)) break; const h1 = X[t[0] * 3 + 1] * t[3] + X[t[1] * 3 + 1] * t[4] + X[t[2] * 3 + 1] * t[5]; if (h1 <= to) { d -= STEP * (to - h1) / Math.max(1e-6, h0 - h1); break; } h0 = h1; } way[i] = Math.max(0, Math.min(MOST, d)); }
      for (let r = 0; r < 4; r++) for (let i = 1, p = way[0]; i < N - 1; i++) { const q = way[i]; way[i] = (p + 2 * q + way[i + 1]) / 4; p = q; }
      const z = arc.map(i => b[i * 3 + 2]), e = new Float32Array(L.d.length), back = (i, x, y, z) => { const o = i * 9, a = M[o], b = M[o + 1], c = M[o + 2], d = M[o + 3], f = M[o + 4], g = M[o + 5], h = M[o + 6], j = M[o + 7], l = M[o + 8], A = f * l - g * j, B = g * h - d * l, C = d * j - f * h, s = a * A + b * B + c * C; if (s < .05) return; e[i * 3] += (A * x + (c * j - b * l) * y + (b * g - c * f) * z) / s; e[i * 3 + 1] += (B * x + (a * l - c * h) * y + (c * d - a * g) * z) / s; e[i * 3 + 2] += (C * x + (b * h - a * j) * y + (a * f - b * d) * z) / s; }; let far = 0; for (let i = 0; i < e.length; i++) e[i] = d0[i] * f0;
      D.fill(0); for (const i of all) { const v = i * 3, q = b[v + 2]; if (q <= z[0] || q >= z[N - 1]) continue; let n = 1; while (z[n] < q) n++; const u = (q - z[n - 1]) / (z[n] - z[n - 1] || 1), top = b[arc[n - 1] * 3 + 1] * (1 - u) + b[arc[n] * 3 + 1] * u, w = Math.min(1, Math.max(0, (top - b[v + 1]) / TAKE)), d = (way[n - 1] * (1 - u) + way[n] * u) * (1 - w * w * (3 - 2 * w)); if (d < 1e-4 || b[v + 1] > top + .002 /* the strap */ || !find(b[v + 1] - d, q, t)) continue; for (let c = 0; c < 3; c++) D[v + c] = X[t[0] * 3 + c] * t[3] + X[t[1] * 3 + c] * t[4] + X[t[2] * 3 + c] * t[5] - X[v + c]; back(i, D[v], D[v + 1], D[v + 2]); }
      for (const i of under) { const o = (i - k) * 3, d = [0, 0, 0]; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) d[r] += mate[o + c] * D[B[o + c] * 3 + r]; if (d[0] || d[1] || d[2]) back(i, ...d); }
      for (let i = 0; i < e.length; i++) { const q = Math.abs(e[i]); if (q > far) far = q; } L.scale = far / 32767; L.d = new Int16Array(e.length); for (let i = 0; i < e.length; i++) L.d[i] = Math.round(e[i] / L.scale);
    });
  }
  h.pose.set(was); at.forEach((q, r) => { h.root[r] = q; }); h.socket = on; h._rig(); h.prevHead.set(seen);
}
