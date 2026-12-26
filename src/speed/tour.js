// The speed test: open the app with ?speed (or ?speed=low, medium, high) and it goes through the same five scenes every time and says how fast they were drawn, where the time went and what was loaded.
// The result is only shown; "Copy result" gives it as text. Nothing is saved or sent. main.js calls watch() and run(); the rest of the app does not know about it.
import { h, modal, toast } from '../ui/dom.js';
import { watch as count, Chip, Parts } from './meter.js';
const LEAD = 1.6, RUN = 6, PASSES = 1.6, FLAT = 1; // seconds per scene: getting there, measured as it is, measured pass by pass, drawn as fast as it goes
const now = () => performance.now(), wait = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(r)), at = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; }, mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const ms = x => Number.isFinite(x) ? x.toFixed(x < 9.95 ? 1 : 0) : '–', mb = x => (x / 1e6).toFixed(x < 1e7 ? 1 : 0) + ' MB', stages = []; let held = null;

/** Right after the drawing context exists: counts memory from here on. Returns `core` (what main.js has imported) with an assemble() that also notes when each part of the start begins. */
export function watch(gl, core) { held = count(gl); try { performance.setResourceTimingBufferSize(800); } catch { /* the usual 250 will do */ } stage('program'); return { ...core, assemble: (E, o) => core.assemble(E, { ...o, onStage: k => { stage(k); o.onStage?.(k); } }) }; }
const stage = name => stages.push([name, now()]);

const SCENES = [
  { name: 'Portrait', go: ({ rig }) => rig.setView('face', { front: true }) },
  { name: 'Whole body', go: ({ rig }) => rig.setView('body') },
  { name: 'Long hair', go: long },
  { name: 'Talking', go: async ({ engine: { acting: A } }) => { if (!A) throw Error('movement and speech are missing'); A.talk._audio = () => {}; /* no sound: the mouth then follows the picture's own clock */ A.play('speech'); for (const t = now(); !A.talk.segs.length && A.playing === 'speech' && now() - t < 20000;) await wait(50); if (!A.talk.segs.length) throw Error('the recorded speech did not arrive'); } },
  { name: 'Moving', go: ({ engine: { acting: A }, rig }) => { if (!A) throw Error('movement and speech are missing'); A.stop(); rig.spin = 45; }, at: { 0: 'shake', 1.8: 'flip', 4: 'nod', 5.2: 'shake', 7: 'flip' } },
];

