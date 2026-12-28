// Check individual guide curves against the fitted scalp of a short cut.
// Each strand has twelve positions, with two ribbon vertices per position.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const moduleAt = (name) =>
  import(pathToFileURL(resolve(process.argv[2] || 'src', name + '.js')).href)
const { decodeHair, portraitHair } = await moduleAt('portraitHair')
const { sourceView, upperScalp } = await moduleAt('hairFit')
const fit = JSON.parse(readFileSync('public/review-assets/demo.forma'))
const [rest, delta, uv] = ['rest', 'source', 'projection'].map(
  (k) => new Float32Array(Uint8Array.from(Buffer.from(fit[k], 'base64')).buffer),
)
const hair = decodeHair(fit.hairMesh)
hair.scalp = rest
hair.view = sourceView(rest, delta, uv)
const skull = upperScalp(rest)
const grid = hair.grid.slice()
const maps = [null],
  parts = {}
portraitHair(hair, maps, {}, (name, g, mat) => (parts[name] = { g, mat }), true)
assert.deepEqual(grid, hair.grid)
assert.ok(parts.matched.mat.uniforms.shortness.value > 0.9)
const atlas = parts.matched.mat.uniforms.matte.value.image.data
assert.equal(atlas.length, hair.mask.length * 2)
let packed = 0
for (let i = 0; i < hair.mask.length; i++) {
  assert.equal(atlas[2 * i], hair.mask[i])
  if (atlas[2 * i + 1] > 0) packed++
}
assert.ok(packed > 1000 && packed < hair.mask.length * 0.5)
console.log(packed + ' shadow texels packed without changing the input mask')
const strands = parts.wisps.g
const positions = strands.attributes.position.array
let heights = [],
  clearance = [],
  lengths = [],
  pitch = []
const frontStart = strands.userData.ringletStart
assert.ok(Number.isInteger(frontStart))
for (let i = 0; i < frontStart * 72; i += 72) {
  const x = positions[i],
    y = positions[i + 1],
    z = positions[i + 2]
  if (Math.abs(x) > 40 || z < 46) continue
  heights.push(y)
  const radius = Math.hypot(x, y - 15, z + 3)
  const base = skull(x, y - 15, z + 3, radius)
  if (base) clearance.push(radius - base)
  let len = 0
  for (let k = i + 6; k < i + 72; k += 6) {
    const dx = positions[k] - positions[k - 6],
      dy = positions[k + 1] - positions[k - 5],
      dz = positions[k + 2] - positions[k - 4]
    const step = Math.hypot(dx, dy, dz)
    len += step
    pitch.push(step)
  }
  lengths.push(len)
}

assert.ok(heights.length > 2200 && heights.length < 3500)
assert.ok(heights.every((y) => y > 80 && y < 112))
// A few hooked curls cross the fringe. Bound their reach separately so
// they cannot hide a general increase in guide length or point spacing.
assert.ok(lengths.every((l) => l > 1 && l < 32))
assert.ok(lengths.filter((l) => l >= 26).length <= 6)
assert.ok(pitch.every((d) => d > 0 && d < 3.5))
assert.ok(pitch.filter((d) => d >= 3.2).length <= 4)
assert.equal(heights.length, clearance.length)
assert.ok(clearance.every((h) => h > -0.5 && h < 5))
assert.ok(clearance.filter((h) => h < 1.5).length / clearance.length > 0.74)
// The compact buffer includes a prefix, additional crown fibers selected
// by root height, and every fitted coil in the contiguous temple and forehead suffix.
// Check each group independently along with coverage and symmetry.
const fullRange = { ...strands.drawRange }
strands.preview(true)
const roots = [],
  tips = []
