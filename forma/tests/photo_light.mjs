import assert from 'node:assert/strict'
import { inferLight, solveGains, irradianceMap } from '../src/photoLight.js'
const n = 48
const rest = new Float32Array(n * 3),
  uv = new Float32Array(n * 6)
for (let j = 0; j < n; j++) {
  const side = j % 2
  rest.set([side ? -31 : 31, j < 24 ? 35 : -23, 82], j * 3)
  uv.set([side ? 0.25 : 0.75, 0.5, 1, side ? 0.75 : 0.25, 0.5, 0], j * 6)
}
const infer = (a, b) => inferLight(rest, uv, [a, a, a, 255, b, b, b, 255], 2, 1, 0)
const f = infer(105, 105)
assert.equal(f.azimuth, 0)
const r = infer(54, 174),
  l = infer(174, 54)
assert.ok(r.azimuth > 50 && r.azimuth < 85)
assert.equal(r.azimuth, -l.azimuth)
assert.equal(l.key, r.key)
assert.ok(r.key > f.key && r.fill < f.fill)
assert.equal(infer(0, 0).azimuth, 0)
uv.fill(0)
assert.equal(infer(43, 192).azimuth, 0)
const tex = irradianceMap(),
  bytes = tex.image.data
const at = (x, y) => 4 * ((y + 25) * 37 + x + 18)
const cell = at(0, 0)
const sample = { x: 0, y: 0, source: [120, 80, 60], probe: [85, 80, 104] }
const noisy = { ...sample, source: [24, 240, 250] }
solveGains([sample, sample, sample, noisy], bytes)
assert.ok(bytes[cell] > 128 && bytes[cell + 1] === 128 && bytes[cell + 2] < 128)
assert.ok(bytes[cell] > bytes[at(2, 0)] && bytes[at(2, 0)] > 128)
assert.equal(bytes[at(6, 0)], 128)
const copy = bytes.slice()
solveGains([noisy, sample, sample, sample], bytes)
assert.deepEqual(bytes, copy)
solveGains([], bytes)
assert.ok(bytes.every((v) => v === 128))
tex.dispose()
console.log(
  'Key direction, mirrored strengths, invalid pixels, robust gain, spatial decay and empty data passed',
)
