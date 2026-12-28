import * as T from 'three'

// Displace the skin and crewneck together after fitting to the GNM cut.
// All distances are millimetres in the rest frame.
export const necklineShape = Object.freeze({ drop: 9.7, arch: 10.3, tilt: -0.06, radius: 89 })
export function neckDrop(x) {
  const { drop, arch, tilt, radius } = necklineShape
  const u = x / radius
  return drop - arch * Math.min(1, u * u) + tilt * u
}

// A top-down height field in the unrotated shirt frame. Grid samples are
// 2 mm apart, centered at the origin. Refit only when the shirt changes.
// Encode the distance down from -88 mm so linear filtering also works on
// WebGL2 devices with no floating-point texture extensions.
export const fieldSize = 224
export function collarSurface() {
  const n = fieldSize,
    data = new Uint8Array(n * n)
  const texture = new T.DataTexture(data, n, n, T.RedFormat)
  texture.minFilter = texture.magFilter = T.LinearFilter
  const top = new Float32Array(n * n)
  function fit(cloth) {
    const p = cloth.attributes.position,
      indices = cloth.index.array
    const mid = (n - 1) / 2
    top.fill(-343)
    for (let j = 0; j < indices.length; j += 3) {
      const ia = indices[j],
        ib = indices[j + 1],
        ic = indices[j + 2]
      const ax = p.getX(ia) * 0.5 + mid,
        az = p.getZ(ia) * 0.5 + mid
      const bx = p.getX(ib) * 0.5 + mid,
        bz = p.getZ(ib) * 0.5 + mid
      const cx = p.getX(ic) * 0.5 + mid,
        cz = p.getZ(ic) * 0.5 + mid
      const ay = p.getY(ia),
        by = p.getY(ib),
        cy = p.getY(ic)
      const dx = bx - ax,
        dz = bz - az,
        ex = cx - ax,
        ez = cz - az
      const det = dx * ez - dz * ex
      if (Math.abs(det) < 1e-7 || Math.max(ay, by, cy) < -343) continue
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx)))
      const x1 = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx)))
      const z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz)))
      const z1 = Math.min(n - 1, Math.floor(Math.max(az, bz, cz)))
      for (let v = z0; v <= z1; v++)
        for (let u = x0; u <= x1; u++) {
          const a = ((u - ax) * ez - (v - az) * ex) / det,
            b = ((v - az) * dx - (u - ax) * dz) / det
          if (a < -1e-6 || b < -1e-6 || a + b > 1.000001) continue
          const k = u + n * v
          top[k] = Math.max(top[k], ay + a * (by - ay) + b * (cy - ay))
        }
    }
    data.fill(255)
    // A soft clearance envelope lets strands slide over the narrow rib edge
    // and avoids sharp drops where the top surface turns vertical.
    for (let z = 2; z < n - 2; z++)
      for (let x = 2; x < n - 2; x++) {
        const k = z * n + x
        let y = top[k]
        for (let v = -2; v <= 2; v++)
          for (let u = -2; u <= 2; u++) y = Math.max(y, top[k + u + n * v] - 0.78 * (u * u + v * v))
        data[k] = Math.max(0, Math.floor(-88 - y))
      }
    texture.needsUpdate = true
  }
  return { texture, fit }
}
