// What glasses are made of: acetate (plain, tortoiseshell or see-through) and metal as an ordinary opaque surface, lenses and nose pads blended over the finished picture in the hair pass, so brows and lashes stay visible behind them.
import { Program } from '../core/gl.js';
import { MeshMaterial } from '../core/renderer.js';
const lin = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); };
/** Mirror colour and roughness; a coat of paint replaces both. */
export const METALS = { gold: [.94, .69, .36, .2], silver: [.86, .87, .88, .2], rose: [.93, .62, .49, .2], gunmetal: [.27, .28, .30, .26], black: '#0b0b0c' };
const VERT = `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aT;uniform mat4 uM,uMP;out vec4 vT;`;
const GEO = `${VERT}
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){P=(uM*vec4(aP,1.)).xyz;Q=(uMP*vec4(aP,1.)).xyz;N=mat3(uM)*aN;uv=vec2(0);vT=aT;}`;
/* light on something small and shiny just in front of a face: the room, the lamps, and the skin behind it as a warm reflection */
const LIGHT = `
uniform vec3 uFace,uSkin; /* the way the head looks, the colour of this person's skin */
vec3 glint(vec3 N,vec3 V,vec3 P,vec3 F0,float rough,float ao,float sh[4]){float NoV=saturate(dot(N,V))+1e-3;vec3 R=reflect(-V,N);vec2 e=envBRDF(rough,NoV);vec3 k=F0*e.x+e.y;float into=smoothstep(.15,-.45,dot(R,uFace));
 vec3 room=envSpecular(R,rough)*specShadow(R,rough,sh),skin=uSkin*.35*envSpecular(uFace,1.);vec3 s=mix(room,skin,into*(1.-.35*F0.g))*k*specOcc(NoV,ao,rough);
 for(int i=0;i<lightCount();i++){if(uLCol[i].w<.5)continue;vec3 L=uLDir[i].xyz,H=normalize(L+V);float nl=saturate(dot(N,L)),a=max(rough*rough,uLDir[i].w*.25);if(nl>0.)s+=uLCol[i].rgb*nl*sh[i]*min(D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a),60.)*F_Schlick(F0,saturate(dot(H,V)));}return s;}
`;
const FRAME = `in vec4 vT;uniform vec4 uBody,uMark,uMetal,uPaint; /* acetate + pattern, second colour + see-through, mirror + roughness, paint + how much */ uniform float uShow;
${LIGHT}
void clip_(){if(uShow<1.&&ign(gl_FragCoord.xy,uTime.z)>=uShow)discard;}
/* cloudy amber and brown, in millimetres of the sheet it was cut from */
float cloud(vec3 q){q*=vec3(.105,.15,.12);q+=1.1*vec3(vnoise(q*1.3+7.),vnoise(q*1.3+31.),0.);return vnoise(q)*.62+vnoise(q*2.3+11.)*.28+vnoise(q*5.1+3.)*.10;}
void surface(inout Out o){vec3 N=normalize(vN),V=normalize(uCam.xyz-vP);int m=int(vT.w+.5);float ao=screenAO(gl_FragCoord.xy)*hairAmbient(vP,N),nz=ign(gl_FragCoord.xy,uTime.z),sh[4];for(int i=0;i<4;i++)sh[i]=1.;vec3 d=envDiffuse(N)*ao,b=envDiffuse(-N)*ao;
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz;float nl=dot(N,L);sh[i]=shadow(i,vP,nl>0.?N:-N,nz,.0025)*hairShadow(vP,L,nz,.002);vec3 c=uLCol[i].rgb*sh[i]/PI;d+=c*saturate(nl);b+=c*saturate(-nl);}
 vec3 base,F0,dx=dFdx(N),dy=dFdy(N);float rough,wide=min(.5*(dot(dx,dx)+dot(dy,dy)),.12); /* thin wires: a highlight never narrower than a pixel */
 if(m==1){base=uPaint.rgb*uPaint.a;F0=mix(uMetal.rgb,vec3(.045),uPaint.a);rough=sqrt(sqrt(pow(mix(uMetal.a,.3,uPaint.a),4.)+wide));vec3 h=d*base;o.specular=h+glint(N,V,vP,F0,rough,ao,sh);}
 else{base=uBody.rgb;float t=uMark.a;if(uBody.a>.5&&uBody.a<1.5){float c=cloud(vT.xyz+(vT.w>2.5?40.:0.));base=mix(uMark.rgb,uBody.rgb,smoothstep(.42,.70,c));base*=.8+.5*smoothstep(.55,.8,c);t*=smoothstep(.40,.65,c);}
  o.specular=mix(d,.55*d+.75*b,t)*base+glint(N,V,vP,vec3(.045),sqrt(sqrt(.0007+wide)),ao,sh);}
 o.diffuse=vec3(0);o.sss=0.;o.albedo=base;o.N=N;}`;
