// Full-screen passes. Each is prefixed with the Frame block and COMMON by the renderer.
export const AO = `in vec2 vUV; out vec4 o; uniform sampler2D tDepth,tN; uniform vec4 uProj; /* 1/P00, 1/P11, near, far */
float lin(float z){return uProj.z*uProj.w/(uProj.w-z*(uProj.w-uProj.z));}
vec3 vpos(vec2 uv){float d=lin(textureLod(tDepth,uv,0.).r);return vec3((uv*2.-1.)*uProj.xy*d,-d);}
void main(){float z=textureLod(tDepth,vUV,0.).r;if(z>=1.){o=vec4(1,1e3,0,1);return;}vec3 P=vpos(vUV),N=normalize(mat3(uView)*octDec(textureLod(tN,vUV,0.).xy)),V=normalize(-P);
 float n=ign(gl_FragCoord.xy,uTime.z),n2=ign(gl_FragCoord.yx+31.7,uTime.z);float vis=0.;const int D=2,S=5;
 for(int pass=0;pass<2;pass++){float R=pass==0?.022:.15;float pr=R/(-P.z*2.*uProj.y);float acc=0.;
 for(int i=0;i<D;i++){float ph=(float(i)+n)*PI/float(D);vec2 w=vec2(cos(ph),sin(ph));vec3 dv=vec3(w,0),ax=normalize(cross(dv,V)),od=dv-dot(dv,V)*V,pn=N-ax*dot(N,ax);float ln=length(pn);float gm=sign(dot(od,pn))*acos(clamp(dot(pn,V)/max(ln,1e-4),-1.,1.));
  float h[2];for(int s=0;s<2;s++){float sg=s==0?-1.:1.,c=cos(gm+sg*PI*.5);
   for(int k=0;k<S;k++){float t=(float(k)+n2)/float(S);t=t*t+.02;vec2 uv=vUV+sg*w*t*pr*vec2(uRes.y/uRes.x,1.);vec3 q=vpos(uv)-P;float l=length(q);float f=saturate(1.-sq(l/R));c=max(c,mix(-1.,dot(q/l,V),f));}
   h[s]=acos(clamp(c,-1.,1.));}
  float h0=gm+max(-h[0]-gm,-PI*.5),h1=gm+min(h[1]-gm,PI*.5);acc+=ln*.25*((cos(gm)+2.*h0*sin(gm)-cos(2.*h0-gm))+(cos(gm)+2.*h1*sin(gm)-cos(2.*h1-gm)));}
 acc=saturate(acc/float(D));vis=pass==0?acc:vis*mix(1.,acc,.9);}
 o=vec4(vis,-P.z,0,1);}`;
export const AOBLUR = `in vec2 vUV; out vec4 o; uniform sampler2D tIn; void main(){vec2 c=textureLod(tIn,vUV,0.).rg;if(c.y>500.){o=vec4(1);return;}float s=0.,w=0.;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 q=textureLod(tIn,vUV+vec2(x,y)*uRes.zw,0.).rg;float k=exp(-abs(q.y-c.y)*180.);s+=q.x*k;w+=k;}o=vec4(s/w,c.y,0,1);}`;
/* Subsurface scattering: importance-samples Burley's normalized diffusion profile on a disc in screen space. */
export const SSS = `in vec2 vUV; out vec4 o; uniform sampler2D tDiff,tAlb; uniform vec4 uScatter; /* rgb mean free path in metres, a = pixels per metre at 1 m */
vec3 prof(float r,vec3 d){vec3 x=-r/d;return (exp(x)+exp(x/3.))/(8.*PI*d*max(r,1e-5));}
void main(){vec4 c=textureLod(tDiff,vUV,0.);if(c.a<=0.||uScatter.r<=0.){o=c;return;}float z=textureLod(tAlb,vUV,0.).a;vec3 d=uScatter.rgb*c.a;float px=uScatter.a/z;
 float dm=d.r;if(dm*px<.35){o=c;return;} float n=ign(gl_FragCoord.xy,uTime.z)*2.*PI;vec3 s=vec3(0),w=vec3(0);const int S=SSS_N;
 for(int i=0;i<S;i++){float u=(float(i)+.5)/float(S);float r=u<.25?-dm*log(1.-u*4.*.985):-3.*dm*log(1.-(u-.25)/.75*.985);float a=n+float(i)*2.39996323;vec2 uv=vUV+vec2(cos(a),sin(a))*r*px*uRes.zw;
  vec4 q=textureLod(tDiff,uv,0.);float qz=textureLod(tAlb,uv,0.).a;float dz=(qz-z);float R=sqrt(r*r+dz*dz*1.5);vec3 k=prof(R,d)/max(prof(r,vec3(dm)).r,1e-5);k*=step(1e-4,q.a);s+=q.rgb*k;w+=k;}
 vec3 res=mix(c.rgb,s/max(w,1e-4),step(1e-3,w));o=vec4(res,c.a);}`;
