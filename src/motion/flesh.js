// Flesh while somebody moves: a muscle that works gets thicker and lifts the skin over it, and what is soft comes a moment later than its bone when the body lands, starts or stops (docs/DESIGN.md, "Flesh").
// Flesh is plain numbers in, plain numbers out, and runs in node: 100 lifts and 8 offsets. Soft hands them to the skinning of human.js (FLESH in SKIN), which adds them in the rest pose, before the joints move a vertex.
// Loaded with the first movement. While nobody moves nothing of this runs, and the body is skinned as if this file did not exist.
import { W, SKIN } from '../core/human.js';
import { texture, freeTex, Program, FULL_VS, download } from '../core/gl.js';
import { MOST } from '../core/bend.js';
const { abs, exp, min, max, sqrt, sin, cos, tanh, hypot, floor, round, PI } = Math, clamp = (x, a, b) => min(b, max(a, x));
/** One soft region hangs on one bone like a weight on a spring: swings a second, damping (1 = none left to swing), how much of the movement it takes part in, metres it never leaves. `soft`: how much there is of it, from the sliders of the body: the same sum for everybody, so a flat firm chest hardly moves, whoever it belongs to. */
const chest = s => (22 + 27 * s('bust') + 8 * s('weight') - 16 * s('figure') - 5 * max(0, s('muscle'))) / 45, legs = s => .9 + .1 * s('weight') - .1 * max(0, s('muscle'));
export const REGIONS = [
  { name: 'left_chest', bone: 'spine_3', hz: 3.5, damp: .35, part: .45, most: .025, soft: chest }, { name: 'right_chest', bone: 'spine_3', hz: 3.5, damp: .35, part: .45, most: .025, soft: chest },
  { name: 'belly', bone: 'spine_1', hz: 4, damp: .5, part: .4, most: .01, soft: s => .4 + .4 * s('weight') + .2 * s('waist') - .3 * max(0, s('muscle')) }, { name: 'buttocks', bone: 'hips', hz: 5, damp: .6, part: .35, most: .004, soft: s => .7 + .3 * s('weight') + .2 * s('hips') - .2 * max(0, s('muscle')) },
  ...['leg', 'knee'].flatMap(j => ['left_', 'right_'].map(s => ({ name: s + (j === 'leg' ? 'thigh' : 'calf'), bone: s + j, hz: 8, damp: .7, part: j === 'leg' ? .7 : .45, most: .005, soft: legs })))];
const SMALL = .1;            // share of the longest way: what is smaller than that hardly shows, so nothing trembles while somebody just walks
const LAG = .08, TONE = .04, HALF = .2, UNIT = 2.5e-5, LEAST = 1e-5;   // seconds in which a muscle takes on its shape; effort of somebody who just stands, which the body at rest shows already; effort that brings a muscle to two thirds of its thickness: most of it comes early (Hodges and others 2003); metres one step of the file stands for; metres nobody sees
const JUMP = .04, FAST = 14, SHORT = 2e-3;   // a bone that comes further than this in a picture (metres, and metres a second) has not moved, it has been put somewhere else; seconds below which a picture does not count: the first of a photo
/** What this effort does to the thickness, 0 to 1. */
export const rise = e => e > TONE ? 1 - exp((TONE - e) / HALF) : 0;

