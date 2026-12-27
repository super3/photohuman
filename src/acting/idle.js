// The small involuntary things that make a still face look alive: breath, sway, blinks, eye movements, passing micro-expressions.
import { clamp, smooth, rng, DEG, xform, sub } from '../core/math.js';
const R = rng((Date.now() ^ 0x5bd1e995) >>> 0);
export const rand = (a = 0, b = 1) => a + (b - a) * R();
export const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += R(); return (s - 3) / .7071; };
const hash = n => { let x = Math.imul(n ^ 0x27d4eb2d, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 2147483648 - 1; };
/** Smooth 1D noise, about -1..1; one unit of t is one bump. */
export const noise = (t, seed = 0) => { const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), g = k => hash(k + seed * 7919) * (t - k); return 2.1 * (g(i) * (1 - u) + g(i + 1) * u); };
export const drift = (t, f, seed) => .72 * noise(t * f, seed) + .36 * noise(t * f * 2.17, seed + 31) + .14 * noise(t * f * 4.9, seed + 67);
/** Critically damped or springy follower: s = {x, v}. Exact step, so any dt is safe. */
export function spring(s, target, w, z, dt) {
  const y = s.x - target; if (z >= 1) { const e = Math.exp(-w * dt), c = s.v + w * y; s.x = target + (y + c * dt) * e; s.v = (s.v - w * c * dt) * e; }
  else { const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), k = Math.sin(wd * dt), b = (s.v + z * w * y) / wd; s.x = target + e * (y * c + b * k); s.v = e * (s.v * c - (z * w * b + wd * y) * k); } return s.x;
}

/** Lids: quick to shut, slower to open. `rate` scales how often. */
export class Blink {
  constructor() { this.t = 9; this.next = rand(.8, 2.5); this.v = [0, 0]; this.amp = 1; this.slow = 1; this.skew = 0; this.again = false; this.since = 0; }
  /** An extra blink (after a look, at a pause). Skipped when the last one was just now, so they never pile up. */
  ask(p = 1) { if (this.since > 1.5 && R() < p) this.go(1, rand(.9, 1.15)); }
  go(amp = 1, slow = 1) { if (this.t < this.dur * .5) return; const v = clamp(this.v[0] / amp); this.t = .075 * slow * (.5 - Math.sin(Math.asin(1 - 2 * v) / 3)); /* lids still on their way up turn round where they are */ this.since = 0; this.next = Math.max(this.next, rand(1.6, 4.5)); this.amp = amp; this.slow = slow; this.skew = gauss() * .004; this.bias = rand(-.05, .05); }
  /** Eyes open, and they stay open for a moment: somebody new has just appeared. */
  wake() { this.t = 9; this.v = [0, 0]; this.again = false; this.next = rand(1.8, 3.4); }
  get dur() { return .36 * this.slow; }
  shape(t) { const s = this.slow, a = .075 * s, h = .03 * s, o = .235 * s; if (t <= 0) return 0; if (t < a) { const x = t / a; return x * x * (3 - 2 * x); } t -= a; if (t < h) return 1; t -= h; if (t > o * 1.6) return 0; const x = t / o; return Math.exp(-3.2 * x * x) * (1 - smooth(1.1, 1.6, x)); }
  update(dt, rate, on) {
    this.t += dt; this.since += dt; this.next -= dt * rate; if (on && this.next <= 0) { const p = R(); this.go(p < .1 ? rand(.45, .7) : 1, p > .93 ? 1.5 : rand(.9, 1.15)); this.again = !this.again && R() < .1; this.next = this.again ? rand(.32, .5) : clamp(Math.exp(1.2 + .5 * gauss()), 1.3, 9); }
    this.v[0] = this.amp * this.shape(this.t); this.v[1] = this.amp * (1 - Math.abs(this.bias || 0)) * this.shape(this.t - Math.abs(this.skew)); return this.v;
  }
}

/** Ways to look away: [degrees from their left towards down, how often in percent]. */
const AWAY = [[0, 16.8], [180, 15.5], [90, 20.4], [270, 17.7], [45, 7.9], [135, 7.8], [225, 6.5], [315, 7.4]];

/** Where the eyes rest. Works on directions as seen from the body: x = to their left, y = down, radians.
 *  Lengths and sizes follow what was measured on people: listeners look away for 1.1 s about every 7 s, speakers longer and every 5 s (Andrist et al. 2014); about 14 degrees far, more often straight than aslant (Lee, Badler and Badler 2002). */
