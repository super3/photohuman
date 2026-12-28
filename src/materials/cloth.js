// Cloth shading: yarn-level tiles (knit, rib, weave), simulated fold normals, sewn seams drawn per pixel, fuzz sheen. One program draws every garment.
import { MeshMaterial } from '../core/renderer.js';
import { Program, imageTexture } from '../core/gl.js';
import { VERTEX } from '../shaders/common.glsl.js';
/** Layers of the fabric tile array (assets/tex/cloth_<name>.png) with their real-world size in metres and full height range in metres. */
export const TILES = { jersey: [0, .0128, .0002], rib: [1, .0112, .00147], wool: [2, .0144, .00045], fleece: [3, .0128, .00029], poplin: [4, .0096, .00011], denim: [5, .01152, .00021], twill: [6, .0096, .00011], leather: [7, .016, .00008] };
export const SLOTS = 9;                       // parts per garment: 0 main cloth, 1 rib, 2.. trim, laces, buttons, rubber

const VERT = `layout(location=0) in uint aGeo;layout(location=1) in vec2 aUV;layout(location=2) in uint aTan;layout(location=3) in vec2 aAng;layout(location=4) in vec2 aSeam;layout(location=5) in uvec2 aInfo;
uniform uint uOff;uniform float uSize;out vec4 vT;out vec2 vS;out vec3 vRest;flat out uvec2 vInfo;
#ifdef KNIT
layout(location=6) in uvec4 aFar;out vec3 vE;   /* eight points round this one, see round() in src/cloth/snug.js */
/* how much the cloth is stretched (above 0) or pushed together here, against the body at rest: across the ribs, along them, and the shear; the best fit to the eight distances */
vec3 strain(vec3 P,uint g){vec3 r=geoRest(g),R[8],e=geoRest(aTan+uOff)-r,y=vec3(0);uint J[8];for(int k=0;k<8;k++){J[k]=uOff+(k<4?aFar[k]&65535u:aFar[k-4]>>16);R[k]=geoRest(J[k])-r;}vec3 n=normalize(cross(R[0]-R[4],R[2]-R[6])+1e-9);
 e=normalize(e-n*dot(n,e)+1e-9);vec3 t=cos(aAng.x)*e+sin(aAng.x)*cross(n,e),b=cross(n,t)*(aAng.y<0.?-1.:1.);mat3 A=mat3(.02);
 for(int k=0;k<8;k++){float l=dot(R[k],R[k]);if(l<1e-7)continue;vec3 d=geoPos(J[k])-P;vec2 q=normalize(vec2(dot(R[k],t),dot(R[k],b))+1e-9);vec3 m=vec3(q*q,q.x*q.y);A+=outerProduct(m,m);y+=m*.5*(dot(d,d)/l-1.);}return inverse(A)*y;}
#endif
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){uint g=aGeo+uOff;P=geoPos(g);N=geoNrm(g);Q=geoPrev(g);uv=aUV;vInfo=aInfo;vS=aSeam;
#ifdef SHADE
 vec3 e=geoPos(aTan+uOff)-P;e-=N*dot(N,e);float l=length(e);e=l>1e-7?e/l:basis(N)[0];vT=vec4(cos(aAng.x)*e+sin(aAng.x)*cross(N,e),aAng.y<0.?-1.:1.);vRest=geoRest(g);
#ifdef KNIT
 vE=strain(P,g);
#endif
#else
 vT=vec4(0);vRest=vec3(0);
#ifdef KNIT
 vE=vec3(0);
#endif
#endif
}`;

