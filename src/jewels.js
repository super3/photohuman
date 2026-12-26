// Earrings as shapes: styles and metals, the small meshes built from them and where the lobe of a head is pierced. Pure functions of plain numbers, also used by the photo reader and in node.
const { hypot, min, max, abs, PI, sin, cos, tan, sign } = Math;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Styles, in millimetres at size 1. ring: radius of a hoop to the middle of its wire, wire: [half width, half thickness, roundness of the corners (2 = round wire)], reach: how far something hangs below its pivot, swing: length of the pendulum. */
export const STYLES = {
  ball: { label: 'Ball', r: 2.5 },
  stone: { label: 'Stone', r: 2.7 },
  pearl: { label: 'Pearl', r: 3.7 },
  huggie: { label: 'Small hoop', ring: 5.9, wire: [1.25, .85, 3.4], hangs: true },
  hoop: { label: 'Hoop', ring: 13.6, wire: [.95, .95, 2], hangs: true },
  large: { label: 'Large hoop', ring: 24, wire: [1.05, 1.05, 2], hangs: true },
  drop: { label: 'Drop', r: 1.9, hangs: true, len: 25 },
};
/** Mirror colour (linear) and roughness; swatch = the button. */
export const METALS = { gold: { label: 'Gold', f0: [.97, .74, .38], rough: .13, swatch: '#c9a24f' }, silver: { label: 'Silver', f0: [.91, .91, .90], rough: .12, swatch: '#b9bcc0' }, rose: { label: 'Rose gold', f0: [.94, .66, .53], rough: .13, swatch: '#c08a74' }, black: { label: 'Black', f0: [.055, .056, .062], rough: .2, swatch: '#1b1b1d' } };
export const SIZE = [.7, 1.4];

