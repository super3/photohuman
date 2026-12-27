// Controls bound to the store. Each returns {el, sync(), keys}; sync() refreshes from the present value and is cheap to call often.
import { h, icon, clamp } from './dom.js';
let uid = 0; const id = () => `c${++uid}`;
const digits = s => Math.max(0, Math.min(3, Math.ceil(-Math.log10(s || .01) - 1e-9)));
const hex = c => '#' + c.map(x => Math.round(clamp(x) * 255).toString(16).padStart(2, '0')).join('');
const hex_ = c => Array.isArray(c) ? hex(c) : /^#[0-9a-f]{6}$/i.test(c || '') ? c : null; // presets may be stored by name
const unhex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255);

export const group = (title, items, { reset, note } = {}) => { const i = id(), el = h('section.group', title ? { 'aria-labelledby': i } : {}, title && h('div.ghead', null, h('h3', { id: i }, title), reset), note && h('p.note', null, note)); for (const w of items.flat()) if (w && (w.el || w.nodeType)) el.append(w.el || w); return { el, items: items.flat().filter(w => w?.sync), sync() { for (const w of this.items) w.sync(); if (this.items.some(w => w.when)) el.hidden = this.items.every(w => w.when && w.el.hidden); } }; };

/** o: {key?, get?, set?, label, min, max, step, show?(v), spoken?(v), read?(text), limits?() -> [min, max], ends?: [left, right], isChanged?, reset?, hint, bad?} */
export function range(S, o) {
  const i = id(), step = o.step ?? ((o.max ?? 1) - (o.min ?? 0)) / 200, dp = o.digits ?? digits(step), get = o.get || (() => S.get(o.key)), set = o.set || (v => S.edit(o.key, v)), def = o.def || (() => o.key ? S.def(o.key) : undefined); let cur = NaN, min = o.min ?? 0, max = o.max ?? 1;
  const show = o.show || (v => v.toFixed(Math.max(dp, max - min <= 4 ? 2 : 0) && Math.min(2, Math.max(dp, max - min <= 4 ? 2 : 0))));
  const inp = h('input', { type: 'range', id: i, min, max, step: 'any', title: o.hint || '' }), num = h('input.num', { type: 'text', inputMode: o.read ? 'text' : 'decimal', autocomplete: 'off', spellcheck: false, 'aria-label': `${o.label}, exact value` }), back = h('button.plain.back', { 'aria-label': `Reset ${o.label.toLowerCase()}`, title: 'Reset', onclick: () => reset() }, icon('reset'));
  const snap = v => clamp(Math.round(v / step) * step, min, max), pc = v => (v - min) / (max - min) * 100;
  const reset = () => { if (o.reset) { if (o.isChanged()) { S.gesture++; o.reset(); cur = NaN; sync(); } return; } const d = def(); if (d !== undefined && get() !== d) { S.gesture++; set(d); sync(); } };
  const sync = () => {
    const v = +get(); if (!Number.isFinite(v)) { el.hidden = true; return; } if (o.limits) { const [a, b] = o.limits(); if (a !== min || b !== max) { inp.min = min = a; inp.max = max = b; cur = NaN; } }
    const d = def(), ch = o.isChanged ? o.isChanged() : d !== undefined && Math.abs(v - d) > step * .4; if (el.classList.contains('changed') !== ch) { el.classList.toggle('changed', ch); back.tabIndex = ch ? 0 : -1; } if (v === cur) return; cur = v; el.hidden = false; if (Math.abs(+inp.value - v) > 1e-6) inp.value = v;
    const z = min < 0 && max > 0 ? 0 : min, a = pc(clamp(z, min, max)), b = clamp(pc(v), 0, 100); inp.style.setProperty('--a', Math.min(a, b) + '%'); inp.style.setProperty('--b', Math.max(a, b) + '%'); inp.setAttribute('aria-valuetext', (o.spoken || show)(v)); if (document.activeElement !== num) num.value = show(v);
  };
  inp.addEventListener('input', () => { set(snap(+inp.value)); cur = NaN; const v = inp.value; sync(); if (Math.abs(+v - get()) < step) inp.value = v; });
  inp.addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key]; if (k) { e.preventDefault(); set(snap(get() + k * Math.max(step, (max - min) / 100) * (e.shiftKey ? 5 : 1))); sync(); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); set(e.key === 'Home' ? min : max); sync(); } });
  inp.addEventListener('dblclick', reset); num.addEventListener('focus', () => num.select()); num.addEventListener('keydown', e => { if (e.key === 'Enter') { num.blur(); } else if (e.key === 'Escape') { e.stopPropagation(); num.value = show(get()); num.blur(); } });
  num.addEventListener('change', () => { const t = num.value.trim(), v = o.read ? o.read(t) : parseFloat(t.replace(',', '.').replace('−', '-')); if (Number.isFinite(v)) { S.gesture++; if ((v < min - step / 2 || v > max + step / 2) && o.outside) S.fail?.(o.outside(min, max)); set(clamp(v, min, max)); } else if (t && o.bad) S.fail?.(o.bad); cur = NaN; num.value = show(get()); sync(); });
  const lab = h('label', { htmlFor: i, title: o.hint || '' }, o.label); lab.addEventListener('dblclick', reset); const el = o.ends ? h('div.range.ends', null, lab, back, num, h('div.track', null, h('span', { 'aria-hidden': 'true' }, o.ends[0]), inp, h('span', { 'aria-hidden': 'true' }, o.ends[1]))) : h('div.range', null, lab, inp, back, num); sync(); return { el, sync, key: o.key };
}
/** A grid of buttons, one of which is on. o: {key?, get?, set?, label, options:[{value,label,swatch?,thumb?}], cols?, off?(value) -> hide it for now} */
export function choice(S, o) {
  const get = o.get || (() => S.get(o.key)), set = o.set || (v => S.edit(o.key, v)), sw = o.options.some(x => x.swatch), th = o.options.some(x => x.thumb), longest = Math.max(...o.options.map(x => String(x.label).length)), cols = o.cols || (o.options.length === 1 ? 1 : longest <= 8 && o.options.length !== 2 && o.options.length !== 4 ? 3 : longest <= 17 ? 2 : 1); let cur;
  const bs = o.options.map(x => { const c = Array.isArray(x.swatch) ? hex(x.swatch) : x.swatch; const b = h(sw ? 'button.chip' : th ? 'button.thumb' : 'button', { title: sw ? x.label : x.hint || '', 'aria-label': sw ? x.label : null, 'aria-pressed': 'false', onclick: () => { set(x.value); sync(); } }, sw ? h('i', { style: { background: c } }) : th ? [h('img', { src: x.thumb, alt: '', loading: 'lazy', draggable: false }), h('span', null, x.label)] : x.label); return b; });
  const name = h('span.now'), el = h('div.field', { role: 'group', 'aria-label': o.label || o.name || 'Options' }, (o.label || sw) && h('div.flabel', null, h('span', null, o.label), sw && name), h(sw ? 'div.chips' : 'div.grid', { style: { '--cols': cols } }, bs));
  const eq = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b); let mask = ''; const sync = () => { if (o.off) { const m = o.options.map(x => +!!o.off(x.value)).join(''); if (m !== mask) { mask = m; bs.forEach((b, i) => { b.hidden = m[i] === '1'; }); } } const v = get(); if (cur !== undefined && eq(v, cur)) return; cur = Array.isArray(v) ? v.slice() : v; name.textContent = ''; o.options.forEach((x, i) => { const on = eq(x.value, v); bs[i].setAttribute('aria-pressed', on); if (on) name.textContent = x.label; }); }; sync(); return { el, sync, key: o.key, buttons: bs };
}
export function toggle(S, o) {
  const get = o.get || (() => S.get(o.key)), set = o.set || (v => S.edit(o.key, v)); let cur; const note = o.note && h('small'), b = h('button.switch', { role: 'switch', onclick: () => { set(!get()); sync(); } }, h('span', null, o.label + (note ? ' ' : ''), note), h('i')); const sync = () => { const v = !!get(), t = o.note?.() || ''; if (note && note.textContent !== t) note.textContent = t; if (v === cur) return; cur = v; b.setAttribute('aria-checked', v); o.onchange?.(v); }; sync(); return { el: b, sync, key: o.key };
}
/** Linear or sRGB colour as [r,g,b] 0..1 or '#rrggbb'. also: settings that go back together with it. */
export function color(S, o) {
  const get = () => S.get(o.key), set = v => { for (const k of o.also || []) S.mine?.add(k); /* an edit, too, while somebody is still on the way */ (o.set || (v => S.edit(o.key, v)))(v); }, str = v => Array.isArray(v) ? hex(v) : /^#[0-9a-f]{6}$/i.test(v || '') ? v : hex_(o.names?.(v)) || '#808080', i = id(); let cur; const inp = h('input', { type: 'color', id: i, oninput: () => { set(Array.isArray(get()) ? unhex(inp.value) : inp.value); sync(); } }), back = h('button.plain.back', { 'aria-label': `Reset ${o.label.toLowerCase()}`, title: 'Reset', onclick: () => { S.reset([o.key, ...(o.also || [])]); sync(); } }, icon('reset')); const el = h('div.colorrow', null, h('label', { htmlFor: i }, o.label), back, inp); const sync = () => { const c = str(get()); el.classList.toggle('changed', S.changed(o.key)); if (c === cur) return; cur = c; inp.value = c; }; sync(); return { el, sync, key: o.key };
}
export const action = (label, run, { icon: ic, ...props } = {}) => ({ el: h('button', { onclick: run, ...props }, ic && icon(ic), label), sync() { } });

