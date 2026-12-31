// "Save as 3D model": the person as one .glb file (glTF 2.0), for programs that read it (tried: Blender, Godot, three.js). Loaded only when somebody asks for it.
// Order of work: hold still, read the shape, bake the surfaces into pictures, turn hair into strips, try every expression once, raise the arms, write the file. Nothing leaves the device.
import { Glb, png } from './glb.js';
import { Baker } from './bake.js';
import { Reader, surfaces, compact, rebuilt, arrange, unwrap, attribute } from './surface.js';
import { shapes, skeleton, pack } from './rig.js';
import { loadFingers, addFingers, raise, sleeves, inside } from './stance.js';
import { fuller, finer, handsOf, spread, joined, apart } from './hands.js';
import { grow, sheet, follows, roots, SHEET } from './cards.js';
import { addScene, backdrop } from './blender.js';
const { min, max, abs, hypot, round, PI } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x)), LIT = 'o.diffuse*o.albedo+o.specular', GAP = 5;
const LICENCE = [
  'Made with Photohuman. The head and body shape, the expressions and the skeleton come from the Google GNM head model v4, (c) Google LLC, Apache License 2.0, changed. Keep this note and the licence text (asset.extras.licences) when you pass the model on.',
  'Tongue: Copyright (c) 2022 Salvador Medina, MIT License. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
];

/** The text of the Apache licence, which has to go along with the model. The app has it once, among its documents. */
async function apache() { try { const r = await fetch(new URL('../../docs/licenses/GNM.txt', import.meta.url)), t = r.ok ? await r.text() : ''; if (/Apache License/.test(t)) return t.trim(); } catch { } throw new DOMException('licence text', 'NetworkError'); }
/** Whether the person on screen was made from a photo. */
export const ofPhoto = engine => !!engine.people?.current?.local;

/** Makes the file. size: side of the largest pictures in pixels. scene: {width, height, target, yaw, pitch, dist, fov}, the view to take along with every hair and the light, see blender.js. onProgress(0..1). Resolves to a Blob; rejects with an AbortError when signal says so, with a NetworkError when the licence text cannot be loaded, with an InvalidStateError when somebody else comes on screen meanwhile.
 *  Takes turns with photos and small portraits, which use the same person and graphics card. */