export class Gaze {
  constructor() { this.cur = [0, 0]; this.from = [0, 0]; this.to = [0, 0]; this.t = 1; this.d = .05; this.off = [0, 0]; this.hold = 1; this.away = false; this.lag = 0; this.onBig = null; this.dist = 1.2; this.spot = 0; }
  /** New fixation: small hops over the viewer's face, now and then a look away. */
  _next(mode, busy) {
    if (mode === 'around') { this.away = true; this.off = [clamp(gauss() * 14, -30, 30) * DEG, clamp(gauss() * 5 + 1, -11, 13) * DEG]; this.hold = clamp(Math.exp(.2 + .5 * gauss()), .5, 4); return; }
    if (mode === 'ahead') { this.away = false; this.off = [gauss() * 1.1 * DEG, gauss() * .7 * DEG]; this.hold = rand(.8, 3.2); return; }
    this.patience ??= rand(4, 8); if (!this.away && this.patience <= 0) { let k = R() * 100; const a = (AWAY.find(d => (k -= d[1]) < 0) || AWAY[0])[0] + rand(-14, 14), q = clamp(12.5 + 3.8 * gauss(), 7, 21) * DEG, y = Math.sin(a * DEG); this.off = [q * Math.cos(a * DEG), q * y * (y < 0 ? .62 : .8)]; this.away = true; this.hold = clamp(1.14 + .27 * gauss(), .5, 1.9) * (busy ? 1.2 : 1); this.patience = busy ? rand(2.4, 5.5) : rand(3.6, 9.4); return; }
    // on the viewer: from one of their eyes to the other, now and then to the mouth. How far apart these are depends on how close they stand
    this.away = false; const p = R(); this.spot = p < .16 ? 0 : p < .3 ? 2 : p < .78 ? (this.spot === 1 ? -1 : 1) : this.spot === -1 ? -1 : 1; const m = 1 / Math.max(this.dist, 1), at = this.spot; this.off = [(at === 2 ? 0 : at * .031 * m) + gauss() * .22 * DEG, (at === 2 ? .042 * m : at ? 0 : .012 * m) + gauss() * .2 * DEG]; this.hold = clamp(Math.exp(-.05 + .55 * gauss()), .3, 3.2); this.patience -= this.hold;
  }
  /** The body has turned or moved by this much underneath: whatever the eyes were on is now that much to the other side. */
  carry(yaw, down = 0) { for (const p of [this.cur, this.from, this.to]) { p[0] -= yaw; p[1] -= down; } }
  look(dx, dy, hold) { this.off = [dx, dy]; this.away = true; this.hold = hold; }
  update(dt, base, mode, alive, busy) {
    this.hold -= dt; if (alive) { if (this.hold <= 0) this._next(mode, busy); } else { this.off[0] = this.off[1] = 0; this.away = false; }
    const gx = base[0] + this.off[0], gy = base[1] + this.off[1]; const ex = gx - this.to[0], ey = gy - this.to[1], err = Math.hypot(ex, ey); if (!this.begun) { this.begun = true; this.cur = [gx, gy]; this.to = [gx, gy]; this.fresh = this.off; return this.cur; } // the first picture already looks the right way
    if (this.t >= this.d) { // resting: small errors are followed smoothly, larger ones by a jump
      if (err > 1.6 * DEG || (err > .25 * DEG && alive && this.hold > 0 && this.fresh !== this.off)) { this.lag += dt; if (this.lag > .045) { this.lag = 0; this.from = this.cur.slice(); this.to = [gx, gy]; const a = Math.hypot(gx - this.from[0], gy - this.from[1]) / DEG; this.d = .022 + .0022 * a; this.t = 0; this.fresh = this.off; if (a > 9 && this.onBig) this.onBig(a); } }
      else { const k = 1 - Math.exp(-dt * 14); this.to[0] += ex * k; this.to[1] += ey * k; this.cur[0] = this.to[0]; this.cur[1] = this.to[1]; }
    }
    if (this.t < this.d) { this.t += dt; const x = clamp(this.t / this.d), u = x * x * x * (x * (x * 6 - 15) + 10); for (const i of [0, 1]) this.cur[i] = this.from[i] + (this.to[i] - this.from[i]) * u; }
    return this.cur;
  }
}

