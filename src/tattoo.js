// Tattoos: pictures laid on the skin and painted into one texture, which the skin material mixes into its colour (tInk, uInk in src/materials/skin.js).
// Every picture hangs on a triangle of the body, so it stays in its place in every pose and build, and keeps its size in metres. It is laid round arms and necks as a sheet of paper would be, not thrown on like a slide.
// The texture uses the body's UV; the head's own square lies in its free top left quarter. Settings: skin.tattoos, a JSON text [{d, a, u, v, s, r, c, o}] (see read()), and skin.inks, a JSON text {id: data URL} with the visitor's own pictures.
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
/** d: design or picture, a: three vertices of the body, u v: place between them, s: size in m, r: turn in degrees, c: ink colour, '' = the picture's own colours, o: strength. */
export function read(t, nBody, inks) {
  const L = t ? parse(t) : null; if (!Array.isArray(L)) return []; return L.filter(x => x && typeof x === 'object' && (Object.hasOwn(DESIGNS, x.d) || inks.has(x.d)) && Array.isArray(x.a) && x.a.length === 3 && x.a.every(i => Number.isInteger(i) && i >= 0 && i < nBody)).slice(0, MOST)
    .map(x => { const u = num(x.u, 0, 1, 0), v = num(x.v, 0, 1 - u, 0); return { d: x.d, a: x.a, u, v, s: num(x.s, ...SIZE, .07), r: num(x.r, -180, 180, 0), c: /^#[0-9a-f]{6}$/i.test(x.c) ? x.c : x.c === '' && !Object.hasOwn(DESIGNS, x.d) ? '' : '#15181c', o: num(x.o, 0, 1, .9) }; });
}

const VS = `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec2 aUV;layout(location=3) in vec4 aA;layout(location=4) in vec4 aB;uniform vec2 uOff;out vec3 vP,vN;out vec4 vA,vB;void main(){vP=aP;vN=aN;vA=aA;vB=aB;gl_Position=vec4((aUV+uOff)*2.-1.,0,1);}`;
/* Colours are kept as square roots of what they add to the light (already multiplied by their cover), so that dark ink has enough steps in 8 bits. */
const FS = `in vec3 vP,vN;in vec4 vA,vB;out vec4 o;uniform int uN;uniform vec4 uC[${MOST}],uI[${MOST}];uniform vec3 uU[${MOST}],uV[${MOST}];uniform sampler2DArray tPic;
void main(){vec3 n=normalize(vN);float m=max(length(dFdx(vP)),length(dFdy(vP)));o=vec4(0);
 for(int i=0;i<uN;i++){if((i<4?vA[i]:vB[i-4])<.5)continue; /* skin that does not belong to it, see reach() */ vec3 d=vP-uC[i].xyz,U=uU[i],V=uV[i],N=cross(U,V);float S=uC[i].w,c=dot(n,N);if(c<-.35)continue;vec2 t=vec2(dot(d,U),dot(d,V)),a=vec2(dot(n,U),dot(n,V));float s=length(a),k=0.,w=acos(clamp(c,-1.,1.));
  if(s>1e-3){a/=s;k=dot(t,a);}if(abs(dot(d,N)+k*tan(w*.5))>max(.012,S*.3))continue; /* another limb that happens to lie behind */
  if(w>.05)t+=a*k*(w/max(sin(w),.05)-1.);vec2 q=t/S+.5;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)continue; /* the way along the skin instead of the straight one */
  vec4 p=textureLod(tPic,vec3(q.x,1.-q.y,float(i)),max(0.,log2(${PIC}.*m/S)));p.rgb*=p.rgb;float own=step(uI[i].r,-.5);p.rgb=mix(uI[i].rgb*p.a,p.rgb,own);p*=uI[i].w;o=p+o*(1.-p.a);}
 o.rgb=sqrt(o.rgb);}`;
const lin = h => [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
const V3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit: a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); } };

export function createInk(engine) {
  const gl = engine.gl, H = engine.human; let prog, rt, pics, vao, eb, buf, P, tris, links, shaped = -1, was = '', wasInks = '', turn = 0, loading = false; const seen = [];
  const self = { tex: null, list: [], inks: new Map(), get busy() { return loading; } };
  const params = () => engine.params.skin;
  /** One layer per tattoo: line drawings as cover only, pictures with their colours. */
  async function layer(i, d) {
    const c = document.createElement('canvas'); c.width = c.height = PIC; const g = c.getContext('2d', { willReadFrequently: true }), D = Object.hasOwn(DESIGNS, d) && DESIGNS[d];
    if (D) { g.scale(PIC / 100, PIC / 100); g.lineWidth = D.w; g.lineJoin = g.lineCap = 'round'; if (D.fill) g.fill(new Path2D(D.fill)); if (D.line && D.w) g.stroke(new Path2D(D.line)); } else { const im = new Image(); im.src = self.inks.get(d); await im.decode(); const k = PIC / Math.max(im.width, im.height, 1); g.drawImage(im, (PIC - im.width * k) / 2, (PIC - im.height * k) / 2, im.width * k, im.height * k); }
    const a = g.getImageData(0, 0, PIC, PIC).data, o = new Uint8Array(a.length); for (let k = 0; k < a.length; k += 4) { const q = a[k + 3] / 255; o[k + 3] = a[k + 3]; if (q && !D) for (let j = 0; j < 3; j++) o[k + j] = Math.round(255 * Math.sqrt(LIN[a[k + j]] * q)); } return () => {
      if (!pics) { const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.log2(PIC), gl.RGBA8, PIC, PIC, MOST); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v); pics = { tex, target: gl.TEXTURE_2D_ARRAY }; }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, pics.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, PIC, PIC, 1, gl.RGBA, gl.UNSIGNED_BYTE, o); };
  }
  /** Where the skin lies in the rest pose now, with smooth normals. */
  function shape() {
    if (shaped === H.shapeVersion) return; shaped = H.shapeVersion; const a = H.a, G = a.rGeo, nR = G.length, R = H.rest; if (!tris) { const h = a.idx_skinHead, b = a.idx_skinBody; tris = new Uint32Array(h.length + b.length); tris.set(h); tris.set(b, h.length); P = { N: new Float32Array(H.nBody * 3), V: new Float32Array(nR * 16) }; const top = new Uint8Array(nR); for (const i of h) top[i] = 1; for (let i = 0; i < nR; i++) { P.V[i * 16 + 6] = top[i] ? a.rUV[i * 2] * .5 : a.rUV[i * 2]; P.V[i * 16 + 7] = top[i] ? a.rUV[i * 2 + 1] * .5 + .5 : a.rUV[i * 2 + 1]; } }
    const { N, V } = P; N.fill(0); for (let i = 0; i < tris.length; i += 3) { const p = G[tris[i]] * 3, q = G[tris[i + 1]] * 3, r = G[tris[i + 2]] * 3, x = R[q] - R[p], y = R[q + 1] - R[p + 1], z = R[q + 2] - R[p + 2], u = R[r] - R[p], v = R[r + 1] - R[p + 1], w = R[r + 2] - R[p + 2], nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u; for (const k of [p, q, r]) { N[k] += nx; N[k + 1] += ny; N[k + 2] += nz; } }
    for (let i = 0; i < nR; i++) { const g = G[i] * 3; if (G[i] >= H.nBody) continue; const l = Math.hypot(N[g], N[g + 1], N[g + 2]) || 1; for (let k = 0; k < 3; k++) { V[i * 16 + k] = R[g + k]; V[i * 16 + 3 + k] = N[g + k] / l; } }
  }
  /** Middle, right, up and outward directions of a tattoo in the rest pose. */
  function frame(t) {
    shape(); const R = H.rest, w = [1 - t.u - t.v, t.u, t.v], mix = A => [0, 1, 2].map(k => t.a.reduce((s, g, i) => s + w[i] * A[g * 3 + k], 0)), C = mix(R), unit = g => V3.unit([...P.N.subarray(g * 3, g * 3 + 3)]), un = t.a.map(unit), N = V3.unit([0, 1, 2].map(k => un.reduce((s, x, i) => s + w[i] * x[k], 0)));
    const U0 = V3.unit(V3.cross(Math.abs(N[1]) > .95 ? [0, 0, -1] : [0, 1, 0], N)), V0 = V3.cross(N, U0), a = t.r * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return { C, N, U: U0.map((x, k) => x * c - V0[k] * s), V: V0.map((x, k) => x * c + U0[k] * s) };
  }
  /** Neighbours of every skin vertex, once: start of each list, then the lists. Head and body are separate pieces that meet in the same places. */
  function web() {
    if (links) return links; const G = H.a.rGeo, T0 = H.template, same = new Map(), one = new Uint32Array(H.nBody), E = new Set(); for (const t of tris) { const g = G[t], k = [0, 1, 2].map(c => Math.round(T0[g * 3 + c] * 2e4)).join(); if (!same.has(k)) same.set(k, g); one[g] = same.get(k); }
    for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) { const p = one[G[tris[i + k]]], q = one[G[tris[i + (k + 1) % 3]]]; if (p !== q) { E.add(p * 65536 + q); E.add(q * 65536 + p); } } const at = new Uint32Array(H.nBody + 1), to = new Uint32Array(E.size); for (const e of E) at[Math.floor(e / 65536) + 1]++; for (let i = 0; i < H.nBody; i++) at[i + 1] += at[i]; const n = at.slice(); for (const e of E) to[n[Math.floor(e / 65536)]++] = e % 65536;
    return links = { one, at, to };
  }
  /** The skin a tattoo can lie on: what can be reached from its middle along the skin. An arm that hangs beside the waist is near, but a long way round. */
  function reach(t, C) {
    const { one, at, to } = web(), R = H.rest, far = t.s * .95 + .03, D = new Map(), gap = (a, x, y, z) => Math.hypot(R[a * 3] - x, R[a * 3 + 1] - y, R[a * 3 + 2] - z); let now = []; for (const v of t.a) { const g = one[v]; D.set(g, gap(g, ...C)); now.push(g); }
    while (now.length) { const next = new Set(); for (const g of now) { const d = D.get(g); for (let k = at[g]; k < at[g + 1]; k++) { const q = to[k], e = d + gap(q, R[g * 3], R[g * 3 + 1], R[g * 3 + 2]); if (e < far && e < (D.get(q) ?? 9) - 1e-6) { D.set(q, e); next.add(q); } } } now = [...next]; } return D;
  }
  function paint() {
    const L = self.list; engine.reset = true; if (!L.length) { freeTarget(gl, rt); rt = self.tex = null; return; }
    if (!prog) { prog = new Program(gl, 'tattoo', VS, FS); vao = gl.createVertexArray(); buf = gl.createBuffer(); eb = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); [[3, 0], [3, 12], [2, 24], [4, 32], [4, 48]].forEach(([k, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, gl.FLOAT, false, 64, o); }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bindVertexArray(null); }
    const F = L.map(frame), G = H.a.rGeo, { one } = web(), D = L.map((t, k) => reach(t, F[k].C)), near = []; for (let i = 0; i < G.length; i++) for (let k = 0; k < MOST; k++) P.V[i * 16 + 8 + k] = G[i] < H.nBody && D[k]?.has(one[G[i]]) ? 1 : 0; for (let i = 0; i < tris.length; i += 3) { const g = [0, 1, 2].map(k => one[G[tris[i + k]]]); if (D.some(d => g.some(v => d.has(v)))) near.push(tris[i], tris[i + 1], tris[i + 2]); } // only the skin around them is painted
    const small = (navigator.deviceMemory || 8) <= 4 || matchMedia('(pointer: coarse)').matches, size = small ? 2048 : 4096; rt ||= target(gl, size, size, ['RGBA8']); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, P.V, gl.DYNAMIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(near), gl.DYNAMIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.viewport(0, 0, size, size); for (const c of [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND, gl.SCISSOR_TEST]) gl.disable(c); gl.colorMask(true, true, true, true); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); const all = f => Float32Array.from(L.flatMap(f));
    prog.use({ tPic: pics, uN: L.length }); for (const [k, f] of [['uC', (t, i) => [...F[i].C, t.s]], ['uU', (t, i) => F[i].U], ['uV', (t, i) => F[i].V], ['uI', t => [...(t.c ? lin(t.c) : [-1, -1, -1]), t.o]]]) prog.set({ [k]: all(f) });
    for (const r of [3, 1.5, 0]) for (let k = 0; k < (r ? 8 : 1); k++) { prog.set({ uOff: [Math.cos(k * T / 8) * r / size, Math.sin(k * T / 8) * r / size] }); gl.drawElements(gl.TRIANGLES, near.length, gl.UNSIGNED_INT, 0); } // a little over the edges of every piece first, or its seams would show
    gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); sampling(gl, rt.tex[0], { filter: 'mip', aniso: 8 }); self.tex = rt.tex[0];
  }
  let done = -1;
  /** Every frame: paints again when the settings, the person or the build have changed. */
  self.update = () => {
    const s = params(), a = typeof s.tattoos === 'string' ? s.tattoos : '', b = typeof s.inks === 'string' ? s.inks : ''; if (H.dirtyShape) return;
    if (a !== was || b !== wasInks) {
      if (b !== wasInks) { self.inks = readInks(b); wasInks = b; } was = a; const L = read(a, H.nBody, self.inks), mine = ++turn, need = L.map((t, i) => seen[i] === (Object.hasOwn(DESIGNS, t.d) ? t.d : self.inks.get(t.d)) ? null : [i, t.d]).filter(Boolean); if (!need.length) { loading = false; self.list = L; done = -1; }
      else { loading = true; Promise.all(need.map(([i, d]) => layer(i, d).then(f => [i, d, f]))).then(X => { if (mine !== turn) return; for (const [i, d, f] of X) { f(); seen[i] = Object.hasOwn(DESIGNS, d) ? d : self.inks.get(d); } gl.generateMipmap(gl.TEXTURE_2D_ARRAY); self.list = L; done = -1; }).catch(e => { console.warn('tattoo: ' + (e?.message || e)); }).finally(() => { if (mine === turn) loading = false; }); return; }
    }
    if (!loading && done !== H.shapeVersion && (self.list.length || self.tex)) { done = H.shapeVersion; paint(); }
  };
  self.frame = frame;
  return self;
}
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