const LENS_VS = `${VERT}out vec3 vP,vN;out vec4 vC,vQ;void main(){vec4 p=uM*vec4(aP,1.);vP=p.xyz;vN=mat3(uM)*aN;vT=aT;gl_Position=uVP*p;vC=uVPnj*p;vQ=uPrevVP*(uMP*vec4(aP,1.));}`;
/* Premultiplied: rgb = what the glass adds, a = how much it takes away of what lies behind. A coloured lens also adds the difference between its colour and grey, from the finished picture of the skin behind. */
const LENS_FS = `uniform mat4 uM;in vec3 vP,vN;in vec4 vC,vQ,vT;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;uniform sampler2D tDiff,tSpec,tAlb,tRoom;uniform vec4 uTint,uBody,uMark,uBg;uniform float uShow,uStain;
${LIGHT}
/* what is behind, before hair. Its colour cast through tinted glass is laid on in a second round (uStain), only where hair leaves it open */
vec3 behind(vec3 V){ivec2 q=ivec2(gl_FragCoord.xy);vec4 al=texelFetch(tAlb,q,0);vec4 b=texture(tRoom,gl_FragCoord.xy/vec2(textureSize(tAlb,0)));return al.a>500.?mix(uBg.rgb,b.rgb*uEnvRot.z+b.a*envSpecular(-V,.2)/* the level floor is not in that picture: roughly its colour will do */,uBg.w):texelFetch(tDiff,q,0).rgb*al.rgb+texelFetch(tSpec,q,0).rgb;}
void main(){if(uShow<1.&&ign(gl_FragCoord.xy,uTime.z)>=uShow)discard;vec3 N=normalize(vN),V=normalize(uCam.xyz-vP),add;float a,sh[4];for(int i=0;i<4;i++)sh[i]=1.;int m=int(vT.w+.5);
 if(m==9){bool front=dot(N,V)>0.;if(!front)N=-N;float NoV=saturate(dot(N,V)),fr=pow5(1.-NoV),r=vT.z;vec3 R=reflect(-V,N),N2=normalize(N-.09*mat3(uM)*vec3(vT.xy,0.)*(front?1.:-1.)),R2=reflect(-V,N2);
  /* coated glass: a faint reflection of the room on both faces, slightly green, brighter only at a flat angle */
  vec3 e1=min(envSpecular(R,.05),vec3(9.)),e2=min(envSpecular(R2,.05),vec3(9.)),dark=vec3(1.+1.6*uTint.a),k1=mix(vec3(.011,.014,.016)*dark,vec3(1.),fr),k2=mix(vec3(.006,.010,.008)*dark,vec3(.6),fr);float open=smoothstep(-.5,.1,dot(R,uFace)*(front?1.:-1.)+(front?0.:.6));
  add=(e1*k1+e2*k2)*open;for(int i=0;i<lightCount();i++){if(uLCol[i].w<.5)continue;vec3 L=uLDir[i].xyz,H=normalize(L+V);float nl=saturate(dot(N,L)),g=max(.004,uLDir[i].w*.2);add+=uLCol[i].rgb*nl*min(D_GGX(saturate(dot(N,H)),g)*V_Smith(NoV+1e-3,nl,g),400.)*(.02+.98*fr);}
  float edge=smoothstep(.955,.995,r);vec3 T=uTint.rgb*(.965-.25*fr)*(1.-.16*edge);float t=dot(T,vec3(1./3.));a=1.-t;if(uStain>0.){o0=vec4(uTint.a>0.?behind(V)*(T/t-1.):vec3(0),0);o1=vec4(0);return;}}
 else{if(dot(N,V)<=0.)discard;float NoV=saturate(dot(N,V)),nz=ign(gl_FragCoord.xy,uTime.z);vec3 d=envDiffuse(N),b=envDiffuse(-N);for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz;float nl=dot(N,L);sh[i]=shadow(i,vP,nl>0.?N:-N,nz,.0025)*hairShadow(vP,L,nz,.002);vec3 c=uLCol[i].rgb*sh[i]/PI;d+=c*saturate(nl);b+=c*saturate(-nl);}
  float rim=(1.-NoV)*(1.-NoV);vec3 base=m==4?vec3(.62,.70,.68):m==2?vec3(.66,.64,.60):uBody.rgb;if(m==0||m==3){/* coloured through and through: deeper where one looks along it */vec3 T=pow(base/max(base.r,max(base.g,base.b)),vec3(.55+1.1*rim))*(.80-.5*rim)*uMark.a;float t=dot(T,vec3(1./3.));if(uStain>0.){o0=vec4(behind(V)*(T/t-1.),0);o1=vec4(0);return;}a=1.-t;add=(.35*d+.65*b)*base*.22;}else{if(uStain>0.)discard;a=m==4?.30+.4*rim:.24+.45*rim;add=(.45*d+.7*b)*base*a;}add+=glint(N,V,vP,vec3(m==2?.03:.045),m==2?.3:.14,1.,sh);}
 o0=vec4(add,a);o1=vec4((vC.xy/vC.w-vQ.xy/vQ.w)*.5,-(uView*vec4(vP,1.)).z,1.)*a;}`;
