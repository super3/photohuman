// What a face is beyond the plain sum of its 68 shapes: shapes that only appear when several controls act together (Mixes), and skin that slides over the teeth
// instead of sinking into them, with the lining of the mouth behind it (Contact). Works on the finished positions of one frame (Human.cur), so it holds for every
// person, slider, clip and camera capture alike. At rest it moves nothing.
import { smooth } from './math.js';
import { download } from './gl.js';

export class Flesh {
  constructor(h) { this.on = true; this.mixes = new Mixes(h); this.contact = new Contact(h); }
  /** Called once per frame by Human._express(), after the sum of the shapes. cur: 4 numbers per vertex, expr: the 68 weights. */
  apply(cur, expr) { if (!this.on) return; this.mixes.apply(cur, expr); this.contact.apply(cur, expr); }
  /** How much further these weights part the lips than the plain sum of the shapes says, metres, at the pairs of vertices given to mixes.pairs(). Lips that shall be closed need to know. */
  gap(w) { return this.on ? this.mixes.gap(w) : null; }
  /** How far skin was pushed off the teeth in this frame, metres. */
  get moved() { return this.contact.moved; }
  /** Resolves when nothing is on its way any more; what has come is there in full. */
  ready() { return this.mixes.ready(); }
}

// ---------- shapes of several controls together ----------
const FADE = 300;                                       // ms in which they appear once they are loaded
/** assets/mixes.json: { nMove, entries, points, scale, list: [{ name, of: [[control, from, full, until], ...], sided }] }; mixes.bin: Uint16 index of each point (the half with x >= 0), then
 *  Int16[3 * points] per shape. A shape's weight is the product of a hat over each control: 0 at `from`, 1 at `full`, 0 at `until` (9 = stays), with soft flanks. sided: left and right
 *  follow their own controls. Made by tools/bake_mixes.py for one state of human.bin: when nMove or entries (length of exprIdx) differ, or the files are missing, the plain sum stays. */
