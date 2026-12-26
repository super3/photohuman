// Checks src/personfile.js without a browser: two built-in people are kept as local ones, saved, read back and compared; then cut, changed and hostile files have to be refused with the right reason.
// node tools/test_personfile.mjs
import { readFileSync, readdirSync } from 'fs'; import { deflateSync } from 'zlib';
const root = new URL('..', import.meta.url), file = f => readFileSync(new URL(f, root)), json = f => JSON.parse(file(f)), floats = (b, at, n) => new Float32Array(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + n * 4));
/** Node cannot open pictures, so this only reads the size from the head of the JPEG. */
globalThis.createImageBitmap = async b => { const u = new Uint8Array(await b.arrayBuffer()), o = frame(u); return { width: u[o + 7] << 8 | u[o + 8], height: u[o + 5] << 8 | u[o + 6], close() {} }; };
const frame = u => { let o = 2; while (u[o + 1] < 0xC0 || u[o + 1] > 0xC2) o += 2 + (u[o + 2] << 8 | u[o + 3]); return o; };
globalThis.fetch = async f => new Response(file(String(f)));
/** Canvas for a blend: grey noise in, the first person's skin out. Only shapes, names and numbers of people are looked at afterwards. */
globalThis.OffscreenCanvas = class { constructor(w, h) { Object.assign(this, { width: w, height: h }); } getContext() { return { drawImage() {}, putImageData() {}, getImageData: (x, y, w, h) => ({ data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => i * 7 & 255) }) }; } async convertToBlob() { return list[0].data.albedo; } }; globalThis.ImageData = class {};
const F = await import(new URL('src/personfile.js', root)), People = await import(new URL('src/people.js', root));

// ---- a stand-in for the engine: the real body and list of people, a few settings, nothing to draw with and nowhere to store ----
const M = json('assets/human.json'), bin = file('assets/human.bin'), arr = k => floats(bin, M.arrays[k].off, M.arrays[k].shape.reduce((a, b) => a * b, 1)), N = M.nGeo * 3;
const human = { template: arr('base'), a: { joints: arr('joints') }, nBody: M.nGeo, meta: M, sliders: { face: { jawWidth: 0 }, body: { height: 0, weight: 0 } } };
const engine = { base: 'assets/', human, params: {}, addModule() {}, defaults: { hair: { style: 'short', length: 1, dye: '#7a2b4f' }, beard: { chinGrey: null }, fuzz: .5, clothes: { top: 'tee', moving: true }, skin: { stubbleColor: '#3f3530' }, acting: { voice: 'x' } }, controls: [{ key: 'hair.style', type: 'choice', options: [{ value: 'short' }, { value: 'bob' }] }, { key: 'hair.length', type: 'range', min: .4, max: 1.6 }, { key: 'hair.dye', type: 'color' }, { key: 'clothes.top', type: 'choice', options: [{ value: 'tee' }] }] };
console.info = () => {}; const people = engine.people = await People.create(engine), list = people.list, cast = list.splice(0), jpg = f => new Blob([file('assets/people/' + f)], { type: 'image/jpeg' });
for (const e of cast.slice(0, 2)) {
  const b = file('assets/people/' + e.mesh), q = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 2)), f = floats(b, Math.ceil(N / 2) * 4, 56);
  await people.add({ id: `my-cast0${list.length}`, name: e.name, thumb: jpg(e.thumb), params: { hair: { style: 'bob', length: 1.2 }, face: { jawWidth: .3 } }, base: Float32Array.from(q, x => x * e.scale), joints: f.slice(0, 48), eyes: [[...f.slice(48, 52)], [...f.slice(52, 56)]], albedo: jpg(e.albedo), relief: jpg(e.relief) });
}

// ---- helpers ----
let bad = 0; const is = (what, ok) => { if (!ok) bad++; console.log(ok ? 'ok    ' : 'FAILED', what); }, buf = async b => Buffer.from(await b.arrayBuffer());
const read = async b => { const f = await F.open(engine, b), o = []; for (let i = 0; i < f.names.length; i++) o.push(await f.read(i)); return o; }, why = async b => { try { await read(b); return 'fine'; } catch (e) { return e.code || e.stack; } };
const crc = u => { let c = -1; for (const x of u) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };

