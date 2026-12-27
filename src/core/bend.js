// Flesh and cloth at bent legs. Joints alone turn a bent knee into a thin bend without a kneecap. What is missing was worked out beforehand for a few angles (assets/bend.*, tools/bake_bend.py; for a garment
// assets/garments/<id>_bend.bin) and is blended here by the angles of hip and knee: offsets in the rest pose, added before the joints move a vertex. human.js fetches this file and its data when a leg first bends.
import { W, SKIN, fetchBytes } from './human.js';
import { texture, freeTex, Program, FULL_VS, download } from './gl.js';
export const MOST = 12;                      // layers that can add to one vertex at a time
const DEG = 180 / Math.PI, FADE = .3, LEAST = .002, SIDES = ['left', 'right'], NEXT = 2e-3;   // seconds until corrections that have just arrived count in full; weight below which a layer is left out; metres below which a garment does not take part

/** How much each angle of the list counts at x: 1 at the angle itself, 0 at its neighbours, straight in between; beyond the ends the last one stays. */
export function hats(list, x) { const o = new Float32Array(list.length); if (x <= list[0]) o[0] = 1; else { let i = 1; while (i < list.length && x > list[i]) i++; if (i === list.length) o[i - 1] = 1; else { const t = (x - list[i - 1]) / (list[i] - list[i - 1]); o[i - 1] = 1 - t; o[i] = t; } } return o; }

