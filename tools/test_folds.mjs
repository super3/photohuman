// node tools/test_folds.mjs [--all] [names]   Checks clothes at bent legs (docs/DESIGN.md, "Bent legs") on the processor alone, with the wardrobe, bodies and corrections the browser uses: files, and how far cloth stays off skin and tops off trousers.
// --all: every top over both trousers on every build, instead of a selection. Names of builds, trousers or tops (`none`: only trousers and shoes, `barefoot`: only trousers): only those. Prints a table, what is wrong, and ends with 1 if anything is.
import { readFile, stat } from 'fs/promises'; import { human, person, wardrobe } from './nogl.mjs'; import { MOST } from '../src/core/bend.js';
const all = process.argv.includes('--all'), only = process.argv.slice(2).filter(a => a[0] !== '-'), D = Math.PI / 180, bad = []; let n = 0; const ok = (yes, what) => { n++; if (!yes) bad.push(what); }, dir = new URL('../assets/garments/', import.meta.url), index = JSON.parse(await readFile(new URL('index.json', dir)));
// files: small, made for this garment, nothing points outside
const LIMIT = { bottom: 250e3, top: 40e3 }, have = Object.keys(index).filter(id => index[id].bend); for (const id of have) {
  const b = await readFile(new URL(`${id}_bend.bin`, dir)), k = b.readUInt32LE(0), m = JSON.parse(b.subarray(4, 4 + k)), size = b.length - 4 - k; ok(b.length <= LIMIT[index[id].kind], `${id}_bend.bin has ${b.length} bytes`); ok(k % 4 === 0 && m.format === 1 && m.n === index[id].n && m.stance === index[id].stance, `${id}_bend.bin does not belong to ${id}.bin`);
  const size1 = Math.ceil(m.n / 8), count = m.lists.map(a => { let c = 0; for (let i = 0; i < size1 * 8; i++) if (b[4 + k + a + (i >> 3)] >> (i & 7) & 1) { ok(i < m.n, `${id}: a list names a point that is not there`); c++; } return c; }); for (const a of m.lists) ok(a + size1 <= size, `${id}: a list reaches outside the file`); for (const L of m.layers) ok(count[L.list] && L.d + 3 * count[L.list] <= size && L.scale * 127 < .251, `${id}: a layer reaches outside the file`);
}
const h = await human(), w = await wardrobe(h), J = h.jointIndex; await h.bends(); const B = h.bend;
/** Where everything is in this pose, as the shader works it out: joints and corrections. */
function posed(pose) {
  h.pose.fill(0); for (const s of ['left', 'right']) { const [hip, knee, out = 0, foot = 0] = pose[s] || [0, 0]; h.move(s + '_leg', hip * D, out * D, 0); h.move(s + '_knee', knee * D); h.move(s + '_foot', foot * D); } h._express(); h._rig(); const o = new Float32Array(h.nGeo * 3), c = h.cur, add = new Float32Array(h.nGeo * 3);
  for (const it of B.frame(1)) { ok(it.uN <= MOST, `${it.g?.id || 'body'}: ${it.uN} layers at once`); for (let k = 0; k < it.uN; k++) { const { d, scale } = it.layers[it.uBend[k * 2 + 1]], f = it.uBend[k * 2] / 127, a = it.off * 3; if (scale) for (let i = 0; i < d.length; i++) add[a + i] += f * d[i]; } }
  for (let i = 0; i < h.nGeo; i++) { const x = c[i * 4] + add[i * 3], y = c[i * 4 + 1] + add[i * 3 + 1], z = c[i * 4 + 2] + add[i * 3 + 2]; let s = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const v = h.skinW[k]; if (!v) continue; const m = h.J[h.skinI[k]]; s += v; for (let r = 0; r < 3; r++) o[i * 3 + r] += v * (m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]); } for (let r = 0; r < 3; r++) o[i * 3 + r] /= s; } return o;
}
const CELL = .02, key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512;
/** For looking up what of a surface (corners x, triangles T) is nearest to a point: signed distance, and whether the nearest place is on its rim. Null further than about 2 cm away. */
function surface(x, T) {
  const H = new Map(), m = T.length / 3, N = new Float32Array(x.length), rim = new Map(); for (let t = 0; t < m; t++) {
    const [a, b, c] = [T[t * 3] * 3, T[t * 3 + 1] * 3, T[t * 3 + 2] * 3], u = [0, 1, 2].map(k => x[b + k] - x[a + k]), v = [0, 1, 2].map(k => x[c + k] - x[a + k]), q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...q) || 1; for (const p of [a, b, c]) for (let k = 0; k < 3; k++) N[p + k] += q[k] / l; for (const [p, r] of [[a, b], [b, c], [c, a]]) { const e = Math.min(p, r) * 4e5 + Math.max(p, r); rim.set(e, (rim.get(e) || 0) + 1); }
    const lo = [0, 1, 2].map(k => Math.floor((Math.min(x[a + k], x[b + k], x[c + k]) - .002) / CELL)), hi = [0, 1, 2].map(k => Math.floor((Math.max(x[a + k], x[b + k], x[c + k]) + .002) / CELL)); for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const e = key(i, j, k); let L = H.get(e); if (!L) H.set(e, L = []); L.push(t); }
  }
  const edge = new Uint8Array(x.length / 3); for (const [e, c] of rim) if (c === 1) { edge[Math.floor(e / 4e5) / 3] = 1; edge[e % 4e5 / 3] = 1; }
  return (px, py, pz) => {
    let best = 9e-4 * .5, r = null, bu = 0, bv = 0; const X = Math.floor(px / CELL), Y = Math.floor(py / CELL), Z = Math.floor(pz / CELL), seen = new Set(); for (let i = X - 1; i <= X + 1; i++) for (let j = Y - 1; j <= Y + 1; j++) for (let k = Z - 1; k <= Z + 1; k++) for (const t of H.get(key(i, j, k)) || []) {
      if (seen.has(t)) continue; seen.add(t); const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3, ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2], qx = px - x[a], qy = py - x[a + 1], qz = pz - x[a + 2], uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, uq = ux * qx + uy * qy + uz * qz, vq = vx * qx + vy * qy + vz * qz, d = uu * vv - uv * uv || 1e-20;
      let s = (vv * uq - uv * vq) / d, g = (uu * vq - uv * uq) / d; if (s < 0 || g < 0 || s + g > 1) { const on = [[Math.max(0, Math.min(1, uq / uu)), 0], [0, Math.max(0, Math.min(1, vq / vv))]], e = Math.max(0, Math.min(1, (vq - uq - uv + uu) / (uu - 2 * uv + vv))); on.push([1 - e, e]); let m = 9; for (const [p, q] of on) { const l = Math.hypot(qx - p * ux - q * vx, qy - p * uy - q * vy, qz - p * uz - q * vz); if (l < m) { m = l; s = p; g = q; } } }
      const l = (qx - s * ux - g * vx) ** 2 + (qy - s * uy - g * vy) ** 2 + (qz - s * uz - g * vz) ** 2; if (l < best) { best = l; r = t; bu = s; bv = g; }
    } if (r === null) return null; const c = [T[r * 3], T[r * 3 + 1], T[r * 3 + 2]], f = [1 - bu - bv, bu, bv]; let s = 0, e = true; for (let k = 0; k < 3; k++) { let p = 0, m = 0; for (let q = 0; q < 3; q++) { p += f[q] * x[c[q] * 3 + k]; m += f[q] * N[c[q] * 3 + k]; } s += ([px, py, pz][k] - p) * m; } for (let q = 0; q < 3; q++) if (f[q] > .02 && !edge[c[q]]) e = false; return { d: Math.sign(s) * Math.sqrt(best), rim: e };
  };
}
/** Points and triangles of a garment without the turned-in side of its hems: that one looks at the body. */
function outside(g) {
  if (g.out) return g.out; const x = g.base, T = h.template, t = h.a.idx_skinBody, N = new Float32Array(T.length), G = new Float32Array(x.length), add = (o, x, a, b, c) => { a *= 3; b *= 3; c *= 3; const u = [0, 1, 2].map(k => x[b + k] - x[a + k]), v = [0, 1, 2].map(k => x[c + k] - x[a + k]), q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const p of [a, b, c]) for (let k = 0; k < 3; k++) o[p + k] += q[k]; };
  for (let i = 0; i < t.length; i += 3) add(N, T, h.a.rGeo[t[i]], h.a.rGeo[t[i + 1]], h.a.rGeo[t[i + 2]]); for (let i = 0; i < g.idx.length; i += 3) add(G, x, g.rGeo[g.idx[i]], g.rGeo[g.idx[i + 1]], g.rGeo[g.idx[i + 2]]); const inner = new Uint8Array(g.n);
  for (let i = 0; i < g.n; i++) { const n = [0, 0, 0]; for (let k = 0; k < 4; k++) for (let c = 0; c < 3; c++) n[c] += g.bindWgt[i * 4 + k] * N[g.bindIdx[i * 4 + k] * 3 + c] / (Math.hypot(...N.subarray(g.bindIdx[i * 4 + k] * 3, g.bindIdx[i * 4 + k] * 3 + 3)) || 1); const l = Math.hypot(...G.subarray(i * 3, i * 3 + 3)) || 1; inner[i] = (n[0] * G[i * 3] + n[1] * G[i * 3 + 1] + n[2] * G[i * 3 + 2]) / l < -.2; }
  return g.out = inner;
}
/** Triangles of a garment as they are drawn now, in places of all vertices. */
const drawn = (g, inner) => { const q = g.shown || g.idx, n = g.shown ? g.count : q.length, o = []; for (let i = 0; i < n; i += 3) { const t = [g.rGeo[q[i]], g.rGeo[q[i + 1]], g.rGeo[q[i + 2]]]; if (!inner || !t.some(v => inner[v])) o.push(t[0] + g.off, t[1] + g.off, t[2] + g.off); } return Uint32Array.from(o); };
const arm = i => { let a = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (h.isArm[h.a.skinIdx[k]]) a += h.a.skinWgt[k]; return a > 60; };
/** Skin that is drawn, or all, without the arms: hands hang beside the hips. */
const skin = mask => { const q = h.a.idx_skinBody, o = []; for (let i = 0; i < q.length; i += 3) { const t = [h.a.rGeo[q[i]], h.a.rGeo[q[i + 1]], h.a.rGeo[q[i + 2]]]; if (!t.some(arm) && (!mask || !(mask[t[0]] && mask[t[1]] && mask[t[2]]))) o.push(...t); } return Uint32Array.from(o); };
/** Signed distances (mm) of points from a surface, those left out that lie nearest to its rim. */
const apart = (x, points, f, high = 1) => { const o = []; for (const i of points) { const q = f(x[i * 3], x[i * 3 + 1], x[i * 3 + 2]); if (q && !q.rim) o.push(q.d * 1e3 * high); } return o.sort((a, b) => a - b); };

