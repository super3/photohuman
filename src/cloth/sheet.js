// The coarse sheet on which a top moves (assets/garments/<id>_sim.bin, made by tools/bake_garments.py --sheet): about 3,000 vertices, one layer of cloth.
// The garment that is drawn hangs on it: every garment vertex takes the smoothed movement of the sheet vertices around it.
import { unpack, fetchBytes, W } from '../core/human.js';
import { texture } from '../core/gl.js';
import { smooth } from '../core/math.js';
export const SW = 64, NEAR = 12;             // width of all per-sheet textures; sheet vertices that carry one garment vertex
const { hypot, min, max, abs } = Math;

export async function loadSheet(url, meta) {
  const a = unpack(meta, await fetchBytes(url)), n = meta.n, tri = Uint32Array.from(a.tri); return { n, tri, at: a.at, atWgt: a.atWgt, kind: a.kind, hold: a.hold, bend: a.bend, carry: carriers(n, tri, a.on, a.onWgt), next: neighbours(n, tri) };
}
/** Neighbours of every vertex: list `L` cut into pieces by `at`. */
function neighbours(n, T) {
  const S = Array.from({ length: n }, () => new Set()); for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) { const a = T[i + k], b = T[i + (k + 1) % 3]; S[a].add(b); S[b].add(a); }
  const at = new Uint32Array(n + 1), L = []; S.forEach((s, i) => { L.push(...s); at[i + 1] = L.length; }); return { at, L: Uint16Array.from(L) };
}
/** Which sheet vertices carry each garment vertex and how much. Plain interpolation inside the triangles would show their edges in light from the side, so the weights are those of a
 *  smooth surface over the sheet (Loop subdivision, two rounds, then straight inside the small triangles). Packed for the shader: vertex in the lower 12 bits, weight above. */
