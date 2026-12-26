// The instruments of the speed test (?speed): memory on the graphics chip, time per pass there, time per part on the processor. Loaded for that test only; nothing here runs otherwise.
const now = () => performance.now();

/** Counts what the graphics chip is asked to keep, from the calls themselves. Call it as soon as there is a context. Returns { memory(), shaders } (bytes by kind; ms spent waiting for shaders). */
export function watch(gl) {
  const size = Object.fromEntries(Object.entries({ RGBA32F: 16, RGBA32UI: 16, RGBA16F: 8, RG16F: 4, RG8: 2, R16F: 2, R8: 1 }).map(([k, v]) => [gl[k], v])), bytes = f => size[f] ?? 4, held = new Map(), out = { shaders: 0 };
  const hook = (k, f) => { const raw = gl[k].bind(gl); gl[k] = (...a) => { const r = raw(...a); f(a); return r; }; }, bound = { [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D, [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D, [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY, [gl.TEXTURE_CUBE_MAP]: gl.TEXTURE_BINDING_CUBE_MAP, [gl.ARRAY_BUFFER]: gl.ARRAY_BUFFER_BINDING, [gl.ELEMENT_ARRAY_BUFFER]: gl.ELEMENT_ARRAY_BUFFER_BINDING, [gl.UNIFORM_BUFFER]: gl.UNIFORM_BUFFER_BINDING };
  const note = (t, n, kind) => { const x = bound[t] && gl.getParameter(bound[t]); if (x) held.set(x, { n, kind }); }, mips = l => l > 1 ? 4 / 3 : 1;
  hook('texImage2D', ([t, l, f, ...r]) => { if (l) return; const x = r.at(-1), image = r.length === 3; note(t, (image ? x.width * x.height : r[0] * r[1]) * bytes(f), image || x ? 'pictures' : 'layers'); });
  hook('texImage3D', ([t, l, f, w, h, d]) => note(t, w * h * d * bytes(f), 'pictures')); hook('texStorage2D', ([t, l, f, w, h]) => note(t, w * h * bytes(f) * mips(l) * (t === gl.TEXTURE_CUBE_MAP ? 6 : 1), 'pictures')); hook('texStorage3D', ([t, l, f, w, h, d]) => note(t, w * h * d * bytes(f) * mips(l), f === gl.DEPTH_COMPONENT32F ? 'layers' : 'pictures'));
  hook('generateMipmap', ([t]) => { const o = held.get(gl.getParameter(bound[t])); if (o && !o.mips) { o.mips = true; o.n *= 4 / 3; } }); hook('bufferData', ([t, d]) => note(t, typeof d === 'number' ? d : d.byteLength, 'shapes'));
  const rb = (s, f, w, h) => held.set(gl.getParameter(gl.RENDERBUFFER_BINDING), { n: w * h * bytes(f) * Math.max(1, s), kind: 'layers' }); hook('renderbufferStorage', ([, f, w, h]) => rb(1, f, w, h)); hook('renderbufferStorageMultisample', ([, s, f, w, h]) => rb(s, f, w, h));
  for (const k of ['deleteTexture', 'deleteRenderbuffer', 'deleteBuffer']) hook(k, ([x]) => held.delete(x)); const raw = gl.getProgramParameter.bind(gl); gl.getProgramParameter = (...a) => { const t = now(), r = raw(...a); out.shaders += now() - t; return r; };
  out.memory = () => { const m = { layers: gl.canvas.width * gl.canvas.height * 12, pictures: 0, shapes: 0 }; for (const o of held.values()) m[o.kind] += o.n; return m; }; return out; // the canvas itself: three pictures of it are usual
}

/** What the passes are called, by the picture they draw into. Anything a later version adds shows up under its own name. */
const PASS = { pre: 'Depth', g: 'Skin, eyes, clothes', ao: 'Shade in folds', ao2: 'Shade in folds', sss: 'Light in the skin', hms: 'Drawing hair', h0: 'Drawing hair', h1: 'Drawing hair', c: 'Putting it together', coc: 'Lens blur', dof: 'Lens blur', hist: 'Smooth edges', bl: 'Glow and colour' };
function passes(E) {
  const m = new Map([[null, 'Glow and colour']]), put = (t, n) => { for (const x of [t].flat(3)) if (x?.fb) m.set(x.fb, n); }; for (const k in E.rt) put(E.rt[k], PASS[k] || (/room/i.test(k) ? 'Room' : k)); for (const f of E.shadowFB || []) m.set(f, 'Shadows');
  put([E.human.rtPos, E.human.rtNrm], 'Moving the body'); for (const L of Object.values(E.hair?.layers || {})) put(L?.rt, 'Lighting hair'); return m;
}
/** Time on the graphics chip, where the browser tells it. `mode`: 'whole' = one number per picture, 'passes' = one per pass, null = off. */
export class Chip {
  constructor(E) { this.E = E; this.ext = E.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.wait = []; this.mode = null; this.clear(); const gl = E.gl, bind = gl.bindFramebuffer.bind(gl); gl.bindFramebuffer = (t, fb) => { if (this.names && t !== gl.READ_FRAMEBUFFER) this._turn(this.names.get(fb) || 'Other'); bind(t, fb); }; }
  clear() { this.sum = {}; this.n = 0; this.list = []; }
  get on() { return !!this.ext; }
  begin() { if (!this.ext || !this.mode) return; this.collect(); if (this.wait.length > 160) return; this.shot = { left: 0, whole: this.mode === 'whole', ms: 0, by: {} }; if (this.shot.whole) this._open('all'); else this.names = passes(this.E); }
  end() { if (!this.shot) return; this._close(); this.names = this.label = this.shot = null; }
  _turn(n) { if (n === this.label) return; this._close(); this._open(n); }
  _open(n) { const gl = this.E.gl, q = gl.createQuery(); gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.label = n; this.shot.left++; this.now = { q, n, shot: this.shot }; }
  _close() { if (!this.now) return; this.E.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.wait.push(this.now); this.now = null; }
  /** Takes in the timings that have arrived; they come a few pictures late. */
  collect() {
    const gl = this.E.gl; while (this.wait.length && gl.getQueryParameter(this.wait[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const { q, n, shot } = this.wait.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q); if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) shot.bad = true; shot.ms += ms; shot.by[n] = (shot.by[n] || 0) + ms;
      if (--shot.left || shot.bad) continue; if (shot.whole) this.list.push(shot.ms); else { this.n++; for (const k in shot.by) this.sum[k] = (this.sum[k] || 0) + shot.by[k]; }
    }
  }
}

/** Time on the processor per part of the app, by wrapping what runs in every frame. */
export class Parts {
  constructor(E, app) {
    this.sum = {}; this.stack = []; const N = { people: 'People', skin: 'Skin', eyes: 'Eyes', hair: 'Hair', clothes: 'Clothes', acting: 'Acting', glasses: 'Glasses' }, name = m => { const k = Object.keys(E).find(k => E[k] === m); return m === E.eyes?.mouth ? 'Eyes' : N[k] || (k ? k[0].toUpperCase() + k.slice(1) : 'Other'); };
    for (const m of E.modules) this.wrap(m, 'update', name(m)); this.wrap(E.human, 'update', 'Face and body'); for (const m of E.materials) if (m.prepare) this.wrap(m, 'prepare', m.name === 'hair' ? 'Hair' : m.name); this.wrap(E, 'render', 'Drawing calls'); this.wrap(app.rig, 'update', 'Camera'); this.wrap(app.panel, 'sync', 'Panel');
  }
  /** Time inside a wrapped function counts for that function only, not for the one that called it. */
  wrap(o, k, n) {
    const f = o?.[k]; if (typeof f !== 'function') return; const T = this; o[k] = function (...a) { const t = now(); T.stack.push(0); try { return f.apply(this, a); } finally { const d = now() - t, inner = T.stack.pop(); T.sum[n] = (T.sum[n] || 0) + d - inner; if (T.stack.length) T.stack[T.stack.length - 1] += d; } };
  }
}
