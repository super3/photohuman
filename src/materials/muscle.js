// What the muscle view and the bones view are made of: muscles in the colour of their effort, tendons and bones in ivory, the skin that stays on head, hands and feet, and the rest of the skin as a thin shell of glass.
// Loaded with the first look. src/muscles/body.js has the vertices, src/muscles.js decides when.
import { Program, texture } from '../core/gl.js';
import { MeshMaterial } from '../core/renderer.js';
import { VERTEX } from '../shaders/common.glsl.js';
import { keepSkin } from '../muscles/anatomy.js';
import { SCALE } from '../motion/strength.js';

// Bright colours need hardly any tint of their own: in the shade the way back through the film curve shows two to three times as much of it.
const REST = .03, TENDON = '#bdbab0', BONE = '#d8d2c2', GRISTLE = '#bdb8a8', TOOTH = '#e4e2dc', luma = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
const lin = hex => [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }), smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }, pale = l => .89 * (1 - .8 * smooth((l - .5) / .4));
/** The film curve of the last pass (post.glsl.js, TONEMAP) at the usual settings, and the same backwards: the light it turns into colour c. */
const film = c => { c = c.map(x => x + .0045); let l = luma(c); c = c.map(x => { x = l + (x - l) * .91; return Math.min(1, x * (1.2236 * x + .0298) / (x * (1.1879 * x + .0492) + .0999)); }); l = luma(c); return c.map(x => l + (x - l) * pale(l)); };
const light = c => { let l = luma(c); const s = pale(l); c = c.map(x => { const y = Math.min(.98, Math.max(0, l + (x - l) / s)), a = 1.2236 - 1.1879 * y, b = .0298 - .0492 * y; return (-b + Math.sqrt(b * b + 4 * a * .0999 * y)) / (2 * a); }); l = luma(c); return c.map(x => Math.max(0, l + (x - l) / .91 - .0045)); };
/** The light that ends up as this colour on the screen. The curve lets no colour through that has hardly any blue: then as much more green that an orange stays an orange and does not turn pink. */
export function toned(hex) {
  const to = lin(hex), c = to.slice(), g = 1 / 2.2, h = v => (v[1] ** g - v[2] ** g) / (v[0] ** g - v[2] ** g); if (film(light(to))[2] > to[2] + .004) for (let i = 0; i < 12; i++) { const o = film(light(c)), b = o[2] ** g; c[1] *= ((b + (o[0] ** g - b) * h(to)) ** 2.2 / o[1]) ** .7; } return light(c);
}
const vec = c => `vec3(${c.map(x => x.toFixed(5)).join()})`, col = h => vec(toned(h));
const VERT = `layout(location=0) in vec2 aFib;layout(location=1) in vec4 aLook;layout(location=2) in uvec4 aWho;uniform sampler2D tAPos,tAPrev,tANrm;uniform vec4 uEff[25];out vec4 vLook;out vec3 vFib,vDir;flat out uint vKind;
float eff(uint g,float none){return g>99u?none:uEff[g>>2][g&3u];}
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){ivec2 t=gt(uint(gl_VertexID));P=texelFetch(tAPos,t,0).xyz;Q=texelFetch(tAPrev,t,0).xyz;vec4 n=texelFetch(tANrm,t,0);N=octDec(n.xy);vDir=octDec(n.zw);uv=vec2(0);vKind=aWho.z;
 float own=eff(aWho.x,-1.),low=eff(aWho.y,own<0.?${Math.sqrt(REST).toFixed(3)}:own);if(own<0.)own=low;vLook=vec4(aLook.xyz,mix(own,low,smoothstep(.25,.75,aLook.y))); /* a sheet of tendon shows the muscle under it */
 vFib=vec3(aFib*1e-4/.0022,aLook.x*7.);}`;
