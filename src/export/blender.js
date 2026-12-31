// "Every hair, light and camera, for Blender": what glTF has no words for goes into the file as plain data (asset.extras.photohuman), beside the model that every program reads: all hairs of the head as curves,
// the light of the place, the lamps, what is behind the person and the film curve. The camera goes in as glTF knows it. tools/blender/photohuman_import.py puts it together again. After the export by NandaIda in pull request 24.
import { Program, FULL_VS } from '../core/gl.js';
import * as M from '../core/math.js';
import { fetchBytes } from '../core/human.js';
import { VERTEX } from '../shaders/common.glsl.js';
import { STRANDS } from '../hair/hair.glsl.js';
import { lay } from './cards.js';
const STEP = 5e-5, THIN = 1e-6, MIDDLE = [0, 1.5, 0], PART = 16384; // metres per step of a place and of a half width; places count from MIDDLE; hairs read at a time

const packed = async parts => new Response(new Blob(parts).stream().pipeThrough(new CompressionStream('deflate'))).blob(), WIDE = 960; // pixels of what is behind the person: it is out of focus

/** The place alone, as the camera of `view` sees it: light as red, green, blue and a common exponent, bottom row first. Draws a photo, so it has to be done before the export holds everything still. null when there is no room. */
export async function backdrop(engine, photo, view, signal) {
  const { target, yaw, pitch, dist, fov } = view, all = engine.materials, gl = engine.gl; if (engine.params.backdrop !== 'room' || !globalThis.CompressionStream) return null; Object.assign(engine.camera, { target, yaw, pitch, dist, fov }); engine.materials = [];
  try {
    const k = Math.min(1, WIDE / view.width); if (!await photo({ width: view.width * k, height: Math.round(view.height * k), samples: 12, signal })) return null; const { fb, w: width, h: height } = engine.rt.hist[engine.hi], f = new Float32Array(width * height * 4), o = new Uint8Array(f.length); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, f); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let i = 0; i < f.length; i += 4) { const m = Math.max(f[i], f[i + 1], f[i + 2]); if (!(m > 1e-6)) continue; const e = Math.ceil(Math.log2(m) + 1e-6); for (let c = 0; c < 3; c++) o[i + c] = Math.max(0, f[i + c]) * 256 / 2 ** e; o[i + 3] = e + 128; } return { width, height, data: await packed([o]) };
  } finally { engine.materials = all; }
}

/** Every hair on the head at rest, moved up by -low like the rest of the file. Ten numbers for each point: x y z in 16 bits (low bytes, then high ones), half width, red, green and blue (the hair's own colour without light, as
 *  square roots). A place is kept as the change of the change from point to point, width and colour as the change, and all first numbers lie together, then all second ones and so on: packed like that they take a fifth of the space. */
async function strands(engine, G, low, rest) {
  const gl = engine.gl, L = engine.hair?.layers?.scalp; if (!L?.n || L.grown === 0 || !globalThis.CompressionStream) return null; const K = L.K, prog = new Program(gl, 'hair colour', FULL_VS, engine.prefix + VERTEX + STRANDS, { OWN_COLOUR: 1 }), l = lay(engine, L, L.n, null, false, prog), B = Array.from({ length: 10 }, () => new Uint8Array(L.n * K)); let n = 0, o = 0;
  try {
    for (let first = 0; first < L.n; first += PART) {
      const m = Math.min(PART, L.n - first), P = l.get(0, first, m), C = l.get(1, first, m), was = new Int32Array(10); for (let i = 0; i < m; i++) {
        const a = i * K * 4; if (!(P[a + 3] > 0)) continue; was.fill(0); n++; for (let k = 0; k < K; k++, o++) {
          const q = a + k * 4; for (let c = 0; c < 3; c++) { const v = Math.round((P[q + c] - (c === 1 ? low : 0) - MIDDLE[c]) / STEP), d = v - was[c], e = d - was[c + 3]; was[c] = v; was[c + 3] = d; B[c * 2][o] = e; B[c * 2 + 1][o] = e >> 8; }
          for (let c = 0; c < 4; c++) { const v = Math.min(255, Math.round(c ? 255 * Math.sqrt(M.clamp(C[q + c - 1])) : P[q + 3] / THIN)); B[6 + c][o] = v - was[6 + c]; was[6 + c] = v; }
        }
      } await rest();
    }
  } finally { l.free(); gl.deleteProgram(prog.p); }
  return n ? { strands: n, points: K, step: STEP, thin: THIN, middle: MIDDLE, data: G.view(await packed(B.map(b => b.subarray(0, o)))) } : null;
}

/** Adds it all to a finished file. low: height of the soles, where the file has its 0. view: {width, height, ...a camera as in engine.camera}. behind: from backdrop(). */
export async function addScene(engine, G, low, view, behind, rest) {
  const { params: P, env: V } = engine, env = V.cur, { width, height } = view, eye = engine.camPos(view), cam = M.invert(M.lookAt(eye, view.target)); cam[13] -= low; const lamp = l => { const y = l.yaw * M.DEG, p = l.pitch * M.DEG; return { dir: [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], irr: [l.power * (1 + .18 * l.warm), l.power, l.power * (1 - .42 * l.warm)], rad: l.size * M.DEG }; };
  G.json.scenes[0].nodes.push(G.add('nodes', { name: 'Camera', matrix: Array.from(cam), camera: (G.json.cameras ||= []).push({ type: 'perspective', perspective: { yfov: engine.fovOf(view.fov, width / height), aspectRatio: width / height, znear: .04, zfar: 100 } }) - 1 }));
  G.json.asset.extras.photohuman = { version: 2, about: 'For the Blender add-on in tools/blender of Photohuman. Other programs can leave it out.', hair: await strands(engine, G, low, rest),
    world: { size: [env.w, env.h], data: G.view(env.meta.bytes /* a studio is worked out, not loaded */ || await fetchBytes(`${V.url}${env.meta.id}.bin`)), rot: V.rot(), strength: P.envIntensity * (env.meta.level || 1) }, lamps: [...[P.key, P.rim].filter(l => l.on), ...engine.portrait ? [engine.portrait] : []].map(lamp), backdrop: behind && { ...behind, data: G.view(behind.data) }, colour: P.backdrop === 'room' ? null : Array.from(P.backdropColor),
    picture: { width, height }, grade: { exposure: P.exposure, contrast: P.contrast, saturation: P.saturation, warmth: P.warmth } };
}
