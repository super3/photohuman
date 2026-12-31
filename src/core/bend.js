// Flesh and cloth at bent legs. Joints alone turn a bent knee into a thin bend without a kneecap. What is missing was worked out beforehand for a few angles (assets/bend.*, tools/bake_bend.py; for a garment
// assets/garments/<id>_bend.bin) and is blended here by the angles of hip and knee: offsets in the rest pose, added before the joints move a vertex. human.js fetches this file and its data when a leg first bends.
// Raised arms and bent elbows in the same way (assets/arms.*, tools/bake_arms.py), but only for movements: whoever starts one asks for them with human.bends(true), and they count as much as human.socket says.
import { W, SKIN, fetchBytes } from './human.js';
import { texture, freeTex, Program, FULL_VS, download } from './gl.js';
export const MOST = 28;                      // layers that can add to one vertex at a time
const DEG = 180 / Math.PI, FADE = .3, LEAST = .002, SIDES = ['left', 'right'], NEXT = 2e-3, WIDE = 15, SPARE = 4;   // seconds until corrections that have just arrived count in full; weight below which a layer is left out; metres below which a garment does not take part; degrees that a thigh goes outwards in the poses for which tops are lifted; milliseconds of a frame that this may take, one step at least

/** How much each angle of the list counts at x: 1 at the angle itself, 0 at its neighbours, straight in between; beyond the ends the last one stays. */
export function hats(list, x) { const o = new Float32Array(list.length); if (x <= list[0]) o[0] = 1; else { let i = 1; while (i < list.length && x > list[i]) i++; if (i === list.length) o[i - 1] = 1; else { const t = (x - list[i - 1]) / (list[i] - list[i - 1]); o[i - 1] = 1 - t; o[i] = t; } } return o; }

/** Where an arm points -> the plane it is raised in, in degrees: 0 to the side, 90 to the front, -60 to the back. Beyond the poses that were worked out it stays at the last one, and towards the far side, where front and back meet, it goes back to the middle, so that nothing jumps there. */
export function plane(x, z) { const a = Math.atan2(z, x) * DEG; return a > 130 ? 90 - (a - 130) * 1.5 : a < -110 ? -60 + (-110 - a) * 75 / 70 : Math.max(-60, Math.min(90, a)); }

