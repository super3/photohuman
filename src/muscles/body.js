// The anatomy of whoever is on screen, on the graphics chip: fitted in a worker (or on the page in short slices), posed once per frame by the joints of the body.
// One pass writes place and normal of every vertex into textures; whatever is drawn of it reads them there by the number of the vertex. Two sets in turn, so last frame's places give the motion.
import { Program, texture, target, fullscreen, FULL_VS, freeTex, freeTarget, download } from '../core/gl.js';
import { BONES } from '../core/human.js';
import { startWorker } from '../photo/worker.js';
import { fetchAnatomy, decode, Fit, plain, state, stiff, STIFF, forChip, places, rangesOf, ROW as W } from './anatomy.js';
const SEAT = { muscles: .2, bones: .8 }; // how exactly the upper arm bone sits in its socket, see stiff()
const NONE = new Float32Array(100);
/* the normal comes packed into the fourth number of the place: 12 bits each way */
const FS = BONES + `uniform sampler2D tRest,tWgt,tDir;uniform highp usampler2D tIdx,tFlesh;uniform mat4 uStiff[${STIFF.length}];uniform vec4 uLift[25];layout(location=0) out vec4 o;layout(location=1) out vec4 n;
vec2 enc(vec3 v){v/=abs(v.x)+abs(v.y)+abs(v.z);return v.z>=0.?v.xy:(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.);}
vec3 dec(vec2 e){vec3 v=vec3(e,1.-abs(e.x)-abs(e.y));if(v.z<0.)v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.);return normalize(v);}
mat4 bone(uint i){return i<70u?uJ[i]:uStiff[i-70u];}
void main(){ivec2 t=ivec2(gl_FragCoord.xy);vec4 r=texelFetch(tRest,t,0),w=texelFetch(tWgt,t,0);uvec4 i=texelFetch(tIdx,t,0);uint q=uint(r.w);vec3 N=dec(vec2(q&4095u,q>>12)/4095.*2.-1.);uvec4 f=texelFetch(tFlesh,t,0);r.xyz+=N*(uLift[f.x>>2][f.x&3u]*float(f.y)+uLift[f.z>>2][f.z&3u]*float(f.w)); /* a muscle that works gets thicker */
 mat4 M=bone(i.x)*w.x;for(int k=1;k<4;k++)if(w[k]>0.)M+=bone(i[k])*w[k];
 mat3 R=mat3(M);o=vec4((M*vec4(r.xyz,1.)).xyz,1.);n=vec4(enc(R*N),enc(R*dec(texelFetch(tDir,t,0).xy*255./127.-1.)));}`;

