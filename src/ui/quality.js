// Frame-rate meter and automatic quality. Levels trade resolution, hair samples and shadow size; changes are spaced out and remembered so the picture does not flicker between two levels.
import { clamp } from './dom.js';
// scale is relative to CSS pixels, so a dense phone screen and a laptop get comparable work per level; q is params.quality, which sets how many hair strands are drawn
const LEVELS = [{ px: .55, hair: 2, sh: 1024, q: 'low' }, { px: .7, hair: 2, sh: 1024, q: 'low' }, { px: .85, hair: 4, sh: 1024, q: 'medium' }, { px: 1, hair: 4, sh: 1024, q: 'high' }, { px: 1.25, hair: 4, sh: 1024, q: 'high' }, { px: 1.5, hair: 4, sh: 2048, q: 'high' }, { px: 2, hair: 4, sh: 2048, q: 'ultra' }];
const FIXED = { low: 1, medium: 3, high: 5 };
export class Quality {
  constructor(engine, fixedScale) {
    this.e = engine; this.fixed = fixedScale; this.mode = 'auto'; this.level = 3; this.ceil = LEVELS.length - 1; this.ceilT = 0; this.d = []; this.g = []; this.wait = 0; this.fps = 0; this.last = 0; const gl = engine.gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.q = []; this.cost = 0; this.c = []; this.calm = 0;
  }
  dpr() { return clamp(globalThis.devicePixelRatio || 1, 1, 3); }
  /** Backing-store pixels per CSS pixel: the most any level needs. */
  density() { if (this.fixed) return 1; const top = this.mode === 'auto' ? 2 : LEVELS[FIXED[this.mode]].px; return Math.min(this.dpr(), Math.max(1, top)); }
  /** First guess for auto: about .9 million pixels, whatever the window; measuring corrects it within seconds. */
  guess() { const c = this.e.canvas, a = (c.clientWidth || 900) * (c.clientHeight || 700), want = Math.min(this.dpr(), Math.sqrt(.9e6 / a)); let l = 0; while (l < LEVELS.length - 1 && LEVELS[l + 1].px <= want + .01) l++; return Math.max(1, l); }
  set(mode) { this.mode = ['low', 'medium', 'high'].includes(mode) ? mode : 'auto'; this.ceil = LEVELS.length - 1; this.limit = 21; this.drop = null; this.rich = this.mode === 'high'; this.apply(this.mode === 'auto' ? this.guess() : FIXED[this.mode]); }
  apply(l) {
    this.level = clamp(l, 0, LEVELS.length - 1); const L = LEVELS[this.level], P = this.e.params, dens = this.density(); P.scale = this.fixed || clamp(L.px / dens, .3, 1); const hair = this.fixed ? 2 : L.hair, sh = this.fixed ? 512 : L.sh; if (P.hairSamples !== hair) P.hairSamples = hair; if (P.shadowSize !== sh) P.shadowSize = sh; const q = this.fixed ? 'high' : this.rich ? 'ultra' : L.q; if (P.quality !== q) P.quality = q; this.wait = 45; this.d.length = this.g.length = this.c.length = this.calm = 0;
  }
  begin() { if (!this.ext || this.fixed) return; this.collect(); if (this.q.length > 4) return; const gl = this.e.gl, q = gl.createQuery(); gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = q; }
  end() { if (!this.open) return; const gl = this.e.gl; gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.q.push(this.open); this.open = null; }
  /** Reads the timings that have arrived; also when several are late, or measuring would stop for good. */
  collect() { const gl = this.e.gl; while (this.q.length && gl.getQueryParameter(this.q[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.q.shift(), bad = gl.getParameter(this.ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(q, gl.QUERY_RESULT); gl.deleteQuery(q); if (!bad && ns > 0) { this.g.push(ns / 1e6); if (this.g.length > 60) this.g.shift(); } } }
  gap() { this.last = 0; }                     // after a pause: do not count the pause as a slow frame
  /** Moving cloth only costs time while it moves. These frames are measured apart: when they are clearly slower than the calm ones, the cloth gets less work and is switched off in the end, rather than the whole picture losing sharpness for a moment.
   *  Returns true if this frame says nothing about the rest. */
  cloth(dt, med) {
    const C = this.e.human.cloth; if (!C?.awake) { this.c.length = 0; return false; } if (this.wait || !this.calm && (this.mode === 'auto' && !this.fixed && this.level > 0)) return false; this.c.push(dt); if (this.c.length < 8 || this.c.length < 45 && this.c.reduce((a, b) => a + b, 0) < 1500) return true;
    const f = med(this.c); this.c.length = 0; if (f > Math.max(this.limit || 21, this.calm * 1.2)) C.ease(); return true;
  }
  /** Call once per shown frame with the time stamp of requestAnimationFrame. */
  tick(now) {
    const dt = this.last ? now - this.last : 0, med = a => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 2, m = s.slice(k, s.length - k); return m.reduce((x, y) => x + y, 0) / (m.length || 1); }; // mean of the middle half: single hitches do not count
    this.last = now; if (!dt || dt > 2500) return; const apart = this.cloth(dt, med); if (apart) { this.fps += (1000 / dt - this.fps) * .05; return; } this.d.push(dt); if (this.d.length > 90) this.d.shift(); if (this.wait > 0) { this.wait--; if (this.last && dt > 150) this.wait = Math.min(this.wait, 3); if (this.wait === 0) this.d.length = this.g.length = 0; }
    if (this.d.length > 6) { this.fps = 1000 / med(this.d); if (!this.wait && this.d.length > 20 && !this.e.human.cloth?.awake) this.calm = 1000 / this.fps; } if (this.mode !== 'auto' || this.fixed || this.wait || this.d.length < (this.d.reduce((a, b) => a + b, 0) > 2500 ? 8 : 60)) return;
    const f = med(this.d), g = this.g.length > 20 ? med(this.g) : 0, n = LEVELS[this.level + 1], ratio = n ? (n.px / LEVELS[this.level].px) ** 2 : 1; if (now - this.ceilT > 240000) { this.ceil = LEVELS.length - 1; this.limit = 21; }
    // a drop that changed nothing means the frame rate is held down by something else (battery saver, a slow processor): give the pixels back
    if (this.drop && !g && f > this.drop.f * .94) { const l = this.drop.level; this.limit = f * 1.2; this.ceil = l; this.ceilT = now; this.drop = null; this.apply(l); this.changed?.(); return; } this.drop = null;
    if (f > this.limit && this.rich) { this.rich = false; this.noRich = now; this.apply(this.level); }
    else if (f > this.limit && this.level > 0 && (!g || g > 11)) { this.drop = { f, level: this.level }; this.ceil = this.level - 1; this.ceilT = now; this.apply(this.level - (f > 40 ? 2 : 1)); this.changed?.(); }
    else if (n && this.level < this.ceil && n.px <= this.dpr() + .01 && f < 18.5 && (g ? g * ratio < 12.5 : f < 17.6)) { this.apply(this.level + 1); this.changed?.(); }
    else if (!this.rich && g && g < 7 && f < 17.6 && this.level >= 3 && !(now - this.noRich < 240000)) { this.rich = true; this.apply(this.level); } // sharp enough for this screen and time to spare: more strands instead of more pixels
    else this.d.length = Math.min(this.d.length, 30);
  }
}
