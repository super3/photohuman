// People: the built-in cast (assets/people) and, beside it, the people made from photos on this device (src/photo/person.js, kept in IndexedDB).
// Loads a person's shape, skin textures and settings, hands them to every module, and blends two people. Local people always wear a top and trousers.
import { fetchBytes } from './core/human.js';
import { F, download, imageTexture, freeTex, target, freeTarget, sampling, Program, FULL_VS, fullscreen } from './core/gl.js';
import { Shelf } from './photo/shelf.js';
const KEEP = 3; // people whose textures stay on the GPU
export async function create(engine) {
  const base = engine.base + 'people/', gl = engine.gl, H = engine.human, shelf = new Shelf(), cache = new Map(), ears = [], gone = new Map(), others = k => (engine.moduleOrder || []).filter(x => x !== 'people' && engine[x]?.setPerson);
  const mine = shelf.cards(), [list, first] = await Promise.all([download(base + 'index.json', r => r.json()), Promise.race([mine, new Promise(r => setTimeout(r, 1200, null))])]); let late = null;
  const get = e => {
    let p = cache.get(e.id); if (p) cache.delete(e.id); else p = (e.local ? local(e) : shipped(e)).catch(x => { cache.delete(e.id); throw x; }); cache.set(e.id, p); return p;   // most recently used last
  };
  const shipped = async e => {
    const [buf, albedo, relief] = await Promise.all([fetchBytes(base + e.mesh), imageTexture(gl, base + e.albedo, { srgb: true, aniso: 8 }), imageTexture(gl, base + e.relief, { aniso: 8 })]);
    const n = H.nBody * 3, q = new Int16Array(buf, 0, n), o = Math.ceil(n * 2 / 4) * 4, f = new Float32Array(buf, o, 56), b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = q[i] * e.scale;
    return { ...e, base: b, joints: f.slice(0, 48), eyes: [Array.from(f.slice(48, 52)), Array.from(f.slice(52, 56))], tex: { albedo, relief } };
  };
  const NOW = H.meta.stance ?? 0, MOVES = [2]; // stances of earlier versions that assets/from<stance>.bin can carry over
  /** Somebody kept by an earlier version, on the body as it is today (the arms hang closer now). Done once, then stored like that; the shape itself stays the same. */
  const renew = async (e, d) => {
    const n = H.nBody * 3, m = await fetchBytes(`${engine.base}from${e.stance}.bin`), v = new Int16Array(m, 0, n), j = new Float32Array(m, Math.ceil(n / 2) * 4, 48), o = { ...d, base: Float32Array.from(d.base, (x, i) => x + v[i] * 1e-6), joints: Float32Array.from(d.joints, (x, i) => x + j[i]) };
    const B = { ...e.params?.body }; for (const k in H.meta.bodyGain || {}) if (B[k] > 0) B[k] /= H.meta.bodyGain[k]; e.params = { ...e.params, body: B }; e.stance = NOW; e.data = o; if (e.saved) shelf.put(e, o).catch(() => { e.saved = false; }); /* not stored: the old form stays as it is, and is carried over again next time */ return o;
  };
  const local = async e => {
    let d = e.data || await shelf.body(e.id); if (d.base.length === H.nBody * 3 && (e.stance ?? 0) !== NOW) d = await renew(e, d); if (d.base.length !== H.nBody * 3) throw new Error('made with another version of the body'); const t = await Promise.allSettled([blobTexture(gl, d.albedo, true), blobTexture(gl, d.relief, false)]), bad = t.find(x => x.reason);
    if (bad) { for (const x of t) freeTex(gl, x.value); throw bad.reason; } const p = { ...e, base: d.base, joints: d.joints, eyes: d.eyes, tex: { albedo: t[0].value, relief: t[1].value } }; delete p.data; return p;
  };
  const free = id => { const pr = cache.get(id); cache.delete(id); pr?.then(p => { freeTex(gl, p.tex.albedo); freeTex(gl, p.tex.relief); }, () => {}); };
  let pMix = null, mixed = null, queued = null;
  const lerp = (a, b, t) => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] + (b[i] - a[i]) * t; return o; };
  const mixTex = (a, b, t) => {                      // two render targets are reused; the sRGB one encodes and decodes by itself
    pMix ||= new Program(gl, 'blend people', FULL_VS, `precision highp float; in vec2 vUV; out vec4 o; uniform sampler2D tA,tB; uniform float uT; void main(){o=mix(textureLod(tA,vUV,0.),textureLod(tB,vUV,0.),uT);}`);
    const w = a.albedo.w, h = a.albedo.h; if (!mixed || mixed.w !== w) { mixed && [mixed.al, mixed.re].forEach(x => freeTarget(gl, x)); mixed = { w, al: target(gl, w, h, ['SRGB8']), re: target(gl, w, h, ['RGBA8']) }; }
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); for (const [rt, k] of [[mixed.al, 'albedo'], [mixed.re, 'relief']]) { fullscreen(gl, pMix, rt, { tA: a[k], tB: b[k], uT: t }); sampling(gl, rt.tex[0], { filter: 'mip', aniso: 8 }); }
    return { albedo: mixed.al.tex[0], relief: mixed.re.tex[0] };
  };
  /** Hands a person to every module in turn; stops as soon as somebody else is wanted. */
  const tell = async (p, wanted) => { for (const k of others()) { if (!wanted()) return false; try { await engine[k].setPerson(p); } catch (e) { console.warn(`${k}: ${e.stack || e}`); } } return wanted(); };
  const looks = () => Object.keys(engine.defaults || {}).filter(k => k !== 'acting'), say = () => { self.version++; for (const f of ears) try { f(self); } catch (e) { console.warn(e); } };
  // ---- people from photos wear clothes, whatever the settings say ----
  const isLocal = id => !!id && !!list.find(x => x.id === id)?.local, wore = {}; let bare = false, mask = null;
  const clothed = () => !!self.current && (!!self.current.local || !!self.blended && isLocal(self.blended.id)), kindOf = id => engine.clothes?.garments?.[id]?.kind;
  function dress() {
    if (!clothed()) { if (bare) { bare = false; const w = engine.clothes?.worn || []; H.setHidden(w.length ? engine.clothes.mask : null); } return; }
    const c = engine.params.clothes, d = engine.defaults?.clothes || {}; if (c) for (const k of ['top', 'bottom']) { if (kindOf(c[k]) === k) wore[k] = c[k]; else if (engine.clothes || c[k] === 'none') c[k] = wore[k] || d[k]; }
    // cloth missing (still loading, or its download failed): the body below the collar is not drawn at all
    const w = engine.clothes?.worn || [], ok = ['top', 'bottom'].every(k => w.some(g => g.def?.kind === k)); if (ok) { bare = false; return; } if (engine.params.layers) engine.params.layers.wire = 0;
    if (!bare || H.range.skinBody.count !== bare) { if (!mask) { mask = new Uint8Array(H.nBody); for (let i = 0; i < mask.length; i++) mask[i] = H.template[i * 3 + 1] < 1.445 ? 1 : 0; } H.setHidden(mask); bare = H.range.skinBody.count || -1; }
  }
  /** The settings of whoever is on screen, as they are now. */
  const look = e => ({ ...e.params, ...Object.fromEntries(looks().map(k => [k, structuredClone(engine.params[k])])), face: { ...H.sliders.face }, body: { ...H.sliders.body } });
  let came = null; // the same as text, when the person came on screen or was last written down
  /** What the visitor changed on a local person stays with that person. `first` keeps what was read from the photo, so that Reset still leads back to it. */
  const remember = () => { const c = self.current, e = c?.local && list.find(x => x.id === c.id); if (!e) return; const p = look(e), s = JSON.stringify(p); if (s === came) return; came = s; c.first = e.first ||= e.params; e.params = p; if (e.saved) shelf.card(e).catch(() => {}); };
  /** Small picture for somebody who has none yet (their making was cut short). */
  const face = async e => { if (self.current?.id !== e.id || e.thumb || self.making || engine.photo) return; try { const b = await (await import('./photo/person.js')).portrait(engine); if (b && self.current?.id === e.id) await self.setThumb(e.id, b); } catch (x) { console.info('people: ' + x.message); } };
  const self = {
    list, current: null, loading: null, blended: null, blending: false, version: 0, making: null,
    /** 'ok', or why people are only kept for this visit: 'blocked' (private window, storage off) or 'full'. */
    get storage() { return shelf.state; },
    /** The people stored here could not be read: there may be more than the list shows. */
    get unread() { return !!shelf.unread; },
    /** f(people) runs whenever the list changes. */
    on(f) { ears.push(f); return () => { const i = ears.indexOf(f); if (i >= 0) ears.splice(i, 1); }; },
    /** Switches to a person. keep: true keeps the current look settings instead of the person's own. */
    async load(id, { keep = false } = {}) {
      if (late && !list.some(x => x.id === id) && /^my-/.test(id || '')) await late; const e = list.find(x => x.id === id) || list[0], token = self.loading = Symbol(e.id), wanted = () => self.loading === token, p = await get(e); if (!wanted()) return self.current; // a newer choice won
      if (self.current?.id !== e.id) remember(); const S = e.params || p.params; if (!keep) { for (const k in H.sliders.face) H.setFace(k, S?.face?.[k] || 0); for (const k in H.sliders.body) H.setBody(k, S?.body?.[k] || 0); const { face, body, ...rest } = structuredClone(S || {}), { acting, ...look } = structuredClone(engine.defaults || {}); for (const p of [look, rest]) delete p.clothes?.moving; /* a matter of the machine, not of the person */ engine.set(look); engine.set(rest); }   // start from the plain defaults so nothing of the last person sticks
      self.blended = null; H.setPerson(p); self.current = Object.assign(p, { name: e.name, params: S, first: e.first }); engine.reset = true; dress(); came = e.local && !keep ? JSON.stringify(look(e)) : null; await tell(p, wanted); if (wanted()) { self.trim(); if (e.local && !e.thumb) setTimeout(face, 2500, e); } return p;
    },
    /** Moves the current person's face and skin towards another person. amount 0..1; id null undoes it. Fast repeated calls collapse into the last one. */
    async blend(id, amount = .5) {
      queued = { id, amount: Math.min(1, Math.max(0, +amount || 0)) }; if (self.blending) return self.running; self.blending = true;
      return self.running = (async () => { try { while (queued) { const q = queued; queued = null; await self._blend(q); } } finally { self.blending = false; } })();
    },
    async _blend({ id, amount }) {
      const A = self.current; if (!A) return; const wanted = () => self.current === A && !queued, e = id && id !== A.id && list.find(x => x.id === id); if (!e) { if (self.blended) { self.blended = null; H.setPerson(A); await tell(A, wanted); self.trim(); } return; }
      const B = await get(e); if (self.current !== A) return; self.blended = { id, amount }; dress();
      const p = { ...A, base: lerp(A.base, B.base, amount), joints: lerp(A.joints, B.joints, amount), eyes: A.eyes.map((x, i) => x.map((v, k) => v + (B.eyes[i][k] - v) * amount)), tex: mixTex(A.tex, B.tex, amount), folds: A.local || B.local, blend: { id, amount } };
      H.setPerson(p); await tell(p, wanted); if (!queued) self.trim(); await new Promise(r => setTimeout(r));
    },
    thumb: e => e.local ? e.thumbURL || '' : base + e.thumb,
    /** Drops the textures of people not used lately. */
    trim() { for (const id of [...cache.keys()]) { if (cache.size <= KEEP) break; if (id !== self.current?.id && id !== self.blended?.id) free(id); } },

    // ---- people made from photos; see docs/PHOTO.md ----
    /** Makes a person from a photo, shows them and keeps them on this device. A second call replaces one that is still running. */
    async fromPhoto(source, opts = {}) {
      const before = self.making, ctl = new AbortController(), job = self.making = { ctl }; before?.ctl.abort(); const stop = () => ctl.abort(); if (opts.signal?.aborted) stop(); opts.signal?.addEventListener('abort', stop);
      job.done = (async () => { await before?.done.catch(() => {}); const m = await import('./photo/person.js'); return m.fromPhoto(engine, source, { ...opts, signal: ctl.signal }); })();
      try { return await job.done; } finally { opts.signal?.removeEventListener('abort', stop); if (self.making === job) self.making = null; }
    },
    /** Puts a finished person on the list. d: {name, params, base, joints, eyes, albedo, relief, thumb, notes}. */
    async add(d) {
      for (const g of Object.values(d.params || {})) for (const k in g) if (g[k] == null || Number.isNaN(g[k])) delete g[k]; // a gap would spread through the shaders
      const used = new Set(list.map(x => x.name)); let k = 1; while (used.has(`Person ${k}`)) k++; const { base: b, joints, eyes, albedo, relief, thumb, ...rest } = d, e = { id: 'my-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: `Person ${k}`, blurb: 'Made from a photo', local: true, made: new Date().toISOString(), stance: H.meta.stance, ...rest, thumb, data: { base: b, joints, eyes, albedo, relief }, saved: false };
      if (thumb) e.thumbURL = URL.createObjectURL(thumb); list.push(e); say(); await self.keep(e.id); return e;
    },
    /** Stores a local person, or tries again after storage was full. Resolves to true when it is safe on the device. */
    async keep(id) { const e = list.find(x => x.id === id && x.local); if (!e) return false; if (!e.saved && e.data) { try { await shelf.put(e, e.data, () => list.includes(e)); if (list.includes(e)) e.saved = true; else await shelf.drop(id); } catch (x) { console.info('people: kept for this visit only, ' + (x?.name || x)); } say(); } return e.saved; },
    /** New small portrait (Blob) for a local person. */
    async setThumb(id, blob) { const e = list.find(x => x.id === id && x.local); if (!e || !blob) return; const old = e.thumbURL; e.thumb = blob; e.thumbURL = URL.createObjectURL(blob); if (old) setTimeout(() => URL.revokeObjectURL(old), 2000); if (e.saved) await shelf.card(e).catch(() => {}); say(); },
    /** Writes down what the visitor has changed on the person on screen. Not while something else borrows the settings (the build-up). */
    remember,
    /** Is somebody stored on this device? */
    has: id => shelf.has(id),
    /** lost(entry), if set, is called instead of remove() when another tab has deleted somebody: the interface has to show somebody else first. */
    lost: null,
    async rename(id, name) { const e = list.find(x => x.id === id && x.local), n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!e || !n) return null; e.name = n; if (self.current?.id === id) self.current.name = n; if (e.saved) await shelf.card(e).catch(() => {}); say(); return e; },
    /** Deletes a local person from this device. restore(id) brings them back until the page is closed. Resolves to null, with the person still on the list, if the device did not delete them. there: another tab has done it already. */
    async remove(id, { there = false } = {}) {
      const i = list.findIndex(x => x.id === id && x.local); if (i < 0) return null; const e = list[i], was = self.current?.id === id, kept = e.saved; if (was && !there) remember(); if (self.blended?.id === id) await self.blend(null); if (!e.data && !there) try { e.data = await shelf.body(id); } catch { /* damaged: nothing to bring back */ }
      const at = list.indexOf(e); if (at < 0) return null; list.splice(at, 1); e.saved = false; if (e.data && !there) gone.set(id, { e, at }); // from here on nothing writes them any more
      try { if (!there) await shelf.drop(id); } catch (x) { console.warn(x); if (kept && !list.includes(e)) { gone.delete(id); e.saved = true; list.splice(Math.min(at, list.length), 0, e); say(); return null; } } // somebody who was never stored is gone all the same
      if (was && self.current?.id === id) await self.load(list[Math.min(at, list.length - 1)].id); free(id); say(); if (shelf.state === 'full') for (const x of list.filter(x => x.local && !x.saved)) self.keep(x.id); /* there may be room for them now */ return e;
    },
    /** Takes a local person off the device at once although they are still on screen; keep(id) stores them again. */
    async unkeep(id) { const e = list.find(x => x.id === id && x.local); if (e?.saved) try { e.data ||= await shelf.body(id); await shelf.drop(id); e.saved = false; } catch (x) { console.warn(x); } },
    async restore(id) { const g = gone.get(id); if (!g) return null; gone.delete(id); list.splice(Math.min(g.at, list.length), 0, g.e); say(); await self.keep(id); return g.e; },
    update() { dress(); },
    controls: [],
  };
  const shelve = cards => { for (const c of cards || []) if (!list.some(x => x.id === c.id) && [NOW, ...MOVES].includes(c.stance ?? 0)) /* fits the body as it is now, or can be made to */ list.push({ ...c, local: true, saved: true, thumbURL: c.thumb ? URL.createObjectURL(c.thumb) : '' }); };
  if (first) shelve(first); else late = mine.then(c => { shelve(c); late = null; say(); }); // a slow disk never holds up the start
  shelf.listen(id => { const e = list.find(x => x.id === id && x.local); if (e) (self.lost ? self.lost(e) : self.remove(id, { there: true })).catch(x => console.warn(x)); });
  engine.addModule(self); return self;
}
async function blobTexture(gl, blob, srgb) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), [i, f, t] = F[srgb ? 'SRGB8' : 'RGBA8'], tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl[i], gl[f], gl[t], bmp);
  const o = { tex, target: gl.TEXTURE_2D, w: bmp.width, h: bmp.height, fmt: srgb ? 'SRGB8' : 'RGBA8' }; bmp.close(); sampling(gl, o, { filter: 'mip', aniso: 8 }); return o;
}
