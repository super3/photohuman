import * as T from 'three'

// Paired diffuse samples define a low-frequency direction and contrast.
// Use the same anatomical sites on both sides so an occluded cheek can't
// masquerade as a brighter or dimmer key. Work in display log ratios.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const median = (a) => {
  const b = a.slice().sort((v, w) => v - w)
  return b.length ? (b[b.length >> 1] + b[(b.length - 1) >> 1]) * 0.5 : 0
}
export function inferLight(rest, uv, pixels, w, h, prior) {
  const zones = [[], [], []]
  for (let i = 0; i < rest.length / 3; i++) {
    const x = rest[3 * i],
      y = rest[3 * i + 1],
      z = rest[3 * i + 2]
    if (uv[6 * i + 2] < 0.78 || z < 54 || Math.abs(x) < 15) continue
    const zone =
      y > 28 && y < 49 && Math.abs(x) < 43
        ? 0
        : y < -17 && y > -37 && Math.abs(x) > 22 && Math.abs(x) < 48
          ? 1
          : y < -9 && y > -31 && Math.abs(x) > 49
            ? 2
            : -1
    if (zone < 0) continue
    const at = (k) => {
      const u = Math.floor(uv[k] * w),
        v = Math.floor(uv[k + 1] * h)
      if (u < 0 || u >= w || v < 0 || v >= h) return 0
      const p = 4 * (u + v * w)
      return 0.28 * pixels[p] + 0.58 * pixels[p + 1] + 0.14 * pixels[p + 2]
    }
    const a = at(6 * i),
      b = at(6 * i + 3)
    if (Math.min(a, b) < 19 || Math.max(a, b) > 245) continue
    zones[zone].push(Math.sign(x) * Math.log(a / b))
  }
  const candidates = [2 * prior]
  for (let i = 0; i < 3; i++)
    if (zones[i].length >= 12) candidates.push(median(zones[i]) * [1.26, 1, 0.55][i])
  const slope = median(candidates)
  const power = clamp(Math.abs(slope) / 0.69, 0, 1)
  return {
    light: 'Photo',
    azimuth: Math.round((Math.atan(2.24 * slope) * 180) / Math.PI),
    elevation: Math.round(21 - 4 * power),
    key: Math.round(80 + 72 * power),
    fill: Math.round(65 - 35 * power),
    rim: Math.round(50 + 44 * power),
    exposure: 100,
  }
}

// Infer residual incident light in broad 3D regions. One low-resolution
// WebGL probe at the source expression measures the renderer's response,
// including the fitted pigment, ambient occlusion and the shadow map.
// Only logarithmic gains, pooled over ~15 mm patches, reach the shader.
const columns = 37,
  rows = 45
export function irradianceMap() {
  const tex = new T.DataTexture(new Uint8Array(columns * rows * 4).fill(128), columns, rows)
  tex.magFilter = tex.minFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}
