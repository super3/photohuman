// What the moving cloth lies on: for every sheet vertex the nearest place on its own part of the body (trunk or arm) and on the other one, so that a sleeve meets the trunk and the hem
// meets the arm. The nearest body vertex is followed from step to step through its neighbours, on the graphics chip. Trousers are a layer of their own height on the trunk.
import { W } from '../core/human.js';
import { texture, target, fullscreen, freeTarget, freeTex, Program, FULL_VS } from '../core/gl.js';
import { SW } from './sheet.js';
const { hypot, min, max, exp } = Math, TRUNK = 1, LEFT = 2, RIGHT = 4, SOFT = 6.4e-5; // SOFT: how far the planes of neighbouring body vertices blend, 2 * distance² in m²
const NEAREST = 5e-3, BESIDE = .012, PUSH = .004;         // cloth keeps the distance it was draped at, but no more than this: from the body it covers, from the other part; PUSH: how far the other part moves it in one step besides its own way

const COMMON = `uniform sampler2D tX,tPos,tPosP,tSkin,tGap;uniform usampler2D tRing;uniform float uF;
ivec2 at(uint i){return ivec2(int(i&511u),int(i>>9));}
vec3 body(uint i,float f){return mix(texelFetch(tPosP,at(i),0).xyz,texelFetch(tPos,at(i),0).xyz,f);}
uint near(uint i,int k){uint r=texelFetch(tRing,at(i),0)[k>>1];return (k&1)==0?r&65535u:r>>16;}`;
/** Two steps along the skin towards the sheet vertex, for its own part of the body (x) and the other one (y). Not where the vertex lies deep and straight behind the skin it covers: then an arm has just run
 *  into it, and looking for a nearer place would lead round to the far side of the arm. It stays with its place instead and is pushed back out where it came from. */
const FS_TRACK = COMMON + `uniform sampler2D tNear,tNrm;out vec4 o;
float walk(float from,float part,vec3 x,bool stay){uint b=uint(from);if(part<.5)return from;vec3 q=body(b,uF)-x;float d=dot(q,q),u=dot(texelFetch(tNrm,at(b),0).xyz,q);if(stay&&u>.012&&u*u>.5*d)return from;
 for(int h=0;h<2;h++){uint c=b;for(int k=0;k<8;k++){uint j=near(c,k);if((int(texelFetch(tSkin,at(j),0).x)&int(part))==0)continue;q=body(j,uF)-x;float e=dot(q,q);if(e<d){d=e;b=j;}}if(b==c)break;}return float(b);}
void main(){ivec2 t=ivec2(gl_FragCoord.xy);vec3 x=texelFetch(tX,t,0).xyz;vec4 n=texelFetch(tNear,t,0),g=texelFetch(tGap,t,0);o=vec4(walk(n.x,g.z,x,true),walk(n.y,g.w,x,false),0,0);}`;
/** Contact planes (normal, offset) and how far the body has slid there during the step. The planes of the vertices around are blended, so nothing jumps when the nearest one changes.
 *  At bent legs (uLap: how far bent, height of the hips) the lap lies higher than skin and trousers of somebody who stands, whose distances are all that is known here: below the belt the cloth therefore stays above its own resting shape, which bend.js has lifted off the lap, to within 3 mm.
 *  Cloth that slides over the trousers gets up to 3 mm more room there: what lay close below the belt would not clear it.
 *  Where trunk or arm ends, so does the plane: beside the last skin vertex it sinks away. And where the skeleton itself puts the
 *  cloth deep into the other part (a sleeve in the armpit), there is no use in keeping them apart: the cloth would be caught on the wrong side.
 *  Cloth that an arm squeezes against the trunk cannot please both. It stays in front of what it covers, and the other part pushes it only a little further with each step, not at all straight against the first: a few such vertices would keep the solver from ever coming to rest, and make the whole sheet jump. */
