import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { playFiber } from '../src/shaders.js'
import { createHead } from '../src/gnm.js'
import { evaluate, motions, expressions } from '../src/motion.js'
const asset = (name) => readFileSync('public/models/' + name)
const data = gunzipSync(asset('head-v4.gnm'))
const meta = JSON.parse(data.subarray(4, 4 + data.readUInt32LE()).toString())
assert.equal(meta.count, 17821)
assert.equal(meta.version, '4.0')
assert.equal(meta.variant, 'openxr_head')
assert.equal(meta.groups.identity / 3 / meta.count, 126)
assert.equal(Object.keys(meta.channels).length, 68)
assert.equal(
  (meta.groups.skin + meta.groups.mouth + meta.groups.eyes + meta.groups.innerEyes) / 3,
  35324,
)
const ref = JSON.parse(readFileSync('tests/reference.json'))
globalThis.window = { FORMA_ASSETS: {} }
for (const name of ['head-v4.gnm', 'malik.gnm', 'nova.gnm']) {
  window.FORMA_ASSETS['models/' + name] = URL.createObjectURL(new Blob([asset(name)]))
}
for (const actor of ['malik', 'nova']) {
  const head = await createHead(actor)
  const p = head.skin.attributes.position.array
  for (const row of ref[actor]) {
    head.animate({}, row.expression, 7)
    for (const [i, vector] of Object.entries(row.vertices)) {
      vector.forEach((v, j) =>
        assert.ok(Math.abs(p[i * 3 + j] - v) < 0.015, 'GNM reference mismatch at ' + i),
      )
    }
  }
  head.animate({}, {}, 0)
  const template = p.slice()
  head.animate({}, {}, 7)
  const fitted = p.slice()
  head.animate({ width: 80, chin: -80, nose: 72 }, {}, 7)
  assert.notDeepEqual(fitted, template)
  assert.notDeepEqual(p, fitted)
  assert.ok(p.every(isFinite))
  const before = { inner_brow_raiser_l: 0.4236715445138442 }
  const after = { inner_brow_raiser_l: 0.424 }
  head.animate({}, before, 7)
  const a = p.slice()
  assert.ok(head.animate({}, after, 7))
  const b = p.slice()
  assert.notDeepEqual(a, b)
  assert.equal(head.animate({}, after, 7), false)
  head.animate({}, {}, 7)
  head.animate({}, after, 7)
  assert.deepEqual(p, b)
  console.log(actor + ' passed GNM reference, identity and fine expression replay tests')
}
for (const motion of motions)
  for (const expression of Object.keys(expressions)) {
    const s = {
      motion,
      expression,
      intensity: 100,
      jaw: 0,
      brows: 0,
      squint: 0,
      blink: true,
      line: 'The full face',
    }
    for (let f = 0; f < 240; f++) {
      const [p, m] = evaluate(s, f / 24)
      for (const [k, w] of Object.entries(p)) {
        assert.ok(k in meta.channels, k)
        assert.ok(w >= 0 && w <= 1)
      }
      assert.ok(Object.values(m).every(Number.isFinite))
    }
  }
console.log('All motion presets produced valid OpenXR controls')

// Reconstruct a synthetic input using known vertices, including the separate
// source expression. Verify that the new rig never falls back to Nova's shape.
const synthetic = await createHead('malik')
const rest = synthetic.skin.attributes.rest.array.slice()
const offsets = new Float32Array(rest.length)
offsets[5] = 1
const portrait = await createHead('nova', {
  rest,
  source: offsets,
  projection: new Float32Array(meta.count * 6),
  eyeCenter: [32, 1],
})
const vertices = portrait.skin.attributes.position.array
assert.equal(portrait.skin.attributes.front.count, meta.count)
assert.deepEqual(vertices, rest)
portrait.animate({ source: 50 }, {}, 7)
assert.ok(Math.abs(vertices[5] - rest[5] - 0.5) < 0.001)
portrait.animate({}, { jaw_drop: 0.5 }, 7)
assert.notDeepEqual(vertices, rest)
assert.deepEqual(portrait.skin.attributes.rest.array, rest)
portrait.animate({}, {}, 0)
assert.notDeepEqual(vertices, rest)
portrait.animate({}, {}, 7)
assert.deepEqual(vertices, rest)
assert.equal(portrait.center.x, 32)
console.log('Fitted identity, source expression, animation and restoration passed')

