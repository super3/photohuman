"""Step 3a: fibres. For every muscle a smooth course v from its start (0) to its end (1) on the surface (a harmonic function between the places where it touches its bones), and the place (p, q) where the fibre through a point crosses the middle of the muscle.
Both are constant along a fibre except v, so a pattern in (p, q) drawn long in v gives streaks that run along the muscle, fan out where it fans out, and have no seam. Worked out on the source; result out/fibres.npz: v, p, q (metres), direction."""
import os; from left import *; from groups import ends; import re, scipy.sparse as sp, numba as nb
from scipy.sparse.linalg import splu; from scipy.sparse.csgraph import connected_components; from scipy.spatial import cKDTree
def cot(V, F):
    n = len(V); I, J, W = [], [], []
    for k in range(3): a, b, c = F[:, k], F[:, (k + 1) % 3], F[:, (k + 2) % 3]; u, w = V[a] - V[c], V[b] - V[c]; q = (u * w).sum(1) / np.maximum(np.linalg.norm(np.cross(u, w), axis=1), 1e-12); q = np.clip(q, .05, 10); I += [a, b]; J += [b, a]; W += [q, q]
    M = sp.coo_matrix((np.concatenate(W), (np.concatenate(I), np.concatenate(J))), (n, n)).tocsr(); return sp.diags(np.asarray(M.sum(1)).ravel()) - M, M
@nb.njit(cache=True)
def _spread(order, ip, ix, V, D, v, done, X):
    """Carries X along the fibres, from the middle outwards."""
    for i in order:
        if done[i]: continue
        s = 0.; a = np.zeros(X.shape[1]); s2 = 0.; a2 = np.zeros(X.shape[1])
        for k in range(ip[i], ip[i + 1]):
            j = ix[k]
            if not done[j]: continue
            e = V[j] - V[i]; l = np.sqrt((e * e).sum()) + 1e-9; c = (e * D[i]).sum() / l * (1. if v[i] < .5 else -1.); a2 += X[j] / l; s2 += 1 / l
            if c > .1: w = c ** 6 / l; a += w * X[j]; s += w
        if s > 0: X[i] = a / s; done[i] = True
        elif s2 > 0: X[i] = a2 / s2; done[i] = True
def main():
    V, F, C, P = load_left(); n = len(V); v = np.zeros(n); pq = np.zeros((n, 2)); D = np.zeros((n, 3)); B = [p for p in P if p['layer'] == 'skeleton']; log = []
    for p in P:
        if p['layer'] == 'skeleton': continue
        s = slice(p['v0'], p['v1']); X = V[s]; f = F[p['f0']:p['f1']] - p['v0']; L, M = cot(X, f); a, b = ends(p['name']); nc, comp = connected_components(M); val = np.zeros(len(X)); how = 0
        if b:
            def near(r): q = np.concatenate([V[o['v0']:o['v1']] for o in B if re.search(r, o['name'].lower())]); return cKDTree(np.r_[q, q * [-1, 1, 1]]).query(X)[0]
            da, db = near(a), near(b)
        for c in range(nc):
            i = np.flatnonzero(comp == c)
            if len(i) < 12: continue
            if b:
                A0 = i[(da[i] < .006) & (da[i] < db[i])]; B0 = i[(db[i] < .006) & (db[i] < da[i])]; k = max(4, len(i) // 40)
                if len(A0) < k: A0 = i[np.argsort(da[i])[:k]]
                if len(B0) < k: B0 = i[np.argsort(db[i])[:k]]
                B0 = np.setdiff1d(B0, A0)
                if not len(B0) or np.linalg.norm(X[A0].mean(0) - X[B0].mean(0)) < .25 * np.linalg.norm(np.ptp(X[i], 0)): A0 = None; how += 1
            else: ax = {'y': [0, 1, 0], '-y': [0, -1, 0], 'x': [1, 0, 0]}[a]; h = X[i] @ np.array(ax, float); k = max(4, len(i) // 60); o = np.argsort(h); A0, B0 = i[o[:k]], i[o[-k:]]
            if A0 is None: u = np.linalg.svd(X[i] - X[i].mean(0), full_matrices=False)[2][0]; h = X[i] @ u; k = max(4, len(i) // 40); o = np.argsort(h); A0, B0 = i[o[:k]], i[o[-k:]]
            fix = np.r_[A0, B0]; fv = np.r_[np.zeros(len(A0)), np.ones(len(B0))]; fr = np.setdiff1d(i, fix); x = np.zeros(len(X)); x[fix] = fv; x[fr] = splu(L[fr][:, fr].tocsc()).solve(-L[fr][:, fix] @ fv); val[i] = x[i]
        # direction: gradient on triangles, averaged to corners
        e0, e1, e2 = X[f[:, 2]] - X[f[:, 1]], X[f[:, 0]] - X[f[:, 2]], X[f[:, 1]] - X[f[:, 0]]; N = np.cross(e2, -e1); a2 = np.linalg.norm(N, axis=1, keepdims=True) + 1e-15; N /= a2; gr = (np.cross(N, e0) * val[f[:, 0], None] + np.cross(N, e1) * val[f[:, 1], None] + np.cross(N, e2) * val[f[:, 2], None]) / a2; gr /= np.linalg.norm(gr, axis=1, keepdims=True) + 1e-9
        d = np.zeros_like(X)
        for k in range(3): np.add.at(d, f[:, k], gr * a2)
        dg = np.asarray(M.astype(bool).sum(1)).ravel(); Mb = M.astype(bool).astype(float)
        for _ in range(4): d = d + Mb @ d / dg[:, None]; d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        # rank instead of value: the harmonic course is flat where a muscle is wide; ranks spread it evenly
        r = np.zeros(len(X))
        for c in range(nc): i = np.flatnonzero(comp == c); r[i] = np.argsort(np.argsort(val[i])) / max(1, len(i) - 1)
        mid = np.abs(r - .5) < .04; q = X[mid]; m0 = q.mean(0); ax = d[mid].mean(0); ax /= np.linalg.norm(ax) + 1e-9; q_ = (q - m0) - ((q - m0) @ ax)[:, None] * ax; u = np.linalg.svd(q_, full_matrices=False)[2][0]; w = np.cross(ax, u); Z = np.zeros((len(X), 2)); Z[mid] = np.c_[(X[mid] - m0) @ u, (X[mid] - m0) @ w]; done = mid.copy(); order = np.argsort(np.abs(r - .5)); Mi = M.tocsr(); _spread(order, Mi.indptr, Mi.indices, X, d, r, done, Z)
        if not done.all():        # islands that never cross the middle keep their own cross-section
            i = np.flatnonzero(~done); Z[i] = np.c_[(X[i] - m0) @ u, (X[i] - m0) @ w]
        v[s] = val; pq[s] = Z; D[s] = d; log.append((p['name'], nc, how, int((~done).sum())))
    np.savez_compressed(A + '/out/fibres.npz', v=v.astype(np.float32), pq=pq.astype(np.float32), D=D.astype(np.float32)); print(len(log), 'muscles; several pieces:', [(a, b) for a, b, c, e in log if b > 1]); print('bones did not give two ends:', [a for a, b, c, e in log if c])
if __name__ == '__main__': main()
