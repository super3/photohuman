// Runs in the page: remembers what a step answered, by the code of the step and everything that went into it.
const KINDS = { Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array };
/** Plain data with typed arrays and blobs in it -> bytes. Functions, signals and DOM things are left out. */
export async function pack(v) {
  const parts = []; let at = 0; const put = u => { const o = at; parts.push(u); at += u.length; const pad = -at & 7; if (pad) { parts.push(new Uint8Array(pad)); at += pad; } return o; };
  const walk = async x => { if (typeof x === 'number') return Number.isFinite(x) ? x : { $n: String(x) }; if (x === undefined || typeof x === 'function') return { $u: 1 }; if (x === null || typeof x !== 'object') return x;
    if (ArrayBuffer.isView(x)) return { $t: x.constructor.name, n: x.length, o: put(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) }; if (x instanceof Blob) { const u = new Uint8Array(await x.arrayBuffer()); return { $b: x.type, n: u.length, o: put(u) }; }
    if (Array.isArray(x)) { const o = []; for (const y of x) o.push(await walk(y)); return o; } const pr = Object.getPrototypeOf(x); if (pr !== Object.prototype && pr !== null) return { $u: 1 }; const o = {}; for (const k in x) if (typeof x[k] !== 'function' && k !== 'signal') o[k] = await walk(x[k]); return o; };
  const j = new TextEncoder().encode(JSON.stringify(await walk(v))), head = new Uint8Array(8 + j.length + (-j.length & 7)); new DataView(head.buffer).setUint32(0, j.length, true); head.set(j, 8); return new Blob([head, ...parts]);
}
export async function unpack(buf) {
  const n = new DataView(buf).getUint32(0, true), base = 8 + n + (-n & 7), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const walk = x => { if (x === null || typeof x !== 'object') return x; if (x.$n) return Number(x.$n); if (x.$u) return undefined; if (x.$t) { const K = KINDS[x.$t], s = base + x.o; return new K(buf.slice(s, s + x.n * K.BYTES_PER_ELEMENT)); } if ('$b' in x) return new Blob([new Uint8Array(buf, base + x.o, x.n)], { type: x.$b }); if (Array.isArray(x)) return x.map(walk); const o = {}; for (const k in x) o[k] = walk(x[k]); return o; }; return walk(J);
}
const squeeze = (b, S) => new Response(b.stream().pipeThrough(new S('gzip')));
export const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b instanceof Blob ? await b.arrayBuffer() : b)).subarray(0, 16), x => x.toString(16).padStart(2, '0')).join('');
export async function recall(key) { const r = await fetch('/__c/' + key); return r.status === 200 ? unpack(await squeeze(await r.blob(), DecompressionStream).arrayBuffer()) : undefined; }
export async function keep(key, v) { await fetch('/__c/' + key, { method: 'POST', body: await squeeze(await pack(v), CompressionStream).blob() }); }
/** times[step] = [milliseconds, 'cache' | 'made'] of the photo that is being worked on */
export const log = globalThis.__steps ||= [], first = globalThis.__first ||= new WeakMap();
export const memo = (step, code, real) => typeof document === 'undefined' ? real : async (...a) => {
  const t = performance.now(), last = a[a.length - 1], args = a.slice(); if (last && typeof last === 'object' && !ArrayBuffer.isView(last)) { const { base, human, signal, onProgress, ...o } = last; args[args.length - 1] = o; }
  const key = step + '-' + await hash(new Blob([step + code, await pack(args)])), use = !globalThis.__noCache; let v = use ? await recall(key) : undefined; const hit = v !== undefined; if (!hit) { v = await real(...a); if (use) await keep(key, v); }
  if (step === 'fitFace') first.set(v, v.base); /* later steps may move the resting face a little; the pose is worked out from this one */ log.push([step, Math.round(performance.now() - t), hit ? 'cache' : 'made']); return v;
};
