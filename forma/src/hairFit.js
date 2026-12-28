// The texture projection on the back of the GNM head has no landmark
// corrections. Recover the original perspective from those correspondences,
// including roll, so saved fits can use the same silhouette constraints.
import { Matrix3, Matrix4, Vector3, MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils

export function sourceView(rest, source, uv) {
  const system = Array.from({ length: 11 }, () => new Float64Array(12))
  let samples = 0
  for (let i = 0; i < rest.length; i += 9) {
    const z = (rest[i + 2] + source[i + 2]) / 100
    const y = (rest[i + 1] + source[i + 1]) / 100
    if (z >= -0.15 || y < -1) continue
    const x = (rest[i] + source[i]) / 100
    const u = uv[2 * i],
      v = uv[2 * i + 1]
    const rowA = [x, y, z, 1, 0, 0, 0, 0, -x * u, -y * u, -z * u, u]
    const rowB = [0, 0, 0, 0, x, y, z, 1, -x * v, -y * v, -z * v, v]
    for (let j = 0; j < 11; j++)
      for (let k = 0; k < 12; k++) system[j][k] += rowA[j] * rowA[k] + rowB[j] * rowB[k]
    samples++
  }
  if (samples < 30) return null
  for (let j = 0; j < 11; j++) {
    let k = j
    for (let i = j + 1; i < 11; i++) if (Math.abs(system[i][j]) > Math.abs(system[k][j])) k = i
    const row = system[k]
    system[k] = system[j]
    system[j] = row
    const pivot = row[j]
    if (Math.abs(pivot) < 1e-7) return null
    for (let i = j; i <= 11; i++) row[i] /= pivot
    for (let i = 0; i < 11; i++)
      if (i !== j) {
        const s = system[i][j]
        for (let n = j; n <= 11; n++) system[i][n] -= s * row[n]
      }
  }
  const [a, b, c, u, d, e, f, v, g, h, j] = system.map((r) => r[11])
  const transform = new Matrix3().set(a, b, c, d, e, f, g, h, j)
  if (!Number.isFinite(transform.determinant()) || Math.abs(transform.determinant()) < 1e-6)
    return null
  const m = transform.invert().elements.map((n) => (n * 100) / 512)
  const dx = Math.hypot(m[0], m[1], m[2])
  const dy = Math.hypot(m[3], m[4], m[5])
  if (Math.min(dx, dy) < 0.08 || Math.max(dx, dy) > 5 || u < 0 || u > 1 || v < 0 || v > 1)
    return null
  return {
    dx,
    dy,
    center: 512 * u,
    projection: new Matrix3().set(a, b, c, d, e, f, g, h, j),
    origin: [u, v],
    // The previous linear solve has already recovered the normalized
    // pinhole projection. Split out its centered focal length, rotation
    // and optical center to compare the render to the original camera.
    camera(width, height) {
      const forward = new Vector3(g, h, j)
      const up = new Vector3(0.5 * g - d, 0.5 * h - e, 0.5 * j - f).addScaledVector(
        forward,
        0.5 / height,
      )
      const right = new Vector3(a - 0.5 * g, b - 0.5 * h, c - 0.5 * j).addScaledVector(
        forward,
        -0.5 / width,
      )
      const fov = (Math.atan((0.5 * forward.length()) / up.length()) * 360) / Math.PI
      const center = new Vector3(u, v, 1).applyMatrix3(transform).multiplyScalar(-100)
      if (!(fov > 1 && fov < 145 && center.z > 115 && center.length() < 3800)) return null
      const back = forward.normalize().negate()
      const normal = new Vector3().crossVectors(right.normalize(), up.normalize())
      if (!(normal.dot(back) > 0.998 && Math.abs(back.dot(up)) < 0.001)) return null
      up.crossVectors(back, right).normalize()
      right.crossVectors(up, back).normalize()
      return { fov, matrix: new Matrix4().makeBasis(right, up, back).setPosition(center) }
    },
    project(x, y, z) {
      const depth = 1 + (g * x + h * y + j * z) * 0.01
      return [
        ((u + (a * x + b * y + c * z) * 0.01) * 512) / depth,
        ((v + (d * x + e * y + f * z) * 0.01) * 512) / depth,
        depth,
      ]
    },
    move(arr, i, x, y, depth) {
      for (let n = 0; n < 3; n++) arr[i + n] += depth * (x * m[n] + y * m[3 + n])
    },
  }
}

// Move the hair above the ear along the camera ray of its root.
// A shallow photo fit otherwise exposes a thin strip of scalp in a turn.
// Apply in the rest pose, before the final clearance against the GNM skin.
export function deepenCrop(grid, i, view, weight) {
  if (!weight || !view?.move) return
  const x = grid[i],
    y = grid[i + 1],
    z = grid[i + 2]
  const amount =
    weight *
    smoothstep(Math.abs(x), 23, 57) *
    smoothstep(y, -4, 34) *
    (1 - smoothstep(y, 69, 105)) *
    smoothstep(z, -100, -57) *
    (1 - smoothstep(z, -27, 14))
  if (!amount) return
  const [u, v, d0] = view.project(x, y, z)
  grid[i + 2] -= 12 * amount
  const [a, b, d] = view.project(x, y, grid[i + 2])
  if (d > 0.2 && d0 > 0.2) {
    view.move(grid, i, u - a, v - b, d)
    // A grazing camera can require an excessive sideways correction.
    const length = Math.hypot(grid[i] - x, grid[i + 1] - y, grid[i + 2] - z)
    if (length <= 16 * amount) return
    if (Number.isFinite(length)) {
      const scale = (16 * amount) / length
      grid[i] = x + (grid[i] - x) * scale
      grid[i + 1] = y + (grid[i + 1] - y) * scale
      grid[i + 2] = z + (grid[i + 2] - z) * scale
      return
    }
  }
  grid[i] = x
  grid[i + 1] = y
  grid[i + 2] = z
}

// A smoothed upper envelope along each camera axis. The mesh sampler has
// gaps between meridians, while the mask has fine hairs several pixels wide.
// Reject isolated detections and leave image crops unconstrained.
function smooth(profile, index, radius) {
  const at = Math.round(index)
  let w = 0,
    v = 0
  for (let i = Math.max(0, at - radius); i <= Math.min(511, at + radius); i++) {
    const entry = profile[i]
    if (!Number.isFinite(entry)) continue
    const weight = 1 - ((index - i) / (radius + 1)) ** 2
    w += weight
    v += weight * entry
  }
  return w < radius * 0.28 ? NaN : v / w
}

function envelopes() {
  return Array.from({ length: 3 }, () => new Float32Array(512).fill(Infinity))
}

function put(s, x, y) {
  const u = Math.round(x),
    v = Math.round(y)
  if (u >= 0 && u < 512) s[0][u] = Math.min(y, s[0][u])
  if (v >= 0 && v < 512) {
    s[1][v] = Math.min(x, s[1][v])
    s[2][v] = Math.min(511 - x, s[2][v])
  }
}

function offset(i, sample, camera, target, scale, margin, range) {
  const a = smooth(camera[i], sample, 17)
  const b = smooth(target[i], sample, 17)
  if (!Number.isFinite(a + b) || b < 1.5 || a < -8) return [0, 0]
  const crop = smoothstep(b, 1.5, 14) * (1 - smoothstep(sample, 474, 512))
  return [(clamp((b - a) * scale + margin, -range * 0.48, range) / scale) * crop, a]
}

// Adjust full 3D guide positions before making the normal field, root
// strips and filaments. There is no mask on the output framebuffer.
export function fitOutline(grid, mask, view, long, crop = 0, sides) {
  if (!view) return
  const target = envelopes(),
    camera = envelopes()
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++) {
      const i = y * 512 + x
      if (mask[i] > 137 && (mask[i + 1] > 95 || mask[i - 1] > 95)) put(target, x + 0.5, y + 0.5)
    }
  const projected = new Float32Array(grid.length / 2)
  for (let i = 0; i < grid.length; i += 6) {
    const p = view.project(grid[i], grid[i + 1], grid[i + 2])
    if (p[2] < 0.34 || p[2] > 2.5 || !p.every(Number.isFinite)) return
    projected.set(p, i / 2)
    // Splat each sample outward along a few adjacent rows. Near a
    // grazing angle the furthest sample is often between two rows.
    for (let j = -2; j <= 2; j++) {
      put(camera, p[0] + j, p[1])
      put(camera, p[0], p[1] + j)
    }
  }
  const { dx, dy } = view
  for (let i = 0; i < grid.length; i += 6) {
    const k = i / 2,
      x = projected[k],
      y = projected[k + 1],
      z = projected[k + 2]
    const high = grid[i + 1],
      side = Math.abs(grid[i])
    const right = x >= view.center,
      ix = right ? 511 - x : x
    // A close crop has fewer fibers outside the volume. Use more of
    // the observed outline and keep the matte near its image position.
    const [up, top] = offset(0, x, camera, target, dy, long ? 3.91 : 2.12 - 2.5 * crop, 10)
    const [inset, edge] = offset(
      right ? 2 : 1,
      y,
      camera,
      target,
      dx,
      long ? 2.24 + 1.1 * smoothstep(high, 35, 82) : 3.08 - 1.42 * crop * smoothstep(high, 25, 66),
      long ? 11 : 6,
    )
    const crown = smoothstep(high, 56, 98) * (1 - smoothstep(side, 43, 85))
    const lateral =
      smoothstep(side, 37, 77) *
      (1 - smoothstep(high, 83, 124)) *
      (long ? 1 : smoothstep(high, 11, 34))
    const vy = up * crown * (1 - smoothstep((y - top) * dy, 0, 33))
    const vx = inset * lateral * (right ? -1 : 1) * (1 - smoothstep((ix - edge) * dx, 0, 31))
    view.move(grid, i, vx, vy, z)
    // Sample the fringe at the projected position of the actual surface.
    // Allow a little room for the fine hairs that cross its inner boundary.
    // At the crown the generic coverage cap can sit across the
    // visible forehead. Use the measured inner contour on the near
    // slope of a close crop, retaining full coverage above it.
    if (crop > 0) {
      const slope = smoothstep(grid[i + 2], 25, 63) * smoothstep(high, 30, 66)
      const facing = 0.98 * slope * (1 - smoothstep(high, 90, 111))
      grid[i + 5] += crop * Math.max(0, facing - grid[i + 5])
    }
    const front = smoothstep(grid[i + 5], 0.28, 0.66) * smoothstep(high, -10, 38)
    const insetMM = long ? 3.2 : 6.86 - 5.4 * crop
    const u = x + vx - (Math.tanh(grid[i] * 0.033) * insetMM) / dx
    const v = y + vy + (smoothstep(high, 35, 77) * insetMM) / dy
    grid[i + 3] += front * (u / 512 - grid[i + 3])
    grid[i + 4] += front * (v / 512 - grid[i + 4])
  }
  if (sides) sides.push(target[1], target[2])
  return target[0]
}

