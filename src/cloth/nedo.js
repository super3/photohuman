// Cloth solver: NeDO, the Neural Deformable Optimizer (Zhou et al., https://zhoujingyu.com/nedo/), in WebGL2 fragment passes.
// Every substep looks for the positions with the least energy (inertia, weight, stretching, bending, contact). Instead of solving equations a small network sees
// the slope of that energy at each vertex and its neighbours, the slope before and the last move, and says where to go next. A few such rounds do.
// Ported from three-drape by Serdar Öztürk and NeDO by Jingyu Zhou et al. (both Apache 2.0, see docs/CREDITS.md). What is different here: fragment passes that write
// up to four textures instead of compute shaders, one pass for the whole slope and one for nearly the whole network, bends that rest at an angle, vertices that are only
// partly held, contact planes that move within a step. Cloth does not feel itself.
import { texture, Program, fullscreen, freeTex, FULL_VS } from '../core/gl.js';
const W = 64, Q = 12, NONE = 0xffffffff;      // texels per row; the network's 48 numbers per vertex in groups of four
/** Material in N/m, kg and seconds. fold: how much harder sharp folds get, the force grows by 1 + fold * angle²; above 0 cloth cannot be folded flat, which nothing here would undo again. thickness: how far cloth stays off a surface (m); slide: speed below which it sticks (m/s); hold: how fast half-held vertices return (rad/s); smooth: 0..1, evens out neighbours' speeds; damping: how
 *  fast speed is lost (1/s); follow: how far the first guess goes along with the body instead of flying on (needs `home`): 0 swings a little too far when rounds are few, 1 much too little. */
export const CLOTH = { stretch: 10, area: 20, bend: 1e-3, fold: 0, friction: .6, thickness: .002, contact: 1000, slide: .01, damping: 0, smooth: 0, hold: 20, follow: .25, stick: true, lift: true };

const LIMIT = Math.log(.0085);                // a round starts from steps of at most this size (m), as in NeDO
const row = f => Array.from({ length: Q }, (_, k) => f(k)), J = [...'xyzw'], lines = f => row(f).join('\n');
const COMMON = `uniform int uN; vec4 T(sampler2D t,ivec2 p){ return texelFetch(t,p,0); } ivec2 at(uint i){ return ivec2(i&63u,i>>6); }
bool nobody(ivec2 p){ return p.y*64+p.x>=uN; } bool good(float v){ return v<1e15; }\n`;
/** Mean slope of all free vertices, from the 8 x 8 partial sums (vertex shader). */
const RMS = `uniform sampler2D tSum; uniform int uCells; uniform float uFree;
float rms(){ float s=0.; for(int y=0;y<uCells;y++) for(int x=0;x<8;x++) s+=texelFetch(tSum,ivec2(x,y),0).x; s=sqrt(s/(3.*uFree)); return s<1e29? max(s,1e-30) : 1e30; }\n`;
const TRI = 'gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);';
/** a = plane, l = how far the surface moves in the whole step; the plane of a substep lies uAhead of that way before its end. */
const PLANE = `uniform sampler2D tA,tB,tLA,tLB; uniform vec4 uTouch; uniform vec2 uWay; // thickness, stiffness, friction, sticking length; share of a substep, share still ahead
float gap(vec3 x,vec4 a,vec3 l){ return dot(a.xyz,x)-a.w+uWay.y*dot(a.xyz,l); }\n`;

const LOAD = COMMON + `uniform sampler2D tV,tPA,tPB,tSA,tSB; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; layout(location=3) out vec4 d;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); if(nobody(p)){ a=b=vec4(0,0,0,-1e3); c=d=vec4(0); return; } p=at(uint(T(tV,p).w)); a=T(tPA,p); b=T(tPB,p); c=T(tSA,p); d=T(tSB,p); }`;
const RESET = COMMON + `uniform sampler2D tV,tTo; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); a=nobody(p)? vec4(0,0,0,1) : vec4(T(tTo,at(uint(T(tV,p).w))).xyz,1.); b=c=vec4(0); }`;
const OUT = `uniform sampler2D tX,tTo; uniform usampler2D tM; out vec4 o;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); uint i=texelFetch(tM,p,0).x; o=vec4((i==${NONE}u? texelFetch(tTo,p,0) : texelFetch(tX,ivec2(i&63u,i>>6),0)).xyz,1.); }`;

// Start of a substep: where each vertex would fly by itself, the pull towards that (goal: place and stiffness, 0 = held), and the first guess.
const BEGIN_VS = `uniform sampler2D tX,tC,tU,tL; uniform float uScale; flat out vec4 fS; void main(){ ${TRI} ivec2 o=ivec2(0); bool again=texelFetch(tX,o,0).w>.5;
 fS=again? vec4(vec3(uScale),1.) : vec4(texelFetch(tC,o,0).w,texelFetch(tU,o,0).w,texelFetch(tL,o,0).w,0.); }`;
