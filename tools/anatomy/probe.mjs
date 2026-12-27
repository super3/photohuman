// What tools/test_anatomy.mjs and tools/anatomy/tuck.mjs share: the body and the anatomy of the app in plain node, moved into any pose, and how deep every point of it lies under the skin.
import { readFileSync } from 'fs'; import { gunzipSync } from 'zlib'; import path from 'path'; import { fileURLToPath } from 'url';
import { human, person } from '../nogl.mjs'; import { decode, atOnce, Fit, plain, state, stiff } from '../../src/muscles/anatomy.js';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), read = f => JSON.parse(readFileSync(path.join(root, f))), POSES = read('tools/anatomy/poses.json');
/** dir: folder with anatomy.json and anatomy.bin.gz */
export async function probe(dir) {
  const h = await human(), meta = JSON.parse(readFileSync(path.join(dir, 'anatomy.json'))), z = gunzipSync(readFileSync(path.join(dir, 'anatomy.bin.gz'))), an = atOnce(decode(meta, z.buffer.slice(z.byteOffset, z.byteOffset + z.length))); let fit; /** again after the resting anatomy itself has changed */ const bind = () => { fit = new Fit(plain(h), an); atOnce(fit.bind()); }; bind();
  const geo = h.a.rGeo, tris = Uint32Array.from([...h.a.idx_skinHead, ...h.a.idx_skinBody], i => geo[i]), nT = tris.length / 3, n = an.n, half = an.half, SHOWN = new Uint8Array(n);
  const part = new Int16Array(half), kept = i => meta.parts[i].layer === 'kept', BONY = p => p.kind === 'bone'; meta.parts.forEach((p, i) => part.fill(i, p.v[0], p.v[0] + p.v[1]));
  // where the skin can be seen through: not head, hands and feet
  { const hide = Array.from({ length: 74 }, (_, j) => j < 70 && /hand|foot|toe|^head|eye/.test(h.names[h.main[j]] || '')); for (let i = 0; i < n; i++) { let m = 0, w = -1; for (let k = i * 4; k < i * 4 + 4; k++) if (an.wgt[k] > w) { w = an.wgt[k]; m = an.idx[k]; } SHOWN[i] = !hide[m] && an.base[i * 3 + 1] > .1 && !kept(part[i % half]) ? 1 : 0; } }
  const skinned = (rest, idx, wgt, M, count, st) => { const o = new Float32Array(count * 3); for (let i = 0; i < count; i++) { const x = rest[i * st], y = rest[i * st + 1], z = rest[i * st + 2]; let a = 0, b = 0, c = 0, s = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const w = wgt[k]; if (!w) continue; s += w; const m = M[idx[k]]; a += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); b += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); c += w * (m[2] * x + m[6] * y + m[10] * z + m[14]); } o[i * 3] = a / s; o[i * 3 + 1] = b / s; o[i * 3 + 2] = c / s; } return o; };
  /** how often the skin goes round a point: 1 inside, 0 outside */
  function wind(V, x, y, z) {
    let s = 0; for (let t = 0; t < tris.length; t += 3) { const p = tris[t] * 3, q = tris[t + 1] * 3, r = tris[t + 2] * 3, ax = V[p] - x, ay = V[p + 1] - y, az = V[p + 2] - z, bx = V[q] - x, by = V[q + 1] - y, bz = V[q + 2] - z, cx = V[r] - x, cy = V[r + 1] - y, cz = V[r + 2] - z, la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz), lc = Math.sqrt(cx * cx + cy * cy + cz * cz); s += Math.atan2(ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx), la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb); } return s / (2 * Math.PI);
  }
  /** (x, y, z) -> is it inside the skin? Counts what a line along each axis goes through; where the three do not agree (at the eyes and the mouth the skin is open), wind() decides. */
  function sides(V) {
    const S = .012, bin = (u, v) => (Math.floor(u / S) + 512) * 1024 + Math.floor(v / S) + 512, G = [0, 1, 2].map(a => { const b = (a + 1) % 3, c = (a + 2) % 3, M = new Map(); for (let t = 0; t < tris.length; t += 3) { const p = tris[t] * 3, q = tris[t + 1] * 3, r = tris[t + 2] * 3, lo = k => Math.floor(Math.min(V[p + k], V[q + k], V[r + k]) / S), hi = k => Math.floor(Math.max(V[p + k], V[q + k], V[r + k]) / S); for (let i = lo(b), I = hi(b); i <= I; i++) for (let j = lo(c), J = hi(c); j <= J; j++) { const k = (i + 512) * 1024 + j + 512; let l = M.get(k); if (!l) M.set(k, l = []); l.push(t); } } return M; });
    return (x, y, z) => {
      const P = [x, y, z]; let yes = 0; for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3, c = (a + 2) % 3, u = P[b], v = P[c], l = G[a].get(bin(u, v)); let s = 0; if (l) for (const t of l) { const p = tris[t] * 3, q = tris[t + 1] * 3, r = tris[t + 2] * 3, x0 = V[p + b] - u, y0 = V[p + c] - v, x1 = V[q + b] - u, y1 = V[q + c] - v, x2 = V[r + b] - u, y2 = V[r + c] - v, e0 = x1 * y2 - x2 * y1, e1 = x2 * y0 - x0 * y2, e2 = x0 * y1 - x1 * y0; if (!(e0 > 0 && e1 > 0 && e2 > 0 || e0 < 0 && e1 < 0 && e2 < 0)) continue; const f = e0 + e1 + e2; if ((e0 * V[p + a] + e1 * V[q + a] + e2 * V[r + a]) / f > P[a]) s += f > 0 ? 1 : -1; } if (s > 0) yes++;
      } return yes === 3 || yes > 0 && wind(V, x, y, z) > .5;
    };
  }
  /** nearest triangle of the skin: [distance, does its front look at the point, its direction] */
  function closest(V, C, x, y, z) {
    let best = 81, at = -1, bu = 0, bv = 0; const near = C(x, y, z); for (const t of near) {
      const p = tris[t] * 3, q = tris[t + 1] * 3, r = tris[t + 2] * 3, ax = V[p], ay = V[p + 1], az = V[p + 2], ux = V[q] - ax, uy = V[q + 1] - ay, uz = V[q + 2] - az, vx = V[r] - ax, vy = V[r + 1] - ay, vz = V[r + 2] - az, dx = x - ax, dy = y - ay, dz = z - az, A = ux * ux + uy * uy + uz * uz, B = ux * vx + uy * vy + uz * vz, D = vx * vx + vy * vy + vz * vz, e = dx * ux + dy * uy + dz * uz, f = dx * vx + dy * vy + dz * vz, det = A * D - B * B;
      const put = (u, v) => { const gx = dx - u * ux - v * vx, gy = dy - u * uy - v * vy, gz = dz - u * uz - v * vz, l = gx * gx + gy * gy + gz * gz; if (l < best) { best = l; at = t; bu = u; bv = v; } }, clip = x => x < 0 ? 0 : x > 1 ? 1 : x, u = (D * e - B * f) / det, v = (A * f - B * e) / det; if (u >= 0 && v >= 0 && u + v <= 1) { put(u, v); continue; } put(clip(e / A), 0); put(0, clip(f / D)); const k = clip((f - e + A - B) / (A + D - 2 * B)); put(1 - k, k);
    }
    if (at < 0) return [9, 0, undefined]; const p = tris[at] * 3, q = tris[at + 1] * 3, r = tris[at + 2] * 3, u = [0, 1, 2].map(k => V[q + k] - V[p + k]), v = [0, 1, 2].map(k => V[r + k] - V[p + k]), N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; return [Math.sqrt(best), N[0] * (x - V[p] - bu * u[0] - bv * v[0]) + N[1] * (y - V[p + 1] - bu * u[1] - bv * v[1]) + N[2] * (z - V[p + 2] - bu * u[2] - bv * v[2]) > 0, N];
  }
  /** triangles whose corner lies in the 27 cubes of 3 cm around a point */
  function cubes(V) { const G = new Map(), S = .03, key = (a, b, c) => ((a + 512) * 1024 + b + 512) * 1024 + c + 512; for (let t = 0; t < tris.length; t += 3) { const p = tris[t] * 3, k = key(Math.floor(V[p] / S), Math.floor(V[p + 1] / S), Math.floor(V[p + 2] / S)); let g = G.get(k); if (!g) G.set(k, g = []); g.push(t); } return (x, y, z) => { const o = [], a = Math.floor(x / S), b = Math.floor(y / S), c = Math.floor(z / S); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const g = G.get(key(a + i, b + j, c + k)); if (g) for (const t of g) o.push(t); } return o; }; }
  /** what is outside the skin: { count, of, worst mm, who } */
  function outside(V, X, want) {
    const C = cubes(V), IN = sides(V), who = {}; let of = 0, count = 0, worst = 0; for (let i = 0; i < n; i++) { if (!want(i)) continue; of++; const x = X[i * 3], y = X[i * 3 + 1], z = X[i * 3 + 2]; if (IN(x, y, z)) continue; const [d] = closest(V, C, x, y, z); count++; const mm = Math.min(d, .099) * 1e3, w = who[meta.parts[part[i % half]].name] ||= [0, 0]; w[0]++; w[1] = Math.max(w[1], mm); worst = Math.max(worst, mm); }
    return { count, of, worst, who: Object.entries(who).sort((a, b) => b[1][1] - a[1][1]).slice(0, 4).map(([k, [c, d]]) => `${k} ${d.toFixed(1)} mm x${c}`).join('; ') };
  }
  /** Somebody: a name from assets/people, or sliders of the bare base body. */
  const be = async who => { if (typeof who === 'string') await person(h, who); else { h.setPerson({ base: h.template, joints: h.templateJoints, eyes: h.meta.eyes.map(e => e.slice()) }); for (const k in h.sliders.face) h.setFace(k, 0); for (const k in h.sliders.body) h.setBody(k, who[k] || 0); } h.shape(); atOnce(fit.run(state(h))); };
  // the corrections of the skin at bent legs
  const web = globalThis.fetch; globalThis.fetch = async u => new Response(readFileSync(path.join(root, 'assets', String(u)))); await h.bends?.(); globalThis.fetch = web;
  /** The skin (V) and the anatomy (X) in a pose, with the matrices (M) and those of the stiff bones (S). seat: see stiff(). */
  const pose = ({ root: r, pose: p }, seat) => { h.pose.fill(0); for (const k in p) h.pose.set(p[k], h.jointIndex[k] * 3); r.forEach((v, k) => { h.root[k] = v; }); h._rig(); const c = new Float32Array(h.nBody * 4); for (let i = 0; i < h.nBody; i++) c.set(h.rest.subarray(i * 3, i * 3 + 3), i * 4); const b = h.bend; if (b) { b.weights(b.body, b.angles()); b.body.layers.forEach((l, q) => { const w = b.body.w[q] * l.scale / 127; if (w) for (let i = 0; i < h.nBody; i++) for (let k = 0; k < 3; k++) c[i * 4 + k] += w * l.d[i * 3 + k]; }); } const S = stiff(h, an, seat), M = [...h.J, ...[0, 1, 2, 3].map(i => S.subarray(i * 16, i * 16 + 16))]; return { V: skinned(c, h.skinI, h.skinW, h.J, h.nBody, 4), X: skinned(an.rest, an.idx, an.wgt, M, n, 3), M, S }; };
  return { h, an, meta, get fit() { return fit; }, bind, tris, part, SHOWN, cubes, closest, wind, sides, outside, be, pose };
}
