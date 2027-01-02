// Skin of the head and body: textured relief and pores, two-lobe highlights, light through ears, expression lines, build-up layers, wireframe.
// Static maps come from tools/bake_skin.py (assets/tex/skin_*); the person supplies albedo and relief in head UV.
import { LIPS } from './mouth.js';
import { MeshMaterial, drawBody } from '../core/renderer.js';
import { hexLinear } from '../core/math.js';
import { Program, FULL_VS, fullscreen, target, freeTarget, imageTexture, solid, sampling, freeTex } from '../core/gl.js';
import { VERTEX } from '../shaders/common.glsl.js';
import { CLAY } from './clay.js';
import { createInk } from '../tattoo.js';

const NAILS = [ // see placeAt(): thumb, index, middle, ring, little finger of the left hand; those of the right are its mirror image. Printed by tools/nails.py
  0.99026, 0.56634, -0.019, 2.192, 1.069, 0.104, 1.214, -1.316, 0.027, 0.937, -2.419, -0.088, -0.676, -0.724,
  0.98572, 0.62735, 0.181, 2.657, 1.429, 0.419, 1.775, -1.464, -0.015, 1.797, -3.154, 0.848, -1.578, -0.579,
  0.94249, 0.6711, -0.148, 1.01, 2.22, -0.658, 1.463, 0.258, -0.07, 2.72, -1.074, 0.573, 0.37, -0.293,
  0.88592, 0.67767, 0.004, -0.163, 1.866, -0.698, 0.007, 0.399, -0.145, 2.916, 0.429, 0.718, 0.637, 0.15,
  0.83366, 0.63998, 0.086, -2.033, 2.06, -0.013, -1.418, -0.182, 0.129, 2.31, 2.78, 0.153, 0.553, 1.752,
];
const KNUCKLES = [ // the same for the middle and the last joint of each
  0.95513, 0.54972, -0.057, 1.229, 0.747, -0.1, -0.329, -0.162, -0.09, 0.224, -0.523, 0.032, -0.112, 0.092,
  0.97724, 0.56138, 0.129, 1.184, 0.612, 0.134, 0.186, -0.116, -0.115, 0.42, -0.936, 0.09, 0.015, -0.029,
  0.963, 0.61042, -0.047, 1.202, 0.776, -0.045, 0.013, -0.086, 0.119, 0.58, -0.938, 0.106, -0.019, 0.086,
  0.97692, 0.62089, -0.026, 1.153, 0.749, -0.014, 0.219, -0.164, 0.094, 0.796, -1.147, 0.105, -0.181, -0.064,
  0.92813, 0.63408, 0.095, 0.594, 1.316, -0.201, 0.077, -0.059, 0.045, 1.052, -0.482, 0.116, 0.057, 0.026,
  0.9383, 0.66073, 0.022, 0.475, 1.073, -0.146, 0.136, -0.047, -0.081, 1.413, -0.539, 0.179, -0.077, -0.037,
  0.88967, 0.63605, 0.073, -0.169, 1.458, -0.407, -0.168, -0.146, 0.092, 1.45, 0.06, 0.03, 0.178, 0.159,
  0.88793, 0.66361, 0.018, -0.188, 1.014, -0.266, 0.021, -0.101, -0.014, 1.901, 0.161, 0.458, 0.003, 0.006,
  0.84912, 0.61761, -0.055, -0.778, 0.74, 0.139, -0.248, -0.014, 0.075, 0.861, 0.759, -0.208, -0.012, 0.085,
  0.83799, 0.63397, -0.003, -0.955, 1.003, -0.052, -0.26, -0.038, 0.028, 1.156, 0.899, 0.134, 0.153, 0.26,
];
const RIM_V = .0427;                        // bottom edge of the head UV square = the seam round the neck and shoulders
const ROUGH = .012, WAVE = [.030, .026, .015, .008]; // slope of the skin of most people in the app, and the unevenness added to it, at 2, 4, 8 and 16 mm
const DEF = { tone: 0, warmth: 0, redness: 0, freckles: 0, shine: 1, pores: 1, relief: 1, wrinkles: 1, softness: 1, fuzz: 1, cords: 0, lipColor: '#ad4b4e', lipTint: 0, lipGloss: 0, blush: 0, stubble: 0, scalp: 0, stubbleColor: '#3f3530', tattoos: '', inks: '' };

/* Relief picture (brightness .5 = flat, 0..1 = -.5..+.5 mm; blue minus red = folds, 110/255 for 1.2 mm; see src/photo/texture.js) -> slope (dh/du, dh/dv in metres per uv unit), depth in mm, squared slope. Mips of the last channel tell how much roughness was averaged away. */
const FS_DETAIL = `in vec2 vUV;out vec4 o;uniform sampler2D tIn;uniform float uGain,uFold;uniform vec4 uWave; /* slopes of the unevenness that no photo shows, at 2, 4, 8 and 16 mm */
float hsh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 nz(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),d=30.*f*f*(f*(f-2.)+1.);float a=hsh(i),b=hsh(i+vec2(1,0)),c=hsh(i+vec2(0,1)),e=hsh(i+1.),k=a-b-c+e;return vec3(a+(b-a)*u.x+(c-a)*u.y+k*u.x*u.y-.5,d*(vec2(b-a,c-a)+k*u.yx));}
vec3 wave(vec2 mm){vec3 r=vec3(0);mat2 m=mat2(.8,.6,-.6,.8),t=mat2(1);float s=2.;for(int i=0;i<4;i++){vec3 n=nz(t*mm/s+float(i)*17.3);r+=vec3(n.x*s,n.yz*t)*uWave[i];t=m*t;s*=2.;}return r;} /* height in mm, slope */
vec2 h(float x,float y){vec3 c=textureLod(tIn,vUV+vec2(x,y)/vec2(textureSize(tIn,0)),0.).rgb;return vec2(dot(c,vec3(.299,.587,.114))-.5,(c.b-c.r)*2.782);}
void main(){vec2 n=vec2(textureSize(tIn,0)),a=h(-.5,-.5),b=h(.5,-.5),c=h(-.5,.5),d=h(.5,.5),L=h(-1.5,0.),R=h(1.5,0.),U=h(0.,-1.5),D=h(0.,1.5); /* half-texel taps smooth away the steps of the picture */
 vec2 g=vec2(uGain,0.);vec2 s=vec2(dot((R-L)/3.*.6+(b+d-a-c)*.5*.4,g),dot((U-D)/3.*.6+(a+b-c-d)*.5*.4,g)); /* v grows upwards, rows grow downwards */
 float f=0.,w=0.;if(uFold>0.)for(int i=0;i<8;i++){float t=float(i)*.7854;vec2 q=vec2(cos(t),sin(t));float r=h(q.x*2.5,q.y*2.5).y;s+=vec2(q.x,-q.y)*r*uFold*.1;f+=r*.125;w+=h(q.x*11.,q.y*11.).y*.125;} /* folds are wide: their slope comes from a ring of eight */
 vec3 v=wave(vUV*487.);v.z=-v.z;s+=v.yz*487./n;
 o=vec4(s*n*1e-3,((a+b+c+d)*.25).x*uGain+(f-w)*.2,dot(s,s)*1e-6*n.x*n.x);}`;
/* The expression lines (skin_wrinkles.png) with this person's own smile lines in place of the general ones: height in mm that a smile adds, from the relief picture (mean of red and blue minus green, 82/255 for 1.2 mm; the folds of the resting face, blue minus red, leave a little there, which is taken off). They go into the smile's layer, beside the eyes partly into the squint's. The first form answers how many such lines there are. */
/* How rough the skin is that a person's own relief picture shows, as a slope: the middle of forehead and cheeks, without the few deep lines. */
const FS_ROUGH = `in vec2 vUV;out vec4 o;uniform sampler2D tDet;void main(){float s=0.,n=0.;for(int i=0;i<24;i++){float a=(float(i%6)+.5)/6.;int r=i/6;vec2 t=r<2?vec2(.43+.14*a,r<1?.255:.295):vec2(r<3?.365+.05*a:.585+.05*a,.475);float v=sqrt(textureLod(tDet,vec2(t.x,1.-t.y),5.).a);s+=min(v,.03);n+=1.;}o=vec4(s/n/.487);}`;
const FS_OWN = `in vec2 vUV;out vec4 o;uniform sampler2D tIn,tWrk;uniform float uGain,uHas;const vec4 WIN=vec4(.2,.6,.36,.6);float own(vec2 t,float l){vec3 c=textureLod(tIn,t,l).rgb;return (.5*(c.r+c.b)-c.g+.0583*(c.b-c.r))*3.74;}
void main(){if(uHas<0.){float s=0.;for(int i=0;i<1600;i++)s+=abs(own(vec2(.28+.44*(float(i%40)+.5)/40.,.36+.24*(float(i/40)+.5)/40.),3.));o=vec4(s/1600.);return;}
 vec2 t=vec2(WIN.x+vUV.x*WIN.y,1.-WIN.z-(1.-vUV.y)*WIN.w);float h=0.;for(int i=0;i<8;i++){float a=float(i)*.7854;vec2 q=vec2(cos(a),sin(a));h+=(own(t+q*.0009,0.)-.85*own(t+q*.007,3.5))*.125;}/* only the lines: the mesh moves the broad forms itself */float eye=smoothstep(.43,.415,t.y);h=.4*tanh(h*uGain/.4)/1.2;
 o=texture(tWrk,vUV);o.a=mix(o.a,.5+h*(1.-.35*eye),uHas);o.b=mix(o.b,.5+h*.5,uHas*eye);}`;
