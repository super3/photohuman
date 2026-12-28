// A small periodic tile of unresolved short locks. The other channel is
// the original broad color field. Model each guide as a helix with its
// axis tipped towards the surface. A pair of finer filaments follows
// with slightly different radii. Store signed contrast, so the mip chain
// averages highlights together with the occluded spaces underneath.
export function coilTile(coarse, size) {
  const field = new Float32Array(size * size)
  let seed = 3797
  const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296
  const dot = (x, y, radius, value) => {
    for (let j = Math.floor(y - radius); j <= y + radius; j++)
      for (let i = Math.floor(x - radius); i <= x + radius; i++) {
        const d = ((x - i) ** 2 + (y - j) ** 2) / (radius * radius)
        if (d >= 1) continue
        const k = ((j + size) % size) * size + ((i + size) % size)
        field[k] += (value - field[k]) * (1 - d) * 0.77
      }
  }
  for (let i = 0; i < 1760; i++) {
    const x = random() * size,
      y = random() * size,
      a = random() * Math.PI * 2,
      c = Math.cos(a),
      s = Math.sin(a),
      radius = 5.2 + random() * 11,
      tilt = 0.32 + 0.54 * random(),
      phase = random() * Math.PI * 2,
      length = 16 + random() * 32,
      sweep = 5.7 + random() * 6,
      pale = random() > 0.47,
      pigment = pale ? 0.53 + 0.47 * random() : -0.4 - 0.54 * random()
    const steps = Math.ceil((radius * sweep + length) * 1.5)
    for (let pass = -1; pass < 3; pass++) {
      const rad = radius + (pass < 1 ? 0 : random() * 5 - 2.5)
      const drift = pass < 1 ? 0 : random() * 3.8 - 1.9
      const width = pass < 0 ? 3.11 : pass === 0 ? 1.34 : 0.86
      for (let j = 0; j <= steps; j++) {
        const t = j / steps,
          angle = phase + t * sweep + drift * 0.074
        const u = t * length + Math.cos(angle) * rad + drift
        const v = Math.sin(angle) * rad * tilt + 1.4 * Math.sin(t * 5.4 + phase) + drift
        const px = x + u * c - v * s,
          py = y + v * c + u * s
        const sheen = 0.67 + 0.29 * Math.cos(angle - 0.6)
        // The returning half of the helix drops into the shadow of its
        // neighbors. Break the highlight instead of tracing a bright loop.
        const depth = 0.5 + 0.5 * Math.sin(angle + 0.83)
        const color = pass < 0 ? -0.56 : pigment * sheen * (0.37 + 0.86 * depth)
        dot(px, py + (pass === -1 ? 1.36 : 0), width * (1 - 0.31 * t), color)
      }
    }
  }
  const data = new Uint8Array(size * size * 2)
  const mean = field.reduce((a, b) => a + b, 0) / field.length
  // Removing the mean before quantization alone leaves a bias when
  // the bright tail is clipped. Distribute the lost energy over the
  // unsaturated texels before rounding to the 8-bit mip source.
  let error = 0,
    free = 0
  for (const sample of field) {
    const contrast = (sample - mean) * 166
    error -= Math.max(-128, Math.min(127, contrast))
    if (contrast > -128 && contrast < 127) free++
  }
  const center = 128 + error / Math.max(1, free)
  for (let k = 0; k < field.length; k++) {
    data[2 * k] = Math.min(255, Math.round(coarse[k] * 335))
    data[2 * k + 1] = Math.max(0, Math.min(255, Math.round(center + (field[k] - mean) * 166)))
  }
  return data
}
