// Grows hair off the page's main thread. First message: {mesh}; then jobs {id, shape?, layers}.
import { Groomer, transfers } from './groom.js';
let G = null;
self.onmessage = ({ data: m }) => {
  try {
    if (m.mesh) { G = new Groomer(m.mesh); return self.postMessage({ hello: true }); }
    const it = G.build(m); let s; do s = it.next(); while (!s.done); self.postMessage({ id: m.id, result: s.value }, transfers(s.value));
  } catch (e) { self.postMessage({ id: m.id, error: String(e.stack || e) }); }
};
