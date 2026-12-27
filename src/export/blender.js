// "Export to Blender": writes the person on screen into one .glb file. Shapes are read back from the graphics chip exactly as they are drawn, colours come out of the app's
// own shaders, drawn once more over the texture instead of the screen. What glTF has no words for (strands of hair, the light of the place, the backdrop, the film curve)
// travels along as raw data under asset.extras.photohuman; tools/blender/photohuman_import.py puts it back together in Blender.
import { Program, texture, freeTex, target, freeTarget, fullscreen, FULL_VS } from '../core/gl.js';
import * as M from '../core/math.js';
import { fetchBytes } from '../core/human.js';
import { Glb } from './glb.js';

const KNOWN = ['skin', 'eyes', 'mouth', 'cloth', 'glasses', 'glasses lens', 'glasses shade', 'earrings', 'hair', 'fuzz']; // surfaces that are taken along; the down on skin and cloth (fuzz) is left out on purpose
const COLS = 1024, breathe = () => new Promise(r => setTimeout(r));
/** Source of a compiled shader without the two lines that Program puts in front. */
const source = (gl, s) => gl.getShaderSource(s).split('\n').slice(2).join('\n');
/** Replaces text that has to be there: a shader that has changed must not go unnoticed. */
const swap = (s, a, b) => { if (!s.includes(a)) throw new Error('export: shader has changed near ' + a.slice(0, 40)); return s.split(a).join(b); };

// ---------------------------------------------------------------- shaders
/** Vertex shader of a surface with another ending: 'shape' hands the vertices back, 'map' lays the surface out over its texture, 'dots' puts one pixel per vertex. */
function vertexOf(m, mode) {
  const gl = m.prog.SHADE.gl; let s = source(gl, m.prog.SHADE.vs); const geo = s.includes('uniform uint uOff') ? 'aGeo+uOff' : s.includes('in uint aGeo') ? 'aGeo' : '0u';
  const eye = m.name === 'eyes' ? 'if(aK.x<.5){vec3 q=normalize(aP);float r=acos(clamp(q.z,-1.,1.))/2.1;vUV=.5+.5*q.xy/max(length(q.xy),1e-5)*r;}' : '';   // the eyeball unrolled from the pupil outwards
  s = swap(s, 'vP=P;vUV=uv;', `vP=P;vUV=uv;xGeo=${geo};${eye}`); s = swap(s, 'void main(){vec3 P,N,Q;', `flat out uint xGeo;uniform vec2 xDots;${mode === 'map' ? 'uniform bool xOwn;uniform highp sampler2D xLay;' : ''}void main(){vec3 P,N,Q;`);
  const end = { shape: 'gl_Position=vec4(0,0,0,1);gl_PointSize=1.;', map: 'gl_Position=vec4((xOwn?texelFetch(xLay,ivec2(gl_VertexID%1024,gl_VertexID/1024),0).xy:vUV)*2.-1.,0,1);', dots: 'int xi=gl_VertexID+gl_InstanceID*int(xDots.x);gl_PointSize=1.;gl_Position=vec4((float(xi%1024)+.5)/512.-1.,(float(xi/1024)+.5)/xDots.y*2.-1.,0,1);' }[mode], at = s.lastIndexOf('}'); return s.slice(0, at) + end + '}';
}
/** Fragment shader that writes what the surface is made of instead of how it is lit. Seen straight from above, so nothing depends on the camera. */
function madeOf(m) {
  const gl = m.prog.SHADE.gl, n = m.name; let s = source(gl, m.prog.SHADE.fs), at = s.lastIndexOf('float vd=-(uView'); if (at < 0) throw new Error('export: ' + n);
  s = s.slice(0, at) + `vec3 n=normalize(vN),t=dFdx(vP),b=dFdy(vP);t=normalize(t-n*dot(n,t)+1e-12);vec3 c=cross(n,t);if(dot(c,b)<0.)c=-c;vec3 q=vec3(dot(o.N,t),dot(o.N,c),max(dot(o.N,n),.05));
o0=vec4(toSRGB(clamp(o.albedo,0.,1.)),1);o1=vec4(normalize(q)*.5+.5,1);o2=vec4(saturate(o.sss),saturate(xR),xM,1);o3=vec4(xT,dot(o.specular,vec3(1)),dot(o.diffuse,vec3(1)),1);}`; /* light goes into channels nobody reads: without it NVIDIA's compiler leaves out some textures, and then the drawing call does nothing */
  s = swap(s, 'void surface(inout Out o)', 'float xR=.5,xM=0.,xT=0.,xL=1.;vec3 xC=vec3(0);\nvoid surface(inout Out o)'); s = s.replaceAll('gl_FrontFacing', 'true');
  s = s.replaceAll('uCam.xyz', n === 'eyes' ? '(vP+mat3(uPart==0?uEyeRotL:uEyeRotR)[2])' : '(vP+normalize(vN))');
  if (n === 'skin') s = swap(s, 'o.N=Ns;', 'o.N=Ns;xR=rough;');
  if (n === 'mouth') s = swap(s, 'o.albedo=alb;o.N=N;', 'o.albedo=alb;o.N=N;xR=rough;');
  if (n === 'cloth') s = swap(s, 'o.specular=dif*alb', 'xR=rough;xT=col.w;o.specular=dif*alb');
  if (n === 'eyes') { s = swap(s, 'iris=(col*E+K', 'xC=col*uWet.w;iris=(col*E+K'); s = swap(s, 'o.specular=iris*(1.-lim)+sp*F;o.N=N;', 'o.albedo=mix(xC,o.albedo,lim);xR=rough;o.specular=iris*(1.-lim)+sp*F;o.N=N;'); }   // iris and pupil as they appear through the cornea
  if (n === 'glasses') s = swap(s, 'o.albedo=base;', 'o.albedo=m==1?mix(uMetal.rgb,base,uPaint.a):base;xM=m==1?1.-uPaint.a:0.;xR=m==1?mix(uMetal.a,.3,uPaint.a):.16;');
  if (n === 'earrings') s = swap(s, 'o.albedo=vec3(.6);', 'o.albedo=m==1?vec3(1):m==2?vec3(.86,.785,.69):uMetal.rgb;xM=m==1||m==2?0.:1.;xR=m==1?0.:m==2?.18:uMetal.a;xT=m==1?1.:0.;');
  return s;
}
/** Colour runs a few pixels over the edges of every piece, or the seams would show as lines. */
const SPREAD = `in vec2 vUV;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;uniform sampler2D tA,tB,tC;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(tA,0)-1,q=p;if(texelFetch(tA,p,0).a<.5){float best=1e9;for(int r=1;r<=12;r++){for(int k=0;k<16;k++){float a=float(k)*.39269908;ivec2 g=clamp(p+ivec2(round(vec2(cos(a),sin(a))*float(r))),ivec2(0),m);if(texelFetch(tA,g,0).a>.5&&float(r)<best){best=float(r);q=g;}}if(best<1e8)break;}if(best>1e8){o0=vec4(.5,.5,.5,1);o1=vec4(.5,.5,1,1);o2=vec4(0,.5,0,1);return;}}
 o0=vec4(texelFetch(tA,q,0).rgb,1);o1=vec4(texelFetch(tB,q,0).rgb,1);o2=vec4(texelFetch(tC,q,0).rgb,1);}`;

