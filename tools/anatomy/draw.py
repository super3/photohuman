"""Pictures: z-buffer renderer for opaque meshes with colours per corner, and a glass-like outline of the skin over them."""
import numpy as np, numba as nb, cv2
@nb.njit(cache=True)
def _zb(S, w, h, z, tri, bary):
    for t in range(len(S)):
        x0, y0, z0 = S[t, 0]; x1, y1, z1 = S[t, 1]; x2, y2, z2 = S[t, 2]; d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-12: continue
        for y in range(max(0, int(min(y0, y1, y2))), min(h - 1, int(max(y0, y1, y2)) + 1) + 1):
            for x in range(max(0, int(min(x0, x1, x2))), min(w - 1, int(max(x0, x1, x2)) + 1) + 1):
                u = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / d; v = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / d
                if u < 0 or v < 0 or u + v > 1: continue
                q = z0 + u * (z1 - z0) + v * (z2 - z0)
                if q < z[y, x]: z[y, x] = q; tri[y, x] = t; bary[y, x, 0] = u; bary[y, x, 1] = v
def normals(P, F):
    f = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); n = np.stack([sum(np.bincount(F[:, k], f[:, c], len(P)) for k in range(3)) for c in range(3)], 1); return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
class View:
    def __init__(s, yaw=0, pitch=0, c=(0, .86, 0), size=1.8, w=420, h=840, ss=2):
        a, b = np.radians(yaw), np.radians(pitch); s.d = np.array([np.sin(a) * np.cos(b), np.sin(b), np.cos(a) * np.cos(b)]); s.x = np.array([np.cos(a), 0, -np.sin(a)]); s.y = np.cross(s.d, s.x); s.c = np.array(c); s.s = ss * h / size; s.w, s.h, s.ss = w * ss, h * ss, ss
    def to(s, P): q = P - s.c; return np.stack([q @ s.x * s.s + s.w / 2, -(q @ s.y) * s.s + s.h / 2, -(q @ s.d)], 1)
    def buf(s, P, F):
        z = np.full((s.h, s.w), 1e9); t = np.full((s.h, s.w), -1, np.int64); b = np.zeros((s.h, s.w, 2)); _zb(s.to(P)[F], s.w, s.h, z, t, b); return z, t, b
    def at(s, F, t, b, X):
        """Values X per vertex, at every pixel."""
        f = F[np.maximum(t, 0)]; u, v = b[..., :1], b[..., 1:]; return X[f[..., 0]] * (1 - u - v) + X[f[..., 1]] * u + X[f[..., 2]] * v
def picture(view, P, F, col, body=None, bg=(.055, .07, .085), glass=1., N=None, keep=None, spec=.18, stripe=None):
    """P, F, col: the opaque mesh (linear colours per vertex). body = (P, F): drawn as glass outline; keep: mask of body triangles drawn as opaque skin."""
    s = view; img = np.empty((s.h, s.w, 3)); img[:] = bg; Z = np.full((s.h, s.w), 1e9); L = .55 * -s.x + .65 * s.y + .75 * s.d; L /= np.linalg.norm(L); L2 = .9 * s.x + .1 * s.y - .25 * s.d; L2 /= np.linalg.norm(L2); H = (L + s.d) / np.linalg.norm(L + s.d)
    def lit(P, F, col, N=None, sp=spec, st=None):
        z, t, b = s.buf(P, F); n = s.at(F, t, b, normals(P, F) if N is None else N); n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9; n *= np.where((n @ s.d) < 0, -1, 1)[..., None]; c = s.at(F, t, b, col)
        if st is not None: c = c * st(F, t, b, s)[..., None]
        sh = .22 + .78 * np.clip(n @ L, 0, 1) + .30 * np.clip(n @ L2, 0, 1) + .12 * np.clip(n @ s.d, 0, 1); return z, t, c * sh[..., None] + sp * (np.clip(n @ H, 0, 1) ** 28)[..., None]
    if len(F):
        z, t, c = lit(P, F, col, N, st=stripe); m = z < Z; img[m] = c[m]; Z[m] = z[m]
    if body is not None:
        BP, BF = body
        if keep is not None and keep.any():
            z, t, c = lit(BP, BF[keep], np.full((len(BP), 3), (.62, .38, .28)), sp=.05); m = z < Z; img[m] = c[m]; Z[m] = z[m]
        if glass:
            g = BF if keep is None else BF[~keep]; z, t, b = s.buf(BP, g); n = s.at(g, t, b, normals(BP, g)); n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9; f = np.clip(1 - np.abs(n @ s.d), 0, 1); a = (z < Z) * (.03 + .75 * f ** 3.2) * glass; img = img * (1 - a[..., None]) + a[..., None] * np.array([.50, .62, .72])
    o = (np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)[:, :, ::-1]; return cv2.resize(o, (s.w // s.ss, s.h // s.ss), interpolation=cv2.INTER_AREA)
def label(im, t, y=22): cv2.putText(im, t, (8, y), cv2.FONT_HERSHEY_SIMPLEX, .5, (230, 230, 230), 1, cv2.LINE_AA); return im
