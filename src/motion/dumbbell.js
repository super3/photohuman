// The dumbbells of the curls: computed, not modelled. Round heads of black rubber, a grip of chrome 3 cm thick, the weight on both ends. They lie in the closed hand and move with it; before the first curl nothing of this is loaded.
import { MeshMaterial } from '../core/renderer.js';
import { Grip } from '../core/grip.js';
const { hypot, min, max, sin, cos, PI } = Math, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = hypot(...a) || 1; return a.map(x => x / l); }, soft = x => x * x * (3 - 2 * x);
export const BAR = .015, HALF = .061;   // radius of the grip, and half of the room between the heads (m)
/** Radius and thickness of a head for each weight in kilograms. */
export const HEADS = { 1: [.03, .026], 5: [.05, .046], 10: [.065, .058] };
const CLOSE = .3, OPEN = .4, IN = .1, SWAP = .25, LATE = .3, N = 56;   // seconds: the fingers close and open, a dumbbell appears, one takes the place of another, and how long that waits until the arms are where the other one needs them; corners of a circle
/** Outline from the middle outwards, [x, radius, material (0 rubber, 1 chrome, 2 the end with the number), hard edge], turned round the bar on both sides. */
export function build(kg) {
  const [R, T] = HEADS[kg], b = min(.006, T * .22), x0 = HALF, x1 = HALF + T, L = [[0, BAR, 1], [x0 - .006, BAR, 1, 1], [x0 - .006, BAR + .003, 1, 1], [x0 - .001, BAR + .0045, 1, 1], [x0 - .001, BAR, 1, 1], [x0, BAR, 0, 1], [x0, R - b, 0]], P = [], I = []; for (let i = 1; i < 5; i++) L.push([x0 + b - b * cos(i / 5 * PI / 2), R - b + b * sin(i / 5 * PI / 2), 0]);
  L.push([x0 + b, R, 0], [x1 - b, R, 0]); for (let i = 1; i < 5; i++) L.push([x1 - b + b * sin(i / 5 * PI / 2), R - b + b * cos(i / 5 * PI / 2), 0]); L.push([x1, R - b, 0], [x1, R * .8, 0, 1], [x1 - .0015, R * .77, 0, 1], [x1 - .0015, 0, 2]);
  const flat = (i, j) => { const [a, r] = L[i], [c, s] = L[j], l = hypot(c - a, s - r) || 1; return [-(s - r) / l, (c - a) / l]; };
  for (const s of [1, -1]) for (let i = 0; i < L.length - 1; i++) { const m = max(L[i][2], L[i + 1][2]) === 2 ? 2 : L[i + 1][2], f = flat(i, i + 1), na = L[i][3] || !i ? f : norm(f.map((x, k) => x + flat(i - 1, i)[k])), nb = L[i + 1][3] || i === L.length - 2 ? f : norm(f.map((x, k) => x + flat(i + 1, i + 2)[k])), o = P.length / 9; for (let k = 0; k <= N; k++) { const a = k / N * 2 * PI, c = cos(a), d = sin(a); for (const [p, n] of [[L[i], na], [L[i + 1], nb]]) P.push(s * p[0], p[1] * c, p[1] * d, s * n[0], n[1] * c, n[1] * d, -s * p[1] * d / R, p[1] * c / R, m); } for (let k = 0; k < N; k++) { const q = o + k * 2; s > 0 ? I.push(q, q + 2, q + 1, q + 1, q + 2, q + 3) : I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
  return { P: new Float32Array(P), I: new Uint16Array(I) };
}
const VERT = `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec3 aT;uniform mat4 uM,uMP;out vec3 vT;
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){P=(uM*vec4(aP,1.)).xyz;Q=(uMP*vec4(aP,1.)).xyz;N=mat3(uM)*aN;uv=vec2(0);vT=aT;}`;
const FRAG = `in vec3 vT;uniform vec2 uShow;uniform sampler2D tSign;
void clip_(){float n=ign(gl_FragCoord.xy,uTime.z);if(uShow.y>0.?n>=uShow.x:n<1.-uShow.x)discard;}
void surface(inout Out o){vec3 N=normalize(vN),V=normalize(uCam.xyz-vP);float ao=screenAO(gl_FragCoord.xy),nz=ign(gl_FragCoord.xy,uTime.z),sh[4],NoV=saturate(dot(N,V))+1e-3;for(int i=0;i<4;i++)sh[i]=1.;vec3 d=envDiffuse(N)*ao;bool steel=abs(vT.z-1.)<.5;
 for(int i=0;i<lightCount();i++){float nl=dot(N,uLDir[i].xyz);sh[i]=shadow(i,vP,N,nz,.0025);d+=uLCol[i].rgb*sh[i]/PI*saturate(nl);}
 vec3 dx=dFdx(N),dy=dFdy(N);float wide=min(.5*(dot(dx,dx)+dot(dy,dy)),.12),mark=vT.z>1.5?texture(tSign,vec2(vT.x*.72+.5,.5-vT.y*1.44)).r:0.,rough=steel?.17:mix(.52,.42,mark);rough=sqrt(sqrt(rough*rough*rough*rough+wide));
 vec3 base=steel?vec3(0):mix(vec3(.021,.021,.022),vec3(.62,.61,.58),mark),F0=steel?vec3(.80,.81,.83):vec3(.04),R=reflect(-V,N);vec2 e=envBRDF(rough,NoV);vec3 s=envSpecular(R,rough)*specShadow(R,rough,sh)*(F0*e.x+e.y)*specOcc(NoV,ao,rough);
 for(int i=0;i<lightCount();i++){if(uLCol[i].w<.5)continue;vec3 L=uLDir[i].xyz,H=normalize(L+V);float nl=saturate(dot(N,L)),a=max(rough*rough,uLDir[i].w*.25);if(nl>0.)s+=uLCol[i].rgb*nl*sh[i]*min(D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a),60.)*F_Schlick(F0,saturate(dot(H,V)));}
 o.diffuse=vec3(0);o.sss=0.;o.specular=d*base+s;o.albedo=base;o.N=N;}`;
const point = (m, F, o) => { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = m[r] * F[c * 4] + m[4 + r] * F[c * 4 + 1] + m[8 + r] * F[c * 4 + 2] + m[12 + r] * F[c * 4 + 3]; return o; };
export class Dumbbells {
  constructor(engine) { this.e = engine; this.h = engine.human; this.grip = new Grip(this.h); this.shut = this.shown = this.old = 0; this.kg = this.was = this.late = 0; this.mesh = {}; this.M = [0, 1].map(() => ({ now: new Float32Array(16), last: new Float32Array(16) })); this.flip = -1; this.seen = -2; }
  /** Compiles and builds while the files of the movement are on their way. */
  warm() { if (this.mats) return; const { e } = this; this.mats = [0, 1].map(k => e.addMaterial(new MeshMaterial(e, { name: 'dumbbells' + (k ? ' before' : ''), vertex: VERT, fragment: FRAG, clip: true, views: ['skin', 'muscles', 'bones'], visible: () => (k ? this.old : this.shown) > 0, uniforms: () => { this._place(); return { uShow: k ? [this.old, 0] : [this.shown, 1], tSign: this._sign(k ? this.was : this.kg) }; }, draw: (_, p) => this._draw(p, k ? this.was : this.kg) }))); for (const kg in HEADS) this._mesh(kg); }
  _mesh(kg) { return this.mesh[kg] ||= (() => { const gl = this.e.gl, { P, I } = build(kg), vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, P, gl.STATIC_DRAW); for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); } gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW); gl.bindVertexArray(null); return { vao, count: I.length }; })(); }
  /** The writing on the ends. */
  _sign(kg) {
    const m = this._mesh(kg); if (m.sign) return m.sign; const gl = this.e.gl, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 256; c.height = 128; g.fillStyle = '#000'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#fff'; g.font = '700 74px system-ui, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`${kg} kg`, 128, 68, 236);
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return m.sign = { target: gl.TEXTURE_2D, tex: t };
  }
  /** Where they lie in the hand at rest: the bar towards the thumb, the writing upright when the arm hangs. */
  _hold() { const { h } = this; if (this.seen === h.shapeVersion) return; this.seen = h.shapeVersion; this.hands = this.grip.round(BAR); this.F = this.hands.map((g, k) => { const a = g.axis, up = norm(g.wrist.map((x, i) => x - g.at[i])), t = dot(up, a), u = norm(up.map((x, i) => x - a[i] * t)), w = cross(a, u); return [...a, 0, ...u, 0, ...w, 0, ...g.at, 1]; }); this.ids = ['left_hand', 'right_hand'].map(n => h.jointIndex[n]); }
  /** Points round both heads, for each hand at rest: src/motion/clear.js keeps them out of the body. */
  rims(kg) { this._hold(); const [R, T] = HEADS[kg], S = [1, 1 + T / HALF / 2, 1 + T / HALF].flatMap(x => [x * HALF, -x * HALF]); return this.F.map(F => { const o = []; for (const x of S) for (let i = 0; i < 12; i++) { const y = R * cos(i / 6 * PI), z = R * sin(i / 6 * PI); for (let c = 0; c < 3; c++) o.push(F[c] * x + F[4 + c] * y + F[8 + c] * z + F[12 + c]); } return o; }); }
  _place() { const { h } = this; if (this.flip === h.flip) return; this._hold(); const jump = this.flip < 0; this.flip = h.flip; this.M.forEach((m, k) => { m.last.set(m.now); point(h.J[this.ids[k]], this.F[k], m.now); if (jump) m.last.set(m.now); }); }
  _draw(p, kg) { const gl = this.e.gl, m = this._mesh(kg); gl.bindVertexArray(m.vao); for (const { now, last } of this.M) { p.set({ uM: now, uMP: last }); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0); } gl.bindVertexArray(null); }
  /** One picture: the weight that is wanted, 0 = none. Gives whether the hands have anything to do. */
  update(kg, dt) {
    if (kg && kg !== this.kg && (!this.shown || (this.late += dt) > LATE)) { if (this.shown && this.kg) { this.was = this.kg; this.old = this.shown; this.shown = 0; } this.kg = kg; } if (kg === this.kg) this.late = 0; this.warm();
    if (this.old) { this.old = max(0, this.old - dt / SWAP); this.shown = 1 - this.old; } else if (kg) { this.shut = min(1, this.shut + dt / CLOSE); this.shown = min(1, max(this.shown, 0) + (this.shut === 1 ? dt / IN : 0)); } else { this.shown = max(0, this.shown - dt / IN); if (!this.shown) this.shut = max(0, this.shut - dt / OPEN); }
    if (!this.shown && !this.old) this.flip = -1; if (!this.shut) this._free(); return this.shut > 0;
  }
  /** After everything else: the fingers round the bar. */
  close(h) { const k = soft(this.shut); if (!k) return; this._hold(); this.held = true; this.hands.forEach((g, s) => { h.fingers[s] *= 1 - k; g.ids.forEach((j, i) => { for (let c = 0; c < 3; c++) h.pose[j * 3 + c] = g.pose[i * 3 + c] * k; }); }); }
  /** At once with empty hands. */
  reset() { this.shut = this.shown = this.old = 0; this.flip = -1; this._free(); }
  /** The fingers belong to the acting again. */
  _free() { if (!this.held) return; this.held = false; for (const g of this.hands) for (const j of g.ids) this.h.pose.fill(0, j * 3, j * 3 + 3); }
}
