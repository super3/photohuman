import { Matrix4, Euler, MathUtils } from 'three'

const clamp = MathUtils.clamp
// MediaPipe output uses the subject's left/right. Keep those sides independent
// through the GNM conversion, including asymmetric blinks and jaw motion.
export function retarget(result, aspect = 1, context) {
  const scores = result.faceBlendshapes?.[0]?.categories
  const matrix = result.facialTransformationMatrixes?.[0]?.data
  if (!scores?.length || !matrix || !matrix.every(Number.isFinite)) return null
  const s = Object.fromEntries(scores.map((x) => [x.categoryName, x.score]))
  const read = (k) => clamp(s[k] || 0, 0, 1)
  // Include both tightening channels even if this frame lacks landmarks.
  // Adjacent entries in a track must interpolate the same set of weights.
  const pose = { lip_tightener_l: 0, lip_tightener_r: 0 }
  const put = (name, key, scale = 1) => (pose[name] = clamp(read(key) * scale, 0, 1))
  for (const side of ['Left', 'Right']) {
    const q = side === 'Left' ? '_l' : '_r'
    for (const [key, channel, gain] of [
      ['mouthSmile', 'lip_corner_puller', 0.85],
      ['mouthFrown', 'lip_corner_depressor'],
      ['eyeBlink', 'eyes_closed', 1.28],
      ['eyeSquint', 'lid_tightener', 0.65],
      ['eyeWide', 'upper_lid_raiser'],
      ['cheekSquint', 'cheek_raiser'],
      ['browDown', 'brow_lowerer'],
      ['browOuterUp', 'outer_brow_raiser'],
      ['mouthPress', 'lip_pressor'],
      ['noseSneer', 'nose_wrinkler'],
      ['mouthDimple', 'dimpler', 0.6],
      ['mouthStretch', 'lip_stretcher'],
      ['mouthLowerDown', 'lower_lip_depressor', 0.8],
      ['mouthUpperUp', 'upper_lip_raiser', 0.8],
    ])
      put(channel + q, key + side, gain)
    put('inner_brow_raiser' + q, 'browInnerUp')
    put('lip_pucker' + q, 'mouthPucker', 0.84)
    put('cheek_puff' + q, 'cheekPuff')
    for (const part of ['b', 't']) {
      put('lip_funneler' + q + part, 'mouthFunnel', 0.73)
      put('lip_suck' + q + part, part === 'b' ? 'mouthRollLower' : 'mouthRollUpper')
    }
    put('mouth_' + side.toLowerCase(), 'mouth' + side)
    put('jaw_sideways_' + side.toLowerCase(), 'jaw' + side)
  }
  put('jaw_thrust', 'jawForward')
  put('jaw_drop', 'jawOpen', 0.93)
  put('chin_raiser_b', 'mouthShrugLower', 0.68)
  put('chin_raiser_t', 'mouthShrugUpper', 0.45)
  put('lips_toward', 'mouthClose', 0.8)
  // Strip any uniform similarity scale before extracting Euler angles.
  const rotation = new Matrix4().extractRotation(new Matrix4().fromArray(matrix))
  const e = new Euler().setFromRotationMatrix(rotation, 'YXZ')
  const deg = (r, max) => clamp(MathUtils.radToDeg(r) || 0, -max, max)
  const motion = {
    yaw: deg(e.y, 38),
    pitch: deg(e.x, 20),
    roll: deg(e.z, 22),
    x:
      0.19 *
      (read('eyeLookOutLeft') +
        read('eyeLookInRight') -
        read('eyeLookInLeft') -
        read('eyeLookOutRight')),
    y:
      0.15 *
      (read('eyeLookUpLeft') +
        read('eyeLookUpRight') -
        read('eyeLookDownLeft') -
        read('eyeLookDownRight')),
  }
  constrainOpenings(pose, result.faceLandmarks?.[0], aspect, e.y)
  const { amount, side } = detectTongue(context, result.faceLandmarks?.[0], e.y)
  pose.tongue_out = amount * (1 - 0.22 * Math.abs(side))
  pose.tongue_down = amount * (0.205 - 0.15 * Math.abs(side))
  pose.tongue_left = amount * Math.max(0, side)
  pose.tongue_right = amount * Math.max(0, -side)
  // Preserve an intentional sideways glance as the head turns away.
  motion.x *= 1 + 0.37 * MathUtils.smoothstep(Math.abs(motion.x), 0.14, 0.36)
  return { pose, motion }
}

