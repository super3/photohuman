"""How clothes lie when the legs bend: assets/garments/<id>_bend.bin (`bend` in index.json says that there is one), blended in the browser by src/core/bend.js.
   python3 tools/bake_folds.py [ids] [--cache DIR] [--again]   (trousers first, tops are laid over them; about 15 minutes of processor time for everything; what is in the cache is taken from there, --again works it out anew)
The finished garment itself is the cloth. It is led from standing to the pose step by step and lies on the skin as src/core/bend.js bends it and on the shoes. Its own shape at rest is where nothing pulls: edges, folds and distances are those of the resting drape and gravity counts only as far as it has turned
against the cloth, so standing stays exactly what it was. For each angle of the hip the knee closes in one run and the shape is kept on the way: neighbouring angles have the same folds, and blending lets them grow instead of travel. What a point lies away from plain skinning, turned back into the rest pose, is the correction.
  Creases. Skin that bends folds deep into itself at groin and knee. Cloth would be drawn in there and come out through itself. So it lies on a body whose creases are closed (Filled): what a ball of RADIUS cannot get into counts as body.
  Lap. Above LAP the front of trousers does not fold but gives way like a stretch fabric: a top lies there, and no top can hide a fold of 3 cm.
  Tops are laid over trousers and folds, over jeans and chinos at once, wherever either lies further out; only what lies below BELOW moves.
One leg's corrections fade out across the middle of the body. What both legs raised need besides (`both`) comes from a run of its own. Worked out on the body halfway between man and woman; every build takes the same, and src/clothes.js lifts a top where the trousers of another build would come through. After a change of body, trousers, tops or bend.*: run this again."""
import os, sys, json, time, argparse, numpy as np, numba as nb, scipy.sparse as sp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import rig, bake_rig, bake_bend as flesh
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates; from scipy.spatial import cKDTree; from scipy.sparse.linalg import splu; from scipy.spatial.transform import Rotation as Ro
A = bake_rig.ASSETS; SIDES = rig.SIDES; about = flesh.about
HIP, KNEE = (-25, 0, 45, 90, 115), (0, 50, 100, 140); BOTH = (45, 50), (90, 100), (115, 140); TOP_HIP = (0, 45, 90, 115)      # angles of trousers and tops; the pairs hip/knee for which both legs together are worked out
LEFT_OUT = {(0, 0), (115, 0), (-25, 140)}                                   # standing needs nothing; nobody stretches the knee with the thigh at the belly; and the file has to stay small
SUB, FPS, RATE, HOLD = 20, 60, 90., .5                                      # steps of the solver per frame, frames per second, degrees per second, seconds until the shape is kept
STRETCH, SHEAR, BEND, FRICTION, THICK = 2e-4, 2e-3, 3e-4, .3, .0035          # give of an edge along or across the cloth and slanting to it (m/N), stiffness against folding (Nm; more than denim has: with corners 16 mm apart a real fold would come out as a spike), layers of cloth stay this far apart (m)
LAP, RADIUS, PRESS, BULGE = .76, .013, .006, (.016, .035)                   # metres: above LAP trousers lie flat, at most PRESS off the skin unless they already stood off further; how far folds beside a knee may stand out, up to 90 and at 140 degrees
BELOW, WAIST, CLEAR = 1.04, .985, .0045                                     # tops hang freely below this; trousers go with the hips above that; room between top and trousers
FADE, KNEES, LEAST, MOST = .02, (.50, .58), (5e-4, 1.5e-3), (.1, .25)                                  # one leg's share runs out within +-FADE of the middle; `both` counts above the knees; smaller offsets are left out, larger ones do not occur (metres, for trousers and tops)
r3 = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))

# ---------- body and garments ----------
P, F, J = flesh.P, flesh.FACES, flesh.J; AX = flesh.F.get('axes').reshape(-1, 3, 3).astype(float); RING = flesh.F.get('ring').astype(int); OUTER = F[flesh.F.get('region')[F][:, :, 7].min(1) > 0]
def five(I, W): w = rig.spread(I, W); l = [w[:, rig.part(s, n)].sum(1) for s in SIDES for n in ('leg', 'knee', 'foot', 'toe_base')]; o = np.stack([1 - sum(l), l[0], l[1] + l[2] + l[3], l[4], l[5] + l[6] + l[7]], 1); return o      # when only hips and knees bend, a vertex hangs on trunk, thighs and shins
WB = five(flesh.F.get('skinIdx'), flesh.F.get('skinWgt')); ARM = flesh.W[:, rig.ARMS].sum(1)
def bones(pose):
    """pose: {side: (hip, knee)} in degrees -> matrices of trunk, thigh and shin left, thigh and shin right."""
    o = [np.eye(4)]
    for s in SIDES:
        h, k = pose.get(s, (0, 0)); a = [about(Ro.from_rotvec(AX[rig.at(f'{s}_{n}')][0] * np.radians(d)).as_matrix(), J[rig.at(f'{s}_{n}')]) for n, d in (('leg', h), ('knee', k))]; o += [a[0], a[0] @ a[1]]
    return np.array(o)
