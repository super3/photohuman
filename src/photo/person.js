// From a photo to a person: read the file, find the faces, fit the head, separate hair and skin, make the skin pictures, choose hair and colours, show the person.
// Everything stays on this device; the photo itself is dropped as soon as the person exists. Can be cancelled at any moment.
export const MAX = 2048, SMALL = 80; const { min, max, round, floor, ceil, hypot } = Math, CODES = ['unreadable', 'no-face', 'too-small', 'too-turned', 'covered', 'cut-off', 'model', 'memory', 'failed', 'cancelled', 'not-side'];
const TEXT = {
  unreadable: 'This file could not be opened as a picture. Try a JPEG or PNG.', 'no-face': 'No face was found in this photo. Try one where the face is lit and in full view.', 'too-small': 'The face is too small in this photo. Choose one taken from closer up.',
  'too-turned': 'The head is turned too far to the side. Choose a photo that shows both eyes.', covered: 'Too much of the face is covered. Choose a photo without a mask, hand or dark glasses in front of it.', 'cut-off': 'Part of the face is outside the picture. Choose a photo that shows the whole face.', memory: 'This device ran out of memory. Close other tabs and apps, then try again.', failed: 'Something unexpected went wrong. Try again, or choose another photo.', model: 'Something needed for this could not be loaded or did not work. Check the connection and try again.', cancelled: 'Cancelled.', 'not-side': 'This photo is not from the side. Use one where the head is turned to the left or to the right.',
};
export class PhotoError extends Error { constructor(code, message, cause) { super(message || TEXT[code] || code, cause ? { cause } : undefined); this.name = 'PhotoError'; this.code = code; } }
const asError = e => e instanceof PhotoError ? e : e?.name === 'AbortError' ? new PhotoError('cancelled') : CODES.includes(e?.code) && !/^(model|failed)$/.test(e.code) ? new PhotoError(e.code, e.message, e) : new PhotoError(short(e?.cause || e) ? 'memory' : e?.code === 'model' || lost.test(String(e).split('\n', 1)) ? 'model' : 'failed', '', e);
/** What browsers say when there is no room for another array or worker, and when a file or a part of the program did not arrive. */
const short = e => /out of memory|allocat|bad_alloc|\bOOM\b/i.test(e?.message || e), lost = /fetch|import|load|network|https?:|^Error: [45]\d\d /i;

// ---- reading ----
/** First bytes tell HEIC (iPhone) files apart, which way a JPEG has to be turned, and with which lens it was taken (35 mm equivalent, only if the picture was not cropped since). */
async function peek(blob) {
  const v = new DataView(await blob.slice(0, 1 << 18).arrayBuffer()), n = v.byteLength, str = (o, k) => { let s = ''; for (let i = 0; i < k && o + i < n; i++) s += String.fromCharCode(v.getUint8(o + i)); return s; }, r = { heic: n > 12 && str(4, 4) === 'ftyp' && /^(hei|hev|mif1|msf1)/.test(str(8, 4)), turn: 1, w: 0, h: 0 }; if (n < 4 || v.getUint16(0) !== 0xFFD8) return r;
  for (let o = 2; o + 9 < n;) {
    if (v.getUint8(o) !== 0xFF) break; const m = v.getUint8(o + 1), len = v.getUint16(o + 2);
    if (m === 0xE1 && str(o + 4, 4) === 'Exif') {
      const b = o + 10, le = str(b, 2) === 'II', u16 = q => q + 2 <= n ? v.getUint16(q, le) : 0, u32 = q => q + 4 <= n ? v.getUint32(q, le) : 0, tags = d => { const t = {}; for (let i = 0, c = min(u16(d), 200); i < c; i++) { const q = d + 2 + i * 12; t[u16(q)] = u16(q + 2) === 4 ? u32(q + 8) : u16(q + 8); } return t; };
      const A = tags(b + u32(b + 4)), B = A[0x8769] ? tags(b + A[0x8769]) : {}; r.turn = A[0x112] >= 1 && A[0x112] <= 8 ? A[0x112] : 1; r.f35 = B[0xA405] || 0; r.ew = B[0xA002] || 0; r.eh = B[0xA003] || 0;
    } else if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { r.h = v.getUint16(o + 5); r.w = v.getUint16(o + 7); break; } else if (m === 0xDA) break; o += 2 + len;
  } return r;
}
const bodyOf = (body, figure) => body?.neckSize == null ? body : { ...body, neckSize: Math.min(1, Math.max(-1, body.neckSize - figure * 2.2 / 3)) }; // the figure changes the neck as well (tools/bodyshape.py: 2.2 cm, the slider 3): together they give the neck of the photo
const canvas = (w, h) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
/** File | Blob | ImageBitmap -> Photo: upright, sRGB, longest side at most 2048; `scale` = its pixels per pixel of the file.
 *  part: [x, y, width, height] in pixels of the file: only this part, as sharp as the file has it. `of` = [width, height, x, y]: the whole picture at this scale, and where the part lies in it. */
