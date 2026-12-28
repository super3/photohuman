// A cylindrical chart across the top of the fitted long-hair volume.
// Each cell gives the distance from the skull axis to the visible shell.
// Angular coordinates are arc length in mm on a 90 mm cylinder.
const tilt = 0.56,
  c = Math.cos(tilt),
  s = Math.sin(tilt)
export function crownField(position) {
  const w = 165,
    h = 85
  const field = new Float32Array(w * h),
    weights = new Float32Array(w * h)
  for (let k = 0; k < position.count; k++) {
    const x = position.getX(k),
      t = position.getY(k) - 15,
      d = position.getZ(k)
    const y = c * t + s * d,
      z = c * d - s * t
    if (y < -27 || z < -102 || z > 78) continue
    const r = Math.hypot(x, y)
    if (r < 36) continue
    const u = 82 + 45 * Math.atan2(x, y),
      v = 50 + z * 0.5
    const xmin = Math.max(0, Math.ceil(u) - 5),
      xmax = Math.min(w - 1, Math.floor(u) + 5)
    for (let row = Math.max(0, Math.ceil(v) - 6); row <= Math.min(h - 1, v + 6); row++) {
      const b = ((row - v) / 6) ** 2
      for (let col = xmin; col <= xmax; col++) {
        const c = row * w + col,
          q = Math.max(0, 1 - b - ((col - u) / 5) ** 2) ** 2
        field[c] += q * r
        weights[c] += q
      }
    }
  }
  for (let i = 0; i < w * h; i++) field[i] = weights[i] > 0.0001 ? field[i] / weights[i] : 0
  // Only bridge short gaps between guide rings near the top pole.
  for (let pass = 0; pass < 4; pass++) {
    const input = field.slice()
    for (let i = w + 1; i < (h - 1) * w - 1; i++) {
      if (input[i] > 0 || i % w === 0 || i % w === w - 1) continue
      let total = 0,
        count = 0
      for (const j of [i - 1, i + 1, i - w, i + w])
        if (input[j] > 0) {
          total += input[j]
          count++
        }
      if (count) field[i] = total / count
    }
  }
  return (a, z) => {
    const u = 82 + a * 0.5,
      v = 50 + z * 0.5
    if (!Number.isFinite(u + v) || u < 0 || v < 0 || u >= w - 1 || v >= h - 1) return 0
    const p = Math.floor(v) * w + Math.floor(u),
      x = u % 1,
      y = v % 1
    if (Math.min(field[p], field[p + 1], field[p + w], field[p + w + 1]) < 35) return 0
    return (
      (1 - y) * ((1 - x) * field[p] + x * field[p + 1]) +
      y * ((1 - x) * field[p + w] + x * field[p + w + 1])
    )
  }
}

export function parting(position, part, compact, steps, random, buffers) {
  const radius = crownField(position)
  const { pos, sweep, shade, normals, indices, ao } = buffers
  const path = new Float32Array((steps + 1) * 4),
    original = path.slice()
  for (let lock = 0; lock < (compact ? 260 : 455); lock++) {
    const way = lock % 2 ? -1 : 1
    const front = 32 - 119 * random() ** 1.58
    const length = 78 + random() * 65
    const flow = 3.5 * Math.sin(0.13 * front) + 3 * Math.cos(0.22 * front) + random() * 2
    const lift = 2.1 + random() ** 2 * 6.4
    const pigment = 0.46 + random() ** 1.84 * 1.55
    for (let j = 0; j < 6; j++) {
      const first = pos.length / 3
      const offset = (random() - 0.5) * 2.2
      const z0 = front + offset
      const a0 = part * (0.74 + 0.002 * z0) + way * (0.5 + random() * 3.4)
      const loose = j === 5 && lock % 3 === 1
      const high = lift + random() * 2 - 1 + (loose ? 5.6 + Math.sin(lock * 12.2) * 3.6 : 0)
      const span = length * (0.92 + 0.16 * random())
      let ok = true
      for (let k = 0; k <= steps; k++) {
        const u = k / steps
        const a = a0 + way * span * u
        const z =
          z0 +
          flow * Math.sin(u * Math.PI) +
          (loose ? Math.sin(9.8 * u + lock) * 2.2 : 0) +
          u * (0.65 * offset - 8 + 7 * Math.sin(front * 0.066))
        const rest = radius(a, z)
        if (!rest) {
          ok = false
          break
        }
        const rise = Math.sin(Math.PI * u) ** 0.72
        const r =
          rest - 1.82 + rise * (high + 1.9 * Math.cos(2.8 * u)) + 0.28 * Math.sin(11 * u + z0)
        const theta = a / 90
        const y = Math.cos(theta) * r
        path.set([Math.sin(theta) * r, y * c - z * s + 15, y * s + z * c, theta], 4 * k)
      }
      if (!ok) continue
      // Filter out high-curvature kinks where the guides cross
      // sparse rings. Pin both endpoints to the original shell.
      original.set(path)
      for (let k = 1; k < steps; k++) {
        const t = 4 * k
        for (let a = t; a < t + 3; a++)
          path[a] = 0.46 * original[a] + 0.27 * (original[a - 4] + original[a + 4])
      }
      const width = (0.037 + 0.055 * random()) * (compact ? 1.25 : 1) * (loose ? 0.73 : 1)
      const salt = 0.04 + 0.96 * random()
      const intensity = pigment * (0.72 + 0.53 * random())
      for (let k = 0; k <= steps; k++) {
        const u = k / steps,
          t = 4 * k,
          theta = path[t + 3]
        for (const side of [-1, 1]) {
          pos.push(path[t], path[t + 1], path[t + 2])
          normals.push(Math.sin(theta), Math.cos(theta) * c, Math.cos(theta) * s + z0 * 0.004)
          sweep.push(0, 0, 0, side * width * (1 - 0.66 * u))
          shade.push(salt, intensity)
          ao.push(0.58 + 0.42 * Math.sin(Math.PI * u))
        }
        if (k) {
          const a = first + k * 2
          indices.push(a - 2, a - 1, a, a - 1, a + 1, a)
        }
      }
    }
  }
}

export function weave(indices, split, stride) {
  const n = indices.length / stride,
    count = split / stride
  if (!count || count >= n) return
  const copy = Uint32Array.from(indices)
  let i = 0,
    j = split
  for (let k = 0; k < n; k++) {
    const useFirst = i < Math.round(((k + 1) * count) / n) * stride
    let start = useFirst ? i : j
    for (let p = 0; p < stride; p++) indices[k * stride + p] = copy[start++]
    if (useFirst) i += stride
    else j += stride
  }
}
