// Decompose one source portrait into a low frequency side-to-side light
// field and the residual texture. The mirrored UVs come from GNM. They are
// used only to estimate the field, so scars, freckles and other asymmetries
// keep their location. All samples and smoothing radii are in the bind pose.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const step = 5
const width = 20,
  height = 51
const bins = width * height
function bin(x, y) {
  return clamp(x, 0, width - 1) + width * clamp(y, 0, height - 1)
}

export function estimateField(rest, uv, pixels, w, h, global) {
  const count = rest.length / 3
  const cells = new Float32Array(bins * 5)
  const out = new Float32Array(rest.length)
  function index(i) {
    const x = Math.floor(uv[i] * w)
    const y = Math.floor(uv[i + 1] * h)
    return x < 0 || x >= w || y < 0 || y >= h ? -1 : (x + w * y) * 4
  }
  for (let i = 0; i < count; i++) {
    const x = rest[i * 3],
      y = rest[i * 3 + 1],
      z = rest[i * 3 + 2]
    if (uv[6 * i + 2] < 0.74 || z < 44 || Math.abs(x) < 1.5 || y > 76 || y < -111) continue
    const a = index(6 * i),
      b = index(6 * i + 3)
    if (a < 0 || b < 0) continue
    // Exclude clipped highlights and unreliable pairs in deep shadow.
    const signal = Math.min(pixels[a + 1], pixels[b + 1])
    if (signal < 14 || Math.max(pixels[a + 1], pixels[b + 1]) > 248) continue
    const at = 5 * bin(Math.round(Math.abs(x) / step), Math.round(y / step) + 27)
    const weight = clamp((signal - 10) / 32, 0.15, 1)
    cells[at + (x < 0 ? 3 : 4)] += weight
    for (let k = 0; k < 3; k++) {
      const r = pixels[a + k],
        l = pixels[b + k]
      cells[at + k] += Math.sign(x) * weight * clamp((r - l) / (r + l + 5), -0.64, 0.64)
    }
  }
  const field = new Float32Array(bins * 3)
  // Only strong, bilateral observations get full weight. Avoid overweighting
  // the eyes and mouth, where GNM vertices are much more densely sampled.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 3 * bin(x, y)
      let weight = 0
      for (let v = -5; v <= 5; v++)
        for (let u = -5; u <= 5; u++) {
          if (x + u < 0 || y + v < 0 || x + u >= width || y + v >= height) continue
          const at = 5 * bin(x + u, y + v)
          const a = cells[at + 3],
            b = cells[at + 4],
            total = a + b
          if (!total) continue
          const amount = Math.min(1, total * 0.4) * (0.13 + (0.87 * 2 * Math.min(a, b)) / total)
          const s = Math.exp(-0.158 * (u * u + v * v)) * amount
          weight += s
          for (let k = 0; k < 3; k++) field[i + k] += (s * cells[at + k]) / total
        }
      const prior = global * Math.min(1, (x * step) / 40)
      const strength = Math.min(1, (x * step) / 13)
      for (let k = 0; k < 3; k++)
        field[i + k] = (strength * (field[i + k] + prior * 0.98)) / (weight + 1.18)
    }
  for (let i = 0; i < count; i++) {
    if (uv[i * 6 + 2] + uv[i * 6 + 5] <= 0) continue
    const x = Math.abs(rest[3 * i]) / step,
      y = rest[3 * i + 1] / step + 27
    const l = Math.floor(x),
      t = Math.floor(y)
    for (let u = 0; u <= 1; u++)
      for (let v = 0; v <= 1; v++) {
        const at = bin(l + u, t + v) * 3
        const s = (1 - Math.abs(x - l - u)) * (1 - Math.abs(y - t - v)) * Math.sign(rest[3 * i])
        for (let k = 0; k < 3; k++) out[3 * i + k] += s * field[at + k]
      }
  }
  return out
}