export class Flesh {
  constructor(human) {
    this.lift = new Float32Array(100); this.soft = new Float32Array(REGIONS.length * 3); this.effort = new Float32Array(100); this.at = REGIONS.map(r => ({ r, j: human.jointIndex[r.bone], p: [0, 1, 0], last: [0, 0, 0], v: [0, 0, 0], x: [0, 0, 0], u: [0, 0, 0], amount: 0 })); this.reset();
  }
  /** After every change of shape. `points`: the middle of each region at rest, three numbers each. */
  shape(human, points) {
    const s = n => human.amount(n); this.at.forEach((a, i) => { for (let k = 0; k < 3; k++) a.p[k] = points[i * 3 + k]; a.amount = clamp(a.r.soft(s), .1, 1) * a.r.part; }); this.firm = clamp(1 + .25 * s('muscle') - .3 * max(0, s('weight')), .4, 1.25); this.reset();
  }
  /** The pose has been put somewhere else: everything is at rest there. */
  reset() { for (const a of this.at) { a.x.fill(0); a.u.fill(0); a.seen = 0; } this.soft.fill(0); }
  /** One picture. J: matrices of the joints, dt: seconds of the movement, effort: 100 numbers (2 x group + 0 left, 1 right; what is not known counts as rest) or null, place: how far she has come over the floor, still: muscles only, worn: a top holds the chest. Gives true while there is anything to see. */
  update(J, dt, effort, { place = null, still = false, worn = false, life = 1 } = {}) {
    if (dt < SHORT) return this.any; const e = this.effort, q = 1 - exp(-dt / LAG); let most = 0; for (let g = 0; g < 100; g++) { e[g] += ((effort && effort[g] > 0 ? effort[g] : 0) - e[g]) * q; const l = this.lift[g] = rise(e[g]) * this.firm * life; if (l > most) most = l; } most *= 255 * UNIT; if (!effort && most < LEAST) { this.lift.fill(0); e.fill(0); most = 0; }
    this.at.forEach((a, i) => {
      const { r, p, last, v, x, u } = a, m = J[a.j]; let far = 0; const now = [0, 1, 2].map(k => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k] + (place && k !== 1 ? place[k >> 1] : 0)); for (let k = 0; k < 3; k++) far = max(far, abs(now[k] - last[k])); if (a.seen && far > max(JUMP, FAST * dt)) { a.seen = 0; x.fill(0); u.fill(0); }
      const w = 2 * PI * r.hz, d = r.damp * w, f = w * sqrt(1 - r.damp ** 2), E = exp(-d * dt), S = sin(f * dt) / f, C = cos(f * dt); let l = 0;
      for (let k = 0; k < 3; k++) { const n = (now[k] - last[k]) / dt, push = a.seen > 1 ? -(n - v[k]) / dt / w ** 2 : 0 /* where the weight would come to rest with this acceleration */, y = x[k] - push, z = u[k]; x[k] = push + E * (y * (C + d * S) + z * S); u[k] = E * (z * (C - d * S) - y * w ** 2 * S); v[k] = a.seen ? n : 0; last[k] = now[k]; if (still) x[k] = u[k] = 0; l += x[k] ** 2; }
      if (a.seen < 2) a.seen++; l = sqrt(l) * a.amount; const h = l > 1e-9 ? r.most * tanh(l / r.most) / (l + r.most * SMALL) * a.amount * life * (worn && i < 2 ? .5 : 1) : 0, o = i * 3; for (let k = 0; k < 3; k++) this.soft[o + k] = h * (m[k * 4] * x[0] + m[k * 4 + 1] * x[1] + m[k * 4 + 2] * x[2]) /* turned back into the rest pose */ * (i < 2 && k !== 1 ? .5 : 1); most = max(most, abs(this.soft[o]), abs(this.soft[o + 1]), abs(this.soft[o + 2]));
    }); return this.any = most > LEAST;
  }
}

