// "Use a video of a face": follows the face in a video from the person's device and copies its movement (never its looks). Nothing leaves the page.
import { DEG, clamp, smooth } from '../core/math.js';
import { weights } from './face.js';
// MediaPipe's 52 blendshape names -> our controls. The four eyeLook* pairs turn the eyeballs instead.
const L2 = (n, o) => ({ [n + 'Left']: Object.fromEntries(Object.entries(o).map(([k, v]) => [k + '_l', v])), [n + 'Right']: Object.fromEntries(Object.entries(o).map(([k, v]) => [k + '_r', v])) });
const MAP = {
  ...L2('browDown', { brow_lowerer: 1 }), browInnerUp: { inner_brow_raiser: 1 }, ...L2('browOuterUp', { outer_brow_raiser: 1 }), cheekPuff: { cheek_puff: 1 }, ...L2('cheekSquint', { cheek_raiser: 1 }), ...L2('eyeSquint', { lid_tightener: .7, cheek_raiser: .25 }), ...L2('eyeWide', { upper_lid_raiser: 1 }),
  jawForward: { jaw_thrust: 1 }, jawLeft: { jaw_sideways_left: 1 }, jawRight: { jaw_sideways_right: 1 }, jawOpen: { jaw_drop: 1 }, ...L2('mouthDimple', { dimpler: .8 }), ...L2('mouthFrown', { lip_corner_depressor: 1 }), mouthFunnel: { lip_funneler: .9 }, mouthPucker: { lip_pucker: 1 }, mouthLeft: { mouth_left: .9 }, mouthRight: { mouth_right: .9 },
  ...L2('mouthLowerDown', { lower_lip_depressor: 1 }), ...L2('mouthPress', { lip_pressor: .8 }), mouthRollLower: { lip_suck_b: .8 }, mouthRollUpper: { lip_suck_t: .8 }, mouthShrugLower: { chin_raiser_b: .8 }, mouthShrugUpper: { chin_raiser_t: .6 }, ...L2('mouthSmile', { lip_corner_puller: 1, cheek_raiser: .45 }), ...L2('mouthStretch', { lip_stretcher: .9 }), ...L2('mouthUpperUp', { upper_lip_raiser: 1 }), ...L2('noseSneer', { nose_wrinkler: 1 }),
};
// These read above zero on many resting faces: the resting level is learned and taken off. [share taken off, gain, dead zone]
const REST = [[/^brow/, .85, 1.15, .02], [/^eyeSquint|^cheekSquint/, .85, 1, .03], [/^eyeWide/, .7, 1.1, .02], [/^mouthPress|^mouthRoll|^mouthShrug|^mouthPucker|^mouthFunnel|^mouthClose/, .85, 1.1, .03], [/^mouthSmile|^mouthFrown|^mouthStretch|^mouthDimple|^mouthUpper|^mouthLower|^nose/, .7, 1.1, .02], [/^jawOpen/, .8, 1.05, .01], [/^jaw|^mouth(Left|Right)/, .9, 1, .02], [/^eyeBlink/, .75, 1.2, .05], [/^eyeLook/, .5, 1, 0]];
/** One-euro filter: calm when still, quick when moving. */
class Euro { constructor(cut, beta) { this.c = cut; this.b = beta; this.x = null; this.d = 0; } push(v, dt) { if (this.x == null) { this.x = v; return v; } const a = f => { const r = 2 * Math.PI * f * dt; return r / (r + 1); }; this.d += a(1) * ((v - this.x) / dt - this.d); this.x += a(this.c + this.b * Math.abs(this.d)) * (v - this.x); return this.x; } }
const friendly = (m, t) => Object.assign(new Error(m), { friendly: t });
const STUCK = 10e3, IDLE = 90e3;                                       // ms: a video that stands still for so long is damaged; the face finder is let go after so long without one

