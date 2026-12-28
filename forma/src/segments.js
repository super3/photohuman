import * as T from 'three'

// The two sides of each curl use the same tangent. On the coarser path use
// a bisector for the silhouette and retain the actual tangent for shading.
// Adjacent edges then meet at a shared pair of vertices even on tight turns.
function bisectors(g, start, end) {
  const index = g.index.array
  const pos = g.attributes.position
  const axis = new T.Vector3(), last = new T.Vector3(), tmp = new T.Vector3()
  const packed = new Int8Array(3 * pos.count)
  function store(i, t) {
    for (let j = 0; j < 3; j++) {
      const value = Math.round(t.getComponent(j) * 127)
      packed[3 * i + j] = packed[3 * i + j + 3] = value
    }
  }
  for (let p = start; p < end; p += 6) {
    const a = index[p], b = index[p + 2]
    axis.fromBufferAttribute(pos, b).sub(tmp.fromBufferAttribute(pos, a)).normalize()
    if (p > start && index[p - 4] === a) store(a, last.add(axis).normalize())
    else store(a, axis)
    if (p + 6 === end || index[p + 6] !== b) store(b, axis)
    last.copy(axis)
  }
  g.setAttribute('secant', new T.BufferAttribute(packed, 3, true))
}

// Refit the existing single-sample software preview once per head, in rest
// millimeters. Preserve every selected root and tip and the blending order.
// We write into the preview range only. Full geometry and poses stay shared.
export function chords(g, beard) {
  const index = g.index
  if (!g.preview || !index) return
  g.preview(true)
  const { start, count } = g.drawRange
  g.preview(false)
  const end = start + count
  if (!start || !count || count % 6 || end > index.count) return
  const src = index.array
  const { position, sweep, silverRoot } = g.attributes
  if (!sweep || (beard && !silverRoot)) return
  const points = position.array, tangent = sweep.array
  const path = new Int32Array(64), prev = new Int32Array(64)
  const cost = new Float64Array(path.length)
  const smooth = T.MathUtils.smoothstep
  let dst = start

  // Measure the whole original strand between candidates. Blend nearest
  // projection with length fraction to discourage chords that would slide
  // pigment too far along a shaft. Also penalize missing tangent changes.
  function error(a, b, budget) {
    const i = 3 * a, j = 3 * b
    const x = points[i], y = points[i + 1], z = points[i + 2]
    const dx = points[j] - x, dy = points[j + 1] - y, dz = points[j + 2] - z
    const inv = 1 / Math.max(.0001, dx * dx + dy * dy + dz * dz)
    let peak = 0
    for (let k = a + 2; k < b; k += 2) {
      const p = 3 * k, fwd = 4 * k
      const ox = points[p] - x, oy = points[p + 1] - y, oz = points[p + 2] - z
      const along = Math.max(0, Math.min(1, (ox * dx + oy * dy + oz * dz) * inv))
      const t = .67 * along + .33 * ((k - a) / (b - a))
      const ex = ox - t * dx, ey = oy - t * dy, ez = oz - t * dz
      const dot = tangent[fwd] * dx + tangent[fwd + 1] * dy + tangent[fwd + 2] * dz
      const turn = 1 - Math.max(0, dot) * Math.max(0, dot) * inv
      const d2 = ex * ex + ey * ey + ez * ez + .75 * turn * turn
      if (d2 > budget) return Infinity
      peak = Math.max(peak, d2)
    }
    return peak / budget
  }

  function emit(j) {
    const i = prev[j]
    if (i) emit(i)
    const a = path[i], b = path[j]
    src[dst++] = a
    src[dst++] = a + 1
    src[dst++] = b
    src[dst++] = a + 1
    src[dst++] = b + 1
    src[dst++] = b
  }

  // Read one guide before compacting it. Consecutive nodes from the
  // incoming path are always admissible, so dst cannot overtake cursor.
  for (let cursor = start; cursor < end;) {
    let n = 1
    path[0] = src[cursor]
    do {
      path[n++] = src[cursor + 2]
      cursor += 6
    } while (cursor < end && n < path.length && src[cursor] === path[n - 1])
    const root = 3 * path[0]
    const x = Math.abs(points[root]), y = points[root + 1], z = points[root + 2]
    const tuft = beard ? smooth(-y, 92, 110) * smooth(silverRoot.getX(path[0]), .05, .43) : 0
    const side = smooth(x, 36, 65) * (1 - smooth(y, 63, 98))
    const outer = smooth(y, 68, 97) * smooth(z, -48, 49)
    const limit = beard ? 1.72 * (1 - .23 * tuft) : 1.87 * (1 - .16 * side - .17 * outer)
    const budget = limit * limit
    for (let j = 1; j < n; j++) {
      cost[j] = cost[j - 1] + 1
      prev[j] = j - 1
      for (let i = 0; i < j - 1; i++) {
        if (cost[i] + 1 >= cost[j]) continue
        const weight = cost[i] + 1 + .04 * error(path[i], path[j], budget)
        if (weight < cost[j]) {
          cost[j] = weight
          prev[j] = i
        }
      }
    }
    emit(n - 1)
  }
  if (!beard) bisectors(g, start, dst)
  const refresh = g.preview
  g.preview = (enabled) => {
    refresh(enabled)
    if (enabled) g.setDrawRange(start, dst - start)
  }
  index.needsUpdate = true
}
