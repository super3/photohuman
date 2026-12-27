// "Save to a file" and "Open a file" in the menu: takes people made from photos, and the settings, to another device or another address (see src/photo/file.js). Everything happens on this device.
import { h, modal, toast, clamp } from './dom.js';
import { saveFile, downloads } from './photo.js';
import { flat, put } from './store.js';
import { pack, unpack } from '../photo/file.js';
export const isPeopleFile = f => /\.photohuman$/i.test(f?.name || '');
export function createFile({ engine: E, store: S, app }) {
  const P = E.people, own = () => P.list.filter(x => x.local); let busy = false;
  const input = h('input', { type: 'file', hidden: true, id: 'peoplefile', 'aria-label': 'Photohuman file', onchange: () => { const f = input.files[0]; input.value = ''; if (f) open(f); } }); document.getElementById('app').append(input); // no `accept`: phones grey out endings they do not know
  /** Settings of a person from a file: only what this version knows, of the right kind. Numbers may lie outside the sliders a little, as those read from a photo do. */
  function clean(o) {
    const D = S.moduleDefaults || {}, out = {}, H = E.human.sliders, f = flat(o && typeof o === 'object' ? o : {}); for (const [k, x] of Object.entries(f)) {
      const [g, n, more] = k.split('.'); if (g === 'face' || g === 'body') { if (more === undefined && Object.hasOwn(H[g], n) && Number.isFinite(x)) (out[g] ??= {})[n] = clamp(x, -3, 3); continue; } if (!Object.hasOwn(D, k)) continue; const d = D[k], v = S.renamed?.[k]?.[x] ?? x, r = S.ranges?.[k];
      if (v !== null && d !== null && (typeof v !== typeof d || Array.isArray(v) !== Array.isArray(d))) continue; if (typeof v === 'number' && !Number.isFinite(v)) continue; if (Array.isArray(v) && (!d || v.length !== d.length || !v.every((y, i) => typeof y === typeof d[i]))) continue; if (typeof v === 'string' && S.options?.[k] && !S.options[k].has(v)) continue;
      const w = r?.min != null ? r.max - r.min : 0; put(out, k, typeof v === 'number' && w ? clamp(v, r.min - w, r.max + w) : v);
    } return out;
  }

  function save() {
    downloads(); const c = P.current, mine = own(), here = mine.find(x => x.id === c?.id), all = mine.length > (here ? 1 : 0), run = async (L, name) => {
      if (busy) return; busy = true; d.close(); try {
        await S.idle(); P.remember(); const full = []; for (const e of L) full.push({ ...e, ...await P.body(e.id) }); const r = await saveFile(await pack(full, S.export()), `${name}.photohuman`);
        toast({ saved: 'Saved. Open the file in Photohuman on the other device.', started: 'The download has started. Open the file in Photohuman on the other device.', unsure: 'If no download appears, open Photohuman in a tab of its own.', declined: 'Not saved.', failed: 'Saving is not available here.' }[r], 6000);
      } catch (e) { console.warn(e); toast('The file could not be made. Reload the page and try again.'); } finally { busy = false; }
    };
    const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'person', day = new Date().toISOString().slice(0, 10), one = c?.name || 'This person';
    const d = modal('Save to a file', [h('p.note', null, 'The file keeps the look, body, clothes and light. Open it with “Open a file” in Photohuman on any device.'), mine.length > 0 && h('p.note', null, 'People made from photos are in it with their face, but without the photo. Give it only to somebody who may have it.'), h('div.btns', null, h('button.main', { onclick: () => run(here ? [here] : [], `photohuman-${slug(one)}`) }, `Only ${one}`), all && h('button', { onclick: () => run(mine, `photohuman-people-${day}`) }, `All my people (${mine.length})`))].filter(Boolean)); d.querySelector('.main').focus();
  }

  /** Asks what to do with people who are here already but look different. 'file' | 'both' | null */
  const ask = (L, saved) => new Promise(ok => {
    let answer = null; const names = L.map(p => p.name).join(', '), pick = v => () => { answer = v; d.close(); }, d = modal('Already on this device', [h('p.note', null, `${names}: the version here is not the same as the one in the file${saved ? `, which was saved on ${saved.toLocaleString()}` : ''}. Replacing the version here cannot be undone.`), h('div.btns', null, h('button.main', { onclick: pick('both') }, 'Keep both'), h('button', { onclick: pick('file') }, 'Use the one from the file'), h('button', { onclick: pick(null) }, 'Cancel'))], { onclose: () => ok(answer) }); d.querySelector('.main').focus();
  });
  /** The same settings? One that is empty (null) counts as one that is not there: both mean the default. */
  const equal = (a, b) => { const x = flat(a), y = flat(b); return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => JSON.stringify(x[k] ?? null) === JSON.stringify(y[k] ?? null)); };
  async function open(file) {
    if (busy || app.add?.active || app.build?.active || app.photo?.busy || app.blender?.busy) return toast('Close what is open first, then open the file.'); busy = true; const replaced = []; try {
      toast('Opening the file…', 20000); const F = await unpack(file, { nBody: E.human.nBody, stances: P.stances, clean }); await S.idle(); P.remember();
      const same = [], other = []; for (const p of F.people) { const e = own().find(x => x.id === p.id); if (!e) continue; const b = await P.body(p.id).catch(() => null); (b && e.name === p.name && equal(clean(e.params), p.params) && b.base.length === p.base.length && b.base.every((x, i) => x === p.base[i]) ? same : other).push(p); }
      const how = other.length ? await ask(other, F.saved) : 'file'; if (!how) return toast('Nothing was changed.'); const st = F.state && { ...F.state }; let news = 0, lost = false;
      for (const p of F.people) { if (same.includes(p)) continue; const was = p.id; if (other.includes(p)) { if (how === 'both') { delete p.id; const used = new Set(P.list.map(x => x.name)); let k = 2; const n = p.name.slice(0, 34); while (used.has(`${n} (${k})`)) k++; p.name = `${n} (${k})`; } else replaced.push(p.id); } const e = await P.take(p); news++; lost ||= !e.saved; if (st?.person === was) st.person = e.id; }
      if (st?.person && P.find(st.person)) await S.paste(JSON.stringify(st)); else if (F.people.length) await S.person(F.people[0].id || P.list.at(-1).id); else if (st) await S.paste(JSON.stringify({ ...st, person: undefined }));
      for (const id of replaced) S.forget(id); app.people?.refresh(); toast(lost ? 'Opened, but this browser has no room or does not let the page keep things: these people are here only until you close it.' : news ? `Opened. ${news === 1 ? 'One person is' : `${news} people are`} now on this device.` : 'Opened.', lost ? 12000 : 5000);
    } catch (e) { console.warn(e); toast(e?.friendly || 'The file could not be opened. Try again.', 9000); } finally { busy = false; }
  }
  return { save, open, pick: () => input.click(), get busy() { return busy; } };
}
