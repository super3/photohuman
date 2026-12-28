// Angles are offsets in head coordinates. Times are fractions of the
// performance, so retiming or switching to a new clip preserves the beats.
export const lookDefaults = { gazeKeys: [], lookX: 0, lookY: 0, gazeEase: 'Glance' }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const rad = Math.PI / 180
const fraction = (t, duration) => clamp(t / Math.max(1e-5, duration), 0, 1)
export function keyAt(keys, t, duration) {
  return keys.findIndex((p) => Math.abs(p.t - fraction(t, duration)) * duration < 0.0084)
}

export function withKey(keys, time, duration, x, y) {
  const i = keyAt(keys, time, duration)
  const key = { t: i < 0 ? fraction(time, duration) : keys[i].t, x, y }
  return keys
    .filter((_, k) => k !== i)
    .concat(key)
    .sort((a, b) => a.t - b.t)
}

export function lookAtTime(s, time, duration) {
  const keys = s.gazeKeys
  if (!keys?.length) return [s.lookX || 0, s.lookY || 0]
  const t = fraction(time, duration)
  const i = keys.findIndex((p) => p.t >= t)
  if (i <= 0) {
    const p = keys[i === 0 ? 0 : keys.length - 1]
    return [p.x, p.y]
  }
  const a = keys[i - 1],
    b = keys[i]
  const gap = (b.t - a.t) * duration
  // A short fixation followed by a saccade. The target arrives exactly
  // on the key. Glide uses the entire interval for tracking a moving point.
  const seconds =
    s.gazeEase === 'Glide' ? gap : Math.min(gap, 0.067 + 0.0027 * Math.hypot(a.x - b.x, a.y - b.y))
  const u = clamp(1 - ((b.t - t) * duration) / Math.max(0.000001, seconds), 0, 1)
  const w = u * u * u * (10 + u * (6 * u - 15))
  return [a.x + (b.x - a.x) * w, a.y + (b.y - a.y) * w]
}

export function applyLook(s, time, duration, motion) {
  if (!s.gazeKeys?.length && !s.lookX && !s.lookY) return
  const [x, y] = lookAtTime(s, time, duration)
  motion.lookX = x
  motion.lookY = y
}

// Rotate the combined gaze (performance plus photo or camera tracking)
// in the local eye frame. Keep the forward component real and positive.
export function eyeVector(out, x, y, motion, studio) {
  const high = studio ? 0.4 : 0.3
  x = clamp(x, -0.55, 0.55)
  y = clamp(y, -0.3, high)
  if (!motion.lookX && !motion.lookY) return out.set(x, y)
  const elevation = clamp(Math.asin(y) + (motion.lookY || 0) * rad, -0.396, 0.415)
  const azimuth = clamp(
    Math.atan2(x, Math.sqrt(1 - x * x - y * y)) + (motion.lookX || 0) * rad,
    -0.64,
    0.64,
  )
  return out.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation))
}
