import { MathUtils } from 'three'
const smooth = MathUtils.smoothstep

function profile(ref, triangles) {
  // Wet margin loops in the native GNM v4 mesh. The lips can touch
  // in the neutral scan. Travel along each surface across the folds.
  function rings(seeds) {
    const map = new Map(seeds.map(k => [k, 0]))
    for (let d = 1; d <= 9; d++) {
      for (let i = 0; i < triangles.length; i += 3) {
        const a = triangles[i], b = triangles[i+1], c = triangles[i+2]
        if (!(map.get(a)<d || map.get(b)<d || map.get(c)<d)) continue
        if (!map.has(a)) map.set(a, d)
        if (!map.has(b)) map.set(b, d)
        if (!map.has(c)) map.set(c, d)
      }
    }
    return map
  }
  const top = rings([10693, 10740, 10750, 10761, 10753, 10754, 12275, 4626, 4625, 4633, 4622, 4612, 4565])
  const bottom = rings([11283, 10784, 10766, 10763, 10760, 10757, 10706, 4578, 4629, 4632, 4635, 4638, 4656, 5155])
  const out = []
  for (const k of new Set([...top.keys(), ...bottom.keys()])) {
    const a = top.get(k) ?? 10, b = bottom.get(k) ?? 10
    const r = Math.min(a, b)
    const u = ref[3*k], x = Math.abs(u), z = ref[3*k+2]
    const weight = (1-smooth(r, .2, 9.5))*smooth(z, 78, 98)
    const side = smooth(x, 3, 21)
    const corner = smooth(x, 6, 21)*(1-smooth(x, 25, 39))
    const topShare = smooth(b-a, -3.5, 3.5)
    const pad = (1-smooth(x, 16, 25))*(1-smooth(r, 1, 7))
    if (weight > 0) out.push([3*k, weight, side, corner, pad*topShare, pad*(1-topShare), Math.sign(u)])
  }
  return out
}

// Vertex indices are fixed in GNM v4. Cache sparse weights by topology.
const cache = new WeakMap()
export function response(p, w, amount, ref, triangles) {
  const pull = Math.min(w.lip_corner_puller_l||0, w.lip_corner_puller_r||0)
  const grin = smooth(pull, .34, .90)
  const gap = p[3 * 12275+1]-(p[3 * 10706+1]+p[3 * 4578+1])*.5
  // No additional contact correction on a closed mouth or a yawn.
  const active = amount*grin*smooth(gap, 2.2, 7.1)*(1-smooth(gap, 12, 24))
  if (!active) return
  const stretch = ((w.lip_stretcher_l||0)+(w.lip_stretcher_r||0))*.5
  const extension = smooth(stretch, .22, .57)
  const width = -0.52 + 1.28 * (extension-.5)
  const drop = 0.57
  // Balance the wet edges as the jaw descends through a smile.
  const jaw = w.jaw_drop || 0
  const tension = smooth(jaw, .243, .368)
  const roll = (tension * 2 - 1) * 0.83 - 0.12
  const lift = roll, low = roll
  // Let the lower rim rest against the biting edges without
  // lifting the inner lip through the front two upper incisors.
  const enamel = Math.min(p[16297 * 3 + 1], p[16464 * 3 + 1])
  const rim = Math.max(p[10706 * 3 + 1], p[4578 * 3 + 1])
  const limit = enamel - rim - 0.26
  const excess = active * low - limit
  const pressure = .5 * (excess + Math.hypot(excess, .065))
  // The central lower rim may lie several millimeters above the
  // biting plane on a fitted jaw. Release the pressure as the
  // smile relaxes, even when the uncorrected lips still intersect.
  const contact = Math.min(pressure, active * 2.65)
  let shape = cache.get(triangles)
  if (!shape) {
    shape = profile(ref, triangles)
    cache.set(triangles, shape)
  }
  for (const [i, weight, side, corner, top, bottom, sign] of shape) {
    const f = weight * active
    p[i] += f * width * sign * side
    p[i+1] += f * (top * (lift + 0.16 * side) - corner * drop)
          + weight * bottom * (active * low - contact)
  }
}