// Check the completed cap against the input. The silhouette can retreat
// when the roots are seated on the GNM scalp after the initial outline fit.
export function raiseCrown(grid, view, profile, weight) {
  if (!profile || !weight || !view?.move || !(view.dy > 0 && Number.isFinite(view.dy))) return
  let peak = -Infinity,
    moved = false
  const shell = new Float32Array(512).fill(Infinity)
  const pos = new Float32Array(grid.length / 2)
  for (let i = 0; i < grid.length; i += 6) {
    peak = Math.max(peak, grid[i + 1])
    if (grid[i + 1] < 66 || Math.abs(grid[i]) > 51 + 15) continue
    const [u, v, d] = view.project(grid[i], grid[i + 1], grid[i + 2])
    if (!(d > 0.34 && d < 2.5 && Number.isFinite(u + v))) return
    pos.set([u, v, d], i / 2)
    const j = Math.round(u)
    if (j >= 0 && j < 512) shell[j] = Math.min(shell[j], v)
  }
  // Leave room for the fibers and ignore any clipped or unsupported top.
  const lift = new Float32Array(512)
  for (let j = 0; j < 512; j++) {
    const top = smooth(profile, j, 15)
    const y = smooth(shell, j, 15)
    if (!Number.isFinite(top + y) || top < 2 || y < 0) continue
    const gap = (y - top) * view.dy
    lift[j] = smoothstep(top, 2, 16) * clamp((gap - 5.5) * 0.83, 0, 2.91)
  }
  for (let i = 0; i < grid.length; i += 6) {
    const offset = i / 2,
      depth = pos[offset + 2]
    if (!depth) continue
    const u = pos[offset],
      j = Math.floor(u)
    if (j < 0 || j >= 511) continue
    const amount =
      weight *
      smoothstep(grid[i + 1], 66, 99) *
      (1 - smoothstep(Math.abs(grid[i]), 9, 51)) *
      (1 - smoothstep(grid[i + 2], 21, 55))
    const up = amount * (lift[j] + (u - j) * (lift[j + 1] - lift[j]))
    if (up > 0) {
      view.move(grid, i, 0, -up / view.dy, depth)
      moved = true
    }
  }
  if (moved) return peak
}

