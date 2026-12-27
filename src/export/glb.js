// A small writer for binary glTF 2.0 files.
const TYPE = { 1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4' }, CODE = new Map([[Int8Array, 5120], [Uint8Array, 5121], [Int16Array, 5122], [Uint16Array, 5123], [Uint32Array, 5125], [Float32Array, 5126]]);
export class Glb {
  constructor(generator) { this.json = { asset: { version: '2.0', generator }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] }; this.parts = []; this.size = 0; }
  push(list, o) { return (this.json[list] ||= []).push(o) - 1; }
  /** Appends bytes on a 4-byte boundary; returns the number of the buffer view. */
  view(data, more = {}) {
    const b = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength), at = this.size; this.parts.push(b); this.size += b.length; const pad = -this.size & 3; if (pad) { this.parts.push(new Uint8Array(pad)); this.size += pad; }
    return this.push('bufferViews', { buffer: 0, byteOffset: at, byteLength: b.length, ...more });
  }
  accessor(data, n, { normalized, bounds, target } = {}) {
    const o = { bufferView: this.view(data, target ? { target } : {}), componentType: CODE.get(data.constructor), count: data.length / n, type: TYPE[n], ...(normalized ? { normalized } : {}) }; if (bounds) Object.assign(o, range(data, n)); return this.push('accessors', o);
  }
  /** Moves of a few vertices: indices (ascending) and three numbers for each; all others stay. */
  sparse(count, index, move) {
    if (!index.length) { index = new Uint32Array([0]); move = new Float32Array(3); } const { min, max } = range(move, 3);
    return this.push('accessors', { componentType: 5126, count, type: 'VEC3', min: min.map(x => Math.min(0, x)), max: max.map(x => Math.max(0, x)), sparse: { count: index.length, indices: { bufferView: this.view(index), componentType: 5125 }, values: { bufferView: this.view(move) } } });
  }
  texture(bytes, mimeType, name) { return this.push('textures', { sampler: 0, source: this.push('images', { bufferView: this.view(bytes), mimeType, name }) }); }
  blob() {
    const J = this.json; J.buffers[0].byteLength = this.size; for (const k of Object.keys(J)) if (Array.isArray(J[k]) && !J[k].length) delete J[k]; let t = new TextEncoder().encode(JSON.stringify(J)); const pad = -t.length & 3; if (pad) { const q = new Uint8Array(t.length + pad).fill(32); q.set(t); t = q; }
    const chunk = (n, kind) => new Uint32Array([n, kind]); return new Blob([new Uint32Array([0x46546c67, 2, 28 + t.length + this.size]), chunk(t.length, 0x4e4f534a), t, chunk(this.size, 0x004e4942), ...this.parts], { type: 'model/gltf-binary' });
  }
}
function range(d, n) { const min = Array(n).fill(Infinity), max = Array(n).fill(-Infinity); for (let i = 0; i < d.length; i++) { const k = i % n; if (d[i] < min[k]) min[k] = d[i]; if (d[i] > max[k]) max[k] = d[i]; } return { min, max }; }
