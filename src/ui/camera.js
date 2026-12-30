// Orbit camera: drag, inertia, wheel, pinch, pan, double-click focus, views, and framing of the visible part of the canvas.
// The rig thinks in "span" (metres that fit the visible area at the point looked at), so a view looks the same in any window and with any lens.
import { clamp, lerp, ease, calm } from './dom.js';
import { spring } from '../acting/idle.js';
const D = Math.PI / 180, LENS = 23 /* degrees from top to bottom, 59 mm */, mm = f => Math.round(12 / Math.tan(f * D / 2)), wrap = a => ((a + 540) % 360 + 360) % 360 - 180, copy = s => ({ f: s.f.slice(), yaw: s.yaw, pitch: s.pitch, span: s.span, fov: s.fov });
export const PITCH = [-32, 62], SPAN = [.075, 2.3];
export class CameraRig {
  constructor(engine, el) {
    this.e = engine; this.el = el; this.rect = { x: 0, y: 0, w: 800, h: 600 }; this.size = { w: 800, h: 600 }; this.view = 'face'; this.vel = [0, 0]; this.sharp = null; this.enabled = true; this.tween = null; this.spin = 0; this.reach = 2.5; /* distance of the camera, in spans */ this.pad = 0; /* px at the bottom kept clear of the feet by the bar */ this.top = this.left = 0; this.edge = null; /* px that the list of muscles takes at the top or at the left, and how far the picture has made room for it */ this.crop = null; /* the frame of a photo that is being set up: { x, y, w, h, k }, inside the canvas; k = how far the camera has moved over to it */ this.moved = 0; this.dip = { x: 0, v: 0 }; /* how far the head has gone up or down, see eyeY() */ this.side = null; this.need = [0, 0]; this.more = [{ x: 0, v: 0 }, { x: 0, v: 0 }]; /* somebody who moves: where the camera has come beside them, and the room they need, see _along() */ this.near = null; /* metres from the point looked at to the plane that is sharp, or null for the engine's own choice, the nearer eye */ this.listeners = [];
    this.was = null; /* the lens the present view came with, see usual() */ this.now = copy({ ...this.viewPose('face'), yaw: 0, pitch: 1.5, fov: LENS }); this.goal = copy(this.now); this._bind();
  }
  on(f) { this.listeners.push(f); } _emit() { for (const f of this.listeners) f(); }
  /** Height of the eyes. It goes along when the head goes up or down by more than a few centimetres, so somebody who crouches stays in the picture, and an ordinary swaying does not move the camera. */
  eyeY() { return this.tallY() + this.dip.x; }
  /** The same for somebody who stands upright. */
  tallY() { const y = this.e.human?.eyes; return y ? (y[0][1] + y[1][1]) / 2 : 1.604; }
  /** Which view the present one is most like, for one set by hand; near the border it stays what it was. */
  kind() { if (this.view) return this._kind = this.view; const d = v => Math.abs(Math.log(this.goal.span / this.viewPose(v).span)), k = ['face', 'chest', 'body'].reduce((a, b) => d(b) < d(a) ? b : a); return this._kind = this._kind && d(this._kind) < d(k) + .2 ? this._kind : k; }
  _dip(dt) { const H = this.e.human; if (!H?.head || !this.e.eyeWorld) return; const d = (this.e.eyeWorld(0)[1] + this.e.eyeWorld(1)[1]) / 2 - this.tallY(), s = this.dip, to = d - clamp(d, -.03, .03); if (!to && !s.x && !s.v) return; if (calm.matches || dt >= 1) { s.x = to; s.v = 0; return; } spring(s, to, 5, 1, dt); if (Math.abs(s.x - to) < 1e-5 && Math.abs(s.v) < 1e-5) { s.x = to; s.v = 0; } }
  /** Goes along with somebody who moves: sideways only and about .3 s late, never up and down. `side` = how far the camera is from where the body is drawn; the world goes by, so walking away is a push the other way. `need` = metres above the head and whether the body lies: the view of the whole body steps back for it. */
  _along(dt) {
    const m = this.e.motion, H = this.e.human, on = m?.r && m.state.moving; if (!on && !this.side) return; const J = H.J[0], [p, q, r] = H.joints, w = on ? [J[0] * p + J[4] * q + J[8] * r + J[12] - p, J[2] * p + J[6] * q + J[10] * r + J[14] - r] : [0, 0], s = this.side ||= { at: [0, 0], v: [0, 0], hip: [0, 0], last: m.place.slice() };
    for (let i = 0; i < 2; i++) { const go = m.place[i] - s.last[i]; s.last[i] = m.place[i]; s.hip[i] += (w[i] - s.hip[i]) * (1 - Math.exp(-dt / .35)); if (dt > 0) s.v[i] += (go / dt - s.v[i]) * (1 - Math.exp(-dt / .3)); const a = s.at[i] + s.v[i] * dt - go; s.at[i] = clamp(a * Math.exp(-dt * 1.6), -.9, .9); }
    this.more.forEach((x, i) => spring(x, this.need[i], 3.2, 1, dt)); if (calm.matches) this.more.forEach((x, i) => { x.x = this.need[i]; x.v = 0; }); if (!on && Math.hypot(...s.at, ...s.hip, ...s.v) < .002 && this.more[0].x + this.more[1].x < .002) { this.side = null; this.more.forEach(x => { x.x = x.v = 0; }); }
  }
  /** Where the floor is: below 0 for somebody in shoes with a heel. */
  floor() { return -(this.e.human?.drop || 0); }
  /** Extra room above the head for hair that stands up, in metres. */
  tall() { const P = this.e.params.hair; return ({ afro: .045, curls: .035, bigcurls: .045, bun: .035, highpony: .045, quiff: .01, topcurls: .015 }[String(P?.style).toLowerCase()] || 0) * clamp(.5 + (P?.length ?? 1) * .5, .5, 1.6); }
  viewPose(v) { const E = this.eyeY(); if (v === 'body') { const [high, long] = this.more, T = this.tallY(), low = this.floor(), top = (this.side ? T : Math.max(E, T)) + .135 + high.x; /* a crouch leaves the view of the whole body alone, and so does a jump */ const R = this.rect, lie = clamp(long.x), wide = (R.w - this.left) / Math.max(16, R.h - this.top - this.pad); /* somebody on the floor is long and low: what counts is the width of the picture */ return { f: [0, lerp((top + low) * .5, low + .36, lie), 0], span: lerp((top - low) * 1.13, clamp(1.95 / Math.max(wide, .44), 1.25, 4.2), lie) }; } if (v === 'chest') return { f: [0, E - .165, .03], span: .8 }; const tall = this.tall(); return { f: [0, E - .04 + tall * .42, .05], span: .39 + tall }; } // room for tall hair
  /** The lens a view comes with. The face of somebody made from a photo is seen from as far away as the photo was taken (`far` on the person, camera to eyes, metres): the closer the camera, the narrower a face looks and the larger its nose. Held between arm's length and the distance of the ordinary lens. */
  usual(v = this.view) {
    const P = this.e.people, far = v !== 'chest' && v !== 'body' && P?.current && P.list.find(x => x.id === P.current.id)?.far; if (!far) return LENS; const { w, h } = this.rect, a = this.viewPose('face').span, s = v ? a : this.goal.span, wide = Math.max(1, .8 * h / w), T = Math.tan(LENS * D / 2);
    return 2 * Math.atan(lerp(clamp(s / 2 * wide / Math.max(.45, far + .06), T, .5), T, clamp((s / a - 1.02) / .9))) / D; // zoomed in by hand, the camera stays where it is and the lens gets longer
  }
  /** As long as nobody has moved the Lens slider, the lens follows the view and the person. */
  _lens(v = this.view) { const u = this.usual(v), g = this.goal; if (this.was != null && mm(g.fov) === mm(this.was)) { g.fov = u; if (this.tween) this.tween.to.fov = u; } this.was = u; return g.fov; }
  /** Degrees from where the person is seen from the front: whoever has walked somewhere looks another way. On the floor from the side. */
  ahead(v) { return wrap((this.e.motion?.r?.p.yaw || 0) / D + (v === 'body' && this.need[1] ? 58 : 0)); }
  /** Moves to 'face', 'chest' or 'body'. Asking for the present view again turns the person to the front. */
  setView(v, { instant = false, front = false } = {}) {
    const again = this.view === v && !this.tween, p = this.viewPose(v), g = this.goal, A = this.ahead(v); const yaw = front || again || Math.abs(wrap(g.yaw - A)) > 75 ? A : g.yaw; this.was ??= this.usual(); const t = { ...p, yaw, fov: this._lens(v), pitch: v === 'body' ? clamp(g.pitch, -4, 8) : front || again ? 1.5 : clamp(g.pitch, -8, 14) }; this.view = v; this.looked = false; this.sharp = null; this.go(t, instant ? 0 : .95); this._emit();
  }
  /** Natural focus for a given width of view: the face when close, the middle of the body when far. */
  home(span) { const [a, b, c] = ['face', 'chest', 'body'].map(v => this.viewPose(v)), L = Math.log, k = span < b.span ? clamp(L(span / a.span) / L(b.span / a.span)) : clamp(L(span / b.span) / L(c.span / b.span)), [p, q] = span < b.span ? [a, b] : [b, c]; return p.f.map((x, i) => lerp(x, q.f[i], k)); }
  /** Animated move; secs 0 jumps. */
  go(t, secs = .9) {
    this.vel = [0, 0]; const to = copy({ ...this.goal, ...t }); this.goal = to; if (!secs || calm.matches) { this.now = copy(to); this.tween = null; this.e.reset = true; return; }
    const from = copy(this.now); from.yaw = to.yaw + wrap(from.yaw - to.yaw); this.tween = { from, to, t: 0, secs };
  }
  setLens(fov) { this.goal.fov = fov; if (this.tween) this.tween.to.fov = fov; }
  /** How far a pose may look up: the camera stays 2 cm above the floor. Looking at the very soles it has to look down a little. */
  _low(g) { return Math.max(PITCH[0], Math.asin(clamp(((this.e.ground?.y || 0) + .02 - g.f[1]) / (this.reach * g.span), -1, 1)) / D); }
  /** Limits: the focus stays on the person, and more so the wider the view; the camera stays above the floor. */
  _limit(g) { const E = this.eyeY(), top = Math.max(E, this.tallY()) + .13, low = this.floor(), lie = clamp(this.more[1].x), s = g.span = clamp(g.span, SPAN[0], SPAN[1] + this.more[0].x + 1.9 * lie); g.pitch = clamp(g.pitch, this._low(g), PITCH[1]); const mid = lerp((top + low) / 2, low + .36, lie), k = clamp(s / ((top - low) * 1.1)); g.f[1] = clamp(g.f[1], lerp(low + .03, mid, k * k), lerp(top - .01, mid, k * k)); const x = lerp(.55, .05, clamp(s / 1.6)) + .9 * lie; g.f[0] = clamp(g.f[0], -x, x); g.f[2] = clamp(g.f[2], -.2 - .9 * lie, .24 + .9 * lie); }
  /** Distance from the focus along the view direction at which the camera is safely outside the head and body. */
  _clear(f, d) {
    const E = this.eyeY(); let t = 0; for (const [c, r] of [[[0, E + .005, .01], [.145, .185, .175]], [[0, E - .26, .02], [.17, .2, .19]], [[0, E - .62, .01], [.33, .4, .24]], [[0, E * .3, 0], [.3, E * .34, .22]]]) {
      const o = [0, 1, 2].map(i => (f[i] - c[i]) / r[i]), v = [0, 1, 2].map(i => d[i] / r[i]), A = v[0] ** 2 + v[1] ** 2 + v[2] ** 2, B = o[0] * v[0] + o[1] * v[1] + o[2] * v[2], C = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - 1, q = B * B - A * C; if (q > 0) t = Math.max(t, (-B + Math.sqrt(q)) / A);
    } return t + .055;
  }
  /** Fills engine.camera for the present pose so that the focus sits in the middle of rect (CSS px, inside a canvas of size). Without a rect: in the middle of what is visible, or of the frame of a photo that is being set up. */
  frame(rect = null, size = this.size, s = this.now) {
    const wide = ease((s.span - .85) / .7), R = this.rect, C0 = this.crop, [L, T] = this.edge || [this.left, this.top], up = (.35 + .65 * wide) * T, lie = clamp(this.more[1].x), by = L * lerp(clamp((1000 - R.w) / 300), 1, lie); /* standing beside the list is enough where the picture is wide, lying is not */ let V = rect || { x: R.x + by, y: R.y + up, w: Math.max(16, R.w - by), h: Math.max(16, R.h - up - wide * this.pad) }; if (!rect && C0) V = Object.fromEntries(['x', 'y', 'w', 'h'].map(i => [i, lerp(V[i], C0[i], C0.k)]));
    const q = lerp(.8, .44, ease((s.span - .5) / 1.3)) * s.span, long = 1.85 * (1 + .25 * by / R.w) /* metres, a little more where the lens looks sideways */, ppm = Math.min(V.h / s.span, V.w / lerp(q, Math.max(q, long), lie * clamp((s.span - .9) / .3))), tv = Math.tan(s.fov * D / 2), fpx = V.h / (2 * tv); const y = s.yaw * D, p = s.pitch * D, dir = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
    const dist = Math.max(fpx / ppm, this._clear(s.f, dir)), G = this.side, f = G ? [s.f[0] + G.at[0] + G.hip[0], s.f[1], s.f[2] + G.at[1] + G.hip[1]] : s.f, eye = [0, 1, 2].map(i => f[i] + dir[i] * dist); this.ppm = fpx / dist; this.eye = eye; this.dist = dist; this.reach = dist / s.span;
    const dx = V.x + V.w / 2 - size.w / 2, dy = V.y + V.h / 2 - size.h / 2, a = Math.atan(dx / fpx), b = Math.atan(-dy / fpx * Math.cos(a)), y2 = y + a / Math.max(.3, Math.cos(p)), p2 = p + b, d2 = [Math.sin(y2) * Math.cos(p2), Math.sin(p2), Math.cos(y2) * Math.cos(p2)];
    const asp = size.w / size.h, t = size.h / (2 * fpx) / (asp < 1 ? Math.min(1.45, 1 / asp) : 1), C = this.e.camera; C.target = [0, 1, 2].map(i => eye[i] - d2[i] * dist); C.yaw = y2 / D; C.pitch = p2 / D; C.dist = dist; C.fov = 2 * Math.atan(t) / D;
    const depth = q => -[0, 1, 2].reduce((n, i) => n + (q[i] - eye[i]) * d2[i], 0), k = C0?.k, u = C0 && lerp(size.h, C0.h, k); this.e.part = rect || !C0 ? null : [lerp(.5, (C0.x + C0.w / 2) / size.w, k), lerp(.5, 1 - (C0.y + C0.h / 2) / size.h, k), size.w / u, size.h / u]; this.view3 = { eye, d2, fpx, V, dx, dy, depth };
    this.e.focus = this.sharp ? Math.max(.1, depth(this.sharp)) : this.near != null ? Math.max(.1, dist + this.near) : null;
  }
  /** The lens is sharp on the eyes while they can be seen; otherwise on whatever is in the middle of the view, so shoes, hands and the back of the head are clear too. */
  _focus(dt) {
    const E = this.e, H = E.human, w = this.view3; if (this.sharp || !E.eyeWorld || !H?.head || !w) { this.near = null; return; } const { eye, d2, fpx, V } = w, J = H.head, J0 = H.J[0], face = J[8] * d2[0] + J[9] * d2[1] + J[10] * d2[2], cy = Math.hypot(d2[0], d2[2]) || 1, X = [d2[2] / cy, 0, -d2[0] / cy], Y = [d2[1] * X[2], d2[2] * X[0] - d2[0] * X[2], -d2[1] * X[0]];
    let to = null; if (face > -.12) for (const e of [0, 1]) { const q = E.eyeWorld(e), z = w.depth(q); if (z < .05) continue; const v = [0, 1, 2].map(i => q[i] - eye[i]), px = (v[0] * X[0] + v[1] * X[1] + v[2] * X[2]) / z * fpx - w.dx, py = -(v[0] * Y[0] + v[1] * Y[1] + v[2] * Y[2]) / z * fpx - w.dy; if (Math.abs(px) < V.w * .5 && Math.abs(py) < V.h * .5) to = Math.min(to ?? 1e9, z - .008); }
    const eyes = to != null; if (!eyes && this.side && this.now.span > 1.2) { const [p, q, r] = H.joints; this._fk = null; this._mid = [0, 1, 2].map(i => J0[i] * p + J0[4 + i] * q + J0[8 + i] * r + J0[12 + i]); to = w.depth(this._mid); } /* somebody who walks, seen whole: sharp on the hips, without a search through the skin seven times a second */ else if (!eyes) { const t = performance.now(), key = [...eye, ...d2].map(x => x.toFixed(3)).join(); if (key !== this._fk && t - (this._ft || 0) > 140) { this._fk = key; this._ft = t; const x = V.x + V.w / 2, y = V.y + V.h / 2, p = this.pick(x, y, 16) || this.pick(x, y, V.h * .22); if (p) this._mid = p; } if (!this._mid) return; to = w.depth(this._mid); }
    const goal = to - this.dist; if (this.near == null) { if (eyes) return; this.near = (E.focusDist ?? to) - this.dist; } this.near = lerp(this.near, goal, calm.matches ? 1 : 1 - Math.exp(-dt * 8)); if (eyes && Math.abs(this.near - goal) < .003) this.near = null;
  }
  update(dt) {
    this._lens(); this._along(dt); this._dip(dt); const g = this.goal, n = this.now, q = calm.matches || !this.edge ? 1 : 1 - Math.exp(-dt * 9); this.edge = [this.left, this.top].map((x, i) => lerp(this.edge?.[i] ?? x, x, q)); if (this.view && !this.drag && !this.tween) { const p = this.viewPose(this.view); if (Math.abs(p.f[1] - g.f[1]) > 1e-4 || Math.abs(p.span - g.span) > 1e-4) { g.f = p.f; g.span = p.span; } }
    if (this.tween) { const w = this.tween; w.t += dt / w.secs; const k = ease(w.t), a = w.from, b = w.to; n.f = a.f.map((x, i) => lerp(x, b.f[i], k)); n.yaw = lerp(a.yaw, b.yaw, k); n.pitch = lerp(a.pitch, b.pitch, k); n.span = Math.exp(lerp(Math.log(a.span), Math.log(b.span), k)); n.fov = lerp(a.fov, b.fov, k); if (w.t >= 1) { this.tween = null; this._emit(); } }
    else {
      if (!this.drag && (this.vel[0] || this.vel[1])) { g.yaw += this.vel[0] * dt; g.pitch += this.vel[1] * dt; const k = Math.exp(-dt * 4.2); this.vel[0] *= k; this.vel[1] *= k; if (Math.hypot(...this.vel) < .4) this.vel = [0, 0]; }
      if (this.spin && !this.drag) g.yaw += this.spin * dt; this._limit(g); const k = calm.matches ? 1 : 1 - Math.exp(-dt * 16); n.f = n.f.map((x, i) => lerp(x, g.f[i], k)); n.yaw = lerp(n.yaw, g.yaw, k); n.pitch = lerp(n.pitch, g.pitch, k); n.span = lerp(n.span, g.span, k); n.fov = lerp(n.fov, g.fov, k);
    }
    this._focus(dt); this.frame(); for (let i = 0, l; i < 3 && n.pitch < (l = this._low(n)) - .02; i++) { n.pitch = l; this.frame(); } // another lens or another shape of the frame has moved the camera back, and down; turning it changes its distance once more
  }
  /** The person in the middle, as they stand just now and as seen from here, at the height that suits this distance; direction and zoom stay. Close up the middle is that of the head, from ear to ear or from nose to back; farther away the hips count as well. */
  center() {
    const H = this.e.human, J = H?.head, r = H?.rest, g = this.goal, y = g.yaw * D, x = Math.cos(y), z = -Math.sin(y), f = this.home(g.span); if (J && r) {
      let a = 1e9, b = -1e9; for (let i = 0; i < H.nHead * 3; i += 3) { if (r[i + 1] < H.joints[16]) continue; const u = (J[0] * r[i] + J[4] * r[i + 1] + J[8] * r[i + 2] + J[12]) * x + (J[2] * r[i] + J[6] * r[i + 1] + J[10] * r[i + 2] + J[14]) * z; if (u < a) a = u; if (u > b) b = u; }
      const K = H.J[0], [p, q, s] = H.joints, hips = (K[0] * p + K[4] * q + K[8] * s + K[12]) * x + (K[2] * p + K[6] * q + K[10] * s + K[14]) * z, u = lerp((a + b) / 2, hips, .5 * ease((g.span - .8) / 1.1)) - f[0] * x - f[2] * z; if (Number.isFinite(u)) { f[0] += x * u; f[2] += z * u; }
    } if (this.side) { f[0] -= this.side.at[0] + this.side.hip[0]; f[2] -= this.side.at[1] + this.side.hip[1]; } this.go({ f }, .35);
  }
  /** Ends every movement: the camera stands where it was going, at the height of whoever is there now, and is sharp on what the view shows from there. Returns how far away that is. */
  arrive() {
    const E = this.e, look = () => { E.reset = true; E._frame(this.size.w, this.size.h, null); return E.focusDist; }; this.vel = [0, 0]; this._ft = Infinity; /* the last picture may have been drawn from somewhere else, so nothing is looked for in it */ this.update(1); this.update(1);
    look(); this._ft = 0; this.update(1); this.update(1); return look();
  }
  axes() { const y = this.now.yaw * D, p = this.now.pitch * D; return [[Math.cos(y), 0, -Math.sin(y)], [-Math.sin(y) * Math.sin(p), Math.cos(p), -Math.cos(y) * Math.sin(p)]]; }
  _free() { if (this.view) { this.view = null; this._emit(); } if (this.tween) { this.tween = null; this.goal = copy(this.now); } }
  orbit(dx, dy) { this.tween && (this.tween = null, this.goal = { ...copy(this.now), f: this.goal.f, span: this.goal.span }); this.goal.yaw += dx; this.goal.pitch = clamp(this.goal.pitch + dy, ...PITCH); }
  pan(dx, dy) { this._free(); const [X, Y] = this.axes(), g = this.goal; for (let i = 0; i < 3; i++) g.f[i] += (-X[i] * dx + Y[i] * dy) / this.ppm; this._limit(g); }
  /** Zoom by a factor (>1 = wider) keeping the point under x,y (relative to the canvas) in place. */
  zoom(k, x, y) {
    this._free(); const g = this.goal, s0 = g.span, s1 = clamp(s0 * k, ...SPAN), V = this.view3?.V || this.rect, t = performance.now(); if (x != null && t - (this._zt || 0) > 350) this._hit = !!this.pick(x, y, 30); this._zt = t; // over empty background, zoom towards the middle instead
    if (k > 1) { const a = this.home(s1), w = clamp((1 - s0 / s1) * 1.1); g.f = g.f.map((v, i) => lerp(v, a[i], w)); } else if (x != null && this._hit) { const [X, Y] = this.axes(), m = (1 - s1 / s0) / (this.ppm * this.now.span / s0), ox = (x - V.x - V.w / 2) * m, oy = (V.y + V.h / 2 - y) * m; for (let i = 0; i < 3; i++) g.f[i] += X[i] * ox + Y[i] * oy; } g.span = s1; this._limit(g);
  }
  /** Nearest visible vertex under a canvas point, in world space, or null: of the person as they stand now. */
  pick(x, y, radius = 14) {
    const H = this.e.human, m = this.e.vp; if (!m || !H?.rest) return null; const W = this.size.w, h = this.size.h, tol = radius ** 2, p = [0, 0, 0]; let best = 1e9, at = -1;
    for (let i = 0; i < H.nGeo; i++) { H.about(i, p); const [a, b, c] = p, w = m[3] * a + m[7] * b + m[11] * c + m[15]; if (w < .05 || w > best) continue; const px = ((m[0] * a + m[4] * b + m[8] * c + m[12]) / w * .5 + .5) * W - x, py = (.5 - (m[1] * a + m[5] * b + m[9] * c + m[13]) / w * .5) * h - y; if (px * px + py * py < Math.max(tol, (this.ppm * .008) ** 2)) { best = w; at = i; } }
    this.at = at; return at < 0 ? null : H.posed(at);
  }
  /** Where the floor is under a canvas point: [x, z] in metres from where the person is drawn, or null above the horizon. */
  floorAt(x, y) {
    const w = this.view3; if (!w) return null; const { eye, d2, fpx } = w, c = Math.hypot(d2[0], d2[2]) || 1, X = [d2[2] / c, 0, -d2[0] / c], Y = [d2[1] * X[2], d2[2] * X[0] - d2[0] * X[2], -d2[1] * X[0]], a = x - this.size.w / 2, b = this.size.h / 2 - y, d = [0, 1, 2].map(i => X[i] * a + Y[i] * b - d2[i] * fpx), low = (this.e.ground?.y || 0) - eye[1]; if (d[1] > -1e-3 * fpx || low > 0) return null; const t = low / d[1]; return [eye[0] + d[0] * t, eye[2] + d[2] * t];
  }
  /** A closer look at a part of the body, p in world space, `span` metres of it; direction and lens stay, and so does the height, whatever the body does. mid: the middle of the body, for limbs that swing. */
  look(p, span, mid = false) { const G = this.side, o = G ? [G.at[0] + G.hip[0], 0, G.at[1] + G.hip[1]] : [0, 0, 0]; this._free(); this.looked = true; this.sharp = null; this.go({ f: p.map((v, i) => mid && i !== 1 ? 0 : v - o[i]), span }, .75); }
  /** Whether the camera looks at that part already. */
  here(p, span) { const G = this.side, g = this.goal; return !this.view && g.span < span * 1.12 && Math.hypot(g.f[0] + (G ? G.at[0] + G.hip[0] : 0) - p[0], g.f[1] - p[1], g.f[2] + (G ? G.at[1] + G.hip[1] : 0) - p[2]) < span * .45; }
  refocus(x, y) { const p = this.pick(x, y); if (!p) return false; this._free(); const E = this.eyeY(), face = Math.hypot(p[0], p[1] - E, p[2] - .08) < .16; const G = this.side, q = G ? [p[0] - G.at[0] - G.hip[0], p[1], p[2] - G.at[1] - G.hip[1]] : p; this.sharp = G || face && p[2] > .03 ? null : p; /* whoever moves would walk out of a plane that stands still */ this.go({ f: q, span: Math.min(this.goal.span, Math.max(.16, this.goal.span * .62)) }, .7); return true; }

