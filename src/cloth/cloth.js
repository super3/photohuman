// Moving cloth: lets the top swing, fold and lag behind the body. The solver (nedo.js) moves a coarse sheet; what is kept is only how far each sheet vertex has moved from the place the
// skeleton gives it, turned back into the rest pose. human.js adds that, turned with the body as it stands now, to the garment the skeleton has moved, so without any movement the picture is exactly that of the resting drape.
// It wakes when the body moves, sleeps soon after it has stopped (the folds stay as they are and cost next to nothing), and starts afresh whenever person, build or garment change.
import { Program, texture, target, fullscreen, freeTarget, freeTex, FULL_VS } from '../core/gl.js';
import { clamp, smooth, xform } from '../core/math.js';
import { BONES } from '../core/human.js';
import { SW, loadSheet, carryTexture, restOf, skinOf, areas } from './sheet.js';
import { Collider } from './collider.js';
const { min, max, ceil, hypot } = Math;

const HANGS = BONES + `uniform sampler2D tBoneW;uniform highp usampler2D tBoneI;mat4 bones(ivec2 t){uvec4 i=texelFetch(tBoneI,t,0);vec4 w=texelFetch(tBoneW,t,0);return uJ[i.x]*w.x+uJ[i.y]*w.y+uJ[i.z]*w.z+uJ[i.w]*w.w;}\n`;
/** Where the skeleton puts the sheet; and gravity as far as it has turned against the cloth: the drape already hangs under its own weight. */
const FS_TARGET = HANGS + `uniform sampler2D tRest,tOff;uniform float uKeep;layout(location=0)out vec4 o;layout(location=1)out vec4 g;
void main(){ivec2 t=ivec2(gl_FragCoord.xy);mat4 M=bones(t);vec4 r=texelFetch(tRest,t,0);if(uKeep>.5)r.xyz+=texelFetch(tOff,t,0).xyz;o=vec4((M*vec4(r.xyz,1.)).xyz,r.w);g=vec4(9.81*(normalize(M[1].xyz)-vec3(0,1,0)),r.w);}`;
const FS_MIX = `uniform sampler2D tA,tB;uniform float uF;out vec4 o;void main(){ivec2 t=ivec2(gl_FragCoord.xy);o=mix(texelFetch(tA,t,0),texelFetch(tB,t,0),uF);}`;
/** Push on each vertex besides the spring that draws it to its place on the skeleton (firm towards collar and shoulders, soft where the cloth hangs, so that what swings comes back), in m/s²:
 *  turned gravity, the weight of cloth that has been lifted, and the drag of the air that moves with the body. */
const FS_PUSH = `uniform sampler2D tX,tP,tT,tTP,tG;uniform float uH,uDrag,uDrop;out vec4 o;
void main(){ivec2 t=ivec2(gl_FragCoord.xy);vec3 x=texelFetch(tX,t,0).xyz,T=texelFetch(tT,t,0).xyz,a=texelFetch(tG,t,0).xyz+uDrag*(T-texelFetch(tTP,t,0).xyz-x+texelFetch(tP,t,0).xyz)/uH;a.y-=min(9.81,uDrop*max(0.,x.y-T.y));float l=length(a);o=vec4(a*min(1.,150./(l+1e-6)),0);}`;
/** How far each vertex is from its place on the skeleton, in the rest pose. Everything, held or not, is first put in front of the skin it covers. Nothing for texels beyond the last vertex, and should the solver ever lose one. */
const FS_OFFSET = HANGS + `uniform sampler2D tX,tT,tSkin;uniform float uThick;out vec4 o;
void main(){ivec2 t=ivec2(gl_FragCoord.xy);vec4 s=texelFetch(tSkin,t,0);vec3 x=texelFetch(tX,t,0).xyz;if(s.w>-999.)x+=s.xyz*clamp(s.w+uThick-dot(s.xyz,x),0.,.02);vec3 d=x-texelFetch(tT,t,0).xyz;float l=length(d);
 o=vec4(0);if(l<9.&&texelFetch(tBoneW,t,0).x>0.)o.xyz=inverse(mat3(bones(t)))*d*min(1.,.35/(l+1e-6));}`;

