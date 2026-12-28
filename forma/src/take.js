import curves from './take.json' with { type: 'json' }

export const takeDuration = 656 / 24

// Monotone cubic Hermite curves. Preserve a stationary hold and avoid
// overshooting an eyelid closure even on the shortest intervals.
function spline(keys) {
  const n = keys.length / 2
  const h = (i) => keys[2 * i + 2] - keys[2 * i]
  const slope = (i) => (keys[2 * i + 3] - keys[2 * i + 1]) / h(i)
  const v = new Float64Array(n)
  for (let i = 1; i < n - 1; i++) {
    const a = slope(i - 1),
      b = slope(i)
    if (a * b > 0)
      v[i] = (3 * (h(i - 1) + h(i))) / ((2 * h(i) + h(i - 1)) / a + (h(i) + 2 * h(i - 1)) / b)
  }
  return (t) => {
    if (t <= 0) return keys[1]
    if (t >= keys[2 * n - 2]) return keys[2 * n - 1]
    let l = 0,
      r = n - 1
    while (r - l > 1) {
      const m = (r + l) >> 1
      if (keys[2 * m] > t) r = m
      else l = m
    }
    const dt = h(l),
      f = (t - keys[2 * l]) / dt
    return (
      keys[2 * l + 1] +
      (keys[2 * r + 1] - keys[2 * l + 1]) * f * f * (3 - 2 * f) +
      dt * f * (1 - f) * ((1 - f) * v[l] - f * v[r])
    )
  }
}
const c = Object.fromEntries(Object.entries(curves).map(([k, v]) => [k, spline(v)]))
const sat = (x) => Math.min(1, Math.max(0, x))

// A rapid blink covers the iris before the next samples of gaze
// are reliable. Follow the closing slope on the measured timeline,
// retaining the fitted lag on the return to a resting aperture.
const lidAt = (t) => {
  const prev = c.lid(Math.max(0, t - 1 / 48))
  const next = c.lid(t + 1 / 48)
  const closing = sat((prev - next - 0.46) / 2.82)
  const side = sat((c.orbit(t) - c.pan(t) - 9) / 9)
  const phase = side * closing * closing * (3 - 2 * closing)
  const rising = sat((next - prev - 0.3) / 1.4)
  const lift = side * rising * sat((9 - next) / 2.4)
  return c.lid(Math.max(0, t - 0.016 + 0.0149 * phase + 0.006 * lift))
}

// The paired distance track collapses a wink to a bilateral squint.
// Express this gesture separately in native GNM channels. Both eyes
// meet first, then the actor's right lid releases against some tension.
const wink = spline([0, 0, 357, 0, 360, 1, 379, 1, 381, 0])
const holdLeft = spline([0, 0, 359, 0, 360, 0.44, 361, 1, 378.83, 1, 380.22, 0])
const shutRight = spline([
  0, 0, 359, 0, 360, 0.19, 361.22, 1, 362, 0.67, 363, 0.34, 365, 0.24, 371, 0.19, 376, 0.24, 379,
  0.23, 380.09, 0,
])
const squeeze = spline([0, 0, 359, 0, 362, 0.8, 366, 1, 378, 1, 381, 0])