// Modulate detected expressions by the visible range of motion. Measure
// vertical displacement perpendicular to the eye line to remove roll.
function refineMotion(p, points, aspect, span, width, trust) {
  const smooth = MathUtils.smoothstep
  const down = (a, b) => {
    if (!points[a] || !points[b]) return NaN
    const x = (points[263].x - points[33].x) * aspect
    const y = points[263].y - points[33].y
    return (
      (x * (points[a].y - points[b].y) - y * (points[a].x - points[b].x) * aspect) / (span * span)
    )
  }
  const arch = 0.5 * (down(13, 61) + down(14, 291))
  if (!Number.isFinite(arch) || Math.abs(arch) > 0.32) return
  for (const [side, upper, lower, brow] of [
    ['_l', 386, 374, 334],
    ['_r', 159, 145, 105],
  ]) {
    const lid = down(lower, upper),
      rise = down(upper, brow)
    if (!(lid > 0 && lid < 0.21 && rise > 0.1 && rise < 0.45)) continue
    const tune = (key, delta) => {
      p[key + side] = clamp(p[key + side] + trust * delta, 0, 1)
    }
    const open = smooth(lid, 0.064, 0.096)
    const surprised = smooth(lid, 0.084, 0.131)
    // Estimate brow elevation separately on each side. A passive
    // eyelid closure also increases the brow-to-lid distance.
    const raised = smooth(rise - 0.93 * Math.max(0, 0.078 - lid), 0.22, 0.293)
    const lowered = 1 - smooth(rise, 0.179, 0.233)
    const tight = 1 - smooth(width, 0.455, 0.575)
    const frown = (1 - smooth(arch, -0.036, 0.003)) * smooth(width, 0.52, 0.61)
    tune('eyes_closed', -open * 0.78 * p['eyes_closed' + side])
    tune('upper_lid_raiser', (0.16 * open + 0.74 * surprised) * (1 - p['upper_lid_raiser' + side]))
    tune('outer_brow_raiser', 0.96 * raised * (1 - p['outer_brow_raiser' + side]))
    tune('inner_brow_raiser', 0.87 * raised * (1 - p['inner_brow_raiser' + side]))
    tune('brow_lowerer', 0.96 * lowered * (1 - p['brow_lowerer' + side]))
    tune('lip_corner_depressor', 1.14 * frown * (1 - p['lip_corner_depressor' + side]))
    tune(
      'lip_corner_puller',
      -0.4 *
        p['lip_corner_puller' + side] *
        (1 - smooth(width, 0.62, 0.708)) *
        (1 - smooth(arch, 0.046, 0.076)),
    )

    // With the paired GNM tighteners at full weight, the distance
    // between wet lip corners shrinks by about 6 mm. Unlike funneling,
    // tightening causes very little vertical displacement.
    const contract = tight * smooth(p['lip_pucker' + side], 0.37, 0.86)
    p['lip_tightener' + side] = trust * 0.88 * contract
    tune('lip_stretcher', 0.33 * frown * (1 - p['lip_stretcher' + side]))
    // The tracker often reports no cheek movement even in a broad
    // smile. Require both a wide mouth and visible corner movement.
    const smile = smooth(width, 0.67, 0.78) * smooth(arch, 0.028, 0.075)
    tune('cheek_raiser', 0.62 * smile * (1 - p['cheek_raiser' + side]))
  }
}
// The video tracker estimates jaw and lip controls separately. Their
// combination can almost close a visibly open smile. Bound the correction
// by a second measurement from the image, keeping the native rig weights.
function constrainOpenings(p, points, aspect, yaw) {
  if (!points || !Number.isFinite(aspect) || aspect <= 0) return
  const length = (a, b) => {
    const u = points[a],
      v = points[b]
    if (!u || !v) return NaN
    return Math.hypot((u.x - v.x) * aspect, u.y - v.y)
  }
  const span = length(33, 263)
  if (!(span > 0.026 && span < 3)) return
  const trust = 1 - MathUtils.smoothstep(Math.abs(yaw), 0.34, 0.72)
  const gap = length(13, 14) / span
  const width = length(61, 291) / span
  if (gap >= 0 && gap < 0.55 && width > 0.2 && width < 1.32) {
    refineMotion(p, points, aspect, span, width, trust)
    // GNM v4 OpenXR displacements in mm of the central wet lip edges,
    // sampled at vertex 12275 and the mean of 10706 and 4578.
    const estimated =
      27.75 * p.jaw_drop -
      27.83 * p.lips_toward +
      7.24 * p.chin_raiser_t -
      7.01 * p.chin_raiser_b +
      3.87 * p.lip_funneler_lb +
      4.9 * p.lip_funneler_lt +
      2.97 * p.lip_funneler_rb +
      3.7 * p.lip_funneler_rt +
      5.77 * p.lower_lip_depressor_l +
      4.43 * p.lower_lip_depressor_r +
      5.19 * p.upper_lip_raiser_l +
      3.92 * p.upper_lip_raiser_r
    // Approximate the eye span at lip depth. Only intervene for visible
    // openings and preserve the driver's lip closure during consonants.
    const open = MathUtils.smoothstep(gap, 0.015, 0.055)
    const extension =
      1.25 * MathUtils.smoothstep(gap, 0.05, 0.12) + 2.8 * MathUtils.smoothstep(gap, 0.19, 0.28)
    const correction = clamp((89 * gap + extension - estimated) / 27.75, -0.1, 0.29)
    p.jaw_drop = clamp(p.jaw_drop + trust * open * correction, 0, 1)
    for (const side of ['l', 'r']) {
      const smile = 'lip_corner_puller_' + side
      const pucker = 'lip_pucker_' + side
      p[smile] = clamp(p[smile] * (1 + trust * 0.17 * MathUtils.smoothstep(width, 0.6, 0.79)), 0, 1)
      p[pucker] = clamp(
        p[pucker] * (1 + trust * 0.2 * (1 - MathUtils.smoothstep(width, 0.44, 0.57))),
        0,
        1,
      )
    }
  }
  // A single low eyelid can be a wink. Avoid strengthening both eyes in
  // an ordinary smile, and leave wide or occluded views alone.
  const left = length(386, 374) / span,
    right = length(159, 145) / span
  if (!(left >= 0 && right >= 0 && left < 0.25 && right < 0.25)) return
  for (const [key, lid, other] of [
    ['eyes_closed_l', left, right],
    ['eyes_closed_r', right, left],
  ]) {
    const wink =
      MathUtils.smoothstep(other - lid, 0.018, 0.047) *
      (1 - MathUtils.smoothstep(lid, 0.028, 0.055))
    const blink =
      (1 - MathUtils.smoothstep(lid, 0.013, 0.039)) * MathUtils.smoothstep(p[key], 0.24, 0.52)
    const close = Math.max(wink * MathUtils.smoothstep(p[key], 0.28, 0.72), blink)
    p[key] = MathUtils.lerp(p[key], 1, close * trust)
  }
}

