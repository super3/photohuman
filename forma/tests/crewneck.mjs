import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (!globalThis.window) {
  globalThis.window = { FORMA_ASSETS: {} }
  for (const key of ['head-v4', 'nova', 'malik']) {
    const file = 'models/' + key + '.gnm'
    window.FORMA_ASSETS[file] = URL.createObjectURL(new Blob([readFileSync('public/' + file)]))
  }
}
const moduleAt = (name) =>
  import(pathToFileURL(resolve(process.argv[2] || 'src', name + '.js')).href)
const { createHead } = await moduleAt('gnm')
const { crewneck } = await moduleAt('mesh')
const { neckDrop, necklineShape } = await moduleAt('shoulders')
const { evaluate } = await moduleAt('motion')

const { radius, drop, arch, tilt } = necklineShape
assert.equal(neckDrop(0), drop)
assert.equal(neckDrop(radius), drop - arch + tilt)
assert.equal(neckDrop(-radius), drop - arch - tilt)
for (const actor of ['nova', 'malik']) {
  const model = await createHead(actor)
  model.animate({}, {}, 7)
  const g = crewneck(model.skin, actor === 'malik')
  const { uv, position, normal } = g.attributes
  for (const attr of [uv, position, normal]) assert.ok(attr.array.every(Number.isFinite))
  const stride = 161
  const lengths = []
  for (let i = 5 * stride + 1; i < 6 * stride; i++) {
    const ds = Math.hypot(
      ...['getX', 'getY', 'getZ'].map((k) => position[k](i) - position[k](i - 1)),
    )
    const du = uv.getX(i) - uv.getX(i - 1)
    assert.ok(ds > 0 && du > 0)
    lengths.push(ds / du)
  }
  assert.ok(Math.max(...lengths) / Math.min(...lengths) < 1.00025)
  for (let i = 0; i < uv.count; i += stride) {
    assert.equal(uv.getX(i), 0)
    assert.equal(uv.getX(i + stride - 1), 1)
    for (let j = 0; j < stride; j++) assert.equal(uv.getX(i + j), uv.getX(j))
    for (const attr of [normal, position])
      for (const axis of ['getX', 'getY', 'getZ'])
        assert.ok(Math.abs(attr[axis](i) - attr[axis](i + stride - 1)) < 1e-4)
  }
  const baked = uv.array.slice()
  const rest = position.array.slice()
  model.animate({}, { jaw_open: 0.7 }, 7)
  g.fit()
  assert.deepEqual(uv.array, baked)
  assert.deepEqual(position.array, rest)
  g.dispose()
}
const pose = {
  motion: 'Studio take',
  expression: 'Neutral',
  intensity: 70,
  blink: true,
  room: 'Window',
  squint: 0,
  jaw: 0,
  brows: 0,
}
const lift = (t, demo = false) => evaluate(pose, t, demo)[1].shoulderRise

// Check the shrug, its release and the later turn into the light.
assert.ok(lift(23.4) > 10 && lift(23.4) < 12)
assert.ok(lift(0) < -6 && lift(27) < -2)
const side = (t, demo = false) => evaluate(pose, t, demo)[1].shoulderLean
assert.ok(side(5.6) < -3 && side(20.9) > 4 && side(23.4) > 7)
for (const windowView of [false, true]) {
  const fps = windowView ? 30 : 24
  for (const component of [lift, side]) {
    const values = Array.from({ length: windowView ? 285 : 656 }, (_, k) =>
      component(k / fps, windowView),
    )
    for (let i = 1; i < values.length; i++) {
      assert.ok(Math.abs(values[i] - values[i - 1]) < 1.1)
      if (windowView) assert.ok(values[i] >= values[i - 1])
    }
  }
}
assert.ok(Math.abs(lift(0, true) + 6.72) < 1e-6)
assert.ok(Math.abs(lift(9, true) + 0.17) < 1e-6)
assert.ok(Math.abs(side(9, true) - 6.09) < 1e-6)
assert.equal(evaluate({ ...pose, motion: 'Still' }, 0)[1].shoulderLean, undefined)
assert.equal(evaluate({ ...pose, motion: 'Still' }, 0)[1].shoulderRise, undefined)
console.log('Crewneck fit, rib spacing, seam, shoulder lift and relaxed pose passed')
