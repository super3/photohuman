#!/usr/bin/env node
// Does the app show the same likeness as the tool? Measures the photos with evaluate.mjs, then brings the same people into the real app, switches "Show likeness" on as a visitor would, waits, and lays the numbers side by side.
//   node tools/evaluate/app.mjs [options of evaluate.mjs] [photos]        without photos: the portraits our first five people are made from
// Also looks whether anything is loaded while the switch is off, whether anything comes from another address, and whether the picture on screen, its settings and its movement stay as they were. Ends with 1 when a number is more than 2 points off or anything else is not as it should be.
import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url'; import { browser } from './capture.mjs'; import { evaluate, jobsOf, options } from './evaluate.mjs'; import { columns } from './report.mjs'; import { serve } from './serve.mjs';
export const APART = 2, HOME = fileURLToPath(new URL('../../', import.meta.url));

/** A worker that was ended is gone a moment later, on a busy computer after some seconds. -> how many are still there after ten. */
const left = async p => { const n = () => p.workers().filter(w => /likeness/.test(w.url())).length; for (let i = 0; i < 50 && n(); i++) await new Promise(r => setTimeout(r, 200)); return n(); };
/** jobs: [{ id, file, which }], their people have to be in the cache. each(result) as they come -> { people: [{ id, percent, parts, seconds, untouched, frames }], idle: what was loaded while the switch was off, foreign: addresses elsewhere }. */
export async function inApp(jobs, { root, cache, out, cacheMB = 400, each = () => {}, tell = () => {} }) {
  const S = await serve({ root, ruler: root, cache, out, inputs: jobs.map(j => j.file), maxCacheMB: cacheMB }), b = await browser(root).chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] }), R = { people: [], idle: [], foreign: [] };
  try {
    const p = await b.newPage({ viewport: { width: 900, height: 640 } }), asked = []; p.setDefaultTimeout(0); p.on('request', r => { const u = r.url(); asked.push(u); if (!u.startsWith(S.url) && !/^(data|blob):/.test(u)) R.foreign.push(u); }); p.on('console', m => { if (m.text().startsWith('likeness:')) tell(m.text().slice(0, 600)); });
    await p.goto(S.url + 'index.html?dev&fresh&scale=.25&pace=1000'); await p.waitForFunction('window.ready'); R.idle = asked.filter(u => /likeness|\/(stand|light)\.js/.test(u)); await p.evaluate(() => app.panel.show('People')); await p.click('.likeness button.switch');
    for (const [i, j] of jobs.entries()) {
      const t = Date.now(), r = await p.evaluate(async ([url, code, which]) => {
        const { hash, recall } = await import('/__t/memo.js'), { essence } = await import('/src/photo/person.js'), E = app.engine, P = E.people, blob = await (await fetch(url)).blob(), r = await recall('person-' + await hash(new Blob([code + ':' + which, await blob.arrayBuffer()]))); if (!r) return { error: 'has not been made' };
        const e = await P.add({ params: structuredClone(r.params), notes: r.notes, quality: r.quality, base: r.base, joints: r.joints, eyes: r.eyes, albedo: r.albedo, relief: r.relief, thumb: r.relief }); P.photo(e.id, { file: new File([blob], 'photo', { type: blob.type }), which, fit: essence(r.fit) }); await app.store.person(e.id);
        const now = () => JSON.stringify([E.params, E.human.sliders, app.rig.save()]), text = () => document.querySelector('.likeness .lbody').innerText, wait = f => new Promise(ok => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 200); }); await wait(() => /^(Drawing|Comparing)/.test(text()) || e.likeness || !document.querySelector('.likeness .bar')); const was = now(), at = E.frameNo; await wait(() => e.likeness || !/^(Loading|Getting|Reading|Drawing|Comparing|Starts)/.test(text()));
        const L = e.likeness?.[0]; return { ...(L ? { percent: L.percent, parts: L.parts } : { error: text() }), shown: text(), untouched: was === now(), frames: E.frameNo - at };
      }, ['/__in/' + i, S.code, j.which]); const q = { id: j.id, ...r, seconds: (Date.now() - t) / 1000, workers: await left(p) }; R.people.push(q); each(q);
    }
  } finally { await b.close().catch(() => {}); S.close(); } return R;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) try {
  const { O, files } = options(process.argv.slice(2)), out = O.out || path.join(HOME, 'models/evaluate', path.basename(path.resolve(O.root))), jobs = jobsOf(files), T = await evaluate(files, { ...O, out }), at = i => T.photos.find(p => p.id === jobs[i].id), n = v => v == null ? '-' : v.toFixed(1), rows = []; let bad = 0; const wrong = t => { bad++; console.log('WRONG ' + t); };
  const R = await inApp(jobs.filter((_, i) => !at(i).error), { ...O, out, tell: console.log, each: q => { const t = T.photos.find(p => p.id === q.id).app.percent; rows.push([q.id, n(t), n(q.percent), q.percent == null ? '' : n(q.percent - t), q.seconds.toFixed(0) + ' s']); console.log(`${q.id}: tool ${n(t)}, app ${n(q.percent)}${q.error ? ` (${q.error})` : ''}, ${q.frames} frames meanwhile, ${q.seconds.toFixed(0)} s`); if (!(Math.abs(q.percent - t) <= APART)) wrong(`${q.id}: the app shows another number than the tool`); if (!q.untouched) wrong(`${q.id}: settings or camera changed while it was measured`); if (q.workers) wrong(`${q.id}: the worker is still there`); } });
  if (R.idle.length) wrong('loaded while the switch was off: ' + R.idle.join(', ')); if (R.foreign.length) wrong('asked for at another address: ' + R.foreign.join(', ')); console.log('\n' + columns(['photo', 'tool', 'app', 'apart', 'time'], rows)); console.log(bad ? bad + ' wrong' : 'the app agrees with the tool'); process.exit(bad ? 1 : 0);
} catch (e) { console.error(e.exit ? e.message : e.stack); process.exit(e.exit || 70); }
