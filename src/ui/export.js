// "Export to Blender" in the menu: takes in the person as they are on screen and saves one .glb file (see src/export/blender.js).
import { h, modal, toast, quarters } from './dom.js';
import { saveFile, downloads } from './photo.js';
export function createExport({ engine: E, store: S, rig, app }) {
  let busy = false;
  async function run() {
    if (busy || app.photo?.busy) return; downloads(); const said = h('p.quiet', { role: 'status', 'aria-live': 'polite' }), st = h('p.pstate', { 'aria-hidden': 'true' }, 'Getting ready'), bar = h('div.bar', { role: 'progressbar', 'aria-label': 'Exporting', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')), tell = quarters(said); let blob = null, missing = [];
    const d = modal('Export to Blender', [st, bar, said, h('p.note', null, 'Open the file in Blender with the add-on from tools/blender. It takes over the pose, look, hair, light and camera that you see now.')]); await S.idle(); if (busy) return; busy = true; const V = rig.rect, k = Math.min(3, 1920 / Math.max(V.w, V.h)), [w, h_] = E.photoSize(V.w * k, V.h * k).map(x => Math.round(x / 2) * 2);
    app.lock(true, w / h_); E.acting?.pause?.(true); try {
      rig.arrive(); const R = rig.rect; rig.frame({ x: 0, y: 0, w: R.w, h: R.w * h_ / w }, { w: R.w, h: R.w * h_ / w }, rig.now); const { exportBlender } = await import('../export/blender.js');
      blob = await exportBlender(E, { width: w, height: h_, size: (navigator.deviceMemory || 8) <= 4 ? 2048 : 4096, onMissing: n => { missing = n; }, onProgress(f, t) { st.textContent = t; bar.firstChild.style.transform = `scaleX(${f})`; bar.setAttribute('aria-valuenow', Math.round(f * 100)); tell(f, t); } });
    } catch (e) { console.warn(e); } finally { busy = false; E.acting?.pause?.(false); app.lock(false); d.close(); }
    if (!blob) return toast('The export could not be finished. Reload the page and try again.'); const who = (E.people?.current?.name || 'person').toLowerCase().replace(/[^a-z0-9]+/g, '-'), r = await saveFile(blob, `photohuman-${who}.glb`); const note = { saved: 'Saved.', started: 'The download has started.', unsure: 'If no download appears, open Photohuman in a tab of its own.', declined: 'Not saved.', failed: 'Saving is not available here.' }[r]; toast(missing.length ? `${note} Not in the file: ${missing.join(', ')}.` : note, missing.length ? 9000 : undefined);
  }
  return { run, get busy() { return busy; } };
}
