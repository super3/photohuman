// The page: starts the app's engine on a canvas and runs what film.mjs sends.
import vm from 'vm'; const G = globalThis, P = G.__proc; G.errors = [];
for (const k of ['info', 'warn', 'error', 'log']) { const o = console[k].bind(console); console[k] = (...a) => { const t = a.map(x => x?.stack || String(x)).join(' '); try { P.send({ log: [{ warn: 'warning' }[k] || k, t] }); } catch { o(...a); } }; }
P.on('unhandledRejection', e => G.errors.push(String(e?.stack || e))); P.on('uncaughtException', e => G.errors.push(String(e?.stack || e))); P.on('disconnect', () => P.exit());
G.import_ = u => import(u);
G.started = (async () => { try {
  const u = new URL(P.env.PAGE_URL), q = u.searchParams, root = u.origin + '/'; G.__base = root; G.__canvas = new OffscreenCanvas(+q.get('w'), +q.get('h'));
  const [{ Engine }, { assemble }] = await Promise.all([import(root + 'src/core/renderer.js'), import(root + 'src/assemble.js')]), e = G.engine = new Engine(G.__canvas, { base: 'assets/' }); await assemble(e, { person: q.get('person') });
} catch (x) { G.errors.push(String(x.stack || x)); } return true; })();
P.on('message', async ({ id, f }) => { try { P.send({ id, out: await vm.runInThisContext(f) }); } catch (e) { P.send({ id, error: String(e?.stack || e) }); } });