export class Mixes {
  constructor(h) { this.h = h; this.list = []; this.k = 0; this.t = 0; this.sum = new Float32Array(2); this.gaps = new Float32Array(5); this.lips = null; }
  /** Fetches the files once: some time after the first picture, or as soon as somebody waits for a finished one. */
  _fetch() { return this.job ||= this.load(this.h.url).catch(e => { if (!e.missing) console.warn(`mixes: ${e.message}`); }); }
  ready() { return this._fetch().then(() => { this.k = 1; }); }
  _fade() {
    const t = performance.now(); if (this.list.length) this.k = Math.min(1, this.k + Math.min(50, t - this.t) / FADE); else if (!this.soon) { this.soon = true; globalThis.requestIdleCallback ? requestIdleCallback(() => this._fetch(), { timeout: 4000 }) : setTimeout(() => this._fetch(), 1500); } this.t = t;
  }
  async load(url) {
    const m = await download(url + 'mixes.json', r => r.json()), { h } = this, { a, nMove } = h; if (m.nMove !== nMove || m.entries !== a.exprIdx.length || !m.list?.length) return;
    const buf = await download(url + 'mixes.bin'), n = m.points, half = new Uint16Array(buf, 0, n), D = new Int16Array(buf.slice(n * 2)), X = h.template, at = [], src = []; if (D.length < m.list.length * n * 3) return;
    for (let i = 0; i < n; i++) { const v = half[i], w = a.mirror[v]; at.push(v); src.push(i); if (w !== v && w < nMove) { at.push(w); src.push(~i); } }   // ~i: the other half, x turned round
    this.at = Uint16Array.from(at); this.src = Int32Array.from(src); this.side = Float32Array.from(at, v => smooth(-.012, .012, X[v * 3])); this.scale = m.scale;
    const E = h.exprIndex, find = (n, s) => { const f = [n, n + s, n + s + 't', n + s + 'b', n.replace(/_([tb])$/, s + '$1')].filter((k, i, l) => k in E && l.indexOf(k) === i); return (f.includes(n) ? [n] : f).map(k => E[k]); };
    const list = m.list.map((s, i) => ({ name: s.name, sided: !!s.sided, d: D.subarray(i * n * 3, (i + 1) * n * 3), of: s.of.map(([n, a, b, c]) => ({ a, b, c, l: find(n, '_l'), r: find(n, '_r') })), l: 0, r: 0 })); if (list.some(s => s.of.some(o => !o.l.length || !o.r.length))) return; this.list = list; this._lips();
  }
  /** Weights of all shapes for these 68 weights, never more than 1 in all; true if any is there. */
  _weigh(w) {
    let L = 0, R = 0; for (const s of this.list) { let l = 1, r = 1; for (const o of s.of) { const x = mean(o.l, w), y = mean(o.r, w); if (s.sided) { l *= hat(o, x); r *= hat(o, y); } else { const q = hat(o, (x + y) / 2); l *= q; r *= q; } } s.l = l; s.r = r; L += l; R += r; }
    const m = Math.max(L, R); if (m > 1) for (const s of this.list) { s.l /= m; s.r /= m; } return m > .002;
  }
  apply(cur, w) {
    if (this.k < 1) this._fade();
    if (!this.list.length || !this._weigh(w)) return; const { at, src, side } = this, n = at.length;
    for (const s of this.list) { const k = this.k * this.scale, r = s.r * k, d = s.l * k - r, D = s.d; if (s.l < .001 && s.r < .001) continue; for (let i = 0; i < n; i++) { const v = at[i] * 4, j = src[i], o = (j < 0 ? ~j : j) * 3, q = r + d * side[i]; cur[v] += j < 0 ? -q * D[o] : q * D[o]; cur[v + 1] += q * D[o + 1]; cur[v + 2] += q * D[o + 2]; } }
  }
  /** Which pairs of vertices (upper lip, lower lip) face.js keeps an eye on. */
  pairs(list) { this.lips = list; this._lips(); }
  _lips() { const { lips, at, src, scale } = this; if (!lips || !this.list.length) return; this.gaps = new Float32Array(lips.length); const where = lips.flat().map(v => at.indexOf(v)); for (const s of this.list) s.y = Float32Array.from(where, i => i < 0 ? 0 : s.d[(src[i] < 0 ? ~src[i] : src[i]) * 3 + 1] * scale); this.lipSide = Float32Array.from(where, i => i < 0 ? 0 : this.side[i]); }
  gap(w) { const g = this.gaps.fill(0), S = this.lipSide; if (!this.k || !this.list.length || !S || !this._weigh(w)) return g; for (const s of this.list) if (s.l > .001 || s.r > .001) for (let i = 0; i < g.length; i++) { const u = i * 2, q = u + 1; g[i] += this.k * (s.y[u] * (s.r + (s.l - s.r) * S[u]) - s.y[q] * (s.r + (s.l - s.r) * S[q])); } return g; }
  /** For others who follow some of the skin (glasses.js): which of these vertices the shapes move, and what they add to X there, 3 numbers per vertex in millimetres, for these 68 weights. */
  track(list) { const where = new Map(Array.from(this.at || [], (v, i) => [v, i])), o = []; list.forEach((v, i) => { if (where.has(v)) o.push(i, where.get(v)); }); return Int32Array.from(o); }
  add(track, w, X) {
    if (!this.k || !this.list.length || !this._weigh(w)) return; const { src, side } = this, k = this.k * this.scale * 1e3;
    for (const { l, r, d } of this.list) if (l > .001 || r > .001) for (let m = 0; m < track.length; m += 2) { const i = track[m] * 3, j = src[track[m + 1]], o = (j < 0 ? ~j : j) * 3, q = k * (r + (l - r) * side[track[m + 1]]); X[i] += j < 0 ? -q * d[o] : q * d[o]; X[i + 1] += q * d[o + 1]; X[i + 2] += q * d[o + 2]; }
  }
}
const most = (I, w) => { let m = 0; for (let k = 0; k < I.length; k++) m = Math.max(m, Math.abs(w[I[k]])); return m; }, mean = (I, w) => { let s = 0; for (let i = 0; i < I.length; i++) s += w[I[i]]; return s / I.length; }, hat = ({ a, b, c }, x) => x <= a || x >= c ? 0 : x < b ? smooth(a, b, x) : c > 8 ? 1 : 1 - smooth(b, c, x);

