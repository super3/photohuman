"""Bones close under the skin, for bodies that move: kneecap with its tendon, collar bone with the hollow above it. The body itself is smooth there. Layers for tools/bake_arms.py, which writes them into assets/arms.*; places and sizes are set by hand, metres, on the left side of the body at rest.
The knee is shaped as it stands when bent (the kneecap goes round the joint by two thirds of the bend and keeps its distance to the shin), then taken back to rest like all other offsets."""
import json, numpy as np
import rig
from bake_bend import P, N, W, J, F, FACES, A, about, at
from scipy.spatial import cKDTree
BOW = 0, 30, 65, 100      # degrees of the knee that get a layer
KNEE = J[at('left_knee')]; X = F.get('axes').astype(float)[at('left_knee')]; SHIN = W[:, rig.part('left', 'knee', 'foot', 'toe_base')].sum(1)
ramp = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); bell = lambda x, w: np.exp(-(x / w) ** 2)
def normals(x):
    f = np.cross(x[FACES[:, 1]] - x[FACES[:, 0]], x[FACES[:, 2]] - x[FACES[:, 0]]); o = np.zeros_like(x); [np.add.at(o, FACES[:, k], f) for k in range(3)]; return o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-12)
def turn(v, a): v = np.asarray(v, float); v = v / np.linalg.norm(v); K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
def bent(deg):
    """Skin of the left leg with the knee bent, with the corrections of assets/bend.*, and the matrices that brought it there."""
    m = json.load(open(A + '/bend.json')); b = open(A + '/bend.bin', 'rb').read(); x = P.copy(); keys = m['knee']
    for l in m['layers']:
        if l['leg'] == 'left' and l['hip'] is None and l['out'] is None: i = np.frombuffer(b, np.uint16, l['n'], l['at']).astype(int); x[i] += np.interp(deg, keys, np.eye(len(keys))[l['knee']]) * l['scale'] * np.frombuffer(b, np.int8, l['n'] * 3, l['d']).reshape(-1, 3)
    G = (1 - SHIN)[:, None, None] * np.eye(4) + SHIN[:, None, None] * about(turn(X[0], np.radians(deg)), KNEE); return np.einsum('vij,vj->vi', G[:, :3, :3], x) + G[:, :3, 3], G
CAP, PIN = np.array([.110, .478, .054]), np.array([.108, .420, .034])      # middle of the kneecap and where its tendon ends on the shin
def knee(deg):
    x, G = bent(deg); n = normals(x); a = X[0] / np.linalg.norm(X[0]); a = a * np.sign(a[0]); R = lambda f: about(turn(X[0], np.radians(deg * f)), KNEE); go = lambda M, p: M[:3, :3] @ p + M[:3, 3]; near = np.where(np.linalg.norm(x - go(R(.5), KNEE + [0, 0, .04]), axis=1) < .16)[0]
    T = R(.66); c = go(T, CAP); pin = go(R(1.), PIN); front = T[:3, :3] @ np.array([0, 0, 1.]); skin = lambda p, d: (lambda k: k[np.argmin(np.linalg.norm(np.cross(x[k] - p, d), axis=1))])(near[(n[near] @ d > .3) & ((x[near] - KNEE) @ d > 0)]); c = x[skin(c, front)]; k = R(.9)[:3, :3] @ np.array([0, 0, 1.]); pin = x[skin(pin, k)]
    down = pin - c; long = np.linalg.norm(down); down /= long; side = a - down * (a @ down); side /= np.linalg.norm(side); out = np.cross(side, down); out *= np.sign(out @ front); q = x - c; u, v, w = q @ side, -(q @ down), q @ out; on = ramp(n @ out, .0, .45) * (1 - ramp(np.abs(w), .03, .05)) * (np.linalg.norm(q, axis=1) < .13)      # u: outwards, v: up, seen from the front of the knee
    r = np.hypot(u / .0225, (v - .002) / .0245); h = .0032 * (1 - ramp(r, .5, 1.3))                      # the kneecap
    h -= .0028 * bell(r - 1.5, .45) * (.15 + .85 * np.abs(u) / (np.hypot(u, v) + 1e-6)) * np.where(v > 0, .8, 1)                                               # the hollows round it
    t = np.clip(-v / long, 0, 1.3); h += .0024 * bell(u, .0115) * ramp(-v, .018, .03) * (1 - ramp(t, 1.05, 1.3)) - .0022 * (bell(u - .024, .011) + bell(u + .024, .011)) * bell(v + .034, .014)      # its tendon and the soft hollows beside it
    h += .0022 * bell(np.hypot(u, v + long), .016)                                                                                                               # where the tendon ends
    h += .0030 * bell(np.hypot((u + .030) / 1.0, (v - .052) / 1.3), .021) + .0016 * bell(np.hypot((u - .030) / 1.0, (v - .068) / 1.4), .022) - .0014 * bell(np.hypot(u / 1.2, v - .040), .012)      # the muscles above it, the inner one lower
    d = n * calm(h * on, 1)[:, None] * (1.15 * np.interp(deg, (30, 65), (1, 1.5)))     # skin is taut over a bent knee and shows more
    d = np.einsum('vij,vj->vi', np.linalg.inv(G[:, :3, :3]), d); d[(P[:, 0] < .02) | (SHIN + W[:, at('left_leg')] < .3)] = 0; return d
