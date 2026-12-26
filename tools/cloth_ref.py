"""Reference for src/cloth/nedo.js in 64-bit numbers: the same energy and network written down plainly, and a Newton solver that finds the exact end of every step.
Used by tools/test_cloth.py. Needs numpy and scipy."""
import json, struct
import numpy as np, scipy.sparse as sp, scipy.sparse.linalg as sl

norm = lambda a: np.sqrt((a * a).sum(-1))
SET = dict(stretch=10., area=20., bend=1e-3, fold=0., friction=.6, thickness=.002, contact=1000., slide=.01, hold=20., gravity=(0., -9.81, 0.), damping=0., accel=0., lift=False, stick=False)   # as CLOTH in nedo.js; lift and stick are three-drape's additions to NeDO

class Sheet:
    def __init__(s, rest, tri, mass, bend=None, hold=None):
        s.x0 = r = np.asarray(rest, float); s.T = T = np.asarray(tri, np.int64); s.n = n = len(r); s.m = np.asarray(mass, float); s.h = np.zeros(n) if hold is None else np.asarray(hold, float); s.held = s.h > .999; b = np.ones(n) if bend is None else np.asarray(bend, float)
        a, c = r[T[:, 1]] - r[T[:, 0]], r[T[:, 2]] - r[T[:, 0]]; k = np.cross(a, c); s.A = norm(k) / 2; u = a / norm(a)[:, None]; v = np.cross(k / norm(k)[:, None], u)
        s.D = np.linalg.inv(np.stack([np.stack([(u * a).sum(1), (u * c).sum(1)], 1), np.stack([(v * a).sum(1), (v * c).sum(1)], 1)], 1))
        half = {(a, b): c for t in T.tolist() for a, b, c in (t, t[1:] + t[:1], t[2:] + t[:2])}; s.H = H = np.array([(c, half[b, a], a, b) for (a, b), c in half.items() if a < b and (b, a) in half]); s.E = np.array(sorted({(min(e), max(e)) for e in half})); s.edge = norm(r[s.E[:, 0]] - r[s.E[:, 1]]).mean()
        s.w = norm(r[H[:, 3]] - r[H[:, 2]]) * b[H].mean(1); s.th0 = np.zeros(len(H)); s.th0 = s.angles(r)[0]
        i = np.r_[s.E[:, 0], s.E[:, 1], np.arange(n)]; j = np.r_[s.E[:, 1], s.E[:, 0], np.arange(n)]; s.M = sp.csr_matrix((1 / np.bincount(j, minlength=n)[j], (j, i)), (n, n))
    def angles(s, x):
        """Angle at every fold minus the one at rest, and how it changes with its four corners (across, across, edge, edge)."""
        p, q, a, b = (x[s.H[:, k]] for k in range(4)); N, M, e = np.cross(a - p, b - p), np.cross(b - q, a - q), b - a; l = norm(e); nn, mm = (N * N).sum(1), (M * M).sum(1); ok = (nn >= 1e-12) & (mm >= 1e-12) & (l >= 1e-6); nn, mm, l = (np.where(ok, z, 1) for z in (nn, mm, l))
        t = np.arctan2((e * np.cross(N, M)).sum(1) / l, (N * M).sum(1)) - s.th0; t = (t - 2 * np.pi * np.round(t / 2 / np.pi)) * ok; N, M = N / nn[:, None], M / mm[:, None]; d = lambda y: (y * e).sum(1)[:, None] / l[:, None]
        return t, np.stack([-l[:, None] * N, -l[:, None] * M, d(b - p) * N + d(b - q) * M, -d(a - p) * N - d(a - q) * M], 1) * ok[:, None, None]

