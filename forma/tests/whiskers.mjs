// The thumbnail estimator has a separate confidence gate for silver. It
// must not infer gray stubble from flat gray pixels or warm bright pixels.
import assert from 'node:assert/strict'
import { whiskerPigment } from '../src/follicles.js'
import { groom } from '../src/groom.js'
import { BufferGeometry, Float32BufferAttribute } from 'three'

const size = 64
const pixels = new Uint8Array(size * size * 4).fill(68)
const rest = Float32Array.of(12, -88, 105, 2, -70, 111, 15, -107, 96, 44, -78, 90)
const anchors = Float32Array.from([1, 1, 1, 1].flatMap(() => [0.5, 0.5, 1, 0, 0, 0]))
const estimate = (silver, span = 92) =>
  whiskerPigment(rest, anchors, size, size, pixels, 0.4, 121, span, silver)
assert.equal(estimate(0.16), null)
assert.equal(estimate(0.7, 40), null)
assert.ok(estimate(0.7).field.every((v) => v === 0))
function lines(r, g, b) {
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x += 2) pixels.set([r, g, b, 255], (y * size + x) * 4)
}
lines(206, 145, 88)
assert.ok(estimate(0.7).field.every((v) => v === 0))
lines(164, 166, 161)
const p = estimate(0.7)
assert.ok(p.field[0] > 0.1 && p.field[0] < 0.2)
assert.equal(p.field[1], 0)
assert.equal(p.field[2], 0)
assert.ok(p.field[3] > 0.07 && p.field[3] < p.field[0])
assert.ok(estimate(0.29).field[0] < p.field[0])
assert.deepEqual(estimate(0.7, 400), estimate(0, 400))
anchors[2] = 0
assert.equal(estimate(0.7).field[0], 0)
anchors[3] = 0.5
anchors[4] = 0.5
anchors[5] = 1
assert.deepEqual(estimate(0.7), p)

const face = new BufferGeometry()
const corners = [10, -108, 92, 24, -107, 89, 20, -118, 75]
face.setAttribute('rest', new Float32BufferAttribute(corners, 3))
face.setAttribute('position', new Float32BufferAttribute(corners, 3))
face.setAttribute('normal', new Float32BufferAttribute(Array(3).fill([0, -0.6, 0.8]).flat(), 3))
face.setAttribute('silverRoot', new Float32BufferAttribute([1, 1, 1], 1))
face.setIndex([0, 1, 2])
for (const compact of [false, true]) {
  const hair = groom(face, true, compact, true)
  const a = hair.attributes.position,
    stride = compact ? 12 : 16
  const before = a.array.slice()
  const fall = []
  assert.ok(a.count > stride * 10)
  for (let i = 0; i < a.count; i += stride) fall.push(a.getY(i) - a.getY(i + stride - 1))
  const mean = fall.reduce((x, y) => x + y) / fall.length
  assert.ok(mean > 3 && mean < 11.5, 'mean tip drop ' + mean)
  for (let i = 0; i < 3; i++) face.attributes.position.setY(i, corners[i * 3 + 1] - 8)
  hair.follow()
  for (let i = 0; i < a.count; i++) assert.ok(Math.abs(a.getY(i) - before[3 * i + 1] + 8) < 0.00003)
  face.attributes.position.array.set(corners)
  hair.follow()
  assert.deepEqual(a.array, before)
  hair.dispose()
}
face.dispose()
console.log('Low resolution beard pigment, muted highlights, jaw motion and tip length passed')
