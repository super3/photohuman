import * as T from 'three'
import { neckDrop } from './shoulders.js'
export const modelURL = (file) =>
  window.FORMA_ASSETS?.['models/' + file] || import.meta.env.BASE_URL + 'models/' + file
export async function loadGeometry(name) {
  const res = await fetch(modelURL(name + '.mesh'))
  if (!res.ok) throw new Error('Missing geometry: ' + name)
  const bytes = await new Response(
    res.body.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
  const len = new DataView(bytes).getUint32(0, true)
  const { count, tris } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, len)))
  let offset = 4 + len
  const take = (ArrayType, n) => {
    const a = new ArrayType(bytes, offset, n)
    offset += a.byteLength
    return a
  }
  const g = new T.BufferGeometry()
  const floats = take(Float32Array, count * 6)
  const original = new Float32Array(count * 3)
  const uv = new Float32Array(count * 2)
  const ao = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    original.set(floats.subarray(i * 6, i * 6 + 3), i * 3)
    uv.set(floats.subarray(i * 6 + 3, i * 6 + 5), i * 2)
    ao[i] = floats[i * 6 + 5]
  }
  g.setAttribute(
    'position',
    new T.BufferAttribute(original.slice(), 3).setUsage(T.DynamicDrawUsage),
  )
  g.setAttribute('rest', new T.BufferAttribute(original, 3))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setAttribute('ao', new T.BufferAttribute(ao, 1))
  g.setIndex(new T.BufferAttribute(take(Uint16Array, tris * 3), 1))
  g.computeVertexNormals()
  return g
}
const loader = new T.TextureLoader()
export async function texture(name) {
  const t = await loader.loadAsync(modelURL(name + '.webp'))
  t.flipY = false
  t.anisotropy = 4
  return t
}

