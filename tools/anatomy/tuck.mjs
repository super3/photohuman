// Where do muscles and bones come through the skin of a moving body? They go in by that much, together with what lies under and beside them, in the resting anatomy. Result: ANATOMY_WORK/out/tuck.f32 (metres per vertex of the left half, in the order of the packed file), which pack.mjs adds.
// node tools/anatomy/tuck.mjs [rounds]    after pack.mjs; every round measures all poses anew
import { writeFileSync, existsSync, readFileSync } from 'fs'; import { probe, POSES } from './probe.mjs';
const A = process.env.ANATOMY_WORK + '/', { an, meta, part, SHOWN, cubes, closest, sides, bind, be, pose } = await probe(A + 'web'), n = an.half, SAFE = .0015, NEAR = .011, WIDE = .024, MOST = .012;   // metres: skin that must be left over a point | how far a push reaches in flesh | and in bone, which must not get a dent | the most in one round
const bony = i => meta.parts[part[i]].kind === 'bone', sum = existsSync(A + 'out/tuck.f32') && !process.argv.includes('--new') ? (b => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)))(readFileSync(A + 'out/tuck.f32')) : new Float32Array(n * 3); if (sum.length !== n * 3) throw new Error('out/tuck.f32 belongs to another version: use --new');
const base = an.base.slice(), nb = Array.from({ length: n }, () => new Set()), T = an.tri; for (let i = 0; i < T.length / 2; i += 3) for (let k = 0; k < 3; k++) { nb[T[i + k]].add(T[i + (k + 1) % 3]); nb[T[i + k]].add(T[i + (k + 2) % 3]); }
const R = +process.argv[2] || 3, tried = [];   // tried: what every round started from, and how far each point still came out
for (let round = 0; round <= R; round++) {
  const D = new Float32Array(n * 3), S = new Float32Array(n); if (round) bind(); await be({ figure: -1 }); let worst = 0, count = 0; const out = new Float32Array(n);   // D: how far a point has to go, rest pose; S: its length
  for (const q of POSES) for (const seat of [.2, .8]) {
    const { V, X, M } = pose(q, seat), C = cubes(V), IN = sides(V); for (let i = 0; i < 2 * n; i++) {
      const l = i % n; if (!SHOWN[i] || seat > .5 && !bony(l)) continue; const x = X[i * 3], y = X[i * 3 + 1], z = X[i * 3 + 2], [d, front, N] = closest(V, C, x, y, z); if (d > 1 || !front && d > SAFE || front && d > .06) continue; if (front) { if (IN(x, y, z)) continue; count++; worst = Math.max(worst, d); out[l] = Math.max(out[l], d); }
      const need = Math.min(MOST, SAFE + (front ? d : -d)); if (need <= S[l]) continue;
      // back into the rest pose: the turn of the point's joints, the other way round
      const G = [0, 0, 0]; for (let k = i * 4; k < i * 4 + 4; k++) { const w = an.wgt[k] / 255, m = M[an.idx[k]]; for (let c = 0; c < 3; c++) G[c] += w * (m[c * 4] * N[0] + m[c * 4 + 1] * N[1] + m[c * 4 + 2] * N[2]); } const g = Math.hypot(...G) || 1; S[l] = need; for (let c = 0; c < 3; c++) D[l * 3 + c] = -G[c] / g * need * (c || i < n ? 1 : -1);
    }
  }
  console.log('round', round, 'outside', count, 'worst mm', (worst * 1e3).toFixed(1), 'pushed points', S.filter(x => x > 0).length); tried.push([sum.slice(), out]); if (round === R || !S.some(x => x > 0)) break;
  // hand it to the neighbourhood, less the further away, so that layers stay in order
  const seeds = [...S.keys()].filter(i => S[i] > 0), cell = .024, G = new Map(), key = (a, b, c) => ((a + 200) * 512 + b + 200) * 512 + c + 200; for (const i of seeds) { const k = key(...[0, 1, 2].map(c => Math.floor(base[i * 3 + c] / cell))); (G.get(k) || G.set(k, []).get(k)).push(i); }
  const E = new Float32Array(n * 3); for (let i = 0; i < n; i++) {
    const x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2], c = [x, y, z].map(v => Math.floor(v / cell)); let top = 0, s = 0, a = 0, b = 0, e = 0; for (let u = -2; u < 3; u++) for (let v = -2; v < 3; v++) for (let w = -2; w < 3; w++) { const g = G.get(key(c[0] + u, c[1] + v, c[2] + w)); if (g) for (const j of g) { const r = bony(j) ? WIDE : NEAR, f = Math.exp(-((x - base[j * 3]) ** 2 + (y - base[j * 3 + 1]) ** 2 + (z - base[j * 3 + 2]) ** 2) / (r * r)), h = f * S[j]; if (h < 1e-5) continue; top = Math.max(top, h); const q = h * f * f; s += q; a += q * D[j * 3] / S[j]; b += q * D[j * 3 + 1] / S[j]; e += q * D[j * 3 + 2] / S[j]; } }
    if (!s) continue; const l = Math.hypot(a, b, e) || 1; E[i * 3] = a / l * top; E[i * 3 + 1] = b / l * top; E[i * 3 + 2] = e / l * top;
  }
  for (let r = 0; r < 4; r++) { const Q = E.slice(); for (let i = 0; i < n; i++) { const m = nb[i]; if (!m.size) continue; for (let k = 0; k < 3; k++) { let s = 0; for (const j of m) s += Q[j * 3 + k]; E[i * 3 + k] = Q[i * 3 + k] / 2 + s / m.size / 2; } } }
  for (let i = 0; i < n; i++) { const mid = Math.abs(base[i * 3]) < 1e-6; for (let k = mid ? 1 : 0; k < 3; k++) { sum[i * 3 + k] += E[i * 3 + k]; an.base[i * 3 + k] += E[i * 3 + k]; an.base[(n + i) * 3 + k] += k ? E[i * 3 + k] : -E[i * 3 + k]; } }
  writeFileSync(A + 'out/tuck.f32', Buffer.from(sum.buffer)); const far = Array.from({ length: n }, (_, i) => Math.hypot(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2])); const by = {}; far.forEach((x, i) => { const p = meta.parts[part[i]].name; by[p] = Math.max(by[p] || 0, x * 1e3); }); console.log('  moved so far, mm:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', '));
}
// what the last push has sent through another fold of the skin goes back to where it was better, its neighbours half way
const [, last] = tried.at(-1), from = tried.at(-1)[0], own = new Map(); for (let i = 0; i < n; i++) if (last[i] > .0005) { const b = tried.reduce((b, t) => t[1][i] < b[1][i] ? t : b); if (b[1][i] < last[i] - .0005) own.set(i, [0, 1, 2].map(k => b[0][i * 3 + k] - from[i * 3 + k])); }
const near = new Map(); for (const [i, d] of own) for (const j of nb[i]) if (!own.has(j)) { const e = near.get(j) || [0, 0, 0, 0]; d.forEach((x, k) => { e[k] += x; }); e[3]++; near.set(j, e); }
sum.set(from); for (const [i, d] of own) d.forEach((x, k) => { sum[i * 3 + k] += x; }); for (const [j, e] of near) for (let k = 0; k < 3; k++) sum[j * 3 + k] += e[k] / e[3] / 2; writeFileSync(A + 'out/tuck.f32', Buffer.from(sum.buffer)); console.log('back to an earlier place:', own.size, 'points');
