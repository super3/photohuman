// Make-up on the skin: where each product goes, and the part of the skin shader that lays it on. Loaded the first time somebody wears any; until then the skin's own shader runs as if this did not exist.
// Everything is drawn in measures of the average head, in millimetres, that every vertex carries along (places()). So it needs no pictures, stays sharp from close up, and moves with lids and lips.
import { Program, texture, target, fullscreen, sampling, FULL_VS } from '../core/gl.js';
const { hypot, min, max, abs, atan2 } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x)), W = 512, FAR = 99;

/** Two texels per vertex of the head. A: place on the average head (x, y from 1.545 m up, z) and how far inside the lips. B: along the eye from its inner corner, up from the line between the corners, distance to the upper and to the lower lash line (below 0: inside the opening, on that lid). */
export function places(H) {
  const { a } = H, T = H.template, N = H.nHead, rows = Math.ceil(N / W), data = new Float32Array(W * rows * 8), B = W * rows * 4, C = T.slice(0, N * 3), at = (P, i) => [P[3 * i] * 1e3, P[3 * i + 1] * 1e3, P[3 * i + 2] * 1e3];
  for (const n of ['eyes_closed_l', 'eyes_closed_r']) { const s = H.exprIndex[n]; for (let k = a.exprOff[s]; k < a.exprOff[s + 1]; k++) for (let j = 0; j < 3; j++) C[3 * a.exprIdx[k] + j] += a.exprDelta[3 * k + j]; } // the same head with its eyes shut
  const near = new Map(), sides = new Map(), is = (i, k) => a.region[8 * i + k] > 127, lip = i => is(i, 0), hole = i => is(i, 3), link = (i, j) => (near.get(i) || near.set(i, new Set()).get(i)).add(j);
  for (let t = 0; t < a.idx_skinHead.length; t += 3) {
    const v = [0, 1, 2].map(k => a.rGeo[a.idx_skinHead[t + k]]); if (T[3 * v[0] + 2] < .085) continue;
    for (let k = 0; k < 3; k++) { const i = v[k], j = v[(k + 1) % 3], u = v[(k + 2) % 3]; link(i, j); link(j, i); if (lip(i) && lip(j)) { const id = min(i, j) * 65536 + max(i, j), s = sides.get(id) || sides.set(id, { i, j }).get(id); s[lip(u) ? 'lip' : is(u, 2) ? 'mouth' : 'skin'] = true; } }
  }
  const dist = (p, lines) => { let d = FAR * FAR; for (const [u, v] of lines) { const x = v[0] - u[0], y = v[1] - u[1], z = v[2] - u[2], X = p[0] - u[0], Y = p[1] - u[1], Z = p[2] - u[2], t = clamp((X * x + Y * y + Z * z) / (x * x + y * y + z * z + 1e-9)); d = min(d, (X - x * t) ** 2 + (Y - y * t) ** 2 + (Z - z * t) ** 2); } return Math.sqrt(d); };
  const edge = [...sides.values()].filter(s => s.lip && s.skin).map(s => [at(T, s.i), at(T, s.j)]);
  for (let i = 0; i < N; i++) { const p = at(T, i); data.set([p[0], p[1] - 1545, p[2], abs(p[0]) < 48 && p[1] > 1495 && p[1] < 1575 && p[2] > 90 ? dist(p, edge) * (lip(i) || is(i, 2) ? 1 : -1) : -FAR], 4 * i); data.fill(FAR, B + 4 * i, B + 4 * i + 4); }
  // the second row of vertices round the opening of an eye is where the lashes stand
  const first = [...near.keys()].filter(i => !hole(i) && [...near.get(i)].some(hole)), inner = new Set(first), lash = new Set(first.flatMap(i => [...near.get(i)]).filter(i => !hole(i) && !inner.has(i))); let width = 0;
  for (const s of [1, -1]) {
    const row = [...lash].filter(i => T[3 * i] * s > 0), mid = [0, 1].map(k => row.reduce((x, i) => x + T[3 * i + k], 0) / row.length), turn = i => atan2(T[3 * i + 1] - mid[1], T[3 * i] - mid[0]); row.sort((i, j) => turn(i) - turn(j));
    const end = o => row.reduce((b, i) => T[3 * i] * o > T[3 * b] * o ? i : b), I = end(-s), O = end(s), frame = P => { const o = at(P, I), X = at(P, O).map((v, k) => v - o[k]), w = hypot(...X); for (let k = 0; k < 3; k++) X[k] /= w; const l = hypot(X[0], X[2]), Y = [-X[1] * X[0] / l, l, -X[1] * X[2] / l]; width = P === T ? w : width; return p => [0, 1].map(e => [0, 1, 2].reduce((x, k) => x + (p[k] - o[k]) * (e ? Y : X)[k], 0)); };
    const fT = frame(T), fC = frame(C), pairs = row.map((i, n) => [i, row[(n + 1) % row.length]]), above = pairs.map(([i, j]) => fT(at(T, i))[1] + fT(at(T, j))[1] > 0), lines = (P, up) => pairs.filter((_, n) => above[n] === up).map(([i, j]) => [at(P, i), at(P, j)]), up = lines(T, true), low = lines(T, false), shut = lines(C, true);
    for (let i = 0; i < N; i++) {
      const p = at(T, i); if (p[0] * s < 0) continue; const q = at(C, i), [x, y] = fT(p), [u, v] = fC(q), o = B + 4 * i; data[o] = (x + u) / 2; data[o + 1] = (y + v) / 2; if (p[2] < 70 || hypot(p[0] - mid[0] * 1e3, p[1] - mid[1] * 1e3) > 40) continue; const a_ = dist(p, up), b = dist(p, low), inside = hole(i) || inner.has(i);
      // a lid folds away as it opens: what lies on it is measured half with the eye open and half with it shut
      data.set([inside ? a_ < b ? -a_ : a_ : y < 0 ? a_ - 2 * y : (a_ + dist(q, shut)) / 2, inside ? a_ < b ? b : -b : y > 0 ? b + 2 * y : b], o + 2);
    }
  }
  return { data, rows, width };
}

