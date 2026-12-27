// Runs in the page: makes people from photos with the working copy's own code and pictures them exactly as they stand in the photo.
import { pack, hash, recall, keep, log, first } from '/__t/memo.js'; import { stage, warp, look } from '/__t/stand.js';
const { min, hypot, round } = Math, now = () => performance.now(), RULER = { base: '/__r/assets/' }, VENDOR = new URL('/__r/vendor/mediapipe/', location.href).href; let e, X, F, P, D, S, Q, mesh = null;
export async function start() {
  const [{ Engine }, { assemble }] = await Promise.all([import('/src/core/renderer.js'), import('/src/assemble.js')]); [X, F, P] = await Promise.all([import('/src/core/math.js'), import('/src/photo/fit.js'), import('/src/photo/person.js')]); [D, S] = await Promise.all([import('/__r/src/photo/detect.js'), import('/__r/src/photo/segment.js')]);
  e = window.engine = new Engine(document.getElementById('c'), { base: 'assets/' }); await assemble(e); if (e.params.acting) e.params.acting.alive = false; Q = stage(e, X, F); e.renderPhoto = async () => { throw new Error('no portraits while measuring'); };
}

// ---- making the person ----
/** The same photo as a messenger would hand it on: a little smaller, cut at two sides, saved as JPEG once more. The person made from it shows how much of a score is chance. */
async function again(blob) { const b = await createImageBitmap(blob), x = round(b.width * .015), y = round(b.height * .01), c = new OffscreenCanvas(round((b.width - x) * .93), round((b.height - y) * .93)), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, x, y, b.width - x, b.height - y, 0, 0, c.width, c.height); return c.convertToBlob({ type: 'image/jpeg', quality: .85 }); }
/** Photo -> everything later steps need. Finished people are kept; key: hash of the working copy's photo code and data. */
export async function make(url, { which = 0, code, fresh = false, copy = false } = {}) {
  const t0 = now(), res = await fetch(url); let blob = await res.blob(); if (copy) blob = await again(blob);
  const key = 'person-' + await hash(new Blob([code + ':' + which, await blob.arrayBuffer()])); if (!fresh) { const r = await recall(key); if (r) return { ...r, blob, how: 'cache', ms: round(now() - t0), steps: [] }; }
  let got = null, en = null; const at = log.length; globalThis.__noCache = fresh === 'all';
  try { await P.fromPhoto(e, blob, { choose: async L => { if (which >= L.length) throw new Error(`there is no face number ${which} in this photo, only ${L.length}`); return which; }, inspect: x => { got = x; }, show: async x => { en = x; } }); } finally { globalThis.__noCache = false; }
  const d = en.data, fit = got.fit, r = { params: en.params, notes: en.notes, quality: en.quality, base: d.base, joints: d.joints, eyes: d.eyes, albedo: d.albedo, relief: d.relief, fit: { ...fit, base: null }, base0: first.get(fit) || fit.base }; await e.people.remove(en.id); await keep(key, r); return { ...r, blob, how: 'made', ms: round(now() - t0), steps: log.slice(at) };
}
/** Only makes the person and keeps it. Pictures are taken in a fresh page, which has 0.6 GB less in memory. */
export async function prepare(url, O) { const r = await make(url, O); return { how: r.how, make_ms: r.ms, steps: r.steps }; }


