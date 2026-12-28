// The tab "Moves" and all that belongs to somebody who moves: walking to a clicked place, a closer look at what is clicked, pause and half speed in the bar, the plain studio in place of a room, room for the camera.
// For as long as the tab is open or somebody moves they wear white sport clothes, so that one sees the body move.
// Nothing of it is saved and nothing of it can be undone: after a reload they stand, in the clothes and the room that were chosen. src/motion.js moves the body.
import { h, icon, toast, calm, clamp, media } from './dom.js';
import { group, range, choice, toggle } from './widgets.js';
const NAMES = { stand: 'Stand', walk: 'Walk', run: 'Run', squat: 'Squats', jump: 'Jump', side: 'Side bends', pushup: 'Push-ups', curl: 'Curls', wave: 'Wave' }, MPH = 2.23694;
/** Drawings for the buttons, taken from the movements themselves: the head, the strokes in front and those behind. */
const DRAW = {stand: ['24','7.3','M30.1 24.9L28.4 18.7L27.6 13.3L20.4 13.3L19.6 18.7L17.9 24.9M24 13.3L24 23.3M25.6 40.8L25.8 31.8L26 23.3L22 23.3L22.2 31.8L22.4 40.8',''],walk: ['23.6','8','M26.2 24.5L22.8 19.2L22.5 13L22.8 23.5L20.6 32.3L16 40L19.5 41.2','M21.3 25.6L21.2 19.3L22.5 13M22.8 23.5L26.2 32L28.2 40.8L32 40.4'],run: ['26.2','7.9','M24.4 20.8L19.4 17L24.9 12.8L24.4 23.3L28.5 31.5L29.6 40.4L33.4 40','M30.5 18.7L24.5 18.7L24.9 12.8M24.4 23.3L22.2 32.1L14.6 36.8L16 40.4'],squat: ['23.6','17.9','M33 22.9L26.4 23.2L21.1 22.2L15.5 31.1L24 34.1L18.5 40.9L22.3 41.3','M31.1 22.9L24.9 23.2L21.1 22.2M15.5 31.1L22.9 34.1L17.8 40.9L21.3 41.3'],jump: ['23.7','7.2','M27.6 2.9L26.7 8.4L22.9 11.6L23.7 20.8L24.3 28.8L21.7 36.2L23.8 38.7','M21.2 2.9L22.3 8.4L22.9 11.6M23.7 20.8L22.5 28.8L20.4 36.2L22.2 38.7'],side: ['20.2','9.6','M19.7 3.5L25.1 7.3L26.8 12.4L20.8 16.3L19.9 21.6L18.1 27.9M23.8 14.4L27.2 23.5M28.9 40.8L29.1 31.8L29.2 23.3L25.2 23.8L23 32.1L21.7 40.8',''],pushup: ['41.9','25.3','M37.7 40.1L35.8 35.1L37.2 28.5L26 33L16.2 36.3L6.1 38.4L8.4 41.5','M37.7 40.1L35.8 35.1L37.2 28.5M26 33L16.2 36.3L6.1 38.4L8.4 41.5'],curl: ['22.7','7.3','M28.9 16.3L23.9 18.6L21.7 12.3L22.8 22.7L23.8 31.8L23.1 40.8L26.9 41.1M24.9 16.3h8M24.9 14.3v4M32.9 14.3v4','M25.2 16.3L19.1 18.6L21.7 12.3M22.8 22.7L22.1 31.8L21.7 40.8L24.5 41.1'],wave: ['25.1','7.4','M33 24.8L30.3 18.9L28.7 13.7L21.6 12.4L16.8 13.8L15 7.5M25.2 13L24.6 23.3M26.4 40.8L26.6 31.9L26.6 23.3L22.6 23.3L22.9 31.8L23.2 40.8','']};
const draw = id => { const [x, y, a, b] = DRAW[id]; return `<svg viewBox="0 0 48 43" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path opacity=".5" d="${b}"/><path d="${a}"/><circle cx="${x}" cy="${y}" r="2.9" fill="currentColor" stroke="none"/></svg>`; };
/** What the camera needs beyond a standing body: metres above the head, and whether the body lies. */
const NEED = { jump: [.38, 0], side: [.16, 0], pushup: [0, 1], wave: [.1, 0], up: [.42, 0] };
/** What is looked at when somebody clicks there: whose joints it is made of, metres in view, and the joints whose middle it is. */
const PLACES = [[/^(head|neck|(left|right)_eye)$/, .46, ['head'], .1], [/_(foot|toe_base)$/, .5, ['foot', 'toe_base']], [/_(knee)$/, .72, ['knee', 'foot'], .04], [/_leg$/, .82, ['leg', 'knee']], [/_(elbow|hand)/, .52, ['elbow', 'hand']], [/^(hips|spine_1)$/, .72, ['hips', 'spine_1']], [/./, .74, ['spine_3', 'spine_2'], .06]];
const ROOM = ['wave'];   // what is done in the room they are in: a greeting; for everything else the plain studio takes its place
const BACK = 1.6, FADE = .35, SIDES = ['left_', 'right_'];   // seconds until the room comes back when they stand, and how long the change takes
const CALM = ['curl', 'wave'], DRESS = 'A dress does not follow the legs yet. Choose other clothes to walk.';
export function createMoves({ engine: E, store: S, rig, app }) {
  const M = E.motion, touch = media('(pointer: coarse)').matches, tap = touch ? 'Tap' : 'Click', speeds = {}; if (!M) return { build: () => [h('p.note.empty', null, 'The movements could not be loaded. Reload the page to try again.')], bar: null, tick() { }, sync() { }, shown() { }, get moving() { return false; } };
  let open = false, want = null, turn = 0, to = null, arms = false, kg = 5, told = false, was = false, ring = null, mine = null, k = 0, idle = 9, sporty = true, list = null, widgets = [];
  const st = M.state, going = () => st.moving && (st.id === 'walk' || st.id === 'run'), now = () => want || (st.moving ? st.id : 'stand'), skirt = () => !E.clothes?.lent && !!E.clothes?.worn.some(g => g.def.dress), has = id => id === 'stand' || (!list || list.some(m => m.id === id)) && !(skirt() && !CALM.includes(id)), entry = id => list?.find(m => m.id === id);
  const load = () => M.load().then(() => { list = M.list; sync(); });
  /** Asks for a movement. The one that is running ends when it is asked for again. */
  async function play(id) {
    if (id !== 'stand' && !to && now() === id) id = 'stand'; const my = ++turn; want = id; to = null; pause(false); if (id !== 'walk' && arms) up(false); room(id); sync();
    try { await Promise.all([load(), changed()]); if (my !== turn) return; if (id === 'stand') await M.stop(); else await M.play(id, { speed: speeds[id] ?? null, weight: id === 'curl' ? kg : null }); } catch (e) { console.warn(e); if (my === turn) toast('This movement did not arrive. Check the connection and try again.'); } finally { if (my === turn) { want = null; sync(); } }
  }
  /** Walks to a spot on the floor, [x, z] in metres from where they stand. */
  async function walkTo([x, z]) {
    if (skirt()) return toast(DRESS);
    const my = ++turn, far = Math.hypot(x, z), f = Math.min(1, 9 / far); to = [M.place[0] + x * f, M.place[1] + z * f]; ring = { at: to, t: 0, end: 1e9 }; want = 'walk'; pause(false); if (arms) up(false); room('walk'); sync();
    try { await Promise.all([load(), changed()]); if (my !== turn) return; await M.goTo(to); } catch (e) { console.warn(e); if (my === turn) toast('This movement did not arrive. Check the connection and try again.'); } finally { if (my === turn) { want = to = null; sync(); } }
  }
  const up = on => { arms = on; M.layer('arms_up', on).catch(() => { }); room(now()); }, pause = on => { M.set({ paused: on }); }, slow = on => { M.set({ slow: on }); };
  /** Steps the camera back for what needs more room than a standing body, and looks at somebody on the floor from the side. */
  function room(id) { const [high, long] = arms ? NEED.up : NEED[id] || [0, 0]; rig.need = [high, long]; if (long && rig.view === 'body' && Math.abs(Math.sin(rig.goal.yaw * Math.PI / 180 - (M.r?.p.yaw || 0))) < .5) rig.go({ yaw: rig.ahead('body') }, 1.4); }

  // a click: on the body a closer look, on the floor she walks there
  const free = () => (open || st.moving) && rig.enabled && !rig.crop && !app.build?.active && !app.add?.active;
  rig.ontap = (x, y) => { if (!free()) return false; if (rig.pick(x, y, 12)) { look(rig.at, x, y); return 'look'; } const p = rig.floorAt(x, y); if (p) walkTo(p); return !!p; };
  /** Comes to whoever is looking, or goes away from them: the same with a key. */
  rig.onenter = away => { if (!free()) return false; const y = rig.goal.yaw * Math.PI / 180, d = away ? -2 : 2; walkTo([Math.sin(y) * d, Math.cos(y) * d]); return true; };
  /** Flies to the part of the body that was clicked; a second click there looks at the very point. */
  function look(i, x, y) {
    const H = E.human, I = H.skinI, W = H.skinW; let b = i * 4; for (let q = b + 1; q < i * 4 + 4; q++) if (W[q] > W[b]) b = q; const j = I[b] < H.nJ ? I[b] : H.helpers[I[b] - H.nJ].of, name = H.names[j], [, span, of, more = 0] = PLACES.find(p => p[0].test(name));
    const pair = !H.jointIndex[of[0]] && of[0] !== 'hips', side = /^left/.test(name) ? 0 : 1, gait = going(), all = pair ? (gait && /leg|knee|foot/.test(of[0]) ? SIDES : [SIDES[side]]).flatMap(s => of.map(n => s + n)) : of, p = [0, 0, 0];
    for (const n of all) { const q = H.jointIndex[n], m = H.J[q], r = H.joints.subarray(q * 3, q * 3 + 3); for (let c = 0; c < 3; c++) p[c] += (gait && c === 1 ? r[1] : m[c] * r[0] + m[4 + c] * r[1] + m[8 + c] * r[2] + m[12 + c]) / all.length; } p[1] += more;
    if (rig.here(p, span)) return rig.refocus(x, y); rig.look(p, Math.min(span, rig.goal.span), gait && pair);
  }

  // over the picture
  const pauseB = h('button.square', { 'aria-pressed': 'false', 'aria-label': 'Pause', title: 'Pause', onclick: () => { pause(!M.opts.paused); sync(); } }, icon('pause')), slowB = h('button', { 'aria-pressed': 'false', 'aria-label': 'Half speed', title: 'Half speed', onclick: () => { slow(!M.opts.slow); sync(); } }, h('span', null, 'Half speed'), h('b', { 'aria-hidden': 'true' }, '½×')), bar = h('div.pace', { role: 'group', 'aria-label': 'Movement', hidden: true }, pauseB, slowB);

  // the tab
  const only = (w, when) => { const s = w.sync, o = { el: w.el, sync() { if (!(w.el.hidden = !when())) s(); } }; o.sync(); return o; };
  function build() {
    load().catch(() => { }); const ids = Object.keys(NAMES), moves = choice(S, { name: 'Moves', options: ids.map(id => ({ value: id, label: NAMES[id] })), get: now, set: play, cols: 3, off: id => !has(id) }); moves.buttons.forEach((b, i) => { b.classList.add('drawn', 'figure'); b.insertAdjacentHTML('afterbegin', draw(ids[i])); });
    const speed = range(S, { label: 'Speed, mph', limits: () => { const v = entry(now())?.speeds; return v ? [v[0], v.at(-1)] : [.8, 1.5]; }, step: .05, get: () => speeds[now()] ?? M.r?.p.usual(now() === 'run') ?? 1.2, set: v => { speeds[now()] = v; M.set({ speed: v }); }, isChanged: () => speeds[now()] != null, reset: () => { delete speeds[now()]; M.set({ speed: null }); }, show: v => (v * MPH).toFixed(1), spoken: v => `${(v * MPH).toFixed(1)} miles an hour`, read: t => parseFloat(t.replace(',', '.')) / MPH }), weight = choice(S, { label: 'Weight in each hand', options: [1, 5, 10].map(v => ({ value: v, label: `${v} kg` })), get: () => kg, set: v => { kg = v; M.set({ weight: v }); }, cols: 3 }), arm = toggle(S, { label: 'Arms up', get: () => arms, set: up });
    const dressed = { el: h('p.note', null, 'In a dress they only stand, curl and wave: the cloth does not follow the legs yet.'), sync() { this.el.hidden = !skirt(); } }, walks = () => !to && (now() === 'walk' || now() === 'run') && !!M.r; widgets = [moves, dressed, only(speed, walks), only(arm, () => !to && now() === 'walk'), only(weight, () => now() === 'curl')]; for (const w of widgets) w.sync?.();
    const out = [group('Moves', [...widgets, h('p.note', null, `${tap} the floor to walk there, or the person to look closer.`)]), ...inside(), group('Camera', [toggle(S, { label: 'Circle around', get: () => !!rig.spin, set: v => { rig.spin = v ? 15 : 0; } })])]; if (E.clothes?.lend) out.push(group('Clothes', [toggle(S, { label: 'Sportswear', note: () => sporty ? 'White tank top and shorts' : 'Their own clothes', get: () => sporty, set: v => { sporty = v; wear(); } })]));
    out.push(h('p.note.truth', null, 'Each move is worked out from body weight, joints and muscles. It is not motion capture.')); return out;
  }
  // under the skin: src/muscles.js draws it, the plate over the picture (inside.js) has the same switches
  const V = E.muscles; let bars = true, bench = null, seen = 'skin'; const VIEWS = [['skin', 'Skin'], ['muscles', 'Muscles'], ['bones', 'Bones']];
  const see = v => { if (V.broken) return; V.show(v).catch(() => toast(V.broken ? 'Muscles and bones cannot be shown on this device.' : 'This view could not be loaded. Check the connection and try again.')); };
  const inside = () => !V || V.broken ? [] : [group('Look inside', [choice(S, { name: 'Look inside', options: VIEWS.map(([value, label]) => ({ value, label })), get: () => V.wish, set: see, cols: 3 }), ...[toggle(S, { label: 'Effort panel', get: () => bars, set: v => { bars = v; effort(); } }), { el: h('p.note', null, 'The brighter, the harder a muscle works. An estimate, not a medical measurement.'), sync() { } }].map(w => only(w, () => V.wish === 'muscles'))])];
  /** The effort is worked out, and the panel is there, while the muscles are to be seen. */
  async function effort() {
    const on = V.wish === 'muscles'; if (on !== (seen === 'muscles')) { seen = V.wish; M.watch(on).catch(e => console.warn(e)); } if (!on || !bars) { bench?.show(false); return app.relayout?.(); }
    try { const { EffortPanel } = await import('./effort.js'); bench ||= new EffortPanel(document.getElementById('stage')); bench.show(V.wish === 'muscles' && bars); app.relayout?.(); } catch (e) { console.warn(e); }
  }
  V?.on(effort);
  /** Sport clothes while the tab is open or somebody moves, and their own again after it. */
  function wear() { const on = sporty && (open || st.moving || !!want && want !== 'stand'); if (E.clothes?.lend && E.clothes.lent !== on) E.clothes.lend(on); }
  /** Nobody sets off before the clothes are on, but nobody waits for them for long either. */
  const changed = () => { wear(); return Promise.race([E.clothes?.busy?.(), new Promise(r => setTimeout(r, 2500))]); };
  S.on(k => { if (E.clothes?.lent && /^clothes\.(?!moving)/.test(k || '')) { sporty = false; wear(); } });   // whoever chooses clothes meanwhile wants to see them

  /** Called when a tab is opened: the camera shows the whole body for this one, see main.js. */
  function shown(on) { if (on === open) return; open = rig.whole = on; app.relayout?.(); if (on) { rig.warm?.(); load().catch(() => { }); lights(); } else if (!st.moving) home(); wear(); sync(); }
  /** Somebody who has stopped after the tab was left faces the front again. */
  function home() { rig.spin = 0; if (M.r?.p.yaw && Math.abs(M.r.p.yaw) > .03) M.face(0).catch(() => { }); }
  function sync() { const on = st.moving && !(want === 'stand' && !M.opts.paused); bar.hidden = !on; document.documentElement.classList.toggle('moving', on); pauseB.setAttribute('aria-pressed', M.opts.paused); slowB.setAttribute('aria-pressed', M.opts.slow); }
  M.on('change', sync);

  /** The studio's own light, src/motion/studio.js: fetched and made ready with the tab. Without it the room goes on lighting them. */
  let light = null, lit = 0, held = false; const lights = () => light ||= import('../motion/studio.js').then(async m => { const l = new m.Light(E); await l.load(); return light = l; }).catch(e => { console.warn('studio light: ' + e.message); setTimeout(() => { light = null; }, 6000); return null; });
  /** The plain studio while somebody moves in a photographed room, with a light that shows the shape of the body, and lines on a plain background, so that the walking can be seen. */
  function studio(dt) {
    if (E.photo) return; const g = held || st.moving && !ROOM.includes(now()) || !!to; idle = g ? 0 : idle + dt; const on = g || k > 0 && idle < BACK, s = calm.matches ? 1 : dt / FADE; k = clamp(k + clamp((on ? 1 : 0) - k, -s, s)); if (g) lights();
    if (light?.mix) { const to = V && V.wish !== 'skin' ? 0 : k; if (lit || to) light.mix(lit = clamp(lit + clamp(to - lit, -s, s))); } /* muscles and bones have a light of their own */ if (!k) { if (mine) { if (E.stage === mine) E.stage = null; mine = null; } return; }
    const P = E.params, roomy = P.backdrop === 'room', c = P.backdropColor, dark = !roomy && (c[0] + c[1] + c[2]) * P.exposure < .75; mine ||= { color: [0, 0, 0], line: [1, 1, 1], gap: 1, mix: 0, ring: null }; E.stage = mine; mine.mix = roomy ? k : 0;
    if (g && roomy && !told && (!V || V.wish === 'skin')) { told = true; toast(`A plain studio while they ${{ walk: 'walk', run: 'run' }[now()] || 'move'}.`, 5000); }
    const L = E.ground?.c?.uGndE, b = L ? clamp(Math.sqrt((L[0] + L[1] + L[2]) / 3 / .8), .5, 1.12) : 1; for (let i = 0; i < 3; i++) { mine.color[i] = WALL[i] * b / Math.max(.05, P.exposure); mine.line[i] = 1 + ((dark ? 1.5 : .9) - 1) * k; }
    if (ring) { ring.t += dt; const d = Math.hypot(ring.at[0] - M.place[0], ring.at[1] - M.place[1]); if (ring.end > 1e8 && (!to || d < .35 || ring.t > 2.4)) ring.end = ring.t; const a = clamp(ring.t / .15) * clamp(1 - (ring.t - ring.end) / .5); if (a <= 0 && ring.t > ring.end) ring = null; mine.ring = ring && [...ring.at, .2 + .1 * Math.exp(-ring.t * 7), a]; } else mine.ring = null;
  }
  /** Once a picture, before the camera. */
  function tick(dt) { if (bench?.on && M.effort) bench.update(M.effort, dt); if (!M.r && !want && !held) return; if (st.moving && skirt() && !CALM.includes(st.id) && now() !== 'stand') play('stand'); /* put on while they walk */ studio(dt); if (was && !st.moving) { if (now() !== 'stand') return; /* only between two movements */ rig.need = [0, 0]; if (M.opts.paused || M.opts.slow) M.set({ paused: false, slow: false }); if (arms) up(false); if (!open) home(); wear(); sync(); } was = st.moving; }
  return { build, bar, tick, sync, shown, play, walkTo, /** The studio stays, whether they move or not: for films. */ keep(on = true) { held = on; }, get moving() { return st.moving || !!want; } };
}
const WALL = [.222, .212, .199];   // the light that the last pass turns into a middle grey, a little warm: darker than white cloth in the light, lighter than its dark side
