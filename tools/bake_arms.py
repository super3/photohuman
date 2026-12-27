"""The shape of raised arms and bent elbows: assets/arms.json, assets/arms.bin, blended in the browser by src/core/bend.js.   python3 tools/bake_arms.py [name] [shoulder|elbow]   (about ten minutes; name-shoulder.npz and name-elbow.npz keep the solved skin, so that a second run only fits again)
Made like the shape of bent legs (tools/bake_bend.py): soft cells round stiff bones, moved in small steps, and what the solved skin lies away from plain skinning becomes a few layers of offsets in the rest pose. Shoulder: the ribs are a smooth egg over which the soft parts glide; collar bone, shoulder blade and
upper arm are held. The blade turns up by three tenths of what the arm rises above 30 degrees, the collar bone by a fifth (`_girdle` in src/motion/player.js), and the arm turns about the middle of its joint (`socket` in src/core/human.js). Which way the upper arm looks when it is raised, natural(), is the
same rule as in human.js. Elbow: upper arm with its roller, and a forearm whose elbow point goes round it. The bones are simple solids placed by hand from the joints and the skin; no scan or other model went into them. After a change of the body's shape or weights: run this again."""
import os, sys, json, numpy as np, scipy.sparse as sp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import rig, bake_rig, relief
from bake_bend import crossings, even, fine, nb, F, M, P, N, W, J, FACES, A, about, v
from scipy.ndimage import label; from scipy.sparse.linalg import splu; from scipy.spatial import cKDTree; from scipy.spatial.transform import Rotation as Ro
CELL = .007; VOLUME = .9; TOUCH = .6; SKIN = 2.; GLIDE = 1.5; STAY = .02; THICK = .2; ROUNDS = 40      # metres; as in bake_bend.py; how firmly soft parts keep their distance from the ribs, how much they mind gliding along them, and how much a muscle that pulls the arm up swells
EVEN = 7, 16; TAUT = 1.5; FILL = 24; SMOOTH = .05; MOST, LEAST = .13, 2e-4; UP = np.array([0, 1., 0]); rad = np.radians
at = rig.at; NECK, SHOULDER, ARM, ELBOW, HAND = (J[at(n)] for n in ('neck', 'left_shoulder', 'left_arm', 'left_elbow', 'left_hand')); SOCKET = ARM + v(-.010, .027, .010); HANG = (ELBOW - ARM) / np.linalg.norm(ELBOW - ARM)
UPPER = [at('left_arm'), at('left_arm_t0'), at('left_arm_t5')]; WARM = W[:, rig.ARM['left']].sum(1)

ramp = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ---------- how the bones go ----------
def way(lift, plane): a, b = rad(lift), rad(plane); return v(np.sin(a) * np.cos(b), -np.cos(a), np.sin(a) * np.sin(b))      # lift: from straight down; plane: 0 to the side, 90 to the front
def least(a, b):
    """The shortest turn from direction a to b."""
    c = np.cross(a, b); s = np.linalg.norm(c); return Ro.from_rotvec(c / max(s, 1e-12) * np.arctan2(s, a @ b))
CENTRE = way(100, 40); TO_CENTRE = least(HANG, CENTRE)
def natural(d): """How the upper arm lies when it points along d: no turn about its own length on the way from the middle of where arms go."""; return least(CENTRE, d) * TO_CENTRE
def girdle(d): m = max(0, np.arccos(np.clip(-d[1], -1, 1)) - np.pi / 6); up = min(m / 5, .42); return Ro.from_rotvec([0, -up * .5 * max(0, d[2]), up]), m
BLADE_N = np.cross(v(.142, 1.355, -.016) - v(.075, 1.385, -.068), v(.088, 1.235, -.062) - v(.075, 1.385, -.068)); BLADE_N /= np.linalg.norm(BLADE_N)
def bones(d):
    """Trunk, collar bone, shoulder blade, upper arm with the arm along d."""
    g, m = girdle(d); C = about(g.as_matrix(), SHOULDER); s = C[:3, :3] @ SOCKET + C[:3, 3]; t = lambda r: np.r_[np.c_[r.as_matrix(), s - r.as_matrix() @ SOCKET], [[0, 0, 0, 1]]]; turn = min(.3 * m, rad(42)); blade = Ro.from_rotvec([0, g.as_rotvec()[1], 0]) * Ro.from_rotvec(BLADE_N * turn * (1 if (np.cross(BLADE_N, v(.088, 1.235, -.062) - SOCKET))[0] > 0 else -1))
    return np.eye(4), C, t(blade), t(natural(d))
