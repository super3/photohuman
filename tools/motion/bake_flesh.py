"""Which skin a tensed muscle lifts, and which skin swings when the body lands: assets/anatomy/flesh.bin, read by src/motion/flesh.js.   python3 tools/motion/bake_flesh.py [folder of the anatomy]   (about a minute; numpy, scipy, numba)
Bulge: from every point of the left half of the neutral body a ray goes straight into it. What it crosses of each muscle before the first bone is how thick that muscle is there. A muscle that shortens by a fifth and keeps its volume gets an eighth thicker (THICKER);
tendons do not, and what lies deep shows less. The result is evened out along the skin and never rises faster than STEEP, so whole limbs swell and nothing gets an edge. Every point keeps its two strongest muscles.
Soft regions: chest (where the slider "bust" acts), belly (where "waist" acts), buttocks, thighs, calves, the back of the upper arms, flanks (where "weight" acts beside the waist). Every point keeps its two strongest, less the third; a share falls to nothing at the edge and never by more than FALL a cm, so what swings passes into what stays without a line.
The muscles come from assets/anatomy, so this file is under the same licence as they are: CC BY-SA 4.0. After a change of the body's shape or of the anatomy: run this again.
flesh.bin (gzip): six numbers of 16 bits: format, vertices of the body, rounded stance, number n of points; then 8 columns of n bytes, each the difference to the byte before: first muscle (2 x group + 0 left, 1 right; 255 none), its lift at full effort (UNIT mm), second muscle, its lift, soft region (REGIONS; 255 none), its share (/255), second soft region, its share.
The points are those of the left half and the middle in their order; the right half is the mirror image."""
import os, sys, json, gzip, numpy as np, numba as nb, scipy.sparse as sp
from scipy.sparse.linalg import splu
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); import bake_rig
FROM = sys.argv[1] if len(sys.argv) > 1 else bake_rig.ASSETS + '/anatomy'; TO = bake_rig.ASSETS + '/anatomy/flesh.bin'
THICKER = .2; MOST = 6.; UNIT = .025; STEEP = .37; FALL = .2; SPREAD = .013; WIDE = .02; DEEP = .03; REACH = .08            # share of the thickness; mm at most, step of the file; mm for each cm along the skin; metres: how far lifts and soft regions are evened out (one standard deviation), how deep a muscle still shows, length of a ray
REGIONS = ['left_chest', 'right_chest', 'belly', 'left_buttock', 'right_buttock', 'left_thigh', 'right_thigh', 'left_calf', 'right_calf', 'left_arm', 'right_arm', 'left_flank', 'right_flank']
M = json.load(open(bake_rig.ASSETS + '/human.json')); F = bake_rig.File(bake_rig.ASSETS + '/human.bin', M); P = F.get('base').astype(float); MIR = F.get('mirror').astype(int); RING = F.get('ring').astype(int); n = len(P); D = F.get('bodyDelta'); slider = lambda s: D[M['bodySliders'].index(s)]
g = F.get('rGeo').astype(int); T = np.concatenate([g[F.get('idx_skinHead')], g[F.get('idx_skinBody')]]).reshape(-1, 3); unit = lambda x: x / (np.linalg.norm(x, axis=-1, keepdims=True) + 1e-12); step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def normals(P): q = P[RING] - P[:, None]; return unit(np.cross(q, np.roll(q, -1, 1)).sum(1))
N = normals(P); LEFT = np.where((P[:, 0] > P[MIR, 0]) | (P[:, 0] == P[MIR, 0]) & (np.arange(n) <= MIR))[0]      # flesh.js finds the same points in the same way

# ---------- evening out along the skin ----------
def heat(size):
    """Solver that spreads a field over the skin like warmth, by `size` metres."""
    a, b, c = (P[T[:, k]] for k in range(3)); L = sp.csr_matrix((n, n)); area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2; mass = np.zeros(n); [np.add.at(mass, T[:, k], area / 3) for k in range(3)]
    for i, j, k in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
        u, v = P[T[:, i]] - P[T[:, k]], P[T[:, j]] - P[T[:, k]]; w = np.clip((u * v).sum(1) / (np.linalg.norm(np.cross(u, v), axis=1) + 1e-12), .02, 5) / 2; I, J = T[:, i], T[:, j]; W = sp.csr_matrix((np.r_[w, w], (np.r_[I, J], np.r_[J, I])), (n, n)); L = L + sp.diags(np.asarray(W.sum(1)).ravel()) - W
    mass += 1e-12; lu = splu((sp.diags(mass) + size ** 2 / 6 * L).tocsc())
    def run(x):
        for _ in range(3): x = lu.solve(mass[:, None] * x if x.ndim > 1 else mass * x)
        return x
    return run
