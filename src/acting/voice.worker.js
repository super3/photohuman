// Keeps the voice model off the page's thread. Messages in: {id, op, args}; out: {id, ok, value} | {id, error} | {progress}.
import { VoiceCore } from './voice.core.js';
let core; const ops = { init: (base, vendor) => { core = new VoiceCore(base, vendor); }, load: () => core.load(p => postMessage({ progress: p })), prepare: (...a) => core.prepare(...a), warm: v => core.warm(v), speak: (...a) => core.speak(...a), stop: () => core.stop() };
onmessage = async ({ data: { id, op, args } }) => { try { const value = await ops[op](...args); postMessage({ id, ok: true, value }, value?.wave ? [value.wave.buffer] : []); } catch (e) { postMessage({ id, error: String(e?.message || e) }); } };
