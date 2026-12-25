// Teeth, gums and tongue. How much light reaches a point inside the mouth is worked out from the lip vertices of the current frame:
// the opening is a pair of curves (upper and lower lip edge), and light, reflections and the sky only count where they pass between them.
import { MeshMaterial } from '../core/renderer.js';
import { imageTexture } from '../core/gl.js';
import { fetchBytes } from '../core/human.js';
import { CLAY } from './clay.js';
export const NL = 16;                              // lip curve segments
/** Shared GLSL: the mouth opening. p and d in head space, mm, relative to uLipO. */
export const LIPS = `
uniform vec4 uLip[${NL + 1}];/* upper edge y, lower edge y, z of the lips, - */ uniform vec4 uLipX;/* x range, softness, opening height */ uniform vec4 uLipO;/* origin in rest head space, metres */
vec4 lipAt(float x){float t=saturate((x-uLipX.x)/(uLipX.y-uLipX.x))*${NL}.;int i=min(int(t),${NL - 1});return mix(uLip[i],uLip[i+1],t-float(i));}
/* 1 for what sticks out past the lips, such as the tongue: nothing covers it there */
float lipOut(vec3 p){return smoothstep(0.,2.5,p.z-lipAt(p.x).z);}
float lipVis(vec3 p,vec3 d,float w){float o=lipOut(p);if(d.z<.04)return o;float t=max(lipAt(p.x).z-p.z,0.)/d.z;vec3 q=p+t*d;t=clamp((lipAt(q.x).z-p.z)/d.z,0.,90.);q=p+t*d;vec4 a=lipAt(q.x);float s=.35+t*w;float e=min(q.x-uLipX.x,uLipX.y-q.x);return mix(smoothstep(-s,s,a.x-q.y)*smoothstep(-s,s,q.y-a.y)*smoothstep(-s,s*2.,e),1.,o);}
/* share of the sky seen through the opening from p, for a surface that faces it */
float lipSky(vec3 p){vec4 a=lipAt(p.x);float z=max(a.z-p.z,.5),u=a.x-p.y,l=p.y-a.y,r=uLipX.y-p.x,m=p.x-uLipX.x;float v=.5*(u/sqrt(u*u+z*z)+l/sqrt(l*l+z*z)),h=.5*(r/sqrt(r*r+z*z)+m/sqrt(m*m+z*z));return mix(saturate(v)*saturate(h),1.,lipOut(p));}
`;
const VS = `${LIPS}layout(location=0) in uint aGeo;layout(location=1) in vec2 aUV;layout(location=2) in vec3 aT0;layout(location=3) in vec3 aT1;out vec3 vT0,vRest;flat out vec3 vT1;out float vAO;
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){P=geoPos(aGeo);N=geoNrm(aGeo);Q=geoPrev(aGeo);uv=aUV;vT0=aT0;vT1=aT1;vAO=aT1.x;vRest=geoRest(aGeo);
 /* gums and roots that lips or chin cover are pulled back, so strong expressions never push them through the skin */
 if(aT1.z<1.5){vec3 q=(vRest-uLipO.xyz)*1e3;vec4 a=lipAt(q.x);vec3 d=mat3(uHeadM)*vec3(0,0,-.0045*smoothstep(1.,6.,max(a.y-q.y,q.y-a.x)));P+=d;Q+=d;}}`;
