// The body in plain node, without a graphics chip: for tests and tools that only need shape, skeleton and weights.
// const { human, person, garment } = await import('./nogl.mjs'); const h = await human(); await person(h, 'kenji'); const g = await garment(h, 'jeans'); h.shape(); h._rig(); h.posed(i)
import { readFile } from 'fs/promises'; import path from 'path'; import { fileURLToPath } from 'url'; import { Human, unpack } from '../src/core/human.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), read = async f => { const b = await readFile(path.join(root, 'assets', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, json = async f => JSON.parse(await readFile(path.join(root, 'assets', f)));
/** A graphics context that does nothing: constants are numbers, whatever is made is an empty object. */
const gl = () => new Proxy({ canvas: { width: 1, height: 1 }, FRAMEBUFFER_COMPLETE: 36053, INVALID_INDEX: 4294967295 }, { get: (t, k) => k in t ? t[k] : /^[A-Z0-9_]+$/.test(String(k)) ? (t[k] = [...String(k)].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)) : k === 'getProgramParameter' ? (p, q) => q === t.ACTIVE_UNIFORMS ? 0 : true : k === 'checkFramebufferStatus' ? () => t.FRAMEBUFFER_COMPLETE : k === 'getUniformBlockIndex' ? () => t.INVALID_INDEX : () => ({}) });
export async function human() {
  const web = globalThis.fetch; globalThis.fetch = async u => new Response(await read(String(u))); try { const h = new Human(gl(), ''); await h.load(); return h; } finally { globalThis.fetch = web; }
}
/** Somebody from assets/people, with their own sliders. */
export async function person(h, id) {
  const e = (await json('people/index.json')).find(p => p.id === id), b = await read('people/' + e.mesh), n = h.nBody * 3, q = new Int16Array(b, 0, n), f = new Float32Array(b, Math.ceil(n / 2) * 4, 56), { body = {}, face = {} } = e.params;
  for (const k in h.sliders.body) h.setBody(k, body[k] || 0); for (const k in h.sliders.face) h.setFace(k, face[k] || 0); h.setPerson({ base: Float32Array.from(q, x => x * e.scale), joints: f.slice(0, 48), eyes: [[...f.slice(48, 52)], [...f.slice(52, 56)]] }); return e;
}
/** Puts on a garment as it was draped, halfway between the man's and the woman's. */
export async function garment(h, id) {
  const m = (await json('garments/index.json'))[id], a = unpack(m, await read(`garments/${id}.bin`)), g = { ...a, id, meta: m, n: m.n, base: Float32Array.from(a.pos, (x, i) => (a.posF ? (x + a.posF[i]) / 2 : x) + m.centre[i % 3]), bindWgt: Float32Array.from(a.bindWgt, x => x / 65535) }; h.addGeometry(g); return g;
}
/** The real wardrobe (src/clothes.js) round such a body: clothes are fitted to the build as in the browser, pictures are left out. `wear({ top, bottom, shoes })` changes them. */
export async function wardrobe(h) {
  globalThis.Image ||= class { width = 1; height = 1; async decode() { } }; globalThis.fetch = async u => new Response(await read(String(u))); const engine = { gl: h.gl, human: h, base: '', params: {}, addDefaults(d) { for (const k in d) this.params[k] = { ...d[k] }; }, addMaterial() { }, addModule() { } }, c = await (await import('../src/clothes.js')).create(engine);
  return { c, engine, async wear(o) { Object.assign(engine.params.clothes, o); c.update(); await c.busy(); h.shape(); } };
}
/** Where vertex v is with the fingers as they are now: human.posed() leaves them at ease. */
export function fingered(h, v, q = [0, 0, 0]) { const o = v * 4, c = h.cur, b = c[o + 3], was = [c[o], c[o + 1], c[o + 2]]; if (b) { const f = h.fingers[was[0] > 0 ? 0 : 1] * h.curlScale; c[o] += ((b & 255) - 128) * f; c[o + 1] += ((b >> 8 & 255) - 128) * f; c[o + 2] += ((b >> 16) - 128) * f; } h.posed(v, q); c.set(was, o); return q; }
/** How far flesh moves every point of body and clothes in the rest pose, as the shader works it out (FLESH in src/core/human.js). S: a Soft of src/motion/flesh.js whose `f` is up to date. */
export function swung(h, S, covered) {
  const { data: D, way, f: { soft: X, lift: L } } = S, o = new Float32Array(h.nGeo * 3), N = X.length / 2, put = (at, { g, l, region, share }, way, n) => { for (let i = 0; i < n; i++) for (let c = i * 2; c < i * 2 + 2; c++) { const s = share[c] / 255, r = region[c] * 3, up = l[c] * 2.5e-5 * L[g[c]]; for (let k = 0; k < 3; k++) o[(at + i) * 3 + k] += up * way[i * 3 + k] + s * (X[r + k] + s * X[N + r + k]); } };
  put(0, D, way, h.nBody); for (const g of h.extras) { const c = g.flesh ||= covered(D, way, h.template, g, h.a.ring); put(g.off, c, c.way, g.n); } return o;
}
