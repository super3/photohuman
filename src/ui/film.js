// "Save video": what happens, how long, which shape; then the film is made picture by picture with a clock of its own, so it runs smoothly even if this computer needs seconds for each picture.
// Loaded when somebody opens it for the first time.
import { h, toast, clamp } from './dom.js';
import { choice } from './widgets.js';
import { saveFile, downloads } from './photo.js';
import { recorder, breathe } from '../film/record.js';
import { FilmSound } from '../film/sound.js';
const FPS = 30, BEFORE = 12, CUE = .7, TAIL = .9, ROUND = 10; // pictures to settle in before the film begins; when a move starts; what stays after the last word; seconds that a full circle needs at least
const left = s => s < 55 ? `about ${Math.max(5, Math.round(s / 5) * 5)} seconds left` : s < 90 ? 'about a minute left' : s < 5400 ? `about ${Math.round(s / 60)} minutes left` : `about ${Math.round(s / 3600)} hours left`;
const friendly = t => Object.assign(new Error(t), { friendly: t });

export function createFilm({ engine: E, store: S, rig, app, button }) {
  const o = app.saved.film = { what: 'say', move: 'feeling:Smile', round: false, secs: 10, shape: 'wide', size: 1080, ...app.saved.film }, A = E.acting, gl = E.gl, canvas = E.canvas; let ctl = null, open = false, enough = false;
  if (!A) o.what = 'still';
  const set = (k, v) => { o[k] = v; S.save(); sync(); }, opt = L => L.map(([value, label]) => ({ value, label })), row = (key, label, L, cols) => choice(S, { label, options: opt(L), get: () => o[key], set: v => set(key, v), cols });
  const feelings = (E.controls || []).find(c => c.key === 'acting.feeling')?.options || [], group = (label, kind, L) => L?.length ? h('optgroup', { label }, L.map(x => h('option', { value: `${kind}:${x.id ?? x.value}` }, x.label))) : null;
  const line = h('textarea', { rows: 3, 'aria-label': 'What they should say', placeholder: 'Type what they should say, in English', maxLength: 2000, oninput: () => { app.saved.line = line.value; S.save(); sync(); } }); // the same line as in the Acting tab
  const pick = h('select', { 'aria-label': 'Feeling or move', onchange: () => set('move', pick.value) }, group('Feelings', 'feeling', feelings.filter(f => f.value !== 'Neutral')), group('Moves', 'move', A?.motions), group('Performances', 'play', A?.performances)), moving = () => o.what === 'move', acts = () => o.what === 'say' || moving() && o.move.startsWith('play:'); // these take as long as they take
  const rows = { what: A && row('what', 'What happens', [['say', 'Speak'], ['move', 'Act'], ['still', 'As they are']], 3), round: row('round', 'Camera', [[false, 'Stands still'], [true, 'Goes round']], 2), secs: row('secs', 'Seconds', [[5, '5'], [10, '10'], [20, '20'], [30, '30']], 4), shape: row('shape', 'Shape', [['wide', 'Wide'], ['square', 'Square'], ['tall', 'Tall']], 3), size: row('size', 'Size', [[1080, 'Full HD'], [720, 'HD, quicker']], 2) };
  const note = h('p.note'), go = h('button.main.wide', { onclick: () => make() }, 'Make the video'), form = h('div', null, rows.what?.el, line, pick, rows.round.el, rows.secs.el, rows.shape.el, rows.size.el, note, go), st = h('p.pstate', { role: 'status' }), bar = h('div.bar', { role: 'progressbar', 'aria-label': 'Making the video', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')), part = h('button', { onclick: () => { enough = true; part.disabled = true; } }, 'Keep what is done'), halt = h('button', { onclick: () => ctl?.abort() }, 'Cancel'), work = h('div', { hidden: true }, st, bar, h('div.btns', null, part, halt)), pop = h('div.pop', { id: 'film', role: 'dialog', 'aria-label': 'Save video', hidden: true }, form, work); button.setAttribute('aria-controls', 'film'); document.getElementById('photo').after(pop);
  /** Width and height in pixels; the recorder needs them to divide by 8 and 4. */
  const dims = () => { const s = o.size, l = Math.round(s * 16 / 9 / 8) * 8; return { wide: [l, s], square: [s, s], tall: [s, l] }[o.shape] || [l, s]; };
  function sync() {
    if (document.activeElement !== line) line.value = app.saved.line || ''; line.hidden = o.what !== 'say'; if (![...pick.options].some(x => x.value === o.move)) o.move = pick.options[0]?.value || ''; pick.value = o.move; pick.hidden = !moving(); rows.secs.el.hidden = acts(); for (const r of Object.values(rows)) r?.sync(); go.disabled = o.what === 'say' && !line.value.trim();
    const [w, hh] = dims(); note.textContent = `${w} × ${hh} pixels. ${acts() ? 'The video lasts as long as they need. ' : ''}It is made picture by picture, which can take a while${acts() ? ', and without sound until it is done' : ''}.`;
  }
  const show = v => { if (v === open || ctl) return; open = v; pop.hidden = !v; button.setAttribute('aria-expanded', v); if (v) { sync(); downloads(); } };
  addEventListener('pointerdown', e => { if (open && !ctl && !pop.contains(e.target) && !button.contains(e.target)) show(false); }); pop.addEventListener('keydown', e => { if (e.key === 'Escape' && !ctl) { show(false); button.focus(); } });
  // while the film is being made nothing else may start: no shortcuts, no dropped or pasted pictures; leaving the page asks first
  const shut = e => { if (e.type === 'keydown') { if (e.key === 'Escape') ctl?.abort(); e.stopImmediatePropagation(); /* the buttons in the box still answer to their keys */ return; } e.stopImmediatePropagation(); e.preventDefault(); };
  const guard = on => { for (const t of ['keydown', 'dragenter', 'dragover', 'drop', 'paste', 'beforeunload']) (on ? addEventListener : removeEventListener)(t, shut, true); document.getElementById('actions').inert = on; };
  const say = (text, f) => { st.textContent = text; if (f != null) { bar.firstChild.style.transform = `scaleX(${clamp(f)})`; bar.setAttribute('aria-valuenow', Math.round(clamp(f) * 100)); } };

  async function make() {
    go.disabled = true; try { await S.idle(); } finally { go.disabled = false; } if (ctl || !open) return; // never two people in one film
    const [W, H] = dims(), P = E.params, a = P.acting, stop = (ctl = new AbortController()).signal, sound = new FilmSound(), keep = { scale: P.scale, hairSamples: P.hairSamples, shadowSize: P.shadowSize }, was = a && { feeling: a.feeling }, cam = rig.save(), halted = () => { if (stop.aborted) throw stop.reason; }; let tape = null, out = null, err = null, awake = null, said = null; enough = false;
    /** Moves everything on by one thirtieth of a second and draws it, in the size of the film whatever the window does meanwhile. */
    const step = dt => { if (gl.isContextLost()) throw new Error('graphics context lost'); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } rig.rect = { x: 0, y: 0, w: W, h: H }; rig.size = { w: W, h: H }; rig.update(dt); E.render(dt); };
    form.hidden = true; work.hidden = false; part.hidden = true; part.disabled = false; say('Getting ready…', 0); app.paused = true; app.lock(true, W / H); guard(true); S.frozen = S.full(); halt.focus(); navigator.wakeLock?.request('screen').then(w => { ctl ? awake = w : w.release(); }, () => {});
    try {
      A?.stop(); A?.talk?.through(sound); rig.go({}, 0); Object.assign(P, { scale: 1, hairSamples: 4, shadowSize: Math.max(P.shadowSize, 2048) }); await breathe(); tape = await recorder(gl, canvas, W, H, FPS); if (!tape) throw friendly('This browser cannot make videos. Try a newer one.'); halted();
      const [kind, id] = o.what === 'move' ? o.move.split(/:(.*)/) : [o.what, '']; if (kind === 'feeling' && a) { if (a.feeling === id) a.feeling = 'Neutral'; A.begun = false; /* starts from rest, or the change could not be seen */ }
      step(1 / FPS); /* in the new shape the floor may come into view; settled() waits for its picture */ await E.settled(20000); halted(); A?.blinker?.wake?.(); E.reset = true; for (let i = 0; i < BEFORE; i++) { sound.t += 1 / FPS; step(1 / FPS); await breathe(); halted(); }
      // ---- the sound is made first and with the clock standing, so there are no gaps where this computer had to think
      const begin = sound.t + 1 / FPS; let n = Math.round(o.secs * FPS), cue = null; const speaks = kind === 'say' || id === 'speech';
      if (speaks) {
        let over = false, bad = null; said = (kind === 'say' ? A.say(app.saved.line, { voice: a.voice }) : A.play('speech')).then(() => { over = true; }, e => { over = true; bad = e; }); while (!over && !A.talk.whole) { const s = A.status; say(s.busy && s.text || 'Preparing the voice…', s.progress ?? 0); await Promise.race([said, new Promise(r => setTimeout(r, 80))]); halted(); }
        if (!sound.end) throw friendly(A.status.error ? 'The voice could not be loaded, so there is no video. Check the connection and try again.' : A.status.text || 'The voice said nothing. Try another line.'); if (bad) throw bad; n = Math.ceil((sound.end - begin + TAIL) * FPS);
      } else if (kind === 'play') { A.play(id); if (A.clip?.len) n = Math.ceil((A.clip.len + TAIL) * FPS); } else if (kind === 'feeling') cue = () => { a.feeling = id; }; else if (kind === 'move') cue = i => { A.motion(id); const d = A.moves?.at(-1)?.m?.d; if (d) n = Math.max(n, i + Math.ceil((d + .5) * FPS)); };
      // ---- picture by picture
      const yaw = cam.yaw, t0 = performance.now(); part.hidden = false; let i = 0; for (; i < n && !enough; i++) {
        if (S.going || S.hold) { await S.idle(); await E.settled(20000); halted(); rig.go({}, 0); E.reset = true; for (let k = 0; k < BEFORE; k++) { step(1 / FPS); await breathe(); halted(); } } // somebody else has arrived: a clean cut, with everybody dressed, hair at rest and the camera in place
        if (cue && i >= CUE * FPS) { cue(i); cue = null; } if (o.round) { const T = n / FPS, u = i / n; rig.now.yaw = rig.goal.yaw = T >= ROUND ? yaw + 360 * u : yaw - 8 * T * Math.cos(Math.PI * u); }
        sound.t += 1 / FPS; step(1 / FPS); await tape.add(i); halted(); const s = (performance.now() - t0) / 1000; say(`Picture ${i + 1} of ${n}${s > 3 ? `, ${left(s / (i + 1) * (n - i - 1))}` : ''}`, (i + 1) / n);
      }
      part.hidden = true; say('Putting it together…', 0); const P2 = E.people, local = x => P2?.list.find(p => p.id === x?.id)?.local, seconds = i / FPS;
      out = await tape.finish({ sound: await sound.mix(begin, begin + seconds), seconds, note: P2?.current?.local || local(P2?.blended) ? '3D render made with Photohuman' : '', signal: stop, onProgress: f => say('Putting it together…', f) }); halted(); Object.assign(out, { w: W, h: H, seconds });
    } catch (e) { out = null; if (!stop.aborted) { err = e; if (!e.friendly) console.warn(e); } } finally {
      tape?.close(); awake?.release?.(); A?.talk?.through(null); A?.stop(); if (a) a.feeling = was.feeling; Object.assign(P, keep); const back = { ...rig.save(), yaw: cam.yaw }; ctl = null; S.frozen = null; guard(false); app.lock(false); rig.restore(back); rig.go({}, 0); app.paused = false; E.reset = true; form.hidden = false; work.hidden = true; sync(); if (out || stop.aborted) show(false); (out || stop.aborted ? button : go).focus();
    }
    if (err) toast(err.friendly || 'The video could not be finished. Try the smaller size or a shorter one.', 6000); else if (out) result(out); return out;
  }
  function result({ blob, ext, w, h: hh, seconds, rough }) {
    const url = URL.createObjectURL(blob), who = (E.people?.current?.name || 'person').toLowerCase().replace(/[^a-z0-9]+/g, '-'), name = `photohuman-${who}-${w}x${hh}.${ext}`, msg = h('p.note', { role: 'status' }, `${w} × ${hh}, ${seconds < 1.5 ? '1 second' : `${Math.round(seconds)} seconds`}, ${(blob.size / 1e6).toFixed(1)} MB.${ext === 'webm' ? ' This browser makes WebM files, which not every program can open.' : ''}${rough ? ' The computer was too busy, so it may stutter. Close other programs and try again.' : ''}`);
    const save = h('button.main', { onclick: async () => { save.disabled = true; msg.textContent = 'Saving…'; const r = await saveFile(blob, name); save.disabled = false; msg.textContent = { saved: 'Saved.', started: 'The download has started.', unsure: 'If no download appears, open Photohuman in a tab of its own and try again.', declined: 'Not saved.', failed: 'Saving is not available here. Open Photohuman in a tab of its own and try again.' }[r]; } }, 'Save video');
    const d = h('dialog.result', { 'aria-label': 'Finished video' }, h('video', { src: url, controls: true, loop: true, playsInline: true, width: w, height: hh }), h('footer', null, msg, h('div', null, save, h('button', { onclick: () => d.close() }, 'Close')))); d.addEventListener('close', () => { d.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); button.focus(); }); document.body.append(d); d.showModal(); save.focus();
  }
  return { get busy() { return !!ctl; }, options: o, toggle: () => show(!open), close: () => show(false), make, cancel: () => ctl?.abort(), enough: () => { enough = true; } };
}
