// Reads the movements made by pack.py. MIT, own code.
/** meta = one entry of index.json's moves, bytes = the unpacked .bin. sample(t, out) gives everything at time t (seconds), smooth between the stored pictures. */
export class Clip {
  constructor(index, name, bytes) {
    const m = this.meta = index.moves[name], n = this.n = m.frames, a = 3 + index.joints.length * 3 + 10, g = m.groups.length * 2; this.a = a; this.g = g; this.k = a + g; this.data = new Float32Array(n * this.k); this.loop = m.loop; this.seconds = m.seconds; this.stride = m.stride; let o = 0;
    for (let c = 0; c < a; c++, o += 2 * n) for (let i = 0, v = 0; i < n; i++) { const z = bytes[o + i] | bytes[o + n + i] << 8; v = v + (z >> 1 ^ -(z & 1)) << 16 >> 16; this.data[i * this.k + c] = v / index.scale; }
    for (let c = a; c < this.k; c++, o += n) for (let i = 0, v = 0; i < n; i++) { const z = bytes[o + i]; v = v + (z >> 1 ^ -(z & 1)) & 255; this.data[i * this.k + c] = v / 255; }
  }
  /** out: root 3, pose 3 per joint, floor 10 (left then right: force sideways, up, forwards, place sideways, forwards), then 2 per group (left, right). A loop's root goes on walking: whole strides are added. */
  sample(t, out) {
    const { n, k, loop, data: D, stride } = this, x = Math.max(0, t) / this.seconds * (loop ? n : n - 1), turns = loop ? Math.floor(x / n) : 0, p = loop ? x - turns * n : Math.min(x, n - 1), i = Math.min(Math.floor(p), loop ? n - 1 : n - 2), f = p - i, at = j => loop ? (j + n) % n : Math.min(n - 1, Math.max(0, j)), a = at(i - 1) * k, b = at(i) * k, c = at(i + 1) * k, d = at(i + 2) * k;
    const f2 = f * f, f3 = f2 * f, wa = (-f3 + 2 * f2 - f) / 2, wb = (3 * f3 - 5 * f2 + 2) / 2, wc = (-3 * f3 + 4 * f2 + f) / 2, wd = (f3 - f2) / 2; for (let q = 0; q < k; q++) out[q] = D[a + q] * wa + D[b + q] * wb + D[c + q] * wc + D[d + q] * wd;
    if (loop) out[2] += stride * (turns + (i < 1 ? -wa : 0) + (i + 1 >= n ? wc : 0) + (i + 2 >= n ? wd : 0)); for (let q = this.a; q < k; q++) out[q] = Math.min(1, Math.max(0, out[q])); return out;
  }
}
