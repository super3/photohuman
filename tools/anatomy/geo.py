"""Distances to a closed surface: signed (inside negative), closest point, triangle and corner weights."""
import numpy as np, numba as nb
from scipy.spatial import cKDTree
from draw import normals
@nb.njit(cache=True, error_model='numpy')
def _cp(P, C, V, F, N, D, Q, T, B):
    for i in range(len(P)):
        best = 1e9
        for k in range(C.shape[1]):
            t = C[i, k]
            if t >= len(F): continue
            a, b, c = V[F[t, 0]], V[F[t, 1]], V[F[t, 2]]; ab = b - a; ac = c - a; ap = P[i] - a; d1 = (ab * ap).sum(); d2 = (ac * ap).sum(); u = v = 0.
            bp = P[i] - b; d3 = (ab * bp).sum(); d4 = (ac * bp).sum(); cp = P[i] - c; d5 = (ab * cp).sum(); d6 = (ac * cp).sum(); vc = d1 * d4 - d3 * d2; vb = d5 * d2 - d1 * d6; va = d3 * d6 - d5 * d4
            if d1 <= 0 and d2 <= 0: u = v = 0.
            elif d3 >= 0 and d4 <= d3: u = 1.; v = 0.
            elif d6 >= 0 and d5 <= d6: u = 0.; v = 1.
            elif vc <= 0 and d1 >= 0 and d3 <= 0: u = d1 / (d1 - d3); v = 0.
            elif vb <= 0 and d2 >= 0 and d6 <= 0: v = d2 / (d2 - d6); u = 0.
            elif va <= 0 and d4 - d3 >= 0 and d5 - d6 >= 0: v = (d4 - d3) / ((d4 - d3) + (d5 - d6)); u = 1 - v
            else: s = va + vb + vc; u = vb / s if s != 0 else 0.; v = vc / s if s != 0 else 0.
            q = a + u * ab + v * ac; e = P[i] - q; dd = np.sqrt((e * e).sum())
            if dd < best:
                best = dd; n = N[F[t, 0]] * (1 - u - v) + N[F[t, 1]] * u + N[F[t, 2]] * v; s = (n * e).sum(); D[i] = dd if s > 0 else -dd; Q[i] = q; T[i] = t; B[i, 0] = 1 - u - v; B[i, 1] = u; B[i, 2] = v
class Surface:
    def __init__(s, V, F, k=14):
        s.V, s.F, s.k = V, F.astype(np.int64), k; s.N = normals(V, F); s.tree = cKDTree(V[F].mean(1))
    def __call__(s, P):
        """-> signed distance, closest point, triangle, corner weights"""
        P = np.ascontiguousarray(P, float); n = len(P); c = s.tree.query(P, s.k, workers=2)[1].reshape(n, s.k).astype(np.int64); D, Q, T, B = np.empty(n), np.empty((n, 3)), np.empty(n, np.int64), np.empty((n, 3)); _cp(P, c, s.V, s.F, s.N, D, Q, T, B); return D, Q, T, B
    def normal(s, T, B): n = (s.N[s.F[T]] * B[..., None]).sum(1); return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
@nb.njit(cache=True)
def _cross(V, F, o, h, dim, W):
    """Signed crossings along x: W = winding number at voxel centres (closed mesh)."""
    for t in range(len(F)):
        a, b, c = V[F[t, 0]], V[F[t, 1]], V[F[t, 2]]; ay, az, by, bz, cy, cz = (a[1] - o[1]) / h - .5, (a[2] - o[2]) / h - .5, (b[1] - o[1]) / h - .5, (b[2] - o[2]) / h - .5, (c[1] - o[1]) / h - .5, (c[2] - o[2]) / h - .5; d = (by - ay) * (cz - az) - (cy - ay) * (bz - az)
        if d == 0: continue
        for j in range(max(0, int(np.ceil(min(ay, by, cy)))), min(dim[1] - 1, int(np.floor(max(ay, by, cy)))) + 1):
            for k in range(max(0, int(np.ceil(min(az, bz, cz)))), min(dim[2] - 1, int(np.floor(max(az, bz, cz)))) + 1):
                u = ((j - ay) * (cz - az) - (cy - ay) * (k - az)) / d; v = ((by - ay) * (k - az) - (j - ay) * (bz - az)) / d
                if u < 0 or v < 0 or u + v > 1: continue
                x = a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]); i = max(0, int(np.ceil((x - o[0]) / h - .5))); s = -1 if d > 0 else 1
                if i < dim[0]: W[i, j, k] += s
    for i in range(1, dim[0]):
        for j in range(dim[1]):
            for k in range(dim[2]): W[i, j, k] += W[i - 1, j, k]
class Skin:
    """The outside of a body that may run into itself (armpits, thighs, arms on the belly): only what one could touch counts as its surface, and inside is where the winding number is above zero."""
    def __init__(s, V, F, outer=None, h=.004):
        F = np.asarray(F); s.h = h; s.o = V.min(0) - 3 * h + np.array([1e-5, 2e-5, 3e-5]); s.dim = tuple(np.ceil((V.max(0) + 3 * h - s.o) / h).astype(int)); W = np.zeros(s.dim, np.int16); _cross(np.ascontiguousarray(V, float), np.ascontiguousarray(F).astype(np.int64), s.o, h, np.array(s.dim), W); s.W = W
        if outer is not None: F = F[outer[F].all(1)]
        n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; c = V[F].mean(1); out = s.wind(c + n * 1.3 * h) <= 0; s.S = Surface(V, F); full = s.S.N; s.S = Surface(V, F[out]); s.S.N = full; s.hidden = (~out).mean()
    def wind(s, P): i = np.floor((P - s.o) / s.h).astype(int); ok = ((i >= 0) & (i < np.array(s.dim))).all(1); i = np.clip(i, 0, np.array(s.dim) - 1); return np.where(ok, s.W[tuple(i.T)], 0)
    def __call__(s, P):
        d, q, t, b = s.S(P); far = np.abs(d) > 1.2 * s.h; d = np.where(far, np.abs(d) * np.where(s.wind(P) > 0, -1, 1), d); return d, q, t, b
    def normal(s, t, b): return s.S.normal(t, b)
