// Moving hair: a few hundred guide strands on springs that pull towards the groomed shape carried by the head. They keep their length, lie on head and
// shoulders, and feel gravity change when the head tilts. The GPU adds their displacement to every strand. Semi-implicit, so any frame rate is stable.
import { texture } from '../core/gl.js';
import { invert } from '../core/math.js';
import { Sdf, sm, toHalf } from './field.js';
const { sqrt, exp, min, max, sin, abs } = Math;
/** Share of a point that rests on chest and shoulders. d: distance to them, down: metres below the top of the body's grid, s: metres along the hair. */
export const carryOf = (d, down, s) => sm(.055, .015, d) * sm(.01, .075, down) * sm(.07, .13, s);
const wake = o => o && Object.assign(Object.create(Sdf.prototype), o), NB = 5, NONE = new Float32Array(16);
/** What stays the same while a set of guides moves: stiffness, room to head and body, weight that rests on the body, neighbours. */
function rigOf(g) {
  const { n, K, pos: r, len, head, body, stiff = 1 } = g, N = n * K, w = new Float32Array(N), clrH = new Float32Array(N), clrB = new Float32Array(N), carry = new Float32Array(N), seg = new Float32Array(N), data = new Float32Array(N * 4), nb = new Int16Array(n * NB), nw = new Float32Array(N * NB), y0 = body.lo[1] + (body.n[1] - 1) * body.h;
  for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) { const m = i * K + k, p = 3 * m, s = k / (K - 1) * len[i]; w[m] = stiff * (6.2 + 60 * exp(-s / .035) + 15 * exp(-s / .1)); seg[m] = k ? Math.hypot(r[p] - r[p - 3], r[p + 1] - r[p - 2], r[p + 2] - r[p - 1]) : 0; clrH[m] = min(.004, head.at(r[p], r[p + 1], r[p + 2])); const d = body.at(r[p], r[p + 1], r[p + 2]); clrB[m] = min(.004, d); carry[m] = carryOf(d, y0 - r[p + 1], s); data[m * 4 + 3] = k ? carry[m] : len[i]; }
  // hair next to it: guides that lie side by side in the groomed shape move together, so the hair swings as a body and not in single ropes
  for (let i = 0; i < n; i++) { const L = []; for (let j = 0; j < n; j++) if (j !== i) { let d = 0; for (const k of [0, K >> 1, K - 1]) d += Math.hypot(r[3 * (i * K + k)] - r[3 * (j * K + k)], r[3 * (i * K + k) + 1] - r[3 * (j * K + k) + 1], r[3 * (i * K + k) + 2] - r[3 * (j * K + k) + 2]); L.push([d, j]); } L.sort((a, b) => a[0] - b[0]);
    for (let e = 0; e < NB; e++) { const j = L[min(e, L.length - 1)]?.[1] ?? i; nb[i * NB + e] = j; for (let k = 0; k < K; k++) { const a = 3 * (i * K + k), b = 3 * (j * K + k), d = (r[a] - r[b]) ** 2 + (r[a + 1] - r[b + 1]) ** 2 + (r[a + 2] - r[b + 2]) ** 2; nw[(i * K + k) * NB + e] = exp(-d / .0025); } } } return { w, clrH, clrB, carry, seg, data, nb, nw };
}
/** For the strands themselves: outward direction and distance in every cell of a grid, one lookup each. */
function outward(S) {
  const [X, Y, Z] = S.n, f = new Float32Array(X * Y * Z * 4), at = (i, j, k) => S.d[min(X - 1, max(0, i)) + X * (min(Y - 1, max(0, j)) + Y * min(Z - 1, max(0, k)))]; for (let k = 0, m = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++, m += 4) { const a = at(i + 1, j, k) - at(i - 1, j, k), b = at(i, j + 1, k) - at(i, j - 1, k), c = at(i, j, k + 1) - at(i, j, k - 1), l = 1 / (Math.hypot(a, b, c) + 1e-9); f[m] = a * l; f[m + 1] = b * l; f[m + 2] = c * l; f[m + 3] = at(i, j, k); } return toHalf(f);
}
/** The slow part, done where the hair grows: everything above, and how the guides hang when head and body stand as they do now (pose: their two matrices, rest -> world). */
export function prepare(g, pose) { for (const S of [g.head, g.body]) S.out ||= outward(S); g.rig = rigOf(g); if (pose) { new Sim(null, g).step(1 / 60, ...pose); g.pose = pose; } } // leaves the way from the groomed shape in g.rig.data
/** Arms that a movement raises, as far as hair is concerned: for each a capsule from the shoulder, a little inwards of the joint, to the elbow; two times end and radius, 16 numbers, or null while both hang. What hangs is part of the body's grid already. */
export function raised(h) {
  if (!h.socket) return null; const J = h.joints, at = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; let any = false; const o = new Float32Array(16);
  if (h._girth?.v !== h.shapeVersion) h._girth = { v: h.shapeVersion, r: h.arms.map(A => { // how thick this person's upper arm is near the shoulder and near the elbow
    const j = A.at / 3, p = J.subarray(A.at, A.at + 3), e = J.subarray(A.at + 3, A.at + 6), u = [e[0] - p[0], e[1] - p[1], e[2] - p[2]], l = Math.hypot(...u), S = [[], []]; for (let i = h.nHead; i < h.nBody; i++) { let b = 0; for (let k = 1; k < 4; k++) if (h.skinW[i * 4 + k] > h.skinW[i * 4 + b]) b = k; const c = h.skinI[i * 4 + b]; if ((c < h.nJ ? c : h.main[c]) !== j) continue; const q = [0, 1, 2].map(k => h.rest[i * 3 + k] - p[k]), t = (q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / l / l; if (t > .15 && t < .95) S[t > .55 ? 1 : 0].push(Math.hypot(...q.map((x, k) => x - u[k] * t))); }
    return S.map(L => L.length ? L.sort((a, b) => a - b)[L.length * .7 | 0] : .045); }) };
  h.arms.forEach((A, k) => { const w = h.socket * sm(.8, .25, A.way[0] * A.hang[0] + A.way[1] * A.hang[1] + A.way[2] * A.hang[2]); if (w < .02) return; any = true; const i = A.at, j = i / 3, c = at(h.J[j], J[i] + A.off[0], J[i + 1] + A.off[1], J[i + 2] + A.off[2]), n = at(h.J[j - 1], J[i - 3], J[i - 2], J[i - 1]), e = at(h.J[j], J[i + 3], J[i + 4], J[i + 5]), g = h._girth.r[k]; for (let x = 0; x < 3; x++) { o[k * 8 + x] = c[x] + (n[x] - c[x]) * .3; o[k * 8 + 4 + x] = e[x]; } o[k * 8 + 3] = g[0] * w; o[k * 8 + 7] = g[1] * w; });
  return any ? o : null;
}
export class Sim {
  /** g: guides from groom.js after prepare(). Without gl it moves, but draws nothing. */
  constructor(gl, g) {
    const N = g.n * g.K, f = () => new Float32Array(N * 3); this.gl = gl; this.n = g.n; this.K = g.K; this.rest = g.pos; this.len = g.len; this.head = wake(g.head); this.body = wake(g.body); Object.assign(this, g.rig); this.x = f(); this.v = f(); this.t = f(); this.g = f(); this.off = f(); this.front = new Float32Array(N); this.midX = g.midX || 0; this.bend = g.bend || 0; this.faceZ = g.faceZ ?? .07; this.loose = 0; this.cur = 0; this.fresh = true; this.calm = 0; this.pose = g.pose; if (!gl) return;
    this.sdf = [g.head, g.body].map(S => ({ tex: texture(gl, S.n[0], S.n[1], 'RGBA16F', S.out, { target: gl.TEXTURE_3D, depth: S.n[2], filter: 'linear' }), box: [...S.lo, 1 / S.h] })); this.tex = [0, 1].map(() => texture(gl, g.K, g.n, 'RGBA16F', toHalf(this.data), { filter: 'linear' }));
  }
  dispose() { for (const t of [...this.tex, ...this.sdf.map(s => s.tex)]) this.gl.deleteTexture(t.tex); }
  /** Where the springs pull: the groomed shape on the head, but what lies on chest and shoulders is held by them and does not swing round with the head. */
  _target(H, B) {
    const r = this.rest, t = this.t, c = this.carry; for (let i = 0, m = 0; i < t.length; i += 3, m++) { const x = r[i], y = r[i + 1], z = r[i + 2], w = c[m], h = 1 - w; t[i] = (H[0] * x + H[4] * y + H[8] * z + H[12]) * h; t[i + 1] = (H[1] * x + H[5] * y + H[9] * z + H[13]) * h; t[i + 2] = (H[2] * x + H[6] * y + H[10] * z + H[14]) * h; if (w > 0) { t[i] += (B[0] * x + B[4] * y + B[8] * z + B[12]) * w; t[i + 1] += (B[1] * x + B[5] * y + B[9] * z + B[13]) * w; t[i + 2] += (B[2] * x + B[6] * y + B[10] * z + B[14]) * w; } }
  }
  /** H, B: rest -> world matrices of head and upper body. arms: see raised(). */
  step(dt, H, B, wind = 0, time = 0, arms = null) {
    const { x, v, g: t, w, K, n, rest } = this; let moved = this.fresh, turn = 0; if (this.H0) { let d = 0; for (let i = 0; i < 16; i++) { const e = abs(H[i] - this.H0[i]); d += e + abs(B[i] - this.B0[i]); if (i < 11) turn = max(turn, e); } if (d > 1e-5) moved = true; if (Math.hypot(H[12] - this.H0[12], H[13] - this.H0[13], H[14] - this.H0[14]) > .6) this.fresh = true; } if (arms || this.arms) moved = true; const first = this.fresh, A0 = !first && this.arms || arms, A = arms && arms.slice(); this.arms = arms; /* they move within the frame as well; one that begins to rise is thin at first */ this.H0 = H.slice(); this.B0 = B.slice();
    this.calm = moved || wind ? 0 : (this.calm || 0) + dt; if (this.calm > 4) { if (this.swapLeft) { this.swapLeft--; this._upload(); } return; } // nothing has moved for a while: rest
    this._target(H, B); let steps, h; if (first) { t.set(this.t); x.set(t); v.fill(0); steps = 60; h = 1 / 40; const p = this.pose, D = this.data; this.pose = null; if (p && !wind) { let d = 0; for (let i = 0; i < 11; i++) d = max(d, abs(H[i] - p[0][i]), abs(B[i] - p[1][i])); if (d < .1) { steps = Math.ceil(d * 300); for (let i = 0, j = 0; i < x.length; i += 3, j += 4) { x[i] += D[j]; x[i + 1] += D[j + 1]; x[i + 2] += D[j + 2]; } } } /* it hangs already, as it should for the pose it grew in; the head has turned a little since */ } else { dt = min(dt, .1); steps = min(9, max(Math.ceil(dt * 90), Math.ceil(turn * .28 / .007))); h = dt / steps; if (dt < 1e-5) return; }
    const gx = 9.81 * H[4], gy = 9.81 * (H[5] - 1), gz = 9.81 * H[6], damp = first ? 8 : 4.4 + max(0, this.calm - 1.5) * 12, rub = 1 - exp(-h * 10), ih = 1 / h, SH = this.head, SB = this.body, ya = SH.lo[1], yb = SB.lo[1] + (SB.n[1] - 1) * SB.h, zf = this.faceZ;
    const Ha = this.Ha || H.slice(), Ba = this.Ba || B.slice(), M = new Float32Array(16), N = new Float32Array(16); this.Ha = H.slice(); this.Ba = B.slice(); let hi, bi;
    for (let s = 0; s < steps; s++) {        // target, head and body move within the frame, so substeps see a smooth path
      const T = this.t, c = first ? 1 : 1 / (steps - s), f1 = first ? 1 : (s + 1) / steps; for (let i = 0; i < t.length; i++) t[i] += (T[i] - t[i]) * c; for (let i = 0; i < 16; i++) { M[i] = Ha[i] + (H[i] - Ha[i]) * f1; N[i] = Ba[i] + (B[i] - Ba[i]) * f1; } if (!first || !s) { hi = invert(M); bi = invert(N); } if (A) for (let i = 0; i < 16; i++) A[i] = A0[i] + (arms[i] - A0[i]) * f1;
      for (let i = 0; i < n; i++) {
        const o = i * K; for (let e = 0; e < 6; e++) x[3 * o + e] = t[3 * o + e]; let ax = x[3 * o + 3], ay = x[3 * o + 4], az = x[3 * o + 5], vx = 0, vy = 0, vz = 0;
        for (let k = 2; k < K; k++) {
          const m = o + k, q = 3 * m, W = w[m] * w[m], f = 1 / (1 + h * damp + h * h * W), L = this.seg[m]; let wx = 0, wz = 0, hit = 0; if (wind) { const p = time * 1.7 + x[q] * 9 + x[q + 2] * 7, a = wind * 5 * k / K; wx = a * (sin(p) + .6 * sin(p * 2.3 + 1)); wz = a * (-.8 + sin(p * .8 + 2)); }
          const px = x[q], py = x[q + 1], pz = x[q + 2]; let u = (v[q] + h * (W * (t[q] - px) + gx + wx)) * f, y = (v[q + 1] + h * (W * (t[q + 1] - py) + gy)) * f, z = (v[q + 2] + h * (W * (t[q + 2] - pz) + gz + wz)) * f; if (this.front[m] > 0) { const sd = rest[3 * o] < this.midX ? -1 : 1, g = h * 900 * this.front[m] * max(0, sd * ((t[q] - px) * M[0] + (t[q + 1] - py) * M[1] + (t[q + 2] - pz) * M[2])) * sd; u += g * M[0]; y += g * M[1]; z += g * M[2]; } u += (vx - u) * rub; y += (vy - y) * rub; z += (vz - z) * rub; // kept from sweeping over the face; and hair rubs on hair: a point drags its neighbour along, which also keeps the chain from whipping
          let X = px + h * u, Y = py + h * y, Z = pz + h * z;
          if (this.bend && k < 6) [X, Y, Z] = this._supple(q, X, Y, Z, this.bend * k / 2);
          for (let it = 0; it < 3; it++) {   // keep the length, then stay outside; the middle of the segment counts too
            let dx = X - ax, dy = Y - ay, dz = Z - az, l = L / (sqrt(dx * dx + dy * dy + dz * dz) + 1e-9); X = ax + dx * l; Y = ay + dy * l; Z = az + dz * l; if (it === 2) break; let push = 0;
            for (let e = 1; e >= .5; e -= .5) {
              const Qx = ax + (X - ax) * e, Qy = ay + (Y - ay) * e, Qz = az + (Z - az) * e, r = 1 / e;
              let a = hi[0] * Qx + hi[4] * Qy + hi[8] * Qz + hi[12], b = hi[1] * Qx + hi[5] * Qy + hi[9] * Qz + hi[13], c = hi[2] * Qx + hi[6] * Qy + hi[10] * Qz + hi[14]; if (e > .9 && !it) this.front[m] = b > ya + .06 && b < ya + .2 ? sm(zf - .035, zf + .015, c) * sm(.1, .06, abs(a - this.midX)) : 0; let d = b > ya ? this.clrH[m] + (c > zf ? .006 * min(1, (c - zf) * 50) : 0) - SH.at(a, b, c) - max(0, ya + .03 - b) : 0;
              if (d > 0) { d = min(d, .03) * r; X += (M[0] * SH.gx + M[4] * SH.gy + M[8] * SH.gz) * d; Y += (M[1] * SH.gx + M[5] * SH.gy + M[9] * SH.gz) * d; Z += (M[2] * SH.gx + M[6] * SH.gy + M[10] * SH.gz) * d; push = 1; if (e > .9) hit = 1; }
              a = bi[0] * Qx + bi[4] * Qy + bi[8] * Qz + bi[12]; b = bi[1] * Qx + bi[5] * Qy + bi[9] * Qz + bi[13]; c = bi[2] * Qx + bi[6] * Qy + bi[10] * Qz + bi[14]; d = b < yb ? this.clrB[m] - SB.at(a, b, c) - max(0, b - yb + .04) : 0;
              if (d > 0) { d = min(d, .03) * r; X += (N[0] * SB.gx + N[4] * SB.gy + N[8] * SB.gz) * d; Y += (N[1] * SB.gx + N[5] * SB.gy + N[9] * SB.gz) * d; Z += (N[2] * SB.gx + N[6] * SB.gy + N[10] * SB.gz) * d; push = 1; if (e > .9) hit = 2; }
              if (A) for (let i = 0; i < 16; i += 8) { // out of a raised arm, the shortest way
                if (!A[i + 3]) continue; const ux = A[i + 4] - A[i], uy = A[i + 5] - A[i + 1], uz = A[i + 6] - A[i + 2]; let vx = Qx - A[i], vy = Qy - A[i + 1], vz = Qz - A[i + 2]; const f = min(1, max(0, (vx * ux + vy * uy + vz * uz) / (ux * ux + uy * uy + uz * uz + 1e-9))); vx -= ux * f; vy -= uy * f; vz -= uz * f; const l = sqrt(vx * vx + vy * vy + vz * vz) + 1e-6, D = min(.03, A[i + 3] + (A[i + 7] - A[i + 3]) * f + .004 - l) * r / l; if (D > 0) { X += vx * D; Y += vy * D; Z += vz * D; push = 1; if (e > .9) hit = 1; }
              }
            } if (!push) break;
          }
          if (hit === 2) { const mx = X - px, my = Y - py, mz = Z - pz, mm = sqrt(mx * mx + my * my + mz * mz), k = min(1, .2 + mm / .0012) / (1 + max(0, this.calm - 1.5) * 3); X = px + mx * k; Y = py + my * k; Z = pz + mz * k; } // resting hair stays put
          u = (X - px) * ih; y = (Y - py) * ih; z = (Z - pz) * ih; if (hit) { const g = exp(-h * 6); u *= g; y *= g; z *= g; } const vv = u * u + y * y + z * z; if (vv > 36) { const l = 6 / sqrt(vv); u *= l; y *= l; z *= l; } v[q] = vx = u; v[q + 1] = vy = y; v[q + 2] = vz = z; x[q] = ax = X; x[q + 1] = ay = Y; x[q + 2] = az = Z;
        }
      }
      const { nb, nw, off } = this, cp = 1 - exp(-h * 45), cv = 1 - exp(-h * 30); for (let i = 0; i < x.length; i++) off[i] = x[i] - t[i]; for (let i = 0; i < n; i++) for (let k = 2; k < K; k++) { const m = i * K + k, q = 3 * m; let W = .3, a = off[q] * .3, b = off[q + 1] * .3, c = off[q + 2] * .3, d = v[q] * .3, e = v[q + 1] * .3, f = v[q + 2] * .3; for (let l = 0; l < NB; l++) { const p = 3 * (nb[i * NB + l] * K + k), z = nw[m * NB + l]; W += z; a += off[p] * z; b += off[p + 1] * z; c += off[p + 2] * z; d += v[p] * z; e += v[p + 1] * z; f += v[p + 2] * z; } W = 1 / W; x[q] += (a * W - off[q]) * cp; x[q + 1] += (b * W - off[q + 1]) * cp; x[q + 2] += (c * W - off[q + 2]) * cp; v[q] += (d * W - v[q]) * cv; v[q + 1] += (e * W - v[q + 1]) * cv; v[q + 2] += (f * W - v[q + 2]) * cv; }
    }
    // displacement from the shape the springs pull towards, which is what the GPU adds
    const D = this.data, ease = first ? 1 : 1 - exp(-dt / .014); let far = 0; for (let i = 0, j = 0; i < x.length; i += 3, j += 4) {
      const a = x[i] - this.t[i], b = x[i + 1] - this.t[i + 1], c = x[i + 2] - this.t[i + 2]; if (a * a + b * b + c * c < 4) { D[j] += (a - D[j]) * ease; D[j + 1] += (b - D[j + 1]) * ease; D[j + 2] += (c - D[j + 2]) * ease; } else { x[i] = t[i]; x[i + 1] = t[i + 1]; x[i + 2] = t[i + 2]; v[i] = v[i + 1] = v[i + 2] = D[j] = D[j + 1] = D[j + 2] = 0; } far += abs(D[j]) + abs(D[j + 1]) + abs(D[j + 2]);
    } this.loose = far * 3 / x.length; // average distance from the groomed shape
    this.fresh = false; this.swapLeft = 1; this._upload(); if (first) this._upload();
  }
  /** A thick tail turns in a curve: next to the tie each piece leaves the line of the one before by no more than `bend` radians, or the tail would fold there and seem torn off. q: the point that wants to go to X, Y, Z. */
  _supple(q, X, Y, Z, bend) {
    const { x, t } = this, a = q - 3, b = q - 6, to = (p, i, j) => { const d = [p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]], l = Math.hypot(...d) + 1e-9; return d.map(v => v / l); }, u = to(x, a, b), r0 = to(t, a, b), r1 = to(t, q, a), w = u.map((v, e) => v + r1[e] - r0[e]), lw = Math.hypot(...w) + 1e-9, d = [X - x[a], Y - x[a + 1], Z - x[a + 2]], l = Math.hypot(...d) + 1e-9; let c = 0; for (let e = 0; e < 3; e++) c += (w[e] /= lw) * (d[e] /= l);
    if (c >= Math.cos(bend)) return [X, Y, Z]; const s = d.map((v, e) => v - w[e] * c), ls = Math.hypot(...s) + 1e-9; return w.map((v, e) => x[a + e] + l * (v * Math.cos(bend) + s[e] / ls * sin(bend)));
  }
  _upload() { const gl = this.gl; if (!gl) return; this.cur ^= 1; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur].tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.K, this.n, gl.RGBA, gl.HALF_FLOAT, toHalf(this.data)); }
  /** Matrices and grids the strand shader needs. */
  uniforms(H, B) { const p = this.Bp || B; if (this.Bf !== this.stamp) { this.Bf = this.stamp; this.Bp = this.Bn || B; this.Bn = B.slice(); } return { tSdfH: this.sdf[0].tex, tSdfB: this.sdf[1].tex, uSdf: [...this.sdf[0].box, ...this.sdf[1].box], uArm: this.arms || NONE, uBodyM: B, uPrevBodyM: this.Bp, uHeadI: invert(H), uBodyI: invert(B) }; }
  /** In photo mode nothing moves: last frame equals this frame. */
  get now() { return this.tex[this.cur]; } get last() { return this.tex[this.cur ^ 1]; }
}