const FS = `in vec3 vT0,vRest;flat in vec3 vT1;in float vAO;uniform sampler2D tDetail;uniform float uWhite;uniform vec3 uGum;
${CLAY}${LIPS}
void surface(inout Out o){
 mat3 Rh=mat3(uHeadM);vec3 N0=normalize(vN),V=normalize(uCam.xyz-vP);if(!gl_FrontFacing)N0=-N0;
 float on=layer(uLayA.z,vP);vec3 grey=vec3(mix(.42,.26,layer(uLayA.y,vP)));if(on<.004){clay(o,N0,vP,grey);return;}
 vec3 p=(vRest-uLipO.xyz)*1e3,Nh=N0*Rh,N=N0;float kind=vT1.z,nz=ign(gl_FragCoord.xy,uTime.z);bool tooth=kind>.5&&kind<1.5,tongue=kind>1.5;
 vec3 alb;float rough,sss,bump,f0=.045;vec2 g;
 float pxm=length(uCam.xyz-vP)/uCam.w*1e3;
 if(tooth){
  float id=vT1.y,hs=hash1(uint(id)*7u+3u),h2=hash1(uint(id)*13u+5u),low=step(15.5,id),k=vT0.y,mm=vT0.x,ac=vT0.z;
  vec2 u=vec2(ac*.42+hs*3.1,mm*.085+h2);float l=log2(max(pxm*42.,1e-3));vec3 d0=textureLod(tDetail,u,l).rgb;float e=max(1.,exp2(l))/512.;g=(vec2(textureLod(tDetail,u+vec2(e,0),l).r,textureLod(tDetail,u+vec2(0,e),l).r)-d0.r)*min(1.6,.009/e);
  vec3 body=mix(vec3(.535,.412,.296),vec3(.690,.628,.566),uWhite),neck=body*vec3(.86,.70,.50),edge=body*vec3(.86,.90,.97);
  float wn=1.-smoothstep(0.,.42,k-.05*(d0.r-.5));alb=mix(body,neck,wn*.8);alb=mix(alb,edge,smoothstep(.72,.97,k)*.75);
  alb*=mix(vec3(1),vec3(.96,.90,.78),(h2*.7+low*.25)*(1.-uWhite*.6));alb*=.90+.12*hs;alb*=.94+.12*(d0.r-.2);
  alb*=mix(vec3(.62,.44,.33),vec3(1),smoothstep(0.,.55,mm));/* shadow line along the gum */ alb*=mix(vec3(1),vec3(.80,.70,.58),smoothstep(.70,1.02,abs(ac)));
  rough=.17+.08*d0.r;sss=.24;
  /* the mesh ends in a point at the top of the arch; gum colour rounds it */ float cut=.925+.025*hs-.30*ac*ac;float gm=smoothstep(cut-.012-pxm*.05,cut+.012+pxm*.05,vUV.x);alb*=mix(vec3(1),vec3(.74,.56,.46),smoothstep(cut-.07,cut,vUV.x));alb=mix(alb,uGum*vec3(1.1,1.03,1.03),gm);rough=mix(rough,.3,gm);sss=mix(sss,.6,gm);
 }else if(tongue){
  vec2 u=vUV*2.7;float l=log2(max(pxm*19.,1e-3));vec3 d0=textureLod(tDetail,u,l).rgb;float e=max(1.,exp2(l))/512.;g=(vec2(textureLod(tDetail,u+vec2(e,0),l).b,textureLod(tDetail,u+vec2(0,e),l).b)-d0.b)*min(2.4,.016/e);
  float top=smoothstep(.0,.75,Nh.y+.25*Nh.z),m=vnoise(vRest*210.)*.6+vnoise(vRest*560.)*.4,groove=exp(-sq(p.x/(1.1+.5*m)))*top,coat=top*exp(-sq(p.x/11.))*smoothstep(.25,.7,m+.25);
  alb=mix(vec3(.40,.135,.120),vec3(.50,.235,.205),smoothstep(.25,.9,d0.b)*top);alb=mix(alb,vec3(.52,.33,.285),coat*(.35+.35*d0.b));alb*=(.80+.40*m)*(1.-.24*groove);g+=vec2(m-.5)*.10;rough=.24+.14*d0.b;sss=.5;f0=.036;
 }else{
  vec2 u=vec2(vUV.x,vUV.y)*7.;float l=log2(max(pxm*36.,1e-3));vec3 d0=textureLod(tDetail,u,l).rgb;float e=max(1.,exp2(l))/512.;g=(vec2(textureLod(tDetail,u+vec2(e,0),l).g,textureLod(tDetail,u+vec2(0,e),l).g)-d0.g)*min(1.,.007/e);float mm=vT0.x;
  alb=mix(uGum*vec3(1.12,1.05,1.05),uGum*vec3(.92,.66,.66),smoothstep(1.,6.,mm));alb*=.88+.24*d0.g;alb*=mix(vec3(.92,.84,.83),vec3(1),smoothstep(0.,.6,mm));rough=.34;f0=.034;sss=.6;
 }
 {vec3 a=normalize(cross(vec3(0,1,.01),Nh)),b=cross(Nh,a);N=normalize(N0-Rh*(a*g.x+b*g.y));}
 // ---- light through the lips
 float sao=screenAO(gl_FragCoord.xy),bao=mix(vAO,1.,.12),sky=lipSky(p),NoV=saturate(dot(N,V))+1e-3;vec4 la=lipAt(clamp(p.x*.6,uLipX.x,uLipX.y));vec3 toOut=normalize(vec3(p.x*.6,.5*(la.x+la.y),la.z+3.)-p);float face=saturate(dot(Nh,toOut)*.75+.25);
 float ao=sky*bao*mix(1.,sao,.5)*mix(1.,face,.7);vec3 Na=normalize(mix(N,Rh*toOut,.65*(1.-sky)));
 vec3 D=envDiffuse(Na)*aoBounce(ao,alb*vec3(1.,.8,.8)),D0=envDiffuse(Rh*vec3(0,0,1));float sh[4];for(int i=0;i<4;i++)sh[i]=1.;vec3 K=vec3(0);
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz,Lh=L*Rh;float nl=dot(N,L),wr=tooth?.18:.12,w=saturate((nl+wr)/(1.+wr)),v=lipVis(p,Lh,uLDir[i].w);float s=w>0.&&v>0.?shadow(i,vP,N0,nz,.0006)*hairShadow(vP,L,nz,.012):0.;sh[i]=s*v;D+=uLCol[i].rgb*(w*s*v*mix(1.,bao,.6)/PI);D0+=uLCol[i].rgb*(saturate(Lh.z)/PI);
  if(uLCol[i].w>.5&&nl>0.){vec3 H=normalize(L+V);float a=sq(rough)+uLDir[i].w*.35;K+=uLCol[i].rgb*(nl*s*v*min(D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a),40.)*F_Schlick(f0,saturate(dot(H,V))));}}
 D+=D0*vec3(.050,.022,.019)*(.35+.65*sky)*(tooth?.8:1.);/* light that bounced around inside */
 vec3 R=reflect(-V,N);float vis=lipVis(p,R*Rh,.10+rough)*mix(bao,1.,.35)*mix(1.,sao,.3);vec2 e=envBRDF(rough,NoV);
 vec3 sp=envSpecular(R,rough)*vis*specShadow(R,rough,sh)+D0*vec3(.10,.045,.04)*(1.-vis)*sky;o.specular=sp*(f0*e.x+e.y*.8)+K;
 o.diffuse=D;o.sss=sss;o.albedo=alb;o.N=N;
 if(on<1.){Out c=o;clay(c,N0,vP,grey);o.specular=mix(c.specular,o.specular,on);o.diffuse*=on;}
}`;
export async function createMouth(engine, data) {
  const gl = engine.gl, H = engine.human, a = H.a, T = engine.base + 'tex/'; const [tDetail, raw] = await Promise.all([imageTexture(gl, T + 'mouth_detail.jpg', { wrap: 'repeat', aniso: 4 }), fetchBytes(T + 'mouth_teeth.bin')]);
  // own vertex array: the teeth and tongue render vertices plus the baked tooth data
  const K = new Float32Array(raw), ti = a.idx_teeth, to = a.idx_tongue; let n0 = 1e9; for (const v of ti) n0 = Math.min(n0, v); const nT = K.length / 7; let g0 = 1e9, g1 = 0; for (const v of to) { g0 = Math.min(g0, v); g1 = Math.max(g1, v + 1); }
  const n = nT + g1 - g0, geo = new Uint32Array(n), f = new Float32Array(n * 8), ix = new Uint16Array(ti.length + to.length); const vtx = (o, r, k) => { geo[o] = a.rGeo[r]; f[o * 8] = a.rUV[r * 2]; f[o * 8 + 1] = a.rUV[r * 2 + 1]; f.set(k, o * 8 + 2); };
  for (let i = 0; i < nT; i++) { vtx(i, n0 + i, K.subarray(i * 7, i * 7 + 6)); if (K[i * 7 + 5] > .5) f[i * 8] = K[i * 7 + 6]; }; for (let i = 0; i < g1 - g0; i++) vtx(nT + i, g0 + i, [0, 0, 0, 1, 0, 2]); ti.forEach((v, i) => ix[i] = v - n0); to.forEach((v, i) => ix[ti.length + i] = v - g0 + nT);
  const vao = gl.createVertexArray(), buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); }; gl.bindVertexArray(vao); buf(gl.ARRAY_BUFFER, geo); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0); buf(gl.ARRAY_BUFFER, f); [[1, 2, 0], [2, 3, 8], [3, 3, 20]].forEach(([l, c, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 32, o); }); buf(gl.ELEMENT_ARRAY_BUFFER, ix); gl.bindVertexArray(null);
  // opening of the lips from the current vertices
  const lip = new Float32Array((NL + 1) * 4), rings = data.lips.loop, io = data.lips.outer; let U = null, dirty = true, ver = -1;
  const refresh = () => {
    if (!dirty && ver === H.shapeVersion) return U; dirty = false; ver = H.shapeVersion; const c = H.cur, L = rings[0], m = L.length; let ox = 0, oy = 0, oz = 0; for (const v of L) { ox += c[v * 4] / m; oy += c[v * 4 + 1] / m; oz += c[v * 4 + 2] / m; }
    let x0 = 1e9, x1 = -1e9; for (const v of rings[1]) { const x = (c[v * 4] - ox) * 1e3; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } let open = 0;
    for (let i = 0; i <= NL; i++) {
      const x = x0 + (x1 - x0) * (.02 + .96 * i / NL); let u = 1e9, l = -1e9, z = -1e9;
      for (const R of rings) for (let k = 0; k < m; k++) { const p = R[k] * 4, q = R[(k + 1) % m] * 4, xa = (c[p] - ox) * 1e3, xb = (c[q] - ox) * 1e3; if ((xa - x) * (xb - x) > 0 || xa === xb) continue; const t = (x - xa) / (xb - xa), y = (c[p + 1] + (c[q + 1] - c[p + 1]) * t - oy) * 1e3, zz = (c[p + 2] + (c[q + 2] - c[p + 2]) * t - oz) * 1e3; if (k < io) { if (y < u) { u = y; z = Math.max(z, zz); } } else if (y > l) l = y; }
      if (u > 1e8) u = 0; if (l < -1e8) l = 0; if (z < -1e8) z = 0; if (u < l) u = l = .5 * (u + l); open = Math.max(open, u - l); lip.set([u, l, z, 0], i * 4);
    }
    return U = { uLip: lip, uLipX: [x0, x1, 0, open], uLipO: [ox, oy, oz, 0] };
  };
  const self = {
    /** Uniforms that go with the LIPS shader chunk, for any other material that lines the mouth. */
    lipUniforms: refresh, glsl: LIPS, update() { dirty = true; },
    material: engine.addMaterial(new MeshMaterial(engine, { name: 'mouth', vertex: VS, fragment: FS, cull: false, uniforms: (e, pass) => pass !== 'SHADE' ? refresh() : { ...refresh(), tDetail, uWhite: Math.min(1, Math.max(0, +e.params.eyes.teeth || 0)), uGum: [.43, .165, .150] }, draw(e, p) { gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null); } })),
  };
  engine.addModule(self); return self;
}