const { decodeHair, portraitHair } = await import('../src/portraitHair.js')
const { lashes } = await import('../src/lashes.js')
const sample = JSON.parse(gunzipSync(asset('sample.pack')).toString())
assert.equal(sample.style, 'Match photo')
const hair = decodeHair(sample.hairMesh)
assert.equal(hair.long, false)
assert.equal(hair.mask.length, 512 * 512)
assert.equal(hair.grain.length, 4096)
assert.equal(hair.grid.length, 144 * 224 * 6)
assert.equal(decodeHair(undefined), null)
for (const field of ['color', 'mask', 'grid', 'grain', 'long']) {
  assert.throws(() => decodeHair({ ...sample.hairMesh, [field]: null }))
}
{
  // High-frequency lines with the same tangent, alternating in contrast.
  // An unsigned orientation must survive averaging opposite gradients.
  const { fiberField, liftGuide } = await import('../src/hairFlow.js')
  const mask = new Uint8Array(512 * 512).fill(255)
  const pixels = new Uint8Array(4 * mask.length)
  const view = {
    dx: 0.35,
    dy: 0.35,
    project(x, y) {
      return [256 + x / this.dx, 256 - y / this.dy, 1]
    },
  }
  const info = { view, mask }
  assert.equal(fiberField(info, pixels, 512, 512), null)
  for (let i = 0; i < mask.length; i++) pixels[4 * i + 1] = 110 + 70 * Math.sin((i % 512) * 2.1)
  assert.equal(fiberField({ ...info, long: true }, pixels, 512, 512), null)
  assert.equal(fiberField({ ...info, view: null }, pixels, 512, 512), null)
  assert.equal(fiberField(info, pixels, 192, 192), null)
  const vertical = fiberField(info, pixels, 512, 512)
  assert.equal(vertical.strength, 1)
  assert.ok(vertical.alignment > 0.999)
  const guide = vertical.guide(0.5, 0.5)
  assert.equal(guide.weight, 1)
  assert.ok(Math.abs(guide.x) < 1e-6)
  assert.equal(vertical.guide(2, 0).weight, 0)
  const p = { x: 0, y: 0, z: 0 },
    t = { ...p, x: 1 },
    b = { ...p, y: 1 }
  assert.ok(Math.abs(liftGuide(vertical, view, p, t, b).angle) < 1e-4)
  const grazing = liftGuide(vertical, view, p, t, t)
  assert.ok(Math.abs(grazing.angle - 0.99) < 1e-5)
  for (let i = 0; i < mask.length; i++)
    pixels[4 * i + 1] = 110 + 70 * Math.sin(Math.floor(i / 512) * 1.8)
  const horizontal = fiberField(info, pixels, 512, 512)
  assert.ok(Math.abs(liftGuide(horizontal, view, p, t, b).angle - Math.PI / 2) < 1e-4)
  mask.fill(0)
  assert.equal(fiberField(info, pixels, 512, 512), null)
  console.log('Oriented hair gradients, missing observations and grazing projection passed')
}
const { sourceView, tipShift, fitOutline, seatRoots, clearScalp } =
  await import('../src/hairFit.js')
{
  // Two fitted side planes, a pinna outside the scalp, and a
  // degenerate triangle. The tip of the ear must never set clearance.
  const rest = [65, -2, -32, 65, 62, 0, 65, -2, 32]
  const points = [65, -71, 83].flatMap((x) => rest.map((v, i) => (i % 3 ? v : x)))
  const skin = {
    attributes: {
      rest: { array: Float32Array.from(points) },
      earRegion: { array: Uint8Array.from([0, 0, 0, 0, 0, 0, 1, 1, 1]) },
    },
    index: { array: [0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 1] },
  }
  const grid = new Float32Array([
    64, 23.4, -1.3, 0.8, 0.2, -1, -68, 21.9, 0, 0, 0, 1, 59, 11, 0, 0, 0, 1, 0, 8, 44, 0, 0, 0, 70,
    102, 15, 0, 0, 0,
  ])
  const original = grid.slice()
  clearScalp(grid)
  assert.deepEqual(grid, original)
  clearScalp(grid, skin)
  assert.ok(grid[0] > 66.31 && grid[0] < 66.35)
  assert.ok(grid[6] < -72.31 && grid[6] > -72.35)
  assert.equal(grid[12], 66)
  for (let i = 0; i < grid.length; i++) if (i % 6 || i >= 18) assert.equal(grid[i], original[i])
}
{
  const [rest, source, uv] = ['rest', 'source', 'projection'].map(
    (k) => new Float32Array(Uint8Array.from(Buffer.from(sample[k], 'base64')).buffer),
  )
  const view = sourceView(rest, source, uv)
  assert.ok(view)
  let count = 0
  for (let i = 3; i < rest.length; i += 9) {
    const xyz = Array.from(rest.slice(i, i + 3), (v, n) => v + source[i + n])
    if (xyz[2] >= -15 || xyz[1] < -100) continue
    const [x, y, depth] = view.project(...xyz)
    assert.ok(Math.hypot(x - uv[2 * i] * 512, y - uv[2 * i + 1] * 512) < 0.0001)
    view.move(xyz, 0, -7, 5, depth)
    const [u, v, z] = view.project(...xyz)
    assert.ok(Math.hypot(u - x + 7, v - y - 5, z - depth) < 1e-8)
    count++
  }
  assert.ok(count > 100)
  // Degenerate projection and empty mask leave saved fits usable.
  assert.equal(sourceView(rest, source, new Float32Array(uv.length)), null)
  assert.equal(sourceView([], [], []), null)
  const first = hair.grid.slice()
  fitOutline(first, hair.mask, null, false)
  seatRoots(first, hair.mask, false, rest, null)
  assert.deepEqual(first, hair.grid)
  const matte = new Uint8Array(512 * 512)
  assert.deepEqual(tipShift(matte, view), [0, 0])
  const mock = { center: 256, project: (x, y) => [x + 256, 258 - y] }
  for (let y = 311; y < 512; y++) {
    if (y < 401) matte.fill(255, 512 * y + 45, 512 * y + 84)
    matte.fill(255, 512 * y + 380, 512 * y + 430)
  }
  assert.deepEqual(tipShift(matte, mock), [81, 0])
  assert.deepEqual(tipShift(matte, null), [0, 0])
  const fitted = first.slice()
  fitOutline(fitted, hair.mask, view, false)
  seatRoots(fitted, hair.mask, false, rest, view)
  assert.ok(fitted.every(Number.isFinite))
  assert.ok(fitted.some((v, k) => k % 6 < 3 && Math.abs(v - first[k]) > 1))
  assert.ok(fitted.every((v, k) => k % 6 !== 5 || v === first[k]))
  hair.view = view
  hair.scalp = rest
  console.log('Recovered input camera, depth, finite roots, cropped and visible tips passed')
}
const unmodifiedGrid = hair.grid.slice()
const parts = {}
const maps = [null]
portraitHair(hair, maps, {}, (name, g, mat) => (parts[name] = { g, mat }), true)
assert.deepEqual(hair.grid, unmodifiedGrid)
const { matched, wisps } = parts
{
  // Playback must follow subsequent camera, lighting and pigment edits,
  // while preserving the full shader for stills and movie exports.
  const original = wisps.mat
  const preview = playFiber(original)
  assert.equal(preview.defines.STRAND_LIGHT, 1)
  assert.equal(original.defines.STRAND_LIGHT, undefined)
  assert.equal(preview.defines.WISP, original.defines.WISP)
  assert.equal(preview.depthWrite, false)
  assert.equal(preview.transparent, true)
  assert.equal(preview.forceSinglePass, true)
  for (const [name, uniform] of Object.entries(original.uniforms))
    assert.equal(preview.uniforms[name], uniform)
  let disposed = false
  original.addEventListener('dispose', () => (disposed = true))
  preview.dispose()
  assert.equal(disposed, false)
  console.log('Software strand playback shares live uniforms and preserves full materials')
}
assert.deepEqual(matched.g.drawRange, { start: 0, count: 143 * 224 * 6 })
matched.g.preview(true)
{
  // Independently scan the source matte for every omitted playback cell.
  // No summed area table is used in this check.
  const g = matched.g
  const { facing, uv } = g.attributes
  const { start, count } = g.drawRange
  assert.equal(start, 143 * 224 * 6)
  const indices = g.index.array
  let next = start,
    omitted = 0
  for (let r = 0; r < 143; r += 2) {
    for (let c = 0; c < 224; c += 2) {
      const a = r * 224 + c,
        b = r * 224 + ((c + 2) % 224)
      const stride = Math.min(2, 143 - r) * 224
      if (indices[next] === a) {
        assert.deepEqual(Array.from(indices.subarray(next, next + 6)), [
          a,
          a + stride,
          b,
          b,
          a + stride,
          b + stride,
        ])
        next += 6
        continue
      }
      omitted++
      const corners = [a, b, a + stride, b + stride]
      assert.ok(corners.every((k) => facing.getX(k) >= 0.8))
      const u = corners.map((k) => uv.getX(k) * 512)
      const v = corners.map((k) => uv.getY(k) * 512)
      assert.ok([...u, ...v].every((x) => x >= 0 && x < 512))
      const bounds = (a) => [
        Math.max(0, Math.floor(Math.min(...a)) - 10),
        Math.min(512, Math.ceil(Math.max(...a)) + 10),
      ]
      const [x0, x1] = bounds(u),
        [y0, y1] = bounds(v)
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) assert.ok(hair.mask[y * 512 + x] <= 2)
    }
  }
  assert.ok(omitted > 0)
  assert.equal(next, start + count)
  assert.equal(count + omitted * 6, 72 * 112 * 6)
  console.log('Verified the ten-texel margin on', omitted, 'omitted scalp cells')
}
assert.equal(matched.g.drawRange.start + matched.g.drawRange.count, matched.g.index.count)
matched.g.preview(false)
assert.deepEqual(matched.g.drawRange, { start: 0, count: 143 * 224 * 6 })
assert.equal(matched.g.attributes.uv.count, 144 * 224)
assert.ok(wisps.g.attributes.position.count > 15000)
{
  // There are two ribbon vertices per guide point and eleven segments
  // per short strand. Confirm both endpoints of every retained curl,
  // regardless of which interior chords can be simplified.
  const g = wisps.g
  const full = { ...g.drawRange }
  const n = g.attributes.position.count / 24
  assert.equal(full.count, n * 11 * 6)
  g.preview(true)
  assert.equal(g.drawRange.start, full.count)
  const indices = g.index.array
  const end = g.drawRange.start + g.drawRange.count
  let roots = 0
  let tips = 0
  for (let i = g.drawRange.start; i < end; i += 6) {
    const a = indices[i]
    const b = indices[i + 2]
    assert.equal(Math.floor(a / 24), Math.floor(b / 24))
    if (a % 24 === 0) roots++
    if (b % 24 === 22) tips++
  }
  assert.equal(roots, Math.floor(0.23 * n))
  assert.equal(tips, roots)
  g.preview(false)
  assert.deepEqual(g.drawRange, full)
  console.log('Short curls preserve every selected root and tip and restore all indices on pause')
}
for (const { g, mat } of Object.values(parts)) {
  const pos = g.attributes.position
  assert.ok(pos.array.every(Number.isFinite))
  assert.ok(g.index.array.every((k) => k >= 0 && k < pos.count))
  g.dispose()
  mat.dispose()
}
for (const tex of maps.slice(1)) tex.dispose()
const lash = lashes(portrait.skin)
const start = lash.attributes.position.array.slice()
const blink = Object.keys(meta.channels).filter((x) => x.includes('lid') || x.includes('blink'))
assert.ok(blink.length > 0)
portrait.animate({}, Object.fromEntries(blink.map((name) => [name, 0.75])), 7)
lash.follow()
assert.notDeepEqual(lash.attributes.position.array, start)
assert.ok(lash.attributes.position.array.every(Number.isFinite))
console.log('Hair decoding, fitted geometry, strand buffers and moving eyelashes passed')

const { crewneck } = await import('../src/mesh.js')
const { aperture } = await import('../src/lashes.js')
const { cues, layerAt } = await import('../src/motion.js')
const theo = JSON.parse(gunzipSync(asset('theo.pack')).toString())
const loaded = await createHead('nova', {
  ...theo,
  ...Object.fromEntries(
    ['rest', 'source', 'projection'].map((key) => {
      const bytes = Uint8Array.from(Buffer.from(theo[key], 'base64'))
      return [key, new Float32Array(bytes.buffer)]
    }),
  ),
})
// The head casts a lighter shadow in software playback. Its visible mesh
// and the geometry the other materials see must never be simplified.
{
  const { PortraitShadow } = await import('../src/shadows.js')
  const u = { quick: { value: false }, keyDir: { value: { x: 0.6, y: 0, z: 0.8 } } }
  const shadow = new PortraitShadow(u)
  const { material } = await import('../src/shaders.js')
  const surface = material('skin', u)
  surface.defines.PORTRAIT = 1
  const skin = {
    geometry: loaded.skin,
    material: surface,
    visible: true,
  }
  const model = shadow.init({ skin })
  const item = model.casters[0]
  assert.equal(item.caster.material.vertexShader, surface.vertexShader)
  assert.equal(item.caster.material.uniforms, surface.uniforms)
  const original = skin.geometry
  const before = original.index.array.slice()
  let target = 'editor'
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: (value) => {
      target = value
    },
    render: (scene, camera) => {
      assert.equal(scene, model.scene)
      assert.equal(camera, shadow.camera)
      assert.equal(target, shadow.target)
    },
  }
  const draw = (quick, enabled = true) => {
    u.quick.value = quick
    shadow.render(renderer, model, u, enabled)
    assert.equal(target, 'editor')
    assert.equal(skin.geometry, original)
    assert.deepEqual(original.index.array, before)
    return item.caster.geometry
  }
  assert.equal(draw(false), original)
  assert.equal(item.reduced, null)
  const proxy = draw(true)
  assert.ok(proxy.index.count > 0 && proxy.index.count < original.index.count)
  const ix = proxy.index.array
  const expected = ix.slice()
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = ix.subarray(i, i + 3)
    assert.ok(a !== b && b !== c && a !== c)
  }
  assert.ok(ix.every((i) => i < original.attributes.position.count))
  for (const [key, attr] of Object.entries(original.attributes))
    assert.equal(proxy.attributes[key], attr)
  loaded.animate({}, { jaw_drop: 0.68, upper_lip_raiser_l: 0.67 }, 7)
  u.keyDir.value.x = -0.6
  assert.equal(draw(true), proxy)
  assert.deepEqual(proxy.index.array, expected)
  draw(true, false)
  assert.equal(u.castAmount.value, 0)
  assert.equal(draw(false), original)
  assert.equal(u.castAmount.value, 1)
  assert.equal(draw(true), proxy)
  renderer.render = () => {
    throw new Error('interrupted shadow draw')
  }
  assert.throws(() => draw(false), /interrupted shadow draw/)
  assert.equal(target, 'editor')
  let released = 0
  proxy.addEventListener('dispose', () => released++)
  model.dispose()
  assert.equal(released, 1)
  shadow.target.dispose()
  surface.dispose()
  loaded.animate({}, {}, 7)
  console.log(
    'GNM shadow topology, live vertex sharing, full detail, cleanup and target recovery passed',
  )
}
loaded.animate({}, {}, 0)
const initial = loaded.skin.attributes.position.array.slice()
loaded.animate({}, {}, 1)
const final = loaded.skin.attributes.position.array.slice()
loaded.animate({}, {}, 0.4)
for (let i = 0; i < final.length; i += 17)
  assert.ok(
    Math.abs(initial[i] * 0.6 + final[i] * 0.4 - loaded.skin.attributes.position.array[i]) < 0.0001,
  )