const FRAG = `in vec4 vT;in vec2 vS;in vec3 vRest;flat in uvec2 vInfo;
uniform highp sampler2DArray tFab;uniform sampler2D tFold;uniform float uSize;
uniform vec4 uCol[${SLOTS}];   /* dyed colour, sheen */
uniform vec4 uMat[${SLOTS}];   /* tile layer, tiles per metre, relief strength, roughness */
uniform vec4 uMat2[${SLOTS}];  /* parallax depth m, yarn colour variation, garment wash, second-colour amount (denim weft) */
uniform vec4 uThread;          /* topstitch colour, strength of stitches */
uniform float uFig;            /* 1 man's drape .. 0 woman's: which half of the fold map; mixed only near the middle, two sets of folds look like neither */
uniform float uTall;           /* template height over this person's height, for marks at fixed places on the leg */
const vec3 CLAYC=vec3(.42);
float D_charlie(float NoH,float a){float i=1./a,s2=max(1.-NoH*NoH,.0078);return (2.+i)*pow(s2,i*.5)/(2.*PI);}
/* directional albedo of the sheen lobe (fit for alpha .3 to .6) */
float sheenE(float NoV,float a){float r=a*a;float p=a<.25?-339.2*r+161.4*a-25.9:-8.48*r+14.3*a-9.95,q=a<.25?44.*r-23.7*a+3.26:1.97*r-3.27*a+.72;return exp(p*NoV+q)+(a<.25?0.:.1*(a-.25));}
/* a row of stitches at some distance from the seam: as wide as the thread, or a pixel wide and fainter when seen from afar. fd, fs: change of d and s over one pixel */
float stitch(float d,float s,float at,float w,float per,float fd,float fs){float W=sqrt(w*w+fd*fd*.4),a=(d-at)/W,t=abs(fract(s/per)-.5)*2.;return exp(-a*a*2.2)*w/W*mix(smoothstep(1.,.62,t),.75,smoothstep(.2,.6,fs/per));}
#define ST(o,at,w,per) stitch(d,al+o,at,w,per,fd,fs)
#ifdef KNIT
in vec3 vE;uniform sampler2D tCrease;uniform vec2 uKnit;   /* metres from one broad rib to the next (0: smooth), how deep the furrows look */
const float TILE=.24,TURN=PI/6.;   /* metres the picture of the creases covers; they lie one of six ways, or between two of them */
/* creases of cloth that is pushed together, straight across the way it is pushed: slope (x, y) and how deep in one (z). E: strain, slack: how much too long the cloth is anyway */
vec3 creases(vec2 uv,vec2 dx,vec2 dy,vec3 E,float slack){E.y-=slack;float m=.5*(E.x+E.y),q=.5*length(vec2(E.x-E.y,E.z)),c=q-m+.22*max(m+q,0.)-.030-.022*(vnoise(vec3(uv*31.,3.))*2.-1.);if(c<=0.)return vec3(0);
 float f=mod(.5*atan(E.z,E.x-E.y)+PI*.5,PI)/TURN,w=smoothstep(.3,.7,fract(f));vec3 o=vec3(0);for(int k=0;k<2;k++){float g=k==0?1.-w:w,i=mod(floor(f)+float(k),6.),a=i*TURN;if(g<=0.)continue;vec2 v=vec2(cos(a),sin(a)),u=vec2(v.y,-v.x);
  vec3 t=textureGrad(tCrease,vec2(dot(uv,u),-dot(uv,v))/TILE+i*vec2(.37,.61),vec2(dot(dx,u),-dot(dx,v))/TILE,vec2(dot(dy,u),-dot(dy,v))/TILE).rgb;t.xy=t.xy*2.-1.;o+=g*vec3(t.x*u+t.y*v,smoothstep(.8,.1,t.z));}return o*c/(c+.05);}
#endif
void surface(inout Out o){
 vec3 P=vP,V=normalize(uCam.xyz-P),Ng=normalize(vN);float ff=gl_FrontFacing?1.:-1.;Ng*=ff;int part=int(vInfo.x);uint sty=vInfo.y;
 vec4 col=uCol[part],m=uMat[part],m2=uMat2[part];float L=layer(uLayA.w,P);
 vec3 T=normalize(vT.xyz-Ng*dot(Ng,vT.xyz)+1e-6),B=cross(Ng,T)*vT.w*ff;vec2 uv=vUV*uSize;vec2 dx=dFdx(uv),dy=dFdy(uv),r0=vec2(dFdx(vS.x),dFdy(vS.x)),slub=vec2(uv.x*620.,uv.y*7.);float slubW=length(vec2(dFdx(slub.x),dFdy(slub.x)));float px=max(length(dx),length(dy)),nz=ign(gl_FragCoord.xy,uTime.z);
 vec2 tuv=uv*m.y,tx=dx*m.y*.72,ty=dy*m.y*.72;
 /* relief of thick ribs: short height-field march, only while the relief covers more than a few pixels */
 float par=m2.x*L*(1.-smoothstep(.25,.7,px/max(m2.x,1e-5)));
 if(par>1e-5){vec3 v=vec3(dot(V,T),dot(V,B),max(dot(V,Ng),.18));vec2 st=-v.xy/v.z*par*m.y/6.;float h=1.,ph,H,pH=1.;H=1.;for(int i=0;i<6;i++){ph=h;pH=H;H=textureGrad(tFab,vec3(tuv,m.x),tx,ty).b;if(H>=h)break;h-=1./6.;tuv+=st;}if(H>=h&&h<1.){float a=H-h,b=ph-pH+1e-4;tuv-=st*clamp(a/(a+max(b,0.)),0.,1.);}}
 vec4 t=textureGrad(tFab,vec3(tuv,m.x),tx,ty);float near=1.-smoothstep(.24,.5,px*m.y*4.);vec2 dn=(t.xy*2.-1.)*m.z*L*near;   /* ribs of less than two pixels become an even tone, not a pattern of their own */
 float strip=0.;if(sty==14u){vec2 r1=vec2(dFdx(vS.y),dFdy(vS.y));float fw=fwidth(vS.x)+1e-6,det=dx.x*dy.y-dx.y*dy.x;strip=1.-smoothstep(.0102-fw,.0108+fw,abs(vS.x));   /* an edge bound with a narrow strip of the same knit: its ribs run across the edge */
  if(strip>0.&&abs(det)>1e-14){vec4 t2=textureGrad(tFab,vec3(vec2(vS.y,vS.x)*m.y,m.x),vec2(r1.x,r0.x)*m.y*.72,vec2(r1.y,r0.y)*m.y*.72);vec2 e1=vec2(r1.x*dy.y-r1.y*dx.y,-r1.x*dy.x+r1.y*dx.x)/det,e2=vec2(r0.x*dy.y-r0.y*dx.y,-r0.x*dy.x+r0.y*dx.x)/det,q=(t2.xy*2.-1.)*m.z*L*near;dn=mix(dn,e1/max(length(e1),1.)*q.x+e2/max(length(e2),1.)*q.y,strip);t=mix(t,t2,strip);}}
 float hgt=t.b;
 vec2 fu=vec2(vUV.x,.5-.5*vUV.y),fx=dFdx(fu),fy=dFdy(fu);vec4 f=textureGrad(tFold,uFig>0.?fu:fu+vec2(0,.5),fx,fy);if(uFig>0.&&uFig<1.)f=mix(textureGrad(tFold,fu+vec2(0,.5),fx,fy),f,uFig);vec2 fn=(f.xy*2.-1.)*1.3;
#ifdef KNIT
 /* what a movement does to cloth that lies on the skin: its few resting folds deepen or go, creases come where it is pushed together, and it gets a little darker where it is stretched */
 vec3 Q=vE*L;float hold=smoothstep(.004,.016,abs(vS.x)),furrow=0.,ribs=1.;fn*=clamp(.6-9.*Q.y-3.*max(Q.x,0.),0.,1.7);vec3 cr=creases(uv,dx,dy,Q,.022*exp(-sq((vRest.y*uTall-1.07)/.055)))*hold;fn+=cr.xy*1.05;
 if(uKnit.x>0.&&part==0){float g=fract(uv.x/uKnit.x)-.5,a=abs(g)*2.,w=length(vec2(dx.x,dy.x))/uKnit.x,k=(1.-smoothstep(.24,.55,w))*L*(1.-strip);furrow=sign(g)*uKnit.y*smoothstep(.35,.88,a)*(1.-smoothstep(.93,1.,a))*k;ribs=mix(.92,1.-.40*smoothstep(.5,1.,a),k);}
#endif
 /* seams: distance to the nearest sewing line and position along it */
 float d=abs(vS.x),fd=fwidth(vS.x)+1e-6,groove=0.,thr=0.,tread,sn=0.,puck=0.;vec2 sd=vec2(0);
 if(d<.03){float det=dx.x*dy.y-dx.y*dy.x;if(abs(det)>1e-14)sd=vec2(r0.x*dy.y-r0.y*dx.y,-r0.x*dy.x+r0.y*dx.x)/det;sd/=max(length(sd),1.);float sg=vS.x<0.?-1.:1.;sd*=sg;
  float w=sty==2u?.0007:.00055,wf=sqrt(w*w+fd*fd*.35),e=d/wf;float g=exp(-e*e)*w/wf;if(sty==12u){float q=d/sqrt(1e-6+fd*fd*.35);g=exp(-q*q)*.001/sqrt(1e-6+fd*fd*.35);}if(sty==0u||sty==3u||sty>=6u&&sty<=8u||sty>=13u)g=0.;groove=g;sn+=g*e*1.9*(sty==5u?.6:1.);
  float al=vS.y,fs=fwidth(al),W3=sqrt(1.2e-6+fd*fd*.4);puck=(vnoise(vec3(al*150.,d*60.,part))*.65+vnoise(vec3(al*410.,d*120.,3.))*.35-.5)*exp(-d/.0075)*smoothstep(.0004,.003,d)*(sty==13u?0.:1.);
  if(sty==1u||sty==2u){float a=(d-.0032)/.0022;sn-=.16*a*exp(-a*a);}                                    /* turned allowance under the cloth */
  if(sty==3u){thr=ST(0.,.0165,.00042,.0031)+ST(.0015,.0215,.00042,.0031);float a=(d-.019)/.0045,q=(d-.0165)/W3,e3=(d-.0215)/W3;sn+=.26*a*exp(-a*a);groove=(exp(-q*q)+exp(-e3*e3))*.0006/W3;}   /* twin-needle hem: two rows of stitches pulled into the cloth, a soft welt between them */
  if(sty==4u){thr=ST(0.,.0031,.00066,.0036);float a=(d-.0058)/.0014;sn+=.42*exp(-a*a);}   /* felled jeans seam */
  if(sty==5u){thr=ST(0.,.0055,.0003,.0024);}                                                        /* shirt edge stitch */
  if(sty==6u){thr=ST(0.,.0120,.00062,.0036);float a=(d-.0135)/.0016;sn+=.35*exp(-a*a);}                 /* jeans hem */
   if(sty==7u)thr=ST(0.,0.,.00045,.0032);                                                          /* decorative topstitch */
  if(sty==8u){thr=.35*ST(0.,.0100,.0003,.0026);float a=(d-.0112)/.0012;sn+=.18*exp(-a*a);}          /* narrow turned hem */
  if(sty==12u)thr=ST(0.,0.,.0005,.0046);                                                                 /* stitched groove in the side of a sole */
  if(sty==13u)sn+=.24*exp(-d/.016)*smoothstep(0.,.0009,d)*(1.-smoothstep(.50,.66,al));                                              /* crease pressed into the front and back of a trouser leg */
  if(sty==14u){float a=(d-.0108)/.0010;sn+=.55*exp(-a*a);groove=.55*exp(-pow((d-.0114)/sqrt(3.6e-7+fd*fd*.35),2.));thr=.5*ST(0.,.0090,.0003,.0024);}   /* where the strip ends: a small step and a row of stitches */
  if(sty==9u){float a=(vS.x-.0006)/.0011;sn-=.60*exp(-a*a)*sg;thr=stitch(vS.x,al,.0042,.0003,.0024,fd,fs);}                                            /* free edge of a placket */
  thr*=uThread.w;}
 float sk=mix(.55,1.,L);vec2 pk=sd*(sn*sk)+vec2(-sd.y,sd.x)*puck*.55*sk+sd*puck*.25;
 float relax=1.-.75*exp(-d*d/2.5e-6);dn*=mix(1.,relax,sty==0u||sty==13u?0.:1.);
#ifdef KNIT
 dn.x+=furrow;
#endif
 vec3 n=vec3(fn+pk+dn,1.);n.xy=clamp(n.xy,-3.,3.);vec3 N=normalize(T*n.x+B*n.y+Ng*n.z);
 float vis=dot(N,V);if(vis<.05)N=normalize(N+V*(.05-vis));float NoV=saturate(dot(N,V))+1e-3;
 vec3 Nm=normalize(T*(fn.x+pk.x)+B*(fn.y+pk.y)+Ng);                                                      /* without yarns: for shadows and soft light */
 /* ---- colour: dyed yarn, garment wash, worn seams ---- */
 float cav=mix(1.,mix(1.-.9*saturate(m.z*m.z),1.1,mix(.645,smoothstep(.0,.92,hgt),near)),L);
 float wash=fbm(vRest*34.+float(part))-.47,wash2=vnoise(vRest*11.+7.)-.5;float yarn=(t.a-.5)*2.;
 vec3 base=col.rgb;if(m2.w>0.){float ry=vRest.y*uTall,ty=(ry-.60)/.17,tx_=(abs(vRest.x)-.125)/.055,ts=(ry-.86)/.07,fade=exp(-ty*ty-tx_*tx_)*smoothstep(.01,.085,vRest.z)+.5*exp(-ts*ts)*smoothstep(.06,.13,-vRest.z);base=mix(base,base*1.9+vec3(.05,.06,.072),saturate(fade*(.8+.6*wash2+.6*wash))*saturate(m2.w*1.6));float sf=1.-smoothstep(.35,1.1,slubW),sl=vnoise(vec3(slub,2.))-.5,sw=vnoise(vec3(uv.x*150.,uv.y*3.,9.))-.5;base*=1.+.22*sl*sf+.10*sw;}if(m2.w>0.)base=mix(base,mix(vec3(.62,.63,.62),base,.25),saturate(t.a-.1)*m2.w);else base*=1.+yarn*m2.y;
 float edge=exp(-d/.0016)*(sty==0u?0.:1.),wear=m2.z*(wash*.55+wash2*.35+(f.z-.5)*.35+edge*.55*(.6+puck));base=mix(base*(1.+wear),mix(base,vec3(luma(base))*1.12+.02,.5),saturate(wear*.8));
 base*=1.-.42*groove;
#ifdef KNIT
 base*=(1.-.13*smoothstep(.06,.5,Q.x+Q.y))*(1.-.18*groove);
#endif
tread=0.;
 if(sty==10u||sty==11u){float k=sty==10u?abs(fract(uv.x/.0072)-.5)*2.:abs(fract((uv.y+.0085*abs(fract(uv.x/.024)-.5)*2.)/.0068)-.5)*2.,w=px/.0035;tread=mix(smoothstep(.45-w,.45+w,k),.55,smoothstep(.3,.8,w));base*=1.-.62*tread;}   /* rubber tread: notched edge, zigzag underneath */
base=mix(base,uThread.rgb*(.75+.5*yarn+.25),saturate(thr*1.2));
 vec3 alb=mix(CLAYC*(uLCol[0].w>.5?min(1.,1.45/max(luma(uLCol[0].rgb),.1)):1.),clamp(base,0.,.92),L);float rough=mix(.5,m.w,L),sheen=col.w*L,sa=.42;vec3 sc=mix(vec3(1),sqrt(max(alb,0.)),.55)*sheen;
 /* ---- light ---- */
 float ao=screenAO(gl_FragCoord.xy),deep=saturate(1.25-2.5*f.z)*L,dao=cav*(1.-.45*groove)*(1.-.4*tread)*(1.-.6*deep)/* less light reaches the bottom of a fold */
#ifdef KNIT
 *ribs*(1.-.45*cr.z)
#endif
 ,ap=2.*dao*dao;vec3 mb=aoBounce(ao*mix(1.,dao,.75),alb);
 float ha=mix(.4,1.,hairAmbient(P+Ng*.008,Ng));   /* hair is a thin, loose layer: what lies under it never loses all the light of the room */
 vec3 dif=envDiffuse(normalize(mix(N,Nm,.35)))*mb*ha,spc=vec3(0);float sh[4];for(int i=0;i<4;i++)sh[i]=1.;float a=rough*rough;
 vec3 back=uFlags.x>.5?.30*alb*alb:vec3(0);   /* photo: what stands in the way of the light is mostly the same cloth, and sends some of it on (live: aoBounce) */
 for(int i=0;i<lightCount();i++){vec3 l=uLDir[i].xyz;float gm=dot(Nm,l),nl=dot(N,l);if(gm<-.25){sh[i]=0.;continue;}
  float s=shadow(i,P,Ng,nz,.0011);if(vRest.y>1.05)s*=hairShadow(P,l,nz,.004);sh[i]=s;float wr=.14,w=saturate((nl+wr)/((1.+wr)*(1.+wr)))*smoothstep(-.25,.12,gm);w*=mix(1.,saturate(nl+ap-1.+.35),.5*L);dif+=uLCol[i].rgb*w*mix(back,vec3(1),s)/PI;
  float c=saturate(nl);if(c>0.){vec3 h=normalize(l+V);float nh=saturate(dot(N,h));spc+=sc*uLCol[i].rgb*c*s*D_charlie(nh,sa)/(4.*(c+NoV-c*NoV))*dao;if(uLCol[i].w>.5)spc+=uLCol[i].rgb*c*s*D_GGX(nh,a)*V_Smith(NoV,c,a)*F_Schlick(.04,saturate(dot(l,h)))*dao;}}
 vec3 R=reflect(-V,N);vec2 e=envBRDF(rough,NoV);float so=specOcc(NoV,ao*dao,rough),E=sheenE(NoV,sa);
 vec3 env=envSpecular(R,rough)*(.04*e.x+e.y*.8)*so*specShadow(R,rough,sh);
 if(uFlags.x<.5)env+=sc*E*mix(envDiffuse(Nm),envSpecular(normalize(N+R*.3),1.),.4)*ao*ha;
 o.diffuse=vec3(0);o.sss=0.;o.albedo=alb;o.specular=dif*alb*(1.-.6*E*max(sc.x,max(sc.y,sc.z)))+spc+env;o.N=N;
 o.rough=rough;
}`;

