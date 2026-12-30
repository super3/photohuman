"""The shape of bent legs: assets/bend.json, assets/bend.bin, blended in the browser by src/core/bend.js.   python3 tools/bake_bend.py [angles.npz]   (about two minutes; angles.npz keeps the solved legs, so that a second run only fits again)
Turning joints alone makes the front of a bent knee thin and takes the kneecap away. Here the left leg of the neutral body is a block of soft cells round stiff bones (thigh, shin, kneecap) and is bent in steps of ten degrees. In every step each cell
looks for the turn and stretch nearest to its shape that keeps its volume, and one linear system puts all cells together again (projective dynamics); calf and thigh push each other apart, and the skin resists being stretched, not being pushed together.
What the solved skin lies away from plain skinning is turned back into the rest pose and fitted by a few layers, one for each angle in KEYS, that the browser blends by straight lines between them. The right leg takes the mirrored ones. The hip bends well by its joints alone, except for one seam, see seam(). After a change of the
body's shape or weights: run this again. The bones are simple solids with sizes known from anatomy, placed by the joints; no scan or other model went into them."""
import os, sys, json, numpy as np, numba as nb, scipy.sparse as sp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import rig, bake_rig
from scipy.ndimage import label; from scipy.sparse.linalg import splu; from scipy.spatial import cKDTree; from scipy.spatial.transform import Rotation as Ro
CELL = .008; STEP = 10; KEYS = 45, 90, 115, 140; HIPS = 90, 115; LOW, HIGH = .12, .74      # metres; degrees; degrees of knee and of hip that get a layer; which part of the leg is soft, metres up
VOLUME = .75; TOUCH = .6; SKIN = 3.; ROUNDS = 50                            # how much of its volume a cell keeps; weights of contact and skin against that of a cell; rounds in each step at most
EVEN = 7, 14; FILL = 24; TAUT = 1.5; SMOOTH = .05                           # rounds of evening out up to 90 and at 140 degrees, and where skin is pushed together; how fast stretched skin loses its fine shape; how much neighbours' offsets should be alike
MOST, LEAST = .05, 3e-4                                                     # metres: no offset is larger, and what is smaller is left out
A = bake_rig.ASSETS; M = json.load(open(A + '/human.json')); F = bake_rig.File(A + '/human.bin', M); P = F.get('base').astype(float); N = len(P); J = np.r_[F.get('joints'), F.get('joints2')].astype(float); at = rig.at
W = rig.spread(F.get('skinIdx'), F.get('skinWgt')); g = F.get('rGeo').astype(int); FACES = np.concatenate([g[F.get('idx_skinHead')], g[F.get('idx_skinBody')]]).reshape(-1, 3); HIP, KNEE, FOOT = (J[at('left_' + n)] for n in ('leg', 'knee', 'foot')); AXIS = F.get('axes')[at('left_knee')][0].astype(float)
SHIN = W[:, rig.part('left', 'knee', 'foot', 'toe_base')].sum(1); LEG = W[:, rig.LEG['left']].sum(1)
S = np.where((LEG > .5) & (P[:, 1] > LOW) & (P[:, 1] < HIGH))[0]; n = len(S); P0 = P[S]; loc = np.full(N, -1); loc[S] = np.arange(n); T = loc[FACES]; T = T[(T >= 0).all(1)]      # the skin that takes part, and its triangles
E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); BOTH = np.r_[E, E[:, ::-1]]; AROUND = sp.csr_matrix((np.ones(len(BOTH)), BOTH.T), (n, n)); AROUND = sp.diags(1 / np.asarray(AROUND.sum(1)).ravel()) @ AROUND; HALF = .5 * sp.identity(n) + .5 * AROUND
turn = lambda d: Ro.from_rotvec(AXIS * np.radians(d)).as_matrix(); v = lambda *a: np.array(a, float)
def about(R, p): m = np.eye(4); m[:3, :3] = R; m[:3, 3] = p - R @ p; return m
def skinned(d):
    """Matrices that plain skinning gives the skin with the knee bent by d degrees."""
    m = about(turn(d), KNEE); s = (SHIN[S] / LEG[S])[:, None, None]; return s * m + (1 - s) * np.eye(4)
def normals(x): f = np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]); o = np.zeros_like(x); [np.add.at(o, T[:, k], f) for k in range(3)]; return o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-12)
def area(x): f = np.linalg.norm(np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]), axis=1); o = np.zeros(n); [np.add.at(o, T[:, k], f) for k in range(3)]; return o

