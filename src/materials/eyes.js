// Eyes: one analytic surface per eye (eyeball sphere blended into a corneal sphere) that refracts the view ray onto a parallax iris,
// plus a small mesh rebuilt from the lid vertices: the tear line along both lids and the pink inner corner. Also creates the mouth material.
// All lengths inside the shader are millimetres for an eyeball of 14.5 mm; other sizes are scaled to that. Textures come from tools/bake_eyes.py.
import { MeshMaterial } from '../core/renderer.js';
import { imageTexture, download } from '../core/gl.js';
import { hexLinear } from '../core/math.js';
import { CLAY } from './clay.js';
import { createMouth } from './mouth.js';
const RS = 14.6, RC = 7.95, ZC = 8.27;            // same numbers as in tools/bake_eyes.py
const NS = 16;                                     // lid curve segments
/** Daylight or lamp light of each place in lux; pupils follow it. */
const LUX = { office: 260, softbox: 420, loft: 330, manor: 150, lodge: 110, neon: 170, harbor: 700, plain: 5000, forest: 1800, city: 16 };
/** Iris colours: outer tone, inner tone (around the pupil), bright strands. sRGB. */
export const IRIS = {
  darkbrown: { label: 'Dark brown', c: ['#2c1b12', '#372217', '#5a3d29'] }, brown: { label: 'Brown', c: ['#40291c', '#4c301d', '#775235'] }, amber: { label: 'Amber', c: ['#7a5a34', '#80592c', '#b08f5a'] },
  hazel: { label: 'Hazel', c: ['#5f5c40', '#77562f', '#a39466'] }, green: { label: 'Green', c: ['#5f6b61', '#80714c', '#9ca69a'] }, blue: { label: 'Blue', c: ['#5a6d7d', '#767b77', '#a4b3bd'] },
  greyblue: { label: 'Gray blue', c: ['#5c6f7c', '#757873', '#abb9c1'] }, grey: { label: 'Gray', c: ['#707474', '#7a766c', '#b8bab8'] },
};
export const hexLin = h => hexLinear(String(h).replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3').slice(0, 6));
/** Turns a preset name, a hex colour or a linear [r,g,b] into the three iris tones (linear). */
export function irisTones(c) {
  if (typeof c === 'string' && IRIS[c]) return IRIS[c].c.map(hexLin); const a = Array.isArray(c) ? c.slice(0, 3) : hexLin(c || '#6a4326'), l = .2126 * a[0] + .7152 * a[1] + .0722 * a[2];
  return [a, [.6 * a[0] + .4 * l * 1.5, .6 * a[1] + .4 * l * .95, .6 * a[2] + .4 * l * .5], a.map(x => Math.min(1, x * 1.9 + .12 * l + .015))];
}
// ------------------------------------------------------------------ shaders
const VS = `layout(location=0) in vec3 aP;layout(location=1) in vec3 aNrm;layout(location=2) in vec2 aK;uniform int uPart;uniform mat4 uPrevEye;uniform vec4 uCen;/* rest centre, radius */out vec2 vK;
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){vK=aK;uv=vec2(0);
 if(aK.x<.5){mat4 M=uPart==0?uEyeRotL:uEyeRotR;vec4 p=vec4(uCen.xyz+aP*uCen.w/14.5,1.);P=(M*p).xyz;Q=(uPrevEye*p).xyz;N=mat3(M)*aNrm;}
 else{vec4 p=vec4(uCen.xyz+aP*uCen.w/14.5,1.);P=(uHeadM*p).xyz;Q=(uPrevHeadM*p).xyz;N=mat3(uHeadM)*aNrm;}}`;
/** Opening of the lids: used for shadows, ambient light and reflections. */
const LIDS = `
uniform vec4 uLid[${NS + 1}];/* y of the upper and lower lid edge, z of both, evenly spaced in x */ uniform vec4 uLidX;/* x range, lid thickness, lash strength */ uniform vec4 uHor[8];/* 32 azimuths: cosine from straight ahead where brow, nose and cheek begin */
vec2 lidGap(vec3 q){float t=saturate((q.x-uLidX.x)/(uLidX.y-uLidX.x))*${NS}.;int i=min(int(t),${NS - 1});vec2 a=mix(uLid[i].xy,uLid[i+1].xy,t-float(i));return vec2(a.x-q.y,q.y-a.y)-.7*max(max(uLidX.x-q.x,q.x-uLidX.y),0.);}
/* how much of a cone of light (half width tan w) toward d gets out between the lids; p, d in head space */
float lidVis(vec3 p,vec3 d,float w,float lash,float slack){float r=length(p)+uLidX.z*(1.-.45*slack),b=dot(p,d),t=-b+sqrt(max(b*b-dot(p,p)+r*r,0.));vec2 g=lidGap(p+t*d)+.7*slack;float s=w*t+.18;float v=smoothstep(-s,s,g.x)*smoothstep(-s,s,g.y);
 if(lash>0.){r+=4.5;t=-b+sqrt(max(b*b-dot(p,p)+r*r,0.));vec3 q=p+t*d;float u=-lidGap(q).x,c=.6*sin(q.x*3.1+2.*sin(q.x*1.13+uWet.z)+u*.4)+.4*sin(q.x*7.3+uWet.z*5.-u*.5);/* single lashes show in the mirror of the cornea */v*=1.-lash*uLidX.w*smoothstep(-1.5,1.,u)*(1.-.6*smoothstep(4.,9.,u))*(1.+.7*c*smoothstep(.12,.03,w)*step(.7,lash));}return v;}
float faceVis(vec3 d,float w){float a=(atan(d.y,d.x)/(2.*PI)+1.)*32.;int i=int(a);float h=mix(uHor[(i>>2)&7][i&3],uHor[((i+1)>>2)&7][(i+1)&3],fract(a));return smoothstep(h-w,h+w,d.z);}
float lidAO(vec3 p){vec2 g=max(lidGap(p),0.);return saturate(.5*g.x/sqrt(g.x*g.x+11.)+.5*g.y/sqrt(g.y*g.y+1.8))*mix(.62,1.,smoothstep(-.2,2.4,g.x));}
`;
const FS = `in vec2 vK;uniform int uPart;uniform sampler2D tIris,tSclera,tLight;
uniform vec4 uToneA,uToneB,uToneC;/* iris tones; w: pupil radius mm, ring, redness */ uniform vec4 uWet;/* wetness, iris radius mm, iris turn, light gain */ uniform vec4 uCan;/* inner corner in head space, mm */ uniform vec4 uLamp[2];/* user lamps: direction, radius */ uniform float uBox;/* 1: the place has lamps of its own to mirror */uniform vec4 uSoft;uniform vec3 uSoftC;/* a soft light in front of the person that only shows in the cornea: position, half its size; radiance */ uniform vec3 uFlesh,uSkinTone;
${CLAY}${LIDS}
const float RS=${RS},RC=${RC},ZC=${ZC},ZI=12.95;
float zIris(float r){return ZI+.32*(1.-r/uWet.y);}
/* light on the iris after refraction: baked table, light angle by position */
float irisLight(vec2 p,vec3 L){float a=acos(clamp(L.z,-1.,1.))*(180./PI)/100.*31.;if(a>=31.)return 0.;float l=length(L.xy);vec2 x=l>1e-4?L.xy/l:vec2(1,0),r=vec2(dot(p,x),x.x*p.y-x.y*p.x)/(uWet.y*1.08);
 vec2 t=clamp(r*.5+.5,.5/64.,1.-.5/64.);float s=floor(a);vec2 c0=vec2(mod(s,8.),floor(s/8.)),c1=vec2(mod(s+1.,8.),floor((s+1.)/8.));float v0=textureLod(tLight,(c0+t)/vec2(8,4),0.).r,v1=textureLod(tLight,(c1+t)/vec2(8,4),0.).r;return 6.*mix(v0*v0,v1*v1,a-s);}
/* the eye before its layer arrives: mesh lines on the mesh; then the iris and pupil cut into the clay as sculptors do, so that grey eyes do not stare */
const float RING[12]=float[](6.,11.5,15.5,19.5,22.5,25.5,32.,41.5,51.5,62.5,75.5,89.);
void bare(inout Out o,vec3 N,mat3 Re,vec3 q,float kind,float pxm){float rel=layer(uLayA.x,vP),wire=uLayB.x*(1.-rel),rho=length(q.xy),b=mix(.42,.26,layer(uLayA.y,vP));vec2 d=q.xy/max(rho,1e-3);
 if(kind<.5&&q.z>0.&&rel>0.){float g=(rho-uWet.y+.1)/.42,e=exp(-g*g),rp=min(uToneA.w,2.1),p=1.-smoothstep(rp-.35,rp+.35,rho),c=exp(-sq((rho-rp)/.45));N=normalize(N+Re*vec3(d*(g*e*.55+c*.5)*rel,0.));b*=1.-rel*(.22*e+.62*p+.10*(1.-smoothstep(uWet.y-.3,uWet.y,rho)));}
 clay(o,N,vP,vec3(b));
 if(wire>0.&&kind<.5){float w=clamp(1.05*uRes.y/900.,.9,2.4)*.5+.5,nv=max(dot(N,normalize(uCam.xyz-vP)),.2),th=atan(rho,q.z)*57.2958,t=pxm*3.95/nv,l=0.,a=atan(q.y,q.x)*3.8197;for(int i=0;i<12;i++)l=max(l,w-abs(th-RING[i])/t);a=abs(fract(a)-.5);l=max(l,w-(.5-a)*rho/(3.8197*pxm));o.specular*=1.-saturate(l)*wire*.8;}}
void surface(inout Out o){
 vec4 C=uPart==0?uEyeL:uEyeR;mat3 Re=mat3(uPart==0?uEyeRotL:uEyeRotR),Rh=mat3(uHeadM);float sc=14.5/C.w,kind=vK.x,vv=vK.y;vec3 w=(vP-C.xyz)*sc,q=w*Re,h=w*Rh;
 vec3 V=normalize(uCam.xyz-vP);float pxm=length(uCam.xyz-vP)/uCam.w*sc;/* mm per pixel */
 // analytic normal of the blended surface
 vec3 cq=q-vec3(0,0,ZC);float lq=length(q),lc=length(cq),cor=q.z>0.?smoothstep(-.28,.28,lq-RS-lc+RC):0.;vec3 nq=normalize(mix(q/lq,cq/lc,cor)),Ne=Re*nq,N=kind>.5?normalize(vN):Ne;
 float eyeOn=layer(uLayA.z,vP);if(eyeOn<.004){bare(o,N,Re,q,kind,pxm);return;}
 float rho=length(q.xy),nz=ign(gl_FragCoord.xy,uTime.z),NoV=saturate(dot(N,V))+1e-3,front=step(0.,q.z);vec2 dir=q.xy/max(rho,1e-3);float flip=uPart==0?1.:-1.;
 float wob=.10*sin(dir.x*5.+dir.y*3.+uWet.z)+.07*sin(dir.y*9.-dir.x*4.),RL=uWet.y-.12+wob,lim=mix(1.,smoothstep(RL-.38-pxm*.6,RL+.42+pxm*.6,rho),front);
 // ---- lighting shared by all parts
 float gapAO=lidAO(h),sao=screenAO(gl_FragCoord.xy),ao=mix(gapAO,sqrt(gapAO),uWet.w>2.5?1.:.8)*mix(1.,sao,uWet.w>2.5?.2:.45);vec2 gp=lidGap(h);
#ifdef PICTURE
 if(kind<.5){gp=max(gp,vec2(2.2,1.5));ao=max(ao,.6);} /* for a 3D file the eyeball is painted once and then turns: what the lids shade now must not come along as a dark stain */
#endif
 vec3 up=Rh*vec3(0,1,0),Na=normalize(N-up*.65*(1.-smoothstep(0.,6.,gp.x))+up*.25*(1.-smoothstep(0.,3.,gp.y)));
 float hA=hairAmbient(vP,N);vec3 D=envDiffuse(Na)*ao*hA,D0=envDiffuse(N);float sh[4],sv[4];for(int i=0;i<4;i++){sh[i]=1.;sv[i]=0.;}
 vec3 Ld[4],Lhd[4];
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz,Lh=L*Rh;Ld[i]=L*Re;Lhd[i]=Lh;float nl=dot(N,L);float s=nl>-.3?shadow(i,vP,Ne,nz,.0006)*hairShadow(vP,L,nz,.012):0.;sh[i]=s;
  float lv=lidVis(h,Lh,uLDir[i].w,.6,0.);sv[i]=s*lv;float wr=saturate((nl+.22)/1.22);D+=uLCol[i].rgb*(wr*wr*s*lv/PI);D0+=uLCol[i].rgb*saturate(nl)/PI;}
 D+=D0*mix(uSkinTone,vec3(luma(uSkinTone)),.65)*(1.-ao)*.5;
 // ---- sclera
 float th=atan(rho,q.z);vec2 su=.5+.5*vec2(dir.x*flip,dir.y)*th/1.7453293;float ls=log2(max(pxm*40.2/max(NoV,.25),1e-3));vec3 S=textureLod(tSclera,su,ls).rgb;float red=uToneC.w;
 float corner=smoothstep(.56,1.2,th+.10*(S.g-.3)),can=length(h-uCan.xyz),plica=1.-smoothstep(2.6,6.2,can+1.2*(S.g-.4));
 float dk=saturate((.30-luma(uSkinTone))/.24);/* darker people have a warmer, less white sclera */vec3 sa=mix(mix(vec3(.640,.560,.515),vec3(.430,.340,.265),dk),vec3(.60,.475,.41)*(1.-.30*dk),corner*(.38+.55*red));sa*=exp(-S.r*vec3(.18,1.05,.95)*(.62+1.6*red+1.6*red*red)*mix(.75,1.25,corner));sa*=exp(-(S.g*(.45+1.5*red)+.5*max(red-.22,0.)*(.5+corner))*vec3(.10,.44,.40));
 sa*=mix(vec3(.50,.52,.55),vec3(1),smoothstep(RL-.1,RL+1.9,rho));sa=mix(sa,uFlesh*vec3(1.05,1.1,1.1),plica*.85);
 sa*=mix(h.x*flip>0.?.88:.95,1.,smoothstep(.48,.94,h.z/length(h)));/* a ball: it turns away towards the corners, more so at the temple */
 o.albedo=sa;o.diffuse=D*lim;o.sss=lim>.01?.38*lim:0.;
 // ---- iris seen through the cornea
 vec3 iris=vec3(0);
 if(lim<.995&&kind<1.5){
  vec3 Vq=V*Re,T=refract(-Vq,nq,1./1.336);T.z=min(T.z,-.08);float rp=uToneA.w,R=uWet.y;vec2 ip=(q+T*((q.z-ZI-.1)/-T.z)).xy;float r=length(ip);
  float ca=cos(uWet.z),sa_=sin(uWet.z);vec2 uv;vec3 m;float ppm=384./(R-rp),lod=log2(max(pxm*ppm/max(NoV,.3),1e-3))-.35;
  for(int k=0;k<2;k++){r=max(length(ip),1e-3);float rt=r<rp?.25*r/rp:.25+.75*min((r-rp)/(R-rp),1.);vec2 a=ip/r;a.x*=flip;uv=.5+.4975*mat2(ca,sa_,-sa_,ca)*a*rt;m=textureLod(tIris,uv,lod).rgb;float z=zIris(r)+.30*(m.g-.6)*step(rp,r);if(k==0)ip=(q+T*((q.z-z)/-T.z)).xy;}
  float e=max(1.,exp2(lod))/1024.;vec2 g=vec2(textureLod(tIris,uv+vec2(e,0),lod).g,textureLod(tIris,uv+vec2(0,e),lod).g)-m.g;g=mat2(ca,-sa_,sa_,ca)*g;g.x*=flip;vec3 ni=normalize(vec3(-g*min(5.5,.030/e),1.));
  float pg=saturate((luma(uToneA.rgb)-.02)/.16);/* 0 = heavily pigmented */ float s=m.r;
  vec3 col=mix(uToneB.rgb,uToneA.rgb,smoothstep(.1,.75,m.b));col*=pow(s/.40+.03,mix(1.25,1.05,pg));col+=uToneC.rgb*(mix(.9,.55,pg)*s*s*s*(.6+.8*m.b));col=mix(col,uToneB.rgb*.10,(1.-smoothstep(.08,.24,s))*.42);col=mix(vec3(luma(col)),col,mix(1.,.86,pg));/* pale eyes are grayer than one thinks */
  float rr=r/R;col*=1.-uToneB.w*.88*smoothstep(.76,1.0,rr+.05*(m.b-.5));col*=1.-.92*smoothstep(.99,1.12,rr);
  float ped=.05+pxm*.6,pup=smoothstep(rp-ped,rp+ped,r);col*=pup*mix(.45,1.,smoothstep(0.,.35,r-rp));
  // ambient light also gathers on the far side of the iris
  mat3 He=transpose(Rh)*Re;float under=lidGap(He*vec3(ip,ZI)).x;/* what comes in under the upper lid falls on the lower half */
  vec3 E=envDiffuse(Re*normalize(vec3(-ip/R*1.1,1.)))*mix(.42,1.28,smoothstep(.5,8.5,under))*mix(1.,sao,.45)*hA*.92,K=vec3(0);
  for(int i=0;i<lightCount();i++){vec3 L=Ld[i];if(sh[i]<=0.)continue;vec3 l=vec3(L.xy*.749,0);l.z=sqrt(max(1.-dot(l,l),.05));vec3 ep=vec3(ip+l.xy/l.z*2.3,0);ep.z=ZC+sqrt(max(RC*RC-dot(ep.xy,ep.xy),9.));
   float v=irisLight(ip,L)*sh[i]*lidVis(He*ep,Lhd[i],uLDir[i].w,.6,.3);if(v<=0.)continue;float dn=saturate(dot(ni,l))/max(l.z,.35);vec3 c=uLCol[i].rgb*(v/PI);E+=c*mix(1.,dn,.85);vec3 H=normalize(l-T);K+=c*pow(saturate(dot(ni,H)),28.)*.10*s*pup;}
  iris=(col*E+K*(uToneC.rgb+.05))*uWet.w*mix(.96,.66,pg);iris+=vec3(.0040,.0030,.0028)*(1.-pup)*D0;
  iris=mix(iris,D*vec3(.26,.27,.29),.10*smoothstep(R*.72,R,rho));/* cloudy edge of the cornea */
 }
 // ---- wet surface
 float eyeW=smoothstep(5.9,7.4,rho);eyeW=mix(1.,eyeW,front);float wet=uWet.x,rough=mix(.03,mix(.30,.11,wet),eyeW);vec3 Ns=N;
 {float e=1.5/2048.*max(1.,exp2(ls));vec2 b=vec2(textureLod(tSclera,su+vec2(e,0),ls).b,textureLod(tSclera,su+vec2(0,e),ls).b)-S.b;b.x*=flip;float k=eyeW*(kind>.5?.4:.9)*min(1.,.0012/e);Ns=normalize(N+Re*vec3(-b*k*6.,0.));}
 float occA=1.;float sheen=1.;
 if(kind>1.5){vec3 p=h*vec3(1.5,1.5,1.5);float n0=vnoise(p*2.2),n1=vnoise(p*2.2+vec3(.35,0,0)),n2=vnoise(p*2.2+vec3(0,.35,0));Ns=normalize(N+Rh*vec3(n0-n1,n0-n2,0.)*.55);rough=mix(.24,.12,wet);sheen=1.+.7*wet;
  float f=smoothstep(.0,.75,vv);o.albedo=mix(sa,uFlesh*(.82+.36*n0)*vec3(1.02,1.12,1.16),f);o.diffuse=D*mix(1.,.9,f);o.sss=mix(.4,.6,f);lim=1.;iris=vec3(0);}
 else if(kind>.5){float f=smoothstep(.25,.75,vv);o.albedo=mix(sa,uFlesh,f);o.diffuse=mix(D*lim,D*mix(1.,.62,f),max(f,lim));o.sss=max(o.sss,.7*f);iris*=1.-f;lim=max(lim,f);rough=mix(rough,.07+.08*vv,smoothstep(0.,.3,vv));rough=mix(.35,rough,wet*.5+.5);sheen=mix(1.,gp.y<gp.x?1.35:1.1,wet);}
 NoV=saturate(dot(Ns,V))+1e-3;vec3 Rf=reflect(-V,Ns);float crv=2.*pxm/(mix(RC,RS,eyeW)*max(NoV,.2))*(uFlags.x>.5?.45:.8),rq=max(rough,sqrt(crv*.45));/* pixel footprint on the curved mirror as roughness */vec3 Rl=Rf*Rh;
 float vis=lidVis(h,Rl,.012+rough*.6+crv*.5,.8,1.)*mix(.12,1.,faceVis(Rl,.10+rough*.5));if(kind>.5)vis=max(vis,.35*(1.-smoothstep(-.2,1.,-Rl.y)));vis*=mix(1.,sao,.3);
 vec2 eb=envBRDF(rq,NoV);float F=(.0265*eb.x+eb.y*.9)*sheen*1.3;vec3 sp=envSpecular(Rf,rq)*vis*specShadow(Rf,rq,sh);sp+=D0*uSkinTone*(1.-vis)*.8;if(kind<.5)sp*=mix(1.,uBox>.5?.75:.22,smoothstep(6.6,5.,rho)*front);/* whoever looks into an eye stands before it and darkens the room in its mirror: pupils are black in photos */
 float spot=kind<.5?mix(vis,smoothstep(-.1,.9,gp.x),.6*smoothstep(.04,.14,crv)):vis;/* from afar lashes are thinner than a pixel and would only dim a lamp */
 for(int i=0;i<min(lightCount(),2);i++)if(uLCol[i].w>.5){vec3 l=uLamp[i].xyz;float rad=uLamp[i].w,ed=max(rough*rough*2.2,crv*.7)+.006;vec3 t=normalize(cross(vec3(0,1,.001),l)),b=cross(l,t);vec2 a=abs(vec2(dot(Rf,t),dot(Rf,b)));float z=dot(Rf,l);
   float m=z>0.?1.-smoothstep(max(rad-ed,0.),rad+ed,max(a.x,a.y)+.12*min(a.x,a.y)):0.;sp+=uLCol[i].rgb*(m*spot*sh[i]/(4.*sq(rad+ed*.6)));}
 if(kind<.5&&uSoftC.g>0.){vec3 d=uSoft.xyz-vP;float l=length(d);d/=l;float z=dot(Rf,d);if(z>.2){vec3 t=normalize(cross(vec3(0,1,0),d)),b=cross(d,t);float k=l/uSoft.w,e=(.02+crv*.35)*k;vec2 a=vec2(dot(Rf,t)*1.12,dot(Rf,b))*k/z,p=a*a;sp+=uSoftC*uEnvRot.z*(smoothstep(1.+e,1.-e,mix(length(a),sqrt(sqrt(dot(p,p))),.1))*(.86+.22*a.y)*spot*(1.-eyeW));}}
 /* the lit chest, table or wall below the camera mirrors dimly in the lower half of the cornea: without it an eye looks dry */
 if(kind<.5){vec3 d=normalize(vec3(.04,-.40,1.));float z=dot(Rl,d);if(z>.2){vec2 a=vec2(Rl.x-d.x*z,(Rl.y-d.y*z)*1.5)/z;float k=smoothstep(.30,.20,length(a));sp+=luma(D0)*vec3(.92,.97,1.)*k*1.5*vis*(1.-eyeW);}}
 /* contact shade right under the upper lid and its lashes: put on after scattering, which would blur it away */
 float und=kind>1.5?1.:mix(1.,smoothstep(-.4,min(3.6,.4+.36*(gp.x+gp.y)),gp.x),kind>.5?smoothstep(0.,1.,gp.y):1.),crn=smoothstep(-1.,5.,gp.x+gp.y) /* lids half closed do not put the whole eye in the dark */;o.albedo*=mix(vec3(.46,.38,.36),vec3(1),und)*mix(vec3(.76,.68,.65),vec3(1),kind>1.5?.6+.4*crn:crn);iris*=mix(.5,1.,und);sp*=mix(1.,mix(.30,1.,smoothstep(.0,1.6,gp.x)),kind<.5?eyeW:0.);
 o.specular=iris*(1.-lim)+sp*F;o.N=N;
 o.rough=rough;
 if(eyeOn<1.){Out c=o;bare(c,Ne,Re,q,kind,pxm);o.specular=mix(c.specular,o.specular,eyeOn);o.diffuse*=eyeOn;}
}`;
// ------------------------------------------------------------------ geometry
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], vlen = a => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]), vnorm = a => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, vmix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], vadd = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
/** Distance from the eye centre to the surface (mm) at an angle with cosine c from the gaze axis; smooth where the cornea starts. */
export function eyeRadius(c) { const s2 = 1 - c * c, d = RC * RC - ZC * ZC * s2; if (c <= 0 || d <= 0) return RS; const k = ZC * c + Math.sqrt(d), h = Math.max(0, .5 - Math.abs(k - RS)) / .5; return Math.max(k, RS) + h * h * .5 * .25; }
function eyeballMesh(seg = 72) {
  const th = [0]; for (let i = 1; i <= 24; i++) th.push(i * 1.25); for (let t = 33; t <= 118; t += 5) th.push(t); const v = [], x = [];
  for (const t of th) for (let k = 0; k <= seg; k++) { const a = k / seg * 2 * Math.PI, s = Math.sin(t * Math.PI / 180), c = Math.cos(t * Math.PI / 180), d = [s * Math.cos(a), s * Math.sin(a), c], r = eyeRadius(c); v.push(d[0] * r, d[1] * r, d[2] * r, ...d, 0, 0); }
  // true normals from the profile, for the prepass and ambient occlusion
  const W = seg + 1; for (let i = 0; i < th.length; i++) for (let k = 0; k <= seg; k++) { const o = (i * W + k) * 8, p = v.slice(o, o + 3), l = vlen(p), q = [p[0], p[1], p[2] - ZC], lc = vlen(q), m = p[2] > 0 ? Math.min(1, Math.max(0, (l - RS - lc + RC + .28) / .56)) : 0, n = vnorm(vmix(vnorm(p), vnorm(q), m * m * (3 - 2 * m))); v[o + 3] = n[0]; v[o + 4] = n[1]; v[o + 5] = n[2]; }
  for (let i = 0; i + 1 < th.length; i++) for (let k = 0; k < seg; k++) { const a = i * W + k, b = a + W; x.push(a, b, b + 1, a, b + 1, a + 1); }
  return { v: new Float32Array(v), x: new Uint16Array(x) };
}
const SUB = 2, CROSS = 6, CG = [9, 9];             // loop subdivision, points across the tear line, grid of the inner corner
function rimIndices(n) {
  const x = [], N = n * SUB; for (let i = 0; i < N; i++) for (let k = 0; k + 1 < CROSS; k++) { const a = i * CROSS + k, b = ((i + 1) % N) * CROSS + k; x.push(a, b, b + 1, a, b + 1, a + 1); }
  const o = N * CROSS; for (let i = 0; i + 1 < CG[0]; i++) for (let k = 0; k + 1 < CG[1]; k++) { const a = o + i * CG[1] + k, b = a + CG[1]; x.push(a, b, b + 1, a, b + 1, a + 1); } return new Uint16Array(x);
}
/** Everything that follows from the current lid vertices of eye e: lid curves for the shader and the tear-line mesh. */
function lidState(H, e, data, out, V) {
  const c = H.eyes[e], s = 14.5 / c[3], cur = H.cur, get = v => [(cur[v * 4] - c[0]) * s, (cur[v * 4 + 1] - c[1]) * s, (cur[v * 4 + 2] - c[2]) * s];
  const R = data.loop.map(r => r.map(get)), n = R[0].length, io = data.outer, L = R[0], O = R[1];
  // lid edge heights
  let x0 = 1e9, x1 = -1e9; for (const p of L) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); } out.x = [x0, x1];
  for (let i = 0; i <= NS; i++) {
    const x = x0 + (x1 - x0) * i / NS; let u = 1e9, l = -1e9, zu = 0, zl = 0;
    for (let r = 0; r < 3; r++) for (let k = 0; k < n; k++) { const a = R[r][k], b = R[r][(k + 1) % n]; if ((a[0] - x) * (b[0] - x) > 0 || a[0] === b[0]) continue; const t = (x - a[0]) / (b[0] - a[0]), y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t; if (k < io) { if (y < u) { u = y; zu = z; } } else if (y > l) { l = y; zl = z; } }
    if (u > 1e8) u = L[i < NS / 2 ? 0 : io][1]; if (l < -1e8) l = L[i < NS / 2 ? 0 : io][1]; out.lid.set([u, l, zu, zl], i * 4);
  }
  // rotation of this eyeball relative to the head
  const A = H.J[5], B = H.J[6 + e], M = []; for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) M[i * 3 + k] = A[i * 4] * B[k * 4] + A[i * 4 + 1] * B[k * 4 + 1] + A[i * 4 + 2] * B[k * 4 + 2];
  const gaze = [M[2], M[5], M[8]], gx = gaze[0], gy = gaze[1], gz = gaze[2], onEye = (p, lift) => { const l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]), r = (eyeRadius((p[0] * gx + p[1] * gy + p[2] * gz) / l) + lift) / l; return [p[0] * r, p[1] * r, p[2] * r]; };
  const nEye = p => { const x = p[0] - gx * ZC, y = p[1] - gy * ZC, z = p[2] - gz * ZC, l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]), lc = Math.sqrt(x * x + y * y + z * z); let m = Math.min(1, Math.max(0, (l - RS - lc + RC + .28) / .56)); m = m * m * (3 - 2 * m); const a = (1 - m) / l, b = m / lc; return vnorm([p[0] * a + x * b, p[1] * a + y * b, p[2] * a + z * b]); };
  const cr = (a, b, c_, d, t) => { const w0 = t * (-.5 + t * (1 - .5 * t)), w1 = 1 + t * t * (-2.5 + 1.5 * t), w2 = t * (.5 + t * (2 - 1.5 * t)), w3 = t * t * (-.5 + .5 * t); return [a[0] * w0 + b[0] * w1 + c_[0] * w2 + d[0] * w3, a[1] * w0 + b[1] * w1 + c_[1] * w2 + d[1] * w3, a[2] * w0 + b[2] * w1 + c_[2] * w2 + d[2] * w3]; }, at = (q, i, t) => t === 0 ? q[i] : cr(q[(i + n - 1) % n], q[i], q[(i + 1) % n], q[(i + 2) % n], t);
  const mid = vmix(L[0], L[io], .5); let o = 0; const put = (p, a, k, v) => { V[o] = p[0]; V[o + 1] = p[1]; V[o + 2] = p[2]; V[o + 3] = a[0]; V[o + 4] = a[1]; V[o + 5] = a[2]; V[o + 6] = k; V[o + 7] = v; o += 8; }; const N = n * SUB, PL = [], PO = []; for (let i = 0; i < n; i++) for (let j = 0; j < SUB; j++) { PL.push(at(L, i, j / SUB)); PO.push(at(O, i, j / SUB)); }
  for (let i = 0; i < N; i++) {
    const p = PL[i], q = PO[i], u = vnorm(p), t = vsub(PL[(i + 1) % N], PL[(i + N - 1) % N]); let w = vnorm(vcross(u, t)); if (vdot(w, vsub(mid, p)) < 0) w = [-w[0], -w[1], -w[2]]; const low = i > io * SUB, cn = Math.min(1, Math.min(vlen(vsub(p, L[0])), vlen(vsub(p, L[io]))) / 3), wd = (low ? .34 : .26) * (.35 + .65 * cn);
    const nl = vnorm(vadd(vadd([0, 0, 0], w, .85), u, .45)), row = [[onEye(vadd(p, w, wd), .012), 0], [onEye(vadd(p, w, wd * .62), .035), .2], [onEye(vadd(p, w, wd * .3), .10), .42], [vadd(onEye(p, .22), w, .06), .62], [vadd(vmix(p, q, .30), w, .05), .82], [vadd(vmix(p, q, .75), w, .015), 1]];
    for (const [pt, v] of row) { const ne = nEye(pt), k = v * v * (3 - 2 * v); put(pt, vnorm(vmix(ne, nl, k)), 1, v); }
  }
  // pink inner corner: a small dome over the end of the opening
  const k0 = L[0], ax = vnorm(vsub(vmix(L[4], L[n - 4], .5), k0)), un = vnorm(k0), bx = vnorm(vcross(un, ax)); out.can = [...vadd(k0, ax, .4), 0];
  const G = []; for (let i = 0; i < CG[0]; i++) for (let k = 0; k < CG[1]; k++) { const a = -.35 + 1.45 * i / (CG[0] - 1), b = -1.25 + 2.5 * k / (CG[1] - 1), r2 = Math.min(1.3, ((a - .3) / .85) ** 2 + (b / 1.15) ** 2), hgt = .72 * Math.pow(Math.max(0, 1 - Math.min(1, r2)), .7) - .12; const g = onEye(vadd(vadd(k0, ax, a * 2.3), bx, b * 1.5), hgt); g.v = Math.min(1, Math.max(0, (hgt + .12) * 1.7)); G.push(g); }
  for (let i = 0; i < CG[0]; i++) for (let k = 0; k < CG[1]; k++) { const g = (a, b) => G[Math.min(CG[0] - 1, Math.max(0, a)) * CG[1] + Math.min(CG[1] - 1, Math.max(0, b))]; let nn = vnorm(vcross(vsub(g(i + 1, k), g(i - 1, k)), vsub(g(i, k + 1), g(i, k - 1)))); if (vdot(nn, un) < 0) nn = nn.map(x => -x); put(g(i, k), nn, 2, g(i, k).v); }
}
/** Face sliders reshape the lids but leave the eyeball as it is. This moves and scales it (least squares, held back a little) so that the lid edges lie as close to it as they do on the person without sliders. */
function seatEyes(H, data) {
  if (!Object.values(H.sliders.face).some(v => Math.abs(v) > 1e-3)) return; const W = .02, B = H.personBase, r = H.rest;
  for (let e = 0; e < 2; e++) {
    const V = data[e].loop[0].concat(data[e].loop[1]), n = V.length, c = H.eyes[e].slice(0, 3), c0 = H.personEyes[e], want = V.map(v => Math.hypot(B[v * 3] - c0[0], B[v * 3 + 1] - c0[1], B[v * 3 + 2] - c0[2])), C = c.slice(); let s = 1;
    for (let it = 0; it < 6; it++) {
      const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]); for (let q = 0; q < n; q++) { const v = V[q] * 3, p = [r[v] - C[0], r[v + 1] - C[1], r[v + 2] - C[2]], d = Math.hypot(...p), g = [-p[0] / d, -p[1] / d, -p[2] / d, -want[q]]; for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += g[i] * g[j] / n; A[i][4] -= g[i] * (d - s * want[q]) / n; } }
      for (let i = 0; i < 3; i++) { A[i][i] += W; A[i][4] -= W * (C[i] - c[i]); } A[3][3] += W * 2e-4; A[3][4] -= W * 2e-4 * (s - 1);
      for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < 5; j++) A[k][j] -= f * A[i][j]; } const x = [0, 0, 0, 0]; for (let i = 3; i >= 0; i--) { let t = A[i][4]; for (let j = i + 1; j < 4; j++) t -= A[i][j] * x[j]; x[i] = t / A[i][i]; } for (let i = 0; i < 3; i++) C[i] += x[i]; s += x[3];
    }
    if (!C.concat(s).every(Number.isFinite)) continue; H.eyes[e] = [...C, H.personEyes[e][3] * Math.min(1.08, Math.max(.92, s))]; for (let k = 0; k < 3; k++) H.joints[(6 + e) * 3 + k] = C[k];
  } H._lids();
}
/** The same bulge with a wide skirt: what a lid of some thickness rides on. */
const lidRadius = c => { const a = Math.acos(Math.min(1, Math.max(-1, c))), t = Math.min(1, Math.max(0, (.66 - a) / .59)); return RS + 1.66 * t * t * (3 - 2 * t); };
/** Tightens human.lids every frame. The core keeps lid vertices outside a fixed sphere; the cornea stands 1.6 mm proud of that sphere and moves with the gaze.
 *  Every lid vertex keeps the clearance it has at rest (at most 1.1 mm, and never less than without face sliders) above the real eye surface, so lids bulge over the cornea and never open a gap or let it through. */
