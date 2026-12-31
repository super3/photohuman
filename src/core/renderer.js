// The engine: owns the human, environment, lights, camera and every pass. Materials plug in through addMaterial().
import { Program, Block, target, freeTarget, texture, freeTex, fullscreen, FULL_VS, solid, F } from './gl.js';
import * as M from './math.js';
import { Human } from './human.js';
import { Environment } from './env.js';
import { COMMON, VERTEX } from '../shaders/common.glsl.js';
import * as POST from './post.glsl.js';
import { Room } from './room.js';
import { soles, sheet, trace } from './sole.js';

const FRAME_FIELDS = [
  ['uVP', 'mat4'], ['uVPnj', 'mat4'], ['uPrevVP', 'mat4'], ['uView', 'mat4'], ['uInvVP', 'mat4'], // jittered, unjittered, previous unjittered
  ['uHeadM', 'mat4'], ['uPrevHeadM', 'mat4'], ['uHairM', 'mat4'],   // rest head -> world (this and last frame); world -> hair volume 0..1
  ['uLMat', 'mat4', 4],
  ['uCam', 'vec4'],      // xyz position, w = pixels per metre at 1 m distance
  ['uRes', 'vec4'],      // w, h, 1/w, 1/h of the internal image
  ['uJit', 'vec4'],      // jitter in NDC (xy) and pixels (zw)
  ['uTime', 'vec4'],     // seconds, dt, frame number, photo sample number
  ['uFlags', 'vec4'],    // x photo mode, y debug view, z -, w light count
  ['uEnvRot', 'vec4'],   // cos, sin, intensity, top roughness mip
  ['uSH', 'vec4', 9], ['uLDir', 'vec4', 4], ['uLCol', 'vec4', 4], ['uLInfo', 'vec4', 4], // dir to light + tan(radius); irradiance + "has own highlight"; map width m, depth range m, texel m, casts shadow
  ['uLayA', 'vec4'],     // wipe heights: x relief, y skin colour, z eyes, w cloth colour (-9 = fully on, 9 = off)
  ['uLayB', 'vec4'],     // x wireframe strength, y hair grown 0..1, z room visible 0..1, w -
  ['uEyeL', 'vec4'], ['uEyeR', 'vec4'],                             // world centre and radius
  ['uEyeRotL', 'mat4'], ['uEyeRotR', 'mat4'],                       // rest -> world for each eyeball
  ['uHair', 'vec4'],     // x density 1/m, y march length m, z on
  ['uExprA', 'vec4'], ['uExprB', 'vec4'],                           // wrinkle drivers: brow raise, brow lower, squint L, squint R | smile L, smile R, nose wrinkle, jaw open
];
export const DEFAULTS = {
  env: 'office', envYaw: 0, envIntensity: 1, exposure: 1, contrast: 1, saturation: 1, warmth: 0, bloom: .05, vignette: .1, grain: .035, sharpen: .35,
  aperture: 11, backdrop: 'room', backdropColor: [.032, .036, .042],
  key: { on: false, yaw: 40, pitch: 35, power: 2, size: 8, warm: .3 }, rim: { on: false, yaw: 205, pitch: 25, power: 3, size: 6, warm: 0 },
  scale: 1, strands: 1, sss: 1, aoOn: true, shadowSize: 1024, hairSamples: 4,
  layers: { relief: -9, skin: -9, eyes: -9, cloth: -9, wire: 0, hair: 1, room: 1 },
};
const merge = (a, b) => { for (const k in b) if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; return a; };