/* The pictures of tools/bake_fine.py -> what the skin shader reads. Layers of tFine: 0 pored skin and 1 the net of fine lines, each xy slope *.5+.5, z how dark a pore or furrow is, w squared slope (mips of it tell what roughness was averaged away); 2 unevenness of brown, red and shine; 3 where what lies (skin_lines, never filtered). Layer 4 = the lips: slope in shares of LIPMM, depth of a groove, squared slope. */
const FINE = 512, LIP = [.434, .437, .132, .075], LIPMM = .6; // window of the lips: u, v, width, height
/* Layer 5, "regions", is worked out here: how much more blood (x) and brown (y) than in the cheek the skin has at each place of a face, as amounts for blood() and melanin(), and how both vary over a few millimetres (z, w). The shares of blood, melanin and oxygen per region are those of "Nobody" by Ediz Ege Mercan (renk.ts, table TEN; MIT License, see docs/CREDITS.md), turned into amounts with that project's two-layer model of skin. All *.5+.5 */
const FS_FINE = `out vec4 o;uniform sampler2D tIn;uniform int uLayer;
float hs(vec2 p){uvec2 q=uvec2(ivec2(p)+4096)*uvec2(1597334673u,3812015801u);uint n=(q.x^q.y)*1597334673u;n^=n>>15;n*=2798796415u;return float(n>>8)/16777216.;}
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+1.),f.x),f.y);}
float bl(vec2 p,vec2 c,vec2 r){vec2 d=(vec2(abs(p.x-.5),p.y)-c)/r;return exp(-dot(d,d));}
vec4 regions(vec2 p){ /* p: head UV, rows from the top; both halves of a face are alike, their blotches are not */
 float tip=bl(p,vec2(0,.455),vec2(.030,.032)),ala=bl(p,vec2(.045,.472),vec2(.020,.020)),ridge=bl(p,vec2(0,.405),vec2(.020,.045)),apple=bl(p,vec2(.112,.452),vec2(.058,.048)),bone=bl(p,vec2(.150,.405),vec2(.050,.030)),brow=bl(p,vec2(0,.250),vec2(.115,.060)),under=bl(p,vec2(.070,.402),vec2(.036,.014)),lid=bl(p,vec2(.070,.352),vec2(.034,.014)),chin=bl(p,vec2(0,.578),vec2(.045,.026)),fold=bl(p,vec2(.072,.500),vec2(.018,.030)),lipS=bl(p,vec2(0,.503),vec2(.045,.012));
 vec2 e=(vec2(abs(p.x-.5),p.y)-vec2(.305,.395))/vec2(.055,.095);float ear=1.-smoothstep(.75,1.1,length(e));
 float b=.42*max(tip,ala)+.24*ridge+.30*apple+.13*bone+.08*brow+.16*under+.12*lid+.10*chin+.12*fold-.05*lipS+.42*ear,m=.16*brow+.22*under+.16*lid+.10*ridge-.05*ear;
 vec2 w=p+.006*vec2(vn(p*60.)-.5,vn(p*60.+7.)-.5);float n1=vn(w*38.+3.),n2=vn(w*83.+11.),n3=vn(w*170.+23.),n4=vn(w*vec2(330.,290.)+5.);float blot=(n1-.5)*.8+(n2-.5)*.9+(n3-.5)*.7+(n4-.5)*.5,brown=(vn(w*24.+41.)-.5)*.8+(vn(w*66.+17.)-.5)*.8+(vn(w*140.+29.)-.5)*.6;
 float hot=.35+.9*max(max(tip,ala),max(apple,ear))+.4*bone+.35*chin+.25*brow;return vec4(b,m,blot*hot,brown);}
vec4 at(int x,int y){ivec2 n=textureSize(tIn,0);return texelFetch(tIn,(ivec2(gl_FragCoord.xy)+ivec2(x,y)+n)%n,0);}
float h(int x,int y){vec4 c=at(x,y);return uLayer==4?c.r*.32-.24:(uLayer==0?c.r:c.g)*.24-.17;} /* mm */
void main(){if(uLayer==5){o=clamp(regions(vec2(gl_FragCoord.x,gl_FragCoord.y)/vec2(${FINE}))*.5+.5,0.,1.);return;}if(uLayer==3){ivec2 p=ivec2(gl_FragCoord.xy);o=all(lessThan(p,textureSize(tIn,0)))?texelFetch(tIn,p,0):vec4(0);return;}if(uLayer==2){o=vec4(at(0,0).b,at(197,311).b,at(358,145).b,1);return;}
 vec2 s=vec2(h(1,0)-h(-1,0),h(0,1)-h(0,-1))*.5;float d=-h(0,0);if(uLayer==4){s*=vec2(textureSize(tIn,0))*vec2(1,-1)/vec2(${LIP[2] * LIPMM * 1e3},${LIP[3] * LIPMM * 1e3});d=clamp(d/.12,0.,1.);}else{s*=${FINE / 16}.;d=pow(clamp((d-.012)/.09,0.,1.),1.1);}
 o=vec4(clamp(s*.5+.5,0.,1.),d,min(dot(s,s),1.));}`;
/* Average colours at a few places of the albedo: 0-3 lips, 4-7 skin around them and cheeks, 8-15 along the neck rim. */
const FS_PROBE = `out vec4 o;uniform sampler2D tIn;void main(){int i=int(gl_FragCoord.x);
 vec2 p=i<4?vec2(i%2==0?.485:.515,i<2?.4815:.4635):i<8?vec2(i%2==0?.415:.585,i<6?.535:.72):vec2(.08+float(i-8)*.12,.052);
 o=vec4(textureLod(tIn,vec2(p.x,1.-p.y),i<4?3.:6.).rgb,1);}`;

const VS = `layout(location=0) in uint aGeo;layout(location=1) in vec2 aUV;flat out uint vGeo;out vec3 vRest;out vec4 vA,vB,vW;out float vLift;uniform sampler2D tVerts;uniform vec2 uLift;uniform float uTall; /* template height over this person's height */
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){P=geoPos(aGeo);N=geoNrm(aGeo);Q=geoPrev(aGeo);uv=aUV;vGeo=aGeo;vRest=vec3(0);vLift=0.;vA=vB=vW=vec4(0);
#ifdef SHADE
 vRest=geoRest(aGeo);ivec2 g=gt(aGeo);vA=texelFetch(tVerts,g,0);vA.xy=vA.xy*2.-1.;vB=texelFetch(tVerts,g+ivec2(0,74),0);vW=texelFetch(tVerts,g+ivec2(0,148),0)*4.-2.;
 mat3 h=mat3(uHeadM);vW.xyz=mix(vW.xyz,h*vW.xyz,smoothstep(1.40,1.50,vRest.y)); /* open directions turn with the head */
 vLift=(vRest.x>0.?uLift.x:uLift.y)*smoothstep(.09,.125,abs(vRest.x))*smoothstep(.9,1.,vRest.y*uTall)*smoothstep(1.44,1.36,vRest.y*uTall);vW=mix(vW,vec4(0,0,0,1),vLift); /* the shade between arm and side was worked out with the arms down: a raised arm leaves it */
#endif
}`;

