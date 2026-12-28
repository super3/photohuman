// Adapt the moving triangle test to the lower jaw and measured outline.
// A moving GNM triangle can tilt, rotate within its plane and change
// area. The attached strand must keep its shape, tangent and signed width.
import assert from 'node:assert/strict'
import { BufferGeometry, Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { groom } = await import(pathToFileURL(resolve(process.argv[2] || 'src', 'groom.js')).href)
const p = [-10, -131, 90, 11, -131, 90, -10, -137, 76]
const surface = new BufferGeometry()
surface.setAttribute('rest', new Float32BufferAttribute(p, 3))
surface.setAttribute('position', new Float32BufferAttribute(p, 3))
surface.setAttribute(
  'normal',
  new Float32BufferAttribute([0, -0.8, 0.6, 0, -0.8, 0.6, 0, -0.8, 0.6], 3),
)
surface.setAttribute('silverRoot', new Float32BufferAttribute([0.62, 0.75, 0.85], 1))
surface.setIndex([0, 1, 2])
const move = new Vector3(7, -1, 3)
const pose = new Quaternion().setFromAxisAngle(new Vector3(0.48, -0.55, 0.91).normalize(), 0.392)
const transform = (scaleX = 1, scaleY = 1) => {
  const base = new Vector3().fromArray(p)
  for (let i = 0; i < 3; i++) {
    const a = new Vector3().fromArray(p, i * 3).sub(base)
    a.x *= scaleX
    a.y *= scaleY
    // The second rest edge runs through both Y and Z. Keep its orientation fixed.
    a.z *= scaleY
    a.add(base)
      .applyQuaternion(pose)
      .add(move)
      .toArray(surface.attributes.position.array, 3 * i)
  }
}
for (const compact of [true, false]) {
  const outline = Array.from({ length: 7 }, (_, j) => ({
    x: 4 * (j - 3),
    depth: 135 - Math.abs(j - 3),
    confidence: 0.82,
    detail: 0.77,
  }))
  const empty = groom(surface, true, compact, true)
  assert.equal(empty.attributes.position.count, 0, 'No silver boundary to support undergrowth')
  empty.dispose()
  const g = groom(surface, true, compact, true, null, outline)
  const repeat = groom(surface, true, compact, true, null, outline)
  assert.deepEqual(g.attributes.position.array, repeat.attributes.position.array)
  repeat.dispose()
  const a = g.attributes
  const stride = compact ? 12 : 16
  const original = [a.position, a.normal, a.sweep].map((v) => v.array.slice())
  assert.ok(a.position.count > 100)
  let angle = 0,
    offset = 0,
    segment = 0
  for (const scaling of [
    [1, 1],
    [1.21, 0.82],
  ]) {
    transform(...scaling)
    g.follow()
    if (compact) {
      const attrs = [a.position, a.normal, a.sweep]
      const posed = attrs.map((v) => v.array.slice())
      surface.attributes.position.array.set(p)
      g.follow()
      transform(...scaling)
      g.follow(true)
      g.preview(true)
      const { start, count } = g.drawRange
      assert.ok(start > 0 && count > 0 && count < start)
      for (let j = start; j < start + count; j++) {
        const i = g.index.array[j]
        for (const [id, v] of attrs.entries()) {
          for (let k = 0; k < v.itemSize; k++) {
            const l = i * v.itemSize + k
            assert.equal(v.array[l], posed[id][l])
          }
        }
      }
      // Restore every curve on pause, including those missing from the
      // draw range, even when the animation clock didn't advance.
      g.preview(false)
      for (const [id, v] of attrs.entries()) assert.deepEqual(v.array, posed[id])
    }
    for (let i = 0; i < a.position.count; i++) {
      const j = i - (i % stride)
      for (const [which, v] of [a.position, a.normal, a.sweep].entries()) {
        const x = new Vector3().fromArray(original[which], v.itemSize * i)
        const actual = new Vector3().fromBufferAttribute(v, i)
        if (which === 0) {
          if (scaling[0] === 1)
            offset = Math.max(offset, actual.distanceTo(x.clone().applyQuaternion(pose).add(move)))
          actual.sub(new Vector3().fromBufferAttribute(v, j))
          x.sub(new Vector3().fromArray(original[0], 3 * j))
          segment = Math.max(segment, actual.distanceTo(x.applyQuaternion(pose)))
        } else {
          angle = Math.max(angle, actual.distanceTo(x.applyQuaternion(pose)))
        }
      }
      assert.equal(a.sweep.getW(i), original[2][4 * i + 3])
    }
  }
  console.log(compact ? 'Compact' : 'Full', a.position.count / stride, 'guides, max errors', {
    offset,
    segment,
    angle,
  })
  if (!process.argv.includes('--measure')) {
    assert.ok(offset < 0.00004 && segment < 0.00004 && angle < 0.00001)
  }
  // A zero-area triangle must not introduce NaNs or corrupt the next pose.
  transform(0, 0)
  g.follow()
  for (const v of [a.position, a.normal, a.sweep]) assert.ok(v.array.every(Number.isFinite))
  surface.attributes.position.array.set(p)
  g.follow()
  for (const [i, v] of [a.position, a.normal, a.sweep].entries())
    assert.deepEqual(v.array, original[i])
  g.dispose()
}
surface.dispose()

// Both strands bend by 0.7 mm. The shorter under-chin strand uses a
// coarser playback tolerance. Reverse-order drawing must not exchange
// the two error bounds or reorder the transparent curves.
{
  const { strandPreview } = await import(
    pathToFileURL(resolve(process.argv[2] || 'src', 'strandPreview.js')).href
  )
  const g = new BufferGeometry()
  const strand = [0, 0, 0, 0, 0, 0, 1, 0.7, 0, 1, 0.7, 0, 2, 0, 0, 2, 0, 0]
  const indices = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]
  const all = [...indices.map((i) => i + 6), ...indices]
  const visible = () =>
    Array.from(g.index.array.slice(g.drawRange.start, g.drawRange.start + g.drawRange.count))
  strandPreview(g, [...strand, ...strand], all.slice(), 2, 1, (i) => (i >= 6 ? 0.98 : 0.51))
  g.preview(true)
  assert.deepEqual(visible(), [6, 7, 10, 7, 11, 10, ...indices])
  g.preview(false)
  assert.deepEqual(visible(), all)
  g.dispose()
}
