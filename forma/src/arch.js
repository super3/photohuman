import * as T from 'three'
const smooth = T.MathUtils.smoothstep
// The predictor projects the original expression, but the UV samples are
// indexed by rest vertex. Locating pigment on that mesh means the arch
// follows the rig even when the source already has raised eyebrows.
export function browLight(rest, projection, rgba, w, h) {
  const out = new Float32Array(rest.length / 3).fill(-1)
  for (let i = 0; i < out.length; i++) {
    const x = Math.abs(rest[3 * i]),
      y = rest[3 * i + 1]
    if (x < 3 || x > 67 || y < 4 || y > 48 || rest[3 * i + 2] < 50) continue
    for (let side = 0; side < 2; side++) {
      const j = 6 * i + side * 3
      if (projection[j + 2] < 0.4) continue
      const u = Math.floor(projection[j] * w),
        v = Math.floor(projection[j + 1] * h)
      if (u < 1 || v < 1 || u >= w - 1 || v >= h - 1) continue
      let sum = 0
      for (let row = -1; row <= 1; row++)
        for (let col = -1; col <= 1; col++) {
          const k = 4 * ((v + row) * w + u + col)
          sum += 0.31 * rgba[k] + 0.58 * rgba[k + 1] + 0.11 * rgba[k + 2]
        }
      out[i] = sum / 9
      break
    }
  }
  return out
}