export async function readPhoto(src, part) {
  let bmp = src, turn = 1, lens = 0; const own = src instanceof Blob; if (!src) throw new PhotoError('unreadable');
  if (own) {
    if (!src.size || src.size > 1.2e8) throw new PhotoError('unreadable', src.size ? 'This file is too large. Choose a picture under 100 MB.' : ''); const p = await peek(src); try { bmp = await createImageBitmap(src, { imageOrientation: 'from-image' }).catch(e => { if (e instanceof TypeError) return createImageBitmap(src); throw e; }); }
    catch (e) { throw new PhotoError('unreadable', p.heic ? 'This is a HEIC picture from an iPhone, which this browser cannot open. Share it as a JPEG, or set the camera to “Most Compatible” under Settings, Camera, Formats.' : p.w * p.h > 1e8 ? 'This picture is too large for this device. Choose a smaller one.' : '', e); }
    if (p.f35 >= 10 && p.f35 <= 300 && max(p.ew, p.eh) === max(p.w, p.h) && min(p.ew, p.eh) === min(p.w, p.h)) lens = p.f35 / 43.27;
    if (p.turn > 4 && p.w !== p.h && bmp.width === p.w && bmp.height === p.h) turn = p.turn; // an older browser that ignores the camera's rotation mark
  }
  try {
    const bw = bmp.width || bmp.naturalWidth, bh = bmp.height || bmp.naturalHeight; if (!bw || !bh) throw new PhotoError('unreadable'); if (min(bw, bh) < 96) throw new PhotoError('too-small', 'This picture is too small. Choose one with more pixels.');
    const x0 = part ? max(0, floor(part[0])) : 0, y0 = part ? max(0, floor(part[1])) : 0, cw = part ? min(bw, ceil(part[0] + part[2])) - x0 : bw, ch = part ? min(bh, ceil(part[1] + part[3])) - y0 : bh; if (part && turn > 4) throw new PhotoError('unreadable');
    const s = min(1, MAX / max(cw, ch)), w = max(1, round(cw * s)), h = max(1, round(ch * s)), sw = turn > 4 ? h : w, sh = turn > 4 ? w : h; let c, from = bmp, fw = cw, fh = ch, cut = part && [x0, y0, cw, ch];
    while (fw > w * 2) { const nw = max(w, fw >> 1), nh = max(h, fh >> 1), t = canvas(nw, nh); draw(t.getContext('2d'), from, nw, nh, cut); cut = null; if (from !== bmp) from.width = 0; from = t; fw = nw; fh = nh; } // halving keeps fine detail clean in every browser
    c = canvas(sw, sh); const g = c.getContext('2d', { willReadFrequently: true }); if (!g) throw new PhotoError('unreadable', 'This picture is too large for this device. Choose a smaller one.'); g.fillStyle = '#888'; g.fillRect(0, 0, sw, sh); if (turn > 4) g.setTransform(...{ 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, sw, 0], 7: [0, -1, -1, 0, sw, sh], 8: [0, -1, 1, 0, 0, sh] }[turn]); draw(g, from, w, h, cut); if (from !== bmp) from.width = 0;
    const d = g.getImageData(0, 0, sw, sh).data; c.width = c.height = 0; if (blank(d)) throw new PhotoError('unreadable', 'This browser hides picture contents from pages (a privacy setting). Allow canvas access for this page, then try again.'); return { width: sw, height: sh, data: d, scale: turn > 4 ? 1 : s, ...(part && { of: [bw * s, bh * s, x0 * s, y0 * s] }), ...(lens && { focal: lens * hypot(bw * s, bh * s) }) };
  } finally { if (own) bmp.close?.(); }
}
const draw = (g, im, w, h, cut) => { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(im, ...(cut || []), 0, 0, w, h); };
/** Some privacy settings answer with one flat colour. */
const blank = d => { for (let i = 4; i < d.length; i += 4 * 997) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) return false; return true; };

