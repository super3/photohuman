import * as T from 'three'

// Vertex loops on the GNM v4 exterior / eye-socket boundary. Their partners
// on the opposite side use the corresponding entries in mirror_indices.
const upper = [
  6097, 6098, 6123, 6122, 6121, 6120, 6119, 6118, 6117, 6116, 6115, 6114, 6113, 6112, 6124, 6127,
]
const lower = [6099, 6100, 6101, 6102, 6103, 6104, 6105, 6106, 6107, 6108, 6109, 6110, 6111, 6088]

const outerTop = [
  562, 609, 1039, 1038, 1037, 1036, 1035, 1034, 1033, 1032, 1031, 1030, 1028, 1029, 1040, 1043,
]
const outerBottom = [
  620, 1016, 1017, 1018, 1019, 1020, 1021, 1022, 1023, 1024, 1025, 1026, 1027, 433,
]
// The outer margins of the lids are one edge out from the socket loops.
// Keep pigment and moisture attached during a wink or a full blink.
export function lidMargin(count) {
  const field = new Float32Array(count * 2)
  for (const offset of [0, 6128]) {
    for (const [ids, layer, weight] of [
      [upper, 0, 0.61],
      [lower, 1, 0.7],
      [outerTop, 0, 1],
      [outerBottom, 1, 1],
    ]) {
      for (let i = 0; i < ids.length; i++) {
        const end = Math.min(i, ids.length - 1 - i)
        field[(ids[i] + offset) * 2 + layer] = weight * Math.min(1, 0.26 + 0.28 * end)
      }
    }
  }
  return field
}

export function lashes(skin) {
  let state = 274
  function rand() {
    state = (1664525 * state + 1013904223) >>> 0
    return state / 4294967296
  }
  const roots = [],
    indices = [],
    steps = 6
  for (const side of [1, -1])
    for (const row of [upper, lower]) {
      const offset = side === 1 ? 0 : 6128,
        top = row === upper,
        count = top ? 105 : 48
      for (let i = 0; i < count; i++) {
        const u = (i + rand()) / count
        const j = u * (row.length - 1),
          index = Math.floor(j)
        const length = (top ? 6.5 : 2.7) * (0.6 + 0.46 * rand()) * (0.33 + 0.67 * Math.sin(2.7 * u))
        roots.push({
          a: row[index] + offset,
          b: row[index + 1] + offset,
          c: (top ? outerTop : outerBottom)[index] + offset,
          d: (top ? outerTop : outerBottom)[index + 1] + offset,
          w: j - index,
          dx: side * (u * 0.84 - 0.21 + 0.18 * rand()),
          dy: top ? 0.43 + rand() * 0.29 : -0.6 - rand() * 0.35,
          side,
          top,
          length,
          width: top ? 0.084 + 0.045 * rand() : 0.043 + 0.021 * rand(),
        })
        const base = (roots.length - 1) * 2 * (steps + 1)
        for (let k = 1; k <= steps; k++) {
          const a = base + k * 2
          indices.push(a - 2, a - 1, a, a - 1, a + 1, a)
        }
      }
    }
  const g = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(roots.length * 6 * (steps + 1)), 3)
  const normal = new T.BufferAttribute(new Float32Array(pos.array.length), 3)
  const ao = new T.BufferAttribute(new Float32Array(pos.count).fill(0.7), 1)
  const sweep = new T.BufferAttribute(new Float32Array(pos.count * 4), 4)
  g.setAttribute('sweep', sweep)
  g.setAttribute('position', pos)
  g.setAttribute('rest', pos)
  g.setAttribute('normal', normal)
  g.setAttribute('ao', ao)
  g.setIndex(indices)
  const origin = new T.Vector3(),
    outer = new T.Vector3(),
    b = new T.Vector3()
  g.follow = () => {
    let v = 0
    const p = skin.attributes.position,
      rest = skin.attributes.rest
    for (const r of roots) {
      origin.fromBufferAttribute(p, r.a).lerp(b.fromBufferAttribute(p, r.b), r.w)
      const neutral = T.MathUtils.lerp(rest.getY(r.a), rest.getY(r.b), r.w)
      const roll = r.top ? T.MathUtils.smoothstep(neutral - origin.y, 1.2, 7.3) : 0
      outer.fromBufferAttribute(p, r.c).lerp(b.fromBufferAttribute(p, r.d), r.w)
      origin.lerp(outer, 0.7)
      const lift = r.top ? 0.16 : -0.12
      const down = r.top ? 0.49 + 0.61 * roll : 0.12
      for (let i = 0; i <= steps; i++) {
        const u = i / steps,
          distance = u * r.length
        const x = origin.x + distance * r.dx
        const y = origin.y + lift + distance * (r.dy * u - down)
        const z = origin.z + 0.43 + distance * (1.26 - 0.37 * u - 0.16 * roll)
        const radius = r.width * (1 - 0.93 * u * u)
        for (const sign of [-1, 1]) {
          pos.setXYZ(v, x, y, z)
          // Derivative of the curved strand with respect to distance.
          sweep.setXYZW(v, r.dx, 2 * r.dy * u - down, 1.26 - 0.74 * u - 0.16 * roll, sign * radius)
          normal.setXYZ(v++, r.side * 0.28, 0.32, 0.9)
        }
      }
    }
    sweep.needsUpdate = true
    pos.needsUpdate = true
    normal.needsUpdate = true
  }
  g.follow()
  return g
}

