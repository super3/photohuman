// "Render photo": size and quality, progress with time left, then the finished picture with save and copy.
import { h, icon, toast, clamp } from './dom.js';
import { choice } from './widgets.js';
// What is exported here besides createPhoto is shared with film.js.
export { time as timeLeft };
const time = s => s < 55 ? `about ${Math.max(5, Math.round(s / 5) * 5)} seconds left` : s < 90 ? 'about a minute left' : s < 5400 ? `about ${Math.round(s / 60)} minutes left` : `about ${Math.round(s / 3600)} hours left`;
export const downloads = (() => { let p; return () => p ??= globalThis.window?.claude?.use ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(undefined); })(); // undefined = not hosted, null = hosted but refused
export const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
/** 'saved' | 'started' | 'unsure' (a frame may block downloads without telling anybody) | 'declined' | 'failed' */
export async function saveFile(blob, filename) {
  const d = await Promise.race([downloads(), new Promise(r => setTimeout(r, 8000, null))]); if (d) { try { await d.save({ filename, data: blob }); return 'saved'; } catch (e) { return /denied|declin|abort|cancel|user/i.test(`${e?.code || ''} ${e?.name || ''} ${e?.message || ''}`) ? 'declined' : 'failed'; } } if (d === null) return 'failed';
  const u = URL.createObjectURL(blob), a = h('a', { href: u, download: filename }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4); return framed ? 'unsure' : 'started';
}
/** Is somebody made from a photo in the picture, whole or blended in? Their files carry NOTE. */
export const fromPhoto = E => { const P = E.people, local = x => P?.list.find(p => p.id === x?.id)?.local; return !!(P?.current?.local || local(P?.blended)); };
export const NOTE = '3D render made with Photohuman', fileName = (E, w, h, ext) => `photohuman-${(E.people?.current?.name || 'person').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${w}x${h}.${ext}`;
/** Shows a finished file and offers to save it. `way`: how to save it by hand where a button cannot; more(note): further buttons; back: what gets the focus afterwards. */
export function finished({ what, label, note, media, url, blob, name, way, more = () => [], back }) {
  const msg = h('p.note', { role: 'status', 'aria-live': 'polite' }, note), save = h('button.main', { onclick: async () => { save.disabled = true; msg.textContent = 'Saving…'; const r = await saveFile(blob, name); save.disabled = false; msg.textContent = { saved: 'Saved.', started: 'The download has started.', unsure: `If no download appears, ${way}.`, declined: 'Not saved.', failed: `Saving is not available here. ${way[0].toUpperCase()}${way.slice(1)}.` }[r]; } }, `Save ${what}`);
  const d = h('dialog', { className: 'result', 'aria-label': label }, media, h('footer', null, msg, h('div', null, save, more(msg), h('button', { onclick: () => d.close() }, 'Close')))); d.addEventListener('close', () => { d.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); back.focus(); }); document.body.append(d); d.showModal(); save.focus();
}
/** Adds a line of text to a PNG file, right after its header. */
export async function pngNote(blob, text, key = 'Description') {
  const b = new Uint8Array(await blob.arrayBuffer()), t = new TextEncoder().encode(`tEXt${key}\0${text}`), o = new Uint8Array(t.length + 8), v = new DataView(o.buffer); let c = -1; for (const x of t) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); }
  v.setUint32(0, t.length - 4); o.set(t, 4); v.setUint32(t.length + 4, ~c >>> 0); return new Blob([b.subarray(0, 33), o, b.subarray(33)], { type: 'image/png' });
}
export function createPhoto({ engine: E, store: S, rig, app }) {
  const pop = document.getElementById('photo'), btn = document.getElementById('shoot'), o = app.saved.photo ??= { size: 1600, samples: 256, shape: 'screen' }; let ctl = null, open = false;
  const small = () => matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) <= 4, set = (k, v) => { o[k] = v; S.save(); info(); };
  /** Output size in pixels for the present choices. */
  const dims = () => { const V = rig.rect, asp = { screen: V.w / V.h, square: 1, portrait: 4 / 5, wide: 16 / 9 }[o.shape] || V.w / V.h, long = o.size === 'screen' ? Math.max(V.w, V.h) * Math.min(3, devicePixelRatio || 1) : o.size; const w = asp >= 1 ? long : long * asp; return [Math.round(w / 2) * 2, Math.round(w / asp / 2) * 2]; };
  const rows = [choice(S, { label: 'Shape', options: [['screen', 'As shown'], ['portrait', 'Portrait'], ['square', 'Square'], ['wide', 'Wide']].map(([value, label]) => ({ value, label })), get: () => o.shape, set: v => set('shape', v), cols: 2 }), choice(S, { label: 'Long side', options: [['screen', 'Screen'], [1600, '1600'], [2400, '2400'], [3200, '3200']].map(([value, label]) => ({ value, label })), get: () => o.size, set: v => set('size', v), cols: 4 }), choice(S, { label: 'Quality', options: [[96, 'Quick'], [256, 'Fine'], [600, 'Finest']].map(([value, label]) => ({ value, label, hint: `${value} passes` })), get: () => o.samples, set: v => set('samples', v), cols: 3 })];
  const note = h('p.note'), go = h('button.main.wide', { onclick: () => shoot() }, 'Render'), form = h('div', null, rows.map(r => r.el), h('div.go', null, note, go)), st = h('p.pstate', { role: 'status', 'aria-live': 'polite' }), bar = h('div.bar', { role: 'progressbar', 'aria-label': 'Rendering', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')), halt = h('button.wide', { onclick: () => ctl?.abort() }, 'Cancel'), work = h('div', { hidden: true }, st, bar, halt); pop.append(form, work);
  function info() { const [w, h_] = dims(); note.textContent = `${w} × ${h_} pixels.${w * h_ > 6e6 && small() ? ' This may be too large for this device.' : ''} Motion pauses while it renders.`; }
  const show = v => { open = v; pop.hidden = !v; btn.setAttribute('aria-expanded', v); if (v) { info(); for (const r of rows) r.sync(); downloads(); } };
  btn.addEventListener('click', () => { if (!ctl) show(!open); }); addEventListener('pointerdown', e => { if (open && !ctl && !pop.contains(e.target) && !btn.contains(e.target)) show(false); }); addEventListener('keydown', e => { if (e.key === 'Escape' && open) { ctl ? ctl.abort() : show(false); btn.focus(); } });
  async function shoot() {
    go.disabled = true; try { await S.idle(); } finally { go.disabled = false; } if (ctl || !open) return; // never two people in one picture
    const [w, h_] = dims(), P = E.params, keep = { hairSamples: P.hairSamples, shadowSize: P.shadowSize }; ctl = new AbortController(); form.hidden = true; work.hidden = false; st.textContent = 'Starting…'; bar.firstChild.style.transform = 'scaleX(0)'; app.lock(true, w / h_); halt.focus(); const api = E.acting; api?.pause?.(true);
    let im = null, err = null; try {
      P.hairSamples = 2; P.shadowSize = Math.max(P.shadowSize, 2048); // hundreds of passes smooth hair by themselves, so memory goes to resolution instead
      const V = rig.rect; rig.frame({ x: 0, y: 0, w: V.w, h: V.w * h_ / w }, { w: V.w, h: V.w * h_ / w }, rig.now); let t0 = 0, f0 = 0, owed = 0, each = 30, tp = performance.now(); const px = new Float32Array(4), gl = E.gl;
      // Drawing calls return before the graphics chip is done. Reading one pixel waits for it, so at most a few dozen milliseconds of work queue up and Cancel, the bar and the time left stay honest.
      const settle = () => { const R = E.rt?.hist?.[E.hi]; if (++owed * each < 45 || !R?.fb) return; gl.bindFramebuffer(gl.FRAMEBUFFER, R.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px); const n = performance.now(); each = (each + (n - tp) / owed) / 2; tp = n; owed = 0; };
      await new Promise(r => setTimeout(r, 30));
      im = await E.renderPhoto({ width: w, height: h_, samples: o.samples, budgetMs: 0, signal: ctl.signal, onProgress(f) { settle(); const n = performance.now(); if (!t0) { t0 = n; f0 = f; } bar.firstChild.style.transform = `scaleX(${f})`; bar.setAttribute('aria-valuenow', Math.round(f * 100)); const p = Math.round(f * 100), left = (n - t0) / Math.max(1e-6, f - f0) * (1 - f) / 1000; st.textContent = n - t0 > 1500 ? `${p}%, ${time(left)}` : `${p}%`; } });
      if (E.gl.getError() === E.gl.OUT_OF_MEMORY) throw new Error('memory');
    } catch (e) { err = e; console.warn(e); } finally { Object.assign(P, keep); api?.pause?.(false); app.lock(false); form.hidden = false; work.hidden = true; const cancelled = ctl.signal.aborted; ctl = null; if (im || cancelled) show(false); if (!im) (cancelled ? btn : go).focus(); }
    if (err) toast('The picture could not be finished. Try a smaller size.'); else if (im) await result(im);
  }
  async function result(im) {
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0); let blob = await new Promise(r => c.toBlob(r, 'image/png')); if (!blob) return toast('The picture could not be saved. Try a smaller size.'); if (fromPhoto(E)) blob = await pngNote(blob, NOTE); const url = URL.createObjectURL(blob);
    finished({ what: 'picture', label: 'Finished picture', url, blob, name: fileName(E, im.width, im.height, 'png'), back: btn, way: 'press and hold the picture, or right-click it, and choose save', note: `${im.width} × ${im.height}. You can also press and hold the picture, or right-click it, to save it.`, media: h('img', { src: url, alt: `Rendered picture of ${E.people?.current?.name || 'the person'}` }),
      more: msg => h('button', { onclick: async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); msg.textContent = 'Copied. Paste it anywhere.'; } catch { msg.textContent = 'Copying is not allowed here. Press and hold the picture, or right-click it, and choose copy.'; } } }, 'Copy picture') });
  }
  return { get busy() { return !!ctl; }, close: () => show(false), shoot };
}
