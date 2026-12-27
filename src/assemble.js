// Creates every module in order; one that fails is reported and skipped. `only` limits the set for tests, e.g. ['skin','eyes'].
import { createClay } from './materials/clay.js';
export const MODULES = { people: './people.js', skin: './materials/skin.js', eyes: './materials/eyes.js', hair: './hair/hair.js', clothes: './clothes.js', motion: './motion.js', acting: './acting/acting.js', glasses: './glasses.js', earrings: './earrings.js', muscles: './muscles.js' };
/** One lost file is asked for again. Safari remembers an address that failed and answers from memory, so the last try has another ending. */
async function fetchPart(url) { let lost; for (const end of ['', '', '?again']) try { return await import(url + end); } catch (e) { lost ||= e; await new Promise(r => setTimeout(r, 800)); } throw lost; }
export async function assemble(engine, { only, onProgress, onStage = () => {}, person } = {}) {
  await engine.init(onProgress); engine.failed = {}; engine.moduleOrder = Object.keys(MODULES).filter(k => !only || only.includes(k));
  const src = await Promise.all(engine.moduleOrder.map(k => fetchPart(MODULES[k]).catch(e => { engine.failed[k] = e; console.warn(`module ${k}: ${e.message}`); })));
  for (let i = 0; i < src.length; i++) { const k = engine.moduleOrder[i]; if (!src[i]) continue; onStage(k); try { engine[k] = await src[i].create(engine); } catch (e) { engine.failed[k] = e; console.warn(`module ${k}: ${e.stack || e}`); } }
  if (!engine.skin) engine.addMaterial(createClay(engine, ['skinHead', 'skinBody'])); if (!engine.eyes) engine.addMaterial(createClay(engine, ['eyeInL', 'eyeInR', 'teeth', 'tongue'], [.6, .6, .6]));
  if (engine.people?.list.length) { onStage('person'); await bringIn(engine, person || engine.people.list[0].id); }
  engine.controls = engine.moduleOrder.flatMap(k => engine[k]?.controls || []);
}
/** Shows the person asked for; a download may fail once. After that somebody else is better than nobody, and engine.failed.person says who is missing. */
async function bringIn(engine, id) {
  const P = engine.people, first = P.list.find(x => x.id === id)?.id || id, rest = P.list.filter(x => x.id !== first && !x.local).slice(0, 2).map(x => x.id); let lost = null;
  for (const k of [first, first, ...rest]) try { await P.load(k); if (lost && k !== first) engine.failed.person = lost; return; } catch (e) { lost ||= Object.assign(new Error(e?.message || String(e), { cause: e }), { id: first }); console.warn(`person ${k}: ${e?.stack || e}`); await new Promise(r => setTimeout(r, 700)); }
  engine.failed.person = lost;
}
