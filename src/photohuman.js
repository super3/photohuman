// Photohuman for other pages: puts a person into any element, without the app's own interface. How to use it: docs/API.md; types: photohuman.d.ts.
// This file and embed.html are the parts that keep their names and meaning from version to version. Everything they call may change, so nothing of it is handed out.
const HOME = new URL('../assets/', import.meta.url).href, OPTIONS = ['person', 'settings', 'camera', 'feeling', 'controls', 'quality', 'label', 'assets', 'signal', 'onProgress'], EVENTS = ['person', 'speech', 'camera', 'error'];
const PASSES = { quick: 96, fine: 256, finest: 600 }, VIEWS = ['face', 'chest', 'body'], MAXTEXT = 2000, D = Math.PI / 180;
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x), num = Number.isFinite, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), sleep = ms => new Promise(r => setTimeout(r, ms)), inFull = v => 'app' in v || plain(v.p), json = t => { try { return JSON.parse(t); } catch { return null; } };

/** Every error of this interface has a `code` to act on and a message in plain English. */
export class PhotohumanError extends Error { constructor(code, message, cause) { super(message, cause && { cause }); this.name = 'PhotohumanError'; this.code = code; } }
const err = (code, message, cause) => new PhotohumanError(code, message, cause);
const KNOWN = { 'no-webgl2': 'This browser cannot draw in 3D: WebGL 2 is missing or switched off.', 'no-float-targets': 'The graphics chip of this device cannot draw in high precision, which Photohuman needs.' };
const known = e => e instanceof PhotohumanError || e?.name === 'AbortError' ? e : KNOWN[e?.message] ? err(e.message, KNOWN[e.message], e) : /fetch|network|load|\b[45]\d\d\b/i.test(e?.message || '') ? err('network', 'A file of Photohuman could not be downloaded.', e) : err('failed', `Photohuman stopped: ${e?.message || e}`, e);
/** " Did you mean ...?" for a name that is almost right. */
function near(word, names) {
  const far = (a, b) => { const r = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = r[0]; r[0] = i; for (let j = 1; j <= b.length; j++) { const q = r[j]; r[j] = Math.min(q + 1, r[j - 1] + 1, p + (a[i - 1] !== b[j - 1])); p = q; } } return r[b.length]; };
  let best = '', d = Math.max(1, String(word).length * .4) + 1; for (const n of names) { const x = far(String(word).toLowerCase(), n.toLowerCase()); if (x < d) { d = x; best = n; } } return best && ` Did you mean “${best}”?`;
}
const pick = (what, v, list, code = 'bad-value') => { const f = list.find(x => x === v) ?? list.find(x => typeof v === 'string' && String(x).toLowerCase() === v.toLowerCase()); if (f === undefined) throw err(code, `“${v}” is not ${what}. Choose from: ${list.join(', ')}.`); return f; };
const folder = a => { const u = a ? new URL(a, document.baseURI).href : HOME; return u.endsWith('/') ? u : u + '/'; };

/** Who can be shown: [{id, name, about, picture}]. Loads only the list, nothing heavy. */
export async function people({ assets } = {}) {
  const base = folder(assets) + 'people/'; let L; try { const r = await fetch(base + 'index.json'); if (!r.ok) throw new Error(r.status); L = await r.json(); } catch (e) { throw err('network', `The list of people could not be downloaded from ${base}.`, e); }
  return L.map(e => ({ id: e.id, name: e.name, about: e.blurb || '', picture: new URL(e.thumb, base).href }));
}

/** Puts a person into an element (or the first one that a selector finds) and resolves once they can be seen. */
export async function create(where, options = {}) {
  if (!plain(options)) throw err('bad-value', 'The second argument of create() is an object with options.'); const o = { ...options }, stop = o.signal; for (const k in o) if (!OPTIONS.includes(k)) throw err('bad-value', `create() has no option “${k}”.${near(k, OPTIONS)}`);
  const el = typeof where === 'string' ? document.querySelector(where) : where; if (el?.nodeType !== 1) throw err('no-element', typeof where === 'string' ? `Nothing on this page matches “${where}”.` : 'The first argument of create() is an element or a selector.'); stop?.throwIfAborted();
  const wrap = document.createElement('div'); let quit; const made = build(el, wrap, o), call = new Promise((_, no) => { quit = () => { wrap.remove(); no(stop.reason); made.then(p => p.destroy(), () => {}); }; }); call.catch(() => {}); stop?.addEventListener('abort', quit, { once: true });
  try { return await Promise.race([made, call]); } catch (e) { throw stop?.aborted ? stop.reason : known(e); } finally { stop?.removeEventListener('abort', quit); }
}

