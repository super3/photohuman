import assert from 'node:assert/strict'
import { Vector2 } from 'three'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const load = (name) => import(pathToFileURL(resolve(process.argv[2] || 'src', name + '.js')))
const { eyeVector, lookAtTime, lookDefaults, withKey, applyLook, keyAt } = await load('look')
const { takeSetup } = await load('studies')
const { evaluate } = await load('motion')
const s = { ...lookDefaults }
const first = withKey([], 0, 10, -12, 6)
const two = withKey(first, 4, 10, 18, -8)
assert.deepEqual(first, [{ t: 0, x: -12, y: 6 }])
assert.equal(keyAt(two, 4.002, 10), 1)
assert.equal(keyAt(two, 4.12, 10), -1)
const replaced = withKey(two, 4.004, 10, 13, 4)
assert.equal(replaced.length, 2)
assert.equal(two[1].x, 18)
assert.equal(replaced[1].t, 0.4)
s.gazeKeys = two
assert.deepEqual(lookAtTime(s, 3.7, 10), [-12, 6])
assert.deepEqual(lookAtTime(s, 8, 20), [18, -8])
assert.deepEqual(lookAtTime(s, 9, 10), [18, -8])
assert.deepEqual(lookAtTime({ ...s, gazeEase: 'Glide' }, 2, 10), [3, -1])
const vec = new Vector2()
for (const ease of ['Glide', 'Glance']) {
  s.gazeEase = ease
  let last = -12
  for (let i = 0; i < 500; i++) {
    const m = {}
    applyLook(s, i / 100, 10, m)
    assert(m.lookX >= last - 1e-8 && m.lookX < 18.0001)
    last = m.lookX
  }
}
for (const x of [-0.7, -0.1, 0.3, 0.6]) {
  for (const y of [-0.8, -0.02, 0.2, 0.6]) {
    for (const lookY of [-21, 0, 21]) {
      for (const lookX of [-28, -1, 0, 28]) {
        eyeVector(vec, x, y, { lookX, lookY }, true)
        assert(vec.length() < 0.73)
        assert(vec.x >= -0.6 && vec.x <= 0.6 && vec.y >= -0.4 && vec.y <= 0.41)
      }
    }
  }
}
assert.deepEqual(eyeVector(vec, 0.23, 0.28, {}, false).toArray(), [0.23, 0.28])
const p = { ...takeSetup().settings, ...s, actor: 'photo' }
const poses = [0, 1, 3, 7, 10, 13, 18, 26].map((t) => evaluate(p, t))
for (let i = poses.length - 1; i >= 0; i--) {
  const t = [0, 1, 3, 7, 10, 13, 18, 26][i]
  assert.deepEqual(poses[i], evaluate(p, t))
  assert.equal(evaluate(p, t, true)[1].lookX, undefined)
}
console.log(
  'Gaze offsets, exact keys, curve bounds, retiming, history, eye rotation limits and reverse seeking passed',
)
