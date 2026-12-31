// What the demo needs before its scenes can be drawn, made with the app's own code: Mei from her photo (mei.v8), what the app measured on that photo (scan.v8), and the spoken line (voice.f32, track.json).
import { fs, v8 } from './kit.mjs'; import { LINE, REPO } from './plan.mjs';
const photo = () => new File([fs.readFileSync(REPO + '/tools/people/references/mei.jpg')], 'p.jpg', { type: 'image/jpeg' }), figure = () => -1; // -1: Woman, as clicked in the scene
export async function run(engine, o) {
  if (o.scene === 'person') {
    let was; await engine.people.fromPhoto(photo(), { figure, onStep: n => { if (n !== was) console.log(was = n); } }); const p = { ...await engine.people.figure() }; for (const k of ['albedo', 'relief']) p[k] = Buffer.from(await p[k].arrayBuffer());
    fs.writeFileSync(o.out + '/mei.v8', v8.serialize({ person: p })); return 'mei.v8';
  }
  if (o.scene === 'scan') {
    const ctl = new AbortController(), S = {}; await engine.people.fromPhoto(photo(), { signal: ctl.signal, figure, onStep: (n, { photo, face, fit, points } = {}) => {
      if (photo && !S.photo) S.photo = [photo.width, photo.height]; if (face?.box && !S.box) S.box = [...face.box]; const p = points || face?.points?.p || face?.points; if (p?.length > 200 && !S.points) S.points = Float32Array.from(p);
      if (fit && !S.fit) { S.fit = { posed: Float32Array.from(fit.posed), size: [...fit.size], K: [...fit.K], lm2d: fit.lm2d && Float32Array.from(fit.lm2d) }; ctl.abort(); } } }).catch(e => { if (!S.fit) throw e; });
    if (!S.photo || !S.box || !S.points || !S.fit) throw new Error('the app did not tell all it measured: ' + Object.keys(S)); fs.writeFileSync(o.out + '/scan.v8', v8.serialize(S)); return 'scan.v8';
  }
  const at = d => new URL(d, globalThis.__base).href, { VoiceCore } = await import(at('src/acting/voice.core.js')), V = new VoiceCore(at('assets/voice/'), at('vendor/phonon/'), () => {}); V.onPage = true; await V.load(() => {}); const L = await V.prepare(LINE, false); await V.warm?.('harper'); const wave = [], tracks = [];
  for (const p of L) { const r = await V.speak(p, 'harper', { speed: 1, rate: 48000 }); tracks.push({ track: r.track }); wave.push(Buffer.from(r.wave.buffer, r.wave.byteOffset, r.wave.byteLength)); } if (L.length !== 1) throw new Error('the line has to be one sentence for the app');
  fs.writeFileSync(o.out + '/voice.f32', wave[0]); fs.writeFileSync(o.out + '/track.json', JSON.stringify(tracks, (k, v) => ArrayBuffer.isView(v) ? { __t: v.constructor.name, a: [...v] } : v)); return 'voice.f32, ' + (wave[0].length / 192000).toFixed(2) + ' s';
}
