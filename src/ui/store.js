// The one place that reads and writes settings: values by key, undo and redo, defaults, saving, copy and paste.
// Keys: 'face:jawWidth', 'body:height', or a dotted path into engine.params such as 'hair.length'.
import { clamp } from './dom.js';
const SCENE_SKIP = new Set(['layers', 'scale', 'shadowSize', 'hairSamples', 'strands', 'aoOn', 'sss']); // owned by the quality control or the build-up, never saved
// The app's first name stays in this key: changing it would lose what visitors have saved.
export const WAIT = 60000; // ms the last picture stays while somebody's hair grows
const KEY = 'visage.v1', plain = x => x && typeof x === 'object' && !Array.isArray(x), same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]));
export const flat = (o, pre = '', out = {}) => { for (const k in o) { if (!pre && SCENE_SKIP.has(k)) continue; const v = o[k]; if (plain(v)) flat(v, pre + k + '.', out); else if (v === null || /^(number|string|boolean)$/.test(typeof v) || Array.isArray(v)) out[pre + k] = Array.isArray(v) ? v.slice() : v; } return out; };
export const at = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
export const put = (o, path, v) => { const p = path.split('.'), l = p.pop(); for (const k of p) o = o[k] ??= {}; o[l] = v; };
export const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const write = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; } }; // false: private mode, or no room; settings last for this visit
/** Says whether everything was stored. Pictures of the visitor's own are large: when there is no room for them, the rest is kept without. */
const store = s => { if (write(s)) return true; const { 'skin.inks': pictures, ...p } = s.p || {}; if (pictures) write({ ...s, p }); return false; };

