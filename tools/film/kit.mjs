// What the app's page code needs in place of a browser page, a clock that follows the frames, and drawing over the picture.
import { createRequire } from 'module'; import fs from 'fs'; import v8 from 'v8'; const require = createRequire(import.meta.url), C = require('@napi-rs/canvas'), sharp = require('sharp'); const G = globalThis;
export { C, sharp, fs, v8 };
const FONTS = [process.env.FILM_FONTS, '/usr/share/fonts/opentype/inter', '/usr/share/fonts/truetype/inter', '/usr/share/fonts/inter', '/Library/Fonts'].filter(Boolean);
for (const [f, n] of [['Inter-Regular', 'I4'], ['Inter-Medium', 'I5'], ['Inter-SemiBold', 'I6'], ['Inter-Bold', 'I7']]) { const p = FONTS.flatMap(d => [`${d}/${f}.otf`, `${d}/${f}.ttf`]).find(p => fs.existsSync(p)); if (!p || !C.GlobalFonts.registerFromPath(p, n)) throw new Error(`The font ${f} is missing. Debian and Ubuntu: apt-get install fonts-inter. Anywhere else: put Inter-Regular, -Medium, -SemiBold and -Bold (.otf or .ttf, https://rsms.me/inter) in a folder and name it in FILM_FONTS.`); }
export class El extends EventTarget {
  constructor(tag) { super(); this.tagName = tag; this.kids = []; this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } }; this.cls = new Set(); this.hidden = false; this.isConnected = true; const s = this.cls; this.classList = { add: (...a) => a.forEach(x => s.add(x)), remove: (...a) => a.forEach(x => s.delete(x)), contains: x => s.has(x), toggle: (x, v) => { (v ?? !s.has(x)) ? s.add(x) : s.delete(x); } }; }
  get className() { return [...this.cls].join(' '); } set className(v) { this.cls.clear(); for (const x of String(v).split(' ')) if (x) this.cls.add(x); }
  append(...a) { this.kids.push(...a); } prepend(...a) { this.kids.unshift(...a); } replaceChildren(...a) { this.kids = a; } replaceWith() {} remove() {} setAttribute(k, v) { this[k] = v; } focus() {} blur() {} querySelector() { return null; } querySelectorAll() { return []; } get offsetWidth() { return 100; } get firstElementChild() { return this.kids[0]; } getContext() { return null; }
}
const ids = {}; export const byId = i => ids[i] ||= new El('div');
export function page(W, H) {
  const d = G.document, mk = d.createElement; d.createElement = t => t === 'canvas' ? mk(t) : new El(t); d.createElementNS = (n, t) => new El(t); d.getElementById = byId; d.documentElement = new El('html'); d.querySelector = () => null; d.activeElement = null;
  G.innerWidth = W; G.innerHeight = H; G.addEventListener ||= () => {}; G.removeEventListener ||= () => {}; G.localStorage = { getItem: () => null, setItem() {} }; G.ResizeObserver = class { observe() {} };
}
/** From now on the time stands still between frames. */
export const clock = { t: 0, on: false, n: 0 }; const real = performance.now.bind(performance); performance.now = () => clock.on ? 1e6 + clock.t * 1000 + (clock.n += 1e-3) : real(); export const wall = real;
export function sprinkle(seed = 7) { let s = seed; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; }; }
/** Runs the frames 0..to-1 at 30 a second. step(f, dt) moves things; draw(canvas, ctx, f) paints over the picture. Frames before `from` are only simulated, in a tiny picture. */
export async function roll(engine, o, { step, draw, total }) {
  const to = Math.min(o.to, total), full = engine.params.scale, { w: W, h: H } = o, c = C.createCanvas(W, H), x = c.getContext('2d'); clock.on = true; let t0 = real(), k = 0;
  for (let f = 0; f < to; f++) {
    clock.t = f / 30; clock.n = 0; const ev = o.every || 1, live = f >= o.from - o.warm && (ev === 1 || f % ev === 0 || f % ev > ev - 6); engine.params.scale = live ? full : .08; await step(f, 1 / 30); engine.render(1 / 30); if (f % 6 === 0) await new Promise(r => setTimeout(r));
    if (f < o.from || f % ev) continue; const im = engine.grab(); x.putImageData(new C.ImageData(im.data, im.width, im.height), 0, 0); await draw?.(c, x, f); const px = x.getImageData(0, 0, W, H).data; await sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: W, height: H, channels: 4 } }).removeAlpha().png({ compressionLevel: 2 }).toFile(`${o.out}/t_${process.pid}.png`); fs.renameSync(`${o.out}/t_${process.pid}.png`, `${o.out}/${String(f).padStart(4, '0')}.png`); if (++k % 5 === 1) console.log(f, Math.round((real() - t0) / k), 'ms');
  } return k;
}
const parts = p => p.split('\n');
/** Text with the page's look: soft shadows, tight letters. */
export function text(x, s, px, py, size, { font = 'I6', gap = 0, line = 1.1, fill = '#fff', alpha = 1, shadows = [], align = 'left' } = {}) { x.save(); x.globalAlpha = alpha; x.font = `${size}px ${font}`; x.textBaseline = 'alphabetic'; x.textAlign = align; try { x.letterSpacing = gap * size + 'px'; } catch {} parts(s).forEach((l, i) => { const y = py + size * (line * (i + .5) + .36); for (const [b, dy, col] of shadows) { x.shadowBlur = b * size; x.shadowOffsetY = dy * size; x.shadowColor = col; x.fillStyle = fill; x.fillText(l, px, y); } x.shadowColor = 'transparent'; x.fillStyle = fill; x.fillText(l, px, y); }); x.restore(); }
