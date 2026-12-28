// Estimate coarse facial hair from chroma loss and local luminance contrast.
// Only use confident projected samples. A beard requires support from
// multiple anatomical regions to reject lip color and a single cast shadow.
export function inspectHair(image, projection, rest, hairMesh, pixels, view, source) {
  const { width: w, height: h } = image
  const groups = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0])
  for (let i = 0; i < rest.length / 3; i++) {
    if (projection[i * 6 + 2] < 0.71) continue
    const x = Math.abs(rest[i * 3]),
      y = -rest[i * 3 + 1],
      z = rest[i * 3 + 2]
    let region = -1
    if (x < 21 && y > 51 && y < 60 && z > 94) region = 1
    if (x < 28 && y > 92 && y < 116 && z > 60) region = 2
    if (x > 38 && x < 60 && y > 67 && y < 90) region = 3
    if (x > 27 && x < 54 && y > 16 && y < 36) region = 0
    if (region < 0) continue
    const cx = Math.floor(w * projection[i * 6]),
      cy = Math.floor(h * projection[i * 6 + 1])
    if (cx < 4 || cy < 4 || cx >= w - 4 || cy >= h - 4) continue
    let red = 0,
      blue = 0,
      green = 0,
      square = 0
    for (let j = -3; j <= 3; j++)
      for (let k = -3; k <= 3; k++) {
        const off = 4 * ((cy + j) * w + cx + k)
        red += pixels[off]
        blue += pixels[off + 2]
        const g = pixels[off + 1]
        green += g
        square += g * g
      }
    const a = groups[region]
    a[0]++
    a[1] += (red - blue) / Math.max(1, red)
    a[2] += Math.sqrt(Math.max(0, square / 49 - (green / 49) ** 2))
    a[3] += red / 49
    a[4] += green / 49
  }
  const rows = groups.map(([n, c, v, r, g]) => ({
    n,
    c: c / (n || 1),
    v: v / (n || 1),
    r: r / (n || 1),
    g: g / (n || 1),
  }))
  const [skin, stache, chin, jaw] = rows
  const visible = (r) =>
    r.n >= 8 && r.v > Math.max(7, skin.v * 1.28) && (r.c < skin.c - 0.095 || r.r < skin.r * 0.59)
  // With fewer than two pixels per millimetre, a fixed window on
  // the cheek can include a crease and contrast between silver fibers
  // is lost. Require a desaturated chin, a dark jaw and a textured
  // mustache together in this regime. A smooth shadow is insufficient.
  const span = Math.hypot(
    w * (projection[6127 * 6] - projection[12255 * 6]),
    h * (projection[6127 * 6 + 1] - projection[12255 * 6 + 1]),
  )
  const sparse = span > 30 && span < 180
  const compact =
    sparse &&
    Math.min(chin.n, jaw.n, stache.n) >= 8 &&
    chin.c < skin.c - 0.088 &&
    chin.g > 0.55 * skin.g &&
    chin.r < 0.86 * skin.r &&
    jaw.r < 0.65 * skin.r &&
    stache.r < 0.7 * skin.r &&
    stache.c < skin.c - 0.055 &&
    Math.min(chin.v, stache.v) > Math.max(8, skin.v * 0.95)
  const beard = skin.n > 20 && (compact || (visible(chin) && (visible(stache) || visible(jaw))))
  const silver = beard
    ? Math.min(0.94, Math.max(0.04, (chin.g / Math.max(1, skin.g) - 0.38) * 1.5))
    : 0
  // Estimate the brightness of pale strands relative to the rest
  // of the hair. At thumbnail scale a strand can cover a small
  // fraction of one pixel. Do not scale from cheek brightness.
  const histogram = new Uint32Array(256)
  let grey = 0,
    valid = 0,
    neutral = 0
  if (hairMesh) {
    for (let i = 0; i < 512 * 512; i += 5) {
      if (hairMesh.mask[i] < 238) continue
      const off = 4 * (Math.floor(((i >> 9) * h) / 512) * w + Math.floor(((i % 512) * w) / 512))
      if (Math.abs(pixels[off] - pixels[off + 2]) < 40) {
        histogram[pixels[off + 1]]++
        neutral++
      }
      valid++
    }
    let med = 0,
      cumulative = 0
    while (med < 255 && cumulative + histogram[med] < neutral * 0.5) cumulative += histogram[med++]
    const threshold =
      compact && !hairMesh.long ? Math.max(61, Math.min(109, Math.round(1.43 * med))) : 109
    for (let i = threshold + 1; i < 256; i++) grey += histogram[i]
  }
  return {
    beard,
    opening: beard ? exposedChin(rest, projection, w, h, pixels, skin, span, silver) : null,
    frost: beard
      ? whiskerPigment(rest, projection, w, h, pixels, skin.c, skin.g, span, silver)
      : null,
    patches: beard ? chinPigment(rest, projection, w, h, pixels, skin, span) : null,
    outline:
      beard && silver > 0.18 ? silverOutline(view, rest, source, pixels, w, h, skin, span) : null,
    silver,
    gray: valid > 100 ? Math.min(58, Math.round(Math.max(0, grey / valid - 0.012) * 110)) : 0,
  }
}

