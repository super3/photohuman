// Runs through the movements of assets/motion: which pose the body has now, where it goes, which part of each foot stands. Pure: no engine, no page, runs in node.
// Three things it can be doing: standing, going on foot (walk and run are one movement whose speed changes from step to step), or a movement on the spot (squat, jump, curl).
import { Clip } from './clip.js';
import { then, between, wrap, soft, quat, axis, mul, inv, about, rot } from './turn.js';
const { min, max, abs, exp, sqrt, floor, sin, cos, acos, hypot } = Math, clamp = (x, a, b) => min(b, max(a, x));
export const SIDES = ['left', 'right'];
const CH = ['a', 'd', 's', 'r', 'yaw', 'b'];      // what a step says, see steps.js; b: whether the weight goes from leg to leg
const REF = .815;                                  // leg length in metres of the person the movements were solved for
const LAG = 9, SWING = .62;                        // the arms follow the legs' amount of walking on this spring: they start later and swing out once more at the end
const PREP = .62;                                  // seconds from the wish to walk to the first foot in the air: the weight has to go over first
const SETTLE = .3, ARMS = .5;                      // how long the difference to the last movement takes to die away; the arms are the last to settle
/** A follower without garbage: s[i], s[i + 1] = place and speed. */
export function follow(s, i, to, w, z, dt) { const y = s[i] - to, v = s[i + 1]; if (z >= 1) { const e = exp(-w * dt), c = v + w * y; s[i] = to + (y + c * dt) * e; s[i + 1] = (v - w * c * dt) * e; } else { const d = w * sqrt(1 - z * z), e = exp(-z * w * dt), c = Math.cos(d * dt), k = Math.sin(d * dt), b = (v + z * w * y) / d; s[i] = to + e * (y * c + b * k); s[i + 1] = e * (v * c - (z * w * b + d * y) * k); } return s[i]; }

