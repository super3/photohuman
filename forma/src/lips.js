// Enamel is labeled per vertex in GNM. Resolve each connected tooth
// once on the shared template and carry its width and edge into every pose.
export function toothFrame(p, tooth, triangles) {
  const parent = new Map()
  const find = (i) => (parent.has(i) ? find(parent.get(i)) : i)
  for (let j = 0; j < triangles.length; j += 3) {
    let first = -1
    for (let a = j; a < j + 3; a++) {
      if (!tooth[triangles[a]]) continue
      const i = find(triangles[a])
      if (first < 0) first = i
      else if (first !== i) parent.set(i, first)
    }
  }
  const groups = new Map()
  for (let i = 0; i < tooth.length; i++)
    if (tooth[i]) {
      const label = find(i)
      if (!groups.has(label)) groups.set(label, [])
      groups.get(label).push(i)
    }
  const out = new Float32Array(2 * tooth.length)
  for (const ids of groups.values()) {
    const sign = ids[0] >= 15609 ? -1 : 1
    const x = ids.map((i) => p[3 * i])
    const x0 = Math.min(...x),
      x1 = Math.max(...x)
    const tip = Math.max(...ids.map((i) => p[3 * i + 1] * sign))
    for (const i of ids) {
      out[2 * i] = (2 * p[3 * i] - x0 - x1) / Math.max(0.1, x1 - x0)
      out[2 * i + 1] = tip - p[3 * i + 1] * sign
    }
  }
  return out
}

// Samples along the wet edge of each lip in the GNM v4 topology.
// Use the posed positions so smiling and jaw opening move the shadows too.
const edges = [
  [10693, 10740, 10750, 10761, 10753, 10754, 12275, 4626, 4625, 4633, 4622, 4612, 4565],
  [11283, 10784, 10766, 10763, 10760, 10757, 10706, 4578, 4629, 4632, 4635, 4638, 4656, 5155],
]
export function lipAperture(skin, out) {
  const p = skin.attributes.position
  for (let row = 0; row < 2; row++) {
    const ids = edges[row]
    let right = 1
    for (let col = 0; col <= 32; col++) {
      const x = (col - 16) * 2
      while (right < ids.length - 1 && p.getX(ids[right]) < x) right++
      const a = ids[right - 1],
        b = ids[right]
      const t = Math.min(1, Math.max(0, (x - p.getX(a)) / Math.max(0.01, p.getX(b) - p.getX(a))))
      out[2 * col + row] = p.getY(a) * (1 - t) + p.getY(b) * t
    }
  }
}

