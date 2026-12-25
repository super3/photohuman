// Glasses as shapes: styles and colours, lens outlines, the small meshes built from them and how a pair is fitted to a head. Pure functions of plain numbers, also used by the photo reader and in node.
const { hypot, min, max, abs, sqrt, PI, sin, cos, tan, atan2, sign, round, floor, ceil } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x)), mix = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Styles, in millimetres. lens: corners [x, y, radius] of the left lens seen from the front, x towards the temple, or [half width, half height] of an ellipse. gap = between the lenses.
 *  rim: width of an acetate rim [all round, extra above, extra at the outer side, extra below]; bridge: [height, half thickness, arch]; end: [height, reach, half height, slope] of the end pieces; eye: how far the pupils sit above the middle of the lens; arm: height of the arms at the front. */
export const FRAMES = {
  round: { label: 'Round', lens: [23.6, 22.8], gap: 20.5, rim: [3.2, .5, .2, .1], bridge: [6, 2.6, 1.6], end: [7.5, 4.8, 3.4, 0], eye: 2.5, arm: 8 },
  rectangle: { label: 'Rectangle', lens: [[26.8, 15.4, 5.5], [2, 17.2, 70], [-25, 14.6, 6.5], [-21.5, -14.6, 9], [2, -16.6, 60], [25, -14.6, 7.5]], gap: 17.5, rim: [2.8, 1.1, .8, .1], bridge: [5.5, 2.7, 1], end: [9, 4.6, 4.3, 0], eye: 2, arm: 10 },
  square: { label: 'Square', lens: [[27.4, 17.2, 6], [2, 19.8, 60], [-24.2, 17, 7.5], [-21.6, -3, 40], [-14.5, -18.6, 12], [4, -20.4, 50], [21.5, -17.2, 11], [25.6, 0, 60]], gap: 18, rim: [3.2, 2, 1.4, .2], bridge: [8, 3.2, 1.2], end: [13, 4.6, 5, .1], eye: 3, arm: 12, rivet: 1 },
  cateye: { label: 'Cat eye', lens: [[29.6, 17.6, 4.5], [6, 17.4, 60], [-22, 12.6, 9], [-20.6, -6, 24], [-11, -17.2, 14], [5, -18.8, 34], [20, -13.4, 16], [26.4, 2, 34]], gap: 18.5, rim: [2.5, 1.9, 1, 0], bridge: [6, 2.7, 1.3], end: [16.6, 6.4, 3.4, .62], eye: 2, arm: 8.5 },
  browline: { label: 'Browline', lens: [[26, 15.6, 7], [2, 18.8, 55], [-23.6, 15.6, 7.5], [-21.4, -4, 40], [-14, -17.8, 12], [3, -19.6, 45], [20.4, -16.4, 12], [25, 0, 50]], gap: 19, rim: [2.7, 2.6, 1.4, 0], bridge: [6.5, 1, 1.5], end: [11.8, 5, 4.2, 0], eye: 3, arm: 9.5, brow: 1, metal: 1 },
  aviator: { label: 'Aviator', lens: [[24.8, 20.6, 18], [2, 22, 60], [-25.6, 17.6, 15], [-24.4, 0, 40], [-14.5, -18.6, 22], [4, -26.4, 24], [20.6, -21.4, 20], [29.6, -4, 34], [29.4, 10, 26]], gap: 15.5, bridge: [6, .9, .8], bar: 15, end: [13, 5, 1.6, 0], eye: 6, arm: 3.4, metal: 1, natural: 'gold' },
  halfrim: { label: 'Half rim', lens: [[26.4, 13.6, 6], [2, 15.6, 70], [-24.4, 12.8, 7], [-21, -13, 9.5], [2, -15.2, 60], [24.4, -13, 8]], gap: 18, bridge: [5, .95, 1.4], end: [8.5, 5, 1.6, 0], eye: 2, arm: 3.6, metal: 1, half: 1, natural: 'gunmetal' },
  rimless: { label: 'Rimless', lens: [[25.6, 14.4, 9], [2, 16.8, 60], [-24, 13.8, 9.5], [-20.6, -13.2, 12], [2, -16.2, 50], [23.4, -13.6, 11]], gap: 18, bridge: [5, .95, 1.6], end: [5.5, 5, 1.6, 0], eye: 2, arm: 3.2, metal: 1, bare: 1, natural: 'silver' },
};
/** Colours. acetate: rgb (sRGB hex) with a pattern (3 = see-through, clear = how much light passes), metal: the colour of bridge, hinges and wire. `metal` alone makes thin wire frames of any style. */
export const COLORS = {
  black: { label: 'Black', acetate: '#0d0d0e', metal: 'silver', coat: 'black' }, tortoise: { label: 'Tortoiseshell', acetate: '#7a431c', second: '#170b06', pattern: 1, metal: 'gold', swatch: '#6f3f1d' }, brown: { label: 'Dark brown', acetate: '#3b2317', metal: 'gold', coat: 'brown' }, navy: { label: 'Navy', acetate: '#18233f', metal: 'silver', coat: 'navy' },
  wine: { label: 'Wine red', acetate: '#551520', metal: 'gold', coat: 'wine' }, green: { label: 'Bottle green', acetate: '#1d3527', metal: 'gold', coat: 'green' }, honey: { label: 'Honey', acetate: '#cfa272', pattern: 3, clear: .9, metal: 'gold', swatch: '#c08a52' }, grey: { label: 'Smoke grey', acetate: '#6f7377', pattern: 3, clear: .5, metal: 'silver', swatch: '#7b7f83' },
  gold: { label: 'Gold', metal: 'gold', swatch: '#c9a24f' }, silver: { label: 'Silver', metal: 'silver', swatch: '#b9bcc0' }, rose: { label: 'Rose gold', metal: 'rose', swatch: '#c08a74' }, gunmetal: { label: 'Gunmetal', metal: 'gunmetal', swatch: '#54575c' }, blackmetal: { label: 'Black metal', metal: 'black', swatch: '#1b1b1d' },
};
export const TINTS = { grey: { label: 'Grey', swatch: '#4a4c50' }, brown: { label: 'Brown', swatch: '#6b4a2e' }, green: { label: 'Green', swatch: '#4c5a48' }, blue: { label: 'Blue', swatch: '#4a6a8c' }, rose: { label: 'Rose', swatch: '#b06a6c' } };
/** Whether this style in this colour is made of sheet acetate or of wire. */
export const isWire = (style, color) => !!FRAMES[style]?.metal || !COLORS[color]?.acetate;

