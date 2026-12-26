// Speaking: gets sound from the voice model (in a worker) or from the recorded monologues, plays it, and moves the mouth, head and breath in time with it.
import { clamp, smooth } from '../core/math.js';
import { compile, estimate, Mouth } from './lipsync.js';
import { spring } from './idle.js';
/** gb: British spelling-to-sound. The names are those of the voice files. */
export const VOICES = [
  { id: 'harper', label: 'Harper', hint: 'Clear, friendly American voice, female' }, { id: 'zoey', label: 'Zoey', hint: 'Lively young American voice, female' }, { id: 'delia', label: 'Delia', hint: 'Warm, grounded American voice, female' }, { id: 'maeve', label: 'Maeve', hint: 'Bright British voice, female', gb: true },
  { id: 'easton', label: 'Easton', hint: 'Lively young American voice, male' }, { id: 'preston', label: 'Preston', hint: 'Deep, steady American voice, male' }, { id: 'hugh', label: 'Hugh', hint: 'Soft British voice, male', gb: true }, { id: 'spencer', label: 'Spencer', hint: 'Slow, patient British voice, male', gb: true },
];
/** Which voice suits whom, until the visitor picks one. A person may also name one in params.acting.voice. */
const VOICE_OF = { samuel: 'hugh', ingrid: 'maeve', mei: 'harper', arjun: 'easton', rosa: 'delia', tomas: 'preston' };
/** The voices of earlier versions, as they stand in saved settings. */
export const OLD = { af_heart: 'delia', af_bella: 'harper', bf_emma: 'maeve', am_michael: 'preston', am_puck: 'easton', bm_george: 'hugh' };
export const voiceId = v => [v, Object.hasOwn(OLD, v) && OLD[v], VOICES[0].id].find(v => VOICES.some(x => x.id === v));
/** The voice of somebody the visitor has not chosen one for. For people from photos only the body that was chosen for them decides (figure: -1 feminine .. 1 masculine), never what the photo shows, a beard included; a neutral body starts with the first voice of the list. */
export function suits(p, figure) { const v = p?.params?.acting?.voice || VOICE_OF[p?.id]; return v ? voiceId(v) : figure > .35 ? 'easton' : VOICES[0].id; }
/** Letters the word lists cannot read: every script but the Latin one. */
const FOREIGN = /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u, READABLE = /[\p{Script=Latin}\d]/u;
const abort = () => Object.assign(new Error('stopped'), { name: 'AbortError' }), LEAD = .035; // the picture is this much ahead: lips move first, and a frame takes time to appear
/** One copy of the voice model: a worker if possible, otherwise on the page (the picture then stutters while it works). */
class Voice {
  /** onRest: called when the model has been let go; the next call starts it again. */
  constructor(base, vendor, onProgress, onRest) { this.n = this.busy = this.fails = 0; this.wait = new Map(); this.args = [base, vendor]; this.tell = onProgress; this.gone = onRest; }
  async _open() {
    const src = new URL('./voice.worker.js', import.meta.url).href, make = [() => new Worker(src, { type: 'module' }), () => new Worker(URL.createObjectURL(new Blob([`const q = []; onmessage = e => q.push(e); import(${JSON.stringify(src)}).then(() => q.forEach(e => self.onmessage(e)), e => setTimeout(() => { throw e; }));`], { type: 'text/javascript' })))];
    for (const f of make) { let w; try { w = f(); await new Promise((ok, no) => { let n = 12; const t = setInterval(() => { if (--n) return; clearInterval(t); no(new Error('worker does not answer')); }, 1000); /* counted, not timed: the answer may wait behind a slow picture */ w.onerror = e => { clearInterval(t); no(new Error(e.message || 'worker')); }; w.onmessage = ({ data }) => { if (data.id === 0) { clearInterval(t); ok(); } }; w.postMessage({ id: 0, op: 'init', args: this.args }); }); w.onerror = e => { for (const p of this.wait.values()) p.no(new Error(e.message || 'worker')); this.wait.clear(); }; w.onmessage = ({ data }) => { if (data.progress != null) return this.tell?.(data.progress); const p = this.wait.get(data.id); this.wait.delete(data.id); data.ok ? p?.ok(data.value) : p?.no(new Error(data.error)); }; this.w = w; return; } catch (e) { console.info('voice worker:', e.message); w?.terminate(); } }
    const { VoiceCore } = await import('./voice.core.js' + (this.fails ? '?' + this.fails : '')) /* a browser remembers an address that failed */; const c = this.here = new VoiceCore(...this.args); c.onPage = true;
  }
  async call(op, ...args) {
    this.busy++; clearTimeout(this.nap); try {
      await (this.open ||= this._open().catch(e => { this.open = null; this.fails++; throw e; })); if (this.here) return await (op !== 'load' ? this.here[op](...args) : this.here.load(this.tell).catch(e => { this.here = this.open = null; throw e; }) /* the next try starts with a worker again */); return await new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.w.postMessage({ id, op, args }); });
    } finally { if (!--this.busy) this.nap = setTimeout(() => { this.w?.terminate(); this.w = this.here = this.open = null; this.gone?.(); }, IDLE); }
  }
  /** Ends what is being made now; there is nothing to wait for. */
  stop() { this.here ? this.here.stop() : this.w?.postMessage({ op: 'stop', args: [] }); }
}
/** The model and the word lists take 190 MB: they are let go after so long (ms) without work. The browser's cache still has the files. */
const IDLE = 5 * 60e3;
/** Seconds to wait before the first of several pieces, so that the later ones arrive in time. first: length of the first, x: seconds of speech made per second. */
const lead = (L, first, x) => { let need = 0, have = first, w = 0; for (const p of L.slice(1)) { const d = p.text.length / 14.5; need += d / (x * .9); w = Math.max(w, need - have); have += d + .3; } return Math.min(4, w); };