// Locate the transition from pale whiskers to the darker, warmer neck
// in the original photo. Work in a plane through the lower chin so the
// interval is in GNM millimeters even if the input is small or tilted.
export function silverOutline(view, rest, source, pixels, w, h, cheek, scale) {
  if (
    !view ||
    !source ||
    !Number.isFinite(scale) ||
    scale <= 68 ||
    cheek.n < 20 ||
    cheek.g < 25 ||
    cheek.c < 0.1
  )
    return null
  const m = view.projection.elements
  const [cx, cy] = view.origin
  const sat = (x) => Math.max(0, Math.min(1, x))
  const zones = []
  for (let x = -44; x <= 44; x += 4) {
    // Estimate expression displacement at this section from the
    // surrounding vertices, independently of the fitted color.
    let sx = 0,
      sy = 0,
      sz = 0,
      weight = 0
    const axis = 128 - 0.008 * x * x
    for (let k = 0; k < rest.length; k += 3) {
      const a = rest[k] - x,
        b = rest[k + 1] + axis,
        c = rest[k + 2] - 81
      const f = 1 - (a * a + b * b * 0.44 + c * c * 0.5) / 169
      if (f <= 0) continue
      sx += source[k] * f
      sy += source[k + 1] * f
      sz += source[k + 2] * f
      weight += f
    }
    if (!weight) continue
    sx /= weight
    sy /= weight
    sz /= weight
    if (Math.hypot(sx, sy, sz) > 26) continue
    const field = []
    for (let v = 0; v <= 48; v++) {
      const y = (sy - axis + 26 - v) * 0.01
      const z = (81 + sz) * 0.01
      let sum = 0,
        n = 0
      for (let band = -4; band <= 4; band++) {
        const u = (x + sx + band * 0.87) * 0.01
        const q = 1 + m[2] * u + m[5] * y + m[8] * z
        if (!(q > 0.02)) continue
        const i = Math.floor((w * (cx + m[0] * u + m[3] * y + m[6] * z)) / q)
        const j = Math.floor((h * (cy + m[1] * u + m[4] * y + m[7] * z)) / q)
        if (i < 0 || i >= w || j < 0 || j >= h) continue
        const off = (j * w + i) * 4
        const red = pixels[off],
          green = pixels[off + 1],
          blue = pixels[off + 2]
        const muted = sat(1.4 - Math.abs(red - blue) / (Math.max(1, red) * cheek.c))
        const pale = sat((green / cheek.g - 0.27) * 1.62)
        sum += muted * pale
        n++
      }
      field.push(n >= 6 ? sum / n : null)
    }
    // Require a supported run of pale hair and a sustained drop.
    // Don't infer an edge from the boundary of a cropped photograph.
    let score = 0,
      depth = 0
    for (let i = 15; i <= 43; i++) {
      if (field.slice(i - 6, i + 6).includes(null)) continue
      let hi = 0,
        lo = 0
      for (let k = 0; k < 6; k++) {
        hi += field[i - 1 - k] / 6
        lo += field[i + k] / 6
      }
      const strength = (hi - lo) * sat((hi - 0.18) * 3.5) * sat((0.55 - lo) * 4)
      if (strength > score) {
        score = strength
        depth = axis + i - 26 - 0.5
      }
    }
    // Below about two samples per millimeter the local edge can be
    // dominated by compression and a few pixels of neck shadow.
    if (score > 0.16)
      zones.push({
        x,
        depth,
        detail: sat((scale - 68) / 167),
        confidence: sat((score - 0.16) * 2.8),
      })
  }
  return zones.length >= 3 ? zones : null
}