const BEGIN = COMMON + PLANE + `uniform sampler2D tV,tX,tS,tU,tL,tTo,tFrom,tHome,tHomeP,tPull; uniform usampler2D tI; uniform vec4 uG,uDt; uniform vec3 uHold; flat in vec4 fS; // weight, its share in the first guess; dt, damping, smoothing, follow; hold, lift, stick
layout(location=0) out vec4 cand; layout(location=1) out vec4 move; layout(location=2) out vec4 last; layout(location=3) out vec4 goal;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); cand=move=last=goal=vec4(0); cand.w=fS.x; move.w=fS.y; last.w=fS.z; if(nobody(p)) return;
 vec4 v=T(tV,p); ivec2 c=at(uint(v.w)); vec3 to=mix(T(tTo,c).xyz,T(tFrom,c).xyz,uWay.y); if(v.y>.999){ cand.xyz=goal.xyz=to; return; }
 if(fS.w<.5){ move.xyz=T(tU,p).xyz; last.xyz=T(tL,p).xyz; }
 vec3 x=T(tX,p).xyz; vec4 s=T(tS,p); vec3 own=s.xyz;
 if(uDt.z>0.){ vec3 m=own; int d=int(v.z); for(int k=0;k<d;k++){ uvec4 e=texelFetch(tI,ivec2(p.x+64*(k>>1),p.y),0); m+=T(tS,at((k&1)==0? e.x : e.z)).xyz; } own+=uDt.z*(m/float(d+1)-own); }
 vec3 y=x+uDt.x*uDt.y*own; if(uHold.y>0.){ vec4 a=T(tA,p); if(a.w>-999.) y+=max(uHold.y-gap(y,a,T(tLA,p).xyz),0.)*a.xyz; a=T(tB,p); if(a.w>-999.) y+=max(uHold.y-gap(y,a,T(tLB,p).xyz),0.)*a.xyz; } // starts outside the body
 float g=length(uG.xyz), k=v.x/(uDt.x*uDt.x), h=v.x*uHold.x*v.y/(1.-v.y);
 goal=vec4((k*y+v.x*(uG.xyz+T(tPull,c).xyz)+h*to)/(k+h),k+h); cand.xyz=y; if(g>0.) cand.xyz+=clamp((dot(s.xyz,uG.xyz)/g-s.w)*uDt.x,0.,g*uDt.x*uDt.x)*uG.xyz/g; // what fell faster before goes on falling
 if(uDt.w>0.) cand.xyz+=uDt.w*(x+uWay.x*(T(tHome,c).xyz-T(tHomeP,c).xyz)-cand.xyz); }`;

// The slope of the energy at each vertex. Its triangles and hinges are worked out right here, more than once each, which saves the passes that would store and collect them.
const SLOPE = COMMON + PLANE + `uniform sampler2D tV,tC,tG,tX,tF,tH,tK; uniform usampler2D tI; uniform vec4 uM; uniform float uFold; out vec4 o; // shear, area stiffness, slope of a collapsed triangle, bending
vec3 at3(uint i){ return T(tC,at(i)).xyz; }
vec3 touch(vec3 x,vec4 a,vec3 l,vec3 way){ float h=max(uTouch.x-gap(x,a,l),0.), f=uTouch.y*h*h/uTouch.x; if(!(f>0.)) return vec3(0); vec3 t=way-l*uWay.x; t-=dot(t,a.xyz)*a.xyz; float s=length(t), q=min(s/uTouch.w,1.);
 return s>0.? uTouch.z*f*q*(2.-q)*t/s-f*a.xyz : -f*a.xyz; }
vec3 stretch(vec3 a,vec3 b,vec4 m){ vec3 f=a*m.x, g=a*m.y+b*m.z, c=cross(f,g); float d=dot(c,c), r=sqrt(max(d,1e-20)), e=2.*(d<1e-20? uM.z : (uM.y*(r-1.)-uM.x)/(2.*r)); vec3 p=uM.x*f+e*cross(g,c), q=uM.x*g+e*cross(c,f); return -m.w*(p*m.x+q*(m.y+m.z)); }
/** Hinge with the edge e; n, m: normals of its two sides as long as twice their area; w: weight, angle at rest. Returns the turning force, 0 where a side has collapsed. */
float turn(vec3 n,vec3 m,vec3 e,vec2 w){ if(w.x==0.) return 0.; float l=length(e), a=dot(n,n), b=dot(m,m); if(a<1e-12||b<1e-12||l<1e-6) return 0.; float t=atan(dot(e,cross(n,m))/l,dot(n,m))-w.y; t-=6.2831853*round(t/6.2831853); return w.x*uM.w*t*(1.+uFold*t*t); }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=vec4(0); if(nobody(p)) return; vec4 v=T(tV,p), y=T(tG,p); if(y.w<=0.) return; vec3 x=T(tC,p).xyz, g=y.w*(x-y.xyz);
 vec4 a=T(tA,p), b=T(tB,p); if(max(a.w,b.w)>-999.){ vec3 way=x-T(tX,p).xyz+T(tK,p).xyz; if(a.w>-999.) g+=touch(x,a,T(tLA,p).xyz,way); if(b.w>-999.) g+=touch(x,b,T(tLB,p).xyz,way); }
 int d=int(v.z); uvec4 e=texelFetch(tI,p,0), l=e; if(d>2) l=texelFetch(tI,ivec2(p.x+64*((d-1)>>1),p.y),0); uint first=e.x; vec3 B=at3((d&1)==0? l.z : l.x)-x, C=at3(first)-x, start=C, nb=cross(B,C); // side before, spoke
 for(int k=0;k<d;k++){ if(k>0&&(k&1)==0) e=texelFetch(tI,ivec2(p.x+64*(k>>1),p.y),0); uint far=(k&1)==0? e.y : e.w; ivec2 s=ivec2(p.x+64*k,p.y); vec4 f=T(tF,s), h=T(tH,s);
  vec3 D=start; if(k+1<d) D=at3((k&1)==0? e.z : texelFetch(tI,ivec2(p.x+64*((k+1)>>1),p.y),0).x)-x; vec3 nc=cross(C,D);
  if(f.w>0.) g+=stretch(C,D,f);
  float w=turn(nb,nc,-C,h.xy); if(w!=0.){ float r=length(C); g+=w/r*(dot(C-B,C)*nb/dot(nb,nb)+dot(C-D,C)*nc/dot(nc,nc)); } // the edge that leaves from here
  if(h.z>0.){ vec3 E=at3(far)-x, u=D-C, m=cross(D-E,C-E); w=turn(nc,m,u,h.zw); g-=w*length(u)*nc/dot(nc,nc); }                 // the edge across
  B=C; C=D; nb=nc; }
 o=vec4(g,0.); }`;