// A close crop follows the skull with only a few millimetres to spare.
// Constrain the added height after fitting to the photograph. Move the
// inner matte with the shell so that the edge does not slide down the face.
export function clipCrown(grid, rest, view, crop, combed = 0) {
  if (!crop || !rest || !view) return
  let apex = -Infinity,
    scalp = -Infinity
  for (let i = 1; i < grid.length; i += 6) apex = Math.max(apex, grid[i])
  for (let i = 1; i < rest.length; i += 3) scalp = Math.max(scalp, rest[i])
  // Coherent shafts lie flat and cover less of the projected
  // outline than the loops of a coiled cut. Keep more of the
  // measured silhouette in the body of straight short hair.
  const height = clamp(apex - scalp - 6.1 - 5.91 * combed, 0, 8) * crop
  for (let i = 0; i < grid.length; i += 6) {
    const x = grid[i],
      y = grid[i + 1],
      z = grid[i + 2]
    const side = Math.abs(x)
    const upper = smoothstep(y, scalp - 32, scalp + 6) * (1 - smoothstep(z, 28, 70))
    const sidewall = smoothstep(side, 41, 87) * smoothstep(y, 2, 43)
    const drop = (height - 2.82 * combed * (1 - smoothstep(side, 17, 52)) * crop) * upper
    grid[i + 1] -= drop
    grid[i] -= Math.sign(x) * sidewall * crop * 4.24 * (1 - smoothstep(z, 16, 50))
    const front = crop * smoothstep(z, 9, 46) * smoothstep(y, 5, 49)
    if (!front) continue
    const temple = smoothstep(side, 18, 50) * (1 - smoothstep(side, 51, 74))
    const crown = smoothstep(y, 48, 83)
    const scallop =
      1.49 * Math.sin(0.154 * x + 0.8) +
      0.75 * Math.sin(0.418 * x - 0.65) +
      0.48 * Math.sin(0.83 * x + 0.41 * y)
    const rise = crown * (-0.69 + 2.81 * combed + (4.56 + 0.04 * combed) * temple + 1.42 * scallop)
    const retreat =
      smoothstep(side, 42, 73) * (4.38 + 1.42 * combed + 1.55 * Math.sin(0.28 * y - 0.13 * x))
    grid[i + 3] -= (front * Math.sign(x) * retreat) / (512 * view.dx)
    grid[i + 4] += (front * (rise + drop)) / (512 * view.dy)
  }
}

