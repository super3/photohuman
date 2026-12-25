// Prepares assets/voice: splits the voice model into parts of at most 24 MB, copies the voices, and records one short speech per voice with the same code the page uses.
//   node tools/bake_voice.mjs model <folder>          model.bin, tokenizer.json and <Voice>.safetensors (see tools/README.md)
//   node tools/bake_voice.mjs takes <folder> [voice]  eight takes of every part of every speech as WAV files, to choose from
//   node tools/bake_voice.mjs speech [voice]          records the speeches from the takes named in TAKES
//   node tools/bake_voice.mjs say <file.wav> <voice> <text>
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, statSync } from 'fs'; import { spawnSync } from 'child_process'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
import { VoiceCore, RATE } from '../src/acting/voice.core.js'; import { VOICES } from '../src/acting/talk.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = root + '/assets/voice/', [what, dir, ...rest] = process.argv.slice(2);
/** Loudness: every voice is brought to the same level (root mean square while speaking, before the peaks are rounded off). */
const GAIN = { harper: 1.36, zoey: 1.31, delia: 1.23, maeve: 1.3, easton: 1.35, preston: 1.2, hugh: 1.05, spencer: 1.17 };
const SPEECH = {
  harper: "Hi there. So, funny thing: a moment ago, I was just a few thousand points floating in space. Now I can smile, and frown, and look you in the eye. Take your time, and have a look around.",
  zoey: "Hey, you made it! Go on, change something. My hair, my jacket, the light in here, whatever you like. And when you're done, give me something nice to say.",
  delia: "Hello! I'm so glad you stopped by. You can change almost anything about me: my eyes, my hair, even the light in this room. Go ahead, play around. I'll be right here.",
  maeve: "Good afternoon, and welcome. I've been practising this little speech all morning. Every blink, every breath, and every word is worked out right here, while you watch. It's lovely to meet you.",
  easton: "Well, look who's here! I've got a face full of muscles, and nothing to do. Type me a line, any line, and I'll give it my very best. No pressure. I'm happy you came.",
  preston: "Hey, good to meet you. Take your time, and look around. Move in close if you like, or turn me toward the window, and watch the light change. There's no hurry at all.",
  hugh: "Good evening. They tell me I'm made entirely of numbers, which is a curious thought, because this morning I felt perfectly ordinary. Please, pull up a chair. I'd love to hear what you think.",
  spencer: "Hello, my friend. A face is a bit like a good bowl. You turn it slowly, you watch the light, and you stop when it feels right. So, take all the time you need. I'm glad you're here.",
};
/** The best take of every part: fewest mistakes of two speech recognisers, then the best rating of a quality predictor (UTMOS), then the liveliest melody. */
const TAKES = { harper: [2, 8], zoey: [8, 7], delia: [8, 3], maeve: [8, 6], easton: [8, 8], preston: [4, 6], hugh: [7, 7], spencer: [2, 2] };
const buf = f => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, gb = v => VOICES.find(x => x.id === v).gb, who = v => v ? [v] : Object.keys(SPEECH), q = t => Math.round(t * 1e3) / 1e3;
const wav = (f, x) => { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)); writeFileSync(f, b); };
async function start() { const c = new VoiceCore(out, pathToFileURL(root + '/vendor/phonon/').href); c.get = async (u, tell) => { const b = buf(u.startsWith('file:') ? fileURLToPath(u) : u); tell?.(b.byteLength); return b; }; await c.load(); return c; }

if (what === 'model') {
  const m = readFileSync(dir + '/model.bin'), n = Math.ceil(m.length / 24e6), sz = Math.ceil(m.length / n), parts = []; mkdirSync(out, { recursive: true }); for (let i = 0; i < n; i++) { const p = m.subarray(i * sz, (i + 1) * sz), file = `phonon_${i}.bin`; writeFileSync(out + file, p); parts.push({ file, bytes: p.length }); }
  copyFileSync(dir + '/tokenizer.json', out + 'tokenizer.json'); for (const v in GAIN) copyFileSync(`${dir}/${v[0].toUpperCase() + v.slice(1)}.safetensors`, `${out}${v}.safetensors`); writeFileSync(out + 'index.json', JSON.stringify({ model: { name: 'Phonon 31M', bytes: m.length, parts }, voices: GAIN })); console.log(parts);
} else if (what === 'say') { const c = await start(), [v, text] = rest, X = []; for (const p of await c.prepare(text, gb(v))) { if (X.length) X.push(new Float32Array(.26 * RATE)); X.push((await c.speak(p, v)).wave); } wav(dir, Float32Array.from(X.flatMap(x => [...x]))); }
else if (what === 'takes') { const c = await start(); mkdirSync(dir, { recursive: true }); for (const v of who(rest[0])) for (const [i, p] of (await c.prepare(SPEECH[v], gb(v))).entries()) for (let seed = 1; seed <= 8; seed++) { const f = `${dir}/${v}_${i}_${seed}`; wav(f + '.wav', (await c.speak(p, v, { seed })).wave); writeFileSync(f + '.json', JSON.stringify({ text: p.text, voice: v })); console.log(f); } }
else if (what === 'speech') {
  const c = await start(); for (const v of who(dir)) {
    const L = await c.prepare(SPEECH[v], gb(v)), W = [], T = { dur: 0, ph: [], words: [], env: [], f0: [] }, pad = s => { const n = Math.round(s * 100); W.push(new Float32Array(n * RATE / 100)); T.env.push(...Array(n).fill(0)); T.f0.push(...Array(n).fill(0)); T.dur += n / 100; }, gap = .3;
    pad(.45); for (const [i, p] of L.entries()) { const { wave, track } = await c.speak(p, v, { seed: TAKES[v]?.[i] }); if (i) pad(gap); const n = Math.ceil(wave.length / 240) * 240, w = new Float32Array(n), o = T.dur; w.set(wave); W.push(w); T.ph.push(...(i ? [['.', o - gap, o, 0]] : []), ...track.ph.map(([s, a, b, k, r]) => [s, a + o, b + o, k, ...(r ? [r + o] : [])])); T.words.push(...track.words.map(([x, a, b]) => [x, a + o, b + o])); T.env.push(...track.env); T.f0.push(...track.f0); T.dur += n / RATE; } pad(.4);
    const x = new Float32Array(W.reduce((a, w) => a + w.length, 0)); let o = 0; for (const w of W) { x.set(w, o); o += w.length; } const mp3 = `${out}speech_${v}.mp3`, r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '64k', mp3], { input: Buffer.from(x.buffer) }); if (r.status) throw new Error(r.stderr + ''); const b64 = a => Buffer.from(Uint8Array.from(a, v => Math.min(255, v))).toString('base64');
    writeFileSync(`${out}speech_${v}.json`, JSON.stringify({ text: SPEECH[v], dur: q(T.dur), hz: 100, ph: T.ph.map(([s, a, b, k, r]) => [s, q(a), q(b), k, ...(r ? [q(r)] : [])]), words: T.words.map(([s, a, b]) => [s, q(a), q(b)]), env: b64(T.env), f0: b64(T.f0.map(f => Math.round(f / 2))) })); console.log(v, 'speech', T.dur.toFixed(2), 's', statSync(mp3).size, 'bytes');
  }
}