// Resample both moving GNM lid rims at one-millimetre spacing. The eye
// shader can now measure the actual distance to either lid during a blink.
export function aperture(skin, center, table, centralOnly = false, depth = null, outer = null) {
  const p = skin.attributes.position
  for (const offset of [0, 6128]) {
    const pick = (loop, x, sample, recordDepth = true) => {
      let prev = loop[0] + offset
      for (let j = 1; j < loop.length; j++) {
        const k = loop[j] + offset
        if (Math.abs(p.getX(k)) >= x) {
          const start = Math.abs(p.getX(prev))
          const f = T.MathUtils.clamp(
            (x - start) / Math.max(0.01, Math.abs(p.getX(k)) - start),
            0,
            1,
          )
          if (recordDepth && depth) depth[sample] = T.MathUtils.lerp(p.getZ(prev), p.getZ(k), f)
          return T.MathUtils.lerp(p.getY(prev), p.getY(k), f)
        }
        prev = k
      }
      if (recordDepth && depth) depth[sample] = p.getZ(prev)
      return p.getY(prev)
    }
    for (let i = centralOnly ? 16 : 0; i <= (centralOnly ? 16 : 32); i++) {
      const x = center.x + i - 16,
        k = i * 4 + (offset ? 2 : 0)
      table[k] = pick(upper, x, k, !outer)
      table[k + 1] = pick(lower, x, k + 1, !outer)
      if (outer) {
        // The socket rim above runs partly behind the globe. Light
        // reaches the eye past the anterior lip of each moving lid.
        outer[k] = pick(outerTop, x, k)
        outer[k + 1] = pick(outerBottom, x, k + 1)
      }
    }
  }
}

// The cheek and the contracting eyelid both engage the orbital muscle.
// Use the same response for the moving seam and its changing reflection.
export function lidCompression(weights, suffix, drive) {
  const blink = T.MathUtils.smoothstep(weights['eyes_closed' + suffix] || 0, 0.26, 0.98)
  const cheek = T.MathUtils.smoothstep(weights['cheek_raiser' + suffix] || 0, 0.16, 0.6)
  return drive * blink * cheek
}