// Estimate local scalp radius in the forward hemisphere. The GNM points
// are irregularly distributed, so average contributions on angular bins.
function skullField(rest) {
  const size = 88
  const radius = new Float32Array(size * size)
  const mass = new Float32Array(size * size)
  for (let i = 0; i < rest.length; i += 3) {
    const x = rest[i],
      y = rest[i + 1] - 15,
      z = rest[i + 2] + 3
    if (y < -20 || z < 3) continue
    const length = Math.hypot(x, y, z)
    if (length < 48) continue
    const a = 44 + Math.atan2(x, z) * 26,
      b = 20 + Math.asin(y / length) * 40
    for (let j = Math.round(b) - 4; j <= Math.round(b) + 4; j++)
      for (let k = Math.round(a) - 4; k <= Math.round(a) + 4; k++) {
        if (j < 0 || k < 0 || k >= size || j >= size) continue
        const w = Math.max(0, 1 - ((a - k) ** 2 + (b - j) ** 2) / 21) ** 3
        const q = size * j + k
        mass[q] += w
        radius[q] += w * length
      }
  }
  for (let i = 0; i < radius.length; i++) if (mass[i] > 0) radius[i] /= mass[i]
  return (x, y, z, r) => {
    const a = 44 + Math.atan2(x, z) * 26,
      b = 20 + Math.asin(y / r) * 40
    const i = Math.floor(a),
      j = Math.floor(b)
    if (i < 0 || j < 0 || i >= size - 1 || j >= size - 1) return 0
    const k = j * size + i
    if (Math.min(mass[k], mass[k + 1], mass[k + size], mass[k + size + 1]) < 0.001) return 0
    return (
      (1 - b + j) * ((1 - a + i) * radius[k] + (a - i) * radius[k + 1]) +
      (b - j) * ((1 - a + i) * radius[k + size] + (a - i) * radius[k + size + 1])
    )
  }
}