const SUM = COMMON + `uniform sampler2D tR; out vec4 o; void main(){ ivec2 b=ivec2(gl_FragCoord.xy)*8; vec2 s=vec2(0); for(int k=0;k<64;k+=4){ ivec2 q=b+ivec2(k&7,k>>3); vec3 g=T(tR,q).xyz, h=T(tR,q+ivec2(1,0)).xyz, i=T(tR,q+ivec2(2,0)).xyz, j=T(tR,q+ivec2(3,0)).xyz; vec4 d=vec4(dot(g,g),dot(h,h),dot(i,i),dot(j,j)); s+=vec2(dot(d,vec4(1)),dot(sqrt(d),vec4(1))); } o=vec4(s,0,0); }`; // squares and lengths

// ---------------------------------------------------------------- the network
const ACT = `vec3 squash(vec3 v){ return tanh(clamp(v,-20.,20.)); } vec4 silu(vec4 v){ return v/(1.+exp(-v)); }
vec4 gelu(vec4 v){ vec4 a=abs(v)*.70710678, t=1./(1.+.3275911*a); return .5*v*(1.+sign(v)*(1.-((((1.061405429*t-1.453152027)*t+1.421413741)*t-.284496736)*t+.254829592)*t*exp(-a*a))); }\n`;
/** GLSL: sum of weights W(o), W(o + 1)… times the numbers in v0 … v11 */
const dot48 = (W, o, v) => row(c => J.map((j, i) => `${W}(${o}+${4 * c + i})*${v}${c}.${j}`).join('+')).join('+');
/** GLSL for a layer: into(k, 'w[k]') for each group of outputs from `first` on. A loop, because written out in full some compilers take a minute. */
const layer = (w, name, v, into, first = 0, n = Q) => `{ vec4 w[${n}]; for(int r=0;r<${n};r++) w[r]=A(${w.at[name + '_b'] + first}+r)+${dot48('A', `${w.at[name] + first * 4 * Q}+r*${4 * Q}`, v)}; ${Array.from({ length: n }, (_, k) => into(k, `w[${k}]`)).join(' ')} }`;
/** Centres and scales v0… to unit variance; f is the variable that receives the factor. */
const norm = (v, f) => `float ${f}m=dot(${row(k => v + k).join('+')},vec4(1))/48.; ${row(k => `${v}${k}-=${f}m;`).join('')} float ${f}=inversesqrt((${row(k => `dot(${v}${k},${v}${k})`).join('+')})/48.+1e-5);`;
const ENCODE_VS = RMS + `uniform sampler2D tC,tU,tL; flat out vec4 fS; void main(){ ${TRI} ivec2 o=ivec2(0); fS=vec4(exp(-vec3(texelFetch(tC,o,0).w,texelFetch(tU,o,0).w,texelFetch(tL,o,0).w)),1./rms()); }`;
/** What a vertex knows, spread over 48 numbers; three texels side by side with four groups each. */
const ENCODE = w => COMMON + w.glsl + ACT + `uniform sampler2D tR,tL,tU; flat in vec4 fS; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); int tile=p.x>>6; p.x&=63; o0=o1=o2=o3=vec4(0); if(nobody(p)) return;
 vec3 g=10.*squash(T(tR,p).xyz*fS.w*.1), l=10.*squash(T(tL,p).xyz*fS.w*.1), u=10.*squash(T(tU,p).xyz*fS.xyz*.1); float f[9]=float[9](g.x,g.y,g.z,l.x,l.y,l.z,u.x,u.y,u.z);
${lines(r => `vec4 v${r}=silu(A(${w.at.in1_b + r})+${Array.from({ length: 9 }, (_, j) => `A(${w.at.in1 + r * 9 + j})*f[${j}]`).join('+')});`)}
${[0, 1, 2].map(t => `${t ? 'else ' : ''}if(tile==${t}) ${layer(w, 'in2', 'v', (k, x) => `o${k}=${x};`, 4 * t, 4)}`).join('\n')} }`;
/** The rest: mean over the neighbours, wide layer, direction. Also passes on the 48 numbers in 8 bits each, rounded up or down in turn so that their mean over all vertices stays exact. */
const THINK = w => COMMON + w.glsl + ACT + `uniform sampler2D tV,tE0,tE1,tE2,tE3; uniform usampler2D tI; layout(location=0) out vec4 dir; layout(location=1) out uvec4 y0; layout(location=2) out uvec4 y1; layout(location=3) out uvec4 y2;
vec4 lot; uint pack(vec4 v){ uvec4 u=uvec4(clamp(v*18.+128.+lot,0.,255.)); return u.x|u.y<<8|u.z<<16|u.w<<24; }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); dir=vec4(0); y0=y1=y2=uvec4(0); if(nobody(p)) return; int d=int(T(tV,p).z);
 vec4 ${row(k => `x${k}`)}, ${row(k => `n${k}=vec4(0)`)};
 for(int k=-1;k<d;k++){ ivec2 c=p; if(k>=0){ uvec4 e=texelFetch(tI,ivec2(p.x+64*(k>>1),p.y),0); c=at((k&1)==0? e.x : e.z); }
  ${row(k => `vec4 t${k}=T(tE${k & 3},c+ivec2(${64 * (k >> 2)},0));`).join(' ')}
  ${norm('t', 's')} ${row(k => `n${k}+=t${k}*s;`).join('')} if(k<0){ ${row(k => `x${k}=t${k}+sm;`).join('')} } }
 float s=1./float(d+1); ${row(k => `n${k}*=s;`).join('')}
${layer(w, 'mean', 'n', (k, x) => `x${k}+=${x};`)}
 ${row(k => `n${k}=x${k};`).join('')} ${norm('n', 'z')} ${row(k => `n${k}*=z; x${k}+=A(${w.at.narrow_b + k});`).join('')}
${['M0', 'M1'].map(M => ` for(int i=0;i<${2 * Q};i++){ int k=i*${1 + 8 * Q}; vec4 q=gelu(${M}(k)+${dot48(M, 'k+1', 'n')}); ${row(r => `x${r}+=${J.map((j, i) => `${M}(k+${1 + 4 * Q + 4 * r + i})*q.${j}`).join('+')};`).join(' ')} }`).join('\n')}
 ${norm('x', 'o')} ${row(k => `x${k}*=o;`).join('')}
 float i=float(p.y*64+p.x); lot=fract(i*.61803399+vec4(0,.25,.5,.75)); y0=uvec4(pack(x0),pack(x1),pack(x2),pack(x3)); y1=uvec4(pack(x4),pack(x5),pack(x6),pack(x7)); y2=uvec4(pack(x8),pack(x9),pack(x10),pack(x11));
${layer(w, 'dir1', 'x', (k, x) => `n${k}=silu(${x});`)}
 dir=vec4(squash((A(${w.at.dir2_b})+${dot48('A', w.at.dir2, 'n')}).xyz),0.); }`;