def skinned(S, d): """Matrices of plain skinning."""; B = bones(d); c = W[S][:, at('left_shoulder')]; a = WARM[S]; return (1 - c - a)[:, None, None] * B[0] + c[:, None, None] * B[1] + a[:, None, None] * B[3]
def go(G, x): return np.einsum('vij,vj->vi', G[:, :3, :3], x) + G[:, :3, 3]

# ---------- a piece of skin ----------
class Skin:
    def __init__(s, S):
        s.S = S; s.n = n = len(S); s.P = P[S]; loc = np.full(N, -1); loc[S] = np.arange(n); T = loc[FACES]; s.T = T = T[(T >= 0).all(1)]; s.E = E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); s.both = b = np.r_[E, E[:, ::-1]]; a = sp.csr_matrix((np.ones(len(b)), b.T), (n, n)); s.around = sp.diags(1 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)) @ a; s.half = .5 * sp.identity(n) + .5 * s.around
    def normals(s, x): T = s.T; f = np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]); o = np.zeros_like(x); [np.add.at(o, T[:, k], f) for k in range(3)]; return o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-12)
    def area(s, x): T = s.T; f = np.linalg.norm(np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]), axis=1); o = np.zeros(s.n); [np.add.at(o, T[:, k], f) for k in range(3)]; return o + 1e-12
    def tidy(s, x, r):
        """As in bake_bend.py: without the marks of the cells, with the fine shape of the skin at rest; folds are filled."""
        H = s.half; a, q = even(s.P, r, H), even(x, r, H); wide = s.around @ np.sqrt(s.area(q) / s.area(a)); y = q + fine(s.P, a, q, H, s.both) * np.clip(wide ** -TAUT, .25, 1)[:, None]
        a, q = even(s.P, FILL, H), even(x, FILL, H); m = even(s.normals(q), 4, H); m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-9; z = q + m * ((s.P - a) * s.normals(a)).sum(1, keepdims=True); t = np.clip((.75 - wide) / .35, 0, 1); t = t * t * (3 - 2 * t); t = even(np.maximum(t, s.around @ t), 4, H)[:, None]; return y * (1 - t) + z * t