export class Store {
  constructor(engine, sceneDefaults) {
    this.e = engine; this.scene = sceneDefaults; this.sceneTop = new Set(Object.keys(sceneDefaults).map(k => k.split('.')[0])); this.past = []; this.future = []; this.gesture = 0; this.last = null; this.busy = Promise.resolve(); this.listeners = []; this.extra = () => ({}); this.hold = 0; this.swaps = 0; this.virtual = {}; // name -> {get, set, def}: settings that live outside engine.params, such as the lens
    for (const t of ['pointerdown', 'pointerup', 'pointercancel']) addEventListener(t, () => { this.gesture++; }, true);
    for (const t of ['keydown', 'click']) addEventListener(t, e => { if (!e.repeat) this.gesture++; }, true); // a key press is a gesture of its own, one that is held down stays the same; screen readers may send nothing but the click
  }
  on(f) { this.listeners.push(f); } emit(k) { for (const f of this.listeners) f(k); }
  get(k) { const S = this.e.human.sliders; return k in this.virtual ? this.virtual[k].get() : k.startsWith('face:') ? S.face[k.slice(5)] : k.startsWith('body:') ? S.body[k.slice(5)] : at(this.e.params, k); }
  /** Writes a value without history. */
  raw(k, v) {
    const E = this.e, H = E.human; this.mine?.add(k); if (k.startsWith('face:')) { const n = k.slice(5); if (n in H.sliders.face && H.sliders.face[n] !== v) H.setFace(n, v); return; } if (k.startsWith('body:')) { const n = k.slice(5); if (n in H.sliders.body && H.sliders.body[n] !== v) H.setBody(n, v); return; }
    if (k in this.virtual) return this.virtual[k].set(v); put(E.params, k, v); if (k === 'envYaw') E.env.yaw = v * Math.PI / 180; else if (k === 'env') { const turn = this.envTurn = (this.envTurn || 0) + 1; this.envBusy = true; E.env.set(v).catch(() => { if (turn === this.envTurn) E.params.env = E.env.cur?.meta?.id ?? E.params.env; /* the place on screen stays the chosen one, so another click tries again */ this.fail?.('That place could not be loaded. Check the connection and try again.'); }).finally(() => { if (turn === this.envTurn) this.envBusy = false; this.emit('env'); }); }
  }
  params() { const p = flat(this.e.params); for (const k in this.virtual) p[k] = this.virtual[k].get(); return p; }
  state() { const S = this.e.human.sliders; return { person: this.e.people?.current?.id ?? null, p: this.params(), face: { ...S.face }, body: { ...S.body } }; }
  /** Remembers the present state; call before a change, or give it the state from before. Changes to one key during one gesture become one step. */
  mark(key, was) { const now = performance.now(); if (key && this.last && this.last.key === key && (this.last.gesture === this.gesture || now - this.last.t < 700) && !this.future.length) { this.last.t = now; return; } this.last = { key, gesture: this.gesture, t: now }; this.past.push(was || this.state()); if (this.past.length > 120) this.past.shift(); this.future.length = 0; }
  edit(k, v) { if (same(this.get(k), v)) return; this.mark(k); this.raw(k, v); this.emit(k); this.save(); }
  /** Several changes as one step. */
  batch(changes) { this.mark(); for (const [k, v] of Object.entries(changes)) this.raw(k, v); this.emit(); this.save(); }
  async apply(s) {
    const cur = this.state(), other = this.e.people && s.person && (s.person !== cur.person || this.going); /* also calls off somebody who is still on the way */ if (other) { this.swaps++; this.going = null; this.mine = null; if (!this.e.people.find(s.person) && !await this.e.people.restore?.(s.person) /* deleted a moment ago */) { this.wait(false); this.forget(s.person); throw new Error('nobody with this id any more'); } this.wait(true); await this.e.people.load(s.person, { keep: true }).catch(e => { this.wait(false); throw e; }); } if (s.person !== cur.person && this.bases?.[s.person]) this.base = this.bases[s.person];
    const now = this.params(); for (const k in s.p) if (!same(now[k], s.p[k])) this.raw(k, s.p[k]); for (const g of ['face', 'body']) for (const k in s[g]) this.raw(`${g}:${k}`, s[g][k]); if (other) { const turn = this.swaps; this.settled().then(() => { if (turn === this.swaps) this.wait(false); }); } /* the next step need not wait for the hair */ this.emit(); for (const k in this.scene) if (k in s.p && !same(this.get(k), s.p[k])) this.raw(k, s.p[k]); /* somebody who comes on screen may get their usual light just now (add.js); a step brings its own */ this.save();
  }
  step(from, to) {
    this.busy = this.busy.then(async () => {
      const s = from.pop(), at = from.length, people = this.e.people; if (!s) return; let here = null; if (!this.going || this.going === people?.current?.id) to.push(here = this.state()); /* somebody who had not arrived yet is only called off */ this.last = null;
      try { await this.apply(s); } catch (e) { // the step stays in its place for another try, unless its person is gone or the visitor has gone on (`last` is set again), which ends what could be redone
        if ((!people || people.find(s.person)) && (from === this.past || !this.last)) from.splice(Math.min(at, from.length), 0, s);
        const i = to.indexOf(here); if (i >= 0 && JSON.stringify(this.state()) === JSON.stringify(here)) to.splice(i, 1); /* nothing has changed, so there is nothing to come back to */ this.emit(); throw e;
      }
    }).catch(e => { console.warn(e); this.fail?.('That step could not be restored.'); }); return this.busy;
  }
  undo() { return this.step(this.past, this.future); } redo() { return this.step(this.future, this.past); }

