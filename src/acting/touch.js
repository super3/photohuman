// Keeps a hand outside the body and its clothes: how far the trunk, the thighs and what is worn on them reach to each side, and how far a hand has to move to lie on that instead of in it.
import { xform, sub, add } from '../core/math.js';
const CELL = .01, Y0 = .45, NY = 85, Z0 = -.30, NZ = 60, ARM = j => j > 7 && j < 16;
/** The turn of a matrix undone: a direction in the world as the bone sees it. */
const back = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];

export class Touch {
  constructor(H) { this.h = H; this.map = [new Float32Array(NY * NZ), new Float32Array(NY * NZ)]; this.key = null; }
  /** Vertices that a hand could run into: skin and clothes from the knees to the chest, without the arms and sleeves. */
  _solid() {
    const H = this.h, out = []; const take = (from, n, I, V, on) => { for (let i = 0; i < n; i++) { const y = H.rest[(from + i) * 3 + 1]; if (y < .5 || y > 1.35 || on && !on(i)) continue; let w = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (ARM(I[k])) w += V[k]; if (w < 26) out.push(from + i); } };
    take(0, H.nBody, H.boneIdx, H.boneWgt, i => i >= H.nHead); for (const g of H.extras) if (g.on !== false && g.def?.kind !== 'shoes') take(g.off, g.n, g.boneIdx, g.boneWgt); return out;
  }
  /** Works out both sides again if the body, its clothes or its pose have changed. Seen from the hips, so that breathing and swaying change nothing. */
  update(pose) {
    const H = this.h, worn = H.shapeVersion + '/' + H.nGeo + '/' + H.extras.map(g => `${g.id}${g.on}`), key = worn + '/' + H.legs.version + '/' + pose; if (key === this.key) return; this.key = key; if (worn !== this.worn) { this.worn = worn; this.solid = this._solid(); this.hands = [11, 15].map(j => { const o = []; for (let i = H.nHead; i < H.nBody; i++) for (let k = i * 4; k < i * 4 + 4; k++) if (H.boneIdx[k] === j && H.boneWgt[k] > 127) o.push(i); return o; }); }
    const P = H.J[0], o = [P[12], P[13], P[14]], p = [0, 0, 0]; for (const m of this.map) m.fill(-9);
    for (const i of this.solid) { const [x, y, z] = back(P, sub(H.posed(i, p), o)), a = Math.round((y - Y0) / CELL), b = Math.round((z - Z0) / CELL); if (a < 1 || b < 1 || a > NY - 2 || b > NZ - 2) continue; const m = this.map[x > 0 ? 0 : 1], d = Math.abs(x); for (let s = -1; s < 2; s++) for (let t = -1; t < 2; t++) { const c = (a + s) * NZ + b + t; if (d > m[c]) m[c] = d; } }
  }
  /** How far the hand e, turned by R with its wrist at `at`, reaches into the body, in metres; negative: the gap that is left. */
  depth(e, R, at) {
    const H = this.h, P = H.J[0], o = [P[12], P[13], P[14]], m = this.map[e], q = e ? -1 : 1, W = H.joints.subarray((e ? 15 : 11) * 3), f = H.fingers[e] * (H.curlScale || 0); let most = -9;
    for (const i of this.hands[e]) { const c = this.h.cur[i * 4 + 3], r = i * 3, v = [H.rest[r] - W[0], H.rest[r + 1] - W[1], H.rest[r + 2] - W[2]]; if (c > 0 && f) { v[0] += ((c & 255) - 128) * f; v[1] += ((c >> 8 & 255) - 128) * f; v[2] += ((c >> 16) - 128) * f; } const [x, y, z] = back(P, sub(add(xform(R, v, 0), at), o)), a = Math.round((y - Y0) / CELL), b = Math.round((z - Z0) / CELL); if (a < 0 || b < 0 || a >= NY || b >= NZ) continue; const d = m[a * NZ + b] - x * q; if (d > most) most = d; }
    return most;
  }
}
