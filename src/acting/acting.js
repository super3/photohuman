// Moves the face, eyes, head and breath each frame: feeling + performance or speech or copied video + idle life + muscle sliders + head motions.
import { DEG, clamp, smooth, ident, mul, rotAbout, xform } from '../core/math.js';
import { Face, weights } from './face.js';
import { FEELINGS, zone } from './feelings.js';
import { Blink, Gaze, Breath, Micro, Posture, aim, drift, spring, rand } from './idle.js';
import { CLIPS, Clip } from './clips.js';
import { MOTIONS } from './motions.js';
import { Body, both } from './body.js';
import { Feet } from './feet.js';
import { Talk, VOICES, OLD, suits } from './talk.js';
import { FaceVideo } from './video.js';

/** Sliders under "Muscles": label -> face controls at full strength. Two-way sliders have a second set for negative values. */
export const MUSCLES = [
  ['jaw', 'Jaw', { jaw_drop: 1 }], ['smile', 'Smile', { lip_corner_puller: 1, cheek_raiser: .55, lid_tightener: .12 }], ['pucker', 'Pucker', { lip_pucker: 1 }], ['browsUp', 'Brows up', { inner_brow_raiser: 1, outer_brow_raiser: 1 }], ['browsDown', 'Brows down', { brow_lowerer: 1.05 }], ['worry', 'Inner brows up', { inner_brow_raiser: 1, brow_lowerer: .25 }],
  ['blink', 'Blink', { eyes_closed: 1 }], ['wide', 'Eyes wide', { upper_lid_raiser: 1 }], ['squint', 'Squint', { lid_tightener: 1, cheek_raiser: .7 }], ['sneer', 'Sneer', { nose_wrinkler: 1, upper_lip_raiser: .35 }], ['upperLip', 'Upper lip', { upper_lip_raiser: 1 }], ['lowerLip', 'Lower lip', { lower_lip_depressor: 1 }],
  ['frown', 'Corners down', { lip_corner_depressor: 1 }], ['stretch', 'Stretch', { lip_stretcher: 1 }], ['puff', 'Cheek puff', { cheek_puff: 1 }], ['suck', 'Cheeks in', { cheek_suck: 1 }], ['press', 'Lips press', { lip_pressor: 1, lip_tightener: .35 }], ['rollIn', 'Lips in', { lip_suck: 1 }], ['funnel', 'Funnel', { lip_funneler: 1 }], ['chin', 'Chin up', { chin_raiser_b: 1, chin_raiser_t: .95 }],
  ['mouthSide', 'Mouth to side', { mouth_left: 1 }, { mouth_right: 1 }], ['jawSide', 'Jaw to side', { jaw_sideways_left: 1 }, { jaw_sideways_right: 1 }], ['jawForward', 'Jaw forward', { jaw_thrust: 1 }], ['tongue', 'Tongue out', { tongue_out: 1, jaw_drop: .3, lower_lip_depressor: .12 }], ['tongueUp', 'Tongue up', { tongue_up: 1, tongue_out: .25, jaw_drop: .32, lower_lip_depressor: .1 }, { tongue_down: .5, tongue_out: 1, jaw_drop: .3, lower_lip_depressor: .1 }], ['tongueSide', 'Tongue to side', { tongue_left: .5, tongue_out: .9, jaw_drop: .26, lower_lip_depressor: .1 }, { tongue_right: .5, tongue_out: .9, jaw_drop: .26, lower_lip_depressor: .1 }],
];
const UPDOWN = [30 * DEG, 25 * DEG, 34 * DEG];                        // eye turn that makes eyes_look_down / up / sideways reach 1
const LIDS = [1.35, .3];                                                // what the upper lid needs on top of eyes_look_up and eyes_look_down (at UPDOWN) to stay where it is on the iris
const KAPPA = 3 * DEG;                                                  // people see with a spot beside the middle of the retina, so the pupils of somebody who looks at you point a little outwards (about 5 degrees each); aimed straight at the viewer they look cross-eyed
const LEVEL = 3.2 * DEG, HOLD = [-3 * DEG, 6 * DEG]; // `pitch` of a photo that looks like the view the app opens with (camera 1.5 degrees above the eyes, which the head follows a little; the pitch is counted from the middle of all points, 2.4 lower), and how far up and down a photo may bow the head: beyond that it was the camera that stood high or low
const EYE = .2, UPMAX = 15.5 * DEG, OUT = [60 * DEG, 48 * DEG], BACK = [54 * DEG, 42 * DEG]; // share of a look up or down the eyes keep (radians), how far they turn up, and where the person gives up following the viewer and starts again [sideways, up or down]
const soft = (x, m) => Math.abs(x) < m * .7 ? x : Math.sign(x) * m * (.7 + .3 * Math.tanh((Math.abs(x) / m - .7) / .3));
const turn = (y, p) => { const a = y / 2, b = p / 2, w = Math.cos(a) * Math.cos(b), x = Math.cos(a) * Math.sin(b), Y = Math.sin(a) * Math.cos(b), z = -Math.sin(a) * Math.sin(b), s = Math.hypot(x, Y, z), k = s < 1e-6 ? 2 : 2 * Math.atan2(s, w) / s; return [x * k, Y * k, z * k]; }; // yaw after pitch, as axis-angle

