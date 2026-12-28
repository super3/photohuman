// Project a narrow strip of the GNM template back onto the input image.
// The source is the signed, band-limited log luminance from contourField.
// Sampling on the template keeps the fit attached to the animated surface.
export function forehead(photo, mesh) {
  const xyz = mesh.attributes.canonical.array,
    ix = mesh.index.array
  const uv = photo.projection,
    src = photo.contours
  const { width: w, height: h } = photo.image
  const cols = 97,
    rows = 95
  const band = new Float32Array(cols * rows)
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i],
      b = ix[i + 1],
      c = ix[i + 2]
    if (xyz[3 * a + 2] < 36 || xyz[3 * b + 2] < 36 || xyz[3 * c + 2] < 36) continue
    const x = xyz[3 * a],
      y = xyz[3 * a + 1]
    const bx = xyz[3 * b] - x,
      by = xyz[3 * b + 1] - y,
      cx = xyz[3 * c] - x,
      cy = xyz[3 * c + 1] - y
    const det = bx * cy - by * cx
    if (Math.abs(det) < 1e-5) continue
    const top = Math.min(rows - 1, Math.floor(2 * (y + Math.max(0, by, cy) - 24)))
    const right = Math.min(cols - 1, Math.floor(x + Math.max(0, bx, cx) + 48))
    const left = Math.max(0, Math.ceil(x + Math.min(0, bx, cx) + 48))
    for (let j = Math.max(0, Math.ceil(2 * (y + Math.min(0, by, cy) - 24))); j <= top; j++)
      for (let k = left; k <= right; k++) {
        const dx = k - 48 - x,
          dy = j * 0.5 + 24 - y
        const v = (cy * dx - cx * dy) / det,
          q = (bx * dy - by * dx) / det,
          u = 1 - v - q
        if (Math.min(u, v, q) < -0.0001) continue
        const project = (d) => u * uv[a * 6 + d] + v * uv[b * 6 + d] + q * uv[c * 6 + d]
        if (project(2) < 0.77) continue
        const au = project(0) * w - 0.5,
          av = project(1) * h - 0.5
        const l = Math.floor(au),
          m = Math.floor(av)
        if (l < 0 || m < 0 || l + 1 >= w || m + 1 >= h) continue
        const p = 4 * (m * w + l) + 2
        const lerp = (s) => src[s] + (au - l) * (src[s + 4] - src[s])
        band[k + j * cols] = 128 - ((1 - av + m) * lerp(p) + (av - m) * lerp(p + w * 4))
      }
  }
  // Prefer continuous shallow troughs over a sharp isolated dark pixel.
  const data = new Float32Array(band.length)
  for (let y = 5; y < rows - 5; y++)
    for (let x = 0; x < cols; x++) {
      const k = x + y * cols
      const high = band[k] - 0.5 * (band[k - 5 * cols] + band[k + 5 * cols])
      for (let j = Math.max(0, x - 3); j <= Math.min(cols - 1, x + 3); j++)
        data[j + y * cols] += (Math.min(23, Math.max(-4, high)) * (4 - Math.abs(j - x))) / 16
    }
  return function track(prior) {
    const path = new Float32Array(cols)
    const score = new Float32Array(data.length).fill(-1e6)
    const prev = new Int16Array(data.length)
    let last = 0
    for (let k = 0; k < cols; k++) {
      const ideal = prior(k - 48)
      let best = -Infinity
      for (let j = 5; j < rows - 5; j++) {
        const error = 24 + j * 0.5 - ideal
        if (Math.abs(error) > 5.5) continue
        const p = k + j * cols
        let value = 0
        if (k) {
          value = -Infinity
          for (let d = -2; d <= 2; d++) {
            const v = score[p - 1 + d * cols] - 0.94 * d * d
            if (v > value) {
              value = v
              prev[p] = j + d
            }
          }
        }
        score[p] = value + data[p] - 0.49 * error * error
        if (score[p] > best) {
          best = score[p]
          last = j
        }
      }
    }
    let support = 0
    for (let k = cols - 1; k >= 0; k--) {
      const p = k + last * cols
      path[k] = 24 + last * 0.5
      if (k >= 17 && k < 80) support += Math.max(0, data[p]) / 63
      last = prev[p]
    }
    const confidence = Math.max(0, Math.min(1, (support - 2.6) / 10))
    const profile = (x) => {
      let sum = 0
      for (let j = -3; j <= 3; j++) {
        const k = Math.max(0, Math.min(cols - 1.0001, x + 48 + j))
        const i = Math.floor(k)
        sum += ((4 - Math.abs(j)) * (path[i] + (k - i) * (path[i + 1] - path[i]))) / 16
      }
      return prior(x) + (sum - prior(x)) * Math.min(0.97, 0.25 + confidence)
    }
    return { confidence, profile }
  }
}
