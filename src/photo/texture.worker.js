// Runs texture.js away from the page's thread: one job in, progress and one skin out.
import { bake } from './texture.js';
self.onmessage = ({ data: job }) => {
  try { const it = bake(job); let s; while (!(s = it.next()).done) self.postMessage({ fraction: s.value }); self.postMessage({ skin: s.value }, [s.value.albedo.buffer, s.value.relief.buffer]); }
  catch (e) { self.postMessage({ error: String(e.message || e), code: e.code }); }
};
self.onmessageerror = () => self.postMessage({ error: 'out of memory' }); // the job did not fit in here
self.postMessage({ hello: true });