// ---------------------------------------------------------------- meshes
/** Parts of an earring: what sits in the lobe, what hangs from it, and the clasp behind the ear. Each has its own matrix. */
export const PART = { front: 0, swing: 1, back: 2 }, MAT = { metal: 0, stone: 1, pearl: 2 };
class Mesh {
  constructor() { this.V = []; this.I = []; }
  /** p, n: place and normal; t: what the shader wants to know; the last number holds material + 16 x part. */
  vert(p, n, t, m, part) { this.V.push([...p, ...n, ...t, m + 16 * part]); return this.V.length - 1; }
  /** A grid of vertices f(i, j) -> [p, n], closed round j, and round i as well if loop. */
  grid(ni, nj, f, m, part, loop = false) {
    const id = [], from = this.I.length; for (let i = 0; i < ni; i++) id.push(Array.from({ length: nj }, (_, j) => this.vert(...f(i, j), [0, 0, 0], m, part))); for (let i = 0; i < ni - (loop ? 0 : 1); i++) for (let j = 0; j < nj; j++) { const a = id[i][j], b = id[i][(j + 1) % nj], c = id[(i + 1) % ni][(j + 1) % nj], d = id[(i + 1) % ni][j]; this.I.push(a, b, c, a, c, d); }
    const [a, b, c] = this.I.slice(from + 6 * nj, from + 6 * nj + 3).map(k => this.V[k]); if (dot(cross(sub(b, a), sub(c, a)), a.slice(3, 6)) < 0) for (let k = from; k < this.I.length; k += 3) [this.I[k + 1], this.I[k + 2]] = [this.I[k + 2], this.I[k + 1]];
  }
  /** Something turned on a lathe: profile = [radius, height] from one end to the other along `axis` ('y' or 'z') from c. */
  lathe(P, c, axis, m, part, n = 20) {
    if (P[P.length - 1][1] < P[0][1]) P = P.slice().reverse(); // the normals point outwards only on the way up
    const N = P.map((_, i) => { const a = P[max(0, i - 1)], b = P[min(P.length - 1, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return i === 0 && !P[0][0] ? [0, -1] : i === P.length - 1 && !P[i][0] ? [0, 1] : [(b[1] - a[1]) / l, (a[0] - b[0]) / l]; });
    const put = (r, h, x, y) => axis === 'z' ? [r * x, r * y, h] : [r * x, h, r * y]; this.grid(P.length, n, (i, j) => { const t = j / n * 2 * PI, x = cos(t), y = sin(t); return [add(c, put(P[i][0], P[i][1], x, y)), norm(put(N[i][0], N[i][1], x, y))]; }, m, part);
  }
  /** A ring round c with its axis along `axis`; section: [half width along the axis, half thickness, roundness]. */
  ring(c, R, [a, b, p], axis, m, part, n = 64, k = 14) {
    this.grid(n, k, (i, j) => { const f = i / n * 2 * PI, t = j / k * 2 * PI, C = cos(t), S = sin(t), q = (abs(C) ** p + abs(S) ** p) ** (-1 / p), u = q * C, v = q * S, o = [cos(f), sin(f)], nu = sign(u) * abs(u) ** (p - 1) / b, nv = sign(v) * abs(v) ** (p - 1) / a, put = (r, w) => axis === 'x' ? [w, r * o[0], r * o[1]] : axis === 'y' ? [r * o[0], w, r * o[1]] : [r * o[0], r * o[1], w]; return [add(c, put(R + u * b, v * a)), norm(put(nu, nv))]; }, m, part, true);
  }
  ball(c, r, m, part, n = 18, flat = 1) { const P = Array.from({ length: n / 2 + 2 }, (_, i) => { const a = i / (n / 2 + 1) * PI; return [i && i < n / 2 + 1 ? sin(a) * r : 0, -cos(a) * r * flat]; }); this.lathe(P, c, 'z', m, part, n); }
  finish() { const o = new Float32Array(this.V.length * 10); this.V.forEach((v, i) => { for (let k = 0; k < 10; k++) o[i * 10 + k] = k < 3 ? v[k] / 1e3 : v[k]; }); return { data: o, index: Uint16Array.from(this.I), n: this.V.length }; }
}
/** A round brilliant in units of its radius, the girdle at height 0. The shader follows light through the same planes (materials/jewel.js). */
export const CUT = { table: .56, crown: 34.5 * PI / 180, star: .75, main: 40.8 * PI / 180 };
function brilliant(M, c, r, part) {
  const tc = tan(CUT.crown), h = tc * (1 - CUT.table), zs = tc * (1 - CUT.star * cos(PI / 8)), P = (a, q, z) => [q * cos(a * PI / 4), q * sin(a * PI / 4), z], T = k => P(k, CUT.table, h), S = k => P(k + .5, CUT.star, zs), G = k => P(k, 1, 0), face = (...p) => { const n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0]))), id = p.map(v => M.vert(add(c, v, r), n, v, MAT.stone, part)); for (let i = 2; i < id.length; i++) M.I.push(id[0], id[i - 1], id[i]); };
  face(...Array.from({ length: 8 }, (_, k) => T(k))); for (let k = 0; k < 8; k++) { face(T(k), S(k), T(k + 1)); face(T(k), S(k - 1), G(k), S(k)); face(S(k), G(k), G(k + .5)); face(S(k), G(k + .5), G(k + 1)); }
  M.lathe([[r * .985, -.05 * r], [r, -.04 * r], [r, 0]], c, 'z', MAT.metal, part, 32); // the girdle meets the setting
}
/** The mesh of one earring in its own frames. front: z out of the lobe, y up, the skin at z = 0; swing: hangs along -y from its pivot, hoops in the plane of y and z; back: like front, from the skin behind the lobe. */
export function buildEarring(style, size = 1) {
  const S = STYLES[style], M = new Mesh(), { front, swing, back } = PART, k = size, s = v => v * k;
  if (S.ring) { const w = [s(S.wire[0]), s(S.wire[1]), S.wire[2]]; M.ring([0, -s(S.ring), 0], s(S.ring), w, 'x', MAT.metal, swing, S.ring > 20 ? 112 : S.ring > 10 ? 80 : 48, S.wire[2] > 2 ? 20 : 14); return M.finish(); }
  const post = (z, r) => M.lathe([[0, -1.5], [r, -1.45], [r, z]], [0, 0, 0], 'z', MAT.metal, front, 10);
  if (style === 'ball') { M.ball([0, 0, s(2.35)], s(S.r), MAT.metal, front, 24); post(1, .45); }
  if (style === 'pearl') { M.lathe([[0, -.1], [s(1.7), -.05], [s(2.15), s(.2)], [s(2.3), s(.75)], [s(2.05), s(1)], [0, s(.9)]], [0, 0, 0], 'z', MAT.metal, front, 24); M.ball([0, 0, s(3.95)], s(S.r), MAT.pearl, front, 26); }
  if (style === 'stone') {
    const z = s(2.6), r = s(S.r); brilliant(M, [0, 0, z], r, front); M.lathe([[0, 0], [r * .42, .02], [r * .5, .25], [r * .94, z - s(.42)], [r * 1.03, z - s(.2)], [r * 1.03, z + s(.02)], [r * .99, z + s(.06)]], [0, 0, 0], 'z', MAT.metal, front, 28);
    for (let i = 0; i < 4; i++) { const a = (i + .5) * PI / 2, x = cos(a), y = sin(a), at = (q, h) => [x * r * q, y * r * q, z + h]; tube(M, [at(1.02, -s(.9)), at(1.09, -s(.2)), at(1.07, s(.22)), at(.97, s(.42)), at(.86, s(.52))], s(.36), front); }
  }
  if (style === 'drop') {
    M.ball([0, 0, s(1.75)], s(S.r), MAT.metal, front, 20); M.ring([0, -s(2.3), s(1.9)], s(.85), [s(.27), s(.27), 2], 'x', MAT.metal, front, 20, 8);
    M.ring([0, -s(1.15), 0], s(1.15), [s(.27), s(.27), 2], 'z', MAT.metal, swing, 22, 8); // a link, then the drop with its eye
    M.ring([0, -s(3.1), 0], s(.85), [s(.27), s(.27), 2], 'x', MAT.metal, swing, 20, 8); const top = -s(3.75), L = s(S.len - 3.75), R = s(3.3), P = []; for (let i = 0; i <= 26; i++) { const t = i / 26, a = t * PI, f = sin(a / 2) ** 1.55; P.push([i === 26 ? 0 : i ? max(s(.32), R * 1.02 * sin(a) * f * 1.32) : 0, top - L * (1 - cos(a)) / 2]); } M.lathe(P, [0, 0, 0], 'y', MAT.metal, swing, 28);
  }
  M.lathe([[0, .2], [1.9, .15], [2.4, -.35], [2.3, -.95], [1.5, -1.35], [.8, -1.5], [.75, -2.4], [0, -2.6]], [0, 0, 0], 'z', MAT.metal, back, 16); return M.finish();
}
/** A thin round bar along a few points, with round ends. */
function tube(M, P, r, part, n = 10) {
  const R = [], T = P.map((_, i) => norm(sub(P[min(P.length - 1, i + 1)], P[max(0, i - 1)]))); let u = norm(cross(T[0], abs(T[0][2]) < .9 ? [0, 0, 1] : [1, 0, 0])); const row = (p, t, f, e) => { u = norm(sub(u, t.map(x => x * dot(u, t)))); R.push([p, u, cross(t, u), f, e, t]); };
  for (const [a, f] of [[-1, .02], [-.7, .71]]) row(add(P[0], T[0], a * r), T[0], f, a); P.forEach((p, i) => row(p, T[i], 1, 0)); for (const [a, f] of [[.7, .71], [1, .02]]) row(add(P.at(-1), T.at(-1), a * r), T.at(-1), f, a);
  M.grid(R.length, n, (i, j) => { const [p, a, b, f, e, t] = R[i], c = cos(j / n * 2 * PI), d = sin(j / n * 2 * PI), o = add(a.map(x => x * c), b, d); return [add(p, o, r * f), norm(add(o.map(x => x * f), t, e))]; }, MAT.metal, part);
}

