// Teeth, gums and tongue. Teeth and gums are our own two rows (tools/bake_teeth.py), each bent as a whole so that it sits where GNM has this person's teeth, in every
// expression; the tongue is GNM's. How much light reaches a point inside the mouth is worked out from the lip vertices of the current frame:
// the opening is a pair of curves (upper and lower lip edge), and light, reflections and the sky only count where they pass between them.
import { MeshMaterial } from '../core/renderer.js';
import { imageTexture } from '../core/gl.js';
import { fetchBytes } from '../core/human.js';
import { CLAY } from './clay.js';
import { smooth } from '../core/math.js';
const UP = [-.035, 1.735], LOW = [-.05, 1.68]; // edges and front of the middle teeth of both rows, as the rows are stored: height and depth, 20 mm from MID in tools/bake_teeth.py
export const NL = 16;                              // lip curve segments
/** Shared GLSL: the mouth opening. p and d in head space, mm, relative to uLipO. */
export const LIPS = `
uniform vec4 uLip[${NL + 1}];/* upper edge y, lower edge y, z of the lips, z of the lower edge */ uniform vec4 uLipX;/* x range, softness, opening height */ uniform vec4 uLipO;/* origin in rest head space, metres */
vec4 lipAt(float x){float t=saturate((x-uLipX.x)/(uLipX.y-uLipX.x))*${NL}.;int i=min(int(t),${NL - 1});return mix(uLip[i],uLip[i+1],t-float(i));}
/* 1 for what sticks out past the lips, such as the tongue: nothing covers it there */
float lipOut(vec3 p){return smoothstep(0.,2.5,p.z-lipAt(p.x).z);}
float lipVis(vec3 p,vec3 d,float w){float o=lipOut(p);if(d.z<.04)return o;float t=max(lipAt(p.x).z-p.z,0.)/d.z;vec3 q=p+t*d;t=clamp((lipAt(q.x).z-p.z)/d.z,0.,90.);q=p+t*d;vec4 a=lipAt(q.x);float s=.35+t*w;float e=min(q.x-uLipX.x,uLipX.y-q.x);return mix(smoothstep(-s,s,a.x-q.y)*smoothstep(-s,s,q.y-a.y)*smoothstep(-s,s*2.,e),1.,o);}
/* share of the sky seen through the opening from p, for a surface that faces it */
float lipSky(vec3 p){vec4 a=lipAt(p.x);float z=max(a.z-p.z,.5),u=a.x-p.y,l=p.y-a.y,r=uLipX.y-p.x,m=p.x-uLipX.x;float v=.5*(u/sqrt(u*u+z*z)+l/sqrt(l*l+z*z)),h=.5*(r/sqrt(r*r+z*z)+m/sqrt(m*m+z*z));return mix(saturate(v)*saturate(h),1.,lipOut(p));}
#ifdef PICTURE
/* for a 3D file: how much light a point gets in a half open mouth, 24 by 46 mm, by its depth behind the lips */
float halfOpen(vec3 p){float z=max(lipAt(p.x).z-p.z,0.);return 12./sqrt(144.+z*z)*23./sqrt(529.+z*z);}
#endif
`;
const VS = `${LIPS}layout(location=0) in uvec2 aId;/* number of the tooth (30, 31 gums, 99 tongue), vertex of the tongue */layout(location=1) in vec2 aUV;layout(location=2) in vec3 aP;layout(location=3) in vec4 aN;layout(location=4) in vec4 aA;uniform vec3 uJaw[40];/* two rows now, two rows last frame */uniform float uTuck;uniform vec2 uBack[3];/* how far the upper row stands back, how much further its edges lean back, how far the lower row stands back: in the middle, and more with the square of the place along the row */
out vec3 vT0,vRest;flat out vec3 vT1;out float vAO;
vec3 bend(int o,vec3 q){return uJaw[o]+uJaw[o+1]*q.x+uJaw[o+2]*q.y+uJaw[o+3]*q.z+uJaw[o+4]*q.x*q.x+uJaw[o+5]*q.z*q.z+uJaw[o+6]*q.x*q.z+uJaw[o+7]*q.x*q.y+uJaw[o+8]*q.y*q.z+uJaw[o+9]*q.y*q.y;}
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){uv=aUV;vAO=aA.z;
 if(aId.x>90u){uint g=aId.y;P=geoPos(g);N=geoNrm(g);Q=geoPrev(g);vRest=geoRest(g);vT0=vec3(0);vT1=vec3(1,0,2);vAO=1.;return;}
 float id=float(aId.x);bool gum=id>29.;int o=id>30.5||(id>13.5&&!gum)?10:0;vec3 q=aP;vec2 k=(o<10?uBack[0]:uBack[2])*uTuck,e=(o<10?uBack[1]:vec2(0))*uTuck,x2=vec2(1,q.x*q.x);float t=saturate(q.y*2.),s=1.-t*t*(3.-2.*t);vec3 back=vec3(0,0,dot(k+e*s,x2));vRest=bend(o,q)-back;vec3 old=bend(o+20,q)-back,X=vec3(0,0,-2.*q.x*(k.y+e.y*s))+uJaw[o+1]+2.*uJaw[o+4]*q.x+uJaw[o+6]*q.z+uJaw[o+7]*q.y,Y=vec3(0,0,12.*t*(1.-t)*dot(e,x2))+uJaw[o+2]+uJaw[o+7]*q.x+uJaw[o+8]*q.z+2.*uJaw[o+9]*q.y,Z=uJaw[o+3]+2.*uJaw[o+5]*q.z+uJaw[o+6]*q.x+uJaw[o+8]*q.y;
 N=normalize(mat3(uHeadM)*(cross(Y,Z)*aN.x+cross(Z,X)*aN.y+cross(X,Y)*aN.z));vT0=vec3(aA.x*12.75,aA.y,aN.w);vT1=vec3(0,id,gum?0.:1.);
 /* what lips or chin cover is pulled inwards, so strong expressions never push it through the skin. uTuck 0 leaves that and uBack out: a 3D file adds expressions up, and these shifts would add up too */
 vec3 p=(vRest-uLipO.xyz)*1e3;vec4 a=lipAt(p.x);float low=a.y-p.y;vec3 d=normalize(vec3(-p.x,0,-25))*.001*uTuck*max(4.5*smoothstep(1.,6.,max(low,p.y-a.x)),clamp((p.z-a.w+1.)*1.4,0.,6.)*smoothstep(0.,.8,low));P=(uHeadM*vec4(vRest+d,1)).xyz;Q=(uPrevHeadM*vec4(old+d,1)).xyz;}`;
