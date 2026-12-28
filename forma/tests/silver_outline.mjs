// A silver beard over a warm neck with a known edge in head coordinates.
// Rotate the camera in the image plane and move the jaw independently.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { silverOutline } = await import(
  pathToFileURL(resolve(process.argv[2] || 'src', 'follicles.js')).href
)
const w = 384,
  h = 384
const cheek = { n: 90, g: 87, c: 0.43 }
function sample({
  depth = 128,
  angle = 0,
  shift = 0,
  crop = h,
  constant = false,
  scale = 138,
  skin = cheek,
  absent = false,
  missing = false,
} = {}) {
  const s = Math.sin(angle),
    c = Math.cos(angle)
  const view = {
    projection: { elements: [c * 0.5, s * 0.5, 0, s * 0.5, -c * 0.5, 0, 0, 0, 0] },
    origin: [0.5, 0.5 - 128 / 200],
  }
  const pixels = new Uint8ClampedArray(w * crop * 4)
  for (let j = 0; j < crop; j++)
    for (let i = 0; i < w; i++) {
      const u = ((i + 0.5) / w - 0.5) * 200,
        v = ((j + 0.5) / h - 0.5) * 200 + 128
      const y = c * v - s * u - shift
      pixels.set(constant || y < depth ? [151, 149, 145, 255] : [89, 45, 32, 255], 4 * (j * w + i))
    }
  const rest = [],
    source = []
  if (!missing)
    for (let x = -50; x <= 50; x += 4) {
      rest.push(x, -128 + 0.008 * x * x, 81)
      source.push(0, -shift, 0)
    }
  // Keep the same pixel projection after cropping.
  view.origin[1] *= h / crop
  view.projection.elements[1] *= h / crop
  view.projection.elements[4] *= h / crop
  return silverOutline(absent ? null : view, rest, source, pixels, w, crop, skin, scale)
}
for (const a of [
  {},
  { depth: 133 },
  { angle: -0.18, depth: 126, shift: 7 },
  { angle: 0.16, shift: -6 },
]) {
  const profile = sample(a)
  assert(profile?.length >= 15)
  for (const { x, depth, confidence } of profile) {
    assert(Math.abs(depth - (a.depth || 128)) < 1.5, 'bad depth at ' + x)
    assert(confidence > 0.9 && confidence <= 1)
  }
}
for (const args of [
  { crop: 184 },
  { crop: 193 },
  { constant: true },
  { absent: true },
  { scale: 36 },
  { skin: { ...cheek, c: 0.01 } },
  { missing: true },
])
  assert.equal(sample(args), null)
console.log(
  'Beard outline projection, image scale, moving chin, weak color and cropped input passed',
)