const POOL = COMMON + `uniform highp usampler2D tY0,tY1,tY2; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3; vec4 un(uint u){ return vec4(uvec4(u,u>>8,u>>16,u>>24)&255u)-128.; }
void main(){ ivec2 b=ivec2(gl_FragCoord.xy); int t=b.x>>3; b=ivec2(b.x&7,b.y)*8; o0=o1=o2=o3=vec4(0); for(int k=0;k<64;k++){ ivec2 q=b+ivec2(k&7,k>>3); if(nobody(q)) break; uvec4 y=t==0? texelFetch(tY0,q,0) : t==1? texelFetch(tY1,q,0) : texelFetch(tY2,q,0);
 o0+=un(y.x); o1+=un(y.y); o2+=un(y.z); o3+=un(y.w); } }`;
/** One look at the whole sheet decides how large the step is, per axis; then everybody moves. The step sizes and the smallest slope so far ride along in the fourth channels. */
const MOVE_VS = w => RMS + w.glsl + ACT + `uniform sampler2D tP0,tP1,tP2,tP3,tC,tU,tL,tZ; uniform int uN; uniform vec3 uScale; flat out vec3 fE,fS; flat out vec2 fB; void main(){ ${TRI} ${row(k => `vec4 x${k}=vec4(0);`).join('')}
 for(int y=0;y<uCells;y++) for(int x=0;x<8;x++){ ${row(k => `x${k}+=texelFetch(tP${k & 3},ivec2(x+${8 * (k >> 2)},y),0);`).join(' ')} } float s=1./(18.*float(uN)); ${row(k => `x${k}*=s;`).join('')}
 vec4 ${row(k => 'n' + k)}; ${layer(w, 'scale1', 'x', (k, x) => `n${k}=silu(${x});`)}
 vec3 c=(A(${w.at.scale2_b})+${dot48('A', w.at.scale2, 'n')}).xyz; ivec2 o=ivec2(0); vec3 l=max(vec3(texelFetch(tC,o,0).w,texelFetch(tU,o,0).w,texelFetch(tL,o,0).w)+2.*squash(c*.5)-1.,-20.);
 fE=exp(l); fS=min(l,uScale.y); float r=rms(), low=uScale.z>0.? 1e30 : texelFetch(tZ,o,0).w; fB=vec2(r<low? 1. : 0.,min(r,low)); }`;
