// Exercise the fitted lid boundaries on the same GNM geometry used in
// the browser. Omit the texture since only the posed vertices enter here.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const moduleAt = (file) =>
  import(pathToFileURL(resolve(process.argv[2] || 'src', file + '.js')).href)
const { createHead } = await moduleAt('gnm')
const { aperture } = await moduleAt('lashes')
const fit = JSON.parse(readFileSync('public/review-assets/demo.forma'))
for (const k of ['rest', 'source', 'projection']) {
  fit[k] = new Float32Array(Uint8Array.from(Buffer.from(fit[k], 'base64')).buffer)
}
const h = await createHead('nova', { ...fit, calibrate: true })
const raised = { upper_lid_raiser_l: 1, upper_lid_raiser_r: 1 }
function sample(follow, w = raised, source = 0, manual = 0) {
  h.animate({ source }, w, 7, 0.36, manual, follow)
  const rim = new Float32Array(132)
  aperture(h.skin, h.center, rim)
  assert.ok(rim.every(Number.isFinite))
  return rim
}
const rest = sample(0),
  open = sample(1)
for (const x of [64, 66]) {
  assert.ok(open[x] - rest[x] > 1)
  assert.ok(open[x] - h.center.y < 9.09)
  assert.ok(open[x] - open[x + 1] <= 14.42)
}
const wink = sample(1, { ...raised, eyes_closed_r: 1 })
assert.ok(wink[66] - wink[67] < 1.4)
assert.ok(wink[64] - wink[65] > 12)
assert.deepEqual(sample(1), open)
assert.deepEqual(sample(1, raised, 100), sample(0, raised, 100))
assert.ok(sample(0, raised, 0, 10)[64] > rest[64])
assert.deepEqual(sample(1), open)
console.log('Fitted lid travel, gaze offsets, restored poses and unilateral contact passed')

// Gaze elevation alone moves the fitted lids even with zero extra
// lid-raiser travel. Seeking from either side must give the same surface.
const world = h.skin.attributes.position.array
function shapeAt(y, source = 0, w = {}) {
  h.animate({ source }, w, 7, y, 0, 0)
  return world.slice()
}
const straight = shapeAt(0)
const high = shapeAt(0.22)
assert.ok(high.some((x, i) => i % 3 === 1 && x > straight[i] + 0.2))
assert.deepEqual(shapeAt(0), straight)
shapeAt(0.38)
assert.deepEqual(shapeAt(0.22), high)
assert.deepEqual(shapeAt(0.2, 100), shapeAt(0, 100))
const closed = { eyes_closed_l: 1, eyes_closed_r: 1 }
assert.deepEqual(shapeAt(0.22, 0, closed), shapeAt(0, 0, closed))
console.log('Vertical fixation, source restoration and gaze-only seek passed')
