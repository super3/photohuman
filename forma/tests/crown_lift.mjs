import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { raiseCrown } = await import(
  pathToFileURL(resolve(process.argv[2] || 'src', 'hairFit.js')).href
)

// A tilted projection with 0.5 mm per pixel in the image plane.
// Simulate a cap which falls 11 mm below the measured hair silhouette.
const profile = new Float32Array(512).fill(18)
const camera = {
  dy: 0.5,
  project(x, y, z) {
    return [256 + 2 * x, 40 + 2 * (108 - y), 1]
  },
  move(grid, k, du, dv, d) {
    grid[k] += du * d * 0.5
    grid[k + 1] -= dv * d * 0.48
    grid[k + 2] += dv * d * 0.14
  },
}
const original = new Float32Array(121 * 6)
for (let j = 0; j < 121; j++) original.set([(j - 60) * 0.5, 108, -5, j / 120, 0.62, 0.9], j * 6)
const at = 60 * 6
const run = (src = original, view = camera, top = profile, strength = 1) => {
  const grid = src.slice()
  raiseCrown(grid, view, top, strength)
  return grid
}
const moved = run()
const dy = moved[at + 1] - original[at + 1]
assert.ok(dy > 1 && dy < 3.2)
assert.ok(moved[at + 2] < original[at + 2])
for (let i = 0; i < moved.length; i += 6) {
  assert.deepEqual(moved.slice(i + 3, i + 6), original.slice(i + 3, i + 6))
  if (i) assert.ok(Math.abs(moved[i + 1] - moved[i - 5]) < 0.22)
}
assert.ok(Math.abs(run(original, camera, profile, 0.5)[at + 1] - 108 - 0.5 * dy) < 1e-5)
assert.deepEqual(run(original, camera, profile, 0), original)
assert.deepEqual(run(original, null), original)
assert.deepEqual(run(original, camera, null), original)
assert.deepEqual(run(original, { ...camera, project: () => [100, 100, -1] }), original)
for (const value of [0, 39, 41, Infinity, NaN]) {
  const top = profile.slice().fill(value)
  assert.deepEqual(run(original, camera, top), original)
}
const sparse = profile.slice().fill(Infinity)
sparse[256] = 18
assert.deepEqual(run(original, camera, sparse), original)
const roots = original.slice()
for (let j = 0; j < roots.length; j += 6) roots[j + 2] = 78
assert.deepEqual(run(roots), roots)
console.log('Photo crown deficit, projection, guide continuity and clipped photo boundaries passed')
