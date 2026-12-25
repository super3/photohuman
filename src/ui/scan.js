// The photo while a person is made from it: moves in on the face, shows the measured points, then the generic head settling onto it.
import { clamp, lerp, ease, calm } from './dom.js';
const VIEW = { points: .7, wire: .6, settle: 1.9, end: 2.7 }; // seconds after the points or the fit arrive

export class Scan {
  constructor(canvas, human) { this.c = canvas; this.g = canvas.getContext('2d'); this.H = human; this.clear(); }
  clear() { this.src = this.box = this.pts = this.mesh = this.v = null; this.step = ''; this.f = this.fs = 0; this.at = {}; this.last = 0; this.whole = false; }
  /** Any image source, with the size of the photo the engine works with: boxes and points are in those pixels. */
  photo(src, w, h) { if (!this.src || !this.box) this.v = null; this.src = src; this.w = w; this.h = h; }
  face(box) { if (box) this.box = box; }
  points(p) { if (!this.pts && p?.length) { this.pts = p; this.at.pts = performance.now(); } }
  progress(step, f) { if (step !== this.step) { this.step = step; this.fs = 0; } this.f = clamp(f || 0); }

  /** Prepares the mesh: where every vertex is on the photo, where the generic head would be in the same pose, and which edges face the camera. */
  fit(fit) {
    if (this.mesh || !fit?.posed) return; const H = this.H, a = H.a, n = H.nHead, map = a.headToGeo, L = a.lines, raw = fit.posed, T = H.template, sx = this.w / fit.size[0], sy = this.h / fit.size[1], [fx, fy, cx, cy] = fit.K;
    const inv = new Uint16Array(n); for (let i = 0; i < n; i++) inv[map[i]] = i; const len = m => { let s = 0; for (let i = 0; i < L.length; i += 62) { const p = m(L[i]) * 3, q = m(L[i + 1]) * 3; s += Math.hypot(raw[p] - raw[q], raw[p + 1] - raw[q + 1], raw[p + 2] - raw[q + 2]); } return s; }, swap = len(i => inv[i]) < len(i => i); // edges are short in the right order
    const V = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = (swap ? inv[i] : i) * 3; V[i * 3] = raw[j]; V[i * 3 + 1] = raw[j + 1]; V[i * 3 + 2] = raw[j + 2]; }
    const A = align(T, V, n), P0 = new Float32Array(n * 2), P1 = new Float32Array(n * 2), px = (x, y, z, o, i) => { o[i * 2] = (fx * x / z + cx) * sx; o[i * 2 + 1] = (fy * y / z + cy) * sy; };
    for (let i = 0; i < n; i++) { const [x, y, z] = A(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]); px(x, y, z, P0, i); px(V[i * 3], V[i * 3 + 1], V[i * 3 + 2], P1, i); }
    const F = new Float32Array(n), R = a.ring; for (let i = 0; i < n; i++) { let X = 0, Y = 0, Z = 0; const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2]; for (let k = 0; k < 8; k++) { const p = R[i * 8 + k], q = R[i * 8 + (k + 1 & 7)]; if (p >= n || q >= n) continue; const ax = V[p * 3] - x, ay = V[p * 3 + 1] - y, az = V[p * 3 + 2] - z, bx = V[q * 3] - x, by = V[q * 3 + 1] - y, bz = V[q * 3 + 2] - z; X += ay * bz - az * by; Y += az * bx - ax * bz; Z += ax * by - ay * bx; } F[i] = -(X * x + Y * y + Z * z) / ((Math.hypot(X, Y, Z) || 1) * (Math.hypot(x, y, z) || 1)); }
    // the mesh ends in an open edge on the chest: its last rows fade out
    const seen = i => a.region[i * 8 + 7] >= 128, deg = new Uint8Array(n), rim = new Uint8Array(n).fill(9); let low = 9; for (let i = 0; i < L.length; i += 2) if (seen(L[i]) && seen(L[i + 1])) { deg[L[i]]++; deg[L[i + 1]]++; low = Math.min(low, T[L[i] * 3 + 1]); }
    for (let i = 0; i < n; i++) if (deg[i] && deg[i] < 4 && T[i * 3 + 1] < low + .09) rim[i] = 0; for (let k = 1; k < 7; k++) for (let i = 0; i < L.length; i += 2) { const p = L[i], q = L[i + 1]; if (rim[p] === k - 1 && rim[q] > k) rim[q] = k; else if (rim[q] === k - 1 && rim[p] > k) rim[p] = k; }
    const E = [[], [], []]; for (let i = 0; i < L.length; i += 2) { const p = L[i], q = L[i + 1]; if (!seen(p) || !seen(q)) continue; const f = Math.min(F[p], F[q]) * clamp((Math.max(rim[p], rim[q]) - 1) / 5); if (f > .04) E[f < .25 ? 0 : f < .55 ? 1 : 2].push(p, q); }
    let mx = 0, my = 0; for (let i = 0; i < n; i++) { mx += P1[i * 2] / n; my += P1[i * 2 + 1] / n; } const size = this.box ? Math.max(this.box[2], this.box[3]) : this.h / 2, D = new Float32Array(n); for (let i = 0; i < n; i++) D[i] = clamp(Math.hypot(P1[i * 2] - mx, P1[i * 2 + 1] - my) / size);
    this.mesh = { P0, P1, E, D, X: new Float32Array(n * 2) }; this.at.fit = performance.now(); if (!this.pts) this.points(fit.lm2d);
  }
  /** Resolves when the head has settled, so that a fast computer does not skip the best part. */
  settled() { const left = () => this.mesh && !calm.matches ? VIEW.end * 1000 - (performance.now() - this.at.fit) : 0; return left() > 0 ? new Promise(r => setTimeout(r, left())) : Promise.resolve(); }

  resize() { const r = this.c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * d), h = Math.round(r.height * d); this.d = d; if (w && h && (this.c.width !== w || this.c.height !== h)) { this.c.width = w; this.c.height = h; } }
  /** The part of the photo to show: all of it, or the head once it is known. */
  target() {
    const W = this.c.width, H = this.c.height; let x = this.w / 2, y = this.h / 2, s = Math.min(W / this.w, H / this.h); if (this.box && !this.whole) { const [a, b, w, h] = this.box; s = Math.max(s, Math.min(W / (w * 1.9), H / (h * 1.62), 3 * this.d)); x = a + w / 2; y = b + h * .5; }
    const fit = (c, len, view) => view >= len ? len / 2 : clamp(c, view / 2, len - view / 2); return { x: fit(x, this.w, W / s), y: fit(y, this.h, H / s), s };
  }
  /** Photo pixels to CSS pixels inside the canvas. */
  toCss(x, y) { const v = this.v || this.target(); return [((x - v.x) * v.s + this.c.width / 2) / this.d, ((y - v.y) * v.s + this.c.height / 2) / this.d]; }

  draw(now = performance.now()) {
    this.resize(); const { c, g, d } = this, W = c.width, H = c.height; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); if (!this.src || !W) return; const dt = Math.min(.1, (now - this.last) / 1000 || 0); this.last = now;
    const t = this.target(), v = this.v ||= t, k = calm.matches ? 1 : 1 - Math.exp(-dt * 4.2); v.s = Math.exp(lerp(Math.log(v.s), Math.log(t.s), k)); v.x = lerp(v.x, t.x, k); v.y = lerp(v.y, t.y, k);
    const X = x => (x - v.x) * v.s + W / 2, Y = y => (y - v.y) * v.s + H / 2, x0 = Math.max(0, X(0)), y0 = Math.max(0, Y(0)), x1 = Math.min(W, X(this.w)), y1 = Math.min(H, Y(this.h));
    g.save(); g.beginPath(); g.roundRect ? g.roundRect(x0, y0, x1 - x0, y1 - y0, 14 * d) : g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(this.src, X(0), Y(0), this.w * v.s, this.h * v.s);
    const since = a => a ? (now - a) / 1000 : -1, tp = since(this.at.pts), tf = since(this.at.fit), still = calm.matches, wire = tf < 0 ? 0 : still ? 1 : clamp(tf / VIEW.wire); this.fs = still ? this.f : lerp(this.fs, this.f, 1 - Math.exp(-dt * 3));
    const skin = Math.min(this.step === 'skin' ? this.fs : ['hair', 'done'].includes(this.step) ? 1 : 0, still || tf < 0 ? 1 : clamp((tf - VIEW.settle) * 1.4)), dim = .34 * Math.max(wire * (1 - skin), tp >= 0 && tf < 0 ? clamp(tp) * .6 : 0); if (dim > .004) { g.fillStyle = `rgba(8,8,8,${dim})`; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
    if (this.box && tp < 0 && !this.whole) this.bracket(g, X, Y, d);
    if (this.pts && tf < VIEW.settle) { // from the middle of the face outwards
      const P = this.pts, m = this.mid ||= [0, 1].map(k => { let s = 0; for (let i = k; i < P.length; i += 2) s += P[i]; return s / (P.length / 2); }), R = Math.max(...(this.box || [0, 0, 400, 400]).slice(2)) * .62, out = tf < 0 ? 1 : 1 - clamp((tf - .5) / .9), r = 1.15 * d; for (let i = 0; i < P.length; i += 2) { const q = still ? 1 : clamp(tp / VIEW.points * 2 - Math.hypot(P[i] - m[0], P[i + 1] - m[1]) / R); if (q <= 0) continue; g.fillStyle = `rgba(255,255,255,${.92 * q * out})`; const e = r * (2 - q); g.fillRect(X(P[i]) - e, Y(P[i + 1]) - e, e * 2, e * 2); }
    }
    if (this.mesh && wire > 0) {
      const M = this.mesh, B = M.X, n = B.length / 2; for (let i = 0; i < n; i++) { const e = still ? 1 : ease((tf - .35 - M.D[i] * .5) / (VIEW.settle - .85)); B[i * 2] = X(lerp(M.P0[i * 2], M.P1[i * 2], e)); B[i * 2 + 1] = Y(lerp(M.P0[i * 2 + 1], M.P1[i * 2 + 1], e)); }
      // the skin is read from top to bottom: what is done shows the photo again
      let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i += 9) { const y = B[i * 2 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; } lo = Math.max(lo, y0); hi = Math.min(hi, y1); const cut = lerp(lo, hi, skin), pass = (a, clip) => { if (a < .01) return; g.save(); if (clip) { g.beginPath(); g.rect(0, clip[0], W, clip[1] - clip[0]); g.clip(); } g.lineWidth = Math.max(.75, .62 * d); [.22, .42, .62].forEach((o, j) => { const E = M.E[j]; g.strokeStyle = `rgba(255,255,255,${o * a})`; g.beginPath(); for (let i = 0; i < E.length; i += 2) { const p = E[i] * 2, q = E[i + 1] * 2; g.moveTo(B[p], B[p + 1]); g.lineTo(B[q], B[q + 1]); } g.stroke(); }); g.restore(); };
      if (skin <= 0) pass(wire); else { pass(wire * .16, [0, cut]); if (skin < 1) { pass(wire, [cut, H]); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x0, cut - .75 * d, x1 - x0, 1.5 * d); } }
    } g.restore();
  }
  bracket(g, X, Y, d) { const [a, b, w, h] = this.box, p = .12, m = 16 * d, W = this.c.width - m, H = this.c.height - m, x = Math.max(m, X(0) + m, X(a - w * p)), y = Math.max(m, Y(0) + m, Y(b - h * p)), x2 = Math.min(W, X(this.w) - m, X(a + w * (1 + p))), y2 = Math.min(H, Y(this.h) - m, Y(b + h * (1 + p))), l = Math.min(x2 - x, y2 - y) * .14; g.strokeStyle = '#fff'; g.lineWidth = 2 * d; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (const [q, r, u, z] of [[x, y, 1, 1], [x2, y, -1, 1], [x2, y2, -1, -1], [x, y2, 1, -1]]) { g.moveTo(q + u * l, r); g.lineTo(q, r); g.lineTo(q, r + z * l); } g.stroke(); }
  /** The face cut out for the corner of the build-up. */
  portrait() { if (!this.src) return null; const c = document.createElement('canvas'); c.width = 240; c.height = 300; const [a, b, w, h] = this.box || [0, 0, this.w, this.h], s = Math.min(this.w, this.h * .8, Math.max(w * 1.7, h * 1.3)), x = clamp(a + w / 2 - s / 2, 0, this.w - s), y = clamp(b + h * .48 - s * .625, 0, this.h - s * 1.25), q = (this.src.width || this.w) / this.w; c.getContext('2d').drawImage(this.src, x * q, y * q, s * q, s * 1.25 * q, 0, 0, 240, 300); return c; }
}
/** Best turn, size and place that puts points T onto V (Horn 1987): returns a function for one point. */
function align(T, V, n) {
  const a = [0, 0, 0], b = [0, 0, 0], S = new Float64Array(9); let m = 0, tt = 0, vv = 0; for (let i = 0; i < n; i += 5, m++) for (let k = 0; k < 3; k++) { a[k] += T[i * 3 + k]; b[k] += V[i * 3 + k]; } for (let k = 0; k < 3; k++) { a[k] /= m; b[k] /= m; }
  for (let i = 0; i < n; i += 5) for (let j = 0; j < 3; j++) { const t = T[i * 3 + j] - a[j]; tt += t * t; vv += (V[i * 3 + j] - b[j]) ** 2; for (let k = 0; k < 3; k++) S[j * 3 + k] += t * (V[i * 3 + k] - b[k]); }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S, N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]], c = S.reduce((s, x) => s + Math.abs(x), 0) || 1; let q = [.5, .6, .4, .3];
  for (let i = 0; i < 300; i++) { const r = N.map((R, j) => R.reduce((s, x, k) => s + x * q[k], c * q[j])), l = Math.hypot(...r); q = r.map(x => x / l); } const [w, x, y, z] = q, s = Math.sqrt(vv / tt), R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)].map(v => v * s);
  return (X, Y, Z) => { X -= a[0]; Y -= a[1]; Z -= a[2]; return [R[0] * X + R[1] * Y + R[2] * Z + b[0], R[3] * X + R[4] * Y + R[5] * Z + b[1], R[6] * X + R[7] * Y + R[8] * Z + b[2]]; };
}
