// Writes one .glb file (glTF 2.0): collects number arrays, pictures and nodes and puts them together at the end. Knows nothing about people.
const KIND = new Map([[Int8Array, 5120], [Uint8Array, 5121], [Int16Array, 5122], [Uint16Array, 5123], [Uint32Array, 5125], [Float32Array, 5126]]), TYPE = { 1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4' };
const pad = (n, k = 4) => (k - n % k) % k;

export class Glb {
  constructor() {
    this.parts = []; this.size = 0; this.zeros = 0; this.pending = [];
    this.json = { asset: { version: '2.0', generator: 'Photohuman' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], skins: [], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], accessors: [], bufferViews: [], buffers: [] };
  }
  add(list, o) { return this.json[list].push(o) - 1; }
  /** A stretch of the binary part; data is an array of numbers or a Blob. target: 34962 for vertices, 34963 for triangle lists. */
  view(data, target) {
    const n = data.byteLength ?? data.size, i = this.add('bufferViews', { buffer: 0, byteOffset: this.size, byteLength: n, ...(target ? { target } : {}) }); this.parts.push(data); this.size += n; const p = pad(n); if (p) { this.parts.push(new Uint8Array(p)); this.size += p; } return i;
  }
  /** width: numbers per element. bounds: writes min and max, which positions and times must have. */
  accessor(data, width, { target, normalized, bounds } = {}) {
    const o = { bufferView: this.view(data, target), componentType: KIND.get(data.constructor), count: data.length / width, type: TYPE[width] }; if (normalized) o.normalized = true; if (bounds) Object.assign(o, range(data, width)); return this.add('accessors', o);
  }
  /** count vectors of three that are zero except at the places in `at` (rising order). All of them share one block of zeros, because some programs cannot read an accessor without data of its own. */
  sparse(count, at, values, bounds) {
    this.zeros = Math.max(this.zeros, count); const o = { bufferView: -1, componentType: 5126, count, type: 'VEC3' }; if (at.length) { const I = at.constructor; o.sparse = { count: at.length, indices: { bufferView: this.view(at), componentType: KIND.get(I) }, values: { bufferView: this.view(values) } }; }
    if (bounds) { const r = at.length ? range(values, 3) : { min: [0, 0, 0], max: [0, 0, 0] }; o.min = r.min.map(v => at.length < count ? Math.min(0, v) : v); o.max = r.max.map(v => at.length < count ? Math.max(0, v) : v); } this.pending.push(o); return this.add('accessors', o);
  }
  /** A picture as a texture; data is a Blob of type image/jpeg or image/png. */
  texture(blob, name) { return this.add('textures', { sampler: 0, source: this.add('images', { bufferView: this.view(blob), mimeType: blob.type, name }), name }); }
  /** The finished file. */
  blob() {
    if (this.pending.length) { const z = this.view(new Float32Array(this.zeros * 3), 34962); this.json.bufferViews[z].byteStride = 12; for (const o of this.pending) o.bufferView = z; this.pending = []; }
    const J = { ...this.json, buffers: [{ byteLength: this.size }] }; for (const k in J) if (Array.isArray(J[k]) && !J[k].length) delete J[k]; if (!J.textures) delete J.samplers;
    const t = new TextEncoder().encode(JSON.stringify(J)), p = pad(t.length), head = new DataView(new ArrayBuffer(20)), bin = new DataView(new ArrayBuffer(8)), all = 28 + t.length + p + this.size; head.setUint32(0, 0x46546C67, true); head.setUint32(4, 2, true); head.setUint32(8, all, true); head.setUint32(12, t.length + p, true); head.setUint32(16, 0x4E4F534A, true); bin.setUint32(0, this.size, true); bin.setUint32(4, 0x004E4942, true);
    return new Blob([head, t, new Uint8Array(p).fill(32), bin, ...this.parts], { type: 'model/gltf-binary' });
  }
}
function range(d, w) { const min = Array(w).fill(Infinity), max = Array(w).fill(-Infinity); for (let i = 0; i < d.length; i++) { const k = i % w, v = d[i]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; } return { min, max }; }

let table;
function crc(...bytes) { table ||= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; }); let c = -1; for (const b of bytes) for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; }
/** A PNG that keeps the colour of see-through pixels, which a canvas would lose (it makes dark edges round hair). */
export async function png(width, height, rgba) {
  if (!globalThis.CompressionStream) return picture(width, height, rgba);   // older browsers
  const row = width * 4, raw = new Uint8Array((row + 1) * height); for (let y = 0; y < height; y++) { const o = y * (row + 1) + 1, s = y * row; raw[o - 1] = y ? 2 : 0; for (let x = 0; x < row; x++) raw[o + x] = y ? rgba[s + x] - rgba[s + x - row] : rgba[s + x]; }   // each row as the difference to the one above
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, width); v.setUint32(4, height); head[8] = 8; head[9] = 6;
  const chunk = (name, d) => { const n = new TextEncoder().encode(name), a = new DataView(new ArrayBuffer(4)), b = new DataView(new ArrayBuffer(4)); a.setUint32(0, d.length); b.setUint32(0, crc(n, d)); return [a, n, d, b]; };
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...chunk('IHDR', head), ...chunk('IDAT', z), ...chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
}
/** Pixels (top row first) as a JPEG or, without quality, a PNG through a canvas. paint(context, width): draws on top of them. */
export async function picture(width, height, rgba, quality, paint) {
  const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d', { willReadFrequently: !!paint }); g.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4), width, height), 0, 0); if (paint) await paint(g, width); const b = await new Promise(r => c.toBlob(r, quality ? 'image/jpeg' : 'image/png', quality)); c.width = c.height = 1; if (!b) throw new Error('picture'); return b;
}