// Intersect each fitted GNM torso with an oblique neckline plane. The rim is
// rebuilt on identity edits, not on each breath or facial expression.
export function crewneck(skin, male) {
  const g = new T.BufferGeometry()
  const n = 160,
    segments = 56
  const pos = new T.BufferAttribute(new Float32Array((segments + 1) * (n + 1) * 3), 3)
  const uv = [],
    ao = [],
    index = []
  const path = [
    // radial extension, rise above skin, occlusion
    [-9, -5, 0.18],
    [-2, 1.2, 0.23],
    [0, 4.6, 0.38],
    [2, 6.6, 0.76],
    [4, 6.9, 1],
    [6, 5.724, 1],
    [10, 4.632, 1],
    [14, 3.3, 0.98],
    [16, 3.2, 1],
    [17, 2.7, 0.95],
    [17.7, 1.5, 0.67],
    [18.5, 1.4, 0.75],
    [19.5, 2.1, 0.9],
    [22, 2.6, 0.95],
  ]
  for (let i = 0; i <= segments; i++)
    for (let j = 0; j <= n; j++) {
      uv.push(j / n, i)
      ao.push(path[i]?.[2] ?? 1)
      if (i && j) {
        const b = i * (n + 1) + j
        index.push(b - n - 2, b, b - 1, b - n - 2, b - n - 1, b)
      }
    }
  g.setIndex(index)
  g.setAttribute('position', pos)
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('ao', new T.Float32BufferAttribute(ao, 1))
  const a = new T.Vector3(),
    b = new T.Vector3()
  const height = (p) => p.y + 158 + 0.58 * (p.z + 14)
  g.fit = (shoulderWidth = 100) => {
    const ease = 21 + 2.25 * (T.MathUtils.clamp(shoulderWidth, 88, 112) - 100)
    const rim = [],
      v = skin.attributes.rest.clone(),
      ix = skin.index.array
    for (let i = 0; i < v.array.length; i++) v.array[i] += skin.attributes.trunk.array[i]
    for (let k = 0; k < ix.length; k += 3) {
      if (v.getY(ix[k]) > -70) continue
      for (let i = 0; i < 3; i++) {
        a.fromBufferAttribute(v, ix[k + i])
        b.fromBufferAttribute(v, ix[k + ((i + 1) % 3)])
        const x = height(a),
          y = height(b)
        if (x <= 0 || y > 0) continue
        a.lerp(b, x / (x - y))
        rim.push([Math.atan2(a.x, a.z + 14), Math.hypot(a.x, a.z + 14)])
      }
    }
    for (let j = 0; j <= n; j++) {
      const angle = (j / n) * Math.PI * 2,
        s = Math.sin(angle),
        c = Math.cos(angle)
      let sum = 0,
        total = 0
      // Broaden the fit near the sternum so the knit bridges shallow hollows.
      const fall = Math.max(c, 0)
      const concentration = 41 - 24 * fall ** 4
      for (const [dir, r] of rim) {
        const w = Math.exp(concentration * (Math.cos(dir - angle) - 1))
        sum += w * r
        total += w
      }
      const radius = T.MathUtils.clamp(total > 1e-5 ? sum / total : 64, 32, 102)
      const top = -158 - 0.58 * radius * c - 3 * fall ** 10
      const points = path.map(([offset, dy]) => {
        const dr = offset * 0.85
        return new T.Vector3(
          s * (radius + dr * 1.2),
          top + dy - dr * (0.26 + 0.77 * fall ** 2),
          c * (radius + dr + 0.94 * fall) - 14,
        )
      })
      const width = male ? 1.064 : 1
      const torso = new T.CatmullRomCurve3([
        points.at(-1),
        new T.Vector3(s * (radius + 46), top - 6.9 - 30 * fall, c * (radius + 41) - 14),
        new T.Vector3(s * 154 * width, -166 - 69 * fall + 15 * Math.max(-c, 0), c * 111 - 13),
        new T.Vector3(s * 188 * width, -180.3 - 78 * fall + 9 * Math.max(-c, 0), c * 125 - 10),
        new T.Vector3(s * 218 * width, -221.2 - 86 * fall, c * 132 - 7),
        new T.Vector3(s * 240 * width, -277 - 98 * fall, c * 142 - 2),
        new T.Vector3(s * 254 * width, -371 - 99 * fall, c * 151),
        new T.Vector3(s * 267 * width, -551, c * 160),
      ])
      for (let i = 0; i <= segments; i++) {
        const t = Math.max(0, i - path.length + 1) / (segments - path.length + 1)
        const p = points[i] ?? torso.getPoint(t)
        const fold =
          T.MathUtils.smoothstep(t, 0, 0.2) *
          0.39 *
          (0.2 + 1.64 * Math.sin(t * 2.9)) *
          (Math.sin(angle * 14 + 4 * t) +
            0.42 * Math.sin(angle * 25 - 6 * t) +
            0.2 * Math.cos(angle * 39 + 8 * t))
        const drop = T.MathUtils.lerp(neckDrop(p.x), 9, T.MathUtils.smoothstep(t, 0, 0.55))
        // The yoke follows the trapezius ridge and the sleeve hangs
        // from the deltoid. Keep the fitted ribbing and collar fixed.
        const falloff = T.MathUtils.smoothstep(t, 0.04, 0.32)
        const shoulder = (1.1 - 2.8 * s) * falloff

        // Let the sleeve heads sit behind the throat. Taper to the
        // breastbone along each ring to keep the cloth convex in front.
        const arm = Math.pow(Math.abs(s), 1.62)
        const shoulderCap = T.MathUtils.smoothstep(t, 0, 0.345) * arm
        const chest = T.MathUtils.smoothstep(t, 0, 0.28)
        p.x += ease * s * shoulderCap
        p.z -= 51 * shoulderCap + chest * 6
        p.y +=
          (5 * Math.exp(-(((t - 0.225) / 0.12) ** 2)) - 6 * chest) *
          arm *
          T.MathUtils.smoothstep(t, 0, 0.09)
        const tuck = (Math.abs(p.x) - 178 + 0.05 * (-p.y - 200)) * 0.144
        const seam = -4.1 * Math.exp(-tuck * tuck) * falloff * fall
        pos.setXYZ(
          i * (n + 1) + j,
          p.x + s * fold,
          p.y - drop + 0.48 * fold + shoulder,
          p.z + c * fold + seam,
        )
      }
    }
    // Spread tension around the shoulder in both knit directions.
    // Relax only the free cloth, leaving the fitted band unchanged.
    const buf = pos.array.slice()
    const stride = 3 * (n + 1)
    for (let pass = 0; pass < 15; pass++) {
      buf.set(pos.array)
      for (let i = 14; i < 40; i++) {
        const weight = 0.235 * (1 - T.MathUtils.smoothstep(i, 31, 40))
        for (let j = 0; j <= n; j++) {
          for (let ch = 0; ch < 3; ch++) {
            const q = i * stride + j * 3 + ch
            const left = q + (j === 0 ? 3 * (n - 1) : -3)
            const right = q + (j === n ? -3 * (n - 1) : 3)
            pos.array[q] +=
              weight * (buf[left] + buf[right] + buf[q - stride] + buf[q + stride] - 4 * buf[q])
          }
        }
      }
    }
    // Even spacing around the fitted crewneck, including the side arcs.
    const track = new Float32Array(n + 1)
    const row = 5 * (n + 1)
    for (let j = 1; j <= n; j++) {
      a.fromBufferAttribute(pos, row + j - 1)
      b.fromBufferAttribute(pos, row + j)
      track[j] = track[j - 1] + a.distanceTo(b)
    }
    const tex = g.attributes.uv
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= segments; i++) tex.setX(i * (n + 1) + j, track[j] / track[n])
    tex.needsUpdate = true
    pos.needsUpdate = true
    g.computeVertexNormals()
    // Blend across the transition from the ribbed binding to the jersey.
    // Knit stretches over the chest rather than following each change of
    // curvature of the supporting rings. Keep the edge of the seam sharp.
    const fabricNormals = g.attributes.normal
    const samples = fabricNormals.array.slice()
    const blended = new T.Vector3()
    const axis = new T.Vector3()
    for (let i = path.length; i < segments - 6; ++i) {
      const strength =
        0.88 *
        T.MathUtils.smoothstep(i, path.length - 1, path.length + 3) *
        (1 - T.MathUtils.smoothstep(i, 33, 46))
      const spread = Math.min(i - path.length, 6)
      if (spread < 1 || strength < 0.001) continue
      for (let j = 0; j <= n; ++j) {
        const idx = i * (n + 1) + j
        blended.setScalar(0)
        for (let k = -spread; k <= spread; ++k) {
          axis.fromArray(samples, 3 * (idx + k * (n + 1)))
          blended.addScaledVector(axis, Math.exp(-0.048 * k * k))
        }
        axis
          .fromArray(samples, idx * 3)
          .lerp(blended.normalize(), strength)
          .normalize()
        fabricNormals.setXYZ(idx, axis.x, axis.y, axis.z)
      }
    }
    // Match the two sides of the UV seam in the center of the chest.
    const normal = g.attributes.normal
    for (let k = 0; k < pos.count; k += n + 1) {
      a.fromBufferAttribute(normal, k)
        .add(b.fromBufferAttribute(normal, k + n))
        .normalize()
      for (const id of [k, k + n]) normal.setXYZ(id, a.x, a.y, a.z)
    }
  }
  g.fit()
  return g
}

