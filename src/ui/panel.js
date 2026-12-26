// The settings panel: tabs, their contents (built the first time a tab is opened) and the footer with undo, redo and reset.
import { h, icon, toast, lerp } from './dom.js';
import { group, range, choice, toggle, color, action, fromControl, lampPad } from './widgets.js';
import { actingTab } from './talk.js';
import { LIMITS } from './store.js';
import { feet, spoken, parseHeight, heights, BUILDS, WORDS as BODY } from './body.js';
export const TABS = ['People', 'Face', 'Body', 'Skin', 'Eyes', 'Hair', 'Clothes', 'Acting', 'Light'];
const FACE = { Head: { masculine: 'Masculine', faceWidth: 'Width', faceLength: 'Length', foreheadHeight: 'Forehead height', foreheadSlope: 'Forehead slope', cheekbones: 'Cheekbones', cheeks: 'Cheeks' }, Brow: { browHeight: 'Height', browRidge: 'Ridge' }, Eyes: { eyeSize: 'Size', eyeSpacing: 'Spacing', eyeTilt: 'Tilt' }, Nose: { noseLength: 'Length', noseWidth: 'Width', noseBridge: 'Bridge', noseTip: 'Tip', noseTurn: 'Turned up' }, Mouth: { mouthWidth: 'Width', upperLip: 'Upper lip', lowerLip: 'Lower lip', lipForward: 'Lips forward' }, 'Jaw and chin': { jawWidth: 'Jaw width', chinHeight: 'Chin height', chinWidth: 'Chin width', chinForward: 'Chin forward' }, Ears: { earSize: 'Size', earAngle: 'Stick out' } };
const words = s => { s = s.replace(/([A-Z_])/g, ' $1').replace(/_/g, '').toLowerCase().trim(); return s[0].toUpperCase() + s.slice(1); };