function mix(a, b, f) {
  const out = {}
  for (const key of Object.keys(a)) out[key] = a[key] + (b[key] - a[key]) * f
  return out
}
export function buildTrack(raw, duration) {
  const valid = raw.reduce((n, r) => n + Number(!!r), 0)
  if (valid < Math.max(2, raw.length * 0.35))
    throw new Error('Could not follow a face. Try a brighter clip with one face near the center.')
  const frames = raw.slice()
  // Interpolate across missed detections, holding the first/last valid sample at the ends.
  let last = -1
  for (let i = 0; i < frames.length; i++) {
    if (!frames[i]) continue
    if (last < 0) frames.fill(frames[i], 0, i)
    else
      for (let j = last + 1; j < i; j++) {
        const f = (j - last) / (i - last)
        frames[j] = {
          pose: mix(frames[last].pose, frames[i].pose, f),
          motion: mix(frames[last].motion, frames[i].motion, f),
        }
      }
    last = i
  }
  frames.fill(frames[last], last + 1)
  const samples = frames.map((v, i) => {
    const a = frames[i - 1] || v,
      b = frames[i + 1] || v
    const pose = mix(v.pose, mix(a.pose, b.pose, 0.5), 0.38)
    for (const k of ['eyes_closed_l', 'eyes_closed_r']) pose[k] = v.pose[k]
    // Reject a one-sample flash. Retain a rapid change in direction
    // when protrusion persists on either side of the transition.
    if (v.pose.tongue_out > 0 && !(a.pose.tongue_out || b.pose.tongue_out)) {
      for (const k of ['tongue_out', 'tongue_down', 'tongue_left', 'tongue_right']) pose[k] = 0
    }
    const motion = mix(v.motion, mix(a.motion, b.motion, 0.5), 0.5)
    return { pose, motion }
  })
  return { samples, duration, valid }
}
export function sampleTrack(track, time, strength = 1) {
  const { samples, duration } = track
  const t = clamp(time / duration, 0, 1) * (samples.length - 1)
  const a = samples[Math.floor(t)],
    b = samples[Math.ceil(t)]
  const value = (k) => {
    const o = mix(a[k], b[k], t % 1)
    for (const name in o) o[name] *= strength
    return o
  }
  return { pose: value('pose'), motion: { ...value('motion'), focus: 0 } }
}