// Store a display-referred environment for inexpensive, portable trilinear blur.
export async function roomTexture(HDRLoader, source = 'loft.hdr') {
  const file = await fetch(modelURL(source))
  const hdr = new HDRLoader().setDataType(T.FloatType).parse(await file.arrayBuffer())
  const pixels = new Uint8Array(hdr.data.length)
  for (let i = 0; i < pixels.length; i++) {
    const x = hdr.data[i] * (source === 'loft.hdr' ? 1.15 : 0.79)
    pixels[i] = i % 4 === 3 ? 255 : Math.round(255 * Math.pow(x / (1 + x), 0.46))
  }
  const tex = new T.DataTexture(pixels, hdr.width, hdr.height)
  tex.userData.irradiance = diffuseRoom(hdr)
  tex.wrapS = T.RepeatWrapping
  tex.flipY = true
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}
// Project linear HDR radiance onto the first nine real spherical harmonics.
// Integrate solid angle by latitude, then apply the Lambert convolution.
// The texture used for the backdrop has already been tone mapped. Compute
// this from the floating point pixels so windows still act as light sources.
export function diffuseRoom(hdr) {
  const coeffs = new Float32Array(27)
  const basis = new Float32Array(9)
  const step = 4
  let sum = 0
  for (let i = step / 2; i < hdr.height; i += step) {
    const lat = (0.5 - (i + 0.5) / hdr.height) * Math.PI
    const y = Math.sin(lat),
      cos = Math.cos(lat)
    for (let j = step / 2; j < hdr.width; j += step) {
      const phi = ((j + 0.5) / hdr.width - 0.5) * 2 * Math.PI
      const x = Math.sin(phi) * cos,
        z = -Math.cos(phi) * cos
      // Scale the bands with their cosine kernel and squared normalization.
      basis[0] = 1
      basis[1] = 2 * x
      basis[2] = 2 * y
      basis[3] = 2 * z
      basis[4] = 3.75 * x * y
      basis[5] = 3.75 * y * z
      basis[6] = 3.75 * z * x
      basis[7] = 0.9375 * (x * x - z * z)
      basis[8] = 0.3125 * (3 * y * y - 1)
      for (let c = 0; c < 3; c++) {
        const L = Math.min(24, Math.max(0, hdr.data[(i * hdr.width + j) * 4 + c])) * cos
        for (let k = 0; k < 9; k++) coeffs[k * 3 + c] += basis[k] * L
      }
      sum += cos
    }
  }
  const mean = Math.max(0.01 * sum, (coeffs[0] + coeffs[1] + coeffs[2]) / 3)
  return coeffs.map((x) => x / mean)
}
