// Earrings: one pair in the lobes, placed anew when the head changes. Hoops and drops hang by gravity, swing after the head like damped pendulums and lie against neck, jaw or collar instead of cutting into them. Costs nothing while nobody wears any.
import { createJewel } from './materials/jewel.js';
import { STYLES, METALS, SIZE, buildEarring, drawing, lobeParts, measureLobes, pivotOf } from './jewels.js';
const { hypot, min, max, abs, sqrt, exp, sin, cos, PI } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const point = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]], turn = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
const G = 9.81, STEP = 1 / 240, SOFT = .3 /* damping */, NEAR = .009 /* how far a point of the skin counts (m) */, CLEAR = .0009 /* gap to the skin */;

const DEFAULTS = { earrings: { style: 'none', metal: 'gold', size: 1 } };
export async function create(engine) { engine.addDefaults(structuredClone(DEFAULTS)); return engine.addModule(new Earrings(engine)); }
export class Earrings {
  constructor(engine) {
    this.engine = engine; this.shown = 0; this.key = ''; this.M = new Float32Array(96); this.MP = new Float32Array(96); this.side = [0, 1].map(() => ({ yaw: 0, near: null })); const G = 'Earrings', T = 'Clothes';
    this.controls = [{ tab: T, group: G, key: 'earrings.style', label: G, type: 'choice', options: [{ value: 'none', label: 'None' }, ...Object.entries(STYLES).map(([value, s]) => ({ value, label: s.label, draw: drawing(value) }))] }, { tab: T, group: G, key: 'earrings.metal', label: 'Metal', type: 'choice', options: Object.entries(METALS).map(([value, m]) => ({ value, label: m.label, swatch: m.swatch })) }, { tab: T, group: G, key: 'earrings.size', label: 'Size', type: 'range', min: SIZE[0], max: SIZE[1], step: .01 }];
  }
  get worn() { const s = this.engine.params.earrings?.style; return Object.hasOwn(STYLES, s) ? s : null; }
  get size() { return clamp(+this.engine.params.earrings.size || 1, ...SIZE); }
  /** Starts compiling the shaders; the settings panel calls this when its earrings come into view. Until they are done nothing is drawn. */
  warm() { this.mats ||= createJewel(this.engine, this); }
  /** Everything hangs still, for whoever waits for a finished picture. Whoever jumps in time sets `jolt`: then it hangs still in the next frame. */
  ready() { if (this.worn && !this.engine.photo) { this.warm(); this.sure = true; this._place(); this._settle(); this.fresh = false; this.due = 0; } return Promise.resolve(); }
  update(engine, dt) { // the head moves after this: what hangs from it is worked out when the first pass asks for the matrices
    if (!this.worn) { this.shown = 0; this.key = ''; return; } this.warm(); this.shown = engine.params.layers.cloth < 8 && (this.sure ||= this.mats.compiled()) ? 1 : 0; this.due = (this.due || 0) + (dt > 0 ? dt : 0); this.fresh = true;
  }
  uniforms() {
    const E = this.engine, H = E.human; if (this.fresh && !E.photo) { this._place(); if (this.jolt) this._settle(); else this._swing(min(this.due, .1)); this.fresh = this.jolt = false; this.due = 0; } if (E.photo) this.MP.set(this.M);
    const h = H.head, m = METALS[E.params.earrings.metal] || METALS.gold; return { uM: this.M, uMP: this.MP, uMetal: [...m.f0, m.rough], uSide: [h[0], h[1], h[2]], uSkin: E.skin?.look?.mean || [.36, .22, .16], uShow: this.shown };
  }
  /** Mesh for the style and size, lobes for the head. */
  _place() {
    const E = this.engine, H = E.human, style = this.worn, size = this.size, S = STYLES[style]; if (H.dirtyShape) H.shape(); const key = [style, size, H.shapeVersion, H.extras.reduce((q, g) => q + (g.on !== false ? g.off : 0), 0) /* what is worn round the neck */].join(); if (key === this.key) return; const make = [style, size].join(); if (make !== this.make) { this.make = make; this.mesh = this._upload(this.mesh, buildEarring(style, size)); }
    const parts = this.parts ||= lobeParts(H.template, Uint32Array.from(H.a.idx_skinHead, r => H.a.rGeo[r]), H.a.region, H.a.mirror); if (this.shape !== H.shapeVersion) { this.shape = H.shapeVersion; this.lobes = measureLobes(H.rest, parts); }
    this.reach = S.ring ? 2 * S.ring * size / 1e3 : (S.len || 0) * size / 1e3; this.long = S.ring ? 1.75 * S.ring * size / 1e3 : this.reach * .8; /* a ring swings like a string of this length */ this.wire = S.ring ? S.wire[1] * size / 1e3 : .0032 * size;
    this.lobes.forEach((o, s) => { const { at, n, thick } = o, y = norm([-n[0] * n[1], 1 - n[1] * n[1], -n[2] * n[1]]), x = cross(y, n), m = [...x, 0, ...y, 0, ...n, 0, ...at, 1], W = this.side[s]; W.fix = m; W.back = m.slice(); for (let k = 0; k < 3; k++) W.back[12 + k] -= n[k] * thick; W.pivot = S.hangs ? pivotOf(style, size, o) : at; W.out = norm([n[0], 0, n[2]]); W.near = S.hangs ? this._near(W.pivot, s) : null; W.at = null; });
    this.key = key;
  }
  /** Skin and clothes that something hanging there could touch: places and normals at rest with the joints that move them. */
  _near(p, s) {
    const H = this.engine.human, { rest, a, nBody } = H, r = min(this.reach, .075) * (STYLES[this.worn].ring ? .62 : 1) + .022, y0 = p[1] - this.reach - .03, y1 = p[1] + .006, L = [], take = (from, n, ring, off, idx, wgt, skip) => {
      const V = []; for (let i = from; i < from + n; i++) { const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2]; if (y < y0 || y > y1 || (s ? -x : x) < .012 || hypot(x - p[0], z - p[2]) > r || skip?.(i)) continue; const q = i - off, R = k => { const v = (ring[q * 8 + (k & 7)] + off) * 3; return [rest[v] - x, rest[v + 1] - y, rest[v + 2] - z]; }; let N = [0, 0, 0]; for (let k = 0; k < 8; k++) { const c = cross(R(k), R(k + 1)); for (let e = 0; e < 3; e++) N[e] += c[e]; } N = norm(N); if (off && N[0] * x + N[2] * (z - p[2] + .025) < 0) continue; /* the inside of a collar: what hangs lies outside it */ V.push({ p: [x, y, z], n: N, j: [0, 1, 2, 3].map(k => [idx[q * 4 + k], wgt[q * 4 + k]]).filter(j => j[1]) }); }
      if (!V.length) return; const st = max(1, V.length / 260), U = []; for (let i = 0; i < V.length; i += st) U.push(V[i | 0]); for (const v of U) { const t = v.j.reduce((q, j) => q + j[1], 0); for (const j of v.j) j[1] /= t; } L.push({ V: U, P: new Float32Array(U.length * 6) });
    };
    take(0, nBody, a.ring, 0, a.skinIdx, a.skinWgt, i => i < H.nHead && (a.region[i * 8 + 1] > 40 || !a.region[i * 8 + 7])); for (const g of H.extras) if (g.on !== false) take(g.off, g.n, g.ring, g.off, g.skinIdx, g.skinWgt); return L;
  }
  _posed(W) { const J = this.engine.human.J; for (const { V, P } of W.near) for (let i = 0; i < V.length; i++) { const v = V[i]; let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0; for (const [j, w] of v.j) { const m = J[j], [x, y, z] = v.p, [u, t, q] = v.n; a += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); b += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); c += w * (m[2] * x + m[6] * y + m[10] * z + m[14]); d += w * (m[0] * u + m[4] * t + m[8] * q); e += w * (m[1] * u + m[5] * t + m[9] * q); f += w * (m[2] * u + m[6] * t + m[10] * q); } P.set([a, b, c, d, e, f], i * 6); } }
  /** The skin nearest to a place as a plane: [normal, how far the place is outside it]; null when nothing is near. */
  _plane(P, [x, y, z]) { let s = 0, a = 0, b = 0, c = 0, d = 0; for (let i = 0; i < P.length; i += 6) { const u = x - P[i], v = y - P[i + 1], w = z - P[i + 2], q = u * u + v * v + w * w; if (q > 9e-4) continue; const g = exp(-q / (NEAR * NEAR)); s += g; a += g * P[i + 3]; b += g * P[i + 4]; c += g * P[i + 5]; d += g * (u * P[i + 3] + v * P[i + 4] + w * P[i + 5]); } return s < 1e-3 ? null : [norm([a, b, c]), d / s]; }
  /** The places of a hanging piece that can touch something, seen from its pivot: d = down along it, h = outwards. */
  _samples(d, h) { const S = STYLES[this.worn], L = [], k = this.size / 1e3; if (S.ring) { const R = S.ring * k; for (let i = 1; i < 12; i++) { const a = i / 12 * 2 * PI, u = R * (1 - cos(a)), v = R * sin(a); L.push([0, 1, 2].map(e => d[e] * u + h[e] * v)); } } else for (const t of [.45, .72, .93]) L.push(d.map(x => x * t * this.reach)); return L; }
  /** Time passes: pendulum, then whatever lies in the way. */
  _swing(dt) {
    const H = this.engine.human, S = STYLES[this.worn]; if (!S) return; this.MP.set(this.M); const w0 = sqrt(G / max(this.long, .008)), put = (o, M, k) => { this.M.set(M, k * 16); };
    this.side.forEach((W, s) => {
      const F = mulM(H.head, W.fix); put(null, F, s * 3); put(null, mulM(H.head, W.back), s * 3 + 2); if (!S.hangs) { put(null, F, s * 3 + 1); return; }
      const p = point(H.head, W.pivot), out = turn(H.head, W.out); let jump = !W.at || hypot(p[0] - W.at[0], p[1] - W.at[1], p[2] - W.at[2]) > .05; if (jump) { W.at = p; W.d = [0, -1, 0]; W.v = [0, 0, 0]; W.yaw = 0; }
      this._posed(W); const p0 = W.at, L = this.long, n = jump ? 1 : max(1, Math.ceil(dt / STEP)), h = dt / n, go = !jump && dt > 1e-4; let d = W.d, v = W.v; const vp = go ? p.map((x, k) => (x - p0[k]) / dt) : [0, 0, 0];
      if (go) for (let i = 1; i <= n; i++) { const q0 = p0.map((x, k) => x + (p[k] - x) * (i - 1) / n), q = p0.map((x, k) => x + (p[k] - x) * i / n), c = q0.map((x, k) => x + d[k] * L), f = exp(-2 * SOFT * w0 * h), u = v.map((x, k) => vp[k] + (x - vp[k]) * f - (k === 1 ? G * h : 0)), e = c.map((x, k) => x + u[k] * h), nd = norm(e.map((x, k) => x - q[k])); v = q.map((x, k) => (x + nd[k] * L - c[k]) / h); d = nd; }
      const relax = go ? exp(-dt / .3) : 1; let yaw = W.yaw * relax; const free = d; [d, yaw] = this._clear(W, p, d, yaw, out, jump ? 60 : 5); const u = d.map((x, k) => x - free[k]), l = hypot(...u); if (go && l > 1e-7) { const to = min(-dot(v.map((x, k) => x - vp[k]), u) / l, l * L / dt); if (to > 0) v = v.map((x, k) => x + u[k] / l * to); } /* what it touches stops it but does not throw it back */
      if (go && l + abs(yaw - W.yaw * relax) > 1e-7) { const e = hypot(d[0] - W.d[0], d[1] - W.d[1], d[2] - W.d[2]) + abs(yaw - W.yaw), k = 1 - (1 - min(1, e / .15, hypot(...vp) / .06)) * exp(-dt / .04); d = norm(d.map((x, i) => W.d[i] + (x - W.d[i]) * k)); yaw = W.yaw + (yaw - W.yaw) * k; } /* friction: against the skin it moves slowly unless the head does */
      const sp = hypot(...v); if (sp > 3) v = v.map(x => x * 3 / sp); W.d = d; W.v = v; W.yaw = yaw; W.at = p; put(null, frame(p, d, heading(d, out, yaw)), s * 3 + 1);
    }); if (!this.had || this.had !== this.key) { this.MP.set(this.M); this.had = this.key; }
  }
  /** Moves a hanging piece out of skin and cloth, turning round its own axis more readily than leaning away. All places that touch count at once (least squares, damped): pushing only at the deepest one lets a small hoop between jaw and lobe flip to and fro for ever. */
  _clear(W, p, d, yaw, out, rounds) {
    const need = CLEAR + this.wire, ease = STYLES[this.worn].ring ? .2 : 1; let far = false; for (let r = 0; r < rounds; r++) {
      const A = [0, 0, 0, 0, 0, 0], b = [0, 0, 0]; let deep = 0, sum = 0; for (const q of this._samples(d, heading(d, out, yaw))) for (const { P } of W.near) { const c = this._plane(P, [p[0] + q[0], p[1] + q[1], p[2] + q[2]]), w = clamp((hypot(...q) - .005) / .0045) /* close to the hole it goes through the lobe */, e = c ? min(need - c[1] - .003 * (1 - w), .004) : 0; if (e <= 0 || !w) continue; const j = cross(q, c[0]); deep = max(deep, e * w); sum += w * dot(j, j); for (let k = 0; k < 3; k++) { b[k] += w * j[k] * e; A[k] += w * j[k] * j[k]; A[3 + k] += w * j[k] * j[(k + 1) % 3]; } }
      if (deep < (rounds < 20 ? 1e-6 : 2e-5)) { if (rounds < 20 || !far) break; /* settling: it sinks back until it touches */ d = norm([d[0] * .97, d[1] - .03, d[2] * .97]); yaw *= .97; far = false; continue; } far = true;
      const m = .15 * sum + 1e-9, s = m * (ease - 1), o = solve([A[0] + m + s * d[0] * d[0], A[1] + m + s * d[1] * d[1], A[2] + m + s * d[2] * d[2], A[3] + s * d[0] * d[1], A[4] + s * d[1] * d[2], A[5] + s * d[2] * d[0]], b), y = dot(o, d), t = cross(o.map((x, k) => clamp(x - d[k] * y, -.2, .2)), d); yaw = clamp(yaw + clamp(y, -.3, .3), -1.5, 1.5); d = norm(d.map((x, k) => x + t[k])); if (d[1] > -.35) d = norm([d[0], -.35, d[2]]);
    } return [d, yaw];
  }
  /** Lets everything come to rest where the head is now. */
  _settle() { for (const W of this.side) W.at = null; this._swing(0); for (let i = 0; i < 40 && STYLES[this.worn].hangs; i++) this._swing(1 / 60); this.MP.set(this.M); }
  _upload(o, m) {
    const gl = this.engine.gl; if (!o) { o = { vao: gl.createVertexArray(), vb: gl.createBuffer(), eb: gl.createBuffer() }; gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.vb); for (const [l, n, a] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, a); } gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.eb); }
    gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.vb); gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.DYNAMIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.DYNAMIC_DRAW); gl.bindVertexArray(null); o.count = m.index.length; return o;
  }
}
const mulM = (A, B) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = A[r] * B[c * 4] + A[4 + r] * B[c * 4 + 1] + A[8 + r] * B[c * 4 + 2] + A[12 + r] * B[c * 4 + 3]; return o; };
/** Which way a hoop faces: outwards from the head, at right angles to the way it hangs, turned by yaw. */
function heading(d, out, yaw) { const k = dot(out, d), h = norm(out.map((x, i) => x - d[i] * k)), g = cross(d, h), c = cos(yaw), s = sin(yaw); return h.map((x, i) => x * c + g[i] * s); }
/** A x = b for a symmetric 3 x 3 matrix [xx, yy, zz, xy, yz, zx]. */
function solve([a, b, c, d, e, f], v) { const A = b * c - e * e, B = e * f - c * d, C = d * e - b * f, D = a * c - f * f, E = d * f - a * e, F = a * b - d * d, q = 1 / (a * A + d * B + f * C); return [(A * v[0] + B * v[1] + C * v[2]) * q, (B * v[0] + D * v[1] + E * v[2]) * q, (C * v[0] + E * v[1] + F * v[2]) * q]; }
const frame = (p, d, h) => { const y = d.map(x => -x), x = cross(y, h); return [...x, 0, ...y, 0, ...h, 0, ...p, 1]; };
