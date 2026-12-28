import { applyLook } from './look.js'
import { directTake, perform, takeDuration } from './take.js'
import { sampleTrack } from './retarget.js'
export const driving = (s, demo = false) => !demo && s.motion === 'Face video' && !!s.capture
export const duration = (s, demo = false) =>
  driving(s, demo)
    ? s.capture.duration
    : !demo && s.motion === 'Studio take'
      ? takeDuration
      : demo && s.room === 'Window'
        ? 9.5
        : 10
// Deterministic, time-based performances. Bilateral controls expand to the
// individual left/right shapes, keeping the editor and the exported frame in sync.
export const expressions = {
  Neutral: { mouthSmile: 0.167, eyeSquint: 0.31, cheekSquint: 0.02 },
  Happy: {
    mouthSmile: 0.59,
    cheekSquint: 0.46,
    eyeSquint: 0.2,
    mouthUpperUp: 0.23,
    jawOpen: 0.105,
    browOuterUp: 0.21,
  },
  Sad: {
    mouthFrown: 0.63,
    browInnerUp: 0.97,
    browDown: 0.24,
    eyeSquint: 0.18,
    mouthShrugLower: 0.27,
  },
  Angry: { browDown: 0.95, eyeSquint: 0.37, mouthFrown: 0.31, noseSneer: 0.36, mouthPress: 0.34 },
  Surprised: { browInnerUp: 1, browOuterUp: 0.97, eyeWide: 0.64, jawOpen: 0.48, mouthFunnel: 0.27 },
  Disgusted: {
    noseSneer: 0.84,
    mouthUpperUp: 0.45,
    eyeSquint: 0.43,
    browDown: 0.61,
    mouthFrown: 0.33,
    jawOpen: 0.09,
  },
}
// A full smile in native GNM controls. Keep this separate from
// the six thumbnail poses, including the gentler Happy expression.
const studioSmile = {
  mouthSmile: 0.99,
  eyeSquint: 0.40,
  cheekSquint: 0.57,
  eyeBlink: 0.095,
  eyeWide: 0.04,
  mouthUpperUp: 0.55,
  jawOpen: 0.34,
  browOuterUp: 0.78,
  browInnerUp: 0.87,
}

// A source expression already includes the captured lip and lid motion.
// Give an authored or tracked performance its own neutral starting pose.
export const photoExpression = { expression: 'Photo', source: 100 }
export const leavePhoto = (s) =>
  s.expression === 'Photo' ? { expression: 'Neutral', source: 0 } : {}
export const performsFace = (motion) =>
  ['Conversation', 'Expression study', 'Portrait study', 'Brow study', 'Studio take', 'Face video'].includes(
    motion,
  )