function fitLids(H, st) {
  for (let e = 0; e < 2; e++) {
    const L = H.lids[e], c = H.eyes[e], s = 14.5 / c[3], n = L.length / 2; if (st.src[e] !== L) { st.src[e] = L; const o = st.off[e] = new Float32Array(n); for (let k = 0; k < n; k++) { const v = L[k * 2], x = H.rest[v * 3] - c[0], y = H.rest[v * 3 + 1] - c[1], z = H.rest[v * 3 + 2] - c[2], d = Math.hypot(x, y, z), B = H.personBase, q = H.personEyes[e], X = B[v * 3] - q[0], Y = B[v * 3 + 1] - q[1], Z = B[v * 3 + 2] - q[2], D = Math.hypot(X, Y, Z); o[k] = Math.min(1.1, Math.max(d * s - lidRadius(z / d), D * 14.5 / q[3] - lidRadius(Z / D))); } }
    const p = H.pose, j = 18 + e * 3, a = Math.hypot(p[j], p[j + 1], p[j + 2]), k0 = a > 1e-6 ? Math.sin(a) / a : 1, k1 = a > 1e-6 ? (1 - Math.cos(a)) / (a * a) : .5, gx = p[j + 1] * k0 + p[j] * p[j + 2] * k1, gy = -p[j] * k0 + p[j + 1] * p[j + 2] * k1, gz = Math.cos(a) + p[j + 2] * p[j + 2] * k1; // gaze direction: +z turned by the eye joint
    for (let k = 0; k < n; k++) { const v = L[k * 2] * 4, x = H.cur[v] - c[0], y = H.cur[v + 1] - c[1], z = H.cur[v + 2] - c[2], d = Math.hypot(x, y, z) || 1; L[k * 2 + 1] = (lidRadius((x * gx + y * gy + z * gz) / d) + st.off[e][k]) / s; }
  }
}
/** Where brow, nose and cheeks start to block the view out of the eye: 32 azimuths, cosine from straight ahead. */
function horizon(H, e, out) {
  const c = H.eyes[e], r = c[3], p = [c[0], c[1], c[2] + r], reg = H.a.region, b = new Float32Array(32).fill(-1); for (let i = 0; i < H.nHead; i++) { if (reg[i * 8 + 7] < 128 || reg[i * 8 + 1] > 127) continue; const x = H.rest[i * 3], y = H.rest[i * 3 + 1], z = H.rest[i * 3 + 2]; if (Math.hypot(x - c[0], y - c[1], z - c[2]) < 1.62 * r) continue; const dx = x - p[0], dy = y - p[1], dz = z - p[2], l = Math.hypot(dx, dy, dz); if (l > .13) continue; const a = Math.floor((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * 32 + .5) & 31; b[a] = Math.max(b[a], dz / l); }
  for (let i = 0; i < 32; i++) out[i] = .5 * b[i] + .25 * (b[(i + 1) & 31] + b[(i + 31) & 31]);
}
// ------------------------------------------------------------------ place
const luma = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2], ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, seen = new WeakMap();
/** How well both corneas show somebody in front what lies in direction d: 0..1, fades out from about 20 to 45 degrees to the sides and from 32 to 48 above. */
const mirrored = d => d[2] > 0 ? ramp(0, .16, d[1]) * (1 - ramp(.53, .74, d[1])) * (1 - ramp(.31, .72, Math.abs(d[0]) / Math.hypot(d[0], d[2]))) : 0;
/** What a place has to offer an eye that looks into it: `amb`, the light that falls on the face, as the radiance of an even sky; `lack` 0..1, how much a bright spot is missing where both corneas mirror it;
 *  `at`, where the soft light stands, in metres from the eyes: in the middle of what is bright there, so that no second light shows beside it; without that a little to the side the brighter half of the place is on.
 *  A wide sky does not count: it only lies over the iris like a veil. */