function carriers(n, tri, on, onWgt) {
  const M = 24; let T = tri, count = n, I = new Uint16Array(n * M), V = new Float32Array(n * M), C = new Uint8Array(n); for (let i = 0; i < n; i++) { I[i * M] = i; V[i * M] = C[i] = 1; }
  const sum = new Float32Array(n), list = new Uint16Array(256); let m = 0; const add = (row, w) => { if (w) for (let k = row * M, e = k + C[row]; k < e; k++) { const i = I[k]; if (!sum[i]) list[m++] = i; sum[i] += w * V[k]; } };
  /** Writes the collected weights as a row of at most `most` entries, largest first when some have to go. */
  const put = (J, X, o, most) => { let c = m; if (m > most) { const s = [...list.subarray(0, m)].sort((a, b) => sum[b] - sum[a]); let t = 0; for (let k = 0; k < most; k++) t += sum[s[k]]; for (let k = 0; k < m; k++) sum[s[k]] /= t; list.set(s); c = most; } for (let k = 0; k < c; k++) { J[o + k] = list[k]; X[o + k] = sum[list[k]]; } for (let k = 0; k < m; k++) sum[list[k]] = 0; m = 0; return c; };
  for (let round = 0; round < 2; round++) {
    const nt = T.length / 3, most = nt * 3 / 2 + count | 0, mid = new Uint32Array(T.length), E = new Uint32Array(most * 4), head = new Int32Array(count).fill(-1), chain = new Int32Array(most), ring = new Uint8Array(count), side = new Int32Array(count * 2).fill(-1); let ne = 0; // E: ends of an edge and the corners opposite (the last 0 = open edge, else + 1); ring: how many neighbours; side: the two neighbours along an open edge
    for (let i = 0; i < T.length; i++) { const t = i - i % 3, a = T[i], b = T[t + (i + 1) % 3], c = T[t + (i + 2) % 3], lo = min(a, b), hi = max(a, b); let e = head[lo]; while (e >= 0 && E[e * 4 + 1] !== hi) e = chain[e]; if (e < 0) { e = ne++; E[e * 4] = lo; E[e * 4 + 1] = hi; E[e * 4 + 2] = c; chain[e] = head[lo]; head[lo] = e; ring[a]++; ring[b]++; } else E[e * 4 + 3] = c + 1; mid[i] = e; }
    for (let e = 0; e < ne; e++) if (!E[e * 4 + 3]) for (const k of [0, 1]) { const p = E[e * 4 + k] * 2; side[p + (side[p] < 0 ? 0 : 1)] = E[e * 4 + 1 - k]; }
    const total = count + ne, I2 = new Uint16Array(total * M), V2 = new Float32Array(total * M), C2 = new Uint8Array(total), first = new Uint32Array(count + 1), near = new Uint32Array(ne * 2), fill = new Uint8Array(count); for (let v = 0; v < count; v++) first[v + 1] = first[v] + ring[v]; for (let e = 0; e < ne; e++) for (const k of [0, 1]) { const v = E[e * 4 + k]; near[first[v] + fill[v]++] = E[e * 4 + 1 - k]; }
    for (let v = 0; v < count; v++) { if (side[v * 2 + 1] >= 0) { add(v, .75); add(side[v * 2], .125); add(side[v * 2 + 1], .125); } else { const b = ring[v] > 3 ? .375 / ring[v] : .1875; add(v, 1 - ring[v] * b); for (let k = first[v]; k < first[v + 1]; k++) add(near[k], b); } C2[v] = put(I2, V2, v * M, M); }
    for (let e = 0; e < ne; e++) { const o = count + e, d = E[e * 4 + 3], w = d ? .375 : .5; add(E[e * 4], w); add(E[e * 4 + 1], w); if (d) { add(E[e * 4 + 2], .125); add(d - 1, .125); } C2[o] = put(I2, V2, o * M, M); }
    const N = new Uint32Array(nt * 12); for (let t = 0; t < nt; t++) { const [a, b, c] = T.subarray(t * 3, t * 3 + 3), p = count + mid[t * 3], q = count + mid[t * 3 + 1], r = count + mid[t * 3 + 2]; N.set([a, p, r, p, b, q, r, q, c, q, r, p], t * 12); }
    T = N; I = I2; V = V2; C = C2; count = total;
  }
  const g = on.length, out = new Uint32Array(g * NEAR), J = new Uint16Array(NEAR), X = new Float32Array(NEAR);
  for (let i = 0; i < g; i++) {
    let t = on[i]; if (t === 65535) continue; let a = onWgt[i * 2], b = onWgt[i * 2 + 1], c = max(0, 1 - a - b);
    for (let r = 0; r < 2; r++) if (a > .5) { t = t * 4; a = 2 * a - 1; b *= 2; c *= 2; } else if (b > .5) { t = t * 4 + 1; a *= 2; b = 2 * b - 1; c *= 2; } else if (c > .5) { t = t * 4 + 2; a *= 2; b *= 2; c = 2 * c - 1; } else { t = t * 4 + 3; a = 1 - 2 * a; b = 1 - 2 * b; c = 1 - 2 * c; }
    add(T[t * 3], a); add(T[t * 3 + 1], b); add(T[t * 3 + 2], c); const k = put(J, X, 0, NEAR); for (let q = 0; q < k; q++) out[i * NEAR + q] = (J[q] | Math.round(min(1, X[q]) * 1048575) << 12) >>> 0;
  }
  return out;
}
/** Texture of the carriers for the rows of the per-vertex textures that hold this garment: three texels per vertex, one below the other. */
export function carryTexture(gl, sheet, off, n) {
  const y0 = off >> 9, rows = (off + n - 1 >> 9) - y0 + 1, d = new Uint32Array(W * rows * 3 * 4); for (let i = 0; i < n; i++) { const v = off + i, x = v & 511, y = (v >> 9) - y0; for (let k = 0; k < 3; k++) d.set(sheet.carry.subarray(i * NEAR + k * 4, i * NEAR + k * 4 + 4), ((y + k * rows) * W + x) * 4); } return { ...texture(gl, W, rows * 3, 'RGBA32UI', d), y0, rows };
}
/** Shape of the sheet at rest on the present body: taken from the fitted garment itself, slightly evened out. */
export function restOf(sheet, rest, off) {
  const { n, at, atWgt, next } = sheet; let x = new Float32Array(n * 3), y = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = (off + at[i * 3 + k]) * 3, w = atWgt[i * 3 + k]; for (let c = 0; c < 3; c++) x[i * 3 + c] += w * rest[v + c]; }
  for (let r = 0; r < 2; r++) { for (let i = 0; i < n; i++) { const a = next.at[i], b = next.at[i + 1]; for (let c = 0; c < 3; c++) { let s = 0; for (let k = a; k < b; k++) s += x[next.L[k] * 3 + c]; y[i * 3 + c] = b > a + 4 ? .75 * x[i * 3 + c] + .25 * s / (b - a) : x[i * 3 + c]; } } [x, y] = [y, x]; } return x;
}
/** Joints and weights of the sheet vertices (I, F) and, evened out in the same way, of the garment vertices that hang on them (gI, gW, as bytes). In a creased armpit the weights of the garment go back and
 *  forth between trunk and arm from vertex to vertex, which shows as jagged edges once the arm is up. Along the cloth they are made to change slowly instead, except near the collar. */
