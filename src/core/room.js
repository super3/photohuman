// The place behind the person: a small solid model with one picture on it, for the camera only. Light, reflections and shadows keep coming from the panorama (env.js).
// The model stands still in the world, so walls stay flat and move past each other as they should when the camera turns, rises or steps back.
import { Program, target, fullscreen, FULL_VS, imageTexture, freeTex } from './gl.js';
import { fetchBytes } from './human.js';
import { dot, mul, smooth } from './math.js';

export const DECODE = `uniform vec2 uEnc; vec3 dec(vec3 c){return (exp2(c*log2(1.+uEnc.y*uEnc.x))-1.)/uEnc.x;}\n`;
const EDGE = 1.12, SAMPLES = 22, SOFT = 9 /* pixels of blur 80 cm behind the person from which a quarter of the size is enough */, NEAR = .1, FAR = 600, TURN = .6, wrap = a => a - 2 * Math.PI * Math.round(a / 2 / Math.PI); // the model is drawn a little beyond the picture, so that the blur has something to take in at the border
const VS = `layout(location=0) in vec3 aP; layout(location=1) in vec2 aUV; uniform mat4 uM; uniform float uScale; uniform vec4 uTurn; /* where a cut-out stands, and its turn */ out vec3 vP; out vec2 vUV;
void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vP=uScale>0.?aP*uScale:vec3(q.x,0,-q.y)*60.;vP.xz=uTurn.xy+mat2(uTurn.zw,-uTurn.w,uTurn.z)*(vP.xz-uTurn.xy);vUV=aUV;gl_Position=uM*vec4(vP,1.);}`;
/* o: light; oD: 1 / distance from the eye, how much of this is the level floor, which COMPOSITE draws itself in full detail; both by coverage */
const FS = `in vec3 vP; in vec2 vUV; layout(location=0) out vec4 o; layout(location=1) out vec4 oD; uniform sampler2D tPic; uniform float uScale,uShow; uniform vec3 uEye; uniform vec4 uWall[4]; /* the main walls: x, z, distance; w > 0: the eye is on the inner side, so the floor ends there */ ${DECODE}
void main(){float n=1./distance(vP,uEye);if(uScale<=0.){for(int i=0;i<4;i++){float d=dot(uWall[i].xyz,vec3(vP.xz,1));if(uWall[i].w>0.&&d<-.03-fwidth(d))discard;}/* reaches a pixel under the wall, or its edge has gaps */o=vec4(0,0,0,1);oD=vec4(n,1,0,1);return;}
 vec4 c=texture(tPic,vUV);c.a*=uShow;if(c.a<.004)discard;o=vec4(dec(c.rgb),1)*c.a;oD=vec4(n,0,0,1)*c.a;}`;
/* A lens focused on the person. Every point is spread by its own distance: what is nearer than this pixel only reaches as far as its own, smaller disc. */
const BLUR = `in vec2 vUV; layout(location=0) out vec4 o; layout(location=1) out vec4 oD; uniform sampler2D tCol,tDat; uniform vec4 uLensR; /* aperture radius in pixels at 1 m, 1 / focus distance, smallest radius in pixels */ uniform vec4 uRay[4]; uniform float uWhite;
void main(){vec2 sz=vec2(textureSize(tCol,0)),uv=(vUV-.5)/${EDGE.toFixed(2)}+.5;float q0=textureLod(tDat,uv,0.).r,R=max(abs(uLensR.y-q0)*uLensR.x,uLensR.z),N=ceil(clamp(R*R*3.2,7.,${SAMPLES}.)),lod=max(0.,log2(R*1.77/sqrt(N))+.2),w=0.;vec3 c=vec3(0),d=c;
 for(float i=0.;i<N;i++){float r=sqrt((i+.5)/N)*R,a=i*2.39996323;vec2 u=uv+vec2(cos(a),sin(a))*r/sz;vec4 q=textureLod(tDat,u,lod);float k=q.r>q0*1.03?smoothstep(-.8,.8,max(abs(uLensR.y-q.r)*uLensR.x,uLensR.z)-r):1.;k+=1e-4;c+=textureLod(tCol,u,lod).rgb*k;d+=q.rga*k;w+=k;}
 c/=w;d/=w;float a=min(1.,d.z*1.25);c*=a/max(d.z,1e-3);d.xy*=a/max(d.z,1e-3);/* a hair-thin gap between two walls must not let the panorama's lamps through */
 if(a<.999){vec2 p=vUV*2.-1.;c+=textureLod(tEnvSpec,envRot(normalize(uRay[2].xyz+uRay[0].xyz*p.x+uRay[1].xyz*p.y)),1.).rgb*(1.-a);}/* beyond the model: whatever the panorama shows there */
 o=vec4(min(c,vec3(uWhite)),d.y);oD=vec4(d.x);}`;