export const VERTEX_PART = `uniform highp sampler2D tMkV;out vec4 vMkA,vMkB;
void makeupAt(uint g){vMkA=vMkB=vec4(0);if(int(g)<HEAD_N){ivec2 p=gt(g);vMkA=texelFetch(tMkV,p,0);vMkB=texelFetch(tMkV,p+ivec2(0,HEAD_ROWS),0);}}
`;
/* Goes in front of surface() of the skin, so it sees the skin's own textures and uniforms. */
export const FRAGMENT_PART = `in vec4 vMkA,vMkB;uniform sampler2D tEven;uniform vec4 uMk[16];
vec4 mkOn=vec4(0);vec3 mkTint=vec3(1); /* lip colour, pearl, gloss, powder (below 0) to glow; colour of the pearl */
float mkNear(vec3 p,vec3 a,vec3 b,float r){vec3 d=b-a;p-=a;p-=d*saturate(dot(p,d)/dot(d,d));return exp(-dot(p,p)/(r*r));}
float mkSeg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;p-=a;return length(p-d*saturate(dot(p,d)/dot(d,d)));}
/* off: where nothing holds (wet edge of the lids, mouth, nostrils) */
vec3 makeup(vec3 alb,float off,float oil){
 vec3 q=vec3(abs(vMkA.x),vMkA.yz);float du=vMkB.z,dl=vMkB.w,ex=vMkB.x,ey=vMkB.y,WD=uMk[0].x,u=ex/WD,on=1.-off;vec2 t=TUV(vUV);
 /* the picture of the skin in three steps: this spot, the skin around it without hair, half the cheek. Their differences in absorbance are what foundation evens out. */
 vec3 raw=log(max(texture(tAlb,t).rgb,.004)),low=log(max(textureLod(tEven,t,0.).rgb,.004)),wide=log(max(textureLod(tEven,t,5.5).rgb,.004)),lf=wide-low,hf=low-raw;
 float lipIn=smoothstep(-.5,.5,vMkA.w),skin=on*(1.-lipIn)*smoothstep(-78.,-48.,q.y)*smoothstep(124.,100.,q.y)*smoothstep(-40.,20.,q.z),hair=smoothstep(.32,.62,hf.g); /* a brow hair, a lash or a mole is far darker than its surroundings and stays */
 float lidLow=smoothstep(-.10,.12,u)*(1.-smoothstep(1.,1.35,u));
 /* ---- off with what the photo already wears; a lid is evened a little before colour goes on ---- */
 float grain=raw.g-log(max(textureLod(tAlb,t,4.5).g,.004)),k=uMk[0].y,prime=uMk[0].z;if(k+prime>0.){
  float e=skin*max(max(k,prime)*smoothstep(17.,9.,du)*smoothstep(-.3,0.,u)*smoothstep(1.7,1.3,u),k*smoothstep(11.,5.,dl)*lidLow);alb*=exp(e*(lf*.95+max(hf,0.)*.85));lf*=1.-.95*e;hf-=max(hf,0.)*.85*e;
  float c=k*skin*max(mkNear(q,vec3(38,23,130),vec3(62,42,104),20.),mkNear(q,vec3(50,5,120),vec3(66,20,95),14.));c=min(c*1.3,1.);alb*=exp(c*lf*.8);lf*=1.-.8*c;
  /* lips: the mean colour of each against the clean skin around them tells whether they are painted. Bare ones are redder than pale skin (green against red), hardly redder than deep skin, and never far darker or lighter; a pink lower lip alone is natural too. Bare lips stay as they are; painted ones go to the colour bare ones have on such skin, keeping their fine lines. */
  float m=0.,worn=1.;for(int j=0;j<2;j++){vec3 L=vec3(0),E=vec3(0);for(int i=0;i<3;i++){vec2 p=vec2(.48+.02*float(i),j==0?.519:.535);vec3 e=log(max(textureLod(tEven,p,0.).rgb,.004));E+=e/3.;L+=(e-log(max(textureLod(tAlb,p,3.).rgb,.002)))/3.;}
   m=saturate(-.45-.5*log(dot(exp(E),vec3(.2126,.7152,.0722))));float deep=smoothstep(.2,.6,m);worn=min(worn,smoothstep(0.,.16,max(max(L.g-L.r-mix(.52,.16,deep),L.g-mix(.98,.55,deep)),max(L.r-.60,-.30-L.r))));}
  worn*=k*sqrt(on);
  if(worn>0.){vec3 D=mix(hf,low-log(max(textureLod(tAlb,t,2.5).rgb,.002)),smoothstep(1.,2.8,vMkA.w));alb*=exp(worn*smoothstep(-3.5,-1.,vMkA.w)*(D-smoothstep(-1.8,1.2,vMkA.w)*mix(vec3(.18,.54,.34),vec3(.15,.20,-.08),smoothstep(0.,.6,m))));}}
 /* ---- concealer: under the eyes, the sides of the nose, and red spots, which lose green and blue but keep their red; freckles darken in all three and stay ---- */
 k=uMk[1].z*skin;if(k>0.){float z=max(smoothstep(.6,3.5,dl)*smoothstep(20.,8.,dl)*lidLow,.7*mkNear(q,vec3(16,12,136),vec3(19,20,133),7.));alb*=exp(k*z*(lf*.85+vec3(.06,.07,.08)));lf*=1.-.85*k*z;float r=k*.75*smoothstep(.05,.16,hf.g-2.2*max(hf.r,0.))*(1.-hair);alb*=exp(hf*r);hf*=1.-r;}
 /* ---- foundation: evens patches first; only a lot of it begins to cover pores and freckles ---- */
 k=uMk[1].x*skin;if(k>0.){alb*=exp(lf*.75*k+hf*(1.-hair)*.33*k*k-uMk[1].y*sqrt(k)*vec3(.20,.25,.29));vec3 own=alb*exp(lf*(1.-.75*k)+hf*(1.-.33*k*k));alb=mix(alb,own,.12*k*(1.-hair));}
 mkOn.w=uMk[1].w*skin;
 /* ---- shade under the cheekbones, along the jaw, at the temples and beside the nose ---- */
 k=uMk[2].x*skin;if(k>0.){float z=mkNear(q,vec3(70,22,88),vec3(47,4,125),8.5);z=max(z,uMk[2].y*max(.85*mkNear(q,vec3(66,-8,80),vec3(42,-49,98),10.),.8*mkNear(q,vec3(66,72,92),vec3(60,96,98),13.)));z=max(z,uMk[2].z*.75*max(mkNear(q,vec3(9.5,56,132),vec3(9.5,28,152),3.6),mkNear(q,vec3(7.5,17,156),vec3(7.5,16,156),4.)));alb*=exp(-k*z*vec3(.46,.55,.56));}
 /* ---- blush ---- */
 k=uMk[3].w*skin;if(k>0.){float p=uMk[4].w,z=p<.5?mkNear(q,vec3(37,23,131),vec3(43,26,127),14.):p<1.5?mkNear(q,vec3(44,25,127),vec3(66,42,99),11.):p<2.5?mkNear(q,vec3(51,32,120),vec3(66,57,98),11.):max(.8*mkNear(q,vec3(38,28,130),vec3(48,32,124),13.),max(.55*mkNear(q,vec3(4,34,151),vec3(40,30,129),10.),.2*mkNear(q,vec3(0,28,159),vec3(0,27,159),8.)));z*=k*(.85+.3*vnoise(vRest*90.));alb=alb*pow(uMk[3].rgb,vec3(z))+uMk[4].rgb*z;}
 /* ---- highlighter: cheekbones, bridge of the nose, bow of the upper lip, inner corners, under the brows ---- */
 k=uMk[2].w*skin;if(k>0.){float z=max(mkNear(q,vec3(49,41,120),vec3(66,56,98),6.),max(.75*mkNear(q,vec3(0,52,140),vec3(0,31,158),3.2),max(.7*mkNear(q,vec3(0,2,147),vec3(2,2,147),3.),max(.8*mkNear(q,vec3(16,53,124),vec3(17,54,124),3.4),.5*mkNear(q,vec3(42,68,128),vec3(54,66,119),4.)))))*k;mkOn.y=z;mkTint=mix(vec3(1),uMk[5].rgb,.8);alb*=1.+.10*z;}
 /* ---- eye shadow: one colour on the lid, a second in the crease, at the outer corner and below. Everything wide is drawn in the plane of the eye, which stays smooth round the corners ---- */
 float fold=uMk[5].w*(1.10-.85*(u-.42)*(u-.42)),side=smoothstep(-1.6,.9,ey)*step(-1.,du),z1=0.;vec3 grit=min(alb/max(exp(low),.01),1.6);
 k=uMk[6].w;if(k>0.){z1=smoothstep(fold*1.75,fold*.55,ey)*side*smoothstep(-.12,.12,u)*(1.-smoothstep(.98,1.34,u))*skin;alb=mix(alb,uMk[6].rgb*mix(vec3(1),grit,.3),k*z1*.86);float p=k*z1*uMk[8].x*smoothstep(1.3,.6,ey/fold);mkTint=mix(mkTint,uMk[8].yzw,step(mkOn.y,p));mkOn.y=max(mkOn.y,p);}
 k=uMk[7].w;if(k>0.){float a=(ey-fold)/(uMk[5].w*(ey<fold?.62:.50)),z=exp(-a*a)*mix(.35,1.,smoothstep(.1,.8,u))*smoothstep(-.12,.22,u)*(1.-smoothstep(1.,1.36,u));vec2 p=vec2(ex-WD*.84,ey-1.),d=vec2(WD*.17,uMk[5].w*.48);p-=d*saturate(dot(p,d)/dot(d,d));z=max(z,exp(-dot(p,p)/(uMk[5].w*3.1)));z*=side*skin;alb=mix(alb,uMk[7].rgb*mix(vec3(1),grit,.25),k*z*.82);z1=max(z1*uMk[6].w,k*z);mkOn.y*=1.-.85*k*z;}else z1*=uMk[6].w;mkOn.w=mix(mkOn.w,-.8,.8*z1); /* pressed powder */
 k=uMk[9].w;if(k>0.){float z=smoothstep(5.,.3,dl)*smoothstep(.02,.75,u)*(1.-smoothstep(1.,1.22,u))*step(-.6,dl)*smoothstep(1.4,-.2,ey);alb=mix(alb,uMk[9].rgb,k*z*skin*.70);}
 /* ---- eyeliner: thin at the inner corner, along the lashes, and a wing whose lower edge carries on the line of the lower lid ---- */
 float T=uMk[10].w,line=0.,soft=uMk[11].y;if(T>0.){float w=fwidth(du)*.75+.10+soft*1.5,h=T*mix(.22,1.,smoothstep(-.05,.85,u))+soft*.5;line=smoothstep(h+w,h-w*.5,du)*smoothstep(-1.5,-.7,du)*smoothstep(-.03,.12,u)*(1.-smoothstep(1.,1.05,u));
  float wl=uMk[11].x;if(wl>0.){w=fwidth(ey)*.75+.08+soft*.9;vec2 p=vec2(ex,ey),c=vec2(WD*.99,-.15),e=c+wl*vec2(.83,.56),a=vec2(WD*.80,.72+h*.8),d=normalize(e-a),b=normalize(e-c);float up=dot(p-a,vec2(d.y,-d.x)),lo=dot(p-c,vec2(-b.y,b.x));line=max(line,smoothstep(-w,w,up)*smoothstep(-w,w,ex<c.x?ey-.15:lo)*smoothstep(-1.2,-.6,du)*smoothstep(a.x-.4,a.x+.4,ex));}}
 T=uMk[11].z;if(T>0.){float w=fwidth(dl)*.75+.12+soft*1.3,h=T*smoothstep(.0,.8,u);line=max(line,smoothstep(h+w,h-w*.5,dl)*smoothstep(-.9,-.2,dl)*smoothstep(.12,.5,u)*(1.-smoothstep(1.,1.05,u))*.9);}
 line*=uMk[11].w*(1.-.3*off)*step(du,60.);alb=mix(alb,uMk[10].rgb,line*.97);mkOn.y*=1.-line;mkOn.w=mix(mkOn.w,-.5,line);
 /* ---- brows: this person's own brow colour between the hairs, wherever there are brows ---- */
 k=uMk[12].w*skin;if(k>0.){vec2 p=q.xy;vec3 b=textureLod(tAlb,t,3.3).rgb;float z=smoothstep(3.,8.,p.x)*mix(.4,1.,smoothstep(7.,22.,p.x))*smoothstep(10.,5.5,min(mkSeg(p,vec2(9,70),vec2(31,77)),min(mkSeg(p,vec2(31,77),vec2(47,75)),mkSeg(p,vec2(47,75),vec2(60,65)))));
  z*=smoothstep(.06,.48,max((low.g-log(max(b.g,.004)))*2.4,uUnder>0.?1.3*textureLod(tUnder,t,1.5).a:0.));b*=.60*uMk[12].x;alb=mix(alb,mix(min(alb,b),b,.25+.4*uMk[12].y),k*z);}
 /* ---- lips: the edge is a line at a set distance, not a picture ---- */
 if(uMk[14].w>0.){float d=vMkA.w+uMk[13].y,w=fwidth(d)*.8+.18+uMk[15].y,c=smoothstep(-w,w,d)*on; /* over the whole lip, also where the two meet: it ends where the mouth begins */
  vec3 C=uMk[14].rgb*exp(clamp(grain,-.6,.4)*.45)*mix(vec3(1),vec3(.60,.50,.50),uMk[15].z*smoothstep(3.2,.5,d));alb*=exp(hf*.85*uMk[14].w*on*(1.-c)*smoothstep(-3.6,-.8,d)*(1.-hair)); /* own lip colour past the edge would show as a rim */alb=mix(alb,C,c*uMk[14].w);mkOn.x=c*max(uMk[14].w,uMk[15].x*.8);mkOn.z=c*uMk[15].x;mkOn.y*=1.-c;mkOn.w*=1.-c;}
 return alb;}
/* powder scatters, cream shines, gloss fills the furrows and lies on top as a film */
void makeupRough(inout float rough,inout vec3 Ns,vec3 Ng,inout float var,float oil){float m=mkOn.w;rough+=m<0.?-.17*m:-.11*m*(.5+oil);rough=mix(rough,uMk[13].z,mkOn.x);rough=mix(rough,.36,mkOn.y*.85);rough=clamp(rough,.12,.76);if(mkOn.z>0.){Ns=normalize(mix(Ns,Ng,.85*mkOn.z));var*=1.-.4*mkOn.z;}}
void makeupShine(inout float F0,inout float mixB,inout float level){float m=mkOn.w;level*=m<0.?1.+.62*m:1.+.25*m;level=mix(level,mix(.45,1.,smoothstep(.62,.40,uMk[13].z)),mkOn.x);F0=mix(F0,.045,mkOn.x);F0=mix(F0,.115,mkOn.y);level=mix(level,1.,mkOn.y);mixB=mix(mixB,.9,mkOn.z);}
`;

