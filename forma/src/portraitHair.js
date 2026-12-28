import { liftGuide, orientLocks } from './hairFlow.js'
import { coilTile } from './coil.js'
import { strandPreview } from './strandPreview.js'
import { parting, weave } from './crown.js'
import * as T from 'three'
import {
  clearScalp,
  rollFringe,
  raiseCrown,
  deepenCrop,
  shapeCrop,
  clearFringe,
  upperScalp,
  clipCrown,
  fitOutline,
  fitTemples,
  seatRoots,
  tipShift,
} from './hairFit.js'
import { material } from './shaders.js'

// Sample the irregular heights of tightly curled locks in head
// space. The same displacement carries the shell and the actual roots,
// including across the UV seam and the pole at the top of the head.
function curlRelief(surface, amount, clipped) {
  if (amount < 0.01) return
  const smooth = T.MathUtils.smoothstep
  const noise = (x, y, z) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z)
    const a = smooth(x - i, 0, 1),
      b = smooth(y - j, 0, 1),
      c = smooth(z - k, 0, 1)
    let result = 0
    for (let m = 0; m < 8; m++) {
      let n =
        Math.imul(i + (m & 1), 50129) ^
        Math.imul(j + ((m >> 1) & 1), 169657) ^
        Math.imul(k + (m >> 2), 1299827)
      n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
      n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
      result += (n / 2147483648) * (m & 1 ? a : 1 - a) * (m & 2 ? b : 1 - b) * (m & 4 ? c : 1 - c)
    }
    return result
  }
  for (let i = 0; i < surface.length; i += 6) {
    const x = surface[i],
      y = surface[i + 1] - 15,
      z = surface[i + 2] + 3
    const w = amount * smooth(y, 3, 56) * (1 - 0.76 * clipped)
    if (!w) continue
    const h = noise(x / 6.9, y / 7.5, z / 7.1)
    const turn = noise(x / 3.56, y / 3.97, z / 3.55)
    // Offset the added height of the tallest clumps. The sparse
    // edge above the forehead needs a little more clearance than
    // the nearly solid layer behind it.
    const rim = smooth(z, 27, 66) * (1 - smooth(Math.abs(x), 35, 62))
    // Follow the frontal clump around the curved top of the forehead.
    const cap = smooth(y, 40, 78) * smooth(z, 0, 64)
    const forelock = smooth(z, 42, 72) * (1 - smooth(Math.abs(x + 1.4), 5, 23))
    const lift =
      cap * (0.81 + 1.04 * noise(x / 11, y / 11, z / 9)) +
      forelock * (1.65 + 0.69 * h - 0.21 * turn)
    const d =
      (w * (-0.96 + 2.6 * rim + 1.61 * h + 0.83 * turn + lift)) / Math.max(1, Math.hypot(x, y, z))
    surface[i] += d * x
    surface[i + 1] += d * y
    surface[i + 2] += d * z
  }
}


// Restore the visible mass of a full, tightly curled cut using the
// observed upper contour. The matte includes the loose ends, so leave
// a small, explicit allowance above the solid hair. The displacement
// is evaluated once in the fitted rest frame, before generating strands.
function fitCoiledVolume(surface, view, profile, strength) {
  if (!profile || !view?.move || !(strength > 0.01) || !(view.dy > 0)) return
  const {smoothstep, clamp} = T.MathUtils
  const shell = new Float32Array(512).fill(Infinity)
  for (let k=0; k<surface.length; k+=6) {
    if (surface[k+1]<60) continue
    const [u,v,d] = view.project(surface[k],surface[k+1],surface[k+2])
    if (!(d>0.34 && d<2.5 && Number.isFinite(u+v))) return
    for (let j=Math.round(u)-2; j<=Math.round(u)+2; ++j) {
      if (j>=0 && j<512) shell[j] = Math.min(shell[j],v)
    }
  }
  const offsets = new Float32Array(512)
  for (let k=0; k<512; ++k) {
    let sum=0, weights=0, local=0, support=0
    for(let j=Math.max(0,k-16); j<=Math.min(511,k+16); ++j) {
      const edge=profile[j]
      if (!(edge>2 && edge<300 && Number.isFinite(shell[j]))) continue
      const d=(shell[j]-edge)*view.dy
      const w=(1-((k-j)/17)**2)**2*smoothstep(edge,2,11)
      sum+=w*clamp(d-0.92,0,5.4)
      weights+=w
      const near=w*Math.max(0,1-((k-j)/5.5)**2)**2
      local+=near*clamp(d-0.92,-2.8,7.5)
      support+=near
    }
    // Isolate groups of curls resolved by the matte. A local window
    // restores peaks and valleys the broad fit cannot represent.
    const lift=sum/Math.max(1,weights)
    const group=clamp(local/Math.max(1,support)-lift,-2.7,2.7)
    offsets[k]=strength*0.99*smoothstep(weights,4,11)*
      (lift+1.19*smoothstep(support,1.5,4.2)*group)
  }
  for(let k=0;k<surface.length;k+=6) {
    const x=surface[k],y=surface[k+1],z=surface[k+2]
    if(y<60)continue
    const [u,v,d]=view.project(x,y,z)
    const j=Math.floor(u)
    if(j<0 || j>=511 || !Number.isFinite(shell[j]))continue
    const rise=offsets[j]+(u-j)*(offsets[j+1]-offsets[j])
    const band=1-smoothstep((v-shell[j])*view.dy,4,37)
    const weight=smoothstep(y,62,99)*(1-smoothstep(Math.abs(x),56,84))
    if(rise!==0)view.move(surface,k,0,-rise*band*weight/view.dy,d)
  }
}

const cols = 224,
  rows = 144
export function decodeHair(hair) {
  if (hair == null) return null
  function bytes(str, size) {
    if (typeof str !== 'string' || str.length !== 4 * Math.ceil(size / 3))
      throw new Error('Invalid hair data.')
    const out = Uint8Array.from(atob(str), (c) => c.charCodeAt(0))
    if (out.length !== size) throw new Error('Invalid hair data.')
    return out
  }
  const grid = new Float32Array(bytes(hair.grid, cols * rows * 6 * 4).buffer)
  if (
    typeof hair.long !== 'boolean' ||
    !/^#[a-f0-9]{6}$/i.test(hair.color) ||
    !grid.every(
      (x, i) => Number.isFinite(x) && Math.abs(x) <= (i % 6 < 3 ? 550 : i % 6 === 5 ? 1 : 25),
    )
  )
    throw new Error('Invalid hair volume.')
  return { ...hair, grid, grain: bytes(hair.grain, 64 * 64), mask: bytes(hair.mask, 512 * 512) }
}

// A visible part usually has a thin, lighter strip between darker locks.
// Search a small interval up from the forehead and only trust a continuous,
// two-sided ridge. The stored mask also works for older fitted portraits.
export function findPart({ grid, mask }, pixels, w, h) {
  let best = 6,
    center = 0
  function sample(u, v) {
    if (u < 0 || v < 0 || u >= 1 || v >= 1) return null
    if (mask[Math.floor(v * 512) * 512 + Math.floor(u * 512)] < 150) return null
    const i = 4 * (Math.floor(u * w) + Math.floor(v * h) * w)
    return pixels[i] * 0.3 + pixels[i + 1] * 0.6 + pixels[i + 2] * 0.1
  }
  for (let col = -21; col <= 21; col++) {
    let sum = 0,
      count = 0,
      x = 0
    for (let row = 39; row >= 1 && count < 11; row--) {
      const i = 6 * (row * cols + ((col + cols) % cols))
      if (grid[i + 1] < 51 || grid[i + 2] < 43) continue
      const u = grid[i + 3],
        v = grid[i + 4]
      const mid = sample(u, v),
        left = sample(u - 0.031, v),
        right = sample(u + 0.031, v)
      if (mid == null || left == null || right == null) continue
      const score = mid - (left + right) * 0.5 - 0.15 * Math.abs(left - right)
      sum += Math.min(48, Math.max(-22, score))
      x += grid[i]
      count++
    }
    if (count >= 6 && sum / count > best) {
      center = x / count
      best = sum / count
    }
  }
  return T.MathUtils.clamp(center, -37, 37)
}

// Integrate short fiber coverage in a second channel of the existing
// matte. The chart looks into the forehead at 45 degrees and projects
// each guide radially onto the underlying scalp. Use both index ranges'
// common vertex data so the shadow cannot switch at a preview boundary.
const shortSteps = 11
function fiberDensity(matte, geometry) {
  const stride = 2 * (shortSteps + 1)
  const size = 512
  const { position, sweep } = geometry.attributes
  const density = new Float32Array(size * size)
  const p = new T.Vector3()
  const q = new T.Vector3()
  const point = new T.Vector3()
  for (let root = 0; root < position.count; root += stride) {
    p.fromBufferAttribute(position, root)
    if (p.z < 14 || p.y < 27) continue
    p.y -= 15
    p.z += 3
    for (let j = root + 2; j < root + stride; j += 2) {
      q.fromBufferAttribute(position, j)
      q.y -= 15
      q.z += 3
      const length = p.distanceTo(q)
      const steps = Math.min(64, Math.max(1, Math.ceil(length * 2.6)))
      const width = Math.abs(sweep.getW(j) + sweep.getW(j - 2))
      // Approximate projected area in texels, including partial
      // transmission through each ribbon at its thin edges.
      const area = (width * length * 5.14) / steps
      for (let k = 0; k < steps; k++) {
        point.lerpVectors(p, q, (k + 0.5) / steps).normalize()
        const x = 255.5 + 249 * point.x
        const y = 255.5 + 176 * (point.y - point.z)
        const u = Math.floor(x),
          v = Math.floor(y)
        const idx = v * size + u
        const a = x - u,
          b = y - v
        density[idx] += area * (1 - a) * (1 - b)
        density[idx + 1] += area * a * (1 - b)
        density[idx + size] += area * (1 - a) * b
        density[idx + size + 1] += area * a * b
      }
      p.copy(q)
    }
  }
  const mask = matte.image.data
  const data = new Uint8Array(size * size * 2)
  for (let i = 0; i < density.length; i++) {
    data[i * 2] = mask[i]
    data[i * 2 + 1] = Math.round(255 * (1 - Math.exp(-0.86 * density[i])))
  }
  matte.image.data = data
  matte.format = T.RGFormat
  matte.needsUpdate = true
}

