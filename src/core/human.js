// Loads assets/human.*, applies person, sliders and expressions on the CPU, skins and computes normals on the GPU.
// Every deformed vertex (body and garments) ends up in posTex / nrmTex; all materials fetch from there by geometry index.
import { Program, Block, texture, target, fullscreen, FULL_VS, download } from './gl.js';
import { rotAbout, ident } from './math.js';
import { Heel } from './heel.js';
import { qmul, qinv, qrot, qvec, qaxis } from './legs.js';
export const W = 512;                       // width of all per-vertex textures; texel of vertex i = (i & 511, i >> 9)
const T = { float32: Float32Array, uint32: Uint32Array, int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array, int8: Int8Array };
export function unpack(meta, buf) {
  const o = {}; for (const [k, a] of Object.entries(meta.arrays)) { const n = a.shape.reduce((x, y) => x * y, 1), r = new T[a.dtype](buf, a.off, n); if (a.scale) { const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = r[i] * a.scale; o[k] = f; } else o[k] = r; } return o;
}
/** Metres by which shoulders and arms stand further forward than on the template, whose upper arms are flush with its back. With it the line from the seventh neck vertebra to the shoulder drops as steeply as on people at ease (about 50 degrees). */
const FORE = .027;
const MATS = 70, DEG = Math.PI / 180;       // joints and helpers together, see _rig()
const SOCKET = [-.010, .027, .010], CENTRE = [.75440, .17365, .63302];   // on the left: metres from the arm joint of the skeleton to the middle of the shoulder joint; the middle of where arms point when they are raised (100 degrees up, 40 to the front), see _upper()
/** Rest -> world for every joint and helper, for shaders of whatever hangs on the skeleton. */
export const BONES = `layout(std140) uniform Bones{mat4 uJ[${MATS}];};\n`;
/** Skinning. CLOTH: a top that moves. BEND: corrections for bent legs and raised arms (src/core/bend.js), at most that many at a time, pairs of weight and layer in uBend. FLESH: muscles that lift the skin and soft parts that swing while somebody moves (src/motion/flesh.js). */
export const SKIN = BONES + `uniform sampler2D tRest,tWgt; uniform usampler2D tIdx; uniform vec3 uHand; out vec4 o;
#ifdef CLOTH
uniform usampler2D tCarry; uniform sampler2D tOff; uniform vec3 uCarry;   /* a top that moves: see src/cloth/sheet.js */
vec3 moved(ivec2 t){ vec3 d=vec3(0); for(int k=0;k<3;k++){ uvec4 c=texelFetch(tCarry,ivec2(t.x,t.y-int(uCarry.x)+k*int(uCarry.y)),0); for(int j=0;j<4;j++) d+=float(c[j]>>12)/1048575.*texelFetch(tOff,ivec2(int(c[j]&63u),int((c[j]&4095u)>>6)),0).xyz; } return d*uCarry.z; }
#endif
#ifdef BEND
uniform sampler2DArray tBend; uniform vec2 uBend[BEND]; uniform int uN,uRow;
#endif
#ifdef FLESH
uniform usampler2D tFlesh; uniform vec4 uLift[25]; uniform vec3 uSoft[26];
vec3 soft(uint f){ float s=float(f>>8)/65535.; uint r=f&255u; return s*(uSoft[r]+s*uSoft[r+13u]); } /* what lies further from the wall, by its share, goes along with the second offset as well */
vec3 flesh(ivec2 t){ uvec4 f=texelFetch(tFlesh,t,0); if((f.y|f.z)==0u) return vec3(0); float h=uLift[(f.y&255u)>>2][f.y&3u]*float((f.y>>8)&255u)+uLift[(f.y>>18)&63u][(f.y>>16)&3u]*float(f.y>>24);
 return h*(vec3(f.x&1023u,(f.x>>10)&1023u,(f.x>>20)&1023u)/511.5-1.)+soft(f.z)+soft(f.w); }
#endif
void main(){ ivec2 t=ivec2(gl_FragCoord.xy); vec4 r=texelFetch(tRest,t,0),p=vec4(r.xyz,1.); if(r.w>0.){ uint b=uint(r.w+.5); p.xyz+=(vec3(b&255u,(b>>8)&255u,b>>16)-128.)*uHand.z*(r.x>0.?uHand.x:uHand.y); } /* closing fingers */
#ifdef BEND
 for(int k=0;k<uN;k++) p.xyz+=uBend[k].x*texelFetch(tBend,ivec3(t.x,t.y-uRow,int(uBend[k].y)),0).xyz;
#endif
#ifdef FLESH
 p.xyz+=flesh(t);
#endif
 uvec4 i=texelFetch(tIdx,t,0); vec4 w=texelFetch(tWgt,t,0); w/=max(w.x+w.y+w.z+w.w,1e-4);
 o=vec4((uJ[i.x]*p).xyz*w.x+(uJ[i.y]*p).xyz*w.y+(uJ[i.z]*p).xyz*w.z+(uJ[i.w]*p).xyz*w.w,1.);
#ifdef CLOTH
 o.xyz+=moved(t);
#endif
}`;
const FS_NRM = `uniform sampler2D tPos; uniform usampler2D tRing; out vec4 o;
vec3 g(uint i){ return texelFetch(tPos,ivec2(int(i&511u),int(i>>9)),0).xyz; }
void main(){ ivec2 t=ivec2(gl_FragCoord.xy); vec3 p=texelFetch(tPos,t,0).xyz; uvec4 r=texelFetch(tRing,t,0); vec3 q[8];
 for(int k=0;k<4;k++){ q[2*k]=g(r[k]&65535u)-p; q[2*k+1]=g(r[k]>>16)-p; }
 vec3 n=vec3(0); for(int k=0;k<8;k++) n+=cross(q[k],q[(k+1)&7]); float l=length(n); o=vec4(l>0.?n/l:vec3(0,0,1),l); }`;