// Recover low-frequency color on visible GNM teeth, tongue and gums.
// The mouth is fitted after the initial photo projection. Rasterize the
// fitted head and both arches in the recovered source camera, once, before
// editing. Only an unoccluded triangle can contribute to its own vertices.
export function oralPigment(photo, posed, skin, mouth, tooth, fit) {
  const { sourceCamera: camera, image, pixels } = photo
  if (!camera || !image || !pixels || !photo.oral) return null
  const { width: w, height: h } = image
  const m = camera.matrix.elements
  const focal = (0.5 * h) / Math.tan((camera.fov * Math.PI) / 360)
  if (!(focal > 0 && Number.isFinite(focal))) return null
  const proj = new Float32Array(posed.length)
  function project(first, end, offset) {
    for (let j = first; j < end; j += 3) {
      const dx = posed[j] - m[12],
        dy = posed[j + 1] + offset - m[13],
        dz = posed[j + 2] - m[14]
      const z = -(dx * m[8] + dy * m[9] + dz * m[10])
      proj[j] = w * 0.5 + (focal * (m[0] * dx + m[1] * dy + m[2] * dz)) / z
      proj[j + 1] = h * 0.5 - (focal * (m[4] * dx + m[5] * dy + m[6] * dz)) / z
      proj[j + 2] = 1 / z
    }
  }
  project(0, posed.length, 0)
  // Bound the work even for an extreme crop. Center the tile on the
  // actual lip edges and restrict accumulation to in-frame source pixels.
  const middle = 12275 * 3
  const zoom = focal * proj[middle + 2]
  if (!(zoom > 0.04 && zoom < 50)) return null
  const x0 = Math.max(0, Math.floor(proj[middle] - 43 * zoom))
  const x1 = Math.min(w, Math.ceil(proj[middle] + 43 * zoom))
  const y0 = Math.max(0, Math.floor(proj[middle + 1] - 23 * zoom))
  const y1 = Math.min(h, Math.ceil(proj[middle + 1] + 41 * zoom))
  if (!(x0 < x1 && y0 < y1)) return null
  const stride = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / 384))
  const W = Math.ceil((x1 - x0) / stride),
    H = Math.ceil((y1 - y0) / stride)
  const depth = new Float32Array(W * H),
    winner = new Int32Array(W * H).fill(-1)
  const uv = new Float32Array(W * H * 2)
  function draw(ix, lab) {
    for (let k = 0; k < ix.length; k += 3) {
      const a = ix[k] * 3,
        b = ix[k + 1] * 3,
        c = ix[k + 2] * 3
      const ax = proj[a],
        bx = proj[b],
        cx = proj[c]
      const ay = proj[a + 1],
        by = proj[b + 1],
        cy = proj[c + 1]
      if (
        Math.max(ax, bx, cx) < x0 ||
        Math.min(ax, bx, cx) >= x1 ||
        Math.max(ay, by, cy) < y0 ||
        Math.min(ay, by, cy) >= y1
      )
        continue
      if (Math.min(proj[a + 2], proj[b + 2], proj[c + 2]) <= 0) continue
      const ux = bx - ax,
        uy = by - ay,
        vx = cx - ax,
        vy = cy - ay
      const det = ux * vy - uy * vx
      if (!(det < -0.00001)) continue
      const left = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0 - 0.5) / stride))
      const right = Math.min(W - 1, Math.floor((Math.max(ax, bx, cx) - x0 - 0.5) / stride))
      const top = Math.max(0, Math.ceil((Math.min(ay, by, cy) - y0 - 0.5) / stride))
      const bot = Math.min(H - 1, Math.floor((Math.max(ay, by, cy) - y0 - 0.5) / stride))
      for (let y = top; y <= bot; y++)
        for (let x = left; x <= right; x++) {
          const dx = x0 + x * stride + 0.5 - ax,
            dy = y0 + y * stride + 0.5 - ay
          const u = (dx * vy - dy * vx) / det,
            v = (dy * ux - dx * uy) / det,
            s = 1 - u - v
          if (Math.min(u, v, s) < 0) continue
          const z = s * proj[a + 2] + u * proj[b + 2] + v * proj[c + 2]
          const i = x + y * W
          if (z <= depth[i]) continue
          winner[i] = lab ? k : -1
          depth[i] = z
          uv[2 * i] = (u * proj[b + 2]) / z
          uv[2 * i + 1] = (v * proj[c + 2]) / z
        }
    }
  }
  draw(skin, false)
  // Refine only the rigid vertical offset of the upper dental group.
  // Measure agreement with the pale band at the actual camera angle.
  // Keep the original estimate if there is little color evidence, and
  // always leave clearance between the central incisor pairs.
  if (photo.dental && tooth && fit) {
    const y = (i) => posed[3 * i + 1]
    const clearance = Math.min(y(16297), y(16464)) - Math.max(y(14145), y(14274), y(14656))
    const first = 15609 * 3,
      end = 17049 * 3
    const originalDepth = depth.slice()
    function projectUpper(offset) {
      project(first, end, offset)
      winner.fill(-1)
      depth.set(originalDepth)
      draw(mouth, true)
    }
    const scale = (zoom / stride) ** 2
    const evalShift = (offset) => {
      projectUpper(offset)
      let score = 0
      for (let i = 0; i < winner.length; i++) {
        const tri = winner[i]
        if (tri < 0) continue
        const a = mouth[tri]
        if (a < 15609 || a > 17048 || !tooth[a]) continue
        const p = 4 * (x0 + (i % W) * stride + w * (y0 + Math.floor(i / W) * stride))
        const r = pixels[p],
          g = pixels[p + 1],
          b = pixels[p + 2]
        const signal = Math.min(g - 53, 1.1 * g + 0.35 * b - r - 3)
        // Corner shadow changes color even on the same tooth. Favor
        // the central incisors for the vertical alignment of this arch.
        const x = posed[a * 3]
        score += Math.exp((-x * x) / 108) * Math.min(1, Math.max(-1, signal / 21))
      }
      return score / scale - 1.3 * offset * offset
    }
    let shift = 0,
      best = evalShift(0)
    const start = best
    for (let i = -8; i <= 4; i++) {
      const offset = i * 0.375
      if (!i || clearance + offset < 0.76) continue
      const value = evalShift(offset)
      if (value > best) {
        best = value
        shift = offset
      }
    }
    if (best - start < 3 || best < 5) shift = 0
    projectUpper(shift)
    fit(shift)
  } else draw(mouth, true)
  const sums = new Float32Array((posed.length / 3) * 4)
  let covered = 0
  for (let i = 0; i < winner.length; i++) {
    const tri = winner[i]
    if (tri < 0) continue
    const u = uv[2 * i],
      v = uv[2 * i + 1]
    const src = 4 * (x0 + (i % W) * stride + w * (y0 + Math.floor(i / W) * stride))
    for (let j = 0; j < 3; j++) {
      const p = mouth[tri + j] * 4
      const weight = j === 0 ? 1 - u - v : j === 1 ? u : v
      for (let d = 0; d < 3; d++) sums[p + d] += pixels[src + d] * weight
      sums[p + 3] += weight
    }
    covered++
  }
  if (covered < 12) return null
  const tint = new Uint8Array(sums.length)
  for (let i = 0; i < sums.length; i += 4) {
    const weight = sums[i + 3]
    if (weight <= 0) continue
    for (let d = 0; d < 3; d++) tint[i + d] = Math.round(Math.min(255, sums[i + d] / weight))
    tint[i + 3] = Math.round((255 * weight) / (weight + 0.22))
  }
  return tint
}