// ---------- skin against teeth, lining against skin ----------
const C = .0015, NX = 64, NY = 72, X0 = -.048, FAR = -9, ROUND = .0017;   // grid over the front of the teeth, metres
const FALL = .010;                                     // metres over the skin after which a push has faded to a third
const THICK = .75;                                     // how much of its thickness at rest a lip keeps in a wide smile
const DOWN = 1.3, SIDE = 3;                            // how steeply the wall falls beyond the teeth: gently above and below them, along the row as steeply as the arch of the teeth itself
const GAP = .0011;                                     // metres kept between teeth and skin
const DEEP = .0022, BEHIND = .0006;                    // metres between the skin and the lining under it: as at rest, but at most and at least this much
/** GNM says where somebody's teeth are, but others are drawn there (materials/mouth.js). How much further forward those stand, measured over all people: up to 1 mm at the middle of the lower row, a little in the upper one, whose sides stand further back instead. x: metres from the middle. */
const FRONT = (lower, x) => lower ? .0004 + .0006 * smooth(.007, .003, x) : .0003 - .003 * smooth(.016, .027, x);

/** The front of the teeth is drawn into a small height field each frame. Skin round the mouth that lies behind it is lifted out and takes its neighbours along; the inner side of the lips and the
 *  lining next to them go with the skin they belong to, so that a lip moves as a whole and is never pressed flat. Then the lining is kept under the skin in front of it. */