export const exportModel = (engine, options = {}) => engine.alone(async photo => make(engine, options, options.scene && await backdrop(engine, photo, options.scene, options.signal)));
async function make(engine, { onProgress = () => {}, signal, size = 2048, scene = null } = {}, behind) {
  const gl = engine.gl, H = engine.human, eyes = engine.eyes, tick = () => new Promise(r => { if (!document.hidden) return setTimeout(r); const c = new MessageChannel(); /* browsers let timers of a hidden tab wait for a second and more */ c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); }), who = () => engine.people?.current?.id;
  let person = null; const stop = () => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); if (gl.isContextLost()) throw new Error('graphics context lost'); if (person && who() !== person) throw new DOMException('somebody else is on screen', 'InvalidStateError'); };
  let done = 0; const rest = async to => { stop(); if (to != null) onProgress(done = max(done, to)); const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); do await tick(); while (f && gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED && !gl.isContextLost()); gl.deleteSync(f); stop(); };
  const licence = await apache(), fingers = engine.human.meta.joints.some(n => /index|middle/.test(n)) ? null : await loadFingers(engine.base), calm = p => Promise.race([p, new Promise(r => signal?.addEventListener('abort', r, { once: true }))]); await calm(engine.settled(60000)); person = who(); for (let i = 0; i < 9 && gl.getError(); i++); /* what went wrong before is not ours: see Baker.bake() */ await rest(.01);
  const keep = { expr: H.expr.slice(), pose: H.pose.slice(), root: H.root.slice(), fingers: H.fingers.slice() }, reader = new Reader(engine), baker = new Baker(engine), meshes = [], G = new Glb(), dress = engine.clothes, rings = engine.earrings; engine.photo = true; // nothing is swapped, grown or fitted from here on
  try {
    // ---- the person at rest, looking straight ahead, lids as they usually are ----
    const X = H.exprIndex, base = new Float32Array(H.expr.length), lids = clamp(engine.params.eyes?.lids || 0, -.5, .6); for (const s of ['_l', '_r']) if (lids > 0) base[X['eyes_closed' + s]] = lids; else base[X['upper_lid_raiser' + s]] = -lids * 1.5;
    const stand = expr => { H.expr.set(expr); H.update(); eyes?.update?.(engine, 0); H.update(); eyes?.mouth?.update?.(engine, 0); /* it looks at the lips once a frame */ engine._frame(64, 64, null); }; H.cloth?.rest?.(); /* moving cloth back to how it was draped */ H.pose.fill(0); H.root = [0, 0, 0]; H.fingers.fill(0); gl.disable(gl.BLEND); stand(base);
    if (dress) { dress.still = true; dress.cover(); engine.people?.update(); /* hides the whole body of somebody from a photo whose clothes are missing */ } /* in the file the top follows the skeleton alone: the skin under it goes, as it does here for a top that cannot move */ engine.glasses?.update?.(engine, 0); if (rings) { engine.photo = false; rings.ready(); engine.photo = true; } // glasses and earrings where they sit on a face at rest, not where the last movement has left them
    const mat = n => engine.materials.find(m => m.name === n && m.prog?.SHADE.src), on = m => m && (!m.visible || m.visible(engine)), parts = n => on(mat(n)) ? surfaces(engine, mat(n)) : [];
    const RIG = skeleton(H), { bones } = RIG, share = fingers && addFingers(H, bones, fingers), bone = n => H.names.indexOf(n), headJoint = bone('head'), map = {}; // map: which picture each material uses
    const material = (name, kind, o) => G.add('materials', { name, ...o, extras: { photohuman: kind, ...o.extras } }), pbr = async (name, kind, jobs, w, h, o = {}, opt = {}) => { const p = await baker.bake(jobs, w, h, { rest, ...opt }), t = { color: G.texture(p.color, name + ' color'), normal: G.texture(p.normal, name + ' normal'), orm: G.texture(p.orm, name + ' roughness') }; return material(name, kind, { pbrMetallicRoughness: { baseColorTexture: { index: t.color }, metallicRoughnessTexture: { index: t.orm }, metallicFactor: 0, roughnessFactor: 1 }, normalTexture: { index: t.normal }, occlusionTexture: { index: t.orm }, ...o }); };
    /** A surface with a place in the picture for every triangle: its own coordinates where they serve, fresh ones where they overlap. at: [x, y, w, h] of the part of the picture it may use. */
    const flat = (s, w, h, own, at = [0, 0, 1, 1]) => {
      const c = compact(s.idx, s.lo), all = reader.read(s), n = c.from.length, take = (a, k, from) => { const o = new Float32Array(from.length * k); from.forEach((v, i) => { for (let j = 0; j < k; j++) o[i * k + j] = a[v * k + j]; }); return o; }; let from = c.from, idx = c.idx, uv;
      if (own) uv = own(take(all.P, 3, from), take(all.U, 2, from)); else {
        const u = arrange(take(all.U, 2, from), idx, w * at[2], GAP) || unwrap(take(all.P, 3, from), idx, round(w * at[2]), round(h * at[3]), GAP); from = u.from.map(v => c.from[v]); idx = u.idx; uv = u.uv;
      }
      for (let i = 0; i < uv.length; i += 2) { uv[i] = at[0] + clamp(uv[i]) * at[2]; uv[i + 1] = at[1] + clamp(uv[i + 1]) * at[3]; } return { s, from, idx, uv, P: take(all.P, 3, from), N: take(all.N, 3, from), take };
    };
    const job = (f, look, front) => ({ surface: f.s, mesh: rebuilt(gl, f.s, f.from, f.idx, f.uv), look, flat: front }), bake = async (name, kind, list, w, h, o, opt) => { try { return await pbr(name, kind, list, w, h, o, opt); } finally { list.forEach(j => j.mesh.free()); } };
    // joints and weights by number of the vertex in the body's or a garment's own list
    const bound = (n, geo, P, loose, soft) => { const J = new Uint8Array(n * 4), W = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const g = geo(i), e = g < H.nBody ? null : H.extras.find(x => g >= x.off && g < x.off + x.n), a = soft || e || H.a, o = (e ? g - e.off : g) * 4, I = [], w = []; for (let k = 0; k < 4; k++) if (a.skinWgt[o + k]) { I.push(H.main[a.skinIdx[o + k]]); /* the helpers against twisting go to their joint: other programs do not know them */ w.push(a.skinWgt[o + k] / 255); } share?.(e ? undefined : g, I, w); RIG.weigh(I, w, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], loose); pack(I, w, J, W, i); } return { J, W }; };
    const stuck = (n, j) => { const J = new Uint8Array(n * 4), W = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { J[i * 4] = j; W[i * 4] = 255; } return { J, W }; };

    // ---- skin ----
    const skin = parts('skin'), partNo = n => H.meta.materials.indexOf(n), geoOf = f => i => H.a.rGeo[f.s.lo + f.from[i]], moving = []; // moving: everything that follows the face; all of it goes into the mesh "Face" (not "Head", which is a joint: some programs rename one of two equal names)
    const ior = { extensions: { KHR_materials_ior: { ior: 1.4 } }, extras: { glow: [.0011, .00046, .00023].map(x => x * engine.params.sss) /* metres that red, green and blue light travel inside: glTF has no word for it, our Blender add-on reads it */ } }; G.json.extensionsUsed = ['KHR_materials_ior'];
    const headS = skin.find(s => s.vals.uPart === partNo('skinHead')), bodyS = skin.find(s => s.vals.uPart === partNo('skinBody')); if (bodyS) bodyS.idx = noScrap(H, bodyS.idx);
    const head = flat(headS, size, size); map.head = await bake('Skin head', 'skin', [job(head, 'o.albedo')], size, size, ior, { paint: await roots(engine, head, geoOf(head), baker.dark, rest) }); moving.push({ f: head, material: map.head, ...bound(head.from.length, geoOf(head), head.P) }); await rest(.22);
    if (bodyS) { // the hands get a picture of their own: in that of the body a nail would be a dozen pixels wide
      const [arms, hands] = handsOf(H, bodyS), list = []; for (const [s, name, own] of [[arms, 'Skin body'], [hands, 'Skin hands', spread]]) if (s.idx.length) { const f = flat(s, size, size, own), m = await bake(name, 'skin', [job(f, 'o.albedo')], size, size, ior, { ormScale: 2 }); list.push({ ...f, ...bound(f.from.length, geoOf(f), f.P), material: m }); } meshes.push({ name: 'Skin', prims: [joined(list)] });
    } await rest(.34);
    // ---- mouth: painted half open, with the light that gets in between the lips then: other programs light it as if the lips were not there ----
    if (mat('mouth')) { const open = base.slice(); for (const [k, v] of [['jaw_drop', .6], ['lip_corner_puller_l', .5], ['lip_corner_puller_r', .5]]) if (k in X) open[X[k]] = v; stand(open); const s = parts('mouth')[0]; stand(base); if (s) { const f = flat(s, size / 2, size / 2); stand(open); const m = await bake('Mouth', 'mouth', [job(f, 'o.albedo*o.diffuse')], size / 2, size / 2); stand(base); moving.push({ f, material: m, still: true, ...stuck(f.from.length, headJoint) }); } } await rest(.38);
    // ---- eyes: seen from the front, which draws the iris behind the cornea on to its surface ----
    const eyeS = parts('eyes'); for (const s of eyeS) s.vals.uSoftC = [0, 0, 0]; /* the bright spot belongs to the light, not to the eye */ if (eyeS.length) {
      const S = size, disc = e => P => { const c = H.eyes[e], uv = new Float32Array(P.length / 3 * 2); for (let i = 0; i < uv.length / 2; i++) { const x = P[i * 3] - c[0], y = P[i * 3 + 1] - c[1], z = P[i * 3 + 2] - c[2], l = hypot(x, y, z), r = .49 * (Math.acos(clamp(z / l, -1, 1)) / (118 * PI / 180)) ** .65, m = hypot(x, y) || 1; uv[i * 2] = .5 + x / m * r; uv[i * 2 + 1] = .5 - y / m * r; } return uv; };
      const kind = eyeS.map(s => { const k = attribute(gl, s, 2); return k && k.some(v => v > .5) ? 'rim' : 'ball'; }), fs = eyeS.map((s, i) => { const f = flat(s, S, S, kind[i] === 'ball' ? disc(s.vals.uPart) : null, [s.vals.uPart ? .5 : 0, kind[i] === 'ball' ? 0 : .5, .5, .5]); return kind[i] === 'rim' ? outward(f) : f; }), m = await bake('Eyes', 'eye', fs.map(f => job(f, LIT, true)), S, S, {}, { ormScale: 2 });
      const balls = fs.filter((f, i) => kind[i] === 'ball'); meshes.push({ name: 'Eyes', prims: balls.map(f => ({ ...f, ...stuck(f.from.length, bone(f.s.vals.uPart ? 'right_eye' : 'left_eye')), material: m })) }); fs.forEach((f, i) => { if (kind[i] === 'rim') moving.push({ f, material: m, ...stuck(f.from.length, headJoint) }); });
    } await rest(.46);
    // ---- clothes and shoes ----
    const cloth = parts('cloth'), worn = engine.clothes?.worn || []; for (const [i, s] of cloth.entries()) {
      const g = worn.find(g => g.off === s.vals.uOff), kind = g?.def?.kind; if (g?.def?.knit && s.material.knit) s.material = s.material.knit; const w = kind === 'shoes' ? size / 2 : size, f = flat(s, w, w), name = g?.def?.label || 'Clothes ' + (i + 1), m = await bake(name, 'cloth', [{ ...job(f, 'o.specular'), calm: kind === 'top' /* what lies deep in the folds of the armpit comes to light in the T-pose */ }], w, w, { doubleSided: true }, { ormScale: 2 });
      meshes.push({ name, prims: [{ ...f, ...bound(f.from.length, i => s.vals.uOff + g.rGeo[s.lo + f.from[i]], f.P, !/^(bottom|under|shoes)$/.test(kind), await evened(engine, g, bones)), material: m, cloth: true, top: kind === 'top' }] }); await rest(.46 + .2 * (i + 1) / cloth.length);
    }
    for (const n of ['glasses', 'earrings']) { const p = worn_(engine, n, parts(n), reader, material); if (p.length) meshes.push({ name: n[0].toUpperCase() + n.slice(1), prims: p.map(q => ({ ...q, ...stuck(q.P.length / 3, headJoint) })) }); }
    // ---- hair ----
    const middle = [0, (H.eyes[0][1] + H.eyes[1][1]) / 2 + .02, H.joints[headJoint * 3 + 2] + .02], hair = []; for (const n of ['scalp', 'sides', 'edge', 'beard', 'brows', 'lashes']) { stand(base); const h = grow(engine, n, middle, baker.dark); if (h) hair.push(h); await rest(); }
    if (hair.length) {
      const m = material('Hair', 'hair', { pbrMetallicRoughness: { baseColorTexture: { index: G.texture(await png(SHEET, SHEET, sheet(hair)), 'Hair color') }, metallicFactor: 0, roughnessFactor: clamp(.5 + .25 * (engine.params.hair?.roughness || 0)) }, alphaMode: 'MASK', alphaCutoff: .35, extensions: { KHR_materials_specular: { specularFactor: .5 } } }); G.json.extensionsUsed.push('KHR_materials_specular'); // programs that do not know this show hair a little greyer
      const onHead = []; for (const h of hair) { const q = { P: h.X, N: h.N, uv: h.U, idx: h.idx, material: m, ...stuck(h.X.length / 3, headJoint) }; if (!['scalp', 'sides', 'edge'].includes(h.name)) { moving.push({ ...q, hair: h }); continue; } const chest = bone('spine_3'); for (let i = 0; i < q.J.length / 4; i++) { const w = follows(h.X[i * 3 + 1], H); if (w < .999) pack([headJoint, chest], [w, 1 - w], q.J, q.W, i); } onHead.push(q); } if (onHead.length) meshes.push({ name: 'Hair', prims: onHead });
    } await rest(.72);
    // ---- every expression once: how far each vertex moves, and how its normal turns ----
    const list = shapes(H.meta.expressions), prims = moving.map(m => ({ ...(m.f || m), ...m, targets: [] })); for (const [t, sh] of list.entries()) {
      const e = base.slice(); for (const n in sh.set) { e[X[n]] = /^eyes_closed/.test(n) ? 1 : e[X[n]] + sh.set[n]; const wide = X[n.replace('eyes_closed', 'upper_lid_raiser')]; if (wide !== X[n]) e[wide] = 0; /* eyes that are always wide open close all the way too */ } stand(e); const seen = new Map();
      for (const p of prims) { let P, N; if (p.hair) P = p.hair.shape(); else { let r = seen.get(p.s); if (!r) seen.set(p.s, r = reader.read(p.s)); P = p.take(r.P, 3, p.from); if (!p.still) N = p.take(r.N, 3, p.from); /* teeth and tongue sit in the dark: their turning light is not worth a megabyte */ } p.targets.push(moved(p, P, N, p.hair ? 5e-4 : N ? 2.5e-5 : 1e-4)); } await rest(.72 + .24 * (t + 1) / list.length);
    }
    meshes.unshift({ name: 'Face', prims, targets: list.map(s => s.name) }); stand(base); await rest(.97);
    const all = meshes.flatMap(m => m.prims), nude = meshes.find(m => m.name === 'Skin'); for (const p of all) { for (const k of ['P', 'N']) p[k] = p[k].slice(); } if (nude) inside(bones, nude.prims[0], all.filter(p => p.top)); all.forEach(raise(bones)); if (nude && share) { const p = nude.prims[0]; fuller(bones, p); Object.assign(p, finer(bones, p)); } if (nude) nude.prims = apart(nude.prims[0]);
    const low = write(G, engine, meshes, bones, list, licence); if (scene) await addScene(engine, G, low, scene, behind, rest); const blob = G.blob(); onProgress(1); return blob;
  } finally {
    H.expr.set(keep.expr); H.pose.set(keep.pose); H.root = keep.root; H.fingers.set(keep.fingers); engine.photo = false; if (dress) { dress.still = false; dress.cover(); } if (rings) rings.jolt = true; if (!gl.isContextLost()) { reader.dispose(); baker.dispose(); H.update(); eyes?.update?.(engine, 0); H.update(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); } engine.reset = true; engine.prevVP = null;
  }
}

