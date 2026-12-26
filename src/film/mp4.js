// Writes an MP4 file with one video track (H.264 or VP9) and, if there is sound, one AAC track. The index comes first, so the film starts at once wherever it is uploaded.
const u8 = (...n) => Uint8Array.from(n), u16 = (...n) => Uint8Array.from(n.flatMap(x => [x >> 8 & 255, x & 255])), u32 = (...n) => { const b = new Uint8Array(4 * n.length), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint32(4 * i, x)); return b; }, text = t => new TextEncoder().encode(t), four = t => Uint8Array.from(t, c => c.charCodeAt(0));
const join = parts => { const L = parts.flat(3).filter(p => p?.length), o = new Uint8Array(L.reduce((n, p) => n + p.length, 0)); let k = 0; for (const p of L) { o.set(p, k); k += p.length; } return o; };
const box = (type, ...parts) => { const b = join(parts); return join([u32(b.length + 8), four(type), b]); }, full = (type, version, flags, ...parts) => box(type, u32(version * 2 ** 24 + flags), ...parts);
const T = 48000, UNIT = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30); // ticks a second for the whole film; the matrix that leaves the picture as it is
/** Numbers of the colour standards (H.273) for the names that WebCodecs uses. */
const COLOUR = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13, bt470bg: 5, rgb: 0 }, codes = c => [c?.primaries, c?.transfer, c?.matrix].map(n => COLOUR[n] ?? 1);
/** Equal neighbours as [how many, value] pairs. */
const runs = a => { const o = []; for (const v of a) { const l = o.at(-1); l && l[1] === v ? l[0]++ : o.push([1, v]); } return o; };

/** The box that holds a line of text about the film. */
const about = note => full('meta', 0, 0, full('hdlr', 0, 0, u32(0), four('mdirappl'), u32(0, 0), u8(0)), box('ilst', box('\xa9cmt', box('data', u32(1, 0), text(note)))));
/** Adds that line to an MP4 made by somebody else, at the very end, where it moves nothing. A file whose parts cannot be followed to the end stays as it is. */
export async function remark(blob, note) {
  if (!note) return blob; let k = 0; while (k < blob.size) { const v = new DataView(await blob.slice(k, k + 16).arrayBuffer()); if (v.byteLength < 8) return blob; let n = v.getUint32(0); if (n === 1 && v.byteLength === 16) n = v.getUint32(8) * 2 ** 32 + v.getUint32(12); if (n < 8) return blob; k += n; } return k === blob.size ? new Blob([blob, box('udta', about(note))], { type: blob.type }) : blob;
}

/** video: { w, h, fps, codec 'avc1.…' | 'vp09.…', config (avcC contents, H.264 only), colour (VideoColorSpace), frames: [{ data, key, n }] in decoding order, n = place in the film }
 *  sound: { frames, config, rate, priming, length } or null; note: a line of text about the file. Returns a Blob. */