export const motions = [
  'Natural idle',
  'Portrait study',
  'Brow study',
  'Studio take',
  'Expression study',
  'Look around',
  'Conversation',
  'Nod',
  'Shake head',
  'Turntable',
  'Still',
]
export const layers = [
  'Base mesh',
  'Identity',
  'Skin relief',
  'Skin color',
  'Eyes',
  'Hair',
  'Clothing',
  'Lighting',
]
const clamp = (n, max = 1) => Math.max(0, Math.min(n, max))
const TAU = Math.PI * 2
function both(p, k, v) {
  if (!v) return
  for (const side of ['Left', 'Right']) p[k + side] = clamp((p[k + side] || 0) + v)
}
const letters = {
  p: 'PP',
  b: 'PP',
  m: 'PP',
  f: 'FF',
  v: 'FF',
  t: 'DD',
  d: 'DD',
  k: 'kk',
  g: 'kk',
  n: 'nn',
  l: 'nn',
  c: 'CH',
  j: 'CH',
  s: 'SS',
  z: 'SS',
  r: 'RR',
  a: 'aa',
  e: 'E',
  i: 'I',
  o: 'O',
  u: 'U',
  w: 'U',
  y: 'I',
  h: 'aa',
  x: 'SS',
  q: 'kk',
}
function lips(pose, text, time) {
  const seq = Array.from(text.toLowerCase().replace(/\s+/g, ' ')).map((x) => letters[x])
  if (!seq.length) return
  const progress = time * Math.min(10, (seq.length + 4) / 10)
  const i = Math.floor(progress),
    f = progress - i
  function add(index, w) {
    const v = seq[index]
    if (!v) return
    const name = 'viseme_' + v
    pose[name] = (pose[name] || 0) + w * (v === 'PP' ? 0.8 : 0.52)
  }
  add(i, Math.cos((f * Math.PI) / 2) ** 2)
  add(i + 1, Math.sin((f * Math.PI) / 2) ** 2)
}
// A normalized ramp with zero velocity at each end. The same cues drive
// scrubbing, the live layer labels, the rig morph and offline exports.
export const cues = [0, 0.9, 1.93, 2.91, 3.78, 4.47, 5.65, 6.55]
export function ease(t, a, b) {
  const u = clamp((t - a) / (b - a))
  return u * u * (3 - 2 * u)
}
export const layerAt = (time) => cues.reduce((n, start, i) => (time >= start ? i : n), 0)
function reveal(m, time, s) {
  const stage = layerAt(time)
  const f =
    stage &&
    ease(
      time,
      cues[stage],
      cues[stage] +
        [
          0,
          0.64,
          0.56,
          0.51,
          s.room === 'Window' ? 0.205 : 0.34,
          s.room === 'Window' ? 0.415 : 0.91,
          0.46,
          s.room === 'Window' ? 0.46 : 0.68,
        ][stage],
    )
  m.build = stage ? stage - 1 + f : 0
  m.orbit = 35 * Math.cos(0.49 * time) - 7 * ease(time, 7.3, 9.7)
  m.dolly = 1 + 0.122 * ease(time, 4.1, 8.9)
  m.focus = ease(time, 6.55, 7.53)
  m.breath = 0.84 * Math.sin(time * 1.4)
  m.pitch = 1.28 * Math.sin(1.96 * time) * m.focus
  m.yaw = -2.3 * ease(time, 7.68, 8.75)
  m.roll = -1.4 * ease(time, 7.4, 8.62)
  m.x = 0.026 * (ease(time, 7.45, 7.53) - ease(time, 8.52, 8.62))
  if (s.room === 'Window') {
    // The camera settles before the window fades in. The actor turns
    // back towards it after a glance, with the eyes leading the neck.
    // A single camera arc continues through the material changes. Finish
    // the turn with the neck so the shoulders stay in three-quarter view.
    // The beard appears first. Give the scalp its own growth interval,
    // leaving the colour, iris and clothing transitions on the main clock.
    if (stage === 5) m.scalpBuild = 4 + ease(time, 4.782, 5.316)
    // Cuts in head-space millimeters, perpendicular to the screen.
    // Continuous coordinates keep the same wipe during a scrub or export.
    m.gridCut = 23.5 * (30 * time - 68.77)
    m.skinCut = 83 - 30.95 * (30 * time - 92)
    const arc = ease(time, 0.54, 7.18)
    const sweep = ease(time, 1.06, 3.27) - ease(time, 4.45, 7.46)
    const near = ease(time, 6.79, 9.53)
    const meet = ease(time, 7.02, 8.09)
    const travel =
      35.5 - 51.2 * arc - 7.8 * sweep - 1.75 * (ease(time, 5.68, 6.85) - ease(time, 7.08, 7.46))
    // Move the last few degrees to the neck before the windows appear.
    // Otherwise the background shifts during the glance.
    m.orbit = -15.7 + (travel + 15.7) * (1 - ease(time, 5.17, 6.31))
    m.dolly =
      0.977 +
      0.051 * ease(time, 1.61, 4.16) +
      0.02 * arc +
      0.102 * near -
      0.026 * (ease(time, 1.53, 4.51) - ease(time, 6.19, 7.18))
    m.raise = -11.2 - 6.88 * arc + 4.56 * near
    const opening = 1 - ease(time, 1.83, 3.71)
    m.labelOffset = 0.0066 + 0.006 * arc - 0.0115 * meet - 0.0089 * opening
    m.raise -= 3.5 * (ease(time, 4.02, 5.58) - ease(time, 6.94, 7.75))
    m.pitch =
      2.31 + 3.48 * ease(time, 4.1, 5.91) - 2.14 * meet + 0.47 * Math.sin(2.64 * time) * m.focus
    m.yaw = 5.15 * ease(time, 4.8, 6.89) - 14.12 * meet + m.orbit - travel
    // Maintain the relaxed shoulder line throughout the Window study.
    const square = ease(time, 7.04, 8.38)
    m.shoulderRise = -6.72 + 6.55 * square
    m.shoulderLean = 1.9 + 4.19 * square
    m.roll = 0.34 + 0.74 * ease(time, 4.2, 6.34) - 1.11 * meet
    m.focus = ease(time, 7.082, 7.152)
    m.x = 0.006 * ease(time, 3.5, 5.91) - 0.09 * m.focus + 0.036 * ease(time, 8.25, 8.45)
    const settle = ease(time, 4.43, 5.55) - ease(time, 6.98, 7.64)
    m.pitch -= 1.19 * settle
    // The eyes move around the neck pivot during the nod. Keep the
    // composition steady until the change of gaze draws the head back.
    const pose = ease(time, 3.19, 4.56) - ease(time, 7.03, 7.48)
    m.raise += 0.89 * pose + 0.53 * settle
    m.labelOffset += 0.00131 * pose + 0.00384 * (ease(time, 6.71, 7.19) - ease(time, 7.19, 7.64))
    m.chestSlide = (-675 * m.labelOffset) / m.dolly
    m.y = 0.338 - 0.111 * m.focus
  }
}