const REACH = ['left', 'right'].flatMap(s => ['hand', 'elbow', 'knee', 'foot'].map(n => s + '_' + n)); // the ends of the person, see _bounds()
const LENS = .06;  // the person is blurred by this share of the aperture, the room by all of it: at the usual opening a face is sharp from nose to ear, on dense screens too
const SOFT = .13; // smallest lamp radius in radians: tiny ceiling spots would otherwise cut hard shadow edges across the chest
const FLOOR = 25000; // ms a photo waits for the picture of the floor; without it the panorama shows a softer one
/** Lets the page do something else for a moment. The timers of a hidden tab fire once a second, later once a minute; messages always arrive at once. */
const breathe = () => new Promise(r => { if (!globalThis.document?.hidden) return setTimeout(r); const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
export class Engine {
  constructor(canvas, { base = 'assets/' } = {}) {
    this.canvas = canvas; this.base = base; const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('no-webgl2'); if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no-float-targets');
    this.floatLinear = !!gl.getExtension('OES_texture_float_linear');      // many phones cannot smooth 32-bit textures: sampling one with 'linear' would read black
    for (const e of ['OES_texture_float_linear', 'EXT_float_blend', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile']) gl.getExtension(e);
    this.params = structuredClone(DEFAULTS); this.materials = []; this.modules = []; this.time = 0; this.frameNo = 0; this.reset = true;
    this.view = 'skin'; this.inside = null;   // 'muscles' and 'bones' show what lies under the skin: src/muscles.js, which sets both
    this.stage = null; /* a plain studio in place of the room: { color, line: what the lines on its floor take away, gap: metres between them, mix: how much of it (1), ring: [x, z, radius, strength] marks a place, counted like engine.motion.place } */ this.camera = { target: [0, 1.545, .02], yaw: 0, pitch: 2, dist: 1.12, fov: 23 }; this.focus = null; this.part = null; /* the frame of a photo inside the live picture, which gets the dark corners then (uPart in post.glsl.js); null: all of it */
    this.block = new Block(gl, 'Frame', FRAME_FIELDS); this.prefix = this.block.glsl + COMMON;
    this.dummy3D = texture(gl, 1, 1, 'R8', new Uint8Array([0]), { target: gl.TEXTURE_3D, depth: 1 }); this.white = solid(gl, [255, 255, 255, 255]); this.black = solid(gl, [0, 0, 0, 0]);
    this.hairVolume = { tex: this.dummy3D, matrix: M.ident(), density: 0, reach: .06, on: false }; // set by the hair module
    this.post = {}; for (const [k, src] of Object.entries(POST)) this.post[k] = new Program(gl, k, FULL_VS, this.prefix + src, k === 'SSS' ? { SSS_N: 22 } : {}); this.room = new Room(gl, this.prefix);
    this.prevVP = null;
  }
  async init(onProgress = () => {}) {
    this.human = new Human(this.gl, this.base); this.env = new Environment(this.gl, this.base);
    await Promise.all([this.human.load(n => onProgress(n)), this.env.load().then(() => this.env.set(this.params.env))]);
  }
  /** Extends default parameters: modules call this with their own section, e.g. {hair:{...}}. Existing values win. */
  addDefaults(d) { this.params = merge(structuredClone(d), this.params); merge(this.defaults ||= {}, structuredClone(d)); }
  set(patch) { merge(this.params, patch); }
  addModule(m) { this.modules.push(m); return m; }           // {update(engine, dt)} runs before the human is deformed
  addMaterial(m) { this.materials.push(m); return m; }
  removeMaterial(m) { this.materials = this.materials.filter(x => x !== m); }
  /** Bindings every material needs. */
  shared() { const h = this.human; return this._shared = { tPos: h.posTex, tPrev: h.prevPosTex, tNrm: h.nrmTex, tRestPos: h.tRest, tEnvSpec: this.env.cur.cube, tShadow: this.shadowTex, tHairVol: this.hairVolume.tex, tAO: this.aoTex || this.white }; }
  _shadowSetup(n) {
    const gl = this.gl, s = this.params.shadowSize; if (this.shadowTex && this.shadowTex.s === s) return; if (this.shadowTex) { gl.deleteTexture(this.shadowTex.tex); this.shadowFB.forEach(f => gl.deleteFramebuffer(f)); }
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT32F, s, s, 4); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.NEAREST); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.CLAMP_TO_EDGE);
    this.shadowTex = { tex: t, target: gl.TEXTURE_2D_ARRAY, s }; this.shadowFB = [0, 1, 2, 3].map(i => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, t, 0, i); gl.drawBuffers([gl.NONE]); return f; });
  }
  _targets(w, h, photo, hair = this.params.hairSamples) {
    const k = [w, h, photo, hair].join(); if (this.rtKey === k) return; this._freeTargets(); try { this._make(w, h, photo, hair); this.rtKey = k; } catch (e) { this._freeTargets(); throw e; } // out of memory: the next frame starts from nothing instead of drawing with half of them
  }
  _make(w, h, photo, hair) {
    const gl = this.gl, R = this.rt = {};
    R.g = target(gl, w, h, ['RGBA16F', 'RGBA16F', 'RGBA16F', 'RGBA16F'], { depth: 'tex', filter: 'linear' });
    const pre = R.pre = target(gl, w, h, ['RG16F'], {}); gl.bindFramebuffer(gl.FRAMEBUFFER, pre.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.g.depth.tex, 0);
    if (!photo) { R.ao = target(gl, w, h, ['RG16F']); R.ao2 = target(gl, w, h, ['RG16F'], { filter: 'linear' }); R.dof = target(gl, w, h, ['RGBA16F'], { filter: 'linear' }); R.coc = target(gl, Math.ceil(w / 8), Math.ceil(h / 8), ['R16F'], { filter: 'linear' }); }
    this.room.targets(R, w, h, photo); R.sss = target(gl, w, h, ['RGBA16F']);
    const smp = Math.min(hair, gl.getParameter(gl.MAX_SAMPLES)); R.hms = target(gl, w, h, ['RGBA16F', 'RGBA16F'], { depth: true, samples: Math.max(2, smp) }); R.h0 = target(gl, w, h, ['RGBA16F']); R.h1 = target(gl, w, h, ['RGBA16F']);
    R.c = target(gl, w, h, ['RGBA16F', 'RGBA16F'], { filter: 'linear' }); R.hist = []; for (const _ of 'ab') R.hist.push(target(gl, w, h, [photo ? 'RGBA32F' : 'RGBA16F'], { filter: photo && !this.floatLinear ? 'nearest' : 'linear' }));
    R.bl = []; for (let i = 0, x = w >> 1, y = h >> 1; i < 5 && x > 4 && y > 4; i++, x >>= 1, y >>= 1) { const b = []; R.bl.push(b); for (const _ of 'ab') b.push(target(gl, x, y, ['RGBA16F'], { filter: 'linear' })); }
    this.reset = true; this.hi = 0;
  }
  _freeTargets() { this.rtKey = ''; if (!this.rt) return; for (const v of Object.values(this.rt)) for (const t of [v].flat(2)) freeTarget(this.gl, t); this.rt = null; }
  eyeWorld(e) { return M.xform(this.human.J[6 + e], this.human.eyes[e]); }
  camPos(c = this.camera) { const y = c.yaw * M.DEG, p = c.pitch * M.DEG; return [c.target[0] + c.dist * Math.sin(y) * Math.cos(p), c.target[1] + c.dist * Math.sin(p), c.target[2] + c.dist * Math.cos(y) * Math.cos(p)]; }
  /** Height of the view in radians; portrait windows see more above and below, or little would be left at the sides. */
  fovOf(fov, asp) { return asp < 1 ? 2 * Math.atan(Math.tan(fov * M.DEG / 2) * Math.min(1.45, 1 / asp)) : fov * M.DEG; }
  _frame(w, h, photo) {                                  // fills the uniform block
    const P = this.params, B = this.block, H = this.human, c = this.camera, asp = w / h; let eye = this.camPos(), tgt = c.target;
    const fov = this.fovy = this.fovOf(c.fov, asp);
    const L0 = this.eyeWorld(0), L1 = this.eyeWorld(1), dl = M.len(M.sub(L0, eye)), dr = M.len(M.sub(L1, eye)); const fwd = M.norm(M.sub(tgt, eye)), px = h / (2 * Math.tan(fov / 2)); if (!photo) this._carry(eye, fwd, px); this.focusDist = this.focus ?? this._autofocus(eye, fwd, dl < dr ? L0 : L1, Math.tan(fov / 2), asp, photo); if (!photo) this.was = { eye, fwd, px, dist: this.focusDist };
    const ap = P.aperture / 1000 * LENS; this.apertureR = ap; let view = M.lookAt(eye, tgt), proj = M.perspective(fov, asp, .04, 30); const centre = [eye, view], proj0 = proj.slice();
    const vpnj0 = M.mul(proj, view); let jx, jy;
    if (photo) {
      const s = photo.i; jx = M.halton(s + 1, 2) - .5; jy = M.halton(s + 1, 3) - .5; const g = 1.5; jx *= g; jy *= g; // thin lens: move the eye on the aperture disc and shear so the focus plane stays put
      const r = ap * Math.sqrt(M.halton(s + 1, 5)), a = 2 * Math.PI * M.halton(s + 1, 7), ox = r * Math.cos(a), oy = r * Math.sin(a), X = [view[0], view[4], view[8]], Y = [view[1], view[5], view[9]];
      eye = M.add(eye, M.add(M.scale(X, ox), M.scale(Y, oy))); view = M.mul(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -ox, -oy, 0, 1]), view); proj[8] -= ox * proj[0] / this.focusDist; proj[9] -= oy * proj[5] / this.focusDist;
    } else { const n = this.frameNo % 16 + 1; jx = M.halton(n, 2) - .5; jy = M.halton(n, 3) - .5; }
    const vpnj = M.mul(proj, view), pj = proj.slice(); pj[8] -= 2 * jx / w; pj[9] -= 2 * jy / h; const vp = M.mul(pj, view); // content moves by +jitter pixels
    B.set('uVP', vp).set('uVPnj', photo ? vpnj : vpnj0).set('uPrevVP', this.prevVP || vpnj0).set('uView', view).set('uInvVP', M.invert(vp)); this.nextPrevVP = vpnj0; this.vp = vpnj0; this.eyePos = eye;
    B.set('uHeadM', H.head).set('uPrevHeadM', H.prevHead).set('uHairM', M.mul(this.hairVolume.matrix, M.invert(H.head)));
    this.pxPerM = h / (2 * Math.tan(fov / 2)); B.set('uCam', [...eye, this.pxPerM]).set('uRes', [w, h, 1 / w, 1 / h]).set('uJit', [2 * jx / w, 2 * jy / h, jx, jy]).set('uTime', [this.time, this.dt || .016, this.frameNo, photo ? photo.i : 0]);
    const rot = this.env.rot(), I = P.envIntensity * (this.env.cur.meta.level || 1); B.set('uEnvRot', [rot[0], rot[1], I, this.env.maxMip]); const m = this.env.cur.meta; for (let i = 0; i < 9; i++) B.set('uSH', photo ? [0, 0, 0, 0] : [...m.sh[i], 0], i);
    // lights: {dir, irr, rad, spec}
    const user = [], add = l => { const y = (l.yaw) * M.DEG, p = l.pitch * M.DEG, k = l.power, wm = l.warm; user.push({ dir: [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], irr: [k * (1 + .18 * wm), k, k * (1 - .42 * wm)], rad: l.size * M.DEG, spec: 1 }); }; if (P.key.on) add(P.key); if (P.rim.on) add(P.rim); this.lamps = user; this._ground(...centre, proj0, Math.tan(fov / 2), asp);
    let lights;
    if (photo) {
      const j = (l, q) => { const r = l.rad * Math.sqrt(M.halton(photo.i * 1 + 1, 11)), a = 2 * Math.PI * M.halton(photo.i + 1 + q * 37, 13), b = M.norm(M.cross(Math.abs(l.dir[1]) < .95 ? [0, 1, 0] : [1, 0, 0], l.dir)), t = M.cross(l.dir, b); return { ...l, dir: M.norm(M.add(l.dir, M.add(M.scale(b, Math.tan(r) * Math.cos(a)), M.scale(t, Math.tan(r) * Math.sin(a))))), rad: 0 }; };
      lights = user.map(j); const n = 4 - lights.length; for (let k = 0; k < n; k++) { const q = photo.i * n + k; const s = this.env.sample((q * .7548776662466927 + .5) % 1, (q * .5698402909980532 + .5) % 1); lights.push({ dir: j({ dir: s.dir, rad: SOFT }, k + 1).dir, irr: s.rad.map(x => x * I / n), rad: 0, spec: 0 }); }
    } else { const env = m.lights.map(l => ({ dir: this.env.toWorld(l.dir), irr: l.irr.map(x => x * I), rad: Math.max(l.rad, SOFT), spec: 0 })); lights = [...user, ...env].slice(0, 4); }
    this.lights = lights; const st = this.ground.stand, went = (hd => [0, 2].map(k => { const d = hd[k] - H.eyes[0][k]; return d - M.clamp(d, -.08, .08); }))(this._middle(M.xform(H.head, H.eyes[0]))), /* somebody who bows, walks or steps aside takes the box with them */ sc = [went[0], Math.min(tgt[1], this.human.eyes[0][1] + .016) - .02, went[1]], sr = M.clamp(c.dist * Math.tan(fov / 2) * Math.max(1, asp) * 1.15 + .06, .3, 1.05) + .2 * st; const S = P.shadowSize;
    const flat = this.acting?.base && this._lying(tgt, sr); if (flat) for (let k = 0; k < 3; k++) sc[k] += (flat[k] - sc[k]) * flat[3];
    lights.forEach((l, i) => { const v = M.lookAt(M.add(sc, M.scale(l.dir, 1.5)), sc, Math.abs(l.dir[1]) > .95 ? [0, 0, 1] : [0, 1, 0]); B.set('uLMat', M.mul(M.ortho(-sr, sr, -sr, sr, .2, 2.7), v), i).set('uLDir', [...l.dir, Math.tan(l.rad)], i).set('uLCol', [...l.irr, l.spec], i).set('uLInfo', [2 * sr, 2.5, 2 * sr / S, 1], i); });
    B.set('uFlags', [photo ? 1 : 0, this.debug || 0, 0, lights.length]); const l = P.layers; B.set('uLayA', [l.relief, l.skin, l.eyes, l.cloth]).set('uLayB', [l.wire, l.hair, l.room, 0]);
    B.set('uEyeL', [...L0, H.eyes[0][3]]).set('uEyeR', [...L1, H.eyes[1][3]]).set('uEyeRotL', H.J[6]).set('uEyeRotR', H.J[7]);
    const v = this.hairVolume; B.set('uHair', [v.density * Math.min(1, l.hair), v.reach, v.on && l.hair > .01 ? 1 : 0, 0]); const e = n => H.expr[H.exprIndex[n]] || 0, a2 = n => .5 * (e(n + '_l') + e(n + '_r'));
    B.set('uExprA', [Math.max(a2('inner_brow_raiser'), a2('outer_brow_raiser')), a2('brow_lowerer'), Math.max(e('cheek_raiser_l'), e('lid_tightener_l') * .6), Math.max(e('cheek_raiser_r'), e('lid_tightener_r') * .6)]).set('uExprB', [e('lip_corner_puller_l'), e('lip_corner_puller_r'), a2('nose_wrinkler'), e('jaw_drop')]); B.upload();
  }
  /** Focus distance: the nearer eye while the face is in the picture, otherwise whatever part of the person is in the middle. Glides from one to the other, starting at the spot that was sharp before (`_carry`): gliding between distances instead would fall behind whenever the camera moves in or out. */
  _autofocus(eye, fwd, near, tan, asp, photo) {
    const H = this.human, J = H.head, v = M.sub(near, eye), z = Math.max(.12, M.dot(v, fwd)), off = M.len(M.sub(v, M.scale(fwd, z))) / z, face = (J[8] * v[0] + J[9] * v[1] + J[10] * v[2]) / M.len(v); // -1 = looking straight here
    const see = M.smooth(1.3, .9, off / (tan * Math.max(1, asp))) * M.smooth(.35, -.05, face); let f = z + .012;
    if (see < 1) {
      const n = H.nGeo, p = [0, 0, 0]; let best = 1e9, d = z; for (let i = 0; i < n; i += 5) { H.about(i, p); const a = p[0] - eye[0], b = p[1] - eye[1], c = p[2] - eye[2]; const t = a * fwd[0] + b * fwd[1] + c * fwd[2]; if (t < .08) continue; const o = Math.sqrt(Math.max(0, a * a + b * b + c * c - t * t)) / (t * tan), s = t + 3 * Math.max(0, o - .15) * t; if (s < best) { best = s; d = t; } }
      f = 1 / (see / f + (1 - see) / (d + .01));
    }
    const k = this.reset || photo || !this.sharpAt ? 1 : 1 - Math.exp(-(this.dt || .016) * 7); return 1 / (1 / f * k + (1 - k) / (this.sharpAt || f));
  }
  /** The camera has moved since the last picture: how far away is the spot now that was sharp then, and how much larger is it drawn (`zoomed`, 0 = as large, .1 = a tenth larger)? */
  _carry(eye, fwd, px) {
    const w = this.was; this.zoomed = 0; if (!w || this.reset) return; const z = M.dot(M.sub(M.add(w.eye, M.scale(w.fwd, w.dist)), eye), fwd); this.sharpAt = z > .08 ? z : null; if (z > .08) this.zoomed = Math.log(px / z / (w.px / w.dist));
  }
  /** Where the soles touch the floor, what stands on it, and everything about this camera that the room and the floor need. What depends on the shape alone is kept in the places of the rest pose and moved with its joint in every frame. */
  _ground(eye, view, proj, tan, asp) {
    const H = this.stands, G = this.ground ||= {}; if (G.v !== H.shapeVersion || G.of !== H) {
      G.v = H.shapeVersion; G.of = H; const r = H.rest, J = H.joints; let y = 1e9; for (let i = H.nHead; i < H.nGeo; i++) if (r[i * 3 + 1] < y) y = r[i * 3 + 1]; G.y = y = M.clamp(y, -.2, .2); const low = []; for (let i = H.nHead; i < H.nGeo; i++) if (r[i * 3 + 1] < y + .035) low.push([r[i * 3], r[i * 3 + 2]]);
      G.foot = [1, -1].map(s => { // the outline of each sole: a capsule that may be wider at the toes
        const P = low.filter(p => p[0] * s > 0), n = P.length; if (!n) return [s * .1, .02, 0, .1, .04, .04]; let X = 0, Z = 0, xx = 0, zz = 0, xz = 0; for (const [x, z] of P) { X += x / n; Z += z / n; } for (const [x, z] of P) { xx += (x - X) ** 2; zz += (z - Z) ** 2; xz += (x - X) * (z - Z); }
        const a = .5 * Math.atan2(2 * xz, zz - xx), u = Math.sin(a), v = Math.cos(a); let l0 = 0, l1 = 0; const w = [.02, .02]; for (const [x, z] of P) { const t = (x - X) * u + (z - Z) * v, q = Math.abs((x - X) * v - (z - Z) * u), k = t > 0 ? 1 : 0; l0 = Math.min(l0, t); l1 = Math.max(l1, t); w[k] = Math.max(w[k], q); }
        const c = (l0 + w[0] + l1 - w[1]) / 2, h = Math.max(.02, (l1 - w[1] - l0 - w[0]) / 2); return [X + u * c, Z + v * c, u * h, v * h, w[0], w[1]]; });
      const k = H.sliders.body.weight || 0, I = H.jointIndex, j = n => [I[n], J[I[n] * 3], J[I[n] * 3 + 1], J[I[n] * 3 + 2]], T = j('hips'), N = j('neck'); G.mid = [(G.foot[0][0] - G.foot[0][2] * .5 + G.foot[1][0] - G.foot[1][2] * .5) / 2, (G.foot[0][1] - G.foot[0][3] * .5 + G.foot[1][1] - G.foot[1][3] * .5) / 2]; // the middle between the heels
      G.body = [...['left', 'right'].flatMap(s => { const [l, n, f] = ['leg', 'knee', 'foot'].map(p => j(s + '_' + p)); return [[l, .078 + .014 * k, n], [n, .052 + .006 * k, f]]; }), [T, .15 + .03 * k, [I.spine_3, 0, N[2] - .1, N[3] - .02]], [[I.head, 0, N[2] + .1, N[3] + .03], .088, [I.head, 0, N[2] + .2, N[3] + .03]]]; // thighs, shins, trunk and head as capsules: joint and place of each end
    }
    const E = this.env, m = E.cur.meta, X = [view[0], view[4], view[8]], Y = [view[1], view[5], view[9]], Z = [-view[2], -view[6], -view[10]], q = M.sub([0, G.y, .03], eye), low = M.dot(q, Y) / (Math.max(.1, M.dot(q, Z)) * tan); G.stand = M.smooth(-2.6, -1.2, low) * M.smooth(G.y, G.y + .5, eye[1]); // the feet are in the picture, or nearly
    const lo = M.sub(Z, M.scale(Y, tan)), up1 = eye[1] - G.y; G.seen = up1 > 0 && lo[1] < 0 && Math.hypot(lo[0], lo[2]) * up1 / -lo[1] < Math.hypot(eye[0], eye[2]) + 5; const at = p => M.xform(H.J[p[0]], p.slice(1)), f = E.cur.floor; if (G.stand) this._soles(); if (G.seen && !f && this.params.backdrop === 'room' && !this.stage) E.floor(); G.in = f ? M.clamp((G.in || 0) + (this.reset || this.photo ? 1 : (this.dt || .016) * 3)) : 0; if (G.env !== E.cur) { G.env = E.cur; G.in = f ? 1 : 0; }
    const hip = (p => [p[0] - H.joints[0], p[2] - H.joints[2]])(M.xform(H.J[0], H.joints)); /* how far the pelvis has moved over the floor */ G.view = { proj, view, eye, turn: [Math.cos(E.yaw), Math.sin(E.yaw)], floor: G.y, ray: [...M.scale(X, tan * asp), 0, ...M.scale(Y, tan), 0, ...Z, 0, ...eye, 0] };
    const s = 1 / (5.2 * m.height), P = this.params, I = P.envIntensity * (m.level || 1), L = m.lights, up = (n, k) => Math.max(1e-4, (n[0][k] * .282095 + n[1][k] * .488603 - n[6][k] * .315392 - n[8][k] * .546274) * I), key = L.map(l => E.toWorld(l.dir)), kc = L.map((l, i) => l.irr.map(x => x * I * Math.max(0, key[i][1]) / Math.PI)), amb = [0, 1, 2].map(k => up(m.sh, k)), z4 = [0, 0, 0, 0];
    G.c = { uRay: G.view.ray, uGnd: G.y, tFloor: f || this.black, uFloor: [Math.cos(E.yaw) * s, Math.sin(E.yaw) * s, m.height, G.in], tSole: this.soleTex || this.white, uSole: this._feet(), uMid: this._under(hip), ...this._hands(), uBody: G.body.flatMap(([a, r, b]) => [...at(a), r, ...at(b), 0]),
      uKeyD: [0, 1, 2].flatMap(i => key[i] ? [...key[i], Math.tan(Math.max(L[i].rad, SOFT) * 1.5)] : z4), uKeyC: [0, 1, 2].flatMap(i => kc[i] ? [...kc[i], 0] : z4), uAmb: amb, uGndE: amb.map((a, k) => a + kc.reduce((n, c) => n + c[k], 0) + this.lamps.reduce((n, l) => n + l.irr[k] * Math.max(0, l.dir[1]) / Math.PI, 0)) };
  }
  /** The middle of the body on the floor, and how far that is from being over two feet that stand: 0 for everybody who stands or walks, more in a jump and in a push-up. */
  _under(hip) {
    const H = this.human, G = this.ground, I = H.jointIndex, x = G.mid[0] + hip[0], z = G.mid[1] + hip[1]; let X = 0, Z = 0, up = 9; ['left', 'right'].forEach((s, i) => { const f = G.foot[i], p = M.xform(H.J[I[s + '_foot']], [f[0] - f[2] * .5, G.y, f[1] - f[3] * .5]); X += p[0] / 2; Z += p[2] / 2; up = Math.min(up, M.xform(H.J[I[s + '_toe_base']], [f[0] + f[2], G.y, f[1] + f[3]])[1] - G.y); });
    return [x, z, Math.max(0, Math.hypot(X - x, Z - z) - .18) + 2 * Math.max(0, up - .03)];
  }
  /** Hands that lie on the floor make it dark round them, as shoes do. */
  _hands() {
    const H = this.human, G = this.ground, I = H.jointIndex, P = [], w = ['left', 'right'].map(s => { const j = I[s + '_hand'], T = H.J[j], at = n => M.xform(T, [0, 1, 2].map(k => H.joints[I[n] * 3 + k])), a = at(s + '_hand'), k = M.smooth(.11, .06, a[1] - G.y); for (const n of ['index', 'ring']) { const b = at(`${s}_hand_${n}_3`), u = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, m = 1 + .03 / u; P.push(a[0], a[2], a[0] + (b[0] - a[0]) * m, a[2] + (b[2] - a[2]) * m); } return k; }); return { uPalm: P, uPress: w };
  }
  /** Where the picture of each sole lies now, and how high each part of the sole is above the floor: for the way from the floor back to the shoe at rest cosine and sine of its turn and where the corner is; then height = x, z and corner for the foot up to the ball, and the same for the toes, which stay flat while a heel comes up. */
  _feet() {
    const H = this.human, G = this.ground, I = H.jointIndex; return ['left', 'right'].flatMap((s, i) => { const S = G.sole?.[i]; if (!S) return [1, 0, 99, 99, 0, 0, 0, 0, 0, 0, 0, 0]; const j = I[s + '_toe_base'], T = H.J[j], F = H.J[I[s + '_foot']], [x, z] = [H.joints[j * 3], H.joints[j * 3 + 2]], q = M.xform(T, [x, G.y, z]), l = Math.hypot(T[8], T[10]) || 1, c = T[10] / l, n = T[8] / l;
      const high = A => [A[1], A[9], A[1] * S[0] + A[5] * G.y + A[9] * S[1] + A[13] - G.y, 0]; return [c, n, x - S[0] - c * q[0] + n * q[2], z - S[1] - n * q[0] - c * q[2], ...high(F), ...high(T)]; });
  }
  /** The dark line where the shoes touch the floor (see sole.js). Made again when the feet have changed and nobody is dragging a slider any more. */
  _soles() {
    const H = this.stands, G = this.ground, now = performance.now(); if (G.sv !== H.shapeVersion || G.on !== H) { G.sv = H.shapeVersion; G.on = H; G.at = now; G.due = true; } if (!G.due || this.soleTex && !this.photo && now - G.at < 150) return; G.due = false; const mark = trace(H); if (mark === G.mark) return; G.mark = mark;
    const gl = this.gl, S = soles(H, G.y), { w, h, data } = sheet(S); G.sole = S.map(s => s.box); if (this.soleTex) freeTex(gl, this.soleTex); this.soleTex = texture(gl, w, h, 'R8', data, { filter: 'mip' });
  }
  /** What the floor carries: in muscle and bones view nobody wears shoes. */
  get stands() { return this.view === 'skin' ? this.human : this.inside.bare; }
  /** Whether a material belongs into the present view: `views` names them, without it only 'skin'. */
  sees(m) { return m.views ? m.views.includes(this.view) : this.view === 'skin'; }
  _each(fn) { for (const m of this.materials) if (this.sees(m) && m.visible !== false && !(m.visible instanceof Function && !m.visible(this))) fn(m); }
  _scene(w, h, photo) {                                  // renders one jittered image into rt.c
    const gl = this.gl, P = this.params, R = this.rt; this._shadowSetup(); this._frame(w, h, photo); const sh = this.shared(); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    for (let i = 0; i < this.lights.length; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFB[i]); gl.viewport(0, 0, P.shadowSize, P.shadowSize); gl.enable(gl.DEPTH_TEST); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); this._each(m => m.kind !== 'hair' && m.castShadow !== false && m.draw(this, 'SHADOW', { ...sh, uLight: i })); }
    if (P.layers.hair > .005) this._each(m => m.prepare?.(this, this.shared())); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.pre.fb); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); this._each(m => m.kind !== 'hair' && m.draw(this, 'DEPTH', sh));
    if (!photo && P.aoOn) { const p = [1 / this._proj(w, h)[0], 1 / this._proj(w, h)[1], .04, 30]; fullscreen(gl, this.post.AO, R.ao, { tDepth: R.g.depth, tN: R.pre.tex[0], uProj: p }); fullscreen(gl, this.post.AOBLUR, R.ao2, { tIn: R.ao.tex[0] }); this.aoTex = R.ao2.tex[0]; } else this.aoTex = this.white;
    const s2 = this.shared(); gl.bindFramebuffer(gl.FRAMEBUFFER, R.g.fb); gl.viewport(0, 0, w, h); gl.enable(gl.DEPTH_TEST); gl.depthMask(false); for (let i = 0; i < 4; i++) gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, i === 2 ? 1e3 : 0]); this._each(m => m.kind !== 'hair' && m.draw(this, 'SHADE', s2)); gl.depthMask(true);
    // scattering radius: red travels furthest (much more than this draws a red line along every shadow)
    const k = P.sss; fullscreen(gl, this.post.SSS, R.sss, { tDiff: R.g.tex[0], tAlb: R.g.tex[2], uScatter: [.0008 * k, .00042 * k, .00023 * k, this.pxPerM] });
    // what is behind the person comes before the hair pass, because glasses show it too
    const T = this.view !== 'skin' && this.inside?.stage() || this.stage, room = P.backdrop === 'room' && !(T && (T.mix ?? 1) >= 1) ? P.layers.room : 0, V = this.ground.view, enc = this.env.index.enc, bl = Math.exp(Math.round(Math.log(P.aperture / this.focusDist + 1e-3) * 250) / 250), key = room > 0 ? [w, h, this.env.cur.meta.id, bl, P.exposure, P.envIntensity, V.floor, ...V.turn, ...[...V.ray, V.proj[0]].map(x => x.toFixed(5))].join() : '';
    if (room > 0 && !photo?.i && (photo || this.room.key !== key)) { this.room.key = key; this.room.draw(R, this.env.cur, enc, { ...V, width: w, lens: [P.aperture / 1000, 1 / this.focusDist, this.pxPerM], white: 3 / Math.max(P.exposure * P.envIntensity * (this.env.cur.meta.level || 1), .05) }); }
    const hair = this.materials.filter(m => m.kind === 'hair' && this.sees(m)); const useHair = this.hairy = hair.length > 0 && P.layers.hair > .005;
    if (useHair) {
      for (const t of [R.h0, R.h1]) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); }
      gl.enable(gl.SCISSOR_TEST); gl.scissor(...this._bounds(w, h)); gl.bindFramebuffer(gl.FRAMEBUFFER, R.hms.fb); gl.viewport(0, 0, w, h); gl.enable(gl.DEPTH_TEST); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.colorMask(false, false, false, false); this._each(m => m.kind !== 'hair' && m.draw(this, 'DEPTH', s2)); gl.colorMask(true, true, true, true);
      gl.disable(gl.CULL_FACE); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); this._each(m => m.kind === 'hair' && m.drawHair(this, s2)); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      for (const i of [0, 1]) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.hms.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, R['h' + i].fb); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
      gl.disable(gl.SCISSOR_TEST);
    }
    fullscreen(gl, T ? this.studio : this.post.COMPOSITE, R.c, { tDiff: R.sss.tex[0], tSpec: R.g.tex[1], tAlb: R.g.tex[2], tVel: R.g.tex[3], tHair: useHair ? R.h0.tex[0] : this.black, tHairV: useHair ? R.h1.tex[0] : this.black, tDepth: R.g.depth, tRoom: this.room.out?.[0] || this.black, tRoomD: this.room.out?.[1] || this.black, uBg: [...P.backdropColor, room], uWhite: 3 / Math.max(P.exposure, .05), uEnc: enc, uLensF: [P.aperture / 1000, 1 / this.focusDist, this.pxPerM], tEnvSpec: this.env.cur.cube, tShadow: this.shadowTex, ...this.ground.c, ...(T && { uStage: this._studio(T) }) });
  }
  /** In a movement that lies down the box for the shadows is over the whole body, not only over the head. */
  _middle(e) { const H = this.human; return !this.acting?.base ? e : e.map((x, k) => { const a = H.J[0][12 + k] + H.J[0][k] * H.joints[0] + H.J[0][4 + k] * H.joints[1] + H.J[0][8 + k] * H.joints[2] + (k === 1 ? 0 : H.eyes[0][k] - H.joints[k]); return (x + a) / 2; }); }
  /** Somebody who lies reaches further along the light than the box for the shadows is deep, and what is beyond its end would be dark. Its middle then: between eyes, hips and feet, close up what is looked at; [x, y, z, how much they lie] or null. */
  _lying(tgt, sr) {
    const H = this.human, at = n => { const j = H.jointIndex[n]; return M.xform(H.J[j], H.joints.subarray(j * 3, j * 3 + 3)); }, e = M.xform(H.head, H.eyes[0]), h = at('hips'), x = M.clamp((.45 - e[1] + h[1]) / .25, 0, 1); if (!x) return null; const P = [e, h, at('left_foot'), at('right_foot')], t = M.clamp((sr - .5) / .6, 0, 1);
    return [...[0, 1, 2].map(k => { const v = P.map(p => p[k]), m = (Math.min(...v) + Math.max(...v)) / 2; return tgt[k] + (m - tgt[k]) * t; }), x * x * (3 - 2 * x)];
  }
  _studio(T) { const w = this._way(), r = T.ring; return [...T.color, T.mix ?? 1, ...T.line, T.gap, ...w, ...(r ? [r[0] - w[0], r[1] - w[1], r[2], r[3]] : [0, 0, 0, 0])]; }
  /** How far the floor has gone by under somebody who walks (src/motion.js), and how far in this picture, for lines on it. */
  _way() { if (this.wayAt === this.frameNo) return this.went; const p = this.motion?.place || [0, 0], w = this.way ||= [...p]; if (this.reset) { w[0] = p[0]; w[1] = p[1]; } const o = this.went = [...p, p[0] - w[0], p[1] - w[1]]; w[0] = p[0]; w[1] = p[1]; this.wayAt = this.frameNo; return o; }
  /** What draws the plain studio, made when it is wanted for the first time. */
  get studio() { return this.staged ||= new Program(this.gl, 'COMPOSITE/STAGE', FULL_VS, this.prefix + POST.COMPOSITE, { STAGE: 1 }); }
  /** The part of the picture that the person can reach, as [x, y, width, height]: everything drawn for hair and fuzz stays inside. */
  _bounds(w, h) {
    if (this.photo) return [0, 0, w, h]; let a = 1, b = 1, c = -1, d = -1; const V = this.vp, H = this.human, I = H.jointIndex, at = n => M.xform(H.J[I[n]], H.joints.subarray(I[n] * 3, I[n] * 3 + 3)), e = M.xform(H.head, H.eyes[0]), p = at('hips'), lo = [Math.min(p[0] - .66, e[0] - .5), (this.ground.y || 0) - .1, Math.min(p[2] - .53, e[2] - .45)], hi = [Math.max(p[0] + .66, e[0] + .5), e[1] + .45, Math.max(p[2] + .51, e[2] + .4)];
    for (const n of REACH) { const p = at(n); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - .24); hi[k] = Math.max(hi[k], p[k] + .24); } } /* arms may be raised, legs may stride */ for (let i = 0; i < 8; i++) { const [x, y, z] = [0, 1, 2].map(k => (i >> k & 1 ? hi : lo)[k]), q = V[3] * x + V[7] * y + V[11] * z + V[15]; if (q < .05) return [0, 0, w, h]; const X = (V[0] * x + V[4] * y + V[8] * z + V[12]) / q, Y = (V[1] * x + V[5] * y + V[9] * z + V[13]) / q; a = Math.min(a, X); c = Math.max(c, X); b = Math.min(b, Y); d = Math.max(d, Y); }
    const f = (x, n) => Math.round((M.clamp(x, -1, 1) * .5 + .5) * n), x = Math.max(0, f(a, w) - 3), y = Math.max(0, f(b, h) - 3); return [x, y, Math.max(1, Math.min(w, f(c, w) + 3) - x), Math.max(1, Math.min(h, f(d, h) + 3) - y)];
  }
  _proj(w, h) { const t = 1 / Math.tan(this.fovy / 2); return [t * h / w, t]; }
  _finish(src, out, ow, oh) {                            // bloom + tone map into out (null = canvas)
    const gl = this.gl, P = this.params, B = this.rt.bl; let s = src; B.forEach((b, i) => { fullscreen(gl, this.post.DOWN, b[0], { tIn: s, tVel: this.rt.c.tex[1], uTx: [.5 / b[0].w, .5 / b[0].h, i ? 0 : .7] }); s = b[0].tex[0]; }); for (let i = B.length - 2; i >= 0; i--) { fullscreen(gl, this.post.UP, B[i][1], { tIn: s, tAdd: B[i][0].tex[0], uTx: [1 / B[i + 1][0].w, 1 / B[i + 1][0].h, .5] }); s = B[i][1].tex[0]; }
    fullscreen(gl, this.post.TONEMAP, out, { tIn: src, tBloom: s, uGrade: [P.exposure, P.contrast, P.saturation, P.warmth], uFin: [P.bloom, P.vignette, P.grain, P.sharpen], uPart: !this.photo && this.part || [.5, .5, ow / oh, 1], tSkin: this.rt.g.tex[0], tAlb: this.rt.g.tex[2], tHairV: this.hairy ? this.rt.h1.tex[0] : this.black });
  }
  /** Advances modules and deforms the human. */
  step(dt) { this.dt = dt; this.time += dt; for (const m of this.modules) m.update?.(this, dt); this.human.update(dt); this.inside?.follow(dt); }
  /** Resolves when the modules have caught up with the settings (hair grown, clothes loaded), or after `limit` ms. */
  async settled(limit = 8000) {
    this.step(1e-3); const all = (this.moduleOrder || []).map(k => this[k]).filter(Boolean).map(async m => { try { await (typeof m.ready === 'function' ? m.ready() : typeof m.busy === 'function' ? m.busy() : 0); } catch (e) { console.warn(e); } });
    await Promise.race([Promise.all(all).then(() => this.human.ready() /* only now: it is about the clothes that have just arrived */).then(() => this._floorReady(this.canvas.width, this.canvas.height)), new Promise(r => setTimeout(r, limit))]); this.step(1e-3); this.reset = true;
  }
  /** Whoever wants the finished picture waits for the floor as well, if this view shows it. */
  async _floorReady(w, h) { this._frame(w, h, null); if (this.ground.seen && this.params.backdrop === 'room' && !this.stage) await this.env.floor(); }
  /** One realtime frame at the canvas size times params.scale. */
  render(dt = 1 / 60) {
    const gl = this.gl, C = this.canvas, s = this.params.scale, w = Math.max(16, Math.round(C.width * s)), h = Math.max(16, Math.round(C.height * s)); this.step(dt); this._targets(w, h, false); this.inside?.fading ? this.inside.fade(w, h) : this._scene(w, h, null); const R = this.rt; let src = R.c.tex[0];
    if (this.apertureR > 7e-4) { /* below that, with the usual lens, nothing on the person is out of focus by even half a pixel */ const uLens = [this.apertureR, this.focusDist, this.pxPerM, Math.min(18, h * .02)]; fullscreen(gl, this.post.COCMAX, R.coc, { tVel: R.c.tex[1], uLens }); fullscreen(gl, this.post.DOF, R.dof, { tIn: src, tVel: R.c.tex[1], tMax: R.coc.tex[0], uLens }); src = R.dof.tex[0]; }
    const H = R.hist[this.hi ^= 1], O = R.hist[this.hi ^ 1]; fullscreen(gl, this.post.TAA, H, { tCur: src, tHist: O.tex[0], tVel: R.c.tex[1], uReset: this.reset ? 1 : 0, uAge: this.age = this.reset ? 0 : Math.min(99, (this.age || 0) + 1, Math.max(1, .1 / Math.max(Math.abs(this.zoomed), 1e-4))) }); /* earlier pictures from farther away show less than this one, and from closer up more than fits: the more so, the fewer of them count, or the person stays soft long after the camera has arrived */
    this._finish(H.tex[0], null, C.width, C.height); this.prevVP = this.nextPrevVP; this.reset = false; this.frameNo++;
  }
  /** One at a time: a photo, or somebody's small portrait. They share targets, camera and settings, so whoever comes later waits. `job` gets the function that renders a photo. `taken` is true meanwhile: the live picture stands still and says nothing about speed. */
  alone(job) { const p = Promise.resolve(this._turn).then(() => { this.taken = true; return job(o => this._photo(o)); }).finally(() => { this.taken = false; }); this._turn = p.catch(() => {}); return p; }
  /** What a photo of w x h pixels comes out at: both sides shrink together when one is longer than the graphics chip takes. */
  photoSize(w, h) { const k = Math.min(1, Math.min(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE), 4096) / Math.max(w, h)); return [w, h].map(x => Math.max(1, Math.round(x * k))); }
  /** Photo mode: averages many jittered renders with sampled environment light, real lens blur and hard-edged shadow maps that add up to soft light.
      Yields to the page between samples. Returns {width,height,data: Uint8ClampedArray RGBA, top row first}. */
  renderPhoto(o) { return this.alone(photo => photo(o)); }
  async _photo({ width = 1600, height = 1200, samples = 192, onProgress, signal, budgetMs = 30, ahead = 2 } = {}) {
    const gl = this.gl, fences = []; [width, height] = this.photoSize(width, height); if (signal?.aborted) return null;
    await Promise.race([this.settled(60000).then(() => Promise.race([this._floorReady(width, height), new Promise(r => setTimeout(r, FLOOR))])), new Promise(r => signal?.addEventListener('abort', r, { once: true }))]); if (signal?.aborted) return null;
    let go; this.env.hold = new Promise(r => { go = r; }); this.photo = true; // a place or a floor that arrives half way would show twice in the picture
    try {
      const hair = this.params.hairSamples; let t = performance.now(); for (let i = 0; i < samples; i++) { // new targets half way would lose what has been added up
        if (signal?.aborted) return null; this.frameNo++; this._targets(width, height, true, hair); this._scene(width, height, { i, n: samples }); const R = this.rt, H = R.hist[this.hi ^= 1], O = R.hist[this.hi ^ 1]; fullscreen(gl, this.post.ACCUM, H, { tCur: R.c.tex[0], tHist: O.tex[0], uN: i + 1 });
        const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (f) fences.push(f);     // drawing calls return at once, so never let more than `ahead` passes queue up; with 0 another page or engine gets its turn after every pass
        while (fences.length > ahead) { if (gl.clientWaitSync(fences[0], 0, 0) === gl.TIMEOUT_EXPIRED) { await breathe(); if (signal?.aborted) return null; } else gl.deleteSync(fences.shift()); }
        if (gl.isContextLost()) throw new Error('graphics context lost');
        if (performance.now() - t > budgetMs) { onProgress?.((i + 1) / samples); this._finish(H.tex[0], null, this.canvas.width, this.canvas.height); await breathe(); t = performance.now(); }
      }
      const out = target(gl, width, height, ['RGBA8']); this._finish(this.rt.hist[this.hi].tex[0], out, width, height); const d = new Uint8Array(width * height * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, d); freeTarget(gl, out);
      const r = new Uint8ClampedArray(d.length), row = width * 4; for (let y = 0; y < height; y++) r.set(d.subarray((height - 1 - y) * row, (height - y) * row), y * row); return { width, height, data: r };
    } finally { for (const f of fences) gl.deleteSync(f); this.env.hold = null; go(); this.photo = false; this.reset = true; this.prevVP = null; }
  }
  /** Reads back what render() would show, at the current canvas size. */
  grab() { const gl = this.gl, w = this.canvas.width, h = this.canvas.height, out = target(gl, w, h, ['RGBA8']); this._finish(this.rt.hist[this.hi].tex[0], out, w, h); const d = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d); freeTarget(gl, out); const r = new Uint8ClampedArray(d.length), row = w * 4; for (let y = 0; y < h; y++) r.set(d.subarray((h - 1 - y) * row, (h - y) * row), y * row); return { width: w, height: h, data: r }; }
}

