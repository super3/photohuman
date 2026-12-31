// Shared GLSL. FRAME is prepended by the renderer (the std140 block declared in renderer.js).
export const COMMON = `
#define PI 3.14159265359
#define saturate(x) clamp(x,0.,1.)
#define TUV(uv) vec2((uv).x,1.-(uv).y)
float sq(float x){return x*x;} vec3 sq(vec3 x){return x*x;} float pow5(float x){float y=x*x;return y*y*x;}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
uint hashu(uint x){x^=x>>16;x*=0x7feb352dU;x^=x>>15;x*=0x846ca68bU;x^=x>>16;return x;}
float hash1(uint x){return float(hashu(x)>>8)/16777216.;}
/* hash2, hash33: "Hash without Sine", Copyright (c) 2014 David Hoskins, MIT License, https://www.shadertoy.com/view/4djSRW, shortened; text in docs/CREDITS.md */
float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 hash33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
/* interleaved gradient noise; animated with the frame index so temporal accumulation averages it out */
float ign(vec2 p,float f){p+=5.588238*mod(f,64.);return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float vnoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 float n=mix(mix(mix(hash33(i).x,hash33(i+vec3(1,0,0)).x,f.x),mix(hash33(i+vec3(0,1,0)).x,hash33(i+vec3(1,1,0)).x,f.x),f.y),mix(mix(hash33(i+vec3(0,0,1)).x,hash33(i+vec3(1,0,1)).x,f.x),mix(hash33(i+vec3(0,1,1)).x,hash33(i+vec3(1,1,1)).x,f.x),f.y),f.z);return n;}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+17.1;a*=.5;}return s;}
vec2 octEnc(vec3 n){n/=abs(n.x)+abs(n.y)+abs(n.z);return n.z>=0.?n.xy:(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.);}
vec3 octDec(vec2 e){vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));if(n.z<0.)n.xy=(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.);return normalize(n);}
mat3 basis(vec3 n){float s=n.z>=0.?1.:-1.,a=-1./(s+n.z),b=n.x*n.y*a;return mat3(vec3(1.+s*n.x*n.x*a,s*b,-s*n.x),vec3(b,s+n.y*n.y*a,-n.y),n);}
vec3 toLinear(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toSRGB(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
/* ---- specular ---- */
float D_GGX(float NoH,float a){float a2=a*a,d=(NoH*a2-NoH)*NoH+1.;return a2/(PI*d*d+1e-7);}
float V_Smith(float NoV,float NoL,float a){float a2=a*a;return .5/(NoL*sqrt(NoV*NoV*(1.-a2)+a2)+NoV*sqrt(NoL*NoL*(1.-a2)+a2)+1e-5);}
vec3 F_Schlick(vec3 f0,float c){return f0+(1.-f0)*pow5(1.-c);} float F_Schlick(float f0,float c){return f0+(1.-f0)*pow5(1.-c);}
/* split-sum scale and bias for F0 (Karis' analytic fit) */
vec2 envBRDF(float rough,float NoV){vec4 r=rough*vec4(-1,-.0275,-.572,.022)+vec4(1,.0425,1.04,-.04);float a=min(r.x*r.x,exp2(-9.28*NoV))*r.x+r.y;return vec2(-1.04,1.04)*a+r.zw;}
/* ---- environment ---- */
vec3 envRot(vec3 d){return vec3(uEnvRot.x*d.x+uEnvRot.y*d.z,d.y,-uEnvRot.y*d.x+uEnvRot.x*d.z);}
vec2 dirToUV(vec3 d){return vec2(.5+atan(d.x,-d.z)/(2.*PI),acos(clamp(d.y,-1.,1.))/PI);}
/* irradiance/PI from the environment. Realtime: without the extracted key lights, which light the scene through uL*. Photo mode: zero, all light comes through uL*. */
vec3 envDiffuse(vec3 n){n=envRot(n);vec3 s=uSH[0].rgb*.282095+uSH[1].rgb*(.488603*n.y)+uSH[2].rgb*(.488603*n.z)+uSH[3].rgb*(.488603*n.x)+uSH[4].rgb*(1.092548*n.x*n.y)+uSH[5].rgb*(1.092548*n.y*n.z)+uSH[6].rgb*(.315392*(3.*n.z*n.z-1.))+uSH[7].rgb*(1.092548*n.x*n.z)+uSH[8].rgb*(.546274*(n.x*n.x-n.y*n.y));return max(s,0.)*uEnvRot.z;}
uniform samplerCube tEnvSpec;
/* prefiltered radiance around r; includes windows and lamps */
vec3 envSpecular(vec3 r,float rough){return textureLod(tEnvSpec,envRot(r),saturate(rough)*uEnvRot.w).rgb*uEnvRot.z;}
/* ---- direct lights and shadows ---- */
uniform sampler2DArray tShadow;
int lightCount(){return int(uFlags.w);}
vec3 shadowUV(int i,vec3 P){vec4 q=uLMat[i]*vec4(P,1.);return q.xyz*.5+.5;}
/* soft shadow with a penumbra that widens with distance to the blocker. noise in 0..1, bias in metres */
float shadow(int i,vec3 P,vec3 N,float noise,float bias){
 if(uLInfo[i].w<.5)return 1.; vec3 L=uLDir[i].xyz; float tan_=uLDir[i].w,size=uLInfo[i].x,range=uLInfo[i].y,tx=uLInfo[i].z;
 vec3 q=shadowUV(i,P+N*(bias+tx*1.5*(1.-saturate(dot(N,L))))); if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.)return 1.;
 float z=q.z-(bias*.5+tx)/range,a=noise*6.2831853; int n=uFlags.x>.5?1:12;
 if(n==1){vec2 o=(vec2(hash1(uint(noise*65535.)+uint(uTime.w)*7u),hash1(uint(noise*65535.)+uint(uTime.w)*13u))-.5)*1.2*tx/size;return step(z,textureLod(tShadow,vec3(q.xy+o,float(i)),0.).r);}
 float sr=clamp(tan_*.33,tx*1.5,.10)/size,b=0.,c=0.;
 for(int k=0;k<8;k++){float r=sqrt((float(k)+.5)/8.),t=a+float(k)*2.39996323;float d=textureLod(tShadow,vec3(q.xy+sr*r*vec2(cos(t),sin(t)),float(i)),0.).r;if(d<z){b+=d;c+=1.;}}
 if(c<.5)return 1.; float pr=min(max((z-b/c)*range*tan_*1.6,tx*1.2)/size,sr) /* never wider than the search, or the shadow ends in an edge */,s=0.;
 for(int k=0;k<n;k++){float r=sqrt((float(k)+.5)/float(n)),t=a+1.+float(k)*2.39996323;s+=step(z,textureLod(tShadow,vec3(q.xy+pr*r*vec2(cos(t),sin(t)),float(i)),0.).r);}
 return s/float(n);}
/* light from a round lamp of angular radius asin(s), for a surface whose normal is acos(c) away from its middle, as a share of what it would get facing it: past the edge of shade a part of the lamp is still above the horizon */
float area(float c,float s){return c>=s?c:c<=-s?0.:sq(c+s)/(4.*s);}vec3 area(vec3 c,float s){return vec3(area(c.x,s),area(c.y,s),area(c.z,s));}
/* ---- hair volume: optical density of the groom in rest head space, used for soft hair shadows on everything ---- */
uniform sampler3D tHairVol;
float hairDensity(vec3 P){vec3 u=(uHairM*vec4(P,1.)).xyz;if(any(lessThan(u,vec3(0)))||any(greaterThan(u,vec3(1))))return 0.;return textureLod(tHairVol,u,0.).r;}
/* transmittance from P toward direction L through the hair. uHair: x density scale (1/m), y march length (m), z on */
float hairShadow(vec3 P,vec3 L,float noise,float skip){if(uHair.z<.5)return 1.;float s=0.,st=uHair.y/7.;for(int k=0;k<7;k++)s+=hairDensity(P+L*(skip+(float(k)+noise)*st));return exp(-s*st*uHair.x);}
/* occlusion of the sky by hair, for ambient light: straight ahead and towards the brighter sky above, which puts the neck in the shade of a beard */
float hairAmbient(vec3 P,vec3 N){if(uHair.z<.5)return 1.;vec3 U=normalize(N+vec3(0,1.2,0));float s=0.,u=0.;for(int k=1;k<=4;k++){float t=.0036*float(k*k);s+=hairDensity(P+N*t);u+=hairDensity(P+U*t*1.25);}return .5*exp(-s*.0045*uHair.x)+.5*exp(-u*.008*uHair.x);}
/* ---- screen-space occlusion from the prepass ---- */
uniform sampler2D tAO;
float screenAO(vec2 frag){return uFlags.x>.5?1.:textureLod(tAO,frag*uRes.zw,0.).r;}
/* coloured multi-bounce so occluded skin stays warm instead of grey (Jimenez 2016) */
vec3 aoBounce(float ao,vec3 alb){vec3 a=2.0404*alb-.3324,b=-4.7951*alb+.6417,c=2.7552*alb+.6903;return max(vec3(ao),((ao*a+b)*ao+c)*ao);}
float specOcc(float NoV,float ao,float rough){return saturate(pow(NoV+ao,exp2(-16.*rough-1.))-1.+ao);}
/* shadowing for environment reflections: fades a key light's reflection where that key is blocked */
float specShadow(vec3 R,float rough,float sh[4]){float o=1.;for(int i=0;i<lightCount();i++){if(uLCol[i].w>.5)continue;float w=smoothstep(cos(min(1.4,uLDir[i].w*1.6+rough*1.1+.12)),1.,dot(R,uLDir[i].xyz));o*=mix(1.,sh[i],w*.85);}return o;}
/* ---- build-up layers: how much of a layer is on at P. h = height in metres of a wipe from the top down (-9 = on everywhere, 9 = off); 6 + x = a wipe from the person's right to their left that has come to x; 3..4 = the whole layer fading (3 = on) ---- */
float layer(float h,vec3 P){return h>8.||h<3.?smoothstep(h-.004,h+.004,P.y):h<4.?4.-h:smoothstep(-.0015,.0015,h-6.-P.x);}
`;
/** Fetch helpers for vertex shaders: every deformed vertex lives in these textures. */
export const VERTEX = `
uniform sampler2D tPos,tPrev,tNrm; uniform sampler2D tRestPos;
ivec2 gt(uint i){return ivec2(int(i&511u),int(i>>9));}
vec3 geoPos(uint i){return texelFetch(tPos,gt(i),0).xyz;} vec3 geoPrev(uint i){return texelFetch(tPrev,gt(i),0).xyz;} vec3 geoNrm(uint i){return texelFetch(tNrm,gt(i),0).xyz;} vec3 geoRest(uint i){return texelFetch(tRestPos,gt(i),0).xyz;}
`;
