import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { reviewPlan, reviewFrame } = await import(
  pathToFileURL(resolve(process.argv[2] || 'src', 'reviewPlan.js')).href
)
for (const [fps, seconds, total] of [
  [24, 656 / 24, 656],
  [30, 9.5, 285],
  [24, 10, 240],
  [24, 1.04, 25],
  [24, 0.021, 1],
]) {
  for (const span of [1, 2, 4])
    for (const bytes of [54 * 1024 ** 2, 112 * 1024 ** 2])
      for (const [width, height] of [
        [640, 480],
        [864, 486],
        [390, 890],
        [3600, 490],
        [4096, 2160],
        [600, 2800],
      ]) {
        const plan = reviewPlan({ seconds, fps, start: seconds - 0.01, span, width, height, bytes })
        assert.equal(plan.total, total)
        assert.equal(plan.first + plan.count, total)
        assert.equal(plan.count, Math.min(total, span * fps))
        assert.ok(plan.first >= 0 && plan.w <= 1280 && plan.h <= 1080 && plan.w > 0 && plan.h > 0)
        assert.ok(plan.count * plan.w * plan.h * 4 <= bytes)
        assert.ok(Math.abs(plan.w * height - plan.h * width) < Math.max(height, width))
        assert.equal(reviewFrame(plan, 0, 0, 1), 0)
        assert.equal(reviewFrame(plan, (1000 * plan.count) / fps, 0, 1), 0)
        for (const rate of [1, 0.5, 0.25])
          for (let i = 0; i < plan.count; i++) {
            const anchor = plan.count - 1
            assert.equal(
              reviewFrame(plan, ((i + 0.1) * 1000) / fps / rate, anchor, rate),
              (anchor + i) % plan.count,
            )
          }
      }
}
const studio = reviewPlan({
  seconds: 656 / 24,
  fps: 24,
  start: 560 / 24,
  span: 2,
  width: 640,
  height: 480,
  bytes: 112 * 1024 ** 2,
})
assert.deepEqual(studio, { first: 560, count: 48, total: 656, fps: 24, w: 640, h: 480 })
const windowScene = reviewPlan({
  seconds: 9.5,
  fps: 30,
  start: 7.7,
  span: 2,
  width: 864,
  height: 486,
  bytes: 112 * 1024 ** 2,
})
assert.deepEqual(windowScene, { first: 225, count: 60, total: 285, fps: 30, w: 864, h: 486 })
console.log('Review loop frame indices, bounds, memory limit, timing and fractional speeds passed')