def carry(G, x): return np.einsum('vij,vj->vi', G[:, :3, :3], x) + G[:, :3, 3]
def hats(L, x): return np.array([np.interp(x, L, np.eye(len(L))[i]) for i in range(len(L))])
def weights(m, pose):
    """How much each layer of a description counts, as in bend.js."""
    H = {s: (hats(m['hip'], pose.get(s, (0, 0))[0]), hats(m['knee'], pose.get(s, (0, 0))[1])) for s in SIDES}; one = lambda s, l: (1 if l['hip'] is None else H[s][0][l['hip']]) * (1 if l['knee'] is None else H[s][1][l['knee']]); return [one('left', l) * one('right', l) if l['leg'] == 'both' else one(l['leg'], l) for l in m['layers']]
class Layers:
    """Corrections as they are stored, for one garment or the body."""
    def __init__(s, m, b, n, mirror=None):
        s.m, s.d = dict(m, layers=[]), []
        for l in m['layers']:
            at = np.frombuffer(b, np.uint16, l['n'], l['at']).astype(int); q = np.frombuffer(b, np.int8, l['n'] * 3, l['d']).reshape(-1, 3) * l['scale']; d = np.zeros((n, 3)); d[at] = q; s.m['layers'].append(l); s.d.append(d)
            if l.get('mirror'): d = np.zeros((n, 3)); d[mirror[at]] = q * [-1, 1, 1]; s.m['layers'].append(dict(l, leg=SIDES[1 - SIDES.index(l['leg'])])); s.d.append(d)
    def __call__(s, pose): o = np.zeros_like(s.d[0]); [np.add(o, w * d, out=o) for w, d in zip(weights(s.m, pose), s.d) if w > 1e-6]; return o
FLESH = Layers(json.load(open(A + '/bend.json')), open(A + '/bend.bin', 'rb').read(), len(P), flesh.F.get('mirror').astype(int))
INDEX = json.load(open(A + '/garments/index.json'))
def normals(x, T): f = np.cross(x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]); o = np.zeros_like(x); [np.add.at(o, T[:, k], f) for k in range(3)]; return o / (np.linalg.norm(o, axis=1, keepdims=True) + 1e-12)
class Garment:
    """A finished garment, halfway between the man's drape and the woman's. `inner`: the turned-in side of hem and waistband; `outer`: the triangles without it."""
    def __init__(s, id):
        m = s.meta = INDEX[id]; g = bake_rig.File(f'{A}/garments/{id}.bin', m).get; s.id, s.kind = id, m['kind']; s.x = ((g('pos') + g('posF')) / 2 if 'posF' in m['arrays'] else g('pos')) + np.array(m['centre']); s.n = len(s.x); s.w = five(g('skinIdx'), g('skinWgt')); s.arm = rig.spread(g('skinIdx'), g('skinWgt'))[:, rig.ARMS].sum(1) > .2; s.geo = g('rGeo').astype(int); s.uv = g('rUV').astype(float); s.tri = g('idx').astype(int); s.T = s.geo[s.tri]
        out = (normals(P, OUTER)[g('bindIdx').astype(int)] * (g('bindWgt') / 65535.)[..., None]).sum(1); s.inner = (normals(s.x, s.T) * out).sum(1) < -.2 if s.kind != 'shoes' else np.zeros(s.n, bool); s.outer = s.T[~s.inner[s.T].any(1)].astype(np.int64); s.bend = s.glue = None
    def at(s, pose, B=None): G = np.einsum('vk,kij->vij', s.w, bones(pose) if B is None else B); return G, carry(G, s.x + (s.bend(pose) if s.bend else 0))
SHOES = Garment('sneakers')

SPORT = dict(singlet=('shorts',))      # tops that are also laid over shorts, whose wide legs stand off the thighs

# ---------- the solver ----------
@nb.njit(cache=True, fastmath=True)
def follow(x, b, V, N, R, nrm, off, dist):
    """Walks along the skin to the vertex nearest to each point: normal, offset and distance of the skin there, blended over the vertices around it."""
    for i in range(len(x)):
        k = b[i]; d = (V[k, 0] - x[i, 0]) ** 2 + (V[k, 1] - x[i, 1]) ** 2 + (V[k, 2] - x[i, 2]) ** 2
        while True:
            c = k
            for q in range(8):
                j = R[c, q]; e = (V[j, 0] - x[i, 0]) ** 2 + (V[j, 1] - x[i, 1]) ** 2 + (V[j, 2] - x[i, 2]) ** 2
                if e < d - 1e-12: d = e; k = j
            if k == c: break
        b[i] = k; w = 0.; f = 0.; n0 = 0.; n1 = 0.; n2 = 0.
        for q in range(-1, 8):
            j = k if q < 0 else R[k, q]; p0 = x[i, 0] - V[j, 0]; p1 = x[i, 1] - V[j, 1]; p2 = x[i, 2] - V[j, 2]; u = np.exp((d - (p0 * p0 + p1 * p1 + p2 * p2)) / 6.4e-5); n0 += u * N[j, 0]; n1 += u * N[j, 1]; n2 += u * N[j, 2]; f += u * (N[j, 0] * p0 + N[j, 1] * p1 + N[j, 2] * p2); w += u
        l = np.sqrt(n0 * n0 + n1 * n1 + n2 * n2) + 1e-12; nrm[i, 0] = n0 / l; nrm[i, 1] = n1 / l; nrm[i, 2] = n2 / l; dist[i] = f / w; off[i] = nrm[i, 0] * x[i, 0] + nrm[i, 1] * x[i, 1] + nrm[i, 2] * x[i, 2] - f / w