const FRAG = `in vec4 vLook;in vec3 vFib,vDir;flat in uint vKind;uniform float uBare,uFine; /* bones alone; with fibres */
const float AT[${SCALE.length}]=float[](${SCALE.map(s => s[0].toFixed(2)).join()});const vec3 CO[${SCALE.length}]=vec3[](${SCALE.map(s => col(s[1])).join()});
vec3 heat(float d){vec3 c=CO[0];for(int i=1;i<${SCALE.length};i++)c=mix(c,CO[i],saturate((d-AT[i-1])/(AT[i]-AT[i-1])));return c;}
void surface(inout Out o){vec3 N=normalize(vN),V=normalize(uCam.xyz-vP);float v=vLook.x,ten=vLook.y,ao=vLook.z,d=vLook.w,nz=ign(gl_FragCoord.xy,uTime.z),glow=0.,rough=.52,F0=.035;vec3 base;bool bony=vKind>1u;
 if(bony){base=vKind==2u?${col(BONE)}:vKind==4u?${col(TOOTH)}:${col(GRISTLE)};ao=mix(ao,1.,uBare);rough=.6;}
 else{base=heat(d);glow=smoothstep(.3,.9,d);
  float w=max(length(fwidth(vFib)),1e-4),on=uFine*(1.-smoothstep(.5,1.6,w));if(on>0.){float n=.6*vnoise(vFib)+.4*vnoise(vFib*vec3(2.3,2.3,1.5)+9.);base*=1.+.75*(n-.5)*on;ao*=1.-.25*on*(1.-n);}
  float t=vKind==1u?max(.8,ten):smoothstep(0.,.85,ten);base=mix(base,${col(TENDON)},.93*t);glow*=1.-t;}
 float sao=screenAO(gl_FragCoord.xy),shade=(.35+.65*ao)*sao;vec3 e=envDiffuse(N)*shade,k=vec3(0);
 float along=dot(normalize(vDir-N*dot(vDir,N)+1e-5),V),NoV=saturate(dot(N,V))+1e-3;
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz;float nl=saturate(dot(N,L));if(nl>0.&&(uLCol[i].w>.5||uFlags.x>.5))nl*=shadow(i,vP,N,nz,.003);/* lamps of the visitor, and all light of a photo */e+=uLCol[i].rgb*nl*shade/PI;if(nl>0.){vec3 H=normalize(L+V);float a=max(rough*rough,uLDir[i].w*.3);k+=uLCol[i].rgb*nl*shade*D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a)*F_Schlick(F0,saturate(dot(H,V)))*(uLCol[i].w>.5?1.:0.);}}
 vec2 b=envBRDF(rough,NoV);vec3 R=reflect(-V,N);k+=envSpecular(R,rough)*(F0*b.x+b.y)*specOcc(NoV,shade,rough);if(!bony)k*=mix(1.,.3,pow(1.-NoV,2.))*(1.-.7*glow); /* wet flesh would be all glare along its edges, and white light makes an orange pink */
 o.diffuse=e;o.sss=0.;o.albedo=base;o.specular=k*(bony?.6:1.)+base*glow*.25;o.N=N;}`;
/* The rest of the skin as a clear shell: hardly there where one looks straight through it, a little slate where it turns away, and one thin bright line round the body, as wide on the screen however far away somebody stands. */
const SHELL_VS = `${VERTEX}uniform sampler2D tKeep;out vec3 vP,vN;out vec4 vC,vQ;out float vKeep;void main(){uint i=uint(gl_VertexID);vP=geoPos(i);vN=geoNrm(i);vKeep=texelFetch(tKeep,gt(i),0).r;gl_Position=uVP*vec4(vP,1.);vC=uVPnj*vec4(vP,1.);vQ=uPrevVP*vec4(geoPrev(i),1.);}`;
const SHELL_FS = `in vec3 vP,vN;in vec4 vC,vQ;in float vKeep;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;void main(){vec3 N=normalize(vN),V=normalize(uCam.xyz-vP);float n=abs(dot(N,V)),f=1.-n,w=max(fwidth(n),1e-4)*max(1.,uRes.y/900.),line=1.-smoothstep(.3,2.6,n/w);line*=smoothstep(.45,.75,f);
 float open_=1.-smoothstep(0.,.7,vKeep),a=(.02+.42*pow(f,2.6))*open_,b=.42*line*open_;o0=vec4(vec3(.045,.06,.075)*a*(1.-b)+vec3(.36,.41,.45)*b,a+b-a*b);o1=vec4((vC.xy/vC.w-vQ.xy/vQ.w)*.5,-(uView*vec4(vP,1.)).z,1.)*o0.a;}`;
