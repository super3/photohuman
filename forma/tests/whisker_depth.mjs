// Direction, area integration and continuity of baked fiber attenuation.
import { strict as assert } from 'node:assert'
import { Float32BufferAttribute } from 'three'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const { whiskerDepth } = await import(pathToFileURL(resolve(process.argv[2] || 'src', 'groom.js')).href)

function slab(side, axis, thickness = 1, compact = false, offset = 0) {
  const p = [], w = []
  for (let k = 0; k <= thickness * 12; k++) {
    for (const d of [-1, 0, 1]) {
      const at = [0, -120, 90]
      at[(axis + 1) % 3] += d
      if (k) at[axis] += 6 * side + offset
      for (const j of [-1, 1]) {
        p.push(...at)
        w.push(0, 0, 0, k ? j * .18 * (compact ? .74 * 1.56 / 1.51 : 1) : 0)
      }
    }
  }
  const position = new Float32BufferAttribute([0,-120,90, 0,-120,90, 0,60,90],3)
  const normal = new Float32BufferAttribute(new Float32Array(9),3)
  normal.setComponent(0,axis,side)
  normal.setComponent(1,axis,-side)
  normal.setComponent(2,axis,side)
  const x = whiskerDepth(p, w, 2, compact, {position, normal})
  assert.equal(x.cast.length,3)
  assert.equal(x.cast[1],0)
  assert.equal(x.cast[2],0)
  assert.equal(Math.round(255*x.cast[0]),(side>0?x.plus:x.minus)[6+axis])
  for (const f of [x.plus, x.minus]) {
    assert.equal(p.length, f.length)
    for (let k = 0; k < p.length; k += 6) {
      for (let d = 0; d < 3; d++) assert.equal(f[k + d], f[k + d + 3])
    }
  }
  return [x.plus[6 + axis], x.minus[6 + axis]]
}
for (let axis = 0; axis < 3; axis++) {
  const s = slab(1, axis)
  assert(s[0] > 30 && s[1] === 0)
  assert.deepEqual(s, slab(-1, axis).reverse())
  assert.deepEqual(s, slab(1, axis, 1, true))
  assert.deepEqual([0, 0], slab(1, axis, 0))
  assert(slab(1, axis, 3)[0] > s[0])
  assert(Math.abs(slab(1, axis, 1, false, .01)[0] - s[0]) <= 1)
}
console.log('Occlusion direction, empty volume, density, symmetry, ribbon agreement and preview passed')