@nb.njit(cache=True, fastmath=True)
def fold(x, h, G):
    """Angle between the two triangles at an edge, and which way each of the four corners changes it."""
    a, b, c, d = h; e0 = x[b, 0] - x[a, 0]; e1 = x[b, 1] - x[a, 1]; e2 = x[b, 2] - x[a, 2]; l = np.sqrt(e0 * e0 + e1 * e1 + e2 * e2) + 1e-12
    p0 = x[a, 0] - x[c, 0]; p1 = x[a, 1] - x[c, 1]; p2 = x[a, 2] - x[c, 2]; q0 = x[b, 0] - x[c, 0]; q1 = x[b, 1] - x[c, 1]; q2 = x[b, 2] - x[c, 2]; r0 = x[b, 0] - x[d, 0]; r1 = x[b, 1] - x[d, 1]; r2 = x[b, 2] - x[d, 2]; s0 = x[a, 0] - x[d, 0]; s1 = x[a, 1] - x[d, 1]; s2 = x[a, 2] - x[d, 2]
    m = p1 * q2 - p2 * q1, p2 * q0 - p0 * q2, p0 * q1 - p1 * q0; k = r1 * s2 - r2 * s1, r2 * s0 - r0 * s2, r0 * s1 - r1 * s0; A = m[0] * m[0] + m[1] * m[1] + m[2] * m[2] + 1e-16; B = k[0] * k[0] + k[1] * k[1] + k[2] * k[2] + 1e-16
    bc = -(q0 * e0 + q1 * e1 + q2 * e2) / (l * A); bd = -(r0 * e0 + r1 * e1 + r2 * e2) / (l * B); ac = -(p0 * e0 + p1 * e1 + p2 * e2) / (l * A); ad = -(s0 * e0 + s1 * e1 + s2 * e2) / (l * B)
    for t in range(3): G[0, t] = bc * m[t] + bd * k[t]; G[1, t] = -ac * m[t] - ad * k[t]; G[2, t] = l / A * m[t]; G[3, t] = l / B * k[t]
    return -np.arctan2(((m[1] * k[2] - m[2] * k[1]) * e0 + (m[2] * k[0] - m[0] * k[2]) * e1 + (m[0] * k[1] - m[1] * k[0]) * e2) / l, m[0] * k[0] + m[1] * k[1] + m[2] * k[2])
@nb.njit(cache=True)
def rest_folds(x, H):
    o = np.zeros(len(H)); G = np.zeros((4, 3))
    for i in range(len(H)): o[i] = fold(x, H[i], G)
    return o
@nb.njit(cache=True, fastmath=True)
def touching(x, T, X0, soft, ip, ix, was_i, was_t, was_s, most):
    """Points and triangles that come near each other and on which side the point is; a pair that was on the list keeps its side. Left out: neighbours, layers that lie on each other at rest, and the lap."""
    n = len(x); m = len(T); C = .024; mid = np.zeros((m, 3)); key = np.zeros(m, np.int64); cell = lambda v: int(np.floor(v / C)) + 512
    for t in range(m):
        for k in range(3): mid[t, k] = (x[T[t, 0], k] + x[T[t, 1], k] + x[T[t, 2], k]) / 3
        key[t] = cell(mid[t, 0]) * 1048576 + cell(mid[t, 1]) * 1024 + cell(mid[t, 2])
    o = np.argsort(key); key = key[o]; I = np.zeros(most, np.int64); K = np.zeros(most, np.int64); S = np.zeros(most); c = 0; first = np.searchsorted(was_i, np.arange(n + 1))
    for i in range(n):
        if soft[i] > .2 or ip[i] == ip[i + 1]: continue
        for u in range(-1, 2):
            for v in range(-1, 2):
                k0 = (cell(x[i, 0]) + u) * 1048576 + (cell(x[i, 1]) + v) * 1024 + cell(x[i, 2]) - 1; lo = np.searchsorted(key, k0)
                while lo < m and key[lo] <= k0 + 2:
                    t = o[lo]; lo += 1; a, b, d = T[t]
                    if soft[a] > .2 or ((mid[t] - x[i]) ** 2).sum() > .022 ** 2 or (((X0[a] + X0[b] + X0[d]) / 3 - X0[i]) ** 2).sum() < .009 ** 2: continue
                    near = False
                    for f in (a, b, d):
                        z = np.searchsorted(ix[ip[i]:ip[i + 1]], f) + ip[i]
                        if z < ip[i + 1] and ix[z] == f: near = True; break
                    if near or c == most: continue
                    q = np.cross(x[b] - x[a], x[d] - x[a]); l = np.sqrt((q * q).sum())
                    if l < 1e-9: continue
                    h = ((x[i] - x[a]) * q).sum() / l
                    if abs(h) > .012: continue
                    s = 1. if h > 0 else -1.
                    for z in range(first[i], first[i + 1]):
                        if was_t[z] == t: s = was_s[z]; break
                    I[c] = i; K[c] = t; S[c] = s; c += 1
    return I[:c], K[:c], S[:c]
