// Local coordinates before identity fitting keep the folds registered with
// the same cartilage on every GNM v4 head. Reject the back of each pinna.
export function pinnaFrame(template, earMask, triangles) {
  const normals = new Float32Array(template.length)
  const chart = new Float32Array(template.length)
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i] * 3,
      b = triangles[i + 1] * 3,
      c = triangles[i + 2] * 3
    if (!(earMask[a / 3] || earMask[b / 3] || earMask[c / 3])) continue
    for (let j = 0; j < 3; j++) {
      const k = (j + 1) % 3,
        h = (j + 2) % 3
      const n =
        (template[b + k] - template[a + k]) * (template[c + h] - template[a + h]) -
        (template[b + h] - template[a + h]) * (template[c + k] - template[a + k])
      normals[a + j] += n
      normals[b + j] += n
      normals[c + j] += n
    }
  }
  for (let i = 0; i < template.length; i += 3) {
    const x = Math.abs(template[i]) - 78,
      z = template[i + 2] + 4
    const norm = Math.hypot(normals[i], normals[i + 1], normals[i + 2])
    const facing = (0.8 * Math.sign(template[i]) * normals[i] + 0.6 * normals[i + 2]) / (norm || 1)
    chart[i] = (0.6 * x - 0.8 * z + 24) / 48
    chart[i + 1] = -template[i + 1] / 64
    chart[i + 2] = earMask[i / 3] ? Math.min(1, Math.max(0, facing * 2.3 + 0.25)) : 0
  }
  return chart
}

// The broad helix is already part of the mesh. Add the smaller cartilage
// folds and the entrance to the ear canal as a filtered height field (mm).
export function pinnaTile() {
  const w = 192,
    h = 256
  const rgba = new Uint8Array(w * h * 4)
  const sq = (x) => x * x
  const bell = (x, y) => Math.exp(-sq(x) - sq(y))
  const byte = (x) => Math.min(255, Math.max(0, Math.round(x * 255)))
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / 4 - 24,
        y = (j + 0.5) / 4,
        k = 4 * (j * w + i)
      const canal = bell((x + 8.4 + 0.16 * (y - 31)) / 3.48, (y - 31) / 4.55)
      const tragus = bell((x + 12 - 0.31 * (y - 32)) / 2.75, (y - 32.4) / 4.2)
      const antitragus = bell((x + 3.8 + 0.46 * (y - 38)) / 3.7, (y - 38.3) / 2.3)
      const notch = bell((x + 8.5 - 0.22 * (y - 38)) / 1.65, (y - 38.2) / 3.2)
      const crus = bell((x + 5.5) / 5.15, (y - 23.55 - 0.35 * (x + 7) + 0.029 * sq(x + 7)) / 2.05)
      const ridge = 4.3 + 0.18 * (y - 25) - 0.026 * sq(y - 25)
      const arch = bell((x - ridge) / 2.44, (y - 27) / 12)
      const fork = bell((x - 4.5 - 0.37 * (y - 17)) / 1.92, (y - 16) / 6.1)
      const bowl = bell((x + 2.8) / 5.2, (y - 20.2 - 0.41 * x) / 3.4)
      const fossa = bell((x + 1.4 - 0.24 * (y - 14)) / 3.55, (y - 13.4) / 2.76)
      const groove = bell((x - 10.1 - 0.19 * (y - 21) + 0.021 * sq(y - 21)) / 1.53, (y - 21) / 12.5)
      const rim = bell((x - 14.3 - 0.16 * (y - 21) + 0.021 * sq(y - 21)) / 2.4, (y - 22) / 12.9)
      const inner = bell((x + 0.1) / 11.8, (y - 8.75 - 0.017 * sq(x - 3.7)) / 1.74)
      // Secondary folds between the antihelix, tragus and concha.
      // Keep them in the canonical chart so they follow every pose.
      const hollow = bell((x + 1 - 0.11 * (y - 34)) / 3.38, (y - 32) / 5.81)
      const lobe = bell((x + 7.2 - 0.27 * (y - 45)) / 6.1, (y - 47) / 3.04)
      const hook = bell((x + 3 + 0.1 * (y - 31)) / 2.07, (y - 29) / 4.9)
      const sidewall = bell((x + 12.6 + 0.27 * (y - 19)) / 3.25, (y - 22) / 7.2)
      const lip = bell((x - 1.1 - 0.36 * (y - 21)) / 3.04, (y - 26.9 + 0.41 * x) / 1.9)
      const innerRim = bell(
        (x - 10.8 - 0.04 * (y - 21) + 0.017 * sq(y - 21)) / 3.1,
        (y - 18.9) / 14.1,
      )
      const arc = bell((x + 3.72 - 0.053 * sq(y - 27)) / 1.79, (y - 27) / 6.62)
      const lower = bell((x + 2) / 5.6, (y - 39.5 + 0.34 * x) / 1.64)
      const height =
        1.52 * arc +
        0.58 * lower +
        1.05 * hook +
        0.56 * lip +
        0.7 * lobe +
        0.87 * sidewall -
        0.56 * hollow -
        0.51 * innerRim +
        2.1 * tragus -
        2.38 * canal +
        1.23 * antitragus -
        0.88 * notch +
        1.04 * crus +
        1.25 * arch +
        0.74 * fork -
        0.95 * bowl -
        0.75 * fossa -
        0.67 * groove +
        0.47 * rim -
        0.85 * inner
      const shade =
        0.35 * innerRim +
        0.18 * hollow +
        1.31 * canal +
        0.55 * notch +
        0.37 * bowl +
        0.255 * fossa +
        0.43 * groove +
        0.84 * inner
      rgba[k] = byte(height / 6 + 0.5)
      rgba[k + 1] = byte(shade)
      rgba[k + 2] = byte(
        0.35 * arc +
          0.38 * lower +
          0.91 * hook +
          0.38 * lip +
          0.3 * lobe +
          0.29 * sidewall +
          0.63 * rim +
          0.44 * arch +
          0.39 * antitragus +
          0.51 * tragus +
          0.69 * crus +
          0.27 * fork,
      )
      rgba[k + 3] = 255
    }
  return { rgba, w, h }
}

