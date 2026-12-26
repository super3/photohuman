// The speed test: open the app with ?speed (or ?speed=low, medium, high) and it goes through the same five scenes every time and says how fast they were drawn, where the time went and what was loaded.
// The result is only shown; "Copy result" gives it as text. Nothing is saved or sent. main.js calls watch(), stage() and run(); the rest of the app does not know about it.
import { h, modal, toast } from '../ui/dom.js';
import { watch as count, Chip, Parts } from './meter.js';
const LEAD = 1.6, RUN = 6, PASSES = 1.6, FLAT = 1; // seconds per scene: getting there, measured as it is, measured pass by pass, drawn as fast as it goes
const now = () => performance.now(), wait = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(r)), at = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; }, mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const ms = x => Number.isFinite(x) ? x.toFixed(x < 9.95 ? 1 : 0) : '–', mb = x => (x / 1e6).toFixed(x < 1e7 ? 1 : 0) + ' MB', stages = []; let held = null;

/** Right after the drawing context exists: counts memory from here on. */
export function watch(gl) { held = count(gl); try { performance.setResourceTimingBufferSize(800); } catch { /* the usual 250 will do */ } stage('program'); }
/** A part of the start begins. */
export const stage = name => stages.push([name, now()]);

const SCENES = [
  { name: 'Portrait', go: ({ rig }) => rig.setView('face', { front: true }) },
  { name: 'Whole body', go: ({ rig }) => rig.setView('body') },
  { name: 'Long hair', go: async a => { a.rig.setView('face', { front: true }); const P = a.engine.people, L = P?.list || [], p = L.find(x => x.id === 'ingrid') || L.find(x => /long/.test(x.params?.hair?.style)); if (p && P.current !== p && P.current?.id !== p.id) await a.store.person(p.id); else if (!p) { a.engine.params.hair.style = 'longwavy'; await a.engine.hair?.ready?.(); } } },
  { name: 'Talking', go: ({ engine: { acting: A } }) => { if (A) { A.talk._audio = () => {}; /* no sound: the mouth then follows the picture's own clock */ A.play('speech'); } } },
  { name: 'Moving', go: ({ engine: { acting: A }, rig }) => { A?.stop(); rig.spin = 45; }, at: { 0: 'shake', 1.8: 'flip', 4: 'nod', 5.2: 'shake', 7: 'flip' } },
];

