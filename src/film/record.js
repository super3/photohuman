// Turns finished pictures and their sound into a video file. Two ways, chosen by what the browser can do:
// Tape   WebCodecs: every picture is encoded as soon as it is drawn and gets its time from its number, so it does not matter how long it took. Gives an MP4.
// Reel   no WebCodecs: the pictures are kept as JPEGs, and at the end they are shown at the right speed to a MediaRecorder. Gives whatever that one makes, mostly WebM.
import { Program, target, freeTarget, fullscreen, FULL_VS } from '../core/gl.js';
import { mp4, remark } from './mp4.js';
import { aac, CONFIG, PRIMING } from './aac.js';
import { RATE } from './sound.js';
/** Lets the page breathe. Not a timer, because browsers slow those down in a tab that is not in front. */
export const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const pause = ms => document.hidden ? breathe() : new Promise(r => setTimeout(r, ms)), RATIO = .17, bits = (w, h, fps) => Math.round(w * h * fps * RATIO); // bits for each pixel: about 10 million a second for full HD
/** The colours in the file: those of the screen, written as brightness and two colour differences the way television in HD does. */
const COLOUR = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false };

/** Takes the picture off the canvas as I420: all of the brightness, then the two colour differences at half size, top row first. The graphics chip does the sums and packs four values into each pixel.
 *  Browsers would convert a canvas by themselves, but not all by the same formula, and a wrong one shows as a shift in skin colour. */
class Planes {
  constructor(gl, w, h) {
    this.gl = gl; this.w = w; this.h = h; this.pic = target(gl, w, h, ['RGBA8']); this.out = target(gl, w / 4, h * 1.5, ['RGBA8']); this.prog = new Program(gl, 'film planes', FULL_VS, `uniform sampler2D tIn;out vec4 o;const ivec2 S=ivec2(${w},${h});
vec3 at(int x,int y){return texelFetch(tIn,ivec2(clamp(x,0,S.x-1),S.y-1-y),0).rgb;} float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 u;for(int i=0;i<4;i++){int x=4*p.x+i;if(p.y<S.y){u[i]=(16.+219.*luma(at(x,p.y)))/255.;continue;}
int r=p.y-S.y,q=S.y/4,v=r/q,m=S.x/2;ivec2 c=2*ivec2(x%m,2*(r%q)+x/m);vec3 a=vec3(0.);for(int k=0;k<2;k++)a+=at(c.x-1,c.y+k)+2.*at(c.x,c.y+k)+at(c.x+1,c.y+k);a/=8.;float y=luma(a);
u[i]=(128.+224.*(v==0?(a.b-y)/1.8556:(a.r-y)/1.5748))/255.;}o=u;}`);
  }
  /** Must run in the same turn as the drawing: the canvas is empty afterwards. */
  read() {
    const { gl, w, h } = this, d = new Uint8Array(w * h * 1.5); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.pic.fb); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    fullscreen(gl, this.prog, this.out, { tIn: this.pic.tex[0] }); gl.pixelStorei(gl.PACK_ALIGNMENT, 1); gl.readPixels(0, 0, w / 4, h * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return d;
  }
  free() { const { gl } = this; freeTarget(gl, this.pic); freeTarget(gl, this.out); gl.deleteProgram(this.prog.p); }
}

