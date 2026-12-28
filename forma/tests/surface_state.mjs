// Shared depth and buffer lifetime in software playback.
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as T from 'three'

const root = resolve(process.argv[2] || 'src')
const { skinPass, surfaceCapacity } = await import(pathToFileURL(root + '/surface.js').href)
const { softwarePreview } = await import(pathToFileURL(root + '/preview.js').href)
const { material, backdrop } = await import(pathToFileURL(root + '/shaders.js').href)
const cleared = []
const limits = [4, 4, 16]
const gl = {
  MAX_DRAW_BUFFERS: 0,
  MAX_COLOR_ATTACHMENTS: 1,
  MAX_TEXTURE_IMAGE_UNITS: 2,
  getParameter: (k) => limits[k],
  COLOR: 6,
  clearBufferuiv(target, slot, value) {
    assert.equal(target, gl.COLOR)
    assert.equal(bound.textures.length, 4)
    assert.deepEqual(value, new Uint32Array(4))
    cleared.push(slot)
  },
  FRAMEBUFFER: 7,
  FRAMEBUFFER_COMPLETE: 10,
  checkFramebufferStatus(target) {
    assert.equal(target, 7)
    ++checks
    return fail === checks ? 9 : 10
  },
}
let fail = -1,
  checks = 0
const capacity = surfaceCapacity(gl, false)
assert(capacity >= 864 * 486 && capacity * 72 <= 40 * 1024 * 1024)
const smoothCapacity = surfaceCapacity(gl, true)
assert(smoothCapacity >= 864 * 486 && smoothCapacity * 112 <= 48 * 1024 * 1024)
for (let i = 0; i < 3; i++) {
  limits[i]--
  assert.equal(surfaceCapacity(gl), 0)
  assert.equal(surfaceCapacity(gl, false), 0)
  limits[i]++
}

const mat = material('skin', {})
mat.defines.PORTRAIT = 1
mat.polygonOffset = true
const geo = new T.BoxGeometry()
const skin = new T.Mesh(geo, mat)
skin.renderOrder = 3
const pass = skinPass(mat, false) // Shared depth is the single-sample playback path.
const original = new T.WebGLRenderTarget(2, 2)
const world = new T.Scene(),
  cam = new T.PerspectiveCamera()
const bg = backdrop({ roomOn: { value: false } })
const preview = softwarePreview(bg)
let bound = original,
  input,
  output,
  screen,
  first,
  second,
  failWorld = false
let draws = 0
const renderer = {
  getContext: () => gl,
  getRenderTarget: () => bound,
  setRenderTarget: (target) => {
    bound = target
  },
  domElement: Object.assign(new EventTarget(), { width: 662, height: 406 }),
  autoClearDepth: true,
  render(object, camera) {
    if (object === skin) {
      assert.equal(camera, cam)
      assert.equal(renderer.autoClearDepth, true)
      assert.equal(bound.textures.length, 4)
      assert.equal(bound.texture.format, T.RGBAIntegerFormat)
      assert.equal(skin.geometry, geo)
      assert.deepEqual(cleared.splice(0), [1, 2, 3])
      first = skin.material
      input = bound
    } else if (object === world) {
      assert.equal(camera, cam)
      assert.equal(renderer.autoClearDepth, false)
      assert.equal(bound.depthTexture, input.depthTexture)
      assert.equal(skin.material.depthWrite, false)
      assert.equal(skin.material.depthFunc, T.GreaterDepth)
      assert.equal(skin.material.defines.DEFERRED_SKIN, 1)
      assert.equal(skin.material.fragmentShader, mat.fragmentShader)
      assert.equal(skin.material.uniforms.layer3.value, input.textures[3])
      assert.equal(skin.renderOrder, -5)
      second = skin.material
      screen = skin.geometry
      output = bound
      if (failWorld) throw new Error('world draw interrupted')
    } else {
      assert.equal(bound, original)
      assert.equal(renderer.autoClearDepth, true)
      assert.equal(object.children[0].material.uniforms.frame.value, output.texture)
      draws++
    }
  },
}
function draw() {
  try {
    return pass.render(renderer, cam, skin, (target) =>
      preview(renderer, world, cam, false, target),
    )
  } finally {
    assert.equal(skin.renderOrder, 3)
    assert.equal(skin.geometry, geo)
    assert.equal(skin.material, mat)
    assert.equal(renderer.autoClearDepth, true)
    assert.equal(bound, original)
  }
}
fail = 1
assert.equal(draw(), false)
fail = 3
assert.equal(draw(), false)
assert.equal(draws, 0)
assert.equal(draw(), true)
assert.equal(draw(), true)
assert.equal(checks, 5)
renderer.domElement.width = 663
assert.equal(draw(), true)
assert.equal(input.width, 663)
assert.equal(output.width, 663)
assert.equal(checks, 7)
failWorld = true
assert.throws(draw, /world draw interrupted/)
failWorld = false
assert.equal(draw(), true)
assert.equal(draws, 4)
const resources = new Set([input, output, first, second, screen])
for (const r of resources) r.addEventListener('dispose', () => resources.delete(r))
pass.dispose()
assert.equal(resources.size, 0)
console.log('Software surface budget, shared depth, resize, failure recovery and disposal passed')