// The diffusion weights depend only on the GNM topology. Keep one
// field for all the heads sharing that topology, including reveal poses.
const feathered = new WeakMap()
function earField(mask, triangles) {
  const hit = feathered.get(mask)
  if (hit?.triangles === triangles) return hit.weights
  const weights = Float32Array.from(mask)
  const total = new Float32Array(mask.length),
    degree = new Uint16Array(mask.length)
  for (let j = 0; j < 24; j++) {
    total.fill(0)
    degree.fill(0)
    for (let k = 0; k < triangles.length; k += 3) {
      const a = triangles[k],
        b = triangles[k + 1],
        c = triangles[k + 2]
      total[a] += weights[b] + weights[c]
      degree[a] += 2
      total[b] += weights[a] + weights[c]
      degree[b] += 2
      total[c] += weights[a] + weights[b]
      degree[c] += 2
    }
    for (let i = 0; i < weights.length; i++)
      if (degree[i]) weights[i] = 0.28 * weights[i] + (0.72 * total[i]) / degree[i]
  }
  feathered.set(mask, { triangles, weights })
  return weights
}

// Regularize disproportionately tall fitted pinnae against the same
// side of the neutral template. Feather the attachment across the
// one-ring so the outer ear can move without detaching the sideburn.
export function pinnaSupport(rest, template, mask, triangles) {
  const spans = [[], []],
    norm = [[], []]
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const s = +(template[3 * i] > 0)
    spans[s].push(rest[3 * i + 1])
    norm[s].push(template[3 * i + 1])
  }
  const scales = spans.map((y, i) => {
    if (!y.length) return { excess: 0 }
    const bottom = Math.min(...y),
      top = Math.max(...y)
    const height = top - bottom
    const target = Math.max(...norm[i]) - Math.min(...norm[i])
    const excess = Math.max(0, Math.min(0.155, 1 - (target + 2.4) / Math.max(1, height)))
    return { excess, middle: 0.5 * (top + bottom), height }
  })
  if (!scales.some((x) => x.excess > 0)) return () => {}
  const weights = earField(mask, triangles)
  const edits = []
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] < 0.002) continue
    const index = i * 3,
      x = template[index],
      s = +(x > 0)
    const { excess, middle, height } = scales[s]
    if (!excess) continue
    const d = rest[index + 1] - middle
    const t = (2 * d) / height
    const amount = weights[i] * excess
    const round = Math.exp(-((t + 0.62) ** 2) / 0.092)
    const bow = Math.exp(-((t + 0.24) ** 2) / 0.51)
    edits.push([
      index,
      Math.sign(x) * amount * (16 * bow - 9 + 16 * round),
      -amount * (d + 2.25 - 9.65 * round),
    ])
  }
  return (pos, amount) => {
    if (!amount) return
    for (const [j, dx, dy] of edits) {
      pos[j] += amount * dx
      pos[j + 1] += amount * dy
    }
  }
}
