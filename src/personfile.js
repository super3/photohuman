// A person as one file (.photohuman), to keep, pass on or move to another device; loaded only when somebody saves or opens one. docs/PHOTO.md describes the format.
// Files come from other people, so nothing in them is trusted: every size, number, picture and setting is checked, what this version does not know is left out, and texts are only ever shown as text.
import { blank, jpeg } from './photo/person.js';
export const V = 1, EXT = '.photohuman', MAGIC = [0x89, 0x50, 0x48, 0x55, 0x4d, 0x41, 0x4e, 0x0a] /* \x89PHUMAN\n */, HEAD = 20, MOST = 500; const { min, max, abs, pow, round } = Math;
const TEXT = {
  foreign: 'This is not a person file from Photohuman.', newer: 'This file was made with a newer version of Photohuman. Reload the page to get the newest version, then open the file again.', damaged: 'This file is damaged or incomplete. Get it again from where it came from.', wrong: 'This file does not hold a person who can be shown here.',
  old: 'The person in this file was made with an old version of Photohuman that this one can no longer read.', browser: 'This browser is too old for this file. Try the newest Chrome, Edge, Firefox or Safari.', privacy: 'This browser hides picture contents from pages (a privacy setting), so a blend of two people cannot be saved.', many: `At most ${MOST} people fit in one file. Save some of them one at a time, or delete some first.`,
};
export class FileError extends Error { constructor(code, cause) { super(TEXT[code], cause ? { cause } : undefined); this.name = 'FileError'; this.code = code; } }
const wrong = why => new FileError('wrong', new Error(why)), whole = (x, a, b) => Number.isInteger(x) && x >= a && x <= b, plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
let table; const crc = u => { table ||= Uint32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i >>> 1 ^ (i & 1 ? 0xedb88320 : 0); return i; }); let c = -1; for (let i = 0; i < u.length; i++) c = c >>> 8 ^ table[(c ^ u[i]) & 255]; return ~c >>> 0; };
const bytes = async b => new Uint8Array(await b.arrayBuffer());

// ---- shape: numbers bit for bit, as differences to the vertex before, one plane per byte, then deflate: 210 instead of 445 KB ----
function squeeze(f) { const b = new Int32Array(f.buffer, f.byteOffset, f.length), n = b.length, o = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const d = b[i] - (i > 2 ? b[i - 3] : 0) | 0, z = d << 1 ^ d >> 31; o[i] = z; o[i + n] = z >> 8; o[i + n * 2] = z >> 16; o[i + n * 3] = z >> 24; } return o; }
function unsqueeze(u) { const n = u.length / 4, b = new Int32Array(n); for (let i = 0; i < n; i++) { const z = u[i] | u[i + n] << 8 | u[i + n * 2] << 16 | u[i + n * 3] << 24; b[i] = (z >>> 1 ^ -(z & 1)) + (i > 2 ? b[i - 3] : 0); } return new Float32Array(b.buffer); }
const deflate = async u => typeof CompressionStream === 'undefined' ? null : new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
/** Unpacks to exactly `size` bytes; stops as soon as there are more. */
async function inflate(u, size) {
  const r = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), o = new Uint8Array(size); let n = 0;
  try { for (;;) { const { done, value } = await r.read(); if (done) break; if (n + value.length > size) { n = -1; r.cancel().catch(() => {}); break; } o.set(value, n); n += value.length; } } catch (e) { throw new FileError('damaged', e); } if (n !== size) throw wrong('shape: wrong size'); return o;
}