export class Contact {
  constructor(h) {
    this.h = h; const { a, nMove: M, template: T } = h, R = a.region, G = a.rGeo;
    // the front of the teeth: the foremost vertex of every cell, upper and lower row apart
    const best = new Map(); for (const v of new Set(Array.from(a.idx_teeth, i => G[i]))) { if (R[v * 8 + 5] > 127) continue; const k = (v < M ? 1e6 : 0) + ((T[v * 3] - X0) / C | 0) * 1000 + ((T[v * 3 + 1] - 1.4) / C | 0), b = best.get(k); if (b === undefined || T[v * 3 + 2] > T[b * 3 + 2]) best.set(k, v); }
    const row = [...best.values()].filter(v => T[v * 3 + 2] > .085), up = row.filter(v => v >= M); this.teeth = Uint16Array.from([...up, ...row.filter(v => v < M)]); this.nUp = up.length; this.mid = up.reduce((m, v) => Math.abs(T[v * 3]) < .004 && T[v * 3 + 1] < T[m * 3 + 1] ? v : m, up[0]);
    this.more = new Float32Array(this.teeth.length); this.z = new Float32Array(NX * NY); this.top = new Float32Array(NX * NY); this._place(T);
    // the skin that lies in front of them, and how much of it takes part: all up to 15 mm from the lips, nothing beyond 24 mm
    const red = []; for (let v = 0; v < M; v++) if (R[v * 8] > 127) red.push(T[v * 3], T[v * 3 + 1], T[v * 3 + 2]);
    const near = o => { let d = 9; for (let l = 0; l < red.length; l += 3) d = Math.min(d, (T[o] - red[l]) ** 2 + (T[o + 1] - red[l + 1]) ** 2 + (T[o + 2] - red[l + 2]) ** 2); return Math.min(1, Math.max(0, (.024 - Math.sqrt(d)) / .009)); }, q = [], full = [], id = new Int32Array(h.nBody).fill(-1);
    for (let v = 0; v < M; v++) { const o = v * 3; if (Math.abs(T[o]) > .046 || T[o + 1] < 1.485 || T[o + 1] > 1.575 || T[o + 2] < .078 || R[v * 8] <= 127 && R[v * 8 + 2] <= 127 && R[v * 8 + 7] <= 127 || T[o + 2] < this._wall(T[o], T[o + 1]) - .0005) continue; /* not behind the teeth or under the jaw */ const f = near(o); if (f > 0) { id[v] = q.length; q.push(v); full.push(f); } }
    this.more = Float32Array.from(this.teeth, v => FRONT(v < M, Math.abs(T[v * 3]))); const n = q.length, N = a.ring, lining = i => R[q[i] * 8 + 2] > 127 && R[q[i] * 8] <= 127;
    const faces = i => { const o = q[i] * 3; let z = 0; for (let k = 0; k < 8; k++) { const b = N[q[i] * 8 + k] * 3, c = N[q[i] * 8 + (k + 1 & 7)] * 3; z += (T[b] - T[o]) * (T[c + 1] - T[o + 1]) - (T[b + 1] - T[o + 1]) * (T[c] - T[o]); } return z > 0; }, front = q.map((_, i) => !lining(i) && faces(i)); // the inner side of the lips faces back
    this.q = Uint16Array.from(q); this.full = Float32Array.from(full); this.out = Uint16Array.from(q.keys()).filter(i => front[i]); this.lin = Uint16Array.from(q.keys()).filter(lining); this.gap = new Float32Array(n); this.lim = new Float32Array(n); this.p = new Float32Array(n); this.t = new Float32Array(n); this.f = new Float32Array(NX * NY); this.n = new Float32Array(NX * NY); this.at = new Float32Array(35 * 4);
    this.nb = new Uint16Array(n * 8); this.less = new Float32Array(n * 8); for (let i = 0; i < n * 8; i++) { const j = id[N[q[i >> 3] * 8 + (i & 7)]]; const n = j >= 0 && front[j] ? j : i >> 3; this.nb[i] = n; this.less[i] = Math.exp(-Math.hypot(T[q[n] * 3] - T[q[i >> 3] * 3], T[q[n] * 3 + 1] - T[q[i >> 3] * 3 + 1], T[q[n] * 3 + 2] - T[q[i >> 3] * 3 + 2]) / FALL); }
    // everything behind the outer skin follows it, ring by ring inwards, less and less from 3 to 14 mm: point, how much of it, up to 8 points one ring further out
    const way = new Float32Array(n).fill(9), step = (i, j) => Math.hypot(T[q[i] * 3] - T[q[j] * 3], T[q[i] * 3 + 1] - T[q[j] * 3 + 1], T[q[i] * 3 + 2] - T[q[j] * 3 + 2]), inner = []; let ring = [...this.out]; for (const i of ring) way[i] = 0;
    while (ring.length) { const next = new Map(); for (const i of ring) for (let k = 0; k < 8; k++) { const j = id[N[q[i] * 8 + k]]; if (j < 0 || way[j] < 9) continue; next.has(j) ? next.get(j).add(i) : next.set(j, new Set([i])); } for (const [j, from] of next) { way[j] = Math.min(...[...from].map(i => way[i] + step(i, j))); const l = [...from]; inner.push(j, l.length, ...Array.from({ length: 8 }, (_, k) => l[k] ?? 0)); } ring = [...next.keys()]; }
    this.inner = Uint16Array.from(inner); this.go = Float32Array.from({ length: inner.length / 10 }, (_, k) => smooth(.014, .003, way[inner[k * 10]])); this.thick = new Float32Array(this.go.length);
    // controls that move any of this skin: while all of them rest there is nothing to do
    const E = a.exprOff, far = new Float32Array(68); for (let s = 0; s < 68; s++) for (let k = E[s]; k < E[s + 1]; k++) if (id[a.exprIdx[k]] >= 0) far[s] = Math.max(far[s], Math.abs(a.exprDelta[k * 3]), Math.abs(a.exprDelta[k * 3 + 1]), Math.abs(a.exprDelta[k * 3 + 2])); this.act = Uint8Array.from(far.keys()).filter(s => far[s] > 5e-4); this.ver = -1; this.moved = 0; const X = Object.entries(h.exprIndex), some = r => Uint8Array.from(X.filter(([n]) => r.test(n)), ([, i]) => i); this.wide = some(/^lip_(corner_puller|stretcher)/); this.roll = some(/^lip_(pucker|funneler|suck)/);
  }
  /** Draws teeth into the height field z: each point a flat disc of radius ROUND, which closes the gaps between them, and from there on a slope. Skin that glides over the edge of a tooth is lifted little by little and never jumps, and because
   *  every cell depends smoothly on where the points are, nothing jumps while the jaw moves either. from: which of this.teeth; over: a field to start from, already finished. */
  _draw(z, P, s, from, to, over) {
    const { teeth, more, y0 } = this; z.fill(FAR);
    for (let k = from; k < to; k++) { const o = teeth[k] * s, x = (P[o] - X0) / C - .5, y = (P[o + 1] - y0) / C - .5, t = P[o + 2] + more[k], a = Math.round(x), b = Math.round(y); if (!(a > 1 && b > 1 && a < NX - 2 && b < NY - 2)) continue; for (let j = b - 2; j <= b + 2; j++) for (let i = a - 2; i <= a + 2; i++) { const u = (i - x) * C, w = (j - y) * C, r = Math.sqrt(u * u + w * w), v = r < ROUND ? t : t - Math.sqrt(SIDE * SIDE * u * u + DOWN * DOWN * w * w) * (1 - ROUND / r), c = j * NX + i; if (v > z[c]) z[c] = v; } }
    const e = C * SIDE, a = C * DOWN, b = C * Math.sqrt(SIDE * SIDE + DOWN * DOWN); for (let j = 1; j < NY; j++) for (let i = 1; i < NX - 1; i++) { const o = j * NX + i; z[o] = Math.max(z[o], z[o - 1] - e, z[o - NX] - a, z[o - NX - 1] - b, z[o - NX + 1] - b); }
    for (let j = NY - 2; j >= 0; j--) for (let i = NX - 2; i > 0; i--) { const o = j * NX + i, v = Math.max(z[o], z[o + 1] - e, z[o + NX] - a, z[o + NX + 1] - b, z[o + NX - 1] - b); z[o] = v; }
    if (over) for (let o = 0; o < z.length; o++) if (over[o] > z[o]) z[o] = over[o];
  }
  /** The upper teeth never move: their half of the field is made once for each person, and the grid stays in place with them. */
  _place(R) { const n = this.teeth.length; this.y0 = R[this.mid * 3 + 1] - .06; this._draw(this.top, R, 3, 0, this.nUp); this._draw(this.z, R, 3, this.nUp, n, this.top); }
  _wall(x, y) { const u = (x - X0) / C - .5, v = (y - this.y0) / C - .5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i > NX - 2 || j > NY - 2) return FAR; const z = this.z, o = j * NX + i, f = u - i, g = v - j; return (z[o] * (1 - f) + z[o + 1] * f) * (1 - g) + (z[o + NX] * (1 - f) + z[o + NX + 1] * f) * g; }
  /** The lining of the mouth stays under the skin in front of it: pushed back to where it lies in this face at rest, or to BEHIND if strong sliders have drawn it out even there. The outer skin is spread over the cells; round each point of the lining a sloping plane is laid
   *  through it, and drawn towards its lowest places so that a crease between the lips counts. All of it is smooth in the positions, or the lining would flicker as points pass from cell to cell. fit: only note how things are at rest. */
  _under(cur, k, fit, amount) {
    const { q, f, n, y0, lim, out, lin, at } = this; f.fill(0); n.fill(0);
    for (let m = 0; m < out.length; m++) { const o = q[out[m]] * k, x = (cur[o] - X0) / C - .5, y = (cur[o + 1] - y0) / C - .5, a = Math.floor(x), b = Math.floor(y), z = cur[o + 2]; if (a < 0 || b < 0 || a > NX - 2 || b > NY - 2) continue; const u = x - a, v = y - b, c = b * NX + a; let w = (1 - u) * (1 - v); f[c] += w * z; n[c] += w; w = u * (1 - v); f[c + 1] += w * z; n[c + 1] += w; w = (1 - u) * v; f[c + NX] += w * z; n[c + NX] += w; w = u * v; f[c + NX + 1] += w * z; n[c + NX + 1] += w; }
    for (let m = 0; m < lin.length; m++) {
      const i = lin[m], o = q[i] * k, x = (cur[o] - X0) / C - .5, y = (cur[o + 1] - y0) / C - .5, a = Math.round(x), b = Math.round(y); if (a < 2 || b < 3 || a > NX - 3 || b > NY - 4) { if (fit) lim[i] = 9; continue; } let w = 0, up = 0, dn = 0, sz = 0, sx = 0, sy = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0, low = 0, cells = 0;
      for (let j = b - 3; j <= b + 3; j++) for (let l = a - 2; l <= a + 2; l++) { const c = j * NX + l, X = l - x, Y = j - y, t = 1 - X * X / 4 - Y * Y / 8; if (t <= 0 || !n[c]) continue; const g = t * t / (1 + 2 * (X * X + Y * Y)), e = g * n[c], z = g * f[c]; at[cells++] = X; at[cells++] = Y; at[cells++] = e; at[cells++] = z; w += e; sz += z; sx += e * X; sy += e * Y; xx += e * X * X; xy += e * X * Y; yy += e * Y * Y; xz += z * X; yz += z * Y; if (Y > 0) up += e; else dn += e; }
      const cover = smooth(.002, .08, Math.min(up, dn)); if (!cover) { if (fit) lim[i] = -BEHIND; continue; } /* nothing in front: it is seen through the open mouth */
      sz /= w; sx /= w; sy /= w; xx = xx / w - sx * sx + .1; yy = yy / w - sy * sy + .1; xy = xy / w - sx * sy; xz = xz / w - sx * sz; yz = yz / w - sy * sz; const det = xx * yy - xy * xy, A = (xz * yy - yz * xy) / det, B = (yz * xx - xz * xy) / det, z0 = sz - A * sx - B * sy;
      for (let c = 0; c < cells; c += 4) { const under = (z0 + A * at[c] + B * at[c + 1]) * at[c + 2] - at[c + 3]; if (under > 0) low += under; }
      const d = cur[o + 2] - z0 + 2 * low / w; if (fit) lim[i] = Math.min(-BEHIND, Math.max(-DEEP, d)); else if (d > lim[i]) cur[o + 2] -= amount * cover * Math.min(.006, d - lim[i]);
    }
  }
  /** At rest nobody's lips are moved: what is closer to the teeth than the wished distance in this face may stay so. */
  _fit() { const { q, out, gap, inner, thick, h } = this, R = h.rest; this.ver = h.shapeVersion; this._place(R); for (let m = 0; m < out.length; m++) { const i = out[m], o = q[i] * 3; gap[i] = Math.min(GAP, R[o + 2] - this._wall(R[o], R[o + 1])); } for (let k = 0, m = 0; m < inner.length; k++, m += 10) { const e = inner[m + 1]; let z = 0; for (let c = m + 2; c < m + 2 + e; c++) z += R[q[inner[c]] * 3 + 2]; z = z / e - R[q[inner[m]] * 3 + 2]; thick[k] = z > 0 ? THICK * z : z; } this.lim.fill(-1); this._under(R, 3, true, 0); }
  apply(cur, w) {
    this.moved = 0; const on = smooth(.02, .06, most(this.act, w)); if (!on) return; if (this.ver !== this.h.shapeVersion) this._fit();
    let { q, p, t, nb, gap, full, out, inner, go, less, thick } = this, deep = 0; this._draw(this.z, cur, 4, this.nUp, this.teeth.length, this.top);
    for (let m = 0; m < out.length; m++) { const i = out[m], o = q[i] * 4, d = this._wall(cur[o], cur[o + 1]) + gap[i] - cur[o + 2]; p[i] = d > 0 ? on * d * smooth(.014, .008, d) : 0; if (p[i] > deep) deep = p[i]; }   // what lies more than 14 mm behind the front has gone past the teeth, not into them
    this.moved = deep; const flat = on * smooth(.15, .5, most(this.wide, w)) * (1 - smooth(.1, .4, most(this.roll, w))); if (deep > 5e-5) {
      for (let k = 0; k < 3; k++) for (let m = 0; m < out.length; m++) { const i = out[k & 1 ? out.length - 1 - m : m]; let v = p[i]; for (let c = i * 8, e = c + 8; c < e; c++) { const u = p[nb[c]] * less[c]; if (u > v) v = u; } p[i] = v; }   // the push fades slowly over the skin around: a lip comes forward as a whole
      for (let k = 0; k < 2; k++) { for (let m = 0; m < out.length; m++) { const i = out[m]; let s = 0; for (let c = i * 8, e = c + 8; c < e; c++) s += p[nb[c]]; t[i] = s / 8 > p[i] ? s / 8 : p[i]; } [p, t] = [t, p]; }
      for (let m = 0; m < out.length; m++) { const i = out[m]; p[i] *= full[i]; cur[q[i] * 4 + 2] += p[i]; }
    } else p.fill(0);
    // the inner side of the lips follows. In a wide smile the sum of the shapes leaves lips without thickness, inner side in front of the outer one: most of what they have at rest stays (not where a mouth is rounded or lips are rolled in)
    if (deep > 5e-5 || flat) for (let k = 0, m = 0; m < inner.length; k++, m += 10) { const i = inner[m], e = inner[m + 1], o = q[i] * 4 + 2; let s = 0, z = 0; for (let c = m + 2; c < m + 2 + e; c++) { s += p[inner[c]]; z += cur[q[inner[c]] * 4 + 2]; } p[i] = s / e; const v = cur[o] + p[i] * go[k], over = v - z / e + thick[k]; cur[o] = over > 0 ? v - over * flat : v; }
    this._under(cur, 4, false, on);
  }
}