# ---------- the soft leg ----------
@nb.njit(cache=True)
def crossings(T, lo, h, n):
    """How often a line along x has gone in and out of the skin before it reaches the middle of each cell."""
    c = np.zeros((n[0], n[1], n[2]), np.int32)
    for t in range(len(T)):
        a, b, d = T[t]; y0 = min(a[1], b[1], d[1]); y1 = max(a[1], b[1], d[1]); z0 = min(a[2], b[2], d[2]); z1 = max(a[2], b[2], d[2])
        for j in range(max(0, int((y0 - lo[1]) / h)), min(n[1], int((y1 - lo[1]) / h) + 2)):
            for k in range(max(0, int((z0 - lo[2]) / h)), min(n[2], int((z1 - lo[2]) / h) + 2)):
                y = lo[1] + (j + .5) * h + 1e-6; z = lo[2] + (k + .5) * h + 1.7e-6; q = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1])
                if abs(q) < 1e-15: continue
                u = ((y - a[1]) * (d[2] - a[2]) - (z - a[2]) * (d[1] - a[1])) / q; w = ((b[1] - a[1]) * (z - a[2]) - (b[2] - a[2]) * (y - a[1])) / q
                if u < 0 or w < 0 or u + w > 1: continue
                for i in range(max(0, int(np.ceil((a[0] + u * (b[0] - a[0]) + w * (d[0] - a[0]) - lo[0]) / h - .5))), n[0]): c[i, j, k] += 1 if q > 0 else -1
    return c
@nb.njit(cache=True, fastmath=True)
def shapes(x, cells, X, h, keep, out):
    """Each cell's corners as they would lie if it were turned and stretched without losing volume, summed up per corner."""
    out[:] = 0
    for e in range(len(cells)):
        c = np.zeros(3); C = np.zeros(3); D = np.zeros((3, 3))
        for i in cells[e]:
            for k in range(3): c[k] += x[i, k] / 8; C[k] += X[i, k] / 8
        for i in cells[e]:
            for p in range(3):
                for q in range(3): D[p, q] += (x[i, p] - c[p]) * (X[i, q] - C[q]) / (2 * h * h)
        U, s, V = np.linalg.svd(D); f = 1. if np.linalg.det(U) * np.linalg.det(V) > 0 else -1.; s[2] *= f; U[:, 2] *= f
        for k in range(3): s[k] = min(max(s[k], .35), 2.6)
        t = s.copy()
        for _ in range(4):                                                  # the nearest stretches whose product is 1
            a = t[1] * t[2]; b = t[0] * t[2]; d = t[0] * t[1]; l = (t[0] * a - 1 - a * (t[0] - s[0]) - b * (t[1] - s[1]) - d * (t[2] - s[2])) / (a * a + b * b + d * d + 1e-12); t[0] = s[0] - l * a; t[1] = s[1] - l * b; t[2] = s[2] - l * d
            for k in range(3): t[k] = min(max(t[k], .3), 3.)
        R = np.zeros((3, 3))
        for p in range(3):
            for q in range(3):
                for k in range(3): R[p, q] += U[p, k] * (1 - keep + keep * t[k]) * V[k, q]
        for i in cells[e]:
            for p in range(3):
                for q in range(3): out[i, p] += R[p, q] * (X[i, q] - C[q])