const collar = crewneck(loaded.skin, false)
for (const stage of [0, 0.21, 0.4, 0.82, 1, 7]) {
  loaded.animate({}, {}, stage)
  collar.fit()
  const p = collar.attributes.position.array
  assert.ok(p.every(Number.isFinite))
  assert.ok(collar.attributes.normal.array.every(Number.isFinite))
  for (let j = 0; j < p.length; j += 161 * 3)
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p[j + k] - p[j + k + 160 * 3]) < 0.001)
}
const lids = new Float32Array(33 * 4)
aperture(loaded.skin, loaded.center, lids)
const openAperture = lids[64] - lids[65]
loaded.animate({}, { eyes_closed_l: 1, eyes_closed_r: 1 }, 7)
aperture(loaded.skin, loaded.center, lids)
assert.ok(lids.every(Number.isFinite))
assert.ok(openAperture > 5)
assert.ok(lids[64] - lids[65] < openAperture * 0.25)
const controls = {
  actor: 'theo',
  motion: 'Portrait study',
  expression: 'Neutral',
  intensity: 70,
  blink: true,
  line: 'Welcome to Forma',
  squint: 0,
  jaw: 0,
  brows: 0,
}
let previous = -1
for (let i = 0; i <= 600; i++) {
  const t = i / 60
  const [pose, m, stage] = evaluate(controls, t, true)
  assert.equal(stage, layerAt(t))
  assert.ok(stage >= 0 && stage <= 7)
  assert.ok(Object.values(pose).every((x) => x >= 0 && x <= 1))
  assert.ok(Object.values(m).every(Number.isFinite))
  assert.ok(m.build >= previous && m.build <= 7)
  if (previous >= 0) assert.ok(m.build - previous < 0.08)
  previous = m.build
}
for (let i = 0; i < cues.length; i++) assert.equal(layerAt(cues[i]), i)
assert.equal(previous, 7)
console.log('The fitted mesh interpolation, crew neck seam, blink and reveal passed')

const { buildTrack, retarget, sampleTrack } = await import('../src/retarget.js')
const { duration } = await import('../src/motion.js')
const { Matrix4 } = await import('three')
const measured = (amount, yaw = 0) =>
  retarget({
    faceBlendshapes: [
      {
        categories: [
          { categoryName: 'eyeBlinkLeft', score: amount },
          { categoryName: 'jawOpen', score: amount },
          { categoryName: 'mouthSmileRight', score: amount },
          { categoryName: 'eyeLookInLeft', score: amount },
        ],
      },
    ],
    facialTransformationMatrixes: [{ data: new Matrix4().makeRotationY(yaw).toArray() }],
  })
assert.equal(retarget({}), null)
assert.throws(() => buildTrack([null, null, null], 1))
const capture = buildTrack([null, measured(0), null, measured(1, 1.2), null], 1.5)
const driven = { ...controls, intensity: 0, capture, driveStrength: 100, motion: 'Face video' }
assert.equal(duration(driven), 1.5)
assert.equal(duration(driven, true), 10)
assert.equal(capture.valid, 2)
const mid = sampleTrack(capture, 0.75)
assert.equal(mid.pose.eyes_closed_l, 0.5)
assert.equal(mid.pose.eyes_closed_r, 0)
assert.equal(mid.motion.yaw, 19)
assert.ok(mid.motion.x < 0)
assert.equal(evaluate(driven, 1.5)[0].eyes_closed_l, 1)
assert.equal(evaluate({ ...driven, driveStrength: 50 }, 1.5)[0].eyes_closed_l, 0.5)
assert.equal(evaluate({ ...driven, channels: { jaw_drop: 100 } }, 1.5)[0].jaw_drop, 1)
for (let j = 0; j <= 150; j++) {
  const [pose, motion] = evaluate(driven, j / 100)
  assert.ok(Object.values(motion).every(Number.isFinite))
  for (const k in pose) {
    assert.ok(Object.hasOwn(meta.channels, k), 'Unknown GNM channel ' + k)
    assert.ok(pose[k] >= 0 && pose[k] <= 1)
  }
}
console.log(
  'Video retargeting, missing samples, native channel mapping, weights and duration passed',
)
const { lipAperture } = await import('../src/lips.js')
const gap = new Float32Array(66)
loaded.animate({}, {}, 7)
lipAperture(loaded.skin, gap)
const restGap = gap[32] - gap[33]
loaded.animate({}, { jaw_drop: 0.6 }, 7)
lipAperture(loaded.skin, gap)
assert.ok(gap.every(Number.isFinite))
assert.ok(gap[32] - gap[33] > restGap + 2)
console.log('Lip edge tracking passed across jaw motion')

// Lighting correction must remain antisymmetric even with biased illumination.
// The detail tile comes from the reference only, and is stable across reloads.
const { estimateField, skinDetail, tileSize } = await import('../src/reflectance.js')
const points = [],
  projection = []
const width = 120
const image = new Uint8Array(width * width * 4)
for (let j = 0; j < width; j++)
  for (let i = 0; i < width; i++) {
    const light = (i < width / 2 ? 160 : 90) + Math.round(11 * Math.sin(i * 33 + j * 137))
    image.set([light + 33, light, light - 18, 255], (i + width * j) * 4)
  }
for (let i = 24; i < 54; i += 2)
  for (let j = -37; j < -16; j += 2)
    for (const side of [1, -1]) {
      points.push(side * i, j, 90)
      projection.push(
        0.5 + (side * i) / 140,
        0.5 - j / 140,
        1,
        0.5 - (side * i) / 140,
        0.5 - j / 140,
        0,
      )
    }
const lightField = estimateField(points, projection, image, width, width, -0.28)
assert.ok(lightField.every(Number.isFinite))
for (let i = 0; i < lightField.length; i += 6) {
  assert.ok(lightField[i + 1] < -0.12 && lightField[i + 1] > -0.44)
  for (let k = 0; k < 3; k++)
    assert.ok(Math.abs(lightField[i + k] + lightField[i + 3 + k]) < 0.00001)
}
const tile = skinDetail(points, projection, image, width, width)
assert.equal(tile.length, tileSize ** 2 * 4)
assert.deepEqual(tile, skinDetail(points, projection, image, width, width))
assert.ok(tile.some((n, i) => i % 4 === 0 && n > 143))
assert.ok(
  estimateField(
    points,
    projection.map(() => 0),
    image,
    width,
    width,
    0,
  ).every((x) => x === 0),
)
assert.ok(skinDetail([], [], image, width, width).every((v, i) => i % 4 !== 0 || v === 128))
console.log('Mirrored illumination, masked fallback and repeatable skin detail passed')

const { collarSurface, fieldSize } = await import('../src/shoulders.js')
const surface = collarSurface()
surface.fit(collar)
const tex = surface.texture.image.data
let checked = 0
for (let j = 0; j < collar.attributes.position.count; j++) {
  const p = collar.attributes.position
  if (Math.abs(p.getX(j)) > 173 || p.getY(j) < -270) continue
  const x = Math.round(p.getX(j) * 0.5 + (fieldSize - 1) / 2),
    z = Math.round(p.getZ(j) * 0.5 + (fieldSize - 1) / 2)
  const extent = -88 - tex[x + z * fieldSize]
  if (Math.abs(p.getX(j)) < 60 || p.getY(j) > -124) continue
  assert.ok(extent >= p.getY(j) - 8)
  checked++
}
assert.ok(checked > 1000)
surface.texture.dispose()
const locks = {
  ...controls,
  motion: 'Shake head',
  style: 'Match photo',
  flowing: true,
  hairOn: true,
}
const turn = evaluate(locks, 0.2)
for (let i = 0; i < 15; i++) {
  const m = evaluate(locks, i / 3)[1]
  for (const k of ['lagX', 'lagY', 'lagZ']) assert.ok(Math.abs(m[k]) <= 0.154)
}
assert.ok(Math.abs(turn[1].lagY) > 0.03)
assert.deepEqual(turn, evaluate(locks, 0.2))
assert.deepEqual(turn[0], evaluate({ ...locks, flowing: false }, 0.2)[0])
assert.equal(evaluate({ ...locks, motion: 'Turntable' }, 2)[1].lagY, 0)
assert.equal(evaluate({ ...locks, hairOn: false }, 0.2)[1].lagY, undefined)
assert.ok(Math.abs(evaluate(locks, 10)[1].lagY - evaluate(locks, 0)[1].lagY) < 1e-6)
console.log('Fitted garment clearance and deterministic hair movement passed')

const { groom } = await import('../src/groom.js')
loaded.animate({}, {}, 7)
for (const compact of [false, true]) {
  const whiskers = groom(loaded.skin, true, compact, true)
  const { sweep, position } = whiskers.attributes
  assert.ok(sweep.count > 10000 && sweep.count === position.count)
  const saved = position.array.slice()
  for (let i = 0; i < sweep.count; i += 2) {
    assert.ok(sweep.getW(i) < 0)
    assert.equal(sweep.getW(i), -sweep.getW(i + 1))
    const d = Math.hypot(sweep.getX(i), sweep.getY(i), sweep.getZ(i))
    assert.ok(Math.abs(d - 1) < 1e-5)
    for (let j = 0; j < 3; j++) {
      assert.equal(sweep.array[4 * i + j], sweep.array[4 * (i + 1) + j])
      assert.equal(saved[3 * i + j], saved[3 * (i + 1) + j])
    }
  }
  const open = Object.keys(meta.channels).find((key) => /jaw.*(drop|open)/i.test(key))
  assert.ok(open)
  loaded.animate({}, { [open]: 0.82 }, 7)
  whiskers.follow()
  assert.notDeepEqual(saved, position.array)
  loaded.animate({}, {}, 7)
  whiskers.follow()
  assert.deepEqual(saved, position.array)
  whiskers.dispose()
}
console.log('Whisker centers, signed radii, tangents and jaw attachment passed')

