// The panel beside the muscles: how hard each of the 50 groups works, left and right. Drawn on one canvas, at most 30 times a second; whoever does not see it gets a line of text with the three busiest.
// const panel = new EffortPanel(stage); per picture: panel.update(effort, dt); panel.show(false); effort: 100 numbers, 2 x group + side (src/motion/strength.js)
import { GROUPS, BLOCKS, SCALE, shown } from '../motion/strength.js'; import { h } from './dom.js';
const WHERE = ['Neck', 'Shoulder', 'Arm', 'Chest', 'Back', 'Belly', 'Hip', 'Thigh', 'Lower leg'], NAMES = GROUPS.map(g => g[1].toUpperCase()), MARKS = [0, .1, .25, .5, 1], LIT = Math.sqrt(.22), FALL = .55, N = GROUPS.length;
const NARROW = 700, FEW = 6, EVERY = 1 / 30 - .002, FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif';
/** The colours of the scale in 65 steps, so that no text for a colour is made while drawing. */
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), HEAT = Array.from({ length: 65 }, (_, k) => { const x = k / 64; let i = 1; while (i < SCALE.length - 1 && x > SCALE[i][0]) i++; const [a, p] = SCALE[i - 1], [b, q] = SCALE[i], t = (x - a) / (b - a), P = rgb(p), Q = rgb(q); return `rgb(${P.map((v, c) => Math.round(v + (Q[c] - v) * t)).join()})`; });
export const heat = x => HEAT[Math.round(Math.min(1, Math.max(0, x)) * 64)];