// ---------------------------------------------------------------- flat shapes
/** Closed outline of the left lens around its own middle, counter-clockwise, even steps. Notes the half width a and half height b. */
export function outline(S, step = 1.4) {
  let P = []; const L = S.lens; if (typeof L[0] === 'number') for (let i = 0; i < 180; i++) P.push([cos(i * PI / 90) * L[0], sin(i * PI / 90) * L[1]]);
  else L.forEach(([x, y, r], i) => { const p = L[(i + L.length - 1) % L.length], q = L[(i + 1) % L.length], l1 = hypot(p[0] - x, p[1] - y), l2 = hypot(q[0] - x, q[1] - y), a = [(p[0] - x) / l1, (p[1] - y) / l1], b = [(q[0] - x) / l2, (q[1] - y) / l2], t = min(r * sqrt((1 + a[0] * b[0] + a[1] * b[1]) / (1 - a[0] * b[0] - a[1] * b[1])), l1 * .49, l2 * .49); for (let k = 0; k <= 12; k++) { const u = k / 12, v = 1 - u; P.push([x + a[0] * t * v * v + b[0] * t * u * u, y + a[1] * t * v * v + b[1] * t * u * u]); } });
  P = even(P, 180); for (let k = 0; k < (typeof L[0] === 'number' ? 0 : 10); k++) P = P.map((p, i) => { const a = P[(i + 179) % 180], b = P[(i + 1) % 180]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
  const X = P.map(p => p[0]), Y = P.map(p => p[1]), x = (max(...X) + min(...X)) / 2, y = (max(...Y) + min(...Y)) / 2; S.a = max(...X) - x; S.b = max(...Y) - y; return even(P.map(p => [p[0] - x, p[1] - y]), max(24, round(length(P) / step)));
}
const length = P => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + hypot(q[0] - p[0], q[1] - p[1]); }, 0);
function even(P, n) { const L = length(P), o = []; let i = 0, a = 0; for (let k = 0; k < n; k++) { const w = k * L / n; for (; ;) { const p = P[i % P.length], q = P[(i + 1) % P.length], d = hypot(q[0] - p[0], q[1] - p[1]); if (a + d >= w || i > P.length * 2) { const t = d ? (w - a) / d : 0; o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); break; } a += d; i++; } } return o; }
/** An open line in even steps. */
function even2(P, step) { const o = [P[0]]; let left = step; for (let i = 1; i < P.length; i++) { let [x, y] = P[i - 1]; const [a, b] = P[i]; let d = hypot(a - x, b - y); while (d >= left) { const t = left / d; x += (a - x) * t; y += (b - y) * t; o.push([x, y]); d -= left; left = step; } left -= d; } return o; }
/** Signed distance to a closed outline, with the direction to it. */
function nearest(P, u, v) {
  let b = 1e9, X = 0, Y = 0, nx = 0, ny = 0; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], t = clamp(((u - p[0]) * dx + (v - p[1]) * dy) / (dx * dx + dy * dy)), x = p[0] + dx * t, y = p[1] + dy * t, d = (u - x) ** 2 + (v - y) ** 2; if (d < b) { b = d; X = x; Y = y; nx = dy; ny = -dx; } }
  const l = hypot(nx, ny); b = sqrt(b); return [(u - X) * nx + (v - Y) * ny < 0 ? -b : b, nx / l, ny / l];
}
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; }, box = (x, y, a, b, r) => { x = abs(x) - a + r; y = abs(y) - b + r; return hypot(max(x, 0), max(y, 0)) + min(max(x, y), 0) - r; };
/** Outlines where D changes sign, with the inside on the left: outer edges run counter-clockwise, holes clockwise. */
function* contours(D, [x0, y0, x1, y1], h) {
  const nx = ceil((x1 - x0) / h) + 1, ny = ceil((y1 - y0) / h) + 1, V = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) { if (j % 10 === 9) yield; for (let i = 0; i < nx; i++) V[j * nx + i] = D(x0 + i * h, y0 + j * h) || 1e-6; } yield;
  const next = new Map(), at = id => { const e = id >> 1, i = e % nx, j = e / nx | 0, a = V[e], b = V[id & 1 ? e + nx : e + 1], t = a / (a - b); return id & 1 ? [x0 + i * h, y0 + (j + t) * h] : [x0 + (i + t) * h, y0 + j * h]; };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const e = j * nx + i, c = [V[e], V[e + 1], V[e + nx + 1], V[e + nx]], id = [2 * e, 2 * (e + 1) + 1, 2 * (e + nx), 2 * e + 1]; for (let k = 0; k < 4; k++) if (c[k] < 0 && c[(k + 1) & 3] > 0) for (let q = 1; q < 4; q++) { const m = (k + 4 - q) & 3; if (c[m] > 0 && c[(m + 1) & 3] < 0) { next.set(id[k], id[m]); break; } } }
  const out = []; while (next.size) { const s = next.keys().next().value, L = []; let c = s; while (next.has(c)) { L.push(at(c)); const n = next.get(c); next.delete(c); c = n; } if (L.length > 8) out.push(L); } return out;
}
/** Ear clipping; loops[0] is the outer edge, the others are holes. Returns index triples into the joined point list. */
function fill(loops) {
  const P = loops.flat(), from = []; let o = 0; for (const l of loops) { from.push(o); o += l.length; } let ring = loops[0].map((_, i) => i); const area = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[c][0] - P[a][0]) * (P[b][1] - P[a][1]);
  const holes = loops.slice(1).map((l, k) => { const f = from[k + 1]; let m = 0; l.forEach((p, i) => { if (p[0] > l[m][0]) m = i; }); return { f, l, m }; }).sort((a, b) => b.l[b.m][0] - a.l[a.m][0]);
  for (const { f, l, m } of holes) { const p = l[m]; let best = -1, bd = 1e9; const cut = (a, b) => ring.some((q, i) => { const r = ring[(i + 1) % ring.length]; if (q === b || r === b) return false; const A = P[q], B = P[r], C = p, E = P[b], s = (X, Y, Z) => (Y[0] - X[0]) * (Z[1] - X[1]) - (Z[0] - X[0]) * (Y[1] - X[1]); return s(A, B, C) * s(A, B, E) < 0 && s(C, E, A) * s(C, E, B) < 0; }); ring.forEach((q, i) => { const d = hypot(P[q][0] - p[0], P[q][1] - p[1]); if (d < bd && P[q][0] > p[0] && !cut(f + m, q)) { bd = d; best = i; } }); if (best < 0) continue; const h = l.map((_, i) => f + (m + i) % l.length); ring = [...ring.slice(0, best + 1), ...h, h[0], ...ring.slice(best)]; }
  const T = []; let n = ring.length, i = 0, miss = 0; const inside = (a, b, c, p) => area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0;
  while (n > 3 && miss <= n) { // short diagonals first, so that the triangles go straight across the rim
    const a = ring[(i + n - 1) % n], b = ring[i % n], c = ring[(i + 1) % n]; let ok = area(a, b, c) > 1e-9 && (miss > n / 2 || hypot(P[a][0] - P[c][0], P[a][1] - P[c][1]) < 7); if (ok) for (let k = 0; k < n; k++) { const q = ring[k]; if (q !== a && q !== b && q !== c && (P[q][0] !== P[a][0] || P[q][1] !== P[a][1]) && (P[q][0] !== P[c][0] || P[q][1] !== P[c][1]) && (P[q][0] !== P[b][0] || P[q][1] !== P[b][1]) && inside(a, b, c, q)) { ok = false; break; } }
    if (ok) { T.push([a, b, c]); ring.splice(i % n, 1); n--; miss = 0; i = (i + 1) % n; } else { i = (i + 1) % n; miss++; }
  } if (n === 3) T.push([ring[0], ring[1], ring[2]]); return T;
}

