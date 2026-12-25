/** Starts a worker, also in a frame without an origin of its own: there the browser only allows one made from a blob, which then loads the real file. */
export function startWorker(src, classic = false) {
  try { return new Worker(src, classic ? {} : { type: 'module' }); } catch { }
  const code = classic ? `self.src = ${JSON.stringify(src)}; importScripts(self.src)` : `const q = []; onmessage = e => q.push(e); import(${JSON.stringify(src)}).then(() => q.forEach(e => self.onmessage(e)), e => setTimeout(() => { throw e; }));`, url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try { return new Worker(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 20000); }
}