// Fit a low-frequency field of bright neutral hairs per GNM vertex. A
// single average across the jaw cannot preserve asymmetry or a dark patch.
// Estimate pigment at the roots in the original image, once per fit.
function chinPigment(rest, projection, w, h, pixels, skin, span) {
  const field = new Float32Array(rest.length / 3)
  const radius = Math.max(2, Math.min(28, span * 0.052))
  const smooth = (x, a, b) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  for (let i = 0; i < field.length; i++) {
    const x = Math.abs(rest[3 * i]),
      y = -rest[3 * i + 1],
      z = rest[3 * i + 2]
    const zone = smooth(y, 80, 96) * (1 - smooth(x, 41, 57)) * smooth(z, 38, 72)
    if (!zone) continue
    let sum = 0,
      total = 0
    for (let side = 0; side < 2; side++) {
      const j = i * 6 + side * 3,
        confidence = projection[j + 2]
      if (confidence < 0.045) continue
      const u = w * projection[j] - 0.5,
        v = h * projection[j + 1] - 0.5
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const px = Math.round(u + (dx * radius) / 3),
            py = Math.round(v + (dy * radius) / 3)
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const off = 4 * (py * w + px),
            r = pixels[off],
            g = pixels[off + 1],
            b = pixels[off + 2]
          const weight = confidence * Math.exp(-0.15 * (dx * dx + dy * dy))
          const chroma = Math.abs(r - b) / Math.max(1, r)
          const pale =
            1 - smooth(chroma, Math.max(0.037, skin.c * 0.29), Math.max(0.095, skin.c * 0.94))
          sum += weight * pale * smooth(g / Math.max(1, skin.g), 0.4, 1.08)
          total += weight
        }
    }
    if (total > 0) field[i] = zone * Math.min(1, (sum / total) * 1.51) ** 1.31 * smooth(total, 0, 4)
  }
  return field
}

// Estimate silver coverage where individual whiskers are resolved. A
// bright pixel is evidence for a pale shaft only if it is also neutral
// and lighter than the local bed. Weight both projected cheeks using
// the visibility of the source view. Tiny images retain the coarse field.
export function whiskerPigment(rest, projection, w, h, pixels, redBlue, green, span, silver = 0) {
  const field = new Float32Array(rest.length / 3)
  const ease = (v, a, b) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  const resolved = ease(span, 132, 365)
  // At thumbnail scale the neutral highlight and the pigmented bed
  // fall in the same pixel. Only infer a mixed fraction when the fit
  // already contains independent evidence for silver from the chin.
  const mixed = (1 - resolved) * ease(silver, 0.17, 0.63) * ease(span, 46, 83)
  if (resolved === 0 && mixed === 0) return null
  const known = new Float32Array(field.length)
  const neighborhood = Math.min(42, span * 0.043)
  const brightness = new Float32Array(81),
    gray = new Float32Array(81)
  for (let i = 0; i < field.length; ++i) {
    const x = Math.abs(rest[i * 3]),
      y = -rest[i * 3 + 1],
      z = rest[i * 3 + 2]
    if (y < -8 || y > 125 || z < 11 || (y < 38 && x < 50) || (x < 27 && y > 63 && y < 82)) continue
    let weight = 0,
      sum = 0,
      soft = 0
    for (let j = i * 6; j < i * 6 + 6; j += 3) {
      const visibility = projection[j + 2]
      if (visibility < 0.04) continue
      let count = 0,
        mean = 0
      for (let v = -4; v <= 4; v++)
        for (let u = -4; u <= 4; u++) {
          const a = Math.floor(projection[j] * w + (u * neighborhood) / 4)
          const b = Math.floor(projection[j + 1] * h + (v * neighborhood) / 4)
          if (a < 0 || b < 0 || a >= w || b >= h) continue
          const offset = 4 * (a + b * w)
          const c = Math.abs(pixels[offset] - pixels[offset + 2]) / Math.max(1, pixels[offset])
          gray[count] = 1 - ease(c, Math.max(0.055, 0.21 * redBlue), Math.max(0.12, 0.76 * redBlue))
          mean += brightness[count++] = pixels[offset + 1]
        }
      if (count < 24) continue
      mean /= count
      let hits = 0,
        glints = 0
      for (let k = 0; k < count; k++) {
        // Prefer light desaturated neighbors. Suppress flat gray
        // patches and isolated hot pixels from the source light.
        glints +=
          gray[k] *
          ease(brightness[k], mean + 1, mean + 17) *
          ease(brightness[k], green * 0.36, green * 0.85)
        hits +=
          gray[k] *
          ease(brightness[k], mean + 3, mean + 32) *
          ease(brightness[k], green * 0.52, green)
      }
      const upper = (1 - ease(y, 88, 99)) * ease(y, 14, 40)
      const density = mixed * upper * ease(glints / count, 0.006, 0.147)
      sum += (visibility * hits) / count
      const jaw = ease(x, 27, 45) * ease(y, 37, 79)
      soft += visibility * density * (0.155 * jaw + 0.19 * (1 - ease(x, 20, 35)))
      weight += visibility
    }
    if (weight > 0) {
      known[i] = ease(weight, 0.09, 0.58)
      field[i] = resolved * ease(sum / weight, 0.014, 0.217) + soft / weight
    }
  }
  return { field, known }
}

