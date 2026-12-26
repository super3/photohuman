// Acting tab: the speech box, voices, progress, and the video input; everything else comes from the controls the acting module registers.
import { h, toast, quarters } from './dom.js';
import { group, choice, action, fromControl } from './widgets.js';
const MAX = 2000, label = x => typeof x === 'string' ? x[0].toUpperCase() + x.slice(1) : x.label || x.name || x.id, val = x => typeof x === 'string' ? x : x.id ?? x.value ?? x.name;
/** What the acting module can do, whatever it calls it. */
export function actingApi(E) {
  const A = E.acting; return A ? { A, say: (t, o) => A.say(t, o), stop: () => A.stop(), fetchVoice: v => A.fetchVoice(v), video: f => A.useVideo(f), motion: m => A.motion(m), voices: A.voices, status: () => A.status } : null;
}
export function actingTab({ engine: E, store: S, app, auto, used, controls }) {
  const api = actingApi(E); if (!api) return [h('p.note.empty', null, 'The acting part could not be loaded. Reload the page to try again.')]; const out = [], find = r => controls.find(c => r.test(c.key || '') || r.test(c.label || ''));
  if (api.say) {
    const box = h('textarea', { id: 'line', rows: 3, placeholder: 'Type what they should say, in English', 'aria-label': 'What they should say', value: app.saved.line || '', oninput: () => { api.fetchVoice?.(S.get('acting.voice')); shorten(); app.saved.line = box.value; S.save(); sync(); } }), st = h('p.note.status'), said = h('p.quiet', { role: 'status', 'aria-live': 'polite' }), prog = h('div.bar', { hidden: true }, h('i')); let running = false;
    /** The voice reads a page at most; longer text ends with the last whole sentence that fits. */
    const shorten = () => { const t = box.value; if (t.length <= MAX) return; const c = t.slice(0, MAX), e = Math.max(...['. ', '! ', '? ', '\n'].map(x => c.lastIndexOf(x))); box.value = c.slice(0, e > MAX * .6 ? e + 1 : MAX); toast(`Up to ${MAX.toLocaleString('en')} characters at a time. The rest was left out.`, 6000); };
    const vc = controls.find(c => /voice/i.test(c.key || '')); let voice; if (vc) { used.add(vc); voice = fromControl(S, E, { ...vc, label: '', name: 'Voice' }); } else if (api.voices.length) { app.saved.voice ??= val(api.voices[0]); voice = choice(S, { name: 'Voice', options: api.voices.map(v => ({ value: val(v), label: label(v), hint: v.hint })), get: () => app.saved.voice, set: v => { app.saved.voice = v; S.save(); }, cols: 3 }); }
    const like = h('p.note'), mark = voice.sync; voice.el.append(like); voice.sync = () => { mark(); const t = vc.options.find(o => o.value === S.get(vc.key))?.hint || ''; if (like.textContent !== t) like.textContent = t; }; // what the chosen voice is like, also for those who cannot hover
    const go = h('button.wide', { onclick: async () => { if (running) { api.stop(); return; } const t = box.value.trim(); if (!t) { box.focus(); toast('Type something for them to say first.'); return; } running = true; sync(); try { await api.say(t, { voice: S.get('acting.voice') }); } catch (e) { if (e?.name !== 'AbortError') { console.warn(e); st.textContent = 'That could not be spoken. Try a shorter line or another voice.'; err = true; } } finally { running = false; sync(); } } }, 'Say it'); let err = false;
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go.click(); } });
    const sync = () => { voice?.sync(); const s = api.status(); go.textContent = running ? 'Stop' : 'Say it'; go.disabled = !running && !box.value.trim(); if (s.text) err = false; if (!err && st.textContent !== s.text) st.textContent = s.text; const p = s.progress; prog.hidden = !(running && p > 0 && p < 1); if (!prog.hidden) prog.firstChild.style.transform = `scaleX(${p})`; };
    /** What the line above says, for people who listen: a new text at once, the same one with another number at every quarter. */
    let was = '', part; const tell = () => { const t = st.textContent, plain = t.replace(/\s*\d+ ?%/, ''); if (plain !== was) { was = plain; part = quarters(said); said.textContent = ''; } if (t) part(api.status().progress || 0, t); };
    out.push(group('Say something', [box, voice, go, prog, st, said, { sync() { sync(); tell(); } }]));
  }
  const f = h('input', { type: 'file', accept: 'video/*', hidden: true, id: 'facevideo', onchange: async () => { const x = f.files[0]; f.value = ''; if (!x) return; try { await api.video(x); } catch (e) { console.warn(e); toast(e?.friendly || 'No face could be followed in that video. Try one with the face large and well lit.'); } } }), vid = h('div', null, f, h('button.wide', { onclick: () => f.click(), title: 'The person copies the face in a video from your device. The video stays on your device.' }, 'Use a video of a face…'));
  const rest = auto(); rest.find(g => g.el.querySelector('h3')?.textContent === 'Performances')?.el.append(vid); return [...out, ...rest];
}
/** Alive toggle and the motions for the bar over the picture. */
export function barActions(E, S) {
  const api = actingApi(E); if (!api) return { alive: null, motions: [] };
  const motions = [['Shake head', 'shake'], ['Nod', 'nod'], ['Hair flip', 'flip'], ['Twist', 'twist', true], ['Turn around', 'turn', true], ['Raise arms', 'raise', true]].map(([label, id, body = false]) => ({ label, body, run: () => api.motion(id) }));
  return { alive: { get: () => !!S.get('acting.alive'), set: v => S.edit('acting.alive', v) }, motions };
}