// The tracker has no protrusion coefficient. Estimate an exposed tongue
// from a continuous red surface across an open mouth. Scan in the mouth
// frame so an offset tip survives roll. Retain only two control values.
export function detectTongue(ctx, pts, yaw) {
  const none = { amount: 0, side: 0 }
  if (!ctx || !pts || !Number.isFinite(yaw) || Math.abs(yaw) > 0.54) return none
  const { width: w, height: h } = ctx.canvas
  const at = (i) => [pts[i]?.x * w, pts[i]?.y * h]
  const diff = (a, b) => at(a).map((x, i) => x - at(b)[i])
  const len = (a, b) => Math.hypot(...diff(a, b))
  const span = len(33, 263),
    gap = len(14, 13)
  if (!(gap > 8 && gap > 0.105 * span && gap < 0.39 * span && gap > 0.47 * len(17, 13))) return none
  const [x, y] = at(13),
    [ax, ay] = diff(291, 61),
    [bx, by] = diff(14, 13)
  const samples = []
  for (let i = -14; i <= 14; i++) {
    for (const v of [0.24, 0.35, 0.47, 0.61, 0.74, 0.86]) {
      const px = Math.floor(x + ax * i * 0.03 + bx * v),
        py = Math.floor(y + ay * i * 0.03 + by * v)
      if (!(px >= 0 && py >= 0 && px < w && py < h)) return none
      samples.push([px, py])
    }
  }
  const xs = samples.map((p) => p[0]),
    ys = samples.map((p) => p[1])
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys)
  const W = Math.max(...xs) - x0 + 1,
    H = Math.max(...ys) - y0 + 1
  const pixels = ctx.getImageData(x0, y0, W, H).data
  const smooth = MathUtils.smoothstep
  let confidence = 0,
    mass = 0,
    moment = 0
  const columns = []
  for (let i = 0; i < 29; i++) {
    let score = 0,
      upper = 0
    for (let j = 0; j < 6; j++) {
      const [x, y] = samples[i * 6 + j]
      const k = 4 * ((y - y0) * W + x - x0)
      const r = pixels[k],
        g = pixels[k + 1],
        b = pixels[k + 2]
      const red = r - g - 0.81 * (g - b)
      const value = smooth(red, 15, 32) * smooth(g, 48, 95) * smooth(r, 92, 144)
      score += value
      if (j < 3) upper += value
    }
    // Give extra weight to rows immediately below the upper lip.
    // Pale incisors followed by the red lower lip should not count.
    const v = (score / 6) * (0.45 + (0.55 * upper) / 3)
    columns.push(v)
    if (i >= 6) confidence = Math.max(confidence, columns.slice(-7).reduce((a, b) => a + b) / 7)
    mass += v * v
    moment += v * v * (i - 14) * 0.03
  }
  const amount = smooth(confidence, 0.47, 0.74) * smooth(gap / span, 0.105, 0.145)
  if (!amount) return none
  const side = clamp((1.36 * moment) / mass - 0.63 * yaw, -0.33, 0.33)
  return { amount, side }
}
