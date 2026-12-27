// Hair for programs that know nothing about hair: a share of the strands becomes narrow strips with a picture of many hairs on them. Brows, lashes, beards and short hair stay single hairs, a little wider than
// real ones, and all of them, also those that are left out, are painted on the skin where they lie close to it, so no gap shows bare skin.
// Shape and colour come from the app's own strand shader, so length, curl, grey, dye and dark gaps between locks arrive as they are.
import { target, freeTarget, fullscreen } from '../core/gl.js';
import { uniformsOf, lookOf } from '../hair/hair.js';
import { evenLight } from './bake.js';
const { min, max, abs, hypot, round, floor, ceil, sqrt, sin, cos, PI } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, hash = n => { let x = Math.imul(n ^ n >>> 16, 0x7feb352d); x = Math.imul(x ^ x >>> 15, 0x846ca68b); return ((x ^ x >>> 16) >>> 8) / 16777216; };
export const SHEET = 1024; const COLS = 16, CW = SHEET / COLS;
/** How each kind is made. cards: at most so many, rows: most points along one, wide: times the distance between neighbours, solid: hairs without a picture. */
const HEAD = 64000 /* vertices for all the hair on the head */, SHORT = .035 /* metres; a shorter hair would look like a leaf as a strip, so it stays a single hair */;
const MAKE = { scalp: { verts: HEAD, wide: 2.7, y: [0, 736], tones: 8 }, sides: { of: 'scalp', verts: HEAD, y: [736, 768], tones: 8 }, beard: { verts: 18000, wide: 1.25, y: [768, 976], tones: 8 }, edge: { of: 'scalp', verts: 26000, rows: 5, solid: true, y: [976, 992], tones: 8 }, brows: { verts: 6400, rows: 4, solid: true, y: [992, 1008], tones: 8 }, lashes: { verts: 3600, rows: 5, solid: true, y: [1008, 1024], tones: 2 } };

/** The first `count` strands of a layer as they stand now, K points each: get(0, first, m) gives m of them as xyz + half width, get(1, ..) their colour in even light, free() when done.
 *  dark: an empty sky for mirror images; without it no colours. shade: as dark as a hair is where it lies, deep inside or on top. prog: another program instead of the app's own. */
export function lay(engine, L, count, dark, shade = false, prog = null) {
  if (dark) evenLight(engine, true, shade); const h = engine.hair, gl = engine.gl, P = engine.params, rows = ceil(count / L.per), rt = target(gl, 2048, rows, ['RGBA32F', 'RGBA16F', 'RGBA16F']), lk = lookOf(P, L);
  fullscreen(gl, prog || h.pStrand, rt, { ...engine.shared(), ...(dark ? { tEnvSpec: dark } : {}), tPts: L.pts, tA: L.A, tB: L.B, tVol: h.vol || engine.dummy3D, tSim: h.zero, tSimPrev: h.zero, uLay: [L.K, L.per, count, L.kind], uLod: [1, 1, 1, L.taper], uMore: L.more, ...uniformsOf(P, L.kind, engine.skin?.look?.melanin), uLook: dark ? [lk.look[0], lk.look[1] * .5, lk.look[2], lk.look[3]] : lk.look /* half the gloss: the light of the other program adds its own */, uSleek: L.sleek || 0, uLeak: lk.leak, uSimOn: [0, 1, 1, 1], tSdfH: engine.dummy3D, tSdfB: engine.dummy3D, uDens: h.dens }); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { free: () => freeTarget(gl, rt), get(k, first, m) {
    const r0 = floor(first / L.per), r1 = ceil((first + m) / L.per), a = new Float32Array(2048 * (r1 - r0) * 4), o = new Float32Array(m * L.K * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, r0, 2048, r1 - r0, gl.RGBA, gl.FLOAT, a); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let i = 0; i < m; i++) { const id = first + i, q = ((floor(id / L.per) - r0) * 2048 + id % L.per * L.K) * 4; o.set(a.subarray(q, q + L.K * 4), i * L.K * 4); } return o;
  } };
}
/** Points, and with `dark` colours, of m strands from number `first` on: {P, C}. The hue is that of hair among hair; a single one with light all around it lets yellow through. The brightness is a little more than half of what
 *  such a single hair has, which is what a head of hair comes to on screen, black, brown, copper, blond and white (measured), and only a little less for those that lie deep: most strands do, and the few that are seen
 *  would otherwise be painted with the darkness of the many, blond hair as brown and white hair as grey. The other program's own shadows come on top. */