// Estimate two broad light returns inside the source opening. The
// tissue and enamel carry the measured colors with the actual geometry.
// Reject closed, clipped and under-resolved mouths.
export function oralReturn(rest, offset, projection, pixels, width, height) {
  const at = (i, d) => rest[3 * i + d] + offset[3 * i + d]
  const upper = 12275,
    a = 10706,
    b = 4578
  const opening = at(upper, 1) - 0.5 * (at(a, 1) + at(b, 1))
  if (!(opening > 2.6 && opening < 32)) return null
  const xy = (i, d) => projection[6 * i + d] * (d ? height : width)
  const x = xy(upper, 0),
    y = xy(upper, 1)
  const dx = 0.5 * (xy(a, 0) + xy(b, 0)) - x
  const dy = 0.5 * (xy(a, 1) + xy(b, 1)) - y
  const len = Math.hypot(dx, dy)
  if (!(len > 4.25 && dy > 2.75)) return null
  const linear = (code) => {
    const t = (code / 255) ** (1 / 0.465),
      k = 1 - 0.82 * t
    return (2 * t) / (k + Math.sqrt(k * k + 0.56 * t))
  }
  function sample(lo, hi) {
    const channels = [[], [], []]
    for (let j = 0; j < 5; j++) {
      const f = lo + ((hi - lo) * j) / 4
      for (let i = -6; i <= 6; i++) {
        const u = Math.floor(x + dx * f + (i * dy) / opening),
          v = Math.floor(y + dy * f - (i * dx) / opening)
        if (!(u >= 0 && u < width && v >= 0 && v < height)) return null
        const k = 4 * (u + width * v)
        for (let c = 0; c < 3; c++) channels[c].push(pixels[k + c])
      }
    }
    return channels.map((a) => linear(a.sort((x, y) => x - y)[32]))
  }
  const top = sample(0.045, 0.31)
  const lower = sample(0.45, 0.68)
  if (!top || !lower) return null
  return { top, lower, weight: Math.min(1, (len - 4.25) / 1.35, (opening - 2.6) / 1.7) }
}