function study(m, p, s, time) {
  const span = (a, b, c, d) => ease(time, a, b) - ease(time, c, d)
  // A gaze shift leads the head, then the shoulder girdle follows.
  m.orbit = 18 - 48 * span(1.42, 3.68, 4.23, 7.02) + 8 * span(6.31, 7.3, 8.32, 10)
  m.lift = 8 * span(4.2, 5.7, 6.6, 8.7)
  m.dolly = 1 - 0.16 * span(3.74, 5.46, 7.02, 9.42)
  m.focus = 1 - 0.84 * span(1.38, 1.85, 6.39, 7.7)
  m.x += 0.115 * span(1.18, 1.28, 2.12, 2.4) - 0.106 * span(5.36, 5.47, 6.16, 6.4)
  m.y -= 0.088 * span(4.33, 4.42, 5.38, 5.5)
  m.yaw += 8 * span(1.36, 2.25, 3.47, 4.28) - 9 * span(5.33, 6.09, 6.93, 8.14)
  m.pitch += 4.2 * span(4.36, 4.96, 5.33, 5.85) + 3 * span(7.43, 7.81, 7.88, 8.26)
  m.roll -= 3.9 * span(2.42, 3.66, 5.93, 6.57)
  both(p, 'mouthSmile', 0.23 * span(0.3, 1.12, 2.83, 4.08) + 0.31 * span(7.97, 8.65, 9.3, 10))
  both(p, 'cheekSquint', 0.17 * span(0.31, 1.27, 2.74, 4.08) + 0.19 * span(7.98, 8.79, 9.22, 10))
  both(p, 'browOuterUp', 0.2 * span(4.88, 5.62, 6.24, 6.53))
  const talking = span(5.38, 5.64, 8.05, 8.36)
  if (talking > 0) {
    const syllables = {}
    lips(syllables, s.line.slice(0, 22), (time - 5.38) * 3.47)
    for (const k in syllables) p[k] = syllables[k] * talking * 1.18
    p.jawOpen = (p.jawOpen || 0) + talking * (0.041 + 0.027 * Math.sin(time * 15))
    m.pitch += talking * 1.81 * Math.cos(time * 6.9)
    p.browInnerUp = (p.browInnerUp || 0) + 0.33 * span(6.18, 6.45, 6.65, 7.31)
  }
}