// Fit camera, head and jaw together from measured face landmarks
// and the outline of the hair. See tests/grin_joint.py.
// Retargeting offsets in frame time for the two smiles in Studio.
// Joint angles are degrees, camera rise is mm. The remaining
// channels are normalized, as in the base performance curves.
const retarget = {
  frames: [57, 60, 68, 71, 74, 77, 80, 83, 86, 89, 92, 95, 98, 101, 104, 107, 110, 117, 120, 226, 229, 234, 237, 240, 243, 246, 249, 252, 255, 258, 261, 264, 267, 270, 281, 284],
  nod: [0, 0, -0.078, 0.47, 1.115, 1.805, 1.651, 1.307, 0.955, 0.6, 0.222, -0.188, -0.69, -1.188, -1.053, -0.899, -0.636, 0.015, 0, 0, 0, -1.246, -1.123, -0.81, -0.461, -0.041, -0.092, -0.576, -0.949, -0.926, -0.663, -0.65, -1.133, -1.502, 0, 0],
  turn: [0, 0, -1.27, -0.849, -0.287, 0.424, 1.131, 1.688, 2.344, 2.937, 2.143, 1.347, 1.65, 1.6, 0.347, -0.239, -0.426, -0.015, 0, 0, 0, -2.107, -1.22, -0.266, 0.519, 0.786, 1.029, 1.3, 1.373, 1.246, 0.962, 0.571, 0.209, 0.047, 0, 0],
  roll: [0, 0, 0.118, -0.008, -0.222, -0.491, -0.631, -0.679, -0.619, -0.622, -0.816, -0.982, -0.908, -0.697, -0.642, -0.55, -0.52, 0, 0, 0, 0, 0.007, -0.111, -0.069, -0.03, -0.276, -0.497, -0.649, -0.726, -0.554, -0.133, 0.142, 0.232, 0.152, 0, 0],
  pan: [0, 0, -0.001045, -0.000683, -9.3e-05, 0.000522, 0.001296, 0.002257, 0.002167, 0.001292, 0.003591, 0.005191, 0.002595, 0.000642, 0.002114, 0.001855, 0.001153, 0, 0, 0, 0, -0.004971, -0.004197, -0.003582, -0.003359, -0.00246, -0.003102, -0.004622, -0.005278, -0.005049, -0.004742, -0.00441, -0.004454, -0.005311, 0, 0],
  height: [0, 0, -0.53, -0.629, -0.802, -1.042, -0.524, -0.054, 0.233, 0.409, 0.601, 0.857, 1.178, 1.383, 0.977, 0.79, 0.652, 0.021, 0, 0, 0, -0.792, -1.913, -3.329, -4.258, -4.59, -4.594, -4.577, -4.547, -4.296, -3.817, -3.545, -3.513, -3.888, 0, 0],
  scale: [0, 0, -0.009021, -0.003095, 0.004644, 0.012693, 0.019735, 0.02162, 0.022058, 0.021537, 0.020682, 0.019375, 0.018216, 0.019063, 0.018304, 0.01647, 0.013431, 0.001167, 0, 0, 0, -0.012773, -0.010794, -0.01077, -0.017103, -0.030469, -0.037658, -0.034379, -0.027141, -0.024671, -0.027934, -0.026723, -0.020082, -0.012545, 0, 0],
  jaw: [0, 0, 0.025828, 0.01888, 0.010956, 0.007548, 0.011914, 0.017908, 0.020056, 0.019427, 0.01637, 0.009052, -0.001016, -0.00582, 0.000676, 0.013061, 0.023655, -0.0015, 0, 0, 0, 0.02656, 0.021069, 0.014519, 0.00888, 0.003237, -0.001764, -0.005504, -0.008291, -0.010834, -0.012604, -0.010828, -0.005413, -0.000963, 0, 0],
}
// Reuse the same monotone curves between samples, including at
// non-integer frame rates and when the hair reads an earlier pose.
const align = (v) => spline(v.flatMap((a, i) => [retarget.frames[i], a]))
const nod = align(retarget.nod)
const turn = align(retarget.turn)
const bank = align(retarget.roll)
const pan = align(retarget.pan)
const rise = align(retarget.height)
const scale = align(retarget.scale)
const mandible = align(retarget.jaw)

