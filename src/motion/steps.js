// What comes next: the plan of the steps. It decides at every landing how the next steps will be: how long, how fast, where they lead. Walking to a place, setting off, stopping, turning and changing between walk and run are all made of such steps.
// A step is { a, d, s, r, yaw, x, z }: how much of the walk the body does at its end, how much of its way it goes, which speed (a place in player.nodes), how quick, which way she faces; x, z: a little to the side, to arrive exactly.
import { wrap } from './turn.js';
const { min, max, abs, ceil, hypot, atan2, sign, PI } = Math, clamp = (x, a, b) => min(b, max(a, x)), DEG = PI / 180;
const RAMP = .7, HALF = .62;                         // how much more of a walk there may be after one more step; what is left of it before the last one
const SPOT = 42 * DEG, BEND = 26 * DEG, SHARP = 50 * DEG; // how far she turns in a step on the spot and in one that goes on; from which angle she first turns and then walks
const LOW = .3;                                       // the feet are lifted at least like this
const GEAR = 1.1;                                     // how many places between walk and run she changes in a step
export class Steps {
  constructor(player, opts = {}) { this.p = player; this.opts = opts; this.reset(); player.plan = () => this._plan(); }
  reset() { this.wish = null; this.next = null; this._done(); this.p.queue = []; }
  _done(f) { const g = this.done; this.done = f || null; g?.(); }
  play(id, done) { this._done(done); const p = this.p; if (p.onFoot(id)) { this.wish = { go: id }; this.next = null; if (p.mode === 'gait') { this._done(); p.id = id; } } else { this.wish = null; this.next = p.pick(id, this.opts.weight ?? NaN); } this._ask(); }
  stop(done) { this._done(done); this.wish = null; this.next = null; if (this.p.mode === 'stand') return this._done(); this._ask(); }
  /** to: place in metres, or null to stay; yaw: the heading to end with, or undefined. */
  goTo(to, yaw, done) { this._done(done); this.wish = { to: to ? [to[0], to[1]] : [...this.p.place], yaw, turn: !to }; this.next = null; if (!to && abs(wrap(yaw - this.p.yaw)) < .02) { this.wish = null; return this._done(); } this._ask(); }
  /** Another weight: what is made once for each weight ends its turn with the arms hanging, and goes on with the other one. */
  set() { const p = this.p, w = this.opts.weight; if (w != null && p.mode === 'move' && !this.next && !this.wish) { const n = p.pick(p.ix.moves[p.id]?.family, w); if (n && n !== p.id && p.clips[n]) { this.next = n; p.leave(); return; } } p.setLoad(w); }
  /** A new wish: a step that has only just begun is still changed. */
  _ask() { const p = this.p, g = p.g; if (p.mode === 'gait' && g.prep < 0 && g.B && !g.last && (g.phi - g.from) / (g.to - g.from) < .3 && !this.wish?.go) p.replan(); if (p.mode === 'move') p.leave(); }
  update() {
    const p = this.p; if (p.mode === 'stand') {
      if (this.wish?.to && p.ended) { const w = this.wish; if (hypot(w.to[0] - p.place[0], w.to[1] - p.place[1]) < .03 && !(w.yaw != null && abs(wrap(w.yaw - p.yaw)) > .03)) { this.wish = null; p.aim = null; this._done(); } }
      if (this.wish) { const w = this.wish; let side = 0, a = 0; if (w.to) { a = this._bearing(w); side = a < -.05 ? 1 : 0; } const lead = abs(a) < SHARP ? p.lead?.(p.yaw) || 0 : 0; if (abs(lead) > .1) side = lead > 0 ? 1 : 0; /* whoever stopped in the middle of a step begins with the foot behind */ p.id = w.go || 'walk'; p.setOff(side); if (w.go) this._done(); } else if (this.next) { p.start(this.next); this.set(); this.next = null; this._done(); } else if (this.done && !p.weight) this._done();
    } else if (p.mode === 'move' && (this.wish || this.next && this.next !== p.id)) p.leave(); else if (p.mode === 'move' && this.next === p.id) { this.next = null; this._done(); }
    const w = this.wish; p.aim = w?.to && p.mode === 'gait' ? hypot(w.to[0] - p.place[0], w.to[1] - p.place[1]) > .25 ? atan2(w.to[0] - p.place[0], w.to[1] - p.place[1]) : w.yaw ?? null : null;
  }
  /** How far she has to turn to face the way. */
  _bearing(w) { const p = this.p, x = w.to[0] - p.place[0], z = w.to[1] - p.place[1]; return hypot(x, z) < .12 ? w.yaw != null ? wrap(w.yaw - p.yaw) : 0 : wrap(atan2(x, z) - p.yaw); }
  _plan() { const { p, wish: w } = this; return !w ? this._halt(p.g.A) : w.go ? this._on(p.g.A, w.go) : this._to(p.g.A, w); }
  /** Stands within two steps, three out of a run: each a little less of the walk, the last one sets the foot beside the other. */
  _halt(A) {
    const p = this.p, fast = p.runs > 0 ? A.s - p.runs + 1 : 0, L = [], q = { yaw: A.yaw, r: 1 }; if (fast > .05) { const s = p.runs - 1; if (fast > .5) L.push({ ...q, a: .95, d: .85, s: s + fast * .45 }); L.push({ ...q, a: .6, d: .55, s, out: false }); } else if (A.d > .75) L.push({ ...q, a: HALF, d: HALF, s: A.s, r: A.r, out: false }); L.push({ ...q, a: 0, d: 0, s: L.at(-1)?.s ?? A.s, in: (L.at(-1) || A).out !== false }); return L;
  }
  /** Goes on at the wished speed, or gets there. */
  _on(A, id) {
    const p = this.p, run = id === 'run', T = p.pace(this.opts.speed || p.usual(run), run), L = []; let { a, d, s, r } = A; for (let i = 0; i < 4; i++) { // the next few steps, so that everybody can look ahead
      const across = p.runs > 0 && (s > p.runs - .999) !== run || this.cross; let S = T.s; if (across) { if (!this.cross && i === 0) this.cross = { from: s, n: 0 }; const c = this.cross || { from: s, n: 0 }, k = clamp((c.n + i + 1) / 3, 0, 1); S = c.from + (T.s - c.from) * k; } L.push({ yaw: A.yaw, a: a = min(T.a, a + RAMP), d: d = min(T.d, d + RAMP), s: s += clamp(S - s, -1.3 * GEAR, 1.3 * GEAR), r: T.r }); }
    if (this.cross && ++this.cross.n >= 3) this.cross = null; L[0].in = !(A.d > .1 && L[0].d - A.d > .1) && !(this.cross && this.cross.n > 1); L[0].out = !(L[1].d - L[0].d > .1 || this.cross); return L;
  }
  /** All the steps to a place: on the spot (or in a slow bend, if she is on her way) until she faces it, then on the way, turning as she goes, and the last two so that she stands exactly there. */
  _to(A, w) {
    const p = this.p, g = p.g, L = [], X = w.to[0] - p.place[0], Z = w.to[1] - p.place[1], far0 = hypot(X, Z), T = p.pace(this.opts.speed || clamp(.75 + .22 * far0, .8, 1.5) * min(1.1, p.leg / .815)), half = p.length(T.s) / 2, B = { x: 0, z: 0 }; let yaw = A.yaw, d = A.d, x = 0, z = 0, far = far0, left = 0;
    const see = () => { far = hypot(X - x, Z - z); left = far < .12 ? w.yaw != null ? wrap(w.yaw - yaw) : 0 : wrap(atan2(X - x, Z - z) - yaw); }, put = (a, D, turn) => { const was = L.at(-1) || A, s = { a: max(a, D > 0 ? LOW : a), d: D, s: was.s + clamp(T.s - was.s, -GEAR, GEAR), r: D > 0 ? T.r : 1.05, yaw: yaw += turn, x: 0, z: 0, in: true, out: true }; const o = p.walk(was, s, !L.length); x += o.x; z += o.z; d = D; L.push(s); see(); };
    see(); if (far < .12) { while (abs(left) > .02 && L.length < 9) put(LOW, 0, clamp(left, -SPOT, SPOT)); put(0, 0, 0); return this._exact(L, w); }
    if (abs(left) > SHARP) while (abs(left) > BEND && L.length < 7) { const slow = d > .75 ? .4 : 0; put(max(LOW, slow), slow, clamp(left, -(slow ? BEND : SPOT), slow ? BEND : SPOT)); }
    // sum of the shares of the steps = way in half strides; the first may be RAMP more than now, the last but one HALF
    const R = max(0, far / half - d / 2), d0 = d, share = (q, i, n) => min(T.d, q + RAMP, HALF + RAMP * (n - 1 - i)), cap = k => { let c = 0, q = d0; for (let i = 1; i < k; i++) c += q = share(q, i, k); return c; }; let n = d0 > .8 || R > .02 ? 2 : 1; while (cap(n) * 1.08 < R && n < 60) n++; const k = clamp(R / max(1e-6, cap(n)), 0, 1.08); let q = d0;
    for (let i = 1; i < n; i++) { q = share(q, i, n); if (L.length < 12) put(q * k, q * k, clamp(left, -BEND, BEND)); else L.push({ ...L.at(-1), a: q * k, d: q * k, yaw }); } put(0, 0, 0);
    for (let i = 0; i < L.length; i++) { const a = i ? L[i - 1] : A, b = L[i], c = L[i + 1]; b.in = !(b.d - a.d > .15 && a.d > .1 || a.d - b.d > .15 && a.d < .8); b.out = !(c && (c.d - b.d > .15 && b.d > .1 || b.d - c.d > .15 && b.d < .8)); } if (g.keep) L[0].in = true; return this._exact(L, w);
  }
  /** Follows the plan in thought and spreads what is missing at its end over its steps, a hand's width for each at most: the rest is seen to at the next landing. */
  _exact(L, w) { const p = this.p, e = p.trace(L), x = w.to[0] - p.place[0] - e.x, z = w.to[1] - p.place[1] - e.z, n = L.length, m = max(1, L.filter(s => s.d > 0 || s === L[n - 1]).length), k = min(1, .08 * m / (hypot(x, z) || 1)); for (const s of L) if (s.d > 0 || s === L[n - 1]) { s.x = x * k / m; s.z = z * k / m; } return L; }
}
