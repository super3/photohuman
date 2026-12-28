import { forehead } from './profile.js'
// Expression relief in the unposed GNM coordinate frame. The atlas runs
// from x=-80 to 80 mm and y=-110 to 82 mm. A line has a round trough and
// raised banks. Only the slopes and approximate cavity depth go to the GPU.
export function foldTile(photo, skin) {
  const scale = 4,
    w = 160 * scale,
    h = 192 * scale
  const field = new Float32Array(w * h),
    rgba = new Uint8Array(4 * w * h)
  function line(a, b, radius, depth, path, vertical = false) {
    for (let i = Math.round(a * scale); i < Math.round(b * scale); i++) {
      const u = (i + 0.5) / scale,
        t = (u - a) / (b - a)
      const strength =
        depth *
        Math.sin(t * Math.PI) ** 0.62 *
        (0.87 + 0.12 * Math.sin(0.53 * u + depth * 80) + 0.06 * Math.sin(1.3 * u))
      const mid = path(u, t) + 0.09 * Math.sin(u * 0.76 + radius * 36) + 0.04 * Math.sin(u * 1.9)
      const sigma = radius * (0.86 + 0.16 * Math.sin(3.14 * t) + 0.06 * Math.sin(0.41 * u))
      for (let j = Math.floor(scale * (mid - 5 * sigma)); j <= scale * (mid + 5 * sigma); j++) {
        const d = ((j + 0.5) / scale - mid) / sigma
        const at = 80 * scale + (vertical ? j : i) + w * (110 * scale + (vertical ? i : j))
        field[at] += strength * (0.24 * Math.exp(-0.102 * d * d) - 1.24 * Math.exp(-0.64 * d * d))
      }
    }
  }
  // Transverse compression across the root of the nose.
  line(-12, 12, 1.17, 0.51, (x) => 5.7 - 0.017 * x * x + 0.52 * Math.cos(0.48 * x) - 0.11 * x)
  line(-8, 9, 0.58, 0.32, (x) => 3.2 - 0.019 * x * x + 0.38 * Math.sin(0.52 * x))
  // The lower frontalis folds divide around each eyebrow as it lifts.
  for (const sign of [-1, 1]) {
    const lineOfLift = (x) =>
      25.7 +
      1.95 * Math.sin((Math.abs(x) - 10) * 0.101) +
      0.62 * Math.cos(0.32 * x + 0.12) +
      0.35 * sign
    const span = (start, end, width, weight, offset) =>
      line(
        sign > 0 ? start : -end,
        sign > 0 ? end : -start,
        width,
        weight,
        (x) => lineOfLift(x) + offset + 0.41 * Math.sin(0.26 * x),
      )
    span(14, 51, 1.1, 0.24, 0.9)
    span(21, 46, 0.87, 0.16, 4.7)
    span(10, 20, 0.53, 0.14, -2.4)
  }
  // Use two traces above the brows to estimate how much crease
  // detail survives projection. A brow raised in the input already
  // carries a shadow, so add less depth in that case.
  const track = forehead(photo, skin)
  const contour = (x) => 32 - 0.004 * x * x
  const lower = track(contour)
  const response = lower.confidence
  const evidence = track((x) => 38 - 0.004 * x * x).confidence
  const relief =
    (0.468 + (1 - 0.468) * Math.min(1, 0.85 * response + 0.62 * evidence)) *
    (1 - 0.24 * Math.min(1, (photo.browLift || 0) / 6))
  const shift = (x) => lower.profile(x) - contour(x)
  // The left and right sides need not rise symmetrically. Limit how
  // much a single observed line can displace the nasal folds.
  const skew = Math.max(-1, Math.min(1, 0.32 * (shift(13) - shift(-13))))
  for (const sign of [-1, 1]) {
    const offset = sign * (0.46 - 0.25 * skew)
    const brow = (x) =>
      30.2 +
      offset +
      0.475 * shift(x) +
      3.26 * Math.sin((Math.abs(x) - 10) * 0.12) +
      0.58 * Math.cos(x * 0.48 + 0.61 * sign) +
      0.61 * Math.sin(0.15 * x - 0.71)
    line(sign === 1 ? -5 : -35, sign === 1 ? 36 : 5, 1.1, 0.217 * relief, brow)
  }

  function trace(a, b, radius, depth, prior) {
    const { profile, confidence: c } = track(prior)
    // Limit the depth and displacement suggested by a single dark streak.
    line(a, b, radius, depth * (0.44 + 0.18 * c), (x) => 0.61 * profile(x) + 0.39 * prior(x))
  }
  trace(
    -48,
    39,
    0.76,
    0.34,
    (x) => 37.5 - 0.0037 * x * x - 1.53 * Math.cos(0.11 * x) + 0.39 * Math.sin(0.23 * x),
  )
  trace(
    -52,
    50,
    0.95,
    0.45,
    (x) => 46.7 - 0.0045 * x * x - 0.78 * Math.sin(0.13 * x) + 0.33 * Math.cos(0.23 * x),
  )
  trace(
    -41,
    44,
    0.86,
    0.37,
    (x) => 55.7 - 0.0037 * x * x - 0.89 * Math.cos(0.081 * x) + 0.12 * Math.sin(0.36 * x),
  )
  trace(-32, 26, 0.62, 0.17, (x) => 63.1 - 0.0029 * x * x + 0.6 * Math.sin(0.1 * x))
  for (const sign of [-1, 1]) {
    line(
      4,
      27,
      1.56,
      0.383 * relief,
      (y, t) =>
        sign *
        (2.12 +
          4.31 * t ** 1.67 +
          0.68 * Math.sin(0.36 * y + sign) -
          0.71 * Math.sin(6.6 * t) +
          sign * (0.33 + 0.54 * skew)),
      true,
    )
    line(10, 25, 1.35, 0.132 * relief, (y, t) => sign * (8.1 + 5.2 * t * t), true)
    line(
      -72,
      -27,
      1.61,
      0.58,
      (y, t) => sign * (35.7 - 15.8 * t * t - 1.01 * Math.cos(t * 5)),
      true,
    )
    line(-61, -38, 0.91, 0.074, (y, t) => sign * (38.9 - 10.4 * t * t), true)
    line(-82, -67, 1.03, 0.25, (y, t) => sign * (31.8 - 8 * t * t), true)
  }
  for (const sign of [-1, 1]) {
    for (let j = -1; j < 3; j++) {
      const f = (x, t) => -1.2 - t * (3.1 + 6.9 * j) + 0.52 * Math.sin(6 * t + sign * 0.44)
      if (sign === 1) line(45, 64 - j, 0.51, 0.26, f)
      else line(-64 + j, -45, 0.51, 0.26, (x, t) => f(-x, 1 - t))
    }
    const valley = (x) => -13.9 + 0.022 * (x - 34) ** 2 + 0.14 * (x - 34)
    if (sign === 1) line(19, 52, 0.78, 0.39, valley)
    else line(-52, -19, 0.78, 0.39, (x) => valley(-x))
  }
  line(-21, 22, 1.39, 0.48, (x) => -84.9 - 0.004 * x * x + 0.3 * Math.sin(x * 0.21))
  for (let j = -7; j <= 7; j++) {
    const u = j * 2.6 + 0.56 * Math.sin(j * 17.33)
    line(
      -80.5 + 0.012 * u * u,
      -72,
      0.39,
      0.081,
      (y, t) => u * (1 - 0.09 * t) + 0.09 * Math.sin(y),
      true,
    )
    line(
      -68,
      -61 - 0.007 * u * u,
      0.35,
      0.075,
      (y, t) => u * (1 - 0.11 * t) + 0.09 * Math.cos(y),
      true,
    )
  }
  const byte = (x) => Math.max(0, Math.min(255, Math.round(x)))
  // Clamped samples beyond the chart must represent a flat normal,
  // including the jaw and the full area below it.
  for (let i = 0; i < field.length; i++) {
    if (i < w || i >= field.length - w || i % w === 0 || i % w === w - 1) {
      rgba.set([128, 128, 0, 255], 4 * i)
      continue
    }
    rgba[i * 4] = byte(128 + scale * 85 * (field[i + 1] - field[i - 1]))
    rgba[i * 4 + 1] = byte(128 + scale * 85 * (field[i + w] - field[i - w]))
    rgba[i * 4 + 2] = byte(-field[i] * 326)
    rgba[i * 4 + 3] = 255
  }
  return { w, h, rgba }
}