// The GNM source expression can move the wet lip edge more than the jaw.
// Only compensate when the opening contains a pale upper band and a
// darker, redder lower band. Estimate coverage along the projected lip
// normal so that roll, scale, and portrait aspect do not bias the test.
export function fitDentition(rest, source, projection, rgba, width, height) {
  const xyz = (id, dim) => rest[id * 3 + dim] + source[id * 3 + dim]
  const upper = 12275
  const top = xyz(upper, 1)
  const bottom = 0.5 * (xyz(10706, 1) + xyz(4578, 1))
  const gap = top - bottom
  if (gap < 3 || gap > 28) return null
  const center = (id, k) => projection[6 * id + k] * (k ? height : width)
  const x = center(upper, 0)
  const y = center(upper, 1)
  const dx = 0.5 * (center(10706, 0) + center(4578, 0)) - x
  const dy = 0.5 * (center(10706, 1) + center(4578, 1)) - y
  if (Math.hypot(dx, dy) < 5 || dy < 3) return null

  const rows = []
  for (let j = 0; j < 16; ++j) {
    const f = (j + 0.5) / 16
    const samples = []
    for (let i = -7; i <= 7; ++i) {
      const u = Math.floor(x + f * dx + (i * dy) / gap)
      const v = Math.floor(y + f * dy - (i * dx) / gap)
      if (u < 0 || v < 0 || u >= width || v >= height) return null
      const k = 4 * (u + v * width)
      const r = rgba[k],
        g = rgba[k + 1],
        b = rgba[k + 2]
      // Require both sufficient luminance and low red saturation.
      samples.push(Math.min(g - 52, 1.1 * g + 0.35 * b - r))
    }
    rows.push(samples.sort((a, b) => a - b)[7])
  }
  const mid = Math.max(...rows.slice(0, 6))
  const floor = Math.min(...rows.slice(7, 14))
  if (mid < 6 || floor > -4 || mid - floor < 35) return null
  const threshold = Math.max(0, 0.42 * mid + 0.58 * floor)
  let end = rows.indexOf(mid, 0)
  while (end < 16 && rows[end] >= threshold) end++
  if (end < 2 || end >= 12 || rows.slice(12).some((v) => v >= threshold)) return null

  // These are the two central incisor pairs in GNM v4. Translate the
  // entire arch and its gingiva as a unit. Leave the baseline rig intact.
  const enamel = Math.min(xyz(16297, 1), xyz(16464, 1))
  const lower = Math.max(xyz(14145, 1), xyz(14274, 1), xyz(14656, 1))
  return {
    upper: Math.max(
      -5.2,
      Math.min(0, top - gap * (end / 16 + 0.06) - enamel - Math.min(1.45, gap * 0.095)),
    ),
    lower: Math.max(-6.4, Math.min(0, bottom - 1.2 - lower)),
  }
}

// Some fitted chins are shallower than the lower gum ridge. Use the
// central labiomental fold and lower arch of the v4 topology as a guard.
// Bind the correction to rest space so the arch stays rigid as it moves.
export function lowerArchInset(rest) {
  const fold = Math.min(rest[4531 * 3 + 2], rest[12266 * 3 + 2])
  const ridge = Math.max(rest[14265 * 3 + 2], rest[13425 * 3 + 2])
  return Math.max(0, Math.min(5.5, ridge + 2.1 - fold))
}