// ---- which skin takes part ----
const PLACE = [1, 0, 2, 3, 5, 4, 7, 6];   // the region on the other side
/** assets/anatomy/flesh.bin (tools/motion/bake_flesh.py): for each vertex of the body two muscles with the lift each gives at full effort, in steps of the file, and one soft region with its share. */
export function decode(buf, { nBody: n, a: { base, mirror } }) {
  const b = new Uint8Array(buf), h = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + 12)), k = h[3]; if (h[0] !== 1 || h[1] !== n || b.length !== 12 + 6 * k) throw new Error('flesh.bin is made for another body'); const o = { g: new Uint8Array(n * 2), l: new Uint8Array(n * 2), region: new Uint8Array(n), share: new Uint8Array(n) }, was = new Uint8Array(6);
  for (let v = 0, i = 0; v < n; v++) { const r = mirror[v], x = base[v * 3], y = base[r * 3]; if (!(x > y || x === y && v <= r)) continue; for (let c = 0; c < 6; c++) was[c] += b[12 + c * k + i]; i++; for (const w of r === v ? [v] : [v, r]) { const s = w === v ? 0 : 1; for (let c = 0; c < 2; c++) if (was[c * 2] < 255) { o.g[w * 2 + c] = was[c * 2] ^ s; o.l[w * 2 + c] = was[c * 2 + 1]; } if (was[4] < 255) { o.region[w] = s ? PLACE[was[4]] : was[4]; o.share[w] = was[5]; } } }
  return o;
}
/** Which way each point of the body is lifted: straight out, evened out a little so that folds do not send neighbours apart. */
export function outwards({ nBody: n, a: { base: P, ring: R } }) {
  let N = new Float32Array(n * 3), M = new Float32Array(n * 3); const unit = (m, o, x, y, z) => { const l = hypot(x, y, z) || 1; m[o] = x / l; m[o + 1] = y / l; m[o + 2] = z / l; };
  for (let i = 0; i < n; i++) { const o = i * 3; let x = 0, y = 0, z = 0; for (let k = 0; k < 8; k++) { const p = R[i * 8 + k] * 3, q = R[i * 8 + (k + 1 & 7)] * 3, a = P[p] - P[o], b = P[p + 1] - P[o + 1], c = P[p + 2] - P[o + 2], d = P[q] - P[o], e = P[q + 1] - P[o + 1], f = P[q + 2] - P[o + 2]; x += b * f - c * e; y += c * d - a * f; z += a * e - b * d; } unit(N, o, x, y, z); }
  for (let t = 0; t < 3; t++) { for (let i = 0; i < n; i++) { let x = N[i * 3] * 4, y = N[i * 3 + 1] * 4, z = N[i * 3 + 2] * 4; for (let k = i * 8; k < i * 8 + 8; k++) { const o = R[k] * 3; x += N[o]; y += N[o + 1]; z += N[o + 2]; } unit(M, i * 3, x, y, z); } [N, M] = [M, N]; } return N;
}
/** What a garment takes over from the skin it is bound to: the two muscles that lift it most, less the third, so that nothing jumps where two change places. Cloth that hangs further off than 12 mm goes along less, from 42 mm on not at all. */
export function covered({ g: G, l: L, region: Q, share: H }, N, P, { n, base, bindIdx: B, bindWgt: V }) {
  const o = { g: new Uint8Array(n * 2), l: new Uint8Array(n * 2), region: new Uint8Array(n), share: new Float32Array(n), way: new Float32Array(n * 3) }, sum = new Float32Array(100), part = new Float32Array(REGIONS.length), used = [];
  for (let i = 0; i < n; i++) {
    used.length = 0; part.fill(0); let x = 0, y = 0, z = 0, a = base[i * 3], b = base[i * 3 + 1], c = base[i * 3 + 2];
    for (let k = i * 4; k < i * 4 + 4; k++) { const w = V[k], v = B[k]; if (!w) continue; a -= w * P[v * 3]; b -= w * P[v * 3 + 1]; c -= w * P[v * 3 + 2]; part[Q[v]] += w * H[v]; for (let e = v * 2; e < v * 2 + 2; e++) if (L[e]) { if (!sum[G[e]]) used.push(G[e]); sum[G[e]] += w * L[e]; } const t = w * (L[v * 2] + L[v * 2 + 1] + 1); x += t * N[v * 3]; y += t * N[v * 3 + 1]; z += t * N[v * 3 + 2]; }
    const l = hypot(x, y, z) || 1, f = clamp(1 - ((a * x + b * y + c * z) / l - .012) / .03, 0, 1); o.way[i * 3] = x / l; o.way[i * 3 + 1] = y / l; o.way[i * 3 + 2] = z / l; used.sort((p, q) => sum[q] - sum[p]); const less = used.length > 2 ? sum[used[2]] : 0; for (let k = 0; k < 2 && k < used.length; k++) { o.g[i * 2 + k] = used[k]; o.l[i * 2 + k] = round(f * (sum[used[k]] - less)); } for (const g of used) sum[g] = 0;
    let r = 0; for (let k = 1; k < part.length; k++) if (part[k] > part[r]) r = k; let next = 0; part.forEach((v, k) => { if (k !== r) next = max(next, v); }); o.region[i] = r; o.share[i] = f * (part[r] - next);
  } return o;
}
/** Four numbers of 32 bits per vertex for the shader: direction (3 x 10 bits); muscle, lift, muscle, lift; region and share (/65535). */
export function pack({ g, l, region, share }, way, n, out = new Uint32Array(n * 4), at = 0) { const q = x => round((x * .5 + .5) * 1023); for (let i = 0, o = at; i < n; i++, o += 4) { out[o] = q(way[i * 3]) | q(way[i * 3 + 1]) << 10 | q(way[i * 3 + 2]) << 20; out[o + 1] = (g[i * 2] | l[i * 2] << 8 | g[i * 2 + 1] << 16 | l[i * 2 + 1] << 24) >>> 0; out[o + 2] = (region[i] | round(share[i] * 257) << 8) >>> 0; } return out; }