/** Turns one entry of engine.controls into a widget; returns null for something unreadable. */
export function fromControl(S, engine, c) {
  try {
    if (c.type === 'action') return action(c.label, async e => { const b = e.currentTarget; b.disabled = true; try { S.mark(); await c.run(engine); S.emit(); S.save(); } catch (x) { console.warn(x); S.fail?.(`${c.label} did not work.`); } finally { b.disabled = false; } }, { title: c.hint || '' });
    if (c.key && S.get(c.key) === undefined && !c.get) { console.warn(`control ${c.key}: no such setting`); return null; }
    const o = { ...c }; if (c.type === 'color') o.names = v => engine.controls?.find(x => x.key === c.key && x.options)?.options.find(x => x.value === v)?.swatch; if (c.run && c.key) o.set = v => { const was = S.state(); S.raw(c.key, v); c.run(engine, v); if (JSON.stringify(S.state()) === JSON.stringify(was)) return; S.mark(c.key, was); S.emit(c.key); S.save(); };
    const w = c.type === 'range' ? range(S, o) : c.type === 'choice' ? choice(S, o) : c.type === 'toggle' ? toggle(S, o) : c.type === 'color' ? color(S, o) : null; if (!w || !c.when) return w;
    const { sync } = w; w.sync = () => { if (!(w.el.hidden = !c.when())) sync(); }; w.when = true; w.sync(); return w; // shown only when it makes a difference
  } catch (x) { console.warn(`control ${c.key || c.label}:`, x); return null; }
}