@nb.njit(cache=True, fastmath=True)
def step(x, v, w, soft, hp, hx, hw, E, L, give, H, rest, stiff, walls, on, room, PI, PT, PS, T, push, dt, sub, damp):
    """`sub` short steps, one round each (position based dynamics). walls: for each point three planes (normal, offset): skin, body with its creases closed, shoe; `on` says which count. soft: this much of a point's place is the mean of its neighbours."""
    n = len(x); idt = 1 / (dt * dt); p = x.copy(); G = np.zeros((4, 3))
    for _ in range(sub):
        for i in range(n):
            if w[i] == 0: continue
            for k in range(3): p[i, k] = x[i, k]; v[i, k] = (v[i, k] + push[i, k] * dt) * damp; x[i, k] += v[i, k] * dt
        for q in range(len(E)):
            a = E[q, 0]; b = E[q, 1]; W = w[a] + w[b]
            if W == 0: continue
            d0 = x[a, 0] - x[b, 0]; d1 = x[a, 1] - x[b, 1]; d2 = x[a, 2] - x[b, 2]; l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-12; c = l - L[q]; s = -c / ((W + (give[q, 0] if c > 0 else give[q, 1]) * idt) * l); d0 *= s; d1 *= s; d2 *= s; x[a, 0] += w[a] * d0; x[a, 1] += w[a] * d1; x[a, 2] += w[a] * d2; x[b, 0] -= w[b] * d0; x[b, 1] -= w[b] * d1; x[b, 2] -= w[b] * d2
        for q in range(len(H)):
            h = H[q]; W = 0.
            for k in range(4): W += w[h[k]]
            if W == 0: continue
            c = fold(x, h, G) - rest[q]; W = 0.
            if c > np.pi: c -= 2 * np.pi
            if c < -np.pi: c += 2 * np.pi
            for k in range(4): W += w[h[k]] * (G[k, 0] ** 2 + G[k, 1] ** 2 + G[k, 2] ** 2)
            s = -c / (W + stiff[q] * idt)
            for k in range(4):
                for t in range(3): x[h[k], t] += w[h[k]] * s * G[k, t]
        for i in range(n):
            if soft[i] <= 0 or w[i] == 0: continue
            m0 = 0.; m1 = 0.; m2 = 0.
            for q in range(hp[i], hp[i + 1]): j = hx[q]; m0 += hw[q] * x[j, 0]; m1 += hw[q] * x[j, 1]; m2 += hw[q] * x[j, 2]
            u = .6 * soft[i]; x[i, 0] += u * (m0 - x[i, 0]); x[i, 1] += u * (m1 - x[i, 1]); x[i, 2] += u * (m2 - x[i, 2])
        for q in range(len(PI)):
            i = PI[q]; f, g, h_ = T[PT[q]]; a0 = x[g, 0] - x[f, 0]; a1 = x[g, 1] - x[f, 1]; a2 = x[g, 2] - x[f, 2]; b0 = x[h_, 0] - x[f, 0]; b1 = x[h_, 1] - x[f, 1]; b2 = x[h_, 2] - x[f, 2]; p0 = x[i, 0] - x[f, 0]; p1 = x[i, 1] - x[f, 1]; p2 = x[i, 2] - x[f, 2]
            n0 = a1 * b2 - a2 * b1; n1 = a2 * b0 - a0 * b2; n2 = a0 * b1 - a1 * b0; l2 = n0 * n0 + n1 * n1 + n2 * n2 + 1e-18; l = np.sqrt(l2); d = (p0 * n0 + p1 * n1 + p2 * n2) / l * PS[q]
            if d >= THICK or d < -.006: continue
            s = ((p1 * b2 - p2 * b1) * n0 + (p2 * b0 - p0 * b2) * n1 + (p0 * b1 - p1 * b0) * n2) / l2; t = ((a1 * p2 - a2 * p1) * n0 + (a2 * p0 - a0 * p2) * n1 + (a0 * p1 - a1 * p0) * n2) / l2; r = 1 - s - t
            if s < -.02 or t < -.02 or r < -.02: continue
            W = w[i] + r * r * w[f] + s * s * w[g] + t * t * w[h_]
            if W == 0: continue
            m = min(THICK - d, .0008) * PS[q] / (W * l); n0 *= m; n1 *= m; n2 *= m
            for j, k in ((i, -1.), (f, r), (g, s), (h_, t)): x[j, 0] -= w[j] * k * n0; x[j, 1] -= w[j] * k * n1; x[j, 2] -= w[j] * k * n2
        for i in range(n):
            if w[i] == 0: continue
            for r in range(3):
                if not on[r, i]: continue
                m0 = walls[r, i, 0]; m1 = walls[r, i, 1]; m2 = walls[r, i, 2]; d = walls[r, i, 3] - (x[i, 0] * m0 + x[i, 1] * m1 + x[i, 2] * m2)
                if r == 1 and -d > room[i]: d = max(d + room[i], -.003); x[i, 0] += d * m0; x[i, 1] += d * m1; x[i, 2] += d * m2; continue
                if d <= 0: continue
                m = min(d, .004); x[i, 0] += m * m0; x[i, 1] += m * m1; x[i, 2] += m * m2; t0 = x[i, 0] - p[i, 0]; t1 = x[i, 1] - p[i, 1]; t2 = x[i, 2] - p[i, 2]; q = t0 * m0 + t1 * m1 + t2 * m2; t0 -= q * m0; t1 -= q * m1; t2 -= q * m2; f = min(1., FRICTION * m / (np.sqrt(t0 * t0 + t1 * t1 + t2 * t2) + 1e-12)); x[i, 0] -= f * t0; x[i, 1] -= f * t1; x[i, 2] -= f * t2
        for i in range(n):
            if w[i] == 0: v[i] = 0.; continue
            s = 0.
            for k in range(3): v[i, k] = (x[i, k] - p[i, k]) / dt; s += v[i, k] ** 2
            if s > 2.25: v[i] *= 1.5 / np.sqrt(s)