  _bind() {
    const el = this.el, P = new Map(); let mode = null, last = null, pinch = null, tap = 0, tapAt = [0, 0], hit = 0; const pos = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const mid = () => { const [a, b] = [...P.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
    el.addEventListener('pointerdown', e => { if (!this.enabled) return; el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true }); P.set(e.pointerId, pos(e)); this.vel = [0, 0]; this.moved = 0; mode = P.size > 1 ? 'pinch' : e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : e.altKey ? 'light' : 'orbit'; if (mode === 'pinch') pinch = mid(); last = { t: performance.now(), p: pos(e), from: P.size > 1 ? -1e9 : performance.now() }; this.drag = mode; el.classList.add('drag'); if (e.button === 1) e.preventDefault(); });
    el.addEventListener('pointermove', e => {
      if (!P.has(e.pointerId) || !this.enabled) return; const q = pos(e), o = P.get(e.pointerId), dx = q[0] - o[0], dy = q[1] - o[1]; P.set(e.pointerId, q); this.moved += Math.abs(dx) + Math.abs(dy);
      if (mode === 'pinch' && P.size > 1) { const m = mid(); this.pan(m.x - pinch.x, m.y - pinch.y); if (m.d > 8 && pinch.d > 8) this.zoom(pinch.d / m.d, m.x, m.y); pinch = m; return; } if (mode === 'pan') return this.pan(dx, dy); if (mode === 'light') return this.onlight?.(dx * .5);
      if (mode === 'orbit') { const s = .32 * (500 / Math.max(320, Math.min(this.rect.w, this.rect.h, 900))); this.orbit(-dx * s, dy * s * .8); const t = performance.now(), d = Math.max(4, t - last.t) / 1000; last.t = t; this.vel = [lerp(this.vel[0], -dx * s / d, .4), lerp(this.vel[1], dy * s * .8 / d, .4)]; }
    });
    const up = e => { if (!P.delete(e.pointerId)) return; if (P.size) { mode = P.size > 1 ? 'pinch' : 'orbit'; this.vel = [0, 0]; return; } if (performance.now() - (last?.t ?? 0) > 80 || calm.matches || mode !== 'orbit') this.vel = [0, 0]; else this.vel = this.vel.map(v => clamp(v, -260, 260)); const single = mode === 'orbit'; mode = this.drag = null; el.classList.remove('drag'); this.settled?.();
      if (e.type === 'pointerup' && e.pointerType !== 'mouse' && this.moved < 12) { const n = performance.now(), q = pos(e); if (n - tap < 340 && Math.hypot(q[0] - tapAt[0], q[1] - tapAt[1]) < 30) { if (n - hit > 340) this.refocus(...q); tap = 0; return; } else { tap = n; tapAt = q; } }
      if (e.type === 'pointerup' && single && this.moved < (e.pointerType === 'mouse' ? 5 : 12) && performance.now() - last.from < 450 && this.ontap?.(...pos(e)) === 'look') hit = performance.now(); }; // a click by itself means something only while somebody moves: src/ui/moves.js
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('dblclick', e => { if (this.enabled && e.pointerType !== 'touch' && performance.now() - hit > 500) this.refocus(...pos(e)); }); el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('wheel', e => { e.preventDefault(); if (!this.enabled) return; const d = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 400 : 1); this.zoom(Math.exp(clamp(d, -160, 160) * (e.ctrlKey ? .009 : .0014)), ...pos(e)); this.settled?.(); }, { passive: false });
    el.addEventListener('keydown', e => { if (!this.enabled || e.ctrlKey || e.metaKey) return; const s = e.shiftKey ? 3 : 1, k = e.key, o = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[k]; if (o && e.altKey) this.pan(o[0] * s * 2, -o[1] * s * 2.4); else if (o) this.orbit(o[0] * s, o[1] * s); else if (k === '+' || k === '=') this.zoom(.86); else if (k === '-' || k === '_') this.zoom(1 / .86); else if (k !== 'Enter' || !this.onenter?.(e.shiftKey)) return; e.preventDefault(); this.settled?.(); });
  }
  save() { const g = this.goal, r = x => Math.round(x * 1e4) / 1e4; return { view: this.view, yaw: r(wrap(g.yaw)), pitch: r(g.pitch), span: r(g.span), fov: r(g.fov), f: g.f.map(r) }; }
  restore(s) { if (!s) return; const n = (x, d) => Number.isFinite(x) ? x : d, g = this.goal; const t = { yaw: n(s.yaw, g.yaw), pitch: n(s.pitch, g.pitch), span: n(s.span, g.span), fov: clamp(n(s.fov, g.fov), 8, 60), f: Array.isArray(s.f) && s.f.length === 3 && s.f.every(Number.isFinite) ? s.f.slice() : g.f }; this.view = ['face', 'chest', 'body'].includes(s.view) ? s.view : null; if (this.view) Object.assign(t, this.viewPose(this.view)); this.was = null; this.goal = copy(t); this._limit(this.goal); this.now = copy(this.goal); this._emit(); }
}
