// The settings panel: tabs, their contents (built the first time a tab is opened) and the footer with undo, redo and reset.
import { h, icon, toast } from './dom.js';
import { group, range, choice, toggle, color, action, fromControl, lampPad } from './widgets.js';
import { actingTab } from './talk.js';
import { createTattoo } from './tattoo.js';
import { POSES, KEYS as POSE, full, mirror } from '../acting/pose.js';
import { feet, spoken, parseHeight, heights, BUILDS, SEATS, SEAT_WORDS, BUSTS, BUST_WORDS, WORDS as BODY } from './body.js';
const LOOK = ['Face', 'Body', 'Skin', 'Eyes', 'Hair', 'Clothes'], TOP = ['People', 'Look', 'Pose', 'Acting', 'Light']; // what somebody looks like has a row of its own, shown under Look
export const TABS = TOP.flatMap(t => t === 'Look' ? LOOK : t);
const FACE = { Head: { masculine: 'Masculine', faceWidth: 'Width', faceLength: 'Length', foreheadHeight: 'Forehead height', foreheadSlope: 'Forehead slope', cheekbones: 'Cheekbones', cheeks: 'Cheeks' }, Brow: { browHeight: 'Height', browRidge: 'Ridge' }, Eyes: { eyeSize: 'Size', eyeSpacing: 'Spacing', eyeTilt: 'Tilt' }, Nose: { noseLength: 'Length', noseWidth: 'Width', noseBridge: 'Bridge', noseTip: 'Tip', noseTurn: 'Turned up' }, Mouth: { mouthWidth: 'Width', upperLip: 'Upper lip', lowerLip: 'Lower lip', lipForward: 'Lips forward' }, 'Jaw and chin': { jawWidth: 'Jaw width', chinHeight: 'Chin height', chinWidth: 'Chin width', chinForward: 'Chin forward' }, Ears: { earSize: 'Size', earAngle: 'Stick out' } };
const words = s => { s = s.replace(/([A-Z_])/g, ' $1').replace(/_/g, '').toLowerCase().trim(); return s[0].toUpperCase() + s.slice(1); };

