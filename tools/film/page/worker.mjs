const G = globalThis, P = G.__proc, q = []; let ready = false;
G.postMessage = d => P.send({ d }); const fail = e => P.send({ __error: String(e?.stack || e) });
P.on('uncaughtException', fail); P.on('unhandledRejection', fail); P.on('disconnect', () => P.exit());
const live = o => { if (o && o.__bytes) return new File([o.__bytes], 'p.jpg', { type: 'image/jpeg' }); if (o && Object.getPrototypeOf(o) === Object.prototype) for (const k in o) if (o[k] && typeof o[k] === 'object') o[k] = live(o[k]); return o; };
const go = m => { m.d = live(m.d); const e = new MessageEvent('message', { data: m.d }); G.onmessage?.(e); };
P.on('message', m => ready ? go(m) : q.push(m));
if (P.env.WORKER_CLASSIC) { const vm = await import('vm'), t = await (await fetch(P.env.WORKER_URL)).text(); vm.runInThisContext(t, { filename: P.env.WORKER_URL, importModuleDynamically: s => import(s) }); } else await import(P.env.WORKER_URL);
ready = true; q.splice(0).forEach(go);