const MOVE = COMMON + `uniform sampler2D tC,tR,tG,tD,tZ; flat in vec3 fE,fS; flat in vec2 fB; layout(location=0) out vec4 cand; layout(location=1) out vec4 move; layout(location=2) out vec4 last; layout(location=3) out vec4 best;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec3 x=T(tC,p).xyz; cand=vec4(x,fS.x); move=vec4(0,0,0,fS.y); last=vec4(T(tR,p).xyz,fS.z); best=vec4(fB.x>.5? x : T(tZ,p).xyz,fB.y); if(nobody(p)||T(tG,p).w<=0.) return; move.xyz=fE*T(tD,p).xyz; cand.xyz+=move.xyz; }`;

// End of a substep. If the last slope is much steeper than the gentlest one, and as steep as if the whole sheet were stretched by some percent, the network has run away: go back to the
// gentlest place and start with small steps again. (three-drape only compares the two, which also stops a sheet that has just begun to fall.) A sheet that is torn far apart, for instance by a
// body that jumps, is more than a few rounds can mend: the steeper the slope still is at the place taken, the more
// of the way it is taken home. That goes by the mean length of the slope, not by its square: a few squeezed vertices are no torn sheet.
const END_VS = RMS + `uniform sampler2D tZ; uniform float uSteep; flat out vec2 fBad; void main(){ ${TRI} float r=rms(),z=texelFetch(tZ,ivec2(0),0).w,m=0.; for(int y=0;y<uCells;y++) for(int x=0;x<8;x++) m+=texelFetch(tSum,ivec2(x,y),0).y;
 bool bad=!(r<=max(.03*uSteep,3.*z)); fBad=vec2(bad,smoothstep(.3,1.2,(bad? z : min(r,m/(1.732*uFree)))/uSteep)); }`;
const END = COMMON + PLANE + `uniform sampler2D tV,tX,tS,tK,tC,tZ,tTo,tHome,tHomeP; uniform vec4 uG,uDt; uniform vec3 uHold; uniform bool uHome; flat in vec2 fBad; layout(location=0) out vec4 pos; layout(location=1) out vec4 speed; layout(location=2) out vec4 slip;
void side(inout vec3 go,vec3 x,vec3 y,vec4 a,vec3 l){ if(a.w>-999.&&gap(y,a,l)<uHold.y) go-=max(dot(go-l*uWay.x,a.xyz),0.)*a.xyz; } // pushed out of the body is no speed of its own
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); pos=vec4(0,0,0,fBad.x); speed=slip=vec4(0); if(nobody(p)) return; vec4 v=T(tV,p), s=T(tS,p), a=T(tA,p), b=T(tB,p); vec3 x=T(tX,p).xyz, z=T(tC,p).xyz;
 if(fBad.x>.5||!good(abs(z.x)+abs(z.y)+abs(z.z))) z=T(tZ,p).xyz; if(!good(abs(z.x)+abs(z.y)+abs(z.z))) z=x; if(!good(abs(z.x)+abs(z.y)+abs(z.z))) z=x=T(tTo,at(uint(v.w))).xyz;
 vec3 go=z-x, la=T(tLA,p).xyz, lb=T(tLB,p).xyz; pos.xyz=z; if(v.y<=.999&&uHold.y>0.){ vec3 y=x+uDt.x*uDt.y*s.xyz; side(go,x,y,a,la); side(go,x,y,b,lb); }
 if(uHome&&fBad.y>0.&&v.y<=.999){ ivec2 c=at(uint(v.w)); vec3 h=T(tHome,c).xyz, w=h-T(tHomeP,c).xyz; pos.xyz=mix(z,h-uWay.y*w,fBad.y); go=mix(go,w*uWay.x,fBad.y); }
 float g=length(uG.xyz); speed=vec4(go/uDt.x,g>0.? dot(s.xyz,uG.xyz)/g : 0.); bool ta=a.w>-999.&&gap(z,a,la)<uTouch.x, tb=b.w>-999.&&gap(z,b,lb)<uTouch.x;
 if(uHold.z>0.&&(ta||tb)){ vec3 k=z-x-(tb? lb : la)*uWay.x+T(tK,p).xyz; float n=length(k); slip.xyz=n>uTouch.w? k*uTouch.w/n : k; } } // what it slid and still pulls back`;