const LIMB = /_(hand|leg|knee|foot|toe_base)$/; // joints that only a movement turns: nothing of the acting is under it
export class Acting {
  constructor(engine) {
    this.engine = engine; const H = this.h = engine.human; this.face = new Face(H); this.X = H.exprIndex; this.set = s => weights(H, s); const Z = this.zones = H.meta.expressions.map(zone);
    engine.addDefaults({ acting: { alive: true, feeling: 'Neutral', strength: 1, voice: VOICES[0].id, gaze: 'viewer', muscles: Object.fromEntries(MUSCLES.map(m => [m[0], 0])) } });
    this.feel = Object.fromEntries(Object.entries(FEELINGS).map(([k, f]) => [k, { ...f, e: this.set(f.face) }])); this.muscle = MUSCLES.map(([k, , a, b]) => [k, this.set(a), b && this.set(b)]);
    this.fs = Array.from({ length: 68 }, () => ({ x: 0, v: 0 })); const Wz = { brow: 13, lid: 14, cheek: 10, mouth: 10.5, tongue: 14 }; this.fw = Z.map(z => Wz[z]); // springs that carry the face from one feeling to the next
    this.fh = Array.from({ length: 6 }, () => ({ x: 0, v: 0 })); this.ms = Array.from({ length: 3 }, () => ({ x: 0, v: 0 })); this.hs = Array.from({ length: 3 }, () => ({ x: 0, v: 0 }));
    // how much of a feeling's mouth survives while the person talks
    const keep = { lip_corner_puller: .5, cheek_raiser: .85, lip_corner_depressor: .55, jaw_drop: .1, upper_lip_raiser: .3, lower_lip_depressor: .25, dimpler: .4, nose_wrinkler: .8, lip_stretcher: .5, mouth: .5, lip_pressor: 0, lip_tightener: .1, chin_raiser: .15 }; this.talkKeep = H.meta.expressions.map((n, i) => Z[i] === 'brow' || Z[i] === 'lid' ? 1 : (Object.entries(keep).find(([k]) => n.startsWith(k)) || [0, 0])[1]);
    this.warm = this.set({ lip_corner_puller_l: .2, lip_corner_puller_r: .16, cheek_raiser: .2, lid_tightener: .1, outer_brow_raiser: .1, inner_brow_raiser: .06 }); this.w = new Float32Array(68); this.blinker = new Blink(); this.gazer = new Gaze(); this.breath = new Breath(); this.micro = new Micro(this.set); this.posture = new Posture(); this.body = new Body(); this.feet = new Feet(H); this.gazer.onBig = a => { if (this.life > .5) this.blinker.ask(a > 18 ? .6 : .3); };
    this.clipOut = { e: new Float32Array(68), h: [0, 0, 0], lean: 0, sh: 0, laugh: 0, gaze: null, blink: 0 }; this.clips = Object.fromEntries(Object.entries(CLIPS).map(([k, d]) => [k, new Clip(H, d)])); this.clip = null; this.clipW = 0; this.moves = []; this.J = Array.from({ length: 6 }, ident); this.L = ident();
    this.t = 0; this.life = 1; this.laughT = this.glow = this.hush = 0; this.off = false; this.paused = false; this.holds = new Set(); this.run = 0; this.flipSide = 1; this.playing = null; this.mg = [0, 0]; this.base = null; /* a movement that carries all this: see src/motion.js and update() */ this.share = 1; this.way = 0; this.follow = [{ x: 0, v: 0 }, { x: 0, v: 0 }]; this.gone = false; this.still = .35; this.far = 2.2; this.mus = {}; this.mix = null;
    this._status = { state: 'idle', text: '', progress: null, busy: false, error: null };
    this.talk = new Talk(this); this.video = new FaceVideo(this);
    this.voices = VOICES; this.performances = [{ id: 'speech', label: 'Speech' }, { id: 'feelings', label: 'Feelings' }, { id: 'range', label: 'Whole range' }]; this.motions = Object.entries(MOTIONS).map(([id, m]) => ({ id, label: m.label }));
    const C = (group, o) => ({ tab: 'Acting', group, ...o }), opt = a => a.map(([value, label]) => ({ value, label }));
    this.controls = [
      C('Say something', { key: 'acting.voice', label: 'Voice', name: 'Voice', type: 'choice', cols: 4, options: VOICES.map(v => ({ value: v.id, label: v.label, hint: v.hint })), renamed: OLD }),
      C('Performances', { label: '', name: 'Performances', type: 'choice', cols: 2, options: [...this.performances.map(p => ({ value: p.id, label: p.label })), { value: 'stop', label: 'Stop' }], get: () => this.playing, set: v => { v === 'stop' ? this.stop() : this.play(v); } }),
      C('Feeling', { key: 'acting.feeling', label: '', name: 'Feeling', type: 'choice', cols: 2, options: opt(Object.keys(FEELINGS).map(k => [k, k])) }), C('Feeling', { key: 'acting.strength', label: 'Strength', type: 'range', min: 0, max: 1.5, step: .01 }),
      C('Feeling', { key: 'acting.gaze', label: 'Eyes', type: 'choice', cols: 3, options: opt([['viewer', 'At you'], ['around', 'Around'], ['ahead', 'Ahead']]) }), C('Feeling', { key: 'acting.alive', label: 'Alive', type: 'toggle', hint: 'Breathing, blinking and small movements' }),
      ...MUSCLES.map(([k, label, , two]) => C('Face muscles', { key: 'acting.muscles.' + k, label, type: 'range', min: two ? -1 : 0, max: 1, step: .01 })),
    ];
  }
  // ---- what the page can ask for ----
  get status() { return this._status; }
  get busy() { return this._status.busy; }
  /** For engine.settled(): the face can always be drawn, nothing here is built in the background. */
  ready() { return Promise.resolve(); }
  report(p) { this._status = { ...this._status, busy: false, progress: null, error: null, ...p }; }
  /** Speaks a text. Resolves when the person has finished (or was stopped). */
  say(text, { voice } = {}) { this._quit(); return this.talk.say(text, voice || this.engine.params.acting.voice); }
  /** Gets the voice ready while somebody is still typing. */
  fetchVoice(voice) { this.talk.warm(voice || this.engine.params.acting.voice); }
  /** 'speech' | 'feelings' | 'range' | 'stop' (labels work too). */
  play(name) {
    const k = String(name).toLowerCase(), id = /range/.test(k) ? 'range' : /feel/.test(k) ? 'feelings' : /speech|talk/.test(k) ? 'speech' : null; this._quit(); if (!id) return this.stop(); this.playing = id; const run = this.run;
    if (id === 'speech') return this.talk.monologue(this.engine.params.acting.voice).catch(e => { console.warn(e); this.report({ state: 'error', error: 'speech', text: 'The recorded speech could not be loaded.' }); }).finally(() => { if (this.run === run) this.playing = null; });
    const c = this.clip = this.clips[id], C = this.clipOut; c.done = -1; this.clipT = 0; this.mix = this.clipW > 0 ? { ...C, e: C.e.slice(), h: C.h.slice(), k: 1 } : null; /* flow on from the pose of the last one */ this.report({ state: 'playing', text: '' }); return new Promise(r => { this.clipEnd = r; });
  }
  motion(name) { const k = String(name).toLowerCase(), id = /shake|no\b/.test(k) ? 'shake' : /nod|yes/.test(k) ? 'nod' : /flip|hair|toss/.test(k) ? 'flip' : /twist/.test(k) ? 'twist' : /raise|arm|stretch/.test(k) ? 'raise' : null; if (!id) return; this.flipSide = -this.flipSide; for (const m of this.moves) if (m.t > .25 || m.id === id) m.end = true; this.moves.push({ id, m: MOTIONS[id], t: 0, k: 1, s: this.flipSide, e: this.set(MOTIONS[id].face || {}) }); }
  useVideo(file) { this._quit(); this.playing = 'video'; const run = this.run; return this.video.use(file).finally(() => { if (this.run === run) this.playing = null; }); }
  /** Ends whatever is played. run: which one is on; an earlier one that ends late must not clear what the next has set. */
  _quit() { this.run++; this.playing = null; this.talk.stop(); this.video.stop(); if (this.clip) { this.clip = null; this.clipEnd?.(); this.clipEnd = null; } }
  stop() { this._quit(); this.playing = null; this.report({ state: 'idle', text: '' }); }
  /** A new person gets a fitting voice, unless the visitor has chosen one, and does not go on with what the last one was saying. */
  // Everybody holds the head a little differently. In a photo of somebody made from one (`pitch`, degrees the head looks down past the camera) it is bowed by as much as it takes to look the same in the view the app opens with: from further below, the jaw looks wider and heavier and the forehead lower.
  setPerson(p) { if (!p || p.id === this.who?.id) return; if (this.who && this.playing !== 'video' && /^(loading|speaking)$/.test(this._status.state)) this.stop(); this.who = p; this.bow = p.pitch == null ? 0 : clamp(p.pitch * DEG - LEVEL, ...HOLD); this.feet.stand(); this.blinker.wake(); this.fitVoice(); }
  /** Also called each frame: the voice of somebody from a photo follows the body's figure setting. */
  fitVoice() { const a = this.engine.params.acting, v = suits(this.who, this.h.sliders.body.figure || 0); if (v === this.given) return; if (a.voice !== (this.given || VOICES[0].id)) this.chosen = a.voice; /* by the visitor: it stays, even if it is the usual one of somebody in between */ if (a.voice !== this.chosen) { a.voice = v; this.chosen = null; } this.given = v; }
  /** Holds still, sound included, while a photo is rendered or the page is hidden. why: goes on when the last reason has gone. */
  pause(on = true, why = 'photo') {
    this.holds[on ? 'add' : 'delete'](why); on = this.holds.size > 0; if (on === this.paused) return;
    if (on && !this.off) { this.awake = true; this.update(this.engine, 0); this.awake = false; this.feet.land(); } /* never caught in the middle of a blink or a step */ this.paused = on; this.talk.pause(on); this.video.pause(on);
  }

