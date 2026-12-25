// Small geometry helpers for the groom: noise, a signed distance grid of the body, and the hair density / sky visibility volume.
const { floor, sqrt, min, max, abs } = Math;
export const sat = x => x < 0 ? 0 : x > 1 ? 1 : x;
export const sm = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const hash = i => { i = Math.imul(i ^ (i >>> 16), 0x7feb352d); i = Math.imul(i ^ (i >>> 15), 0x846ca68b); return ((i ^ (i >>> 16)) >>> 0) / 4294967296; };
/** Piecewise curve through [x0,y0,x1,y1,...] with smooth tangents, tabulated for speed. */
export function curve(p, n = 256) {
  const m = p.length / 2, x0 = p[0], x1 = p[2 * m - 2], t = new Float32Array(n + 2); const sl = i => { const a = max(0, i - 1), b = min(m - 1, i + 1); return (p[2 * b + 1] - p[2 * a + 1]) / (p[2 * b] - p[2 * a]); };
  for (let k = 0; k <= n + 1; k++) { const x = min(x1, x0 + (x1 - x0) * k / n); let i = 0; while (i < m - 2 && x > p[2 * i + 2]) i++; const h = p[2 * i + 2] - p[2 * i], u = (x - p[2 * i]) / h, u2 = u * u, u3 = u2 * u; t[k] = (2 * u3 - 3 * u2 + 1) * p[2 * i + 1] + (u3 - 2 * u2 + u) * h * sl(i) + (3 * u2 - 2 * u3) * p[2 * i + 3] + (u3 - u2) * h * sl(i + 1); }
  const k = n / (x1 - x0); return x => { const f = sat((x - x0) / (x1 - x0)) * n, i = floor(f); return t[i] + (t[i + 1] - t[i]) * (f - i); };
}
const P = new Float32Array(4096); for (let i = 0; i < 4096; i++) P[i] = hash(i * 7919 + 13) * 2 - 1;
const L = (x, y, z) => P[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & 4095];
/** Smooth value noise, -1..1. */
export function noise(x, y, z) {
  const i = floor(x), j = floor(y), k = floor(z); x -= i; y -= j; z -= k; const u = x * x * (3 - 2 * x), v = y * y * (3 - 2 * y), w = z * z * (3 - 2 * z);
  const a = L(i, j, k), b = L(i + 1, j, k), c = L(i, j + 1, k), d = L(i + 1, j + 1, k), e = L(i, j, k + 1), f = L(i + 1, j, k + 1), g = L(i, j + 1, k + 1), h = L(i + 1, j + 1, k + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u; const m = p + (q - p) * v, n = r + (s - r) * v; return m + (n - m) * w;
}

/** Signed distance to the skin on a grid (negative inside). Sampling returns the distance and leaves the outward direction in gx, gy, gz. */
export class Sdf {
  constructor(lo, hi, h) { this.lo = lo; this.h = h; this.n = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / h) + 1); this.d = null; this.gx = this.gy = this.gz = 0; }
  /** tris: vertex index triples; pos, nrm: xyz per vertex. A generator so the page can breathe when this runs on the main thread. */
  *build(tris, nt, pos, nrm) {
    const [X, Y, Z] = this.n, N = X * Y * Z, h = this.h, lo = this.lo, D = this.d = new Float32Array(N).fill(1e9), C = new Float32Array(N * 6), q = new Float64Array(3);
    for (let t = 0; t < nt; t++) {
      const a = tris[3 * t] * 3, b = tris[3 * t + 1] * 3, c = tris[3 * t + 2] * 3; let i0 = 0, i1 = 0, j0 = 0, j1 = 0, k0 = 0, k1 = 0, out = false;
      for (let e = 0; e < 3; e++) { const mn = min(pos[a + e], pos[b + e], pos[c + e]), mx = max(pos[a + e], pos[b + e], pos[c + e]); const u = max(0, floor((mn - lo[e]) / h - .6)), v = min(this.n[e] - 1, Math.ceil((mx - lo[e]) / h + .6)); if (u > v) out = true; if (e === 0) { i0 = u; i1 = v; } else if (e === 1) { j0 = u; j1 = v; } else { k0 = u; k1 = v; } }
      if (out) continue;
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = lo[0] + i * h, y = lo[1] + j * h, z = lo[2] + k * h; near(x, y, z, pos, a, b, c, q); const u = 1 - q[1] - q[2]; const px = pos[a] * u + pos[b] * q[1] + pos[c] * q[2], py = pos[a + 1] * u + pos[b + 1] * q[1] + pos[c + 1] * q[2], pz = pos[a + 2] * u + pos[b + 2] * q[1] + pos[c + 2] * q[2];
        const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2, m = i + X * (j + Y * k); if (d < D[m]) { D[m] = d; const o = m * 6; C[o] = px; C[o + 1] = py; C[o + 2] = pz; for (let e = 0; e < 3; e++) C[o + 3 + e] = nrm[a + e] * u + nrm[b + e] * q[1] + nrm[c + e] * q[2]; }
      }
      if ((t & 2047) === 2047) yield;
    }
    // spread the closest points to the rest of the grid: two sweeps, each cell looks at the neighbours already visited
    const nb = []; for (let k = -1; k <= 0; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = i + X * (j + Y * k); if (o < 0) nb.push(i, j, k, o); }
    for (const s of [1, -1, 1, -1]) { for (let kk = 0; kk < Z; kk++) { const k = s > 0 ? kk : Z - 1 - kk, z = lo[2] + k * h; for (let jj = 0; jj < Y; jj++) { const j = s > 0 ? jj : Y - 1 - jj, y = lo[1] + j * h; for (let ii = 0; ii < X; ii++) { const i = s > 0 ? ii : X - 1 - ii, x = lo[0] + i * h, m = i + X * (j + Y * k); let bd = D[m], bo = -1; if (bd < h * h * .8) continue;
      for (let e = 0; e < nb.length; e += 4) { const a = i + s * nb[e], b = j + s * nb[e + 1], c = k + s * nb[e + 2]; if (a < 0 || b < 0 || c < 0 || a >= X || b >= Y || c >= Z) continue; const n = m + s * nb[e + 3]; if (D[n] > 1e8) continue; const o = n * 6, d = (x - C[o]) ** 2 + (y - C[o + 1]) ** 2 + (z - C[o + 2]) ** 2; if (d < bd) { bd = d; bo = o; } }
      if (bo >= 0) { D[m] = bd; C.copyWithin(m * 6, bo, bo + 6); } } } if ((kk & 7) === 7) yield; } }
    for (let k = 0, m = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++, m++) { const o = m * 6, s = (lo[0] + i * h - C[o]) * C[o + 3] + (lo[1] + j * h - C[o + 1]) * C[o + 4] + (lo[2] + k * h - C[o + 2]) * C[o + 5]; D[m] = s < 0 ? -sqrt(D[m]) : sqrt(D[m]); }
    return this;
  }
  at(x, y, z) {
    const { lo, n, d: D, h } = this, X = n[0], Y = X * n[1]; let fx = (x - lo[0]) / h, fy = (y - lo[1]) / h, fz = (z - lo[2]) / h; fx = fx < 0 ? 0 : fx > n[0] - 1.001 ? n[0] - 1.001 : fx; fy = fy < 0 ? 0 : fy > n[1] - 1.001 ? n[1] - 1.001 : fy; fz = fz < 0 ? 0 : fz > n[2] - 1.001 ? n[2] - 1.001 : fz;
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k, m = i + X * j + Y * k; const a = D[m], b = D[m + 1], c = D[m + X], e = D[m + X + 1], f = D[m + Y], g = D[m + Y + 1], p = D[m + Y + X], q = D[m + Y + X + 1];
    const ab = a + (b - a) * u, ce = c + (e - c) * u, fg = f + (g - f) * u, pq = p + (q - p) * u, l0 = ab + (ce - ab) * v, l1 = fg + (pq - fg) * v; let gx = ((b - a) * (1 - v) + (e - c) * v) * (1 - w) + ((g - f) * (1 - v) + (q - p) * v) * w, gy = (ce - ab) * (1 - w) + (pq - fg) * w, gz = l1 - l0; const s = 1 / (sqrt(gx * gx + gy * gy + gz * gz) + 1e-9);
    this.gx = gx * s; this.gy = gy * s; this.gz = gz * s; return l0 + (l1 - l0) * w;
  }
  /** Like at(), with a direction that turns evenly instead of cell by cell: hair combed along it does not gather in stripes. */
  soft(x, y, z) {
    const d = this.at(x, y, z), { lo, n, d: D, h } = this, X = n[0], Y = X * n[1], fx = (x - lo[0]) / h, fy = (y - lo[1]) / h, fz = (z - lo[2]) / h; if (fx < 1 || fy < 1 || fz < 1 || fx > n[0] - 2.01 || fy > n[1] - 2.01 || fz > n[2] - 2.01) return d;
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k, m = i + X * j + Y * k, gx = slope(D, m, 1, u, X, v, Y, w), gy = slope(D, m, X, v, 1, u, Y, w), gz = slope(D, m, Y, w, 1, u, X, v), s = 1 / (sqrt(gx * gx + gy * gy + gz * gz) + 1e-9); this.gx = gx * s; this.gy = gy * s; this.gz = gz * s; return d;
  }
}
/** Slope of D along a at place t between two cells, from the differences on either side; b and c are the other two directions. */
function slope(D, m, a, t, b, p, c, q) {
  let o = m, f = t - .5; if (t < .5) { o -= a; f = t + .5; } const o2 = o + a, o3 = o2 + a, g = 1 - f, A = (D[o2] - D[o]) * g + (D[o3] - D[o2]) * f, B = (D[o2 + b] - D[o + b]) * g + (D[o3 + b] - D[o2 + b]) * f; o += c;
  const n2 = o + a, n3 = n2 + a, C = (D[n2] - D[o]) * g + (D[n3] - D[n2]) * f, E = (D[n2 + b] - D[o + b]) * g + (D[n3 + b] - D[n2 + b]) * f; return (A + (B - A) * p) * (1 - q) + (C + (E - C) * p) * q;
}
/** Barycentrics (o[1], o[2]) of the point of triangle abc closest to x,y,z. */
function near(x, y, z, p, a, b, c, o) {
  const ax = p[a], ay = p[a + 1], az = p[a + 2], ux = p[b] - ax, uy = p[b + 1] - ay, uz = p[b + 2] - az, vx = p[c] - ax, vy = p[c + 1] - ay, vz = p[c + 2] - az, wx = x - ax, wy = y - ay, wz = z - az;
  const d1 = ux * wx + uy * wy + uz * wz, d2 = vx * wx + vy * wy + vz * wz; if (d1 <= 0 && d2 <= 0) { o[1] = 0; o[2] = 0; return; }
  const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, d3 = d1 - uu, d4 = d2 - uv; if (d3 >= 0 && d4 <= d3) { o[1] = 1; o[2] = 0; return; }
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { o[1] = d1 / (d1 - d3); o[2] = 0; return; }
  const d5 = d1 - uv, d6 = d2 - vv; if (d6 >= 0 && d5 <= d6) { o[1] = 0; o[2] = 1; return; }
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { o[1] = 0; o[2] = d2 / (d2 - d6); return; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); o[1] = 1 - w; o[2] = w; return; }
  const k = 1 / (va + vb + vc); o[1] = vb * k; o[2] = vc * k;
}

