// Estimate broad source shading on the flanks of a fitted face. A median
// over the rest surface is insensitive to small moles and smile creases.
// Return two fractions of the measured skin tone for each of two regions.
// Missing and clipped regions get a neutral ratio.
export function faceShading(rest, uv, rgba, width, height, skin, field) {
  const base = 255 * (skin[0] * 0.28 + skin[1] * 0.58 + skin[2] * 0.14)
  const weights = [0.28, 0.58, 0.14]
  const zones = [[], [], [], []]
  for (let i = 0; i < rest.length / 3; i++) {
    const x = rest[i * 3],
      y = rest[i * 3 + 1],
      z = rest[i * 3 + 2]
    const side = x < 0 ? 0 : 1
    const flank = Math.abs(x) > 54 && z > 41 && z < 71 && Math.abs(y) < 12
    const shelf = Math.abs(x) > 26 && Math.abs(x) < 49 && Math.abs(y + 13) < 4 && z > 74
    if ((!flank && !shelf) || uv[6 * i + 2] < 0.32) continue
    const u = Math.floor(uv[i * 6] * width),
      v = Math.floor(uv[i * 6 + 1] * height)
    if (u < 0 || u >= width || v < 0 || v >= height) continue
    const pix = (v * width + u) * 4
    let ratio = 0
    for (let j = 0; j < 3; j++) {
      const light = 1 + 0.928 * field[i * 3 + j]
      ratio += (weights[j] * rgba[pix + j]) / (base * light)
    }
    if (Number.isFinite(ratio)) zones[side + (flank ? 0 : 2)].push(ratio)
  }
  return zones.map((values) => {
    if (values.length < 8) return 1
    values.sort((a, b) => a - b)
    const mid = values.length >> 1
    const r = (values[mid] + values[(values.length - 1) >> 1]) * 0.5
    return r < 0.34 || r > 1.1 ? 1 : r
  })
}
