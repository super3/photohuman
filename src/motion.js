// People move: walk, run, squat, go to a place (docs/DESIGN.md, "Movements"). This file is all that is loaded at the start; the rest (src/motion/, assets/motion/) comes with the first wish.
// She stays where she is and the world moves: `place` says how far she has come, in metres. Whoever draws a floor shifts it by that. Her heading is real.
export class Motion {
  constructor(engine) {
    this.e = engine; this.r = this.live = null; this.took = this.real = 0; this.list = []; this.place = [0, 0]; this.effort = null; this.cbs = new Set(); this.looks = new Set(); this.opts = { speed: null, weight: null, paused: false, slow: false };
    this.state = { id: 'stand', phase: 0, speed: 0, weight: 0, moving: false, planted: { left: { heel: true, ball: true }, right: { heel: true, ball: true }, leftHand: false, rightHand: false } };
  }
  /** Tells when another movement begins or ends. */
  on(name, f) { this.cbs.add(f); return () => this.cbs.delete(f); }
  /** Code and the list of movements, once. What did not arrive is asked for again with the next wish. */
  load() { return this.wait ||= import('./motion/run.js').then(m => m.open(this)).then(r => this.r = r).catch(e => { this.wait = null; throw e; }); }
  /** Begins a movement, or lays one of the arms alone over the present one: { speed } in metres a second for walk and run, { weight } in kilograms for curls. What is going on is finished first, or taken back. Resolves when the new one has begun, or when another wish has come between. */
  async play(id, o = {}) { if (id === 'stand') return this.stop(); const arms = () => this.list.some(m => m.id === id && m.kind === 'layer'); if (arms()) return this.layer(id); return this._wish(o, r => { if (!this.list.some(m => m.id === id)) throw new Error('no such movement: ' + id); return arms() ? this.layer(id) : r.play(id); }); }
  /** Back to standing. */
  async stop() { this.wish = {}; if (this.r) await this.r.stop(); }
  /** Walks to a place on the floor, [x, z] in metres as `place` counts. Resolves when she stands there. */
  async goTo(to, o = {}) { return this._wish(o, r => r.goTo(to)); }
  /** Turns to a heading (radians, 0 = to the front) with small steps. */
  async face(yaw = 0) { return this._wish({}, r => r.goTo(null, yaw)); }
  /** A movement of the arms alone, on top of the present one. */
  async layer(id, on = true) { (await this.load()).layer(id, on); }
  /** Speed, weight, paused or slow (half the speed), also while it runs; the phase is kept. */
  set(o) { Object.assign(this.opts, o); this.r?.set(o); }
  /** At once as before the first movement: at rest and facing the front. */
  reset() { this.wish = {}; this.r?.reset(); }
  async _wish(o, f) { const my = this.wish = {}; Object.assign(this.opts, { speed: null }, o); const r = await this.load(); return f({ play: id => r.need(id).then(() => my === this.wish ? r.play(id) : null), goTo: (a, y) => r.need('walk').then(() => my === this.wish ? r.goTo(a, y) : null) }); }
  tell() { for (const f of this.cbs) try { f(this.state); } catch (e) { console.warn(e); } }
  /** The effort of the muscles (`effort`, 100 numbers, src/motion/effort.js) is worked out only while somebody wants it: whoever looks at the muscles, and the skin that they lift (src/motion/flesh.js). */
  async watch(on = true, who = 'view') { this.looks[on ? 'add' : 'delete'](who); if (!this.looks.size) { this.effort = null; if (this.live) this.live.fresh = true; return; } const { Live } = await (this.eyes ||= import('./motion/live.js').catch(e => { this.eyes = null; throw e; })); this.live ||= new Live(this); if (this.looks.size) this.effort = this.live.out; }
  /** Skin that muscles lift and soft parts that swing (src/motion/flesh.js), fetched with the first movement. What did not arrive is asked for again with the next one; they move without it as well. */
  soft() { return this.flesh ||= import('./motion/flesh.js').then(m => m.open(this.e)).catch(e => { console.warn('flesh: ' + e.message); this.flesh = null; }); }
  /** "Raise arms" and "Twist" are movements too, of somebody who stands: the chest goes up with the arms and comes after the trunk. */
  _gesture() { const on = !!this.e.acting?.moves?.some(m => m.m.body); if (on && !this.gesture) this.soft(); this.gesture = on; const F = this.e.human.flesh; if (F) F.asked = on; }
  update(engine, dt) { this._gesture(); if (this.effort && !engine.photo) this.live.update(this.took, this.real); this.r?.update(dt); this.real = dt; this.took = this.opts.paused && this.r ? 0 : Math.min(dt, .1) * (this.opts.slow ? .5 : 1); } // the bones are where the last picture has left them
}
export async function create(engine) { return engine.addModule(new Motion(engine)); }