const FS = `in vec3 vRest;in vec4 vA,vB,vW;in float vLift; /* vW: how open the direction w is = a + b.w (b in xyz, a in w). vA: cos,sin round the neck rim, distance to it (1 = 20 cm), mouth lining. vB: eye socket, flushed areas, inner lip */
uniform int uPart;uniform sampler2D tAlb,tDet,tM1,tM2,tLips,tWrk,tBody,tUnder;uniform sampler2DArray tFine;
uniform vec4 uS0,uS1,uS2,uS3; /* tone redness freckles shine | pores relief wrinkles lipTint | stubble blush untextured melanin | warmth fuzz lipGloss - */
uniform vec3 uLipC,uMean,uLipM;uniform vec2 uMott;uniform vec4 uRest /* lines a face keeps at rest: forehead, between the brows, beside and below the eyes, beside the mouth */;uniform vec3 uBlood;uniform vec4 uTame;uniform float uSky,uCords;uniform vec3 uFilm;uniform vec4 uCell;uniform vec4 uStub;uniform float uUnder;
uniform sampler2D tInk;uniform float uInk;uniform vec4 uInkBox; /* tattoos, src/tattoo.js */
${CLAY}${LIPS}
const vec4 WIN=vec4(.2,.6,.36,.6); /* wrinkle window: u0, du, v0, dv */
/* melanin works on absorbance, so it stays plausible from very pale to very dark */
vec3 melanin(vec3 a,float t){vec3 x=-log(clamp(a,.004,.985)),m=vec3(.08,.15,.20);if(t>0.)return exp(-(x+t*mix(vec3(.95,1.38,1.85),vec3(1.02,1.12,1.05),saturate((x.g-.8)/2.2))));return exp(-max(min(x,m),m+(x-m)*exp(t*vec3(1.05,1.22,1.30)/(x*.8+.62))));}
vec3 blood(vec3 a,float t){return a*exp(-t*vec3(.06,.62,.50));}
/* fingernails (0 to 4) and the folds over the finger joints (5 to 14), drawn from numbers: the picture of the body has a dozen pixels to a nail and none for a fold. Place on one of them for a point of the body's picture: on a nail x from the root (-1) to the tip (1), over a joint in cm towards the tip; y across; fitted by tools/nails.py */
const float PLACE[210]=float[210](${[...NAILS, ...KNUCKLES].map(v => v.toFixed(5)).join()});
vec2 placeAt(int k,vec2 u){k*=14;vec2 d=(u-vec2(PLACE[k],PLACE[k+1]))*100.;vec3 q=vec3(d.x*d.x,d.x*d.y,d.y*d.y);return vec2(PLACE[k+2]+dot(d,vec2(PLACE[k+3],PLACE[k+4]))+dot(q,vec3(PLACE[k+5],PLACE[k+6],PLACE[k+7])),PLACE[k+8]+dot(d,vec2(PLACE[k+9],PLACE[k+10]))+dot(q,vec3(PLACE[k+11],PLACE[k+12],PLACE[k+13])));}
/* mm: the skin over a joint of a straight finger lies in folds, which part at the sides like the lids of an eye. w: mm to a pixel */
float foldRise(vec2 a,int k,float w){float x=a.x*10.,y2=min(a.y*a.y,1.),f=float(k),far=k==6||(k>6&&(k&1)==0)?1.:0.,S=k==5?3.:far>0.?2.9:4.6,s=max(.30,w*.6),h=.16*exp(-sq(x/4.5))*(1.-y2);for(int i=-3;i<4;i++){float n=float(i),o=n*mix(1.55,1.25,far)+.35*sin(n*2.4+f),u=x/(1.-.42*y2)+.28*sin(a.y*4.+n*1.9+f);h-=(k==5?.08:.21)*(.72+.28*sin(n*5.1+f*1.7))*(.75+.25*sin(a.y*6.+n*3.+f))*exp(-sq(o/S)-sq((u-o)/s))*.30/s;}return h*smoothstep(1.1,.5,abs(a.y))*smoothstep(9.,6.,abs(x));}
float nailRim(vec2 a){a=pow(abs(a),vec2(2.8));return pow(a.x+a.y,1./2.8);} /* 1 on the outline */
/* mm: the plate, arched across; the groove round it; the wall of skin at its root and sides. w: width of a pixel */
float nailRise(vec2 a,float w){float r=nailRim(a),g=max(.055,w),h=smoothstep(1.03+w*.5,.96-w*.5,r)*(.24-.11*a.y*a.y);return h-.13*exp(-sq((r-1.06)/g))*.055/g*(1.+.35*step(.3,a.x))+.17*exp(-sq((r-1.25)/.14))*smoothstep(.75,.2,a.x);}
/* Fine skin of the head, in true size wherever the unwrapping stretches: the UV square is cut into hexagons of about 7 mm (Mikkelsen 2022, see docs/CREDITS.md). Each looks up once which way the skin's lines run there, how much of it is pored skin and how strong and large that is, turns and shifts the 16 mm tiles by that, and three neighbours are blended. g: slope on the surface. Returns x how dark (0 = as usual), y slope variance that this mip level hides, z share of pored skin */
vec3 fineSkin(vec2 uv,vec2 ux,vec2 uy,vec3 gu,vec3 gv,out vec3 g){const float N=60.;vec2 s=vec2(uv.x-uv.y*.57735,uv.y*1.154701)*N,b=floor(s),q=s-b;float r=1.-q.x-q.y;vec2 at[3];vec3 w;
 if(r>0.){at[0]=b;at[1]=b+vec2(0,1);at[2]=b+vec2(1,0);w=vec3(r,q.y,q.x);}else{at[0]=b+1.;at[1]=b+vec2(1,0);at[2]=b+vec2(0,1);w=vec3(-r,1.-q.y,1.-q.x);}
 w=w*w*w;w/=w.x+w.y+w.z;w=max(w-.09,0.);w/=w.x+w.y+w.z;float k=1./mix(1.,sqrt(dot(w,w)),.8);g=vec3(0);vec3 o=vec3(0); /* k: a blend of different patterns is flatter than each of them */
 for(int i=0;i<3;i++){float wi=w[i];if(wi<=0.)continue;vec2 v=at[i],c=vec2(v.x+v.y*.5,v.y*.8660254)/N;ivec2 t=clamp(ivec2(vec2(c.x,1.-c.y)*128.),ivec2(0),ivec2(127));vec4 M=(texelFetch(tFine,ivec3(t,3),0)*255.-128.)*(1400./127.),z=texelFetch(tFine,ivec3(t.x,t.y+128,3),0);z.r=smoothstep(.12,.88,z.r);
  float is=1./(24.*z.b),st=z.g*2.;vec3 h=hash33(vec3(v,3.1));vec2 d=uv-c,p=vec2(dot(M.xy,d),dot(M.zw,d))*is+h.xy,x=vec2(dot(M.xy,ux),dot(M.zw,ux))*is,y=vec2(dot(M.xy,uy),dot(M.zw,uy))*is;
  vec4 f=vec4(0);if(z.r>.01){vec4 a=textureGrad(tFine,vec3(p,0),x,y);a.xy=a.xy*2.-1.;f+=z.r*vec4(a.xy,a.z-.044,a.w-dot(a.xy,a.xy));}if(z.r<.99){vec4 a=textureGrad(tFine,vec3(p+h.yz,1),x,y);a.xy=a.xy*2.-1.;f+=(1.-z.r)*vec4(a.xy,a.z-.034,a.w-dot(a.xy,a.xy));}
  g+=wi*k*st*1e-3*(f.x*(M.x*gu+M.y*gv)+f.y*(M.z*gu+M.w*gv));o+=wi*vec3(f.z*st,max(f.w,0.)*st*st,z.r);}return o;}
/* the net of fine lines alone, in two sizes, for hands and body: xy slope along u and v, z how dark, w hidden variance */
vec4 net(vec2 q,vec2 x,vec2 y){const mat2 R=mat2(.788,.616,-.616,.788);vec4 a=textureGrad(tFine,vec3(q.x,-q.y,1),vec2(x.x,-x.y),vec2(y.x,-y.y));vec2 p=R*q*.43,X=R*x*.43,Y=R*y*.43;vec4 b=textureGrad(tFine,vec3(vec2(p.x,-p.y)+.37,1),vec2(X.x,-X.y),vec2(Y.x,-Y.y));
 vec2 s=(a.xy*2.-1.)*vec2(1,-1),t=(b.xy*2.-1.)*vec2(1,-1);return vec4(s*.62+(t*R)*.62,a.z+b.z-.068,.384*(max(a.w-dot(s,s),0.)+max(b.w-dot(t,t),0.)));}
/* light that crosses thin tissue: thickness is read from the shadow map, red travels furthest */
vec3 through(int i,vec3 P,vec3 N,float nz){vec3 q=shadowUV(i,P-N*.0008);if(q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.)return vec3(0);float r=1.6*uLInfo[i].z/uLInfo[i].x;vec3 s=vec3(0);
 for(int k=0;k<4;k++){float a=nz*6.283+float(k)*1.5708;float d=max(0.,q.z-textureLod(tShadow,vec3(q.xy+r*vec2(cos(a),sin(a)),float(i)),0.).r)*uLInfo[i].y*1e3;s+=exp(-d*vec3(.24,.78,1.25));}return s*.25;}
float lobe(float NoH,float NoV,float NoL,float a){return D_GGX(NoH,a)*V_Smith(NoV,NoL,a);}
/* soft uneven spots on a jittered grid: returns coverage, fades to its average when cells get smaller than pixels */
float spots(vec2 q,float amount,float fw){q+=.17*vec2(sin(q.y*5.1+q.x*1.3),sin(q.x*4.7-q.y*1.7));vec2 c=floor(q),f=q-c;float s=0.;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(i,j);vec3 h=hash33(vec3(c+o,7.3));if(h.z>amount)continue;float k=fract(h.z*37.7),r=.14+.34*k*k;vec2 d=o+.5+(h.xy-.5)*.8-f;d*=mat2(.8+.4*h.x,.3*h.y-.15,.3*h.y-.15,1.2-.4*h.x);s=max(s,(1.-smoothstep(r*.2,r*1.15+fw*.5,length(d)))*(.25+.75*fract(h.z*91.3)));}
 return mix(s,amount*.12,smoothstep(.45,1.1,fw));}
/* the brows are painted into the picture; in the build-up they stay away until brow hair grows (0 to .26 of uLayB.y) */
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*saturate(dot(p-a,d)/dot(d,d)));}
vec3 noBrows(vec3 c,vec2 t){vec2 m=vec2(.5-abs(t.x-.5),t.y);float d=min(seg(m,vec2(.470,.342),vec2(.425,.317)),seg(m,vec2(.425,.317),vec2(.366,.333))),k=(1.-smoothstep(.014,.030,d))*smoothstep(.26,.04,uLayB.y);
 return k>0.?mix(c,textureLod(tAlb,t-vec2(0,.052),5.).rgb,k):c;}
/* ---- the smallest cells of skin, after "Nobody" by Ediz Ege Mercan (MIT, kubbe.wgsl, see docs/CREDITS.md): round domes half a millimetre wide that touch, with grooves between them and here and there a pore, cut out of a pattern in space (mm of the resting head), so no unwrapping can stretch them. Light gathers on the tops, brown and red in the grooves */
vec4 gnoise(vec3 p){vec3 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);vec3 g[8];float v[8];for(int n=0;n<8;n++){vec3 c=vec3(n&1,(n>>1)&1,n>>2);g[n]=hash33(i+c+.5)*2.-1.;v[n]=dot(g[n],f-c);}
 vec4 a=mix(vec4(v[0],g[0]),vec4(v[1],g[1]),u.x),b=mix(vec4(v[2],g[2]),vec4(v[3],g[3]),u.x),c=mix(vec4(v[4],g[4]),vec4(v[5],g[5]),u.x),d=mix(vec4(v[6],g[6]),vec4(v[7],g[7]),u.x);vec4 e=mix(a,b,u.y),h=mix(c,d,u.y),o=mix(e,h,u.z);
 o.yzw+=du*vec3(mix(mix(v[1]-v[0],v[3]-v[2],u.y),mix(v[5]-v[4],v[7]-v[6],u.y),u.z),mix(b.x-a.x,d.x-c.x,u.z),h.x-e.x);return 1.15*o;}
/* X: place in mm, fp: mm per pixel, tall: height of the domes in mm. G: slope in space. Returns x how deep in a groove, y pore, z how much it shines (1 = as usual), w lighter or darker than its neighbours */
vec4 cells(vec3 X,float fp,float tall,out vec3 G){const float S=.54,K=5.5;float near=smoothstep(1.2,3.2,log2(S/fp));vec4 w=gnoise(X/1.9),q=gnoise(X/1.9+31.7);float ac=mix(.55,1.,near)*(1.-smoothstep(.45,.95,fp));G=2.6*ac*tall*w.yzw/1.9;vec4 o=vec4(0,0,1.+.8*w.x*ac,q.x*ac);if(near<.01)return o;
 float n2=gnoise(X/.75+7.3).x,deep=clamp(.9+2.*n2+1.2*q.x,0.,1.9);X+=.40*sin(.85*X.zxy+1.1*sin(.6*X.yzx))+.10*sin(X.yzx*4.1+1.7*X.zxy)+.03*sin(X.zxy*13.1+5.3*X.yzx+3.*n2);
 vec3 x=X/S,i=floor(x),f=x-i;float d1=9.,sw=1e-9,sz=0.;vec3 sg=vec3(0),q1=vec3(0),z1=vec3(0);
 for(int n=0;n<27;n++){int m=(n+13)%27;vec3 c=vec3(m%3,m/3%3,m/9)-1.,gap=max(vec3(0),max(c+.08-f,f-c-.92));if(dot(gap,gap)>d1+.85)continue;vec3 r=hash33(i+c+.25),v=c+.08+.84*r-f,z=fract(r.yzx*61.7+r.zxy*17.3);float l=dot(v,v),e=exp(-K*(l-.55*z.x));sw+=e;sg+=e*v;sz+=e*z.z;if(l<d1){d1=l;q1=v;z1=z;}}
 float h=1.+2.2*log(sw)/K,m=sqrt(d1)*S,A=near*1.25*tall*deep;sz/=sw;G+=A*4.4*sg/sw/S;float dip=smoothstep(0.,1.,(.62+.22*q.x-h)/.6)*(.4+.6*deep),ro=.075*(.7+.8*z1.z),r2=ro*ro+.12*fp*fp,po=step(z1.y,.16)*exp(-m*m/r2)*ro/sqrt(r2);
 G+=near*.2*ro*2.*m/r2*po*(-q1*S/max(m,1e-4));{float fine_=smoothstep(2.9,3.75,log2(S/fp));vec4 t=fine_>.001?gnoise(X/.16):vec4(0);G+=fine_*.0115*(.5+.5*deep)/.16*t.yzw;}
 return vec4(dip*near,po*near,mix(o.z,(.5+.6*pow(clamp(h,0.,1.3),1.5))*(.4+1.2*sz)*(1.-.8*po)*1.25,near*.55),mix(o.w,.65*n2+.42*q.x+.56*(sz-.5),near));}
void surface(inout Out o){
 vec3 P=vP,Ng=normalize(vN);if(uLayA.x>8.&&uLayA.y>8.){clay(o,Ng,P,vec3(.42));return;}
 /* the two cords from behind the ears to the pit of the throat, the windpipe between them and the hollow where they meet: lean necks show them, the body's own neck is a smooth tube */
 float groove=0.;if(uCords>0.&&uLipX.y>uLipX.x&&vRest.y<uLipO.y&&vRest.y>uLipO.y-.16&&abs(vRest.x)<.09){float sx=vRest.x<0.?-1.:1.;vec2 m=vec2(abs(vRest.x),vRest.y-uLipO.y+.118)*1e3,u=normalize(vec2(11.,78.)),v=vec2(u.y,-u.x),q=m-vec2(27.,0.);float a=dot(q,u),d=dot(q,v),on=smoothstep(-6.,10.,a)*smoothstep(95.,62.,a),w=7.+.04*max(a,0.),h=3.6*exp(-sq(d/w))*on;groove=((.14+.22*smoothstep(10.,60.,a))*exp(-sq((d+1.35*w)/w))+.12*exp(-sq((d-1.6*w)/w)))*on*min(uCords,1.5);
  vec2 g=v*(-2.*d/sq(w))*h;vec2 k=(m+vec2(0.,4.))/vec2(10.,9.);g+=2.6*exp(-dot(k,k))*2.*k/vec2(10.,9.);float t=1.1*exp(-sq(m.x/10.))*smoothstep(6.,26.,m.y)*smoothstep(90.,60.,m.y);g.x-=2.*m.x/100.*t;
  vec3 G=mat3(uHeadM)*vec3(g.x*sx,g.y,0.)*uCords*smoothstep(-.1,.4,dot(Ng,mat3(uHeadM)[2]));Ng=normalize(Ng-G+Ng*dot(G,Ng));}
 bool head=uPart==0;float relOn=layer(uLayA.x,P),skinOn=layer(uLayA.y,P);
 vec3 toV=uCam.xyz-P,V=normalize(toV);float nz=ign(gl_FragCoord.xy,uTime.z);
 /* gradients of the texture coordinates on the surface (1/m), from screen derivatives */
 vec3 px=dFdx(P),py=dFdy(P),r1=cross(py,Ng),r2=cross(Ng,px);float det=dot(px,r1);det=abs(det)<1e-18?1e-18:det;vec2 ux=dFdx(vUV),uy=dFdy(vUV);vec3 nx=dFdx(Ng),ny=dFdy(Ng);
 vec3 gu=(r1*ux.x+r2*uy.x)/det,gv=(r1*ux.y+r2*uy.y)/det;float lu=length(gu),lv=length(gv),mx=head?5.:1.6;gu*=min(1.,mx/max(lu,1e-6));gv*=min(1.,mx/max(lv,1e-6));lu=min(lu,mx);lv=min(lv,mx);vec3 du=gu/max(lu,1e-6),dv=gv/max(lv,1e-6);
 vec4 D=head?texture(tDet,TUV(vUV)):vec4(0,0,0,0),B=head?vec4(.5,0,0,1):texture(tBody,TUV(vUV));
 vec4 M1=head?texture(tM1,TUV(vUV)):vec4(0,0,0,B.a),M2=head?texture(tM2,TUV(vUV)):vec4(0);
 /* neck seam: both meshes know their distance to it and the head UV they would have there */
 float ang=atan(vA.y,vA.x+1e-5)/6.2831853;ang=ang<0.?ang+1.:ang;vec2 aD=vec2(dFdx(ang),dFdy(ang));aD-=floor(aD+.5);float rimD=vA.z*.2,su=.0104+.9802*ang;vec2 dD=vec2(dFdx(rimD),dFdy(rimD));
 float lips=M1.r,sock=vA.w,socket=vB.x,inner=max(vB.z*lips,sock),wetLid=M2.r,lid=M2.g;
 float oil=M1.g,skinny=(1.-lips)*(1.-sock)*(1.-socket),nail=0.,nailBy=0.,nailR=9.,nailW=0.;vec2 nq=vec2(0);int nk=-1;
 if(!head&&abs(vRest.x)>.18&&vRest.y<.9){vec2 q=vec2(.75+abs(vUV.x-.75),vUV.y);for(int k=0;k<5;k++)if(length(q-vec2(PLACE[k*14],PLACE[k*14+1]))<.0125)nk=k;if(nk>=0){nq=placeAt(nk,q);nailR=nailRim(nq);nailW=.5*length(vec2(length(ux),length(uy)))*240.;nail=smoothstep(1.02+nailW*.5,.97-nailW*.5,nailR);nailBy=smoothstep(1.7,1.4,nailR);}}
 float palm=smoothstep(.04,.40,B.g)*(1.-nailBy),fold=0.,joint=0.,mmW=.5*length(vec2(length(ux),length(uy)))*1e3;int jk=-1;vec2 jq=vec2(0);
 if(!head&&abs(vRest.x)>.18&&vRest.y<.9){float n=.014;vec2 q=vec2(.75+abs(vUV.x-.75),vUV.y);for(int k=5;k<15;k++){float d=length(q-vec2(PLACE[k*14],PLACE[k*14+1]));if(d<n){n=d;jk=k;}}if(jk>=0){jq=placeAt(jk,q);joint=exp(-sq(jq.x*2.))*smoothstep(1.1,.4,abs(jq.y))*(1.-nailBy);}}
 float pit=head?smoothstep(.72,.42,M1.a)*step(abs(vUV.x-.5),.045)*step(abs(vUV.y-.5286),.024):0.; /* inside the nostrils */
 /* ---- relief ---- */
 float reach=head?smoothstep(.0,.03,rimD):0.;float crown=vRest.y+.5*max(.1-vRest.z,0.),bare=head?.6*smoothstep(1.612,1.64,crown)+.4*smoothstep(1.655,1.70,crown):0.;float nape=head?smoothstep(.66,.71,1.-vUV.y):smoothstep(.16,.05,rimD),flat_=reach*(1.-.65*bare)*(1.-.75*nape);vec2 hs=D.xy*uS1.y*flat_;float cav=D.z*uS1.y*flat_,var=max(D.a-dot(D.xy,D.xy),0.)*uS1.y*uS1.y*lu*lv*reach; /* cav in mm; nape: the neck, where a photo has the shadow and the crumbs of a collar and hair, not skin; bare: the forehead a little and the top of the head, where skin is tight and smooth */
 if(!head){vec2 t=1./vec2(textureSize(tBody,0));float l=max(0.,.5*log2(max(dot(ux,ux),dot(uy,uy)))+11.),e=exp2(l);vec2 u=TUV(vUV);float a=textureLod(tBody,u-vec2(t.x*e,0),l).r,b=textureLod(tBody,u+vec2(t.x*e,0),l).r,c=textureLod(tBody,u+vec2(0,t.y*e),l).r,d=textureLod(tBody,u-vec2(0,t.y*e),l).r;float k=smoothstep(.0,.04,rimD)*uS1.y;hs=vec2(b-a,d-c)*.5*.002/(t*e)*k;cav=(B.r-.5)*2.*k;
  if(nailBy>0.){vec2 q=vec2(.75+abs(vUV.x-.75),vUV.y);const float s=1e-4;float h0=nailRise(nq,nailW);vec2 g=vec2(nailRise(placeAt(nk,q+vec2(s,0)),nailW),nailRise(placeAt(nk,q+vec2(0,s)),nailW))-h0;if(vUV.x<.75)g.x=-g.x;hs=mix(hs,g*1e-3/s*uS1.y,nailBy);cav=mix(cav,min(h0,.02)*uS1.y,nailBy);}}
#ifdef PICTURE
 if(!head){float back=smoothstep(.18,.21,abs(vRest.x))*smoothstep(.745,.765,vRest.y)*smoothstep(.87,.84,vRest.y)*(1.-palm);hs*=1.-.4*back;cav*=1.-.4*back;} /* a flat hand is held up in a 3D file, so its tendons stand out less than in one that hangs */
#endif
 if(jk>=0){vec2 q=vec2(.75+abs(vUV.x-.75),vUV.y);const float e=1e-4;float h0=foldRise(jq,jk,mmW);vec2 g=vec2(foldRise(placeAt(jk,q+vec2(e,0)),jk,mmW),foldRise(placeAt(jk,q+vec2(0,e)),jk,mmW))-h0;if(vUV.x<.75)g.x=-g.x;float k=uS1.y*(1.-nailBy)*(1.-palm);hs+=g*1e-3/e*k;h0=min(h0,0.)*k;cav+=h0;fold=saturate(-h0*5.);}
 float bump=0.;
 if(head){vec2 w=(vUV-WIN.xz)/WIN.yw;float s=smoothstep(.44,.56,w.x);float up=smoothstep(.485,.515,w.y);
  vec4 k=vec4(mix(uExprB.z,uExprA.x,up),uExprA.y,mix(uExprA.w,uExprA.z,s)+.35*mix(uExprB.y,uExprB.x,s),mix(uExprB.y,uExprB.x,s)+.35*uExprB.z);k=clamp(k,0.,1.3);k*=k*(1.5-.5*k)*uS1.z;k=max(k,uRest*uS1.z);
  if(dot(k,vec4(1))>.002){float t=1./1024.;float l=max(0.,.5*log2(max(dot(ux/WIN.yw,ux/WIN.yw),dot(uy/WIN.yw,uy/WIN.yw)))+10.),e=t*exp2(l);vec2 u=clamp(vec2(w.x,1.-w.y),0.,1.);vec4 z=vec4(.5);
   vec2 g=vec2(dot(textureLod(tWrk,u+vec2(e,0),l)-textureLod(tWrk,u-vec2(e,0),l),k),dot(textureLod(tWrk,u-vec2(0,e),l)-textureLod(tWrk,u+vec2(0,e),l),k));hs+=g*.5*.0012/(e*WIN.yw);bump=dot(textureLod(tWrk,u,l)-z,k);cav+=bump*.9;}}
 /* ---- fine skin: head UV near and above the seam, body UV below ---- */
 vec2 hq=head?vUV:vec2(su,${RIM_V}-rimD*2.05),hx=head?ux:vec2(aD.x*.9802,-dD.x*2.05),hy=head?uy:vec2(aD.y*.9802,-dD.y*2.05);float bw=head?0.:smoothstep(.015,.05,rimD);
 float mmpp=1e3*length(toV)/uCam.w,far_=smoothstep(.9,1.5,mmpp),lift=mix(1.,2.8,smoothstep(.12,.34,mmpp)); /* mm of skin per pixel. A pixel of the whole face is wider than a pore and takes most of the relief away, the smoothing over several pictures again half of the rest: what is left, groups of pores and cells, is lifted as much. From afar only the roughness remains */
#ifdef PICTURE
 lift=1.; /* a 3D file keeps the true depth */
#define FAR .42 /* but its pictures have .3 to 1 mm to a pixel: furrows finer than that come out as wide and deep as in leather */
#else
#define FAR 1.
#endif
 vec3 gF=vec3(0),fs=vec3(0,.043,0);if(bw<1.&&far_<1.){vec3 a=gu,b=gv;if(!head){a=(r1*hx.x+r2*hy.x)/det;b=(r1*hx.y+r2*hy.y)/det;}fs=mix(fineSkin(hq,hx,hy,a,b,gF),fs,far_);gF*=1.-far_;}
 if(bw>0.){float hand=smoothstep(.18,.21,abs(vRest.x))*(1.-smoothstep(.80,.90,vRest.y)),w3=mix(.35,1.15,hand)*FAR;vec4 m2=net(vUV*104.,ux*104.,uy*104.),m3=net(vUV*39.+.3,ux*39.,uy*39.);m2+=vec4(m3.xy*w3/lift,m3.z*w3,m3.w*w3*w3); /* wider furrows, strongest on the hands; they need no lift */
  float q1=dot(gu,gu),q2=dot(gv,gv),q3=dot(gu,gv),e=sqrt((q1-q2)*(q1-q2)+4.*q3*q3),st=smoothstep(.2,.6,(q1+q2-e)/(q1+q2+e+1e-9))*mix(.55,1.,hand);m2*=vec4(st,st,st,st*st); /* where the unwrapping of the body is stretched, as in the armpits, the net would become streaks */
  gF=mix(gF,(du*m2.x+dv*m2.y)*mix(1.,.6,saturate((lift-1.)/1.8))*mix(1.,FAR,hand),bw);fs=mix(fs,m2.zwy*vec3(.25,1,0),bw);} /* lifted as much as a face, the back of a hand would look like leather */
 /* as strong as this person's own relief is rough around here, so a smooth face stays smooth */
 float own=head?mix(1.,clamp(pow(sqrt(textureLod(tDet,TUV(vUV),6.).a)/.0125,.5),.75,1.4),reach):1.,pore=uS1.x*mix(1.,own*mix(1.,.75,M1.b),reach)*skinny*(1.-nail);
 float calm=mix(1.,pow(max(own/.9,1.),-3.),(1.-bw)*sq(saturate((2.8-lift)/1.8))); /* close up rough skin shows its own relief: with the tiles in full on top of it, it would look like crumpled foil or scales */
 float dent=fs.x*pore*min(own,1.)*sqrt(calm);dent/=1.+2.*max(dent,0.); /* dent: how dark the pores are. Rough skin has deeper ones, not blacker ones */
 vec4 li=vec4(0);if(head&&lips>.01){vec2 w=(vUV-vec2(${LIP[0]},${LIP[1]}))/vec2(${LIP[2]},${LIP[3]}),x=ux/vec2(${LIP[2]},${LIP[3]}),y=uy/vec2(${LIP[2]},${LIP[3]});if(min(min(w.x,w.y),min(1.-w.x,1.-w.y))>0.){li=textureGrad(tLips,TUV(w),vec2(x.x,-x.y),vec2(y.x,-y.y));li.xy=li.xy*2.-1.;li.w=max(li.w-dot(li.xy,li.xy),0.);
  float k=lips*(1.-.8*inner)*mix(.6,1.,uS1.y)*(1.-.45*saturate(.5*(uExprB.x+uExprB.y)));li*=vec4(vec3(k),k*k);}} /* a smile stretches the grooves flat */
 gF=gF*pore*lift*calm+${LIPMM}*(li.x*gu+li.y*gv);vec3 gR=hs.x*gu+hs.y*gv;gR*=min(1.,1.1/max(length(gR),1e-4));
 vec4 cel=vec4(0,0,1,0);float celOn=skinny*(1.-nail)*(1.-palm)*(1.-lid*.7)*(1.-wetLid)*(1.-pit)*(1.-far_)*uCell.x;if(celOn>.01){vec3 cg;vec3 X=vRest*1e3;cel=cells(X,mmpp,.036*uCell.y*mix(1.,.45,oil)*clamp(pore,.6,1.3),cg);float hx_=dot(cg,dFdx(X))*1e-3,hy_=dot(cg,dFdy(X))*1e-3;vec3 c=(r1*hx_+r2*hy_)/det;c*=min(1.,.8/max(length(c),1e-4));gF=gF*(1.-.45*celOn*smoothstep(.23,.08,mmpp))+c*celOn;cel=mix(vec4(0,0,1,0),cel,celOn);}
 vec4 un=(texture(tFine,vec3(hq*vec2(25.3,21.7),2))-.5)*1.3+(texture(tFine,vec3(hq.yx*vec2(41.,43.7)+.37,2))-.5)*1.5;un*=(1.-bw)*(1.-far_); /* unevenness of brown, red and shine */
 oil=saturate(oil+(un.z*.14-dent*.8)*skinny); /* pores do not shine, and the skin between them is not evenly greasy */
 vec3 Ns=normalize(Ng-(gR+gF)*relOn),Nd=normalize(Ng-(gR*.8+gF*.7)*relOn),Nr=normalize(Ng-(gR*.62+gF*.35)*relOn);
 float bv=dot(Ns,V);if(bv<.04)Ns=normalize(Ns+V*(.04-bv));
 float film_=mix(1.6,1.,smoothstep(.12,.45,length(gR)))*skinny+1.-skinny;float up=mix(1.,mix(uCell.w*pow(max(own,1.),-1.5),.55,step(uSky,.9)*(1.-saturate(uTame.w))),skinny); /* the light on skin breaks on relief that its colour hardly shows, so the shine sees it deeper than the shade does; relief that is already rough needs less of it */ vec3 Nn=normalize(Ng-(gR*up+gF)*film_*relOn),Nw=normalize(Ng-(gR*up+gF)*mix(1.,.6,skinny)*relOn);bv=dot(Nn,V);if(bv<.04)Nn=normalize(Nn+V*(.04-bv));bv=dot(Nw,V);if(bv<.04)Nw=normalize(Nw+V*(.04-bv)); /* two lobes, two surfaces: the sharp one is the film of oil that follows every pore, the wide one the scatter of the horny layer, which sees them blurred */
 var=(var+fs.y*.5*pore*pore/max(own*own,1.)+li.w)*relOn+min(.25*(dot(nx,nx)+dot(ny,ny)),.12);
 float cavity=clamp(1.+min(cav,.12)*1.6-dent*.6-li.z*.22,.45,1.1);
 vec3 Nc=normalize(Ng-(gR*1.5+gF*(.4+.4/lift))*relOn);float dq=cavity+li.z*.14,dig=mix(1.,dq*(dq+dent*.45),relOn); /* a sculptor's emphasis: lines have to read without colour. Pores and the grooves of the lips less so, squared they would be black specks and stitches */
 if(uLayA.y>8.){clay(o,Nc,P,vec3(.42)*dig);return;} /* sculpted clay before any colour arrives */
 /* ---- colour ---- */
 vec3 alb,rim=textureLod(tAlb,TUV(vec2(su,.062)),5.).rgb;float edge=head?1.-smoothstep(.0,.05,rimD):1.;
 if(head)alb=mix(uLayB.y<.26?noBrows(texture(tAlb,TUV(vUV)).rgb,TUV(vUV)):texture(tAlb,TUV(vUV)).rgb,rim,1.-smoothstep(.0,.012,rimD));else alb=mix(rim,uMean,smoothstep(.0,.13,rimD)*.9);
 float dark=0.; /* the brows of the photo: they keep their own color */
 if(head){vec3 low=textureLod(tAlb,TUV(vUV),5.3).rgb;float r=luma(alb)/max(luma(low),.004);if(nape>0.)alb=mix(alb,mix(low,rim,.4)*mix(1.,clamp(r,.8,1.15),.3),nape);if(uTame.w>0.)alb*=mix(vec3(1),pow(clamp(alb/max(textureLod(tAlb,TUV(vUV),4.).rgb,.004),.82,1.12),vec3(uTame.w)),skinny*(1.-wetLid)*reach); /* freckles and small marks come out of the photo fainter than they are */ vec2 q=vec2(abs(vUV.x-.5),1.-vUV.y);dark=smoothstep(.9,.7,r)*skinny*smoothstep(.350,.335,q.y);float under=smoothstep(.352,.372,q.y)*smoothstep(.47,.43,q.y)*smoothstep(.20,.16,q.x),line=max(.92*smoothstep(.01,.07,-cav)*smoothstep(1.02,.80,r)*(1.-.4*lid),.9*under*smoothstep(.95,.74,r));alb=mix(alb,low*mix(.92,1.,r),line*skinny*(1.-wetLid)*(1.-pit)*reach);} /* a photo shows a line in the skin dark because light does not get into it; the relief does that here already, and twice would look like a line drawn with a pen. Round the eyes, where lashes and folds of the photo end up beside those of the head, even without relief */
 vec3 p3=vRest;float n1=vnoise(p3*46.),n2=vnoise(p3*vec3(150.,120.,150.)+9.),n3=vnoise(p3*17.+3.);float uneven=mix(.35,.26,edge),plain=uS2.z;
 float mask=1.-uS2.w*.45; /* blood shows less through dark skin */
 float hb=((n1-.5)*.16+(n2-.5)*.13)*max(uneven,plain)+(head?0.:(n3-.5)*.03*smoothstep(.0,.05,rimD)),ml=((n3-.5)*(head?.10:mix(.10,.05,smoothstep(.0,.05,rimD)))+(n2-.5)*.05)*max(uneven,plain);
 hb+=vB.y*(.34*plain+1.0*uS2.y+.12*uS0.y)-.05*plain;
 /* where the photo gave the face its own pores and marks, what is made up here steps back */ float calm_=1.;if(head){vec2 q=vec2(abs(hq.x-.5),1.-hq.y);calm_=1.-.6*smoothstep(.27,.19,q.x)*smoothstep(.20,.28,q.y)*smoothstep(.68,.58,q.y);}
 {float a=1.3*calm_*skinny*mix(.8,1.2,saturate(own-.6));hb+=un.y*.10*a+dent*.35;ml+=un.x*.06*a+dent*.30;hb+=li.z*.28;float r=(cel.x-.18*step(.001,cel.x))*.38+cel.y*.6-cel.w*.45;ml+=r*.55*uCell.z;hb+=r*.75*uCell.z;} /* fine unevenness between the pores, which are darker and browner; grooves of the lips are redder */
 if(head){vec4 rg=texture(tFine,vec3(TUV(vUV),4))*2.-1.;rg*=skinny*(1.-wetLid)*(1.-pit)*reach;float worn=mix(.35,1.25,smoothstep(.7,1.3,own));rg*=mix(calm_,1.,uBlood.z);hb+=rg.x*(.42+uBlood.x)+rg.z*(.21+uBlood.x*.4)*worn+uBlood.y*skinny;ml+=rg.y*.42+rg.w*.09*worn;}
 /* skin is mottled everywhere, as in "Nobody" (deri_renk): patches of 12, 5 and 2 mm with more or less blood and brown. The photo brings its own on the face, the rest of the head, the neck and the body are otherwise one flat colour */
 {vec2 q=vec2(abs(hq.x-.5),1.-hq.y);float shown=head?smoothstep(.30,.20,q.x)*smoothstep(.15,.25,q.y)*smoothstep(.72,.60,q.y):0.,amt=mix(1.,.45,shown)*(head?1.:mix(1.,.6,smoothstep(.0,.05,rimD)))*skinny*(1.-wetLid)*(1.-palm)*(1.-nail)*(1.-far_*.5),m1=vnoise(p3*84.+1.7),m2=vnoise(p3*210.+4.3),m3=vnoise(p3*520.+8.1),m4=vnoise(p3*130.+13.),m5=vnoise(p3*340.+21.);
  hb+=((m1-.5)*.62+(m2-.5)*.46+(m3-.5)*.34)*amt*uMott.x;ml+=((m4-.5)*.34+(m5-.5)*.30+max(m3*m5-.42,0.)*.6)*amt*uMott.y;}
 {float down=head?nape:smoothstep(1.28,1.42,vRest.y);hb+=down*uBlood.y*1.2-.06*nape;} /* less blood shows in a young neck than in a face; the sun of the years reddens both, down to the collar */
 if(head){hb+=plain*lid*.10;ml+=plain*lid*.10;alb=mix(alb,alb*vec3(.90,.64,.66),lips*plain);}
 else{hb+=B.b*.30;ml+=.05*(1.-smoothstep(1.1,1.3,vRest.y))*smoothstep(.1,.2,rimD);}
 float smile=vUV.x>.5?uExprB.x:uExprB.y,flush=vB.y*smile*.16+clamp(uExprB.z,0.,1.)*vB.y*.10-bump*.5;
 alb=melanin(alb,uS0.x*.9*(1.-.15*lips)+ml*.6+(uS0.x>0.?-B.b*uS0.x*.25:0.));if(palm>.01)alb=melanin(alb,-1.35*uS2.w*palm*mix(1.,smoothstep(-.24,-.04,cav),.5)); /* palms and soles carry little pigment, their creases more */
 alb=blood(alb,(hb+flush+palm*.14)*mask+uS0.y*.16*skinny);alb*=vec3(1.+.07*uS3.x,1.,1.-.16*uS3.x);
 if(uS0.z>0.){float zone=head?skinny*mix(.30,clamp(.25+vB.y*1.1+oil*.35,0.,1.),reach)*(1.-lid*.6):mix(.30,.45*smoothstep(-.2,.6,Ng.z+.5*Ng.y),smoothstep(.0,.1,rimD)),k=uS0.z*zone;vec2 q=hq*vec2(210.,200.);float fw=length(vec2(length(hx),length(hy)))*205.,f=0.;
  if(bw<1.)f=spots(q,.55*k*(.5+n3),fw)+.7*spots(q*.47+31.,.30*k*(.4+n1),fw*.47);if(bw>0.){vec2 b=vUV*vec2(748.,712.);float w=length(vec2(length(ux),length(uy)))*730.;f=mix(f,spots(b,.55*k*(.5+n3),w)+.7*spots(b*.47+31.,.30*k*(.4+n1),w*.47),bw);}alb=melanin(alb,min(f,1.)*.42);}
 if(uInk>.5){vec2 t=((head?vUV*.5+vec2(0,.5):vUV)-uInkBox.xy)*uInkBox.zw,e=min(t,1.-t);vec4 k=texture(tInk,t)*step(0.,min(e.x,e.y))*skinny*(1.-nail)*(1.-wetLid)*(1.-pit); /* not on lips, nails, wet lids and nostrils */
  if(k.a>.002){vec3 veil=pow(min(alb/vec3(.74,.50,.41),1.),vec3(.8));float f=.96-.12*n3*n2;alb=mix(alb,luma(alb)*vec3(.86,1.,1.18),.7*k.a*k.a)*(1.-k.a*f)+k.rgb*k.rgb*veil*f;}} /* tattoos lie under the outer skin, so what lies in it shows on top: its colour, freckles, redness; dark skin lets less of a bright ink through. The little light that comes back from above the ink is cooler than skin. Hair, stubble and their roots come after */
 float shade=0.;if(head&&uS2.x+uStub.w>.005){vec2 z=vec2(0),zp=TUV(vUV);for(int i=0;i<6;i++){float a=float(i)*1.0472+.4;z+=textureLod(tM2,zp+vec2(cos(a),sin(a))*(i%2==0?.022:.011),5.).ba/6.;}shade=smoothstep(.12,.95,z.y+(n1-.5)*.3)*uS2.x+smoothstep(.12,.95,z.x+(n1-.5)*.3)*uStub.w;}if(shade>.005){vec2 q=vUV*vec2(560.,520.);float fw=length(vec2(length(ux),length(uy)))*540.,d=spots(q,.75,fw)*3.;alb=mix(alb,min(uStub.rgb,alb*.55),shade*clamp(.20+.35*n1+.45*d,0.,.9));} /* cut hair just under the surface */
 if(head){if(uS1.w>0.)alb=mix(alb,uLipC*(.55+.45*luma(alb)/max(luma(uLipM),.02))*(1.-.35*uS2.w),lips*uS1.w*.85*(1.-.4*sock));
  alb=mix(alb,blood(uLipM,.22)*mix(.92,.80,uS2.w),smoothstep(.25,1.,inner)*.7*(1.-.4*uS1.w));alb=mix(alb,vec3(.34,.085,.075),sock*.8);
  vec3 flesh=uMean*vec3(.80,.66,.62)+vec3(.075,.040,.036);alb=mix(alb,flesh,max(wetLid*.6,socket*.85));alb=mix(alb,uMean*vec3(.98,.74,.72)+vec3(.05,.03,.03),wetLid*.7);alb=mix(alb,uMean*vec3(.74,.44,.36),pit*.9);}
 else{if(jk>=0)alb=melanin(blood(alb,joint*.16+fold*.45),fold*.22+joint*.22*uS2.w);
 if(nailBy>0.){float w=nailW,b2=nq.y*nq.y; /* the bed shows pink through the plate, on dark skin too; a pale moon at the root; the free edge is nearly white */
  float moon=smoothstep(1.+w,.7-w,length((nq+vec2(1.02,0))/vec2(nk==0?.60:nk==4?.30:.46,.70))),tip=smoothstep(.84-w*.5,.90+w*.5,nailRim(nq*vec2(1.,.86)))*smoothstep(.25,.55,nq.x),lit=mix(.75,1.15,saturate(luma(uMean)/.36));
  vec3 bed=mix(vec3(.80,.385,.315),vec3(.42,.20,.145),uS2.w);bed=mix(bed*lit,alb*1.1,.38);bed*=1.-.10*b2;bed=mix(bed,mix(bed,vec3(.82,.56,.48)*lit,.4),moon);bed=mix(bed,mix(vec3(.84,.68,.56),vec3(.62,.46,.35),uS2.w)*lit,tip*.75);
  float line=exp(-sq((nailR-1.06)/max(.06,w)))*.06/max(.06,w);alb=mix(alb,blood(alb,.35)*.72,line*.8);alb=mix(alb,blood(alb,.12),smoothstep(1.5,1.1,nailR)*(1.-nail));alb=mix(alb,bed,nail);}}
 vec4 root=head&&uUnder>0.?texture(tUnder,TUV(vUV))*vec4(1,1,1,uUnder):vec4(0);if(root.a>.004){alb=mix(alb,luma(alb)*vec3(.98,1.,.98),2.4*root.a*(1.-root.a)*smoothstep(.02,.006,luma(root.rgb)));alb=mix(alb,root.rgb,root.a);} /* half-covered skin is greyed: dark roots lie in it as well as over it */ /* short hair, its roots and their shadow */
 alb=mix(vec3(luma(alb)),alb,mix(uTame.x,1.25,max(lips*.4,dark)))*uTame.y*vec3(1.-.4*uTame.z,1.,1.-uTame.z);alb.b*=1.+(.06*skinny+.19*lips*(1.-.8*uS1.w))*(1.-.7*uS2.w)*mix(.6,1.,step(.9,uSky)); /* blood under fair skin is pink, not orange, and lips are cooler still */ if(uSky<.9)alb.g*=1.+.035*uTame.w*skinny;alb*=mix(1.,cavity,.45);alb=clamp(alb,.002,.92);
 /* ---- surface response ---- */
 float shine=uS0.w,wet=max(wetLid*.9,max(sock,inner*.3));float rough=head?mix(.50,.35,oil):.50;rough=mix(rough,.44,M1.b);rough=mix(rough,.40,lid*.5);rough=mix(rough,mix(.35,.2,uS3.z),lips);rough=mix(rough,.24,wet*.8);rough=mix(rough,.26,nail);rough=mix(rough,.58,root.a*.8);
 rough=clamp(rough-(shine-1.)*.13*skinny*(.55+.45*oil)+(n2-.5)*.05*skinny,.14,.72);
 float matte=skinny*(1.-nail); /* a nail keeps its gloss */ float oily=smoothstep(.1,.9,oil),a_=mix(rough*rough,(.276-(shine-1.)*.06)*(1.+(n2-.5)*.2),matte*(1.-root.a)),a1=sqrt(min(sq(a_+.16*matte)+var,.55)),a2=sqrt(min(sq(a_*mix(.38,(.46-.13*oily),matte))+var*.5,.55)),rA=sqrt(a1),rB=sqrt(a2),mixB=mix(.18+.20*oil+.25*max(lips*.7,wet),mix(.52+.2*oil,.82,oily),matte);float F0=mix(mix(.028,.036,oil),.028*(.8+.4*oil)*1.15*1.7,matte)*mix(1.,1.6,max(uS3.z,.35)*lips);float level=mix(.80,1.,max(oil,max(lips,wet)))*(shine<1.?mix(.35,1.,shine):1.)*cel.z*mix(1.,(1.+.2*uCell.w)*1.35,matte);
 float beads=1.;if(celOn>.01){ /* the film of oil and water is not even: it stands on the ridges and round the pores, so shine breaks up into small wet points with dull skin between them. Each size fades before it gets finer than the picture */
  vec3 X=vRest*1e3;float w1=smoothstep(.75,.3,mmpp),w2=smoothstep(1.6,.7,mmpp),s=(1.-.6*bare)*uFilm.x*gnoise(X/.8).x*w1+(1.-.6*bare)*(uFilm.y*gnoise(X/1.7+9.).x*w2+uFilm.z*gnoise(X/4.5+5.).x);beads=mix(1.,exp(s-.031*(sq(uFilm.x*w1)+sq(uFilm.y*w2)+sq(uFilm.z))),celOn);level*=beads;}
 float NoV=saturate(dot(Ns,V))+1e-3,NoVg=saturate(dot(Ng,V));float NVn=saturate(dot(Nn,V))+1e-3,NVw=saturate(dot(Nw,V))+1e-3;vec2 e1=envBRDF(rA,NVw),e2=envBRDF(rB,NVn);
 float open_=mix(M1.a,1.,vLift*.94),sao=screenAO(gl_FragCoord.xy),ao=min(sao,open_),aoS=min(sao,open_)*mix(1.,cavity,.8);groove*=smoothstep(.0,.6,NoVg);ao*=1.-groove;aoS*=1.-groove;if(head)ao*=1.-.55*sock;
 float roof=0.;if(uLipX.y>uLipX.x&&abs(vRest.x)<.10){vec3 m=(uLipO.xyz-vRest)*1e3;float d=m.y-52.+.006*sq(m.x),k=smoothstep(-3.,9.,d)*smoothstep(8.,26.,m.z+.2*abs(m.x))*(1.-smoothstep(12.,95.,d))*(1.-sock);ao*=1.-(uSky<.9?.46:.2)*k;aoS*=1.-.5*k;roof=uSky<.9?k:0.;} /* the jaw is a roof over the throat: without its shade a face in an evenly lit room runs into the neck */
 float fore=0.,brim=0.;if(head&&uSky<.9){vec2 q=vec2(abs(vUV.x-.5),1.-vUV.y);fore=smoothstep(.41,.30,q.y)*smoothstep(.0,.11,q.x)*skinny;brim=smoothstep(.30,.19,q.y)*skinny;ao*=1.-.12*fore;alb*=mix(vec3(1),vec3(1.01,.985,.86),max(fore,.6*brim));aoS*=1.-.5*fore;} /* hair stands off the head round the forehead and keeps light from the side off its corners: evenly lit they make the forehead look wide and high */
 vec3 chestN=normalize(vec3(0,.55,1)+mat3(uHeadM)[2]),up_=envDiffuse(chestN); /* light on the chest, which comes back up under the chin and jaw */
 vec3 bounce=aoBounce(ao,alb);bounce=mix(bounce,vec3(luma(bounce)),.55*(1.-ao)); /* deep folds stay brown, not orange */float hairA=mix(uSky<.9&&head?.62:.35,1.,hairAmbient(P,Ng));
 float thin=M1.b*(1.-.55*uS2.w)*(1.-pit);float soft=mix(1.,.6,uS2.w)*(1.-.5*wet)*min(uS3.w,1.5);vec3 scat=vec3(.11,.085,.075)*soft; /* light bends a little round the edge of shade, red hardly further: the blur over the skin (SSS) lets it spread already */
 vec3 dif=(envDiffuse(normalize(Nr+vW.xyz*.45))*vec3(1,0,0)+envDiffuse(normalize(Nd+vW.xyz*.45))*vec3(0,1,1))*bounce*hairA,spc=vec3(0),fz=vec3(0);dif+=envDiffuse(-Ng)*thin*(uSky<.9?.55:1.)*vec3(.30,.05,.02)*min(ao*1.2,1.)*hairA;
 float rimF=sq(1.-NoVg)*(1.-NoVg)*skinny*(1.-lid)*uS3.y;float sh[4];for(int i=0;i<4;i++)sh[i]=1.;
 bool room=uSky<.9;vec3 Nl=room?normalize(mix(Nn,Nw,.8*skinny)):Nn;float NVl=saturate(dot(Nl,V))+1e-3,film=room?mix(1.,mix(1.15,1.,saturate(uTame.w)),skinny):1.; /* one lamp in a bright room would light a white speck on every ridge of the skin; oil fills the finest of them, so its shine runs together, more on a weathered face than on a fair young one */
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz,E=uLCol[i].rgb*(1.-.12*roof)*(1.-.6*groove)*(1.-.12*brim)*(1.-.72*fore*smoothstep(-.2,.35,dot(L,mat3(uHeadM)[0])*sign(vUV.x-.5)));float ng=dot(Ng,L),nd=dot(Nd,L),nr=dot(Nr,L),wide=uLDir[i].w/sqrt(1.+sq(uLDir[i].w));float hs_=1.;
  if(ng>-.22-wide||thin>.02)hs_=mix(1.,hairShadow(P,L,nz,.0015),mix(.6,1.,step(.9,uSky)));if(ng>-.22-wide){sh[i]=shadow(i,P+Ng*.0010*(1.-saturate(ng)),Ng,nz,.0006)*hs_;}else sh[i]=0.;
  vec3 w=vec3(.95,1.,1.)*area((vec3(nr,nd,nd)+scat)/(1.+scat),max(wide,.02))/(1.+scat),s3=vec3(mix(sh[i],sqrt(sh[i]),.08*soft),sh[i],mix(sh[i],sh[i]*sh[i],.03*soft)); /* only a trace of red at the edge of a shadow */dif+=E/PI*w*s3*mix(1.,cavity,.5);
  if(thin>.02)dif+=E/PI*through(i,P,Ng,nz)*thin*saturate(.25-ng*.9)*1.5*hs_;
  if(uLCol[i].w>.5&&sh[i]>0.){vec3 H=normalize(L+V);float F=F_Schlick(F0,saturate(dot(V,H))),sa=sq(uLDir[i].w*.5),lw=saturate(dot(Nw,L)),ln=saturate(dot(Nl,L));spc+=E*sh[i]*F*level*film*((1.-mixB)*lw*lobe(saturate(dot(Nw,H)),NVw,lw,min(1.,sqrt(a1*a1+sa)))+mixB*ln*lobe(saturate(dot(Nl,H)),NVl,ln,min(1.,sqrt(a2*a2+sa))));}
  fz+=E/PI*sh[i]*saturate(ng*.75+.25);up_+=E/PI*saturate(dot(chestN,L));}
 if(head)dif+=up_*mix(uMean,vec3(luma(uMean)),.85)*vec3(.94,1.,1.08)*.60*(1.-open_)*smoothstep(.15,-.65,Ng.y)*(1.-pit)*(1.-sock)*smoothstep(1.60,1.53,vRest.y);
 {float neck=smoothstep(1.33,1.39,vRest.y)*smoothstep(1.54,1.46,vRest.y);if(neck>0.)dif+=up_*mix(uMean,vec3(luma(uMean)),.75)*(.22+.58*(1.-hairA))*(1.-.08*roof)*neck*saturate(.6-.6*Ng.y)*smoothstep(-.7,.2,dot(Ng,mat3(uHeadM)[2]))*(1.-sock);} /* chest and collar light the neck from the front; most of it counts below a beard, which is no lid: light also comes through and round it */
 vec3 R=reflect(-V,Ns);float hz=saturate(1.+1.4*dot(R,Ng));hz*=hz*sq(saturate(vW.w+dot(vW.xyz,R)));
 if(head&&uS2.z<1.&&uLipX.y>uLipX.x&&abs(vRest.x)<.07){ /* seen from the side, the rim of the cheek mirrors what is behind it: that is the nose and the lips, not the bright room. Where the ray meets the middle of the head, is it inside the profile? */
  vec3 r=R*mat3(uHeadM);float t=-vRest.x/(abs(r.x)>1e-3?r.x:1e-3);vec2 q=vRest.yz+r.yz*t-uLipO.yz;float n=(q.x-.033)/.020,in_=step(0.,t)*smoothstep(.003,.010,abs(vRest.x))*smoothstep(.10,.07,t)*smoothstep(.045,-.004,q.y+.010-.021*exp(-n*n))*smoothstep(-.06,-.03,vRest.y-uLipO.y)*smoothstep(-.07,-.05,vRest.z-uLipO.z)*(1.-uS2.z);hz*=1.-.92*in_;fz*=1.-.7*in_;}vec3 Nq=normalize(mix(Ns,Nn,.25)),S1=envSpecular(reflect(-V,normalize(mix(Ns,Nw,.25))),rA)*(F0*e1.x+e1.y),S2=envSpecular(reflect(-V,Nq),mix(rB,1.,.3))*(F0*e2.x+e2.y); /* a room shines from all sides: on the deep relief that breaks the light of a lamp it would lie like dust */
 spc+=mix(S1*mix(1.,uSky,skinny),S2*mix(1.,uSky<1.?mix(.8,1.35,smoothstep(.3,.75,NoVg))*(1.+uTame.w*.35):1.,skinny),mixB)*level*mix(1.,1./beads,.8)/mix(1.,1.+.2*uCell.w,matte)*specOcc(NoVg,aoS,rA)*specShadow(R,rA,sh)*hz*mix(hairA,1.,.3)*(sock>.01?mix(1.,open_,sock):1.);
 fz+=envDiffuse(normalize(Ng+V*.3+vW.xyz*.6))*ao*hairA;spc+=fz*rimF*.11*mix(vec3(1),alb/max(luma(alb),.02),.45)*mix(.05,1.,sqrt(luma(alb)));
 if(head&&uUnder>0.){float fair=smoothstep(.012,.035,luma(root.rgb));dif*=mix(vec3(1),pow(max(root.rgb,1e-4)/max(root.r,1e-3),vec3(.42)),fair*saturate((1.-hairA)*3.5));spc*=1.-.7*fair*root.a;} /* light that reaches the skin through red or blond hair has taken its colour: between copper roots the skin is orange, not grey */
 dif*=(1.-(F0*e1.x+e1.y)*level)*(1.-.68*pit);spc*=(1.-.9*pit)*mix(1.,.4+2.*smoothstep(.5,.78,vnoise(p3*1100.)),wetLid);
 if(sock>.01&&uLipX.y>uLipX.x){mat3 Rh=mat3(uHeadM);vec3 m=(vRest-uLipO.xyz)*1e3,Nh=Ng*Rh,Z=normalize(vec3(m.x*.6,0.,lipAt(m.x).z+3.)-m),Fr=envDiffuse(Rh*vec3(0,0,1));float sky=lipSky(m);vec3 In=envDiffuse(Rh*Z)*sky*(.3+.7*saturate(dot(Nh,Z)));
  for(int i=0;i<lightCount();i++){vec3 l=uLDir[i].xyz*Rh;In+=uLCol[i].rgb*(saturate(dot(Nh,l)*.85+.15)*lipVis(m,l,uLDir[i].w)*sh[i]/PI);Fr+=uLCol[i].rgb*(saturate(l.z)/PI);}
  dif=mix(dif,In+Fr*vec3(.17,.062,.052)*(.4+.6*sky),sock);} /* mouth lining: light through the lips plus a little that bounced around inside */
 float sss=mix(1.,.55,lips)*mix(1.,.6,lid)*mix(1.,.7,thin)*(1.-.6*nail)*(1.-.4*wet);
 if(skinOn>=1.){o.diffuse=dif;o.sss=sss;o.specular=spc;o.albedo=alb;}
 else{clay(o,Nc,P,vec3(.42)*dig);o.specular=mix(o.specular,spc,skinOn);o.diffuse=dif*skinOn;o.albedo=mix(o.albedo,alb,step(1e-4,skinOn));o.sss=sss*step(.5,skinOn);}
 o.N=Ns;o.rough=mix(rA,rB,mixB);o.open=open_*mix(1.,cavity,.5);
#ifdef PICTURE
 /* a 3D file: the lips are closed while it is painted, so the lining of the mouth gets the light of a half open one */
 if(sock>.01&&uLipX.y>uLipX.x){float s=halfOpen((vRest-uLipO.xyz)*1e3);o.albedo*=mix(vec3(1),.65*s+vec3(.17,.062,.052)*(.4+.6*s),sock);o.open=mix(o.open,mix(.5,1.,s),sock);o.rough=mix(o.rough,.7,sock);}
#endif
}`;

