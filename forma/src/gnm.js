import { response } from './commissure.js'
import { portraitBrows } from './arch.js'
import { aperture, lidMargin, lidContact } from './lashes.js'
import { browTravel, smileWidth, tongueTip } from './calibration.js'
import { lowerArchInset, fitBite, lipSupport, oralPigment, toothFrame } from './lips.js'
import { pinnaFrame, pinnaSupport } from './anatomy.js'
// Google GNM Head v4.0 OpenXR. Positions are in millimetres, centered on the eyes.
// The packer keeps the original vertex order and stores sparse expression offsets.
import * as T from 'three'
import { modelURL } from './mesh.js'
async function unpack(name) {
  const res = await fetch(modelURL(name + '.gnm'))
  if (!res.ok) throw new Error('Missing GNM data for ' + name)
  const data = await new Response(
    res.body.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
  const size = new DataView(data).getUint32(0, true)
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)))
  let offset = 4 + size
  const take = (type, n) => {
    const a = new type(data, offset, n)
    offset += Math.ceil(a.byteLength / 4) * 4
    return a
  }
  return { header, take }
}
let model
export let channelNames = []
async function readModel() {
  const { header, take } = await unpack('head-v4')
  const arrays = {},
    expressions = {}
  for (const [k, n] of Object.entries(header.groups)) {
    const type =
      {
        template: Float32Array,
        neck: Float32Array,
        tooth: Uint8Array,
        tongue: Uint8Array,
        ears: Uint8Array,
        identity: Int16Array,
      }[k] || Uint16Array
    arrays[k] = take(type, n)
  }
  for (const [key, n] of Object.entries(header.channels))
    expressions[key] = [take(Uint16Array, n), take(Int16Array, n * 3)]
  channelNames = Object.keys(expressions)
  return { ...header, ...arrays, expressions }
}
export const identityKeys = ['width', 'chin', 'nose', 'mouth', 'cheek']
const attr = (a, n) => new T.BufferAttribute(a, n)
const mesh = (atts, index) => {
  const g = new T.BufferGeometry()
  for (const [k, v] of Object.entries(atts)) g.setAttribute(k, v)
  g.setIndex(attr(index, 1))
  g.computeVertexNormals()
  return g
}
function brows(strands, n, atts) {
  const pos = new Float32Array(n * 12),
    ix = new Uint16Array(n * 6)
  for (let i = 0; i < n; i++) {
    const b = i * 4
    ix.set([b, b + 1, b + 2, b + 2, b + 1, b + 3], i * 6)
  }
  const g = mesh({ position: attr(pos, 3), ao: attr(new Float32Array(n * 4).fill(0.81), 1) }, ix)
  g.follow = (original) => {
    const v = atts.position.array
    for (let i = 0; i < n; i++) {
      const b = 15 * i,
        h = b + 6,
        w = strands[b + 14] * (strands[b + 2] > 96 ? 0.65 : 0.82),
        k = i * 12
      const x = strands[b + 3],
        y = strands[b + 4],
        q = w / Math.max(0.1, Math.hypot(x, y))
      for (let j = 0; j < 3; j++) {
        let start = strands[b + j] - (j === 2 && strands[b + 1] > 6 ? 0.46 : 0)
        for (let a = 0; a < 4; a++) {
          const index = strands[h + a] * 3 + j
          start += (v[index] - original[index]) * strands[h + 4 + a]
        }
        const width = j === 0 ? y * q : j === 1 ? -x * q : 0
        pos[k + j] = start + width
        pos[k + 3 + j] = start - width
        const end = start + strands[b + 3 + j]
        pos[k + 6 + j] = end + width * 0.25
        pos[k + 9 + j] = end - width * 0.25
      }
    }
    g.attributes.position.needsUpdate = true
    g.computeVertexNormals()
  }
  return g
}
export async function createHead(actor, photo) {
  const [m, { header, take }] = await Promise.all([(model ||= readModel()), unpack(actor)])
  const count = m.count,
    uv = take(Float32Array, count * 2),
    ao = take(Float32Array, count)
  const strands = take(Float32Array, header.strands * 15)
  const rest = new Float32Array(m.template.length),
    pos = new Float32Array(rest.length)
  const atts = {
    position: attr(pos, 3),
    rest: attr(rest, 3),
    uv: attr(uv, 2),
    ao: attr(ao, 1),
    headWeight: attr(m.neck, 1),
    // The very bottom of the trunk is usually outside the photo. Use a
    // template prior here only, retaining all raw GNM vertices in the rig.
    trunk: attr(new Float32Array(m.template.length), 3),
  }
  const skin = mesh(atts, m.skin)
  skin.setAttribute('earRegion', attr(m.ears, 1))
  if (photo) {
    skin.setAttribute('lidMargin', attr((m.lidMargin ||= lidMargin(count)), 2))
    skin.setAttribute('silverRoot', attr(photo.fibers?.patches || new Float32Array(count), 1))
    skin.setAttribute('canonical', attr(m.template, 3))
    skin.setAttribute('pinna', attr((m.pinna ||= pinnaFrame(m.template, m.ears, m.skin)), 3))
    const coords = new T.InterleavedBuffer(photo.projection, 6)
    if (photo.field) skin.setAttribute('illumination', attr(photo.field, 3))
    skin.setAttribute('front', new T.InterleavedBufferAttribute(coords, 3, 0))
    skin.setAttribute('opposite', new T.InterleavedBufferAttribute(coords, 3, 3))
  }
  const eyes = mesh(atts, m.eyes)
  const mouth = mesh({ ...atts, tooth: attr(m.tooth, 1), lingual: attr(m.tongue, 1) }, m.mouth)
  mouth.setAttribute(
    'crownCoord',
    attr((m.crownCoord ||= toothFrame(m.template, m.tooth, m.mouth)), 2),
  )
  const wire = new T.BufferGeometry()
  for (const [k, v] of Object.entries(atts)) wire.setAttribute(k, v)
  wire.setIndex(attr(m.wire, 1))
  const brow = photo
    ? portraitBrows(skin, photo.rest, photo.browSignal)
    : brows(strands, header.strands, atts)
  let last = '',
    lastPose = '',
    original
  const center = new T.Vector2()
  const shoulderRows = []
  const posedSide = new Float32Array(rest.length / 3)
  const widening = new Float32Array(rest.length / 3)
  function shape(values, fitted) {
    const key = values.join(',') + fitted
    if (last === key) return false
    last = key
    shoulderRows.length = 0
    const coeffs = new Float32Array(photo ? header.coef.length : header.coef)
    for (let i = 0; i < values.length; i++)
      for (let j = 0; j < coeffs.length; j++) coeffs[j] += values[i] * m.axes[i][j] * 0.023
    rest.set(photo && fitted ? photo.rest : m.template)
    if (photo && fitted > 0 && fitted < 1)
      for (let i = 0; i < rest.length; i++)
        rest[i] = T.MathUtils.lerp(m.template[i], rest[i], fitted)
    center.set(0, 0)
    for (let k = 0; k < coeffs.length; k++) {
      const w = fitted * coeffs[k]
      if (!w) continue
      const off = k * pos.length
      for (let i = 0; i < pos.length; i++) rest[i] += m.identity[off + i] * (w * 0.001)
      center.x += w * m.jointDeltas[k][2][0]
      center.y += w * m.jointDeltas[k][2][1]
    }
    const pivot = photo && fitted ? photo.eyeCenter : m.pivots[2]
    center.x += T.MathUtils.lerp(m.pivots[2][0], pivot[0], fitted)
    center.y += T.MathUtils.lerp(m.pivots[2][1], pivot[1], fitted)
    for (let i = 0; i < rest.length; i += 3) {
      const w =
        0.81 *
        T.MathUtils.smoothstep(-m.template[i + 1], 84, 158) *
        (1 - T.MathUtils.smoothstep(m.template[i + 2], 40, 78))
      for (let k = i; k < i + 3; k++) atts.trunk.array[k] = (m.template[k] - rest[k]) * w
      // The lower sternocleidomastoid fans out towards the clavicles.
      // Extend only below the jaw and behind the front of the chin.
      const spread =
        T.MathUtils.smoothstep(-m.template[i + 1], 88, 154) *
        (1 - T.MathUtils.smoothstep(m.template[i + 2], 32, 67))
      atts.trunk.array[i] += 0.161 * spread * (rest[i] + atts.trunk.array[i])
      // The upper trapezius broadens the back and sides of the neck
      // before the garment starts. Fit it in the same frame as the rim.
      const x = rest[i] + atts.trunk.array[i]
      const h = -rest[i + 1] - atts.trunk.array[i + 1]
      const z = rest[i + 2] + atts.trunk.array[i + 2]
      const rear = (1 - T.MathUtils.smoothstep(z, -13, 21)) * T.MathUtils.smoothstep(Math.abs(x), 30, 64)
      const base = T.MathUtils.smoothstep(h, 72, 132)
      const clearance = 158 + 0.58 * (z + 14) - h
      const skirt = 0.46 * T.MathUtils.smoothstep(clearance, -24, 3) + 0.54 * T.MathUtils.smoothstep(clearance, -1, 31)
      if (rear * base * skirt > 0) {
        const delta = (0.061 + 0.134 * T.MathUtils.smoothstep(-z, 6, 37)) * rear * base * skirt * x
        atts.trunk.array[i] += delta
        shoulderRows.push(i)
        widening[i / 3] = delta
      }
    }
    atts.trunk.needsUpdate = true
    atts.rest.needsUpdate = true
    if (!original) original = rest.slice()
    return true
  }
  const contact = photo?.calibrate && (m.contact ||= lidContact(m.template, m.skin, m.eyes))
  const lidRims = new Float32Array(132)
  // Apply a sparse GNM channel. A small negative step can relax a
  // blink without moving an unrelated part of the fitted head.
  // Use the fixed GNM socket rims to localize the extra lid motion.
  // The raw lid channel also displaces the cheeks, which are already
  // compressed by the smile. Precompute support once per template.
  function orbitalMargin() {
    const margin = m.lidMargin
    const points = []
    for (let j = 0; j < count; ++j)
      if (margin[2 * j] || margin[2 * j + 1]) points.push(j * 3)
    const region = new Float32Array(count)
    const p = m.template
    for (let i = 0; i < count; ++i) {
      const idx = i * 3
      const x = p[idx], y = p[idx + 1], z = p[idx + 2]
      if (z < 60 || Math.abs(x) > 65 || Math.abs(y) > 26) continue
      let nearest = Infinity
      for (const k of points) {
        const dx = x - p[k], dy = y - p[k + 1], dz = z - p[k + 2]
        nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz)
      }
      region[i] = 1 - T.MathUtils.smoothstep(Math.sqrt(nearest), 3.1, 12.5)
    }
    return region
  }
  function deform(name, weight, region) {
    if (!weight || !m.expressions[name]) return
    const [ids, delta] = m.expressions[name]
    const scale = weight / 500
    for (let j = 0, k = 0; j < ids.length; j++) {
      const i = ids[j] * 3
      const gain = region ? scale * region[ids[j]] : scale
      pos[i] += delta[k++] * gain
      pos[i + 1] += delta[k++] * gain
      pos[i + 2] += delta[k++] * gain
    }
  }
  function limitBlink(weights) {
    if (!(weights.eyes_closed_l > 0.57 || weights.eyes_closed_r > 0.57)) return
    // Estimate lid contact on the posed surface. Ignore the corners,
    // where upper and lower rims naturally meet even at rest.
    for (let pass = 0; pass < 2; pass++) {
      aperture(skin, center, lidRims)
      let changed = false
      for (const [name, k] of [
        ['eyes_closed_l', 0],
        ['eyes_closed_r', 2],
      ]) {
        if (!(weights[name] > 0.57)) continue
        let gap = Infinity
        for (let j = 9; j <= 23; j++) {
          const a = j * 4 + k
          gap = Math.min(gap, lidRims[a] - lidRims[a + 1])
        }
        // A tall fitted eye may retain a slit at full closure. Complete
        // that travel on the same side's GNM channel. Fade in at the
        // end of a blink and leave a small tolerance near contact.
        if (pass === 0 && gap > 0.1 && weights[name] > 0.84) {
          deform(
            name,
            Math.min(0.11, (gap - 0.08) / 8) * T.MathUtils.smoothstep(weights[name], 0.84, 1),
          )
          changed = true
        } else if (gap < 0.005) {
          deform(name, Math.max(-0.115, (gap - 0.014) / 8))
          changed = true
        }
      }
      if (!changed) return
    }
  }
  let fitPinna
  const supportLip = photo?.calibrate ? lipSupport(m.skin, m.template) : null
  let binding = true
  let upperShift = 0
  let archInset = 0,
    bite
  function animate(settings, weights, stage, gazeElevation = 0, lookY = 0, lidFollow = 0) {
    const changed = shape(
      identityKeys.map((k) => settings[k] || 0),
      Math.min(stage, 1),
    )
    const sourceWeight = photo ? ((settings.source || 0) / 100) * Math.min(stage, 1) : 0
    // Rounding here makes small deformations depend on the previous frame.
    const elevate = lidFollow * T.MathUtils.smoothstep(gazeElevation + lookY * 0.017, 0.13, 0.32)
    const key =
      gazeElevation +
      ':' +
      lookY +
      ':' +
      elevate +
      ':' +
      sourceWeight +
      ':' +
      Object.entries(weights)
        .map(([name, a]) => name + '=' + a)
        .join(',')
    if (!changed && lastPose === key) return false
    lastPose = key
    pos.set(rest)
    if (photo && changed) {
      if (photo.calibrate) fitPinna = pinnaSupport(rest, m.template, m.ears, m.skin)
      archInset = lowerArchInset(rest)
      if (photo.calibrate) bite = fitBite(rest, m.tooth, m.mouth)
    }
    const driven = Math.min(1, stage) - sourceWeight
    if (bite) bite(pos, Math.min(1, stage), photo.dental ? 1 - sourceWeight : 1, driven)
    if (archInset) {
      for (let i = 13236; i <= 14675; i++) pos[3 * i + 2] -= archInset
    }
    if (sourceWeight) for (let i = 0; i < pos.length; i++) pos[i] += sourceWeight * photo.source[i]
    if (sourceWeight && photo.calibrate) {
      // A raised lid in the photograph and a native closed-eye shape
      // compete for the same tissue. Relax the capture inside each
      // socket independently, leaving the smile and brow intact.
      const left = T.MathUtils.smoothstep(weights.eyes_closed_l || 0, 0.01, 0.54)
      const right = T.MathUtils.smoothstep(weights.eyes_closed_r || 0, 0.01, 0.54)
      if (left || right) {
        for (let j = 0; j < pos.length; j += 3) {
          const x = m.template[j],
            y = m.template[j + 1],
            z = m.template[j + 2]
          if (Math.abs(y) > 21 || z < 59 || Math.abs(x) > 59) continue
          const u = (Math.abs(x) - 33) / 21,
            v = (y - 1) / 14
          const fade = 1 - T.MathUtils.smoothstep(u * u + v * v, 0.38, 1.56)
          const amount = (x > 0 ? left : right) * fade * sourceWeight
          if (!amount) continue
          for (let k = j; k < j + 3; k++) pos[k] -= amount * photo.source[k]
        }
      }
    }
    if (sourceWeight && photo.dental) {
      // Google's v4 upper_teeth_and_gums and lower_teeth_and_gums groups.
      // Corrections belong only to the uploaded expression.
      for (let i = 15609; i <= 17048; i++)
        pos[i * 3 + 1] += sourceWeight * (photo.dental.upper + upperShift)
      for (let i = 13236; i <= 14675; i++) pos[i * 3 + 1] += sourceWeight * photo.dental.lower
    }
    if (photo?.calibrate) weights = smileWidth(weights, rest, driven)
    for (const [name, w] of Object.entries(weights)) deform(name, w)
    if (photo?.calibrate) {
      // The jaw and lip stretch both widen the opening during a grin.
      // Taper the small jaw correction at rest and on a wide vowel.
      const pull = Math.min(weights.lip_corner_puller_l || 0, weights.lip_corner_puller_r || 0)
      const jaw = weights.jaw_drop || 0
      const smile = T.MathUtils.smoothstep(pull, 0.33, 0.91)
      const part = T.MathUtils.smoothstep(jaw, 0.105, 0.375)
      const relax = 1 - T.MathUtils.smoothstep(jaw, 0.39, 0.74)
      if (driven > 0 && smile * part * relax > 0) {
        // Protect the wet edge of the lower lip from the fitted upper
        // incisors. Leave some space for the rim lift applied below.
        const enamel = Math.min(pos[16297 * 3 + 1], pos[16464 * 3 + 1])
        const rim = Math.max(pos[10706 * 3 + 1], pos[4578 * 3 + 1])
        const clearance = Math.max(0, enamel - rim - 0.82)
        // The native jaw channel moves the wet edge by about 28 mm.
        const close = Math.min(0.093 * driven * smile * part * relax, clearance / 30)
        deform('jaw_drop', -close)
      }
      browTravel(rest, weights, driven, deform)
      // Independent input channels can request a wide eye and a blink
      // simultaneously. Let full closure win on that side alone.
      for (const side of ['_l', '_r']) {
        const close = weights['eyes_closed' + side] || 0
        const name = 'upper_lid_raiser' + side
        if (close > 0.46 && weights[name])
          deform(name, -weights[name] * T.MathUtils.smoothstep(close, 0.46, 0.98))
      }
      // Fit extra lid travel to each eye. Aim offsets also move the
      // upper lid when the native raise channel is already saturated.
      if (elevate > 0 || lookY) {
        aperture(skin, center, lidRims, true)
        for (const [side, k] of [
          ['_l', 0],
          ['_r', 2],
        ]) {
          const key = 'upper_lid_raiser' + side
          const rise = T.MathUtils.smoothstep(weights[key] || 0, 0.28, 0.68)
          const blink = weights['eyes_closed' + side] || 0
          const ceiling = 1 - T.MathUtils.smoothstep(lidRims[64 + k] - center.y, 6.23, 7.45)
          const opening = 1.49 * elevate * rise * (1 - sourceWeight)
          const manual = Math.max(0, lookY) * 0.024
          const available = 1 - T.MathUtils.smoothstep(blink, 0.06, 0.72)
          const demand =
            Math.min(0.62 + Math.min(0.56, opening * 0.63), opening + manual) *
            (1 - blink) *
            ceiling *
            available
          // The lower lid follows a rising iris a shorter distance. Do
          // not add tension on a side already engaged in a squint.
          const support = 1 - T.MathUtils.smoothstep(weights['lid_tightener' + side] || 0, 0, 0.38)
          const travel = Math.min(0.16, 0.255 * (opening + manual)) * available * support
          if (travel) deform('lid_tightener' + side, travel)
          // Evaluate the fitted channel on the posed eye. Constrain the
          // upper margin and the gap separately, in model millimeters.
          // Count any support from the lower lid before probing the rise.
          if (demand > 0 && opening > 0) {
            aperture(skin, center, lidRims, true)
            const prior = lidRims[64 + k]
            const gap = prior - lidRims[65 + k]
            deform(key, demand)
            aperture(skin, center, lidRims, true)
            const upper = lidRims[64 + k]
            const span = upper - lidRims[65 + k]
            const allowed = Math.min(
              1,
              (8.95 + center.y - prior) / Math.max(0.001, upper - prior),
              (14.22 - gap) / Math.max(0.001, span - gap),
            )
            if (allowed < 1) deform(key, demand * (Math.max(0, allowed) - 1))
          } else deform(key, demand)
          if (lookY < 0) deform('eyes_closed' + side, -0.0135 * lookY * available)
        }
      }
      // In GNM v4 the cheek raiser lifts the pad but leaves the lower
      // eyelid rim still. Engage the orbital portion of the smile on
      // each side independently, releasing it before lid contact.
      for (const side of ['_l', '_r']) {
        const cheek = T.MathUtils.smoothstep(weights['cheek_raiser' + side] || 0, 0.08, 0.55)
        const pull = T.MathUtils.smoothstep(weights['lip_corner_puller' + side] || 0, 0.18, 0.87)
        const free = 1 - T.MathUtils.smoothstep(weights['eyes_closed' + side] || 0, 0.02, 0.57)
        const lift = cheek * pull * free * driven
        if (lift <= 0) continue
        const lower = 'lid_tightener' + side
        const upper = 'upper_lid_raiser' + side
        // The lower margin can be driven both by the measured lid
        // contraction and by the smile's cheek displacement. Avoid adding
        // a second full contraction where those channels overlap.
        const compression = weights[lower] || 0
        const overlap = T.MathUtils.smoothstep(compression, 0.06, 0.42)
        const request = Math.min(0.264 * lift, 1 - compression)
        const close = weights['eyes_closed' + side] || 0
        const pressure = T.MathUtils.smoothstep(close, 0.025, 0.195)
        const relief = Math.min(request + .64 * compression, (0.043 + 0.328 * pressure) * lift * overlap)
        const room = 1 - (weights[upper] || 0)
        const raise = Math.min(0.34 * lift + 0.2 * request, room)
        deform(lower, request)
        deform(upper, raise)
        if (relief > 0) {
          const region = m.orbitBand ||= orbitalMargin()
          deform(lower, -relief, region)
          deform(upper, Math.min(0.36 * relief, room - raise), region)
        }
      }
      fitPinna(pos, driven)
      supportLip(pos, weights, driven, binding)
      if (!binding && driven > 0) response(pos, weights, driven, m.template, m.skin)
      limitBlink(weights)
      contact(
        pos,
        rest,
        weights,
        binding ? 0 : driven,
        gazeElevation + lookY * 0.017,
        binding ? 0 : sourceWeight,
      )
    }
    if (photo?.calibrate) tongueTip(pos, weights)
    atts.position.needsUpdate = true
    // Lighting follows the new slope. Restore exact coordinates so
    // that the vertex stage applies the trunk displacement just once.
    for (const i of shoulderRows) {
      posedSide[i / 3] = pos[i]
      pos[i] += widening[i / 3]
    }
    skin.computeVertexNormals()
    for (const i of shoulderRows) pos[i] = posedSide[i / 3]
    if (changed) eyes.computeVertexNormals()
    mouth.computeVertexNormals()
    brow.follow(original)
    return true
  }
  // Build the facial hair guides against the original neutral head.
  // Applying the lip correction here changes the scatter area and
  // displaces even distant whiskers in the same draw sequence.
  if (photo?.oral && photo.sourceCamera) {
    binding = false
    animate({ source: 100 }, {}, 7)
    const data = oralPigment(photo, pos, m.skin, m.mouth, m.tooth, (shift) => {
      upperShift = shift
    })
    if (data) mouth.setAttribute('pigment', new T.BufferAttribute(data, 4, true))
    binding = true
  }
  if (!mouth.hasAttribute('pigment'))
    mouth.setAttribute('pigment', new T.BufferAttribute(new Uint8Array(count * 4), 4, true))
  animate({}, {}, 7)
  binding = false
  lastPose = null
  return { skin, eyes, mouth, brows: brow, wire, animate, center }
}