// Ease into each performance from slightly different starting poses. Eyes lead
// the turn. The cheeks and brow settle after the expression has relaxed.
function act(m, p, time) {
  const pulse = (a, b, c, d) => ease(time, a, b) - ease(time, c, d)
  const laugh = pulse(0.63, 1.29, 2.05, 2.84)
  const surprise = pulse(2.96, 3.22, 3.71, 4.32)
  const doubt = pulse(4.48, 5.03, 5.7, 6.38)
  const frown = pulse(6.22, 6.81, 7.32, 7.96)
  const relief = pulse(7.92, 8.8, 9.11, 10)
  const beat = Math.sin(19 * time) * laugh
  m.pitch += -5 * laugh + beat * 1.8 - 4 * surprise + 3.1 * doubt + 7 * frown - 3 * relief
  m.yaw += -7 * laugh + 12 * doubt - 6 * frown
  m.roll += -4 * laugh + 8 * doubt - 2 * relief
  m.breath += 2.95 * laugh + 0.74 * beat + 1.7 * surprise - 1.42 * relief
  m.x += 0.124 * pulse(4.21, 4.3, 4.72, 4.89)
  both(p, 'mouthSmile', 0.54 * laugh + 0.37 * relief)
  both(p, 'cheekSquint', 0.64 * pulse(0.75, 1.45, 2.2, 2.92) + 0.21 * relief)
  both(p, 'eyeSquint', 0.32 * laugh + 0.26 * frown)
  both(p, 'browOuterUp', 0.21 * laugh + 0.7 * surprise)
  both(p, 'eyeWide', 0.47 * surprise)
  p.browInnerUp = (p.browInnerUp || 0) + 0.84 * surprise + 0.17 * relief
  p.jawOpen = (p.jawOpen || 0) + 0.36 * laugh + 0.082 * beat + 0.27 * surprise
  p.mouthFunnel = (p.mouthFunnel || 0) + 0.19 * surprise
  both(p, 'mouthUpperUp', 0.26 * laugh)
  p.browOuterUpLeft = clamp((p.browOuterUpLeft || 0) + 0.92 * doubt)
  p.eyeSquintRight = clamp((p.eyeSquintRight || 0) + 0.29 * doubt)
  p.mouthPressRight = clamp((p.mouthPressRight || 0) + 0.47 * doubt)
  both(p, 'browDown', 0.84 * frown)
  both(p, 'mouthFrown', 0.41 * frown)
  both(p, 'mouthPress', 0.42 * frown)
}

// A ten second performance with the eyes leading each head turn.
// Evaluate every cue in seconds so scrubbing never integrates old poses.
function browStudy(m, p, t) {
  const move = (a, b, c, d) => ease(t, a, b) - ease(t, c, d)
  const notice = move(0.58, 1.08, 1.46, 2.29)
  const focus = move(2.4, 3.23, 4.09, 5.24)
  const ask = move(5.55, 6.22, 6.77, 7.56)
  const smile = move(7.06, 8.03, 8.41, 9.7)
  const listen = move(0.69, 1.53, 1.86, 2.76)
  const search = move(2.73, 3.85, 4.3, 5.87)
  const back = move(5.57, 6.63, 6.95, 8.52)
  m.yaw += 9 * listen - 20 * search + 15 * back
  m.pitch += 3.2 * listen - 4.3 * focus + 2.5 * ask - 2.2 * smile
  m.roll += 1.5 * listen + 2.9 * search - 5.8 * back + 2.8 * smile
  m.x += 0.084 * move(0.48, 0.61, 1.65, 2.02) - 0.17 * move(2.31, 2.48, 4.38, 5.13)
  m.x += 0.12 * move(5.34, 5.56, 6.53, 7.01)
  m.y += 0.06 * notice - 0.043 * focus
  p.browInnerUp = clamp(p.browInnerUp + 0.88 * notice + 0.34 * ask + 0.54 * smile)
  both(p, 'browOuterUp', 0.68 * notice + 0.28 * smile)
  p.browOuterUpLeft = clamp((p.browOuterUpLeft || 0) + 0.87 * ask)
  both(p, 'browDown', 0.74 * focus)
  p.browDownRight = clamp((p.browDownRight || 0) + 0.32 * ask)
  both(p, 'eyeWide', 0.51 * move(0.5, 0.92, 1.36, 1.95) + 0.13 * ask)
  both(p, 'eyeSquint', 0.37 * focus + 0.27 * smile)
  both(p, 'cheekSquint', 0.46 * smile)
  both(p, 'mouthPress', 0.31 * focus)
  both(p, 'mouthSmile', 0.77 * smile)
  p.mouthSmileLeft = clamp((p.mouthSmileLeft || 0) + 0.21 * ask)
  p.jawOpen = clamp((p.jawOpen || 0) + 0.12 * listen + 0.13 * smile)
}

