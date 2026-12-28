// The skin shader interpolates the same 1 mm aperture samples as the cornea.
// Compare the interpolant against the posed GNM inner lower margin on each side.
import assert from 'node:assert/strict'
import { aperture } from '../src/lashes.js'

export function checkLidDistance(loaded) {
  const samples = new Float32Array(33 * 4)
  let worst = 0
  const marks = []
  for (const pose of [
    {},
    { eyes_closed_l: 1 },
    { eyes_closed_r: 1 },
    { lid_tightener_l: 0.75, lid_tightener_r: 0.28 },
    { cheek_raiser_l: 1, cheek_raiser_r: 1 },
    {},
  ]) {
    loaded.animate({}, pose, 7)
    aperture(loaded.skin, loaded.center, samples)
    const p = loaded.skin.attributes.position
    marks.push([samples[65], samples[67]])
    for (const offset of [0, 6128]) {
      for (let id = 6102; id <= 6108; id++) {
        const x = p.getX(id + offset)
        assert.equal(x > 0, offset === 0)
        const along = Math.max(0, Math.min(31.999, Math.abs(x) - loaded.center.x + 16))
        const j = Math.floor(along)
        const k = j * 4 + (x > 0 ? 1 : 3)
        const y = samples[k] + (samples[k + 4] - samples[k]) * (along - j)
        const gap = y - p.getY(id + offset)
        worst = Math.max(worst, Math.abs(gap))
      }
    }
  }
  assert.deepEqual(marks[0], marks.at(-1))
  assert.ok(marks.some((m) => Math.abs(m[0] - m[1]) > 0.5))
  assert.ok(worst < 0.25, 'Lower lid error in mm ' + worst)
  console.log('Moving lower lid margin passed, maximum interpolation error', worst.toFixed(4), 'mm')
}
