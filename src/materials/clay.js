// Plain sculpting-clay look. Used for the build-up view and as a stand-in while other materials load.
import { MeshMaterial, BODY_VERTEX, drawBody } from '../core/renderer.js';
import { VERTEX } from '../shaders/common.glsl.js';
import { Program, texture, freeTex } from '../core/gl.js';
export const CLAY = `
void clay(inout Out o,vec3 N,vec3 P,vec3 base){float tone=uLCol[0].w>.5?min(1.,1.45/max(luma(uLCol[0].rgb),.1)):1.;/* grey clay keeps its tone while the lamps get brighter for the skin beside it */vec3 V=normalize(uCam.xyz-P);float ao=screenAO(gl_FragCoord.xy),nz=ign(gl_FragCoord.xy,uTime.z);float NoV=saturate(dot(N,V))+1e-3;
 vec3 d=envDiffuse(N)*ao*hairAmbient(P,N),k=vec3(0);float sh[4];for(int i=0;i<4;i++)sh[i]=1.;for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz;float nl=saturate(dot(N,L));sh[i]=nl>0.?shadow(i,P,N,nz,.0008):0.;d+=uLCol[i].rgb*nl*sh[i]/PI;
  if(uLCol[i].w>.5&&sh[i]>0.){vec3 H=normalize(L+V);float a=.19+uLDir[i].w*.3;k+=uLCol[i].rgb*(nl*sh[i]*D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a)*F_Schlick(.045,saturate(dot(H,V))));}} /* lamps are not in the room's reflections; their soft shine is what makes the relief readable */
 vec3 R=reflect(-V,N);vec2 e=envBRDF(.48,NoV);o.specular=(d*base+k*mix(ao,1.,.4))*tone+envSpecular(R,.48)*(.04*e.x+e.y)*specOcc(NoV,ao,.3)*specShadow(R,.48,sh);o.diffuse=vec3(0);o.sss=0.;o.albedo=base;o.N=N;}
`;
export function createClay(engine, parts = ['skinHead', 'skinBody', 'eyeInL', 'eyeInR', 'teeth', 'tongue'], color = [.42, .42, .42]) {
  return new MeshMaterial(engine, { name: 'clay', vertex: BODY_VERTEX, uniforms: () => ({ uColor: color }), draw: drawBody(parts), fragment: `uniform vec3 uColor;${CLAY} void surface(inout Out o){clay(o,normalize(vN),vP,uColor);}` });
}
/** Colours the clay head by how far each point has to move, over what the skin material drew: blue-green = outwards, violet = inwards.
 *  move: signed metres for the first nHead vertices; set .amount 0..1; remove() when done. */
export function createShift(engine, move) {
  const gl = engine.gl, H = engine.human, n = H.nHead, h = Math.ceil(n / 512), d = new Float32Array(512 * h * 4), s = Float32Array.from(move, Math.abs).sort(), k = 1 / Math.max(.0025, s[Math.floor(n * .96)]); for (let i = 0; i < n; i++) d[i * 4] = move[i] * k;
  const tMove = texture(gl, 512, h, 'RGBA32F', d), prog = new Program(gl, 'shift', `${engine.prefix}${VERTEX}layout(location=0) in uint aGeo;uniform sampler2D tMove;out float vM;void main(){vM=texelFetch(tMove,gt(aGeo),0).r;gl_Position=uVP*vec4(geoPos(aGeo),1.);}`,
    `${engine.prefix}in float vM;uniform float uAmount;layout(location=1) out vec4 o1;void main(){float a=smoothstep(.06,1.,abs(vM))*uAmount;o1=vec4(mix(vec3(1),vM>0.?vec3(.34,1.22,1.42):vec3(1.05,.66,2.0),a),1.);}`);
  const m = { name: 'shift', amount: 0, castShadow: false, visible: () => m.amount > .003, remove() { engine.removeMaterial(m); freeTex(gl, tMove); }, draw(e, pass, sh) {
    if (pass !== 'SHADE') return; prog.use(sh); prog.set({ tMove, uAmount: m.amount }); const r = H.range.skinHead; gl.enable(gl.CULL_FACE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE); gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1, gl.NONE, gl.NONE]);
    gl.bindVertexArray(H.vao); gl.drawElements(gl.TRIANGLES, r.count, gl.UNSIGNED_INT, r.off); gl.bindVertexArray(null); gl.drawBuffers([0, 1, 2, 3].map(i => gl.COLOR_ATTACHMENT0 + i)); gl.disable(gl.BLEND); gl.disable(gl.POLYGON_OFFSET_FILL);
  } }; return engine.addMaterial(m);
}