class Filled:
    """Distance to a body whose creases are closed: to what a ball of radius r cannot get into. T: closed surfaces, inside each other as they like."""
    def __init__(s, T, r, h=.008, low=.02, high=1.09):
        T = T[T[:, :, 1].max(1) > low]; lo = T.min((0, 1)) - 3 * h; lo[1] = max(lo[1], low); hi = T.max((0, 1)) + 3 * h; hi[1] = min(hi[1], high); n = np.ceil((hi - lo) / h).astype(int); d = distance_transform_edt(flesh.crossings(T, lo, h, n) == 0) * h; e = distance_transform_edt(d <= r) * h; s.f, s.lo, s.h = gaussian_filter(np.where(d <= r, r - e, d), .8).astype(np.float32), lo, h
    def __call__(s, x):
        """Distance (negative inside), direction outwards, and whether there is one."""
        q = ((x - s.lo) / s.h - .5).T; f = lambda *o: map_coordinates(s.f, q + np.array(o, float)[:, None], order=1, mode='nearest'); g = np.stack([f(*(.7 * e)) - f(*(-.7 * e)) for e in np.eye(3)], 1); l = np.linalg.norm(g, axis=1); return f(0, 0, 0), g / (l[:, None] + 1e-9), l > .56 * s.h

def turned_back(A, e, top=False):
    """The offset at rest that comes nearest to e after skinning. Behind a closed knee thigh and shin nearly cancel each other and it would grow without end; it stays below MOST there, and nobody sees into that fold."""
    q = .002 if top else .02; d = np.linalg.solve(np.einsum('vki,vkj->vij', A, A) + q * np.eye(3), np.einsum('vki,vk->vi', A, e)[..., None])[..., 0] * (1 + q); return d * np.minimum(1, MOST[top] / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9))
def lining(G, y):
    """The turned-in side of hems goes with the outside as if glued to it: it turns with it as well."""
    X, i = G.x, np.where(G.inner)[0]; o = y.copy()
    if not len(i): return o
    if G.glue is None:
        u = np.where(~G.inner)[0]; t = cKDTree(X[u]); d, k = t.query(X[i], k=3); w = 1 / (d + 1e-4) ** 2; j = u[np.unique(k)]; near = cKDTree(X[u]).query(X[j], k=10)[1]; G.glue = u[k], w / w.sum(1, keepdims=True), j, u[near]
    k, w, j, near = G.glue; a = X[near] - X[j][:, None]; b = y[near] - y[j][:, None]; a, b = (e - e.mean(1, keepdims=True) for e in (a, b)); U, S, Vt = np.linalg.svd(np.einsum('nqi,nqj->nij', b, a)); f = np.sign(np.linalg.det(U @ Vt)); U[:, :, 2] *= f[:, None]; R = np.zeros((G.n, 3, 3)); R[j] = U @ Vt
    o[i] = ((y[k] + np.einsum('nqij,nqj->nqi', R[k], X[i][:, None] - X[k])) * w[..., None]).sum(1); return o