/** The same as the body stands now. The garment takes this and not its own joints for it: where skin weights change quickly, as in the armpit, vertices side by side would turn one movement in different directions. */
const FS_WAY = HANGS + `uniform sampler2D tOff;out vec4 o;void main(){ivec2 t=ivec2(gl_FragCoord.xy);o=vec4(mat3(bones(t))*texelFetch(tOff,t,0).xyz,0);}`;

const WAKE = .025, STILL = .015, LINGER = 1.9;   // m/s of the fastest part of the body that wakes the cloth (a shift of weight does, breathing does not), and below which it may go to sleep after LINGER seconds
/** Work per frame at full, reduced and least effort: longest step in seconds, most steps, rounds of the solver in each. While a limb moves farther than REACH in one step there are more of them, at any effort up to MOST: beyond the half thickness of an arm the sleeve would end up on its other side. */
const EFFORT = [{ h: 1 / 90, most: 2, rounds: 4 }, { h: 1 / 120, most: 3, rounds: 4 }, { h: 1 / 170, most: 4, rounds: 5 }];
const REACH = .035, MOST = 10, AGAIN = 240, HOLD = 20, FREE = 26, FIRM = 4e4, DRAG = 2.2, DROP = 400, THICK = .002, EVEN = 40;   // AGAIN: seconds until more effort is tried again; springs in 1/s², drag in 1/s, metres; how fast neighbours take on each other's speed, 1/s: long folds come out of it instead of dents
const STUFF = { stretch: 10, area: 20, fold: 1, friction: .6 };
/** Weight (kg/m²) and stiffness of the folds (N) of the fabrics in clothes.js. */
const FABRIC = { sport: [.15, 1e-3], jersey: [.17, 1.2e-3], heavy: [.3, 3e-3], wool: [.3, 1.8e-3], fleece: [.28, 3.5e-3], poplin: [.13, 1.8e-3], twill: [.24, 3.5e-3], denim: [.36, 5e-3] };

export class Cloth {
  static FULL = EFFORT.length - 1;
  constructor(engine) { this.engine = engine; this.gl = engine.gl; this.h = engine.human; this.state = 'none'; this.sheets = new Map(); this.token = 0; this.steps = 0; this.amount = 1; this.retry(); }
  /** Is there anything to add to the resting drape? */
  get on() { return this.state === 'awake' || this.state === 'asleep' || this.state === 'leaving'; }
  get awake() { return this.state === 'awake'; }
  /** Is a top worn that only follows the skeleton? */
  get stiff() { return !!this.worn && !(this.sheet && this.wanted); }
  /** Not moving although the visitor wants it: 'slow' or 'broken'. */
  get off() { return this.failed ? 'broken' : this.effort < 0 ? 'slow' : ''; }
  /** Wishes of the visitor, and whether this machine can. */
  get asked() { return this.engine.params.clothes.moving !== false; }
  get wanted() { return this.asked && !this.off; }

