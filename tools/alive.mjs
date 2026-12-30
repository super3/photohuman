// The body in plain node as the app moves it: src/motion.js, the acting (breath, gaze, posture), feet and skeleton together, without a graphics chip. For tests.
// const h = await human(); await person(h, 'rosa'); const { M, step } = await alive(h); M.play('walk'); await step(); await step(1 / 30);
import { readFile } from 'fs/promises'; import { Motion } from '../src/motion.js'; import { Acting } from '../src/acting/acting.js';
const assets = new URL('../assets/', import.meta.url), wait = () => new Promise(r => setImmediate(r)); globalThis.document ||= { hidden: false, addEventListener() { }, createElement: () => ({ style: {}, addEventListener() { } }) };
/** need: movements that are fetched before it begins; the others come when they are asked for. */
export async function alive(h, need = []) {
  h.feet = null; h.pose.fill(0); globalThis.fetch = async u => new Response(await readFile(new URL(String(u), assets))); const at = [0, 1.2, 4], e = { human: h, base: '', params: {}, ground: { stand: 1 }, eyePos: at, people: { current: { id: 'x' } }, camPos: () => at, addDefaults(d) { for (const k in d) this.params[k] = { ...d[k], ...this.params[k] }; }, addModule: m => m, env: {}, gl: h.gl, prefix: '', addMaterial() { }, removeMaterial() { } };
  e.acting = new Acting(e); const M = e.motion = new Motion(e); await M.load(); for (const id of need) if (M.list.some(m => m.id === id)) await M.r.need(id); let n = 0;
  return { M, e, wait, /** One picture. Now and then the promises of the movements get their turn. */ async step(dt = 1 / 60) { M.update(e, dt); e.acting.update(e, dt); h.keep(); h.feet.apply(); h._rig(); if (++n % 4 === 0) await wait(); } };
}