const FS_PLANES = COMMON + `uniform sampler2D tNear,tNrm,tHome,tRest;uniform float uD,uThick;uniform vec2 uLap;layout(location=0)out vec4 oA;layout(location=1)out vec4 oB;layout(location=2)out vec4 oC;layout(location=3)out vec4 oD;
void plane(float from,float part,float keep,float reach,vec3 x,out vec4 P,out vec4 S){P=vec4(0,1,0,-1e3);S=vec4(0);if(part<.5)return;uint b=uint(from);vec3 q=x-body(b,uF),q0=q;float d0=dot(q,q);if(d0>reach*reach)return;vec3 n=vec3(0),s=vec3(0);float f=0.,w=0.,rim=0.,c=0.;
 for(int k=-1;k<8;k++){uint j=k<0?b:near(b,k);vec4 a=texelFetch(tSkin,at(j),0);if((int(a.x)&int(part))==0){rim=1.;continue;}vec3 p=body(j,uF),m=texelFetch(tNrm,at(j),0).xyz;q=x-p;float u=exp(min(40.,(d0-dot(q,q))/${SOFT}));n+=u*m;f+=u*(dot(m,q)-a.y);s+=u*(p-body(j,uF-uD));w+=u;if(a.y>0.)c+=u;}
 float l=length(n);if(l<.3*w)return;n/=l;keep+=c/w*min(.003,.1*length(x-texelFetch(tHome,ivec2(gl_FragCoord.xy),0).xyz));P=vec4(n,dot(n,x)-f/w+keep-uThick-rim*1.5*max(0.,length(q0-n*dot(n,q0))-.006));S=vec4(s/w,1);}
void main(){ivec2 t=ivec2(gl_FragCoord.xy);vec3 x=texelFetch(tX,t,0).xyz;vec4 n=texelFetch(tNear,t,0),g=texelFetch(tGap,t,0);plane(n.x,g.z,g.x,.12,x,oA,oC);plane(n.y,g.w,g.y,.045,x,oB,oD);
 vec3 h=texelFetch(tHome,t,0).xyz;float lap=uLap.x*(1.-smoothstep(.08,.16,texelFetch(tRest,t,0).y-uLap.y));if(lap>0.&&g.z<1.5&&oA.w>-999.)oA.w=max(oA.w,dot(oA.xyz,h)-uThick-.003-.05*(1.-lap));if(oB.w<-999.)return;oB.w-=2.*max(0.,oB.w-.025-dot(oB.xyz,h));
 vec3 y=x;float r=1.;if(oA.w>-999.){y+=oA.xyz*max(0.,oA.w+uThick-dot(oA.xyz,x));r+=min(0.,dot(oA.xyz,oB.xyz));}oB.w=min(oB.w,dot(oB.xyz,y)-uThick+r*(${PUSH}+max(0.,dot(oD.xyz,oB.xyz))));}`;

