// Lighting environments: RGBE equirect -> filtered cubemap, spherical harmonics, compact key lights, and importance sampling for photo mode.
import { Program, fullscreen, FULL_VS, imageTexture, sampling, freeTex, download } from './gl.js';
import { fetchBytes } from './human.js';
import { loadModel, freeModel } from './room.js';
import { studio, CAMERA } from './studio.js';
const N = 256, MIPS = 6, KEEP = 2;          // cube size, roughness levels, places whose pictures stay on the graphics chip (up to 45 MB each)
const PRE_FS = `uniform sampler2D tEq; uniform int uFace; uniform float uRough; in vec2 vUV; out vec4 o;
#define PI 3.14159265359
vec3 fdir(vec2 p){p=p*2.-1.;return normalize(uFace==0?vec3(1,-p.y,-p.x):uFace==1?vec3(-1,-p.y,p.x):uFace==2?vec3(p.x,1,p.y):uFace==3?vec3(p.x,-1,-p.y):uFace==4?vec3(p.x,-p.y,1):vec3(-p.x,-p.y,-1));}
vec2 uvOf(vec3 d){return vec2(.5+atan(d.x,-d.z)/(2.*PI),acos(clamp(d.y,-1.,1.))/PI);}
void main(){vec3 n=fdir(vUV); if(uRough<.01){o=vec4(textureLod(tEq,uvOf(n),0.).rgb,1);return;}
 float s=n.z>=0.?1.:-1.,A=-1./(s+n.z),b=n.x*n.y*A;mat3 B=mat3(vec3(1.+s*n.x*n.x*A,s*b,-s*n.x),vec3(b,s+n.y*n.y*A,-n.y),n);
 float a=uRough*uRough;vec3 c=vec3(0);float w=0.;const int S=96;
 for(int i=0;i<S;i++){float u=(float(i)+.5)/float(S),v=fract(float(i)*.61803398875+.37);float ct=sqrt((1.-u)/(1.+(a*a-1.)*u)),st=sqrt(1.-ct*ct),p=v*2.*PI;vec3 h=B*vec3(st*cos(p),st*sin(p),ct),l=2.*dot(n,h)*h-n;float nl=dot(n,l);
  if(nl>0.){float d=(ct*a*a-ct)*ct+1.,pdf=a*a/(PI*d*d)*.25;float om=1./(float(S)*pdf+1e-5),op=4.*PI/(512.*256.*.6);float lod=max(0.,.5*log2(om/op)+.6);c+=min(textureLod(tEq,uvOf(l),lod).rgb,vec3(400))*nl;w+=nl;}}
 o=vec4(c/w,1);}`;