/** Breath: 0 = empty, 1 = full. During speech the talker takes over with quick intakes and slow release. */
export class Breath {
  constructor() { this.p = rand(); this.T = 4.3; this.a = 1; this.s = { x: 0, v: 0 }; this.speech = null; }
  update(dt, rate) {
    this.p += dt * rate / this.T; if (this.p >= 1) { this.p -= 1; this.T = clamp(4.3 + gauss() * .5, 3.3, 5.6); this.a = R() < .05 ? 1.7 : clamp(1 + gauss() * .13, .7, 1.35); }
    const p = this.p, b = p < .4 ? smooth(0, .4, p) : p < .88 ? 1 - smooth(.4, .88, p) : 0; const t = this.speech == null ? b * this.a : this.speech; return spring(this.s, t, this.speech == null ? 14 : 11, 1, dt);
  }
}

/** Every few seconds the head settles into a slightly different position. */
export class Posture {
  constructor() { this.next = rand(1, 4); this.to = [0, 0, 0]; this.s = [0, 1, 2].map(() => ({ x: 0, v: 0 })); this.out = [0, 0, 0]; }
  update(dt, on) { if ((this.next -= dt) < 0) { this.next = rand(3.5, 11); this.to = [gauss() * .022 + .004, gauss() * .045, gauss() * .032]; } for (let i = 0; i < 3; i++) this.out[i] = spring(this.s[i], on ? clamp(this.to[i], -.1, .1) : 0, 3.2, 1, dt); return this.out; }
}

/** Passing micro-expressions: [name, weight, attack, hold, release, face, head]. */
const MICRO = [
  ['press', 3, .22, .35, .5, { lip_pressor_l: .34, lip_pressor_r: .28, chin_raiser_b: .1, dimpler_l: .1 }],
  ['brow', 3, .18, .3, .6, { inner_brow_raiser: .16, outer_brow_raiser_l: .22, outer_brow_raiser_r: .15, upper_lid_raiser: .08 }],
  ['warm', 3, .5, 1.1, 1.2, { lip_corner_puller_l: .17, lip_corner_puller_r: .1, cheek_raiser: .16, lid_tightener: .08 }, [0, 0, .02]],
  ['think', 2, .3, .8, .7, { brow_lowerer_l: .17, brow_lowerer_r: .22, lid_tightener: .14 }],
  ['swallow', 2, .16, .2, .4, { lip_pressor: .2, chin_raiser_b: .2, chin_raiser_t: .1, lip_corner_depressor: .06, lips_toward: .015 }, [.014, 0, 0]],
  ['part', 2, .4, 1.2, .5, { jaw_drop: .04, lower_lip_depressor: .06 }],
  ['side', 1.4, .3, .5, .6, { mouth_right: .1, dimpler_r: .2, lip_corner_puller_r: .06 }, [0, 0, -.014]],
  ['sniff', 1, .12, .1, .3, { nose_wrinkler: .1, upper_lip_raiser: .06 }, [-.01, 0, 0]],
];
export class Micro {
  constructor(face) { this.list = MICRO.map(m => ({ w: m[1], a: m[2], h: m[3], r: m[4], e: face(m[5]), head: m[6] || [0, 0, 0] })); this.sum = this.list.reduce((a, m) => a + m.w, 0); this.on = null; this.next = rand(2, 5); this.t = 0; this.head = [0, 0, 0]; }
  update(dt, w, out) {
    this.t += dt; this.head.fill(0); if (!this.on) { if ((this.next -= dt) < 0) { let k = R() * this.sum; for (const m of this.list) if ((k -= m.w) <= 0) { this.on = m; break; } this.on ||= this.list[0]; this.t = 0; this.k = rand(.65, 1.15); } return; }
    const m = this.on, t = this.t, v = this.k * w * smooth(0, m.a, t) * (1 - smooth(m.a + m.h, m.a + m.h + m.r, t)); for (let s = 0; s < 68; s++) out[s] += m.e[s] * v; for (const i of [0, 1, 2]) this.head[i] = m.head[i] * v; if (t > m.a + m.h + m.r) { this.on = null; this.next = clamp(Math.exp(1.35 + .5 * gauss()), 1.6, 11); }
  }
}
/** Turns a world point into a direction seen from a frame (rows of m are its axes): [to their left, down], radians. */
export function aim(m, from, to) { const d = sub(to, from), x = m[0] * d[0] + m[1] * d[1] + m[2] * d[2], y = m[4] * d[0] + m[5] * d[1] + m[6] * d[2], z = m[8] * d[0] + m[9] * d[1] + m[10] * d[2]; return [Math.atan2(x, z), -Math.atan2(y, Math.hypot(x, z))]; }
