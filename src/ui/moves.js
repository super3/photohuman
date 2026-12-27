// The plate with the two switches that look under the skin: Muscles and Bones. They exclude each other, a second press goes back to the skin. Off after every reload.
import { h, icon, toast } from './dom.js';
const VIEW = [['muscles', 'Muscles', 'M'], ['bones', 'Bones', 'B']];
export function createInside({ engine: E }) {
  const M = E.muscles, el = document.getElementById('inside'); if (!M || !el) return { toggle() { } };
  const say = h('span.say', { role: 'status' }), warm = () => { if (!M.broken) M.warm().catch(() => {}); };   // the shaders compile while the pointer is on its way
  const toggle = v => { if (!M.broken) M.show(M.wish === v ? 'skin' : v).catch(e => toast(M.broken ? 'Muscles and bones cannot be shown on this device.' : 'This view could not be loaded. Check the connection and try again.')); };
  const on = VIEW.map(([v, l, k]) => h('button', { 'aria-pressed': 'false', title: `${l} (${k})`, 'aria-keyshortcuts': k, onclick: () => toggle(v) }, icon(v), h('span', null, l))); el.append(h('div.plate', { role: 'group', 'aria-label': 'Look inside' }, on), say); el.addEventListener('pointerenter', warm); el.addEventListener('focusin', warm); el.hidden = false;
  M.on(() => { VIEW.forEach(([v], i) => { on[i].setAttribute('aria-pressed', M.wish === v); on[i].setAttribute('aria-busy', M.busy && M.wish === v); }); say.textContent = M.busy ? `Loading ${M.wish}` : ''; if (M.broken) el.hidden = true; });
  return { toggle };
}