class Drape:
    """One garment that is led through poses."""
    def __init__(s, id):
        G = s.G = Garment(id); X, n, T = G.x, G.n, G.outer; s.top = top = G.kind == 'top'; s.under = [Garment(k) for k in ('jeans', 'chinos', *SPORT.get(id, ()))] if top else []; 
        for g in s.under: g.bend = read(g.id) if INDEX[g.id].get('bend') else None
        e = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); r = np.random.default_rng(3)
        area = np.linalg.norm(np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]), axis=1) / 2; m = np.zeros(n); [np.add.at(m, T[:, k], area / 3 * .42) for k in range(3)]; s.w = 1 / np.maximum(m, np.median(m) * .15); s.w[(X[:, 1] > (BELOW if top else WAIST)) | G.inner | G.arm] = 0; s.held = s.w == 0
        # the front of trousers above LAP gives way instead of folding, between the legs from further down
        s.soft = np.zeros(n) if top else r3(0, .06, X[:, 1] - LAP + .06 * (1 - r3(.03, .07, abs(X[:, 0])))) * r3(-.06, -.01, X[:, 2]) * ~G.inner; q = {}
        for k in range(3): [q.setdefault((min(G.geo[a], G.geo[b]), max(G.geo[a], G.geo[b])), np.abs(G.uv[a] - G.uv[b])) for a, b in zip(G.tri[:, k], G.tri[:, (k + 1) % 3])]
        d = np.array([q[tuple(k)] for k in e.tolist()]); c = (STRETCH + (SHEAR - STRETCH) * np.sin(2 * np.arctan2(d[:, 1], d[:, 0] + 1e-9)) ** 2) * (1 + 1e3 * s.soft[e].mean(1)); known = set(map(tuple, e.tolist())); lie = np.array([p for p in sorted(cKDTree(X).query_pairs(.0045)) if p not in known and not G.inner[list(p)].any()], int).reshape(-1, 2)      # directions along the cloth come from the cut pieces; layers that lie on each other (pockets, plackets) stay together
        o = r.permutation(len(e) + len(lie)); s.E = np.r_[e, lie][o].astype(np.int64); s.give = np.r_[np.c_[c, 2.5 * c], np.full((len(lie), 2), 2e-3)][o]; s.L = np.linalg.norm(X[s.E[:, 0]] - X[s.E[:, 1]], axis=1); s.e = e; opp = {}
        for t in T.tolist():
            for k in range(3): a, b, c = t[k], t[(k + 1) % 3], t[(k + 2) % 3]; opp.setdefault((min(a, b), max(a, b)), []).append((a, b, c))
        H = np.array([(*v[0], v[1][2]) for v in opp.values() if len(v) == 2], np.int64); ar = lambda *c: np.linalg.norm(np.cross(X[H[:, c[1]]] - X[H[:, c[0]]], X[H[:, c[2]]] - X[H[:, c[0]]]), axis=1) / 2; a = ar(0, 1, 2) + ar(0, 1, 3); k = np.where(a > 2e-6)[0]; k = k[r.permutation(len(k))]; s.H = H[k]; s.stiff = a[k] / (6 * (BEND / 6 if top else BEND) * ((X[s.H[:, 0]] - X[s.H[:, 1]]) ** 2).sum(1)); s.rest = rest_folds(X, s.H)
        I, K, V = [], [], []
        for k in range(3): a, b, c = T[:, k], T[:, (k + 1) % 3], T[:, (k + 2) % 3]; u, v = X[a] - X[c], X[b] - X[c]; q = np.clip((u * v).sum(1) / (np.linalg.norm(np.cross(u, v), axis=1) + 1e-9), .05, 5); I += [a, b]; K += [b, a]; V += [q, q]
        M = sp.csr_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(K))), (n, n)); s.mean = (sp.diags(1 / np.maximum(np.asarray(M.sum(1)).ravel(), 1e-9)) @ M).tocsr(); q = sp.csr_matrix((np.ones(2 * len(e)), np.r_[e, e[:, ::-1]].T), (n, n)) + sp.identity(n); q = (q @ q).tocsr(); q.sort_indices(); s.near = q.indptr.astype(np.int64), q.indices.astype(np.int64)
        # what it lies on: skin below the ribs without the arms, and the outside of the shoes
        u = np.unique(OUTER); s.u = u = u[(P[u, 1] < 1.12) & (ARM[u] < .3)]; loc = np.full(len(P), -1); loc[u] = np.arange(len(u)); R = loc[RING[u]]; s.R = np.where(R < 0, np.arange(len(u))[:, None], R).astype(np.int64); f = loc[OUTER]; s.skin = f[(f >= 0).all(1)]
        S = SHOES; q = normals(S.x, S.T); o = S.x[:, [0, 2]] - np.stack([np.sign(S.x[:, 0]) * .105, np.full(S.n, -.02)], 1); o /= np.linalg.norm(o, axis=1, keepdims=True); s.shoe = np.where(((q[:, [0, 2]] * o).sum(1) > .2) | ((q[:, 1] > .5) & (S.x[:, 1] > .03)))[0]; s.low = np.where((X[:, 1] < .27) & ~G.inner)[0]
        s.walls, s.on, s.dist, s.b = np.zeros((3, n, 4)), np.zeros((3, n), bool), np.zeros(n), np.zeros(n, np.int64); s.x = X.copy(); s.still = None; s.pose({}); s.b[:] = cKDTree(s.V).query(X)[1]; s.touch(True); s.b0 = s.b.copy(); q = sp.csr_matrix(sp.identity(n) - s.mean)
        f, b = np.where(s.soft > .02)[0], np.where(s.soft <= .02)[0]; s.dip = (f, b, splu(q[f][:, f].tocsc()), q[f][:, b]) if len(f) else None; print(f'{id}: {n} points, {len(e)} edges, {len(H)} folds, {len(lie)} pairs of layers, {(s.soft > .5).sum()} points in the lap', flush=True)
    def pose(s, pose):
        B = bones(pose); s.A, s.go = s.G.at(pose, B); s.bent = max([k for _, k in pose.values()] or [0]); s.up = min(1, max(0, max([h for h, _ in pose.values()] or [0]) / 35))
        s.turned = pose; s.V = carry(np.einsum('vk,kij->vij', WB[s.u], B), P[s.u] + FLESH(pose)[s.u]); s.N = normals(s.V, s.skin)
        if not s.top: s.sx = carry(np.einsum('vk,kij->vij', SHOES.w, B), SHOES.x); s.sn = normals(s.sx, SHOES.T)
    def body(s): T = [s.V[s.skin]] + [g.at(s.turned)[1][g.outer] for g in s.under]; return Filled(np.concatenate(T), .03, .006, .66, 1.12) if s.top else Filled(T[0], RADIUS)
    def touch(s, first=False, fill=True):
        """Where the cloth touches skin, filled body and shoe now. The first time: at rest, to keep the distances it has."""
        x, W = s.x, s.walls
        if not s.top: follow(x, s.b, s.V, s.N, s.R, W[0, :, :3], W[0, :, 3], s.dist); W[0, :, 3] = (W[0, :, :3] * x).sum(1) - s.dist
        if fill or first: s.filled = s.body()
        d, W[1, :, :3], ok = s.filled(x); s.on[1] = ok & (d < .06)
        if first:
            t = r3(0, .04, s.G.x[:, 1] - LAP); s.keep = np.minimum(s.dist, .003); s.keep1 = np.minimum(d, CLEAR if s.top else .0025); s.off1 = d; s.lift = 0; s.flat = t; s.knee = np.clip(2 - abs(s.G.x[:, 1] - .52) / .09, 0, 1)
        elif s.dip:     # where the waistband itself has sunk into the crease of a deep bend, the cloth below it goes down with it
            q = np.zeros(s.G.n); h = s.held & ~s.G.inner; q[h] = np.minimum(0, d[h] - s.keep1[h]); f, b, lu, M = s.dip; q[f] = lu.solve(-(M @ q[b])); s.lift = q
        c = .08 - (.08 - np.interp(s.bent, [90, 140], BULGE)) * s.knee; s.room = np.full(s.G.n, 9.) if s.top else np.maximum(s.off1, PRESS * s.flat + c * (1 - s.flat)) - s.keep1; W[1, :, 3] = (W[1, :, :3] * x).sum(1) - d + s.keep1 + s.lift; s.on[0] = not s.top
        if not s.top:
            q, m, i = s.sx[s.shoe], s.sn[s.shoe], s.low; d, k = cKDTree(q).query(x[i], k=4); w = 1 / (d + .002) ** 2; w /= w.sum(1, keepdims=True); m = (m[k] * w[..., None]).sum(1); m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-9; c = (q[k] * w[..., None]).sum(1); f = ((x[i] - c) * m).sum(1)
            if first: s.keep2 = np.minimum(f, .004); s.behind = f < -.004
            s.on[2, i] = (d[:, 0] < .03) & ~s.behind; W[2, i, :3] = m; W[2, i, 3] = (m * c).sum(1) + s.keep2
        if not s.top: W[0, :, 3] += s.keep
    def run(s, path, keep=None):
        """path: poses in degrees, {side: (hip, knee)}. Leads the garment from one to the next and gives the corrections for each: {place in path: offsets}."""
        G = s.G; s.x = G.x.copy(); s.v = np.zeros_like(s.x); s.b[:] = s.b0; s.pose({}); last = s.go; pairs = np.zeros(0, np.int64), np.zeros(0, np.int64), np.zeros(0); now = {k: (0, 0) for k in path[0]}; k = 0; out = {}
        for i, goal in enumerate(path):
            n = int(np.ceil(max(abs(np.subtract(goal[q], now[q])).max() for q in goal) / RATE * FPS)); hold = int(HOLD * FPS); total = np.zeros_like(s.x)
            for f in range(n + hold):
                t = float(r3(0, 1, min(1, (f + 1) / n))); s.pose({q: tuple(np.array(now[q]) + (np.array(goal[q]) - now[q]) * t) for q in goal}); s.x += s.go - last; last = s.go; s.x[s.held] = s.go[s.held]; s.touch(fill=k % 3 == 0); k += 1
                if k % 2: pairs = touching(s.x, G.outer, G.x, s.soft, *s.near, *pairs, 300000)
                up = s.A[:, :3, 1]; up = up / np.linalg.norm(up, axis=1, keepdims=True); step(s.x, s.v, s.w, s.soft * s.up, s.mean.indptr.astype(np.int64), s.mean.indices.astype(np.int64), s.mean.data, s.E, s.L, s.give, s.H, s.rest, s.stiff, s.walls, s.on, s.room, *pairs, G.outer, 9.8 * (up - [0, 1, 0]), 1 / FPS / SUB, SUB, float(np.exp(-(6 if f < n else 20) / FPS / SUB)))
                if f >= n + hold - 20: total += s.x / 20
            now = goal; out[i] = s.offsets(total); l = np.linalg.norm(total[s.e[:, 0]] - total[s.e[:, 1]], axis=1) / np.linalg.norm(G.x[s.e[:, 0]] - G.x[s.e[:, 1]], axis=1); print(f'  {G.id}', goal, f'largest offset {np.linalg.norm(out[i], axis=1).max() * 1e3:.0f} mm, stretched by {100 * np.maximum(l - 1, 0).mean():.1f} %, still moving {np.linalg.norm(s.v, axis=1).mean() * 1e3:.1f} mm/s, at most {(s.keep1 + s.lift - s.filled(total)[0])[~s.held].max() * 1e3:.1f} mm too deep', flush=True)
        return out
    def offsets(s, x):
        """From places in the pose to offsets at rest. Corners as small as the mesh are rounded off, larger shapes stay; the turned-in side of hems goes with the outside."""
        y = x.copy(); free = ~s.held
        for k in (.5, -.45) * 2: y[free] += k * ((s.mean @ y) - y)[free]
        return turned_back(s.A[:, :3, :3], lining(s.G, y) - carry(s.A, s.G.x), s.top)