/** What the page holds: passes calls on, and after drop() nothing behind it, so a page that keeps the person around does not keep the memory. */
function shell(inner) {
  let box = inner; const out = {}, late = /^(choose|set|say|picture)$/, over = () => err('destroyed', 'This person has been destroyed.');
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(inner))) Object.defineProperty(out, k, { enumerable: true, ...(d.get ? { get() { if (!box) throw over(); return box[k]; } } : { value: (...a) => { if (box) return box[k](...a); if (k === 'destroy') return; if (late.test(k) || k === 'camera' && a.length) return Promise.reject(over()); throw over(); } }) });
  return [Object.freeze(out), () => { box = null; }];
}

async function build(el, wrap, o) {
  const canvas = document.createElement('canvas'), base = folder(o.assets), still = () => o.signal?.throwIfAborted(), progress = f => { try { o.onProgress?.(f); } catch (e) { console.warn(e); } };
  let own = o.settings ?? null; if (typeof own === 'string') own = json(own); if (o.settings != null && !plain(own)) throw err('bad-setting', 'Settings are an object, or the text that the app copies.'); const list = await people(o), who = o.person ?? (own && inFull(own) && list.some(x => x.id === own.person) ? own.person : undefined); if (who !== undefined) someone(who, list);
  if (o.quality !== undefined && !num(o.quality)) o.quality = pick('a quality', o.quality, ['auto', 'low', 'medium', 'high']); if (o.camera !== undefined && !plain(o.camera)) throw err('bad-value', 'The option “camera” is an object, for example { view: "chest" }.');
  const [{ Engine, DEFAULTS }, { assemble, leaveOut }, { Store, flat }, { CameraRig }, { Quality }] = await Promise.all(['./core/renderer.js', './assemble.js', './ui/store.js', './ui/camera.js', './ui/quality.js'].map(f => import(f))); still();
  wrap.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden'; canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .3s'; wrap.append(canvas); el.append(wrap);
  let E, X = null, gone = null; // X: everything heavy, let go of at the end; gone: the error that every later call gets
  try {
    E = new Engine(canvas, { base }); E.guest = true; const scene = flat(structuredClone(DEFAULTS)), place = own?.p?.env ?? own?.env; if (typeof place === 'string') E.params.env = place; let first = null;
    const parts = ['people', 'skin', 'eyes', 'hair', 'clothes', 'acting', 'glasses', 'person'], step = k => .5 + .45 * Math.max(0, parts.indexOf(k)) / parts.length;
    await assemble(E, { person: who, onStage: k => { still(); if (k === 'person') first = flat(structuredClone(E.params)); progress(step(k)); }, onProgress: n => { const m = E.human.meta; if (m) progress(.5 * clamp(n / Math.max(...Object.values(m.arrays).map(a => a.off)), 0, 1)); } }); still();
    if (!E.people?.current || E.failed.person) throw err('network', 'The person could not be downloaded.', E.failed.person || E.failed.people);

    // ---- the parts of the app that work without its interface ----
    const quality = new Quality(E, num(o.quality) ? clamp(o.quality, .1, 3) : 0), rig = new CameraRig(E, o.controls ? canvas : document.createElement('i')), S = new Store(E, scene); X = { E, S, rig, quality };
    S.muted = true; S.wait = on => { S.hold = on ? performance.now() : 0; }; S.moduleDefaults = first; S.virtual.lens = { get: () => Math.round(12 / Math.tan(rig.goal.fov * D / 2)), set: v => rig.setLens(2 * Math.atan(12 / clamp(v, 14, 200)) / D), def: 59 };
    { const P = E.people; S.blendState = () => P.blended ? { id: P.blended.id, amount: P.blended.amount } : null; S.applyBlend = b => P.blend(b?.id || null, b?.amount ?? 0); } S.rebase(); S.learn();

    // ---- calls: in order, and none hangs when the person is destroyed ----
    const ears = new Map(EVENTS.map(k => [k, new Set()])), waiting = new Set(); let line = Promise.resolve(), spoken = 0;
    const emit = (type, detail) => { for (const f of [...ears.get(type)]) try { f(detail); } catch (e) { console.error(e); } };
    const use = () => { if (gone) throw gone; return X; };
    const live = (p, stop) => new Promise((ok, no) => { waiting.add(no); p.then(ok, e => no(stop?.aborted ? stop.reason : known(e))).finally(() => waiting.delete(no)); if (gone) no(gone); });
    const turn = (f, stop) => { const p = line.then(() => f(use())); line = p.catch(() => {}); return live(p, stop); };                     // one after the other
    const said = () => { const c = E.people.current; canvas.setAttribute('aria-label', o.label ?? `${c.name}, a computer-made person`); return { id: c.id, name: c.name }; };
    /** What is still on its way: clothes, hair, the place. */
    const settled = async () => { await S.settled(); await E.clothes?.busy?.(); while (S.envBusy && !gone) await sleep(60); };

    // ---- settings ----
    const all = () => { const s = S.state(), v = { ...s.p }; for (const g of ['face', 'body']) for (const k in s[g]) v[`${g}:${k}`] = s[g][k]; return v; }, inner = k => String(k).replace(/^(face|body)\./, '$1:'), outer = k => k.replace(':', '.');
    const spread = (v, pre = '', out = {}) => { for (const k in v) plain(v[k]) ? spread(v[k], pre + k + '.', out) : out[inner(pre + k)] = v[k]; return out; };
    /** The value as it will be used, or an error that says what is wrong with it. */
    const fit = (k, v, now) => {
      const n = outer(k), bad = t => err('bad-setting', `“${n}” ${t}.`); if (!Object.hasOwn(now, k)) throw err('bad-setting', `There is no setting “${n}”.${near(n, Object.keys(now).map(outer))}`); const is = now[k], O = S.options[k], r = S.ranges[k]; v = S.renamed[k]?.[v] ?? v;
      if (O && !O.has(v)) throw bad(`cannot be ${JSON.stringify(v)}. Choose from: ${[...O].join(', ')}`); if (typeof v === 'number' && !num(v)) throw bad('needs a number'); if (is == null || v === is) return v;
      if (Array.isArray(is) ? !Array.isArray(v) || v.length !== is.length || !v.every(num) : typeof v !== typeof is) throw bad(`needs ${Array.isArray(is) ? `a list of ${is.length} numbers` : { number: 'a number', boolean: 'true or false', string: 'a text' }[typeof is] || typeof is}, not ${JSON.stringify(v)}`);
      return typeof v !== 'number' ? v : r?.min != null ? clamp(v, r.min, r.max) : /^(face|body):/.test(k) ? clamp(v, -1.5, 1.5) : v;
    };
    const apply = async v => {
      if (typeof v === 'string') v = json(v); if (!plain(v)) throw err('bad-setting', 'Settings are an object, or the text that the app copies.');
      if (inFull(v)) { const was = E.people.current.id; await S.paste(JSON.stringify(v)); if (E.people.current.id !== was) emit('person', said()); } else { const f = spread(v), now = all(); for (const k in f) f[k] = fit(k, f[k], now); for (const k in f) S.raw(k, f[k]); }
      if (S.envBusy) await E.env.set(E.params.env).catch(e => { throw err('network', 'That place could not be downloaded.', e); }); E.step(1e-3); // the parts notice what has changed
    };

    // ---- camera and picture ----
    const seen = () => { const g = rig.goal, r = x => Math.round(x * 1e3) / 1e3; return { view: rig.view, yaw: r(((g.yaw + 180) % 360 + 360) % 360 - 180), pitch: r(g.pitch), span: r(g.span), lens: S.virtual.lens.get(), target: g.f.map(r) }; };
    const aim = (c, secs) => {
      if (!plain(c)) throw err('bad-value', 'camera() takes an object, for example { view: "chest", yaw: 20 }.'); for (const k in c) if (!['view', 'yaw', 'pitch', 'span', 'lens', 'target', 'seconds'].includes(k)) throw err('bad-value', `camera() has no “${k}”.`); for (const k of ['yaw', 'pitch', 'span', 'lens', 'seconds']) if (c[k] !== undefined && !num(c[k])) throw err('bad-value', `camera(): “${k}” needs a number.`);
      if (c.target !== undefined && !(Array.isArray(c.target) && c.target.length === 3 && c.target.every(num))) throw err('bad-value', 'camera(): “target” needs three numbers in metres.'); const t = {}; if (c.view !== undefined) { rig.view = pick('a view', c.view, VIEWS); Object.assign(t, rig.viewPose(rig.view), { pitch: rig.view === 'body' ? 2 : 1.5 }); } if (c.span !== undefined || c.target) rig.view = null; // no longer one of the fixed views
      for (const k of ['yaw', 'pitch', 'span']) if (c[k] !== undefined) t[k] = c[k]; if (c.target) t.f = c.target.slice(); if (c.lens !== undefined) S.virtual.lens.set(c.lens); rig.sharp = null; const g = { ...rig.goal, f: rig.goal.f.slice(), ...t }; rig._limit(g); rig.go(g, secs ?? c.seconds ?? .9);
    };
    let gaze = null; /** A point of the page as a place in the room: on the glass between viewer and person, at the person's scale. The person looks there as they look at the viewer. */
    const glance = () => {
      if (!gaze || !E.vp || !rig.eye) return; const r = canvas.getBoundingClientRect(), b = gaze.getBoundingClientRect?.(), x = b ? b.left + b.width / 2 : gaze.x, y = b ? b.top + b.height / 2 : gaze.y, m = E.vp, [p, q] = [0, 1].map(e => E.eyeWorld(e)), c = p.map((v, i) => (v + q[i]) / 2), at = i => m[i] * c[0] + m[4 + i] * c[1] + m[8 + i] * c[2] + m[12 + i], w = Math.max(.05, at(3));
      const [R, U] = rig.axes(), k = 1 / Math.max(150, rig.ppm), dx = (x - r.left - (at(0) / w * .5 + .5) * r.width) * k, dy = (y - r.top - (.5 - at(1) / w * .5) * r.height) * k; E.eyePos = rig.eye.map((v, i) => v + R[i] * dx - U[i] * dy); // the engine sets eyePos itself after the person has moved
    };
    const toBlob = (c, type) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(err('failed', 'The picture could not be stored in this format.')), type, .92));

    // ---- one frame ----
    let raf = 0, last = 0, on = true, shoot = false, stale = true, dens = 0, bad = 0;
    const size = () => { const w = wrap.clientWidth; let h = wrap.clientHeight; if (w && h < 8) { wrap.style.height = 'auto'; wrap.style.aspectRatio = '4 / 5'; h = wrap.clientHeight; } /* an element without a height of its own */ stale = false; dens = quality.density(); if (!w || !h) return; const a = Math.max(16, Math.round(w * dens)), b = Math.max(16, Math.round(h * dens)); if (canvas.width !== a || canvas.height !== b) { canvas.width = a; canvas.height = b; } rig.size = { w, h }; rig.rect = { x: 0, y: 0, w, h }; };
    const frame = dt => { if (stale || dens !== quality.density()) size(); rig.update(dt); glance(); quality.begin(); try { E.render(dt); bad = 0; } catch (e) { if (!bad++) console.warn(e); if (bad > 3 && leaveOut(E, e)) bad = 0; if (bad > 20) end(known(e)); } finally { if (!gone) quality.end(); } };
    const loop = now => {
      if (gone) return; raf = requestAnimationFrame(loop); const dt = last ? Math.min((now - last) / 1000, .1) : 1 / 60; last = now;
      if (!on && !shoot && E.acting?.talk.segs.length) E.acting.update(E, dt); // scrolled away in the middle of a sentence: nothing is drawn, but the sentence still ends
      if (document.hidden || !on || shoot || S.hold && now - S.hold < 22000 || E.gl.isContextLost()) return quality.gap(); frame(dt); if (!gone) quality.tick(now);
    };
    const ro = new ResizeObserver(() => { stale = true; }), io = new IntersectionObserver(x => { on = x[x.length - 1].isIntersecting; });

    /** Stops everything and gives all of it back. Without an error this is destroy(); with one the last picture stays until then. */
    const end = e => {
      if (gone && !X) return; if (e && gone) return; gone = e || err('destroyed', 'This person has been destroyed.'); cancelAnimationFrame(raf); for (const no of [...waiting]) no(gone); if (e) { emit('error', { code: e.code, message: e.message, fatal: true }); return; }
      const { E, S } = X; X = null; gaze = null; ro.disconnect(); io.disconnect(); S.off.abort(); for (const s of ears.values()) s.clear(); drop(); E.destroy(); wrap.remove();
    };
    canvas.addEventListener('webglcontextlost', () => { if (!gone) end(err('lost', 'The graphics chip has dropped the picture. Destroy this person and create it again.')); });
    rig.settled = () => emit('camera', seen()); E.acting?.onStatus(s => emit('speech', { state: s.state, text: s.text || '', progress: s.progress ?? null }));

    // ---- what the page gets ----
    const acts = () => { const { E } = use(); if (!E.acting) throw err('network', 'The part for movement and speech could not be downloaded.'); return E.acting; }, feelings = E.controls.find(c => c.key === 'acting.feeling')?.options.map(x => x.value) || [];
    const person = {
      get people() { return list.map(x => ({ ...x })); }, get voices() { return (E.acting?.voices || []).map(v => ({ id: v.id, name: v.label, about: v.hint || '' })); }, get feelings() { return feelings.slice(); }, get moves() { return (E.acting?.motions || []).map(m => ({ id: m.id, name: m.label })); },
      /** {id, name} of whoever is shown. */
      get current() { const c = use().E.people.current; return { id: c.id, name: c.name }; },
      /** Names of parts that could not be loaded, normally empty. */
      get missing() { return Object.keys(E.failed); },
      choose: id => turn(async () => { someone(id, list); await S.person(id, { history: false }).catch(e => { throw err('network', 'The person could not be downloaded.', e); }); const p = said(); emit('person', p); return p; }),
      set: v => live(turn(() => apply(v)).then(settled)),
      get(key) { use(); const k = inner(key), now = all(); if (!Object.hasOwn(now, k)) throw err('bad-setting', `There is no setting “${key}”.${near(key, Object.keys(now).map(outer))}`); return structuredClone(now[k]); },
      settings: () => (use(), structuredClone(S.export())),
      options() {
        use(); const C = new Map(); for (const c of E.controls) if (c.key && !C.get(c.key)?.options) C.set(c.key, c); const words = k => { const t = k.split(/[.:]/).pop().replace(/[A-Z]/g, c => ' ' + c.toLowerCase()); return t[0].toUpperCase() + t.slice(1); };
        return Object.entries(all()).map(([k, value]) => { const c = C.get(k), r = S.ranges[k], O = k === 'env' ? E.env.list.map(x => ({ value: x.id, label: x.label })) : c?.options?.map(({ value, label }) => ({ value, label })) || (S.options[k] && [...S.options[k]].map(value => ({ value, label: words(value) }))); return { key: outer(k), label: c?.label || c?.name || words(k), type: Array.isArray(value) ? 'list' : S.options[k] ? 'choice' : value === null ? 'number' : typeof value, value, ...(r?.min != null ? { min: r.min, max: r.max } : /:/.test(k) ? { min: -1, max: 1 } : {}), ...(O ? { choices: O } : {}) }; });
      },
      async say(text, { voice } = {}) {
        const A = acts(), V = A.voices.map(v => v.id); if (typeof text !== 'string' || !text.trim()) throw err('bad-value', 'say() needs a text.'); if (text.length > MAXTEXT) throw err('bad-value', `say() takes up to ${MAXTEXT} characters at a time.`); if (voice !== undefined) voice = pick('a voice', S.renamed['acting.voice']?.[voice] ?? voice, V);
        const n = ++spoken; let began = false; const off = A.onStatus(s => { if (s.state === 'speaking' && n === spoken) began = true; }); try { await live(A.say(text, { voice })); } catch (e) { if (e.code === 'destroyed') return 'stopped'; throw e; } finally { off(); } use(); if (n !== spoken) return 'stopped';
        const s = A.status; if (s.state === 'error') throw err('speech', s.text); if (!began) throw err('speech', s.text || 'There is nothing to say in that.'); return A.talk.silent ? 'silent' : 'spoken';
      },
      stop() { spoken++; acts().stop(); },
      feel(name = 'Neutral', strength = 1) { acts(); if (!num(strength)) throw err('bad-value', 'feel(): the strength is a number from 0 to 1.5.'); S.raw('acting.feeling', pick('a feeling', name, feelings)); S.raw('acting.strength', clamp(strength, 0, 1.5)); },
      look(at = 'viewer') { acts(); const spot = at && typeof at === 'object' && (num(at.x) && num(at.y) || at.getBoundingClientRect); if (!spot) pick('a way to look', at, ['viewer', 'around', 'ahead']); gaze = !spot ? null : at.getBoundingClientRect ? at : { x: at.x, y: at.y }; S.raw('acting.gaze', spot ? 'viewer' : at.toLowerCase()); },
      move(name) { const A = acts(); A.motion(pick('a move', name, A.motions.map(m => m.id))); },
      camera(c) { use(); if (c === undefined) return seen(); try { aim(c); } catch (e) { return Promise.reject(e); } return live((async () => { while (!gone && rig.tween) await sleep(30); })()); },
      picture: (q = {}) => turn(async () => {
        const w0 = rig.size.w, h0 = rig.size.h, n = q.quality ?? 'fine'; if (n !== 'live') pick('a quality', n, Object.keys(PASSES)); const type = q.type ?? 'image/png'; q.signal?.throwIfAborted(); await S.idle(); if (n === 'live') { frame(0); return toBlob(canvas, type); } // read in the same moment: later the drawing is gone
        const long = 1600 / Math.max(w0, h0), W = Math.round(q.width ?? (q.height ? q.height * w0 / h0 : w0 * long)), H = Math.round(q.height ?? W * h0 / w0); if (!(W >= 16 && W <= 4096 && H >= 16 && H <= 4096)) throw err('bad-value', 'picture(): width and height go from 16 to 4096 pixels.');
        const cover = document.createElement('canvas'), P = E.params, keep = { hairSamples: P.hairSamples, shadowSize: P.shadowSize }, ctl = new AbortController(), cancel = () => ctl.abort(); q.signal?.addEventListener('abort', cancel); waiting.add(cancel); let im;
        frame(0); cover.width = canvas.width; cover.height = canvas.height; cover.style.cssText = canvas.style.cssText; cover.getContext('2d').drawImage(canvas, 0, 0); wrap.append(cover); shoot = true; E.acting?.pause(true); // the page keeps seeing the last frame while the picture is made
        try { P.hairSamples = 2; P.shadowSize = Math.max(P.shadowSize, 2048); const box = { w: w0, h: w0 * H / W }; rig.frame({ x: 0, y: 0, ...box }, box, rig.now); im = await E.renderPhoto({ width: W, height: H, samples: PASSES[n], signal: ctl.signal, onProgress: f => q.onProgress?.(f) }); if (E.gl.getError() === E.gl.OUT_OF_MEMORY) throw err('failed', 'The picture is too large for this device.'); }
        finally { waiting.delete(cancel); q.signal?.removeEventListener('abort', cancel); Object.assign(P, keep); shoot = false; E.reset = true; last = 0; cover.remove(); if (!gone) { rig.frame(); E.acting?.pause(false); } }
        if (!im) throw gone ?? q.signal?.reason; const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0); return toBlob(c, type);
      }, q.signal),
      on(type, f) { use(); const s = ears.get(pick('an event', type, EVENTS)); if (typeof f !== 'function') throw err('bad-value', 'on() needs a function.'); s.add(f); return () => { s.delete(f); }; },
      destroy() { end(); },
    };

    const [hand, drop] = shell(person);

    // ---- first picture ----
    if (o.controls) { canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.style.cursor = 'grab'; canvas.style.touchAction = o.controls === 'turn' ? 'pan-y' : 'none'; if (o.controls === 'turn') wrap.addEventListener('wheel', e => e.stopPropagation(), true); /* the page keeps its own scrolling */ } else canvas.setAttribute('role', 'img');
    said(); size(); if (own) inFull(own) ? await S.applyBlend(own.blend || null).then(() => S.import(own)) : await apply(own); if (o.feeling) person.feel(o.feeling); aim({ view: 'face', yaw: 16, ...o.camera }, 0); quality.set(typeof o.quality === 'string' ? o.quality : 'auto');
    await E.settled(20000); still(); for (let i = 0; i < 3 && !gone; i++) frame(1 / 60); if (gone) throw gone; canvas.style.opacity = 1; ro.observe(wrap); io.observe(wrap); raf = requestAnimationFrame(loop); progress(1); return hand;
  } catch (e) { gone ||= e; X?.S.off.abort(); X = null; E?.destroy(); wrap.remove(); throw e; }
}
function someone(id, list) { if (!list.some(x => x.id === id)) throw err('unknown-person', `There is nobody called “${id}”.${near(id, list.map(x => x.id)) || ` Choose from: ${list.map(x => x.id).join(', ')}.`}`); }