const FS = `in vec3 vT0,vRest;flat in vec3 vT1;in float vAO;uniform sampler2D tDetail;uniform float uWhite;uniform vec3 uGum;
${CLAY}${LIPS}
void surface(inout Out o){
 mat3 Rh=mat3(uHeadM);vec3 N0=normalize(vN),V=normalize(uCam.xyz-vP);if(!gl_FrontFacing)N0=-N0;
 float on=layer(uLayA.z,vP);vec3 grey=vec3(mix(.42,.26,layer(uLayA.y,vP)));if(on<.004){clay(o,N0,vP,grey);return;}
 vec3 p=(vRest-uLipO.xyz)*1e3,Nh=N0*Rh,N=N0;float kind=vT1.z,shade=1.,nz=ign(gl_FragCoord.xy,uTime.z);bool tooth=kind>.5&&kind<1.5,tongue=kind>1.5;
 vec3 alb;float rough,sss,bump,f0=.045;vec2 g;
 float pxm=length(uCam.xyz-vP)/uCam.w*1e3;
 if(tooth){
  float id=vT1.y,hs=hash1(uint(id)*7u+3u),h2=hash1(uint(id)*13u+5u),low=step(13.5,id),k=vT0.y,mm=vT0.x,ac=vT0.z;
  vec2 u=vUV*1.15+vec2(hs*3.1,h2);float l=log2(max(pxm*42.,1e-3));vec3 d0=textureLod(tDetail,u,l).rgb;float e=max(1.,exp2(l))/512.;g=(vec2(textureLod(tDetail,u+vec2(e,0),l).r,textureLod(tDetail,u+vec2(0,e),l).r)-d0.r)*min(.25,.0014/e);
  vec3 body=mix(vec3(.535,.412,.296),vec3(.790,.750,.695),uWhite*uWhite),neck=body*vec3(.90,.77,.60),edge=body*vec3(.86,.90,.97);
  float wn=1.-smoothstep(0.,.42,k-.05*(d0.r-.5));alb=mix(body,neck,wn*.8);alb=mix(alb,edge,smoothstep(.72,.97,k)*.75);
  alb*=mix(vec3(1),vec3(.96,.90,.78),(h2*.7+low*.25)*(1.-uWhite*.6));alb*=.90+.12*hs;alb*=.94+.12*(d0.r-.2);
  alb*=mix(vec3(.78,.60,.48),vec3(1),smoothstep(0.,.45,mm));shade=mix(.3,1.,smoothstep(.2,2.6,mm));/* shadow line along the gum */ alb*=mix(vec3(1),vec3(.80,.70,.58),smoothstep(.86,1.,abs(ac)));
  rough=.17+.08*d0.r;sss=.24;
 }else if(tongue){
  vec2 u=vUV*2.7;float l=log2(max(pxm*19.,1e-3));vec3 d0=textureLod(tDetail,u,l).rgb;float e=max(1.,exp2(l))/512.;g=(vec2(textureLod(tDetail,u+vec2(e,0),l).b,textureLod(tDetail,u+vec2(0,e),l).b)-d0.b)*min(2.4,.016/e);
  float top=smoothstep(.0,.75,Nh.y+.25*Nh.z),m=vnoise(vRest*210.)*.6+vnoise(vRest*560.)*.4,groove=exp(-sq(p.x/(1.1+.5*m)))*top,coat=top*exp(-sq(p.x/11.))*smoothstep(.25,.7,m+.25);
  alb=mix(vec3(.40,.135,.120),vec3(.50,.235,.205),smoothstep(.25,.9,d0.b)*top);alb=mix(alb,vec3(.52,.33,.285),coat*(.35+.35*d0.b));alb*=(.80+.40*m)*(1.-.24*groove);g+=vec2(m-.5)*.10;rough=.24+.14*d0.b;sss=.5;f0=.036;
 }else{
  vec2 u=vUV;float l=log2(max(pxm*36.,1e-3));vec3 d0=textureLod(tDetail,u,l).rgb;float e=max(1.,exp2(l))/512.;g=(vec2(textureLod(tDetail,u+vec2(e,0),l).g,textureLod(tDetail,u+vec2(0,e),l).g)-d0.g)*min(.6,.0042/e);float mm=vT0.x;
  alb=mix(uGum*vec3(1.12,1.05,1.05),uGum*vec3(.92,.66,.66),smoothstep(1.,6.,mm));alb*=.88+.24*d0.g;alb*=mix(vec3(.92,.84,.83),vec3(1),smoothstep(0.,.6,mm));rough=.40;f0=.034;sss=.6;
 }
 {vec3 a=normalize(cross(vec3(0,1,.01),Nh)),b=cross(Nh,a);N=normalize(N0-Rh*(a*g.x+b*g.y));}
 // ---- light through the lips
 float sao=screenAO(gl_FragCoord.xy),bao=mix(vAO,1.,.12),sky=lipSky(p),NoV=saturate(dot(N,V))+1e-3;vec4 la=lipAt(clamp(p.x*.6,uLipX.x,uLipX.y));vec3 toOut=normalize(vec3(p.x*.6,.5*(la.x+la.y),la.z+3.)-p);float face=saturate(dot(Nh,toOut)*.75+.25);
 float ao=sky*bao*mix(1.,sao,.5)*mix(1.,face,.7);vec3 Na=normalize(mix(N,Rh*toOut,.65*(1.-sky)));
 vec3 D=envDiffuse(Na)*aoBounce(ao,alb*vec3(1.,.8,.8)),D0=envDiffuse(Rh*vec3(0,0,1));float sh[4];for(int i=0;i<4;i++)sh[i]=1.;vec3 K=vec3(0);
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz,Lh=L*Rh;float nl=dot(N,L),wr=tooth?.18:.12,w=saturate((nl+wr)/(1.+wr)),v=lipVis(p,Lh,uLDir[i].w);float s=w>0.&&v>0.?shadow(i,vP,N0,nz,.0006)*hairShadow(vP,L,nz,.012):0.;sh[i]=s*v;D+=uLCol[i].rgb*(w*s*v*mix(1.,bao,.6)/PI);D0+=uLCol[i].rgb*(saturate(Lh.z)/PI);
  if(uLCol[i].w>.5&&nl>0.){vec3 H=normalize(L+V);float a=sq(rough)+uLDir[i].w*.35;K+=uLCol[i].rgb*(nl*s*v*min(D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a),9.)*shade*F_Schlick(f0,saturate(dot(H,V))));}}
 D+=D0*vec3(.050,.022,.019)*(.35+.65*sky)*(tooth?.8*bao+.1:1.);/* light that bounced around inside */ if(tooth){float near=(1.-smoothstep(3.,11.,la.z-p.z))*(1.-smoothstep(.08,.45,sky));/* just behind barely parted lips teeth stay pale: light comes through the lips and from tooth to tooth */ D=D*mix(vec3(1.,.74,.62),vec3(1),max(smoothstep(0.,.35,ao),near*.8))+D0*vec3(.36,.29,.25)*(near*bao);}
 vec3 R=reflect(-V,N);float vis=lipVis(p,R*Rh,.10+rough)*mix(bao,1.,.35)*mix(1.,sao,.3)*shade;vec2 e=envBRDF(rough,NoV);
 vec3 sp=envSpecular(R,rough)*vis*specShadow(R,rough,sh)+D0*vec3(.10,.045,.04)*(1.-vis)*sky;o.specular=sp*(f0*e.x+e.y*.8)+K;
 o.diffuse=D;o.sss=sss;o.albedo=alb;o.N=N;
 o.rough=rough;
#ifdef PICTURE
 {/* a 3D file: other programs light the inside as if there were no lips, so the darkness is painted, by the depth alone, because the lips move */
  float s=halfOpen(p),a=(tongue?s*sqrt(s):s)*mix(bao,1.,tooth?.3:.6)*mix(1.,face,.4);vec3 L=aoBounce(a,alb*vec3(1.,.8,.8))+vec3(.050,.022,.019)*(.35+.65*s);if(tooth)L=mix(vec3(luma(L)),L,.6);o.diffuse=L;
  s=smoothstep(.3,.8,s);o.open=mix(.35,1.,s);o.rough=mix(.85,rough,s);o.N=normalize(mix(N0,N,s));/* hardly anything mirrors deep inside: they would show the whole room there */}
#endif
 if(on<1.){Out c=o;clay(c,N0,vP,grey);o.specular=mix(c.specular,o.specular,on);o.diffuse*=on;}
}`;
export async function createMouth(engine, data) {
  const gl = engine.gl, H = engine.human, a = H.a, T = engine.base + 'tex/'; const [tDetail, raw] = await Promise.all([imageTexture(gl, T + 'mouth_detail.jpg', { wrap: 'repeat', aniso: 4 }), fetchBytes(T + 'mouth_teeth.bin')]);
  // one vertex array: both rows with their gums, then the tongue
  const [nT, nI, nH] = new Uint32Array(raw, 0, 4), src = new Uint8Array(raw, 16, nT * 20), S16 = new Int16Array(raw, 16, nT * 10), at = 16 + nT * 20, to = a.idx_tongue; let g0 = 1e9, g1 = 0; for (const v of to) { g0 = Math.min(g0, v); g1 = Math.max(g1, v + 1); }
  const n = nT + g1 - g0, B = 32, buf = new ArrayBuffer(n * B), U8 = new Uint8Array(buf), U16 = new Uint16Array(buf), F = new Float32Array(buf), ix = new Uint16Array(nI + to.length); ix.set(new Uint16Array(raw, at, nI)); to.forEach((v, i) => ix[nI + i] = v - g0 + nT);
  for (let i = 0; i < nT; i++) { U16[i * 16] = S16[i * 10 + 3]; F[i * 8 + 1] = S16[i * 10 + 8] / 600 / 14.2; F[i * 8 + 2] = S16[i * 10 + 9] / 600 / 14.2; for (let k = 0; k < 3; k++) F[i * 8 + 3 + k] = S16[i * 10 + k] / 12000; for (let k = 0; k < 8; k++) U8[i * B + 24 + k] = src[i * 20 + 8 + k]; }
  for (let i = 0; i < g1 - g0; i++) { const o = nT + i, r = g0 + i; U16[o * 16] = 99; U16[o * 16 + 1] = a.rGeo[r]; F[o * 8 + 1] = a.rUV[r * 2]; F[o * 8 + 2] = a.rUV[r * 2 + 1]; }
  const vao = gl.createVertexArray(), up = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); }; gl.bindVertexArray(vao); up(gl.ARRAY_BUFFER, buf); for (let l = 0; l < 5; l++) gl.enableVertexAttribArray(l);
  gl.vertexAttribIPointer(0, 2, gl.UNSIGNED_SHORT, B, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, B, 4); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, B, 12); gl.vertexAttribPointer(3, 4, gl.BYTE, true, B, 24); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, B, 28); up(gl.ELEMENT_ARRAY_BUFFER, ix); gl.bindVertexArray(null);
  // each row follows GNM's teeth: the smooth bend that fits this person's teeth best in the present expression, now and one frame ago
  const pts = new Uint16Array(raw, at + nI * 2, nH * 2), fit = new Float32Array(raw.slice(at + nI * 2 + nH * 4)), jaw = new Float32Array(120), set = [0, 0]; let held = false, sized = -1;
  const rows = (P, step, out) => { out.fill(0, 0, 60); for (let j = 0; j < 2; j++) for (let k = 0; k < 10; k++) for (let i = 0, o = (j * 10 + k) * 3, m = (j * 10 + k) * nH; i < nH; i++) { const w = fit[m + i], v = pts[j * nH + i] * step; out[o] += w * P[v]; out[o + 1] += w * P[v + 1]; out[o + 2] += w * P[v + 2]; } };
  /** Where somebody's lower front teeth stand higher than the edges of the upper ones, they belong behind them, and not too high. Leaves the overlap in human.bite (metres, below 0 = apart) for the jaw (acting/face.js). */
  const settle = () => { const b = new Float32Array(60), edge = (o, y, z) => [1, 2].map(c => { const g = k => b[(o + k) * 3 + c]; return g(0) + g(2) * y + g(3) * z + g(5) * z * z + g(8) * y * z + g(9) * y * y; }); rows(H.rest, 3, b); const [yu, zu] = edge(0, ...UP), [yl, zl] = edge(10, ...LOW), over = yl - yu; set[0] = Math.max(0, over - .0011); set[1] = Math.max(0, zl - zu + .0026) * smooth(-.0003, .0009, over); H.bite = over - set[0]; };
  const bend = () => { if (sized !== H.shapeVersion) { sized = H.shapeVersion; settle(); } rows(H.cur, 4, jaw); jaw[31] -= set[0]; jaw[32] -= set[1]; if (!held || engine.photo) { jaw.copyWithin(60, 0, 60); held = true; } };
  // both rows seen from above: the foremost point of the crowns in every 2 mm, as stored, from the person's right to their left
  const outline = [0, 1].map(j => { const m = new Map(); for (let i = 0; i < nT; i++) { const id = U16[i * 16], p = [...F.subarray(i * 8 + 3, i * 8 + 6)], k = Math.round(p[0] * 10); if (id < 28 && id > 13 === !!j && !(m.get(k)?.[2] >= p[2])) m.set(k, p); } return [...m.values()].sort((p, q) => p[0] - q[0]); }), back = new Float32Array(6);
  /** A strong smile, above all of a narrow mouth, draws the lips back past the teeth. Then the rows give way, in the middle and more towards the sides, until they lie behind the line again where the lips would touch.
   *  For the upper lip the whole row steps back. For the lower lip, as far as it covers the upper teeth, only their edges lean back: the gum stays close to the upper lip. */
  const giveWay = (c, line, io) => {
    let a = 0, b = 0; const behind = (j, from, to, edges) => {
      const at = (x, y, z, c) => { const g = k => jaw[(j * 10 + k) * 3 + c]; return g(0) + g(1) * x + g(2) * y + g(3) * z + g(4) * x * x + g(5) * z * z + g(6) * x * z + g(7) * x * y + g(8) * y * z + g(9) * y * y; }, P = outline[j].map(([x, y, z]) => [x, at(x, y, z, 0), at(x, UP[0], z, 1), at(x, y, z, 2)]), D = [];
      for (let k = from + 1; k < to - 1; k++) {   // how far the row stands in front of each point of the line; the corners of the mouth do not count
        const v = line[k] * 4, n = P.findIndex(p => p[1] > c[v]); if (n < 1) continue; const p = P[n - 1], q = P[n], t = (c[v] - p[1]) / (q[1] - p[1]), m = i => p[i] + (q[i] - p[i]) * t, x = m(0), d = (m(3) - c[v + 2] - (edges ? a + b * x * x : 0)) * smooth(0, 3, Math.min(k - from, to - 1 - k)) * (edges ? smooth(-.0015, .001, c[v + 1] - m(2)) : 1); if (d > 0) D.push([x, d]);
      }
      let A = edges ? 0 : a, B = edges ? 0 : b; for (const [x, d] of D) A = Math.max(A, d * (1 - smooth(.25, .5, Math.abs(x)))); for (const [x, d] of D) if (d > A) B = Math.max(B, (d - A) / (x * x)); return [A, B];
    };
    [a, b] = behind(0, 0, io); const [e, f] = behind(0, io, line.length, true); back.set([a, b, e, f]); a += e; b += f; back.set(behind(1, io, line.length), 4);   // the lower row never gives way less than the edges of the upper one, or they would meet
  };
  // opening of the lips from the current vertices
  const lip = new Float32Array((NL + 1) * 4), rings = data.lips.loop, io = data.lips.outer; let U = null, dirty = true, ver = -1;
  const refresh = () => {
    if (!dirty && ver === H.shapeVersion) return U; dirty = false; ver = H.shapeVersion; bend(); const c = H.cur, L = rings[0], m = L.length; let ox = 0, oy = 0, oz = 0; for (const v of L) { ox += c[v * 4] / m; oy += c[v * 4 + 1] / m; oz += c[v * 4 + 2] / m; }
    let x0 = 1e9, x1 = -1e9; for (const v of rings[1]) { const x = (c[v * 4] - ox) * 1e3; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } let open = 0;
    for (let i = 0; i <= NL; i++) {
      const x = x0 + (x1 - x0) * (.02 + .96 * i / NL); let u = 1e9, l = -1e9, z = -1e9, zl = 0;
      for (const R of rings) for (let k = 0; k < m; k++) { const p = R[k] * 4, q = R[(k + 1) % m] * 4, xa = (c[p] - ox) * 1e3, xb = (c[q] - ox) * 1e3; if ((xa - x) * (xb - x) > 0 || xa === xb) continue; const t = (x - xa) / (xb - xa), y = (c[p + 1] + (c[q + 1] - c[p + 1]) * t - oy) * 1e3, zz = (c[p + 2] + (c[q + 2] - c[p + 2]) * t - oz) * 1e3; if (k < io) { if (y < u) { u = y; z = Math.max(z, zz); } } else if (y > l) { l = y; zl = zz; } }
      if (u > 1e8) u = 0; if (l < -1e8) l = 0; if (z < -1e8) z = 0; if (u < l) u = l = .5 * (u + l); open = Math.max(open, u - l); lip.set([u, l, z, zl], i * 4);
    }
    giveWay(c, rings[2], io); return U = { uJaw: jaw, uBack: back, uTuck: 1, uLip: lip, uLipX: [x0, x1, 0, open], uLipO: [ox, oy, oz, 0] };
  };
  const self = {
    /** Uniforms that go with the LIPS shader chunk, for any other material that lines the mouth. */
    lipUniforms: refresh, glsl: LIPS, update() { dirty = true; jaw.copyWithin(60, 0, 60); },
    material: engine.addMaterial(new MeshMaterial(engine, { name: 'mouth', views: ['skin', 'muscles'], vertex: VS, fragment: FS, cull: false, uniforms: (e, pass) => pass !== 'SHADE' ? refresh() : { ...refresh(), tDetail, uWhite: Math.min(1, Math.max(0, +e.params.eyes.teeth || 0)), uGum: [.49, .20, .185] }, 
      draw(e, p, pass) {
        if (refresh().uLipX[3] < .05) return; // closed lips hide all of it
        if (pass === 'SHADOW' && !e.photo && e.camera.dist > .001 * e.pxPerM) return; // more than 1 mm per pixel: too far away for shadows between teeth
        gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null);
      } })),
  };
  engine.addModule(self); return self;
}
