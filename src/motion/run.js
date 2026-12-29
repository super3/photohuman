// Brings together the player (what the body does), the plan (steps.js), the feet (plant.js) and the acting, which puts breath, feeling and gaze on top.
import { Player } from './player.js';
import { Plant } from './plant.js';
import { Palms } from './palms.js';
import { OpenHands } from './open.js';
import { Steps } from './steps.js';
const LABELS = { walk: 'Walk', run: 'Run', squat: 'Squats', jump: 'Jumps', side: 'Side bends', pushup: 'Push-ups', curl: 'Curls', wave: 'Wave', arms_up: 'Arms up', arms_out: 'Arms up from the sides' };
/** For src/motion.js: fetches the list of movements. */
export async function open(m) { const r = await fetch(m.e.base + 'motion/index.json'); if (!r.ok) throw new Error('load: ' + r.url); return new Run(m, await r.json()); }
/** A packed file: gzip, whatever the server has done with it. */
async function plain(b) { const a = new Uint8Array(b); return a[0] !== 31 || a[1] !== 139 ? a : new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
class Run {
  constructor(m, index) {
    this.m = m; this.e = m.e; this.ix = index; this.files = {}; const h = this.h = this.e.human, p = this.p = new Player(index); this.plant = new Plant(h); this.palms = new Palms(h); this.open = new OpenHands(h); this.steps = new Steps(p, m.opts); this.busy = this.held = false;
    this.base = { pose: p.out, joints: Int16Array.from(p.names, n => h.jointIndex[n]), root: [0, 0, 0], yaw: 0, weight: 0, fist: 0, turn: k => p.face(k), hands: null }; this.lay = h => { this.open.apply(h); this.palms.apply(h, p.place[0], p.place[1], this.plant.y0); this.bells?.close(h); }; m.list = p.list(LABELS); this.who = this.e.people?.current?.id; this._bind();
  }
  _bind() { if (this.h.dirtyShape) this.h.shape(); this.plant.bind(); this.plant._knows(this.p); this.p.leg = this.plant.leg; }
  /** Fetches the files a movement needs. */
  need(id) { const held = this._hold(id); return Promise.all([held, ...this.p.needs(id).map(n => this.files[n] ||= fetch(this.e.base + 'motion/' + this.ix.moves[n].file).then(async r => { if (!r.ok) throw new Error('load: ' + r.url); const b = await plain(await r.arrayBuffer()); await held; this.p.add(n, b); }).catch(e => { delete this.files[n]; throw e; }))]); }
  /** Dumbbells, for movements with a weight in the hands. */
  async _hold(id) { if (this.p.weights(id).length || this.ix.moves[id]?.load) { const { Dumbbells } = await import('./dumbbell.js'); if (!this.bells) { this.bells = new Dumbbells(this.e); this.p.clear.hold = kg => this.bells.rims(kg); } this.bells.warm(); } }
  play(id) { this._begin(); this.asked = true; return new Promise(r => this.steps.play(id, r)); }
  goTo(to, yaw) { this._begin(); this.asked = true; return new Promise(r => this.steps.goTo(to, yaw, r)); }
  stop() { this.asked = true; return new Promise(r => this.steps.stop(r)); }
  layer(id, on) { this._begin(); this.asked = true; this.p.layer(id, on); }
  set(o) { if (!o || 'speed' in o || 'weight' in o) this.asked = true; this.steps.set(); }
  _begin() { if (this.busy) return; this.busy = true; this.h.bends?.(true); this.m.soft(); this._bind(); this._stands(0); }
  /** While she stands by herself her feet are where the acting has them; from there the next movement begins. */
  _stands(dt) { if (this.held) return; this.plant.rest(dt); this.plant.stand(this.p.place[0], this.p.place[1], this.p.yaw, this.h.feet); }
  reset() { this.p.reset(); this.palms.reset(); this.open.reset(); this.steps.reset(); this.bells?.reset(); this.busy = false; const Q = this.h.feet; if (this.held) { this.held = false; Q.free = false; Q.hold(); } if (Q) { Q.wish.x = Q.wish.z = Q.wish.yaw = 0; Q.stand(); } this.plant.sink.fill(0); if (this.e.acting) this.e.acting.base = null; this.h.socket = this.base.fist = 0; this.h.flesh?.reset(); this._out(); }
  update(dt) {
    const { p, plant, base: b } = this, A = this.e.acting, Q = this.h.feet, who = this.e.people?.current?.id, o = this.m.opts; if (who !== this.who) { this.who = who; this.reset(); } if (this.h.flesh) { if (this.h.flesh.on !== this.busy) this.m.watch(this.h.flesh.on = this.busy, 'flesh').catch(e => console.warn(e)); this.h.flesh.rate = !this.busy ? 1 : o.paused ? 0 : o.slow ? .5 : 1; } if (!this.busy && !p.yaw || !A || !Q) return;
    dt = o.paused ? 0 : Math.min(dt, .1) * (o.slow ? .5 : 1); this._bind(); this._stands(dt); const was = p.id, still = !dt && !this.asked && this.shape === this.h.shapeVersion; /* paused: exactly the last picture, not the same moment worked out once more, which a foot that has just come down would show */ this.asked = false; this.shape = this.h.shapeVersion; if (!still) { this.steps.update(dt); p.update(dt); }
    if (still) { if (this.held && !p.free) Q.hold(plant.goals); } else if (p.mode !== 'stand') { plant.update(p, dt); this.held = true; Q.free = p.free; if (!p.free) Q.hold(plant.goals); } else if (this.held) { plant.update(p, dt); this.held = false; Q.free = false; Q.hold(plant.goals); Q.hold(); }
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), R = p.root, l = p.leg; b.root[0] = (R[0] * c + R[2] * s) * l; b.root[1] = R[1] * l - plant.down; b.root[2] = (R[2] * c - R[0] * s) * l; b.yaw = p.yaw; b.weight = p.weight; this.h.socket = this.e.view === 'muscles' || this.e.view === 'bones' ? 0 : p.weight; /* muscles were fitted to arms that turn about the joint of the skeleton */ b.fist += ((p.speed > 1.9 ? .8 : p.speed > .2 ? .2 : 0) * p.weight - b.fist) * Math.min(1, 3 * dt); /* a runner's hands are loosely shut */ const kg = p.load || this.ix.moves[this.steps.next]?.load || 0, bar = this.bells?.update(kg, dt), open = this.open.update(p.id, dt); b.hands = (p.hands[0] || p.hands[1] || p.flat[0] || p.flat[1] || this.palms.on) && this.palms.update(p.hands, dt, p.flat) || bar || open ? this.lay : null;
    if (p.mode === 'stand' && !p.weight && p.calm() && !bar && !open) this.busy = false; A.base = this.busy || p.yaw ? b : null; this._out(); if (was !== p.id) this.m.tell();
  }
  _out() { const { p, m } = this, s = m.state, P = s.planted, c = p.ix.moves[p.id]; m.place[0] = p.place[0]; m.place[1] = p.place[1]; s.id = c?.load && c.family || p.id /* one name for a movement that is there once for each weight, the same as in `list` */; s.phase = p.phase; s.speed = p.speed; s.weight = p.load; s.moving = p.mode !== 'stand'; P.left.heel = p.feet[0].heel; P.left.ball = p.feet[0].ball; P.right.heel = p.feet[1].heel; P.right.ball = p.feet[1].ball; P.leftHand = p.hands[0]; P.rightHand = p.hands[1]; }
}