// Integrate three damped responses to the same head motion. Sample the
// animation curve at fixed offsets so scrubbing is independent of history.
const responses = [
  { decay: 8.3, frequency: 11.4, count: 16, limit: 0.154 },
  { decay: 13.5, frequency: 19.7, count: 13, limit: 0.101 },
  { decay: 5.7, frequency: 6.9, count: 26, limit: 0.21 },
]
for (const r of responses) {
  r.taps = Array.from({ length: r.count }, (_, i) => {
    const t = (i + 0.5) * 0.04
    return Math.exp(-r.decay * t) * Math.sin(r.frequency * t)
  })
  r.scale = Math.PI / 180 / r.taps.reduce((a, b) => a + b, 0)
}
export function evaluate(s, time, demo = false) {
  const result = poseAt(s, time, demo)
  if (!demo) applyLook(s, time, duration(s), result[1])
  if (!s.flowing || !s.hairOn || s.style !== 'Match photo') return result
  const m = result[1]
  const looped = !demo && !driving(s) && s.motion !== 'Studio take'
  const sums = new Float64Array(9)
  for (let i = 0; i < 26; i++) {
    const t = time - (i + 0.5) * 0.04
    const prev = poseAt(s, t < 0 ? (looped ? t + 10 : 0) : t, demo, true)
    const x = (prev.pitch || 0) - (m.pitch || 0)
    const y = (prev.yaw || 0) - (m.yaw || 0)
    const z = (prev.roll || 0) - (m.roll || 0)
    for (let k = 0; k < 3; k++) {
      const h = responses[k].taps[i] || 0
      sums[k * 3] += h * x
      sums[k * 3 + 1] += h * y
      sums[k * 3 + 2] += h * z
    }
  }
  for (let j = 0; j < 9; j++) {
    const r = responses[Math.floor(j / 3)]
    sums[j] = r.limit * Math.tanh((sums[j] * r.scale) / r.limit)
  }
  ;[m.lagX, m.lagY, m.lagZ, m.fastX, m.fastY, m.fastZ, m.slowX, m.slowY, m.slowZ] = sums
  return result
}

