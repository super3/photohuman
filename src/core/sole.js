// How much of the sky the floor still sees round and under each shoe: a small picture per foot, worked out from the shape of the sole, the shoe and the trouser leg above it.
// It is dark in a thin line where the sole touches, darker under the tip of the toes, and fades within a hand's breadth. Without that line shoes seem to float.
const CELL = .0032, NX = 104, NZ = 160, N = NX * NZ, WAYS = 8, STEPS = [1, 2, 3, 5, 8, 12, 17, 24], NONE = 9, NEAR = STEPS.filter(s => s < 6).length;
/** Width and depth of one picture in metres. */
export const SIZE = [NX * CELL, NZ * CELL];
// where to look: for each of four neighbouring cells other directions; they are averaged at the end
const LOOK = [0, 1, 2, 3].map(q => Int16Array.from({ length: WAYS * STEPS.length * 2 }, (_, i) => { const s = STEPS[(i >> 1) % STEPS.length], t = 2 * Math.PI * ((i / STEPS.length >> 1) + (q + .5) / 4) / WAYS; return Math.round((i & 1 ? Math.sin(t) : Math.cos(t)) * s); }));
/** The pictures of both feet (left first) and where the corner of each lies at rest, [x, z]. */
export function soles(H, y0) {
  const r = H.rest, shoes = H.extras.filter(g => g.on !== false && g.def?.kind === 'shoes'), tris = shoes.length ? shoes.map(g => [g.idx, g.rGeo, g.off]) : [[H.a.idx_skinBody, H.a.rGeo, 0]];
  return [1, -1].map(side => {
    let a = 9, b = -9, c = 9, d = -9; for (let i = H.nHead; i < H.nGeo; i++) { const x = r[i * 3], z = r[i * 3 + 2]; if (r[i * 3 + 1] < y0 + .035 && x * side > 0) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } } if (a > b) { a = b = side * .1; c = d = 0; }
    const x0 = (a + b) / 2 - NX * CELL / 2, z0 = (c + d) / 2 - NZ * CELL / 2, lo = new Float32Array(N).fill(NONE), hi = new Float32Array(N), put = (k, y) => { if (y < lo[k]) lo[k] = y; if (y > hi[k]) hi[k] = y; }, at = i => [(r[i * 3] - x0) / CELL - .5, (r[i * 3 + 2] - z0) / CELL - .5, Math.max(0, r[i * 3 + 1] - y0)];
    for (const [idx, geo, off] of tris) for (let k = 0; k < idx.length; k += 3) { // the shoe, triangle by triangle
      const i = geo[idx[k]] + off; if (r[i * 3 + 1] > y0 + .16 || r[i * 3] * side < 0) continue; const [ax, az, ay] = at(i), [bx, bz, by] = at(geo[idx[k + 1]] + off), [cx, cz, cy] = at(geo[idx[k + 2]] + off), D = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(D) < 1e-6) continue;
      for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))), z1 = Math.min(NZ - 1, Math.floor(Math.max(az, bz, cz))); z <= z1; z++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(NX - 1, Math.floor(Math.max(ax, bx, cx))); x <= x1; x++) { const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / D, v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / D; if (u >= 0 && v >= 0 && u + v <= 1) put(z * NX + x, ay + u * (by - ay) + v * (cy - ay)); }
    }
    for (let i = H.nHead; i < H.nGeo; i++) { const [x, z, y] = at(i); if (y < .55 && x > -.5 && z > -.5 && x < NX - .5 && z < NZ - .5) put(Math.round(z) * NX + Math.round(x), y); } // and whatever else is above it, up to the knee
    // light that comes in low passes gaps the size of a cell; from further away blocks of 4 x 4 cells are looked at, so that nothing slips through between two steps
    const Bx = NX / 4, Bz = NZ / 4, lo4 = new Float32Array(Bx * Bz).fill(NONE), hi4 = new Float32Array(Bx * Bz); for (let z = 0, k = 0; z < NZ; z++) for (let x = 0; x < NX; x++, k++) { const q = (z >> 2) * Bx + (x >> 2); lo4[q] = Math.min(lo4[q], lo[k]); hi4[q] = Math.max(hi4[q], hi[k]); }
    const see = new Float32Array(N), near = CELL * .5; for (let z = 0, k = 0; z < NZ; z++) for (let x = 0; x < NX; x++, k++) {
      let open = 0; const own = lo[k] < NONE, under = own ? lo[k] / near : NONE, L = LOOK[(x & 1) * 2 + ((x ^ z) & 1)];
      for (let w = 0, e = 0; w < WAYS; w++) { // what stands between two heights that way hides the light that would come from there
        let top = own ? 1e3 : 0, low = under; for (let j = 0; j < STEPS.length; j++, e += 2) { const X = x + L[e], Z = z + L[e + 1]; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue; let l, h; if (j < NEAR) { const q = Z * NX + X; l = lo[q]; h = hi[q]; } else { const q = (Z >> 2) * Bx + (X >> 2); l = lo4[q]; h = hi4[q]; } if (l === NONE) continue; h /= STEPS[j] * CELL; l /= STEPS[j] * CELL; if (h > top) top = h; if (l < low) low = l; }
        open += top > low ? 1 - top * top / (1 + top * top) + low * low / (1 + low * low) : 1; }
      see[k] = open / WAYS;
    }
    const mid = new Float32Array(N), out = new Uint8Array(N); for (let z = 0, k = 0; z < NZ; z++) for (let x = 0; x < NX; x++, k++) { let s = 0, n = 0; const R = see[k] < .45 ? 1 : 4; for (let j = 1 - R; j <= R; j++) for (let i = 1 - R; i <= R; i++) { const X = x + i, Z = z + j; if (X < 0 || Z < 0 || X >= NX || Z >= NZ) continue; const v = see[Z * NX + X]; if (R > 1 && v < .4) continue; s += v; n++; } mid[k] = s / n; }
    const soft = (from, to, step, scale) => { for (let k = 0; k < N; k++) { const at = step === 1 ? k % NX : k / NX | 0, end = step === 1 ? NX - 1 : NZ - 1, v = d => from[k + Math.max(-at, Math.min(end - at, d)) * step]; to[k] = (6 * v(0) + 4 * (v(-1) + v(1)) + v(-2) + v(2)) * scale + (scale > 1 ? .5 : 0); } }; soft(mid, see, 1, 1 / 16); soft(see, out, NX, 255 / 16); // the outline of the sole follows the cells; seen from low down their corners would show as teeth
    return { box: [x0, z0], data: out };
  });
}
/** Both pictures side by side, for one texture. */
export function sheet(S) { const o = new Uint8Array(N * 2); for (let z = 0; z < NZ; z++) S.forEach((s, i) => o.set(s.data.subarray(z * NX, (z + 1) * NX), (z * 2 + i) * NX)); return { w: NX * 2, h: NZ, data: o }; }
/** Tells whether the feet have changed: a few of their numbers. */
export function trace(H) { const r = H.rest; let s = H.nGeo; for (const g of H.extras) if (g.on === false) s = Math.imul(s, 31) + g.off; for (let i = H.nHead; i < H.nGeo; i += 7) if (r[i * 3 + 1] < .2) s = Math.imul(s ^ (r[i * 3] * 4e3 | 0) ^ (r[i * 3 + 1] * 4e3 | 0) << 9 ^ (r[i * 3 + 2] * 4e3 | 0) << 18, 0x01000193) + i | 0; return s; }