  update(engine, dt) {
    if (this.off || this.paused) return; dt = clamp(dt, 0, .12); this.t += dt; this.fitVoice(); const P = engine.params.acting, H = this.h, X = this.X, t = this.t, w = this.w, G = this.gazer, d1st = this.begun ? dt : 9; w.fill(0); this.begun = true; // the first picture starts settled
    this.life += ((P.alive ? 1 : 0) - this.life) * (1 - Math.exp(-dt * 5)); const life = this.life < .002 ? 0 : this.life;
    const talk = this.talk.update(dt), vid = this.video.update(dt); const tw = talk.w, vw = vid.w;
    // --- performance clip
    const C = this.clipOut; if (this.clip) { this.clipT += dt; this.clip.sample(this.clipT, C); const Q = this.mix; if (Q) { if ((Q.k -= dt / .32) <= 0) this.mix = null; else { const k = smooth(0, 1, Q.k); for (let s = 0; s < 68; s++) C.e[s] += (Q.e[s] - C.e[s]) * k; for (let i = 0; i < 3; i++) C.h[i] += (Q.h[i] - C.h[i]) * k; for (const n of ['lean', 'sh', 'laugh']) C[n] += (Q[n] - C[n]) * k; } } if (C.blink) this.blinker.go(1, C.blink); if (this.clipT > this.clip.len) { this.clip = null; this.playing = null; this.clipEnd?.(); this.clipEnd = null; this.report({ state: 'idle', text: '' }); } }
    this.clipW = clamp(this.clipW + (this.clip ? dt / .3 : -dt / .45)); if (this.clip) this.still += (this.clip.def.still - this.still) * (1 - Math.exp(-dt * 9)); const cw = smooth(0, 1, this.clipW), still = cw * this.still; if (this.clipW && !this.clip) { C.gaze = null; }
    // --- feeling, carried by springs so any change flows
    const F = this.feel[P.feeling] || this.feel.Neutral, S = clamp(+P.strength || 0, 0, 1.5), alone = (1 - cw) * (1 - vw); const pulse = life * F.e.length ? 1 + life * .07 * drift(t, .33, 5) : 1;
    this.hush = tw > .3 ? 1 : Math.max(0, this.hush - dt / 2.5); const quiet = F.laugh ? Math.max(tw, smooth(0, .5, this.hush)) : tw; // somebody who laughs does not burst out right after the last word
    for (let s = 0; s < 68; s++) { const f = this.fs[s]; spring(f, F.e[s] * S * pulse * (F.calm ? life : 1), this.fw[s], 1, d1st); w[s] = f.x * alone * (1 - quiet * (1 - this.talkKeep[s])); }
    const fh = this.fh, aim6 = [F.head[0], F.head[1], F.head[2], F.lean || 0, F.sh || 0, (F.laugh || 0) * smooth(.15, .7, S)]; for (let i = 0; i < 6; i++) spring(fh[i], aim6[i] * (i < 5 ? S > 1 ? 1 + (S - 1) * .4 : S : 1), i < 3 ? 6.5 : 6, 1, d1st);
    let nod = fh[0].x * alone, yaw = fh[1].x * alone, roll = fh[2].x * alone, lean = fh[3].x * alone, sh = fh[4].x * alone, laugh = fh[5].x * alone * (1 - quiet) * (life > 0 ? 1 : 0);
    if (cw > 0) { for (let s = 0; s < 68; s++) w[s] += C.e[s] * cw; nod += C.h[0] * cw; yaw += C.h[1] * cw; roll += C.h[2] * cw; lean += C.lean * cw; sh += C.sh * cw; laugh += C.laugh * cw; }
    // --- laughter: bouts of quick chest pulses
    if (laugh > .05) { const L = this; L.laughT += dt; if (!L.bout || L.laughT > L.bout.d + L.bout.gap) { L.laughT = 0; L.bout = { d: rand(1.1, 2), gap: rand(.5, 1.5), f: rand(4.3, 5) }; } const b = L.bout, lt = L.laughT, env = smooth(0, .12, lt) * (1 - smooth(b.d * .5, b.d, lt)) * laugh, p = env * (.5 - .5 * Math.cos(2 * Math.PI * b.f * lt)), rest = laugh * (1 - env); lean += .016 * p; sh += .55 * p; nod += -.035 * env + .02 * p; w[X.jaw_drop] += .1 * p - .16 * rest * w[X.jaw_drop]; for (const n of ['eyes_closed_l', 'eyes_closed_r']) w[X[n]] += .1 * env; w[X.lip_stretcher_l] += .05 * p; w[X.lip_stretcher_r] += .05 * p; }
    // --- speech
    let seal = 0; if (tw > 0) { for (let s = 0; s < 68; s++) w[s] += talk.e[s] * tw; seal = talk.seal * tw; nod += talk.head[0] * tw; yaw += talk.head[1] * tw; roll += talk.head[2] * tw; lean += talk.lean * tw; if (talk.blink && life > .5) this.blinker.ask(); }
    const calmFace = P.feeling === 'Neutral' ? 1 : Math.max(0, 1 - S), kind = tw; this.glow = Math.max(kind, this.glow * Math.exp(-dt / 4)); if (this.glow > .002) { const k = this.glow * calmFace * alone; for (let s = 0; s < 68; s++) w[s] += this.warm[s] * k; } // people look a little friendlier when they speak to someone, and it fades slowly afterwards
    // --- idle life
    const Z = this.base, on = Z ? Z.weight : 0, calm = life * (1 - still) * (1 - vw); this.breath.speech = tw > .5 ? talk.breath : null; const br = life * (this.breath.update(dt, (F.breath || 1) * (1 + .5 * laugh)) - .3) * (1 - .5 * vw);
    if (life) { this.micro.update(dt, calm * (1 - tw) * (P.feeling === 'Neutral' || !S ? 1 : .4), w); const m = this.micro.head; nod += m[0]; yaw += m[1]; roll += m[2];
      const k = calm * (tw > .5 ? .8 : 1), po = this.posture.update(dt, true); nod += k * (po[0] + .013 * drift(t, .27, 1)); yaw += k * (po[1] * (1 - .5 * tw) + .018 * drift(t, .21, 2)); roll += k * (po[2] * (1 - .5 * tw) + .012 * drift(t, .17, 3)); const q = calm * .055, a = (n, f, i, m = 1) => { w[X[n]] += q * m * Math.max(0, .25 + drift(t, f, i)); };
      a('inner_brow_raiser_l', .31, 11); a('inner_brow_raiser_r', .29, 12); a('outer_brow_raiser_l', .23, 13); a('outer_brow_raiser_r', .27, 14); a('brow_lowerer_l', .21, 15); a('brow_lowerer_r', .19, 16); a('lid_tightener_l', .37, 17); a('lid_tightener_r', .35, 18); a('lip_corner_puller_l', .16, 19); a('lip_corner_puller_r', .18, 20); a('lip_pressor_l', .22, 21, .7 * (1 - tw)); a('lip_pressor_r', .24, 22, .7 * (1 - tw)); a('dimpler_l', .13, 23, .6); a('cheek_raiser_l', .2, 24, .5); a('cheek_raiser_r', .22, 25, .5); }
    // --- requested head motions
    let mt = [0, 0, 0], mw = 19, mz = .8, ml = 0, mlid = 0; for (const m of this.moves) { m.t += dt; if (m.end) m.k = Math.max(0, m.k - dt / .25); /* another one has taken over */ const v = m.m.at(m.t, m.s), k = smooth(0, 1, m.k); for (let i = 0; i < 3; i++) mt[i] += v[i] * k; mw = m.m.w; mz = m.m.z; ml = Math.max(ml, m.m.lean * k); mlid = Math.max(mlid, (m.m.lids?.(m.t) || 0) * k); const e = k * smooth(0, .25, m.t) * (1 - smooth(m.m.d - .5, m.m.d, m.t)); for (let s = 0; s < 68; s++) w[s] += m.e[s] * e * (1 - tw * (1 - this.talkKeep[s])); } this.moves = this.moves.filter(m => m.t < m.m.d && m.k > 0); this.mLean = (this.mLean || 0) + (ml - (this.mLean || 0)) * (1 - Math.exp(-dt * (ml ? 12 : 3)));
    for (let i = 0; i < 3; i++) spring(this.ms[i], mt[i], mw, mz, dt); const M = this.ms.map(s => s.x), B = this.body.update(dt, this.moves, Z ? calm * (1 - on) : calm, H.cloth?.stiff, engine.ground?.stand);
    // --- copied from a video
    if (vw > 0) { for (let s = 0; s < 68; s++) w[s] = w[s] * (1 - vw) + vid.e[s] * vw; nod = nod * (1 - vw) + vid.head[0] * vw; yaw = yaw * (1 - vw) + vid.head[1] * vw; roll = roll * (1 - vw) + vid.head[2] * vw; }
    // --- muscles are added on top
    for (const [k, a, b] of this.muscle) { const v = this.mus[k] = (this.mus[k] || 0) + ((+P.muscles[k] || 0) - (this.mus[k] || 0)) * (1 - Math.exp(-d1st * 24)); if (Math.abs(v) < 1e-4) continue; const e = v > 0 || !b ? a : b, m = Math.abs(v); for (let s = 0; s < 68; s++) w[s] += e[s] * m; }
    // --- body and head
    const eyeMid = [0, 1, 2].map(i => (H.eyes[0][i] + H.eyes[1][i]) / 2), cam = engine.eyePos && !engine.photo ? engine.eyePos : engine.camPos(); let mode = P.gaze, front = B.frame, ahead = B.yaw, swing = B.swing;
    if (Z) { const want = mode === 'viewer' && !this.gone ? .4 : 1; this.share += (want - this.share) * (1 - Math.exp(-dt * 4)); const y = Z.turn(this.share); swing += y - this.way - 2 * Math.PI * Math.round((y - this.way) / (2 * Math.PI)); this.way = y; ahead += y; const c = Math.cos(ahead), q = Math.sin(ahead); front = [c, 0, -q, 0, 0, 1, 0, 0, q, 0, c, 0, 0, 0, 0, 1]; } else this.way = 0; // whoever walks somewhere has another front
    const toCam = aim(front, xform(this.J[5], eyeMid), cam); // as seen from the chest
    if (mode === 'viewer' && !this.gone && swing) { G.carry(swing); this.follow[0].x -= .75 * swing; } /* trunk turns, eyes and head stay on the viewer */ const lim = this.gone ? BACK : OUT; this.gone = Math.abs(toCam[0]) > lim[0] || Math.abs(toCam[1]) > lim[1]; if (this.gone && mode === 'viewer') mode = 'ahead'; const base = mode === 'viewer' ? toCam : [0, 0]; // out of comfortable reach: one glance and they look ahead instead
    G.dist = Math.hypot(cam[0], cam[1] - eyeMid[1], cam[2] - eyeMid[2]); const past = (x, d) => Math.sign(x) * Math.max(0, Math.abs(x) - d); // the head does most of the turning, so the eyes stay near their middle
    const fy = spring(this.follow[0], soft(past(base[0], .03) * .75, .55) + (G.away ? .22 * G.off[0] : 0), 5, 1, d1st), fp = spring(this.follow[1], base[1] - EYE * Math.tanh(.55 * base[1] / EYE) + (G.away ? .15 * G.off[1] : 0), 5, 1, d1st); const fol = (1 - still * .8) * (1 - vw);
    nod = soft(nod + fp * fol + M[0] + (this.bow || 0) * (1 - vw), .62); yaw = soft(yaw + fy * fol + M[1], 1.05); roll = soft(roll + M[2], .55);
    const hs = this.hs; for (let i = 0; i < 3; i++) hs[i] = [nod, yaw, roll][i]; const lk = this.mLean, p = H.pose, I = H.jointIndex, put = (j, x, y, z) => { const o = I[j] * 3; p[o] = x; p[o + 1] = y; p[o + 2] = z; }, bodySway = Z ? calm * (1 - on) : calm;
    const fist = Z?.fist || 0; H.fingers[0] = fist + .15 * calm * drift(t, .13, 71); H.fingers[1] = fist + .15 * calm * drift(t, .11, 72);
    const twist = B.get('twist'), tw3 = twist * 2 / 9, bow = B.get('bow'), side = B.get('side'); put('hips', .0035 * bodySway * drift(t, .11, 41) + bow * .45, .006 * bodySway * drift(t, .07, 42) + twist / 3, -side); // the pelvis takes a third of a turn and nearly half of a bow
    put('spine_1', lean * .3 + bow * .2, tw3, side * .9 + .003 * bodySway * drift(t, .09, 43)); put('spine_2', lean * .35 + bow * .2 - .008 * br + M[0] * lk * .3, tw3 + M[1] * lk * .2, side * .5); put('spine_3', lean * .35 + bow * .15 - .012 * br + M[0] * lk * .5, tw3 + yaw * .07 + M[1] * lk * .35, M[2] * lk * .3);
    put('neck', nod * .42 + .011 * br - lean * .45 - bow * .5, yaw * .4, roll * .42 - side * .3); put('head', nod * .58 + .009 * br - lean * .4 - bow * .4, yaw * .53, roll * .58);
    const sr = sh * .055 + .017 * br, d1 = .004 * calm * drift(t, .12, 51), d2 = .004 * calm * drift(t, .1, 52); put('left_shoulder', 0, sh * .02, sr + d1 + B.get('liftL')); put('right_shoulder', 0, -sh * .02, -sr + d2 - B.get('liftR')); const hang = -.85 * Math.max(0, bow); /* over a bow the arms go on hanging down */ put('left_arm', ...B.arm(1, [.004 * bodySway * drift(t, .1, 53) + hang, 0, -sr * .8])); put('right_arm', ...B.arm(-1, [.004 * bodySway * drift(t, .09, 54) + hang, 0, sr * .8])); put('left_elbow', -B.get('bendL'), 0, 0); put('right_elbow', -B.get('bendR'), 0, 0);
    const Q = this.feet; H.root[0] = .0022 * bodySway * drift(t, .08, 61) + B.get('shift') + Q.lean[0]; H.root[1] = 0; H.root[2] = .002 * bodySway * drift(t, .07, 62) + lean * .01 - .12 * bow + Q.lean[1]; const up = () => B.get('rise') - Q.drop(dt); if (Z) this._carried(Z, up); H.keep(); /* what is held from outside comes last */ if (!Z && !H.held.has('root')) H.root[1] = up(); // hips go back when the trunk goes forwards, and ride on the leg that carries
    // --- eyes: solve in the head's frame, so they stay on target while the head moves
    const J = this.J, N = H.meta.parents; for (let j = 0; j < 6; j++) { rotAbout(p.subarray(j * 3, j * 3 + 3), H.joints.subarray(j * 3, j * 3 + 3), this.L); if (N[j] < 0) { J[j].set(this.L); J[j][12] += H.root[0]; J[j][13] += H.root[1]; J[j][14] += H.root[2]; } else mul(J[N[j]], this.L, J[j]); }
    const off = (k, w = 0) => { for (const [j, m] of [[0, .4], [3, .35], [5, .25]]) { const q = H.joints.subarray(j * 3, j * 3 + 3), W = J[j]; w += m * (W[k] * q[0] + W[4 + k] * q[1] + W[8 + k] * q[2] + W[12 + k] - q[k]); } return w; }; const [lx, lz] = H.held.has('root') ? [0, 0] : Z ? [Math.cos(Z.yaw) * Q.lean[0] + Math.sin(Z.yaw) * Q.lean[1], Math.cos(Z.yaw) * Q.lean[1] - Math.sin(Z.yaw) * Q.lean[0]] /* turned with the body, see _carried() */ : Q.lean; Q.update(dt, { x: off(0) - lx, z: off(2) - lz, yaw: Math.atan2(J[0][8], J[0][10]) }); // about where the weight of the body is, without the lean that goes with a step, or each step would ask for the next for ever; the legs are bent in human.update()
    const hm = J[5], Y = front, fwd = [Math.atan2(hm[8] * Y[0] + hm[10] * Y[2], hm[8] * Y[8] + hm[10] * Y[10]), -Math.asin(clamp(hm[9], -1, 1))]; if (mode === 'viewer') { const now = aim(Y, xform(hm, eyeMid), cam); G.carry(base[0] - now[0], base[1] - now[1]); base[0] = now[0]; base[1] = now[1]; } /* the head has moved the eyes along: made good at once, as the inner ear does */ let gb = base; if (C.gaze && this.clip) gb = [fwd[0] + C.gaze[0], fwd[1] + C.gaze[1]]; else if (mode !== 'viewer') gb = [fwd[0] * .7, fwd[1] * .4]; const lk2 = F.look; if (lk2 && !this.clip) gb = [gb[0] + lk2[0] * S * alone, gb[1] + lk2[1] * S * alone];
    if (talk.look && tw > .5) { G.look(talk.look[0], talk.look[1], talk.look[2]); talk.look = null; } const dir = G.update(dt, gb, mode, life > .5 && vw < .5 && !(this.clip && C.gaze), tw > .5);
    const mid = xform(hm, eyeMid), dist = this.far += ((mode === 'viewer' && !G.away ? clamp(Math.hypot(cam[0] - mid[0], cam[1] - mid[1], cam[2] - mid[2]), .35, 4) : 2.2) - this.far) * (1 - Math.exp(-d1st * 16)), ch = Math.cos(dir[1]); const dy = dir[0] + ahead, tgt = [mid[0] + dist * Math.sin(dy) * ch, mid[1] - dist * Math.sin(dir[1]), mid[2] + dist * Math.cos(dy) * ch];
    const bl = this.blinker.update(dt, (F.blink ?? 1) * (tw > .5 ? 1.1 : 1) * (1 - still), life > .5 && vw < .5), lively = life * (1 - vw), shut = this.awake ? [0, 0] : [Math.max(bl[0], mlid), Math.max(bl[1], mlid)];
    for (let e = 0; e < 2; e++) {
      let [y, d] = aim(hm, xform(hm, H.eyes[e]), tgt); if (vw > 0) { y = y * (1 - vw) + vid.eye[e][0] * vw; d = d * (1 - vw) + vid.eye[e][1] * vw; } y = soft(y + (e ? -1 : 1) * KAPPA * (1 - vw), 36 * DEG); d = soft(d, d < 0 ? UPMAX : 36 * DEG); // to their left, down
      const dn = d + .045 * shut[e]; const r = turn(y - (e ? -1 : 1) * .02 * shut[e], dn), o = (6 + e) * 3; p[o] = r[0]; p[o + 1] = r[1]; p[o + 2] = r[2]; const s = e; w[X.eyes_look_down_l + s] += Math.max(0, d) / UPDOWN[0]; w[X.eyes_look_up_l + s] += Math.max(0, -d) / UPDOWN[1]; w[X.upper_lid_raiser_l + s] += LIDS[0] * Math.max(0, -d) / UPDOWN[1] + lively * this.face.wake[e]; w[X.lid_tightener_l + s] += .2 * Math.max(0, -d) / UPDOWN[1]; w[X.eyes_closed_l + s] += LIDS[1] * Math.max(0, d) / UPDOWN[0]; /* the lids travel with the iris */ w[X.eyes_look_left_l + s] += Math.max(0, y) / UPDOWN[2]; w[X.eyes_look_right_l + s] += Math.max(0, -y) / UPDOWN[2];
      const b = shut[e]; w[X.brow_lowerer_l + s] += .05 * b; w[X.cheek_raiser_l + s] += .1 * b; w[X.lid_tightener_l + s] += .06 * b; w[X.outer_brow_raiser_l + s] += .12 * Math.max(0, -d) / UPDOWN[1];
    }
    const rest = clamp(+engine.params.eyes?.lids || 0, -.5, .6); for (const s of [0, 1]) if (rest > 0) w[X.eyes_closed_l + s] = 1 - (1 - clamp(w[X.eyes_closed_l + s], 0, 1)) * (1 - rest); else w[X.upper_lid_raiser_l + s] -= rest * 1.5; // how low this person's lids are at rest; blinks close from there
    this.face.finish(w, shut, seal, (1 - tw) * (1 - vw)); H.expr.set(w);
  }
  /** Puts what has been worked out so far (breath, feeling, nods, gaze) on top of a movement. Z: { pose: axis times angle for each of `joints`, root: metres, yaw: her heading, weight: 0 standing by herself, 1 all the movement's }. The heading is part of the turn of the hips; the legs come from the feet. */
  _carried(Z, up) {
    const p = this.h.pose, R = this.h.root, c = Math.cos(Z.yaw), s = Math.sin(Z.yaw), [x, , z] = R; for (let i = 0; i < Z.joints.length; i++) { const o = Z.joints[i] * 3; let b = Z.pose.subarray(i * 3, i * 3 + 3); if (!o) b = both([0, Z.yaw, 0], b); const v = LIMB.test(this.h.names[o / 3]) ? b : both(b, p.subarray(o, o + 3)); p[o] = v[0]; p[o + 1] = v[1]; p[o + 2] = v[2]; }
    R[0] = c * x + s * z + Z.root[0]; R[2] = c * z - s * x + Z.root[2]; this.h.keep(); if (!this.h.held.has('root')) R[1] = Z.root[1] + (1 - Z.weight) * up(); Z.hands?.(this.h); /* last: hands on the floor need to know how high the shoulders are */
  }
}
export async function create(engine) { return engine.addModule(new Acting(engine)); }