export function portraitHair(
  { grid, color, long, mask, grain, part = 0, view, scalp, field, contour },
  maps,
  shared,
  add,
  compact,
  skin,
) {
  const matte = new T.DataTexture(mask, 512, 512, T.RedFormat)
  matte.magFilter = T.LinearFilter
  matte.minFilter = T.LinearMipmapLinearFilter
  matte.generateMipmaps = true
  matte.needsUpdate = true
  const grainMap = new T.DataTexture(grain, 64, 64, T.RedFormat)
  grainMap.magFilter = T.LinearFilter
  grainMap.minFilter = T.LinearMipmapLinearFilter
  grainMap.generateMipmaps = true
  grainMap.wrapS = grainMap.wrapT = T.MirroredRepeatWrapping
  grainMap.needsUpdate = true
  const curls = long ? grainMap : curlField()
  if (!long) maps.push(curls)
  maps.push(matte, grainMap)
  const g = new T.BufferGeometry()
  const waveAmount = long ? waveFromMatte(mask) : 0
  // A cropped top gives only a lower bound on volume. Keep the
  // additional height of flyaways conservative in this case.
  const clipped = long
    ? 0
    : T.MathUtils.smoothstep(
        mask.subarray(0, 512).reduce((s, x) => s + (x > 127), 0),
        4,
        51,
      )
  // Use the excess of the fitted volume above the scalp to
  // estimate how far short coils can stand out at the crown.
  let crop = 0, coilEvidence = 0
  if (!long && scalp && clipped < 0.5) {
    let top = -Infinity,
      cap = -Infinity
    for (let i = 1; i < scalp.length; i += 3) top = Math.max(top, scalp[i])
    for (let i = 1; i < grid.length; i += 6) cap = Math.max(cap, grid[i])
    crop = 1 - T.MathUtils.smoothstep(cap - top, 18, 29)
    // The volume determines guide lengths. The directional coherence
    // of the photograph determines whether the fibers reflect as coils.
    // Allow a fuller crop without pulling its fitted profile downward.
    if (field && Number.isFinite(field.alignment)) {
      const unaligned = 1 - T.MathUtils.smoothstep(field.alignment, 0.27, 0.44)
      coilEvidence = unaligned * (1 - T.MathUtils.smoothstep(cap - top, 28, 36))
    }
  }
  const ends = long ? tipShift(mask, view) : [0, 0]
  const shortness = T.MathUtils.smoothstep(crop, 0.22, 0.98)
  const combed = shortness * (field?.strength || 0)
  const surface = drape(grid, long, waveAmount, part, ends, shortness)
  const sides = []
  const profile = fitOutline(surface, mask, view, long, shortness, sides)
  const coiled = !long && profile && view?.move && view.dy > 0 &&
    Number.isFinite(view.dy) && Number.isFinite(field?.alignment)
    ? (1 - T.MathUtils.smoothstep(field.alignment, 0.31, 0.47)) *
      (1 - T.MathUtils.smoothstep(crop, 0.29, 0.87)) * (1 - clipped)
    : 0
  seatRoots(surface, mask, long, scalp, view, shortness)
  let skull, seatedHeight, scalpReach
  if (long) {
    // Shoulder length cuts hang closer to the nape than the long
    // lengths which clear the shoulders. Ease the direction of each
    // lock before building the finer strands and the shadow mesh.
    for (let k = 0; k < surface.length; k += 6) {
      const x = surface[k],
        fall = -surface[k + 1],
        z = surface[k + 2]
      const trim = ends[x < 0 ? 0 : 1]
      const rear = 1 - T.MathUtils.smoothstep(surface[k + 5], -0.42, 0.36)
      const amount =
        T.MathUtils.smoothstep(trim, 23, 71) * T.MathUtils.smoothstep(fall, 22, 159) * rear
      const path = Math.atan2(x, -z)
      const curl = Math.sin(13 * path - 0.027 * fall) + 0.48 * Math.sin(29 * path + 0.014 * fall)
      surface[k] += Math.sign(x) * amount * 2.4 * curl
      surface[k + 1] += amount * (2.8 * curl - 7.3 * T.MathUtils.smoothstep(z, -95, -36))
      surface[k + 2] += amount * 2.4 * Math.sin(9 * path + 0.02 * fall)
      surface[k] *= 1 - 0.11 * amount
      surface[k + 2] += amount * (-0.56 * z - 22)
      // Preserve the width of a shoulder-length cut over the collar
      // before touching the garment. Do not gather an uncropped mane.
      const close = T.MathUtils.smoothstep(trim, 23, 69)
      const inside = T.MathUtils.smoothstep(fall, 86, 173)
      const edge = T.MathUtils.smoothstep(Math.abs(x), 65, 108)
      const roll = 0.64 * close * inside * edge
      surface[k] += roll * Math.sign(x) * (6.7 + 2.2 * curl)
      surface[k + 2] += roll * (2.9 * curl + 3.1)
      surface[k + 1] += roll * (4 + 1.4 * curl)
    }
    // Split the meridians above the shoulder. Each guide stays on
    // its own side as the upper locks accelerate away from the neck.
    // Move the rest geometry before drawing flyaways or casting shadows.
    for (let k = 0; k < surface.length; k += 6) {
      const facing = surface[k + 5]
      const x = surface[k]
      const drop = -surface[k + 1]
      const length = 1 - T.MathUtils.smoothstep(ends[x < 0 ? 0 : 1], 21, 67)
      const progress = T.MathUtils.smoothstep(drop, 89, 166)
      const side = 1 - T.MathUtils.smoothstep(Math.abs(facing), 0.042, 0.251)
      const shift = progress * side * length
      if (shift <= 0) continue
      // Bound the depth step over the shoulder even for the coarser
      // grid used while playing. Avoid a flat bridge between both sides.
      const front = T.MathUtils.smoothstep(facing, -0.084, 0.107)
      const distance = surface[k + 2]
      const target = -88 + 144 * front
      const delta = target - distance
      const packet = Math.sin(facing * 39 + 0.014 * drop + Math.sign(x))
      const reach = shift
      surface[k + 2] += reach * (delta + 4.1 * packet)
      surface[k] -= reach * Math.sign(x) * (6.2 + 2.9 * packet)
    }
    softenGuides(surface)
    relaxDome(surface)
    // Base the automatic framing on the fitted surface, before easing
    // out kinks between guides. Manual zoom and source cameras are unchanged.
    let fittedTop = -Infinity
    for (let k = 1; k < surface.length; k += 6) fittedTop = Math.max(fittedTop, surface[k])
    g.userData.fittedTop = fittedTop
    // Relax across meridians as well as along them. Limit the shift
    // on a measured hairline and keep the two banks of the part.
    const source = surface.slice()
    for (let i = 1; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const k = (i * cols + j) * 6
        const x = source[k],
          y = source[k + 1],
          z = source[k + 2]
        const w =
          T.MathUtils.smoothstep(y, 38, 99) * (1 - 0.54 * T.MathUtils.smoothstep(z, 56, 109))
        if (!w) continue
        const sum = [0, 0, 0]
        let mass = 0
        for (let r = Math.max(0, i - 10); r <= Math.min(i + 10, rows - 1); r++)
          for (let s = -11; s <= 11; s++) {
            const q = (r * cols + ((j + s + cols) % cols)) * 6
            const dx = source[q] - x,
              dy = source[q + 1] - y,
              dz = source[q + 2] - z
            const weight = Math.max(0, 1 - (dx * dx + dy * dy + dz * dz) / 1570) ** 2
            mass += weight
            sum[0] += dx * weight
            sum[1] += dy * weight
            sum[2] += dz * weight
          }
        for (let c = 0; c < 3; ++c) surface[k + c] += (0.97 * w * sum[c]) / mass
      }
  } else {
    // Remove radial ridges caused by fitting each meridian independently.
    // Preserve the roots and the texture coordinates inferred from the photo.
    for (let pass = 0; pass < 3; pass++) {
      const input = surface.slice()
      for (let i = 0; i < rows; i++)
        for (let j = 0; j < cols; j++) {
          const k = 6 * (i * cols + j)
          const factor = shortness * T.MathUtils.smoothstep(input[k + 1], 54, 97)
          if (!factor) continue
          const a = 6 * (i * cols + ((j + cols - 1) % cols))
          const b = 6 * (i * cols + ((j + 1) % cols))
          for (let l = 0; l < 3; l++) {
            surface[k + l] += factor * 0.34 * (input[a + l] + input[b + l] - 2 * input[k + l])
          }
        }
    }
    clipCrown(surface, scalp, view, shortness, combed)
    if (scalp && view && combed < 0.9999) {
      skull = upperScalp(scalp)
      shapeCrop(surface, mask, view, scalp, shortness, 1 - combed, skull)
      clearFringe(surface, skull, 1 - combed, mask)
    }
    roundTemples(surface, view, shortness, combed)
    seatedHeight = raiseCrown(surface, view, profile, shortness * (1 - combed))
    curlRelief(surface, shortness * (1 - combed), clipped)
    rollFringe(surface, mask, skull, shortness * (1 - combed) * (1 - clipped))
    scalpReach = clearScalp(surface, skin)
    fitTemples(surface, view, sides, shortness * (1 - combed))
    if (combed) alignCut(surface, view, combed)
    fitCoiledVolume(surface, view, profile, coiled)
  }
  // Evaluate once in the fitted rest frame. The camera needs the
  // finished silhouette before this surface appears in the reveal.
  let apex = -Infinity
  for (let i = 1; i < surface.length; i += 6) apex = Math.max(apex, surface[i])
  // The existing flyaway margin also accommodates the first 3 mm of
  // newly filled crown. Preserve the framing of photos without a lift.
  g.userData.crownHeight =
    g.userData.fittedTop ?? T.MathUtils.clamp(seatedHeight ?? apex, apex - 3, apex)
  const vertices = new T.InterleavedBuffer(surface, 6)
  for (const [key, n, offset] of [
    ['position', 3, 0],
    ['rest', 3, 0],
    ['uv', 2, 3],
    ['facing', 1, 5],
  ])
    g.setAttribute(key, new T.InterleavedBufferAttribute(vertices, n, offset))
  const indices = []
  for (let row = 0; row < rows - 1; row++)
    for (let col = 0; col < cols; col++) {
      const a = row * cols + col,
        b = row * cols + ((col + 1) % cols)
      indices.push(a, a + cols, b, b, a + cols, b + cols)
    }
  const flow = new Float32Array(cols * rows * 2)
  for (let k = 0; k < cols * rows; k++) {
    const t = (2 * Math.PI * (k % cols)) / cols
    flow[2 * k] = Math.sin(t)
    flow[2 * k + 1] = Math.cos(t)
  }
  g.setAttribute('flowUV', new T.BufferAttribute(flow, 2))
  if (long) {
    // Different locks follow different curves around the shoulders. Keep
    // the local tangent of each guide for the anisotropic highlight.
    const along = new T.BufferAttribute(new Float32Array(cols * rows * 3), 3)
    const p = new T.Vector3(),
      q = new T.Vector3()
    for (let k = 0; k < cols * rows; k++) {
      const i = Math.floor(k / cols)
      p.fromBufferAttribute(g.attributes.position, k + cols * Math.min(5, rows - 1 - i))
      q.fromBufferAttribute(g.attributes.position, k - cols * Math.min(5, i))
      p.sub(q).normalize()
      along.setXYZ(k, p.x, p.y, p.z)
    }
    g.userData.measuredLocks = orientLocks(surface, along.array, field, cols, rows)
    g.setAttribute('guide', along)
  } else g.setAttribute('guide', g.attributes.position)
  g.setIndex(indices)
  g.computeVertexNormals()
  // Trim is shared by surface coverage, strand tips and the shadow.
  const trim = {
    value: new T.Vector2(...ends.map((t) => t - 14 * T.MathUtils.smoothstep(t, 21, 68))),
  }
  // Source camera center, in the same millimetres as the rest hair.
  const captureCenter = {
    value: view
      ? new T.Vector3(...view.origin, 1)
          .applyMatrix3(view.projection.clone().invert())
          .multiplyScalar(-100)
      : new T.Vector3(0, 0, -1),
  }
  const mat = material('coiffure', shared, {
    captureCenter,
    map: { value: maps[0] },
    matte: { value: matte },
    grainMap: { value: grainMap },
    curlMap: { value: curls },
    baseHair: { value: new T.Color(color) },
    coilEvidence: { value: coilEvidence },
    silverBank: { value: new T.Vector2(...(contour?.silver || [0,0])) },
    partX: { value: part },
    shortness: { value: shortness },
    combed: { value: combed },
    trim,
    longHair: { value: long },
  })
  mat.transparent = true
  mat.side = long ? T.DoubleSide : T.FrontSide
  add('matched', g, mat)
  const roots = material('fiber', shared, { curlMap: { value: curls }, longHair: { value: long } })
  roots.uniforms.combed = { value: combed }
  roots.defines.ROOT = 1
  roots.transparent = true
  roots.forceSinglePass = true
  roots.depthWrite = false
  const edge = rootStrip(g, mask, long, combed, shortness)
  add('roots', edge, roots).renderOrder = -1
  const strand = material('fiber', shared, {
    map: { value: maps[0] },
    fiberMask: { value: matte },
    captureCenter,
    hairProject: { value: view?.projection || new T.Matrix3() },
    hairOrigin: { value: new T.Vector2(...(view?.origin || [-1, -1])) },
    trim,
    shortness: { value: shortness },
    combed: { value: combed },
    longHair: { value: long },
  })
  if (!long && (coilEvidence > 0.015 || shortness > 0.01) && combed < 0.98) {
    const lightField = coilVolume()
    const turns=bundleTexture(T)
    maps.push(turns)
    mat.uniforms.bundleMap={ value: turns }
    if ((shortness > .61 || coilEvidence > .42) && contour?.streaks && Math.max(contour.streaks[2], contour.streaks[5]) > .08) {
      const bankL = { value: new T.Vector3(...contour.streaks.slice(0, 3)) }
      const bankR = { value: new T.Vector3(...contour.streaks.slice(3)) }
      for (const target of [mat, strand]) {
        target.defines.TUFT_LIGHT = 1
        target.uniforms.tuftCoil = mat.uniforms.coilEvidence
        target.uniforms.tuftMap = mat.uniforms.bundleMap
        target.uniforms.tuftLeft = bankL
        target.uniforms.tuftRight = bankR
      }
    }
    maps.push(lightField)
    mat.defines.CURL_VOLUME = 1
    mat.uniforms.turnsMap = { value: lightField }
  }
  if (coiled > 0.001) {
    mat.defines.OPEN_CURL = 1
    strand.defines.OPEN_CURL = 1
    if (skull) {
      const depth = scalpMap(skull)
      maps.push(depth)
      roots.defines.OPEN_CURL = 1
      roots.uniforms.radii = { value: depth }
    }
    mat.uniforms.hairProject = strand.uniforms.hairProject
    mat.uniforms.hairOrigin = strand.uniforms.hairOrigin
    roots.uniforms.turnGain = mat.uniforms.turnGain = strand.uniforms.turnGain = { value: coiled }
  }
  strand.defines.WISP = 1
  if (!long && combed < 0.9999) strand.defines.SHORT_CURL = 1
  strand.transparent = true
  strand.depthWrite = false
  strand.forceSinglePass = true
  // Preserve the framing fitted to the photo and generate all guides
  // first, then settle the coat and its roots onto the GNM scalp together.
  const settle = shortness * (1 - combed) * (1 - clipped)
  const textureFit = T.MathUtils.smoothstep(coilEvidence, 0.2, 0.85)
  const curlFit = contour && !long && skull && view
    ? Math.max(settle, textureFit * (1 - clipped) * (1 - combed))
    : 0
  const wisps = flyaways(
    g,
    long,
    mask,
    compact,
    edge,
    part,
    clipped,
    crop,
    field,
    view,
    combed,
    skull,
    scalpReach,
    coiled,
    long ? 0 : shortness * (1 - combed),
    !long && skull && (settle > 0.001 || curlFit > 0.001)
      ? (fibers, fiberNormals) => {
          const layers = [g, edge, fibers]
          if (settle > 0.001) packCrop(layers, skull, settle)
          if (curlFit > 0.001) fitContour(layers, skull, contour, mask, view, curlFit, shortness, fiberNormals)
          g.computeVertexNormals()
        }
      : null,
  )
  if (!long && shortness * (1 - combed) > 0.01) fiberDensity(matte, wisps)
  // Settle the deep end only after seeding the root hairs. Preserve
  // the same exposed edge, surface normals, fiber roots and index order.
  if (coiled && skull) {
    const p = edge.attributes.position
    for (let i = 1; i < p.count; i += 2) {
      const lift = T.MathUtils.clamp(p.getY(i - 1) * 0.22, 0, 16)
      p.setY(i, p.getY(i) - 0.7 * coiled * lift)
    }
  }
  add('wisps', wisps, strand).renderOrder = 2
  // Both index ranges refer to the exact same fitted volume. Retain the
  // complete mask, surface normals and lighting when orbiting on a CPU.
  if (long) insideFirst(indices, 0, surface)
  const extent = 512
  let clear
  if (compact && !long) {
    // The fitted volume also spans the face. Reject empty front cells
    // before rasterization, well inside holes of the projected matte.
    // At most 2/255 in the matte plus the maximum fiber noise gives
    // alpha below the 0.025 coverage cutoff before texture filtering.
    // Leave a ten-texel margin for the preview mip levels.
    const size = extent + 1,
      sums = new Uint32Array(size * size)
    for (let y = 0; y < extent; y++) {
      let used = 0
      for (let x = 0; x < extent; x++) {
        if (mask[y * extent + x] > 2) used++
        sums[(y + 1) * size + x + 1] = sums[y * size + x + 1] + used
      }
    }
    clear = (a, b, c, d) => {
      let x0 = extent,
        y0 = extent,
        x1 = 0,
        y1 = 0
      for (const i of [a, b, c, d]) {
        const u = 6 * i
        // The back-of-head branch must have zero coverage even
        // for the most negative variation of the strand field.
        if (surface[u + 5] < 0.8) return false
        const x = extent * surface[u + 3],
          y = extent * surface[u + 4]
        if (x < 0 || y < 0 || x >= extent || y >= extent) return false
        x0 = Math.min(x, x0)
        y0 = Math.min(y, y0)
        x1 = Math.max(x, x1)
        y1 = Math.max(y, y1)
      }
      const guard = 10
      x0 = Math.max(0, Math.floor(x0) - guard)
      y0 = Math.max(0, Math.floor(y0) - guard) * size
      x1 = Math.min(extent, Math.ceil(x1) + guard)
      y1 = Math.min(extent, Math.ceil(y1) + guard) * size
      return sums[y1 + x1] + sums[y0 + x0] === sums[y1 + x0] + sums[y0 + x1]
    }
  }
  if (compact) {
    const full = indices.length
    for (let row = 0; row < rows - 1; row += 2) {
      const stride = cols * Math.min(2, rows - 1 - row)
      for (let col = 0; col < cols; col += 2) {
        const a = row * cols + col,
          b = row * cols + ((col + 2) % cols)
        if (!clear?.(a, b, a + stride, b + stride))
          indices.push(a, a + stride, b, b, a + stride, b + stride)
      }
    }
    if (long) insideFirst(indices, full, surface)
    g.setIndex(indices)
    const fast = indices.length - full
    g.preview = (on) => g.setDrawRange(on ? full : 0, on ? fast : full)
    g.preview(false)
  } else if (long) g.setIndex(indices)
}

// Draw the solid rear of long locks before the cutout facing the
// photograph. A low-coverage fragment writing depth first would otherwise
// block the opaque hair behind it and leave a sliver of background.
// Sort once after sampling the geometry, retaining the same normals,
// guide ids and deterministic sequence of wisps for all cameras.
export function insideFirst(indices, offset, surface) {
  const cells = (indices.length - offset) / 6
  const order = new Uint32Array(cells),
    depth = new Float32Array(cells)
  for (let i = 0; i < cells; i++) {
    const t = offset + 6 * i
    order[i] = i
    depth[i] = surface[indices[t] * 6 + 2] + surface[indices[t + 5] * 6 + 2]
  }
  order.sort((a, b) => depth[a] - depth[b])
  const source = indices.slice(offset)
  for (let i = 0; i < cells; i++)
    for (let j = 0; j < 6; j++) indices[offset + 6 * i + j] = source[6 * order[i] + j]
}

