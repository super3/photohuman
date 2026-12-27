// Which light was the photo taken in? Worked out here and not taken from the app, so that two versions of the app are always judged in the same light.
// Known: the head's shape as it stands in the picture. Assumed: skin is one matt colour (what is not, counts less and less). Sought: how much light comes from each of about 45 directions and from everywhere, never less than nothing, plus one lamp or sun.
const { min, max, abs, sqrt, exp, log, hypot, cos, sin, PI } = Math, F = n => new Float32Array(n), sat = x => x < 0 ? 0 : x > 1 ? 1 : x;
export const lin = v => { v /= 255; return v < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i));

/** Depth of a mesh seen along z (smaller = nearer). p: x, y in pixels and z. */
function depth(p, tri, D) {
  const z = F(D * D).fill(1e9); for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1], A = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (abs(A) < 1e-9) continue;
    const x0 = max(0, Math.ceil(min(ax, bx, cx))), x1 = min(D - 1, Math.floor(max(ax, bx, cx))), y0 = max(0, Math.ceil(min(ay, by, cy))), y1 = min(D - 1, Math.floor(max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / A, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / A, w = 1 - u - v; if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue; const d = u * p[a + 2] + v * p[b + 2] + w * p[c + 2], i = y * D + x; if (d < z[i]) z[i] = d; }
  } return z;
}
const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** pos: world positions of all vertices (xyz), tri: skin triangles, eye: where the camera is, px: vertex -> [x, y, distance] in the picture, picture: {width, height, data} RGBA, skin: Float32 mask of plain skin (same size). */
export function findLight({ pos, tri, eye, px, picture, skin }) {
  const n = pos.length / 3, used = Array.from(new Set(tri)), N = F(n * 3); for (let t = 0; t < tri.length; t += 3) { const [a, b, c] = [tri[t] * 3, tri[t + 1] * 3, tri[t + 2] * 3], u = [0, 1, 2].map(k => pos[b + k] - pos[a + k]), v = [0, 1, 2].map(k => pos[c + k] - pos[a + k]), m = cross(u, v); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i + k] += m[k]; }
  for (const i of used) { const l = hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] /= l; }
  // vertices in plain view, and the colour of the photo there (averaged over about 3 mm)
  const { width: W, height: H, data } = picture, D = 320, s = D / W, q = F(n * 3); for (const i of used) { const [x, y, d] = px(i); q[i * 3] = x * s; q[i * 3 + 1] = y * s; q[i * 3 + 2] = d; } const zb = depth(q, tri, D), R = max(1, Math.round(W / 220)), V = [], C = [[], [], []], facing = [];
  for (const i of used) {
    const x = q[i * 3] / s, y = q[i * 3 + 1] / s, d = q[i * 3 + 2], X = Math.round(x), Y = Math.round(y); if (X < R || Y < R || X >= W - R || Y >= H - R) continue; const v = unit([0, 1, 2].map(k => eye[k] - pos[i * 3 + k])), f = v[0] * N[i * 3] + v[1] * N[i * 3 + 1] + v[2] * N[i * 3 + 2]; if (f < .28) continue;
    let near = 1e9; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) near = min(near, zb[min(D - 1, max(0, Math.round(y * s) + b)) * D + min(D - 1, max(0, Math.round(x * s) + a))]); if (d > near + .006 / max(f, .3)) continue;
    const c = [0, 0, 0]; let w = 0; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const o = (Y + b) * W + X + a; if (skin[o] < .7) continue; w++; for (let k = 0; k < 3; k++) c[k] += LIN[data[o * 4 + k]]; } if (w < (2 * R + 1) ** 2 * .6) continue; V.push(i); facing.push(f); c.forEach((x, k) => C[k].push(x / w));
  }
  const nV = V.length; if (nV < 150) return null;
  const ahead = unit([eye[0] - pos[V[0] * 3], eye[1] - pos[V[0] * 3 + 1], eye[2] - pos[V[0] * 3 + 2]]), dirs = []; for (let i = 0; i < 60; i++) { const z = 1 - (2 * i + 1) / 60, r = sqrt(1 - z * z), t = i * 2.399963, d = [r * cos(t), z, r * sin(t)]; if (d[0] * ahead[0] + d[1] * ahead[1] + d[2] * ahead[2] > -.45) dirs.push(d); }
  /** Light arriving from direction d at every vertex in view, with the shadow the head throws on itself. */
  const from = d => {
    const r = unit(abs(d[1]) < .9 ? [d[2], 0, -d[0]] : [1, 0, 0]), u = cross(d, r), S = 256, p = F(n * 3); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const i of used) { const a = pos[i * 3], b = pos[i * 3 + 1], c = pos[i * 3 + 2], x = a * r[0] + b * r[1] + c * r[2], y = a * u[0] + b * u[1] + c * u[2]; p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = -(a * d[0] + b * d[1] + c * d[2]); x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y); }
    const k = (S - 6) / max(x1 - x0, y1 - y0); for (const i of used) { p[i * 3] = (p[i * 3] - x0) * k + 3; p[i * 3 + 1] = (p[i * 3 + 1] - y0) * k + 3; } const z = depth(p, tri, S);
    return Float32Array.from(V, i => { const c = N[i * 3] * d[0] + N[i * 3 + 1] * d[1] + N[i * 3 + 2] * d[2]; if (c <= 0) return 0; let o = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (p[i * 3 + 2] < z[min(S - 1, max(0, Math.round(p[i * 3 + 1] + b * 1.5))) * S + min(S - 1, max(0, Math.round(p[i * 3] + a * 1.5)))] + .006) o++; return c * o / 9; });
  };
  const A = dirs.map(from), open = F(nV); { let m = 0; for (let j = 0; j < nV; j++) { for (const a of A) open[j] += a[j]; m = max(m, open[j]); } for (let j = 0; j < nV; j++) open[j] = .25 + .75 * open[j] / m; } A.unshift(open); const D_ = [null, ...dirs], g0 = Float32Array.from(facing, f => sat((f - .2) * 2));
  /** Robust least squares with nothing below zero; `like` keeps the mix of directions close to another answer. */
  const solve = (Y, A, like, rounds) => { const K = A.length, x = new Float64Array(K).fill(.01), wr = F(nV).fill(1), H = new Float64Array(K * K), b = new Float64Array(K), p = F(nV), last = Float32Array.from(Y).fill(Y.reduce((a, b) => a + b) / nV); let err = 0;
    for (let r = 0; r < rounds; r++) { for (let j = 0; j < nV; j++) p[j] = g0[j] * wr[j] / (max(Y[j], last[j] * .2) * last[j] + 2e-4); /* counts what is too dark by half as much as what is twice too bright */ for (let i = 0; i < K; i++) { let s = 0; for (let j = 0; j < nV; j++) s += p[j] * A[i][j] * Y[j]; b[i] = s; for (let k = i; k < K; k++) { s = 0; for (let j = 0; j < nV; j++) s += p[j] * A[i][j] * A[k][j]; H[i * K + k] = H[k * K + i] = s; } } const e = H[0] * (like ? .06 : .0012); for (let i = 0; i < K; i++) { H[i * K + i] += e; if (like) b[i] += e * like[i]; }
      for (let t = 0; t < 150; t++) for (let i = 0; i < K; i++) { let s = b[i]; for (let k = 0; k < K; k++) s -= H[i * K + k] * x[k]; x[i] = max(0, x[i] + s / H[i * K + i]); }
      let s = 0, u = 0; for (let j = 0; j < nV; j++) { let v = 1e-4; for (let i = 0; i < K; i++) v += x[i] * A[i][j]; last[j] = v; const e = log(v / (Y[j] + 1e-4)); wr[j] = 1 / (1 + (e / (r < 2 ? .45 : .28)) ** 2); s += g0[j] * min(abs(e), .6); u += g0[j]; } err = s / u; } return { x, err, wr }; };
  const Y = Float32Array.from(V, (_, j) => .2126 * C[0][j] + .7152 * C[1][j] + .0722 * C[2][j]); let best = solve(Y, A, null, 5), sun = null; const soft = best.err;
  { const top = dirs.map((d, k) => [best.x[k + 1], d]).sort((a, b) => b[0] - a[0]).filter(x => x[1][1] > -.1).slice(0, 4).map(x => x[1]); let s = null, low = solve(Y, A, null, 3).err - .003; const test = d => { if (d[1] < -.1) return; /* a sun or lamp does not shine up from the floor; without this the guess jumps between pictures of different size */ const a = from(d), r = solve(Y, [...A, a], null, 3); if (r.err < low && r.x[A.length] > 0) { low = r.err; s = { d, a }; } }; if (soft > .07) { for (const d of top) test(d); for (const t of [.2, .1]) if (s) { const d = s.d, r = unit([d[2], 0, -d[0]]), u = cross(d, r); for (const [a, b] of [[-t, 0], [t, 0], [0, -t], [0, t]]) test(unit(d.map((v, k) => v + a * r[k] + b * u[k]))); } } if (s) { sun = s.d; A.push(s.a); D_.push(s.d); best = solve(Y, A, null, 5); } }
  const med = v => { const s = Float32Array.from(v).sort(); return s[s.length >> 1]; }, x = C.map(c => { const r = med(c.map((v, j) => v / (Y[j] + 1e-4))); return solve(Float32Array.from(c), A, best.x.map(v => v * r), 4).x; });
  let e = 0, g = 0, m = 0; const E = F(nV); for (let j = 0; j < nV; j++) { for (let k = 0; k < A.length; k++) E[j] += best.x[k] * A[k][j]; e += g0[j] * E[j]; g += g0[j]; } e /= g; for (let j = 0; j < nV; j++) m += g0[j] * log(max(E[j], 1e-4) / e) ** 2;
  return { dirs: D_, x, sun, err: best.err, soft, contrast: sqrt(m / g), mean: e, seen: nV, at: V, weight: best.wr.map((w, j) => w * g0[j]), colour: C };
}
/** The found light as a room picture the engine can load (RGBE, seen from inside, width x height), scaled to an ordinary strength. gain: r, g, b. */
export function paint(L, w, h, gain = [1, 1, 1]) {
  const rgb = new Float64Array(w * h * 3), put = (d, x, size) => { const K = 1 - cos(size), hit = []; let s = 0; for (let y = 0; y < h; y++) { const th = (y + .5) / h * PI, dO = sin(th) * PI / h * 2 * PI / w; for (let i = 0; i < w; i++) { const ph = ((i + .5) / w - .5) * 2 * PI, c = d[0] * sin(th) * sin(ph) + d[1] * cos(th) - d[2] * sin(th) * cos(ph); if (c < 1 - 6 * K) continue; const g = exp((c - 1) / K); s += g * dO; hit.push((y * w + i) * 3, g); } } for (let k = 0; k < hit.length; k += 2) for (let c = 0; c < 3; c++) rgb[hit[k] + c] += x[c] * hit[k + 1] / s; };
  const k = 3 / L.mean; L.dirs.forEach((d, i) => { const x = [0, 1, 2].map(c => L.x[c][i] * k * gain[c]); if (!(max(...x) > 0)) return; if (!d) for (let j = 0; j < w * h; j++) for (let c = 0; c < 3; c++) rgb[j * 3 + c] += x[c] / PI; else put(d, x, L.sun && i === L.dirs.length - 1 ? .07 : .3); });
  const o = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { const m = max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 1e-6), ex = Math.ceil(Math.log2(m / 255)); for (let c = 0; c < 3; c++) o[i * 4 + c] = max(0, min(255, rgb[i * 3 + c] / 2 ** ex - .5)); o[i * 4 + 3] = ex + 136; } return o;
}
