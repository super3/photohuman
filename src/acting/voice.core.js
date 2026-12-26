// The voice: text -> sound with the time of every speech sound. Phonon 31M by Gradium on the runtime by Blixt (vendor/phonon, both Apache 2.0) makes the sound, align.js finds the times.
// Runs in a worker (voice.worker.js), on the page if workers are not allowed, and in node (tools/bake_voice.mjs).
import { Sounds, expand, pieces, plain, rough } from './g2p.js';
import { features, path, unpack, UNITS, RATE, HOP } from './align.js';
export { RATE }; export const HZ = 100;
const HEAD = { layer: 3, head: 0, lag: 3 };                            // the attention head that follows the text, and the frames it reads ahead
const KEEPS_UP = 1.2, SMOOTH = 14;                                     // seconds of speech per second of work below which the processor needs help; longest pause (ms) in the picture's own work we allow the graphics chip
export const EARLY = .24, LATE = .17;                                  // how much sooner than the model says a word may start and how much later it may end (measured)
const PAUSE = .3;                                                      // shortest silence between two sentences
/** Plain bytes, also from a gzip file. */
const unzip = async b => { const u = new Uint8Array(b); return u[0] !== 31 || u[1] !== 139 ? u : new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }, text = b => new TextDecoder().decode(b);
async function get(url, onBytes) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); if (!onBytes || !r.body) { const b = await r.arrayBuffer(); onBytes?.(b.byteLength); return b; } const rd = r.body.getReader(), P = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; P.push(value); n += value.length; onBytes(value.length); } const o = new Uint8Array(n); n = 0; for (const p of P) { o.set(p, n); n += p.length; } return o.buffer; }

