// "Show likeness" in the People tab: how close the person made from a photo comes to that photo, in percent, with its parts. Loaded only when somebody switches it on. The measuring itself happens in photo/likeness.worker.js; docs/LIKENESS.md says what the number means.
import { h, clamp, quarters } from './dom.js';
import { startWorker } from '../photo/worker.js';
/** Raise this when people are drawn or measured in another way: numbers from before then count as old. */
const EDITION = 1, KEEP = 4, TICK = 250, QUIET = 960; // KEEP: numbers kept with a person, for as many looks; QUIET: looks at the worker (every TICK ms) without a sign of life after which it is given up
const PARTS = { match: 'Face match', shape: 'Face shape', features: 'Eyes, brows, nose, mouth', hair: 'Hair outline', haircolour: 'Hair color', detail: 'Lines and folds' };
const STEP = { load: 'Loading the face comparison', find: 'Finding the face in the photo', person: 'Getting the person ready', photo: 'Reading the photo', draw: 'Drawing the person as in the photo', compare: 'Comparing the two' };
const MEANS = '100% is a second photo taken at the same moment, 0% an average stranger; most people reach 45 to 80%. It judges only the side the photo shows, not skin tone.';
const AGAIN = 'Add the photo again to measure.';
/** What to say when there is no number, and whether the same photo is worth another try. */
const SAY = {
  network: ['The face comparison could not be loaded. Check the connection and try again.', 1], memory: ['This device does not have enough memory left for this. Close other tabs and apps, then try again.', 1], browser: ['This browser cannot draw a second picture in the background, which measuring needs. A newer one can.'],
  'no-face': ['No face was found when the two were compared, so there is no number.', 1], black: ['The skin came out black, which is our mistake, so there is no number.'], light: ['The photo shows too little bare skin to work out its light, so there is no number.'], pose: ['The person could not be laid over the photo closely enough, so there is no number.'],
  unreadable: ['The photo cannot be read any more. ' + AGAIN], other: ['This does not seem to be the photo this person was made from. Add the original file to measure.'], failed: ['Something unexpected went wrong, so there is no number.', 1],
};
const sorted = o => o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).sort().map(k => [k, sorted(o[k])]) : o;
/** A short sign for a text: the same text, the same sign. */
const sign = t => { let a = 0x9E3779B9, b = 0x41C6CE57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const pc = v => `${Math.max(0, Math.round(v))}%`;

export function createLikeness({ engine: E, store: S, app, el }) {
  const P = E.people, box = h('div.lbody', { tabIndex: -1 }), said = h('p.quiet', { role: 'status', 'aria-live': 'polite' }), failed = new Map(); let run = null, shown = ''; el.append(box, said);
  const input = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true, id: 'likenessphoto', 'aria-label': 'Photo', onchange: () => { const f = input.files[0], e = mine(); input.value = ''; if (f && e) start(e, { file: f }); } }); el.append(input);
  const mine = () => P.list.find(x => x.local && x.id === P.current?.id);
  /** Sign of everything the number depends on. Body and clothes are not judged, so changing them leaves it as it is. */
  const look = () => sign(JSON.stringify(sorted({ v: EDITION, face: E.human.sliders.face, ...Object.fromEntries(Object.keys(E.defaults).filter(k => !/^(acting|clothes)$/.test(k)).map(k => [k, E.params[k]])) })));
  /** Something else needs the machine, or the person is still on the way. */
  const others = () => app.add?.active || app.paused || app.photo?.busy || app.build?.active || S.going || S.hold || P.making || E.taken || E.hair?.busy;

  // ---- measuring ----
  /** photo: { file, which, fit } from the making of this person, or only { file }. */
  async function start(e, photo) {
    stop(); const r = run = { id: e.id, look: look(), step: 'load', at: 0, got: 0, quiet: 0 }, mineStill = () => run === r; failed.delete(e.id); if (!P.photo(e.id)) P.photo(e.id, photo); quarter = quarters(said); draw();
    const end = (code, text) => { if (!mineStill()) return; if (!SAY[code]) code = 'failed'; if (text) console.info(`likeness: ${code}, ${text}`); failed.set(e.id, { code, look: r.look }); if (/^(unreadable|other)$/.test(code)) P.photo(e.id, null); stop(); draw(); said.textContent = SAY[code][0]; };
    if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return end('browser');
    try { // the page's own face reader is not needed meanwhile and takes 150 MB
      const [person] = await Promise.all([P.figure(), import('../photo/detect.js').then(m => m.release())]); if (!mineStill()) return; if (!person) throw new Error('nobody there'); const w = r.w = startWorker(new URL('../photo/likeness.worker.js', import.meta.url).href);
      w.onerror = x => { x.preventDefault?.(); end(/memory|alloc/i.test(x.message) ? 'memory' : r.on ? 'failed' : 'network', x.message || 'the worker did not start'); };
      w.onmessage = ({ data: d }) => { if (!mineStill()) return; r.quiet = 0; if (d.hello) { r.on = true; w.postMessage({ base: new URL(E.base, document.baseURI).href, person, photo }); } else if (d.code) end(d.code, d.text); else if (d.out) done(e, r, photo, d.out); else { if (d.got) r.got = d.got; if (d.step) { r.step = d.step; r.at = Math.max(r.at, d.at); } } };
      const tick = () => { if (!mineStill()) return; requestAnimationFrame(tick); app.quality?.gap(); /* a slow frame says nothing about this device now */ }; tick(); r.timer = setInterval(() => { if (++r.quiet > QUIET) return end('failed', 'no sign of life'); if (!app.saved.likeness || r.id !== P.current?.id || app.add?.active || app.photo?.busy) return stop(), draw(); draw(); }, TICK);
    } catch (x) { end(/fetch|import|load/i.test(x?.message) ? 'network' : 'failed', String(x?.stack || x)); }
  }
  /** Ending the worker gives back everything: its networks, its engine, the photo and what the networks made of the faces. */
  function stop() { const r = run; run = null; if (!r) return; clearInterval(r.timer); r.w?.terminate(); }
  function done(e, r, photo, { percent, parts, rough, photo: how }) {
    stop(); if (!photo.fit) P.photo(e.id, { file: photo.file, ...how }); P.rate(e.id, [{ look: r.look, percent, parts, ...(rough && { rough }) }, ...(e.likeness || []).filter(x => x.look !== r.look)].slice(0, KEEP)).catch(x => console.warn(x)); draw(); said.textContent = `Likeness ${pc(percent)}`;
  }

  // ---- what is shown ----
  let quarter = () => {}; const btn = (label, f) => h('div.btns', null, h('button', { onclick: f }, label)), note = t => h('p.note', null, t), pick = () => input.click();
  function result(x, old) {
    const row = ([k, name]) => { const v = x.parts[k]; return [h('dt', null, name), h('dd', null, v == null ? h('span.none', null, 'Not measured') : [h('div.bar', { 'aria-hidden': 'true' }, h('i', { style: { transform: `scaleX(${clamp(v / 100)})` } })), h('span', null, pc(v))])]; };
    return h('div.score' + (old ? '.old' : ''), null, h('p', null, h('strong', null, pc(x.percent)), ' ', h('span', null, old ? 'likeness, from before a change' : 'likeness to the photo')), note(MEANS), h('dl', null, Object.entries(PARTS).map(row)));
  }
  function view(e, now, bad) {
    if (!e) return [note(P.list.some(x => x.local) ? 'Pick somebody made from a photo to see it. The others have none.' : 'Add a photo to see it. The people below have none.')];
    if (run) { const bar = h('i'), t = h('span'), n = h('span.lcount', { 'aria-hidden': 'true' }); run.show = () => { const s = run.step === 'load' && run.got ? `${STEP.load}, ${Math.min(31, run.got / 1e6).toFixed(0)} of 31 MB` : STEP[run.step], c = `${Math.floor(run.at * 100)}%`; if (t.textContent !== s) t.textContent = s; if (n.textContent !== c) n.textContent = c; bar.style.transform = `scaleX(${run.at})`; pbar.setAttribute('aria-valuenow', Math.round(run.at * 100)); quarter(run.at, STEP[run.step]); }; const pbar = h('div.bar', { role: 'progressbar', 'aria-label': 'Measuring the likeness', 'aria-valuemin': 0, 'aria-valuemax': 100 }, bar); return [h('p.lstep', null, t, n), pbar]; }
    const L = e.likeness || [], x = now || L[0], photo = P.photo(e.id), again = photo ? btn(bad || !L.length ? 'Try again' : 'Measure again', () => start(e, photo)) : btn('Add the photo again', pick);
    if (bad) return [note(SAY[bad.code][0]), ...(!photo || SAY[bad.code][1] ? [again] : [])];
    if (x) return [result(x, !now), ...(x.rough ? [note('The light in this photo is hard to copy, so take the number with care.')] : []), ...(now ? [] : [...(photo ? [] : [note(AGAIN)]), again])];
    return photo ? [note('Starts in a moment.')] : [note(AGAIN), again];
  }
  /** Whoever pressed a button that goes away finds the keyboard on what comes instead. */
  function put(L) { const f = box.contains(document.activeElement); box.replaceChildren(...L); if (f) (box.querySelector('button') || box).focus({ preventScroll: true }); }
  function draw() {
    const on = app.saved.likeness; if (run && on) { if (!run.show) { shown = 'run'; put(view(mine())); } return run.show?.(); }
    const e = on && mine(), key = e && look(), now = e && (e.likeness || []).find(x => x.look === key), f = e && failed.get(e.id), bad = f && !now && (f.look === key || !e.likeness?.length) ? f : null, k = !on ? '' : JSON.stringify([e?.id, key, now, bad?.code, e?.likeness?.length, !!(e && P.photo(e.id)), P.list.some(x => x.local)]); if (k === shown) return; shown = k; said.textContent = ''; /* or a number that is no longer true would still be read out */ put(on ? view(e, now, bad) : []);
  }
  return {
    /** Called often while the People tab is open: shows what there is, and measures somebody new on its own when nothing else is going on. */
    sync() {
      if (!app.saved.likeness) { if (run) stop(); failed.clear(); /* off and on again is another try */ return draw(); } if (S.going || S.hold) return; const e = mine(); if (run && run.id !== e?.id) stop(); if (!run && e && !e.likeness?.length && !failed.has(e.id) && !others()) { const p = P.photo(e.id); if (p) return start(e, p); } draw();
    },
    get busy() { return !!run; },
  };
}
