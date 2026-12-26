// The app's own face without a browser: src/core/human.js, src/acting/face.js and the teeth of src/materials/mouth.js run on a WebGL that does nothing.
// Everything about a face that is worked out on the processor can be measured this way in seconds, for every person. Used by tools/test_face.mjs.
import { readFileSync } from 'fs'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
const fake = () => new Proxy({}, { get: (_, p) => { p = String(p); if (p === 'getParameter') return () => 4096; if (p === 'checkFramebufferStatus') return () => 'FRAMEBUFFER_COMPLETE'; if (/^[A-Z0-9_]+$/.test(p)) return p; return /^create|^getExtension/.test(p) ? () => ({}) : () => null; } });
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** Loads the app in `root` (default: this repository). mixes: a folder to take mixes.json and mixes.bin from instead of assets/. */
export async function open(root, { mixes } = {}) {
  root ||= path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const read = u => { const b = readFileSync(u); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  globalThis.fetch = async u => { let b; try { b = read(mixes && /\/mixes\.(json|bin)$/.test(u) ? path.join(mixes, path.basename(u)) : u); } catch { return { ok: false, status: 404 }; } return { ok: true, status: 200, json: async () => JSON.parse(Buffer.from(b)), arrayBuffer: async () => b, blob: async () => ({ type: 'image/jpeg' }) }; };
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() { } });
  const use = f => import(pathToFileURL(path.join(root, 'src', f)).href), { Human } = await use('core/human.js'), F = await use('acting/face.js'), { createMouth } = await use('materials/mouth.js'), gl = fake();
  const t0 = performance.now(), H = new Human(gl, root + '/assets/'); await H.load(); const loaded = performance.now() - t0, face = new F.Face(H), index = JSON.parse(readFileSync(root + '/assets/people/index.json')), nMove = H.nMove, a = H.a, G = a.rGeo, R = a.region;
  const engine = { gl, human: H, base: root + '/assets/', prefix: '', params: { eyes: { teeth: 1 } }, photo: true, addMaterial: m => m, addModule: m => m }, mouth = await createMouth(engine, JSON.parse(readFileSync(root + '/assets/tex/eye_data.json')));
  /** Puts somebody on, with the face and body settings they come with. null = the average head. */
  const who = id => {
    const e = index.find(p => p.id === id), n = H.nBody * 3; for (const s of ['face', 'body']) for (const k in H.sliders[s]) H.sliders[s][k] = e?.params?.[s]?.[k] || 0;
    if (!e) H.setPerson({ base: H.template.slice(), joints: H.templateJoints.slice(), eyes: H.meta.eyes.map(x => x.slice()) }); else { const b = read(`${root}/assets/people/${e.mesh}`), q = new Int16Array(b, 0, n), f = new Float32Array(b, Math.ceil(n / 2) * 4, 56); H.setPerson({ base: Float32Array.from(q, x => x * e.scale), joints: f.slice(0, 48), eyes: [[...f.slice(48, 52)], [...f.slice(52, 56)]] }); }
    H.expr.fill(0); H.shape(); H._express(); mouth.update(); mouth.lipUniforms();
  };
  /** Sets controls by name and works the face out as the app does. set: names -> weights; raw: without Face.finish(); shut, seal, quiet: see there. Returns H.cur (4 numbers per vertex, rest space of the head). */
  const pose = ({ set = {}, raw = false, shut = [0, 0], seal = 0, quiet = 0 } = {}) => { const w = F.weights(H, set); if (!raw) face.finish(w, shut, seal, quiet); H.expr.set(w); H._express(); mouth.update(); return H.cur; };
  // ---- teeth as drawn: the vertex shader of materials/mouth.js once more
  const T = readFileSync(root + '/assets/tex/mouth_teeth.bin'), buf = T.buffer.slice(T.byteOffset, T.byteOffset + T.length), [nT, nI] = new Uint32Array(buf, 0, 4), S = new Int16Array(buf, 16, nT * 10), ids = Uint16Array.from({ length: nT }, (_, i) => S[i * 10 + 3]), P = Float32Array.from({ length: nT * 3 }, (_, i) => S[(i / 3 | 0) * 10 + i % 3] / 12000), rowTri = new Uint16Array(buf, 16 + nT * 20, nI);
  /** Where teeth and gums are drawn in the present pose: 4 numbers per vertex, null while the lips hide them. free: without the shift behind the lips. */
  const teeth = (free = false, out = new Float32Array(nT * 4)) => {
    const U = mouth.lipUniforms(), J = U.uJaw, [ox, oy, oz] = U.uLipO, [x0, x1, , open] = U.uLipX; if (open < .05 && !free) return null; const at = x => { const t = clamp((x - x0) / (x1 - x0), 0, 1) * 16, i = Math.min(t | 0, 15), f = t - i; return [0, 1, 2, 3].map(c => U.uLip[i * 4 + c] * (1 - f) + U.uLip[i * 4 + 4 + c] * f); };
    for (let i = 0; i < nT; i++) {
      const id = ids[i], gum = id > 29, low = id > 30.5 || id > 13.5 && !gum, o = low ? 30 : 0, x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], b = U.uBack, B = low ? 4 : 0, t = clamp(y * 2, 0, 1), s = low ? 0 : 1 - t * t * (3 - 2 * t), v = [0, 1, 2].map(c => J[o + c] + J[o + 3 + c] * x + J[o + 6 + c] * y + J[o + 9 + c] * z + J[o + 12 + c] * x * x + J[o + 15 + c] * z * z + J[o + 18 + c] * x * z + J[o + 21 + c] * x * y + J[o + 24 + c] * y * z + J[o + 27 + c] * y * y);
      if (!free) {
        v[2] -= b[B] + b[2] * s + (b[B + 1] + b[3] * s) * x * x; const p = [(v[0] - ox) * 1e3, (v[1] - oy) * 1e3, (v[2] - oz) * 1e3], L = at(p[0]), under = L[1] - p[1], d = .001 * Math.max(4.5 * smooth(1, 6, Math.max(under, p[1] - L[0])), clamp((p[2] - L[3] + 1) * 1.4, 0, 6) * smooth(0, .8, under)), l = Math.hypot(p[0], 25); v[0] -= p[0] / l * d; v[2] -= 25 / l * d;
      }
      out[i * 4] = v[0]; out[i * 4 + 1] = v[1]; out[i * 4 + 2] = v[2];
    } return out;
  };
  // ---- what shows through what, seen from the front
  const W = 180, size = .09, tri = (I, keep) => { const o = []; for (let i = 0; i < I.length; i += 3) { const t = [G[I[i]], G[I[i + 1]], G[I[i + 2]]]; if (t.every(keep)) o.push(...t); } return Uint16Array.from(o); }, near = v => Math.abs(H.template[v * 3]) < .06 && H.template[v * 3 + 1] > 1.45 && H.template[v * 3 + 1] < 1.62 && H.template[v * 3 + 2] > .06, tris = { mouth: tri(a.idx_skinHead, near), skin: tri(a.idx_skinHead, v => near(v) && R[v * 8 + 2] < 60), lining: tri(a.idx_skinHead, v => near(v) && R[v * 8 + 2] > 200), crowns: rowTri.filter((_, i) => ids[rowTri[i - i % 3]] < 28) }, maps = {};
  const depth = (name, P, I, turned) => { // foremost surface in every half millimetre; turned: marks where that surface shows its back
    const z = (maps[name] ||= new Float32Array(W * W)).fill(-9), y0 = depth.y, k = W / size; for (let i = 0; i < I.length; i += 3) {
      const A = I[i] * 4, B = I[i + 1] * 4, C = I[i + 2] * 4, za = P[A + 2], zb = P[B + 2], zc = P[C + 2]; if (Math.max(za, zb, zc) < .07) continue; const ax = P[A] * k + W / 2, bx = P[B] * k + W / 2, cx = P[C] * k + W / 2, ay = (P[A + 1] - y0) * k + W / 2, by = (P[B + 1] - y0) * k + W / 2, cy = (P[C + 1] - y0) * k + W / 2, ar = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(ar) < 1e-9) continue;
      const x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx))), y1 = Math.min(W - 1, Math.floor(Math.max(ay, by, cy))); for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= x1; x++) { const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / ar, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / ar, w = 1 - u - v; if (u < 0 || v < 0 || w < 0) continue; const d = u * za + v * zb + w * zc, o = y * W + x; if (d > z[o]) { z[o] = d; if (turned) turned[o] = ar < 0 ? 1 : 0; } }
    } return z;
  };
  /** Square millimetres of the present pose, seen from the front: [teeth and gums as drawn that show through the skin, lining of the mouth that does, skin that lies inside the teeth where they would stand if they did not give way to the lips, skin round the mouth that shows its back: the app does not draw that, so it is a hole]. */
  const back = new Uint8Array(W * W), row0 = new Float32Array(nT * 4), through = () => {
    depth.y = H.rest[face.lip[2][0] * 3 + 1]; const c = H.cur, s = depth('skin', c, tris.skin), k = depth('lining', c, tris.lining), g = depth('teeth', teeth(true, row0), tris.crowns), D = teeth(), t = D && depth('row', D, rowTri), n = [0, 0, 0, 0], u = (size / W) ** 2 * 1e6; back.fill(0); const m = depth('mouth', c, tris.mouth, back);
    for (let i = 0; i < W * W; i++) { const z = s[i]; if (back[i] && i < W * W * .74 && m[i] > .1 && !(t && t[i] > m[i])) n[3] += u; if (z < -1) continue; if (t && t[i] > z && t[i] - z < .012) n[0] += u; if (k[i] > z + .0001 && k[i] - z < .012) n[1] += u; if (g[i] > z && g[i] - z < .012) n[2] += u; } return n;
  };
  return { root, H, F, face, mouth, loaded, people: index.map(p => p.id), who, pose, teeth, through, depth, maps, W, size, rows: { id: ids, tri: rowTri, P }, use };
}
// two controls at full strength, as somebody can set them with the muscle sliders or a camera asks for
const M = { smile: { lip_corner_puller: 1, cheek_raiser: .55, lid_tightener: .12 }, stretch: { lip_stretcher: 1 }, puff: { cheek_puff: 1 }, jawL: { jaw_sideways_left: 1 }, left: { mouth_left: 1 }, thrust: { jaw_thrust: 1 }, cDown: { lip_corner_depressor: 1 }, suckB: { lip_suck_b: 1 }, up: { upper_lip_raiser: 1 }, low: { lower_lip_depressor: 1 }, jaw: { jaw_drop: .5 }, chin: { chin_raiser_b: 1, chin_raiser_t: .95 }, tight: { lip_tightener: 1 } };
/** The 91 combinations of them: name, job for pose(). */
export const pairs = () => { const N = Object.keys(M), o = []; for (let i = 0; i < N.length; i++) for (let j = i; j < N.length; j++) o.push([N[i] + ' + ' + N[j], { set: { ...M[N[i]], ...M[N[j]] } }]); return o; };
/** Every feeling, plain and at 150 percent, and with sixteen sounds on top, blended as src/acting/acting.js does. */
export async function speaking(S) {
  const { FEELINGS, zone } = await S.use('acting/feelings.js'), { SOUND, PARTS } = await S.use('acting/lipsync.js'), keep = n => /brow|lid/.test(zone(n)) ? 1 : .45, o = [];
  for (const f in FEELINGS) { const E = Object.entries(FEELINGS[f].face); o.push([f, { set: FEELINGS[f].face, quiet: 1 }], [f + ' x 1.5', { set: Object.fromEntries(E.map(([k, v]) => [k, v * 1.5])), quiet: 1 }]);
    for (const c of 'iæɑɔuʊpmfθtsʃwɹl') { const set = {}; for (const [k, v] of E) set[k] = v * keep(k); for (const p in SOUND[c].t) for (const k in PARTS[p]) set[k] = (set[k] || 0) + PARTS[p][k] * SOUND[c].t[p]; o.push([`${f} + ${c}`, { set, seal: 'pbm'.includes(c) ? 1 : 0 }]); } }
  return o;
}
/** One control moves from 0 to 1 while another is held: name -> function of t. */
export const sweeps = () => [['smile while stretched', t => ({ lip_corner_puller: t, cheek_raiser: .55 * t, lip_stretcher: 1 })], ['smile with the jaw to the side', t => ({ lip_corner_puller: t, jaw_sideways_left: 1 })], ['jaw while smiling', t => ({ lip_corner_puller: 1, cheek_raiser: .55, jaw_drop: t })], ['jaw while puckering', t => ({ lip_pucker: 1, jaw_drop: t * .6 })], ['chin while stretched', t => ({ lip_stretcher: 1, chin_raiser_b: t, chin_raiser_t: .95 * t })]];