# ---------- the soft block ----------
@nb.njit(cache=True, fastmath=True)
def shapes(x, cells, X, h, keep, out, grow):
    """The same as in bake_bend.py, five times as fast: stretches and directions from the 3 x 3 matrix D'D by turning its largest corner away, a few times. grow: how much wider each cell wants to be."""
    out[:] = 0; V = np.zeros((3, 3)); S = np.zeros((3, 3)); D = np.zeros((3, 3)); U = np.zeros((3, 3)); s = np.zeros(3); t = np.zeros(3); c = np.zeros(3); C = np.zeros(3)
    for e in range(len(cells)):
        c[:] = 0; C[:] = 0; D[:] = 0
        for q in range(8):
            i = cells[e, q]
            for k in range(3): c[k] += x[i, k] / 8; C[k] += X[i, k] / 8
        for q in range(8):
            i = cells[e, q]
            for a in range(3):
                for b in range(3): D[a, b] += (x[i, a] - c[a]) * (X[i, b] - C[b]) / (2 * h * h)
        for a in range(3):
            for b in range(3): S[a, b] = D[0, a] * D[0, b] + D[1, a] * D[1, b] + D[2, a] * D[2, b]; V[a, b] = 1. if a == b else 0.
        for _ in range(12):
            a, b = 0, 1
            if abs(S[0, 2]) > abs(S[a, b]): a, b = 0, 2
            if abs(S[1, 2]) > abs(S[a, b]): a, b = 1, 2
            if abs(S[a, b]) < 1e-9: break
            r = (S[b, b] - S[a, a]) / (2 * S[a, b]); g = (1. if r >= 0 else -1.) / (abs(r) + np.sqrt(r * r + 1)); co = 1 / np.sqrt(g * g + 1); si = g * co
            for k in range(3): u, w = S[k, a], S[k, b]; S[k, a] = co * u - si * w; S[k, b] = si * u + co * w
            for k in range(3): u, w = S[a, k], S[b, k]; S[a, k] = co * u - si * w; S[b, k] = si * u + co * w
            for k in range(3): u, w = V[k, a], V[k, b]; V[k, a] = co * u - si * w; V[k, b] = si * u + co * w
        lo = 0
        for k in range(3):
            s[k] = np.sqrt(max(S[k, k], 0.))
            if s[k] < s[lo]: lo = k
        a, b = (lo + 1) % 3, (lo + 2) % 3                                   # the thinnest direction comes from the other two, so that nothing is mirrored
        for k in range(3):
            U[k, a] = (D[k, 0] * V[0, a] + D[k, 1] * V[1, a] + D[k, 2] * V[2, a]) / max(s[a], 1e-9); U[k, b] = (D[k, 0] * V[0, b] + D[k, 1] * V[1, b] + D[k, 2] * V[2, b]) / max(s[b], 1e-9)
        f = V[0, lo] * (V[1, a] * V[2, b] - V[2, a] * V[1, b]) + V[1, lo] * (V[2, a] * V[0, b] - V[0, a] * V[2, b]) + V[2, lo] * (V[0, a] * V[1, b] - V[1, a] * V[0, b]); f = 1. if f > 0 else -1.
        U[0, lo] = f * (U[1, a] * U[2, b] - U[2, a] * U[1, b]); U[1, lo] = f * (U[2, a] * U[0, b] - U[0, a] * U[2, b]); U[2, lo] = f * (U[0, a] * U[1, b] - U[1, a] * U[0, b])
        d = 0.
        for k in range(3): d += U[k, lo] * (D[k, 0] * V[0, lo] + D[k, 1] * V[1, lo] + D[k, 2] * V[2, lo])
        s[lo] = d
        for k in range(3): s[k] = min(max(s[k], .35), 2.6); t[k] = s[k]
        for _ in range(4):
            a1 = t[1] * t[2]; b1 = t[0] * t[2]; d1 = t[0] * t[1]; l = (t[0] * a1 - 1 - a1 * (t[0] - s[0]) - b1 * (t[1] - s[1]) - d1 * (t[2] - s[2])) / (a1 * a1 + b1 * b1 + d1 * d1 + 1e-12); t[0] = s[0] - l * a1; t[1] = s[1] - l * b1; t[2] = s[2] - l * d1
            for k in range(3): t[k] = min(max(t[k], .3), 3.)
        for a in range(3):
            for b in range(3):
                r = 0.
                for k in range(3): r += U[a, k] * (1 - keep + keep * t[k]) * V[b, k]
                D[a, b] = r * grow[e]
        for q in range(8):
            i = cells[e, q]
            for a in range(3):
                for b in range(3): out[i, a] += D[a, b] * (X[i, b] - C[b])
@nb.njit(cache=True)
def egg(x, Y, T):
    """Where a point is seen from the ribs: 1 on them, less inside."""
    o = np.zeros(len(x)); 
    for i in range(len(x)):
        y = min(max(x[i, 1], Y[0]), Y[-1] - 1e-6); k = 0
        while y > Y[k + 1]: k += 1
        t = (y - Y[k]) / (Y[k + 1] - Y[k]); a = T[k, 0] + t * (T[k + 1, 0] - T[k, 0]); b = T[k, 1] + t * (T[k + 1, 1] - T[k, 1]); f = T[k, 2] + t * (T[k + 1, 2] - T[k, 2]); u = x[i, 0] / a; w = (x[i, 2] - (f + b) / 2) / ((f - b) / 2); o[i] = np.sqrt(u * u + w * w + 1e-12) + max(0., x[i, 1] - Y[-1]) / .02
    return o