// Short ringlets sprout from the scalp just below the edge of the
// contiguous coat. Grow them over the surface in a local tangent basis.
function frontRinglets(contour, skull, taper, steps, random, buffers) {
  const { pos, sweep, shade, normals, indices, ao } = buffers
  const { smoothstep: smooth, clamp } = T.MathUtils
  const origin = new T.Vector3(0, 15, -3)
  const n = new T.Vector3(),
    p = new T.Vector3(),
    d = new T.Vector3()
  const a = new T.Vector3(),
    b = new T.Vector3()
  const up = new T.Vector3(0, 1, 0),
    across = new T.Vector3(),
    rise = new T.Vector3()
  for (let i = 0; i < contour.count; i += 4) {
    a.fromBufferAttribute(contour, i)
    b.fromBufferAttribute(contour, i + 2)
    const fade = smooth(a.z, 29, 56) * smooth(a.y, 39, 57) * (1 - smooth(Math.abs(a.x), 41, 62))
    const count = Math.floor(Math.min(5, a.distanceTo(b)) * 0.69 * fade * taper + random())
    for (let j = 0; j < count; j++) {
      p.lerpVectors(a, b, (j + random()) / count).sub(origin)
      const edge = p.length()
      n.copy(p).normalize()
      across.crossVectors(up, n).normalize()
      rise.crossVectors(n, across)
      const scalp = skull(p.x, p.y, p.z, edge)
      if (!scalp) continue
      const depth = clamp(edge - scalp, 1.5, 10.7)
      const lock = Math.sin(p.x * 0.77 + p.y * 0.31) + 0.73 * Math.sin(1.76 * p.x)
      // Several fibers share a curl axis, lay and pitch. An occasional
      // strand leaves the bundle and ends in a free hook.
      const packets = 3 + Math.floor(random() * 4)
      const length = depth + 1.38 + random() * 2.07
      const crown = smooth(taper, 0.45, 0.92) * (1 - smooth(Math.abs(p.x + 1.6), 5, 23))
      const inset = 2.29 + 1.22 * lock + random() ** 1.7 * 4.46 + crown * (3.33 + 0.81 * lock)
      const bend = (1.19 + random() * 1.38) * (0.96 + 0.12 * lock)
      const sweepSign = random() > 0.5 ? 1 : -1
      const pitch = 6.72 + 3.17 * random()
      const angle0 = 6.283 * random(),
        bias = 1.94 * lock + (random() - 0.5) * 3.9
      const tone = random()
      for (let f = 0; f < packets; f++) {
        const stray = f === 0
        const phase = angle0 + (random() - 0.5) * (stray ? 2.57 : 0.61)
        const arc = sweepSign * (pitch + (random() - 0.5) * 1.32)
        const drop = inset + (random() - 0.5) * (stray ? 4.72 : 1.87)
        const curl = bend * (0.87 + 0.27 * random())
        // Spread the follicles along the scalp under the same cluster.
        // Return each displaced fiber to its original tip.
        const scatter = Math.sin(4.17 * phase + 1.873 * f + bias * 2.81)
        const spread = taper * (1.22 + 3.45 * scatter + 0.68 * lock)
        const reach = drop + 3.66 * random() + 2.74 - 1.28 * crown
        const lean = bias + (random() - 0.5) * (stray ? 4.3 : 1.64)
        const width = (0.113 + random() * 0.106) * taper
        const pigment = random() * (0.336 + 0.451 * tone + 0.082 * lock)
        const light = 0.25 + random() ** 1.88 * 1.79 + 0.46 * crown
        const offset = (random() - 0.5) * 2.15
        const start = pos.length / 3
        for (let k = 0; k <= steps; k++) {
          const t = k / steps,
            angle = phase + t * arc,
            wave = Math.sin(t * Math.PI)
          // Tip the axis of a short ringlet on a tight cut.
          // The turn runs across the forehead before reaching the cap.
          // Vary the handedness by lock and radius by filament.
          // Keep upright spirals between the more tilted locks. Split
          // a few tips away from their packet without moving either end.
          const leanFactor = 0.5 + 0.5 * Math.sin(13.69 * angle0 + 2.44 * f + 1.76 * scatter)
          const extent = 0.32 + 0.68 * leanFactor
          const tilt = 0.83 * Math.sin(phase * 11.3 + f * 13.51)
          const spin = angle + (sweepSign + tilt) * extent * wave * 1.37 * taper
          const cross = extent * wave * taper * (1.32 * curl + 0.45 * crown)
          const curlBias = 0.39 * Math.sin(angle0 * 4.71) + 0.77 * scatter + 0.74 * tilt
          const u =
            offset + t * lean + curl * (Math.cos(spin) - Math.cos(phase)) + cross * (Math.cos(spin) + curlBias)
          const v =
            t * reach -
            drop -
            spread * (1 - smooth(t, 0, 0.92)) +
            curl * 0.79 * (Math.sin(spin) - Math.sin(phase)) +
            cross * 0.39 * Math.sin(spin + tilt)
          d.copy(p).addScaledVector(across, u).addScaledVector(rise, v)
          const r = d.length(),
            base = skull(d.x, d.y, d.z, r) || scalp
          const h =
            0.46 +
            (length + 0.61 * crown) * smooth(t, 0, 0.96) +
            wave * (0.53 + 0.63 * curl * Math.sin(spin + 0.38 + tilt))
          d.multiplyScalar((base + h) / r).add(origin)
          for (const side of [-1, 1]) {
            pos.push(d.x, d.y, d.z)
            normals.push(n.x, n.y, n.z)
            sweep.push(0, 0, 0, width * side * (0.42 + 0.58 * wave) * (1 - 0.64 * t * t))
            shade.push(pigment, light)
            ao.push(0.41 + 0.56 * smooth(t, 0, 0.61))
          }
          if (k) {
            const end = start + 2 * k
            indices.push(end - 2, end - 1, end, end - 1, end + 1, end)
          }
        }
        // Redistribute the interior nodes by arc length before fitting
        // the coil to the head. Keep roots, tip contact and taper fixed.
        const first = 3 * start
        const total = new Float32Array(steps + 1)
        const nodes = pos.slice(first)
        for (let k = 1; k <= steps; k++) {
          const i = 6 * k
          total[k] =
            total[k - 1] +
            Math.hypot(nodes[i] - nodes[i - 6], nodes[i + 1] - nodes[i - 5], nodes[i + 2] - nodes[i - 4])
        }
        // A short ringlet must turn within the measured depth of its
        // coat. Relax the longest guides back toward their own chord.
        const chord = Math.hypot(
          nodes[6 * steps] - nodes[0],
          nodes[6 * steps + 1] - nodes[1],
          nodes[6 * steps + 2] - nodes[2],
        )
        const rest = Math.max(0, total[steps] - chord)
        const spare = 8 + Math.min(7, 0.56 * depth)
        const ease = rest > spare ? spare / rest : 1
        for (let k = 1, j = 1; k < steps; k++) {
          const t = k / steps
          const dist = t * total[steps]
          while (j < steps && total[j] < dist) j++
          const w = (dist - total[j - 1]) / Math.max(0.00001, total[j] - total[j - 1])
          for (let d = 0; d < 3; d++) {
            const ix = 6 * j + d
            const at = first + 6 * k + d
            const center = nodes[d] * (1 - t) + nodes[6 * steps + d] * t
            const step = nodes[ix - 6] * (1 - w) + nodes[ix] * w
            pos[at] = pos[at + 3] = center + ease * (step - center)
          }
        }
      }
    }
  }
}

// The cut follows the mask, but individual hairs do not terminate in a
// straight line. Start each coil at the GNM scalp and turn it back into
// the cut. Scatter samples per millimeter so triangulation does not set
// the local density. All locations are in the fitted head's rest space.
function templeCurls(
  contour,
  skull,
  taper,
  steps,
  random,
  { pos, sweep, shade, normals, indices, ao },
) {
  const root = new T.Vector3(),
    sample = new T.Vector3(),
    p = new T.Vector3()
  const normal = new T.Vector3(),
    tangent = new T.Vector3(),
    bitangent = new T.Vector3()
  const up = new T.Vector3(0, 1, 0)
  const { smoothstep: smooth } = T.MathUtils
  const origin = new T.Vector3(0, 15, -3)
  const point = new T.Vector3(),
    previous = new T.Vector3()
  for (let i = 0; i < contour.count; i += 4) {
    const a = root.fromBufferAttribute(contour, i)
    const b = sample.fromBufferAttribute(contour, i + 2)
    const length = a.distanceTo(b)
    const fade =
      smooth(Math.abs(a.x), 43, 62) *
      smooth(a.y, -6, 8) *
      (1 - smooth(a.y, 68, 94)) *
      smooth(a.z, 14, 30)
    const n = Math.floor(random() + Math.min(length, 6) * fade * taper * 7.6)
    for (let j = 0; j < n; j++) {
      p.lerpVectors(a, b, (j + random()) / n)
      normal.copy(p).sub(origin)
      const extent = normal.length()
      normal.normalize()
      tangent.crossVectors(up, normal).normalize().multiplyScalar(-Math.sign(p.x))
      bitangent.copy(up).addScaledVector(normal, -normal.y).normalize()
      // Smaller rings at the sideburn, with a shared wave breaking
      // up the otherwise even edge of the mass above it.
      const ear = 1 - smooth(p.y, 8, 39)
      const phase = random() * 2 * Math.PI
      const wave =
        0.55 * Math.sin(p.y * 0.65 + p.z * 0.47) + 0.45 * Math.cos(1.36 * p.y + 0.87 * p.z)
      const arc = (6.61 + 3.7 * random()) * (random() < 0.5 ? 1 : -1)
      // Let loose ends form larger arcs under the part of the scalp
      // where the sideburn breaks away. Retain the root sampling.
      const low = (1 - smooth(p.y, 39, 75)) * smooth(p.z, 10, 37)
      const loop = low * smooth(Math.sin(phase * 4.2) * .5 + .5, .07, .63)
      const radius = (0.62 + random() * 1.46) * (1 - 0.27 * ear) * (1 + 0.6 * loop)
      const reach = (-1.1 + 12.8 * random() ** 1.15) * (1.0 + wave * 0.19) * (1 - 0.29 * ear)
      const bend = -2.55 + random() * 9.5 + 1.52 * ear
      const crest = 0.62 + 1.29 * random()
      const pigment = random() * (0.493 - 0.17 * wave)
      const width = (0.47 + 0.87 * random()) * (1 + 0.12 * ear) * 0.155 * taper
      const light = 0.33 + 2.08 * random() ** 2
      const start = pos.length / 3
      for (let k = 0; k <= steps; k++) {
        const u = k / steps
        const turn = phase + arc * u
        const along = (reach * (1 - u) - u * bend) * (1 - 0.85 * loop * u) +
          radius * Math.sin(turn)
        const rise =
          radius * Math.cos(turn) + (u - 0.5) * (1.15 + wave * 4.3 + Math.sin(3.6 * phase) * 5.2)
          - 7.1 * loop * ear * u
        point
          .copy(p)
          .addScaledVector(tangent, along + 2.17 * wave * u)
          .addScaledVector(bitangent, rise)
          .sub(origin)
        const len = point.length()
        const scalp = skull(point.x, point.y, point.z, len)
        // At a grazing angle the fitted shell can fall inside the
        // head. Limit correction at the root and ease it out by the tip.
        const base = scalp ? T.MathUtils.clamp(scalp - extent, -6, 3) : -2.15
        const height =
          base * (1 - smooth(u, 0, 0.73)) + 0.51 + crest * Math.sin(Math.PI * u) + u * 0.33
          + 1.29 * loop * smooth(u, 0, .61)
        point.multiplyScalar((extent + height) / len).add(origin)
        // A curl crossing the limit of the sampled scalp can encounter a
        // sudden height step. Limit travel there without changing its root.
        if (k) {
          const distance = point.distanceTo(previous)
          if (distance > 4.75) point.lerp(previous, 1 - 4.75 / distance)
        }
        previous.copy(point)
        for (const side of [-1, 1]) {
          pos.push(point.x, point.y, point.z)
          sweep.push(
            0,
            0,
            0,
            width * side * (1 + 0.49 * loop) * (1 - 0.63 * u) * (0.41 + (1 - 0.41) * smooth(u, 0, 0.4)),
          )
          normals.push(normal.x, normal.y, normal.z)
          shade.push(pigment, light)
          ao.push(0.82 + 0.17 * Math.sin(Math.PI * u))
        }
        if (k) {
          const h = start + 2 * k
          indices.push(h - 2, h - 1, h, h - 1, h + 1, h)
        }
      }
    }
  }
}

