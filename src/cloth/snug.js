// Clothes that fit like a second skin (tank top, sport shorts; made by tools/bake_snug.py). Every point is bound to a place on the skin and stands off it along one direction, so it goes wherever the skin goes,
// on every build and in every movement. How far it stands off is worked out here for each build: a sheet pulled tight round the body, mostly sideways, that rests on the skin where the body is round and spans
// the hollows between the breasts, down the back and between the buttocks.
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
  return { base, bindWgt: wgt, skinIdx, skinWgt, snug: { k, near, pull, edge, least: a.least, mateIdx: a.mateIdx, mate, turn: a.turn, h: null } };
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