/** draws: () => [{off,size,fold,vao,count,slots}], one entry per worn garment. */
export function createCloth(engine, draws, tiles) {
  const { gl } = engine, look = { vertex: VERT, fragment: FRAG, cull: false, id: 5 }; let crease = null, job = null;
  const mat = new MeshMaterial(engine, {
    ...look, name: 'cloth', draw(e, p, pass) {
      let on = p; for (const g of draws()) {
        const q = g.def.knit && mat.knit && p === mat.prog.SHADE ? mat.knit.prog.SHADE : p; if (q !== on) (on = q).use(e._shared); q.set({ uOff: g.off, uSize: g.size });
        if (pass === 'SHADE') q.set({ uTall: e.human.templateJoints[1] / e.human.joints[1], uFig: g.turn ? Math.min(1, Math.max(0, (g.fig ?? 0) * 1.5 + .5)) : 1, tFab: tiles, tFold: g.fold, uCol: g.uCol, uMat: g.uMat, uMat2: g.uMat2, uThread: g.uThread, ...(g.def.knit && { tCrease: crease, uKnit: g.def.knit }) }); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
      } gl.bindVertexArray(null);
    },
  });
  /** Clothes that lie on the skin (`knit`) have ribs, and creases that come and go: the same shader with more in it, made when the first of them is put on. Resolves when it can be used without waiting, after two seconds at most; without it they are shaded like all others. */
  mat.warm = () => job ||= imageTexture(gl, `${engine.base}tex/cloth_creases.jpg`, { wrap: 'repeat', aniso: 8 }).then(async t => {
    const k = new MeshMaterial(engine, { ...look, name: 'cloth knit', defines: { KNIT: 1 }, passes: ['SHADE'], draw() { } }), X = gl.getExtension('KHR_parallel_shader_compile'), p = k.prog.SHADE; for (let i = 0; X && i < 40 && !gl.getProgramParameter(p.p, X.COMPLETION_STATUS_KHR); i++) await new Promise(r => setTimeout(r, 50)); p.finish(); crease = t; mat.knit = k;
  }).catch(e => { console.warn('ribs and creases: ' + e.message); setTimeout(() => { job = null; }, 6000); });
  return mat;
}

