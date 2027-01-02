// "Add a photo": from a file, a drop or a paste to a finished person, with the steps, the choice between several faces, and what to do when a photo does not work.
import { h, icon, toast, modal, calm, typing } from './dom.js';
import { choice } from './widgets.js';
import { Scan } from './scan.js';
import { LIGHT, PLAIN, litBy } from '../photo/person.js';
export const CONSENT = 'Use a photo of yourself, or of an adult who said yes. It stays on this device.';
const STEPS = [['read', 'Reading the photo'], ['find', 'Finding the face'], ['shape', 'Fitting the head'], ['skin', 'Taking the skin'], ['hair', 'Matching the hair']];
// what went wrong, what to do, and which buttons help: another photo, the same one again, another face in it
const SAY = {
  unreadable: ['This file would not open', 'It does not seem to be a picture this browser can read. A JPEG, PNG or WebP photo works. If it is a HEIC photo from a phone, save it as a JPEG first.'],
  'no-face': ['No face found', 'Use a photo where the whole face can be seen, from the front and in even light.'],
  'too-small': ['The face is too small', 'There are too few pixels to work with. Use a photo taken from closer, or the original instead of a shrunken copy.'],
  'too-turned': ['The face is turned too far', 'Use a photo where the person looks towards the camera and both eyes can be seen.'],
  'not-side': ['A side photo is not from the side', 'Use a photo where the head is turned to the left or to the right, so that one ear faces the camera. Or leave it out: one photo from the front is enough.'],
  covered: ['Part of the face is covered', 'Sunglasses, a mask, a hand or hair over the face hide its shape. Use a photo with the face in the clear.'],
  'cut-off': ['Part of the face is outside the picture', 'Use a photo that shows the whole face, with some room around it.'],
  memory: ['This device ran out of memory', 'Making a person needs a lot of it for a moment. Close other tabs and apps, then try again.'],
  model: ['The face reader did not load', 'A part of Photohuman that reads faces could not be downloaded or started. Check the connection, then try again.'],
};
const isImage = f => f && (/^image\//.test(f.type) || /\.(jpe?g|png|webp|avif|gif|bmp|heic|heif)$/i.test(f.name || ''));

export function createAdd({ engine: E, store: S, rig, build, app }) {
  const root = document.getElementById('app'), el = h('div', { id: 'add', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'addtitle', hidden: true }), zone = h('div', { id: 'dropzone', hidden: true }, h('div', null, icon('face'), h('h2', null, 'Drop the photo here'), h('p', null, CONSENT)));
  const cv = h('canvas', { 'aria-hidden': 'true' }), faces = h('div.faces'), title = h('h2', { id: 'addtitle', tabIndex: -1 }), text = h('p.text'), list = h('ol.steps'), count = h('span.count', { 'aria-hidden': 'true' }), bar = h('div.bar', { role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')), prog = h('div.prog', null, bar, count), say = h('p.quiet', { role: 'status', 'aria-live': 'polite' }), btns = h('div.btns'), fine = h('p.note', null, 'The photo stays on this device. Only the finished person is kept, and you can delete it.');
  el.append(h('div.pic', null, cv, faces), h('div.side', null, title, text, list, prog, btns, fine, say)); root.append(el, zone);
  const input = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true, id: 'photofile', 'aria-label': 'Photo', onchange: () => { const f = input.files[0]; input.value = ''; if (f) start(f); } }); root.append(input);
  let run = null, scan = null; const can = () => typeof E.people?.fromPhoto === 'function', failed = () => !!run && el.classList.contains('error'), free = () => (!run || failed()) && !build.active && !app.photo?.busy && !document.querySelector('dialog[open]');
  // nobody guesses from a face what body belongs to it: the visitor can say so while the photo is being read, or later in the Body tab
  const figure = choice(S, { label: 'Body', options: [{ value: -1, label: 'Woman' }, { value: 0, label: 'Neutral' }, { value: 1, label: 'Man' }], get: () => run?.figure || 0, set: v => { if (run) run.figure = v; } }); btns.before(figure.el);

  // in the office, somebody from a photo is seen in the light the likeness shows best in; the cast keeps the light it was made for, and light the visitor has chosen is left alone
  let who = E.people?.current?.id; S.on(() => { const p = E.people?.current; if (!p || p.id === who || (S.going && S.going !== p.id)) return; who = p.id; const [from, to] = p.local ? [PLAIN, LIGHT] : [LIGHT, PLAIN]; if (litBy(E.params, from)) for (const k in to) S.raw(k, to[k]); });

  const buttons = (...b) => btns.replaceChildren(...b.filter(Boolean).map(([l, f, main]) => h(main ? 'button.main' : 'button', { onclick: f }, l)));
  function open(file, sides = []) {
    app.closeAll?.(); E.acting?.stop(); /* behind this screen nobody moves */ const back = document.activeElement; run = { file, sides, ctl: new AbortController(), back, step: -1, count: 0 }; scan ||= new Scan(cv, E.human); scan.clear(); scan.whole = true; el.className = ''; el.hidden = false; app.paused = true; for (const i of ['stage', 'panel']) document.getElementById(i).inert = true; faces.replaceChildren();
    const r = run, loop = now => { if (run !== r) return; requestAnimationFrame(loop); scan.draw(now); r.tick?.(); }; requestAnimationFrame(loop);
    r.preview = createImageBitmap(file, { imageOrientation: 'from-image' }).then(b => { if (run === r && !scan.src) scan.photo(b, b.width, b.height); }, () => {}); working();
  }
  function close(focus = true) {
    const r = run; if (!r) return; run = null; app.paused = false; for (const i of ['stage', 'panel']) document.getElementById(i).inert = false; el.classList.add('gone'); setTimeout(() => { if (!run) { el.hidden = true; scan?.clear(); faces.replaceChildren(); } }, calm.matches ? 0 : 420); if (focus) (r.back?.isConnected && r.back !== document.body ? r.back : document.getElementById('view')).focus({ preventScroll: true });
  }
  function working() { el.classList.remove('error', 'pick'); text.textContent = ''; list.hidden = prog.hidden = figure.el.hidden = fine.hidden = false; figure.sync(); list.replaceChildren(...STEPS.map(([, l]) => h('li', null, h('i', null, icon('check')), h('span', null, l)))); buttons(['Cancel', cancel]); step('read', 0); title.focus({ preventScroll: true }); }
  /** f: how far this step is, 0..1, as reported by the engine. */
  function step(name, f) {
    let i = STEPS.findIndex(s => s[0] === name); if (name === 'done') i = STEPS.length; if (i < 0 || !run) return; if (i !== run.step) { run.step = i; title.textContent = STEPS[i]?.[1] || 'Bringing the person in'; say.textContent = title.textContent; count.textContent = `${Math.min(i + 1, STEPS.length)} of ${STEPS.length}`; [...list.children].forEach((li, k) => { li.className = k < i ? 'past' : k === i ? 'now' : ''; k === i ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); }); }
    const all = Math.min(1, (i + Math.min(1, Math.max(0, f || 0))) / STEPS.length); bar.firstChild.style.transform = `scaleX(${all})`; bar.setAttribute('aria-valuenow', Math.round(all * 100)); scan.progress(name, f);
  }
  function onStep(name, info = {}) {
    const { photo, face, fit, points } = info; if (photo && !run.photo) { run.photo = photo; const c = document.createElement('canvas'); c.width = photo.width; c.height = photo.height; c.getContext('2d').putImageData(photo.data instanceof ImageData ? photo.data : new ImageData(new Uint8ClampedArray(photo.data.buffer, photo.data.byteOffset, photo.data.length), photo.width, photo.height), 0, 0); scan.photo(c, photo.width, photo.height); }
    if (face?.box && !scan.box) { scan.whole = false; scan.face(face.box); } const seen = points || face?.points?.p || face?.points; if (seen?.length > 200) scan.points(seen); if (fit) scan.fit(fit); step(name, info.fraction);
  }
  /** Several faces: the visitor taps one on the photo. */
  function choose(found, photo) {
    run.count = found.length; if (found.length < 2) return Promise.resolve(0); onStep('find', { photo }); scan.whole = true; const r = run, order = found.map((f, i) => i).sort((a, b) => found[a].box[0] - found[b].box[0]);
    return new Promise((ok, no) => {
      el.classList.add('pick'); title.textContent = 'Who should it be?'; text.textContent = `There are ${found.length} faces in this photo. Pick one.`; say.textContent = `${title.textContent} ${text.textContent}`; list.hidden = prog.hidden = figure.el.hidden = true;
      const bs = order.map((i, k) => h('button', { 'aria-label': `Face ${k + 1} of ${found.length}, counted from the left`, onclick: () => { r.tick = null; faces.replaceChildren(); scan.whole = false; scan.face(found[i].box); r.step = -1; working(); step('find', 1); ok(i); } })); faces.replaceChildren(...bs);
      r.tick = () => order.forEach((i, k) => { const [x, y, w, hh] = found[i].box, a = scan.toCss(x, y), b = scan.toCss(x + w, y + hh), W = Math.max(44, b[0] - a[0]), H = Math.max(44, b[1] - a[1]); Object.assign(bs[k].style, { left: `${(a[0] + b[0] - W) / 2}px`, top: `${(a[1] + b[1] - H) / 2}px`, width: `${W}px`, height: `${H}px` }); }); r.tick(); bs[0].focus({ preventScroll: true }); r.ctl.signal.addEventListener('abort', () => no(Object.assign(new Error('cancelled'), { code: 'cancelled' })));
    });
  }
  function trouble(e) {
    const r = run; let [t, x] = SAY[e?.code] || ['This photo did not work', 'Something unexpected went wrong while reading it. Try once more, or use another photo.'], again = !SAY[e?.code] || /^(model|memory)$/.test(e.code); if (/^(unreadable|too-small)$/.test(e?.code) && /HEIC|large|privacy|pixels/.test(e.message)) x = e.message; /* the reader knows more */ if (!SAY[e?.code]) console.warn(e); el.classList.remove('pick'); el.classList.add('error'); r.tick = null; faces.replaceChildren(); title.textContent = t; text.textContent = x; say.textContent = ''; list.hidden = prog.hidden = figure.el.hidden = fine.hidden = true;
    buttons(again && ['Try again', () => restart(r.file, r.sides), true], r.count > 1 && !again && ['Pick another face', () => restart(r.file, r.sides)], r.sides.length > 0 && !again && ['Go on without the side photos', () => restart(r.file), e?.code === 'not-side'], ['Choose another photo', () => { const s = r.sides.length; close(); s ? sided(r.file, r.sides) : pick(); }, !again && e?.code !== 'not-side'], ['Close', () => close()]); el.setAttribute('role', 'alertdialog'); title.focus({ preventScroll: true });
  }
  const restart = (f, sides) => { const { back, figure: body } = run; close(false); start(f, sides); if (run) { Object.assign(run, { back, figure: body }); figure.sync(); } };
  function cancel() { if (!run) return; run.ctl.abort(); toast('Stopped. Nothing was kept.'); close(); }

  async function start(file, sides = []) {
    if (!free()) return toast(run ? 'One photo at a time. Cancel this one first.' : 'Close what is open first, then add the photo.'); if (!can()) return toast('Making a person from a photo is not available here.');
    const back = failed() && run.back; if (back) close(false); open(file, sides); if (back) run.back = back; /* a photo that did not work makes way for the next one */ el.setAttribute('role', 'dialog'); const r = run, signal = r.ctl.signal, stop = new Promise((_, no) => signal.addEventListener('abort', () => no(Object.assign(new Error('cancelled'), { code: 'cancelled' })))), before = S.state(); stop.catch(() => {}); let job, person;
    try {
      person = await S.adopt(() => Promise.race([job = E.people.fromPhoto(file, { signal, sides, figure: () => r.figure, onStep: (n, i) => { if (run === r) onStep(n, i); }, choose: (f, p) => run === r ? choose(f, p) : Promise.reject(new Error('cancelled')) }), stop]));
      if (run === r) { step('done', 0); await Promise.race([scan.settled(), stop]); }
    } catch (e) {
      // a job stopped at the very end may already have put its person on screen: whoever was there before comes back
      const tidy = Promise.resolve(job).catch(() => null).then(async p => { if (p?.id) { if (await E.people.remove?.(p.id)) S.forget(p.id); } if (E.people.current?.id !== before.person) await S.apply(before); app.people?.refresh(); }).catch(console.warn);
      if (signal.aborted || e?.code === 'cancelled') { if (run === r) close(); return; } await tidy; if (run === r) trouble(e); return;
    }
    if (S.get('body:figure') !== (r.figure || 0)) { S.base.body.figure = r.figure || 0; if (person?.params) person.params = { ...person.params, body: { ...person.params.body, figure: r.figure || 0 } }; S.raw('body:figure', r.figure || 0); E.people.remember?.(); S.save(); }   // chosen only after the person was put together; still their own body, which Reset keeps
    app.paused = false; app.people?.refresh(); app.panel.show('People'); rig.setView('face', { instant: true, front: true }); await new Promise(f => setTimeout(f, 30)); app.afterDemo = () => { app.sheet?.nudge?.(); app.people?.welcome?.(person); }; await build.play(0, { short: true, picture: scan.portrait() }); close(false); if (!build.active) app.demoDone();
  }
  const pick = () => { if (!can()) return toast('Making a person from a photo is not available here.'); input.click(); warm(); };
  /** One photo from the front and up to two from the side, each in a place of its own. Which side a photo shows is read from the photo (src/photo/sides.js), so the two may be swapped. */
  function sided(front = null, sides = []) {
    if (!can()) return toast('Making a person from a photo is not available here.'); if (!free() && !failed()) return; warm(); const has = [front, sides[0] || null, sides[1] || null], urls = []; let d;
    const go = h('button.main', { onclick: () => { const [f, ...s] = has; d.close(); start(f, s.filter(Boolean)); } }, 'Make this person'), slots = ['Front', 'Left side', 'Right side'].map((name, i) => {
      const pic = h('span.pic', null), words = h('span.name', null, name), put = f => { has[i] = f; if (f) { const u = URL.createObjectURL(f); urls.push(u); pic.replaceChildren(h('img', { src: u, alt: '', draggable: false, onerror: e => e.target.remove() })); } else pic.replaceChildren(icon('face')); b.setAttribute('aria-label', f ? `${name}: ${f.name || 'chosen'}. Choose another` : `${name}: choose a photo`); off.hidden = !f || !i; go.disabled = !has[0]; };
      const inp = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true, tabIndex: -1, onchange: () => { const f = inp.files[0]; inp.value = ''; if (f) put(f); } }), b = h('button.slot', { onclick: () => inp.click(), ondragover: e => { e.preventDefault(); e.stopPropagation(); }, ondrop: e => { e.preventDefault(); e.stopPropagation(); const f = [...e.dataTransfer.files].find(isImage); if (f) put(f); } }, pic, words), off = h('button.plain', { onclick: () => { put(null); b.focus(); } }, 'Remove'), el = h('div', null, b, inp, off); return { el, put, i }; });
    d = modal('Front and side photos', [h('p', null, 'A photo from the side shows what one from the front cannot: how far nose, lips and chin stand out, and the skin of cheek and jaw. One side helps, both help more.'), h('div.slots', null, slots.map(s => s.el)), h('p.note', null, 'The same person, the same hair, head upright and turned all the way to the side. ' + CONSENT), h('div.btns', null, go)], { onclose: () => urls.forEach(u => URL.revokeObjectURL(u)) }); slots.forEach(s => s.put(has[s.i])); slots[0].el.firstChild.focus();
  }
  /** Fetches the face reader while the visitor is still choosing a photo. */
  let warmed = 0; const warm = () => { if (run || app.photo?.busy || performance.now() < warmed) return; warmed = performance.now() + 6e4 /* they are let go again after a while */; import('../photo/detect.js').then(m => m.warm?.({ base: E.base })).catch(() => { warmed = 0; }); };

  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.classList.contains('error') ? close() : cancel(); } else if (e.key === 'Tab') { const b = [...el.querySelectorAll('button')].filter(x => x.offsetWidth), i = b.indexOf(document.activeElement); if (b.length && (e.shiftKey ? i <= 0 : i === b.length - 1)) { e.preventDefault(); b[e.shiftKey ? b.length - 1 : 0].focus(); } } });
  // a picture dropped anywhere on the page; without this the browser would open the file and leave the page
  let hide = 0; const files = e => [...(e.dataTransfer?.types || [])].includes('Files'), off = () => { clearTimeout(hide); zone.hidden = true; };
  for (const t of ['dragenter', 'dragover']) addEventListener(t, e => { if (!files(e)) return; e.preventDefault(); const ok = can() && free(); e.dataTransfer.dropEffect = ok ? 'copy' : 'none'; if (ok) { warm(); zone.hidden = false; clearTimeout(hide); hide = setTimeout(off, 700); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) off(); }); addEventListener('drop', e => { if (!files(e)) return; e.preventDefault(); off(); const all = [...e.dataTransfer.files], f = all.find(isImage); if (f) return start(f); if (all.length) toast(/^video\//.test(all[0].type) ? 'That is a video. To copy its movements, use it in the Acting tab.' : 'That is not a picture. Drop a photo with a face in it.'); });
  // a pasted picture may be there by accident, so it asks first
  addEventListener('paste', e => {
    const f = [...(e.clipboardData?.files || [])].find(isImage); if (!f || !can() || (typing(e.target) && e.clipboardData.types.includes('text/plain')) || !free()) return; e.preventDefault(); const url = URL.createObjectURL(f), im = h('img.pasted', { src: url, alt: 'The pasted picture', onerror: () => im.remove() });
    const d = modal('Make a person from this photo?', [im, h('p.note', null, CONSENT), h('div.btns', null, h('button.main', { onclick: () => { d.close(); start(f); } }, 'Use this photo'), h('button', { onclick: () => d.close() }, 'Cancel'))], { onclose: () => URL.revokeObjectURL(url) }); d.querySelector('.main').focus();
  });
  return { get active() { return !!run; }, can, pick, sided, start, cancel };
}