// Work in neutral GNM space. The upper arch does not follow the lip
// when the character speaks. Correct the resting height once, then apply
// the same fit to every driven pose. The measured source pose has its
// own upper/lower alignment from fitDentition.
export function fitBite(rest, tooth, triangles) {
  const y = (id) => rest[3 * id + 1]
  const bound = (x, a, b) => Math.min(b, Math.max(a, x))
  const central = (y(16297) + y(16464)) * 0.5
  const lower = Math.max(y(14145), y(14274), y(14656))
  const upperShift = bound(y(12275) - 0.76 - central, -6.7, 0)
  const lowerShift = bound(central + upperShift + 1.6 - lower, -5.6, 0)

  // Find connected regions of enamel. Only the anterior crowns need
  // compensation for the large differences in the cutting edges.
  const parents = new Map()
  function base(i) {
    while (parents.has(i)) i = parents.get(i)
    return i
  }
  for (let f = 0; f < triangles.length; f += 3) {
    let a = -1
    for (let j = f; j < f + 3; j++) {
      const id = triangles[j]
      if (id < 15609 || id > 17048 || !tooth[id]) continue
      const b = base(id)
      if (a === -1) a = b
      else if (a !== b) parents.set(b, a)
    }
  }
  const groups = new Map()
  for (let i = 15609; i <= 17048; i++) {
    if (!tooth[i]) continue
    const parent = base(i)
    if (!groups.has(parent)) groups.set(parent, [])
    groups.get(parent).push(i)
  }
  // The fit may leave less than 2 mm to the inside of the lips.
  // Allow space for backward travel of the lower lip in a broad smile.
  let front = -Infinity
  for (let id = 15609; id <= 17048; id++) if (tooth[id]) front = Math.max(front, rest[3 * id + 2])
  const setback = bound(front + 5.7 - rest[12275 * 3 + 2], 0, 5.7)
  const below = Math.max(0, setback - lowerArchInset(rest))
  const changes = []
  for (const ids of groups.values()) {
    const x = ids.reduce((s, i) => s + rest[3 * i], 0) / ids.length
    if (Math.abs(x) > 20) continue
    const tip = Math.min(...ids.map(y))
    const lateral = Math.abs(x) > 7 && Math.abs(x) < 14
    const offset = bound(central + (lateral ? 0.6 : 0) - tip, -2.35, 1.4)
    for (const id of ids) {
      const t = bound(1 - (y(id) - tip - 3) / 6, 0, 1)
      changes.push([id * 3, bound((rest[id * 3] - x) * 0.119, -0.45, 0.45) * t, offset * t])
    }
  }
  // Register the arches once at rest. Some reconstructed upper
  // incisors lie almost entirely behind the inner border of the lip.
  const extension = bound(y(12275) - 1.52 - (central + upperShift), -0.94, 0)

  // Give the front cutting edges a shallow arc. Center on
  // the lower incisors, blending out before the back teeth.
  const lowerEdges = []
  for (let i = 13236; i <= 14675; i++) {
    if (!tooth[i]) continue
    const x = Math.abs(rest[3 * i])
    const edge = bound(1 - (lower - y(i) - 0.75) / 5.1, 0, 1)
    const bend = bound((x - 3.2) / 10.8, 0, 1)
    const fade = bound((23 - x) / 7.5, 0, 1)
    if (edge * fade > 0) lowerEdges.push([3 * i + 1, edge * fade * (0.56 - 1.12 * bend)])
  }
  const place = (pos, weight, align, driven) => {
    const amount = weight * align
    for (const [j, dy] of lowerEdges) pos[j] += dy * driven
    for (let i = 15609; i <= 17048; i++) pos[3 * i + 2] -= weight * setback
    for (let i = 13236; i <= 14675; i++) pos[3 * i + 2] -= weight * below
    for (let i = 14676; i <= 15608; i++) pos[3 * i + 2] -= weight * setback
    for (let i = 15609; i <= 17048; i++) pos[3 * i + 1] += amount * upperShift + driven * extension
    for (let i = 13236; i <= 14675; i++) pos[3 * i + 1] += amount * lowerShift
    for (const [i, dx, dy] of changes) {
      pos[i] += weight * dx
      pos[i + 1] += weight * dy
    }
  }
  const fitted = rest.slice()
  place(fitted, 1, 1, 1)
  const chin = lowerArchInset(rest)
  // Some short lower lips fold back just above the canine. Project
  // both sides onto the inward slope of the chin crease, allowing
  // for lip travel when the corners retract. Set the arch once in
  // rest space, before fitting the opposite cutting edges.
  const crease = (tip, fold) => {
    const run = rest[tip * 3 + 2] - rest[fold * 3 + 2] - chin
    const rise = y(tip) - y(fold)
    return 0.68 * run - rise
  }
  const intrusion = Math.max(crease(13618, 11871), crease(14100, 5743))
  const retreat = bound((intrusion + 0.26) / 0.68, 0, 5.2)
  const contour = []
  for (const top of [true, false]) {
    const first = top ? 15609 : 13236
    for (let i = first; i < first + 1440; i++) {
      const x = Math.abs(fitted[3 * i])
      const side = bound((x - 6) / 9, 0, 1)
      // A shallow fold also needs space near the sides of the
      // lower lip as it stretches back over the teeth.
      const dz = -(top ? 1.09 + 2.1 * side : 2.25 + 1.66 * side + chin * 0.12 * side + retreat)
      fitted[3 * i + 2] += dz - (top ? 0 : chin)
      contour.push([i, dz, top])
    }
  }
  const separate = clearance(fitted, tooth, triangles)
  const offsets = contour.map(([i, dz, top]) => [3 * i + 1, (top ? 0.46 : -0.54) * separate(i), dz])
  return (pos, weight, align, driven = weight) => {
    place(pos, weight, align, driven)
    for (const [k, dy, dz] of offsets) {
      pos[k] += driven * dy
      pos[k + 1] += driven * dz
    }
  }
}