export function directTake(m, s, t, onlyMotion) {
  const view = c.pan(t) - c.orbit(t)
  const laugh = sat((c.width(t) - 61) / 21)
  // The capture includes the controls at camera right. Retarget
  // the cropped scene, including its larger parallax at close range.
  const left = sat((-view - 16) / 15)
  const close = sat((c.size(t) - 36) / 8)
  m.yaw = c.pan(t) - 3.93 - 0.93 * close - 2.94 * left + view * 0.029 - 0.074 * Math.max(0, -view)
  m.pitch =
    c.tilt(t) +
    3.57 +
    0.019 * Math.max(0, -view) -
    0.54 * laugh -
    0.029 * Math.max(0, view) +
    0.067 * Math.min(0, c.lift(t))
  m.roll = c.roll(t) + 1.97 - 0.014 * c.lift(t) * view
  const inclination = m.pitch
  const height = -(c.gazeY(t) + 3) * 0.069 + 0.24
  // When the head tips down during an upward glance, the previous
  // Euler correction double-counted part of the measured camera tilt.
  // Preserve the original horizontal projection before compensating.
  const oblique = sat((Math.abs(view) - 19) / 11)
  const effort =
    sat((inclination - 6.5) / 4.1) * sat((height - 0.168) / 0.138) * (1 - 0.48 * oblique)
  m.pitch -= 2.08 * effort + 0.18 + 0.51 * (1 - close) + 0.64 * sat((8 - view) / 20)
  // Correct for the off-centre pivot of the orbit. Apply this to the
  // previous pose too, so it does not produce false hair acceleration.
  const farSide = sat((6 - view) / 22)
  m.yaw -= 1.34 - 1.53 * farSide
  // As the jaw opens, the chin descends and the head tilts
  // slightly forward. Preserve the existing axis on narrower vowels.
  const peak = sat((c.gap(t) - 19.8) / 12)
  m.pitch += 0.31 + 1.3 * peak * peak * (3 - 2 * peak)
  m.roll += 0.15
  // Correct the head frame before computing ocular pursuit. At a
  // large side angle, projecting the two outer corners onto a line
  // exaggerates yaw and rotates the measured eye line.
  const lateral = sat((-view - 22) / 14)
  const bias = lateral * lateral * (3 - 2 * lateral)
  m.yaw += 3.18 * bias
  m.roll += 3.59 * bias
  // A wide smile and an off-centre view both bias the estimated
  // inclination. Filter only the framing correction, with no lag
  // on the eyelids, speech or gaze. Sample the same curve for hair.
  const spread =
    0.4 * c.width(t) +
    0.24 * (c.width(t - 1 / 24) + c.width(t + 1 / 24)) +
    0.06 * (c.width(t - 2 / 24) + c.width(t + 2 / 24))
  const smile = sat((spread - 61) / 21)
  const pitchBias = 0.92 + 1.59 * farSide + 2.07 * smile
  const yawBias = (0.83 + 0.97 * close) * (1 - farSide)
  m.pitch -= pitchBias
  m.yaw += yawBias
  m.roll += (1.38 * farSide - 1) * close - 0.34 * (1 - close) + 0.11 * Math.max(0, c.roll(t))
  const frame = 24 * t
  m.pitch -= nod(frame)
  m.yaw -= turn(frame)
  m.roll += bank(frame)
  if (onlyMotion) return
  m.orbit = c.orbit(t)
  m.lift = c.lift(t)
  m.dolly = c.size(t) * 0.0203 + 0.075 + 0.008 * laugh + 0.027 * effort
  m.offsetX =
    c.shift(t) * 0.01 +
    (0.023 - 0.00027 * view) * (c.size(t) / 45) +
    0.00583 +
    0.005 * left -
    0.0024 * farSide
  // The eye line and projected chin both drift high as the camera
  // pulls away and the jaw relaxes. Keep the focus point between them.
  m.dolly += 0.005 * (1 - close)
  m.dolly += 0.016 * farSide * close
  m.raise =
    10.58 -
    2.86 * close -
    5.78 * left +
    5.2 * effort +
    0.51 * c.lift(t) +
    0.22 * c.roll(t) -
    1.8 * laugh
  // Let the torso settle independently of the head. Vertical travel
  // and side lean are millimetres at the sternum and outer collar.
  const settle = (start, end) => {
    const w = sat((t - start) / (end - start))
    return w * w * (3 - 2 * w)
  }
  // Foreshortening also reduces the tracked size when the actor
  // turns away at close range. Keep the camera near the observed
  // eye line during that move. Leave the distant orbit unchanged.
  const obliqueClose = sat((c.size(t) - 38) / 5)
  const nearTurn = sat((-view - 9) / 14)
  const follow = obliqueClose * nearTurn * nearTurn * (3 - 2 * nearTurn)
  m.dolly *= 1 + 0.017 * follow
  m.offsetX += 0.0039 * follow
  m.raise -= 0.83 * follow
  // The projected eye line moves with rotation around the neck.
  // Compensate in the camera without translating the skin or hair.
  const nearSide = close * (1 - farSide)
  m.raise +=
    1.46 * pitchBias + 1.12 * smile + nearSide * (0.67 + 2.15 * sat((c.tilt(t) - 2) / 3))
  m.offsetX +=
    0.0021 * smile -
    0.0036 * yawBias +
    0.0025 * (1 - close) +
    0.005 * nearSide * (sat((c.tilt(t) - 1.4) / 3.4) - 0.53)
  m.dolly *= 1 + 0.021 * smile + 0.003 * farSide + 0.003 * close
  m.offsetX += pan(frame)
  m.raise += rise(frame)
  m.dolly *= 1 + scale(frame)
  const shrug = Math.exp(-(((t - 23.397) / 0.365) ** 2))
  const lean = settle(17.7, 21.6)
  const release = settle(22.3, 23.8)
  const relax = settle(26.39, 27.31)
  const forward = settle(3.07, 5.53)
  m.shoulderRise =
    -6.35 +
    4.5 * forward +
    1.9 * settle(11.5, 16.7) +
    5.05 * lean -
    3.02 * release +
    8.38 * shrug -
    7.5 * relax
  // A portion of the head's lateral travel comes from a lean above
  // the shoulders. Express its counter-motion in rest-space millimetres.
  m.chestSlide = (-412 * m.offsetX - 2.8) / Math.max(0.7, m.dolly)
  m.shoulderLean = 1.15 - 5.12 * forward + 9.65 * lean - 4.92 * release + 6.48 * shrug
  m.breath = 0.71 * Math.sin(t * 2.37)
  m.focus = 0.32
  // The empirical gaze is an image-space quantity. The nearer eye
  // spreads horizontally with yaw even at a fixed point of regard.
  const reach = c.glance(t) - 50
  m.x = reach * 0.0168 + 0.001 - 0.00361 * view + 0.0042 * c.roll(t)
  // At oblique angles the visible part of the iris moves less than
  // the eye axis. Keep small fixations nearly unchanged and reserve
  // additional upward travel for the pitch correction below.
  const raised = sat((height - 0.202) / 0.068)
  const wide = Math.max(0, reach - 5)
  m.x += ((1 - raised) * 0.12 * wide * wide) / (wide * wide + 10)
  m.x -= 0.0076 * Math.max(0, -reach - 4)
  m.x += 0.024 * (1 - raised) * (1 - sat(Math.abs(reach) / 10))
  // Foreshortening hides some iris travel in a lateral glance.
  // Keep a neutral gaze and frontal views on the fitted axes.
  const sideLook = sat((-view - 9) / 13)
  m.x -= 0.037 * sideLook * sat((-m.x - 0.115) / 0.26) * (1 - 0.65 * sat((-m.x - 0.4) / 0.185))
  // Preserve ocular rotation when the fixation leads a head turn.
  // At large eccentricities the camera-contact term otherwise pulls
  // averted eyes back onto the lens. Retain the direct forward gaze.
  const away = sat((-m.x - 0.15) / 0.32)
  const lead = away * away * (3 - 2 * away)
  m.x -= 0.111 * bias * lead
  // Ease into the eye rig's outer limit without freezing pursuit.
  if (m.x < -0.61) m.x = -0.61 - 0.03 * Math.tanh((-0.61 - m.x) / 0.03)
  m.y = height + 0.066 * effort - 0.032 * sat((height - 0.245) / 0.065)
  const glance = sideLook * sat((6 - c.tilt(t)) / 6) * sat((lidAt(t) - 5.3) / 3.5)
  m.y += 0.034 * glance
  // The lid raiser begins to saturate at large openings. Reserve
  // additional travel for wide eyes or an opposing brow contraction.
  const open = sat((lidAt(t) - 10.62) / 1.17)
  const opposing = sat((24.2 - c.brow(t)) / 1.75) * effort
  m.lidFollow = Math.max(open * (1 - 0.21 * oblique), opposing, effort * 0.86, 0.32 * (1 - oblique))
  m.lidFollow *= 1 - 0.51 * glance
  // Looking up from a tipped head changes the projected center of
  // the nearer iris. Restore lateral travel on elevated glances.
  const upward = sat((inclination - 6.7) / 3.42) * sat((height - 0.185) / 0.061)
  m.x += 0.01 * effort + 0.095 * upward * sat((m.x + 0.061) / 0.15)
  // A covered iris is not a new point of regard. Carry the fixation
  // between the last binocular samples while the other lid is shut.
  const cover = squeeze(t * 24)
  const focus = settle(14.92, 15.84)
  m.x += cover * (0.053 + 0.051 * focus - m.x)
  m.y += cover * (0.279 - 0.032 * focus - m.y)
}