/* Where the skin of head, hands and feet ends it fades out and the muscles and tendons go on under it. Grain alone would show there (the skin is drawn solid or not at all), so the same skin lies over it once more, really transparent, in one layer (its depth goes first) and NEAR metres closer to the eye, or what lies right under it would come through in patches. */
const NEAR = .006;
const EDGE_VS = `${VERTEX}layout(location=0) in uint aGeo;layout(location=1) in vec2 aUV;uniform sampler2D tKeep;out vec3 vP,vN;out vec4 vC,vQ;out vec2 vUV;out float vKeep;void main(){vP=geoPos(aGeo);vN=geoNrm(aGeo);vUV=aUV;vKeep=texelFetch(tKeep,gt(aGeo),0).r;vec4 p=vec4(vP,1.);gl_Position=uVP*p;vec4 q=uVP*vec4(vP+normalize(uCam.xyz-vP)*${NEAR},1.);gl_Position.z=q.z/q.w*gl_Position.w;vC=uVPnj*p;vQ=uPrevVP*vec4(geoPrev(aGeo),1.);}`;
const EDGE_FS = `in vec3 vP,vN;in vec4 vC,vQ;in vec2 vUV;in float vKeep;uniform sampler2D tAlb,tM1,tBody;uniform vec3 uMean;uniform int uPart;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;void main(){
 float a=.985*pow(smoothstep(0.,.74,vKeep),1.1)*(1.-smoothstep(.86,1.,vKeep));if(a<.004)discard;
 vec3 N=normalize(vN),V=normalize(uCam.xyz-vP),alb=uPart==0?mix(uMean,texture(tAlb,TUV(vUV)).rgb,smoothstep(.02,.12,TUV(vUV).y>.5?1.-TUV(vUV).y:TUV(vUV).y)):uMean,e=envDiffuse(N)*aoBounce(min(mix(1.,screenAO(gl_FragCoord.xy),smoothstep(.75,.95,vKeep)),uPart==0?texture(tM1,TUV(vUV)).a:texture(tBody,TUV(vUV)).a),alb),k=vec3(0);float NoV=saturate(dot(N,V))+1e-3,nz=ign(gl_FragCoord.xy,uTime.z);
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz;float nl=saturate(dot(N,L));if(nl>0.){nl*=shadow(i,vP,N,nz,.003);e+=uLCol[i].rgb*nl/PI;vec3 H=normalize(L+V);k+=uLCol[i].rgb*nl*D_GGX(saturate(dot(N,H)),.2)*V_Smith(NoV,nl,.2)*F_Schlick(.028,saturate(dot(H,V)))*(uLCol[i].w>.5?1.:0.);}}
 vec2 b=envBRDF(.45,NoV);k+=envSpecular(reflect(-V,N),.45)*(.028*b.x+b.y)*.7;
 o0=vec4((e*alb+k)*a,a);o1=vec4((vC.xy/vC.w-vQ.xy/vQ.w)*.5,-(uView*vec4(vP,1.)).z,1.)*a;}`;

