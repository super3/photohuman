// "How a person comes together": bare mesh -> fitted -> relief -> skin -> eyes -> hair -> clothing -> light, with captions and a slow camera move.
// The whole picture is a function of the time (paint), so pausing, skipping and seeking are all the same thing.
import { h, ease, clamp, lerp, calm, toast } from './dom.js';
import { createShift } from '../materials/clay.js';
const OFF = 9, ON = -9, across = x => 6 + x, D = Math.PI / 180; // wipe positions, see layer() in shaders/common.glsl.js
// name, seconds in a film of 15 s, caption
const STEPS = [['mesh', 1.5, 'Base mesh'], ['fit', 2.2, 'Fitted to\nthe person'], ['relief', 1.8, 'Skin relief'], ['skin', 1.4, 'Skin'], ['eyes', .9, 'Eyes'], ['hair', 2.7, 'Hair,\nstrand by strand'], ['cloth', 1.3, 'Clothing'], ['light', 3.2, 'Light']];
const VISIT = 24, NEW = 13;                       // seconds for a visitor, and right after somebody was made from a photo
const DARK = [.026, .028, .032], FILL = .3;       // studio backdrop; share of the room's own strength that its reflections have in the studio
// studio light per step: main lamp, second lamp from behind, even light. The relief gets a small lamp from far to the side.
const lamp = (yaw, pitch, power, size, warm) => ({ yaw, pitch, power, size, warm }), LOOK = {
  mesh: [lamp(-2, 38, 1.3, 16, .08), lamp(150, 24, .8, 9, -.12), .08], relief: [lamp(-40, 26, 1.55, 5, .08), lamp(128, 24, 1.0, 9, -.12), .11],
  skin: [lamp(-14, 24, 2.6, 15, .1), lamp(153, 30, 2.2, 9, -.12), .22] }; // the lamp stands low enough to reach under the chin: a neck left to scattered light alone looks redder than the face
LOOK.fit = LOOK.mesh; for (const k of ['eyes', 'hair', 'cloth', 'light']) LOOK[k] = LOOK.skin;
let film = new URLSearchParams(location.search).get('film'); // ?build&film=15 plays the clean version of that length, once

