// Tattoos in the Skin tab: pick a drawing or a picture, put it somewhere with one press, drag it over the skin, set size, turn, ink and strength. What is drawn is in src/tattoo.js.
import { h, icon, toast, clamp } from './dom.js';
import { group, choice, range } from './widgets.js';
import { DESIGNS, drawing, read, readInks, MOST, SIZE, HEAVY } from '../tattoo.js';
const KEY = 'skin.tattoos', INKS = 'skin.inks', INK = [['#15181c', 'Black'], ['#3a4048', 'Faded'], ['#1f3a5c', 'Blue'], ['#1f5140', 'Green'], ['#8c1f22', 'Red'], ['#6a2c5a', 'Purple'], ['#b06a1c', 'Ochre']];
export function createTattoo({ engine: E, store: S, rig, app }) {
  const H = E.human, ink = E.skin?.ink; if (!ink) return null; let on = 0, drag = null, asked = 0;
  const inks = () => readInks(S.get(INKS)), list = () => read(S.get(KEY), H.nBody, inks()), text = L => L.length ? JSON.stringify(L.map(t => ({ ...t, u: +t.u.toFixed(4), v: +t.v.toFixed(4), s: +t.s.toFixed(4) }))) : '';
  const save = L => S.edit(KEY, text(L)), change = o => { const L = list(); if (L[on]) { Object.assign(L[on], o); save(L); } };

  // ---- places ----
  const J = n => { const j = H.jointIndex[n]; return [0, 1, 2].map(k => H.templateJoints[j * 3 + k]); }, mid = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t), side = s => s === 'left' ? 1 : -1;
  const limb = (s, a, b, t, d) => () => [mid(J(`${s}_${a}`), J(`${s}_${b}`), t), d || [side(s), 0, .25]];
  const both = (n, f, most) => ['left', 'right'].map(s => [`${s[0].toUpperCase()}${s.slice(1)} ${n}`, f(s), most]), by = (s, x, y, d) => { const a = J(`${s}_arm`); return [[a[0] + side(s) * x, a[1] + y, a[2]], d]; };
  const PLACES = [['Left forearm', limb('left', 'elbow', 'hand', .5)], ['Right forearm', limb('right', 'elbow', 'hand', .5)], ['Left hand', () => { const [e, w] = [J('left_elbow'), J('left_hand')]; return [mid(e, w, 1.28), [1, 0, .1]]; }], ['Right hand', () => { const [e, w] = [J('right_elbow'), J('right_hand')]; return [mid(e, w, 1.28), [-1, 0, .1]]; }], /* above the collar: the skin below 1.46 m is under every top */ ['Side of the neck', () => { const n = J('neck'); return [[0, n[1] + .098, n[2] + .015], [1, 0, 0]]; }, .045], ['Back of the neck', () => { const n = J('neck'); return [[0, n[1] + .098, n[2] + .03], [0, 0, -1]]; }, .045],
    /* bare in a singlet; the third entry is the largest width that stays clear of its edge */ ...both('upper arm', s => limb(s, 'arm', 'elbow', .5, [side(s), 0, .15])), ...both('shoulder', s => () => [J(`${s}_arm`), [side(s), .35, .1]]), ...both('shoulder, front', s => () => by(s, -.012, -.02, [side(s) * .25, 0, 1]), .055), ...both('shoulder, back', s => () => by(s, -.012, 0, [side(s) * .15, 0, -1]), .055)];
  let corner; /** The triangle at the skin that lies in a direction from a point inside the limb: [a, b, c]. */
  const find = ([c, d]) => {
    const G = H.a.rGeo, R = H.template; if (!corner) { corner = new Map(); for (const m of ['idx_skinBody', 'idx_skinHead']) { const x = H.a[m]; for (let i = 0; i < x.length; i += 3) for (let k = 0; k < 3; k++) { const g = G[x[i + k]]; if (!corner.has(g)) corner.set(g, [g, G[x[i + (k + 1) % 3]], G[x[i + (k + 2) % 3]]]); } } }
    const l = Math.hypot(...d); let best = 9, out = null; for (const [g, t] of corner) { const p = [0, 1, 2].map(k => R[g * 3 + k] - c[k]), a = p.reduce((s, x, k) => s + x * d[k] / l, 0); if (a < .005 || a > .12) continue; const off = Math.hypot(...p.map((x, k) => x - a * d[k] / l)); const q = off + a * .02; if (q < best) { best = q; out = t; } } return out;
  };
  /** Not the face, and nothing that belongs to the inside of the mouth or the eyes. */
  const face = g => { const y = H.template[g * 3 + 1], z = H.template[g * 3 + 2]; return g < H.nHead && y > (z > .015 ? 1.476 : 1.535); };
  const covered = t => { const W = E.clothes?.worn || []; return t.a.every(g => W.some(w => w.hidden[g])); }; /* not the mask that is drawn: that leaves some skin under the edges of a top that moves */

  /** What is under a point of the picture: {a, u, v} on the skin, 'cloth', or null. Uses the body as it stands now. */
  let pose = null; function stand() {
    const now = performance.now(); if (!pose || now - pose.t > 120) { const gl = E.gl, P = H.rtPos[H.flip], rows = Math.ceil(H.nGeo / 512), p = new Float32Array(512 * rows * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, P.fb); gl.readPixels(0, 0, 512, rows, gl.RGBA, gl.FLOAT, p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); pose = { t: now, p, m: E.vp.slice(), s: new Float32Array(H.nGeo * 3) }; const m = pose.m, W = rig.size.w, h_ = rig.size.h; for (let i = 0; i < H.nGeo; i++) { const a = p[i * 4], b = p[i * 4 + 1], c = p[i * 4 + 2], w = m[3] * a + m[7] * b + m[11] * c + m[15]; pose.s[i * 3] = ((m[0] * a + m[4] * b + m[8] * c + m[12]) / w * .5 + .5) * W; pose.s[i * 3 + 1] = (.5 - (m[1] * a + m[5] * b + m[9] * c + m[13]) / w * .5) * h_; pose.s[i * 3 + 2] = w > .05 ? 1 / w : -1; } } return pose;
  }
  function hit(x, y) {
    const s = stand().s; let best = 0, out = null; const test = (idx, G, off, kind) => {
      for (let i = 0; i < idx.length; i += 3) {
        const a = G[idx[i]] + off, b = G[idx[i + 1]] + off, c = G[idx[i + 2]] + off, ax = s[a * 3] - x, bx = s[b * 3] - x, cx = s[c * 3] - x; if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) continue; const ay = s[a * 3 + 1] - y, by = s[b * 3 + 1] - y, cy = s[c * 3 + 1] - y; if ((ay > 0 && by > 0 && cy > 0) || (ay < 0 && by < 0 && cy < 0)) continue;
        const u = bx * cy - by * cx, v = cx * ay - cy * ax, w = ax * by - ay * bx, sum = u + v + w; if (!sum || u * sum < 0 || v * sum < 0 || w * sum < 0) continue; const za = s[a * 3 + 2], zb = s[b * 3 + 2], zc = s[c * 3 + 2]; if (za < 0 || zb < 0 || zc < 0) continue; const z = (u * za + v * zb + w * zc) / sum; if (z <= best) continue;
        best = z; out = kind ? 'cloth' : { a: [a, b, c], u: v * zb / sum / z, v: w * zc / sum / z };
      }
    };
    const A = H.a; test(A.idx_skinHead, A.rGeo, 0); test(A.idx_skinBody, A.rGeo, 0); for (const g of H.extras) if (g.idx && g.on !== false) test(g.idx, g.rGeo, g.off, true); return out;
  }
  /** Turns the view to a tattoo when it cannot be seen well from here. */
  function look(t) {
    if (!rig.enabled || covered(t)) return; const { p } = stand(), [A, B, C] = t.a.map(g => [p[g * 4], p[g * 4 + 1], p[g * 4 + 2]]), u = B.map((x, k) => x - A[k]), v = C.map((x, k) => x - A[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], turn = Math.atan2(n[0], n[2]) * 180 / Math.PI, off = Math.abs(((turn - rig.goal.yaw + 540) % 360 + 360) % 360 - 180); if (off < 40 && rig.goal.span < .8 && Math.hypot(...A.map((x, k) => x - rig.goal.f[k])) < rig.goal.span * .35) return;
    rig.view = null; rig.sharp = null; rig.go({ f: A, yaw: turn, pitch: 4, span: Math.max(.5, t.s * 4) }); rig._emit();
  }
  const say = t => { if (performance.now() > asked) { asked = performance.now() + 2500; toast(t); } };
  /** Puts the chosen tattoo on a spot; false if it cannot go there. */
  function put(p) { if (p === 'cloth') { say('Clothes cover the skin there. A tee leaves the forearms free, a singlet the shoulders too.'); return false; } if (!p) return false; if (face(p.a[0])) { say('Tattoos do not go on the face.'); return false; } change({ a: p.a, u: clamp(p.u), v: clamp(p.v) }); return true; }

  // ---- dragging on the picture, only while the Skin tab is open ----
  const cv = document.getElementById('view'), at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, live = () => app.panel?.tab === 'Skin' && rig.enabled && list().length > 0;
  /** The tattoo under a spot of the skin, the chosen one first. */
  const under = p => { const R = H.rest, w = [1 - p.u - p.v, p.u, p.v], q = [0, 1, 2].map(k => p.a.reduce((s, g, i) => s + w[i] * R[g * 3 + k], 0)), L = list(), near = L.map((t, i) => [i, Math.hypot(...ink.frame(t).C.map((x, k) => x - q[k])) / t.s]).filter(x => x[1] < .55).sort((a, b) => (b[0] === on) - (a[0] === on) || a[1] - b[1]); return near.length ? near[0][0] : -1; };
  const root = cv.parentElement; root.addEventListener('pointerdown', e => {
    if (e.target !== cv || e.button || e.shiftKey || e.altKey || drag || !live()) return; pose = null; const p = hit(...at(e)); if (!p || p === 'cloth') return; const i = under(p); if (i < 0) return; on = i; const L = list()[i]; drag = { id: e.pointerId, s: at(e), c: center(L) }; cv.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); sync();
  }, true);
  /** Where the middle of a tattoo is on the picture, so that it does not jump under the finger. */
  const center = t => { const w = [1 - t.u - t.v, t.u, t.v], s = pose.s; return [0, 1].map(k => t.a.reduce((q, g, i) => q + w[i] * s[g * 3 + k], 0)); };
  let next = null; root.addEventListener('pointermove', e => { if (!drag || e.pointerId !== drag.id) return; e.stopPropagation(); const q = at(e); if (!next) requestAnimationFrame(() => { const n = next; next = null; if (drag && n) put(hit(drag.c[0] + n[0] - drag.s[0], drag.c[1] + n[1] - drag.s[1])); }); next = q; }, true);
  const end = e => { if (!drag || e.pointerId !== drag.id) return; e.stopPropagation(); drag = null; }; root.addEventListener('pointerup', end, true); root.addEventListener('pointercancel', end, true);

  // ---- the panel ----
  const gap = (a, b) => Math.hypot(...[0, 1, 2].map(k => H.template[a * 3 + k] - H.template[b * 3 + k]));
  function add(d, more) {
    const L = list(); if (L.length >= MOST) return toast(`There is room for ${MOST} tattoos. Remove one first.`); const [free, most = .07] = PLACES.map(([, f, m]) => [find(f()), m]).find(([a]) => a && !L.some(t => gap(t.a[0], a[0]) < (t.s + .07) * .5) && !covered({ a })) || [find(PLACES[0][1]())], t = { d, a: free, u: 0, v: 0, s: Math.min(.07, most), r: 0, c: more ? '' : INK[0][0], o: .9 }; L.push(t); on = L.length - 1;
    S.batch({ ...more, [KEY]: text(L) }); look(t); toast(covered(t) ? 'It is under the clothes. Choose a tee under Clothes to see it.' : 'Drag it on the skin to where it should be.', 5000);
  }
  /** The visitor's picture, made small. White paper around a drawing without transparency is taken away. */
  async function own(file) {
    try {
      const m = await createImageBitmap(file), k = Math.min(1, 512 / Math.max(m.width, m.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(m.width * k)); c.height = Math.max(1, Math.round(m.height * k)); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, c.width, c.height); m.close();
      const im = g.getImageData(0, 0, c.width, c.height), a = im.data; let clear = false; for (let i = 3; i < a.length; i += 4) if (a[i] < 250) { clear = true; break; } if (!clear) { for (let i = 0; i < a.length; i += 4) { const low = Math.min(a[i], a[i + 1], a[i + 2]) / 255, q = clamp((.96 - low) / .9); if (q > 0) for (let j = 0; j < 3; j++) a[i + j] = clamp((a[i + j] / 255 - 1 + q) / q) * 255; a[i + 3] = q * 255; } g.putImageData(im, 0, 0); }
      let url = c.toDataURL('image/webp', .9); if (url.length >= HEAVY) throw new Error('too large'); const used = new Set(list().map(t => t.d)), I = Object.fromEntries([...inks()].filter(([k]) => used.has(k))), id = 'i' + Date.now().toString(36).slice(-8); I[id] = url; add(id, { [INKS]: JSON.stringify(I) });
    } catch (e) { console.warn(e); toast('This picture could not be used. Try a PNG or JPEG.'); }
  }
  function remove() { const L = list(), [t] = L.splice(on, 1); if (!t) return; on = Math.max(0, Math.min(on, L.length - 1)); const I = inks(); for (const k of I.keys()) if (!L.some(x => x.d === k)) I.delete(k); S.batch({ [KEY]: text(L), [INKS]: I.size ? JSON.stringify(Object.fromEntries(I)) : '' }); sync(); }

  const input = h('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true, id: 'tattoofile', 'aria-label': 'Tattoo picture', onchange: () => { const f = input.files[0]; input.value = ''; if (f) own(f); } });
  let key = null; const chips = h('div.grid', { role: 'group', 'aria-label': 'Your tattoos', style: { '--cols': 4 } }), rest = h('div.sub'), now = () => list()[on];
  const val = (k, label, min, max, step, show, hint, f = 1) => range(S, { label, min, max, step, show, hint, get: () => now() ? now()[k] * f : NaN, set: v => change({ [k]: v / f }) }), W = [
    val('s', 'Size', SIZE[0] * 100, SIZE[1] * 100, .1, v => `${v.toFixed(1)} cm`, 'Width of the drawing on the skin', 100), val('r', 'Turn', -180, 180, 1, v => `${Math.round(v)}°`), val('o', 'Strength', 0, 1, .01, undefined, 'Old tattoos are paler'),
    choice(S, { label: 'Ink', options: INK.map(([value, label]) => ({ value, label, swatch: value })), get: () => now()?.c ?? null, set: c => change({ c }) }), choice(S, { label: 'Place', options: PLACES.map(([label]) => ({ value: label, label })), cols: 2, get: () => { const t = now(); return t && t.u === 0 && t.v === 0 ? PLACES.find(([, f]) => find(f())?.[0] === t.a[0])?.[0] ?? null : null; }, set: l => { const [, f, most = SIZE[1]] = PLACES.find(p => p[0] === l), a = find(f()); if (a) { change({ a, u: 0, v: 0, s: Math.min(now().s, most) }); look(now()); if (covered({ a })) toast(/shoulder|upper/.test(l) ? 'Clothes cover the skin there. Choose the singlet under Clothes to see it.' : 'Clothes cover the skin there.'); } } })];
  const hidden = h('p.note', { hidden: true }, 'This one is under the clothes now.'), plain = h('button.wide', { onclick: () => change({ c: '' }) }, 'Use the picture’s own colors'); rest.append(h('p.note', null, 'Drag a tattoo on the picture to move it.'), chips, hidden, ...W.map(w => w.el), plain, h('button.wide', { onclick: remove }, 'Remove this tattoo'));
  const picks = h('div.grid', { style: { '--cols': 4 } }, Object.entries(DESIGNS).map(([d, D]) => { const b = h('button.drawn.small', { 'aria-label': `Add a tattoo: ${D.label}`, onclick: () => add(d) }, D.label); b.insertAdjacentHTML('afterbegin', drawing(D)); return b; }));
  function sync() {
    const L = list(); if (on >= L.length) on = Math.max(0, L.length - 1); rest.hidden = !L.length; const k = L.map(t => t.d).join() + '|' + on; if (k !== key) {
      key = k; const I = inks(), held = chips.contains(document.activeElement); chips.replaceChildren(...L.map((t, i) => { const D = Object.hasOwn(DESIGNS, t.d) && DESIGNS[t.d], b = h('button.drawn.small', { 'aria-pressed': i === on, 'aria-label': `Tattoo ${i + 1}: ${D ? D.label : 'your picture'}`, onclick: () => { on = i; sync(); look(t); } }, D ? null : h('img.ink', { src: I.get(t.d), alt: '' }), `${i + 1}`); if (D) b.insertAdjacentHTML('afterbegin', drawing(D)); return b; })); if (held) chips.children[on]?.focus();
    }
    const t = now(); if (t) { for (const w of W) w.sync(); plain.hidden = Object.hasOwn(DESIGNS, t.d) || t.c === ''; hidden.hidden = !covered(t); }
  }
  return { keys: [KEY, INKS], hit, put, add, own, build() { const el = h('div', null, picks, input, h('button.wide.ownink', { onclick: () => input.click() }, 'Use your own picture'), rest); sync(); return group('Tattoos', [{ el, sync }], { note: 'Pick a drawing to add it.' }); } };
}