// ---------------------------------------------------------------- the lobe
const HOLE = [11435, 11436, 11437, 11439]; // vertices of the left lobe round the usual place of the hole; the same on every head
/** Triangles of both lobes, chosen once on the template. tri: 3 geometry indices per triangle, region: 8 bytes per vertex, mirror: the same place on the other side. */
export function lobeParts(tpl, tri, region, mirror) {
  const lobe = [[], []]; for (let t = 0; t < tri.length; t += 3) { const v = [tri[t], tri[t + 1], tri[t + 2]]; if (v.every(i => abs(tpl[i * 3]) > .05 && tpl[i * 3 + 1] > 1.53 && tpl[i * 3 + 1] < 1.575 && tpl[i * 3 + 2] > 0 && tpl[i * 3 + 2] < .06 && region[i * 8 + 7])) lobe[tpl[v[0] * 3] > 0 ? 0 : 1].push(v); } return { lobe, hole: [HOLE, HOLE.map(i => mirror[i])] };
}
/** Where an earring goes on each side of a head: at = the skin over the hole (rest space, metres), n = straight out of it, thick = through the lobe, edge = from the middle of the hole down to the lower edge of the lobe. */
export function measureLobes(rest, parts) {
  return [0, 1].map(s => {
    const A = parts.hole[s], T = parts.lobe[s], P = i => [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]], at = [0, 1, 2].map(k => A.reduce((q, i) => q + rest[i * 3 + k] / A.length, 0)); let n = [0, 0, 0]; for (const v of T) if (v.some(i => A.includes(i))) n = add(n, cross(sub(P(v[1]), P(v[0])), sub(P(v[2]), P(v[0])))); n = norm(n);
    const hit = (o, d) => { let b = 1e9; for (const v of T) { const p = P(v[0]), e = sub(P(v[1]), p), f = sub(P(v[2]), p), h = cross(d, f), k = dot(e, h); if (abs(k) < 1e-15) continue; const q = sub(o, p), u = dot(q, h) / k; if (u < 0 || u > 1) continue; const r = cross(q, e), w = dot(d, r) / k; if (w < 0 || u + w > 1) continue; const t = dot(f, r) / k; if (t > 1e-6 && t < b) b = t; } return b; };
    const thick = min(.008, max(.0028, (x => x < .012 ? x : .0045)(hit(add(at, n, -3e-4), n.map(x => -x)) + 3e-4))), mid = add(at, n, -thick / 2), edge = min(.009, max(.002, (x => x < .012 ? x : .004)(hit(mid, [0, -1, 0])))); return { at, n, thick, edge };
  });
}
/** Where the hanging part turns: hoops in the middle of the hole, drops in the little eye under their stud. In rest space, metres. */
export function pivotOf(style, size, { at, n, thick }) {
  const S = STYLES[style]; if (S.ring) return add(at, n, -thick / 2); const u = norm(sub([0, 1, 0], n.map(x => x * n[1]))); return add(add(at, n, 1.9e-3 * size), u, -3.05e-3 * size);
}

