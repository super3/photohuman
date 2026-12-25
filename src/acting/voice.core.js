// The voice model (Kokoro 82M, Apache 2.0) on onnxruntime-web: loading, text -> sounds -> waveform with the time of every sound.
// Runs in a worker (voice.worker.js), on the page if workers are not allowed, and in node (tools/bake_voice.mjs).
import { Sounds, expand, pieces } from './g2p.js';
export const RATE = 24000, HZ = 100, STEP = 600, LATE = .055;          // samples per reported duration unit; the reported times run about 55 ms behind the sound
const TOK = Object.fromEntries([...';:,.!?'].map((c, i) => [c, i + 1])); Object.assign(TOK, { '—': 9, '…': 10, '"': 11, '(': 12, ')': 13, '“': 14, '”': 15, ' ': 16, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, 'ᵊ': 42, a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68, 'ɑ': 69, 'ɐ': 70, 'ɒ': 71, 'æ': 72, 'ɔ': 76, 'ð': 81, 'ʤ': 82, 'ə': 83, 'ɛ': 86, 'ɜ': 87, 'ɡ': 92, 'ɪ': 102, 'ŋ': 112, 'θ': 119, 'ɹ': 123, 'ɾ': 125, 'ʃ': 131, 'ʧ': 133, 'ʊ': 135, 'ʌ': 138, 'ʒ': 147, 'ʔ': 148, 'ˈ': 156, 'ˌ': 157, 'ː': 158, 'ᵻ': 177 });
/** Plain bytes, also from a gzip file. */
const unzip = async b => { const u = new Uint8Array(b); return u[0] !== 31 || u[1] !== 139 ? u : new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); };
async function get(url, onBytes) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); if (!onBytes || !r.body) { const b = await r.arrayBuffer(); onBytes?.(b.byteLength); return b; } const rd = r.body.getReader(), P = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; P.push(value); n += value.length; onBytes(value.length); } const o = new Uint8Array(n); n = 0; for (const p of P) { o.set(p, n); n += p.length; } return o.buffer; }