// ---- on the graphics chip ----
export class Soft {
  constructor(engine, data) {
    const h = this.h = engine.human, { gl } = h, n = h.nBody; this.e = engine; this.data = data; this.way = outwards(h); this.f = new Flesh(h); this.on = false; this.rate = 1; this.seen = -1; this.lift = new Float32Array(100); this.pSkin = new Program(gl, 'skinning of flesh', FULL_VS, SKIN, { FLESH: 1 });
    this.tex = texture(gl, W, 256, 'RGBA32UI', new Uint32Array(W * 256 * 4)); this._put(0, n, pack(data, this.way, n)); this.calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.mid = REGIONS.map((_, r) => { const o = []; for (let i = 0; i < n; i++) if (data.region[i] === r && data.share[i] > 128) o.push(i); return o; });
  }
  /** The same for legs that have their corrections (src/core/bend.js), made when these are there. */
  get pBend() { return this._bend ||= new Program(this.h.gl, 'skinning of flesh at bent legs', FULL_VS, SKIN, { FLESH: 1, BEND: MOST }); }
  _put(off, n, src) { const { gl } = this.h, y0 = off >> 9, y1 = (off + n - 1) >> 9, d = new Uint32Array(W * (y1 - y0 + 1) * 4); d.set(src, (off - y0 * W) * 4); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, W, y1 - y0 + 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, d); }
  /** Another shape, other clothes. */
  _fit() {
    const { h, data: D } = this; if (this.seen !== h.shapeVersion) { this.seen = h.shapeVersion; const o = []; for (const L of this.mid) for (let k = 0; k < 3; k++) { let s = 0; for (const i of L) s += h.rest[i * 3 + k]; o.push(s / L.length); } this.f.shape(h, o); }
    if (this.had?.length === h.extras.length && h.extras.every((g, i) => this.had[i] === g && this.at[i] === g.off)) return; this.had = [...h.extras]; this.at = h.extras.map(g => g.off); this.worn = h.extras.some(g => /top|dress/.test(g.def?.kind || g.meta?.kind));
    for (const g of h.extras) { const c = g.flesh ||= covered(D, this.way, h.template, g); this._put(g.off, g.n, pack(c, c.way, g.n)); }
  }
  /** Called by human.update() when the joints are in place. Gives what the skinning needs, or null: nobody moves. */
  frame(dt) {
    const { f, e } = this; if (!this.on && !f.any) return this.U = null; this._fit(); const m = e.motion, life = e.acting?.life ?? 1; dt = min(dt, .1) * this.rate;
    f.update(this.h.J, dt, this.on ? e.muscles?.own || m?.effort : null, { place: m?.place, still: this.calm?.matches, worn: this.worn, life }); for (let g = 0; g < 100; g++) this.lift[g] = f.lift[g] * UNIT; if (this.h.bend) this.pBend; return this.U = { tFlesh: this.tex, uLift: this.lift, uSoft: f.soft };
  }
  reset() { this.f.reset(); this.f.lift.fill(0); this.f.effort.fill(0); this.f.any = false; }
  free() { freeTex(this.h.gl, this.tex); }
}
/** Many servers do not compress .bin files, so the file itself is; one that unpacks it on the way is fine as well. */
const plain = async b => { const a = new Uint8Array(b); return a[0] !== 31 || a[1] !== 139 ? b : new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
/** For src/motion/run.js: fetches the file and hangs it on the body. */
export async function open(engine) { const s = new Soft(engine, decode(await plain(await download(engine.base + 'anatomy/flesh.bin')), engine.human)); engine.human.flesh = s; return s; }