class Block:
    """Cells filled into the skin S as it lies at `x0`; `solid(X)` says which bone holds a corner (-1: none), `hollow(X)` which cells are left out, `glides`: smooth bones over which the soft parts slide, each a field, how far from it counts, the number of its bone and a list that takes a point to where the field is given."""
    def __init__(s, skin, all0, lo, hi, solid, hollow=None, glides=(), use=None):
        s.skin = skin; x0 = all0[skin.S]; lo = np.array(lo, float); m = np.ceil((np.array(hi) - lo) / CELL).astype(int); near = all0[FACES]; k = (near[:, :, 1].max(1) > lo[1] - .05) & (near[:, :, 1].min(1) < hi[1] + .05); near = near[k if use is None else k & use]
        full = crossings(near, lo, CELL, m) != 0; mid = lambda c: lo + (c + .5) * CELL; c = np.floor((x0 - lo) / CELL).astype(int); ok = ((c >= 0) & (c < m)).all(1); full[tuple(c[ok].T)] = True; q = np.argwhere(full)
        if hollow is not None: full[tuple(q[hollow(mid(q))].T)] = False
        piece = label(full, np.ones((3, 3, 3)))[0]; full &= piece == np.bincount(piece.ravel())[1:].argmax() + 1; s.on = ok & full[tuple(np.clip(c, 0, m - 1).T)]
        corner = np.array([[i, j, k] for i in (0, 1) for j in (0, 1) for k in (0, 1)]); number = lambda c: np.ravel_multi_index((c[:, None] + corner).reshape(-1, 3).T, m + 1); used, cells = np.unique(number(np.argwhere(full)), return_inverse=True); s.cells = cells = cells.reshape(-1, 8); s.X = X = np.array(np.unravel_index(used, m + 1)).T * CELL + lo; k = len(X); f = (x0 - lo) / CELL - c
        # skin outside the block (it goes past its ends) follows the nearest corner
        w = np.prod(np.where(corner[None] == 1, f[:, None], 1 - f[:, None]), 2); w[~s.on] = 0; w[~s.on, 0] = 1; col = np.zeros((len(x0), 8), int); col[s.on] = np.searchsorted(used, number(c[s.on])).reshape(-1, 8); 
        if (~s.on).any(): col[~s.on] = cKDTree(X).query(x0[~s.on])[1][:, None]
        s.ON = sp.csr_matrix((w.ravel(), (np.repeat(np.arange(len(x0)), 8), col.ravel())), (len(x0), k)); s.x0 = x0
        s.which = solid(X); s.held = np.where(s.which >= 0)[0]; s.free = np.where(s.which < 0)[0]; r = np.repeat(cells, 8, 1).ravel(); c = np.tile(cells, (1, 8)).ravel(); L = sp.csr_matrix((np.tile((np.eye(8) - 1 / 8).ravel(), len(cells)), (r, c)), (k, k)); s.glides = []; d = np.zeros(k); inner = np.bincount(cells.ravel(), minlength=k) < 8
        for f, near, bone, home in glides: y = X @ home[:3, :3].T + home[:3, 3]; g = f(y); i = np.where(inner & (g < near) & (s.which < 0) & (d == 0))[0]; s.glides.append((f, bone, home, i, g[i])); d[i] = GLIDE + STAY
        L = L + sp.diags(d)
        s.L = L; print(len(cells), 'cells,', len(s.held), 'corners on bones,', [len(g[3]) for g in s.glides], 'that slide,', skin.n, 'points of the skin,', (~s.on).sum(), 'of them outside', flush=True)
    def solve(s, steps, places, one, two, grow=None):
        """The skin in every pose. places(p): matrices of the bones from where the block was filled. one, two: points of the skin that push each other apart. grow(p): how much wider each cell wants to be than at rest."""
        k = len(s.X); X = s.X; ON = s.ON; skin = s.skin; E = skin.E; pair = np.r_[one, two]; ONP = ON[pair]; D = (ON[E[:, 0]] - ON[E[:, 1]]).tocsr(); long = np.linalg.norm(s.x0[E[:, 0]] - s.x0[E[:, 1]], axis=1); L = (s.L + TOUCH * ONP.T @ ONP + SKIN * D.T @ D).tocsr(); lu = splu(L[s.free][:, s.free].tocsc(), permc_spec='MMD_AT_PLUS_A', options=dict(SymmetricMode=True)); LB = L[s.free][:, s.held]
        d, near = cKDTree(X[s.held]).query(X, k=8); w = 1 / (d + .004) ** 3; w /= w.sum(1, keepdims=True); home = x = X.copy(); home = home.copy(); out = np.zeros_like(x); R = []
        for p in steps:
            if p == 'again': x = home.copy(); R.append(None); continue
            B = places(p); b = np.array([B[i][:3, :3] @ q + B[i][:3, 3] for i, q in zip(s.which[s.held], X[s.held])]); x += (w[..., None] * (b - x[s.held])[near]).sum(1); x[s.held] = b
            wide = grow(p) if grow else np.ones(len(s.cells))
            for i in range(ROUNDS):
                shapes(x, s.cells, X, CELL, VOLUME, out, wide); q = ON @ x; to = q[pair].copy(); no = skin.normals(q) if i % 3 == 0 else no; hit = np.zeros(0, bool)
                if len(one):
                    l, j = cKDTree(q[two]).query(q[one]); m = no[two][j]; deep = ((q[one] - q[two][j]) * m).sum(1); hit = (deep < 0) & (l < .035) & ((no[one] * m).sum(1) < -.2)
                    if hit.any(): push = -m[hit] * deep[hit, None] / 2; to[np.where(hit)[0]] += push; a = np.zeros((len(two), 3)); c = np.zeros(len(two)); np.add.at(a, j[hit], -push); np.add.at(c, j[hit], 1); to[len(one):] += a / np.maximum(c, 1)[:, None]
                e = D @ x; e *= np.minimum(1, long / np.maximum(np.linalg.norm(e, axis=1), 1e-9))[:, None]; r = out + TOUCH * ONP.T @ to + SKIN * D.T @ e
                for f, bone, own, near_, g0 in s.glides:       # in the frame of the bone: along its surface as it likes, to and from it not at all
                    m = own @ np.linalg.inv(B[bone]); y = x[near_] @ m[:3, :3].T + m[:3, 3]; g = f(y); h = 1e-4; n = np.stack([(f(y + h * u) - g) / h for u in np.eye(3)], 1); y -= ((g - g0) / np.maximum((n * n).sum(1), 1e-9))[:, None] * n; m = np.linalg.inv(m); r[near_] += GLIDE * (y @ m[:3, :3].T + m[:3, 3]) + STAY * (X[near_] @ B[bone][:3, :3].T + B[bone][:3, 3])
                new = lu.solve(r[s.free] - LB @ b); far = np.linalg.norm(new - x[s.free], axis=1).max(); x[s.free] = new
                if far < 2e-4: break
            R.append(ON @ x); print(p, f': {i + 1} rounds, last movement {far * 1e3:.2f} mm, touch at {hit.sum()} points', flush=True)
        return R