// ---------------------------------------------------------------- meshes
export const MAT = { acetate: 0, metal: 1, pad: 2, tip: 3, edge: 4 };
class Mesh {
  constructor() { this.P = []; this.T = []; this.M = []; this.I = []; }
  vert(p, t, m) { this.P.push(p); this.T.push(t); this.M.push(m); return this.P.length - 1; }
  /** Turns the faces added since `from` the right way out: a closed piece has positive volume. */
  close(from) { let v = 0; const { P, I } = this; for (let i = from; i < I.length; i += 3) v += dot(P[I[i]], cross(P[I[i + 1]], P[I[i + 2]])); if (v < 0) for (let i = from; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]]; }
  /** Rows of points joined to a skin; row: true closes each row, ends: true closes the first and last row with a cap. */
  skin(rows, mat, tex, { loop = false, ends = true } = {}) {
    const from = this.I.length, id = rows.map((r, j) => r.map((p, i) => this.vert(p, tex(j, i), mat))), m = rows[0].length, n = rows.length; for (let j = 0; j < n - (loop ? 0 : 1); j++) for (let i = 0; i < m; i++) { const a = id[j][i], b = id[j][(i + 1) % m], c = id[(j + 1) % n][(i + 1) % m], d = id[(j + 1) % n][i]; this.I.push(a, b, c, a, c, d); }
    if (!loop && ends) for (const [r, j, s] of [[id[0], 0, 1], [id[n - 1], n - 1, 0]]) { const c = this.vert(rows[j].reduce((a, p) => add(a, p, 1 / m), [0, 0, 0]), tex(j, 0), mat); for (let i = 0; i < m; i++) s ? this.I.push(c, r[(i + 1) % m], r[i]) : this.I.push(c, r[i], r[(i + 1) % m]); } this.close(from);
  }
  /** A bar along a path. size(t) -> [height, thickness, corner radius], t = 0..1 along the path; `up` = direction of the height. */
  bar(path, up, size, mat, { loop = false, ends = 1, tex0 = 0 } = {}) {
    const n = path.length, rows = [], tex = []; let s = 0; const T = path.map((p, i) => norm(sub(path[loop ? (i + 1) % n : min(n - 1, i + 1)], path[loop ? (i + n - 1) % n : max(0, i - 1)]))), put = (p, t, f, k) => { const u0 = typeof up === 'function' ? up(f, p) : up, side = norm(cross(u0, t)), u = cross(t, side), [h, w, r0] = size(f), r = min(r0, h / 2, w / 2) * .999, H = h / 2 * k, W = w / 2 * k, R = r * k, row = []; for (const [a, b, q] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (const e of [0, 1, 2]) { const g = (q + e / 2) * PI / 2; row.push(add(add(p, side, a * (W - R) + cos(g) * R), u, b * (H - R) + sin(g) * R)); } rows.push(row); tex.push([s, h, w]); };
    path.forEach((p, i) => { if (i) s += hypot(...sub(p, path[i - 1])); const f = i / (n - 1), [h, w] = size(f), e = min(h, w) / 2 * ends; if (!loop && !i && ends) { put(add(p, T[0], -e * .92), T[0], 0, .45); put(add(p, T[0], -e * .6), T[0], 0, .82); } put(p, T[i], f, 1); if (!loop && i === n - 1 && ends) { put(add(p, T[i], e * .6), T[i], 1, .82); put(add(p, T[i], e * .92), T[i], 1, .45); } });
    this.skin(rows, mat, (j, i) => [tex0 + tex[j][0], (i % 12 < 6 ? 1 : -1) * tex[j][1] / 2, (i + 3) % 12 < 6 ? 2 : -2], { loop });
  }
  /** Ellipsoid with half axes along three directions. */
  egg(c, X, Y, Z, mat, n = 12) { const rows = []; for (let j = 0; j < 7; j++) { const a = (.06 + .88 * j / 6) * PI, y = cos(a), r = sin(a); rows.push(Array.from({ length: n }, (_, i) => { const b = i / n * 2 * PI; return add(add(add(c, X, r * cos(b)), Z, r * sin(b)), Y, y); })); } this.skin(rows, mat, (j, i) => [i, j, 0]); }
  /** A sheet cut out along the zero line of D, `d` thick, edges rounded by r. to(u, v, w) puts a flat point into space. */
  *sheet(D, area, d, r, to, mat, key) {
    let c = SHEETS.get(key); if (!c) { c = yield* this._cut(D, area, d, r); yield; if (SHEETS.size > 40) SHEETS.clear(); SHEETS.set(key, c); } const o = this.P.length; this.N ||= []; c.P.forEach((p, i) => { const e = .4, [u, v, w] = p, x = norm(sub(to(u + e, v, w), to(u - e, v, w))), y = norm(sub(to(u, v + e, w), to(u, v - e, w))), z = cross(x, y), m = c.N[i]; this.N[this.vert(to(u, v, w), p, mat)] = norm([0, 1, 2].map(k => x[k] * m[0] + y[k] * m[1] + z[k] * m[2])); }); for (const [a, n] of c.parts) { const from = this.I.length; for (let i = a; i < a + n; i++) this.I.push(o + c.I[i]); this.close(from); }
  }
  *_cut(D, area, d, r) {
    const out = { P: [], N: [], I: [], parts: [] }, G = (p, e = .05) => { const x = (D(p[0] + e, p[1]) - D(p[0] - e, p[1])) / (2 * e), y = (D(p[0], p[1] + e) - D(p[0], p[1] - e)) / (2 * e), l = hypot(x, y) || 1; return [x / l, y / l, l]; }, wind = L => L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    const loops = (yield* contours(D, area, .8)).map(L => { L = even(L, max(16, round(length(L) / 1.25))); for (let k = 0; k < 2; k++) L = L.map(p => { const g = G(p), e = clamp(D(p[0], p[1]) / g[2], -.5, .5); return [p[0] - g[0] * e, p[1] - g[1] * e]; }); let N = L.map(p => G(p)), R = L.map((p, i) => { const q = -D(p[0] - N[i][0] * r, p[1] - N[i][1] * r); return q < r * .97 ? max(.12, (r + q) * .45) : r; }); for (let k = 0; k < 3; k++) R = R.map((v, i) => min(v, (R[(i + 1) % R.length] + v + R[(i + R.length - 1) % R.length]) / 3)); return { L, N, R, w: wind(L) }; }).sort((a, b) => b.w - a.w); yield;
    const outer = loops.filter(l => l.w > 0), holes = loops.filter(l => l.w < 0); // front to back: how far in and how deep each ring lies
    const prof = [[1, 0], [.62, .06], [.26, .3], [.05, .66], [0, 1]], rings = [...prof.map(([a, b]) => [a, b, 1]), ...prof.slice().reverse().map(([a, b]) => [a, b, -1])];
    for (const o of outer) { const mine = outer.length > 1 ? holes.filter(h => pointIn(h.L[0], o.L)) : holes, set = [o, ...mine], from = out.I.length, base = [[], []], cap = set.map(({ L, N, R }) => L.map((p, i) => [p[0] - N[i][0] * R[i], p[1] - N[i][1] * R[i]]));
      for (const { L, N, R } of set) { const id = rings.map(([a, b, s]) => L.map((p, i) => { const q = [p[0] - N[i][0] * R[i] * a, p[1] - N[i][1] * R[i] * a], w = s * (d / 2 - R[i] * b); out.P.push([q[0], q[1], w]); out.N.push([N[i][0] * (1 - a), N[i][1] * (1 - a), s * (1 - b)]); return out.P.length - 1; })); base[0].push(...id[0]); base[1].push(...id.at(-1)); const n = L.length; for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = id[k][i], b = id[k + 1][i], c = id[k + 1][j], e = id[k][j]; out.I.push(a, b, c, a, c, e); } }
      for (const [a, b, c] of fill(cap)) out.I.push(base[0][a], base[0][b], base[0][c], base[1][a], base[1][c], base[1][b]); out.parts.push([from, out.I.length - from]); } return out;
  }
  /** position (m) 3, normal 3, pattern place 3, material 1 per vertex. */
  finish(scale, at) {
    const { P, T, M, I } = this, given = this.N || [], n = P.length, N = new Float32Array(n * 3), o = new Float32Array(n * 10); for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i], I[i + 1], I[i + 2]], g = cross(sub(P[b], P[a]), sub(P[c], P[a])); for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v * 3 + k] += g[k]; }
    for (let i = 0; i < n; i++) { const g = given[i] || norm([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]); for (let k = 0; k < 3; k++) { o[i * 10 + k] = P[i][k] * scale + at[k]; o[i * 10 + 3 + k] = g[k]; o[i * 10 + 6 + k] = T[i][k]; } o[i * 10 + 9] = M[i]; } return { data: o, index: Uint16Array.from(I), n };
  }
}
const SHEETS = new Map();
const pointIn = ([x, y], P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
/** Smooth curve through points, in steps of about `step`. */
function curve(C, step) {
  const o = [], n = C.length; for (let i = 0; i < n - 1; i++) { const a = C[max(0, i - 1)], b = C[i], c = C[i + 1], d = C[min(n - 1, i + 2)], L = hypot(...sub(c, b)), m = max(1, round(L / step)), da = hypot(...sub(b, a)) || L, dd = hypot(...sub(d, c)) || L; for (let k = 0; k < m; k++) { const t = k / m, t2 = t * t, t3 = t2 * t; o.push([0, 1, 2].map(e => { const m0 = (c[e] - a[e]) / (L + da) * L, m1 = (d[e] - b[e]) / (L + dd) * L; return (2 * t3 - 3 * t2 + 1) * b[e] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[e] + (t3 - t2) * m1; })); } } o.push(C[n - 1]); return o;
}

// ---------------------------------------------------------------- the head, as seen from the front and from the sides
/** Which triangles of the head matter, chosen once on the template. tri: 3 geometry indices per triangle; region: 8 bytes per vertex. */
export function headParts(tpl, tri, region, eyes) {
  const ey = (eyes[0][1] + eyes[1][1]) / 2, ez = (eyes[0][2] + eyes[1][2]) / 2, front = [], side = [[], []], ear = [[], []]; for (let t = 0; t < tri.length; t += 3) {
    const v = [tri[t], tri[t + 1], tri[t + 2]], x = (tpl[v[0] * 3] + tpl[v[1] * 3] + tpl[v[2] * 3]) / 3, y = (tpl[v[0] * 3 + 1] + tpl[v[1] * 3 + 1] + tpl[v[2] * 3 + 1]) / 3 - ey, z = (tpl[v[0] * 3 + 2] + tpl[v[1] * 3 + 2] + tpl[v[2] * 3 + 2]) / 3 - ez; if (v.some(i => region[i * 8 + 2] > 60 || region[i * 8 + 4] || region[i * 8 + 5])) continue; const e = v.reduce((s, i) => s + region[i * 8 + 1], 0) / 3 > 90, q = x > 0 ? 0 : 1;
    if (z > -.03 && y > -.075 && y < .06 && abs(x) < .082 && !e) front.push(...v); if (abs(x) > .035 && z < .02 && z > -.15 && y > -.085 && y < .055) (e ? ear : side)[q].push(...v);
  } return { front, side, ear };
}
/** Millimetre grid. pick keeps the larger (1) or smaller (-1) value. */
function raster(tri, f, [x0, y0, w, h], pick) {
  const G = new Float32Array(w * h).fill(NaN), p = [[], [], []]; for (let t = 0; t < tri.length; t += 3) { for (let k = 0; k < 3; k++) f(tri[t + k], p[k]); const [a, b, c] = p, d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (abs(d) < 1e-6) continue;
    const X0 = max(0, ceil(min(a[0], b[0], c[0]) - x0)), X1 = min(w - 1, floor(max(a[0], b[0], c[0]) - x0)), Y0 = max(0, ceil(min(a[1], b[1], c[1]) - y0)), Y1 = min(h - 1, floor(max(a[1], b[1], c[1]) - y0)); for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const u = ((x + x0 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + y0 - a[1])) / d, v = ((b[0] - a[0]) * (y + y0 - a[1]) - (x + x0 - a[0]) * (b[1] - a[1])) / d; if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue; const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]), i = y * w + x; if (!(G[i] === G[i]) || (z - G[i]) * pick > 0) G[i] = z; } }
  return G;
}
const look = (G, [x0, y0, w, h], none) => (x, y) => { x = clamp(x - x0, 0, w - 1.001); y = clamp(y - y0, 0, h - 1.001); const i = floor(x), j = floor(y), a = x - i, b = y - j, k = j * w + i; let s = 0, n = 0; for (const [o, f] of [[0, (1 - a) * (1 - b)], [1, a * (1 - b)], [w, (1 - a) * b], [w + 1, a * b]]) if (G[k + o] === G[k + o]) { s += G[k + o] * f; n += f; } return n > .02 ? s / n : none; };
/** Fills holes from their borders. */
function mend(G, w, h) { for (let k = 0; k < 40; k++) { const o = G.slice(); let any = false; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (o[i] === o[i]) continue; let s = 0, n = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, v = y + b; if (u >= 0 && v >= 0 && u < w && v < h && o[v * w + u] === o[v * w + u]) { s += o[v * w + u]; n++; } } if (n) { G[i] = s / n; any = true; } } if (!any) break; } return G; }
const FA = [-80, -70, 161, 125], SA = [-130, -55, 150, 85]; // x, y | z, y of the grids, millimetres from the middle between the eyes

