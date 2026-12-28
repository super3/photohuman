// Reads the anatomy and moves it into the present person, away from the page's main thread: 1 to 2 s the first time, a few tenths for every later shape.
// First message {base, mesh: plain(human)}; answer {an: forChip()}. Then {id, state: state(human)}; answer {id, rest, places}. Or {id, swell: what src/motion/flesh.js knows of the skin}; answer {id, swell}. Whatever goes wrong comes back as {error}.
import { fetchAnatomy, decode, Fit, atOnce, forChip, places } from './anatomy.js';
import { download } from '../core/gl.js';
let start = null; const wrong = (e, id) => self.postMessage({ id, error: String(e.stack || e), missing: !!e.missing });
self.onmessage = async ({ data: { base, mesh, id, state, swell } }) => {
  if (mesh) { start = fetchAnatomy(base, download).then(([meta, bytes]) => { const an = atOnce(decode(meta, bytes)), chip = forChip(an), fit = new Fit(mesh, an); self.postMessage({ an: chip }, [chip.idx, chip.wgt, chip.dir].map(a => a.buffer).concat(chip.look)); atOnce(fit.bind()); return fit; }); start.catch(wrong); return; }
  try { const fit = await start; if (swell) { const o = atOnce(fit.swell(swell)); self.postMessage({ id, swell: o }, [o.buffer]); return; } atOnce(fit.run(state)); const rest = fit.an.rest.slice(), p = places(fit.an); self.postMessage({ id, rest, places: p }, [rest.buffer, p.buffer]); } catch (e) { wrong(e, id); }
};
self.postMessage({ hello: true });