/* The room as seen from here. Close to the person it is a picture infinitely far away. From further off (uCap.w > 0) its lower part lies on the floor and the rest stands behind the person like a photographer's backdrop:
   an upright parabola with the person in its focus, always opposite the camera, so chairs and windows at the sides keep their shape. */
const GROUND = `uniform vec4 uRay[4]; /* right, up, ahead, eye */ uniform vec4 uCap; /* place the picture was taken from, how far the room has settled around the person */ uniform vec4 uGnd; /* floor height, metres from the person to the backdrop, level direction away from the camera */ uniform vec2 uEnc;
vec3 ray(vec2 uv){return normalize(uRay[2].xyz+uRay[0].xyz*(uv.x*2.-1.)+uRay[1].xyz*(uv.y*2.-1.));}
/* how far a ray from the eye goes until it meets the floor (y = 1) or the backdrop (y = 0) */
vec2 hit(vec3 d){float c=length(uRay[3].xz-uCap.xz)+uGnd.y,a=dot(d.xz,uGnd.zw),x=d.x*uGnd.w-d.z*uGnd.z,t=2.*c/max(a+sqrt(a*a+x*x*c/uGnd.y),1e-4),f=(uGnd.x-uRay[3].y)/min(d.y,-1e-5);return d.y<0.&&f<t?vec2(f,1):vec2(t,0);}
vec3 dec(vec3 c){return (exp2(c*log2(1.+uEnc.y*uEnc.x))-1.)/uEnc.x;}
`;
/** The room behind, blurred like a lens focused on the person would, at a quarter of the size. Costs little, so it is drawn anew for every picture. */
export const ROOM = `in vec2 vUV; out vec4 o; uniform sampler2D tBg; uniform float uWhite; uniform vec4 uBlur; /* aperture radius, 1 / focus distance, texels per radian, smallest radius */ ${GROUND}
void main(){vec3 n=ray(vUV),t=normalize(cross(vec3(0,1,0),n)),b=cross(n,t);vec2 h=hit(n);float near=uCap.w*h.y/h.x*(1.-smoothstep(0.,1.,dot(uRay[3].xz+n.xz*h.x,uGnd.zw)/uGnd.y));/* the backdrop counts as far away, or it would hardly blur */
 float rad=max(uBlur.x*abs(uBlur.y-near),uBlur.w);vec3 c=vec3(0);const int S=40;float lod=max(0.,log2(rad*uBlur.z*1.77/sqrt(float(S)))+.3);
 for(int i=0;i<S;i++){float r=sqrt((float(i)+.5)/float(S))*rad,a=float(i)*2.39996323;vec3 d=normalize(n+r*(cos(a)*t+sin(a)*b));if(uCap.w>0.)d=normalize(uRay[3].xyz+d*hit(d).x-uCap.xyz);c+=dec(textureLod(tBg,dirToUV(envRot(d)),lod).rgb);}
 o=vec4(min(c/float(S),vec3(uWhite)),1);}`;