/** Everything about one head that the fit needs, in millimetres from the point between the eyes. rest: positions (m), eyes: [[x, y, z, r] x 2]. */
export const measure = (...a) => drain(measuring(...a));
export function* measuring(rest, eyes, parts) {
  const [L, R] = eyes, o = [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2, (L[2] + R[2]) / 2], f = s => (i, p) => { p[0] = (rest[i * 3 + 2] - o[2]) * 1e3; p[1] = (rest[i * 3 + 1] - o[1]) * 1e3; p[2] = (rest[i * 3] - o[0]) * 1e3 * s; }, Z = look(raster(parts.front, (i, p) => { p[0] = (rest[i * 3] - o[0]) * 1e3; p[1] = (rest[i * 3 + 1] - o[1]) * 1e3; p[2] = (rest[i * 3 + 2] - o[2]) * 1e3; }, FA, 1), FA, -99), sides = [];
  for (const [q, s] of [1, -1].entries()) { yield; sides.push({ skin: look(mend(raster(parts.side[q], f(s), SA, 1), SA[2], SA[3]), SA, 0), ear: look(raster(parts.ear[q], f(s), SA, -1), SA, NaN) }); }
  return { o, Z, sides, pd: (L[0] - R[0]) * 1e3, roll: atan2(L[1] - R[1], L[0] - R[0]), eyeR: L[3] * 1e3, dz: (L[2] - R[2]) * 1e3 };
}
/** The groove between ear and skull on one side: where the arm rests and how it goes down behind the ear. */
function earRest({ skin, ear }, t) {
  const top = []; for (let z = -52; z >= -118; z--) { let y = 24, hit = -99, any = false; for (; y > -38; y--) { const e = ear(z, y); if (e !== e) continue; any = true; if (e - skin(z, y) < t + 1) { hit = y; break; } } top.push(any ? hit : -99); }
  const y1 = max(...top), zi = i => -52 - i; let i1 = 0; top.forEach((y, i) => { if (y >= y1 - 2.5) i1 = i; }); if (y1 < -90) return { y: 0, z: -84, turn: .8 }; return { y: y1 + 1, z: zi(i1), top, lock: z => top[clamp(round(-52 - z), 0, top.length - 1)] };
}

