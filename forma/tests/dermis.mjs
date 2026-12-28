import { faceShading } from '../src/dermis.js'
import assert from 'node:assert/strict'

// Layout is left and right temple, then left and right under the eyes.
function check({
  count = 10,
  visibility = 0.9,
  correction = 0,
  brightness = [50, 65, 74, 83],
  flip = 1,
  offset = 0,
  distract = false,
} = {}) {
  const rest = [],
    projection = [],
    pixels = [],
    light = []
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < count; i++) {
      const x = (j % 2 ? 1 : -1) * flip
      rest.push(...(j > 1 ? [36 * x, -13, 88] : [66 * x, 0, 50]))
      const k = i + count * j
      projection.push((k + 0.5) / (4 * count) + offset, 0.5, visibility, 0, 0, 0)
      const b = distract && i < 2 ? 255 : brightness[j]
      pixels.push(b, b, b, 255)
      light.push(correction, correction, correction)
    }
  }
  const before = structuredClone([rest, projection, pixels, light])
  const got = faceShading(
    rest,
    projection,
    pixels,
    count * 4,
    1,
    [100 / 255, 100 / 255, 100 / 255],
    light,
  )
  assert.deepEqual([rest, projection, pixels, light], before)
  return got.map((v) => +v.toFixed(5))
}
const none = [1, 1, 1, 1]
assert.deepEqual(check(), [0.5, 0.65, 0.74, 0.83])
assert.deepEqual(check({ flip: -1 }), [0.65, 0.5, 0.83, 0.74])
assert.deepEqual(check({ count: 9, distract: true }), check())
assert.deepEqual(
  check({ correction: 0.25, brightness: [61.6, 61.6, 61.6, 61.6] }),
  [0.5, 0.5, 0.5, 0.5],
)
assert.deepEqual(check({ count: 7 }), none)
assert.deepEqual(check({ visibility: 0 }), none)
assert.deepEqual(check({ offset: -1 }), none)
assert.deepEqual(check({ offset: 1 }), none)
assert.deepEqual(check({ brightness: [12, 255, 0, 120] }), none)
assert.deepEqual(faceShading([], [], [], 1, 1, [0, 0, 0], []), none)
console.log(
  'Regional shading, symmetry, outliers, source light correction and fallback values passed',
)
