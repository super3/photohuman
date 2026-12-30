// Hair shaders. Two steps: STRANDS places and lights every strand point once into textures (one texel per point),
// RIBBON draws the strands as camera-facing ribbons that only read those textures. Lighting per point is enough: a hair is thinner than a pixel.
export const STRANDS = `
layout(location=0) out vec4 oP; /* world position, half width */ layout(location=1) out vec4 oC; /* lit colour, opacity */ layout(location=2) out vec4 oD; /* world move since last frame, 0 */
uniform sampler2D tPts,tB,tSim,tSimPrev; uniform highp usampler2D tA; uniform sampler3D tVol;
uniform vec4 uLay;    /* points per strand, strands per row, strands drawn, kind: 0 scalp 1 beard 2 brows 3 lashes 4 fuzz */
uniform vec4 uLod;    /* width factor, fraction drawn, grown 0..1, taper */
uniform vec4 uMore;   /* strands at the front of the list that are drawn with their true width; how much of a hair's root fades when it stands for several; how many hairs one is a blend of, share; tied hair: where the tie is, 1 = none */
uniform vec4 uPig;    /* eumelanin, pheomelanin, grey share, variation */
uniform vec4 uDye;    /* absorption of the dye, strength */
uniform vec4 uLook;   /* roughness, shine, root shade, scatter */
uniform float uSleek; /* hair pulled smooth over the head as far as the tie: its top layer shines along the pull. 0 = any other hair */
uniform vec2 uLeak;    /* light finds gaps between small tufts: 1/size, how much every strand differs */
uniform float uDens;   /* hair area per volume, 1/m */
uniform vec4 uSimOn;  /* on, guides, points per guide, reach per strand length */
uniform sampler3D tSdfH,tSdfB;uniform vec4 uSdf[2],uArm[4]; /* raised arms: shoulder and radius, elbow and radius, radius 0 while they hang */ uniform mat4 uBodyM,uPrevBodyM,uHeadI,uBodyI; /* outward direction and distance to head and to body with clothes (grid origin, 1/cell); body and head matrices, inverses */
vec4 sdf(sampler3D t,vec4 b,vec3 p){return textureLod(t,((p-b.xyz)*b.w+.5)/vec3(textureSize(t,0)),0.);}
/* ---- one fibre: surface reflection (R), light through it (TT) and one inner bounce (TRT), after Marschner 2003 with Karis' 2016 fits. T points to the tip. */
float lobe(float b,float x){return exp(-.5*x*x/(b*b))/(2.5066283*b);}
float fres(float c){return .0465+.9535*pow5(1.-c);}
/* the surface reflection of fibre() alone */
float gloss(vec3 T,vec3 V,vec3 L,float b){float sl=-dot(T,L),sv=-dot(T,V);vec3 Lp=L+sl*T,Vp=V+sv*T;float ch=sqrt(saturate(.5+.5*dot(Lp,Vp)/sqrt(dot(Lp,Lp)*dot(Vp,Vp)+1e-5))),sh=-.1398*(.9975*ch*sqrt(max(0.,1.-sv*sv))-.0699*sv);return lobe(b*1.41421*max(ch,.35),sl+sv-sh)*.25*ch*fres(sqrt(saturate(.5+.5*dot(V,L))));}
float thick=1.; /* how many hairs light from behind goes through on its way: loose ends lit from behind are a few hairs deep, and as single hairs even copper would glow white */
vec3 fibre(vec3 T,vec3 V,vec3 L,vec3 sa,float b,float shine,float through){
 float sl=-dot(T,L),sv=-dot(T,V);vec3 Lp=L+sl*T,Vp=V+sv*T;float cp=dot(Lp,Vp)/sqrt(dot(Lp,Lp)*dot(Vp,Vp)+1e-5),ch=sqrt(saturate(.5+.5*cp)),cd=max(cos(.5*abs(asin(clamp(sv,-.999,.999))-asin(clamp(sl,-.999,.999)))),.2),x=sl+sv;
 const float tilt=.035;float ca=.9975,sa0=-.0699;float sh=2.*sa0*(ca*ch*sqrt(max(0.,1.-sv*sv))+sa0*sv);
 float r=lobe(b*1.41421*max(ch,.35),x-sh)*.25*ch*fres(sqrt(saturate(.5+.5*dot(V,L))))*shine*(1.-.85*smoothstep(.6,.95,abs(sv))*smoothstep(.1,-.5,dot(V,L))); /* a hair that points at the eye with the light behind it: its neighbours stand in the way */
 float ip=1./(1.19/cd+.36*cd),h=ch*(1.+ip*(.6-.8*cp)),f=fres(cd*sqrt(saturate(1.-h*h)));
 vec3 tt=exp(-sa*thick*2.*sqrt(max(0.,1.-sq(h*ip)))/cd)*(lobe(b*.6,x-tilt)*exp(-3.65*cp-3.98)*sq(1.-f)*through);
 float f2=fres(cd*.5);vec3 trt=exp(-sa*3.4/cd)*(lobe(b*2.,x-4.*tilt)*exp(17.*cp-16.78)*sq(1.-f2)*f2*shine);
 return vec3(r)+tt+trt;}
/* light blocked by the body: a few taps are enough because every strand point gets its own pattern */
float bodyShadow(int i,vec3 P,vec3 N,float nz){vec3 L=uLDir[i].xyz;float size=uLInfo[i].x,tx=uLInfo[i].z;vec3 q=shadowUV(i,P+N*.0022+L*.0015);if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.)return 1.;float z=q.z-(tx*1.2)/uLInfo[i].y;
 if(uFlags.x>.5)return step(z,textureLod(tShadow,vec3(q.xy,float(i)),0.).r);float r=clamp(uLDir[i].w*.022,tx*1.3,.022)/size,s=0.;for(int k=0;k<5;k++){float a=(float(k)+nz)*2.3999632+nz*6.28,e=r*sqrt((float(k)+.5)*.2);s+=step(z,textureLod(tShadow,vec3(q.xy+e*vec2(cos(a),sin(a)),float(i)),0.).r);}return s*.2;}
/* optical depth of hair between a point (u, in volume space) and a light (d, volume units per metre) */
float hairTau(vec3 u,vec3 d,float nz){float s=0.,r0=.0014;for(int k=0;k<6;k++){float r1=r0*1.75+.0012;vec3 q=u+d*mix(r0,r1,nz);if(any(lessThan(q,vec3(0)))||any(greaterThan(q,vec3(1))))break;s+=textureLod(tVol,q,0.).r*(r1-r0);r0=r1;}return s*uDens;}
int K;ivec2 base;
vec3 pt(int k){return texelFetch(tPts,base+ivec2(k,0),0).xyz;} float crev(float t){int i=int(t+.5);return texelFetch(tPts,base+ivec2(clamp(i,0,K-1),0),0).w;}
vec3 loc(float t){t=clamp(t,0.,float(K-1));int i=min(int(t),K-2);float f=t-float(i);return f<.002?pt(i):f>.998?pt(i+1):mix(pt(i),pt(i+1),f);}
void frame(vec3 a,vec3 b,vec3 c,out mat3 M){vec3 u=normalize(b-a+1e-9),n=normalize(cross(b-a,c-a)+1e-20);M=mat3(u,cross(n,u),n);}
/* Lashes turn as their root travels over the eyeball (a: where it is at rest, b: now, in head space), half as far again on the way down: lashes of a closed eye point at the cheek. */
mat3 rolled(vec3 a,vec3 b,mat3 H){b=normalize(b);b=normalize(a+(b-a)*(1.+.5*smoothstep(0.,.08,a.y-b.y)));vec3 v=cross(a,b);float k=1./(1.+dot(a,b));mat3 X=mat3(0.,v.z,-v.y,-v.z,0.,v.x,v.y,-v.x,0.);return H*(mat3(1.)+X+X*X*k);}
void main(){
 ivec2 px=ivec2(gl_FragCoord.xy);K=int(uLay.x);int per=int(uLay.y),kind=int(uLay.w+.5),c=px.x/K,k=px.x-c*K,id=px.y*per+c;oP=vec4(0);oC=vec4(0);oD=vec4(0);if(c>=per||id>=int(uLay.z))return;
 ivec2 at=ivec2(id&1023,id>>10);uvec4 A=texelFetch(tA,at,0);vec4 B=texelFetch(tB,at,0);base=ivec2(c*K,px.y);uint sid=uint(id)*8u+uint(kind)*77777u;float r1=hash1(sid),r2=hash1(sid+1u),r3=hash1(sid+2u);
 float ahead=floor(B.z)*.001;B.z-=floor(B.z); /* where on its guide the strand starts, metres */ float g=saturate((uLod.z*1.3-B.z)/.3);if(g<=0.)return;g=min(g*g*(3.-2.*g),mix(uMore.w,1.,smoothstep(.72,1.,uLod.z))); /* tied hair reaches the tie first */
 uint ia=A.x&65535u,ib=A.x>>16,ic=A.y&65535u;float b0=float(A.y>>16)/65535.,b1=float(A.z&65535u)/65535.,b2=1.-b0-b1;vec3 pa=geoPos(ia),pb=geoPos(ib),pc=geoPos(ic),qa=geoPrev(ia),qb=geoPrev(ib),qc=geoPrev(ic);
 mat3 M,Q;frame(pa,pb,pc,M);frame(qa,qb,qc,Q);vec3 R=pa*b0+pb*b1+pc*b2,Rq=qa*b0+qb*b1+qc*b2,Ns=M[2];
 if(kind==3){vec2 q=(vec2(A.w&65535u,A.w>>16)/65535.-.5)*PI;vec3 a=vec3(sin(q.x)*cos(q.y),sin(q.y),cos(q.x)*cos(q.y)),e=distance(R,uEyeL.xyz)<distance(R,uEyeR.xyz)?uEyeL.xyz:uEyeR.xyz;mat3 H=mat3(uHeadM),G=mat3(uPrevHeadM);vec3 o=(e-uHeadM[3].xyz)*H;M=rolled(a,(R-e)*H,H);Q=rolled(a,(Rq-(uPrevHeadM*vec4(o,1.)).xyz)*G,G);Ns=normalize(R-e);}
 float t=float(k)*g;vec3 l=loc(t),la=loc(t-1.),lb=loc(t+1.);
 vec3 P=R+M*l,Pq=Rq+Q*l,F=P,T=M*(lb-la);float away=0.; /* how far a strand has swung from the groomed shape: there it is no longer buried under its neighbours */
 if(uSimOn.x>.5){uint L=A.w;float ga=(float(L&1023u)+.5)/uSimOn.y,gb=(float((L>>10)&1023u)+.5)/uSimOn.y,w=float((L>>20)&255u)/255.,n=uSimOn.z,s=t/float(K-1),len=B.x*uSimOn.w;
  float la_=texelFetch(tSim,ivec2(0,int(L&1023u)),0).w,lb_=texelFetch(tSim,ivec2(0,int((L>>10)&1023u)),0).w,d=1./float(K-1),sa=(s*len+ahead)/la_,sb=(s*len+ahead)/lb_,da=d*len/la_,db=d*len/lb_;
  #define AT(T_,s_,g_) textureLod(T_,vec2((min(1.,max(0.,s_))*(n-1.)+.5)/n,g_),0.)
  #define REST(v,s_) ((s_)*(n-1.)<1.?0.:(v).w) /* share that rests on chest and shoulders and stays with them when the head turns */
  vec4 Da=AT(tSim,sa,ga),Db=AT(tSim,sb,gb),Ea=AT(tSim,sa+da,ga),Eb=AT(tSim,sb+db,gb);w=mix(w,step(.5,w),smoothstep(.015,.045,distance(Da.xyz,Db.xyz))); /* guides that part ways: follow the nearer one */
  float c0=mix(REST(Db,sb),REST(Da,sa),w),c1=mix(REST(Eb,sb+db),REST(Ea,sa+da),w);vec3 D=mix(Db.xyz,Da.xyz,w),rp=(uHeadI*vec4(P,1.)).xyz,rn=(uHeadI*vec4(P+T*.5,1.)).xyz,P1=mix(P+T*.5,(uBodyM*vec4(rn,1.)).xyz,c1)+mix(Eb.xyz,Ea.xyz,w);
  P=mix(P,(uBodyM*vec4(rp,1.)).xyz,c0)+D;Pq=mix(Pq,(uPrevBodyM*vec4(rp,1.)).xyz,c0)+mix(AT(tSimPrev,sb,gb).xyz,AT(tSimPrev,sa,ga).xyz,w);T=(P1-P)*2.;away=smoothstep(.01,.07,length(D));
  float mv=smoothstep(.0004,.004,length(D)+c0*distance(P,F))*step(.5,float(k));if(mv>0.){vec3 O=P;vec4 e=sdf(tSdfH,uSdf[0],(uHeadI*vec4(P,1.)).xyz);if(e.a<.0015)P+=mat3(uHeadM)*e.xyz*(.0015-e.a)*mv;vec3 b=(uBodyI*vec4(P,1.)).xyz;e=sdf(tSdfB,uSdf[1],b);float in0=min(.002,sdf(tSdfB,uSdf[1],rp).a); /* no further out than it was groomed: the grid is coarse, and hair below the top layer must not come up through it */ if(e.a<in0)P+=mat3(uBodyM)*e.xyz*(in0-e.a)*mv*smoothstep(.0,.02,uSdf[1].y+float(textureSize(tSdfB,0).y)/uSdf[1].w-b.y);
   for(int i=0;i<4;i+=2)if(uArm[i].w>0.){vec3 u=uArm[i+1].xyz-uArm[i].xyz,q=P-uArm[i].xyz;float s=clamp(dot(q,u)/dot(u,u),0.,1.),r=mix(uArm[i].w,uArm[i+1].w,s),l;q-=u*s;l=length(q);if(l<r)P+=q*(r/max(l,1e-4)-1.)*mv;}Pq+=P-O;}}
 T=normalize(T+1e-9);float s=t/float(K-1);if(ahead>0.)s=max(s,.5); /* a piece from the middle of a braid */
 /* width: tapers to the tip; strands near the level-of-detail limit fade out so nothing pops */
 bool one=float(id)<uMore.x;float full=one?1.:uLod.y,many=one?1.:full*uMore.z,rank=(float(id)+.5)/max(uLay.z,1.)*uLod.y,keep=one||uLod.y>=.999?1.:1.-smoothstep(uLod.y*.86,uLod.y,rank);float tip=float(k)/float(K-1);float hw=.5*B.y*(one?1.:uLod.x)*keep*mix(1.,uLod.w>=.99?.12:.35,pow(tip,2.2)*uLod.w);
 vec3 V=normalize(uCam.xyz-P);float a=k==0?1.-uMore.y*(one?.4:(1.-uLod.y)*(1.-.35*r2)):1.; /* one wide strand stands for hairs that begin at several places, so it sets in softly */if(kind==4){float nv=abs(dot(Ns,V));a=1.-smoothstep(.22,.55,nv);if(a<=0.)return;}
 oP=vec4(P,hw);oD=vec4(P-Pq,0);
 /* pigment */
 float gz=uPig.z,apart=kind==0?mix(1.,full,smoothstep(.05,.15,B.x)*(1.-smoothstep(.3,.6,gz))):1.,gd=mix(1.15,1.5,apart)*sqrt(gz*(1.-gz)*many),ga=mix(min(1.,gz+gd),1.,many*apart),gl=mix(max(0.,gz-gd),0.,many*apart),gs=(gz-gl)/max(ga-gl,1e-4),gw=min(.03+.15*(1.-many),.6*min(gs,1.-gs)+.01),white=mix(ga,gl,smoothstep(gs-gw,gs+gw,B.w+(vnoise(vec3(float(k)*.45+r1*70.,r2*50.,.5))-.5)*(1.-many)*mix(.7,.3,apart)*min(1.,gs*mix(10.,3.,apart))))*step(.0005,gz); /* one strand that stands for several is a blend of them: more often a little grey, less often white. In long hair with some grey it also changes on its way, as one or another of them lies on top; otherwise a few white lines run from the crown to the shoulders like chalk */
 thick=kind==0?mix(3.,1.,smoothstep(0.,.5,uPig.z)):1.;float r4=float(A.z>>24)/255.,sun=kind==0?smoothstep(.10,.32,B.x)*s:0.,vary=exp((r4-.5)*uPig.w*2.6-sun*.55);vec3 clear=vec3(.0108,.0114,.0132)*(.55+r2),sa=uPig.x*vec3(.419,.697,1.37)*vary+uPig.y*vec3(.187,.4,1.05)*mix(1.,vary,.5)+clear;
 vec3 sd=sa,sw=clear,si=sa;if(white>0.){vec3 m=mix(exp(-sqrt(sa)*5.89),exp(-sqrt(clear)*5.89),white);m=log(max(m,vec3(1e-6)))/5.89;sa=m*m;si=-log(mix(exp(-sd*1.7),exp(-sw*1.7),white))/1.7;} /* mix what you see, not the pigment: thinned-out pigment would turn ginger. si: the same for light from behind, or a dark strand with a tenth of white hairs would let it through like glass */
 vec3 dy=uDye.rgb*mix(1.,vary,.5);float dw=uDye.a*mix(1.,.8,white);sa=mix(sa,dy,dw);si=mix(si,dy,dw);vec3 C=exp(-sqrt(sa)*5.89);
 /* colour of the hair around this strand: white hairs among dark ones do not glow like a white head of hair */
 float share=uPig.z>.0005?1./(1.+(1.-uPig.z)/uPig.z*exp((.5-float((A.z>>16)&255u)/255.)*16.)):0.;vec3 Ca=mix(exp(-sqrt(mix(sd,dy,uDye.a))*5.89),exp(-sqrt(mix(sw,dy,uDye.a*.8))*5.89),share);
 oP.w*=1.-white*(1.-share)*mix(.55,.3,many); /* a single white hair among dark ones stays a thin line, also where one strand stands for several */
 /* where are we inside the hair */
 vec3 u=(uHairM*vec4(F,1.)).xyz;mat3 HM=mat3(uHairM);bool vol=uHair.z>.5&&kind!=4;float nz=uFlags.x>.5?fract(r3+uTime.w*.618034):r3;float open=1.;if(vol){vec3 q=clamp(u,0.,1.);open=all(equal(q,u))?.045+.955*textureLod(tVol,u,0.).g:1.;open=mix(open,max(open,.55),away*.8);}
 vec3 Nf=V-T*dot(T,V);Nf/=length(Nf)+1e-4;vec3 No=Ns;if(uSimOn.x>.5){vec3 q=P-(uHeadM*vec4(0.,1.6,.0,1.)).xyz;q.y*=.25;No=normalize(mix(Ns,q/(length(q)+1e-4),smoothstep(.05,.4,s)));}No=normalize(No+T*.35+vec3(0,.12,0));
 float alone=mix(1.,.36+.64*share,white); /* a white hair between dark ones gets no light from its neighbours */
 if(kind==4)open=.5; float leak=.35+1.3*vnoise(F*uLeak.x+r1*uLeak.y);open=pow(open,.55+.9*leak*.5);float rough=uLook.x*mix(.9,1.12,r2),bb=sq(rough),root=mix(uLook.z,1.,smoothstep(0.,.3,s));
 /* light that has gone through other hairs keeps the hair's colour: grows with depth, dies quickly in dark hair */
 vec3 af=mix(vec3(.30),vec3(.93),pow(Ca,vec3(.32)));vec3 col=vec3(0);
 /* the volume is too coarse for the uppermost hairs of a tight layer: it lets them stand in the shade of their own neighbours */
 float sleek=uSleek>0.?uSleek*(1.-smoothstep(uMore.w-.05,uMore.w+.05,s))*smoothstep(.01,.12,s):0.,cv=crev(t);
 for(int i=0;i<lightCount();i++){
  vec3 L=uLDir[i].xyz;float sh=bodyShadow(i,P,Ns,nz);if(kind>=3){float e=dot(Ns,L);sh*=kind==4?smoothstep(-.25,.35,e):smoothstep(-.6,.1,e);}if(sh<=0.)continue;
  float tau=vol?hairTau(u,HM*L,nz)*leak*(1.-.65*away):kind==4&&uHair.z>.5?hairTau(u,HM*L,nz)*1.5:0.;vec3 Td=vec3(exp(-tau)),Tf=exp(-tau*(1.-af));
  float kd=sqrt(max(0.,1.-sq(dot(T,L)))),wr=saturate((dot(Nf,L)+1.)*.25)*2.;vec3 ms=C*mix(wr*.8,kd,.4)/PI*uLook.w*alone;
  vec3 S=fibre(T,V,L,si,bb+uLDir[i].w*.3,uLook.y,.6)*(Td+.3*(Tf-Td))+ms*Tf*mix(1.,.75,exp(-tau));if(sleek>0.)S+=gloss(T,V,L,bb+uLDir[i].w*.3)*uLook.y*sleek*max(0.,exp(-.8*max(0.,tau-1.3))-exp(-tau));col+=uLCol[i].rgb*sh*S;}
 if(uFlags.x<.5){ /* sky without the extracted key lights, as wide lobes */
  vec3 Na=normalize(mix(Nf,No,.55)),E=envDiffuse(Na),Er=envDiffuse(normalize(Nf-T*.25)),Eb=envDiffuse(-V);vec3 oc=pow(vec3(open),mix(vec3(1.1),vec3(.75),pow(Ca,vec3(.4))));
  col+=C*E*oc*uLook.w*1.05*alone+Er*(open*(.032*uLook.y+.035*exp(-si*3.4))+.010*uLook.y*sleek*sqrt(open)*cv)+Eb*exp(-si*1.7*thick)*.16*open*open;}
 /* gaps between locks are dark, crests catch the light. Between white hairs the furrows of combed hair are lit through them, or silver hair looks striped */
 col*=root*pow(vec3(mix(cv,1.,away*.7)),mix(vec3(1.15),vec3(.95),pow(Ca,vec3(.5)))*(1.-.5*sleek*share));oC=vec4(max(col,0.),a*smoothstep(0.,.04,uLod.z));
 if(any(isnan(oC))||any(isnan(oP))){oP=vec4(0);oC=vec4(0);}
#ifdef OWN_COLOUR
 oC=vec4(C,a);
#endif
}`;
export const RIBBON_VS = `
uniform highp sampler2D tP,tC,tD; uniform vec4 uLay; uniform vec2 uSeg; /* vertices along a strand, curve steps per point */ uniform vec4 uPx; /* least half width in pixels, 1/fraction */
out vec4 vC,vN,vQ; out vec3 vE; flat out float vR;
void main(){
 int id=gl_InstanceID,K=int(uLay.x),per=int(uLay.y),j=gl_VertexID>>1;float sd=float(gl_VertexID&1)*2.-1.;ivec2 b=ivec2((id%per)*K,id/per);float t=float(j)/uSeg.y;int i=min(int(t),K-2);float f=t-float(i);
 vec4 p1=texelFetch(tP,b+ivec2(i,0),0),p2=texelFetch(tP,b+ivec2(i+1,0),0);vec4 c1=texelFetch(tC,b+ivec2(i,0),0),c2=texelFetch(tC,b+ivec2(i+1,0),0);gl_Position=vec4(2,2,2,1);vC=vec4(0);vN=vQ=vec4(1);vE=vec3(0);vR=0.;
 if(p1.w<=0.&&p2.w<=0.||max(c1.a,c2.a)<=0.)return;
 vec3 p0=texelFetch(tP,b+ivec2(max(i-1,0),0),0).xyz,p3=texelFetch(tP,b+ivec2(min(i+2,K-1),0),0).xyz;if(i==0)p0=2.*p1.xyz-p2.xyz;if(i==K-2)p3=2.*p2.xyz-p1.xyz;
 vec3 m1=.5*(p2.xyz-p0),m2=.5*(p3-p1.xyz);float f2=f*f,f3=f2*f;vec3 P=(2.*f3-3.*f2+1.)*p1.xyz+(f3-2.*f2+f)*m1+(3.*f2-2.*f3)*p2.xyz+(f3-f2)*m2,T=(6.*f2-6.*f)*(p1.xyz-p2.xyz)+(3.*f2-4.*f+1.)*m1+(3.*f2-2.*f)*m2;
 vec3 dl=mix(texelFetch(tD,b+ivec2(i,0),0).xyz,texelFetch(tD,b+ivec2(i+1,0),0).xyz,f);
 float hw=mix(p1.w,p2.w,f),z=max(-(uView*vec4(P,1.)).z,.02),px=uCam.w/z,h=hw*px,m=max(h,uPx.x);vec3 V=normalize(uCam.xyz-P),S=cross(T,V);float l=length(S);S=l>1e-9?S/l:vec3(uView[0][0],uView[1][0],uView[2][0]);P+=S*(sd*m/px);
 gl_Position=uVP*vec4(P,1.);vN=uVPnj*vec4(P,1.);vQ=uPrevVP*vec4(P-dl,1.);vC=vec4(mix(c1.rgb,c2.rgb,f),mix(c1.a,c2.a,f)*h/m);vE=vec3(sd,m,z);vR=hash1(uint(id)*3u+uint(uLay.w+.5)*977u);}`;
