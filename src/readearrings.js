// Tells from a photo whether somebody wears earrings and which of ours come closest. The segmenter (photo/segment.js) looks at both lobes from close up and says whether something is worn there and about where;
// the photo itself then says what: our shapes are laid over it where they would hang on this very head, and the colours on them give the metal. Better none than a wrong one. Pure functions, run in the look worker.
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

/** masks: from segment(); masks.near is what it found in the views of each ear that has any. Returns null without earrings, else {style, metal, size}, settings of the earrings module. */
export function readEarrings(photo, fit, rig, pose, masks, { debug } = {}) {
  const near = masks.near || []; let k = 0; const ears = lobesIn(fit, rig, pose).map(e => ({ ...e, tris: rig.tris.subarray(0, rig.nHeadTris * 3), near: e.views.length ? near[k++] : [] })).filter(e => e.views.length && e.near?.length === e.views.length) /* fewer: nothing is worn there */.map(e => look(e, photo, fit, pose, masks));
  const by = {}; for (const e of ears) if (e.kind) (by[e.kind] ||= []).push(e); const L = Object.values(by).map(E => ({ E, sure: E.reduce((s, e) => s + e.sure, 0) })).sort((a, b) => b.sure - a.sure); let out = null, tint = null;
  const top = L.findIndex(l => l.E[0].kind === 'stud'); if (L.length > 1 && top >= 0) L.splice(top, 1); /* of a ring or drop sometimes only the top is noticed on the other side */
  if (L.length && !(L[1]?.sure > .8 * L[0].sure) /* the ears tell different stories */) {
    const { E } = L[0], w = E.reduce((s, e) => s + e.sure, 0), r = E.reduce((s, e) => s + e.r * e.sure, 0) / w, { kind } = E[0]; tint = metalOf(E, kind === 'stud'); let { metal } = tint;
    const style = kind === 'ring' ? r < 8.6 ? 'huggie' : r < 18 ? 'hoop' : 'large' : kind === 'drop' ? 'drop' : kind === 'pearl' ? metal === 'black' ? null : 'pearl' : metal !== 'silver' ? 'ball' : r > 3.6 && tint.mid > 1 && tint.high < 1.5 * tint.mid ? 'pearl' : 'stone', S = STYLES[style]; if (style === 'pearl') metal = 'silver';
    if (style) out = { style, metal, size: round(clamp(kind === 'ring' ? r / S.ring : kind === 'drop' ? (r - 1) / 27 : r / S.r, ...SIZE) * 20) / 20 };
  } return debug ? { ears, out, tint } : out;
}

