// Runs segment.js away from the page's thread. A classic worker, because the MediaPipe library loads its program with importScripts.
for (const k of ['log', 'info', 'warn', 'error']) { const f = console[k].bind(console); console[k] = (...a) => { if (!/^(INFO:|[IWE]\d{4} |Graph (success|finished))/.test(String(a[0]))) f(...a); }; } // the library reports its normal start-up as errors
onmessage = async ({ data: { job, o } }) => { try { const { work } = await import(new URL('./segment.js', self.src || location.href).href), m = await work(job, { ...o, onProgress: fraction => postMessage({ fraction }) }); postMessage({ masks: m }, Object.values(m).flat(2).map(a => a.buffer)); } catch (e) { postMessage({ error: String(e?.stack || e?.message || e) }); } };
postMessage({ hello: true });