export class Bend {
  constructor(human) {
    this.h = human; const { gl } = human, I = human.jointIndex, X = human.a.axes; this.frames = 0; this.pBend = new Program(gl, 'skinning of bent legs', FULL_VS, SKIN, { BEND: MOST }); this.pBoth = null;
    // the bend and side axis of hip and knee with the directions in which they send the thigh and the shin (`length` points up along them)
    this.joints = SIDES.map(s => ['leg', 'knee'].map(n => { const j = I[`${s}_${n}`], a = k => X.subarray(j * 9 + k * 3, j * 9 + k * 3 + 3), x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], L = a(2); return { at: j * 3, length: L, bend: x(a(0), L), side: x(a(1), L) }; }));
  }
  /** The body's corrections. Description and numbers must come from the same version; if the browser still holds one of the two from before an update, both are fetched again. */
  async load() {
    const files = ['bend.json', 'bend.bin'].map(f => this.h.url + f); let [m, b] = await Promise.all([download(files[0], r => r.json()), fetchBytes(files[1])]);
    if (m.bytes !== b.byteLength) { const r = await Promise.all(files.map(f => fetch(f, { cache: 'reload' }))); m = await r[0].json(); b = await r[1].arrayBuffer(); if (m.bytes !== b.byteLength) throw new Error('bend.json and bend.bin do not belong together'); }
    this.dense = this._layers(m, b, this.h.nBody, this.h.a.mirror); this.meta = m; this.body = this._item(m, this.dense, 0, this.h.nBody, true); return this;
  }
  /** Description and numbers -> one list of offsets per layer, for all n vertices. `mirror`: the layer serves the other leg as well. */
  _layers(m, buf, n, mirror) {
    const o = []; for (const L of m.layers) {
      const at = new Uint16Array(buf, L.at, L.n), q = new Int8Array(buf, L.d, L.n * 3), d = new Int8Array(n * 3); for (let i = 0; i < L.n; i++) for (let k = 0; k < 3; k++) d[at[i] * 3 + k] = q[i * 3 + k]; o.push({ ...L, d });
      if (L.mirror) { const e = new Int8Array(n * 3); for (let i = 0; i < L.n; i++) { const v = mirror[at[i]] * 3; e[v] = -q[i * 3]; e[v + 1] = q[i * 3 + 1]; e[v + 2] = q[i * 3 + 2]; } o.push({ ...L, leg: L.leg === 'left' ? 'right' : 'left', d: e }); }
    } return o;
  }
  /** Puts layers on the graphics chip: one array texture, as many rows as the item has in the textures of human.js (of the body only those that take part). */
  _item(m, layers, off, n, few) {
    let a = n, b = -1; if (few) for (const { d } of layers) for (let i = 0; i < n; i++) if (d[i * 3] || d[i * 3 + 1] || d[i * 3 + 2]) { a = Math.min(a, i); b = Math.max(b, i); } if (!few) { a = 0; b = n - 1; } if (b < 0 || !layers.length) return { layers: [], free() {} };
    const { gl } = this.h, y0 = a >> 9, rows = (b >> 9) - y0 + 1, D = new Int8Array(W * rows * 4 * layers.length); layers.forEach(({ d }, l) => { for (let i = a, o = (l * rows * W + a - y0 * W) * 4; i <= b; i++, o += 4) { D[o] = d[i * 3]; D[o + 1] = d[i * 3 + 1]; D[o + 2] = d[i * 3 + 2]; } });
    const tex = texture(gl, W, rows, 'RGBA8S', D, { target: gl.TEXTURE_2D_ARRAY, depth: layers.length }), item = { m, layers: layers.map(({ leg, hip, knee, out, scale, d }) => ({ leg, hip, knee, out, d, scale: scale * 127 })), tex, y0, rows, off, amount: 0, uBend: new Float32Array(MOST * 2), n: 0, free: () => freeTex(gl, tex) }; item.w = new Float32Array(layers.length); return item;
  }
  /** What a garment without a file of its own takes over: the skin's corrections at the knee, through the skin it is bound to, evened out like its weights. Trousers do; shoes and tops lie where the skin hardly changes. What the skin needs at the hip (a seam between the thighs) cloth does not: its weights are smooth there. */
  _bound(g) {
    const out = [], { n, bindIdx: B, bindWgt: V, ring: R } = g; for (const L of this.dense) {
      if (L.hip != null) continue; const e = new Float32Array(n * 3), D = L.d; let far = 0, E = []; const max = () => { far = 0; for (const x of e) far = Math.max(far, Math.abs(x)); }; for (let i = 0; i < n * 4; i++) { const w = V[i] * L.scale, b = B[i] * 3; if (w && (D[b] || D[b + 1] || D[b + 2])) { const o = (i >> 2) * 3; e[o] += w * D[b]; e[o + 1] += w * D[b + 1]; e[o + 2] += w * D[b + 2]; } } max(); if (far < NEXT) continue;
      for (let i = 0; i < n; i++) for (let c = 0; c < 8; c++) { const o = R[i * 8 + c] * 3; if (e[o] || e[o + 1] || e[o + 2]) { E.push(i); break; } }
      const t = new Float32Array(E.length * 3); for (let r = 0; r < 3; r++) { E.forEach((i, q) => { let x = 0, y = 0, z = 0; for (let c = i * 8; c < i * 8 + 8; c++) { const o = R[c] * 3; x += e[o]; y += e[o + 1]; z += e[o + 2]; } t[q * 3] = e[i * 3] / 2 + x / 16; t[q * 3 + 1] = e[i * 3 + 1] / 2 + y / 16; t[q * 3 + 2] = e[i * 3 + 2] / 2 + z / 16; }); E.forEach((i, q) => { for (let k = 0; k < 3; k++) e[i * 3 + k] = t[q * 3 + k]; }); }
      max(); out.push({ ...L, scale: far / 127, d: Int8Array.from(e, x => Math.round(x / far * 127)) });
    } return this._item(this.meta, out, g.off, n);
  }
  /** The corrections of a garment: from its own file, which is asked for now (`bends` comes from clothes.js), or from the skin. Until they are there it follows the joints alone. */
  of(g) {
    if (g.bend) { g.bend.off = g.off; return g.bend; } if (!g.bends) return g.bend = this._bound(g);
    if (!g.bending) { if (g.meta?.kind === 'top') this.both; /* its shader is built while the file is on its way */ g.bending = g.bends().then(({ meta, buf }) => { g.bend = this._item(meta, this._layers(meta, buf, g.n), g.off, g.n); }).catch(e => { console.warn(`bends: ${g.id}: ${e.message}`); g.bend = this._bound(g); /* better the skin's than none */ }); } return null;
  }
  /** Angles of both legs in degrees, as Human.move() means them: how far the thigh goes forwards and outwards from where it stands, how far the knee closes. */
  angles() {
    const q = this.h.pose; return this.joints.map(([leg, knee]) => { const go = ({ at, length: L, bend: b, side: s }) => { const x = q[at], y = q[at + 1], z = q[at + 2], a = Math.hypot(x, y, z); if (a < 1e-6) return [0, 0]; const S = Math.sin(a) / a, C = (1 - Math.cos(a)) / (a * a), c = Math.cos(a), p = x * L[0] + y * L[1] + z * L[2], d = [L[0] * c + S * (y * L[2] - z * L[1]) + C * p * x, L[1] * c + S * (z * L[0] - x * L[2]) + C * p * y, L[2] * c + S * (x * L[1] - y * L[0]) + C * p * z], on = v => d[0] * v[0] + d[1] * v[1] + d[2] * v[2]; return [Math.atan2(on(b), on(L)) * DEG, Math.asin(Math.max(-1, Math.min(1, on(s)))) * DEG]; }; const [hip, out] = go(leg); return { hip, out, knee: go(knee)[0] }; });
  }
  straight(angles) { return angles.every(a => Math.abs(a.hip) < .1 && Math.abs(a.out) < .1 && Math.abs(a.knee) < .1); }
  /** Weight of every layer: how near its angles are, for both legs together their product. */
  weights(item, angles) {
    const { m } = item, H = angles.map(a => ({ hip: hats(m.hip, a.hip), knee: hats(m.knee, a.knee), out: hats(m.out, a.out) })), one = (h, L) => (L.hip == null ? 1 : h.hip[L.hip]) * (L.knee == null ? 1 : h.knee[L.knee]) * (L.out == null ? 1 : h.out[L.out]); item.layers.forEach((L, i) => { item.w[i] = L.leg === 'both' ? one(H[0], L) * one(H[1], L) : one(H[L.leg === 'left' ? 0 : 1], L); }); return item.w;
  }
  /** What has to be skinned once more in this frame, with the values for the shader. Nothing while the legs are straight. */
  frame(dt) {
    const angles = this.angles(), out = []; this.frames++; if (this.straight(angles)) { this.settle(); return out; }
    for (const g of [null, ...this.h.extras]) {
      const it = g ? this.of(g) : this.body; if (!it?.layers.length) continue; const w = this.weights(it, angles), U = it.uBend; let L = []; w.forEach((x, i) => { if (x > LEAST) L.push(i); }); it.uN = L.length; it.frame = this.frames; if (!L.length) { it.amount = 1; continue; } if (L.length > MOST) L = L.sort((a, b) => w[b] - w[a]).slice(0, it.uN = MOST);
      it.amount = Math.min(1, it.amount + dt / FADE); L.forEach((l, k) => { U[k * 2] = w[l] * it.amount * it.layers[l].scale; U[k * 2 + 1] = l; }); it.g = g; it.U = { tBend: it.tex, uBend: U, uN: it.uN, uRow: (it.off >> 9) + it.y0 }; it.vp = [0, it.U.uRow, W, it.rows]; out.push(it);
    } return out;
  }
  /** What a garment's corrections add in this frame, for the sheet that moves it (src/cloth): metres in the rest pose, three numbers per sheet vertex. Null if there is nothing to add. */
  sheet(g, { n, at, atWgt }) {
    const it = g.bend; if (!it?.uN || it.frame !== this.frames || it.off !== g.off) return null; if (it.of !== at) { it.of = at; it.on = it.layers.map(({ d, scale }) => { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = at[i * 3 + c] * 3, w = atWgt[i * 3 + c] * scale / 127; for (let k = 0; k < 3; k++) o[i * 3 + k] += w * d[v + k]; } return o; }); }
    const o = this.sum?.length === n * 3 ? this.sum.fill(0) : this.sum = new Float32Array(n * 3); for (let k = 0; k < it.uN; k++) { const w = it.uBend[k * 2] / it.layers[it.uBend[k * 2 + 1]].scale, d = it.on[it.uBend[k * 2 + 1]]; for (let i = 0; i < o.length; i++) o[i] += w * d[i]; } return o;
  }
  /** What is there counts in full from now on: nobody sees the change, or a finished picture is wanted. */
  settle() { this.body.amount = 1; for (const g of this.h.extras) if (g.bend) g.bend.amount = 1; }
  /** Resolves when everything the present clothes need has arrived. */
  async ready() { if (this.straight(this.angles())) return; for (const g of this.h.extras) this.of(g); await Promise.all(this.h.extras.map(g => g.bending)); this.settle(); }
  /** Skinning of a top that moves (src/cloth) and has corrections as well. */
  get both() { return this.pBoth ||= new Program(this.h.gl, 'skinning of moving cloth at bent legs', FULL_VS, SKIN, { BEND: MOST, CLOTH: 1 }); }
}