export class Body {
  constructor(engine) { this.e = engine; this.gl = engine.gl; this.h = engine.human; this.pass = new Program(this.gl, 'muscles pose', FULL_VS, FS); this.seen = -1; this.flip = 0; this.fresh = true; this.stiff = new Float32Array(STIFF.length * 16); }
  // ---- loading and fitting ----
  /** Resolves when bones and muscles of the present person are on the graphics chip. */
  async ready() { while (this.seen !== this.h.shapeVersion || this.h.dirtyShape || this.h.flesh && !this.thick || !this.set) await (this.job ||= this._fit().finally(() => { this.job = null; })); }
  async _fit() {
    const H = this.h; await (this.first ||= this._start().catch(e => { this.first = null; throw e; })); if (H.dirtyShape) H.shape();
    if (this.seen !== H.shapeVersion) {
      const v = H.shapeVersion, s = state(H); let r; if (this.w) try { r = await this._ask({ id: v, state: s }); } catch (e) { if (e.missing) throw e; await this._local(e); }
      if (!r) { await this._slices(this.fit.run(s)); r = { rest: this.fit.an.rest, places: places(this.fit.an) }; } this.an.rest = r.rest; this.places = r.places; this.seen = v; if (this.set) this._place();
    }
    if (H.flesh && !this.thick) { const d = H.flesh.data; this.thick = this.w ? (await this._ask({ swell: { g: d.g, l: d.l } })).swell : await this._slices(this.fit.swell(d)); if (this.set) this._swell(); }
    if (!this.set) await this._make();
  }
  async _start() {
    try { const w = this.w = startWorker(new URL('./fit.worker.js', import.meta.url).href); await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('no answer')), 15000); w.onerror = e => no(new Error(e.message || 'blocked')); w.onmessage = () => { clearTimeout(t); ok(); }; }); this.an = (await this._ask({ base: new URL(this.e.base + 'anatomy/', location.href).href, mesh: plain(this.h) })).an; }
    catch (e) { if (e.missing) throw e; await this._local(e); }
  }
  _ask(m) { return new Promise((ok, no) => { const w = this.w; w.onerror = e => no(new Error(e.message || 'worker stopped')); w.onmessage = ({ data }) => data.error ? no(Object.assign(new Error(data.error), { missing: data.missing })) : ok(data); w.postMessage(m); }); }
  /** Workers blocked: the same on the page, in slices of 12 ms. */
  async _local(e) { this.w?.terminate(); this.w = null; console.info('muscles: on the page, ' + String(e.message).split('\n')[0]); const [meta, bytes] = await fetchAnatomy(this.e.base + 'anatomy/', download), an = await this._slices(decode(meta, bytes)); this.fit = new Fit(plain(this.h), an); await this._slices(this.fit.bind()); this.an = forChip(an); }
  async _slices(it) { let t = performance.now(), s; while (!(s = it.next()).done) if (performance.now() - t > 12) { await new Promise(r => setTimeout(r, 4)); t = performance.now(); } return s.value; }
  // ---- on the graphics chip ----
  async _make() {
    let t = performance.now(); const { gl, an } = this, h = this.rows = Math.ceil(an.n / W), bufs = this.bufs = [], tex = async (k, fmt, d) => { this[k] = texture(gl, W, h, fmt, d); if (performance.now() - t > 6) { await new Promise(r => setTimeout(r)); t = performance.now(); } /* the picture goes on in between */ }, buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); bufs.push(b); };
    await tex('tIdx', 'RGBA8UI', an.idx); await tex('tWgt', 'RGBA8', an.wgt); await tex('tDir', 'RG8', an.dir); await tex('tRest', 'RGBA32F', this.places); await tex('tFlesh', 'RGBA8UI', new Uint8Array(W * h * 4)); if (this.thick) this._swell(); this.rt = [0, 1].map(() => target(gl, W, h, ['RGBA32F', 'RGBA16F']));
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); buf(gl.ARRAY_BUFFER, an.look); for (const [l, n, t, o] of [[0, 2, 'SHORT', 0], [1, 4, 'UNSIGNED_BYTE', 4], [2, 4, 'UNSIGNED_BYTE', 8]]) { gl.enableVertexAttribArray(l); l === 2 ? gl.vertexAttribIPointer(l, n, gl[t], 12, o) : gl.vertexAttribPointer(l, n, gl[t], l === 1, 12, o); }
    buf(gl.ELEMENT_ARRAY_BUFFER, an.tri); gl.bindVertexArray(null); this.set = this.fresh = true;
  }
  /** Somebody has moved for the first time: how muscles get thicker. */
  _swell() { const { gl } = this, d = new Uint8Array(W * this.rows * 4); d.set(this.thick); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tFlesh.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, this.rows, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, d); }
  /** A new shape. */
  _place() { const { gl } = this; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, this.rows, gl.RGBA, gl.FLOAT, this.places); }
  /** Once per frame, when the body stands in its new pose. */
  pose(view) {
    if (!this.set) return; const { gl, h } = this; if (!this.job && (this.seen !== h.shapeVersion || h.flesh && !this.thick)) this.ready().catch(e => { console.warn('muscles: ' + (e.message || e)); this.seen = h.shapeVersion; this.thick ||= new Uint8Array(0); }); // the person or a slider has changed: it follows as fast as the worker can
    stiff(h, this.an, SEAT[view] ?? .2, this.stiff); const U = { tRest: this.tRest, tIdx: this.tIdx, tWgt: this.tWgt, tDir: this.tDir, uStiff: this.stiff, tFlesh: this.tFlesh, uLift: h.flesh?.U?.uLift || NONE }; this.flip ^= 1; fullscreen(gl, this.pass, this.rt[this.flip], U); if (this.fresh) fullscreen(gl, this.pass, this.rt[this.flip ^ 1], U); this.fresh = false;
  }
  get textures() { const a = this.rt[this.flip], b = this.rt[this.flip ^ 1]; return { tAPos: a.tex[0], tANrm: a.tex[1], tAPrev: b.tex[0] }; }
  /** Draws layers of it: 'top', 'deep', 'bone', 'kept' (bones of head, hands and feet) and 'join' (those of them that show where the skin that stays fades out). */
  draw(layers) { const gl = this.gl; gl.bindVertexArray(this.vao); for (const l of layers) for (const [first, n] of rangesOf(this.an, l)) gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, first * 4); gl.bindVertexArray(null); }
  /** Gives the graphics memory back; the fitted numbers stay, so the next look does not load or fit again. */
  free() { if (!this.set || this.job) return; const { gl } = this; for (const k of ['tIdx', 'tWgt', 'tDir', 'tRest', 'tFlesh']) { freeTex(gl, this[k]); this[k] = null; } this.rt.forEach(t => freeTarget(gl, t)); this.bufs.forEach(b => gl.deleteBuffer(b)); gl.deleteVertexArray(this.vao); this.set = false; }
}
