// How hard the muscles work right now, for whoever wants to know: tells src/motion/effort.js in every picture what the movement, the floor and the hands say. Runs only while somebody wants it (motion.watch).
import { Effort } from './effort.js';
import { weigh } from './weigh.js';
import { GROUPS } from './strength.js';
const AT = Object.fromEntries(GROUPS.map(([k], i) => [k, i * 2]));
export class Live {
  constructor(motion) { this.m = motion; this.h = motion.e.human; this.out = new Float32Array(100).fill(.03); this.given = new Float32Array(100); this.floor = new Float32Array(10); this.o = { floor: null, floorAt: 0, hands: [0, 0], load: 0, solved: null, place: motion.place }; this.seen = -1; this.calm = 0; this.fresh = true; }
  /** The picture that has just been drawn; dt: seconds of the movement that it took, 0 while it is paused. */
  update(dt, real) {
    const { h, o, m } = this, p = m.r?.p, v = h.shapeVersion; if (h.dirtyShape) return; this.calm = v === this.last ? this.calm + real : 0; this.last = v;
    if (this.seen !== v && (!this.effort || this.calm > .3)) { this.seen = v; this.effort = new Effort(h, h.sliders.body, weigh(h)); this.fresh = true; } // another body: weighed again when it has been left alone for a moment
    o.solved = this._solved(p); o.floor = this._floor(p); o.load = p?.load || 0; o.hands[0] = p?.hands[0] ? 1 : 0; o.hands[1] = p?.hands[1] ? 1 : 0; if (this.fresh) { this.fresh = false; this.effort.prime(h.J, o, this.out); } else this.effort.update(h.J, dt, o, this.out);
  }
  /** The efforts that came with the movement; -1 where it has none: those are estimated. */
  _solved(p) { const c = !p ? null : p.mode === 'move' ? p.clip : p.mode === 'gait' ? p.nodes.find(n => n.w)?.c : null; if (!c?.map.length) return null; const o = this.given.fill(-1); c.meta.groups.forEach((g, i) => { const k = AT[g]; if (k != null) for (let s = 0; s < 2; s++) o[k + s] = p.effort[c.map[i] * 2 + s]; }); return o; }
  /** What the file says about the push of the floor, while nothing else is mixed in; otherwise the feet that are down share it. */
  _floor(p) {
    if (!p || p.offOn || p.mode === 'stand' || p.mode === 'gait' && p.g.a < .98) return null; const o = this.floor.fill(0), add = (c, w) => { for (let i = 0; i < 10; i++) o[i] += w * c.buf[c.a - 10 + i]; }; if (p.mode === 'move') { if (!p.clip?.buf || p.clip.meta.hands) return null; add(p.clip, 1); } else for (const n of p.nodes) if (n.w) add(n.c, n.w);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw); for (const i of [0, 3, 5, 8]) { const z = i % 5 ? i + 1 : i + 2, x = o[i]; o[i] = c * x + s * o[z]; o[z] = c * o[z] - s * x; } return o; // the file knows only her front
  }
}