// Pull the leading edge down toward the fitted skull and leave the body
// of the hairstyle full. Work in rest space for stable oblique views.
export function seatRoots(grid, mask, long, rest, view, crop = 0) {
  if (!rest || !view) return
  const boneAt = skullField(rest)
  const radius = clamp(Math.round((long ? 19 : 23) / view.dx), 6, 65)
  for (let i = 0; i < grid.length; i += 6) {
    const x = grid[i],
      y = grid[i + 1] - 15,
      z = grid[i + 2] + 3
    if (y < -5 || z < 12) continue
    const r = Math.hypot(x, y, z),
      bone = boneAt(x, y, z, r)
    if (!bone) continue
    const inset = clamp((r - bone - 3.2) / r, 0, 0.19)
    const scalp = view.project(x * (1 - inset), y * (1 - inset) + 15, z * (1 - inset) - 3)
    const u = Math.floor(
      long ? grid[i + 3] * 512 : scalp[0] - (Math.tanh(x * 0.033) * 5.75) / view.dx,
    )
    const v = Math.floor(
      long ? grid[i + 4] * 512 : scalp[1] + (smoothstep(y + 15, 35, 77) * 4.9) / view.dy,
    )
    let count = 0,
      sum = 0
    for (let sy = -4; sy <= 4; sy++)
      for (let sx = -4; sx <= 4; sx++) {
        if (sx * sx + sy * sy > 16) continue
        const a = u + Math.round((sx * radius) / 4),
          b = v + Math.round((sy * radius * view.dx) / view.dy / 4)
        if (a < 0 || a > 511 || b < 0 || b > 511) continue
        sum += mask[b * 512 + a] / 255
        count++
      }
    if (!count) continue
    const edge = 1 - smoothstep(sum / count, long ? 0.58 : 0.54, 0.99)
    if (!edge) continue
    const near =
      smoothstep(y, -5, long ? 31 : 19) *
      smoothstep(z, 12, 44) *
      Math.max(smoothstep(grid[i + 5], 0.21, 0.55), smoothstep(z, 35, 65) * smoothstep(y, 36, 68))
    const move =
      (near * edge * clamp((r - bone - (long ? 2.8 : 1.83)) * (long ? 0.935 : 0.939), 0, 19)) / r
    grid[i] -= move * x
    grid[i + 1] -= move * y
    grid[i + 2] -= move * z
    if (!long) {
      const [u, v] = view.project(grid[i], grid[i + 1], grid[i + 2])
      grid[i + 3] +=
        near * ((u - (Math.tanh(x * 0.033) * (5.96 - 4.34 * crop)) / view.dx) / 512 - grid[i + 3])
      grid[i + 4] +=
        near *
        ((v + ((4.97 - 4.95 * crop) * smoothstep(y + 15, 35, 77)) / view.dy) / 512 - grid[i + 4])
    }
  }
}

// Estimate where the ends over the chest taper away. A broad run of hair
// at the lower crop edge tells us nothing about length beyond the frame.
export function tipShift(mask, view) {
  if (!view) return [0, 0]
  return [-1, 1].map((side) => {
    let peak = 0,
      last = 0,
      tail = 0
    const widths = new Float32Array(512)
    const anchor = clamp(Math.round(view.center), 100, 412)
    for (let y = 310; y < 512; y++) {
      for (let x = anchor; x >= 0 && x < 512; x += side) if (mask[y * 512 + x] > 146) widths[y]++
      peak = Math.max(peak, widths[y])
      if (y >= 500) tail += widths[y] / 12
    }
    if (peak < 20 || tail > peak * 0.45) return 0
    for (let y = 310; y < 512; y++) if (widths[y] > peak * 0.36) last = y
    const x = side * 92
    const a = view.project(x, -125, 106)[1],
      b = view.project(x, -175, 106)[1]
    if (b - a < 10 || !last) return 0
    const end = 125 + (50 * (last - a)) / (b - a)
    return clamp(223 - end, 0, 104) * (1 - smoothstep(tail / peak, 0.14, 0.45))
  })
}