@nb.njit(cache=True)
def slopes(f, R, L, steep):
    """Lowers what rises faster than `steep`: every point is at most its neighbour plus the way to it."""
    for _ in range(400):
        most = 0.
        for order in (1, -1):
            for q in range(len(f)):
                i = q if order > 0 else len(f) - 1 - q
                for k in range(8):
                    m = f[R[i, k]] + steep * L[i, k]
                    if f[i] > m + 1e-6: most = max(most, f[i] - m); f[i] = m
        if most < 1e-4: break
    return f

# ---------- the muscles under the skin ----------
def anatomy():
    m = json.load(open(FROM + '/anatomy.json')); b = np.frombuffer(gzip.open(FROM + '/anatomy.bin.gz').read(), np.uint8); k = m['n']
    def get(name):
        a = m['arrays'][name]; out = []
        for c in range(a['k']):
            wide = a['bits'] == 16; at = a['off'] + c * k * (2 if wide else 1); z = b[at:at + k].astype(int) | (b[at + k:at + 2 * k].astype(int) << 8 if wide else 0); v = np.cumsum((z >> 1) ^ -(z & 1)) % (65536 if wide else 256); out.append(v * a.get('scale', 1) + (a.get('add') or [0] * 9)[c])
        return np.array(out).T.astype(float)
    t = m['arrays']['tri']; c = b[t['off']:t['off'] + t['n']].astype(int) | b[t['off'] + t['n']:t['off'] + 2 * t['n']].astype(int) << 8; tri = (np.r_[0, np.cumsum(c == 0)[:-1]] - c).reshape(-1, 3); part = np.zeros(k, int)
    for i, p in enumerate(m['parts']): part[p['v'][0]:p['v'][0] + p['v'][1]] = i
    x, tint = get('pos'), get('tint')[:, 0] / 255; q = part[tri[:, 0]]; return m, np.r_[x, x * [-1, 1, 1]], np.r_[tri, tri[:, ::-1] + k], np.r_[q, q + len(m['parts'])], np.r_[tint, tint]
@nb.njit(fastmath=True, cache=True)
def cast(O, D, A, E, G, C, S, reach):
    """Where rays cross triangles: distance, triangle, 1 going in or -1 coming out, and the place in the triangle."""
    n = len(O); most = 48; H = np.full((n, most), 9.); I = np.full((n, most), -1); W = np.zeros((n, most)); B = np.zeros((n, most, 2))
    for i in range(n):
        q = 0; x, y, z = O[i]; a, b, c = D[i]
        for j in range(len(A)):
            px = C[j, 0] - x; py = C[j, 1] - y; pz = C[j, 2] - z; d = px * a + py * b + pz * c
            if d < -S[j] or d > reach + S[j] or px * px + py * py + pz * pz - d * d > S[j] ** 2: continue
            e = E[j]; f = G[j]; hx = b * f[2] - c * f[1]; hy = c * f[0] - a * f[2]; hz = a * f[1] - b * f[0]; det = e[0] * hx + e[1] * hy + e[2] * hz
            if abs(det) < 1e-14: continue
            sx = x - A[j, 0]; sy = y - A[j, 1]; sz = z - A[j, 2]; u = (sx * hx + sy * hy + sz * hz) / det; qx = sy * e[2] - sz * e[1]; qy = sz * e[0] - sx * e[2]; qz = sx * e[1] - sy * e[0]; v = (a * qx + b * qy + c * qz) / det; h = (f[0] * qx + f[1] * qy + f[2] * qz) / det
            if u < 0 or v < 0 or u + v > 1 or h < 0 or h > reach or q >= most: continue
            H[i, q] = h; I[i, q] = j; W[i, q] = 1. if det > 0 else -1.; B[i, q] = u, v; q += 1
    return H, I, W, B