  /** Settings that belong to a person (skin, hair ...) go back to the module's defaults before a new person's own are applied. */
  async person(id, { history = true } = {}) {
    const again = this.going && this.opened && this.past.at(-1) === this.opened; /* another choice before the last one could be seen: still the same step */ if (history && !again) this.mark(); const step = this.opened = history && this.past.at(-1); try { await this.swap(() => this.e.people.load(id), id); } catch (e) { if (step && this.past.at(-1) === step && step.person === this.e.people.current?.id) this.past.pop(); this.emit(); throw e; } // a person who did not load is no step
  }
  /** Shows a person made by a long job. Undo goes back to whoever was there when it began; a job that fails leaves no trace. */
  async adopt(make) { const s = this.state(), e = await this.swap(make); this.past.push(s); this.future.length = 0; this.last = null; this.emit(); return e; }
  async swap(run, id = null) {
    const D = this.moduleDefaults || {}, E = this.e, turn = ++this.swaps, now = () => turn === this.swaps; let out, here; this.there = new Promise(r => { here = r; }); /* resolves once the new person is on screen */ this.going = id; this.mine = null; const clean = () => { for (const k in D) if (!this.sceneTop.has(k.split('.')[0]) && !k.startsWith('acting.') && k !== 'clothes.moving') put(E.params, k, Array.isArray(D[k]) ? D[k].slice() : D[k]); };
    // the reset has to happen in the same instant as the switch, after the download, or the old person would flash in default hair: people.load calls engine.set exactly then, and has put the person in place when it next waits. What is there at that moment are the person's own values; anything the visitor changes from then on is an edit, although hair and clothes are still on their way.
    const set = v => { if (E.set === set) delete E.set; if (now()) { this.wait(true); clean(); queueMicrotask(() => { if (now()) { this.rebase(); this.mine = new Set(); this.due(); /* whoever leaves before the hair is there comes back to the new person all the same */ } here(); }); } E.set(v); }; E.set = set;
    try { out = await run(); if (!now()) return out; this.rebase(this.mine); this.emit(); await this.settled(); } catch (e) { if (now()) throw e; } finally { if (E.set === set) delete E.set; if (now()) { this.wait(false); this.going = this.mine = null; } }
    if (now()) { this.emit(); this.save(); } return out;
  }
  /** Drops every step that needs a person who no longer exists. */
  forget(id) { const f = a => { const b = a.filter(s => s.person !== id); a.length = 0; a.push(...b); }; f(this.past); f(this.future); delete this.bases?.[id]; this.emit(); this.save(); }
  /** Resolves when no person and no place is on the way any more; whoever borrows the picture for a while waits for this first. */
  async idle(max = WAIT + 5000) { const t = performance.now(), busy = () => (this.going || this.hold || this.envBusy) && performance.now() - t < max; do { while (busy()) await new Promise(r => setTimeout(r, 60)); await this.e.alone(() => {}); /* somebody's small portrait may be in the making, and somebody else may be chosen meanwhile */ } while (busy()); }
  /** Holds the last picture while the parts of another person come together. */
  wait(on) { this.hold = on ? performance.now() : 0; document.documentElement.classList.toggle('swapping', on); }
  /** Resolves when hair has grown for the present settings, or after a minute: a slow computer needs its time for long hair, and somebody new would otherwise be seen with the hair and beard of the last one. */
  settled() { return Promise.race([Promise.resolve(this.e.hair?.ready?.()).catch(() => {}), new Promise(r => setTimeout(r, WAIT))]); }
  /** Defaults = the scene's own defaults (own(person), if set, says where they differ for somebody) plus whatever the person brought. */
  rebase(except) { const s = this.state(); if (except) for (const k of except) { if (k in s.p) s.p[k] = this.base.p[k]; else { const [g, n] = k.split(':'); if (n) s[g][n] = this.base[g][n]; } } /* what the visitor has changed meanwhile */ this.origin(s); const V = Object.fromEntries(Object.entries(this.virtual).map(([k, v]) => [k, v.def])); this.base = { p: { ...s.p, ...this.scene, ...this.own?.(this.e.people?.current), ...V }, face: { ...s.face }, body: { ...s.body } }; for (const k in this.moduleDefaults || {}) if (k.startsWith('acting.')) this.base.p[k] = k === 'acting.voice' && this.e.acting?.given || this.moduleDefaults[k]; (this.bases ??= {})[s.person] = this.base; }
  /** Belongs to the person and not to the scene, the acting or the machine? */
  personal(k) { return !(k in this.virtual) && !this.sceneTop.has(k.split('.')[0]) && !k.startsWith('acting.') && k !== 'clothes.moving'; }
  /** Somebody from a photo comes back with what the visitor changed on them; their defaults stay what was read from the photo. s: a state, set to those values. */
  origin(s) {
    const F = this.e.people?.current?.first, D = this.moduleDefaults || {}; if (!F) return; const { face, body, ...rest } = F, p = flat(rest);
    for (const k in s.p) if (this.personal(k)) s.p[k] = p[k] ?? (k in D ? D[k] : s.p[k]); for (const g of ['face', 'body']) for (const k in s[g]) s[g][k] = F[g]?.[k] || 0;
  }
  /** The person as they started, without a step in the history; what is saved or pasted goes on top of that. */
  plain() { for (const k in this.base.p) if (this.personal(k) && !same(this.get(k), this.base.p[k])) this.raw(k, this.base.p[k]); for (const g of ['face', 'body']) for (const k in this.base[g]) this.raw(`${g}:${k}`, this.base[g][k]); }
  def(k) { return k.startsWith('face:') ? this.base.face[k.slice(5)] ?? 0 : k.startsWith('body:') ? this.base.body[k.slice(5)] ?? 0 : this.base.p[k]; }
  changed(k) { const d = this.def(k); return d !== undefined && !same(d, this.get(k)); }
  reset(keys) { const c = {}; for (const k of keys) if (this.changed(k)) c[k] = this.def(k); if (Object.keys(c).length) this.batch(c); }