export class Nedo {
  /** weights: 'uniform' or 'texture'; left out, the better one for this chip: some load a constant once for all pixels they work on, Apple's and phones' load it for every pixel, which textures do faster (and software renderers compile for a minute with uniforms). */
  static async load(gl, url = 'assets/', { weights } = {}) {
    const s = new Nedo(); s.gl = gl; const r = await fetch(url + 'cloth/nedo.bin'); if (!r.ok) throw new Error(`${r.status} nedo.bin`); s._weights(await r.arrayBuffer(), weights); s._programs();
    const X = gl.getExtension('KHR_parallel_shader_compile'); if (X) while (Object.values(s.p).some(p => !gl.getProgramParameter(p.p, X.COMPLETION_STATUS_KHR))) { if (gl.isContextLost()) throw new Error('context lost'); await new Promise(f => setTimeout(f, 30)); }
    for (const p of Object.values(s.p)) { p.finish(); p.names = Object.keys({ ...p.s, ...p.u }); ['Net', 'Wide0', 'Wide1'].forEach((n, k) => { const b = gl.getUniformBlockIndex(p.p, n); if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, b, k + 1); }); } return s;
  }
  _weights(buf, how) {
    const gl = this.gl, n = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))); if (h.width !== 4 * Q) throw new Error(`network of width ${h.width}`);
    const half = new Uint16Array(buf.slice(8 + n)), w = this.w = { at: h.at, scale: Math.log(h.scale) }, net = h.at.mlp, wide = (half.length / 4 - net) / 2; this.ubo = [];
    if (!how) { const X = gl.getExtension('WEBGL_debug_renderer_info'), chip = X ? gl.getParameter(X.UNMASKED_RENDERER_WEBGL) : ''; how = /apple|mali|adreno|powervr|swiftshader|llvmpipe/i.test(chip) || gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) < Math.max(net, wide) * 16 ? 'texture' : 'uniform'; } this.how = how;
    if (how === 'texture') { const d = new Uint16Array(128 * Math.ceil(half.length / 512) * 4); d.set(half); this.tW = texture(gl, 128, d.length / 512, 'RGBA16F', d); w.glsl = `uniform sampler2D tW; vec4 A(int i){ return texelFetch(tW,ivec2(i&127,i>>7),0); }\n#define M0(i) A(${net}+i)\n#define M1(i) A(${net + wide}+i)\n`; return; }
    const f = Float32Array.from(half, v => { const e = v >> 10 & 31, m = v & 1023; return (v >> 15 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -24 * m); });
    this.ubo = [[0, net], [net, wide], [net + wide, wide]].map(([o, k]) => { const b = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, f.subarray(o * 4, (o + k) * 4), gl.STATIC_DRAW); return b; });
    w.glsl = `layout(std140) uniform Net{vec4 wa[${net}];}; layout(std140) uniform Wide0{vec4 wb[${wide}];}; layout(std140) uniform Wide1{vec4 wc[${wide}];};\n#define A(i) wa[i]\n#define M0(i) wb[i]\n#define M1(i) wc[i]\n`;
  }
  _programs() {
    const P = (n, vs, fs) => new Program(this.gl, 'cloth/' + n, vs, fs), w = this.w;
    this.p = { load: P('load', FULL_VS, LOAD), reset: P('reset', FULL_VS, RESET), out: P('out', FULL_VS, OUT), begin: P('begin', BEGIN_VS, BEGIN), slope: P('slope', FULL_VS, SLOPE), sum: P('sum', FULL_VS, SUM), encode: P('encode', ENCODE_VS, ENCODE(w)), think: P('think', FULL_VS, THINK(w)), pool: P('pool', FULL_VS, POOL), move: P('move', MOVE_VS(w), MOVE), end: P('end', END_VS, END) };
  }
  /** A sheet of n vertices. rest (metres) is the shape without tension: lengths and angles at the folds. mass in kg. bend: stiffness of the folds, 1 = as the material. hold: 0 free … 1 follows its target exactly. */
  setSheet({ n, tri, rest, mass, bend, hold }) {
    this._free(); const gl = this.gl, fans = fan(n, tri), held = i => hold && hold[i] > .999, use = [], edge = new Set(); // held vertices that no free one can feel stay out altogether
    for (let i = 0; i < n; i++) if (!held(i) && fans[i].length) { use.push(i); for (const s of fans[i]) edge.add(s.a).add(s.far); } const free = use.length; for (let i = 0; i < n; i++) if (held(i) && edge.has(i)) use.push(i);
    const N = use.length, H = Math.max(8, Math.ceil(N / 512) * 8), D = Math.max(1, ...use.map(i => fans[i].length)), idx = new Uint32Array(n).fill(NONE); use.forEach((i, k) => idx[i] = k);
    this.sheet = { n, N, H, D, free, use, fans, bend, rows: Math.ceil(n / W) }; const V = new Float32Array(W * H * 4), I = new Uint32Array(W * Math.ceil(D / 2) * H * 4), M = new Uint32Array(W * this.sheet.rows * 4).fill(NONE);
    use.forEach((i, k) => { V.set([mass[i], hold ? hold[i] : 0, fans[i].length, i], k * 4); M[i * 4] = k; fans[i].forEach((s, q) => { const o = ((k >> 6) * W * Math.ceil(D / 2) + (k & 63) + W * (q >> 1)) * 4 + 2 * (q & 1); I[o] = idx[s.a] === NONE ? k : idx[s.a]; I[o + 1] = s.far < 0 || idx[s.far] === NONE ? k : idx[s.far]; }); });
    const T = this.t = { tV: texture(gl, W, H, 'RGBA32F', V), tI: texture(gl, W * Math.ceil(D / 2), H, 'RGBA32UI', I), tM: texture(gl, W, this.sheet.rows, 'RGBA32UI', M), tF: texture(gl, W * D, H, 'RGBA32F'), tH: texture(gl, W * D, H, 'RGBA32F') }; this.setRest(rest);
    const t = (k, w = W, f = 'RGBA32F', h = H) => T[k] = texture(gl, w, h, f), fb = (...k) => { const o = { fb: gl.createFramebuffer(), w: T[k[0]].w, h: T[k[0]].h }; gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb); k.forEach((q, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, T[q].tex, 0)); gl.drawBuffers(k.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('cloth: this chip cannot draw into ' + k); return o; };
    for (const k of ['tA', 'tB', 'tLA', 'tLB', 'tR', 'tG', 'X0', 'X1', 'S0', 'S1', 'K0', 'K1', 'C0', 'C1', 'U0', 'U1', 'L0', 'L1', 'Z0', 'Z1']) t(k); for (const k of ['O0', 'O1', 'zero']) t(k, W, 'RGBA32F', this.sheet.rows); t('tD', W, 'RGBA16F'); t('tSum', 8, 'RGBA32F', H / 8);
    for (let k = 0; k < 4; k++) { t('tE' + k, 3 * W, 'RGBA16F'); t('tP' + k, 24, 'RGBA32F', H / 8); if (k < 3) t('tY' + k, W, 'RGBA32UI'); }
    this.f = { load: fb('tA', 'tB', 'tLA', 'tLB'), slope: fb('tR'), sum: fb('tSum'), encode: fb('tE0', 'tE1', 'tE2', 'tE3'), think: fb('tD', 'tY0', 'tY1', 'tY2'), pool: fb('tP0', 'tP1', 'tP2', 'tP3'), out: [0, 1].map(k => fb('O' + k)), end: [0, 1].map(k => fb('X' + k, 'S' + k, 'K' + k)), begin: [0, 1].map(k => fb('C' + k, 'U' + k, 'L' + k, 'tG')), move: [0, 1].map(k => fb('C' + k, 'U' + k, 'L' + k, 'Z' + k)) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.at = this.it = this.o = 0; this.touching = true;
  }
  /** New shape at rest for the same sheet, e.g. after a slider. */
  setRest(x) {
    const { gl, sheet: { use, fans, bend, H, D } } = this, F = new Float32Array(W * D * H * 4), A = new Float32Array(F.length), len = [], v = (a, b) => [x[3 * b] - x[3 * a], x[3 * b + 1] - x[3 * a + 1], x[3 * b + 2] - x[3 * a + 2]];
    use.forEach((i, k) => fans[i].forEach((s, q, all) => {
      const o = ((k >> 6) * W * D + (k & 63) + W * q) * 4, b = s.next, p = s.prev;
      if (b >= 0) { const e = v(i, s.a), f = v(i, b), l = Math.hypot(...e), c = cross(e, f), w = Math.hypot(...c), h = w / l; len.push(l); if (w > 1e-12) F.set([1 / l, -dot(e, f) / l / w, 1 / h, w / 2], o); }
      const hinge = (p0, p1, e0, e1, z) => { const e = v(e0, e1), l = Math.hypot(...e), n = cross(v(p0, e0), v(p0, e1)), m = cross(v(p1, e1), v(p1, e0)); A[o + z] = l * (bend ? (bend[p0] + bend[p1] + bend[e0] + bend[e1]) / 4 : 1); A[o + z + 1] = Math.atan2(dot(e, cross(n, m)) / l, dot(n, m)); };
      if (b >= 0 && p >= 0) hinge(p, b, s.a, i, 0); if (b >= 0 && s.far >= 0) hinge(i, s.far, s.a, b, 2); // the order of the edge gives the sign of the angle, the same as in SLOPE
    }));
    this.edge = len.reduce((a, l) => a + l, 0) / (len.length || 1);
    for (const [k, d] of [['tF', F], ['tH', A]]) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.t[k].tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W * D, H, gl.RGBA, gl.FLOAT, d); }
  }
  /** Puts the whole sheet onto the target, at rest. */
  reset(to) {
    const { gl, sheet: { N, H, rows } } = this; this._state(); this.at = this.it = 0; fullscreen(gl, this.p.reset, this.f.end[0], { ...this.t, uN: N, tTo: to });
    for (let k = 0; k < 2; k++) fullscreen(gl, this.p.out, this.f.out[k], { tM: this.t.tM, tX: this.t.X0, tTo: to });
  }
  /** One frame of dt seconds in `substeps` parts with `iterations` rounds each. target, targetPrev: what holds the cloth, at the end of this frame and of the one before; home: [now, before], where the
   *  skeleton alone would put it; planes and slip as the collider writes them; accel: more acceleration for each vertex (m/s²),
   *  e.g. drag; everything in CLOTH can be given too. */
  step({ dt, substeps = 3, iterations = 5, target, targetPrev = target, home, planes, slip, gravity = [0, -9.81, 0], accel, ...more }) {
    const { gl, p, f, t, sheet: { N, H, free }, w } = this, m = { ...CLOTH, ...more }, h = dt / substeps, bulk = m.area + m.stretch, lift = m.lift ? .95 * m.thickness : 0; this._state(); if (!free) return this._out(target);
    const all = { ...t, tW: this.tW, tTo: target, tFrom: targetPrev, uN: N, uCells: H / 8, uFree: free, uSteep: bulk * this.edge, uFold: m.fold, uG: [...gravity, 0], uDt: [h, Math.exp(-m.damping * h), m.smooth, home ? m.follow : 0], uHome: !!home, tHome: home ? home[0] : t.zero, tHomeP: home ? home[1] : t.zero, tPull: accel || t.zero, uHold: [m.hold * m.hold, lift, m.stick ? 1 : 0], uTouch: [m.thickness, m.contact, m.friction, m.slide * h], uM: [m.stretch, bulk, (bulk * (1e-10 - 1) - m.stretch) / 2e-10, m.bend] };
    const run = (k, to, v) => { const V = {}; for (const u of p[k].names) V[u] = v && v[u] || all[u]; fullscreen(gl, p[k], to, V); }; // only what the program asks for
    if (planes) run('load', f.load, { tPA: planes[0], tPB: planes[1], tSA: slip ? slip[0] : t.zero, tSB: slip ? slip[1] : t.zero });
    else if (this.touching) { gl.bindFramebuffer(gl.FRAMEBUFFER, f.load.fb); for (let k = 0; k < 4; k++) gl.clearBufferfv(gl.COLOR, k, [0, 0, 0, k < 2 ? -1e3 : 0]); } this.touching = !!planes;
    for (let s = 0; s < substeps; s++) {
      all.uWay = [1 / substeps, 1 - (s + 1) / substeps];
      const a = this.at, b = a ^ 1, now = { tX: t['X' + a], tS: t['S' + a], tK: t['K' + a] }; let i = this.it; const cur = () => ({ tC: t['C' + i], tU: t['U' + i], tL: t['L' + i] });
      run('begin', f.begin[i ^ 1], { ...now, ...cur(), uScale: w.scale }); i ^= 1;
      for (let k = 0; k < iterations; k++) {
        const c = { ...now, ...cur(), tZ: t['Z' + i] }; run('slope', f.slope, c); run('sum', f.sum); run('encode', f.encode, c); run('think', f.think); run('pool', f.pool);
        run('move', f.move[i ^ 1], { ...c, uScale: [0, LIMIT, k ? 0 : 1] }); i ^= 1;
      }
      run('end', f.end[b], { ...now, tC: t['C' + i], tZ: t['Z' + i] }); this.at = b; this.it = i;
    }
    this._out(target);
  }
  _out(to) { this.o ^= 1; fullscreen(this.gl, this.p.out, this.f.out[this.o], { tM: this.t.tM, tX: this.t['X' + this.at], tTo: to }); }
  /** Positions of all n vertices now and one frame ago. */
  get tex() { return this.t['O' + this.o]; } get prevTex() { return this.t['O' + (this.o ^ 1)]; }
  _state() { const gl = this.gl; for (const k of ['BLEND', 'SCISSOR_TEST', 'STENCIL_TEST', 'SAMPLE_ALPHA_TO_COVERAGE']) gl.disable(gl[k]); gl.colorMask(true, true, true, true); this.ubo.forEach((b, k) => gl.bindBufferBase(gl.UNIFORM_BUFFER, k + 1, b)); }
  _free() { const gl = this.gl; for (const k in this.t || {}) freeTex(gl, this.t[k]); for (const o of Object.values(this.f || {}).flat()) gl.deleteFramebuffer(o.fb); this.t = this.f = null; }
  dispose() { const gl = this.gl; this._free(); freeTex(gl, this.tW); for (const b of this.ubo) gl.deleteBuffer(b); for (const p of Object.values(this.p)) gl.deleteProgram(p.p); }
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** For every vertex its neighbours in turn: a, the one before and after it if there is a triangle between them, and the vertex beyond the edge from a to next. -1 = none. */
function fan(n, tri) {
  const next = new Map(), out = Array.from({ length: n }, () => []); for (let k = 0; k < tri.length; k += 3) for (let c = 0; c < 3; c++) { const a = tri[k + c], b = tri[k + (c + 1) % 3], q = a * n + b; if (next.has(q)) throw new Error('sheet: triangles overlap or face different ways'); next.set(q, tri[k + (c + 2) % 3]); out[a].push(b); }
  const get = (a, b) => next.get(a * n + b) ?? -1;
  return out.map((A, i) => {
    const s = [], seen = new Set(), before = new Map(A.map(a => [get(i, a), a])), walk = a => { for (let q = a; q >= 0 && !seen.has(q); q = get(i, q)) { seen.add(q); const b = get(i, q); s.push({ a: q, next: b, prev: before.get(q) ?? -1, far: b < 0 ? -1 : get(b, q) }); } };
    for (const a of A) if (!before.has(a)) walk(a); for (const a of A) walk(a); return s;
  });
}