/** g: the module (src/muscles.js): body = the anatomy, effort = 100 numbers. */
export function createMuscles(engine, g) {
  const gl = engine.gl, H = engine.human, eff = new Float32Array(100), both = ['muscles', 'bones'], bare = () => engine.view === 'bones';
  const flesh = new MeshMaterial(engine, { name: 'muscles', views: both, vertex: VERT, fragment: FRAG, visible: () => g.body.set,
    uniforms: (e, pass) => { if (pass === 'SHADE') { const E = g.effort; for (let i = 0; i < 100; i++) eff[i] = Math.sqrt(Math.min(1, Math.max(0, E[i]))); } return { ...g.body.textures, uEff: eff, uBare: bare() ? 1 : 0, uFine: 1 }; },
    draw: () => g.body.draw(bare() ? ['bone', 'kept'] : g.weak ? ['top', 'bone', 'join'] : ['top', 'deep', 'bone', 'join']) }); // the bones under the skin that stays: hands and feet show some of them where it fades
  const draw = flesh.draw; flesh.draw = (e, pass, sh) => { if (pass !== 'SHADOW' || e.photo || sh.uLight < e.lamps.length) draw.call(flesh, e, pass, sh); }; // the light of the room throws no shadow of muscles on muscles: 280,000 triangles four times over; stored shade does
  // the skin that stays: only the triangles that show, with a soft edge
  const keep = keepSkin(H), W = 512, h = Math.ceil(H.nBody / W), map = new Uint8Array(W * h); map.set(keep); const tKeep = texture(gl, W, h, 'R8', map), geo = H.a.rGeo, body = H.a.idx_skinBody, head = H.a.idx_skinHead, some = []; for (let i = 0; i < body.length; i += 3) if (keep[geo[body[i]]] || keep[geo[body[i + 1]]] || keep[geo[body[i + 2]]]) some.push(body[i], body[i + 1], body[i + 2]);
  const vaoSkin = gl.createVertexArray(), vaoShell = gl.createVertexArray(), buf = (t, d) => { gl.bindBuffer(t, gl.createBuffer()); gl.bufferData(t, d, gl.STATIC_DRAW); };
  gl.bindVertexArray(vaoSkin); buf(gl.ARRAY_BUFFER, Uint32Array.from(geo)); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0); buf(gl.ARRAY_BUFFER, H.a.rUV); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0); const list = new Uint32Array(head.length + some.length); list.set(head); list.set(some, head.length); buf(gl.ELEMENT_ARRAY_BUFFER, list);
  gl.bindVertexArray(vaoShell); const all = new Uint32Array(head.length + body.length); for (let i = 0; i < head.length; i++) all[i] = geo[head[i]]; for (let i = 0; i < body.length; i++) all[head.length + i] = geo[body[i]]; buf(gl.ELEMENT_ARRAY_BUFFER, all); gl.bindVertexArray(null);
  const skin = engine.skin?.kept?.(tKeep, (e, p) => { gl.bindVertexArray(vaoSkin); p.set({ uPart: 0 }); gl.drawElements(gl.TRIANGLES, head.length, gl.UNSIGNED_INT, 0); p.set({ uPart: 1 }); gl.drawElements(gl.TRIANGLES, some.length, gl.UNSIGNED_INT, head.length * 4); gl.bindVertexArray(null); });
  const pShell = new Program(gl, 'muscles shell', engine.prefix + SHELL_VS, engine.prefix + SHELL_FS), pEdge = new Program(gl, 'muscles skin edge', engine.prefix + EDGE_VS, engine.prefix + EDGE_FS);
  const blended = own => { gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); own(); gl.bindVertexArray(null); gl.disable(gl.CULL_FACE); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); };
  const shell = { name: 'muscles shell', kind: 'hair', views: ['muscles'], visible: () => g.body.set, drawHair: (e, shared) => blended(() => {
    gl.depthMask(false); pShell.use(shared).set({ tKeep }); gl.bindVertexArray(vaoShell); gl.drawElements(gl.TRIANGLES, all.length, gl.UNSIGNED_INT, 0); if (!e.skin) return;
    const S = e.skin, both = () => [[0, 0, head.length], [1, head.length, some.length]].forEach(([uPart, at, n]) => { pEdge.set({ uPart }); gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, at * 4); });
    pEdge.use(shared).set({ tKeep, tAlb: S.textures.tAlb, tM1: S.textures.tM1, tBody: S.textures.tBody, uMean: S.look.mean }); gl.bindVertexArray(vaoSkin); gl.depthMask(true); gl.colorMask(false, false, false, false); both(); gl.colorMask(true, true, true, true); gl.depthMask(false); both(); }) };
  const mats = [flesh, skin, shell].filter(Boolean), all_ = [...Object.values(flesh.prog), ...Object.values(skin?.prog || {}), pShell, pEdge]; return { mats, programs: all_ };
}