COLLAR = np.array([(.015, 1.392), (.034, 1.397), (.055, 1.402), (.080, 1.4095), (.105, 1.417), (.130, 1.4205), (.152, 1.4165)])
def collar():
    n = normals(P); f = np.where((n[:, 2] > .05) & (P[:, 1] > 1.3) & (P[:, 1] < 1.5) & (np.abs(P[:, 0]) < .2))[0]; t = cKDTree(P[f][:, :2]); s = np.linspace(0, 1, 60); g = np.linspace(0, 1, len(COLLAR)); L = np.stack([np.interp(s, g, COLLAR[:, k]) for k in (0, 1)], 1); d, i = t.query(L, k=4); w = 1 / (d + 1e-4); L = np.c_[L, (P[f][i][:, :, 2] * w).sum(1) / w.sum(1)]
    d, i = cKDTree(L).query(P); on = i / 59.; up = (P - L[i]) @ np.array([0, .8, -.6]); end = ramp(on, -.02, .06); amount = np.interp(on, (0, .12, .45, .8, 1), (1.25, 1, .9, .7, .35)); h = .0060 * amount * bell(d, .0085)      # the bone, thicker at the breastbone
    h -= .0092 * bell(np.hypot((P[:, 0] - .066) / 1.9, up - .023), .0155) * (d < .06)                            # the hollow above it
    h -= .0032 * bell(np.hypot((P[:, 0] - .095) / 2., up + .022), .016) * (d < .06)                             # and the flat one below
    h += .0022 * bell(np.hypot(P[:, 0] - .157, P[:, 1] - 1.418), .014) * (d < .05)                                                # where it meets the shoulder
    h = np.where(P[:, 0] > 0, h, 0); return n, h
def calm(h, r):
    """Evens out a height over the skin, r times."""
    e = np.unique(np.sort(np.concatenate([FACES[:, [0, 1]], FACES[:, [1, 2]], FACES[:, [2, 0]]]), 1), axis=0); e = np.r_[e, e[:, ::-1]]; c = np.maximum(np.bincount(e[:, 0], minlength=N), 1)
    for _ in range(r): h = .5 * h + .5 * np.bincount(e[:, 0], h[e[:, 1]], N) / c
    return h
def still():
    n, h = collar(); mirror = cKDTree(P * [-1, 1, 1]).query(P)[1]; h = h + h[mirror]; k = np.hypot(P[:, 0] / .9, P[:, 1] - 1.402); h -= .0050 * bell(k, .0115) * (P[:, 2] > .02); return n * calm(h, 3)[:, None]      # and the pit between the two bones
def layers():
    every = np.arange(N); return [(dict(bow=i), every, knee(a)) for i, a in enumerate(BOW)] + [(dict(still=1), every, still())]