def solve():
    """The skin of the leg with the knee bent in steps, one array of places per step."""
    lo = P0.min(0) - 2 * CELL; lo[1] = LOW; m = np.ceil((np.array([P0[:, 0].max() + 2 * CELL, HIGH, P0[:, 2].max() + 2 * CELL]) - lo) / CELL).astype(int); near = P[FACES]; near = near[(W[:, rig.ARMS].sum(1)[FACES].max(1) < .3) & (near[:, :, 1].max(1) > LOW - .05) & (near[:, :, 1].min(1) < HIGH + .05)]
    full = crossings(near, lo, CELL, m) != 0; full[lo[0] + (np.arange(m[0]) + .5) * CELL < 0] = False; c = np.minimum(np.floor((P0 - lo) / CELL).astype(int), m - 1); full[tuple(c.T)] = True; piece = label(full, np.ones((3, 3, 3)))[0]; full = piece == np.bincount(piece.ravel())[1:].argmax() + 1
    corner = np.array([[i, j, k] for i in (0, 1) for j in (0, 1) for k in (0, 1)]); number = lambda c: np.ravel_multi_index((c[:, None] + corner).reshape(-1, 3).T, m + 1); used, cells = np.unique(number(np.argwhere(full)), return_inverse=True); cells = cells.reshape(-1, 8); X = np.array(np.unravel_index(used, m + 1)).T * CELL + lo; k = len(X)
    f = (P0 - lo) / CELL - c; ON = sp.csr_matrix((np.prod(np.where(corner[None] == 1, f[:, None], 1 - f[:, None]), 2).ravel(), (np.repeat(np.arange(n), 8), np.searchsorted(used, number(c)))), (n, k))      # skin as a mean of the corners around it
    # bones, seen from the knee joint: thigh with its two rollers, shin with plateau, bump below the kneecap and calf bone, kneecap
    def rod(a, b, r, r2=None): t = np.clip((X - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(X - a - t[:, None] * (b - a), axis=1) < r + ((r2 or r) - r) * t
    K = lambda x, y, z: KNEE + v(x, y, z); MID = -.003; q = X - K(MID, 0, 0); side = np.abs(q[:, 0])
    def roller(a, b, r, half, edge, thin): t = np.clip(((q[:, 1] - a[0]) * (b[0] - a[0]) + (q[:, 2] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), 0, 1); return (np.hypot(q[:, 1] - a[0] - t * (b[0] - a[0]), q[:, 2] - a[1] - t * (b[1] - a[1])) + np.clip((side - half) / edge, 0, 1) * thin < r) & (side < half + edge)
    thigh = rod(K(0, .05, .002), v(.148, .865, 0), .0165) | roller((-.001, -.003), (.003, .007), .0258, .036, .011, .006) | roller((.012, .006), (.05, .002), .0185, .014, .022, .010) | (X[:, 1] > HIGH - 1.5 * CELL)
    CAP = v(MID, .019, .0445); cap = ((((X - KNEE - CAP) @ Ro.from_rotvec([np.radians(14), 0, 0]).as_matrix()) / v(.0235, .0225, .0118)) ** 2).sum(1) < 1
    shin = ((q[:, 0] / .044) ** 2 + ((q[:, 2] + .001) / .026) ** 2 < 1) & (np.abs(q[:, 1] + .037) < .010) | rod(K(0, -.045, .008), FOOT + v(0, .02, .01), .0155, .0125) | rod(K(0, -.03, .004), K(0, -.075, .008), .021, .0155) | rod(K(MID, -.046, .022), K(MID, -.054, .02), .011) | rod(K(.034, -.042, -.012), FOOT + v(.03, 0, -.008), .009) | (X[:, 1] < LOW + 1.5 * CELL)
    bone = thigh | cap | shin; which = np.where(thigh, 0, np.where(cap, 1, 2)); held = np.where(bone)[0]; free = np.where(~bone)[0]
    def places(d):
        """Bones at d degrees. The kneecap rides round the end of the thigh faster than it tilts, and beyond a right angle it sinks between the rollers."""
        c = turn(.8 * d) @ (CAP * (1 + np.interp(d, [45, 90, 120, 140], [0, -.006, -.012, -.0155]) / np.linalg.norm(CAP))); R = turn(.64 * d); m = np.eye(4); m[:3, :3] = R; m[:3, 3] = KNEE + c - R @ (KNEE + CAP); return np.eye(4), m, about(turn(d), KNEE)
    r = np.repeat(cells, 8, 1).ravel(); c = np.tile(cells, (1, 8)).ravel(); L = sp.csr_matrix((np.tile((np.eye(8) - 1 / 8).ravel(), len(cells)), (r, c)), (k, k)); fold = (np.abs(P0[:, 1] - KNEE[1]) < .24) & (P0[:, 2] < KNEE[2] + .03); low = SHIN[S] > .5; calf, back = np.where(fold & low)[0], np.where(fold & ~low)[0]; pair = np.r_[calf, back]; ONP = ON[pair]
    D = (ON[E[:, 0]] - ON[E[:, 1]]).tocsr(); long = np.linalg.norm(P0[E[:, 0]] - P0[E[:, 1]], axis=1); L = (L + TOUCH * ONP.T @ ONP + SKIN * D.T @ D).tocsr(); lu = splu(L[free][:, free].tocsc(), permc_spec='MMD_AT_PLUS_A', options=dict(SymmetricMode=True)); LB = L[free][:, held]; print(len(cells), 'cells,', len(held), 'corners on bones,', n, 'points of the skin')
    d, near = cKDTree(X[held]).query(X, k=8); w = 1 / (d + .004) ** 3; w /= w.sum(1, keepdims=True); x = X.copy(); out = np.zeros_like(x); steps = np.arange(STEP, KEYS[-1] + 1, STEP); R = []
    for d in steps:
        B = places(d); b = np.array([B[i][:3, :3] @ p + B[i][:3, 3] for i, p in zip(which[held], X[held])]); x += (w[..., None] * (b - x[held])[near]).sum(1); x[held] = b
        for i in range(ROUNDS):
            shapes(x, cells, X, CELL, VOLUME, out); s = ON @ x; go = s[pair].copy(); no = normals(s) if i % 3 == 0 else no; l, j = cKDTree(s[back]).query(s[calf]); m = no[back][j]; deep = ((s[calf] - s[back][j]) * m).sum(1); hit = (deep < 0) & (l < .05) & ((no[calf] * m).sum(1) < -.2)
            if hit.any(): push = -m[hit] * deep[hit, None] / 2; go[np.where(hit)[0]] += push; a = np.zeros((len(back), 3)); c = np.zeros(len(back)); np.add.at(a, j[hit], -push); np.add.at(c, j[hit], 1); go[len(calf):] += a / np.maximum(c, 1)[:, None]
            e = D @ x; e *= np.minimum(1, long / np.maximum(np.linalg.norm(e, axis=1), 1e-9))[:, None]; new = lu.solve((out + TOUCH * ONP.T @ go + SKIN * D.T @ e)[free] - LB @ b); far = np.linalg.norm(new - x[free], axis=1).max(); x[free] = new
            if far < 1e-4: break
        R.append(ON @ x); print(f'{d:4d} degrees: {i + 1} rounds, last movement {far * 1e3:.2f} mm, calf and thigh touch at {hit.sum()} points', flush=True)
    return steps, np.array(R)

# ---------- what the browser gets ----------
def even(x, r, half=None):
    for _ in range(r): x = (HALF if half is None else half) @ x
    return x
def fine(p, a, q, half, both):
    """The fine shape p - a that evening out takes from the skin at rest, turned as each place has turned on the way from a to q."""
    C = np.zeros((len(p), 3, 3)); i, j = both.T; np.add.at(C, i, np.einsum('ei,ej->eij', q[j] - q[i], a[j] - a[i])); C = half @ C.reshape(-1, 9); U, _, V = np.linalg.svd(C.reshape(-1, 3, 3)); U[:, :, 2] *= np.sign(np.linalg.det(U @ V))[:, None]; return np.einsum('vij,vj->vi', U @ V, p - a)
def tidy(s, d):
    """The solved skin without the marks of the cells: evened out, then the fine shape it has at rest put back on, turned as each place has turned, and less of it where the skin is taut. Where it is pushed together it is evened out more, so a fold fills with flesh."""
    r = round(np.interp(d, [90, 140], EVEN)); a, q = even(P0, r), even(s, r)
    wide = AROUND @ np.sqrt(area(q) / area(a)); x = q + fine(P0, a, q, HALF, BOTH) * np.clip(wide ** -TAUT, .25, 1)[:, None]
    a, q = even(P0, FILL), even(s, FILL); m = even(normals(q), 4); m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-9; y = q + m * ((P0 - a) * normals(a)).sum(1, keepdims=True); t = np.clip((.8 - wide) / .3, 0, 1); t = t * t * (3 - 2 * t); t = even(np.maximum(t, AROUND @ t), 4)[:, None]; return x * (1 - t) + y * t
def fit(steps, R):
    """Offsets for the angles in KEYS that, blended by straight lines, come nearest to all steps at once: least squares, with neighbours alike where the skin says little (halfway between thigh and shin a sharp bend leaves little of an offset)."""
    k = len(KEYS); share = lambda d: np.array([np.interp(d, (0, *KEYS), np.eye(k + 1)[i + 1]) for i in range(k)]); H = np.zeros((n, 3 * k, 3 * k)); b = np.zeros((n, 3 * k)); keep = []
    for d, s in zip(steps, R): G = skinned(d); go = tidy(s, d) - np.einsum('vij,vj->vi', G[:, :3, :3], P0) - G[:, :3, 3]; m = np.einsum('k,vij->vikj', share(d), G[:, :3, :3]).reshape(n, 3, -1); H += np.einsum('vai,vaj->vij', m, m); b += np.einsum('vai,va->vi', m, go); keep.append((d, G, go))
    i, j = np.broadcast_arrays(*((np.arange(n) * 3 * k)[:, None, None] + a for a in (np.arange(3 * k)[None, :, None], np.arange(3 * k)[None, None]))); L = sp.identity(n) - AROUND; o = splu((sp.csr_matrix((H.ravel(), (i.ravel(), j.ravel()))) + sp.kron(SMOOTH * L.T @ L + 1e-3 * sp.identity(n), sp.identity(3 * k))).tocsc()).solve(b.ravel()).reshape(n, k, 3).transpose(1, 0, 2)
    ramp = lambda a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((P0[:, 1] - a) / (b - a), 0, 1)); o *= (ramp(LOW + .02, LOW + .13) * (1 - ramp(HIGH - .13, HIGH)))[None, :, None]      # runs out towards ankle and hip, so nothing shifts under shoes and at the edge of the block
    l = np.linalg.norm(o, axis=2, keepdims=True); print('largest offsets, mm:', (l.max((1, 2)) * 1e3).round(1)); o *= np.minimum(1, MOST / np.maximum(l, 1e-9)); o[l[..., 0] < LEAST] = 0
    for d, G, go in keep: e = np.linalg.norm(np.einsum('vij,vj->vi', G[:, :3, :3], np.tensordot(share(d), o, 1)) - go, axis=1) * 1e3; a = np.linalg.norm(go, axis=1) * 1e3; print(f'{d:4d} degrees: plain skinning is off by {a.max():.1f} mm at most, {a.mean():.1f} on average; with the layers {e.max():.1f} and {e.mean():.2f}')
    return o
def seam():
    """In the middle between the thighs the skin hangs on the hips alone, while two millimetres beside it goes with the legs: in a deep squat a point of one centimetre would hang down there. For a raised left thigh this narrow strip is evened out; both legs together are the sum."""
    k = np.where((LEG + W[:, rig.LEG['right']].sum(1) + W[:, 0] > .5) & (np.abs(P[:, 0]) < .12) & (P[:, 1] > .65) & (P[:, 1] < .95))[0]; p = P[k]; loc = np.full(N, -1); loc[k] = np.arange(len(k)); t = loc[FACES]; t = t[(t >= 0).all(1)]; e = np.unique(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=0); e = np.unique(np.r_[e, e[:, ::-1]], axis=0)
    H = sp.csr_matrix((np.ones(len(e)), e.T), (len(k), len(k))); H = .5 * sp.identity(len(k)) + .5 * sp.diags(1 / np.maximum(np.asarray(H.sum(1)).ravel(), 1)) @ H; r = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); here = r((.012 - np.abs(p[:, 0])) / .009) * r((p[:, 1] - .70) / .03) * r((.87 - p[:, 1]) / .04) * r((p[:, 2] + .11) / .04) * (p[:, 2] < .09); o = []
    for d in HIPS:
        m = about(Ro.from_rotvec(F.get('axes')[at('left_leg')][0].astype(float) * np.radians(d)).as_matrix(), HIP); w = LEG[k][:, None, None]; G = w * m + (1 - w) * np.eye(4); s = np.einsum('vij,vj->vi', G[:, :3, :3], p) + G[:, :3, 3]; a, q = even(p, 4, H), even(s, 4, H)
        x = np.linalg.solve(G[:, :3, :3], ((q + fine(p, a, q, H, e) - s) * here[:, None])[..., None])[..., 0]; x[np.linalg.norm(x, axis=1) < LEAST] = 0; o.append(x); print(f'seam with the thigh at {d} degrees: {np.linalg.norm(x, axis=1).max() * 1e3:.1f} mm at most')
    return k, o
def write(knee, seam):
    b = bytearray(); L = []; k, hip = seam
    for h, i, at_, d in [*((None, i + 1, S, d) for i, d in enumerate(knee)), *((i + 1, None, k, d) for i, d in enumerate(hip))]:
        scale = np.abs(d).max() / 127; q = np.round(d / scale).astype(np.int8); u = np.where(q.any(1))[0]; b += b'\0' * (len(b) % 2); a = len(b); b += at_[u].astype(np.uint16).tobytes(); L.append(dict(leg='left', mirror=True, hip=h, knee=i, out=None, scale=round(float(scale), 9), n=len(u), at=a, d=len(b))); b += q[u].tobytes()
    open(A + '/bend.bin', 'wb').write(b); json.dump(dict(format=1, stance=M['stance'], bytes=len(b), hip=[0, *HIPS], knee=[0, *KEYS], out=[0], layers=L), open(A + '/bend.json', 'w'), separators=(',', ':')); print('bend.bin', len(b), 'bytes,', len(L), 'layers of', [l['n'] for l in L], 'points')
if __name__ == '__main__':
    p = sys.argv[1] if len(sys.argv) > 1 else None
    if p and os.path.exists(p): z = np.load(p); steps, R = z['steps'], z['skin'].astype(float)
    else:
        steps, R = solve()
        if p: np.savez_compressed(p, steps=steps, skin=R.astype(np.float32))
    write(fit(steps, R), seam())
