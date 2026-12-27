// Under a dress everybody wears plain, closed shorts in its colour, and nobody can take them off. They are cut out of the skin itself and lie on it, so they fit every
// body without a gap, move with it and need no file of their own.
export const HEM = .685;                      // metres on the template: a little above the hem of the short dress
const TOP = .98, THICK = .0015, R = .09;      // where they end under the dress; how far they stand off the skin; about the radius of a thigh, for the weave

/** What clothes.js needs to know of a garment, as unpack() gives it for one from a file. arm(i): vertex i of the body belongs to an arm. */
export function lining(human, arm) {
  const { template: T, a } = human, { rGeo: G, idx_skinBody: X } = a, y = i => T[i * 3 + 1], made = new Map(), V = [], tri = []; // V: [a, b, t, off]: the place t of the way from vertex a of the body to b
  const put = (p, q, t, inner) => { const k = `${p},${q},${inner}`; let i = made.get(k); if (i === undefined) { made.set(k, i = V.length); V.push([p, q, t, inner ? 0 : THICK]); } return i; }, cut = (p, q, inner) => { if (p > q) [p, q] = [q, p]; return put(p, q, (HEM - y(p)) / (y(q) - y(p)), inner); };
  for (let i = 0; i < X.length; i += 3) {
    const c = [G[X[i]], G[X[i + 1]], G[X[i + 2]]]; if (c.some(v => y(v) > TOP || arm(v)) || c.every(v => y(v) < HEM)) continue; const P = [], rim = [];
    c.forEach((v, k) => { const w = c[(k + 1) % 3], up = y(v) >= HEM; if (up) P.push(put(v, v, 0)); if (up !== y(w) >= HEM) { P.push(cut(v, w)); rim.push([v, w, up]); } });
    for (let k = 2; k < P.length; k++) tri.push(P[0], P[k - 1], P[k]);
    if (rim.length === 2) { const [e, f] = rim[0][2] ? rim : rim.reverse(), [p, q] = [e, f].map(r => cut(r[0], r[1])), [s, t] = [e, f].map(r => cut(r[0], r[1], true)); tri.push(q, p, s, q, s, t); } // the cut edge has the thickness of cloth
  }
  const n = V.length, next = Array.from({ length: n }, () => new Map()); for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) next[tri[i + k]].set(tri[i + (k + 1) % 3], tri[i + (k + 2) % 3]);
  const ring = new Uint16Array(n * 8); next.forEach((m, i) => { const to = new Set(m.values()), L = [[...m.keys()].find(v => !to.has(v)) ?? m.keys().next().value]; for (let v = m.get(L[0]); v !== undefined && v !== L[0] && L.length <= m.size; v = m.get(v)) L.push(v); for (let k = 0; k < 8; k++) ring[i * 8 + k] = L.length > 8 ? L[Math.floor(k * L.length / 8)] : L[Math.min(k, L.length - 1)]; });
  const pos = new Float32Array(n * 3), idx4 = new Uint16Array(n * 4), wgt4 = new Float32Array(n * 4), skinIdx = new Uint8Array(n * 4), skinWgt = new Uint8Array(n * 4);
  V.forEach(([p, q, t], i) => { for (let k = 0; k < 3; k++) pos[i * 3 + k] = T[p * 3 + k] * (1 - t) + T[q * 3 + k] * t; idx4.set([p, q, p, p], i * 4); wgt4.set([1 - t, t, 0, 0], i * 4); const s = (t < .5 ? p : q) * 4; skinIdx.set(a.skinIdx.subarray(s, s + 4), i * 4); skinWgt.set(a.skinWgt.subarray(s, s + 4), i * 4); });
  // the weave runs round each leg; the pieces meet in the middle, as in real shorts
  const mid = [1, -1].map(s => { let x = 0, z = 0, c = 0; for (let i = 0; i < n; i++) if (pos[i * 3] * s > 0 && pos[i * 3 + 1] < .75) { x += pos[i * 3]; z += pos[i * 3 + 2]; c++; } return [x / c, z / c]; }), seen = new Map(), rGeo = [], uv = [], tan = [], ang = [], seam = [], idx = new Uint32Array(tri.length), P = v => pos.subarray(v * 3, v * 3 + 3);
  for (let i = 0; i < tri.length; i += 3) {
    const c = [tri[i], tri[i + 1], tri[i + 2]], e = c.reduce((s, v) => s + pos[v * 3], 0) > 0 ? 0 : 1, h = c.map(v => Math.atan2(pos[v * 3] - mid[e][0], pos[v * 3 + 2] - mid[e][1])), far = Math.max(...h) - Math.min(...h) > Math.PI; c.forEach((v, k) => {
      const w = far && h[k] < 0 ? 1 : 0, id = v * 4 + e * 2 + w; let r = seen.get(id); if (r === undefined) {
        seen.set(id, r = rGeo.length); const u = (h[k] + w * 2 * Math.PI) * R + e * .8, up = pos[v * 3 + 1] - (V[v][3] ? 0 : THICK), o = ring[v * 8], q = P(v), d = P(o).map((x, m) => x - q[m]), N = [0, 0, 0]; for (let m = 0; m < 8; m++) { const s = P(ring[v * 8 + m]), t = P(ring[v * 8 + (m + 1) % 8]), f = [0, 1, 2].map(x => s[x] - q[x]), g = [0, 1, 2].map(x => t[x] - q[x]); N[0] += f[1] * g[2] - f[2] * g[1]; N[1] += f[2] * g[0] - f[0] * g[2]; N[2] += f[0] * g[1] - f[1] * g[0]; }
        const l = Math.hypot(...N) || 1, x = N.map(s => s / l), across = [x[2], 0, -x[0]], side = [x[1] * d[2] - x[2] * d[1], x[2] * d[0] - x[0] * d[2], x[0] * d[1] - x[1] * d[0]], dot = b => b[0] * across[0] + b[2] * across[2]; rGeo.push(v); uv.push(u, up); tan.push(o); ang.push(Math.atan2(dot(side), dot(d)), 1); seam.push(up - HEM, u);
      } idx[i + k] = r;
    });
  }
  return { n, pos, off: Float32Array.from(V, v => v[3]), ring, skinIdx, skinWgt, bindIdx: idx4, bindWgt: wgt4, rGeo: Uint32Array.from(rGeo), rUV: Float32Array.from(uv), rTan: Uint32Array.from(tan), rAng: Float32Array.from(ang), rSeam: Float32Array.from(seam), rInfo: Uint8Array.from({ length: rGeo.length * 2 }, (_, i) => i % 2 * 8), idx };
}