/** RGBA or single-channel picture -> JPEG. */
async function jpeg(px, size, quality) {
  let d = px; if (px.length === size * size) { d = new Uint8ClampedArray(size * size * 4); for (let i = 0; i < px.length; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = px[i]; d[i * 4 + 3] = 255; } } else if (!(d instanceof Uint8ClampedArray)) d = new Uint8ClampedArray(d.buffer, d.byteOffset, d.length);
  const c = canvas(size, size); c.getContext('2d').putImageData(new ImageData(d, size, size), 0, 0); const b = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality }) : await new Promise(r => c.toBlob(r, 'image/jpeg', quality)); c.width = c.height = 0; if (!b) throw new PhotoError('model'); return b;
}
/** A face that fills little of a large picture: the head and its hair again from the file, where it has more pixels. -> [Photo, face], or null if that would bring little. */
async function closer(source, photo, face) {
  const [x, y, w, h] = face.box, s = hypot(w, h) / 1.45; if (min(1 / photo.scale, MAX / (s * 4)) < 1.25) return null;
  try { const p = await readPhoto(source, [x + w / 2 - s * 1.9, y + h / 2 - s * 1.7, s * 3.8, s * 4].map(v => v / photo.scale)), k = p.of[0] / photo.width, q = face.points; return [p, { ...face, points: q && { ...q, p: q.p.map((v, i) => v * k - p.of[2 + i % 2]) }, box: [x * k - p.of[2], y * k - p.of[3], w * k, h * k] }]; } catch (e) { console.info('photo: not read again, ' + (e.cause?.message || e.message)); return null; }
}
/** A fit found in such a part, as it lies in the whole photo. */
const whole = (fit, { of }, photo) => { const k = of[0] / photo.width; return { ...fit, size: [photo.width, photo.height], K: fit.K.map((v, i) => (i > 1 ? v + of[i] : v) / k), lm2d: fit.lm2d.map((v, i) => (v + of[2 + i % 2]) / k) }; };
/** The numbers of a fit that say how the head stands in the photo: 6 KB instead of 600. rebuild() in fit.js makes the head from them again. */
export const essence = ({ identity, expression, rotations, translation, wing, lips, K, size, yaw, base }, whole) => ({ identity, expression, rotations, translation, wing, lips, K, size, yaw, ...(whole && { base }) });
/** The faces somebody can be made from, largest first: not those far behind, and none that is too small. */
const large = f => Math.sqrt(f.box[2] * f.box[3]), usable = (faces, photo) => faces.filter(f => large(f) > large(faces[0]) * .3 && large(f) >= SMALL * photo.scale /* the file counts, not our copy of it */);
/** How everybody stands in a photo who can be picked in it, fitted as fromPhoto() does it but without making anybody: [{ which, fit, ...what known(fit, picture) answers }], to find somebody again who was made from it earlier. Once known() is sure (1), the others are not looked at. */
export async function standing(source, { base, known = () => ({}), onProgress = () => {} }) {
  const photo = await readPhoto(source), [D, F] = await Promise.all([import('./detect.js'), import('./fit.js')]), faces = usable(await D.findFaces(photo, { base, onProgress: f => onProgress(f * .4) }), photo), out = [];
  for (const [which, face] of faces.entries()) { if (out.at(-1)?.sure >= 1) break; const near = await closer(source, photo, face); try { const f = await F.fitFace(...(near || [photo, face]), { base }); out.push({ which, fit: near ? whole(f, near[0], photo) : f, ...known(f, near ? near[0] : photo) }); } catch (e) { if (!/too-|cut-off|covered/.test(e.code)) throw e; } onProgress(.4 + .6 * (which + 1) / faces.length); } return out;
}
/** The whole chain; see docs/PHOTO.md. engine.people.fromPhoto calls this. opts.sides: up to two more photos (File | Blob) of the same head from the left and the right, see sides.js. opts.show(entry) replaces the built-in way of showing the person. */
export async function fromPhoto(engine, source, opts = {}) {
  const { onStep = () => {}, choose, signal, show } = opts;
  const base = engine.base, info = { fraction: 0, photo: null, face: null, fit: null }, gone = () => { if (signal?.aborted) throw new PhotoError('cancelled'); }, step = (name, fraction, more) => { gone(); if (name === info.name) fraction = max(fraction, info.fraction); /* never backwards */ Object.assign(info, { name, fraction }, more); try { onStep(name, { ...info }); } catch (e) { console.warn(e); } };
  /** Waits for a part, but lets go at once when cancelled; a part that answers later is ignored. */
  const until = p => new Promise((ok, no) => { const stop = () => no(new PhotoError('cancelled')); if (signal?.aborted) { Promise.resolve(p).catch(() => {}); return stop(); } signal?.addEventListener('abort', stop); Promise.resolve(p).then(ok, no).finally(() => signal?.removeEventListener('abort', stop)); });
  /** The same for a part that cannot say how far it is: the bar creeps towards `to`, so nobody thinks it has stopped. */
  const creep = (name, to, p, secs = 9) => { const t = setInterval(() => { if (!signal?.aborted) step(name, info.fraction + (to - info.fraction) * min(1, .25 / secs)); }, 250); return until(p).finally(() => clearInterval(t)); };
  let entry = null, shown = false; try {
    step('read', 0); let photo = await until(readPhoto(source)); step('read', 1, { photo }); step('find', 0); const [D, F, S, T, L, { mend }, Neck] = await until(Promise.all([import('./detect.js'), import('./fit.js'), import('./segment.js'), import('./texture.js'), import('./look.js'), import('./mend.js'), import('./neck.js')])); const given = (opts.sides || []).filter(Boolean), { readSide, pointsOf } = await until(import('./sides.js')); let beside = [];
    let faces = await until(D.findFaces(photo, { base, signal, onProgress: f => { if (!signal?.aborted) step('find', f * .9); } })); if (!faces?.length) throw new PhotoError('no-face'); faces = usable(faces, photo); if (!faces.length) throw new PhotoError('too-small'); let k = 0; if (faces.length > 1 && choose) { step('find', .9); k = await until(choose(faces, photo)); if (k == null || !faces[k]) throw new PhotoError('cancelled'); }
    let face = faces[k], seen = null; step('find', 1, { face }); step('shape', 0); { const near = await until(closer(source, photo, face)); if (near) { seen = photo; [photo, face] = near; } } for (const [i, f] of given.entries()) { const v = await until(readSide(f, { read: readPhoto, find: p => D.findFaces(p, { base, signal }) })); beside = [...beside.filter(w => w.side !== v.side), v]; step('shape', .25 * (i + 1) / given.length, { sides: beside }); }
    const own = beside.length ? { ...face, sides: beside.map(pointsOf) } : face, fit = await until(F.fitFace(photo, own, { base, signal, onProgress: f => { if (!signal?.aborted) step('shape', beside.length ? .25 + .75 * f : f); } })); beside = beside.map((v, i) => ({ ...v, fit: fit.sides[i] })).filter(v => !v.fit.bad); const odd = fit.sides?.filter(v => v.bad).map(v => v.side) || []; const rig = L.rigOf(engine), there = seen ? whole(fit, photo, seen) : fit; seen = null; D.release(); step('shape', 1, { fit: there });
    step('skin', 0); const masks = await until(S.segment(photo, face, { base, views: L.lobeViews(fit, rig), signal, onProgress: f => { if (!signal?.aborted) step('skin', f * .15); } })); const patch = L.patchOf(photo, fit, masks, rig, { res: 600 }); if (L.coverage(patch) > .42 || L.hidden(patch, rig)) throw new PhotoError('covered'); for (const v of beside) v.masks = await until(S.segment(v.photo, v.face, { base, signal })); const mended = mend(photo, masks, patch, info.photo); photo = mended.photo;
    const skin = await until(T.bakeSkin(photo, fit, masks, { base, size: MAX, signal, human: engine.human, sides: beside, onProgress: f => { if (!signal?.aborted) step('skin', .15 + f * .8); } })); beside = beside.map(v => v.side); step('skin', .95); const albedo = await until(jpeg(skin.albedo, skin.size, .92)), relief = await until(jpeg(skin.relief, skin.size, .95)); skin.albedo = skin.relief = null; if (skin.push) fit.base = T.pushed(fit.base, skin.push, engine.human.a.ring); step('skin', 1);
    step('hair', 0); const look = await creep('hair', .5, L.readLook(photo, fit, masks, skin, rig, { signal, budget: 120000, onProgress: f => { if (!signal?.aborted) step('hair', f * .5); } }), 25); opts.inspect?.({ fit: there, which: k, masks, skin: { tone: skin.tone, light: skin.light }, look }); const { notes = [], measured, ...params } = look; info.photo = null; photo = null; // the photo is not needed any more
    { const low = Neck.shoulders(engine.human, fit, masks); if (low) Neck.stretch(engine.human, fit, low); } gone(); entry = await engine.people.add({ params: opts.figure?.() ? { ...params, body: { ...bodyOf(params.body, opts.figure()), figure: opts.figure() } } : params, ...(beside.length && { beside }), notes: [...odd.map(s => `the photo from the ${s} does not match the one from the front and was not used`), ...mended.notes, ...(skin.notes || []), ...notes], quality: skin.quality * mended.sure, ...(fit.smile && { smile: fit.smile }), years: L.yearsOf(skin.worn), far: fit.far, pitch: Math.abs(fit.yaw) < 25 ? fit.pitch : 0, base: fit.base, joints: fit.joints, eyes: fit.eyes.map(e => Array.from(e)), albedo, relief, thumb: null }); step('hair', .55);
    await creep('hair', .65, show ? show(entry) : engine.people.load(entry.id)); const hair = engine.hair, grown = await creep('hair', .8, Promise.race([Promise.resolve(hair?.ready?.()).then(() => true), new Promise(r => setTimeout(r, 30000))])); /* this person's hair, or the little picture would show somebody else's */ await until(engine.settled?.(4000)); shown = true; step('hair', .8);
    // from here on the person exists: stopping only skips the small picture, which people.load() then makes later
    const th = grown && !hair?.busy && await creep('hair', 1, portrait(engine, signal), 20).catch(() => null); if (th) await engine.people.setThumb(entry.id, th); else later(engine, entry.id); if (!signal?.aborted) step('done', 1, { entry }); return entry;
  } catch (e) { if (entry && !shown) await engine.people.remove(entry.id); const x = asError(e); if (/^(model|memory|failed)$/.test(x.code)) console.warn(x.cause?.cause?.stack || x.cause?.stack || x.cause || x); throw x; } finally { info.photo = info.fit = null; }
}
/** The light somebody from a photo is shown in at the office: the window more in front and a little brighter, close to how most photos are lit. PLAIN is that room as the cast has it. The studio's lamps stand by the camera and suit everybody. */
export const PLAIN = { envYaw: 0, exposure: 1 }, LIGHT = { envYaw: 25, exposure: 1.2 }, litBy = (P, L) => P.env === 'office' && P.envIntensity === 1 && !P.key.on && !P.rim.on && P.envYaw === L.envYaw && P.exposure === L.exposure;
/** The little picture once this person's hair is there, which takes a slow computer a minute, and nothing else is going on. */
async function later(engine, id) {
  const P = engine.people, demo = () => globalThis.document?.documentElement.classList.contains('demo'); let from = engine.frameNo; for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 2000)); if (P.current?.id !== id) return; /* shown again later, load() makes it */ if (engine.photo || P.making || engine.hair?.busy || demo()) { from = engine.frameNo; continue; } if (engine.frameNo < from + 3) continue; /* the live picture stands still meanwhile, so it has to be in its place first */ const c = new AbortController(), t = setInterval(() => demo() && c.abort(), 50) /* the build-up begins and switches the room off */, b = await portrait(engine, c.signal).finally(() => clearInterval(t)); if (b && !c.signal.aborted && P.current?.id === id) return P.setThumb(id, b); }
}
/** Small picture for the picker, framed like the cast's. The live view stands still for the moment it takes. */
export async function portrait(engine, signal) {
  if (engine.hair?.busy) await Promise.race([engine.hair.ready?.(), new Promise(r => setTimeout(r, 30000))]); return engine.alone(photo => small(engine, signal, photo));
}
async function small(engine, signal, photo) {
  if (engine.hair?.busy || signal?.aborted) return null; const P = engine.params, cam = Object.getOwnPropertyDescriptor(engine, 'camera'), C = { target: [0, 1.575, .02], yaw: -14, pitch: 2, dist: .82, fov: 23 }, alive = P.acting?.alive, focus = engine.focus; const fixed = new Proxy(C, { set: () => true }), plain = litBy(P, PLAIN), turn = engine.env.yaw; let im;
  try { if (P.acting) P.acting.alive = false; if (plain) { P.exposure = LIGHT.exposure; engine.env.yaw = LIGHT.envYaw * Math.PI / 180; } engine.focus = null; Object.defineProperty(engine, 'camera', { configurable: true, get: () => fixed, set() {} }); engine.render = () => {}; const show = engine._finish; engine._finish = (tex, out, ...a) => out && show.call(engine, tex, out, ...a); im = await photo({ width: 288, height: 360, samples: 24, budgetMs: 40, signal }); }
  catch (e) { console.info('thumbnail: ' + e.message); } finally { delete engine.render; delete engine._finish; Object.defineProperty(engine, 'camera', cam); engine.focus = focus; if (plain) { P.exposure = PLAIN.exposure; engine.env.yaw = turn; } if (P.acting) P.acting.alive = alive; engine.reset = true; } if (!im) return null;
  const c = canvas(im.width, im.height); c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0); const b = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality: .86 }) : await new Promise(r => c.toBlob(r, 'image/jpeg', .86)); c.width = c.height = 0; return b;
}