// ---- pictures ----
const canvas = (w, h = w) => new OffscreenCanvas(w, h), png = async (im, w = im.width, h = im.height) => { const c = canvas(w, h); c.getContext('2d').putImageData(new ImageData(im.data, w, h), 0, 0); return c.convertToBlob({ type: 'image/png' }); }, save = (n, b) => fetch('/__o/' + n, { method: 'POST', body: b });
/** What look() of stand.js finds in a picture, and the second opinion. */
async function measure(im) { const q = await look(im, D, S, RULER); return q && { ...q, second: await secondLook(im) }; }
/** 478 points from another network (MediaPipe Face Landmarker), which has no part in fitting the head: a second opinion about the shape. */
async function secondLook(im) {
  if (!mesh) { const { FaceLandmarker } = await import(VENDOR + 'vision_bundle.mjs'); mesh = await FaceLandmarker.createFromOptions({ wasmLoaderPath: VENDOR + 'vision_wasm_internal.js', wasmBinaryPath: VENDOR + 'vision_wasm_internal.wasm' }, { baseOptions: { modelAssetPath: VENDOR + 'face_landmarker.task', delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1, minFaceDetectionConfidence: .3, minFacePresenceConfidence: .3 }); }
  const p = mesh.detect(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height)).faceLandmarks?.[0]; return p ? Float32Array.from(p.flatMap(q => [q.x * im.width, q.y * im.height])) : null;
}
const maskPng = (m, w) => { const o = new Uint8ClampedArray(w * w * 4); for (let i = 0; i < w * w; i++) { o[i * 4] = 255 * m.face[i]; o[i * 4 + 1] = 255 * m.hair[i]; o[i * 4 + 2] = 255 * min(1, m.body[i] + m.clothes[i] + m.other[i]); o[i * 4 + 3] = 255; } return png({ data: o, width: w, height: w }); };
/** Pictures side by side in one JPEG. */
async function strip(name, pictures, h) { const o = canvas(h * pictures.length, h), k = o.getContext('2d'); k.imageSmoothingQuality = 'high'; pictures.forEach((im, i) => { const q = canvas(im.width); q.getContext('2d').putImageData(new ImageData(im.data, im.width, im.width), 0, 0); k.drawImage(q, i * h, 0, h, h); }); await save(name, await o.convertToBlob({ type: 'image/jpeg', quality: .88 })); }
const rough = a => a && Array.from(a, x => +x.toFixed(2));

/** Shows this person and nobody else, on plain grey, standing as in the photo. */
async function show(r) {
  for (const x of e.people.list.filter(x => x.local)) await e.people.remove(x.id); Q.strike(null); const en = await e.people.add({ params: structuredClone(r.params), notes: [], quality: r.quality, base: r.base, joints: r.joints, eyes: r.eyes, albedo: r.albedo, relief: r.relief, thumb: r.relief }); await e.people.load(en.id); Q.strike(null); await e.settled(600000); return Q.stand(r);
}
/** The people that prove the score. stranger: somebody else in this photo's pose, expression and light. double: the same, but with the right person's hair, brows, beard and glasses. skin: the right head with somebody else's skin. head: the right skin and hair on the average head. */
async function control(kind, own, other, O) {
  if (kind === 'head') { const G = await Q.head(), B = await Q.body(), N = F.neutral(G, B, G.shape(new Float64Array(G.nz), 0, G.nz)); return { ...own, base: N.base, base0: N.base, joints: N.joints, eyes: N.eyes.map(e => Array.from(e)), fit: { ...own.fit, identity: own.fit.identity.map(() => 0) } }; }
  const b = await make(other.url, { ...O, which: other.which, copy: false }); return kind === 'skin' ? { ...own, albedo: b.albedo, relief: b.relief } : { ...b, ...(kind === 'double' ? { params: structuredClone(own.params) } : {}), fit: { ...b.fit, expression: own.fit.expression, rotations: own.fit.rotations, posed: own.fit.posed } };
}

