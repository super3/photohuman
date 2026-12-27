// Loads assets/human.*, applies person, sliders and expressions on the CPU, skins and computes normals on the GPU.
// Every deformed vertex (body and garments) ends up in posTex / nrmTex; all materials fetch from there by geometry index.
import { Program, texture, target, fullscreen, FULL_VS, download } from './gl.js';
import { mul, rotAbout, ident, xform } from './math.js';
import { Legs, split, NAMES as LEGS, PARENTS, COUNT } from './legs.js';
import { Skirt } from './skirt.js';
export const W = 512;                       // width of all per-vertex textures; texel of vertex i = (i & 511, i >> 9)
const T = { float32: Float32Array, uint32: Uint32Array, int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array, int8: Int8Array };
export function unpack(meta, buf) {
  const o = {}; for (const [k, a] of Object.entries(meta.arrays)) { const n = a.shape.reduce((x, y) => x * y, 1), r = new T[a.dtype](buf, a.off, n); if (a.scale) { const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = r[i] * a.scale; o[k] = f; } else o[k] = r; } return o;
}
/** The feet stay where they stand while the hips sway in breathing and shifting weight (uSway, on top of the pose); what lies between goes along the more, the higher it is. y: height at rest, i and w: joints and weights, M: their matrix. Gives what to add to it. */
export const STAND = `uniform mat4 uJ[${COUNT}],uSway; uniform vec2 uLegs; mat4 stand(float y,uvec4 i,vec4 w,mat4 M){return clamp((y-uLegs.x)*uLegs.y,0.,1.)*dot(w,vec4(greaterThan(i,uvec4(15))))*((uSway-mat4(1.))*M);}\n`;
const FS_SKIN = `uniform sampler2D tRest,tWgt; uniform usampler2D tIdx; uniform vec3 uHand; out vec4 o; ${STAND}
#ifdef CLOTH
uniform usampler2D tCarry; uniform sampler2D tOff; uniform vec3 uCarry;   /* a top that moves: see src/cloth/sheet.js */
vec3 moved(ivec2 t){ vec3 d=vec3(0); for(int k=0;k<3;k++){ uvec4 c=texelFetch(tCarry,ivec2(t.x,t.y-int(uCarry.x)+k*int(uCarry.y)),0); for(int j=0;j<4;j++) d+=float(c[j]>>12)/1048575.*texelFetch(tOff,ivec2(int(c[j]&63u),int((c[j]&4095u)>>6)),0).xyz; } return d*uCarry.z; }
#endif
void main(){ ivec2 t=ivec2(gl_FragCoord.xy); vec4 r=texelFetch(tRest,t,0),p=vec4(r.xyz,1.); if(r.w>0.){ uint b=uint(r.w+.5); p.xyz+=(vec3(b&255u,(b>>8)&255u,b>>16)-128.)*uHand.z*(r.x>0.?uHand.x:uHand.y); } /* closing fingers */
 uvec4 i=texelFetch(tIdx,t,0); vec4 w=texelFetch(tWgt,t,0); w/=max(w.x+w.y+w.z+w.w,1e-4);
 mat4 M=uJ[i.x]*w.x+uJ[i.y]*w.y+uJ[i.z]*w.z+uJ[i.w]*w.w; o=vec4(((M+stand(r.y,i,w,M))*p).xyz,1.);
#ifdef CLOTH
 o.xyz+=moved(t);
#endif
}`;
const FS_NRM = `uniform sampler2D tPos; uniform usampler2D tRing; out vec4 o;
vec3 g(uint i){ return texelFetch(tPos,ivec2(int(i&511u),int(i>>9)),0).xyz; }
void main(){ ivec2 t=ivec2(gl_FragCoord.xy); vec3 p=texelFetch(tPos,t,0).xyz; uvec4 r=texelFetch(tRing,t,0); vec3 q[8];
 for(int k=0;k<4;k++){ q[2*k]=g(r[k]&65535u)-p; q[2*k+1]=g(r[k]>>16)-p; }
 vec3 n=vec3(0); for(int k=0;k<8;k++) n+=cross(q[k],q[(k+1)&7]); float l=length(n); o=vec4(l>0.?n/l:vec3(0,0,1),l); }`;