export class Bend {
  constructor(human) {
    this.h = human; const { gl } = human, I = human.jointIndex, X = human.a.axes; this.frames = 0; this.pBend = new Program(gl, 'skinning of bent legs', FULL_VS, SKIN, { BEND: MOST }); this.pBoth = null;
    // the bend and side axis of hip and knee with the directions in which they send the thigh and the shin (`length` points up along them)
    this.joints = SIDES.map(s => ['leg', 'knee'].map(n => { const j = I[`${s}_${n}`], a = k => X.subarray(j * 9 + k * 3, j * 9 + k * 3 + 3), x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], L = a(2); return { at: j * 3, length: L, bend: x(a(0), L), side: x(a(1), L) }; }));
    this.elbows = SIDES.map(s => { const j = I[s + '_elbow']; return { at: j * 3, axis: X.subarray(j * 9, j * 9 + 3) }; }); this.m2 = null; this.more = [];   // description and layers of the arms, once they are there
  }
  /** The body's corrections. Description and numbers must come from the same version; if the browser still holds one of the two from before an update, both are fetched again. */
  async load() {
    const [m, b] = await this._files('bend'); this.dense = this._layers(m, b, this.h.nBody, this.h.a.mirror); this.meta = m; this.body = this._item(m, this.dense, 0, this.h.nBody, true); return this;
  }
  async _files(name) {
    const files = ['.json', '.bin'].map(f => this.h.url + name + f); let [m, b] = await Promise.all([download(files[0], r => r.json()), fetchBytes(files[1])]);
    if (m.bytes !== b.byteLength) { const r = await Promise.all(files.map(f => fetch(f, { cache: 'reload' }))); m = await r[0].json(); b = await r[1].arrayBuffer(); if (m.bytes !== b.byteLength) throw new Error(`${name}.json and ${name}.bin do not belong together`); } return [m, b];
  }
  /** Shoulders and elbows as well. The layers of all go into one texture: arms and legs share rows of it. */
  arms() {
    return this.arming ||= this._files('arms').then(([m, b]) => { this.more = this._layers(m, b, this.h.nBody, this.h.a.mirror).map(L => ({ ...L, arm: true })); this.m2 = m; const old = this.body; this.body = this._item(this.meta, [...this.dense, ...this.more], 0, this.h.nBody, true); this.body.amount = old.amount; old.free();
      for (const g of this.h.extras) if (g.bend) { const t = g.bend; g.bend = t.made ? this._own(g, t.m, t.legs, t) : null; t.free(); } }).catch(e => { console.warn('raised arms: ' + e.message); setTimeout(() => { this.arming = null; }, 6000); });
  }
  /** Description and numbers -> one list of offsets per layer, for all n vertices. `mirror`: the layer serves the other leg as well. */
  _layers(m, buf, n, mirror) {
    const o = [], Q = m.bits === 16 ? Int16Array : Int8Array; for (const L of m.layers) {
      const at = new Uint16Array(buf, L.at, L.n), q = new Q(buf, L.d, L.n * 3), d = new Q(n * 3); for (let i = 0; i < L.n; i++) for (let k = 0; k < 3; k++) d[at[i] * 3 + k] = q[i * 3 + k]; o.push({ ...L, d });
      if (L.mirror) { const e = new Q(n * 3); for (let i = 0; i < L.n; i++) { const v = mirror[at[i]] * 3; e[v] = -q[i * 3]; e[v + 1] = q[i * 3 + 1]; e[v + 2] = q[i * 3 + 2]; } o.push({ ...L, leg: L.leg === 'left' ? 'right' : 'left', d: e }); }
    } return o;
  }
  /** Puts layers on the graphics chip: one array texture, as many rows as the item has in the textures of human.js (of the body only those that take part). */
  _item(m, layers, off, n, few) {
    let a = n, b = -1; if (few) for (const { d } of layers) for (let i = 0; i < n; i++) if (d[i * 3] || d[i * 3 + 1] || d[i * 3 + 2]) { a = Math.min(a, i); b = Math.max(b, i); } if (!few) { a = 0; b = n - 1; } if (b < 0 || !layers.length) return { layers: [], free() {} };
    const { gl } = this.h, y0 = a >> 9, rows = (b >> 9) - y0 + 1, fine = layers.some(L => L.arm) /* metres then, as half floats; bytes otherwise */, D = new (fine ? Float32Array : Int8Array)(W * rows * 4 * layers.length); layers.forEach(({ d, scale }, l) => { const f = fine ? scale : 1; for (let i = a, o = (l * rows * W + a - y0 * W) * 4; i <= b; i++, o += 4) { D[o] = f * d[i * 3]; D[o + 1] = f * d[i * 3 + 1]; D[o + 2] = f * d[i * 3 + 2]; } });
    const tex = texture(gl, W, rows, fine ? 'RGBA16D' : 'RGBA8S', D, { target: gl.TEXTURE_2D_ARRAY, depth: layers.length }), item = { m, layers: layers.map(({ scale, d, arm, leg, hip, knee, out, ring, plane, elbow, bow, still }) => ({ arm, leg, hip, knee, out, ring, plane, elbow, bow, still, d, unit: scale /* metres for 1 in d */, scale: fine ? 1 : scale * 127 /* and in the texture */ })), tex, y0, rows, off, amount: 0, uBend: new Float32Array(MOST * 2), n: 0, free: () => freeTex(gl, tex) }; item.w = new Float32Array(layers.length); return item;
  }
  /** What a garment without a file of its own takes over: the skin's corrections at the knee, through the skin it is bound to, evened out like its weights. Trousers do; shoes and tops lie where the skin hardly changes. What the skin needs at the hip (a seam between the thighs) cloth does not: its weights are smooth there. What lies on the skin itself (src/cloth/snug.js) takes over all of it, as it is. */
  _bound(g, L = this._takes(g, [...this.dense.filter(L => L.hip == null || g.snug), ...this.more])) {
    const raw = L; if (g.slip && this.m2) g.slip(this.h, g, L = L.map(l => ({ ...l })), this.m2); /* the edge of an armhole slides under a raised arm, on every build in its own way */ const it = this._item(this.meta, L, g.off, g.n); it.plain = L.filter(L => !L.arm); it.raw = raw; it.shape = this.h.shapeVersion; return it;
  }
  /** For a garment with a file for the legs: its own layers there, the skin's at the arms. */
  _own(g, m, legs, was) { const it = this._item(m, [...legs, ...this._takes(g, this.more)], g.off, g.n); it.legs = legs; it.made = was?.made || legs; it.from = was?.from; it.amount = was?.amount || 0; return it; }
  _takes(g, layers) {
    const out = [], { n, bindIdx: B, bindWgt: V, ring: R } = g; for (const L of layers) {
      const e = new Float32Array(n * 3), D = L.d; let far = 0, E = []; const max = () => { far = 0; for (const x of e) far = Math.max(far, Math.abs(x)); }; for (let i = 0; i < n * 4; i++) { const w = V[i] * L.scale, b = B[i] * 3; if (w && (D[b] || D[b + 1] || D[b + 2])) { const o = (i >> 2) * 3; e[o] += w * D[b]; e[o + 1] += w * D[b + 1]; e[o + 2] += w * D[b + 2]; } } if (g.snug && L.ring) { const f = L.leg === 'left' ? 1 : -1; for (let i = 0; i < n * 3; i += 3) { const q = ((g.base[i] * f - .16) ** 2 + (g.base[i + 1] - 1.26) ** 2 + (g.base[i + 2] + .01) ** 2) / .0009; if (q < 1) e[i] += f * .0012 * (1 - q) ** 2; } } /* a millimetre more room under a raised arm, where the edge is folded */ max(); if (far < (g.snug ? 2e-4 : NEXT)) continue;
      for (let i = 0; i < n; i++) for (let c = 0; c < 8; c++) { const o = R[i * 8 + c] * 3; if (e[o] || e[o + 1] || e[o + 2]) { E.push(i); break; } }
      const t = new Float32Array(E.length * 3); for (let r = g.snug ? 3 : 0; r < 3; r++) { E.forEach((i, q) => { let x = 0, y = 0, z = 0; for (let c = i * 8; c < i * 8 + 8; c++) { const o = R[c] * 3; x += e[o]; y += e[o + 1]; z += e[o + 2]; } t[q * 3] = e[i * 3] / 2 + x / 16; t[q * 3 + 1] = e[i * 3 + 1] / 2 + y / 16; t[q * 3 + 2] = e[i * 3 + 2] / 2 + z / 16; }); E.forEach((i, q) => { for (let k = 0; k < 3; k++) e[i * 3 + k] = t[q * 3 + k]; }); }
      const top = L.arm ? 32767 : 127; max(); out.push({ ...L, scale: far / top, d: (L.arm ? Int16Array : Int8Array).from(e, x => Math.round(x / far * top)) });
    } return out;
  }
  /** The corrections of a garment: from its own file, which is asked for now (`bends` comes from clothes.js), or from the skin. Until they are there it follows the joints alone. */
  of(g, now) {
    if (g.bend?.raw && g.slip && this.m2 && g.bend.shape !== this.h.shapeVersion && (now || this.seen === this.h.shapeVersion /* a slider at rest */)) { const { raw, amount, free } = g.bend; free(); g.bend = this._bound(g, raw); g.bend.amount = amount; }
    if (g.bend) { g.bend.off = g.off; return g.bend; } if (!g.bends) return g.bend = this._bound(g);
    if (!g.bending) { if (g.meta?.kind === 'top') this.both; /* its shader is built while the file is on its way */ g.bending = g.bends().then(({ meta, buf }) => { const L = this._layers(meta, buf, g.n); g.bend = this._own(g, meta, L); }).catch(e => { console.warn(`bends: ${g.id}: ${e.message}`); g.bend = this._bound(g); /* better the skin's than none */ }); } return null;
  }
  /** A top is laid over trousers on one body (tools/bake_folds.py); on another it hangs higher or lower, and thighs would come through. Here it is lifted off the trousers of this build, for each pose it has a layer for: every point keeps the distance it has at rest, up to 5 mm, and what lies around goes along like a soft sheet. One pose at each next(), some milliseconds, so that no frame waits. */
  *_lift(g, low) {
    const { h } = this, a = g.bend, b = low.bend, under = b.made || b.plain /* shorts have no file of their own */, n = g.n, C = .025, FAR = 1.08, R = g.ring, near = [], some = []; for (let i = 0; i < n; i++) { let arm = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (h.isArm[g.skinIdx[k]]) arm += g.skinWgt[k]; if (arm < 50 && g.base[i * 3 + 1] < FAR) near.push(i); } for (let i = 0; i < low.n; i++) if (low.base[i * 3 + 1] > .6) some.push(i);
    const T = []; for (let t = 0; t < low.idx.length; t += 3) { const v = [0, 1, 2].map(k => low.rGeo[low.idx[t + k]] * 3); if (v.every(o => low.base[o + 1] > .6)) T.push(...v); }
    /* the skeleton in another pose, for a moment */
    const pose = angles => { const { pose: q, root } = h, was = q.slice(), at = [...root], seen = h.prevHead.slice(); q.fill(0); root.fill(0); SIDES.forEach((s, k) => { const { hip, out, knee } = angles[k]; h.move(s + '_leg', hip / DEG, out / DEG, 0); h.move(s + '_knee', knee / DEG); }); h._rig(); const J = h.J.map(m => m.slice()); q.set(was); at.forEach((x, k) => { root[k] = x; }); h._rig(); h.prevHead.set(seen); return J; };
    /* places of the listed points with these layers and bones, and their matrices */
    const put = (g, list, layers, on, J) => {
      const o = new Float32Array(g.n * 3), M = new Float32Array(g.n * 9), S = h.rest, q = g.off * 3, m = new Float64Array(12); for (const i of list) { const v = i * 3; o[v] = S[q + v]; o[v + 1] = S[q + v + 1]; o[v + 2] = S[q + v + 2]; } for (const [l, f] of on) { const { d, scale } = layers[l], e = f * scale; for (const i of list) { const v = i * 3; o[v] += e * d[v]; o[v + 1] += e * d[v + 1]; o[v + 2] += e * d[v + 2]; } }
      for (const i of list) { const v = i * 3, x = o[v], y = o[v + 1], z = o[v + 2]; m.fill(0); let s = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const f = g.skinWgt[k], B = J[g.skinIdx[k]]; if (!f) continue; s += f; for (let c = 0; c < 4; c++) for (let k = 0; k < 3; k++) m[c < 3 ? k * 3 + c : 9 + k] += f * B[c * 4 + k]; } for (let k = 0; k < 12; k++) m[k] /= s; for (let k = 0; k < 3; k++) o[v + k] = m[k * 3] * x + m[k * 3 + 1] * y + m[k * 3 + 2] * z + m[9 + k]; for (let k = 0; k < 9; k++) M[i * 9 + k] = m[k]; } return [o, M];
    };
    let inner = null; const key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512, L = new Int32Array(4096), Q = new Float64Array(4096);
    /* how far each point x of the top is off the trousers y, and which way that is */
    const off = (x, y) => {
      const N = new Float32Array(low.n * 3), H = new Map(), D = new Float32Array(n).fill(1), O = new Float32Array(n * 3); for (let t = 0; t < T.length; t += 3) { const a = T[t], b = T[t + 1], c = T[t + 2], p = y[b] - y[a], q = y[b + 1] - y[a + 1], r = y[b + 2] - y[a + 2], u = y[c] - y[a], v = y[c + 1] - y[a + 1], w = y[c + 2] - y[a + 2], A = q * w - r * v, B = r * u - p * w, E = p * v - q * u; N[a] += A; N[a + 1] += B; N[a + 2] += E; N[b] += A; N[b + 1] += B; N[b + 2] += E; N[c] += A; N[c + 1] += B; N[c + 2] += E; }
      inner ||= Uint8Array.from({ length: low.n }, (_, i) => { let s = 0; for (let k = 0; k < 3; k++) { let p = y[i * 3 + k]; for (let c = i * 4; c < i * 4 + 4; c++) p -= low.bindWgt[c] * h.rest[low.bindIdx[c] * 3 + k]; s += p * N[i * 3 + k]; } return +(s < 0); });   // the turned-in side of the waistband looks at the skin
      for (const i of some) { if (inner[i]) continue; const o = i * 3, l = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1; for (let k = 0; k < 3; k++) N[o + k] /= l; const c = key(Math.floor(y[o] / C), Math.floor(y[o + 1] / C), Math.floor(y[o + 2] / C)); let L = H.get(c); if (!L) H.set(c, L = []); L.push(o); }
      for (const i of near) {
        const o = i * 3, px = x[o], py = x[o + 1], pz = x[o + 2], u = Math.floor(px / C), v = Math.floor(py / C), w = Math.floor(pz / C); let e = 0, m = 9; for (let a = u - 1; a <= u + 1; a++) for (let b = v - 1; b <= v + 1; b++) for (let c = w - 1; c <= w + 1; c++) { const c1 = H.get(key(a, b, c)); if (c1) for (let k = 0; k < c1.length; k++) { const p = c1[k], d = (y[p] - px) ** 2 + (y[p + 1] - py) ** 2 + (y[p + 2] - pz) ** 2; L[e] = p; Q[e++] = d; if (d < m) m = d; } }
        if (!e) continue; let s = 0, f = 0, nx = 0, ny = 0, nz = 0; for (let k = 0; k < e; k++) { if (Q[k] > m + 5e-4) continue; const p = L[k], q = Math.exp((m - Q[k]) / 1.2e-4), a = N[p], b = N[p + 1], c = N[p + 2]; s += q; f += q * ((px - y[p]) * a + (py - y[p + 1]) * b + (pz - y[p + 2]) * c); nx += q * a; ny += q * b; nz += q * c; } const l = Math.hypot(nx, ny, nz) || 1; D[i] = f / s; O[o] = nx / l; O[o + 1] = ny / l; O[o + 2] = nz / l;
      } return [D, O];
    };
    const straight = pose([0, 0].map(() => ({ hip: 0, out: 0, knee: 0 }))), keep = off(put(g, near, [], [], straight)[0], put(low, some, [], [], straight)[0])[0].map(d => Math.max(.001, Math.min(d, .005))), layers = a.made.map(L => ({ ...L })), from = a.from || a.m /* as the file has it: this can be the second time */, m = { ...from, hip: [...from.hip], out: [0, WIDE] };
    /* past a right angle the thigh comes up in an arc and a straight blend would cut through it: a pose in between, which starts halfway between its neighbours */
    for (let e = m.hip.length - 1; e > 0 && m.hip[e - 1] >= 90; e--) {
      m.hip.splice(e, 0, (m.hip[e - 1] + m.hip[e]) / 2); for (const l of layers) if (l.hip >= e) l.hip++; for (const A of layers.filter(l => l.hip === e - 1)) { const B = layers.find(l => l.hip === e + 1 && l.leg === A.leg); if (!B) continue; const v = Float32Array.from(A.d, (x, i) => (x * A.scale + B.d[i] * B.scale) / 2); let most = 1e-9; for (const x of v) most = Math.max(most, Math.abs(x)); layers.push({ ...A, hip: e, scale: most / 127, d: Int8Array.from(v, x => Math.round(x / most * 127)) }); }
    }
    yield;
    for (const out of [0, 1]) for (const legs of [[1, 0], [0, 1], [1, 1]]) for (const [at, hip] of m.hip.entries()) {   // knees apart: only what has to be lifted besides, as a layer of its own
      let L = layers.find(l => l.hip === at && l.leg === (legs[0] ? legs[1] ? 'both' : 'left' : 'right')); if (!L || hip <= 0) continue; if (!out && hip > 90 && L.leg !== 'both') { const { scale, d } = layers.find(l => l.hip === at - 1 && l.leg === L.leg); Object.assign(L, { scale, d }); /* one leg alone was only made up to 90 degrees: go on from the pose before */ } if (out) layers.push(L = { ...L, out, scale: 0, d: new Int8Array(n * 3) }); const angles = legs.map(l => ({ hip: hip * l, out: WIDE * out * l, knee: hip * l })), J = pose(angles);
      for (let round = 0; round < 8; round++) {   // again if something is still inside: where thighs meet the belly what is moved can meet the next thing
      const on = (m, layers) => Array.from(this.weights({ m, layers, w: new Float32Array(layers.length) }, angles), (f, l) => [l, f]).filter(([, f]) => f > LEAST), [x, M] = put(g, near, layers, on(m, layers), J), [y] = put(low, some, under, on(b.m || this.meta, under), J), [D, O] = off(x, y), u = new Float32Array(n * 3), need = near.filter(i => D[i] < keep[i] - 1e-4); if (!need.some(i => !round || D[i] < 0)) { yield; break; }
        let far = need, box = new Uint8Array(n); for (const i of need) box[i] = 1; for (let r = 0; r < 12 && far.length; r++) { const next = []; for (const i of far) for (let k = i * 8; k < i * 8 + 8; k++) if (!box[R[k]]) { box[R[k]] = 1; next.push(R[k]); } far = next; } const around = near.filter(i => box[i]);
        for (let r = 0; r < 40; r++) { for (const i of around) { let p = 0, q = 0, s = 0; for (let k = i * 8; k < i * 8 + 8; k++) { const j = R[k] * 3; p += u[j]; q += u[j + 1]; s += u[j + 2]; } const v = i * 3; u[v] = p * .122; u[v + 1] = q * .122; u[v + 2] = s * .122; } for (const i of need) { const o = i * 3, f = keep[i] - D[i] - u[o] * O[o] - u[o + 1] * O[o + 1] - u[o + 2] * O[o + 2]; if (f > 0) { u[o] += f * O[o]; u[o + 1] += f * O[o + 1]; u[o + 2] += f * O[o + 2]; } } }
        const e = Float32Array.from(L.d, v => v * L.scale); let most = 0; for (const i of around) { const o = i * 3, k = i * 9, p = u[o], q = u[o + 1], r = u[o + 2], a = M[k], b = M[k + 1], c = M[k + 2], d = M[k + 3], f = M[k + 4], m = M[k + 5], s = M[k + 6], t = M[k + 7], v = M[k + 8], A = f * v - m * t, B = m * s - d * v, E = d * t - f * s, z = a * A + b * B + c * E; if (z < .05) continue; e[o] += (A * p + (c * t - b * v) * q + (b * m - c * f) * r) / z; e[o + 1] += (B * p + (a * v - c * s) * q + (c * d - a * m) * r) / z; e[o + 2] += (E * p + (b * s - a * t) * q + (a * f - b * d) * r) / z; }
        for (const v of e) if (v > most) most = v; else if (-v > most) most = -v; L.scale = most / 127; L.d = Int8Array.from(e, v => Math.round(v / L.scale)); yield;
      }
    }
    g.bend = this._own(g, m, layers.filter(l => l.scale), { made: a.made, from, amount: a.amount }); g.bend.off = g.off; a.free();
  }
  /** Has the top lifted once clothes and shape have not changed for a frame; `all`: now and to the end. */
  _fitted(all) {
    const worn = k => this.h.extras.find(g => g.def?.kind === k), top = worn('top')?.bend?.made && worn('top'), low = (b => b && (b.made || b.plain))(worn('bottom')?.bend) && worn('bottom'), now = top && low && this.h.shapeVersion + low.id; if (!now || top.lifted === now) return; if (this.last !== now) { this.last = now; this.job = null; if (!all) return; }
    this.job ||= this._lift(top, low); const t = performance.now(); let r; do r = this.job.next(); while (!r.done && (all || performance.now() - t < SPARE)); if (r.done) { this.job = null; top.lifted = now; }
  }
  /** Angles of both legs in degrees, as Human.move() means them: how far the thigh goes forwards and outwards from where it stands, how far the knee closes. */
  angles() {
    const q = this.h.pose; return this.joints.map(([leg, knee]) => { const go = ({ at, length: L, bend: b, side: s }) => { const x = q[at], y = q[at + 1], z = q[at + 2], a = Math.hypot(x, y, z); if (a < 1e-6) return [0, 0]; const S = Math.sin(a) / a, C = (1 - Math.cos(a)) / (a * a), c = Math.cos(a), p = x * L[0] + y * L[1] + z * L[2], d = [L[0] * c + S * (y * L[2] - z * L[1]) + C * p * x, L[1] * c + S * (z * L[0] - x * L[2]) + C * p * y, L[2] * c + S * (x * L[1] - y * L[0]) + C * p * z], on = v => d[0] * v[0] + d[1] * v[1] + d[2] * v[2]; return [Math.atan2(on(b), on(L)) * DEG, Math.asin(Math.max(-1, Math.min(1, on(s)))) * DEG]; }; const [hip, out] = go(leg); return { hip, out, knee: go(knee)[0] }; });
  }
  /** Of both arms: how far up from hanging, in which plane, how far the elbow closes, in degrees. */
  raised() {
    const q = this.h.pose, up = y => Math.acos(Math.max(-1, Math.min(1, -y))) * DEG; return this.elbows.map(({ at, axis: a }, k) => { const [x, y, z] = this.h.arms[k].way, w = Math.hypot(q[at], q[at + 1], q[at + 2]), p = q[at] * a[0] + q[at + 1] * a[1] + q[at + 2] * a[2]; return { lift: up(y), plane: plane(k ? -x : x, z), elbow: w < 1e-6 ? 0 : 2 * Math.atan2(Math.sin(w / 2) / w * p, Math.cos(w / 2)) * DEG }; });
  }
  /** The same for a top. It hangs on the trunk, so what counts is how near thigh and belly are: whoever bends the back over the lap closes that angle as well, and without this the lap came through the front of the hem. Half of the bend is enough to keep it clear; all of it would roll the hem up. */
  lap(angles) {
    const I = this.h.jointIndex, q = this.h.pose, X = this.h.a.axes, lean = Math.max(0, ['spine_1', 'spine_2'].reduce((s, n) => { const j = I[n]; return s + q[j * 3] * X[j * 9] + q[j * 3 + 1] * X[j * 9 + 1] + q[j * 3 + 2] * X[j * 9 + 2]; }, 0)) * DEG;
    return lean ? angles.map(a => ({ ...a, hip: a.hip + lean / 2 * Math.max(0, Math.min(1, (a.hip - 45) / 45)) })) : angles;
  }
  straight(angles) { return angles.every(a => Math.abs(a.hip) < .1 && Math.abs(a.out) < .1 && Math.abs(a.knee) < .1); }
  /** Weight of every layer: how near its angles are, for both legs together their product. */
  weights(item, angles, arms) {
    const { m } = item, H = angles.map(a => ({ hip: hats(m.hip, a.hip), knee: hats(m.knee, a.knee), out: hats(m.out, a.out) })), one = (h, L) => (L.hip == null ? 1 : h.hip[L.hip]) * (L.knee == null ? 1 : h.knee[L.knee]) * (L.out == null ? 1 : h.out[L.out]); item.layers.forEach((L, i) => { item.w[i] = L.arm ? arms ? arms[L.leg === 'left' ? 0 : 1](L) : 0 : L.leg === 'both' ? one(H[0], L) * one(H[1], L) : one(H[L.leg === 'left' ? 0 : 1], L); }); return item.w;
  }
  /** How much each layer of assets/arms.* counts now, for the left and the right side; nothing while nobody moves. Bones under the skin (kneecap, collar bone) show less on a heavy body and more on a thin one. */
  shares(legs = this.angles()) {
    const { m2: m } = this, on = this.h.socket; if (!m || !on) return null; const b = this.h.sliders.body, bone = on * Math.max(.35, Math.min(1.3, 1 - .5 * b.weight));
    return this.raised().map((a, k) => { const h = hats(m.lift, a.lift), p = m.planes.map(l => hats(l, a.plane)), e = hats(m.elbow, a.elbow), w = hats(m.bow, legs[k].knee); return L => L.still ? bone : L.bow != null ? bone * w[L.bow] : on * (L.elbow == null ? h[L.ring] * p[L.ring - 1][L.plane] : e[L.elbow]); });
  }
  /** What has to be skinned once more in this frame, with the values for the shader. Nothing while the legs are straight. */
  frame(dt) {
    const angles = this.angles(), lap = this.lap(angles), out = [], arms = this.shares(angles); this.frames++; if (!arms && this.straight(angles)) { this.settle(); return out; }
    this._fitted(); for (const g of [null, ...this.h.extras]) {
      const it = g ? this.of(g) : this.body; if (!it?.layers.length) continue; const w = this.weights(it, g?.def?.kind === 'top' && !g.snug ? lap : angles, arms), U = it.uBend; let L = []; w.forEach((x, i) => { if (x > LEAST) L.push(i); }); it.uN = L.length; it.frame = this.frames; if (!L.length) { it.amount = 1; continue; } if (L.length > MOST) L = L.sort((a, b) => w[b] - w[a]).slice(0, it.uN = MOST);
      it.amount = Math.min(1, it.amount + dt / FADE); L.forEach((l, k) => { U[k * 2] = w[l] * it.amount * it.layers[l].scale; U[k * 2 + 1] = l; }); it.g = g; it.U = { tBend: it.tex, uBend: U, uN: it.uN, uRow: (it.off >> 9) + it.y0 }; it.vp = [0, it.U.uRow, W, it.rows]; out.push(it);
    } this.seen = this.h.shapeVersion; return out;
  }
  /** What a garment's corrections add in this frame, for the sheet that moves it (src/cloth): metres in the rest pose, three numbers per sheet vertex. Null if there is nothing to add. */
  sheet(g, { n, at, atWgt }) {
    const it = g.bend; if (!it?.uN || it.frame !== this.frames || it.off !== g.off) return null; if (it.of !== at) { it.of = at; it.on = it.layers.map(({ d, unit }) => { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = at[i * 3 + c] * 3, w = atWgt[i * 3 + c] * unit; for (let k = 0; k < 3; k++) o[i * 3 + k] += w * d[v + k]; } return o; }); }
    const o = this.sum?.length === n * 3 ? this.sum.fill(0) : this.sum = new Float32Array(n * 3); for (let k = 0; k < it.uN; k++) { const w = it.uBend[k * 2] / it.layers[it.uBend[k * 2 + 1]].scale, d = it.on[it.uBend[k * 2 + 1]]; for (let i = 0; i < o.length; i++) o[i] += w * d[i]; } return o;
  }
  /** What is there counts in full from now on: nobody sees the change, or a finished picture is wanted. */
  settle() { this.body.amount = 1; for (const g of this.h.extras) if (g.bend) g.bend.amount = 1; }
  /** Resolves when everything the present clothes need has arrived. */
  async ready() { if (this.straight(this.angles()) && !this.h.socket) return; for (const g of this.h.extras) this.of(g); await Promise.all(this.h.extras.map(g => g.bending)); if (this.h.dirtyShape) this.h.shape(); /* clothes that have just been put on have no place yet */ for (const g of this.h.extras) this.of(g, true); this._fitted(true); this.settle(); }
  /** Skinning of a top that moves (src/cloth) and has corrections as well. */
  get both() { return this.pBoth ||= new Program(this.h.gl, 'skinning of moving cloth at bent legs', FULL_VS, SKIN, { BEND: MOST, CLOTH: 1 }); }
}