export class VoiceCore {
  /** @param {string} base address of assets/voice/  @param {string} vendor address of vendor/onnxruntime/ */
  constructor(base, vendor) { this.base = base; this.vendor = vendor; this.words = {}; this.styles = {}; }
  async _index() { return this.index ||= JSON.parse(new TextDecoder().decode(await get(this.base + 'index.json'))); }
  /** Downloads and starts the model. onProgress(0..1). */
  load(onProgress = () => {}) { return this.loading ||= this._load(onProgress).catch(e => { this.loading = null; throw e; }); }
  async _load(tell) {
    const I = await this._index(), total = I.model.parts.reduce((a, p) => a + p.bytes, 0) + I.runtime.bytes; let got = 0; const add = n => { got += n; tell(Math.min(.93, got / total * .93)); };
    const ort = await import(this.vendor + 'ort.wasm.min.mjs'); ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency || 2) >> 1)) : 1; ort.env.wasm.proxy = false; ort.env.wasm.wasmPaths = { mjs: this.vendor + 'ort-wasm-simd-threaded.mjs' }; ort.env.logLevel = 'error'; const wasm = get(this.vendor + I.runtime.file, add).then(unzip);
    const model = new Uint8Array(I.model.bytes); let at = 0; const offs = I.model.parts.map(p => (at += p.bytes) - p.bytes), jobs = I.model.parts.map((p, i) => async () => { let b; for (let k = 0; ; k++) try { b = await get(this.base + p.file, add); break; } catch (e) { if (k > 1) throw e; await new Promise(r => setTimeout(r, 700)); } if (b.byteLength !== p.bytes) throw new Error(`${p.file} is incomplete`); model.set(new Uint8Array(b), offs[i]); });
    const run = async () => { while (jobs.length) await jobs.shift()(); }; await Promise.all([run(), run(), run()]); ort.env.wasm.wasmBinary = (await wasm).buffer; tell(.94); this.ort = ort;
    this.session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableMemPattern: false, logSeverityLevel: 3 }); tell(1); return true;
  }
  async sounds(gb) { const r = gb ? 'gb' : 'us'; return this.words[r] ||= Promise.all([get(`${this.base}words_${r}.txt`).then(unzip), get(`${this.base}guess_${r}.bin`)]).then(([w, g]) => new Sounds(new TextDecoder().decode(w), gb, g)).catch(e => { delete this.words[r]; throw e; }); }
  /** Text -> pieces ready to speak: [{ps, words}]. */
  async prepare(text, gb) { const S = await this.sounds(gb); return pieces(expand(text)).map(p => S.line(p)).filter(p => p.words.length).flatMap(cut); }
  async style(voice) { return this.styles[voice] ||= get(`${this.base}${voice}.bin`).then(b => new Float32Array(b)).catch(e => { delete this.styles[voice]; throw e; }); }
  /** One piece -> {wave Float32Array at 24 kHz, track}. */
  async speak(piece, voice, speed = 1) {
    await this.load(); const T = this.ort.Tensor, st = await this.style(voice), sym = [...piece.ps].filter(c => TOK[c]), n = Math.min(sym.length, 508), ids = new BigInt64Array(n + 2); for (let i = 0; i < n; i++) ids[i + 1] = BigInt(TOK[sym[i]]);
    const o = Math.min(n, st.length / 256 - 1) * 256, feed = { input_ids: new T('int64', ids, [1, n + 2]), style: new T('float32', st.slice(o, o + 256), [1, 256]), speed: new T('float32', new Float32Array([speed]), [1]) }; const r = await this.session.run(feed); const wave = Float32Array.from(r.waveform.data), dur = Array.from(r.durations.data); for (const k in r) r[k].dispose?.(); return finish(wave, dur, sym.slice(0, n), piece);
  }
}
/** The model takes at most 510 symbols: cut longer pieces between words. */
function cut(p) { if (p.ps.length <= 440) return [p]; let i = p.ps.lastIndexOf(', ', 420); if (i < 150) i = p.ps.lastIndexOf(' ', 420); if (i < 1) i = 420; i++; const head = { ps: p.ps.slice(0, i).trim(), words: p.words.filter(w => w.b <= i) }, tail = { ps: p.ps.slice(i).trim(), words: p.words.filter(w => w.a >= i).map(w => ({ ...w, a: w.a - i, b: w.b - i })) }; return [head, ...cut(tail)]; }
/** Trims the silence at both ends and turns durations into a time track. */
export function finish(wave, dur, sym, piece) {
  const N = wave.length, tot = dur.reduce((a, d) => a + Math.max(1, Math.round(d)), 0), k = N / tot / RATE; let a = 0, b = N; const Q = 240, loud = i => { let m = 0; for (let j = i; j < Math.min(N, i + Q); j++) m = Math.max(m, Math.abs(wave[j])); return m; }; while (a < N && loud(a) < .012) a += Q; while (b > a && loud(b - Q) < .008) b -= Q; a = Math.max(0, a - .06 * RATE | 0); b = Math.min(N, b + .1 * RATE | 0);
  const w = wave.slice(a, b); { let e = 0, c = 0, m = 0; for (let i = 0; i < w.length; i++) { const v = Math.abs(w[i]); if (v > m) m = v; if (v > .02) { e += v * v; c++; } } const g = Math.min(.12 / Math.sqrt(e / Math.max(1, c) + 1e-6), .94 / (m + 1e-6), 2); for (let i = 0; i < w.length; i++) w[i] *= g; } // even loudness
  const f = .008 * RATE | 0; for (let i = 0; i < f && i < w.length; i++) { w[i] *= i / f; w[w.length - 1 - i] *= i / f; } const t0 = a / RATE + LATE; const at = [0]; for (const d of dur) at.push(at[at.length - 1] + Math.max(1, Math.round(d)) * k); const D = w.length / RATE, T = i => Math.min(D, Math.max(0, at[i + 1] - t0));
  const ph = []; let s = 0; for (let i = 0; i < sym.length; i++) { const c = sym[i]; if (c === 'ˈ' || c === 'ˌ') { s = c === 'ˈ' ? 2 : 1; if (ph.length) ph[ph.length - 1][2] = T(i + 1); continue; } if (c === 'ː') { if (ph.length) ph[ph.length - 1][2] = T(i + 1); continue; } ph.push([c, T(i), T(i + 1), s]); s = 0; } // stress marks and length marks have time of their own: give it to the sound before
  const chars = [...piece.ps].filter(c => TOK[c]), words = piece.words.map(x => { const i = Math.min(chars.length, x.a), j = Math.min(chars.length, x.b); return [x.text, T(i), T(j)]; }); return { wave: w, track: { dur: D, ph, words, ...analyse(w) } };
}
/** Loudness (0..255, relative) and voice pitch (Hz, 0 = none) at 100 Hz: they drive jaw size, brows and head. */
export function analyse(w) {
  const h = RATE / HZ, n = Math.ceil(w.length / h), env = new Uint8Array(n), f0 = new Uint16Array(n), rms = new Float32Array(n); let top = 1e-4; for (let i = 0; i < n; i++) { let s = 0; for (let j = i * h; j < Math.min(w.length, (i + 1) * h); j++) s += w[j] * w[j]; rms[i] = Math.sqrt(s / h); } const so = [...rms].sort((a, b) => a - b); top = Math.max(top, so[Math.floor(n * .97)] || 0); for (let i = 0; i < n; i++) env[i] = Math.min(255, Math.round(200 * Math.sqrt(rms[i] / top)));
  const d = 4, r = RATE / d, x = new Float32Array(Math.floor(w.length / d)); for (let i = 0; i < x.length; i++) x[i] = (w[i * d] + w[i * d + 1] + w[i * d + 2] + w[i * d + 3]) / 4; const L = Math.floor(r / 70), S = Math.floor(r / 380), W = Math.floor(r * .03);
  for (let i = 0; i < n; i++) { if (rms[i] < top * .12) continue; const c = Math.floor(i * h / d) - (W >> 1); if (c < 0 || c + W + L >= x.length) continue; let e0 = 0; for (let j = 0; j < W; j++) e0 += x[c + j] ** 2; let bk = 0, bv = 0; for (let k = S; k <= L; k++) { let a = 0, e = 0; for (let j = 0; j < W; j++) { a += x[c + j] * x[c + j + k]; e += x[c + j + k] ** 2; } const v = a / Math.sqrt(e0 * e + 1e-9) * (1 - .12 * k / L); if (v > bv) { bv = v; bk = k; } } if (bv > .55) f0[i] = Math.round(r / bk); } return { hz: HZ, env, f0 };
}