// ---------------------------------------------------------------- reading back
/** Runs `paint` with every indexed drawing call handed to `on(first, count, type, copies)` instead. */
function tap(gl, on, paint) { gl.drawElements = (_, n, type, at) => on(at, n, type, 1); gl.drawElementsInstanced = (_, n, type, at, k) => on(at, n, type, k); try { paint(); } finally { delete gl.drawElements; delete gl.drawElementsInstanced; } }
function indices(gl, at, n, type) { const a = new (type === gl.UNSIGNED_INT ? Uint32Array : Uint16Array)(n); gl.getBufferSubData(gl.ELEMENT_ARRAY_BUFFER, at, a); return a; }
const most = a => { let m = 0; for (const x of a) if (x > m) m = x; return m; };
class Reader {
  constructor(engine) { this.e = engine; this.gl = engine.gl; this.progs = new Map(); }
  prog(key, vs, fs, shape) {
    let p = this.progs.get(key); if (p) return p; const gl = this.gl; p = new Program(gl, 'export ' + key, vs, fs); if (shape) { gl.transformFeedbackVaryings(p.p, shape, gl.INTERLEAVED_ATTRIBS); gl.linkProgram(p.p); } this.progs.set(key, p); return p;
  }
  paint(m, p) { const e = this.e; p.use(e._shared); p.set(m.uniforms(e, 'SHADE')); m._draw(e, p, 'SHADE'); }
  /** Vertices of the drawing call that would come now: position, normal, texture position, geometry index (9 numbers each). */
  feed(n, copies) {
    const gl = this.gl, b = gl.createBuffer(), F = new Float32Array(n * copies * 9); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, b); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, F.byteLength, gl.STREAM_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, b);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); /* the last one may hold a texture that is read here */ gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArraysInstanced(gl.POINTS, 0, n, copies); gl.endTransformFeedback(); gl.disable(gl.RASTERIZER_DISCARD); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, F); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null); gl.deleteBuffer(b); return F;
  }
  /** Every piece a surface is drawn in: {index, n, copies, data}. */
  shapes(m) { const gl = this.gl, out = [], p = this.prog(m.name + '/shape', vertexOf(m, 'shape'), 'void main(){}', ['vP', 'vN', 'vUV', 'xGeo']); tap(gl, (at, n, type, copies) => { const index = indices(gl, at, n, type), v = most(index) + 1; out.push({ index, n: v, copies, data: this.feed(v, copies) }); }, () => this.paint(m, p)); return out; }
  /** One pixel per vertex: Float32 RGBA of colour, of [scattering, roughness, metal] and of what is special about it. */
  dots(m, want) {
    const gl = this.gl, p = this.prog(m.name + '/dots', vertexOf(m, 'dots'), madeOf(m)), out = []; let k = 0; tap(gl, (at, n, type, copies) => {
      if (!want(k++)) { out.push(null); return; } const v = most(indices(gl, at, n, type)) + 1, rows = Math.ceil(v * copies / COLS), t = target(gl, COLS, rows, ['RGBA8', 'RGBA8', 'RGBA8', 'RGBA8']); p.use(this.e._shared); p.set(m.uniforms(this.e, 'SHADE')); /* the new target took the place of a texture */ this.clear(t); p.set({ xDots: [v, rows] }); gl.drawArraysInstanced(gl.POINTS, 0, v, copies); out.push([0, 2, 3].map(i => this.pixels(t, i))); freeTarget(gl, t);
    }, () => this.paint(m, p)); return out;
  }
  clear(t) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); for (const c of [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND, gl.SCISSOR_TEST]) gl.disable(c); gl.colorMask(true, true, true, true); t.tex.forEach((_, i) => gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0])); }
  pixels(t, i, w = t.w, h = t.h, float) { const gl = this.gl, d = new (float ? Float32Array : Uint8Array)(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, w, h, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, d); gl.readBuffer(gl.COLOR_ATTACHMENT0); return d; }
  /** Pictures of what one piece of a surface is made of, as image files: [colour, relief, scattering + roughness + metal]. */
  async maps(m, piece, size, own) {
    const gl = this.gl, lay = texture(gl, COLS, own ? Math.ceil(own.length / 2 / COLS) : 1, 'RGBA32F', own ? wide(own) : new Float32Array(COLS * 4), { filter: 'nearest' }), p = this.prog(m.name + '/map', vertexOf(m, 'map'), madeOf(m)), s = this.prog('spread', FULL_VS, SPREAD), a = target(gl, size, size, ['RGBA8', 'RGBA8', 'RGBA8', 'RGBA8']); let k = 0; this.clear(a);
    const real = gl.drawElements; tap(gl, (at, n, type) => { if (k++ === piece) p.set({ xOwn: !!own, xLay: lay }), real.call(gl, gl.TRIANGLES, n, type, at); }, () => this.paint(m, p));
    freeTex(gl, lay); const b = target(gl, size, size, ['RGBA8', 'RGBA8', 'RGBA8']); fullscreen(gl, s, b, { tA: a.tex[0], tB: a.tex[1], tC: a.tex[2] }); freeTarget(gl, a); const raw = [0, 1, 2].map(i => this.pixels(b, i)); freeTarget(gl, b); const out = []; for (const d of raw) { out.push(await jpeg(d, size)); await breathe(); } return out;
  }
  free() { for (const p of this.progs.values()) this.gl.deleteProgram(p.p); }
}
async function jpeg(d, n) {
  const im = new ImageData(n, n), row = n * 4; for (let y = 0; y < n; y++) im.data.set(d.subarray((n - 1 - y) * row, (n - y) * row), y * row); const c = document.createElement('canvas'); c.width = c.height = n; c.getContext('2d').putImageData(im, 0, 0);
  const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .95)); c.width = c.height = 0; if (!b) throw new Error('export: picture'); return b.arrayBuffer();
}
/** Pairs of numbers as rows of RGBA pixels. */
function wide(a) { const n = a.length / 2, o = new Float32Array(Math.ceil(n / COLS) * COLS * 4); for (let i = 0; i < n; i++) { o[i * 4] = a[i * 2]; o[i * 4 + 1] = a[i * 2 + 1]; } return o; }
/** Shoes use the same place of the texture for several parts (upper and sole), which only works while a shader can tell them apart. Such a piece gets a layout of its own, every
    connected part in a free place; null if the present one will do. */