/* Quad edges as screen-space ribbons: hidden by the depth prepass, darkens what the surface pass wrote. */
const VS_WIRE = `layout(location=0) in uvec2 aEdge;uniform float uWide;out float vD,vL;out vec3 vP;
void main(){vec3 A=geoPos(aEdge.x),B=geoPos(aEdge.y);vP=(gl_VertexID&1)==0?A:B;float l=length(A-B);float da=distance(uCam.xyz,A);A+=normalize(uCam.xyz-A)*(.0005+da*.0004)+geoNrm(aEdge.x)*.0001;B+=normalize(uCam.xyz-B)*(.0005+da*.0004)+geoNrm(aEdge.y)*.0001;
 vec4 a=uVP*vec4(A,1),b=uVP*vec4(B,1);vec2 h=uRes.xy*.5,d=b.xy/b.w*h-a.xy/a.w*h;d=length(d)>1e-3?normalize(d):vec2(1,0);float s=(gl_VertexID>>1)==0?-1.:1.,r=uWide*.5+1.;vD=s*r;vL=l*uCam.w/da;vec4 p=(gl_VertexID&1)==0?a:b;p.xy+=vec2(-d.y,d.x)*s*r/h*p.w;gl_Position=p;}`;
const FS_WIRE = `in float vD,vL;in vec3 vP;uniform float uWide;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){float a=saturate(uWide*.5+.5-abs(vD))*uLayB.x*mix(.35,1.,saturate(vL/7.))*(uLayA.x>-5.?1.-layer(uLayA.x,vP):1.);o0=o1=vec4(0,0,0,a*.86);}`;