/** Loose fibres standing off the cloth: a few thin shells drawn in the hair pass, visible only where the surface turns away from the camera. */
export function createFuzz(engine, draws, tiles) {
  const gl = engine.gl, vs = `${VERTEX}
layout(location=0) in uint aGeo;layout(location=1) in vec2 aUV;layout(location=5) in uvec2 aInfo;uniform uint uOff;uniform float uSize,uH;uniform vec4 uCol[${SLOTS}];
out vec3 vP,vN;out vec2 vUV;out vec4 vA,vB;flat out vec4 vCol;
void main(){uint g=aGeo+uOff;vec3 N=geoNrm(g),P=geoPos(g)+N*uH;vP=P;vN=N;vUV=aUV*uSize;vCol=uCol[aInfo.x];vA=uVPnj*vec4(P,1.);vB=uPrevVP*vec4(geoPrev(g)+N*uH,1.);gl_Position=uVP*vec4(P,1.);}`;
  const fs = `in vec3 vP,vN;in vec2 vUV;in vec4 vA,vB;flat in vec4 vCol;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;uniform highp sampler2DArray tFab;uniform float uK,uFade;
void main(){vec3 N=normalize(vN),V=normalize(uCam.xyz-vP);float nv=dot(N,V);float px=max(length(dFdx(vUV)),length(dFdy(vUV)))*max(nv,.12),t=texture(tFab,vec3(vUV*(70.+20.*uK),3.)).b;if(nv>.42||nv<-.15)discard; /* derivatives come first: undefined after a discard */
 float w=mix(.10,.35,saturate(px/.0012));
 float a=smoothstep(.42+.38*uK-w,.42+.38*uK+w,t)*(1.-smoothstep(.12,.42,nv))*(1.-.45*uK)*.8*uFade;if(a<.02)discard;
 vec3 al=mix(vec3(.42)*(uLCol[0].w>.5?min(1.,1.45/max(luma(uLCol[0].rgb),.1)):1.),vCol.rgb,layer(uLayA.w,vP)),c=envDiffuse(normalize(N+V*.3))*screenAO(gl_FragCoord.xy);for(int i=0;i<lightCount();i++){vec3 l=uLDir[i].xyz;vec3 q=shadowUV(i,vP+N*.004+l*.004);float s=uLInfo[i].w<.5?1.:step(q.z-.0012,textureLod(tShadow,vec3(q.xy,float(i)),0.).r);float nl=dot(N,l);c+=uLCol[i].rgb*s*(saturate((nl+.4)/1.96)+.25*pow(saturate(dot(-V,l)),6.))/PI;}
 o0=vec4(al*c*1.1,a);o1=vec4((vA.xy/vA.w-vB.xy/vB.w)*.5,-(uView*vec4(vP,1.)).z,1.);}`;
  const near = e => { const t = Math.min(1, Math.max(0, (e.pxPerM / Math.max(.2, e.camera.dist) - 1700) / 2000)); return t * t * (3 - 2 * t); };   // only where a fibre covers at least a pixel or so
  const prog = new Program(gl, 'fuzz', engine.prefix + vs, engine.prefix + fs);
  return { name: 'fuzz', kind: 'hair', visible: e => draws().length > 0 && near(e) > .02, drawHair(e, sh) {
    prog.use(sh); prog.set({ tFab: tiles, uFade: near(e) }); gl.disable(gl.CULL_FACE);
    for (const g of draws()) { prog.set({ uOff: g.off, uSize: g.size, uCol: g.uCol }); gl.bindVertexArray(g.vao); for (let k = 0; k < 2; k++) { prog.set({ uH: g.def.fuzz * (k + 1) / 2, uK: k }); gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0); } } gl.bindVertexArray(null);
  } };
}