function poseAt(s, time, demo, onlyMotion = false) {
  const p = {},
    m = {}
  const driven = driving(s, demo)
  const name = demo || driven ? 'Still' : s.motion
  const photo = s.expression === 'Photo'
  const weight = photo ? 0 : s.intensity * 0.01
  const grin = s.expression === 'Grin'
  const expression = grin ? studioSmile : expressions[s.expression]
  for (const [k, v] of Object.entries(photo ? {} : expression)) {
    if (k === 'jawOpen' || k === 'mouthFunnel' || k === 'browInnerUp') p[k] = v * weight
    else both(p, k, v * weight)
  }
  const t = (time * TAU) / 10
  const wave = (k, offset = 0) => Math.sin(t * k + offset)
  if (name === 'Studio take') directTake(m, s, time, onlyMotion)
  else if (name !== 'Still' && name !== 'Turntable') {
    m.breath = 1.12 * wave(2) - 0.22 * wave(4)
    m.yaw = 2.2 * wave(1) + 0.95 * wave(3, 0.44)
    m.pitch = 1.35 * wave(2, 0.25) + 0.54 * wave(4)
    m.roll = 0.96 * wave(1, -0.53) + 0.46 * wave(3)
    m.x = 0.017 * wave(3) + 0.011 * Math.tanh(5 * wave(4))
    m.y = 0.012 * wave(4)
    p.browInnerUp = (p.browInnerUp || 0) + 0.048 * (1 + wave(2))
    m.x +=
      0.042 * (ease(time, 1.06, 1.14) - ease(time, 1.77, 1.87)) -
      0.029 * (ease(time, 6.4, 6.5) - ease(time, 7.86, 7.96))
    if (name === 'Portrait study') {
      study(m, p, s, time)
      if (s.room === 'Desk') {
        const turn = ease(time, 1.4, 3.71) - ease(time, 4.28, 6.11)
        const line = ease(time, 4.16, 5.92) - ease(time, 7.18, 8.98)
        m.orbit = 18 - 39 * turn + 1.5 * line
        m.lift = -2.55 * line
        m.dolly = 0.982 + 0.074 * turn - 0.18 * line
        m.yaw += -3.4 * turn + 17.6 * line
        m.pitch =
          5.3 + 0.04 * turn + 0.8 * wave(3) + 2.23 * line + 0.76 * line * Math.cos(time * 6.9)
        m.roll = 1.2 * wave(1) - 0.85 * turn + 5.82 * line
        p.browInnerUp += 0.38 * turn + 0.278
        both(p, 'browOuterUp', 0.235 + 0.27 * turn)
        both(p, 'eyeWide', 0.22 + 0.16 * turn)
        // Retain the consonant closures and reduce open vowels.
        const speech = ease(time, 5.32, 5.67) - ease(time, 8.06, 8.34)
        p.jawOpen = 0.128 * (1 - speech) + 0.54 * (p.jawOpen || 0)
        for (const key of Object.keys(p))
          if (key.startsWith('viseme_') && key !== 'viseme_PP') p[key] *= 0.625
      }
    }
    if (name === 'Expression study') act(m, p, time)
    if (name === 'Brow study') browStudy(m, p, time)
    if (name === 'Conversation') {
      lips(p, s.line, time)
      m.pitch += 1.8 * wave(6)
      m.roll += 2.4 * wave(2)
      both(p, 'browOuterUp', 0.2 * (1 + wave(4)))
    }
    if (name === 'Look around') {
      m.yaw += 20 * wave(1) + 4 * wave(3)
      m.pitch += 6 * wave(2)
      m.x += 0.25 * wave(1, 0.35)
      m.y += 0.1 * wave(2)
    }
    if (name === 'Nod') m.pitch += 10 * wave(5) * (1 + wave(2)) * 0.64
    if (name === 'Shake head') m.yaw += 17 * wave(5) * (0.55 + 0.45 * wave(2))
  }
  if (name === 'Turntable') m.orbit = 36 * time
  if (demo) reveal(m, time, s)
  if (onlyMotion) return driven ? sampleTrack(s.capture, time, s.driveStrength / 100).motion : m
  if (demo && s.blink) {
    const f =
      s.room === 'Window'
        ? ease(time, 8.145, 8.303) - ease(time, 8.303, 8.58)
        : ease(time, 7.3, 7.407) - ease(time, 7.435, 7.636)
    both(p, 'eyeBlink', f)
  }
  if (s.blink && name !== 'Studio take' && name !== 'Still' && name !== 'Turntable') {
    for (const at of [2.1, 5.38, 5.73, 8.64]) {
      const y = (time - at) / (time < at ? 0.091 : 0.156)
      if (Math.abs(y) < 1) {
        const amount = 0.5 + 0.5 * Math.cos(y * Math.PI)
        both(p, 'eyeBlink', amount)
        for (const k of ['eyeWide', 'eyeSquint'])
          for (const side of ['Left', 'Right']) p[k + side] = (p[k + side] || 0) * (1 - amount)
      }
    }
  }
  p.jawOpen = clamp((p.jawOpen || 0) + s.jaw * 0.006, 0.72)
  both(p, 'eyeSquint', s.squint * 0.006)
  if (s.brows > 0) {
    p.browInnerUp = clamp((p.browInnerUp || 0) + s.brows / 100)
    both(p, 'browOuterUp', s.brows / 100)
  } else both(p, 'browDown', -s.brows / 100)
  if (
    !driven &&
    (s.actor === 'theo' || s.actor === 'sample' || s.actor === 'photo') &&
    s.expression !== 'Surprised'
  ) {
    const relaxed =
      (demo && s.room === 'Window' ? 0.055 * ease(time, 6.55, 7.2) : 0.102) *
      (1 - (s.source || 0) / 100)
    for (const side of ['Left', 'Right']) {
      const old = p['eyeBlink' + side] || 0
      p['eyeBlink' + side] = old + (1 - old) * relaxed * weight
    }
  }
  if (demo && s.room === 'Window') {
    // Keep the ridge lifted during the blink. Fade the opening
    // correction out when the native GNM lid rims meet.
    const lift = ease(time, 1.38, 4.12)
    // Reduce the resting smile as the window portrait settles.
    if (s.expression === 'Neutral') {
      both(p, 'mouthFrown', 0.053 * lift)
      for (const side of ['Left', 'Right']) {
        const name = 'mouthSmile' + side
        p[name] = (p[name] || 0) * (1 - 0.77 * lift)
      }
    }
    const blink = s.blink ? ease(time, 8.13, 8.29) - ease(time, 8.324, 8.563) : 0
    p.browInnerUp = (p.browInnerUp || 0) + 0.765 * lift + 0.175 * blink
    both(p, 'browOuterUp', 0.59 * lift + 0.23 * blink)
    both(p, 'eyeSquint', 0.24 * blink)
    const survey = 1 - ease(time, 4.16, 5.18)
    both(
      p,
      'eyeWide',
      (0.394 + 0.242 * survey + (0.149 + 0.147 * (1 - survey)) * (1 - ease(time, 6.67, 7.05))) *
        (1 - blink),
    )
  }
  const weights = openXR(p)
  if (grin) {
    // Add the outward pull and press under the cheeks after the
    // speech mapping. Keep the jaw, blink and brow controls additive.
    const extra = (key, value) => {
      weights[key] = clamp((weights[key] || 0) + value * weight)
    }
    for (const side of ['_l', '_r']) {
      extra('lip_stretcher' + side, 0.46)
      extra('dimpler' + side, 0.31)
      extra('lower_lip_depressor' + side, 0.07)
      extra('lip_pressor' + side, 0.063)
    }
    extra('lips_toward', 0.165)
  }
  if (name === 'Studio take') perform(weights, s, time)
  if (driven) {
    const frame = sampleTrack(s.capture, time, s.driveStrength / 100)
    Object.assign(m, frame.motion)
    for (const [k, v] of Object.entries(frame.pose)) weights[k] = clamp((weights[k] || 0) + v)
  }
  for (const [name, value] of Object.entries(s.channels || {})) {
    if (value) weights[name] = clamp((weights[name] || 0) + value / 100)
  }
  return [weights, m, demo ? layerAt(time) : 7]
}

