// Small DOM helpers shared by the interface.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
export const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
export const media = q => matchMedia(q), calm = media('(prefers-reduced-motion: reduce)');

/** h('button.wide', {onclick, 'aria-label': 'x', hidden: true}, 'text', child, [children]) */
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), e = document.createElement(name || 'div'); if (cls.length) e.className = cls.join(' '); if (name === 'button') e.type = 'button';
  for (const k in props || {}) { const v = props[k]; if (v == null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') for (const s in v) s.startsWith('--') ? e.style.setProperty(s, v[s]) : e.style[s] = v[s]; else if (k in e && !k.includes('-') && k !== 'list') e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat(3).filter(k => k != null && k !== false)); return e;
}
const ICONS = {
  undo: 'M6.5 4 3 7.5 6.5 11M3 7.5h8.2a4.3 4.3 0 0 1 0 8.6H8', redo: 'M13.5 4 17 7.5 13.5 11M17 7.5H8.8a4.3 4.3 0 0 0 0 8.6H12', reset: 'M4.2 10a5.8 5.8 0 1 0 1.9-4.3M6 2.8v3.1h3.1',
  muscles: 'M5 3.6 8.7 2.9 9.7 6 7.6 7.1C7.6 9.2 7.4 10.6 7.6 11.8 9.3 9.3 13.3 9 14.7 12.3L17.6 12.8M5 3.6C3.4 7.8 2.5 12.2 3.3 16 7 17.8 13 17.7 17.6 16.5', bones: 'M6.100 12.300 12.300 6.100a2.200 2.200 0 1 1 3.700-1.800 2.200 2.200 0 1 1-1.900 3.600L7.900 14.100a2.200 2.200 0 1 1-3.700 1.700 2.200 2.200 0 1 1 1.900-3.500z', play: 'M7 4.6v10.8l8.6-5.4z', pause: 'M7.2 5v10M12.8 5v10', plus: 'M10 4v12M4 10h12', face: 'M3.5 6.8V5a1.5 1.5 0 0 1 1.5-1.5h1.8M13.2 3.5H15A1.5 1.5 0 0 1 16.5 5v1.8M16.5 13.2V15a1.5 1.5 0 0 1-1.5 1.5h-1.8M6.8 16.5H5A1.5 1.5 0 0 1 3.5 15v-1.8M7.6 8.2v.6M12.4 8.2v.6M7.4 11.8c.7.8 1.6 1.2 2.6 1.2s1.9-.4 2.6-1.2', dice: 'M5.6 3.5h8.8a2.1 2.1 0 0 1 2.1 2.1v8.8a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1V5.6a2.1 2.1 0 0 1 2.1-2.1zM7 7h.01M13 7h.01M10 10h.01M7 13h.01M13 13h.01', trash: 'M4 5.8h12M8 5.8V4h4v1.8M5.6 5.8l.7 10.2h7.4l.7-10.2', more: 'M4.5 10h.01M10 10h.01M15.5 10h.01', down: 'm5.5 8 4.5 4.5L14.5 8', close: 'm5 5 10 10M15 5 5 15', panel: 'M3.5 4.5h13v11h-13zM12 4.5v11', check: 'm4.5 10.5 3.6 3.6 7.4-8',
};
export function icon(n) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('class', `icon ${n}`); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', ICONS[n]); s.append(p); return s; }
/** Puts a short message into the polite live region and shows it for a moment, with an optional button {label, run}. */
export function toast(text, ms = 3200, act) {
  const t = document.getElementById('toast'); if (!t) return; const off = () => { t.classList.remove('on', 'act'); t.querySelector('button')?.remove(); }; t.replaceChildren(h('span', null, text), ...(act ? [h('button', { onclick: () => { off(); act.run(); } }, act.label)] : [])); t.classList.add('on'); t.classList.toggle('act', !!act); clearTimeout(toast.t); toast.t = setTimeout(off, Math.max(ms, 1600 + text.length * 45));
}
/** Modal dialog with a title; returns the element. Closes on Escape, on the close button and on a click outside, but not on that while held() says so. */
export function modal(title, body, { wide = false, onclose, held } = {}) {
  const d = h('dialog', { className: wide ? 'wide' : '', 'aria-label': title }, h('header', null, h('h2', null, title), h('button.plain', { 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))), h('div.body', null, body));
  d.addEventListener('close', () => { d.remove(); onclose?.(); }); d.addEventListener('pointerdown', e => { if (e.target === d && !held?.()) d.close(); }); document.body.append(d); d.showModal(); return d;
}
/** Progress for people who listen: a live region that speaks at the start and at every quarter. The numbers people see change far too often to be read out. */
export const quarters = el => { let q = -1; return (f, text) => { const n = Math.floor(clamp(f) * 4); if (n === q) return; q = n; el.textContent = text; }; };
export const typing = e => /^(TEXTAREA|SELECT)$/.test(e?.tagName) || (e?.tagName === 'INPUT' && !/range|checkbox|button|color|file/.test(e.type));
