// The hands of an exported person. The app only ever shows them hanging down with loose fingers; in a file they are seen from close by and bent into every shape, which takes fuller fingers and a finer surface.
import { smooth } from '../core/math.js';
import { facing } from './stance.js';
const { hypot, max, min } = Math, sub = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l); };
// How much is added to a finger, across and from back to palm: at the knuckle, between, at the middle joint, between, at the last joint, between, and at the tip. The body model's fingers run to a point; measured hands
// keep about nine tenths of the width of the middle joint up to the nail, and are slimmer between the joints. Its thumb is as thick in the middle as at the joints, which looks swollen
const FINGER = { wide: [.02, .02, .12, .06, .13, .12, .15], deep: [0, 0, .04, .01, .05, .04, .07] }, THUMB = { wide: [0, -.02, -.02, -.14, -.03, -.08, -.02], deep: [0, -.02, -.03, -.13, -.10, -.17, -.09] };

/** Makes the fingers of the raised, flat hands fuller. bones: see rig.js, with raised arms; p: {P, N, J, W}, changed in place. */
export function fuller(bones, p) {
  const { P, N, J, W } = p, chain = new Map(); bones.forEach((b, j) => { const m = /_hand_(\w+)_1$/.exec(b.own || ''); if (!m) return; const at = [0, 1, 2].map(k => bones[j + k].at), l = (bones[j + 2].long || .02) / hypot(...sub(at[2], at[1])); chain.set(j, { at: [...at, at[2].map((x, k) => x + (x - at[1][k]) * l)], thumb: m[1] === 'thumb' }); });
  const of = new Map(); for (const j of chain.keys()) for (let k = 0; k < 3; k++) of.set(j + k, j);
  for (let i = 0; i < P.length / 3; i++) {
    const own = new Map(); for (let k = i * 4; k < i * 4 + 4; k++) if (W[k] && of.has(J[k])) own.set(of.get(J[k]), (own.get(of.get(J[k])) || 0) + W[k] / 255); if (!own.size) continue; const [[j, w]] = [...own].sort((a, b) => b[1] - a[1]), c = chain.get(j), o = i * 3, q = [P[o], P[o + 1], P[o + 2]];
    let best = 9, s = 0, foot = null, way = null; for (let k = 0; k < 3; k++) { const a = c.at[k], d = sub(c.at[k + 1], a), l = dot(d, d), t = min(1, max(0, dot(sub(q, a), d) / l)), f = a.map((x, n) => x + d[n] * t), r = hypot(...sub(q, f)); if (r < best) { best = r; s = k + t; foot = f; way = unit(d); } }
    const k = min(2, s | 0), z = min(5, s * 2 | 0), t = smooth(0, 1, s * 2 - z), mix = T => T[z] + (T[z + 1] - T[z]) * t, T = c.thumb ? THUMB : FINGER, g = smooth(.55, .95, w), e = unit(cross([0, 1, 0], way)), r = sub(q, foot), x = dot(r, e), a = mix(T.wide) * g, b = mix(T.deep) * g, y = sub(r, e.map(v => v * x)), along = dot(y, way);
    for (let n = 0; n < 3; n++) P[o + n] += e[n] * x * a + (y[n] - way[n] * along) * b; const n = [N[o], N[o + 1], N[o + 2]], u = dot(n, e), v = unit(n.map((z, m) => (z - e[m] * u) / (1 + b) + e[m] * u / (1 + a))); N.set(v, o);
  }
}
/** Parts every edge of the hands once more, rounds the surface in between after its normals, and lets one joint pass into the next without steps: weights out of 255 alone leave dents in a bent hand.
 *  Returns {P, N, uv, J, W, idx}, W out of 65535; what lies outside keeps its triangles. */