const BUILD = { neutral: {}, man: { figure: 1 }, woman: { figure: -1 }, heavy: { weight: 1, figure: .8, waist: .5 }, full: { weight: .6, figure: -1, hips: .8 }, slim: { weight: -.7 } };
const POSE = { standing: [[0, 0], [0, 0]], sitting: [[90, 90], [90, 90]], halfway: [[50, 60], [50, 60]], stride: [[32, 12], [-18, 38]], crouch: [[92, 108, 8, 16], [92, 108, 8, 16]], 'heel to the seat': [[-5, 125, 0, -20], [0, 0]], 'one knee up': [[85, 80], [0, 0]] };
const mm = x => (x === undefined ? '-' : x.toFixed(1)).padStart(6), rows = [];
/** How far (mm) the drawn leg, or the sock, reaches above the highest place of the trousers' hem, along the shin: less than nothing, and somebody who sits shows where it ends. */
function reach(x, g, f, see) {
  const at = j => { const v = h.joints.subarray(j * 3, j * 3 + 3), M = h.J[j]; return [0, 1, 2].map(r => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]); }, K = at(J.left_knee), A = at(J.left_foot), l = Math.hypot(...K.map((y, k) => y - A[k])), up = K.map((y, k) => (y - A[k]) / l), s = i => 1e3 * up.reduce((a, u, k) => a + u * (x[i * 3 + k] - A[k]), 0), hem = new Map(); let cx = 0, cz = 0, c = 0, top = -1e3;
  for (let i = 0; i < g.n; i++) if (g.base[i * 3] > 0 && g.base[i * 3 + 1] < .12) { cx += g.base[i * 3]; cz += g.base[i * 3 + 2]; c++; } for (let i = 0; i < g.n; i++) if (g.base[i * 3] > 0 && g.base[i * 3 + 1] < .2) { const k = Math.round(Math.atan2(g.base[i * 3 + 2] - cz / c, g.base[i * 3] - cx / c) * 4), o = hem.get(k); if (o === undefined || g.base[i * 3 + 1] < g.base[o * 3 + 1]) hem.set(k, i); }
  for (const i of new Set(f ? drawn(f) : see)) { const q = f ? i - f.off : i, y = (f ? f.base : h.template)[q * 3 + 1]; if ((f ? f.base : h.template)[q * 3] > 0 && y < .4) top = Math.max(top, s(i)); } return top - Math.max(...[...hem.values()].map(i => s(i + g.off)));
}
for (const b in BUILD) for (const bottom of ['jeans', 'chinos'].filter(k => index[k])) for (const top of ['none', 'barefoot', ...Object.keys(index).filter(k => index[k].kind === 'top')]) {
  if (only.length && !only.every(k => [b, bottom, top].includes(k))) continue; if (!all && !only.length && !/none|barefoot/.test(top) && !(b === 'man' && bottom === 'jeans' || b === 'woman' && bottom === 'chinos')) continue; for (const k in h.sliders.body) h.setBody(k, BUILD[b][k] || 0); await w.wear({ top: top === 'barefoot' ? 'none' : top, bottom, shoes: top === 'barefoot' ? 'none' : 'sneakers', moving: false }); posed({ left: [90, 90], right: [90, 90] }); await B.ready();
  const [g, t, f] = ['bottom', 'top', 'shoes'].map(k => h.extras.find(g => g.def.kind === k)), see = skin(w.c.mask), whole = skin();
  for (const p in POSE) {
    const x = posed({ left: POSE[p][0], right: POSE[p][1] }), T = drawn(g, outside(g)), points = new Set(T), s = apart(x, [...points].filter(i => g.base[(i - g.off) * 3 + 1] < .96), surface(x, see)), d = apart(x, points, surface(x, whole)), r = { build: b, bottom, top, pose: p, seen: s[0], whole: d[0], inside: 100 * d.filter(x => x < 1).length / d.length }, high = new Set(!f ? [] : drawn(f).filter(i => f.base[(i - f.off) * 3 + 1] > .075)); r.shoe = apart(x, high, surface(x, T)).filter(x => x > 0 && x < 12).length; r.reach = reach(x, g, f, see);
    if (t) { const low = new Set([...drawn(t, outside(t))].filter(i => t.base[(i - t.off) * 3 + 1] < 1.04)), q = apart(x, low, surface(x, T)); r.under = q[0]; r.through = q.filter(x => x < 0).length; r.near = q.length; } rows.push(r);
  }
}
// another top for somebody who sits, and a picture wanted at once: whoever waits gets the top as it lies in its new place, not as it was before clothes had one
if (!only.length || only.includes('change')) {
  const { settled } = (await import('../src/core/renderer.js')).Engine.prototype, sit = { left: [90, 90], right: [90, 90] }, C = w.engine.params.clothes; for (const k in h.sliders.body) h.setBody(k, k === 'figure' ? 1 : 0); await w.wear({ top: 'tee', bottom: 'jeans', shoes: 'none', moving: false }); posed(sit); await B.ready();
  for (const top of ['turtleneck', 'hoodie', 'shirt'].filter(k => index[k])) {
    C.top = top; w.c.update(); await settled.call({ step() { }, _floorReady() { }, canvas: {}, moduleOrder: ['clothes'], clothes: { ready: () => w.c.busy() }, human: h }, 60000); const g = h.extras.find(g => g.def.kind === 'top'), was = g.lifted; if (h.dirtyShape) h.shape(); const x = posed(sit); g.lifted = null; await B.ready(); const y = posed(sit); let far = 0; for (let i = g.off * 3; i < (g.off + g.n) * 3; i++) far = Math.max(far, Math.abs(x[i] - y[i])); ok(was && far < 1e-3, `${top} put on while sitting: up to ${mm(far * 1e3)} mm from where it belongs when it is said to be ready`);
  }
}
export { h, w, B, posed, surface, outside, apart, rows };
if (!process.env.RAW) {
  for (const r of rows) { const at = `${r.pose}, ${r.build}, ${r.bottom}, ${r.top}`; ok(!(r.seen < (r.top === 'barefoot' ? 0 : 1)) || /heavy|full/.test(r.build) && /sitting|crouch/.test(r.pose) /* a bare belly lies on the lap */, `${at}: trousers ${mm(r.seen)} mm off skin that is drawn`); ok(r.shoe < 4, `${at}: ${r.shoe} points of the shoes come through`); ok(r.reach > 20, `${at}: the leg or the sock ends ${mm(r.reach)} mm above the hem`); if (r.near) ok(r.through < (r.pose === 'crouch' ? 60 : 12) || r.under > -4, `${at}: ${r.through} points of the top are inside the trousers, ${mm(r.under)} mm`); }
  console.log('Millimetres. Trousers below the belt off skin that is drawn (-: none within 2 cm; a bare belly may lie on the lap) | off all skin | points under 1 mm; points of the shoes that come through | how far leg or sock reach above the hem; tops off trousers | points inside them\n' + 'build    trousers top         pose                seen    all    below  shoes  reach    top   inside');
  for (const r of rows) console.log(r.build.padEnd(9) + r.bottom.padEnd(9) + r.top.padEnd(12) + r.pose.padEnd(17), mm(r.seen), mm(r.whole), (r.inside.toFixed(1) + ' %').padStart(8), String(r.shoe).padStart(5), mm(r.reach), !r.near ? '' : `${mm(r.under)} ${String(r.through).padStart(5)} of ${r.near}`);
  console.log(`${n} checks, ${bad.length} wrong`); if (bad.length) console.log(bad.slice(0, 40).join('\n')); process.exit(bad.length ? 1 : 0);
}
