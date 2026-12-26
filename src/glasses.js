// Glasses: one pair on the head, rebuilt when the head, the style or the size changes, moved with the head and pushed by brows and cheeks. Costs nothing while nobody wears any.
import { createGlass, lookOf } from './materials/glass.js';
import { FRAMES, COLORS, TINTS, isWire, drawing, headParts, measuring, fitting } from './frames.js';
const { hypot, min, max, abs } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x));

const DEFAULTS = { glasses: { style: 'none', color: 'black', size: 1, height: 0, tint: 0, tintColor: 'grey' } };
export async function create(engine) { engine.addDefaults(structuredClone(DEFAULTS)); return engine.addModule(new Glasses(engine)); }
export class Glasses {
  constructor(engine) {
    this.engine = engine; this.shown = 0; this.key = ''; this.M = new Float32Array(16); this.MP = new Float32Array(16); const G = 'Glasses', T = 'Clothes';
    this.controls = [{ tab: T, group: G, key: 'glasses.style', label: G, type: 'choice', options: [{ value: 'none', label: 'None', natural: 'black' }, ...Object.entries(FRAMES).map(([value, s]) => ({ value, label: s.label, draw: drawing(value), natural: s.natural || 'black' }))] }, { tab: T, group: G, key: 'glasses.color', label: 'Color', type: 'choice', options: Object.entries(COLORS).map(([value, c]) => ({ value, label: c.label, swatch: c.swatch || c.acetate })) },
      { tab: T, group: G, key: 'glasses.size', label: 'Size', type: 'range', min: .88, max: 1.14, step: .01 }, { tab: T, group: G, key: 'glasses.height', label: 'Height', type: 'range', min: -8, max: 3, step: .5, hint: 'How far down the nose they sit' }, { tab: T, group: G, key: 'glasses.tint', label: 'Tinted lenses', type: 'range', min: 0, max: 1, step: .01, hint: 'From clear to sunglasses' }, { tab: T, group: G, key: 'glasses.tintColor', label: 'Lens color', type: 'choice', options: Object.entries(TINTS).map(([value, c]) => ({ value, ...c })) }];
  }
  get worn() { return FRAMES[this.engine.params.glasses?.style] ? this.engine.params.glasses.style : null; }
  /** Everything done at once, for whoever waits for a finished picture. */
  ready() { this.sure = true; this._fit(true); return Promise.resolve(); }
  /** Starts compiling the shaders; the settings panel calls this when its glasses come into view. Until they are done nothing is drawn, so the picture never stops for them. */
  warm() { this.mats ||= createGlass(this.engine, this); }
  update(engine, dt) {
    const P = engine.params.glasses, L = engine.params.layers.cloth, H = engine.human; if (!this.worn) { this.shown = 0; this.key = ''; this.job = null; this.last = 0; return; }
    // in the build-up they arrive with the clothes: they come in from the front and settle on the nose
    const there = L < 3 ? L < H.eyes[0][1] + .03 : L < 4 ? L < 3.5 : L < 8 && L > 6, all = L < -5; this.warm(); this._fit(false, !there); if (!this.frame || !this.key || !(this.sure ||= this.mats.compiled())) { this.shown = 0; return; } this.come = !there ? 0 : all && this.was !== false ? 1 : min(1, (this.come || 0) + dt / 1.1); this.was = this.come >= 1 ? true : there ? this.was && all : false; const e = this.come * this.come * (3 - 2 * this.come); this.shown = there ? clamp(e * 1.5) : 0;
    const want = this._pressed(), p = this.press = engine.photo || !(dt > 0) ? want : (this.press || 0) + (want - (this.press || 0)) * (1 - Math.exp(-dt * 22)), y = p * .5 / 1e3 + (1 - e) * .012, z = p / 1e3 + (1 - e) * .055, old = this.at || [y, z]; this.at = [y, z]; const move = (J, [a, b], o) => { o.set(J); for (let i = 0; i < 3; i++) o[12 + i] += J[4 + i] * a + J[8 + i] * b; }; this.old = old; this.move = move;
  }
  uniforms() { const H = this.engine.human; this.move(H.head, this.at, this.M); this.move(H.prevHead, this.engine.photo ? this.at : this.old, this.MP); const h = H.head; return { uM: this.M, uMP: this.MP, uFace: [h[8], h[9], h[10]], uSkin: this.engine.skin?.look?.mean || [.36, .22, .16], uShow: this.shown, ...this.look }; }
  /** Fits a pair in steps, a quarter of the frame time at most (6 ms when it runs smoothly); until the new one is done the old one stays on. all: do not stop before it is right; hidden: nobody sees them yet, so wait until the head has stopped changing. */
  _fit(all, hidden) {
    const E = this.engine, H = E.human, P = E.params.glasses, style = this.worn; if (!style || E.photo) return; if (H.dirtyShape) H.shape(); const now = performance.now(), end = now + clamp((now - (this.last || now)) * .25, 6, 80); this.last = now; do {
      const color = COLORS[P.color] ? P.color : 'black', wire = isWire(style, color), o = { style, wire, clear: COLORS[color].pattern === 3, size: clamp(+P.size || 1, .8, 1.25), height: clamp(+P.height || 0, -10, 4), lashes: clamp(+(E.params.lashes?.length ?? 1), 0, 1.6) }, key = [...Object.values(o), H.shapeVersion].join(), look = [color, P.tint, P.tintColor, wire].join();
      const dress = () => { if (look !== this.lookKey) { this.lookKey = look; this.look = lookOf({ color: COLORS[color], coated: wire, tint: +P.tint || 0, tintColor: TINTS[P.tintColor] || TINTS.grey }); } }; if (key === this.key) dress();
      if (!this.job) { if (key === this.key) return; if (hidden && !all) { if (key !== this.next) { this.next = key; this.since = now; } if (E.hair?.hold || now - this.since < 300) return; } this.job = this._steps(o, key, dress); }
      if (this.job.next().done) this.job = null;
    } while (all || performance.now() < end);
  }
  *_steps(o, key, dress) {
    const E = this.engine, H = E.human, parts = this.parts ||= headParts(H.template, Uint32Array.from(H.a.idx_skinHead, r => H.a.rGeo[r]), H.a.region, H.meta.eyes);
    try { if (this.shape !== H.shapeVersion || !this.head) { yield; this.shape = H.shapeVersion; this.head = yield* measuring(H.rest, H.eyes, parts); yield; } const g = yield* fitting(this.head, o); this.frame = this._upload(this.frame, g.frame); this.lens = this._upload(this.lens, g.lens); this.info = g.info; this.clear = o.clear; this.watch = null; this.key = key; dress(); yield; const w = g.wall(); yield; this._watch(w); } catch (e) { console.warn('glasses: ' + (e.stack || e)); this.frame = null; this.key = key; }
  }
  _upload(o, m) {
    const gl = this.engine.gl; if (!o) { o = { vao: gl.createVertexArray(), vb: gl.createBuffer(), eb: gl.createBuffer() }; gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.vb); for (const [l, n, a] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, a); } gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.eb); }
    gl.bindVertexArray(o.vao); gl.bindBuffer(gl.ARRAY_BUFFER, o.vb); gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.DYNAMIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.DYNAMIC_DRAW); gl.bindVertexArray(null); o.count = m.index.length; return o;
  }
  /** Skin that expressions move against the glasses: brows and cheeks near the rims, and the sides of the nose that carry them. */
  _watch(wall) {
    const { human: H } = this.engine, { rest, a } = H, o = this.head.o, V = this.front ||= [...new Set(this.parts.front)].filter(i => i < H.nMove && a.region[i * 8 + 3] < 40), W = [], at = new Map(), seat = this.info.pads, near = [0, 0]; for (const v of V) { const x = (rest[v * 3] - o[0]) * 1e3, y = (rest[v * 3 + 1] - o[1]) * 1e3, z = (rest[v * 3 + 2] - o[2]) * 1e3, pad = seat.findIndex(p => hypot(p[0] - x, p[1] - y, p[2] - z) < 5); let g = 99; if (pad < 0) { if (abs(x) < (y < -23 ? 21 : 14) && y < 3) continue; /* the wings of the nose pass below the rims */ for (const [i, j] of [[0, 0], [5, 0], [-5, 0], [0, 6], [0, -5]]) g = min(g, wall(x + i, y + j)); if (g - z > 9) continue; g = max(0, z + .5 - wall(x, y)); } else near[pad]++; at.set(v, W.length); W.push([x, y, z, g, pad]); }
    this.wall = wall; this.watch = W; this.near = near; this.seen = [...at.keys()]; this.mixed = null; this.moves = H.meta.expressions.map((_, s) => { const m = []; for (let k = a.exprOff[s]; k < a.exprOff[s + 1]; k++) { const i = at.get(a.exprIdx[k]); if (i !== undefined) m.push(i, a.exprDelta[k * 3] * 1e3, a.exprDelta[k * 3 + 1] * 1e3, a.exprDelta[k * 3 + 2] * 1e3); } return m; });
  }
  /** How many millimetres raised cheeks, lowered brows or a wrinkled nose push the glasses forward just now. */
  _pressed() {
    const W = this.watch, E = this.engine.human.expr; if (!W?.length) return this.press || 0; const X = this.x?.length === W.length * 3 ? this.x.fill(0) : this.x = new Float32Array(W.length * 3); let any = false; this.moves.forEach((m, s) => { const w = E[s]; if (abs(w) < .01 || !m.length) return; any = true; for (let k = 0; k < m.length; k += 4) { const i = m[k] * 3; X[i] += w * m[k + 1]; X[i + 1] += w * m[k + 2]; X[i + 2] += w * m[k + 3]; } }); if (!any) return 0;
    const mix = this.engine.human.flesh?.mixes; if (mix?.list.length) { if (this.mixed !== mix.list) { this.mixed = mix.list; this.track = mix.track(this.seen); } mix.add(this.track, E, X); } // shapes of several controls together (core/flesh.js)
    const seat = [0, 0]; W.forEach((w, i) => { if (w[4] >= 0) seat[w[4]] += (X[i * 3 + 2] * .8 + X[i * 3 + 1] * .35) / this.near[w[4]]; }); const lift = max(0, (seat[0] + seat[1]) / 2); let p = lift < 1 ? lift : 1 + 2 * (1 - Math.exp((1 - lift) / 2)); /* a wrinkled nose is soft and gives way under the pads, cheeks and brows do not */ for (let k = 0; k < 2; k++) for (let i = 0; i < W.length; i++) { const w = W[i]; if (w[4] >= 0) continue; const n = w[2] + X[i * 3 + 2] + .5 - w[3] - this.wall(w[0] + X[i * 3], w[1] + X[i * 3 + 1] - p * .5); if (n > p) p = n; } return min(p, 6);
  }
}