const index = strands.index.array
const { start, count } = strands.drawRange
for (let k = start; k < start + count; k += 6) {
  const a = index[k],
    b = index[k + 2]
  assert.equal(Math.floor(a / 24), Math.floor(b / 24))
  if (a % 24 === 0) roots.push(a)
  if (b % 24 === 22) tips.push(b - 22)
}
assert.deepEqual(roots, tips)
let split = roots.length - 1
while (split && roots[split - 1] + 24 === roots[split]) split--
assert.ok(split > 0)
const first = roots.indexOf(24 * frontStart)
assert.ok(first > split)
const coils = roots.slice(split, first)
const front = roots.slice(first)
assert.equal(front.at(-1) + 24, positions.length / 3)
assert.ok(front.length > 200 && front.length < 700)
let leftEdge = 0
for (const [i, root] of front.entries()) {
  assert.equal(root, (frontStart + i) * 24)
  const k = 3 * root
  const x = positions[k],
    y = positions[k + 1] - 15,
    z = positions[k + 2] + 3
  if (x < 0) leftEdge++
  const r = Math.hypot(x, y, z)
  const bone = skull(x, y, z, r)
  assert.ok(bone && Math.abs(r - bone) < 1)
  let length = 0
  for (let j = k + 6; j < k + 72; j += 6) {
    const step = Math.hypot(...[0, 1, 2].map((c) => positions[j + c] - positions[j + c - 6]))
    assert.ok(step > 0 && step < 5)
    length += step
  }
  assert.ok(length > 2 && length < 35)
}
assert.ok(leftEdge > front.length * 0.3 && leftEdge < front.length * 0.7)
console.log(front.length + ' fitted forehead ringlets retain both endpoints in playback')
const candidates = coils[0] / 24
const dense = Math.floor(candidates * 0.23)
let capY = -Infinity,
  scalpY = -Infinity
for (let j = 1; j < grid.length; j += 6) capY = Math.max(capY, grid[j])
for (let j = 1; j < rest.length; j += 3) scalpY = Math.max(scalpY, rest[j])
const ratio = Math.min(1, Math.max(0, (capY - scalpY - 18) / 11))
const crop = 1 - ratio * ratio * (3 - 2 * ratio)
const expected = []
const dome = strands.userData.domeSampling === true
const smooth = (value) => {
  const q = Math.max(0, Math.min(1, value))
  return q * q * (3 - 2 * q)
}
let legacy = 0
for (let i = 0; i < candidates; i++) {
  const f = (i - dense) / (candidates - dense)
  const t = Math.min(1, Math.max(0, (positions[i * 72 + 1] - 6) / 67))

  if (i < dense) expected.push(i * 24)
  else {
    const radius = (j) => {
      const k = 72 * i + 6 * j
      return Math.hypot(positions[k], positions[k + 1] - 15, positions[k + 2] + 3)
    }
    const rise = Math.max(...Array.from({ length: 12 }, (_, j) => radius(j))) - radius(0)
    const v = Math.min(1, Math.max(0, (rise - 2.26) / (3.83 - 2.26)))
    const factor = 0.018 + 0.144 * v * v * (3 - 2 * v)
    const band = crop * t * t * (3 - 2 * t)
    const retained = f < factor * band
    if (retained) legacy++
    // The compact lab groom also preserves a subset of the upper coils.
    // Compute its independent membership using the physical root position.
    const upper = smooth((positions[i * 72 + 1] - 55) / 37)
    const rear = 1 - smooth((positions[i * 72 + 2] - 11) / 48)
    if (retained || (dome && f < 0.57 * band * upper * rear)) expected.push(i * 24)
  }
}
assert.deepEqual(roots.slice(0, split), expected)
assert.ok(legacy > 0 && legacy < 0.062 * (candidates - dense))
if (dome) {
  assert.ok(split > dense + legacy + 600 && split < dense + legacy + 1040)
  // Playback keeps the full temple and forehead curl sets in build 2955.
  assert.ok(count / 3 < 90000)
} else assert.equal(split, dense + legacy)
console.log(split - dense + ' extra crown strands retain both endpoints in playback')
assert.equal(coils.at(-1) + 24, 24 * frontStart)
if (dome) assert.ok(coils.length > 3150 && coils.length < 3450)
else assert.ok(coils.length > 400 && coils.length < 1550)
let left = 0, longCoils = 0
for (const [i, root] of coils.entries()) {
  assert.equal(root, coils[0] + i * 24)
  if (positions[3 * root] < 0) left++
  let length = 0
  for (let j = root + 2; j < root + 24; j += 2) {
    const s = 3 * j
    const step = Math.hypot(...[0, 1, 2].map((k) => positions[s + k] - positions[s + k - 6]))
    assert.ok(step > 0 && step < 5)
    length += step
  }
  assert.ok(length > 2 && length < 37)
  if (length >= 35) longCoils++
}
assert.ok(longCoils <= 1)
assert.ok(left > coils.length * 0.3 && left < coils.length * 0.7)
strands.preview(false)
assert.deepEqual(strands.drawRange, fullRange)
console.log(coils.length + ' fitted temple curls retain both endpoints in playback')
for (const part of Object.values(parts)) {
  for (const attr of Object.values(part.g.attributes)) assert.ok(attr.array.every(Number.isFinite))
  part.g.dispose()
  part.mat.dispose()
}
for (const map of maps) map?.dispose()
console.log('Short fringe stays near the fitted scalp with finite and continuous guides')