function strands(engine, L, first, m, dark) {
  const l = lay(engine, L, first + m, dark, true), o = { P: l.get(0, first, m), C: dark ? l.get(1, first, m) : null }; l.free(); if (!dark) return o; const f = lay(engine, L, first + m, dark), F = f.get(1, first, m), { C } = o, y = (c, i) => .2126 * c[i] + .7152 * c[i + 1] + .0722 * c[i + 2]; f.free();
  const q = Float32Array.from({ length: C.length / 4 }, (_, i) => y(C, i * 4) / (y(F, i * 4) + 1e-6)), top = q.filter((_, i) => i % 7 === 0).sort()[C.length / 28 * .9 | 0] || 1; q.forEach((v, i) => { const k = (.48 + .2 * clamp(v / top)) / (v + 1e-6); for (let c = 0; c < 3; c++) C[i * 4 + c] *= k; }); return o;
}

/** Hair on the skin's own picture: every strand of head, beard and brows as a fine line, as far as it lies within a few millimetres of the skin. f: the skin as flat() made it; geo(i): number of its vertex i in the
 *  body's list. Gives paint(context, size) for the colour and then paint.gloss(context, size) for roughness; bake() calls both. */
export async function roots(engine, f, geo, dark, rest) {
  const gl = engine.gl, key = (a, b, c) => (a * 65536 + b) * 65536 + c, at = new Map(), rims = new Map(), edge = (a, b) => a < b ? a * 1e6 + b : b * 1e6 + a; for (let i = 0; i < f.idx.length; i++) { const e = edge(f.idx[i], f.idx[i - i % 3 + (i + 1) % 3]); rims.set(e, (rims.get(e) || 0) + 1); }
  const cuts = cutsOf(f, rims, geo); for (let i = 0; i < f.idx.length; i += 3) { const v = [0, 1, 2].map(k => f.idx[i + k]), g = v.map(geo), x = v.reduce((t, a) => t + f.uv[a * 2] / 3, 0), y = v.reduce((t, a) => t + f.uv[a * 2 + 1] / 3, 0); let over = null, near = .025; for (const c of cuts) { const d = hypot(c.x - x, c.y - y); if (d < near) near = d, over = c; } for (let q = 0; q < 3; q++) at.set(key(g[q], g[(q + 1) % 3], g[(q + 2) % 3]), Object.assign([v[q], v[(q + 1) % 3], v[(q + 2) % 3]], { over })); }
  let dull = null; const paint = async (ctx, size) => {
    dull = new OffscreenCanvas(size, size).getContext('2d'); dull.strokeStyle = 'rgb(190,235,0)' /* a little less light, hardly any gloss: skin that shines between hairs looks bald */; dull.lineJoin = ctx.lineJoin = 'round'; for (const name of ['scalp', 'beard', 'brows']) {
      const L = engine.hair?.layers?.[name]; if (!L?.n || L.grown === 0) continue; const K = L.K, l = lay(engine, L, L.n, dark, true), fb = gl.createFramebuffer(), R = 16, S = R * 1024; try {
        for (let first = 0; first < L.n; first += S) {
          const m = min(S, L.n - first), A = new Uint32Array(1024 * R * 4), P = l.get(0, first, m), C = l.get(1, first, m); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, L.A.tex, 0); gl.readPixels(0, first / 1024, 1024, ceil(m / 1024), gl.RGBA_INTEGER, gl.UNSIGNED_INT, A); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          for (let i = 0; i < m; i++) {
            const a = A[i * 4], b = A[i * 4 + 1], v = at.get(key(a & 65535, a >>> 16, b & 65535)); if (!v) continue; const w0 = (b >>> 16) / 65535, w1 = (A[i * 4 + 2] & 65535) / 65535, V = (q, c) => f.P[v[q] * 3 + c], U = (q, c) => f.uv[v[q] * 2 + c];
            // a step in space becomes a step in the picture by the two edges of the triangle the hair grows on
            const e = [V(1, 0) - V(0, 0), V(1, 1) - V(0, 1), V(1, 2) - V(0, 2)], g = [V(2, 0) - V(0, 0), V(2, 1) - V(0, 1), V(2, 2) - V(0, 2)], ee = e[0] * e[0] + e[1] * e[1] + e[2] * e[2], eg = e[0] * g[0] + e[1] * g[1] + e[2] * g[2], gg = g[0] * g[0] + g[1] * g[1] + g[2] * g[2], D = ee * gg - eg * eg; if (D < 1e-18) continue;
            const ex = U(1, 0) - U(0, 0), ey = U(1, 1) - U(0, 1), gx = U(2, 0) - U(0, 0), gy = U(2, 1) - U(0, 1), x0 = U(2, 0) + (U(0, 0) - U(2, 0)) * w0 + (U(1, 0) - U(2, 0)) * w1, y0 = U(2, 1) + (U(0, 1) - U(2, 1)) * w0 + (U(1, 1) - U(2, 1)) * w1, n = [(e[1] * g[2] - e[2] * g[1]), (e[2] * g[0] - e[0] * g[2]), (e[0] * g[1] - e[1] * g[0])].map(x => x / sqrt(D)), per = sqrt(abs(ex * gy - ey * gx) / sqrt(D)) * size;
            const o = i * K * 4, col = [C[o], C[o + 1], C[o + 2]]; let c = 1, len = 0, high = 0, flat = 0, px = 0, py = 0, pz = 0; const line = new Path2D(); line.moveTo(x0 * size, y0 * size); for (let k = 1; k < K; k++) {
              const q = o + k * 4, dx = P[q] - P[o], dy = P[q + 1] - P[o + 1], dz = P[q + 2] - P[o + 2], step = hypot(dx - px, dy - py, dz - pz), up = abs(dx * n[0] + dy * n[1] + dz * n[2]), t = min(1, (NEAR.long - len) / (step + 1e-9), up > NEAR.high ? (NEAR.high - high) / (up - high) : 1), X = px + (dx - px) * t, Y = py + (dy - py) * t, Z = pz + (dz - pz) * t, de = X * e[0] + Y * e[1] + Z * e[2], dg = X * g[0] + Y * g[1] + Z * g[2], s = (gg * de - eg * dg) / D, u = (ee * dg - eg * de) / D;
              line.lineTo((x0 + s * ex + u * gx) * size, (y0 + s * ey + u * gy) * size); col[0] += C[q]; col[1] += C[q + 1]; col[2] += C[q + 2]; c++; flat = sqrt(max(1e-8, X * X + Y * Y + Z * Z - (X * n[0] + Y * n[1] + Z * n[2]) ** 2)); if (t < 1) break; len += step; high = up; px = dx; py = dy; pz = dz;
            }
            ctx.lineWidth = max(.2, P[o + 3] * 2 * per * clamp(min(L.meanLen, .008) / flat, 1, 3)) /* hair that stands up hides the skin too: a short, thick line */; ctx.strokeStyle = `rgb(${col.map(v => round(srgb(v / c) * 255)).join()})`; dull.lineWidth = ctx.lineWidth; ctx.stroke(line); dull.stroke(line);
            if (v.over) for (const c of [ctx, dull]) { const { a: [p, q, X, Y] } = v.over; c.setTransform(p, q, -q, p, X * size, Y * size); c.stroke(line); c.resetTransform(); }
          } await rest();
        }
      } finally { gl.deleteFramebuffer(fb); l.free(); }
    }
  };
  paint.gloss = (ctx, size) => { if (dull) ctx.drawImage(dull.canvas, 0, 0, size, size); }; return paint;
}
/** Places where the picture of the skin is cut although the skin goes on (down the back of the head): middle x, y of each cut edge, and the turn, size and shift a = [p, q, X, Y] that lead from this side of the cut to the place in
 *  the picture where the other side lies. A hair near a cut is painted in both places: it may grow across, and smaller copies of the picture mix in what lies beyond the edge. Without this the cut shows as a pale line. */