/** o = m after a turn (axis-angle x, y, z) about the point p[at..]. No turn, no work: most fingers and legs, most of the time. */
function bend(m, x, y, z, p, at, o) {
  const a = Math.sqrt(x * x + y * y + z * z); if (a < 1e-7) { o.set(m); return; } x /= a; y /= a; z /= a; const s = Math.sin(a), c = Math.cos(a), t = 1 - c, X = p[at], Y = p[at + 1], Z = p[at + 2];
  const a0 = t * x * x + c, a1 = t * x * y + s * z, a2 = t * x * z - s * y, b0 = t * x * y - s * z, b1 = t * y * y + c, b2 = t * y * z + s * x, c0 = t * x * z + s * y, c1 = t * y * z - s * x, c2 = t * z * z + c, d0 = X - a0 * X - b0 * Y - c0 * Z, d1 = Y - a1 * X - b1 * Y - c1 * Z, d2 = Z - a2 * X - b2 * Y - c2 * Z;
  for (let i = 0; i < 3; i++) { const u = m[i], v = m[4 + i], w = m[8 + i]; o[i] = u * a0 + v * a1 + w * a2; o[4 + i] = u * b0 + v * b1 + w * b2; o[8 + i] = u * c0 + v * c1 + w * c2; o[12 + i] = u * d0 + v * d1 + w * d2 + m[12 + i]; } o[3] = o[7] = o[11] = 0; o[15] = 1;
}
/** The shortest turn from direction a to direction b. */
export function least(a, b) { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0], w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2], l = Math.hypot(x, y, z, w) || 1; return [x / l, y / l, z / l, w / l]; }
export class Human {
  constructor(gl, base) { this.gl = gl; this.url = base; }
  async load(onProgress) {
    const gl = this.gl, files = ['human.json', 'human.bin'].map(f => this.url + f); let m = await download(files[0], r => r.json()), buf = await fetchBytes(files[1], onProgress);
    if (!m.rig || Object.values(m.arrays).some(x => x.off + x.shape.reduce((a, b) => a * b, T[x.dtype].BYTES_PER_ELEMENT) > buf.byteLength)) { const [x, y] = await Promise.all(files.map(f => fetch(f, { cache: 'reload' }))); m = await x.json(); buf = await y.arrayBuffer(); } // one of the two was still in the browser's cache from before an update
    this.meta = m; const a = this.a = unpack(m, buf);
    this.nBody = this.nGeo = m.nGeo; this.nMove = m.nMove; this.nHead = m.nHead;
    this.template = a.base; this.templateJoints = a.joints;
    this.personBase = a.base.slice(); this.personJoints = a.joints.slice(); this.personEyes = m.eyes.map(e => e.slice());
    this.sliders = { face: Object.fromEntries(m.faceSliders.map(n => [n, 0])), body: Object.fromEntries(m.bodySliders.map(n => [n, 0])) };
    this.expr = new Float32Array(68); this.exprIndex = Object.fromEntries(m.expressions.map((n, i) => [n, i])); this._skeleton(m);
    this.socket = 0;                         // 0 to 1, for movements: how much arms are raised as a shoulder does it, see _upper()
    this.arms = ['left', 'right'].map((s, k) => { const j = this.jointIndex[s + '_arm'], m = v => v.map((x, c) => c || !k ? x : -x), length = a.axes.subarray(j * 9 + 6, j * 9 + 9), hang = Array.from(length, x => k ? x : -x) /* on the right the axis points down */, C = m(CENTRE); return { at: j * 3, off: m(SOCKET), p: new Float32Array(3), length, hang, centre: C, to: least(hang, C), way: hang, twist: 0 }; });
    this.pose = new Float32Array(this.nJ * 3); // axis-angle per joint, in rest (world-aligned) axes; all zero = standing
    this.held = new Map(); this.feet = null;   // what hold() holds; who bends the legs so that the feet stay where they stand (src/acting/feet.js)
    this.bend = this.bending = null;         // corrections for bent legs, see _bent()
    this.flesh = null;                       // while somebody moves: src/motion/flesh.js
    this.root = [0, 0, 0]; this.fingers = new Float32Array(2);   // extra closing of the left and right hand, -1 open … 0 at ease … 1 half shut
    this.extras = [];                        // garments, see addGeometry
    this.heel = new Heel(this); this.drop = 0; // how far below 0 the floor lies under shoes with a heel
    this.capacity = W * 256;
    this.rest = new Float32Array(this.capacity * 3); this.cur = new Float32Array(this.capacity * 4); this.joints = new Float32Array(this.nJ * 3); this.joints.set(a.joints); this.eyes = m.eyes.map(e => e.slice());
    const mk = (fmt, C, n) => texture(gl, W, 256, fmt, new C(this.capacity * n));
    this.tRest = mk('RGBA32F', Float32Array, 4); this.tIdx = mk('RGBA8UI', Uint8Array, 4); this.tWgt = mk('RGBA8', Uint8Array, 4); this.tRing = mk('RGBA32UI', Uint32Array, 4);
    this.rtPos = [target(gl, W, 256, ['RGBA32F']), target(gl, W, 256, ['RGBA32F'])]; this.rtNrm = target(gl, W, 256, ['RGBA16F']); this.flip = 0;
    this.pSkin = new Program(gl, 'skinning', FULL_VS, SKIN); this.pCloth = new Program(gl, 'skinning of moving cloth', FULL_VS, SKIN, { CLOTH: 1 }); this.cloth = null;   // see src/cloth/cloth.js
    this.pNrm = new Program(gl, 'normals', FULL_VS, FS_NRM);
    this._static(0, this.nGeo, a.skinIdx, a.skinWgt, a.ring);
    if (a.curlIdx) { const c = a.curlDelta, k = m.arrays.curlDelta.scale; this.curlScale = k; for (let i = 0; i < a.curlIdx.length; i++) { const q = o => Math.round(c[i * 3 + o] / k) + 128; this.cur[a.curlIdx[i] * 4 + 3] = q(0) + 256 * q(1) + 65536 * q(2); } }   // three bytes in the spare channel of the rest texture
    const B = [['uJ', 'mat4', MATS]]; this.bones = new Block(gl, 'Bones', B); this.bonesLast = new Block(gl, 'Bones', B); // now and one frame ago; the second only reaches the graphics chip when somebody uploads it
    this.J = Array.from({ length: MATS }, (_, j) => { const m = this.bones.get('uJ', j); m.set(ident()); return m; }); this.head = ident(); this.prevHead = ident();
    this._vao(); this.dirtyShape = true; this.first = true;
  }
  /** Names, parents and numbers of the joints (docs/DESIGN.md, "Skeleton"). The first 16 are what a saved person holds; legs, fingers and the helpers against twisting come after them, from tools/rig.py. */
  _skeleton(m) {
    const { joints, parents, helpers } = m.rig || { joints: [], parents: [], helpers: [] }; this.names = [...m.joints, ...joints]; this.parents = [...m.parents, ...parents]; this.nJ = this.names.length; const I = this.jointIndex = Object.fromEntries(this.names.map((n, i) => [n, i]));
    this.helpers = helpers.map(h => ({ of: I[h.of], by: I[h.by], share: h.share - (h.of === h.by ? 1 : 0), axis: h.axis })); this.main = Uint8Array.from({ length: MATS }, (_, j) => j < this.nJ ? j : this.helpers[j - this.nJ]?.of ?? 0); // the joint a helper belongs to
    this._arm = Int8Array.from({ length: MATS }, (_, j) => { const q = /^(left|right)_(arm|elbow|hand)/.exec(this.names[this.main[j]]); return q ? q[1] === 'left' ? 1 : -1 : 0; }); this.isArm = Uint8Array.from(this._arm, Math.abs);
  }
  /** Which arm a joint or helper belongs to, fingers included: 1 left, -1 right, 0 none. Ask this and never the number: legs come after the arms. */
  arm(j) { return this._arm[j]; }
  /** Moves one joint, for whoever does so in every frame before update(). The angles are what people mean by them, in radians: how far it bends, goes to the side and turns about its own length, the same signs left and right (docs/DESIGN.md, "Skeleton", has the list). They stop where a joint stops (`a.limits`, degrees).
   *  Written is one turn: about its length first, then to the side, then the bend, the order in which gait laboratories give the angles of a hip. */
  move(name, bend, side, turn) { this.turnOf(name, [bend, side, turn], this.pose, this.jointIndex[name] * 3); }
  /** The three angles of a joint as `pose` wants them: axis times angle. */
  turnOf(name, [bend = 0, side = 0, turn = 0], out = [0, 0, 0], at = 0) {
    const j = this.jointIndex[name], { axes: A, limits: L } = this.a; if (j == null) throw new Error('no joint is called ' + name); let x = 0, y = 0, z = 0, w = 1;
    for (let k = 0; k < 3; k++) { const o = j * 9 + k * 3, l = j * 6 + k * 2, a = Math.min(L[l + 1] * DEG, Math.max(L[l] * DEG, k ? k > 1 ? turn : side : bend)) / 2; if (!a) continue; const s = Math.sin(a), c = Math.cos(a), X = s * A[o], Y = s * A[o + 1], Z = s * A[o + 2]; [x, y, z, w] = [w * X + x * c + y * Z - z * Y, w * Y - x * Z + y * c + z * X, w * Z + x * Y - y * X + z * c, w * c - x * X - y * Y - z * Z]; }
    if (w < 0) { x = -x; y = -y; z = -z; w = -w; } const n = Math.hypot(x, y, z), k = n < 1e-9 ? 2 : 2 * Math.atan2(n, w) / n; out[at] = x * k; out[at + 1] = y * k; out[at + 2] = z * k; return out;
  }
  /** Moves joints from outside and keeps them there, whatever breathing, gestures or gaze want of them: hold({ left_knee: [1.2], left_arm: [.5, .3, 0], root: [0, -.05, 0] }), angles as for move(), root in metres. Again with other numbers moves on, null in place of the numbers lets go of one, hold() of all.
   *  A leg none of whose joints is held goes on standing on its foot: hold({ root: [0, -.2, 0] }) alone is a crouch. */
  hold(joints) {
    const H = this.held, free = n => { H.delete(n); if (n === 'root') this.root.fill(0); else this.pose.fill(0, this.jointIndex[n] * 3, this.jointIndex[n] * 3 + 3); }; if (!joints) [...H.keys()].forEach(free);
    for (const n in joints) if (n !== 'root' && !(n in this.jointIndex)) throw new Error('no joint is called ' + n); // before anything is changed
    for (const n in joints) { const v = joints[n]; if (!v) { if (H.has(n)) free(n); } else H.set(n, n === 'root' ? [v[0] || 0, v[1] || 0, v[2] || 0] : this.turnOf(n, v)); }
    this.keep();
  }
  /** Puts back what hold() holds, after somebody else has written the pose. */
  keep() { for (const [n, v] of this.held) if (n === 'root') for (let k = 0; k < 3; k++) this.root[k] = v[k]; else this.pose.set(v, this.jointIndex[n] * 3); }
  /** Uploads skinning and, if given, ring data for vertices [off, off+n). lead: how many vertices before them repeat vertex `like` of these. */
  _static(off, n, idx, wgt, ring, lead = 0, like = 0) {
    const gl = this.gl; const up = (t, fmt, type, src, C, key) => { const y0 = (off - lead) >> 9, y1 = (off + n - 1) >> 9; const full = this[key] ||= new C(this.capacity * 4); full.set(src, off * 4); for (let i = off - lead; i < off; i++) for (let k = 0; k < 4; k++) full[i * 4 + k] = ring && t === this.tRing ? i | i << 16 : src[like * 4 + k]; gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, W, y1 - y0 + 1, gl[fmt], gl[type], full.subarray(y0 * W * 4, (y1 + 1) * W * 4)); };
    gl.activeTexture(gl.TEXTURE0); up(this.tIdx, 'RGBA_INTEGER', 'UNSIGNED_BYTE', idx, Uint8Array, 'skinI'); up(this.tWgt, 'RGBA', 'UNSIGNED_BYTE', wgt, Uint8Array, 'skinW'); if (!ring) return;
    const r = new Uint32Array(n * 4); for (let i = 0; i < n * 4; i++) r[i] = ((ring[2 * i] + (this._ringBase | 0)) | ((ring[2 * i + 1] + (this._ringBase | 0)) << 16)) >>> 0;
    up(this.tRing, 'RGBA_INTEGER', 'UNSIGNED_INT', r, Uint32Array, '_rings');
  }
  _vao() {
    const gl = this.gl, a = this.a; const buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); buf(gl.ARRAY_BUFFER, Uint32Array.from(a.rGeo)); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0);
    buf(gl.ARRAY_BUFFER, a.rUV); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    const all = [], R = this.range = {}; let o = 0; for (const m of this.meta.materials) { const x = a['idx_' + m]; R[m] = { off: o * 4, count: x.length }; all.push(x); o += x.length; }
    const E = new Uint32Array(o); o = 0; for (const x of all) { E.set(x, o); o += x.length; } buf(gl.ELEMENT_ARRAY_BUFFER, E); gl.bindVertexArray(null);
    this.lineVao = gl.createVertexArray(); gl.bindVertexArray(this.lineVao); buf(gl.ARRAY_BUFFER, Uint32Array.from(a.lines)); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0); this.nLines = a.lines.length; gl.bindVertexArray(null);
  }
  /** Appends a garment. g: {n, base Float32Array(3n) fitted to the template, skinIdx, skinWgt (4n), ring (8n, local indices), bindIdx Uint16(4n) body vertices, bindWgt Float32(4n)}. Returns its first geometry index.
   *  A garment starts at a multiple of 512, so the rows of the vertex textures that hold it are its own. What is left before it repeats its highest point: loops over all vertices find nothing new there, least of all on the floor. */
  addGeometry(g) {
    if (this.a.oldBase && !(g.meta?.stance >= this.meta.stance)) g.standing ||= this._restand(g); const off = Math.ceil(this.nGeo / W) * W; if (off + g.n > 65536) throw new Error('vertex budget exceeded'); g.base = g.standing || g.base; g.lead = off - this.nGeo; g.like = 0; for (let i = 0; i < g.n; i++) if (g.base[i * 3 + 1] > g.base[g.like * 3 + 1]) g.like = i;
    this._ringBase = off; this._static(off, g.n, g.skinIdx, g.skinWgt, g.ring, g.lead, g.like); this._ringBase = 0; this.nGeo = off + g.n; g.off = off; g.on = true; g.seen = null; this.extras.push(g); /* the garment itself, not a copy: what was worked out for it stays with it when it is put on again */ this.dirtyShape = true; return off;
  }
  /** Moves a garment that was made on an earlier stance to the present one: every vertex turns and travels with the skin it is bound to, then neighbours even out. `turn` (half the way from a woman's to a man's drape) takes in how the figure slider moves the skin now. */
  _restand({ n, base, ring, bindIdx, bindWgt, turn }) {
    const { oldBase: P, oldTurn: Q, oldFigure: F, bodyDelta: G } = this.a, N = this.template, fig = this.meta.bodySliders.indexOf('figure') * this.nBody * 3;
    const soft = d => { let e = new Float32Array(n * 3); for (let k = 0; k < 24; k++) { for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) { let a = 0; for (let r = 0; r < 8; r++) a += d[ring[i * 8 + r] * 3 + q]; e[i * 3 + q] = (d[i * 3 + q] + a / 8) / 2; } [d, e] = [e, d]; } return d; };
    if (turn && F) { const t = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const w = bindWgt[i * 4 + c], b = bindIdx[i * 4 + c] * 3; if (w) for (let k = 0; k < 3; k++) t[i * 3 + k] += w * (G[fig + b + k] - F[b + k]); } soft(t).forEach((x, i) => turn[i] += x); }
    let d = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) {
      const w = bindWgt[i * 4 + c]; if (!w) continue; const b = bindIdx[i * 4 + c] * 3, x = Q[b], y = Q[b + 1], z = Q[b + 2], s = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)), u = base[i * 3] - P[b], v = base[i * 3 + 1] - P[b + 1], t = base[i * 3 + 2] - P[b + 2];
      const cx = y * t - z * v + s * u, cy = z * u - x * t + s * v, cz = x * v - y * u + s * t; d[i * 3] += w * (N[b] - P[b] + 2 * (y * cz - z * cy)); d[i * 3 + 1] += w * (N[b + 1] - P[b + 1] + 2 * (z * cx - x * cz)); d[i * 3 + 2] += w * (N[b + 2] - P[b + 2] + 2 * (x * cy - y * cx));
    }
    d = soft(d); return base.map((x, i) => x + d[i]);
  }
  /** Removes every garment (then add the new set). */
  clearGeometry() { this.nGeo = this.nBody; this.extras = []; this.dirtyShape = true; }
  /** Hides body skin under clothes: mask has one byte per body vertex; a triangle disappears when all three corners are set. null shows everything. */
  setHidden(mask) {
    const gl = this.gl, x = this.a.idx_skinBody, g = this.a.rGeo, R = this.range.skinBody; let n = 0; const o = new Uint32Array(x.length); for (let i = 0; i < x.length; i += 3) if (!mask || !(mask[g[x[i]]] && mask[g[x[i + 1]]] && mask[g[x[i + 2]]])) { o[n++] = x[i]; o[n++] = x[i + 1]; o[n++] = x[i + 2]; }
    gl.bindVertexArray(this.vao); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, R.off, o.subarray(0, n)); gl.bindVertexArray(null); R.count = n;
  }
  setPerson(p) { this.personBase = p.base; this.personJoints = p.joints; this.personEyes = p.eyes; this.dirtyShape = true; }
  setFace(n, v) { this.sliders.face[n] = v; this.dirtyShape = true; } setBody(n, v) { this.sliders.body[n] = v; this.dirtyShape = true; }
  /** How much of a body shape a slider asks for: some reach further upwards (meta.bodyGain), e.g. people get heavier by more than they get thinner. */
  amount(n) { const v = this.sliders.body[n]; return v > 0 ? v * (this.meta.bodyGain?.[n] || 1) : v; }
  /** Shapes that only several sliders together ask for (meta.bodyMix, made by tools/bodymix.py), e.g. a man's chest and what weight and muscle do to it: how much of each. None of them reaches the head or the feet. */
  mixed() { return (this.meta.bodyMix || []).map(({ of }) => Object.entries(of).reduce((p, [n, sign]) => p * Math.max(0, sign * this.amount(n)), 1)); }
  // ---------- height ----------
  /** Standing height in metres, without shoes, for the current person and sliders. */
  stature() {
    const { a, nHead, nBody } = this, D = this.meta, S = this.sliders, T = this.template; if (!this._ends) { let t = 0; const top = [], sole = [], H = a.idx_skinHead, B = a.idx_skinBody, G = a.rGeo; for (const i of H) t = Math.max(t, T[G[i] * 3 + 1]); for (const i of new Set(H)) if (T[G[i] * 3 + 1] > t - .03) top.push(G[i]); for (const i of new Set(B)) if (T[G[i] * 3 + 1] < .004) sole.push(G[i]); this._ends = [top, sole]; }
    const y = v => { let s = this.personBase[v * 3 + 1]; if (v < nHead) D.faceSliders.forEach((n, k) => { const w = S.face[n]; if (w) s += w * a.faceDelta[(k * nHead + v) * 3 + 1]; }); D.bodySliders.forEach((n, k) => { const w = this.amount(n); if (w) s += w * a.bodyDelta[(k * nBody + v) * 3 + 1]; }); return s; };
    return this._ends[0].reduce((m, v) => Math.max(m, y(v)), -9) - this._ends[1].reduce((m, v) => Math.min(m, y(v)), 9);
  }
  /** Shortest and tallest this person can be, in metres. */
  statureRange() { const S = this.sliders.body, h = S.height, r = [-1, 1].map(v => { S.height = v; return this.stature(); }); S.height = h; return r; }
  /** Moves the height slider so that the person stands this tall; returns the height reached. */
  setStature(metres) { const [a, b] = this.statureRange(); let s = this.stature(); for (let k = 0; k < 3; k++) { this.setBody('height', Math.min(1, Math.max(-1, this.sliders.body.height + (metres - s) / (b - a) * 2))); s = this.stature(); } return s; }
  /** How far the head has travelled from the template's place (metres up): subtract it from rest heights that shaders compare with fixed numbers. */
  get lift() { return this.joints[16] - this.templateJoints[16]; }
  shape() {
    const { a, rest, nBody, nHead } = this, D = this.meta; rest.set(this.personBase); this.joints.set(this.personJoints); this._more();
    D.faceSliders.forEach((n, s) => { const w = this.sliders.face[n]; if (!w) return; const o = s * nHead * 3; for (let i = 0; i < nHead * 3; i++) rest[i] += w * a.faceDelta[o + i]; });
    const eyeMove = [[0, 0, 0], [0, 0, 0]]; const ev = [this._eyeVerts(0), this._eyeVerts(1)];
    D.bodySliders.forEach((n, s) => { const w = this.amount(n); if (!w) return; const o = s * nBody * 3; for (let i = 0; i < nBody * 3; i++) rest[i] += w * a.bodyDelta[o + i]; for (let j = 0; j < 48; j++) this.joints[j] += w * a.bodyJoint[s * 48 + j]; for (let j = 48, o = s * (this.nJ * 3 - 48) - 48; j < this.nJ * 3; j++) this.joints[j] += w * a.bodyJoint2[o + j]; });
    this.mixed().forEach((w, s) => { if (!w) return; const I = a.mixIdx, D = a.mixDelta, o = s * I.length; for (let i = 0; i < I.length; i++) rest[I[i] * 3 + 2] += w * D[o + i]; });
    const { skin: G, joints: g } = this.fore(); for (let i = 0; i < nBody; i++) rest[i * 3 + 2] += G[i]; g.forEach((x, j) => { this.joints[j * 3 + 2] += x; });
    for (let e = 0; e < 2; e++) { const c = eyeMove[e]; for (const v of ev[e]) for (let k = 0; k < 3; k++) c[k] += (rest[v * 3 + k] - this.personBase[v * 3 + k]) / ev[e].length; this.eyes[e] = [0, 1, 2].map(k => this.personEyes[e][k] + c[k]).concat(this.personEyes[e][3]); const j = 6 + e; for (let k = 0; k < 3; k++) this.joints[j * 3 + k] = this.eyes[e][k]; }
    this._forearms(); for (const g of this.extras) {           // garments follow the body's shape change; left alone when nothing they lie on has moved, e.g. while a face slider is dragged
      const U = g.near ||= Uint16Array.from(new Set(g.bindIdx)), seen = g.seen ||= new Float32Array(U.length * 3).fill(9); let far = false; for (let i = 0; i < U.length; i++) for (let k = 0; k < 3; k++) if (Math.abs(rest[U[i] * 3 + k] - seen[i * 3 + k]) > 4e-5) far = true; if (!far) { if (g.flat) rest.set(g.flat, g.off * 3); continue; } for (let i = 0; i < U.length; i++) for (let k = 0; k < 3; k++) seen[i * 3 + k] = rest[U[i] * 3 + k];
      for (let i = 0; i < g.n; i++) for (let k = 0; k < 3; k++) { let d = 0; for (let c = 0; c < 4; c++) { const b = g.bindIdx[i * 4 + c] * 3 + k; d += g.bindWgt[i * 4 + c] * (rest[b] - this.template[b]); } rest[(g.off + i) * 3 + k] = g.base[i * 3 + k] + d; }
      g.afterShape?.(this, g); for (let i = g.off - g.lead, v = g.off + g.like; i < g.off; i++) for (let k = 0; k < 3; k++) rest[i * 3 + k] = rest[v * 3 + k]; if (g.def?.heel) (g.flat ||= new Float32Array(g.n * 3)).set(rest.subarray(g.off * 3, (g.off + g.n) * 3)); // as it is before the foot turns
    }
    const shoe = this.extras.find(g => g.def?.heel); this.drop = shoe ? this.heel.stand(shoe) : 0;
    this.tuck?.(this);                       // clothes.js: bare legs inside trousers
    for (let i = 0; i < this.nGeo; i++) { this.cur[i * 4] = rest[i * 3]; this.cur[i * 4 + 1] = rest[i * 3 + 1]; this.cur[i * 4 + 2] = rest[i * 3 + 2]; }
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); const h = Math.ceil(this.nGeo / W); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, h, gl.RGBA, gl.FLOAT, this.cur.subarray(0, h * W * 4));
    this.dirtyShape = false; this.shapeVersion = (this.shapeVersion | 0) + 1; this._lids();
  }
  /** By how many metres each body vertex and each joint is further forward than on the template; the fingers go with the hand. */
  fore() { return this._fore ||= { skin: this._arms().map(x => x * FORE), joints: this.names.map(n => /_shoulder$/.test(n) ? FORE * .3 : /_(arm|elbow|hand)/.test(n) ? FORE : 0) }; }
  /** How much of a body vertex belongs to the shoulders and arms, evened out so that chest and back give way gradually. */
  _arms() {
    const { ring: R, skinIdx: I, skinWgt: W } = this.a, n = this.nBody, own = Array.from(this.main, j => /shoulder|arm|elbow|hand/.test(this.names[j])); let a = new Float32Array(n), b = new Float32Array(n); for (let i = 0; i < n; i++) for (let k = i * 4; k < i * 4 + 4; k++) if (own[I[k]]) a[i] += W[k] / 255;
    for (let r = 0; r < 12; r++) { for (let i = 0; i < n; i++) { let s = 0; for (let k = i * 8; k < i * 8 + 8; k++) s += a[R[k]]; b[i] = (a[i] + s / 8) / 2; } [a, b] = [b, a]; } return a;
  }
  /** Places of the joints a saved person does not hold (legs, fingers), before the sliders: those of the template, moved as the skin around them differs from the template's. For nearly everybody it does not; a rounded back takes the hands along. */
  _more() { const { joints2: P, fitIdx: I, fitWgt: V } = this.a, A = this.personBase, B = this.template; for (let j = 16; j < this.nJ; j++) for (let k = 0, o = (j - 16) * 16; k < 3; k++) { let x = P[(j - 16) * 3 + k]; for (let i = o; i < o + 16; i++) x += V[i] * (A[I[i] * 3 + k] - B[I[i] * 3 + k]); this.joints[j * 3 + k] = x; } }
  _eyeVerts(e) { const k = '_ev' + e; if (this[k]) return this[k]; const m = e ? 'eyeInR' : 'eyeInL', s = new Set(); for (const r of this.a['idx_' + m]) s.add(this.a.rGeo[r]); return this[k] = [...s]; }
  _lids() {                                  // eyelid vertices that must never pass through the eyeball
    const out = [[], []]; for (const [e, n] of [[0, '_l'], [1, '_r']]) { const s = this.exprIndex['eyes_closed' + n], { exprOff: o, exprIdx: x } = this.a; const c = this.eyes[e]; for (let k = o[s]; k < o[s + 1]; k++) { const v = x[k], d = Math.hypot(this.rest[v * 3] - c[0], this.rest[v * 3 + 1] - c[1], this.rest[v * 3 + 2] - c[2]); if (d < c[3] * 1.45 && this.rest[v * 3 + 2] > c[2]) out[e].push(v, Math.max(c[3] * 1.02, Math.min(d, c[3] * 1.06))); } } this.lids = out;
  }
  /** Applies expression weights to the moving vertices and uploads them. */
  _express() {
    const { a, cur, rest, expr } = this, n = this.nMove; for (let i = 0; i < n; i++) { cur[i * 4] = rest[i * 3]; cur[i * 4 + 1] = rest[i * 3 + 1]; cur[i * 4 + 2] = rest[i * 3 + 2]; }
    for (let s = 0; s < 68; s++) { const w = expr[s]; if (Math.abs(w) < 1e-4) continue; for (let k = a.exprOff[s], e = a.exprOff[s + 1]; k < e; k++) { const v = a.exprIdx[k] * 4; cur[v] += w * a.exprDelta[k * 3]; cur[v + 1] += w * a.exprDelta[k * 3 + 1]; cur[v + 2] += w * a.exprDelta[k * 3 + 2]; } }
    for (let e = 0; e < 2; e++) { const c = this.eyes[e], L = this.lids[e]; for (let k = 0; k < L.length; k += 2) { const v = L[k] * 4, r = L[k + 1], x = cur[v] - c[0], y = cur[v + 1] - c[1], z = cur[v + 2] - c[2], d = Math.hypot(x, y, z); if (d < r) { const q = r / d; cur[v] = c[0] + x * q; cur[v + 1] = c[1] + y * q; cur[v + 2] = c[2] + z * q; } } }
    const gl = this.gl, h = Math.ceil(n / W); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, h, gl.RGBA, gl.FLOAT, cur.subarray(0, h * W * 4));
  }
  /** A hand turns over about the line of its own forearm. That of the body everybody is made from can be 8 degrees off, and the wrist would leave the forearm by centimetres. */
  _forearms() { const p = this.joints; for (const h of this.helpers) if (/_hand$/.test(this.names[h.by])) { const a = h.of * 3, b = h.by * 3, d = [0, 1, 2].map(k => p[a + k] - p[b + k]), l = Math.hypot(...d) * Math.sign(d[1] * h.axis[1]); h.axis = d.map(x => x / l); } }
  /** Pose -> matrices: the joints, parents first, then the helpers. A helper stands where its joint stands but has only a share of a turn about the length of the limb, so a leg turned outwards or a hand turned over twists evenly instead of wringing at one place. */
  _rig() {
    const { J, parents: N, joints: p, pose: q, root: r } = this; this.prevHead.set(this.head);
    if (this.socket) this.arms.forEach(a => this._upper(a));
    for (let j = 0, o = 0; j < this.nJ; j++, o += 3) if (N[j] >= 0) { const a = this.socket && this.arms.find(a => a.at === o); bend(J[N[j]], q[o], q[o + 1], q[o + 2], a ? a.p : p, a ? 0 : o, J[j]); } else { const m = rotAbout(q.subarray(o, o + 3), p.subarray(o, o + 3), J[j]); m[12] += r[0]; m[13] += r[1]; m[14] += r[2]; }
    for (let i = 0; i < this.helpers.length; i++) { const { of, by, share, axis: x } = this.helpers[i], o = by * 3, arm = this.socket && of === by && this.arms.find(a => a.at === o), d = q[o] * x[0] + q[o + 1] * x[1] + q[o + 2] * x[2], a = d && Math.sqrt(q[o] ** 2 + q[o + 1] ** 2 + q[o + 2] ** 2), w = arm ? share * arm.twist : d && 2 * share * Math.atan2(Math.sin(a / 2) / a * d, Math.cos(a / 2)); bend(J[of], x[0] * w, x[1] * w, x[2] * w, p, of * 3, J[this.nJ + i]); }
    this.head.set(J[5]);
  }
  /** A raised arm. It turns about the middle of the shoulder joint; the arm joint of the skeleton lies lower and further out, which makes no difference with the arm down, but overhead the arm would grow out of the edge of the shoulder. And the skin at its top lies the same whichever way the arm has come:
   *  how it is turned about its length is counted from the middle of where arms go, not from the hanging arm, or it would wring overhead. Leaves the point it turns about, where it points, seen from the chest, and the turn about its length that is spread along it. */
  _upper(a) {
    const { pose: q, joints: p } = this, o = a.at, x = a.length, t = this.parents[o / 3] * 3, on = this.socket; for (let k = 0; k < 3; k++) a.p[k] = p[o + k] + a.off[k] * on; const A = qvec([q[o], q[o + 1], q[o + 2]]), Q = qmul(qvec([q[t], q[t + 1], q[t + 2]]), A), d = a.way = qrot(Q, a.hang), r = q => 2 * Math.atan2(q[0] * x[0] + q[1] * x[1] + q[2] * x[2], q[3]), s = r(A), n = r(qmul(qinv(qmul(least(a.centre, d), a.to)), Q)), w = v => v - 2 * Math.PI * Math.round(v / (2 * Math.PI)); a.twist = w(s) + w(n - s) * on;
  }
  /** Where legs are bent, flesh and trousers get the shape that turning joints cannot give them (src/core/bend.js). Code and numbers are fetched when a knee first passes 20 degrees or a thigh 25: more than anybody does who just stands about. Gives what has to be skinned once more. */
  _bent(dt) { if (this.bend) return this.bend.frame(dt); const q = this.pose, I = this.jointIndex, past = (n, a) => { const o = I[n] * 3; return q[o] ** 2 + q[o + 1] ** 2 + q[o + 2] ** 2 > (a * DEG) ** 2; }; if (!this.bending && (past('left_knee', 20) || past('right_knee', 20) || past('left_leg', 25) || past('right_leg', 25))) this.bends(); return []; }
  /** Fetches them ahead of time, for whoever knows that the legs are going to move; `arms`: shoulders and elbows too, only movements have a use for them. A failed download is tried again after a while. */
  bends(arms) { const b = this._bends(); return arms ? b.then(() => this.bend?.arms()) : b; }
  _bends() { return this.bending ||= import('./bend.js').then(m => new m.Bend(this).load()).then(b => { this.bend = b; }).catch(e => { console.warn('bent legs: ' + e.message); setTimeout(() => { this.bending = null; }, 6000); }); }
  /** Resolves when all that the present pose needs has arrived: a photo waits for it. */
  async ready() { await this.bending; await this.bend?.arming; await this.bend?.ready(); }
  /** Call once per frame after changing expr / pose / sliders. dt: seconds since the last call. */
  update(dt = 0) {
    if (this.dirtyShape) this.shape(); this._express(); this.bonesLast.data.set(this.bones.data); this.keep(); this.feet?.apply(); this._rig(); this.bones.upload(); const gl = this.gl; this.flip ^= 1; const h = Math.ceil(this.nGeo / W), vp = [0, 0, W, h], U = { tRest: this.tRest, tIdx: this.tIdx, tWgt: this.tWgt, uHand: [this.fingers[0], this.fingers[1], this.curlScale || 0] }, F = this.flesh?.frame(dt), skin = F ? this.flesh.pSkin : this.pSkin; if (F) Object.assign(U, F);
    fullscreen(gl, skin, this.rtPos[this.flip], U, vp);
    if (this.first) { fullscreen(gl, skin, this.rtPos[this.flip ^ 1], U, vp); this.prevHead.set(this.head); this.bonesLast.data.set(this.bones.data); this.first = false; }
    const more = this._bent(dt); for (const b of more) fullscreen(gl, F ? this.flesh.pBend : this.bend.pBend, this.rtPos[this.flip], { ...U, ...b.U }, b.vp);
    const c = this.cloth; if (c) { c.update(dt); c.carry(u => { const b = more.find(b => b.g === c.top); fullscreen(gl, b ? this.bend.both : this.pCloth, this.rtPos[this.flip], { ...U, ...u, ...b?.U }, [0, c.tCarry.y0, W, c.tCarry.rows]); }); }
    this.normals(0, h);
  }
  /** Normals of the posed vertices in these rows of the textures. */
  normals(y, rows) { fullscreen(this.gl, this.pNrm, this.rtNrm, { tPos: this.posTex, tRing: this.tRing }, [0, y, W, rows]); }
  get posTex() { return this.rtPos[this.flip].tex[0]; } get prevPosTex() { return this.rtPos[this.flip ^ 1].tex[0]; } get nrmTex() { return this.rtNrm.tex[0]; }
  /** Where a vertex is now, as its joints carry it (expression included, moving cloth not): worked out on the processor, for picking and focus. */
  posed(i, out = [0, 0, 0]) {
    const { cur: c, skinI: I, skinW: V, J } = this, o = i * 4, x = c[o], y = c[o + 1], z = c[o + 2], put = (m, w) => { a += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); b += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); d += w * (m[2] * x + m[6] * y + m[10] * z + m[14]); }; let a = 0, b = 0, d = 0, s = 0;
    for (let k = o; k < o + 4; k++) { const w = V[k]; if (!w) continue; s += w; put(J[I[k]], w); }
    out[0] = a / s; out[1] = b / s; out[2] = d / s; return out;
  }
  /** The same, roughly and ten times faster: as if the vertex hung on the one joint that counts most. For looking through all of them. */
  about(i, out) { const c = this.cur, m = this.J[this.skinI[i * 4]], x = c[i * 4], y = c[i * 4 + 1], z = c[i * 4 + 2]; out[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; out[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; out[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return out; }
  /** CPU position of a geometry vertex in the rest pose (person + sliders, no expression). */
}
/** onProgress(bytes so far) starts again from 0 if a try fails. */
export const fetchBytes = (url, onProgress) => download(url, async r => {
  if (!onProgress || !r.body) return r.arrayBuffer();
  const rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress(n); } const o = new Uint8Array(n); n = 0; for (const p of parts) { o.set(p, n); n += p.length; } return o.buffer;
});
