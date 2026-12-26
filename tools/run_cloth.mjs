// Runs src/cloth/nedo.js headless for tools/test_cloth.py: node tools/run_cloth.mjs in.json out.json
// in: {js: function body, called with (Nedo, CLOTH, gl, io), and arrays as {type, b64} anywhere in `data`}; the value it returns is written to out, typed arrays the same way.
import { createServer } from 'http'; import { readFile } from 'fs/promises'; import { readFileSync, writeFileSync } from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import { createRequire } from 'module';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/')('playwright'); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [src, dst] = process.argv.slice(2), given = readFileSync(src);
const srv = createServer(async (q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/given') return r.end(given); if (u === '/') return r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>');
  try { const f = path.join(root, u); if (!f.startsWith(root)) throw 0; r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }).end(await readFile(f)); } catch { r.writeHead(404).end(); }
}).listen(0); await new Promise(f => srv.on('listening', f));
const b = await pw.chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] }); let code = 0;
try {
  const p = await b.newPage(); p.on('console', m => /GL Driver Message/.test(m.text()) || console.log(m.text())); p.setDefaultTimeout(0); await p.goto(`http://localhost:${srv.address().port}/`);
  const out = await p.evaluate(async () => {
    const { Nedo, CLOTH } = await import('/src/cloth/nedo.js'), { texture } = await import('/src/core/gl.js'), T = { f4: Float32Array, u4: Uint32Array, f8: Float64Array };
    const thaw = v => Array.isArray(v) ? v.map(thaw) : v && v.b64 != null ? new T[v.type](Uint8Array.from(atob(v.b64), c => c.charCodeAt(0)).buffer) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, thaw(x)])) : v;
    const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
    const freeze = v => ArrayBuffer.isView(v) ? { type: v instanceof Uint32Array ? 'u4' : 'f4', b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : Array.isArray(v) ? v.map(freeze) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, freeze(x)])) : v;
    const g = await (await fetch('/given')).json(), gl = new OffscreenCanvas(8, 8).getContext('webgl2'); if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float targets'); const fb = gl.createFramebuffer();
    const io = {
      data: thaw(g.data || {}),
      /** positions (3 per vertex) or planes (4) -> texture, 64 wide; refills `old` */
      up(a, w = 3, old) { const n = a.length / w, h = Math.ceil(n / 64), d = new Float32Array(64 * h * 4); for (let i = 0; i < n; i++) for (let k = 0; k < w; k++) d[4 * i + k] = a[w * i + k]; if (!old) return texture(gl, 64, h, 'RGBA32F', d); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, old.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, h, gl.RGBA, gl.FLOAT, d); return old; },
      read(t) { const ui = t.fmt === 'RGBA32UI', d = new (ui ? Uint32Array : Float32Array)(t.w * t.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0); gl.readPixels(0, 0, t.w, t.h, ui ? gl.RGBA_INTEGER : gl.RGBA, ui ? gl.UNSIGNED_INT : gl.FLOAT, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return d; },
      /** xyz of the first n vertices */
      xyz(t, n) { const d = this.read(t), o = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[3 * i + k] = d[4 * i + k]; return o; },
    };
    const r = await new (Object.getPrototypeOf(async function () { }).constructor)('Nedo', 'CLOTH', 'gl', 'io', g.js)(Nedo, CLOTH, gl, io); const e = gl.getError(); if (e) throw new Error('GL error ' + e); return JSON.stringify(freeze(r));
  }); writeFileSync(dst, out);
} catch (e) { console.log('FAILED', e.message.slice(0, 5000)); code = 1; } finally { await b.close(); srv.close(); } process.exit(code);