/** Fetches the model of a place: corner points (x, y, z in steps of `scale` metres, position in the picture) and triangles, in parts that can be left out. */
export async function loadModel(gl, url, m) {
  const [bin, pic] = await Promise.all([fetchBytes(url + '_room.bin'), imageTexture(gl, url + '_room.webp', { aniso: 8 })]), at = m.verts * 10, vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bin, 0, at), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, 10, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, 10, 6);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(bin, at), gl.STATIC_DRAW); gl.bindVertexArray(null); return { pic, vao, buf: [vb, ib] };
}
export function freeModel(gl, o) { freeTex(gl, o.pic); gl.deleteVertexArray(o.vao); o.buf.forEach(b => gl.deleteBuffer(b)); }

export class Room {
  constructor(gl, prefix) { this.gl = gl; this.pDraw = new Program(gl, 'room', VS, FS); this.pBlur = new Program(gl, 'roomblur', FULL_VS, prefix + BLUR); this.empty = gl.createVertexArray(); }
  /** Render targets for a picture of w x h: half the size is enough behind a lens, a quarter if it blurs strongly; a photo gets all of it. Each: light and distance as drawn, and both blurred. */
  targets(R, w, h, photo) {
    const gl = this.gl, size = photo ? [1] : [.5, .25]; R.rooms = []; for (const k of size) { const q = k < 1 ? k * EDGE : 1, W = Math.ceil(w * q), H = Math.ceil(h * q); for (const _ of 'ab') R.rooms.push(target(gl, W, H, ['RGBA16F'])); R.rooms.push(target(gl, Math.ceil(w * k), Math.ceil(h * k), ['RGBA16F', 'R16F'], { filter: 'linear' })); } this.key = this.out = null;
  }
  /** Leaves the picture in `out`: light and share of the level floor, distance. v: { proj, view, eye, turn: [cos, sin] of the room's rotation, floor: height of the floor, lens: [aperture radius m, 1 / focus distance, pixels per radian], white, ray } */
  draw(R, cur, enc, v) {
    const gl = this.gl, m = cur.meta.room, f = v.lens[1], soft = v.lens[0] * v.lens[2] * (f - f / (1 + .8 * f)) > SOFT, [A, B, out] = R.rooms.slice(soft ? -3 : 0), W = A.w, H = A.h, [c, s] = v.turn, P = v.proj.slice(); P[0] /= EDGE; P[5] /= EDGE; P[10] = -(FAR + NEAR) / (FAR - NEAR); P[14] = -2 * FAR * NEAR / (FAR - NEAR);
    const M = mul(mul(P, v.view), new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, v.floor, 0, 1])), e = v.eye, E = [c * e[0] - s * e[2], e[1] - v.floor, s * e[0] + c * e[2]], away = Math.hypot(E[0], E[2]) || 1, side = w => w[0] * E[0] + w[1] * E[2] + w[2], wall = [0, 1, 2, 3].flatMap(i => { const w = m.floor[i]; return w ? [...w, side(w) > 0 ? 1 : 0] : [0, 0, 1, 0]; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.hms.fb); gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true); gl.depthMask(true); for (const i of [0, 1]) gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0]); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const p = this.pDraw.use({ uM: M, uScale: m.scale, uShow: 1, uEye: E, uEnc: enc, uWall: wall, tPic: cur.model.pic });
    let at = 0; const list = m.parts.map((q, i) => { const o = { i, at, n: q.n, show: 1, far: 1e9 - i, turn: [0, 0, 1, 0] }; at += q.n; if (q.behind && side(q.behind) <= 0) o.show = 0; if (q.at) { const d = (q.at[0] * E[0] + q.at[1] * E[2]) / away; o.far = Math.hypot(q.at[0] - E[0], q.at[1] - E[2]); o.show *= smooth(.95, .35, d); if (q.flat) { const a = TURN * wrap(Math.atan2(E[0] - q.at[0], E[2] - q.at[1]) - Math.atan2(-q.at[0], -q.at[1])); o.turn = [...q.at, Math.cos(a), -Math.sin(a)]; } } return o; }); // what stands between the camera and the person steps aside
    const draw = o => { p.set({ uShow: o.show, uTurn: o.turn }); gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_SHORT, o.at * 2); }, solid = q => q.far > 1e8;
    p.set({ uScale: 0, uTurn: [0, 0, 1, 0] }); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 1); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); // the floor first: open country, which lies in the same plane, is blended into it
    gl.polygonOffset(1, 0); // a wall seen exactly from its edge is metres deep within one pixel and would shine through what stands before it as a thin line
    p.set({ uScale: m.scale }); gl.bindVertexArray(cur.model.vao); list.filter(o => solid(o) && o.show > 0).forEach(draw); gl.disable(gl.POLYGON_OFFSET_FILL); list.filter(o => !solid(o) && o.show > .004).sort((a, b) => b.far - a.far).forEach(draw); gl.bindVertexArray(null); gl.disable(gl.BLEND);
    [A, B].forEach((t, i) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.hms.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fb); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST); mip(gl, t.tex[0]); });
    const k = W / EDGE / v.width; this.out = out.tex; fullscreen(gl, this.pBlur, out, { tCol: A.tex[0], tDat: B.tex[0], tEnvSpec: cur.cube, uLensR: [v.lens[0] * v.lens[2] * k, v.lens[1], Math.max(.7, 1.1 * k), 0], uRay: v.ray, uWhite: v.white });
  }
}
function mip(gl, t) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); }