// Short locks follow a helical arc in the tangent plane. For longer styles
// interpolate down the fitted meridians so that tips fall over the shoulders.
function flyaways(
  shell,
  long,
  mask,
  compact,
  edge,
  part,
  clipped,
  crop,
  field,
  view,
  combed,
  skull,
  scalpReach,
  coiled,
  curlAmount,
  fitCoat,
) {
  let seed = 924
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
  const { position, uv, facing } = shell.attributes
  let pos = []
  const sweep = [],
    shade = [],
    normals = [],
    indices = [],
    ao = []
  const root = new T.Vector3(),
    normal = new T.Vector3(),
    tangent = new T.Vector3(),
    bitangent = new T.Vector3()
  const p = new T.Vector3(),
    across = new T.Vector3(),
    sample = new T.Vector3(),
    q = new T.Vector3()
  const steps = long ? 13 : shortSteps,
    // Use the same short locks in stills and exports on both devices.
    // The smaller index range restores the software playback budget.
    count = compact && long ? 9500 : 17000
  const up = new T.Vector3(0, 1, 0)
  const smoothSide = (p) =>
    T.MathUtils.smoothstep(Math.abs(p.x), 44, 79) * (1 - T.MathUtils.smoothstep(p.y, 33, 85))
  // Cascade finer curls along the shell's cut surface. Vary their inset and
  // direction independently of the ring tessellation to soften the root line.
  const anchor = new T.Vector3()
  const contour = edge.attributes.position
  const segments = []
  for (let k = 0; k < contour.count; k += 4) {
    root.fromBufferAttribute(contour, k)
    if (root.z < (long ? 55 : 12) || root.y < (long ? 41 : 1)) continue
    const length = root.distanceTo(q.fromBufferAttribute(contour, k + 2))
    for (let j = 0; j < Math.round(length * 7); j++) segments.push(k)
  }
  for (let i = 0; i < count; i++) {
    const row = Math.floor(random() * (long ? rows - 4 : rows * 0.88)),
      col = Math.floor(random() * cols)
    const idx = row * cols + col
    root
      .fromBufferAttribute(position, idx)
      .lerp(q.fromBufferAttribute(position, idx + cols), random())
    const x = Math.floor(uv.getX(idx) * 512),
      y = Math.floor(uv.getY(idx) * 512)
    const front = facing.getX(idx)
    const confidence = x >= 0 && x < 512 && y >= 0 && y < 512 ? mask[y * 512 + x] / 255 : 0
    const nape =
      -54 +
      73 * T.MathUtils.smoothstep(root.z, -86, -4) -
      10 * T.MathUtils.smoothstep(root.z, 12, 38)
    const fringe = segments.length > 0 && random() < (long ? 0.22 : 0.264)
    if (
      !fringe &&
      !long &&
      root.y <
        nape -
          1 -
          7 * combed -
          (1 - combed) *
            crop *
            12 *
            T.MathUtils.smoothstep(root.z, -40, -13) *
            (1 - T.MathUtils.smoothstep(root.z, 12, 37))
    )
      continue
    if (!fringe && front > 0.38 && confidence < 0.36) continue
    if (!fringe && long && front > 0.45 && root.y < -66 && Math.abs(root.x) < 60) continue
    if (!fringe && long && (root.y < -188 || (Math.abs(front) < 0.12 && root.y < -118))) continue
    if (fringe) {
      const index = segments[Math.floor(random() * segments.length)],
        u = random()
      root.fromBufferAttribute(contour, index).lerp(q.fromBufferAttribute(contour, index + 2), u)
      p.fromBufferAttribute(contour, index + 1).lerp(q.fromBufferAttribute(contour, index + 3), u)
      root.lerp(p, random() * (long ? 0.265 : 0.124))
    }
    normal.copy(root)
    normal.y = Math.max(0, normal.y - 24) * 1.12
    normal.normalize()
    tangent.crossVectors(up, normal).normalize()
    bitangent.crossVectors(normal, tangent).normalize()
    if (!long && fringe) {
      // Follow the temple around the skull toward the face. A radial
      // inset alone puts most of these fibers behind the silhouette.
      const temple = T.MathUtils.smoothstep(Math.abs(root.x), 26, 65)
      const border =
        0.5 +
        0.29 * Math.sin(root.x * 0.42 + root.y * 0.57) +
        0.21 * Math.sin(root.x * 1.13 - root.y * 1.4)
      const depth =
        (1 - 0.86 * combed) *
        (1 - 0.31 * clipped) *
        (0.19 + 0.98 * ((i * 0.618033989) % 1) ** 1.38) *
        (0.73 + 0.55 * border)
      const edge = T.MathUtils.smoothstep(root.z, 15, 45)
      const spread = 1 + crop * (1 - combed) * 0.53 * border
      root.addScaledVector(tangent, -Math.sign(root.x) * temple * depth * 9.8 * edge * spread)
      root.addScaledVector(bitangent, -(0.39 - 0.19 * temple) * depth * 6.3 * edge * spread)
      // Lift a few scattered roots across the seam, with no change at the silhouette.
      const loose =
        (1 - combed) *
        (1 - 0.46 * crop) *
        T.MathUtils.smoothstep(root.z, 19, 52) *
        T.MathUtils.smoothstep(root.y, 12, 61)
      root.addScaledVector(
        normal,
        loose * (1.8 + 2.6 * depth) -
          0.71 * edge +
          crop * (0.92 + (1.18 + 0.47 * (1 - combed)) * border),
      )
    }
    const phase = random() * Math.PI * 2,
      radius = (1 - 0.39 * crop) * (0.96 + random() * 2.49) * (fringe ? (long ? 0.91 : 0.66) : 1),
      reach = long ? 18 + random() * 32 : 3 + random() * 3
    if (long && !fringe) {
      // Stop locks at the inner hairline, including any part or fringe.
      let clear = true
      for (let k = 1; k <= steps; k++) {
        const j = cols * Math.min(rows - 1, Math.round(row + (reach * k) / steps)) + col
        if (facing.getX(j) < 0.36) continue
        const s = Math.floor(512 * uv.getX(j)),
          t = Math.floor(512 * uv.getY(j))
        if (s < 0 || s >= 512 || t < 0 || t >= 512 || mask[t * 512 + s] < 153) {
          clear = false
          break
        }
      }
      if (!clear) continue
    }
    // A narrow ribbon covers the filament and its subpixel filter.
    // Do not enlarge pale fibers into fully opaque rings.
    const width =
      (long ? 0.051 + random() * 0.089 : (0.035 + random() * 0.095) * (fringe ? 0.99 : 1)) *
      (compact && long ? 1.2 : 1) *
      (long ? 1 : 1 + 0.16 * (1 - crop))
    const intensity = (0.31 + random() ** 2.2 * 2.13) * (fringe ? 0.92 : 1)
    const salt =
        random() /
        (long ? 1 : 1 + 0.96 * smoothSide(root) + (fringe ? crop * (1 - combed) * 1.58 : 0)),
      angle = phase + 0.45
    // Nearby locks gain lift together, leaving occasional gaps above
    // the body of the crop. Keep the overall fit tied to the input.
    const clump =
      long || fringe
        ? 0
        : T.MathUtils.smoothstep(root.y, 51, 107) *
          (1.06 +
            0.94 * Math.sin(root.x * 0.39 + root.z * 0.18) +
            0.86 * Math.cos(root.x * 0.19 - root.z * 0.29))
    // Keep short curls close to the top. Leave the hairline and long locks alone.
    const coil =
      long || fringe
        ? 0
        : T.MathUtils.smoothstep(crop, 0.22, 0.98) *
          (1 - combed) *
          T.MathUtils.smoothstep(root.y, 49, 96)
    const crest =
      (1 - 0.46 * coil) *
      (1 - 0.56 * crop - 0.054 * crop * (1 - combed)) *
      (1.12 +
        clump * (1 - 0.85 * clipped) +
        random() ** 2 * (long ? 4 : fringe ? 3.5 : 5.7 - 3.1 * clipped))
    // Small groups of neighboring fibers share the winding and tilt of
    // one lock. The outer filaments vary in radius, pigment and reach.
    const group = !long && !fringe && root.y > 51 && radius > 2.15 && crest > 2.4
    const pair =
      !long && fringe && radius > 1.25 - 0.26 * crop - 0.47 * (1 - crop) && Math.abs(root.x) > 35
    const lock = combed ? liftGuide(field, view, root, tangent, bitangent) : null
    // At the front of the cut the measured fringe can graze the
    // skull. Anchor a subset of the curls on the scalp in front of
    // that edge. The entire curve stays in the rest frame.
    let join = 0
    if (fringe && skull) {
      const { smoothstep } = T.MathUtils
      const corner =
        smoothstep(Math.abs(root.x), 11, 33) * (1 - smoothstep(Math.abs(root.x), 54, 76))
      join =
        corner *
        smoothstep(root.z, 21, 39) *
        (1 - smoothstep(root.z, 57, 79)) *
        smoothstep(root.y, 33, 62) *
        (1 - combed)
      if (join > 0) {
        const step = (1.24 + 8.66 * Math.sin(phase * 8.83) ** 2) * (1 - 0.71 * crop)
        anchor.copy(root)
        anchor.z += step
        anchor.y -= 0.24 * step
        anchor.y -= 15
        anchor.z += 3
        const r = anchor.length()
        const bone = skull(anchor.x, anchor.y, anchor.z, r)
        if (!bone) join = 0
        else {
          anchor.multiplyScalar((bone + 1.19) / r)
          anchor.y += 15
          anchor.z -= 3
          anchor.sub(root)
        }
      }
    }
    // Seat the first few hairs of a cropped curl against the fitted
    // forehead. Move the roots down the tangent, then back onto the
    // GNM scalp so that tips arc up into the denser part of the lock.
    const hairline =
      fringe && skull && crop * (1 - combed) > 0.01
        ? crop *
          (1 - combed) *
          T.MathUtils.smoothstep(root.y, 17, 47) *
          T.MathUtils.smoothstep(root.z, 26, 60)
        : 0
    const lead = hairline * (0.58 + 0.42 * Math.sin(phase * 9.74) ** 2)
    // Give the underside of a short lock a spread of emergence positions.
    const spill = hairline * (0.81 + 0.64 * Math.sin(root.x * 0.28 + root.y * 0.39) + 0.63 * Math.cos(phase * 3.04))
    const reachDown = 0.74 + 6.82 * Math.cos(phase * 4.82) ** 2 + 3.1 * spill
    const swirl = Math.sin(root.x * 0.47 + root.y * 0.29)
    // A compact cut still has loose outer coils. Sample these from the
    // same seeded set in a preview and a still, and share height across
    // each group of neighboring roots. Anchor both ends in the canopy.
    const tufts =
      fringe || long
        ? 0
        : crop * (1 - combed) * T.MathUtils.smoothstep(root.y, 6, 71) * (1 - clipped * 0.67)
    const tuft = tufts * (0.54 + 0.46 * Math.sin(phase * 11.69))
    const canopy =
      0.52 +
      0.26 * Math.cos(root.x * 0.51 + root.z * 0.36) +
      0.22 * Math.cos(root.y * 0.63 - root.x * 0.33)
    // The outer turn of each short coil can catch the key above the
    // cap. Share lift across the same small patch of hair, letting
    // individual strands cross at different heights within each patch.
    const outer =
      coil *
      T.MathUtils.smoothstep(root.y, 59, 95) *
      (0.45 + 0.55 * T.MathUtils.smoothstep(root.z, -29, 38))
    const rise = outer * tuft * (0.42 + 1.71 * canopy + 0.22 * clump)
    const looseArc = tuft * (0.51 + 1.09 * canopy + 1.44 * tuft) + rise
    // A bundle of short loops sits above the denser bed. Let
    // adjacent follicles share a rise but allow their tips to
    // reach different heights. Pin both ends of every helix.
    const backCoils = tufts * (1 - T.MathUtils.smoothstep(root.z, 8, 55))
    const openArc = backCoils * (0.48 + 0.63 * canopy + 0.19 * clump)
    // Tilt whole packets of curls out of the local tangent plane. Larger
    // curls in fuller cuts reach above the smaller, interleaved loops.
    // Use the measured orientation and reliability from the root's
    // local region. Only the visible side of the fitted cap is sampled.
    let flow = 0, axis = phase, pigment = 0
    if (coiled && root.z > -8 && field?.guide) {
      const [u,v] = view.project(root.x,root.y,root.z)
      const g = field.guide(u/512,v/512)
      const facing = T.MathUtils.smoothstep(root.z, -8, 42)
      flow = g.weight * facing
      pigment = g.valid * facing * T.MathUtils.smoothstep(g.tone, .17, .42)
      if (flow > .001) {
        const orientation = liftGuide(field, view, root, tangent, bitangent)
        const delta = Math.PI / 2 - orientation.angle - phase
        // The structure tensor determines a line, not a signed direction.
        axis += .5 * flow * Math.atan2(Math.sin(2 * delta),Math.cos(2 * delta))
      }
    }
    const full = coiled * (1 - T.MathUtils.smoothstep(crop, 0, 0.21))
    const bend = coiled * (fringe ? 0.82 : 1) * T.MathUtils.smoothstep(root.y, 12, 68)
    const crown = T.MathUtils.smoothstep(root.y, 68, 109)
    const packet = 0.28 + 0.72 * T.MathUtils.smoothstep(canopy + 0.17 * clump, 0.21, 0.93)
    const lift = (1 - .74 * flow) * bend * packet * (group ? 1 : 0.47) * (0.58 + 0.42 * crown)
    const copies = group ? 4 : pair || lead > 0.41 ? 2 : 1
    for (let strand = 0; strand < copies; strand++) {
      const jitter = Math.sin(phase * 17 + strand * 8.51)
      const spread = 0.45 * (strand - 1.5)
      const curlRadius = group
        ? radius * 1.23 + spread + jitter * 0.18
        : pair
          ? radius + 0.36 * jitter
          : radius
      // The dense volume now carries more of each curl. Keep the
      // winding and both ends of the arc, tightening only the tallest
      // bends around the newly fitted part of the crown.
      const high = fringe ? 0 : coiled * T.MathUtils.smoothstep(root.y, 69, 112)
      const height = crest + looseArc + (group ? spread + 0.75 : 0)
      const relief = (.7 * canopy + .3 * clump - .72) * 0.72
      const arcHeight =
        height + 1.02 * openArc * (0.7 + 0.3 * jitter) +
        high * (relief - 0.58 * Math.max(0, height - 1.3))
      const first = pos.length / 3
      for (let k = 0; k <= steps; k++) {
        const u = k / steps,
          wave = u * Math.PI
        if (long && fringe) {
          const way = Math.sign(root.x - part) || 1
          const lift = Math.sin(wave) * (2.5 + crest * 1.25)
          const swing = way * reach * (0.57 + 0.14 * Math.sin(phase))
          const around = 1 - T.MathUtils.smoothstep(Math.abs(root.x), 29, 83)
          p.copy(root)
            .addScaledVector(normal, lift - 1.4)
            .addScaledVector(tangent, swing * u * (0.41 + 0.59 * around))
          p.y += u * (around * reach * 0.59 - 13) + Math.sin(u * 4.7 + phase) * 0.94
          p.z -= u * reach * (0.21 + 0.13 * u)
        } else if (long) {
          const r = Math.min(rows - 1.001, row + u * reach)
          const a = Math.floor(r) * cols + col
          sample
            .fromBufferAttribute(position, a)
            .lerp(q.fromBufferAttribute(position, a + cols), r % 1)
          p.copy(sample)
            .addScaledVector(normal, crest * Math.sin(wave) + 0.4)
            .addScaledVector(tangent, Math.sin(phase + u * 5) * 1.2 + u * radius)
          // Ease loose contour strands off their supporting lock in
          // the rest pose. The same arc travels with the head and the
          // lower end follows the moving lock through shoulder contact.
          const drift =
            T.MathUtils.smoothstep(Math.abs(root.x), 52, 80) *
            (1 - T.MathUtils.smoothstep(root.y, 40, 99)) *
            (1 - T.MathUtils.smoothstep(-root.y, 120, 185))
          const lift = Math.sin(wave) * drift
          const loosen = T.MathUtils.smoothstep(Math.cos(phase * 9), 0.38, 0.97)
          const swing = 0.6 + 0.4 * Math.sin(phase + u * 4.8)
          const spread = lift * loosen
          p.addScaledVector(normal, spread * (3.8 + 7.2 * swing))
          p.addScaledVector(tangent, spread * 4.4 * Math.sin(phase * 3 + u * 4.6))
          p.y += spread * 1.5 * Math.sin(u * 5.2 + phase)
          if (r >= rows - 1.01) p.y -= (row + u * reach - r) * 0.18
        } else {
          const curl =
            phase +
            join * 1.48 * strand +
            lead * 1.76 * strand +
            (pair ? strand * 0.48 : 0) +
            u * (5.16 + 2.14 * Math.cos(phase * 13)) +
            (group ? 0.29 * jitter : 0)
          across
            .copy(tangent)
            .multiplyScalar(Math.cos(curl))
            .addScaledVector(bitangent, Math.sin(curl))
          p.copy(root)
            .addScaledVector(
              normal,
              Math.sin(wave) * arcHeight - 0.34 + u * 0.55,
            )
            .addScaledVector(across, curlRadius * (1 - 0.21 * coil) * (0.68 + u * 0.32))
            .addScaledVector(tangent, Math.sin(angle) * reach * u)
            .addScaledVector(
              bitangent,
              (fringe ? Math.cos(angle) - 0.31 : Math.cos(angle)) * reach * u,
            )
        }
        if (join > 0) {
          p.addScaledVector(anchor, join * (0.78 + 0.22 * Math.cos(wave)) * (1 + 0.21 * jitter))
          p.addScaledVector(normal, join * Math.sin(wave) * (0.25 + 0.67 * jitter))
        }
        if (lead) {
          const t = u * (2 - u)
          q.copy(root)
            .addScaledVector(bitangent, -(reachDown + 1.41 * jitter) * (1 - t) + u * 1.83)
            .addScaledVector(
              tangent,
              (1.71 * Math.sin(angle) + 2.32 * swirl) * (u + 0.17) + 1.12 * jitter,
            )
            .addScaledVector(across, curlRadius * (0.79 + 0.94 * u))
          q.y -= 15
          q.z += 3
          const r = q.length()
          const bone = skull(q.x, q.y, q.z, r)
          if (bone) {
            const lift = 0.51 + Math.sin(wave) * (1.33 + 0.81 * crest + 0.49 * jitter) + u * 0.89
            q.multiplyScalar((bone + lift) / r)
            q.y += 15
            q.z -= 3
            p.lerp(q, lead)
          }
        }
        // Keep the same roots, lighting attributes and ribbon widths. Comb
        // straight strands through the measured directions in the photo.
        if (lock) {
          const bow = phase * 3.4 + strand
          const tilt = lock.angle + 0.21 * Math.sin(bow) + 0.18 * (u - 0.45) * Math.cos(phase)
          const length = (fringe ? 1.9 : 2.74) * reach * u
          q.copy(root)
            .addScaledVector(normal, (crest + 0.37) * Math.sin(wave * 0.82) - 0.34 + 0.57 * u)
            .addScaledVector(tangent, length * Math.sin(tilt))
            .addScaledVector(bitangent, length * Math.cos(tilt))
          p.lerp(q, combed)
        }
        if (bend > 0) {
          // The loop leaves and rejoins the original bed at both ends.
          // A tilted helix makes the inner space visible at grazing angles.
          const arc = Math.sin(wave)
          const depth = arc * arc
          const swing = Math.sin(2 * wave)
          const turn = swing * 0.61 * curlRadius * lift
          p.addScaledVector(normal, depth * (1.39 + 2.28 * full) * (0.42 + 0.23 * curlRadius) * lift)
            .addScaledVector(tangent, turn * Math.cos(axis))
            .addScaledVector(bitangent, turn * Math.sin(axis) - 6.8 * arc * bend * (fringe ? 1 : 0))
        }
        // A tangent-plane curl starts off-center. Check the displaced
        // root against the fitted skull after bending the guide. Leave a
        // shallow embed and cap correction to protect the first segment.
        if (k === 0 && coil && skull && p.z > 0) {
          const x = p.x,
            y = p.y - 15,
            z = p.z + 3
          const radius = Math.hypot(x, y, z)
          const beneath = skull(x, y, z, radius) - radius
          if (beneath > 0.4 && radius > 0) {
            const lift = Math.min(beneath - 0.4, 0.48) / radius
            p.x += lift * x
            p.y += lift * y
            p.z += lift * z
          }
        }
        for (const direction of [-1, 1]) {
          pos.push(p.x, p.y, p.z)
          sweep.push(
            0,
            0,
            0,
            direction *
              width * (1 + (0.06 + full) * lift + 0.11 * bend) *
              (1 + tuft * 0.37 + 0.44 * openArc) *
              (1 - 0.74 * u) *
              (1 - 0.26 * join) *
              (1 + 0.52 * lead),
          )
          normals.push(normal.x, normal.y, normal.z)
          shade.push(
            group
              ? Math.min(1, 1.4 * salt + 0.035 * jitter)
              : lock
                ? Math.min(1, salt / (1 + combed * (lock.silver - 1)))
                : Math.min(1, salt * (1 + 2.4 * join + (0.51 + 0.52 * jitter) * lead) / (1 + 1.48 * openArc)),
            intensity * (1 + 0.34 * lift + .51 * pigment * bend) * (group ? 0.72 + 0.24 * jitter : 1),
          )
          ao.push(0.83 + 0.17 * Math.sin(wave))
        }
        if (k) {
          const a = first + k * 2
          indices.push(a - 2, a - 1, a, a - 1, a + 1, a)
        }
      }
    }
  }
  if (long) {
    const start = indices.length
    parting(position, part, compact, steps, random, { pos, sweep, shade, normals, indices, ao })
    // Software playback renders only a prefix of the index buffer. Keep
    // both families of strands represented and preserve order within each.
    if (compact) weave(indices, start, 6 * steps)
  }

  const mainIndices = indices.length
  const taper = crop * (1 - combed)
  if (!long && skull && taper > 0.01) {
    templeCurls(contour, skull, taper, steps, random, { pos, sweep, shade, normals, indices, ao })
  }
  if ((scalpReach || skull) && !long && taper > 0.01) {
    // The projected side fringe can extend beyond the contour of the
    // actual GNM skull. Seat each coil against the underlying temple
    // without changing its curvature or its physical length.
    const s = T.MathUtils.smoothstep
    for (let k = 0; k < pos.length; k += 6 * (steps + 1)) {
      const x = pos[k],
        y = pos[k + 1],
        z = pos[k + 2]
      // Relief belongs to the outside of each lock. Ease its root
      // toward the underlying forehead and leave the outer arc in place.
      const forehead = taper * s(z, 22, 46) * (1 - s(Math.abs(x), 40, 62)) * s(y, 36, 73)
      if (skull && forehead > 0) {
        const dy = y - 15,
          dz = z + 3
        const radius = Math.hypot(x, dy, dz)
        const bone = skull(x, dy, dz, radius)
        if (bone && radius - bone > 0.74) {
          const pull = (forehead * 0.68 * (radius - bone - 0.74)) / radius
          for (let j = k; j < k + 6 * (steps + 1); j += 6) {
            const weight = pull * (1 - s((j - k) / (6 * steps), 0, 0.72))
            pos[j] = pos[j + 3] = pos[j] - weight * x
            pos[j + 1] = pos[j + 4] = pos[j + 1] - weight * dy
            pos[j + 2] = pos[j + 5] = pos[j + 2] - weight * dz
          }
        }
      }
      const mask =
        taper *
        s(Math.abs(x), 47, 65) *
        s(y, -10, 0) *
        (1 - s(y, 25, 65)) *
        s(z, -48, -17) *
        (1 - s(z, 33, 62))
      if (!mask || !scalpReach) continue
      const reach = scalpReach(x, y, z)
      if (reach < 45) continue
      const pull = Math.sign(x) * mask * Math.min(8, Math.max(0, Math.abs(x) - reach + 0.29))
      for (let j = k; j < k + 6 * (steps + 1); j += 6) {
        const u = (j - k) / (6 * steps)
        const x = pos[j] - pull,
          y = pos[j + 1],
          z = pos[j + 2]
        // Bend the last turn of a tight curl back towards the head.
        // Sample the scalp at the current point, not at its follicle.
        const at = scalpReach(x, y, z)
        const height = 1.36 + 1.07 * Math.sin(Math.PI * u) + 0.29 * Math.cos(k * 0.14)
        const miss = Math.abs(x) - at - height
        const contact = s(at, 45, 63) * s(u, 0, 0.48) * mask
        const excess = contact * Math.min(8, 0.5 * (miss + Math.hypot(miss, 0.65)))
        pos[j] = pos[j + 3] = x - Math.sign(x) * excess
      }
    }
  }

  // Short silver curls on the exposed side are sparse enough to
  // resolve as separate ribbons. Use existing measured roots on the
  // coat. A local seed keeps the other hair guides unchanged.
  if (!long && skull && curlAmount > .13) {
    const smooth = T.MathUtils.smoothstep
    const amount = smooth(curlAmount, .13, .65)
    const seedCount = mainIndices / (steps * 6)
    const pole = new T.Vector3(0,15,-3)
    let state = 443
    const draw = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
    const knot = new T.Vector3(), radial = new T.Vector3(), last = new T.Vector3()
    const cross = new T.Vector3(), lift = new T.Vector3()
    const up = new T.Vector3(0,1,0)
    for (let j=0; j<seedCount; j++) {
      const i = indices[j*steps*6]
      knot.fromArray(pos,3*i)
      const {x,y,z}=knot
      const side = smooth(Math.abs(x),36,61)*smooth(y,4,30)*(1-smooth(y,69,104))
      const crest = smooth(y,59,92)*smooth(z,-16,38)
      const distribution = smooth(z,-32,6)*(side+0.18*crest)
      if (draw() >= 0.185*amount*distribution) continue
      radial.copy(knot).sub(pole).normalize()
      cross.crossVectors(up,radial)
      if (cross.lengthSq() < .001) continue
      cross.normalize()
      lift.crossVectors(radial,cross)
      const first = pos.length/3
      const radius = 2.14*(.62+draw()*.79)
      const pitch = 3.6+draw()*4.1
      const theta = draw()*6.283185
      const turn = (draw()>.5?1:-1)*(7.8+draw()*2.6)
      const az=draw()*Math.PI*2
      const ca=Math.cos(az),sa=Math.sin(az)
      const height=2.23*(.52+.88*draw())
      const thickness=0.137*(.53+.84*draw())*Math.sqrt(amount)
      const tone=draw()*(.61-.19*side)
      const scatter=.24+draw()*1.72
      const lean=.44+.51*draw()
      for(let k=0;k<=steps;k++){
        const u=k/steps
        const phase=theta+u*turn
        const bend=Math.sin(Math.PI*u)
        const along=pitch*u+radius*(Math.cos(phase)-Math.cos(theta))
        const lateral=radius*lean*(Math.sin(phase)-Math.sin(theta))
        const loft=height*bend*(1.+.29*Math.sin(phase+.79))+1.12*u
        p.copy(knot).addScaledVector(cross,ca*along-sa*lateral)
          .addScaledVector(lift,sa*along+ca*lateral)
          .addScaledVector(radial,loft)
        if(k>0){
          const length=p.distanceTo(last)
          if(length>4.6) p.lerp(last,1.-4.6/length)
        }
        last.copy(p)
        for(const sign of [-1,1]){
          pos.push(p.x,p.y,p.z)
          normals.push(radial.x,radial.y,radial.z)
          sweep.push(0,0,0,thickness*sign*(.65+.35*bend)*(1.-.59*u*u))
          shade.push(tone,scatter)
          ao.push(.73+.23*bend)
        }
        if(k){
          const h=first+2*k
          indices.push(h-2,h-1,h,h-1,h+1,h)
        }
      }
    }
    // Anchor short, open turns along the sides. Keep their tilt in
    // the tangent plane and add a slight droop toward the ear.
    state = 27408
    for (let j=0; j<seedCount; j++) {
      const i = indices[j*steps*6]
      knot.fromArray(pos,3*i)
      const {x,y,z}=knot
      const side = smooth(Math.abs(x),53,69)*smooth(y,-3,11)*(1-smooth(y,44,75))
      const distribution = smooth(z,-9,19)*(1-smooth(z,40,61))*side
      if (draw() >= 0.32*amount*distribution) continue
      radial.copy(knot).sub(pole).normalize()
      cross.crossVectors(up,radial)
      if (cross.lengthSq() < .001) continue
      cross.normalize()
      lift.crossVectors(radial,cross)
      const first = pos.length/3
      const radius = 2.26*(.74+draw()*.64)
      const pitch = 2.27+draw()*3.65
      const theta = draw()*6.283185
      const turn = (draw()>.5?1:-1)*(7.8+draw()*2.6)
      const az=draw()*Math.PI*2
      const ca=Math.cos(az),sa=Math.sin(az)
      const height=2.92*(.7+.51*draw())
      const thickness=0.182*(.63+.73*draw())*Math.sqrt(amount)
      const tone=draw()*(.44-.19*side)
      const scatter=.51+draw()*1.59
      const lean=.74+.34*draw()
      for(let k=0;k<=steps;k++){
        const u=k/steps
        const phase=theta+u*turn
        const bend=Math.sin(Math.PI*u)
        const along=pitch*u+radius*(Math.cos(phase)-Math.cos(theta))
        const lateral=radius*lean*(Math.sin(phase)-Math.sin(theta))
        const loft=height*bend*(1.+.29*Math.sin(phase+.79))+1.74*u
        p.copy(knot).addScaledVector(cross,ca*along-sa*lateral)
          .addScaledVector(lift,sa*along+ca*lateral-1.42*u)
          .addScaledVector(radial,loft)
        if(k>0){
          const length=p.distanceTo(last)
          if(length>4.6) p.lerp(last,1.-4.6/length)
        }
        last.copy(p)
        for(const sign of [-1,1]){
          pos.push(p.x,p.y,p.z)
          normals.push(radial.x,radial.y,radial.z)
          sweep.push(0,0,0,thickness*sign*(.65+.35*bend)*(1.-.59*u*u))
          shade.push(tone,scatter)
          ao.push(.73+.23*bend)
        }
        if(k){
          const h=first+2*k
          indices.push(h-2,h-1,h,h-1,h+1,h)
        }
      }
    }
  }

  const ringletStart = pos.length / (6 * (steps + 1))
  if (!long && skull && taper > 0.01)
    frontRinglets(contour, skull, taper, steps, random, { pos, sweep, shade, normals, indices, ao })
  const g = new T.BufferGeometry()
  g.userData.ringletStart = ringletStart
  g.userData.domeSampling = compact && !long && taper > 0.01
  // Both motion LOD and ribbon tangents depend on these final rest points.
  if (fitCoat) {
    const points = new T.Float32BufferAttribute(pos, 3)
    g.setAttribute('position', points)
    fitCoat(g, normals)
    pos = points.array
  }
  // Both the compact curve selection and the final ribbon axes need
  // the adjusted rest positions, including the new crest of each curl.
  if (curlAmount >= 0.01) finishBanks(pos, sweep, shade, ringletStart, curlAmount)

  // Short curls hooked over the crown. Keep roots fixed and widen
  // only the exposed turn. Work in rest coordinates, before tangent
  // fitting, strand selection and the density map used for shadows.
  if (!long && curlAmount > 0.01) {
    const smooth = T.MathUtils.smoothstep
    const stride = 2 * (steps + 1)
    const arc = Array.from({length: steps + 1}, (_, k) => Math.sin(2.39 * (k / steps)))
    const pole = new T.Vector3()
    const last = new T.Vector3()
    for (let i = 0; i < pos.length / 3; i += stride) {
      root.fromArray(pos, i * 3)
      const { x, y, z } = root
      const crop = curlAmount * smooth(y, 20, 74) * smooth(z, -56, -4)
      if (crop < .001) continue
      pole.set(x, y - 15, z + 3).normalize()
      const dome = smooth(y, 57, 97) * (1 - smooth(z, 4, 55))
      // Adjacent locks share part of their arc, with small variations
      // driven by the fiber's existing, stable pigment seed.
      const phase = shade[i * 2] * 27.51 + shade[i * 2 + 1] * .71
      const lock = .52 + .24 * Math.sin(x * .49 + y * .13 + z * .22) + .24 * Math.cos(z * .49 - x * .28)
      const pick = .5 + .5 * Math.sin(phase * 11.2)
      const rank = .55 * lock + .45 * pick
      const lift = (0.65 + 6.35 * (rank - .52)) * dome
      const width = (1.6 - .79 * (rank - .52)) * dome
      last.copy(root)
      for (let k = 1; k <= steps; k++) {
        const j = i + 2 * k
        p.fromArray(pos, 3 * j).addScaledVector(pole, crop * lift * arc[k])
        const length = last.distanceTo(p)
        if (length > 5) p.lerp(last, 1 - 5 / length)
        last.copy(p)
        for (let v = j; v <= j + 1; v++) {
          p.toArray(pos, 3 * v)
          sweep[v * 4 + 3] *= Math.max(.25, 1 + crop * width * arc[k])
        }
      }
    }
  }
  // Keep the same fraction of the original strands in motion. Always
  // preserve the coils at the edge, simplifying only interior chords.
  if (compact)
    strandPreview(
      g,
      pos,
      indices,
      steps,
      long ? 0.19 : 0.23,
      // Keep the original error bound at the crown and on long hair.
      // Give short side curves a small extra allowance for bent tips.
      long ? 0.54 : coiled > 0.001 ? (a) =>
        0.62 - 0.26 * coiled * T.MathUtils.smoothstep(pos[3 * a + 1], 59, 99) *
          (1 - T.MathUtils.smoothstep(Math.abs(pos[3 * a + 2]), 23, 66))
        : curlAmount < 0.01 ? 0.62 : (a) =>
        0.62 + 0.05 * curlAmount * T.MathUtils.smoothstep(Math.abs(pos[3 * a]), 40, 63),
      !long && taper > 0.01
        ? (a, t) => {
            const i = 3 * a
            const band = taper * T.MathUtils.smoothstep(pos[i + 1], 6, 73)
            // Keep groups of short loops across the exposed dome
            // when reducing the strand count on slower devices.
            // This selection is fixed in the neutral pose.
            const dome = T.MathUtils.smoothstep(pos[i + 1], 55, 92)
            const behind = 1 - T.MathUtils.smoothstep(pos[i + 2], 11, 59)
            if (t < 0.57 * band * dome * behind) return true
            if (t >= 0.162 * band) return false
            // A tall arc is more likely to separate from the dense undercoat.
            // Evaluate in the neutral pose so this set cannot pop on a turn.
            const x = pos[i],
              y = pos[i + 1] - 15,
              z = pos[i + 2] + 3
            const radius = Math.hypot(x, y, z)
            let peak = radius
            for (let k = i + 6; k <= i + 6 * steps; k += 6) {
              peak = Math.max(peak, Math.hypot(pos[k], pos[k + 1] - 15, pos[k + 2] + 3))
            }
            const lift = T.MathUtils.smoothstep(peak - radius, 2.26, 3.83)
            return t < band * (0.018 + 0.144 * lift)
          }
        : undefined,
      mainIndices,
    )
  else g.setIndex(indices)
  // Store one-sided tangents at the root and tip. The vertex shader
  // projects the axis before expanding each pair by a subpixel radius.
  for (let i = 0; i < pos.length; i += 6) {
    const j = (i / 6) % (steps + 1)
    p.fromArray(pos, j === 0 ? i : i - 6)
    q.fromArray(pos, j === steps ? i : i + 6)
    q.sub(p).normalize()
    q.toArray(sweep, (4 * i) / 3)
    q.toArray(sweep, (4 * i) / 3 + 4)
  }
  g.setAttribute('sweep', new T.Float32BufferAttribute(sweep, 4))
  if (!fitCoat) g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('rest', g.attributes.position)
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(shade, 2))
  g.setAttribute('ao', new T.Float32BufferAttribute(ao, 1))
  return g
}