// Only the exterior surface of the upper lid can slide across the cornea.
// The internal rim and socket naturally continue behind the eyeball.
export function lidContact(template, skin, eyes) {
  const sheet = []
  for (const id of new Set(skin)) {
    const i = id * 3
    const x = Math.abs(template[i]),
      y = template[i + 1],
      z = template[i + 2]
    if (x > 19 && x < 47 && y > 3.74 && y < 15 && z > 93.3) sheet.push(i)
  }
  function depth(p, x, y) {
    let front = -Infinity
    for (let i = 0; i < eyes.length; i += 3) {
      const a = eyes[i] * 3,
        b = eyes[i + 1] * 3,
        c = eyes[i + 2] * 3
      if (
        x < Math.min(p[a], p[b], p[c]) ||
        x > Math.max(p[a], p[b], p[c]) ||
        y < Math.min(p[a + 1], p[b + 1], p[c + 1]) ||
        y > Math.max(p[a + 1], p[b + 1], p[c + 1])
      )
        continue
      const dx = x - p[a],
        dy = y - p[a + 1],
        u = p[b] - p[a],
        v = p[b + 1] - p[a + 1],
        s = p[c] - p[a],
        t = p[c + 1] - p[a + 1]
      const area = u * t - v * s
      if (area < 1e-6) continue
      const B = (dx * t - dy * s) / area,
        C = (dy * u - dx * v) / area
      if (B >= 0 && C >= 0 && B + C <= 1)
        front = Math.max(front, p[a + 2] * (1 - B - C) + p[b + 2] * B + p[c + 2] * C)
    }
    return front
  }
  // A margin can move by a millimetre while its nearest neighbor
  // moves by only a few hundredths. Continue the correction smoothly
  // across nearby tissue in millimetres, independent of triangulation.
  const field = [],
    sites = []
  for (const offset of [0, 6128])
    for (const id of [...outerTop, ...outerBottom]) sites.push(3 * (id + offset))
  for (const id of new Set(skin)) {
    const j = id * 3
    if (Math.abs(template[j + 1]) < 29 && template[j + 2] > 52 && Math.abs(template[j]) < 65)
      field.push(j)
  }
  const lifts = new Float32Array(sites.length)
  const delta = new Float32Array(field.length)
  function wrap(p, driveL, driveR, weights, elevation) {
    // Translate the aperture with an upward fixation. Keep the canthi
    // anchored, ease out on closure and solve for depth after movement.
    const liftAngle = T.MathUtils.smoothstep(elevation, 0.06, 0.245)
    if (liftAngle > 0) {
      for (const [offset, suffix] of [
        [0, '_l'],
        [6128, '_r'],
      ]) {
        const vertical = liftAngle * (offset ? driveR : driveL)
        const blink = weights['eyes_closed' + suffix] || 0
        // At full native lift the upper margin is already at its
        // allowed ceiling. Do not add a second upward excursion.
        const wide = weights['upper_lid_raiser' + suffix] || 0
        const raise =
          vertical *
          (1 - T.MathUtils.smoothstep(blink, 0.04, 0.54)) *
          (1 - T.MathUtils.smoothstep(wide, 0.57, 0.99))
        if (!raise) continue
        const top = 3 * (outerTop[8] + offset),
          bottom = 3 * (outerBottom[7] + offset)
        const x = (p[top] + p[bottom]) * 0.5,
          y = (p[top + 1] + p[bottom + 1]) * 0.5,
          z = (p[top + 2] + p[bottom + 2]) * 0.5
        for (const j of field) {
          const u = (p[j] - x) / 16,
            v = (p[j + 1] - y) / 17,
            w = (p[j + 2] - z) / 14
          const falloff = 1 - u * u - v * v - w * w
          if (falloff > 0) p[j + 1] += raise * falloff * falloff * (0.88 - 0.24 * v)
        }
      }
    }
    // A squeeze recruits the lower lid as well as the upper one.
    // Carry the closed seam up with the cheek before wrapping the
    // margins over the globe. Preserve the opening on the other side.
    for (const [offset, suffix] of [
      [0, '_l'],
      [6128, '_r'],
    ]) {
      const lift = lidCompression(weights, suffix, offset ? driveR : driveL)
      if (!lift) continue
      const top = 3 * (outerTop[8] + offset),
        bottom = 3 * (outerBottom[7] + offset)
      const x = (p[top] + p[bottom]) * 0.5,
        y = (p[top + 1] + p[bottom + 1]) * 0.5,
        z = (p[top + 2] + p[bottom + 2]) * 0.5
      for (const j of field) {
        const a = (p[j] - x) / 19,
          b = (p[j + 1] - y) / 17,
          c = (p[j + 2] - z) / 18
        const d = 1 - a * a - b * b - c * c
        if (d > 0) p[j + 1] += 2.16 * lift * d * d
      }
    }
    for (let k = 0; k < sites.length; k++) {
      const i = sites[k]
      const clearance = depth(p, p[i], p[i + 1]) + 0.31 - p[i + 2]
      lifts[k] = Math.min(2.85, Math.max(0, clearance)) * (p[i] > 0 ? driveL : driveR)
    }
    for (let t = 0; t < field.length; t++) {
      const j = field[t]
      let lift = 0
      for (let k = 0; k < sites.length; k++) {
        if (lifts[k] <= lift) continue
        const i = sites[k]
        const dx = p[j] - p[i]
        if (Math.abs(dx) >= 9) continue
        const dy = p[j + 1] - p[i + 1]
        if (Math.abs(dy) >= 9) continue
        const dz = p[j + 2] - p[i + 2]
        const w = 1 - (dx * dx + dy * dy + dz * dz) / 81
        if (w > 0) lift = Math.max(lift, lifts[k] * w * w)
      }
      delta[t] = lift
    }
    for (let t = 0; t < field.length; t++) p[field[t] + 2] += delta[t]
  }
  return (p, rest, weights, drive = 0, elevation = 0, capture = 0) => {
    const left = weights.eyes_closed_l || 0,
      right = weights.eyes_closed_r || 0
    // A unilateral blink needs the same clearance over its globe
    // as a bilateral blink. Keep the other eye at the captured depth.
    const driveL = drive + capture * T.MathUtils.smoothstep(left, 0.01, 0.26)
    const driveR = drive + capture * T.MathUtils.smoothstep(right, 0.01, 0.26)
    if (driveL > 0 || driveR > 0) wrap(p, driveL, driveR, weights, elevation)
    if (Math.max(left, right) <= 0.38) return
    let peak = -Infinity
    for (let i = 0; i < eyes.length; i++) peak = Math.max(peak, p[eyes[i] * 3 + 2])
    for (const i of sheet) {
      const weight =
        T.MathUtils.smoothstep(p[i] > 0 ? left : right, 0.38, 0.76) *
        T.MathUtils.smoothstep(rest[i + 1] - p[i + 1], 1.5, 4.7)
      if (!weight || p[i + 2] > peak + 0.76) continue
      // The globe bulges between the vertices of a lid triangle. Keep
      // a fraction of a millimetre for that curvature plus tissue depth.
      const lift = depth(p, p[i], p[i + 1]) + 0.76 - p[i + 2]
      if (lift > 0) p[i + 2] += weight * Math.min(1.8, lift)
    }
  }
}