// Fit a tile of *detail* from well observed cheek and forehead patches.
// The local mean and gradient are discarded. Overlapping windowed patches
// have no hard cuts. Angles and offsets are deterministic per fitted head.
// The resulting signal is mipmapped and sampled in head-space millimetres.
export const tileSize = 256
export function skinDetail(rest, uv, pixels, w, h) {
  let state = 17821
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const pts = []
  let scale = 0
  for (let i = 0; i < rest.length / 3; i++) {
    const x = Math.abs(rest[3 * i]),
      y = rest[3 * i + 1],
      z = rest[3 * i + 2]
    if (uv[i * 6 + 2] < 0.92 || z < 74) continue
    if (!((x > 30 && x < 52 && y < -18 && y > -37) || (x < 38 && y > 34 && y < 52))) continue
    const a = uv[i * 6] * w,
      b = uv[i * 6 + 1] * h
    if (a < 10 || b < 10 || a >= w - 10 || b >= h - 10) continue
    pts.push([a, b])
    if (x > 12) scale += (Math.abs(uv[6 * i] - uv[6 * i + 3]) * w) / (x * 2)
  }
  const mean = clamp(scale / (pts.length || 1), 1, 9)
  const size = tileSize
  const atlas = new Float32Array(size * size)
  const pore = new Float32Array(size * size)
  const pigment = new Float32Array(size * size)
  const output = new Uint8Array(size * size * 4)
  const at = (x, y) => (x & (size - 1)) + (y & (size - 1)) * size
  const radius = 22
  function light(x, y) {
    const j = 4 * (clamp(x, 0, w - 1) + w * clamp(y, 0, h - 1))
    return 0.25 * pixels[j] + 0.65 * pixels[j + 1] + 0.1 * pixels[j + 2]
  }
  // Extract high frequencies before rotation to avoid resampling the image
  // more than once. Each patch is ~10 mm across on the reconstructed head.
  if (pts.length)
    for (let y = 0; y < size; y += 16)
      for (let x = 0; x < size; x += 16) {
        const [a, b] = pts[Math.floor(random() * pts.length)]
        const angle = random() * 0.73 - 0.36
        const c = Math.cos(angle) * mean * 0.232,
          s = Math.sin(angle) * mean * 0.232
        const d = Math.max(1, Math.round(mean * 1.05))
        const cx = x + Math.floor(random() * 7),
          cy = y + Math.floor(random() * 7)
        const center = light(Math.floor(a), Math.floor(b))
        if (center < 23 || center > 235) continue
        for (let i = -radius; i <= radius; i++)
          for (let j = -radius; j <= radius; j++) {
            const r2 = (i * i + j * j) / (radius * radius)
            if (r2 >= 1) continue
            const u = Math.floor(a + c * j - s * i),
              v = Math.floor(b + c * i + s * j)
            const sample = light(u, v)
            const low =
              (light(u - d, v) + light(u + d, v) + light(u, v - d) + light(u, v + d)) * 0.25
            const residual = clamp((sample - low) / Math.max(66, center), -0.14, 0.14)
            const k = at(cx + j, cy + i)
            atlas[k] += (residual - atlas[k]) * (1 - r2) ** 2
          }
      }
  // Smaller sub-millimetre relief, attenuated by the mip filter in wide shots.
  for (let i = 0; i < 5100; i++) {
    const x = random() * size,
      y = random() * size
    const r = 0.56 + random() ** 2 * 1.47,
      strength = 0.1 + random() * 0.42
    for (let j = -3; j <= 3; j++)
      for (let k = -3; k <= 3; k++) {
        const u = Math.floor(x) + k,
          v = Math.floor(y) + j
        const d = ((u - x) ** 2 + 0.78 * (v - y) ** 2) / (r * r)
        if (d < 3.6) pore[at(u, v)] += strength * (d - 1) * Math.exp(-d * 1.34)
      }
  }
  for (let i = 0; i < 490; i++) {
    const x = random() * size,
      y = random() * size
    const r = 1 + random() ** 1.8 * 9,
      tint = (random() - 0.53) * 0.68
    for (let j = -11; j <= 11; j++)
      for (let k = -11; k <= 11; k++) {
        const u = Math.floor(x) + k,
          v = Math.floor(y) + j
        const d = ((u - x) ** 2 + (v - y) ** 2) / (r * r)
        if (d < 1) pigment[at(u, v)] += tint * (1 - d) ** 2
      }
  }
  for (let i = 0; i < atlas.length; i++) {
    output[4 * i] = clamp(Math.round(128 + atlas[i] * 888), 0, 255)
    output[4 * i + 1] = clamp(Math.round(128 + 255 * pore[i]), 0, 255)
    output[4 * i + 2] = clamp(Math.round(128 + 255 * pigment[i]), 0, 255)
    output[4 * i + 3] = Math.floor(random() * 256)
  }
  return output
}

