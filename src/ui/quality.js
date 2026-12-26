// Frame-rate meter and automatic quality. Levels trade resolution, hair samples and shadow size; on a screen that is as sharp as it gets, a chip with time to spare draws twice the hair strands (`rich`). Changes are spaced out and remembered so the picture does not flicker between two levels.
import { clamp } from './dom.js';
// px is relative to CSS pixels, so a dense phone screen and a laptop get comparable work per level
const LEVELS = [{ px: .55, hair: 2, sh: 1024 }, { px: .7, hair: 2, sh: 1024 }, { px: .85, hair: 4, sh: 1024 }, { px: 1, hair: 4, sh: 1024 }, { px: 1.25, hair: 4, sh: 1024 }, { px: 1.5, hair: 4, sh: 2048 }, { px: 2, hair: 4, sh: 2048 }];
const FIXED = { low: 1, medium: 3, high: 5 };
const FRAME = 1000 / 60, SLOW = 21, FULL = 12.5, FREE = 11; // ms: one frame at 60 a second; longer ones are too slow; what the graphics chip may take of it; when it takes less, late frames are not its fault
const RICH = 1.5, SPARE = 10;                    // twice the strands take at most this many times as long (long hair on a software renderer); they are only drawn where the estimate stays below this many ms
const AGAIN = 240000;                            // ms until a level that was too much is tried once more, twice as long after every try in vain
export class Quality {
  constructor(engine, fixedScale) {
    this.e = engine; this.fixed = fixedScale; this.mode = 'auto'; this.level = 3; this.area = 0; this.d = []; this.g = []; this.wait = 0; this.fps = 0; this.last = 0; const gl = engine.gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.q = []; this.c = []; this.calm = 0; this.full = Infinity; this.known = 0; this.forget();
  }
  dpr() { return clamp(globalThis.devicePixelRatio || 1, 1, 3); }
  /** Backing-store pixels per CSS pixel: the most any level needs. */
  density() { if (this.fixed) return 1; const top = this.mode === 'auto' ? 2 : LEVELS[FIXED[this.mode]].px; return Math.min(this.dpr(), Math.max(1, top)); }
  /** How many pixels a level draws in this window; the step above the highest, with more strands, counted as pixels. */
  pixels(l) { const top = this.top; return l > top ? this.pixels(top) * RICH : Math.min(LEVELS[l].px, this.density()) ** 2 * this.area; }
  /** The first level that is as sharp as this screen. */
  get top() { const l = LEVELS.findIndex(L => L.px > this.density() - .01); return l < 0 ? LEVELS.length - 1 : l; }
  /** The highest level that draws no more than about `n` pixels. */
  near(n) { let l = this.pixels(1) > Math.min(n * 1.8, this.full) ? 0 : 1; while (l < this.top && this.pixels(l + 1) < Math.min(n * 1.03, this.full)) l++; return l; }
  /** First guess for auto, whatever the window; measuring corrects it within seconds. `known` is how many pixels this device managed on the last visit. Without that: phones and tablets have the weaker chips, and starting low is seen less than starting slow. */
  guess() { return this.near(this.known >= 1e5 && this.known <= 2e7 ? this.known : globalThis.matchMedia?.('(pointer: coarse)').matches ? .5e6 : .9e6); }
  set(mode) { this.mode = ['low', 'medium', 'high'].includes(mode) ? mode : 'auto'; this.forget(); this.rich = this.mode === 'high'; this.apply(this.mode === 'auto' ? this.guess() : FIXED[this.mode]); }
  /** The layout says how large the picture is, in CSS pixels, and gets the backing pixels per CSS pixel. Only now can auto guess. After a move to another screen, or a zoom, it goes on with about as many pixels as before. */
  fit(w, h) {
    const n = this.area * (this.e.params.scale * this.dens) ** 2, d = this.density(); this.area = w * h;
    if (!n || d !== this.dens) { this.forget(); this.rich = this.mode === 'high'; this.apply(this.mode !== 'auto' ? FIXED[this.mode] : n ? this.near(n) : this.guess()); } return d;
  }
  /** What has been learned about this device: `over` = so many pixels were too much; `held` = frames come this far apart (ms) however few pixels there are; `doubt` = how often frames got late although the timer said that all was well. */
  forget() { this.over = Infinity; this.held = this.since = this.doubt = this.off = 0; this.pause = AGAIN / 2; this.rose = false; this.climb = this.test = null; }
  apply(l) {
    this.level = clamp(l, 0, LEVELS.length - 1); const L = LEVELS[this.level], P = this.e.params, dens = this.dens = this.density(); P.scale = this.fixed || clamp(L.px / dens, .3, 1); const hair = this.fixed ? 2 : L.hair, sh = this.fixed ? 512 : L.sh; if (P.hairSamples !== hair) P.hairSamples = hair; if (P.shadowSize !== sh) P.shadowSize = sh; P.strands = this.rich && !this.fixed ? 2 : 1; this.wait = 45; this.d.length = this.g.length = this.c.length = this.calm = 0;
  }
  /** The graphics memory was not enough for this level: one down, and never up again. False if there is none. */
  less() { if (this.fixed || !this.level) return false; this.full = Math.min(this.full, this.pixels(this.level)); this.rich = false; this.apply(this.level - 1); return true; }
  begin() { if (!this.ext || this.fixed) return; this.collect(); if (this.q.length > 4) return; const gl = this.e.gl, q = gl.createQuery(); gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.open = q; }
  end() { if (!this.open) return; const gl = this.e.gl; gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.q.push(this.open); this.open = null; }
  /** Reads the timings that have arrived; also when several are late, or measuring would stop for good. */
  collect() { const gl = this.e.gl; while (this.q.length && gl.getQueryParameter(this.q[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.q.shift(), bad = gl.getParameter(this.ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(q, gl.QUERY_RESULT); gl.deleteQuery(q); if (!bad && ns > 0) { this.g.push(ns / 1e6); if (this.g.length > 60) this.g.shift(); } } }
  gap() { this.last = 0; }                     // after a pause: do not count the pause as a slow frame
  /** Moving cloth only costs time while it moves. These frames are measured apart: when they are clearly slower than the calm ones, the cloth gets less work and is switched off in the end, rather than the whole picture losing sharpness for a moment.
   *  Returns true if this frame says nothing about the rest. */
  cloth(dt, med) {
    const C = this.e.human.cloth; if (!C?.awake) { this.c.length = 0; return false; } if (this.wait || !this.calm && (this.mode === 'auto' && !this.fixed && this.level > 0)) return false; this.c.push(dt); if (this.c.length < 8 || this.c.length < 45 && this.c.reduce((a, b) => a + b, 0) < 1500) return true;
    const f = med(this.c); this.c.length = 0; if (f > Math.max(SLOW, this.held * 1.26, this.calm * 1.2)) C.ease(); return true;
  }
  /** Call once per shown frame with the time stamp of requestAnimationFrame. */
  tick(now) {
    const dt = this.last ? now - this.last : 0, med = a => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 2, m = s.slice(k, s.length - k); return m.reduce((x, y) => x + y, 0) / (m.length || 1); }; // mean of the middle half: single hitches do not count
    const long = dt > 2500, once = long && !this.long; this.last = now; this.long = long; if (!dt || once) return; /* one long gap is a pause, several in a row are a computer without a graphics chip */ const apart = this.cloth(dt, med); if (apart) { this.fps += (1000 / dt - this.fps) * .05; return; } this.d.push(dt); if (this.d.length > 90) this.d.shift(); if (this.wait > 0) { this.wait = Math.max(0, this.wait - clamp(dt / FRAME, 1, dt > 1000 ? 23 : 12)); /* three quarters of a second, at least four frames, or two very slow ones */ if (this.wait === 0) this.d.length = this.g.length = 0; }
    if (this.d.length > 6) { this.fps = 1000 / med(this.d); if (!this.wait && this.d.length > 20 && !this.e.human.cloth?.awake) this.calm = 1000 / this.fps; }
    if (this.fixed || this.wait || this.mode !== 'auto' && !this.rich) return; const all = this.d.reduce((a, b) => a + b, 0), g = this.g.length > 7 ? med(this.g) : 0; if (this.d.length >= (all > 8000 ? 3 : g ? all > 1200 ? 8 : 30 : all > 2500 ? 8 : 60)) this.choose(now, med(this.d), g);
  }
  /** Stay, or go to another level, when frames come f ms apart and the graphics chip needs g ms for one (0 = the browser does not tell). */
  choose(now, f, g) {
    if (this.mode !== 'auto') { if (f > SLOW && !(g < 11 && g)) { this.rich = false; this.apply(this.level); } return this.d.splice(0, this.d.length >> 1); } // "High" keeps its pixels and only does without the extra strands
    if (this.doubt > 1) g = 0; const top = this.top, l = this.rich ? top + 1 : this.level, px = this.pixels(l), { climb, test } = this, age = now - this.since, miss = this.d.filter(x => x > FRAME * 1.4).length / this.d.length, go = (to, how) => { this.climb = this.test = null; Object.assign(this, how); this.rich = to > top; this.apply(Math.min(to, top)); }, vain = () => { this.since = now; this.pause = Math.min(this.pause * 2, AGAIN * 8); this.rose = false; }, down = low => { let to = l - 1; while (to > low && g * this.pixels(to) / px > FULL) to--; return to; };
    const less = f < this.held * .8; this.off = less && f > SLOW ? this.off + 1 : 0; if (age > this.pause) { this.over = Infinity; this.held = 0; this.since = now; } else if (this.off > 1 || less && age > AGAIN) this.held = 0; // what held the frames back has gone, or is something else now; somebody who speaks may do so again soon
    if (this.who !== this.e.people?.current) { this.who = this.e.people?.current; this.pause = Math.min(this.pause, AGAIN); } // somebody else may be less work
    if (climb) {
      const { back } = climb; if (f > Math.max(18.5, climb.f * 1.12) || miss > climb.miss + .15 || g > FRAME && f < SLOW) { this.over = back ? this.pixels(back.low) : px; if (back) this.since = now; else { vain(); if (g && g < FREE) this.doubt++; } return go(g > FREE ? down(climb.level) : climb.level); } // the last step up was too much
      if (back) Object.assign(this, { held: back.f, over: back.over, since: now, pause: AGAIN }); // as sharp as before and in time again: it was something else, and for a while more of that changes nothing
    }
    // Frames wait for the screen, so a little less work often changes nothing: only when even the lowest level brings nothing is it something else that holds them back (battery saver, a slow processor). Then the pixels come back.
    // If the lowest level does help, the old one is tried again: somebody speaking may just have finished, and that must not cost sharpness every time.
    if (test && (!g || g > FREE) && f > test.f * .94 && miss > test.miss * .6) { if (l) return go(0, { test: { ...test, low: l } }); this.over = test.over; this.held = f; vain(); return go(test.level); }
    if (test?.low) return go(test.level, { climb: { level: test.low - 1, f, miss, back: test } });
    if ((f > Math.max(SLOW, this.held * 1.26) || miss > .2 && !this.held) && l && (!g || g > FREE)) { const { over } = this; this.over = px; if (this.rose) vain(); /* what worked for a while: a chip that gets hot, a closer view */ else { this.since = now; this.pause = Math.max(this.pause, AGAIN); } return go(g ? down(0) : Math.max(0, l - (f > 40 ? 2 : 1)), { test: { level: l, f, miss, over } }); }
    if (!g && f > FRAME * 1.05 && f < SLOW) { const s = this.d.slice().sort((a, b) => a - b), k = s.length >> 2; if (s[s.length - 1 - k] - s[k] < f * .08) this.held = f; } // so even: a screen with 50 pictures a second
    // Up as far as the timer promises, and one level more as long as every frame is in time: graphics chips slow down when there is little to do, so the timer alone would keep the picture less sharp than it could be.
    this.climb = this.test = null; let to = l; const late = f > SLOW, most = Math.min(this.over * .97, this.full, this.held > SLOW ? 1.8e6 : Infinity);
    while (to < top + (g ? 1 : 0) && this.pixels(to + 1) < most && (g && g * this.pixels(to + 1) / px < (late || to === top ? SPARE : FULL) || to === l && to < top && f < Math.max(FRAME, this.held) * 1.056)) to++; if (to > l) { this.rose = true; go(to, { climb: { level: l, f, miss } }); }
    else { this.known = Math.round(this.pixels(Math.min(l, top))); if (!this.e.human.cloth?.awake) this.calm = f; this.d.splice(0, this.d.length >> 1); } // look again soon, the older half forgotten
  }
}
