// Puts the feet of a movement on the floor. The movement says how the body moves and when heel and ball of each foot stand; from then on the foot stays where it came down, first on the heel, then on the ball while the heel lifts,
// and on the way through the air what was missing is made up for. The result is one goal per foot for human.feet.hold(), which bends the legs (src/acting/feet.js, src/core/legs.js).
import { follow } from './player.js';
import { Clear } from './clear.js';
import { along } from '../acting/feet.js';
import { quat, mul, inv, about, rot, axis, wrap, soft } from './turn.js';
const { sin, cos, atan2, asin, sqrt, min, max, abs, hypot, PI } = Math, SIDES = ['left', 'right'], clamp = (x, a, b) => min(b, max(a, x));
const WAY = ['x', 'y', 'z', 'yaw'];
const LOW = .03, CLEAR = .012, STRETCH = .997;       // how far the pelvis may come down for a leg that is too short; what the sole keeps from the floor in the air; how straight a leg may get
export class Plant {
  constructor(human) {
    this.h = human; const I = human.jointIndex; this.ids = SIDES.map(s => ['leg', 'knee', 'foot', 'toe_base'].map(p => I[s + '_' + p])); this.seen = -1; this.on = false;
    this.goals = Object.fromEntries(SIDES.map(s => [s, { ball: [0, 0, 0], q: [0, 0, 0, 1], lift: 0, follow: .8 }]));
    const foot = () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, lift: 0 }); this.feet = SIDES.map(() => ({ now: foot(), own: foot(), from: foot(), to: foot(), lock: [0, 0, 0], toe: [0, 0, 0], n: -1, miss: [0, 0, 0, 0], gone: [0, 0, 0, 0] })); this.down = 0; this.most = .62; /* radians a foot bends at the ball */
    this.sink = new Float64Array(2); this._o = {}; this._A = {}; this.T = new Float64Array(24); this.v = new Float64Array(3);
  }
  /** What the person's own shape says: joints, length of the leg, outline of each sole (with the shoes that are worn). */
  bind() {
    const { h } = this; if (this.seen === h.shapeVersion) return; this.seen = h.shapeVersion; const J = h.joints, A = h.a.axes, at = j => [J[j * 3], J[j * 3 + 1], J[j * 3 + 2]], r = h.rest; this.hips = at(0); let y0 = 9; for (let i = h.nHead; i < h.nGeo; i++) if (r[i * 3 + 1] < y0) y0 = r[i * 3 + 1]; this.y0 = y0 = clamp(y0, -.2, .2);
    this.legs = this.ids.map((id, k) => { const [leg, knee, ankle, toe] = id.map(at), d = (a, b) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), way = k ? -1 : 1, P = []; for (let i = h.nHead; i < h.nGeo; i++) if (r[i * 3 + 1] < y0 + .05 && r[i * 3] * way > 0) P.push([r[i * 3] - toe[0], r[i * 3 + 1] - toe[1], r[i * 3 + 2] - toe[2]]);
      // the few points of the sole that can touch first, whichever way the foot is tilted
      const ends = new Set(); for (let a = 0; a < 16; a++) for (const e of [.02, .12, .3, .6, 1]) { const x = cos(a * PI / 8) * e, z = sin(a * PI / 8) * e; let m = 9, q = null; for (const p of P) { const v = p[1] + x * p[0] + z * p[2]; if (v < m) { m = v; q = p; } } if (q) ends.add(q); } const sole = [...ends]; let heel = [0, 0, 9], tip = [0, 0, -9]; for (const p of P) if (p[1] < y0 - toe[1] + .012) { if (p[2] < heel[2]) heel = p; if (p[2] > tip[2]) tip = p; }
      return { leg, knee, ankle, toe, sole: Float64Array.from(sole.flat()), heel, tip, rest: d(leg, ankle), long: d(leg, knee) + d(knee, ankle), roll: [0, 1, 2].map(c => -A[id[3] * 9 + c]) }; }); this.leg = (this.legs[0].long + this.legs[1].long) / 2;
  }
  /** Ball of the foot, heading, pitch (toes up), roll and lift of the heel as the movement's own joints have them, seen from the origin: into o. y: height of the lowest point of the sole over the floor. */
  _own(k, P, root, yaw, o, x0 = 0, z0 = 0) {
    const { T, v, legs, hips } = this, L = legs[k], [a, b, c, d] = this.src[k], S = L.leg; about(0, 1, 0, yaw, T, 0); quat(P, this.srcHips, T, 4); mul(T, 0, T, 4, T, 8); // pelvis
    rot(T, 0, root[0] * this.leg, 0, root[2] * this.leg, v); let X = x0 + hips[0] + v[0], Y = hips[1] + root[1] * this.leg - this.down, Z = z0 + hips[2] + v[2]; rot(T, 8, S[0] - hips[0], S[1] - hips[1], S[2] - hips[2], v); X += v[0]; Y += v[1]; Z += v[2]; o.hx = X; o.hy = Y; o.hz = Z;
    quat(P, a, T, 12); mul(T, 8, T, 12, T, 8); rot(T, 8, L.knee[0] - S[0], L.knee[1] - S[1], L.knee[2] - S[2], v); X += v[0]; Y += v[1]; Z += v[2]; quat(P, b, T, 12); mul(T, 8, T, 12, T, 8); rot(T, 8, L.ankle[0] - L.knee[0], L.ankle[1] - L.knee[1], L.ankle[2] - L.knee[2], v); X += v[0]; Y += v[1]; Z += v[2];
    o.far = hypot(X - o.hx, Y - o.hy, Z - o.hz); quat(P, c, T, 12); mul(T, 8, T, 12, T, 8); rot(T, 8, L.toe[0] - L.ankle[0], L.toe[1] - L.ankle[1], L.toe[2] - L.ankle[2], v); X += v[0]; Y += v[1]; Z += v[2]; const r = L.roll, lift = -(P[d] * r[0] + P[d + 1] * r[1] + P[d + 2] * r[2]); about(r[0], r[1], r[2], -lift, T, 12); mul(T, 8, T, 12, T, 8); // the foot without its lifted heel: what the toes do
    rot(T, 8, 0, 0, 1, v); o.yaw = atan2(v[0], v[2]); o.pitch = asin(clamp(v[1], -1, 1)); const cy = cos(o.yaw), sy = sin(o.yaw); rot(T, 8, 1, 0, 0, v); o.roll = asin(clamp(v[1] / max(.2, cos(o.pitch)), -1, 1)); o.lift = lift; o.x = X; o.y = Y; o.z = Z; return o;
  }
  /** Turn of a foot: heading, then pitch, then roll. */
  _turn(yaw, pitch, roll, o, at = 0) { const { T } = this; about(0, 1, 0, yaw, T, 16); about(1, 0, 0, -pitch, T, 20); mul(T, 16, T, 20, T, 16); about(0, 0, 1, roll, T, 20); return mul(T, 16, T, 20, o, at); }
  /** Turn of the toes at T[8], and of the foot behind them, whose heel is up by `lift`, at T[12]. */
  _set(k, n) { const { T } = this, r = this.legs[k].roll; this._turn(n.yaw, n.pitch, n.roll, T, 8); about(r[0], r[1], r[2], n.lift, T, 12); mul(T, 8, T, 12, T, 12); }
  /** Height the ball of the foot must have so that nothing of the sole is lower than the floor; after _set(). */
  _over(k) { const { T, v } = this, S = this.legs[k].sole; let m = 9; for (let i = 0; i < S.length; i += 3) { rot(T, S[i + 2] < 0 ? 12 : 8, S[i], S[i + 1], S[i + 2], v); if (v[1] < m) m = v[1]; } return this.y0 - m; }
  /** Tells where the feet are now, while nothing moves them: where `real` (human.feet) has them, one perhaps in the middle of a step, which is then finished; without it at rest under a body that stands at x, z (metres, of the world) and faces yaw. */
  stand(x = 0, z = 0, yaw = 0, real = null) {
    this.bind(); this.feet.forEach((f, k) => { const n = this._home(k, x, z, yaw, f.now), g = real?.[SIDES[k]], s = real?.step; f.air = null; if (g) { this._takes(k, n, g, x, z); if (!g.down) f.air = s?.i === k ? { ...s, x, z, foot: { ...g } } : { t: 0, high: 0, from: { ...g }, to: { ...g, up: 0, lift: 0 }, x, z, foot: { ...g } }; } f.n = -1; f.down = true; this._lock(k, f); });
  }
  /** A foot as human.feet counts, seen from its place at rest. */
  _takes(k, n, g, x, z) { const t = this.legs[k].toe; n.x = t[0] + g.x + x; n.y = t[1] + g.up; n.z = t[2] + g.z + z; n.yaw = g.yaw; n.lift = g.lift; }
  /** While nothing moves them the pelvis comes back up, softly. */
  rest(dt) { this.down = follow(this.sink, 0, 0, 26, 1, dt); }
  _home(k, x, z, yaw, o) { const t = this.legs[k].toe, h = this.hips, c = cos(yaw), s = sin(yaw), u = t[0] - h[0], v = t[2] - h[2]; o.x = h[0] + x + c * u + s * v; o.z = h[2] + z - s * u + c * v; o.yaw = yaw; o.pitch = o.roll = o.lift = 0; o.y = t[1]; return o; }
  /** The heel stays where it is from now on. */
  _lock(k, f) { const { T, v } = this, n = f.now, H = this.legs[k].heel; this._set(k, n); rot(T, 12, H[0], H[1], H[2], v); f.lock[0] = n.x + v[0]; f.lock[1] = n.z + v[2]; f.lock[2] = n.yaw; this._tip(k, f); }
  /** And from now on the tip of the toes: the ball is flat on the floor, and later the foot leaves over them. */
  _tip(k, f) { const { T, v } = this, n = f.now, H = this.legs[k].tip; about(0, 1, 0, n.yaw, T, 8); rot(T, 8, H[0], H[1], H[2], v); f.toe[0] = n.x + v[0]; f.toe[1] = n.z + v[2]; f.flat = true; }
  /** On the floor: first the heel holds the foot, then the ball, then the toes. w: how flat the toes lie, tip: how much the foot rolls over them, set: how much the heel is down. */
  _stands(k, f, own, w, tip, set, toe) {
    const { T, v } = this, n = f.now, up = max(0, own.lift); n.yaw = f.lock[2]; if (!toe) f.flat = false; else if (!f.flat) { n.pitch = n.roll = n.lift = 0; this._heel(k, f); this._tip(k, f); }
    n.pitch = own.pitch * (1 - w) + w * tip * min(0, own.pitch); n.roll = own.roll * (1 - w); n.lift = up * (1 - w) + w * max(0, up - max(0, own.pitch)) * (1 - set); if (toe) this._roll(k, f, w * tip); else { this._heel(k, f); n.y = this._over(k); }
  }
  /** Over the tip of the toes. No foot of somebody who walks bends more than about 45 degrees at the ball: beyond that the toes come up too. Under the weight of a push-up it does, see update(). */
  _roll(k, f, share) { const { T, v } = this, n = f.now, H = this.legs[k].tip, over = share * this._most(0, n.lift - this.most, .12); n.lift -= over; n.pitch -= over; this._set(k, n); rot(T, 8, H[0], H[1], H[2], v); n.x = f.toe[0] - v[0]; n.z = f.toe[1] - v[2]; n.y = this._over(k); }
  /** Through the air: the movement's own way, and what is missing at its beginning and its end. */
  _flies(k, f, own, u, c) {
    const n = f.now, a = f.from, g = this._goal(f, u), e = soft(u), b = 1 - e, s = 1 - soft(u / .45); n.x = own.x + a.x * b + g.x * e; n.z = own.z + a.z * b + g.z * e; n.yaw = own.yaw + a.yaw * b + g.yaw * e; n.pitch = own.pitch + a.pitch * s; n.roll = own.roll + a.roll * s; n.lift = max(0, max(0, own.lift) + a.lift * (1 - soft(u / .65))); n.y = own.y + a.y * b + g.y * e;
    const over = soft((u - .5) * 2) * this._most(0, n.lift - this.most, .12); n.lift -= over; n.pitch -= over; // whoever comes down on bent toes (push-up) has them already as they will stand, see _roll()
    this._set(k, n); n.y = max(n.y, this._over(k) + (CLEAR + (c.high || 0)) * sin(PI * u) ** 2);
  }
  /** Where the foot is going comes with the plan, and the plan may change on the way. The later it does, the less of it this foot can still follow, and it bends its way without a jump. */
  _aims(k, p, f, u) { const old = f.old ||= {}, first = f.stamp < 0, g = this._goal(f, u); for (const n of WAY) old[n] = g[n]; f.stamp = p.stepNo; this._landing(k, p, f); f.since = first ? 0 : min(.999, u); const t = f.to, w = 1 - soft(f.since); if (first) for (const n of WAY) old[n] = t[n]; else for (const n of WAY) t[n] = old[n] + (n === 'yaw' ? wrap(t[n] - old[n]) : t[n] - old[n]) * w; }
  _goal(f, u) { const o = f.goal ||= {}, a = soft(f.since || 0), k = clamp((soft(u) - a) / (1 - a), 0, 1), b = f.old || f.to; for (const n of WAY) o[n] = b[n] + (f.to[n] - b[n]) * k; return o; }
  _heel(k, f) { const { T, v } = this, n = f.now, H = this.legs[k].heel; this._set(k, n); rot(T, 12, H[0], H[1], H[2], v); n.x = f.lock[0] - v[0]; n.z = f.lock[1] - v[2]; }
  _knows(p) { if (this.src) return; this.srcHips = p.at.hips; this.src = SIDES.map(s => ['leg', 'knee', 'foot', 'toe_base'].map(n => p.at[s + '_' + n])); p.fit = c => this.level(c, p); p.clear = new Clear(this.h); /* hands beside the hips, not in them */ p.lead = yaw => { const [a, b] = this.feet; return a.now && b.now ? (a.now.x - b.now.x) * sin(yaw) + (a.now.z - b.now.z) * cos(yaw) : 0; }; /* metres that the left foot stands before the right one */ }
  /** How much higher the pelvis has to be than in the file, in leg lengths, so that with these legs and shoes the sole is on the floor and not in it: the mean over the time in which the floor carries the foot. */
  level(c, p) { this._knows(p); if (c.fits === this.seen) return; c.fits = this.seen; c.rise = 0; const P = this._P ||= new Float32Array(p.nP), R = this._R ||= new Float32Array(3), o = this._o; let s = 0, n = 0; this.down = 0; for (let i = 0; i < 24; i++) { p._pick(c, i / 24, P, R, null); for (let k = 0; k < 2; k++) { const w = max(0, c.buf[c.a - 9 + k * 5]); if (w < .2) continue; this._own(k, P, R, 0, o); o.lift = max(0, o.lift); this._set(k, o); s += w * (o.y - this._over(k)); n += w; } } c.rise = n ? clamp(-.7 * s / n / this.leg, -.02, .02) : 0; }
  /** One picture. p: the player, after its update. Leaves `goals` for human.feet.hold(), seen from where the person is drawn (the world has gone back by p.place), and `down`, how far the pelvis has to come down. */
  update(p, dt) {
    this.bind(); const { T, v } = this, X = p.place[0], Z = p.place[1]; this._knows(p); for (const n of p.nodes) this.level(n.c, p); if (p.clip) this.level(p.clip, p); this.down = 0; this.most += clamp((p.mode === 'move' && p.clip?.meta.hands ? 1.12 : .62) - this.most, -3 * dt, 3 * dt); let need = 0; const live = p.mode === 'gait' ? min(1, p._now.a * 1.5) : p.mode === 'move' ? p.weight : 0; // standing people have straight legs; on the way they keep a little bend
    for (let k = 0; k < 2; k++) {
      const f = this.feet[k], c = p.feet[k], own = this._own(k, p.pose, p.root, p.yaw, f.own, X, Z), n = f.now, L = this.legs[k], most = L.long * (STRETCH - (p.mode === 'gait' ? .006 * clamp((-n.pitch - .6) / .4, 0, 1) : 0)), D = max(most, L.rest + (most - L.rest) * live); // how long the leg may be; far behind, on the tip of the toes, it keeps some bend, or the ankle would snap
      if (f.air && c.down) { const a = f.air, u = along(a, a.foot, a.to, dt); this._takes(k, n, a.foot, a.x, a.z); n.pitch = n.roll = 0; this._set(k, n); if (u >= 1) { f.air = null; this._lock(k, f); } }
      else if (c.down) { if (!f.down) { this._flies(k, f, own, 1, c); this._lock(k, f); f.down = true; } this._stands(k, f, own, c.flat, c.tip, c.set, c.toe); }
      else { if (f.down || f.n !== c.n) { if (f.down && !f.air) { const was = n.lift - n.pitch; this._stands(k, f, own, 1, 1, 0, true); this._heels(k, f, own, D, 1, true, was + 10 * dt - n.lift + n.pitch); /* who jumps is gone before the foot could turn any farther */ } f.down = false; f.air = null; const g = f.from; g.x = n.x - own.x; g.y = n.y - own.y; g.z = n.z - own.z; g.yaw = wrap(n.yaw - own.yaw); g.pitch = n.pitch - own.pitch; g.roll = n.roll - own.roll; g.lift = n.lift - max(0, own.lift); f.stamp = -1; } if (f.stamp !== p.stepNo) this._aims(k, p, f, c.u); this._flies(k, f, own, c.u, c); }
      if (c.down && c.toe && c.set === 0 && this.most > 1) this._backs(k, f, own, min(own.far, D));
      if (n.pitch < -.06) c.ball = false; // it rolls off over the toes
      if (f.air) c.heel = c.ball = false; f.n = c.n; if (!c.down || f.air) this._near(L, n, own, D); else if (c.set < 1) { this._heels(k, f, own, D, 1 - c.set, c.toe); if (c.toe && c.set === 0) this._near(L, n, own, D + .001); } // on the very tip of the toes no heel can help any more: the last millimetres the foot comes along
      const G = this.goals[SIDES[k]]; G.ball[0] = n.x - X; G.ball[1] = n.y; G.ball[2] = n.z - Z; for (let i = 0; i < 4; i++) G.q[i] = T[8 + i]; G.lift = n.lift;
      // is the leg long enough for this?
      rot(T, 12, L.ankle[0] - L.toe[0], L.ankle[1] - L.toe[1], L.ankle[2] - L.toe[2], v); const ax = n.x + v[0] - own.hx, ay = n.y + v[1] - own.hy, az = n.z + v[2] - own.hz, flat = ax * ax + az * az, miss = -ay - sqrt(max(0, D * D - flat)); f.short = miss; need = this._most(need, miss - (c.down ? 0 : .03));
    }
    this.down = follow(this.sink, 0, min(LOW, need), 26, 1, dt); return this;
  }
  /** A foot in the air comes along where the leg would be too short. */
  _near(L, n, own, D) { const { T, v } = this; rot(T, 12, L.ankle[0] - L.toe[0], L.ankle[1] - L.toe[1], L.ankle[2] - L.toe[2], v); const x = n.x + v[0] - own.hx, y = n.y + v[1] - own.hy + this.sink[0], z = n.z + v[2] - own.hz, d = hypot(x, y, z), e = this._most(0, d - D, .006) / d; if (e > 0) { n.x -= x * e; n.y -= y * e; n.z -= z * e; } }
  /** A heel that is coming up anyway comes up a little more where the leg would be too short. D: how long it may be. */
  _heels(k, f, own, D, share, toe, most = .7) {
    const { T, v } = this, n = f.now, L = this.legs[k], hy = own.hy - this.sink[0], far = () => { rot(T, 12, L.ankle[0] - L.toe[0], L.ankle[1] - L.toe[1], L.ankle[2] - L.toe[2], v); return hypot(n.x + v[0] - own.hx, n.y + v[1] - hy, n.z + v[2] - own.hz); }; let d = far(); const to = D - .0005, over = this._most(0, d - to, .003); if (over <= 0) return; const goal = d - over * share, from = n.lift;
    for (let i = 0; i < 5; i++) { const a = n.lift, h = .02; n.lift = a + h; this._set(k, n); const s = (far() - d) / h; n.lift = clamp(a + (s < -1e-3 ? (goal - d) / s : .05), from, from + max(0, most)); this._set(k, n); d = far(); if (abs(d - goal) < 1e-4) break; }
    if (toe) this._roll(k, f, share); else { this._heel(k, f); n.y = this._over(k); }
  }
  /** Push-ups: the feet stand on their toes, and how far the heels are pushed back decides how straight the knees are. As straight as the movement has them. */
  _backs(k, f, own, goal) {
    const { T, v } = this, n = f.now, L = this.legs[k], hy = own.hy - this.sink[0], w0 = n.lift - n.pitch, share = soft((w0 - .5) / .4), set = w => { n.lift = w; n.pitch = 0; this._roll(k, f, 1); rot(T, 12, L.ankle[0] - L.toe[0], L.ankle[1] - L.toe[1], L.ankle[2] - L.toe[2], v); return hypot(n.x + v[0] - own.hx, n.y + v[1] - hy, n.z + v[2] - own.hz); };
    if (!share) return; let w = w0, d = set(w); for (let i = 0; i < 6; i++) { const s = (set(w + .02) - d) / .02; if (abs(s) < .02) break; w = clamp(w + clamp((goal - d) / s, -.2, .2), max(.6, w0 - .5), w0 + .3); d = set(w); if (abs(d - goal) < 1e-4) break; } set(w0 + (w - w0) * share); // only who really stands on the toes
  }
  /** The larger of two, without a corner where they meet; never under a. */
  _most(a, b, e = .004) { const d = b - a; return d < -e ? a : d > e ? b : a + (d + e) ** 2 / (4 * e); }
  /** Where the foot that is in the air comes down, as a difference to where the movement itself would put it. */
  _landing(k, p, f) {
    const c = p.feet[k], A = this._A, o = this._o, g = f.to, L = p.lands(k, this.leg); // body and pose at that moment
    this._own(k, L.pose, L.root, L.yaw, o, L.x, L.z); if (L.home) this._home(k, L.home.x, L.home.z, L.home.yaw, A); else { A.x = o.x; A.z = o.z; A.yaw = o.yaw; } g.x = A.x - o.x; g.z = A.z - o.z; g.yaw = wrap(A.yaw + (L.lead || 0) - o.yaw); const y = o.y; o.yaw = A.yaw; o.lift = max(0, o.lift); this._set(k, o); g.y = this._over(k) - y;
  }
}