// Treat the measured outline as a constraint in the source view. At the
// bottom of the crop the camera rays stop, but individual locks continue.
export function waveFromMatte(mask) {
  // Average distance to a chord across a lock, rejecting boundaries cut
  // off by the camera and rows where the matte no longer covers the side.
  let samples = 0,
    bend = 0
  const edge = new Int16Array(512)
  for (const right of [false, true]) {
    for (let y = 0; y < 512; y++) {
      let x = 0
      while (x < 228 && mask[y * 512 + (right ? 511 - x : x)] < 150) x++
      edge[y] = x
    }
    for (let y = 206; y < 445; y += 3) {
      const a = edge[y - 16],
        b = edge[y],
        c = edge[y + 16]
      if (Math.min(a, b, c) < 3 || Math.max(a, b, c) > 178) continue
      if (Math.max(Math.abs(a - b), Math.abs(b - c)) > 40) continue
      bend += Math.min(11, Math.abs(b - (a + c) * 0.5))
      samples++
    }
  }
  return samples < 30 ? 0.28 : T.MathUtils.smoothstep(bend / samples, 1.26, 4.65)
}

function drape(input, long, waveAmount, part, ends, crop) {
  const grid = input.slice()
  const smooth = T.MathUtils.smoothstep
  for (let j = 0; j < cols; j++) {
    const phase = (2 * Math.PI * j) / cols
    const wave = Math.sin(17 * phase) + 0.5 * Math.cos(29 * phase)
    for (let i = 0; i < rows; i++) {
      const k = 6 * (i * cols + j),
        x = grid[k],
        y = grid[k + 1],
        z = grid[k + 2]
      if (long) {
        const dist = x - part * (0.8 + 0.2 * smooth(z, 0, 80))
        const splitTop = smooth(z, -21, 48) * smooth(y, 56, 96)
        const lift =
          splitTop *
          (4.3 * Math.exp(-(((Math.abs(dist) - 25) / 19) ** 2)) -
            3.65 * Math.exp(-((dist / 7.6) ** 2)))
        // Round the sparse pole, keeping volume on both sides of the part.
        const dome = Math.hypot(x, z)
        const taper =
          5.8 * Math.exp(-((dome / 24) ** 2)) - 5.2 * Math.exp(-(((dome - 43) / 25) ** 2))
        grid[k + 1] += lift - taper * smooth(y, 76, 109)
        grid[k + 2] += lift * 0.68
        const drop = smooth(i, rows - 46, rows - 1) * smooth(-y, 45, 149)
        const tip = drop * (91 + 6 * wave + 7 * Math.cos(9 * phase))
        grid[k + 1] -= tip
        const falling = -grid[k + 1]
        const settle = smooth(falling, 58, 167)
        const fall = smooth(falling, 141, 252)
        const split = Math.tanh(5.93 * (Math.cos(phase) + 0.037 * wave))
        const side = 1 - smooth(Math.abs(Math.cos(phase)), 0.13, 0.69)
        // Move the ends towards the chest or behind the shoulders.
        const depth = split * (85 + 43 * fall - 6 * side) - 21 - 2 * side + 3.7 * wave
        grid[k + 2] += settle * (depth - z)
        grid[k] += Math.sin(phase) * (drop * (8 + 3 * wave) + settle * side * (11 + 4 * wave))
        grid[k + 1] += settle * side * (1 - split * split) * 17
        const loop = Math.sin(12 * phase + fall * 2.1)
        grid[k] += settle * (3.4 * loop + 4.7 * fall * Math.sin(21 * phase + 0.045 * y))
        // Neighbouring guides share the main S wave and split into finer
        // locks at the ends. Preserve the smooth part and the face opening.
        const hanging = smooth(falling, -27, 115)
        const w = waveAmount * (0.21 + 0.79 * hanging) * smooth(falling, -86, 30)
        const group = 2.7 * Math.sin(phase * 4.0) + 0.52 * Math.sin(phase * 14)
        const curve = falling * 0.064 + 0.0043 * falling * Math.sin(phase * 5) + group
        const outward = Math.sin(phase)
        const comb = Math.sin(9 * phase + curve * 0.38)
        const bend = (7.9 + 3.7 * comb) * Math.sin(curve) + 2.6 * Math.sin(1.64 * curve + phase * 8)
        const bounce = 8.3 * Math.cos(curve + 0.24) + 2.5 * Math.sin(curve * 2.18 + phase * 12)
        grid[k] += w * outward * (bend + 2.64 * fall)
        grid[k + 2] += w * (bounce + 3.7 * comb) * Math.tanh(5 * Math.cos(phase))
        grid[k + 1] += w * fall * (4.7 * comb + 5.2 * Math.sin(24 * phase + curve * 0.3))
        // A visible tip pulls the last part of each lock towards its
        // shoulder. Preserve full width for hair cropped by the photo.
        const cut = smooth(ends[x < 0 ? 0 : 1], 18, 83)
        const gather = smooth(falling, 71, 163) * smooth(Math.abs(x), 39, 97)
        grid[k] -= Math.sign(x) * gather * (cut * (15 + 5 * wave) + 2.1)
        grid[k + 2] += gather * cut * 3.7 * loop
        // Keep the last valid part of a cropped image on the draped tips.
        if (grid[k + 4] > 0.933)
          grid[k + 4] = 0.933 + 0.054 * Math.tanh((grid[k + 4] - 0.933) / 0.054)
      } else {
        // Tight fade above the ears. Upper clumps are longer and less regular.
        const side = smooth(Math.abs(x), 52, 79) * (1 - smooth(y, 10, 58))
        grid[k] *= 1 - 0.021 * side
        const crown = smooth(y, 41, 107) * (1 - 0.69 * crop)
        const r =
          0.49 * Math.sin(x * 0.53 + y * 0.41 - z * 0.25) +
          0.6 * Math.sin(y * 0.32 + z * 0.78 + Math.sin(x * 0.55)) +
          0.53 * Math.cos(1.03 * x - z * 0.6)
        grid[k] += x * 0.012 * crown * r
        // The pole converges into a single point. Pull its tip into
        // the envelope of the surrounding curls and retain the silhouette.
        const apex = smooth(y, 104, 141)
        grid[k + 1] += crown * 1.3 * r - 6.8 * apex - 4.55 * crop * smooth(y, 68, 112)
        const wave = (Math.sin(x * 0.39 + z * 0.18) + Math.cos(x * 0.19 - z * 0.29)) * 0.76
        grid[k + 1] += smooth(y, 67, 102) * (wave * (1 - 0.65 * crop) - 1.2)
        grid[k + 2] += z * 0.009 * crown * r
      }
    }
  }
  return grid
}