function layout({ index, n, data }) {
  const u = v => data[v * 9 + 6], w = v => data[v * 9 + 7], G = 512, seen = new Uint8Array(G * G); let hits = 0, covered = 0, out = false;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]], X = [u(a), u(b), u(c)].map(x => x * G - .5), Y = [w(a), w(b), w(c)].map(x => x * G - .5), d = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); out ||= Math.min(...X, ...Y) < -1 || Math.max(...X, ...Y) > G; if (Math.abs(d) < 1e-9) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(...Y))); y <= Math.min(G - 1, Math.max(...Y)); y++) for (let x = Math.max(0, Math.ceil(Math.min(...X))); x <= Math.min(G - 1, Math.max(...X)); x++) { const p = ((x - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (y - Y[0])) / d, q = ((X[1] - X[0]) * (y - Y[0]) - (x - X[0]) * (Y[1] - Y[0])) / d; if (p > 0 && q > 0 && p + q < 1) { hits++; if (!seen[y * G + x]) { seen[y * G + x] = 1; covered++; } } }
  }
  if (!out && hits < covered * 1.03) return null; const up = Int32Array.from({ length: n }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let i = 0; i < index.length; i += 3) { up[root(index[i + 1])] = root(index[i]); up[root(index[i + 2])] = root(index[i]); }
  const parts = new Map(); for (const v of new Set(index)) { const k = root(v), q = parts.get(k) || { x: 1e9, y: 1e9, X: -1e9, Y: -1e9 }; q.x = Math.min(q.x, u(v)); q.y = Math.min(q.y, w(v)); q.X = Math.max(q.X, u(v)); q.Y = Math.max(q.Y, w(v)); parts.set(k, q); }
  const list = [...parts.values()].sort((a, b) => (b.Y - b.y) - (a.Y - a.y)), gap = .004, place = s => { let x = gap, y = gap, row = 0; for (const q of list) { const W = (q.X - q.x) * s, H = (q.Y - q.y) * s; if (x + W + gap > 1) { x = gap; y += row + gap; row = 0; } if (x + W + gap > 1 || y + H + gap > 1) return false; q.at = [x, y]; x += W + gap; row = Math.max(row, H); } return true; };
  let lo = 0, hi = 16; for (let i = 0; i < 24; i++) { const s = (lo + hi) / 2; place(s) ? lo = s : hi = s; } if (!lo || !place(lo)) return null; const o = new Float32Array(n * 2); for (const v of new Set(index)) { const q = parts.get(root(v)); o[v * 2] = q.at[0] + (u(v) - q.x) * lo; o[v * 2 + 1] = q.at[1] + (w(v) - q.y) * lo; } return o;
}
/** Shared-exponent bytes of float RGBA pixels, bottom row first. */
function rgbe(f) { const o = new Uint8Array(f.length); for (let i = 0; i < f.length; i += 4) { const m = Math.max(f[i], f[i + 1], f[i + 2]); if (!(m > 1e-32)) continue; const e = Math.ceil(Math.log2(m) + 1e-9), k = 256 / 2 ** e; for (let c = 0; c < 3; c++) o[i + c] = Math.min(255, Math.max(0, f[i + c] * k)); o[i + 3] = e + 128; } return o; }