  /** Compact form: only what differs from the defaults; the scene also where it differs from the usual one, because the text may go on top of somebody else. */
  export() { const s = this.state(), o = { app: 'Photohuman', v: 1, person: s.person, p: {}, face: {}, body: {} }; for (const g of ['p', 'face', 'body']) for (const k in s[g]) if (!same(s[g][k], this.base[g][k]) || (g === 'p' && k in this.scene && !same(s.p[k], this.scene[k]))) o[g][k] = s[g][k]; return o; }
  /** The person on screen is being deleted and `id` comes next. Written down at once, with the scene and nothing of the person, because the page may close before the next one is there. leave() ends it. */
  leave(id) {
    this.frozen = null; if (!id) return; const { p, ...o } = this.full(), own = this.own?.(this.e.people?.current) || {}, q = {}; for (const k in p) if (!this.personal(k) && !(k in own && same(own[k], p[k]))) q[k] = p[k];
    this.frozen = { ...o, person: id, p: q, face: {}, body: {} }; if (this.due()) this.flush();
  }
  /** Applies a saved or pasted form. Unknown keys, unknown choices and values of the wrong kind are ignored. Returns how many were used. */
  import(o) {
    let n = 0; const ok = (a, b) => a == null || (typeof a === typeof b && (typeof b !== 'number' || Number.isFinite(b)) && Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || (a.length === b.length && b.every((v, i) => typeof v === typeof a[i])))); const now = this.params(), R = this.ranges || {}, O = this.options || {};
    for (const k in o.p || {}) if (Object.hasOwn(now, k) && !SCENE_SKIP.has(k.split('.')[0]) && ok(now[k], o.p[k])) { let v = this.renamed?.[k]?.[o.p[k]] ?? o.p[k]; if (O[k] && !O[k].has(v)) continue; const r = R[k]; if (r && typeof v === 'number' && r.min != null) v = clamp(v, r.min, r.max); this.raw(k, v); n++; }
    for (const g of ['face', 'body']) for (const k in o[g] || {}) if (Number.isFinite(o[g][k])) { this.raw(`${g}:${k}`, clamp(o[g][k], -1.5, 1.5)); n++; } return n;
  }
  async paste(text) { let o; try { o = JSON.parse(text); } catch { throw new Error('This is not a Photohuman settings text.'); } if (!o || typeof o !== 'object' || !(o.p || o.face || o.body || o.person)) throw new Error('This is not a Photohuman settings text.'); this.mark(); const c = {}; for (const k in this.base.p) c[k] = this.base.p[k]; if (o.person && this.e.people?.find(o.person)) { await this.person(o.person, { history: false }); this.plain(); } for (const k in c) if (k in this.base.p && !same(this.get(k), this.base.p[k])) this.raw(k, this.base.p[k]); this.import(o); this.emit(); this.save(); }
  full() { return this.frozen || { ...this.export(), ...this.extra() }; } // frozen during the build-up, which borrows the lights
  /** There is something to write, when the page closes at the latest. */
  due() { return this.unsaved ||= !this.muted && !(this.guard && !this.past.length); }
  /** Nothing here has to be written after all. */
  still() { clearTimeout(this._t); this.unsaved = false; }
  save() { if (this.muted || !this.due()) return; clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 400); }
  /** Writes at once what is not written yet. Only that: all tabs share one place, and one that was only looked at must not write over the work done in another. */
  flush() { if (!this.unsaved) return; this.unsaved = false; clearTimeout(this._t); this.kept = store(this.full()); this.stored?.(); }
  /** Writes at once; false if the browser did not take it all. */
  write() { if (this.due()) this.flush(); return this.kept !== false; }
}
