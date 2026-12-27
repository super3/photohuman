// The two views of what lies under the skin: brings anatomy and materials together, changes from one view to the next, and gives the plain dark floor.
import { Program, FULL_VS, fullscreen, target } from '../core/gl.js';
import { COMPOSITE } from '../core/post.glsl.js';
import { Body } from './body.js';
import { createMuscles, toned } from '../materials/muscle.js';
const FADE = .2, FREE = 60e3, FLOOR = toned('#19191c'), LINE = toned('#303034');   // seconds | ms until the graphics memory is given back | our own dark grey
/* what is still to be seen of the last view, as a different grain of pixels in every frame */
const FS = `uniform sampler2D tOld,tOldV;uniform float uT;layout(location=0) out vec4 o;layout(location=1) out vec4 oV;void main(){ivec2 q=ivec2(gl_FragCoord.xy);if(ign(gl_FragCoord.xy,uTime.z)<uT)discard;o=texelFetch(tOld,q,0);oV=texelFetch(tOldV,q,0);}`;
export class Look {
  constructor(engine, muscles) {
    this.e = engine; this.view = 'skin'; this.from = null; this.t = 1; this.grid = [0, 0, 0, 0]; this.done = false; this.muscles = muscles; this.body = new Body(engine); const M = createMuscles(engine, this); this.mats = M.mats; this.bare = Object.create(engine.human, { nGeo: { get: () => engine.human.nBody }, extras: { value: [] } }); // the body without clothes and shoes, for the floor
    this.floor = new Program(engine.gl, 'muscles floor', FULL_VS, engine.prefix + COMPOSITE, { STAGE: 1 }); this.mix = new Program(engine.gl, 'muscles fade', FULL_VS, engine.prefix + FS); this.programs = [...M.programs, this.floor, this.mix, this.body.pass];
  }
  get effort() { return this.muscles.effort; }
  /** The lowest two steps of quality do without the muscles that lie under other muscles. */
  get weak() { return this.e.params.hairSamples < 4; }
  /** Resolves when the next frame can show it without waiting. */
  async ready() {
    await this.body.ready(); if (this.done) return; const gl = this.e.gl, X = gl.getExtension('KHR_parallel_shader_compile'), nap = ms => new Promise(r => setTimeout(r, ms)); let t = performance.now();
    for (const p of this.programs) { while (X && !gl.getProgramParameter(p.p, X.COMPLETION_STATUS_KHR)) { if (gl.isContextLost()) throw new Error('graphics context lost'); await nap(20); } p.finish(); if (performance.now() - t > 8) { await nap(0); t = performance.now(); } } this.done = true; // the picture goes on in between
  }
  show(view, now) {
    const { e } = this, from = this.view; if (view === from) return; clearTimeout(this.timer); if (!e.inside) { this.mats.forEach(m => e.addMaterial(m)); e.inside = this; this.body.fresh = true; this.was = null; } this.view = e.view = view; if (e.frameNo) this.body.pose(view === 'skin' ? from : view);
    if (now || e.photo || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { this.from = null; e.reset = true; } else { this.from = from; this.t = 0; } if (view === 'skin') this.timer = setTimeout(() => this.body.free(), FREE);
  }
  /** After the last frame that needs any of it: from here on every frame is what it was before the first look. */
  leave() { this.from = null; this.e.inside = null; this.mats.forEach(m => this.e.removeMaterial(m)); }
  /** Once per frame, when the body stands in its new pose. */
  follow(dt) {
    if (this.view === 'skin' && !this.from) return this.leave(); this.dt = dt; const [x, z] = this.e.motion?.place || [0, 0], w = this.was || [x, z]; this.grid = [x, z, x - w[0], z - w[1]]; this.was = [x, z]; this.body.pose(this.view === 'skin' ? this.from : this.view);
  }
  /** What the last pass draws behind the person: lines one metre apart that stay where they are while she walks on. */
  stage() { const k = 1 / Math.max(.05, this.e.params.exposure); return { prog: this.floor, uniforms: { uBg: [...FLOOR.map(x => x * k), 0], uLine: LINE.map(x => x * k), uGrid: this.grid } }; }
  get fading() { return !!this.from; }
  /** Draws a frame of the change: both views, the old one in fewer and fewer pixels. */
  fade(w, h) {
    const { e } = this, to = this.view, first = !this.t; if ((this.t += this.dt / FADE) >= 1) { this.from = null; if (first) e.reset = true; return e._scene(w, h, null); }
    const gl = e.gl, R = e.rt; e.view = this.from; e._scene(w, h, null); const old = R.c; R.c = R.old || target(gl, w, h, ['RGBA16F', 'RGBA16F'], { filter: 'linear' }); R.old = old; e.view = to; e._scene(w, h, null); fullscreen(gl, this.mix, R.c, { tOld: old.tex[0], tOldV: old.tex[1], uT: this.t * this.t * (3 - 2 * this.t) });
  }
}