def thickness():
    """Metres of each muscle (2 x group + side) under every point of the skin, and of everything soft before the first bone."""
    m, X, tri, part, tint = anatomy(); a, b, c = (X[tri[:, k]] for k in range(3)); C = (a + b + c) / 3; S = np.max([np.linalg.norm(x - C, axis=1) for x in (a, b, c)], 0); K = len(m['parts']); IN = .004; at = LEFT[P[LEFT, 1] < 1.52]; H, I, W, B = cast(P[at] + N[at] * IN, -N[at], a, b - a, c - a, C, S, REACH)
    out = np.zeros((n, 100)); soft = np.zeros(n)
    for q, i in enumerate(at):
        o = np.argsort(H[q]); o = o[I[q, o] >= 0]; inside = {}; bone = next((H[q, k] for k in o if m['parts'][part[I[q, k]] % K]['kind'] == 'bone' and H[q, k] > IN), REACH); soft[i] = bone - IN
        for k in o:
            x, j = H[q, k], I[q, k]; p = part[j]; what = m['parts'][p % K]
            if x > bone or what['kind'] != 'muscle' or what['group'] < 0: continue
            u, v = B[q, k]; t = tint[tri[j]] @ (1 - u - v, u, v)
            if W[q, k] > 0: inside[p] = x, t
            elif p in inside: y, s = inside.pop(p); out[i, 2 * what['group'] + (p >= K)] += (x - y) * (1 - (s + t) / 2) * np.exp(-max(0, y - IN) / DEEP)
    r = MIR[LEFT]; both = r == LEFT; flip = out[LEFT].reshape(-1, 50, 2)[:, :, ::-1].reshape(-1, 100); out[r] = np.where(both[:, None], (out[r] + flip) / 2, flip); soft[r] = soft[LEFT]; return [q['key'] for q in m['groups']], out, soft

# ---------- the two halves of the file ----------
def bulge(lift, even):
    """Two muscles for every point and how far they lift it, mm."""
    keep = 1 - np.minimum(1, 1.6 * weight('hand', *(f'hand_{f}_{k}' for f in ('thumb', 'index', 'middle', 'ring', 'pinky') for k in (1, 2, 3)), 'foot', 'toe_base')); keep = even(keep) * step(1.44, 1.36, P[:, 1] - .25 * np.abs(P[:, 0]))      # nothing at hands, feet and neck
    L = np.stack([even(lift[:, k]) for k in range(100)], 1) * THICKER * 1e3; L = np.clip(L, 0, None) * keep[:, None]; all_ = L.sum(1); L *= (MOST * np.tanh(all_ / MOST) / (all_ + 1e-9))[:, None]
    way = np.linalg.norm(P[RING] - P[:, None], axis=2) * 100; way[RING == np.arange(n)[:, None]] = 9; gentle = lambda f: slopes(f.copy(), RING, way, STEEP)
    L = np.stack([gentle(f) for f in L.T], 1); L = np.clip(L - np.sort(L, 1)[:, -3:-2], 0, None)      # less the third: so nothing jumps where second and third change places
    for _ in range(4): L = np.stack([gentle(f) for f in L.T], 1); all_ = L.sum(1); L *= (gentle(all_) / (all_ + 1e-9))[:, None]
    o = np.argsort(-L, 1)[:, :2]; return o, np.take_along_axis(L, o, 1)