export function skinOf(sheet, g, human) {
  const { n, at, atWgt, hold, next, carry } = sheet, used = [...new Set(g.skinIdx)], J = used.length, col = new Uint8Array(256), main = used.map(j => human.main[j]), turn = used.map(j => human.helpers[j - human.nJ]?.share || 0); used.forEach((j, c) => col[j] = c); let F = new Float32Array(n * J), E = new Float32Array(n * J); // one column for each joint that occurs
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = at[i * 3 + k] * 4; let t = 0; for (let c = 0; c < 4; c++) t += g.skinWgt[v + c]; for (let c = 0; c < 4; c++) F[i * J + col[g.skinIdx[v + c]]] += atWgt[i * 3 + k] * g.skinWgt[v + c] / (t || 1); }
  const free = i => 1 - smooth(.5, .9, hold[i]); for (let r = 0; r < 8; r++) { for (let i = 0; i < n; i++) { const a = next.at[i], b = next.at[i + 1], f = b > a ? .6 * free(i) : 0; for (let j = 0; j < J; j++) { let s = 0; if (f) for (let k = a; k < b; k++) s += F[next.L[k] * J + j]; E[i * J + j] = F[i * J + j] * (1 - f) + (f && f * s / (b - a)); } } [F, E] = [E, F]; }
  /** Keeps four joints. Where there are more, the one that hardly counts goes, or two become one that differ only in twist (nearly the rule of four() in tools/rig.py). */
  const q = new Float32Array(J), best = (s, put) => {
    const L = []; let t = 0; for (let j = 0; j < J; j++) if (s[j] > 1e-6) { q[j] = s[j]; L.push(j); } while (L.length > 4) { let d = 9, a = 0, b = 0; L.forEach((j, x) => { if (q[j] < d) { d = q[j]; a = b = x; } for (let y = 0; y < x; y++) if (main[L[y]] === main[j]) { const e = min(q[j], q[L[y]]) * abs(turn[j] - turn[L[y]]) / 10; if (e < d) { d = e; [a, b] = q[j] < q[L[y]] ? [x, y] : [y, x]; } } }); if (a !== b) q[L[b]] += q[L[a]]; L.splice(a, 1); }
    L.sort((a, b) => q[b] - q[a]); for (const j of L) t += q[j]; for (let c = 0; c < 4; c++) put(c, used[L[c] ?? L[0] ?? 0], c < L.length ? q[L[c]] / t : 0);
  }, I = new Uint8Array(n * 4), V = new Float32Array(n * 4), gI = Uint8Array.from(g.skinIdx), gW = Uint8Array.from(g.skinWgt), s = new Float32Array(J);
  for (let i = 0; i < n; i++) best(F.subarray(i * J, i * J + J), (c, j, w) => { I[i * 4 + c] = j; V[i * 4 + c] = w; });
  for (let v = 0; v < g.n; v++) {
    let t = 0, f = 0; s.fill(0); for (let k = 0; k < NEAR; k++) { const q = carry[v * NEAR + k], i = q & 4095, w = (q >>> 12) / 1048575; if (!w) continue; t += w; f += w * free(i); for (let j = 0; j < J; j++) s[j] += w * F[i * J + j]; } if (t < .5 || !f) continue;
    let u = 0; for (let c = 0; c < 4; c++) u += g.skinWgt[v * 4 + c]; for (let j = 0; j < J; j++) s[j] *= f / t; for (let c = 0; c < 4; c++) s[col[g.skinIdx[v * 4 + c]]] += (1 - f) * g.skinWgt[v * 4 + c] / (u || 1); best(s, (c, j, w) => { gI[v * 4 + c] = j; gW[v * 4 + c] = Math.round(w * 255); });
  }
  return { I, F: V, gI, gW };
}
/** Area that belongs to each vertex, m². */
export function areas({ n, tri }, x) { const A = new Float32Array(n), p = i => i * 3; for (let t = 0; t < tri.length; t += 3) { const a = p(tri[t]), b = p(tri[t + 1]), c = p(tri[t + 2]), u = [0, 1, 2].map(k => x[b + k] - x[a + k]), v = [0, 1, 2].map(k => x[c + k] - x[a + k]), s = hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 6; for (let k = 0; k < 3; k++) A[tri[t + k]] += s; } return A; }