/** One photo: writes <id>/photo.png, person.png, masks, pair.jpg and view.json; with O.controls also the control pictures. O.old: the view.json of an earlier run, with what is still true of it; that is not drawn again. Answers a short report, or throws: a picture that is not what it should be gets no number. */
export async function shoot(id, url, O) {
  const T = {}, t0 = now(); let t = t0; const lap = n => { T[n] = round(now() - t); t = now(); console.info('lap', id, n, T[n]); }, H = e.human, w = O.size, r = await make(url, O); T.make = r.ms; t = now();
  const s = await show(r), C = Q.lookFrom(s.eye, s.centre, O.span), L = Q.lens(C, w), photo = await P.readPhoto(r.blob); lap('load');
  const pos = Q.drawn(), { off, worst } = await Q.check(r, s, L, pos);
  const ph = warp(photo, r.fit.K, s.W, L, w), mk = 'ruler-' + await hash(new Blob([O.rulerCode, '2', ph.data])), mp = await recall(mk) || await measure(ph); if (!mp) throw new Error('no face was found in the crop of the photo'); await keep(mk, mp); lap('photo');
  const eyes = [0, 1].map(k => L.to(X.xform(H.head, H.eyes[k].slice(0, 3)))), mm = L.f / (1000 * C.dist), report = { id, yaw: +r.fit.yaw.toFixed(1), pitch: +r.fit.pitch.toFixed(1), camera_cm: round(C.dist * 100), face_px: round(r.fit.faceSize), density: +ph.density.toFixed(2), px_per_mm: +mm.toFixed(3), eyes_px: +hypot(eyes[0][0] - eyes[1][0], eyes[0][1] - eyes[1][1]).toFixed(1), fit_px: +r.fit.errorPx.toFixed(2), stance_px: [+off.toFixed(3), +worst.toFixed(3)], hair: r.params.hair?.style, beard: r.params.beard?.style, glasses: r.params.glasses?.style || 'none', notes: r.notes };
  // the server gets the light too: older working copies cannot take it directly
  const li = await Q.light({ pos, s, L, ph, seen: mp, put: (id, bytes) => fetch(`/assets/env/${id}.bin`, { method: 'POST', body: bytes }) }), draw = (C, pos) => Q.draw(C, pos, li, { size: w, samples: O.samples, density: ph.density }); report.light = { err: +li.err.toFixed(3), contrast: +li.contrast.toFixed(2), sun: li.sun?.map(v => +v.toFixed(2)) || null }; lap('light');
  /** The person that is loaded and was drawn last, from the side it turns to the camera: only for the reader, nothing is measured in it. */
  const profile = async gain => { const x = X.xform(H.head, [s.mid[0] + 1, s.mid[1], s.mid[2]]).map((v, c) => v - s.centre[c]), z = X.sub(s.eye, s.centre), k = x[0] * z[0] + x[1] * z[1] + x[2] * z[2] < 0 ? -1 : 1, S = O.strip; Object.assign(e.camera, Q.lookFrom(s.centre.map((v, c) => v + .9 * k * x[c]), s.centre, O.span)); e.time = 0; e.frameNo = 0; await Q.still({ width: S, height: S, samples: 4 }); await strip(`${id}/side.jpg`, [Q.develop(Q.raw(S), S, gain)], S); };
  const finish = async (name, m) => { await save(`${id}/${name}.png`, await png(m.im)); await save(`${id}/${name}_exact.png`, await png(m.exact)); const q = await measure(m.im); if (!q) throw new Error(`no face was found in the picture of the ${name}`); await save(`${id}/${name}_mask.png`, await maskPng(q, w)); return { points: rough(q.points), second: rough(q.second), yaw: q.yaw, gain: m.gain.map(x => +x.toFixed(3)), skin: m.skin && +m.skin.toFixed(4), light_off: +m.off.toFixed(3) }; };
  const old = O.old, reload = async name => { const b = await createImageBitmap(await (await fetch(`/__o/${id}/${name}.png`)).blob()), c = canvas(b.width, b.height).getContext('2d'); c.drawImage(b, 0, 0); return c.getImageData(0, 0, b.width, b.height); };
  const m = old ? { im: await reload('person') } : await draw(C, pos); lap('draw'); if (m.off >= .1) report.notes = [...(report.notes || []), 'the light of the photo was not matched well']; await save(`${id}/photo.png`, await png(ph)); await save(`${id}/photo_mask.png`, await maskPng(mp, w)); { const o = new Uint8ClampedArray(w * w * 4); ph.inside.forEach((v, i) => o.fill(255 * v, i * 4, i * 4 + 3)); for (let i = 3; i < o.length; i += 4) o[i] = 255; await save(`${id}/photo_inside.png`, await png({ data: o, width: w, height: w })); } const view = { key: O.key, ...report, camera: C, span: O.span, size: w, photo: { points: rough(mp.points), second: rough(mp.second), yaw: mp.yaw }, person: old ? old.person : await finish('person', m) }; lap('measure');
  if (!old) { await profile(m.gain); const z = new Uint8ClampedArray(ph.data); for (let i = 0; i < z.length; i++) z[i] = (z[i] + m.im.data[i]) / 2; await strip(`${id}/pair.jpg`, [ph, m.im, { width: w, data: z }], O.strip); }
  if (O.controls?.length) { const row = [ph, m.im]; for (const c of O.controls) { if (old?.[c.kind]?.key === c.key) { view[c.kind] = old[c.kind]; row.push(await reload(c.kind)); continue; } const q = await show(await control(c.kind, r, c, O)), v = await draw(Q.lookFrom(q.eye, q.centre, O.span), Q.drawn()); view[c.kind] = { ...await finish(c.kind, v), of: c.id || null, key: c.key }; row.push(v.im); lap(c.kind); } await strip(`${id}/controls.jpg`, row, O.strip); }
  for (const x of e.people.list.filter(x => x.local)) await e.people.remove(x.id); T.total = round(now() - t0); Object.assign(view, { ms: T, how: r.how, steps: r.steps }); await save(`${id}/view.json`, JSON.stringify(view)); return { ...report, ms: T };
}
