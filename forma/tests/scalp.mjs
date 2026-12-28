// A spherical scalp gives a known radius even at the pole. Project the
// shell and matte through the same orthographic approximation in this test.
import assert from 'node:assert/strict'
import { upperScalp, shapeCrop, clearFringe } from '../src/hairFit.js'

const rest = []
for (let j = 0; j <= 36; j++)
  for (let i = 0; i < 180; i++) {
    const angle = (i * Math.PI) / 90,
      lat = (j * Math.PI) / 72
    rest.push(
      100 * Math.sin(angle) * Math.cos(lat),
      15 + 100 * Math.sin(lat),
      -3 + 100 * Math.cos(angle) * Math.cos(lat),
    )
  }
const scalp = upperScalp(rest)
for (const z of [-0.6, -0.01, 0, 0.01, 0.65]) {
  const y = Math.sqrt(1 - z * z) * 115
  assert.ok(Math.abs(scalp(0, y, z * 115, 115) - 100) < 0.001)
}
assert.equal(upperScalp([])(0, 110, 0, 110), 0)
const view = { center: 256, dx: 0.5, dy: 0.5, project: (x, y) => [256 + 2 * x, 285 - 2 * y, 1] }
const matte = new Uint8Array(512 * 512)
const seed = new Float32Array([0, 118, -3, 0.5, 0.5, 0, 0, 15, 97, 0.5, 0.5, 1])
const raise = (mask, weight = 1, crop = 1, camera = view) => {
  const grid = seed.slice()
  shapeCrop(grid, mask, camera, rest, crop, weight, scalp)
  return grid
}
assert.deepEqual(raise(matte), seed)
matte.fill(255)
assert.deepEqual(raise(matte), seed)
matte.fill(0)
for (let y = 21; y <= 92; y++) matte.fill(245, y * 512 + 148, y * 512 + 354)
// Two points on the same sphere, 90 degrees apart. Only the one
// behind the ears should gain extra length. Texture coordinates and
// confidence are unchanged on the tightly fitted side and the back.
const rearFit = (mask, weight = 1, crop = 1) => {
  const grid = new Float32Array([0, 75, -83, 0.25, 0.375, 0.5, 80, 75, -3, 0.75, 0.375, 0.5])
  shapeCrop(grid, mask, view, rest, crop, weight, scalp)
  return grid
}
const restShell = rearFit(matte, 0)
const rear = rearFit(matte)
const radialLength = (g, k) => Math.hypot(g[k], g[k + 1] - 15, g[k + 2] + 3)
const extension = radialLength(rear, 0) - radialLength(rear, 6)
assert.ok(extension > 4 && extension < 9)
assert.ok(radialLength(rear, 0) < 115)
assert.deepEqual(rearFit(matte), rear)
assert.deepEqual(rearFit(matte, 1, 0), restShell)
for (const i of [3, 9]) assert.deepEqual(rear.slice(i, i + 3), restShell.slice(i, i + 3))
const shallow = matte.slice()
shallow.fill(0, 0, 512 * 47)
assert.ok(radialLength(rearFit(shallow), 0) < radialLength(rear, 0) - 3)
assert.deepEqual(rearFit(new Uint8Array(512 * 512).fill(255)), restShell)
assert.deepEqual(rearFit(new Uint8Array(512 * 512)), restShell)
const moved = raise(matte)
assert.ok(moved[1] > seed[1] + 1 && moved[1] < seed[1] + 9)
assert.deepEqual(moved.subarray(2), seed.subarray(2))
assert.deepEqual(raise(matte), moved)
assert.deepEqual(raise(matte, 0), seed)
assert.deepEqual(raise(matte, 1, 1, null), seed)
assert.deepEqual(raise(matte, 1, 1, { ...view, project: () => [1, 2, -1] }), seed)
matte.fill(0)
for (let y = 9; y < 25; y++) matte.fill(255, 512 * y + 253, 512 * y + 259)
assert.deepEqual(raise(matte), seed)
const roots = new Float32Array([
  0, 81, 85, 0.5, 0.5, 1, 0, 81, 85, 0.5, 0.5, 0, 0, 81, -91, 0.5, 0.5, 1,
])
const distance = (ar, i) => Math.hypot(ar[i], ar[i + 1] - 15, ar[i + 2] + 3)
const settled = roots.slice()
clearFringe(settled, scalp, 1, matte)
assert.ok(distance(settled, 0) < distance(roots, 0))
assert.ok(distance(settled, 0) >= 100)
assert.ok(distance(settled, 6) >= distance(roots, 6))
assert.deepEqual(settled.subarray(12), roots.subarray(12))
const untouched = roots.slice()
clearFringe(untouched, scalp, 0, matte)
assert.deepEqual(untouched, roots)
console.log('Upper scalp pole, crop bounds, missing inputs and root clearance passed')