export class Human {
  constructor(gl, base) { this.gl = gl; this.url = base; }
  async load(onProgress) {
    const gl = this.gl, m = this.meta = await download(this.url + 'human.json', r => r.json()); m.joints = [...m.joints, ...LEGS]; m.parents = [...m.parents, ...PARENTS];
    const buf = await fetchBytes(this.url + 'human.bin', onProgress); const a = this.a = unpack(m, buf);
    this.nBody = this.nGeo = m.nGeo; this.nMove = m.nMove; this.nHead = m.nHead;
    this.template = a.base; this.templateJoints = a.joints;
    this.personBase = a.base.slice(); this.personJoints = a.joints.slice(); this.personEyes = m.eyes.map(e => e.slice());
    this.sliders = { face: Object.fromEntries(m.faceSliders.map(n => [n, 0])), body: Object.fromEntries(m.bodySliders.map(n => [n, 0])) };
    this.expr = new Float32Array(68); this.exprIndex = Object.fromEntries(m.expressions.map((n, i) => [n, i])); this.jointIndex = Object.fromEntries(m.joints.map((n, i) => [n, i]));
    this.pose = new Float32Array(48);        // axis-angle per joint, in rest (world-aligned) axes
    this.root = [0, 0, 0]; this.fingers = new Float32Array(2);   // extra closing of the left and right hand, -1 open … 0 at ease … 1 half shut
    this.extras = [];                        // garments, see addGeometry
    this.capacity = W * 256;
    this.rest = new Float32Array(this.capacity * 3); this.cur = new Float32Array(this.capacity * 4); this.joints = new Float32Array(COUNT * 3); this.joints.set(a.joints); this.eyes = m.eyes.map(e => e.slice());
    const mk = (fmt, C, n) => texture(gl, W, 256, fmt, new C(this.capacity * n));
    this.tRest = mk('RGBA32F', Float32Array, 4); this.tIdx = mk('RGBA8UI', Uint8Array, 4); this.tWgt = mk('RGBA8', Uint8Array, 4); this.tRing = mk('RGBA32UI', Uint32Array, 4);
    this.rtPos = [target(gl, W, 256, ['RGBA32F']), target(gl, W, 256, ['RGBA32F'])]; this.rtNrm = target(gl, W, 256, ['RGBA16F']); this.flip = 0;
    this.pSkin = new Program(gl, 'skinning', FULL_VS, FS_SKIN); this.pCloth = new Program(gl, 'skinning of moving cloth', FULL_VS, FS_SKIN, { CLOTH: 1 }); this.cloth = null;   // see src/cloth/cloth.js
    this.pNrm = new Program(gl, 'normals', FULL_VS, FS_NRM);
    const own = split(this.nBody, a.base, a.skinIdx, a.skinWgt, 'skin'); this.boneIdx = own.idx; this.boneWgt = own.wgt; /* with the legs; a.skinIdx keeps the model's own joints, by which others tell arms from trunk */ this._static(0, this.nGeo, own.idx, own.wgt, a.ring);
    if (a.curlIdx) { const c = a.curlDelta, k = m.arrays.curlDelta.scale; this.curlScale = k; for (let i = 0; i < a.curlIdx.length; i++) { const q = o => Math.round(c[i * 3 + o] / k) + 128; this.cur[a.curlIdx[i] * 4 + 3] = q(0) + 256 * q(1) + 65536 * q(2); } }   // three bytes in the spare channel of the rest texture
    this.J = Array.from({ length: COUNT }, ident); this.Jflat = new Float32Array(COUNT * 16); this.Jlast = new Float32Array(COUNT * 16); this.sway = ident(); this.swayLast = ident(); this.legs = new Legs(this); this.skirt = new Skirt(this); this.head = ident(); this.prevHead = ident();
    this._vao(); this.dirtyShape = true; this.first = true;
  }
  /** Uploads skinning and, if given, ring data for vertices [off, off+n). */
  _static(off, n, idx, wgt, ring) {
    const gl = this.gl; const up = (t, fmt, type, src, C) => { const y0 = off >> 9, y1 = (off + n - 1) >> 9; const key = '_s' + fmt + type; const full = this[key] ||= new C(this.capacity * 4); full.set(src, off * 4); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, W, y1 - y0 + 1, gl[fmt], gl[type], full.subarray(y0 * W * 4, (y1 + 1) * W * 4)); };
    gl.activeTexture(gl.TEXTURE0); up(this.tIdx, 'RGBA_INTEGER', 'UNSIGNED_BYTE', idx, Uint8Array); up(this.tWgt, 'RGBA', 'UNSIGNED_BYTE', wgt, Uint8Array); if (!ring) return;
    const r = new Uint32Array(n * 4); for (let i = 0; i < n * 4; i++) r[i] = ((ring[2 * i] + (this._ringBase | 0)) | ((ring[2 * i + 1] + (this._ringBase | 0)) << 16)) >>> 0;
    up(this.tRing, 'RGBA_INTEGER', 'UNSIGNED_INT', r, Uint32Array);
  }
  _vao() {
    const gl = this.gl, a = this.a; const buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); buf(gl.ARRAY_BUFFER, Uint32Array.from(a.rGeo)); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0);
    buf(gl.ARRAY_BUFFER, a.rUV); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    const all = [], R = this.range = {}; let o = 0; for (const m of this.meta.materials) { const x = a['idx_' + m]; R[m] = { off: o * 4, count: x.length }; all.push(x); o += x.length; }
    const E = new Uint32Array(o); o = 0; for (const x of all) { E.set(x, o); o += x.length; } buf(gl.ELEMENT_ARRAY_BUFFER, E); gl.bindVertexArray(null);
    this.lineVao = gl.createVertexArray(); gl.bindVertexArray(this.lineVao); buf(gl.ARRAY_BUFFER, Uint32Array.from(a.lines)); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0); this.nLines = a.lines.length; gl.bindVertexArray(null);
  }
  /** Appends a garment. g: {n, base Float32Array(3n) fitted to the template, skinIdx, skinWgt (4n), ring (8n, local indices), bindIdx Uint16(4n) body vertices, bindWgt Float32(4n)}. Returns its first geometry index. */
  addGeometry(g) {
    if (this.a.oldBase && !(g.meta?.stance >= this.meta.stance)) g.standing ||= this._restand(g); const off = this.nGeo; if (off + g.n > 65536) throw new Error('vertex budget exceeded'); this._ringBase = off; if (!g.boneIdx) { const b = split(g.n, g.base, g.skinIdx, g.skinWgt, g.def?.kind || 'top', g.def?.dress); g.boneIdx = b.idx; g.boneWgt = b.wgt; } this._static(off, g.n, g.boneIdx, g.boneWgt, g.ring); this._ringBase = 0;
    this.nGeo += g.n; g.base = g.standing || g.base; g.off = off; g.on = true; g.seen = null; this.extras.push(g); /* the garment itself, not a copy: what was worked out for it stays with it when it is put on again */ this.dirtyShape = true; return off;
  }
  /** Moves a garment that was made on an earlier stance to the present one: every vertex turns and travels with the skin it is bound to, then neighbours even out. `turn` (half the way from a woman's to a man's drape) takes in how the figure slider moves the skin now. */
  _restand({ n, base, ring, bindIdx, bindWgt, turn }) {
    const { oldBase: P, oldTurn: Q, oldFigure: F, bodyDelta: G } = this.a, N = this.template, fig = this.meta.bodySliders.indexOf('figure') * this.nBody * 3;
    const soft = d => { let e = new Float32Array(n * 3); for (let k = 0; k < 24; k++) { for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) { let a = 0; for (let r = 0; r < 8; r++) a += d[ring[i * 8 + r] * 3 + q]; e[i * 3 + q] = (d[i * 3 + q] + a / 8) / 2; } [d, e] = [e, d]; } return d; };
    if (turn && F) { const t = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const w = bindWgt[i * 4 + c], b = bindIdx[i * 4 + c] * 3; if (w) for (let k = 0; k < 3; k++) t[i * 3 + k] += w * (G[fig + b + k] - F[b + k]); } soft(t).forEach((x, i) => turn[i] += x); }
    let d = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) {
      const w = bindWgt[i * 4 + c]; if (!w) continue; const b = bindIdx[i * 4 + c] * 3, x = Q[b], y = Q[b + 1], z = Q[b + 2], s = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)), u = base[i * 3] - P[b], v = base[i * 3 + 1] - P[b + 1], t = base[i * 3 + 2] - P[b + 2];
      const cx = y * t - z * v + s * u, cy = z * u - x * t + s * v, cz = x * v - y * u + s * t; d[i * 3] += w * (N[b] - P[b] + 2 * (y * cz - z * cy)); d[i * 3 + 1] += w * (N[b + 1] - P[b + 1] + 2 * (z * cx - x * cz)); d[i * 3 + 2] += w * (N[b + 2] - P[b + 2] + 2 * (x * cy - y * cx));
    }
    d = soft(d); return base.map((x, i) => x + d[i]);
  }
  /** Removes every garment (then add the new set). */
  clearGeometry() { this.nGeo = this.nBody; this.extras = []; this.dirtyShape = true; }
  /** Hides body skin under clothes: mask has one byte per body vertex; a triangle disappears when all three corners are set. null shows everything. */
  setHidden(mask) {
    const gl = this.gl, x = this.a.idx_skinBody, g = this.a.rGeo, R = this.range.skinBody; let n = 0; const o = new Uint32Array(x.length); for (let i = 0; i < x.length; i += 3) if (!mask || !(mask[g[x[i]]] && mask[g[x[i + 1]]] && mask[g[x[i + 2]]])) { o[n++] = x[i]; o[n++] = x[i + 1]; o[n++] = x[i + 2]; }
    gl.bindVertexArray(this.vao); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, R.off, o.subarray(0, n)); gl.bindVertexArray(null); R.count = n;
  }
  setPerson(p) { this.local = !!p.local; this.personBase = p.base; this.personJoints = p.joints; this.personEyes = p.eyes; this.dirtyShape = true; }
  setFace(n, v) { this.sliders.face[n] = v; this.dirtyShape = true; } setBody(n, v) { this.sliders.body[n] = v; this.dirtyShape = true; }
  /** How much of a body shape a slider asks for: some reach further upwards (meta.bodyGain), e.g. people get heavier by more than they get thinner. */
  amount(n) {
    const v = this.sliders.body[n], b = this.sliders.body.bust ?? 0;
    // the bust's height and firmness are relative to its size: at the smallest size they fade out, so a flat chest is not pulled into a hollow
    const k = n === 'bustHeight' || n === 'bustFirm' ? Math.max(0, Math.min(1, 1 + b)) : 1;
    return v * k * (v > 0 ? this.meta.bodyGain?.[n] || 1 : 1);
  }
  /** Shapes that only several sliders together ask for (meta.bodyMix, made by tools/bodymix.py), e.g. a man's chest and what weight and muscle do to it: how much of each. None of them reaches the head or the feet. */
  mixed() { return (this.meta.bodyMix || []).map(({ of }) => Object.entries(of).reduce((p, [n, sign]) => p * Math.max(0, sign * this.amount(n)), 1)); }
  // ---------- height ----------
  /** Standing height in metres, without shoes, for the current person and sliders. */
  stature() {
    const { a, nHead, nBody } = this, D = this.meta, S = this.sliders, T = this.template; if (!this._ends) { let t = 0; const top = [], sole = [], H = a.idx_skinHead, B = a.idx_skinBody, G = a.rGeo; for (const i of H) t = Math.max(t, T[G[i] * 3 + 1]); for (const i of new Set(H)) if (T[G[i] * 3 + 1] > t - .03) top.push(G[i]); for (const i of new Set(B)) if (T[G[i] * 3 + 1] < .004) sole.push(G[i]); this._ends = [top, sole]; }
    const y = v => { let s = this.personBase[v * 3 + 1]; if (v < nHead) D.faceSliders.forEach((n, k) => { const w = S.face[n]; if (w) s += w * a.faceDelta[(k * nHead + v) * 3 + 1]; }); D.bodySliders.forEach((n, k) => { const w = this.amount(n); if (w) s += w * a.bodyDelta[(k * nBody + v) * 3 + 1]; }); return s; };
    return this._ends[0].reduce((m, v) => Math.max(m, y(v)), -9) - this._ends[1].reduce((m, v) => Math.min(m, y(v)), 9);
  }
  /** Shortest and tallest this person can be, in metres. */
  statureRange() { const S = this.sliders.body, h = S.height, r = [-1, 1].map(v => { S.height = v; return this.stature(); }); S.height = h; return r; }
  /** Moves the height slider so that the person stands this tall; returns the height reached. */
  setStature(metres) { const [a, b] = this.statureRange(); let s = this.stature(); for (let k = 0; k < 3; k++) { this.setBody('height', Math.min(1, Math.max(-1, this.sliders.body.height + (metres - s) / (b - a) * 2))); s = this.stature(); } return s; }
  /** How far the head has travelled from the template's place (metres up): subtract it from rest heights that shaders compare with fixed numbers. */
  get lift() { return this.joints[16] - this.templateJoints[16]; }
  shape() {
    const { a, rest, nBody, nHead } = this, D = this.meta; rest.set(this.personBase); this.joints.set(this.personJoints);
    D.faceSliders.forEach((n, s) => { const w = this.sliders.face[n]; if (!w) return; const o = s * nHead * 3; for (let i = 0; i < nHead * 3; i++) rest[i] += w * a.faceDelta[o + i]; });
    const eyeMove = [[0, 0, 0], [0, 0, 0]]; const ev = [this._eyeVerts(0), this._eyeVerts(1)];
    D.bodySliders.forEach((n, s) => { const w = this.amount(n); if (!w) return; const o = s * nBody * 3; for (let i = 0; i < nBody * 3; i++) rest[i] += w * a.bodyDelta[o + i]; for (let j = 0; j < 48; j++) this.joints[j] += w * a.bodyJoint[s * 48 + j]; });
    const mix = this.mixed(), add = skin => mix.forEach((w, s) => { if (!w || !!D.bodyMix[s].skin !== skin) return; const I = a.mixIdx, M = a.mixDelta, o = s * I.length; for (let i = 0; i < I.length; i++) rest[I[i] * 3 + 2] += w * M[o + i]; }); add(false);
    for (let e = 0; e < 2; e++) { const c = eyeMove[e]; for (const v of ev[e]) for (let k = 0; k < 3; k++) c[k] += (rest[v * 3 + k] - this.personBase[v * 3 + k]) / ev[e].length; this.eyes[e] = [0, 1, 2].map(k => this.personEyes[e][k] + c[k]).concat(this.personEyes[e][3]); const j = 6 + e; for (let k = 0; k < 3; k++) this.joints[j * 3 + k] = this.eyes[e][k]; }
    for (const g of this.extras) {           // garments follow the body's shape change; left alone when nothing they lie on has moved, e.g. while a face slider is dragged
      const U = g.near ||= Uint16Array.from(new Set(g.bindIdx)), seen = g.seen ||= new Float32Array(U.length * 3).fill(9); let far = false; for (let i = 0; i < U.length; i++) for (let k = 0; k < 3; k++) if (Math.abs(rest[U[i] * 3 + k] - seen[i * 3 + k]) > 4e-5) far = true; if (!far) { if (g.still) rest.set(g.still, g.off * 3); continue; } for (let i = 0; i < U.length; i++) for (let k = 0; k < 3; k++) seen[i * 3 + k] = rest[U[i] * 3 + k];
      for (let i = 0; i < g.n; i++) for (let k = 0; k < 3; k++) { let d = 0; for (let c = 0; c < 4; c++) { const b = g.bindIdx[i * 4 + c] * 3 + k; d += g.bindWgt[i * 4 + c] * (rest[b] - this.template[b]); } rest[(g.off + i) * 3 + k] = g.base[i * 3 + k] + d; }
      g.afterShape?.(this, g); if (g.def?.dress) g.still = rest.slice(g.off * 3, (g.off + g.n) * 3); // before skirt.js lays it round the legs
    }
    add(true);                               // the hollow between the breasts and the cleft of the seat: cloth spans them, so the clothes were fitted without them
    for (let i = 0; i < this.nGeo; i++) { this.cur[i * 4] = rest[i * 3]; this.cur[i * 4 + 1] = rest[i * 3 + 1]; this.cur[i * 4 + 2] = rest[i * 3 + 2]; }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); const h = Math.ceil(this.nGeo / W); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, h, gl.RGBA, gl.FLOAT, this.cur.subarray(0, h * W * 4));
    this.legs.measure(); this.dirtyShape = false; this.shapeVersion = (this.shapeVersion | 0) + 1; this._lids();
  }
  _eyeVerts(e) { const k = '_ev' + e; if (this[k]) return this[k]; const m = e ? 'eyeInR' : 'eyeInL', s = new Set(); for (const r of this.a['idx_' + m]) s.add(this.a.rGeo[r]); return this[k] = [...s]; }
  _lids() {                                  // eyelid vertices that must never pass through the eyeball
    const out = [[], []]; for (const [e, n] of [[0, '_l'], [1, '_r']]) { const s = this.exprIndex['eyes_closed' + n], { exprOff: o, exprIdx: x } = this.a; const c = this.eyes[e]; for (let k = o[s]; k < o[s + 1]; k++) { const v = x[k], d = Math.hypot(this.rest[v * 3] - c[0], this.rest[v * 3 + 1] - c[1], this.rest[v * 3 + 2] - c[2]); if (d < c[3] * 1.45 && this.rest[v * 3 + 2] > c[2]) out[e].push(v, Math.max(c[3] * 1.02, Math.min(d, c[3] * 1.06))); } } this.lids = out;
  }
  /** Applies expression weights to the moving vertices and uploads them. */
  _express() {
    const { a, cur, rest, expr } = this, n = this.nMove; for (let i = 0; i < n; i++) { cur[i * 4] = rest[i * 3]; cur[i * 4 + 1] = rest[i * 3 + 1]; cur[i * 4 + 2] = rest[i * 3 + 2]; }
    for (let s = 0; s < 68; s++) { const w = expr[s]; if (Math.abs(w) < 1e-4) continue; for (let k = a.exprOff[s], e = a.exprOff[s + 1]; k < e; k++) { const v = a.exprIdx[k] * 4; cur[v] += w * a.exprDelta[k * 3]; cur[v + 1] += w * a.exprDelta[k * 3 + 1]; cur[v + 2] += w * a.exprDelta[k * 3 + 2]; } }
    for (let e = 0; e < 2; e++) { const c = this.eyes[e], L = this.lids[e]; for (let k = 0; k < L.length; k += 2) { const v = L[k] * 4, r = L[k + 1], x = cur[v] - c[0], y = cur[v + 1] - c[1], z = cur[v + 2] - c[2], d = Math.hypot(x, y, z); if (d < r) { const q = r / d; cur[v] = c[0] + x * q; cur[v + 1] = c[1] + y * q; cur[v + 2] = c[2] + z * q; } } }
    const gl = this.gl, h = Math.ceil(n / W); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, h, gl.RGBA, gl.FLOAT, cur.subarray(0, h * W * 4));
  }
  /** Sends the places at rest of n vertices from `off` on (in `cur`) to the graphics card. */
  uploadRest(off, n) { const gl = this.gl, y = Math.floor(off / W), e = Math.ceil((off + n) / W); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, W, e - y, gl.RGBA, gl.FLOAT, this.cur.subarray(y * W * 4, e * W * 4)); }
  /** What a shader needs to put a point at rest where the skeleton takes it, now or one frame ago. */
  bones(last) { return { uJ: last ? this.Jlast : this.Jflat, uSway: last ? this.swayLast : this.sway, uLegs: [.08, 1 / (this.joints[1] - .08)] }; }
  /** The pose of the hips comes from legs.js; `pose` and `root` of the hips are the small sway on top of it, which does not reach the feet. */
  _rig(trial) {
    const P = this.meta.parents, p = this.joints, G = this.legs; const L = new Float32Array(16); if (!trial) this.prevHead.set(this.head); G.solve(); this.skirt.fit();
    for (let j = 0; j < 16; j++) { if (P[j] < 0) { rotAbout(this.pose.subarray(0, 3), xform(G.base, p), this.sway); for (let k = 0; k < 3; k++) this.sway[12 + k] += this.root[k]; mul(this.sway, G.base, this.J[0]); } else { rotAbout(this.pose.subarray(j * 3, j * 3 + 3), p.subarray(j * 3, j * 3 + 3), L); mul(this.J[P[j]], L, this.J[j]); } this.Jflat.set(this.J[j], j * 16); }
    G.J.forEach((m, k) => { this.J[16 + k].set(m); this.Jflat.set(m, (16 + k) * 16); }); if (!trial) this.head.set(this.J[5]);
  }
  /** Skin or shoes below the knee as they stand now: [x, y, z, 1 left or -1 right]. Without the sway: feet stand still. */
  feet() {
    const out = [], T = this.template, near = (y, x) => y < .45 && Math.abs(x) < .3; const add = (i, x) => { const p = this.posed(i, [0, 0, 0]); p.push(x > 0 ? 1 : -1, i); out.push(p); }; const shoes = this.extras.some(g => g.on !== false && g.def?.kind === 'shoes');
    if (!shoes) for (let i = this.nHead; i < this.nBody; i++) if (near(T[i * 3 + 1], T[i * 3])) add(i, T[i * 3]); for (const g of this.extras) if (g.on !== false && g.def?.kind !== 'top' || g.def?.dress) for (let i = 0; i < g.n; i++) if (near(g.base[i * 3 + 1], g.base[i * 3])) add(g.off + i, g.base[i * 3]); return out;
  }
  /** Where the skeleton takes a geometry vertex now, without expression and moving cloth. */
  posed(i, o = [0, 0, 0]) {
    let I = this.boneIdx, V = this.boneWgt, k = i * 4; if (i >= this.nBody) { const g = this.extras.find(q => i < q.off + q.n); I = g.boneIdx; V = g.boneWgt; k = (i - g.off) * 4; } const r = this.rest, x = r[i * 3], y = r[i * 3 + 1], z = r[i * 3 + 2]; let a = 0, b = 0, c = 0, t = 0, l = 0;
    for (let e = k + 4; k < e; k++) { const w = V[k], m = this.J[I[k]]; if (!w) continue; t += w; if (I[k] > 15) l += w; a += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); b += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); c += w * (m[2] * x + m[6] * y + m[10] * z + m[14]); } a /= t; b /= t; c /= t;
    if (l) { const h = l / t * Math.min(1, Math.max(0, (y - .08) / (this.joints[1] - .08))), q = xform(this.sway, [a, b, c]); a += h * (q[0] - a); b += h * (q[1] - b); c += h * (q[2] - c); } o[0] = a; o[1] = b; o[2] = c; return o;
  }
  /** Call once per frame after changing expr / pose / sliders. dt: seconds since the last call. */
  update(dt = 0) {
    if (this.dirtyShape) this.shape(); this._express(); this.Jlast.set(this.Jflat); this.swayLast.set(this.sway); this._rig(); const gl = this.gl; this.flip ^= 1; const h = Math.ceil(this.nGeo / W), vp = [0, 0, W, h], U = { tRest: this.tRest, tIdx: this.tIdx, tWgt: this.tWgt, ...this.bones(), uHand: [this.fingers[0], this.fingers[1], this.curlScale || 0] };
    fullscreen(gl, this.pSkin, this.rtPos[this.flip], U, vp);
    if (this.first) { fullscreen(gl, this.pSkin, this.rtPos[this.flip ^ 1], U, vp); this.prevHead.set(this.head); this.Jlast.set(this.Jflat); this.swayLast.set(this.sway); this.first = false; }
    const c = this.cloth; if (c) { c.update(dt); c.carry(u => fullscreen(gl, this.pCloth, this.rtPos[this.flip], { ...U, ...u }, [0, c.tCarry.y0, W, c.tCarry.rows])); }
    this.normals(0, h);
  }
  /** Normals of the posed vertices in these rows of the textures. */
  normals(y, rows) { fullscreen(this.gl, this.pNrm, this.rtNrm, { tPos: this.posTex, tRing: this.tRing }, [0, y, W, rows]); }
  get posTex() { return this.rtPos[this.flip].tex[0]; } get prevPosTex() { return this.rtPos[this.flip ^ 1].tex[0]; } get nrmTex() { return this.rtNrm.tex[0]; }
  /** CPU position of a geometry vertex in the rest pose (person + sliders, no expression). */
  restPos(i) { return [this.rest[i * 3], this.rest[i * 3 + 1], this.rest[i * 3 + 2]]; }
}
/** onProgress(bytes so far) starts again from 0 if a try fails. */
export const fetchBytes = (url, onProgress) => download(url, async r => {
  if (!onProgress || !r.body) return r.arrayBuffer();
  const rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress(n); } const o = new Uint8Array(n); n = 0; for (const p of parts) { o.set(p, n); n += p.length; } return o.buffer;
});