// ---------------------------------------------------------------- putting the file together
const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const near = (a, b) => { const o = new Float32Array(16), q = M.mul(M.invert(a), b); o.set(q); return Array.from(o); };
class Scene {
  constructor(engine) {
    const H = this.H = engine.human, g = this.g = new Glb('Photohuman'), P = H.meta.parents, at = j => { const p = H.joints.subarray(j * 3, j * 3 + 3), t = M.ident(); t[12] = p[0]; t[13] = p[1]; t[14] = p[2]; return M.mul(H.J[j], t); };
    this.world = H.meta.joints.map((_, j) => at(j)); H.meta.joints.forEach((name, j) => g.push('nodes', { name, matrix: P[j] < 0 ? Array.from(this.world[j]) : near(this.world[P[j]], this.world[j]) })); P.forEach((p, j) => { if (p >= 0) (g.json.nodes[p].children ||= []).push(j); });
    const inv = new Float32Array(16 * P.length); this.world.forEach((m, j) => inv.set(M.invert(m), j * 16)); g.push('skins', { joints: P.map((_, j) => j), skeleton: 0, inverseBindMatrices: g.accessor(inv, 16) }); g.json.scenes[0].nodes.push(0); this.cloth = new Map(H.extras.map(x => [x.off, x]));
  }
  /** Joints and weights (sum exactly 255) of a vertex. */
  bind(geo, o, J, W) {
    const H = this.H; let I = H.boneIdx, V = H.boneWgt, k = geo; if (geo >= H.nBody) { const x = H.extras.find(q => geo >= q.off && geo < q.off + q.n); I = x.boneIdx; V = x.boneWgt; k = geo - x.off; }
    let sum = 0, top = 0; for (let c = 0; c < 4; c++) { const w = V[k * 4 + c]; J[o + c] = w ? I[k * 4 + c] : 0; W[o + c] = w; sum += w; if (w > W[o + top]) top = c; } W[o + top] += 255 - sum;
  }
  /** Adds triangles as an object. piece: from Reader.shapes; keep: which corners' triangles; joint: a bone that carries all of it, else every vertex follows its own; morph: [{index, move}] per expression, in vertices of the piece. */
  mesh(name, piece, material, { joint, colour, morph, keep, extras } = {}) {
    const { g, H } = this, { index, n, copies, data } = piece, G = new Uint32Array(data.buffer), map = new Int32Array(n * copies).fill(-1), list = [], ix = []; for (let c = 0; c < copies; c++) for (let i = 0; i < index.length; i += 3) { const t = [0, 1, 2].map(k => index[i + k] + c * n); if (keep && !keep(t[0])) continue; for (const v of t) { if (map[v] < 0) { map[v] = list.length; list.push(v); } ix.push(map[v]); } } if (!ix.length) return -1;
    const N = list.length, P = new Float32Array(N * 3), Q = new Float32Array(N * 3), U = new Float32Array(N * 2), J = new Uint8Array(N * 4), W = new Uint8Array(N * 4), C = colour && new Uint16Array(N * 4); let uv = false;
    list.forEach((v, i) => { const o = v * 9; for (let k = 0; k < 3; k++) { P[i * 3 + k] = data[o + k]; Q[i * 3 + k] = data[o + 3 + k]; } const l = Math.hypot(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]); if (l > 1e-9) for (let k = 0; k < 3; k++) Q[i * 3 + k] /= l; else Q[i * 3 + 1] = 1; U[i * 2] = data[o + 6]; U[i * 2 + 1] = 1 - data[o + 7]; uv ||= data[o + 6] !== 0; if (joint == null) this.bind(G[o + 8], i * 4, J, W); else { J[i * 4] = joint; W[i * 4] = 255; } if (C) { for (let k = 0; k < 3; k++) C[i * 4 + k] = Math.round(65535 * lin(colour[v * 4 + k] / 255)); C[i * 4 + 3] = 65535; } });
    let targets, names, weights; if (morph) { // the shape without its present expression; with the weights below it is again what the screen shows
      names = H.meta.expressions; weights = Array.from(H.expr); targets = morph.map((m, s) => { const at = [], d = []; m.index.forEach((v, k) => { const i = map[v]; if (i >= 0) at.push([i, k]); }); at.sort((a, b) => a[0] - b[0]); for (const [i, k] of at) for (let c = 0; c < 3; c++) { const x = m.move[k * 3 + c]; d.push(x); P[i * 3 + c] -= weights[s] * x; } return { POSITION: g.sparse(N, Uint32Array.from(at, a => a[0]), new Float32Array(d)) }; });
    }
    const attributes = { POSITION: g.accessor(P, 3, { bounds: true, target: 34962 }), NORMAL: g.accessor(Q, 3, { target: 34962 }), ...(uv ? { TEXCOORD_0: g.accessor(U, 2, { target: 34962 }) } : {}), ...(C ? { COLOR_0: g.accessor(C, 4, { normalized: true, target: 34962 }) } : {}), JOINTS_0: g.accessor(J, 4, { target: 34962 }), WEIGHTS_0: g.accessor(W, 4, { normalized: true, target: 34962 }) };
    const mesh = g.push('meshes', { name, primitives: [{ attributes, indices: g.accessor(new Uint32Array(ix), 1, { target: 34963 }), material, ...(targets ? { targets } : {}) }], ...(targets ? { weights, extras: { targetNames: names } } : {}) }); return this.node({ name, mesh, skin: 0, ...(extras ? { extras } : {}) });
  }
  node(o) { const i = this.g.push('nodes', o); this.g.json.scenes[0].nodes.push(i); return i; }
  material(name, kind, { maps, colour = [1, 1, 1, 1], rough = .5, metal = 0, ...more } = {}) {
    const g = this.g, t = maps?.map((b, i) => g.texture(b, 'image/jpeg', `${name} ${['colour', 'relief', 'surface'][i]}`)); const { extras, ...rest } = more;
    return g.push('materials', { name, pbrMetallicRoughness: { baseColorFactor: colour, ...(t ? { baseColorTexture: { index: t[0] }, metallicRoughnessTexture: { index: t[2] } } : { roughnessFactor: rough, metallicFactor: metal }) }, ...(t && kind !== 'eye' ? { normalTexture: { index: t[1] } } : {}), ...rest, extras: { photohuman: kind, ...extras } });
  }
}
/** Splits a piece by what its vertices are made of (roughness, metal, special) and adds each part with its own material. */
function byStuff(S, name, piece, dot, joint, kind, morph) {
  const [colour, stuff, more] = dot, key = v => [stuff[v * 4 + 1] >> 3, stuff[v * 4 + 2] >> 6, more[v * 4] >> 6, kind === 'mouth' ? stuff[v * 4] >> 4 : 0].join(), seen = new Map(); for (let c = 0; c < piece.copies; c++) for (const i of piece.index) { const v = i + c * piece.n, k = key(v), q = seen.get(k); q ? q.n++ : seen.set(k, { v, n: 1 }); }
  let i = 0; for (const [k, { v }] of seen) { const glass = more[v * 4] > 127, label = seen.size > 1 ? `${name} ${++i}` : name, mat = S.material(label, glass ? 'stone' : kind, { rough: stuff[v * 4 + 1] / 255, metal: stuff[v * 4 + 2] / 255, doubleSided: true, extras: { scatter: stuff[v * 4] / 255 } }); S.mesh(label, piece, mat, { joint, colour, morph, keep: x => key(x) === k }); }
}