// Inverse of display() in the material. The resulting ratio multiplies
// linear radiance. A small floor limits noise from poorly lit pixels.
function logRadiance(value) {
  const y = Math.pow(clamp(value, 0, 252) / 255, 1 / 0.465)
  const b = 1 - 0.82 * y
  return Math.log(0.018 + (2 * y) / (b + Math.sqrt(b * b + 0.56 * y)))
}
export function solveGains(samples, bytes) {
  const bins = Array.from({ length: columns * rows }, () => [[], [], []])
  for (const { x, y, source, probe } of samples) {
    const u = Math.round(x / 5) + 18,
      v = Math.round(y / 5) + 25
    if (u < 0 || u >= columns || v < 0 || v >= rows || source[1] < 16 || probe[1] < 16) continue
    const cell = bins[v * columns + u]
    for (let c = 0; c < 3; c++)
      cell[c].push(clamp(logRadiance(source[c]) - logRadiance(probe[c]), -1.05, 1.05))
  }
  const sites = bins
    .map((b, i) => ({
      u: i % columns,
      v: Math.floor(i / columns),
      gain: b.map(median),
      w: Math.min(1, 0.5 * b[0].length),
    }))
    .filter((s) => s.w > 0)
  for (let v = 0; v < rows; v++)
    for (let u = 0; u < columns; u++) {
      const sum = [0, 0, 0]
      const center = Math.abs(u - 18),
        height = v - 25
      const mid = center < 5 && height < 4 && height > -11
      const eye = center >= 5 && center <= 10 && height >= -1 && height <= 3
      const narrow = mid || eye
      let weight = narrow ? 0.18 : 0.28
      for (const p of sites) {
        const d = (u - p.u) ** 2 + (v - p.v) ** 2
        if (d > 16) continue
        const w = p.w * Math.exp(-(narrow ? 0.74 : 0.41) * d)
        weight += w
        for (let c = 0; c < 3; c++) sum[c] += p.gain[c] * w
      }
      for (let c = 0; c < 3; c++)
        bytes[4 * (v * columns + u) + c] = 128 + Math.round((120 * sum[c]) / weight)
    }
}
export function calibrateLight(engine, name, photo, defaults) {
  const current = engine.actors[name]
  const tex = current.parts.skin.material.uniforms.incident.value
  const span = photo.sourceCamera ? clamp(photo.image.width / photo.image.height, 0.42, 2.2) : 1
  const height = Math.round(384 / Math.max(1, span))
  const width = Math.round(height * span)
  const tile = new T.WebGLRenderTarget(width, height)
  const { renderer, camera, view, s, live } = engine
  const target = renderer.getRenderTarget(),
    aspect = camera.aspect
  const data = new Uint8Array(width * height * 4)
  const saved = { ...s },
    savedView = { ...view }
  try {
    Object.assign(s, defaults, photo.photoLight, {
      actor: name,
      source: 100,
      contact: false,
      loft: false,
      motion: 'Still',
      style: 'Match photo',
      tone: 100,
      gray: photo.fibers.gray,
      beard: photo.fibers.beard,
      hairOn: !!photo.hairMesh,
      iris: photo.iris,
      hair: photo.hairMesh?.color || '#231c19',
    })
    Object.assign(view, { distance: 0, yaw: 0, pitch: 0, zoom: 1.61, dx: 0, dy: 0 })
    engine.live = false
    camera.aspect = span
    camera.updateProjectionMatrix()
    renderer.setRenderTarget(tile)
    engine.render({}, {}, 7, photo.sourceCamera)
    renderer.readRenderTargetPixels(tile, 0, 0, width, height, data)
    const skin = current.head.skin.attributes
    const samples = [],
      point = new T.Vector3(),
      { projection: uv, rest, image, pixels } = photo
    for (let i = 0; i < skin.position.count; i++) {
      const x = rest[3 * i],
        y = rest[3 * i + 1],
        z = rest[3 * i + 2]
      if (
        uv[6 * i + 2] < 0.49 ||
        z < 45 ||
        Math.abs(x) > 75 ||
        y > 66 ||
        y < -98 ||
        skin.normal.getZ(i) < 0.135
      )
        continue
      point.fromBufferAttribute(skin.position, i).project(camera)
      const u = Math.floor((point.x * 0.5 + 0.5) * width),
        v = Math.floor((point.y * 0.5 + 0.5) * height)
      const a = Math.floor(uv[6 * i] * image.width),
        b = Math.floor(uv[6 * i + 1] * image.height)
      if (
        a < 0 ||
        a >= image.width ||
        b < 0 ||
        b >= image.height ||
        u < 0 ||
        u >= width ||
        v < 0 ||
        v >= height
      )
        continue
      const idx = 4 * (b * image.width + a),
        loc = 4 * (v * width + u)
      samples.push({
        x,
        y,
        source: pixels.subarray(idx, idx + 3),
        probe: data.subarray(loc, loc + 3),
      })
    }
    solveGains(samples, tex.image.data)
    tex.needsUpdate = true
  } finally {
    renderer.setRenderTarget(target)
    tile.dispose()
    Object.assign(s, saved)
    Object.assign(view, savedView)
    engine.live = live
    camera.aspect = aspect
    camera.updateProjectionMatrix()
  }
}
