// Thin WebGL2 layer: programs with named textures, render targets, a frame uniform block.
export const F = {
  RGBA32F: ['RGBA32F', 'RGBA', 'FLOAT'], RGBA16F: ['RGBA16F', 'RGBA', 'HALF_FLOAT'], RGBA16D: ['RGBA16F', 'RGBA', 'FLOAT'] /* kept as halves, handed over as floats */, RG16F: ['RG16F', 'RG', 'HALF_FLOAT'], R16F: ['R16F', 'RED', 'HALF_FLOAT'],
  RGBA8: ['RGBA8', 'RGBA', 'UNSIGNED_BYTE'], RGBA8S: ['RGBA8_SNORM', 'RGBA', 'BYTE'], SRGB8: ['SRGB8_ALPHA8', 'RGBA', 'UNSIGNED_BYTE'], R8: ['R8', 'RED', 'UNSIGNED_BYTE'], RG8: ['RG8', 'RG', 'UNSIGNED_BYTE'],
  RGBA8UI: ['RGBA8UI', 'RGBA_INTEGER', 'UNSIGNED_BYTE'], RGBA32UI: ['RGBA32UI', 'RGBA_INTEGER', 'UNSIGNED_INT'], R11G11B10F: ['R11F_G11F_B10F', 'RGB', 'HALF_FLOAT'],
};
/** opts: filter 'nearest'|'linear'|'mip', wrap 'clamp'|'repeat'|'mirror', aniso */
export function texture(gl, w, h, fmt, data = null, { filter = 'nearest', wrap = 'clamp', aniso = 0, target = gl.TEXTURE_2D, depth = 0 } = {}) {
  const [i, f, t] = F[fmt], tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(target, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  if (target === gl.TEXTURE_3D || target === gl.TEXTURE_2D_ARRAY) gl.texImage3D(target, 0, gl[i], w, h, depth, 0, gl[f], gl[t], data);
  else gl.texImage2D(target, 0, gl[i], w, h, 0, gl[f], gl[t], data);
  const o = { tex, target, w, h, depth, fmt }; sampling(gl, o, { filter, wrap, aniso }); return o;
}
export function sampling(gl, o, { filter = 'linear', wrap = 'clamp', aniso = 0 }) {
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(o.target, o.tex);
  if (filter === 'mip') gl.generateMipmap(o.target);
  gl.texParameteri(o.target, gl.TEXTURE_MIN_FILTER, filter === 'mip' ? gl.LINEAR_MIPMAP_LINEAR : filter === 'linear' ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(o.target, gl.TEXTURE_MAG_FILTER, filter === 'nearest' ? gl.NEAREST : gl.LINEAR);
  const w = wrap === 'repeat' ? gl.REPEAT : wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(o.target, gl.TEXTURE_WRAP_S, w); gl.texParameteri(o.target, gl.TEXTURE_WRAP_T, o.wrapT === 'clamp' ? gl.CLAMP_TO_EDGE : w);
  if (o.target === gl.TEXTURE_3D) gl.texParameteri(o.target, gl.TEXTURE_WRAP_R, w);
  const e = aniso && gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(o.target, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(aniso, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
}
/** Downloads a file and hands the answer to `read`. A broken connection or a server that stumbles gets two more tries: at the start a single lost file would otherwise cost the whole skin or all clothes for the visit. */
export async function download(url, read = r => r.arrayBuffer()) {
  for (let k = 1; ; k++) try { const r = await fetch(url); if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}`), { missing: r.status === 404 }); return await read(r); } catch (e) { if (k > 2 || e.missing) throw e; await new Promise(r => setTimeout(r, 600 * k)); }
}
// One pixel, colour 200 100 50, alpha 0
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mM4kWLEAAAEtQFff9OSwAAAAABJRU5ErkJggg=='; let keeps = null;
/** Does createImageBitmap leave the colours alone where alpha is low? Safari multiplies them by alpha whatever it is asked, which wipes out masks that use all four channels as numbers. */
const exact = gl => keeps ||= (async () => {
  try {
    const m = await createImageBitmap(new Blob([Uint8Array.from(atob(PIXEL), c => c.charCodeAt(0))], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), t = gl.createTexture(), f = gl.createFramebuffer(), o = new Uint8Array(4); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); plainPixels(gl); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, m);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(t); m.close(); return Math.abs(o[0] - 200) < 3 && Math.abs(o[1] - 100) < 3;
  } catch { return false; }
})();
/** The file's own numbers go into the texture: not flipped, not multiplied by alpha, no colour profile. */
export const plainPixels = gl => { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); };
/** A picture file, ready for texImage2D and with its colours untouched. Call close() afterwards. */
export async function picture(gl, blob) {
  if (blob.type === 'image/jpeg' || await exact(gl)) return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const im = new Image(), u = URL.createObjectURL(blob); im.src = u; try { await im.decode(); } catch (e) { URL.revokeObjectURL(u); throw e; } im.close = () => URL.revokeObjectURL(u); return im; // decoded a second time while it is uploaded, this time without the multiplication
}
/** Loads an image file as a mipmapped texture. srgb: decode to linear when sampled. Images are kept top row first (v = 0 at the top of the file). */
export async function imageTexture(gl, url, { srgb = false, wrap = 'clamp', aniso = 8, filter = 'mip' } = {}) {
  const bmp = await picture(gl, await download(url, r => r.blob()));
  const [i, f, t] = F[srgb ? 'SRGB8' : 'RGBA8'], tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  plainPixels(gl); gl.texImage2D(gl.TEXTURE_2D, 0, gl[i], gl[f], gl[t], bmp);
  const o = { tex, target: gl.TEXTURE_2D, w: bmp.width, h: bmp.height, fmt: srgb ? 'SRGB8' : 'RGBA8' }; bmp.close(); sampling(gl, o, { filter, wrap, aniso }); return o;
}
export function solid(gl, rgba) { return texture(gl, 1, 1, 'RGBA8', new Uint8Array(rgba)); }
export const freeTex = (gl, o) => o && gl.deleteTexture(o.tex);

/** Render target. formats: list of F keys. depth: false | 'tex' | 'buf'. samples > 1 makes renderbuffers (resolve with blit). */
export function target(gl, w, h, formats, { depth = false, filter = 'nearest', samples = 0 } = {}) {
  const fb = gl.createFramebuffer(), o = { fb, w, h, tex: [], samples, rb: [] }; gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  formats.forEach((f, i) => {
    if (samples > 1) { const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl[F[f][0]], w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.RENDERBUFFER, rb); o.rb.push(rb); }
    else { const t = texture(gl, w, h, f, null, { filter }); o.tex.push(t); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.tex, 0); }
  });
  if (depth === 'tex') {
    const d = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, d); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT32F, w, h, 0, gl.DEPTH_COMPONENT, gl.FLOAT, null);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, d, 0); o.depth = { tex: d, target: gl.TEXTURE_2D, w, h };
  } else if (depth) {
    const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); samples > 1 ? gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT32F, w, h) : gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); o.rb.push(d);
  }
  gl.drawBuffers(formats.length ? formats.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]);
  const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (s !== gl.FRAMEBUFFER_COMPLETE) { freeTarget(gl, o); throw new Error('render target incomplete 0x' + s.toString(16)); } return o;
}
export function freeTarget(gl, o) { if (!o) return; o.tex.forEach(t => gl.deleteTexture(t.tex)); o.rb.forEach(r => gl.deleteRenderbuffer(r)); if (o.depth) gl.deleteTexture(o.depth.tex); gl.deleteFramebuffer(o.fb); }

/** Our uniform blocks and the places they are bound to. The cloth solver (nedo.js) keeps its network in 1 to 3. */
const BLOCKS = { Frame: 0, Bones: 4 };
const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;precision highp usampler2D;precision highp sampler3D;precision highp samplerCube;\n';
export class Program {
  constructor(gl, name, vs, fs, defines = {}) {
    this.gl = gl; this.name = name; const d = Object.entries(defines).map(([k, v]) => `#define ${k} ${v}\n`).join('');
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, HEAD + d + src); gl.compileShader(s); return s; };
    this.vs = mk(gl.VERTEX_SHADER, vs); this.fs = mk(gl.FRAGMENT_SHADER, fs); const p = this.p = gl.createProgram();
    gl.attachShader(p, this.vs); gl.attachShader(p, this.fs); gl.linkProgram(p); this.ready = false;
  }
  finish() {
    const { gl, p } = this; if (this.ready) return this;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = [this.vs, this.fs].map(s => { const l = gl.getShaderInfoLog(s) || ''; if (!l) return ''; const src = gl.getShaderSource(s).split('\n'); const n = [...l.matchAll(/ERROR: \d+:(\d+)/g)].slice(0, 4).map(m => { const k = +m[1]; return src.slice(Math.max(0, k - 3), k + 1).map((t, i) => `${Math.max(0, k - 3) + i + 1}| ${t}`).join('\n'); }); return l + '\n' + n.join('\n--\n'); }).join('\n');
      throw Object.assign(new Error(`Shader ${this.name}: ${gl.getProgramInfoLog(p)}\n${log}`), { owner: this.name.split(/[ /]/)[0] }); // the material to leave out
    }
    gl.deleteShader(this.vs); gl.deleteShader(this.fs); this.u = {}; this.s = {}; let unit = 0; gl.useProgram(p);
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), S = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D, gl.SAMPLER_2D_SHADOW, gl.INT_SAMPLER_2D, gl.SAMPLER_2D_ARRAY_SHADOW]);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), l = gl.getUniformLocation(p, a.name); if (!l) continue; const k = a.name.replace(/\[0\]$/, ''); if (S.has(a.type)) { this.s[k] = unit; gl.uniform1i(l, unit++); } else this.u[k] = { l, t: a.type, n: a.size }; }
    for (const k in BLOCKS) { const b = gl.getUniformBlockIndex(p, k); if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, BLOCKS[k]); }
    this.ready = true; return this;
  }
  /** Make current, then set uniforms and textures by name. Unknown names are ignored. */
  use(vals) {
    const gl = this.gl; this.finish(); gl.useProgram(this.p); return vals ? this.set(vals) : this;
  }
  set(vals) {
    const gl = this.gl;
    for (const k in vals) {
      const v = vals[k]; if (v == null) continue;
      if (k in this.s) { gl.activeTexture(gl.TEXTURE0 + this.s[k]); gl.bindTexture(v.target, v.tex); continue; }
      const u = this.u[k]; if (!u) continue;
      switch (u.t) {
        case gl.FLOAT: typeof v === 'number' ? gl.uniform1f(u.l, v) : gl.uniform1fv(u.l, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.l, +v); break; case gl.UNSIGNED_INT: gl.uniform1ui(u.l, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.l, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(u.l, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(u.l, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.l, false, v); break; case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.l, false, v); break; case gl.INT_VEC2: gl.uniform2iv(u.l, v); break;
        default: throw new Error(`uniform type of ${k}`);
      }
    }
    return this;
  }
}
export const FULL_VS = `out vec2 vUV; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); vUV=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
let emptyVAO = null;
/** Draws a full-screen triangle into rt (null = canvas). */
export function fullscreen(gl, prog, rt, vals, vp) {
  emptyVAO ||= gl.createVertexArray(); gl.bindFramebuffer(gl.FRAMEBUFFER, rt ? rt.fb : null); const v = vp || (rt ? [0, 0, rt.w, rt.h] : [0, 0, gl.canvas.width, gl.canvas.height]); gl.viewport(...v);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); prog.use(vals); gl.bindVertexArray(emptyVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
}
/** std140 block made only of vec4 and mat4 members (and arrays of them). Its name says where it is bound (BLOCKS). */
export class Block {
  constructor(gl, name, fields) {
    this.gl = gl; this.at = BLOCKS[name]; let off = 0; this.f = {}; const lines = [];
    for (const [k, t, n] of fields) { const sz = t === 'mat4' ? 16 : 4; this.f[k] = { off, sz }; off += sz * (n || 1); lines.push(`${t} ${k}${n ? `[${n}]` : ''};`); }
    this.data = new Float32Array(off); this.glsl = `layout(std140) uniform ${name}{${lines.join('')}};\n`; this.buf = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, this.buf); gl.bufferData(gl.UNIFORM_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
  }
  set(k, v, i = 0) { const f = this.f[k]; this.data.set(v, f.off + i * f.sz); return this; }
  get(k, i = 0) { const f = this.f[k]; return this.data.subarray(f.off + i * f.sz, f.off + (i + 1) * f.sz); }
  upload() { const gl = this.gl; gl.bindBuffer(gl.UNIFORM_BUFFER, this.buf); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.data); this.bind(); }
  /** Makes this buffer the one the programs read, where there are several of a kind. */
  bind() { this.gl.bindBufferBase(this.gl.UNIFORM_BUFFER, this.at, this.buf); }
}