const SHADE_VS = `${VERT}uniform int uLight;void main(){vT=aT;gl_Position=uLMat[uLight]*(uM*vec4(aP,1.));}`, SHADE_FS = `in vec4 vT;uniform float uStop,uShow;void main(){float s=(vT.w>8.5?uStop:.4)*uShow;if(hash1(uint(gl_FragCoord.x)*7919u+uint(gl_FragCoord.y)*104729u+uint(uTime.z)*31u+uint(uTime.w)*131u)>s)discard;}`;

/** look: {color, metal, tint, tintColor} as entries of COLORS and TINTS. */
export function lookOf({ color, coated, tint, tintColor }) {
  const own = METALS[color.metal], paint = typeof own === 'string' ? own : coated && color.coat ? color.acetate : null, c = lin(tintColor.swatch), mx = Math.max(...c), k = Math.min(1, Math.max(0, tint));
  return { uBody: [...lin(color.acetate || '#141416'), color.pattern || 0], uMark: [...lin(color.second || color.acetate || '#141416'), color.clear || (color.pattern ? .8 : 0)], uMetal: Array.isArray(own) ? own : METALS.gunmetal, uPaint: [...lin(paint || '#000000'), paint ? 1 : 0], uTint: [...c.map(v => ((v / mx) ** .7 * .25) ** (k * 1.15)), k], uStop: k > .02 ? 1 - .25 ** (k * 1.05) * .95 : 0 };
}
/** g: the module; g.frame and g.lens are {vao, count}, g.uniforms() the matrices, colours and how far the glasses have appeared. */
export function createGlass(engine, g) {
  const gl = engine.gl, draw = m => { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null); }, on = () => g.shown > 0;
  const frame = new MeshMaterial(engine, { name: 'glasses', vertex: GEO, fragment: FRAME, clip: true, uniforms: () => g.uniforms(), draw: () => draw(g.frame), visible: on });
  const pLens = new Program(gl, 'glasses/lens', engine.prefix + LENS_VS, engine.prefix + LENS_FS), pShade = new Program(gl, 'glasses/shade', engine.prefix + SHADE_VS, engine.prefix + SHADE_FS);
  // dark lenses and see-through frames let part of the light through: every frame another random part
  const shade = { name: 'glasses shade', visible: () => on() && (g.look.uStop > 0 || g.clear), draw(e, pass, shared) { if (pass !== 'SHADOW') return; gl.disable(gl.CULL_FACE); pShade.use(shared).set(g.uniforms()); draw(g.lens); gl.enable(gl.CULL_FACE); } };
  const lens = { name: 'glasses lens', kind: 'hair', visible: on, drawHair(e, shared) { const R = e.rt; gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); pLens.use(shared).set({ ...g.uniforms(), tDiff: R.sss.tex[0], tSpec: R.g.tex[1], tAlb: R.g.tex[2], tRoom: e.room.out?.[0] || e.black, uBg: [...e.params.backdropColor, e.params.backdrop === 'room' ? e.params.layers.room : 0], uStain: 0 }); draw(g.lens); if (g.look.uStop > 0 || g.clear) { gl.blendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ZERO, gl.ONE); pLens.set({ uStain: 1 }); draw(g.lens); } gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); } };
  for (const m of [frame, shade, lens]) { m.views = ['skin', 'muscles']; engine.addMaterial(m); } const X = gl.getExtension('KHR_parallel_shader_compile'), all = [...Object.values(frame.prog), pLens, pShade];
  return { frame, shade, lens, /** Whether they can be used without waiting. */ compiled: () => !X || all.every(p => p.ready || gl.getProgramParameter(p.p, X.COMPLETION_STATUS_KHR)) };
}