export class FaceVideo {
  constructor(acting) { this.A = acting; this.o = { w: 0, e: new Float32Array(68), head: [0, 0, 0], eye: [[0, 0], [0, 0]], seal: 0 }; this.cur = new Float32Array(68 + 7); this.vel = new Float32Array(75); this.want = new Float32Array(75); this.on = false; this.vendor = new URL('../../vendor/mediapipe/', import.meta.url).href; this.id = 0; this.element = null; }
  /** Starts the face finder once. */
  _finder() {
    return this.finder ||= (async () => {
      const src = new URL('./video.worker.js', import.meta.url).href, wait = w => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('no answer')), 60000); w.onmessage = ({ data }) => { clearTimeout(t); data.ready ? ok(w) : no(new Error(data.error)); }; w.onerror = e => { clearTimeout(t); no(new Error(e.message || 'worker')); }; w.postMessage({ init: this.vendor }); });
      for (const f of [() => new Worker(src), () => new Worker(URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(src)})`], { type: 'text/javascript' })))]) { let w; try { w = f(); await wait(w); return { w, find: m => new Promise((ok, no) => { w.onmessage = ({ data }) => data.error ? no(new Error(data.error)) : ok(data); w.postMessage(m, [m.frame]); }) }; } catch (e) { w?.terminate(); console.info('face finder worker:', e.message); } }
      const { FaceLandmarker } = await import(this.vendor + 'vision_bundle.mjs'), v = this.vendor, lm = await FaceLandmarker.createFromOptions({ wasmLoaderPath: v + 'vision_wasm_internal.js', wasmBinaryPath: v + 'vision_wasm_internal.wasm' }, { baseOptions: { modelAssetPath: v + 'face_landmarker.task', delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }); let last = -1;
      return { w: { terminate: () => lm.close() }, find: async m => { last = Math.max(last + 1, m.ms); const r = lm.detectForVideo(m.frame, last); m.frame.close?.(); const s = r.faceBlendshapes?.[0]?.categories, x = r.facialTransformationMatrixes?.[0]?.data; return { t: m.t, found: !!(s && x), shapes: s && Float32Array.from(s, c => c.score), names: s?.map(c => c.categoryName), m: x }; } };
    })().catch(e => { this.finder = null; throw e; });
  }
  _rest() { clearTimeout(this.nap); this.nap = setTimeout(() => { if (this.element) return; this.finder?.then(f => f.w.terminate(), () => {}); this.finder = null; }, IDLE); }
  /** Plays the video out of sight and copies the face as it goes. Resolves when the video is over; rejects with .friendly text if it cannot be used. */
  async use(file) {
    this.stop(); const A = this.A, id = ++this.id, gone = () => this.id !== id; A.report({ state: 'loading', text: 'Getting ready to follow the face…', busy: true }); const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; const url = URL.createObjectURL(file); let made = null, seen = 0, looked = 0; this.element = v;
    try {
      v.src = url; await new Promise((ok, no) => { const t = setTimeout(() => no(friendly('timeout', 'That video could not be opened.')), 20000); v.onloadeddata = () => { clearTimeout(t); ok(); }; v.onerror = () => { clearTimeout(t); no(friendly('cannot decode', 'This browser cannot play that video. Try an MP4 or WebM file.')); }; }); if (gone()) return; if (!v.videoWidth) throw friendly('no picture', 'That file has no picture in it.');
      let F; try { F = await this._finder(); } catch (e) { throw friendly(e.message, 'The face follower could not be started here.'); } if (gone()) return; this._reset();
      await v.play(); this.on = true; A.report({ state: 'video', text: 'Following the face…', progress: 0 }); let lastT = -1, tell = 0, moved = performance.now(); const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)), opt = { resizeWidth: Math.max(1, Math.round(v.videoWidth * k)), resizeHeight: Math.max(1, Math.round(v.videoHeight * k)), resizeQuality: 'medium' };
      while (!v.ended) {
        await new Promise(r => { let d = 0; const f = () => { if (!d) { d = 1; r(); } }; v.requestVideoFrameCallback ? v.requestVideoFrameCallback(f) : requestAnimationFrame(f); setTimeout(f, 120); }); if (gone()) return; const t = v.currentTime, still = performance.now() - moved; if (this.held || document.hidden) moved = performance.now(); else if (still > STUCK && v.duration - t < .5) break; else if (v.error || still > STUCK) throw friendly(v.error?.message || 'stuck', 'That video stopped before its end. The file may be damaged.');
        if (v.paused && !v.ended && !this.held) v.play().catch(() => {}); if (t === lastT) continue; const frame = await createImageBitmap(v, opt).catch(() => createImageBitmap(v)), r = await F.find({ frame, t, ms: Math.round(performance.now()), names: !this.names }); if (gone()) return; looked++; if (r.names) this.names = r.names;
        if (r.found) { seen++; this._take(r, Math.max(.008, lastT < 0 ? .033 : t - lastT)); } this.lost = r.found ? 0 : (this.lost || 0) + 1; lastT = t; const n = moved = performance.now(); if (n - tell > 250) { tell = n; A.report({ state: 'video', text: this.lost > 12 ? 'Looking for a face…' : 'Following the face…', progress: v.duration > 0 && isFinite(v.duration) ? clamp(t / v.duration) : null }); }
        if (looked > 90 && !seen) throw friendly('no face', 'No face could be found in that video. Try one with the face large and well lit.');
      }
      if (!seen) throw friendly('no face', 'No face could be found in that video. Try one with the face large and well lit.');
    } catch (e) { made = e; } finally { v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); this._rest(); if (!gone()) { this.on = false; this.element = null; A.report(made ? { state: 'error', error: 'video', text: made.friendly || 'That video could not be followed.' } : { state: 'idle', text: '' }); } }
    if (made && !gone()) throw made.friendly ? made : friendly(made.message, 'That video could not be followed.');
  }
  stop() { this.id++; this.on = false; this.element?.pause(); this.element = null; }
  pause(on) { this.held = on; const v = this.element; if (v && this.on) on ? v.pause() : v.play().catch(() => {}); }
  _reset() { this.names = null; this.low = null; this.n = 0; this.want.fill(0); this.home = null; this.fil = null; this.down = 0; this.aim = [0, 0]; }
  /** One analysed frame -> target weights, head and eyes. */
  _take(r, dt) {
    const N = this.names; if (!N) return; if (!this.fil) { this.fil = Array.from({ length: 75 }, (_, i) => i < 68 ? new Euro(2.2, 5) : i < 71 ? new Euro(1.4, 5) : new Euro(2.5, 5)); this.low = r.shapes.slice(); this.rule = N.map(n => REST.find(q => q[0].test(n)) || [0, 0, 1, 0]); this.pick = N.map(n => MAP[n] ? weights(this.A.h, MAP[n]) : null); this.at = Object.fromEntries(N.map((n, i) => [n, i])); }
    this.n++; const S = r.shapes, low = this.low, up = 1 - Math.exp(-dt / 9), dn = 1 - Math.exp(-dt / (this.n < 25 ? .15 : .7)); const v = S.map((x, i) => { low[i] += (x - low[i]) * (x > low[i] ? up : dn); const [, k, g, d] = this.rule[i]; return clamp((x - Math.min(k * low[i], .5) - d) * g / (1 - Math.min(k * low[i], .5)), 0, 1); }), w = new Float32Array(75); // slowly learned resting level
    for (let i = 0; i < v.length; i++) { const p = this.pick[i]; if (p && v[i]) for (let s = 0; s < 68; s++) w[s] += p[s] * v[i]; } const X = this.A.X, g = n => v[this.at[n]] || 0; w[X.lips_toward] += Math.min(S[this.at.mouthClose] || 0, w[X.jaw_drop]) * .9;
    const lk = (a, b) => (S[this.at[a]] || 0) - (S[this.at[b]] || 0); const x = (lk('eyeLookOutLeft', 'eyeLookInLeft') + lk('eyeLookInRight', 'eyeLookOutRight')) / 2, y = (lk('eyeLookDownLeft', 'eyeLookUpLeft') + lk('eyeLookDownRight', 'eyeLookUpRight')) / 2; 
    // Closed lids: a quick rise above each eye's own open level. The follower also reports "looking down" and squinting while the lids close, so those wait until the blink is over.
    const ex = n => S[this.at[n]] - Math.min(low[this.at[n]], .4), cut = .16 + .45 * Math.max(0, this.down) + .1 * g('mouthSmileLeft'), dl = ex('eyeBlinkLeft') - cut, dr = ex('eyeBlinkRight') - cut, md = (dl + dr) / 2, wink = smooth(.2, .32, Math.abs(dl - dr)), cl = d => smooth(.02, .2, d + (md - d) * (1 - wink)); w[73] = cl(dl); w[74] = cl(dr); const shut = Math.max(w[73], w[74]);
    if (shut < .15) { this.down += (Math.max(0, y) - this.down) * (1 - Math.exp(-dt / .25)); this.aim = [clamp(x * 34 * DEG, -.55, .55), clamp(y * 24 * DEG, -.4, .45)]; } w[71] = this.aim[0]; w[72] = this.aim[1]; for (const n of ['lid_tightener_l', 'lid_tightener_r', 'upper_lid_raiser_l', 'upper_lid_raiser_r']) w[X[n]] *= 1 - shut;
    for (const [a, b] of [['brow_lowerer_l', 'brow_lowerer_r'], ['inner_brow_raiser_l', 'inner_brow_raiser_r'], ['lid_tightener_l', 'lid_tightener_r'], ['cheek_raiser_l', 'cheek_raiser_r']]) { const m = (w[X[a]] + w[X[b]]) / 2; w[X[a]] = m + (w[X[a]] - m) * .6; w[X[b]] = m + (w[X[b]] - m) * .6; }
    const m = r.m, h = rotvec(m); if (!this.home) this.home = h.slice(); for (let i = 0; i < 3; i++) this.home[i] += (h[i] - this.home[i]) * (1 - Math.exp(-dt / 6)); for (let i = 0; i < 3; i++) w[68 + i] = clamp(h[i] - this.home[i] * [.75, .5, .5][i], -.85, .85);
    for (let i = 0; i < 75; i++) this.want[i] = i > 72 ? w[i] : this.fil[i].push(w[i], dt);
  }
  update(dt) {
    const o = this.o; if (!this.on && o.w <= 0) return o; o.w = clamp(o.w + (this.on && this.n > 0 ? dt / .4 : -dt / .5)); const W = smooth(0, 1, o.w); const c = this.cur, k = 1 - Math.exp(-dt * 34), kb = 1 - Math.exp(-dt * 55); for (let i = 0; i < 75; i++) c[i] += (this.want[i] - c[i]) * (i > 72 ? kb : k);
    o.e.set(c.subarray(0, 68)); const X = this.A.X; o.e[X.eyes_closed_l] = c[73]; o.e[X.eyes_closed_r] = c[74]; for (let i = 0; i < 3; i++) o.head[i] = c[68 + i]; for (const e of [0, 1]) { o.eye[e][0] = c[71]; o.eye[e][1] = c[72]; } return { ...o, w: W };
  }
}
/** Rotation part of a column-major 4x4 -> axis-angle [nod, turn, tilt]. */
export function rotvec(m) { const s = Math.hypot(m[0], m[1], m[2]) || 1, t = clamp((m[0] / s + m[5] / s + m[10] / s - 1) / 2, -1, 1), a = Math.acos(t), k = a < 1e-4 ? .5 : a / (2 * Math.sin(a)); return [(m[6] - m[9]) / s * k, (m[8] - m[2]) / s * k, (m[1] - m[4]) / s * k]; }