/** Makes the two textures of the fine skin from the three pictures, which are not needed after that. */
function fineTextures(gl, fine, lines, lips) {
  const p = new Program(gl, 'skin fine', FULL_VS, FS_FINE), fb = gl.createFramebuffer(), make = (target, w, h, n) => { const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(target, tex); n ? gl.texStorage3D(target, 10, gl.RGBA8, w, h, n) : gl.texStorage2D(target, 11, gl.RGBA8, w, h); return { tex, target, w, h }; }, tFine = make(gl.TEXTURE_2D_ARRAY, FINE, FINE, 5), tLips = make(gl.TEXTURE_2D, lips.w, lips.h);
  [fine, fine, fine, lines, lips, fine].forEach((tIn, n) => { const i = n === 5 ? 4 : n === 4 ? 9 : n; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); i < 5 ? gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tFine.tex, 0, i) : gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tLips.tex, 0); fullscreen(gl, p, { fb, w: i < 5 ? FINE : lips.w, h: i < 5 ? FINE : lips.h }, { tIn, uLayer: n }); });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteProgram(p.p); for (const t of [fine, lines, lips]) freeTex(gl, t); sampling(gl, tFine, { filter: 'mip', wrap: 'repeat', aniso: 4 }); sampling(gl, tLips, { filter: 'mip', aniso: 4 }); return { tFine, tLips };
}

