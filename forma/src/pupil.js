// The eight GLR rim landmarks per eye on the GNM v4 head. Their
// projections include the residual displacement of the measured iris.
const irisRims = [
  [13026, 13016, 13008, 12998, 12990, 12979, 13044, 13036],
  [12605, 12613, 12623, 12631, 12641, 12651, 12659, 12594],
]

const clipEye = (x) => Math.min(1, Math.max(0, x))
const middleEye = (values) => values.sort((u, v) => u - v)[values.length >> 1]

function apertureFromPhoto(rim, uv, rgba, w, h) {
  const xs = rim.map((i) => w * uv[i * 6] - 0.5),
    ys = rim.map((i) => h * uv[i * 6 + 1] - 0.5)
  const cx = xs.reduce((a, b) => a + b, 0) / 8,
    cy = ys.reduce((a, b) => a + b, 0) / 8
  const lens = xs.map((x, i) => Math.hypot(x - cx, ys[i] - cy))
  const r = lens.reduce((a, b) => a + b, 0) / 8
  if (!(
    r >= 6.6 &&
    Math.min(...lens) > 0.65 * r &&
    Math.max(...lens) < 1.4 * r &&
    cx > 1 + 1.35 * r &&
    cy > 1 + 1.35 * r &&
    cx < w - 2 - 1.35 * r &&
    cy < h - 2 - 1.35 * r
  ))
    return null

  // Work on a bounded patch. Red responds particularly well to the
  // brown fibers under the cornea. Keep green and blue iris support.
  const at = (i) => 0.54 * rgba[i] + 0.31 * rgba[i + 1] + 0.15 * rgba[i + 2]
  const sample = (u, v) => {
    const x = cx + u * r,
      y = cy + v * r
    const i = 4 * (Math.floor(x) + Math.floor(y) * w),
      sx = x % 1,
      sy = y % 1
    return (
      ((1 - sx) * at(i) + sx * at(i + 4)) * (1 - sy) +
      ((1 - sx) * at(i + 4 * w) + sx * at(i + 4 * w + 4)) * sy
    )
  }
  const rays = Array.from({ length: 16 }, (_, j) => [
    Math.cos((j * Math.PI) / 8),
    Math.sin((j * Math.PI) / 8),
  ])
  const profile = (x, y, a, b) => {
    const inside = [],
      outside = [],
      delta = []
    for (const [u, v] of rays) {
      const p = sample(x + u * a, y + v * a),
        q = sample(x + u * b, y + v * b)
      const outer = sample(x + u * 0.635, y + v * 0.635)
      inside.push(p)
      outside.push(q)
      delta.push(Math.min(q - p, outer - p + 4))
    }
    // Require a transition on both sides. A one-sided reflection
    // or an eyelash can score well in a single direction.
    const score = delta.slice(0, 8).map((p, i) => Math.min(p, delta[i + 8]))
    const strong = delta.filter((t) => t > 6).length
    return [
      middleEye(inside),
      middleEye(outside),
      middleEye(delta),
      middleEye(score),
      strong,
      outside.filter((t) => t > 112).length,
    ]
  }
  const peaks = Array(8).fill(null)
  // The center of the projected globe can be above the visible pupil.
  // Search for a common dark disc with a closed, outward-facing edge.
  for (let i = -4; i <= 4; i++)
    for (let j = -3; j <= 5; j++) {
      const x = i * 0.075,
        y = j * 0.075
      if (x * x + y * y > 0.17) continue
      for (let t = 0; t < 8; t++) {
        const radius = 0.135 + t * 0.045
        const width = Math.min(radius * 0.59, Math.max(0.068, 0.95 / r))
        const [low, high, delta, both, strong, glare] = profile(
          x,
          y,
          radius - width,
          radius + width,
        )
        if (strong < 9 || high < low + 5 || delta < 6 || both < 1) continue
        const quality =
          ((0.48 * Math.min(delta, 45) + 0.52 * Math.min(both, 40)) *
            clipEye((strong - 7) / 8) *
            clipEye((78 - low) / 44)) /
          (1 +
            0.52 * Math.max(0, glare - 2) +
            2.2 * (x * x + (y - 0.12) * (y - 0.12)) +
            2.1 * (radius - 0.24) * (radius - 0.24))
        if (!peaks[t] || quality > peaks[t].quality)
          peaks[t] = { x, y, radius, quality, low, high, strong }
      }
    }
  return peaks.map((p) => p && detail(p))
  function detail(best) {
    const { x, y } = best
    const band = rays.flatMap(([u, v]) =>
      [0.48, 0.63, 0.75].map((t) => sample(x + u * t, y + v * t)),
    )
    const value = middleEye(band)
    // A reflection concentrated in the upper half appears over
    // the iris. Infer its size, leaving its movement to the shader.
    let area = 0
    for (let a = -14; a <= 14; a++)
      for (let b = -13; b <= 9; b++) {
        const u = a / 16,
          v = b / 16
        if (u * u + v * v < 0.76) area += clipEye((sample(u + x, v + y) - value - 29) / 49)
      }
    // Refine the discrete search radius at half contrast. Use paired
    // opposite rays to cancel errors in the projected center.
    const threshold = best.low + 0.5 * (Math.min(best.high, value) - best.low)
    const edges = rays.map(([u, v]) => {
      const start = sample(x + u * 0.075, y + v * 0.075)
      if (start > threshold) return null
      let prev = start
      for (let i = 4; i <= 23; i++) {
        const s = sample(x + u * i * 0.025, y + v * i * 0.025)
        if (s > threshold) {
          const t = (i - 1 + (threshold - prev) / (s - prev)) * 0.025
          if (sample(x + u * (t + 0.062), y + v * (t + 0.062)) > value + 64) return null
          return t
        }
        prev = s
      }
      return null
    })
    const spans = []
    for (let i = 0; i < 8; i++)
      if (edges[i] && edges[i + 8]) spans.push((edges[i] + edges[i + 8]) * 0.5)
    const radius = spans.length >= 3 ? middleEye(spans) : best.radius
    const adjusted = Math.max(best.radius - 0.1, Math.min(best.radius + 0.1, radius))
    return { ...best, radius: adjusted, r, cx, cy, value, area: area / (Math.PI * 256) }
  }
}

export function pupilEstimate(uv, rgba, w, h) {
  const [left, right] = irisRims.map((rim) => apertureFromPhoto(rim, uv, rgba, w, h))
  let score = 0,
    eyes = [null, null]
  if (left && right)
    for (const l of left)
      for (const r of right) {
        if (!l || !r) continue
        const match =
          Math.sqrt(l.quality * r.quality) /
          (1 + 29 * (l.radius - r.radius) ** 2 + 0.66 * (l.y - r.y) ** 2)
        if (match > score) {
          score = match
          eyes = [l, r]
        }
      }
  const [a, b] = eyes
  if (!a || !b || Math.abs(a.radius - b.radius) > 0.116) return { eyes, signal: [0.43, 0, 0] }
  const confidence =
    clipEye((Math.min(a.quality, b.quality) - 2) / 8) *
    clipEye((Math.min(a.r, b.r) - 6.6) / 3.2) *
    clipEye((0.135 - Math.abs(a.radius - b.radius)) / 0.08)
  const size = Math.min(0.45, Math.max(0.16, 0.5 * (a.radius + b.radius)))
  const highlight = clipEye(Math.sqrt(a.area * b.area) * 5.4)
  return { eyes, signal: [size, confidence, highlight] }
}