// Translate editor controls and phoneme cues to Google's native OpenXR channels.
function openXR(p) {
  const x = {}
  const add = (k, w) => {
    if (w) x[k] = Math.min(1, (x[k] || 0) + w)
  }
  const pair = (k, w) => {
    add(k + '_l', w)
    add(k + '_r', w)
  }
  for (const [key, name] of Object.entries({
    mouthSmile: 'lip_corner_puller',
    mouthFrown: 'lip_corner_depressor',
    eyeSquint: 'lid_tightener',
    cheekSquint: 'cheek_raiser',
    eyeBlink: 'eyes_closed',
    browOuterUp: 'outer_brow_raiser',
    browDown: 'brow_lowerer',
    eyeWide: 'upper_lid_raiser',
    noseSneer: 'nose_wrinkler',
    mouthUpperUp: 'upper_lip_raiser',
    mouthPress: 'lip_pressor',
  })) {
    add(name + '_l', p[key + 'Left'])
    add(name + '_r', p[key + 'Right'])
  }
  pair('inner_brow_raiser', p.browInnerUp)
  add('chin_raiser_b', p.mouthShrugLowerLeft)
  add('jaw_drop', p.jawOpen)
  pair('lip_pucker', p.mouthFunnel)
  for (const [v, jaw, wide, purse] of [
    ['aa', 0.88, 0.12, 0],
    ['O', 0.65, 0, 0.8],
    ['U', 0.38, 0, 0.85],
    ['E', 0.32, 0.5, 0],
    ['I', 0.22, 0.62, 0],
    ['FF', 0.15, 0, 0],
    ['TH', 0.32, 0, 0],
    ['RR', 0.32, 0, 0.35],
    ['nn', 0.21, 0, 0],
    ['DD', 0.22, 0, 0],
    ['kk', 0.31, 0, 0],
    ['CH', 0.15, 0, 0.48],
    ['SS', 0.14, 0.25, 0],
  ]) {
    const w = p['viseme_' + v]
    if (!w) continue
    add('jaw_drop', jaw * w)
    pair('lip_stretcher', wide * w)
    pair('lip_pucker', purse * w)
    pair('lower_lip_depressor', 0.26 * w)
  }
  pair('lip_pressor', p.viseme_PP)
  add('chin_raiser_b', p.viseme_FF)
  add('tongue_up', p.viseme_nn)
  return x
}