const LENS = { vs: `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aT;uniform mat4 uM;out vec3 vP,vN;out vec2 vUV;flat out uint xGeo;void main(){vP=(uM*vec4(aP,1.)).xyz;vN=mat3(uM)*aN;vUV=vec2(0);xGeo=uint(aT.w+.5);gl_Position=vec4(0,0,0,1);gl_PointSize=1.;}` };
function lenses(E, R, S) {
  const gl = E.gl, G = E.glasses; if (!(G?.shown > 0) || !G.lens?.count) return; const u = G.uniforms(), p = R.prog('lens', LENS.vs, 'void main(){}', ['vP', 'vN', 'vUV', 'xGeo']); p.use(u); gl.bindVertexArray(G.lens.vao); const index = indices(gl, 0, G.lens.count, gl.UNSIGNED_SHORT), n = most(index) + 1, piece = { index, n, copies: 1, data: R.feed(n, 1) }; gl.bindVertexArray(null);
  const kind = new Uint32Array(piece.data.buffer), of = v => kind[v * 9 + 8], flat = k => ({ 2: [.66, .64, .6], 4: [.62, .7, .68] })[k] || u.uBody.slice(0, 3); for (const k of new Set(Array.from(index, of))) { const lens = k === 9, mat = S.material(lens ? 'Lens' : `Clear part ${k}`, lens ? 'lens' : 'clear', { colour: [...(lens ? u.uTint.slice(0, 3).map(x => x * .965) : flat(k)), lens ? 1 - u.uTint.slice(0, 3).reduce((a, x) => a + x / 3, 0) * .965 : .5], rough: lens ? .03 : .15, alphaMode: 'BLEND', doubleSided: true }); S.mesh(lens ? 'Lenses' : `Glasses, clear part ${k}`, piece, mat, { joint: 5, keep: v => of(v) === k }); }
}
/** All strands of every layer as they stand now: points, half widths, colours without light. */
function strands(E, R, g) {
  const gl = E.gl, hair = E.hair, out = []; if (!hair || E.params.layers.hair <= .005) return out; const own = hair.pStrand, vs = source(gl, own.vs), fs = swap(source(gl, own.fs), 'oC=vec4(max(col,0.),a*smoothstep(0.,.04,uLod.z));', 'oC=vec4(C,a);'), was = E.photo;
  try { hair.pStrand = R.prog('strands', vs, fs); E.photo = true; hair.dt = 0; hair.prepare(E.shared());
    for (const [name, L] of Object.entries(hair.layers)) {
      if (!L?.drawn || L.kind === 4) continue; const rows = Math.ceil(L.drawn / L.per), K = L.K, a = R.pixels(L.rt, 0, 2048, rows, true), b = R.pixels(L.rt, 1, 2048, rows, true), P = new Float32Array(L.drawn * K * 3), W = new Float32Array(L.drawn * K), C = new Uint16Array(L.drawn * K * 4); let n = 0;
      for (let id = 0; id < L.drawn; id++) { const o = (Math.floor(id / L.per) * 2048 + id % L.per * K) * 4; if (!(a[o + 3] > 0) || !(a[o + 7] > 0)) continue; for (let k = 0; k < K; k++) { const i = o + k * 4, j = n * K + k; for (let c = 0; c < 3; c++) { P[j * 3 + c] = a[i + c]; C[j * 4 + c] = Math.round(65535 * M.clamp(b[i + c])); } W[j] = a[i + 3]; C[j * 4 + 3] = 65535; } n++; }
      if (n) out.push({ name, points: K, strands: n, rough: E.params.hair?.shine ?? .5, position: g.view(P.subarray(0, n * K * 3)), radius: g.view(W.subarray(0, n * K)), colour: g.view(C.subarray(0, n * K * 4)) });
    } } finally { hair.pStrand = own; E.photo = was; } return out;
}
/** How the skin moves with each of the 68 expressions, turned with the skeleton as it stands. */
function skinMoves(H, piece) {
  const G = new Uint32Array(piece.data.buffer), a = H.a, at = new Map(); for (let v = 0; v < piece.n; v++) { const q = G[v * 9 + 8]; if (q < H.nMove) at.has(q) ? at.get(q).push(v) : at.set(q, [v]); }
  return H.meta.expressions.map((_, s) => { const index = [], move = []; for (let k = a.exprOff[s]; k < a.exprOff[s + 1]; k++) { const q = a.exprIdx[k], to = at.get(q); if (!to) continue; const d = a.exprDelta.subarray(k * 3, k * 3 + 3), o = [0, 0, 0]; for (let c = 0; c < 4; c++) { const w = a.skinWgt[q * 4 + c] / 255, J = H.J[a.skinIdx[q * 4 + c]]; if (w) for (let i = 0; i < 3; i++) o[i] += w * (J[i] * d[0] + J[4 + i] * d[1] + J[8 + i] * d[2]); } for (const v of to) { index.push(v); move.push(...o); } } return { index, move }; });
}
/** The same for parts that are worked out anew for every expression (teeth, tongue, the wet line of the lids): each one is put on and measured. */
async function otherMoves(E, R, list) {
  const H = E.human, keep = H.expr.slice(), cloth = H.cloth, open = () => { const l = E.eyes?.mouth?.lipUniforms(); if (l) l.uLipX[3] = Math.max(l.uLipX[3], 1); }, put = () => { E.eyes.update(E, 0); E.eyes.mouth?.update(); H.update(0); E._shared = E.shared(); open(); }, now = () => list.map(m => R.shapes(m)), out = []; H.cloth = null;
  try { put(); const base = now(); for (let s = 0; s < 68; s++) { const w = keep[s], to = w > .5 ? 0 : 1; H.expr[s] = to; put(); const there = now(); H.expr[s] = w; out.push(there.map((ps, m) => ps.map((p, i) => { const b = base[m][i].data, index = [], move = []; for (let v = 0; v < p.n; v++) { const d = [0, 1, 2].map(c => (p.data[v * 9 + c] - b[v * 9 + c]) / (to - w)); if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) > 2e-6) { index.push(v); move.push(...d); } } return { index, move }; }))); if (s % 12 === 11) await breathe(); } }
  finally { H.expr.set(keep); H.cloth = cloth; put(); } return (m, i) => out.map(x => x[m][i]);
}
/** What stands behind the person, as light: the same picture that a photo would show there, without anybody in it. */
async function backdrop(E, R, photo, w, h) { const all = E.materials; try { E.materials = []; if (!await photo({ width: w, height: h, samples: 32 })) return null; const t = E.rt.hist[E.hi]; return { width: t.w, height: t.h, data: rgbe(R.pixels(t, 0, t.w, t.h, true)) }; } finally { E.materials = all; } }