// Follow the mesh into the occluded side of the jaw. Hold observed
// pigment fixed and diffuse only through unobserved or grazing triangles.
// The attenuation per edge fades the estimate towards the original prior.
export function fillPigment({ field, known }, indices) {
  const out = Float32Array.from(field, (f, i) => f * known[i])
  const total = new Float32Array(field.length)
  const count = new Uint16Array(field.length)
  for (const i of indices) count[i] += 2
  for (let it = 0; it < 18; it++) {
    total.fill(0)
    for (let j = 0; j < indices.length; j += 3) {
      const a = indices[j],
        b = indices[j + 1],
        c = indices[j + 2]
      total[a] += out[b] + out[c]
      total[b] += out[a] + out[c]
      total[c] += out[a] + out[b]
    }
    for (let i = 0; i < out.length; i++) {
      if (count[i]) out[i] = field[i] * known[i] + (0.964 * (1 - known[i]) * total[i]) / count[i]
    }
  }
  return out
}

// Use skin colour local to this portrait. Very low chroma, shadows,
// clipped projections and foreshortened views are weak evidence. In
// those regions retain the original density. Estimate once at rest.
function exposedChin(rest, projection, w, h, pixels, skin, span, silver) {
  if (skin.c <= 0.10 || skin.g <= 25 || span < 54 || silver <= 0.09) return null
  const ramp = (v, lo, hi) => {
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
    return t * t * (3 - 2 * t)
  }
  const opening = new Float32Array(rest.length / 3)
  const step = Math.max(1, span * 0.012)
  const support = ramp(skin.c, 0.1, 0.22) * ramp(silver, 0.09, 0.2) * ramp(span, 54, 80)
  const kernel = [1, 4, 6, 4, 1]
  for (let i = 0; i < opening.length; i++) {
    const y = -rest[3 * i + 1]
    if (y < 76 || y > 109 || Math.abs(rest[i * 3]) > 37 || rest[i * 3 + 2] < 67) continue
    const weight = support * ramp(projection[6 * i + 2], 0.13, 0.66)
    if (!weight) continue
    const u = w * projection[i * 6], v = h * projection[i * 6 + 1]
    const d = 2 * step
    if (u < d || v < d || u >= w - d || v >= h - d) continue
    let r = 0, g = 0, b = 0
    for (let j = -2; j <= 2; j++) {
      const row = Math.floor(v + j * step) * w
      for (let k = -2; k <= 2; k++) {
        const index = 4 * (row + Math.floor(u + k * step))
        const f = kernel[k + 2] * kernel[j + 2] / 256
        r += f * pixels[index]
        g += f * pixels[index + 1]
        b += f * pixels[index + 2]
      }
    }
    const warmth = (r - b) / (Math.max(1, r) * skin.c)
    opening[i] = weight * ramp(g, 9, 27) * ramp(warmth, 0.07, 0.67)
  }
  return opening
}