export const COMPOSITE = `in vec2 vUV; layout(location=0) out vec4 o; layout(location=1) out vec4 oV; uniform sampler2D tDiff,tSpec,tAlb,tVel,tHair,tHairV,tDepth,tRoom,tFloor; uniform vec4 uBg,uFloor; /* turn and scale of the floor picture, -, how much of it */ uniform vec3 uLensF; /* aperture radius, 1 / focus distance, pixels per radian */ uniform float uWhite;/* brighter than this is white anyway, and would only make hard edges against it */
uniform vec4 uFoot[4]; /* per sole: middle, half axis towards the toes | half width at the heel and at the toes */ uniform vec4 uBody[8]; /* legs, trunk, head as capsules: end and radius, other end */ uniform vec4 uKeyD[3],uKeyC[3]; /* main lights of the room: direction, softness | light on a level floor */ uniform vec3 uAmb,uGndE; /* the rest of the light on the floor; all of it */ ${GROUND}
/* user lamps: a wide, soft shadow on the floor from the shadow map: first how far away the blockers are, then a blur to match */
float fallen(int i,vec3 F,float n){vec3 q=shadowUV(i,F);if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.)return 0.;float z=min(q.z-.004/uLInfo[i].y,.9995),s=0.,b=0.,c=0.,m=uLInfo[i].x,r=max(uLDir[i].w,.09),w=min(r*1.1,.35)/m;
 for(int k=0;k<10;k++){float a=(n+float(k)*.381966)*6.2831853,d=textureLod(tShadow,vec3(q.xy+w*sqrt((float(k)+.5)/10.)*vec2(cos(a),sin(a)),float(i)),0.).r;if(d<z){b+=d;c+=1.;}}
 if(c<.5)return 0.;w=clamp((z-b/c)*uLInfo[i].y*r,.01,.35)/m;
 for(int k=0;k<14;k++){float a=(n+float(k)*.381966)*6.2831853;s+=1.-step(z,textureLod(tShadow,vec3(q.xy+w*sqrt((float(k)+.5)/14.)*vec2(cos(a),sin(a)),float(i)),0.).r);}vec2 e=min(q.xy,1.-q.xy);return s/14.*smoothstep(0.,.16,min(e.x,e.y));/* the map ends before a long shadow does */}
/* share of a round light in direction L that a capsule hides from F */
float hides(vec3 F,vec3 L,float soft,vec3 A,vec3 B,float r){vec3 u=B-A,w=F-A;float a=dot(u,u),b=dot(u,L),d=dot(u,w),e=dot(L,w),s=clamp((d-b*e)/max(a-b*b,1e-4),0.,1.),t=max(b*s-e,0.);s=clamp((b*t+d)/a,0.,1.);t=max(b*s-e,0.);float x=length(w+L*t-u*s),k=1./max(t*soft,.03);return smoothstep(-1.,1.,(x+r)*k)-smoothstep(-1.,1.,(x-r)*k);}
/* share of the light that still reaches the floor under and around the person: the same smooth shadow live and in photos, because it does not depend on the lights a photo pass happens to draw */
vec3 floorLight(vec3 F){float open=1.,rho=length(F.xz-.5*(uFoot[0].xy+uFoot[2].xy));if(rho>2.6)return vec3(1);
 for(int i=0;i<2;i++){vec2 a=F.xz-uFoot[i*2].xy,b=uFoot[i*2].zw;float t=clamp(dot(a,b)/dot(b,b),-1.,1.),x=length(a-b*t)-mix(uFoot[i*2+1].x,uFoot[i*2+1].y,t*.5+.5)*.86,k=max(x,0.);open*=1.-.46*(1.-k/sqrt(k*k+.0110))-.26*exp(-k*k/.0014)-.16*exp(-k/.012);}
 open*=1.-atan(.25,rho)/PI*2./(2.+rho*rho);vec3 on=uAmb*open;
 for(int i=0;i<3;i++){if(uKeyD[i].w<=0.)break;vec2 w=F.xz-.5*(uFoot[0].xy+uFoot[2].xy),l=-uKeyD[i].xz;float v=1.,h=max(length(l),1e-3),q=dot(w,l)/h;/* only where the shadow can fall */if(q>-.6&&abs(w.x*l.y-w.y*l.x)/h<.6+uKeyD[i].w*(q+.6)/h)for(int k=0;k<4;k++)v*=1.-hides(F,uKeyD[i].xyz,uKeyD[i].w,uBody[k*2].xyz,uBody[k*2+1].xyz,uBody[k*2].w);on+=uKeyC[i].rgb*v*mix(open,1.,.25);}
 float n=ign(gl_FragCoord.xy,uTime.z);for(int i=0;i<lightCount();i++)if(uLCol[i].w>.5&&uLDir[i].y>.01)on+=uLCol[i].rgb*(uLDir[i].y/PI)*(1.-fallen(i,F,n));
 return mix(vec3(1),min(on/uGndE,vec3(1)),smoothstep(2.6,1.3,rho));}
void main(){float z=textureLod(tDepth,vUV,0.).r;vec4 alb=textureLod(tAlb,vUV,0.);vec3 c,d=ray(vUV),e=uRay[3].xyz;float vd;vec2 vel,g=vec2(0),gx,gy;bool stands=uCap.w>0.;vec2 h=vec2(500,0);if(stands){h=hit(d);g=(e+d*h.x).xz;}gx=dFdx(g);gy=dFdy(g);
 if(z>=1.){float v=length((vUV-vec2(.5,.55))*vec2(uRes.x/uRes.y,1.));c=min(textureLod(tRoom,vUV,0.).rgb*uEnvRot.z,vec3(uWhite));vd=1e3;vec3 p=e+d*(h.y>.5?h.x:500.);
  if(h.y>.5){float far=dot(g,uGnd.zw)/uGnd.y;if(uFloor.w>0.){mat2 M=mat2(uFloor.x,uFloor.y,-uFloor.y,uFloor.x);vec2 u=M*g+.5,q=abs(u-.5);float k=max(1.,uLensF.x*abs(uLensF.y-1./h.x)*uLensF.z*1.6);vec4 f=textureGrad(tFloor,u,M*gx*k,M*gy*k);
    f.a*=1.-smoothstep(.42,.5,max(q.x,q.y));c=mix(c,min(dec(f.rgb)*uEnvRot.z,vec3(uWhite)),uFloor.w*max(f.a,smoothstep(.1,-.5,far)));}}
  c=mix(uBg.rgb*mix(1.25,.45,smoothstep(.0,1.1,v)),c,uBg.a);if(h.y>.5)c*=mix(vec3(1),floorLight(p),uCap.w);
  vec4 a=uPrevVP*vec4(p,1),q=uVPnj*vec4(p,1);vel=(q.xy/q.w-a.xy/a.w)*.5;}
 else{c=textureLod(tDiff,vUV,0.).rgb*alb.rgb+textureLod(tSpec,vUV,0.).rgb;vd=alb.a;vel=textureLod(tVel,vUV,0.).xy;
  if(stands){float y=max(e.y+d.y*vd/dot(d,normalize(uRay[2].xyz))-uGnd.x,0.);c*=1.-uCap.w*(.42*exp(-y/.016)+.16*exp(-y/.09));}} /* little light gets in between sole and floor */
 vec4 hr=textureLod(tHair,vUV,0.),hv=textureLod(tHairV,vUV,0.);c=c*(1.-hv.a)+hr.rgb;if(hv.a>.3){vd=hv.z/hv.a;vel=hv.xy/hv.a;}
 if(any(isnan(c))||any(isinf(c)))c=vec3(0);o=vec4(clamp(c,vec3(0),vec3(200)),0);oV=vec4(vel,vd,0);}`;