/** Returns a Blob with the person as they are on screen now. The page has to stop drawing meanwhile. o: {width, height: size of the picture in Blender, size: of the textures, onProgress(share, text), onMissing(names): surfaces on screen that this file does not know and leaves out}. */
export function exportBlender(E, { width, height, size = 4096, onProgress = () => {}, onMissing = n => console.warn('export: left out ' + n.join(', ')) }) {
  return E.alone(async photo => {
    const gl = E.gl, H = E.human, R = new Reader(E), step = async (f, t) => { onProgress(f, t); await new Promise(r => setTimeout(r, 30)); }; size = Math.min(size, gl.getParameter(gl.MAX_TEXTURE_SIZE)); await step(0, 'Taking in the place');
    try {
      const back = await backdrop(E, R, photo, width, height); await step(.15, 'Measuring the shape'); if (!await photo({ width: 256, height: Math.max(16, Math.round(256 * height / width)), samples: 1 })) throw new Error('export: picture'); E._shared = E.shared();
      const S = new Scene(E), g = S.g, by = n => E.materials.find(m => m.name === n && m.prog && (m.visible === undefined || m.visible === true || m.visible(E))), skin = by('skin'), cloth = by('cloth'), eyes = by('eyes'), mouth = by('mouth'); if (!skin) throw new Error('export: no skin'); const strange = E.materials.filter(m => !KNOWN.includes(m.name) && (m.visible === undefined || m.visible === true || typeof m.visible === 'function' && m.visible(E))).map(m => m.name); if (strange.length) onMissing(strange);
      const hair = strands(E, R, g); E._shared = E.shared(); const sk = R.shapes(skin), T = ['Head', 'Body']; for (let i = 0; i < sk.length; i++) { await step(.2 + .12 * i, i ? 'Painting the body' : 'Painting the face'); const maps = await R.maps(skin, i, size); S.mesh(T[i], sk[i], S.material(`${T[i]} skin`, 'skin', { maps }), { morph: skinMoves(H, sk[i]) }); }
      if (cloth) { const cs = R.shapes(cloth); for (let i = 0; i < cs.length; i++) { await step(.44 + .3 * i / cs.length, 'Painting the clothes'); const o = new Uint32Array(cs[i].data.buffer), off = o[cs[i].index[0] * 9 + 8], x = H.extras.find(q => off >= q.off && off < q.off + q.n), name = (x?.id || `Garment ${i + 1}`).replace(/^./, c => c.toUpperCase()); const own = layout(cs[i]), maps = await R.maps(cloth, i, size, own); if (own) for (let v = 0; v < cs[i].n; v++) cs[i].data.set(own.subarray(v * 2, v * 2 + 2), v * 9 + 6); S.mesh(name, cs[i], S.material(name, 'cloth', { maps, doubleSided: true, extras: { sheen: x?.uCol?.[3] ?? 0 } })); } }
      await step(.76, 'Expressions'); const parts = [eyes, mouth].filter(Boolean), put = parts.length && E.eyes ? await otherMoves(E, R, parts) : null;
      if (eyes) { const es = R.shapes(eyes), ds = R.dots(eyes, k => k % 2 === 1); for (let i = 0; i < es.length; i++) { const side = i < 2 ? 'left' : 'right'; if (i % 2) byStuff1(S, `Eye rim ${side}`, es[i], ds[i], put(0, i)); else S.mesh(`Eye ${side}`, es[i], S.material(`Eye ${side}`, 'eye', { maps: await R.maps(eyes, i, 2048), extensions: { KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatRoughnessFactor: .03 } } }), { joint: i < 2 ? 6 : 7 }); } }
      if (mouth) { const ms = R.shapes(mouth), ds = R.dots(mouth, () => true); ms.forEach((p, i) => byStuff1(S, 'Teeth and tongue', p, ds[i], put(parts.indexOf(mouth), i))); }
      await step(.9, 'Glasses and jewellery'); for (const [n, label] of [['glasses', 'Glasses'], ['earrings', 'Earrings']]) { const m = by(n); if (!m) continue; const ps = R.shapes(m), ds = R.dots(m, () => true); ps.forEach((p, i) => byStuff(S, label, p, ds[i], 5, n)); } lenses(E, R, S);
      await step(.94, 'Light and camera'); const c = E.camera, eye = E.camPos(), cam = M.invert(M.lookAt(eye, c.target)), P = E.params, env = E.env.cur, G = E.ground, room = P.backdrop === 'room'; S.node({ name: 'Camera', matrix: Array.from(cam), camera: g.push('cameras', { type: 'perspective', perspective: { yfov: E.fovy, aspectRatio: width / height, znear: .04, zfar: 100 } }) });
      const lamp = l => { const y = l.yaw * M.DEG, p = l.pitch * M.DEG; return { dir: [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], irr: [l.power * (1 + .18 * l.warm), l.power, l.power * (1 - .42 * l.warm)], rad: l.size * M.DEG }; };
      g.json.asset.extras = { photohuman: { version: 1, name: E.people?.current?.name || 'Person', hair, scatter: [.0011, .00046, .00023].map(x => x * P.sss), focus: E.focusDist,
        world: { id: env.meta.id, size: [env.w, env.h], data: g.view(await fetchBytes(`${E.env.url}${env.meta.id}.bin`)), rot: E.env.rot(), strength: P.envIntensity * (env.meta.level || 1) }, lamps: [P.key, P.rim].filter(l => l.on).map(lamp), picture: { width, height }, backdrop: back && { width: back.width, height: back.height, data: g.view(back.data) },
        room: room ? { data: g.view(await fetchBytes(`${E.env.url}${env.meta.id}_room.bin`)), picture: g.view(await fetchBytes(`${E.env.url}${env.meta.id}_room.webp`)), verts: env.meta.room.verts, scale: env.meta.room.scale, enc: E.env.index.enc, turn: G.view.turn, floor: G.y } : null,
        grade: { exposure: P.exposure, contrast: P.contrast, saturation: P.saturation, warmth: P.warmth, vignette: P.vignette } } };
      for (const [k, x] of Object.entries({ KHR_materials_clearcoat: eyes })) if (x) (g.json.extensionsUsed ||= []).push(k); await step(.98, 'Writing the file'); return g.blob();
    } finally { R.free(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); E.reset = true; }
  });
}
/** Small wet parts change their roughness from vertex to vertex: one material with the average is close enough. */
function byStuff1(S, name, piece, [colour, stuff], morph) { let r = 0, s = 0; for (const v of piece.index) { r += stuff[v * 4 + 1]; s += stuff[v * 4]; } const n = piece.index.length * 255; S.mesh(name, piece, S.material(name, 'mouth', { rough: r / n, doubleSided: true, extras: { scatter: s / n } }), { joint: 5, colour, morph }); }