const { fitDentition } = await import('../src/lips.js')
const oralRest = new Float32Array(meta.count * 3)
const oralSource = new Float32Array(meta.count * 3)
const oralUV = new Float32Array(meta.count * 6)
const oralPixels = new Uint8Array(64 * 64 * 4)
for (const i of [12275, 10706, 4578]) {
  oralRest[i * 3 + 1] = i === 12275 ? -65 : -77
  oralUV[i * 6] = 0.5
  oralUV[i * 6 + 1] = i === 12275 ? 0.32 : 0.66
}
for (const i of [16297, 16464]) oralRest[i * 3 + 1] = -66
for (const i of [14145, 14274, 14656]) oralRest[i * 3 + 1] = -73
const detectEnamel = () => fitDentition(oralRest, oralSource, oralUV, oralPixels, 64, 64)
oralPixels.fill(180)
assert.equal(detectEnamel(), null)
for (let i = 0; i < 64 * 64; ++i) oralPixels.set([138, 67, 55, 255], i * 4)
assert.equal(detectEnamel(), null)
for (let i = 20 * 64; i < 28 * 64; ++i) oralPixels.set([152, 129, 106, 255], i * 4)
const dental = detectEnamel()
assert.ok(dental.upper < -1 && dental.upper >= -5.2)
assert.ok(dental.lower < -1 && dental.lower >= -6.4)
oralSource[12275 * 3 + 1] = -11
assert.equal(detectEnamel(), null)
const corrected = await createHead('nova', {
  rest,
  source: new Float32Array(rest.length),
  dental,
  eyeCenter: [32, 1],
  projection: oralUV,
})
for (const amount of [100, 0, 50, 0]) {
  corrected.animate({ source: amount }, {}, 7)
  for (const i of [12275, 13236, 14675, 14676, 15608, 15609, 17048, 17049]) {
    const delta =
      i >= 13236 && i <= 14675 ? dental.lower : i >= 15609 && i <= 17048 ? dental.upper : 0
    const change = corrected.mouth.attributes.position.getY(i) - rest[i * 3 + 1]
    assert.ok(Math.abs(change - (delta * amount) / 100) < 0.0001)
  }
}
console.log('Source dental visibility, uncertain inputs, arch ranges and slider restoration passed')

// The canonical ear chart must remain fixed under both motion and identity.
const { pinnaTile } = await import('../src/anatomy.js')
const chart = loaded.skin.attributes.pinna
const mask = loaded.skin.attributes.earRegion
let facingEar = 0
const savedChart = chart.array.slice()
for (let i = 0; i < mask.count; i++) {
  const z = chart.getZ(i)
  assert.ok(z >= 0 && z <= 1)
  if (!mask.getX(i)) assert.equal(z, 0)
  if (z > 0.75) {
    assert.ok(chart.getX(i) >= 0 && chart.getX(i) <= 1)
    assert.ok(chart.getY(i) >= 0 && chart.getY(i) <= 1)
    facingEar++
  }
}
assert.ok(facingEar > 240)
loaded.animate({ width: 60 }, {}, 7)
assert.deepEqual(savedChart, chart.array)
const earTile = pinnaTile()
assert.equal(earTile.rgba.length, earTile.w * earTile.h * 4)
assert.ok(earTile.rgba.some((v, i) => i % 4 === 1 && v > 226))
assert.deepEqual(earTile, pinnaTile())
console.log('Canonical ear coordinates, mask, folds and occlusion passed')

const { contourField, reliefScale } = await import('../src/reflectance.js')
const flat = new Uint8Array(64 * 64 * 4).fill(160)
for (const density of [0.65, 1.49, 4.9, 13]) {
  const field = contourField(flat, 64, 64, density)
  assert.ok(field.every((x, i) => x === (i % 4 === 3 ? 255 : 128)))
}
const band = flat.slice()
for (let y = 0; y < 64; y++)
  for (let x = 30; x < 34; x++) band.fill(73, (y * 64 + x) * 4, (y * 64 + x + 1) * 4)
const slopes = contourField(band, 64, 64, 3)
assert.ok(slopes.every((x, i) => i % 4 !== 1 || x === 128))
assert.ok(slopes[29 * 4] < 128 && slopes[34 * 4] > 128)
assert.ok(slopes[32 * 4 + 2] < 128)
assert.deepEqual(contourField(band, 64, 64, 3), slopes)
assert.equal(reliefScale([], [], 440), 2)
assert.equal(reliefScale([20, 33, 95], [0.2, 0.1, 1, 0.4, 0.1, 1], 400), 2)
console.log('Input density, constant image, crease direction and boundary filtering passed')

const { waveFromMatte, findPart } = await import('../src/portraitHair.js')
const curveMask = new Uint8Array(512 * 512)
const ridge = new Uint8Array(100 * 100 * 4).fill(54)
const volume = { grid: new Float32Array(224 * 144 * 6), mask: curveMask }
assert.equal(waveFromMatte(curveMask), 0.28)
function makeOutline(shift) {
  for (let y = 0; y < 512; y++) {
    const x = Math.round(65 + shift * Math.cos(y * 0.089))
    curveMask.fill(0, 512 * y, 512 * (y + 1))
    curveMask.fill(255, 512 * y + x, 512 * y + 512 - x)
  }
}
makeOutline(0)
assert.equal(waveFromMatte(curveMask), 0)
makeOutline(12)
assert.ok(waveFromMatte(curveMask) > 0.96)
for (let row = 1; row < 40; row++) {
  const i = (row * 224 + 9) * 6
  volume.grid.set([19, 87, 84, 0.5, 0.25, 0.8], i)
}
assert.equal(findPart(volume, ridge, 100, 100), 0)
ridge.fill(161, 4 * 2550, 4 * 2551)
assert.equal(findPart(volume, ridge, 100, 100), 19)
for (const g of [wisps.g, lash]) {
  const { position, sweep } = g.attributes
  assert.equal(sweep.count, position.count)
  for (let i = 0; i < position.count; i += 2) {
    assert.ok(sweep.getW(i) < 0)
    assert.equal(sweep.getW(i), -sweep.getW(i + 1))
    assert.ok(Math.hypot(sweep.getX(i), sweep.getY(i), sweep.getZ(i)) > 0.49)
    for (let j = 0; j < 3; j++)
      assert.equal(position.array[3 * i + j], position.array[3 * (i + 1) + j])
  }
}
console.log('Mask shape, estimated part and projected wisp and lash radii passed')

// Equal physical openings on wide and tall frames must give the same
// bounded rig correction. A missed landmark preserves the classifier gain.
function drivingFrame(aspect, aperture, yaw = 0) {
  const pts = []
  for (const [i, j, distance, vertical] of [
    [33, 263, 1, false],
    [13, 14, aperture, true],
    [61, 291, 0.72, false],
    [386, 374, 0.022, true],
    [159, 145, 0.093, true],
  ]) {
    pts[i] = { x: 0.27, y: 0.34 }
    pts[j] = {
      x: 0.27 + (vertical ? 0 : (distance * 0.25) / aspect),
      y: 0.34 + (vertical ? distance * 0.25 : 0),
    }
  }
  return retarget(
    {
      faceLandmarks: [pts],
      faceBlendshapes: [
        {
          categories: [
            { categoryName: 'eyeBlinkLeft', score: 0.6 },
            { categoryName: 'jawOpen', score: 0.2 },
            { categoryName: 'mouthSmileRight', score: 0.75 },
          ],
        },
      ],
      facialTransformationMatrixes: [{ data: new Matrix4().makeRotationY(yaw).toArray() }],
    },
    aspect,
  ).pose
}
const landscape = drivingFrame(1.7, 0.15)
const upright = drivingFrame(0.8, 0.15)
for (const key in upright) assert.ok(Math.abs(upright[key] - landscape[key]) < 1e-6)
// The classifier supplies .186. This opening requires the full .29 jaw correction.
assert.ok(Math.abs(upright.jaw_drop - (0.93 * 0.2 + 0.29)) < 1e-6)
assert.ok(upright.eyes_closed_l > 0.98 && upright.eyes_closed_r === 0)
for (const pose of [drivingFrame(1, 0), drivingFrame(1, NaN), drivingFrame(1, 0.3, 0.9)])
  assert.equal(pose.jaw_drop, 0.93 * 0.2)
console.log('Measured lip opening, aspect ratio, wink and invalid capture fallback passed')