// Outline fitting moves some lateral samples inside the skull. Build a pair
// of 1 mm side projections from the actual GNM triangles after fitting.
// Reject the pinnae so the hair continues behind the ears.
export function clearScalp(grid, skin) {
  if (!skin) return
  const xyz = skin.attributes.rest.array,
    idx = skin.index.array,
    ears = skin.attributes.earRegion?.array
  const w = 225,
    h = 102,
    n = w * h
  const field = new Float32Array(2 * n)
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t],
      j = idx[t + 1],
      k = idx[t + 2]
    if (ears && (ears[i] || ears[j] || ears[k])) continue
    const a = i * 3,
      b = j * 3,
      c = k * 3
    const ax = xyz[a],
      bx = xyz[b],
      cx = xyz[c]
    if (Math.max(Math.abs(ax), Math.abs(bx), Math.abs(cx)) < 36) continue
    const z0 = xyz[a + 2] + 112,
      y0 = xyz[a + 1] + 14
    const zv = xyz[b + 2] - xyz[a + 2],
      yv = xyz[b + 1] - xyz[a + 1]
    const zu = xyz[c + 2] - xyz[a + 2],
      yu = xyz[c + 1] - xyz[a + 1]
    const d = zv * yu - yv * zu
    if (Math.abs(d) < 1e-5) continue
    const x0 = Math.max(0, Math.ceil(z0 + Math.min(0, zv, zu)))
    const x1 = Math.min(w - 1, Math.floor(z0 + Math.max(0, zv, zu)))
    const bottom = Math.min(h - 1, Math.floor(y0 + Math.max(0, yv, yu)))
    for (let y = Math.max(0, Math.ceil(y0 + Math.min(0, yv, yu))); y <= bottom; y++)
      for (let x = x0; x <= x1; x++) {
        const v = ((x - z0) * yu - (y - y0) * zu) / d,
          u = (zv * (y - y0) - yv * (x - z0)) / d
        if (Math.min(1 - u - v, u, v) < -0.0001) continue
        const at = (1 - u - v) * ax + u * cx + v * bx
        const p = (at > 0 ? n : 0) + w * y + x
        field[p] = Math.max(field[p], Math.abs(at))
      }
  }
  const reach = (x, y, z) => {
    if (Math.abs(x) < 36 || y < -12 || y > 85 || Math.abs(z) > 109) return 0
    const r = Math.floor(y + 14),
      c = Math.floor(z + 112),
      at = (x > 0 ? n : 0) + r * w + c
    const v = y + 14 - r,
      u = z + 112 - c
    const depth =
      (1 - v) * ((1 - u) * field[at] + u * field[at + 1]) +
      v * ((1 - u) * field[at + w] + u * field[at + w + 1])
    return depth
  }
  for (let i = 0; i < grid.length; i += 6) {
    const x = grid[i],
      y = grid[i + 1],
      z = grid[i + 2]
    const depth = reach(x, y, z)
    if (!depth) continue
    const margin = depth + 1.32 - Math.abs(x)
    const side =
      smoothstep(Math.abs(x), 36, 58) * smoothstep(y, -12, 9) * (1 - smoothstep(y, 54, 85))
    grid[i] += Math.sign(x) * side * Math.min(7, 0.5 * (margin + Math.hypot(margin, 0.32)))
  }
  return reach
}

// Interpolate radial distance over the upper GNM skull. Project directions
// onto one disk so that all meridians share a smooth pole at the vertex.
export function upperScalp(rest) {
  const n = 65,
    grid = new Float32Array(n * n),
    mass = new Float32Array(n * n)
  for (let k = 0; k < rest.length; k += 3) {
    let x = rest[k],
      y = rest[k + 1] - 15,
      z = rest[k + 2] + 3
    if (y < 8) continue
    const r = Math.hypot(x, y, z)
    if (r < 61 || r > 144) continue
    const a = 32 + (30 * x) / (r + y),
      b = 32 + (30 * z) / (r + y)
    for (let j = Math.max(0, Math.ceil(b - 4)); j <= Math.min(n - 1, b + 4); j++) {
      for (let i = Math.max(0, Math.ceil(a - 4)); i <= Math.min(n - 1, a + 4); i++) {
        const w = Math.max(0, 1 - ((i - a) ** 2 + (j - b) ** 2) / 16) ** 3
        grid[j * n + i] += w * r
        mass[j * n + i] += w
      }
    }
  }
  for (let k = 0; k < grid.length; ++k) if (mass[k]) grid[k] /= mass[k]
  return (x, y, z, r) => {
    const a = 32 + (30 * x) / (r + y),
      b = 32 + (30 * z) / (r + y),
      i = Math.floor(a),
      j = Math.floor(b)
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0
    const k = j * n + i
    if (Math.min(mass[k], mass[k + 1], mass[k + n], mass[k + n + 1]) < 0.01) return 0
    const u = a - i,
      v = b - j
    return (
      (1 - v) * ((1 - u) * grid[k] + u * grid[k + 1]) +
      v * ((1 - u) * grid[k + n] + u * grid[k + n + 1])
    )
  }
}

