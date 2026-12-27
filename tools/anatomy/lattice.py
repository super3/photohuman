"""A lattice of cells filled with elastic matter: carries everything inside along, keeps layers in order. As-rigid-as-possible energy on the 26 neighbours of every node, solved by turns (best rotations, then conjugate gradients)."""
import numpy as np, numba as nb, scipy.sparse as sp
from scipy.sparse.linalg import cg, LinearOperator
from scipy import ndimage as nd
def trilinear(P, o, h, dim, nid):
    """Sparse rows: value at points P from node values. nid: number of a node or -1."""
    q = (P - o) / h; c = np.clip(np.floor(q).astype(int), 0, np.array(dim) - 2); f = q - c; I, W = [], []
    for k in range(8): b = np.array([k & 1, k >> 1 & 1, k >> 2]); i = c + b; I.append(nid[i[:, 0], i[:, 1], i[:, 2]]); W.append(np.prod(np.where(b, f, 1 - f), 1))
    I, W = np.stack(I, 1), np.stack(W, 1); ok = I >= 0; W = np.where(ok, W, 0); W /= np.maximum(W.sum(1, keepdims=True), 1e-9); n = len(P); return sp.csr_matrix((W[ok], (np.repeat(np.arange(n), 8).reshape(n, 8)[ok], I[ok])), (n, nid.max() + 1))
class Lattice:
    def __init__(s, occ, o, h):
        """occ: boolean cells; o: corner of cell 0; h: edge"""
        s.o, s.h = np.array(o, float), h; s.dim = tuple(np.array(occ.shape) + 1); n = np.zeros(s.dim, bool)
        for k in range(8): a, b, c = k & 1, k >> 1 & 1, k >> 2; n[a:a + occ.shape[0], b:b + occ.shape[1], c:c + occ.shape[2]] |= occ
        s.nid = np.full(s.dim, -1); s.nid[n] = np.arange(n.sum()); s.ijk = np.argwhere(n); s.X = s.o + s.ijk * h; s.n = len(s.X); s.occ = occ
        # edges between nodes that share a filled cell
        E = []
        off = [np.array([a, b, c]) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1) if (a, b, c) > (0, 0, 0)]; co = [np.array([k & 1, k >> 1 & 1, k >> 2]) for k in range(8)]; cells = np.argwhere(occ)
        for u in range(8):
            for v in range(u + 1, 8): d = co[v] - co[u]; a, b = cells + co[u], cells + co[v]; w = {1: 1., 2: .5, 3: .3}[int(np.abs(d).sum())]; E.append(np.c_[s.nid[tuple(a.T)], s.nid[tuple(b.T)], np.full(len(cells), w)])
        E = np.concatenate(E); m = sp.coo_matrix((E[:, 2], (E[:, 0].astype(int), E[:, 1].astype(int))), (s.n, s.n)).tocsr(); m = m + m.T; m.sort_indices(); s.M = m; s.L = sp.diags(np.asarray(m.sum(1)).ravel()) - m
    def embed(s, P): return trilinear(P, s.o, s.h, s.dim, s.nid)
@nb.njit(cache=True, parallel=False)
def _rot(X, x, ip, ix, w, R, it):
    """Best rotation per node (warm start, few steps of the quaternion-free polar iteration of Mueller et al.)."""
    for i in range(len(X)):
        A = np.zeros((3, 3))
        for k in range(ip[i], ip[i + 1]):
            j = ix[k]
            for a in range(3):
                for b in range(3): A[a, b] += w[k] * (x[i, a] - x[j, a]) * (X[i, b] - X[j, b])
        r = R[i].copy()
        for _ in range(it):
            o = np.zeros(3); d = 1e-12
            for c in range(3): o[0] += r[1, c] * A[2, c] - r[2, c] * A[1, c]; o[1] += r[2, c] * A[0, c] - r[0, c] * A[2, c]; o[2] += r[0, c] * A[1, c] - r[1, c] * A[0, c]; d += r[0, c] * A[0, c] + r[1, c] * A[1, c] + r[2, c] * A[2, c]
            o /= abs(d) + 1e-12; t = np.sqrt((o * o).sum())
            if t < 1e-6: break
            k = o / t; cs, sn = np.cos(t), np.sin(t); K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); r = (np.eye(3) * cs + sn * K + (1 - cs) * np.outer(k, k)) @ r
        R[i] = r
@nb.njit(cache=True)
def _rhs(X, ip, ix, w, R, out):
    for i in range(len(X)):
        for a in range(3): out[i, a] = 0
        for k in range(ip[i], ip[i + 1]):
            j = ix[k]
            for a in range(3):
                q = 0.
                for b in range(3): q += (R[i, a, b] + R[j, a, b]) * (X[i, b] - X[j, b])
                out[i, a] += .5 * w[k] * q
def solve3(Am, b, x, tol=1e-5, it=200):
    d = 1 / Am.diagonal(); pre = LinearOperator(Am.shape, matvec=lambda v: d * v.ravel()); return np.stack([cg(Am, b[:, c], x0=x[:, c], rtol=tol, maxiter=it, M=pre)[0] for c in range(3)], 1)
def arap(lat, x, cons, rounds=30, R=None, scale=1., stretch=None, say=None, sym=None):
    """cons(x) -> list of (rows, targets, weights): pulls on embedded points. sym: nodes with x = 0 stay there."""
    X = lat.X * scale; M = lat.M; R = np.tile(np.eye(3), (lat.n, 1, 1)) if R is None else R; b0 = np.empty_like(X)
    for r in range(rounds):
        _rot(X, x, M.indptr, M.indices, M.data, R, 12 if r < 3 else 5); _rhs(X, M.indptr, M.indices, M.data, R, b0); Am, b = lat.L, b0.copy()
        for B, t, w in cons(x, r): BW = B.T.multiply(w).tocsr(); Am = Am + BW @ B; b += BW @ t
        x1 = solve3(Am.tocsr(), b, x)
        if sym is not None: x1[sym, 0] = 0
        e = np.linalg.norm(x1 - x, axis=1).max() * 1e3; x = x1
        if say and r % say == 0: print('  round', r, 'largest step mm', e.round(2), flush=True)
    return x, R
def diffuse(lat, fixed, val, it=400):
    """Harmonic extension of val (n fixed nodes x k) over the lattice."""
    n = lat.n; free = np.ones(n, bool); free[fixed] = False; L = lat.L.tocsr(); Lf = L[free]; A_ = Lf[:, free]; b = -(Lf[:, ~free] @ val[np.argsort(fixed)]); d = 1 / A_.diagonal(); pre = LinearOperator(A_.shape, matvec=lambda v: d * v.ravel()); o = np.zeros((n, val.shape[1])); o[fixed] = val
    for c in range(val.shape[1]):
        if np.abs(b[:, c]).max() > 0: o[free, c] = cg(A_, b[:, c], rtol=1e-4, maxiter=it, M=pre)[0]
    return o
