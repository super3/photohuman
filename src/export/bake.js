// Turns what a material computes on the fly into pictures: the same surface shader runs once more, laid out flat, in even light from everywhere. What is left is the colour
// (with the darkness of folds and gaps), the bumps as a normal map, and roughness.
import { Program, target, freeTex, freeTarget, fullscreen, FULL_VS } from '../core/gl.js';
import { VERTEX } from '../shaders/common.glsl.js';
import { picture } from './glb.js';
const TILE = 512, IO = 'in vec2 vUV;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;uniform sampler2D t0,t1,t2,c0,c1,c2;\n';
/* half the size: the mean of those of the four pixels that hold something */
const DOWN = `${IO}void main(){ivec2 p=ivec2(gl_FragCoord.xy)*2,e=textureSize(t0,0)-1;vec4 a=vec4(0),b=a,c=a;for(int k=0;k<4;k++){ivec2 q=min(p+ivec2(k&1,k>>1),e);if(texelFetch(t0,q,0).a<.5)continue;a+=texelFetch(t0,q,0);b+=texelFetch(t1,q,0);c+=texelFetch(t2,q,0);}float n=max(a.a,1.);o0=a/n;o1=b/n;o2=c/n;}`;
/* back up: empty pixels take the colour of the smaller picture */
const UP = `${IO}void main(){ivec2 p=ivec2(gl_FragCoord.xy);if(texelFetch(t0,p,0).a>.5){o0=texelFetch(t0,p,0);o1=texelFetch(t1,p,0);o2=texelFetch(t2,p,0);}else{o0=texture(c0,vUV);o1=texture(c1,vUV);o2=texture(c2,vUV);}}`;
const inputs = (n, r) => ({ [n + 0]: r.tex[0], [n + 1]: r.tex[1], [n + 2]: r.tex[2] });

