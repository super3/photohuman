// Tattoos: pictures laid on the skin and painted into one texture, which the skin material mixes into its colour (tInk, uInk in src/materials/skin.js).
// Every picture hangs on a triangle of the body, so it stays in its place in every pose and build, and keeps its size in metres. It is laid round arms and necks as a sheet of paper would be, not thrown on like a slide (lay()).
// The texture holds the part of the body's UV that has ink on it (uInkBox); the head's own square lies in the free top left quarter of that UV. Settings: skin.tattoos, a JSON text [{d, a, u, v, s, r, c, o}] (see read()), and skin.inks, a JSON text {id: data URL} with the visitor's own pictures.
import { Program, freeTarget, target, sampling } from './core/gl.js';
export const MOST = 8, SIZE = [.015, .25]; const PIC = 512, clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---- designs: SVG paths on a square of 100, filled and drawn as lines ----
const n = x => +x.toFixed(2), at = (r, a, x = 50, y = 50) => [n(x + r * Math.sin(a)), n(y - r * Math.cos(a))], T = Math.PI * 2, ring = (r, x = 50, y = 50) => `M${n(x - r)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`, poly = p => 'M' + p.map(q => q.join(' ')).join('L') + 'z', times = (k, f) => Array.from({ length: k }, (_, i) => f(i / k * T, i)).join('');
export const DESIGNS = {
  star: { label: 'Star', line: times(5, a => poly([at(46, a), at(18, a + T / 10), [50, 50]]) + poly([at(46, a), at(18, a - T / 10), [50, 50]])), fill: times(5, a => poly([at(46, a), at(18, a + T / 10), [50, 50]])), w: 1.8 },
  moon: { label: 'Moon', line: '', fill: 'M62 8A43 43 0 1 0 92 62A35 35 0 0 1 62 8z' + [[74, 27, 9], [88, 42, 5], [66, 47, 4]].map(([x, y, r]) => poly([0, 1, 2, 3, 4, 5, 6, 7].map(i => at(i % 2 ? r * .3 : r, i * T / 8, x, y)))).join(''), w: 0 },
  compass: { label: 'Compass', line: ring(30) + ring(34) + times(4, a => poly([at(48, a), at(9, a + T / 8), [50, 50]]) + poly([at(48, a), at(9, a - T / 8), [50, 50]])) + times(24, a => `M${at(30, a).join(' ')}L${at(34, a).join(' ')}`), fill: times(4, a => poly([at(48, a), at(9, a + T / 8), [50, 50]]) + poly([at(27, a + T / 8), at(9, a + T / 8 + .5), at(9, a + T / 8 - .5)])), w: 1.3 },
  mandala: { label: 'Mandala', line: ring(6) + ring(14) + ring(47) + times(8, a => `M${at(14, a - .3).join(' ')}Q${at(30, a - .34).join(' ')} ${at(36, a).join(' ')}Q${at(30, a + .34).join(' ')} ${at(14, a + .3).join(' ')}`) + times(16, a => `M${at(34, a).join(' ')}Q${at(48, a + .06).join(' ')} ${at(43, a + T / 32).join(' ')}Q${at(48, a + T / 16 - .06).join(' ')} ${at(34, a + T / 16).join(' ')}`), fill: ring(2.6) + times(8, a => ring(1.7, ...at(24, a)) + ring(1.3, ...at(10, a))) + times(16, a => ring(1.1, ...at(39, a + T / 32))), w: 1.5 },
  anchor: { label: 'Anchor', line: ring(7, 50, 14) + 'M50 21V88M33 32H67M14 60C16 80 32 88 50 90C68 88 84 80 86 60', fill: 'M14 50L6 68L24 66zM86 50L94 68L76 66zM50 97L43 86H57z', w: 5 },
  wave: { label: 'Wave', line: 'M4 74C20 74 22 30 50 26C74 23 84 44 72 54C64 60 54 54 58 46M20 74C32 72 34 46 50 42M36 74C44 72 46 62 52 62C60 74 78 76 96 74M4 82C20 76 32 88 50 82S80 76 96 82M14 90C28 85 38 94 52 90S76 85 88 90', fill: '', w: 3 },
  branch: { label: 'Branch', line: 'M50 97C46 70 54 40 50 6', fill: [0, 1, 2, 3, 4, 5].map(i => { const y = 84 - i * 13, l = 27 - i * 2.6, x = 50 + (i % 2 ? .6 : -.6); return [-1, 1].map(s => `M${x} ${y}Q${n(x + s * l * .35)} ${n(y - 17)} ${n(x + s * l)} ${n(y - 17)}Q${n(x + s * l * .85)} ${n(y - 1)} ${x} ${y}z`).join(''); }).join('') + 'M50 12Q43 5 50 0Q57 5 50 12z', w: 1.8 },
  heart: { label: 'Heart', line: 'M50 88C10 60 6 40 10 27C16 10 40 10 50 30C60 10 84 10 90 27C94 40 90 60 50 88z', fill: '', w: 4.5 },
};
export const drawing = d => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${d.fill}" fill="currentColor"/><path d="${d.line}" fill="none" stroke="currentColor" stroke-width="${d.w}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;