/* Skin without the hair on it, 256 texels wide: every place takes the average of the skin around it, leaving out brows, beard, lips and the opening of the eyes. Its small copies are the even tone of the whole cheek. */
const EVEN = `in vec2 vUV;out vec4 o;uniform sampler2D tIn,tM1;uniform float uRef;void main(){vec3 s=vec3(0);float w=0.,R=.027+.020*smoothstep(0.,.3,textureLod(tM1,vUV,4.).r); /* from further away on the lips: lipstick goes past their edge */for(int i=0;i<64;i++){float f=(float(i)+.5)/64.,a=float(i)*2.3999632;vec2 p=vUV+R*sqrt(f)*vec2(cos(a),sin(a)),e=(vec2(.5-abs(p.x-.5),1.-p.y)-vec2(.4285,.629))/vec2(.031,.024);vec3 c=textureLod(tIn,p,3.).rgb;
 float l=dot(c,vec3(.2126,.7152,.0722))/uRef,k=smoothstep(.30,.62,l)*(1.-smoothstep(.02,.25,textureLod(tM1,p,4.).r))*smoothstep(1.,1.3,length(e))*exp(-2.5*f)+1e-4;s+=c*k;w+=k;}o=vec4(s/w,1.);}`;


/* sRGB hex to linear */
const lin = c => [1, 3, 5].map(i => { const v = (parseInt(String(c).slice(i, i + 2), 16) || 0) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }), mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), scale = (a, k) => a.map(x => x * k);
const ROUGH = { matte: .60, satin: .42, gloss: .30 }, PLACE = ['apples', 'cheekbones', 'lifted', 'nose'];