// Sample the cutting surfaces looking along the bite axis. The two
// arches can overlap in a front view without touching one another.
// Estimate separation only where their footprints meet in depth.
function clearance(p, tooth, triangles) {
  const pitch = 0.32
  const size = 192
  const lo = new Float32Array(size * size).fill(-Infinity)
  const hi = new Float32Array(size * size).fill(Infinity)
  const z0 = p[3 * 12275 + 2] - 43
  const X = (i) => p[i * 3] / pitch + size / 2
  const Z = (i) => (p[i * 3 + 2] - z0) / pitch
  const Y = (i) => p[i * 3 + 1]
  for (let t = 0; t < triangles.length; t += 3) {
    const a = triangles[t],
      b = triangles[t + 1],
      c = triangles[t + 2]
    if (!tooth[a] || !tooth[b] || !tooth[c]) continue
    const top = a >= 15609 && a <= 17048
    if (!top && (a < 13236 || a > 14675)) continue
    const x = X(a),
      z = Z(a),
      u = X(b) - x,
      v = Z(b) - z,
      s = X(c) - x,
      r = Z(c) - z
    const det = u * r - v * s
    if (Math.abs(det) < 1e-6) continue
    const left = Math.max(0, Math.ceil(x + Math.min(0, u, s)))
    const right = Math.min(size - 1, Math.floor(x + Math.max(0, u, s)))
    const front = Math.min(size - 1, Math.floor(z + Math.max(0, v, r)))
    const back = Math.max(0, Math.ceil(z + Math.min(0, v, r)))
    for (let i = left; i <= right; i++)
      for (let j = back; j <= front; j++) {
        const f = ((i - x) * r - (j - z) * s) / det
        const g = ((j - z) * u - (i - x) * v) / det
        if (f < 0 || g < 0 || f + g > 1) continue
        const y = Y(a) + f * (Y(b) - Y(a)) + g * (Y(c) - Y(a))
        const h = i + size * j
        if (top) hi[h] = Math.min(hi[h], y)
        else lo[h] = Math.max(lo[h], y)
      }
  }
  // Keep the adjustment smooth across neighbouring crowns and
  // carry gingiva with them. The arch profile stays fixed in motion.
  const profile = new Float32Array(size)
  for (let h = 0; h < hi.length; h++)
    profile[h % size] = Math.max(profile[h % size], Math.min(5, lo[h] + 0.44 - hi[h]))
  for (let i = 1; i < size; i++) profile[i] = Math.max(profile[i], profile[i - 1] - 0.24 * pitch)
  for (let i = size - 2; i >= 0; i--)
    profile[i] = Math.max(profile[i], profile[i + 1] - 0.24 * pitch)
  return (i) => {
    const at = X(i)
    if (at < 0 || at >= size - 1) return 0
    const u = Math.floor(at),
      f = at - u
    return (
      (profile[u] * (1 - f) + profile[u + 1] * f) * Math.max(0, Math.min(1, (Z(i) * pitch - 1) / 8))
    )
  }
}