class Step:
    """The energy of one step from x with speed v: planes = [(P, S)…], P = normal and offset at the end of the step, S = way of the surface."""
    def __init__(s, sheet, x, v, dt, to=None, planes=(), slid=None, **o):
        o = s.o = {**SET, **o}; s.c = sheet; s.x, s.dt = x, dt; s.to = sheet.x0 if to is None else to; s.g = np.array(o['gravity']); s.slid = 0 if slid is None else slid; h = np.where(sheet.held, 0, sheet.h)
        s.P = [(np.asarray(P, float), np.zeros((sheet.n, 3)) if S is None else np.asarray(S, float)[:, :3]) for P, S in planes]; y = x + dt * np.exp(-o['damping'] * dt) * v
        if o['lift']:
            for P, _ in s.P: y = y + np.maximum(.95 * o['thickness'] - s.gap(y, P), 0)[:, None] * P[:, :3]
        k, q = sheet.m / dt ** 2, sheet.m * o['hold'] ** 2 * h / (1 - h); s.free = y; s.k = k + q; s.y = (k[:, None] * y + sheet.m[:, None] * (s.g + o['accel']) + q[:, None] * s.to) / s.k[:, None]
    @staticmethod
    def gap(x, P): return np.where(P[:, 3] > -999, (x * P[:, :3]).sum(1) - P[:, 3], 1.)
    def __call__(s, x, hess=False, load=None):
        """Energy, slope (0 where held) and, if asked for, a positive approximation of the second derivative. load: friction as if pressed this hard, to make it a proper energy."""
        c, o = s.c, s.o; T = c.T; D = c.D; d = x - s.y; e = (s.k * (d * d).sum(1)).sum() / 2; g = s.k[:, None] * d; mu, be = o['stretch'], o['area'] + o['stretch']; B = [np.einsum('i,jk->ijk', s.k, np.eye(3))] if hess else None
        for j, (P, S) in enumerate(s.P):
            n = P[:, :3]; p = np.maximum(o['thickness'] - s.gap(x, P), 0); L = o['contact'] * p * p / o['thickness']; e += (L * p).sum() / 3; g -= L[:, None] * n; u = x - s.x - S + s.slid; u = u - (u * n).sum(1)[:, None] * n; r, eps = norm(u), o['slide'] * s.dt; q = np.minimum(r / eps, 1); F = o['friction'] * (L if load is None else load[j])
            e += (F * np.where(r < eps, r * q * (1 - q / 3), r - eps / 3)).sum(); w = F * np.where(r < eps, (2 - q) / eps, 1 / np.maximum(r, eps)); g += w[:, None] * u
            if hess: N = n[:, :, None] * n[:, None]; B[0] += (2 * o['contact'] * p / o['thickness'])[:, None, None] * N + w[:, None, None] * (np.eye(3) - N)
        a, b = x[T[:, 1]] - x[T[:, 0]], x[T[:, 2]] - x[T[:, 0]]; f = np.stack([a * D[:, 0, 0, None] + b * D[:, 1, 0, None], a * D[:, 0, 1, None] + b * D[:, 1, 1, None]], 1); k = np.cross(f[:, 0], f[:, 1]); J = np.maximum(norm(k), 1e-10); u = k / J[:, None]
        e += (c.A * (mu / 2 * ((f * f).sum((1, 2)) - 2 * J) + be / 2 * (J - 1) ** 2)).sum(); dJ = np.stack([np.cross(f[:, 1], u), np.cross(u, f[:, 0])], 1); P = c.A[:, None, None] * (mu * f + (be * (J - 1) - mu)[:, None, None] * dJ)
        W = np.stack([-D.sum(1), D[:, 0], D[:, 1]], 1); G = np.einsum('ivk,ikc->ivc', W, P); t, dt = c.angles(x); e += (o['bend'] * c.w * t * t * (1 + o['fold'] / 2 * t * t)).sum() / 2; R = (o['bend'] * c.w * t * (1 + o['fold'] * t * t))[:, None, None] * dt
        for I, V in ((T, G), (c.H, R)):
            for q in range(3): g[:, q] += np.bincount(I.ravel(), V[:, :, q].ravel(), minlength=c.n)
        g[c.held] = 0
        if not hess: return e, g
        C = lambda v: np.stack([np.stack([0 * v[:, 0], -v[:, 2], v[:, 1]], 1), np.stack([v[:, 2], 0 * v[:, 0], -v[:, 0]], 1), np.stack([-v[:, 1], v[:, 0], 0 * v[:, 0]], 1)], 1); Q = np.concatenate([-C(f[:, 1]), C(f[:, 0])], 2); U = np.eye(3) - u[:, :, None] * u[:, None]
        Z = np.zeros((len(T), 6, 6)); Z[:, :3, 3:] = -C(u); Z[:, 3:, :3] = C(u); q = dJ.reshape(-1, 6); K = mu * np.eye(6) + be * q[:, :, None] * q[:, None] + (be * (J - 1) - mu)[:, None, None] * (np.einsum('iaj,iab,ibk->ijk', Q, U, Q) / J[:, None, None] + Z)
        l, v = np.linalg.eigh((K + K.transpose(0, 2, 1)) / 2); K = np.einsum('iak,ik,ibk->iab', v, np.maximum(l, 0) * c.A[:, None], v).reshape(-1, 2, 3, 2, 3); K = np.einsum('iva,iacbd,iwb->ivcwd', W, K, W); q = dt.reshape(-1, 12); B2 = ((o['bend'] * c.w * (1 + 3 * o['fold'] * t * t))[:, None, None] * q[:, :, None] * q[:, None]).reshape(-1, 4, 3, 4, 3)
        I, J_, V = [], [], []
        for idx, M in ((np.arange(c.n)[:, None], B[0][:, None, :, None]), (T, K), (c.H, B2)):
            m = idx.shape[1]; r = (3 * idx[:, :, None] + np.arange(3)).reshape(len(idx), -1); I.append(np.repeat(r, 3 * m, 1).ravel()); J_.append(np.tile(r, (1, 3 * m)).ravel()); V.append(M.reshape(-1))
        return e, g, sp.csc_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(J_))), (3 * c.n,) * 2)
    def loads(s, x): return [s.o['contact'] * np.maximum(s.o['thickness'] - s.gap(x, P), 0) ** 2 / s.o['thickness'] for P, _ in s.P]
    def solve(s, x=None, tol=1e-7, most=60):
        """The exact end of the step, by Newton's method."""
        c = s.c; x = (s.free if x is None else x).copy(); x[c.held] = s.to[c.held]; free = np.repeat(~c.held, 3); F = np.flatnonzero(free)
        for it in range(most):
            L = s.loads(x); e, g, H = s(x, True, L); d = np.zeros(3 * c.n); d[F] = sl.splu(H[F][:, F], permc_spec='MMD_AT_PLUS_A', diag_pivot_thresh=0, options=dict(SymmetricMode=True)).solve(-g.ravel()[F]); d = d.reshape(-1, 3); far = norm(d).max(); d *= min(1, .02 / max(far, 1e-12)); t = 1.
            while t > 1e-4 and s(x + t * d, load=L)[0] > e + 1e-4 * t * (g * d).sum() + 1e-15: t /= 2
            x = x + t * d
            if far < tol: break
        s.rounds = it + 1; return x

