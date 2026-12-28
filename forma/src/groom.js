import { fillPigment } from './follicles.js'
import { strandPreview } from './strandPreview.js'
import * as T from 'three'

// Each whisker is a rigid curve in the moving tangent plane of the
// underlying skin triangle. The two sides of the ribbon share one
// centerline, tangent and normal. Its radius stays in rest millimeters.
function bindWhiskers(g, skin, roots, stride, neutral) {
  const attr = g.attributes
  const points = attr.position.array
  const rest = attr.rest.array
  const directions = attr.sweep.array
  const normals = attr.normal.array
  const baseTangent = directions.slice()
  const baseNormal = normals.slice()
  const u = new T.Vector3(),
    w = new T.Vector3(),
    v = new T.Vector3()
  const x = new T.Vector3(),
    y = new T.Vector3(),
    z = new T.Vector3()
  const r = new T.Matrix3(),
    basis = new T.Matrix3()
  const q = new T.Vector3()
  const loadFrame = (p, a, b, c) => {
    q.fromArray(p, a)
    u.fromArray(p, b).sub(q)
    v.fromArray(p, c).sub(q)
    w.crossVectors(u, v)
  }
  function rotation(live, a, b, c) {
    loadFrame(neutral, a, b, c)
    const uu = u.lengthSq(),
      area = w.length()
    if (uu < 1e-10 || area < 1e-7) return r.identity()
    const shear = u.dot(v) / uu
    const scale = uu / area
    x.copy(u).normalize()
    z.copy(w).normalize()
    y.crossVectors(z, x)
    basis.set(x.x, x.y, x.z, y.x, y.y, y.z, z.x, z.y, z.z)
    loadFrame(live, a, b, c)
    if (w.lengthSq() < area * area * 1e-6) return r.identity()
    w.normalize()
    // Orthogonalize the deformed axes symmetrically. After removing the
    // rest shear and aspect ratio the sum gives the polar rotation.
    v.addScaledVector(u, -shear).multiplyScalar(scale)
    u.add(q.crossVectors(v, w)).normalize()
    v.crossVectors(w, u)
    r.set(u.x, v.x, w.x, u.y, v.y, w.y, u.z, v.z, w.z)
    return r.multiply(basis)
  }
  // Software playback draws only a deterministic subset of the curves.
  // Build the subset in face order so adjacent strands share a transform.
  const full = roots
  const choose = g.preview
  let pending = false
  let subset
  if (choose) {
    choose(true)
    const { start, count } = g.drawRange
    const drawn = new Uint8Array(full.length / 7)
    for (let j = start; j < start + count; j++)
      drawn[Math.floor((g.index.array[j] * 3) / stride)] = 1
    choose(false)
    subset = []
    for (let k = 0; k < full.length; k += 7)
      if (drawn[k / 7]) {
        for (let j = k; j < k + 7; j++) subset.push(full[j])
      }
    g.preview = (on) => {
      // A pause or export may occur without any change of pose.
      if (!on && pending) g.follow()
      choose(on)
    }
  }
  return (quick = false) => {
    pending = quick && !!subset
    const roots = pending ? subset : full
    const live = skin.attributes.position.array
    let prior = -1
    const t = r.elements
    for (let k = 0; k < roots.length; k += 7) {
      const a = roots[k],
        b = roots[k + 1],
        c = roots[k + 2],
        start = roots[k + 6]
      // Seeding visits the roots of a triangle consecutively.
      if (prior < 0 || roots[prior] !== a || roots[prior + 1] !== b || roots[prior + 2] !== c) {
        rotation(live, a, b, c)
        prior = k
      }
      const f = roots[k + 3],
        h = roots[k + 4],
        j = roots[k + 5]
      const ax = f * neutral[a] + h * neutral[b] + j * neutral[c]
      const ay = f * neutral[a + 1] + h * neutral[b + 1] + j * neutral[c + 1]
      const az = f * neutral[a + 2] + h * neutral[b + 2] + j * neutral[c + 2]
      const bx = f * live[a] + h * live[b] + j * live[c]
      const by = f * live[a + 1] + h * live[b + 1] + j * live[c + 1]
      const bz = f * live[a + 2] + h * live[b + 2] + j * live[c + 2]
      for (let i = start, m = (start / 3) * 4; i < start + stride; i += 6, m += 8) {
        const px = rest[i] - ax,
          py = rest[i + 1] - ay,
          pz = rest[i + 2] - az
        points[i] = points[i + 3] = bx + t[0] * px + t[3] * py + t[6] * pz
        points[i + 1] = points[i + 4] = by + t[1] * px + t[4] * py + t[7] * pz
        points[i + 2] = points[i + 5] = bz + t[2] * px + t[5] * py + t[8] * pz
        const tx = baseTangent[m],
          ty = baseTangent[m + 1],
          tz = baseTangent[m + 2]
        directions[m] = directions[m + 4] = t[0] * tx + t[3] * ty + t[6] * tz
        directions[m + 1] = directions[m + 5] = t[1] * tx + t[4] * ty + t[7] * tz
        directions[m + 2] = directions[m + 6] = t[2] * tx + t[5] * ty + t[8] * tz
        const nx = baseNormal[i],
          ny = baseNormal[i + 1],
          nz = baseNormal[i + 2]
        normals[i] = normals[i + 3] = t[0] * nx + t[3] * ny + t[6] * nz
        normals[i + 1] = normals[i + 4] = t[1] * nx + t[4] * ny + t[7] * nz
        normals[i + 2] = normals[i + 5] = t[2] * nx + t[5] * ny + t[8] * nz
      }
    }
    attr.position.needsUpdate = attr.sweep.needsUpdate = attr.normal.needsUpdate = true
  }
}