export class VoiceCore {
  /** @param {string} base address of assets/voice/  @param {string} vendor address of vendor/phonon/ */
  constructor(base, vendor) { this.base = base; this.vendor = vendor; this.get = get; this.words = {}; this.job = 0; }
  /** Downloads and starts the model. onProgress(0..1). */
  load(onProgress = () => {}) { return this.loading ||= this._load(onProgress).catch(e => { this.loading = null; throw e; }); }
  /** The weights, put together from their parts. A part that has arrived, or is still on its way, is kept for the next try when another one fails. */
  async _weights(tell) {
    const { base, get } = this, { bytes, parts } = this.index.model, W = this.half ||= { packed: new Uint8Array(bytes), got: 0, parts: [] }; let at = 0; W.tell = () => tell(Math.min(.93, W.got / bytes * .93));
    await Promise.all(parts.map((p, i) => { const from = at; at += p.bytes; return W.parts[i] ||= (async () => { for (let k = 0; ; k++) { let n = 0; try { const b = await get(base + p.file, m => { n += m; W.got += m; W.tell(); }); if (b.byteLength !== p.bytes) throw new Error(`${p.file} is incomplete`); return W.packed.set(new Uint8Array(b), from); } catch (e) { W.got -= n; if (k > 1) { W.parts[i] = null; throw e; } await new Promise(r => setTimeout(r, 700)); } } })(); })); return W.packed.buffer;
  }
  async _load(tell) {
    const { base, vendor, get } = this; this.index ||= JSON.parse(text(await get(base + 'index.json')));
    const P = this.P = await import(vendor + 'phonon.js'), simd = P.simdLevel(); if (!simd) throw new Error('no WebAssembly SIMD'); const small = Promise.all([get(`${vendor}phonon-cpu-${simd}.wasm`), get(base + 'tokenizer.json'), get(base + 'sounds.bin')]); small.catch(() => {});
    const packed = await this._weights(tell), [wasm, tok, snd] = await small; this.half = null; tell(.94); this.tok = new P.Tokenizer(JSON.parse(text(tok))); this.M = unpack(snd);
    const m = P.unpackModel(packed), { exports: x } = await P.instantiate(new Uint8Array(wasm), false, m.blob.byteLength + 64 * 2 ** 20), g = new P.CpuGraph(x, m, { threads: 1, heap: Math.ceil(x.__heap_base.value / 64) * 64 }), light = P.withoutWeights(m); g.tune({ tile: g.fastestTile(), gemv: 'int16' });
    rests(g, 0); this.cpu = new P.PhononEngine(g, light, HEAD); this.copy = () => ({ ...light, blob: g.bytes(g.weights.ptr, g.weights.size).slice() }); if (this.onPage) await this._help(); /* there the processor would hold up the picture */ tell(1); return true;
  }
  /** Lets the graphics chip speak where the processor is too slow, but only if its work is so short that the picture stays smooth. */
  _help(any = false) {
    return this.helping ||= (async () => {
      const a = await globalThis.navigator?.gpu?.requestAdapter({ powerPreference: 'high-performance' }), i = a?.info || {}; if (!a || !any && (a.isFallbackAdapter || i.isFallbackAdapter)) return; const P = this.P, sg = a.features.has('subgroups') && i.subgroupMinSize === 32 && i.subgroupMaxSize === 32, dev = await a.requestDevice({ requiredFeatures: sg ? ['subgroups'] : [] });
      try {
        const m = this.copy(), g = new P.GpuGraph(dev, m, sg), T = []; g.depth = 1; rests(g, 20, T); const e = new P.PhononEngine(g, P.withoutWeights(m), HEAD), trial = () => this._make(e, 'One, two, three, four, five, six.', this.voice || Object.keys(this.index.voices)[0]); await e.ready(); await trial(); T.length = 0; await trial(); const worst = Math.max(...T); console.info(`voice: ${worst.toFixed(1)} ms at a time on the graphics chip`); if (!any && worst > SMOOTH) return dev.destroy(); this.gpu = e; dev.lost.then(() => { this.gpu = null; });
      } catch (e) { dev.destroy(); throw e; }
    })().catch(e => { console.info('voice on the graphics chip:', e.message); });
  }
  async sounds(gb) { const r = gb ? 'gb' : 'us'; return this.words[r] ||= Promise.all([this.get(`${this.base}words_${r}.txt`).then(unzip), this.get(`${this.base}guess_${r}.bin`)]).then(([w, g]) => new Sounds(text(w), gb, g)).catch(e => { delete this.words[r]; throw e; }); }
  /** Text -> pieces ready to speak: [{text, ps, words}]. */
  async prepare(t, gb) { const S = await this.sounds(gb).catch(e => { console.warn('word list:', e.message); }); return pieces(expand(t)).map(p => ({ text: p, ...S ? S.line(p) : rough(p) })).filter(p => p.words.length); }
  /** Fetches a voice and lets the model hear it once, so that the first sentence need not wait for that. */
  async warm(voice) { await this.load(); await this._run(e => this._make(e, '', voice)); }
  /** On the graphics chip if it is in use; the processor takes over for good when that fails. */
  async _run(f) { if (this.gpu) try { return await f(this.gpu); } catch (e) { console.info('voice:', e.message); this.gpu = null; } return f(this.cpu); }
  /** Ends what is being spoken now. */
  stop() { this.job++; }
  /** Has the model a sign for this letter? It gets the others (Ł, ß, É) as bytes, which it reads as something else. */
  _knows(c) { return !this.tok.encode('a' + c).some(i => /^<0x/.test(this.tok.pieces[i])); }
  async _make(e, t, voice, { speed = 1, seed = 1, stopped = () => false } = {}) {
    this.voice = voice; const P = this.P, ids = t ? this.tok.encode(spoken(t).replace(/[\u00c0-\u024f]/g, c => this._knows(c) ? c : plain(c))) : [], T = new P.WordTimes(ids.map(i => this.tok.pieces[i]), HEAD.lag), latents = e.hasVoice(voice) ? undefined : P.readVoice(await this.get(`${this.base}${voice}.safetensors`));
    const r = await e.synthesize(ids, voice, { seed, pace: pace(speed), words: t.split(' ').length, latents, cancelled: stopped, onRows: r => T.addRows(r), onChunk: c => T.addAudio(c) }); return r && { wave: join(r.chunks), tokens: T.finish().tokens };
  }
  /** One piece -> {wave, track, x: seconds of speech made per second}. rate = samples per second wanted. */
  async speak(piece, voice, { speed = 1, rate = RATE, seed = 1 } = {}) {
    const job = this.job, stopped = () => this.job !== job; await this.warm(voice); const t0 = performance.now(), r = await this._run(e => this._make(e, piece.text, voice, { speed, seed, stopped })); if (!r) throw new Error('stopped'); const x = r.wave.length / RATE / ((performance.now() - t0) / 1000); if (x < KEEPS_UP && !this.gpu) this._help(); const o = finish(r.wave, r.tokens, piece, this.M, voice, this.index.voices?.[voice]); return { wave: resample(o.wave, rate), track: o.track, x };
  }
}
/** After every piece of work, waits long enough for messages (stop!) and for the picture. T: how long each took. */
const rests = (g, ms, T) => { const make = g.staging.bind(g); g.staging = n => { const s = make(n), map = s.map.bind(s); s.map = async () => { const t = performance.now(); await map(); T?.push(performance.now() - t); await new Promise(r => setTimeout(r, ms)); }; return s; }; };
/** What the model reads: it takes a dash for a space, so a dash becomes a comma, and the M. of "P M." for an initial, so AM and PM are one word. */
export const spoken = t => t.replace(/\b([AP]) M\b/g, '$1M').replace(/\s*[\u2014\u2026]\s*(?=[.,!?;:]|$)/g, '').replace(/\s*\u2014\s*/g, ', ').replace(/\u2026/g, '.');
/** Speed (.77 to 1.3) as the model's own measure of haste, from lengths measured by the runtime's author. */
const pace = s => { const P = [[.77, .6], [.8, .45], [.84, .3], [.93, .15], [1, 0], [1.07, -.15], [1.22, -.3], [1.3, -.45]]; if (s <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (s <= P[i][0]) { const [a, b] = P[i - 1], [c, d] = P[i]; return b + (s - a) / (c - a) * (d - b); } return P.at(-1)[1]; };
const join = P => { const o = new Float32Array(P.reduce((n, p) => n + p.length, 0)); let n = 0; for (const p of P) { o.set(p, n); n += p.length; } return o; };
/** Seconds in which every word lies, going by the letters the model has read. */
export function when(tokens, words, end) {
  const bare = s => s.normalize('NFD').toLowerCase().replace(/[^a-z]/g, ''), at = []; let L = ''; for (const t of tokens) { const s = bare(t.text); for (let i = 0; i < s.length; i++) at.push(t.start + (t.end - t.start) * i / s.length); L += s; } at.push(end);
  let p = 0; return words.map(w => { const s = bare(w.text), i = L.indexOf(s, p); if (i >= 0 && i < p + 16) p = i; const a = at[Math.min(p, L.length)]; p += s.length; return [a, at[Math.min(p, L.length)]]; });
}
/** Every sound of a piece with its time in x: [[symbol, from, to, stress 0..2, moment a stop opens]], pauses and punctuation included, in seconds. */
export function place(x, tokens, piece, M, voice) {
  const { ps, words } = piece, F = features(x), W = when(tokens, words, x.length / RATE), S = []; words.forEach((w, k) => { let gap = ps.slice(words[k - 1]?.b, w.a).trim() ? 2 : 1; for (let c = w.a; c < w.b; c++) { const u = UNITS.indexOf(ps[c]); if (u > 0) { S.push({ u, a: W[k][0] - EARLY, b: W[k][1] + LATE, gap, c }); gap = 0; } } });
  let r = path(M, F, S, voice); if (r.score < -1e6) r = path(M, F, S.map(s => ({ ...s, a: -1, b: 1e9 })), voice); /* read in another way than expected: listen without the word times */ if (r.score < -1e6) { const n = F.n / S.length; r = { out: S.map((s, i) => [i * n, (i + .5) * n, (i + 1) * n]), pauses: [] }; }
  const T = n => n * HOP / RATE, ph = []; let k = 0; const gapAt = i => { const p = r.pauses.find(p => p[0] === i), e = r.out[i - 1]?.[2] ?? 0; return p ? [T(p[1]), T(p[2])] : [T(e), T(e)]; };
  words.forEach((w, j) => {
    let s = 0; for (let c = w.a; c < w.b; c++) { if (ps[c] === 'ˈ' || ps[c] === 'ˌ') s = ps[c] === 'ˈ' ? 2 : 1; else if (S[k]?.c === c) { const [a, o, b] = r.out[k++]; ph.push('pbtdkɡ'.includes(ps[c]) ? [ps[c], T(a), T(b), s, T(o)] : [ps[c], T(a), T(b), s]); s = 0; } }
    const mark = ps.slice(w.b, words[j + 1]?.a).trim()[0], [a, b] = gapAt(k); if (b - a > (mark ? .04 : .1) || mark && j === words.length - 1) ph.push([mark || ',', a, b, 0]); else if (b > a) ph.push([' ', a, b, 0]);
  }); return ph;
}
/** Trims the silence at both ends, evens out the loudness, finds the sounds. */
export function finish(wave, tokens, piece, M, voice, gain = 1.25) {
  const N = wave.length, Q = HOP, loud = i => { let m = 0; for (let j = i; j < Math.min(N, i + Q); j++) m = Math.max(m, Math.abs(wave[j])); return m * gain; }; let a = 0, b = N; while (a < N && loud(a) < .012) a += Q; while (b > a && loud(b - Q) < .008) b -= Q; a = Math.max(0, a - .06 * RATE | 0); b = Math.min(N, b + .1 * RATE | 0);
  let x = wave.slice(a, b), ph = place(x, tokens.map(t => ({ ...t, start: t.start - a / RATE, end: t.end - a / RATE })), piece, M, voice);
  for (let i = ph.length - 2; i > 0; i--) { const [c, p, q] = ph[i], more = PAUSE - (q - p); if (!/[.!?…]/.test(c) || more < .02 || q - p < .04) continue; const n = Math.round(more * RATE), m = Math.round((p + q) / 2 * RATE), y = new Float32Array(x.length + n), f = 120; y.set(x.subarray(0, m)); y.set(x.subarray(m), m + n); for (let j = 0; j < f; j++) { y[m - 1 - j] *= j / f; y[m + n + j] *= j / f; } x = y; ph[i][2] += n / RATE; for (const s of ph.slice(i + 1)) for (const k of [1, 2, 4]) if (s[k] != null) s[k] += n / RATE; } // two sentences need a breath between them
  for (let i = 0; i < x.length; i++) { const v = x[i] * gain, m = Math.abs(v); x[i] = m > .8 ? Math.sign(v) * (.8 + .18 * Math.tanh((m - .8) / .18)) : v; } const f = .008 * RATE | 0; for (let i = 0; i < f && i < x.length; i++) { x[i] *= i / f; x[x.length - 1 - i] *= i / f; }
  let k = 0; const D = x.length / RATE, words = piece.words.map(w => { const n = [...piece.ps.slice(w.a, w.b)].filter(c => UNITS.indexOf(c) > 0).length; while (ph[k] && !/\p{L}/u.test(ph[k][0])) k++; const s = [w.text, ph[k]?.[1] ?? D, ph[k + n - 1]?.[2] ?? D]; k += n; return s; }); return { wave: x, track: { dur: D, ph, words, ...analyse(x) } };
}
/** Sound for the sound card's own rate: left to the browser, a 24 kHz wave gets a metallic mirror image above 12 kHz. */
export function resample(x, to) {
  if (to === RATE) return x; const g = (a, b) => b ? g(b, a % b) : a, d = g(to, RATE), up = to / d, dn = RATE / d, H = 32, fc = .967 * Math.min(1, to / RATE), I = v => { let s = 1, t = 1; for (let k = 1; k < 20; k++) { t *= (v / 2 / k) ** 2; s += t; } return s; }, P = Array.from({ length: up }, (_, p) => { const h = Float32Array.from({ length: 2 * H }, (_, i) => { const t = i - H + 1 - p / up, w = t / H, s = Math.PI * fc * t; return Math.abs(w) < 1 ? I(7 * Math.sqrt(1 - w * w)) / I(7) * fc * (Math.abs(t) < 1e-9 ? 1 : Math.sin(s) / s) : 0; }), e = h.reduce((a, b) => a + b, 0); return h.map(v => v / e); });
  const n = Math.floor(x.length * up / dn), y = new Float32Array(n); for (let i = 0; i < n; i++) { const q = i * dn, b = Math.floor(q / up), h = P[q % up]; let s = 0; for (let j = 0, k = b - H + 1; j < 2 * H; j++, k++) if (k >= 0 && k < x.length) s += h[j] * x[k]; y[i] = s; } return y;
}
/** Loudness (0..255, relative) and voice pitch (Hz, 0 = none) at 100 Hz: they drive jaw size, brows and head. */
export function analyse(w) {
  const h = RATE / HZ, n = Math.ceil(w.length / h), env = new Uint8Array(n), f0 = new Uint16Array(n), rms = new Float32Array(n); let top = 1e-4; for (let i = 0; i < n; i++) { let s = 0; for (let j = i * h; j < Math.min(w.length, (i + 1) * h); j++) s += w[j] * w[j]; rms[i] = Math.sqrt(s / h); } const so = [...rms].sort((a, b) => a - b); top = Math.max(top, so[Math.floor(n * .97)] || 0); for (let i = 0; i < n; i++) env[i] = Math.min(255, Math.round(200 * Math.sqrt(rms[i] / top)));
  const d = 4, r = RATE / d, x = new Float32Array(Math.floor(w.length / d)); for (let i = 0; i < x.length; i++) x[i] = (w[i * d] + w[i * d + 1] + w[i * d + 2] + w[i * d + 3]) / 4; const L = Math.floor(r / 70), S = Math.floor(r / 380), W = Math.floor(r * .03);
  for (let i = 0; i < n; i++) { if (rms[i] < top * .12) continue; const c = Math.floor(i * h / d) - (W >> 1); if (c < 0 || c + W + L >= x.length) continue; let e0 = 0; for (let j = 0; j < W; j++) e0 += x[c + j] ** 2; let bk = 0, bv = 0; for (let k = S; k <= L; k++) { let a = 0, e = 0; for (let j = 0; j < W; j++) { a += x[c + j] * x[c + j + k]; e += x[c + j + k] ** 2; } const v = a / Math.sqrt(e0 * e + 1e-9) * (1 - .12 * k / L); if (v > bv) { bv = v; bk = k; } } if (bv > .55) f0[i] = Math.round(r / bk); } return { hz: HZ, env, f0 };
}