export const TAA = `in vec2 vUV; out vec4 o; uniform sampler2D tCur,tHist,tVel; uniform float uReset,uAge; /* frames in the history */
vec3 T(vec3 c){return c/(1.+luma(c));}vec3 iT(vec3 c){return c/max(1.-luma(c),1e-3);}
vec3 yc(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0,-.5)),dot(c,vec3(-.25,.5,-.25)));}vec3 iy(vec3 c){return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
void main(){vec3 m=vec3(0),m2=vec3(0),cur=vec3(0);float ws=0.,bd=1e9;vec2 vel=vec2(0);
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 u=vUV+vec2(x,y)*uRes.zw;vec4 q=textureLod(tCur,u,0.);vec3 c=yc(T(q.rgb));m+=c;m2+=c*c;vec2 d=vec2(x,y)-uJit.zw;float w=mix(exp(-2.2*dot(d,d)),1.,q.a);cur+=c*w;ws+=w;vec4 v=textureLod(tVel,u,0.);if(v.z<bd){bd=v.z;vel=v.xy;}}
 cur/=ws;m/=9.;vec3 sd=sqrt(max(m2/9.-m*m,0.));vec2 pu=vUV-vel;if(uReset>.5||any(lessThan(pu,vec2(0)))||any(greaterThan(pu,vec2(1)))){o=vec4(iT(iy(cur)),1);return;}
 vec2 sz=uRes.xy,sp=pu*sz,t1=floor(sp-.5)+.5,f=sp-t1,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,t0=(t1-1.)/sz,t3=(t1+2.)/sz,t12=(t1+w2/w12)/sz;
 vec3 h=textureLod(tHist,vec2(t12.x,t0.y),0.).rgb*w12.x*w0.y+textureLod(tHist,vec2(t0.x,t12.y),0.).rgb*w0.x*w12.y+textureLod(tHist,t12,0.).rgb*w12.x*w12.y+textureLod(tHist,vec2(t3.x,t12.y),0.).rgb*w3.x*w12.y+textureLod(tHist,vec2(t12.x,t3.y),0.).rgb*w12.x*w3.y;
 float wt=w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y;h=yc(T(max(h/wt,0.)));float mv=length(vel*uRes.xy);vec3 e=sd*mix(1.6,1.05,saturate(mv*.25))+1e-4,q=(h-m)/e;float k=max(abs(q.x),max(abs(q.y),abs(q.z)));if(k>1.)h=m+(h-m)/k;
 o=vec4(iT(iy(mix(h,cur,max(1./(uAge+1.),mix(.07,.14,saturate(mv*.2)))))),1);}`;