export class Player {
  /** index: assets/motion/index.json. */
  constructor(index) {
    this.ix = index; this.names = index.joints; this.nP = this.names.length * 3; this.clips = {}; const at = n => this.names.indexOf(n) * 3; this.at = Object.fromEntries(this.names.map((n, i) => [n, i * 3]));
    this.isArm = Uint8Array.from(this.names, n => /shoulder|arm|elbow|hand/.test(n) ? 1 : 0); this.arms = SIDES.map(s => ({ shoulder: at(s + '_shoulder'), arm: at(s + '_arm'), elbow: at(s + '_elbow'), hand: at(s + '_hand') }));
    this.pose = new Float32Array(this.nP); this.root = new Float32Array(3); this.yaw = 0; this.went = new Float64Array(2); this.place = new Float64Array(2); // place: how far she has come, metres; went: in this picture
    this.last = new Float32Array(this.nP + 3); this.off = new Float32Array(this.nP + 3); this.offV = new Float32Array(this.nP + 3); this.vel = new Float32Array(this.nP + 3); this.offOn = false;
    this.effort = new Float32Array(index.groups.length * 2); this.feet = SIDES.map((_, i) => ({ i, down: true, heel: true, ball: true, flat: 1, set: 1, u: 0, land: null, lead: 0, n: 0, from: 0, to: 0 }));
    this.out = new Float32Array(this.nP); this.nh = new Float32Array(6); this.free = false; this.go = [1, 0]; this.hands = [false, false]; this.flat = [0, 0]; /* how flat the fingers are for the floor; 1.2: bent back, only their tips stand */ this.load = 0; this.hang = [[.29, -.95, -.05], [-.29, -.95, -.05]] /* from shoulder to hand */; this.upper = [[.153, -.987, -.045], [-.153, -.987, -.045]] /* to the elbow */; this.crook = [[-.991, -.132, -.019], [-.991, .132, .019]] /* what it bends about */; this._now = {}; this._L = { pose: new Float32Array(this.nP), root: new Float32Array(3), x: 0, z: 0, yaw: 0, home: null, lead: 0, H: { x: 0, z: 0, yaw: 0 } };
    this.leg = REF; this.t = 0; this.stepNo = 0; this.nodes = []; this.arm = new Float64Array(2); this.look = new Float64Array(4); this.w = new Float32Array(this.nP + 3).fill(1); this.Q = new Float64Array(32); this.up = new Float64Array(4); this.wantUp = 0; this.over = OVER.arms_up; this.lane = [this.over, this.over]; this.reset();
  }
  /** At rest, facing the front, no way gone. */
  reset() {
    this.clear?.forget(this); this.mode = 'stand'; this.id = 'stand'; this.phase = this.speed = this.weight = this.yaw = 0; this.ended = false; this.aim = null; this.queue = []; this.clip = null; this.part = this.out1 = ''; this.leaving = false; this.free = false; this.fresh = this.offOn = false; this.wantUp = this.load = 0; this.hands.fill(false); this.flat.fill(0); for (const a of [this.pose, this.root, this.out, this.last, this.vel, this.off, this.offV, this.went, this.place, this.arm, this.look, this.up, this.effort]) a.fill(0);
    this.g = { phi: 0, from: 0, to: 0, a: 0, s: 0, prep: -1, first: 0, k: 0, last: false, A: { a: 0, d: 0, s: 0, r: 1, yaw: 0, b: 0 }, B: null, M: null }; this._rest();
  }
  _rest() { for (const f of this.feet) { f.down = f.heel = f.ball = f.toe = true; f.flat = f.set = 1; f.u = f.tip = 0; } }
  /** Movements to choose from: loops of one family are one entry, with their speeds. */
  list(labels) { const M = this.ix.moves, o = [], part = new Set(['stand', ...Object.values(M).flatMap(m => [m.enter, m.leave].flat())]); for (const n in M) { if (part.has(n)) continue; const m = M[n], id = this.onFoot(m.family || n.split('_')[0]) ? m.family || n.split('_')[0] : m.load && m.family || n, e = o.find(x => x.id === id), v = m.speed ? m.speed * REF : 0; if (m.kind === 'part' || m.kind === 'layer' && !this.lays(n)) continue; if (e) { if (v) e.speeds.push(v); if (m.load) e.weights.push(m.load); } else o.push({ id, label: labels[id] || labels[id.split('_')[0]] || id, kind: m.kind || (m.loop ? 'loop' : 'once'), ...(v ? { speeds: [v] } : {}), ...(m.load ? { weights: [m.load] } : {}) }); } for (const e of o) e.speeds?.sort((a, b) => a - b); return o; }
  onFoot(id) { return id === 'walk' || id === 'run'; }
  /** A movement there is once for each weight (curl: 1, 5, 10 kg): its files, lightest first. */
  weights(id) { const M = this.ix.moves; return Object.keys(M).filter(n => M[n].family === id && M[n].load).sort((a, b) => M[a].load - M[b].load); }
  /** The file for what is asked for: of several weights the one that comes nearest. */
  pick(id, kg) { const L = this.weights(id), M = this.ix.moves; return L.length ? L.reduce((a, b) => abs(M[b].load - kg) < abs(M[a].load - kg) ? b : a, L.find(n => M[n].usual) || L[0]) : id; }
  /** Files a movement needs, with its way in and out. */
  needs(id) { const M = this.ix.moves, fam = f => Object.keys(M).filter(n => (M[n].family || n.split('_')[0]) === f && M[n].loop); if (id === 'run') return [...fam('walk'), ...fam('run')]; if (id === 'walk') return fam('walk'); const L = this.weights(id); if (L.length) return L; const m = M[id]; return [id, m?.enter, m?.leave].flat().filter(n => M[n]); }
  add(name, bytes) { const c = this.clips[name] = new Clip(this.ix, name, bytes); c.buf = new Float32Array(c.k); c.map = c.meta.groups.map(g => this.ix.groups.indexOf(g)); this._nodes(); this.clear?.of(this, c); return c; }
  // ---------- on foot ----------
  /** The speeds there are, slowest first: a place between two neighbours is one number, `s`. */
  _nodes() { this.nodes = Object.entries(this.clips).filter(([n, c]) => c.loop && c.stride > .2).map(([n, c]) => ({ name: n, c, v: c.stride / c.seconds, run: (c.meta.family || n.split('_')[0]) === 'run', w: 0, on: this._contact(c) })).sort((a, b) => a.v - b.v); this.gait = this.nodes.length > 0; this.runs = this.nodes.findIndex(n => n.run); }
  /** When heel and ball of each foot come down and leave, in turns of the loop, counted on from the landing: [heel down, ball down, heel up, ball up, toes up]. The last is where the floor no longer carries it. */
  _contact(c) { const P = c.meta.planted; return SIDES.map((s, i) => { const [h0, h1] = P[s + '_heel'][0] || [i ? 0 : .5, i ? .2 : .7], [b0, b1] = P[s + '_ball'][0] || [h0 + .08, h1 + .3], on = (x, a) => x + Math.ceil(a - x - 1e-6); const e = [h0, on(b0, h0), on(h1, h0), on(b1, on(b0, h0))], F = c.a - 10 + i * 5 + 1; let t = e[3]; while (t < e[0] + .85 && c.sample((t - floor(t)) * c.seconds, c.buf)[F] > .04) t += .004; return [...e, t]; }); }
  /** Speed in metres a second at a place between two speeds, and the other way round. */
  _mix(s) { const N = this.nodes, i = clamp(floor(s), 0, max(0, N.length - 2)), x = N.length > 1 ? clamp(s - i, 0, 1) : 0, f = x * x * (3 - 2 * x); /* smooth through each of them, or the height has a corner there */ for (const n of N) n.w = 0; N[i].w = 1 - f; if (f) N[i + 1].w = f; let T = 0, S = 0; for (const n of N) if (n.w) { T += n.w / n.c.seconds; S += n.w * n.c.stride; } this.rate = T; this.stride = S; return T * S * this.leg; }
  /** What to do for a wished speed: which two neighbours, how much of them, how fast. run: one of the family of runs. */
  pace(v, run = false) {
    const N = this.nodes, a = run && this.runs >= 0 ? this.runs : 0, b = run || this.runs < 0 ? N.length - 1 : max(0, this.runs - 1); let s = a; const at = x => this._mix(x), lo = at(a), hi = at(b); let k = 1;
    if (v <= lo) k = v / lo; else if (v >= hi) { s = b; k = v / hi; } else { let x = a, y = b; for (let i = 0; i < 24; i++) { s = (x + y) / 2; if (at(s) < v) x = s; else y = s; } } const q = sqrt(clamp(k, .2, 1.25)); return { s, a: q, d: q, r: q };
  }
  /** The usual speed of a family, in metres a second; null before its files are here. */
  usual(run = false) { if (!this.gait) return null; const N = this.nodes, u = N.findIndex(n => n.c.meta.usual && n.run === run); if (u >= 0) return this._mix(u); const a = run && this.runs >= 0 ? this.runs : 0, b = run || this.runs < 0 ? N.length - 1 : max(0, this.runs - 1); return this._mix(run ? min(b, a + (b - a > 1 ? 1 : 0)) : min(b, a + (b - a > 1 ? 1 : 0))); }
  /** Sets off. side: the foot that goes first. */
  setOff(side = 0) {
    const g = this.g, n = this.nodes; this.mode = 'gait'; if (this.runs >= 0) g.s = min(g.s, max(0, this.runs - 1)); const c = this._leave(side); g.first = g.k = side; g.phi = g.from = g.off = side * .5 + c; g.to = side * .5 + .5; g.prep = 0; g.last = false; g.A = { a: 0, d: .12, s: g.s, r: 1, yaw: this.yaw, b: 0 }; g.B = null; this.arm[0] = this.arm[1] = 0;
    this.feet.forEach((f, i) => { f.next = i === side ? g.to : g.to + .5; /* the turn in which it lands next */ f.n++; f.rest = true; });
  }
  /** Where in the half turn that belongs to a side its foot leaves the floor. */
  _leave(side) { let x = 0; this._mix(this.g.s); for (const n of this.nodes) if (n.w) x += n.w * (n.on[side][4] - 1 - side * .5); /* the left one lands at .5 and is up again by 1.09 */ return clamp(x, .01, .3); }
  /** Reads the plan for the step that begins now. */
  _begin(keep = false) { const g = this.g; g.keep = keep; this.queue = this.plan?.() || []; g.B = this._full(g.A, this.queue.shift()); g.M = keep ? g.M : null; if (keep) g.B.in = true; /* it has its speed from M, not twice */ g.last = g.B.a <= 0 && !this.queue.length; this.stepNo++; }
  _full(A, B) { return B ? { x: 0, z: 0, in: true, out: true, b: B.a > 0 ? 1 : 0, ...B } : { ...A, x: 0, z: 0, in: false, out: false }; }
  /** The step that is on the way is planned again from here; what is changing goes on from the speed it has. */
  replan() { const g = this.g, q = this._now, M = {}, h = .004, l = (g.to - g.phi) / h, a = this._at(g.phi - h, {}), k = this._part(g.phi, g.B, g.from, g.to) - this._part(g.phi - h, g.B, g.from, g.to), j = this._slope(g.phi, g.from, g.to) - this._slope(g.phi - h, g.from, g.to); this._at(g.phi, q); for (const n of CH) M[n] = (q[n] - a[n]) * l; for (const n of ['x', 'z']) M[n] = (g.B[n] * k + (g.M ? g.M[n] * j : 0)) * l; g.M = M; g.A = { a: q.a, d: q.d, s: q.s, r: q.r, yaw: q.yaw, b: q.b }; g.from = g.phi; this._begin(true); }
  _slope(phi, from, to) { const u = clamp((phi - from) / (to - from), 0, 1); return u * (1 - u) * (1 - u); }
  /** How far a step has come at a phase, 0 to 1: it begins and ends softly, or passes on what it has to the next one. */
  _part(phi, B, from, to) { const u = clamp((phi - from) / (to - from), 0, 1), u2 = u * u, u3 = u2 * u; return 3 * u2 - 2 * u3 + (B.in ? 0 : u3 - 2 * u2 + u) + (B.out ? 0 : u3 - u2); }
  _at(phi, o, A = this.g.A, B = this.g.B, from = this.g.from, to = this.g.to) { const k = this._part(phi, B, from, to), M = B === this.g.B ? this.g.M : null; for (const n of CH) o[n] = A[n] + (B[n] - A[n]) * k; if (M) { const h = this._slope(phi, from, to); for (const n of CH) o[n] += M[n] * h; } return o; }
  /** Metres that one turn of the loop leads on at this speed. */
  length(s) { this._mix(s); return this.stride * this.leg; }
  /** Follows steps in thought: from A at phase phi over B and the first n of the list L. Into o: way in metres, and all amounts at the end. */
  _follow(o, phi, A, B, from, to, L, n) {
    const q = this._q ||= {}; let x = 0, z = 0; for (let k = 0; ; k++) { const N = 6, h = (to - phi) / N, p = 1 - this._part(phi, B, from, to), M = B === this.g.B ? this.g.M : null, m = M ? this._slope(phi, from, to) : 0; for (let i = 0; i < N; i++) { this._at(phi + h * (i + .5), q, A, B, from, to); const l = q.d * this.length(q.s) * h; x += l * sin(q.yaw); z += l * cos(q.yaw); } x += B.x * p; z += B.z * p; if (M) { x -= M.x * m; z -= M.z * m; } A = B; if (k >= n || A.a <= 0) break; B = this._full(A, L[k]); phi = from = to; to += .5; }
    for (const n of CH) o[n] = A[n]; o.x = x; o.z = z; if (this.g.prep === 0) { const l = this.g.A.d * this.length(this.g.A.s) * this.rate * PREP * .325; o.x += l * sin(this.g.A.yaw); o.z += l * cos(this.g.A.yaw); } return o;
  }
  /** Where the body will be at the end of this step, or n steps later. */
  ahead(n = 0, o = this._ah ||= {}) { const g = this.g; return this._follow(o, g.phi, g.A, g.B, g.from, g.to, this.queue, n); }
  /** One step from A to B in thought; first: the one that begins now. */
  walk(A, B, first, o = this._wk ||= {}) { const g = this.g; return first ? this._follow(o, g.from, A, B, g.from, g.to, [], 0) : this._follow(o, 0, A, B, 0, .5, [], 0); }
  /** The same for a list of steps that begins now. */
  trace(L, o = this._tr ||= {}) { const g = this.g; return this._follow(o, g.from, g.A, this._full(g.A, L[0]), g.from, g.to, L.slice(1), L.length - 1); }
  _gait(dt) {
    const g = this.g, q = this._now; let mx = 0, mz = 0; if (g.prep >= 0) { if (!g.B) this._begin(); g.prep += dt; if (g.prep >= PREP) { dt = g.prep - PREP; g.prep = -1; } }
    if (g.prep >= 0) { this._at(g.from, q); const l = q.d * this.length(q.s) * this.rate * soft((g.prep / PREP - .35) / .65) * dt; mx = l * sin(q.yaw); mz = l * cos(q.yaw); }
    else for (let left = dt, n = 0; n < 4; n++) { // the phase goes on, over the end of a step if need be
      this._at(g.phi, q); this._mix(q.s); const w = this.rate * q.r, d = min(left * w, g.to - g.phi), k = this._part(g.phi, g.B, g.from, g.to), M = g.M, h = M ? this._slope(g.phi + d, g.from, g.to) - this._slope(g.phi, g.from, g.to) : 0; this._at(g.phi + d / 2, q); const l = q.d * this.length(q.s) * d, m = this._part(g.phi + d, g.B, g.from, g.to) - k; mx += l * sin(q.yaw) + g.B.x * m; mz += l * cos(q.yaw) + g.B.z * m; if (M) { mx += M.x * h; mz += M.z * h; } g.phi += d; left -= d / w; if (g.phi < g.to - 1e-9) break;
      if (g.last) { this._at(g.to, q); g.A = g.B; this.mode = 'stand'; this.ended = true; break; } this._at(g.to, q); g.A = g.B; g.from = g.to; g.to += .5; g.k ^= 1; this._begin(); if (left <= 1e-9) break;
    }
    this._at(g.prep >= 0 ? g.from : g.phi, q); const { a, s, yaw, b } = q; this.yaw = yaw; this._mix(s); this.speed = this.stride * this.rate * this.leg * q.d * q.r; this.went[0] = mx; this.went[1] = mz; g.s = s; const arm = follow(this.arm, 0, a, LAG, SWING, dt); this._sample(g.phi, a, arm);
    // the weight goes over the leg that stays, first a little the other way; slow steps need more of it than fast ones
    this.root[0] = this.root[0] * (1 + .9 * (1 - a) * b / max(a, .25)) + this._shift(g); this.phase = g.phi - floor(g.phi); this._contacts(g);
  }
  /** For plant.js: pose, place and heading of the body at the moment when a foot that is in the air comes down; `home`: where the body will stand if that foot does not move again, for then it goes to where it belongs under a standing body. */
  lands(k) {
    const g = this.g, f = this.feet[k], L = this._L; L.home = null; L.lead = 0; L.x = this.place[0]; L.z = this.place[1]; L.yaw = this.yaw; if (this.mode === 'move') { this._pick(this.clip, f.to, L.pose, L.root, null); return L; }
    const n = clamp(Math.round((f.next - g.to) * 2), 0, 1), o = this.ahead(n), Q = this.queue, end = g.last ? 0 : Q.length && Q[Q.length - 1].a <= 0 ? Q.length : 99, still = o.a > 0 && o.d <= 0;
    L.x += o.x; L.z += o.z; L.yaw = o.yaw; this._mix(o.s); this._sample(f.to, o.a, o.a, L.pose, L.root, null); if (n >= end - 1 || still) { const e = n >= end - 1 ? this.ahead(end) : o, turn = n >= end - 1 ? 0 : clamp(wrap((Q[n]?.yaw ?? e.yaw) - e.yaw), -.5, .5) * .5; L.H.x = this.place[0] + e.x; L.H.z = this.place[1] + e.z; L.H.yaw = e.yaw + turn; L.home = L.H; } else if (Q[n]) L.lead = .5 * wrap(Q[n].yaw - o.yaw); this._mix(g.s); return L;
  }
  _shift(g) { const way = g.first ? 1 : -1; let x = 0, u = g.prep / PREP; if (g.prep >= 0) x = way * (-.012 * Math.sin(Math.PI * clamp(u / .55, 0, 1)) ** 2 + .03 * soft((u - .35) / .65)); else if (g.phi < g.first * .5 + .5) x = way * .03 * (1 - soft((g.phi - g.off) / (g.first * .5 + .5 - g.off))); return x / this.leg; }
  /** The pose at a phase, a = how much of it, arm = how much for the arms. */
  _sample(phi, a, arm, P = this.pose, R = this.root, E = this.effort) {
    P.fill(0); R.fill(0); if (E) E.fill(0); phi -= floor(phi);
    for (const n of this.nodes) { if (!n.w) continue; const c = n.c, o = c.buf; c.sample(phi * c.seconds, o); o[2] -= c.stride * phi; for (let k = 0; k < 3; k++) R[k] += n.w * a * o[k]; R[1] += n.w * a * (c.rise || 0); for (let i = 0, j = 0; i < this.nP; i += 3, j++) { const w = n.w * (this.isArm[j] ? arm : a); P[i] += w * o[3 + i]; P[i + 1] += w * o[4 + i]; P[i + 2] += w * o[5 + i]; } if (E) for (let i = 0; i < c.map.length; i++) for (let k = 0; k < 2; k++) E[c.map[i] * 2 + k] += n.w * (a * o[c.a + i * 2 + k] + (1 - a) * .03); }
    if (arm > 0) for (const n of this.nodes) if (n.w) this.clear?.add(this, n.c, phi, n.w * min(1, arm), P);
  }
  /** Which part of each foot stands, or how far it has come through the air. */
  _contacts(g) {
    for (const f of this.feet) { // times of the landing that began this contact, or of the one that ends this way through the air
      let c0 = 0, c1 = 0, c2 = 0, c3 = 0, c4 = 0; for (const n of this.nodes) if (n.w) { const o = n.on[f.i]; c0 += n.w * o[0]; c1 += n.w * o[1]; c2 += n.w * o[2]; c3 += n.w * o[3]; c4 += n.w * o[4]; } const len = c4 - c0, shift = c0 - (f.i ? 0 : .5); // a run lands a little after the half
      if (f.down) { const land = f.next - 1 + shift, p = g.phi - land; if (g.prep < 0 && p >= len && !(g.last && g.k !== f.i)) { f.down = false; f.from = land + len; f.n++; } else { const q = c1 - c0, r = c2 - c0, e = .05; f.ball = p >= q - 1e-6 && p < c3 - c0; f.heel = p < r; f.toe = p >= q - 1e-6; f.tip = soft((p - r) / .06); f.flat = soft((p - q + e) / e); f.set = f.toe ? 1 - soft((p - r) / .1) : 1; f.u = 0; if (f.rest) { f.ball = f.toe = true; f.flat = 1; if (g.prep >= 0) { f.heel = true; f.tip = 0; f.set = 1; } } } }
      if (!f.down) { const to = f.next + (g.last ? 0 : shift); f.u = clamp((g.phi - f.from) / max(.05, to - f.from), 0, 1); f.heel = f.ball = f.toe = false; const e = .16; f.flat = 1 - soft(f.u / e); f.set = 0; f.to = to; if (f.u >= 1) { f.down = f.heel = true; f.ball = f.toe = false; f.flat = f.tip = 0; f.set = 1; f.next += 1; f.n++; f.rest = false; } }
    }
  }
  // ---------- on the spot ----------
  /** Begins a movement on the spot, from standing: its way in first, if it has one. */
  start(id) { const m = this.ix.moves[id]; this.mode = 'move'; this.id = id; this.way = this.go[0] = 1; this.go[1] = 0; this.leaving = false; this.load = m.load || 0; this._clip(this.clips[m.enter] ? m.enter : id); }
  /** Kilograms in the hands, for movements that are made with a weight. */
  setLoad(w) { const m = this.ix.moves[this.id]; if (this.mode === 'move' && m?.load) this.load = w ?? m.load; }
  _clip(name, t = 0) { this.clip = this.clips[name]; this.part = name; this.fit?.(this.clip); /* plant.js: how high the body is with these legs and shoes */ this.t = t; this.fresh = true; }
  /** Moments at which a loop can be left, in parts of it. */
  _exits(c) { return c.meta.exits?.length ? c.meta.exits : HOME; }
  /** Ends it: what has begun is finished, or taken back, way in included, if that is shorter and nothing has left the floor. */
  leave() {
    if (this.leaving || this.mode !== 'move') return; this.leaving = true; const c = this.clip, T = c.seconds, u = this.t / T, m = this.ix.moves[this.id], own = this.part === this.id, on = this.clips[this._out(0)]?.seconds || 0; let back = (this._stood(c, u) ? u * T : 99) + (own && this.clips[m.enter] ? this.clips[m.enter].seconds : 0);
    if (this.part === this.out1) return; let fwd = (1 - u) * T; if (c.loop) { fwd = 9; for (const e of this._exits(c)) { const d = e - u; fwd = min(fwd, (d > 0 ? d : d + 1) * T); } fwd += on * .6; if (this._stood(c, u)) for (const e of this._exits(c)) if (e < u && e > 0) back = min(back, (u - e) * T + on * .6); } else if (!own) fwd += on; else if (u > .4) return; // a single movement is taken back only at its beginning
    this.way = back < fwd ? -clamp(back / 1.25, 1, 1.5) : c.loop && !this._jumps(c) ? clamp(fwd / 1.25, 1, 1.5) : 1; // nobody comes down faster than he falls
  }
  /** Whether there is a moment in it without a foot on the floor. */
  _jumps(c) { if (c.jumps == null) { const P = c.meta.planted; c.jumps = false; if (P && !c.meta.free && c.seconds) for (let u = .01; u < 1; u += .02) if (!SIDES.some(n => on(P[n + '_heel'], u) || on(P[n + '_ball'], u))) c.jumps = true; } return c.jumps; }
  _stood(c, u) { return Object.values(c.meta.planted).every(P => P.some(([a, b]) => a <= .001 && b >= u)); }
  _pick(c, u, P, R, E, bare = false) { const o = c.buf; c.sample(clamp(u, 0, c.loop ? 9 : 1) * c.seconds, o); for (let k = 0; k < 3; k++) R[k] = o[k]; R[1] += c.rise || 0; if (c.stride) R[2] -= c.stride * u; for (let i = 0; i < this.nP; i++) P[i] = o[3 + i]; if (!bare) this.clear?.add(this, c, u, 1, P); if (E) { E.fill(.03); for (let i = 0; i < c.map.length; i++) for (let k = 0; k < 2; k++) E[c.map[i] * 2 + k] = o[c.a + i * 2 + k]; } }
  /** The way out that belongs to the k-th of these moments. */
  _out(k) { const L = this.ix.moves[this.id].leave; return Array.isArray(L) ? L[max(0, k)] : L; }
  _move(dt) {
    let c = this.clip, T = c.seconds; const v = follow(this.go, 0, this.way, 12, 1, dt); /* turning round in the middle takes its time */ const u0 = this.t / T; this.t += dt * v; let u = this.t / T; if (u <= 0 && v < 0) { const n = this.ix.moves[this.id].enter; if (this.part !== this.id || !this.clips[n]) return this._stop(); this._clip(n); this.t = this.clip.seconds; } // back through the way in
    if (c !== this.clip) { } else if (c.loop) { if (this.leaving) { const E = this._exits(c), k = E.findIndex(e => u0 <= e && u >= e || u >= e + 1 || this.way < 0 && e > 0 && u0 >= e && u <= e), n = this._out(k); if (k >= 0) { if (!this.clips[n]) return this._stop(); this._clip(n, 0); this.out1 = n; this.way = this.clip.meta.hands ? 1 : clamp(this.clip.seconds / 1.1, 1, 1.5); /* nobody hurries up from the floor */ if (this.go[0] < 0) this.go.fill(0); } } if (this.clip === c && u >= 1) { this.t -= T; u -= 1; } }
    else if (u >= 1) { if (this.part === this.id || this.part === this.out1) return this._stop(); const rest = this.t - T; this._clip(this.id, rest); if (this.leaving) { const k = this._exits(this.clip).indexOf(0), n = this._out(k); if (k >= 0 && this.clips[n]) { this._clip(n, rest); this.out1 = n; } else { this.leaving = false; this.leave(); } } }
    if (c !== this.clip) { c = this.clip; T = c.seconds; } u = clamp(this.t / T, 0, 1);
    this.phase = u; this.speed = 0; this._pick(c, u, this.pose, this.root, this.effort); if (this.part === this.out1 && this._near()) return this._stop(); const P = c.meta.planted, H = c.meta.hands || {}; for (const f of this.feet) {
      const n = SIDES[f.i], h = P[n + '_heel'], b = P[n + '_ball'], heel = on(h, u), ball = on(b, u); if (heel || ball) { if (!f.down) { f.down = true; f.n++; } f.heel = heel; f.ball = f.toe = ball; f.flat = ball ? 1 : f.flat; if (heel && !ball) f.flat = 0; f.set = heel ? 1 : max(0, f.set - dt / .1); f.tip = ball ? 1 - f.set : 0; /* as the heel comes up the foot begins to roll over the toes: who jumps has no other time for it */ f.u = 0; } else { const back = v < 0; if (f.down || f.back !== back) { f.down = false; f.n++; f.from = u; f.back = back; } f.heel = f.ball = f.toe = false; f.set = 0; f.to = back ? before(h, b, u) : next(h, b, u); f.u = clamp((u - f.from) / (back ? min(-.02, f.to - f.from) : max(.02, f.to - f.from)), 0, 1); f.flat = 0; } } // taken back in the air: it comes down where it was before
    this.hands[0] = on(H.left, u); this.hands[1] = on(H.right, u); this.free = on(c.meta.free, u); for (let k = 0; k < 2; k++) { let f = 0; for (const [g, much] of [[H, 1], [c.meta.tips, 1.2]]) for (const [a, b] of g?.[SIDES[k]] || []) f = max(f, much * clamp(1 - (max(a - u, u - b, 0) * T - .1) / .15, 0, 1)); this.flat[k] = f; }
  }
  /** Whether hardly anything is missing until she stands. */
  _near() { const P = this.pose, R = this.root; if (abs(R[0]) + abs(R[1]) + abs(R[2]) > .02) return false; for (let i = 0; i < this.nP; i += 3) if (hypot(P[i], P[i + 1], P[i + 2]) > (this.isArm[i / 3] ? .3 : .07)) return false; return true; }
  _stop() { this.mode = 'stand'; this.ended = true; this.leaving = false; this.clip = null; this.fresh = true; this.free = false; this.part = this.out1 = ''; this.hands[0] = this.hands[1] = false; this.flat[0] = this.flat[1] = 0; this.load = 0; this.pose.fill(0); this.root.fill(0); this.effort.fill(.03); this._rest(); }
  // ---------- every picture ----------
  /** Whether this is a movement of the arms alone that layer() knows. */
  lays(id) { return id in OVER; }
  layer(id, on) { if (!this.lays(id)) return; this.wantUp = on ? 1 : 0; if (on) this.over = OVER[id]; }
  /** Whether everything has died away. */
  calm() { return !this.offOn && abs(this.arm[0]) + abs(this.arm[1]) < 1e-3 && !this.wantUp && this.up[0] + this.up[2] < 1e-3 && abs(this.look[0]) + abs(this.look[2]) < 1e-3; }
  update(dt) {
    this.clear?.tick(this, dt); this.went.fill(0); this.ended = false; const { pose: P, root: R, out: O, nP } = this; if (this.mode === 'gait') this._gait(dt); else if (this.mode === 'move') this._move(dt); if (this.mode === 'stand' && !this.ended) { R.fill(0); this.speed = 0; const a = follow(this.arm, 0, 0, LAG, SWING, dt); if (this.nodes.length) { this._mix(this.g.s); this._sample(this.g.phi, 0, a); } else P.fill(0); this._rest(); } if (this.mode === 'stand') this.id = 'stand';
    this.place[0] += this.went[0]; this.place[1] += this.went[1]; const live = this.mode !== 'stand'; this.weight = live ? min(1, this.weight + dt / .45) : max(0, this.weight - dt / .5); this._settle(dt); O.set(P); this._looks(dt, O); this._raise(dt, O); this._girdle(O); const h = this.at.neck, k = this.at.head; for (let i = 0; i < 3; i++) { this.nh[i] = O[h + i]; this.nh[3 + i] = O[k + i]; }
  }
  /** Between two movements nothing is faded: how the body differs from the new one, and how fast that changes, is kept and dies away. */
  _settle(dt) {
    const { pose: P, root: R, last: L, off: F, offV: V, vel, nP } = this, now = this.fresh; if (now) { this.fresh = false; this.offOn = true; const N = this._N ||= new Float32Array(nP + 3), h = .01; if (this.mode === 'move') { const c = this.clip; this._pick(c, (this.t + h * this.go[0]) / c.seconds, N, N.subarray(nP), null); for (let i = 0; i < nP + 3; i++) N[i] = (N[i] - (i < nP ? P[i] : R[i - nP])) / h; } else N.fill(0); /* how fast the new one moves: backwards too, when a movement is taken back */ for (let i = 0; i < nP + 3; i++) L[i] += vel[i] * dt; /* where the old one would be by now */ for (let i = 0; i < nP; i += 3) { between(L, i, P, i, F, i); const l = hypot(F[i], F[i + 1], F[i + 2]), w = 4.7 / (this.isArm[i / 3] ? max(ARMS, l * .55) : max(SETTLE, l * .4)); for (let k = i; k < i + 3; k++) { V[k] = vel[k] - N[k]; this.w[k] = w; } } for (let k = 0; k < 3; k++) { F[nP + k] = L[nP + k] - R[k]; V[nP + k] = vel[nP + k] - N[nP + k]; this.w[nP + k] = 4.7 / .35; } }
    if (this.offOn) { let m = 0; const h = now ? 0 : dt; for (let i = 0; i < nP + 3; i++) { const e = exp(-this.w[i] * h), c = V[i] + this.w[i] * F[i]; F[i] = (F[i] + c * h) * e; V[i] = (V[i] - this.w[i] * c * h) * e; m = max(m, abs(F[i])); } for (let i = 0; i < nP; i += 3) then(P, i, F, i, P, i); for (let k = 0; k < 3; k++) R[k] += F[nP + k]; if (m < 2e-4) { this.offOn = false; F.fill(0); V.fill(0); } }
    if (now) for (let i = 0; i < nP + 3; i++) L[i] -= vel[i] * dt; if (dt > 0) { for (let i = 0; i < nP; i++) { vel[i] = (P[i] - L[i]) / dt; L[i] = P[i]; } for (let k = 0; k < 3; k++) { vel[nP + k] = (R[k] - L[nP + k]) / dt; L[nP + k] = R[k]; } }
  }
  /** On the way to a place the head turns there first, then the chest. */
  _looks(dt, O) { const w = this.aim == null ? 0 : clamp(wrap(this.aim - this.yaw), -1.1, 1.1), a = follow(this.look, 0, w * .7, 7, 1, dt), b = follow(this.look, 2, w * .28, 4.5, 1, dt), A = this.at; if (abs(a) + abs(b) < 1e-5) return; O[A.spine_2 + 1] += b * .4; O[A.spine_3 + 1] += b * .6; O[A.neck + 1] += (a - b) * .45; O[A.head + 1] += (a - b) * .55; }
  /** Both arms go up beside the head, on top of whatever goes on: each from its place in the swing, sideways and a little to the front (OVER), in about .65 s. An arm that is up already does not change its way. A little of the swing is left. */
  _raise(dt, O) {
    const { Q } = this; for (let k = 0; k < 2; k++) {
      const u = follow(this.up, k * 2, this.wantUp, 6.8 - k * .4, 1, dt); if (u < 1e-4) continue; const { arm: a, elbow: e } = this.arms[k], d = this.hang[k], f = k ? -1 : 1; // from where the arm hangs over (side, front) to nearly straight up: a turn about one axis
      if (u < .02) this.lane[k] = this.over; const sx = this.lane[k][0] * f, sz = this.lane[k][1]; let x = d[1] * sz, y = d[2] * sx - d[0] * sz, z = -d[1] * sx; const l = hypot(x, y, z); quat(O, a, Q, 0); axis(Q, 0, Q, 4); for (let i = 4; i < 7; i++) Q[i] *= 1 - .8 * u; quat(Q, 4, Q, 0); about(x / l, y / l, z / l, 2.82 * u, Q, 8); mul(Q, 8, Q, 0, Q, 12); about(d[0], d[1], d[2], -f * .5 * u, Q, 16); mul(Q, 12, Q, 16, Q, 12); axis(Q, 12, O, a); for (let i = 0; i < 3; i++) O[e + i] += u * (-.75 * O[e + i] - .19 * this.crook[k][i]); /* stretched further than when it hangs, or the hands would meet over the head */
    }
  }
  /** From 30 degrees on collar bone and shoulder take a fifth of an arm's lift, 24 degrees at most, and the arm keeps its direction in the room. Some movements bring collar bones of their own: these get what is missing. The shoulder blade turns further, by three tenths: that is in the shape of the raised arm (tools/bake_arms.py). */
  _girdle(O) {
    const { Q } = this; for (let k = 0; k < 2; k++) {
      const { shoulder: s, arm: a } = this.arms[k], d = this.upper[k], f = k ? -1 : 1; quat(O, s, Q, 8); quat(O, a, Q, 12); mul(Q, 8, Q, 12, Q, 0); rot(Q, 0, d[0], d[1], d[2], Q, 4); const up = min(max(0, acos(clamp(-Q[5], -1, 1)) - .5236) / 5, .42) - f * O[s + 2]; if (up <= 0) continue; const fw = max(0, Q[6]);
      O[s + 1] += -f * up * .5 * fw; O[s + 2] += f * up; quat(O, s, Q, 8); inv(Q, 8, Q, 8); mul(Q, 8, Q, 0, Q, 12); axis(Q, 12, O, a);
    }
  }
  /** Neck and head: the trunk's own swinging is taken back, and of what the movement turns the head away from straight ahead a share k is left. Gives the way she then faces. */
  face(k) {
    const { Q, out: O, at: A, nh } = this; about(0, 1, 0, this.yaw, Q, 0); quat(O, A.hips, Q, 4); mul(Q, 0, Q, 4, Q, 8); for (const n of BACK) { quat(O, A[n], Q, 4); mul(Q, 8, Q, 4, Q, 8); } // the chest
    quat(nh, 0, Q, 12); mul(Q, 8, Q, 12, Q, 16); quat(nh, 3, Q, 12); mul(Q, 16, Q, 12, Q, 16); about(0, 1, 0, -this.yaw, Q, 4); mul(Q, 4, Q, 16, Q, 16); axis(Q, 16, Q, 20); for (let i = 20; i < 23; i++) Q[i] *= k; quat(Q, 20, Q, 16); rot(Q, 16, 0, 0, 1, Q, 20); const yaw = Math.atan2(Q[20], Q[22]);
    mul(Q, 0, Q, 16, Q, 16); inv(Q, 8, Q, 8); mul(Q, 8, Q, 16, Q, 16); axis(Q, 16, Q, 20); for (let i = 0; i < 3; i++) O[A.neck + i] = Q[20 + i] * .45; quat(O, A.neck, Q, 4); inv(Q, 4, Q, 4); mul(Q, 4, Q, 16, Q, 12); axis(Q, 12, O, A.head); return this.yaw + yaw;
  }
}
const BACK = ['spine_1', 'spine_2', 'spine_3'], HOME = [0];
const OVER = { arms_up: [.82, .57], arms_out: [.97, .24] };   // which way arms go up over the head: how much to the side and to the front
/** Whether a moment lies in one of the stretches [from, to], which may run over the seam of a loop. */
const on = (L, u) => { if (L) for (const [a, b] of L) if (a <= b ? u >= a && u <= b : u >= a || u <= b) return true; return false; };
/** The next moment at which heel or ball come down. */
const next = (h, b, u) => { let m = 9; for (const L of [h, b]) for (const [a] of L) { const x = a > u ? a : a + 1; if (x < m) m = x; } return m; };
/** The same looking back: the last moment at which heel or ball still stood. */
const before = (h, b, u) => { let m = -9; for (const L of [h, b]) for (const [, e] of L) { const x = e < u ? e : e - 1; if (x > m) m = x; } return m; };
