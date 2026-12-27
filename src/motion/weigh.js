// How heavy somebody is, and where: volume, middle and turning inertia of 19 parts of the body, from the shape of the skin. Works for everybody, whoever made the shape: sliders, a photo, a face.
// The skin is one closed surface. A part ends at its joint: there the open edge is closed by a fan of triangles around the joint, once for each of the two parts, so the parts add up to the whole.
/** Parts from the head down: joint that carries it, kg per litre, further joints whose skin belongs to it. Densities as usually given for body parts, the chest light because of the lungs: assumed. */
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap(f => [1, 2, 3].map(i => `hand_${f}_${i}`));
export const BODY = [['hips', 1.01], ['spine_1', 1.01], ['spine_2', 1], ['spine_3', .92, 'left_shoulder', 'right_shoulder'], ['head', 1.11, 'neck', 'left_eye', 'right_eye'],
  ...['left_', 'right_'].flatMap(s => [['arm', 1.07], ['elbow', 1.13], ['hand', 1.16, ...FINGERS], ['leg', 1.05], ['knee', 1.09], ['foot', 1.1], ['toe_base', 1.1]].map(([j, r, ...more]) => [s + j, r, ...more.map(m => s + m)]))];
/** The person as she is at rest (after human.shape()): { mass, parts: [{ joint, mass, at: [x, y, z], spread: 9 numbers }] }, metres and kilograms. spread = middle of (r r^T), square metres. About 10 ms; the way from skin to part is kept in human.weighing. */
export function weigh(human) {
  const { rest: P, joints: J, jointIndex: I, a } = human, K = BODY.length, N = BODY.map(([n]) => n === 'head' ? 'neck' : n), up = N.map(n => { let j = human.parents[I[n]]; while (j >= 0 && !N.includes(human.names[j])) j = human.parents[j]; return j < 0 ? -1 : N.indexOf(human.names[j]); });
  const W = human.weighing ||= table(human, K), M = new Float64Array(K * 10), t = (k, sg, ax, ay, az, bx, by, bz, cx, cy, cz) => {   // a pyramid with its tip at 0, counted for part k
    const v = sg * (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6, o = k * 10, sx = ax + bx + cx, sy = ay + by + cy, sz = az + bz + cz, q = v / 20;
    M[o] += v; M[o + 1] += v * sx / 4; M[o + 2] += v * sy / 4; M[o + 3] += v * sz / 4; M[o + 4] += q * (ax * ax + bx * bx + cx * cx + sx * sx); M[o + 5] += q * (ay * ay + by * by + cy * cy + sy * sy); M[o + 6] += q * (az * az + bz * bz + cz * cz + sz * sz);
    M[o + 7] += q * (ax * ay + bx * by + cx * cy + sx * sy); M[o + 8] += q * (ax * az + bx * bz + cx * cz + sx * sz); M[o + 9] += q * (ay * az + by * bz + cy * cz + sy * sz);
  };
  const { tri, of, rim } = W; for (let i = 0, k = 0; i < tri.length; i += 3, k++) { const x = tri[i] * 3, y = tri[i + 1] * 3, z = tri[i + 2] * 3; t(of[k], 1, P[x], P[x + 1], P[x + 2], P[y], P[y + 1], P[y + 2], P[z], P[z + 1], P[z + 2]); }
  for (let i = 0; i < rim.length; i += 4) { const x = rim[i] * 3, y = rim[i + 1] * 3, p = rim[i + 2], q = rim[i + 3], j = I[N[up[p] === q ? p : up[q] === p ? q : 0]] * 3; for (const [k, s] of [[p, -1], [q, 1]]) t(k, s, P[x], P[x + 1], P[x + 2], P[y], P[y + 1], P[y + 2], J[j], J[j + 1], J[j + 2]); }
  let mass = 0; const parts = BODY.map(([joint, dense], k) => { const o = k * 10, v = M[o], m = v * dense * 1000, x = M[o + 1] / v, y = M[o + 2] / v, z = M[o + 3] / v, xy = M[o + 7] / v - x * y, xz = M[o + 8] / v - x * z, yz = M[o + 9] / v - y * z; mass += m; return { joint, mass: m, at: [x, y, z], spread: [M[o + 4] / v - x * x, xy, xz, xy, M[o + 5] / v - y * y, yz, xz, yz, M[o + 6] / v - z * z] }; });
  for (let k = 5; k < 12; k++) { const l = parts[k], r = parts[k + 7]; l.mass = r.mass = (l.mass + r.mass) / 2; for (let c = 0; c < 3; c++) { const s = c ? 1 : -1, m = (l.at[c] + s * r.at[c]) / 2; l.at[c] = m; r.at[c] = s * m; } for (let c = 0; c < 9; c++) { const s = !(c % 3) === c < 3 ? 1 : -1, m = (l.spread[c] + s * r.spread[c]) / 2; l.spread[c] = m; r.spread[c] = s * m; } } // both sides alike: what little they differ is the mesh, not the person
  for (let k = 0; k < 5; k++) { const p = parts[k]; p.at[0] = p.spread[1] = p.spread[2] = p.spread[3] = p.spread[6] = 0; }
  return { mass, parts };
}
/** Which part a triangle belongs to (where two of its corners do), and the edges between two parts: [corner, corner, part on the side of the triangle, the other part]. */
function table({ a, main, names, nBody }, K) {
  const own = new Uint8Array(70); for (let j = 0; j < 70; j++) own[j] = BODY.findIndex(([n, , ...more]) => n === names[main[j]] || more.includes(names[main[j]]));
  const part = new Uint8Array(nBody), w = new Float32Array(K); for (let i = 0; i < nBody; i++) { w.fill(0); let b = 0; for (let k = i * 4; k < i * 4 + 4; k++) w[own[a.skinIdx[k]]] += a.skinWgt[k]; for (let k = 1; k < K; k++) if (w[k] > w[b]) b = k; part[i] = b; }
  const X = [a.idx_skinHead, a.idx_skinBody], tri = new Uint16Array(X[0].length + X[1].length), of = new Uint8Array(tri.length / 3), edge = new Map(), rim = []; let o = 0; for (const x of X) for (let i = 0; i < x.length; i++) tri[o++] = a.rGeo[x[i]];
  for (let i = 0, k = 0; i < tri.length; i += 3, k++) { const p = part[tri[i]], q = part[tri[i + 1]], r = part[tri[i + 2]], me = of[k] = q === r ? q : p; if (p === q && q === r) continue; for (let e = 0; e < 3; e++) { const x = tri[i + e], y = tri[i + (e + 1) % 3], other = edge.get(y * 65536 + x); if (other === undefined) edge.set(x * 65536 + y, me); else { edge.delete(y * 65536 + x); if (other !== me) rim.push(x, y, me, other); } } }
  return { tri, of, rim: Uint16Array.from(rim) };
}