/** The triangles of the body without the small piece the clothes leave between the legs, where nobody sees it. */
function noScrap(H, idx) {
  const g = H.a.rGeo, up = new Map(), root = v => { let p; while ((p = up.get(v)) !== undefined && p !== v) v = p; return v; }, size = new Map(); for (let t = 0; t < idx.length; t += 3) { const r = root(g[idx[t]]); up.set(r, r); for (const k of [1, 2]) up.set(root(g[idx[t + k]]), r); }
  for (const v of up.keys()) { const r = root(v), s = size.get(r) || { n: 0, side: 0, top: 0 }; s.n++; s.side = max(s.side, abs(H.template[v * 3])); s.top = max(s.top, H.template[v * 3 + 1]); size.set(r, s); }
  return idx.filter((v, i) => { const s = size.get(root(g[idx[i - i % 3]])); return s.n > 300 || s.side > .1 || s.top > .95; });
}
/** Every triangle turned so that its front is where its normals point. The tear line of the right eye is a mirror image, and the app draws both sides of it. */
function outward(f) {
  const { P, N, idx } = f; for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], u = [0, 1, 2].map(k => P[b + k] - P[a + k]), v = [0, 1, 2].map(k => P[c + k] - P[a + k]), n = k => N[a + k] + N[b + k] + N[c + k]; if ((u[1] * v[2] - u[2] * v[1]) * n(0) + (u[2] * v[0] - u[0] * v[2]) * n(1) + (u[0] * v[1] - u[1] * v[0]) * n(2) < 0) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]]; } return f;
}
/** Joints and weights of a top as the app uses them when it moves: they change slowly along the cloth, or a raised arm would show jagged edges in the armpit. undefined for clothes that have no such sheet, or if it cannot be loaded. */
async function evened(engine, g, bones) {
  const sim = g?.meta?.sim; if (!sim) return; try { const { loadSheet, skinOf, restOf, NEAR } = await import('../cloth/sheet.js'), sheet = await (engine.human.cloth?.sheets?.get(g.id) || loadSheet(`${engine.base}garments/${g.id}_sim.bin`, sim)), own = skinOf(sheet, g, engine.human), k = sleeves(sheet, { gI: own.gI.map(j => engine.human.main[j]), gW: own.gW }, restOf(sheet, engine.human.rest, g.off), bones, g.n, NEAR); return { skinIdx: k.gI, skinWgt: k.gW }; } catch (e) { console.warn('3D model: ' + e.message); }
}
/** Glasses and earrings: plain materials, sorted by what each triangle is made of (kept as a number in the last part of attribute 2). */
function worn_(engine, name, list, reader, material) {
  const g = engine[name], gl = engine.gl; if (!list.length || !g) return []; const u = g.uniforms(), lens = name === 'glasses' && g.lens ? [{ ...list[0], ...whole(gl, g.lens) }] : [], out = new Map();
  const mats = name === 'glasses' ? () => {
    const { uBody: b, uMark: k, uMetal: m, uPaint: p, uTint: t } = g.look, clear = !!g.clear, tint = t.slice(0, 3).map(v => v ** .5), dark = 1 - (t[0] + t[1] + t[2]) / 3, mix = b.slice(0, 3).map((v, i) => b[3] === 1 ? v * .55 + k[i] * .45 : v), acetate = ['Frame', { pbrMetallicRoughness: { baseColorFactor: [...mix, clear ? .45 : 1], metallicFactor: 0, roughnessFactor: .16 }, ...(clear ? { alphaMode: 'BLEND', doubleSided: true } : {}) }];
    return { 0: acetate, 3: acetate, 1: ['Metal', { pbrMetallicRoughness: p[3] > .5 ? { baseColorFactor: [...p.slice(0, 3), 1], metallicFactor: 0, roughnessFactor: .3 } : { baseColorFactor: [...m.slice(0, 3), 1], metallicFactor: 1, roughnessFactor: m[3] } }], 2: ['Pads', { pbrMetallicRoughness: { baseColorFactor: [.66, .64, .6, .4], metallicFactor: 0, roughnessFactor: .3 }, alphaMode: 'BLEND' }], 4: ['Pads', { pbrMetallicRoughness: { baseColorFactor: [.62, .7, .68, .4], metallicFactor: 0, roughnessFactor: .15 }, alphaMode: 'BLEND' }], 9: ['Lenses', { pbrMetallicRoughness: { baseColorFactor: [...tint.map(v => dark > .3 ? v * .06 : v), clamp(dark, .07, .97)], metallicFactor: 0, roughnessFactor: .03 }, alphaMode: 'BLEND' }] };
  } : () => ({ 0: ['Earring metal', { pbrMetallicRoughness: { baseColorFactor: [...u.uMetal.slice(0, 3), 1], metallicFactor: 1, roughnessFactor: u.uMetal[3] } }], 1: ['Stone', { pbrMetallicRoughness: { baseColorFactor: [.86, .9, .95, 1], metallicFactor: .6, roughnessFactor: .04 } }], 2: ['Pearl', { pbrMetallicRoughness: { baseColorFactor: [.71, .625, .53, 1], metallicFactor: 0, roughnessFactor: .18 } }] });
  const M = mats(), made = {};
  for (const s of [...list, ...lens]) {
    const r = reader.read(s), T = attribute(gl, s, 2); if (!T) continue; const n = s.hi - s.lo, by = {}; for (let c = 0; c < s.copies; c++) for (let i = 0; i < s.idx.length; i += 3) { const k = round(T[(s.idx[i] - s.lo) * 4 + 3]) % 16, d = M[k]; if (!d) continue; const L = by[d[0]] ||= []; for (let q = 0; q < 3; q++) L.push(s.idx[i + q] - s.lo + c * n); made[d[0]] ??= d[1]; }
    for (const k in by) { const c = compact(by[k]), o = out.get(k) || []; o.push({ idx: c.idx, P: Float32Array.from({ length: c.from.length * 3 }, (_, i) => r.P[c.from[i / 3 | 0] * 3 + i % 3]), N: Float32Array.from({ length: c.from.length * 3 }, (_, i) => r.N[c.from[i / 3 | 0] * 3 + i % 3]) }); out.set(k, o); }
  }
  return [...out].flatMap(([k, L]) => { const m = material(k, k === 'Lenses' ? 'lens' : k === 'Stone' ? 'stone' : made[k].alphaMode ? 'clear' : 'solid', made[k]); return L.map(q => ({ ...q, material: m })); });
}
/** A mesh kept as {vao, count} with 16-bit triangles, as surfaces() would give it. */
function whole(gl, m) { gl.bindVertexArray(m.vao); const raw = new Uint16Array(m.count); gl.getBufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, raw); gl.bindVertexArray(null); const idx = Uint32Array.from(raw); let lo = Infinity, hi = 0; for (const i of idx) { lo = min(lo, i); hi = max(hi, i); } return { vao: m.vao, idx, lo, hi: hi + 1, copies: 1 }; }