# ---------- what is worked out, and what the browser gets ----------
def runs(kind):
    """Name -> path of poses."""
    o = {}
    if kind == 'bottom':
        for s in SIDES: o.update({f'{s}{h}': [{s: (h, k)} for k in KNEE if (h, k) not in LEFT_OUT] for h in HIP})
        o['both'] = [{s: a for s in SIDES} for a in BOTH]
    else: o = {**{s: [{s: (h, h)} for h in TOP_HIP[1:3]] for s in SIDES}, 'both': [{s: (h, h) for s in SIDES} for h in TOP_HIP[1:]]}
    return o
def layers(kind, x, R):
    """[(leg, hip, knee, offsets)] from the runs. Only what counts for this leg, and for both legs what is missing when left and right are added."""
    o = []; own = {'left': r3(-FADE, FADE, x[:, 0])}; own['right'] = 1 - own['left']; one = {}
    for s in SIDES:
        for h, k, d in ([(h, k, d) for h in HIP for k, d in zip([k for k in KNEE if (h, k) not in LEFT_OUT], R[f'{s}{h}'])] if kind == 'bottom' else [(h, None, R[s][min(i, 1)]) for i, h in enumerate(TOP_HIP[1:])]): d = d * own[s][:, None]; one[s, h, k] = d; o.append((s, h, k, d))
    for a, d in zip(BOTH if kind == 'bottom' else [(h, None) for h in TOP_HIP[1:]], R['both']):
        for s in SIDES: d = d - one[(s, *a)]
        o.append(('both', a[0], None, d * r3(*KNEES, x[:, 1])[:, None] if kind == 'bottom' else d))      # it lies above the knees and hardly changes with them, so the hips alone say how much it counts
    return o