// Fit normalized landmark distances to Google's OpenXR displacements.
// Keep lip rounding independent of the mandible and cheeks. The editor
// can still add expressions and adjust individual native channels.
export function perform(weights, s, t) {
  const put = (k, n) => {
    if (n > 0) weights[k] = sat((weights[k] || 0) + n)
  }
  const pair = (k, n) => {
    put(k + '_l', n)
    put(k + '_r', n)
  }
  const w = c.width(t),
    gap = c.gap(t),
    lip = c.smile(t)
  const grin = sat((w - 60) / 23)
  const round = sat(0.68 * c.pucker(t) + 0.32 * sat((56 - w) / 10))
  const open = sat((gap - 1.4) / 32)
  const corner = sat(0.91 * grin + 0.036 * (lip - 0.53 - 5 * open))
  const down = sat((-lip - 0.4) * 0.12)
  const brow = c.brow(t),
    lid = lidAt(t)
  const shut = s.blink ? sat((7.4 - lid) / 3.64) : 0
  // Preserve distinct raised expressions through the high end of
  // the performance, including the lifted arches on a full smile.
  const target = 1.069 + 0.144 * (brow - 26 + 0.39 * (lid - 10) + 1.36 * grin)
  const up = target < 0.76 ? sat(target) : 0.76 + 0.24 * (1 - Math.exp((0.76 - target) / 0.4))
  const arch = 0.242 * sat((24.2 - brow) / 2.35)
  // Relax the raised brow when the smiling cheek approaches the eye.
  const smileBrow = 0.123 * sat((grin - 0.50) * 2) * sat((c.tilt(t) - 4) / 2.6)
  pair('outer_brow_raiser', up * (1 - 0.145 * up) + arch - smileBrow)
  pair('inner_brow_raiser', 0.88 * up * (1 - 0.158 * up) + 0.43 * c.inner(t))
  pair('brow_lowerer', sat((23.77 - brow) / 4.4 + 0.165 * up * sat((grin - 0.25) * 2)))
  const frame = 24 * t
  const weight = s.blink ? wink(frame) : 0
  const smirk = squeeze(frame)
  const tension = s.blink ? smirk : 0
  const easeLid = sat((11.4 - lid) / 1.62) * sat((lid - 6.7) / 1.6)
  // Relax the lid over the iris during a level, sideways glance.
  const oblique = sat((c.orbit(t) - c.pan(t) - 8) / 12)
  const settle = oblique * sat((6 - c.tilt(t)) / 6) * sat((lid - 6.45) / 2.6)
  // The returning lid relaxes over a few frames after a deep blink.
  const previous = (dt) => sat((7.4 - c.lid(Math.max(0, t - dt))) / 2.35)
  const recovery =
    0.26 * previous(0.088) + 0.32 * previous(0.148) + 0.27 * previous(0.21) + 0.15 * previous(0.276)
  const recovering = sat((c.orbit(t) - c.pan(t) - 5) / 8) * sat((lid - 6.9) / 1.5) * recovery
  const raise =
    sat(0.926 + 0.226 * (lid - 10) - 0.128 * grin - 0.108 * easeLid) *
    (1 - (0.42 - 0.18 * sat((lid - 10.68) / 1.2)) * settle) *
    (1 - 0.92 * recovering)
  // A full smile already raises the cheek and brings the lid up.
  // Leave more of the measured opening when both mechanisms engage.
  const stretch = sat((grin - 0.42) / 0.58)
  const broad = stretch * stretch * (3 - 2 * stretch)
  // The projected mouth continues widening past the last useful
  // range of the corner puller. Follow the unsaturated measurement.
  const heldWidth = 0.64 * w + 0.36 * c.width(t - 0.052)
  const extension = sat((heldWidth - 74) / 12)
  const span = broad * (0.21 + 1.15 * extension) * (1 - 0.58 * sat((gap - 15) / 4))
  const lift = sat((c.tilt(t) - 4) / 3)
  const tighten = sat((9.1 - lid) * 0.15 + 0.26 * grin - 0.111 * broad)
  if (weight === 0) {
    // Retain the original channel accumulation order on ordinary blinks.
    pair('eyes_closed', shut)
    pair('upper_lid_raiser', raise * (1 - shut))
    pair('lid_tightener', tighten * (1 - shut))
    pair('cheek_raiser', 0.59 * grin)
  } else {
    for (const side of ['_l', '_r']) {
      const left = side === '_l'
      const closure = shut + weight * ((left ? holdLeft(frame) : shutRight(frame)) - shut)
      put('eyes_closed' + side, closure)
      put(
        'upper_lid_raiser' + side,
        (raise * (1 - weight) + weight * (left ? 0 : 0.18)) * (1 - closure),
      )
      put(
        'lid_tightener' + side,
        (tighten * (1 - weight) + weight * (left ? 0.25 : 0.19)) * (1 - closure),
      )
      put('cheek_raiser' + side, 0.59 * grin + tension * (left ? 0.53 : 0.09))
    }
    put('brow_lowerer_l', 0.35 * tension)
  }
  // The mouth briefly stretches toward the lifted cheek. Keep
  // this independent of the blink toggle, like other lip motion.
  put('lip_corner_puller_l', 0.105 * smirk)
  put('lip_corner_puller_r', 0.018 * smirk)
  pair('lip_stretcher', 0.123 * smirk)
  pair('lip_pressor', 0.12 * smirk)
  // At the peak of the smile the lip continues up the crowns
  // after the corners have reached full pull.
  const show = broad * sat((gap - 3) / 8)
  // Small jaw openings should not pull the corners into a smile.
  // Let a broad grin use the full range of the native channel.
  const rest = (1 - sat(grin * 2.7)) * (1 - 0.64 * round)
  pair('lip_corner_puller', corner * (1 - 0.62 * rest) - broad * 0.008)
  pair('lip_corner_depressor', down + 0.269 * rest * (1 - down))
  pair('dimpler', grin * 0.37 - 0.048 * broad)
  // Once the corners have reached full pull, the lips can still
  // stretch laterally. Allow less vertical travel for the same vowel.
  pair('lip_stretcher', 0.27 * grin + 0.263 * span - 0.045 * show - 0.026 * broad)
  // The corners start to release after the mouth centre. Hold a
  // fraction of the previous compression until the lips separate.
  const priorRound = c.pucker(t - 0.053)
  const release = sat((priorRound - 0.41) / 0.44) * sat((0.32 - open) / 0.23)
  const hold = 0.91 * release * Math.max(0, priorRound - round)
  pair('lip_pucker', (round + hold) * 0.93)
  pair('lip_tightener', sat(0.96 * (round + hold) + sat((61 - w) / 11) * 0.84))
  pair('upper_lip_raiser', 0.36 * grin + 0.115 * show + 0.21 * open * open + 0.13 * open)
  pair('lower_lip_depressor', 0.24 * open * open + 0.078 * grin - 0.041 * show)
  // Keep the chin low. Draw the lips together independently at the smile.
  // Compensate for the extra mandibular travel at the lip seam.
  const chin = mandible(frame) * sat(open * 4) * broad
  put('lips_toward', broad * sat(open * 4) * (0.1 - 0.008 * lift) + 0.96 * chin + 0.035 * show + 0.022 * broad)
  // Rounded lips meet before the incisors. At shallow openings
  // the lower lip also makes earlier contact in three-quarter view.
  const side = sat((Math.abs(c.pan(t) - c.orbit(t)) - 10) / 16)
  const seal = sat(1 - open * 1.42) * (1 - grin) * (0.243 * round + 0.081 * side * side)
  const jaw = sat(
    0.024 +
      0.081 * sat((gap - 0.35) / 2.2) +
      open * 0.92 -
      0.059 * open * open -
      0.109 * grin + (0.047 - 0.111 * lift) * sat(open * 4) * broad +
      0.036 * round -
      seal,
  )
  // GNM v4 opens the lip seam ~28 mm per unit of jaw, ~10 mm per
  // paired lower lip and ~9 mm per paired upper lip. Let the lips
  // shape small vowels while keeping the incisors closer together.
  // The maximum rising slope is below 1, so the jaw never reverses.
  const fade = (x) => {
    const f = sat(x)
    return f * f * (3 - 2 * f)
  }
  const share = fade((0.72 - jaw) / 0.3) * fade((0.59 - grin) / 0.44) * (1 - 0.74 * round)
  // In the oblique glance the near lip corner is foreshortened.
  // Ease out as the camera crosses the face or looks up at the jaw.
  const profile = fade((c.orbit(t) - c.pan(t) - 18) / 13) * fade((8 - c.tilt(t)) / 3.5)
  const obliqueVowel = profile * share * fade((gap - 1.8) / 3.14)
  pair('lip_stretcher', 0.166 * obliqueVowel)
  // A wider vowel recruits the mandible. Let the lower incisors
  // follow it into the shadow of the lip as the chin descends.
  // A steep view up into the mouth exaggerates the measured gap
  // relative to the teeth. Retain independent lip travel at eye
  // level and in the frontal transition between the two views.
  const lowAngle = fade((c.tilt(t) - 6.2) / 2.6) * fade((c.pan(t) - c.orbit(t) + 5) / 16)
  const speaking = share * fade((0.26 - grin) / 0.2) * lowAngle
  const glide = fade((jaw - 0.249) / 0.135) * speaking
  const travel = 0.155 * fade((jaw - 0.032) / 0.24) * share * (1 - 0.55 * glide)
  const narrow = fade((0.255 - jaw) / 0.127)
  // As the lip starts to seal, carry the lower crowns down
  // behind it instead of closing both arches at once.
  const partial = fade((jaw - 0.108) / 0.089) * fade((0.34 - jaw) / 0.105) * speaking
  // Foreshortening makes vowels seem wider in a deep turn.
  // Keep contact and rounded lip poses independent of this correction.
  const seat = fade((c.orbit(t) - c.pan(t) - 24) / 10) * obliqueVowel * fade((gap - 3.5) / 3)
  // A rounded and sealed mouth pushes both lips forward. Four paired
  // funnel actions open the seam by about 15.2 mm at full weight.
  // Compensate with lip contact (about 27.8 mm per unit).
  // When the mouth relaxes, the lower lip still projects for
  // a moment. Sample the continuous performance over the last
  // few samples to limit acceleration on a sudden release.
  const roundAt = dt => {
    const u = t + dt
    return fade((0.68 * c.pucker(u) + 0.32 * sat((56 - c.width(u)) / 10) - 0.49) / 0.39)
  }
  const onset = fade((round - 0.49) / 0.39)
  const trail = 0.25 * roundAt(-0.068) + 0.5 * roundAt(-0.046) + 0.25 * roundAt(-0.023)
  const purse = (0.23 * onset + 0.77 * Math.max(trail, onset)) * fade((0.24 - open) / 0.19)
  const funnel = 0.647 * purse
  for (const quadrant of ['lt', 'lb', 'rt', 'rb']) put('lip_funneler_' + quadrant, funnel)
  put('lips_toward', 0.605 * funnel)
  // A very open vowel stretches the corners as the mandible descends.
  // Limit the drop smoothly and release the lateral pull as it closes.
  const wide = fade((jaw - 0.531) / 0.35)
  const closing = fade((gap - c.gap(t + 0.048)) / 4)
  const descent = wide * (1 - 0.77 * closing)
  pair('lip_stretcher', 0.218 * descent)
  put('lips_toward', 0.048 * descent)
  // At small lip openings correct for the viewing angle. Let the
  // original rig handle a full seal and the open vowels.
  const lipView = fade((c.pan(t) - c.orbit(t) - 8) / 16)
  const smallGap = fade((gap - 1.35) / 2.5) * fade((12 - gap) / 4)
  const jawBias = (0.009 * profile - 0.021 * lipView) * smallGap
  put(
    'jaw_drop',
    jaw + chin + jawBias - 0.082 * descent - 0.028 * seat - travel +
      0.022 * partial + 0.018 * obliqueVowel - 0.042 * smirk,
  )
  pair('lower_lip_depressor', (1.59 - 1.26 * narrow) * travel - 0.144 * partial + 0.014 * glide)
  pair('upper_lip_raiser', (0.48 + 1.05 * narrow) * travel + 0.05 * glide + 0.046 * partial)
  const narrowRound = fade((jaw - 0.048) / 0.11) * fade((0.31 - jaw) / 0.155)
  pair('lip_pucker', 0.57 * travel + 0.067 * narrowRound * share + 0.085 * glide)

  // The upper lip peels away from the crowns unevenly during a
  // broad smile. Higher chin elevation moves the lower margin down
  // instead. Let the lips maintain contact as the corners recede.
  const peel = broad * (1 - lift)
  put('upper_lip_raiser_l', 0.021 * peel)
  put('upper_lip_raiser_r', 0.075 * peel)
  pair('lip_pressor', 0.088 * peel)
  pair('lower_lip_depressor', 0.021 * broad * lift)
}