const COC = `uniform vec4 uLens; /* aperture radius m, focus m, px per rad, max px */
float coc(float d){return d>500.?0.:min(abs(1./uLens.y-1./d)*uLens.x*uLens.z,uLens.w);}
vec2 snap(vec2 u){return (floor(u*uRes.xy)+.5)*uRes.zw;} /* a depth mixed from person and room would look far out of focus and put a halo round every edge */
`;
/** Low-resolution map of the widest blur that can reach each spot, so the blur pass spends its samples where they count and skips the rest. */
export const COCMAX = `in vec2 vUV; out vec4 o; uniform sampler2D tVel; ${COC}
void main(){float m=0.,s=(uLens.w+12.)/4.;for(int y=-4;y<=4;y++)for(int x=-4;x<=4;x++){vec2 p=vec2(x,y)*s;float k=coc(textureLod(tVel,snap(vUV+p*uRes.zw),0.).z);if(k+12.>length(p))m=max(m,k);}o=vec4(m);}`;
/** Lens blur, before temporal anti-aliasing. The room behind is already blurred, so a room pixel only receives the soft edge of the person in front of it:
    each sample of blur radius k covers this pixel with 1/k^2 of its light, which adds up to the visible share of the edge. The sampling pattern stands still and
    repeats every 3x3 pixels, so averaging 3x3 pixels in the next pass (alpha = how much) removes it completely. */
export const DOF = `in vec2 vUV; out vec4 o; uniform sampler2D tIn,tVel,tMax; ${COC}
void main(){vec3 c=textureLod(tIn,vUV,0.).rgb;float d=textureLod(tVel,vUV,0.).z,r0=coc(d),R=max(textureLod(tMax,vUV,0.).r,r0);o=vec4(c,0);if(R<.35)return;R=min(R*1.15+1.,uLens.w+1.);
 const int N=24;bool room=d>500.;vec3 s=room?vec3(0):c;float w=room?0.:1.;ivec2 g=ivec2(gl_FragCoord.xy)%3;int t=g.x+g.y*3;float ro=float(t*4%9)/9.*6.2831853,so=float(t*2%9)/9.;
 for(int i=0;i<N;i++){float r=sqrt((float(i)+so)/float(N))*R,a=ro+float(i)*2.39996323;vec2 u=snap(vUV+vec2(cos(a),sin(a))*r*uRes.zw);float q=textureLod(tVel,u,0.).z,k=coc(q);
  if(room){if(q>500.)continue;float g=smoothstep(r-.7,r+.7,k)*smoothstep(.6,1.8,k)/max(k*k,.8);s+=textureLod(tIn,u,0.).rgb*g;w+=g;}
  else{if(q>500.)k=r0;else if(q>d+.01)k=min(k,r0);float g=min(smoothstep(r-.7,r+.7,k)/max(k*k,1.)*max(r0*r0,1.),1.);s+=min(textureLod(tIn,u,0.).rgb,vec3(30))*g;w+=g;}}
 if(room){if(w<1e-5)return;float cov=min(w*R*R/float(N),1.);o=vec4(mix(c,s/w,cov),smoothstep(0.,.1,cov));}else o=vec4(s/w,smoothstep(.4,1.4,r0));}`;