// Match the lower envelope of the groom to the measured edge. Smooth
// the corrections across neighboring locks while retaining differences
// between individual fibers and between the two sides of the jaw.
function fitWhiskers(outline, steps, pos, silverRoot) {
  if (!outline?.length) return
  const stride = 6 * (steps + 1)
  const guides = []
  for (let k = 0; k < pos.length; k += stride) {
    if (pos[k + 2] < 52 || pos[k + 1] > -99) continue
    const t = k + 6 * steps
    const x = (pos[t] + pos[t + 3]) * 0.5
    const depth = -(pos[t + 1] + pos[t + 4]) * 0.5
    if (Math.abs(x) > 53) continue
    guides.push({ k, x, depth })
  }
  const shifts = []
  for (const site of outline) {
    const tips = guides
      .filter(
        (r) => Math.abs(r.x - site.x) <= 4 && silverRoot[r.k / 3] >= 0.2 && pos[r.k + 1] <= -107,
      )
      .map((r) => r.depth)
    if (tips.length < 8) continue
    tips.sort((a, b) => a - b)
    const edge = tips[Math.floor(0.9 * (tips.length - 1))]
    const shift = Math.min(8.2, Math.max(-7.4, (site.depth - edge - 0.25) * 0.91))
    shifts.push({ ...site, shift: shift * site.detail, edge })
  }
  const smooth = T.MathUtils.smoothstep
  for (const { k, x, depth } of guides) {
    let weight = 0,
      shift = 0,
      limit = 0,
      edge = 0
    // Bridge the central parting with nearby locks. Preserve more
    // local variation toward the cheeks.
    for (const site of shifts) {
      const d = (x - site.x) / (25 - 15 * smooth(Math.abs(x), 2, 21))
      if (Math.abs(d) >= 1) continue
      const f = (1 - d * d) ** 2 * site.confidence
      shift += f * site.shift
      edge += f * site.edge
      limit += f * site.depth
      weight += f
    }
    if (weight < 0.01) continue
    const guide = edge / weight
    const delta =
      (shift / weight) *
      smooth(weight, 0.035, 0.8) *
      (0.86 + 0.14 * smooth(silverRoot[k / 3], 0.08, 0.59)) *
      smooth(depth, guide - 16, guide - 4)
    // A short shaft can lose only a fraction of its exposed length.
    const length = Math.max(0, depth + pos[k + 1])
    const fitted = Math.min(4 + length * 0.89, Math.max(-length * 0.76, delta))
    const u = pos[k] * 0.47 + pos[k + 2] * 0.78
    // Isolated whiskers hanging well below the fitted edge are generally
    // growing from the underside of the jaw. Curl them toward the throat
    // over the second half of the shaft, without displacing the follicle.
    const excess = Math.max(0, depth - guide + 3.2 - 0.81 * Math.sin(u))
    const turn =
      Math.min(0.81 * excess, 0.74 * Math.max(0, length + fitted)) *
      smooth(weight, 0.025, 0.68) *
      (0.9 + 0.1 * Math.cos(2.7 * u))
    // At low input resolutions individual crossings can be uncertain even
    // though the broad outline is clear. Seat the tips against the smoothed
    // contour. Bridge small missing spans of the dark center tuft.
    const confidence = smooth(weight, 0.08, 0.84)
    const target = limit / weight
    const growth = smooth(length, 1.4, 9.7)
    const error = target - guide
    const correction = Math.max(-7.5, Math.min(8.2, error - delta))
    const follow = confidence * growth * smooth(depth, guide - 15, guide - 3)
    const drop = fitted + correction * follow * 0.78
    for (let j = 1; j <= steps; j++) {
      const f = j / steps
      // Fold the underside inwards where projected silver hairs
      // extend beyond the photographed chin. Curve all samples,
      // preserving the root tangent along the jaw.
      const curl = (turn + 2.65 * smooth(Math.abs(x), 21, 43) * follow) * f * f * f
      pos[k + j * 6 + 2] -= 0.81 * curl
      pos[k + j * 6 + 5] -= 0.81 * curl
      const offset = drop * f * (1.18 - 0.18 * f) - curl
      const bend = 0.38 * offset * Math.sin(u + f * 6.2)
      pos[k + j * 6] += bend
      pos[k + j * 6 + 3] += bend
      pos[k + j * 6 + 1] -= offset
      pos[k + j * 6 + 4] -= offset
    }
  }
}

// Seed a reproducible groom on the face triangles. Keep barycentric roots so that
// every whisker follows the same deformed surface as the underlying skin.
// Estimate the columns of hair between a point on a whisker and the
// sides of the fitted beard. Length times diameter measures optical area,
// independent of how many segments approximate the same curve. Bake once
// before reducing the geometry for playback.
export function whiskerDepth(pos, sweep, steps, compact, receiver = null) {
  const cast = receiver ? new Float32Array(receiver.position.count) : null
  const nx = 76,
    ny = 64,
    nz = 56,
    plane = nx * ny,
    size = plane * nz
  const pitch = 3
  const density = new Float32Array(size)
  const count = pos.length / 3
  const plus = new Uint8Array(3 * count),
    minus = new Uint8Array(3 * count)
  const corner = [0, 1, nx, nx + 1, plane, plane + 1, plane + nx, plane + nx + 1]
  const weights = new Float32Array(8)
  function cell(px, py, pz) {
    const x = px / pitch + 38,
      y = py / pitch + 54,
      z = pz / pitch + 4
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z)
    if (i < 0 || i >= nx - 1 || j < 0 || j >= ny - 1 || k < 0 || k >= nz - 1) return -1
    const dx = x - i,
      dy = y - j,
      dz = z - k
    for (let o = 0; o < 8; o++) {
      weights[o] = (o & 1 ? dx : 1 - dx) * (o & 2 ? dy : 1 - dy) * (o & 4 ? dz : 1 - dz)
    }
    return i + nx * j + plane * k
  }
  // The software groom represents several fine strands with one wider
  // ribbon. Compensate for its density and diameter independently.
  const scale = (compact ? 1.51 / (0.74 * 1.56) : 1) / (pitch * pitch)
  for (let k = 0; k < pos.length; k += 6) {
    if ((k / 6) % (steps + 1) === 0) continue
    const x = pos[k],
      y = pos[k + 1],
      z = pos[k + 2]
    const dx = x - pos[k - 6],
      dy = y - pos[k - 5],
      dz = z - pos[k - 4]
    const q = cell(x - 0.5 * dx, y - 0.5 * dy, z - 0.5 * dz)
    if (q < 0) continue
    const s = 4 * (k / 3)
    const area = scale * Math.hypot(dx, dy, dz) * (Math.abs(sweep[s + 3]) + Math.abs(sweep[s - 5]))
    for (let o = 0; o < 8; o++) density[q + corner[o]] += weights[o] * area
  }
  const optical = new Float32Array(size)
  const fading = Math.exp(-pitch / 14)
  const strides = [1, nx, plane],
    sizes = [nx, ny, nz]
  for (let axis = 0; axis < 3; axis++) {
    const stride = strides[axis],
      length = sizes[axis]
    for (const sign of [1, -1]) {
      const order = sign === 1 ? plus : minus
      for (let row = 0; row < size; row += stride * length) {
        for (let i = 0; i < stride; i++) {
          let q = row + i + (sign === 1 ? (length - 1) * stride : 0)
          let tau = 0
          for (let n = 0; n < length; n++, q -= stride * sign) {
            optical[q] = tau + 0.5 * density[q]
            tau = fading * (tau + density[q])
          }
        }
      }
      if (cast) {
        // Sample the same field over the outward hemisphere at the
        // skin. The squared cosine weights sum to one for unit normals.
        const { position: p, normal: n } = receiver
        for (let i = 0; i < cast.length; i++) {
          if (p.getY(i) > 9) continue
          const d = sign * n.getComponent(i, axis)
          if (d <= 0) continue
          const q = cell(p.getX(i), p.getY(i), p.getZ(i))
          if (q < 0) continue
          let sum = 0
          for (let o = 0; o < 8; o++) sum += optical[q + corner[o]] * weights[o]
          cast[i] += d * d * (1 - Math.exp(-0.51 * sum))
        }
      }
      for (let k = 0; k < pos.length; k += 6) {
        const q = cell(pos[k], pos[k + 1], pos[k + 2])
        if (q < 0) continue
        let sum = 0
        for (let o = 0; o < 8; o++) sum += optical[q + corner[o]] * weights[o]
        const opacity = Math.round(255 * (1 - Math.exp(-0.51 * sum)))
        order[k + axis] = order[k + axis + 3] = opacity
      }
    }
  }
  return { plus, minus, cast }
}

