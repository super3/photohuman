// Hair module: keeps the grooms (made in groom.worker.js), moves them with the skin and the head, lights every strand and draws it.
// engine.hair: ready() waits for grooms in progress.
import { Program, texture, target, freeTarget, freeTex, fullscreen, sampling, FULL_VS } from '../core/gl.js';
import { hexLinear } from '../core/math.js';
import { VERTEX } from '../shaders/common.glsl.js';
import { STRANDS, RIBBON_VS, RIBBON_FS, EDGE_VS, EDGE_FS, UNDER_FS } from './hair.glsl.js';
import { SCALP, BEARD, scalpStyle, beardStyle, dressed } from './styles.js';
import { Sim } from './sim.js';
import { answered, startWorker } from '../photo/worker.js';
export const KIND = { scalp: 0, beard: 1, brows: 2, lashes: 3, fuzz: 4 }, { min, max, sqrt, log, pow, hypot, abs } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x));
/** A beard's own values for one zone, all optional (null: like the rest). Density and length multiply the beard's; grey, -1..1, makes a zone whiter or darker than the beard as a whole. */
const ZONE = ['moustache', 'chin', 'cheek', 'jaw'], ZONED = ZONE.flatMap(z => [z + 'Density', z + 'Length', z + 'Grey']), own = (b, k) => ZONE.map(z => b[z + k]), any = v => v.some(x => x != null);
/** Sliders for the shape of a beard, -1..1, 0 = as the style or the photo has it: how high the mustache starts, how far it goes past the corners of the mouth, how full it is, the tuft under the lip, the height of the cheek line. In this order for the groom. */
const SHAPE = ['moustacheHeight', 'moustacheWidth', 'moustacheFullness', 'tuft', 'cheekLine'];
const greyShare = g => g > 0 ? 1 / (1 + pow((1 - g) / g, 2.2) * 2.5) : 0, lgt = p => { p = clamp(p, .002, .998); return log(p / (1 - p)); };
/** From how grey each part of a beard is ({moustache, chin, cheek, jaw}, each 0..1 as the Grey slider means it, unknown ones left out) to the settings of params.beard. */
export function beardGreys(z) {
  const k = ZONE.filter(n => z[n] != null), v = k.map(n => greyShare(clamp(z[n]))), m = v.reduce((a, b) => a + b, 0) / (v.length || 1), o = {}; if (!v.length || max(...v) < .03) return { grey: 0 };
  o.grey = Math.round(100 / (1 + pow((1 / clamp(m, .03, .985) - 1) / 2.5, 1 / 2.2))) / 100; const base = lgt(greyShare(o.grey)); k.forEach((n, i) => { o[n + 'Grey'] = Math.round(clamp((lgt(v[i]) - base) / 7, -1, 1) * 100) / 100; }); return o;
}
export const DEFAULTS = {
  hair: { style: 'short', length: 1, volume: .5, curl: .5, frizz: .5, clump: .5, part: 0, ears: 0, tie: 0, hairline: .4, temples: 0, corners: 0, peak: 0, sweep: 0, baby: 0, fade: .5, blend: .5, clip: 0, density: 1, thinning: 0, melanin: .93, redness: .15, grey: 0, variation: .4, dye: '#7a2b4f', dyeAmount: 0, roots: .25, shine: .5, roughness: .5, wind: 0 },
  brows: { density: 1, thickness: .75, length: 1, height: 0, arch: 0, shade: 0, grey: 0 },
  beard: { style: 'none', length: 1, density: 1, curl: .5, frizz: .5, volume: .5, clump: .5, shade: 0, redness: .25, grey: 0, patchy: 0, ...Object.fromEntries([...SHAPE.map(k => [k, 0]), ...ZONED.map(k => [k, null])]), tuftGrey: null, map: null /* where it grows in the photo, see beardmap.js */ },
  lashes: { length: 1, density: 1, curl: .5, thickness: 1, clump: 0, lower: 1 }, fuzz: .5,
};
/** What the groom needs from the settings; a changed string means that layer has to grow again. */
export const shapeOf = {
  scalp: P => { const h = P.hair; return { style: scalpStyle(h.style), length: clamp(+h.length, .3, 1.8), volume: +h.volume, curl: +h.curl, frizz: +h.frizz, clump: +h.clump, part: +h.part, hairline: +h.hairline, ...(h.baby ? { baby: clamp(+h.baby, 0, 1) } : {}), temples: +(h.temples || 0), fade: clamp(+h.fade, 0, 2), ...(h.fade > 1 ? { blend: clamp(+(h.blend ?? .5)), clip: clamp(+h.clip || 0) } : {}), density: clamp(+h.density, .2, 1.3), thinning: +h.thinning, ...(h.ears > 0 ? { ears: clamp(+h.ears) } : {}), ...(+h.tie ? { tie: clamp(+h.tie, -1, 1) } : {}), ...(+h.peak > 0 ? { peak: clamp(+h.peak) } : {}), ...(+h.sweep > 0 ? { sweep: clamp(+h.sweep) } : {}), ...(h.corners || h.temples > 1.1 ? { corners: 1 } : {}) /* up to 1.1 may come from people saved before there were corners */ }; },
  beard: P => { const b = P.beard, o = { style: beardStyle(b.style), length: clamp(+b.length, .3, 2.2), density: clamp(+b.density, 0, 1.6), curl: +b.curl, frizz: +b.frizz, volume: +b.volume, clump: +b.clump, patchy: clamp(+b.patchy || 0) };
    const d = own(b, 'Density'), l = own(b, 'Length'), g = own(b, 'Grey'); if (any([...d, ...l])) o.zones = { density: d.map(x => clamp(+(x ?? 1), 0, 2)), length: l.map(x => clamp(+(x ?? 1), .1, 2.5)) }; if (any(g)) { o.greys = g.map(x => clamp(+(x ?? 0), -1, 1)); if (b.tuftGrey != null) o.greys.push(clamp(+b.tuftGrey, -1, 1)); }
    const a = SHAPE.map(k => clamp(+b[k] || 0, -1, 1)); if (a.some(Boolean)) o.adjust = a; if (typeof b.map === 'string' && b.map.startsWith(o.style + ':')) o.map = b.map; return o; },
  brows: P => { const b = P.brows; return { density: clamp(+b.density, 0, 1.6), thickness: clamp(+b.thickness * 1.35, .2, 1.8), length: clamp(+b.length, .4, 1.6), height: +b.height, arch: clamp(+b.arch || 0, -1, 1) }; },
  lashes: P => { const l = P.lashes; return { length: clamp(+l.length, 0, 1.6), density: clamp(+l.density, 0, 1.6), curl: clamp(+l.curl, -1, 1), thickness: clamp(+l.thickness, .4, 1.8), clump: clamp(+l.clump), lower: clamp(+l.lower, 0, 1.6) }; },
  fuzz: P => ({ amount: +(P.fuzz?.amount ?? P.fuzz) > .01 ? 1 : 0 }),
};
const melanin = m => 5.2 * pow(clamp(m), 3.3); // slider -> pigment: 0 platinum, .35 blond, .6 brown, .8 dark brown, 1 black