export function createBuildup({ engine: E, store: S, rig, app }) {
  const el = document.getElementById('buildup'); let run = null, ending = false, soon = false;
  /** at: step to start with (name or number), or the options themselves.
   *  seconds: total length; clean: no Skip button and no dots, and it stays on the finished picture until stop(); now: starts at once, without the fade from black;
   *  short: the quicker version for somebody new; picture: shown in the corner instead of the small portrait. */
  async function play(at = 0, o = {}) {
    if (run || soon) return; soon = true; try { await S.idle(); } finally { soon = false; } if (run) return; if (typeof at === 'object') { o = at || {}; at = o.at || 0; } if (film != null) { o = { seconds: +film || 15, clean: true, now: true, ...o }; film = null; }
    const { short = false, picture = null, clean = false } = o, now = o.now || calm.matches, H = E.human, P = E.params, p = E.people?.current, L = P.layers, back = document.activeElement; app.closeAll?.();
    // ---- how long each step takes; nobody waits for hair that is not there
    const has = (g, none) => P[g]?.style && !none.includes(P[g].style), steps = STEPS.map(s => [...s]), bald = !has('hair', ['bald', 'none']) && !has('beard', ['none']); if (bald) { steps[5] = ['hair', 1.4, 'Brows\nand lashes']; steps[7][1] += 1.3; } const G_ = has('glasses', ['none']), R_ = has('earrings', ['none']); if (G_ || R_) { steps[6][2] = G_ && R_ ? 'Clothing, glasses\nand earrings' : G_ ? 'Clothing\nand glasses' : 'Clothing\nand earrings'; steps[6][1] += .5; steps[7][1] -= .5; }
    const total = o.seconds || (short ? NEW : VISIT), scale = total / steps.reduce((n, s) => n + s[1], 0); let sum = 0; for (const s of steps) { s[1] *= scale; s[3] = sum; sum += s[1]; } const T = Object.fromEntries(steps.map(s => [s[0], { at: s[3], len: s[1] }]));
    /** Progress 0..1 of something that begins a after step n began and takes b (shares of the step), at most `most` seconds. */
    const during = (t, n, a, b, most = 9) => clamp((t - T[n].at - a * T[n].len) / Math.min(b * T[n].len, most));
    const keep = { layers: { ...L }, cam: rig.save(), face: { ...H.sliders.face }, person: { base: H.personBase, joints: H.personJoints, eyes: H.personEyes }, aperture: P.aperture, power: P.envIntensity, yaw: E.env.yaw, room: P.backdrop, bg: P.backdropColor, key: { ...P.key }, rim: { ...P.rim }, lids: P.eyes?.lids, relief: P.skin?.relief, hold: E.hair?.hold, gaze: P.acting?.gaze }; S.frozen = S.full(); S.muted = true;
    // ---- page
    const cap = h('h2'), dots = steps.map(() => h('i')), skip = h('button', { onclick: () => stop() }, 'Skip'), shade = h('div.shade'), haze = h('div', { style: { position: 'absolute', inset: 0, opacity: 0, pointerEvents: 'none' } }); let pic = picture || p?.thumb && h('img', { src: E.people.thumb ? E.people.thumb(p) : `${E.base}people/${p.thumb}`, alt: '', onerror: e => e.target.remove() }), wide, size;
    const note = h('p', null, p?.local ? 'Head and body shape:\nGoogle GNM, an open model.\nMade on this device from a photo.' : 'Head and body shape:\nGoogle GNM, an open model.\nThe person is made up.'), box = h('div.cap', null, pic, cap);
    /** Sizes for the window as it is now; phones keep those of the style sheet. The caption gets smaller as the window gets squarer, or it would run into the head. */
    const dress = () => {
      size = innerWidth + innerHeight * 1e5; wide = innerWidth > innerHeight * 1.1; const big = wide && innerHeight > 480, u = 'min(1vw,1.78vh)', on = (e, s) => { if (e) for (const k in s) e.style[k] = big ? s[k] : ''; };
      el.classList.toggle('side', wide); on(cap, { fontSize: `clamp(30px,min(5.4vw,9.6vh,8.2vw - 4.9vh),130px)`, fontWeight: 550 }); on(note, { fontSize: `clamp(13px,calc(1.65*${u}),40px)` }); on(pic, { width: `clamp(64px,calc(12*${u}),290px)`, borderRadius: `calc(1.1*${u})` }); on(box, { gap: `calc(2*${u})` }); haze.style.background = wide ? 'radial-gradient(48% 78% at 0 22%,#0000006b,#0000)' : 'linear-gradient(#000000a6,#00000059 20%,#0000 36%)'; // keeps the caption readable in front of bright windows
      if (!wide && innerHeight < 640) { cap.style.fontSize = '6.8vw'; box.style.gridTemplateColumns = 'auto 1fr'; } else box.style.gridTemplateColumns = ''; // small phones: beside the picture, clear of the head
    }; dress(); cap.style.animationDuration = '.3s'; cap.style.textShadow = '0 0 .8em rgb(0 0 0/.4), 0 .02em .14em rgb(0 0 0/.4)';
    el.replaceChildren(shade, haze, box, h('div.foot', null, !clean && h('div.dots', { 'aria-hidden': 'true' }, dots), note), ...(clean ? [] : [skip])); run = { t: 0, step: -1, done: false, total, steps };
    if (!now) shade.classList.add('on'); el.hidden = false; document.documentElement.classList.add('demo'); if (!now) await new Promise(r => setTimeout(r, 260)); if (!run) return; if (!picture && (!pic || other(S))) { const c = portrait(); if (c) { if (pic) pic.replaceWith(c); else box.prepend(c); pic = c; dress(); } } app.relayout(); rig.enabled = false; if (!clean) skip.focus({ preventScroll: true });
    // ---- the average head on this person's neck
    const n3 = H.nHead * 3, me = keep.person, F = H.a?.headFade, avg = (() => {
      if (!H.template || !H.templateJoints || !F) return null; const a = H.template, b = me.base, off = [0, 0, 0]; let c = 0; for (let v = 0; v < H.nHead; v++) if (F[v] < .06) { c++; for (let k = 0; k < 3; k++) off[k] += b[v * 3 + k] - a[v * 3 + k]; } for (let k = 0; k < 3; k++) off[k] /= c || 1;
      const base = b.slice(), move = new Float32Array(H.nHead), R = H.a.ring, joints = Float32Array.from(me.joints), eyes = me.eyes.map((e, i) => Array.from(e, (x, k) => H.meta.eyes[i][k] + (k < 3 ? off[k] : 0))); for (let v = 0; v < n3; v++) base[v] += F[v / 3 | 0] * (a[v] + off[v % 3] - b[v]); for (const j of [5, 6, 7]) for (let k = 0; k < 3; k++) joints[j * 3 + k] = H.templateJoints[j * 3 + k] + off[k];
      for (let v = 0; v < H.nHead; v++) { let x = 0, y = 0, z = 0; const q = i => { const g = R[v * 8 + (i & 7)] * 3, u = v * 3; return [base[g] - base[u], base[g + 1] - base[u + 1], base[g + 2] - base[u + 2]]; }; for (let i = 0; i < 8; i++) { const s = q(i), t = q(i + 1); x += s[1] * t[2] - s[2] * t[1]; y += s[2] * t[0] - s[0] * t[2]; z += s[0] * t[1] - s[1] * t[0]; } const l = Math.hypot(x, y, z) || 1; move[v] = ((b[v * 3] - base[v * 3]) * x + (b[v * 3 + 1] - base[v * 3 + 1]) * y + (b[v * 3 + 2] - base[v * 3 + 2]) * z) / l; }
      return { base, joints, eyes, move, mix: { base: b.slice(), joints: joints.slice(), eyes } };
    })(); let fitted = 1, shift = null; try { shift = avg && createShift(E, avg.move); } catch (e) { console.warn(e); }
    const fit = k => {
      if (!avg || fitted === k) return; fitted = k; for (const n in keep.face) H.sliders.face[n] = keep.face[n] * k; if (P.eyes) P.eyes.lids = (keep.lids || 0) * k; if (k >= 1) return H.setPerson(me);
      const a = avg.base, b = me.base, o = avg.mix; for (let i = 0; i < n3; i++) o.base[i] = a[i] + (b[i] - a[i]) * k; for (let i = 0; i < 48; i++) o.joints[i] = lerp(avg.joints[i], me.joints[i], k); o.eyes = me.eyes.map((e, i) => Array.from(e, (x, j) => lerp(avg.eyes[i][j], x, k))); H.setPerson(o);
    };
    if (E.hair) E.hair.hold = true; // the hair of the finished person waits; it need not grow for every shape in between
    // ---- light: the place is there from the start, only its lamps, sky and picture are faded in at the end, so nothing is swapped and nothing can flash
    try { if (E.env.cur?.meta.id !== P.env) await E.env.set(P.env); } catch (e) { console.warn(e); } if (!run) return;
    const home = E.env.cur, sky = home.meta.sh, seen = E.env.onFace(), stage = { ...home, meta: { ...home.meta, exposure: home.meta.exposure && (y => home.meta.exposure(y, seen)) /* the lights fade, the camera stays as it is */, sh: sky.map(c => c.slice()), lights: home.meta.lights.map(l => ({ ...l, irr: l.irr.slice() })) } }; E.env.cur = stage; P.backdrop = 'room'; const plain = keep.room !== 'room';
    const all = stage.meta.lights, light = (fill, u) => { // fill: even light of the studio; u: how much of the person's own place has arrived. Everything is a straight cross-fade in linear light, or the face would go dark halfway.
      const I = P.envIntensity = Math.max(.001, lerp(FILL * Math.min(1, keep.power), keep.power, u)), g = fill / .282095 / I * (1 - u), q = u * keep.power / I, M = stage.meta; M.lights = u > 0 ? all : []; M.sh.forEach((c, i) => { const s = i === 0 ? 1 : i === 1 ? .22 : 0; for (let k = 0; k < 3; k++) c[k] = sky[i][k] * q + g * s * (k === 2 ? 1.05 : 1); }); all.forEach((l, i) => { const w = q * (i < 2 ? 1 : clamp(u * 2.5 - 1.5)); home.meta.lights[i].irr.forEach((x, k) => l.irr[k] = x * w); });
    };
    /** A lamp on its way to another setting; one that ends switched off fades out where it stands. The one from behind is gone at 60 %, which makes room for the place's third light (four at a time). */
    const blend = (l, a, b, u) => { if (u >= 1) return Object.assign(l, b); if (!b.on) { const v = l === P.rim || keep.rim.on ? clamp(u / .6) : u; return Object.assign(l, a, { on: v < 1, power: a.power * (1 - v) }); } l.on = true; for (const n of ['pitch', 'power', 'size', 'warm']) l[n] = lerp(a[n], b[n], u); l.yaw = a.yaw + ((b.yaw - a.yaw + 540) % 360 + 360) % 360 * u - 180 * u; };
    // ---- camera: starts on the person's left, comes past the front, looks from the other side and settles. The head fills the picture; hair gets room.
    let crown = -9; for (let v = 0; v < H.nHead; v++) crown = Math.max(crown, me.base[v * 3 + 1]); crown += .018 - (me.eyes[0][1] + me.eyes[1][1]) / 2;
    const top = () => { const v = E.hairVolume, m = v?.matrix; return Math.max(crown, v?.on && m[5] ? (1 - m[13]) / m[5] - rig.eyeY() + .018 : 0); }, still = calm.matches; let tall = top(); const HEAD = .362, eyeAt = wide ? .335 : .42;
    const camera = t => {
      const u = t / total, a = .78, yaw = still ? 14 : u < a ? lerp(36, -24, ease((u / a) ** 1.3)) : lerp(-24, -7, ease((u - a) / (.97 - a))), g = ease(clamp((t - T.skin.at - .5 * T.skin.len) / (.5 * T.skin.len + T.eyes.len + .66 * T.hair.len))), m = ease(clamp(u / .8)), at = lerp(eyeAt, clamp(eyeAt + (tall - .125) * 1.1, eyeAt, eyeAt + .09), g), span = Math.max(lerp(HEAD, .325, m), crown / at, g * tall / at) * (wide ? 1 : 1.08);
      return { f: [0, rig.eyeY() - (.5 - at) * span, .02], span, yaw, pitch: 2, fov: 23 };
    };
    // ---- the picture at time t
    const paint = t => {
      let i = steps.length - 1; while (i && t < steps[i][3]) i--; const name = steps[i][0];
      if (i !== run.step) { run.step = i; cap.textContent = steps[i][2]; cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); dots.forEach((d, j) => { d.className = j < i ? 'past' : j === i ? 'now' : ''; }); }
      const f = ease(during(t, 'fit', .22, .62)), wipe = (n, a, b, w0, w1, most) => { const k = during(t, n, a, b, most); return k <= 0 ? OFF : k >= 1 ? ON : lerp(w0, w1, ease(k)); }, EY = rig.eyeY(); fit(f); if (E.hair && f >= 1) E.hair.hold = keep.hold; if (shift) shift.amount = .62 * ease(during(t, 'fit', 0, .2)) * (1 - ease(during(t, 'fit', .8, .2)));
      L.relief = wipe('relief', .06, .6, across(-.125), across(.125), 1.5); L.skin = wipe('skin', .06, .62, EY + .15, EY - .33, 1.6); L.cloth = wipe('cloth', .06, .62, across(-.31), across(.31), 1.5); const e = during(t, 'eyes', .12, .4, .5); L.eyes = e <= 0 ? OFF : e >= 1 ? ON : 4 - e; L.wire = E.noWire || L.relief === ON ? 0 : 1; L.hair = during(t, 'hair', .02, .88); if (P.skin) P.skin.relief = keep.relief * lerp(1.7, 1, ease(during(t, 'skin', 0, .75))); // deeper lines while there is no colour that shows them
      // light
      const u = ease(during(t, 'light', .03, .32, 1.6)), order = ['mesh', 'relief', 'skin']; let A = LOOK.mesh, B = A, w = 0; for (const n of order.slice(1)) { const k = ease(during(t, n, 0, n === 'relief' ? .75 : .6, 2.4)); if (k > 0) { A = LOOK[order[order.indexOf(n) - 1]]; B = LOOK[n]; w = k; } }
      if (P.acting) P.acting.gaze = u ? keep.gaze : 'ahead'; // looks up at the viewer when the light comes on
      const mid = q => Object.fromEntries(Object.keys(A[q]).map(n => [n, lerp(A[q][n], B[q][n], w)])); light(lerp(A[2], B[2], w), u); blend(P.key, { on: true, ...mid(0) }, keep.key, u); blend(P.rim, { on: true, ...mid(1) }, keep.rim, u); L.room = plain ? 0 : u; haze.style.opacity = u; el.style.setProperty('--lit', u); P.backdropColor = DARK.map((x, k) => lerp(x, plain ? keep.bg[k] : x, u)); P.aperture = lerp(1, keep.aperture, ease(during(t, 'cloth', .3, .7)));
      const c = camera(t); E.env.yaw = keep.yaw - (c0.yaw - 16) * D; rig.tween = null; Object.assign(rig.goal, c); return name;
    }, c0 = camera(total);
    const put = t => {
      run.t = clamp(t, 0, total); tall = top(); paint(run.t); rig.go({ ...rig.goal }, 0); settle();
      const g = E.glasses, on = run.t - T.cloth.at - .06 * T.cloth.len - Math.min(.31 * T.cloth.len, .75); if (g?.worn) { g.come = 0; g.was = false; for (let i = clamp(on, 0, 1.2) * 30; i > 0; i--) g.update(E, 1 / 30); } // they glide in by the clock
    };
    run.finish = () => {
      if (!run) return; run = null; document.documentElement.classList.remove('demo'); el.hidden = true; el.replaceChildren(); shift?.remove(); fit(1); Object.assign(H.sliders.face, keep.face); if (E.hair) E.hair.hold = keep.hold; if (P.eyes) P.eyes.lids = keep.lids; if (P.skin) P.skin.relief = keep.relief; if (P.acting) P.acting.gaze = keep.gaze; Object.assign(L, keep.layers); Object.assign(P, { backdrop: keep.room, backdropColor: keep.bg, envIntensity: keep.power, aperture: keep.aperture }); Object.assign(P.key, keep.key); Object.assign(P.rim, keep.rim); if (E.env.cur === stage) E.env.cur = home; E.env.yaw = keep.yaw;
      E.reset = true; rig.enabled = true; rig.restore(keep.cam); S.muted = false; S.frozen = null; app.relayout(); if (back?.isConnected) back.focus({ preventScroll: true }); app.demoDone?.();
    };
    run.step_ = dt => {
      const r = run; if (!r) return; if (size !== innerWidth + innerHeight * 1e5) dress(); tall += (top() - tall) * Math.min(1, dt * 4); r.t += Math.min(dt, .1); if (r.t < T.eyes.at + T.eyes.len || clean && Math.abs(r.t - total) < .9) E.acting?.blinker?.wake?.(); if (r.t >= total) { r.done = true; if (!clean && r.t >= total + 1.2) stop(); } paint(Math.min(r.t, total));
    };
    run.seek = put; rig.sharp = null; rig.view = null; put(typeof at === 'number' ? steps[clamp(at | 0, 0, 7)][3] : T[at]?.at || 0); H.shape(); shade.classList.remove('on'); if (run.skip) stop();
  }
  /** The next picture starts at rest: the head already looks where it should, and the hair is not thrown about by the jump. */
  const settle = () => { E.reset = true; if (E.acting) E.acting.begun = false; if (E.earrings) E.earrings.jolt = true; for (const L of Object.values(E.hair?.layers || {})) if (L?.sim) L.sim.fresh = true; E.human.cloth?.rest(); };
  /** Has the visitor changed something that the stored portrait does not show? */
  const other = S => { try { const x = S.export(); return Object.keys(x.face).length || Object.keys(x.p).some(k => /^(skin|eyes|hair|beard|brows|lashes|clothes|glasses|earrings)\./.test(k)); } catch { return false; } };
  /** A small portrait of the person as they are now, framed like the stored ones: a few live frames that nobody sees. */
  function portrait() {
    if (E.photo || E.hair?.busy) return null; const C = E.canvas, keep = { ...E.camera }, focus = E.focus, asp = C.width / C.height, tan = Math.tan(11.5 * D), t = tan * (asp < 1 ? Math.min(1.45, 1 / asp) : 1), far = Math.max(1, .8 * tan / (t * asp)), tall = rig.tall?.() || 0;
    try {
      Object.assign(E.camera, { target: [0, rig.eyeY() - .029 + tall * .4, .02], yaw: -14, pitch: 2, dist: (.82 + tall * 2) * far, fov: 23 }); E.acting?.blinker?.wake?.(); E.focus = E.part = null; settle(); for (let i = 0; i < 6; i++) E.render(1e-3);
      const g = E.grab(), H = g.height * tan / (t * far), W = H * .8, a = document.createElement('canvas'), c = document.createElement('canvas'); a.width = g.width; a.height = g.height; a.getContext('2d').putImageData(new ImageData(g.data, g.width, g.height), 0, 0); c.width = 288; c.height = 360; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, (g.width - W) / 2, (g.height - H) / 2, W, H, 0, 0, 288, 360); a.width = 0; return c;
    } catch (e) { console.info('portrait: ' + e.message); return null; } finally { Object.assign(E.camera, keep); E.focus = focus; settle(); }
  }
  async function stop() { if (run && !run.finish) run.skip = true; if (!run?.finish || ending) return; ending = true; const s = el.querySelector('.shade'); s?.classList.add('on'); await new Promise(r => setTimeout(r, calm.matches ? 0 : 260)); try { run?.finish(); } finally { ending = false; } }
  addEventListener('keydown', e => { if (run && e.key === 'Escape') { e.preventDefault(); stop(); } });
  return { play: (at, o) => play(at, o).catch(e => { console.warn(e); toast('The build-up could not start.'); return run?.finish?.(); }), stop, /** Jumps to a moment, in seconds. */ seek: t => run?.seek?.(t), get active() { return !!run; }, step: dt => run?.step_?.(dt) };
}