export class Collider {
  constructor(gl, human) {
    this.gl = gl; this.h = human; const { skinIdx: I, skinWgt: V } = human.a, n = human.nBody, part = this.part = new Uint8Array(n), Y = human.template; this.pTrack = new Program(gl, 'cloth follow', FULL_VS, FS_TRACK); this.pPlanes = new Program(gl, 'cloth contact', FULL_VS, FS_PLANES);
    for (let i = 0; i < n; i++) { if (i < human.nHead && Y[i * 3 + 1] > 1.47) continue; /* the skin below the collar belongs to the head */ let a = 0, t = 0, r = 0; for (let k = 0; k < 4; k++) { const j = I[i * 4 + k], w = V[i * 4 + k]; t += w; if (human.isArm[j]) { a += w; if (human.arm(j) < 0) r += w; } } a /= t; /* thighs count as trunk: the hem of a top lies on them */ part[i] = (a < .6 ? TRUNK : 0) | (a > .25 ? r * 2 > a * t ? RIGHT : LEFT : 0); }
    this.skinAt = Uint32Array.from([...part.keys()].filter(i => part[i])); this.rows = Math.ceil(n / W); this.skin = new Float32Array(W * this.rows * 4); for (let i = 0; i < n; i++) this.skin[i * 4] = part[i]; this.tSkin = texture(gl, W, this.rows, 'RGBA32F', this.skin);
    this.near = [0, 1].map(() => target(gl, SW, SW, ['RGBA32F'])); this.out = target(gl, SW, SW, ['RGBA32F', 'RGBA32F', 'RGBA32F', 'RGBA32F']); this.flip = 0; this.tStart = texture(gl, SW, SW, 'RGBA32F', new Float32Array(SW * SW * 4)); this.tGap = texture(gl, SW, SW, 'RGBA32F', new Float32Array(SW * SW * 4)); this.pCopy = new Program(gl, 'cloth copy', FULL_VS, 'uniform sampler2D tIn;out vec4 o;void main(){o=texelFetch(tIn,ivec2(gl_FragCoord.xy),0);}');
  }
  get planes() { return this.out.tex.slice(0, 2); } get slip() { return this.out.tex.slice(2); }
  /** New shape of body or garments. g: the top, x: its sheet at rest, low: the trousers. */
  setShape(sheet, g, x, low) {
    const { h, part, skin, gl, skinAt } = this, { rest, a, nBody } = h, R = a.ring, n = sheet.n, N = new Float32Array(nBody * 3), cov = new Float32Array(nBody), T = [0, 1].map(() => new Float32Array(SW * SW * 4)), [start, gap] = T;
    for (const i of skinAt) { const o = i * 3; let X = 0, Y = 0, Z = 0, j = R[i * 8 + 7] * 3, p = rest[j] - rest[o], q = rest[j + 1] - rest[o + 1], r = rest[j + 2] - rest[o + 2]; for (let k = 0; k < 8; k++) { j = R[i * 8 + k] * 3; const u = rest[j] - rest[o], v = rest[j + 1] - rest[o + 1], w = rest[j + 2] - rest[o + 2]; X += q * w - r * v; Y += r * u - p * w; Z += p * v - q * u; p = u; q = v; r = w; } const l = hypot(X, Y, Z) || 1; N[o] = X / l; N[o + 1] = Y / l; N[o + 2] = Z / l; }
    if (low) { // how far the trousers stand off the skin, seen from each skin vertex under them
      const o = low.off * 3; for (let i = 0; i < low.n; i++) { if (low.base[i * 3 + 1] < .6) continue; for (let k = 0; k < 4; k++) { const b = low.bindIdx[i * 4 + k]; if (low.bindWgt[i * 4 + k] < .15 || !(part[b] & TRUNK)) continue; let d = 0; for (let c = 0; c < 3; c++) d += (rest[o + i * 3 + c] - rest[b * 3 + c]) * N[b * 3 + c]; cov[b] = max(cov[b], min(.075, d)); /* 5 cm in the hollow of a back */ } }
      for (let r = 0; r < 3; r++) { const s = cov.slice(); for (const i of skinAt) { if (!(part[i] & TRUNK)) continue; let t = 0, c = 0; for (let k = 0; k < 8; k++) { const v = s[R[i * 8 + k]]; if (v > 0) { t += v; c++; } } if (c > 2) cov[i] = max(s[i], (s[i] > 0 ? s[i] + t / c : 2 * t / c) / 2); } }
    }
    for (let i = 0; i < nBody; i++) skin[i * 4 + 1] = cov[i]; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tSkin.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, this.rows, gl.RGBA, gl.FLOAT, skin);
    const D = (b, i) => (rest[b * 3] - x[i * 3]) ** 2 + (rest[b * 3 + 1] - x[i * 3 + 1]) ** 2 + (rest[b * 3 + 2] - x[i * 3 + 2]) ** 2, few = this.few ||= [TRUNK, LEFT, RIGHT].map(p => { let c = 0; return skinAt.filter(i => part[i] & p && c++ % 5 === 0); });
    const walk = (b, p, i) => { let d = D(b, i); for (let more = true; more;) { more = false; for (let k = 0, c = b; k < 8; k++) { const j = R[c * 8 + k]; if (part[j] & p) { const e = D(j, i); if (e < d - 1e-12) { d = e; b = j; more = true; } } } } return b; };
    /** Distance from the blended surface, the same sum as in the shader. */
    const dist = (b, p, i) => { const d0 = D(b, i); let f = 0, w = 0; for (let k = -1; k < 8; k++) { const j = k < 0 ? b : R[b * 8 + k]; if (!(part[j] & p)) continue; const u = exp((d0 - D(j, i)) / SOFT); let e = -cov[j]; for (let c = 0; c < 3; c++) e += N[j * 3 + c] * (x[i * 3 + c] - rest[j * 3 + c]); f += u * e; w += u; } return f / w; };
    const search = (p, i) => { let b = 0, d = 9; for (const j of few[p >> 1]) { const e = D(j, i); if (e < d) { d = e; b = j; } } return walk(b, p, i); };
    for (let i = 0; i < n; i++) {
      const K = sheet.kind[i], side = x[i * 3] > 0 ? LEFT : RIGHT, own = K ? K * 2 : TRUNK, other = K ? TRUNK : side, b0 = g.bindIdx[sheet.at[i * 3] * 4], b = part[b0] & own ? walk(b0, own, i) : search(own, i), c = search(other, i), q = i * 4;
      start[q] = b; start[q + 1] = c; gap[q] = min(NEAREST, dist(b, own, i)); gap[q + 1] = min(BESIDE, dist(c, other, i)); gap[q + 2] = own; gap[q + 3] = other;
    }
    [this.tStart, this.tGap].forEach((t, k) => { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SW, SW, gl.RGBA, gl.FLOAT, T[k]); }); this.reset();
  }
  /** Back to the places that were nearest at rest. */
  reset() { fullscreen(this.gl, this.pCopy, this.near[this.flip], { tIn: this.tStart }); }
  /** Follows the cloth x to its nearest places and writes planes and slip. home: where the skeleton would put the cloth, rest: the shape it has there while standing; lap: see FS_PLANES; f: where in the frame this step ends, d: its length, both in frames. */
  find(x, home, f, d, thick, rows, rest, lap) {
    const { gl, h } = this, U = { tX: x, tHome: home, tPos: h.posTex, tPosP: h.prevPosTex, tNrm: h.nrmTex, tSkin: this.tSkin, tGap: this.tGap, tRing: h.tRing, tNear: this.near[this.flip].tex[0], uF: f, uD: d, uThick: thick, tRest: rest, uLap: lap }, vp = [0, 0, SW, rows]; this.flip ^= 1;
    fullscreen(gl, this.pTrack, this.near[this.flip], U, vp); fullscreen(gl, this.pPlanes, this.out, { ...U, tNear: this.near[this.flip].tex[0] }, vp);
  }
  dispose() { const gl = this.gl; for (const t of [...this.near, this.out]) freeTarget(gl, t); for (const t of [this.tSkin, this.tStart, this.tGap]) freeTex(gl, t); }
}