/** Hair density (red) and how much sky each cell sees (green), as bytes. add() takes hair area in square metres; finish() turns it into 1/m, pressed together above `cap` (gathered hair is so dense that a grid cell on its surface would count as buried). */
export class Volume {
  constructor(lo, hi, cell = .0027, cap = 96) { this.h = max(cell, max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / (cap - 3)); this.n = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / this.h) + 3); this.lo = lo.map(v => v - this.h * 1.5); this.v = new Float32Array(this.n[0] * this.n[1] * this.n[2]); }
  add(x, y, z, a) {
    const { h, lo, n, v: V } = this, X = n[0], Y = X * n[1]; const fx = (x - lo[0]) / h - .5, fy = (y - lo[1]) / h - .5, fz = (z - lo[2]) / h - .5; if (fx < 0 || fy < 0 || fz < 0 || fx >= n[0] - 1 || fy >= n[1] - 1 || fz >= n[2] - 1) return;
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k, m = i + X * j + Y * k, A = a * (1 - w), B = a * w, a0 = A * (1 - v), a1 = A * v, b0 = B * (1 - v), b1 = B * v; V[m] += a0 * (1 - u); V[m + 1] += a0 * u; V[m + X] += a1 * (1 - u); V[m + X + 1] += a1 * u; V[m + Y] += b0 * (1 - u); V[m + Y + 1] += b0 * u; V[m + Y + X] += b1 * (1 - u); V[m + Y + X + 1] += b1 * u;
  }
  *finish(sdf, cap = 0) {
    const { h, lo, n, v: V } = this, [X, Y, Z] = n, N = V.length, out = new Uint8Array(N * 2), k0 = .785 / (h * h * h); let mx = 1; const S = []; for (let i = 0; i < N; i++) { V[i] *= k0; if (cap) V[i] = cap * (1 - Math.exp(-V[i] / cap)); if (V[i] > 1 && (i % 7) === 0) S.push(V[i]); } S.sort((a, b) => a - b); mx = max(40, (S[floor(S.length * .985)] || 40) * 1.15);
    const dirs = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const q = abs(a) + abs(b) + abs(c); if (q === 1 || q === 3) { const s = 1 / sqrt(q); dirs.push(a * s, b * s, c * s); } }
    const st = [.8, 1.8, 3.2, 5.2, 8, 12, 17], dl = [1.3, 1.2, 1.7, 2.4, 3.4, 4.5, 6], out_ = [0, 0, 0];
    for (let k = 1; k < Z - 1; k++) { for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
      const m = i + X * (j + Y * k); out[2 * m] = min(255, V[m] / mx * 255 + .5); if (V[m] < .5 && V[m - 1] < .5 && V[m + 1] < .5 && V[m - X] < .5 && V[m + X] < .5 && V[m - X * Y] < .5 && V[m + X * Y] < .5) { out[2 * m + 1] = 255; continue; }
      const x = lo[0] + (i + .5) * h, y = lo[1] + (j + .5) * h, z = lo[2] + (k + .5) * h; const sd = sdf ? sdf.at(x, y, z) : .01; if (sdf) { out_[0] = sdf.gx; out_[1] = sdf.gy; out_[2] = sdf.gz; } let s = 0, w = 0;
      for (let e = 0; e < dirs.length; e += 3) { const a = dirs[e], b = dirs[e + 1], c = dirs[e + 2], g = sdf ? a * out_[0] + b * out_[1] + c * out_[2] : 1, W = max(0, g + .35); if (W <= 0) continue; let t = 0; for (let q = 0; q < 7; q++) { const r = st[q], p = (i + a * r + .5) | 0, u = (j + b * r + .5) | 0, v = (k + c * r + .5) | 0; if (p < 0 || u < 0 || v < 0 || p >= X || u >= Y || v >= Z) break; t += V[p + X * (u + Y * v)] * dl[q]; } w += W; s += W * Math.exp(-t * h * .8) * (g < 0 ? sat(1 + g * 2.5 + sd * 40) : 1); }
      out[2 * m + 1] = 255 * s / w; }
    if ((k & 7) === 7) yield; }
    const e = n.map(q => q * h); return { data: out, size: n, lo, ext: e, density: mx };
  }
}
/** Float32 -> half float bits, table driven. */
const Hb = new Uint16Array(512), Hs = new Uint8Array(512); for (let i = 0; i < 256; i++) { const e = i - 127; for (const s of [0, 256]) { const g = s ? 0x8000 : 0; if (e < -24) { Hb[i | s] = g; Hs[i | s] = 24; } else if (e < -14) { Hb[i | s] = g | (0x400 >> (-e - 14)); Hs[i | s] = -e - 1; } else if (e <= 15) { Hb[i | s] = g | ((e + 15) << 10); Hs[i | s] = 13; } else { Hb[i | s] = g | 0x7bff; Hs[i | s] = 24; } } }
export function toHalf(f) { const u = new Uint32Array(f.buffer, f.byteOffset, f.length), o = new Uint16Array(f.length); for (let i = 0; i < o.length; i++) { const x = u[i], e = x >>> 23; o[i] = Hb[e] + ((x & 0x7fffff) >>> Hs[e]); } return o; }