// A short, curved ribbon per hair. Each node attaches to the nearest
// front-facing triangle. Adjacent samples can cross mesh edges.
export function portraitBrows(skin, rest, light) {
  const scale = (rest[6127 * 3] - rest[12255 * 3]) / 92
  const groups = []
  const index = skin.index.array
  if (scale > 0.71 && scale < 1.41)
    for (const sign of [1, -1]) {
      const origin = rest[3 * (959 + (sign === 1 ? 0 : 6128)) + 1] - 3.6
      const states = [],
        cells = new Map()
      const key = (x, y) => Math.floor(x / 5) * 100 + Math.floor(y / 5)
      const span = (x) => (sign * x) / scale
      for (let t = 0; t < index.length; t += 3) {
        const a = index[t],
          b = index[t + 1],
          c = index[t + 2]
        const x = span(rest[3 * a]),
          y = rest[3 * a + 1]
        if (x < 3 || x > 72 || y < 2 || y > 49 || rest[3 * a + 2] < 51) continue
        const u = span(rest[3 * b]) - x,
          v = rest[3 * b + 1] - y
        const r = span(rest[3 * c]) - x,
          s = rest[3 * c + 1] - y
        const det = u * s - v * r
        if (det * sign <= 1e-4) continue
        const tri = { a, b, c, x, y, u, v, r, s, det }
        for (
          let i = Math.floor((x + Math.min(0, u, r)) / 5);
          i <= Math.floor((x + Math.max(0, u, r)) / 5);
          i++
        )
          for (
            let j = Math.floor((y + Math.min(0, v, s)) / 5);
            j <= Math.floor((y + Math.max(0, v, s)) / 5);
            j++
          ) {
            const id = i * 100 + j
            if (!cells.has(id)) cells.set(id, [])
            cells.get(id).push(tri)
          }
        if (light?.[a] >= 0) states.push([x, y, light[a]])
      }
      const bind = (px, py) => {
        for (const { a, b, c, x, y, u, v, r, s, det } of cells.get(key(px, py)) || []) {
          const i = ((px - x) * s - (py - y) * r) / det
          const j = (u * (py - y) - v * (px - x)) / det
          if (i >= -1e-5 && j >= -1e-5 && i + j <= 1.00001) return [a, b, c, 1 - i - j, i, j]
        }
      }
      // Restrict the search to the supraorbital ridge. Use contrast
      // relative to nearby skin to reduce bias from side lighting.
      const arc = (x) =>
        origin + 1.27 * Math.sin((x - 21) * 0.124) - 0.018 * Math.max(0, x - 42) ** 2
      const keys = []
      for (let x = 10; x <= 60; x += 5) {
        const samples = states.filter(([u, y]) => Math.abs(u - x) < 6 && Math.abs(y - arc(x)) < 12)
        const ref = samples.filter(([, y]) => y >= arc(x) + 5)
        const skinY = ref.reduce((s, a) => s + a[2], 0) / Math.max(1, ref.length)
        let dy = 0,
          sum = 0,
          n = 0
        if (skinY > 10)
          for (const [u, y, lum] of samples) {
            const d = y - arc(x),
              w = Math.exp((-d * d) / 28 - (u - x) ** 2 / 24)
            const contrast = smooth(1 - lum / skinY, 0.04, 0.43)
            sum += contrast * w
            n += w
            dy += d * w * contrast
          }
        keys.push([dy / (1 + sum), sum / (n + 0.1)])
      }
      function value(x, c) {
        const j = T.MathUtils.clamp((x - 10) / 5, 0, 9.9999),
          i = Math.floor(j)
        const k = (r) => keys[Math.max(0, Math.min(10, r))][c]
        const s = (r) => 0.25 * (k(r - 1) + 2 * k(r) + k(r + 1))
        return T.MathUtils.lerp(s(i), s(i + 1), j - i)
      }
      if (!keys.some(([, w]) => w > 0.1)) continue
      let seed = sign === 1 ? 4171 : 8241
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      for (let i = 0; i < 389; i++) {
        const x = 12 + 40 * rand()
        const inward = 1 - smooth(x, 13, 30)
        const tail = smooth(x, 36, 54)
        const spread = 1 - 0.48 * tail
        const band = (rand() + rand() - 1) * 6.3 * spread
        const dx = (0.68 + rand() * 0.61) * (7.7 - inward * 5.4)
        const dy = 1.45 + 0.86 * inward - 1.1 * tail + 2.9 * (rand() - 0.5) - 0.56 * band
        const bend = 0.37 + rand() * 1.1
        const lift = 0.49 + rand() ** 2 * 1.43
        const radius = 0.033 + 0.055 * rand()
        const confidence = value(x, 1)
        const opacity =
          (0.34 + 0.63 * smooth(confidence, 0.035, 0.53)) *
          smooth(x, 11.7, 16.5) *
          (1 - 0.48 * tail)
        const pigment = rand()
        const nodes = []
        for (let j = 0; j <= 4; j++) {
          const u = 0.25 * j,
            q = x + u * dx
          // Reverse the upward bias of the shaft at its midpoint.
          // Sparse longer hairs reach outside the main band.
          const y =
            arc(q) +
            1.19 * value(q, 0) +
            band +
            dy * u +
            bend * Math.sin(Math.PI * u) -
            0.94 +
            (pigment < 0.15 ? 2.6 * (u - 0.3) : 0)
          const sample = bind(q, y)
          if (!sample) break
          nodes.push([
            ...sample,
            0.12 + lift * Math.sin(2.66 * u),
            radius * (1 - 0.87 * u),
            opacity,
            pigment,
          ])
        }
        if (nodes.length === 5) groups.push(...nodes)
      }
    }
  return ribbons(groups, skin)
}
function ribbons(groups, skin) {
  const g = new T.BufferGeometry(),
    ix = []
  const attr = (key, n) => {
    const a = new T.BufferAttribute(new Float32Array(groups.length * 2 * n), n)
    g.setAttribute(key, a)
    return a
  }
  const pos = attr('position', 3),
    nor = attr('normal', 3),
    sweep = attr('sweep', 4),
    uv = attr('uv', 2),
    ao = attr('ao', 1)
  g.setAttribute('rest', pos)
  const p = skin.attributes.position.array,
    n = skin.attributes.normal.array
  for (let k = 0; k < groups.length; k++) {
    const i = k * 2
    if (k % 5) ix.push(i - 2, i - 1, i, i - 1, i + 1, i)
    for (let j = i; j <= i + 1; j++) {
      uv.setXY(j, groups[k][9], groups[k][8])
      ao.setX(j, 0.7 + 0.07 * (k % 5))
    }
  }
  g.setIndex(ix)
  g.follow = () => {
    for (let k = 0; k < groups.length; k++) {
      const [a, b, c, s, t, u, h] = groups[k],
        i = k * 6
      for (let j = 0; j < 3; j++) {
        const A = 3 * a + j,
          B = 3 * b + j,
          C = 3 * c + j
        const axis = s * n[A] + t * n[B] + u * n[C]
        nor.array[i + j] = nor.array[i + j + 3] = axis
        pos.array[i + j] = pos.array[i + j + 3] = s * p[A] + t * p[B] + u * p[C] + axis * h
      }
    }
    const v = pos.array
    for (let k = 0; k < groups.length; k++) {
      const a = (k - (k % 5 === 0 ? 0 : 1)) * 6,
        b = (k + (k % 5 === 4 ? 0 : 1)) * 6
      for (let j = 0; j < 2; j++)
        sweep.setXYZW(
          k * 2 + j,
          v[b] - v[a],
          v[b + 1] - v[a + 1],
          v[b + 2] - v[a + 2],
          (j ? 1 : -1) * groups[k][7],
        )
    }
    pos.needsUpdate = nor.needsUpdate = sweep.needsUpdate = true
  }
  return g
}