def write(id, L, folder=A + '/garments'):
    """The file: length of the description (Uint32), the description as JSON, the numbers. Layers of the same leg share one list of points unless few of them take part; a list is a bit for every point of the garment."""
    kind, n = INDEX[id]['kind'], INDEX[id]['n']; H, K = (HIP, KNEE) if kind == 'bottom' else (TOP_HIP, (0,)); b = bytearray(); out = []; made = {}; where = []; least = LEAST[kind == 'top']; L = [(*l[:3], l[3] * r3(least, 3 * least, np.linalg.norm(l[3], axis=1))[:, None]) for l in L] if kind == 'top' else L; far = [np.linalg.norm(l[3], axis=1) > least for l in L]; lists = {}
    for (leg, h, k, d), f in zip(L, far):
        if d.tobytes() in made: out.append(dict(made[d.tobytes()], hip=H.index(h))); continue      # a top does not change any more beyond 90 degrees of one leg
        u = np.where(np.any([g for l, g in zip(L, far) if l[0] == leg], 0))[0]; own = np.where(f)[0]; few = 3 * len(u) > 5 * len(own); u = own if few else u; at = None if few else lists.get(leg)
        if at is None: at = len(where); where.append(len(b)); b += np.packbits(np.isin(np.arange(n), u), bitorder='little').tobytes()
        if not few: lists[leg] = at
        scale = float(f'{np.abs(d[u]).max() / 127:.4g}'); out.append(dict(leg=leg, hip=H.index(h), knee=None if k is None else K.index(k), out=None, scale=scale, list=at, d=len(b))); b += np.clip(np.round(d[u] / scale), -127, 127).astype(np.int8).tobytes(); made[d.tobytes()] = out[-1]
    m = dict(format=1, stance=INDEX[id]['stance'], n=n, hip=[*H], knee=[*K], out=[0], lists=where, layers=out); j = json.dumps(m, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(f'{folder}/{id}_bend.bin', 'wb').write(np.uint32(len(j)).tobytes() + j + b); print(f'{id}_bend.bin: {(4 + len(j) + len(b)) / 1e3:.0f} KB, {len(out)} layers of {min(f.sum() for f in far)} to {max(f.sum() for f in far)} points', flush=True)
def read(id, folder=A + '/garments'):
    """As lies() in src/clothes.js does it: lists of bits become lists of numbers."""
    b = open(f'{folder}/{id}_bend.bin', 'rb').read(); k = int(np.frombuffer(b, np.uint32, 1)[0]); m, b = json.loads(b[4:4 + k]), b[4 + k:]; u = [np.where(np.unpackbits(np.frombuffer(b, np.uint8, (m['n'] + 7) // 8, a), bitorder='little'))[0].astype(np.uint16).tobytes() for a in m['lists']]; at = np.cumsum([0] + [len(x) for x in u]).tolist()
    for l in m['layers']: l.update(n=len(u[l['list']]) // 2, at=at[l['list']], d=l['d'] + at[-1])
    return Layers(m, b''.join(u) + b, m['n'])
def solve(id, cache, again=False, only=None):
    """All runs of a garment, from the cache where they are."""
    g = INDEX[id]; R = {}; D = None
    for name, path in runs(g['kind']).items():
        if only and name not in only: continue
        f = f'{cache}/{id}_{name}.npy'
        if os.path.exists(f) and not again: R[name] = np.load(f); continue
        D = D or Drape(id); t = time.process_time(); q = D.run(path); R[name] = np.array([q[i] for i in range(len(path))]); np.save(f, R[name].astype(np.float32)); print(f'  {id} {name}: {time.process_time() - t:.0f} s', flush=True)
    return R
if __name__ == '__main__':
    q = argparse.ArgumentParser(); q.add_argument('ids', nargs='*'); q.add_argument('--cache', default='/tmp/folds'); q.add_argument('--again', action='store_true'); q.add_argument('--only', help='runs to do now, e.g. left90,both; nothing is written'); a = q.parse_args(); os.makedirs(a.cache, exist_ok=True); order = {'bottom': 0, 'top': 1}
    for id in a.ids or sorted((k for k in INDEX if INDEX[k]['kind'] in order), key=lambda k: order[INDEX[k]['kind']]):
        R = solve(id, a.cache, a.again, a.only and a.only.split(','))
        if a.only: continue
        write(id, layers(INDEX[id]['kind'], Garment(id).x, R)); m = json.load(open(A + '/garments/index.json')); m[id]['bend'] = 1; bake_rig.write(A + '/garments/index.json', m)
