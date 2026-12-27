// People and settings as one file (.photohuman), to take them to another device or address. Layout: 8 bytes "PHUMAN1\n", the length of the JSON as uint32 (little endian), the JSON, then the bytes it points to as [offset, length, type].
// { app, v, saved, state: Store.export(), people: [{ id, name, made, stance, params, first ..., base, joints, eyes, albedo, relief, thumb }] }. Shapes are float32 in metres, pictures stay as they are stored. The photo itself is never in it, because it is never kept.
const MAGIC = 'PHUMAN1\n', MOST = 256 * 2 ** 20, IMAGE = /^image\/(jpeg|png|webp)$/, LARGEST = 8192;
const bad = m => Object.assign(new Error(m), { friendly: m }), BROKEN = 'This file is damaged or incomplete. Copy it from the other device again.';

/** people: [{...card, ...body}] as on the list. Returns a Blob. */
export async function pack(people, state) {
  const parts = []; let at = 0; const put = (b, type = '') => { const pad = -b.byteLength & 3, r = [at, b.byteLength, type]; parts.push(b, new Uint8Array(pad)); at += b.byteLength + pad; return r; }, image = async b => b ? put(new Uint8Array(await b.arrayBuffer()), b.type) : null, L = [];
  for (const p of people) L.push({ id: p.id, name: p.name, made: p.made, stance: p.stance ?? 0, quality: p.quality, params: p.params, first: p.first, notes: p.notes, eyes: p.eyes.map(e => [...e]), base: put(Float32Array.from(p.base)), joints: put(Float32Array.from(p.joints)), albedo: await image(p.albedo), relief: await image(p.relief), thumb: await image(p.thumb) });
  const j = new TextEncoder().encode(JSON.stringify({ app: 'Photohuman', v: 1, saved: new Date().toISOString(), state, people: L })), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, j.length, true); return new Blob([MAGIC, n, j, ...parts], { type: 'application/octet-stream' });
}

/** Reads a file back. Nothing in it is trusted: shapes must fit this body, pictures must open, settings go through clean(params). Throws an error with `friendly`. */
export async function unpack(file, { nBody, stances, clean }) {
  if (file.size > MOST) throw bad('This file is too large to be a Photohuman file.'); const buf = await file.arrayBuffer(), text = (a, n) => new TextDecoder().decode(new Uint8Array(buf, a, n)); if (buf.byteLength < 12 || text(0, 8) !== MAGIC) throw bad('This is not a Photohuman file.');
  const n = new DataView(buf).getUint32(8, true), start = 12 + n; if (start > buf.byteLength) throw bad(BROKEN); let J; try { J = JSON.parse(text(12, n)); } catch { throw bad(BROKEN); } if (!J || typeof J !== 'object' || !Array.isArray(J.people)) throw bad(BROKEN); if (J.v !== 1) throw bad('This file comes from a newer Photohuman. Update this one first.');
  const bytes = r => { if (!Array.isArray(r) || !Number.isInteger(r[0]) || !Number.isInteger(r[1]) || r[0] < 0 || r[1] < 0 || start + r[0] + r[1] > buf.byteLength) throw bad(BROKEN); return buf.slice(start + r[0], start + r[0] + r[1]); };
  const floats = (r, k) => { const b = bytes(r); if (b.byteLength !== k * 4) throw bad('Somebody in this file was made with another version of the body, which this Photohuman cannot open.'); const f = new Float32Array(b); if (!f.every(x => Math.abs(x) < 10)) throw bad(BROKEN); return f; };
  const image = async r => { const b = bytes(r); if (!IMAGE.test(r[2])) throw bad(BROKEN); const o = new Blob([b], { type: r[2] }); let m; try { m = await createImageBitmap(o); } catch { throw bad(BROKEN); } const ok = m.width <= LARGEST && m.height <= LARGEST; m.close(); if (!ok) throw bad(BROKEN); return o; };
  const people = [], ids = new Set(); for (const p of J.people) {
    if (!p || typeof p !== 'object' || !/^my-[a-z0-9]{4,40}$/.test(p.id) || ids.has(p.id)) throw bad(BROKEN); ids.add(p.id); if (!stances.includes(p.stance)) throw bad('Somebody in this file was made with another version of the body, which this Photohuman cannot open.');
    const eyes = p.eyes; if (!Array.isArray(eyes) || eyes.length !== 2 || !eyes.every(e => Array.isArray(e) && e.length === 4 && e.every(x => Number.isFinite(x) && Math.abs(x) < 10))) throw bad(BROKEN); const made = new Date(p.made), name = String(p.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Person';
    people.push({ id: p.id, name, made: (isNaN(made) ? new Date() : made).toISOString(), stance: p.stance, quality: Number.isFinite(p.quality) ? p.quality : undefined, notes: (Array.isArray(p.notes) ? p.notes : []).filter(x => typeof x === 'string').slice(0, 20).map(x => x.slice(0, 300)), params: clean(p.params), ...(p.first ? { first: clean(p.first) } : {}), base: floats(p.base, nBody * 3), joints: floats(p.joints, 48), eyes, albedo: await image(p.albedo), relief: await image(p.relief), thumb: p.thumb ? await image(p.thumb) : null });
  }
  const saved = new Date(J.saved); return { people, state: J.state && typeof J.state === 'object' ? J.state : null, saved: isNaN(saved) ? null : saved };
}