export class Paint {
  constructor(engine) {
    const gl = this.gl = engine.gl, p = places(engine.human); this.engine = engine; this.width = p.width; this.verts = texture(gl, W, p.rows * 2, 'RGBA32F', p.data); this.pEven = new Program(gl, 'makeup even', FULL_VS, EVEN); this.X = gl.getExtension('KHR_parallel_shader_compile');
    this.shade = engine.skin.variant({ vertex: VERTEX_PART.replace('HEAD_N', engine.human.nHead).replace('HEAD_ROWS', p.rows), fragment: FRAGMENT_PART });
  }
  /** Whether it can be used without waiting; throws if this graphics chip cannot compile it. */
  compiled(wait) { if (this.done) return true; if (this.X && !wait && ![this.shade, this.pEven].every(p => this.gl.getProgramParameter(p.p, this.X.COMPLETION_STATUS_KHR))) return false; this.shade.finish(); this.pEven.finish(); return this.done = true; }
  /** The even tone of this person's skin; made again when the picture of the skin changes. */
  even() { const gl = this.gl, { textures: T, look } = this.engine.skin; if (this.of === look.mean && this.tone) return; this.of = look.mean; this.tone ||= target(gl, 256, 256, ['RGBA16F']); fullscreen(gl, this.pEven, this.tone, { tIn: T.tAlb, tM1: T.tM1, uRef: look.base || .3 }); sampling(gl, this.tone.tex[0], { filter: 'mip' }); }
  /** Numbers for the shader from the settings m (params.makeup). Colours are fitted to the depth of the skin, as a shade range in a shop is: what is right on pale skin is ash on dark skin. */
  uniforms(P) {
    const m = P.makeup, all = clamp(+m.amount), g = k => clamp(+m[k] || 0) * all, dark = this.engine.skin.look.melanin, lum = Math.exp(-.9 - 2 * dark), deep = min(1, (lum / .36) ** .4), B = lin(m.blushColor), top = max(...B, .02), S = scale(lin(m.shadowColor), deep), C = scale(lin(m.creaseColor), deep), base = g('base'), finish = clamp(+m.finish || 0, -1, 1) * all, lips = g('lips'), gloss = m.lipFinish === 'gloss' ? 1 : 0, soft = g('soft');
    return { tMkV: this.verts, tEven: this.tone.tex[0], uMk: [
      this.width, g('clean'), .6 * max(g('shadow'), g('crease')), 0,   base, clamp(+m.shade || 0, -1, 1), g('conceal'), finish > 0 ? finish : min(finish, -.22 * base),
      .62 * g('contour'), m.contourPlace === 'cheeks' ? 0 : 1, m.contourPlace === 'all' ? 1 : 0, g('glow'),   ...B.map(x => max(x / top, .10)), (.30 + .12 * dark) * g('blush'), ...scale(B, .008 + .055 * dark), max(0, PLACE.indexOf(m.blushPlace)),
      ...mix([1, .90, .78], [1, .76, .50], dark), 6.4 * (.62 + .76 * clamp(+m.height)),   ...S, g('shadow'), ...C, g('crease'),   clamp(+m.shimmer || 0), ...scale(S, 1 / max(...S, .02)).map(x => .35 + .65 * x),
      ...(g('crease') > 0 ? C : S), g('lower'),   ...lin(m.linerColor), .35 * (g('liner') > 0) + 2.1 * g('liner'),   8.5 * g('wing') * (g('liner') > 0), soft, .25 * (g('linerLow') > 0) + .8 * g('linerLow'), (.75 + .25 * all) * (1 - .3 * soft),
      Math.exp(-.8 * (+m.browShade || 0)), clamp(-m.browShade || 0), 0, g('brows'),   0, 1.4 * clamp(+m.lipEdge || 0, -1, 1) + .25, ROUGH[m.lipFinish] || ROUGH.satin, 0,   ...lin(m.lipColor), lips, gloss * clamp(lips * 2), .1 + 1.6 * g('lipBlur'), g('lipLine'), 0] };
  }
}
