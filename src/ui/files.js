// "Save and share" in the People tab: a person, or everybody, as a file, and people from files. The reading and writing (src/personfile.js) loads with the first click.
import { h, toast, modal } from './dom.js';
import { group } from './widgets.js';
import { saveFile, downloads } from './photo.js';
const LINES = { saved: f => `${f} was saved.`, started: f => `The download of ${f} has started.`, unsure: () => 'If no download appears, this page is not allowed to save files here. Open Photohuman in a tab of its own and try again.', declined: () => 'Not saved.', failed: () => 'This page is not allowed to save files here. Open Photohuman in a tab of its own and try again.' };
export function createFiles({ engine: E, store: S, app }) {
  const P = E.people, files = () => import('../personfile.js'), list = () => P.list.filter(p => p.local); let busy = false;
  /** Has the visitor changed the person on screen? */
  const touched = () => !!P.blended || [...Object.keys(S.params()).filter(k => Object.hasOwn(E.defaults, k.split('.')[0]) && !k.startsWith('acting.')), ...['face', 'body'].flatMap(g => Object.keys(E.human.sliders[g]).map(k => `${g}:${k}`))].some(k => S.changed(k));
  const work = async (b, text, fail, run) => { if (busy) return; busy = true; const was = b.textContent; b.textContent = text; for (const x of [one, all, two]) x.disabled = true; try { await run(await files(), t => { b.textContent = t; }); } catch (e) { console.warn(e); toast(e?.name === 'FileError' ? e.message : fail, 6000); } finally { busy = false; b.textContent = was; for (const x of [one, all, two]) x.disabled = false; if (document.activeElement === document.body) b.focus({ preventScroll: true }); } };
  const store = (b, who, name) => { downloads(); return work(b, 'Saving…', 'The file could not be made.', async (F, say) => {
    await S.idle(); const L = who(), cur = P.current?.id, fresh = touched(), mixed = !!P.blended;
    const portrait = async w => w.id !== cur || !fresh || mixed && !w.blend ? undefined : P.current?.id !== cur ? null : (await import('../photo/person.js')).portrait(E).catch(() => null); // an older picture would show somebody else
    const r = await F.save(E, L, { portrait, onProgress: (i, n) => { if (n > 1) say(`Saving ${i + 1} of ${n}…`); } }), file = name(r) + F.EXT, how = await saveFile(r.blob, file); toast(LINES[how](file) + (r.lost.length ? ` Not in it, because they could not be read: ${r.lost.join(', ')}.` : ''), 6000);
  }); };
  const slug = t => t.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'person';

  /** Opens a file somebody chose or dropped. */
  async function take(file, more = '') {
    if (busy) return; if (app.add?.active || app.build?.active || app.photo?.busy || document.querySelector('dialog[open]')) return toast('Close what is open first, then open the file.');
    await work(two, 'Opening…', 'This file could not be opened.', async F => { const f = await F.open(E, file); return f.names.length === 1 ? single(F, await f.read(0), more) : several(F, f, more); });
  }
  const less = n => n ? ' Some settings are not known here and were left out.' : '';
  async function single(F, d, more) {
    const { left } = d, r = await F.bring(E, d), e = r.entry; if (r.known) { if (P.current?.id !== e.id) await S.person(e.id); done(); return toast(`${e.name} is already here.${more}`); }
    try { await S.adopt(async () => { await P.load(e.id); return e; }); } catch (x) { await P.remove(e.id).catch(() => {}); S.forget(e.id); done(); throw x; } done(); app.people?.welcome?.(e, less(left) + more);
  }
  /** Everybody in a file at once, after a question. */
  function several(F, f, more) {
    const n = f.names.length, first = f.names.slice(0, 12), say = h('p.note', { role: 'status', 'aria-live': 'polite' }); let stop = false;
    const go = h('button.main', { onclick: async () => {
      go.disabled = true; let ok = 0, known = 0, left = 0, tight = 0; const bad = []; let why; for (let i = 0; i < n && !stop; i++) { say.textContent = `Adding ${i + 1} of ${n}…`; try { const d = await f.read(i), r = await F.bring(E, d); if (r.known) known++; else { ok++; left += d.left; if (r.entry.saved) delete r.entry.data; /* read again when needed */ else tight++; } } catch (e) { console.warn(e); why ||= e; bad.push(f.names[i]); } }
      d.close(); done(); toast(bad.length === n && why.name === 'FileError' ? why.message + more : [ok ? `${ok === 1 ? '1 person was' : `${ok} people were`} added.` : 'Nobody was added.', known && `${known === 1 ? '1 was' : `${known} were`} here already.`, bad.length && `These could not be read: ${bad.join(', ')}.`, tight && (P.storage === 'full' ? `There was no room to keep ${tight === ok ? 'them' : `${tight} of them`}, so they are here only until you close the page.` : 'This browser does not let the page keep things, so they are here only until you close it.')].filter(Boolean).join(' ') + less(left) + more, 6000);
    } }, 'Add them all'), d = modal(`${n} people in this file`, [h('p.note', null, first.join(', ') + (n > first.length ? ` and ${n - first.length} more` : '') + '.'), h('div.btns', null, go, h('button', { onclick: () => d.close() }, 'Cancel')), say], { onclose: () => { stop = true; } }); go.focus();
  }
  /** Files dropped on the page that are no pictures; false if no person file is among them. The ending gets lost in some mail programs, so the first bytes count as well. */
  async function drop(all) { const L = []; for (const f of all) if (/\.photohuman$/i.test(f.name) || await files().then(F => F.isFile(f)).catch(() => false)) L.push(f); if (L.length) await take(L[0], L.length > 1 ? ` Only ${L[0].name} was opened. Drop the others one at a time.` : ''); return L.length > 0; }
  const done = () => { app.people?.refresh(); app.panel?.show('People'); };
  const input = h('input', { type: 'file', hidden: true, id: 'personfile', 'aria-label': 'Person file', onchange: () => { const f = input.files[0]; input.value = ''; if (f) take(f); } }); document.getElementById('app').append(input); // no `accept`: phones grey out endings they do not know

  /** The person on screen as they look, blended with somebody else or not. */
  const shown = () => ({ id: P.current.id, blend: P.blended && { ...P.blended } });
  const one = h('button.wide', { onclick: () => store(one, () => [shown()], r => slug(r.names[0])) }, 'Save person to a file'), two = h('button.wide', { onclick: () => input.click() }, 'Open a person file');
  const all = h('button.wide', { onclick: () => store(all, () => [...(P.blended || !P.current?.local && touched() ? [shown()] : []), ...list().map(p => ({ id: p.id }))], () => `people-${new Date().toISOString().slice(0, 10)}`) }, 'Save all my people to one file');
  return { drop,
    build() {
      const g = group('Save and share', [one, all, two, h('p.note', null, 'The file holds face, skin, body, hair, clothes, a small picture and the name. The photo is not in it. Pass on a person made from somebody’s photo only if they agree.')]), sync = () => { all.hidden = list().length < 2; }; sync(); return { el: g.el, sync };
    } };
}
