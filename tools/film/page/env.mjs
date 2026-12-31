// A page without a browser: canvas, pictures, WebGL 2 (headless-gl) and workers (own processes) for the app's own code.
import { register, createRequire } from 'module'; import { fork, execFileSync } from 'child_process'; import vm from 'vm'; import { fileURLToPath } from 'url';
register(new URL('./hooks.mjs', import.meta.url).href);
const require = createRequire(import.meta.url), G = globalThis, C = require('@napi-rs/canvas'), sharp = require('sharp'), HERE = fileURLToPath(new URL('.', import.meta.url)), proc = process;
let GL = null; const gl = () => { if (!GL) { GL = require('gl'); for (const k of Object.keys(GL)) if (/^WebGL/.test(k)) G[k] = GL[k]; } return GL; };
G.__base = proc.env.PAGE_URL || 'http://localhost/'; G.__proc = proc;
const def = (k, v) => Object.defineProperty(G, k, { value: v, writable: true, configurable: true });
def('self', G); def('window', G); def('location', new URL(G.__base)); def('ImageData', C.ImageData);
def('requestAnimationFrame', f => setTimeout(() => f(performance.now()), 4)); def('matchMedia', () => ({ matches: false, addEventListener() {} }));
def('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140', hardwareConcurrency: 4, deviceMemory: 8, languages: ['en'], language: 'en' });
const rawFetch = G.fetch, realFetch = async (u, o) => { for (let k = 0; ; k++) try { return await rawFetch(u, o); } catch (e) { if (k >= 4 || !/^http:\/\/localhost/.test(String(u?.url || u))) throw e; await new Promise(r => setTimeout(r, 150 * (k + 1))); } }; def('fetch', (u, o) => realFetch(typeof u === 'string' && !/^\w+:/.test(u) ? new URL(u, G.__base).href : u, o));
class Bitmap { constructor(w, h, data) { this.width = w; this.height = h; this.data = data; } close() { this.data = null; } }
def('ImageBitmap', Bitmap);
/** Pixels -> a canvas that skia can draw from. */
const skia = im => { if (im instanceof OffscreenCanvas) return im._2d(); if (typeof im?.getContext === 'function') return im; if (im instanceof Bitmap || im?.data && im.width) { const c = C.createCanvas(im.width, im.height); c.getContext('2d').putImageData(new C.ImageData(new Uint8ClampedArray(im.data.buffer, im.data.byteOffset, im.data.byteLength), im.width, im.height), 0, 0); return c; } return im; };
def('createImageBitmap', async (src, a, b, w, h, o) => {
  if (typeof a === 'object') { o = a; a = undefined; } let im;
  if (src instanceof Blob) { const s = sharp(Buffer.from(await src.arrayBuffer()), { limitInputPixels: false }); if (o?.imageOrientation !== 'none') s.rotate(); const { data, info } = await s.toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true }); im = new Bitmap(info.width, info.height, new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)); }
  else { const c = src instanceof OffscreenCanvas ? src.getContext('2d').getImageData(0, 0, src.width, src.height) : src; im = new Bitmap(c.width, c.height, new Uint8ClampedArray(c.data)); }
  if (a !== undefined || o?.resizeWidth) { const W = o?.resizeWidth || w || im.width, H = o?.resizeHeight || h || im.height, c = C.createCanvas(W, H), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (a !== undefined) g.drawImage(skia(im), a, b, w, h, 0, 0, W, H); else g.drawImage(skia(im), 0, 0, W, H); im = new Bitmap(W, H, g.getImageData(0, 0, W, H).data); }
  return im;
});
class OffscreenCanvas extends EventTarget {
  constructor(w, h) { super(); this._w = Math.trunc(w); this._h = Math.trunc(h); this.style = {}; }
  get width() { return this._w; } set width(v) { this._w = Math.trunc(v); this._size(); } get height() { return this._h; } set height(v) { this._h = Math.trunc(v); this._size(); }
  _size() { if (this._c) { this._c.width = Math.max(1, this._w); this._c.height = Math.max(1, this._h); } if (this._g) { this._gc.width = this._w; this._gc.height = this._h; } }
  _2d() { return this._c ||= C.createCanvas(Math.max(1, this._w), Math.max(1, this._h)); }
  getContext(k, a) {
    if (k === '2d') { if (this._g) return null; if (this._x) return this._x; const x = this._2d().getContext('2d', a), draw = x.drawImage.bind(x); x.drawImage = (im, ...r) => draw(skia(im), ...r); return this._x = x; }
    if (this._c) return null; if (this._g) return k === this._k ? this._g : null; if (k !== 'webgl2' && k !== 'webgl') return null;
    const g = gl().createCanvas(this._w, this._h, { backend: 'swiftshader' }); g.addEventListener('webglcontextcreationerror', e => console.error(e.statusMessage)); const x = g.getContext(k, a); if (!x) return null; this._gc = g; this._k = k; this._g = x; x.canvas = this; return x;
  }
  toBlob(f, type, quality) { this.convertToBlob({ type, quality }).then(f, () => f(null)); }
  async convertToBlob({ type = 'image/png', quality = .92 } = {}) { let d; if (this._g) { const g = this._g, w = this._w, h = this._h, p = new Uint8Array(w * h * 4), o = new Uint8ClampedArray(w * h * 4); g.bindFramebuffer(g.FRAMEBUFFER, null); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, p); for (let y = 0; y < h; y++) o.set(p.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); d = o; } else d = this._2d().getContext('2d').getImageData(0, 0, this._w, this._h).data;
    const s = sharp(Buffer.from(d.buffer, d.byteOffset, d.byteLength), { raw: { width: this._w, height: this._h, channels: 4 } }); return new Blob([await (type === 'image/jpeg' ? s.flatten({ background: '#000' }).jpeg({ quality: Math.round(quality * 100) }) : type === 'image/webp' ? s.webp({ quality: Math.round(quality * 100) }) : s.png()).toBuffer()], { type }); }
}
def('Path2D', C.Path2D); def('OffscreenCanvas', OffscreenCanvas); def('HTMLCanvasElement', OffscreenCanvas);
class Img { } def('Image', Img); def('HTMLImageElement', Img); def('HTMLVideoElement', class { }); def('VideoFrame', class { });
gl();
const code = u => { const t = execFileSync('curl', ['-sf', '--noproxy', 'localhost', new URL(u, G.__base).href], { maxBuffer: 1 << 28, encoding: 'utf8' }); return t; };
def('importScripts', (...L) => { for (const u of L) vm.runInThisContext('(function(process,require,module,exports){' + 0 + '});') && vm.runInThisContext(code(String(u)).replaceAll('typeof process', 'typeof __noProcess'), { filename: String(u) }); });
const el = () => new OffscreenCanvas(300, 150); def('document', { baseURI: G.__base, hidden: false, createElement: t => t === 'canvas' ? el() : new EventTarget(), getElementById: () => G.__canvas ||= new OffscreenCanvas(256, 256), addEventListener() {}, removeEventListener() {}, body: { appendChild() {} } });
// ---- workers: a process each, because the drawing library works in one thread per process ----
class WorkerGlobalScope { static [Symbol.hasInstance](x) { return x === G && !!proc.env.WORKER_URL; } } if (proc.env.WORKER_URL) def('WorkerGlobalScope', WorkerGlobalScope);
const kids = new Set();
class Worker extends EventTarget {
  constructor(u, o = {}) { super(); const url = new URL(u, G.__base).href; if (!url.startsWith('http://localhost')) throw new Error('only local workers'); this.p = fork(HERE + 'worker.mjs', [], { serialization: 'advanced', execArgv: proc.execArgv, env: { ...proc.env, WORKER_URL: url, WORKER_CLASSIC: o.type === 'module' ? '' : '1', PAGE_URL: url }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }); kids.add(this.p);
    this.p.on('message', m => { if (m.__error) { const e = Object.assign(new Event('error'), { message: m.__error }); this.onerror?.(e); return this.dispatchEvent(e); } const e = new MessageEvent('message', { data: m.d }); this.onmessage?.(e); this.dispatchEvent(e); });
    this.p.on('exit', (c, s) => { kids.delete(this.p); if (!this.done) this.onerror?.(Object.assign(new Event('error'), { message: `worker ended (${c ?? s})` })); }); }
  postMessage(d) { this.p.send({ d }); } terminate() { this.done = true; this.p.kill('SIGKILL'); }
}
def('Worker', Worker); proc.on('exit', () => { for (const k of kids) k.kill('SIGKILL'); });
