// Test performance transfer independently of the browser's shading and tracker.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = pathToFileURL(resolve(process.argv[2] || 'src')).href
const { evaluate } = await import(root + '/motion.js')
const { takeSetup, studySetup } = await import(root + '/studies.js')
const take = { ...takeSetup().settings, actor: 'photo' }
const windowShot = { ...studySetup(true).settings, actor: 'photo' }
const sample = (k, s = take, demo = false) => evaluate(s, k / (demo ? 30 : 24), demo)[0]
const natural = sample(47)
assert(natural.lip_corner_depressor_l > 0.2)
assert.equal(natural.lip_corner_depressor_l, natural.lip_corner_depressor_r)
const broad = sample(96)
assert(broad.lip_corner_puller_l > 0.82)
assert(!broad.lip_corner_depressor_l)
for (const [k, s, demo] of [
  [47, take, false],
  [587.5, take, false],
  [231, windowShot, true],
  [250, windowShot, true],
]) {
  const w = sample(k, s, demo)
  const name = 'lip_corner_depressor_l'
  const manual = sample(k, { ...s, channels: { [name]: 15 } }, demo)
  assert(Math.abs(manual[name] - (w[name] || 0) - 0.15) < 1e-8)
  const other = { ...manual }
  if (name in w) other[name] = w[name]
  else delete other[name]
  assert.deepEqual(other, w)
  assert.deepEqual(sample(k, s, demo), w)
}
const off = sample(250, windowShot, false)
const soft = sample(250, windowShot, true)
assert(soft.lip_corner_puller_l < off.lip_corner_puller_l)
const smile = sample(250, { ...windowShot, expression: 'Happy' }, true)
assert(smile.lip_corner_puller_l > soft.lip_corner_puller_l)
assert(!smile.lip_corner_depressor_l)
console.log('Resting corners, broad smile, independent manual control and seek order passed')