// ---- there and back ----
const A = { id: 'my-cast00' }, B = { id: 'my-cast01' }, both = (await F.save(engine, [A, B])).blob, one = (await F.save(engine, [A])).blob, back = await read(both); console.log(`one person ${one.size} bytes, two ${both.size}`);
is('shapes come back bit for bit', back.every((d, i) => ['base', 'joints'].every(k => d[k].every((v, j) => Object.is(v, list[i].data[k][j])))));
is('pictures come back byte for byte', (await buf(back[0].albedo)).equals(await buf(list[0].data.albedo)) && (await buf(back[1].relief)).equals(await buf(list[1].data.relief)));
is('settings come back, those of the visitor stay out', back[0].params.hair.length === 1.2 && back[0].params.face.jawWidth === .3 && !('moving' in back[0].params.clothes) && !back[0].params.acting && !back[0].left);
{ const n = new DataView(await one.arrayBuffer()).getUint32(12), t = await one.slice(20, 20 + n).text(); is('no date and no id in the file', !/"id"|"made"|my-cast|20\d\d-\d\d/.test(t)); }
const again = async (f, n) => { const o = []; for (let i = 0; i < n; i++) for (const d of await read(f)) { const r = await F.bring(engine, d); o.push((r.known ? '' : '+') + r.entry.name); } return o.join(', '); }, [a, b] = cast.map(e => e.name), says = (what, got, want) => is(`${what}: ${got}`, got === want);
says('people who are here already are not added', await again(both, 2), [a, b, a, b].join(', '));
{ // browsers put a colour profile into the pictures they make; it is left out of files
  const pic = list[0].data.albedo, u = new Uint8Array(await buf(pic)), icc = Buffer.concat([Buffer.from([0xFF, 0xE2, 1, 0xD8]), Buffer.alloc(470, 7)]); list[0].data.albedo = new Blob([u.subarray(0, 2), icc, u.subarray(2)]); const f = (await F.save(engine, [A])).blob;
  says('nor when their pictures carry a colour profile', await again(f, 2) + (f.size === one.size ? '' : `, ${f.size} bytes`), `${a}, ${a}`); list[0].data.albedo = pic;
}
list[0].name = 'Other'; says('nor when they have another name now', await again(one, 1), 'Other'); list[0].name = a;
list[0].params = { ...list[0].params, hair: { style: 'bob', length: 1 } }; says('somebody changed since is kept beside the one from the file', await again(one, 2), `+${a} 2, ${a} 2`); await people.remove(list[2].id); list[0].params = { ...list[0].params, hair: { style: 'bob', length: 1.2 } };
{ // everybody, while the first is shown half as the second
  const { names, blob } = await F.save(engine, [{ ...A, blend: { id: B.id, amount: .5 } }, A, B]), d = await read(blob), far = (x, y) => x.base.reduce((m, v, i) => Math.max(m, Math.abs(v - y.base[i])), 0);
  is(`a blend is saved beside the people it is made of: ${names.join(' | ')}`, names.join() === `${a} and ${b},${a},${b}` && far(d[1], list[0].data) === 0 && far(d[2], list[1].data) === 0 && far(d[0], d[1]) > 1e-3 && Math.abs(far(d[0], d[1]) - far(d[0], d[2])) < 1e-6 && !d[0].thumb);
}
{ // one of two cannot be read
  const pic = list[0].data.relief; list[0].data.relief = new Blob(['nothing']); console.warn = () => {}; const { blob, lost } = await F.save(engine, [A, B]), d = await read(blob); list[0].data.relief = pic; is(`the rest is saved when somebody is damaged; not in it: ${lost}`, lost.join() === a && d.length === 1 && d[0].name === b && !(await buf(d[0].albedo)).compare(await buf(list[1].data.albedo)));
}
try { await F.save(engine, Array(501).fill(A)); is('501 people', false); } catch (e) { is(`501 people: ${e.message}`, e.code === 'many'); }

