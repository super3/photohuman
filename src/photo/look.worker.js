// Reads hair, beard, brows and eyes off the page's main thread. One message (see readLook in look.js); answers {fraction}... and {look}.
import { guessLook, matchHair } from './look.js';
self.onmessage = ({ data: { photo, fit, masks, skin, rig, budget } }) => {
  try { const it = matchHair(guessLook(photo, fit, masks, skin, rig), fit, masks, rig, { budget }); let s; while (!(s = it.next()).done) if (s.value) self.postMessage({ fraction: s.value }); self.postMessage({ look: s.value }); } catch (e) { self.postMessage({ error: String(e?.stack || e) }); }
};
self.postMessage({ hello: true });
