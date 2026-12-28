import { surfaceReader } from './surface.js'
import * as T from 'three'
import { necklineShape } from './shoulders.js'
const vert = `
attribute float ao;
#if defined(PORTRAIT)||defined(WHISKER)
  attribute vec2 silverRoot;
  #ifdef WHISKER
    attribute float tuftPigment;
    #ifdef STRAND_LIGHT
      float jawFilter();
    #else
      uniform float beardSilver, incidentAmount, build;
      uniform bool beardMatch, roomOn;
      uniform vec3 keyColor;
    #endif
    attribute vec3 depthPlus, depthMinus;
  #endif
  varying float localSilver;
  #ifdef PORTRAIT
    varying float whiskerCover;
  #endif
  #ifdef WHISKER
    varying float frost;
    varying vec3 densePositive, denseNegative;
  #endif
#endif
#if defined(WHISKER)||defined(WISP)||defined(LASHES)||defined(ARCH)
  attribute vec4 sweep;
  #if defined(STRAND_LIGHT) && defined(SHORT_CURL)
    attribute vec3 secant;
  #endif
  uniform float frameHeight;
  varying vec2 coverage;
  #ifdef WISP
    varying vec3 fiberAxis;
  #endif
#endif
#ifdef COIFFURE
  attribute float facing;
  attribute vec3 guide;
  attribute vec2 flowUV;
  varying float viewSide;
  varying vec3 direction;
  varying vec2 flowCoord;
#endif
#ifdef PORTRAIT
  uniform float cropEdge,groomFill,incidentAmount;
  attribute vec3 front,opposite,illumination;
  attribute float scalp,earRegion;
  attribute vec3 pinna,canonical;
  attribute vec2 lidMargin;
  uniform vec2 eyeCenter;
  uniform vec4 lids[33];
  varying vec3 sampleA,sampleB,sourceLight;
  varying float roots,ear;
  varying vec3 pinnaCoord;
  varying vec4 foldCoord;
#endif
attribute float headWeight;
#if defined(SKIN)||defined(WIRE)
  attribute vec3 trunk;
#endif
#ifdef EYES
  varying vec3 localEye;
#endif
#ifdef MOUTH
  attribute float tooth;
  attribute vec2 crownCoord;
  attribute float lingual;
  attribute vec4 pigment;
  varying vec4 oralField;
  varying vec3 oral;
  varying float lowerArch;
  varying vec2 crownLocal;
#endif
attribute vec3 rest;
varying vec2 vUv;
varying vec3 P,N,R;
varying float occ;
uniform mat3 turn;
uniform float breath,torso,shoulderRise,shoulderLean,chestSlide;
// Tilt the shoulders around the neck. The slope gives the normal correction
// for the vertical shear. Hair collision shares the same shoulder height.
float shoulderHeight(float x){
  return shoulderRise-shoulderLean*clamp(x/95.,-1.,1.);
}
float shoulderSlope(float x){
  return abs(x)<95.?-shoulderLean/95.:0.;
}
#if defined(COIFFURE) || defined(WISP) || defined(ROOT)
  uniform sampler2D garment;
  uniform vec3 inertia,slowLag,fastLag;
  uniform float crown,hairline,cropEdge;
  uniform bool longHair;
#endif
#ifdef STRAND_LIGHT
  varying vec4 litFiber;
  void shadeFiber();
#endif
void main(){
  vec3 p=position;
  vec3 n=normal;
  R=rest;
  #if defined(COIFFURE)||defined(ROOT)||defined(WISP)
    vec3 crownGrade=vec3(0.);
    mat2 swept=mat2(1.);
  #endif
  #if defined(PORTRAIT)||defined(WHISKER)
    localSilver=silverRoot.x;
    #ifdef PORTRAIT
      whiskerCover=silverRoot.y;
    #endif
    #ifdef WHISKER
      frost=tuftPigment;
      densePositive=depthPlus;denseNegative=depthMinus;
    #endif
  #endif
  #if defined(SKIN)||defined(WIRE)
    p+=trunk;
    R+=trunk;
    #ifdef PORTRAIT
      // Allow space for the matching curls over the upper temple.
      float recess=cropEdge*groomFill*(1.-incidentAmount);
      float under=smoothstep(49.,71.,abs(R.x))*smoothstep(12.,36.,R.y)*(1.-smoothstep(52.,87.,R.y));
      float brow=smoothstep(19.,42.,R.z)*(1.-smoothstep(60.,77.,R.z));
      float sit=recess*under*brow*mix(0.62,1.,scalp);
      p.x-=sit*sign(R.x)*1.7;
      p.z-=sit*0.8;
    #endif
  #endif
  #ifdef EYES
    localEye=p;
  #endif
  #ifdef CLOTH
    R=p;
    p.y+=breath+shoulderHeight(R.x);
    n.x-=shoulderSlope(R.x)*n.y;
  #else

    float w=smoothstep(-162.,-66.,rest.y+min(0.,rest.z-54.)*.3);
    #if defined(SKIN) || defined(WIRE)
      w=headWeight;
    #endif
    #if defined(HAIR) || defined(FIBER) || defined(COIFFURE)
      w=1.;
      #ifdef WHISKER
        w=mix(.9,1.,smoothstep(10.,43.,rest.z));
      #endif
    #endif
    #if defined(COIFFURE) || defined(WISP) || defined(ROOT)
      // Place the short shell under the side curls. Keep the thick
      // part near the crown and follow the skull toward the ear.
      if(cropEdge>.01){
        float band=cropEdge*smoothstep(47.,74.,abs(R.x))*smoothstep(-9.,16.,R.y)*(1.-smoothstep(48.,91.,R.y));
        float high=smoothstep(32.,56.,R.z);
        float back=1.-smoothstep(-64.,-29.,R.z);
        float contact=band*(0.98*smoothstep(-26.,12.,R.z)*(1.-smoothstep(22.,48.,R.z))+3.8*high+3.52*back);
        #ifdef WISP
          contact*=0.96;
        #endif
        p.x-=sign(R.x)*contact;
        // Sweep short hair back along the temple instead of moving
        // the whole hairline. Keep the roots and flyaways together.
        float outwards=smoothstep(29.,56.,abs(R.x));
        float frontArc=smoothstep(17.,48.,R.z)*(1.-smoothstep(90.,118.,R.y));
        float fringe=cropEdge*frontArc*smoothstep(6.,32.,R.y);
        float swivel=(0.039)*fringe*sign(R.x)*outwards;
// Return the last bend over the temple to the hair behind
        // the ear. Rotate each short lock in the plane of the band.
        float hinge=smoothstep(46.,59.,abs(R.x))*(1.-smoothstep(64.,80.,abs(R.x)));
        float seam=smoothstep(19.,32.,R.z)*(1.-smoothstep(42.,62.,R.z));
        float outerLock=hinge*seam*smoothstep(44.,68.,R.y)*(1.-smoothstep(83.,97.,R.y));
        swivel+=(0.075)*outerLock*cropEdge*sign(R.x);
        // Leave the center of the part clear. The two adjacent packets
        // curl toward the forehead and then fall above the brow.
        float tuft=abs(R.x)-25.;
        float w=exp(-.0068*tuft*tuft)*smoothstep(38.,61.,R.z)*smoothstep(60.,84.,R.y);
        float fold=(2.14)*w*cropEdge;
        p.y-=fold;
        p.z+=fold*.63;
        float c=cos(swivel),s=sin(swivel);
        swept=mat2(c,-s,s,c);
        vec2 centre=vec2(sign(R.x)*9.,-4.);
        p.xz=centre+swept*(p.xz-centre);
        n.xz=swept*n.xz;
        // Taper above the ear and leave the frontal locks intact.
        p.z-=(0.78)*fringe*outwards*(1.-smoothstep(51.,85.,R.y));
        float forelock=exp(-pow(abs((abs(R.x)-19.)/17.),2.));
        float arch=fringe*smoothstep(28.,66.,R.y)*((1.2)*outwards-(1.56)*forelock);
        p.y+=arch;
        p.z-=(1.0)*.48*arch;
      }
      // Give a cropped crown a shallow diagonal sweep. The mixed
      // curvature tapers out above the temples. Use the same surface
      // for the guide roots, loose fibers and shadow caster.
      if(cropEdge>.01 && R.y>90.0){
        vec2 d=R.xz/40.;
        float t=clamp((R.y-90.0)/21.0,0.,1.);
        float h=clamp((0.8*dot(d,d)-1.36)/.92,0.,1.);
        float high=t*t*(3.-2.*t);
        float inner=1.-h*h*(3.-2.*h);
        float drop=0.06+d.y*(0.41+2.87*d.x);
        float amount=cropEdge*high;
        // Shallow clumps bend over the dome. Anchor the three lobes in
        // rest space, with different spacings along and across the growth.
        mat3x2 slope=mat3x2(.236,.113,-.171,.275,.365,-.063)*0.96;
        vec3 tangle=R.xz*slope+vec3(.32,-.86,1.72)+-0.71;
        vec3 tufts=vec3(.79,.63,.37)*0.59;
        float curlStep=dot(tufts,sin(tangle))+0.02;
        drop+=curlStep;
        // A rounded bank of longer crown hairs behind the hairline.
        // Reduce it smoothly toward either temple and blend it back
        // into the rear taper. Apply to shadow and guide curves too.
        float crownAxis=d.y+(0.1)*d.x+(-0.06);
        float grouping=exp(-5.0*crownAxis*crownAxis-0.6*d.x*d.x);
        drop+=(0.52)-(0.96)*grouping+(0.7)*d.x*d.y;
        // A bank of longer curls fills out one side of the part.
        // Anchor it to the scalp in millimeters, including its slope.
        vec2 crest=d-vec2(-0.2,0.1);
        crest.y-=(-0.54)*crest.x;
        vec2 offset=crest*vec2(1.25,5.5);
        float lift=(0.54)*exp(-dot(crest,offset));
        drop-=lift;
        p.y-=amount*inner*drop;
        // Carry normals by the inverse transpose and the two tangent
        // estimates by the forward derivative of the deformation.
        vec2 gradDrop=vec2(2.87*d.y,0.41+2.87*d.x);
        gradDrop+=40.*slope*(tufts*cos(tangle));
        gradDrop+=(1.92)*grouping*(5.0*crownAxis*vec2(0.1,1.)+vec2(0.6*d.x,0.))
                  +(0.7)*d.yx;
        gradDrop+=2.*lift*vec2(offset.x-(-0.54)*offset.y,offset.y);
        vec2 gradInner=-12.*0.8*h*(1.-h)*d/.92;
        crownGrade.xz=amount*(inner*gradDrop+drop*gradInner)/40.;
        crownGrade.y=cropEdge*6.*t*(1.-t)*inner*drop/21.0;
        n+=crownGrade*(n.y/max(.4,1.-crownGrade.y));
      }
      // Matched hair and its fine strands receive the same local adjustment.
      float top=smoothstep(55.,146.,p.y);
      float frontEdge=smoothstep(24.,76.,p.z)*smoothstep(0.,51.,p.y)*(1.-top);
      p.y+=crown*top+hairline*frontEdge;
      p.z-=hairline*frontEdge*.38;
      p.x*=1.+.004*crown*top;
    #endif
    vec3 pivot=vec3(0.,-54.,2.);
    #if defined(SKIN)||defined(WIRE)
      float neckline=R.y+158.+.58*(R.z+14.);
      w*=smoothstep(3.,43.,neckline);
      float attachment=1.-smoothstep(4.,72.,neckline);
      p.y+=shoulderHeight(R.x)*attachment;
      n.x-=shoulderSlope(R.x)*attachment*n.y;
      // Preserve the fitted rim on short scans. Taper the extra length below the jaw.
      float u=R.x/${necklineShape.radius.toFixed(1)};
      float drop=${necklineShape.drop.toFixed(3)}-${necklineShape.arch.toFixed(3)}*min(1.,u*u)+(${necklineShape.tilt.toFixed(3)})*u;
      p.y-=drop*(1.-smoothstep(3.,78.,neckline));
    #endif
    #ifdef HAIR
      p.x*=1.055;
      p.z=(p.z-12.)*1.055+12.;
      p.y-=4.;
    #endif
    #if defined(COIFFURE)||defined(WISP)||defined(ROOT)
      // Gravity keeps the lower locks against the shirt as the skull turns.
      if(longHair)w=1.-.966*smoothstep(45.,166.,-R.y);
    #endif
    #ifdef COIFFURE
      direction=mix(guide,turn*guide,w);
      direction-=turn[1]*dot(crownGrade,guide);
      direction+=turn*vec3(swept*guide.xz-guide.xz,0.).xzy;
    #endif
    p=mix(p,turn*(p-pivot)+pivot,w);
    n=mix(n,turn*n,w);
    p.y+=breath*(1.-.28*w);
  #endif
  #ifdef PORTRAIT
    // Vertical displacement in head coordinates measures tissue travel.
    // Sample the moving lid heights once per GNM surface vertex.
    // Interpolate signed distance before evaluating the shadow falloff.
    float along=clamp(abs(position.x)-eyeCenter.x+16.,0.,31.999);
    int j=int(floor(along));
    vec4 opening=mix(lids[j],lids[j+1],fract(along));
    float rimY=position.x>0.?opening.y:opening.w;
    foldCoord=vec4(canonical.xy,position.y-rest.y,rimY-position.y);
    roots=scalp;ear=earRegion;pinnaCoord=pinna;
    sourceLight=illumination;
    sampleA=front;
    sampleB=opposite;
  #endif
  #ifdef COIFFURE
    viewSide=facing;flowCoord=flowUV;
  #endif
  #ifdef PORTRAIT
    vUv=lidMargin;
  #else
    vUv=uv;
  #endif
  #ifdef MOUTH
    vUv=vec2(tooth,lingual);
    oral=position;
    oralField=vec4(pigment.rgb*pigment.a,pigment.a);
    crownLocal=crownCoord;
    lowerArch=float(gl_VertexID>=13236 && gl_VertexID<=14675);
  #endif
  float follow=torso*(1.-smoothstep(-158.,-65.,R.y));
  mat2 twist=mat2(cos(follow),-sin(follow),sin(follow),cos(follow));
  #if defined(COIFFURE)||defined(WISP)||defined(ROOT)
    // Soft contact with a curved envelope around the upper crewneck.
    // Evaluate on both the locks and flyaways in the torso frame.
    // A small angular displacement of the lower guides relative to the
    // skull. Roots stay attached and the ends are damped where they rest.
    vec3 guideTurn=vec3(0.);
    if(longHair){
      // Continuous weights in rest space keep neighboring strands, their
      // shadows and the hair surface together. Shorter sections react
      // first while the longest guides carry more of the low frequency.
      float depth=smoothstep(36.,166.,-R.y);
      float free=smoothstep(15.,128.,-R.y)*(1.-.52*smoothstep(128.,211.,-R.y));
      float phase=atan(R.x,R.z-6.);
      float locks=.5+.29*sin(8.*phase+.52)+.21*sin(15.*phase-.8);
      float response=clamp(depth*.9+(locks-.5)*.85,0.,1.);
      vec3 velocity=mix(fastLag,inertia,smoothstep(.0,.54,response));
      guideTurn=mix(velocity,slowLag,smoothstep(.39,1.,response))*free;
      // Bend the outer locks over the shoulder in small groups.
      // Share their displacement with the loose hairs and shadow mesh.
      float weight=smoothstep(98.,189.,-R.y)*smoothstep(91.,148.,abs(R.x));
      float edge=weight*(1.-smoothstep(28.,102.,abs(R.z+11.)));
      float slip=2.*smoothstep(-38.,24.,R.z)-1.;
      float wave=sin(R.z*.137+R.y*.018)+.41*sin(R.z*.293-.019*R.y);
      p.x-=sign(R.x)*edge*(3.4+1.62*wave);
      p.z+=edge*slip*3.;
      vec3 delta=cross(guideTurn,p-vec3(0.,-30.,0.));
      p+=delta*vec3(.94,.23,.77);
      n+=cross(guideTurn,n);
      #ifdef COIFFURE
        direction+=cross(guideTurn,direction);
      #endif
    }
    if(longHair && p.y < -82.){
      vec2 uvCloth=.5+p.xz/(2.*vec2(textureSize(garment,0)));
      float height=-88.-255.*textureLod(garment,uvCloth,0.).r+breath+shoulderHeight(p.x);
      float trail=(1.-smoothstep(-48.,20.,R.z))*smoothstep(68.,99.,abs(R.x));
      float gap=mix(3.6+1.4*sin(R.x*.15+R.z*.026),.53+.39*sin(R.x*.26+R.z*.084),trail);
      float lift=height+gap-p.y;
      p.y+=.5*(lift+sqrt(lift*lift+mix(98.,11.,trail)))*smoothstep(82.,115.,-p.y);
    }
  #endif
  // Apply the same lateral shift to the neckline and the attached
  // skin. The head retains the exact GNM pose above the neck.
  #if defined(SKIN) || defined(WIRE) || defined(CLOTH) || defined(COIFFURE) || defined(WISP) || defined(ROOT)
    if(chestSlide!=0.){
      float u=clamp((R.z+24.)/65.,0.,1.);
      float weight=1.-.74*u*u*(3.-2.*u);
      float slope=-.74*6.*u*(1.-u)/65.;
      #if defined(SKIN) || defined(WIRE)
        float m=clamp((-R.y-.58*(R.z+14.)-90.)/60.,0.,1.);
        float g=m*m*(3.-2.*m);
        float dy=-.1*m*(1.-m)*weight;
        n.y-=n.x*chestSlide*dy;
        slope=slope*g+.58*dy;
        weight*=g;
      #elif defined(CLOTH)
        float sleeve=smoothstep(104.,191.,abs(R.x));
        weight=mix(weight,1.,sleeve);
        slope*=1.-sleeve;
      #else
        float support=smoothstep(76.,161.,-R.y);
        weight*=support;
        slope*=support;
      #endif
      p.x+=chestSlide*weight;
      n.z-=n.x*chestSlide*slope;
    }
  #endif
  p.xz=twist*p.xz;
  n.xz=twist*n.xz;
  #ifdef COIFFURE
    direction.xz=twist*direction.xz;
  #endif
  P=p; N=n; occ=ao;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  #if defined(WHISKER)||defined(WISP)||defined(LASHES)||defined(ARCH)
    vec3 along=mix(sweep.xyz,turn*sweep.xyz,w);
    #ifdef WISP
      along+=cross(guideTurn,along);
      along-=turn[1]*dot(crownGrade,sweep.xyz);
      along+=turn*vec3(swept*sweep.xyz.xz-sweep.xyz.xz,0.).xzy;
    #endif
    along.xz=twist*along.xz;
    #ifdef WISP
      fiberAxis=along;
      #if defined(STRAND_LIGHT) && defined(SHORT_CURL)
        // Orient the edges of the ribbon with the bisector of
        // adjacent segments. Keep the fitted tangent for lighting.
        vec3 bridge=mix(secant,turn*secant,w);
        bridge+=cross(guideTurn,bridge);
        bridge-=turn[1]*dot(crownGrade,secant);
      bridge+=turn*vec3(swept*secant.xz-secant.xz,0.).xzy;
        bridge.xz=twist*bridge.xz;
        along=mix(along,bridge,.90);
      #endif
    #endif
    vec3 eye=(viewMatrix*vec4(p,1.)).xyz;
    vec3 axis=mat3(viewMatrix)*along;
    vec2 slope=axis.xy-axis.z*eye.xy/eye.z;
    vec2 normal2=vec2(-slope.y,slope.x)*inversesqrt(.00001+dot(slope,slope));
    // Signed distance and radius in framebuffer pixels. Expand the
    // triangle only enough to cover a one-pixel reconstruction filter.
    float mm=2.*gl_Position.w/(projectionMatrix[1][1]*frameHeight);
    float radius=abs(sweep.w)/mm;
    float support=.765;
    #if defined(SHORT_CURL) || defined(WHISKER)
      // Filter narrow fibers more as the camera pulls back. Preserve
      // sharp crossings in close views. Scaling both arguments of the
      // integral by the same factor preserves the area of the profile.
      support+=.38*smoothstep(.27,.65,mm)*(1.-smoothstep(.23,.59,radius));
    #endif
    #ifdef SHORT_CURL
      // Broaden the reconstruction filter for fine curls at the sides.
      float side=cropEdge*smoothstep(41.,65.,abs(R.x))*smoothstep(-9.,17.,R.y)*(1.-smoothstep(53.,92.,R.y));
      support+=0.42*side*(1.-smoothstep(.15,.51,radius));
    #endif
    #ifdef WHISKER
      // Give narrow silver tips more subpixel coverage at middle
      // distances. Keep the integral of each cross section fixed.
      float tuftEdge=smoothstep(111.,124.,-R.y+smoothstep(16.,37.,abs(R.x))*4.)*smoothstep(.19,.52,mm);
      float fringe=tuftEdge*smoothstep(.045,.59,localSilver)*mix(.43,1.,smoothstep(6.,18.,abs(R.x)));
      #ifndef STRAND_LIGHT
        // Retain more high frequency detail on the full geometry.
        fringe*=.4;
        // Integrate the overlapping tip of a silver whisker over its
        // projected width. Coverage below renormalizes both distances.
        if(beardMatch && roomOn) {
          float coat=smoothstep(.08,.41,beardSilver)*(1.-incidentAmount)*clamp(build-6.,0.,1.);
          float chin=smoothstep(64.,89.,-R.y+.006*R.x*R.x)*smoothstep(28.,66.,R.z);
          float key=smoothstep(1.32,2.08,dot(keyColor,vec3(.23,.65,.12)));
          float projected=1.-smoothstep(.44,1.63,radius);
          float thickness=clamp(.32/mm,.54,1.34);
          support+=mix(1.23,1.72,key)*coat*chin*projected*thickness;
        }
      #endif
      support+=1.07*fringe*(1.-smoothstep(.19,.47,radius))*mix(.81,1.,smoothstep(.42,.96,ao));
      #ifdef STRAND_LIGHT
        // Match the filter to the projected fiber. A bright key already
        // reveals isolated filaments. Broaden the short, foreshortened
        // segments in softer light while keeping the profile integral.
        float fall=1.-smoothstep(.055,.65,dot(slope,slope));
        float chin=smoothstep(80.,99.,-R.y+.005*R.x*R.x)*smoothstep(38.,70.,R.z);
        float attenuation=1.-smoothstep(.2,.6,radius);
        float correction=chin*(1.-smoothstep(34.,55.,abs(R.x)));
        support+=jawFilter()*correction*attenuation*(1.+.14*fall-.15*tuftEdge);
      #endif
    #endif
    #if defined(STRAND_LIGHT) && defined(SHORT_CURL)
      // Keep nearby crossings distinct. Broaden the footprint when
      // looking down a shaft and when the projected segment shortens.
      support*=1.+(-.091+.16*smoothstep(.57,.91,mm)+.25*(1.-smoothstep(.05,.71,dot(slope,slope))))*(1.-smoothstep(.16,.71,radius));
    #endif
    #ifdef WHISKER
      // The secondary arcs are individual narrow hairs. Integrate their
      // diameter without giving them the width of the parent lock.
      if(tuftPigment<0.){
        // The secondary turn wraps many neighboring dark shafts.
        // Its projected diameter narrows toward the silhouette.
        #ifdef STRAND_LIGHT
          support=.93+.28*smoothstep(.24,.57,mm);
        #else
          float incoming=dot(keyColor,vec3(.23,.65,.12));
          float litRoom=float(roomOn)*smoothstep(1.32,2.08,incoming);
          float atEdge=smoothstep(104.,126.,-R.y);
          support=mix(1.347,1.047,litRoom)+0.16*smoothstep(.21,.62,mm)+.18*atEdge;
        #endif
      }
    #endif
    float distancePx=sign(sweep.w)*(radius+support);
    gl_Position.xy+=normal2*distancePx*mm*vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
    coverage=vec2(distancePx,radius)*(.765/support);
    #ifdef STRAND_LIGHT
      shadeFiber();
    #endif
  #endif
}`
const funcs = `
float hash(vec2 p){
  vec3 r=fract(p.xyx*vec3(.1031,.1030,.0973));
  r+=dot(r,r.yzx+33.33);
  return fract((r.x+r.y)*r.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
float sat(float x){return clamp(x,0.,1.);}
#ifdef PORTRAIT
float skinFalloff(vec2 p,vec2 center,vec2 frequency){
  vec2 t=(p-center)*frequency;
  return exp(-dot(t,t));
}
#endif
vec3 display(vec3 x){
  x=max(x,vec3(0.));
  x=x*(1.+.14*x)/(1.+x*.82);
  return pow(x,vec3(.465));
}`
const frag =
  `
#ifdef DEFERRED_SKIN
  #define SURFACE_INPUT
#else
  #define SURFACE_INPUT varying
#endif
#ifndef STRAND_LIGHT
SURFACE_INPUT vec2 vUv;
SURFACE_INPUT vec3 P,N,R;
SURFACE_INPUT float occ;
#endif
uniform vec3 keyDir,keyColor,fillColor,rimColor,iris,shirt,hair;
uniform vec2 gaze,eyeCenter;
#ifdef MOUTH
  varying vec3 oral;
  varying float lowerArch;
  varying vec2 crownLocal;
  varying vec4 oralField;
  uniform vec2 lipEdges[33];
  uniform float lipFront;
  uniform float sourceMouth;
  uniform vec3 returnTop,returnLower;
  uniform float lipExposure;
#endif
#ifdef EYES
  varying vec3 localEye;
  uniform vec3 pupilFit;
  uniform vec4 lids[33];
  uniform vec4 rimDepth[33],rimHeight[33];
  // For each margin, follow a light ray from the globe to the current
  // lid surface. Refine its horizontal location as the rim curves away.
  vec2 eyelidLight(vec3 at, vec3 ray, float side, float radius) {
    vec2 depth=vec2(0.);
    vec2 heights=vec2(0.);
    for(int j=0;j<2;j++){
      vec2 col=clamp(side*(at.x+ray.x*depth)-eyeCenter.x+16.,.0,31.999);
      ivec2 t=ivec2(col);
      vec2 f=fract(col);
      vec4 a=mix(rimDepth[t.x],rimDepth[t.x+1],f.x);
      vec4 b=mix(rimDepth[t.y],rimDepth[t.y+1],f.y);
      // Use the measured depth of the exterior surface.
      vec2 z=side>0.?vec2(a.x,b.y):vec2(a.z,b.w);
      depth=clamp((z-at.z)/max(.32,ray.z),.0,6.);
      if(j==1){
        vec4 top=mix(rimHeight[t.x],rimHeight[t.x+1],f.x);
        vec4 low=mix(rimHeight[t.y],rimHeight[t.y+1],f.y);
        heights=side>0.?vec2(top.x,low.y):vec2(top.z,low.w);
      }
    }
    vec2 distanceToEdge=(heights-at.y-ray.y*depth)*vec2(1.,-1.);
    vec2 penumbra=.71+radius*depth;
    return smoothstep(-penumbra,penumbra,distanceToEdge);
  }
#endif
#ifndef STRAND_LIGHT
  uniform mat3 turn;
#endif
uniform float exposure,detail,melanin,gray;
uniform bool male,beard,beardMatch,quick,curlCoverage;
uniform float lipDrive;
#ifdef PORTRAIT
  uniform vec3 lowerChin;
  uniform vec2 lidGap, lidCompression;
  uniform vec4 lids[33];
  uniform float breath;
#endif
uniform float incidentAmount;
#ifdef CLOTH
  uniform bool longLocks,hasGroom;
#endif
uniform float beardSilver;
#ifndef STRAND_LIGHT
#if defined(PORTRAIT)||defined(WHISKER)
  SURFACE_INPUT float localSilver;
  #ifdef PORTRAIT
    SURFACE_INPUT float whiskerCover;
  #endif
  #ifdef WHISKER
    varying float frost;
    varying vec3 densePositive, denseNegative;
  #endif
#endif
#if defined(WHISKER)||defined(WISP)||defined(LASHES)||defined(ARCH)
  varying vec2 coverage;
  #ifdef WISP
    varying vec3 fiberAxis;
  #endif
#endif
#endif
uniform sampler2D map,relief,baseSkin;
#ifdef PORTRAIT
  SURFACE_INPUT vec3 sampleA,sampleB,sourceLight;
  SURFACE_INPUT float roots,ear;
  SURFACE_INPUT vec3 pinnaCoord;
  SURFACE_INPUT vec4 foldCoord;
  uniform vec3 complexion;
  uniform float sourceMouth;
  uniform vec3 returnLower;
  uniform vec2 lipEdges[33];
  uniform float lipFront;
  uniform float lipExposure;
  uniform float photoScale,browLift;
  uniform vec2 furrow;
  uniform vec2 contactOffset[31];
  uniform vec4 shading;
  uniform sampler2D incident;


  uniform bool curls,hasGroom,longLocks;
  uniform float cropEdge;
  uniform float hairline,crown;
  uniform sampler2D foldMapTex,hairShadow,pores,pinnaMap,contourMap;
#endif
#if defined(COIFFURE) || defined(WISP)
  uniform vec3 captureCenter;
  // Fade only on the newly revealed side of a turn. Compare rays in
  // head space so an oblique source image keeps its own reflection.
  float sideReveal(vec3 eye){
    if(captureCenter.z<=0.)return 0.;
    float delta=dot(eye,turn[0])-normalize(captureCenter-R).x;
    // Keep broad reflection in the measured direction. Spread
    // its falloff over the full turn rather than one narrow interval.
    float t=max(0.,sign(R.x)*delta-.042);
    float reveal=t*t/(.29+t*t);
    return reveal*smoothstep(24.,64.,abs(R.x))*smoothstep(-65.,32.,R.y);
  }
#endif
#ifdef OPEN_CURL
  uniform float turnGain;
  #ifdef ROOT
    uniform sampler2D radii;
  #endif
#endif
#ifdef COIFFURE
  varying float viewSide;
  varying vec3 direction;
  varying vec2 flowCoord;
  uniform vec3 baseHair;
  uniform float partX, shortness, combed, coilEvidence;
  uniform vec2 silverBank;
  #ifdef OPEN_CURL
    uniform mat3 hairProject;
    uniform vec2 hairOrigin;
  #endif
  uniform vec2 trim;
  uniform sampler2D matte,grainMap;
#endif
#ifdef WISP
  uniform sampler2D fiberMask;
  uniform mat3 hairProject;
  uniform vec2 hairOrigin;
  uniform float shortness, combed;
  uniform vec2 trim;
#endif
#ifdef ROOT
  uniform float combed;
#endif
#if defined(COIFFURE)||defined(ROOT)
  uniform sampler2D curlMap;
#endif
#ifdef TUFT_LIGHT
  uniform sampler2D tuftMap;
  uniform float tuftCoil;
  uniform vec3 tuftLeft,tuftRight;
#endif
#ifdef CURL_VOLUME
  uniform highp sampler3D turnsMap;
  uniform sampler2D bundleMap;
#endif
#ifdef COIFFURE
  float curlBandAt(vec2 uv) {
    vec2 u=dFdx(uv),v=dFdy(uv);
    float a=dot(u,u),b=dot(v,v),c=dot(u,v);
    float texels=float(textureSize(curlMap,0).x);
    // Average projected bends at a shared area-based mip level.
    float area=0.29*(a+b)+0.42*sqrt(max(0.,a*b-c*c));
    float level=.5*log2(max(1.,area*texels*texels));
    float coarse=textureLod(curlMap,uv,level+1.43).g;
    float lod=level+0.07;
    vec2 p=0.61*u,q=0.61*v;
    float local=.25*(textureLod(curlMap,uv+p,lod).g+textureLod(curlMap,uv-p,lod).g+
                     textureLod(curlMap,uv+q,lod).g+textureLod(curlMap,uv-q,lod).g);
    return 1.45*(local-coarse);
  }
#endif
#ifdef CURL_VOLUME

  #ifdef COIFFURE
  // Integrate a voxelized lock over the projected area before the
  // nonlinear reflectance. Four taps share the same bounded footprint.
  float lockMean(vec3 p,float bias) {
    vec3 u=dFdx(p),v=dFdy(p);
    float a=dot(u,u),b=dot(v,v),c=dot(u,v);
    float texels=float(textureSize(turnsMap,0).x);
    float area=.32*(a+b)+.36*sqrt(max(0.,a*b-c*c));
    float level=.5*log2(max(1.,area*texels*texels))+bias;
    vec3 h=0.33*(u+v),j=0.33*(u-v);
    float light=.25*(textureLod(turnsMap,p+h,level).r+textureLod(turnsMap,p-h,level).r+
              textureLod(turnsMap,p+j,level).r+textureLod(turnsMap,p-j,level).r);
    return 1.0*(light-.502);
  }
  #endif
  float turnContrast(vec3 coord, float direct) {
    vec3 pos=coord/27.0;
    // Weight neighboring bends before the nonlinear highlight.
    // The next octave contributes the broader shadow of the coil.
    float fine=texture(turnsMap,pos,mix(.2,0.092,direct)).r-.502;
    float group=texture(turnsMap,pos,1.17).r-.502;
    #ifdef COIFFURE
      fine=lockMean(pos,0.13);
    #endif
    return fine+0.056*group;
  }
#endif
#if defined(COIFFURE)||defined(ROOT)
  uniform bool longHair;
#endif
#if defined(WISP) && !defined(STRAND_LIGHT)
  uniform bool longHair;
#endif
uniform int mode;
uniform float stage,build,groomFill;
uniform vec3 section;
uniform bool roomOn;
#if defined(STRAND_LIGHT) && defined(WHISKER)
float jawFilter(){
  if(!roomOn)return 0.;
  float silverWeight=smoothstep(.08,.41,beardSilver);
  float pale=smoothstep(1.32,2.08,dot(keyColor,vec3(.23,.65,.12)));
  return mix(.255,.019,pale)*silverWeight*clamp(build-6.,0.,1.)*(1.-incidentAmount);
}
#endif

uniform vec2 roomTurn;
uniform sampler2D room;
#ifdef WISP
  uniform vec4 pano;
  uniform vec3 roomLens;
  #ifndef STRAND_LIGHT
    uniform mat4 projectionMatrix;
  #endif
  // Radiance behind the current fiber, averaged across a lock.
  // Project the unexpanded shaft so its two sides share a sample.
  vec3 behindCurl(vec3 point){
    vec4 clip=projectionMatrix*viewMatrix*vec4(point,1.);
    vec2 uv=clip.xy*(.5/max(.001,clip.w));
    vec2 xy=(uv-vec2(roomLens.y,0.))*vec2(pano.z,1.)*roomLens.x;
    float c=cos(pano.y),s=sin(pano.y);
    vec3 ray=normalize(vec3(xy.x,c*xy.y-s,c+s*xy.y));
    vec2 st=.5+vec2((atan(ray.x,ray.z)-pano.x)/6.283185,asin(ray.y)/3.14159);
    return textureLod(room,st,roomLens.z>.5?4.35:6.25).rgb;
  }
#endif
uniform vec3 irradiance[9];
vec3 roomVector(vec3 d) {
  d.xz=mat2(roomTurn.x,-roomTurn.y,roomTurn.y,roomTurn.x)*d.xz;
  return d;
}
vec3 skylight(vec3 normal){
  vec3 dir=roomVector(normal);
  float x=dir.x,y=dir.y,z=dir.z;
  return max(vec3(.0),irradiance[0]+irradiance[1]*x+irradiance[2]*y+irradiance[3]*z+
    irradiance[4]*(x*y)+irradiance[5]*(y*z)+irradiance[6]*(z*x)+
    irradiance[7]*(x*x-z*z)+irradiance[8]*(3.*y*y-1.));
}
vec3 reflectedRoom(vec3 dir,float lod){
  dir=roomVector(dir);
  vec2 st=.5+vec2(atan(dir.x,-dir.z)/6.283185,asin(clamp(dir.y,-1.,1.))/3.14159);
  vec3 c=textureLod(room,st,lod).rgb;
  return c*c*c*c;
}
` +
  funcs +
  `
#if defined(SKIN)||defined(CLOTH)||defined(EYES)||defined(COIFFURE)||defined(MOUTH)
uniform mat4 keySpace;
uniform sampler2D keyDepth;
uniform float castAmount;
float keyVisibility(vec3 p,float nl){
  if(castAmount<.01)return 1.;
  vec3 q=(keySpace*vec4(p,1.)).xyz*.5+.5;
  #ifdef CLOTH
    // Receiver depth can extend beyond the caster camera on broad
    // shoulders. Only the UV footprint limits a directional light.
    if(q.z<=0. || any(greaterThan(abs(q.xy-.5),vec2(.56))))return 1.;
  #else
    if(any(greaterThan(abs(q-.5),vec3(.498))))return 1.;
  #endif
  float slope=1.-sat(nl);
  float bias=1.32+2.12*slope;
  // A fixed receiver footprint remains continuous at a depth discontinuity.
  // The shoulder is farther from the face, so it sees a broader penumbra.
  float radius=4.8+14.*smoothstep(96.,192.,-p.y);
  #ifdef CLOTH
    radius=25.;
  #endif
  vec2 spin=vec2(1.,0.);
  float blocked=0.;
  // On the software renderer, keep the full penumbra radius while
  // stratifying fewer taps during motion. Restore all taps when paused.
  int taps=quick?7:16;
  for(int k=0;k<taps;k++){
    float r=(float(k)+.6)/float(taps)*radius;
    vec2 tap=q.xy+spin*r/480.;
    float surfaceZ=textureLod(keyDepth,tap,0.).r;
    float delta=(q.z-surfaceZ)*480.;
    #ifdef CLOTH
      // The clear depth is empty space even for a receiver behind it.
      if(surfaceZ>=.99999 || any(greaterThan(abs(tap-.5),vec2(.5))))delta=0.;
    #endif
    float threshold=bias+r*(.31+slope*1.04);
    blocked+=smoothstep(threshold,threshold+4.+r*.62,delta);
    spin=mat2(-.737368,.67549,-.67549,-.737368)*spin;
  }
  return 1.-castAmount*blocked/float(taps);
}
#endif
#ifdef PORTRAIT
// Trowbridge-Reitz normal distribution and correlated Smith masking.
// Input colors already have diffuse 1/pi absorbed. Return lobe * pi * N.L.
float ggxSkin(float nh,float nv,float nl,float alpha2) {
  float d=1.+nh*nh*(alpha2-1.);
  float light=nv*sqrt(nl*nl*(1.-alpha2)+alpha2);
  float eye=nl*sqrt(nv*nv*(1.-alpha2)+alpha2);
  return .5*alpha2*nl/(max(light+eye,.0001)*d*d);
}
float skinReflection(vec3 n,vec3 l,vec3 v,float gloss,float textureGrain){
  vec3 h=normalize(l+v);
  float nl=sat(dot(n,l)),nv=max(.075,dot(n,v)),nh=sat(dot(n,h));
  float a=clamp(.278-.114*gloss+.086*textureGrain,.154,.39);
  float b=clamp(.525-.108*gloss+.15*textureGrain,.35,.61);
  float value=mix(ggxSkin(nh,nv,nl,b*b),ggxSkin(nh,nv,nl,a*a),.27+.27*gloss);
  float f=.028+.972*pow(1.-sat(dot(h,v)),5.);
  return min(.39,f*value);
}
#endif
#if defined(COIFFURE)||defined(ROOT)
// Value noise is centered on .5. Integrate the unresolved fraction
// toward its mean instead of letting high frequencies crawl over a curl.
// Use a continuous footprint in the scalp chart even at a grazing angle.
float hairNoise(vec2 p){
  vec2 dx=dFdx(p),dy=dFdy(p);
  float pixel2=max(dot(dx,dx),dot(dy,dy));
  return .5+(noise(p)-.5)*inversesqrt(1.+1.39*pixel2+1.03*pixel2*pixel2);
}
#endif
#ifdef DEFERRED_SKIN
  ${surfaceReader}
  #define photoPixel(tex,coord,mip) surfaceSample(tex,coord,mip)
#else
  #define photoPixel(tex,coord,mip) texture2D(tex,coord).rgb
#endif
float spec(vec3 n,vec3 l,vec3 v,float power){
  return pow(sat(dot(normalize(l+v),n)),power);
}
#ifdef STRAND_LIGHT
  void shadeFiber(){
#else
  void main(){
#endif
  #ifdef DEFERRED_SKIN
    readSurface();
  #endif
  vec3 n=normalize(N);
  vec3 v=normalize(cameraPosition-P);
  vec3 l=keyDir;
  vec3 rim=normalize(vec3(-l.x*.65+.4,.48,-.56));
  vec3 albedo=vec3(.2);
  vec3 shine=vec3(0);
  float ao=occ;
  float rough=.0;
  float scatter=.0;
  float edge=.0;
  float alpha=1.;
  #ifdef SKIN

    float neckHeight=R.y+158.+.58*(R.z+14.);
    #ifndef DEFERRED_SKIN
      // The G-buffer has already clipped the neck using the original
      // coordinates. Skip the repeated test on packed half precision.
      if(neckHeight < -3.) discard;
    #endif
    #ifdef PORTRAIT
    // Both projections belong to the source pose and stay fixed on the moving mesh.
    vec3 a=photoPixel(map,sampleA.xy,mipPrimary);
    vec3 b=photoPixel(map,sampleB.xy,mipMirror);
    vec3 low=textureLod(map,sampleA.xy,1.4).rgb;
    // Suppress high-frequency highlights baked into the beard. They
    // shimmer through the independently shaded whiskers when magnified.
    float whiskers=float(beardMatch)*smoothstep(40.,71.,-R.y);
    whiskers*=max(smoothstep(72.,87.,-R.y),smoothstep(21.,37.,abs(R.x)));
    a=mix(clamp(a+.29*detail*(a-low),0.,1.),low,.64*whiskers);
    b=mix(b,textureLod(map,sampleB.xy,1.4).rgb,.60*whiskers);
    // Correct only the smooth illumination imbalance, channel by channel.
    // Do not transfer high frequencies or expressions from the opposite side.
    float lum=dot(sourceLight,vec3(.31,.58,.11));
    vec3 field=mix(vec3(lum),sourceLight,.93)*.928;
    a/=1.+field;
    b/=1.-field;
    float coverage=sampleA.z+sampleB.z;
    vec3 neck=complexion*vec3(.888,.862,.83);
    // Subdivide the projected cheek into physical surface coordinates.
    // The second lookup is rotated and incommensurate with the first one.
    vec2 sheet=vec2(atan(R.x,R.z+4.)*80.,-R.y);
    vec4 fine=texture2D(pores,sheet/57.2)-.502;
    vec4 coarse=texture2D(pores,mat2(.8,.6,-.6,.8)*sheet/86.6)-.502;
    vec4 tissue=fine+coarse*.64;
    // The auricle turns through the cylindrical texture chart twice.
    // A second chart in its own oblique plane keeps pores from streaking.
    vec2 auricle=vec2(.84*R.z-.54*abs(R.x),R.y+.27*R.z);
    vec4 cartilageGrain=texture2D(pores,auricle/49.)-.502;
    tissue=mix(tissue,cartilageGrain+.41*coarse,ear*.92);
    float lateral=smoothstep(26.,64.,abs(R.x))*(1.-smoothstep(60.,90.,R.z));
    float inferred=max(lateral,1.-coverage);
    float deep=1.-.12*smoothstep(72.,137.,-R.y);
    float poreDepth=deep*(.35+.42*inferred+.21*(1.-smoothstep(1.4,3.6,photoScale)))*(1.-.09*ear);
    // Foreshortened cheek projections can pick up the background color or
    // an intense source highlight. Reduce this chroma drift while keeping
    // the local luma, the beard, and the directly observed eye and lip areas.
    float chroma=smoothstep(.09,.39,abs(lum))*(.19+.66*smoothstep(42.,68.,abs(R.x)));
    float skinL=dot(complexion,vec3(.28,.58,.14));
    float restrictTone=(1.-smoothstep(22.,66.,-R.y)*float(beardMatch));
    float outer=1.-smoothstep(69.,91.,R.z);
    vec3 tone=complexion*clamp(dot(a,vec3(.28,.58,.14))/max(.02,skinL),.68,1.11);
    a=mix(a,tone,chroma*restrictTone*max(outer,smoothstep(48.,65.,abs(R.x))));
    float sideFalloff=smoothstep(45.,68.,abs(R.x))*(1.-smoothstep(65.,84.,R.z))*restrictTone;
    a=mix(a,min(a,complexion*1.05),sideFalloff*.65);
    float fiberHeight=tissue.r*.13+tissue.g*.153+tissue.b*.052;
    float sideTexture=tissue.r*.62+tissue.g*.32+tissue.b*.38+tissue.a*.08;
    // Normalize the low frequencies for the new lighting. Recover fine relief
    // from image detail evaluated in rest coordinates, in millimetres.
    // A lifted source brow can leave a photographic crease even when
    // every expression weight is zero. Reduce that band as it relaxes.
    float centralLift=(1.-smoothstep(11.,24.,abs(foldCoord.x)))*smoothstep(9.,21.,foldCoord.y);
    float relaxed=smoothstep(.2,4.,browLift)*(1.-smoothstep(.4,4.2,foldCoord.z));
    // Above the outer brow the raised ridge slopes up to the temple.
    float browBand=smoothstep(20.,29.,foldCoord.y-.31*max(0.,abs(foldCoord.x)-27.));
    relaxed*=max(centralLift,browBand)*(1.-smoothstep(51.,64.,foldCoord.y))*smoothstep(52.,80.,R.z);
    if(relaxed>.001){
      float mip=clamp(log2(max(1.,photoScale*5.1)),1.,6.);
      vec3 baseTone=textureLod(map,sampleA.xy,mip).rgb/(1.+field);
      float mid=dot(baseTone,vec3(.26,.61,.13));
      float local=dot(a,vec3(.26,.61,.13));
      baseTone=mix(baseTone,a,smoothstep(.12,.35,(mid-local)/max(.06,mid)));
      a=mix(a,baseTone,.9*relaxed);
    }
    vec3 band=a-textureLod(map,sampleA.xy,2.7).rgb/(1.+field);
    float height=dot(band,vec3(.28,.58,.14))*.94*sampleA.z*(1.-ear*.91);
    height*=(1.-.62*whiskers)*(1.-.93*relaxed);
    // A constant filter width in millimetres keeps the same creases
    // during a dolly. Interpolate precomputed slopes rather than taking
    // screen differences of the photographed pores and eyelashes.
    vec3 slopes=(texture2D(contourMap,sampleA.xy).xyz*255.-128.)/362.;
    vec2 texels=vec2(textureSize(contourMap,0))/photoScale;
    vec2 plane=vec2(abs(R.x),R.y);
    float eyeZone=length((plane-vec2(33.,5.))*vec2(.51,.89));
    float mouthZone=length((plane-vec2(0.,-71.))*vec2(.44,.97));
    float smoothMask=smoothstep(7.,15.,eyeZone)*smoothstep(10.,19.,mouthZone);
    float faceRelief=sampleA.z*smoothstep(45.,79.,R.z)*(1.-ear)*(1.-whiskers);
    float faceWeight=faceRelief*(.24+.76*smoothMask);
    float stubbleMask=float(beardMatch)*smoothstep(35.,63.,-R.y-.23*max(0.,27.-plane.x));
    stubbleMask=max(stubbleMask,float(beardMatch)*smoothstep(46.,56.,-R.y)*smoothstep(99.,108.,R.z));
    faceWeight*=(1.-.9*stubbleMask)*(1.-.94*relaxed);
    // Strain in the moving surface, relative to the same patch at rest.
    // Existing wrinkles darken a little under compression and relax on
    // extension. Bound the response on near edge-on triangles and lips.
    float area=length(cross(dFdx(P),dFdy(P)));
    float baseArea=length(cross(dFdx(R),dFdy(R)));
    float compression=clamp(1.-area/max(.0001,baseArea),-.26,.26);
    faceWeight*=1.+1.53*compression;
    float folds=slopes.b*faceWeight;
    float coatAmount=sat(build-2.);
    if(section.z>0.) coatAmount=smoothstep(-3.,3.,(mat3(viewMatrix)*P).y-section.y);
    #ifdef PLASTER
      coatAmount=0.;
    #endif
    float ivory=1.-coatAmount;
    height=height*.28*(1.-ivory)+fiberHeight*poreDepth*(1.-ivory*.85);
    ao*=1.+2.*min(folds,0.)*detail*ivory;
    vec3 sx=dFdx(P),sy=dFdy(P);
    vec3 dx=cross(sy,n),dy=cross(n,sx);
    float det=dot(sx,dx);
    vec3 gradient=(dx*dFdx(height)+dy*dFdy(height))*sign(det)/max(.005,abs(det));
    vec2 grad=slopes.xy*texels;
    vec3 creaseNormal=(dx*dot(grad,dFdx(sampleA.xy))+dy*dot(grad,dFdy(sampleA.xy)))*sign(det)/max(.005,abs(det));
    // Use a second, wider support for cheek relief. The slopes already
    // represent one millimetre. Only their sampling radius changes.
    float broadMip=clamp(log2(max(1.,photoScale*3.7)),.0,6.);
    vec2 broadSlope=(textureLod(contourMap,sampleA.xy,broadMip).rg*255.-128.)/362.;
    vec2 broadGrad=broadSlope*texels;
    vec3 broadNormal=(dx*dot(broadGrad,dFdx(sampleA.xy))+dy*dot(broadGrad,dFdy(sampleA.xy)))*sign(det)/max(.005,abs(det));
    float cheekPad=smoothstep(12.,24.,plane.x)*(1.-smoothstep(48.,68.,plane.x))
       *smoothstep(-49.,-33.,plane.y)*(1.-smoothstep(-14.,-4.,plane.y));
    gradient+=creaseNormal*faceWeight*mix(.77,2.1,ivory);
    gradient+=broadNormal*faceWeight*(.38+2.13*cheekPad+.74*ivory);
    // Resolve the gradient on the moving, identity-dependent surface.
    vec2 qFold=foldCoord.xy;
    float lift=foldCoord.z;
    float above=smoothstep(31.,39.,qFold.y);
    float center=1.-smoothstep(8.,22.,abs(qFold.x));
    float cheekLift=smoothstep(.38,5.4,lift);
    float highFold=smoothstep(.19,3.3,lift*(1.+.08*max(0.,qFold.y-40.)));
    float push=smoothstep(.09,2.7,-lift);
    float outerEye=smoothstep(38.,53.,abs(qFold.x))*smoothstep(-32.,-7.,qFold.y);
    float underEye=smoothstep(-31.,-15.,qFold.y)*(1.-smoothstep(-5.,2.,qFold.y));
    float sideCreases=max(underEye,outerEye);
    float rise=mix(.42+.77*cheekLift,.12+1.31*smoothstep(.14,2.1,lift),sideCreases);
    rise=mix(rise,.07+push*1.88,smoothstep(1.,11.,qFold.y)*center);
    rise=mix(rise,.05+highFold*1.93,above);
    // Extra compression follows the local lift of each brow.
    float frontalis=smoothstep(17.,25.,qFold.y)*(1.-smoothstep(29.,37.,qFold.y));
    float activated=smoothstep(6.3,10.,lift);
    rise+=.96*frontalis*activated;
    float contraction=mix(furrow.x,furrow.y,smoothstep(-8.,8.,qFold.x));
    float corrugation=smoothstep(.015,.475,contraction);
    float noseRoot=smoothstep(-1.,5.,qFold.y)*(1.-smoothstep(21.,36.,qFold.y))*(1.-smoothstep(8.,19.,abs(qFold.x)));
    // The corrugator draws the brows together, deepening the paired
    // folds over the bridge. The frontalis lifts the brows and shortens
    // the forehead vertically. Handle both actions independently so a
    // lifting brow can smooth the bridge without erasing the upper arcs.
    float elevation=smoothstep(4.,10.,lift);
    float foreheadBand=smoothstep(17.,31.,qFold.y)*(1.-smoothstep(35.,46.,qFold.y));
    float effort=max(smoothstep(.6,4.1,lift),smoothstep(.0,.24,contraction));
    float pinchRise=mix(.08,.95-.44*elevation,effort)+corrugation*(.89+compression)+.34*push;
    rise=mix(rise,pinchRise,noseRoot);
    rise=mix(rise,.06+2.82*activated,foreheadBand*(1.-smoothstep(29.,51.,abs(qFold.x))));
    rise*=1.-.59*corrugation*smoothstep(22.,33.,qFold.y)*(1.-smoothstep(48.,66.,qFold.y));

    // Both brow lowering and a steep central lift compress the
    // bridge. Activate the vertical banks independently from the
    // horizontal folds across the upper forehead.
    // An input that resolves the native lines already carries some
    // of their shadow. Also suppress new relief on an elevated input.
    float coarseInput=1.-smoothstep(1.1,2.08,photoScale);
    float supplement=mix(.14,1.,coarseInput)*(1.-.68*smoothstep(1.,6.,browLift));
    float reliefBlend=roomOn && mode!=1 ?
        supplement*(1.-incidentAmount)*sat(build-6.)*coatAmount:0.;
    float bridgeLift=smoothstep(5.25,9.4,lift);
    float medial=smoothstep(3.,10.,qFold.y)*(1.-smoothstep(20.,29.,qFold.y))*
                 (1.-smoothstep(7.,16.,abs(qFold.x)));
    float bridgePress=reliefBlend*medial*max(bridgeLift,.65*corrugation);
    float frontBand=reliefBlend*smoothstep(18.,27.,qFold.y)*(1.-smoothstep(39.,51.,qFold.y))
        *(1.-smoothstep(17.,41.,abs(qFold.x)));
    rise+=0.12*frontBand*smoothstep(4.,8.8,lift);
    rise*=1.-0.78*reliefBlend*above*(1.-smoothstep(2.,6.,lift))*(1.-corrugation);
    float lipRegion=(1.-smoothstep(16.,29.,abs(qFold.x)))*(1.-smoothstep(-58.,-48.,qFold.y));
    rise=mix(rise,.63,lipRegion);
    float offset=max(.48*underEye,.19*center*smoothstep(1.,10.,qFold.y));
    float activity=(rise+(.12+.46*ivory)*offset)*smoothstep(36.,78.,R.z)*(1.-ear);
    vec3 engraved=texture2D(foldMapTex,(qFold+vec2(80.,110.))/vec2(160.,192.)).rgb;
    // At the glabella the vertical pull of the inner brow collects
    // tissue into a pair of broad, diverging pads. Estimate the resting
    // trough from the fold atlas and retain a gap between the two pads.
    float glabella=smoothstep(2.,12.,qFold.y)*(1.-smoothstep(21.,31.,qFold.y));
    float strainLift=smoothstep(4.9,8.24,lift);
    float padPress=reliefBlend*glabella*max(strainLift,.65*corrugation)*(1.-smoothstep(10.,21.,abs(qFold.x)));
    float padWidth=2.89;
    float bankSide=smoothstep(-1.5,1.5,qFold.x)*2.-1.;
    float tiltPad=.13+.065*bankSide;
    float spanPad=8.04+tiltPad*(qFold.y-14.)+.45*sin(.28*qFold.y+.11*qFold.x);
    float offsetPad=(abs(qFold.x)-spanPad)/padWidth;
    float turnPad=exp(-.5*offsetPad*offsetPad);
    float rootPad=(qFold.x+.62-.061*(qFold.y-15.))/2.45;
    float innerPad=exp(-.5*rootPad*rootPad);
    float lateralSlope=-offsetPad*turnPad*bankSide;
    float valley=padPress*sat(engraved.b*1.46);
    vec2 derivative=(engraved.rg*255.-128.)/170.;
    vec2 alongPad=vec2(lateralSlope-.67*rootPad*innerPad,
        -tiltPad*lateralSlope*bankSide-.053*(qFold.y-15.)*turnPad);
    derivative+=0.171*alongPad*padPress/max(.35,activity);
    vec3 localSlope=(dx*dot(derivative,dFdx(qFold))+dy*dot(derivative,dFdy(qFold)))*sign(det)/max(.01,abs(det));
    gradient+=localSlope*activity*(1.04+.54*ivory);
    float creaseDepth=activity*engraved.b*detail;
    gradient*=min(1.,(.42+.46*max(noseRoot*corrugation,bridgePress))/max(.001,length(gradient)));
    n=normalize(n-gradient*detail);
    neck*=1.+.048*(noise(sheet*.093)-.5)+.066*(noise(sheet*.042)-.5);

    vec3 skin=neck*(1.-coverage)+a*sampleA.z+b*sampleB.z;
    // Dark values on the turning side of the head come from a
    // foreshortened patch of the input. Separate its broad shadow
    // from the detail attached to the measured skin.
    float patchSide=smoothstep(45.,69.,abs(R.x))*(1.-smoothstep(60.,88.,R.z));
    patchSide*=smoothstep(-31.,-6.,R.y)*(1.-smoothstep(21.,61.,R.y))*(1.-ear);
    float sideTone=R.x<0.?shading.x:shading.y;
    patchSide*=longLocks?.32:1.;
    float eyeTone=R.x<0.?shading.z:shading.w;
    float recovery=patchSide*max(0.,.70-sideTone)*smoothstep(.30,.5,sideTone);
    skin+=complexion*recovery;
    // Detect the discontinuity where the input's dark, out-of-focus
    // lashes can project past the mesh corner. Ramp back to the fitted
    // complexion before albedo conversion. Keep existing pigment detail.
    if(roomOn && R.z>56. && abs(R.y)<15.){
      float delta=abs(R.x)-eyeCenter.x;
      float outer=smoothstep(8.,14.,delta)*(1.-smoothstep(18.,26.,delta));
      float edge=1.-smoothstep(3.,10.,abs(R.y-.78));
      float atten=smoothstep(56.,71.,R.z)*coverage*(1.-incidentAmount);
      float glaze=1.-smoothstep(1.25,3.6,photoScale);
      float replace=atten*edge*outer*glaze*0.87;
      vec3 tint=complexion*(.86+.19*sideTexture);
      // Carry the original luminance along this edge so that the
      // corner stays recessed, even under a strong lateral key.
      vec3 luma=vec3(.25,.64,.11);
      float ratio=dot(skin,luma)/max(.07,dot(tint,luma));
      float preserve=max(ratio,mix(.116,.851,ratio));
      skin=mix(skin,tint*preserve,replace);
    }
    // Folded ear surfaces have little usable frontal texture. Retain the
    // measured tone but let the GNM helix and concha carry the relief.
    #ifdef DEFERRED_SKIN
      float pinnaMask=storedShell.x;
      float occluded=storedShell.y;
      float ridges=storedShell.z;
      n=normalize(n-storedNormal*detail);
    #else
      vec3 foldMap=texture2D(pinnaMap,pinnaCoord.xy).rgb;
      float pinnaMask=ear*smoothstep(.0,.68,pinnaCoord.z);
      float occluded=foldMap.g*pinnaMask;
      float ridges=foldMap.b*pinnaMask;
      float tissueHeight=11.42*(foldMap.r-.502)*pinnaMask;
      vec3 foldGradient=(dx*dFdx(tissueHeight)+dy*dFdy(tissueHeight))*sign(det)/max(.005,abs(det));
      n=normalize(n-foldGradient*detail*min(1.04,1.14/max(.001,length(foldGradient))));
    #endif
    skin=mix(skin,neck*vec3(1.012,.926,.883),ear*.87);
    skin*=1.+detail*(.61*ridges-.83*occluded);
    // Keep the mottling of the inferred skin through the ear lobule.
    skin*=1.+ear*(.132*sideTexture+.039*(noise(sheet*.26)-.5));
    ao*=1.-.96*occluded*detail;
    coverage*=1.-.88*ear;
    ao*=1.-.067*ear;
    float neckBlend=1.-coverage;
    albedo=pow(max(skin,vec3(.001)),vec3(2.2));
    albedo*=vec3(1.,.995,1.02)/(1.32-.61*dot(skin,vec3(.3,.52,.18)));
    #else
    vec3 skin=texture2D(map,vUv).rgb;
    if(!male)skin=mix(texture2D(baseSkin,vUv).rgb,skin,.23*detail);
    float neckBlend=(1.-smoothstep(-92.,-52.,R.y))*(1.-smoothstep(26.,62.,R.z));
    skin=mix(skin,male?vec3(.47,.297,.224):vec3(.768,.544,.448),neckBlend);
    albedo=pow(skin,vec3(2.2))*vec3(1.,.94,.94);
    albedo*=mix(vec3(1.),vec3(1.3,1.28,1.15),float(male));
    #endif
    #ifdef PORTRAIT
    // Reduce the edge of the photographed hair in the isolated skin pass.
    if(groomFill<1.){
      float edgeMask=smoothstep(59.,88.,R.y)+smoothstep(49.,71.,abs(R.x))*smoothstep(12.,43.,R.y);
      albedo=mix(albedo,pow(neck,vec3(2.2)),sat(edgeMask)*(1.-groomFill));
    }
    #endif
    albedo*=vec3(melanin,pow(melanin,1.35),pow(melanin,1.47));
    vec2 uv=vUv*2048.;
    vec3 tangent=normalize(cross(n,vec3(0.,.99,.1)));
    vec3 bitangent=cross(n,tangent);
    #ifdef PORTRAIT
    float grain=(sideTexture*poreDepth+.085*fine.a+.058*coarse.a)*(1.-.23*faceWeight);
    // Tangential relief scatters the window across a cheek. Give
    // small, well observed spots a stronger lobe where the original
    // inset was too small to resolve them individually.
    float cheekDetail=cheekPad*(1.-smoothstep(1.5,3.35,photoScale))*coverage;
    grain+=cheekDetail*(.41*tissue.g+.14*sideTexture);
    vec2 reliefXY=vec2(fine.a,coarse.a)*(1.+1.22*cheekDetail);
    albedo*=1.+detail*tissue.b*poreDepth*vec3(.18,-.014,-.057);
    #else
    float speck=noise(uv*1.6)-.5;
    float pore=noise(uv*.75)-.5;
    float variation=noise(uv*.23)-.5;
    vec2 reliefXY=vec2(speck+variation*.3,pore);
    if(male)reliefXY+=(texture2D(relief,vUv).gr-.5)*vec2(2.8,-2.8)*(1.-neckBlend);
    float grain=speck*.12+pore*.13+variation*.11;
    #endif
    albedo*=1.+grain*detail;
    #ifndef PORTRAIT
    if(R.z<96.&&abs(R.x)<24.&&abs(R.y+70.)<13.)albedo*=.18;
    #endif
    n=normalize(n+detail*.093*(tangent*reliefXY.x+bitangent*reliefXY.y));
    float lips=(1.-smoothstep(5.,11.,length(vec2(R.x*.31,(R.y+71.)))))*smoothstep(93.,110.,R.z);
    float cheek=1.-smoothstep(11.,29.,length(vec2(abs(R.x)-44.,R.y+26.)));
    #ifndef PORTRAIT
    albedo*=1.+vec3(.1,-.13,-.10)*cheek;
    albedo=mix(albedo,albedo*vec3(1.19,.79,.93),lips);
    #else
    ao=mix(ao,1.,coverage*.72);
    ao*=1.-min(.44,creaseDepth*(.32+.13*ivory));
    albedo*=1.-noseRoot*corrugation*.223*engraved.b*detail;
    // The nasal cavities and inner lips have no usable projected color.
    if (abs(R.x)<23. && R.z>91. && R.y< -27. && R.y> -89.)
       albedo*=mix(.095,1.,smoothstep(.02,.71,coverage));
    #endif
    float eyes=exp(-pow(length(vec2((abs(R.x)-33.)*.69,R.y-2.))*.083,2.))*smoothstep(57.,80.,R.z);
    ao=pow(max(ao,.001),.85)*(1.-eyes*.18);
    #ifdef PORTRAIT
      // The original image already carries a diffuse socket shadow.
      // Avoid applying a second fixed contact shadow in observed areas.
      ao/=1.-.18*eyes*coverage;
    #endif
    // Soft projected shadow of the moving chin and occlusion at the rib band.
    vec3 chin=turn*vec3(0.,-52.,88.)+vec3(0.,-54.,2.);
    vec3 ray=chin-P;
    float shoulder=smoothstep(79.,129.,-R.y)*(1.-smoothstep(44.,75.,R.z));
    float shade=(1.-smoothstep(21.,89.,length(ray-l*max(dot(ray,l),0.))));
    ao*=1.-shoulder*(.24+.35*shade+.18*smoothstep(-180.,-115.,R.y));
    ao*=.26+.74*smoothstep(0.,10.,neckHeight);
    ao*=1.+smoothstep(107.,144.,-R.y)*0.282;
    #ifdef PORTRAIT
    // Both neck masks vanish above the jaw and in front of the throat.
    // Leave the height derivatives outside the branch, so fragment
    // quads that straddle the boundary still see their neighbors.
    // The crease between the thyroid and cricoid rings slides
    // slightly with the jaw. Work in millimeters on the neck.
    float thyroid=0.,notch=0.,neckArc=0.;
    float neckRelief=0.,column=0.,muscle=0.,secondHead=0.;
    if(R.y < -39. && R.z < 77.) {
      // The visible throat is typically 130–185 mm below the eye line.
      // Evaluate the two heads of the sternocleidomastoid on a curved sheet
      // that narrows towards the clavicles. The skin slides with the pose.
      float throat=smoothstep(72.,126.,-R.y)*(1.-smoothstep(48.,77.,R.z));
      // The back of the mandible shades the side of the neck. Carry
      // the larger muscle from below the ear to the sternum.
      float upper=smoothstep(39.,88.,-R.y)*(1.-smoothstep(25.,62.,R.z));
      float arc=53.*atan(R.x,R.z+14.);
      float lengthwise=-R.y;
      float across=abs(arc);
      float front=1.-smoothstep(61.,118.,across);
      float cord=across-20.-.58*(175.-lengthwise)+.8*sin(arc*.062+lengthwise*.055);
      float insertion=cord-6.-.26*max(0.,lengthwise-118.);
      secondHead=exp(-pow(abs(insertion)*.11,2.));
      muscle=exp(-pow(abs(cord)*.092,2.));
      float valley=exp(-pow(abs(cord+13.)*.088,2.));
      float larynx=exp(-pow(across*.067,2.)-pow(abs(lengthwise-156.)*.079,2.));
      float fossa=exp(-pow(across*.056,2.)-pow(abs(lengthwise-185.)*.096,2.));
      vec2 cylindrical=vec2(arc,lengthwise);
      float skew=.037*arc+.0038*across*across+1.28*sin(arc*.124+lengthwise*.079);
      float rings=lengthwise+skew+.74*noise(cylindrical*.133)+.41*noise(cylindrical*.359);
      float high=rings-148.-1.72*sin(arc*.079),mid=rings-160.3+.124*arc,lower=rings-174.-1.82*sin(.094*arc);
      float lines=.89*exp(-abs(high)*.98)+exp(-abs(mid)*1.11)+.66*exp(-abs(lower)*1.19);
      float breakup=.38+.62*noise(cylindrical*vec2(.069,.218));
      float grainLine=noise(vec2(arc*.133,rings*1.37))-.5;
      float micro=(noise(cylindrical*vec2(.75,1.18))-.5);
      float bands=lines*breakup*(.6+.31*noise(cylindrical*.036));
      float muscleHeight=front*(max(throat,upper)*(2.46*muscle+1.17*secondHead-1.84*valley)+throat*(2.46*larynx-2.49*fossa));
      neckArc=arc;
      float pivotHeight=171.+clamp((-lowerChin.y-119.)*.16,-2.,3.);
      float shelf=lengthwise-pivotHeight+.006*arc*arc+.17*skew;
      float center=exp(-arc*arc*.0023);
      float seam=shelf+10.;
      thyroid=center*exp(-shelf*shelf*.02);
      notch=center*exp(-seam*seam*.032);
      muscleHeight+=front*throat*(1.46*thyroid-.68*notch);
      // Compress the narrow horizontal furrows as the chin lowers.
      float pressure=1.+2.4*compression;
      float tuck=throat*front*bands*pressure;
      column=max(upper,throat)*front;
      neckRelief=muscleHeight+column*(0.52*(.08*grainLine+.076*micro))-.68*tuck;
      neckRelief+=column*(.39*noise(cylindrical*vec2(.15,.043))+.071*noise(cylindrical*vec2(.27,.38)));
      albedo*=1.+throat*front*detail*(0.52*(.29*grainLine+.16*micro)+.073*muscle-.15*valley-.15*fossa-.23*bands);
      albedo*=1.-throat*.031;
      // On the lower neck the skin catches a broad, less saturated
      // return from the surface of the lit shoulder.
      albedo*=1.+column*vec3(-.021,.028,.079)*smoothstep(15.,46.,abs(R.x));
      ao*=1.-throat*(.059+.19*bands);
      // The dense patch below the jaw blocks diffuse light from above
      // and a portion of the environment. Evaluate in jaw coordinates
      // so that the patch tracks articulation as well as the neck turn.
      if(beardMatch && beard){
        vec3 pivot=vec3(0.,-54.,2.);
        vec3 nearJaw=(P-pivot-vec3(0.,.79*breath,0.))*turn+pivot;
        vec3 delta=lowerChin-nearJaw;
        vec3 toLight=l*turn;
        vec3 metric=vec3(.59,1.,.65);
        vec3 distanceField=delta*metric;
        float aoLoss=1.-smoothstep(10.,39.,length(distanceField));
        float d=max(dot(toLight,delta),0.);
        float keyLoss=(1.-smoothstep(10.,32.,length((delta-d*toLight)*metric)))*smoothstep(1.,17.,d);
        float receiver=throat*smoothstep(-2.,17.,delta.z);
        // Don't count the indirect component twice where the beard
        // already shadows the skin. Keep the key directional.
        ao*=1.-receiver*(.21*aoLoss+.24*keyLoss*(.45+.55*sat(dot(n,l))));
      }
      float behindEar=upper*smoothstep(39.,70.,across)*(1.-smoothstep(111.,139.,-R.y));
      ao*=1.-.27*behindEar;
      albedo*=1.-.075*behindEar;
      albedo*=1.+column*(.17*sideTexture+.049*(noise(sheet*.19)-.5));
    }
    vec3 undulation=(dx*dFdx(neckRelief)+dy*dFdy(neckRelief))*sign(det)/max(.005,abs(det));
    n=normalize(n-undulation*detail*min(.91,.48/max(.01,length(undulation))));
    #else
    float fold=R.y+3.1*cos(R.x*.05)+.122*R.x;
    float throat=shoulder*smoothstep(12.,43.,R.z)*(1.-smoothstep(36.,68.,abs(R.x)));
    float cartilage=exp(-pow(abs(R.x)*.066,2.)-pow(abs(R.y+128.)*.08,2.));
    float tendon=exp(-pow(abs(abs(R.x)-29.+(R.y+135.)*.22)*.12,2.));
    float crease=fold+1.52*noise(R.xy*.108)+.35*noise(R.xy*.41);
    float striae=(noise(vec2(R.x*.13,crease*2.7))-.5)*.115+(noise(R.xy*1.58)-.5)*.095;
    albedo*=1.+throat*(striae+.066*tendon-.11*cartilage-.15*exp(-abs(crease+128.)*1.15)-.12*exp(-abs(crease+137.)*1.4));
    n=normalize(n+throat*vec3(.034*R.x*cartilage+.01*tendon*sign(R.x),striae*.9+.11*sin(crease*1.4)*exp(-abs(crease+130.)*.112),0.));
    albedo*=1.-shoulder*(.13*exp(-abs(fold+147.)*.8)+.07*exp(-abs(fold+156.)*.85));
    #endif
    #ifdef PORTRAIT
    // The sideburns begin 4 mm below the eye line. At extreme
    // lateral positions the jaw ramp can extend above this limit.
    if((beard||beardMatch) && (R.y<0. || abs(R.x)>112.)){
    #else
    if(male&&beard){
    #endif
      float x=abs(R.x),z=R.z,y=-R.y;
      float side=smoothstep(51.,65.,x)*smoothstep(4.,35.,y);
      float chin=smoothstep(76.,98.,y)*smoothstep(37.,60.,z);
      float jaw=smoothstep(41.,62.,y-(66.-x)*.78)*smoothstep(14.,31.,x);
      float stache=(1.-smoothstep(19.,34.,x))*smoothstep(44.,50.,y-x*.16)*(1.-smoothstep(55.,61.,y-x*.14))*smoothstep(95.,110.,z);
      float corners=smoothstep(24.,35.,x)*(1.-smoothstep(35.,43.,x))*smoothstep(54.,65.,y);
      float fuzz=max(max(max(side,jaw),max(corners,chin)),stache)*smoothstep(8.,33.,z)*(1.-smoothstep(110.,123.,y));
      #ifdef PORTRAIT
      if(beardMatch){
        float hint=sat(fuzz+.16*max(chin,jaw))*(1.-ear);
        vec3 base=pow(complexion,vec3(2.2));
        // Retain the clean-shaven base during growth. Blend the coat
        // on the skin along with the actual 3D hairs, including the
        // occlusion and pigment changes at the ends of the jaw.
        vec3 originalSkin=albedo;
        vec3 shaved=albedo;
        float grown=beard?smoothstep(4.23,5.,build):0.;
        if(grown<1.){
          float upperLip=(1.-smoothstep(22.,37.,x))*smoothstep(43.,51.,y-.23*x)*(1.-smoothstep(63.,69.,y-.14*x));
          float chinShadow=smoothstep(75.,88.,y)*smoothstep(37.,62.,z);
          float jawline=smoothstep(30.,46.,x)*smoothstep(25.,61.,y);
          float removal=max(max(upperLip,chinShadow),max(jawline,hint));
          // Hidden skin needs both pigment variation and volume while
          // the whiskers grow in. Keep a little of the low-frequency
          // photographed shading and avoid an abrupt cut at the lip.
          float grainMask=.83+.63*grain+.09*sideTexture+.05*noise(sheet*.18);
          float contour=smoothstep(85.,104.,z)*(1.-smoothstep(33.,54.,x));
          vec3 bare=base*grainMask*mix(.67,.95,contour);
          if(section.z>0.) {
            // Under the shaved layer, continue the slope of the mouth
            // corners down to the chin pad. Use measured complexion and
            // surface detail, keeping the groove below the lower lip.
            float bottom=exp(-pow(abs(y-85.+.004*x*x)*.167,2.));
            float roll=exp(-pow(abs(y-97.+.006*x*x)*.135,2.));
            float central=1.-smoothstep(11.,26.,x);
            float line=abs(x-26.4-.205*(y-68.));
            float corner=(1.-smoothstep(.3,6.5,line))*smoothstep(47.,69.,y)*(1.-smoothstep(74.,91.,y));
            float shaving=smoothstep(30.,91.,z)*(1.-smoothstep(99.,122.,y));
            float hollow=1.-.48*corner-.62*bottom*central+.31*roll*central;
            bare*=mix(1.,hollow*clamp(.84+1.64*grain+.42*sideTexture+.146*(noise(sheet*1.09)-.5),.35,1.39),shaving);
          }
          float edge=1.-.74*smoothstep(8.,15.,abs(y-66.))*(1.-smoothstep(18.,36.,x));
          shaved=mix(originalSkin,bare,removal*(.71+.17*edge));
        }
        if(grown>0.) {
          // Continue the beard into the hidden cheek with the same physical
          // scale as the whiskers. The grain is fixed to the unposed jaw.
          float under=smoothstep(12.,41.,y)*smoothstep(53.,68.,x)*smoothstep(8.,19.,z)*(1.-smoothstep(46.,69.,z));
          float spread=max(hint,under*(1.-ear))*(1.-coverage*.94);
          vec2 flow=vec2(sheet.x-.19*sheet.y*sin(sheet.x*.084),sheet.y);
          float tufts=noise(flow*vec2(.14,.062));
          float fuzziness=noise(flow*vec2(1.74,.37))+.39*noise(flow*vec2(.72,.16));
          float fiber=.62*tissue.g+.35*tissue.r+fuzziness-.65;
          vec3 undercoat=vec3(.024,.018,.016)*max(.08,.58+tufts*.83+fiber*1.32);
          undercoat+=vec3(.11)*smoothstep(.32,.76,fiber)*(.22+tufts);
          albedo=mix(albedo,undercoat,spread);
          // Carry unresolved pale fibers through the undercoat. This
          // part of the pigment stays visible between the whiskers.
          vec3 softSilver=vec3(.34,.345,.33)*max(.14,.69+.49*fiber+.38*(tufts-.5));
          // Keep the separation between the lower lip, the short tuft
          // below it and the long whiskers under the chin. A low-res
          // photograph mixes the bright tips with the much darker roots.
          float tuft=(1.-smoothstep(4.,22.,x))*smoothstep(78.,85.,y)*(1.-smoothstep(93.,102.,y))*smoothstep(64.,92.,z);
          // At small image sizes, projected silver tips blur over the
          // strip of skin directly below the lip. Recover the darker
          // roots there and let pale flanks follow the local evidence.
          float cleft=1.-smoothstep(4.,24.,x+3.*(tufts-.5));
          float onset=smoothstep(97.,106.,y+8.1*tufts+smoothstep(14.,28.,x)*8.-5.3*cleft);
          float flank=localSilver*hint*onset;
          float rootsMask=hint*smoothstep(81.,91.,y)*(1.-smoothstep(105.,121.,y));
          vec3 rootTone=mix(undercoat*.75,base*(.35+.25*tufts),.72*(1.-tuft));
          float shortCoat=1.-smoothstep(25.,42.,x);
          albedo=mix(albedo,rootTone,rootsMask*shortCoat*(1.-onset)*.92);
          albedo=mix(albedo,softSilver,flank*(1.-.81*cleft));
          albedo=mix(albedo,mix(base*.39,undercoat,.53),tuft*.68);
          albedo+=base*(.24+.32*fiber)*tuft*tufts;
          albedo=mix(albedo,base*(.48+.24*tufts+.21*fiber),hint*.26*(1.-onset)*smoothstep(23.,42.,x));
          // Fill gaps under the moustache at thumbnail resolutions
          // without altering the contour of the lips.
          float lowRes=1.-smoothstep(1.3,3.8,photoScale);
          albedo=mix(albedo,undercoat,.91*lowRes*stache*hint);
          // Fine projected facial hair can retain strong contrast along
          // the top lip. Smooth the chroma without dulling lip motion.
          float lipEdge=lowRes*(1.-smoothstep(25.,34.,x))*smoothstep(53.,59.,y)*(1.-smoothstep(65.,71.,y))*smoothstep(95.,109.,z);
          albedo=mix(albedo,base*.34,.33*lipEdge);
          // Break up a hard projected line below the moustache with
          // sparse darker hairs running down from the philtrum.
          float whisker=noise(vec2(1.31*(R.x-.22*sign(R.x)*y),y*.16));
          float ends=smoothstep(54.,60.,y-.14*x)*(1.-smoothstep(61.,67.,y-.1*x+2.*whisker));
          float sweep=ends*(1.-smoothstep(21.,32.,x))*smoothstep(87.,107.,z);
          albedo=mix(albedo,undercoat*.94,sweep*(.21+.51*whisker)*lowRes);
          float gully=smoothstep(23.,36.,x)*smoothstep(51.,67.,y)*(1.-smoothstep(80.,107.,y));
          float topLipShade=max(gully,stache)*(1.-smoothstep(45.,61.,x));
          float keyPower=dot(keyColor,vec3(.23,.65,.12));
          float lowKey=1.-smoothstep(.96,2.1,keyPower);
          albedo*=1.-.58*lowKey*max(topLipShade,tuft)*hint;
          albedo*=1.-.36*lowKey*rootsMask*shortCoat*onset;
          // Light scattered through the stubble reveals some warm skin
          // between the less dense shafts in the cheek transition.
          float cheekEdge=smoothstep(43.,72.,x)*smoothstep(9.,32.,y)*(1.-smoothstep(52.,79.,y))*(1.-ear);
          float outer=smoothstep(13.,32.,z)*(1.-smoothstep(56.,84.,z));
          float cosine=sat(dot(normalize(turn*vec3(sign(R.x),.04,.41)),l));
          albedo+=base*(roomOn?.46:.13)*cheekEdge*outer*cosine*(.44+.92*tufts);
          albedo*=1.-.41*lowKey*max(0.,tuft-hint*.45);
          // Recover skin between the short central tuft and the downward
          // sweep of the moustache. Sample the input at rest so changes
          // in expression or illumination cannot shift the boundary.
          float bowOut=(y-85.)*.24;
          float ledge=smoothstep(8.,19.,x+.34*bowOut+1.6*fiber)*(1.-smoothstep(24.,32.,x+bowOut));
          ledge*=smoothstep(79.,85.,y+1.2*fiber)*(1.-smoothstep(91.,100.,y+4.*tufts+bowOut))*smoothstep(75.,95.,z);
          vec3 pigment=(a*sampleA.z+b*sampleB.z)/max(.001,coverage);
          float chroma=(pigment.r-pigment.b)/max(.07,pigment.r);
          float skinShare=smoothstep(.14,.44,chroma)*sat(coverage*1.6);
          float bridge=ledge*(.39+.54*skinShare)*(.62+.38*lowRes);
          float chinSkin=(1.-smoothstep(12.,24.,x))*smoothstep(88.,95.,y+2.2*tufts)
             *(1.-smoothstep(95.,103.,y+1.6*tufts))*(1.-smoothstep(.12,.86,localSilver));
          vec3 skinTone=base*vec3(.86,1.18,1.43)*(.9+.78*grain+.37*fiber);
          albedo=mix(albedo,skinTone,bridge);
          albedo=mix(albedo,skinTone*(.38+.27*skinShare),chinSkin*(.32+.22*skinShare));
          // Pale tips bunch above a darker layer. The undercoat continues
          // those crossings at a scale that survives a reduced strand count.
          float swath=flank*(1.-.63*cleft);
          float tuftMix;
          if(roomOn){
            // Vary the direction of fine hairs between small locks.
            // A common sinusoid makes a repeating comb in the shadow.
            vec2 strand=vec2(sheet.x-y*.23*sign(R.x)+.58*(tufts-.5),y+.43*R.z);
            float crossHair=noise(strand*vec2(.95,.31)+vec2(2.*fiber,.29*tufts));
            float baseTone=max(.09,1.+1.54*(crossHair-.5)+.87*(tufts-.5)+.53*fiber);
            tuftMix=baseTone*(.65+.35*smoothstep(95.,115.,y));
          }else{
            vec2 wave=vec2(R.x-.3*sign(R.x)*y,y);
            float crimp=sin(.98*wave.y+1.6*tufts);
            float streak=noise(vec2(wave.x*1.12+1.1*crimp,.28*y));
            tuftMix=max(.14,.56+1.85*(streak-.32)+.44*fiber);
          }
          albedo*=mix(vec3(1.),vec3(.94,1.06,1.16)*tuftMix,swath);
          // Resolve the hollow beside the mouth. Ambient light enters
          // the cheek between the two darker bands at the moustache
          // corner and the outer jaw, especially at grazing incidence.
          float seam=smoothstep(34.,45.,x+.68*fiber)*(1.-smoothstep(51.,61.,x))
              *smoothstep(34.,59.,y)*(1.-smoothstep(74.,91.,y))*smoothstep(39.,73.,z);
          float source=smoothstep(1.31,2.04,keyPower);
          // With no room map the diffuse fill represents the whole
          // environment. It reaches up under the chin. Only apply
          // the deep occlusion correction with directional room light.
          float ambient=roomOn?0.:1.;
          float skylight=source*(.42+.58*cosine);
          albedo+=vec3(.169,.172,.154)*skylight*seam*max(.06,.65+.86*fiber+.35*tufts);
          float groove=smoothstep(24.,33.,x)*(1.-smoothstep(33.,40.,x))
              *smoothstep(55.,65.,y)*(1.-smoothstep(79.,95.,y));
          albedo*=1.-(.22+.58*lowKey)*groove*(1.-.61*ambient);
          float hollowTint=(1.-smoothstep(8.,21.,x))*smoothstep(88.,99.,y)*(1.-smoothstep(100.,114.,y));
          albedo*=1.-.63*lowKey*hollowTint*(1.-ambient);
          albedo+=source*vec3(.061,.062,.072)*stache*(.94+.71*fiber);
          // At low input resolution the light edge of the moustache
          // often bakes a hard rim over the lip. Break it into the
          // same swept clusters as the filaments above the mouth.
          float border=smoothstep(55.,61.,y)*(1.-smoothstep(64.,68.,y-.13*x))
              *(1.-smoothstep(18.,31.,x))*smoothstep(88.,110.,z);
          albedo=mix(albedo,undercoat*(.77+.77*source),border*lowRes*(.09+.24*whisker));
          albedo*=1.-.39*lowKey*stache;
          float rolling=swath*smoothstep(87.,102.,y)*(1.-smoothstep(106.,120.,y));
          albedo*=1.-.61*lowKey*rolling*(1.-ambient);
          albedo+=ambient*(vec3(.081,.077,.072)*swath+base*(.39*hollowTint+.12*tuft+.096*seam+.06*stache));
          // Distinguish the short tuft below the moving lip from
          // the long chin hairs. Carry the density around the ends
          // using the observed pale roots and rest-space variation.
          if(roomOn){
            float beardTone=smoothstep(.19,.64,beardSilver);
            // Carry the fine, swept root crossings into the skin layer
            // beneath the shafts. Break up the central part at the
            // philtrum without painting over the opening of the mouth.
            float rootY=y-.16*x+1.5*fiber+1.3*(tufts-.5);
            float roots=smoothstep(43.,49.,rootY)*(1.-smoothstep(56.,63.,rootY))
               *(1.-smoothstep(22.,36.,x))*smoothstep(85.,104.,z);
            if(roots>.001){
              float splay=R.x-sign(R.x)*(.41+.24*tufts)*(y-50.)+.76*tufts;
              float grit=noise(vec2(1.81*splay+.31*fiber,.41*y));
              float crossgrain=noise(vec2(1.01*splay+.32*fiber,.19*y));
              float lock=1.06*(crossgrain-.5)+1.41*(grit-.5)+.36*(tufts-.5);
              float cleave=(1.-smoothstep(3.,10.,x+1.3*fiber));
              float bed=roots*(.47+.53*lowRes);
              albedo*=1.-bed*clamp(.24+.14*source+.26*cleave-.77*lock,-.52,.91);
              float tip=smoothstep(.03,.7,lock)*(1.-.81*cleave);
              albedo+=vec3(.056,.048,.042)*bed*beardTone*tip*(.27+.78*source);
            }
            float whisk=1.-smoothstep(7.,16.,x+3.*(tufts-.5)+2.*fiber);
            whisk*=smoothstep(85.,91.,y)*(1.-smoothstep(94.,102.,y+1.6*fiber));
            // The pale fibers sit above a much darker bed. Use the skin
            // coordinates of the lower lip and keep the variation locked
            // to the pigment and tufts when the mouth opens.
            float bedHeight=y+6.*smoothstep(14.,34.,x)+2.6*fiber+4.*(tufts-.5);
            float bedFall=smoothstep(97.,102.,bedHeight)*(1.-smoothstep(107.,115.,bedHeight));
            float bedWidth=smoothstep(6.,16.,x)*(1.-smoothstep(29.,46.,x));
            float bed=bedWidth*bedFall*beardTone*smoothstep(61.,91.,z)*(.63+.37*smoothstep(.055,.51,localSilver));
            albedo*=vec3(1.)-vec3(.57,.67,.73)*bed*(1.-bridge);
            albedo+=bridge*skinTone*(.26+.15*source)*beardTone;
            float underLip=whisk*beardTone*smoothstep(87.,106.,z);
            vec3 tuftTone=base*vec3(.19,.27,.38)*max(.24,.77+.71*fiber);
            albedo=mix(albedo,tuftTone,.82*underLip);
            // Dense roots self-shadow below the lip. On the underside
            // only the loose tips have a short path to the room light.
            float shortTuft=beardTone*(1.-smoothstep(5.,16.4,x+1.53*fiber+2.*(tufts-.5)))*smoothstep(78.,98.,z);
            float denseRoots=shortTuft*smoothstep(83.,91.,y)*(1.-smoothstep(110.,118.,y+2.*(tufts-.5)));
            float plume=noise(vec2(sheet.x*1.1-.08*y*sign(R.x)+.74*fiber,y*.18+.32*tufts));
            float scatter=mix(.376,.212*smoothstep(92.,101.,y),source);
            float occlusion=denseRoots*scatter*(.29+1.49*plume);
            albedo*=1.-occlusion*vec3(1.,.84,.57);
            float spill=shortTuft*smoothstep(113.,123.,y+2.4*fiber+5.*(tufts-.5));
            float knot=smoothstep(.18,.9,plume+.21*fiber);
            albedo+=vec3(1.,.94,.88)*spill*(.116+.184*source)*(.143+(1.-.143)*knot);
            // Resolve the dark hair bed below the central tuft and the
            // few silver ends crossing it. The field follows the jaw in
            // rest coordinates and keeps the strand edges continuous.
            float parting=beardTone*(1.-smoothstep(6.,17.,x+1.8*(tufts-.5)))*smoothstep(73.,96.,z);
            float depth=parting*smoothstep(101.,109.,y)*(1.-smoothstep(113.,121.,y));
            if(depth>0.){
              float clump=noise(vec2(sheet.x*.38+tufts*.94,y*.092));
              float bristle=noise(vec2(sheet.x*1.12+clump*1.9+.43*fiber,y*.29));
              float exposureBand=smoothstep(.64,.95,.28*clump+.72*bristle);
              float silverEdge=smoothstep(.016,.28,localSilver);
              albedo*=1.-depth*(.19+.34*source+.49*(.5-bristle));
              albedo+=vec3(.19,.194,.185)*depth*silverEdge*exposureBand*(.26+.74*source);
            }
          }
          // Hair interrupts both diffuse light and oily reflections.
          // Only shade photographed cheeks where a 3D shaft overlaps
          // the face. Spare the lighter hairs toward the chin.
          float contact=smoothstep(.015,.44,whiskerCover)*smoothstep(29.,49.,x)
             *(1.-smoothstep(78.,106.,y))*(1.-ear);
          // Short, unresolved grey roots lower the saturation of the
          // red skin between clumps before the key tints the face.
          float greyRoots=smoothstep(.011,.33,whiskerCover)*smoothstep(37.,60.,x)
             *(1.-smoothstep(60.,91.,y))*(1.-ear);
          float ashRoots=greyRoots*smoothstep(.045,.4,beardSilver);
          float diffuse=dot(albedo,vec3(.26,.63,.11));
          albedo=mix(albedo,vec3(diffuse),.71*ashRoots);
          float keyLevel=smoothstep(1.16,2.17,dot(keyColor,vec3(.23,.65,.12)));
          // Recover the complexion in the exposed part of the sideburn.
          // The low-frequency photo can include shadow from the old beard.
          float shaftLine=y+2.3*sin(z*.49-y*.23)+1.9*(tufts-.5);
          float skinGap=smoothstep(50.,63.,x)*(1.-smoothstep(42.,58.,z))*
             smoothstep(4.,12.,z)*(1.-smoothstep(28.,56.,shaftLine))*(1.-ear);
          skinGap*=smoothstep(.09,.38,beardSilver)*0.360;
          if(skinGap>0.){
            vec3 freed=base*clamp(.87+.81*grain+.18*sideTexture+.16*(tufts-.5),.4,1.27);
            albedo=mix(albedo,freed,skinGap);
            contact*=1.-.97*skinGap;
          }
          ao*=1.-(.71-.14*keyLevel)*contact*grown;
        }
        if(grown<1.) albedo=mix(shaved,albedo,grown);
      }else
      #endif
      albedo*=1.-.74*fuzz;
    }
    float shadow=smoothstep(.0,1.,-R.x*(l.x)*.075)*smoothstep(0.,15.,-R.y)*smoothstep(-66.,-36.,R.y)*(1.-smoothstep(12.,31.,abs(R.x)))*smoothstep(85.,105.,R.z);
    ao*=1.-.38*shadow;
    scatter=.19;
    edge=.07;
    float oil=max(.05,.58+grain*3.1*detail+.35*lips)*(1.-eyes*.5);
    shine=keyColor*oil*(.085*spec(n,l,v,25.)+.205*spec(n,l,v,160.))
      +rimColor*oil*(.28*spec(n,rim,v,38.)+.36*spec(n,rim,v,130.));
    shine*=smoothstep(-.24,.38,dot(n,l))*.6+.4;
    #ifdef PORTRAIT
    if (curls) {
      float fade=smoothstep(.0,.83,roots+grain*1.75);
      albedo=mix(albedo,hair*(.6+grain*3.),fade*.95);
      shine*=1.-fade*.85;
    }
    float hairContact=0.;
    if(hasGroom && R.z>6.){
      // The matte is registered in source space. Two radii approximate
      // contact and soft occlusion at the forehead and temples.
      // Follow the rest-space hairline through the animated pose.
      vec2 contactUV=sampleA.xy;
      if (!longLocks && incidentAmount<1. && R.y>35. && abs(R.x)<45. && R.z>34.) {
        float slot=clamp(15.+R.x/3.,0.,29.999);
        int index=int(slot);
        vec2 offset=mix(contactOffset[index],contactOffset[index+1],fract(slot));
        float front=smoothstep(35.,59.,R.y)*smoothstep(34.,57.,R.z);
        float center=1.-smoothstep(12.,29.0,abs(R.x));
        contactUV+=offset*1.19*front*center*(1.-incidentAmount);
      }
      float broad=textureLod(hairShadow,contactUV,4.4).r;
      float fine=textureLod(hairShadow,contactUV,2.2).r;
      float rootShadow=sat(.63*broad+.91*fine)*smoothstep(6.,49.,R.z)*(1.-.07*max(0.,hairline));
      // Under sparse curls, cover progressively less of the warm skin
      // as the projected cone of neighboring hairs narrows.
      hairContact=cropEdge*smoothstep(.014,.45,broad+.12*(fine-broad))*smoothstep(33.,67.,R.y)
                  *smoothstep(18.,60.,R.z)*smoothstep(.016,.073,gray);
      rootShadow*=groomFill;
      hairContact*=groomFill;
      ao*=1.-.74*rootShadow*(longLocks?1.:.68);
      shine*=1.-rootShadow;
      if(cropEdge>.01 && R.y>28. && R.z>19. && mode!=1){
        // Approximate a ray through the fringe at the mean first turn.
        // The wide sample attenuates ambient light. The narrower sample
        // follows the key in head coordinates as the user moves it.
        vec3 k=l*turn;
        vec3 root=R-vec3(0.,15.,-3.);
        float top=smoothstep(55.,146.,R.y);
        float front=smoothstep(24.,76.,R.z)*smoothstep(0.,51.,R.y)*(1.-top);
        root.y-=crown*top+hairline*front;
        root.z+=.38*hairline*front;
        root.x/=1.+.004*crown*top;
        vec3 axis=normalize(root);
        float lit=dot(k,axis);
        vec3 tip=normalize(root+k*(3.1/max(.38,lit)));
        vec2 darkUV=.5+vec2(249.*axis.x,176.*(axis.y-axis.z))/512.;
        vec2 beamUV=.5+vec2(249.*tip.x,176.*(tip.y-tip.z))/512.;
        float dark=textureLod(hairShadow,darkUV,3.1).g;
        float beam=textureLod(hairShadow,beamUV,1.62).g;
        float weight=groomFill*cropEdge*smoothstep(28.,58.,R.y)*smoothstep(19.,47.,R.z);
        float shade=weight*(.39*dark+.66*beam*smoothstep(-.08,.57,lit));
        float pale=smoothstep(.016,.082,gray)*smoothstep(1.22,2.11,keyColor.g);
        shade*=(1.-.83*pale)*(1.-.78*incidentAmount);
        ao*=1.-.63*shade;
        shine*=1.-.75*shade;
      }
    }
    // The frontal photo contains some diffuse light. Dielectric glints
    // travel with the actual view, light and deformed surface normal.
    float bridge=(1.-smoothstep(6.,17.,plane.x))*smoothstep(96.,114.,R.z);
    float cheekbone=exp(-pow(abs(plane.x-40.)*.057,2.)-pow(abs(plane.y+24.)*.087,2.));
    float frontal=smoothstep(29.,58.,plane.y)*(1.-smoothstep(35.,65.,plane.x));
    float polished=max(.92*bridge,max(cheekbone,.62*frontal))*smoothstep(65.,87.,R.z);


    shine*=.48+ear*.038+.98*ridges+.14*column;
    // A broad reflection on moving neck tendons and a sharper one on
    // raised cartilage. Both are subject to the actual shadow map.
    float wet=column*(.33+.16*muscle+.086*secondHead)+ear*(.13+.92*ridges);
    wet*=.88+.2*sat(sideTexture+.45);
    shine+=wet*keyColor*(.082*spec(n,l,v,21.)+.126*spec(n,l,v,80.));
    shine+=wet*rimColor*(.032*spec(n,rim,v,12.)+.13*spec(n,rim,v,63.));
    // Wider cheek response at oblique views. Fade before the ear,
    // under the beard and where the input approaches the hairline.
    float zygoma=exp(-pow(abs(plane.x-42.)*.041,2.)-pow(abs(plane.y+19.)*.059,2.));
    float gloss=max(polished,max(.94*zygoma,.88*lips));
    float reflectionWeight=1.-.38*zygoma-.28*frontal;
    float tissueMask=smoothstep(19.,59.,R.z)*(1.-ear)*(1.-stubbleMask)
       *(1.-.76*eyes)*(1.-smoothstep(53.,89.,R.y));
    float damp=1.-.72*sat(creaseDepth+max(0.,-folds)*3.7);
    float surfaceResponse=clamp(1.+grain*1.1*detail,.59,1.38)*damp;
    // The large-scale surface occludes the rim below the cheekbone.
    // A fold tilting a local normal toward the rim cannot see through it.
    vec3 baseNormal=normalize(N);
    // Keep the portrait kicker on the silhouette. The broader lobe
    // otherwise reaches the camera through folds facing the lens.
    float rimMask=smoothstep(-.10,.27,dot(baseNormal,rim))
        *(1.-smoothstep(.22,.79,dot(baseNormal,v)));
    float sourceMask=smoothstep(-.12,.17,dot(baseNormal,l));
    float oilResponse=skinReflection(n,l,v,gloss,grain*detail);
    vec3 coat=sourceMask*keyColor*oilResponse
        +rimColor*.35*rimMask*skinReflection(n,rim,v,gloss,grain*detail);
    // Recover a vermilion border at thumbnail scale. Use GNM's
    // expression-independent coordinates, so the wet rim travels
    // with the tissue when smiling and never colors the oral cavity.
    if(beardMatch && abs(qFold.x)<26. && qFold.y < -51. && qFold.y > -90.){
      float sxLip=abs(qFold.x)/23.;
      float tLip=-qFold.y-69.9-1.4*sxLip*sxLip;
      float bow=1.32*exp(-.13*pow(abs(abs(qFold.x)-5.1),2.));
      float top=7.34+bow-4.5*sxLip*sxLip;
      float bottom=11.9-7.3*sxLip*sxLip;
      float visible=smoothstep(91.,104.,R.z)*smoothstep(.11,.78,coverage);
      float mask=smoothstep(-top-1.5,-top+1.44,tLip)*(1.-smoothstep(bottom-1.9,bottom+1.63,tLip))
        *(1.-smoothstep(.79,1.05,sxLip))*visible;
      float enrich=mask*(1.-smoothstep(1.26,3.44,photoScale));
      float lipFold=noise(vec2(qFold.x*1.32+.07*tLip,tLip*.24))-.5;
      float second=smoothstep(-.62,2.58,tLip);
      vec3 tint=pow(complexion,vec3(2.2))*mix(vec3(.458,.419,.492),vec3(1.,.971,1.315),second);
      float wetEdge=.44+.56*smoothstep(.14,2.33,abs(tLip));
      float surface=wetEdge*(.72+.31*second-.24*sxLip+.33*lipFold);
      albedo=mix(albedo,tint*surface,enrich*mix(.55,.38,second));
      // The lower vermilion at thumbnail resolution tends to pick up
      // the surrounding beard. Recover chroma only in the soft tissue.
      albedo*=1.+vec3(.155,-.14,.04)*enrich*second;
      // Restore the warm body of the upper lip when only a few
      // source pixels separate it from the shadow of the moustache.
      float body=lipDrive*enrich*float(roomOn)*(1.-smoothstep(1.28,2.25,dot(keyColor,vec3(.23,.65,.12))));
      albedo*=1.+body*mix(vec3(.77,.79,.72),vec3(.045,.097,.065),second);
      lips=max(lips,mask);
      shine*=1.-.53*enrich*(1.-.65*second);
    }
    // The inner lip has a narrow specular reflection even on bearded faces.
    tissueMask=max(tissueMask,.85*lips);
    vec3 oilFilm=coat*surfaceResponse*mix(reflectionWeight,1.,.45*rimMask);
    float fleck=clamp(.5+3.1*(fine.g-.71*coarse.g)+.69*fine.a,0.,1.);
    oilFilm+=cheekDetail*detail*keyColor*sourceMask*(.024+.13*fleck*fleck)*spec(n,l,v,13.);
    shine=mix(shine,oilFilm,tissueMask);

    albedo*=1.+min(folds,0.)*max(0.,compression)*2.3*detail;
    float temple=smoothstep(53.,73.,abs(R.x))*smoothstep(0.,19.,R.y)*(1.-smoothstep(30.,59.,R.z));
    if(hasGroom){
      float connection=smoothstep(55.,71.,abs(R.x))*smoothstep(6.,18.,R.z)*(1.-smoothstep(32.,47.,R.z))*(1.-smoothstep(8.,24.,R.y)) * smoothstep(-65.,-28.,R.y);
      if(beard)temple=max(temple,connection);
      temple*=(1.-ear)*groomFill;
      ao*=1.-.42*temple;
      albedo=mix(albedo,hair*.8,temple*sat(.56+grain*5.));
    }
    if(beardMatch && beard){
      float junction=smoothstep(57.,70.,abs(R.x))*smoothstep(9.,27.,R.z)*(1.-smoothstep(31.,51.,R.z))*smoothstep(-66.,-38.,R.y)*(1.-smoothstep(1.,19.,R.y));
      albedo*=1.-junction*(1.-ear)*(.58+grain*1.7);
      ao*=1.-junction*(1.-ear)*.25;
    }
    if(hasGroom&&longLocks){
      float nearLock=smoothstep(41.,70.,abs(R.x))*(1.-smoothstep(53.,94.,R.z));
      nearLock*=groomFill;
      ao*=1.-.54*nearLock;
      shine*=1.-.89*nearLock;
    }
    scatter=.327;
    edge=.012;
    #endif
  #endif
  #ifdef EYES

    float side=sign(R.x);
    vec2 q=vec2(R.x-side*eyeCenter.x,R.y-eyeCenter.y+.84);
    float u=clamp(abs(R.x)-eyeCenter.x+16.,0.,31.999);
    int i=int(floor(u));
    vec4 aperture=mix(lids[i],lids[i+1],fract(u));
    vec2 lid=side>0.?aperture.xy:aperture.zw;
    float above=max(0.,lid.x-localEye.y), below=max(0.,localEye.y-lid.y);
    // Rotate into the iris plane instead of sliding a circle in screen space.
    // With the gaze raised, the lid shadows more of the upper iris.
    // Keep the visual axis slightly above the center of the exposed eye.
    float eyeLift=smoothstep(-.018,.28,gaze.y);
    // Convergence pulls the two visual axes towards the nose. Ramp
    // down the static outward offsets as the gaze rises.
    float converge=smoothstep(.20,.32,gaze.y);
    vec2 axis=gaze+vec2(side*(.063-.012*eyeLift-.031*converge*(1.-smoothstep(.12,.31,abs(gaze.x)))),-.028+.008*eyeLift+.022*converge);
    // The apparent optical axis is temporal to the visual axis.
    // Avoid a sudden change of the distance between the pupils at
    // the threshold of the lid-follow correction.
    float raisedEye=smoothstep(.039,.237,gaze.y);
    float fixation=raisedEye*(1.-smoothstep(.23,.51,abs(gaze.x)));
    axis+=vec2(side*0.035+0.0,-0.0)*fixation;
    vec3 forward=normalize(vec3(axis,sqrt(max(.01,1.-dot(axis,axis)))));
    vec3 right=normalize(cross(vec3(0.,1.,0.),forward));
    vec3 up=cross(forward,right);
    vec3 globe=normalize(vec3(q,sqrt(max(5.,172.-dot(q,q)))));
    vec2 d=vec2(dot(globe,right),dot(globe,up))*13.1;
    // Approximate corneal magnification strongest along the direction of
    // foreshortening. At head turns this keeps the limbus elliptical.
    vec2 sight=vec2(dot(v,turn*right),dot(v,turn*up));
    d-=sight*(.145*dot(d,sight));
    // The entrance pupil is seen through the cornea. With a tilted
    // viewing ray its apparent center shifts toward the viewer, even
    // though the globe stays pointed at the same target. Approximate
    // refraction across the anterior chamber with a bounded path length.
    float sin2=clamp(dot(sight,sight),0.,.974);
    float bentCos=sqrt(1.-sin2/(1.336*1.336));
    float actualCos=sqrt(1.-sin2);
    float offsetMm=2.23*(1.-actualCos/(1.336*bentCos));
    d-=sight*offsetMm*smoothstep(.412,.807,sin2);
    float r=length(d)/6.24;
    float a=atan(d.y,d.x);
    float edgeWidth=clamp(fwidth(r)*.46,.012,.13);
    vec2 fibers=vec2(46.*a,r*3.);
    float spoke=noise(fibers)+.39*noise(vec2(96.*a,r*6.));
    // A measured ratio controls the dark opening and the inner
    // pigment ring. Keep them concentric with the refracted pupil.
    float measured=pupilFit.y;
    float hole=mix(.43,pupilFit.x,measured);
    float collar=hole+.26*(1.-hole);
    float collarette=exp(-abs(r-collar+.06*spoke)*21.);
    vec3 inner=iris*(.41+spoke*.94)*(.46+.84*(1.-smoothstep(-4.,3.,d.y)));
    inner+=vec3(.043,.025,.007)*collarette*spoke;
    inner*=1.-.83*smoothstep(.74,1.,r);
    inner=mix(vec3(.0024,.0018,.0016),inner,smoothstep(hole-.008-edgeWidth,hole+.008+edgeWidth,r));
    float outer=smoothstep(5.,13.,abs(q.x));
    vec3 sclera=mix(vec3(.516,.481,.433),vec3(.26,.175,.141),outer);
    sclera*=.9+.15*noise(q*.9);
    // The translucent limbus diffuses the sclera immediately around
    // the iris. Widen this transition in the shadow of either lid.
    float hood=1.-smoothstep(.4,3.8,min(above,below));
    float limbus=smoothstep(.875-edgeWidth-.056*hood,1.176+edgeWidth+.127*hood,r+.018*spoke);
    albedo=mix(inner*.64,sclera*.92,limbus);
    n=turn*normalize(globe+forward*.17*(1.-smoothstep(.64,1.2,r)));
    float upperLight=1.-.82*exp(-above*.44);
    float lowerLight=1.-.69*exp(-below*.84);
    // Shallow scattering in the sclera softens the edge of a lid shadow.
    // Shield the corners, retaining the reflected band beside the limbus.
    float white=limbus;
    float litBand=smoothstep(.4,3.3,above)*smoothstep(.1,2.,below);
    ao=upperLight*lowerLight*(.94-.53*outer);
    ao*=1.+white*(1.-outer)*(.12+.66*litBand);
    scatter=.55;
    // Fresnel and reflected area lights share the same corneal normal.
    vec3 refl=reflect(-v,n);
    vec3 kx=normalize(cross(l,vec3(0,1,0)));
    vec2 box=abs(vec2(dot(refl,kx),dot(refl,cross(kx,l))));
    float window=(1.-smoothstep(.073,.15,box.x))*(1.-smoothstep(.11,.185,box.y))*step(0.,dot(refl,l));
    float softbox=(1.-smoothstep(.05,.25,box.x))*(1.-smoothstep(.12,.34,box.y))*step(0.,dot(refl,l));
    float fresnel=.021+.41*pow(1.-sat(dot(n,v)),4.);
    float tear=exp(-abs(below-.48)*4.5)*(.18+.82*noise(vec2(R.x*1.83,1.)));
    vec3 reflection=keyColor*(window*.69+softbox*.17)+fillColor*.39*spec(n,normalize(vec3(.62,.25,.76)),v,320.);
    reflection+=fillColor*(fresnel*(.26+1.7*max(0.,refl.y)))+keyColor*.17*tear;
    if(roomOn)reflection+=sat(build-6.)*reflectedRoom(refl,1.35)*(.115+fresnel)*smoothstep(-.31,.39,refl.y);
    reflection*=smoothstep(.05,1.48,above)*smoothstep(.12,.6,below)*(1.-outer*.82);
  #endif
  #if defined(BROWS) || defined(LASHES)
    albedo=hair*.97;
    #ifdef ARCH
      // A sparse upper layer of colored shafts, with the diffuse
      // pigment in the photo showing through the spaces between them.
      float grey=1.-smoothstep(.018+1.11*gray,.043+1.11*gray,vUv.x);
      albedo=mix(clamp(hair*.5,vec3(.006),vec3(.092)),vec3(.37,.35,.33),grey);
      alpha=(.75+.25*grey)*vUv.y*(smoothstep(-.765,.765,coverage.x+coverage.y)-
              smoothstep(-.765,.765,coverage.x-coverage.y))*smoothstep(3.,4.,build);
      // Reveal the brow fibers with the scalp.
      if(section.z>0.)alpha*=smoothstep(4.5,5.12,build);
      if(alpha<.003)discard;
      shine=.019*keyColor*spec(n,l,v,16.);
      edge=.008;
    #endif
    #ifdef LASHES
      albedo=min(hair*.49,vec3(.022,.016,.013));
      alpha=.39*(smoothstep(-.765,.765,coverage.x+coverage.y)-smoothstep(-.765,.765,coverage.x-coverage.y));
      if(alpha<.004)discard;
    #endif
    scatter=.4;
    if(!gl_FrontFacing)n=-n;
  #endif
  #ifdef HAIR
    vec4 strand=texture2D(map,vUv);
    if(strand.a<.35) discard;
    n=faceforward(n,-v,n);
    albedo=hair*(strand.r*strand.r*5.+.15);
    shine=(keyColor*.12*spec(n,l,v,18.)+rimColor*.29*spec(n,rim,v,14.))*strand.r;
    scatter=.32;edge=.09;
  #endif
  #ifdef COIFFURE
    float filamentResponse=0.,curlWeight=0.,undercoat=0.;
    vec3 source=texture2D(map,vUv).rgb;
    vec3 low=textureLod(map,vUv,1.7).rgb;
    // Sharp image detail stretching across a foreshortened hair shell reads
    // as stripes. Keep slow color changes and add fibers in surface space.
    if(longHair) source=max(source+.38*(source-low),vec3(.01));
    else {
      float front=smoothstep(.54,.92,viewSide);
      vec3 base=textureLod(map,vUv,2.95).rgb;
      source=mix(base,low,.33+.42*front)+.23*front*(source-low);
    }
    float m=texture2D(matte,vUv).r;
    vec2 uvEdge=min(vUv,1.-vUv);
    float inside=smoothstep(.0,.008,min(uvEdge.x,uvEdge.y));
    // A pale reflection near the photographed silhouette is easily
    // stretched into a white stripe in side views. Limit that broad
    // excess in the rest frame, retaining the fine contrast of the
    // measured strands. The light and view still drive the 3D lobes.
    float pigmentScale=1.;
    if(longHair) {
      float flank=sideReveal(v);
      float grazing=1.-smoothstep(.32,.75,viewSide);
      vec3 lum=vec3(.25,.63,.12);
      float value=dot(textureLod(map,vUv,3.3).rgb,lum);
      float bound=dot(pow(baseHair,vec3(.455)),lum)*1.24+.052;
      float excess=max(0.,value-bound);
      pigmentScale-=flank*grazing*1.09*excess/(.034+value);
      source*=pigmentScale;
    }
    float measuredEdge=textureLod(matte,vUv,2.35).r;
    float turnAngle=atan(R.x,-R.z);
    float arc=turnAngle*94.+1.72*sin(R.y*.062+turnAngle*6.)+1.2*cos(R.y*.038-turnAngle*12.);
    // Keep the texture grain flowing down a lock as it bends on the shoulders.
    if(longHair){
      float phi=atan(flowCoord.x,flowCoord.y);
      arc=phi*108.+.94*sin(.052*R.y+8.*phi)+.51*cos(.036*R.y-12.*phi);
    }
    float fore=smoothstep(44.,87.,R.y)*smoothstep(27.,73.,R.z);
    float comb=R.x-partX*(.8+.2*smoothstep(0.,80.,R.z));
    float spread=abs(comb);

    vec2 fiber=longHair?vec2(arc,R.y*.117):vec2(arc,R.y);
    float detailA=noise(fiber*vec2(3.6,.8));
    float detailB=noise(fiber*vec2(.59,.21));
    float detailC=noise(fiber*vec2(.119,.066));
    // Average detail by the area each filament covers in this view.
    // Only the freely hanging section below the ear uses the wider
    // footprint. Keep the stroke direction of the fitted locks.
    if(longHair){
      float lowLock=smoothstep(58.,142.,-R.y);
      detailA=mix(detailA,hairNoise(fiber*vec2(3.6,.8)),.73*lowLock);
      detailB=mix(detailB,hairNoise(fiber*vec2(.59,.21)),.53*lowLock);
    }
    // Near the front of a close crop, polar cells shrink to thin spokes.
    // Use another chart over the forehead and vertex, with a soft seam
    // behind the hairline. Evaluate the fields before blending the charts.
    float patchMix=longHair?0.:smoothstep(47.,85.,R.y)*smoothstep(-32.,17.,R.z);
    vec2 patchUV=vec2(R.x,.61*R.y-.93*R.z);
    if (!longHair) {
      detailA=mix(hairNoise(fiber*vec2(3.6,.8)),hairNoise(patchUV*1.62),patchMix);
      detailB=mix(hairNoise(fiber*vec2(.59,.21)),hairNoise(patchUV*.43),patchMix);
      detailC=mix(hairNoise(fiber*vec2(.119,.066)),hairNoise(patchUV*.13),patchMix);
    }
    float partFlow=0.;
    float track=0.;
    if(longHair){
      float vault=.847*R.z-.531*(R.y-15.);
      partFlow=smoothstep(44.,86.,R.y)*smoothstep(-8.,42.,R.z);
      track=vault+2.1*sin(.059*comb+.014*R.z)+.087*spread;
      vec2 across=vec2(track,comb*.172);
      // Blend sampled intensities at the overlap. Blending the coordinates
      // themselves would introduce loops in the wave direction.
      detailA=mix(detailA,noise(across*vec2(3.6,.8)),partFlow);
      detailB=mix(detailB,noise(across*vec2(.59,.21)),partFlow);
      detailC=mix(detailC,noise(across*vec2(.119,.066)),partFlow);
    }
    float fuzz=(detailA-.5)*.84+(detailB-.5)*.61+(detailC-.5)*.52;
    vec2 grainUV=vec2(arc*.028,(R.y+.32*R.z)*.026);
    float textureGrain=texture2D(grainMap,grainUV+vec2(.14*detailC,.1*detailB)).r-.5;
    float curl=0.;
    if(!longHair){
      // The crown uses a horizontal chart. This removes the pinched pole
      // that comes from using longitude all the way up the top of a head.
      float crown=smoothstep(85.,115.,R.y);
      vec2 drift=vec2(noise(vec2(arc*.14,R.y*.12)),noise(vec2(arc*.097,R.y*.23)));
      vec2 ring=(vec2(arc,R.y+.2*R.z)+2.*drift)/79.;
      vec2 top=R.xz/81.;
      // The fine arcs of a close crop span less of the surface.
      // Keep coverage stable in the distance with the existing mip chain.
      ring*=1.+.99*shortness;
      top*=1.+.96*shortness;
      curl=mix(texture2D(curlMap,ring,.29).r,texture2D(curlMap,top,.29).r,crown);
      curl+=.47*texture2D(curlMap,vec2(arc+.37*R.y,R.y-.37*arc)/52.,.28).r;
      // The fitted crown can flatten near the forehead. Use a chart
      // across the frontal slope, where polar azimuth is discontinuous.
      vec2 templeUV=vec2(R.x,.61*R.y-.93*R.z);
      float border=max(patchMix,shortness*smoothstep(13.,64.,R.z)*smoothstep(33.,65.,R.y));
      textureGrain=mix(textureGrain,texture2D(grainMap,patchUV*.031).r-.5,patchMix);
      vec2 waves=templeUV+.96*vec2(noise(templeUV*.14),noise(templeUV*.09));
      waves*=1.+.46*shortness;
      float plate=texture2D(curlMap,waves/56.,.32).r
          +.47*texture2D(curlMap,mat2(.8,.6,-.6,.8)*waves/42.,.32).r;
      curl=clamp(mix(curl,plate,border)-.47,-.46,.91);
      fuzz+=.58*curl;
    }
    float boundary=-56.+74.*smoothstep(-83.,-8.,R.z)-12.*smoothstep(10.,32.,R.z)+28.*smoothstep(29.,68.,R.z);
    float sideburn=14.-19.*smoothstep(10.,38.,R.z)+51.*smoothstep(48.,73.,R.z);
    boundary+=combed*smoothstep(-37.,-5.,R.z)*(sideburn-boundary);
    if(!longHair)boundary-=12.*shortness*(1.-combed)*smoothstep(-40.,-13.,R.z)*(1.-smoothstep(12.,37.,R.z));
    float rear=smoothstep(-9.,10.,R.y-boundary+fuzz*12.);
    float blend=smoothstep(.29,.63,viewSide+fuzz*.11);
    float hairline=smoothstep(.016,.93,m+fuzz*.63*sqrt(m));
    if(longHair){
      float shorter=mix(trim.x,trim.y,smoothstep(-54.,54.,R.x))*(1.-0.29*(1.-smoothstep(-68.,6.,R.z)));
      rear=1.-smoothstep(189.,261.,-R.y+shorter+18.*detailC+27.*fuzz+11.*sin(arc*.098)+smoothstep(23.,66.,shorter)*(5.+14.*(detailB-.5)+8.*sin(arc*.348+.036*R.y)));
      float cut=smoothstep(21.,78.,shorter);
      float towardFace=smoothstep(23.,65.,R.z)*(1.-smoothstep(37.,56.,abs(R.x)+fuzz*5.));
      float frontLocks=smoothstep(39.,64.,abs(R.x)+fuzz*9.)*smoothstep(-.1,.48,viewSide);
      hairline=mix(hairline,max(hairline,frontLocks),smoothstep(85.,127.,-R.y));
      hairline*=1.-towardFace*smoothstep(74.,129.,-R.y);
      float tips=-R.y+shorter+cut*(11.-30.*smoothstep(72.,115.,abs(R.x)))+fuzz*24.+12.*sin(arc*.09)+11.*cos(arc*.26);
      hairline*=1.-smoothstep(184.+min(12.,shorter*.2),253.-min(12.,shorter*.2),tips);
      float part=1.-smoothstep(.012,.287,abs(viewSide)+.149*fuzz);
      // Guides above the shoulder diverge rapidly in depth. Preserve
      // the opacity of the two falls of hair, but let the spaces between
      // their tips open where the meridians stretch over the garment.
      float crossSection=abs(viewSide-.018);
      float draped=smoothstep(86.,131.,abs(R.x))*(1.-smoothstep(26.,65.,shorter));
      float bank=1.-smoothstep(.05,.26,crossSection);
      float sparse=bank*draped;
      float aGuide=arc*2.74+.013*R.y;
      float fork=hairNoise(vec2(aGuide*.145,R.y*.012))-.5;
      float ends=hairNoise(vec2(aGuide*.58+.28*fork,R.y*.024))-.5;
      float fringe=hairNoise(vec2(aGuide*1.53+.32*ends,R.y*.033))-.5;
      float line=hairNoise(vec2(arc*.092,R.y*.012))-.5;
      float cutLine=-R.y+48.*line+56.*fork+46.*ends+23.*fringe;
      float kEdge=smoothstep(89.,169.,-R.y)*draped;
      float mass=smoothstep(-.23,.26,.41*line+.8*fork+.67*ends+.34*fringe);
      float partial=smoothstep(139.,223.,cutLine);
      float basePart=1.-smoothstep(.012,.287,abs(viewSide));
      float openEdge=basePart*smoothstep(126.,229.,cutLine+6.);
      float separate=mix(1.-.61*part*smoothstep(126.,229.,-R.y+24.*detailB+15.*fuzz),
                         (1.-.33*openEdge)*(1.-.79*partial),sparse);
      separate*=1.-kEdge*bank*(.33-.46*mass);
      // Split the two sets of hanging locks. Close to the shoulder
      // the same interval in the guide chart covers a wider lateral
      // distance, so fade by the local meridian density and length.
      float lengthAcross=abs(viewSide-.017)+.038*fork+.025*ends+.024*fringe;
      float gaps=smoothstep(116.,183.,-R.y+6.*line-16.*mass)*draped;
      float edgeLock=smoothstep(.035,.167,lengthAcross);
      float fineCut=1.-smoothstep(.074,.231,lengthAcross);
      float cohesion=smoothstep(-.11,.23,.32*line+.69*fork+.77*ends+.66*fringe);
      separate*=mix(1.,edgeLock+(1.-edgeLock)*.33*cohesion,gaps);
      separate=mix(separate,smoothstep(.12,.78,separate),.52*gaps*fineCut);
      rear*=separate;
      hairline*=separate;
    }
    // Do not carry an isolated strip of projected color into the
    // side fade. The matte becomes very stretched at a grazing angle.
    if(!longHair){
      float taper=smoothstep(-6.,10.,R.y-boundary+fuzz*9.);
      // Break up the smooth inner fade with the same curl field used by
      // the diffuse layer, in millimetres. Leave the silhouette intact.
      float taperStrength=shortness*(1.-combed)*smoothstep(.018,.07,gray)*smoothstep(25.,55.,R.y);
      float density=textureLod(matte,vUv,3.6).r;
      hairline*=mix(1.,smoothstep(.09,.86,density+.21*curl),taperStrength*.71);
      float templeFade=smoothstep(52.,70.,abs(R.x))*(1.-smoothstep(35.,79.,R.y));
      hairline*=1.-templeFade*(1.-smoothstep(.08,.82,m+.36*curl))*smoothstep(.07,.45,viewSide)*.67;
      hairline*=mix(taper,1.,smoothstep(.48,.79,viewSide));
      float tufts=shortness*(1.-combed)*templeFade*smoothstep(20.,50.,R.y)*smoothstep(12.,49.,R.z);
      hairline*=1.-tufts*smoothstep(.18,.66,.59-m-.53*curl)*.72;
      float peak=62.+18.*smoothstep(4.,68.,R.y);
      hairline*=1.-combed*templeFade*smoothstep(peak-4.,peak+3.,R.z+fuzz*3.);
    }
    alpha=max(rear*(1.-blend),hairline*inside*smoothstep(-.12,.05,viewSide));
    if(alpha<.025)discard;
    n=faceforward(n,-v,n);
#ifdef CURL_VOLUME
      // Change over continuously as the lights and model fade in. The
      // photographed pose and other styles retain their own materials.
      float closeCut=smoothstep(.50,.86,max(shortness,coilEvidence)*(1.-combed))*smoothstep(.027,.073,gray);
      float openVolume=smoothstep(.35,.92,coilEvidence)*(1.-smoothstep(.72,.93,shortness));
      #ifdef BUNDLE_ONLY
        const float wool=1.;
      #else
      float wool=roomOn&&mode==0?closeCut*smoothstep(.76,1.,build-6.)*
          mix(1.-smoothstep(.0,.63,incidentAmount),1.,1.0*openVolume):0.;
      #endif
      vec3 bundleLight=vec3(0.);
      if(wool>0.){
      // Equal area about the upper frontal scalp. Build the chart from
      // the rest coordinates so it does not slide when the head moves.
      vec3 centre=vec3(.0,.759257,.650791);
      vec3 vertical=vec3(0.,centre.z,-centre.y);
      vec3 normal=normalize(R-vec3(0.,15.,-3.));
      float pole=dot(normal,centre);
      float radius=sqrt(2./max(.12,1.+pole));
      vec2 tangent=vec2(normal.x,dot(normal,vertical));
      float closeCoil=smoothstep(.61,.94,shortness)*(1.-combed);
      vec2 uv=tangent*(radius*1.42*mix(1.,0.96,closeCoil));
      vec2 u=dFdx(uv),w=dFdy(uv);
      float aa=dot(u,u),bb=dot(w,w),ab=dot(u,w);
      float footprint=.17*(aa+bb)+.66*sqrt(max(0.,aa*bb-ab*ab));
      float lod=max(0.,.5*log2(max(.000000001,footprint*147456.))+(-0.41)+0.035*closeCoil);
      vec2 h=(u+w)*.279, j=(u-w)*.279;
      vec4 tex=.25*(textureLod(bundleMap,uv+h,lod)+textureLod(bundleMap,uv-h,lod)+
                    textureLod(bundleMap,uv+j,lod)+textureLod(bundleMap,uv-j,lod));
      vec4 broad=textureLod(bundleMap,uv,lod+1.88);
      // Parallel transport the tangent basis along a great circle. The
      // two moments give the mean squared alignment with the half-vector.
      vec3 H=normalize(l+v);
      vec3 localH=H*turn;
      vec3 transport=(centre+normal)/max(.12,1.+pole);
      vec2 halfT=vec2(localH.x,dot(localH,vertical))-tangent*dot(transport,localH);
      vec2 quadrupole=vec2(halfT.x*halfT.x-halfT.y*halfT.y,2.*halfT.x*halfT.y);
      float flash=-dot(2.*tex.gb-1.,quadrupole);
      float crest=tex.a-broad.a;
      float fiber=tex.r-broad.r;
      float coverage=smoothstep(-.62,-.13,pole)*smoothstep(-13.,34.,R.y);
      float angle=abs(dot(turn*normal,v));

        vec3 N0=turn*normal;
        float top=smoothstep(.16,.86,normal.y);
        float sides=smoothstep(.33,.86,abs(normal.x));
        float front=smoothstep(.05,.67,normal.z);
        float wrap=smoothstep(-.48,.96,dot(N0,l));
        float rimWeight=1.-smoothstep(.0,.56,dot(N0,v));
        float lift=smoothstep(.13,.85,dot(H,N0));
        float facing=smoothstep(.17,.83,dot(v,N0));
        float drift=dot(v,turn[0])*dot(l,turn[0]);
        float sideKey=dot(l,turn[0])*normal.x;
        float strong=smoothstep(1.22,2.07,keyColor.g);
        float against=1.-smoothstep(-.53,.22,dot(N0,l));
        // Incident pigment and average light at the scale of a bundle.
        vec3 plate=textureLod(map,vUv,2.35).rgb;
        float valid=smoothstep(.28,.87,viewSide)*smoothstep(.48,.92,measuredEdge)*inside;
        float pigment=plate.g-.93*max(0.,plate.r-plate.b);
        float tint=(1.+4.7*(1.-smoothstep(.0,.54,shortness)))*valid*clamp(3.5*(pigment-.11),-.42,.57);
        float softness=clamp(1.41*(broad.a-.345)+.41*(broad.r-.5),-.6,.78);
        vec3 flux=keyColor*(.031+.068*wrap+.024*lift)
          +fillColor*(.146+.069*top)+rimColor*(.016+.019*rimWeight);
        float outerFiber=(1.-smoothstep(.0,.54,shortness));
        float fair=clamp(log((.02+baseHair.g)/.038),-.32,.95);
        float diffuseBoost=outerFiber*(fair*.34+.42*clamp(gray-.09,-.2,.3));
        float level=diffuseBoost+-0.49+-0.195*sides+.12*top+.14*tint
          +0.51*sideKey+0.26*strong+-0.86*drift*sideKey;
                // Broad changes in illumination as the key crosses the crown.
        float ridge=top*(1.-sides);
        float slopeZone=4.*sides*(1.-sides)*top;
        float softKey=(0.1957*1.-0.1692*top+0.1477*sides-0.1405*sideKey-0.0451*wrap+0.3011*lift+0.1108*drift-0.4713*facing+0.3840*against+0.1855*sideKey*front+0.2025*sideKey*top-0.1942*drift*facing-0.2919*drift*front-0.4518*drift*sides+0.5624*drift*ridge+0.0136*drift*sideKey-0.0943*drift*sideKey*front+0.2191*drift*sideKey*sides+0.1781*front*top-0.3922*front*sides-0.2176*top*sides-0.3109*slopeZone-0.0898*rimWeight-0.2982*rimWeight*sideKey+0.1593*rimWeight*front-0.1398*rimWeight*top+0.0320*wrap*top+0.1597*wrap*sides-0.0759*drift*drift-0.2457*facing*wrap+0.2041*drift*wrap)+1.37*(-0.0253*1.+0.1432*front-0.0738*top+0.0613*sideKey-0.1280*wrap+0.1736*lift+0.0606*drift-0.2163*facing+0.0382*against+0.0839*sideKey*top-0.1578*drift*facing-0.2241*drift*front-0.2701*drift*sides+0.3365*drift*ridge-0.0777*drift*sideKey-0.0717*drift*sideKey*front+0.0522*drift*sideKey*sides+0.0434*front*top-0.0144*top*sides-0.0893*slopeZone+0.0140*rimWeight-0.1830*rimWeight*sideKey+0.0994*rimWeight*front-0.0703*rimWeight*top-0.1083*wrap*top+0.1501*wrap*sides-0.0501*drift*drift-0.1339*facing*wrap+0.0804*drift*wrap);
        float hardKey=(0.2885*1.+0.2226*front+0.1438*top-0.2636*sides+0.1409*sideKey-0.0795*wrap-0.1566*lift-0.1864*facing-0.1550*against+0.1197*sideKey*front-0.0172*drift*facing-0.0466*drift*sides+0.0220*drift*ridge-0.0720*drift*sideKey-0.0843*drift*sideKey*front+0.0233*drift*sideKey*sides-0.1649*front*top+0.0525*front*sides-0.2660*top*sides+0.0927*slopeZone+0.0245*rimWeight+0.0156*rimWeight*sideKey+0.1993*rimWeight*front+0.3225*rimWeight*top-0.3228*wrap*top-0.0591*wrap*sides+0.0152*drift*drift-0.3101*facing*wrap-0.0781*drift*wrap)+1.37*(0.2040*1.+0.1296*front+0.0992*top-0.1293*sides+0.0918*sideKey-0.1034*wrap-0.0938*lift-0.1266*facing-0.0868*against+0.0745*sideKey*front+0.0213*sideKey*top-0.0267*drift*sides-0.0597*drift*sideKey-0.0642*drift*sideKey*front-0.1298*front*top+0.0501*front*sides-0.1242*top*sides+0.1654*slopeZone-0.0290*rimWeight+0.0602*rimWeight*front+0.1523*rimWeight*top-0.2555*wrap*top-0.0142*wrap*sides-0.2310*facing*wrap-0.0651*drift*wrap);
        level+=1.0*clamp(mix(softKey,hardKey,strong),-.68,.78);
        float fiberContrast=(5.26)*fiber+(0.47)*crest+(1.0)*flash*(.25+.75*wrap);
        float shelter=(0.81)*softness+(1.23)*(detailC-.5);
        float compression=.52+.48*smoothstep(.025,.33,angle);
        fiberContrast*=mix(1.,1.04,closeCoil);
        shelter*=mix(1.,1.12,closeCoil);
        float detailBand=clamp(fiberContrast+shelter,-1.95,1.26);
        vec3 rootTint=vec3(1.076,.985,.934)*mix(vec3(1.07,.975,.92),vec3(.975,1.,1.047),top);
        vec3 styleTint=clamp((hair+.095)/(baseHair+.095),vec3(.41),vec3(2.2));
// Bound the optical return of a fiber. Limit the largest
        // positive peaks before converting radiance to display color.
        float optical=clamp(compression*detailBand*(1.+0.083*strong),-1.92,1.72);
        float amount=optical/(1.+(0.41)*abs(optical));
        float buried=top*front*(1.-sides);
        float reflection=mix(.0,0.24,rimWeight)*(.14+.86*top);
        float shape=(0.27)*buried*(1.-.71*strong)+reflection;
        level+=shape+0.0*(.05-sideKey)*drift;
        float energy=exp(clamp(level,-1.85,.93)+amount);
        // In open curls the long exposed loops and short, densely
        // occluded roots have different reflectances. Carry pigment
        // variation only where the matte can separate skin from fiber.
        float bankDepth=coilEvidence*(1.-smoothstep(.10,.88,shortness));
        if(bankDepth>0.){
          vec4 absorb=vec4(1.72,0.43,0.31,0.35);
          float rootLuma=pow(max(.002,baseHair.g),.4545);
          float ratio=log((.04+max(.0,pigment))/(.04+rootLuma));
          float logPigment=valid*clamp(ratio,-.68,.66);
          float pigmentGain=clamp(log((.04+rootLuma)/.30),-.36,.36);
          float density=clamp(absorb.x-absorb.y*logPigment-.81*pigmentGain,.03,2.68);
          float silverTip=smoothstep(.13,.98,optical);
          float shade=density*(1.-absorb.z*silverTip);
          float outer=1.-smoothstep(.65,.99,measuredEdge);
          shade+=absorb.w*outer*front;
          energy*=exp(-bankDepth*shade);
        }
        bundleLight=flux*rootTint*styleTint*energy;
        // For an oblique ray the near side sees reflected light from
        // many directions, even where direct light is occluded. Keep
        // directional variation from the individual bundles.
        float bank=smoothstep(.62,.94,shortness)*(1.-combed)
          *smoothstep(-4.,25.,R.y)*(1.-smoothstep(.058,.38,angle));
        vec3 cone=0.083*rimColor+(.05+.07*wrap)*fillColor+(.003+.01*wrap)*keyColor;
        vec3 phase=cone*exp(1.13*amount+.17*softness);
        bundleLight=mix(bundleLight,phase*styleTint*rootTint,0.6*bank);
        // Shelter curls facing away from the source. Use only the
        // filtered orientation moments already evaluated for the lock.
        float compact=smoothstep(.61,.94,shortness)*(1.-combed)
              *smoothstep(2.,37.,R.y);
        float roomFalloff=1.-strong;
        // Short hair near the meridian of a soft source sees more
        // of the room than fibers behind it. Work in the plane of
        // the scalp and viewing ray so opposite keys swap the banks.
        vec3 meridian=cross(turn[1],v);
        meridian*=inversesqrt(.001+dot(meridian,meridian));
        float slope=dot(meridian,N0);
        float drive=slope*dot(meridian,l);
        float shadow=smoothstep(.015,.42,-drive);
        float outerBank=1.-smoothstep(.68,.97,abs(slope));
        float glancing=smoothstep(.57,.88,abs(slope));
        float energyLoss=(0.72)*shadow*outerBank;
        float exposedTips=(0.42)*glancing*smoothstep(.03,.53,drive);
        float localKey=exposedTips-energyLoss-(0.04)*outerBank;
        float shade=mix(1.,smoothstep(.075,.37,angle),(0.42));
        bundleLight*=exp(roomFalloff*compact*localKey*shade);

        // Reflection from a directional back light. Evaluate the broad
        // envelope about the local scalp and the inclination of fibers
        // separately. Transport the same filtered tangents as the key.
        vec3 rimHalf=normalize(v+rim);
        vec3 localRim=rimHalf*turn;
        vec2 axisR=vec2(localRim.x,dot(localRim,vertical))-tangent*dot(transport,localRim);
        vec2 quadR=vec2(axisR.x*axisR.x-axisR.y*axisR.y,2.*axisR.x*axisR.y);
        float aligned=-dot(2.*tex.gb-1.,quadR);
        float spanR=dot(N0,rimHalf);
        float onRim=smoothstep(-.27,.53,dot(N0,rim));
        float tipReturn=clamp(amount+.39*aligned+.12*softness,-.87,.81);

        // Back light below the horizon of the short temple fibers
        // reaches the outermost tips before the roots. Smooth over
        // the range of inclinations within a bundle.
        float incidence=-dot(turn[2],l);
        float horizonWidth=smoothstep(-0.451,-0.298,incidence);
        float visibility=horizonWidth*smoothstep(-.78,-.17,dot(v,rim));

        float specularR=exp2(min(0.,spanR-1.)*18.0);
        float glanceR=1.-smoothstep(.06,.49,angle);
        float bounce=specularR*onRim*visibility*(1.+3.22*glanceR);
        bundleLight+=compact*roomFalloff*styleTint*rimColor*vec3(1.23,.961,.77)
            *(0.114*bounce)*exp(tipReturn*1.32);
        // The uncovered side of the shorter curls can see the
        // back light over a wider angle than the unbroken crown.
        float arcSide=smoothstep(44.,68.,abs(R.x))*(1.-smoothstep(39.,82.,R.y));
        float lobe=smoothstep(-.24,.59,dot(N0,rim))*visibility;
        float arcMix=smoothstep(.018,.08,gray)*compact*roomFalloff*arcSide;
        float litEdge=arcSide*compact*strong;
        bundleLight*=exp(-0.09*arcSide*compact*roomFalloff*
                   (.41+.59*smoothstep(-.1,.48,sideKey)));
        bundleLight*=exp(-0.18*litEdge*clamp(.64+.56*optical,.03,1.37));
        float ring=clamp(.57*optical+.35*tipReturn+.13*aligned,-.85,.94);
        vec3 turnTint=vec3(1.29,1.03,.87);
        vec3 sheenArc=turnTint*rimColor*styleTint*0.085*lobe*exp(0.67*ring);
        bundleLight*=exp(arcMix*(0.09*ring+vec3(.05,-.048,-.13)));
        bundleLight+=arcMix*sheenArc;
        // Center the chart on the local side. The frontal chart
        // stretches the loops near the ear across too few pixels.
        // Keep the same filtered texture and vary the mix smoothly.
        vec2 lateralUV=vec2(atan(normal.z,abs(normal.x)+.001),normal.y)*1.42;
        vec2 dx=dFdx(lateralUV),dy=dFdy(lateralUV);
        float area=abs(dx.x*dy.y-dy.x*dx.y);
        float extent=.66*area+.17*(dot(dx,dx)+dot(dy,dy));
        float sideLod=max(0.,.5*log2(max(.000000001,147456.*extent))-.27);
        float shift=arcMix*(1.-smoothstep(45.,79.,R.z))*smoothstep(-28.,7.,R.z);
        if(shift>.0001){
          vec4 crestSample=textureLod(bundleMap,lateralUV,sideLod);
          vec4 rootSample=textureLod(bundleMap,lateralUV,sideLod+1.86);
          float relief=3.3*(crestSample.r-rootSample.r)+1.3*(crestSample.a-rootSample.a);
          float exposedLoop=clamp(relief+.30*(rootSample.r-.44),-1.27,1.12);
          vec3 shineSide=vec3(1.11,.97,.82)*styleTint*
                  (.084*fillColor+.021*keyColor*wrap+(.026+0.085*lobe)*rimColor);
          vec3 curlsSide=shineSide*exp(0.64*exposedLoop+.61*(rootSample.r-.5));
          bundleLight=mix(bundleLight,curlsSide,0.82*shift);
        }


        // Silver fibers around the inside of a short hairline have
        // fewer neighbors to occlude them. Identify the raised part
        // of each bundle from the rest-space texture.
        float exposed=smoothstep(.09,.91,optical+.16*softness);
        float shortFront=smoothstep(.6,.93,shortness)*(1.-combed)
            *smoothstep(12.,47.,R.y)*smoothstep(.18,.56,normal.z);
        float recess=1.-smoothstep(.46,.92,measuredEdge);
        float holes=shortFront*smoothstep(.26,.57,angle)*mix(recess,1.,0.08);
        bundleLight*=exp(holes*(0.95*exposed-0.66*(1.-exposed)));
        // Keep average hair occupancy while opening fine gaps in
        // the boundary. Preserve surfaces at both coverage extremes.
        alpha=clamp(alpha+alpha*(1.-alpha)*1.1*(exposed-.22)*holes,.0,1.);

        // Source-light mode. Transfer local tone only inside a
        // confident part of the fitted matte. Avoid picking up bright
        // forehead skin in the coarsest levels near the hairline.
        if(incidentAmount*openVolume>0.){
          vec3 filtered=textureLod(map,vUv,1.35).rgb;
          float value=dot(filtered,vec3(.21,.68,.11));
          float sourceGray=clamp(value-.33*max(0.,filtered.r-filtered.b),.045,.61);
          float lift=clamp(1.+.41*(filtered.g-plate.g)/max(.12,plate.g),.56,1.48);
          vec3 pigmentColor=sourceGray*mix(vec3(1.06,1.,.93),
              clamp(filtered/max(.08,value),vec3(.85),vec3(1.15)),.42);
          vec3 measuredLight=pow(pigmentColor,vec3(2.2))*styleTint*
              (lift*exp(.63*amount)/max(.03,exposure));
          float reliability=valid*smoothstep(.31,.78,m);
          float edge=front*(1.-smoothstep(.54,.98,measuredEdge));
          float fraction=incidentAmount*openVolume;
          bundleLight=mix(bundleLight,measuredLight,0.8*reliability*fraction);
          bundleLight*=1.-0.52*fraction*edge;
        }
      }
    #endif
    float measured=smoothstep(.09,.65,viewSide)*smoothstep(.26,.96,m)*smoothstep(.34,.94,measuredEdge)*inside;
    if(longHair)measured*=(1.-smoothstep(82.,187.,-R.y))*(1.-fore*.38);
    else measured*=.21+.58*smoothstep(.46,.86,viewSide);
    float confidence=smoothstep(.42,.81,viewSide)*smoothstep(.84,1.,measuredEdge);
    vec3 limit=pow(baseHair,vec3(.455))*1.32+.063;
    source=mix(min(source,limit),source,confidence);
    vec3 tint=(hair+.004)/(baseHair+.004);
    vec3 strand=pow(max(source,vec3(.01)),vec3(2.2))*tint;
    float strength=longHair?(.98+fuzz*.98+.43*textureGrain):(.74+.48*fuzz+2.17*curl+.32*textureGrain);
    albedo=mix(hair*max(.135,strength),strand*max(.28,1.+fuzz*.55+curl*1.42),measured);
    float silver=gray>0.?1.-smoothstep(gray-.014,gray+.014,noise(fiber*vec2(3.,.036))):0.;
    if(longHair){
      // Long, pale filaments stay together as their guides sweep past
      // the camera, even at a shallow angle to the light.
      float sheen=noise(vec2(track*1.17,comb*.065));
      albedo*=1.+fore*(.57*(sheen-.51)-.24);
      albedo+=fore*vec3(.035,.025,.018)*exp(-.44*spread)*smoothstep(76.,90.,R.y);
      float tress=noise(vec2(arc*.039,R.y*.014));
      float division=noise(vec2(arc*.146+detailB*.28,R.y*.0081));
      albedo*=.61+.55*tress+.247*division;
      // Use the coarse tangent to follow the existing wave. The
      // material rotates the reflection inside individual lock groups.
      float lower=smoothstep(73.,151.,-R.y);
      float clumpSeed=arc+.47*sin(.21*arc+.038*R.y);
      float lockTangent=hairNoise(vec2(clumpSeed*.36,R.y*.009))-.5;
      float taper=hairNoise(vec2(clumpSeed*1.13+.31*lockTangent,R.y*.015))-.5;
      float splitLight=1.63*lockTangent+1.96*taper;
      albedo*=max(.23,1.+lower*splitLight*.78);
      float glimpse=abs(dot(n,v));
      float edgeFade=(1.-smoothstep(.04,.59,glimpse))*lower*smoothstep(77.,128.,abs(R.x));
      float blunt=smoothstep(31.,68.,mix(trim.x,trim.y,smoothstep(-54.,54.,R.x)));
      alpha*=1.-edgeFade*(.69-.32*lockTangent)*(1.-.6*blunt);
      // A stretched guide should break into distinct locks at the ends.
      // Preserve the uncovered gaps and add path length inside a lock.
      // Optical depth follows strand count, transmission is exponential.
      float cascade=smoothstep(67.,145.,-R.y);
      float bridgeLock=1.-smoothstep(.045,.224,abs(viewSide));
      float packet=hairNoise(vec2(clumpSeed*.141,R.y*.007+.63))-.5;
      float clump=smoothstep(-.30,.28,.64*lockTangent+.24*taper+.52*packet+.22*(detailB-.5));
      float thickness=mix(.64,2.46,clump);
      float splitEnds=smoothstep(103.,180.,-R.y)*bridgeLock;
      float gap=mix(.12,.51,clump);
      thickness=mix(thickness,gap,splitEnds);
      // A few deep pockets stay opaque as their tips fan out.
      thickness*=.43+.98*smoothstep(.04,.81,alpha+.12*packet);
      float optical=1.-pow(max(.0,1.-alpha),thickness);
      alpha=mix(alpha,optical,cascade);

      if(alpha<.025)discard;
      albedo=mix(albedo,vec3(.21,.202,.187),silver*.21);
    } else {
      // On short cuts group lighter fibers along the curved locks. Use a
      // desaturated undercoat where the camera could not see the hair.
      float clump=noise(vec2(arc*.089+R.y*.036,R.y*.13));
      clump=mix(clump,noise(patchUV*vec2(.103,.157)),patchMix);
      float tips=smoothstep(.077,.64,curl+.17*textureGrain+.15*detailA);
      float salt=sat(gray*(.21+2.79*clump))*(1.-.41*measured);
      float wispy=texture2D(curlMap,vec2(arc+R.y*.16,R.y-arc*.16)/63.,.26).r;
      wispy=mix(wispy,texture2D(curlMap,mat2(.89,.46,-.46,.89)*patchUV/57.,.26).r,patchMix);
      float temple=smoothstep(49.,86.,abs(R.x))*(1.-smoothstep(24.,85.,R.y));
      salt*=.54+1.39*wispy+.88*temple;
      // Partial coverage from pale fibers below the pixel footprint.
      // The gray setting controls both the exposed tips and this base.
      float coverage=shortness*min(gray*3.7,.84);
      albedo=mix(albedo,vec3(.086,.088,.089),coverage*(.13+.21*temple));
      salt*=1.+shortness*(.88+.39*temple);
      albedo*=.89+.18*clump;
      albedo*=1.-.24*(1.-measured);
      float pigment=dot(albedo,vec3(.23,.65,.12));
      albedo=mix(albedo,vec3(pigment),sat(gray*5.5)*(1.-measured));
      // A few neighboring pale shafts can contribute more than a
      // whole clump of dark fibers. Share pigment across a curved tuft.
      float localSalt=smoothstep(.155,.455,wispy+.31*curl+.16*(clump-.5));
      float silverCut=shortness*smoothstep(.015,.095,gray);
      float exposed=sat((.032+.079*temple+.061*fore)*gray*7.5);
      // The low-resolution photo still contains the location of groups
      // of silver fibers. Ignore pixels outside the confident matte.
      float lightHair=smoothstep(.16,.31,textureLod(map,vUv,1.1).g);
      float observed=smoothstep(.48,.75,viewSide)*smoothstep(.73,.96,measuredEdge);
      float pale=mix(.29,lightHair,observed);
      albedo*=1.-silverCut*.51*(1.-pale);
      // Fine pale shafts are common at the temples. Packets of coarser
      // silver curls at the front still follow the fitted pigment field.
      float bleach=.64*smoothstep(.31,.75,wispy+.52*curl+.24*(detailB-.5));
      albedo+=vec3(.39,.389,.37)*silverCut*bleach*(.31+.71*temple+.35*pale);
      albedo+=vec3(.45,.465,.48)*salt*tips*mix(1.,.52+1.24*pale,silverCut);
      albedo+=vec3(.34,.35,.37)*silverCut*localSalt*exposed*(.16+2.8*pale);
      float curlShade=1.+1.1*curl+.29*(detailB-.5);
      float grouping=smoothstep(.26,.72,clump+.37*curl+.34*(detailC-.5));
      curlShade*=mix(1.,.62+.71*grouping,silverCut);
      albedo*=max(.39,curlShade);
      // Keep highlight clusters across the front at the scale of
      // the locks after filtering individual subpixel strands.
      float arcLight=texture2D(curlMap,mat2(.94,-.34,.34,.94)*patchUV/89.,.19).r;
      float frosting=.54*fore*silverCut*smoothstep(.255,.59,arcLight);
      albedo+=vec3(.29,.3,.31)*frosting*(.52+.73*localSalt);
      // Multiple scattering makes the hollow between two pale fibers
      // brighter than a gap in a dark curl. Bound the directional spikes
      // while retaining the local pigment variations in the photograph.
      float frost=silverCut*(.59+.41*temple);
      vec3 softBase=vec3(.027,.028,.029)*(.42+.84*grouping+.31*pale+1.41*temple);
      albedo=mix(albedo,softBase+albedo/(1.+(2.66+2.32*temple)*albedo),frost);
      albedo+=vec3(.085,.087,.09)*frosting;
      // Use tangent charts on the sides and crown. Fade the polar
      // projection out before it pinches at the top of the skull.
      float frontChart=smoothstep(33.,75.,R.y)*smoothstep(-40.,34.,R.z);
      frontChart*=1.-smoothstep(43.,73.,abs(R.x));
      float roof=smoothstep(77.,104.,R.y)*(1.-smoothstep(9.,64.,R.z));
      vec2 sideChart=vec2(atan(R.x,R.z+14.)*71.,R.y);
      vec2 slopeChart=vec2(R.x,(R.y-R.z)*.707);
      float coils=mix(texture2D(curlMap,sideChart/71.,.63).g,texture2D(curlMap,slopeChart/66.,.52).g,frontChart);
      coils=mix(coils,texture2D(curlMap,R.xz/69.,.55).g,roof)-.502;
      // On short gray hair the underside stays dark. Limit broad white
      // patches before applying small, bright crossings at the crest.
      float locks=shortness*(.24+.76*silverCut);
      float crest=smoothstep(56.,92.,R.y);
      float darken=frosting*.36*crest;
      albedo*=1.-darken;
      albedo=mix(albedo,albedo/(.77+1.77*albedo),crest*locks*.59);
      albedo*=max(.18,1.-.15*locks+locks*coils*(2.8+2.2*crest));
      albedo+=vec3(.36,.356,.34)*locks*(.59+.86*crest)*smoothstep(.045,.57,coils);
      // Resolve the crossing filaments on a pair of differently
      // oriented charts. Keep the broad pigment of each lock separate
      // from its response to a directional light.
      curlWeight=silverCut*(1.-combed);
      mat2 spin=mat2(.612,.791,-.791,.612);

      float crossings=texture2D(curlMap,spin*sideChart/49.,.43).g;
      crossings=mix(crossings,texture2D(curlMap,spin*slopeChart/46.,.48).g,frontChart);
      crossings=mix(crossings,texture2D(curlMap,spin*R.xz/51.,.49).g,roof)-.502;
      // Resolve the dark side of the curl on all three tangent
      // planes. This sample has a different direction from the tips.
      mat2 twist=mat2(.82,-.57,.57,.82);
      undercoat=texture2D(curlMap,twist*sideChart/65.,.74).g;
      undercoat=mix(undercoat,texture2D(curlMap,twist*slopeChart/73.,.56).g,frontChart);
      undercoat=mix(undercoat,texture2D(curlMap,twist*R.xz/75.,.58).g,roof);
      float thread=1.26*coils+.91*crossings+.145*(detailB-.5);
      filamentResponse=smoothstep(.009,.324,thread);
      vec3 bed=mix(hair*.36,vec3(.063,.063,.061),.63+.25*temple);
      bed*=max(.17,.91+.72*(clump-.5)+.46*(pale-.32)+thread*2.93);
      vec3 bundle=bed+vec3(.27,.265,.25)*filamentResponse;
      float bounce=1.-smoothstep(49.,79.,abs(R.x));
      float mass=smoothstep(.21,.84,clump+.085*(detailC-.5));
      bundle*=.27+1.03*mass+.15*bounce;
      albedo=mix(albedo,bundle,curlWeight*(.75-.17*bounce));
      float loose=(1.-shortness)*smoothstep(.035,.12,gray);
      float shaft=smoothstep(.11,.52,thread+.06*(clump-.5));
      vec3 under=albedo*max(.07,.37+thread*1.34);
      under+=vec3(.39,.398,.409)*shaft*(.52+1.32*temple);
      under+=vec3(.025,.026,.028)*temple;
      albedo=mix(albedo,under,loose);
      float closeShade=shortness*(1.-combed)*smoothstep(.04,.11,gray);
      albedo*=max(.25,1.+closeShade*(.84*thread-.07+.4*(detailC-.49)));
    }
    if(combed>0.){
      // A measured, directional cut has fewer overlapping coils. Preserve
      // the underlying fibers in the high-resolution part of the photo.
      vec3 observed=texture2D(map,vUv).rgb;
      vec3 strands=pow(max(vec3(.01),observed+.44*(observed-low)),vec3(2.2))*tint;
      float local=confidence*(1.-smoothstep(.12,.26,strands.r-strands.b));
      float temples=smoothstep(32.,71.,abs(R.x))*(1.-smoothstep(44.,91.,R.y));
      float streak=texture2D(grainMap,vec2(arc-.18*R.y+1.16*sin(R.y*.12),R.y*.096)/27.).r;
      vec3 bed=hair*(.14+.17*textureGrain)+vec3(.173)*temples*(.57+.89*textureGrain);
      bed*=max(.13,.51+.89*streak+1.72*(streak-.56)*temples);
      bed+=vec3(.067)*smoothstep(.53,.79,streak)*temples;
      vec3 grounded=mix(bed,strands,local);
      grounded*=1.-.34*(1.-temples)*(1.-smoothstep(.066,.215,strands.g));
      albedo=mix(albedo,grounded,combed*.99);
    }
    vec3 tangent=normalize(cross(n,vec3(0.,0.,1.))+.04);
    vec3 flow=normalize(mix(tangent,turn*vec3(.08+.18*cos(arc*.16),-1.,.04+.11*sin(arc*.27)),float(longHair)));
    float highlight=pow(max(.0,1.-pow(abs(dot(flow,normalize(l+v))),2.)),14.);
    float luster=longHair?.72+.96*fuzz:.66+fuzz*.52+1.76*curl;
    shine=(keyColor*(.004*highlight+.005*spec(n,l,v,14.))+rimColor*.023*spec(n,rim,v,12.))*max(.0,luster)*(1.-.68*measured);
    if(longHair){
      vec3 axis=normalize(direction+vec3(.016,0.,0.));
      vec3 halfVector=normalize(l+v);
      // Two offset longitudinal lobes. Keep the primary highlight narrow
      // and tint the broader secondary reflection with the hair color.
      vec3 crossAxis=turn*normalize(vec3(comb<0.?-1.:1.,-.012*spread,-.009*spread));
      axis=normalize(mix(axis,crossAxis,partFlow*.89));
      float cuticle=dot(axis,halfVector)+.138*(detailB-.5)+.034*sin(arc*.39);
      float glintArc=arc+.47*sin(.21*arc+.038*R.y);
      float shaft=hairNoise(vec2(glintArc*.36,R.y*.009))-.5;
      float returnFiber=hairNoise(vec2(glintArc*1.13+.31*shaft,R.y*.015))-.5;
      float trailing=smoothstep(73.,151.,-R.y);
      cuticle+=trailing*(.17*shaft+.048*returnFiber);
      luster*=max(.13,1.+trailing*(1.06*shaft+1.32*returnFiber));
      float lobe=exp(-47.*pow(abs(cuticle+.125),2.));
      float second=exp(-20.*pow(abs(cuticle-.225),2.));
      float facingLight=(.18+.82*sat(.4+dot(n,l)))*(1.-.72*fore);
      vec3 warm=sqrt(max(albedo,vec3(.002)));
      shine+=keyColor*(.052*lobe+warm*.21*second)*max(.07,luster)*facingLight*(1.-.73*measured);
      float side=smoothstep(124.,158.,-R.y)*(1.-smoothstep(.06,.38,abs(viewSide)));
      float fine=noise(vec2(R.z*1.115,R.y*.058));
      albedo*=1.+side*(fine-.5)*.81;
    }
    ao=.93;
    edge=.002;
    scatter=.28;
  #endif
  #ifdef FIBER
    float silver=gray>0.?1.-smoothstep(gray-.018,gray+.018,vUv.x):0.;
    #ifdef WISP
      if(!longHair&&gray>0.){
        float fraction=gray*mix(.69,1.31,smoothstep(.01,.18,gray));
        float fade=smoothstep(28.,71.,abs(R.x))*(1.-smoothstep(47.,106.,R.y));
        fraction*=1.+shortness*(1.03+1.82*fade);
        fraction*=1.-(.85-.165*fade)*combed;
        // The generator already biases the seed toward silver on the
        // sides. At high gray levels the old second bias could turn all
        // hairs in a clump silver. Preserve individual dark crossings.
        float curls=(1.-shortness)*smoothstep(.035,.11,gray);
        float crowd=smoothstep(.078,.18,gray);
        fraction*=1.+curls*(.23+.68*fade);
        fraction*=1.-curls*crowd*(.11+.28*fade);
        silver=1.-smoothstep(fraction-.012,fraction+.012,vUv.x);
      }
    #endif
    #ifdef WHISKER
    float finePigment=frost<0.?-1.-frost:frost;
    float white=smoothstep(89.,104.,-R.y)*(1.-smoothstep(20.,42.,abs(R.x)));
    float fly=noise(vec2(R.x*.175,-R.y*.086));
    float split=1.-smoothstep(5.,19.,abs(R.x)+4.*(fly-.5));
    float chinRise=smoothstep(97.,110.,-R.y+smoothstep(13.,29.,abs(R.x))*8.-split*8.+8.3*fly);
    float paleRoot=localSilver*mix(.021,1.,chinRise)*(1.-.91*split);
    white*=chinRise*(1.-.92*split);
    float salt=beardMatch?max(gray,.065+white*.53*beardSilver+paleRoot*.95+smoothstep(36.,61.,abs(R.x))*.31):gray;
    // The distribution of gray is correlated along the sideburns.
    // Separate the pale jaw tufts from the short hairs at the corner.
    float cheekTuft=smoothstep(43.,62.,abs(R.x))*(1.-smoothstep(58.,89.,-R.y));
    float along=abs(R.x)*.86-.59*R.z;
    float pepper=noise(vec2(along*.127+R.y*.056,R.y*.095+fly*.48));
    float paleCheek=cheekTuft*beardSilver*smoothstep(.23,.8,pepper);
    float patchTuft=smoothstep(80.,87.,-R.y)*(1.-smoothstep(94.,101.,-R.y))*(1.-smoothstep(8.,22.,abs(R.x)));
    if(beardMatch){
      salt+=patchTuft*(.16+.62*localSilver)+finePigment*(.42+.23*patchTuft-.26*chinRise);
      salt=clamp(salt-.07*smoothstep(36.,61.,abs(R.x))+.91*paleCheek+.54*split*chinRise*beardSilver,0.,1.);
    }
    // With a neutral root the photograph contains both silver and
    // dark hairs within a pixel. Preserve a fraction of dark crossings.
    // vUv is constant from follicle to tip, including during animation.
    float retain=fract(vUv.y*23.31+vUv.x*45.27);
    float depthOfColor=mix(.26,.097,smoothstep(.03,.92,localSilver));
    float scatterChin=smoothstep(85.,106.,-R.y)*(1.-smoothstep(37.,57.,abs(R.x)));
    float tintChin=scatterChin*smoothstep(.1,.42,beardSilver)*float(beardMatch)*smoothstep(4.,16.,abs(R.x));
    salt*=1.-tintChin*(1.-smoothstep(depthOfColor-.016,depthOfColor+.016,retain));
    silver=salt>0.?1.-smoothstep(salt-.013,salt+.013,vUv.x):0.;
    // Difference of two smooth steps approximates the integral of a
    // narrow strand across the pixel, including subpixel silver tips.
    #ifndef STRAND_LIGHT
      alpha=(quick?.61:.67)*(smoothstep(-.765,.765,coverage.x+coverage.y)-
                          smoothstep(-.765,.765,coverage.x-coverage.y));
      if(alpha<.006)discard;
    #endif
    float chinWhite=white*beardSilver;
    if(beardMatch) {
      float fan=.24*(-R.y-85.);
      float hollow=smoothstep(8.,19.,abs(R.x)+fan*.34)*(1.-smoothstep(24.,32.,abs(R.x)+fan));
      hollow*=smoothstep(79.,85.,-R.y)*(1.-smoothstep(91.,100.,-R.y+3.*fly+fan))*smoothstep(76.,97.,R.z);
      alpha*=1.-.72*hollow;
    }
    float soulPatch=(1.-smoothstep(9.,31.,abs(R.x)))*smoothstep(72.,84.,-R.y)*(1.-chinRise);
    alpha*=1.-.67*soulPatch*(1.-patchTuft*float(beardMatch));
    float lightEnds=(1.-smoothstep(27.,45.,abs(R.x)))*chinRise;
    alpha*=1.+.22*lightEnds*beardSilver;
    albedo=mix(hair*.39,vec3(.514,.493,.477),silver*mix(.51,1.,max(white,paleRoot)))*vUv.y;
    albedo*=.92+.31*chinWhite+.89*paleRoot;
    albedo*=1.+1.05*(fly-.5)*chinRise;
    if(beardMatch) {
      // Preserve white crossings at the center. The rooted tuft around
      // the mouth still occludes the falling tips below it.
      float cavity=smoothstep(65.,86.,-R.y)*(1.-chinRise);
      float tint=1.-.33*cavity;
      albedo*=tint*(1.+1.57*paleCheek*silver+.81*split*chinRise);
      albedo*=.7+.53*pepper;
    }
    #else
    albedo=mix(hair,vec3(.33,.31,.295),silver)*vUv.y;
    #endif
    scatter=.16;
    #ifdef WISP
      edge=.003;
      #ifndef STRAND_LIGHT
      float filament=smoothstep(-.765,.765,coverage.x+coverage.y)-smoothstep(-.765,.765,coverage.x-coverage.y);
      alpha=filament*(longHair?.77*(1.-smoothstep(174.,247.+19.*vUv.x,-R.y+mix(trim.x,trim.y,smoothstep(-54.,54.,R.x))*(1.-0.29*(1.-smoothstep(-68.,6.,R.z))))):.87);
      if(quick&&mode!=2&&build>=1.86)alpha*=.49;
      if(alpha<.013)discard;
      #endif
      if(longHair){
        vec3 axis=normalize(fiberAxis);
        float h=dot(axis,normalize(l+v));
        float key=smoothstep(-.25,.66,dot(n,l));
        float rimSpec=dot(axis,normalize(rim+v));
        vec3 tint=sqrt(max(hair,vec3(.005)));
        shine=keyColor*(.047*exp(-50.*(h+.085)*(h+.085))+.21*tint*exp(-22.*(h-.15)*(h-.15)))*key;
        shine+=rimColor*(.041*exp(-31.*rimSpec*rimSpec))*smoothstep(-.18,.74,dot(n,rim));
        shine*=.36+.48*vUv.y;
        albedo=mix(hair*vUv.y,vec3(.21,.20,.19)*(.22+.46*vUv.y),silver);
      }
      else {
        // Kajiya-Kay half-vector lobes follow the deformed fiber axis.
        // Broad colored secondary reflection and narrow white highlight
        // move across individual curls as the key or the camera turns.
        vec3 axis=normalize(fiberAxis);
        float h=dot(axis,normalize(l+v));
        float r=dot(axis,normalize(rim+v));
        float key=smoothstep(-.26,.73,dot(n,l));
        float back=smoothstep(-.22,.77,dot(n,rim));
        float hot=exp(-65.*(h-.044)*(h-.044));
        float wide=exp(-23.*(h+.117)*(h+.117));
        vec3 tint=sqrt(max(hair,vec3(.004)));
        shine=keyColor*(.024*hot+.091*tint*wide)*key;
        shine+=rimColor*.041*exp(-32.*r*r)*back;
        shine*=.45+.43*vUv.y;
        albedo=mix(hair*vUv.y,vec3(.24,.235,.23)*(.41+.54*vUv.y)*(1.+.81*shortness+1.31*(1.-shortness)*smoothstep(.035,.11,gray)),silver);
      }
    #else
      #ifdef ROOT
      // Hide the edge of the cut volume with a field in rest space.
      // Sampling at the fragment eliminates contour-aligned interpolation bands.
      vec2 st=vec2(91.*atan(R.x,-R.z), R.y+.2*R.z);
      float fiber=texture2D(curlMap,st/(longHair?vec2(25.,160.):vec2(68.))).r;
      float grain=hairNoise(R.xy*2.6+R.z*1.83);
      albedo*=max(.07,.23+fiber*1.53+(grain-.5)*1.19);
      albedo+=vec3(.078)*smoothstep(.41,.71,fiber)*grain;
      alpha=(1.-smoothstep(.27,.83,dot(n,v)))*sat(.55+.65*grain+fiber*.4);
      // The deep curtain beneath a lock can protrude through a short
      // fade. Keep only the actual strands and the soft cut there.
      alpha*=1.-combed*(1.-smoothstep(47.,82.,R.y));
      // Fade the underside of the root strip where it lies across the
      // forehead. A root facing away still closes the silhouette.
      if(!longHair){
        float rim=smoothstep(21.,52.,R.z)*smoothstep(16.,62.,R.y);
        float depth=(1.-vUv.y)*54.;
        float skirt=1.-smoothstep(.61,5.11,depth+2.74*(grain-.42));
        alpha*=mix(1.,skirt,rim*(1.-combed));
      }
      edge=.001;
      #else
      edge=.024;
      shine=vec3(.009)*spec(n,l,v,13.)*keyColor;
      #endif
    #endif
  #endif
  #ifdef CLOTH
    float band=1.-smoothstep(9.,11.,vUv.y);
    float a=vUv.x*175.*6.283185;
    // Integrate the rib wave over a pixel and fade near the Nyquist limit.
    float span=max(.001,length(vec2(dFdx(a),dFdy(a))));
    float weave=cos(a)*sin(.5*span)/(.5*span)*(1.-smoothstep(2.45,3.92,span));
    vec2 uv=R.xy+R.z*vec2(.43,-.8);
    float grain=noise(uv*2.3)-.5;
    float slub=noise(uv*vec2(.09,.92))-.5;
    float seam=exp(-pow(abs(vUv.y-11.7)*1.45,2.));
    float stitch=exp(-abs(abs(R.x)-178.+max(-R.y-200.,0.)*.046)*.96);
    float fabric=noise(uv*.098)-.5;
    float edgeThread=exp(-abs(vUv.y-12.12)*5.)*(.61+.39*cos(1.76*a));
    float fold=sin(.116*abs(R.x)+.045*R.y+.07*R.z+.61*fabric);
    float shoulder=smoothstep(14.,35.,vUv.y);
    albedo=shirt*(.949+.046*band+band*.272*weave+grain*.022+slub*.016-seam*.32-stitch*.19+fabric*.083+edgeThread*.096+shoulder*.046*fold);
    n=faceforward(n,-v,n);
    vec3 across=normalize(vec3(n.z,.0,-n.x)+.0001);
    n=normalize(n+across*(.16*weave*band+.026*grain+.039*fabric+.053*fold*shoulder));
    edge=.056;scatter=.21;
    ao*=1.-.34*exp(-length(vec3(P.x+34.*l.x,P.y+140.,P.z-25.))*.012);
    if(longLocks && hasGroom){
      float alongBack=1.-smoothstep(-115.,-34.,R.z);
      float restShape=1.-smoothstep(111.,157.,abs(R.x));
      float chest=smoothstep(34.,78.,abs(R.x))*(1.-smoothstep(120.,159.,abs(R.x)));
      ao*=1.-.5*groomFill*mix(chest,restShape,alongBack)*smoothstep(-271.,-187.,R.y);
    }
  #endif
  #ifdef MOUTH
    float enamel=smoothstep(.3,.8,vUv.x);
    float depth=smoothstep(62.,101.,R.z)*(1.-smoothstep(11.,35.,abs(R.x)));
    vec3 dentin=mix(vec3(.38,.31,.24),vec3(.81,.753,.643),depth);
    vec3 tissue=mix(vec3(.36,.097,.078),vec3(.34,.083,.074),vUv.y);
    albedo=mix(tissue,dentin,enamel);
    float col=clamp(oral.x*.5+16.,0.,31.999);
    int j=int(floor(col));
    vec2 lips=mix(lipEdges[j],lipEdges[j+1],fract(col));
    float top=smoothstep(-1.4,6.,lips.x-oral.y);
    float bottom=smoothstep(-1.7,4.,oral.y-lips.y);
    float cavity=smoothstep(.0,9.,lips.x-lips.y);
    float shade=(.33+.67*top*bottom)*mix(.42+.58*smoothstep(56.,97.,oral.z),1.,enamel);
    float gum=smoothstep(1.7,9.,abs(R.y+73.));
    albedo*=mix(vec3(1.),vec3(.91,.8,.65),gum*enamel);
    ao=(.058+(.34+.18*enamel)*depth)*shade*(.54+.46*cavity);
    scatter=.34;
    shine=.135*keyColor*spec(n,l,v,74.)*(.32+enamel);
    // As the tongue clears the upper lip, it leaves the shadow of the
    // mouth. Surface granulation follows the original tongue geometry.
    float outside=smoothstep(-12.,6.,oral.z-lipFront)*vUv.y;
    if(outside>.001){
      vec2 uv=vec2(R.x,R.z*.83-R.y*.62);
      float buds=noise(uv*1.26)-.5;
      float fine=noise(uv*3.2)-.5;
      float groove=exp(-.49*R.x*R.x)*smoothstep(3.,13.,oral.z-lipFront);
      vec3 pink=vec3(.57,.211,.181)*(.91+.21*buds+.1*fine-.29*groove);
      albedo=mix(albedo,pink,outside);
      ao=mix(ao,.89-.23*(1.-top),outside);
      scatter+=.22*outside;
      shine+=outside*keyColor*(.25+.42*buds)*spec(n,l,v,38.);
    }
  #endif
  #if defined(COIFFURE)||defined(WISP)
    // Tight, partly gray crops have a dark body under the bright tips.
    // Separate the pale return from pigment that survives in shadow.
    float saltCrop=longHair?0.:shortness*smoothstep(.012,.085,gray)*(1.-smoothstep(.18,.51,gray));
    float occluded=saltCrop*(1.-smoothstep(.057,.183,dot(hair,vec3(.23,.65,.12))));
    occluded*=1.-.83*combed;
    float indirect=roomOn?sat(build-6.):0.;
    // The illuminated side of the canopy contributes far more silver
    // than the shadowed side. Broad backscatter follows the key light.
    float returnLobe=smoothstep(-.03,.71,dot(v,l));
    float glancing=smoothstep(.114,.33,-v.y);
    float silverReturn=.69+.34*returnLobe+.7*glancing;
    albedo-=max(vec3(0.),albedo-hair*.19)*(mix(.24,.91,indirect)*occluded*(1.-indirect*silverReturn));
  #endif
  float colorAmount=sat(build-2.);
  #ifdef PORTRAIT
    colorAmount=coatAmount;
  #endif
  #ifdef EYES
    colorAmount=sat(build-3.);
  #endif
  #ifdef CLOTH
    colorAmount=sat(build-5.);
  #endif
  #ifdef COIFFURE
    alpha*=smoothstep(.0,.76,build-4.+.18*fuzz);
  #endif
  #ifdef HAIR
    if(build<4.+strand.r*.98)discard;
  #endif
  #ifdef FIBER
    #ifdef ROOT
      alpha*=smoothstep(4.,4.7,build);
    #else
      #ifndef STRAND_LIGHT
        if(build<4.+vUv.x*.98)discard;
      #endif
    #endif
  #endif
  if(mode==1)colorAmount=0.;
  #ifdef PLASTER
    colorAmount=0.;
  #endif
  bool clay=colorAmount<=0.;
  albedo=mix(vec3(.35,.36,.37),albedo,colorAmount);
  #if defined(PORTRAIT)
    shine=mix(keyColor*(.115*spec(n,l,v,24.)+.126*spec(n,l,v,92.)),shine,colorAmount);
  #else
    shine=mix(keyColor*.067*spec(n,l,v,38.),shine,colorAmount);
  #endif
  scatter=mix(.11,scatter,colorAmount);
  edge=mix(.06,edge,colorAmount);
  float nl=dot(n,l);
  vec3 diffuse=max(vec3(0.),(vec3(nl)+scatter*vec3(1.28,.85,.75))/(1.+scatter));
  #ifdef PORTRAIT
    // Approximate the wavelength dependence of diffusion over the
    // small-scale relief. The moving geometric normal is the coarser
    // lighting sample. Keep the oil film on the detailed normal.
    vec3 wideScatter=scatter*vec3(1.28,.85,.75);
    vec3 broadIrradiance=max(vec3(0.),(dot(baseNormal,l)+wideScatter)/(1.+scatter));
    float tissueWeight=colorAmount*(1.-stubbleMask)*(1.-.81*ear);
    diffuse=mix(diffuse,broadIrradiance,tissueWeight*vec3(.72,.28,.13));
  #endif
  vec3 fill=fillColor*(.76+.31*n.y+.16*n.z);
  float grazing=pow(1.-sat(dot(v,n)),3.);
  vec3 back=rimColor*(pow(max(dot(n,rim),.0),1.46));
  #ifdef PORTRAIT
    if(hasGroom&&longLocks) {
      float beneath=smoothstep(32.,62.,abs(R.x))*(1.-smoothstep(52.,93.,R.z));
      back*=1.-.94*beneath;
      shine*=1.-.53*beneath;
    }
  #endif
  #if defined(SKIN)||defined(CLOTH)||defined(EYES)||defined(COIFFURE)||defined(MOUTH)
    float keyVis=keyVisibility(P,nl);
    vec3 through=mix(vec3(.38,.24,.2),vec3(1.),keyVis);
    diffuse*=through;
    shine*=.17+.83*keyVis;
    fill*=.82+.18*keyVis;
  #endif
  vec3 rgb=albedo*(keyColor*diffuse+fill+back*1.24);
  #ifdef WHISKER
    // Light traversing a cluster of pale whiskers scatters into
    // its neighbors. Use the broad incident environment and the
    // mean tuft normal, rather than the tangent of a single curl.
    if(!clay && roomOn && beardMatch && silver>.01){
      vec3 outward=normalize(turn*vec3(R.x*.029,-.2,1.));
      float opposite=1.-smoothstep(-.1,.71,dot(outward,l));
      float pale=sat(max(paleRoot,chinWhite)*1.74);
      float scatterWeight=sat(build-6.)*silver*pale;
      vec3 bounced=albedo*(fillColor*.66+dot(keyColor,vec3(.21,.72,.07))*
             vec3(.34,.34,.32)*(.5+1.54*opposite));
      rgb=mix(rgb,bounced,scatterWeight*(.4+.25*opposite));
    }
    if(!clay && beardMatch){
      // Attenuate the contribution of indirect light inside the beard.
      // An aggregate normal orients each clump toward the source even
      // when the normal of the individual strand faces the other way.
      vec3 axis=normalize(turn*vec3(R.x*.025,-.08,1.-.56*smoothstep(42.,68.,abs(R.x))));
      float incident=sat(dot(axis,l)) * dot(keyColor,vec3(.23,.65,.12));
      float flank=smoothstep(5.,20.,abs(R.x))*(1.-smoothstep(27.,43.,abs(R.x)));
      // A thin scattering layer at the ear. The outer tips continue
      // the key across the gap between the scalp and the short beard.
      float sideTip=smoothstep(57.,71.,abs(R.x))*(1.-smoothstep(30.,56.,R.z))*smoothstep(10.,32.,-R.y)*(1.-smoothstep(44.,73.,-R.y));
      float lighter=sideTip*silver*beardSilver*sat(build-6.)*(.45+.82*pepper);
      rgb+=lighter*(.027*keyColor*(.59+.26*incident)+.27*fillColor);
      float shade=mix(.32,1.,smoothstep(.06,1.8,incident));
      float shadow=(1.-smoothstep(.24,1.3,incident))*smoothstep(31.,53.,abs(R.x));
      float incidentWeight=smoothstep(.03,1.85,incident);
      float response=shade*(1.-.21*flank*chinRise);
      float nearJaw=cheekTuft+smoothstep(43.,58.,abs(R.x))*.25;
      response+=1.14*incidentWeight*nearJaw+.15*incidentWeight*chinRise;
      // With no environment the fill replaces the broad return from the room.
      response=mix(response,.94,.93*float(!roomOn));
      response*=1.-.42*flank*chinRise*(1.-smoothstep(.32,.76,pepper));
      response*=1.+.47*split*chinRise*incidentWeight;
      response+=.39*patchTuft*silver;
      response+=.43*split*chinRise;
      rgb*=mix(vec3(1.),vec3(1.19,.99,.89)*response,sat(build-6.));
      rgb+=keyColor*.135*incident*silver*paleCheek;
      rgb+=keyColor*vec3(.27,.22,.2)*silver*patchTuft*beardSilver*(.18+.47*incidentWeight);
      rgb*=1.+.57*chinRise*split*(.66+pepper);
      // Silvery tufts keep a dark bed directly below the lip. Cluster
      // the pale ends along the convex chin as they reach the light.
      float exposedTip=smoothstep(94.,121.,-R.y+7.*(fly-.5)+5.*(pepper-.5));
      float cluster=flank*smoothstep(82.,96.,-R.y)*beardSilver;
      rgb*=1.+cluster*mix(-.86,.71,exposedTip);
      rgb+=silver*cluster*exposedTip*fillColor*(.86+.66*fly)*(1.-incidentWeight);
      rgb*=1.-.15*cheekTuft*(1.-incidentWeight);
      float incoming=dot(keyColor,vec3(.23,.65,.12));
      float broad=smoothstep(1.32,2.08,incoming);
      float shadowed=1.-smoothstep(-.47,.33,dot(axis,l));
      float bright=smoothstep(.1,.91,dot(axis,l));
      if(!roomOn) {
        rgb+=fillColor*shadowed*(.044+.23*silver+.56*silver*cluster);
        rgb+=fillColor*.24*patchTuft*silver;
        rgb*=1.-.4*chinRise*split;
        rgb*=1.-.53*bright*cheekTuft;
      } else {
        rgb+=broad*keyColor*.19*cheekTuft*silver;
        rgb*=1.+broad*split*chinRise*.43;
        rgb*=1.+.26*broad*smoothstep(36.,55.,abs(R.x));
      }
      // A pale shaft retains a broad neutral reflection on the side
      // turned away from the key, even close to the mouth.
      rgb+=vec3(.091,.094,.092)*silver*broad*(patchTuft+.58*flank*exposedTip);
      rgb*=1.-.68*cluster*(1.-exposedTip);
      float bow=smoothstep(96.,112.,-R.y+4.2*pepper);
      rgb*=max(.08,1.+flank*beardSilver*(.9*bow-.67));
      // Light reflected by pale whiskers inferred from the actual input.
      // Preserve pigment under the chin where the direct light is weak.
      rgb+=finePigment*silver*(.43+.89*patchTuft-.15*chinRise)*(fillColor*1.92+keyColor*(.131+.33*incidentWeight));
      // Occlusion rolls off at the exposed tips. Measured silver on
      // the roots should not give an entire lock the brightness of its ends.
      if(roomOn){
        float height=-R.y+6.*smoothstep(14.,34.,abs(R.x))+4.2*(pepper-.5)+3.1*(fly-.5);
        float buried=smoothstep(97.,102.,height)*(1.-smoothstep(108.,115.,height));
        float attenuation=buried*flank*smoothstep(.19,.64,beardSilver)*smoothstep(61.,91.,R.z);
        rgb*=1.-.76*attenuation;
        // A curl that clears the darker roots picks up light from
        // above without brightening the lowest ends at the neck.
        float lifted=smoothstep(107.,115.,height)*(1.-smoothstep(120.,129.,height));
        rgb*=1.+.43*broad*cluster*silver*lifted;
      }
      // Transmitted light between whiskers stands out at the corners
      // of the mouth. Keep the effect on the lifted tips, near the lip.
      if(roomOn && R.z>82. && -R.y<80.) {
        float spread=abs(R.x);
        float comb=smoothstep(83.,103.,R.z)*(1.-smoothstep(24.,38.,spread))
          *smoothstep(42.,50.,-R.y)*(1.-smoothstep(67.,78.,-R.y));
        float tuft=smoothstep(4.,15.,spread);
        float filament=smoothstep(.27,.88,pepper);
        float milk=.014+.089*filament+2.2*silver+beardSilver*8.55*smoothstep(.83,.988,vUv.x)*(.38+.92*smoothstep(.6,1.29,vUv.y));
        vec3 backlight=fillColor*.14+vec3(incoming*.085);
        rgb+=backlight*milk*comb*(.36+1.68*tuft)*(.63+.62*fly)*(.115+.885*broad);
        alpha*=1.-comb*mix(.81,.065,smoothstep(1.,7.,spread+2.4*(fly-.5)));
      }
      // Pale whiskers reflect a broad neutral component. Keep a
      // darker base beneath the tips in oblique light.
      float rimWhite=cluster*chinRise*silver;
      float dry=smoothstep(101.,114.,-R.y+6.*fly+4.*pepper);
      rgb*=mix(vec3(1.),mix(vec3(1.12,.84,.76),vec3(.96,1.22,1.47),broad)
           *mix(.25+.44*broad,1.12,dry),rimWhite*float(roomOn));
      rgb+=keyColor*rimWhite*broad*vec3(.095,.119,.138)*smoothstep(.26,.75,pepper);
      float hinge=smoothstep(25.,33.,abs(R.x))*(1.-smoothstep(33.,42.,abs(R.x)))*smoothstep(52.,64.,-R.y)*(1.-smoothstep(79.,96.,-R.y));
      rgb*=1.-.39*(1.-broad)*hinge*float(roomOn);
      rgb+=rimWhite*vec3(.32,.35,.39)*broad*(.62+.7*pepper);
      rgb+=rimWhite*(1.-broad)*dry*rimColor*.086*(1.-incidentWeight);
      float recess=(1.-broad)*rimWhite*(1.-smoothstep(99.,115.,-R.y));
      rgb*=1.-.71*recess*float(roomOn);
      if(!roomOn){
        rgb+=fillColor*rimWhite*(.69+.85*(1.-dry));
        rgb+=fillColor*silver*(.28*patchTuft+.12*hinge);
      }
      // Pale chin hair scatters light along and across the bundle.
      // The light over the far side includes a wide neutral return
      // from the room. A dark shaft only receives the surface lobe.
      if(roomOn){
        float band=smoothstep(8.,21.,abs(R.x))*(1.-smoothstep(36.,51.,abs(R.x)));
        float ends=smoothstep(106.,121.,-R.y+4.*pepper)*band;
        float ash=ends*silver*max(beardSilver,localSilver);
        float knot=patchTuft*smoothstep(81.,92.,-R.y)*smoothstep(.16,.61,beardSilver);
        rgb+=knot*silver*(fillColor*.21+vec3(.05*incoming))*(.75+.61*pepper)*(.14+.86*broad);
        float dense=knot*(1.-smoothstep(5.,18.,abs(R.x)));
        float raised=smoothstep(.5,.89,vUv.x)*smoothstep(.29,.84,pepper);
        rgb*=1.-dense*(.36-.31*raised);
        rgb+=knot*raised*(fillColor*.25+vec3(incoming*.28*broad));
        alpha*=1.+(.51+1.91*raised)*knot;
        vec3 bounce=fillColor*.83+vec3(.31,.31,.29)*incoming;
        float across=1.-smoothstep(-.27,.72,dot(axis,l));
        // Keep the dark parting and give each shaft a warm broad
        // reflection where it turns along the lower jaw.
        float fold=1.-smoothstep(8.,21.,abs(R.x)+3.*pepper);
        float margin=smoothstep(23.,44.,abs(R.x))*(1.-smoothstep(61.,71.,abs(R.x)));
        margin*=smoothstep(66.,104.,-R.y+.62*(abs(R.x)-29.));
        float trim=beardSilver*margin*silver;
        // Dense interreflection and the transmitted lobe separate
        // as the observer moves around a clump.
        float axial=sat(dot(axis,v));
        float returnLight=1.-.55*smoothstep(.72,.986,axial)*across;
        rgb+=bounce*ash*(quick?.58:.21)*(1.19+1.19*across)*returnLight*(.83+.38*pepper)*vec3(1.09,1.,.88);
        // Multiple crossings scatter the wall light out toward a
        // glancing viewer along the edge of the jaw.
        float glancing=1.-smoothstep(.23,.89,axial);
        float tuft=trim*(.28+.94*pepper);
        rgb+=bounce*tuft*(.28+.38*across+glancing*(.62+1.27*across));
        alpha*=1.+tuft*(.31+glancing*.7);
        rgb*=1.-.49*fold*chinRise*(1.-.55*across);
        // At full density neighbouring hairs occlude the fill.
        // A short path to the key still lights individual pale tips.
        if(!quick){
          float pack=sat(trim+silver*band*beardSilver*smoothstep(93.,106.,-R.y));
          float path=smoothstep(.02,.64,dot(axis,l));
          rgb*=1.-pack*(1.-path)*(.57-.38*broad);
          rgb+=ash*path*keyColor*(1.-broad)*.49*(.42+pepper);
        }
        // Concentrate reflections on individual exposed fibres.
        // Strand shade is constant along its entire length.
        float glint=smoothstep(.63,1.41,vUv.y+.32*(pepper-.5));
        float lift=sat(ash+.56*trim+.33*knot);
        rgb*=1.+lift*(1.74*glint-.81);
        // Weak direct light skims the silver tips at the outer contour.
        float grazing=smoothstep(.33,.94,1.-axial);
        rgb+=keyColor*ash*grazing*(1.-broad)*(.43+.32*glint);
        rgb*=mix(vec3(1.),vec3(1.06,1.,.88),lift*(1.-broad));
        // A second path through exposed tips at the jaw silhouette.
        float coreEdge=ash*smoothstep(12.,26.,abs(R.x))*(1.-smoothstep(39.,54.,abs(R.x)));
        float tipLight=smoothstep(114.,128.,-R.y+4.*pepper);
        vec3 warmFill=bounce*vec3(1.08,1.,.71);
        rgb+=coreEdge*warmFill*(.32+1.16*pepper)*(.59*(1.-across)*(1.-broad)+tipLight*(.087+broad*.78));
        float spray=smoothstep(108.,120.,-R.y+4.*pepper+smoothstep(19.,45.,abs(R.x))*9.);
        float fringe=tuft*spray*smoothstep(37.,54.,abs(R.x))*(1.-.56*broad*across);
        rgb+=fringe*warmFill*(1.74+2.18*broad*(1.-across));
        alpha*=1.+fringe*1.38;
        float tail=smoothstep(119.,128.,-R.y+pepper*3.)*(1.-smoothstep(13.,31.,abs(R.x)));
        rgb+=tail*warmFill*silver*beardSilver*(.43+pepper)*2.14*across;
        // A few grey whiskers wrap around the central point.
        float crossings=fold*silver*beardSilver*smoothstep(111.,122.,-R.y+2.*fly);
        rgb+=crossings*(.29+1.11*pepper)*bounce*(.305+broad*.87);
        float apex=fold*silver*beardSilver*smoothstep(116.,126.,-R.y+2.*fly);
        rgb+=apex*bounce*(.28+.62*glint);
        // Light transmitted through a pale cluster also reaches shafts
        // emerging above the dark underlayer. Use shaft pigment to keep
        // this component coherent along individual whiskers.
        float greyTip=band*silver*max(beardSilver,localSilver)*smoothstep(90.,105.,-R.y+4.*pepper);
        float freeShaft=smoothstep(.21,.79,pepper*.49+vUv.y*.51);
        float shaftBase=smoothstep(110.,125.,-R.y+3.*pepper);
        float wrap=1.31-.91*across-1.05*shaftBase*(1.-across);
        wrap+=.31*(1.-broad)*across;
        wrap*=1.-.53*shaftBase*(1.-across);
        // Higher key intensity separates isolated lit tips from
        // neighboring dark strands buried inside a pale tuft.
        float forward=smoothstep(.34,.86,glint*.76+pepper*.24);
        float variation=mix(.83,2.78*forward+.13,broad);
        rgb+=bounce*greyTip*(.17+.85*freeShaft)*wrap*variation;
        alpha*=1.+greyTip*(.04+.18*freeShaft)*(1.-.38*across)*variation;
        // The underside of a tuft sees less of the key and the ceiling.
        // Lose direct light before muting the light through its ends.
        float beneath=smoothstep(109.,125.,-R.y+2.5*pepper);
        float pile=smoothstep(.13,.71,localSilver)*silver*beneath;
        float sweepUnder=fold*beneath*smoothstep(.04,.29,localSilver);
        rgb*=1.-pile*(.33+.33*broad)-.22*broad*sweepUnder;
        rgb+=sweepUnder*bounce*(.16+.39*glint)*silver;
        alpha*=1.+ash*(quick?-.11:-.14);
      }
      // The undercurl is screened from overhead light by the chin.
      // Thin, low-angle light can still reach the exposed underside.
      float baseEdge=smoothstep(118.,133.,-R.y+3.2*pepper+3.8*fly)*(1.-smoothstep(14.,35.,abs(R.x)));
      float underLight=smoothstep(.07,.78,dot(turn*vec3(0.,-1.,0.),l));
      // Keep silver locks on both flanks separated by a dark tuft.
      float spread=smoothstep(9.,24.,abs(R.x)+2.35*(fly-.5));
      float shadeRoot=mix(.021,.28,spread)*(.71+.54*pepper);
      rgb*=mix(1.,mix(shadeRoot,.68,underLight),baseEdge);
      // Weight six preintegrated optical columns by the direction of
      // the key and the camera. Keep some indirect light in dense tufts.
      vec3 localKey=l*turn, localEye=v*turn;
      vec3 skyDepth=densePositive+denseNegative;
      float directBlock=dot(localKey*localKey,mix(denseNegative,densePositive,step(vec3(0.),localKey)));
      float eyeBlock=dot(localEye*localEye,mix(denseNegative,densePositive,step(vec3(0.),localEye)));
      float isolation=dot(skyDepth,vec3(.16666667));
      float region=smoothstep(.1,.44,beardSilver)*smoothstep(77.,106.,-R.y);
      float canopy=.63*directBlock+.37*isolation;
      float dayKey=smoothstep(1.32,2.08,incoming);
      float underside=smoothstep(110.,133.,-R.y+.0076*R.x*R.x)*smoothstep(.07,.36,localSilver);
      float rimMask=1.-smoothstep(.10,.25,isolation);
      float upward=smoothstep(-.1,.43,localKey.y);
      float screened=canopy*(.67+.21*upward);
      float crease=smoothstep(.14,.52,localSilver)*smoothstep(89.,110.,-R.y);
      float recessed=crease*(1.-smoothstep(107.,123.,-R.y));
      float ridge=underside*(1.-.71*rimMask);
      float throughLight=smoothstep(-.04,.61,dot(localKey,vec3(R.x*.036,-.16,.58)));
      rgb*=1.+region*(.135+.112*dayKey-screened*(1.-.37*dayKey)-.44*rimMask*underside);
      rgb*=1.-.42*recessed*(1.-dayKey)*region;
      rgb+=region*silver*crease*(.19+.81*pepper)*(.16*fillColor+.037*keyColor)
         *(.08+.18*dayKey+ridge*(.61+.76*throughLight));
      // The diffuse response of the shirt is brightest on the
      // surface facing the underside. Reflect the diffuse component
      // through loosely packed silver ends just above the neckline.
      float loose=smoothstep(.4,.83,pepper+.17*vUv.y);
      float backscatter=region*silver*crease*underside*(1.-.55*eyeBlock);
      vec3 returnLight=fillColor*(.16+.53*shirt)+keyColor*(.068+.105*shirt);
      rgb+=backscatter*returnLight*(.24+1.63*loose)*(.64+.36*ridge);
      // Loose mid-length tips reflect more of the light from above.
      // Fade to the denser, occluded underside before reaching the throat.
      float crownTip=region*crease*silver*smoothstep(96.,110.,-R.y)
                    *(1.-smoothstep(115.,128.,-R.y))*(1.-eyeBlock);
      float skyVis=smoothstep(-.14,.68,dot(localKey,normalize(vec3(R.x*.029,.43,.67))));
      rgb+=crownTip*(.26+.91*loose)*(.25+.75*skyVis)*(.19*keyColor+.73*fillColor);
      // Broad scatter along pale fibres between the observer and the key.
      // Use the same bundle response on either cheek as the light moves.
      float ledge=smoothstep(5.,18.,abs(R.x))*(1.-smoothstep(33.,51.,abs(R.x)));
      float opposing=smoothstep(-.21,.27,-localEye.x*localKey.x);
      // Spread the change in density over a wider arc under a soft key.
      opposing=mix(smoothstep(-.2892,.3492,-localEye.x*localKey.x),opposing,dayKey);
      float directSide=smoothstep(-.53,1.13,localKey.x*sign(R.x));
      float pale=ledge*smoothstep(.06,.39,max(localSilver,.31*beardSilver));
      float bank=smoothstep(87.,101.,-R.y+2.*pepper+3.*dayKey)*(1.-smoothstep(95.+10.*opposing,110.+11.*opposing,-R.y));
      float reflection=pale*bank*directSide*(1.-.58*eyeBlock);
      float strands=mix(.37+.42*localSilver+.31*silver,.1+1.75*silver,dayKey);
      rgb+=keyColor*reflection*strands*(.84+.36*pepper)*(.59+1.53*opposing)*(1.01+.47*dayKey);
      #ifdef STRAND_LIGHT
        // The mixed pigment at the center screens indirect light.
        // Preserve visible variation between sunlit ends.
        float trunk=smoothstep(91.,111.,-R.y+2.*fly)*(1.-smoothstep(115.,131.,-R.y));
        float funnel=1.-smoothstep(5.,27.,abs(R.x)+2.*pepper);
        float body=region*sat(build-6.)*(1.-incidentAmount);
        float shield=.22*(1.-dayKey)*(.81+.42*trunk)+.41*funnel*trunk;
        rgb*=max(.16,1.+body*(.87*(pepper-.5)*dayKey-shield));
      #endif
      float retreat=smoothstep(-.32,.98,-localKey.x*sign(R.x));
      rgb*=1.-retreat*region*ledge*(.54+.28*loose)*opposing*opposing*(1.-.88*dayKey);
      alpha*=1.+region*(.125-.57*eyeBlock-.36*rimMask*underside+ridge*.21);
      // The darker hairs transmit reddish light from skin. Strong
      // incident light scatters back out through the pale bundles.
      float tuft=smoothstep(85.,102.,-R.y+4.*loose)*(1.-smoothstep(114.,128.,-R.y));
      float mantle=lipDrive*region*tuft*(1.-.63*eyeBlock);
      float ivory=mantle*ledge*(.26+.74*silver);
      float visible=smoothstep(-.42,.38,localEye.x*sign(R.x));
      float shadowFoot=smoothstep(99.,115.,-R.y+3.*loose);
      rgb*=1.+mantle*vec3(.231,-.031,-.25)*(1.-dayKey)*(1.-.86*opposing*directSide);
      rgb*=1.-(1.-dayKey)*(1.-opposing)*ivory*directSide*visible*.95;
      vec3 scatter=mix(vec3(1.21,.98,.84),vec3(.77,1.,1.18),directSide*dayKey)*keyColor;
      // Direct return is masked by the upper layers of the tuft.
      // The shafts facing down retain the diffuse garment bounce.
      float underTuft=smoothstep(108.,122.,-R.y+.008*R.x*R.x+3.*pepper);
      float rollUnder=underTuft*dayKey;
      rgb*=1.-region*lipDrive*rollUnder*(.035+.225*directSide)*(.31+.69*silver);
      rgb+=ivory*scatter*(1.-.98*rollUnder)*(.39+.86*loose)*(dayKey*(.24+1.09*directSide)+.16*retreat*(1.-opposing)*shadowFoot*shadowFoot);

      // In short hair, light reflected from skin through the gaps
      // warms the lower half of the shaft. Silver hairs retain a
      // cooler glint on the side turned toward the key.
      float mustache=smoothstep(41.,50.,-R.y)*(1.-smoothstep(62.,74.,-R.y))
        *(1.-smoothstep(22.,36.,abs(R.x)))*smoothstep(86.,104.,R.z);
      float part=1.-smoothstep(3.,13.,abs(R.x));
      float brushLight=sat(dot(localKey,normalize(vec3(R.x*.052,-.08,1.))));
      float exposed=smoothstep(.32,.89,occ)*(1.-eyeBlock);
      float upperGlint=smoothstep(.48,.82,pepper*.51+vUv.y*.49);
      float warm=mustache*dayKey;
      rgb*=1.-mustache*(.2+.57*canopy)*(.43+.57*dayKey);
      rgb+=warm*vec3(.09,.038,.015)*(.19+.98*part+.64*throughLight)*exposed;
      rgb+=warm*keyColor*vec3(.12,.107,.09)*exposed*(.16+.74*upperGlint)*brushLight*brushLight;
      alpha*=1.-warm*(.25+.42*part)*(.35+.65*exposed);
    // Begin jaw light
      if(roomOn && build>6. && incidentAmount<1.){
        float saltLevel=smoothstep(.075,.46,beardSilver);
        float reflected=saltLevel*sat(build-6.)*(1.-incidentAmount);
        float outerJaw=smoothstep(52.,68.,abs(R.x))*(1.-smoothstep(36.,63.,R.z));
        float alongJaw=outerJaw*smoothstep(39.,59.,-R.y)*(1.-smoothstep(65.,90.,-R.y));
        // In a pale sideburn, short paths to the light expose both
        // gray and warm dark shafts. Follow the local optical depth.
        float escape=.23+.77*smoothstep(.06,.73,incident);
        float halo=alongJaw*reflected*(1.-.68*eyeBlock)*(.64+.36*loose)*(.14+.86*smoothstep(.06,.62,incident));
        vec3 returnFlux=vec3(1.21,.96,.77)*(.16*keyColor*escape+.79*fillColor);
        rgb+=returnFlux*halo*(.45+2.15*silver+.12*pepper);
        alpha*=1.+.65*halo*silver;
        // A short curl can see the back light even if its root is
        // in shadow. Keep a darker population beneath the exposed tips.
        float sideHeight=-R.y;
        float curlShelf=outerJaw*(1.-smoothstep(55.,79.,sideHeight))*reflected;
        float horizon=smoothstep(-.451,-.298,-dot(turn[2],l))*
                   smoothstep(-.78,-.17,dot(v,rim));
        float outside=smoothstep(-.28,.59,sign(R.x)*dot(turn[0],rim));
        float knot=smoothstep(.70,.91,fract(vUv.y*23.31+vUv.x*45.27)+.35*(pepper-.5));
        float saltTips=.09*silver+.91*knot;
        float upperSide=1.-smoothstep(24.,59.,sideHeight);
        float rearSide=(1.-smoothstep(14.,37.,R.z));
        float curls=smoothstep(.55,.85,pepper+.24*(vUv.y-.98));
        float strands=smoothstep(.74,.93,retain+.19*(curls-.5));
        saltTips*=.28+.72*curls;
        saltTips+=.43*strands;
        saltTips*=mix(1.-0.71,1.03,max(upperSide,rearSide*curls));
        saltTips*=smoothstep(1.,22.,sideHeight);
        rgb*=1.-.29*(1.-dayKey)*curlShelf*(1.-upperSide);
        float exposedCurl=(.51+.49*loose)*(1.-.69*eyeBlock);
        float ledge=curlShelf*outside*(1.-dayKey)*(.18+.82*horizon)*exposedCurl;
        float turned=curlShelf*(1.-dayKey)*smoothstep(.16,.75,incident);
        float sparseTips=.31+.69*smoothstep(.14,.79,retain);
        float diffuseFront=sparseTips*(.31+.69*upperSide);
        rgb+=turned*diffuseFront*0.068*keyColor*vec3(1.12,.91,.76);
        alpha*=1.-0.26*turned*upperSide;
        float frostLine=curlShelf*dayKey*smoothstep(.16,.94,incident);
        rgb*=1.-0.5*frostLine;
        rgb+=1.32*ledge*saltTips*rimColor*vec3(1.43,.94,.68);
        alpha*=1.+ledge*saltTips*.68-.24*frostLine;
        rgb+=vec3(1.26,.92,.73)*frostLine*0.08*upperSide*keyColor;
        alpha*=1.-0.21*frostLine;
        // Attenuate the grazing fill where bundles wrap below the
        // jaw. Preserve the fronts of the pale tufts at the chin.
        float foldDown=smoothstep(18.,32.,abs(R.x))*(1.-smoothstep(38.,58.,abs(R.x)));
        float bent=foldDown*smoothstep(79.,100.,-R.y+.29*(abs(R.x)-33.));
        float screenedTips=reflected*bent*(1.-.64*smoothstep(104.,123.,-R.y))*(.64+.36*silver)*(.65+.35*dayKey);
        rgb*=1.-screenedTips*.76*mix(vec3(.97,.92,.88),vec3(.82,.96,1.07),dayKey);
        // A pale tuft above the collar receives a diffuse return
        // from below. Shape this lobe around the central parting.
        float partWidth=abs(R.x)+.064*abs(R.z-77.);
        float terminal=smoothstep(112.,126.,-R.y+3.*(pepper-.5));
        float notch=(1.-smoothstep(2.,16.,partWidth))*terminal;
        float spill=reflected*notch*(.26+.74*loose)*(.36+.64*silver);
        float facingFront=1.-smoothstep(.36,.76,abs(localEye.x));
        vec3 paleReturn=vec3(1.18,.99,.84)*(.16*keyColor+.35*fillColor);
        rgb+=spill*(.17+.95*facingFront)*paleReturn;
        // Silver hairs grow through a darker, pigmented bed. Near the
        // roots, light passes through this bed on the way in and out.
        // At the ends a pale strand can pick up a direct reflection.
        float lateral=abs(R.x)+.08*abs(R.z-82.);
        float fork=1.-smoothstep(4.,17.,lateral+2.*(loose-.5));
        float reachY=-R.y+.205*lateral+3.*(pepper-.5);
        float rootMask=smoothstep(88.,103.,reachY)*
           (1.-smoothstep(105.+5.*fork,119.+10.*fork,reachY));
        float paleSide=1.-smoothstep(.12,.8,localSilver);
        float crossing=(.64+.36*paleSide)*(.73+.42*isolation+.23*eyeBlock);
        float pigmentPath=reflected*rootMask*(1.-smoothstep(26.,42.,lateral))
                 *smoothstep(45.,78.,R.z)*(.82+.41*fork)*crossing;
        vec3 transmission=exp(-0.76*pigmentPath*vec3(.64,1.,1.19));
        rgb*=transmission;
        shine*=transmission;
        float exposedEnds=(1.-rootMask)*smoothstep(99.,113.,-R.y)
              *(1.-smoothstep(118.,132.,-R.y));
        float clumps=reflected*exposedEnds*(1.-smoothstep(25.,42.,lateral))*dayKey;
        rgb*=max(.22,1.+0.26*clumps*(pepper-.49));
        // Screen the bright side of the downward turn, keeping
        // fine independent reflections along its lower edge.
        float tuck=1.-smoothstep(118.,130.,-R.y);
        float turns=smoothstep(96.,110.,-R.y+.22*lateral)*tuck;
        float tuftSpan=1.-smoothstep(24.,39.,lateral);
        float darkCore=reflected*turns*tuftSpan*fork;
        float fillSide=smoothstep(.15,.69,localKey.x*sign(R.x));
        float shadowSide=1.-fillSide;
        float excess=0.62*clumps*(.13+.87*fillSide);
        float portion=0.36*reflected*turns*tuftSpan*(.47+.53*shadowSide);
        rgb*=1.-min(.86,excess+portion+darkCore*.27);
        rgb+=0.38*reflected*tuftSpan*turns*(1.-fork)*loose*silver*
               (.35+.65*shadowSide)*(.19*keyColor+.38*fillColor);
        // A fraction of shafts are strongly pigmented from root to tip.
        // The random variable is attached to the follicle, including
        // during jaw movement and antialiasing.
        float quill=fract(83.913*vUv.x+21.543*vUv.y);
        float fleck=smoothstep(.135,.52,quill);
        float coatWeight=reflected*tuftSpan*smoothstep(86.,105.,reachY)*(.27+.73*dayKey);
        float variation=mix(.064,2.16,fleck);
        rgb*=mix(1.,variation,coatWeight);
        // Outward-facing whiskers form a darker veil over the
        // silver undercoat. Along a grazing ray their projected
        // thickness grows on the cheek facing the eye.
        float screenDepth=smoothstep(.044,0.34,localEye.x*sign(R.x));
        screenDepth=mix(smoothstep(-.04184,.42584,localEye.x*sign(R.x)),screenDepth,dayKey);
        float nap=smoothstep(4.,16.,lateral)*(1.-smoothstep(29.,47.,lateral));
        float strandDepth=smoothstep(91.,105.,reachY)*(1.-smoothstep(123.,137.,reachY));
        float density=reflected*nap*screenDepth*strandDepth;
        // Less contrast through the outer coat when directly lit.
        float rake=smoothstep(.14,.68,localKey.x*sign(R.x));
        float slope=smoothstep(.07,.26,localEye.y);
        density*=1.-0.64*rake*(1.-0.42*slope);
        float pathLength=density*(.64+0.64*eyeBlock)*(.86+.14*silver);
        vec3 fiberLoss=exp(-0.46*pathLength*vec3(.79,1.,1.12));
        rgb*=fiberLoss;
        shine*=fiberLoss;
        // Silver ends remain exposed along a short path to the surface.
        float brightSide=smoothstep(.11,.36,-localEye.x*sign(R.x));
        brightSide=mix(smoothstep(.0375,.4325,-localEye.x*sign(R.x)),brightSide,dayKey);
        float clearTips=reflected*nap*brightSide*strandDepth*silver*(1.-.57*eyeBlock);
        rgb+=0.39*clearTips*(.17*keyColor+.39*fillColor);
      }
      if(roomOn && build>6. && incidentAmount<1. && beardSilver>.08){
        float transition=sat(build-6.)*(1.-incidentAmount);
        float lateral=abs(R.x);
        float grayGain=smoothstep(.12,.52,beardSilver)*transition;
        float baseLength=-R.y+.007*R.x*R.x;
        float bed=smoothstep(87.,105.,baseLength)*(1.-smoothstep(126.,140.,baseLength));
        float patchWeight=grayGain*(1.-smoothstep(27.,42.,lateral))*bed;
        float parting=patchWeight*(1.-smoothstep(7.,19.,lateral));
        float seed=fract(vUv.x*111.741+vUv.y*58.382);
        vec3 bounced=(.26*keyColor+.68*fillColor)*vec3(1.08,1.,.93);

        // A fixed minority of pale shafts carries a stronger glint.
        // Keep the same shafts bright as the head and jaw move.
        float spangle=smoothstep(.82,.893,seed);
        float coat=patchWeight*(1.-0.85*smoothstep(102.,129.,baseLength));
        float tooth=coat*(1.+0.48*dayKey*smoothstep(8.,17.,lateral))*(0.07+0.93*dayKey);
        rgb*=1.+tooth*(2.47*spangle-0.34);
        rgb+=tooth*(.32*parting+.1*silver)*spangle*bounced;
        alpha*=1.+tooth*(.18+.42*spangle);

        float envelope=smoothstep(81.,99.,baseLength)*(1.-smoothstep(124.,140.,baseLength));
        float hairs=smoothstep(.08,.49,beardSilver)*transition*envelope*(1.-smoothstep(35.,54.,lateral));
        float foot=smoothstep(102.,119.,baseLength);
        float outer=smoothstep(19.,39.,lateral);
        float crown=(1.-outer)*smoothstep(5.,17.,lateral);
        float center=1.-smoothstep(5.,17.,lateral);
        float side=R.x/max(6.,lateral);
        float nearSide=clamp(mix(2.054,2.6,dayKey)*localEye.x*side,-1.,1.);
        float traverse=clamp(localKey.x*side*1.42,-1.,1.);
        float up=1.-foot;
        // Approximate optical depth through the central lock, pale
        // banks and outer curl. Directional terms follow the actual
        // camera and key in jaw space, in every view.
        vec4 core=mix(vec4(1.0392, -0.6827, 1.1968, -0.0908),vec4(0.2898, -0.4237, 0.0444, 0.0033),dayKey);
        vec4 tips=mix(vec4(0.1086, 0.8334, -1.0323, 0.6538),vec4(-0.3431, 0.0024, -0.2682, 0.6383),dayKey);
        vec4 grazing=mix(vec4(1.0915, -0.3333, 0.5227, -0.9869),vec4(0.4468, 0.1584, -0.1628, -0.386),dayKey);
        vec2 vertical=vec2(up,foot);
        vec2 directions=vec2(nearSide,traverse);
        float absorb=center*dot(core.xy,vertical);
        absorb+=crown*(dot(core.zw,vertical)+dot(tips.zw+foot*grazing.zw,directions));
        absorb+=outer*(dot(tips.xy,vertical)+dot(grazing.xy,directions));
        absorb-=dayKey*foot*(0.18*outer+0.035*crown);
        // Filter exceptionally bright contributions before compositing
        // subpixel whiskers over a dark undercoat. Keep chromaticity,
        // the diffuse pivot and the strong-key response.
        float softness=1.-dayKey;
        float surfaceGain=mix(0.93,1.,dayKey);
        rgb*=exp(hairs*clamp(surfaceGain*absorb,-1.37,1.37));
        float radiance=max(0.,dot(rgb,vec3(.23,.65,.12)));
        float knee=1.4464*softness*hairs;
        // The diffuse pivot follows the optical depth at the guide.
        float diffuse=0.425*(1.+0.51*hairs*clamp(absorb,-.60,.88));
        rgb*=(1.+knee*diffuse)/(1.+knee*radiance);
      }
      if (roomOn && build>6. && incidentAmount<1. && beardSilver>.08) {
        float bx=abs(R.x);
        float by=-R.y+.005*bx*bx;
        float mask=sat(build-6.)*(1.-incidentAmount)*smoothstep(.08,.41,beardSilver);
        float seat=mask*(1.-smoothstep(35.,55.,bx))*smoothstep(40.,72.,R.z);
        float bib=seat*smoothstep(76.,96.,by);

        // Hairs in the same lock catch the key together. The warp
        // follows the turn under the chin. Shaft variation is fixed.
        float arc=R.x-.14*R.z+1.48*sin(.159*by+.07*R.x);
        vec2 curl=vec2(arc,.34*by-.42*R.z);
        float bundle=noise(curl*vec2(.43,.26)+1.)-.5;
        float streak=noise(curl*vec2(1.37,.48)+5.+bundle)-.5;
        float fleck=fract(vUv.x*87.317+vUv.y*31.937)-.5;
        float rake=clamp(-1.37*localKey.x,-1.,1.)*R.x/max(9.,bx);
        float shineSide=dayKey*rake;
        float exposureMix=mix(0.230,1.,dayKey);
        float rim=smoothstep(99.,120.,by);
        float tail=bib*(1.-smoothstep(126.,140.,by));
        float modulate=exposureMix*mix(.66,1.,rim)*(1.+.54*shineSide);
        float glint=1.32*modulate*(.92*bundle+.54*streak+1.13*fleck);
        float incidence=-.083+.52*rim-.16*dayKey;
        incidence-=.066*(1.-dayKey)*rim;
        // Compensate the falloff on the side away from the key.
        incidence+=.127*(1.-dayKey)*rake;
        float grainContrast=clamp(dot(rgb,vec3(.23,.65,.12))-.34,-.22,.29);
        incidence+=.2*grainContrast*(1.-.31*dayKey);
        // Soft light travels through more fibers when viewed along
        // the jaw. Attenuate the tips opposite the key near the front.
        float facing=1.-smoothstep(.085,.6,abs(localEye.x));
        float share=(1.-dayKey)*facing*smoothstep(98.,116.,by);
        incidence-=.34*share*(0.420*rake+0.080);
        rgb*=exp(tail*clamp(glint+incidence,-1.43,1.48));
        alpha*=1.+tail*.397*modulate;
      }
    // End jaw light
      shine*=1.-.84*shadow;
      edge*=1.-.94*shadow;
    }
  #endif
  #ifdef MOUTH
    // Broad, warm light scattered at the incisal edges. Keep the
    // reflected light inside the local shadow of the animated lips.
    if(!clay){
      rgb+=dentin*enamel*depth*(keyColor*.14+fillColor*.46)*(.68+.32*cavity);
      // A dropped mandible carries the lower arch into the shadow
      // of the lower lip. Limit the attenuation to the deep aperture.
      float lower=smoothstep(.34,.72,(lips.x-oral.y)/max(1.,lips.x-lips.y));
      float aperture=smoothstep(11.,31.,lips.x-lips.y);
      float occlusion=lower*aperture*enamel;
      // The tongue receives little direct light inside an open mouth.
      // Fade out at the moving vermilion to preserve protrusion.
      float deep=smoothstep(1.,15.,lipFront-oral.z);
      occlusion+=(1.-enamel)*deep*(.48+.39*aperture)*(1.-outside);
      rgb*=1.-.79*occlusion;
      shine*=1.-.92*occlusion;
      // Incisal light and shadows from the two moving lips differ
      // even when both arches project into the same screen row.
      if(lipDrive>0.){
        vec3 original=rgb;
        float opening=lips.x-lips.y;
        float slit=1.-smoothstep(1.9,6.9,opening);
        float front=1.-smoothstep(5.,16.,abs(oral.x));
        float topRim=(1.-lowerArch)*enamel;
        float corner=smoothstep(10.,19.,abs(oral.x));
        rgb*=1.-corner*lowerArch*enamel*.44;
        vec3 wet=keyColor*.29+fillColor*.73;
        rgb*=1.-topRim*(1.-slit)*.89*(1.-smoothstep(11.,16.,opening));
        rgb+=wet*dentin*enamel*front*depth*(1.14*slit+.9*lowerArch);
        rgb+=wet*vec3(.45,.156,.111)*deep*front*slit*(1.-enamel);
        rgb+=wet*vec3(.16,.046,.039)*lowerArch*front*depth*(1.-enamel);
        // Reddish light re-entering from the adjacent lip, strongest
        // in the embrasures where little direct light reaches the tooth.
        rgb+=wet*vec3(.139,.033,.027)*depth*(1.-corner)*(.43+1.18*lower);
        rgb*=mix(vec3(1.),vec3(1.04,.89,.84),enamel);
        // Rounded, protruding lips cast a deeper shadow onto both
        // arches than a broad slit of the same height.
        float funnel=smoothstep(9.,15.,lipFront-oral.z)*slit;
        rgb*=1.-funnel*(.19+.66*enamel);
        // The tips of the incisors return some skylight through
        // thin enamel. Let the response follow the local lip edges.
        float cut=smoothstep(1.,8.,opening);
        rgb+=wet*dentin*topRim*front*depth*cut*.18;
        rgb*=1.-deep*(1.-enamel)*cut*.69;
        rgb*=1.-lowerArch*enamel*(1.-front)*.56;
        float flank=smoothstep(.58,.99,abs(crownLocal.x));
        float tip=(1.-smoothstep(.12,3.,crownLocal.y));
        float incisor=enamel*front*depth;
        rgb*=1.-incisor*flank*.44;
        rgb+=wet*dentin*incisor*(1.-flank)*tip*cut*mix(.13,.42,lowerArch);
        rgb*=mix(vec3(1.),vec3(1.09,1.07,1.15),incisor*lowerArch*cut);
        // An elevated lip exposes the crowns to direct light even
        // when the jaws are close together in a smile.
        float exposed=smoothstep(4.6,9.4,lipExposure);
        // Light arriving from the opposite rim falls off as the
        // mandible drops. Keep a little on the front cutting edge.
        float drop=smoothstep(14.,31.,lipEdges[16].x-lipEdges[16].y);
        float bounce=(1.-.93*exposed)*(1.-.93*drop);
        rgb=mix(original,rgb,lipDrive*(1.-outside)*bounce);
      }
    }
  #endif
  #ifdef COIFFURE
    if(!clay) rgb=mix(rgb,albedo*(keyColor*.41+fillColor*1.32),measured*.78);
  #endif
  #ifdef PORTRAIT
  float socket=0.;
  if (!clay) {
    // A single view retains some diffuse shading. Soften the additional key light.
    vec3 ambient=keyColor*.325*through+fillColor*1.18+back*.66;
    // At grazing incidence only a fraction of the key reaches the far
    // cheek. Use the light direction to keep this term mobile.
    float wrap=smoothstep(.09,.82,nl+.12);
    ambient-=keyColor*(1.-wrap)*.18*through;
    rgb=mix(rgb,albedo*ambient,.37*coverage*colorAmount);
    socket=exp(-pow(length(vec2((abs(R.x)-33.)*.59,R.y-2.))*.05,2.))*smoothstep(57.,80.,R.z);
    // Darken the fold beneath the brow ridge with an occlusion
    // term fixed to the moving lid. Preserve the lower tear ridge.
    float medial=1.-smoothstep(7.,23.,abs(R.x));
    float orbit=smoothstep(1.,4.,R.y)*(1.-smoothstep(8.,17.,R.y))*socket;
    float sideLight=smoothstep(1.18,2.,keyColor.r);
    float unlit=1.-smoothstep(.04,.66,dot(normalize(N),l));
    rgb+=albedo*fillColor*.44*socket*coverage*colorAmount;
    // The lower lid rolls back toward the socket. A broad shadow under
    // the rim keeps the lower wet line separate from cheek sheen.
    float browShade=smoothstep(-1.,3.,R.y)*(1.-smoothstep(8.,15.,R.y))*socket;
    rgb*=1.-browShade*(.13+.17*sideLight)*coverage*colorAmount;
    shine*=1.-.18*browShade*colorAmount;
    // Tissue in the thin region toward the lower lid catches the area
    // source in a narrow strip, broken up by creases in the skin.
    float thin=exp(-pow(abs(R.y+10.)*.32,2.))*smoothstep(25.,36.,abs(R.x))*(1.-smoothstep(42.,57.,abs(R.x)));
    shine+=thin*smoothstep(68.,85.,R.z)*colorAmount*keyVis*keyColor*.066*spec(n,l,v,12.)*(.65+sideTexture);
    float trough=exp(-pow(abs(R.y+6.1)*.131,2.))*socket;
    float troughAmount=trough*coverage*colorAmount*(.54-.48*sideLight);
    rgb*=1.-troughAmount;
    shine*=1.-troughAmount;
    float shadowFold=orbit*(.47+.34*unlit);
    float nasal=medial*smoothstep(-6.,4.,R.y)*(1.-smoothstep(19.,39.,R.y))*smoothstep(70.,92.,R.z);
    // The upper lid unrolls as it descends. The newly visible skin
    // cannot inherit the dark lashes and iris in the projected photo.
    float unfurl=smoothstep(1.2,6.7,-foldCoord.z)*smoothstep(.1,4.,R.y)*socket;
    float blink=unfurl*(1.-smoothstep(11.,17.,R.y))*coverage*colorAmount;
    vec3 lidColor=pow(max(complexion,vec3(.01)),vec3(2.2))*(.85+.51*sideTexture);
    vec3 bounce=keyColor*through*(.32+.36*wrap)+fillColor*1.35+back*.41;
    rgb=mix(rgb,lidColor*bounce,blink*.73);
    float fringe=smoothstep(.05,.95,vUv.x)*colorAmount;
    float tearLine=smoothstep(.18,.96,vUv.y)*colorAmount;
    rgb*=1.-fringe*(.39+.44*unfurl);
    shine*=1.-fringe*.67;
    // A fine meniscus along the moving lower lid.
    vec3 water=keyColor*keyVis*(.068*spec(n,l,v,18.)+.017*wrap)+.022*fillColor;
    shine+=water*tearLine*(1.18+sideTexture);
    // Fine broken highlights on the bag below each lid.
    float bag=exp(-pow(abs(R.y+9.+.022*(abs(R.x)-33.)*(abs(R.x)-33.))*.21,2.))*socket*coverage;
    float strandBreak=max(0.,.63 + 4.4*sideTexture + 6.1*grain);
    shine+=keyColor*bag*keyVis*colorAmount*strandBreak*.092*spec(n,l,v,9.);
    rgb*=1.-.25*bag*colorAmount*sideTexture;
    shadowFold*=1.-.89*blink;
    rgb*=1.-coverage*max(shadowFold,nasal*.412)*colorAmount;
    // Tissue at the inner canthus scatters fill in the shadow of the nose.
    float canthus=exp(-pow(abs(abs(R.x)-16.)*.098,2.)-pow(abs(R.y-3.)*.142,2.));
    rgb+=canthus*coverage*colorAmount*albedo*fillColor*(.63+.59*blink);
    shine*=1.-.58*orbit;
    // Bound residual frontal light on the cheek facing away from
    // the key. The shadow moves when the light crosses the nose.
    rgb*=1.-.235*unlit*sideLight*cheekPad*coverage*colorAmount;
    if(beardMatch && beard){
      float y=-R.y, x=abs(R.x);
      if(roomOn&&localSilver>.001){
        // Along the underside, light that enters a cluster of white
        // hairs exits another shaft even where the skin is in shadow.
        float tips=smoothstep(105.,119.,y+smoothstep(13.,26.,x)*5.);
        float core=localSilver*tips*smoothstep(9.,21.,x)*(1.-smoothstep(36.,53.,x));
        float across=1.-smoothstep(-.24,.79,dot(normalize(turn*vec3(R.x*.024,-.15,1.)),l));
        vec3 neutral=vec3(dot(keyColor,vec3(.23,.65,.12)));
        vec3 indirect=fillColor*.66+neutral*vec3(.28,.264,.23);
        // Separate the shaded root bed from the crest that faces
        // the key. Keep the boundary attached to the rest surface.
        float wall=smoothstep(1.32,2.08,neutral.g);
        float inner=smoothstep(5.,12.,x)*(1.-smoothstep(16.,23.,x+1.75*grain));
        float rootBand=smoothstep(101.,108.,y)*(1.-smoothstep(118.,125.,y));
        float crease=inner*rootBand*localSilver*(1.-across)*mix(.89,.26,wall);
        float crown=smoothstep(18.,24.,x)*(1.-smoothstep(27.,36.,x));
        float loose=core*(1.-across)*crown;
        // Multiple scattering at the base of overlapping clumps.
        float basin=localSilver*smoothstep(10.,21.,x)*(1.-smoothstep(38.,55.,x));
        basin*=smoothstep(89.,98.,y)*(1.-smoothstep(105.,122.,y));
        rgb+=basin*indirect*mix(.12,.093,wall)*(.21+.89*across+.33*grain)*(.34+.66*smoothstep(12.,34.,x));
        rgb*=1.-crease;
        float hollow=localSilver*across*smoothstep(26.,35.,x)*(1.-wall)*smoothstep(89.,99.,y)*(1.-smoothstep(108.,117.,y));
        rgb*=1.-.74*hollow;
        rgb+=core*indirect*across*(1.-smoothstep(16.,22.,x))*mix(.39,.068,wall);
        rgb*=1.-.43*core*across*smoothstep(29.,36.,x)*(1.-smoothstep(112.,124.,y));
        rgb+=core*indirect*vec3(.091,.078,.062)*smoothstep(114.,126.,y)*(1.-smoothstep(21.,30.,x));
        rgb+=loose*indirect*mix(.37,.068,wall)*(.89+.43*grain+.34*sideTexture);
        rgb+=core*(quick?(.11+.13*across):(.096+.014*across))*indirect*(.84+.47*grain+.28*sideTexture)*(1.-crease);
        // The dense surface is in shadow behind the sparse lit tips.
        // At grazing angles the bright chin pigment otherwise ends in
        // an opaque line across the whiskers.
        float rimBed=max(localSilver,.39*beardSilver)*smoothstep(106.,123.,y+2.*grain+3.*sideTexture);
        float tangent=1.-smoothstep(.21,.71,sat(dot(baseNormal,v)));
        float downward=1.-smoothstep(74.,103.,R.z);
        rgb*=1.-.91*rimBed*max(tangent,.76*downward);
      }
      float line=y-.14*x;
      float upper=smoothstep(46.,54.,line)*(1.-smoothstep(59.,66.,line))*(1.-smoothstep(21.,36.,x))*smoothstep(87.,106.,R.z);
      float lowKey=1.-smoothstep(.96,2.1,dot(keyColor,vec3(.23,.65,.12)));
      rgb*=1.-.69*upper*lowKey*colorAmount;
      rgb+=upper*albedo*fillColor*1.18*(1.-lowKey)*colorAmount;
      shine*=1.-.81*upper;
      if(roomOn){
        // Occlusion from fine hairs that the source could not resolve.
        // Preserve the input as more texels become available per mm.
        float u=abs(foldCoord.x),y0=-foldCoord.y;
        float lowSource=1.-smoothstep(1.1,2.7,photoScale);
        float lipKey=smoothstep(1.32,2.08,dot(keyColor,vec3(.23,.65,.12)));
        float span=y0-.14*u;
        float nest=(1.-smoothstep(3.8,15.,u))*smoothstep(49.,56.,span)*(1.-smoothstep(64.,69.,span));
        float arch=smoothstep(6.,16.,u)*(1.-smoothstep(21.,29.,u))
            *smoothstep(50.,58.,span)*(1.-smoothstep(65.,71.,span));
        float matte=lowSource*colorAmount*smoothstep(85.,104.,R.z);
        rgb*=1.-matte*nest*mix(.994,.39+.17*smoothstep(.46,.72,dot(baseNormal,l)),lipKey);
        rgb+=matte*arch*(fillColor*.048+vec3(.039,.035,.033)*lipKey)*(.51+.91*dot(n,l));
        float rimOfLip=smoothstep(58.,60.,span)*(1.-smoothstep(64.,67.,span))*(1.-smoothstep(4.,12.,u));
        rgb*=1.-matte*rimOfLip*mix(.79,.7*(1.-smoothstep(.32,.56,dot(baseNormal,l))),lipKey);
        // Warmer light through the thinning parting between both tufts.
        float channel=smoothstep(54.,60.,span)*(1.-smoothstep(61.,65.,span));
        rgb+=channel*nest*matte*lipKey*vec3(.029,.022,.02)*(1.-smoothstep(3.,10.,u));
      }
    }
    // Remove warm diffuse color at the zygomatic prominence where
    // the new key excites the more neutral surface layer. Near the
    // terminator retain the warmer light scattered through tissue.
    float highCheek=cheekPad*smoothstep(67.,87.,R.z)*smoothstep(4.,20.,-R.y)*coverage*colorAmount;
    float litPlane=smoothstep(.36,.78,dot(baseNormal,l))*keyVis;
    float cheekLight=highCheek*litPlane;
    float pigmentWeight=1.-smoothstep(.47,.70,skinL);
    float pool=smoothstep(-.06,.34,dot(baseNormal,l))*(1.-litPlane);
    rgb*=1.-highCheek*pool*.49*(1.-sideLight);
    rgb*=1.-cheekLight*(.095+.254*sideLight)*(.60+.40*pigmentWeight);
    vec3 oilColor=mix(keyColor,vec3(keyColor.g),.84);
    shine+=cheekLight*surfaceResponse*oilColor*oilResponse*(.985-.18*sideLight);
    float bleed=(1.-sideLight)*(1.-.74*litPlane)*coverage*colorAmount;
    vec3 warm=vec3(.093,-.018,-.103);
    rgb*=1.+warm*bleed*max(cheekPad,socket);
    shine*=1.-.34*highCheek*(1.-litPlane)*(1.-sideLight);
    float endNose=bridge*smoothstep(27.,36.,-R.y)*(1.-smoothstep(41.,50.,-R.y));
    rgb*=1.-endNose*.19*sideLight*coverage*colorAmount;
    shine*=1.-.31*endNose*sideLight*colorAmount;
    float vermilion=float(beardMatch)*lips*smoothstep(94.,110.,R.z)*(1.-smoothstep(67.,73.,-R.y));
    rgb*=1.-.57*vermilion*(1.-sideLight)*coverage*colorAmount;
    rgb*=1.-.285*lips*coverage*colorAmount*float(beardMatch);
    // Fine furrows roll out with the lower vermilion. Carry their
    // phase on the template and filter out the tightest ridges.
    float footprint=fwidth(foldCoord.x);
    if(beardMatch&&lipDrive>0.&&abs(foldCoord.x)<29.&&R.z>88.){
      float u=foldCoord.x;
      float d=-foldCoord.y-69.4-.0026*u*u;
      float body=lipDrive*coverage*colorAmount*(1.-smoothstep(16.,26.,abs(u)))*smoothstep(92.,107.,R.z);
      float lower=body*smoothstep(-.5,2.,d)*(1.-smoothstep(10.,15.,d+.012*u*u));
      float upper=body*smoothstep(-9.,-6.,d-.01*u*u)*(1.-smoothstep(-3.,.3,d));
      float ridge=u*(1.-.012*d)+.61*noise(vec2(.31*u,.49*d));
      float freq=1.-smoothstep(.68,1.71,footprint);
      float xFine=noise(vec2(.99*ridge,d*.23));
      float surfaceLip=noise(vec2(.44*ridge,.52*d+.17*u));
      float grainLip=mix(surfaceLip,xFine,.65*freq);
      grainLip=mix(grainLip,noise(vec2(1.32*u,d*1.2)),.31*freq);
      float split=exp(-abs(ridge-.2)*2.3);
      float lobe=smoothstep(1.,12.,u*dot(l,turn[0]))*(1.-smoothstep(16.,26.,abs(u)));
      float litLip=sideLight*lobe*(.71+.29*keyVis);
      float sheen=smoothstep(.12,2.,d)*(1.-smoothstep(5.,12.,d));
      rgb*=1.-lower*mix(vec3(.13,.13,.067),vec3(.21,-.01,.01),sideLight);
      rgb*=1.-lower*(.25*sideLight*(1.-lobe)*(1.-smoothstep(6.,15.,abs(u)))+.245*split);
      rgb*=1.+(lower+upper*.5)*(grainLip-.5)*.4;
      rgb*=1.-upper*sideLight*(vec3(.16,.066,.041)+.1*(1.-lobe));
      float folded=1.-smoothstep(6.,15.,abs(u));
      float weak=1.-sideLight;
      rgb*=1.-upper*weak*folded*.68;
      rgb*=1.-lower*weak*vec3(-.038,.18,.04)*(1.-.79*lobe);
      rgb+=lower*keyColor*.018*weak*lobe*keyVis;
      float line=body*smoothstep(-10.,-7.,d)*(1.-smoothstep(-7.,-4.,d));
      rgb*=1.-line*.58*sideLight*.58;
      rgb+=mix(keyColor,vec3(keyColor.g),.73)*litLip*(lower+upper*.64)*.039;
      shine+=lower*sheen*litLip*keyColor*.057*(.3+1.22*grainLip)*(.66+.34*spec(n,l,v,8.));
      // The transition out of the wet lip catches a soft, warm
      // reflection. The lower roll stays shaded at the corners.
      float roll=smoothstep(3.,8.,d)*(1.-smoothstep(10.,16.,d+.011*u*u));
      float lipArc=smoothstep(.09,.38,-dot(v,turn[0])*dot(l,turn[0]));
      float bloom=roll*body*weak*(.44+.56*keyVis);
      float warmEdge=lower*weak*(.51+.49*roll);
      rgb*=1.+warmEdge*vec3(.186,-.068,-.193);
      rgb+=bloom*vec3(1.17,.9,1.07)*(.009*fillColor+.027*keyColor*(.04+.82*lipArc));
      float recess=body*smoothstep(10.5,14.,d)*(1.-smoothstep(17.,28.,d));
      float nook=1.-smoothstep(7.,18.,abs(u));
      rgb*=1.+recess*nook*(vec3(.173,-.038,-.232)-.257*sideLight);

    }
    rgb+=albedo*fillColor*.37*bridge*coverage*colorAmount;
    // The pinna faces sideways. A large source reaches the concha
    // indirectly and filters warm light through the exposed cartilage.
    if(ear>0.){
      vec3 pinnaAxis=normalize(turn*vec3(.82*sign(R.x),.08,.57));
      float sideFlux=sat(dot(pinnaAxis,l));
      float shell=ear*colorAmount*(1.-sat(occluded*(2.33-1.21*sideLight)));
      vec3 earKey=mix(keyColor,vec3(keyColor.g),.09+.74*sideLight);
      // Warm return from soft tissue, stronger in the recessed folds.
      rgb*=1.+shell*vec3(.24,-.033,-.18)*(1.-sideLight);
      rgb+=ear*colorAmount*earKey*sideLight*sideFlux*.0082;
      float broadSide=sideFlux*(.39+.61*keyVis);
      float exposureEar=sat(.86*broadSide+.14*sat(dot(baseNormal,l)));
      float helixLight=sat(ridges*2.1+.055*pinnaMask);
      float hue=clamp(skinL/.52,.38,1.03);
      rgb+=shell*earKey*hue*exposureEar*vec3(.047,.024,.007);
      // Let the root of the helix catch a diffuse return from the
      // upper concha. The lower branch wraps round the ear canal.
      vec2 qEar=pinnaCoord.xy*vec2(48.,64.)-vec2(24.,0.);
      float shield=ear*colorAmount;
      float whorl=qEar.x-4.6+.025*(qEar.y-25.)*(qEar.y-25.);
      float grooveEar=skinFalloff(vec2(whorl,qEar.y),vec2(5.7,22.),vec2(.22,.071));
      float cupEar=skinFalloff(qEar,vec2(.4,28.),vec2(.22,.112));
      float branch=skinFalloff(vec2(qEar.x+.22*(qEar.y-30.),qEar.y),vec2(1.,31.),vec2(.87,.16));
      float innerEar=skinFalloff(qEar,vec2(1.5,22.5),vec2(.312,.51));
      float lobeEar=skinFalloff(vec2(qEar.x,qEar.y+.23*qEar.x),vec2(-2.,44.),vec2(.122,.42));
      float backEar=skinFalloff(qEar,vec2(13.,19.),vec2(.31,.062));
      rgb*=1.-shield*vec3(.163,.027,.012);
      rgb*=1.-shield*(.33*grooveEar+.22*cupEar+.13*backEar);
      vec3 pale=vec3(1.,.69,.46)*hue*(fillColor*.116+earKey*.090*(.46+.63*broadSide));
      rgb+=shield*pale*(1.3*innerEar+branch*1.19+1.47*lobeEar+.26*skinFalloff(qEar,vec2(-5.,46.),vec2(.068,.084)))*(.73+.61*keyVis);
      rgb+=shield*vec3(.157,.031,.006)*cupEar*hue*(earKey*(.33+.57*sideFlux)+fillColor*.41);
      float umbra=skinFalloff(qEar,vec2(-7.,39.),vec2(.37,.27));
      rgb+=shield*pale*umbra*.55;
      rgb*=1.-shield*(.24+.15*sideLight)*skinFalloff(qEar,vec2(2.,2.),vec2(.069,.23));
      rgb*=1.-shield*.11*sideLight;
      shine*=1.-shield*(.36+.24*cupEar);
      shine+=shell*earKey*(.003+helixLight*.249)*exposureEar*(.43+.57*spec(n,l,v,9.))*(1.+.78*sideTexture)*hue;
    }
    // The forehead and eye ridges reflect a large area of an overhead
    // source in a front-lit input. Excise part of the baked highlight
    // before adding light from the room. The upper rim catches bounce
    // from the cheek, including when a brow is raised.
    float browArch=exp(-pow(abs(R.y-20.)*.101,2.)-pow(abs(abs(R.x)-33.)*.043,2.))*smoothstep(57.,80.,R.z);
    float vault=smoothstep(19.,36.,R.y)*(1.-smoothstep(41.,76.,abs(R.x)));
    float sheenMask=vault*coverage*(1.-smoothstep(73.,100.,R.y));
    // The source highlight is strongest above the brow. At the
    // roots the skin turns upwards and the soft key reaches it again.
    float high=smoothstep(36.,63.,R.y);
    rgb*=1.-(.28+.121*sideLight)*sheenMask*colorAmount*(1.-high*(.24+.53*sideLight));
    float ridgeLight=high*sheenMask*sat(baseNormal.y+.26)*(.25+.75*keyVis);
    shine+=ridgeLight*mix(keyColor,vec3(keyColor.g),.47)*(.021+.04*sideLight)*colorAmount;
    // The broad lateral forehead reflection turns across a curved,
    // upward-facing plane. Modulate by visibility and fine relief.
    float slope=smoothstep(17.,46.,abs(R.x))*smoothstep(21.,40.,R.y);
    float clear=1.-smoothstep(62.,82.,R.y);
    float vaultSpecular=slope*clear*coverage*colorAmount*smoothstep(37.,66.,R.z);
    float broadKey=(.32+.68*keyVis)*sat(dot(baseNormal,l)+.08);
    vec3 rimGloss=mix(keyColor,vec3(keyColor.g),.53);
    vec3 finishLight=rimGloss*(.088+.051*sideLight)*broadKey+fillColor*(.011+.064*sideLight);
    // Surface gloss retains the source color. Light below the surface
    // picks up some pigment before returning through the skin.
    vec3 transmitted=mix(vec3(1.),clamp(complexion/max(.09,complexion.g),vec3(.37),vec3(1.76)),.37);
    shine+=vaultSpecular*finishLight*transmitted*(1.-.4*creaseDepth)*
        clamp(.99+4.3*grain*detail+.24*sideTexture,.48,1.52);
    shine*=1.-.37*sheenMask*colorAmount;
    // Light from a large emitter catches the lateral plane of the
    // forehead and the raised tissue under the eye. Use the unperturbed
    // normal for broad visibility, and local folds for the reflection.
    float angle=sat(dot(baseNormal,l));
    float facing=sat(nl);
    float exposed=.18+.82*keyVis;
    float cheekShelf=exp(-pow(abs(R.y+11.)*.116,2.)-pow(abs(abs(R.x)-39.)*.054,2.))*smoothstep(60.,83.,R.z);
    float sidePlane=patchSide*(1.-.77*temple);
    float darkSide=1.-smoothstep(.54,.89,sideTone);
    float darkEye=1.-smoothstep(.78,.94,eyeTone);
    float soft=(.105+(.345-.19*sideLight)*darkSide)*sidePlane+
                (.05+.265*sideLight)*cheekShelf*darkEye;
    vec3 wide=mix(keyColor,vec3(keyColor.g),.67);
    shine+=wide*exposed*soft*(.32*angle+.18*facing+.5*spec(n,l,v,7.))*
           (1.-.64*creaseDepth)*colorAmount*(.163+.63*skinL*skinL)*clamp(.94+3.3*grain*detail+.47*sideTexture,.23,1.9);
    // A large room source spreads the residual reflected light over
    // the brow instead of concentrating it over the lid.
    browArch*=1.-.63*float(roomOn)*(1.-incidentAmount);
    rgb+=browArch*coverage*colorAmount*pow(max(complexion,vec3(.01)),vec3(2.2))*
         (.414*keyColor*sat(nl+.12)*keyVis+.214*fillColor);
    // Follow the animated lower lid in head space. The skin rolling
    // inward just below the tear film sees less light than the cheek.
    float across=abs(R.x)-eyeCenter.x;
    if(abs(across)<18. && R.y<12. && R.y> -24. && R.z>50.){
      float gap=foldCoord.w;
      float roll=smoothstep(-.63,1.5,gap)*(1.-smoothstep(3.15,7.1,gap));
      float extent=1.-smoothstep(8.,17.8,abs(across));
      float tissue=extent*roll*coverage*colorAmount*smoothstep(52.,77.,R.z);
      // Indirect light on the thin fold passes more readily through
      // the red channel. Attenuate the cooler channels more strongly.
      // In the photographed light, the source already contains some
      // shadow. Give resolved folds more weight than a tiny input.
      float resolved=smoothstep(2.1,4.5,photoScale);
      float recorded=incidentAmount*(.31+.34*resolved);
      float shelter=tissue*(.575-.029*sideLight)*(1.-recorded);
      float colorReturn=(.44+.56*sat(dot(baseNormal,l)+.19))*(.4+.6*pigmentWeight);
      float diffuseHue=tissue*mix(colorReturn,.50,incidentAmount);
      rgb*=(1.-shelter)*(vec3(1.)+vec3(.38,-.096,-.30)*diffuseHue);
      // Use the deformed margin to shade the recessed edge. The narrow
      // fold near the tear duct stays redder under a compact source.
      float waterEdge=extent*(1.-smoothstep(.54,2.94,abs(gap)))*smoothstep(-.5,.48,gap)*coverage;
      float roomKey=smoothstep(1.21,2.14,keyColor.r);
      float rimShadow=waterEdge*colorAmount*(1.-incidentAmount)*mix(.72,.31,roomKey);
      rgb*=vec3(1.)-rimShadow*mix(vec3(.24,.97,1.),vec3(.72,.98,1.),roomKey);
      shine*=1.-shelter*(1.-.9*tearLine);
      shine*=1.-.47*rimShadow;
      if(quick&&mode!=2&&build>=1.86)alpha=1.-(curlCoverage?.7:1.)*extent*(1.-smoothstep(.52,2.8,abs(gap)));
    }
  }
  #endif
  #if defined(SKIN) || defined(CLOTH) || defined(COIFFURE)
  if(roomOn&&!clay){
    float env=sat(build-6.);
    vec3 sky=skylight(n);
    rgb*=mix(vec3(1.),clamp(vec3(.83)+.18*sky,vec3(.75),vec3(1.29)),env);
    #ifdef SKIN
      vec3 refl=reflectedRoom(reflect(-v,n),4.);
      shine+=env*refl*(.017+.106*grazing)*(.66+.34*sat(n.y+.5));
      #ifdef PORTRAIT
        shine+=env*refl*wet*(.043+.118*grazing);
        // Both the lateral mask and cheek highlight vanish behind
        // this plane, and in the original photographed lighting.
        if (R.z>10. && incidentAmount<1.) {
          // Light returning from surfaces opposite a lateral key. Use
          // the unperturbed normal for the broad diffuse response and
          // retain small-scale variation in the surface reflection.
          vec3 wall=normalize(vec3(-l.x,.16,.14));
          float side=smoothstep(35.,55.,abs(R.x))*smoothstep(10.,37.,R.z);
          float outline=smoothstep(46.,64.,abs(R.x))*(1.-smoothstep(74.,94.,R.z));
          float fresnel=1.-smoothstep(.035,.59,sat(dot(baseNormal,v)));
          // The photo already includes reflected light. Let a bright
          // observed highlight attenuate the extra broad reflection.
          float exposed=dot(rgb+shine,vec3(.23,.65,.12));
          float weight=env*(1.-incidentAmount)*(1.-.86*smoothstep(.245,.75,exposed));
          float lateral=smoothstep(1.18,2.12,keyColor.g);
          // Light rolls off gradually toward the underside of the jaw.
          // Let the arc follow the mandible on a turned head.
          float jawHeight=R.y+smoothstep(30.,79.,abs(R.x))*13.;
          float upper=smoothstep(-80.,-6.,jawHeight)*(1.-smoothstep(45.,74.,R.y));
          float brow=smoothstep(-12.,11.,R.y)*(1.-outline);
          float skin=weight*upper*side*(1.-.88*ear)*(1.-.82*stubbleMask)
                    *(1.-.93*brow)*(1.-.86*socket);
          float returnAngle=smoothstep(-.13,.87,dot(baseNormal,wall));
          float wallView=smoothstep(.14,.86,abs(l.x))*returnAngle;
          // Most of this secondary reflection is visible at an
          // oblique angle. The front facing diffuse term already
          // includes light returned by the sky.
          float grazingWall=1.-smoothstep(.50,.90,sat(dot(baseNormal,v)));
          float response=skin*wallView*(.19+.40*grazingWall+outline*(.17*grazingWall+.93*fresnel));
          float textureGain=clamp(1.+3.7*grain*detail+.45*sideTexture,.38,1.69);
          // The frontal plane turns into the temple behind the
          // orbital rim. Light scattered by the canopy reaches this
          // exposed strip even with the key behind the cheekbone.
          vec2 sidePoint=vec2(abs(R.x),R.y);
          float recess=skinFalloff(sidePoint,vec2(78.,-8.),vec2(.103,.043))
            *smoothstep(10.,24.,R.z)*(1.-smoothstep(59.,84.,R.z));
          float templeLift=weight*recess*(1.-.94*ear)*(1.-.68*hairContact);
          float facingSide=smoothstep(.1,.72,dot(baseNormal,l))*keyVis;
          vec3 overcast=vec3(.93,1.,1.08)*(.64*fillColor+.16*keyColor*facingSide+.15*rimColor);
          rgb+=templeLift*overcast*(.104+.34*albedo)*(.67+.47*textureGain)*(.69+.45*facingSide-.98*lateral);
          rgb*=1.-templeLift*vec3(.041,.12,.14)*(1.-lateral);
          // A narrow reflection on the bony shelf.
          float shelf=skinFalloff(sidePoint,vec2(39.,37.),vec2(.067,.095))
                     *smoothstep(52.,75.,R.z)*(1.-socket);
          shine+=shelf*weight*(.42+.58*textureGain)*(.084*keyColor*facingSide+.013*fillColor)*(1.-.72*lateral);
          // Light at the top of the sideburn is spread by short,
          // partly silver fibers and warms the recessed skin behind.
          float fringe=skinFalloff(sidePoint,vec2(78.,-22.),vec2(.083,.05))
            *smoothstep(5.,18.,R.z)*(1.-smoothstep(38.,63.,R.z));
          float bristle=fringe*env*(1.-incidentAmount)*float(beardMatch&&beard)*smoothstep(.08,.39,beardSilver);
          vec3 shortBounce=(.47*fillColor+.21*keyColor*(.4+.7*facingSide));
          rgb+=bristle*shortBounce*vec3(.153,.085,.048)*(.51+.78*textureGain)*(1.-.88*lateral);
          // Thin tissue at the nasal tip transmits warm light around
          // the turn from the dome to the recessed nostrils.
          vec2 noseP=vec2(abs(R.x),R.y);
          float capGlow=skinFalloff(noseP,vec2(2.,-38.),vec2(.098,.18))*smoothstep(112.,123.,R.z);
          float wingGlow=skinFalloff(noseP,vec2(32.,-37.),vec2(.13,.083))*smoothstep(87.,98.,R.z);
          rgb+=capGlow*weight*vec3(.128,.033,.011)*(.39*keyColor+.67*fillColor)*(.68+.44*textureGain);
          rgb*=1.-wingGlow*weight*(1.-keyVis)*(.58-.55*lateral)*vec3(.91,1.,1.);
          float phil=skinFalloff(noseP,vec2(0.,-54.),vec2(.109,.193))*smoothstep(97.,108.,R.z);
          rgb+=float(beardMatch)*phil*weight*vec3(.079,.023,.004)*(.23*keyColor+.48*fillColor);
          vec3 bounce=(.31*fillColor+.085*keyColor+.051*rimColor)*clamp(sky,.46,1.34);
          rgb+=response*bounce*(2.21*albedo+.077*complexion*complexion);
          shine+=response*bounce*(.064+.25*spec(n,wall,v,6.))*(.07+.93*grazingWall)*(1.-.8*creaseDepth)*textureGain;
          // Low-angle reflections come from the lit wall behind the ear.
          // A broad source reflects over the rim of the cheekbone and
          // temple. Blocked regions below the hairline receive less light.
          float reflected=wallView*skin*outline*fresnel*(1.-.46*hairContact);
          float highPlane=smoothstep(-31.,29.,R.y);
          vec3 source=mix(rimColor,vec3(rimColor.g),.71)*vec3(1.13,1.,.79);
          shine+=reflected*source*(.087+.273*highPlane)*(.74+.26*textureGain);
          // At grazing angles the bright perimeter lies just beyond
          // the directly lit side of the cheek. Keep a warmer color at
          // the terminator than in the specular return.
          vec3 warmSky=vec3(1.,.77,.62)*dot(sky,vec3(.23,.65,.12));
          rgb+=skin*warmSky*fresnel*outline*(.148-.117*lateral)*(.18*keyColor+.53*fillColor);
          // Warm tissue on the illuminated side also returns diffuse
          // light outside the narrow glint. Keep it tied to the key.
          float bank=skin*smoothstep(.46,.89,dot(baseNormal,l))*keyVis;
          rgb+=bank*keyColor*vec3(.069,.026,.006)*(.88-.61*lateral)*(.7+.3*textureGain);
          // A broad neutral reflection over the high plane of the cheek.
          vec2 offset=(vec2(abs(R.x),R.y)-vec2(53.,-38.))*vec2(.078,.073);
          float arch=exp(-dot(offset,offset));
          float high=weight*arch*smoothstep(49.,82.,R.z)*keyVis;
          float facing=smoothstep(.08,.67,dot(baseNormal,l));
          shine+=high*facing*mix(keyColor,vec3(keyColor.g),.52)*vec3(1.10,.99,.76)*(.041+.137*spec(n,l,v,9.))*(.6+.61*lateral)*
                 (1.-.72*creaseDepth)*textureGain;
        }
      #endif
    #endif
    #ifdef COIFFURE
      shine+=env*.022*reflectedRoom(reflect(-v,n),4.5)*max(.1,luster+.5*grazing);
      // Pale curls pick up sky light over a wide range of angles. A
      // narrow lobe alone loses this response as the head turns.
      if(!longHair&&gray>0.){
        float up=smoothstep(40.,108.,R.y);
        float temple=smoothstep(38.,78.,abs(R.x));
        float exposed=smoothstep(-.18,.95,n.y+.52*grazing);
        float bundle=smoothstep(.013,.54,curl+.21*detailB+.23*(detailC-.5));
        float root=shortness*min(.99,gray*11.);
        vec3 skylobe=mix(sky,dot(sky,vec3(.23,.65,.12))*vec3(.94,.99,1.06),.76);
        vec3 scattered=skylobe*(.044+.314*exposed)*mix(.21,1.73,bundle);
        scattered+=skylobe*(.019+.086*temple)*(.37+.94*bundle);
        scattered*=.64+.58*detailC+.31*detailB;
        // Scattered light from the dome is strongest on exposed tips.
        float filament=smoothstep(.09,.46,curl+.26*detailC);
        float forward=.99+.145*returnLobe+.37*glancing;
        // The brightest reflections come from a much smaller fraction
        // of the bundle than the broad pigment response.
        float glint=mix(.65,1.94,filament);
        glint+=.28*smoothstep(.36,.65,detailB+curl*.54)*(1.-temple);
        scattered*=mix(1.,forward*glint,occluded);
        vec3 diffuseHair=skylobe*(.068+.116*exposed+.062*temple);
        // Broaden the sky response over a whole packet. Resolve deep
        // pockets separately from individual silver tips.
        scattered=mix(scattered,diffuseHair*(.62+1.64*filamentResponse),.94*curlWeight);
        // More indirect sky light reaches the short, pale tips above
        // the ears. Include the broad floor between neighboring locks.
        float openSky=sat(dot(sky,vec3(.23,.65,.12)));
        scattered*=1.+curlWeight*(.097-(.21-.24*openSky)*temple+.66*glancing);
        scattered*=1.+.61*curlWeight*(detailC-.48);
        shine+=env*root*(1.-.87*combed)*scattered*max(.38+up*.62,temple);
      }
    #endif
  }
  #endif
  #ifdef CLOTH
    // Light scattered by the cotton yarn softens color casts on ivory.
    if(!clay){
      float ivory=smoothstep(.45,.88,min(shirt.b,shirt.g));
      rgb=mix(rgb,vec3(dot(rgb,vec3(.24,.67,.09))),0.925*ivory);
      // Fibers on the upward-facing shoulder catch the key. The
      // ribbing remains under the shadow of the neck.
      float exposed=smoothstep(13.,26.,vUv.y)*(1.-band)*(.35+.65*keyVis);
      float yarn=smoothstep(.06,.84,dot(n,l));
      rgb*=1.+exposed*(.23+.67*max(0.,n.y))*(.16+.93*yarn)*(.98-.84*ivory);
      rgb*=1.+ivory*(0.24+.096*smoothstep(.1,.82,n.y))*(1.-.23*band);
      // Light returned by loose cotton fibers at the outer shoulder.
      // Leave the rib in contact with the neck and avoid the underside.
      float side=smoothstep(38.,126.,abs(P.x))*smoothstep(7.,19.,vUv.y);
      float soft=smoothstep(-.34,.71,n.y)*smoothstep(-.46,.37,nl);
      float grazing=1.-smoothstep(.21,.92,dot(n,v));
      rgb+=colorAmount*side*(.47+.53*keyVis)*soft*mix(keyColor,vec3(keyColor.g),ivory)*
        (albedo*.38+.078)*(.66+.74*grazing)*(1.-.7*ivory);
      // Broad, diffuse return from the surrounding fibers. Keep the
      // illumination coupled to the active lamps as the key moves.
      vec3 bounce=albedo*(.75*keyColor+2.2*fillColor);
      bounce=mix(bounce,vec3(dot(bounce,vec3(.24,.67,.09))),ivory);
      float loft=mix(.47,.26,ivory)*colorAmount;
      // The collar and the far side see less of the incident light.
      float incident=smoothstep(-.21,.8,nl)*(.48+.52*keyVis);
      float wrap=mix(.74,1.1,incident)*(1.-.14*band);
      rgb=mix(rgb,bounce*mix(1.77*wrap,1.125,ivory),loft);
      // Occlude the rib against the neck. At the shoulder the diffuse
      // contribution falls away as the fabric curves toward the floor.
      float inside=1.-smoothstep(1.5,4.4,vUv.y);
      float down=smoothstep(12.,24.,vUv.y)*(1.-smoothstep(.22,.82,n.y));
      float mat=1.-ivory;
      float low=smoothstep(166.,230.,-R.y);
      float slope=smoothstep(12.,18.,vUv.y);
      float dark=inside*(.66+.14*mat)+mat*(.021+low*(.173+.363*slope)+.081*down)*(1.-inside);
      rgb*=1.-colorAmount*dark;
    }
  #endif
  #ifdef PORTRAIT
  if(column>0. && !clay && incidentAmount<1.){
    // Broad sheen across the side of the neck. The jaw and long hair
    // occlude the direct contribution near the top of the neck.
    float flank=smoothstep(13.,52.,abs(R.x));
    float fiber=1.-.66*float(longLocks&&hasGroom);
    float light=smoothstep(-.1,.75,dot(baseNormal,l))*keyVis;
    float grazing=1.-smoothstep(.28,.95,dot(baseNormal,v));
    float lower=smoothstep(95.,136.,-R.y);
    float strength=smoothstep(.72,2.3,keyColor.g);
    float spread=colorAmount*(1.-incidentAmount)*lower*flank*column*fiber*
       (.09+2.02*strength*strength);
    float muscleFilm=.85+.29*muscle+.13*secondHead;
    rgb+=spread*(.2+.97*grazing)*light*keyColor*muscleFilm*(albedo*.33+.048);
  }
  // Shape the soft bounce in the same coordinates as the expression relief.
  // Keep measured light, clay, and the backs of ears out of this response.
  if(roomOn && !clay && incidentAmount<1. && coverage>0. && R.z>43. && build>6.) {
    float weight=sat(build-6.)*coverage*colorAmount*(1.-incidentAmount)*smoothstep(43.,81.,R.z);
    vec2 zone=vec2(abs(qFold.x),qFold.y);
    float tail=skinFalloff(zone,vec2(54.,15.),vec2(.099,.102));
    float inner=skinFalloff(zone,vec2(14.,13.),vec2(.075,.108));
    float trough=skinFalloff(zone,vec2(37.,-11.),vec2(.061,.18));
    float lid=skinFalloff(zone,vec2(31.,9.),vec2(.055,.164));
    float crest=skinFalloff(zone,vec2(32.,24.65),vec2(.054,.207));
    float malar=skinFalloff(zone,vec2(34.,-27.),vec2(.076,.095));
    float canthus=skinFalloff(zone,vec2(17.,-1.),vec2(.132,.165));
    float bridgeGlow=skinFalloff(zone,vec2(0.,-6.),vec2(.079,.085));
    float tipGlow=smoothstep(110.,124.,R.z)*smoothstep(15.,28.,-zone.y);
    float furrow=skinFalloff(zone,vec2(33.,16.5),vec2(.048,.225));
    float wing=skinFalloff(zone,vec2(30.,-38.),vec2(.154,.178));
    float forehead=skinFalloff(zone,vec2(31.,32.),vec2(.048,.165));

    // Use the smooth normal so pore detail does not steer the fill.
    float cosine=dot(baseNormal,l);
    float shade=1.-smoothstep(.07,.72,cosine);
    float acrossView=1.-smoothstep(.14,.72,dot(baseNormal,v));
    float keyStrength=smoothstep(1.15,2.12,keyColor.g);
    float softKey=1.-keyStrength;
    float broad=sat(.48+.52*cosine)*(.38+.62*keyVis);
    vec3 softLight=.29*keyColor*broad+.75*fillColor;
    float bounce=.166*wing*keyVis*broad+(.073+.036*keyStrength)*furrow
        +(.075+.074*shade+.155*softKey+acrossView*.43)*tail
        +(.132+.048*keyStrength)*inner*(.14+1.27*broad)
        +.131*trough*broad+.059*keyStrength*lid
        +(.191+.041*softKey)*bridgeGlow+(.224+.082*softKey)*tipGlow;
    vec3 scatter=mix(vec3(.66),complexion,.66)*vec3(1.54,1.42,1.27);
    float bounded=1.-smoothstep(.18,.46,dot(rgb,vec3(.23,.65,.12)));
    // Bound work to the nose and periorbital skin. Fade to zero at
    // the boundary before clipping the remaining far cheek and chin.
    if(zone.x<73. && zone.y>-58. && zone.y<44.){
      // On a resolved photograph the input already contains more of
      // the shading on the nasal wall. Fill is weaker at normal incidence.
      float sourceRelief=smoothstep(1.35,3.35,photoScale);
      float sideKey=smoothstep(.13,.69,abs(dot(l,turn[0])));
      float closeToEye=(1.-smoothstep(58.,72.,zone.x))*smoothstep(-56.,-46.,zone.y);
      closeToEye*=1.-smoothstep(33.,42.,zone.y);
      float reveal=weight*closeToEye*(.32+.68*sideKey)*(1.-.44*sourceRelief);
      // Let the cheeks and inner corners contribute to the narrow strip
      // beside the bridge. Bias the bounced light toward the skin color
      // in shadow, leaving reflected key light closer to its own color.
      float lateralWall=skinFalloff(zone,vec2(10.,-22.5),vec2(.157,.071));
      float dorsum=skinFalloff(zone,vec2(1.,-15.),vec2(.162,.105));
      float wingLight=skinFalloff(zone,vec2(13.,-37.),vec2(.161,.179));
      float exposed=smoothstep(-45.,-36.,zone.y)*smoothstep(84.,101.,R.z);
      float skinRelief=clamp(.985+.95*grain+.31*sideTexture,.78,1.20);
      float occludedCorner=skinFalloff(zone,vec2(13.,-7.),vec2(.124,.115))*(1.-smoothstep(.03,.39,cosine));
      float reflected=reveal*exposed*(1.-.94*occludedCorner)*(1.63*lateralWall+.245*dorsum+.39*wingLight);
      vec3 localFill=(.89*fillColor+.15*broad*keyColor)*mix(complexion,vec3(.37),.45);
      vec3 hue=mix(vec3(1.96,.97,.48),vec3(.89,1.,1.15),broad*(.40+.60*keyStrength));
      rgb+=localFill*hue*reflected*(1.01-.22*broad)*skinRelief;
      float apex=skinFalloff(zone,vec2(0.,-35.),vec2(.14,.135));
      rgb*=1.-.255*reveal*apex;
      // A broad light reflected at the slope of the bridge and alar rim.
      float nasalPlane=sat(.49*dorsum+.61*lateralWall+wingLight);
      float catchKey=.052*spec(n,l,v,10.)+.18*spec(n,l,v,57.);
      // Reflection of a tall window at the convex alar fold.
      vec3 reflectedView=reflect(-v,n);
      vec3 across=normalize(cross(l,abs(l.y)<.96?vec3(0.,1.,0.):vec3(0.,0.,1.)));
      vec3 upright=cross(across,l);
      vec2 h=vec2(dot(across,reflectedView),dot(upright,reflectedView));
      vec2 d=h*vec2(1.31,1.06);
      float windowLight=exp(-dot(d,d))*smoothstep(.12,.61,dot(reflectedView,l));
      float ledge=skinFalloff(zone,vec2(11.,-37.5),vec2(.154,.33));
      catchKey+=keyStrength*(.254*windowLight+.133*spec(baseNormal,l,v,6.))*(ledge+.45*dorsum);
      vec3 specColor=mix(keyColor,vec3(keyColor.g),.8);
      shine+=reveal*exposed*nasalPlane*specColor*catchKey*keyVis*surfaceResponse;
      shine+=reveal*exposed*keyStrength*ledge*specColor*.124*sat(cosine)*surfaceResponse;
      shine*=1.-.22*reveal*apex;
      // Wet fold at the medial corner. Attenuate when the nose occludes the key.
      float medialLobe=skinFalloff(zone,vec2(13.1,-5.4),vec2(.201,.224));
      float y=foldCoord.w;
      float dx=zone.x-14.53+.38*y-.064*y*y;
      float aa=clamp(.55*fwidth(dx),.14,1.3);
      float seam=(1.-smoothstep(.14-aa,.72+aa,abs(dx)))/(.88+.34*aa);
      float arc=seam*smoothstep(-4.5,-1.6,y)*(1.-smoothstep(1.15,3.16,y));
      float front=smoothstep(-.14,.7,cosine)*(.2+.8*keyVis);
      shine*=1.-.73*reveal*occludedCorner;
      rgb*=1.-.49*reveal*occludedCorner;
      float sideLit=sat(.45+dot(l,turn[0])*sign(qFold.x));
      float liquid=reveal*sideLit*(.062*medialLobe+.149*arc)*front;
      shine+=specColor*keyStrength*liquid*(.32+.73*surfaceResponse);
      // The moist ridge below the lashes catches the key. Shade
      // the groove separately. Distances follow the interpolated lower lid.
      float lidX=abs(R.x)-eyeCenter.x;
      float pod=smoothstep(-11.,1.,lidX)*(1.-smoothstep(10.,18.,lidX));
      float breakUp=noise(vec2(.73*zone.x,.38*zone.y));
      float drift=1.1*grain+.55*sideTexture+.48*(breakUp-.5);
      float lidY=foldCoord.w-.29*foldCoord.z+.008*lidX*lidX+drift;
      float spread=clamp(.52*fwidth(lidY),.2,1.7);
      float width2=.315+spread*spread;
      float high=lidY-5.25-.085*lidX;
      float groove=lidY-6.67-.093*lidX;
      float crestEdge=exp(-high*high/width2)*inversesqrt(width2);
      float creaseEdge=exp(-groove*groove/(width2+.31));
      float acrossKey=sat(.41+dot(l,turn[0])*sign(R.x));
      float foldKey=reveal*pod*acrossKey*keyStrength*(.31+.69*front);
      float dropOff=clamp(.37+3.24*grain+2.93*sideTexture+.64*breakUp,.03,1.55);
      vec3 reflectedSkin=specColor*(.12+.38*spec(n,l,v,9.));
      shine+=foldKey*crestEdge*reflectedSkin*dropOff*.365;
      rgb*=1.-.68*creaseEdge*foldKey;
      float pouch=skinFalloff(zone,vec2(40.,-14.),vec2(.085,.155));
      float tight=sat(dot(turn[1],baseNormal)+.54);
      float keyFall=reveal*acrossKey*keyStrength*front*pouch;
      shine+=keyFall*specColor*(.032+.18*tight)*dropOff*surfaceResponse;
      rgb*=1.-.57*keyFall*(1.-tight);
      // The lifted upper lid and the brow ridge both reflect a broad key.
      float eyelid=skinFalloff(zone,vec2(36.,10.8),vec2(.146,.34));
      float orbitEdge=skinFalloff(zone,vec2(41.,19.),vec2(.104,.15));
      float ridgeLight=reveal*keyStrength*acrossKey*front;
      float upper=eyelid+.19*orbitEdge;
      shine+=specColor*ridgeLight*upper*(.02+.27*spec(n,l,v,10.))*clamp(.66+grain*2.1+sideTexture*1.3,.39,1.21);
      rgb*=1.-.42*ridgeLight*eyelid;
      // Treat the temple as part of the orbital wall. Fresnel return
      // is cooler than the diffuse red scatter on the cheek. Redirect
      // some of that energy towards the shadowed side when turned.
      float reach=smoothstep(48.,61.,zone.x)*smoothstep(-44.,-21.,zone.y)
          *(1.-smoothstep(-13.,14.,zone.y));
      float lightCover=weight*reach*(1.-smoothstep(64.,72.,zone.x));
      float tangent=1.-smoothstep(.06,.61,dot(baseNormal,v));
      float glare=smoothstep(.04,.88,cosine);
      rgb*=1.+lightCover*(vec3(-.54,-.191,.18)*glare+.29*shade);
      shine*=1.-.37*lightCover*glare;
      rgb+=lightCover*tangent*shade*fillColor*vec3(.18,.13,.105);
      // Directional occlusion deepens the recess above the brow.
      // The raised edges below the eye cast a pair of short shadows.
      float cup=weight*closeToEye*keyStrength;
      rgb*=1.-.3*cup*tail*glare;
      rgb*=1.+cup*forehead*vec3(-.064,.058,.136);
      float shadowRim=weight*closeToEye*smoothstep(.32,1.,front);
      rgb*=1.-shadowRim*(.13*crest+.165*furrow+.21*canthus);
      shine*=1.-shadowRim*(.08*crest+.13*furrow);
      float pull=1.-smoothstep(8.,16.,abs(lidX));
      float warmLine=exp(-abs(lidY-2.06-.05*lidX)*.72);
      vec3 pigment=vec3(1.18,.81,.63);
      rgb+=shadowRim*pull*warmLine*albedo*keyColor*pigment*(.09+.26*keyStrength);
      rgb*=1.-.31*shadowRim*pull*exp(-abs(lidY-5.9)*.56);
      // Lower-lid roll caught in the soft reflected light.
      float reliefEdge=weight*closeToEye*pull*keyStrength*acrossKey*keyVis;
      shine+=reliefEdge*reflectedSkin*dropOff*(.16*crestEdge+.13*warmLine);
      rgb*=1.-.33*reliefEdge*creaseEdge;
      // The skin on the outside of the tear trough folds down
      // towards the cheek. A cooler bright edge borders a warm shadow.
      float track=foldCoord.w-8.6-.29*lidX+.017*lidX*lidX+drift;
      float lightLine=smoothstep(-5.,8.,lidX)*(1.-smoothstep(12.,21.,lidX));
      float returnKey=reveal*lightLine*front*keyStrength*acrossKey;
      float rimEdge=exp(-track*track/(1.12+spread*spread));
      rgb+=albedo*returnKey*pigment*keyColor*rimEdge*.53;
      rgb*=1.-returnKey*.68*exp(-abs(track-1.76));
      float angleKey=shadowRim*(.5+.5*glare)*smoothstep(.0,1.,keyVis);
      rgb+=angleKey*crest*albedo*pigment*keyColor*.099;
      float secondary=lidY-9.6-.18*lidX;
      float valley=exp(-secondary*secondary/(width2+.52));
      rgb*=1.-.66*foldKey*valley;
      float roll=lidY-8.24-.15*lidX;
      float lowRidge=exp(-roll*roll/(.47+spread*spread));
      shine+=foldKey*lowRidge*dropOff*reflectedSkin*.224;
    }
    float tip=smoothstep(90.,114.,R.z)*smoothstep(3.,30.,-zone.y);
    float lateral=smoothstep(13.,35.,zone.x)*(1.-smoothstep(48.,70.,zone.x));
    float under=lateral*smoothstep(0.,11.,-zone.y)*(1.-smoothstep(32.,55.,-zone.y));
    float warmth=sat(inner+.78*under*broad+tip+.54*softKey);
    vec3 diffuse=scatter*mix(vec3(1.),vec3(1.43,.85,.68),warmth);
    // Preserve contact shadows where the lids meet the nose.
    bounce*=1.-canthus*(.46+.54*softKey);
    rgb+=softLight*diffuse*weight*sat(bounce)*bounded*clamp(1.+.46*grain+.24*sideTexture,.6,1.4);
    rgb*=1.+weight*tail*shade*(.12+.31*acrossView);
    rgb*=1.+weight*(vec3(.063,-.011,-.119)*under*broad+vec3(-.055,.01,.09)*crest);
    rgb*=1.+.106*weight*forehead*broad;
    rgb*=1.-weight*(.24*softKey*lid+.31*softKey*canthus);
    rgb*=1.-.23*weight*wing*(1.-keyVis);
    rgb*=1.-weight*(.394-.09*keyStrength)*crest;

    // The tarsal plate screens the soft sky just below the wet rim.
    // Distance is measured from the live GNM rim rather than a fixed UV.
    float socketX=abs(R.x)-eyeCenter.x;
    float shelfBand=smoothstep(-17.,-7.,socketX)*(1.-smoothstep(10.,18.,socketX));
    float lidDistance=foldCoord.w+.013*socketX*socketX;
    float lidOcclusion=weight*shelfBand*smoothstep(-.4,1.45,lidDistance)*
       (1.-smoothstep(4.,9.,lidDistance));
    rgb*=1.-lidOcclusion*(.433+.14*shade)*(1.-0.364*keyStrength);
    shine*=1.-.68*lidOcclusion;
    // The lateral cheek catches oblique light as the smile rolls it up.
    float lateralRoll=skinFalloff(zone,vec2(53.,-6.),vec2(.087,.091));
    float roundPad=skinFalloff(zone,vec2(32.,-26.),vec2(.064,.11));
    float sideFacing=smoothstep(-.24,.53,dot(l,turn[0])*sign(R.x));
    float engaged=smoothstep(1.8,6.2,lift);
    float bounced=weight*(.12+.88*broad)*bounded*sideFacing;
    // A larger source reaches around the outer orbital wall.
    // The counter-facing side reads this as warm diffuse fill.
    vec3 rimScatter=albedo*vec3(1.22,.94,.79);
    float edgeReceive=lateralRoll*weight*bounded*(1.-.66*acrossView);
    rgb+=edgeReceive*rimScatter*(fillColor*(.72+1.12*keyStrength)+keyColor*.12*broad);
    rgb+=edgeReceive*(.001+.017*keyStrength)*mix(keyColor,fillColor,.52);
    rgb+=bounced*(lateralRoll*.18+.41*roundPad*engaged)*rimScatter*keyColor;
    shine+=weight*broad*(lateralRoll*.038+.042*roundPad*engaged)*sideFacing*keyColor;
    // Light reaching the outer orbit wraps round the temple from
    // behind. Spill on the side wall falls away under the upper rim.
    float cornerOffset=socketX-17.;
    float canthal=exp(-.016*cornerOffset*cornerOffset-.018*zone.y*zone.y);
    float wall=weight*canthal*(.56+.44*bounded);
    float sideKey=dot(l,turn[0])*sign(R.x);
    float visibleEdge=smoothstep(-.12,.34,dot(baseNormal,v));
    float sideRim=smoothstep(-.25,.84,-sideKey);
    float wrapLight=keyStrength*(1.33+.08*sideRim)+sideFacing*engaged*.25;
    float outerFilm=wall*(.037+wrapLight)*visibleEdge*0.780;
    rgb+=outerFilm*rimScatter*(rimColor*.48+fillColor*1.12+keyColor*.23*sideFacing*(1.-.85*acrossView));
    shine+=outerFilm*(.66+grain)*rimColor*(.016+.043*sideRim);
    // The roof of the orbit blocks sky light. The lower rim receives
    // the broad reflection of the key on the cheek as it rises.
    float roof=weight*keyStrength*lid;
    rgb*=1.-.34*roof;
    shine*=1.-.29*roof;
    float padLight=shelfBand*weight*smoothstep(-1.,1.7,lidDistance)*
       (1.-smoothstep(5.,8.,lidDistance))*smoothstep(.15,.62,sideKey);
    float bounceView=smoothstep(.32,.6,abs(dot(v,turn[0])));
    float returnPad=.04+softKey*mix(.062,1.26,bounceView)*(1.-.72*engaged);
    rgb+=padLight*returnPad*rimScatter*(.41*keyColor+.66*fillColor);
    // Subdue the broad highlight and retain small expression shadows.
    float lowerBrow=smoothstep(7.,20.,zone.y)*(1.-smoothstep(21.,28.,zone.y))*lateral;
    shine*=1.-.15*weight*lowerBrow;
    shine*=1.-weight*.074*smoothstep(19.,45.,zone.y)*(1.-smoothstep(47.,67.,zone.y));
    shine*=1.-weight*min(.94,.71*crest+.47*malar*(1.-.72*keyStrength));
    float pinch=.33*highFold*softKey*smoothstep(8.,17.,zone.y)*(1.-smoothstep(28.,43.,zone.y));
    float depth=pinch*sat(1.85*creaseDepth)+.094*abs(folds)*highFold;
    rgb*=1.-weight*min(.31,depth);
    float muscle=above*(1.-smoothstep(51.,65.,zone.y))+.82*noseRoot;
    rgb*=1.-min(.32,weight*muscle*(.064+.29*softKey)*creaseDepth);
    // A broad key illuminates a continuous area on the malar pad.
    // At the back of this area warm indirect light is screened by
    // the nose. Bound the grazing return and keep a soft minimum.
    {
      float pad=skinFalloff(zone,vec2(31.,-26.),vec2(.054,.071));
      float litSide=smoothstep(-.38,.27,sideKey);
      float blocked=1.-litSide;
      float intensity=dot(keyColor,vec3(.23,.65,.12));
      float soft=smoothstep(1.39,1.89,intensity);
      float cavity=weight*pad*(1.-soft);
      float flux=dot(rgb+shine,vec3(.23,.65,.12));
      // Compress the return under the nose without reversing contrast.
      // L * (1 - a + a / (1 + k * L)) is monotone for 0 <= a <= 1.
      // Keep the bounced light independent of the surface detail.
      float shadowCurve=1.-1./(1.+35.*max(0.,flux));
      float clearCoat=smoothstep(.13,.39,flux);
      float frontal=1.-smoothstep(.59,.97,dot(l,turn[2]));
      float intercept=cavity*(blocked*shadowCurve*.94+litSide*.49*clearCoat*frontal);
      rgb*=1.-intercept;
      shine*=1.-intercept*.93;
      vec3 spread=mix(albedo,complexion,.55)*vec3(1.43,.93,.58);
      // The lifted cheek shelters the tissue below it. The side
      // wall sees less of the reflected room as it turns away.
      float across=dot(v,turn[0])*sign(R.x);
      float raised=smoothstep(2.3,5.5,lift);
      float shelter=max(raised,smoothstep(.33,.56,across));
      float screened=cavity*blocked*shelter;
      rgb*=1.-.34*screened;
      shine*=1.-.46*screened;
      rgb+=spread*fillColor*cavity*blocked*mix(1.17,.34,shelter);
      // Thin specular return from a tilted patch of skin. Transfer
      // energy from diffuse reflection as the surface turns to the key.
      vec3 axis=normalize(l+v);
      float normalKey=smoothstep(.12,.52,dot(baseNormal,l))*keyVis;
      float facet=pow(max(0.,dot(axis,n)),34.);
      float forward=pad*weight*normalKey*(.31+.69*keyStrength);
      // Strong key light exposes the same small surface film over
      // less of the diffuse bed. A warm indirect return reaches the
      // far cheek beyond the terminator.
      rgb*=1.-forward*mix(.23,0.485,soft);
      shine+=keyColor*facet*forward*mix(.19,0.17,soft);
      rgb+=fillColor*spread*soft*weight*pad*blocked*0.43;
      // Warm back-scattering is stronger in the shadow of the nose.
      float scatterPath=cavity*(blocked+.63*litSide*frontal);
      rgb*=1.+vec3(.185,-.031,-.231)*scatterPath;
    }
    // Light catches raised tissue on either side of the crease.
    // Tie the extra return to the action so it fades at rest.
    float ridge=noseRoot*weight*effort;
    rgb*=1.+ridge*(.14+.35*corrugation)*(1.-.68*engraved.b);
    rgb*=1.-weight*lowerBrow*.21*(.42*effort+.58*activated);
    rgb*=1.+ridge*.22*corrugation*(.45+.55*dot(n,l))*smoothstep(3.,14.,qFold.y);
    // Follow the head-local light and view on the moving forehead.
    // Keep the high-frequency atlas tied to the skin in every view.
    float foreheadPixel=fwidth(qFold.y);
    if(zone.y>1. && zone.y<50. && zone.x<43.){
      float lateralKey=dot(l,turn[0]);
      float lateralEye=dot(v,turn[0]);
      float grazing=smoothstep(.0,.46,-lateralEye*lateralKey);
      float edge=smoothstep(.25,.54,-lateralEye*lateralKey);
      float softEdge=softKey*grazing;

      // The light-facing banks return a broad highlight. Avoid filling
      // the valley or changing the light baked into the input photo.
      float flankPad=turnPad+.61*innerPad;
      float opening=clamp(flankPad-.88*lateralKey*alongPad.x,-.75,1.65);
      float outerBank=clamp(opening-.66*valley-.49,-.72,1.14);
      float keyPad=0.44*softEdge+.065*keyStrength+.047*softKey*edge;
      float backPad=0.26*(.695+.305*dot(n,l))*(.67+.24*keyStrength);
      float scatterPad=weight*padPress;
      rgb*=1.+scatterPad*(backPad*opening+keyPad*outerBank)-.06*weight*valley;
      rgb+=scatterPad*keyPad*max(0.,outerBank)*.085*albedo*(.61*keyColor+.31*fillColor);

      // Integrate the broader return above the brow. Attenuate the
      // indirect contribution at the hairline and in the socket.
      // The crown curves away above the last raised arc. Broad
      // reflected light falls away before the hairline.
      float horizon=1.-smoothstep(38.,50.,zone.y);
      float headWeight=weight*horizon*supplement*(1.-smoothstep(22.,43.,zone.x))*
          (1.-.58*hairContact);
      float visor=smoothstep(6.,18.,zone.y)*(1.-smoothstep(20.,35.,zone.y));
      float upper=smoothstep(25.,44.,zone.y);
      float browFade=smoothstep(7.,25.,zone.x);
      float lowerArch=smoothstep(16.,24.,zone.y)*(1.-smoothstep(27.,36.,zone.y));
      float axis=smoothstep(-15.,27.,lateralKey*qFold.x);
      float shadowSide=smoothstep(3.,27.,-lateralKey*qFold.x);
      float fillArc=upper*(.079+.48*softEdge+.27*softKey*edge+0.391*keyStrength);
      fillArc+=visor*softKey*(.26*grazing-.12*(1.-grazing)+.135*edge-.06*grazing*(1.-edge));
      fillArc-=lowerArch*softKey*(.13*(1.-grazing)+.055*browFade);
      float centerCrest=skinFalloff(zone,vec2(3.,32.),vec2(.075,.16));
      float sideBank=skinFalloff(zone,vec2(25.,20.),vec2(.108,.183));
      float raised=upper*(0.51*axis-0.23*shadowSide-0.122);
      raised-=lowerArch*(0.208+.068*shadowSide);
      raised+=visor*(.068*axis-.09*shadowSide+0.028*(1.-browFade));
      raised+=0.272*centerCrest+0.57*sideBank*axis;
      raised+=0.38*upper*browFade*axis;
      fillArc+=raised*(keyStrength+0.38*edge*softKey)+0.195*softEdge*centerCrest;
      fillArc+=0.085*softKey*edge*upper*(axis-shadowSide);
      // The lower edge of the brow blocks some wide-area fill.
      // Broaden the grazing return at the arch above this edge.
      float browWall=smoothstep(1.,10.,zone.y)*(1.-smoothstep(16.,26.,zone.y));
      float centralArc=skinFalloff(zone,vec2(5.,32.),vec2(.11,.16));
      float facing=smoothstep(2.,22.,lateralKey*qFold.x);
      float facingKey=clamp(lateralKey*qFold.x/22.,-1.,1.);
      float hollow=skinFalloff(zone,vec2(12.,24.),vec2(.127,.197));
      fillArc+=softKey*(0.122*centerCrest+0.177*edge*upper*facingKey);
      fillArc-=softKey*browWall*(0.247*max(0.,facingKey)*grazing+0.136*browFade*(1.-grazing));
      fillArc+=keyStrength*(0.106*centralArc-0.097*hollow);
      fillArc+=0.271*keyStrength*upper*facing;
      rgb*=max(.53,1.+headWeight*fillArc);
      // Glabellar banks. Use signed incidence across both ridges.
      // Relax the transition when the skin is already in a high arch.
      float bend=max(smoothstep(1.54,5.57,lift),smoothstep(.02,.19,contraction));
      float shadowTurn=smoothstep(.05,.33,lateralEye*lateralKey);
      float recede=smoothstep(6.1,9.6,lift);
      float engage=bend*headWeight*smoothstep(1.,4.1,zone.y)*(softKey+.18*keyStrength);
      float lightSide=clamp(lateralKey*1.44,-1.,1.);
      float collect=(1.-shadowTurn*.9)*(1.-.86*recede)*(1.-.37*smoothstep(.02,.16,contraction));
      float bright=skinFalloff(qFold,vec2(13.*lightSide,16.),vec2(.153,.184));
      float bridge=skinFalloff(qFold,vec2(.0,19.),vec2(.105,.142));
      float tissue=mix(0.48,1.,smoothstep(.025,.28,abs(lateralEye)))*collect*(0.57*bright+.23*bridge);
      float shiftY=zone.y-14.;
      float channel=zone.x-(6.3+0.085*shiftY+.45*sin(.28*zone.y+.18*qFold.x));
      float u0=channel/1.63;
      float pad0=exp(-.5*u0*u0);
      float heave=(u0*u0-1.)*0.37+u0*bankSide*lateralKey*(0.155);
      float seam=glabella*pad0*heave;
      float press=smoothstep(.025,.18,contraction);

      // The narrow central fold above the nasal bridge appears under
      // contraction. Keep a warmer, wider return above the near socket.
      float rootX=(qFold.x+.48-.095*shiftY)/1.35;
      float middle=exp(-.5*rootX*rootX);
      float bunched=skinFalloff(zone,vec2(.0,12.),vec2(.061,.187));
      float centerPress=bunched*((rootX*rootX-1.)*middle*0.4+.19);
      // The procerus pulls the inner brow down across the bridge.
      float yBridge=(zone.y-6.3-.015*qFold.x*qFold.x-.34*sin(qFold.x*.39))/1.22;
      float rootArc=exp(-.5*yBridge*yBridge)*(1.-smoothstep(5.,12.,zone.x));
      float rootShadow=rootArc*(0.47*(.49*yBridge*yBridge-1.)-.17*yBridge*dot(l,turn[1]));
      float define=seam*(.85-.52*recede+.22*press)+press*(centerPress+rootShadow);
      tissue+=collect*0.12*skinFalloff(qFold,vec2(2.4*lightSide,22.),vec2(.142,.158));
      rgb*=exp(engage*clamp(tissue+define,-.58,.65));

      // The folds remain bound to the unposed skin. Filter the two
      // banks by projected width, and soften them under opposing pull.
      float response=smoothstep(.17,.52,lateralEye*lateralKey);
      float engagement=smoothstep(2.8,5.24,lift)*(1.-.39*recede)*(1.-.94*press)*(1.-0.53*response);
      float reach=1.-smoothstep(15.,37.,zone.x);
      float diffuse=softKey*mix(.22,1.,reach);
      // At near-normal incidence the folds receive more diffuse fill.
      // They gain relief obliquely and lose it at steep foreshortening.
      float sideView=abs(lateralEye);
      float legible=smoothstep(.018,.245,sideView)*(1.-smoothstep(.39,.735,sideView));
      float shadowFill=mix(0.23,1.,legible)+0.18*recede*(1.-legible);
      float state=engagement*diffuse*headWeight*shadowFill;
      float waveX=qFold.x;
      float bow=.0036*waveX*waveX+.37*sin(.29*waveX+.65)+.24*sin(.65*waveX-.4);
      float row=qFold.y+bow;
      float arch=sin(.13*(zone.x-8.));
      float lowY=row-26.4-1.56*arch;
      float highY=row-36.4+.58*sin(.1*waveX)-.26*arch;
      float orient=dot(l,turn[1]);
      float pitch=.47+.99*orient;
      float foot=.27*foreheadPixel;
      float d=lowY/(1.32+foot);
      float g=highY/(1.06*1.32+foot);
      float first=exp(-.48*d*d)*(.77+.23*sat(4.2*engraved.b));
      float second=exp(-.5*g*g);
      float waveLight=-pitch*0.485*(first*d+second*g*.87);
      float blind=0.055*(first+.89*second);
      float shiftMix=max(.0,1.-.34*foot);
      float coverY=smoothstep(14.,20.,qFold.y)*(1.-smoothstep(41.,48.,qFold.y));
      rgb*=exp(state*coverY*shiftMix*clamp(waveLight-blind,-.66,.61));
      rgb*=1.+0.83*headWeight*keyStrength*upper*(255.*engraved.g-128.)/170.;

      // The first arc follows the raised brow. Stretch the two free
      // folds above it, and sample the slopes on the broader banks.
      float sideEnergy=smoothstep(.105,.443,abs(lateralEye));
      float directBank=smoothstep(3.25,6.94,lift);
      float lowArc=smoothstep(27.,40.,zone.y);
      float lifted=headWeight*smoothstep(23.,35.,zone.y)*directBank*
          mix(.47,1.,lowArc)*mix(.77,1.,max(browFade,lowArc))*(.145+.855*sideEnergy)*softKey;
      float wave=.63*sin(.31*qFold.x+.19*qFold.y)+.37*sin(.65*qFold.x-.074*qFold.y);
      float drift=3.41-0.36*clamp(zone.y-37.14,0.,24.)+.42*wave;
      vec2 foldUV=(qFold+vec2(80.,110.+drift))/vec2(160.,192.);
      vec3 broadFold=textureLod(foldMapTex,foldUV,2.14).rgb;
      float slopeY=(128.-255.*broadFold.g)/170.;
      float bankLight=9.94*dot(l,turn[1])*slopeY-.72*sat(broadFold.b*2.87);
      float taper=1.-.29*sat(.5+.5*wave-.15*bankSide);
      float bankWidth=0.87*mix(.87,1.22,browFade)*(1.+0.18*lowArc);
      bankLight=(bankLight+0.65*max(0.,bankLight))*bankWidth*taper;
      rgb*=1.+lifted*(clamp(bankLight,-.76,1.18)+0.071);
    }
    {
    // The projecting bridge and tip already see the room. Roll off
    // duplicate diffuse fill where the incoming light is close to the
    // camera, leaving the wet reflection and the silhouette untouched.
    float nasalCap=skinFalloff(zone,vec2(0.,-23.),vec2(.088,.042));
    float ridgeView=smoothstep(.68,.98,dot(v,turn[2]));
    float overload=weight*nasalCap*(.031+.208*ridgeView)*(.75+.25*keyVis);
    rgb*=1.-overload*mix(vec3(.704,1.,1.12),vec3(1.12,1.,.94),keyStrength);
    // The brow and lateral forehead both receive light from the open
    // side of the room. Use the moving surface and the skin pigment for
    // the soft component. Attenuate reflected light below the orbit.
    float browTop=skinFalloff(zone,vec2(41.,20.),vec2(.069,.158));
    float curve=skinFalloff(zone,vec2(51.,41.),vec2(.082,.074));
    float pad=skinFalloff(zone,vec2(32.,-20.),vec2(.08,.146));
    float facing=smoothstep(.12,.91,dot(n,l));
    float openSky=.44+.56*smoothstep(-.36,.85,dot(baseNormal,turn[1]));
    float aperture=smoothstep(33.,44.,zone.x);
    float outer=curve*(.4+.97*aperture)*(1.-.95*keyStrength*facing);
    float top=browTop*(.13+1.08*ridgeView)*(.37+.91*aperture);
    top*=1.-.29*keyStrength*(1.-facing);
    top*=1.-.68*sat(dot(v,turn[0])*sign(qFold.x));
    vec3 dermis=mix(albedo,pow(max(complexion,vec3(.01)),vec3(2.2)),.49);
    vec3 bouncedTone=dermis*(.97*fillColor+.26*keyColor*broad);
    vec3 cool=mix(bouncedTone,vec3(bouncedTone.g),.69);
    rgb+=weight*openSky*(outer*bouncedTone*vec3(1.06,1.,.94)+top*cool);
    float occluded=weight*pad*(.22-.14*sideFacing);
    rgb*=1.-occluded;
    shine*=1.-.45*occluded;
    }
  }
  #endif
  #if defined(PORTRAIT)
    // The preliminary lighting is a diffuse inspection light. Blend
    // the bare scalp toward surrounding skin and relax the occluded
    // eye sockets before the room and full specular lobes come in.
    if(section.z>0. && build<7. && !clay){
      float t=1.-sat(build-6.);
      float dome=smoothstep(65.,105.,R.y)*(1.-groomFill);
      float border=smoothstep(44.,67.,abs(R.x))*smoothstep(3.,49.,R.y);
      float wing=smoothstep(22.,70.,R.z)*(1.-smoothstep(55.,86.,abs(R.x)));
      float center=exp(-pow(abs(R.y+15.)*.018,2.));
      float pad=wing*center;
      rgb+=t*(.034*pad+.013*border)*vec3(1.,.54,.34)*fillColor;
      float flank=smoothstep(42.,79.,abs(R.x));
      rgb*=1.-t*dome*(.54-.13*flank);
      float chin=smoothstep(70.,95.,-qFold.y)*(1.-smoothstep(112.,125.,-qFold.y));
      float growth=1.-smoothstep(4.1,5.,build);
      rgb*=1.-.32*chin*t*growth*float(beardMatch);
      float orbit=smoothstep(14.,32.,plane.x)*(1.-smoothstep(35.,54.,plane.x));
      orbit*=1.-smoothstep(5.,22.,abs(plane.y-1.));
      float sockets=smoothstep(42.,74.,R.z)*orbit;
      sockets+=.54*smoothstep(57.,83.,R.z)*(1.-smoothstep(12.,25.,abs(plane.x-33.)))*(1.-smoothstep(3.,9.,abs(plane.y-14.)));
      float lip=smoothstep(91.,107.,R.z)*lips;
      float crease=skinFalloff(plane,vec2(31.,-11.),vec2(.058,.156));
      float streak=.01*pow(abs(plane.x-31.),2.);
      float high=plane.y+12.-streak+.22*noise(plane);
      float fine=exp(-.87*high*high)-.95*exp(-.51*(high-1.37)*(high-1.37));
      rgb*=1.+t*crease*(.19*fine+.47*grain);
      float crown=smoothstep(68.,112.,R.y);
      rgb*=1.-.14*dome*t*crown;
      // Keep narrow areas of reflected light in the lower part of
      // the cheek even before the wide room source reaches it.
      float jaw=skinFalloff(plane,vec2(46.,-39.),vec2(.077,.048));
      float smile=abs(plane.x-22.+.29*(plane.y+31.));
      float fold=smoothstep(35.,52.,-plane.y)*(1.-smoothstep(64.,82.,-plane.y));
      float face=smoothstep(53.,92.,R.z);
      rgb*=1.-.35*t*face*fold*(1.-smoothstep(.45,4.6,smile));
      shine+=t*face*jaw*spec(n,l,v,13.)*keyColor*.11*(.56+.68*sideTexture);
      float upper=1.-smoothstep(66.,73.,-qFold.y);
      vec3 tissue=pow(max(complexion,vec3(.01)),vec3(2.2));
      vec3 reflected=tissue*(.54*fillColor+.15*keyColor);
      rgb+=t*(sockets*reflected*.58+lip*upper*reflected*.19);
      float film=lip*(1.-upper)*t;
      rgb*=1.+film*vec3(.01,.089,-.019);
      // Broad fill reaches the tips of short whiskers above the lip.
      float stache=smoothstep(41.,53.,-qFold.y)*(1.-smoothstep(58.,68.,-qFold.y));
      stache*=1.-smoothstep(18.,31.,abs(qFold.x));
      rgb+=t*stache*smoothstep(4.21,4.98,build)*reflected*float(beardMatch)*.274;
      rgb*=1.+t*lip*(1.-upper)*vec3(-.057,.232,.093);
      rgb*=1.+t*vec3(.076,.005,-.073)*smoothstep(-119.,-32.,R.y);
      rgb*=1.-t*.27*smoothstep(25.,70.,abs(R.x))*(1.-smoothstep(-121.,-31.,R.y));
      shine*=1.-t*(.53+.29*dome);
      edge*=1.-.67*t;
      ao+=.21*t*pad*(1.-ao);
    }
  #endif
  rgb+=edge*grazing*(.5*fill+back+keyColor*sat(nl)*.44)+shine;
  rgb*=ao;
  #ifdef PORTRAIT
    // The low-angle sky is partly screened by the curls and ear.
    // Vary the path through the side locks with local light direction.
    if(beard && beardMatch && !clay && roomOn && build>6. && incidentAmount<1.){
      float sideY=-R.y+.052*abs(R.z-22.);
      float sideArea=smoothstep(54.,74.,abs(R.x))*(1.-smoothstep(49.,81.,R.z))*
         (1.-smoothstep(33.,66.,sideY))*smoothstep(-31.,3.,sideY);
      float path=sideArea*sat(build-6.)*(1.-incidentAmount)*smoothstep(.11,.45,beardSilver);
      float shelter=smoothstep(-.11,.53,-sign(R.x)*dot(turn[0],l));
      float indirect=1.-smoothstep(1.33,2.07,keyColor.g);
      float upper=1.-smoothstep(26.,55.,sideY);
      float earGap=1.-smoothstep(15.,40.,R.z);
      float temple=path*shelter*indirect*(.47+.53*upper)*(1.-.59*ear)*(1.-0.65*earGap);
      vec3 bounceSkin=pow(max(complexion,vec3(.0)),vec3(2.2));
      rgb+=bounceSkin*path*(1.-ear)*earGap*(.056*keyColor+.12*fillColor)*upper;
      rgb*=exp(-1.1000*temple*vec3(.91,1.22,1.38));
    }
    // Skin transport trial
    if(roomOn && !clay && incidentAmount < 1. && R.z>9.){
      float roomFlux=(1.-incidentAmount)*sat(build-6.);
      float dermis=roomFlux*smoothstep(12.,53.,R.z)*(1.-ear)*(1.-stubbleMask)*(1.-.91*lips);
      // A finite side light exposes the near cheek but loses energy
      // across the midline. Keep the weak return around the nose.
      float incident=dot(turn[0],l);
      float arc=R.x*inversesqrt(180.+R.x*R.x);
      float gradient=arc*incident;
      float strip=smoothstep(-54.,-29.,R.y)*(1.-smoothstep(54.,87.,R.y));
      float facing=smoothstep(-.25,.43,dot(baseNormal,l));
      float front=1.-smoothstep(47.,73.,abs(R.x));
      // Compensate the diffuse lobe at oblique incidence. At smaller
      // angles to the source use only the outer brow component.
      float crossKey=smoothstep(.38,.84,1.-dot(l,v));
      float forehead=smoothstep(6.,39.,R.y);
      float socket=skinFalloff(vec2(abs(R.x),R.y),vec2(32.,-1.),vec2(.052,.077));
      float baffle=.16+.84*smoothstep(3.,21.,abs(R.x));
      float spread=mix(.36*forehead,1.,crossKey)*baffle*(1.-.92*socket);
      float gain=dermis*strip*front*gradient*spread*(1.-smoothstep(1.45,1.97,keyColor.g));
      rgb*=1.+gain*(.217+.14*facing)*vec3(.89,1.,1.15);
      // Broad indirect return from the room at grazing angles. Gate
      // the strength by the surface orientation and the actual key.
      float flank=smoothstep(46.,70.,abs(R.x))*(1.-smoothstep(49.,77.,R.y));
      float wall=smoothstep(-.31,.71,dot(baseNormal,l));
      float rear=smoothstep(-.09,.47,sign(R.x)*dot(turn[0],v));
      float wedge=flank*roomFlux*(1.-smoothstep(1.36,2.08,keyColor.g));
      float edgeGlow=(1.-smoothstep(.12,.71,dot(baseNormal,v)));
      float reach=wedge*1.44*smoothstep(.02,.36,sign(R.x)*dot(turn[0],l))*smoothstep(.23,.78,dot(l,v))*(1.-ear)*(.09+.91*rear)*(.36+.64*edgeGlow);
      vec3 returned=vec3(1.16,1.04,1.06)*(.15*keyColor*(.39+.61*wall)+.68*fillColor);
      rgb+=returned*reach*pow(max(vec3(.06),complexion),vec3(1.7))*(.44+.54*ao)*(1.-.93*stubbleMask);
      // A broad band of indirect light filters through the pale
      // undercoat of a beard. Use the same fitted gray and chin masks.
      float mantle=roomFlux*float(beard && beardMatch)*smoothstep(.12,.54,beardSilver);
      float edgeBand=smoothstep(72.,109.,-R.y)*(1.-smoothstep(114.,134.,-R.y));
      float beardReach=mantle*edgeBand*smoothstep(52.,86.,R.z)*smoothstep(.015,.38,localSilver);
      vec3 softLight=vec3(1.03,1.,.94)*(.093*keyColor+.28*fillColor+.13*rimColor);
      rgb+=beardReach*softLight*(.42+.54*smoothstep(.016,.123,rgb.g))*(.33+.64*ao)*smoothstep(-.56,.69,dot(baseNormal,l));
      // Dark contact where the lower lid meets the skin.
      float pocket=skinFalloff(vec2(abs(R.x),R.y),vec2(32.,-4.),vec2(.062,.15));
      rgb*=1.-dermis*.35*pocket*vec3(.85,1.,1.04);
    }
    // End transport trial
    // Begin jaw light
    if(roomOn && beard && beardMatch && !clay && build>6. && incidentAmount<1.
        && R.y< -49. && R.y> -89. && abs(R.x)>55. && R.z<65.){
      // Subpixel stubble next to the ear. Let the illuminated bed
      // scatter through gaps even in the shadow of the beard tips.
      float rootExposure=smoothstep(.012,.27,whiskerCover)*smoothstep(.075,.42,beardSilver);
      float sideDepth=smoothstep(55.,69.,abs(R.x))*(1.-smoothstep(39.,65.,R.z));
      float upperJaw=sideDepth*smoothstep(49.,67.,-R.y)*(1.-smoothstep(72.,89.,-R.y));
      float frostWeight=upperJaw*rootExposure*sat(build-6.)*(1.-incidentAmount)*(1.-ear);
      float grazing=smoothstep(-.19,.67,dot(l,baseNormal));
      vec3 bounced=vec3(1.17,.99,.85)*(.101*keyColor*(.17+.83*grazing)+.49*fillColor);
      rgb+=frostWeight*bounced*(.08+1.02*grazing)*smoothstep(1.13,1.99,keyColor.g)*(.28+.74*ao);
    }
    // End jaw light
    float lidFootprint = fwidth(foldCoord.w);
    // The lash bed screens the last light between the rolling
    // margins. Follow the actual lower rim through a full blink.
    if(!clay && R.z>57. && abs(R.y)<18. && abs(abs(R.x)-eyeCenter.x)<19.) {
      float opening=R.x>0.?lidGap.x:lidGap.y;
      float contact=1.-smoothstep(.85,6.7,opening);
      float axis=abs(R.x)-eyeCenter.x;
      float bound=1.-smoothstep(9.,16.,abs(axis));
      float mask=contact*bound*smoothstep(59.,83.,R.z)*colorAmount;
      float height=foldCoord.w+.63+sideTexture*.76;
      float along=1.-smoothstep(.67,2.41,abs(height));
      float facing=smoothstep(-.71,.68,sign(R.x)*dot(turn[0],l));
      float shadow=1.-facing;
      float above=smoothstep(-1.1,1.25,-height)*(1.-smoothstep(6.,11.,-height));
      rgb*=1.-mask*above*shadow*.24;
      rgb*=1.-mask*along*(.77+.104*shadow);
      // Oil film on the exposed upper tarsal surface. The narrow
      // lobe rolls across the lid and sits just above the lashes.
      vec3 coat=normalize(turn*vec3(sign(R.x)*(axis+1.9),-height-2.3,14.));
      float oil=spec(coat,l,v,16.);
      // Broaden the wet reflection a little at a distance. Preserve
      // the integral of the lobe as it moves between pixel rows.
      float band=min(2.1,lidFootprint);
      float spread=sqrt(.22+.31*band*band);
      float ridge=(height+1.74)/spread;
      float roll=exp(-ridge*ridge)*.61/spread;
      float pore=sat(.67+5.67*sideTexture+4.85*grain);
      vec3 signal=keyColor*mask*oil*(.23+.77*facing)*pore;
      // When the cheek lifts during a squeeze, the fold of the
      // brow hides the oil film, especially opposite the key.
      float pressure=R.x>0.?lidCompression.x:lidCompression.y;
      float shade=pressure*mask*(.38+.62*shadow);
      rgb+=signal*(.059*roll+.017*above)*(.61+.39*keyVis)*(1.-.96*shade);
      rgb*=1.-.53*shade*above*(1.-.56*along);
    }
    if(roomOn && beard && beardMatch && !clay && incidentAmount<1. && build>6.
        && R.z>22. && R.y< -43. && abs(R.x)<63.){
      // The shadow of the dark roots remains underneath the visible
      // strands, including gaps where the skin is directly exposed.
      float x=abs(R.x)+.08*abs(R.z-82.);
      float center=1.-smoothstep(4.,17.,x);
      float depth=-R.y+.205*x+3.45*grain;
      float match=smoothstep(.075,.46,beardSilver)*sat(build-6.)*(1.-incidentAmount);
      float frontLight=smoothstep(1.25,2.10,dot(keyColor,vec3(.23,.65,.12)));
      float firstRoot=mix(84.,93.0,frontLight);
      float rootArea=smoothstep(firstRoot,firstRoot+12.,depth)*(1.-smoothstep(105.+6.*center,119.+10.*center,depth));
      float coat=smoothstep(45.,78.,R.z)*(1.-smoothstep(27.,44.,x));
      // Fewer rays escape a high density of short shafts on
      // the side facing away from a raking source.
      vec3 localLamp=l*turn;
      float away=smoothstep(-.15,.53,-sign(R.x)*localLamp.x)*smoothstep(2.,22.,x);
      float shelter=match*coat*rootArea*(.82+.18*center)*(.66+.34*smoothstep(.0,.1,whiskerCover));
      shelter*=.91+.32*away;
      vec3 transport=exp(-0.91*shelter*vec3(.64,1.,1.22));
      rgb*=transport;
      shine*=transport;
      // Include the light from between follicles on the same ray.
      vec3 localView=v*turn;
      float atSide=smoothstep(.044,0.34,localView.x*sign(R.x));
      atSide=mix(smoothstep(-.178,.562,localView.x*sign(R.x)),atSide,frontLight);
      float bank=smoothstep(5.,18.,x)*(1.-smoothstep(29.,49.,x));
      float lengthBand=smoothstep(91.,105.,depth)*(1.-smoothstep(122.,136.,depth));
      float dense=match*bank*atSide*lengthBand*smoothstep(48.,75.,R.z);
      float litBank=smoothstep(.14,.68,localLamp.x*sign(R.x));
      float incline=smoothstep(.07,.26,localView.y);
      dense*=1.-0.64*litBank*(1.-0.42*incline);
      vec3 depthLoss=exp(-0.66*dense*vec3(.79,1.,1.12));
      rgb*=depthLoss;
      shine*=depthLoss;

      // Smooth optical depth of the root bed below pale whiskers.
      // Evaluate in the rest frame so the shadow follows the jaw.
      float span=abs(R.x);
      float h=-R.y+.006*span*span;
      float field=match*smoothstep(76.,86.,-R.y+.005*span*span)*(1.-smoothstep(127.,145.,-R.y));
      field*=smoothstep(23.,65.,R.z)*(1.-smoothstep(41.,61.,span));
      float a=smoothstep(4.,16.,span);
      float b=smoothstep(20.,33.,span);
      float c=smoothstep(33.,50.,span);
      float d=smoothstep(92.,105.,h);
      float e=smoothstep(106.,119.,h);
      vec4 across=vec4(1.-a,a-b,b-c,c);
      vec3 down=vec3(1.-d,d-e,e);
      float branch=R.x/max(9.,span);
      float grazing=branch*clamp(2.*localView.x,-1.,1.);
      float rake=branch*clamp(1.37*localLamp.x,-1.,1.);
      // Cubic smoothstep interpolation between four bands across
      // the jaw and three along it. Coefficients are log radiance.
      // Each column runs from roots through middle to tips.
      vec3 baseFlux=mat4x3(
        vec3(0.105, 0.129, -0.637),
        vec3(-0.095, -0.114, 0.024),
        vec3(-0.410, -1.120, 0.392),
        vec3(0.586, -0.262, -0.642))*across;
      vec3 viewFlux=mat4x3(
        vec3(0.047, -0.251, -1.653),
        vec3(-0.554, 0.141, -0.371),
        vec3(0.521, -0.403, -1.137),
        vec3(-1.323, -1.304, -1.494))*across;
      vec3 sideFlux=mat4x3(
        vec3(-0.100, 0.575, -0.464),
        vec3(0.037, 0.339, 0.861),
        vec3(-0.040, -0.093, 0.845),
        vec3(0.709, -0.433, 0.286))*across;
      vec3 keyFlux=mat4x3(
        vec3(-0.159, 0.448, 0.127),
        vec3(-0.248, 0.010, 0.345),
        vec3(0.140, -0.265, 0.506),
        vec3(0.028, 0.599, 2.223))*across;
      vec3 keySide=mat4x3(
        vec3(0.480, 0.888, -0.900),
        vec3(0.019, 0.271, -0.144),
        vec3(0.145, -0.495, -0.454),
        vec3(-0.548, -0.555, -1.971))*across;
      // From the front the two banks overlap their own shadows.
      // At grazing angles the visible gaps open toward the cheek.
      vec3 forwardFlux=mat4x3(
        vec3(-0.032, -0.179, -0.141),
        vec3(-0.043, 0.087, -0.236),
        vec3(0.537, 0.195, -0.385),
        vec3(-0.066, 0.295, -0.108))*across;
      vec3 forwardSide=mat4x3(
        vec3(-0.158, 0.076, 0.078),
        vec3(-0.093, -0.064, 0.275),
        vec3(-0.324, 0.048, 1.058),
        vec3(-0.480, 0.282, 0.516))*across;
      vec3 indirect=baseFlux+.93*grazing*viewFlux+rake*sideFlux;
      float headOn=.93*(1.-smoothstep(.018,.46,abs(localView.x)));
      indirect+=headOn*(forwardFlux+rake*forwardSide);
      vec3 direct=keyFlux+rake*keySide;
      float shift=dot(down,mix(indirect*.95,direct,frontLight));
      // Warm light returning from the skin is less visible as the
      // brighter key reaches the follicles. Keep the energy change
      // continuous across the transition from root to tip.
      float warmth=0.710*mix(.19,-.11,frontLight)*(1.-.76*e);
      vec3 pigment=vec3(1.,-.23,-.68)*warmth;
      vec3 diffuseReturn=exp(field*(clamp(shift,-1.42,1.42)+pigment));
      rgb*=diffuseReturn;
      shine*=diffuseReturn;
    }
    // The ambient occlusion at the throat estimates light arriving
    // from above. Return light from the shoulder comes from below.
    // This path remains open even when the jaw screens the key.
    if(column>0. && !clay && roomOn && incidentAmount<1.){
      float band=smoothstep(98.,137.,-R.y)*(1.-smoothstep(147.,188.,-R.y));
      float receive=sat(.64-.52*n.y);
      float incident=sat(.26+.59*l.y);
      vec3 response=shirt*(incident*keyColor+fillColor*.62);
      vec3 dermis=mix(albedo,pow(complexion,vec3(2.2)),.45);
      float returnWeight=column*band*colorAmount*(1.-incidentAmount)*sat(build-6.);
      returnWeight*=receive*(.46+.51*sat(ao*1.83))*(longLocks?.39:1.);
      rgb+=returnWeight*response*dermis*(.56-.31*keyVis*sat(nl+.4));
      // The raised cartilage catches light over a smaller arc
      // than the surrounding muscle. Shade the recess above it.
      float height=-R.y;
      float throat=column*colorAmount*(1.-incidentAmount)*sat(build-6.)*smoothstep(92.,128.,height);
      float facing=sat(dot(n,v));
      float diffuse=sat(dot(l,n))*keyVis;
      float dark=1.-smoothstep(.12,.81,diffuse);
      float falloff=1.-smoothstep(64.,102.,abs(neckArc));
      float tuck=smoothstep(110.,142.,height)*(1.-smoothstep(149.,171.,height));
      // Screen indirect light in the fold under the beard. The
      // brighter the fabric, the more stray bounce it can contribute.
      float bounce=smoothstep(.04,.6,dot(response,vec3(.24,.66,.1)));
      float tone=(.09+.048*bounce)*falloff+.11*dark+.28*notch;
      if(beard && beardMatch) tone+=.45*tuck*falloff*(1.-.79*keyVis)*bounce;
      rgb*=1.-throat*min(.76,tone)*mix(.48,1.,bounce)*vec3(.81,1.03,1.18);
      float crest=thyroid*(.61+.39*facing)*(.37+.63*diffuse);
      rgb+=throat*crest*(dermis*.32+.016)*vec3(1.,.82,.62)*(.31*keyColor+.58*fillColor)*(.18+2.15*bounce);
      // Soft diffusion from the key across the raised cord.
      float flank=smoothstep(31.,54.,abs(neckArc))*(1.-smoothstep(61.,88.,abs(neckArc)));
      float gloss=smoothstep(.04,.78,dot(baseNormal,l))*keyVis;
      float exposed=throat*flank*gloss*(.44+.71*muscle)*(.4+.6*sat(dot(baseNormal,v)));
      rgb+=exposed*keyColor*(dermis*.25+.023);
      // Light wraps around the mastoid attachment and reaches the
      // muscle beneath the jaw. Base this broad lobe on the curved
      // neck, so undercut shadowed triangles do not black it out.
      float lateral=smoothstep(36.,69.,abs(neckArc));
      float access=column*colorAmount*(1.-incidentAmount)*sat(build-6.);
      float underEar=smoothstep(65.,92.,height)*(1.-smoothstep(109.,146.,height));
      vec3 mantleNormal=normalize(vec3(R.x,18.,R.z+24.));
      float wrapSide=smoothstep(-.16,.86,dot(mantleNormal,l));
      float arriving=access*lateral*underEar*(longLocks?.33:1.);
      vec3 deepReturn=vec3(1.22,1.,.85)*(.38*dermis+.05);
      float glancing=mix(.54,1.,smoothstep(.06,.58,dot(v,mantleNormal)));
      rgb+=arriving*deepReturn*keyColor*wrapSide*(.34+.66*glancing)*(.79+.34*muscle);
      rgb*=1.+arriving*(1.-wrapSide)*vec3(-.012,-.187,-.32);

      rgb+=throat*(1.-bounce)*tuck*(.36+.64*dark)*fillColor*(.21*dermis+.062);
      // Light from the lit side of the room also reaches under the jaw
      // from the floor and shoulder. Let it pick up the fabric color.
      if(beard && beardMatch){
        float throat=smoothstep(110.,139.,-R.y)*(1.-smoothstep(154.,183.,-R.y));
        float wrap=smoothstep(-.91,.51,dot(n,l));
        // The diffuse path is strongest on the lit side of the
        // neck. Count the existing contribution from pale fabric.
        vec3 reflected=keyColor*(.062-.039*shirt)*(.19+.81*wrap);
        float access=column*receive*throat*(1.-smoothstep(51.,77.,R.z));
        rgb+=access*dermis*reflected*colorAmount*(1.-incidentAmount)*sat(build-6.);
      }
    }
  #endif
  #if defined(PORTRAIT) || defined(CLOTH) || defined(EYES) || defined(MOUTH)
    #ifdef PLASTER
    {
    #else
    if(section.z>0. && colorAmount<1.){
    #endif
      // Broad reflected light and a narrower lobe across the real
      // surface gradients. Preserve the shadows on the eye and neck.
      vec3 source=normalize(vec3(-.29,.26,.92));
      float front=sat(.42+.58*dot(n,source));
      float high=spec(n,source,v,21.);
      float film=spec(n,source,v,73.);
      float relief=.051+.337*front+.116*high+.161*film;
      #ifdef CLOTH
        // Deltoid ridges face the studio card. The throat occludes
        // much of the skylight inside the raised rib of the neck.
        float socket=1.-smoothstep(1.4,4.3,vUv.y);
        float sweep=smoothstep(6.,22.,vUv.y);
        float rise=dot(n,normalize(vec3(-.26,.74,.68)));
        float ridge=smoothstep(.58,.98,rise);
        float yarn=smoothstep(10.,26.,vUv.y)*smoothstep(.2,.84,n.y);
        relief*=.831*(1.-.79*socket)*(.84+.19*ridge+.175*yarn);
        relief+=sweep*(.092*spec(n,normalize(vec3(-.36,.68,.64)),v,12.)
          +.053*spec(n,normalize(vec3(.69,.50,.52)),v,18.));
      #endif
      #ifdef PORTRAIT
        float fold=clamp(folds,-.19,.19);
        relief*=1.+1.21*fold;
        // Lips and eyelid margins carry a narrow groove in the unpainted cast.
        float lipSeam=abs(qFold.y+69.8+.0023*qFold.x*qFold.x);
        float c=smoothstep(90.,104.,R.z)*(1.-smoothstep(19.,28.,abs(qFold.x)));
        relief*=1.-c*.44*(1.-smoothstep(.21,1.24,lipSeam));
        relief+=lips*c*(.106*high+.093*film+.053*noise(qFold*vec2(1.61,.31)));
        float dome=smoothstep(64.,114.,R.y);
        relief*=1.-.44*dome;
      #endif
      #ifdef EYES
        relief*=1.06+.093*white-.155*(1.-smoothstep(.36,.72,r));
        relief+=.14*spec(n,source,v,60.);
      #endif
      vec3 plaster=vec3(1.,.985,.952)*relief*(.25+.75*ao);
      #ifdef PLASTER
        rgb=plaster;
      #else
        rgb=mix(plaster,rgb,smoothstep(0.,1.,colorAmount));
      #endif
    }
  #endif
  #ifdef PORTRAIT
    if(!clay && sourceMouth>0. && occ<.5 && coverage<.65
       && abs(foldCoord.x)<42. && foldCoord.y< -55. && foldCoord.y> -95. && R.z>42.){
      // The cheek lining belongs to the head mesh. The closed-mouth
      // visibility estimate leaves it black as the jaw opens. Add the
      // diffuse return measured through the opening to that surface only.
      float interior=(1.-smoothstep(.04,.5,occ))*(1.-smoothstep(.08,.65,coverage));
      float span=smoothstep(55.,66.,-foldCoord.y)*(1.-smoothstep(85.,95.,-foldCoord.y));
      float extent=(1.-smoothstep(34.,42.,abs(foldCoord.x)))*smoothstep(42.,59.,R.z);
      // Divide the vertical aperture subtended by the two moving lips
      // by the slant range to the back wall. Limit the attenuation near
      // the wet rim where light also scatters through the lip itself.
      vec2 slit=lipEdges[16];
      float gap=max(0.,slit.x-slit.y);
      float height=R.y+foldCoord.z-(slit.x+slit.y)*.5;
      float slope=max(0.,lipFront-R.z);
      float range2=slope*slope+.16*R.x*R.x+height*height;
      float angle=gap*inversesqrt(36.+range2+.47*gap*gap);
      float rim=1.-smoothstep(6.,23.,slope);
      float wall=.5+.5*dot(normalize(N),l);
      float grain=noise(vec2(R.x*.89+R.z*.41,R.y*1.34));
      float reach=smoothstep(-.41,.84,dot(turn[2],l));
      vec3 flux=fillColor*1.42+keyColor*(.089+.21*reach);
      vec3 tissue=returnLower*flux*vec3(1.11,.94,.899);
      vec3 bounce=tissue*(.058+.52*angle+.3*rim)*(.55+.54*wall+.34*grain);
      rgb+=sourceMouth*interior*span*extent*max(vec3(0.),bounce-rgb);
    }
    if(!clay && sourceMouth>0. && abs(foldCoord.x)<29. && R.z>76.){
      // Fill the shadow on the inside face of the lower lip. Surface
      // projection has no support here, even in a sharp input.
      float seam=smoothstep(68.,69.8,-foldCoord.y)*(1.-smoothstep(73.,78.,-foldCoord.y));
      float weight=seam*(1.-smoothstep(19.,27.,abs(foldCoord.x)))
        *smoothstep(76.,91.,R.z);
      vec3 light=fillColor*1.7+keyColor*(.13+.19*sat(dot(turn[2],l)));
      vec3 lower=returnLower*light;
      float relative=dot(rgb,vec3(.23,.65,.12))/max(.002,dot(lower,vec3(.23,.65,.12)));
      float shaded=1.-smoothstep(.06,.53,relative);
      rgb+=max(vec3(0.),lower-rgb)*weight*sourceMouth*.76*shaded;
    }
  #endif
  #ifdef PORTRAIT
    // The patch between lip and chin occludes the broad room light.
    // Break the edge into clusters following the surface in rest space.
    if(roomOn && beardMatch && beard && !clay && R.y < -75. && R.z>78.){
      vec2 patchUV=vec2(R.x,-R.y);
      float clump=noise(patchUV*vec2(.44,.12));
      float filament=noise(vec2(patchUV.x*1.27+1.12*clump,.24*patchUV.y));
      float comb=abs(R.x)+1.4*(filament-.5)+2.41*(clump-.5);
      float depthPatch=-R.y+.009*comb*comb+1.82*(clump-.5);
      float patchCore=(1.-smoothstep(11.,19.,comb))*smoothstep(81.,86.,depthPatch)
        *(1.-smoothstep(94.,100.,depthPatch));
      float density=smoothstep(4.17,4.94,build)*patchCore*smoothstep(.19,.58,beardSilver)*smoothstep(78.,99.,R.z);
      float broadWet=smoothstep(1.32,2.08,dot(keyColor,vec3(.23,.65,.12)));
      rgb*=1.-density*colorAmount*(1.-.56*broadWet)*vec3(.362,.401,.362)*(.68+.62*filament);
      float rollPatch=(1.-smoothstep(9.,22.,comb))*smoothstep(94.,99.,depthPatch)
        *(1.-smoothstep(99.,108.,depthPatch))*smoothstep(78.,99.,R.z);
      rgb+=smoothstep(4.17,4.94,build)*rollPatch*colorAmount*smoothstep(.19,.58,beardSilver)*broadWet
        *vec3(.034,.017,.012)*(.68+.74*filament);
    }
  #endif
  #ifdef MOUTH
    if(!clay&&lipDrive>0.){
      // The inner lip reflects warm light into the mouth. At both
      // corners, soft tissue and foreshortened enamel share that light.
      float wide=smoothstep(2.,12.,lips.x-lips.y);
      float fall=smoothstep(3.,20.,abs(oral.x));
      float incisal=1.-smoothstep(.35,3.,crownLocal.y);
      float contact=smoothstep(.42,.96,abs(crownLocal.x));
      float edge=1.-smoothstep(-1.,12.,oral.y-lips.y);
      float grain=noise(vec2(R.x*.86,R.y*.61+R.z*.43));
      float exposureWet=(.48+.32*grain+.23*fall+.94*edge)*(.95-.18*wide);
      vec3 diffuse=fillColor*.025+keyColor*.002;
      vec3 reflected=diffuse*vec3(1.53,.42,.29)*exposureWet;
      vec3 lining=reflected*(.38+.45*fall)*(.24+.76*enamel);
      vec3 crown=diffuse*dentin*depth*(.46+1.81*incisal)*(1.-contact*.65);
      float visible=lipDrive*(1.-outside)*smoothstep(52.,87.,oral.z);
      float upper=(1.-lowerArch)*enamel;
      float part=(1.-enamel);
      float cover=1.-smoothstep(2.8,7.,lipExposure);
      rgb*=1.-visible*cover*(.48*upper*wide+.46*part+.43*fall*lowerArch*enamel);
      rgb+=visible*(lining+crown*enamel*lowerArch*(1.-.97*fall)*(.91-.46*wide));
      // A broad smile exposes the center, but the corner of the lip
      // still screens the distal crowns from an oblique source.
      // A side light projects through the opening between the lips.
      // The lit band follows the light across the arch on head turns.
      float drift=dot(l,turn[0]);
      float field=abs(oral.x-7.9*drift);
      float overhang=smoothstep(4.5,16.1,field);
      float cavityShade=visible*upper*smoothstep(5.,13.,lips.x-lips.y);
      float facing=smoothstep(-.1,.65,dot(n,l));
      float daylight=smoothstep(-.2,.73,drift*clamp(oral.x*.2,-1.,1.));
      rgb*=1.-cavityShade*overhang*(.82-.12*daylight);
      float receiving=(.62+.38*facing)*(.72+.28*daylight);
      rgb+=cavityShade*(1.-overhang)*receiving*dentin*keyColor*.213*(1.-.35*contact);
      // A raised lip admits light through a wider solid angle.
      // Approximate the source visible from each upper tooth. The
      // light moves along the curved arch as the head turns.
      float lift=smoothstep(1.1,6.7,lipExposure);
      float reveal=smoothstep(5.,11.,lipEdges[16].x-lipEdges[16].y);
      float arc=abs(oral.x-10.8*drift);
      float shelter=smoothstep(3.,16.4,arc);
      float facingLip=smoothstep(.4,5.,lips.x-oral.y);
      float openArch=lipDrive*(1.-outside)*upper*lift*reveal;
      float distal=smoothstep(9.,22.,abs(oral.x));
      float shield=lift*reveal*distal*lipDrive*(1.-outside);
      rgb*=1.-shield*enamel*0.57;
      float concave=mix(.63,1.,facingLip)*(.53+.47*facing);
      float passLight=1.-shelter;
      rgb*=1.-openArch*shelter*0.53;
      vec3 flux=(keyColor+fillColor*.54)*.318;
      rgb+=flux*vec3(1.,.87,.73)*openArch*passLight*concave*depth*(1.-.55*contact);
      // Project the local lip opening onto the hemisphere of each
      // enamel sample. Under a nearly closed lip the enamel receives
      // only a small fraction of the light available to the face.
      {
        float pathLength=max(3.8,lipFront-oral.z);
        vec2 sideAngle=(lips-oral.y)/pathLength;
        vec2 sineAngle=sideAngle*inversesqrt(vec2(1.)+sideAngle*sideAngle);
        float fraction=.5*max(0.,sineAngle.x-sineAngle.y);
        float shelter=1.-smoothstep(.064,.38,fraction);
        float contactBand=1.-smoothstep(1.4,4.73,max(0.,lips.x-lips.y));
        float centerGap=lipEdges[16].x-lipEdges[16].y;
        float quiet=1.-smoothstep(4.6,8.15,centerGap);
        float returnWeight=1.-.31*smoothstep(7.,18.,abs(oral.x));
        float seal=visible*enamel*contactBand*shelter*quiet*returnWeight;
        rgb*=mix(vec3(1.),vec3(.236,.178,.156),seal);
      }
    }
    if(!clay && sourceMouth>0.){
      // Reproduce the broad color seen between the lips after local
      // occlusion. Let the moving enamel screen the soft tissue below.
      float radius=abs(oral.x);
      float center=1.-smoothstep(12.,33.,radius);
      float seen=smoothstep(.7,9.,lips.x-oral.y);
      float pressure=lowerArch;
      float gumline=(1.-smoothstep(.23,.97,abs(crownLocal.x)))*enamel;
      float rim=smoothstep(-1.,.68*max(4.,lips.x-lips.y),oral.y-lips.y);
      float shallow=smoothstep(61.,92.,oral.z);
      float lift=smoothstep(.08,.61,(lips.y-oral.y)/max(4.,lips.x-lips.y));
      float tight=1.-smoothstep(5.,12.,lips.x-lips.y);
      float bounce=(.21+.61*seen+.2*(1.-rim)+1.45*lift)*(.45+.58*center);
      float glint=dot(normalize(N),l)*.23+.05*noise(vec2(.74*oral.x,.81*R.z));
      float papilla=noise(vec2(R.x*1.31+R.y*.79,R.z*1.38));
      vec3 soft=returnLower*bounce*(.82+.38*papilla+.24*shallow+glint);
      soft*=vec3(.848,1.09,1.19);
      soft=mix(soft,returnLower*(.56+.31*papilla+.65*lift+.23*glint),tight);
      vec3 ivory=returnTop*(.44+.4*gumline+.16*center+.24*rim+.64*glint);
      ivory*=1.-.32*pressure;
      vec3 observed=mix(soft,ivory*vec3(.96,.86,.802),enamel*(1.-.69*pressure));
      float share=sourceMouth*(1.-outside)*center;
      // The reference colors are defined in the fitted light.
      // Reorient the response in other rooms and preserve exposure.
      float reach=smoothstep(-.48,.77,dot(turn[2],l));
      vec3 flux=fillColor*1.63+keyColor*(.083+.258*reach);
      vec3 incident=mix(flux,vec3(dot(flux,vec3(.23,.65,.12))),.62*incidentAmount);
      rgb=mix(rgb,observed*incident,share*mix(.91,.82,enamel));
      // Recovered broad color is fixed on the moving mesh. Interpolate
      // premultiplied observations so unseen vertices do not bleed black.
      if(oralField.a>.001){
        vec3 code=clamp(oralField.rgb/oralField.a,vec3(.035),vec3(.96));
        vec3 t=pow(code,vec3(1./.465));
        vec3 k=1.-.82*t;
        vec3 measured=2.*t/(k+sqrt(k*k+.56*t));
        float surface=.81+.24*sat(dot(normalize(N),l))+.12*papilla;
        float support=sourceMouth*(1.-outside)*smoothstep(.04,.9,oralField.a);
        // Pale enamel can occupy a few source pixels below the inferred
        // incisal edge. Reject those measurements on the tongue and
        // suppress lip pigment sampled at the margins of a crown.
        float pale=(code.g+.35*code.b-.93*code.r)/max(.09,code.r);
        float enamelLike=smoothstep(-.09,.13,pale);
        float upper=enamel*(1.-lowerArch);
        float protect=mix(1.-enamelLike,.59+.41*enamelLike,upper);
        support*=protect;
        float flank=upper*smoothstep(.7,.98,abs(crownLocal.x));
        float peripheral=smoothstep(8.,21.,abs(oral.x-3.*dot(l,turn[0])));
        rgb*=1.-sourceMouth*(1.-outside)*(.16*flank+.43*peripheral);
        vec3 tint=measured*incident*surface*(1.-.15*flank-.065*upper);
        // Sparse observations of the premolars can include a grazing
        // edge of the lip. Let the deeper color take over at the corner.
        float corner=smoothstep(11.,22.,radius);
        support*=1.-.49*corner;
        rgb=mix(rgb,tint,.87*support);
        rgb+=support*enamel*keyColor*.039*spec(n,l,v,59.)*top;
      }
    }
  #endif
  #ifdef EYES
    if(!clay){
      // The corneal apex moves with the eye. Mix the local half vector
      // with the center of the extended source and filter small glints.
      vec3 bisector=normalize(l+v)*turn;
      vec2 center=mix(axis*5.3+vec2(l.x*4.14,l.y*2.05),axis*5.3+7.8*bisector.xy,.326);
      vec2 catchlight=q-center;
      float blur=clamp(length(fwidth(catchlight))*.334,.0,1.24);
      float gleam=(1.-smoothstep(.15-blur,1.01+blur,length(catchlight)))/(1.+.72*blur*blur);
      gleam+=.55*(1.-smoothstep(.05,.44,length(catchlight-vec2(.97,.18))));
      // The nose occludes the distant eye under a lateral source.
      // Evaluate the orbital direction in the posed frame.
      float distant=1.-smoothstep(-.24,.32,dot(l,turn*normalize(vec3(.62*side,.08,.71))));
      float occlusion=1.-.60*distant*smoothstep(.31,.82,abs(dot(l,turn*vec3(1.,0.,0.))));
      rgb*=occlusion*(.91-.18*distant);
      float glint=smoothstep(.12,1.12,above)*smoothstep(.12,.92,below);
      float screen=exp(-dot((catchlight-vec2(1.65,.35))*vec2(1.9,.73),(catchlight-vec2(1.65,.35))*vec2(1.9,.73)));
      // Attenuate the duplicate point reflection where the environment
      // already describes the softbox. Retain a distinct small pin light.
      float area=smoothstep(1.21,2.14,keyColor.r);
      vec3 wet=reflection*(.082+.178*keyVis)*1.08*occlusion+keyColor*(.16+.84*keyVis)*
        (gleam*.73+.14*screen)*glint;
      // Iris pigment shadows the outer annulus under oblique views.
      float flank=smoothstep(.28,.7,length(sight));
      rgb*=1.-flank*(.42-.16*area)*(1.-white);
      // Keep the source glint and separate it from the much wider
      // reflection of the room. The bridge occludes the far orbit.
      float farOrbit=smoothstep(.25,.76,-side*dot(l,turn[0]));
      float pupil=1.-smoothstep(hole-.07,hole+.29,r);
      float catchMask=max(white,min(1.,gleam));
      float field=mix(.585,1.,catchMask);
      rgb+=wet*(.006+1.14*area*field+.23*white);
      float shadow=area*(.055+.18*farOrbit)*(.68+.32*pupil);
      rgb*=1.-shadow*(1.-catchMask);
      float cover=(1.-smoothstep(1.,4.28,below))*(1.-smoothstep(.16,.68,abs(globe.x-axis.x)));
      rgb*=1.-white*(.72*cover+.08)*(1.-.48*area);
      float wedge=1.-smoothstep(.04,.58,litBand);
      rgb*=1.-white*(.43*wedge+.22*flank)*(1.-.86*area);
      // A narrow crescent of sclera near the iris turns into the key.
      // The lids bound its width. Nasal occlusion shields the distant side.
      float lateral=dot(l,turn[0]);
      float strip=smoothstep(.44,.87,abs(lateral))*smoothstep(-.05,.34,lateral*globe.x);
      float lens=glint*white*smoothstep(.08,.9,litBand)*(1.-.77*outer);
      float annulus=smoothstep(.75,1.03,r)*(1.-smoothstep(1.16,1.9,r));
      float returnLight=mix(1.72,.07,farOrbit)*(1.-.53*distant)*(1.-.51*area)*(.29+.71*keyVis);
      rgb*=1.-white*(.47-.38*area)*(1.-litBand);
      rgb+=keyColor*strip*occlusion*lens*(.136+.211*annulus)*returnLight*(1.-.63*cover);
      // Light bouncing off the orbital rim has a warmer spectrum than sky.
      vec3 bounce=mix(fillColor,vec3(1.,.79,.66)*fillColor.g,.78);
      rgb+=bounce*(.01+.024*area)*distant*glint*(.74+.26*white);
      rgb+=area*glint*fillColor*(.017*(1.-farOrbit))*(1.-white);
      // Light entering from above also illuminates the lower iris.
      float arc=smoothstep(.04,.63,-d.y/6.5)*(1.-smoothstep(.81,1.17,r));
      rgb+=glint*arc*mix(fillColor,keyColor,.17)*(.007+.014*area)*(.38+.62*keyVis);
      // Keep the broad source off the recessed nasal wall. The illuminated
      // temporal edge picks up a warm return even with the iris off axis.
      float irisRim=1.-smoothstep(.49,1.12,abs(globe.x));
      float warmEnd=smoothstep(.18,.76,side*globe.x);
      float band=smoothstep(1.4,3.9,above)*smoothstep(.85,3.,below);
      float central=1.-smoothstep(.1,.6,abs(globe.x));
      float vault=white*area*(1.-farOrbit);
      rgb*=1.-vault*central*.51;
      rgb+=fillColor*white*band*farOrbit*area*.238;
      rgb+=bounce*glint*warmEnd*white*.181;
      rgb*=1.-farOrbit*(1.-area)*white*(1.-warmEnd)*.19;
      rgb+=bounce*white*(1.-farOrbit)*warmEnd*area*.86*smoothstep(.23,2.1,above);
      // The tear meniscus follows the lower lid in eye space. Filter
      // across a pixel on small faces so it doesn't become a dashed line.
      float pixel=clamp(fwidth(localEye.y-lid.y),.12,1.9);
      float meniscus=1.-smoothstep(-.05*pixel,.89+.89*pixel,below);
      vec3 film=mix(fillColor,vec3(1.,.57,.49)*fillColor.g,.79);
      vec3 rimLight=film*(.047+.023*area)*(.54+.46*irisRim);
      rgb=mix(rgb,rimLight,.77*meniscus*smoothstep(.13,1.4,above));
      // Warm tissue and the tear line take on some color from the
      // adjacent lids. The scleral corners receive more of this return.
      float tissue=smoothstep(.26,.75,white);
      rgb*=1.-area*.146*(1.-.67*arc)*(.6+.4*white);
      rgb+=farOrbit*(1.-area)*warmEnd*glint*bounce*white*.15;
      rgb*=mix(vec3(1.),vec3(1.13,.96,.80),1.15*(.43+.57*tissue));
      // Keep the compact source distinct from the wider iris return.
      if(section.z>0. && build<7.){
        float t=1.-sat(build-6.);
        rgb+=t*glint*(.044*white)*keyColor;
        // Reflection of two tall strip lights in the inspection view.
        vec2 a=abs(catchlight+vec2(.34,.32));
        vec2 b=abs(catchlight-vec2(3.27,-.32));
        float strip=(1.-smoothstep(.36-blur,.87+blur,a.x))*(1.-smoothstep(1.,1.94,a.y));
        strip+=(1.-smoothstep(.49-blur,.96+blur,b.x))*(1.-smoothstep(1.,1.89,b.y));
        rgb*=1.-.76*t*(1.-white);
        rgb+=t*glint*(.28*gleam+.43*strip)*vec3(.97,1.03,1.11);
      }
      float directEye=float(roomOn)*sat(build-6.)*(1.-incidentAmount);
      float deep=directEye*(1.-white);
      float shield=.77*area*(1.-smoothstep(.17,.68,gleam));
      rgb*=1.-deep*shield*(.38+.62*pupil);
      rgb+=deep*mix(fillColor,bounce,.65)*glint*(1.-area)*.016;
      rgb+=directEye*glint*white*keyColor*.018*area*(1.-farOrbit)*keyVis;
      // The lower lids reflect light up across the lower iris.
      // In a broad source the low glint sits inside a wider return,
      // while the bridge occludes part of the far sclera.
      float lowerBand=smoothstep(-.21,.52,-d.y/6.55)*(1.-smoothstep(.81,1.12,r));
      float innerSide=1.-smoothstep(.07,.87,side*globe.x);
      float reflectedLid=smoothstep(.17,1.53,above)*smoothstep(.13,.92,below)*lowerBand;
      vec3 irisLight=mix(fillColor,keyColor,.139)*vec3(1.21,.91,.83);
      rgb+=deep*reflectedLid*irisLight*(.014*area+.00023)*(1.-.96*pupil);
      float lean=directEye*white*glint*(.39+.61*litBand);
      rgb*=1.+lean*(1.-area)*(.211*(1.-farOrbit)-.04*farOrbit);
      rgb*=1.-lean*area*(1.-farOrbit)*(.44-.3*innerSide);
      rgb+=lean*area*farOrbit*innerSide*keyColor*.017;
      float eyeSky=deep*glint*area*min(1.,2.*gleam+.36*screen);
      rgb+=eyeSky*vec3(.033,.038,.043)*(.7*fillColor+.34*keyColor);
      rgb*=1.+directEye*(1.-area)*white*vec3(.005,.009,.114);
      float rollLid=1.-smoothstep(.14,.54,-d.y/6.55);
      rgb+=bounce*deep*area*.003*rollLid*glint;
      rgb*=1.-deep*(1.-area)*(.179-.045*farOrbit)*glint*(1.-gleam);
      rgb+=deep*glint*vec3(.018,.004,.002)*farOrbit*(1.-area)*warmEnd;
      // The edge of the iris is translucent. Light from the nearby
      // sclera enters the lower limbus and the tissue at the temporal
      // corner reflects a fraction of the orbital key.
      float crescent=smoothstep(.64,.97,r)*(1.-smoothstep(1.03,1.28,r));
      float limb=directEye*glint*crescent*(1.-.63*hood);
      rgb+=limb*(.003+.012*lowerBand)*(.27+.73*area)*vec3(1.,.74,.63)*(.86*fillColor+keyColor*.25);
      float temporal=warmEnd*directEye*glint;
      rgb+=temporal*(.01+.99*white)*(.66+.34*band)*bounce*(.60*area*(1.-farOrbit)+.32*farOrbit*(1.-area));
      rgb*=1.-lean*innerSide*(.23*area*(1.-farOrbit)+.12*(1.-area));
      rgb+=lowerBand*deep*glint*(1.-pupil)*vec3(.009,.005,.003)*area;
      rgb*=1.-deep*area*farOrbit*.27*(1.-gleam);
      // The return from the lower lid passes through the pigmented
      // outer iris. Keep the surface reflection and pupil distinct.
      float amber=smoothstep(.01,.12,iris.r-iris.b);
      float tint=deep*glint*(1.-pupil)*(1.-gleam);
      rgb*=1.-tint*mix(vec3(.046),vec3(.042,.194,.243),amber)*(1.-.64*area);
      rgb*=1.-tint*crescent*(.22+.31*farOrbit)*(1.-.63*area);
      // Warm return from the nose in shadow at the scleral corner.
      rgb+=lean*farOrbit*vec3(.012,.001,.0007)*(.74+.26*innerSide);
      // A smaller, cooler catchlight sits on the temporal facet.
      float point=1.-smoothstep(.26,1.03+blur,length(catchlight-vec2(.82,-.26)));
      rgb+=directEye*point*glint*area*vec3(.04,.043,.058);
      // When closing both margins block the light reaching the eye.
      vec2 opening=side>0.?lids[16].xy:lids[16].zw;
      float gap=opening.x-opening.y;
      // A small or partially screened source does not illuminate the
      // whole eye. Leave the corneal reflection above the iris pigment.
      float nearShade=1.-smoothstep(5.8,12.,gap);
      // The central orbit is less shaded than the flank under a side light.
      float sideOcclusion=smoothstep(.52,.93,length(sight));
      float keyView=-dot(v,turn[0])*clamp(2.*lateral,-1.,1.);
      float crossLight=smoothstep(-.04,.29,keyView)*(1.-.89*sideOcclusion);
      float skyLimit=directEye*mix(.104+.233*nearShade+.225*sideOcclusion,.043,area);
      // With the light across the bridge, reduce the fraction of
      // the globe lit by the key. Keep the reflection on the cornea.
      skyLimit+=directEye*(1.-area)*crossLight*.187;
      float irisScreen=1.-smoothstep(.12,.71,gleam);
      rgb*=1.-skyLimit*mix(.95*irisScreen,.62+.35*farOrbit,white);
      vec2 pane=catchlight-vec2(.63,.11);
      float footprint=.37+.8*blur*blur;
      float flash=exp(-dot(pane,pane)/footprint)*(.37/footprint);
      vec3 paneColor=mix(keyColor,vec3(keyColor.g),.76);
      rgb+=directEye*(1.-.89*area)*glint*flash*(1.-.91*farOrbit)*
          (.127+.096*nearShade)*paneColor*(1.-.71*white);
      vec3 eyeKey=l*turn;
      vec2 openFraction=eyelidLight(localEye,eyeKey,side,.33+.41*area);
      float beam=openFraction.x*openFraction.y*smoothstep(-.32,.45,eyeKey.z);
      // The curved sclera faces out of the orbital opening during a
      // lateral glance. Shade the diffuse return from the trailing side.
      // Let specular samples from the wet layer survive the attenuation.
      float gazeTurn=smoothstep(.24,.61,abs(sight.x));
      float yawTurn=smoothstep(.17,.54,abs(dot(v,turn[0])));
      float lateralView=gazeTurn*yawTurn;
      float blocked=(.076+.45*(1.-beam))*(1.-.89*area);
      float tilt=1.-smoothstep(-.47,.47,side*dot(v,turn[0]));
      // The nasal edge of the far eye is shielded by the bridge.
      // Keep a brighter reflected stripe on the exposed near globe.
      float rimGain=smoothstep(.15,.85,tilt);
      float sheen=smoothstep(mix(.099,.258,rimGain),mix(.231,.408,rimGain),
                             dot(rgb,vec3(.24,.65,.11)));
      float filmShare=max(sat(gleam*1.42),sheen);
      float shadowAmount=directEye*(1.-.98*filmShare);
      float trailing=mix(.671,.665,tilt)*white+.114+.082*(1.-beam);
      float occluded=mix(blocked*white,(1.-.78*area)*trailing,lateralView);
      rgb*=1.-shadowAmount*min(occluded,.943);
      // Reflect the narrow edge of the area light on the steeper
      // cornea. Locate the half-vector in the moving iris plane.
      vec2 facet=vec2(dot(bisector,right),dot(bisector,up));
      // Bound the foreshortening of the bulb and filter subpixel
      // reflections to avoid a streak at grazing incidence.
      vec2 slice=(d-3.15*facet)*vec2(.71,1.26);
      float footprintEye=.7+.43*blur*blur;
      float panel=exp(-dot(slice,slice)/footprintEye)*(.7/footprintEye);
      float exposed=glint*smoothstep(6.,11.,gap)*(1.-area);
      rgb+=deep*exposed*lateralView*(.003+.997*tilt*tilt)*paneColor*
          (.052+.049*lateralView)*panel*smoothstep(.07,.29,abs(gaze.x));
      // Even when the bridge blocks direct light, the visible flank
      // of the globe receives a soft return from the lower lid and cheek.
      // When looking across the key, the bridge cuts off some of
      // the reflected light. The open side can still see the sky.
      float bridgeShadow=smoothstep(.21,.61,keyView);
      float skyReturn=(1.-area)*((.054+.184*farOrbit)*(1.-.97*sideOcclusion)
                            +.394*sideOcclusion*tilt)*(1.-.76*bridgeShadow*farOrbit);
      float softReturn=area*(1.-farOrbit)*.28;
      float vaultLight=lean*band*(skyReturn*(1.-.93*crossLight)+softReturn);
      // A narrow, turned eye still sees a reflection on its outer
      // edge even when the frontal surface falls into shadow.
      vaultLight+=lean*band*(1.-area)*tilt*sideOcclusion*.073;
      // The visible edge of the sclera passes under the upper lid.
      rgb*=1.-lean*(1.-area)*farOrbit*crossLight*.15;
      rgb+=bounce*vaultLight;
      // At grazing angles, transmit less of the diffuse iris layer
      // through the cornea. Keep reflections from the key visible.
      float irisShade=.49*sideOcclusion+bridgeShadow*(.18+.063*farOrbit);
      rgb*=1.-deep*(1.-area)*irisShade*irisScreen;
      // Soft occlusion across the upper part of the globe. The bridge
      // shades the far eye even though both see a reflection of the room.
      float underLid=1.-smoothstep(.37,2.61+.31*pixel,above);
      float lidShade=underLid*(.24+.52*farOrbit+.21*sideOcclusion);
      float ambientCut=.247*area*(1.05-.27*farOrbit)*(1.-white);
      rgb*=1.-directEye*min(.89,lidShade+ambientCut)*(1.-.61*sat(gleam));
      // A large source returns through the exposed scleral crescent.
      // Blend a warm diffuse bounce into the outer lower lid and leave
      // the pupil and core of the catchlight sharply defined.
      float lensFill=band*white*(1.-farOrbit)*(1.95*area+.31*lateralView);
      rgb+=directEye*lensFill*vec3(1.12,1.,.89)*(.222*fillColor+.032*paneColor);
      float wetRim=(1.-smoothstep(.17,1.7,below))*smoothstep(.45,2.17,above);
      rgb+=directEye*wetRim*(.116+.884*white)*(.115*film+.021*keyColor);
      float diffuseHalo=(1.-smoothstep(.23,1.26,r))*glint*(1.-area);
      rgb+=directEye*diffuseHalo*(1.-.92*lateralView)*(.0056-.0055*area+.0009*farOrbit)*fillColor;
      // Reduce diffuse transmission only when the line of sight crosses
      // both the peripheral iris and the lid. Preserve the wet highlight.
      float coverIris=directEye*lateralView*(1.-white)*irisScreen;
      rgb*=1.-coverIris*(.048+.103*farOrbit);
      float edgeScreen=underLid*directEye*white*farOrbit;
      rgb*=1.-edgeScreen*(.18+.35*area);
      float honey=smoothstep(.38,.63,r)*(1.-smoothstep(.66,1.06,r));
      rgb+=directEye*(1.-lateralView)*glint*honey*vec3(1.4,.73,.43)*(.0043*fillColor+.0014*keyColor);
      // The horizontal rim of the source remains visible on the
      // steep cornea after the diffuse scleral return falls into shadow.
      float nearLimb=smoothstep(.39,.74,sin2)*(1.-area)*directEye*glint;
      float pupilLens=1.-smoothstep(.27,.94,r);
      // The window reflects off the cornea in front of the iris.
      // Keep the reflected patch broad across a foreshortened pupil.
      float eclipse=farOrbit*(1.-tilt);
      vec2 skew=d-vec2(.94*facet.x+sight.x*(.05+.98*eclipse),.08+facet.y*.75-1.32*eclipse);
      skew-=sight*(.56*dot(skew,sight));
      float slit=exp(-dot(skew*vec2(1.0,1.31),skew)/footprintEye)*.67/footprintEye;
      // The lid screens the exposed stroma. Keep the cheek's warm
      // return on the eyeball as it turns away from the direct light.
      float stroma=1.-smoothstep(.55,.96,r);
      rgb*=1.-nearLimb*stroma*(.29+.34*eclipse);
      rgb*=1.+nearLimb*vec3(.235,-.026,-.194)*(1.-.38*eclipse);
      rgb+=nearLimb*pupilLens*paneColor*(.0076+.0017*eclipse+(.121+.019*eclipse)*slit);
      rgb+=nearLimb*white*band*(.25*film+.016*paneColor)*(.31+.69*tilt);
      // Light scattered by the orbital margins is warmer than
      // the incident sky. The lower rim bounces some of it into
      // the shaded stroma. Keep the narrow glint above this layer.
      float diffuseEye=directEye*irisScreen;
      float neutralEye=dot(rgb,vec3(.21,.72,.07));
      float reflectBand=smoothstep(.037,.119,neutralEye);
      float underArch=(1.-lateralView)*mix(.27,.51,farOrbit);
      float blockSky=underArch*(1.-(.13+.76*farOrbit)*reflectBand);
      float blockLight=white*(1.-farOrbit)*mix(.14,.62,reflectBand)*(.71+.29*innerSide);
      float apertureShade=mix(blockSky,blockLight,area)*(.78+.22*(1.-openFraction.x));
      rgb*=1.-diffuseEye*apertureShade*vec3(.57,1.,1.24);
      rgb+=directEye*glint*vec3(.003,.00029,.00016)*(1.-pupil)*(.21+.15*area);

      // Side light enters through the temporal edge. Where the lower
      // eyelid screens the pupil it also reflects onto the adjacent rim.
      float templeView=(1.-farOrbit)*smoothstep(.12,.42,side*globe.x);
      float edgeLight=directEye*area*white*templeView*smoothstep(.1,2.,above);
      rgb+=edgeLight*(.036*paneColor+.047*bounce)*(.6+.4*glint);
      rgb*=1.-deep*area*farOrbit*.63*underLid;
      rgb+=deep*area*glint*vec3(.004,.00022,.00015)*honey;
      // The original photo supplies the angular extent of a source,
      // never an image of the reflection. Reproject it on the rotating
      // cornea, preserving the shadow cast by the upper and lower rims.
      // Temper the cyan return from the white of an eye under
      // photo lighting, preserving the wet cornea and inner limbus.
      float sourceShade=incidentAmount*white*irisScreen;
      rgb*=1.-sourceShade*(.043+.166*measured)*vec3(.76,1.,1.08);
      float ringCore=1.-smoothstep(hole+.05,hole+.34,r);
      rgb*=1.-measured*incidentAmount*ringCore*(1.-white)*.18*irisScreen;
      float personal=mix(measured,max(.28,measured),incidentAmount)*glint;
      float exposedRing=1.-smoothstep(.76,1.,r);
      float irisMask=exposedRing*smoothstep(hole-.03,hole+.13,r);
      float lightThrough=personal*irisMask*(.35+.65*incidentAmount);
      rgb+=lightThrough*iris*(.023+.21*spoke)*(.29+.81*lowerBand)*vec3(.89,1.07,.74);
      vec3 skyRay=normalize(mix(l,vec3(0.,.46,.91),.68));
      vec3 skyHalf=normalize(skyRay+v)*turn;
      vec2 skyOffset=q-5.3*axis-7.8*skyHalf.xy;
      vec2 boxHalf=vec2(1.97, .86)+min(.43,pupilFit.z)*vec2(1.63,.70);
      vec2 pixelHalf=clamp(.68*fwidth(skyOffset),vec2(.28),vec2(1.46));
      skyOffset.y+=.27+.065*skyOffset.x*skyOffset.x;
      vec2 paneCover=1.-smoothstep(boxHalf-1.42*pixelHalf,boxHalf+1.16*pixelHalf,abs(skyOffset));
      float centerBar=.06+.94*smoothstep(.4,.78+blur,abs(skyOffset.x));
      float glass=paneCover.x*paneCover.y*centerBar;
      vec3 skyTint=vec3(.93,1.,1.13);
      rgb+=personal*glass*skyTint*(.155+.019*pupilFit.z)*(.23+.77*incidentAmount);
      rgb*=.28+.72*smoothstep(.84,6.92,gap);
      if(quick&&mode!=2&&build>=1.86)alpha=1.-(curlCoverage?.7:1.)*(1.-smoothstep(.7,2.55,below))*smoothstep(.22,2.18,above);
    }
  #endif
  #ifdef PORTRAIT
    if(incidentAmount>0. && !clay){
      vec2 at=(R.xy*.2+vec2(18.5,25.5))/vec2(37.,45.);
      vec3 gain=(texture2D(incident,at).rgb*255.-128.)/117.;
      float surface=smoothstep(31.,59.,R.z)*smoothstep(.0,.81,coverage);
      float nosePeak=bridge*exp(-pow(abs(R.y+31.)*.091,2.));
      float film=.18*nosePeak+.078*bridge+.13*lips;
      rgb*=exp((gain-film)*incidentAmount*surface);
    }
    if(roomOn && hasGroom && !longLocks && !clay && incidentAmount<1.
       && cropEdge>0. && abs(R.x)>44. && R.y>-2. && R.y<88. && gray>.01) {
      // Some light penetrates a sparse silver cut and scatters back
      // through the underlying skin. Ease out in photographed light.
      float fade=smoothstep(44.,70.,abs(R.x))*smoothstep(-2.,23.,R.y)*(1.-smoothstep(58.,88.,R.y));
      float lit=sat(dot(baseNormal,l))*(.64+.36*keyVis);
      float spot=exp(-pow((abs(R.z-48.)*.038),2.));
      float weight=cropEdge*sat(build-6.)*fade*spot*smoothstep(.01,.075,gray)*(1.-incidentAmount);
      float keyGain=smoothstep(1.23,2.16,keyColor.g);
      vec3 diffuse=keyColor*(.21+.79*lit)+.38*fillColor;
      rgb+=weight*diffuse*vec3(1.4,.92,.63)*(.032+.125*keyGain)*(.85+1.35*grain);
      rgb*=1.+weight*vec3(.105,-.014,-.045);
      hairContact*=1.-.52*weight;
    }
    // Light travelling nearly parallel to the scalp has to pass
    // through a longer column of hair. Avoid a bright band of skin
    // inside the silhouetted curls when the head turns away.
    if(!clay && hasGroom && !longLocks && cropEdge>.01 && R.y>0. && abs(R.x)>37.) {
      float facing=sat(dot(baseNormal,v));
      float edge=1.-smoothstep(.08,.49,facing);
      float temple=smoothstep(37.,65.,abs(R.x))*smoothstep(.0,21.,R.y)
         *(1.-smoothstep(59.,86.,R.y))*smoothstep(11.,27.,R.z)*(1.-smoothstep(57.,83.,R.z));
      float weight=temple*cropEdge*groomFill*(1.-incidentAmount)*edge*(1.-ear);
      float flux=dot(rgb,vec3(.23,.65,.12));
      float ceiling=dot(fillColor*.185+keyColor*.041,vec3(.23,.65,.12));
      float attenuation=flux/(max(.02,ceiling)+flux);
      rgb*=1.-weight*attenuation;
    }
    if(hairContact>0.&&!clay) {
      vec3 shadow=dot(rgb,vec3(.299,.587,.114))*vec3(1.045,1.,.95);
      float dusk=roomOn?(1.-incidentAmount)*(1.-smoothstep(1.24,2.1,keyColor.g)):0.;
      rgb=mix(rgb,shadow,(.524-.47*dusk)*hairContact)*(1.-.143*hairContact);
      shine*=1.-.43*hairContact;
    }
  #endif
  #ifdef COIFFURE
    if(section.z>0. && !longHair && !clay && build<7.) {
      float scalp=curlWeight*(1.-sat(build-6.));
      float veil=smoothstep(19.,82.,R.y);
      float crossTone=clamp(1.37*(undercoat-.5)+1.18*(detailC-.5)+1.03*(detailA-.5),-.71,.82);
      vec3 light=(.065*fillColor+.039*keyColor+.032*rimColor);
      rgb*=1.+scalp*(.76*crossTone+.04-.28*veil);
      rgb+=light*scalp*max(0.,.29+.95*filamentResponse+.61*crossTone);
    }
    if(roomOn&&!longHair&&!clay){
      // In room light, modulate the existing radiance, keeping the key
      // and reflections in world space as the head turns underneath.
      float crown=smoothstep(38.,87.,R.y);
      float lock=filamentResponse-.19+.5*(detailC-.46);
      float topWeight=1.-smoothstep(32.,67.,abs(R.x));
      float strength=crown*sat(build-6.)*curlWeight*(.09+1.12*topWeight);
      float pocket=smoothstep(.21,.61,.52+curl+.53*(detailB-.5)-.29*(detailC-.5));
      float volume=curlWeight*sat(build-6.);
      float gap=volume*(1.-pocket);
      // Preserve the distribution of gray across the photographed
      // hairline. Suppress warm skin and the silhouette of the head.
      vec3 areaTint=textureLod(map,vUv,2.19).rgb;
      float neutral=areaTint.g-.79*max(0.,areaTint.r-areaTint.b);
      float confident=inside*smoothstep(.48,.9,viewSide)*smoothstep(.56,.9,measuredEdge);
      float streak=smoothstep(.071,.211,neutral);
      float pigment=volume*confident*smoothstep(34.,74.,R.y);
      rgb*=1.+pigment*(.96*streak-.19);
      // Dark curls occlude a pale, multiply scattering underlayer.
      // Let these curls cut into the reflected sky as well as the key.
      // A packet of curls is larger than one fiber. Filter its coverage
      // independently of the narrower specular response on each tip.
      // Over the frontal slope the tangent in depth is heavily
      // foreshortened. Include the view-plane directions to prevent the
      // elongated patch from suppressing all the compact ringlets.
      vec2 stamp = vec2(R.x + .11 * R.z, .95 * R.y - .23 * R.z)*1.39;
      float across=hairNoise(stamp*vec2(.528,.452));
      float packets=mix(hairNoise(fiber*vec2(.414,.256)),across,patchMix);
      // A hard threshold on the *filtered* pigment reintroduces sharp
      // edges in subpixel clumps. Increase the width of the coverage
      // transition when the small turns are no longer resolved.
      float pd=length(vec2(dFdx(R.x),dFdy(R.x)));
      float pv=length(vec2(dFdx(R.y),dFdy(R.y)));
      float broadKey=smoothstep(1.46,1.96,keyColor.g);
      float soft=smoothstep(.25+.03*broadKey,.86+.09*broadKey,max(pd,pv));
      float width=.234+.127*soft-broadKey*(.007+.027*soft);
      float density=smoothstep(.5-width,.5+width,packets-.24*curl+.25*(detailC-.49));
      vec3 ambient=fillColor*.017+.006*keyColor;
      vec3 diffused=rgb/(.50+2.63*rgb)+ambient;
      // Use the signed contrast of tilted helices to vary the dark
      // side of the bed. The filtered tile removes the polar streaks.
      float block=smoothstep(.41-.064*soft,.625+.064*soft,undercoat-.23*curl+.09*(detailB-.52));
      vec3 strandLight=diffused*(.084+.963*density+.88*block);
      // The pale tips return more of the oblique room light,
      // especially at the temples under a strong source.
      float silver=sat(.33*keyColor.g+.34*rimColor.g+.31*fillColor.g-.12);
      float tips=.061+.074*returnLobe+.17*glancing+.26*(1.-topWeight)*sat(keyColor.g-1.2);
      // A strong rim scatters from the outside of the coil packet.
      tips+=.21*topWeight*sat(rimColor.g-.48)*pocket;
      strandLight*=(.865+.93*glancing+.108*returnLobe)*(1.+silver*tips);
      // A large source scatters through the light tips at the side
      // of the head, filling the darkest pockets between small curls.
      float flank=(1.-topWeight)*smoothstep(1.24,2.14,keyColor.g);
      strandLight+=flank*(.022*keyColor+.014*fillColor)*(.98+.41*curl);
      rgb=mix(rgb,strandLight,.92*volume);
      rgb*=max(.29,1.+strength*(.09+.34*lock+.13*curl)-.45*gap);
      rgb+=volume*pocket*(.14+.86*filamentResponse)*(.034*fillColor+.016*keyColor)*(.44+.56*dot(n,l));
      // Closely overlapping locks at the top intercept more sky than
      // the side fade. The exposed layer over the temples receives
      // warmer scatter from skin and adjacent gray strands.
      float dome=smoothstep(35.,71.,R.y)*(1.-smoothstep(38.,66.,abs(R.x)));
      float flankFade=(1.-dome)*smoothstep(37.,68.,abs(R.x));
      float curlRim=volume*flankFade*smoothstep(4.,42.,R.y);
      vec3 skinReturn=vec3(1.,.845,.68)*(.28*fillColor+.074*keyColor);
      rgb+=curlRim*(skinReturn*(quick?.64:.47)-(quick?.295:.211)*rgb);
      rgb*=1.-volume*dome*((quick?.246:.17)+.086*(1.-pocket));
      // Under a bright key a larger fraction of the incident energy
      // passes through the gray layer and reaches its shaded roots.
      float transmit=smoothstep(1.16,1.93,keyColor.g)*volume;
      rgb+=transmit*(.019*keyColor+.028*fillColor)*(1.-.74*pocket+.32*flankFade);
      shine*=1.-volume*dome*.24;
      // A common curl shadow continues from the crown to the faded sides.
      float saltCurl=volume*(block-.49+.74*curl);
      rgb*=1.-volume*(.188*dome+.161*(1.-dome))+(.255+0.44*flankFade)*saltCurl;
       // Preserve dark pockets under the temple curls in strong side light.
      rgb*=1.-volume*flankFade*.059;
      rgb+=volume*dome*vec3(-.004,0.,.014);
      // A tightly curled canopy breaks up the reflected strip of sky.
      // Limit the return from adjacent coils on the frontal slope.
      float facingLocks=smoothstep(61.,92.,R.y)*smoothstep(-14.,26.,R.z);
      float covered=volume*facingLocks*(0.46+(1.-0.46)*dome);
      float coverLight=smoothstep(.078,.57,rgb.g);
      rgb*=1.-covered*(0.105+0.138*coverLight-.054*transmit-.134*filamentResponse*transmit);
      shine*=1.-.42*covered;
      // The exposed bend of a short silver curl reflects the room
      // above the forehead. Near the temples other curls obscure more
      // of the light. Keep this return on the fitted skull through turns.
      float overhang=smoothstep(47.,78.,R.y)*smoothstep(37.,68.,R.z);
      float arcFace=1.-smoothstep(17.,43.,abs(R.x));
      float pack=volume*overhang*(1.-incidentAmount);
      float exposed=pack*arcFace*(.19+.81*block)*(.37+.89*pocket);
      vec3 skyReturn=.047*fillColor+.042*keyColor+.028*rimColor;
      rgb+=exposed*skyReturn*(.88+.87*filamentResponse);
      // The unlit face of the bend picks up softer light from the
      // opposite wall. A strongly lit temple has less headroom.
      float facingKey=dot(turn*vec3(R.x*.024,0.,0.),l);
      float shade=smoothstep(-.12,.46,-facingKey);
      rgb+=skyReturn*pack*shade*arcFace*(.28+1.03*density)*(.65+.65*block);
      rgb*=1.+exposed*.34-.185*volume*flankFade*(1.-incidentAmount);
      // Limit the broad bright spot where the room and measured
      // source highlights overlap in a closely cropped haircut.
      float white=smoothstep(.108,.68,rgb.g);
      rgb*=1.-pack*.42*white;
      // A short mantle of gray tips is translucent at grazing angles.
      // Estimate its projected thickness with a radial scalp normal.
      vec3 radial=turn*normalize(R-vec3(0.,15.,-3.));
      float halo=(1.-smoothstep(.06,.51,dot(v,radial)))*volume*smoothstep(6.,50.,R.y);
      float open=smoothstep(-.51,.81,dot(radial,l));
      vec3 through=keyColor*(.03+.068*open)+.074*fillColor+.037*rimColor;
      float pickup=.6+1.27*filamentResponse+.72*(block-.5);
      // When the key is behind the head, light passing through
      // the cut is concentrated on the exposed side of the crown.
      float backlit=1.-smoothstep(.09,.61,dot(v,l));
      float cloud=volume*smoothstep(13.,67.,R.y)*backlit;
      float transmitKey=smoothstep(.31,.94,dot(radial,l));
      float shelter=1.-smoothstep(.14,.66,dot(radial,l));
      rgb*=(1.-.58*shelter*cloud);
      rgb+=cloud*transmitKey*pickup*(.129*keyColor+.044*fillColor);
      // Preserve fine crossings on oblique stretches of the cut, where
      // the depth of the exposed tip is less constrained by the photo.
      float sparkle=clamp(1.87*(undercoat-.50)+1.21*(across-.50)+.79*(detailA-.50),-.69,.85);
      float day=smoothstep(1.27,2.11,keyColor.g);
      float shallow=1.-smoothstep(.13,.61,dot(v,radial));
      float outer=volume*smoothstep(24.,77.,R.y);
      rgb*=max(.18,1.+outer*(.54*sparkle+.30*shallow*sparkle-.32*day*shallow));
      // Hair seen on a grazing surface can span several screen
      // pixels in depth for a single pixel across. Resolve the
      // exposed, tightly curved tips in two head-space projections.
      vec2 cut=vec2(.96*R.x+.28*R.z,.91*R.y-.4*R.z);
      vec2 templeCut=vec2(.86*R.z-.51*R.x,.93*R.y+.32*R.x);
      // The crossing filaments can be narrower than a pixel along the
      // far side. Integrate the returning half of each curl with its tip
      // through the mip chain before applying the directional highlight.
      float tipsFront=texture2D(curlMap,cut/63.,.47+.24*flankFade).g;
      float tipsTemple=texture2D(curlMap,templeCut/57.,.66).g;
      float twist=mix(tipsFront,tipsTemple,.26+.44*flankFade)-.502;
      float twine=outer*twist*(1.28+2.4*flankFade+2.24*shallow-day*flankFade*1.29);
      // Preserve the tighter light curls at the outer slope, but
      // spread the large-source reflection across neighboring fibers.
      float silverTop=outer*day;
      vec3 reflected=.034*fillColor+.099*keyColor+.014*rimColor;
      rgb=mix(rgb,reflected,silverTop*(.174+.19*flankFade));
      float rimScatter=volume*flankFade*(1.-day);
      rgb+=rimScatter*vec3(1.14,.75,.24)*(.012*keyColor+.015*fillColor);
      rgb*=mix(vec3(1.),vec3(.935,1.,1.103),silverTop*dome);
      float bank=volume*smoothstep(25.,62.,R.z)*smoothstep(33.,68.,R.y);
      float lockFace=bank*(1.-.46*flankFade);
      // Tightly curved hairs just above the forehead reflect a cool
      // strip of sky. Preserve the shadows in the folded roots.
      rgb+=lockFace*(.33+1.19*block+.46*filamentResponse)*
          vec3(.61,1.,1.53)*(.031*keyColor+.027*fillColor);
      float browLight=outer*dome*smoothstep(-11.,20.,R.z);
      rgb+=browLight*(.25+.56*density+.34*filamentResponse)*day*
          vec3(.62,1.,1.49)*(.014*keyColor+.018*fillColor);
      rgb*=clamp(1.+twine,.31,1.97);
      rgb+=halo*pickup*through*.048*(1.-day);
      shine*=1.-.58*shelter*cloud;
      alpha*=1.-halo*(.039-.076*(density-.5));
      // The silhouette crosses bundles of short helices. Thin the
      // backing layer between bundles, keeping the individual tips.
      // All three signals travel with the guide in the rest frame.
      float sideVeil=shallow*volume*flankFade*(1.-incidentAmount)
         *smoothstep(2.,28.,R.y)*(1.-smoothstep(49.,86.,R.y));
      float fiberGap=smoothstep(.18,.84,.65*packets+.35*detailC-.59*twist-.35*curl);
      // A coil backed by the bright side of the room scatters more
      // light into the dark spaces between its turns. Keep its projected
      // opacity independent of direct lighting.
      // At a side angle the hair extends past the edge of the skull.
      // Through the inner curls a long path of overlapping fibers blocks
      // the background. Keep only the exposed tips translucent.
      vec3 localEye=(cameraPosition-vec3(0.,-54.,2.))*turn;
      float nearSide=sign(R.x)*normalize(localEye).x;
      float dense=smoothstep(.09,.40,nearSide)*smoothstep(-.13,.11,dot(radial,v));
      float removed=sideVeil*(.079+.41*fiberGap);
      alpha*=1.-removed*(1.-dense);
      // Replace the lost transmission by diffuse return from the room.
      rgb+=removed*dense*(.072*fillColor+.056*keyColor+.022*rimColor)*(.51+.84*filamentResponse);
      float bounce=volume*flankFade*(1.-day)*(1.-incidentAmount)
         *smoothstep(15.,47.,R.y)*(1.-smoothstep(63.,97.,R.y));
      float exposedSide=smoothstep(-.18,.71,dot(radial,l));
      rgb*=1.-sideVeil*(.29+.27*fiberGap);
      rgb*=1.+bounce*(.42*exposedSide-.23+.51*sparkle);
      rgb+=bounce*exposedSide*keyColor*(.014+.078*density)*(.73+.51*block);
      // Dense short curls absorb the skylight further up the crown.
      // Resolve recesses from the same helix fields as the visible coat.
      float vault=volume*smoothstep(38.,83.,R.y)*(1.-smoothstep(24.,61.,abs(R.x)));
      float tipLayer=smoothstep(18.,62.,R.y)*volume;
      float outerEdge=smoothstep(32.,68.,abs(R.x));
      float opposite=1.-smoothstep(-.18,.34,sign(R.x)*dot(l,turn[0]));
      float edgePath=1.-smoothstep(.08,.66,dot(radial,v));
      float tuft=sat(.51+.76*twist+.54*(block-.5)+.67*(density-.5));
      // Distinguish adjoining groups of pale tips at the scale of a
      // few millimeters. Keep their pigment tied to the growth direction
      // when the camera moves. This signal survives the finer filtering.
      vec2 uLock=vec2(.24*arc+.065*R.y,.19*R.y-.062*arc);
      float coat=hairNoise(uLock);
      coat=mix(coat,hairNoise(vec2(.212*R.x-.11*R.z,.18*R.y+.136*R.z)),patchMix)-.5;
      float ridge=tipLayer*(.77+.61*soft);
      // A tightly curled side presents the short loops across the shaft
      // instead of long parallel highlights along the larger locks.
      float openSlope=smoothstep(.09,.43,nearSide)*(1.-day);
      float breakUp=tipLayer*(.36+.64*openSlope)*(1.-incidentAmount)*(1.-broadKey);
      rgb*=max(.26,1.+ridge*(1.41*coat+.31*(detailC-.5))*(1.-.94*breakUp));
      float trough=1.-smoothstep(.05,.46,rgb.g);
      rgb*=1.-vault*(.125+.049*day+.291*trough)*vec3(.94,1.,1.06);
      // Low-angle return through thin tips dies away as the camera
      // turns onto the denser coat. Leave the occluded side in shadow.
      float farSide=1.-smoothstep(-.175,.21,nearSide-.24*day);
      float wrap=tipLayer*outerEdge*opposite*(.103+.897*edgePath);
      float bounced=wrap*(.32+1.12*tuft)*(.85+.26*day)*(.079+3.42*farSide);
      rgb+=bounced*vec3(1.32,1.,.75)*(.092*rimColor+.107*fillColor+.044*keyColor);
      rgb*=max(.25,1.+tipLayer*outerEdge*opposite*((tuft-.5)*.84-.098*(1.-farSide)));
      // The exposed roots scatter warmer light from the forehead,
      // but lose that contribution as more of the cut lies in front.
      float slope=tipLayer*smoothstep(22.,44.,abs(R.x))*(1.-smoothstep(54.,75.,abs(R.x)));
      float litSide=1.-opposite;
      float cone=smoothstep(.10,.53,nearSide);
      rgb*=1.-slope*(litSide*(.08+.151*day)+opposite*cone*.235)*vec3(1.23,1.,.78);
      rgb*=1.+slope*opposite*farSide*(.17+.59*block);
      // The cool shadow of the overhanging curls extends onto the scalp.
      // On the side opposite the viewer the thinner outer layer picks
      // up a broader, warmer return from light through the tips.
      float cutShade=slope*opposite*cone*(1.-day);
      float reach=tipLayer*outerEdge*opposite*farSide;
      float shelf=reach*day*smoothstep(.12,.79,edgePath);
      float shelterShade=slope*litSide*(.44+.56*day)*(1.-farSide);
      rgb*=1.-cutShade*vec3(.41,.285,.154)*(1.-.52*tuft);
      rgb*=1.-shelterShade*vec3(.217,.151,.089);
      vec3 edgeTint=vec3(1.46,1.,.61)*(.087*fillColor+.049*keyColor+.04*rimColor);
      rgb+=shelf*edgeTint*(1.1+.41*tuft);
      // Back-scattered skylight is strongest on the exposed slope
      // facing away from the key. On the lit side a steep frontal
      // surface absorbs more light than the sparse, side-facing ends.
      float crestTurn=dot(l,turn[0])*normalize(localEye).x;
      float towardKey=smoothstep(.014,.245,crestTurn);
      float awayKey=smoothstep(.07,.316,-crestTurn);
      float forwardCurl=tipLayer*smoothstep(5.,31.,abs(R.x))*(1.-smoothstep(48.,73.,abs(R.x)))*smoothstep(-7.,39.,R.z);
      float outcrop=tipLayer*outerEdge*opposite*(1.-smoothstep(.38,.56,nearSide));
      float paleEdge=outcrop*(.06+1.15*day+.61*towardKey)*(.37+.77*edgePath);
      rgb+=paleEdge*vec3(1.42,1.,.68)*(.057*keyColor+.084*fillColor)*(.29+1.16*block);
      float rootReturn=awayKey*tipLayer*(1.-smoothstep(39.,66.,abs(R.x)));
      rgb+=rootReturn*(.008*keyColor+.011*rimColor)*(.14+1.66*block);
      rgb*=1.-litSide*forwardCurl*towardKey*vec3(.49,.35,.227);
      rgb*=max(.27,1.+tipLayer*awayKey*outerEdge*((block-.5)*.61+.91*coat));
      float rimGain=tipLayer*opposite*farSide*smoothstep(25.,49.,abs(R.x));
      rgb+=rimGain*towardKey*(.046*fillColor+.051*keyColor)*(.24+1.41*block);
      rgb*=1.-slope*awayKey*opposite*cone*vec3(.171,.115,.074);
      // Resolve the exposed bend against the local average of the same
      // fibers in a coarser mip. The two charts travel with the skull.
      vec2 lateralChart=vec2(.86*R.z-.51*abs(R.x), .85*R.y-.47*abs(R.x)+.18*R.z)/52.;
      vec2 upperChart=vec2(.88*R.x-.47*R.z,.86*R.y-.45*R.z-.23*R.x)/62.;
      float foldA=curlBandAt(lateralChart);
      float foldB=curlBandAt(upperChart);
      float folded=mix(foldB*0.88,foldA,.11+.68*outerEdge);
      // Avoid restoring contrast to a subpixel lock.
      float coverage=1.-.55*smoothstep(.65,2.56,max(pd,pv));
      float pinch=coverage*volume*smoothstep(4.,43.,R.y)*(.05+.86*openSlope)*(1.-incidentAmount)*(1.-broadKey);
      rgb*=clamp(1.+pinch*((4.48+3.09*outerEdge)*folded-.102*openSlope),.12,2.73);
      // Under a strong lateral source the crest shades its roots, while
      // reflected light from the scalp reaches the darker opposite fade.
      float scatterBed=broadKey*volume*(1.-incidentAmount);
      float recess=scatterBed*overhang*(1.-smoothstep(36.,65.,abs(R.x)));
      rgb*=1.-recess*(.087-.124*(block-.46));
      float wrapped=scatterBed*opposite*smoothstep(48.,74.,abs(R.x))*smoothstep(7.,41.,R.y);
      vec3 returnTone=vec3(1.27,.95,.68)*(.095*keyColor+.32*fillColor+.078*rimColor);
      rgb=mix(rgb,returnTone,wrapped*.248);
      float central=1.-smoothstep(5.,23.,abs(R.x+.071*R.z));
      float edgeBank=smoothstep(6.,18.,abs(R.x))*(1.-smoothstep(32.,53.,abs(R.x)));
      float fringe=tipLayer*smoothstep(23.,61.,R.z)*(1.-incidentAmount);
      float lift=fringe*edgeBank*(.18+1.38*day)*(.15+1.17*tuft);
      rgb+=lift*(.029*keyColor+.034*fillColor+.012*rimColor)*vec3(1.09,1.,.91);
      float softEdge=fringe*(1.-smoothstep(.27,.90,measuredEdge));
      // Close to the hairline cool glints are partly tinted by
      // transmission through roots above the forehead.
      rgb*=1.-fringe*central*day*.127;
      rgb*=1.+softEdge*vec3(.10,-.047,-.115);
      float packet=smoothstep(.14,.83,.51+.56*folded+.83*twist+.24*(block-.5));
      alpha*=1.-softEdge*(.18+.46*packet);
      rgb*=1.+fringe*day*central*(.41*folded+.29*twist);
      // The tips on either side of the thicker central lock admit
      // skylight. Scatter it across the exposed bends only.
      float splay=volume*(1.-incidentAmount)*smoothstep(43.,84.,R.y)*smoothstep(14.,58.,R.z);
      float fan=smoothstep(11.,23.,abs(R.x))*(1.-smoothstep(31.,48.,abs(R.x)));
      vec3 transmitted=mix(vec3(1.05,1.,.92),vec3(.82,1.,1.17),day);
      vec3 tipReturn=(keyColor*.094+fillColor*.064)*transmitted;
      float openLock=splay*fan*(.32+.68*day)*(.57+.43*block);
      rgb+=openLock*tipReturn;
      rgb*=1.+splay*central*(1.-day)*vec3(.056,.0,-.056);
      rgb*=1.+splay*coverage*central*(.51*folded+.19*twist);
      rgb=mix(rgb,tipReturn,splay*day*fan*.123);
      // A fuller crop can have the same tight texture as a close cut.
      // Keep its fitted volume. Only share the additional curl response.
      float coilsLit=max(volume,coilEvidence*smoothstep(.036,.11,gray)*sat(build-6.));
      float tangentDistance=abs(dot(radial,v));
      float tangentCoat=coilsLit*(1.-incidentAmount)*smoothstep(3.,41.,R.y);
      float wrapLayer=tangentCoat*(1.-smoothstep(.035,.204,tangentDistance));
      vec3 paleEnds=(.075*keyColor+.138*fillColor+.065*rimColor)*vec3(.98,1.,1.035);
      rgb=mix(rgb,paleEnds,wrapLayer*.34);
      // The bent fiber returns light over a narrower area than its
      // shadow. Use the difference of two mip levels, which vanishes
      // in the distance. The corona remains a diffuse mixture.
      float frontMat=smoothstep(.115,.42,tangentDistance);
      float detailWeight=tangentCoat*coverage*(.35+.65*frontMat);
      float resolved=smoothstep(.26,.79,coverage);
      float bend=clamp(folded*3.45,-.74,1.27);
      rgb*=max(.36,1.+detailWeight*resolved*bend);
      float tipEnergy=frontMat*tangentCoat*smoothstep(.15,.69,dot(v,l));
      rgb+=tipEnergy*(.018*keyColor+.019*fillColor)*(.48+1.44*max(.0,bend));
      // Relit silver tips. Scatter from the brighter side of a bend
      // and shade the adjacent turn with its own filtered curl field.
      float arcCover=tipLayer*(1.-incidentAmount)*smoothstep(-10.,56.,R.z);
      float scalpArcFace=1.-smoothstep(.09,.54,abs(normalize(localEye).x));
      float highKey=day+(1.-day)*.14*scalpArcFace;
      // At grazing angles the camera sees more of the shadowed
      // roots behind each small group of backlit tips.
      float bridge=smoothstep(.056,.32,tangentDistance);
      float bendLight=bridge*(1.-smoothstep(.48,.91,tangentDistance));
      float paleTip=arcCover*highKey*(.48+.52*topWeight)*
                    (1.+day*(1.96*bendLight-.93*(1.-bridge)));
      float rootShade=day*tangentCoat*(1.-bridge);
      // Subpixel tips mix with the surrounding shadow at the tangent.
      vec3 rimAverage=(.128*keyColor+.131*fillColor+.058*rimColor);
      rgb=mix(rgb,rimAverage,rootShade*0.61);
      rgb*=1.-rootShade*.497;
      float ridgeBand=arcCover*coverage*resolved;
      float scatterRoll=clamp(4.2*folded+1.44*twist+.46*(block-.5),-.92,1.22);
      float microSpark=(0.46+1.38*day*bridge)*ridgeBand*(.37+.63*frontMat)*(.58+.42*day);
      rgb*=max(.31,1.+microSpark*(scatterRoll-.026));
      rgb+=6.85*paleTip*(.033*keyColor+.026*fillColor)*(.13+.31*block+1.1*max(.0,scatterRoll));
      #ifdef CURL_VOLUME
        float nest=tangentCoat*resolved*(.091+.909*bridge);
        float turnLight=turnContrast(R,day)*mix(1.,0.71,tangentCoat);
        rgb=mix(rgb,vec3(.121,.127,.141)*(.69*keyColor+.61*fillColor),nest*0.115*day);
        float scattering=min(1.2,6.45*turnLight);
        // The silhouette also exposes the broader turns of neighboring
        // coils. Keep both scales anchored to the undeformed groom so
        // the highlights travel with the lock during a head turn.
        float visibleLoop=texture(turnsMap,R/43.0,.18).r-.502;
        float coatEdge=tangentCoat*(1.-smoothstep(.12,.49,tangentDistance));
        float loopLight=clamp((6.0+.81*day)*visibleLoop,-.85,1.65);
        rgb+=coatEdge*(.076*fillColor+.046*keyColor)*0.029*(1.+.51*loopLight);
        rgb*=max(.21,1.+coatEdge*loopLight);
        rgb*=max(.17,1.+nest*scattering*(.35+.65*day));
        rgb*=1.-0.083*nest*day*bridge;
      #endif



      if(day>0.){
        // On silver curls the narrow highlights from adjacent shafts
        // overlap within a pixel. Attenuate the concentrated return and
        // scatter part of it into the surrounding, darker bends.
        float glancingCoat=tangentCoat*smoothstep(20.,71.,R.y)*day;
        float peakEnergy=max(.0,dot(rgb+shine,vec3(.23,.65,.12))-.075);
        float silverGrouped=peakEnergy/(.325+peakEnergy);
        // The thick centre shadows itself. Reduce that occlusion
        // where the visible mass falls away at the sides of the head.
        float curlMass=1.-smoothstep(13.,52.,abs(R.x));
        // At the outer rim several shallow shafts contribute together.
        float acrossCoat=mix(.15,1.,max(curlMass,.74*(1.-bridge)));
        float throughSilver=1.-.994*glancingCoat*silverGrouped*acrossCoat;
        throughSilver*=1.-.36*(1.-bridge)*glancingCoat*silverGrouped;
        rgb=rgb*throughSilver+0.168*glancingCoat*vec3(1.06,1.,.91)*(.14*keyColor+.34*fillColor);
        shine*=throughSilver;

        #ifdef CURL_VOLUME
          // Retain only contrast resolved at the current scale. Use the
          // same object-space 3D field and mip chain through every pose.
          float curlBand=turnLight+.502-texture(turnsMap,R/27.,1.51).r;
          float curlSplit=clamp(9.17*curlBand,-.75,.93);
          float coupling=glancingCoat*resolved*(.16+.84*bridge);
          // Light reaching a shaded bend is proportional to its
          // pigment. Roll off the boost on exposed ends and highlights.
          float bendExposure=dot(rgb+shine,vec3(.23,.65,.12));
          float shaded=1.-smoothstep(.15,.91,bendExposure);
          // The thicker central lock returns more scattered light
          // through its dark bends. Preserve the roll-off on bright ends.
          float shadeLift=0.3*curlMass*(1.-smoothstep(.1,.41,bendExposure));
          float curveGain=(.405+shadeLift)*shaded*glancingCoat*(.48+.52*bridge);
          // Limit broad highlights before the fine light split.
          float glare=smoothstep(.143,.65,bendExposure);
          float centralBounce=.125*curlMass*bridge;
          rgb*=1.+curveGain+glancingCoat*(centralBounce-.234*glare);
          float bendReturn=clamp(scatterRoll,-.51,.68);
          rgb*=max(.23,1.+0.84*coupling*(curlSplit+0.13*bendReturn));
        #endif
      }
      #ifdef CURL_VOLUME
        float brush=tangentCoat*smoothstep(62.,95.,R.y)
          *(1.-smoothstep(36.,65.,abs(R.x)))*(1.-day);
        // Scatter the large curl highlight over its neighboring tips
        // but keep separation at the scale of the individual fiber.
        float valueCoat=dot(rgb+shine,vec3(.23,.65,.12));
        float peaks=1.-(brush+day*tangentCoat*0.32*smoothstep(55.,95.,R.y))*0.57*smoothstep(.115,.56,valueCoat);
        // Surface scatter from a short, gray cut has a cooler cast
        // than the skin seen between the roots.
        rgb*=peaks*mix(vec3(1.),vec3(.975,.97,1.068),tangentCoat);
        shine*=peaks;
        vec3 silverDiffused=(.22*keyColor+.23*fillColor+.099*rimColor)*vec3(1.05,.98,1.14);
        rgb+=silverDiffused*brush*0.012*(1.-smoothstep(.04,.32,valueCoat));
        // Broader loops redistribute light along the bend. Restore
        // the smaller, filtered ridges only where they are resolved.
        float localFold=clamp(7.2*folded,-.82,1.04);
        float largeLoop=clamp(6.2*visibleLoop,-.71,1.21);
        float splitPair=0.19*largeLoop+0.9*localFold;
        float aboveBrow=smoothstep(14.,61.,R.z);
        float exposedFront=tangentCoat*aboveBrow*smoothstep(54.,96.,R.y);
        float sideLock=tangentCoat*smoothstep(31.,49.0,abs(R.x));
        float energy=brush*aboveBrow*0.046+day*exposedFront*0.054;
        rgb+=silverDiffused*energy*vec3(.98,.98,1.13);
        float turning=brush*aboveBrow*1.38+sideLock*0.52+day*exposedFront*1.14;
        rgb*=max(.2,1.+turning*resolved*splitPair);
        // Changes in the density of neighbouring tufts break up
        // the frontal strip of sky reflection on a short cut.
        float overhangScatter=clamp(4.8*turnLight,-.8,1.22);
        float frontalCoil=brush*smoothstep(23.,73.,R.z);
        rgb+=silverDiffused*(day*sideLock*0.043+frontalCoil*0.003);
        // Direct illumination reaches the upper bend of the curl.
        // The neighbouring filaments shadow the base.
        float bendBank=smoothstep(.11,.5,tangentDistance)*smoothstep(42.,88.,R.y);
        float lightRise=day*0.071*tangentCoat;
        rgb+=silverDiffused*lightRise*bendBank;
        rgb*=max(.23,1.+brush*(0.96*overhangScatter*resolved-0.055*(1.-aboveBrow)));
        // The high, close-packed center absorbs more of the sky than
        // the exposed tips of the lateral banks. Taper to the temples
        // and let the overhang catch a small amount of scattered light.
        float shortSlope=smoothstep(16.0,42.0,abs(R.x));
        float upperCoat=tangentCoat*smoothstep(37.,85.,R.y);
        float capAbsorb=upperCoat*(1.-shortSlope)
          *(1.-smoothstep(.2,.51,tangentDistance))
          *mix(0.0,1.,day);
        float flankLight=upperCoat*shortSlope*(1.-smoothstep(56.,78.,abs(R.x)));
        float partReturn=flankLight*mix(0.08,1.,day)*(1.-smoothstep(.067,.28,valueCoat));
        rgb*=1.-0.65*capAbsorb;
        shine*=1.-0.65*capAbsorb;
        // Give back the contrast between exposed bends and occluded
        // roots as the side curls pick up light. Gate by projected width.
        float crestSlope=resolved*(localFold);
        float crownLift=0.76*crestSlope;
        rgb+=silverDiffused*0.15*partReturn*max(.10,1.+crownLift);
        rgb*=max(.46,1.+0.15*crownLift*upperCoat*day);
        float sheltered=brush*aboveBrow*(1.-smoothstep(.09,.31,valueCoat));
        rgb+=silverDiffused*0.017*sheltered*smoothstep(.18,.46,tangentDistance);
        // Light entering the upper sides diffuses inward from the
        // neighboring bends. Modulate the return with the broader turn,
        // keeping the dark interval between two packets of curls.
        float farBank=smoothstep(13.,39.,abs(R.x))*(1.-smoothstep(51.,76.,abs(R.x)));
        float sectionDepth=1.-smoothstep(.21,.82,tangentDistance);
        float highBank=tangentCoat*smoothstep(52.,94.,R.y);
        // Wider horizontal packets follow the sweep of the frontal hair.
        // They have a separate footprint from the tips. The taper leaves
        // lateral curls free to follow the temple chart.
        vec2 sweepUV=vec2(R.x*0.63-.13*R.z,0.88*R.y+(-0.04)*R.x-0.75*R.z)/223.0;
        vec2 sx=dFdx(sweepUV),sy=dFdy(sweepUV);
        float chartScale=float(textureSize(curlMap,0).x);
        float chartWidth=max(1.,chartScale*sqrt(.5*(dot(sx,sx)+dot(sy,sy))));
        float chartLevel=log2(chartWidth)+1.29;
        float swept=textureLod(curlMap,sweepUV,chartLevel).g-.5;
        float lowerTurn=textureLod(curlMap,sweepUV,chartLevel+1.7).g-.5;
        float curlRise=clamp(5.*swept-3.1*lowerTurn,-1.,1.);
        float splitArc=highBank*(1.-smoothstep(38.,65.,abs(R.x)));
        float bedExposure=highBank*farBank*mix(0.048,0.129,day);
        float bent=clamp(5.4*visibleLoop+2.3*folded,-.8,1.2);
        float openTip=.36+.64*smoothstep(.1,.52,tangentDistance);
        float crevice=highBank*(1.-farBank)*(1.-smoothstep(24.,62.,abs(R.x)));
        float closing=crevice*sectionDepth*mix(0.067,0.12,day);
        rgb*=1.-closing;
        shine*=1.-closing;
        // Preserve dark pockets between the illuminated locks.
        // Let the returning light travel through the exposed tips,
        // with a second, coarser shoulder for groups of neighboring turns.
        float localValue=dot(rgb+shine,vec3(.23,.65,.12));
        float coatLobe=smoothstep(.018,.26,localValue);
        float slopeReturn=mix(1.,.09+1.87*coatLobe,0.63);
        float shoulderLift=clamp(5.8*visibleLoop+1.8*turnLight,-.8,1.);
        float hollowBank=farBank*highBank*(1.-coatLobe);
        rgb*=1.+0.14*highBank*shoulderLift*(.3+.7*day);
        rgb*=1.-0.038*hollowBank*(.34+.66*sectionDepth);
        rgb*=1.+0.02*farBank*highBank*vec3(.96,.26,-.32)*day;
        rgb+=silverDiffused*bedExposure*(.52+.48*sectionDepth)*openTip*(1.+0.63*bent)*slopeReturn;
        rgb+=silverDiffused*highBank*day*0.055*farBank*coatLobe*(.7+.6*shoulderLift);
        float bankPath=highBank*sectionDepth*farBank*(1.-day)*(0.114);
        rgb+=silverDiffused*bankPath*smoothstep(.11,.52,dot(l,radial))*(.58+.62*bent);
        // The inner wall of a bent bundle screens the sky. As the head
        // rotates, the viewer can see the light on its opposite lip.
        float angledView=normalize(localEye).x;
        float acrossSweep=smoothstep(-.4,.44,angledView);
        float sweepArcFace=splitArc*(.72+.28*frontMat);
        float gainArc=mix(0.63*(.5+.83*acrossSweep),0.73,day);
        float returned=1.+gainArc*curlRise;
        float arcScale=mix(1.,returned,sweepArcFace);
        // Couple clump density to the uploaded hair. The lowest mip
        // is only a pigment reference, not an irradiance estimate.
        vec3 basePlate=textureLod(map,vUv,3.31).rgb;
        float baseSilver=basePlate.g-.8*max(0.,basePlate.r-basePlate.b);
        float tipSilver=low.g-.8*max(0.,low.r-low.b);
        float tintOffset=clamp((tipSilver-baseSilver)/(.081+abs(baseSilver)),-.52,.65);
        float lightPool=smoothstep(.081,.169,tipSilver)-.32;
        float supportMask=smoothstep(.35,.78,viewSide)*inside*smoothstep(.45,.86,measuredEdge)*smoothstep(.36,.79,m);
        float reflectPath=supportMask*splitArc*mix(1.,0.31,day);
        float silverGrade=clamp(0.63*tintOffset+0.07*lightPool,-.63,.92);
        arcScale*=max(.25,1.+silverGrade*reflectPath);
        vec3 lobeTint=mix(vec3(1.04,.995,.98),vec3(.98,1.04,1.15),day);
        float lobePower=1.+(1.-day)*0.22*(2.*acrossSweep-1.16)+day*.038;
        // Attenuate light between the outer lip and the upper crest.
        // The falloff follows the scalp through the turn. As the viewer
        // passes the ridge the hidden band contracts to a narrow line.
        float subCrest=R.z-.0031*R.x*R.x+5.5*curlRise;
        float innerCurl=smoothstep(42.,61.,subCrest)*(1.-smoothstep(66.,80.,subCrest));
        float peakCurl=smoothstep(4.,29.,subCrest)*(1.-smoothstep(35.,56.,subCrest));
        float crossCut=0.35*splitArc*mix(.56+.87*acrossSweep,.64,day);
        float doubleBend=1.+crossCut*(peakCurl-.64*innerCurl);
        vec3 distributed=doubleBend*arcScale*mix(vec3(1.),lobePower*lobeTint,splitArc);
        rgb*=distributed;
        shine*=distributed;
      #endif
      rgb=max(rgb,vec3(0.));
    }
    if(incidentAmount>0. && !clay){
      // Recover bounded local contrast where the observed strands are
      // inside the hair matte. Fade the effect near the edges.
      float front=smoothstep(.18,.72,viewSide);
      float trust=front*smoothstep(.54,.93,m)*inside*incidentAmount;
      vec3 fine=texture2D(map,vUv).rgb*pigmentScale;
      vec3 tone=textureLod(map,vUv,3.6).rgb*pigmentScale;
      vec3 vLum=vec3(.25,.63,.12);
      float luma=dot(fine,vLum);
      float mid=dot(tone,vLum);
      float delta=clamp((luma-mid)/(.055+mid),-.68,1.2);
      float accent=longHair?.67:1.61;
      rgb*=exp(delta*trust*accent);
      float keyFacing=smoothstep(-.2,.82,dot(l,n));
      float edgeEnergy=smoothstep(31.,72.,abs(R.x));
      float lightEnds=smoothstep(.095,.36,mid);
      float gain=(.21+.64*keyFacing)*lightEnds*edgeEnergy;
      if(longHair){
        float bounce=smoothstep(.19,.48,mid);
        rgb*=1.+trust*(gain*1.18-.46+.41*bounce);
        // The oriented locks return a broad reflection. In the fitted
        // light carry the local change in pigment through that highlight.
        float densityLine=smoothstep(.12,.52,viewSide)*inside*smoothstep(.57,.90,m)*incidentAmount;
        float cap=smoothstep(55.,87.,R.y);
        float ends=smoothstep(38.,126.,-R.y);
        float softSection=(1.-cap)*ends;
        vec3 localColor=pow(max(fine,vec3(.008)),vec3(2.2))*tint;
        vec3 guided=localColor*(.82+.43*keyFacing);
        float localWeight=densityLine*(.42+.29*softSection);
        rgb=mix(rgb,guided,localWeight);
        rgb*=1.-incidentAmount*softSection*(.16+.13*front);
        // Use the fitted key as a confidence weight for measured
        // contrast. The highlight from the current light stays separate.
        float crown=smoothstep(23.,74.,R.y);
        float knownEdge=smoothstep(.03,.43,viewSide)*inside*smoothstep(.4,.87,m)*incidentAmount;
        float colorBand=clamp(log((.058+luma)/(.058+dot(pow(baseHair,vec3(.455)),vLum))),-.91,1.47);
        float scale=knownEdge*(.2+.8*crown);
        rgb*=exp(scale*(.92*colorBand-.42));
        vec3 litHair=localColor*(.7+.51*keyFacing);
        rgb=mix(rgb,litHair,scale*.4);
      }else{
        float strandHint=smoothstep(.07,.48,curl+.2*(detailB-.5));
        float pigment=smoothstep(.135,.4,luma);
        float surface=incidentAmount*inside*smoothstep(.41,.83,m)*smoothstep(.05,.54,viewSide);
        float hot=surface*pow(pigment,1.63);
        float density=(1.-.69*combed)*(.98+.26*edgeEnergy);
        float deep=smoothstep(.06,.124,gray)*(1.-shortness);
        float fringe=deep*smoothstep(.34,.77,viewSide)*(1.-combed);
        rgb*=1.-.38*incidentAmount*fringe*(1.-.61*surface);
        rgb*=1.-.22*deep*surface*(1.-edgeEnergy);
        rgb*=max(.14,1.+trust*(gain+.87*(strandHint-.32))-.19*surface*density);
        rgb+=density*hot*(fillColor*.087+keyColor*.059)*(.54+.76*keyFacing);
        rgb+=surface*(.5+edgeEnergy)*(.35+strandHint)*(.18+keyFacing)*smoothstep(.08,.3,mid)*(keyColor*.012+fillColor*.032);

        rgb+=incidentAmount*(keyColor*.012+fillColor*.027)*strandHint*
             (.47+1.12*keyFacing)*(.56+.59*edgeEnergy);
        float baseCoil=incidentAmount*curlWeight*smoothstep(-3.,33.,R.y);
        float grain=clamp(.87*delta*trust+.65*(filamentResponse-.31),-.6,.67);
        rgb*=max(.16,1.+baseCoil*(1.18*grain-0.265-0.31*edgeEnergy));
        // At the fitted light angle use the measured diffuse floor
        // for the cropped undercoat, retaining the simulated highlights.
        // Masked-out skin or background should not whiten the side fade.
        float measuredTone=smoothstep(.105,.39,mid);
        float shortTips=baseCoil*(1.-combed);
        float reflectance=.236+.094*edgeEnergy+.36*measuredTone*trust;
        rgb*=mix(1.,reflectance,shortTips);
        float glint=clamp(.58*delta*surface+.68*(filamentResponse-.22),-.35,.75);
        rgb*=1.+shortTips*glint;
        vec3 localFiber=pow(max(fine,vec3(.004)),vec3(2.2))*tint;
        rgb=mix(rgb,localFiber*(.77+.38*keyFacing),.43*trust*shortTips);
        // Preserve dark centers in taller ringlets where the measured
        // microcontrast survives the source projection. Near the roots,
        // hair intercepts diffuse light reflected from the skin.
        float closeCoil=deep*incidentAmount*(1.-combed);
        float shaftTone=clamp(.92*delta*surface+.85*(filamentResponse-.36),-.53,.77);
        float tintSide=.52+.48*edgeEnergy;
        rgb*=1.+closeCoil*(.94*shaftTone-.105+.066*edgeEnergy);
        rgb*=mix(vec3(1.),vec3(1.146,.99,.762),closeCoil*tintSide);
      }
    }
    if(!clay && !longHair && gray>.01 && dot(silverBank,vec2(1.))>.001){
      // Interpolate between the photographed silver banks over the
      // GNM temples and use the current illumination for each lock.
      float sideGray=mix(silverBank.x,silverBank.y,smoothstep(-15.,15.,R.x));
      float fadeBank=smoothstep(39.,65.,abs(R.x))*(1.-smoothstep(45.,103.,R.y));
      float bank=smoothstep(.016,.1,gray)*sideGray*fadeBank*smoothstep(-8.,21.,R.y);
      float ridgeReturn=clamp(.83+1.72*(undercoat-.48)+.91*(filamentResponse-.30),.23,2.);
      float strandVis=sat(dot(n,l))*(.66+.34*keyVis);
      vec3 paleFlux=.076*fillColor+.058*keyColor*(.34+.85*strandVis)+.02*rimColor;
      float softFront=coilEvidence*smoothstep(48.,85.,R.y)*(1.-fadeBank);
      float crestGain=softFront*smoothstep(.06,.15,gray)*max(silverBank.x,silverBank.y);
      rgb+=1.38*paleFlux*(bank+.102*crestGain)*ridgeReturn;
    }
    #ifdef OPEN_CURL
    if(!clay && build>6.){
      // Reproject the final, fitted hair surface into the source camera.
      // Its original UVs precede the adjustments for height and scalp fit.
      vec3 p0=hairProject*(R*.01)+vec3(hairOrigin,1.);
      vec2 t0=p0.xy/max(.1,p0.z);
      vec2 border=min(1.-t0,t0);
      float support=smoothstep(.003,.02,min(border.x,border.y));
      float confidence=smoothstep(.36,.85,textureLod(matte,t0,1.1).r);
      float cover=support*confidence*turnGain*sat(build-6.)*smoothstep(.06,.51,viewSide);
      // A high-pass reflectance estimate follows the undeformed hair
      // under a moving key. Bound it at the occluding profile.
      vec3 measured=texture2D(map,t0,-0.46).rgb;
      vec3 base=textureLod(map,t0,3.2).rgb;
      vec3 band=texture2D(map,t0,1.08).rgb;
      vec3 luma=vec3(.25,.63,.12);
      float floorTone=dot(base,luma);
      float detail=clamp(log((.064+dot(measured,luma))/(.064+floorTone)),-.85,.94);
      float facing=smoothstep(.13,.71,dot(n,v));
      // Estimate the difference in pigment within a small neighborhood.
      // A broad filter removes the photographed illumination and prevents
      // a reflection from following the head through a light change.
      float local=dot(textureLod(map,t0,5.68).rgb,luma);
      float midrange=clamp(log((.058+floorTone)/(.058+local)),-.48,.52);
      float zone=smoothstep(.38,.82,viewSide)*cover;
      float adaptation=1.13*zone*midrange;
      float lift=exp(adaptation+2.04*detail*cover*facing);
      float direct=smoothstep(-.43,.77,dot(n,l));
      float pale=zone*smoothstep(.048,.18,gray);
      float light=clamp(detail*1.9+midrange,-.54,.68);
      vec3 skylight=pale*(.09*fillColor+.056*keyColor*direct);
      rgb*=mix(lift*(1.-0.37*pale),1.,incidentAmount);
      rgb+=skylight*max(0.,light)*0.76*(1.-incidentAmount);
      // At the inferred light retain the fine pigment and let relief,
      // specularity and the local irradiance respond independently.
      float exposure=0.84+0.23*sat(dot(n,l));
      vec3 albedo=max(vec3(.004),base+clamp(measured-band,vec3(-.15),vec3(.15))*0.82+(measured-base)*1.18);
      vec3 tone=pow(albedo,vec3(2.2))*exposure;
      rgb=mix(rgb,tone,cover*incidentAmount*0.957);
    }
    #endif
  #endif
  #ifdef WISP
    #ifdef OPEN_CURL
    if(!clay && build>6. && incidentAmount>0.){
      vec3 ph=hairProject*(R*.01)+vec3(hairOrigin,1.);
      vec2 t=ph.xy/max(.1,ph.z);
      vec2 crop=min(t,1.-t);
      float ok=smoothstep(.003,.019,min(crop.x,crop.y))*smoothstep(.37,.88,textureLod(fiberMask,t,1.3).r);
      float measured=ok*turnGain*smoothstep(-2.,44.,R.z)*incidentAmount*sat(build-6.);
      vec3 pigment=pow(max(textureLod(map,t,.69).rgb,vec3(.006)),vec3(2.2));
      rgb=mix(rgb,pigment*(.87+.31*sat(dot(n,l))),0.67*measured);
    }
    #endif
    if(!longHair && roomOn && !clay && shortness>0. && gray>.02 && combed<1. && hairOrigin.x>=0.){
      vec3 q=hairProject*(R*.01)+vec3(hairOrigin,1.);
      vec2 t=q.xy/max(.1,q.z);
      vec3 source=textureLod(map,t,2.3).rgb;
      float neutral=source.g-.8*max(0.,source.r-source.b);
      float confident=smoothstep(.57,.9,textureLod(fiberMask,t,2.15).r)*smoothstep(8.,44.,R.z);
      float value=smoothstep(.02,.086,gray)*shortness*(1.-combed)*sat(build-6.);
      float crest=smoothstep(31.,81.,R.y);
      float streak=smoothstep(.08,.218,neutral);
      float edge=crest*smoothstep(16.,60.,R.z)*(1.-confident);
      float grazing=.2+.8*vUv.y;
      // When the full bundle is visible, neighboring filaments occlude
      // much of the skylight. Attenuate their combined opacity, too.
      float resolved=quick?0.:1.;
      float tips=value*edge;
      // At full density multiple curves overlap the surface directly
      // behind the leading edge. Limit their combined extinction and
      // diffuse light into the shaded area between them.
      float bed=resolved*value*crest*smoothstep(15.,48.,R.z)*confident;
      alpha*=1.-resolved*tips*.52-.33*bed;
      rgb*=1.-resolved*tips*.18;
      shine*=1.-resolved*tips*.26;
      // Diffuse skylight reaches the pale fibers protruding from the
      // contour. Keep their roots cooler than the exposed scalp.
      rgb+=tips*(1.-.95*resolved)*(.07*fillColor+.026*keyColor)*vec3(.74,.94,1.16);
      rgb*=1.+value*(confident*crest*(1.08*streak-.24)-.36+.28*grazing*edge);
      rgb+=tips*(1.-.87*resolved)*grazing*(.04*fillColor+.053*keyColor+.024*rimColor);
      rgb+=bed*(.026*keyColor+.04*fillColor)*(.45+.55*grazing);
      // The apparent density of the coils increases at grazing angles.
      // Limit extinction there and let isolated silver tips catch light.
      float temples=smoothstep(44.,66.,abs(R.x))*smoothstep(-4.,12.,R.y)*(1.-smoothstep(67.,94.,R.y));
      float side=value*temples*smoothstep(7.,37.,R.z)*(1.-incidentAmount);
      float shallow=1.-smoothstep(.01,.61,dot(n,v));
      float exposed=smoothstep(-.04,.83,dot(n,l));
      float keyWeight=smoothstep(1.22,2.07,keyColor.g);
      float glints=smoothstep(.42,1.4,vUv.y);
      float litEdge=value*(1.-smoothstep(1.33,2.04,keyColor.g))*(1.-smoothstep(-.01,.54,dot(n,v)))*smoothstep(19.,64.,R.y);
      rgb+=litEdge*(.14+.57*glints+.63*silver)*(.037*keyColor+.09*fillColor+.027*rimColor);
      alpha*=1.-.13*litEdge;
      float backlit=1.-smoothstep(.09,.61,dot(v,l));
      float cloud=value*smoothstep(13.,67.,R.y)*backlit;
      rgb*=1.-cloud*.46*(1.-smoothstep(.14,.66,dot(n,l)));
      rgb+=cloud*smoothstep(.31,.94,dot(n,l))*(.38+glints+silver)*(.104*keyColor+.094*fillColor);
      alpha*=1.-side*(.91*shallow+.09*resolved);
      rgb*=max(.24,1.+1.55*side*(glints-.48));
      rgb+=side*silver*(.22+.78*exposed)*(glints+.14)*(.43*fillColor+.174*keyColor*keyWeight);
      // The raised turns scatter more than the shaded roots.
      float topLight=value*crest*smoothstep(26.,54.,R.z)*(1.-smoothstep(38.,63.,abs(R.x)));
      float glow=topLight*(.03+.97*silver)*(.24+.76*glints);
      // Interleaved helices shade the facing silver threads. Light from
      // the sky mainly escapes through the crown and the outer banks.
      float frontal=topLight*(1.-incidentAmount)*smoothstep(35.,70.,R.z);
      float rootBand=1.-smoothstep(4.,26.,abs(R.x+.064*R.z));
      float overlap=frontal*rootBand*(.28+.72*keyWeight);
      rgb+=glow*(.56+.65*keyWeight)*(.202*keyColor+.357*fillColor)*vec3(.82,1.,1.32);
      rgb*=1.-0.61*overlap*(.52+.48*silver);
      shine*=1.-.75*overlap;
      // Strongly lit crossing fibers retain fine dark breaks between
      // silver tips. Give each helix its own persistent tint.
      rgb*=1.+frontal*keyWeight*(.61*(glints-.5)-.06);
      alpha*=1.-frontal*(1.-confident)*(.37-.21*glints);
      // A sparse root transmits some of the color of the skin below it.
      // Under a strong key, scatter a little of the incoming light back
      // through the curl. Keep this effect outside the observed photo.
      // A fractional white highlight should not turn the entire curl
      // gray. Use a persistent contrast across fibers in the same lock.
      float clumpShade=frontal*(.045+.955*rootBand);
      float shimmer=(.38+.62*glints)*(.48+.52*silver);
      float layer=clamp(1.+1.62*(shimmer-.61),.18,1.42);
      rgb*=mix(vec3(1.),vec3(layer),clumpShade);
      vec3 diffusePath=vec3(1.05,1.,.89)*(.62*keyColor+.38*fillColor);
      float crossings=(1.-rootBand)*frontal*(1.-.67*confident);
      rgb+=diffusePath*crossings*(.34+.66*silver)*.063;
      rgb*=1.-keyWeight*clumpShade*.37;
      float borderLight=frontal*(1.-confident)*(.36+.64*(1.-smoothstep(.41,.97,occ)));
      float trapped=borderLight*(1.-keyWeight);
      rgb*=1.-trapped*.46;
      rgb+=borderLight*keyWeight*(.069*keyColor+.025*fillColor)*vec3(.97,1.,1.12);
      alpha*=1.-trapped*.15;
      {
        // Light travels farther through a silver shaft than through its
        // shaded neighbor. Preserve the dark spacing between the tips.
        float core=mix(smoothstep(.27,.82,shimmer),.56,0.12*keyWeight);
        // The footprint of scattered light is wider than a strand.
        // Attenuate isolated tips toward the silhouette.
        vec3 crownNormal=turn*normalize(R-vec3(0.,15.,-3.));
        float tipFace=smoothstep(.066,.305,abs(dot(crownNormal,v)));
        float halo=keyWeight*(1.-tipFace)*value*crest*(1.-incidentAmount);
        float crestArc=frontal*(.24+.76*resolved)*(1.-keyWeight*(1.-tipFace));
        crestArc*=1.+0.35*(1.-keyWeight)*rootBand;
        float escape=halo*(.58+.42*exposed);
        alpha*=1.-0.43*escape;
        rgb=mix(rgb,(.110*keyColor+.154*fillColor),0.55*escape);
        float edgeCurl=crestArc*(.5+.5*(1.-confident));
        float litShaft=.15+.85*exposed;
        float scatterWeight=keyWeight*(.27+.73*litShaft);
        // Preserve differences between nearby helix tips on the
        // exposed side. The clump average still controls the roots.
        float closeBand=keyWeight*topLight*tipFace*resolved*(1.-incidentAmount);
        rgb*=max(.33,1.+1.98*closeBand*(glints-.50));
        rgb*=max(.24,1.+2.03*edgeCurl*(core-.46));
        alpha=min(1.,alpha*(1.+0.96*edgeCurl*(.62+.38*core)));
        rgb+=1.72*crestArc*(.04+scatterWeight)*core*(.35*keyColor+.48*fillColor);
        // Short gray curls scatter into the shade of the next loop.
        // Keep the strongest loss inside the measured dense regions.
        float buried=keyWeight*crest*value*(1.-incidentAmount);
        float path=mix(0.06,1.,tipFace)*mix(.30,1.,confident);
        float attenuation=max(.18,1.-0.315*buried*path);
        rgb*=attenuation;
        shine*=attenuation;
      }
    }
    if(longHair && !clay && incidentAmount>0. && hairOrigin.x>=0.){
      // Transfer the broad measured pigment to the loose fibers as
      // well as the supporting locks. Sample the root-space projection
      // at a constant footprint, independent of the narrow ribbon UVs.
      vec3 q=hairProject*(R*.01)+vec3(hairOrigin,1.);
      vec2 st=q.xy/max(.1,q.z),edgeUV=min(st,1.-st);
      float edgeTrust=smoothstep(.002,.025,min(edgeUV.x,edgeUV.y));
      float visible=smoothstep(-24.,44.,R.z)*smoothstep(.24,.82,textureLod(fiberMask,st,1.3).r);
      float weight=incidentAmount*edgeTrust*visible;
      vec3 pigment=textureLod(map,st,.84).rgb;
      float flank=sideReveal(v);
      float grazing=1.-smoothstep(33.,96.,R.z);
      float value=dot(pigment,vec3(.25,.63,.12));
      float bound=dot(pow(hair,vec3(.455)),vec3(.25,.63,.12))*1.24+.052;
      pigment*=1.-flank*grazing*1.09*max(0.,value-bound)/(.034+value);
      vec3 measured=pow(max(vec3(.01),pigment),vec3(2.2));
      float scale=.53+.36*sat(dot(l,n))+.19*sat(vUv.y);
      float crown=smoothstep(20.,80.,R.y);
      rgb=mix(rgb,measured*scale,weight*(.61+.24*crown));
    }
    if(!longHair && !clay && incidentAmount>0. && hairOrigin.x>=0.){
      // Project each filament in its undeformed pose. Trust the observed
      // tone only inside the hair mask, and fade across the hidden side.
      vec3 p=hairProject*(R*.01)+vec3(hairOrigin,1.);
      vec2 t=p.xy/max(.1,p.z);
      float domain=smoothstep(-5.,47.,R.z)*smoothstep(.18,.8,texture2D(fiberMask,t).r);
      vec2 border=min(1.-t,t);
      domain*=smoothstep(.001,.01,min(border.x,border.y));
      float pigment=dot(texture2D(map,t).rgb,vec3(.23,.65,.12));
      float grayRoot=smoothstep(.094,.37,pigment);
      float silverSite=smoothstep(.025,.086,gray);
      float reflectance=smoothstep(.16,.49,pigment);
      float value=domain*incidentAmount*(1.-.7*combed);
      float gain=.68+.42*grayRoot+.87*reflectance;
      rgb*=mix(1.,gain,value);
      float side=smoothstep(30.,71.,abs(R.x));
      float pigmentLobe=grayRoot*(.34+.66*grayRoot);
      float energy=.49+.53*side+.36*shortness;
      float tip=smoothstep(.42,.76,vUv.y);
      energy*=.59+.71*tip;
      rgb+=value*pigmentLobe*energy*(fillColor*.048+keyColor*.038)*
           (.62+.38*silverSite)*(.17+.83*vUv.y);
      rgb+=value*shortness*silverSite*(fillColor*.038+keyColor*.021)*vUv.y*smoothstep(.1,.27,pigment)*(.64+.41*side);
      float rootZone=smoothstep(34.,63.,R.y)*smoothstep(31.,57.,R.z);
      float captureZone=incidentAmount*silverSite*(1.-smoothstep(.54,.89,shortness))*(1.-combed);
      rgb*=1.-0.6*captureZone*rootZone*(1.-.28*tip);
      float curve=shortness*silverSite*side*incidentAmount*(1.-combed);
      rgb*=1.-curve*(0.69-.51*grayRoot-.23*tip);
      // The sides of a tightly curled cut contain many overlapping
      // fibers. Bound their combined energy in the inferred illumination.
      float scatter=incidentAmount*shortness*silverSite*(1.-combed);
      rgb*=1.-scatter*(.84-.12*side-.49*domain*reflectance);
      // Keep a bright accent on the exposed ends, and let the denser
      // layer at the hairline carry the local measured tone.
      float lock=incidentAmount*(1.-shortness)*silverSite;
      float base=1.-.66*smoothstep(.61,1.3,vUv.y);
      rgb*=1.-lock*base*(.37+.26*side-.35*reflectance*domain);
      alpha*=1.-lock*(1.-domain)*.28;
      float darkBase=1.-smoothstep(.31,1.33,vUv.y);
      rgb*=1.+lock*(.53-.86*darkBase-.37*(1.-side));
      rgb*=mix(vec3(1.),vec3(1.145,.99,.786),lock*(.47+.53*side));
    }
  #endif
  #ifdef ROOT
    if(!longHair && roomOn && !clay) {
      // The exposed underside receives the same skylight as the curls.
      float sideRoot=smoothstep(37.,65.,abs(R.x))*(1.-smoothstep(57.,91.,R.y));
      float w=sideRoot*smoothstep(.019,.076,gray)*(1.-combed)*sat(build-6.)*(1.-incidentAmount);
      float curl=smoothstep(.19,.77,fiber+.48*(grain-.5));
      vec3 soft=keyColor*(.07+.11*sat(dot(n,l)))+fillColor*.19+rimColor*.042;
      rgb+=.39*w*soft*(.26+1.14*curl+.23*grain);
      alpha*=1.-w*(.47-.1*curl);
      // Seen through the loose ends, the sideburn becomes sparse
      // toward its outer edge. Retain the denser fold beneath it.
      float flank=smoothstep(44.,67.,abs(R.x))*smoothstep(-4.,21.,R.y)
         *(1.-smoothstep(44.,78.,R.y));
      float angle=1.-smoothstep(.04,.45,abs(dot(n,v)));
      alpha*=1.-w*flank*angle*sat(.46-.24*curl);
    }
    #ifdef OPEN_CURL
      // In head space, estimate the clearance of the viewing ray from
      // the fitted skull. Close the deep layer only where a ray could
      // leave the head. Retain the soft fringe over visible skin.
      vec3 radial=R-vec3(0.,15.,-3.);
      vec3 sight=transpose(turn)*v;
      float rayAlong=dot(radial,sight);
      vec3 closest=radial-rayAlong*sight;
      float r=length(closest);
      vec2 coord=.5+(30./65.)*closest.xz/max(.01,r+closest.y);
      vec2 field=texture2D(radii,coord).rg;
      float bone=60.+85.*field.r/max(.01,field.g);
      float margin=r-bone+.84*(grain-.5);
      float openRay=smoothstep(-1.75,0.,margin);
      float missing=1.-smoothstep(8.,29.,abs(rayAlong));
      float cover=mix(missing,openRay,smoothstep(.1,.7,field.g));
      float gate=turnGain*smoothstep(4.,28.,R.y)*smoothstep(-14.,32.,R.z);
      alpha=mix(alpha,1.,gate*cover*smoothstep(4.,4.7,build));
    #endif
  #endif
  #ifdef WHISKER
    if(frost<0. && !clay){
      float pigmentFine=smoothstep(.04,.58,localSilver);
      rgb*=0.94;
      rgb+=0.068*(.26+.74*pigmentFine)*silver*(.24*keyColor+.96*fillColor);
    }
    // Treat the pale ends as two banks exposed to the environment.
    // Reflected light travels across the tuft, so the shadow side is
    // cooler and the side nearest the key has a lower specular peak.
    if(roomOn && beardMatch && !clay && -R.y>79. && abs(R.x)<53.){
      float keyYarn=dot(keyColor,vec3(.23,.65,.12));
      float sun=smoothstep(1.32,2.08,keyYarn);
      float over=smoothstep(-.38,.66,sign(R.x)*dot(l,turn[0]));
      float edgeF=abs(R.x);
      float tipF=-R.y+.13*edgeF+4.18*(pepper-.5);
      float denseF=smoothstep(.08,.43,beardSilver)*smoothstep(49.,82.,R.z)
        *(1.-smoothstep(35.,53.,edgeF))*sat(build-6.)*(1.-incidentAmount);
      float skirtF=smoothstep(86.,106.,tipF)*denseF;
      float splitF=smoothstep(5.,18.,edgeF+1.84*(fly-.5));
      float surfaceF=skirtF*splitF*(.35+.65*max(silver,localSilver));
      float bendF=smoothstep(103.,117.,tipF);
      float tallF=denseF*smoothstep(80.,90.,-R.y)*(1.-smoothstep(96.,109.,tipF));
      rgb*=1.-0.37*skirtF*(1.-splitF)*(.51+.49*bendF);
      rgb*=1.-0.15*surfaceF*over*(.65+.35*sun);
      rgb*=1.-0.084*tallF*splitF*(.61+.39*sun);
      rgb*=exp(0.12*surfaceF*mix(vec3(.49,-.034,-.43),vec3(-.20,-.12,.54),sun));
      float crestF=smoothstep(.03,.51,localSilver)*silver;
      float endsF=skirtF*splitF*crestF*(.43+.57*bendF);
      vec3 mantleF=vec3(.94,.98,1.06)*(.32*keyColor+1.27*fillColor);
      float forwardF=(1.-over)*(.36+.64*sun);
      rgb+=mantleF*endsF*(0.058*forwardF+0.013*sun)*(.5+.5*pepper);
      // Broad return at the tip. Lose most of it where the fibers
      // emerge under the occluding central patch.
      // The outer bank curves under itself. Desaturate the brightest
      // peaks and leave warmer gaps between the thin shadowed roots.
      float vergeF=smoothstep(112.,128.,tipF)*skirtF;
      float curlF=(pepper-.5)*.64+(fly-.5)*.36;
      float tuckF=smoothstep(18.,35.,edgeF);
      float bareF=(1.-smoothstep(91.,108.,tipF)) * tallF;
      float noPigment=1.-smoothstep(.013,.091,dot(rgb,vec3(.3,.6,.1)));
      rgb*=1.+surfaceF*0.77*curlF;
      rgb*=1.-vergeF*0.14*(.71+.29*over)*sun;
      rgb*=1.-skirtF*0.069*tuckF*(.34+.66*over)*(.37+.63*sun);
      rgb+=skirtF*(.11+.89*sun)*(1.-tuckF)*noPigment*0.017*(1.-.4*splitF)
             *vec3(1.49,.77,.61)*(.17*keyColor+.44*fillColor);
      alpha*=1.-bareF*(.27+.48*sun)*(.86-.56*noPigment);
      rgb+=mantleF*endsF*0.014*sat(occ)*smoothstep(.35,.94,vUv.y);
    }
    if(section.z>0. && build<7.){
      float quiet=1.-sat(build-6.);
      rgb*=1.-quiet*(.18+.46*silver)*smoothstep(68.,107.,-R.y);
      // Pigment also drives the strand order. Fade the first silver
      // whiskers in gradually, over the emerging skin shadow.
      alpha*=(1.-.25*quiet)*smoothstep(4.074,4.353,build);
      float front=smoothstep(81.,104.,R.z);
      float muzzle=front*(1.-smoothstep(52.,70.,-R.y));
      alpha*=1.-quiet*.42*muzzle;
      rgb+=quiet*muzzle*(fillColor*.083+keyColor*.039)*(.32+.68*pepper);
    }
  #endif
  #ifdef WISP
    if(!longHair && roomOn && !clay && gray>.01 && shortness>.03){
      float flank=smoothstep(39.,67.,abs(R.x))*smoothstep(-4.,21.,R.y)*(1.-smoothstep(52.,94.,R.y));
      float silk=smoothstep(.02,.11,gray)*shortness*(1.-combed)*(1.-incidentAmount)*sat(build-6.);
      float weight=flank*silk;
      vec3 tipNormal=turn*normalize(R-vec3(0.,15.,-3.));
      float tangent=1.-smoothstep(.13,.48,abs(dot(tipNormal,v)));
      weight*=.1+.9*tangent;
      float turnOut=smoothstep(.24,.85,abs(dot(normalize(fiberAxis),v)));
      float tip=smoothstep(.48,1.41,vUv.y);
      float facing=sat(dot(l,n));
      float scattering=weight*mix(.24,1.18,tip)*mix(0.12,1.,silver);
      // Use the same attenuation for full ribbons and per-node playback.
      float drift=smoothstep(33.,57.,R.z);
      float ratio=weight*(.54+drift*0.5);
      alpha*=1.+ratio*mix(.24,1.18,tip);
      rgb*=1.-weight*0.26*(1.-tip);
      rgb+=scattering*(.49+.51*turnOut)*1.24*(1.-drift*.54)*(.48*fillColor+.37*keyColor*(.21+.79*facing)+.14*rimColor);
      rgb+=weight*drift*(.17+.83*silver)*(.25+.75*tip)*0.65*(.66*fillColor+.44*keyColor+.2*rimColor);
    }
  #endif
  #ifdef CURL_VOLUME
    if(roomOn && !clay && gray>.009 && shortness>.01 && !longHair){
      // The shaft bends and its shadow share a rest-space volume. The
      // adjacent banks scatter light between pale hairs. Keep the
      // contrast of crossing filaments near the edge of the cut.
      vec3 pole=turn*normalize(R-vec3(0.,15.,-3.));
      float grazing=1.-smoothstep(.15,.67,abs(dot(pole,v)));
      float flank=smoothstep(40.,65.,abs(R.x))*smoothstep(-7.,17.,R.y)*(1.-smoothstep(57.,91.,R.y));
      float mass=flank*shortness*(1.-combed)*(1.-incidentAmount)*sat(build-6.)*smoothstep(.015,.095,gray);
      float weight=mass*(.19+.81*grazing);
      float lock=texture(turnsMap,R/39.0,0.19).r-.502;
      float split=clamp(6.75*lock,-.79,1.22);
      float litSide=smoothstep(-.29,.76,dot(l,pole));
      float strong=smoothstep(1.18,2.,keyColor.r);
      float pickup=litSide*(.94-.44*strong)+.37*strong;
      vec3 sideLight=.4*fillColor+.19*keyColor*(.28+pickup)+.1*rimColor;
      // Reduce the contribution of unresolved hard crossings before
      // adding the reflected sky from curls on the edge of the head.
      float soft=0.33*weight*(.15+.85*strong);
      rgb=mix(rgb,vec3(.175,.172,.179)*(.56+.6*pickup),soft);
      rgb=rgb*max(.14,1.+weight*split);
      rgb+=weight*0.141*sideLight*(0.5+0.82*pickup)*(.74+1.22*max(0.,split));
    }
  #endif
    // Begin orbital study
  #ifdef PORTRAIT
    if(roomOn && !clay && colorAmount>0. && incidentAmount<1. && R.z>48. && R.y> -53. && R.y<67. && abs(R.x)<71.){
      vec2 locus=vec2(abs(R.x),R.y);
      float side=R.x/max(5.,locus.x);
      float keyFace=side*dot(l,turn[0]);
      float lit=smoothstep(-.54,.74,keyFace);
      float broad=smoothstep(1.39,2.11,keyColor.r);
      float key=smoothstep(-.17,.78,dot(baseNormal,l))*(.35+.65*keyVis);
      float extent=smoothstep(48.,72.,R.z)*smoothstep(-53.,-37.,R.y)
        *(1.-smoothstep(47.,67.,R.y))*(1.-smoothstep(52.,71.,locus.x));
      // Well resolved portraits already contain more of this shading.
      float resolved=smoothstep(1.5,4.,photoScale);
      float support=extent*coverage*colorAmount*(1.-incidentAmount)*(1.-.52*resolved);
      // Broad changes in exposure and the balance of red and blue
      // scatter at the orbital rim and cheek. Both sides share one
      // profile evaluated against the actual light and surface normal.
      float lateral=lit*(.64+.36*key);
      vec4 beam=vec4(1.-broad,(1.-broad)*lateral,broad,broad*lateral);
      float viewSide=side*dot(v,turn[0]);
      vec2 adjustment=vec2(0.);
      // vault
      adjustment+=skinFalloff(locus,vec2(22.0,39.0),vec2(0.034,0.053))*
         (vec2(dot(beam,vec4(-0.3781,0.0586,-0.463,0.1893)),dot(beam,vec4(0.0193,0.0057,0.0317,-0.0481)))+viewSide*vec2(-0.108,0.0777));
      // brow
      adjustment+=skinFalloff(locus,vec2(35.0,18.0),vec2(0.051,0.111))*
         (vec2(dot(beam,vec4(-0.2599,0.0364,-0.2686,0.3307)),dot(beam,vec4(0.0394,-0.015,-0.0037,-0.0706)))+viewSide*vec2(-0.217,0.073));
      // temple
      adjustment+=skinFalloff(locus,vec2(57.0,16.0),vec2(0.089,0.039))*
         (vec2(dot(beam,vec4(0.2776,0.1548,0.669,-0.4726)),dot(beam,vec4(-0.0604,-0.1097,0.0109,0.0146)))+viewSide*vec2(-0.6986,0.0573));
      // lid
      adjustment+=skinFalloff(locus,vec2(31.0,7.0),vec2(0.058,0.178))*
         (vec2(dot(beam,vec4(0.153,-0.1621,0.1912,0.1357)),dot(beam,vec4(0.037,-0.0526,0.1116,-0.0631)))+viewSide*vec2(-0.1162,0.0237));
      // trough
      adjustment+=skinFalloff(locus,vec2(33.0,-6.0),vec2(0.062,0.173))*
         (vec2(dot(beam,vec4(-0.0294,0.2006,-0.0132,0.2215)),dot(beam,vec4(-0.0271,-0.0547,-0.0288,-0.0587)))+viewSide*vec2(-0.0673,0.0192));
      // pad
      adjustment+=skinFalloff(locus,vec2(40.0,-21.0),vec2(0.057,0.068))*
         (vec2(dot(beam,vec4(-0.0588,0.0515,-0.3057,0.1467)),dot(beam,vec4(-0.0391,0.1082,0.0181,0.1655)))+viewSide*vec2(0.1971,0.1795));
      // malar
      adjustment+=skinFalloff(locus,vec2(21.0,-24.0),vec2(0.075,0.056))*
         (vec2(dot(beam,vec4(0.0927,-0.1794,0.2075,-0.2082)),dot(beam,vec4(0.0673,0.0434,0.1291,0.0759)))+viewSide*vec2(0.0193,0.0464));
      // root
      adjustment+=skinFalloff(locus,vec2(10.0,5.0),vec2(0.09,0.088))*
         (vec2(dot(beam,vec4(-0.1132,0.1753,0.0754,0.3589)),dot(beam,vec4(0.1701,-0.0876,0.1169,-0.187)))+viewSide*vec2(0.1939,0.0306));
      // bridge
      adjustment+=skinFalloff(locus,vec2(8.0,-15.0),vec2(0.109,0.065))*
         (vec2(dot(beam,vec4(-0.1826,0.3151,-0.2864,0.2897)),dot(beam,vec4(0.0747,-0.1583,0.0877,-0.1008)))+viewSide*vec2(0.1578,-0.0211));
      // tip
      adjustment+=skinFalloff(locus,vec2(11.0,-32.0),vec2(0.078,0.087))*
         (vec2(dot(beam,vec4(0.2197,0.2869,0.0576,0.4728)),dot(beam,vec4(-0.0811,-0.1078,-0.0182,-0.1798)))+viewSide*vec2(0.0779,-0.0291));

      adjustment=clamp(adjustment,vec2(-.62,-.19),vec2(.62,.19));
      rgb*=exp(support*(adjustment.x+vec3(.80,-.25,-.76)*adjustment.y));

      // The thick alar lobule shields the upper part of the nostril.
      // Fill reflected by the upper lip returns to the sill below it.
      if(R.z>78. && locus.x<52. && R.y<29.){
        float strength=support*smoothstep(78.,102.,R.z);
        float rail=skinFalloff(locus,vec2(0.,-18.),vec2(.175,.101));
        float glabella=skinFalloff(locus,vec2(2.,5.),vec2(.154,.186));
        float slope=skinFalloff(locus,vec2(15.,-9.),vec2(.119,.114));
        float septal=skinFalloff(locus,vec2(7.,-32.),vec2(.129,.143));
        float vestibule=skinFalloff(locus,vec2(12.,-37.720),vec2(.130,0.3050));
        float sill=skinFalloff(locus,vec2(16.,-45.4),vec2(.073,.236));
        float ala=skinFalloff(locus,vec2(21.,-35.),vec2(.143,.101));
        float relief=clamp(.71+2.7*grain+1.7*sideTexture,.28,1.46);
        float sheen=.46*spec(n,l,v,11.)+.54*spec(n,l,v,47.);

        // Preserve the small contact shadows under the ala.
        float clear=smoothstep(.002,.080,dot(rgb,vec3(.24,.63,.13)));
        float crease=skinFalloff(locus,vec2(13.,-31.5),vec2(.109,.256));
        float bank=skinFalloff(locus,vec2(18.,-43.),vec2(.122,.21));
        rgb*=exp(strength*(bank*.25*(.48+.52*broad)+
              broad*.34*clear*(.48*bank+.67*ala+.65*crease)+crease*lit*broad*.26*relief*key)*vec3(.92,1.,1.12));
        float cool=.34*rail*(.76+.24*broad);
        float scatter=ala*.27*(.83-.45*lit);
        float shade=.26*glabella+.24*slope*lit
             +.62*(vestibule*(.71+.41*lit+.27*broad)+.62*septal*(1.-.65*lit));
        rgb*=exp(strength*(cool*vec3(.83,1.,1.22)-shade+scatter
                  +.22*(relief-.71)*(rail+.64*septal+.34*ala)));
        rgb+=strength*keyColor*relief*key*.024*sheen*(.96*rail+.34*ala);
        rgb+=strength*sill*(.15+.85*sqrt(clear))*.23*(.08+.92*broad)*(.54+.46*lit)*vec3(1.17,.83,.69)*
                 (.47*fillColor+.21*keyColor);
      }
      // Distance from the lower lid, in millimetres on the animated
      // surface. A folded margin picks up light along the raised edge
      // and shelters the groove immediately below it.
      float d=foldCoord.w;
      float u=locus.x-eyeCenter.x;
      float plane=smoothstep(-16.,-6.,u)*(1.-smoothstep(11.,22.,u));
      float rim=plane*support*smoothstep(-.3,1.5,d)*(1.-smoothstep(16.,26.,d));
      float recess=exp(-.057*(d-7.4)*(d-7.4));
      float bounce=exp(-.02*(d-12.)*(d-12.));
      float drift=clamp(2.13*grain+1.27*sideTexture,-.62,.62);
      float ridge=d+0.068*u+.007*u*u-.22*foldCoord.z+drift;
      float spread=clamp(.49*fwidth(ridge),.31,2.);
      float variance=.49+spread*spread;
      float band=exp(-pow(abs(ridge-6.55),2.)/variance)*inversesqrt(variance);
      band+=.72*exp(-pow(abs(ridge-9.65),2.)/(variance+.29));
      float low=exp(-pow(abs(ridge-7.99),2.)/(variance+.55));
      low+=.59*exp(-pow(abs(ridge-10.91),2.)/(variance+.71));
      float incident=rim*lit*(.4+.6*key);
      rgb*=1.-rim*(0.255*recess*(1.-lit)+0.318*low*(.5+.5*lit));
      vec3 scattering=vec3(1.24,.93,.78);
      rgb+=scattering*0.34*incident*(.014*keyColor+.028*fillColor)*
           (.69+.84*broad*bounce);
      vec3 lineColor=mix(scattering,vec3(1.),.55*broad);
      float fibers=noise(vec2(.53*locus.x,.81*locus.y))-.5;
      float light=clamp(.65+4.1*grain+1.89*sideTexture+1.52*fibers,.09,1.56);
      float flakes=light*smoothstep(1.,6.,d)*(1.-smoothstep(10.,21.,d));
      float wet=smoothstep(4.,8.,u)*(1.-smoothstep(9.,21.,u));
      float stripe=(.22+.78*key)*(.46+.54*wet)*max(.0,flakes-.24);
      rgb+=incident*keyColor*stripe*(.007+0.02196*broad);
      light*=(0.68+.69*wet);

      rgb+=lineColor*light*band*0.92*rim*(.13+.87*lit)
          *(.035*fillColor+(.019+0.05608*broad)*keyColor);


      {
        // Move from the sheltered, warm inner canthus to the
        // outward-facing cheek. Let the broad emitter spread over
        // the cheekbone without bleaching the fine lid folds.
        float shelf=skinFalloff(locus,vec2(43.,-15.),vec2(.105,.179));
        float skin=skinFalloff(locus,vec2(46.,-6.),vec2(.069,.072));
        float arch=skinFalloff(locus,vec2(23.,-15.),vec2(.104,.105));
        float distal=smoothstep(-7.,6.,u)*(1.-smoothstep(12.,24.,u));
        float groove=skinFalloff(locus,vec2(33.,-9.),vec2(.096,.198));
        float relief=clamp(.71+2.7*grain+1.7*sideTexture,.18,1.65);
        float beam=support*(.29+.71*broad)*lit;
        float hide=incident*broad*.31*groove;
        float heat=support*.093*(1.-broad)*skin;
        rgb*=exp(heat-beam*arch*.135-hide+
                   beam*.225*shelf*vec3(.86,1.,1.09));
        rgb+=distal*shelf*beam*keyColor*(relief*.043+.074*spec(n,l,v,22.));
      }
      // The rim of the lid shades the skin just below the tear film.
      // Filter its edge using the foreshortened width of a fragment.
      float nearLid=d+.011*u*u+.17*drift-.14*foldCoord.z;
      float margin=.82+spread*spread;
      float arcShadow=exp(-pow(abs(nearLid-0.85),2.)/(margin+1.6));
      float rimWall=exp(-pow(abs(nearLid-4.45),2.)/(margin+2.1));
      float shoulder=exp(-pow(abs(nearLid-6.38),2.)/(margin+.44));
      float slip=plane*support*smoothstep(.14,.63,dot(baseNormal,v));
      float grazing=slip*(.26+.74*broad);
      float broadening=clamp(.76+grain*3.9+sideTexture*.83,.24,1.28);
      rgb*=1.-grazing*(0.14*arcShadow+0.026*rimWall);
      rgb+=slip*0.009*shoulder*broadening*(.38+.62*lit)*
              (.48*fillColor+.59*keyColor)*(.43+.57*broad);
      // Thin, vascular skin scatters red light under the rolling eyelid.
      // Limit the return to the skin side of the moving lash bed.
      float paper=support*(1.-smoothstep(11.,23.,abs(u)))*
              smoothstep(.16,2.,d)*(1.-smoothstep(8.,18.,d));
      vec3 blood=mix(vec3(.02,-.43,-.75),vec3(.23,.016,-.16),broad);
      rgb*=exp(0.18*paper*blood);
      float depth=1.-smoothstep(.04,.23,dot(rgb,vec3(.24,.63,.13)));
      rgb+=paper*0.0*broad*depth*(.65*fillColor+.12*keyColor)*vec3(1.38,.87,.57);
      // Account for the partial loss of diffuse pigment in a small,
      // already lit photo at the outer canthus and on the tear ridge.
      float curl=exp(-.013*(u-15.)*(u-15.)-.029*(d+.8)*(d+.8));
      float cup=exp(-.033*(u+14.)*(u+14.)-.056*d*d);
      float bed=support*(1.-smoothstep(9.,17.,abs(u)))*smoothstep(.5,3.,d)*(1.-smoothstep(6.,16.,d));
      float diffuse=support*broad;
      float warm=broad*bed*(.75+.25*lit);
      vec3 transmitted=vec3(1.32,.83,.49)*(.31*fillColor+.083*keyColor);
      float shade=1.-smoothstep(.03,.17,dot(rgb,vec3(.24,.63,.13)));
      rgb+=transmitted*shade*(.036*(1.-lit)*warm+.032*diffuse*curl);
      rgb*=exp(warm*vec3(.108,-.061,-.17)+diffuse*((curl+.59*cup)*vec3(.22,.003,-.202)));
      // A low wet ridge along the lower tarsal plate. Its line turns
      // upward at the temporal corner and fans out on the cheek.
      // Integrate finite widths, particularly on the far side in a turn.
      float tipUp=.011*u*u+.006*u*abs(u);
      float contour=d+tipUp+.107*u-.25*foldCoord.z+.39*drift;
      float lineWidth=.19+spread*spread;
      float crease=exp(-pow(abs(contour-4.98),2.)/lineWidth);
      float edge=exp(-pow(abs(contour-4.21),2.)/lineWidth);
      float fan=exp(-pow(abs(contour-8.28-.07*u),2.)/(lineWidth+.16));
      float taper=smoothstep(-14.,-3.,u)*(1.-smoothstep(7.,14.,u));
      float contourLight=paper*broad*taper*inversesqrt(lineWidth)*(.34+.66*lit);
      float textureEnergy=clamp(.61+2.8*grain+1.66*sideTexture+.26*fibers,.17,1.14);
      float keyWrap=.37+.63*key;
      rgb*=1.-.215*crease*contourLight;
      rgb+=contourLight*keyWrap*keyColor*textureEnergy*(.022*edge+.015*fan);
      // The pads above the nasal bridge compress inward as the
      // corrugator engages. The outside of a fold turns toward
      // the key while its inside is occluded by the opposing ridge.
      float squeeze=smoothstep(.025,.42,contraction);
      float bandY=foldCoord.y-21.;
      float pinch=abs(foldCoord.x)-4.3-.006*bandY*bandY;
      float crush=exp(-bandY*bandY*.0039)*squeeze*support;
      float width=1.7+.31*fwidth(pinch);
      float line=exp(-pinch*pinch/(width*width));
      float bank=pinch-2.6*side*dot(l,turn[0]);
      float litBank=exp(-bank*bank/(width*width*1.32));
      float rimLight=crush*0.67;
      rgb*=1.+rimLight*(litBank*.51-.48*line);
      rgb+=rimLight*litBank*keyColor*.017*vec3(1.,.82,.74);
      float hollow=skinFalloff(locus,vec2(12.,2.),vec2(.114,.076));
      rgb*=1.-.25*0.239*hollow*support*(1.-lit);


      // The GNM vertex pass records the signed distance to the lower
      // margin. Recover the moving upper margin from the local aperture.
      float columnEye=clamp(u+16.,0.,31.999);
      int offsetEye=int(columnEye);
      vec4 rims=mix(lids[offsetEye],lids[offsetEye+1],fract(columnEye));
      float localGap=max(0.,side>0.?rims.x-rims.y:rims.z-rims.w);
      float aboveLash=-d-localGap;
      float bandEye=1.-smoothstep(10.5,16.,abs(u));
      float upperPlate=exp(-.19*(aboveLash-1.68)*(aboveLash-1.68))
            *smoothstep(-.28,.55,aboveLash);
      float shadowCap=1.-smoothstep(.023,.124,dot(rgb,vec3(.28,.60,.12)));
      float cheekReturn=support*smoothstep(.12,.54,dot(baseNormal,v));
      float wallFall=exp(-.016*(u-14.3)*(u-14.3)-.024*(d+.53)*(d+.53));
      float exposedPlate=bandEye*upperPlate;
      // Tissue is warmer than the cornea. Dye the scattered return
      // but keep the reflection of the key neutral on the wet ridge.
      vec3 vermilion=mix(vec3(1.),vec3(1.59,.74,.46),1.0);
      vec3 warmthEye=vermilion*(.38*fillColor+.105*keyColor*(.41+.59*key));
      float scatterEye=cheekReturn*shadowCap*(.53+.47*lit)*(1.-.84*broad);
      float wallLight=0.047*wallFall+0.012*exposedPlate;
      float foldOffset=aboveLash-4.7-.09*u;
      float wetSpread=.42+spread*spread;
      float apexEye=aboveLash-1.81+.27*drift;
      float glossArc=exp(-apexEye*apexEye/wetSpread)*inversesqrt(wetSpread);
      float rimGroove=exp(-foldOffset*foldOffset/(1.42+wetSpread));
      rgb*=1.-0.061*rimGroove*bandEye*support;
      rgb+=scatterEye*warmthEye*wallLight*clamp(1.+1.82*grain+.61*sideTexture,.32,1.57);
      rgb+=0.011*glossArc*bandEye*cheekReturn*keyColor*(.18+.82*key)*
         (.12+.88*broad)*(.24+.76*lit)*textureEnergy;

      // The shadow rotates around the outer canthus as the lower
      // lid rises. Red scatter survives when the white fill falls away.
      float spreadEye=exp(-.013*(u-14.)*(u-14.)-.010*(d-1.2)*(d-1.2));
      float wallMask=spreadEye*support*(1.-smoothstep(8.,16.,abs(d)));
      float shield=wallMask*broad*1.25;
      float bandRim=exp(-.024*(d+.4)*(d+.4))*(1.-smoothstep(5.,19.,abs(u)));
      float creaseTone=exp(-.126*(d-3.9)*(d-3.9))*bandEye;
      float exposedSkin=wallMask*(1.-broad)+.26*bandRim*support*(1.-.67*broad);
      float warmSide=exposedSkin*0.36;
      vec3 orbitalTone=vec3(.66,-.28,-.74)*warmSide;
      rgb*=exp(orbitalTone-shield*0.1314*vec3(1.,.94,.86));
      float skinWet=clamp(.62+grain*3.33+sideTexture*1.77,.03,1.48);
      rgb*=exp(-support*bandEye*0.1*creaseTone*vec3(.67,1.,1.08));
      // The lid becomes reflective as it unrolls. Measure distance
      // from the upper margin and keep the tear film just outside it.
      float blinkOpening=R.x>0.?lidGap.x:lidGap.y;
      float closure=1.-smoothstep(.59,5.21,blinkOpening);
      // On the temporal slope the key catches the skin above the lashes.
      float rollX=u-7.3;
      float rollY=aboveLash-3.36+.19*drift;
      float rollEye=exp(-.14*rollY*rollY-.022*rollX*rollX);
      float lidEdge=aboveLash-.38;
      float contactLid=exp(-lidEdge*lidEdge/(.62+spread*spread));
      float alongFace=smoothstep(.14,.76,dot(baseNormal,v));
      float plateSoft=exp(-.18*(aboveLash-2.91)*(aboveLash-2.91));
      float raisedArc=exp(-.20*(d-1.48)*(d-1.48));
      float recessLight=exposedSkin*(1.-lit)*shadowCap;
      float atRim=bandEye*support*plateSoft*(.42+.58*alongFace)*mix(1.,smoothstep(-10.,9.,u),0.48);
      rgb+=atRim*warmthEye*0.051*(.18+.82*broad)*(.39+.61*lit);
      rgb*=1.-bandEye*support*contactLid*(.42+.58*closure)*broad*0.184;
      rgb*=1.-raisedArc*support*shield*.34;
      rgb+=recessLight*warmthEye*0.008;
      float faceLid=bandEye*rollEye*cheekReturn*closure*broad;
      rgb+=0.012*faceLid*keyColor*(.27+.73*lit)*(.41+.59*skinWet);
      // A small, broken reflection at each end of the lower lid
      // and a darker film of moisture in the trough below it.
      float toe=exp(-.097*(u+13.6)*(u+13.6))+.47*exp(-.132*(u-11.)*(u-11.));
      float pathEye=d-.13-.25*drift;
      toe*=smoothstep(.07,.61,shadowCap)*(.22+.78*lit);
      float filmWidth=.142+spread*spread;
      float glint=exp(-pathEye*pathEye/filmWidth)*inversesqrt(filmWidth);
      float glowEye=(.1+.9*broad)*support*toe*glint*(.33+.67*key)*skinWet;
      rgb+=0.026*glowEye*keyColor;
      float trench=exp(-pow(abs(d-1.38),2.)/(1.12+filmWidth));
      rgb*=1.-support*toe*trench*broad*0.21;
      // Compress the specular shoulder over the highest curvature at
      // the tip. Keep low radiance and the diffuse wings unchanged.
      float tip=skinFalloff(locus,vec2(3.,-31.),vec2(.115,.124));
      float radiance=dot(rgb,vec3(.26,.61,.13));
      float excess=max(.0,radiance-.29);
      rgb*=1.-support*tip*0.42*excess/(excess+.31);

    }
  #endif
  #ifdef EYES
    if(!clay && roomOn && build>6. && incidentAmount<1.) {
      // Reflect the upper edge of a broad emitter on the rotating
      // cornea. Gate it against both lids and filter its footprint.
      float area=smoothstep(1.39,2.11,keyColor.r);
      float openEye=smoothstep(.37,2.16,above)*smoothstep(.11,1.45,below);
      float amount=sat(build-6.)*(1.-incidentAmount)*openEye;
      float litSide=smoothstep(-.54,.74,side*dot(l,turn[0]));
      vec3 halfEye=normalize(v+l)*turn;
      vec2 face=vec2(dot(halfEye,right),dot(halfEye,up));
      vec2 hit=d-face*3.36;
      hit*=vec2(1.08,.87);
      float size=.78+.24*dot(fwidth(hit),fwidth(hit));
      float glimmer=exp(-dot(hit,hit)/size)/size;
      float flash=amount*mix(0.001,0.083,area)*(.43+.57*litSide);
      float whiteLevel=dot(rgb,vec3(.26,.61,.13));
      float clear=1.-smoothstep(.12,.43,whiteLevel);
      float veil=(1.-area)*(1.-white)*(.24+.76*(1.-litSide));
      rgb*=1.-amount*veil*0.043*smoothstep(.029,.17,whiteLevel);
      rgb+=flash*glimmer*clear*keyColor*vec3(.92,.98,1.);
      // The white is warmer and less reflective close to either lid.
      float wet=amount*smoothstep(.45,1.,white);
      rgb*=1.+wet*((.173*area)*(smoothstep(.063,.235,whiteLevel)-.38)+
                    0.24*vec3(.072,-.021,-.07));
      // Screen the indirect return at the far side of the exposed
      // eyeball. Leave the brightest facets and the catchlight distinct.
      float deflection=side*dot(v,turn[0]);
      float horizon=smoothstep(-.51,.47,1.0*deflection);
      float shineEye=smoothstep(.054,.245,whiteLevel);
      float globeShade=mix(1.,horizon,0.27)*amount*white;
      rgb*=1.-0.23*globeShade*(1.-shineEye);
      rgb*=1.+amount*(0.056*shineEye-0.142*(1.-white)*(1.-shineEye));
      // A low broad return shapes the temporal edge of the cornea.
      vec2 pane=hit-vec2(.74*face.x,-.44);
      float hotSize=.41+.22*dot(fwidth(pane),fwidth(pane));
      float spark=exp(-dot(pane,pane)/hotSize)/hotSize;
      float skim=smoothstep(.18,1.35,above)*smoothstep(.08,1.,below);
      rgb+=0.04*skim*spark*(1.-incidentAmount)*(.39+.61*area)
              *mix(keyColor,fillColor,.27);
      // The near edge of the key breaks into two smaller reflections
      // across the cornea. Both travel with the half-vector, attenuate
      // behind the lids and broaden with the fragment footprint.
      vec2 center=hit-vec2(1.21*face.x,-.36);
      vec2 diff=abs(center)-vec2(.74,.04);
      vec2 variance=vec2(.098,.207)+.27*pow(fwidth(hit),vec2(2.));
      float panels=exp(-dot(diff,diff/variance))*.142*inversesqrt(variance.x*variance.y);
      float specMask=area*amount*(.23+.77*litSide)*smoothstep(.1,.46,dot(n,v));
      // Interrupt the highlight with the reflected window frame.
      // At playback resolution let the filter footprint erase divisions
      // that would fall below the sample grid.
      vec2 antialias=clamp(fwidth(center),vec2(.08),vec2(1.6));
      vec2 place=center-vec2(.22*face.x,-.17);
      place.y+=.18*place.x;
      vec2 bars=abs(place)-vec2(.035,-.03);
      vec2 frame=exp(-bars*bars/(vec2(.029,.032)+antialias*antialias*.31))*
               inversesqrt(1.+antialias*antialias*9.);
      float glass=exp(-.23*dot(center,center))*(1.-.88*white);
      float beamEdge=max(frame.x,.9*frame.y);
      rgb*=1.-specMask*glass*(.29+1.02*beamEdge);
      rgb+=specMask*panels*keyColor*.32;
      vec2 offsetLight=place-vec2(-.38,1.06);
      vec2 beamSize=vec2(.98,.064)+.44*antialias*antialias;
      float bar=exp(-dot(offsetLight,offsetLight/beamSize))*.25*inversesqrt(beamSize.x*beamSize.y);
      rgb+=specMask*bar*keyColor*.18;

      // Reduce the sepia cast near the illuminated sclera. Rotate the
      // scattering pattern with the iris and attenuate it at distance.
      float visible=amount*area*(.48+.52*litSide);
      float gloss=visible*white*(1.-.67*outer);
      rgb*=1.+gloss*vec3(-.11,.057,.24);
      float innerEdge=(1.-white)*smoothstep(hole,.87,r);
      rgb*=1.-visible*innerEdge*.32;
      float tear=visible*(.48+.52*white)*(1.-smoothstep(.36,1.35,below));
      rgb+=tear*(.36+.64*spoke)*keyColor*.015;
      float veilEye=visible*(.56*collarette+.44*smoothstep(hole,.66,r)*(1.-smoothstep(.77,.97,r)))*(1.-smoothstep(.03,.098,edgeWidth));
      rgb+=veilEye*(.14+spoke)*keyColor*vec3(.013,.008,.004);
      // Even in shadow, the sclera sees light reflected by the bridge
      // and the adjacent lid. Resolve which side of the iris intercepts
      // the return using the local tangent on the wet cornea.
      float across=-side*dot(l,turn[0]);
      float intercepted=smoothstep(.14,.75,across);
      float towardNose=smoothstep(-.09,.30,-side*globe.x);
      float nasalArc=smoothstep(-.26,.62,-side*d.x*.16);
      float curved=smoothstep(-.1,.68,dot(n,v));
      float spread=white*(.57+.43*curved);
      float turned=abs(dot(v,turn[0]));
      float energy=intercepted*(1.-.68*smoothstep(.28,.61,turned));
      float litArc=amount*spread*energy*nasalArc*(.34+.66*towardNose);

      // The lipid film directly over the sclera reflects the bridge.
      // Its apparent arc must stop at the corner and upper margin.
      float boundary=1.-smoothstep(1.06,1.59,r);
      float ambientFloor=1.-smoothstep(.041,.121,whiteLevel);
      float pupilRim=smoothstep(.76,.99,r)*(1.-smoothstep(1.,1.2,r));
      litArc*=boundary*(.19+.81*ambientFloor)*(.24+.76*(1.-outer));
      litArc+=amount*nasalArc*energy*pupilRim*0.33*ambientFloor;
      vec3 warmLid=vec3(1.19,.94,.74)*(.71*keyColor+.72*fillColor);
      // Reduction of the visible sky across the temporal rim.
      float outerArc=energy*(1.-nasalArc);
      rgb*=1.-amount*spread*outerArc*0.35;
      rgb+=0.078*warmLid*litArc*(1.+0.79*area);
      // Across the nose, the socket increasingly occludes the white
      // on the far side as the visual axis turns away from the light.
      float visibleSide=amount*litSide*white;
      float socketAngle=-side*dot(v,turn[0]);
      visibleSide*=mix(1.,smoothstep(-.12,.20,socketAngle),0.0);

      rgb*=1.-0.28*visibleSide*(1.-.81*area)*smoothstep(.069,.27,whiteLevel);



    }
  #endif
    // End orbital study
    // Begin vermilion study
  #ifdef MOUTH
    if(!clay && roomOn && lipDrive>0.) {
      // Warm interreflection near the gingiva, with the strongest
      // screening where the tooth lies below an overhanging upper lip.
      float gap=lipEdges[16].x-lipEdges[16].y;
      float on=lipDrive*(1.-outside)*smoothstep(4.,10.,gap);
      float under=1.-smoothstep(.25,6.,lips.x-oral.y);
      float side=abs(oral.x);
      float outwards=smoothstep(8.,21.,side);
      float upper=(1.-lowerArch)*enamel;
      float approach=1.-smoothstep(.1,3.,crownLocal.y);
      float slit=smoothstep(.37,1.,abs(crownLocal.x));
      float edgeLight=.46+.54*sat(dot(n,l));
      float indirect=.45+.55*sat(dot(turn[2],l));
      float upperShade=0.26*under*(1.-.69*approach);
      rgb*=1.-on*upper*(upperShade+0.093*slit);
      float rim=smoothstep(.22,4.,lips.x-oral.y);
      vec3 gum=vec3(.152,.053,.031)*(fillColor+.17*keyColor*indirect);
      float wall=(.52+.48*outwards)*(.27+.73*rim);
      float shadow=1.-smoothstep(.009,.12,dot(rgb,vec3(.23,.63,.14)));
      rgb+=on*gum*wall*0.137*(1.+.21*edgeLight)*shadow;
      // Roll off the squared interproximal edges of the crowns.
      float edgeTurn=smoothstep(.69,1.,abs(crownLocal.x));
      float terminal=1.-smoothstep(-.12,1.45,crownLocal.y);
      float roundness=edgeTurn*terminal;
      float cheek=1.-smoothstep(12.,20.,side);
      float extent=smoothstep(6.,11.,gap);
      float incidence=dot(turn[0],l)*clamp(.2*oral.x,-1.,1.);
      float away=1.-smoothstep(-.39,.23,incidence);
      float returnLight=(.22+.78*sat(dot(turn[2],l)))*away*(0.13+.87*sat((lipExposure-3.)*.43));
      float scattered=returnLight*smoothstep(3.,10.,side)*cheek;
      float visibleEdge=on*upper*(.25+.75*extent);
      rgb*=1.-visibleEdge*(edgeTurn*.04+terminal*(-.03)+roundness*.84);
      vec3 beam=(keyColor*.46+fillColor)*vec3(1.,.91,.78);
      rgb+=visibleEdge*dentin*beam*(1.-edgeTurn*.86)*depth*scattered*.2;
      rgb*=1.-on*(1.-upper)*(1.-enamel)*.37;
      rgb*=1.-visibleEdge*vec3(.0,.25,1.)*.065;

    }
  #endif
  #ifdef PORTRAIT
    if(roomOn && !clay && lipDrive>0. && R.z>31. && abs(foldCoord.x)<48.
        && foldCoord.y< -49. && foldCoord.y> -101.){
      // The rounded margin follows the rest mesh. When pulled
      // apart, the lip turns toward a grazing key at one outer third.
      float u=foldCoord.x;
      float x=abs(u);
      float along=-foldCoord.y-69.9-.0027*u*u;
      float opening=lipEdges[16].x-lipEdges[16].y;
      float revealed=smoothstep(3.,11.,opening);
      float reach=lipDrive*colorAmount*revealed*smoothstep(31.,50.,R.z);
      // The cheek lining can carry valid source coverage even on an
      // inward facing fold. Estimate scattered light from the gap and
      // rest depth behind the lip. Keep the sealed mouth and beard unchanged.

      float inner=smoothstep(12.,23.,x)*(1.-smoothstep(40.,48.,x));
      float seam=1.-smoothstep(9.,21.,abs(along));
      float cavity=(1.-smoothstep(78.,95.,R.z))*(1.-smoothstep(.13,.6,occ));
      float lining=seam*inner*cavity*reach;
      float frontal=smoothstep(-.35,.82,dot(l,turn[2]));
      vec3 source=1.22*fillColor+keyColor*(.13+.16*frontal);
      vec3 diffuse=0.82*vec3(.036,.009,.008)*source;
      rgb+=lining*max(vec3(0.),diffuse-rgb);
      // Keep the outside highlight continuous during fast closures.
      // At high key intensity the existing side light already models
      // this reflection. Fade out the extra shading as it takes over.
      float sideResponse=smoothstep(1.18,2.,keyColor.r);
      float rollOut=.78*(1.-smoothstep(.18,1.,sideResponse))*smoothstep(.16,1.,keyColor.r);
      float limit=lipDrive*colorAmount*rollOut*(1.-smoothstep(18.,28.,x))*smoothstep(83.,103.,R.z);
      float lower=smoothstep(-.64,1.85,along)*(1.-smoothstep(9.,15.,along+.011*u*u));
      float upper=smoothstep(-10.,-6.,along-.008*u*u)*(1.-smoothstep(-2.,.42,along));
      float relative=dot(turn[0],l);
      float angle=smoothstep(.9,6.4,u*relative);
      float incidence=smoothstep(-.43,.56,dot(baseNormal,l));
      float lit=angle*(.54+.46*incidence);
      float pad=exp(-.014*(x-9.4)*(x-9.4));
      float wet=exp(-.083*(along-3.93)*(along-3.93));
      float bend=.43*noise(vec2(.51*u,.63*along));
      float ridge=noise(vec2(1.1*u-.092*along+bend,along*.17));
      float fleck=noise(vec2(u*1.35,along*1.13));
      float roll=clamp(.69+1.32*(1.41*ridge+.8*fleck-1.09),.12,1.43);
      float lateral=lit*pad*(.48+.52*keyVis);
      float shelter=limit*(1.-1.06*lateral)*smoothstep(.07,.43,coverage);
      rgb*=1.-shelter*vec3(.87,1.,1.03)*0.46*(lower+.58*upper);
      vec3 glancing=keyColor*vec3(.139,.079,.065)*lateral*0.54;
      float caustic=limit*(lower*(.38+.95*wet)+0.69*upper);
      rgb+=glancing*caustic*roll;
      // Upper vermilion absorbs more green in the shallow trough.
      // A curving, hydrated edge catches the key near the philtrum.
      float peak=7.14+1.93*exp(-.12*pow(abs(x-5.4),2.))-.0097*x*x;
      float signedDist=along+peak;
      float curve=1.-smoothstep(11.,23.,x);
      float leaf=curve*smoothstep(-1.3,2.1,signedDist)*(1.-smoothstep(-2.1,1.,along));
      float border=curve*exp(-0.654*signedDist*signedDist);
      float ridgeWeight=smoothstep(-.34,.42,dot(turn[2],v))*(.42+.58*keyVis);
      float core=lipDrive*colorAmount*smoothstep(92.,108.,R.z)*smoothstep(.13,.61,coverage);
      // The lip rolls out of the shadow of the ridge when the
      // mouth opens. At grazing keys the main lip response takes over.
      float hem=core*(1.-smoothstep(4.,8.,opening))*(1.-sideResponse);
      float wetness=.67+.33*ridge;
      vec3 lipFill=(.63*fillColor+.37*keyColor)*(.68+.32*incidence);
      vec3 returnFlux=lipFill*vec3(1.,.73,.68);
      rgb*=1.-hem*leaf*vec3(0.32,1.,.57)*(.29);
      rgb+=hem*border*returnFlux*ridgeWeight*wetness*(.031);
      float creaseLine=exp(-.71*along*along)*curve;
      rgb*=1.-hem*creaseLine*(.55);
      float lobe=exp(-.013*(x-10.)*(x-10.))*smoothstep(.12,1.2,along)*(1.-smoothstep(7.,13.,along+.009*u*u));
      float contactFilm=hem*lobe*(.25+.75*lit)*wetness;
      rgb*=1.-hem*lower*curve*vec3(0.32,.62,1.)*(.09);
      rgb+=contactFilm*lipFill*vec3(1.,.72,.85)*(.002);
      // A broad source is reflected off the exposed vermilion, even
      // in the shadow of the top lip. Follow the moving fold in rest
      // coordinates and the measured photograph coverage. The nearer
      // side already receives a bright, grazing highlight.
      // When both lips roll up over the teeth the wet surface
      // turns away from the viewer and the upper fold opens.
      float high=smoothstep(3.1,7.2,lipExposure);
      float filmWeight=core*curve*(1.-.44*lit)*(1.-.48*sideResponse)*(1.-0.87*high);
      float margin=filmWeight*lower;
      float grain=mix(1.,wetness*(.71+.49*wet),0.52);
      vec3 sheen=(.96*fillColor+.14*keyColor)*vec3(1.,.88,1.);
      rgb=mix(rgb,rgb*vec3(.96,1.03,1.24),margin*0.16);
      rgb+=sheen*margin*0.019*grain;
      // The inverse upper slope faces the occluded side of the mouth.
      rgb*=1.-0.23*filmWeight*upper*(1.-.92*sideResponse)*vec3(.39,1.,.76);


    }
  #endif
    // End vermilion study
  #if defined(WISP) || defined(COIFFURE)
    // Broad scattering across a short, silver coat. Use the same rest
    // directions on the opaque curls, the loose ends and their live LOD.
    if(roomOn && !clay && !longHair && shortness>.0 && combed<1. && gray>.02 && incidentAmount<1.){
      vec3 axis=normalize(R-vec3(0.,15.,-3.));
      vec3 pole=turn*axis;
      float coat=sat(build-6.)*(1.-incidentAmount)*shortness*(1.-combed)*
          smoothstep(.02,.082,gray)*smoothstep(-14.,21.,R.y);
      float keyRatio=smoothstep(1.22,2.07,keyColor.g);
      float across=dot(l,turn[0]);
      float along=dot(v,turn[0])*across;
      float facing=smoothstep(-.11,.65,dot(pole,v));
      float shadow=1.-smoothstep(-.26,.47,dot(pole,l));
      float front=smoothstep(.01,.64,axis.z);
      float side=smoothstep(.33,.86,abs(axis.x));
      float top=smoothstep(.37,.89,axis.y);
      float glint=smoothstep(.21,.92,dot(pole,normalize(l+v)));
      float bank=clamp(-.72*across*axis.x,-.5,.5);
      // Low order angular fit. Bound the correction in log irradiance
      // so it stays positive as the far side rotates into shadow.
      float diffuse=-.080+.18*front-.069*top+.822*facing-.391*glint+.314*shadow
          -bank*(.50+.673*front+.60*top)-.878*facing*shadow
          -side*(.479*top+.671*facing)-.441*top*front
          +along*(.503-.06*shadow-.15*front-.79*side-.579*facing+.317*top-.203*along
                 +bank*(.191+.123*front+.045*top)-.183*side*shadow);
      float direct=.392+.113*front+.061*top-.043*facing-.494*glint-.245*shadow
          +bank*(.092+.086*front+.143*top)+.139*facing*shadow
          +side*(.046*facing-.22*front-.089*top)-.185*top*front;
      float scatter=clamp(mix(diffuse,direct,keyRatio),-.63,.63);
      float turnLight=0.;
      #ifdef CURL_VOLUME
        // Keep the small, curved highlights separate from illumination
        // shared by an entire lock. Both samples follow the groom.
        vec3 p=R/36.;
        float band=texture(turnsMap,p,.15).r-texture(turnsMap,p,1.55).r;
        turnLight=(.61+.22*keyRatio)*(.17+1.44*facing)*clamp(6.*band,-.82,1.27);
      #endif
      #ifdef WISP
        // The half vector is perpendicular to the brightest fiber.
        float alignment=abs(dot(normalize(fiberAxis),normalize(l+v)));
        turnLight=1.19*(.69-smoothstep(.02,.47,alignment));
        // Integrate the unresolved shine of adjacent shafts.
        vec3 average=vec3(.124,.121,.127)*(.52*fillColor+.43*keyColor*(.75-.49*shadow)+.22*rimColor);
        rgb=mix(rgb,average,coat*(quick?.115:.085));
      #endif
      // More independent highlights survive on full-density fibers.
      // Keep their integrated energy close to the playback result.
      float lift=(quick?.013+.066*keyRatio:.018-.154*keyRatio)+.195*keyRatio*bank;
      if(!quick)turnLight*=.88;
      // Silver tips seen against neighboring curls receive diffuse
      // light from above. Preserve the spaces between the locks.
      float crest=top*(1.-side);
      float shelter=crest*(1.-keyRatio)*(.3+.70*shadow);
      float local=dot(rgb,vec3(.242,.678,.080));
      float level=(local-.117)/(max(.0,local)+.092);
      float exposedEdge=(1.-facing)*side*top;
      float cover=(0.28)*shelter*(level-.11);
      scatter+=clamp(cover+.17*exposedEdge,-.27,.34);
      rgb*=exp(coat*1.05*scatter)*clamp(1.+coat*(turnLight+lift),.21,2.48);
    }
  #endif
  #if defined(COIFFURE) && defined(CURL_VOLUME)\n    // Keep the later alpha terms for transmission at glancing angles,
    // gaps and the hairline. Only the final lighting is constant.
    #ifdef BUNDLE_ONLY
      rgb=bundleLight;
    #else
      rgb=mix(rgb,bundleLight,wool);
    #endif
    if(wool>0.){
      // Through a shallow patch over the scalp the path inside the
      // volume is longer than it is at the very tips. Attenuate the
      // transmission from the scalp before the outermost loose hair.
      vec3 hairAxis=normalize(R-vec3(0.,15.,-3.));
      float viewCos=dot(v,turn*hairAxis);
      float cover=wool*smoothstep(.61,.94,shortness)*(1.-combed)
          *smoothstep(-6.,30.,R.y)*(1.-smoothstep(.33,.59,viewCos));
      float deep=smoothstep(-.17,0.095,viewCos);
      float solid=smoothstep(.04,.61,alpha);
      float thicker=alpha+0.76*(1.-alpha)*solid*deep;
      float raggedTip=1.-smoothstep(-.14,0.13,viewCos);
      float layer=mix(alpha,thicker,cover)*(1.-0.13*cover*raggedTip);
      alpha=clamp(layer,.0,1.);

    }\n  #endif\n  #ifdef TUFT_LIGHT
    // Treat several turns as a single patch of exposed hair. The two
    // geometric layers share the same chart and rotate with the skull.
    if(roomOn && mode==0 && incidentAmount<.63 && gray>.027){
      vec3 axis=normalize(R-vec3(0.,15.,-3.));
      vec3 pole=vec3(.0,.759257,.650791);
      float radius=sqrt(2./max(.12,1.+dot(axis,pole)));
      vec2 uv=vec2(axis.x,dot(axis,vec3(0.,pole.z,-pole.y)))*(radius*1.42);
      float viewCos=dot(turn*axis,v);
      float middle=smoothstep(0.083,0.083+.29,viewCos)*smoothstep(3.,36.,R.y);
      float dense=smoothstep(.61,.94,shortness);
      float curlStrength=mix(.59*smoothstep(.42,.96,tuftCoil),1.,dense);
      float weight=(1.-combed)*curlStrength*smoothstep(.027,.074,gray)*
                   smoothstep(.76,1.,build-6.)*(1.-smoothstep(.0,.63,incidentAmount));
      float high=smoothstep(1.22,2.07,keyColor.g);
      float support=max(tuftLeft.z,tuftRight.z);
      vec3 band=mix(tuftLeft,tuftRight,smoothstep(-.08,.08,axis.x));
      float curve=abs(axis.x);
      float d=(curve-band.x)/(band.y*1.32);
      // The brightest tips are part way through the turn. Approaching
      // the forehead, expose dark roots at the bottom of the same curl.
      float z=(axis.z-0.422)/0.126;
      float forward=exp(-.61*z*z);
      float arch=exp(-.66*d*d)*mix(band.z,support,.64*dense);
      float shelter=exp(-18.*curve*curve)*support;
      float shine=smoothstep(.28,.78,axis.y);
      float direct=dot(l,turn[0])*axis.x;
      // Backlit tips receive a large proportion of their light from
      // neighboring silver fibers. The root layer is more directional.
      float side=clamp(1.-2.23*direct,.19,1.65);
      float lift=1.36*forward*arch*mix(1.,side,dense*(1.-.38*high));
      float dark=forward*shelter*0.53;
      float wave=clamp((textureLod(tuftMap,uv*.43,2.66).r-.49)*4.51,-.83,1.);
      float grain=wave*(0.255*support+0.35*arch*forward);
      float level=dot(rgb,vec3(.24,.67,.09));
      float local=clamp((level-.119-.046*high)/(level+.065),-.89,1.);
      float glint=0.072*max(.0,local);
      float boost=lift*(1.-glint*.8)*mix(1.,0.8,high);
      float shade=dark*(1.+.7*local)*dense;
      float halo=.046*high-(.056+.124*(1.-high)*(1.-.48*forward*arch))*dense;
      float gain=(boost-shade+grain+support*(halo-glint+.20*0.072))*middle;
      // Occlusion on the upper side of the scalp, before the roll
      // toward the front hairline. Taper out before the silhouette.
      float bed=smoothstep(.025,.32,viewCos)*(1.-smoothstep(.19,.46,axis.z));
      float flank=1.-smoothstep(.48,.83,curve);
      float rootFlux=1.2*direct-0.52*exp(-7.8*curve*curve);
      gain+=bed*support*flank*dense*mix(rootFlux,.25*direct,high);
      rgb*=exp(weight*shine*clamp(gain,-.86,1.22));
    }
  #endif
  #ifdef WISP
    if(!longHair && roomOn && mode==0 && !clay && gray>.02 && shortness>.03 && incidentAmount<1.){
      vec3 axis=normalize(R-vec3(0.,15.,-3.));
      float edge=1.-smoothstep(.035,.44,abs(dot(turn*axis,v)));
      float crest=smoothstep(.24,.81,axis.y);
      float silk=shortness*(1.-combed)*smoothstep(.02,.075,gray)*sat(build-6.)*(1.-incidentAmount);
      float direct=smoothstep(1.22,2.07,keyColor.g);
      float weight=silk*crest*edge;
      float relief=mix(.45,1.,silver);
      // Integrate the bright backdrop over a cone instead of sampling
      // the framebuffer. Transmission and silver scatter are continuous
      // through camera turns and fade out under the fitted photo light.
      vec3 incoming=behindCurl(P);
      float radiance=dot(incoming,vec3(.24,.67,.09));
      float window=smoothstep(.25,.82,radiance);
      float back=max(window*0.99,direct);
      float grazing=1.-smoothstep(.111,.516,abs(dot(turn*axis,v)));
      float energy=silk*crest*grazing*back;
      alpha*=1.-.946*energy;
      rgb+=energy*relief*mix(.39,.13,direct)*incoming*incoming;
      rgb*=1.-weight*(1.-back)*0.25;
      // Keep the brightest part of each curl on the explicit strands.
      // Treat the projected diameter independently from its reflectance.
      vec3 rimHalf=normalize(v+rim);
      vec3 dome=turn*axis;
      float facing=max(.0,dot(dome,rimHalf));
      float sideShine=exp2(15.0*(facing-1.));
      float opening=smoothstep(-0.451,-0.298,-dot(turn[2],l));
      float sideLight=opening*smoothstep(-.78,-.17,dot(v,rim));
      float exposureR=smoothstep(-.27,.53,dot(dome,rim));
      float axisAngle=dot(normalize(fiberAxis),rimHalf);
      float specularR=exp(-9.*axisAngle*axisAngle);
      float tips=mix(0.19,1.,silver)*mix(.42,1.,vUv.y);
      float returnR=silk*(1.-direct)*sideShine*exposureR*sideLight*
             smoothstep(-.055,.23,dot(dome,v))*(0.35+(1.-0.35)*
             smoothstep(.12,.68,1.-abs(dot(dome,v))));
      float bounced=returnR*(.65+.71*specularR);
      rgb+=rimColor*vec3(1.23,.961,.77)*(0.096*bounced*tips);
      float faceTips=silk*smoothstep(.55,.89,axis.y)*smoothstep(.19,.59,axis.z)
         *smoothstep(.15,.48,dot(dome,v));
      rgb*=1.-0.45*faceTips*silver;
      // Side light travels further along the tangents of small silver
      // loops on the warm edge of the face than in the interior volume.
      float nearEar=smoothstep(45.,71.,abs(R.x))*(1.-smoothstep(36.,78.,R.y))*
          smoothstep(2.,36.,R.z);
      float strand=nearEar*silk*(1.-direct);
      float lipLight=exposureR*sideLight;
      float cuticle=.24+.76*specularR;
      float occasional=smoothstep(.35,.75,fract(19.07*vUv.x+5.46*vUv.y));
      float pigment=mix(.12,1.,silver)*mix(.35,1.,sat(vUv.y))*(.26+.96*occasional);
      float tip=lipLight*cuticle*0.1390+0.0170*(.42+.58*cuticle);
      rgb+=strand*pigment*tip*rimColor*vec3(1.27,1.02,.84);
      rgb*=1.+strand*vec3(.13,.01,-.089);
      alpha*=1.+0.4000*strand*pigment*(.16+.84*lipLight);
      float sideBank=nearEar*silk;
      float graze=smoothstep(.1,.53,abs(dot(dome,v)));
      float glare=sideBank*direct;
      float behind=smoothstep(.43,.83,radiance);
      alpha*=1.-0.39*glare*(1.-graze)*(.3+.7*behind);
      rgb*=1.-0.38*glare*graze*(.41+.59*silver);
      // Roots between the larger loops remain dark and chromatic.
      float deep=1.-smoothstep(.20,.70,fract(47.74*vUv.x+2.72*vUv.y));
      rgb*=exp(-0.36*strand*(.30+.70*deep)*vec3(.74,.96,1.19));

      // Short gray strands still receive the key at the base
      // of the visible bank. Avoid counting the same irradiance
      // again as light returning from the tips.
      float litCoil=smoothstep(-.13,.51,dot(dome,l));
      float tangentBand=silk*smoothstep(47.,74.,abs(R.x))*
             (1.-smoothstep(43.,81.,R.y))*smoothstep(-12.,27.,R.z);
      float pathLoss=tangentBand*(1.-direct)*(1.-.28*lipLight)*
                  (0.23+0.72*litCoil)*(.62+.38*silver);
      rgb*=exp(-pathLoss*vec3(1.13,.99,.87));
      // Newly exposed loops can face the incident light even where
      // the short cap lies in shadow. Preserve the local gray level.
      // At the far side of the head we see the top of the bend
      // against the room. Through the top, fewer fibers absorb the key
      // before it exits. Ease the response over both halves of the head.
      float recession=1.-smoothstep(-.24,.17,sign(R.x)*dot(v,turn[0]));
      float arc=1.-smoothstep(-.08,.64,dot(dome,v));
      float highEdge=recession*arc;
      float weightOut=silk*direct*smoothstep(51.,72.,abs(R.x))*
          (1.-smoothstep(40.,75.,R.y))*smoothstep(-14.,21.,R.z);
      float densitySide=mix(1.0,1.-1.25,highEdge);
      rgb*=exp(-.977*weightOut*(.51+.49*silver)*densitySide);
      float exitance=weightOut*highEdge*(.34+.66*behind);
      rgb+=0.62*exitance*incoming*incoming*(.41+.59*silver);
      alpha*=1.-0.47*exitance;


    }
  #endif
  if(mode==2)rgb=vec3(.083,.119,.13)*(.5+.5*sat(nl));
  #ifdef STRAND_LIGHT
    litFiber=vec4(display(rgb*exposure),alpha);
  #else
    gl_FragColor=vec4(display(rgb*exposure)+.007*(hash(gl_FragCoord.xy)-.5),alpha);
  #endif
}`
export function material(kind, shared, extra = {}) {
  return new T.ShaderMaterial({
    uniforms: { ...shared, ...extra },
    vertexShader: vert,
    fragmentShader: frag,
    side: ['brows', 'lashes', 'fiber', 'hair', 'cloth'].includes(kind) ? T.DoubleSide : T.FrontSide,
    defines: { [kind.toUpperCase()]: 1 },
  })
}
// A ribbon may cover a fraction of a pixel yet invoke an expensive
// lighting program on an entire fragment quad. For CPU playback reuse
// the same lighting source at strand nodes. The pixel stage still
// integrates the ribbon profile and computes the precise reveal mask.
export function playFiber(source) {
  const mat = material('fiber', source.uniforms)
  mat.defines = { ...source.defines, STRAND_LIGHT: 1 }
  mat.transparent = true
  mat.depthWrite = false
  mat.forceSinglePass = true
  mat.vertexShader = vert + '\n' + frag
  mat.fragmentShader =
    funcs +
    `
 varying vec4 litFiber;
 varying vec2 coverage, vUv;
 uniform float build;
 #ifdef WISP
 varying vec3 R;
 uniform vec2 trim;
 uniform bool longHair;
 #endif
 void main(){
  float filament=(smoothstep(-.765,.765,coverage.x+coverage.y)-
      smoothstep(-.765,.765,coverage.x-coverage.y));
  if(build<4.+vUv.x*.98)discard;
  #ifdef WISP
  float alpha=filament*(longHair?.77*(1.-smoothstep(174.,247.+19.*vUv.x,-R.y+mix(trim.x,trim.y,smoothstep(-54.,54.,R.x))*(1.-0.29*(1.-smoothstep(-68.,6.,R.z))))):.87);
  // Sparse short curls need nearly full pixel coverage along the rim.
  // Long locks still use a denser continuous surface behind each wisp.
  alpha*=longHair?.49:.98;
  if(alpha<.013)discard;
  #else
  float alpha=.61*filament;
  if(alpha<.006)discard;
  #endif
  gl_FragColor=vec4(litFiber.rgb+.007*(hash(gl_FragCoord.xy)-.5),alpha*litFiber.a);
 }`
  return mat
}
export function backdrop(shared) {
  const mat = new T.ShaderMaterial({
    uniforms: shared,
    depthWrite: false,
    depthTest: false,
    vertexShader: `varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,1.,1.);}`,
    fragmentShader:
      funcs +
      `varying vec2 st;uniform vec3 bgA,bgB;uniform float exposure;
    uniform bool roomOn;uniform float build;
    uniform sampler2D room;
    uniform vec4 pano;
    uniform vec3 roomLens;
    void main(){
      vec2 p=st-vec2(.49,.44);
      float light=exp(-dot(p,p)*3.5);
      vec3 col=mix(bgA,bgB,light)*(.86+.23*st.x-.14*st.y);
      float lit=sat(build-6.);
      col=mix(vec3(.086,.094,.104)+light*.072,col,lit);
      vec3 studio=col;
      if(roomOn && lit>0.){
        vec2 v=(st-vec2(.5+roomLens.y,.5))*vec2(pano.z,1.)*roomLens.x;
        float y=sin(pano.y),c=cos(pano.y);
        vec3 ray=normalize(vec3(v.x,c*v.y-y,c+y*v.y));
        vec2 envUV=.5+vec2((atan(ray.x,ray.z)-pano.x)/6.283185,asin(ray.y)/3.14159);
        float lod=pano.w*(roomLens.z>.5?2.72:5.4);
        vec2 stepUV=pano.w*exp2(lod)*vec2(.0012,.0024);
        if(roomLens.z>.5)stepUV*=roomLens.z>1.5?2.4:2.07;
        col=textureLod(room,envUV,lod).rgb*4.;
        for(int i=0;i<8;i++){
          float a=float(i)*.785398;
          col+=textureLod(room,envUV+stepUV*vec2(cos(a),sin(a)),lod).rgb;
        }
        if(roomLens.z<.5)col=max(vec3(.0),(col/12.-.42)*1.22+.39)*(.90+.1*light);
        else{
          vec3 raw=col/12.;
          // Compress highlights into the display range. The office panorama
          // has its own display response. Keep its linear light probe intact.
          bool desk=roomLens.z<1.5;
          float grey=dot(raw,vec3(.299,.587,.114));
          vec3 source=mix(vec3(grey),raw,desk?.92:.86);
          vec3 delta=source-.5;
          col=desk?source*1.625-vec3(.065,.032,.032)-.86*delta*delta:
            source*1.927-vec3(.128,.085,.079)-1.497*delta*delta;
          float white=desk?.989:1.009;
          float knee=desk?.041:.119;
          float black=desk?.091:.116;
          // Quadratic blends approximate the toe and shoulder with
          // continuous slopes, retaining contrast around mid-grey.
          vec3 upper=max(vec3(0.),1.-abs(white-col)/(2.86*knee));
          col=min(vec3(white),col)-(.715*knee)*upper*upper;
          vec3 lower=max(vec3(0.),1.-abs(black-col)/.158);
          col=max(vec3(black),col)+.0395*lower*lower;
          col=clamp(col,0.,1.);
        }
      }
      col=mix(studio,col,lit);
      gl_FragColor=vec4(col*pow(exposure,.3)+.015*(hash(gl_FragCoord.xy)-.5),1.);
    }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return mesh
}
