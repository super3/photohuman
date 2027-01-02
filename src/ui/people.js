// The People tab's grid: the tile that adds a photo, people made from photos (rename, delete with undo), the cast, and a button that brings somebody else.
import { h, icon, toast } from './dom.js';
import { group, toggle } from './widgets.js';
import { load } from './store.js';
import { CONSENT } from './add.js';
import { createAdjust } from './adjust.js';
export function createPeople({ engine: E, store: S, app }) {
  const P = E.people, adjust = createAdjust({ engine: E, store: S, app }); let grid, cards = new Map(), row, on, key; /* S.going: who is on the way */
  /** Everyone to show: newest photo people first, then the cast. */
  const list = () => { const a = P?.list || []; return [...a.filter(p => p.local).reverse(), ...a.filter(p => !p.local)]; };
  const thumb = p => P.thumb ? P.thumb(p) : `${E.base}people/${p.thumb}`;
  async function pick(p) {
    if (p.id === (S.going || P.current?.id)) return; const job = S.person(p.id); sync(); try { await job; E.reset = true; if (P.isMore(p.id) && P.current?.id === p.id && !S.going) toast('Undo brings the last one back.'); } catch (e) { console.warn(e); if (p.local) toast(`${p.name} could not be opened.`, 12000, { label: 'Delete', run: () => discard(p) }); else toast(`${p.name} could not be loaded. Check the connection and try again.`); } sync();
  }
  const letter = p => h('b', null, (p.name || '?')[0]), card = p => { const name = h('span.name', null, p.age ? `${p.name}, ${p.age}` : p.name), b = h('button.person', { 'aria-pressed': 'false', onclick: () => pick(p) }, h('span.pic', null, thumb(p) ? h('img', { src: thumb(p), alt: '', draggable: false, onerror: e => e.target.replaceWith(letter(p)) }) : letter(p), h('i.busy')), name); return { p, el: b, src: thumb(p), label: p.name }; };
  const more = () => h('button.wide.sided', { onclick: () => app.add.sided() }, 'Use side photos too');
  const tile = () => h('button.person.addphoto', { onclick: () => app.add.pick() }, h('span.pic', null, icon('face')), h('span.words', null, h('strong', null, 'Add a photo'), h('span', { id: 'consent' }, CONSENT)));
  /** After the cast: somebody else with every press. */
  let chance; const dice = () => chance ||= h('button.person.chance', { 'aria-pressed': 'false', title: 'Somebody else every time. Undo brings the last one back.', onkeydown: e => { if (e.repeat && e.key === 'Enter') e.preventDefault(); }, onclick: () => { const id = P.random(); if (id) pick({ id, name: 'This person' }); } }, h('span.pic', null, icon('dice'), h('i.busy')), h('span.name', null, 'Random'));
  // How close somebody comes to their photo: a tool for testing, so it is small and the last thing in the tab. Off until it is asked for: before that nothing of it is loaded.
  let likeness = null, asked = null; const like = h('div.likeness', { hidden: true }), show = toggle(S, { label: 'Show likeness', note: () => `For testing.${app.saved.likeness ? '' : ' The first time loads 31 MB.'}`, get: () => app.saved.likeness, set: v => { app.saved.likeness = v; S.save(); measure(); } }); like.append(show.el);
  function measure() {
    if (likeness || !app.saved.likeness || asked) return likeness?.sync(); asked = import('./likeness.js').then(m => { likeness = m.createLikeness({ engine: E, store: S, app, el: like }); likeness.sync(); }).catch(e => { console.warn(e); asked = null; app.saved.likeness = false; S.save(); show.sync(); toast('The likeness could not be loaded. Check the connection and try again.'); });
  }
  function build() {
    if (!P?.list?.length) return group('', [h('p.note.empty', null, 'No people are installed. Add one to assets/people and reload.')]); grid = h('div.people', { role: 'group', 'aria-label': 'People' }); row = h('div.about'); key = on = undefined; const el = h('div.pgrid', null, adjust.el, grid, row); sync(); return group('', [{ el, sync }]);
  }
  function sync() {
    if (!grid) return; like.hidden = !app.add?.can(); adjust.sync(); show.sync(); measure(); const at = row.contains(document.activeElement) ? [...row.querySelectorAll('input,button')].indexOf(document.activeElement) : -1, typed = at === 0 && document.activeElement.value, who = P.current?.id; const L = list(), k = (app.add?.can() ? '+' : '') + L.map(p => p.id + p.name + (p.thumbURL || '')).join(); if (k !== key) { key = k; on = undefined; const old = cards; cards = new Map(L.map(p => { const o = old.get(p.id); return [p.id, o && o.p === p && o.src === thumb(p) && o.label === p.name ? o : card(p)]; })); const f = document.activeElement, held = grid.contains(f); grid.after(row); grid.replaceChildren(...(app.add?.can() ? [tile(), more()] : []), ...L.filter(p => p.local).map(p => cards.get(p.id).el), ...L.filter(p => !p.local).map(p => cards.get(p.id).el), ...(L.some(p => !p.local) ? [dice()] : [])); if (held && !grid.contains(document.activeElement)) (grid.contains(f) ? f : cards.get(P.current?.id)?.el || (P.isMore(P.current?.id) && chance) || grid.querySelector('button'))?.focus(); }
    const busy = S.going, cur = busy || P.current?.id, s = [cur, busy, P.list.find(x => x.id === cur)?.saved, P.storage].join('|'); if (s === on) return; on = s; const mark = (el, on, wait) => { el.setAttribute('aria-pressed', on); el.classList.toggle('loading', wait); el.setAttribute('aria-busy', wait); }; for (const [id, c] of cards) mark(c.el, id === cur, id === busy); if (chance) mark(chance, P.isMore(cur), P.isMore(busy)); const p = L.find(x => x.id === cur); row.replaceChildren(...(!p ? [] : p.local ? own(p) : [])); row.classList.toggle('beside', !!p?.local && L.filter(x => x.local).length === 1); const after = p?.local && cards.get(L.filter(x => x.local).at(-1).id).el; after ? after.nextSibling !== row && after.after(row) : grid.parentNode && row.previousSibling !== grid && grid.after(row); // beside the card it is about
    if (at >= 0 && cur === who && !row.contains(document.activeElement)) { const f = row.querySelectorAll('input,button')[at]; f?.focus({ preventScroll: true }); if (typed) f.value = typed; }
  }
  /** What the photo did not show, as sentences. */
  const remarks = p => { const L = p.notes || [], weak = p.quality < .3 && !L.some(n => /^(small face|hard light|little clear skin)$|^The photo /.test(n)); return [...new Set([...L, ...(weak ? ['Only part of the face can be seen clearly in the photo, so the rest is filled in.'] : [])].map(n => ({ 'small face': 'The face is small in the photo, so fine detail is missing.', 'hard light': 'Hard light hides some detail of the skin.', 'shiny skin': 'The skin shines in the photo, so its color there is partly a guess.', 'little clear skin': 'Little bare skin could be seen, so part of it is filled in.' })[n] || (/^[A-Z].*\.$/.test(n) ? n : '')).filter(Boolean))]; };
  /** Name and delete for a person made from a photo. */
  function own(p) {
    const name = h('input.text', { type: 'text', value: p.name, maxLength: 40, id: 'personname', 'aria-label': 'Name', autocomplete: 'off', spellcheck: false, onkeydown: e => { if (e.key === 'Enter') name.blur(); else if (e.key === 'Escape') { name.value = p.name; name.blur(); } }, onchange: async () => { const v = name.value.trim(); if (!v) { name.value = p.name; return; } try { await P.rename(p.id, v); p.name = v; refresh(); } catch (e) { console.warn(e); name.value = p.name; toast('The new name could not be saved.'); } } });
    return [name, h('div.btns', null, h('button', { onclick: () => { app.panel.show('Body'); document.getElementById('tab-body').focus({ preventScroll: true }); } }, 'Shape the body'), h('button', { onclick: () => remove(p) }, 'Delete')), h('p.note', null, [...(remarks(p).length ? [] : ['The face comes from the photo.']), 'The build starts out average.', ...remarks(p)].join(' ')), p.saved === false && h('p.note', null, P.storage === 'full' ? 'There is no room left on this device, so this person is here only until you close the page. Delete somebody to make room.' : 'This browser does not let the page keep things, so this person is here only until you close it.')].filter(Boolean);
  }
  /** Deleting is one step of the history: Undo, in the message or anywhere else, brings the person back with every setting. */
  let removing = 0; // a double click must not take the next person too
  async function remove(p) {
    if (removing > performance.now()) return; removing = Infinity; try { await drop(p); } finally { removing = performance.now() + 700; }
  }
  async function drop(p) {
    const next = after(p); S.mark(); S.leave(next.id); const off = P.unkeep(p.id), job = S.person(next.id, { history: false }), turn = S.swaps; sync(); job.catch(() => {}); // off the device at once: whoever presses Delete and closes the page does not wait for the next one
    try { await Promise.race([job, S.there]); } catch (e) { console.warn(e); S.past.pop(); S.leave(); await off; await P.keep(p.id); S.save(); refresh(); return toast(`${p.name} is still here, because ${next.name} could not be loaded. Check the connection and try again.`); } S.leave(); await off; if (S.swaps !== turn && P.current?.id === p.id) { if (!S.going) return void P.keep(p.id).then(() => S.save()); /* undone before the next one was there */ await S.idle(); /* somebody else was picked meanwhile */ } if (!await gone(p)) return; S.emit(); S.save(); /* now, not when the hair of the next one is there: what is stored still names p */ if (!p.data) S.forget(p.id); /* their data could not be read any more, so nothing can bring them back */ toast(`${p.name} was deleted.`, 12000, p.data && { label: 'Undo', run: () => S.undo() });
  }
  /** Who is shown once p is gone: the last one before, or the first of the cast. */
  const after = p => { const past = S.past.findLast?.(s => s.person && s.person !== p.id && P.find(s.person))?.person; return P.find(past) || P.list.find(x => !x.local); };
  /** Takes p off the device; says so if that did not work. */
  async function gone(p) { await P.remove(p.id); refresh(); if (!P.list.includes(p)) return true; toast(`${p.name} could not be deleted, because the browser’s storage does not answer. Reload the page and try again.`, 12000); }
  /** Somebody who cannot be opened is not on screen and has no Delete button, only the one in the message. */
  async function discard(p) { if (!await gone(p)) return; if (E.failed?.person?.id === p.id) S.guard = false; /* what is saved is theirs */ S.forget(p.id); toast(`${p.name} was deleted.`, 12000, p.data && { label: 'Undo', run: () => P.restore(p.id) }); /* they may only have failed to open this time */ }
  /** Another tab has deleted p: they go here too, as soon as nothing else is going on and somebody looks. */
  if (P) P.lost = async p => {
    while (document.hidden || app.build?.active || app.photo?.busy || app.add?.active) await new Promise(r => setTimeout(r, 500)); await S.idle(); if (!P.list.includes(p) || await P.has(p.id)) return; // brought back there in the meantime
    const had = S.unsaved; if (P.current?.id === p.id) await S.person(after(p).id, { history: false }); await P.remove(p.id, { there: true }); if ([...S.past, ...S.future].some(s => s.person === p.id)) S.forget(p.id); const kept = load(); if (!had && kept.person !== p.id) S.still(); /* what was saved in the other tab since then stays */ refresh(); toast(`${p.name} was deleted in another tab.`, 6000);
  };
  const refresh = () => { on = undefined; sync(); app.panel?.sync(); }; P?.on?.(refresh);
  return { build, likeness: { el: like, sync() { } }, sync, list, refresh, welcome(p) { const t = document.getElementById('tabbody'); adjust.open(p); t.scrollTop = 0; t.focus({ preventScroll: true }); toast(`${p?.name || 'The person'} is ready.`); } };
}
