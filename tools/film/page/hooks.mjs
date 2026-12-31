// Lets Node import modules from the local test server by address.
const cache = new Map();
const get = async u => { if (cache.has(u)) return cache.get(u); let r; for (let k = 0; ; k++) try { r = await fetch(u); break; } catch (e) { if (k >= 4) throw e; await new Promise(q => setTimeout(q, 150 * (k + 1))); } if (!r.ok) throw new Error(`${r.status} ${u}`); const t = await r.text(); cache.set(u, t); return t; };
const local = s => /^http:\/\/localhost(:\d+)?\//.test(s);
export async function resolve(s, c, next) {
  if (local(s)) return { url: s, shortCircuit: true, format: 'module' };
  if (c.parentURL && local(c.parentURL) && /^[./]/.test(s)) return { url: new URL(s, c.parentURL).href, shortCircuit: true, format: 'module' };
  return next(s, c);
}
export async function load(u, c, next) {
  if (!local(u)) return next(u, c); let source = await get(u);
  if (u.includes('/vendor/')) source = 'const process = undefined;\n' + source.replaceAll('globalThis.process', 'globalThis.__none');
  if (u.includes('/photo/hairmatch.js')) source = 'const performance = { now: () => 0 };' + source;
  return { format: 'module', source, shortCircuit: true };
}