/** Somebody with long hair; if they do not arrive, long hair for whoever is there. Returns what the result has to say about it. */
async function long({ engine: E, rig, store }) {
  if (!E.hair) throw Error('the hair is missing'); rig.setView('face', { front: true }); const P = E.people, L = P?.list || [], p = L.find(x => x.id === 'ingrid') || L.find(x => /long/.test(x.params?.hair?.style)); if (p && P.current?.id === p.id) return;
  try { if (p) return await store.person(p.id); } catch (e) { console.warn(e); } E.params.hair.style = 'longwavy'; await E.hair.ready(); return `measured on ${P?.current?.name || 'the body alone'}${p ? `, because ${p.name} could not be loaded` : ''}`;
}
/** The whole tour; main.js calls it before the first picture. app: what main.js has put together. want: '', 'low', 'medium' or 'high'. */
export async function run(app, want) {
  if (!/^(low|medium|high)$/.test(want)) want = '';
  const { engine: E, quality: Q, store: S } = app, gl = E.gl; S.save = S.flush = () => {}; while (!window.ready) await frame(); // the first pictures are there
  const first = now(), res = { scenes: [], notes: [], missing: [] }; stage('done'); app.lock(true); const shoot = document.getElementById('shoot') || {}; shoot.disabled = true; E.canvas.focus?.({ preventScroll: true }); let left = SCENES.length * (LEAD + RUN + PASSES + FLAT + .4), gone = false, drawn = 0, lamp = null;
  const text = h('span', null, 'Measuring speed'), plate = h('div.plate', { role: 'status', style: { left: '50%', top: 'calc(16px + var(--sat, 0px))', translate: '-50%', padding: '8px 8px 8px 16px', display: 'flex', gap: '14px', alignItems: 'center', whiteSpace: 'nowrap', zIndex: 6 } }, text, h('button', { onclick: back }, 'Stop')); document.getElementById('stage').append(plate);
  const say = (n, s) => { text.textContent = `Measuring speed: ${n}${s === undefined ? '' : `, ${Math.max(1, Math.ceil(s))} s`}`; }; let seed = 20261225; Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647; // blinks and glances come at the same moments every time
  const still = e => e.stopImmediatePropagation(), light = () => { navigator.wakeLock?.request('screen').then(l => { lamp = l; }, () => {}); }, seen = () => { if (document.hidden) gone = true; else light(); }; // keys of the app would change the view; what the browser does with a key itself (Tab, Enter on "Stop") still works
  addEventListener('keydown', still, true); addEventListener('visibilitychange', seen); light(); /* nobody touches the screen for a minute: a phone would switch it off */
  try {
    const found = await settle(); if (gl.isContextLost()) throw Error('the drawing context was lost'); Q.apply = () => {}; Q.ext = null; // from here on the quality stays as it is
    const chip = new Chip(E), parts = new Parts(E, app), draw = E.render; E.render = function (dt) { chip.begin(); try { const r = draw.call(E, dt); drawn++; return r; } finally { chip.end(); } }; E.params.acting && Object.assign(E.params.acting, { alive: true, feeling: 'Neutral' });
    res.setup = setup(E, Q, want, found); app.paused = true; res.hertz = 1000 / at(await gaps(.5, null, true), .5); app.paused = false;
    for (const s of SCENES) {
      const l = left; try { while (!(await scene(s, l, chip, parts))) while (document.hidden) await wait(300); } catch (e) { console.warn(e); res.missing.push(['Not measured: ' + s.name.toLowerCase(), e.message]); app.paused = false; chip.mode = null; if (gl.isContextLost()) { res.lost = s.name.toLowerCase(); break; } } left = l - LEAD - RUN - PASSES - FLAT - .4;
    }
  } catch (e) { console.error(e); res.missing.push(['Not measured', e.message]); res.lost = gl.isContextLost(); } finally { app.rig.spin = 0; plate.remove(); removeEventListener('keydown', still, true); removeEventListener('visibilitychange', seen); lamp?.release().catch(() => {}); app.lock(false); shoot.disabled = false; }
  for (const k in E.failed) res.missing.push(['Not loaded: ' + (STAGE[k] || k).toLowerCase(), E.failed[k]?.message || 'not loaded']); res.hertz = Math.max(res.hertz, ...res.scenes.map(s => 1000 / s.usual)); res.memory = held?.memory(); res.start = start(first); app.paused = true; /* nothing more to draw: the buttons answer at once on a slow device */ show(res);

  /** Waits until the automatic quality has found its level, that is until it has looked twice at the same level and left it. A slow phone needs a few seconds for each step. */
  async function settle() {
    if (want) { Q.set(want); app.relayout?.(); } say('finding the quality'); if (Q.fixed) return ''; if (want) { await gaps(1.5, null, true); return ''; }
    let level = '', looks = 0, last, t = 0; await gaps(40, d => { t += Math.min(d, 2500) / 1000; const l = Q.level + ' ' + Q.rich; if (l !== level) { level = l; looks = 0; last = Q.kept; } else if (Q.kept !== last) { last = Q.kept; looks++; } return looks > 1 || gl.isContextLost(); }, true); return looks > 1 ? `, found in the portrait after ${Math.round(t)} s` : `, still changing after ${Math.round(t)} s, so the app may choose another one`;
  }
  /** One scene. Returns false if another tab was in front meanwhile: then once more. */
  async function scene(s, l, chip, parts) {
    const name = s.name.toLowerCase(); left = l; gone = false; say(name, left); const note = await s.go(app); let t = 0; const moves = Object.entries(s.at || {}).map(([t, m]) => [+t, m]), tick = d => { t += d / 1000; if (moves.length && t >= moves[0][0]) E.acting?.motion(moves.shift()[1]); left -= d / 1000; say(name, left); }; await gaps(LEAD, tick); moves.forEach(m => { m[0] += t; });
    chip.clear(); parts.sum = {}; chip.mode = 'whole'; const g = await gaps(RUN, tick), cpu = { ...parts.sum }, heap = performance.memory?.usedJSHeapSize; chip.mode = 'passes'; await gaps(PASSES, tick); chip.mode = null; for (let i = 0; i < 12 && chip.wait.length; i++) { await frame(); chip.collect(); }
    app.paused = true; const flat = await rush(E); app.paused = false; if (gone) return false; if (gl.isContextLost()) throw Error('the drawing context was lost'); if (note) res.notes.push([s.name, note]);
    const n = g.length, passes = Object.fromEntries(Object.entries(chip.sum).map(([k, v]) => [k, v / chip.n])); res.scenes.push({ name: s.name, n, fps: n / g.reduce((a, b) => a + b, 0) * 1000, usual: at(g, .5), slow: at(g, .95), worst: Math.max(...g), over: g.filter(x => x > 50).length, cpu: Object.values(cpu).reduce((a, b) => a + b, 0) / n, parts: Object.fromEntries(Object.entries(cpu).map(([k, v]) => [k, v / n])), chip: chip.list.length ? mean(chip.list) : NaN, passes, flat, heap, strands: E.hair?.stats?.().strands }); return true;
  }
  /** Times between pictures for so many seconds, or until each(ms) says that it is enough. bare: also when nothing is drawn. */
  async function gaps(secs, each, bare) {
    const g = []; let a = await frame(), t = a, k = drawn; const end = a + secs * 1000; while (t < end) { const b = await frame(); if (b <= t) continue; const d = b - t; t = b; if (bare || drawn !== k) { g.push(b - a); a = b; k = drawn; } if (each?.(d)) break; } if (!g.length) throw Error('nothing was drawn'); return g;
  }
}
/** Draws one picture after the other without waiting for the screen and reads a pixel back, which waits for the graphics chip. ms per picture. */
async function rush(E) {
  const gl = E.gl, px = new Uint8Array(4), sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }, L = []; let k = 1; for (const end = now() + FLAT * 1000; now() < end || L.length < 3;) { await wait(0); sync(); const t = now(); for (let i = 0; i < k; i++) E.render(1 / 60); sync(); const d = (now() - t) / k; L.push(d); k = Math.max(1, Math.min(12, Math.round(70 / d))); } return at(L, .5);
}
function setup(E, Q, want, found) {
  const gl = E.gl, x = gl.getExtension('WEBGL_debug_renderer_info'), C = E.canvas, s = E.params.scale, P = E.params, u = navigator.userAgentData, b = u?.brands?.filter(b => !/not.*brand/i.test(b.brand)).map(b => `${b.brand} ${b.version}`).join(', ');
  return { chip: String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), browser: b ? `${b}, ${u.platform}` : navigator.userAgent, cores: navigator.hardwareConcurrency, window: [innerWidth, innerHeight, +(devicePixelRatio || 1).toFixed(2)], size: [C.width, C.height], inner: [Math.round(C.width * s), Math.round(C.height * s)], quality: `${want || (Q.fixed ? 'fixed by the address' : 'automatic')}, level ${Q.level + 1} of 7${Q.rich ? ' with more hair' : ''}${found}`, detail: `hair smoothed ${P.hairSamples} times, shadow maps ${P.shadowSize}`, timers: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') };
}
/** How the start went, from the browser's own notes. */
function start(first) {
  const R = performance.getEntriesByType('resource').filter(r => r.startTime < first), t = Object.fromEntries(stages), sum = k => R.reduce((n, r) => n + (r[k] || 0), 0), parts = []; for (let i = 0; i + 1 < stages.length; i++) parts.push([stages[i][0], stages[i + 1][1] - stages[i][1]]); return { first, program: t.program, parts, files: R.length, size: sum('encodedBodySize'), net: sum('transferSize'), shaders: held?.shaders || 0, slowest: R.sort((a, b) => b.duration - a.duration).slice(0, 3).map(r => [r.name.split('/').slice(-2).join('/'), r.duration, r.encodedBodySize]) };
}
const STAGE = { program: 'Body', people: 'People', skin: 'Skin', eyes: 'Eyes', hair: 'Hair', clothes: 'Clothes', acting: 'Acting', glasses: 'Glasses', person: 'First person', done: '' };
const share = x => x > 0 && x < .0995 ? (x * 100).toFixed(1) + '%' : Math.round(x * 100) + '%';
/** Numbers under headings, the same for the page and for the text: [title, unit, [columns], [[row, ...values]]]. */
function tables(r) {
  const S = r.scenes, per = (key, title, unit) => { const names = [...new Set(S.flatMap(s => Object.keys(s[key])))].map(n => [n, ...S.map(s => s[key][n])]).filter(x => x.slice(1).some(v => v >= .05)).sort((a, b) => mean(b.slice(1).map(v => v || 0)) - mean(a.slice(1).map(v => v || 0))); return names.length ? [title, unit, S.map(s => s.name), names.map(([n, ...v]) => [n, ...v.map(v => ms(v ?? 0))])] : null; };
  return [['Per scene', 'milliseconds per frame', S.map(s => s.name), [['Frames a second', ...S.map(s => ms(s.fps))], ['Usual frame', ...S.map(s => ms(s.usual))], ['One in 20 takes longer than', ...S.map(s => ms(s.slow))], ['Longest', ...S.map(s => ms(s.worst))], ['Longer than 50 ms', ...S.map(s => share(s.over / s.n))], ['On the processor', ...S.map(s => ms(s.cpu))], ...(r.setup.timers ? [['On the graphics chip', ...S.map(s => ms(s.chip))]] : []), ['Without waiting for the screen', ...S.map(s => ms(s.flat))]]], per('parts', 'Processor, by part', 'milliseconds per frame'), per('passes', 'Graphics chip, by pass', 'milliseconds per frame')].filter(Boolean);
}
function facts(r) {
  if (!r.scenes.length) return r.missing; const u = r.setup, m = r.memory, a = r.start, heap = Math.max(...r.scenes.map(s => s.heap || 0)), x = v => v.join(' × ');
  return [...r.missing, ...r.notes, ['Graphics chip', u.chip + (/swiftshader|llvmpipe|softpipe|basic render/i.test(u.chip) ? ' (this is the processor: the browser has no graphics chip to use)' : '')], ['Browser', `${u.browser}, ${u.cores || '?'} processor cores`], ['Picture', `${x(u.size)} pixels, drawn at ${x(u.inner)}; window ${x(u.window.slice(0, 2))} at density ${u.window[2]}`], ['Screen', `about ${Math.round(r.hertz)} frames a second at most`], ['Quality', `${u.quality}; ${u.detail}`],
    ...(m ? [['Graphics memory', `about ${mb(m.layers + m.pictures + m.shapes)}: ${mb(m.layers)} for drawing, ${mb(m.pictures)} for skin, clothes and the room, ${mb(m.shapes)} for shapes`]] : []), ...(heap ? [['Program memory', mb(heap)]] : []), ['Start', `${(a.first / 1000).toFixed(1)} s to the first picture (${[['Program', a.program], ...a.parts.map(([k, v]) => [STAGE[k] || k, v])].filter(p => p[0] && p[1] >= 50).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}`).join(', ')}); ${(a.shaders / 1000).toFixed(1)} s of it waiting for shaders`], ['Loaded', `${a.files} files${a.size ? `, ${mb(a.size)}, ${a.net > a.size * .02 ? mb(a.net) + ' of it over the network' : 'all kept from last time'}` : '; this browser does not tell their size'}`],
    ...(u.timers ? [] : [['Not measured', 'time on the graphics chip: this browser does not tell']])];
}
/** The result as plain text with even columns. */
export function asText(r) {
  const T = r.scenes.length ? tables(r) : [], w = Math.max(...T.flatMap(t => t[3].map(x => x[0].length))) + 2, line = c => c.map((x, i) => i ? String(x).padStart(12) : String(x).padEnd(w)).join('').trimEnd();
  return ['Photohuman speed test, ' + new Date().toISOString().slice(0, 16).replace('T', ' '), '', ...words(r), '', ...facts(r).map(([a, b]) => `${a}: ${b}`), ...T.flatMap(([t, u, c, rows]) => ['', `${t} (${u})`, line(['', ...c]), ...rows.map(line)])].join('\n');
}
function back() { const u = new URL(location.href); u.searchParams.delete('speed'); location.href = u.href; }
/** What the numbers say, in a few plain sentences. */
function words(r) {
  const S = [...r.scenes].sort((a, b) => a.fps - b.fps), out = r.scenes.length < SCENES.length; if (!S.length) return ['The speed could not be measured.', r.lost ? DRIVER : 'Something did not load, or nothing could be drawn.'];
  const low = S[0], top = S.at(-1), a = ms(low.fps), b = ms(top.fps), even = low.fps >= top.fps * .9; return [even ? `Drawn ${a === b ? a : `${a} to ${b}`} times a second in every scene${out ? ' that was measured' : ''}.` : `Drawn ${b} times a second in the fastest scene (${top.name.toLowerCase()}) and ${a} in the slowest (${low.name.toLowerCase()}).`,
    even && low.fps >= r.hertz * .95 && 'This browser shows no more than that here. The row “Without waiting for the screen” tells how long a picture really takes.', r.lost ? `It ended early, in the scene “${r.lost}”. ${DRIVER}` : out && 'Some scenes could not be measured. “Measure again” tries once more.'].filter(Boolean);
}
const DRIVER = 'The graphics driver restarted or ran out of memory.';
function show(r) {
  const text = asText(r), side = { position: 'sticky', left: 0, background: '#131312' }; // on a phone the numbers scroll sideways under their names
  const table = ([title, unit, cols, rows]) => h('div', { style: { overflowX: 'auto' } }, h('table', { style: { tableLayout: 'fixed', borderCollapse: 'collapse', width: '100%', minWidth: '560px', fontVariantNumeric: 'tabular-nums', fontSize: '13px' } }, h('caption', { style: { textAlign: 'left', padding: '10px 0 4px', fontWeight: 620 } }, h('span', { style: side }, title, h('span', { style: { color: 'var(--dim)', fontWeight: 400 } }, `, ${unit}`))), h('tr', null, h('td', { style: { ...side, width: '24%' } }), cols.map(c => h('th', { scope: 'col', style: CELL }, c))), rows.map(([a, ...v]) => h('tr', { style: { borderTop: '1px solid #222220' } }, h('th', { scope: 'row', style: { ...CELL, ...side, whiteSpace: 'normal', textAlign: 'left', paddingLeft: 0 } }, a), v.map(x => h('td', { style: { ...CELL, color: 'var(--ink)' } }, x))))));
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast('Result copied.'); } catch { const a = h('textarea', { rows: 10, readOnly: true, value: text, 'aria-label': 'Result' }); body.append(a); a.select(); } };
  const body = h('div', { style: { display: 'grid', gap: '12px', minWidth: 0 } }, words(r).map(t => h('p', null, t)), h('p.note', null, 'This stays on your device. Copy it if you want to pass it on.'), h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, h('button.main', { onclick: copy, autofocus: true }, 'Copy result'), h('button', { onclick: () => location.reload() }, 'Measure again'), h('button', { onclick: back }, 'Back to Photohuman')), r.scenes.length ? tables(r).map(table) : null, h('dl', null, facts(r).map(([a, b]) => h('div', { style: { gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2.4fr)' } }, h('dt', null, a), h('dd', { style: { overflowWrap: 'anywhere' } }, b)))));
  const d = modal('Speed on this device', [body], { wide: true, onclose: back }); d.style.width = 'min(820px, calc(100vw - 32px))'; window.speedResult = { ...r, text };
}
const CELL = { padding: '5px 0 5px 10px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 400, color: 'var(--dim)' };