// ---- pictures ----
/** Walks through a JPEG and returns { w, h, data }: the same picture without comments, camera data, colour profiles and anything behind its end. Throws for whatever is not a plain JPEG. */
export function readJpeg(b) {
  const no = why => { throw wrong('picture: ' + why); }, parts = []; let o = 2, w = 0, h = 0, scans = 0; if (b[0] !== 0xFF || b[1] !== 0xD8) no('not a JPEG'); parts.push(b.subarray(0, 2));
  for (;;) {
    if (o + 4 > b.length || b[o] !== 0xFF) no('broken'); const m = b[o + 1]; if (m === 0xFF) { o++; continue; } const len = b[o + 2] << 8 | b[o + 3]; let e = o + 2 + len; if (len < 2 || e > b.length) no('broken');
    if (m === 0xC0 || m === 0xC1 || m === 0xC2) { if (w || len < 11 || b[o + 4] !== 8 || ![1, 3].includes(b[o + 9]) || len !== 8 + 3 * b[o + 9]) no('kind of JPEG'); h = b[o + 5] << 8 | b[o + 6]; w = b[o + 7] << 8 | b[o + 8]; if (!w || !h) no('size'); }
    else if (m === 0xDA) { if (!w || ++scans > 24) no('scans'); for (;;) { e = b.indexOf(0xFF, e); if (e < 0 || e + 1 >= b.length) no('cut off'); const x = b[e + 1]; if (x === 0 || x >= 0xD0 && x <= 0xD7) e += 2; else if (x === 0xFF) e++; else break; } }
    else if (m >= 0xE0 && m <= 0xEF || m === 0xFE) { if (!(m === 0xE0 && len === 16 || m === 0xEE && len === 14)) { o = e; continue; } } // only the two short marks that say how colours are coded stay
    else if (m !== 0xDB && m !== 0xC4 && m !== 0xDD) no('part ' + m.toString(16));
    parts.push(b.subarray(o, e)); o = e; if (scans && b[o + 1] === 0xD9) { parts.push(b.subarray(o, o + 2)); break; }
  }
  const data = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); o = 0; for (const x of parts) { data.set(x, o); o += x.length; } return { w, h, data }; // in one piece: Firefox does not decode a picture put together from several
}
/** A checked picture as a fresh JPEG file, or an error. */
async function picture(u, ok) {
  const { w, h, data } = readJpeg(u); if (!ok(w, h)) throw wrong(`picture: ${w} x ${h}`); const b = new Blob([data], { type: 'image/jpeg' }); let bmp; try { bmp = await createImageBitmap(b); } catch (e) { throw new FileError('wrong', e); } const good = bmp.width === w && bmp.height === h; bmp.close(); if (!good) throw wrong('picture: size'); return b;
}
async function pixels(blob, w, h) { const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' }); w ||= bmp.width; h ||= bmp.height; const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h); bmp.close(); const d = g.getImageData(0, 0, w, h); c.width = c.height = 0; if (blank(d.data)) throw new FileError('privacy'); return d; }
/** Two people blended into one, the same way people.js shows them: shape and relief straight, skin colour in linear light. */
async function blend(A, B, t) {
  const mix = (a, b) => Float32Array.from(a, (x, i) => x + (b[i] - x) * t), lin = Float32Array.from({ length: 256 }, (_, i) => (i /= 255) < .04045 ? i / 12.92 : pow((i + .055) / 1.055, 2.4)), enc = Uint8Array.from({ length: 65536 }, (_, i) => round(255 * ((i /= 65535) < .0031308 ? i * 12.92 : 1.055 * pow(i, 1 / 2.4) - .055))), out = {};
  for (const [k, q] of [['albedo', .92], ['relief', .95]]) { const a = await pixels(A[k]), b = await pixels(B[k], a.width, a.height), x = a.data, y = b.data; if (k === 'albedo') for (let i = 0; i < x.length; i++) x[i] = enc[(lin[x[i]] + (lin[y[i]] - lin[x[i]]) * t) * 65535 + .5 | 0]; else for (let i = 0; i < x.length; i++) x[i] += (y[i] - x[i]) * t; out[k] = await jpeg(x, a.width, q); await new Promise(r => setTimeout(r)); }
  return { ...A, ...out, base: mix(A.base, B.base), joints: mix(A.joints, B.joints), eyes: A.eyes.map((e, i) => e.map((v, k) => v + (B.eyes[i][k] - v) * t)) };
}

// ---- settings ----
const VISITOR = new Set(['clothes.moving']); // switches that belong to the visitor's device, not to a person
/** Keeps the settings this version has, each only as the right kind, one of the choices or inside its range; everything else is left out. */
export function clean(engine, p) {
  const D = engine.defaults || {}, S = engine.human.sliders, kinds = new Map(), out = {}, colour = v => /^#[0-9a-f]{6}$/i.test(v); let left = 0; p = plain(p) ? p : {};
  for (const c of engine.controls || []) if (c.key) { const k = kinds.get(c.key) || {}; kinds.set(c.key, k); if (c.type === 'range') Object.assign(k, { min: c.min, max: c.max }); else if (c.type === 'color') k.colour = true; else if (c.type === 'choice') k.any = c.options.map(o => o.value); }
  const one = (key, d, v) => { // undefined: not usable
    const k = kinds.get(key) || {}; if (typeof d === 'number' || d === null) { if (v === null && d === null) return null; if (typeof v !== 'number' || !Number.isFinite(v)) return; const more = (k.max - k.min) / 2; return k.max > k.min ? min(k.max + more, max(k.min - more, v)) : min(3, max(-3, v)); } // some people measured from photos lie a little outside what the sliders reach
    if (typeof d === 'boolean') return typeof v === 'boolean' ? v : undefined; return typeof v === 'string' && (k.any?.includes(v) || (k.colour || !k.any && colour(d)) && colour(v)) ? v : undefined;
  };
  for (const s in D) { if (s === 'acting' || !Object.hasOwn(p, s)) continue; if (!plain(D[s])) { const v = one(s, D[s], p[s]); v === undefined ? left++ : out[s] = v; continue; } if (!plain(p[s])) { left++; continue; } const o = out[s] = {}; for (const k in D[s]) { if (!Object.hasOwn(p[s], k) || VISITOR.has(`${s}.${k}`)) continue; const v = one(`${s}.${k}`, D[s][k], p[s][k]); v === undefined ? left++ : o[k] = v; } left += Object.keys(p[s]).filter(k => !Object.hasOwn(D[s], k)).length; }
  for (const g of ['face', 'body']) { const o = out[g] = {}, q = plain(p[g]) ? p[g] : {}; for (const k in S[g]) if (Object.hasOwn(q, k)) Number.isFinite(q[k]) ? o[k] = min(1.5, max(-1.5, q[k])) : left++; } left += Object.keys(p).filter(s => !Object.hasOwn(D, s) && s !== 'face' && s !== 'body').length; return { params: out, left };
}
/** All settings of a person, the untouched ones too: a later version may start from other defaults. */
const full = (engine, p) => { const D = engine.defaults || {}, S = engine.human.sliders, o = { face: {}, body: {} }; for (const s in D) if (s !== 'acting') o[s] = plain(D[s]) ? { ...D[s], ...p?.[s] } : p?.[s] ?? D[s]; for (const g of ['face', 'body']) for (const k in S[g]) o[g][k] = p?.[g]?.[k] || 0; return clean(engine, o).params; };
/** One line of at most 40 characters that can be seen: no control characters, no marks that turn the direction of the text around it, nothing invisible (joiners stay between letters and emoji), at most three accents on a letter. '' if nothing is left. */
export function nameOf(s) {
  if (typeof s !== 'string') return ''; const a = [...s.slice(0, 400).normalize('NFC')], out = a.filter((c, i) => c === '\ufe0f' || c === '\u200c' || c === '\u200d' ? /[\p{L}\p{M}\p{Emoji}]/u.test(a[i - 1] || '') && (c === '\ufe0f' || /[\p{L}\p{Emoji}]/u.test(a[i + 1] || '')) : !/\p{DI}/u.test(c)).join('').replace(/[\p{Cc}\p{Co}\p{Cs}\u2800\ufff9-\uffff\s]+/gu, ' ').replace(/(\p{M}{3})\p{M}+/gu, '$1').replace(/^[\p{M}\s]+/u, '');
  const t = [...out].slice(0, 40).join('').replace(/[\s\u200c\u200d]+$/, ''); return /[\p{L}\p{N}\p{P}\p{S}]/u.test(t) ? t : '';
}

// ---- writing ----
/** People as one Blob. who: [{ id, blend }]; `blend` ({ id, amount } or nothing) saves this person mixed with another one, as they look on screen. portrait(entry of who) -> a fresh small picture, null if there should be one and it could not be made, undefined if the stored one still fits. Returns { blob, names, lost: names of those who could not be read }. */
export async function save(engine, who, { portrait, onProgress } = {}) {
  if (who.length > MOST) throw new FileError('many'); const P = engine.people, cards = [], parts = [], names = [], lost = [], alone = who.length === 1; let at = 0;
  for (const w of who) {
    onProgress?.(names.length + lost.length, who.length); const { id, blend: mix } = w, e = P.list.find(x => x.id === id), other = mix && P.list.find(x => x.id === mix.id), name = e && other && !alone ? `${e.name} and ${other.name}` : e?.name, was = at; try {
      if (!e || mix && !other) throw new Error('nobody with this id'); let d = await P.parts(id), small = await portrait?.(w); if (small === undefined && !mix) small = e.local ? e.thumb : await fetch(P.thumb(e)).then(r => r.ok ? r.blob() : null, () => null); if (mix) d = await blend(d, await P.parts(mix.id), mix.amount);
      const n = d.base.length, f = new Float32Array(n + 56), mine = new Map(), add = u => { const p = { at, size: u.length, crc: crc(u) }; mine.set(at, u); at += u.length; return p; }, pic = async b => readJpeg(await bytes(b)).data; f.set(d.base); f.set(d.joints, n); f.set(d.eyes.flat(), n + 48); const raw = squeeze(f), z = await deflate(raw), thumb = small && await pic(small).catch(() => null);
      const card = { name, origin: [e, other].some(x => x?.local && x.origin !== 'cast') ? 'photo' : 'cast', stance: engine.human.meta.stance, ...(e.quality != null && { quality: e.quality }), params: full(engine, d.params), shape: { ...add(z || raw), packed: !!z }, albedo: add(await pic(d.albedo)), relief: add(await pic(d.relief)), ...(thumb && { thumb: add(thumb) }) };
      await person(engine, card, name, async p => mine.get(p.at)); /* somebody who could not be opened again is better missed now than later */ cards.push(card); names.push(name); for (const u of mine.values()) parts.push(new Blob([u]));
    } catch (x) { if (alone) throw x; at = was; console.warn(`person file: ${id}:`, x); lost.push(name || id); }
  }
  if (!cards.length) throw new Error('nobody could be read'); const j = new TextEncoder().encode(JSON.stringify({ app: 'Photohuman', people: cards })), h = new DataView(new ArrayBuffer(HEAD)); MAGIC.forEach((x, i) => h.setUint8(i, x)); h.setUint16(8, V); h.setUint32(12, j.length); h.setUint32(16, crc(j)); const blob = new Blob([h, j, ...parts], { type: 'application/octet-stream' });
  const back = await open(engine, blob); for (const c of cards) for (const k of ['shape', 'albedo', 'relief', 'thumb']) if (c[k]) await back.part(c[k], 1e9); return { blob, names, lost };
}

// ---- reading ----
export const isFile = async blob => { const u = await bytes(blob.slice(0, 8)); return MAGIC.every((x, i) => u[i] === x); };
/** Checks the head of a file. Returns { names, read(i) -> everything about one person, checked, in the form people.add() takes, plus `left`: how many settings this version does not have }. */
export async function open(engine, blob) {
  if (blob.size < HEAD || !await isFile(blob)) throw new FileError('foreign'); const h = new DataView((await bytes(blob.slice(0, HEAD))).buffer), v = h.getUint16(8); if (v !== V) throw new FileError(v > V ? 'newer' : 'damaged');
  const n = h.getUint32(12), from = HEAD + n; if (!n || n > 4e6 || from > blob.size) throw new FileError('damaged'); const u = await bytes(blob.slice(HEAD, from)); if (crc(u) !== h.getUint32(16)) throw new FileError('damaged'); let j; try { j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(u)); } catch (e) { throw new FileError('damaged', e); } const L = j?.people; if (!Array.isArray(L) || !L.length || L.length > MOST || !L.every(plain)) throw wrong('people');
  for (const c of L) { if (!whole(c.stance, 0, 1e6)) throw wrong('stance'); if (!engine.people.fits(c.stance)) throw new FileError(c.stance > engine.human.meta.stance ? 'newer' : 'old'); } if (typeof DecompressionStream === 'undefined' && L.some(c => c.shape?.packed === true)) throw new FileError('browser'); // before anybody is asked about them
  const part = async (p, most) => { if (!plain(p) || !whole(p.at, 0, 2 ** 40) || !whole(p.size, 1, most) || !whole(p.crc, 0, 2 ** 32 - 1)) throw wrong('part'); if (from + p.at + p.size > blob.size) throw new FileError('damaged'); const u = await bytes(blob.slice(from + p.at, from + p.at + p.size)); if (crc(u) !== p.crc) throw new FileError('damaged'); return u; };
  const names = L.map((c, i) => nameOf(c.name) || `Person ${i + 1}`); return { names, part, read: i => person(engine, L[i], names[i], part) };
}
/** One person of a file, from the description and part(p, most) -> bytes. */
async function person(engine, c, name, part) {
  const H = engine.human, nb = H.nBody * 3, size = (nb + 56) * 4, square = (w, h) => w === h && w >= 256 && w <= 4096, little = (w, h) => min(w, h) >= 16 && max(w, h) <= 1024;
  const s = await part(c.shape, 2e6); if (c.shape.packed !== true && s.length !== size) throw wrong('shape: size'); const f = unsqueeze(c.shape.packed === true ? await inflate(s, size) : s), base = f.slice(0, nb), joints = f.slice(nb, nb + 48), eyes = [Array.from(f.slice(nb + 48, nb + 52)), Array.from(f.slice(nb + 52))];
  // every point has to lie near its place on the ordinary body: hair, glasses and clothes are fitted to it and would run wild otherwise (NaN fails every comparison)
  const T = H.template, head = H.meta.nHead * 3; for (let k = 0; k < nb; k++) if (!(abs(base[k] - T[k]) < (k < head ? .15 : .5))) throw wrong('shape: vertex ' + (k / 3 | 0)); for (let k = 0; k < 48; k++) if (!(abs(joints[k] - H.a.joints[k]) < .3)) throw wrong('shape: joint'); eyes.forEach((e, k) => { if (!e.every((v, a) => a < 3 ? abs(v - H.meta.eyes[k][a]) < .08 : v > .009 && v < .022)) throw wrong('shape: eye'); });
  const albedo = await picture(await part(c.albedo, 24e6), square), relief = await picture(await part(c.relief, 24e6), square), thumb = c.thumb == null ? null : await picture(await part(c.thumb, 2e6), little), { params, left } = clean(engine, c.params);
  return { name, blurb: 'From a file', origin: c.origin === 'cast' ? 'cast' : 'photo', stance: c.stance, ...(c.quality >= 0 && c.quality <= 1 && { quality: +c.quality }), params, base, joints, eyes, albedo, relief, thumb, left };
}
const keys = new WeakMap(), key = (engine, p = {}) => { let k = keys.get(p); if (!k) keys.set(p, k = JSON.stringify(full(engine, p), (_, v) => typeof v === 'number' ? +v.toFixed(4) : v)); return k; };
/** The same picture? What readJpeg() leaves out does not count: browsers put a colour profile into the pictures they make. */
const alike = async (a, b) => { try { const [x, y] = await Promise.all([a, b].map(async q => readJpeg(await bytes(q)).data)); return x.length === y.length && x.every((v, i) => v === y[i]); } catch { return false; } };
/** Puts a person from a file on the list, unless exactly this one, whatever they are called now, is there already. Returns { entry, known }. */
export async function bring(engine, d) {
  const P = engine.people, { left, ...o } = await P.today(d), k = key(engine, o.params);
  for (const e of [...P.list]) if (e.local && (e.id === P.current?.id || (e.stance ?? 0) !== o.stance || key(engine, e.params) === k)) { // only these are worth reading
    const q = await P.parts(e.id).catch(() => null); if (q && key(engine, q.params) === k && q.base.length === o.base.length && q.base.every((v, i) => abs(v - o.base[i]) < 1e-4) && await alike(q.albedo, o.albedo) && await alike(q.relief, o.relief)) return { entry: e, known: true };
  }
  const used = new Set(P.list.map(x => x.name)); let name = o.name; for (let k = 2; used.has(name); k++) name = `${[...o.name].slice(0, 36).join('').trim()} ${k}`; return { entry: await P.add({ ...o, name }), known: false };
}