/** Direction pad for a lamp. The middle is straight in front of the person, the inner circle is to the side, the outer edge is behind. */
export function lampPad(S, base, view) {
  const N = 108, C = N / 2, IN = 30, OUT = 50, cv = h('canvas', { width: N * 2, height: N * 2 }), knob = h('i.knob'), pad = h('div.pad', { tabIndex: 0, role: 'slider', 'aria-label': 'Lamp direction', 'aria-valuemin': -180, 'aria-valuemax': 180 }, cv, knob), text = h('span.where'); let cur; const g = cv.getContext('2d');
  const D = Math.PI / 180, dir = () => { const y = S.get(base + '.yaw') * D, p = S.get(base + '.pitch') * D; return [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)]; };
  const toXY = d => { const t = Math.acos(clamp(d[2], -1, 1)), r = t < Math.PI / 2 ? Math.sin(t) * IN : IN + (t / (Math.PI / 2) - 1) * (OUT - IN), l = Math.hypot(d[0], d[1]) || 1; return [C + d[0] / l * r, C - d[1] / l * r]; };
  const fromXY = (x, y) => { x -= C; y = C - y; let r = Math.hypot(x, y); const l = r || 1; r = Math.min(r, OUT); const t = r < IN ? Math.asin(r / IN) : (1 + (r - IN) / (OUT - IN)) * Math.PI / 2, s = Math.sin(t); return [x / l * s, y / l * s, Math.cos(t)]; };
  const setDir = d => { const pitch = clamp(Math.asin(clamp(d[1], -1, 1)) / D, -40, 85), yaw = Math.atan2(d[0], d[2]) / D; S.mark(base + '.dir'); S.raw(base + '.yaw', Math.round(yaw)); S.raw(base + '.pitch', Math.round(pitch)); S.emit(base); S.save(); sync(); };
  const draw = d => {
    const w = N * 2, im = g.createImageData(w, w), a = im.data; for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const x = (i / 2 - C) / IN, y = (C - j / 2) / IN, r2 = x * x + y * y, k = (j * w + i) * 4; if (r2 < 1.04) { const z = Math.sqrt(Math.max(0, 1 - r2)), l = Math.max(0, x * d[0] + y * d[1] + z * d[2]), v = 34 + 205 * Math.pow(l, .8); a[k] = v; a[k + 1] = v * .985; a[k + 2] = v * .96; a[k + 3] = 255 * clamp((1.02 - Math.sqrt(r2)) * IN * 2 * .5); } }
    g.putImageData(im, 0, 0); g.lineWidth = 2; g.strokeStyle = '#ffffff26'; g.beginPath(); g.arc(w / 2, w / 2, OUT * 2, 0, 7); g.stroke();
  };
  const sync = () => { const y = S.get(base + '.yaw'), p = S.get(base + '.pitch'), k = y + ',' + p; if (k === cur) return; cur = k; const d = dir(), [px, py] = toXY(d); knob.style.transform = `translate(${px}px,${py}px)`; draw(d); const yy = ((y + 540) % 360) - 180, side = Math.abs(yy) < 12 ? 'In front' : Math.abs(yy) > 168 ? 'Behind' : `${Math.abs(Math.round(yy))}° to ${yy > 0 ? 'their left' : 'their right'}`; const t = `${side}, ${p >= 0 ? `${Math.round(p)}° up` : `${Math.round(-p)}° down`}`; text.textContent = t; pad.setAttribute('aria-valuenow', Math.round(yy)); pad.setAttribute('aria-valuetext', t); };
  const move = e => { const r = pad.getBoundingClientRect(); setDir(fromXY((e.clientX - r.left) * N / r.width, (e.clientY - r.top) * N / r.height)); }; pad.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); pad.focus({ preventScroll: true }); pad.setPointerCapture(e.pointerId); move(e); pad.onpointermove = move; }); const end = () => { pad.onpointermove = null; }; pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  pad.addEventListener('keydown', e => { const k = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key]; if (!k) return; e.preventDefault(); S.mark(base + '.dir'); S.raw(base + '.yaw', ((S.get(base + '.yaw') + k[0] + 540) % 360) - 180); S.raw(base + '.pitch', clamp(S.get(base + '.pitch') + k[1], -40, 85)); S.emit(base); S.save(); sync(); });
  const el = h('div.lampdir', null, pad, h('div', null, text, h('p.note', null, 'Drag the light around the ball. Outside the ball is behind them.'), h('button', { onclick: () => { const v = view(); S.gesture++; setDir([Math.sin(v.yaw * D) * Math.cos(v.pitch * D), Math.sin(v.pitch * D), Math.cos(v.yaw * D) * Math.cos(v.pitch * D)]); } }, 'Shine from here'))); sync(); return { el, sync };
}