class Net:
    """The network from assets/cloth/nedo.bin (either width) with what it remembers between rounds."""
    def __init__(s, path, kind='<f2'):
        b = open(path, 'rb').read(); n = struct.unpack('<I', b[4:8])[0]; h = json.loads(b[8:8 + n]); d = np.frombuffer(b, kind, offset=8 + n).astype(float).reshape(-1, 4); s.W = W = h['width']; q = W // 4; at = h['at']; s.start = np.log(h['scale']); s.most = np.log(.0085)
        mat = lambda k, r, c: d[at[k]:at[k] + r * c].reshape(r, c, 4).transpose(0, 2, 1).reshape(4 * r, c); vec = lambda k, r: d[at[k]:at[k] + r].ravel(); s.L = {k: (mat(k, r, c), vec(k + '_b', r)) for k, r, c in (('in1', q, 9), ('in2', q, W), ('mean', q, W), ('dir1', q, W), ('dir2', 1, W), ('scale1', q, W), ('scale2', 1, W))}
        m = d[at['mlp']:].reshape(W, 1 + 2 * W, 4); s.wide = m[:, 1:1 + W].transpose(0, 2, 1).reshape(4 * W, W), m[:, 0].ravel(); s.narrow = m[:, 1 + W:].reshape(W, q, 4, 4).transpose(1, 3, 0, 2).reshape(W, 4 * W), vec('narrow_b', q); s.forget(1)
    def forget(s, n): s.last = np.zeros((n, 3)); s.move = np.zeros((n, 3)); s.ls = np.full(3, s.start)
    def __call__(s, c, g):
        """Next move of every vertex of sheet c from the slope g."""
        from scipy.special import erf
        lin = lambda k, x: x @ (s.L[k] if isinstance(k, str) else k)[0].T + (s.L[k] if isinstance(k, str) else k)[1]; unit = lambda x: (x - x.mean(-1, keepdims=True)) / np.sqrt(x.var(-1, keepdims=True) + 1e-5); silu = lambda x: x / (1 + np.exp(-x)); soft = lambda x: 10 * np.tanh(x / 10); g = np.where(c.held[:, None], 0, g)
        s.rms = max(1e-30, np.sqrt((g * g).sum() / 3 / max(1, (~c.held).sum()))); s.f = np.concatenate([soft(g / s.rms), soft(np.where(c.held[:, None], 0, s.last) / s.rms), soft(np.where(c.held[:, None], 0, s.move) / np.exp(s.ls))], 1)
        s.h = lin('in2', silu(lin('in1', s.f))); x = s.h + lin('mean', c.M @ unit(s.h)); y = lin(s.wide, unit(x)); y = y * (1 + erf(y / 2 ** .5)) / 2; s.z = unit(x + lin(s.narrow, y)); s.dir = np.tanh(lin('dir2', silu(lin('dir1', s.z)))[:, :3])
        s.ls = np.maximum(s.ls + 2 * np.tanh(lin('scale2', silu(lin('scale1', s.z.mean(0))))[:3] / 2) - 1, -20); s.last = g; s.move = np.where(c.held[:, None], 0, np.exp(s.ls) * s.dir); s.ls = np.minimum(s.ls, s.most); return s.move

