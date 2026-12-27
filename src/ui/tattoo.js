// Tattoos in the Skin tab: pick a drawing or a picture, put it somewhere with one press, drag it over the skin, set size, turn, ink and strength. What is drawn is in src/tattoo.js.
import { h, toast, clamp, calm } from './dom.js';
import { group, choice, range } from './widgets.js';
import { SCALP } from '../hair/styles.js';
import { DESIGNS, drawing, read, readInks, spared, MOST, SIZE } from '../tattoo.js';
const KEY = 'skin.tattoos', INKS = 'skin.inks', INK = [['#15181c', 'Black'], ['#3a4048', 'Faded'], ['#1f3a5c', 'Blue'], ['#1f5140', 'Green'], ['#8c1f22', 'Red'], ['#6a2c5a', 'Purple'], ['#b06a1c', 'Ochre']];
const ROOM = 160000; // characters a picture may take: eight of them have to fit beside all other settings in the browser's storage, which holds 2.5 to 5 million
/** Remembers the last answer: the panel asks many times a second, and pictures are long texts. */
const once = f => { let k = [], v; return (...a) => { if (a.length !== k.length || a.some((x, i) => x !== k[i])) { v = f(...a); k = a; } return v; }; };
export function createTattoo({ engine: E, store: S, rig, app }) {
  const H = E.human, ink = E.skin?.ink; if (!ink) return null; let on = 0, drag = null, asked = 0;
  const pictures = once(readInks), parsed = once((t, i, photo) => read(t, H.nBody, pictures(i), photo ? spared(E) : null)), inks = () => pictures(S.get(INKS)), list = () => parsed(S.get(KEY), S.get(INKS), !!E.people?.current?.local).map(t => ({ ...t })), text = L => L.length ? JSON.stringify(L.map(t => ({ ...t, u: +t.u.toFixed(4), v: +t.v.toFixed(4), s: +t.s.toFixed(4), r: Math.round(t.r) }))) : '';
  const save = L => S.edit(KEY, text(L)), change = o => { const L = list(); if (L[on]) { Object.assign(L[on], o); save(L); } }, now = () => list()[on];

  // ---- places: a point inside the body and a direction in which the skin lies, both for the average body, and the largest size that stays clear of a collar or a strap ----
  const J = n => { const j = H.jointIndex[n]; return [0, 1, 2].map(k => H.templateJoints[j * 3 + k]); }, limb = (a, b, t) => { const p = J('left_' + a), q = J('left_' + b); return p.map((x, k) => x + (q[k] - x) * t); };
  const PLACES = {
    Cheek: () => { const n = J('head'); return [[0, n[1] + .02, n[2]], [.62, 0, .72], .035]; }, Neck: () => { const n = J('neck'); return [[0, n[1] + .098, n[2] + .015], [1, 0, 0], .045]; }, 'Back of neck': () => { const n = J('neck'); return [[0, n[1] + .098, n[2] + .03], [0, 0, -1], .045]; },
    Shoulder: () => [J('left_arm'), [1, .35, .1]], 'Upper arm': () => [limb('arm', 'elbow', .5), [1, 0, .15]], Forearm: () => [limb('elbow', 'hand', .5), [1, 0, .25]], Hand: () => [limb('elbow', 'hand', 1.28), [1, 0, .1], .06],
  }, MIDDLE = 'Back of neck', FIRST = ['Forearm', 'Upper arm', 'Neck', 'Shoulder', 'Hand', MIDDLE, 'Cheek'], places = {}; // FIRST: where a new one goes, as far as there is bare skin
  let corner; /** Calls f(vertex, triangle) for the skin, each vertex once. */
  const skin = f => { const G = H.a.rGeo; if (!corner) { corner = new Map(); for (const m of ['idx_skinBody', 'idx_skinHead']) { const x = H.a[m]; for (let i = 0; i < x.length; i += 3) for (let k = 0; k < 3; k++) { const g = G[x[i + k]]; if (!corner.has(g)) corner.set(g, [g, G[x[i + (k + 1) % 3]], G[x[i + (k + 2) % 3]]]); } } } for (const [g, t] of corner) f(g, t); };
  /** The triangle of a place on the left (1) or right (-1): [a, b, c]. */
  const place = (n, side) => places[n + side] ||= (() => { const [c, d] = PLACES[n](), l = Math.hypot(...d), R = H.template; let best = 9, out; skin((g, t) => { const p = [side * R[g * 3] - c[0], R[g * 3 + 1] - c[1], R[g * 3 + 2] - c[2]], a = p.reduce((s, x, k) => s + x * d[k] / l, 0); if (a < .005 || a > .12) return; const q = Math.hypot(...p.map((x, k) => x - a * d[k] / l)) + a * .02; if (q < best) { best = q; out = t; } }); return out; })();
  /** The same spot on the other side. */
  const mirror = a => { const R = H.template, g = a[0] * 3; let best = 9, out = a; skin((v, t) => { const q = Math.hypot(R[v * 3] + R[g], R[v * 3 + 1] - R[g + 1], R[v * 3 + 2] - R[g + 2]); if (q < best) { best = q; out = t; } }); return out; };
  const side = t => Math.sign(H.template[t.a[0] * 3]) || 1, where = t => t.u === 0 && t.v === 0 ? Object.keys(PLACES).find(n => place(n, side(t))[0] === t.a[0] || place(n, -side(t))[0] === t.a[0]) ?? null : null;
  /** Cloth lies over this spot, asked in the rest pose: straight up from the skin, less than 5 cm away, with its outside outwards (the shirt beside a hanging arm does not count). The garments' own lists of hidden skin stop well before their edges. */
  let wear = ''; const known = new Map(), covered = t => {
    const W = E.clothes?.worn || [], R = H.rest, k = W.map(w => w.id + w.off) + '|' + H.shapeVersion, id = t.a.join(); if (k !== wear) { wear = k; known.clear(); } if (known.has(id)) return known.get(id); const at = g => [R[g * 3], R[g * 3 + 1], R[g * 3 + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const [A, B, C] = t.a.map(at), o = A.map((v, i) => (v + B[i] + C[i]) / 3), m = x(sub(B, A), sub(C, A)), l = Math.hypot(...m) || 1, n = m.map(v => v / l); const lies = w => { const { idx, rGeo } = w; for (let i = 0; i < idx.length; i += 3) { const g = (rGeo[idx[i]] + w.off) * 3; if (Math.abs(R[g] - o[0]) > .08 || Math.abs(R[g + 1] - o[1]) > .08 || Math.abs(R[g + 2] - o[2]) > .08) continue; const p = at(g / 3), e = sub(at(rGeo[idx[i + 1]] + w.off), p), f = sub(at(rGeo[idx[i + 2]] + w.off), p), c = x(n, f), d = dot(e, c); if (d > -1e-12) continue; const s = sub(o, p), u = dot(s, c) / d, q = x(s, e), v = dot(n, q) / d, h = dot(f, q) / d; if (u >= 0 && v >= 0 && u + v <= 1 && h > -.002 && h < .05) return true; } return false; };
    const out = W.some(w => t.a.every(g => w.hidden[g]) || lies(w)); known.set(id, out); return out;
  };
  const bare = () => E.clothes?.garments?.singlet ? 'a singlet leaves arms and shoulders free' : 'a tee leaves the forearms free';
  /** Long hair falls over this place. */
  const veiled = n => { const h = SCALP[S.get('hair.style')]; return /neck$/i.test(n) && !!h && h.flow !== 'tie' && h.len[2] * (S.get('hair.length') ?? 1) > .12; };
  /** On the eye itself, or behind it. */
  const eye = p => { const R = H.template; return H.meta.eyes.some(e => Math.hypot(...[0, 1, 2].map(k => R[p.a[0] * 3 + k] - e[k])) < e[3] * 1.35); };

  /** The face of somebody made from a photo stays free. */
  const kept = p => !!spared(E)?.(p.a[0]);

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
  const spot = p => { const R = H.rest, w = [1 - p.u - p.v, p.u, p.v]; return [0, 1, 2].map(k => p.a.reduce((s, g, i) => s + w[i] * R[g * 3 + k], 0)); }, far = (a, b) => Math.hypot(...spot(a).map((x, k) => x - spot(b)[k]));
  /** Turns the view to a tattoo when it cannot be seen well from here. */
  function look(t) {
    if (!rig.enabled || covered(t)) return; const { p } = stand(), [A, B, C] = t.a.map(g => [p[g * 4], p[g * 4 + 1], p[g * 4 + 2]]), u = B.map((x, k) => x - A[k]), v = C.map((x, k) => x - A[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], turn = Math.atan2(n[0], n[2]) * 180 / Math.PI, off = Math.abs(((turn - rig.goal.yaw + 540) % 360 + 360) % 360 - 180); if (off < 40 && rig.goal.span < .8 && Math.hypot(...A.map((x, k) => x - rig.goal.f[k])) < rig.goal.span * .35) return;
    rig.view = null; rig.sharp = null; rig.go({ f: A, yaw: turn, pitch: 4, span: Math.max(.5, t.s * 4) }); rig._emit();
  }
  const say = t => { if (performance.now() > asked) { asked = performance.now() + 2500; toast(t); } };
  /** Puts the chosen tattoo on a spot; false if it cannot go there. */
  function put(p) { if (p === 'cloth') { say(`Clothes cover the skin there; ${bare()}.`); return false; } if (!p || eye(p)) return false; if (kept(p)) { say('The face of a person made from a photo stays free of tattoos.'); return false; } change({ a: p.a, u: clamp(p.u), v: clamp(p.v) }); return true; }

  // ---- moving it on the picture, only while the Skin tab is open: one finger drags, a second one turns it and changes its size, arrow keys go in small steps ----
  const cv = document.getElementById('view'), root = cv.parentElement, at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, live = () => app.panel?.tab === 'Skin' && rig.enabled && list().length > 0;
  /** The tattoo under a spot of the skin, the chosen one first. */
  const under = p => { const near = list().map((t, i) => [i, far(t, p) / t.s]).filter(x => x[1] < .55).sort((a, b) => (b[0] === on) - (a[0] === on) || a[1] - b[1]); return near.length ? near[0][0] : -1; };
  /** Where the middle of a tattoo is on the picture, so that it does not jump under the finger. */
  const center = t => { const w = [1 - t.u - t.v, t.u, t.v], s = pose.s; return [0, 1].map(k => t.a.reduce((q, g, i) => q + w[i] * s[g * 3 + k], 0)); };
  const over = e => { const p = hit(...at(e)); return p && p !== 'cloth' ? under(p) : -1; }, two = () => { const [p, q] = [...drag.p.values()]; return [Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI]; }, grab = () => { pose = null; stand(); const t = now(); Object.assign(drag, { s: [...drag.p.values()][0], c: center(t), size: t.s, r: t.r, from: drag.p.size > 1 ? two() : null }); };
  let next = 0, seen = 0; const move = () => { next = 0; if (!drag) return; const [q] = drag.p.values(); if (drag.from) { const [l, a] = two(); change({ s: clamp(drag.size * l / drag.from[0], ...SIZE), r: ((drag.r + a - drag.from[1] + 540) % 360 + 360) % 360 - 180 }); } else put(hit(drag.c[0] + q[0] - drag.s[0], drag.c[1] + q[1] - drag.s[1])); };
  root.addEventListener('pointerdown', e => {
    if (e.target !== cv || !live()) return; if (!drag) { if (e.button || e.shiftKey || e.altKey || rig.drag) return; pose = null; const i = over(e); if (i < 0) return; on = i; drag = { p: new Map() }; sync(); } e.stopPropagation(); e.preventDefault(); if (drag.p.size > 1) return; cv.setPointerCapture(e.pointerId); drag.p.set(e.pointerId, at(e)); grab();
  }, true);
  root.addEventListener('pointermove', e => {
    if (drag) { e.stopPropagation(); if (drag.p.has(e.pointerId)) { drag.p.set(e.pointerId, at(e)); next ||= requestAnimationFrame(move); } return; }
    if (e.pointerType === 'mouse' && !e.buttons && e.target === cv && performance.now() - seen > 250) { seen = performance.now(); cv.style.cursor = live() && over(e) >= 0 ? 'move' : ''; }
  }, true);
  const end = e => { if (!drag) return; e.stopPropagation(); if (next) { cancelAnimationFrame(next); move(); } /* the last bit of the way */ if (!drag.p.delete(e.pointerId)) return; if (drag.p.size) grab(); else drag = null; }; root.addEventListener('pointerup', end, true); root.addEventListener('pointercancel', end, true);
  /** A small step on the picture; the view turns to the tattoo first when it is on the far side. */
  function nudge(x, y) { const t = now(); if (!t || covered(t)) return; pose = null; stand(); const c = center(t), k = rig.ppm * .003, p = hit(c[0] + x * k, c[1] + y * k); if (p && p !== 'cloth' && far(p, t) < .012 + .006 * Math.hypot(x, y)) put(p); else if (p === 'cloth') put(p); else look(t); }

  // ---- the panel ----
  const full = () => list().length >= MOST && (toast(`There is room for ${MOST} tattoos. Remove one first.`), true);
  function add(d, more) {
    if (full()) return; const L = list(), free = FIRST.flatMap(n => (n === MIDDLE ? [1] : [1, -1]).map(k => [n, { a: place(n, k), u: 0, v: 0 }])).find(([n, p]) => !veiled(n) && !kept(p) && !covered(p) && !L.some(t => far(t, p) < (t.s + .07) * .5)) || ['Forearm', { a: place('Forearm', 1), u: 0, v: 0 }], most = PLACES[free[0]]()[2] || .07;
    const t = { d, ...free[1], s: Math.min(.07, most), r: 0, c: more ? '' : INK[0][0], o: .9 }; L.push(t); on = L.length - 1; S.batch({ ...more, [KEY]: text(L) }); W[2].el.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' }); /* its settings lie below the drawings */ look(t); toast(covered(t) ? `It is under the clothes; ${bare()}.` : 'Drag it on the skin to where it should be.', 5000);
  }
  const canvas = (w, h_) => { const c = h('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h_)) }), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g]; };
  /** Takes the paper away from a picture without transparency: what is as light as the corners becomes clear, what is darker is ink. Corners that are not light are not paper; then only white goes. */
  function lift(a, w, h_) {
    const c = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => { const L = [[], [], []], n = Math.max(1, Math.round(Math.min(w, h_) * .06)), x0 = x ? w - n : 0, y0 = y ? h_ - n : 0; for (let j = y0; j < y0 + n; j++) for (let i = x0; i < x0 + n; i++) for (let k = 0; k < 3; k++) L[k].push(a[(j * w + i) * 4 + k]); return L.map(l => l.sort((p, q) => p - q)[l.length >> 1]); });
    const paper = c.every(p => Math.min(...p) > 90 && Math.max(...p) - Math.min(...p) < 60) && Math.max(...c.map(p => p[1])) - Math.min(...c.map(p => p[1])) < 90; for (let j = 0; j < h_; j++) for (let i = 0; i < w; i++) { const o = (j * w + i) * 4, u = i / w, v = j / h_, r = [0, 1, 2].map(k => a[o + k] / (paper ? (c[0][k] * (1 - u) + c[1][k] * u) * (1 - v) + (c[2][k] * (1 - u) + c[3][k] * u) * v : 255)), q = clamp(((paper ? .9 : .96) - Math.min(...r)) / .8); if (q > 0) for (let k = 0; k < 3; k++) a[o + k] = clamp((r[k] - 1 + q) / q) * 255; a[o + 3] = q * 255; }
  }
  /** The visitor's picture, made small: cut to what is drawn on it, at most 512 pixels, and light enough to be kept with the settings on this device. */
  async function own(file) {
    if (full()) return; let m; try { if (!file.size || file.size > 1.2e8) throw new Error('size'); m = await createImageBitmap(file); } catch (e) { console.info('tattoo: ' + (e?.message || e)); return toast(file.size > 1.2e8 ? 'This file is too large. Choose a picture under 100 MB.' : /hei[cf]$/i.test(file.type || file.name) ? 'This browser cannot open HEIC pictures from an iPhone. Share it as a JPEG.' : 'This file could not be opened as a picture. Try a PNG or JPEG.'); }
    try {
      const k = Math.min(1, 1024 / Math.max(m.width, m.height)), [c, g] = canvas(m.width * k, m.height * k), w = c.width, h_ = c.height; g.drawImage(m, 0, 0, w, h_); const im = g.getImageData(0, 0, w, h_), a = im.data; let x0 = w, y0 = h_, x1 = -1, y1 = -1, clear = false; for (let i = 3; i < a.length; i += 4) if (a[i] < 250) { clear = true; break; } if (!clear) { lift(a, w, h_); g.putImageData(im, 0, 0); }
      for (let i = 3; i < a.length; i += 4) if (a[i] > 24) { const x = (i >> 2) % w, y = (i >> 2) / w | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } if (x1 < 0) return toast('There is nothing to see on this picture: it is all white or clear.');
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1; let url; for (const most of [512, 384, 256, 160]) { const q = Math.min(1, most / Math.max(bw, bh)), [d, o] = canvas(bw * q, bh * q); o.drawImage(c, x0, y0, bw, bh, 0, 0, d.width, d.height); url = d.toDataURL('image/webp', .9); /* PNG where the browser cannot write WebP */ if (url.length < ROOM) break; }
      const used = new Set(list().map(t => t.d)), I = Object.fromEntries([...inks()].filter(([k]) => used.has(k))), id = 'i' + Date.now().toString(36).slice(-8); I[id] = url; if (full()) return; add(id, { [INKS]: JSON.stringify(I) }); if (!S.write()) toast('This browser has no room to keep the picture, so it is here only until you close the page.', 9000);
    } catch (e) { console.warn(e); toast('This picture could not be used. Try a smaller PNG or JPEG.'); } finally { m.close?.(); }
  }
  function remove() { const L = list(), [t] = L.splice(on, 1); if (!t) return; on = Math.max(0, Math.min(on, L.length - 1)); const I = [...inks()].filter(([k]) => L.some(x => x.d === k)); S.batch({ [KEY]: text(L), [INKS]: I.length ? JSON.stringify(Object.fromEntries(I)) : '' }); sync(); chips.children[on]?.focus({ preventScroll: true }); }
  /** One press to a place, on the side where the tattoo is. */
  function go(n, k = side(now())) { const a = place(n, k); change({ a, u: 0, v: 0, s: Math.min(now().s, PLACES[n]()[2] || SIZE[1]) }); look(now()); if (veiled(n)) say('Long hair falls over it. A short or tied style shows it.'); }

  const input = h('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true, id: 'tattoofile', 'aria-label': 'Tattoo picture', onchange: () => { const f = input.files[0]; input.value = ''; if (f) own(f); } });
  const step = e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); const n = e.shiftKey ? 4 : 1; nudge(k[0] * n, k[1] * n); };
  let key = null; const chips = h('div.grid', { role: 'group', 'aria-label': 'Your tattoos', style: { '--cols': 4 }, onkeydown: step }), rest = h('div.sub');
  const val = (k, label, min, max, step, show, hint, f = 1) => range(S, { label, min, max, step, show, hint, get: () => now() ? now()[k] * f : NaN, set: v => change({ [k]: v / f }) }), W = [
    val('s', 'Size', SIZE[0] * 100, SIZE[1] * 100, .1, v => `${v.toFixed(1)} cm`, 'Width of the drawing on the skin', 100), val('r', 'Turn', -180, 180, 1, v => `${Math.round(v)}°`), val('o', 'Strength', 0, 1, .01, undefined, 'Old tattoos are paler'),
    choice(S, { label: 'Ink', options: INK.map(([value, label]) => ({ value, label, swatch: value })), get: () => now()?.c ?? null, set: c => change({ c }) }), choice(S, { label: 'Place', options: Object.keys(PLACES).map(value => ({ value, label: value })), cols: 3, off: n => { const t = now(), p = t && { a: place(n, side(t)) }; return !!t && (kept(p) || covered(p)); } /* what clothes cover, and the face of somebody from a photo */, get: () => { const t = now(); return t ? where(t) : null; }, set: n => go(n) })];
  const sides = choice(S, { name: 'Side', options: [{ value: -1, label: 'Right side' }, { value: 1, label: 'Left side' }], cols: 2, get: () => now() ? side(now()) : null, set: k => { const t = now(), n = where(t); if (side(t) === k) return; if (n) go(n, k); else { change({ a: mirror(t.a), u: 0, v: 0 }); look(now()); } } });
  const hidden = h('p.note', { hidden: true }), plain = h('button.wide', { onclick: () => change({ c: '' }) }, 'Use the picture’s own colors'); rest.append(h('p.note', null, 'Drag a tattoo on the picture to move it, or choose it here and use the arrow keys.'), chips, hidden, ...W.map(w => w.el), sides.el, plain, h('button.wide', { onclick: remove }, 'Remove this tattoo'));
  const picks = h('div.grid', { style: { '--cols': 4 } }, Object.entries(DESIGNS).map(([d, D]) => { const b = h('button.drawn.small', { 'aria-label': `Add a tattoo: ${D.label}`, onclick: () => add(d) }, D.label); b.insertAdjacentHTML('afterbegin', drawing(D)); return b; }));
  function sync() {
    const L = list(); if (on >= L.length) on = Math.max(0, L.length - 1); rest.hidden = !L.length; const k = L.map(t => t.d).join() + '|' + on; if (k !== key) {
      key = k; const I = inks(), held = chips.contains(document.activeElement); chips.replaceChildren(...L.map((t, i) => { const D = Object.hasOwn(DESIGNS, t.d) && DESIGNS[t.d], b = h('button.drawn.small', { 'aria-pressed': i === on, 'aria-label': `Tattoo ${i + 1}: ${D ? D.label : 'your picture'}`, onclick: () => { on = i; sync(); look(t); } }, D ? null : h('img.ink', { src: I.get(t.d), alt: '' }), `${i + 1}`); if (D) b.insertAdjacentHTML('afterbegin', drawing(D)); return b; })); if (held) chips.children[on]?.focus({ preventScroll: true });
    }
    const t = L[on]; if (t) { for (const w of W) w.sync(); sides.sync(); sides.el.hidden = Math.abs(H.template[t.a[0] * 3]) < .012; plain.hidden = Object.hasOwn(DESIGNS, t.d) || t.c === ''; if (hidden.hidden === covered(t)) { hidden.hidden = !hidden.hidden; hidden.textContent = `This one is under the clothes now; ${bare()}.`; } }
  }
  /* limits: how long the two texts may be when they are pasted or come from storage */ return { keys: [KEY, INKS], limits: { [KEY]: { has: t => t.length < 4000 }, [INKS]: { has: t => t.length < MOST * ROOM * 1.05 } }, hit, put, add, own, build() { const el = h('div', null, picks, input, h('button.wide.ownink', { onclick: () => input.click() }, 'Use your own picture'), rest); sync(); return group('Tattoos', [{ el, sync }], { note: 'Pick a drawing to add it. Pictures of your own stay on this device.' }); } };
}
