"""Small triangle rasteriser: returns per-pixel triangle index (-1 = none), barycentrics and optional depth test."""
import numpy as np
def raster(p, tri, w, h, z=None):
    """p: (n,2) pixel positions, tri: (t,3), z: per-vertex depth (nearest wins) or None (last wins)."""
    idx = np.full((h, w), -1, np.int32); bc = np.zeros((h, w, 3), np.float32); zb = np.full((h, w), np.inf, np.float32); a, b, c = p[tri[:, 0]], p[tri[:, 1]], p[tri[:, 2]]
    ar = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]); lo = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); hi = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
    for t in range(len(tri)):
        x0, y0 = max(lo[t, 0], 0), max(lo[t, 1], 0); x1, y1 = min(hi[t, 0], w - 1), min(hi[t, 1], h - 1)
        if x1 < x0 or y1 < y0 or abs(ar[t]) < 1e-9: continue
        X = np.arange(x0, x1 + 1)[None] + .5; Y = np.arange(y0, y1 + 1)[:, None] + .5; A, B, C = a[t], b[t], c[t]; i = 1 / ar[t]
        u = ((B[0] - X) * (C[1] - Y) - (B[1] - Y) * (C[0] - X)) * i; v = ((C[0] - X) * (A[1] - Y) - (C[1] - Y) * (A[0] - X)) * i; s = 1 - u - v; m = (u >= -1e-4) & (v >= -1e-4) & (s >= -1e-4)
        if z is not None: d = u * z[tri[t, 0]] + v * z[tri[t, 1]] + s * z[tri[t, 2]]; m &= d < zb[y0:y1 + 1, x0:x1 + 1]
        if not m.any(): continue
        idx[y0:y1 + 1, x0:x1 + 1][m] = t; q = bc[y0:y1 + 1, x0:x1 + 1]; q[m] = np.stack([np.broadcast_to(k, m.shape)[m] for k in (u, v, s)], -1)
        if z is not None: zb[y0:y1 + 1, x0:x1 + 1][m] = d[m]
    return idx, bc, zb