class Sim:
    """A sheet through time: solve = 'exact' or a Net with `rounds` per step. home: the targets are where the skeleton puts the cloth, see `home` and `follow` in nedo.js. near, most: when the exact solution is good enough (metres, rounds)."""
    def __init__(s, sheet, solve='exact', rounds=5, guard=True, **o): s.c, s.solve, s.rounds, s.guard, s.o = sheet, solve, rounds, guard, o; s.trace = None; s.saved = 0; s.near, s.most = 1e-5, 60; s.put(sheet.x0)
    def put(s, x): s.x = s.to = np.array(x, float); s.v = np.zeros_like(s.x); s.before = np.zeros(s.c.n); s.slid = np.zeros_like(s.x); s.solve == 'exact' or s.solve.forget(s.c.n)
    def first(s, st):
        """Where the search starts: carried on by its speed, and what fell faster in the last step goes on falling faster."""
        G = np.linalg.norm(st.g); x = st.free.copy(); u = st.g / max(G, 1e-30); x += (np.clip((s.v @ u - s.before) * st.dt, 0, G * st.dt ** 2))[:, None] * u; x += st.o.get('follow', 0) * (s.x + st.to - s.to - x); x[s.c.held] = st.to[s.c.held]; return x
    def step(s, dt, to=None, planes=()):
        c = s.c; st = s.st = Step(c, s.x, s.v, dt, to, planes, s.slid, **s.o); x = s.first(st); low = 1e30
        if s.solve == 'exact': x = st.solve(x, s.near, s.most)
        else:
            for _ in range(s.rounds):
                g = st(x)[1]; m = s.solve(c, g); r = s.solve.rms
                if r < low: low, best = r, x
                x = x + m
                if s.trace is not None: s.trace.append(dict(g=g, h=s.solve.h, dir=s.solve.dir, x=x))
            steep = (st.o['stretch'] + st.o['area']) * c.edge; q = min(r, norm(g).sum() / max(1, (~c.held).sum()) / 1.732) / steep
            if s.guard and not r <= max(3 * low, .03 * steep): x, q = best, low / steep; s.solve.forget(c.n)
            if s.o.get('home'): q = np.clip((q - .3) / .9, 0, 1); s.saved = q = q * q * (3 - 2 * q); x = x + q * (st.to - x)
        go = x - s.x; lim = st.o['slide'] * dt; s.slid = np.zeros_like(x)
        if st.o['lift']:
            y = s.x + dt * s.v
            for P, S in st.P: go = go - (np.maximum(((go - S) * P[:, :3]).sum(1), 0) * (st.gap(y, P) < .95 * st.o['thickness']) * ~c.held)[:, None] * P[:, :3]
        if st.o['stick']:
            for P, S in st.P: k = x - s.x - S + st.slid; k = k * np.minimum(1, lim / np.maximum(norm(k), 1e-30))[:, None]; s.slid = np.where((st.gap(x, P) < st.o['thickness'])[:, None], k, s.slid)
        G = np.linalg.norm(st.g); s.before = s.v @ (st.g / max(G, 1e-30)); s.v = go / dt
        if s.saved: s.v += s.saved * ((st.to - s.to) / dt - s.v)
        s.x = x; s.to = st.to; return x
