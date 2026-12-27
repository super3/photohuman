// Do bones stay straight and muscles under the skin? The body and the fitting of the app in plain node, in key moments of the solved movements and with the arms in every direction (tools/anatomy/poses.json).
// node tools/test_anatomy.mjs [--dir assets/anatomy] [--only squat] [--rest]     exit code 1 if something is worse than the limits below
import path from 'path'; import { probe, root, read, POSES } from './anatomy/probe.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; }, ONLY = arg('only', ''), { an, meta, part, SHOWN, cubes, closest, outside, be, pose, h } = await probe(path.resolve(arg('dir', path.join(root, 'assets/anatomy')))), half = an.half;
const LIMIT = { bend: 3, ribs: 5, length: .85, kneecap: 1, share: .1, deep: 5 };   // mm a bone may leave its own shape (ribs and breastbone in the deep squat) | shortest upper arm | mm of skin over the kneecap | % of points outside | mm outside
let bad = 0; const fail = t => { bad++; return ' <-- ' + t; }, BONY = p => p.kind === 'bone', t0 = Date.now();
/** furthest a point of a bone is, mm, from where the best turn and shift of the whole bone would put it (Horn) */
function bent(A, B, p, side) {
  const o = p.v[0] + side * half, m = p.v[1], a = [0, 0, 0], b = [0, 0, 0]; for (let i = o; i < o + m; i++) for (let k = 0; k < 3; k++) { a[k] += A[i * 3 + k] / m; b[k] += B[i * 3 + k] / m; } const S = Array.from({ length: 3 }, () => [0, 0, 0]); for (let i = o; i < o + m; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += (A[i * 3 + r] - a[r]) * (B[i * 3 + c] - b[c]);
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S, N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]], tr = Math.max(...N.map(r => r.reduce((s, x) => s + Math.abs(x), 0))); let q = [1, .01, .02, .03]; for (let k = 0; k < 4000; k++) { const r = N.map((row, i) => row.reduce((s, x, j) => s + x * q[j], tr * q[i])), l = Math.hypot(...r); const e = r.reduce((s, x, i) => s + Math.abs(x / l - q[i]), 0); q = r.map(x => x / l); if (e < 1e-13) break; }
  const [w, x, y, z] = q, R = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]; let far = 0; for (let i = o; i < o + m; i++) { const d = [0, 1, 2].map(k => A[i * 3 + k] - a[k]); far = Math.max(far, Math.hypot(...R.map((r, k) => r[0] * d[0] + r[1] * d[1] + r[2] * d[2] - B[i * 3 + k] + b[k]))); } return far * 1e3;
}
// ---- standing: everybody, and bodies at the ends of the sliders
const BODIES = [...read('assets/people/index.json').map(p => p.id), { figure: -1, weight: 1 }, { figure: 1, weight: 1 }, { figure: -1, weight: -1 }, { figure: 1, weight: -1 }, { figure: 1, muscle: 1 }, { height: 1 }, { height: -1 }];
if (!ONLY) for (const b of BODIES) { await be(b); const o = outside(h.rest.slice(0, h.nBody * 3), an.rest, i => SHOWN[i]); console.log(`standing | ${typeof b === 'string' ? b : Object.entries(b).map(([k, v]) => k + ' ' + v).join(', ')} | outside ${o.count} of ${o.of}, worst ${o.worst.toFixed(1)} mm`, o.who, o.worst > LIMIT.deep ? fail('comes through') : ''); }
// ---- moving
if (!process.argv.includes('--rest')) {
  await be({ figure: -1 }); const knee = meta.parts.findIndex(p => p.name === 'patella'), arm = meta.parts.findIndex(p => p.name === 'humerus');
  for (const q of POSES) {
    if (!q.name.includes(ONLY)) continue; const line = [], { name } = q;
    { const { V, X, S } = pose(q, .2), o = outside(V, X, i => SHOWN[i]), pc = 100 * o.count / o.of; line.push(`outside ${o.count} of ${o.of} (${pc.toFixed(2)} %) worst ${o.worst.toFixed(1)} mm ${o.who}` + (pc > LIMIT.share || o.worst > LIMIT.deep ? fail('comes through') : ''));
      const C = cubes(V); let cap = 99; for (const s of [0, 1]) for (let i = meta.parts[knee].v[0], e = i + meta.parts[knee].v[1]; i < e; i++) { const j = (i + s * half) * 3, [d, f] = closest(V, C, X[j], X[j + 1], X[j + 2]); cap = Math.min(cap, f ? -d * 1e3 : d * 1e3); } line.push(`kneecap ${cap.toFixed(1)} mm deep` + (cap < LIMIT.kneecap ? fail('kneecap') : ''));
      const B = []; meta.parts.forEach((p, i) => { if (i === arm || !BONY(p)) return; for (const s of [0, 1]) B.push([bent(an.rest, X, p, s), p.name]); }); B.sort((a, b) => b[0] - a[0]); const w = B.filter(x => x[0] > (/\brib\b|sternum|manubrium|xiphoid/i.test(x[1]) && /squat/.test(name) ? LIMIT.ribs : LIMIT.bend)); line.push('most bent ' + B.slice(0, 2).map(x => `${x[1]} ${x[0].toFixed(1)}`).join(', ') + (w.length ? fail('bent: ' + w.map(x => x[1] + ' ' + x[0].toFixed(1)).join(', ')) : ''));
      const L = [0, 1].map(i => Math.hypot(S[i * 16 + 4], S[i * 16 + 5], S[i * 16 + 6])); line.push('upper arm x ' + L.map(x => x.toFixed(2)).join(' ') + (Math.min(...L) < LIMIT.length ? fail('upper arm too short') : '')); }
    { const { V, X } = pose(q, .8), o = outside(V, X, i => SHOWN[i] && BONY(meta.parts[part[i % half]])); line.push(`bones view: outside ${o.count} worst ${o.worst.toFixed(1)} mm ${o.who}`); }
    console.log(name.padEnd(12), '|', line.join(' | '));
  }
}
console.log(bad ? bad + ' too much' : 'all within the limits', ((Date.now() - t0) / 1000).toFixed(0) + ' s'); process.exit(bad ? 1 : 0);