/** Generators below work in steps of a few milliseconds; this runs one to its end. */
function drain(it) { let r; do r = it.next(); while (!r.done); return r.value; }
/** One pair, fitted. head: measure(); o: {style, wire, clear, size, height (mm up or down the nose), lashes (length factor)}. Returns the frame and lens meshes (metres, rest space) and what the fit found. */
export const buildGlasses = (...a) => drain(fitting(...a));
/** The same in steps of a few milliseconds. */
export function* fitting(head, { style, wire = false, clear = false, size = 1, height = 0, lashes = 1, plan = false }) {
  const S = FRAMES[style], { Z, sides, pd } = head, thin = wire, bare = !!S.bare, d = thin ? 2 : 3.9, back = -d / 2, RD = 150, RW = 310;
  // ---- size: as wide as this head at the temples
  const wide = [0, 1].reduce((s, q) => s + sides[q].skin(-14, 6), 0) / 2, k = clamp(.5 + .5 * wide / 60.5, .94, 1.08) * size, C = outline(S), rim = thin ? 1.1 : 0, rw = (nu, nv) => thin ? rim : S.rim[0] + S.rim[1] * max(0, nv) ** 1.5 + S.rim[2] * max(0, nu) ** 2 + S.rim[3] * max(0, -nv);
  const roll = clamp(head.roll, -.06, .06) * .7, cr = cos(roll), sr = sin(roll);
  const place = (gap, tilt, y0) => { const cx = gap / 2 + S.a, ct = cos(tilt), st = sin(tilt), zf = (u, v) => { const e = abs(u) - cx, q = (S.a * S.a + S.b * S.b) / 2; return (u * k) ** 2 / (-2 * RW) + max(-1.6, (q - e * e - v * v) * k * k / (2 * RD)); }; return { cx, zf, y0, tilt, gap, z: 0, to(u, v, w) { const h = w + zf(u, v), x = u * k, y = v * k * ct - h * st; return [x * cr - y * sr, y0 + x * sr + y * cr, this.z + v * k * st + h * ct]; } }; };
  // ---- place: as close as nose, cheeks and brows allow, never nearer to the eye than lashes reach
  const need = max(12, 3 + 9.4 * lashes) + head.eyeR, N = C.map((p, i) => { const a = C[(i + 1) % C.length], b = C[(i + C.length - 1) % C.length], l = hypot(a[0] - b[0], a[1] - b[1]); return [(a[1] - b[1]) / l, (b[0] - a[0]) / l]; }), gapOf = F => {
    let z = need - F.to(pd / 2 / k, S.eye, back)[2]; const touch = (p, c) => { z = max(z, Z(p[0], p[1]) + c - p[2]); }; for (let i = 0; i < C.length; i += 2) for (const s of [1, -1]) { const w = S.brow && C[i][1] > -1 ? S.rim[0] + S.rim[1] * max(0, N[i][1]) : rw(...N[i]), c = C[i][1] > 0 ? 2.2 : 1.1, near = abs(F.cx + C[i][0]) < 16 ? .5 : c; for (const e of bare ? [0] : [0, w]) touch(F.to(s * (F.cx + C[i][0] + N[i][0] * e), C[i][1] + N[i][1] * e, S.brow ? -1.8 : back), near); }
    const b = S.bridge; for (let u = 0; u <= F.gap / 2; u += 2) for (const s of [1, -1]) for (const v of [-b[1], b[1]]) touch(F.to(s * u, b[0] + b[2] + v, back - (thin ? -2 : 0)), .5); return z;
  };
  let F = null, best = 1e9; const y0 = -S.eye * k + height; for (const e of [0, 1, 2, 3, 4, 5]) for (const t of [5, 7, 9, 11]) for (const up of [0, 1.5]) { const f = place(S.gap + e, t * PI / 180, y0 + up), z = gapOf(f), cost = z + f.zf(pd / 2 / k, S.eye) + e * .45 + abs(t - 8) * .12 + up * .5; if (cost < best) { best = cost; F = f; f.z = z; } }
  if (plan) return { S, F, C, N, k, rw }; yield;
  const M = new Mesh(), W = new Mesh(), B = clear ? W : M, body = MAT.acetate, to = F.to.bind(F), { cx, gap } = F, info = { k, gap, tilt: F.tilt * 180 / PI, vertex: to(pd / 2 / k, S.eye, back)[2] - head.eyeR, z: F.z };
  // ---- front
  const [bv, bh, ba] = S.bridge, [ev, er, eh, es] = S.end, dist = (u, v) => nearest(C, abs(u) - cx, v), oi = C.reduce((b, p, i) => p[0] > 0 && abs(p[1] - ev) < abs(C[b][1] - ev) ? i : b, C.findIndex(p => p[0] > 0)), eu = cx + C[oi][0], endU = eu + rw(1, 0) + er; let hinge;
  const lens = bare ? C : C.map((p, i) => [p[0] + N[i][0] * .4, p[1] + N[i][1] * .4]), rail = s => C.map((p, i) => to(s * (cx + p[0] + N[i][0] * rim / 2), p[1] + N[i][1] * rim / 2, 0));
  if (!thin) {
    const D = (u, v) => { u = abs(u); const [q, nu, nv] = dist(u, v), arch = ba * (1 - min(1, u / (gap / 2)) ** 2); let r = q - rw(nu, nv); r = smin(r, box(u, v - bv - arch, gap / 2 + 1.5, bh, min(bh, 2) * .9), 5); r = smin(r, box(u - (eu + endU) / 2, (v - ev - (u - eu) * es) / hypot(1, es), (endU - eu) / 2, eh, 1.6), 3.5); return max(r, -q); };
    yield* B.sheet(D, [-endU - 2, -S.b - 9, endU + 2, S.b + 14], d, 1.15, to, body, `${style} ${gap}`); hinge = { u: endU - 1.95, v: ev + (endU - eu - 2) * es, w: back + .6 };
  } else if (!bare) for (const s of [1, -1]) { const R = rail(s); if (!S.half && !S.brow) { M.bar(R, () => [0, 0, 1], () => [d, 1.25, .55], MAT.metal, { loop: true }); continue; } const top = C.map((p, i) => i).filter(i => S.half ? C[i][1] > -S.b * .18 : sm(-.12, .42, N[i][1] + .28 * N[i][0]) < .55), at = top.findIndex((v, i) => i && v !== top[i - 1] + 1), run = at > 0 ? [...top.slice(at), ...top.slice(0, at)] : top; M.bar(run.map(i => R[i]), () => [0, 0, 1], () => [d, S.half ? 1.5 : 1.25, .6], MAT.metal); if (S.half) W.bar(C.map((p, i) => i).filter(i => C[i][1] < 0).map(i => to(s * (cx + C[i][0]), C[i][1], 0)), () => [0, 0, 1], () => [1.9, .3, .14], MAT.edge); }
  if (S.brow) { // acetate over the upper half of a wire rim
    const D = (u, v) => { u = abs(u); const [q, nu, nv] = dist(u, v), w = mix(-1.2, S.rim[0] + S.rim[1] * max(0, nv), sm(-.12, .42, nv + .28 * nu)); let r = max(q - w, -q - .6); r = smin(r, box(u - (eu + endU) / 2, v - ev, (endU - eu) / 2, eh, 1.6), 3); return max(r, -q - .6, -(u - gap / 2 + 1.2)); };
    yield* B.sheet(D, [-endU - 2, -S.b - 4, endU + 2, S.b + 12], 3.6, 1.05, to, body, `${style} brow ${gap}`); hinge = { u: endU - 1.8, v: ev, w: -1.2 };
  }
  /** The inner side of the lens at height v: [u, direction outwards]. */
  const inner = v => { let b = null; C.forEach((p, i) => { const j = (i + 1) % C.length, q = C[j]; if (p[0] > 0 || (p[1] - v) * (q[1] - v) > 0 || p[1] === q[1]) return; const t = (v - p[1]) / (q[1] - p[1]); b = [cx + mix(p[0], q[0], t), mix(N[i][0], N[j][0], t), mix(N[i][1], N[j][1], t)]; }); return b || [nasal(v), -1, 0]; };
  const nasal = v => { let b = 0; C.forEach((p, i) => { if (p[0] < 0 && (C[b][0] >= 0 || abs(p[1] - v) < abs(C[b][1] - v))) b = i; }); return cx + C[b][0]; }; // where the inner side of the lens is at height v
  if (thin) {
    const arc = (v, rise, out, h) => { const u = nasal(v) - (bare ? -2.6 : rim * .6), P = []; for (let i = 0; i <= 14; i++) { const t = i / 7 - 1, q = 1 - t * t; P.push(to(t * u, v + rise * q ** .8, out * q ** .6 + (bare ? 1.3 * (1 - q) : 0))); } M.bar(P, [0, 1, 0], () => h, MAT.metal, { ends: bare ? 1 : 0 }); };
    arc(bv, ba, 1.6, [S.metal ? bh * 2 : 1.9, 1.5, .6]); if (S.bar) arc(S.bar, .3, .6, [1.5, 1.4, .7]);
  }
  if (bare) for (const s of [1, -1]) { W.bar(C.map((p, i) => to(s * (cx + p[0]), p[1], 0)), () => [0, 0, 1], () => [1.9, .3, .14], MAT.edge, { loop: true }); for (const u of [nasal(bv) + 2.4, eu - 2.6]) { const v = u < cx ? bv : ev, c = to(s * u, v, 1.5), n = norm(sub(to(s * u, v, 3), c)), x = norm(cross([0, 1, 0], n)); M.egg(c, x.map(e => e * 1.5), cross(n, x).map(e => e * 1.5), n.map(e => e * .8), MAT.metal, 10); } }
  yield;
  // ---- nose pads: on the side of the nose, turned to lie flat on it
  const pads = [1, -1].map(s => {
    const v = -S.eye - 5.5 + (S.b > 21 ? 1 : 0), py = F.y0 + v * k * cos(F.tilt), zr = to(0, v, back)[2] - (thin ? 2.6 : 3); let x = 3.5; const h = x => Z(s * x, py); while (x < 15 && h(x) > zr) x += .25; const gx = (h(x + 1.5) - h(max(0, x - 1.5))) / (x + 1.5 - max(0, x - 1.5)), gy = (Z(s * x, py + 2.5) - Z(s * x, py - 2.5)) / 5, n = norm([-gx * s, -gy, 1]), c0 = [s * x, py, h(x)], up = norm(sub([0, 1, 0], n.map(e => e * n[1]))), across = cross(up, n), root = to(s * (nasal(v + 3) - .5), v + 3, -.4);
    if (thin) { const c = add(c0, n, 1.5); W.egg(c, across.map(e => e * 3.5), up.map(e => e * 6.4), n.map(e => e * 1.25), MAT.pad, 16); const hold = add(c, n, 1.1); M.bar(curve([root, add(add(root, [0, 0, -1], 2.6), [s, 0, 0], .9), add(add(hold, n, 1.3), [0, 1, 0], 1.4), hold], 1), [0, 1, .3], () => [.95, .95, .5], MAT.metal); M.egg(hold, across.map(e => e * 1.5), up.map(e => e * 1.8), n.map(e => e * .7), MAT.metal, 10); }
    else { // acetate: a fin that grows out of the inner side of the rim and leans on the nose
      const m = 12, at = (v, y) => { let x = 3.5; const h = x => Z(s * x, y); while (x < 15 && h(x) > zr) x += .25; return x; }, V = Array.from({ length: m + 1 }, (_, j) => v + (j / m * 2 - 1) * 7.6), Y = V.map(v => F.y0 + v * k * cos(F.tilt)); let X = V.map((v, j) => at(v, Y[j])); for (let r = 0; r < 4; r++) X = X.map((x, j) => (X[max(0, j - 1)] + 2 * x + X[min(m, j + 1)]) / 4);
      const R = V.map(v => { const [u, nu, nv] = inner(v), w = rw(nu, nv) * .55; return to(s * (u + nu * w), v + nv * w, back * .3); }), rows = V.map((_, j) => { const a = j / m * 2 - 1, grow = a > 0 ? (1 - a ** 1.7) ** 1.25 : (1 - (-a) ** 2.4) ** .8, T = add([s * X[j], Y[j], Z(s * X[j], Y[j])], n, .5), P = R[j], e = [0, 1, 2].map(i => mix(P[i], T[i], grow)), dir = norm(sub(T, P)), l = hypot(...sub(e, P)), up = norm(sub(R[min(m, j + 1)], R[max(0, j - 1)])), side = norm(cross(up, dir)), th = .5 + .5 * grow; return Array.from({ length: 16 }, (_, i) => { const b = i / 16 * 2 * PI, c = cos(b), f = sign(c) * abs(c) ** .55, t = (f + 1) / 2; return add(add(P, dir, t * (l + 1.5) - .8), side, sin(b) * mix(1.85, 1.2, t) * th); }); });
      B.skin(rows, MAT.acetate, (j, i) => [rows[j][i][0] / k, (rows[j][i][1] - F.y0) / k, rows[j][i][2] - F.z]);
    } return { x, c0, n };
  }); yield;
  // ---- arms
  const ah = S.arm * (thin ? S.metal && !S.brow ? 1 : .32 : 1), sheetArm = !thin || !!S.brow; info.ears = []; info.arms = [];
  for (const [q, s] of [1, -1].entries()) {
    const E = sides[q], th = sheetArm ? 3.4 : 1.35, tipT = sheetArm ? 3 : 3.2, tipH = sheetArm ? 5.2 : 4.2, rest = earRest(E, tipT), P0 = sheetArm ? to(s * hinge.u, hinge.v, hinge.w) : to(s * (eu + rim), ev, 0), turn = sheetArm ? null : to(s * (eu + rim + er), ev, -.6), H = sheetArm ? P0 : add(turn, [0, 0, -1], 3); const ye = rest.y + tipH / 2 - .6, ze = rest.z;
    // side view: a straight line to the top of the ear; from above: a string pulled tight round the temple
    const n = 26, zs = Array.from({ length: n + 1 }, (_, i) => mix(H[2], ze, i / n)), ys = zs.map((_, i) => mix(H[1], ye, i / n)), hh = i => sheetArm ? mix(ah, tipH, sm(.1, .95, i / n)) / 2 : mix(ah, tipH, sm(.7, .85, i / n)) / 2, tt = i => (sheetArm ? mix(th, tipT, i / n) : i / n > .78 ? tipT : th) / 2, lo = zs.map((z, i) => { let x = 0; for (const e of [-1, -.4, .4, 1]) x = max(x, E.skin(z, ys[i] + e * hh(i))); return x + tt(i) + .45; });
    const xs = lo.slice(); xs[0] = abs(H[0]); for (let i = 1; i < n; i++) { for (let a = 0; a < i; a++) for (let b = i + 1; b <= n; b++) { const x = (a ? lo[a] : xs[0]) + ((lo[b]) - (a ? lo[a] : xs[0])) * (i - a) / (b - a); if (x > xs[i]) xs[i] = x; } } for (let r = 0; r < 6; r++) for (let i = 1; i < n; i++) xs[i] = max(lo[i], (xs[i - 1] + xs[i] * 2 + xs[i + 1]) / 4);
    // behind the ear: down close to the line where it grows out of the head, so that the ear hides most of it
    const grown = y => { let b = 99; for (let e = -1.5; e <= 1.5; e += 1.5) for (let z = -60; z >= -122; z--) { const q = E.ear(z, y + e); if (q === q && q - E.skin(z, y + e) < 2.6) b = min(b, z); } return b; }, slope = (ye - H[1]) / (ze - H[2]), way = [[ze + 12, ye + slope * 12], [ze + 4, ye + slope * 4], [ze, ye]]; for (let y = ye - 3; y > ye - 36; y -= 3) { const g = grown(y), p = way.at(-1); way.push([min(ze - .5, max(p[0] - 4.5, min(p[0] + .8, g < 90 ? g - tipH / 2 - .7 : p[0]))), y]); }
    let T = even2(way, 1.5); for (let r = 0; r < 14; r++) T = T.map((p, i) => i && i < T.length - 1 ? [0, 1].map(k => (T[i - 1][k] + 2 * p[k] + T[i + 1][k]) / 4) : p); T = T.filter(p => p[0] < ze - 1); { let l = 0; T = T.filter((p, i) => { l += i ? hypot(p[0] - T[i - 1][0], p[1] - T[i - 1][1]) : 0; return l < 37; }); }
    const tailX = T.map(([z, y]) => { const g = max(E.skin(z, y - 2.2), E.skin(z, y + 2.2), E.skin(z - 2.6, y), E.skin(z + 2.6, y)) + tipT / 2 + 1.3, e = E.ear(z, y); return e === e ? max(E.skin(z, y) + tipT / 2 - .6, min(g, e - tipT / 2 - .2)) : g; }); for (let r = 0; r < 8; r++) for (let i = 0; i < tailX.length - 1; i++) tailX[i] = ((i ? tailX[i - 1] : xs[n]) + 2 * tailX[i] + tailX[i + 1]) / 4;
    const pts = [...(sheetArm ? [] : [P0, turn]), ...zs.map((z, i) => [s * (i ? xs[i] : abs(H[0])), ys[i], z]), ...T.filter((_, i) => i % 2 || i === T.length - 1).map(([z, y], i, a) => [s * tailX[min(T.length - 1, i * 2 + 1)], y, z])], path = curve(pts, 2.2), L = path.reduce((a, p, i) => i ? a.concat(a[i - 1] + hypot(...sub(p, path[i - 1]))) : [0], []), full = L.at(-1), bend = full - 38, sleeve = bend - 14;
    const up = (f, p) => { const i = min(path.length - 2, round(f * (path.length - 1))), l = L[i]; return l < 7 && !sheetArm ? [0, 1, 0] : norm([0, 1, 0]); }, at = f => L[min(path.length - 1, round(f * (path.length - 1)))];
    if (sheetArm) B.bar(path, up, f => { const l = at(f), h = l < bend ? mix(ah, tipH, sm(4, bend, l)) : mix(tipH, 6.4, sm(bend, full - 6, l)); return [h, mix(th, tipT, sm(0, bend, l)), 1.15]; }, MAT.acetate, { tex0: 120 * s });
    else { const cut = L.findIndex(l => l > sleeve); M.bar(path.slice(0, cut + 2), [0, 1, 0], f => { const l = L[min(cut + 1, round(f * (cut + 1)))]; return [mix(ah, 1.7, sm(12, sleeve * .7, l)), th, .5]; }, MAT.metal, { ends: 0 }); M.bar(path.slice(cut), [0, 1, 0], f => { const l = L[cut + round(f * (path.length - 1 - cut))]; return [mix(2.6, tipH, sm(sleeve, sleeve + 9, l)), mix(2.2, tipT, sm(sleeve, sleeve + 7, l)), 1.2]; }, MAT.tip, { tex0: 120 * s }); }
    if (sheetArm) { const h = to(s * (hinge.u - 2.6), hinge.v, back - 1.6); M.egg(h, [1.5, 0, 0], [0, min(3.2, ah * .32), 0], [0, 0, 2.4], MAT.metal, 10); if (S.rivet) for (const e of [-1.5, 1.5]) M.egg(to(s * (hinge.u - .6), hinge.v + e, d / 2 - .1), [.75, 0, 0], [0, .75, 0], [0, 0, .35], MAT.metal, 10); }
    else { const h = add(H, [-s * 1.3, 0, 1]); M.egg(h, [1.1, 0, 0], [0, 1.9, 0], [0, 0, 1.6], MAT.metal, 10); } info.ears.push([ye, ze]); info.arms.push(path); yield;
  }
  // ---- lenses
  const rad = [0, .22, .45, .66, .84, 1], n = lens.length, w = bare ? .9 : 0; W.N ||= []; for (const s of [1, -1]) {
    const o = W.P.length; rad.forEach((r, j) => { for (let i = 0; i < (j ? n : 1); i++) { const u = cx + lens[i][0] * r, v = lens[i][1] * r, e = .5, x = sub(to(s * (u + e), v, w), to(s * (u - e), v, w)), y = sub(to(s * u, v + e, w), to(s * u, v - e, w)); W.N[W.vert(to(s * u, v, w), [s * r * lens[i][0] / S.a, r * lens[i][1] / S.b, r], 9)] = norm(cross(x, y).map(q => q * s)); } });
    for (let j = 0; j < rad.length - 1; j++) for (let i = 0; i < n; i++) { const a = j ? o + 1 + (j - 1) * n + i : o, b = j ? o + 1 + (j - 1) * n + (i + 1) % n : o, c = o + 1 + j * n + i, e = o + 1 + j * n + (i + 1) % n; if (j) W.I.push(a, c, e, a, e, b); else W.I.push(a, c, e); }
  }
  // ---- how far back the glasses reach at every place in front of the face, on a 2 mm grid that rises gently outside the rims: skin that comes further forward pushes them
  const wall = () => { const [gw, gh] = [76, 46], G = new Float32Array(gw * gh).fill(60); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const x = i * 2 - 75, y = j * 2 - 54, v = (y - F.y0) / k / cos(F.tilt), u = x / k, [q, nu, nv] = dist(u, v), e = S.brow && v > 0 ? S.rim[0] + S.rim[1] * max(0, nv) : rw(nu, nv); if (q < e + 10) G[j * gw + i] = to(u, v, mix(S.brow ? -1.8 : back, -.8, sm(0, -2, q)))[2] + max(0, q - e) * 1.3; } return (x, y) => { x = clamp((x + 75) / 2, 0, gw - 1.01); y = clamp((y + 54) / 2, 0, gh - 1.01); const i = floor(x), j = floor(y), a = x - i, b = y - j, m = j * gw + i; return (G[m] * (1 - a) + G[m + 1] * a) * (1 - b) + (G[m + gw] * (1 - a) + G[m + gw + 1] * a) * b; }; };
  info.pads = pads.map(p => p.c0);
  return { frame: M.finish(1e-3, head.o), lens: W.finish(1e-3, head.o), info, wall };
}

