// Validate the additional crop depth with a real fitted perspective camera.
// Check both sides, every transition in depth, and degenerate cameras.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { sourceView, deepenCrop } = await import(
  pathToFileURL(resolve(process.argv[2] || 'src', 'hairFit.js')).href
)
const fit = JSON.parse(readFileSync('public/review-assets/demo.forma'))
const view = sourceView(
  ...['rest', 'source', 'projection'].map(
    (k) => new Float32Array(Uint8Array.from(Buffer.from(fit[k], 'base64')).buffer),
  ),
)
assert.ok(view)
let count = 0,
  worst = 0,
  max = 0
for (const x of [-77, -57, -34, -20, 0, 20, 34, 57, 77])
  for (const y of [-20, 0, 17, 34, 55, 74, 91, 105, 111]) {
    let prior = -103
    for (let z = -102; z < 28; z += 0.5) {
      const g = new Float32Array([x, y, z, 0.375, 0.875, 0.5])
      const initial = g.slice()
      deepenCrop(g, 0, view, 0)
      assert.deepEqual(g, initial)
      deepenCrop(g, 0, view, 1)
      const [a, b] = view.project(x, y, z)
      const [u, v] = view.project(...g)
      worst = Math.max(worst, Math.hypot(a - u, b - v))
      max = Math.max(max, Math.hypot(g[0] - x, g[1] - y, g[2] - z))
      assert.deepEqual(g.slice(3), initial.slice(3))
      assert.ok(g[2] > prior + 0.2, 'a local fold in the added depth')
      prior = g[2]
      if (Math.abs(x) < 23 || y <= -4 || y >= 105 || z <= -100 || z >= 14)
        assert.deepEqual(g, initial)
      if (g[2] < z) count++
      else assert.deepEqual(g, initial)
    }
  }
assert.ok(worst < 0.0001 && max > 10 && max < 16.01 && count > 2000)
const grid = new Float32Array([4, 3, 2, 1, 0, 0, 67, 39, -40, 0.5, 0.25, 1])
const before = grid.slice()
for (const invalid of [
  null,
  {},
  { project: () => [0, 0, 0.05], move: () => assert.fail('behind camera') },
  {
    project: view.project,
    move: (g, i) => {
      g[i] = NaN
    },
  },
]) {
  deepenCrop(grid, 6, invalid, 1)
  assert.deepEqual(grid, before)
}
deepenCrop(
  grid,
  6,
  {
    project: view.project,
    move(g, i) {
      g[i] += 64
    },
  },
  1,
)
assert.deepEqual(grid.slice(0, 6), before.slice(0, 6))
assert.ok(Math.abs(Math.hypot(...grid.slice(6, 9).map((x, i) => x - before[6 + i])) - 16) < 0.001)
console.log(
  'Crop depth checked',
  count,
  'adjusted points, max projection error',
  worst.toFixed(6),
  'px, max displacement',
  max.toFixed(3),
  'mm',
)