function look(E, photo, fit, pose, masks) {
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
  R.open = (x, y) => { const o = at(x, y); return o >= 0 && !!open[o]; }; let stud = { score: 0 }; for (let r = 1.5; r <= 10; r += .5) for (let y = -4; y <= 9; y++) for (let x = -7; x <= 7; x++) {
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
  // The network draws small things as blurred spots, so the photo itself decides what they are: a pearl is an even disc with an edge all round, the wire of a hoop a thin line that follows our ring.
  const see = sampler(photo, E), disc = R.disc = discIn(see, R, px, mass), wire = R.wire = ring.P ? wireAlong(see, ring.P) : { score: 0, jump: 9, colours: [] }, line = wire.score > .85 && wire.jump < .6, own = y0 > -6.4; // else it comes down from above the lobe: sideburns, glasses, something in the ear
  const big = ring.r > 8.6, hollow = ring.score > disc.score + .28 && ring.score > stud.score && line /* a ring is seen better than a disc */, pearl = !hollow && disc.r >= 3 && disc.uneven < .035 && disc.top > .3 && (disc.score > .5 && disc.spread < .085 && peak > (disc.score > .6 ? HOOP : SURE) || disc.score > .4 && stud.r >= 4 && stud.score > max(.9, ring.score + .05) /* a spot as clear as can be */ && peak > SURE), isDrop = own && (peak > SURE || peak > HOOP && R.drop.score > .85) && R.drop.score > .55 && h >= 12 && h < 60 && x1 - x0 < h * .55 && !(big && ring.wide > .35 && ring.recall > .8) /* one side of a hoop */, isStud = (peak > SURE || peak > .25 && disc.score > .8 && disc.edge > .95 && stud.hold > .95 /* dark, but as clear as can be */) && stud.q > .5 && stud.hold > .28 && stud.r <= 5 && disc.score > .45 && disc.r <= 4;
  const isRing = ring.wide > .3 && (own && ring.score > .72 && ring.hold > .68 && ring.recall > .74 && (big || disc.score < .6) || big && (own ? line && ring.recall > .6 || peak > .5 && ring.recall > .8 && ring.wide > .35 && ring.hold > .6 : ring.recall > .9 && wire.score > .8 && wire.jump < .5) && ring.score + ring.recall > 1.3);
  const spot = min(stud.r * 1.4, stud.r / 2 + 2.2); /* the network draws small things smaller and large ones larger */
  if (pearl) Object.assign(R, { kind: 'pearl', r: max(disc.r, min(spot, disc.r * 1.5)), sure: disc.score * peak, colours: disc.colours }); else if (isRing && !(isDrop && !line && R.drop.score > ring.score) && !(isStud && !big && stud.score > ring.score)) Object.assign(R, { kind: 'ring', r: ring.r, sure: ring.score * peak, colours: wire.colours });
  else if (isDrop) Object.assign(R, { kind: 'drop', r: h, sure: R.drop.score * peak }); else if (isStud && (h < 14 || !own)) Object.assign(R, { kind: 'stud', r: spot, sure: stud.score * peak, colours: disc.colours });
  if (R.kind) { R.colours ||= px.filter(([x, y]) => S[at(x, y)] > peak * .52).map(([x, y]) => see(x, y)).filter(Boolean); R.skin = skinBy(E, masks, S, see); }
  return R;
}
const LIGHT = Float32Array.from({ length: 256 }, (_, i) => Math.cbrt(i <= 10 ? i / 255 / 12.92 : ((i / 255 + .055) / 1.055) ** 2.4)), far = (a, b) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The photo beside a lobe: (mm right of the hole, mm below it) -> cube roots of linear red, green, blue, in which equal steps look about equal. */
function sampler({ data: d, width: w, height: h }, { x, y, ppm }) {
  return (u, v) => { const X = x + u * ppm - .5, Y = y + v * ppm - .5, i = floor(X), j = floor(Y), a = X - i, b = Y - j; if (i < 0 || j < 0 || i > w - 2 || j > h - 2) return null; const o = (j * w + i) * 4, q = o + w * 4, c = [0, 0, 0]; for (let e = 0; e < 3; e++) c[e] = (LIGHT[d[o + e]] * (1 - a) + LIGHT[d[o + 4 + e]] * a) * (1 - b) + (LIGHT[d[q + e]] * (1 - a) + LIGHT[d[q + 4 + e]] * a) * b; return c; };
}
/** The disc that best explains what is worn: how clear its edge is all round, how even it is inside (a highlight does not count). */
function discIn(see, { ppm, open, box }, px, mass) {
  const A = 20, dl = max(.7, 1.1 / ppm), med = (L, e) => q_(L.map(p => p[e]), .5); let best = { score: 0 };
  const test = (r, x, y) => {
    let edge = 0, top = 0, tops = 0, lost = 0; const I = []; for (let i = 0; i < A; i++) { const a = i * 7 % A / A * 2 * PI, c = cos(a), s = sin(a); if (!open(x + c * (r + dl), y + s * (r + dl))) continue; const p = see(x + c * (r - dl), y + s * (r - dl)), q = see(x + c * (r + dl), y + s * (r + dl)); if (!p || !q) continue; const k = min(1, far(p, q) / .16); edge += k; lost += 1 - k; if (lost > A * (1 - max(.5, best.score))) return; if (s < -.5) { top += k; tops++; } I.push(p); }
    const n = I.length; if (n < 9 || (edge /= n) < .5) return; let hold = 0; for (const [u, v, w] of px) if ((u - x) ** 2 + (v - y) ** 2 < (r + 1.5) ** 2) hold += w; if ((hold /= mass) < .5) return;
    const m = [0, 1, 2].map(e => med(I, e)), spread = I.reduce((s, p) => s + min(.3, far(p, m)), 0) / n; let hole = 0; for (const [u, v] of [[0, 0], [.4, 0], [-.4, 0], [0, .4], [0, -.4]]) hole += max(0, m[1] - (see(x + u * r, y + v * r) || m)[1]) / 5; // darker inside than at the rim: a ring
    const score = edge * max(0, 1 - spread / .25) * max(0, 1 - max(0, hole - .03) / .12) * (.8 + .2 * n / A) * min(1, hold / .85); if (score > best.score) best = { score, x, y, r, edge, hold, spread, hole, top: tops ? top / tops : 0 };
  };
  for (const r of [1.5, 2, 2.5, 3, 3.75, 4.5, 5.5, 6.5, 7.5, 8.5]) { const st = clamp(r / 4, .75, 1.25); for (let y = max(-4, box[1] - 2 + r / 2); y <= min(12, box[3] + 2 - r / 2); y += st) for (let x = max(-9, box[0] - 2 + r * .3); x <= min(9, box[2] + 2 - r * .3); x += st) test(r, x, y); }
  if (best.score) for (const d of [.6, .3]) { const { x, y, r } = best; for (const k of [-d, 0, d]) for (const u of [-d, 0, d]) for (const v of [-d, 0, d]) test(max(1.5, r + k), x + u, y + v); }
  if (!best.score) return best; const { x, y, r } = best, C = best.colours = []; for (let u = -.8; u < .9; u += .2) for (let v = -.8; v < .9; v += .2) if (u * u + v * v < .7 && open(x + u * r, y + v * r)) { const c = see(x + u * r, y + v * r); if (c) C.push(c); }
  const m = [0, 1, 2].map(e => med(C, e)); best.uneven = C.reduce((s, p) => s + min(.4, p[1] > m[1] ? max(0, abs(p[0] - p[2] - m[0] + m[2]) - .03) : max(0, far(p, m) - .06)), 0) / (C.length || 1); return best;
}
/** Follows the ring through the photo: is there a thin line all along, and how much does it wander? With the colours on it. */
function wireAlong(see, P) {
  const colours = []; let n = 0, score = 0, jump = 0, last = null; for (let i = 0; i < P.length * 3; i++) { const p = P[i / 3 | 0], q = P[((i / 3 | 0) + 1) % P.length], f = i % 3 / 3, l = hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (q[1] - p[1]) / l, ny = (p[0] - q[0]) / l, x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f; if (!p[3] || !q[3]) continue; n++; let b = 0, bt = 0, bc = null;
    for (let t = -3; t <= 3; t += .25) { const c = see(x + nx * t, y + ny * t); if (c) for (const w of [1.6, 2.4]) { const a = see(x + nx * (t - w), y + ny * (t - w)), d = see(x + nx * (t + w), y + ny * (t + w)); if (!a || !d) continue; const v = min(far(a, c), far(c, d)) - .02 * abs(t); if (v > b) { b = v; bt = t; bc = c; } } } score += min(1, b / .1); if (b > .06) colours.push(bc); if (last != null) jump += min(2, abs(bt - last)); last = bt; }
  return { score: n ? score / n : 0, jump: n > 1 ? jump / (n - 1) : 9, colours };
}
/** Bare skin beside the lobe, linear. */
function skinBy({ x, y, ppm }, masks, S, see) {
  const K = [], [bx, by] = masks.box; for (let v = -14; v < 12; v += .5) for (let u = -16; u < 16; u += .5) { if (S[round((v - Y0) * G) * W + round((u - X0) * G)] > .08) continue; const i = floor(x + u * ppm) - bx, j = floor(y + v * ppm) - by; if (i < 0 || j < 0 || i >= masks.width || j >= masks.height || masks.face[j * masks.width + i] < 216) continue; const c = see(u, v); if (c) K.push(c); }
  return K.length > 8 ? [0, 1, 2].map(e => q_(K.map(c => c[e]), .5) ** 3) : null;
}
/** Which metal: colours of what is worn against the skin beside it. Gold is yellow, silver and stones have no colour of their own, rose gold is as red as skin. */
function metalOf(ears, small) {
  const V = ears.flatMap(e => e.colours).map(c => c.map(v => v ** 3)).sort((a, b) => lum(a) - lum(b)), L = V.map(lum), top = V.slice(V.length * .55 | 0, max(1, V.length * .97 | 0)), m = [0, 1, 2].map(e => top.reduce((s, v) => s + v[e], 0) / (top.length || 1)), K = ears.map(e => e.skin).filter(Boolean), skin = K.length ? [0, 1, 2].map(e => K.reduce((s, c) => s + c[e], 0) / K.length) : [.45, .27, .2];
  const c = { mid: q_(L, .5) / lum(skin), high: q_(L, .9) / lum(skin), gr: m[1] / m[0], br: m[2] / m[0] }; c.yellow = c.gr * c.gr / c.br;
  return { ...c, metal: c.mid < .4 && c.high < .9 ? 'black' : c.br < .8 && c.yellow > (small ? 1.12 : .9) ? 'gold' : c.yellow < .76 && c.gr < .62 ? 'rose' : 'silver' };
}
/** Tells whether a point (mm beside and below the hole, depth) is in front of the head. */
function coverOf(E, fit, pose) {
  const P = pose.P, Z = new Map(), [fx, fy, cx, cy] = fit.K, key = (x, y) => (round(x / 1.5) + 100) * 1000 + round(y / 1.5) + 100, put = (x, y, z) => { const k = key(x, y); if (!(Z.get(k) < z)) Z.set(k, z); }, T = E.tris, q = i => { const z = P[i * 3 + 2]; return [((fx * P[i * 3] / z + cx) - E.x) / E.ppm, ((fy * P[i * 3 + 1] / z + cy) - E.y) / E.ppm, z]; };
  for (let t = 0; t < T.length; t += 3) { const a = q(T[t]); if (abs(a[0]) > 45 || a[1] < -20 || a[1] > 85) continue; const b = q(T[t + 1]), c = q(T[t + 2]), n = min(8, 1 + (max(hypot(a[0] - b[0], a[1] - b[1]), hypot(a[0] - c[0], a[1] - c[1]), hypot(b[0] - c[0], b[1] - c[1])) / 1.2 | 0)); for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v; put(a[0] * w + b[0] * u + c[0] * v, a[1] * w + b[1] * u + c[1] * v, a[2] * w + b[2] * u + c[2] * v); } }
  return p => !(Z.get(key(p[0], p[1])) < p[2] - .0025 * pose.s);
}