/** An opaque surface drawn in the SHADOW, DEPTH and SHADE passes.
 *  vertex:   GLSL declaring attributes and `void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv)` (world position, normal, previous position, uv).
 *  fragment: GLSL defining `void surface(inout Out o)`. Optional discard test: `void clip_()` when `clip:true` (runs in every pass); `clip` may also be the text of that test alone, for a long fragment shader.
 *  views: see Engine.sees(). */
export class MeshMaterial {
  constructor(engine, { name, vertex, fragment, uniforms = () => ({}), draw, castShadow = true, clip = false, cull = true, defines = {}, visible, views, id = 0, passes = ['SHADOW', 'DEPTH', 'SHADE'] }) {
    this.name = name; this.uniforms = uniforms; this._draw = draw; this.castShadow = castShadow; this.cull = cull; this.visible = visible; this.views = views; const gl = engine.gl;
    const VS = `${VERTEX}\n${vertex}\nout vec3 vP,vN;out vec2 vUV;out vec4 vC,vQ;uniform int uLight;
void main(){vec3 P,N,Q;vec2 uv;geometry(P,N,Q,uv);vP=P;vUV=uv;
#ifdef SHADOW
gl_Position=uLMat[uLight]*vec4(P,1.);vN=vec3(0);
#else
gl_Position=uVP*vec4(P,1.);vN=N;
#endif
#ifdef SHADE
vC=uVPnj*vec4(P,1.);vQ=uPrevVP*vec4(Q,1.);
#else
vC=vQ=vec4(0);
#endif
}`;
    const IN = 'in vec3 vP,vN;in vec2 vUV;in vec4 vC,vQ;\n'; const cut = typeof clip === 'string' ? clip : '', mini = cut || (clip ? fragment : 'void clip_(){}');
    const STRUCT = 'struct Out{vec3 diffuse;float sss;vec3 specular;vec3 albedo;vec3 N;float rough,open;};\n';
    const FS = { SHADOW: `${IN}${clip ? STRUCT : ''}${mini}\nvoid main(){${clip ? 'clip_();' : ''}}`, DEPTH: `${IN}${clip ? STRUCT : ''}layout(location=0) out vec4 o0;${mini}\nvoid main(){${clip ? 'clip_();' : ''}o0=vec4(octEnc(normalize(gl_FrontFacing?vN:-vN)),0,1);}`,
      SHADE: `${IN}${STRUCT}layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;layout(location=3) out vec4 o3;\n${cut}${fragment}\nvoid main(){${clip ? 'clip_();' : ''}Out o;o.diffuse=vec3(0);o.sss=0.;o.specular=vec3(0);o.albedo=vec3(1);o.N=normalize(vN);o.rough=.5;o.open=1.;surface(o);
float vd=-(uView*vec4(vP,1.)).z;o0=vec4(max(o.diffuse,0.),o.sss);o1=vec4(max(o.specular,0.),${(id / 16).toFixed(3)});o2=vec4(o.albedo,vd);o3=vec4((vC.xy/vC.w-vQ.xy/vQ.w)*.5,octEnc(o.N));}` };
    this.prog = {}; for (const p of passes) this.prog[p] = new Program(gl, `${name}/${p}`, 'invariant gl_Position;\n' + engine.prefix + VS, engine.prefix + FS[p], { [p]: 1, ...defines });
    this.prog.SHADE.src = { vertex, fragment, defines, STRUCT };   // for src/export, which draws the same surface into pictures
  }
  draw(engine, pass, shared) { const gl = engine.gl; this.cull ? gl.enable(gl.CULL_FACE) : gl.disable(gl.CULL_FACE); gl.cullFace(gl.BACK); const p = this.prog[pass].use(shared); p.set(this.uniforms(engine, pass)); this._draw(engine, p, pass); }
}
/** Vertex shader part for body meshes (attributes: geometry index, uv) and the matching draw helper. */
export const BODY_VERTEX = `layout(location=0) in uint aGeo;layout(location=1) in vec2 aUV;flat out uint vGeo; out vec3 vRest;
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){P=geoPos(aGeo);N=geoNrm(aGeo);Q=geoPrev(aGeo);uv=aUV;vGeo=aGeo;vRest=geoRest(aGeo);}`;
export const drawBody = parts => (e, p) => { const gl = e.gl, h = e.human; gl.bindVertexArray(h.vao); for (const m of parts) { const r = h.range[m]; p.set({ uPart: h.meta.materials.indexOf(m) }); gl.drawElements(gl.TRIANGLES, r.count, gl.UNSIGNED_INT, r.off); } gl.bindVertexArray(null); };