export function finer(bones, p) {
  const { P, N, uv, J, W, idx } = p, n = P.length / 3, hand = bones.map(b => /_hand_/.test(b.own || '')), on = new Uint8Array(n); for (let k = 0; k < n * 4; k++) if (W[k] > 1 && hand[J[k]]) on[k >> 2] = 1;
  const add = new Map(), pair = [], middle = (a, b) => { if (!on[a] || !on[b]) return -1; const k = min(a, b) * 1048576 + max(a, b); if (!add.has(k)) { add.set(k, n + pair.length); pair.push([a, b]); } return add.get(k); }, out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], m = [middle(a, b), middle(b, c), middle(c, a)], s = m.findIndex(x => x >= 0); if (s < 0) { out.push(a, b, c); continue; } if (!m.includes(-1)) { out.push(a, m[0], m[2], m[0], b, m[1], m[2], m[1], c, m[0], m[1], m[2]); continue; }
    const [u, v, w] = [[a, b, c], [b, c, a], [c, a, b]][s]; out.push(u, m[s], w, m[s], v, w); // one edge of three: two would take all three points, and then it is all three
  }
  const all = n + pair.length, more = (A, k, T) => { const B = new T(k * all); B.set(A); return B; }, o = { P: more(P, 3, Float32Array), N: more(N, 3, Float32Array), uv: more(uv, 2, Float32Array), J: more(J, 4, Uint8Array), W: new Uint16Array(all * 4), idx: Uint32Array.from(out) };
  pair.forEach(([a, b], i) => {
    const v = n + i, three = (A, k) => [A[k * 3], A[k * 3 + 1], A[k * 3 + 2]], q = three(P, a), r = three(P, b), s = three(N, a), t = three(N, b), c = q.map((x, k) => (x + r[k]) / 2), e = dot(sub(q, c), s), f = dot(sub(r, c), t);
    o.P.set(c.map((x, k) => x + (s[k] * e + t[k] * f) * .5 * BULGE), v * 3); o.N.set(unit(s.map((x, k) => x + t[k])), v * 3); for (let k = 0; k < 2; k++) o.uv[v * 2 + k] = (uv[a * 2 + k] + uv[b * 2 + k]) / 2;
  });
  // points in one place, which the cuts in the picture part, count as one; those of the hands get a row of weights each, one for every bone that has a say there
  const { same } = facing(o.P, o.idx), used = [...new Set(Array.from(J).filter((j, k) => W[k] && on[k >> 2]))], col = new Map(used.map((j, k) => [j, k])), m = used.length, row = new Int32Array(all).fill(-1), list = [], open = v => v < n ? on[v] : 1; for (let v = 0; v < all; v++) if (open(v) && same[v] === v) { row[v] = list.length; list.push(v); }
  let A = new Float64Array(list.length * m); const own = (v, r, by) => { for (let k = v * 4; k < v * 4 + 4; k++) if (W[k]) A[r * m + col.get(J[k])] += W[k] / 255 * by; }; list.forEach((v, r) => { if (v < n) own(v, r, 1); else for (const g of pair[v - n]) own(g, r, .5); });
  const edges = [], seen = new Set(); for (let t = 0; t < o.idx.length; t++) { const a = same[o.idx[t]], b = same[o.idx[t - t % 3 + (t + 1) % 3]], k = min(a, b) * 1048576 + max(a, b); if (row[a] < 0 || row[b] < 0 || seen.has(k)) continue; seen.add(k); edges.push(row[a], row[b]); }
  const rim = new Uint8Array(list.length); for (let t = 0; t < o.idx.length; t += 3) { const q = [0, 1, 2].map(k => row[same[o.idx[t + k]]]); if (q.includes(-1)) for (const r of q) if (r >= 0) rim[r] = 1; } // next to the arm nothing changes
  const count = new Uint8Array(list.length); edges.forEach(r => count[r]++);
  const ease = (A, m, give) => { const S = new Float64Array(A.length); for (let k = 0; k < edges.length; k += 2) for (const [a, b] of [[edges[k], edges[k + 1]], [edges[k + 1], edges[k]]]) for (let c = 0; c < m; c++) S[a * m + c] += A[b * m + c]; for (let r = 0; r < list.length; r++) if (!rim[r] && count[r]) for (let c = 0; c < m; c++) A[r * m + c] += (S[r * m + c] / count[r] - A[r * m + c]) * give(r); };
  for (let round = 0; round < 6; round++) ease(A, m, () => .5);
  // that much evening out would bend a finger like a hose: around a joint one bone hands over to the next within a centimetre
  const parts = new Map(); used.forEach((j, c) => { const q = /^(.*_hand_\w+)_([123])$/.exec(bones[j].own || ''); if (q) { if (!parts.has(q[1])) parts.set(q[1], []); parts.get(q[1])[q[2] - 1] = c; } });
  for (const [x, y, z] of parts.values()) if (x !== undefined && y !== undefined && z !== undefined) for (let r = 0; r < list.length; r++) { const o = r * m, w = A[o + x] + A[o + y] + A[o + z]; if (w < 1e-6) continue; const far = smooth(.1, .9, (A[o + y] + A[o + z]) / w) * w, end = smooth(.1, .9, A[o + z] / w) * w; A[o + x] = w - far; A[o + y] = far - end; A[o + z] = end; }
  // where the thumb was drawn away from the palm, the skin between them lies in folds: smooth it out
  const thumb = used.map(j => +(/_thumb_(\d)/.exec(bones[j].own || '')?.[1] || 0)), slack = Float64Array.from(list, (_, r) => { let w = 0, far = 0; for (let c = 0; c < m; c++) if (thumb[c]) { w += A[r * m + c]; if (thumb[c] > 1) far += A[r * m + c]; } return smooth(.05, .3, w) * smooth(.8, .3, far); }), X = new Float64Array(list.length * 3); list.forEach((v, r) => { for (let k = 0; k < 3; k++) X[r * 3 + k] = o.P[v * 3 + k]; }); for (let round = 0; round < 16; round++) ease(X, 3, r => slack[r] * .5);
  // and the raised little finger leaves a bump on the edge of the hand
  const edge = new Float64Array(list.length); bones.forEach((b, j) => { if (!/_pinky_1$/.test(b.own || '')) return; const way = unit(sub(b.at, bones.find(x => x.own === b.own.replace('pinky', 'ring')).at)); list.forEach((v, r) => { const d = sub([o.P[v * 3], o.P[v * 3 + 1], o.P[v * 3 + 2]], b.at); edge[r] = max(edge[r], smooth(.028, .012, hypot(...d)) * smooth(-.004, .004, dot(d, way))); }); }); for (let round = 0; round < 60; round++) ease(X, 3, r => edge[r] * .5);
  for (let v = 0; v < all; v++) {
    const r = open(v) ? row[same[v]] : -1; if (r < 0) { let left = 65535; for (let k = 1; k < 4; k++) { const w = Math.round(W[v * 4 + k] / 255 * 65535); o.W[v * 4 + k] = w; left -= w; } o.W[v * 4] = left; continue; } for (let k = 0; k < 3; k++) o.P[v * 3 + k] = X[r * 3 + k];
    const L = used.map((j, c) => [j, A[r * m + c]]).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = L.reduce((s, a) => s + a[1], 0); let left = 65535; L.forEach(([j, w], k) => { const x = k ? Math.round(w / sum * 65535) : 0; o.J[v * 4 + k] = x || !k ? j : 0; o.W[v * 4 + k] = x; left -= x; }); o.W[v * 4] = left;
  }
  const turned = facing(o.P, o.idx, same); for (let v = 0; v < all; v++) { const r = open(v) ? row[same[v]] : -1, s = r < 0 ? 0 : min(1, max(slack[r], edge[r]) * 2), t = s && turned.of(v); if (t) o.N.set(unit(t.map((x, k) => x * s + o.N[v * 3 + k] * (1 - s))), v * 3); } return o;
}
const BULGE = .75;