export class Environment {
  constructor(gl, base) { this.gl = gl; this.url = base + 'env/'; this.pPre = new Program(gl, 'prefilter', FULL_VS, PRE_FS); this.cache = {}; this.used = []; this.yaw = 0; this.view = 0; /* direction of the camera round the person, in radians */ this.version = 0; this.hold = null; /* a promise while a photo is made: what has arrived meanwhile waits for its end */ }
  async load() { this.index = await download(this.url + 'index.json', r => r.json()); this.list = this.index.envs; for (const m of this.list) Object.assign(m, CAMERA, { warmth: Math.min(.3, Math.max(-.3, -.06 - Math.log(m.sh[0][0] / m.sh[0][2]))) /* white balance: takes back most of the colour of the light, as a camera does */ }); if (!this.list.some(e => e.id === 'studio')) this.list.unshift({ id: 'studio', label: 'Dark studio', height: 1.6, make: studio }); }
  /** Loads and activates an environment. Resolves once it is on the GPU. */
  async set(id) {
    const m = this.list.find(e => e.id === id) || this.list[0]; this.wanted = m.id; const c = await (this.cache[m.id] ||= this._load(m).catch(e => { delete this.cache[m.id]; throw e; })); // the promise is kept: asking twice does not load twice
    while (this.hold) await this.hold; const late = this.wanted !== m.id; if (!late) { this.cur = c; this.version++; } this.used = [...new Set(late ? [...this.used, m.id] : [m.id, ...this.used])]; // a place that somebody has already clicked away from is the first to go
    const keep = this.used.filter((x, i) => i < KEEP || x === this.wanted), out = this.used.filter(x => !keep.includes(x)); this.used = keep; for (const x of out) { const p = this.cache[x]; delete this.cache[x]; p?.then(o => { if (o.model) freeModel(this.gl, o.model); freeTex(this.gl, o.cube); return o.wait; }).then(t => freeTex(this.gl, t)).catch(() => {}); } return this.cur;
  }
  /** m.bytes: a light that was worked out here (photo/stand.js) and not loaded. It has no walls, so it only goes with a plain backdrop. */
  async _load(m) {
    if (m.make && !m.bytes) Object.assign(m, m.make(this.index.size)); const gl = this.gl, [bin, model] = m.bytes ? [m.bytes] : await Promise.all([fetchBytes(this.url + m.id + '.bin'), loadModel(gl, this.url + m.id, m.room)]);
    const q = new Uint8Array(bin), [w, h] = this.index.size, f = new Float32Array(w * h * 4), lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { const e = q[i * 4 + 3] ? Math.pow(2, q[i * 4 + 3] - 136) : 0; for (let k = 0; k < 3; k++) f[i * 4 + k] = (q[i * 4 + k] + .5) * e; f[i * 4 + 3] = 1; lum[i] = .2126 * f[i * 4] + .7152 * f[i * 4 + 1] + .0722 * f[i * 4 + 2]; }
    const eq = { tex: gl.createTexture(), target: gl.TEXTURE_2D, w, h, wrapT: 'clamp' }; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, eq.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, f); sampling(gl, eq, { filter: 'mip', wrap: 'repeat' });
    const cube = { tex: gl.createTexture(), target: gl.TEXTURE_CUBE_MAP }; gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube.tex); gl.texStorage2D(gl.TEXTURE_CUBE_MAP, MIPS, gl.RGBA16F, N, N);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const fb = gl.createFramebuffer(); for (let k = 0; k < MIPS; k++) for (let s = 0; s < 6; s++) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + s, cube.tex, k); fullscreen(gl, this.pPre, { fb, w: N >> k, h: N >> k }, { tEq: eq, uFace: s, uRough: k / (MIPS - 1) }); }
    gl.deleteFramebuffer(fb); freeTex(gl, eq); return { meta: m, cube, model, f, cdf: cdf(lum, w, h), w, h };
  }
  /** The floor seen from above, only fetched once somebody looks at the whole person. Resolves when it is on the GPU. */
  floor() { const c = this.cur; return c.wait ||= imageTexture(this.gl, `${this.url}${c.meta.id}_floor.webp`, { wrap: 'mirror', aniso: 8 }).then(async t => { while (this.hold) await this.hold; return c.floor = t; }).catch(e => { console.warn(e); setTimeout(() => { c.wait = null; }, 15000); /* asked for on every frame, so not at once */ return null; }); }
  get maxMip() { return MIPS - 1; }
  /** cos/sin of the rotation that turns world directions into environment directions; extra = user rotation in radians */
  rot() { const t = -((this.cur.meta.behind - .5) * 2 * Math.PI + this.yaw + (this.cur.meta.follow ? this.view - (1 - this.cur.meta.follow) * Math.sin(this.view) : 0)); /* the lamps of a studio stand by the camera: walking round somebody is like turning them on their chair */ return [Math.cos(t), Math.sin(t)]; }
  /** How bright a white face would be here, cheek to cheek, from which a camera finds its exposure. */
  onFace() {
    const { sh, lights } = this.cur.meta, [c, s] = this.rot(); let y = 0; for (const a of [-.7, 0, .7]) { const n = [Math.sin(a), 0, Math.cos(a)], d = [c * n[0] + s * n[2], 0, c * n[2] - s * n[0]], Y = [.282095, 0, .488603 * d[2], .488603 * d[0], 0, 0, .315392 * (3 * d[2] * d[2] - 1), 1.092548 * d[0] * d[2], .546274 * d[0] * d[0]], lum = v => .2126 * v[0] + .7152 * v[1] + .0722 * v[2];
      for (let i = 0; i < 9; i++) y += lum(sh[i]) * Y[i]; for (const l of lights) y += lum(l.irr) / Math.PI * Math.max(0, d[0] * l.dir[0] + d[2] * l.dir[2]); } return Math.max(y / 3, .01) * (this.cur.meta.level || 1);
  }
  toWorld(d) { const [c, s] = this.rot(); return [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]]; }
  /** Draws a direction proportional to brightness. u,v in 0..1. Returns world direction and radiance/pdf. */
  sample(u, v) {
    const { cdf: C, w, h, f } = this.cur; const y = bin(C.rows, 0, h, u), x = bin(C.cols, y * w, w, v); const i = (y * w + x), py = C.rows[y] - (y ? C.rows[y - 1] : 0), px = C.cols[i] - (x ? C.cols[i - 1] : 0);
    const la = Math.PI / 2 - (y + .5) / h * Math.PI, ph = ((x + .5) / w - .5) * 2 * Math.PI, cl = Math.cos(la), sa = cl * (Math.PI / h) * (2 * Math.PI / w), pdf = Math.max(px * py / sa, 1e-6);
    return { dir: this.toWorld([Math.sin(ph) * cl, Math.sin(la), -Math.cos(ph) * cl]), rad: [f[i * 4] / pdf, f[i * 4 + 1] / pdf, f[i * 4 + 2] / pdf] };
  }
}
function cdf(lum, w, h) {                    // mixes in a little uniform sampling so dark areas keep finite weight
  const rows = new Float64Array(h), cols = new Float64Array(w * h); let m = 0, A = 0; for (let y = 0; y < h; y++) { const s = Math.cos(Math.PI / 2 - (y + .5) / h * Math.PI); for (let x = 0; x < w; x++) { m += lum[y * w + x] * s; A += s; } } m /= A; let R = 0;
  for (let y = 0; y < h; y++) { const s = Math.cos(Math.PI / 2 - (y + .5) / h * Math.PI); let r = 0; for (let x = 0; x < w; x++) { r += (lum[y * w + x] + .15 * m) * s; cols[y * w + x] = r; } for (let x = 0; x < w; x++) cols[y * w + x] /= r; R += r; rows[y] = R; } for (let y = 0; y < h; y++) rows[y] /= R; return { rows, cols };
}
function bin(a, o, n, u) { let l = 0, r = n - 1; while (l < r) { const m = (l + r) >> 1; if (a[o + m] < u) l = m + 1; else r = m; } return l; }