/** A small line drawing of a style, for the buttons that choose it. */
export function drawing(style) {
  const S = FRAMES[style], C = outline(S, 3), cx = S.gap / 2 + S.a, wire = !!S.metal, P = (L, close) => 'M' + L.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + (close ? 'Z' : ''), [bv, , ba] = S.bridge, [ev, er, , es] = S.end, line = (d, w, o = '') => `<path d="${d}" stroke-width="${w}"${o}/>`, both = f => [1, -1].map(f).join(''), put = (L, s) => L.map(([x, y]) => [s * (cx + x), -y]);
  const inner = cx + C.reduce((b, p) => p[0] < 0 && abs(p[1] - bv) < abs(b[1] - bv) ? p : b, [0, 99])[0], outer = cx + C.reduce((b, p) => p[0] > 0 && abs(p[1] - ev) < abs(b[1] - ev) ? p : b, [0, 99])[0], top = C.filter(p => p[1] > S.b * .1).sort((a, b) => a[0] - b[0]);
  const rim = S.bare ? both(s => line(P(put(C, s), 1), 1.1)) : S.half ? both(s => line(P(put(C, s), 1), .9, ' opacity=".6"') + line(P(put(C.filter(p => p[1] > -S.b * .15).sort((a, b) => atan2(b[0], b[1] + S.b * .6) - atan2(a[0], a[1] + S.b * .6)), s)), 3)) : both(s => line(P(put(C, s), 1), wire ? 2.1 : S.rim[0] + 2)) + (S.brow ? both(s => line(P(put(top.map(([x, y]) => [x, y + 1.2]), s)), 6.4)) : '');
  return `<svg viewBox="-68 -29 136 58" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${rim}${line(`M${-inner} ${-bv}Q0 ${-bv - ba * 2} ${inner} ${-bv}`, wire ? 2.1 : S.bridge[1] * 1.7)}${S.bar ? line(`M${-inner - 1} ${-S.bar}H${inner + 1}`, 2.1) : ''}${both(s => line(`M${s * (outer + 1)} ${-ev}l${s * (er + 3)} ${-es * er}`, wire && !S.brow ? 2.4 : 5.5))}</svg>`;
}
