// "Save video": what happens, how long, which shape; then the film is made picture by picture with a clock of its own, so it runs smoothly even if this computer needs seconds for each picture.
// Loaded when somebody opens it for the first time.
import { h, toast, clamp } from './dom.js';
import { choice } from './widgets.js';
import { downloads, framed, finished, fileName, fromPhoto, timeLeft, NOTE } from './photo.js';
import { fit } from './talk.js';
import { recorder, breathe } from '../film/record.js';
import { FilmSound } from '../film/sound.js';
const FPS = 30, BEFORE = 12, CUE = .7, TAIL = .9, ROUND = 10, LONG = 60; // pictures to settle in before the film begins; when a move starts; what stays after the last word; seconds that a full circle needs at least; seconds of work that are not thrown away without asking
const friendly = t => Object.assign(new Error(t), { friendly: t });

const CHOICES = { what: [['say', 'Speak'], ['move', 'Act'], ['still', 'As they are']], round: [[false, 'Stands still'], [true, 'Goes round']], secs: [[5, '5'], [10, '10'], [20, '20'], [30, '30']], shape: [['wide', 'Wide'], ['square', 'Square'], ['tall', 'Tall']], size: [[1080, 'Full HD'], [720, 'HD, quicker']] };

export function createFilm({ engine: E, store: S, rig, app, button }) {
  const old = app.saved.film || {}, o = app.saved.film = { what: 'say', move: typeof old.move === 'string' ? old.move : 'feeling:Smile', round: false, secs: 10, shape: 'wide', size: 1080 }, A = E.acting, gl = E.gl, canvas = E.canvas; let ctl = null, open = false, enough = false, since = 0, sure = 0, told = '';
  for (const k in CHOICES) if (CHOICES[k].some(([v]) => v === old[k])) o[k] = old[k]; // only what is still on offer
  if (!A) o.what = 'still';
  const set = (k, v) => { o[k] = v; S.save(); sync(); }, row = (key, label, cols) => choice(S, { label, options: CHOICES[key].map(([value, label]) => ({ value, label })), get: () => o[key], set: v => set(key, v), cols });
  const feelings = (E.controls || []).find(c => c.key === 'acting.feeling')?.options || [], group = (label, kind, L) => L?.length ? h('optgroup', { label }, L.map(x => h('option', { value: `${kind}:${x.id ?? x.value}` }, x.label))) : null;
  const line = h('textarea', { rows: 3, 'aria-label': 'What they should say', placeholder: 'Type what they should say, in English', oninput: () => { A?.fetchVoice?.(E.params.acting.voice); fit(line); app.saved.line = line.value; const tab = document.getElementById('line'); if (tab) tab.value = line.value; S.save(); sync(); } }); // the same line as in the Acting tab
  const pick = h('select', { 'aria-label': 'Feeling or move', onchange: () => set('move', pick.value) }, group('Feelings', 'feeling', feelings.filter(f => f.value !== 'Neutral')), group('Moves', 'move', A?.motions), group('Performances', 'play', A?.performances)), moving = () => o.what === 'move', acts = () => o.what === 'say' || moving() && o.move.startsWith('play:'); // these take as long as they take
  const rows = { what: A && row('what', 'What happens', 3), round: row('round', 'Camera', 2), secs: row('secs', 'Seconds', 4), shape: row('shape', 'Shape', 3), size: row('size', 'Size', 2) };
  const note = h('p.note'), where = h('p.note', { hidden: true }, 'This page is part of another one, which may not let you save files. To be sure, open Photohuman in a tab of its own first.'), go = h('button.main.wide', { onclick: () => make() }, 'Make the video'), form = h('div', null, rows.what?.el, line, pick, rows.round.el, rows.secs.el, rows.shape.el, rows.size.el, note, where, go), st = h('p.pstate', { 'aria-hidden': 'true' }), said = h('p.quiet', { role: 'status' }), bar = h('div.bar', { role: 'progressbar', 'aria-label': 'Making the video', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')), part = h('button', { onclick: () => { enough = true; part.disabled = true; } }, 'Keep what is done'), halt = h('button', { onclick: () => quit() }, 'Cancel'), work = h('div', { hidden: true }, st, said, bar, h('div.btns', null, part, halt)), pop = h('div.pop', { id: 'film', role: 'dialog', 'aria-label': 'Save video', tabIndex: -1, hidden: true }, form, work); button.setAttribute('aria-controls', 'film'); document.getElementById('photo').after(pop);
  /** Width and height in pixels; the recorder needs them to divide by 8 and 4. */
  const dims = () => { const s = o.size, l = Math.round(s * 16 / 9 / 8) * 8; return { wide: [l, s], square: [s, s], tall: [s, l] }[o.shape] || [l, s]; };
  function sync() {
    if (document.activeElement !== line) line.value = app.saved.line || ''; line.hidden = o.what !== 'say'; if (![...pick.options].some(x => x.value === o.move)) o.move = pick.options[0]?.value || ''; pick.value = o.move; pick.hidden = !moving(); rows.secs.el.hidden = acts(); for (const r of Object.values(rows)) r?.sync(); go.disabled = o.what === 'say' && !line.value.trim();
    const [w, hh] = dims(); note.textContent = `${w} × ${hh} pixels. ${acts() ? 'The video lasts as long as they need. ' : ''}It is made picture by picture, which can take a while${acts() ? ', and without sound until it is done' : ''}.`;
  }
  const show = v => { if (v === open || ctl || v && app.photo?.busy) return; if (v) app.closeAll(); open = v; pop.hidden = !v; button.setAttribute('aria-expanded', v); if (v) { sync(); pop.focus({ preventScroll: true }); downloads().then(d => { where.hidden = !(d === null || d === undefined && framed); }); } };
  addEventListener('pointerdown', e => { if (open && !ctl && !pop.contains(e.target) && !button.contains(e.target)) show(false); }); addEventListener('keydown', e => { if (e.key === 'Escape' && open && !ctl) { show(false); button.focus(); } }); document.getElementById('shoot').addEventListener('click', () => show(false));
  // while the film is being made nothing else may start: no shortcuts, no dropped or pasted pictures; leaving the page asks first
  const shut = e => { if (e.type === 'keydown') { if (e.key === 'Escape' && !e.repeat) quit(); e.stopImmediatePropagation(); /* the buttons in the box still answer to their keys */ return; } e.stopImmediatePropagation(); e.preventDefault(); };
  const guard = on => { for (const t of ['keydown', 'dragenter', 'dragover', 'drop', 'paste', 'beforeunload']) (on ? addEventListener : removeEventListener)(t, shut, true); document.getElementById('actions').inert = on; };
  /** Stops the film. Asks once if a lot of work would be lost. */
  const calm = () => { clearTimeout(sure); sure = 0; halt.textContent = 'Cancel'; }, quit = () => { if (since && !sure && performance.now() - since > LONG * 1000) { sure = setTimeout(calm, 6000); halt.textContent = 'Throw it all away?'; halt.focus(); } else ctl?.abort(); };
  /** Shows how far the film is. Read aloud only when something new begins and at every quarter, not at every number. */
  const say = (text, f) => { st.textContent = text; const what = text.replace(/\d.*/, '') + Math.floor(clamp(f) * 4); if (what !== told) { told = what; said.textContent = text; } bar.firstChild.style.transform = `scaleX(${clamp(f)})`; bar.setAttribute('aria-valuenow', Math.round(clamp(f) * 100)); };

  async function make() {
    if (ctl || !open) return; const stop = (ctl = new AbortController()).signal; enough = false; since = 0; told = ''; calm(); form.hidden = true; work.hidden = false; part.hidden = true; part.disabled = false; say('Getting ready…', 0); guard(true); halt.focus();
    await Promise.race([S.idle(), new Promise(r => stop.addEventListener('abort', r))]); // never two people in one film
    const [W, H] = dims(), P = E.params, a = P.acting, sound = new FilmSound(), keep = { scale: P.scale, hairSamples: P.hairSamples, shadowSize: P.shadowSize }, was = a && { feeling: a.feeling }, cloth = E.human.cloth, effort = cloth?.effort, cam = rig.save(), halted = () => { if (stop.aborted) throw stop.reason; }; let tape = null, out = null, err = null, awake = null, spoken = null, words = '';
    /** Moves everything on by one thirtieth of a second and draws it, in the size of the film whatever the window does meanwhile. */
    const step = dt => { if (gl.isContextLost()) throw new Error('graphics context lost'); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } rig.rect = { x: 0, y: 0, w: W, h: H }; rig.size = { w: W, h: H }; rig.update(dt); E.render(dt); };
    app.paused = true; app.lock(true, W / H); S.frozen = S.full(); if (document.featurePolicy?.allowsFeature('screen-wake-lock') ?? true) navigator.wakeLock?.request('screen').then(w => { ctl ? awake = w : w.release(); }, () => {});
    try {
      halted(); A?.stop(); A?.pause?.(false, 'hidden'); /* a film goes on where nobody looks */ A?.talk?.through(sound); cloth?.retry(); /* a film has time for moving clothes even where the live picture has not */ rig.go({}, 0); Object.assign(P, { scale: 1, hairSamples: 4, shadowSize: Math.max(P.shadowSize, 2048) }); await breathe(); tape = await recorder(gl, canvas, W, H, FPS); if (!tape) throw friendly('This browser cannot make videos. Try a newer one.'); halted();
      const [kind, id] = o.what === 'move' ? o.move.split(/:(.*)/) : [o.what, '']; if (kind === 'feeling' && a) { if (a.feeling === id) a.feeling = 'Neutral'; A.begun = false; /* starts from rest, or the change could not be seen */ }
      step(1 / FPS); /* in the new shape the floor may come into view; settled() waits for its picture */ await E.settled(20000); halted(); A?.blinker?.wake?.(); E.reset = true; for (let i = 0; i < BEFORE; i++) { sound.t += 1 / FPS; step(1 / FPS); await breathe(); halted(); }
      // ---- the sound is made first and with the clock standing, so there are no gaps where this computer had to think
      const begin = sound.t + 1 / FPS; let n = Math.round(o.secs * FPS), cue = null; const speaks = kind === 'say' || id === 'speech';
      if (speaks) {
        let over = false, bad = null; spoken = (kind === 'say' ? A.say(app.saved.line, { voice: a.voice }) : A.play('speech')).then(() => { over = true; }, e => { over = true; bad = e; }); while (!over && !A.talk.whole) { const s = A.status; say(s.busy && s.text || 'Preparing the voice…', s.progress ?? 0); await Promise.race([spoken, new Promise(r => setTimeout(r, 80))]); halted(); }
        if (bad) throw bad; const s = A.status; if (A.talk.silent) throw friendly('The voice could not be loaded, so there is no video. Check the connection and try again.'); if (s.error || !sound.end || !A.talk.whole) throw friendly(s.text || 'The voice said nothing. Try another line.'); /* it may have broken down after the first sentence */ words = s.text; n = Math.ceil((sound.end - begin + TAIL) * FPS);
      } else if (kind === 'play') { A.play(id); if (A.clip?.len) n = Math.ceil((A.clip.len + TAIL) * FPS); } else if (kind === 'feeling') cue = () => { a.feeling = id; }; else if (kind === 'move') cue = i => { A.motion(id); const d = A.moves?.at(-1)?.m?.d; if (d) n = Math.max(n, i + Math.ceil((d + .5) * FPS)); };
      // ---- picture by picture. The camera begins and ends where the visitor left it, so there is no jump and the film can run in a loop
      const yaw = cam.yaw, t0 = since = performance.now(); part.hidden = false; let i = 0; for (; i < n && !enough; i++) {
        if (S.going || S.hold) { await S.idle(); await E.settled(20000); halted(); rig.go({}, 0); E.reset = true; for (let k = 0; k < BEFORE; k++) { step(1 / FPS); await breathe(); halted(); } } // somebody else has arrived: a clean cut, with everybody dressed, hair at rest and the camera in place
        if (cue && i >= CUE * FPS) { cue(i); cue = null; } if (o.round) { const T = n / FPS, u = i / n; rig.now.yaw = rig.goal.yaw = T >= ROUND ? yaw + 360 * u : yaw + 5 * T * Math.sin(2 * Math.PI * u); }
        sound.t += 1 / FPS; step(1 / FPS); await tape.add(i); halted(); const s = (performance.now() - t0) / 1000; say(`Picture ${i + 1} of ${n}${s > 3 ? `, ${timeLeft(s / (i + 1) * (n - i - 1))}` : ''}`, (i + 1) / n);
      }
      part.hidden = true; if (!i) throw new Error('no pictures'); say('Putting it together…', 0); const seconds = i / FPS;
      out = await tape.finish({ sound: await sound.mix(begin, begin + seconds), seconds, note: fromPhoto(E) ? NOTE : '', signal: stop, onProgress: f => say('Putting it together…', f) }); halted(); Object.assign(out, { w: W, h: H, seconds, words });
    } catch (e) { out = null; if (!stop.aborted) { err = e; if (!e.friendly) console.warn(e); } } finally {
      calm(); tape?.close(); awake?.release?.(); A?.talk?.through(null); A?.stop(); if (a) a.feeling = was.feeling; Object.assign(P, keep); if (cloth) cloth.effort = effort; const back = { ...rig.save(), yaw: cam.yaw }; ctl = null; S.frozen = null; guard(false); app.lock(false); rig.restore(back); rig.go({}, 0); app.paused = false; E.reset = true; form.hidden = false; work.hidden = true; sync(); if (out || stop.aborted) show(false); (out || stop.aborted ? button : go).focus();
    }
    if (err) toast(err.friendly || 'The video could not be finished. Try the smaller size or a shorter one.', 6000); else if (out) result(out); return out;
  }
  function result({ blob, ext, w, h: hh, seconds, words, vp9, rough }) {
    const url = URL.createObjectURL(blob); finished({ what: 'video', label: 'Finished video', url, blob, name: fileName(E, w, hh, ext), back: button, way: 'right-click the video and choose save, or open Photohuman in a tab of its own', media: h('video', { src: url, controls: true, loop: true, playsInline: true, width: w, height: hh }),
      note: [`${w} × ${hh}, ${seconds < 1.5 ? '1 second' : `${Math.round(seconds)} seconds`}, ${(blob.size / 1e6).toFixed(1)} MB.`, words, ext === 'webm' ? 'This browser makes WebM files, which not every program can open.' : vp9 && 'The picture is in the VP9 format, which not every program can open.', rough && 'The computer was too busy, so it may stutter. Close other programs and try again.'].filter(Boolean).join(' ') });
  }
  return { get busy() { return !!ctl; }, options: o, toggle: () => show(!open), close: () => show(false), make, cancel: () => ctl?.abort(), enough: () => { enough = true; } };
}