/** Pigment uniforms for one kind of hair. */
export function uniformsOf(P, kind, skin = .2) {
  const h = P.hair, b = P.beard, w = P.brows, m = clamp(+h.melanin); let eu = melanin(m), ph = .9 * h.redness * h.redness * (1.2 - .5 * m), grey = +h.grey, dye = [0, 0, 0, 0]; const vary = +h.variation * .8, set = (s, r, g) => { eu = melanin(clamp(m + s)); ph = r * r; grey = g; };
  if (kind === 0) dye = [...hexLinear(h.dye).map(c => pow(log(max(c, .0006)) / 5.89, 2)), clamp(+h.dyeAmount)]; else if (kind === 1) set(b.shade * .5 + .03, +b.redness, +b.grey); else if (kind === 2) set(w.shade * .5 + .08 * (1 - m), +h.redness, +w.grey); else if (kind === 3) { eu = max(melanin(m) * 1.6, 2.4); ph = .1; grey = 0; } else { eu = .012 + .9 * skin; ph = .02 + .04 * skin; grey = 0; } /* down is as pale as the skin it stands on: any darker or lighter and it draws a line along the chin */
  const g = clamp(grey); if (kind < 3) eu *= 1 - .6 * g * g; /* what is still dark on a grey head has faded too */ const share = kind === 1 ? greyShare(g) : pow(g, [2.1, 1, 2.6, 1, 1][kind]); // a little grey is seen late, and then it goes quickly
  return { uPig: [eu, ph, share, vary], uDye: dye };
}
/** Colours of the hair mass close to the skin for one kind: dark strands, white strands, share of grey. */
const seen = sa => sa.map(x => Math.exp(-sqrt(x) * 5.89));
function underColor(P, kind) {
  const { uPig: [eu, ph, grey], uDye: d } = uniformsOf(P, kind), clear = [.0082, .0086, .0101], mixDye = (sa, w) => sa.map((x, i) => x + (d[i] - x) * d[3] * w); const dark = seen(mixDye([.419 * eu + .187 * ph + .0082, .697 * eu + .4 * ph + .0086, 1.37 * eu + 1.05 * ph + .0101], 1)), light = seen(mixDye(clear, .8));
  return { dark: dark.map(v => v * .62 + .004), light: light.map((v, i) => v * (kind === 1 ? [.20, .155, .125][i] : .34)) /* between white bristles one looks into their shadow on the skin */, grey };
}
/** Shading and level-of-detail numbers for one layer. want: strand width in pixels to aim for, minf: least share of strands drawn. params.strands 2 (ui/quality.js) draws up to twice as many, half as wide: softer hair without wiry single strands. */
export function lookOf(P, L) {
  const h = P.hair, k = L.kind, st = k === 0 && SCALP[scalpStyle(h.style)], curly = st && st.adv < .8, n = k < 2 ? P.strands || 1 : 1;
  return { want: [st?.plait ? 1.1 : curly ? .48 : .5, .42, .42, .7, .2][k] / n, minf: [curly && st.K < 24 ? .3 : .24, .22, .5, .75, .3][k] * n, look: [[.26 + .22 * h.roughness, .5, .42, .34, .6][k], [(.35 + 1.3 * h.shine) * (st?.plait ? 1.5 : 1), .9, .7, .6, .5][k], k === 0 ? 1 - .5 * h.roots : k === 1 ? .85 : 1, 1], leak: [[430, 520, 700, 1, 1][k], [1.2, 1.2, 2, 0, 0][k]] };
}
export async function create(engine) {
  engine.addDefaults(structuredClone(DEFAULTS)); const h = new Hair(engine); await h.start(); return h;
}
/** params.layers.hair from 0 to 1 grows brows, lashes and down first, then the beard, then the hair on the head; how far one kind has come. */
const grown = (P, kind) => { const g = clamp(P.layers.hair), beard = beardStyle(P.beard.style) !== 'none', [a, b] = [beard ? [.38, 1] : [.2, 1], [.14, .58], [0, .26], [.04, .28], [0, .3]][kind]; return clamp((g - a) / (b - a)) ** (kind ? 1 : 1.3); };
class Hair {
  constructor(engine) {
    this.engine = engine; const gl = this.gl = engine.gl; this.layers = {}; this.keys = {}; this.busy = null; this.waiting = []; this.dt = 0; this.jobId = 0; this.frame = 0; this.fresh = false; this.dens = 0;
    this.pStrand = new Program(gl, 'hair strands', FULL_VS, engine.prefix + VERTEX + STRANDS); this.pRibbon = new Program(gl, 'hair ribbons', engine.prefix + RIBBON_VS, engine.prefix + RIBBON_FS); this.pEdge = new Program(gl, 'hair edges', EDGE_VS, engine.prefix + EDGE_FS); this.pUnder = new Program(gl, 'hair under', FULL_VS, UNDER_FS); this.under = null; this.underMap = null; this.underRT = null; this.vao = gl.createVertexArray(); this.zero = texture(gl, 1, 1, 'RGBA16F', new Uint16Array(4)); this.vol = null;
    this.material = { name: 'hair', kind: 'hair', visible: () => Object.values(this.layers).some(Boolean), prepare: (e, sh) => this.prepare(sh), drawHair: (e, sh) => this.draw(sh) }; engine.addMaterial(this.material); engine.addModule(this); this.controls = controls(engine).map(c => fitted(engine, c));
  }
  // ---- worker ----
  async start() {
    const H = this.engine.human, a = H.a, m = H.meta, g = a.rGeo, tris = [], uv = []; for (const i of a.idx_skinHead) { tris.push(g[i]); uv.push(a.rUV[2 * i], a.rUV[2 * i + 1]); } const nHeadTris = tris.length / 3; for (let i = 0; i < a.idx_skinBody.length; i += 3) { const v = [0, 1, 2].map(k => g[a.idx_skinBody[i + k]]); if (v.some(k => a.base[3 * k + 1] > 1.12)) tris.push(...v); }
    const lm = Array.from({ length: 68 }, (_, i) => [0, 1, 2].map(k => [0, 1, 2].reduce((s, j) => s + a.base[a.lmIdx[i * 3 + j] * 3 + k] * a.lmWgt[i * 3 + j], 0))), headWgt = new Float32Array(H.nBody); for (let i = 0; i < H.nBody; i++) for (let k = 0; k < 4; k++) if (a.skinIdx[i * 4 + k] >= 5 && a.skinIdx[i * 4 + k] <= 7) headWgt[i] += a.skinWgt[i * 4 + k] / 255;
    this.mesh = { tpl: a.base, tris: new Uint32Array(tris), uv: new Float32Array(uv), nHeadTris, region: a.region, lm, headWgt, eyes: m.eyes };
    try {
      const w = await answered(startWorker(new URL('./groom.worker.js', import.meta.url).href), { mesh: this.mesh });
      w.onmessage = ({ data }) => this._done(data); w.onerror = e => { console.warn('hair worker stopped: ' + e.message); this._local(); this.busy = null; this.sentShape = null; this.keys = {}; this.check(true); }; /* the page has seen neither the shape nor any layer yet, so everything starts afresh */ this.worker = w;
    } catch (e) { await this._local(); }
  }
  async _local() { this.worker?.terminate(); this.worker = null; if (!this.local) { const { Groomer } = await import('./groom.js'); this.local = new Groomer(this.mesh); } } // workers blocked: grow on the page in short slices
  _shape() {
    const H = this.engine.human, n = H.nBody * 3, ex = H.extras.filter(g => g.on !== false && !/^(bottom|shoes)$/.test(g.def?.kind)); /* no hair gets down to trousers and shoes, nor to feet, which turn in shoes with a heel */ let s = 0; for (let i = 0; i < n; i += 31) if (H.template[i - i % 3 + 1] > .2) s = Math.imul(s ^ (H.rest[i] * 1e6 | 0), 0x01000193) + i | 0; const eyes = H.eyes.map(e => e.slice()); return { body: s, cloth: ex.map(g => g.id).join('+'), ex, eyes };
  }
  /** Compares settings and shape with what was grown last and starts a job for the layers that differ. It calls off the one in progress if that grows hair (or else a beard) nobody wants any more; back at what is on screen, the new job has no layers and only stops the worker. */
  check(force = false) {
    const H = this.engine.human, P = this.engine.params; if (H.dirtyShape) { if (!force) return; H.shape(); } const now = performance.now();
    if (H.shapeVersion !== this.seen) { this.seen = H.shapeVersion; this.shapeAt = now; const s = this._shape(); this.shapeInfo = s; this.want = s.body + ':'; this.cloth = ':' + s.cloth; } const wait = !force && this.grownOnce && now - (this.shapeAt || 0) < 220; const jobs = {}, S = {}; let any = false;
    for (const k in shapeOf) { const v = shapeOf[k](P); S[k] = JSON.stringify(v) + this.want + (dressed(k, v) ? this.cloth : ''); if (S[k] !== this.keys[k]) { jobs[k] = v; any = true; } } if (any) { const all = Object.values(S).join(); if (this.param !== all) { this.param = all; this.paramAt = now; } } /* wait until nothing has moved for a moment */
    const was = this.busy, slow = was && ['scalp', 'beard'].find(k => was.layers[k]); if (!(was ? slow && S[slow] !== was.keys[slow] : any) || wait || this.hold && !force || !force && this.grownOnce && now - this.paramAt < 90) return; if (was?.shape) this.sentShape = null; /* perhaps never read */
    const job = { id: ++this.jobId, layers: jobs, keys: S, pose: [H.J[5].slice(), H.J[3].slice()] }; const shapeKey = this.want + this.cloth;
    if (this.sentShape !== shapeKey) { const { ex, eyes } = this.shapeInfo; let garment = null; if (ex.length) { garment = new Float32Array(ex.reduce((s, g) => s + g.n * 3, 0)); let o = 0; for (const g of ex) { garment.set(H.rest.subarray(g.off * 3, (g.off + g.n) * 3), o); o += g.n * 3; } } job.shape = { pos: H.rest.slice(0, H.nBody * 3), garment, key: shapeKey, eyes }; this.sentShape = shapeKey; }
    this.busy = job; this._run(job);
  }
  async _run(job) {
    if (this.worker) { const { id, shape, layers, pose } = job; this.worker.postMessage({ id, shape, layers, pose }); return; }
    try { await this._local(); if (this.busy !== job) return; const it = this.local.build(job); let t = performance.now(), s; for (;;) { s = it.next(); if (s.done) break; if (performance.now() - t > 9) { await new Promise(r => setTimeout(r)); if (this.busy !== job) return; /* called off */ t = performance.now(); } } this._done({ id: job.id, result: s.value }); } catch (e) { this._done({ id: job.id, error: e.stack }); }
  }
  _done(m) {
    if (this.engine.photo) { this.held = m; return; } // never swap hair in the middle of a photo
    const { id, result, error } = m, job = this.busy; if (!job || job.id !== id) return; this.busy = null; if (error && !this.again) { this.again = true; this.sentShape = null; console.info('hair: once more after ' + String(error).split('\n')[0]); this.check(true); if (this.busy) return; } /* a second try with the whole body sent afresh */ this.again = false; this.grownOnce = true; for (const k in job.layers) this.keys[k] = job.keys[k]; if (error) { console.warn('hair: ' + error); for (const k in job.layers) { this._upload(k, null); if (KIND[k] < 2) this._volume({ none: true }); } this._underMap({ none: true }); this.sentShape = null; } /* better bare than wearing somebody else's hair */ else { if (this.worker) this.worker.postMessage({ taken: true }); else this.local.taken(); for (const k in result.layers) this._upload(k, result.layers[k]); if (result.volume) this._volume(result.volume); if (result.under) this._underMap(result.under); }
    this.check(true); if (!this.busy) for (const f of this.waiting.splice(0)) f();
  }
  _flush() { const m = this.held; if (m && !this.engine.photo) { this.held = null; this._done(m); } }
  /** Resolves when the hair on screen matches the settings. */
  ready() {
    const sew = this._dressed() && this.engine.clothes?.busy?.(), grow = () => { this._flush(); this.check(true); return this.busy ? new Promise(r => this.waiting.push(r)) : Promise.resolve(); };
    return sew ? Promise.race([Promise.resolve(sew).catch(() => {}), new Promise(r => setTimeout(r, 5000))]).then(grow) : grow(); // what lies on the clothes grows after them
  }
  /** Whether hair or beard come down to the clothes. */
  _dressed() { return ['scalp', 'beard'].some(k => dressed(k, shapeOf[k](this.engine.params))); }
  async setPerson(p) {
    const C = this.engine.clothes, first = !this.grownOnce;
    if (C?.setPerson && this._dressed()) { this.hold = true; try { await Promise.race([C.setPerson(p), new Promise(r => setTimeout(r, 5000))]); } finally { this.hold = false; } } // long hair lies on the clothes: dress first, then grow once
    const done = this.ready(); if (first) await Promise.race([done, new Promise(r => setTimeout(r, 20000))]); }
  // ---- GPU data ----
  _free(L) { if (!L) return; const gl = this.gl; for (const t of [L.pts, L.A, L.B]) freeTex(gl, t); freeTarget(gl, L.rt); L.sim?.dispose(); }
  _upload(k, o) {
    const gl = this.gl, old = this.layers[k]; if (!o) { this._free(old); this.layers[k] = null; return; }
    const L = { kind: KIND[k], name: k, n: o.n, K: o.K, per: o.per, rows: o.rows, taper: o.taper, pts: texture(gl, 2048, o.rows, 'RGBA16F', o.pts), A: texture(gl, 1024, o.attrRows, 'RGBA32UI', o.A), B: texture(gl, 1024, o.attrRows, 'RGBA32F', o.B), rt: target(gl, 2048, o.rows, ['RGBA32F', 'RGBA16F', 'RGBA16F']) };
    L.fine = o.fine || 0; L.more = [L.fine, o.root || 0, o.grain || 1, o.tie || 1]; L.sleek = o.sleek || 0; let w = 0; const m = min(o.n - L.fine, 4000); for (let i = 0; i < m; i++) w += o.B[(L.fine + i) * 4 + 1]; L.width = w / m; L.meanLen = o.sumLen / max(1, o.n); L.step = o.step || (o.curly ? 2.3 : 6); L.adv = o.adv || 1; if (o.guides) L.sim = new Sim(gl, o.guides); this._free(old); this.layers[k] = L;
  }
  _volume(v) {
    const e = this.engine, gl = this.gl; if (this.vol) freeTex(gl, this.vol); if (this.volOut) freeTex(gl, this.volOut); this.vol = this.volOut = null; if (v.none) { e.hairVolume = { tex: e.dummy3D, matrix: e.hairVolume.matrix, density: 0, reach: .06, on: false }; return; }
    const [x, y, z] = v.size, m = new Float32Array(16); for (let i = 0; i < 3; i++) { m[i * 5] = 1 / v.ext[i]; m[12 + i] = -v.lo[i] / v.ext[i]; } m[15] = 1; this.vol = texture(gl, x, y, 'RG8', v.data, { target: gl.TEXTURE_3D, depth: z, filter: 'linear' }); const big = max(...v.ext) > .32;
    if (big) { // what the hair casts on skin and clothes: weaker below the chin, where it lies on the shoulders and does not turn with the head
      const d = v.data.slice(); for (let j = 0; j < y; j++) { const t = clamp((v.chin + .01 - (v.lo[1] + (j + .5) / y * v.ext[1])) / .07), f = 1 - .84 * t * t * (3 - 2 * t); if (f < 1) for (let k = 0; k < z; k++) for (let i = 0, o = 2 * x * (j + y * k); i < x; i++, o += 2) d[o] *= f; } this.volOut = texture(gl, x, y, 'RG8', d, { target: gl.TEXTURE_3D, depth: z, filter: 'linear' });
    } e.hairVolume = { tex: this.volOut || this.vol, matrix: m, density: this.dens = v.density, reach: big ? .1 : .06, on: true };
  }
  _underMap(u) { const gl = this.gl; if (this.underMap) freeTex(gl, this.underMap); this.underMap = u.none ? null : texture(gl, u.size, u.size, 'RGBA8', u.data, { filter: 'linear' }); this.underKey = null; }
  /** engine.hair.under: skin colour where short hair, its roots and their shadow cover it. Redrawn when the hair or its colour changes. */
  _underDraw() {
    const P = this.engine.params, gl = this.gl; if (!this.underMap) { if (this.under) this.under = null; return; } const g = [0, 1, 2].map(k => grown(P, k)), c = [0, 1, 2].map(k => underColor(P, k)), key = JSON.stringify([c, g]); if (key === this.underKey) return; this.underKey = key; const S = this.underMap.w;
    if (!this.underRT) { this.underRT = target(gl, S, S, ['SRGB8']); sampling(gl, this.underRT.tex[0], { filter: 'mip', aniso: 4 }); }
    fullscreen(gl, this.pUnder, this.underRT, { tMap: this.underMap, uDark: c.flatMap(v => [...v.dark, v.grey]), uLight: c.flatMap(v => [...v.light, 1]), uGrow: g }); sampling(gl, this.underRT.tex[0], { filter: 'mip', aniso: 4 }); this.under = { tex: this.underRT.tex[0], version: (this.under?.version || this.underV || 0) + 1 }; this.underV = this.under.version;
  }
  // ---- every frame ----
  /** Density of the shadow volume so far. The renderer multiplies it by layers.hair, but the hair on the head comes later than that. */
  _dens() { const P = this.engine.params, g = clamp(P.layers.hair); return g >= 1 ? this.dens : this.dens * grown(P, this.layers.scalp ? 0 : 1) / max(g, .02); }
  update(engine, dt) { this.dt += dt; this._flush(); this.check(); this._underDraw(); if (engine.hairVolume.on) engine.hairVolume.density = this._dens(); }
  prepare(sh) {
    const e = this.engine, gl = this.gl, H = e.human, photo = !!e.photo, P = e.params, hd = H.head, c = [hd[4] * 1.6 + hd[12], hd[5] * 1.6 + hd[13], hd[6] * 1.6 + hd[14]], E = e.eyePos || e.camPos(), dist = max(.12, hypot(E[0] - c[0], E[1] - c[1], E[2] - c[2]) - .1), ppm = this.ppm = e.pxPerM / dist; this.fresh = true; this.frame++;
    const q = P.hairSamples < 4 ? .8 : 1; for (const L of Object.values(this.layers)) {
      if (!L) continue; const px = L.width * ppm; // pixels per strand; below ~half a pixel fewer, wider strands look the same and cost less
      const lk = lookOf(P, L); let f = 1; if (!photo) { const want = lk.want / q; f = clamp(px / want, lk.minf * clamp(.4 + px * 9, .5, 1) * (P.hairSamples < 4 ? .8 : 1), 1); } if (!photo && L.frac) f = L.frac + (f - L.frac) * (abs(f - L.frac) < .002 ? 1 : 1 - Math.exp(-min(.1, this.dt || .016) * 7)); L.frac = f; L.grown = grown(P, L.kind); L.drawn = f >= .999 ? L.n : Math.ceil(L.n * f); L.wide = (L.n - L.fine) / max(1, L.drawn - L.fine); const near = L.kind === 4 ? clamp((ppm - (photo ? 1700 : 1900)) / 1500) : 1; if (near <= 0 || !L.grown || L.kind === 4 && P.fuzz <= .01) { L.drawn = 0; continue; } // from further away fuzz is only noise
      if (L.sim) { if (this.dt > 0 && !photo) { L.sim.stamp = this.frame; L.sim.step(this.dt, H.J[5], H.J[3], +P.hair.wind, e.time); } e.hairVolume.density = this._dens() * Math.exp(-max(0, L.sim.loose - .002) * 75); } // the shadow volume keeps the groomed shape: fade it on the skin while hair is elsewhere
      const rows = Math.ceil(L.drawn / L.per), S = L.sim, fz = L.kind === 4 ? max(0, P.fuzz * 2) * near : 1;
      fullscreen(gl, this.pStrand, L.rt, { ...sh, tPts: L.pts, tA: L.A, tB: L.B, tVol: this.vol || e.dummy3D, tSim: S ? S.now : this.zero, tSimPrev: S ? photo ? S.now : S.last : this.zero, uLay: [L.K, L.per, L.drawn, L.kind], uLod: [fz * L.wide, f, L.grown, L.taper], uMore: L.more, ...uniformsOf(P, L.kind, e.skin?.look?.melanin),
        uLook: lk.look, uSleek: L.sleek, uLeak: lk.leak, uSimOn: S ? [1, S.n, S.K, L.adv] : [0, 1, 1, 1], ...(S ? S.uniforms(H.J[5], H.J[3]) : { tSdfH: e.dummy3D, tSdfB: e.dummy3D }), uDens: this.dens * L.grown,
      }, [0, 0, 2048, rows]);
    } this.dt = 0; gl.enable(gl.DEPTH_TEST); // full-screen passes switch it off, and the passes after this one need it
  }
  draw(sh) {
    const e = this.engine, gl = this.gl; if (!this.fresh) { const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = gl.getParameter(gl.VIEWPORT); this.prepare(sh); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(vp[0], vp[1], vp[2], vp[3]); } this.fresh = false; const ppm = this.ppm;
    gl.disable(gl.CULL_FACE); gl.bindVertexArray(this.vao); for (const L of Object.values(this.layers)) { if (!L || !L.drawn) continue; const M = Math.round(clamp(L.meanLen * ppm / L.step, (L.K - 1) * .6, (L.K - 1) * max(e.photo || L.K < 24 ? 2 : 1, min(3, ppm / 4500)))) + 1; /* very close, a bend between two points would show as a corner */ this.pRibbon.use({ ...sh, tP: L.rt.tex[0], tC: L.rt.tex[1], tD: L.rt.tex[2], uLay: [L.K, L.per, L.drawn, L.kind], uSeg: [M, (M - 1) / (L.K - 1)], uPx: [e.photo || +e.params.hairSamples >= 4 ? .13 : .26, 1 / L.frac, 0, 0] }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, M * 2, L.drawn); }
    const R = e.rt; if (R?.sss && R.g?.depth) { // hidden samples only: those already holding hair have alpha 1 and take nothing more
      gl.depthFunc(gl.GREATER); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE); this.pEdge.use({ tDiff: R.sss.tex[0], tSpec: R.g.tex[1], tAlb: R.g.tex[2], tVel: R.g.tex[3], tDepth: R.g.depth }); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    } gl.bindVertexArray(null);
  }
}
/** Settings that not every style answers to: whether this one does (st: the style, long: hair that hangs down to the clothes). Their sliders are hidden otherwise, or somebody drags one, waits, and gets the same hair again. */
const ANSWERS = {
  'hair.tie': st => st.tie,
  'hair.fade': st => st.fade && !st.round, 'hair.ears': (st, long) => long && st.flow === 'part', 'hair.part': st => st.flow === 'part' || st.flow === 'sweep' || st.swing || st.tail || st.split, 'hair.curl': st => !st.knot && !st.plait, 'hair.clump': st => !st.knot && !st.plait, 'hair.wind': (st, long) => long, 'beard.curl': st => st.r > 0 /* not stubble */, 'beard.tuft': st => st.area !== 'moustache', 'beard.cheekLine': st => st.area === 'full',
};
/** Without hair or beard only these matter: the two styles, and the colors that brows and lashes take from the hair. */
const ALWAYS = ['hair.style', 'beard.style', 'hair.melanin', 'hair.redness', 'hair.variation'];
/** A control with what the panel should know besides its key: when it shows, and what else it sets. */
function fitted(engine, c) {
  const kind = c.key.startsWith('hair.') ? 'scalp' : c.key.startsWith('beard.') && 'beard'; if (kind && !ALWAYS.includes(c.key)) c.when = () => { const S = shapeOf[kind](engine.params), st = (kind === 'scalp' ? SCALP : BEARD)[S.style]; return !!st && (!ANSWERS[c.key] || !!ANSWERS[c.key](st, dressed(kind, S))); };
  return c.key === 'hair.dye' ? { ...c, run: () => { const h = engine.params.hair; if (!(h.dyeAmount > 0)) h.dyeAmount = .8; } /* at strength 0 nothing would happen */, also: ['hair.dyeAmount'] } : c;
}
const opt = (o, extra = []) => Object.entries(o).filter(([k]) => !extra.includes(k)).map(([value, s]) => ({ value, label: s?.name || (value === 'bald' ? 'Shaved' : 'None') }));
function controls(engine) {
  const T = 'Hair', r = (group, key, label, a, b, step = .01, hint) => ({ tab: T, group, key, label, type: 'range', min: a, max: b, step, ...(hint ? { hint } : {}) });
  return [
    { tab: T, group: 'Style', key: 'hair.style', label: 'Style', type: 'choice', options: opt(SCALP) }, r('Style', 'hair.length', 'Length', .4, 1.6), r('Style', 'hair.volume', 'Volume', 0, 1), r('Style', 'hair.curl', 'Curl', 0, 1), r('Style', 'hair.frizz', 'Frizz', 0, 1), r('Style', 'hair.clump', 'Locks', 0, 1), r('Style', 'hair.part', 'Parting', -1.5, 1.5), r('Style', 'hair.ears', 'Behind the ears', 0, 1, .01, 'Medium and long hair'), r('Style', 'hair.tie', 'Height of the tie', -1, 1, .01, 'Ponytails and buns'), r('Style', 'hair.fade', 'Fade at the sides', 0, 2, .01, 'Above 1 down to the skin, on short styles'), r('Style', 'hair.hairline', 'Hairline', 0, 1, .01, 'Low to receding'), r('Style', 'hair.temples', 'Temples', 0, 1.5, .01, 'Set back to rounded'), r('Style', 'hair.density', 'Thickness', .3, 1.2), r('Style', 'hair.thinning', 'Thinning on top', 0, 1), r('Style', 'hair.wind', 'Wind', 0, 1),
    { tab: T, group: 'Color', key: 'hair.melanin', label: 'Darkness', type: 'range', min: 0, max: 1, step: .01, hint: 'Platinum to black' }, r('Color', 'hair.redness', 'Red', 0, 1), r('Color', 'hair.grey', 'Gray', 0, 1), r('Color', 'hair.variation', 'Strand variation', 0, 1), r('Color', 'hair.roots', 'Dark roots', 0, 1), r('Color', 'hair.shine', 'Shine', 0, 1), { tab: T, group: 'Color', key: 'hair.dye', label: 'Dye', type: 'color' }, r('Color', 'hair.dyeAmount', 'Dye strength', 0, 1),
    { tab: T, group: 'Beard', key: 'beard.style', label: 'Beard', type: 'choice', options: opt(BEARD) }, r('Beard', 'beard.length', 'Length', .4, 2), r('Beard', 'beard.density', 'Thickness', .2, 1.5), r('Beard', 'beard.moustacheHeight', 'Mustache height', -1, 1, .01, 'How close to the nose it starts'), r('Beard', 'beard.moustacheWidth', 'Mustache width', -1, 1, .01, 'How far it goes past the corners of the mouth'), r('Beard', 'beard.moustacheFullness', 'Mustache fullness', -1, 1), r('Beard', 'beard.tuft', 'Under the lip', -1, 1, .01, 'The tuft below the lower lip'), r('Beard', 'beard.cheekLine', 'Cheek line', -1, 1, .01, 'How far up the cheeks it grows'), r('Beard', 'beard.patchy', 'Patchy', 0, 1), r('Beard', 'beard.curl', 'Curl', 0, 1), r('Beard', 'beard.grey', 'Gray', 0, 1), r('Beard', 'beard.shade', 'Lighter or darker', -1, 1), r('Beard', 'beard.redness', 'Red', 0, 1),
    r('Brows', 'brows.thickness', 'Brow height', .2, 1), r('Brows', 'brows.density', 'Brow thickness', 0, 1.5), r('Brows', 'brows.height', 'Brow position', -1, 1), r('Brows', 'brows.arch', 'Brow arch', -1, 1), r('Brows', 'brows.shade', 'Lighter or darker', -1, 1), r('Brows', 'brows.grey', 'Gray', 0, 1),
    r('Lashes and down', 'lashes.length', 'Lash length', 0, 1.5), r('Lashes and down', 'lashes.density', 'Lash thickness', 0, 1.5), r('Lashes and down', 'lashes.curl', 'Lash curl', -1, 1), r('Lashes and down', 'lashes.clump', 'Lash clusters', 0, 1), r('Lashes and down', 'lashes.lower', 'Lower lashes', 0, 1.5), r('Lashes and down', 'fuzz', 'Fine facial hair', 0, 1),
  ];
}