// ---- settings; they may come from a file or a pasted text, so everything is checked ----
const parse = t => { try { return JSON.parse(t); } catch { return null; } }, num = (x, a, b, d) => Number.isFinite(x) ? clamp(x, a, b) : d;
export const PICTURE = /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/, HEAVY = 700000;
/** The visitor's own pictures: Map id -> data URL. */
export function readInks(t) { const o = t ? parse(t) : null, m = new Map(); if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o).slice(0, MOST)) if (/^i[0-9a-z]{4,12}$/.test(k) && typeof v === 'string' && v.length < HEAVY && PICTURE.test(v)) m.set(k, v); return m; }
/** People made from a photo keep a free face, whatever settings, files or addresses ask for: gives which vertices belong to it, or null for invented people, who may have tattoos there. */
export const spared = engine => { if (!engine.people?.current?.local) return null; const { template: T, nHead } = engine.human; return g => g < nHead && T[g * 3 + 1] > (T[g * 3 + 2] > .015 ? 1.476 : 1.535); };
/** d: design or picture, a: three vertices of the body, u v: place between them, s: size in m, r: turn in degrees, c: ink colour, '' = the picture's own colours, o: strength. face: from spared(). */
export function read(t, nBody, inks, face) {
  const L = t ? parse(t) : null; if (!Array.isArray(L)) return []; return L.filter(x => x && typeof x === 'object' && (Object.hasOwn(DESIGNS, x.d) || inks.has(x.d)) && Array.isArray(x.a) && x.a.length === 3 && x.a.every(i => Number.isInteger(i) && i >= 0 && i < nBody && !face?.(i))).slice(0, MOST)
    .map(x => { const u = num(x.u, 0, 1, 0), v = num(x.v, 0, 1 - u, 0); return { d: x.d, a: x.a, u, v, s: num(x.s, ...SIZE, .07), r: num(x.r, -180, 180, 0), c: /^#[0-9a-f]{6}$/i.test(x.c) ? x.c : x.c === '' && !Object.hasOwn(DESIGNS, x.d) ? '' : '#15181c', o: num(x.o, 0, 1, .9) }; });
}

const VS = `layout(location=0) in vec2 aUV;layout(location=1) in vec4 aA;layout(location=2) in vec4 aB;layout(location=3) in vec4 aC;layout(location=4) in vec4 aD;uniform vec4 uBox;uniform vec2 uOff;out vec4 vA,vB,vC,vD;void main(){vA=aA;vB=aB;vC=aC;vD=aD;gl_Position=vec4(((aUV-uBox.xy)*uBox.zw+uOff)*2.-1.,0,1);}`;
/* vA to vD: the place on the sheet of each tattoo, 0..1, two to a vec4; far outside where it does not lie on this triangle. Colours are kept as square roots of what they add to the light (already multiplied by their cover), so that dark ink has enough steps in 8 bits. */
const FS = `in vec4 vA,vB,vC,vD;out vec4 o;uniform int uN;uniform vec4 uI[${MOST}];uniform sampler2DArray tPic;
void main(){vec4 A[4]=vec4[4](vA,vB,vC,vD);o=vec4(0);
 for(int i=0;i<uN;i++){vec2 q=(i&1)==0?A[i>>1].xy:A[i>>1].zw;float m=max(length(dFdx(q)),length(dFdy(q)));vec2 b=min(q,1.-q)/max(m,1e-6)+.5;
  if(min(b.x,b.y)>0.){vec4 p=textureLod(tPic,vec3(q.x,1.-q.y,float(i)),max(0.,log2(${PIC}.*m)));p.rgb*=p.rgb;p.rgb=mix(uI[i].rgb*p.a,p.rgb,step(uI[i].r,-.5));p*=uI[i].w*min(min(b.x,b.y),1.);o=p+o*(1.-p.a);}}
 o.rgb=sqrt(o.rgb);}`;
const curve = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, LIN = Float32Array.from({ length: 256 }, (_, i) => curve(i / 255)), lin = h => [1, 3, 5].map(i => LIN[parseInt(h.slice(i, i + 2), 16)]), T8 = Math.PI / 4;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
/** A direction u in the surface with normal a, carried over to the surface with normal b by the shortest turn. */
const carry = (u, a, b) => { const k = dot(u, b) / Math.max(1 + dot(a, b), .05); return u.map((x, i) => x - k * (a[i] + b[i])); };

export function createInk(engine) {
  const gl = engine.gl, H = engine.human; let prog, rt, pics, vao, buf, N, tris, links, shaped = -1, was = '', wasInks = '', face = null, turn = 0, loading = false, laid = new Map(); const seen = [];
  const self = { tex: null, box: [0, 0, 1, 1], list: [], inks: new Map(), get busy() { return loading; } };
  const params = () => engine.params.skin;
  /** One layer per tattoo: line drawings as cover only, pictures with their colours. A picture that cannot be read stays empty and does not keep the others away. */
  async function layer(i, d) {
    const c = document.createElement('canvas'); c.width = c.height = PIC; const g = c.getContext('2d', { willReadFrequently: true }), D = Object.hasOwn(DESIGNS, d) && DESIGNS[d];
    if (D) { g.scale(PIC / 100, PIC / 100); g.lineWidth = D.w; g.lineJoin = g.lineCap = 'round'; if (D.fill) g.fill(new Path2D(D.fill)); if (D.line && D.w) g.stroke(new Path2D(D.line)); } else try { const im = new Image(); await new Promise((yes, no) => { im.onload = yes; im.onerror = () => no(new Error('not a picture')); im.src = self.inks.get(d); }); if (Math.max(im.width, im.height) > 2048) throw new Error('picture too large'); /* pasted: small as a file, huge when it is opened */ const k = PIC / Math.max(im.width, im.height, 1); g.drawImage(im, (PIC - im.width * k) / 2, (PIC - im.height * k) / 2, im.width * k, im.height * k); } catch (e) { console.warn('tattoo: ' + (e?.message || e)); }
    const a = g.getImageData(0, 0, PIC, PIC).data, o = new Uint8Array(a.length); for (let k = 0; k < a.length; k += 4) { const q = a[k + 3] / 255; o[k + 3] = a[k + 3]; if (q && !D) for (let j = 0; j < 3; j++) o[k + j] = Math.round(255 * Math.sqrt(LIN[a[k + j]] * q)); } return () => {
      if (!pics) { const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.log2(PIC), gl.RGBA8, PIC, PIC, MOST); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v); pics = { tex, target: gl.TEXTURE_2D_ARRAY }; }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, pics.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, PIC, PIC, 1, gl.RGBA, gl.UNSIGNED_BYTE, o);
    };
  }
  /** Once: the skin's triangles as corners of the picture (tris.r), as vertices (tris.g, head and body joined where they meet: `one`), the place of every corner in the texture (tris.uv), and who is next to whom: start of each list (at), then the lists (to). */
  function web() {
    if (links) return links; const a = H.a, G = a.rGeo, R = H.template, h = a.idx_skinHead, b = a.idx_skinBody, r = new Uint32Array(h.length + b.length), uv = Float32Array.from(a.rUV), same = new Map(), one = new Uint32Array(H.nBody), E = new Set(); r.set(h); r.set(b, h.length); for (const i of new Set(h)) { uv[i * 2] *= .5; uv[i * 2 + 1] = uv[i * 2 + 1] * .5 + .5; }
    for (const t of r) { const g = G[t], k = [0, 1, 2].map(c => Math.round(R[g * 3 + c] * 2e4)).join(); if (!same.has(k)) same.set(k, g); one[g] = same.get(k); } const g = r.map(t => one[G[t]]); tris = { r, g, uv };
    for (let i = 0; i < g.length; i += 3) for (let k = 0; k < 3; k++) { const p = g[i + k], q = g[i + (k + 1) % 3]; if (p !== q) { E.add(p * 65536 + q); E.add(q * 65536 + p); } } const at = new Uint32Array(H.nBody + 1), to = new Uint32Array(E.size); for (const e of E) at[Math.floor(e / 65536) + 1]++; for (let i = 0; i < H.nBody; i++) at[i + 1] += at[i]; const n = at.slice(); for (const e of E) to[n[Math.floor(e / 65536)]++] = e % 65536;
    return links = { one, at, to };
  }
  /** Smooth normals of the skin as it lies in the rest pose now. */
  function shape() {
    if (shaped === H.shapeVersion) return; shaped = H.shapeVersion; laid.clear(); web(); const R = H.rest, T = tris.g; (N ||= new Float32Array(H.nBody * 3)).fill(0);
    for (let i = 0; i < T.length; i += 3) { const p = T[i] * 3, q = T[i + 1] * 3, r = T[i + 2] * 3, x = R[q] - R[p], y = R[q + 1] - R[p + 1], z = R[q + 2] - R[p + 2], u = R[r] - R[p], v = R[r + 1] - R[p + 1], w = R[r + 2] - R[p + 2], nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u; for (const k of [p, q, r]) { N[k] += nx; N[k + 1] += ny; N[k + 2] += nz; } }
    for (let k = 0; k < N.length; k += 3) { const l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1; N[k] /= l; N[k + 1] /= l; N[k + 2] /= l; }
  }
  const pos = g => [H.rest[g * 3], H.rest[g * 3 + 1], H.rest[g * 3 + 2]], nrm = g => [N[g * 3], N[g * 3 + 1], N[g * 3 + 2]];
  /** Middle, right, up and outward directions of a tattoo in the rest pose, before it is turned. */
  function frame(t) { shape(); const w = [1 - t.u - t.v, t.u, t.v], mix = f => [0, 1, 2].map(k => t.a.reduce((s, g, i) => s + w[i] * f(g)[k], 0)), C = mix(pos), n = unit(mix(g => nrm(links.one[g]))), U = unit(cross(Math.abs(n[1]) > .95 ? [0, 0, -1] : [0, 1, 0], n)); return { C, N: n, U, V: cross(n, U) }; }
  /** Lays a sheet on the skin: vertex -> [x, y], metres to the right and up from the middle, before the turn. It goes outwards from vertex to vertex and carries its directions along, so the drawing keeps its size round arms, necks and jaws, and an arm that hangs beside the waist is a long way off. */
  function lay(t) {
    const f = frame(t), far = Math.ceil((t.s * .85 + .03) / .05) * .05 /* in steps, so that changing the size asks for nothing new most of the time */, key = [t.a, t.u, t.v, far].join(); if (laid.has(key)) return laid.get(key); const { one, at, to } = links, D = new Map(), M = new Map(), gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const step = (p, n, U, q, m) => { const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], h = unit([n[0] + m[0], n[1] + m[1], n[2] + m[2]]), u = carry(U, n, h), x = dot(d, u), y = dot(d, cross(h, u)), k = Math.hypot(...d) / (Math.hypot(x, y) || 1); return [x * k, y * k]; }; // from p to q, unrolled
    let now = []; for (const v of t.a) { const g = one[v]; D.set(g, gap(pos(g), f.C)); M.set(g, { q: step(f.C, f.N, f.U, pos(g), nrm(g)), U: carry(f.U, f.N, nrm(g)) }); now.push(g); } const first = new Set(now);
    while (now.length) { const next = new Set(); for (const g of now) { const d = D.get(g), p = pos(g); for (let k = at[g]; k < at[g + 1]; k++) { const q = to[k], e = d + gap(pos(q), p); if (e < far && e < (D.get(q) ?? 9) - 1e-6) { D.set(q, e); next.add(q); } } } now = [...next]; }
    for (const [g, d] of [...D].sort((a, b) => a[1] - b[1])) {
      if (first.has(g)) continue; const p = pos(g), n = nrm(g), L = []; for (let k = at[g]; k < at[g + 1]; k++) { const o = to[k], m = M.get(o); if (!m || !(D.get(o) < d)) continue; const l = gap(pos(o), p), s = step(pos(o), nrm(o), m.U, p, n); L.push({ way: D.get(o) + l, l, o, m, q: [m.q[0] + s[0], m.q[1] + s[1]] }); }
      if (!L.length) continue; L.sort((a, b) => a.way - b.way); const best = L[0]; let x = 0, y = 0, w = 0, U = [0, 0, 0]; for (const e of L) { if (Math.hypot(e.q[0] - best.q[0], e.q[1] - best.q[1]) > best.l * .7) continue; /* came round the other side */ const k = 1 / Math.max(e.l, 1e-5), u = carry(e.m.U, nrm(e.o), n); x += e.q[0] * k; y += e.q[1] * k; w += k; U = U.map((v, i) => v + u[i] * k); } const bend = Math.acos(clamp(dot(n, f.N), -1, 1)); if (bend < 1.9 || Math.hypot(x, y) / w > bend * .022) M.set(g, { q: [x / w, y / w], U: unit(U) }); // it ends where something thin has been gone round: hands, fingers, ears
    }
    // then every place moves a little to where all its neighbours want it, eight times over: folds share out what does not fit
    const all = [...M.entries()], nr = new Map(all.map(([g], i) => [g, i])), X = new Float64Array(all.length * 2), from = [], by = [], start = [0]; all.forEach(([g, m], i) => { X[i * 2] = m.q[0]; X[i * 2 + 1] = m.q[1]; if (!first.has(g)) { const p = pos(g), n = nrm(g); for (let k = at[g]; k < at[g + 1]; k++) { const o = nr.get(to[k]); if (o === undefined) continue; const v = all[o][1], c = pos(to[k]), l = gap(c, p), d = step(c, nrm(to[k]), v.U, p, n); from.push(o); by.push(d[0], d[1], Math.max(l, 1e-5)); } } start.push(from.length); });
    for (let r = 0; r < 8; r++) { const Y = X.slice(); for (let i = 0; i < all.length; i++) { let x = 0, y = 0, w = 0; for (let k = start[i]; k < start[i + 1]; k++) { const o = from[k] * 2, l = by[k * 3 + 2], p = Y[o] + by[k * 3], q = Y[o + 1] + by[k * 3 + 1], h = Math.abs(p - Y[i * 2]) + Math.abs(q - Y[i * 2 + 1]) < l + .003 ? 1 / l : 0; x += p * h; y += q * h; w += h; } if (w) { X[i * 2] = x / w; X[i * 2 + 1] = y / w; } } } all.forEach(([, m], i) => { m.q = [X[i * 2], X[i * 2 + 1]]; });
    // the triangles it lies on, by their first corner: all that hang together with the middle, without those across the line behind an arm or in a fold where two sides of the sheet meet
    const T = tris.g, whole = [], up = new Map(), top = g => { while (up.get(g) !== g) g = up.get(g); return g; }; for (let i = 0; i < T.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => M.get(T[i + k])?.q); if (!a || !b || !c || (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0) continue;
      let ok = true; [[0, a, b], [1, b, c], [2, c, a]].forEach(([k, p, w]) => { const e = gap(pos(T[i + k]), pos(T[i + (k + 1) % 3])), l = Math.hypot(p[0] - w[0], p[1] - w[1]); if (l > e * 2 + .001 || l < e * .2) ok = false; }); if (!ok) continue; whole.push(i); for (let k = 0; k < 3; k++) { const g = T[i + k]; if (!up.has(g)) up.set(g, g); } for (const k of [1, 2]) { const p = top(T[i]), q = top(T[i + k]); if (p !== q) up.set(q, p); }
    }
    const mid = [...first].find(g => up.has(g)), out = { at: new Map([...M].map(([g, m]) => [g, m.q])), whole: new Set(mid === undefined ? [] : whole.filter(i => top(T[i]) === top(mid))) }; laid.set(key, out); return out;
  }
  function paint() {
    const L = self.list; engine.reset = true; if (!L.length) { freeTarget(gl, rt); if (pics) gl.deleteTexture(pics.tex); rt = self.tex = pics = null; seen.length = 0; laid.clear(); return; }
    if (!prog) { prog = new Program(gl, 'tattoo', VS, FS); vao = gl.createVertexArray(); buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); [[2, 0], [4, 8], [4, 24], [4, 40], [4, 56]].forEach(([k, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, gl.FLOAT, false, 72, o); }); gl.bindVertexArray(null); }
    shape(); const all = L.map(lay), { r, g: T, uv } = tris, V = [], fit = L.map(t => { const a = t.r * Math.PI / 180, c = Math.cos(a) / t.s, s = Math.sin(a) / t.s; return q => [q[0] * c - q[1] * s + .5, q[1] * c + q[0] * s + .5]; }); let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const k of laid.keys()) if (laid.size > MOST * 2) laid.delete(k); else break;
    for (let i = 0; i < T.length; i += 3) {
      if (face && (face(T[i]) || face(T[i + 1]) || face(T[i + 2]))) continue; let on = null; for (let k = 0; k < L.length; k++) {
        const m = all[k]; if (!m.whole.has(i)) continue; const q = [0, 1, 2].map(j => fit[k](m.at.get(T[i + j]))); if ([0, 1].some(j => q.every(p => p[j] < 0) || q.every(p => p[j] > 1))) continue;
        on ||= [0, 1, 2].map(() => new Float32Array(MOST * 2).fill(1e5)); q.forEach((p, j) => on[j].set(p, k * 2));
      }
      if (on) on.forEach((q, j) => { const u = uv[r[i + j] * 2], v = uv[r[i + j] * 2 + 1]; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); V.push(u, v, ...q); });
    }
    // as sharp as .2 mm on the body and .12 mm on the head; less when tattoos lie far apart, because one texture holds them all
    const small = (navigator.deviceMemory || 8) <= 4 || matchMedia('(pointer: coarse)').matches, most = Math.min(small ? 2048 : 4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), EDGE = 16, fine = Math.min(8192, (most - EDGE * 2) / Math.max(x1 - x0, y1 - y0, 1e-3)), [w, h] = [x1 - x0, y1 - y0].map(x => Math.min(most, Math.ceil((Math.max(x, 0) * fine + EDGE * 2) / 256) * 256)); if (rt?.w !== w || rt?.h !== h) { freeTarget(gl, rt); rt = target(gl, w, h, ['RGBA8']); }
    self.box = [x0 - EDGE / fine, y0 - EDGE / fine, fine / w, fine / h]; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.viewport(0, 0, w, h); for (const c of [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND, gl.SCISSOR_TEST]) gl.disable(c); gl.colorMask(true, true, true, true); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    prog.use({ tPic: pics, uN: L.length, uBox: self.box, uI: Float32Array.from(L.flatMap(t => [...(t.c ? lin(t.c) : [-1, -1, -1]), 1 - (1 - t.o) ** 1.7])) });
    for (const e of [8, 5, 3, 1.5, 0]) for (let k = 0; k < (e ? 8 : 1); k++) { prog.set({ uOff: [Math.cos(k * T8) * e / w, Math.sin(k * T8) * e / h] }); gl.drawArrays(gl.TRIANGLES, 0, V.length / 18); } // a little over the edges of every piece first, or its seams would show
    gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); sampling(gl, rt.tex[0], { filter: 'mip', aniso: 8 }); self.tex = rt.tex[0];
  }
  let done = -1;
  /** Every frame: paints again when the settings, the person or the build have changed. */
  self.update = () => {
    const s = params(), a = typeof s.tattoos === 'string' ? s.tattoos : '', b = typeof s.inks === 'string' ? s.inks : ''; if (H.dirtyShape) return; const f = spared(engine);
    if (a !== was || b !== wasInks || !f !== !face) {
      face = f;
      if (b !== wasInks) { self.inks = readInks(b); wasInks = b; } was = a; const L = read(a, H.nBody, self.inks, face), mine = ++turn, need = L.map((t, i) => seen[i] === (Object.hasOwn(DESIGNS, t.d) ? t.d : self.inks.get(t.d)) ? null : [i, t.d]).filter(Boolean); if (!need.length) { loading = false; self.list = L; done = -1; }
      else { loading = true; Promise.all(need.map(([i, d]) => layer(i, d).then(f => [i, d, f]))).then(X => { if (mine !== turn) return; for (const [i, d, f] of X) { f(); seen[i] = Object.hasOwn(DESIGNS, d) ? d : self.inks.get(d); } gl.generateMipmap(gl.TEXTURE_2D_ARRAY); self.list = L; done = -1; }).catch(e => { console.warn('tattoo: ' + (e?.message || e)); }).finally(() => { if (mine === turn) loading = false; }); return; }
    }
    if (!loading && done !== H.shapeVersion && (self.list.length || self.tex)) { done = H.shapeVersion; paint(); }
  };
  self.frame = frame;
  return self;
}