export class Talk {
  constructor(acting) {
    this.A = acting; const E = acting.engine; this.base = new URL(E.base + 'voice/', globalThis.document?.baseURI || 'http://localhost/').href; this.vendor = new URL('../../vendor/phonon/', import.meta.url).href; this.mouth = new Mouth(acting.h);
    this.o = { w: 0, e: new Float32Array(68), seal: 0, head: [0, 0, 0], lean: 0, breath: null, blink: false, look: null }; this.segs = []; this.last = null; this.job = 0; this.pose = [0, 1, 2].map(() => ({ x: 0, v: 0 })); this.clock = 0; this.demo = {}; this.speed = 1;
  }
  /** Must run inside a click. */
  _audio() { try { const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!this.ctx && C) { this.ctx = new C({ latencyHint: 'interactive' }); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); } if (this.ctx?.state !== 'running') this.ctx?.resume?.().catch(() => {}); } catch (e) { this.ctx = null; } }
  get heard() { const c = this.ctx; return c.currentTime - clamp(c.outputLatency || c.baseLatency || 0, 0, .35); }
  /** Starts a new line; the clock follows the sound card when there is sound. */
  _begin(silent) { const id = ++this.job; this.segs = []; this.silent = silent || !this.ctx; this.held_ = false; this.clock = this.silent ? 0 : this.heard; this.end = this.clock; this.stall = 0; return id; }
  /** Silences everything. The mouth closes from where it is, see update(). */
  _drop() { if (this.segs.length && this.o.w > 0) this.last = { e: this.o.e.slice(), seal: this.o.seal, nod: this.beat || 0, k: 1 }; for (const s of this.segs) if (s.node) try { const g = s.gain.gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + .04); s.node.stop(t + .05); } catch { } this.segs = []; }
  stop() { this.job++; this.voice?.stop(); this._drop(); this.fin?.(); this.fin = null; this.cut?.(); this.cut = null; }
  /** slept: the sound that was put to sleep here. It has to wake up again even if nothing is queued yet. */
  pause(on) { if (!on) { this.slept?.resume?.()?.catch?.(() => {}); this.slept = null; } else if (this.ctx && !this.silent) { this.slept = this.ctx; this.ctx.suspend?.(); } }
  /** Queues sound (AudioBuffer or null) with its compiled track; returns when it will be over. */
  _add(buf, c, gap = 0, offset = 0) {
    const t = this.silent ? Math.max(this.clock + .5, this.end + gap) : Math.max(this.ctx.currentTime + (this.segs.length ? .06 : .42), this.end + gap), s = { t, c, end: t + c.dur, n: 0 }; if (buf && !this.silent) { s.node = this.ctx.createBufferSource(); s.node.buffer = buf; s.gain = this.ctx.createGain(); s.node.connect(s.gain).connect(this.gain); s.node.start(t + Math.max(0, -offset), Math.max(0, offset)); } this.segs.push(s); this.end = s.end; return s;
  }
  _over(id) { return new Promise(r => { const f = () => { if (this.job === id && this.segs.some(s => s.end + .15 > this.clock)) setTimeout(f, 60); else r(); }; f(); this.fin = r; }); }
  _voice() { return this.voice ||= new Voice(this.base, this.vendor, p => { this.got = p; this.loading?.(p); }, () => { this.ready = false; this.got = 0; this.warmed = null; }); }
  /** Gets the voice model and the word list ahead of time, for instance when somebody starts to type. 'load' comes first: only the call that starts the download hears how far it is. */
  warm(voice) { voice = voiceId(voice); const V = this._voice(); return this.warmed ||= (V.call('load').catch(() => {}), V.call('prepare', '', VOICES.find(v => v.id === voice).gb).catch(() => {}), V.call('warm', voice).then(() => this.ready = true, e => { console.info('voice:', e.message); this.warmed = null; })); }

  async say(text, voice) {
    voice = voiceId(voice);
    this.stop(); this._audio(); const A = this.A, id = this._begin(false), gb = VOICES.find(v => v.id === voice).gb, alive = () => { if (this.job !== id) throw abort(); }, V = this._voice(), first = !this.ready; text = String(text || '').slice(0, 2000); if (!text.trim()) return; const odd = FOREIGN.test(text), note = odd ? 'Some words were left out: these voices read English only.' : ''; if (odd && !READABLE.test(text)) { A.report({ state: 'idle', text: 'These voices read English only.' }); return; }
    const cut = new Promise((_, no) => { this.cut = () => no(abort()); }), or = p => Promise.race([p, cut]); cut.catch(() => {}); // Stop ends every wait at once
    try {
      this.loading = p => { if (this.job === id && !this.ready) A.report({ state: 'loading', busy: true, progress: p, text: !p ? 'Getting the voice ready…' : p < .94 ? `Getting the voice ready, ${Math.round(p * 100)}%` : 'Starting the voice…' }); }; if (first) this.loading(this.got || 0); /* it may be half way: the download starts with the first letter typed */ else A.report({ state: 'loading', text: 'Preparing…', busy: true });
      const ready = V.call('load'); ready.then(() => { this.ready = true; }, () => {}); let L = null; try { L = await or(V.call('prepare', text, gb)); } catch (e) { alive(); console.warn('word list:', e.message); } alive(); if (L && !L.length) { A.report({ state: 'idle', text: odd ? 'These voices read English only.' : 'There is nothing to say in that.' }); return; }
      try { await or(ready); } catch (e) { alive(); console.warn('voice:', e.message); L ||= await import('./g2p.js').then(g => [g.rough(text)], () => null); alive(); if (!L) { A.report({ state: 'error', error: 'voice', text: 'The voice could not be loaded. Check the connection and try again.' }); return; } return await this._silent(id, L); } alive(); A.report({ state: 'loading', text: 'Preparing…', busy: true });
      // pieces are made one after the other and queued as they come; none starts before all of it is there, so a slow device pauses between sentences, never inside one
      const rate = this.ctx?.sampleRate || 24000, made = []; for (const p of L) { const q = made.at(-1), next = () => { alive(); return V.call('speak', p, voice, { speed: this.speed, rate }); }; made.push(q ? q.then(next) : next()); made.at(-1).catch(() => {}); }
      for (let k = 0; k < L.length; k++) { const { wave, track, x } = await or(made[k]); alive(); if (!k) { await or(new Promise(r => setTimeout(r, 1000 * lead(L, track.dur, x)))); alive(); } let buf = null; if (!this.silent) { buf = this.ctx.createBuffer(1, wave.length, rate); buf.copyToChannel(wave, 0); } this._add(buf, compile(track), k ? /[.!?…]$/.test(L[k - 1].ps) ? .26 : .08 : 0); if (!k) A.report({ state: 'speaking', text: note }); }
      await this._over(id); if (this.job === id) A.report({ state: 'idle', text: note });
    } catch (e) { if (e.name === 'AbortError') return; if (this.job !== id) return; console.warn(e); this._drop(); A.report({ state: 'error', error: 'voice', text: 'The voice stopped unexpectedly. Try a shorter line.' }); }
    finally { if (this.job === id) { this.fin = null; this.loading = null; } }
  }
  /** No model: read it without sound, with the lips timed by rule. */
  async _silent(id, L) { this.silent = true; this.clock = 0; this.end = 0; const say = { state: 'speaking', error: 'voice', text: 'The voice could not be loaded, so this is a silent reading.' }; this.A.report(say); L.forEach((p, k) => this._add(null, compile(estimate(p.ps, p.words)), k ? .3 : 0)); await this._over(id); if (this.job === id) this.A.report({ ...say, state: 'idle' }); }
  /** The recorded speech of a voice: small files, no model needed. */
  async monologue(voice) {
    this.stop(); this._audio(); const id = this._begin(false), A = this.A, v = voiceId(voice); A.report({ state: 'loading', text: '', busy: true }); const D = this.demo[v] ||= Promise.all([fetch(this.base + `speech_${v}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }), fetch(this.base + `speech_${v}.mp3`).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null)]).then(([t, b]) => { t.env = Uint8Array.from(atob(t.env), c => c.charCodeAt(0)); t.f0 = Uint16Array.from(atob(t.f0), c => 2 * c.charCodeAt(0)); return { c: compile(t), t, b }; }); let d; try { d = await D; } catch (e) { delete this.demo[v]; if (this.job !== id) return; throw e; } if (this.job !== id) return;
    let buf = d.buf; if (!buf && d.b && this.ctx) try { buf = d.buf = await new Promise((ok, no) => { const p = this.ctx.decodeAudioData(d.b.slice(0), ok, no); p?.catch?.(no); }); d.skip = align(buf, d.t); } catch (e) { console.warn('speech sound:', e?.message); } if (this.job !== id) return; if (!buf) { this.silent = true; this.clock = this.end = 0; }
    this._add(buf, d.c, 0, d.skip || 0); A.report({ state: 'speaking', text: buf ? '' : 'The sound could not be played here, so this is a silent reading.' }); await this._over(id); if (this.job === id) { this.fin = null; A.report({ state: 'idle', text: '' }); }
  }
  /** Everything the face needs this frame. */
  update(dt) {
    const o = this.o; o.e.fill(0); o.seal = 0; o.head.fill(0); o.blink = false; o.look = null; o.lean = 0; if (!this.segs.length && o.w < .001) { o.w = 0; o.breath = null; this.last = null; return o; }
    if (this.held_ && this.ctx.state === 'running') { this.silent = this.held_ = false; this.stall = 0; this.A.report({ state: 'speaking', text: '' }); } // sound was allowed after all
    if (this.silent) this.clock += dt; else if (this.ctx) { const h = this.heard; this.clock += dt; const err = h - this.clock; this.clock += Math.abs(err) > .09 ? err : err * .12; if (this.ctx.state !== 'running' && this.segs.length) { this.stall += dt; if (this.stall > 1.2) { this.silent = this.held_ = true; this.A.report({ state: 'speaking', text: 'Sound is blocked here, so this is a silent reading.' }); } } }
    const t = this.clock + LEAD; let on = 0, tp = [0, 0, 0], air = null; const G = this.last; if (G) { if ((G.k -= dt / .2) <= 0) this.last = null; else { const q = smooth(0, 1, G.k); for (let s = 0; s < 68; s++) o.e[s] = G.e[s] * q; o.seal = G.seal * q; o.head[0] = G.nod * q; } } // interrupted: ease out of the last shape
    for (const s of this.segs) {
      const c = s.c, u = t - s.t; if (u < -.5 || u > c.dur + .5) continue; if (u > -.45 && u < c.dur + .3) on = 1; o.seal = Math.max(o.seal, this.mouth.at(c, u, o.e)); const X = this.A.X, brow = v => { for (const n of ['inner_brow_raiser_l', 'inner_brow_raiser_r', 'outer_brow_raiser_l']) o.e[X[n]] += v; o.e[X.outer_brow_raiser_r] += v * .8; o.e[X.upper_lid_raiser_l] += v * .25; o.e[X.upper_lid_raiser_r] += v * .25; };
      const p = c.phrases.find(p => u > p.a - .25 && u < p.end + .12); if (p) tp = p.pose; for (const [at, k, a, b, d] of c.events) { const x = u - at; if (k === 'beat' && x > -.16 && x < .34) { const q = x < 0 ? smooth(-.16, 0, x) : 1 - smooth(0, .34, x); o.head[0] += .042 * a * q; } else if (k === 'brow' && x > -.12 && x < (b || .3) + .4) brow(.5 * a * smooth(-.12, .1, x) * (1 - smooth(b || .3, (b || .3) + .4, x))); else if (k === 'breath' && x > -.02) { air = x < .36 ? { up: a } : { lv: .95 * a * Math.exp(-(x - .36) / 2.6) }; if (x < .42) { const q = Math.sin(Math.PI * clamp(x / .42)); o.e[X.jaw_drop] += .05 * a * q; o.e[X.upper_lip_raiser_l] += .05 * a * q; o.e[X.upper_lip_raiser_r] += .05 * a * q; } } else if (k === 'blink' && x >= 0 && x < .1) { const key = at + s.t; if (this.lastBlink !== key) { this.lastBlink = key; o.blink = true; } } else if (k === 'glance' && x >= 0 && x < .1) { const key = at + s.t; if (this.lastLook !== key) { this.lastLook = key; o.look = [a, b, d]; } } }
    }
    this.segs = this.segs.filter(s => t < s.end + 1); if (air) o.breath = air.up != null ? 1.25 * air.up : air.lv; else if (o.breath != null) o.breath += (.25 - o.breath) * (1 - Math.exp(-dt * 2)); this.beat = o.head[0]; for (let i = 0; i < 3; i++) o.head[i] += spring(this.pose[i], tp[i] * on, 5, 1, dt);
    o.w = clamp(o.w + (on ? dt / .22 : -dt / .35)); if (o.w <= 0) o.breath = null; return o;
  }
}
/** Players add a different bit of silence before an MP3; find it by comparing loudness with the baked curve. Returns seconds to skip (negative: start later). */
export function align(buf, t) { const x = buf.getChannelData(0), h = buf.sampleRate / t.hz, n = Math.min(t.env.length, 500), M = 14, e = new Float32Array(n + 2 * M); for (let i = 0; i < e.length; i++) { let s = 0, c = 0; const a = Math.round((i - M) * h); for (let j = Math.max(0, a); j < Math.min(x.length, a + h); j += 3) { s += x[j] * x[j]; c++; } e[i] = Math.sqrt(Math.sqrt(s / Math.max(1, c))); } let bk = 0, bv = -1; for (let k = -M; k <= M; k++) { let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { const p = t.env[i], q = e[i + M + k]; ab += p * q; aa += p * p; bb += q * q; } const v = ab / Math.sqrt(aa * bb + 1e-9); if (v > bv) { bv = v; bk = k; } } return bk / t.hz; }