function landmarkTest(width, lift, aperture, yaw = 0) {
  const faceLandmarks = [[]]
  for (const [id, x, y] of [
    [33, -0.5, 0],
    [263, 0.5, 0],
    [159, -0.3, -aperture],
    [145, -0.3, 0],
    [386, 0.3, -aperture],
    [374, 0.3, 0],
    [105, -0.3, -0.34],
    [334, 0.3, -0.34],
    [13, 0, 0.64],
    [14, 0, 0.66],
    [61, -width / 2, 0.65 - lift],
    [291, width / 2, 0.65 - lift],
  ])
    faceLandmarks[0][id] = { x: 0.5 + x * 0.24, y: 0.4 + y * 0.24 }
  return retarget({
    faceLandmarks,
    faceBlendshapes: [
      {
        categories: [
          { categoryName: 'eyeBlinkLeft', score: 0.16 },
          { categoryName: 'eyeBlinkRight', score: 0.16 },
          { categoryName: 'mouthPucker', score: 1 },
        ],
      },
    ],
    facialTransformationMatrixes: [{ data: new Matrix4().makeRotationY(yaw).toArray() }],
  })
}
const small = landmarkTest(0.44, 0, 0.09)
const wide = landmarkTest(0.76, 0.08, 0.12)
const low = landmarkTest(0.63, -0.04, 0.07)
const sideView = landmarkTest(0.44, 0, 0.09, 0.96)
assert.ok(small.pose.lip_tightener_r > 0.58 && wide.pose.lip_tightener_r === 0)
assert.ok(wide.pose.cheek_raiser_l > small.pose.cheek_raiser_l)
assert.ok(wide.pose.upper_lid_raiser_r > small.pose.upper_lid_raiser_r)
assert.ok(low.pose.lip_corner_depressor_r > wide.pose.lip_corner_depressor_r)
assert.equal(sideView.pose.upper_lid_raiser_l, 0)
for (const point of buildTrack(
  [
    small,
    wide,
    low,
    sideView,
    retarget({
      faceBlendshapes: [{ categories: [{ categoryName: 'jawOpen', score: 0.4 }] }],
      facialTransformationMatrixes: [{ data: new Matrix4().identity().toArray() }],
    }),
  ],
  0.8,
).samples) {
  assert.ok(Object.values(point.pose).every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
}
console.log('Video aperture, frown, oblique view and missing landmark blend passed')

const { lowerArchInset } = await import('../src/lips.js')
const shallow = rest.slice()
shallow[14265 * 3 + 2] = 108
shallow[13425 * 3 + 2] = 106
shallow[4531 * 3 + 2] = 107
shallow[12266 * 3 + 2] = 109
const inset = lowerArchInset(shallow)
assert.ok(Math.abs(inset - 3.1) < 0.001)
const guarded = await createHead('nova', {
  rest: shallow,
  source: new Float32Array(rest.length),
  eyeCenter: [32, 1],
  projection: oralUV,
})
for (const weight of [0, 0.3, 0, 0.5, 0]) {
  guarded.animate({}, { jaw_drop: weight }, 7)
  portrait.animate({}, { jaw_drop: weight }, 7)
  for (const i of [13235, 13236, 14145, 14675, 14676, 15609]) {
    const offset =
      guarded.skin.attributes.position.getZ(i) - portrait.skin.attributes.position.getZ(i)
    assert.ok(Math.abs(offset + (i >= 13236 && i <= 14675 ? inset : 0)) < 0.0001)
  }
}
console.log('Lower gum clearance, rigid arch translation and reset passed')

// A 1 px/mm frontal strip with a measured crease above the prior. A flat
// input, a dropped projection and a degenerate face must stay well-defined.
import { forehead } from '../src/profile.js'
import { foldTile } from '../src/folds.js'
{
  const image = { width: 160, height: 192 },
    contours = new Uint8Array(160 * 192 * 4).fill(128)
  const xyz = [-50, 23, 87, 50, 23, 87, 50, 73, 83, -50, 73, 83]
  const projection = []
  for (let i = 0; i < xyz.length; i += 3)
    projection.push((80.5 + xyz[i]) / 160, (110.5 + xyz[i + 1]) / 192, 1, 0, 0, 0)
  const mesh = { attributes: { canonical: { array: xyz } }, index: { array: [0, 1, 2, 0, 2, 3] } }
  const input = { projection, image, contours }
  const inspect = () => forehead(input, mesh)(() => 45)
  assert.equal(inspect().confidence, 0)
  for (let x = 0; x < 160; x++) contours[(157 * 160 + x) * 4 + 2] = 93
  const tracked = inspect()
  assert.ok(tracked.confidence > 0.96)
  assert.ok(Math.abs(tracked.profile(0) - 47) < 0.2)
  const tile = foldTile(input, mesh)
  assert.deepEqual(tile, foldTile(input, mesh))
  assert.equal(tile.rgba.length, tile.w * tile.h * 4)
  assert.ok(tile.rgba.some((x, i) => i % 4 === 2 && x > 80))
  // Each brow has a shallow fold below the tracked forehead lines.
  const trough = (x) => {
    const depths = []
    for (let j = 23 * 4; j < 30 * 4; j++) {
      const i = (110 * 4 + j) * tile.w + (80 + x) * 4
      depths.push(tile.rgba[4 * i + 2])
    }
    return depths
  }
  const left = trough(-28)
  const right = trough(28)
  for (const values of [left, right]) {
    assert.ok(Math.max(...values) > 42)
    assert.ok(Math.min(...values) < 5)
  }
  assert.notDeepEqual(left, right)
  for (let i = 0; i < tile.w * tile.h; i++)
    if (i < tile.w || i >= tile.w * (tile.h - 1) || i % tile.w === 0 || i % tile.w === tile.w - 1)
      assert.deepEqual([...tile.rgba.slice(4 * i, 4 * i + 4)], [128, 128, 0, 255])
  // Compare the paired frown creases without sampling the forehead
  // lines themselves. A lifted source has less room for extra shadow.
  const crease = (photo) => {
    const { rgba, w } = foldTile(photo, mesh)
    let peak = 0
    for (let j = 10 * 4; j < 23 * 4; j++)
      for (let i = -8 * 4; i < 8 * 4; i++) {
        const value = rgba[4 * ((110 * 4 + j) * w + 80 * 4 + i) + 2]
        assert.ok(Number.isFinite(value))
        peak = Math.max(value, peak)
      }
    return peak
  }
  const smooth = crease(input)
  for (let x = 0; x < 160; x++)
    for (const y of [32, 38]) {
      const row = Math.round(110 + y - 0.004 * (x - 80) ** 2)
      contours[(row * 160 + x) * 4 + 2] = 93
    }
  const lined = crease(input)
  assert.equal(lined, crease({ ...input, browLift: 0 }))
  const lifted = crease({ ...input, browLift: 6 })
  assert.ok(
    smooth > 0 && smooth < lifted && lifted < lined,
    JSON.stringify({ smooth, lifted, lined }),
  )
  console.log('Brow relief tracks source detail and reduces depth for an existing lift', {
    smooth,
    lifted,
    lined,
  })
  projection.fill(0)
  assert.equal(inspect().confidence, 0)
  xyz.fill(0)
  assert.equal(inspect().confidence, 0)
  console.log(
    'Dynamic folds, photo tracking, missing observations and flat chart boundaries passed',
  )
}
{
  const { crownField, parting, weave } = await import('../src/crown.js')
  const t = 0.56,
    points = []
  const radius = 98
  for (let a = -157; a <= 157; a += 4) {
    for (let z = -100; z < 64; z += 5) {
      const x = radius * Math.sin(a / 90),
        y = radius * Math.cos(a / 90)
      points.push([x, 15 + y * Math.cos(t) - z * Math.sin(t), z * Math.cos(t) + y * Math.sin(t)])
    }
  }
  const surface = {
    count: points.length,
    getX: (k) => points[k][0],
    getY: (k) => points[k][1],
    getZ: (k) => points[k][2],
  }
  const at = crownField(surface)
  for (const a of [-106.7, 0, 38.1, 111])
    for (const z of [-75, 12.45, 31]) assert.ok(Math.abs(at(a, z) - radius) < 0.01)
  assert.equal(at(180, 0), 0)
  assert.equal(at(0, NaN), 0)
  assert.equal(crownField({ count: 0 })(22, 16), 0)
  const buffers = () => ({ pos: [], sweep: [], shade: [], normals: [], indices: [], ao: [] })
  const empty = buffers()
  parting({ count: 0 }, 10, true, 13, () => 0.4, empty)
  assert.deepEqual(empty, buffers())
  const b = buffers()
  let seed = 77
  parting(
    surface,
    -24,
    true,
    13,
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    b,
  )
  const n = b.pos.length / 3
  assert.ok(n > 30000)
  assert.equal(b.indices.length, (n / 28) * 78)
  assert.ok(b.indices.every((i) => i >= 0 && i < n))
  assert.equal(b.sweep.length, n * 4)
  assert.equal(b.normals.length, n * 3)
  assert.equal(b.shade.length, n * 2)
  assert.equal(b.ao.length, n)
  for (const a of Object.values(b)) assert.ok(a.every(Number.isFinite))
  // Every start and finish is embedded in the shell. Test the full
  // tilted coordinate system and that the smoothing pins the ends.
  for (let i = 0; i < n; i += 28)
    for (const k of [i * 3, (i + 26) * 3]) {
      const r = Math.hypot(b.pos[k], (b.pos[k + 1] - 15) * Math.cos(t) + b.pos[k + 2] * Math.sin(t))
      assert.ok(r > radius - 2.2 && r < radius - 1.4)
    }
  for (const split of [0, 3, 5, 20, 41, 42]) {
    const a = Array.from({ length: 42 * 78 }, (_, i) => i)
    weave(a, split * 78, 78)
    assert.equal(new Set(a).size, 42 * 78)
    assert.equal(a.filter((v, i) => v % 78 !== i % 78).length, 0)
    for (const end of [1, 7, 14, 42]) {
      assert.equal(
        a.slice(0, end * 78).filter((v) => v < split * 78).length,
        78 * Math.round((end * split) / 42),
      )
    }
  }
  console.log('Curved crown, pinned tips, missing guides and balanced strand preview passed')
}
{
  const { insideFirst } = await import('../src/portraitHair.js')
  const grid = new Float32Array(12 * 6)
  for (let i = 0; i < 12; i++) grid[6 * i + 2] = [16, -25, -25][i >> 2]
  const index = [1, 0, 2, 0, 1, 2, 0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 8, 9, 10, 10, 9, 11]
  const initial = index.slice()
  insideFirst(index, 6, grid)
  assert.deepEqual(index, [...initial.slice(0, 6), ...initial.slice(12), ...initial.slice(6, 12)])
  insideFirst(index, 6, grid)
  assert.deepEqual(index, [...initial.slice(0, 6), ...initial.slice(12), ...initial.slice(6, 12)])
}

// Calibration affects the posed, fitted photo only. Check restoration at
// the source pose and preserve the globe and teeth under brow correction.
{
  const { neutralBrow, smileWidth } = await import('../src/calibration.js')
  const rest = new Float32Array(meta.count * 3)
  const source = rest.slice()
  const put = (id, x, y, z) => rest.set([x, y, z], id * 3)
  for (const offset of [0, 6128]) {
    const sign = offset ? -1 : 1
    put(6127 + offset, 47 * sign, 1, 92)
    put(6118 + offset, 29 * sign, 6, 92)
    put(959 + offset, 34 * sign, 34, 92)
    put(968 + offset, 27 * sign, 32, 95)
    put(4565 + offset, 22 * sign, -73, 96)
  }
  put(12466, 24, 23, 83)
  assert.equal(neutralBrow(rest, source), 0)
  for (const i of [959, 968]) source[i * 3 + 1] = 7
  const old = rest.slice(),
    delta = source.slice()
  assert.ok(neutralBrow(rest, source) > 4)
  assert.ok(rest[959 * 3 + 1] < old[959 * 3 + 1] - 3.5)
  assert.equal(rest[(6128 + 959) * 3 + 1], 34)
  assert.equal(rest[12466 * 3 + 1], 23)
  for (let i = 0; i < rest.length; i++)
    assert.ok(Math.abs(old[i] + delta[i] - rest[i] - source[i]) < 1e-5)
  const p = Object.freeze({ lip_corner_puller_l: 1, lip_corner_puller_r: 0, dimpler_l: 0.55 })
  const changed = smileWidth(p, rest, 1)
  assert.equal(changed.dimpler_l, 1)
  assert.equal(changed.dimpler_r, undefined)
  assert.equal(smileWidth(p, rest, 0), p)
}
{
  const { fitBite } = await import('../src/lips.js')
  const rest = new Float32Array(meta.count * 3)
  const enamel = new Uint8Array(meta.count)
  const triangle = [16297, 16464, 16465]
  rest.set([0, -80, 105], 12275 * 3)
  for (const i of triangle) {
    rest.set([i % 2, -75, 104], 3 * i)
    enamel[i] = 1
  }
  const fit = fitBite(rest, enamel, triangle)
  const a = rest.slice(),
    b = rest.slice()
  fit(a, 1, 1)
  // Keep the measured source fit, including its original depth.
  fit(b, 1, 0, 0)
  assert.ok(a[3 * 16297 + 1] < -80)
  assert.equal(b[3 * 16297 + 1], -75)
  assert.ok(a[3 * 16297 + 2] < 99.4)
  assert.ok(Math.abs(b[3 * 16297 + 2] - 99.3) < 1e-4)
  assert.ok(a[3 * 16297 + 2] < b[3 * 16297 + 2])
  const untouched = rest.slice()
  fit(untouched, 0, 1, 0)
  assert.deepEqual(untouched, rest)
  const half = rest.slice()
  fit(half, 1, 0.5, 0.5)
  for (const j of [3 * 16297 + 1, 3 * 16297 + 2]) {
    assert.ok(Math.abs(half[j] - (a[j] + b[j]) * 0.5) < 1e-4)
  }
  assert.equal(a[3 * 12275 + 2], 105)
  assert.equal(a[3 * 17049 + 2], 0)
  assert.equal(rest[3 * 16297 + 2], 104)
}
{
  const { lipSupport } = await import('../src/lips.js')
  // The top lip and lower rim can occupy almost the same position.
  // Influence must follow the connected surface and stop after four rings.
  const fit = lipSupport([10706, 1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 12275, 11, 12])
  const posed = new Float32Array(meta.count * 3)
  posed[12275 * 3 + 1] = 7
  const w = { lower_lip_depressor_l: 0.4, lower_lip_depressor_r: 0.4 }
  const pass = (weight) => {
    const copy = posed.slice()
    fit(copy, w, weight)
    return copy
  }
  assert.deepEqual(pass(0), posed)
  const a = pass(1)
  assert.ok(a.every(Number.isFinite))
  assert.deepEqual(pass(1), a)
  assert.equal(a[3 * 12275 + 1], 7)
  assert.ok(a[3 * 10706 + 1] > a[3 * 1 + 1] && a[3 * 1 + 1] > 0)
  assert.equal(a[3 * 10706 + 1], a[3 * 4578 + 1])
  assert.equal(pass(0.5)[3 * 4 + 2], 0.5 * a[3 * 4 + 2])
  assert.ok(a[3 * 4 + 2] > a[3 * 1 + 2])
  assert.ok(a[3 * 8 + 2] > 0)
  assert.deepEqual(a.slice(3 * 9, 3 * 13), posed.slice(3 * 9, 3 * 13))
  for (const gap of [0, 32]) {
    posed[12275 * 3 + 1] = gap
    assert.deepEqual(pass(1), posed)
  }
}
{
  const { detectTongue } = await import('../src/retarget.js')
  const points = []
  for (const [i, x, y] of [
    [33, 30, 70],
    [263, 170, 70],
    [61, 57, 118],
    [291, 143, 118],
    [13, 100, 102],
    [14, 100, 130],
    [17, 100, 150],
  ])
    points[i] = { x: x / 200, y: y / 200 }
  const canvas = { width: 200, height: 200 }
  function input(center, color) {
    return {
      canvas,
      getImageData(x, y, w, h) {
        const data = new Uint8Array(w * h * 4)
        for (let i = 0; i < w * h; i++)
          if (Math.abs(x + (i % w) - center) < 13) data.set(color, i * 4)
        return { data }
      },
    }
  }
  const pink = [188, 110, 107, 255]
  for (const ctx of [undefined, input(100, [175, 161, 148, 255]), input(100, [51, 16, 10, 255])])
    assert.equal(detectTongue(ctx, points, 0).amount, 0)
  assert.equal(detectTongue(input(100, pink), points, 0.72).amount, 0)
  const left = detectTongue(input(80, pink), points, 0)
  assert.ok(left.amount > 0.9 && left.side < -0.15)
  assert.ok(detectTongue(input(120, pink), points, 0).side > 0.15)
  const closed = [...points]
  closed[14] = closed[13]
  assert.equal(detectTongue(input(100, pink), closed, 0).amount, 0)
}
console.log('Brow restoration, smile width, incisor fit and tongue direction passed')
{
  const { studySetup } = await import('../src/studies.js')
  for (const layers of [false, true]) {
    const { settings, view } = studySetup(layers)
    assert.equal(settings.room, layers ? 'Window' : 'Desk')
    for (const property of ['actor', 'style', 'hairOn', 'skin', 'width', 'capture'])
      assert.ok(!(property in settings))
    assert.ok(view.zoom > 0 && view.zoom < 2)
    const s = { actor: 'photo', line: 'An animated portrait', ...settings }
    const seen = new Set()
    const sequence = Array.from({ length: 240 }, (_, i) => evaluate(s, i / 24, layers))
    for (let i = sequence.length - 1; i >= 0; i--) {
      const [weights, pose, layer] = sequence[i]
      assert.deepEqual(sequence[i], evaluate(s, i / 24, layers))
      assert.ok(Object.values(weights).every((x) => Number.isFinite(x) && x >= 0 && x <= 1))
      assert.ok(Object.values(pose).every(Number.isFinite))
      seen.add(layer)
    }
    assert.equal(seen.size, layers ? 8 : 1)
    assert.ok(seen.has(7))
    if (layers) {
      assert.equal(sequence[152][1].orbit, sequence[239][1].orbit)
      const { duration } = await import('../src/motion.js')
      assert.equal(duration(s, true), 9.5)
      assert.equal(duration(s), 10)
      const reveal = Array.from({ length: 285 }, (_, i) => evaluate(s, i / 30, true))
      for (let i = 284; i >= 0; i--) {
        const [, camera] = reveal[i]
        assert.deepEqual(reveal[i], evaluate(s, i / 30, true))
        if (i >= 197) assert.equal(camera.orbit, reveal[284][1].orbit)
        if (i) assert.ok(camera.build >= reveal[i - 1][1].build)
      }
      assert.equal(reveal[121][1].build, 4)
      assert.equal(reveal[211][1].build, 7)
      // Two different material wipes, followed by beard, scalp, gaze.
      assert.ok(reveal[67][1].gridCut < 0 && reveal[70][1].gridCut > 0)
      assert.ok(reveal[92][1].skinCut > 0 && reveal[96][1].skinCut < 0)
      assert.equal(reveal[147][1].build, 5)
      // The slower scalp fade overlaps the last few beard frames.
      const scalp = (i) => reveal[i][1].scalpBuild
      assert.equal(scalp(143), 4)
      for (let i = 144; i <= 160; i++) assert.ok(scalp(i) > scalp(i - 1))
      assert.ok(scalp(147) > 4.1 && scalp(147) < 4.15)
      assert.ok(scalp(152) > 4.5 && scalp(152) < 4.6)
      assert.equal(scalp(160), 5)
      assert.equal(scalp(161), 5)
      assert.equal(reveal[213][1].focus < 0.25, true)
      assert.ok(reveal[214][1].focus > 0.72 && reveal[215][1].focus === 1)
      assert.equal(evaluate(s, 3, false)[1].skinCut, undefined)

      assert.ok(reveal[250][0].eyes_closed_l > 0.95)
      assert.ok(reveal[258][0].eyes_closed_l < 0.16)
      const closing = (i) => reveal[i][0].eyes_closed_l
      for (let i = 246; i <= 249; i++) assert.ok(closing(i) > closing(i - 1))
      for (let i = 250; i <= 257; i++) assert.ok(closing(i) < closing(i - 1))
      assert.ok(closing(253) > 0.49 && closing(253) < 0.61)
      const [disabled] = evaluate({ ...s, blink: false }, 250 / 30, true)
      assert.ok(disabled.eyes_closed_l < 0.12)
    } else assert.ok(sequence[0][1].orbit - sequence[88][1].orbit > 35)
  }
}
console.log(
  'Desk and window studies passed all 480 frames and the 285-frame reveal in both seek directions',
)
{
  const { takeSetup } = await import('../src/studies.js')
  const { duration } = await import('../src/motion.js')
  const s = {
    actor: 'photo',
    hairOn: true,
    flowing: true,
    style: 'Match photo',
    ...takeSetup().settings,
  }
  assert.equal(duration(s) * 24, 656)
  assert.equal(duration(s, true), 10)
  const frames = Array.from({ length: 657 }, (_, i) => evaluate(s, i / 24))
  let delta = 0
  for (let i = 656; i >= 0; i--) {
    const [weights, m, layer] = frames[i]
    assert.deepEqual(frames[i], evaluate(s, i / 24))
    assert.equal(layer, 7)
    assert.ok(Object.keys(weights).every((k) => k in meta.channels))
    assert.ok(Object.values(weights).every((x) => Number.isFinite(x) && x >= 0 && x <= 1))
    assert.ok(Object.values(m).every(Number.isFinite))
    assert.ok(m.dolly > 0.6 && m.dolly < 1.2)
    if (i > 0) delta = Math.max(delta, Math.abs(m.orbit - frames[i - 1][1].orbit))
  }
  assert.ok(delta < 7)
  assert.ok(Math.abs(frames[0][1].orbit - frames[168][1].orbit) < 0.15)
  assert.ok(frames[168][1].orbit - frames[204][1].orbit > 40)
  // Studio holds the lateral glance before returning across center.
  // Check both the direction and the travel between successive poses.
  for (const [, m] of frames) assert.ok(Math.abs(m.x) < 0.64)
  for (let i = 1; i < frames.length; ++i)
    assert.ok(Math.abs(frames[i][1].x - frames[i - 1][1].x) < 0.18)
  for (let i = 48; i <= 54; ++i) assert.ok(frames[i][1].x < -0.48)
  assert.ok(frames[58][1].x - frames[54][1].x > 0.2)
  assert.ok(frames[204][1].x > 0.17)
  const halfway = evaluate(s, 53.5 / 24)
  assert.ok(halfway[1].x > frames[53][1].x && halfway[1].x < frames[54][1].x)
  evaluate(s, 204 / 24)
  assert.deepEqual(evaluate(s, 53.5 / 24), halfway)
  assert.ok(frames[96][0].lip_corner_puller_l > 0.82)
  assert.ok(frames[330][0].jaw_drop > 0.85)
  // During speech the lip and jaw controls must remain independent
  // of the user's added jaw rotation and individual expression channels.
  const speech = frames[563][0]
  assert.ok(speech.lower_lip_depressor_l > 0.2 && speech.jaw_drop < 0.17)
  assert.equal(speech.lower_lip_depressor_l, speech.lower_lip_depressor_r)
  assert.ok(frames[602][0].upper_lip_raiser_l > frames[602][0].lower_lip_depressor_l)
  const [manual] = evaluate({ ...s, jaw: 20, channels: { upper_lip_raiser_l: 15 } }, 563 / 24)
  assert.ok(Math.abs(manual.jaw_drop - speech.jaw_drop - 0.12) < 1e-6)
  assert.ok(Math.abs(manual.upper_lip_raiser_l - speech.upper_lip_raiser_l - 0.15) < 1e-6)
  assert.equal(manual.upper_lip_raiser_r, speech.upper_lip_raiser_r)
  assert.equal(manual.lower_lip_depressor_l, speech.lower_lip_depressor_l)
  // Preserve the subframe delay before the first complete closure.
  assert.ok(frames[165][0].eyes_closed_l < 0.3)
  assert.ok(frames[166][0].eyes_closed_l > 0.88 && frames[166][0].eyes_closed_l < 0.93)
  assert.equal(evaluate(s, 166.5 / 24)[0].eyes_closed_l, 1)
  assert.equal(frames[167][0].eyes_closed_l, 1)
  assert.ok(frames[168][0].eyes_closed_l < 0.94)
  // The actor closes both eyes, then holds only the left one closed.
  const { lidCompression } = await import('../src/lashes.js')
  assert.ok(frames[361][0].eyes_closed_r > 0.85)
  const wink = frames[370][0]
  assert.equal(wink.eyes_closed_l, 1)
  assert.ok(wink.eyes_closed_r < 0.25)
  assert.ok(lidCompression(wink, '_l', 1) > 0.96)
  assert.equal(lidCompression(wink, '_r', 1), 0)
  assert.equal(lidCompression(wink, '_l', 0), 0)
  assert.ok(wink.lip_corner_puller_l > wink.lip_corner_puller_r)
  const [off] = evaluate({ ...s, blink: false }, 370 / 24)
  assert.equal(off.eyes_closed_l, undefined)
  assert.equal(off.eyes_closed_r, undefined)
  assert.equal(off.lip_corner_puller_l, wink.lip_corner_puller_l)
  const [extra] = evaluate({ ...s, channels: { eyes_closed_r: 50 } }, 370 / 24)
  assert.equal(extra.eyes_closed_l, 1)
  assert.equal(extra.eyes_closed_r, wink.eyes_closed_r + 0.5)
  assert.equal(frames[381][0].eyes_closed_l, undefined)
  assert.ok(frames[165][1].slowX !== 0)
  const [weight] = evaluate({ ...s, blink: false }, 166 / 24)
  assert.equal(weight.eyes_closed_l, undefined)
  for (const k of ['actor', 'style', 'hairOn', 'skin', 'width', 'capture'])
    assert.ok(!(k in takeSetup().settings))
}
console.log('Studio take passed 656 frames and the end point, including seek order and hair lag')
{
  const { browLight, portraitBrows } = await import('../src/arch.js')
  const { skin, animate } = await createHead('malik')
  animate({}, {}, 7)
  const rest = skin.attributes.rest.array
  const plane = new Uint8Array(4 * 16 * 16).fill(120)
  const projection = new Float32Array(rest.length * 2).fill(0.5)
  assert.ok(browLight(rest, new Float32Array(projection.length), plane, 16, 16).every((x) => x < 0))
  const light = browLight(rest, projection, plane, 16, 16)
  assert.ok(light.some((x) => x === 120))
  assert.equal(portraitBrows(skin, rest, light).index.count, 0)
  const y = rest[959 * 3 + 1] - 3.6
  for (let i = 0; i < light.length; i++)
    if (light[i] > 0 && Math.abs(rest[3 * i + 1] - y) < 3.8) light[i] = 24
  const g = portraitBrows(skin, rest, light)
  assert.ok(g.index.count > 0)
  g.follow()
  const before = g.attributes.position.array.slice()
  animate({}, { inner_brow_raiser_l: 1, outer_brow_raiser_r: 1 }, 7)
  g.follow()
  assert.ok(g.attributes.position.array.every(Number.isFinite))
  assert.notDeepEqual(before, g.attributes.position.array)
  animate({}, {}, 7)
  g.follow()
  assert.deepEqual(before, g.attributes.position.array)
  console.log('Projected brow contrast, GNM attachments and reverse seek passed')
}
{
  const { strandPreview } = await import('../src/strandPreview.js')
  const { BufferGeometry } = await import('three')
  const empty = new BufferGeometry()
  strandPreview(empty, [], [], 3, 0.2, 0.4)
  assert.equal(empty.index.count, 0)
  const sparse = new BufferGeometry()
  strandPreview(sparse, [], [0, 1, 2], 3, 0.2, 0.4)
  assert.deepEqual(Array.from(sparse.index.array), [0, 1, 2])
  for (const h of [0, 0.05, 1]) {
    const g = new BufferGeometry()
    const original = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]
    strandPreview(
      g,
      [0, 0, 0, 0, 0, 0, 1, h, 0, 1, h, 0, 2, 0, 0, 2, 0, 0],
      [...original],
      2,
      1,
      0.1,
    )
    const visible = () =>
      Array.from(g.index.array.slice(g.drawRange.start, g.drawRange.start + g.drawRange.count))
    assert.deepEqual(visible(), original)
    for (let i = 0; i < 3; i++) {
      g.preview(true)
      assert.deepEqual(visible(), h > 0.1 ? original : [0, 1, 4, 1, 5, 4])
      g.preview(false)
      assert.deepEqual(visible(), original)
    }
  }
  // Always keep the dense region, while retaining the shuffled prefix
  // and the original transparent order when the head comes to rest.
  const plume = new BufferGeometry()
  const full = [8, 0, 12, 4].flatMap((i) => [i, i + 1, i + 2, i + 1, i + 3, i + 2])
  const queried = []
  strandPreview(plume, Array(48).fill(0), [...full], 1, 0.25, 0.1, (root, rank) => {
    queried.push([root, rank])
    return root === 12
  })
  assert.deepEqual(queried, [
    [0, 0],
    [12, 1 / 3],
    [4, 2 / 3],
  ])
  plume.preview(true)
  assert.deepEqual(Array.from(plume.index.array.slice(plume.drawRange.start)), [
    ...full.slice(0, 6),
    ...full.slice(12, 18),
  ])
  plume.preview(false)
  assert.equal(plume.drawRange.start, 0)
  assert.equal(plume.drawRange.count, full.length)
  assert.deepEqual(Array.from(plume.index.array.slice(0, full.length)), full)
  plume.dispose()
  console.log('Playback strands retain endpoints and high curvature, then restore full detail')
}
{
  const { browTravel } = await import('../src/calibration.js')
  const rest = new Float32Array(3 * meta.count)
  const weights = { inner_brow_raiser_l: 1, outer_brow_raiser_l: 0.67, outer_brow_raiser_r: 1 }
  const measure = (amount) => {
    const result = {}
    browTravel(rest, weights, amount, (name, value) => (result[name] = value))
    return result
  }
  assert.deepEqual(measure(1), {})
  rest[6127 * 3] = 50
  rest[12255 * 3] = -50
  rest[959 * 3 + 1] = 21
  rest[(959 + 6128) * 3 + 1] = 26
  assert.deepEqual(measure(0), {})
  assert.deepEqual(measure(0.5), { inner_brow_raiser_l: 0.212 })
  rest[(959 + 6128) * 3 + 1] = 23
  assert.ok(measure(1).outer_brow_raiser_r > 0 && measure(1).outer_brow_raiser_r < 0.424)
  assert.equal(measure(1).inner_brow_raiser_l, 0.424)
  assert.equal(weights.inner_brow_raiser_l, 1)
  console.log('Low brow compensation follows the side, channel, and remaining animation weight')
}
{
  const { coilTile } = await import('../src/coil.js')
  const n = 512
  const coarse = Float32Array.from({ length: n * n }, (_, i) => (i % 511) / 510)
  const tile = coilTile(coarse, n)
  assert.equal(tile.length, 2 * n * n)
  assert.deepEqual(tile, coilTile(coarse, n))
  let s = 0,
    sq = 0
  for (let i = 0; i < coarse.length; ++i) {
    assert.equal(tile[i * 2], Math.min(255, Math.round(coarse[i] * 335)))
    const d = tile[i * 2 + 1] - 128
    s += d
    sq += d * d
  }
  assert.ok(Math.abs(s / coarse.length) < 0.75)
  assert.ok(Math.sqrt(sq / coarse.length) > 15)
  console.log('Repeatable short locks retain coarse color and do not brighten distant mip levels')
}

