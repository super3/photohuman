// Gets the finished surfaces of a person back from the graphics card, whatever material made them: which triangles are drawn, where the vertices end up, and a place for each
// triangle in a picture. Works from the draw calls, so new clothes and other meshes need nothing here.
import { Program, target, freeTarget } from '../core/gl.js';
import { VERTEX } from '../shaders/common.glsl.js';

/** The draw calls a material would make now: [{material, vao, idx, lo, hi, copies, vals}]; vals are the uniforms it sets between the calls. */
export function surfaces(engine, material) {
  const gl = engine.gl, out = [], vals = {}, own = {}, note = (count, type, offset, copies) => {
    const wide = type === gl.UNSIGNED_INT, raw = new (wide ? Uint32Array : Uint16Array)(count); gl.getBufferSubData(gl.ELEMENT_ARRAY_BUFFER, offset, raw); const idx = Uint32Array.from(raw); let lo = Infinity, hi = 0; for (const i of idx) { if (i < lo) lo = i; if (i > hi) hi = i; }
    if (count) out.push({ material, vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING), idx, lo, hi: hi + 1, copies, vals: { ...vals } });
  };
  const put = { drawElements: (m, c, t, o) => note(c, t, o, 1), drawElementsInstanced: (m, c, t, o, n) => note(c, t, o, n) }; for (const k in put) { own[k] = Object.getOwnPropertyDescriptor(gl, k); gl[k] = put[k]; }
  material.uniforms(engine, 'SHADE'); /* some decide here what there is to draw */
  try { material._draw(engine, { set(v) { Object.assign(vals, v); return this; }, use() { return this; } }, 'SHADE'); } finally { for (const k in put) { delete gl[k]; if (own[k]) Object.defineProperty(gl, k, own[k]); } gl.bindVertexArray(null); }
  return out;
}

/** Runs a material's own vertex shader and hands back what it computes. */
export class Reader {
  constructor(engine) { this.engine = engine; this.progs = new Map(); this.none = target(engine.gl, 1, 1, ['RGBA8']); /* bound while reading: with the canvas bound the page would show an empty picture */ }
  _prog(m) {
    let p = this.progs.get(m); if (p) return p; const e = this.engine, gl = e.gl, src = m.prog.SHADE.src;
    p = new Program(gl, `export/${m.name}`, `${e.prefix}${VERTEX}\n${src.vertex}\nout vec3 xP,xN;out vec2 xU;void main(){vec3 Q;geometry(xP,xN,Q,xU);gl_Position=vec4(0.);}`, 'void main(){}', { SHADE: 1, ...src.defines });
    gl.transformFeedbackVaryings(p.p, ['xP', 'xN', 'xU'], gl.INTERLEAVED_ATTRIBS); gl.linkProgram(p.p); this.progs.set(m, p); return p;
  }
  /** {P, N, U}: position, normal and own picture coordinate of the vertices lo..hi of a surface, copy after copy, as the person stands now. */
  read(s) {
    const e = this.engine, gl = e.gl, n = (s.hi - s.lo) * s.copies, p = this._prog(s.material).use(e.shared()); p.set(s.material.uniforms(e, 'SHADE')).set(s.vals).set({ uTuck: 0 }); /* teeth where they are, not pulled in behind the lips: see mouth.js */ const f = new Float32Array(n * 8), b = gl.createBuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.none.fb);
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, b); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, f.byteLength, gl.STREAM_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, b); gl.bindVertexArray(s.vao); gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS);
    s.copies > 1 ? gl.drawArraysInstanced(gl.POINTS, s.lo, s.hi - s.lo, s.copies) : gl.drawArrays(gl.POINTS, s.lo, n); gl.endTransformFeedback(); gl.disable(gl.RASTERIZER_DISCARD); gl.bindVertexArray(null); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, f); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null); gl.deleteBuffer(b);
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const o = i * 8; for (let k = 0; k < 3; k++) { P[i * 3 + k] = f[o + k]; N[i * 3 + k] = f[o + 3 + k] || 0; /* a corner of a triangle without area has no direction */ } U[i * 2] = f[o + 6]; U[i * 2 + 1] = f[o + 7]; } return { P, N, U };
  }
  dispose() { const gl = this.engine.gl; for (const p of this.progs.values()) gl.deleteProgram(p.p); this.progs.clear(); freeTarget(gl, this.none); }
}