/** What changed against the rest pose, only the vertices where it can be seen: {at, P, N}. least: metres, added up over the axes. */
function moved(p, P, N, least = N ? 2.5e-5 : 1e-4) {
  const n = P.length / 3, at = []; for (let i = 0; i < n; i++) { const o = i * 3; if (abs(P[o] - p.P[o]) + abs(P[o + 1] - p.P[o + 1]) + abs(P[o + 2] - p.P[o + 2]) > least || N && abs(N[o] - p.N[o]) + abs(N[o + 1] - p.N[o + 1]) + abs(N[o + 2] - p.N[o + 2]) > .012) at.push(i); }
  const d = (a, b) => { const o = new Float32Array(at.length * 3); at.forEach((i, k) => { for (let c = 0; c < 3; c++) o[k * 3 + c] = a[i * 3 + c] - b[i * 3 + c]; }); return o; }; return { at: (n > 65535 ? Uint32Array : Uint16Array).from(at), P: d(P, p.P), N: N ? d(N, p.N) : null };
}

function write(G, engine, meshes, bones, list, licence) {
  let low = Infinity; for (const m of meshes) for (const p of m.prims) for (let i = 1; i < p.P.length; i += 3) low = min(low, p.P[i]); // the floor is where the soles are: other programs put a figure down at its origin
  for (const m of meshes) for (const p of m.prims) for (let i = 1; i < p.P.length; i += 3) p.P[i] -= low; bones = bones.map(b => ({ ...b, at: [b.at[0], b.at[1] - low, b.at[2]] }));
  const J = G.json, H = engine.human, person = engine.people?.current, title = person?.name || 'Person', R3 = v => v.map(x => round(x * 1e6) / 1e6);
  const first = J.nodes.length; bones.forEach((b, i) => { const p = b.parent < 0 ? [0, 0, 0] : bones[b.parent].at; J.nodes.push({ name: b.name, translation: R3(b.at.map((x, k) => x - p[k])), ...(b.own && b.own !== b.name ? { extras: { photohuman: b.own } } : {}) }); }); bones.forEach((b, i) => { if (b.parent >= 0) (J.nodes[first + b.parent].children ||= []).push(first + i); });
  const armature = G.add('nodes', { name: 'Armature', children: bones.flatMap((b, i) => b.parent < 0 ? [first + i] : []) }), bind = new Float32Array(bones.length * 16); bones.forEach((b, i) => { bind[i * 16] = bind[i * 16 + 5] = bind[i * 16 + 10] = bind[i * 16 + 15] = 1; for (let k = 0; k < 3; k++) bind[i * 16 + 12 + k] = -b.at[k]; });
  G.add('skins', { name: 'Skeleton', joints: bones.map((b, i) => first + i), skeleton: first + bones.findIndex(b => b.parent < 0), inverseBindMatrices: G.accessor(bind, 16) }); J.scenes[0] = { name: title, nodes: [armature] };
  for (const m of meshes) {
    const prims = m.prims.map(p => {
      const n = p.P.length / 3, V = 34962, a = { POSITION: G.accessor(p.P, 3, { target: V, bounds: true }), NORMAL: G.accessor(unit(p.N), 3, { target: V }) }; if (p.uv) a.TEXCOORD_0 = G.accessor(p.uv, 2, { target: V }); a.JOINTS_0 = G.accessor(p.J, 4, { target: V }); a.WEIGHTS_0 = G.accessor(p.W, 4, { target: V, normalized: true });
      const o = { attributes: a, indices: G.accessor(n > 65534 ? Uint32Array.from(p.idx) : Uint16Array.from(p.idx), 1, { target: 34963 }), material: p.material }; if (m.targets) { let none = -1; const zero = () => none < 0 ? none = G.sparse(n, new Uint16Array(0), new Float32Array(0), true) : none; o.targets = p.targets.map(t => ({ POSITION: t.at.length ? G.sparse(n, t.at, t.P, true) : zero(), ...(t.N || p.targets.some(q => q.N) ? { NORMAL: t.at.length ? G.sparse(n, t.at, t.N) : zero() } : {}) })); } return o;
    });
    const mesh = G.add('meshes', { name: m.name, primitives: prims, ...(m.targets ? { weights: m.targets.map(() => 0), extras: { targetNames: m.targets } } : {}) }); J.scenes[0].nodes.push(G.add('nodes', { name: m.name, mesh, skin: 0 }));
  }
  Object.assign(J.asset, { copyright: LICENCE[0], extras: {
    title, units: 'metres, +Y up, the person looks along +Z and stands on y = 0', licences: [LICENCE[0], licence, LICENCE[1]], ...(ofPhoto(engine) ? { consent: 'Made from a photo. Show or pass on this model only if the person in the photo agrees.' } : {}),
    expressions: { about: 'Shapes with ARKit names follow Apple\'s 52 face shapes; the others are finer parts under Photohuman\'s own names. Use a joined shape or its parts, not both. mouthClose works together with jawOpen. The eyeballs turn by the joints LeftEye and RightEye; the eyeLook shapes move only the lids and are full at the angles given.', eyeLookFullAtDegrees: { up: 25, down: 30, side: 34 }, madeOf: Object.fromEntries(list.map(s => [s.name, s.set])) },
    skeleton: 'At rest the person stands in a T-pose: arms straight out to the sides, palms down, fingers straight. Rest rotations are zero. Names follow Mixamo and Ready Player Me. Our own joint names are in the extras of each joint.',
  } }); return low;
}
function unit(N) { for (let i = 0; i < N.length; i += 3) { const l = hypot(N[i], N[i + 1], N[i + 2]); if (l > 1e-6) { N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } else { N[i] = 0; N[i + 1] = 1; N[i + 2] = 0; } } return N; }