// Tileable luminance and tangent field from overlapping coiled filaments.
// Each stroke has an under-shadow, a colored body and a broken highlight.
// Coordinates stay on the scalp as it rotates. The silhouette uses 3D fibers.
let coilData
function curlPatterns(size) {
  const pixels = new Float32Array(size * size).fill(0.24)
  let seed = 1712
  function rand() {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < 1150; i++) {
    const x = rand() * size,
      y = rand() * size,
      a = rand() * 6.283
    const c = Math.cos(a),
      s = Math.sin(a),
      radius = 5 + rand() * 13
    const width = 1.2 + rand() * 1.7,
      phase = rand() * 6.283
    const value = 0.23 + rand() ** 2 * 0.37
    for (let j = 0; j < 6; j++) {
      const rad = radius + rand() * 4,
        skew = 0.25 + rand() * 0.46,
        offset = rand() * 4
      const h = value * (0.7 + rand() * 0.54)
      for (let k = 0; k < 112; k++) {
        const u = k / 111,
          theta = phase + u * 6.9
        const dx = rad * Math.cos(theta) + u * 12,
          dy = rad * skew * Math.sin(theta) + offset
        const px = x + dx * c - dy * s,
          py = y + dx * s + dy * c
        const fiber = h * (0.68 + 0.46 * Math.sin(theta - 1.1) ** 8) + 0.055
        const w = width * (j < 2 ? 1.4 : 0.64)
        for (let v = -3; v <= 3; v++)
          for (let t = -3; t <= 3; t++) {
            const ix = Math.floor(px) + t,
              iy = Math.floor(py) + v
            const r = ((ix - px) ** 2 + (iy - py) ** 2) / (w * w)
            if (r > 1) continue
            const at = (ix & 511) + (iy & 511) * size
            const col = j === 0 ? 0.04 : fiber * (1 - 0.38 * r)
            pixels[at] += (col - pixels[at]) * (1 - r) * 0.72
          }
      }
    }
  }
  return coilTile(pixels, size)
}
function curlField() {
  const size = 512
  coilData ??= curlPatterns(size)
  const tile = new T.DataTexture(coilData, size, size, T.RGFormat)
  tile.wrapS = tile.wrapT = T.RepeatWrapping
  tile.magFilter = T.LinearFilter
  tile.minFilter = T.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.needsUpdate = true
  return tile
}

// Close the visible edge of the volume. March triangles across the confidence
// contour, then attach the resulting strip to the skull beneath the roots.
// This also covers the far temple when the camera sees under the fringe.
function rootStrip(shell, mask, long, combed, shortness) {
  const { position, uv, facing } = shell.attributes
  const field = new Float32Array(position.count)
  const smooth = T.MathUtils.smoothstep
  for (let k = 0; k < position.count; k++) {
    const x = Math.floor(uv.getX(k) * 512),
      y = Math.floor(uv.getY(k) * 512)
    const m = x < 0 || y < 0 || x >= 512 || y >= 512 ? 0 : mask[x + 512 * y] / 255
    const z = position.getZ(k),
      height = position.getY(k)
    const boundary = -56 + 74 * smooth(z, -83, -8) - 12 * smooth(z, 10, 32) + 28 * smooth(z, 29, 68)
    const sideburn = 14 - 19 * smooth(z, 10, 38) + 51 * smooth(z, 48, 73)
    const below = (1 - combed) * shortness * 12 * smooth(z, -40, -13) * (1 - smooth(z, 12, 37))
    const cut = boundary - below + combed * smooth(z, -37, -5) * (sideburn - boundary)
    const rear = long ? 1 : smooth(height - cut, -9, 10)
    const f = facing.getX(k)
    field[k] =
      Math.max(rear * (1 - smooth(f, 0.29, 0.63)), m * smooth(f, -0.12, 0.05)) -
      (long ? 0.71 : 0.71 + 0.146 * smooth(Math.abs(position.getX(k)), 30, 55))
  }
  const indices = [],
    pos = [],
    normals = [],
    shade = [],
    ao = []
  const a = new T.Vector3(),
    b = new T.Vector3(),
    axis = new T.Vector3(),
    end = new T.Vector3()
  const ix = shell.index.array
  for (let k = 0; k < ix.length; k += 3) {
    const tri = [ix[k], ix[k + 1], ix[k + 2]]
    if (tri.every((i) => field[i] < 0) || tri.every((i) => field[i] >= 0)) continue
    if (tri.some((i) => position.getY(i) < (long ? 23 : -61))) continue
    const i = pos.length / 3
    for (let j = 0; j < 3; j++) {
      const m = tri[j],
        n = tri[(j + 1) % 3]
      if (field[m] < 0 === field[n] < 0) continue
      a.fromBufferAttribute(position, m).lerp(
        b.fromBufferAttribute(position, n),
        field[m] / (field[m] - field[n]),
      )
      axis.copy(a)
      axis.y -= 15
      axis.z += 7
      axis.normalize()
      end.copy(a).addScaledVector(axis, -27)
      end.y += Math.min(16, Math.max(0, a.y * 0.22))
      for (const f of [0, 1]) {
        b.copy(a).lerp(end, f)
        pos.push(b.x, b.y, b.z)
        shade.push(1, long || combed > 0.9999 ? 1 : 1 - 0.5 * f)
        ao.push(f ? 0.42 : 0.88)
        normals.push(axis.x, axis.y, axis.z)
      }
    }
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
  }
  const g = new T.BufferGeometry()
  g.setIndex(indices)
  for (const [key, array, size] of [
    ['position', pos, 3],
    ['normal', normals, 3],
    ['uv', shade, 2],
    ['ao', ao, 1],
  ]) {
    g.setAttribute(key, new T.Float32BufferAttribute(array, size))
  }
  g.setAttribute('rest', g.attributes.position)
  return g
}

// Retain the separation between locks but smooth short kinks along a lock.
function softenGuides(surface) {
  const input = surface.slice()
  for (let j = 0; j < cols; j++)
    for (let i = 4; i < rows - 4; i++) {
      const k = (i * cols + j) * 6
      for (let d = 0; d < 3; d++) {
        let sum = 0
        for (let s = -4; s <= 4; s++) sum += (5 - Math.abs(s)) * input[k + s * cols * 6 + d]
        surface[k + d] += (sum / 25 - surface[k + d]) * 0.85
      }
    }
}

// Damp kinks between meridians without rounding off the part or
// interpolating the measured image coordinates across it.
function relaxDome(surface) {
  const src = surface.slice(),
    smooth = T.MathUtils.smoothstep
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const k = (i * cols + j) * 6
      const x = src[k],
        y = src[k + 1],
        z = src[k + 2]
      const f = smooth(y, 38, 106)
      if (!f) continue
      let sum = 0,
        dx = 0,
        dy = 0,
        dz = 0
      for (let m = Math.max(i - 6, 0); m <= Math.min(rows - 1, i + 6); m++)
        for (let l = -6; l <= 6; l++) {
          const a = (m * cols + ((j + l + cols) % cols)) * 6
          const u = src[a] - x,
            v = src[a + 1] - y,
            w = src[a + 2] - z
          const mass = Math.max(0, 1 - (u * u + v * v + w * w) / 487) ** 2
          sum += mass
          dx += u * mass
          dy += v * mass
          dz += w * mass
        }
      surface[k] += (f * 0.85 * dx) / sum
      surface[k + 1] += (f * 0.89 * dy) / sum
      surface[k + 2] += (f * 0.88 * dz) / sum
    }
  }
}