/** Only the vertices that triangles use: from maps new to old, idx is the list renumbered. base is subtracted from idx. */
export function compact(idx, base = 0) { const to = new Map(), from = [], o = new Uint32Array(idx.length); for (let i = 0; i < idx.length; i++) { const v = idx[i] - base; let k = to.get(v); if (k === undefined) { to.set(v, k = from.length); from.push(v); } o[i] = k; } return { from: Uint32Array.from(from), idx: o }; }

/** A surface as new vertex buffers in which vertex i is a copy of vertex from[i], with its place in the picture (0..1, top left first) at location 7. */
export function rebuilt(gl, s, from, idx, uv) {
  const bufs = [], T = { [gl.FLOAT]: 4, [gl.UNSIGNED_INT]: 4, [gl.INT]: 4, [gl.SHORT]: 2, [gl.UNSIGNED_SHORT]: 2, [gl.HALF_FLOAT]: 2, [gl.BYTE]: 1, [gl.UNSIGNED_BYTE]: 1 }, A = []; gl.bindVertexArray(s.vao);
  for (let l = 0; l < 7; l++) if (gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_ENABLED)) { const g = k => gl.getVertexAttrib(l, gl['VERTEX_ATTRIB_ARRAY_' + k]), size = g('SIZE'), type = g('TYPE'), w = size * T[type]; A.push({ l, b: g('BUFFER_BINDING'), size, type, w, step: g('STRIDE') || w, off: gl.getVertexAttribOffset(l, gl.VERTEX_ATTRIB_ARRAY_POINTER), int: g('INTEGER'), norm: g('NORMALIZED') }); }
  const vao = gl.createVertexArray(), make = (t, d) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); }, all = new Map();
  for (const a of A) { gl.bindBuffer(gl.ARRAY_BUFFER, a.b); let src = all.get(a.b); if (!src) { all.set(a.b, src = new Uint8Array(gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE))); gl.getBufferSubData(gl.ARRAY_BUFFER, 0, src); } const w = a.w + 3 & ~3, d = a.d = new Uint8Array(from.length * w); a.wide = w; for (let i = 0; i < from.length; i++) { const o = a.off + (from[i] + s.lo) * a.step; for (let k = 0; k < a.w; k++) d[i * w + k] = src[o + k]; } }
  gl.bindVertexArray(vao); for (const a of A) { make(gl.ARRAY_BUFFER, a.d); gl.enableVertexAttribArray(a.l); a.int ? gl.vertexAttribIPointer(a.l, a.size, a.type, a.wide, 0) : gl.vertexAttribPointer(a.l, a.size, a.type, a.norm, a.wide, 0); }
  make(gl.ARRAY_BUFFER, uv); gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 2, gl.FLOAT, false, 0, 0); make(gl.ELEMENT_ARRAY_BUFFER, idx); gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return { vao, count: idx.length, free() { gl.deleteVertexArray(vao); for (const b of bufs) gl.deleteBuffer(b); } };
}