export function createPanel({ engine: E, store: S, rig, quality, app }) {
  const el = document.getElementById('panel'), bar = document.getElementById('tabs'), body = document.getElementById('tabbody'), tabs = {}, btn = {}; let cur = null, pct = 0;
  const ctl = (tab, group_) => (E.controls || []).filter(c => c.tab?.toLowerCase() === tab.toLowerCase() && (!group_ || c.group === group_)), used = new Set();
  /** Groups the controls that modules registered for a tab, in the order they appear. */
  const auto = tab => { const by = new Map(); for (const c of ctl(tab)) { if (used.has(c) || (c.type === 'choice' && c.options?.length < 2)) continue; const x = /^clothes\.(top|bottom)$/.test(c.key || '') ? { ...c, off: v => v === 'none' && !!E.people?.current?.local } : c, w = fromControl(S, E, c.type === 'choice' && c.label === c.group ? { ...x, label: '', name: c.label } : x); const g = (c.group || '').replace(/\bColor/, 'Colour'); if (w) (by.get(g) || by.set(g, []).get(g)).push(w); } return [...by].map(([g, w]) => group(g, w)); };
  const sliders = (names, kind, groups) => { const seen = new Set(), out = []; for (const g in groups) { const w = Object.keys(groups[g]).filter(n => names.includes(n)).map(n => (seen.add(n), kind === 'body' && n === 'height' && tall ? height() : range(S, { key: `${kind}:${n}`, label: groups[g][n], min: -1, max: 1, step: .01, ...(kind === 'body' && n === 'figure' ? { ends: ['Feminine', 'Masculine'], spoken: v => Math.abs(v) < .05 ? 'In between' : `${Math.round(Math.abs(v) * 100)} percent ${v < 0 ? 'feminine' : 'masculine'}` } : {}) }))); if (w.length) out.push(group(g, w)); } const rest = names.filter(n => !seen.has(n)); if (rest.length) out.push(group('More', rest.map(n => range(S, { key: `${kind}:${n}`, label: words(n), min: -1, max: 1, step: .01 })))); return out; };
  const empty = t => h('p.note.empty', null, t);

  const BUILD = {
    People: () => [app.people.build(), ...auto('People'), mix(), group('Behind the picture', [h('p.note', null, 'Watch the bare mesh turn into this person, layer by layer.'), action('How a person comes together', () => app.buildup(), { icon: 'play', className: 'wide' })])],
    Face: () => [...sliders(E.human.meta.faceSliders, 'face', FACE), ...auto('Face')], Body: () => [builds(), ...sliders(E.human.meta.bodySliders, 'body', BODY), ...auto('Body')],
    Acting: () => actingTab({ engine: E, store: S, app, auto: () => auto('Acting'), used, controls: ctl('Acting') }), Light: light, Clothes: () => { const g = glasses(), L = auto('Clothes'); L.splice(1, 0, g); return L.filter(Boolean); /* right after the top: these two show in a portrait */ },
  };
  const tall = heights(E.human), INCH = .0254;
  /** Height in whole inches. The body measures itself, so the number follows the other sliders too. */
  function height() {
    let k = -1, lim; const limits = () => { const v = E.human.shapeVersion | 0; if (!lim || k !== v) { k = v; const [a, b] = tall.range(); lim = [Math.ceil(a / INCH - .01), Math.floor(b / INCH + .01)]; } return lim; }, key = 'body:height';
    return range(S, { key, label: 'Height', limits, step: 1, digits: 0, get: () => tall.get() / INCH, set: v => { S.mark(key); tall.set(v * INCH); S.emit(key); S.save(); }, isChanged: () => S.changed(key), reset: () => S.reset([key]), show: v => feet(v * INCH), spoken: v => spoken(v * INCH), read: t => parseHeight(t) / INCH, bad: 'Type a height such as 5′10″, 70 in or 178 cm.', outside: (a, b) => `Heights here go from ${feet(a * INCH)} to ${feet(b * INCH)}.`, hint: 'You can also type a height such as 5′10″ or 178 cm' });
  }
  /** Starting points for the whole build; one step for undo. */
  function builds() {
    const has = E.human.meta.bodySliders, set = n => Object.entries(BUILDS[n]).filter(([k]) => has.includes(k)), is = n => set(n).every(([k, v]) => Math.abs(S.get('body:' + k) - v) < .006); return group('Start from', [choice(S, { name: 'Start from', options: Object.keys(BUILDS).map(n => ({ value: n, label: n })), get: () => Object.keys(BUILDS).find(is) ?? null, set: n => S.batch(Object.fromEntries(set(n).map(([k, v]) => ['body:' + k, v]))), cols: 3 })]);
  }
  function mix() {
    const items = [action('Surprise me', surprise, { icon: 'shuffle', className: 'wide', title: 'A random but believable face and build' })], P = E.people; if (P?.blend && P.list.length > 1) {
      let names; const sel = h('select', { id: 'blendwith', onchange: () => go() }), fill = () => { const L = app.people.list().filter(p => p.id !== P.current?.id), k = L.map(p => p.id + p.name).join(); if (k === names) return; names = k; const v = sel.value; sel.replaceChildren(h('option', { value: '' }, 'Nobody'), ...L.map(p => h('option', { value: p.id }, p.name))); sel.value = v; if (sel.selectedIndex < 0) sel.value = ''; }; fill(); let amt = .5, seq = 0; const go = async () => { const k = ++seq; S.mark('blend'); try { await S.applyBlend({ id: sel.value || null, amount: amt }); if (k === seq) { S.emit(); S.save(); } } catch (e) { console.warn(e); toast('Those two could not be blended.'); } };
      const r = range(S, { label: 'Amount', min: 0, max: 1, step: .01, get: () => P.blended?.amount ?? amt, set: v => { amt = v; if (sel.value) go(); }, def: () => .5 }); items.push(h('div.selrow', null, h('label', { htmlFor: 'blendwith' }, 'Blend with'), sel), { el: r.el, sync() { fill(); const b = P.blended?.id || ''; if (sel.value !== b && document.activeElement !== sel) sel.value = b; r.el.hidden = !b; r.sync(); } }, h('p.note', null, 'Blending mixes face and skin. Hair, beard and clothes stay.'));
    } return group('Mix', items);
  }
  /** Drawn outlines to pick from; colour, size and tint show up once somebody wears a pair. */
  function glasses() {
    const cs = ctl('Clothes', 'Glasses'), [first, ...more] = cs; if (!first) return null; cs.forEach(c => used.add(c)); E.glasses?.warm(); const col = v => first.options.find(o => o.value === v)?.natural, pick = v => S.batch({ [first.key]: v, ...(S.get('glasses.color') === col(S.get(first.key)) ? { 'glasses.color': col(v) } : {}) }); /* a colour nobody has touched follows the style: aviators start in gold */ const style = fromControl(S, E, { ...first, label: '', name: 'Glasses', cols: 3, set: pick }), rest = more.map(c => fromControl(S, E, c)), inner = h('div.sub', null, rest.map(w => w.el)), tint = rest.find(w => w.key === 'glasses.tintColor');
    style.buttons.forEach((b, i) => { b.classList.add('drawn'); if (first.options[i].draw) b.insertAdjacentHTML('afterbegin', first.options[i].draw); }); const sync = () => { style.sync(); inner.hidden = S.get(first.key) === 'none'; if (inner.hidden) return; if (tint) tint.el.hidden = !(S.get('glasses.tint') > 0); for (const w of rest) w.sync(); }; sync(); return group('Glasses', [{ el: style.el, sync }, { el: inner, sync() { } }]);
  }
  function surprise() {
    const g = s => { let x = 0; for (let i = 0; i < 6; i++) x += Math.random(); return (x - 3) / .707 * s; }, c = {}, q = v => Math.round(Math.max(-.85, Math.min(.85, v)) * 100) / 100, build = g(.5), sex = g(.4); // neighbouring sliders lean the same way, so results stay believable
    for (const n of E.human.meta.faceSliders) c[`face:${n}`] = q(g(.4) + (n === 'masculine' ? sex : /^(browRidge|jawWidth|chinWidth)$/.test(n) ? sex * .4 : /^(cheeks|faceWidth)$/.test(n) ? build * .5 : 0)); for (const n of E.human.meta.bodySliders) c[`body:${n}`] = q((/^(figure|bust|height)$/.test(n) ? S.def(`body:${n}`) || 0 : 0) + g(n === 'height' ? .3 : .16) + (n === 'weight' ? build : /^(waist|hips|neckSize|arms|legs|chest|bust)$/.test(n) ? build * .35 : n === 'shoulders' ? sex * .4 : n === 'figure' ? sex * .5 : 0)); if (E.glasses) { const one = k => { const o = [...S.options[k]].filter(v => v !== 'none'); return o[Math.random() * o.length | 0]; }; Object.assign(c, { 'glasses.style': Math.random() < .2 ? one('glasses.style') : 'none', 'glasses.color': Math.random() < .5 ? ['black', 'tortoise', 'silver', 'gold'][Math.random() * 4 | 0] : one('glasses.color'), 'glasses.size': 1, 'glasses.height': 0, 'glasses.tint': 0 }); }
    S.batch(c); toast('New face. Undo brings the last one back.');
  }
  function light() {
    const lim = key => ({ key, min: LIMITS[key][0], max: LIMITS[key][1] });
    const envs = E.env.list.map(x => ({ value: x.id, label: x.label, thumb: `${E.base}env/thumbs/${x.id}.jpg` })), place = choice(S, { key: 'env', name: 'Place', options: envs, cols: 2 }), ps = place.sync; let bz; place.sync = () => { ps(); const b = !!S.envBusy; if (b !== bz) { bz = b; place.buttons.forEach((x, i) => x.classList.toggle('loading', b && envs[i].value === S.get('env'))); } };
    const lamp = (k, name) => { const inner = h('div.sub', null), ws = [lampPad(S, k, () => rig.now), range(S, { ...lim(k + '.power'), label: 'Power', step: .05 }), range(S, { ...lim(k + '.size'), label: 'Softness', step: .5, show: v => v.toFixed(1), hint: 'Bigger lamps give softer shadows' }), range(S, { ...lim(k + '.warm'), label: 'Warmth', step: .01 })]; for (const w of ws) inner.append(w.el); const t = toggle(S, { key: k + '.on', label: name, onchange: v => { inner.hidden = !v; } }); return [t, { el: inner, sync() { if (!inner.hidden) for (const w of ws) w.sync(); } }]; };
    const plainBox = h('div', null), swat = choice(S, { key: 'backdropColor', label: 'Colour', options: [[.032, .036, .042, 'Charcoal'], [.11, .115, .12, 'Slate'], [.34, .34, .34, 'Grey'], [.82, .82, .8, 'White'], [.09, .13, .17, 'Ink blue'], [.16, .19, .13, 'Moss'], [.3, .15, .1, 'Clay'], [.34, .26, .18, 'Sand']].map(([r, g, b, label]) => ({ value: [r, g, b], label, swatch: [r, g, b].map(x => Math.pow(x, 1 / 2.2)) })) }); plainBox.append(swat.el);
    
    return [group('Place', [place, range(S, { ...lim('envYaw'), label: 'Turn the room', step: 1, digits: 0, show: v => `${Math.round(v)}°` }), range(S, { ...lim('envIntensity'), label: 'Room light', step: .01 }), range(S, { ...lim('exposure'), label: 'Brightness', step: .01 })]),
      group('Lamps', [...lamp('key', 'Key lamp'), ...lamp('rim', 'Rim lamp')]),
      group('Background', [choice(S, { key: 'backdrop', name: 'Background', options: [{ value: 'room', label: 'The room' }, { value: 'plain', label: 'Plain colour' }], set: v => { S.edit('backdrop', v); }, cols: 2 }), { el: plainBox, sync() { plainBox.hidden = S.get('backdrop') === 'room'; swat.sync(); } }]),
      group('Lens', [range(S, { ...lim('lens'), label: 'Length', step: 1, digits: 0, show: v => `${Math.round(v)} mm`, hint: 'Longer lenses flatten the face; the framing stays the same' }), range(S, { ...lim('aperture'), label: 'Lens blur', step: .5, show: v => `${v.toFixed(v % 1 ? 1 : 0)} mm`, hint: 'Opening of the lens' })]),
      group('Finish', [['contrast', 'Contrast'], ['saturation', 'Colour'], ['warmth', 'Warmth'], ['bloom', 'Glow'], ['vignette', 'Dark corners'], ['grain', 'Grain'], ['sharpen', 'Sharpness']].map(([key, label]) => range(S, { ...lim(key), label, step: .005 }))), ...auto('Light'),
      group('Preview quality', [choice(S, { name: 'Preview quality', options: ['auto', 'low', 'medium', 'high'].map(v => ({ value: v, label: words(v) })), get: () => quality.mode, set: v => { quality.set(v); app.relayout(); S.save(); }, cols: 4 }), h('p.note', null, 'Auto keeps motion smooth. Photos always render at full quality.')])];
  }
  S.learn();

  const keysOf = t => ({ Face: E.human.meta.faceSliders.map(n => 'face:' + n), Body: E.human.meta.bodySliders.map(n => 'body:' + n), Light: [...Object.keys(S.scene), 'lens'] })[t] || []; const resetKeys = t => [...keysOf(t), ...ctl(t).map(c => c.key).filter(Boolean)];
  const undo = h('button.plain', { 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', onclick: () => S.undo() }, icon('undo')), redo = h('button.plain', { 'aria-label': 'Redo', title: 'Redo (Shift+Ctrl+Z)', onclick: () => S.redo() }, icon('redo')), reset = h('button.plain.text', { onclick: () => { S.reset(resetKeys(cur)); toast(`${cur} settings are back to where they started. Undo brings yours back.`); btn[cur].focus({ preventScroll: true }); } }, 'Reset all');
  document.getElementById('panelfoot').append(undo, redo, h('span.gap'), reset);
  for (const t of TABS) { const b = btn[t] = h('button', { role: 'tab', id: 'tab-' + t.toLowerCase(), 'aria-controls': 'tabbody', 'aria-selected': 'false', tabIndex: -1, onclick: () => { show(t); app.sheet?.nudge(); } }, t); bar.append(b); }
  bar.addEventListener('keydown', e => { const i = TABS.indexOf(cur), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); const t = TABS[(n + TABS.length) % TABS.length]; show(t); btn[t].focus(); });
  function show(t) {
    if (!TABS.includes(t)) t = TABS[0]; if (cur) { tabs[cur].top = body.scrollTop; btn[cur].setAttribute('aria-selected', false); btn[cur].tabIndex = -1; tabs[cur].el.hidden = true; }
    cur = t; const b = btn[t]; b.setAttribute('aria-selected', true); b.tabIndex = 0; body.setAttribute('aria-labelledby', b.id);
    if (!tabs[t]) { let g; try { g = (BUILD[t] || (() => auto(t)))(); } catch (e) { console.warn(`tab ${t}:`, e); g = []; } g = g.filter(Boolean); tabs[t] = { groups: g, el: h('div', null, g.length ? g.map(x => x.el || x) : empty(E.failed?.[t.toLowerCase()] ? `${t} could not be loaded. Reload the page to try again.` : `There is nothing to change here for this person.`)) }; body.append(tabs[t].el); }
    tabs[t].el.hidden = false; body.scrollTop = tabs[t].top || 0; if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: b.offsetLeft - bar.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }); sync(); app.tabChanged?.(t); S.save();
  }
  function sync() { for (const g of tabs[cur]?.groups || []) g.sync?.(); undo.disabled = !S.past.length; redo.disabled = !S.future.length; const ks = cur ? resetKeys(cur) : []; reset.hidden = !ks.length; reset.disabled = !ks.some(k => S.changed(k)); }
  S.on(sync); return { el, show, sync, get tab() { return cur; }, rebuild() { for (const t in tabs) tabs[t].el.remove(); for (const t in tabs) delete tabs[t]; const t = cur; cur = null; used.clear(); show(t); } };
}