export const RIBBON_FS = `
in vec4 vC,vN,vQ;in vec3 vE;flat in float vR;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){float a=vC.a,n=fract(ign(gl_FragCoord.xy,uTime.z)+vR+uTime.w*.618034);if(a<n&&a<.995)discard; /* all or nothing per strand and pixel: overlapping thin strands then add up correctly; frames average it out */
 float x=saturate(abs(vE.x)),r=mix(1.,1.22*sqrt(max(0.,1.-x*x*.85)),saturate(vE.y-1.));o0=vec4(clamp(vC.rgb*r,vec3(0.),vec3(60.)),1.); /* a hair thinner than a pixel is often read beside its own edge, where the colour runs on below zero: a black ring in the picture */ o1=vec4((vN.xy/vN.w-vQ.xy/vQ.w)*.5,vE.z,1.);}`;
/** Where hair meets the outline of a face, some samples of a pixel belong to skin while the pixel's own colour is the backdrop, which would shine through as a dotted bright line.
 *  Drawn after the hair at the far plane with a reversed depth test, this fills just those samples with the skin (or cloth) of the neighbouring pixel. */
export const EDGE_VS = `void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,.99998,1.);}`;
export const EDGE_FS = `
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;uniform sampler2D tDiff,tSpec,tAlb,tVel,tDepth;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=ivec2(uRes.xy)-1;if(texelFetch(tDepth,p,0).r<1.)discard;vec3 c=vec3(0),v=vec3(0);float n=0.;
 for(int i=0;i<8;i++){if(i==4&&n>0.)break;ivec2 q=p+(i<4?ivec2(i==0?1:i==1?-1:0,i==2?1:i==3?-1:0):ivec2((i&1)*2-1,(i&2)-1));if(any(lessThan(q,ivec2(0)))||any(greaterThan(q,m))||texelFetch(tDepth,q,0).r>=1.)continue;
  vec4 a=texelFetch(tAlb,q,0);c+=texelFetch(tDiff,q,0).rgb*a.rgb+texelFetch(tSpec,q,0).rgb;v+=vec3(texelFetch(tVel,q,0).xy,a.a);n++;}
 if(n<.5)discard;o0=vec4(min(c/n,vec3(60.)),1.);o1=vec4(v/n,1.);}`;

/** Under-hair colour in head UV: tMap r scalp, g beard, b brows (share of skin covered), a odds of grey. */
export const UNDER_FS = `in vec2 vUV;out vec4 o;uniform sampler2D tMap;uniform vec4 uDark[3],uLight[3];uniform vec3 uGrow;
void main(){vec4 m=textureLod(tMap,vUV,0.);vec3 a=m.rgb*uGrow,c=vec3(0);float w=1e-4;for(int k=0;k<3;k++){float g=uDark[k].a,s=g>.0005?1./(1.+(1.-g)/g*exp((.5-m.a)*16.)):0.;c+=a[k]*mix(uDark[k].rgb,uLight[k].rgb,s);w+=a[k];}
 float t=1.-(1.-a.r)*(1.-a.g)*(1.-a.b);if(m.a<.002&&m.b>m.r+m.g)c*=.4; /* the line of the lashes */ o=vec4(w>.004?c/w:uDark[0].rgb,t);}`;