/** Visits the cells of a grid (side S, k cells per unit, from x0, y0) that lie inside triangle t. */
function cells(U, idx, t, S, k, x0, y0, visit) {
  const q = c => [(U[idx[t + c] * 2] - x0) * k, (U[idx[t + c] * 2 + 1] - y0) * k], a = q(0), b = q(1), c = q(2), ar = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(ar) < 1e-6) return;
  const X0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - .5)), X1 = Math.min(S - 1, Math.floor(Math.max(a[0], b[0], c[0]) - .5)), Y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - .5)), Y1 = Math.min(S - 1, Math.floor(Math.max(a[1], b[1], c[1]) - .5));
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const u = x + .5, v = y + .5, w0 = ((b[0] - u) * (c[1] - v) - (c[0] - u) * (b[1] - v)) / ar, w1 = ((c[0] - u) * (a[1] - v) - (a[0] - u) * (c[1] - v)) / ar; if (w0 > 1e-3 && w1 > 1e-3 && w0 + w1 < .999) visit(y * S + x); }
}
/** Side by side in rows, tallest first: gives every box {w, h} its x and y and returns the height used, or Infinity if one is wider than the room. */
function shelve(boxes, room, gap, s = 1) { let x = 0, y = 0, r = 0; for (const b of boxes.slice().sort((p, q) => q.h - p.h)) { const w = b.w * s + gap, h = b.h * s + gap; if (w > room) return Infinity; if (x + w > room) { x = 0; y += r; r = 0; } b.x = x; b.y = y; x += w; r = Math.max(r, h); } return y + r; }

/** Places in a picture (0..1, top left first) for a surface that has coordinates of its own (v = 1 at the top). Pieces that lie on top of others, such as the inside of a hem, move to free room below;
 *  if that is most of them, all are laid out afresh. Cloth folded over in its own coordinates, such as a rolled collar, is cut along the fold. Returns {from, idx, uv}, or null when a larger
 *  piece still covers itself, so that unwrap() has to do it. */
export function arrange(U0, idx0, w, gap = 5) {
  const turned = new Map(), from = [], idx = new Uint32Array(idx0.length), at = (v, s) => { const k = v * 2 + s; let o = turned.get(k); if (o === undefined) { turned.set(k, o = from.length); from.push(v); } return o; }, done = uv => ({ from: Uint32Array.from(from), idx, uv });
  for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = idx0.subarray(t, t + 3), s = +((U0[b * 2] - U0[a * 2]) * (U0[c * 2 + 1] - U0[a * 2 + 1]) - (U0[c * 2] - U0[a * 2]) * (U0[b * 2 + 1] - U0[a * 2 + 1]) < -1e-9); for (let k = 0; k < 3; k++) idx[t + k] = at(idx0[t + k], s); }
  const U = new Float32Array(from.length * 2); from.forEach((v, i) => { U[i * 2] = U0[v * 2]; U[i * 2 + 1] = U0[v * 2 + 1]; });
  const S = 768, n = from.length, up = Int32Array.from({ length: n }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let t = 0; t < idx.length; t += 3) { const r = root(idx[t]); up[root(idx[t + 1])] = r; up[root(idx[t + 2])] = root(r); }
  const by = new Map(), P = []; for (let t = 0; t < idx.length; t += 3) { const r = root(idx[t]); let p = by.get(r); if (!p) { by.set(r, p = { tris: [], x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, area: 0 }); P.push(p); } p.tris.push(t); const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]]; for (const v of [a, b, c]) { p.x0 = Math.min(p.x0, U[v * 2]); p.x1 = Math.max(p.x1, U[v * 2]); p.y0 = Math.min(p.y0, U[v * 2 + 1]); p.y1 = Math.max(p.y1, U[v * 2 + 1]); } p.area += Math.abs((U[b * 2] - U[a * 2]) * (U[c * 2 + 1] - U[a * 2 + 1]) - (U[c * 2] - U[a * 2]) * (U[b * 2 + 1] - U[a * 2 + 1])) / 2; }
  const x0 = Math.min(...P.map(p => p.x0)), y0 = Math.min(...P.map(p => p.y0)), x1 = Math.max(...P.map(p => p.x1)), y1 = Math.max(...P.map(p => p.y1)), k = (S - 1) / (Math.max(x1 - x0, y1 - y0) || 1), taken = new Uint8Array(S * S), all = P.reduce((s, p) => s + p.area, 0); let away = 0; if (!(all > 0)) return null;
  for (const p of P.sort((p, q) => q.area - p.area)) { const own = new Set(); let count = 0, hit = 0; for (const t of p.tris) cells(U, idx, t, S, k, x0, y0, c => { count++; own.add(c); if (taken[c]) hit++; }); if (count > 60 && count - own.size > count * .06) return null; p.stay = hit <= count * .02; if (p.stay) for (const c of own) taken[c] = 1; else away += p.area; }
  const whole = !away && x0 > -.01 && y0 > -.01 && x1 < 1.01 && y1 < 1.01 && x1 - x0 > .8, uv = new Float32Array(n * 2), g0 = gap / w; if (whole) { for (let i = 0; i < n; i++) { uv[i * 2] = U[i * 2]; uv[i * 2 + 1] = 1 - U[i * 2 + 1]; } return done(uv); }
  const fresh = away > all * .3, move = P.filter(p => fresh || !p.stay); for (const p of move) { p.w = p.x1 - p.x0; p.h = p.y1 - p.y0; if (p.turn = p.h > p.w) [p.w, p.h] = [p.h, p.w]; }
  let size, top = 0, g; if (fresh) { size = Math.sqrt(all); for (let i = 0; i < 40; i++) { g = g0 * size; if (shelve(move, size - g, g) <= size - g) break; size *= 1.03; } } else { size = Math.max(x1 - x0, y1 - y0); for (let i = 0; i < 40; i++) { g = g0 * size; top = y1 - y0 + 2 * g; if (top + shelve(move, size - g, g) <= size && x1 - x0 + 2 * g <= size) break; size *= 1.02; } }
  for (const p of P) { const to = v => { const a = U[v * 2], b = U[v * 2 + 1]; if (!fresh && p.stay) { uv[v * 2] = (g + a - x0) / size; uv[v * 2 + 1] = (g + y1 - b) / size; } else { uv[v * 2] = (g + p.x + (p.turn ? b - p.y0 : a - p.x0)) / size; uv[v * 2 + 1] = (g + top + p.y + (p.turn ? a - p.x0 : p.y1 - b)) / size; } }; for (const t of p.tris) for (let c = 0; c < 3; c++) to(idx[t + c]); }
  return done(uv);
}