// Spread a change in the lip border into its own surface.
// Follow connected edges, not proximity through the closed seam.
export function lipSupport(triangles, canonical) {
  function neighborhood(seeds, depth) {
    const rings = new Map(seeds.map((i) => [i, 0]))
    for (let r = 1; r <= depth; r++) {
      for (let j = 0; j < triangles.length; j += 3) {
        const a = triangles[j],
          b = triangles[j + 1],
          c = triangles[j + 2]
        if (!(rings.get(a) < r || rings.get(b) < r || rings.get(c) < r)) continue
        for (const i of [a, b, c]) if (!rings.has(i)) rings.set(i, r)
      }
    }
    return rings
  }
  const rings = neighborhood(edges[1], canonical ? 9 : 4)
  const liftProfile = [1, 0.87, 0.46, 0.11, -0.07]
  const rollProfile = [0.14, 0.85, 1.54, 0.91, 0.36]
  const rim = Array.from(
    [...rings].filter(([, r]) => r < 5),
    ([i, r]) => [3 * i, liftProfile[r], rollProfile[r]],
  )
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  const upperSurface = [],
    surface = []
  if (canonical) {
    const upper = neighborhood(edges[0], 5)
    for (const [i, r] of upper) {
      const x = Math.abs(canonical[3 * i])
      const coverage = (1 - smooth(9, 21, x)) * smooth(97, 106, canonical[3 * i + 2])
      if (coverage) upperSurface.push([3 * i, coverage * [1, 0.98, 0.84, 0.62, 0.29, 0.09][r]])
    }

    for (const i of rings.keys()) {
      const a = 3 * i,
        x = Math.abs(canonical[a]),
        y = -canonical[a + 1],
        z = canonical[a + 2]
      const sx = x / 24
      // Along the outside of the lower lip, from the wet edge to
      // the mentolabial fold. Ignore the internal facing polygons.
      const d = (y - 69.3 - 1.45 * sx * sx) / Math.max(0.5, 1 - 0.51 * sx * sx)
      const coverage = (1 - smooth(10, 24, x)) * smooth(101, 108, z) * (1 - smooth(11, 20, d))
      if (!coverage || d < -3) continue
      const base = coverage * smooth(0.1, 7.5, d)
      const bulge = coverage * smooth(-0.65, 4, d) * (1 - smooth(6, 14, d))
      const edge = coverage * (1 - smooth(0.15, 7, d))
      surface.push([a, base, bulge, edge])
    }
  }
  return (p, w, amount, binding = false) => {
    const gap = p[12275 * 3 + 1] - 0.5 * (p[10706 * 3 + 1] + p[4578 * 3 + 1])
    const pull = Math.max(
      0,
      ((w.lower_lip_depressor_l || 0) + (w.lower_lip_depressor_r || 0)) * 0.5,
    )
    const active = amount * smooth(1.1, 5.5, gap) * (1 - smooth(13, 25, gap))
    // Partial closure rolls the upper lip over the incisor edges.
    const expression = binding ? 0 : amount
    const relax = expression * smooth(0.85, 3.4, gap) * (1 - smooth(3.4, 5.7, gap))
    if (relax)
      for (const [k, w] of upperSurface) {
        p[k + 1] -= w * relax * 1.63
        p[k + 2] += w * relax * 0.32
      }
    const lift = active * (0.1 + 0.96 * smooth(0.015, 0.285, pull))
    const open = smooth(0.15, 6.8, gap)
    const drive = expression * (1 - smooth(15, 28, gap))
    const press = drive * smooth(0.38, 2.9, gap) * (1 - smooth(3, 6.5, gap))
    const volume = drive * (0.55 + 0.45 * open)
    for (const [k, base, bulge, edge] of surface) {
      p[k + 1] += 0.21 * edge * press - volume * base * 2.03
      p[k + 2] += volume * bulge * 0.96 + press * edge * 0.28
    }
    if (!lift) return
    for (const [k, up, out] of rim) {
      const influence = lift * (1 - smooth(9, 29, Math.abs(p[k])))
      p[k + 1] += influence * up
      p[k + 2] += influence * out
    }
  }
}