  /** The solver, its small programs and the textures that do not depend on the garment; loaded with the first top. */
  _parts() {
    return this.parts ||= (async () => {
      const gl = this.gl, { Nedo } = await import('./nedo.js'); this.nedo = await Nedo.load(gl, this.engine.base); const P = (n, f) => new Program(gl, 'moving cloth ' + n, FULL_VS, f); this.p = { target: P('target', FS_TARGET), mix: P('steps', FS_MIX), push: P('push', FS_PUSH), offset: P('offset', FS_OFFSET), way: P('way', FS_WAY) };
      const rt = f => target(gl, SW, SW, f); this.rt = { t: [rt(['RGBA32F', 'RGBA32F']), rt(['RGBA32F', 'RGBA32F'])], s: [rt(['RGBA32F']), rt(['RGBA32F'])], push: rt(['RGBA32F']), start: rt(['RGBA32F', 'RGBA32F']), off: rt(['RGBA32F']), way: rt(['RGBA32F']) }; this.flip = 0; this.collider = new Collider(gl, this.h);
    })().catch(e => { this.parts = null; throw e; });
  }
  /** The clothes that are worn have changed. Nobody has to wait for this: until it is done they simply do not move. */
  async wear(top, low) {
    const token = ++this.token; this._drop(); this.worn = top; this.top = top?.meta.sim ? top : null; this.low = low; this.busy = false; if (!this.top || !this.wanted) return; this.busy = true;
    try { if (!this.sheets.has(top.id)) this.sheets.set(top.id, loadSheet(`${this.engine.base}garments/${top.id}_sim.bin`, top.meta.sim)); const [sheet] = await Promise.all([this.sheets.get(top.id), this._parts()]); if (token === this.token) this._dress(sheet); }
    catch (e) { this.sheets.delete(top.id); if (token === this.token) this._fail(e); } if (token === this.token) this.busy = false;
  }
  /** Something went wrong, in most cases with the graphics chip: the top follows the skeleton again, and everything else goes on. */
  _fail(e) { console.warn('moving cloth: ' + (e.message || e)); this.failed = true; this.busy = false; this._drop(); const { gl, rt, nedo, collider } = this; for (const f of [() => nedo.dispose(), () => collider.dispose(), () => Object.values(rt).flat().forEach(t => freeTarget(gl, t))]) try { f(); } catch { } this.parts = this.nedo = this.collider = this.rt = null; }
  _drop() { this.state = 'none'; this.sheet = null; this._old(); for (const k of ['tCarry', 'tBoneI', 'tBoneW', 'tRest']) { freeTex(this.gl, this[k]); this[k] = null; } }
  /** Something about shape or fabric has changed. */
  _old() { this.stale = true; this.half = null; }
  _dress(sheet) {
    const gl = this.gl, g = this.top, { I, F, gI, gW } = skinOf(sheet, g, this.h), pad = (C, a) => { const o = new C(SW * SW * 4); o.set(a); return o; }; this.sheet = sheet; this.rows = ceil(sheet.n / SW); this.tCarry = carryTexture(gl, sheet, g.off, g.n); this.tBoneI = texture(gl, SW, SW, 'RGBA8UI', pad(Uint8Array, I)); this.tBoneW = texture(gl, SW, SW, 'RGBA32F', pad(Float32Array, F)); this.tRest = texture(gl, SW, SW, 'RGBA32F'); this.h._static(g.off, g.n, gI, gW); this._old(); this.state = 'ready'; this.fit = -1;
  }
  /** A new shape: rest shape of the sheet, contact distances. Done while nothing moves, in two frames, because each half takes a few hundredths of a second. */
  _shape() {
    if (this.half) { this.nedo.setSheet(this.half); this.half = null; this.stale = false; return; }
    const { gl, h, sheet, top } = this, x = restOf(sheet, h.rest, top.off), hold = this._hold(x), grip = hold.map(h => { const k = FREE * (FIRM / FREE) ** h; return h > .97 ? 1 : k / (k + HOLD * HOLD); }), d = new Float32Array(SW * SW * 4); for (let i = 0; i < sheet.n; i++) { d[i * 4] = x[i * 3]; d[i * 4 + 1] = x[i * 3 + 1]; d[i * 4 + 2] = x[i * 3 + 2]; d[i * 4 + 3] = grip[i]; }
    this.home = d; this._put(d); this.collider.setShape(sheet, top, x, this.low);
    const A = areas(sheet, x); this.half = { n: sheet.n, tri: sheet.tri, rest: x, mass: A.map((a, i) => a * FABRIC[this.fabric][0] * (sheet.bend[i] > 3.5 ? 2 : 1)), bend: sheet.bend, hold: grip };
  }
  _put(d) { const { gl } = this; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tRest.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SW, SW, gl.RGBA, gl.FLOAT, d); }
  /** At bent legs a top may have a resting shape of its own (src/core/bend.js): then the sheet is drawn towards that. */
  _lap() {
    const L = this.h.bend?.sheet(this.top, this.sheet) || null; this.lapped = [L ? smooth(25, 60, max(...this.h.bend.angles().map(a => a.hip))) : 0, this.h.joints[this.h.jointIndex.hips * 3 + 1]]; if (!L && !this.lap) return; const d = this.home.slice(); if (L) for (let i = 0; i < this.sheet.n; i++) for (let k = 0; k < 3; k++) d[i * 4 + k] += L[i * 3 + k]; this.lap = !!L; this._put(d);
  }
  /** 0 = moves freely … 1 = goes with the skeleton. Cloth under long hair is held as well: the strands lie on the resting drape. */
  _hold(x) {
    const { n, hold } = this.sheet, o = Float32Array.from(hold), C = .03, cell = new Map(), key = (a, b, c) => (Math.floor(a / C) + 64) * 65536 + (Math.floor(b / C) + 64) * 256 + Math.floor(c / C) + 64; for (const S of this._hair()) for (let m = 0; m < S.carry.length; m++) if (S.carry[m] > .15) { const k = key(S.rest[m * 3], S.rest[m * 3 + 1], S.rest[m * 3 + 2]); if (cell.has(k)) cell.get(k).push(S, m); else cell.set(k, [S, m]); }
    if (cell.size) for (let i = 0; i < n; i++) { if (o[i] >= 1) continue; const [a, b, c] = x.subarray(i * 3, i * 3 + 3); let d = 9; for (let q = 0; q < 27; q++) { const L = cell.get(key(a + (q % 3 - 1) * C, b + ((q / 3 | 0) % 3 - 1) * C, c + ((q / 9 | 0) - 1) * C)); if (L) for (let k = 0; k < L.length; k += 2) { const r = L[k].rest, m = L[k + 1] * 3; d = min(d, hypot(r[m] - a, r[m + 1] - b, r[m + 2] - c)); } } o[i] = max(o[i], .96 * smooth(C, C * .5, d)); } return o;
  }
  /** What the top is cut from: the visitor's choice, or as made. */
  _fabric() { const c = this.engine.params.clothes.fabric; return FABRIC[c] ? c : this.top.def.slots[0]; }
  _hair() { return Object.values(this.engine.hair?.layers || {}).map(L => L?.sim).filter(Boolean); }
  /** The visitor has used the switch: one more try, whatever went wrong before. */
  retry() { this.effort = Cloth.FULL; this.failed = this.tried = false; this.pause = this.patience = AGAIN; }
  get _effort() { return EFFORT[clamp(this.effort, 0, EFFORT.length - 1)]; }
  /** This machine is too slow for it: less work, and at the end none. After a few minutes it may do more again; each time that was too much, the wait doubles. */
  ease() { if (this.tried) this.patience = min(3600, this.patience * 2); this.tried = false; this.pause = this.patience; if (--this.effort < 0) console.info('moving cloth: switched off for now, too slow here'); }
  _more(dt) { if (this.effort < Cloth.FULL && (this.pause -= dt) < 0) { this.effort++; this.tried = true; this.pause = this.patience; } }
  /** Back to the resting drape: at once, or in a quarter of a second where it would be seen. */
  rest() { if (this.on) this.state = 'ready'; this.amount = 1; }
  _leave() { if (this.on) this.state = 'leaving'; }

  /** How fast the fastest part of trunk and arms has moved since the last frame, in metres. */
  _travel() {
    const { h } = this, J = h.jointIndex, P = h.joints, at = j => [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]], hip = P[J.hips * 3 + 1], L = [...['left_hand', 'left_elbow', 'left_arm', 'right_hand', 'right_elbow', 'right_arm'].map(n => [J[n], at(J[n])]), ...[-1, 1].flatMap(s => [[J.hips, [.17 * s, hip, .1]], [J.spine_2, [.15 * s, hip + .25, .1]]])], now = L.map(([j, p]) => xform(h.J[j], p)); let d = 0;
    if (this.seen) now.forEach((p, i) => { const q = this.seen[i]; d = max(d, hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); }); this.seen = now; return d;
  }
  /** Called by human.update() once the body stands in its new pose, before the garments follow. */
  update(dt) { if (!this.worn_) return; this._more(dt); try { this._update(dt); } catch (e) { this._fail(e); } }
  _update(dt) {
    if (!this.sheet) { if (this.top && this.wanted && !this.busy) this.wear(this.top, this.low); return; } if (this.state === 'leaving' && (this.amount -= dt * 4) <= 0) this.rest(); if (!this.wanted) { this._leave(); return; } const h = this.h, d = this._travel(); if (this.fit !== h.shapeVersion) { this.fit = h.shapeVersion; this._old(); this.quiet = 0; this._leave(); return; } const hair = this.engine.hair?.layers?.scalp?.sim; const cut = this._fabric(); if (hair !== this.hair || cut !== this.fabric) { this.hair = hair; this.fabric = cut; this._old(); this._leave(); } // while a slider moves the resting drape follows by itself
    if (dt < 2e-3) return; this.quiet = (this.quiet || 0) + dt; if (d > max(.04, 5 * dt)) { this.rest(); return; } // jumped
    if (dt > .15 || d > REACH * MOST) { this._leave(); return; } // too far for one frame to follow
    if (this.state === 'leaving') return; if (this.stale) { if (this.quiet > .4 || d / dt > WAKE) this._shape(); if (this.stale) return; }
    const v = d / dt; if (!this.awake) { if (v > WAKE) this._wake(); else return; } this.calm = v > STILL ? 0 : this.calm + dt; if (this.calm > LINGER) { this.state = 'asleep'; return; } this._run(dt, d);
  }
  _uni() { return { tRest: this.tRest, tBoneI: this.tBoneI, tBoneW: this.tBoneW }; }
  /** Starts from the folds it fell asleep with, where the body was a frame ago. */
  _wake() { const { gl, rt, h } = this, vp = [0, 0, SW, this.rows], keep = this.state === 'asleep' ? 1 : 0, U = { ...this._uni(), tOff: rt.off.tex[0] }; h.bonesLast.upload(); fullscreen(gl, this.p.target, rt.t[this.flip], { ...U, uKeep: 0 }, vp); fullscreen(gl, this.p.target, rt.start, { ...U, uKeep: keep }, vp); h.bones.bind(); this.nedo.reset(rt.start.tex[0]); if (!keep) this.collider.reset(); this.calm = 0; this.state = 'awake'; }
  _run(dt, far) {
    const { gl, rt, p, nedo, collider } = this, E = this._effort, n = max(clamp(ceil(dt / E.h - .05), 1, E.most), ceil(far / REACH)), h = dt / n, vp = [0, 0, SW, this.rows], was = rt.t[this.flip], now = rt.t[this.flip ^= 1], k = 1 + 6 * smooth(.5, LINGER, this.calm), late = smooth(.2, 1.2, this.calm), back = 1 + 1.3 * late; // settles down, slides more easily and finds back into the drape before it goes to sleep
    this._lap(); this.h.normals(0, collider.rows); fullscreen(gl, p.target, now, { ...this._uni(), tOff: rt.off.tex[0], uKeep: 0 }, vp); let a = was.tex[0];
    for (let i = 1; i <= n; i++) {
      const b = i === n ? now.tex[0] : rt.s[i & 1].tex[0]; if (i < n) fullscreen(gl, p.mix, rt.s[i & 1], { tA: was.tex[0], tB: now.tex[0], uF: i / n }, vp);
      fullscreen(gl, p.push, rt.push, { tX: nedo.tex, tP: nedo.prevTex, tT: b, tTP: a, tG: now.tex[1], uH: h, uDrag: DRAG * k, uDrop: DROP }, vp); collider.find(nedo.tex, b, i / n, 1 / n, THICK, this.rows, this.tRest, this.lapped);
      nedo.step({ ...STUFF, friction: STUFF.friction * (1 - .8 * late), bend: FABRIC[this.fabric][1], smooth: 1 - Math.exp(-EVEN * h), dt: h, substeps: 1, iterations: E.rounds, target: b, targetPrev: a, home: [b, a], accel: rt.push.tex[0], planes: collider.planes, slip: collider.slip, thickness: THICK, hold: HOLD * back, gravity: [0, 0, 0] }); a = b; this.steps++;
    }
    fullscreen(gl, p.offset, rt.off, { ...this._uni(), tX: nedo.tex, tT: now.tex[0], tSkin: collider.planes[0], uThick: THICK }, vp);
  }
  /** Lets human.js skin the top once more, with what that pass needs to add the movement. */
  /** Muscles and bones wear nothing: the cloth stands still, and goes on from where it is or, if the body has moved on meanwhile, from the resting drape (_update: jumped). */
  get worn_() { const { view, inside } = this.engine; return view === 'skin' || !!inside?.fading; }
  carry(draw) { if (this.on && this.worn_) try { draw(this._carried()); } catch (e) { this._fail(e); } }
  _carried() { const c = this.tCarry, { way, off } = this.rt; fullscreen(this.gl, this.p.way, way, { ...this._uni(), tOff: off.tex[0] }, [0, 0, SW, this.rows]); return { tCarry: c, tOff: way.tex[0], uCarry: [c.y0, c.rows, this.amount] }; }
}