function cutsOf(f, rims, geo) {
  const pairs = new Map(), out = [], U = v => [f.uv[v * 2], f.uv[v * 2 + 1]]; for (const [e, times] of rims) { if (times !== 1) continue; let a = floor(e / 1e6), b = e % 1e6; if (geo(a) > geo(b)) [a, b] = [b, a]; const k = geo(a) * 1e6 + geo(b); pairs.has(k) ? pairs.get(k).push([a, b]) : pairs.set(k, [[a, b]]); }
  for (const two of pairs.values()) if (two.length === 2) for (const [m, n] of [two, [two[1], two[0]]]) { const [ax, ay] = U(m[0]), [bx, by] = U(m[1]), [cx, cy] = U(n[0]), [dx, dy] = U(n[1]), x = bx - ax, y = by - ay, u = dx - cx, v = dy - cy, l = x * x + y * y; if (l < 1e-12) continue; const p = (u * x + v * y) / l, q = (v * x - u * y) / l; if (abs(hypot(p, q) - 1) < .05) /* not the lips: the picture of the inside of the mouth has another scale */ out.push({ x: (ax + bx) / 2, y: (ay + by) / 2, a: [p, q, cx - p * ax + q * ay, cy - q * ax - p * ay] }); } return out;
}
const NEAR = { long: .014, high: .003 }, srgb = v => v <= .0031308 ? v * 12.92 : 1.055 * min(1, v) ** (1 / 2.4) - .055;