# ---------- shoulder ----------
OPEN = 35, 0                                                                # the pose in which the block is filled: lift and plane. The arm is away from the chest there, and plain skinning still does well
RINGS = [(60, (-60, 0, 90)), (90, (0, 45, 90)), (125, (0, 90)), (165, (0, 90))]      # the poses that get a layer: for each lift its planes
PATHS = [[(a, 0) for a in (45, 60, 75, 90, 108, 125, 140, 152, 165)], [(35, 25), (35, 50), (47, 48), (60, 45), (75, 45), (90, 45), (108, 45), (125, 45), (145, 45), (165, 45)], [(35, 35), (35, 65), (40, 90), (50, 90), (60, 90), (75, 90), (90, 90), (108, 90), (125, 90), (145, 90), (165, 90)], [(90, 90), (90, 115), (110, 118), (130, 115)], [(35, -35), (38, -60), (48, -60), (60, -60)]]
def share(p):
    """How much each layer counts in a pose, as in bend.js."""
    lift, plane = p; L = [OPEN[0], *(r[0] for r in RINGS)]; h = np.interp(lift, L, np.eye(len(L))[0]) * 0 + np.array([np.interp(lift, L, e) for e in np.eye(len(L))])[1:]; return np.concatenate([h[i] * np.array([np.interp(plane, r[1], e) for e in np.eye(len(r[1]))]) for i, r in enumerate(RINGS)])