export function createPanel({ engine: E, store: S, rig, quality, app }) {
  const el = document.getElementById('panel'), top = document.getElementById('toptabs'), look = document.getElementById('looktabs'), body = document.getElementById('tabbody'), tabs = {}, btn = {}; let cur = null, seen = LOOK[0];
  const ctl = (tab, group_) => (E.controls || []).filter(c => c.tab?.toLowerCase() === tab.toLowerCase() && (!group_ || c.group === group_)), used = new Set();
  /** Groups the controls that modules registered for a tab, in the order they appear. */
  const auto = tab => { const by = new Map(); for (const c of ctl(tab)) { if (used.has(c) || (c.type === 'choice' && c.options?.length < 2)) continue; const x = /^clothes\.(top|bottom)$/.test(c.key || '') ? { ...c, off: v => v === 'none' && !!E.people?.current?.local } : c, w = fromControl(S, E, c.type === 'choice' && c.label === c.group ? { ...x, label: '', name: c.label } : x); const g = (c.group || '').replace(/\bColor/, 'Color'); if (w) (by.get(g) || by.set(g, []).get(g)).push(w); } return [...by].map(([g, w]) => group(g, w)); };
  const sliders = (names, kind, groups) => { const seen = new Set(), out = []; for (const g in groups) { const w = Object.keys(groups[g]).filter(n => names.includes(n)).map(n => (seen.add(n), kind === 'body' && n === 'height' && tall ? height() : range(S, { key: `${kind}:${n}`, label: groups[g][n], min: -1, max: 1, step: .01, ...(kind === 'body' && n === 'figure' ? { ends: ['Feminine', 'Masculine'], spoken: v => Math.abs(v) < .05 ? 'In between' : `${Math.round(Math.abs(v) * 100)} percent ${v < 0 ? 'feminine' : 'masculine'}` } : {}) }))); if (w.length) out.push(group(g, w)); } const rest = names.filter(n => !seen.has(n)); if (rest.length) out.push(group('More', rest.map(n => range(S, { key: `${kind}:${n}`, label: words(n), min: -1, max: 1, step: .01 })))); return out; };
  const empty = t => h('p.note.empty', null, t);

  const tattoo = app.tattoo = createTattoo({ engine: E, store: S, rig, app });
  const BUILD = {
    Skin: () => { const L = auto('Skin'); if (tattoo) L.splice(1, 0, tattoo.build()); return L; },
    People: () => [app.people.build(), ...auto('People'), group('Behind the picture', [h('p.note', null, 'Watch the bare mesh turn into this person, layer by layer.'), action('How a person comes together', () => app.buildup(), { icon: 'play', className: 'wide' })])],
    Face: () => [...sliders(E.human.meta.faceSliders, 'face', FACE), ...auto('Face')], Body: () => { const has = Object.keys(BUST_WORDS).every(n => E.human.meta.bodySliders.includes(n)); return [builds(), ...sliders(E.human.meta.bodySliders.filter(n => !SEAT_WORDS[n] && !(has && BUST_WORDS[n])), 'body', BODY), seats(), has && busts(), ...auto('Body')]; },
    Pose: () => ctl('Pose').length ? [poses(), ...auto('Pose')] : [],
    Acting: () => actingTab({ engine: E, store: S, app, auto: () => auto('Acting'), used, controls: ctl('Acting') }), Light: light, Clothes: () => { const g = [glasses(), earrings()], L = auto('Clothes'); L.splice(1, 0, ...g); return L.filter(Boolean); /* right after the top: these show in a portrait */ },
  };
  const tall = heights(E.human), INCH = .0254;
  /** Height in whole inches. The body measures itself, so the number follows the other sliders too. */
  function height() {
    let k = -1, lim; const limits = () => { const v = E.human.shapeVersion | 0; if (!lim || k !== v) { k = v; const [a, b] = tall.range(); lim = [Math.ceil(a / INCH - .01), Math.floor(b / INCH + .01)]; } return lim; }, key = 'body:height';
    return range(S, { key, label: 'Height', limits, step: 1, digits: 0, get: () => tall.get() / INCH, set: v => { S.mark(key); tall.set(v * INCH); S.emit(key); S.save(); }, isChanged: () => S.changed(key), reset: () => S.reset([key]), show: v => feet(v * INCH), spoken: v => spoken(v * INCH), read: t => parseHeight(t) / INCH, bad: 'Type a height such as 5′10″, 70 in or 178 cm.', outside: (a, b) => `Heights here go from ${feet(a * INCH)} to ${feet(b * INCH)}.`, hint: 'You can also type a height such as 5′10″ or 178 cm' });
  }
  /** Whole poses to start from; one step for undo. Whoever is seen from close by steps back into the picture. */
  function poses() {
    const now = () => Object.fromEntries(POSE.map(k => [k, S.get('pose.' + k)])), put = p => { S.batch(Object.fromEntries(Object.entries(p).map(([k, v]) => ['pose.' + k, v]))); if (rig.view === 'face') rig.setView('body'); }, same = (a, b) => POSE.every(k => Math.abs(a[k] - b[k]) < .006), names = Object.keys(POSES), all = names.map(n => full(POSES[n]));
    return group('Start from', [choice(S, { name: 'Pose', options: names.map(n => ({ value: n, label: n })), get: () => { const p = now(), i = all.findIndex(q => same(p, q) || same(p, mirror(q))); return names[i] ?? null; }, set: n => put(full(POSES[n])), cols: 2 }), action('Mirror the pose', () => put(mirror(now())), { className: 'wide' })]);
  }
  /** Starting points for the whole build; one step for undo. */
  function builds() {
    const has = E.human.meta.bodySliders, set = n => Object.entries(BUILDS[n]).filter(([k]) => has.includes(k)), is = n => set(n).every(([k, v]) => Math.abs(S.get('body:' + k) - v) < .006); return group('Start from', [choice(S, { name: 'Start from', options: Object.keys(BUILDS).map(n => ({ value: n, label: n })), get: () => Object.keys(BUILDS).find(is) ?? null, set: n => S.batch(Object.fromEntries(set(n).map(([k, v]) => ['body:' + k, v]))), cols: 3 })]);
  }
  /** The outline at the back: named shapes, then the three sliders behind them. */
  function seats() {
    const names = Object.keys(SEAT_WORDS).filter(n => E.human.meta.bodySliders.includes(n)); if (!names.length) return null; const is = n => names.every(k => Math.abs(S.get('body:' + k) - SEATS[n][k]) < .006);
    const g = group('Seat and hip shape', [choice(S, { name: 'Seat and hip shape', options: Object.keys(SEATS).map(n => ({ value: n, label: n })), get: () => Object.keys(SEATS).find(is) ?? null, set: n => S.batch(Object.fromEntries(names.map(k => ['body:' + k, SEATS[n][k]]))), cols: 3 }), ...names.map(n => range(S, { key: 'body:' + n, label: SEAT_WORDS[n][0], hint: SEAT_WORDS[n][1], min: -1, max: 1, step: .01 }))]);
    const sync = () => { for (const w of g.items) w.sync(); }; sync(); return { el: g.el, sync };
  }
  /** The shape of the bust: named shapes, then size, height, width and firmness. */
  function busts() {
    const names = Object.keys(BUST_WORDS).filter(n => E.human.meta.bodySliders.includes(n)); if (names.length < 4) return null; const is = n => names.every(k => Math.abs(S.get('body:' + k) - BUSTS[n][k]) < .006);
    const g = group('Bust shape', [choice(S, { name: 'Bust shape', options: Object.keys(BUSTS).map(n => ({ value: n, label: n })), get: () => Object.keys(BUSTS).find(is) ?? null, set: n => S.batch(Object.fromEntries(names.map(k => ['body:' + k, BUSTS[n][k]]))), cols: 3 }), ...names.map(n => range(S, { key: 'body:' + n, label: BUST_WORDS[n][0], hint: BUST_WORDS[n][1], min: n === 'bustHeight' || n === 'bustFirm' ? -.5 : -1, max: 1, step: .01 }))]);
    const sync = () => { for (const w of g.items) w.sync(); }; sync(); return { el: g.el, sync };
  }
  /** Drawn outlines to pick from; colour, size and tint show up once somebody wears a pair. */
  function glasses() {
    const cs = ctl('Clothes', 'Glasses'), [first, ...more] = cs; if (!first) return null; cs.forEach(c => used.add(c)); E.glasses?.warm(); const col = v => first.options.find(o => o.value === v)?.natural, pick = v => S.batch({ [first.key]: v, ...(S.get('glasses.color') === col(S.get(first.key)) ? { 'glasses.color': col(v) } : {}) }); /* a colour nobody has touched follows the style: aviators start in gold */ const style = fromControl(S, E, { ...first, label: '', name: 'Glasses', cols: 3, set: pick }), rest = more.map(c => fromControl(S, E, c)), inner = h('div.sub', null, rest.map(w => w.el)), tint = rest.find(w => w.key === 'glasses.tintColor');
    style.buttons.forEach((b, i) => { b.classList.add('drawn'); if (first.options[i].draw) b.insertAdjacentHTML('afterbegin', first.options[i].draw); }); const sync = () => { style.sync(); inner.hidden = S.get(first.key) === 'none'; if (inner.hidden) return; if (tint) tint.el.hidden = !(S.get('glasses.tint') > 0); for (const w of rest) w.sync(); }; sync(); return group('Glasses', [{ el: style.el, sync }, { el: inner, sync() { } }]);
  }
  /** Small drawings to pick from; metal and size show up once somebody wears a pair. */
  function earrings() {
    const cs = ctl('Clothes', 'Earrings'), [first, ...more] = cs; if (!first) return null; cs.forEach(c => used.add(c)); E.earrings?.warm(); const style = fromControl(S, E, { ...first, label: '', name: 'Earrings', cols: 4 }), rest = more.map(c => fromControl(S, E, c)), inner = h('div.sub', null, rest.map(w => w.el));
    style.buttons.forEach((b, i) => { b.classList.add('drawn', 'small'); if (first.options[i].draw) b.insertAdjacentHTML('afterbegin', first.options[i].draw); }); const sync = () => { style.sync(); inner.hidden = S.get(first.key) === 'none'; if (!inner.hidden) for (const w of rest) w.sync(); }; sync(); return group('Earrings', [{ el: style.el, sync }, { el: inner, sync() { } }]);
  }
  function light() {
    const envs = E.env.list.map(x => ({ value: x.id, label: x.label, thumb: `${E.base}env/thumbs/${x.id}.jpg` })), place = choice(S, { key: 'env', name: 'Place', options: envs, cols: 2 }), ps = place.sync; let bz; place.sync = () => { ps(); const b = !!S.envBusy; if (b !== bz) { bz = b; place.buttons.forEach((x, i) => x.classList.toggle('loading', b && envs[i].value === S.get('env'))); } };
    const lamp = (k, name) => { const inner = h('div.sub', null), ws = [lampPad(S, k, () => rig.now), range(S, { key: k + '.power', label: 'Power', min: 0, max: 10, step: .05 }), range(S, { key: k + '.size', label: 'Softness', min: .5, max: 30, step: .5, show: v => v.toFixed(1), hint: 'Bigger lamps give softer shadows' }), range(S, { key: k + '.warm', label: 'Warmth', min: -1, max: 1, step: .01 })]; for (const w of ws) inner.append(w.el); const t = toggle(S, { key: k + '.on', label: name, onchange: v => { inner.hidden = !v; } }); return [t, { el: inner, sync() { if (!inner.hidden) for (const w of ws) w.sync(); } }]; };
    const plainBox = h('div', null), swat = choice(S, { key: 'backdropColor', label: 'Color', options: [[.032, .036, .042, 'Charcoal'], [.11, .115, .12, 'Slate'], [.34, .34, .34, 'Gray'], [.82, .82, .8, 'White'], [.09, .13, .17, 'Ink blue'], [.16, .19, .13, 'Moss'], [.3, .15, .1, 'Clay'], [.34, .26, .18, 'Sand']].map(([r, g, b, label]) => ({ value: [r, g, b], label, swatch: [r, g, b].map(x => Math.pow(x, 1 / 2.2)) })) }); plainBox.append(swat.el);
    
    return [group('Place', [place, range(S, { key: 'envYaw', label: 'Turn the room', min: -180, max: 180, step: 1, digits: 0, show: v => `${Math.round(v)}°` }), range(S, { key: 'envIntensity', label: 'Room light', min: 0, max: 2.5, step: .01 }), range(S, { key: 'exposure', label: 'Brightness', min: .2, max: 3, step: .01 })]),
      group('Lamps', [...lamp('key', 'Key lamp'), ...lamp('rim', 'Rim lamp')]),
      group('Background', [choice(S, { key: 'backdrop', name: 'Background', options: [{ value: 'room', label: 'The room' }, { value: 'plain', label: 'Plain color' }], set: v => { S.edit('backdrop', v); }, cols: 2 }), { el: plainBox, sync() { plainBox.hidden = S.get('backdrop') === 'room'; swat.sync(); } }]),
      group('Lens', [range(S, { key: 'lens', label: 'Length', min: 24, max: 135, step: 1, digits: 0, show: v => `${Math.round(v)} mm`, hint: 'Longer lenses flatten the face; the framing stays the same' }), range(S, { key: 'aperture', label: 'Lens blur', min: 0, max: 60, step: .5, show: v => `${v.toFixed(v % 1 ? 1 : 0)} mm`, hint: 'Opening of the lens' })]),
      group('Finish', [['contrast', 'Contrast', .7, 1.6], ['saturation', 'Color', 0, 1.8], ['warmth', 'Warmth', -1, 1], ['bloom', 'Glow', 0, .4], ['vignette', 'Dark corners', 0, 1], ['grain', 'Grain', 0, .2], ['sharpen', 'Sharpness', 0, 1]].map(([key, label, min, max]) => range(S, { key, label, min, max, step: .005 }))), ...auto('Light'),
      group('Preview quality', [choice(S, { name: 'Preview quality', options: ['auto', 'low', 'medium', 'high'].map(v => ({ value: v, label: words(v) })), get: () => quality.mode, set: v => { quality.set(v); app.relayout(); S.save(); }, cols: 4 }), h('p.note', null, 'Auto keeps motion smooth. Photos always render at full quality.')])];
  }
  // what a pasted or saved setting may be; a colour with its own picker is free
  S.ranges = {}; S.renamed = {}; S.options = { env: new Set(E.env.list.map(x => x.id)), backdrop: new Set(['room', 'plain']) };
  for (const c of E.controls || []) if (c.renamed) S.renamed[c.key] = c.renamed; // choices an earlier version called something else
  for (const c of E.controls || []) if (c.key && c.type === 'range') S.ranges[c.key] = c; else if (c.key && c.type === 'choice' && c.options?.every(x => typeof x.value !== 'object') && !E.controls.some(x => x.key === c.key && x.type === 'color')) S.options[c.key] = new Set([...c.options.map(x => x.value), S.get(c.key)]);

  const keysOf = t => ({ Face: E.human.meta.faceSliders.map(n => 'face:' + n), Body: E.human.meta.bodySliders.map(n => 'body:' + n), Light: [...Object.keys(S.scene), 'lens'], Skin: tattoo?.keys || [] })[t] || []; const resetKeys = t => [...keysOf(t), ...ctl(t).map(c => c.key).filter(Boolean)];
  const undo = h('button.plain', { 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', onclick: () => S.undo() }, icon('undo')), redo = h('button.plain', { 'aria-label': 'Redo', title: 'Redo (Shift+Ctrl+Z)', onclick: () => S.redo() }, icon('redo')), reset = h('button.plain.text', { onclick: () => { S.reset(resetKeys(cur)); toast(`${cur} settings are back to where they started. Undo brings yours back.`); btn[cur].focus({ preventScroll: true }); } }, 'Reset all');
  document.getElementById('panelfoot').append(undo, redo, h('span.gap'), reset);
  const of = t => LOOK.includes(t) ? 'Look' : t, mark = (t, on) => { const b = btn[t]; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; };
  for (const [row, names] of [[top, TOP], [look, LOOK]]) {
    for (const t of names) row.append(btn[t] = h('button', { role: 'tab', id: 'tab-' + t.toLowerCase(), 'aria-controls': t === 'Look' ? 'looktabs' : 'tabbody', 'aria-selected': 'false', tabIndex: -1, onclick: () => { show(t); app.sheet?.nudge(); } }, t));
    row.addEventListener('keydown', e => { const i = names.indexOf(row === top ? of(cur) : cur), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: names.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); const t = names[(n + names.length) % names.length]; show(t); btn[t].focus(); });
  }
  function show(t) {
    if (t === 'Look') t = seen; if (!TABS.includes(t)) t = TABS[0]; if (cur) { tabs[cur].top = body.scrollTop; mark(cur, false); mark(of(cur), false); tabs[cur].el.hidden = true; }
    cur = t; const b = btn[t]; mark(of(t), true); mark(t, true); look.hidden = of(t) !== 'Look'; if (!look.hidden) seen = t; body.setAttribute('aria-labelledby', b.id);
    if (!tabs[t]) { let g; try { g = (BUILD[t] || (() => auto(t)))(); } catch (e) { console.warn(`tab ${t}:`, e); g = []; } g = g.filter(Boolean); tabs[t] = { groups: g, el: h('div', null, g.length ? g.map(x => x.el || x) : empty(E.failed?.[t.toLowerCase()] ? `${t} could not be loaded. Reload the page to try again.` : `There is nothing to change here for this person.`)) }; body.append(tabs[t].el); }
    tabs[t].el.hidden = false; body.scrollTop = tabs[t].top || 0; if (look.scrollWidth > look.clientWidth) look.scrollTo({ left: b.offsetLeft - look.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }); sync(); app.tabChanged?.(t); S.save();
  }
  function sync() { for (const g of tabs[cur]?.groups || []) g.sync?.(); undo.disabled = !S.past.length; redo.disabled = !S.future.length; const ks = cur ? resetKeys(cur) : []; reset.hidden = !ks.length; reset.disabled = !ks.some(k => S.changed(k)); }
  S.on(sync); return { el, show, sync, get tab() { return cur; } };
}
