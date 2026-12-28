// A review is indexed in source frames, independent of editor speed or wall time.
// Keep complete frames in a bounded buffer. Drop resolution for longer loops,
// never time samples. No encoder, network request or persistent storage is needed.
export function reviewPlan({ seconds, fps, start, span, width, height, bytes }) {
  const total = Math.max(1, Math.ceil(seconds * fps - 1e-7))
  const count = Math.min(total, Math.max(1, Math.round(span * fps)))
  const first = Math.min(total - count, Math.max(0, Math.round(start * fps)))
  const pixels = Math.min(540000, Math.floor(bytes / (4 * count)))
  const scale = Math.min(1, 1280 / width, 1080 / height, Math.sqrt(pixels / (width * height)))
  const w = Math.max(1, Math.floor(width * scale))
  const h = Math.max(1, Math.floor(height * scale))
  return { first, count, total, fps, w, h }
}
export function reviewFrame(plan, elapsed, anchor, rate) {
  return (anchor + Math.floor((Math.max(0, elapsed) * plan.fps * rate) / 1000)) % plan.count
}