/** Even light: every direction equally bright, no lamps, everything worn and grown. hair: for the strand shader; shade: let the hair keep light off itself. */
export function evenLight(e, hair = false, shade = hair) {
  const B = e.block, v = e.hairVolume; e._frame(64, 64, null); for (let i = 0; i < 9; i++) B.set('uSH', i ? [0, 0, 0, 0] : [1 / .282095, 1 / .282095, 1 / .282095, 0], i);
  B.set('uEnvRot', [1, 0, 1, 0]).set('uFlags', [hair ? 0 : 1, 0, 0, 0]).set('uHair', [v.density, v.reach, shade && v.on ? 1 : 0, 0]).set('uLayA', [-9, -9, -9, -9]).set('uLayB', [0, 1, 1, 0]).set('uExprA', [0, 0, 0, 0]).set('uExprB', [0, 0, 0, 0]).upload();
}
export class Baker {
  constructor(engine) { this.engine = engine; this.progs = new Map(); const gl = engine.gl, t = this.dark = { tex: gl.createTexture(), target: gl.TEXTURE_CUBE_MAP }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(t.target, t.tex); for (let i = 0; i < 6; i++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(t.target, p, gl.NEAREST); this.down = new Program(gl, 'export/down', FULL_VS, DOWN); this.up = new Program(gl, 'export/up', FULL_VS, UP); }
  /** look: GLSL for the colour, made from Out o. flat: look at every point from the front (+z) instead of straight down on the surface, for what bends the view, as an eye does. */
  _prog(m, look, flat) {
    const key = m.name + look + flat; let p = this.progs.get(key); if (p) return p; const e = this.engine, { vertex, fragment, defines, STRUCT } = m.prog.SHADE.src;
    p = new Program(e.gl, `export/${m.name} picture`, `${e.prefix}${VERTEX}\n${vertex}\nlayout(location=7) in vec2 aAt;out vec3 vP,vN;out vec2 vUV;out vec4 vC,vQ;void main(){vec3 Q;geometry(vP,vN,Q,vUV);vC=vQ=vec4(0,0,0,1);gl_Position=vec4(aAt*2.-1.,0.,1.);}`,
      `${e.prefix}vec4 atCam;\n#define uCam atCam\nin vec3 vP,vN;in vec2 vUV;in vec4 vC,vQ;\n${STRUCT}layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;\n${fragment.replace(/gl_FrontFacing/g, 'true')}
void main(){vec3 dx=dFdx(vP),dy=dFdy(vP),n=normalize(vN);atCam=vec4(vP+${flat ? 'vec3(0,0,1)' : 'n'},1./max(sqrt(length(cross(dx,dy))),1e-6));Out o;o.diffuse=vec3(0);o.sss=0.;o.specular=vec3(0);o.albedo=vec3(1);o.N=n;o.rough=.5;o.open=1.;surface(o);
 vec3 T=normalize(dx-n*dot(n,dx)+1e-12),B=cross(n,T);if(dot(B,dy)>0.)B=-B;vec3 q=vec3(dot(o.N,T),dot(o.N,B),max(dot(o.N,n),.05));q=normalize(q);
 o0=vec4(toSRGB(clamp(${look},0.,1.)),1);o1=vec4(q*.5+.5,1);o2=vec4(saturate(o.open),saturate(o.rough),0,1);}`, { SHADE: 1, PICTURE: 1, ...defines }); this.progs.set(key, p); return p;
  }
  /** jobs: [{mesh: from rebuilt(), surface, look, flat}], all into one set of pictures w by h. Returns {color, normal, orm} as Blobs. rest: called between pieces of work, may throw. paint(context, size): draws on the finished colour picture, paint.gloss on that for occlusion and roughness. */
  async bake(jobs, w, h, { rest = async () => {}, quality = .92, ormScale = 1, paint } = {}) {
    const e = this.engine, gl = e.gl, F = ['RGBA8', 'RGBA8', 'RGBA8'], rt = target(gl, w, h, F), low = []; let out = null;
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE) {
        evenLight(e); const sh = { ...e.shared(), tEnvSpec: this.dark, tAO: e.white }; gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.viewport(0, 0, w, h); gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, TILE, TILE); for (const c of [gl.CULL_FACE, gl.DEPTH_TEST, gl.BLEND]) gl.disable(c);
        for (const j of jobs) { const m = j.surface.material, p = this._prog(m, j.look, j.flat).use(sh); p.set(m.uniforms(e, 'SHADE')).set(j.surface.vals); gl.bindVertexArray(j.mesh.vao); gl.drawElements(gl.TRIANGLES, j.mesh.count, gl.UNSIGNED_INT, 0); } gl.bindVertexArray(null); gl.disable(gl.SCISSOR_TEST); await rest();
      }
      // colours run on past the edges of every piece, so nothing foreign shows at a cut or in smaller copies of the picture
      const steps = [rt]; for (let s = rt; s.w > 1 || s.h > 1;) { const d = target(gl, Math.max(1, s.w + 1 >> 1), Math.max(1, s.h + 1 >> 1), F, { filter: 'linear' }); low.push(d); fullscreen(gl, this.down, d, inputs('t', s)); steps.push(s = d); }
      let full = steps.pop(); while (steps.length) { const s = steps.pop(), d = target(gl, s.w, s.h, F, { filter: 'linear' }); low.push(d); fullscreen(gl, this.up, d, { ...inputs('t', s), ...inputs('c', full) }); full = d; } out = full; await rest();
      const read = k => { const b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0 + k); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); for (let i = 3; i < b.length; i += 4) b[i] = 255; return b; };
      const pics = {}; for (const [k, n] of ['color', 'normal', 'orm'].entries()) { let b = read(k), W = w, H = h; if (n === 'orm' && ormScale > 1) { [b, W, H] = smaller(b, w, h, ormScale); } pics[n] = await picture(W, H, b, n === 'normal' ? Math.max(quality, .95) : quality, n === 'color' ? paint : n === 'orm' && paint?.gloss); await rest(); } if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('graphics memory'); /* the pictures would be black */ return pics;
    } finally { gl.disable(gl.SCISSOR_TEST); freeTarget(gl, rt); low.forEach(t => freeTarget(gl, t)); }
  }
  dispose() { const gl = this.engine.gl; for (const p of [...this.progs.values(), this.down, this.up]) gl.deleteProgram(p.p); freeTex(gl, this.dark); }
}
/** Mean of k by k pixels. */
function smaller(b, w, h, k) { const W = w / k, H = h / k, o = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += b[((y * k + j) * w + x * k + i) * 4 + c]; o[(y * W + x) * 4 + c] = Math.round(s / k / k); } return [o, W, H]; }