// Compare the observed central outline against the projected GNM scalp.
// Ignore columns cut off at the photo edge or lacking a run of hair.
// Only pull close cuts toward the skull. Leave fuller styles free.
export function shapeCrop(grid, mask, view, rest, crop, weight, scalp) {
  if (!view || !rest || weight < 0.001 || !(view.dx > 0 && view.dy > 0)) return
  const bone = new Float32Array(512).fill(Infinity)
  for (let k = 0; k < rest.length; k += 3) {
    if (rest[k + 1] < 60) continue
    const [u, v, d] = view.project(rest[k], rest[k + 1], rest[k + 2])
    if (!Number.isFinite(u + v + d) || d < 0.34 || d > 2.5) return
    for (let i = Math.max(0, Math.round(u) - 2); i <= Math.min(511, Math.round(u) + 2); i++)
      bone[i] = Math.min(bone[i], v)
  }
  const samples = []
  const center = Math.round(view.center),
    rad = Math.round(23 / view.dx)
  if (!Number.isFinite(center + rad) || rad < 1 || center - rad < 2 || center + rad > 509) return
  for (let i = center - rad; i <= center + rad; ++i) {
    const cut = smooth(bone, i, 6)
    if (!Number.isFinite(cut)) continue
    for (let j = 0; j < Math.min(cut, 510); j++) {
      const k = j * 512 + i
      if (
        mask[k] > 144 &&
        mask[k + 512] > 136 &&
        mask[k + 1024] > 123 &&
        mask[k + 1] > 108 &&
        mask[k - 1] > 108
      ) {
        if (j > 3) samples.push((cut - j - 0.5) * view.dy)
        break
      }
    }
  }
  if (samples.length < 1.24 * rad) return
  samples.sort((a, b) => a - b)
  const length = samples[Math.floor(samples.length * 0.5)]
  weight *= crop + (1 - crop) * 0.48 * (1 - smoothstep(length, 23, 30))
  if (!weight) return
  const height = clamp(0.67 * length - 4.3 + (1 - crop) * 1.7, 4, 14)
  for (let k = 0; k < grid.length; k += 6) {
    const x = grid[k],
      y = grid[k + 1] - 15,
      z = grid[k + 2] + 3
    if (y <= 16 || z >= 77) continue
    const r = Math.hypot(x, y, z)
    const radius = scalp(x, y, z, r)
    if (!radius) continue
    const fade =
      smoothstep(y, 16, 68) *
      (1 - smoothstep(z, 15, 75)) *
      (crop + (1 - crop) * smoothstep(y, 61, 93))
    const depth =
      height * (0.68 + 0.32 * smoothstep(y / r, 0.54, 0.98)) + 2.1 * smoothstep(z, -16, 33)
    // Estimate the length behind the ears from the visible crown.
    // The source camera sees the sides at grazing incidence, leaving the
    // unseen occiput less constrained than the front of the cut.
    const rear = crop * (1 - smoothstep(z, -66, -17)) * (1 - smoothstep(y, 68, 105))
    const extra = clamp(length * 0.56 - 1, 0, 9) * rear
    const delta = (clamp(radius + depth + extra - r, -9, 9 + extra) * weight * fade * 0.87) / r
    grid[k] += x * delta
    grid[k + 1] += y * delta
    grid[k + 2] += z * delta
  }
}

// Keep short curls at the hairline above the skin even when the fitted
// volume meets the forehead at a grazing angle.
export function clearFringe(grid, scalp, weight, mask) {
  for (let i = 0; i < grid.length; i += 6) {
    const x = grid[i],
      y = grid[i + 1] - 15,
      z = grid[i + 2] + 3
    const region = weight * smoothstep(y, 9, 37) * smoothstep(z, 18, 41)
    if (!region) continue
    const r = Math.hypot(x, y, z)
    const d = scalp(x, y, z, r)
    if (!d) continue
    const u = Math.floor(grid[i + 3] * 512),
      v = Math.floor(grid[i + 4] * 512)
    const facing = smoothstep(z, 26, 44) * smoothstep(grid[i + 5], 0.1, 0.67)
    let mass = 0,
      n = 0
    for (let b = -12; b <= 12; b += 4)
      for (let a = -12; a <= 12; a += 4) {
        if (u + a < 0 || u + a > 511 || v + b < 0 || v + b > 511) continue
        const w = Math.max(0, 1 - (a * a + b * b) / 200)
        mass += (mask[(v + b) * 512 + u + a] * w) / 255
        n += w
      }
    const edge = n ? 1 - smoothstep(mass / n, 0.55, 0.997) : 0
    const gap = d - r + 2.5
    const lift = 0.5 * (gap + Math.hypot(gap, 0.67))
    const shift = lift + facing * edge * (d - r + 0.82 - lift)
    const delta = (clamp(shift, -8, 8) * region) / r
    grid[i] += delta * x
    grid[i + 1] += delta * y
    grid[i + 2] += delta * z
  }
}