// Upper eyelid contact is unilateral, limited in depth and never applied
// to an open eye. Check the actual triangle plane at a point between nodes.
{
  const { lidMargin, lidContact } = await import('../src/lashes.js')
  const band = lidMargin(meta.count)
  for (const offset of [0, 6128]) {
    assert.equal(band[(1035 + offset) * 2], 1)
    assert.equal(band[(1021 + offset) * 2 + 1], 1)
    assert.equal(band[(1021 + offset) * 2], 0)
    assert.equal(band[(1035 + offset) * 2 + 1], 0)
  }
  const rest = new Float32Array([
    32, 6, 95, -32, 6, 95, 32, 3, 91, 30, -1, 94, 34, -1, 94, 32, 1, 96, -34, -1, 94, -30, -1, 94,
    -32, 1, 96,
  ])
  const correct = lidContact(rest, [0, 1, 2], [3, 4, 5, 6, 7, 8])
  const posed = rest.slice()
  for (const i of [0, 3, 6]) {
    posed[i + 1] = 0
    posed[i + 2] = 94.8
  }
  const open = posed.slice()
  correct(posed, rest, { eyes_closed_r: 0.36 })
  assert.deepEqual(posed, open)
  correct(posed, rest, { eyes_closed_r: 1 })
  assert.ok(Math.abs(posed[5] - 95.76) < 0.001)
  assert.equal(posed[2], open[2])
  assert.equal(posed[8], open[8])
  posed[2] = 89
  correct(posed, rest, { eyes_closed_l: 1 })
  assert.ok(Math.abs(posed[2] - 90.8) < 0.001)
  assert.equal(posed[1], 0)
  assert.deepEqual(posed.slice(9), rest.slice(9))
  const p = await createHead('nova', {
    rest: portrait.skin.attributes.rest.array.slice(),
    projection: new Float32Array(meta.count * 6),
    source: new Float32Array(meta.count * 3),
    calibrate: true,
    eyeCenter: [32, 1],
  })
  const g = lashes(p.skin)
  const pose = { eyes_closed_l: 1, eyes_closed_r: 0.66 }
  p.animate({}, pose, 7)
  g.follow()
  const a = g.attributes.position.array.slice(),
    b = p.skin.attributes.position.array.slice()
  p.animate({}, {}, 7)
  g.follow()
  assert.notDeepEqual(g.attributes.position.array, a)
  p.animate({}, pose, 7)
  g.follow()
  assert.deepEqual(g.attributes.position.array, a)
  assert.deepEqual(p.skin.attributes.position.array, b)
  assert.ok(g.attributes.sweep.array.every(Number.isFinite))
  console.log('Lid margins, unilateral corneal clearance, blink and lash replay passed')
}