/** H.264 opens everywhere; VP9 is for browsers built without it. */
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'vp09.00.40.08'];
class Tape {
  constructor(config) {
    this.config = config; this.frames = []; this.head = null; this.enc = new VideoEncoder({ error: e => { this.error ||= e; }, output: (c, m) => { const data = new Uint8Array(c.byteLength), D = m?.decoderConfig; c.copyTo(data); this.frames.push({ data, key: c.type === 'key', n: Math.round(c.timestamp * config.framerate / 1e6) }); if (D) this.head = { config: D.description && new Uint8Array(ArrayBuffer.isView(D.description) ? D.description.buffer.slice(D.description.byteOffset, D.description.byteOffset + D.description.byteLength) : D.description.slice(0)), colour: D.colorSpace }; } }); this.enc.configure(config);
  }
  put(data, i) { const { width, height, framerate } = this.config, f = new VideoFrame(data, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: Math.round(i * 1e6 / framerate), duration: Math.round(1e6 / framerate), colorSpace: COLOUR }); try { this.enc.encode(f, { keyFrame: i % (2 * framerate) === 0 }); } finally { f.close(); } }
  close() { if (this.enc.state !== 'closed') this.enc.close(); this.planes?.free(); this.planes = null; }
  /** A tape that works, or null. Some browsers promise more than they can do, so each kind has to encode one grey picture first. */
  static async open(gl, w, h, fps) {
    if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return null;
    for (const codec of CODECS) {
      const config = { codec, width: w, height: h, framerate: fps, bitrate: bits(w, h, fps), latencyMode: 'quality', ...(codec[0] === 'a' ? { avc: { format: 'avc' } } : {}) }; let t; try {
        if (!(await VideoEncoder.isConfigSupported(config)).supported) continue; t = new Tape(config); t.put(new Uint8Array(w * h * 1.5).fill(128), 0); await Promise.race([t.enc.flush(), new Promise((_, no) => setTimeout(no, 15000, new Error('no answer')))]); if (t.error) throw t.error; if (!t.frames.length || codec[0] === 'a' && !t.head?.config) throw new Error('no picture came back');
        t.close(); const tape = new Tape(config); tape.planes = new Planes(gl, w, h); return tape;
      } catch (e) { console.info('video encoder', codec, e?.message); t?.close(); }
    } return null;
  }
  async add(i) { this.put(this.planes.read(), i); do await breathe(); while (this.enc.encodeQueueSize > 3 && !this.error && (await pause(4), true)); if (this.error) throw this.error; }
  async finish({ sound, note, onProgress }) {
    onProgress(0); await this.enc.flush(); if (this.error) throw this.error; const { width: w, height: h, framerate: fps, codec } = this.config; await breathe(); const frames = sound && aac(sound); return { ext: 'mp4', vp9: codec[0] === 'v', blob: mp4({ video: { w, h, fps, codec, config: this.head?.config, colour: this.head?.colour?.matrix ? this.head.colour : COLOUR, frames: this.frames }, sound: sound && { frames, config: CONFIG, rate: RATE, priming: PRIMING, length: sound.length }, note }) };
  }
}

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
class Reel {
  constructor(canvas, w, h, fps, type) {
    Object.assign(this, { canvas, w, h, fps, type, frames: [] }); // the sound card is opened now, still close to the click: later some browsers would keep it silent
    try { this.ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)({ sampleRate: RATE }); this.ctx.resume().catch(() => {}); } catch (e) { console.info('film sound:', e.message); }
  }
  static open(canvas, w, h, fps) { const type = typeof MediaRecorder === 'function' && canvas.captureStream && TYPES.find(t => MediaRecorder.isTypeSupported(t)); return type ? new Reel(canvas, w, h, fps, type) : null; }
  async add(i) { const b = await new Promise(r => this.canvas.toBlob(r, 'image/jpeg', .95)); if (!b) throw new Error('memory'); this.frames[i] = b; }
  /** Plays the pictures and the sound to the recorder. This part takes as long as the film lasts and waits while the page is not in view. It cannot be made slower than life, so a computer that is too busy gives a film that drags; `rough` says so. */
  async finish({ sound, seconds, note, onProgress, signal }) {
    const { w, h, fps, frames } = this, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { alpha: false }), n = frames.length, ready = new Map(), stream = c.captureStream(0), track = stream.getVideoTracks()[0]; let ctx = null, src = null, next = 0, shown = -1, drawn = 0;
    const fill = async () => { while (next < n && next < shown + 10) { const i = next++; ready.set(i, null); ready.set(i, await createImageBitmap(frames[i])); } }, show = i => { let k = i; while (k > shown && !ready.get(k)) k--; if (k <= shown) return; g.drawImage(ready.get(k), 0, 0, w, h); for (const [j, b] of ready) if (j <= k && b) { b.close(); ready.delete(j); } shown = k; drawn++; track.requestFrame?.(); };
    if (sound) { ctx = this.ctx; if (!ctx) throw new Error('no sound card'); ctx.resume().catch(() => {}); const d = ctx.createMediaStreamDestination(), b = ctx.createBuffer(1, sound.length, RATE); b.copyToChannel(sound, 0); src = ctx.createBufferSource(); src.buffer = b; src.connect(d); stream.addTrack(d.stream.getAudioTracks()[0]); const from = ctx.currentTime; for (const a = performance.now(); ctx.currentTime < from + .1;) { if (signal.aborted) return null; if (performance.now() - a > 5000) throw new Error('the sound card does not run'); await pause(10); } /* until it really runs */ }
    const rec = new MediaRecorder(stream, { mimeType: this.type, videoBitsPerSecond: bits(w, h, fps), audioBitsPerSecond: 160000 }), parts = []; rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); }; await fill(); let t0 = 0, s0 = 0, off = 0, away = null, bad = null; const now = () => performance.now() / 1000 - off; rec.onerror = e => { bad = e.error || new Error('recorder'); };
    const hide = () => { if (document.hidden && away == null) { away = now(); rec.pause(); ctx?.suspend(); } else if (!document.hidden && away != null) { off += now() - away; away = null; ctx?.resume(); rec.resume(); } }; document.addEventListener('visibilitychange', hide);
    try {
      rec.start(500); t0 = now(); if (src) src.start(s0 = ctx.currentTime + .02); hide(); // at once: some recorders say only seconds later that they have started, though they take everything from here on
      // the pictures follow the clock of the sound card, so where a busy computer lets the sound stop for a moment they wait for it
      for (;;) { if (signal.aborted) return null; if (bad) throw bad; const t = ctx ? ctx.currentTime - s0 - .035 /* that much later than the pictures the sound reaches a recorder */ : (away ?? now()) - t0; if (t >= seconds) break; fill().catch(e => { bad = e; }); show(Math.min(n - 1, Math.max(0, Math.floor(t * fps + .25)))); onProgress(Math.max(0, t / seconds)); await new Promise(r => setTimeout(r, 4)); }
      const long = now() - t0; await new Promise(r => { rec.onstop = r; rec.stop(); }); const blob = new Blob(parts, { type: this.type.split(';')[0] }), webm = /webm/.test(this.type); return { ext: webm ? 'webm' : 'mp4', vp9: /vp0?9/i.test(rec.mimeType), rough: long > seconds * 1.08 + .25 || drawn < n * .85, blob: await (webm ? label(blob, long, note) : remark(blob, note)) };
    } finally { document.removeEventListener('visibilitychange', hide); if (rec.state !== 'inactive') rec.stop(); track.stop(); for (const b of ready.values()) b?.close(); }
  }
  close() { this.frames = []; this.ctx?.close().catch(() => {}); this.ctx = null; }
}
/** Recorders leave out how long a WebM file is, and players then show no length. Adds that, and the note as its title. A file that is not laid out as recorders do it stays as it is. */
export async function label(blob, seconds, note) {
  const b = new Uint8Array(await blob.slice(0, 4096).arrayBuffer()), id = k => { const n = Math.clz32(b[k]) - 23; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[k + i]; return [v, k + n]; }, size = k => { const n = Math.clz32(b[k]) - 23; let v = b[k] & (1 << 8 - n) - 1, all = v === (1 << 8 - n) - 1; for (let i = 1; i < n; i++) { v = v * 256 + b[k + i]; all &&= b[k + i] === 255; } return [all ? null : v, k + n]; };
  let k = 0, t, n; [t, k] = id(k); [n, k] = size(k); if (t !== 0x1a45dfa3) return blob; k += n; [t, k] = id(k); [n, k] = size(k); if (t !== 0x18538067 || n != null) return blob; [t, k] = id(k); const len = k; [n, k] = size(k); if (t !== 0x1549a966 || k + n > b.length) return blob; // header, segment of unknown length, then at once the part with the facts
  const add = [], end = k + n; let has = false; for (let q = k; q < end;) { let l; [t, q] = id(q); [l, q] = size(q); has ||= t === 0x4489; q += l; } if (!has) { const d = new Uint8Array(11); d.set([0x44, 0x89, 0x88]); new DataView(d.buffer).setFloat64(3, seconds * 1000); add.push(d); } const s = new TextEncoder().encode(note || ''); if (s.length && s.length < 127) add.push(Uint8Array.of(0x7b, 0xa9, 0x80 | s.length), s);
  const l = new Uint8Array(8); new DataView(l.buffer).setUint32(4, n + add.reduce((m, a) => m + a.length, 0)); l[0] = 1; return new Blob([b.subarray(0, len), l, b.subarray(k, end), ...add, blob.slice(end)], { type: blob.type });
}
/** The best recorder this browser has for pictures of this size, or null. w must divide by 8 and h by 4. */
export const recorder = async (gl, canvas, w, h, fps) => await Tape.open(gl, w, h, fps) || Reel.open(canvas, w, h, fps);