export async function create(engine) {
  const gl = engine.gl, H = engine.human, url = engine.base + 'tex/skin_'; engine.addDefaults({ skin: DEF });
  const [verts, m1, m2, wrk, body, ...F] = await Promise.all([imageTexture(gl, url + 'verts.png', { filter: 'nearest', aniso: 0 }), imageTexture(gl, url + 'masks.png', { aniso: 2 }), imageTexture(gl, url + 'masks2.png', { aniso: 2 }), imageTexture(gl, url + 'wrinkles.png', { aniso: 0 }), imageTexture(gl, url + 'body.png', { aniso: 2 }), ...['fine.webp', 'lines.png', 'lips.webp'].map(n => imageTexture(gl, url + n, { filter: 'nearest', aniso: 0 }))]);
  const flat = { alb: solid(gl, [196, 150, 126, 255]), rel: solid(gl, [128, 128, 128, 255]) }, none = solid(gl, [0, 0, 0, 0]), T = { tVerts: verts, ...fineTextures(gl, ...F), tM1: m1, tM2: m2, tWrk: wrk, tBody: body, tAlb: flat.alb, tDet: null, tUnder: none, tInk: none, uInk: 0, uInkBox: [0, 0, 1, 1] }, ink = createInk(engine);
  const pDetail = new Program(gl, 'skin detail', FULL_VS, FS_DETAIL), pProbe = new Program(gl, 'skin probe', FULL_VS, FS_PROBE), probe = target(gl, 16, 1, ['RGBA32F']); let det = null, pRough = null, pOwn = null, own = null;
  const look = { mean: [.5, .3, .22], mottled: .42, wave: [.12, .1, .05, .03], film: [1.1, 1.4, 1.2], lines: [.2, .2, .35, .3], blood: [.12, .04, .45], tame: [1, 1, 0], calm: 0, lip: [.4, .18, .16], plain: 0, melanin: .2 };
  /** Turns a relief picture into slopes with a mip chain. */
  const detail = (rel, folds) => { const n = Math.min(rel.w > 1 ? rel.w : 4, 2048); if (!det || det.w !== n) { freeTarget(gl, det); det = target(gl, n, n, ['RGBA16F']); } fullscreen(gl, pDetail, det, { tIn: rel, uGain: self.lineGain, uFold: folds ? self.foldGain : 0, uWave: look.wave }); const t = det.tex[0]; sampling(gl, t, { filter: 'mip', aniso: 4 }); T.tDet = t; };
  /** How much relief may be added that no photo shows: less where their own relief already has it, and never more for their age. Skin of 53 can be smooth, and bumps invented for it look like bark under a single lamp. */
  const roughOf = rel => { const was = look.wave; look.wave = [0, 0, 0, 0]; detail(rel); look.wave = was; pRough ||= new Program(gl, 'skin rough', FULL_VS, FS_ROUGH); fullscreen(gl, pRough, probe, { tDet: T.tDet }); const d = new Float32Array(4); gl.bindFramebuffer(gl.FRAMEBUFFER, probe.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); look.own = d[0]; return clamp(ROUGH / Math.max(d[0], 1e-4), .3, 1); };
  /** The person's own smile lines, if the photo showed any. */
  const smileLines = rel => {
    T.tWrk = wrk; if (!rel) return; const read = () => { fullscreen(gl, pOwn, probe, { tIn: rel, tWrk: wrk, uGain: 1, uHas: -1 }); const d = new Float32Array(4); gl.bindFramebuffer(gl.FRAMEBUFFER, probe.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return d[0]; };
    pOwn ||= new Program(gl, 'skin smile lines', FULL_VS, FS_OWN); const has = Math.max(0, Math.min(1, (read() - .008) / .02)); self.smileLines = has; if (!has) return; own ||= target(gl, 1024, 1024, ['RGBA16F']); fullscreen(gl, pOwn, own, { tIn: rel, tWrk: wrk, uGain: self.foldGain, uHas: has }); sampling(gl, own.tex[0], { filter: 'mip' }); T.tWrk = own.tex[0];
  };
  const probeSkin = alb => {
    fullscreen(gl, pProbe, probe, { tIn: alb }); const d = new Float32Array(64); gl.bindFramebuffer(gl.FRAMEBUFFER, probe.fb); gl.readPixels(0, 0, 16, 1, gl.RGBA, gl.FLOAT, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const avg = (a, b) => [0, 1, 2].map(k => { let s = 0; for (let i = a; i < b; i++) s += d[i * 4 + k]; s /= b - a; return s > .001 ? Math.min(s, 1) : .001; }), lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; const face = avg(4, 8), lip = avg(0, 4), rim = avg(8, 16);
    const dif = Math.abs(Math.log(lum(lip) / lum(face))) + 2 * Math.abs(Math.log((lip[0] / lip[1]) / (face[0] / face[1]))); look.plain = Math.max(0, Math.min(1, 1 - (dif - .04) / .14)); look.mean = look.plain > .5 ? rim.map((x, k) => .65 * x + .35 * face[k]) : rim; /* the baker ends the neck in one even tone: the body takes over exactly that */ look.lip = look.plain > .5 ? face.map((x, k) => x * [.90, .64, .66][k]) : lip; look.base = engine.skinTone = lum(face);
  };
  const P = () => engine.params.skin; const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  /** How far each upper arm has left the side it hung at, up to 1 at 20 degrees. Not less than about half: bare armpits show how coarse that shade is. Asked only when a top without sleeves shows them. */
  const lift = H => ['left', 'right'].map(s => { const i = H.jointIndex, a = i[s + '_arm'], b = i[s + '_elbow'], d = [0, 1, 2].map(k => H.joints[b * 3 + k] - H.joints[a * 3 + k]), turn = M => [0, 1, 2].map(k => M[k] * d[0] + M[4 + k] * d[1] + M[8 + k] * d[2]), u = turn(H.J[a]), v = turn(H.J[i.spine_3]), c = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), t = clamp((Math.acos(clamp(c, -1, 1)) - .05) / .3, 0, 1); return .45 + .55 * t * t * (3 - 2 * t); });
  const uniforms = (e, pass) => {
    if (pass !== 'SHADE') return {}; const s = P(), under = e.hair?.under; T.tUnder = under?.tex || none; const lum = clamp(look.base * Math.exp(-1.4 * s.tone * .9), .01, .9); look.melanin = clamp((-Math.log(lum) - .9) / 2.0, 0, 1);
    const arm = e.human.jointIndex.left_arm * 3 + 1; /* the shoulder says how much higher the armpits of this person are than those of the template */
    const even = engine.env.cur?.meta.even ?? 1; return { ...T, uRest: look.lines, uBlood: [look.blood[0] * even, (even < 1 ? Math.min(look.blood[1], .1 + .35 * look.blood[1]) * 1.15 : look.blood[1]) /* daylight from all sides shows less difference between ruddy and pale */, look.blood[2]], uSky: (engine.env.cur?.meta.sky ?? 1) * (1 - (1 - even) * look.calm) /* the milky veil of a bright room on fair, even skin */, uTame: [look.tame[0] * (1 - .44 * (1 - even) * look.calm + .3 * (1 - even) * (1 - look.calm) * (1 + .4 * look.melanin)) /* the grade of a room pales every colour, and brown and weathered skin would turn grey */, look.tame[1] * (1 + .12 * (1 - even) * look.calm), look.tame[2], .95 * look.calm] /* light from all sides goes through fair skin again and again and comes out redder than any photo of it */, uFilm: look.film.map(v => v * (even + .5 * (1 - even) * look.calm)), uTall: e.human.templateJoints[arm] / e.human.joints[arm], uLift: e.clothes?.worn.some(g => g.def.sleeveless) ? e.clothes.still ? [1, 1] /* a 3D file: its arms may go anywhere */ : lift(e.human) : [0, 0], ...(engine.eyes?.mouth?.lipUniforms() || {}), uCell: [1, look.tall, look.celled, look.rough], uMott: [look.mottled, look.mottled], uS0: [s.tone, s.redness, s.freckles, s.shine], uS1: [s.pores * (1 - .3 * look.calm), s.relief * (1 - .55 * look.calm) * (.5 + .5 * even) * (1 + (1 - even) * look.calm), s.wrinkles, s.lipTint], uS2: [s.stubble, s.blush, look.plain, look.melanin], uS3: [s.warmth, s.fuzz, s.lipGloss, s.softness * (1 - .7 * (1 - even) * look.calm)], uLipC: hexLinear(s.lipColor), uCords: s.cords, uStub: [...hexLinear(s.stubbleColor), s.scalp * Math.min(1, engine.params.layers.hair)], uMean: look.mean, uLipM: look.lip, uUnder: under?.tex ? 1 : 0 };
  };
  // wireframe: one instance per quad edge; the body only when nothing is worn over it
  const edges = m => { const x = H.a['idx_' + m], g = H.a.rGeo, S = new Set(); for (let i = 0; i < x.length; i += 6) for (const [a, b] of [[0, 1], [1, 2], [4, 5], [5, 0]]) { const p = g[x[i + a]], q = g[x[i + b]]; S.add(p < q ? p * 65536 + q : q * 65536 + p); } const o = new Uint16Array(S.size * 2); let k = 0; for (const e of S) { o[k++] = e / 65536; o[k++] = e % 65536; } return o; };
  let wire, wv, nHead = 0, nAll = 0; // built on first use
  const makeWire = () => {
    wire = new Program(gl, 'skin wire', engine.prefix + VERTEX + VS_WIRE, engine.prefix + FS_WIRE); const h = edges('skinHead'), b = edges('skinBody'), all = new Uint16Array(h.length + b.length); all.set(h); all.set(b, h.length); nHead = h.length / 2; nAll = all.length / 2;
    wv = gl.createVertexArray(); gl.bindVertexArray(wv); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 2, gl.UNSIGNED_SHORT, 0, 0); gl.vertexAttribDivisor(0, 1); gl.bindVertexArray(null);
  };
  const drawWire = e => {
    if (!wire) makeWire(); wire.use(e._shared); const px = e.rt.g.h / 900; wire.set({ uWide: clamp(1.05 * px, .9, 2.4) }); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.NONE, gl.NONE]);
    gl.bindVertexArray(wv); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, H.extras.length ? nHead : nAll); gl.bindVertexArray(null); gl.drawBuffers([0, 1, 2, 3].map(i => gl.COLOR_ATTACHMENT0 + i)); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE);
  };
  const parts = drawBody(['skinHead', 'skinBody']);
  const material = engine.addMaterial(new MeshMaterial(engine, { name: 'skin', vertex: VS, fragment: FS, uniforms, draw: (e, p, pass) => { parts(e, p); if (pass === 'SHADE' && e.params.layers.wire > .003) drawWire(e); } }));
  const range = (key, label, min, max, group, hint, step = .01) => ({ tab: 'Skin', group, key: 'skin.' + key, label, type: 'range', min, max, step, hint });
  const self = {
    material, look, ink, textures: T, lineGain: 1.5, foldGain: 1.9,
    setPerson(p) { const age = p?.age || p?.years || 35, at = (a, b) => clamp((age - a) / (b - a), 0, 1), grown = at(28, 43), worn = at(43, 65); const rough = roughOf(p?.tex?.relief || flat.rel); look.wave = WAVE.map(v => v * rough); look.film = [.95, 1.0, 1.2].map(v => v * (.8 + .2 * grown - .1 * worn)); look.lines = [.1, .1, .3, .25].map((v, i) => v + grown * [.32, .25, .2, .17][i] - at(48, 62) * [.02, .02, .22, .15][i]) /* the old have deeper ones of their own, measured in their photo */; look.blood = [.12 + .28 * grown + .1 * worn, .14 * grown + .1 * worn, .45 + .3 * grown];
      T.tAlb = p?.tex?.albedo || flat.alb; detail(p?.tex?.relief || flat.rel, p?.local); smileLines(p?.local && p.tex?.relief); probeSkin(T.tAlb); const old = clamp(((p?.age || p?.years || 35) - 35) / 30, 0, 1); look.mottled = .13 + .45 * old; look.blood[0] *= 1 - .6 * look.melanin; look.blood[1] *= 1 - .8 * look.melanin; { const [r, g, b] = look.mean, l = .2126 * r + .7152 * g + .0722 * b, fair = 1 - clamp((-Math.log(l) - 1.2) / .9, 0, 1), red = 1.80 + .24 * at(35, 62), s = l * (red - 1) / (r - l - red * (g - l)), k = fair * (1 - clamp(s, .6, 1)); look.tame = [1 - .3 * k, 1 + .1 * k, .06 * fair + .16 * k]; const calm = look.calm = fair * (1 - .7 * at(35, 62)) /* fair young skin is smooth: what looks right on a weathered face is sand on this one */; } /* the camera's curve deepens the color of skin: fair skin that is redder than photos of such people show is brought back to them (measured with Mei and Ingrid); older people may be redder */ look.rough = 1.15 + .85 * old + .2 * look.melanin; look.tall = .62 + .3 * old + .2 * look.melanin; look.celled = .18 + .40 * old + .35 * look.melanin; /* skin gets patchier with the years, and dark skin shows its fine pattern more */ },
    update(e) { const s = clamp(P().softness, 0, 3); if (self._s !== s) { self._s = s; e.params.sss = s; } ink.update(); T.tInk = ink.tex || none; T.uInk = ink.tex ? 1 : 0; T.uInkBox = ink.box; },
    controls: [
      range('tone', 'Depth', -1, 1, 'Tone', 'Lighter or darker than this person'), range('warmth', 'Warmth', -1, 1, 'Tone'), range('redness', 'Redness', -1, 1, 'Tone'), range('freckles', 'Freckles', 0, 1, 'Tone'), range('blush', 'Blush', 0, 1, 'Tone'),
      range('shine', 'Shine', 0, 2, 'Surface'), range('pores', 'Pores', 0, 2, 'Surface'), range('relief', 'Lines and creases', 0, 2, 'Surface', 'The lines that are always there'), range('wrinkles', 'Expression lines', 0, 2, 'Surface', 'Lines that appear when the face moves'), range('softness', 'Softness', 0, 2, 'Surface', 'How far light spreads under the skin'), range('cords', 'Cords of the neck', 0, 2, 'Surface', 'How much they stand out under the skin'), range('fuzz', 'Fine fuzz', 0, 2, 'Surface'),
      range('lipTint', 'Lip color strength', 0, 1, 'Lips'), { tab: 'Skin', group: 'Lips', key: 'skin.lipColor', label: 'Lip color', type: 'color' }, range('lipGloss', 'Lip gloss', 0, 1, 'Lips'),
      range('stubble', 'Shaved beard', 0, 1, 'Hair shadow'), range('scalp', 'Shaved head', 0, 1, 'Hair shadow'), { tab: 'Skin', group: 'Hair shadow', key: 'skin.stubbleColor', label: 'Shadow color', type: 'color' },
    ],
  };
  self.setPerson(null); return engine.addModule(self);
}