// Fit the sides again after the roots have been seated on the head.
// The first envelope is measured on the unseated predictions. Short
// cuts can lose more volume than the flyaway strands can cover.
export function fitTemples(grid, view, sides, strength) {
  if (!view?.origin || sides.length !== 2 || strength <= 0) return
  const { dx, dy } = view
  if (!(dx > 0 && dy > 0)) return
  const projected = new Float32Array(grid.length / 2)
  const camera = envelopes()
  for (let i = 0; i < grid.length; i += 6) {
    const p = view.project(grid[i], grid[i + 1], grid[i + 2])
    if (!p.every(Number.isFinite) || p[2] < 0.34 || p[2] > 2.5) return
    projected.set(p, i / 2)
    for (let m = -2; m <= 2; m++) put(camera, p[0], p[1] + m)
  }
  // Reject cropped sides and isolated hair mask errors. Use a robust
  // estimate over the visible temple, not the most distant strand.
  const corrections = sides.map((edge, j) => {
    const offsets = []
    for (let y = 1; y < 511; y++) {
      const h = (view.origin[1] * 512 - y) * dy
      if (h < 22 || h > 76 || edge[y] < 5 || !Number.isFinite(edge[y])) continue
      const b = smooth(camera[j + 1], y, 5)
      const a = smooth(edge, y, 5)
      if (!Number.isFinite(a + b) || a < 7 || b < 0) continue
      offsets.push((b - a) * dx)
    }
    if (offsets.length < 12 || offsets.length * dy < 24) return 0
    offsets.sort((a, b) => a - b)
    const median = offsets[Math.floor(offsets.length * 0.5)]
    const supported = offsets[Math.floor(offsets.length * 0.25)]
    // Reserve the outer few millimeters for the loose curls.
    return strength * clamp((median - 3.85) * 0.62, 0, 3.1) * smoothstep(supported, 3.8, 5.8)
  })
  if (!corrections[0] && !corrections[1]) return
  for (let i = 0; i < grid.length; i += 6) {
    const k = i / 2,
      x = grid[i],
      y = grid[i + 1],
      z = grid[i + 2]
    const j = +(projected[k] >= view.center)
    const offset = corrections[j]
    if (!offset || x * (2 * j - 1) < 31) continue
    const side = smoothstep(Math.abs(x), 31, 68)
    const level = smoothstep(y, -2, 30) * (1 - smoothstep(y, 64, 102))
    const arc = smoothstep(z, -76, -27) * (1 - smoothstep(z, 0, 43))
    const shift = (2 * j - 1) * offset * side * level * arc
    view.move(grid, i, shift / dx, 0, projected[k + 2])
  }
}

// Follow the measured transition through the front of the cut.
// Grow the coat away from the skull over a short distance behind
// the hairline. Both contour extraction and curl placement use it.
export function rollFringe(grid, mask, skull, amount) {
  if (!skull || !mask || amount < 0.001) return
  for (let i = 0; i < grid.length; i += 6) {
    const x = grid[i],
      y = grid[i + 1] - 15,
      z = grid[i + 2] + 3
    const weight =
      amount *
      smoothstep(y, 23, 47) *
      smoothstep(z, 44, 72) *
      (1 - smoothstep(Math.abs(x), 35, 58)) *
      smoothstep(grid[i + 5], 0.39, 0.84)
    if (!weight) continue
    const r = Math.hypot(x, y, z),
      base = skull(x, y, z, r)
    if (!base) continue
    const u = Math.round(grid[i + 3] * 512),
      v = Math.round(grid[i + 4] * 512)
    if (u < 4 || u > 507 || v < 2 || v > 478) continue
    // Average a narrow column ahead of the measured vertex.
    let depth = 0
    for (let t = 0; t < 27; t += 2) {
      const k = u + 512 * (v + t)
      depth += smoothstep(mask[k - 3] + 2 * mask[k] + mask[k + 3], 570, 960)
    }
    const fade = 1 - smoothstep(depth, 1.1, 10)
    const sink = clamp(r - base - 1.1, 0, 9)
    const bend = (weight * fade * sink) / r
    grid[i] -= x * bend
    grid[i + 1] -= y * bend
    grid[i + 2] -= z * bend
  }
}
