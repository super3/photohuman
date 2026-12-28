import { MathUtils } from 'three'

const smooth = MathUtils.smoothstep
const spanOf = (r) => r[6127 * 3] - r[12255 * 3]

// Some fits of an emphatically raised brow leave an additional lift
// in the neutral mesh. Require both a high neutral brow and an upward
// displacement in the source. Offsets cancel in the photographed pose.
// This only operates on arrays decoded for rendering, never on disk.
export function neutralBrow(rest, source) {
  const span = spanOf(rest)
  if (!(span > 65 && span < 135)) return 0
  const curve = (offset) => {
    const y = (id) => rest[(id + offset) * 3 + 1]
    const lift = 0.5 * (source[(959 + offset) * 3 + 1] + source[(968 + offset) * 3 + 1])
    const height = (y(959) - y(6118)) / span
    return smooth(lift, 2.8, 6.6) * MathUtils.clamp((height - 0.231) * span, 0, 6.15)
  }
  const left = curve(0),
    right = curve(6128)
  if (left + right === 0) return 0
  for (let i = 0; i < 12466 * 3; i += 3) {
    const x = rest[i],
      y = rest[i + 1],
      z = rest[i + 2]
    if (y < 6 || y > 62 || z < 58) continue
    const h = smooth(y, 7, 24) * (1 - smooth(y, 32, 62))
    const v = smooth(z, 58, 88) * (1 - smooth(Math.abs(x), 44, 68))
    const correction =
      h *
      v *
      (0.71 + 0.29 * smooth(Math.abs(x), 4, 33)) *
      MathUtils.lerp(right, left, smooth(x, -16, 16))
    rest[i + 1] -= correction
    source[i + 1] += correction
  }
  return Math.max(left, right)
}

// Scale added width by outer eye span. Only compensate for short
// lip corners when the character starts to smile.
export function smileWidth(p, rest, amount) {
  const span = spanOf(rest)
  if (!(span > 65 && span < 135 && amount > 0)) return p
  const narrow = 1 - smooth((rest[4565 * 3] - rest[10693 * 3]) / span, 0.48, 0.55)
  if (!narrow) return p
  const out = { ...p }
  for (const side of ['_l', '_r']) {
    const w = (key) => p[key + side] || 0
    const pull = amount * narrow * smooth(w('lip_corner_puller'), 0.29, 1)
    if (!pull) continue
    out['dimpler' + side] = Math.min(1, w('dimpler') + 0.62 * pull)
    out['lip_stretcher' + side] = Math.min(1, w('lip_stretcher') + 0.28 * pull)
  }
  return out
}

// Apply a small, smooth cross-section adjustment to the exposed part
// of the GNM tongue. The root and the part inside the teeth stay put.
export function tongueTip(pos, p) {
  const weight = smooth(p.tongue_out || 0, 0.54, 0.92)
  if (!weight) return
  const side = (p.tongue_left || 0) - (p.tongue_right || 0)
  const rim = pos[12275 * 3 + 2]
  const press = smooth(Math.abs(side), 0.12, 0.3)
  for (let i = 14676 * 3; i <= 15608 * 3; i += 3) {
    const free = weight * smooth(pos[i + 2] - rim, -13, 8)
    if (!free) continue
    const x = pos[i] - side * 47
    const tip = smooth(pos[i + 2] - rim, 0, 15)
    pos[i] += free * ((0.17 + 0.31 * tip) * x + side * 18)
    pos[i + 1] += free * (1.1 + press * (1.4 + tip * 1.5) + tip * 1.1)
    pos[i + 2] += free * (2.3 - 1.7 * tip)
  }
}

// A low brow can exhaust the usual range before a wide-eyed pose.
// Measure each side of the neutral fit and extend only the upper
// part of the two native GNM lift curves. The saved mix is unchanged.
export function browTravel(rest, weights, amount, deform) {
  const span = spanOf(rest)
  if (!(span > 65 && span < 135 && amount > 0)) return
  for (const [side, offset] of [
    ['_l', 0],
    ['_r', 6128],
  ]) {
    const h = (rest[3 * (959 + offset) + 1] - rest[3 * (6118 + offset) + 1]) / span
    const low = 1 - smooth(h, 0.218, 0.249)
    if (!low) continue
    for (const channel of ['inner_brow_raiser', 'outer_brow_raiser']) {
      const name = channel + side
      const w = weights[name] || 0
      if (w > 0.67) deform(name, amount * low * 0.424 * smooth(w, 0.67, 1))
    }
  }
}