/** How the hair around a root looks, from m strands of K points each (P): gives f(i) = [how far the middle of all roots within R of root i lies away from it, 0 inside the hair to .42 at its edge; how much they go the same way, 1 all, less at a parting]. */
function around(P, K, m, R) {
  const cell = v => floor(v / R) + 512, box = new Map(), D = new Float32Array(m * 3); for (let i = 0; i < m; i++) { const o = i * K * 4, id = (cell(P[o]) * 1024 + cell(P[o + 1])) * 1024 + cell(P[o + 2]), t = min(K - 1, 2); box.has(id) ? box.get(id).push(i) : box.set(id, [i]); const d = [0, 1, 2].map(c => P[o + t * 4 + c] - P[o + c]), l = hypot(...d) || 1; for (let c = 0; c < 3; c++) D[i * 3 + c] = d[c] / l; }
  return i => { const o = i * K * 4, x = P[o], y = P[o + 1], z = P[o + 2]; let c = 0, a = 0, b = 0, e = 0, u = 0, v = 0, w = 0; for (let k = 0; k < 27; k++) for (const j of box.get(((cell(x) + k % 3 - 1) * 1024 + cell(y) + (k / 3 | 0) % 3 - 1) * 1024 + cell(z) + (k / 9 | 0) - 1) || []) { const q = j * K * 4, X = P[q] - x, Y = P[q + 1] - y, Z = P[q + 2] - z; if (X * X + Y * Y + Z * Z > R * R) continue; c++; a += X; b += Y; e += Z; u += D[j * 3]; v += D[j * 3 + 1]; w += D[j * 3 + 2]; } return c > 5 ? [hypot(a, b, e) / c / R, hypot(u, v, w) / c] : [0, 1]; };
}