// ---- damage ----
const U = new Uint8Array(await buf(one)); for (const n of [0, 19, 25, 3000, U.length >> 1, U.length - 1]) { const c = await why(new Blob([U.subarray(0, n)])); is(`cut off after ${n} bytes: ${c}`, c === (n < 20 ? 'foreign' : 'damaged')); }
{ const seen = {}; let s = 1; const rnd = n => (s = s * 48271 % 2147483647) % n; for (let i = 0; i < 300; i++) { const u = U.slice(), k = i < 40 ? i % 20 : rnd(u.length); if (k === 10 || k === 11) continue; /* not used */ u[k] ^= 1 << rnd(8); const c = await why(new Blob([u])); seen[c] = (seen[c] || 0) + 1; } is(`one changed bit: ${JSON.stringify(seen)}`, Object.keys(seen).every(c => ['foreign', 'newer', 'damaged'].includes(c))); }

// ---- hostile files: every checksum is right, the contents are not ----
/** The good file with changed contents. f(card, json) edits the description, `over` replaces parts, text() edits the finished JSON. */
function forge(f = () => {}, over = {}, { text = s => s, version = F.V } = {}) {
  const n = new DataView(U.buffer).getUint32(12), j = JSON.parse(new TextDecoder().decode(U.subarray(20, 20 + n))), c = j.people[0], out = []; let at = 0; for (const k of ['shape', 'albedo', 'relief', 'thumb']) { const p = c[k], u = over[k] || U.subarray(20 + n + p.at, 20 + n + p.at + p.size); c[k] = { ...p, at, size: u.length, crc: crc(u) }; at += u.length; out.push(u); }
  f(c, j); const s = new TextEncoder().encode(text(JSON.stringify(j))), h = new DataView(new ArrayBuffer(20)); F.MAGIC.forEach((x, i) => h.setUint8(i, x)); h.setUint16(8, version); h.setUint32(12, s.length); h.setUint32(16, crc(s)); return new Blob([h, s, ...out]);
}
const refuse = async (what, want, ...a) => { const c = await why(forge(...a)); is(`${what}: ${c}`, c === want); }, bytes = s => new TextEncoder().encode(s), zip = n => new Uint8Array(deflateSync(Buffer.alloc(n)));
await refuse('untouched', 'fine'); await refuse('nobody', 'wrong', (c, j) => { j.people = []; }); await refuse('a text instead of people', 'wrong', (c, j) => { j.people = 'x'; }); await refuse('5000 people', 'wrong', (c, j) => { j.people = Array(5000).fill({}); }); await refuse('a million brackets', 'damaged', c => { c.params = 'DEEP'; }, {}, { text: s => s.replace('"DEEP"', '['.repeat(1e6)) }); await refuse('a later format', 'newer', () => {}, {}, { version: F.V + 1 });
await refuse('part before the start', 'wrong', c => { c.albedo.at = -5; }); await refuse('part behind the end', 'damaged', c => { c.albedo.at = 1e9; }); await refuse('part of 1 TB', 'wrong', c => { c.albedo.size = 1e12; }); await refuse('a later body', 'newer', c => { c.stance = M.stance + 1; }); try { await F.open(engine, forge(c => { c.stance = M.stance + 1; })); is('a later body is noticed at once', false); } catch (e) { is('a later body is noticed at once', e.code === 'newer'); } await refuse('a forgotten body', 'old', c => { c.stance = 1; }); await refuse('a text as body number', 'wrong', c => { c.stance = String(M.stance); });
await refuse('shape that unpacks to 400 MB', 'wrong', () => {}, { shape: zip(4e8) }); await refuse('shape that is too short', 'wrong', () => {}, { shape: zip(100) }); await refuse('shape that cannot be unpacked', 'damaged', () => {}, { shape: bytes('no zlib here') }); await refuse('shape with everything in one point', 'wrong', () => {}, { shape: zip((N + 56) * 4) }); await refuse('shape that is no number', 'wrong', c => { c.shape.packed = false; }, { shape: new Uint8Array((N + 56) * 4).fill(255) });
{
  const a = new Uint8Array(await buf(list[1].data.albedo)), t = new Uint8Array(await buf(list[0].thumb)), o = frame(a), size = (k, v) => { const u = a.slice(); u[o + k] = v; return u; }, note = bytes('GPS 48.1 N https://example.org'), mark = new Uint8Array([0xFF, 0xE1, 0, note.length + 2]);
  await refuse('picture that is HTML', 'wrong', () => {}, { albedo: bytes('<html><script>alert(1)</script>') }); await refuse('picture that is SVG', 'wrong', () => {}, { thumb: bytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>') }); await refuse('picture that is not square', 'wrong', () => {}, { albedo: size(7, 4) }); await refuse('picture of 63488 lines', 'wrong', () => {}, { albedo: size(5, 0xF8) }); await refuse('picture that is cut off', 'wrong', () => {}, { albedo: a.slice(0, 90000) }); await refuse('small picture as skin', 'wrong', () => {}, { albedo: t }); await refuse('skin as small picture', 'wrong', () => {}, { thumb: a });
  const [d] = await read(forge(() => {}, { albedo: new Uint8Array(Buffer.concat([a.subarray(0, 2), mark, note, a.subarray(2), note])) })); is('camera data and what hangs behind a picture are dropped', (await buf(d.albedo)).equals(Buffer.from(a)));
}
{
  const [d] = await read(forge(c => { Object.assign(c, { name: '\u202eliar\u0000\n<img src=x onerror=alert(1)>' + 'x'.repeat(500), id: '../../x', origin: { a: 1 }, made: 'yesterday', quality: '9', blurb: 'see https://example.org', notes: ['See https://example.org.'], local: false, params: { hair: { style: 'constructor', length: 1e300, dye: 'url(https://example.org)' }, beard: { chinGrey: 'x' }, clothes: { top: 'none', moving: false }, layers: { cloth: 9 }, env: 'https://example.org', skin: 5, fuzz: null, face: { jawWidth: 1e9, nope: 1 }, body: [1] } }); }, {}, { text: s => s.replace('"fuzz"', '"__proto__":{"stained":1},"fuzz"').replace('1e+300', '1e999') })), p = d.params;
  is('wrong settings are left out, texts are cleaned', d.name.length <= 40 && !/[\u202e\u0000\n]/.test(d.name) && !d.id && d.origin === 'photo' && !d.made && !d.notes && !('quality' in d) && d.blurb === 'From a file' && JSON.stringify(p) === '{"hair":{},"beard":{},"clothes":{},"face":{"jawWidth":1.5},"body":{}}' && !({}).stained);
}
{ // a file from before the last change of the body: shape and sliders are carried over, and it is still the same person every time
  const was = Math.max(...readdirSync(new URL('assets/', root)).map(f => +/^from(\d+)\.bin$/.exec(f)?.[1] || 0)), weight = was < 3 ? .8 / M.bodyGain.weight : .8, f = forge(c => { c.stance = was; c.params.body = { weight: .8 }; }), dy = file(`assets/from${was}.bin`).readInt16LE(20002) * 1e-6; list.length = 0; says('an old file opened three times', await again(f, 3), `+${a}, ${a}, ${a}`);
  is('it stands on the new body', list[0].stance === M.stance && Math.abs(list[0].data.base[10001] - back[0].base[10001] - dy) < 1e-6 && Math.abs(list[0].params.body.weight - weight) < 1e-6);
  const old = list[0]; Object.assign(old, { stance: was, params: { ...old.params, body: { weight: .8 } }, data: { ...old.data, base: back[0].base, joints: back[0].joints } }); const [x, y] = await Promise.all([people.parts(old.id), people.parts(old.id)]); is('two who ask for an old person at once get the same one', x.base === y.base && Math.abs(old.params.body.weight - weight) < 1e-6);
}
{ // names that cannot be seen, and names that are fine
  const N = { 'only invisible': ['\u200b', '\u3164', '\u00ad\u034f', '\u061c', '\u2800', '\u200d\u200d', '\u0301', ' \n '], }; for (const x of N['only invisible']) is(`a name of ${[...x].map(c => 'U+' + c.codePointAt().toString(16)).join(' ')} counts as none`, F.nameOf(x) === '');
  is('a pile of accents gets lower', F.nameOf('a' + '\u0335'.repeat(39)).length === 4); for (const x of ['Zoë', 'Ngọc Ánh', 'नेहा शर्मा', 'علی‌رضا', '小林 健二', 'Ana 👩🏽‍⚕️', '❤️', '!?', 'O’Neil-Smith 3']) says('a good name stays', F.nameOf(x), x.normalize('NFC'));
}
console.log(bad ? `${bad} failed` : 'All good.'); process.exit(bad ? 1 : 0);