export function groom(
  skin,
  beard,
  compact = false,
  matched = false,
  pigment = null,
  outline = null,
  opening = null,
) {
  let seed = beard ? 975 : 132
  const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296
  const steps = beard ? (compact ? 5 : 7) : compact ? 7 : 10
  const roots = [],
    pos = [],
    uv = [],
    ao = [],
    sweep = [],
    silverRoot = [],
    tuftPigment = [],
    normals = [],
    indices = []
  const { position, normal } = skin.attributes
  const idx = skin.index.array
  const frost = pigment && fillPigment(pigment, idx)
  const A = new T.Vector3(),
    B = new T.Vector3(),
    C = new T.Vector3(),
    p = new T.Vector3(),
    n = new T.Vector3()
  const t = new T.Vector3(),
    b = new T.Vector3(),
    w = new T.Vector3(),
    point = new T.Vector3(),
    q = new T.Vector3()
  const smooth = T.MathUtils.smoothstep
  const pi = Math.PI
  // Only extend a fitted beard if the photo has a measured lower edge.
  const hasUndercoat = !!(beard && matched && outline?.length)
  let firstUnder = Infinity
  function coverage({ x, y, z }, under = false) {
    if (under)
      return (
        smooth(-y, 117, 130) *
        (1 - smooth(-y, 135, 142)) *
        smooth(z, 63, 77) *
        (1 - smooth(Math.abs(x), 16, 31))
      )
    x = Math.abs(x)
    if (!beard) {
      let line = 70 + 3 * Math.sin(x * 0.05) + 0.045 * x
      if (z < 80) line = 63 - (80 - z) * 0.65
      if (z < 53) line = 23 - 14 * Math.sin((53 - z) * 0.085)
      if (z < 11) line = 12
      if (z < -15) line = 12 + Math.max(-72, (z + 15) * 1.55)
      // Ear triangles are excluded by the GNM mask below. A fixed width
      // cutoff also removed hair from the temples of wider identities.
      return smooth(y - line + 1, -4, 4)
    }
    if (z < 7 || y > 14 || y < -129 || (z < 40 && x < 43) || (z < 17 && x > 74)) return 0
    const chin = smooth(-y, 80, 95) * smooth(z, 37, 60)
    const corner = matched ? 9 * smooth(z, 41, 75) * (1 - smooth(z, 80, 101)) : 0
    const jaw = smooth(-y - corner, 45 + (66 - x) * 0.78, 58 + (66 - x) * 0.78) * smooth(x, 14, 31)
    const side = smooth(x, 51, 64) * smooth(-y, -12, 9) * smooth(z, 8, 19) * (1 - smooth(z, 29, 53))
    const moustache =
      (1 - smooth(x, 22, 33)) *
      smooth(-y, 46 + x * 0.16, 50 + x * 0.16) *
      (1 - smooth(-y, 55 + x * 0.12, 59 + x * 0.14)) *
      smooth(z, 95, 110)
    const corners = smooth(x, 26, 35) * (1 - smooth(x, 35, 40)) * smooth(-y, 55, 65)
    const patch = (1 - smooth(x, 7, 17)) * smooth(-y, 80, 88)
    return (
      smooth(y, -129, -112) *
      Math.max(chin, jaw, side, moustache, corners, patch) *
      smooth(z, 16, 24)
    )
  }
  if (!beard && skin.attributes.front) {
    const scalp = new Float32Array(position.count)
    for (let i = 0; i < position.count; i++) scalp[i] = coverage(A.fromBufferAttribute(position, i))
    skin.setAttribute('scalp', new T.BufferAttribute(scalp, 1))
  }
  // Keep the facial roots and pigment fixed while adding shorter
  // whiskers on the sloping surface below the chin.
  for (const under of hasUndercoat ? [false, true] : [false]) {
    if (under) {
      seed = 82641
      firstUnder = pos.length / 3
    }
    for (let j = 0; j < idx.length; j += 3) {
      const ia = idx[j],
        ib = idx[j + 1],
        ic = idx[j + 2]
      const ear = skin.attributes.earRegion
      if (ear && (ear.getX(ia) || ear.getX(ib) || ear.getX(ic))) continue
      A.fromBufferAttribute(position, ia)
      B.fromBufferAttribute(position, ib)
      C.fromBufferAttribute(position, ic)
      if (!coverage(A, under) && !coverage(B, under) && !coverage(C, under)) continue
      const area = t.subVectors(B, A).cross(b.subVectors(C, A)).length() * 0.5
      const samples = Math.floor(
        area * (compact ? (beard ? 0.74 : 0.215) : beard ? 1.51 : 0.46) + rand(),
      )
      for (let k = 0; k < samples; k++) {
        // Uniform area sampling. A pair of independent linear barycentric
        // draws clusters whiskers around the first corner of every triangle.
        const u = rand(),
          v = rand(),
          areaRoot = matched ? Math.sqrt(u) : 1 - u
        const a = 1 - areaRoot,
          c = v * areaRoot,
          h = 1 - a - c
        p.copy(A).multiplyScalar(a).addScaledVector(B, h).addScaledVector(C, c)
        const strength = coverage(p, under)
        if (rand() > strength) continue
        n.fromBufferAttribute(normal, ia)
          .multiplyScalar(a)
          .addScaledVector(q.fromBufferAttribute(normal, ib), h)
          .addScaledVector(q.fromBufferAttribute(normal, ic), c)
          .normalize()
        if (beard && n.z < -0.35) continue
        if (beard && p.y > -31 && p.x * p.x > 72 * 72 && p.z < 18) continue
        if (matched && p.z > 65 && rand() < 0.36) continue
        t.set(0, 1, 0).cross(n).normalize()
        b.crossVectors(n, t).normalize()
        const phase = rand() * pi * 2,
          width = beard ? 0.046 + rand() * 0.084 : 0.29 + rand() * 0.44
        const height =
          (beard ? 1.36 + rand() * 4.5 : 4 + rand() * 8 + smooth(p.y, 35, 95) * 5) *
          (0.55 + strength * 0.45)
        const radius = beard ? 0.49 + rand() * 0.82 : 1.25 + rand() * 1.65
        const shade = 0.38 + 1.17 * rand(),
          silver = Math.min(1, rand() * (beard ? 0.68 : 1.5))
        const white = matched ? smooth(-p.y, 78, 104) * (1 - smooth(Math.abs(p.x), 16, 41)) : 0
        const salt = matched ? Math.min(1, rand() * (1.22 - 0.54 * white)) : silver
        const measured = frost ? a * frost[ia] + h * frost[ib] + c * frost[ic] : 0
        // Narrow and shorten whiskers in the areas of exposed skin.
        // Barycentric interpolation keeps the change fixed on the animated
        // surface and preserves how the other guides are sampled.
        const open = opening
          ? (a * opening[ia] + h * opening[ib] + c * opening[ic]) *
            smooth(-p.y, 78, 82) * (1 - smooth(-p.y, 94, 104)) *
            smooth(p.z, 71, 91) * (1 - smooth(Math.abs(p.x), 20, 31))
          : 0
        // Leave a ragged, partially open strip in front of the ear.
        // The root and guide seed stay fixed as the jaw moves.
        const fall = -p.y + 2.3 * Math.sin(p.z*.49 + p.y*.23)
        const highSide = beard && matched && opening
          ? smooth(Math.abs(p.x), 50, 63) * (1 - smooth(p.z, 42, 58)) *
            smooth(p.z, 4, 12) * (1 - smooth(fall, 28, 56))
          : 0
        const band = beard && matched && opening
          ? smooth(Math.abs(p.x), 56, 73) * (1 - smooth(p.z, 37, 64)) *
            smooth(p.z, 4, 14) * (1 - smooth(fall, 48, 79))
          : 0
        const narrow = 1 - smooth(fall, 7, 35) * (1 - smooth(p.z, 19, 36)) * 1
        const sparse = highSide * narrow * 0.996 *
          (1 - 0.51 * smooth((phase * 9.131) % 1, .74, .98))
        const keep = smooth((phase * 13.79) % 1, 0.66, 0.78)
        const thinning = open * (1 - 0.75 * keep * (1 - smooth(Math.abs(p.x), 8, 17)))
        const rootsField = skin.attributes.silverRoot
        const local =
          matched && rootsField
            ? a * rootsField.getX(ia) + h * rootsField.getX(ib) + c * rootsField.getX(ic)
            : 0
        // Combed hairs at the upper lip sweep out and down. Keep the curl
        // near the surface to avoid small hoops pointing toward the lens.
        const upperLip = matched
          ? (1 - smooth(-p.y, 60, 69)) * smooth(p.z, 87, 108) * (1 - smooth(Math.abs(p.x), 24, 33))
          : 0
        // Neighboring whiskers turn together around the advancing chin.
        // Spread tapered pale ends on the flanks and retain space below
        // the lower lip. Every root still rides its own GNM triangle.
        const flank = matched
          ? smooth(Math.abs(p.x), 6, 21) *
            (1 - smooth(Math.abs(p.x), 29, 45)) *
            smooth(-p.y, 82, 102)
          : 0
        // Turn long whiskers back under the mandible. The curl shortens
        // their projected length as the surface normal tilts towards the neck.
        const roll = matched ? smooth(-p.y, 91, 114) * (1 - smooth(Math.abs(p.x), 29, 51)) : 0
        const coiled =
          0.64 * Math.cos(p.x * 0.41 + p.y * 0.17) + 0.36 * Math.sin(p.x * 0.114 - p.z * 0.48)
        // Correlated tangents and pigment make small locks. Use depth in
        // the chart on the cheek to avoid collapsing neighboring roots into
        // a stripe at the side of the face.
        const jaw = matched ? smooth(Math.abs(p.x), 32, 55) * smooth(-p.y, 25, 60) : 0
        const along = p.x * 0.86 - Math.sign(p.x) * p.z * 0.59
        const bend =
          Math.sin(along * 0.46 + p.y * 0.23 + Math.sin(p.z * 0.42)) * 0.59 +
          Math.sin(along * 0.79 - p.y * 0.37 + Math.sin(p.y * 0.19)) * 0.41
        const patch = matched
          ? smooth(-p.y, 80, 86) * (1 - smooth(-p.y, 90, 99)) * (1 - smooth(Math.abs(p.x), 8, 23))
          : 0
        // Sideburns bend down along the jaw and back towards the ear.
        // Spread the tips of nearby curved guides into overlapping tufts.
        const temple = matched
          ? smooth(Math.abs(p.x), 56, 73) *
            (1 - smooth(p.z, 30, 58)) *
            (smooth(-p.y, 18, 44) * (1 - smooth(-p.y, 45, 70)))
          : 0
        const curl = matched ? Math.max(flank * 0.98, jaw * 0.86, 0.32 * upperLip, patch * 0.46) : 0
        // Projected gray cues can be sparse in the parting. Sweep a
        // fraction of these shafts across the center with a gentle curl.
        const central = matched
          ? (1 - smooth(Math.abs(p.x), 7, 20)) *
            smooth(-p.y, 89, 99) *
            (1 - smooth(-p.y, 108, 117)) *
            smooth(p.z, 76, 97) *
            smooth(local, 0.015, 0.22)
          : 0
        const rollUnder =
          roll > 0
            ? smooth(-p.y, 105, 119) *
              smooth(p.z, 63, 90) *
              (1 - smooth(Math.abs(p.x), 12, 24)) *
              smooth(local, 0.008, 0.16)
            : 0
        const arc = phase + bend * 4.7
        const start = pos.length / 3
        roots.push(ia * 3, ib * 3, ic * 3, a, h, c, start * 3)
        for (let m = 0; m <= steps; m++) {
          const f = m / steps,
            r = phase + f * (beard ? 6.5 + 1.75 * Math.cos(phase) : 8)
          w.copy(t).multiplyScalar(Math.cos(r)).addScaledVector(b, Math.sin(r))
          point
            .copy(p)
            .addScaledVector(
              n,
              (beard ? f : Math.sin(f * 1.97)) * height * (1 - 0.48 * upperLip) - 0.32,
            )
            .addScaledVector(
              w,
              radius * (beard ? (1 - 0.48 * upperLip) * Math.sqrt(f) : 0.32 + 0.68 * f),
            )
          if (beard) {
            if (curl > 0) {
              const angle = arc + f * (6.7 + 2.68 * bend)
              const amount = curl * f
              point
                .addScaledVector(t, amount * (2.74 * bend + 1.9 * Math.cos(angle)))
                .addScaledVector(b, amount * (1.8 * Math.sin(angle) - 1.76))
                .addScaledVector(n, amount * (2.02 + 1.37 * bend + 1.05 * Math.sin(angle)))
            }
            point.y -=
              f *
              (2.03 +
                rand() * 0.65 +
                white * 1.85 +
                2.8 * local +
                flank * (1.44 + 0.78 * local + 1.64 * coiled) +
                (1.59 + 1.24 * Math.sin(phase * 4.0)) * upperLip)
            if (upperLip > 0) {
              // Let short hairs emerge above the lip, combing them toward
              // the corners. Use the original barycentric roots in motion.
              const lateral = Math.abs(p.x)
              const turn = Math.tanh(p.x * 0.31)
              const drift = Math.sin(0.53 * p.x + 0.14 * p.y)
              const sweep = f * upperLip * (0.41 + 0.64 * smooth(lateral, 1.4, 7))
              const reach = Math.max(0, 62.6 + 0.37 * lateral + p.y - 3.1)
              const len = Math.min(reach, 4.76 + 2.17 * drift + 1.29 * Math.sin(phase * 3.1))
              point.y -= sweep * len
              const angle = phase + 0.22 * lateral + f * (6.34 + 2.68 * bend)
              point.x += sweep * (2.36 * Math.sin(angle) + 1.14 * coiled)
              point.y += sweep * 1.77 * Math.cos(angle)
              point.x += sweep * turn * (0.31 + 1.38 * drift + 1.32 * Math.cos(phase))
              point.z += sweep * (3.92 + 1.15 * bend + 1.16 * Math.sin(phase + f * 3.1))
              // The central hairs point down over the philtrum. Keep
              // their roots anchored while a few tips cross the part.
              const center = 1 - smooth(lateral, 3.2, 13.6)
              const guide = upperLip * f * center
              point.x -= guide * (turn * (4.22 + 1.63 * Math.cos(phase * 3)) + 0.66 * drift)
              point.y -= guide * Math.min(reach, 2.31 + 1.55 * Math.sin(phase * 2))
              point.z += guide * (2.65 + 0.92 * Math.cos(phase - 3.1 * f))
            }
            if (patch > 0) {
              // Give the short beard between the lip and chin its own
              // curl. The ends fan sideways before the longer whiskers.
              const u = f * patch
              const wave = phase + f * (4.85 + 1.24 * coiled)
              point.y += u * (0.95 + 1.33 * Math.sin(wave) + 0.74 * bend)
              point.x += u * (2.51 * Math.cos(wave) + 1.77 * bend + 1.68 * Math.sign(p.x))
              point.z += u * (2.82 + 0.74 * coiled + 0.85 * Math.sin(wave))
            }
            if (central > 0) {
              const reach = central * f
              point.y -= reach * (3.7 + 1.6 * Math.cos(phase) + 0.93 * coiled)
              point.x +=
                reach * (2.55 * Math.sin(phase + f * 5.5) + 0.92 * bend - 2.1 * Math.sign(p.x))
              point.z += reach * (2.1 + 0.84 * Math.cos(phase + 6.6 * f))
            }
            if (roll > 0) {
              point.y += roll * f * f * (5.45 + 1.55 * coiled + 1.3 * Math.cos(phase))
              point.z -= roll * f * f * (2.9 + 1.3 * bend)
              // Let a loose group of pale whiskers extend under the chin
              // before curling back. Vary their tips within each bundle.
              const loose = smooth(local, 0.11, 0.78)
              const rim = smooth(Math.abs(p.x), 17, 35)
              const fringe = loose * roll * f
              point.y -= fringe * (2.42 + 2.76 * rim + 0.81 * bend + 1.31 * Math.cos(phase))
              point.x -= fringe * Math.sign(p.x) * (-0.61 + 1.89 * bend + 0.74 * coiled)
              point.z += fringe * f * (0.94 + 0.55 * coiled)
              // Carry curled hairs over the underside of the moving chin.
              // The central fall is shorter where little pigment was found.
              point.y -= rollUnder * f * (3.1 + 0.94 * bend + 1.12 * Math.cos(phase))
              point.x += rollUnder * f * (2.23 * Math.cos(phase + f * 4.84) + 1.36 * coiled)
              point.z += rollUnder * (2.12 + 0.84 * bend) * Math.sin(2.67 * f)
            }
            if (temple) {
              const localTurn = phase + f * (4.7 + 1.8 * bend)
              point.z -= temple * f * (2.05 + 1.98 * bend - 2.4 * Math.cos(localTurn))
              point.x +=
                Math.sign(p.x) * temple * f * (2.34 + 1.21 * coiled + 1.9 * Math.sin(localTurn))
              point.y -= temple * f * (2.0 + 2.1 * Math.cos(localTurn))
            }
            point.x += patch * f * (0.93 * Math.cos(phase) + 1.49 * coiled)
            point.x += 1.46 * Math.sign(p.x) * flank * f * (1 - roll) * local
            point.x +=
              flank *
              f *
              (2.05 * coiled + 1.22 * Math.cos(phase + f * 6.52) - 0.48 * roll * Math.sign(p.x))
            point.z += flank * (1.8 + 0.97 * coiled) * Math.sin(2.24 * f)
            point.y += flank * f * 1.68 * Math.sin(phase + 6.14 * f)
            point.x +=
              Math.sign(p.x) *
              f *
              (Math.abs(p.x) > 42 ? -1.5 : 1.9 + (0.6 + 2.1 * Math.cos(phase * 3.0)) * upperLip)
          } else point.z -= f * 2.8
          if (under) {
            // Shorter, curved shafts nearest the throat.
            const phi = phase + f * (4.86 + 1.53 * bend)
            point.lerp(p, 0.58)
            point.x += f * (2.34 * Math.sin(phi) + 0.9 * bend)
            point.y -= f * (4.29 + 1.42 * Math.cos(phi) + 0.96 * coiled)
            point.z += f * (1.34 * Math.sin(phi) - 1.41 * f)
          }
          // Bend the visible part of each lower beard guide in the
          // tangent frame of its follicle. Keep the root and the
          // initial direction fixed. Adjacent curls share some phase.
          if (hasUndercoat && !under && p.y < -80 && p.z > 45) {
            const jawline = smooth(-p.y, 80, 98) * smooth(p.z, 45, 76)
              * (1 - smooth(Math.abs(p.x), 25, 46))
            const zone = smooth(Math.abs(p.x), 5, 16)
            const growth = jawline * f * (2 - f) * smooth(f, 0, 0.47)
            const angle = phase + bend + f * (6.15 + 1.94 * coiled)
            const radial = 1.84 * growth * (0.49 + 0.52 * radius) * (1 - 0.03 * f * f)
            point.addScaledVector(t, radial * (1.33 * Math.cos(angle) - 0.46 * coiled))
            point.addScaledVector(n, radial * (0.27 + 0.76 * Math.sin(angle)))
            point.y += radial * 1.26 * Math.sin(angle + 0.71)
            point.y -= growth * 0.78 * (0.22 + 0.78 * zone)
            point.x -= growth * 2.12 * zone * Math.sign(p.x)
            point.z += growth * 0.49 * (0.37 + 0.63 * Math.cos(phase * 2.13))
          }
          if (open > 0) point.lerp(p, thinning * 0.72)
          if (open > 0) {
            const flow = 1.29 * open * keep * f * smooth(f, 0, 0.48)
            point.x += flow * (Math.sign(p.x) * 2.68 + 2.74 * Math.cos(phase + f * 6.14))
            point.y -= flow * (2.75 + 1.82 * Math.sin(phase * 4.3 + f * 4.2))
            point.z += flow * (1.45 + 1.75 * Math.cos(phase + f * 4.74))
          }
          if (sparse > 0) point.lerp(p, .77 * sparse)
          if (band > 0) {
            // Keep the follicles in the root triangle. Turn each tip back
            // toward the cheek, in a plane inclined around the jaw.
            const side = Math.sign(p.x)
            const arm = band * (1 - .97 * sparse)
            const hook = phase + f * (6.74 + 1.78 * bend)
            const cork = 2.52 * arm * smooth(f, 0, .48) * (.72 + .41 * radius)
            const span = cork * Math.cos(hook)
            point.lerp(p, band * .33 * smooth(f, .06, 1.))
            point.x += side * (span * .62 + arm * Math.sin(f * 3.) * .79)
            point.z += arm * f * -2.16 + span * .93
            point.y -= arm * f * 1.33 + cork * Math.sin(hook)
          }
          q.copy(n).addScaledVector(w, 0.72).normalize()
          const rad =
            width * (1 + 0.54 * band) * (1 - .992 * sparse) * (1 - 0.34 * keep * open) * (1 - thinning * 0.989) *
            (1 + 0.49 * upperLip + 0.27 * jaw + 0.55 * patch + 0.57 * central + 0.18 * temple) *
            (1 - f * (beard ? 0.82 : 0.95)) *
            (compact ? 1.56 : 1)
          for (const side of [-1, 1]) {
            pos.push(
              point.x + side * w.x * rad,
              point.y + side * w.y * rad,
              point.z + side * w.z * rad,
            )
            if (beard) {
              silverRoot.push(local)
              // The open patch has less interreflection from silver neighbors.
              tuftPigment.push(measured * (1 - 0.64 * open))
            }
            if (beard) sweep.push(0, 0, 0, rad * side)
            uv.push(salt, shade)
            ao.push(0.4 + 0.6 * f)
            normals.push(q.x, q.y, q.z)
          }
          if (m) {
            const i = start + 2 * m
            indices.push(i - 2, i - 1, i, i - 1, i + 1, i)
          }
        }
      }
    }
  }
  if (beard && matched) fitWhiskers(outline, steps, pos, silverRoot)
  // A playback draw range should be a spatially unbiased subset. Keep every
  // strand's triangles together, but scramble the triangle traversal order.
  if (compact) {
    const stride = 6 * steps
    for (let i = indices.length / stride - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      for (let k = 0; k < stride; k++) {
        const a = i * stride + k,
          b = j * stride + k,
          v = indices[a]
        indices[a] = indices[b]
        indices[b] = v
      }
    }
  }
  // A fitted silver beard can resolve several thin hairs per guide.
  // Attach each child to its parent's deforming triangle. Use two
  // spans so a returning curl remains smooth around the outer turn.
  const guideIndices = indices.length
  const fineStart = pos.length / 3
  if (hasUndercoat) {
    const guideRoots = roots.length
    const stride = 6 * (steps + 1)
    const center = (i, d) => .5 * (pos[i + d] + pos[i + d + 3])
    const stepCount = 2 * steps
    // Independent stream. Material and facial motion can never change
    // the choice of follicles, crossings or tip lengths.
    let yarnSeed = 763109
    const random = () => (yarnSeed = (Math.imul(yarnSeed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let k = 0; k < guideRoots; k += 7) {
      const start = roots[k + 6]
      const vertex = start / 3
      if (vertex >= firstUnder) break
      const x = center(start, 0), y = center(start, 1), z = center(start, 2)
      const edge = smooth(-y, 79, 99) * (1 - smooth(-y, 119, 132)) *
          (1 - smooth(Math.abs(x), 32, 52)) * smooth(z, 43, 79)
      const pigment = silverRoot[vertex]
      const white = smooth(pigment, .005, .53)
      const side = Math.sign(x)
      const bank = smooth(Math.abs(x), 3, 18)
      const mask = edge * (.24 + .76 * white) * (.59 + .41 * bank)
      if (mask <= 0 || Math.abs(sweep[vertex * 4 + 3]) < .024) continue
      const number = Math.floor(random() + mask * 2.47 * (compact ? 1 : .65))
      if (!number) continue
      // Reduce the parent diameter by the area split between neighbors.
      for (let j = 0; j < 2 * (steps + 1); j++)
        sweep[4 * (vertex + j) + 3] *= 1 - 0.31 * Math.min(1, number * .5) * edge
      const end = start + stride - 6
      const tailY = center(end, 1) - y
      const tailX = center(end, 0) - x
      const tailZ = center(end, 2) - z
      for (let a = 0; a < number; a++) {
        const angle = random() * 6.283
        const wind = (random() > .5 ? -1 : 1) * (8.8 + 3.9 * random())
        const radius = 0.049 * (.61 + .77 * random()) * (compact ? 1 : .88)
        const tone = random() < .12 ? .84 + .15 * random() : .01 + .58 * random()
        const shine = .52 + .90 * random()
        const w = 1.44 * (.5 + random())
        const slope = (random() - .5) * 2
        const drag = side * (bank * 1.63 + slope * 4.95)
        const length = 1.15 * (.38 + .99 * random())
        const lift = 3.66 * (.53 + .85 * random())
        const rootJitter = (random() - .5) * .69
        for (let span = 0; span < 2; span++) {
          const child = pos.length / 3
          roots.push(roots[k], roots[k+1], roots[k+2], roots[k+3], roots[k+4], roots[k+5], 3 * child)
          for (let m = 0; m <= steps; m++) {
            const j = span * steps + m
            const f = j / stepCount
            const arch = Math.sin(f * 2.87)
            const edgeTurn = smooth(f,.52,1) * smooth(-y,86,113)
            const widthHere = Math.abs(x)
            const underRim = smooth(widthHere,16,39)
            const nearTip = smooth(f,.36,1)
            const droop = smooth(-tailY,1.5,11)
            const curlBack = edgeTurn * (1.86 + 2.18 * underRim) * (.58 + .42 * droop)
            const arc = angle + wind * f
            const lateral = w * Math.sin(arc)
            const rise = w * Math.cos(arc)
            const sample = Math.floor(j * .5)
            const offset = start + 6 * sample
            const t = (j % 2) * .5
            function guide(d) {
              const prev = center(Math.max(start, offset-6), d)
              const here = center(offset, d)
              const next = center(Math.min(end, offset+6), d)
              const last = center(Math.min(end, offset+12), d)
              return t ? .0625*(prev + last) + .4375*(here + next) : .25*(prev + next) + .5*here
            }
            const s = .23 * arch
            const px = (1-s)*(x + f * tailX) - side * 0.04 * f * smooth(-y,101,117) * bank + s*guide(0) + side * rootJitter +
                drag * f + arch * (lateral + .38 * drag)
                - side * curlBack * (.31 + .46 * underRim) + 1.25 * f * side * Math.sin(arc)
            const py = (1-s)*(y + f * tailY) + s*guide(1) - f * length + rise * arch + curlBack
                + nearTip * 0.57 * smooth(-y,92,109) * (1 + .52 * slope)
            const pz = (1-s)*(z + f * tailZ) + s*guide(2) +
                arch * (lift + .58 * lateral) + f * 1.8 - 1.27 * curlBack
            const rad = radius * (1 - .76 * f * f)
            const u = offset / 3
            for (const sign of [-1,1]) {
              pos.push(px,py,pz)
              uv.push(tone,shine)
              ao.push(.4+.6*f)
              // The negative sign tags fine fibers for narrower reconstruction.
              tuftPigment.push(-1 - tuftPigment[vertex])
              silverRoot.push(pigment)
              normals.push(normals[3*u],normals[3*u+1],normals[3*u+2])
              sweep.push(0,0,0,sign*rad)
            }
            if (m) {
              const i = child + 2*m
              indices.push(i-2,i-1,i,i-1,i+1,i)
            }
          }
        }
      }
    }
  }
  const g = new T.BufferGeometry()
  if (compact && beard) {
    // A small fraction of whiskers normally remain visible in software
    // playback. Retain more roots where light and dark shafts cross.
    // The same shuffled order is kept for the transparent draw.
    const extra = matched
      ? (i, rank) => {
          // The small patch above the mouth is highly visible in
          // speech, even on a modest software playback target.
          const brush =
            smooth(pos[3 * i + 2], 85, 105) *
            (1 - smooth(Math.abs(pos[3 * i]), 24, 36)) *
            smooth(-pos[3 * i + 1], 42, 49) *
            (1 - smooth(-pos[3 * i + 1], 59, 66))
          const temple =
            smooth(Math.abs(pos[3 * i]), 56, 73) *
            (1 - smooth(pos[3 * i + 2], 30, 58)) *
            (smooth(-pos[3 * i + 1], 19, 42) * (1 - smooth(-pos[3 * i + 1], 41, 70)))
          if (rank < 0.29 * temple) return true
          if (rank < 0.89 * brush) return true
          // Spare the isolated long hairs between the lip and chin
          // from the general reduction during interactive playback.
          // Evaluate at rest so strands never pop in and out with pose.
          if (opening && Math.abs(sweep[i * 4 + 3]) > 0.016) {
            const tuft = smooth(-pos[3 * i + 1], 77, 82) *
              (1 - smooth(-pos[3 * i + 1], 94, 100)) *
              (1 - smooth(Math.abs(pos[3 * i]), 12, 18)) *
              smooth(pos[3 * i + 2], 71, 91)
            if (rank < 0.81 * tuft) return true
          }
          const mask = smooth(silverRoot[i], 0.13, 0.7) * smooth(-pos[3 * i + 1], 89, 106)
          // A low angle exposes gaps between whiskers that continue below
          // the silhouette. Keep guides near the lower rim in motion.
          const edge =
            smooth(-pos[3 * i + 1], 101, 115) * (1 - smooth(Math.abs(pos[3 * i]), 34, 53))
          const beneath =
            edge * (1 - smooth(Math.abs(pos[3 * i]), 10, 22)) * smooth(silverRoot[i], 0.008, 0.25)
          return rank < Math.max((0.44 + 0.54 * edge) * mask, 0.92 * beneath)
        }
      : null
    // The undercurl can use longer chords in playback. Keep its
    // endpoints and the full strand density across the silhouette.
    const allowed = hasUndercoat ? (vertex) => (vertex >= firstUnder ? 0.98 : 0.51) : 0.51
    strandPreview(g, pos, indices, steps, matched ? 0.28 : 0.53, allowed, extra, guideIndices)
    if (g.preview && pos.length > 3 * fineStart) {
      // The full draw and the preview share one vertex buffer. Filter
      // only the preview index range. Both pieces of a curl stay together.
      const choose = g.preview
      choose(true)
      const {start,count} = g.drawRange
      const elements = g.index.array
      const span = 4 * (steps + 1)
      let dst = start
      for (let j = start; j < start + count; j += 6) {
        const a = elements[j]
        if (a >= fineStart && Math.floor((a-fineStart)/span) % 3) continue
        for (let k=0; k<6; k++) elements[dst++] = elements[j + k]
      }
      g.preview = on => {
        choose(on)
        if (on) g.setDrawRange(start, dst-start)
      }
      g.preview(false)
    }
  } else g.setIndex(indices)
  if (beard) {
    // Keep the ribbon centerline and its local tangent. A face-on strip
    // with a fractional coverage is more stable than a ribbon that can
    // twist edge-on or disappear between adjacent pixel samples.
    for (let i = 0; i < pos.length; i += 6) {
      for (let d = 0; d < 3; d++) pos[i + d] = pos[i + 3 + d] = 0.5 * (pos[i + d] + pos[i + 3 + d])
    }
    for (let i = 0; i < pos.length; i += 6) {
      const m = (i / 6) % (steps + 1)
      A.fromArray(pos, m ? i - 6 : i)
      B.fromArray(pos, m === steps ? i : i + 6)
      B.sub(A).normalize()
      B.toArray(sweep, (i / 3) * 4)
      B.toArray(sweep, (i / 3) * 4 + 4)
    }
    // Two samples share the center of each curl. Give them the same
    // tangent to avoid a subpixel notch at the join.
    const strand = 2 * (steps + 1)
    for (let i = fineStart + strand; i < pos.length / 3; i += 2 * strand) {
      A.fromArray(pos, 3 * (i - 4))
      B.fromArray(pos, 3 * (i + 2)).sub(A).normalize()
      for (let j=i-2; j<i+2; j++) B.toArray(sweep, j*4)
    }
    if (matched) {
      const { plus, minus, cast } = whiskerDepth(pos, sweep, steps, compact, skin.attributes)
      // Reuse the silver channel to stay within sixteen vertex inputs.
      const field = new Float32Array(cast.length * 2)
      for (let k = 0; k < cast.length; k++) {
        field[k * 2] = skin.attributes.silverRoot?.getX(k) || 0
        field[k * 2 + 1] = cast[k]
      }
      skin.setAttribute('silverRoot', new T.BufferAttribute(field, 2))
      g.setAttribute('depthPlus', new T.Uint8BufferAttribute(plus, 3, true))
      g.setAttribute('depthMinus', new T.Uint8BufferAttribute(minus, 3, true))
    }
    g.setAttribute('tuftPigment', new T.Float32BufferAttribute(tuftPigment, 1))
    g.setAttribute('silverRoot', new T.Float32BufferAttribute(silverRoot, 1))
    g.setAttribute('sweep', new T.Float32BufferAttribute(sweep, 4))
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('ao', new T.Float32BufferAttribute(ao, 1))
  {
    const stride = 6 * (1 + steps)
    const rest = g.attributes.position.array.slice(),
      src = skin.attributes.rest.array.slice()
    g.setAttribute('rest', new T.Float32BufferAttribute(rest, 3))
    if (beard && matched) g.follow = bindWhiskers(g, skin, roots, stride, src)
    else
      g.follow = () => {
        const dst = g.attributes.position.array,
          live = beard ? position.array : skin.attributes.rest.array
        for (let k = 0; k < roots.length; k += 7) {
          const a = roots[k],
            b = roots[k + 1],
            c = roots[k + 2],
            off = roots[k + 6]
          for (let j = 0; j < 3; j++) {
            const shift =
              (live[a + j] - src[a + j]) * roots[k + 3] +
              (live[b + j] - src[b + j]) * roots[k + 4] +
              (live[c + j] - src[c + j]) * roots[k + 5]
            for (let i = off + j; i < off + stride; i += 3) dst[i] = rest[i] + shift
          }
        }
        g.attributes.position.needsUpdate = true
      }
  }
  return g
}

// Transfer the ponytail's scalp anchors from its original fitted GNM to the
// reconstructed identity. Bind in the final frame used by the hair shader.
export function fitPonytail(hair, reference, skin) {
  const ref = reference.attributes.rest.array
  const live = skin.attributes.rest.array
  const a = hair.attributes.position
  const src = a.array.slice()
  const anchors = []
  const candidates = []
  for (let j = 0; j < ref.length; j += 3) {
    if (ref[j + 1] > -40 && !(ref[j + 2] > 65 && ref[j + 1] < 25)) candidates.push(j)
  }
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i] * 1.055,
      y = src[i + 1] - 4,
      z = (src[i + 2] - 12) * 1.055 + 12
    const closest = []
    let limit = Infinity
    for (const j of candidates) {
      const d = (ref[j] - x) ** 2 + (ref[j + 1] - y) ** 2 + (ref[j + 2] - z) ** 2
      if (d >= limit) continue
      closest.push({ j, d })
      closest.sort((a, b) => a.d - b.d)
      if (closest.length > 8) closest.pop()
      if (closest.length === 8) limit = closest[7].d
    }
    const total = closest.reduce((s, k) => s + 1 / (k.d + 50), 0)
    for (const k of closest) k.weight = 1 / ((k.d + 50) * total)
    anchors.push(closest)
  }
  hair.follow = () => {
    for (let i = 0; i < anchors.length; i++) {
      for (let c = 0; c < 3; c++) {
        let delta = 0
        for (const { j, weight } of anchors[i]) delta += (live[j + c] - ref[j + c]) * weight
        a.array[3 * i + c] = src[3 * i + c] + delta / (c === 1 ? 1 : 1.055)
      }
    }
    a.needsUpdate = true
    hair.computeVertexNormals()
  }
  hair.follow()
}