RIB_Y = np.array([1.00, 1.10, 1.15, 1.20, 1.25, 1.30, 1.35, 1.39, 1.42, 1.44]); RIBS = np.array([[.105, .112, .118, .126, .130, .126, .108, .080, .045, .02], [-.045, -.030, -.040, -.048, -.054, -.060, -.062, -.055, -.040, -.02], [.110, .115, .115, .112, .105, .092, .072, .050, .030, .01]]).T
ribs = lambda X: egg(np.ascontiguousarray(X), RIB_Y, RIBS)
def rod(X, a, b, r, r2=None): t = np.clip((X - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(X - a - t[:, None] * (b - a), axis=1) < r + ((r2 or r) - r) * t
def plate(X, a, b, c, half):
    """A flat three-cornered bone, thicker by `half` than nothing."""
    n = np.cross(b - a, c - a); n /= np.linalg.norm(n); q = X - a; h = q @ n; q = q - h[:, None] * n; M2 = np.linalg.lstsq(np.stack([b - a, c - a], 1), q.T, rcond=None)[0]; e = .05; return (np.abs(h) < half) & (M2[0] > -e) & (M2[1] > -e) & (M2.sum(0) < 1 + e)
def shoulder():
    along = (P - SOCKET) @ HANG; S = np.where((P[:, 1] > 1.03) & (P[:, 1] < 1.465) & (P[:, 0] > -.012) & ((WARM < .5) | (along < .215)) & (WARM + W[:, at('left_shoulder')] + W[:, :6].sum(1) > .9))[0]; skin = Skin(S); d0 = way(*OPEN); B0 = bones(d0); G0 = skinned(np.arange(N), d0); all0 = go(G0, P); back = np.linalg.inv(B0[3])
    def upper(H):
        """Metres from the ball of the upper arm and the shaft below it: the muscle that lies over them is fixed only halfway down."""
        q = H - SOCKET - v(.004, 0, .001); t = np.clip(q @ HANG, 0, .115); return np.minimum(np.linalg.norm(q, axis=1) - .0265, np.linalg.norm(q - t[:, None] * HANG, axis=1) - .0125 - .008 * np.exp(-t / .02))
    def end(H): t = (H - SOCKET) @ HANG; return np.where(np.linalg.norm(H - SOCKET - t[:, None] * HANG, axis=1) < .075, t, 0)      # how far down the upper arm
    def solid(X):
        o = np.full(len(X), -1); H = X @ back[:3, :3].T + back[:3, 3]; o[rod(X, v(.022, 1.395, .058), v(.085, 1.414, .030), .0062) | rod(X, v(.085, 1.414, .030), v(.152, 1.408, -.004), .0062)] = 1
        o[plate(X, v(.075, 1.385, -.068), v(.088, 1.235, -.062), v(.140, 1.355, -.016), .0045) | rod(X, v(.070, 1.345, -.074), v(.125, 1.382, -.064), .005) | rod(X, v(.125, 1.382, -.064), v(.164, 1.398, -.040), .005) | rod(X, v(.164, 1.398, -.040), v(.166, 1.406, -.008), .0062)] = 2
        o[rod(H, SOCKET + HANG * .105 + v(.004, 0, 0), ELBOW, .0135, .0105) | (end(H) > .20)] = 3; o[(X[:, 0] < .6 * CELL) | (X[:, 1] < 1.035) | (X[:, 1] > 1.458) & (X[:, 0] < .075)] = 0; return o
    b = Block(skin, all0, (0, 1.025, -.13), (.36, 1.475, .19), solid, lambda X: (ribs(X) < 1) & (X[:, 0] > .012) | (upper(X @ back[:3, :3].T + back[:3, 3]) < 0) & ((X @ back[:3, :3].T + back[:3, 3] - SOCKET) @ HANG < .10) | (end(X @ back[:3, :3].T + back[:3, 3]) > .235), [(ribs, 1.22, 0, np.eye(4)), (upper, .008, 3, back)])
    a = WARM[S]; near = np.linalg.norm(skin.P - v(.155, 1.30, 0), axis=1) < .16; one = np.where(near & (a > .5))[0]; two = np.where(near & (a <= .5) & (skin.P[:, 1] < 1.40))[0]; inv = [np.linalg.inv(m) for m in B0]; steps = []
    for p in PATHS: steps += ['again', *p]
    # the muscle over the joint: it pulls the arm up and gets thicker while it does
    H = b.X[b.cells].mean(1) @ back[:3, :3].T + back[:3, 3] - SOCKET; t = H @ HANG; out = H - np.maximum(t, 0)[:, None] * HANG; far = np.linalg.norm(out, axis=1); cap = ramp(out @ v(.86, .5, 0) / np.maximum(far, 1e-6), -.25, .35) * (1 - ramp(t, .06, .14)) * (1 - ramp(far, .062, .075))
    R = b.solve(steps, lambda p: [m @ i for m, i in zip(bones(way(*p)), inv)], one, two, lambda p: (1 + THICK * ramp(p[0], 40, 110) * cap) ** (1 / 3)); return S, [p for p in steps if p != 'again'], np.array([r for r in R if r is not None])

# ---------- elbow ----------
ELBOWS = 45, 90, 125; AXIS = F.get('axes')[at('left_elbow')][0].astype(float); FORE = [at('left_elbow'), at('left_elbow_t5'), at('left_elbow_t10')] + rig.part('left', 'hand')
def forearm(a): return about(Ro.from_rotvec(AXIS * rad(a)).as_matrix(), ELBOW)
def bent(S, a): w = (W[S][:, FORE].sum(1) / WARM[S])[:, None, None]; return w * forearm(a) + (1 - w) * np.eye(4)
def elbow():
    u = HANG; w = (HAND - ELBOW) / np.linalg.norm(HAND - ELBOW); f = np.cross(AXIS, u); f /= np.linalg.norm(f); g = np.cross(AXIS, w); g /= np.linalg.norm(g); q = P - ELBOW; down = np.where(q @ (u + w) > 0, q @ w, q @ u); S = np.where((WARM > .99) & (np.abs(down) < .13))[0]; skin = Skin(S)
    K = lambda side, up, front, d=u, n=f: ELBOW + AXIS * side - d * up + n * front                  # to the middle of the body, up the arm, to the front
    L = lambda side, down, front: K(side, -down, front, w, g)
    def solid(X):
        o = np.full(len(X), -1); q = X - ELBOW; t = np.where(q @ (u + w) > 0, q @ w, q @ u)
        o[rod(X, K(0, .14, -.001), K(0, .03, 0), .0105) | rod(X, K(0, .045, 0), K(.031, .008, -.004), .009, .0075) | rod(X, K(0, .045, 0), K(-.029, .008, -.001), .009, .0070) | rod(X, K(.017, 0, .002), K(-.021, 0, .002), .0112)] = 0
        o[rod(X, K(0, .009, -.019), L(.003, .02, -.017), .0085) | rod(X, L(.003, .02, -.017), L(.012, .14, -.012), .0085, .0065) | rod(X, L(-.019, .016, .002), L(-.019, .028, .002), .0105) | rod(X, L(-.018, .03, .002), L(-.018, .14, .002), .0072)] = 1; o[t < -.115] = 0; o[t > .115] = 1; return o
    lo, hi = skin.P.min(0) - .02, skin.P.max(0) + .02; use = WARM[FACES].min(1) > .9; b = Block(skin, P, lo, hi, solid, None, (), use); fold = (skin.P - ELBOW) @ f > -.012; low = W[S][:, FORE].sum(1) > .5; steps = list(range(10, 131, 10)); R = b.solve(steps, lambda a: [np.eye(4), forearm(a)], np.where(fold & low)[0], np.where(fold & ~low)[0]); return S, steps, np.array(R)

# ---------- what the browser gets ----------
def fit(skin, poses, places, plain, counts, edge):
    """Offsets that, blended with the shares `counts`, come nearest to all solved poses at once: least squares, neighbours alike where the skin says little. As in bake_bend.py, but there are too many layers to solve it in one go."""
    n, k = skin.n, len(counts[0]); H = np.zeros((n, 3 * k, 3 * k)); b = np.zeros((n, 3 * k)); keep = []
    for x, G, c in zip(places, plain, counts): to = x - go(G, skin.P); m = np.einsum('k,vij->vikj', c, G[:, :3, :3]).reshape(n, 3, -1); H += np.einsum('vai,vaj->vij', m, m); b += np.einsum('vai,va->vi', m, to); keep.append((G, to))
    H[:, np.arange(3 * k), np.arange(3 * k)] += 1e-3; L = (sp.identity(n) - skin.around).tocsr(); L = SMOOTH * (L.T @ L).tocsr(); inv = np.linalg.inv(H + np.eye(3 * k) * SMOOTH); mul = lambda x: np.einsum('vij,vj->vi', H, x) + L @ x; x = np.einsum('vij,vj->vi', inv, b); r = b - mul(x); z = np.einsum('vij,vj->vi', inv, r); d = z; e = (r * z).sum()
    for i in range(400):
        q = mul(d); a = e / (d * q).sum(); x = x + a * d; r = r - a * q; z = np.einsum('vij,vj->vi', inv, r); e, was = (r * z).sum(), e; d = z + e / was * d
        if np.abs(a * d).max() < 1e-6: break
    o = x.reshape(n, k, 3).transpose(1, 0, 2) * edge[None, :, None]; l = np.linalg.norm(o, axis=2, keepdims=True); print('largest offsets, mm:', (l.max((1, 2)) * 1e3).round(1)); o *= np.minimum(1, MOST / np.maximum(l, 1e-9)); o[l[..., 0] < LEAST] = 0
    for p, (G, to), c in zip(poses, keep, counts): e = np.linalg.norm(np.einsum('vij,vj->vi', G[:, :3, :3], np.tensordot(c, o, 1)) - to, axis=1) * 1e3; a = np.linalg.norm(to, axis=1) * 1e3; print(p, f': plain skinning is off by {a.max():.1f} mm at most, {a.mean():.1f} on average; with the layers {e.max():.1f} and {e.mean():.2f}')
    return o
def cord(skin, y, p):
    """Behind the armpit the broad muscle of the back goes over to the arm. The soft block knows no muscles that run from bone to bone: with the arm up in front it leaves a hollow there and a step to the shoulder above it. Filled by hand, the more the higher the arm."""
    k = ramp(p[0], 95, 150) * (.35 + .65 * ramp(p[1], 0, 60)); near = lambda c, r: np.exp(-((skin.P - v(*c)) ** 2).sum(1) / (2 * r * r)); return y + k * (.012 * near((.150, 1.284, -.058), .027) - .005 * near((.183, 1.300, -.070), .022))[:, None] * even(skin.normals(y), 6, skin.half)
def layers_shoulder(z):
    S, R = z['S'], z['skin'].astype(float); steps = [tuple(p) for p in z['steps']]; skin = Skin(S); X = skin.P; along = (X - SOCKET) @ HANG; edge = ramp(X[:, 0], .002, .035) * ramp(X[:, 1], 1.045, 1.11) * np.where(WARM[S] > .3, 1 - ramp(along, .165, .21), 1) * np.where(X[:, 0] < .085, 1 - ramp(X[:, 1], 1.43, 1.458), 1)
    o = fit(skin, steps, [cord(skin, skin.tidy(x, round(np.interp(p[0], [60, 165], EVEN))), p) for p, x in zip(steps, R)], [skinned(S, way(*p)) for p in steps], [share(p) for p in steps], edge); return [(dict(ring=i + 1, plane=j), S, o[sum(len(r[1]) for r in RINGS[:i]) + j]) for i, r in enumerate(RINGS) for j in range(len(r[1]))]
def layers_elbow(z):
    S, R, steps = z['S'], z['skin'].astype(float), z['steps']; skin = Skin(S); q = skin.P - ELBOW; w = (HAND - ELBOW) / np.linalg.norm(HAND - ELBOW); far = np.maximum(np.abs(q @ HANG) * (q @ (HANG + w) < 0), np.abs(q @ w) * (q @ (HANG + w) > 0)); counts = [np.array([np.interp(a, (0, *ELBOWS), e) for e in np.eye(len(ELBOWS) + 1)])[1:] for a in steps]
    o = fit(skin, steps, [skin.tidy(x, round(np.interp(a, [90, 130], (3, 5)))) for a, x in zip(steps, R)], [bent(S, a) for a in steps], counts, 1 - ramp(far, .085, .122)); return [(dict(elbow=i + 1), S, d) for i, d in enumerate(o)]
def write(layers):
    """As bend.bin, but with 16 bits a number, because offsets are larger here, and one list of points for all layers of a joint. `still` counts for both sides whenever somebody moves."""
    b = bytearray(); L = []; put = lambda x: (len(b), b.extend(x.tobytes()))[0]; lists = {}
    for key, S, d in layers:
        kind = next(iter(key)); i = lists.get(kind) or lists.setdefault(kind, (lambda u: (u, put(S[u].astype(np.uint16))))(np.where(np.any([np.abs(e).max(1) > (LEAST if kind in ('bow', 'still') else 0) for k, _, e in layers if kind in k], 0))[0])); scale = np.abs(d).max() / 32767; L.append(dict(leg='both' if kind == 'still' else 'left', mirror=kind != 'still', **key, scale=round(float(scale), 12), n=len(i[0]), at=i[1], d=put(np.round(d[i[0]] / scale).astype(np.int16))))
    open(A + '/arms.bin', 'wb').write(b); json.dump(dict(format=1, bits=16, stance=M['stance'], bytes=len(b), lift=[OPEN[0], *(r[0] for r in RINGS)], planes=[list(r[1]) for r in RINGS], elbow=[0, *ELBOWS], bow=list(relief.BOW), layers=L), open(A + '/arms.json', 'w'), separators=(',', ':')); print('arms.bin', len(b), 'bytes,', len(L), 'layers of', [l['n'] for l in L], 'points')
if __name__ == '__main__':
    p = (sys.argv + ['', ''])[1:3]; got = {}
    for name, f in (('shoulder', shoulder), ('elbow', elbow)):
        if p[1] and p[1] != name: continue
        at_ = p[0] and p[0] + '-' + name + '.npz'
        if at_ and os.path.exists(at_): got[name] = np.load(at_); continue
        S, steps, R = f(); got[name] = dict(S=S, steps=np.array(steps), skin=R.astype(np.float32))
        if at_: np.savez_compressed(at_, **got[name])
    if len(got) == 2: write(layers_shoulder(got['shoulder']) + layers_elbow(got['elbow']) + relief.layers())