/** Cuts a surface into nearly flat pieces and lays them side by side in a picture w by h pixels. Returns {from, idx, uv}: vertices on a cut appear more than once.
 *  Positions are in metres, so every piece gets the same number of pixels per metre. */
export function unwrap(P, idx, w, h, gap = 5) {
  const nt = idx.length / 3, weld = new Map(), W = new Uint32Array(P.length / 3); for (const i of idx) { const k = Math.round(P[i * 3] * 2e5) + ',' + Math.round(P[i * 3 + 1] * 2e5) + ',' + Math.round(P[i * 3 + 2] * 2e5); let v = weld.get(k); if (v === undefined) weld.set(k, v = i); W[i] = v; }
  const N = new Float32Array(nt * 3), A = new Float32Array(nt), edge = new Map(), near = Array.from({ length: nt }, () => []);
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3], u = [0, 1, 2].map(k => P[b + k] - P[a + k]), v = [0, 1, 2].map(k => P[c + k] - P[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); A[t] = l / 2; for (let k = 0; k < 3; k++) N[t * 3 + k] = l ? n[k] / l : 0;
    for (let k = 0; k < 3; k++) { const p = W[idx[t * 3 + k]], q = W[idx[t * 3 + (k + 1) % 3]], e = p < q ? p * 4194304 + q : q * 4194304 + p, o = edge.get(e); if (o === undefined) edge.set(e, t); else { near[t].push(o); near[o].push(t); } }
  }
  const chart = new Int32Array(nt).fill(-1), order = Array.from({ length: nt }, (_, t) => t).sort((a, b) => A[b] - A[a]), charts = [];
  for (const seed of order) {
    if (chart[seed] >= 0) continue; const id = charts.length, m = [0, 1, 2].map(k => N[seed * 3 + k] * (A[seed] + 1e-12)), list = [seed]; chart[seed] = id;
    for (let q = 0; q < list.length; q++) for (const t of near[list[q]]) { if (chart[t] >= 0) continue; const l = Math.hypot(...m) || 1; if (A[t] > 1e-12 && (N[t * 3] * m[0] + N[t * 3 + 1] * m[1] + N[t * 3 + 2] * m[2]) / l < .5) continue; chart[t] = id; list.push(t); for (let k = 0; k < 3; k++) m[k] += N[t * 3 + k] * A[t]; }
    charts.push({ m, list });
  }
  const from = [], uvs = [], out = new Uint32Array(idx.length);
  for (const c of charts) { // flat, the long side along the picture
    const l = Math.hypot(...c.m) || 1, n = c.m.map(x => x / l), ax = Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0]; let X = [ax[1] * n[2] - ax[2] * n[1], ax[2] * n[0] - ax[0] * n[2], ax[0] * n[1] - ax[1] * n[0]]; const lx = Math.hypot(...X); X = X.map(x => x / lx); const Y = [n[1] * X[2] - n[2] * X[1], n[2] * X[0] - n[0] * X[2], n[0] * X[1] - n[1] * X[0]];
    const to = new Map(); c.v0 = from.length; let sx = 0, sy = 0; for (const t of c.list) for (let k = 0; k < 3; k++) { const v = idx[t * 3 + k]; let o = to.get(v); if (o === undefined) { to.set(v, o = from.length); from.push(v); const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], x = p[0] * X[0] + p[1] * X[1] + p[2] * X[2], y = p[0] * Y[0] + p[1] * Y[1] + p[2] * Y[2]; uvs.push(x, y); sx += x; sy += y; } out[t * 3 + k] = o; }
    c.v1 = from.length; const cnt = c.v1 - c.v0; sx /= cnt; sy /= cnt; let xx = 0, yy = 0, xy = 0; for (let i = c.v0; i < c.v1; i++) { const x = uvs[i * 2] - sx, y = uvs[i * 2 + 1] - sy; xx += x * x; yy += y * y; xy += x * y; } const a = .5 * Math.atan2(2 * xy, xx - yy), ca = Math.cos(a), sa = Math.sin(a); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = c.v0; i < c.v1; i++) { const x = uvs[i * 2] - sx, y = uvs[i * 2 + 1] - sy, u = uvs[i * 2] = x * ca + y * sa, v = uvs[i * 2 + 1] = y * ca - x * sa; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } c.box = [x0, y0, x1 - x0, y1 - y0];
  }
  const boxes = charts.map(c => Object.assign(c, { w: c.box[2], h: c.box[3] })), fits = s => shelve(boxes, w - gap, gap, s) <= h - gap; let lo = 0, hi = 1; while (fits(hi)) { lo = hi; hi *= 2; } for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; } fits(lo); const uv = new Float32Array(uvs.length); // the largest scale at which everything fits
  for (const c of charts) for (let i = c.v0; i < c.v1; i++) { uv[i * 2] = (gap + c.x + (uvs[i * 2] - c.box[0]) * lo) / w; uv[i * 2 + 1] = (gap + c.y + (uvs[i * 2 + 1] - c.box[1]) * lo) / h; } return { from: Uint32Array.from(from), idx: out, uv, pieces: charts.length, scale: lo };
}
/** The numbers a surface has at one of its attributes, for the vertices lo..hi; only for attributes made of floats. */
export function attribute(gl, s, l) {
  gl.bindVertexArray(s.vao); const g = k => gl.getVertexAttrib(l, gl['VERTEX_ATTRIB_ARRAY_' + k]), size = g('SIZE'), step = g('STRIDE') || size * 4, off = gl.getVertexAttribOffset(l, gl.VERTEX_ATTRIB_ARRAY_POINTER), n = s.hi - s.lo, ok = g('ENABLED') && g('TYPE') === gl.FLOAT, o = new Float32Array(n * size);
  if (ok) { const raw = new Float32Array(step / 4 * n - (step / 4 - size)); gl.bindBuffer(gl.ARRAY_BUFFER, g('BUFFER_BINDING')); gl.getBufferSubData(gl.ARRAY_BUFFER, off + s.lo * step, raw); for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) o[i * size + k] = raw[i * step / 4 + k]; gl.bindBuffer(gl.ARRAY_BUFFER, null); } gl.bindVertexArray(null); return ok ? o : null;
}