/** The whole tour. app: what main.js has put together. want: '', 'low', 'medium' or 'high'. */
export async function run(app, want) {
  if (!/^(low|medium|high)$/.test(want)) want = '';
  const { engine: E, quality: Q, store: S } = app, gl = E.gl, first = now(), res = { scenes: [] }; stage('done'); S.save = S.flush = () => {}; app.lock(true); const shoot = document.getElementById('shoot') || {}; shoot.disabled = true; E.canvas.focus?.({ preventScroll: true }); let left = SCENES.length * (LEAD + RUN + PASSES + FLAT + .4) + 9, gone = false; addEventListener('visibilitychange', () => { if (document.hidden) gone = true; });
  const text = h('span', null, 'Measuring speed'), plate = h('div.plate', { role: 'status', style: { left: '50%', top: 'calc(16px + var(--sat, 0px))', translate: '-50%', padding: '8px 8px 8px 16px', display: 'flex', gap: '14px', alignItems: 'center', whiteSpace: 'nowrap', zIndex: 6 } }, text, h('button', { onclick: back }, 'Stop')); document.getElementById('stage').append(plate);
  const say = n => { text.textContent = `Measuring speed: ${n}, ${Math.max(1, Math.ceil(left))} s`; }, spend = s => { left -= s; };
  let seed = 20261225; Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647; // blinks and glances come at the same moments every time
  try {
    // let the automatic quality find its level, then hold it for the whole tour
    if (want) Q.set(want); say('finding the quality'); let level = '', since = now(); if (!Q.fixed) for (const t = now(); now() - since < (want ? 1500 : 3500) && now() - t < 16000;) { await frame(); const l = Q.level + ' ' + Q.rich; if (l !== level) { level = l; since = now(); } } spend(9);
    Q.tick = () => {}; Q.ext = null; const chip = new Chip(E), parts = new Parts(E, app), draw = E.render; E.render = function (dt) { chip.begin(); try { return draw.call(E, dt); } finally { chip.end(); } }; E.params.acting && Object.assign(E.params.acting, { alive: true, feeling: 'Neutral' });
    res.setup = setup(E, Q, want); app.paused = true; res.hertz = 1000 / at(await gaps(.5), .5); app.paused = false;
    for (const s of SCENES) {
      const l = left; for (;;) {
        left = l; gone = false; say(s.name.toLowerCase()); await s.go(app); const T = { t: 0 }, moves = Object.entries(s.at || {}).map(([t, m]) => [+t, m]), tick = d => { T.t += d / 1000; if (moves.length && T.t >= moves[0][0]) E.acting?.motion(moves.shift()[1]); left -= d / 1000; say(s.name.toLowerCase()); }; await gaps(LEAD, tick); moves.forEach(m => { m[0] += T.t; });
        chip.clear(); parts.sum = {}; chip.mode = 'whole'; const g = await gaps(RUN, tick), cpu = { ...parts.sum }, heap = performance.memory?.usedJSHeapSize; chip.mode = 'passes'; await gaps(PASSES, tick); chip.mode = null; for (let i = 0; i < 12 && chip.wait.length; i++) { await frame(); chip.collect(); }
        app.paused = true; const flat = await rush(E); app.paused = false; if (gone) { while (document.hidden) await wait(300); continue; } // another tab was in front: once more
        const n = g.length, passes = Object.fromEntries(Object.entries(chip.sum).map(([k, v]) => [k, v / chip.n])); res.scenes.push({ name: s.name, n, fps: n / g.reduce((a, b) => a + b, 0) * 1000, usual: at(g, .5), slow: at(g, .95), worst: Math.max(...g), over: g.filter(x => x > 50).length, cpu: Object.values(cpu).reduce((a, b) => a + b, 0) / n, parts: Object.fromEntries(Object.entries(cpu).map(([k, v]) => [k, v / n])), chip: chip.list.length ? mean(chip.list) : NaN, passes, flat, heap, strands: E.hair?.stats?.().strands }); left = l - LEAD - RUN - PASSES - FLAT - .4; break;
      }
    }
    app.rig.spin = 0; res.memory = held?.memory(); res.start = start(first); show(res);
  } catch (e) { console.error(e); toast('The speed test stopped: ' + e.message, 20000); } finally { plate.remove(); app.lock(false); shoot.disabled = false; }
  /** Times between pictures for so many seconds. */
  async function gaps(secs, each) { const g = []; let a = await frame(); const end = a + secs * 1000; while (a < end) { const b = await frame(); if (b > a) { g.push(b - a); each?.(b - a); } a = b; } return g; }
}
/** Draws one picture after the other without waiting for the screen and reads a pixel back, which waits for the graphics chip. ms per picture. */
async function rush(E) {
  const gl = E.gl, px = new Uint8Array(4), sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }, L = []; let k = 1; for (const end = now() + FLAT * 1000; now() < end || L.length < 3;) { await wait(0); sync(); const t = now(); for (let i = 0; i < k; i++) E.render(1 / 60); sync(); const d = (now() - t) / k; L.push(d); k = Math.max(1, Math.min(12, Math.round(70 / d))); } return at(L, .5);
}
function setup(E, Q, want) {
  const gl = E.gl, x = gl.getExtension('WEBGL_debug_renderer_info'), C = E.canvas, s = E.params.scale, P = E.params, u = navigator.userAgentData, b = u?.brands?.filter(b => !/not.*brand/i.test(b.brand)).map(b => `${b.brand} ${b.version}`).join(', ');
  return { chip: String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), browser: b ? `${b}, ${u.platform}` : navigator.userAgent, cores: navigator.hardwareConcurrency, window: [innerWidth, innerHeight, +(devicePixelRatio || 1).toFixed(2)], size: [C.width, C.height], inner: [Math.round(C.width * s), Math.round(C.height * s)], quality: `${want || (Q.fixed ? 'fixed by the address' : 'automatic')}, level ${Q.level + 1} of 7${Q.rich ? ' with more hair' : ''}`, detail: `hair smoothed ${P.hairSamples} times, shadow maps ${P.shadowSize}`, timers: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') };
}
/** How the start went, from the browser's own notes. */
function start(first) {
  const R = performance.getEntriesByType('resource').filter(r => r.startTime < first), t = Object.fromEntries(stages), sum = k => R.reduce((n, r) => n + (r[k] || 0), 0), parts = []; for (let i = 0; i + 1 < stages.length; i++) parts.push([stages[i][0], stages[i + 1][1] - stages[i][1]]); return { first, program: t.program, parts, files: R.length, size: sum('encodedBodySize'), net: sum('transferSize'), shaders: held?.shaders || 0, slowest: R.sort((a, b) => b.duration - a.duration).slice(0, 3).map(r => [r.name.split('/').slice(-2).join('/'), r.duration, r.encodedBodySize]) };
}
const STAGE = { program: 'Body', people: 'People', skin: 'Skin', eyes: 'Eyes', hair: 'Hair', clothes: 'Clothes', acting: 'Acting', glasses: 'Glasses', person: 'First person', done: '' };
/** Numbers under headings, the same for the page and for the text: [title, unit, [columns], [[row, ...values]]]. */
function tables(r) {
  const S = r.scenes, per = (key, title, unit) => { const names = [...new Set(S.flatMap(s => Object.keys(s[key])))].map(n => [n, ...S.map(s => s[key][n])]).filter(x => x.slice(1).some(v => v >= .05)).sort((a, b) => mean(b.slice(1).map(v => v || 0)) - mean(a.slice(1).map(v => v || 0))); return names.length ? [title, unit, S.map(s => s.name), names.map(([n, ...v]) => [n, ...v.map(v => ms(v ?? 0))])] : null; };
  return [['Per scene', 'milliseconds per frame', S.map(s => s.name), [['Frames a second', ...S.map(s => s.fps.toFixed(s.fps < 9.95 ? 1 : 0))], ['Usual frame', ...S.map(s => ms(s.usual))], ['One in 20 takes longer than', ...S.map(s => ms(s.slow))], ['Longest', ...S.map(s => ms(s.worst))], ['Longer than 50 ms', ...S.map(s => `${s.over} of ${s.n}`)], ['On the processor', ...S.map(s => ms(s.cpu))], ...(r.setup.timers ? [['On the graphics chip', ...S.map(s => ms(s.chip))]] : []), ['Without waiting for the screen', ...S.map(s => ms(s.flat))]]], per('parts', 'Processor, by part', 'milliseconds per frame'), per('passes', 'Graphics chip, by pass', 'milliseconds per frame')].filter(Boolean);
}
function facts(r) {
  const u = r.setup, m = r.memory, a = r.start, heap = Math.max(...r.scenes.map(s => s.heap || 0)), x = v => v.join(' × ');
  return [['Graphics chip', u.chip + (/swiftshader|llvmpipe|softpipe|basic render/i.test(u.chip) ? ' (this is the processor: the browser has no graphics chip to use)' : '')], ['Browser', `${u.browser}, ${u.cores || '?'} processor cores`], ['Picture', `${x(u.size)} pixels, drawn at ${x(u.inner)}; window ${x(u.window.slice(0, 2))} at density ${u.window[2]}`], ['Screen', `about ${Math.round(r.hertz)} frames a second at most`], ['Quality', `${u.quality}; ${u.detail}`],
    ...(m ? [['Graphics memory', `about ${mb(m.layers + m.pictures + m.shapes)}: ${mb(m.layers)} for drawing, ${mb(m.pictures)} for skin, clothes and the room, ${mb(m.shapes)} for shapes`]] : []), ...(heap ? [['Program memory', mb(heap)]] : []), ['Start', `${(a.first / 1000).toFixed(1)} s to the first picture (${[['Program', a.program], ...a.parts.map(([k, v]) => [STAGE[k] || k, v])].filter(p => p[0] && p[1] >= 50).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}`).join(', ')}); ${(a.shaders / 1000).toFixed(1)} s of it waiting for shaders`], ['Loaded', `${a.files} files, ${mb(a.size)}, ${a.net > a.size * .02 ? mb(a.net) + ' of it over the network' : 'all kept from last time'}`],
    ...(u.timers ? [] : [['Not measured', 'time on the graphics chip: this browser does not tell']])];
}
/** The result as plain text with even columns. */
export function asText(r) {
  const T = tables(r), w = Math.max(...T.flatMap(t => t[3].map(x => x[0].length))) + 2, line = c => c.map((x, i) => i ? String(x).padStart(12) : String(x).padEnd(w)).join('').trimEnd();
  return ['Photohuman speed test, ' + new Date().toISOString().slice(0, 16).replace('T', ' '), '', ...facts(r).map(([a, b]) => `${a}: ${b}`), ...T.flatMap(([t, u, c, rows]) => ['', `${t} (${u})`, line(['', ...c]), ...rows.map(line)])].join('\n');
}
function back() { const u = new URL(location.href); u.searchParams.delete('speed'); location.href = u.href; }
function show(r) {
  const text = asText(r), S = r.scenes, best = S[0], low = S.reduce((a, b) => b.fps < a.fps ? b : a), n = x => Math.round(x), table = ([title, unit, cols, rows]) => h('div', { style: { overflowX: 'auto' } }, h('table', { style: { tableLayout: 'fixed', borderCollapse: 'collapse', width: '100%', fontVariantNumeric: 'tabular-nums', fontSize: '13px' } }, h('caption', { style: { textAlign: 'left', padding: '10px 0 4px', fontWeight: 620 } }, title, h('span', { style: { color: 'var(--dim)', fontWeight: 400 } }, `, ${unit}`)), h('tr', null, h('td', { style: { width: '34%' } }), cols.map(c => h('th', { scope: 'col', style: CELL }, c))), rows.map(([a, ...v]) => h('tr', { style: { borderTop: '1px solid #222220' } }, h('th', { scope: 'row', style: { ...CELL, textAlign: 'left', paddingLeft: 0 } }, a), v.map(x => h('td', { style: { ...CELL, color: 'var(--ink)' } }, x))))));
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast('Result copied.'); } catch { const a = h('textarea', { rows: 10, readOnly: true, value: text, 'aria-label': 'Result' }); body.append(a); a.select(); } }, body = h('div', { style: { display: 'grid', gap: '12px' } }, h('p', null, n(low.fps) >= n(best.fps) * .9 ? `Drawn ${n(low.fps)} to ${n(Math.max(...S.map(s => s.fps)))} times a second in every scene.` : `Drawn ${n(best.fps)} times a second in the portrait and ${n(low.fps)} in the slowest scene (${low.name.toLowerCase()}).`), h('p.note', null, 'This stays on your device. Copy it if you want to pass it on.'), h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, h('button.main', { onclick: copy, autofocus: true }, 'Copy result'), h('button', { onclick: () => location.reload() }, 'Measure again'), h('button', { onclick: back }, 'Back to Photohuman')), tables(r).map(table), h('dl', null, facts(r).map(([a, b]) => h('div', { style: { gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2.4fr)' } }, h('dt', null, a), h('dd', { style: { overflowWrap: 'anywhere' } }, b)))));
  const d = modal('Speed on this device', [body], { wide: true, onclose: back }); d.style.width = 'min(820px, calc(100vw - 32px))'; window.speedResult = { ...r, text };
}
const CELL = { padding: '5px 0 5px 10px', textAlign: 'right', fontWeight: 400, color: 'var(--dim)' };
