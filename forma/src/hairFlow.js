// Measure unoriented strand flow before the photo is projected onto the
// scalp. The doubled angle lets neighboring measurements agree even if
// the contrast changes sign across a strand. Units for the grid are mm.
import { MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils
export function fiberField({ mask, view, long }, pixels, w, h) {
  if (long || !view) return null
  return lineField({ mask, view, long }, pixels, w, h)
}

export function lineField({ mask, view, long }, pixels, w, h) {
  if (!view) return null
  const ppm = Math.min(w / (512 * view.dx), h / (512 * view.dy))
  if (!(ppm > (long ? 0.69 : 1.15))) return null
  const step = Math.max(5, Math.round(4.7 * ppm))
  const cols = Math.ceil(w / step),
    rows = Math.ceil(h / step)
  const field = new Float32Array(5 * cols * rows)
  const px = 4 * w
  for (let y = 1; y < h - 1; y++) {
    const row = Math.floor((y * 512) / h) << 9
    for (let x = 1; x < w - 1; x++) {
      if (mask[row + Math.floor((x * 512) / w)] < 238) continue
      const i = px * y + 4 * x + 1
      const dx = pixels[i + 4] - pixels[i - 4],
        dy = pixels[i + px] - pixels[i - px]
      const q = 5 * (Math.floor(y / step) * cols + Math.floor(x / step))
      // Principal direction of the fibers is perpendicular to the gradient.
      const weight = 1 / Math.sqrt(64 + dx * dx + dy * dy)
      field[q] += (dy * dy - dx * dx) * weight
      field[q + 1] -= 2 * dx * dy * weight
      field[q + 2] += (dx * dx + dy * dy) * weight
      field[q + 3] += pixels[i]
      field[q + 4]++
    }
  }
  let confidence = 0,
    mass = 0
  for (let i = 0; i < field.length; i += 5) {
    const n = field[i + 4]
    if (n < 0.48 * step * step || field[i + 2] < n * (long ? 1.25 : 5)) continue
    confidence += (Math.hypot(field[i], field[i + 1]) * n) / field[i + 2]
    mass += n
  }
  if (mass < step * step * 12) return null
  const alignment = confidence / mass
  const strength = smoothstep(ppm, 1.15, 2.7) * smoothstep(alignment, 0.32, 0.52)
  function guide(u, v) {
    const x = (u * w) / step - 0.5,
      y = (v * h) / step - 0.5
    let a = 0,
      b = 0,
      c = 0,
      l = 0,
      count = 0
    for (let j = Math.max(0, Math.floor(y) - 1); j <= Math.min(rows - 1, y + 2); j++)
      for (let i = Math.max(0, Math.floor(x) - 1); i <= Math.min(cols - 1, x + 2); i++) {
        const p = 5 * (j * cols + i)
        const w = Math.max(0, 1 - ((i - x) ** 2 + (j - y) ** 2) * 0.23) ** 2
        a += field[p] * w
        b += field[p + 1] * w
        c += field[p + 2] * w
        l += field[p + 3] * w
        count += field[p + 4] * w
      }
    const theta = 0.5 * Math.atan2(b, a)
    const coherence = Math.hypot(a, b) / Math.max(c, 1)
    const valid = smoothstep(count, 0.1 * step * step, 1.3 * step * step)
    return {
      x: Math.cos(theta) / w,
      y: Math.sin(theta) / h,
      weight: valid * smoothstep(coherence, 0.16, 0.48),
      tone: clamp(l / Math.max(1, count) / 255, 0, 1),
      valid,
    }
  }
  return { alignment, strength, guide }
}

// Lift one measured line from the source camera onto a tangent plane.
// At grazing angles the inverse projection is ill-conditioned. Let a
// scalp-following direction carry the guides around to the hidden side.
export function liftGuide(field, view, p, t, b) {
  const project = (d) => view.project(p.x + d.x, p.y + d.y, p.z + d.z)
  const [x, y] = view.project(p.x, p.y, p.z)
  const [tx, ty] = project(t),
    [bx, by] = project(b)
  const g = field.guide(x / 512, y / 512)
  const a = (tx - x) * g.y - (ty - y) * g.x
  const c = (bx - x) * g.y - (by - y) * g.x
  const det = (tx - x) * (by - y) - (ty - y) * (bx - x)
  const stable = smoothstep(Math.abs(det) * view.dx * view.dy, 0.04, 0.37)
  let theta = Math.atan2(-c, a)
  const side = smoothstep(Math.abs(p.x), 26, 71)
  const away = Math.sign(p.x) || 1
  const bias = 0.99 * (1 - side) + 0.32 * away * side
  if (Math.cos(theta - bias) < 0) theta += Math.PI
  return {
    angle: bias + Math.atan2(Math.sin(theta - bias), Math.cos(theta - bias)) * g.weight * stable,
    silver: 1 + g.valid * (smoothstep(g.tone, 0.097, 0.44) * 1.16 - 0.76),
  }
}

// Follow visible locks through the photo projection, preserving the native
// drape wherever the photo cannot supply a stable direction.
export function orientLocks(grid, along, field, cols, rows) {
  if (!field) return 0
  const size = cols * rows
  let amount = 0
  for (let k = cols; k < size - cols; k++) {
    const col = k % cols
    const i = 6 * k
    const front = smoothstep(grid[i + 5], 0.1, 0.48)
    const w = front * smoothstep(grid[i + 1], -185, -81)
    if (!w) continue
    const u = grid[i + 3],
      v = grid[i + 4]
    if (!(u > 0 && u < 1 && v > 0 && v < 1)) continue
    const g = field.guide(u, v)
    if (g.weight < 0.02) continue
    const x0 = i + 6 * (col === 0 ? cols - 1 : -1)
    const x1 = i + 6 * (col === cols - 1 ? 1 - cols : 1)
    const y0 = i - 6 * cols,
      y1 = i + 6 * cols
    const tx = grid[x1 + 3] - grid[x0 + 3],
      ty = grid[x1 + 4] - grid[x0 + 4]
    const bx = grid[y1 + 3] - grid[y0 + 3],
      by = grid[y1 + 4] - grid[y0 + 4]
    // Express the unsigned measured line in the visible derivatives of
    // the source UV chart. Reject near-singular and grazing projections.
    const det = tx * by - ty * bx
    const product = Math.hypot(tx, ty) * Math.hypot(bx, by)
    if (product < 1e-7) continue
    const confidence = smoothstep(Math.abs(det) / product, 0.17, 0.6)
    const a = g.x * by - g.y * bx,
      b = g.y * tx - g.x * ty
    const dx = a * (grid[x1] - grid[x0]) + b * (grid[y1] - grid[y0])
    const dy = a * (grid[x1 + 1] - grid[x0 + 1]) + b * (grid[y1 + 1] - grid[y0 + 1])
    const dz = a * (grid[x1 + 2] - grid[x0 + 2]) + b * (grid[y1 + 2] - grid[y0 + 2])
    const scale = Math.hypot(dx, dy, dz)
    if (!(scale > 1e-12)) continue
    const x = along[3 * k],
      y = along[3 * k + 1],
      z = along[3 * k + 2]
    const dot = (x * dx + y * dy + z * dz) / scale
    const mix = 0.87 * w * g.weight * confidence * smoothstep(Math.abs(dot), 0.12, 0.51)
    if (mix === 0) continue
    const f = (mix * Math.sign(dot)) / scale
    const ax = (1 - mix) * x + f * dx,
      ay = (1 - mix) * y + f * dy,
      az = (1 - mix) * z + f * dz
    const norm = 1 / Math.hypot(ax, ay, az)
    along[3 * k] = ax * norm
    along[3 * k + 1] = ay * norm
    along[3 * k + 2] = az * norm
    amount += mix
  }
  return amount
}