export const DOWN = `in vec2 vUV; out vec4 o; uniform sampler2D tIn,tVel; uniform vec3 uTx; /* half a texel, threshold */ void main(){vec3 s=vec3(0);for(int i=0;i<4;i++){vec2 d=vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.)*uTx.xy;vec3 c=textureLod(tIn,vUV+d,0.).rgb;if(uTx.z>0.){c=min(c,textureLod(tVel,vUV+d,0.).z>500.?vec3(3):vec3(40));float l=luma(c);c*=smoothstep(uTx.z,uTx.z*3.,l);}s+=c*.25;}o=vec4(s,1);}`;
export const UP = `in vec2 vUV; out vec4 o; uniform sampler2D tIn,tAdd; uniform vec3 uTx; void main(){vec3 s=vec3(0);for(int i=0;i<8;i++){float a=float(i)*.7853982;s+=textureLod(tIn,vUV+vec2(cos(a),sin(a))*uTx.xy*1.6,0.).rgb/8.;}o=vec4(s*uTx.z+textureLod(tAdd,vUV,0.).rgb,1);}`;
export const TONEMAP = `in vec2 vUV; out vec4 o; uniform sampler2D tIn,tBloom; uniform vec4 uGrade; /* exposure, contrast, saturation, warmth */ uniform vec4 uFin; /* bloom, vignette, grain, sharpen */ uniform vec2 uOut;
/* Film curve: soft highlights, blacks that stay a little open, colours that keep their hue, near-whites that turn neutral. */
vec3 film(vec3 x){x+=.0045;x=mix(vec3(luma(x)),x,.91);x=x*(1.2236*x+.0298)/(x*(1.1879*x+.0492)+.0999);float l=luma(x);return toSRGB(saturate(mix(vec3(l),x,.89*uGrade.z*(1.-.8*smoothstep(.5,.9,l)))));}
void main(){vec2 tx=1./vec2(textureSize(tIn,0));vec3 c=textureLod(tIn,vUV,0.).rgb;
 if(uFin.w>0.){vec3 a=textureLod(tIn,vUV+vec2(tx.x,0),0.).rgb,b=textureLod(tIn,vUV-vec2(tx.x,0),0.).rgb,d=textureLod(tIn,vUV+vec2(0,tx.y),0.).rgb,e=textureLod(tIn,vUV-vec2(0,tx.y),0.).rgb;vec3 mn=min(c,min(min(a,b),min(d,e))),mx=max(c,max(max(a,b),max(d,e)));c=clamp(c+(c*4.-a-b-d-e)*uFin.w*.25,mn,mx);}
 c+=textureLod(tBloom,vUV,0.).rgb*uFin.x;c*=uGrade.x*mix(vec3(1),vec3(1.08,1.,.88),uGrade.w);vec2 q=(vUV-.5)*vec2(uOut.x/uOut.y,1.);c*=mix(1.,smoothstep(1.25,.25,length(q)),uFin.y);
 c=film(c*pow(max(luma(c),1e-5)/.18,uGrade.y-1.));float l=luma(c),g=hash2(gl_FragCoord.xy+fract(uTime.z*.618)*vec2(97.,61.))-.5;c+=g*uFin.z*(1.-.6*l)+(hash2(gl_FragCoord.yx+uTime.z)-.5)/255.;o=vec4(c,1);}`;
export const ACCUM = `in vec2 vUV; out vec4 o; uniform sampler2D tCur,tHist; uniform float uN; void main(){vec3 c=textureLod(tCur,vUV,0.).rgb;c=c/max(1.,luma(c)/24.);o=vec4(mix(textureLod(tHist,vUV,0.).rgb,c,1./uN),1);}`;
