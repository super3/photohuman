// The photo's heavy work away from the page: finding faces and fitting the head. detect.js talks to it, or imports `work` when the browser allows no workers.
import { Nets, photoError } from './glr.js'; import { find } from './detect.js'; import { Head, body, fit } from './fit.js';
let K = null; const kit = base => { if (K?.base === base) return K; const once = f => { let p; return () => p ||= f().catch(e => { p = null; throw e; }); }; return K = { base, nets: new Nets(base), head: once(() => Head.load(base)), body: once(() => body(base)) }; };
/** Lets go of the networks and the model. */
export async function drop() { const k = K; K = null; await k?.nets.free(); }
/** op: 'warm' | 'find' | 'fit' */
export async function work(op, photo, args, base, tell = () => {}, gone = () => false) {
  const k = kit(base); if (op === 'warm') { k.nets.on = tell; await Promise.all([k.nets.finder(), k.nets.points(), k.nets.info(), k.head()]); return true; }
  if (op === 'find') { for (const f of [k.head, k.body]) f().catch(() => {}); k.nets.points().catch(() => {}); let top = 0; const up = f => { if (f > top) tell(top = f); }; k.nets.on = f => up(f * .5); return find(k.nets, photo, up, gone); } return fit(k, photo, args, tell, gone);
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let kept = null, key = 0; const cut = new Set(); let line = Promise.resolve();
  self.onmessage = ({ data: d }) => { if (d.ping) return self.postMessage({ pong: 1 }); if (d.cancel) return cut.add(d.cancel); if (d.photo) { kept = d.photo; key = d.key; } const photo = d.key === key ? kept : null; if (d.op === 'fit') kept = null; // the fit is the last to need it
    line = line.then(async () => { try { if (cut.has(d.id)) throw photoError('cancelled'); if (!photo && d.op !== 'warm') throw new Error('no photo'); const out = await work(d.op, photo, d.args, d.base, at => self.postMessage({ id: d.id, at }), () => cut.has(d.id)); self.postMessage({ id: d.id, out }, out?.base ? [out.base.buffer, out.posed.buffer] : []); } catch (e) { self.postMessage({ id: d.id, code: e.code && typeof e.code === 'string' ? e.code : 'failed', text: String(e.cause?.stack || e.stack || e) }); } }); };
}