{
  const { whiskerPigment, fillPigment } = await import('../src/follicles.js')
  const rest = new Float32Array([10, -88, 111, -6, -71, 112])
  const anchor = new Float32Array([0.5, 0.5, 1, 0, 0, 0, 0.5, 0.5, 1, 0, 0, 0])
  const pixels = new Uint8Array(64 * 64 * 4).fill(67)
  const sample = (span) => whiskerPigment(rest, anchor, 64, 64, pixels, 0.4, 126, span)
  assert.equal(sample(90), null)
  assert.equal(sample(420).field[0], 0)
  // Pale lines count only on the tuft, not inside the lips.
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x += 2) pixels.fill(192, (64 * y + x) * 4, (64 * y + x + 1) * 4)
  const result = sample(420)
  assert.ok(result.field[0] > 0.5 && result.field[0] <= 1)
  assert.equal(result.field[1], 0)
  const field = Float32Array.of(1, 0, 0, 0, 0, 0, 0)
  const known = Float32Array.of(1, 0, 0, 0, 0, 0, 0)
  const out = fillPigment({ field, known }, [0, 1, 2, 2, 1, 3, 4, 5, 6])
  assert.equal(out[0], 1)
  assert.ok(1 > out[1] && out[1] > out[3] && out[3] > 0)
  assert.deepEqual([...out.slice(4)], [0, 0, 0])
  assert.deepEqual([...field], [1, 0, 0, 0, 0, 0, 0])
  console.log(
    'Photo whisker sampling, visible roots, occluded falloff and disconnected surfaces passed',
  )
}
{
  const { BufferGeometry, Float32BufferAttribute } = await import('three')
  const face = new BufferGeometry()
  const corners = [35, -90, 80, 65, -90, 80, 35, -110, 80]
  face.setAttribute('rest', new Float32BufferAttribute(corners, 3))
  face.setAttribute('position', new Float32BufferAttribute(corners, 3))
  face.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  face.setIndex(Array(24).fill([0, 1, 2]).flat())
  for (const compact of [true, false]) {
    const cut = groom(face, true, compact, true, {
      field: Float32Array.of(1, 0, 0),
      known: Float32Array.of(1, 1, 1),
    })
    const { position, tuftPigment } = cut.attributes
    const val = [0, 0, 0]
    let n = 0
    for (let i = 0; i < position.count; i += compact ? 12 : 16) {
      const b = (position.getX(i) - 35) / 30,
        c = (-90 - position.getY(i)) / 20,
        a = 1 - b - c
      val[0] += a
      val[1] += b
      val[2] += c
      n++
      assert.ok(Math.abs(tuftPigment.getX(i) - a) < 1e-5)
    }
    assert.ok(n > 2000)
    for (const v of val) assert.ok(Math.abs(v / n - 1 / 3) < 0.014)
    const prev = position.array.slice()
    face.attributes.position.setZ(0, 87)
    cut.follow()
    // The tilted plane is z = 87 - 7(x-35)/30 + 7(y+90)/20.
    // With no tangential displacement, the polar rotation is the shortest
    // swing from the old normal to the new one. Rotate around the actual
    // follicle, 0.32 mm above the embedded first vertex.
    const { Vector3, Quaternion } = await import('three')
    const spin = new Quaternion().setFromUnitVectors(
      new Vector3(0, 0, 1),
      new Vector3(7 / 30, -7 / 20, 1).normalize(),
    )
    const stride = compact ? 12 : 16
    for (let i = 0; i < position.count; i++) {
      const j = i - (i % stride)
      const root = new Vector3().fromArray(prev, 3 * j)
      root.z = 80
      const expected = new Vector3()
        .fromArray(prev, i * 3)
        .sub(root)
        .applyQuaternion(spin)
        .add(root)
      expected.z += 7 * tuftPigment.getX(j)
      assert.ok(expected.distanceTo(new Vector3().fromBufferAttribute(position, i)) < 0.00002)
    }
    face.attributes.position.setZ(0, 80)
    cut.follow()
    assert.deepEqual(prev, position.array)
    cut.dispose()
  }
  face.dispose()
  console.log(
    'Uniform area distribution and per-root pigment follow the same triangle under deformation',
  )
}