/** One kind of hair; the hair on the head is 'scalp' for what becomes strips, 'sides' for what is too short for that and 'edge' for single hairs along the hairline and the parting, where they cover the ends of the strips. centre: middle of the head, for the direction away from it. Returns null when there is none, or {name, idx, N, U, shape(): positions in the present expression, tones, ...}. */
export function grow(engine, name, centre, dark) {
  const M = MAKE[name], onHead = (M.of || name) === 'scalp', L = engine.hair?.layers?.[M.of || name]; if (!L || !L.n || L.grown === 0 || L.meanLen < .0022) return null; const edge = name === 'edge', first = L.n - L.fine > 40 ? L.fine : 0, all = L.n - first;
  const K = edge ? CUT : L.K, s0 = strands(engine, L, first, min(all, 400)).P, tight = curl(s0, L.K); // springs too tight for a strip are drawn on it instead, and the strip follows their middle line
  let free = all, verts = M.verts, len = L.meanLen, use = null; if (edge) {
    if (len < .06 || tight.drawn) return null; const m = min(all, 40000), f = around(strands(engine, L, first, m).P, L.K, m, .008); use = Array.from({ length: m }, (_, i) => i).filter(i => { const [far, same] = f(i); return far > .17 || same < .86; }); if (use.length < 40) return null; free = use.length * all / m; len = EDGE;
  } else if (onHead && len < .1) { // a short cut: sort the hairs by length
    const m = min(all, 24000), P = strands(engine, L, first, m).P, l = Float32Array.from({ length: m }, (_, i) => { let s = 0; for (let k = 1; k < K; k++) { const o = (i * K + k) * 4; s += hypot(P[o] - P[o - 4], P[o + 1] - P[o - 3], P[o + 2] - P[o - 2]); } return s; });
    use = Array.from(l.keys()).filter(i => l[i] < SHORT === (name === 'sides')); if (use.length < 40) return null; len = use.reduce((s, i) => s + l[i], 0) / use.length; const part = use.length / m, strips = (name === 'sides' ? 1 - part : part) ** .7; free *= part; verts *= name === 'sides' ? 1 - strips : strips; /* strips need more points than hairs do */
  } else if (name === 'sides') return null;
  const solid = M.solid || len < (name === 'beard' ? .05 : SHORT), span = !solid && tight.drawn ? tight.span : 0;
  const rows = solid ? M.rows || clamp(round(max(len / .007, tight.turn * (K - 1) / .8)) + 1, 2, tight.drawn ? 5 : 4) : clamp(round(max(len / .026, tight.drawn ? 0 : tight.turn * (K - 1) / .24)) + (len < .06 ? 2 : 3), 4, 44); // enough points for every turn of a curl
  if (rows > 20 && !solid) verts *= min(1.75, rows / 20);
  let rim = null; if (onHead && !solid) { const m = min(all, 40000), f = around(strands(engine, L, first, m).P, K, m, .012); rim = i => f(i)[0]; if (!tight.drawn) { use = (use || Array.from({ length: min(all, 8000) }, (_, i) => i)).filter(i => i >= m || rim(i) < .3); if (use.length < 40) return null; } } // no strip starts in the outermost millimetres: it would cut through the forehead, and single hairs grow there anyway
  const per = rows * 2 - (solid ? 1 : 0) /* a single hair ends in a point */, n = floor(min(free, use?.length ?? free, verts / per)), some = a => { if (!use || !a) return a; const o = new Float32Array(n * K * 4); for (let i = 0; i < n; i++) o.set(a.subarray(use[i] * K * 4, (use[i] + 1) * K * 4), i * K * 4); return o; }, take = dark => { const o = strands(engine, L, first, use ? use[n - 1] + 1 : n, dark); return edge ? { P: beginnings(o.P, use, n, L.K), C: beginnings(o.C, use, n, L.K, o.P) } : { P: some(o.P), C: some(o.C) }; }, A = take(dark), still = mids(A.P, n, K, span);
  // distance between neighbours: area the roots cover, from how far apart a few of them are
  let near = 0, cnt = 0; if (!solid) for (let i = 0; i < min(n, 220); i++) { let a = 9, b = 9, c = 9; for (let j = 0; j < n; j++) if (j !== i) { const d = hypot(A.P[i * K * 4] - A.P[j * K * 4], A.P[i * K * 4 + 1] - A.P[j * K * 4 + 1], A.P[i * K * 4 + 2] - A.P[j * K * 4 + 2]); if (d < a) { c = b; b = a; a = d; } else if (d < b) { c = b; b = d; } else if (d < c) c = d; } near += c; cnt++; } near = near / (cnt || 1) * 1.05;
  const own = Float32Array.from({ length: n }, (_, i) => { let s = 0; for (let k = 0; k < K; k++) { const o = (i * K + k) * 4; s += .2126 * A.C[o] + .7152 * A.C[o + 1] + .0722 * A.C[o + 2]; } return sqrt(s / K); }), lum = own.slice(); // brightness; a strip stands for many hairs, so it takes the mean of its surroundings
  // strips at the edge of the hair are narrower, or the hairline would show their ends as steps: there all neighbours are on one side; and a wide one that runs along the hairline would hang over the forehead. So are those that go another way than their neighbours, or they would stick out like boards
  const slim = new Float32Array(n).fill(1); if (!solid) { const R = near * 2.6, at = (i, c) => A.P[i * K * 4 + c], way = [K >> 1, K - 1], go = new Float32Array(n * 6), off = new Float32Array(n); for (let i = 0; i < n; i++) for (let q = 0; q < 6; q++) go[i * 6 + q] = still[(i * K + way[q / 3 | 0]) * 4 + q % 3] - still[i * K * 4 + q % 3];
    for (let i = 0; i < n; i++) { const g = [0, 0, 0, 0, 0, 0]; let c = 0, l = 0; for (let j = 0; j < n; j++) { const x = at(j, 0) - at(i, 0); if (x > R || x < -R) continue; const y = at(j, 1) - at(i, 1), z = at(j, 2) - at(i, 2); if (x * x + y * y + z * z < R * R) { l += own[j]; for (let q = 0; q < 6; q++) g[q] += go[j * 6 + q]; c++; } } lum[i] = l / c * .8 + own[i] * .2; slim[i] = rim ? 1 - .75 * smooth(.08, .3, rim(use ? use[i] : i)) : 1; const d = g.map((v, q) => v / c - go[i * 6 + q]); off[i] = max(hypot(d[0], d[1], d[2]), hypot(d[3], d[4], d[5])); }
    const usual = off.slice().sort()[n >> 1] || 1; for (let i = 0; i < n; i++) slim[i] *= 1 - .8 * smooth(2.2, 4, off[i] / usual); }
  const width = solid ? 0 : clamp(min(near * M.wide, max(.0024, len * .2)), .0016, .011) * (tight.drawn ? 1.25 : 1), more = solid ? clamp(sqrt(free / n), 1, name === 'beard' ? 3 : 2.2) * (name === 'lashes' ? 1.25 : edge ? 1.7 : 1.5) : 1;
  // colours: strands sorted by brightness into a few tones, each a ramp from root to tip
  const T = M.tones, RAMP = 8, ord = Array.from({ length: n }, (_, i) => i); ord.sort((a, b) => lum[a] - lum[b]);
  const tone = new Uint8Array(n), ramp = new Float32Array(T * RAMP * 3), w = new Float32Array(T * RAMP); ord.forEach((i, r) => { const t = tone[i] = min(T - 1, floor(r / n * T)); for (let k = 0; k < K; k++) { const o = (i * K + k) * 4, q = t * RAMP + min(RAMP - 1, floor(k / K * RAMP)); w[q]++; for (let c = 0; c < 3; c++) ramp[q * 3 + c] += A.C[o + c]; } }); for (let q = 0; q < w.length; q++) for (let c = 0; c < 3; c++) ramp[q * 3 + c] /= w[q] || 1;
  let mean = 0, dev = 0; for (const v of own) mean += v * v / n; for (const v of own) dev += (v * v - mean) ** 2 / n; dev = sqrt(dev) / (mean || 1); // how much hairs differ. Where grey and dark ones are mixed, they are so within each strip, not strip by strip
  if (!solid) { const grey = onHead ? engine.params.hair.grey : 0, white = smooth(.5, .9, grey), k = max(.7 * smooth(.45, .9, dev), .8 * smooth(.1, .4, grey)); for (let q = 0; q < RAMP * 3; q++) { let m = 0; for (let t = 0; t < T; t++) m += ramp[t * RAMP * 3 + q] / T * (t < T / 2 ? 1 - white : 1 + white) /* in white hair the few dark ones hardly show */; for (let t = 0; t < T; t++) ramp[t * RAMP * 3 + q] += (m - ramp[t * RAMP * 3 + q]) * k; } }
  // strips: both faces of each are there with the same normals, so no program turns them dark from behind
  const V = n * per, idx = new Uint32Array(n * ((rows - 1) * 12 - (solid ? 6 : 0))), N = new Float32Array(V * 3), U = new Float32Array(V * 2), part = r => (r / (rows - 1)) ** (solid ? 1 : rows > 20 ? 1.12 : 1.3) /* closer together at the root, where hair bends around the head */, at = (i, r) => min(K - 1, part(r) * (K - 1)); let q = 0;
  for (let i = 0; i < n; i++) for (let r = 0; r + 1 < rows; r++) { const a = i * per + r * 2, t = solid && r + 2 === rows ? [a, a + 1, a + 2, a, a + 2, a + 1] : [a, a + 1, a + 3, a, a + 3, a + 2, a, a + 3, a + 1, a, a + 2, a + 3]; idx.set(t, q); q += t.length; }
  const place = (P, X, first_) => {
    for (let i = 0; i < n; i++) {
      const roll = M.solid ? 0 : (hash(i * 7 + 3) - .5) * (tight.up || solid ? PI : 1.0), cr = cos(roll), sr = sin(roll), flip = hash(i * 7 + 5) < .5; let px = 0, py = 0, pz = 0;
      for (let r = 0; r < rows; r++) {
        const p = pick(P, i, K, at(i, r)), a = pick(P, i, K, max(0, at(i, r) - .7)), b = pick(P, i, K, min(K - 1, at(i, r) + .7)); let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(...t) || 1; t = t.map(x => x / l);
        const dy = p[1] - centre[1]; let o = name === 'lashes' ? [0, 1, .3] : [p[0] - centre[0], dy > 0 ? dy : dy * .12, p[2] - centre[2]]; l = hypot(...o) || 1; o = o.map(x => x / l);
        let u = [t[1] * o[2] - t[2] * o[1], t[2] * o[0] - t[0] * o[2], t[0] * o[1] - t[1] * o[0]]; l = hypot(...u); if (l < .15) u = r ? [px, py, pz] : [t[2], 0, -t[0] + 1e-3]; l = hypot(...u) || 1; u = u.map(x => x / l); if (r && u[0] * px + u[1] * py + u[2] * pz < 0) u = u.map(x => -x); [px, py, pz] = u;
        const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]], d = u.map((x, c) => x * cr + v[c] * sr), s = part(r), tip = solid && r + 1 === rows, half = tip ? 0 : solid ? P[(i * K + round(at(i, r))) * 4 + 3] * more : width * .5 * slim[i] * (.8 + .4 * hash(i * 7 + 6)) * (.72 + .56 * sin(PI * min(1, .15 + .75 * s))) * (1 - .5 * smooth(.5, 1, s)) * (r || slim[i] > .97 ? 1 : .3) /* at the edge of the hair a strip begins as a tuft, not as a board */, j = i * per + r * 2, two = tip ? 1 : 2;
        for (let c = 0; c < 3; c++) { X[j * 3 + c] = p[c] - d[c] * half; if (!tip) X[j * 3 + 3 + c] = p[c] + d[c] * half; } if (!first_) continue;
        // light meets a lock like a rounded surface that faces away from the head, a little across the strip as well
        const k = (o[0] * t[0] + o[1] * t[1] + o[2] * t[2]) * (tight.up ? .25 : len < .06 ? .35 : .8); for (let f = 0; f < two; f++) { const e = f * 2 - 1, nn = o.map((x, c) => x - t[c] * k + d[c] * e * (solid ? 0 : .28)), m = hypot(...nn) || 1; for (let c = 0; c < 3; c++) N[(j + f) * 3 + c] = nn[c] / m; }
        const sheet = solid ? [0, 1] : [flip ? 1 : 0, flip ? 0 : 1], col = solid ? tone[i] * 2 + 1 : tone[i] * 2 + (slim[i] < .75 || hash(i * 7 + 4) < .22 ? 1 : 0), y0 = M.y[0] + 3, y1 = M.y[1] - 3; for (let e = 0; e < two; e++) { U[(j + e) * 2] = solid ? (col * CW + (tip ? 0 : e ? 6 : -6)) / SHEET : (col * CW + 1.5 + sheet[e] * (CW - 3)) / SHEET; U[(j + e) * 2 + 1] = (y0 + s * (y1 - y0)) / SHEET; }
      }
    }
  };
  const X = new Float32Array(V * 3); place(still, X, true);
  return { name, idx, X, N, U, ramp, tones: T, RAMP, tight, n, rows, width, solid, short: len < .07 && !edge, late: min(.16, .012 / len), spread: clamp(dev, .22, .75), dev, shape() { const Y = new Float32Array(V * 3); place(mids(take().P, n, K, span), Y, false); return Y; } };
}
const EDGE = .045, CUT = 8; // metres of a hair at the edge that are drawn, and points along them
/** The first EDGE metres of the strands in `use`, CUT points each. A: points or colours; P: the points when A holds colours. */
function beginnings(A, use, n, K, P = A) {
  const o = new Float32Array(n * CUT * 4); for (let i = 0; i < n; i++) { const a = use[i] * K * 4, at = [0]; for (let k = 1; k < K; k++) at.push(at[k - 1] + hypot(P[a + k * 4] - P[a + k * 4 - 4], P[a + k * 4 + 1] - P[a + k * 4 - 3], P[a + k * 4 + 2] - P[a + k * 4 - 2])); const long = min(EDGE * (.6 + .4 * hash(use[i] * 5 + 1)), at[K - 1]); let j = 0;
    for (let k = 0; k < CUT; k++) { const s = long * k / (CUT - 1); while (j < K - 2 && at[j + 1] < s) j++; const f = clamp((s - at[j]) / (at[j + 1] - at[j] + 1e-9)), x = a + j * 4; for (let c = 0; c < 4; c++) o[(i * CUT + k) * 4 + c] = A[x + c] + (A[x + 4 + c] - A[x + c]) * f; } } return o;
}
/** A point of strand i, t = 0 at the root and K - 1 at the tip, on a smooth curve through the K points. */
const pick = (P, i, K, t) => { const k = min(K - 2, floor(t)), f = t - k, a = (i * K + k) * 4, b = a + 4, z = k ? a - 4 : a, e = k < K - 2 ? b + 4 : b, g = f * f, h = g * f, p = -.5 * h + g - .5 * f, q = 1.5 * h - 2.5 * g + 1, r = -1.5 * h + 2 * g + .5 * f, s = .5 * (h - g); return [0, 1, 2].map(c => P[z + c] * p + P[a + c] * q + P[b + c] * r + P[e + c] * s); };
/** How curly: r radius (m), turn: radians per point, span: points per turn, drawn: too tight for a strip, up: stands off the head instead of lying on it. */
function curl(P, K) {
  const n = P.length / 4 / K; let turn = 0, len = 0, c = 0, up = 0; for (let i = 0; i < n; i++) { let q = null; for (let k = 0; k + 1 < K; k++) { const o = (i * K + k) * 4, d = [P[o + 4] - P[o], P[o + 5] - P[o + 1], P[o + 6] - P[o + 2]], l = hypot(...d); if (l < 1e-6) { q = null; continue; } if (q) { turn += Math.acos(clamp((d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / l / q[3], -1, 1)); len += l; c++; } q = [...d, l]; } }
  turn /= c || 1; len /= c || 1; const r = turn > .02 ? len / turn : 1, span = turn > .02 ? 2 * PI / turn : 99, drawn = r < .0042 && turn > .45; for (let i = 0; i < n; i++) { const a = i * K * 4, b = a + (K - 1) * 4, d = [0, 1, 2].map(e => P[b + e] - P[a + e]), l = hypot(...d) || 1, o = [P[a], P[a + 1] - 1.62, P[a + 2]], m = hypot(...o) || 1; up += (d[0] * o[0] + d[1] * o[1] + d[2] * o[2]) / l / m; } return { r, turn, span, drawn, up: drawn && up / n > .55 };
}
/** The middle line of each curl, or the strands themselves. */
function mids(P, n, K, span) {
  if (!span) return P; const w = max(1, round(span / 2)), O = P.slice(); for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) { const r = min(w, k, K - 1 - k), o = (i * K + k) * 4; let c = 0; const s = [0, 0, 0]; for (let j = k - r; j <= k + r; j++) { const q = (i * K + j) * 4; for (let e = 0; e < 3; e++) s[e] += P[q + e]; c++; } for (let e = 0; e < 3; e++) O[o + e] = s[e] / c; } return O;
}