// At a grazing angle the projected hair mask can split into separate
// islands behind a sideburn. Cover the region between the ear and the
// front fringe, and use the real source coordinates over the crown.
function alignCut(surface, view, weight) {
  const { smoothstep } = T.MathUtils
  for (let i = 0; i < surface.length; i += 6) {
    const x = surface[i],
      y = surface[i + 1],
      z = surface[i + 2]
    const side = Math.abs(x)
    const temple = smoothstep(side, 39, 58) * (1 - smoothstep(y, 51, 91)) * smoothstep(z, -43, 7)
    const corner = 55 + 20 * smoothstep(y, 12, 66)
    const bridge = temple * (1 - smoothstep(z, corner - 4, corner + 7))
    // Ease the side behind the ear and leave a small volume under
    // the sideburn without disturbing the frontal alignment.
    surface[i] += weight * bridge * Math.sign(x) * smoothstep(y, -6, 26) * 3.37
    surface[i + 5] += weight * bridge * (-0.32 - surface[i + 5])
    const [u, v] = view.project(x, y, z)
    const core =
      weight * smoothstep(y, 36, 83) * smoothstep(z, 0, 27) * (1 - smoothstep(side, 43, 71))
    surface[i + 3] += core * (u / 512 - surface[i + 3])
    surface[i + 4] += core * (v / 512 - surface[i + 4])
  }
}

function roundTemples(surface, view, crop, combed) {
  if (!view || combed > 0.9999) return
  const { smoothstep } = T.MathUtils
  const weight = 1 - combed
  for (let i = 0; i < surface.length; i += 6) {
    const x = surface[i],
      y = surface[i + 1],
      z = surface[i + 2]
    const side = Math.abs(x)
    // On the upper forehead, the back cap can cross the measured
    // hairline. Restrict it to the part behind the frontal slope.
    const front =
      weight * smoothstep(y, 29, 75) * smoothstep(z, 28, 58) * (1 - smoothstep(side, 48, 71))
    if (front > 0) {
      const [u, v] = view.project(x, y, z)
      const uneven =
        0.86 * Math.sin(x * 0.345 + y * 0.14) +
        0.72 * Math.cos(x * 0.078 - 0.8) +
        crop * (1.69 * Math.sin(x * 0.21 - 0.9) + 1.13 * Math.sin(x * 0.48 + y * 0.11)) +
        0.36 * Math.sin(x * 1.01)
      const temple = smoothstep(side, 15, 48)
      // The direction of a short cut changes at the front. Leave two
      // rounded banks between the central part and the receding corners.
      const offset = Math.abs(x + 2.2)
      const banks = Math.exp(-(((offset - 24) / 14) ** 2))
      const ridge = 1 - smoothstep(offset, 4, 20)
      const shift =
        1.1 +
        2.5 * temple +
        uneven +
        crop * (-1.31 * ridge - 4.25 * banks + 3.47 * temple + 0.17 * uneven)
      // The finer hairs extend below the opaque coat. Leave space for
      // them along the forehead and bring the sides around the temple.
      const lead = crop * (-1.94 + 3.13 * temple + 0.27 * banks + 0.94 * uneven)
      const influence = front * (1 - 0.071 * crop)
      surface[i + 3] += influence * ((u - (Math.sign(x) * 0.88) / view.dx) / 512 - surface[i + 3])
      surface[i + 4] += influence * ((v + (shift - lead) / view.dy) / 512 - surface[i + 4])
      surface[i + 5] += front * Math.max(0, 0.96 - surface[i + 5])
    }
    const fade = smoothstep(side, 32, 57) * smoothstep(z, 26, 54) * (1 - smoothstep(y, 45, 91))
    // Allow for flyaway height above the fitted outer silhouette.
    const crown = weight * crop * smoothstep(y, 64, 103) * (1 - smoothstep(z, 33, 71))
    // Raise the rear crown independently of the measured frontal fringe.
    const vault = weight * crop * smoothstep(y, 40, 96) * (1 - smoothstep(z, -34, 8))
    surface[i + 1] += 4.05 * vault - 1.79 * crown
    surface[i + 2] -= 2.3 * vault
    // Adjacent roots share submillimetre relief in head space.
    const dapple =
      0.54 * Math.sin(x * 0.47 + z * 0.21 + y * 0.16) * Math.cos(y * 0.46 - z * 0.34) +
      0.29 * Math.cos(z * 0.53 + y * 0.31 - x * 0.56) +
      0.17 * Math.sin(x * 0.57 + z * 0.92)
    const puff = (weight * crop * smoothstep(y, 20, 67) * (0.07 + 0.58 * dapple)) / 100
    surface[i] += puff * x
    surface[i + 1] += puff * (y - 16)
    surface[i + 2] += puff * z
    // Narrow the leading edge as it rounds the temple.
    const slope =
      weight *
      crop *
      smoothstep(side, 23, 65) *
      smoothstep(y, 6, 45) *
      (1 - smoothstep(y, 75, 100)) *
      smoothstep(z, 2, 29) *
      (1 - smoothstep(z, 47, 82))
    surface[i] -= 1.12 * Math.sign(x) * slope
    surface[i + 2] -= 3.36 * slope
    const peak = weight * crop * fade * smoothstep(y, 2, 35)
    surface[i + 3] += (Math.sign(x) * peak * 2.8) / (512 * view.dx)
    surface[i + 4] += (peak * 1.4) / (512 * view.dy)
    const edge = smoothstep(side, 42, 62) * (1 - smoothstep(y, 46, 88)) * smoothstep(z, 31, 60)
    surface[i + 5] += weight * crop * edge * (0.91 - surface[i + 5])
    // A grazing view of the crop constrains its width directly above
    // the ear. Continue this band along the occiput and soften the
    // transition to the crown. Keep the measured UVs with the roots.
    const wrap =
      weight * crop * smoothstep(side, 32, 62) * smoothstep(y, -33, 4) * (1 - smoothstep(y, 31, 90))
    const back = 1 - smoothstep(z, -34, 18)
    const templeArc = smoothstep(z, -96, -18) * (1 - smoothstep(z, 41, 84))
    deepenCrop(surface, i, view, weight * crop)
    // Ease the extra volume out before the nape.
    const nape = (1 - smoothstep(z, -82, -28)) * (1 - smoothstep(y, 16, 68))
    surface[i + 2] -= wrap * (3 * templeArc + 14 * back - 6 * nape)
    surface[i] += Math.sign(x) * wrap * (2.5 * back - 0.78 * smoothstep(z, 8, 37))
  }
  // The source constrains the silhouette more strongly than the
  // spacing of successive knots near the ear. Relax kinks across
  // adjacent rows and columns. Do not pull the texture along with
  // the smoothing or move the upper or lower endpoints.
  const stride = 6 * cols
  for (let pass = 0; pass < 3; pass++) {
    const points = surface.slice()
    for (let row = 4; row < rows - 4; row++)
      for (let col = 0; col < cols; col++) {
        const i = row * stride + col * 6
        const x = points[i],
          y = points[i + 1],
          z = points[i + 2]
        const w =
          weight *
          crop *
          smoothstep(Math.abs(x), 58, 82) *
          smoothstep(y, -6, 14) *
          (1 - smoothstep(y, 46, 82)) *
          (1 - smoothstep(z, 24, 64))
        if (!w) continue
        const a = row * stride + 6 * ((col + cols - 3) % cols)
        const b = row * stride + 6 * ((col + 3) % cols)
        for (let k = 0; k < 3; k++) {
          const goal =
            0.34 * (points[i - 4 * stride + k] + points[i + 4 * stride + k]) +
            0.16 * (points[a + k] + points[b + k])
          surface[i + k] += w * 0.57 * (goal - points[i + k])
        }
      }
  }
}

// Average the measured thickness on a stereographic disk above the scalp.
// This keeps the shape correction smooth across the UV seam and leaves
// room for the texture of individual curls. Do this once per reconstruction.
function packCrop(geometries, skull, amount) {
  const smooth = T.MathUtils.smoothstep
  const stride = 97
  const sum = new Float32Array(stride * stride)
  const weight = new Float32Array(sum.length)
  const src = geometries[0].attributes.position
  for (let i = 0; i < src.count; i++) {
    const x = src.getX(i),
      y = src.getY(i) - 15,
      z = src.getZ(i) + 3
    if (y < 8) continue
    const r = Math.hypot(x, y, z)
    const body = skull(x, y, z, r)
    if (body < 52) continue
    const a = 48 + (44 * x) / (r + y),
      b = 48 + (44 * z) / (r + y)
    for (let row = Math.ceil(b - 4); row <= Math.floor(b + 4); row++)
      for (let col = Math.ceil(a - 4); col <= Math.floor(a + 4); col++) {
        const w = Math.max(0, 1 - ((a - col) ** 2 + (b - row) ** 2) / 16) ** 3
        const k = row * stride + col
        weight[k] += w
        sum[k] += w * (r - body)
      }
  }
  for (let k = 0; k < sum.length; k++) if (weight[k]) sum[k] /= weight[k]
  for (const geom of geometries) {
    const attr = geom.attributes.position
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i),
        y = attr.getY(i) - 15,
        z = attr.getZ(i) + 3
      if (y <= 14) continue
      const r = Math.hypot(x, y, z)
      const body = skull(x, y, z, r)
      if (body < 52 || r < body + 0.65) continue
      // At the fringe let exposed groups of tightly coiled tips stand
      // up from the fitted skin. Retain the position of every root.
      const front = smooth(z, 26, 59) * smooth(y, 31, 62) * (1 - smooth(Math.abs(x), 42, 63))
      let lift = 0
      if (front) {
        const clump = 1 - smooth(Math.abs(x + 2), 5, 24)
        const ripple =
          0.64 * Math.sin(0.31 * x + 0.17 * z) + 0.4 * Math.cos(0.58 * x - 0.16 * y)
        const tips = amount * front * smooth(r - body, 0.85, 8.7)
        lift = tips * (1.45 + 1.8 * clump + 0.77 * ripple)
      }
      if (z >= 62) {
        if (lift) {
          const s = 1 + lift / r
          attr.setXYZ(i, x * s, 15 + y * s, z * s - 3)
        }
        continue
      }
      const a = 48 + (44 * x) / (r + y),
        b = 48 + (44 * z) / (r + y)
      const col = Math.floor(a),
        row = Math.floor(b),
        u = a - col,
        v = b - row
      const k = row * stride + col
      const thickness =
        (1 - v) * ((1 - u) * sum[k] + u * sum[k + 1]) +
        v * ((1 - u) * sum[k + stride] + u * sum[k + stride + 1])
      const side = smooth(Math.abs(x), 23, 74)
      const back = 1 - smooth(z, -94, -41)
      const blend = smooth(y, 14, 47) * (1 - smooth(z, 32, 62))
      // Reduce the excess in the bulk under each curl. Taper the
      // displacement near the skin to prevent follicle penetration.
      const gap = r - body
      const temple = side * (1 - smooth(y / r, 0.34, 0.79))
      const limit = 2.25 + temple * 6.1
      const d = Math.max(0, 0.65 * thickness + 0.35 * gap - limit)
      // The upper silhouette belongs to the crown. Let the hair
      // keep more of its measured width as it reaches the temples.
      const crown = smooth(y / r, 0.31, 0.68)
      const fit = 0.415 + side * (0.205 * crown + 0.094)
      const pack = amount * blend * fit * (1 - 0.25 * back) * Math.min(14, d)
      const room = gap - 0.65
      const move = (pack * room) / Math.pow(0.001 + pack ** 4 + room ** 4, 0.25)
      // The back half of a close cut has little photographic coverage.
      // Restore the outer bends of the curls where the earlier compaction
      // would have brought the visible tips down to the same height.
      // Keep every follicle and the measured front pinned.
      const crownFall = smooth(y / r, 0.48, 0.91) * (1 - smooth(z, -9, 21))
      const breakUp = Math.cos(x * 0.39 + z * 0.21) * Math.sin(z * 0.65 - x * 0.28)
      const tip = amount * crownFall * smooth(room, 0.8, 5.8)
      // Raise the outer bends behind the apex instead of inflating
      // the front. The angular mask is fixed on the GNM rest shape.
      const rear = (1 - smooth(z, -49, -14)) * smooth(z, -97, -62)
      const sideTip = tip * rear * (6.32 + 1.55 * breakUp)
      // Follow the curvature of the upper skull. A shallow crop
      // tends to form a shelf where the forehead turns into the dome.
      // Taper the compression through the tips, leaving roots seated.
      const pole = smooth(y / r, 0.68, 0.96)
      const leading = smooth(z, -6, 25) * (1 - smooth(z, 42, 61))
      const spread = smooth(Math.abs(x), 19, 49)
      const shoulder = spread * smooth(y, 14, 57) * (1 - smooth(z, 40, 61))
      const ridge = (1 - spread) * pole * (1 - smooth(z, -7, 18)) * smooth(z, -65, -29)
      const tips = sideTip + tip * (3.4 + 0.52 * breakUp) + lift
      const space = room + tips - move
      // Retain the leading part of the central lock in the
      // input projection. Leave its outer bends clear of the bed.
      const central = (1 - smooth(Math.abs(x), 20, 54)) * smooth(z, -6, 24)
      const preserve = 1 - 0.946 * central
      const edge = geom === geometries[2] ? smooth(space, 1.2, 6.7) : 0
      const excess = amount * preserve * (1 - 0.13 * edge) * (2.16 * pole * leading + 2.28 * shoulder)
      const taper = space * excess / Math.sqrt(0.01 + space * space + excess * excess)
      const plume =
        (0.12 * ridge + 0.41 * central * (1 - smooth(z, 41, 61))) * smooth(space, 0.9, 5.2) * amount
      const backBed = pole * smooth(-z, -32, -1) * smooth(-z, -8, 18)
      const clumps = Math.sin(0.84 * x - 0.32 * z + breakUp) * Math.cos(0.61 * z + 0.38 * x)
      const curlRelief = amount * backBed * smooth(space, 1.8, 5.2) * (1.26 * clumps - 0.26)
      const scale = 1 + (tips + plume + curlRelief - move - taper) / r
      attr.setXYZ(i, x * scale, 15 + y * scale, z * scale - 3)
    }
  }
}

