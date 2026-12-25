// Tells from a photo whether somebody wears earrings and which of ours come closest. The segmenter (photo/segment.js) looks at both lobes from close up for things worn; what it finds there is compared with our shapes,
// laid over the picture where they would hang on this very head, and its colours say which metal it is. Better none than a wrong one. Pure functions, run in the look worker.
import { STYLES, SIZE, lobeParts, measureLobes } from './jewels.js';
const { abs, min, max, hypot, sqrt, round, floor, PI, cos, sin } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x)), q_ = (v, q) => { const s = v.slice().sort((a, b) => a - b); return s[clamp(round(q * (s.length - 1)), 0, s.length - 1)] ?? 0; }, lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
const VIEWS = [160, 110, 70], WEIGHT = [.3, .3, .4], G = 2, X0 = -36, Y0 = -14, W = 2 * 36 * G + 1, H = 86 * G + 1; // sides of the close-ups in mm and what each counts; the grid all is compared on: G points per mm round the hole
const SURE = .28, HOOP = .2; // how sure the network must be; a hoop is told by its shape as well. Bare lobes stay below .15
const PARTS = new WeakMap();
function partsOf(rig) {
  let P = PARTS.get(rig); if (P) return P; const T = rig.tpl, m = {}; for (const i of [11435, 11436, 11437, 11439]) { let b = -1, e = 1e9; for (let j = 0; j < rig.nHead; j++) { const d = (T[j * 3] + T[i * 3]) ** 2 + (T[j * 3 + 1] - T[i * 3 + 1]) ** 2 + (T[j * 3 + 2] - T[i * 3 + 2]) ** 2; if (d < e) { e = d; b = j; } } m[i] = b; }
  P = lobeParts(T, rig.tris.subarray(0, rig.nHeadTris * 3), rig.region, m); PARTS.set(rig, P); return P;
}
/** Both lobes in the photo. pose: poseOf() of photo/look.js. at: the place of the hole in the camera's space (metres of the fit), n: out of the lobe, x, y: pixels, ppm: pixels per mm, views: squares [x, y, side] for the segmenter, none if the ear is turned away. */
export function lobesIn(fit, rig, pose) {
  const [fx, fy, cx, cy] = fit.K, R = pose.R, turn = v => [0, 1, 2].map(k => R[k * 3] * v[0] + R[k * 3 + 1] * v[1] + R[k * 3 + 2] * v[2]);
  return measureLobes(fit.base, partsOf(rig)).map(({ at, n, thick }, s) => { const p = pose.to(at), z = p[2], x = fx * p[0] / z + cx, y = fy * p[1] / z + cy, ppm = fx * pose.s / z / 1e3, side = turn([s ? -1 : 1, 0, 0]), l = hypot(...p), facing = -(side[0] * p[0] + side[1] * p[1] + side[2] * p[2]) / l;
    return { s, at: p, n: turn(n), thick, x, y, ppm, facing, views: facing > -.34 && ppm > .4 ? VIEWS.map(mm => [x - mm * ppm / 2, y - mm * ppm * .4, mm * ppm]) : [] }; });
}

/** masks: from segment(); masks.near is what it found in the views of each ear that has any. light: the photo's light per channel. Returns null without earrings, else {style, metal, size}, settings of the earrings module. */
export function readEarrings(photo, fit, rig, pose, masks, { light = [1, 1, 1], debug } = {}) {
  const near = masks.near || []; let k = 0; const ears = lobesIn(fit, rig, pose).map(e => ({ ...e, tris: rig.tris.subarray(0, rig.nHeadTris * 3), near: e.views.length ? near[k++] : [] })).filter(e => e.views.length && e.near?.length === e.views.length) /* fewer: nothing is worn there */.map(e => look(e, photo, fit, pose, masks, light));
  const good = ears.filter(e => e.style).sort((a, b) => b.sure - a.sure), best = good[0] || null, out = best && { style: best.style, metal: best.metal, size: round(clamp(best.size, ...SIZE) * 20) / 20 }; return debug ? { ears, out } : out;
}

