// Keep every selected strand's physical root and tip and remove interior
// nodes only while its chord remains within tolerance in rest millimeters.
// Both index ranges share the same material and animated vertex attributes.
export function strandPreview(
  g,
  points,
  indices,
  steps,
  fraction,
  tolerance,
  extra,
  sampled = indices.length,
) {
  const full = indices.length,
    stride = steps * 6
  // A fitted cut can leave no exposed strands. Keep an index buffer
  // even then, as the renderer also reads it for non-preview paths.
  if (!full || !stride || full % stride || !(fraction > 0 && fraction <= 1)) {
    g.setIndex(indices)
    return
  }
  // A silhouette pass can append a sparse set of essential strands.
  // Exclude this tail from thinning, but still simplify its chords.
  const candidates = sampled / stride
  const count = Math.floor(candidates * fraction)
  // A mixed groom may supply an error limit per strand, using
  // the root vertex so that draw-order shuffling has no effect.
  const varying = typeof tolerance === 'function'
  let threshold = varying ? 0 : tolerance * tolerance
  function chord(a, b) {
    if (b - a > 2) {
      let max = threshold,
        split = 0
      const s = a * 3,
        e = b * 3
      for (let m = a + 2; m < b; m += 2) {
        const f = (m - a) / (b - a)
        let err = 0
        for (let k = 0; k < 3; k++) {
          const delta = points[3 * m + k] - ((1 - f) * points[s + k] + f * points[e + k])
          err += delta * delta
        }
        if (err > max) {
          max = err
          split = m
        }
      }
      if (split) {
        chord(a, split)
        chord(split, b)
        return
      }
    }
    indices.push(a, a + 1, b, a + 1, b + 1, b)
  }
  const total = full / stride
  for (let i = 0; i < (extra || candidates < total ? total : count); i++) {
    const a = indices[i * stride]
    if (i >= count && i < candidates && !extra?.(a, (i - count) / (candidates - count))) continue
    if (varying) threshold = tolerance(a) ** 2
    chord(a, a + 2 * steps)
  }
  g.setIndex(indices)
  const fast = indices.length - full
  g.preview = (on) => g.setDrawRange(on ? full : 0, on ? fast : full)
  g.preview(false)
}