export function mp4({ video: V, sound: A, note }) {
  const now = Math.floor(Date.now() / 1000) + 2082844800, count = V.frames.length, long = Math.round(count / V.fps * T), col = codes(V.colour), range = V.colour?.fullRange ? 1 : 0;
  // the samples lie in the file in turns of half a second, picture and sound, so a player need not jump
  const tracks = [{ L: V.frames.map(f => f.data), per: Math.round(V.fps / 2) }, A && { L: A.frames, per: Math.round(A.rate / 1024 / 2) }].filter(Boolean), order = []; for (let k = 0; tracks.some(t => k * t.per < t.L.length); k++) for (const t of tracks) { const L = t.L.slice(k * t.per, (k + 1) * t.per); if (L.length) order.push({ t, L, size: L.reduce((n, x) => n + x.length, 0) }); }
  const table = (t, start) => { let at = start; const off = []; for (const c of order) { if (c.t === t) off.push(at); at += c.size; } const rest = t.L.length % t.per, k = off.length; return [full('stsc', 0, 0, rest && k > 1 ? u32(2, 1, t.per, 1, k, rest, 1) : u32(1, 1, rest || t.per, 1)), full('stsz', 0, 0, u32(0, t.L.length, ...t.L.map(x => x.length))), full('stco', 0, 0, u32(k, ...off))]; };
  const track = (id, kind, name, scale, ticks, dur, head, entry, times, t, start, edit) => box('trak', full('tkhd', 0, 3, u32(now, now, id, 0, dur, 0, 0), u16(0, 0, kind === 'soun' ? 256 : 0, 0), UNIT, u32(...(kind === 'vide' ? [V.w * 65536, V.h * 65536] : [0, 0]))), edit, box('mdia', full('mdhd', 0, 0, u32(now, now, scale, ticks), u16(0x55c4, 0)), full('hdlr', 0, 0, u32(0), four(kind), u32(0, 0, 0), text(name), u8(0)), box('minf', head, box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), box('stbl', full('stsd', 0, 0, u32(1), entry), times, table(t, start)))));
  const keys = V.frames.map((f, i) => f.key ? i + 1 : 0).filter(Boolean), late = V.frames.map((f, i) => (f.n - i) * 1000), avc = V.codec.startsWith('avc1'), [profile, level, depth] = V.codec.split('.').slice(1).map(Number);
  const entryV = box(avc ? 'avc1' : 'vp09', u8(0, 0, 0, 0, 0, 0), u16(1, 0, 0, 0, 0, 0, 0, 0, 0, V.w, V.h), u32(72 << 16, 72 << 16, 0), u16(1), new Uint8Array(32), u16(24, 65535), avc ? box('avcC', V.config) : full('vpcC', 1, 0, u8(profile, level, depth << 4 | 1 << 1 | range, ...col, 0, 0)), box('colr', four('nclx'), u16(...col), u8(range << 7)), box('pasp', u32(1, 1)));
  const moov = start => box('moov', full('mvhd', 0, 0, u32(now, now, T, long, 65536), u16(256, 0), u32(0, 0), UNIT, u32(0, 0, 0, 0, 0, 0, 3)),
    track(1, 'vide', 'Picture', V.fps * 1000, count * 1000, long, full('vmhd', 0, 1, u16(0, 0, 0, 0)), entryV, [full('stts', 0, 0, u32(1, count, 1000)), late.some(Boolean) && full('ctts', 1, 0, (r => u32(r.length, ...r.flatMap(([n, v]) => [n, v >>> 0])))(runs(late))), keys.length < count && full('stss', 0, 0, u32(keys.length, ...keys))], tracks[0], start),
    A && track(2, 'soun', 'Sound', A.rate, A.frames.length * 1024, Math.round(A.length / A.rate * T), full('smhd', 0, 0, u32(0)), box('mp4a', u8(0, 0, 0, 0, 0, 0), u16(1, 0, 0, 0, 0, 1, 16, 0, 0, A.rate, 0), full('esds', 0, 0, u8(3, 23 + A.config.length, 0, 2, 0, 4, 15 + A.config.length, 0x40, 0x15, 0, 3, 0), u32(256000, 128000), u8(5, A.config.length), A.config, u8(6, 1, 2))), full('stts', 0, 0, u32(1, A.frames.length, 1024)), tracks[1], start, box('edts', full('elst', 0, 0, u32(1, Math.round(A.length / A.rate * T), A.priming, 65536)))),
    note && box('udta', about(note)));
  const head = box('ftyp', four('isom'), u32(512), four('isomiso2' + (avc ? 'avc1' : 'vp09') + 'mp41')), size = order.reduce((n, c) => n + c.size, 0), start = head.length + moov(0).length + 8;
  return new Blob([head, moov(start), u32(size + 8), four('mdat'), ...order.flatMap(c => c.L)], { type: 'video/mp4' });
}