def shares(soft, even):
    """Two soft regions and the share of every point in them."""
    x, y, z = P.T; x = (x - x[MIR]) / 2; side = np.abs(x); up = lambda a, b, c, d: step(a, b, y) * step(d, c, y); swell = lambda s, from_: (lambda d: np.clip(d / d.max() - from_, 0, None) / (1 - from_))((slider(s) * N).sum(1)); leg, shin, upper = weight('leg'), weight('knee'), weight('arm'); arm = upper + weight('elbow', 'hand'); deep = even(np.where(soft > 0, soft, 0))
    joint = dict(zip(M['joints'], F.get('joints').astype(float))); a, b = joint['left_arm'], joint['left_elbow']; along = ((np.c_[side, y, z] - a) @ (b - a)) / ((b - a) @ (b - a))      # 0 at the shoulder, 1 at the elbow
    chest = np.maximum(swell('bust', .08) ** .7, .3 * step(-.1, .4, N[:, 2])) * up(1.09, 1.16, 1.36, 1.44) * step(-.05, .06, x) * step(.5, .1, arm)      # that of the left side; it ends a little beyond the middle, so what lies between both goes along with either
    belly = (swell('waist', .1) + swell('weight', .1) * up(.82, .92, 1.1, 1.2)) * step(-.1, .5, N[:, 2]) * step(-.02, .06, z)
    seat = np.clip(-N[:, 2], 0, 1) ** .7 * up(.76, .85, .93, 1.02) * step(.14, .10, np.abs(side - .09)) * step(.0, .02, side) * (z < 0) * (arm < .1); thigh = leg * up(.50, .60, .68, .80) * step(.012, .045, deep); calf = shin * up(.18, .27, .36, .45) * step(.008, .035, deep) * step(.3, -.4, N[:, 2])
    back = upper * step(.08, .35, along) * step(.95, .68, along) * step(.45, -.45, N[:, 2]); flank = swell('weight', .1) * up(.93, 1.0, 1.06, 1.15) * step(.25, .7, np.abs(N[:, 0])) * step(.1, .0, arm)
    way = np.linalg.norm(P[RING] - P[:, None], axis=2) * 100; way[RING == np.arange(n)[:, None]] = 9; A = np.stack([even(f) for f in (chest, belly, seat, thigh, calf, back, flank)], 1); A = np.insert(A, 1, A[MIR, 0], 1); A /= A.max(0); A /= np.maximum(1, A.sum(1))[:, None]
    A = np.clip(A - np.sort(A, 1)[:, -3:-2], 0, None); A /= A.max(0); A[np.ix_(x <= 0, np.arange(8) > 2)] = 0; A = np.stack([slopes(f.copy(), RING, way, FALL) for f in A.T], 1); A[:, 3:] = np.maximum(A, A[MIR])[:, 3:]      # limbs, buttocks and flanks of the left never touch those of the right: the middle stays
    A /= np.maximum(1, A.sum(1))[:, None]
    o = np.argsort(-A, 1, kind='stable')[:, :2]; right = (x < 0).astype(int); return np.array([[0, 0], [1, 1], [2, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]])[o, right[:, None]], np.take_along_axis(A, o, 1)
def weight(*joints):
    """How much of every point hangs on these joints of either side, helpers included."""
    names = M['joints'] + M['rig']['joints']; names += [h['of'] for h in M['rig']['helpers']]; hit = np.array([float(any(w == s + j for s in ('left_', 'right_') for j in joints)) for w in names] + [0.] * 99); return (hit[F.get('skinIdx')] * F.get('skinWgt') / 255.).sum(1)
def made():
    even = heat(SPREAD); keys, lift, soft = thickness(); groups, v = bulge(lift, even); region, s = shares(soft, heat(WIDE)); return keys, groups, v, region, s
def write(groups, v, region, s):
    q = np.round(v / UNIT).clip(0, 255).astype(np.uint8); G = np.where(q > 0, groups, 255).astype(np.uint8); s = np.round(s * 255).astype(np.uint8); region = np.where(s > 0, region, 255).astype(np.uint8); cols = [G[:, 0], q[:, 0], G[:, 1], q[:, 1], region[:, 0], s[:, 0], region[:, 1], s[:, 1]]
    head = np.array([2, n, round(M['stance']), len(LEFT), 0, 0], np.uint16).tobytes(); body = b''.join(np.diff(c[LEFT].astype(np.uint8), prepend=np.uint8(0)).astype(np.uint8).tobytes() for c in cols); os.makedirs(os.path.dirname(TO), exist_ok=True); open(TO, 'wb').write(gzip.compress(head + body, 9, mtime=0)); return cols
if __name__ == '__main__':
    keys, groups, v, region, s = made(); write(groups, v, region, s); print(os.path.getsize(TO), 'bytes')
    for k, name in enumerate(keys): w = np.where(groups == 2 * k, v, 0).sum(1); print(f'{name:22s} lifts {w.max():4.1f} mm at', P[w.argmax()].round(2) if w.max() else '')
    for k, name in enumerate(REGIONS): w = np.where(region == k, s, 0).sum(1); print(f'{name:13s} {(w > .5).sum():5d} points over a half, middle', ((P * w[:, None]).sum(0) / w.sum()).round(3))
