"""Left half of the source, cut cleanly at x = 0 (everything is mirrored when it is drawn), with tendon tint and shade taken apart again: out/left.npz, out/left.json."""
import json, re, numpy as np; from sjoints import load; from parts import HIDDEN
from place import A; lin = lambda c: ((np.array(c) / 255. + .055) / 1.055) ** 2.4
def clip(v, f, c):
    """Keeps x >= 0; corners nearer than 0.2 mm snap to the plane."""
    v = v.copy(); v[np.abs(v[:, 0]) < 2e-4, 0] = 0; s = np.sign(v[:, 0]); V, C, F, mem = list(v), list(c.astype(float)), [], {}
    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in mem: t = v[a, 0] / (v[a, 0] - v[b, 0]); p = v[a] + t * (v[b] - v[a]); p[0] = 0; mem[k] = len(V); V.append(p); C.append(c[a] + t * (c[b] - c[a].astype(float)))
        return mem[k]
    for t in f:
        q = s[t]
        if (q >= 0).all():
            if (q > 0).any(): F.append(t)
            continue
        if (q <= 0).all(): continue
        o = []
        for i in range(3):
            a, b = t[i], t[(i + 1) % 3]
            if s[a] >= 0: o.append(a)
            if s[a] * s[b] < 0: o.append(mid(a, b))
        F += [[o[0], o[i], o[i + 1]] for i in range(1, len(o) - 1)]
    return np.array(V), np.array(F, int).reshape(-1, 3), np.array(C)
def main():
    V, F, C, P = load(); ov, of, oc, op = [], [], [], []; nv = nf = 0; tn = lin([226, 214, 196]); mu = lin([168, 62, 52]); T = np.linspace(0, 1, 512); S_ = np.stack([lin(np.array([168, 62, 52]) + (np.array([226, 214, 196]) - np.array([168, 62, 52])) * t) for t in T]); rat = S_[:, 1] / S_[:, 0]
    for p in P:
        n = p['name']
        if p['side'] == 'right' or p.get('tissue') == 'eye' or 'External ear' in n or 'nasal cartilage' in n.lower() or 'alar cartilage' in n or p['layer'] != 'skeleton' and HIDDEN.search(n): continue
        v, f, c = V[p['v0']:p['v1']], F[p['f0']:p['f1']] - p['v0'], C[p['v0']:p['v1'], :3] / 255.
        if v[:, 0].min() < -1e-4 or p['side'] == 'midline': v, f, c = clip(v, f, c)
        u = np.unique(f); m = np.full(len(v), -1); m[u] = np.arange(len(u)); v, f, c = v[u], m[f], c[u]
        if p['layer'] == 'skeleton': t = np.zeros(len(v)); b = c.max(1); ao = b / np.quantile(b, .97)
        else: t = np.interp(c[:, 1] / np.maximum(c[:, 0], 1e-3), rat, T); ao = c[:, 0] / np.interp(t, T, S_[:, 0])
        if re.search('rectus femoris|vastus', n): s = np.clip(((.56 if 'rectus' in n else .505) - v[:, 1]) / .055, 0, 1); s = s * s * (3 - 2 * s); t = np.maximum(t, s); ao = np.maximum(ao, .85 * s)       # the source has the tendon above and below the kneecap as part of these, in the colour of muscle
        ov.append(v); of.append(f + nv); oc.append(np.c_[t, np.clip(ao, 0, 1)]); op.append({k: p[k] for k in p if k not in ('v0', 'v1', 'f0', 'f1')} | dict(v0=nv, v1=nv + len(v), f0=nf, f1=nf + len(f))); nv += len(v); nf += len(f)
    V, F, C = np.concatenate(ov), np.concatenate(of), np.concatenate(oc); np.savez_compressed(A + '/out/left.npz', V=V.astype(np.float32), F=F.astype(np.int32), C=C.astype(np.float32)); json.dump(op, open(A + '/out/left.json', 'w'), indent=0)
    ar = np.linalg.norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]), axis=1) / 2; b = np.concatenate([np.full(p['f1'] - p['f0'], p['layer'] == 'skeleton') for p in op]); print(len(op), 'parts', V.shape, F.shape, 'x min', V[:, 0].min(), 'area m2 bones', ar[b].sum().round(3), 'muscles', ar[~b].sum().round(3), 'shade range', np.quantile(C[:, 1], [.01, .1, .5, .9]).round(2))
def load_left(): z = np.load(A + '/out/left.npz'); return z['V'].astype(float), z['F'].astype(int), z['C'].astype(float), json.load(open(A + '/out/left.json'))
if __name__ == '__main__': main()