/** The surface of the body in two: without the hands, and the hands alone. */
export function handsOf(H, s) {
  const own = Array.from(H.main, j => /_hand(_|$)/.test(H.names[j])) /* with its fingers */, g = H.a.rGeo, at = v => { let w = 0; for (let k = g[v] * 4; k < g[v] * 4 + 4; k++) if (own[H.a.skinIdx[k]]) w += H.a.skinWgt[k]; return w > 127; }, two = [[], []];
  for (let t = 0; t < s.idx.length; t += 3) { const q = [s.idx[t], s.idx[t + 1], s.idx[t + 2]]; two[+(at(q[0]) && at(q[1]) && at(q[2]))].push(...q); } return two.map(idx => ({ ...s, idx: Uint32Array.from(idx) }));
}
/** Places for both hands in one picture (0..1, top left first), one above the other, each as large as it goes. U: their places in the picture of the body, left of the middle .75 the right hand. */
export function spread(P, U) {
  const uv = new Float32Array(U.length), gap = .004; for (const side of [0, 1]) {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; const mine = i => +(P[i / 2 * 3] > 0) === side; for (let i = 0; i < U.length; i += 2) if (mine(i)) { x0 = min(x0, U[i]); x1 = max(x1, U[i]); y0 = min(y0, U[i + 1]); y1 = max(y1, U[i + 1]); }
    for (let i = 0; i < U.length; i += 2) if (mine(i)) { uv[i] = gap + (U[i] - x0) / (x1 - x0) * (1 - 2 * gap); uv[i + 1] = side / 2 + gap + (y1 - U[i + 1]) / (y1 - y0) * (.5 - 2 * gap); }
  } return uv;
}
/** Several parts with pictures of their own as one, so that they bend and get finer together, and back again. Meanwhile the number of its part is added to the first picture coordinate, twice. */
export function joined(list) {
  const all = (k, T) => { const o = new T(list.reduce((n, p) => n + p[k].length, 0)); let at = 0; for (const p of list) { o.set(p[k], at); at += p[k].length; } return o; }, o = { P: all('P', Float32Array), N: all('N', Float32Array), uv: all('uv', Float32Array), J: all('J', Uint8Array), W: all('W', Uint8Array), idx: all('idx', Uint32Array), materials: list.map(p => p.material) };
  let v = 0, t = 0; list.forEach((p, i) => { const n = p.P.length / 3; for (let k = 0; k < p.idx.length; k++) o.idx[t++] += v; for (let k = 0; k < n; k++) o.uv[(v + k) * 2] += i * 2; v += n; }); return o;
}
export function apart({ materials, ...p }) {
  return materials.map((material, i) => {
    const to = new Map(), from = [], idx = []; for (let t = 0; t < p.idx.length; t += 3) if (p.uv[p.idx[t] * 2] + .5 >> 1 === i) for (let k = 0; k < 3; k++) { const v = p.idx[t + k]; let n = to.get(v); if (n === undefined) { to.set(v, n = from.length); from.push(v); } idx.push(n); }
    const take = (k, m) => { const o = new p[k].constructor(from.length * m); from.forEach((v, n) => { for (let c = 0; c < m; c++) o[n * m + c] = p[k][v * m + c]; }); return o; }, uv = take('uv', 2); for (let k = 0; k < uv.length; k += 2) uv[k] -= i * 2; return { P: take('P', 3), N: take('N', 3), uv, J: take('J', 4), W: take('W', 4), idx: Uint32Array.from(idx), material };
  });
}