/** The picture all strips share: columns of hairs in every tone (two for each: full, and thin for the edges), a lighter and darker hair here and there, thinner towards the tips. Returns RGBA, top row first. */
export function sheet(layers) {
  const S = SHEET, px = new Uint8Array(S * S * 4), enc = srgb;
  for (const L of layers) {
    const [y0, y1] = MAKE[L.name].y, H = y1 - y0, col = (t, s, c) => { const x = clamp(s) * (L.RAMP - 1), k = min(L.RAMP - 2, floor(x)), f = x - k, o = (t * L.RAMP + k) * 3 + c; return L.ramp[o] * (1 - f) + L.ramp[o + 3] * f; };
    for (let x = 0; x < COLS; x++) {
      const t = min(L.tones - 1, x >> 1), wisp = !L.solid && x & 1; /* every second column has few hairs that start one by one, for the edge of the hair */ for (let y = y0; y < y1; y++) for (let i = 0; i < CW; i++) { const o = (y * S + x * CW + i) * 4; for (let c = 0; c < 3; c++) px[o + c] = round(enc(col(t, (y - y0) / H, c) * (L.solid ? .95 : .8)) * 255); px[o + 3] = L.solid ? 255 : 0; } if (L.solid) continue;
      const few = L.short && !L.tight.drawn ? L.name === 'beard' ? 5 : 8 : 0 /* on short strips fine hairs would blur into one leaf */, hairs = (few || (L.tight.drawn ? 13 : 20)) * (wisp ? .55 : 1) | 0, turns = L.tight.drawn ? clamp(L.width ? H / CW * .55 : 6, 3, 9) : 0; for (let h = 0; h < hairs; h++) { // each hair a soft line, later ones over earlier ones
        const id = x * 131 + h * 17 + L.name.length * 997, r = q => hash(id * 11 + q), at = (h + .5) / hairs * (CW - 10) + 5 + (r(1) - .5) * 5, end = h % 4 === 0 ? 1 : (few ? .55 : .68) + (few ? .45 : .34) * r(2), light = max(.2, 1 + L.spread * 2 * (r(3) - .5)), wide = (L.tight.drawn ? 1.5 : few ? 1.1 + 6 / few : 1.35) + r(4) * .9, sway = (r(5) - .5) * 5, ph = r(6) * 6.28, from = wisp ? L.late * r(9) ** 1.7 : .2 * L.late * r(9) ** 1.5, amp = L.tight.drawn ? CW * (.13 + .1 * r(7)) : .8 + r(7) * 1.4, freq = L.tight.drawn ? turns * (.85 + .3 * r(8)) : 1 + 2.5 * r(8);
        for (let y = floor(from * H); y < H; y++) { const s = y / H; if (s > end) break; const m = clamp(at, 6, CW - 6), cx = L.tight.drawn ? m + (CW / 2 - m) * .35 + amp * sin(ph + 2 * PI * freq * s) : at + (CW / 2 - at) * .45 * s * s + sway * s * s + amp * sin(ph + 2 * PI * freq * s), thin = wide * (1 - .55 * smooth(end * .6, end, s)) * (.35 + .65 * smooth(from, from + .03, s)), steep = L.tight.drawn ? sqrt(1 + (amp * 2 * PI * freq / H * cos(ph + 2 * PI * freq * s)) ** 2) : 1;
          for (let i = max(1, floor(cx - thin * steep - 1)); i <= min(CW - 2, ceil(cx + thin * steep + 1)); i++) { const d = abs(i + .5 - cx) / steep, a = clamp(thin - d + .5); if (a <= 0) continue; const o = ((y0 + y) * S + x * CW + i) * 4, k = light * (1.06 - .32 * (d / (thin + .5)) ** 2), deep = .75 + .25 * smooth(0, .45, s) /* less light reaches the roots */; for (let c = 0; c < 3; c++) px[o + c] = round(px[o + c] + (enc(min(1, col(t, s, c) * k * deep)) * 255 - px[o + c]) * a); px[o + 3] = max(px[o + 3], round(a * 255)); } } }
    }
  }
  return px;
}
/** How much of a point of long hair follows the head: below the chin it lies on the shoulders and stays there. */
export const follows = (y, H) => { const j = H.joints, m = H.jointIndex, n = j[m.neck * 3 + 1], h = j[m.head * 3 + 1]; return smooth(n - .09, h - .045, y); };