function look(E, photo, fit, pose, masks, light) {
  const { ppm } = E, S = new Float32Array(W * H); // S: how sure the network is that something is worn there
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = E.x + (X0 + i / G) * ppm, y = E.y + (Y0 + j / G) * ppm; let a = 0, w = 0; E.views.forEach(([bx, by, b], v) => { const u = (x - bx) / b * 256 - .5, t = (y - by) / b * 256 - .5; if (u < 1 || t < 1 || u > 254 || t > 254) return; const p = u | 0, q = t | 0, f = u - p, g = t - q, m = E.near[v], o = q * 256 + p; a += WEIGHT[v] * ((m[o] * (1 - f) + m[o + 1] * f) * (1 - g) + (m[o + 256] * (1 - f) + m[o + 257] * f) * g) / 255; w += WEIGHT[v]; }); S[j * W + i] = w ? a / w : 0; }
  const at = (x, y) => { const i = round((x - X0) * G), j = round((y - Y0) * G); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  let peak = 0; for (let y = -5; y <= 11; y += .5) for (let x = -9; x <= 9; x += .5) peak = max(peak, S[at(x, y)]); const R = { ...E, S, peak }; if (peak < HOOP) return R;
  // everything that hangs together with it: small gaps are allowed, longer ones downwards (a thin link or chain), and nothing from above the lobe (sideburns, glasses, a plug in the ear)
  const T = max(.07, peak * .12), C = new Uint8Array(W * H), st = [], top = (-7 - Y0) * G; for (let y = -5; y <= 11; y += .5) for (let x = -9; x <= 9; x += .5) { const o = at(x, y); if (S[o] > peak * .45 && !C[o]) { C[o] = 1; st.push(o); } }
  while (st.length) { const o = st.pop(), i = o % W, j = o / W | 0; for (let b = -2 * G; b <= 5 * G; b++) for (let a = -2 * G; a <= 2 * G; a++) { const u = i + a, v = j + b, q = v * W + u; if (u >= 0 && v >= top && u < W && v < H && !C[q] && S[q] > T && (a * a + min(b, 0) ** 2) <= 4 * G * G) { C[q] = 1; st.push(q); } } }
  const px = []; let mass = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let o = 0; o < W * H; o++) if (C[o]) { const x = X0 + (o % W) / G, y = Y0 + (o / W | 0) / G, w = min(1, S[o] / (peak * .7)); px.push([x, y, w]); mass += w; if (S[o] > peak * .4) { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y); } }
  Object.assign(R, { C, box: [x0, y0, x1, y1], area: px.length / G / G }); const h = y1 - y0, rel = (x, y) => { const o = at(x, y); return o < 0 ? 0 : min(1, S[o] / (peak * .7)); };
  // a stud: one round spot, nothing round it; where cheek or jaw are in front of the lobe nothing is expected
  const seen = coverOf(E, fit, pose), open = new Uint8Array(W * H); for (let y = -13; y <= 22; y += 1 / G) for (let x = -20; x <= 20; x += 1 / G) open[at(x, y)] = seen([x, y, E.at[2] - .004 * pose.s]) ? 1 : 0;
  let stud = { score: 0 }; for (let r = 1.5; r <= 10; r += .5) for (let y = -4; y <= 9; y++) for (let x = -7; x <= 7; x++) {
    const ring_ = f => { let a = 0, n = 0; for (let i = 0; i < 12; i++) { const o = at(x + cos(i * PI / 6) * f, y + sin(i * PI / 6) * f); if (o >= 0 && open[o]) { n++; a += min(1, S[o] / (peak * .7)); } } return n < 4 ? NaN : a / n; }, q = (ring_(r * .55) + rel(x, y) + ring_(r * .9)) / 3 - ring_(r + 1.8); if (!(q > stud.score)) continue;
    let own = 0; for (const [u, v, w] of px) if ((u - x) ** 2 + (v - y) ** 2 < (r + 1.5) ** 2) own += w; const score = q * sqrt(own / mass); if (score > stud.score && (r < 4 || own > mass * .75)) stud = { score, q, r, x, y, hold: own / mass }; }
  R.stud = stud;
  // a drop: long, straight, not hollow
  { const rows = []; for (let y = y0; y <= y1; y += .5) { let a = 0, b = 0; for (let x = x0 - 1; x <= x1 + 1; x += .5) { const w = rel(x, y); if (C[at(x, y)]) { a += w * x; b += w; } } if (b > .3) { const m = a / b; rows.push({ y, x: m, fill: max(rel(m - .5, y), rel(m, y), rel(m + .5, y)) }); } }
    const n = rows.length || 1, my = rows.reduce((s, r) => s + r.y, 0) / n, mx = rows.reduce((s, r) => s + r.x, 0) / n, k = rows.reduce((s, r) => s + (r.x - mx) * (r.y - my), 0) / (rows.reduce((s, r) => s + (r.y - my) ** 2, 0) || 1), off = sqrt(rows.reduce((s, r) => s + (r.x - mx - k * (r.y - my)) ** 2, 0) / n), fill = rows.reduce((s, r) => s + r.fill, 0) / n;
    R.drop = { h, lean: k, off, fill, x: mx, score: h < 11 ? 0 : fill * clamp((2.6 - off) / 1.6) * clamp((.45 - abs(k)) / .2) * clamp((h - 11) / 4, .4) * min(1, n / 2 / h * 1.25) }; }
  const [fx, fy, cx, cy] = fit.K, m = pose.s / 1e3, n = E.n, l = hypot(n[0], n[2]) || 1, u = [n[0] / l, 0, n[2] / l], v = [-u[2], 0, u[0]]; // hoops hang in the plane of the lobe's direction and gravity
  const flat = p => [((fx * p[0] / p[2] + cx) - E.x) / ppm, ((fy * p[1] / p[2] + cy) - E.y) / ppm, p[2]];
  /** A hoop of radius r mm turned by t, its top moved by (dx, dy): how much of what can be seen of it is there, and how much of what is there belongs to it. */
  const N = 40, skip = max(1, px.length / 160 | 0); let ring = { score: 0 }, part = 0; for (let i = 0; i < px.length; i += skip) part += px[i][2];
  const hoop = (r, t, dx, dy) => {
    const c = cos(t), d = sin(t), P = []; let hit = 0, w = 0; for (let i = 0; i < N; i++) { const a = i / N * 2 * PI, f = sin(a) * r * m, g = (1 - cos(a)) * r * m, q = flat([0, 1, 2].map(e => E.at[e] - n[e] * E.thick / 2 * pose.s + (u[e] * c + v[e] * d) * f + (e === 1 ? g : 0))); q[0] += dx; q[1] += dy; const s = seen(q) ? 1 : 0, o = at(q[0], q[1]); q.push(s); P.push(q); if (!s) continue; w++; hit += o < 0 ? 0 : min(1, S[o] / (peak * .4)); }
    const recall = w ? hit / w : 0; let own = 0; if (w < N * .35 || recall < .4 || 2 * recall / (1 + recall) <= ring.score) return { score: 0 }; for (let i = 0; i < px.length; i += skip) { const [x, y, k] = px[i]; let e = 1e9; for (const q of P) if (q[3]) e = min(e, (q[0] - x) ** 2 + (q[1] - y) ** 2); own += k * clamp((3.4 - sqrt(e)) / 1.4); } const hold = own / part; return { score: 2 * recall * hold / (recall + hold) * (1 - .15 * t * t) * (.8 + .2 * min(1, w / N / .6)), recall, hold, r, t, dx, dy, P, shown: w / N };
  };
  if (h > 6) { const more = (r, t, dx, dy) => { const q = hoop(r, t, dx, dy); if (q.score > ring.score) ring = q; }; for (let r = 4.5; r < 36; r *= 1.12) if (abs(2 * r - h) < 6 + r) for (const t of [-.9, -.6, -.3, 0, .3, .6, .9]) for (const dx of [-3, 0, 3]) for (const dy of [-3, 0, 3, 6]) more(r, t, dx, dy);
    if (ring.score) for (const k of [1, .5]) { const b = ring; for (const r of [.94, 1, 1.06]) for (const t of [-.15, 0, .15]) for (const dx of [-1.3, 0, 1.3]) for (const dy of [-1.3, 0, 1.3]) more(b.r * r ** k, b.t + t * k, b.dx + dx * k, b.dy + dy * k); } }
  R.ring = ring; { let w = 0; for (const q of ring.P || []) w = max(w, abs(q[0] - ring.P[0][0])); ring.wide = ring.P ? w / ring.r : 0; }
  // which it is: the shape that explains it best, if it does so well enough; a hoop seen from its edge could be anything
  const own = y0 > -6.4 /* or it comes down from above the lobe: sideburns, glasses */, isRing = own && ring.score > .72 && ring.hold > .68 && ring.recall > .74 && ring.wide > .3, isDrop = own && peak > SURE && R.drop.score > .55 && h >= 12 && h < 60 && x1 - x0 < h * .55, isStud = peak > SURE && stud.q > .5 && stud.hold > .28;
  if (isRing && !(isDrop && R.drop.score > ring.score) && !(isStud && stud.score > ring.score)) { R.style = ring.r < 8.6 ? 'huggie' : ring.r < 18 ? 'hoop' : 'large'; R.size = ring.r / STYLES[R.style].ring; R.sure = ring.score * peak; }
  else if (isDrop && !(isStud && stud.score > R.drop.score)) { R.style = 'drop'; R.size = (h - 1) / 27; R.sure = R.drop.score * peak; }
  else if (isStud && (h < 14 || !own || stud.hold > .8)) { R.style = 'stud'; R.sure = stud.score * peak; }
  if (!R.style) return R;
  const dots = []; if (STYLES[R.style]?.ring) { const P = ring.P; for (let i = 0; i < N * 3; i++) { const p = P[i / 3 | 0], q = P[((i / 3 | 0) + 1) % N], f = i % 3 / 3, l = hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (q[1] - p[1]) / l, ny = (p[0] - q[0]) / l; if (!p[3] || !q[3]) continue; let b = null, e = peak * .3; for (let t = -3; t <= 3; t += .25) { const x = p[0] + (q[0] - p[0]) * f + nx * t, y = p[1] + (q[1] - p[1]) * f + ny * t, o = at(x, y); if (o >= 0 && S[o] > e) { e = S[o]; b = [x, y]; } } if (b) dots.push(b); } } // along the wire
  else for (let y = -7; y < y1 + 1; y += 1 / ppm) for (let x = -20; x < 20; x += 1 / ppm) { const o = at(x, y); if (o >= 0 && C[o] && S[o] > peak * .52) dots.push([x, y]); }
  const c = R.colour = colourOf(E, photo, masks, light, S, dots); if (!c) { R.style = null; return R; }
  // gold is yellow, silver and stones have no colour, rose gold is as red as skin. How far green stands out over red and blue hardly changes with the warmth of the light, so it is taken as photographed
  R.yellow = c.gr * c.gr / c.br * light[1] * light[1] / light[0] / light[2]; R.metal = c.mid < .4 * c.skin && c.high < .9 * c.skin ? 'black' : R.yellow > 1.12 && c.br < 1.2 || R.yellow > .95 && c.br < .54 && c.gr > .69 ? 'gold' : R.yellow < .76 && c.gr < .76 ? 'rose' : 'silver';
  if (R.style === 'stud') { const r = min(stud.r * 1.4, stud.r * .5 + 2.2) /* the network draws small things smaller and large ones larger */, smooth = c.high < 2.4 * c.mid && c.mid > .6 * c.skin; R.style = R.metal !== 'silver' ? 'ball' : r > 3 && smooth ? 'pearl' : 'stone'; R.size = r / STYLES[R.style].r; if (R.style !== 'pearl' && stud.r > 5) R.style = null; /* a disc or a flower: none of ours */ }
  return R;
}
/** Colours of what is worn, in the light of the photo: how bright its darker, middle and lighter parts are, the bare skin beside it, and the hue of the lighter half (green and blue against red). */
function colourOf(E, photo, masks, light, S, at) {
  const K = [], { ppm } = E, d = photo.data, w = photo.width, h = photo.height, [bx, by] = masks.box, lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }, col = (x, y) => { const o = (y * w + x) * 4; return x < 0 || y < 0 || x >= w || y >= h ? null : [0, 1, 2].map(e => lin(d[o + e]) / light[e]); };
  for (let v = -12; v < 12; v += 1 / ppm) for (let u = -12; u < 12; u += 1 / ppm) { if (u * u + v * v > 144 || S[clamp(round((v - Y0) * G), 0, H - 1) * W + round((u - X0) * G)] > .08) continue; const x = floor(E.x + u * ppm), y = floor(E.y + v * ppm), i = x - bx, j = y - by; if (i >= 0 && j >= 0 && i < masks.width && j < masks.height && masks.face[j * masks.width + i] > 215) { const c = col(x, y); if (c) K.push(lum(c)); } }
  const V = at.map(([u, v]) => col(floor(E.x + u * ppm), floor(E.y + v * ppm))).filter(Boolean); if (V.length < 4) return null; V.sort((a, b) => lum(a) - lum(b)); const L = V.map(lum), top = V.slice(V.length * .55 | 0, max(1, V.length * .97 | 0)), m = [0, 1, 2].map(e => top.reduce((s, v) => s + v[e], 0) / (top.length || 1));
  return { n: V.length, dark: q_(L, .2), mid: q_(L, .5), high: q_(L, .9), skin: K.length > 8 ? q_(K, .5) : .25, gr: m[1] / m[0], br: m[2] / m[0] };
}
/** Tells whether a point (mm beside and below the hole, depth) is in front of the head. */
function coverOf(E, fit, pose) {
  const P = pose.P, Z = new Map(), [fx, fy, cx, cy] = fit.K, key = (x, y) => (round(x / 1.5) + 100) * 1000 + round(y / 1.5) + 100, put = (x, y, z) => { const k = key(x, y); if (!(Z.get(k) < z)) Z.set(k, z); }, T = E.tris, q = i => { const z = P[i * 3 + 2]; return [((fx * P[i * 3] / z + cx) - E.x) / E.ppm, ((fy * P[i * 3 + 1] / z + cy) - E.y) / E.ppm, z]; };
  for (let t = 0; t < T.length; t += 3) { const a = q(T[t]); if (abs(a[0]) > 45 || a[1] < -20 || a[1] > 85) continue; const b = q(T[t + 1]), c = q(T[t + 2]), n = min(8, 1 + (max(hypot(a[0] - b[0], a[1] - b[1]), hypot(a[0] - c[0], a[1] - c[1]), hypot(b[0] - c[0], b[1] - c[1])) / 1.2 | 0)); for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v; put(a[0] * w + b[0] * u + c[0] * v, a[1] * w + b[1] * u + c[1] * v, a[2] * w + b[2] * u + c[2] * v); } }
  return p => !(Z.get(key(p[0], p[1])) < p[2] - .0025 * pose.s);
}