function outlook(env) {
  const c = env.cur, [k, s] = env.rot(), W = 64, H = 32; let g = seen.get(c); if (g?.k === k && g.s === s) return g;
  if (!g) { const n = c.w / W, a = new Float32Array(W * H * 3); for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const i = (y * c.w + x) * 4, o = ((y / n | 0) * W + (x / n | 0)) * 3; for (let q = 0; q < 3; q++) a[o + q] += Math.min(c.f[i + q], 400) / (n * n); } seen.set(c, g = { a, l: Float32Array.from({ length: W * H }, (_, i) => luma([a[i * 3], a[i * 3 + 1], a[i * 3 + 2]])) }); }
  const amb = [0, 0, 0], spot = []; let w = 0, side = 0, all = 1e-9; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const la = (.5 - (y + .5) / H) * Math.PI, ph = ((x + .5) / W - .5) * 2 * Math.PI, cl = Math.cos(la), d = env.toWorld([Math.sin(ph) * cl, Math.sin(la), -Math.cos(ph) * cl]), v = Math.max(0, d[2]) * cl, i = (y * W + x) * 3, l = g.l[i / 3]; for (let q = 0; q < 3; q++) amb[q] += g.a[i + q] * v; w += v; const f = cl * Math.max(0, d[2] + .3); side += l * f * d[0]; all += l * f; const m = cl * mirrored(d); if (m) spot.push([l, m, d]); }
  for (let q = 0; q < 3; q++) amb[q] /= w; const Y = Math.max(1e-9, luma(amb)), mid = [0, 0, 0]; let shine = 0; for (const [l, m, d] of spot) { const x = m * Math.min(60, Math.max(0, l / Y - 4)) / 270; shine += x; for (let q = 0; q < 3; q++) mid[q] += x * d[q]; } // what stands out from the rest, as a share of what the soft light would add, and its middle
  const has = ramp(.05, .24, shine), az = .38 * Math.tanh(1.5 * side / all + .3), r = Math.hypot(...mid) || 1;
  return Object.assign(g, { k, s, amb, lack: 1 - .67 * has /* never quite 0: from a few steps away a window with bars is only a grey patch in the eye */, at: [.8 * Math.sin(az), .37, .8 * Math.cos(az)].map((x, i) => x + (.88 * mid[i] / r - x) * has) });
}
/** The soft light that only shows in the cornea (O: outlook, c: the slider). It is about 15 times as bright as the face is lit: more burns out to a white dot, less looks grey. In a studio it is the reflection of its main lamp. Where a lamp of the user's shows in the eyes it moves onto that lamp and only adds what the lamp lacks: large ones are dim. */
function softLight(eng, O, c) {
  const { envIntensity } = eng.params, lamp = eng.portrait, K = lamp ? { ...lamp, ...GLINT, power: Math.max(1, lamp.power), on: true } : eng.params.key, H = eng.human, A = outlook(eng.env).amb, Y = Math.max(1e-9, luma(A)), I = Math.max(.001, envIntensity * (eng.env.cur.meta.level || 1)), y = K.yaw * Math.PI / 180, q = K.pitch * Math.PI / 180, r = Math.tan(K.size * Math.PI / 180), L = [Math.sin(y) * Math.cos(q), Math.sin(q), Math.cos(y) * Math.cos(q)], on = K.on ? K.power : 0, w = Math.min(1, on) * ramp(.2, .8, mirrored(L));
  const lit = Y * I + (lamp ? lamp.power : on) * Math.max(0, L[2]) / Math.PI, lack = lamp ? 1 : O.lack, k = c < .6 ? c / .6 * lack : lack + (1.3 - lack) * (c - .6) / .4 /* the upper end of the slider brings it anywhere */, box = eng.env.cur.meta.lamps && eng.env.toWorld(eng.env.cur.meta.lamps), want = Math.max(0, 15 * lit * k * (box ? 1.1 : 1) - (eng.photo ? w * on / (8 * r * r) : 0)) / I /* half of a lamp's own mirror image is lost to the shade of brow and lashes, in the coarser shadows of the live view nearly all of it */, at = (box ? box.map(x => .9 * x) : O.at).map((x, i) => x + (.88 * L[i] - x) * w);
  return { uSoft: [...at.map((x, i) => x + (H.eyes[0][i] + H.eyes[1][i]) / 2), .30 + (.88 * r - .30) * w], uSoftC: A.map(x => want * (x / Y + (1 - x / Y) * w)) };
}
/** What the eye mirrors of the photographer's lamp in a bright room: only its glowing middle, a round spot at the top of the pupil as in portraits. The lids and lashes would hide most of the lamp itself. */
const GLINT = { pitch: 18, size: 12 };
/** Radius of the pupil in mm (Stanley and Davies 1995, age after Watson and Yellott 2012). */
const pupilOf = (lux, age) => { const f = (Math.max(.1, lux) * .05 * 2800 / 846) ** .41, d = 7.75 - 5.75 * f / (f + 2); return .5 * (d + (Math.min(80, Math.max(20, age || 35)) - 28.58) * (.02132 - .009562 * d)); };
// ------------------------------------------------------------------ module
export async function create(engine) {
  const gl = engine.gl, H = engine.human, T = engine.base + 'tex/'; engine.addDefaults({ eyes: { color: 'brown', ring: .45, pupil: .38, irisSize: 1, redness: .22, wetness: .7, catchlight: .6, lids: 0, teeth: .5 } });
  const [tIris, tSclera, tLight, data] = await Promise.all([imageTexture(gl, T + 'eye_iris.jpg', { aniso: 0 }), imageTexture(gl, T + 'eye_sclera.jpg', { aniso: 0 }), imageTexture(gl, T + 'eye_light.png', { aniso: 0, filter: 'linear' }), download(T + 'eye_data.json', r => r.json())]);
  const mkVao = (v, x, dyn) => { const a = gl.createVertexArray(); gl.bindVertexArray(a); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, v, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); [[0, 3, 0], [1, 3, 12], [2, 2, 24]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, o); }); const i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, x, gl.STATIC_DRAW); gl.bindVertexArray(null); return { a, b, n: x.length }; };
  const ball = eyeballMesh(), vBall = mkVao(ball.v, ball.x), lids = [data.lidL, data.lidR], E = [0, 1].map(e => { const n = lids[e].loop[0].length, v = new Float32Array((n * SUB * CROSS + CG[0] * CG[1]) * 8); return { v, vao: mkVao(v, rimIndices(n), true), lid: new Float32Array((NS + 1) * 4), hor: new Float32Array(32).fill(-1), x: [-10, 10], can: [0, 0, 0, 0], prev: H.J[6 + e].slice(), now: H.J[6 + e].slice() }; });
  let dirty = true, seated = -1, shapeV = -1, pupil = null, look = null, soft = null; const lidFit = { src: [null, null], off: [null, null] };
  const refresh = () => { if (!dirty && shapeV === H.shapeVersion) return; dirty = false; const ns = shapeV !== H.shapeVersion; shapeV = H.shapeVersion; for (let e = 0; e < 2; e++) { const S = E[e]; if (ns) horizon(H, e, S.hor); S.prev.set(S.now); S.now.set(H.J[6 + e]); lidState(H, e, lids[e], S, S.v); gl.bindBuffer(gl.ARRAY_BUFFER, S.vao.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, S.v); } };
  const self = {
    data, update(eng, dt) { dirty = true; if (H.dirtyShape) H.shape(); if (seated !== H.shapeVersion) { seated = H.shapeVersion; seatEyes(H, lids); } fitLids(H, lidFit); const p = eng.params.eyes, P = eng.params, want = Math.min(3.9, Math.max(1, pupilOf((LUX[eng.env.cur?.meta.id] || 300) * P.envIntensity + (P.key.on ? 130 * P.key.power : 0), eng.people?.current?.age) + 2.6 * (Math.min(1, Math.max(0, +p.pupil || 0)) - .38))); pupil = pupil == null ? want : pupil + (want - pupil) * (1 - Math.exp(-(dt || .016) * (want < pupil ? 4 : 1.3))); /* quick to close, slow to open */ if (!eng.env.cur) return; const O = outlook(eng.env), t = soft?.env === eng.env.cur ? 1 - Math.exp(-(dt || .016) * 5) : 1; soft = { env: eng.env.cur, lack: t < 1 ? soft.lack + (O.lack - soft.lack) * t : O.lack, at: t < 1 ? soft.at.map((x, i) => x + (O.at[i] - x) * t) : O.at }; /* the soft light glides while somebody turns the room */ },
    /** Skin tone (linear) used for bounce light in the wet surface and the colour of the inner corner. */
    setPerson(person) { const s = person?.params?.skin; look = s && typeof s.tone === 'string' && s.tone[0] === '#' ? hexLin(s.tone) : null; pupil = null; },
    controls: [
      { tab: 'Eyes', group: 'Iris', key: 'eyes.color', label: 'Color', type: 'choice', options: Object.entries(IRIS).map(([value, i]) => ({ value, label: i.label, swatch: i.c[0] })) },
      { tab: 'Eyes', group: 'Iris', key: 'eyes.color', label: 'Custom color', type: 'color' },
      { tab: 'Eyes', group: 'Iris', key: 'eyes.ring', label: 'Dark ring', type: 'range', min: 0, max: 1, step: .01 }, { tab: 'Eyes', group: 'Iris', key: 'eyes.pupil', label: 'Pupil', type: 'range', min: 0, max: 1, step: .01 }, { tab: 'Eyes', group: 'Iris', key: 'eyes.irisSize', label: 'Iris size', type: 'range', min: .88, max: 1.14, step: .01 },
      { tab: 'Eyes', group: 'Lids', key: 'eyes.lids', label: 'Lowered', type: 'range', min: -.4, max: .5, step: .01 },
      { tab: 'Eyes', group: 'White of the eye', key: 'eyes.redness', label: 'Redness', type: 'range', min: 0, max: 1, step: .01 }, { tab: 'Eyes', group: 'White of the eye', key: 'eyes.wetness', label: 'Wetness', type: 'range', min: 0, max: 1, step: .01 }, { tab: 'Eyes', group: 'White of the eye', key: 'eyes.catchlight', label: 'Catchlight', type: 'range', min: 0, max: 1, step: .01 },
      { tab: 'Eyes', group: 'Teeth', key: 'eyes.teeth', label: 'Whiteness', type: 'range', min: 0, max: 1, step: .01 },
    ],
  };
  self.material = engine.addMaterial(new MeshMaterial(engine, {
    name: 'eyes', vertex: VS, fragment: FS, cull: false,
    uniforms(eng, pass) {
      refresh(); const u = { tIris, tSclera, tLight }; if (pass !== 'SHADE') return u; const p = eng.params.eyes, t = irisTones(p.color), D = Math.PI / 180, lamp = [], add = l => { const y = l.yaw * D, q = l.pitch * D; lamp.push(Math.sin(y) * Math.cos(q), Math.sin(q), Math.cos(y) * Math.cos(q), Math.tan(l.size * D)); }; if (eng.params.key.on) add(eng.params.key); if (eng.params.rim.on) add(eng.params.rim); if (eng.portrait) add({ ...eng.portrait, ...GLINT }); while (lamp.length < 8) lamp.push(0, 0, 1, .1);
      const breathe = 1 + .012 * Math.sin(eng.time * 1.7) + .008 * Math.sin(eng.time * 4.1 + 1), tone = eng.skin?.look?.mean || look || [.36, .22, .15]; u.uToneA = [...t[0], (pupil ?? 2.1) * breathe]; u.uToneB = [...t[1], Math.min(1, Math.max(0, +p.ring || 0))]; u.uToneC = [...t[2], Math.min(1, Math.max(0, +p.redness || 0))]; u.uLamp = lamp; u.uFlesh = [.21 + .68 * tone[0], .165 + .66 * tone[1], .160 + .70 * tone[2]]; u.uSkinTone = tone; return u;
    },
    draw(eng, p, pass) {
      const P = eng.params.eyes; p.set({ uBox: eng.env.cur.meta.lamps ? 1 : 0 }); p.set(pass === 'SHADE' ? softLight(eng, eng.photo || !soft ? outlook(eng.env) : soft, Math.min(1, Math.max(0, +P.catchlight || 0))) : { uSoftC: [0, 0, 0] }); for (let e = 0; e < 2; e++) {
        const S = E[e], c = H.eyes[e]; p.set({ uPart: e, uPrevEye: S.prev, uCen: c, uLid: S.lid, uLidX: [S.x[0], S.x[1], 1.7, .55], uHor: S.hor, uCan: S.can, uWet: [Math.min(1, Math.max(0, +P.wetness || 0)), 5.95 * (+P.irisSize || 1), e ? 2.1 : .35, eng.env.cur.meta.even < 1 ? 2.2 : 2.1 /* a room lights an eye from all sides */] });
        gl.bindVertexArray(vBall.a); gl.drawElements(gl.TRIANGLES, vBall.n, gl.UNSIGNED_SHORT, 0); if (pass === 'SHADOW') continue; gl.bindVertexArray(S.vao.a); gl.drawElements(gl.TRIANGLES, S.vao.n, gl.UNSIGNED_SHORT, 0);
      } gl.bindVertexArray(null);
    },
  }));
  engine.addModule(self); self.mouth = await createMouth(engine, data); return self;
}