/** A small drawing of a style, for the buttons that choose it. */
export function drawing(style) {
  const near = !STYLES[style].ring && style !== 'drop' /* what sits in the lobe is small: seen from closer */, ear = '<path d="' + (near ? 'M12.5 -8C14.6 -6 13.6 -2.5 12 0C10.4 3' : 'M-3 -20C9 -26 20 -14 15 -2C13 4') + ' 9 5 8 9C7 14 0 15 -3 9" stroke-width="' + (near ? .9 : 1.6) + '" opacity=".45"/>', c = (x, y, r, o = '') => `<circle cx="${x}" cy="${y}" r="${r}" ${o}/>`, solid = 'fill="currentColor" stroke="none"', at = [2, 8];
  const art = { ball: c(...at, 3, solid), stone: `<path d="M-2.4 6.2L-.3 3.6H4.3L6.4 6.2L2 11.6ZM-2.4 6.2H6.4M.4 6.2L2 11.4L3.6 6.2" stroke-width=".75"/>`, pearl: c(...at, 4.4, 'stroke-width=".9"') + c(.7, 6.7, 1.1, solid), huggie: c(2, 13, 5.2, 'stroke-width="3"'), hoop: c(2, 17.5, 10, 'stroke-width="1.9"'), large: c(2, 23, 15.5, 'stroke-width="1.8"'), drop: c(2, 8, 1.9, solid) + `<path d="M2 11C2 17 -2.2 21 -2.2 25.5A4.2 4.2 0 0 0 6.2 25.5C6.2 21 2 17 2 11Z" ${solid}/>` }[style];
  return `<svg viewBox="${near ? '-12 -10 28 34' : '-24 -26 56 68'}" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${ear}${art}</svg>`;
}