// Projected pixel spacing lets us choose the same crease widths in mm for a
// large portrait and a small crop. Sample the lower forehead and the cheeks.
// The folded parts of the face have too much perspective distortion here.
export function reliefScale(rest, uv, width) {
  const observed = []
  for (let i = 0; i < rest.length / 3; i++) {
    const x = Math.abs(rest[3 * i]),
      y = rest[3 * i + 1]
    if (x < 17 || x > 43 || rest[3 * i + 2] < 67 || uv[6 * i + 2] < 0.86) continue
    if (!((y > 30 && y < 49) || (y < -19 && y > -40))) continue
    const freq = (width * Math.abs(uv[6 * i] - uv[6 * i + 3])) / (2 * x)
    if (freq > 0.33 && freq < 24) observed.push(freq)
  }
  observed.sort((a, b) => a - b)
  return clamp(observed[observed.length >> 1] || width / 220, 0.65, 13)
}

// Two separable sliding windows produce a tent filter with fractional
// pixel support. Border samples extend outwards. Total work is independent
// of radius so a close portrait does not produce a very expensive fit.
function blurPlane(field, work, w, h, radius) {
  const inner = Math.floor(radius),
    frac = radius - inner,
    weight = 1 / (2 * radius + 1)
  function pass(source, dest, step, len, stride, lines) {
    for (let l = 0; l < lines; l++) {
      const origin = l * stride
      let sum = (inner + 1) * source[origin]
      for (let j = 1; j <= inner; j++) sum += source[origin + step * Math.min(j, len - 1)]
      for (let j = 0; j < len; j++) {
        const before = source[origin + step * Math.max(0, j - inner - 1)]
        const next = source[origin + step * Math.min(len - 1, j + inner + 1)]
        dest[origin + j * step] = (sum + frac * (before + next)) * weight
        sum += next - source[origin + step * Math.max(0, j - inner)]
      }
    }
  }
  for (let i = 0; i < 2; i++) {
    pass(field, work, 1, w, w, h)
    pass(work, field, w, h, 1, w)
  }
}

// Chromatic changes are ambiguous in a single view. Capture bounded slopes
// from the middle spatial frequencies only. Store the gradient in source
// coordinates for reprojection on the animated mesh, before rasterization.
export function contourField(pixels, w, h, spacing) {
  const n = w * h
  const signal = new Float32Array(n),
    work = new Float32Array(n)
  for (let i = 0; i < n; i++)
    signal[i] = Math.log(
      18 + pixels[4 * i] * 0.28 + pixels[4 * i + 1] * 0.59 + pixels[4 * i + 2] * 0.13,
    )
  blurPlane(signal, work, w, h, Math.max(0.28, spacing * 0.71 - 0.46))
  const local = signal.slice()
  blurPlane(local, work, w, h, Math.max(0.85, spacing * 3.18 - 0.43))
  const rgba = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    // Soft compression on sharp edges avoids contours around dark features.
    const x = signal[i] - local[i]
    signal[i] = x / Math.sqrt(1 + 22 * x * x)
  }
  const encode = (x) => clamp(128 + Math.round(x * 362), 0, 255)
  for (let i = 0; i < n; i++) {
    const x = i % w
    const dx = signal[x < w - 1 ? i + 1 : i] - signal[x ? i - 1 : i]
    const dy = signal[i < n - w ? i + w : i] - signal[i >= w ? i - w : i]
    rgba[4 * i] = encode(dx * spacing * 0.5)
    rgba[4 * i + 1] = encode(dy * spacing * 0.5)
    rgba[4 * i + 2] = encode(signal[i])
    rgba[4 * i + 3] = 255
  }
  return rgba
}