// Measure the distance from the projected mask to the actual change in
// warmth along the local scalp tangent. Use this as a boundary condition on
// the leading strip only. The crown is outside the angular support.
function fitContour(layers, skull, contour, mask, view, amount, shortness, fiberNormals) {
  const { smoothstep: smooth, clamp } = T.MathUtils
  const { arch, warmth } = contour
  const strip = layers[1].attributes.position
  const buckets = Array.from({ length: 31 }, () => [])
  const color = new Float32Array(33), alpha = new Float32Array(33)
  for (let i = 0; i < strip.count; i += 2) {
    const x = strip.getX(i), y = strip.getY(i) - 15, z = strip.getZ(i) + 3
    if (Math.abs(x)>46 || y<28 || z<39) continue
    const r = Math.hypot(y,z)
    let size = 0
    for (let j=-16; j<=16; j++) {
      const c = Math.cos(j/r), s = Math.sin(j/r)
      const [u,v,d] = view.project(x,15+c*y+s*z,c*z-s*y-3)
      if (!(d>.12 && u>=0 && v>=0 && u<512 && v<512)) break
      const k = Math.floor(v)*512+Math.floor(u)
      color[size] = warmth[k]
      alpha[size++] = mask[k]
    }
    if (size !== 33) continue
    // Reject weak or isolated transitions. Both cues have to be present.
    let a=0, b=0, U=0, V=0, peak=0
    for(let j=4; j<29; ++j){
      const h = j-16
      const fall = .5*(color[j-4]+color[j-2]-color[j+2]-color[j+4])
      const taper = Math.exp(-h*h/94)
      const u = Math.max(0, fall-3)**2 * taper
      const v = Math.max(0, alpha[j+3]-alpha[j-3])**2 * taper
      peak = Math.max(peak,fall)
      a+=h*u; b+=h*v; U+=u; V+=v
    }
    if(peak<11 || U<145 || V<10000)continue
    const hue = a/U, edge = b/V
    buckets[15+Math.round(x/3)].push([Math.atan2(y,z),hue,edge])
  }
  const median = list => {
    const a = list.sort((a,b)=>a-b)
    return .5*(a[(a.length-1)>>1]+a[a.length>>1])
  }
  const samples = buckets.map(b=>b.length>=2 ?
    [0,1,2].map(j=>median(b.map(r=>r[j]))) : null)
  if(samples.filter(Boolean).length < 16) return
  // Average over several adjacent sections to suppress compression noise
  // and avoid moving a whole lock because of one bright curl.
  const profile = samples.map((_,i)=>{
    let mass=0, angle=0, hue=0, matte=0
    for(let k=Math.max(0,i-4);k<=Math.min(30,i+4);k++){
      if(!samples[k])continue
      const w=(1-((k-i)/5)**2)**2
      mass+=w
      angle+=w*samples[k][0]; hue+=w*samples[k][1]; matte+=w*samples[k][2]
    }
    if(mass<1.2)return [0,0]
    angle/=mass;hue/=mass;matte/=mass
    const side=Math.abs(3*(i-15))
    const middle=1-smooth(side,5,21)
    const flank=smooth(side,5,17)*(1-smooth(side,20,37))
    const rise=arch>0?middle:flank
    const bend=Math.min(1,Math.abs(arch)/2.6)*smooth(Math.abs(arch),.35,1.5)
    const archLift=bend*(.9 + 7.35*rise + 4.25*smooth(side,23,37) - .96*(arch>0?flank:middle))
    const mismatch=clamp(hue-matte,-4,8)
    // Keep the center of a measured high arch clear of the loose
    // turns that would otherwise extend down from their raised roots.
    // Preserve full cuts, weak estimates and the opposite curvature.
    const clearance=smooth(arch,.95,2.55)*(1-smooth(side,2,22))
    const offset=shortness*(.91*archLift+.17*hue+.10*mismatch+4.45*clearance)+(1-shortness)*(.23*archLift+.77*hue+.15*mismatch-.18)
    return [angle,clamp(offset,-3.2,8.5+3.73*clearance*shortness)*smooth(mass,1.2,2.7)]
  })
  layers[1].userData.arc=profile
  // The fitted roots move along the scalp. The red channel of the
  // occlusion map stays in the input photo. Pull its sampling coordinates
  // back by the observed travel of the front edge, in that same camera.
  const travel = new Float32Array(62)
  const central = smooth(arch, .35, 1.44) * shortness
  for (let i = 0; i < 31; ++i) {
    const x = (i - 15) * 3
    const [angle, lift] = profile[i]
    if (!lift || !angle) continue
    const y = Math.sin(angle)
    const z = Math.cos(angle)
    const base = skull(x, 100 * y, 100 * z, Math.hypot(100, x))
    if (!(base > 52 && base < 148)) continue
    const r = Math.sqrt(base * base - x * x)
    const delta = central * amount * lift * (1 - smooth(Math.abs(x), 32, 45)) / r
    const [u0, v0, d0] = view.project(x, 15 + r * y, r * z - 3)
    const [u1, v1, d1] = view.project(x, 15 + r * Math.sin(angle + delta), r * Math.cos(angle + delta) - 3)
    if (!(Math.min(d0, d1) > .12 && Math.hypot(u1 - u0, v1 - v0) < 54)) continue
    travel[2 * i] = (u0 - u1) / 512
    travel[2 * i + 1] = (v0 - v1) / 512
  }
  layers[1].userData.contactOffset = travel
  for (const geom of layers) {
    const pos=geom.attributes.position
    const fibers = geom === layers[2]
    // A curl is rooted at a single point. Apply the same rotation and
    // root translation to its entire polyline. Per-vertex stretching
    // over a moving boundary causes the exposed tip to pull apart.
    const stride = fibers ? 2 * (shortSteps+1) : 1
    for(let i=0;i<pos.count;i+=stride){
      const z=pos.getZ(i)+3
      if(z<36)continue
      const y=pos.getY(i)-15,x=pos.getX(i)
      if(y<25 || Math.abs(x)>=45)continue
      const slot=x/3+15
      const j=Math.floor(slot), t=slot-j
      const angle=(1-t)*profile[j][0]+t*profile[j+1][0]
      const lift=(1-t)*profile[j][1]+t*profile[j+1][1]
      const distance=(Math.atan2(y,z)-angle)*Math.hypot(y,z)
      const influence=smooth(z,36,58)*smooth(y,25,43)*(1-smooth(Math.abs(x),32,45))*(1-smooth(Math.abs(distance),7,36))
      if(influence<=0 || !lift)continue
      const r=Math.hypot(x,y,z)
      const base=skull(x,y,z,r)
      if(base<52)continue
      const turn=amount*influence*lift/Math.hypot(y,z)
      const c=Math.cos(turn),s=Math.sin(turn)
      const u=c*y+s*z,v=c*z-s*y
      const floor=skull(x,u,v,r)
      if(floor<52)continue
      const scale=1+(floor-base)/r
      if(!fibers){
        pos.setXYZ(i,x*scale,15+u*scale,v*scale-3)
        continue
      }
      const dx=x*(scale-1),dy=u*(scale-1),dz=v*(scale-1)
      for(let j=i; j<i+stride; ++j) {
        const ry=pos.getY(j)-15,rz=pos.getZ(j)+3
        pos.setXYZ(j,pos.getX(j)+dx,15+c*ry+s*rz+dy,c*rz-s*ry+dz-3)
        const ny=fiberNormals[3*j+1],nz=fiberNormals[3*j+2]
        fiberNormals[3*j+1]=c*ny+s*nz
        fiberNormals[3*j+2]=c*nz-s*ny
      }
    }
  }
}

// A small, seamless volume of unresolved short helices. Use millimetres
// in the undeformed groom to anchor this layer to the hair surface.
// Each turn occludes part of the next one and exposes one pale side.
// Store signed contrast with a neutral mean in the coarsest mip level.
let turns
function coilVolume() {
  const size = 64
  if (!turns) {
    const data = new Float32Array(size ** 3)
    let seed = 915186
    const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296
    // Soft splats into a periodic grid, about 0.42 mm per texel.
    function put(x, y, z, light) {
      const a = Math.floor(x),
        b = Math.floor(y),
        c = Math.floor(z)
      for (let dz = 0; dz < 2; dz++)
        for (let dy = 0; dy < 2; dy++) {
          const offset = (((c + dz) & 63) * 64 + ((b + dy) & 63)) * 64
          const w = light * (1 - Math.abs(c + dz - z)) * (1 - Math.abs(b + dy - y))
          data[offset + (a & 63)] += w * (1 - (x - a))
          data[offset + ((a + 1) & 63)] += w * (x - a)
        }
    }
    for (let i = 0; i < 2650; i++) {
      const u = Math.PI * 2 * rand()
      const s = Math.sin(u),
        c = Math.cos(u)
      const pitch = 2 * rand() - 1
      const drift = Math.sqrt(1 - pitch * pitch)
      const x = size * rand(),
        y = size * rand(),
        z = size * rand()
      const phase = 6.283 * rand(),
        radius = 1.6 + 3.4 * rand()
      const lead = 5 + 9 * rand()
      const tone = rand() - 0.5
      const spin = (rand() < 0.5 ? -1 : 1) * (6.9 + 4.1 * rand())
      for (let j = 0; j < 42; j++) {
        const t = j / 42,
          angle = phase + spin * t
        const a = Math.cos(angle),
          b = Math.sin(angle)
        const d = lead * t,
          r = radius * (0.8 + 0.36 * t)
        const l = 0.59 * tone + 0.73 * Math.sin(angle * 0.82 + 0.35)
        // The same cylindrical turn supplies its adjacent dark line.
        for (let k = 0; k < 2; k++) {
          const h = r + k * 1.68
          const flat = drift * d - pitch * b * h
          put(x + c * flat - s * a * h, y + s * flat + c * a * h, z + pitch * d + drift * b * h, k ? -l : l)
        }
      }
    }
    turns = Uint8Array.from(data, (v) => 128 + Math.round(124 * Math.tanh(v * 2.25)))
  }
  const tex = new T.Data3DTexture(turns, size, size, size)
  tex.format = T.RedFormat
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

// Give neighboring curls a shared sweep with a different reach per root.
// Work in fitted model space (mm) so the CPU and full groom use the same
// curves. Leave the separately constructed ringlets at the fringe alone.
function finishBanks(pos, sweep, uv, ringletStart, clip) {
  const smooth = T.MathUtils.smoothstep
  const a = new T.Vector3(), normal = new T.Vector3()
  const count = 2 * (shortSteps + 1)
  const previous = new T.Vector3()
  const origin = new T.Vector3(0, 15, -3)
  const last = ringletStart * count
  for (let i = 0; i < last; i += count) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2]
    const side = clip * smooth(Math.abs(x), 40, 62) * smooth(y, -5, 20) * (1 - smooth(y, 53, 91))
    if (!side) continue
    const phase = uv[2 * i] * 17.5 + uv[2 * i + 1] * 3.7
    const lane = 0.5 + 0.29 * Math.sin(0.73 * y + 0.36 * z) + 0.21 * Math.cos(0.34 * y + 0.81 * z)
    const rank = smooth(0.51 + 0.49 * Math.sin(2.1 * phase), 0.15, 1)
    const fan = (1 - 0.68 + 0.68 * lane) * rank
    const edge = smooth(z, 32, 47) * smooth(y, 13, 31)
    const hook = edge * (0.04 + 0.96 * smooth(0.5 + 0.5 * Math.cos(0.48 * x + 1.7 * phase), 0.12, 0.88))
    const reach = fan * 2.2 * side * (0.45 + 0.55 * Math.sin(phase) ** 2)
    const spread = fan * 2 * side * Math.sin(1.61 * phase)
    const width = 1 + 0.6 * hook * side + 0.46 * side * (0.35 + 0.65 * rank)
    for (let k = 0; k <= shortSteps; k++) {
      const j = i + 2 * k
      const t = k / shortSteps
      const scale = Math.sin(t * 2.33)
      a.fromArray(pos, 3 * j)
      normal.copy(a).sub(origin).normalize()
      // Subtract the wave at t=0 so every root stays in place.
      const wave = Math.sin(10 * t + phase) - Math.sin(phase)
      a.addScaledVector(normal, (reach + 2.0 * side * hook) * scale + wave * side * (0.43 * fan + 0.74 * hook))
      const arc = smooth(t, 0, 0.94) * side * 11.0 * hook
      const loop = edge * side * 1.8 * Math.sin(t * 8) * Math.cos(phase + t * 3)
      a.y += loop
      a.z += spread * t + arc * Math.abs(normal.x)
      a.x -= Math.sign(normal.x) * arc * normal.z
      // Keep tight turns continuous when an existing coil and the
      // added sweep pull in the same direction. Distances are in mm.
      if (k) {
        const length = previous.distanceTo(a)
        if (length > 4.8) a.lerp(previous, 1 - 4.8 / length)
      }
      previous.copy(a)
      for (let q = j; q < j + 2; q++) {
        a.toArray(pos, 3 * q)
        sweep[4 * q + 3] *= width
      }
    }
  }
}

// Sample the radial field fitted to GNM vertices by upperScalp. Its
// stereographic chart stores radius and support separately so missing
// vertices at the base of the skull never invent a zero-depth scalp.
function scalpMap(skull) {
  const size = 65
  const data = new Uint8Array(size * size * 2)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i - 32) / 30, v = (j - 32) / 30
      const d = u * u + v * v
      const r = skull(2 * u, 1 - d, 2 * v, 1 + d)
      const k = 2 * (j * size + i)
      data[k] = Math.round(T.MathUtils.clamp(3 * (r - 60), 0, 255))
      data[k + 1] = r ? 255 : 0
    }
  }
  const texture = new T.DataTexture(data, size, size, T.RGFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

// A tile of bundles in the tangent plane of the scalp. Resolve the
// closest strand at each texel before downsampling. Store the second
// moment of its direction so antiparallel hairs produce the same sheen.
// The texture is shared as bytes but each head owns its WebGL resource.
let reliefBytes
const width = 384

export function bakeCurls() {
  if (reliefBytes) return reliefBytes
  let state = 19770
  const random = () => (state = (Math.imul(state,1664525) + 1013904223) >>> 0) / 4294967296
  const count = width * width
  const z = new Float32Array(count).fill(-5)
  const tone = new Float32Array(count).fill(-.5)
  const out = new Uint8Array(count * 4)
  const index = (i,j) => ((j+width)%width)*width+(i+width)%width
  for (let a=0;a<490;a++) {
    const u0=width*random(), v0=width*random(), yaw=6.283*random()
    const cs=Math.cos(yaw), sn=Math.sin(yaw)
    const radius=4.3+7.6*random(), rise=3.4*random()
    const lead=13+20*random(), start=random()*6.283
    const angle=(6+6*random())*(random()>.5 ? 1 : -1)
    const slant=.23+.67*random(), color=random()-.51
    const steps=Math.ceil((radius*Math.abs(angle)+lead)*1.43)
    for (let strand=0;strand<5;strand++) {
      const r=radius*(.81+.37*random()), phase=start+.66*(random()-.5)
      const shift=5.1*(random()-.5), tilt=slant+.16*(random()-.5)
      const tint=.82*color+.78*(random()-.5)
      const base=rise+.79*(random()-.5)
      const thick=1.04+.62*random()
      for (let k=0;k<steps;k++) {
        const t=k/steps, phi=phase+angle*t
        const c=Math.cos(phi), s=Math.sin(phi)
        const along=t*lead+c*r, across=r*s*tilt+shift
        const x=u0+cs*along-sn*across, y=v0+cs*across+sn*along
        const h=base+s*1.72-.74*Math.pow(2*t-1,2)
        const da=lead-s*r*angle, db=c*r*tilt*angle
        const tx=cs*da-sn*db, ty=cs*db+sn*da
        const scale=126/(tx*tx+ty*ty+.01)
        const m=128+(tx*tx-ty*ty)*scale, n=128+2*tx*ty*scale
        const w=thick*(1-.55*t*t*t)
        for (let j=Math.ceil(y-w);j<=y+w;j++) for (let i=Math.ceil(x-w);i<=x+w;i++) {
          const d=((x-i)*(x-i)+(y-j)*(y-j))/(w*w)
          if(d>1)continue
          const q=index(i,j), level=h-.67*d
          if(level<=z[q])continue
          z[q]=level
          tone[q]=tint+.27*s-.41*d
          out[4*q+1]=m
          out[4*q+2]=n
        }
      }
    }
  }
  let sum=0
  for (let j=0;j<width;j++) for(let i=0;i<width;i++){
    const q=index(i,j)
    if(z[q]<-4){out[4*q+1]=out[4*q+2]=128}
    // Nearby higher strands shelter roots more than the outer bends.
    let blocked=0
    for(const d of [2,5,9])for(const p of [index(i-d,j),index(i+d,j),index(i,j-d),index(i,j+d)])
      blocked+=Math.min(1,Math.max(0,(z[p]-z[q])*(1.9/d)))
    const value=1.07*tone[q]+.067*z[q]-.105*blocked
    tone[q]=value
    sum+=value
    out[4*q+3]=Math.max(0,Math.min(255,Math.round(74+30*z[q])))
  }
  const mean=sum/count
  for(let i=0;i<count;i++)out[4*i]=Math.min(255,Math.max(0,Math.round(128+98*(tone[i]-mean))))
  return reliefBytes=out
}

export function bundleTexture(T) {
  const t=new T.DataTexture(bakeCurls(),width,width)
  t.wrapS=t.wrapT=T.RepeatWrapping
  t.magFilter=T.LinearFilter
  t.minFilter=T.LinearMipmapLinearFilter
  t.generateMipmaps=true
  t.needsUpdate=true
  return t
}