await import('./scalp.mjs')
await import('./dermis.mjs')
await import('./photo_light.mjs')
await import('./look.mjs')

await import('./whiskers.mjs')
await import('./whisker_depth.mjs')
await import('./whisker_turn.mjs')
await import('./mandible_turn.mjs')
await import('./surface_state.mjs')
await import('./corner_motion.mjs')
await import('./silver_outline.mjs')

await import('./gesture.mjs')

const { checkLidDistance } = await import('./lower_lid.mjs')
checkLidDistance(loaded)

await import('./fringe.mjs')
await import('./crop_depth.mjs')

// Keep the lens fixed during the mesh reveal. Only the Studio and Window studies change perspective.
{
  const { portraitLens } = await import('../src/preview.js')
  const { directTake } = await import('../src/take.js')
  const editor = portraitLens(false, false, false, {}, 35)
  assert.equal(editor.fov, 35)
  assert.equal(editor.zoom, 1)
  for (const windowView of [false, true]) {
    const room = windowView ? 29 : 24
    for (const m of [{}, { orbit: 0 }]) {
      assert.deepEqual(portraitLens(true, windowView, false, m, 27), {
        fov: room,
        room,
        zoom: 1,
        rise: 0,
      })
    }
  }
  const reveal = portraitLens(true, true, false, { build: 0 }, 27)
  assert.equal(reveal.room, 29)
  assert.ok(reveal.fov > 29 && reveal.zoom <= 1)
  for (const build of [0.25, 1, 3.5, 6.5, 7])
    assert.deepEqual(portraitLens(true, true, false, { build }, 27), reveal)
  for (let k = 0; k <= 656; k++) {
    const frame = {},
      previous = {}
    directTake(frame, {}, k / 24)
    directTake(previous, {}, k / 24, true)
    for (const key of ['yaw', 'pitch', 'roll']) assert.equal(frame[key], previous[key])
    const lens = portraitLens(true, false, true, frame, 27)
    assert.equal(lens.room, 24)
    assert.ok(lens.fov > 24 && lens.zoom > 0.9)
  }
  console.log('Study framing, room crops and matching current and previous head rotations passed')
}
await import('./raised_lid.mjs')
await import('./crown_lift.mjs')
await import('./crewneck.mjs')
await import('./review_timing.mjs')

// A change to the initial lip pose would move unrelated beard roots.
// Check the first draw, input restoration and the coordinates of each tooth.
{
  const head = await createHead('nova', {
    rest: portrait.skin.attributes.rest.array.slice(),
    projection: new Float32Array(meta.count * 6),
    source: new Float32Array(meta.count * 3),
    calibrate: true,
    eyeCenter: [32, 1],
  })
  const { tooth, crownCoord } = head.mouth.attributes
  const flat = head.skin.attributes.position.array
  const rest = head.skin.attributes.rest.array
  const attach = flat.slice()
  const coords = crownCoord.array.slice()
  let enamel = 0
  for (let i = 0; i < meta.count; i++) {
    if (!tooth.getX(i)) continue
    assert.ok(Math.abs(crownCoord.getX(i)) <= 1.00001)
    assert.ok(crownCoord.getY(i) >= 0 && crownCoord.getY(i) < 25)
    enamel++
  }
  assert.ok(enamel > 1000)
  const center = 3 * 12284 + 1
  assert.equal(attach[center], rest[center])
  head.animate({}, {}, 7)
  const relaxed = flat.slice()
  assert.ok(relaxed[center] < attach[center] - 0.1)
  head.animate({ source: 100 }, {}, 7)
  assert.equal(flat[center], attach[center])
  head.animate({}, { jaw_drop: 0.24, lower_lip_depressor_l: 0.35 }, 7)
  assert.notEqual(flat[center], relaxed[center])
  head.animate({}, {}, 7)
  assert.deepEqual(flat, relaxed)
  assert.deepEqual(crownCoord.array, coords)
  console.log('Resting attachments, lip volume, fixed enamel coordinates and source pose passed')
}