export class EffortPanel {
  constructor(stage) {
    this.stage = stage; this.canvas = h('canvas', { 'aria-hidden': 'true' }); this.text = h('p.quiet'); this.el = h('div', { id: 'effort', role: 'group', 'aria-label': 'Muscle effort, an estimate' }, this.canvas, this.text); this.g = this.canvas.getContext('2d');
    this.len = new Float32Array(2 * N); this.peak = new Float32Array(2 * N); this.busy = new Float32Array(N); this.lit = new Uint8Array(N); this.rows = []; this.wait = this.quiet = this.swap = 0; this.on = false; this.fresh = true;
    this.sized = new ResizeObserver(() => this.fit()); stage.append(this.el); this.show(false);
  }
  show(on) { if (on === this.on && this.el.hidden === !on) return; this.on = on; this.el.hidden = !on; this.fresh = true; if (on) { this.sized.observe(this.stage); this.fit(); } else this.sized.disconnect(); }
  remove() { this.sized.disconnect(); this.el.remove(); }
  /** Size and order of everything, from the size of the picture. */
  fit() {
    const W = this.stage.clientWidth, H = this.stage.clientHeight, sheet = parseFloat(getComputedStyle(this.stage).getPropertyValue('--sheet')) || 0, room = H - sheet - 58 - 62; if (!W || !H) return; // name above, bar below
    const few = this.few = W < NARROW || room < 540, S = this.S = few ? (room < 400 ? 1 : 1.18) : Math.min(1.3, Math.max(.86, room / 650)), px = this.px = Math.min(2, devicePixelRatio || 1);
    const top = this.top = (few ? 28 : 38) * S, row = this.row = few ? Math.round(11 * S * px) / px : Math.floor(Math.min(11 * S, (room - top - 7) / (N + BLOCKS.length / 2)) * px) / px, x = this.x = few ? { name: 12, left: 118 * S + 8, right: 172 * S + 8, long: 42 * S } : { block: 14, name: 14 + 60 * S, left: 14 + 164 * S, right: 14 + 230 * S, long: 50 * S };
    let y = top; this.y = new Float32Array(few ? FEW : N); this.heads = []; if (few) for (let i = 0; i < FEW; i++, y += row * 1.18) this.y[i] = y; else for (let b = 0, k = 0; b < BLOCKS.length; b++, y += row * .5) { this.heads.push(y); for (let i = 0; i < BLOCKS[b]; i++, y += row) this.y[k++] = y; }
    const w = x.right + x.long + (few ? 14 : 26), hi = y + 7; this.w = Math.ceil(w); this.h = Math.ceil(hi); const c = this.canvas; c.width = Math.round(this.w * px); c.height = Math.round(this.h * px); c.style.width = this.w + 'px'; c.style.height = this.h + 'px'; this.el.classList.toggle('few', few);
    if (few && this.rows.length !== FEW) this.rows = [...Array(FEW).keys()]; this.rest(); this.draw();
  }
  font(size, weight) { this.g.font = `${weight} ${size * this.S}px ${FONT}`; }
  /** What does not change from picture to picture: headings, names, the colour strips with their marks. */
  rest() {
    const { g, px, S, x, w, h: H, top, few } = this; g.setTransform(px, 0, 0, px, 0, 0); g.clearRect(0, 0, w, H); g.textBaseline = 'middle'; g.textAlign = 'left'; const line = (few ? 9 : 11) * S;
    this.font(8.4, 600); g.fillStyle = '#ecebe6'; g.fillText('MUSCLE EFFORT', few ? x.name : x.block, line); this.font(7.6, 450); g.fillStyle = '#a3a29c'; g.fillText(few ? 'full bar = full power, estimated' : '100% = full power, estimated', few ? x.name : x.block, line + (few ? 10 : 11) * S, x.left - 18);
    for (const [at, name] of [[x.left, 'LEFT'], [x.right, 'RIGHT']]) { this.font(8, 550); g.fillStyle = '#c9c8c2'; g.textAlign = 'left'; g.fillText(name, at, line); const y = line + 6.5 * S; for (let i = 0; i < x.long; i++) { g.fillStyle = heat(i / x.long); g.fillRect(at + i, y, 1.2, 2.6 * S); } if (few) continue; this.font(6.6, 450); g.fillStyle = '#a3a29c'; g.textAlign = 'center'; for (const m of MARKS) g.fillText(String(m * 100), at + Math.sqrt(m) * x.long, y + 8 * S); }
    if (!few) { this.font(8, 500); g.fillStyle = '#8f8e88'; g.textAlign = 'left'; this.heads.forEach((y, i) => g.fillText(WHERE[i].toUpperCase(), x.block, y + this.row / 2)); }
    for (let i = 0; i < this.y.length; i++) this.name(i); this.top = top;
  }
  name(i) { const { g, x, row, few } = this, k = few ? this.rows[i] : i, y = this.y[i]; g.clearRect(x.name - 1, y, x.left - x.name - 3, row); this.font(8, 500); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = this.lit[k] ? '#fff' : '#a3a29c'; g.fillText(NAMES[k], x.name, y + row / 2); }
  /** One picture. effort: 100 numbers of 0 to 1. dt: seconds since the last picture. */
  update(effort, dt) {
    if (!this.on) return; const { len, peak } = this, fall = FALL * dt; for (let i = 0; i < 2 * N; i++) { const l = len[i] = shown(effort[i]); peak[i] = this.fresh ? l : Math.max(l, peak[i] - fall); }
    this.wait += dt; this.quiet -= dt; if (this.quiet <= 0 || this.fresh) { this.quiet = 2; this.tell(effort); } if (this.wait < EVERY && !this.fresh) return; const passed = this.wait; this.wait = 0;
    for (let k = 0; k < N; k++) { const b = Math.max(len[2 * k], len[2 * k + 1]), was = this.lit[k], is = this.lit[k] = b > LIT ? 1 : 0; this.busy[k] = this.fresh ? b : Math.max(b, this.busy[k] - passed * .25); if (was !== is) { const i = this.few ? this.rows.indexOf(k) : k; if (i >= 0) this.name(i); } }
    if (this.few) this.choose(passed); this.draw(); this.fresh = false;
  }
  /** The six busiest: looked at twice a second; whoever is in stays until somebody is clearly busier, and keeps the place. */
  choose(dt) {
    if ((this.swap -= dt) > 0 && !this.fresh) return; this.swap = .5; const { rows, busy } = this; if (this.fresh) { rows.splice(0, FEW, ...[...busy.keys()].sort((a, b) => busy[b] - busy[a]).slice(0, FEW).sort((a, b) => a - b)); this.rest(); return; }
    for (let turn = 0; turn < 2; turn++) { let low = 0, best = -1; for (let i = 1; i < FEW; i++) if (busy[rows[i]] < busy[rows[low]]) low = i; for (let k = 0; k < N; k++) if (!rows.includes(k) && (best < 0 || busy[k] > busy[best])) best = k; if (busy[best] < busy[rows[low]] + .06) break; rows[low] = best; this.name(low); }
  }
  draw() {
    const { g, x, row, y, len, peak, px, few } = this; if (!y) return; const b = Math.round(row * .6 * px) / px, off = (row - b) / 2, end = y[y.length - 1] + row; const y0 = Math.round((this.top - 1) * px) / px; g.clearRect(x.left - 2, y0 - 1, this.w - x.left + 2, end - y0 + 3);
    for (let s = 0; s < 2; s++) { const at = s ? x.right : x.left; g.fillStyle = '#ffffff14'; for (const m of MARKS) g.fillRect(Math.round((at + Math.sqrt(m) * x.long) * px) / px, y0, 1 / px, end - y0);
      for (let i = 0; i < y.length; i++) { const k = 2 * (few ? this.rows[i] : i) + s, l = len[k], p = peak[k]; if (l > .02) { g.fillStyle = heat(l); g.fillRect(at, y[i] + off, l * x.long, b); } if (p > l + .02) { g.fillStyle = heat(Math.max(.35, p)); g.fillRect(at + p * x.long - 1, y[i] + off, 1, b); } } }
  }
  /** For whoever listens: the three busiest, in words. Not read out by itself. */
  tell(e) {
    const top = [...Array(N).keys()].sort((a, b) => Math.max(e[2 * b], e[2 * b + 1]) - Math.max(e[2 * a], e[2 * a + 1])).slice(0, 3), pc = v => Math.round(Math.min(1, v) * 100);
    this.text.textContent = 'Busiest muscles: ' + top.map(k => { const [l, r] = [pc(e[2 * k]), pc(e[2 * k + 1])]; return `${GROUPS[k][1].replace('fem.', 'femoris').replace('lumb.', 'lumborum')} ${Math.abs(l - r) < 6 ? `${Math.max(l, r)} percent` : `left ${l}, right ${r} percent`}`; }).join(', ') + '.';
  }
}
