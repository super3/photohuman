"""Step 2: muscles between bones and skin. The whole source (left half) sits in an elastic lattice; bones pull it to where bones.py put them, the skin of our base body pushes in whatever comes nearer than MARGIN. Result: out/fit.npz with every vertex of the source in our base body."""
import os, time
from body import *; from left import load_left; from parts import segment; from geo import *; from lattice import *; from scipy.spatial import cKDTree
MARGIN = .0045; H = float(os.environ.get('H', .010)); t0 = time.time(); V, F, C, P = load_left(); Z = np.load(A + '/out/bones.npz')
SK = skin_of(BASE)
bone = np.full(len(V), -1); names = []; left = np.ones(len(V), bool)
for p in P:
    if p['layer'] == 'skeleton': q = segment(p['name']); names.append(q) if q not in names else None; bone[p['v0']:p['v1']] = names.index(q)
# ---------- cells: 5 mm voxels of all surfaces, closed and filled, then H ----------
o = V[left].min(0) - .02; o[0] = 0; hs = H / 2; dim = np.ceil((V[left].max(0) + .02 - o) / hs).astype(int); dim += dim % 2; occ = np.zeros(dim, bool); tri = F
for w in ((1, 0, 0), (0, 1, 0), (0, 0, 1), (.5, .5, 0), (0, .5, .5), (.5, 0, .5), (.34, .33, .33)): q = np.floor((np.einsum('k,nkc->nc', np.array(w), V[tri]) - o) / hs).astype(int); occ[tuple(np.clip(q, 0, dim - 1).T)] = True
occ = np.concatenate([occ[2::-1], occ]); occ = nd.binary_closing(np.pad(occ, 4), iterations=3)[4:-4, 4:-4, 4:-4][3:]
for k in range(dim[1]): occ[:, k] = nd.binary_fill_holes(np.concatenate([occ[::-1, k], occ[:, k]]))[dim[0]:]
co = occ.reshape(dim[0] // 2, 2, dim[1] // 2, 2, dim[2] // 2, 2).any((1, 3, 5)); lab, k = nd.label(co, np.ones((3, 3, 3))); print('pieces', np.bincount(lab.ravel())[1:]); lat = Lattice(co, o, H); print('cells', co.sum(), 'nodes', lat.n, 'edges', lat.M.nnz // 2, 's', round(time.time() - t0, 1), flush=True)
# ---------- bones ----------
bv = np.flatnonzero(left & (bone >= 0)); rng = np.random.default_rng(1); tgt = np.zeros_like(V); 
for i, n in enumerate(names): m = bone == i; tgt[m] = V[m] @ Z[n][:, :3].T + Z[n][:, 3]
samp = np.sort(rng.choice(bv, min(len(bv), 26000), replace=False)); BB = lat.embed(V[samp])
# start: smooth weights from the bones outwards, blended turns and places
near = cKDTree(V[bv]).query(lat.X, workers=2); fx = np.flatnonzero(near[0] < H * .8); one = np.zeros((len(fx), len(names))); one[np.arange(len(fx)), bone[bv][near[1][fx]]] = 1; W = np.clip(diffuse(lat, fx, one), 0, 1); W /= W.sum(1, keepdims=True); print('weights s', round(time.time() - t0, 1), flush=True)
def pol(M_): u, s, v = np.linalg.svd(M_); return u @ v
Q = Ro.from_matrix(np.array([pol(Z[n][:, :3]) for n in names])).as_quat(); Q *= np.sign(Q @ np.array([0, 0, 0, 1.]))[:, None]; q = W @ Q; Rs = Ro.from_quat(q).as_matrix()
TT = np.array([Z[n] for n in names]); x = np.einsum('nk,nkc->nc', W, np.einsum('kab,nb->nka', TT[:, :, :3], lat.X) + TT[:, :, 3][None])
mus = np.flatnonzero(bone < 0); ms = np.sort(rng.choice(mus, min(len(mus), 40000), replace=False)); BM = lat.embed(V[ms]); BM_all = lat.embed(V[mus])
def report(x, t):
    y = BM_all @ x; d = SK(y)[0]; print(t, 'muscle vertices outside the skin %.1f %%, worst mm %.1f, nearer than 3 mm %.1f %%' % ((d > 0).mean() * 100, d.max() * 1e3, (d > -.003).mean() * 100), '| bones off mm mean %.2f max %.1f' % (np.linalg.norm(BB @ x - tgt[samp], axis=1).mean() * 1e3, np.linalg.norm(BB @ x - tgt[samp], axis=1).max() * 1e3), 's', round(time.time() - t0, 1), flush=True)
report(x, 'start:')
fing = np.array(['_' in n for n in names])[bone[samp]]; wb = np.where(fing, .1, 6.)
def cons(x, r):
    c = [(BB, tgt[samp], wb)]
    if r >= 5:
        y = BM @ x; d, q, t, b = SK(y); a = d > -MARGIN; n = SK.normal(t, b); k = np.flatnonzero(a); c.append((BM[k], y[k] - n[k] * (d[k] + MARGIN)[:, None], np.full(len(k), min(1.5 * 1.18 ** (r - 5), 30.))))
    return c
sym = np.flatnonzero(lat.ijk[:, 0] == 0); x, R = arap(lat, x, cons, rounds=int(os.environ.get('ROUNDS', 40)), R=Rs, scale=.992, say=8, sym=sym); report(x, 'end:')
Y = np.empty_like(V); Y[mus] = BM_all @ x; Y[bv] = tgt[bv]
np.savez(A + '/out/fit0.npz', Y=Y.astype(np.float32), bone=bone, names=names)
from place import HERE; exec(open(HERE + '/last.py').read()); exec(open(HERE + '/pit.py').read())
k = bone != names.index('head'); d = SK(Y[k])[0]; print('after the last step (without the skull): outside %d of %d, worst mm %.2f, nearer than 2 mm %.2f %%' % ((d > 0).sum(), len(d), d.max() * 1e3, (d > -.002).mean() * 100)); np.savez(A + '/out/fit.npz', Y=Y.astype(np.float32), bone=bone, names=names)
