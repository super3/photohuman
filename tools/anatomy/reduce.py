"""Step 3c: fewer triangles, parts in the order of the panel, everything a vertex needs. Reads fit, fibres and fields, writes out/small.npz and out/small.json (still plain arrays; pack.mjs turns them into the file for the web)."""
import os; from left import *; from groups import GROUPS, PASSIVE, meshes; from geo import Surface; from draw import normals; from body import J0, X, FULL; import fast_simplification as fs, re
from scipy.sparse.csgraph import connected_components; import scipy.sparse as sp
EDGE2 = dict(top=20, deep=60, bone=20, skull=12, inner=50, small=6)       # mm2 of surface for one triangle
SMALL = re.compile('phalanx|metacarp|metatars|carp|scaphoid|lunate|hamate|capitate|pisiform|trapez|triquetr|calcaneus|talus|navicular|cuneiform|cuboid', re.I); INNER = re.compile('ethmoid|vomer|sphenoid|palatine|concha', re.I)
V, F, C, P = load_left(); z = np.load(A + '/out/fit.npz'); Y = z['Y'].astype(float); bone = z['bone']; fb = np.load(A + '/out/fibres.npz'); fd = np.load(A + '/out/fields.npz'); v_, pq, D = fb['v'], fb['pq'], fb['D']; I4, W4, SH = fd['idx'].astype(int), fd['wgt'].astype(float), fd['share']
grp = {meshes(m, 'left'): i for i, (k, t, ms, n) in enumerate(GROUPS) for m in ms}; pas = {meshes(m, 'left'): k for k, ms in PASSIVE.items() for m in ms}; GI = {k: i for i, (k, *_ ) in enumerate(GROUPS)}
hand = [i for i, n in enumerate(FULL) if n.startswith('left_hand')]; foot = [i for i, n in enumerate(FULL) if n in ('left_foot', 'left_toe_base')]; wrist, ankle = J0[X('left_hand')], J0[X('left_foot')]
def far(i):
    """Tendons run on into hand and foot, where the skin is not transparent: cut 45 mm beyond the wrist and 50 mm beyond the ankle."""
    y = Y[i]; h = (np.isin(I4[i], hand) * W4[i]).sum(1) > .5; f = (np.isin(I4[i], foot) * W4[i]).sum(1) > .5; return h & (np.linalg.norm(y - wrist, axis=1) > .045) | f & (np.linalg.norm(y - ankle, axis=1) > .060) & (y[:, 1] < .06)
ra = next(p for p in P if p['name'] == 'Left rectus abdominis'); R = Y[ra['v0']:ra['v1']]; yb = np.arange(.7, 1.4, .01); edge = np.array([R[np.abs(R[:, 1] - y) < .012][:, 0].max() if (np.abs(R[:, 1] - y) < .012).any() else 0 for y in yb])
def cut(i, f, s):
    """Triangles where s > 0; new corners on s = 0 are added to all tables."""
    global V, Y, C, v_, pq, D, I4, W4, SH, bone
    sv = np.full(len(V), 1.); sv[i] = np.where(np.abs(s) < 3e-4, 0, s); mem = {}; add = []; o = []
    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in mem: mem[k] = len(V) + len(add); add.append((*k, sv[k[0]] / (sv[k[0]] - sv[k[1]])))
        return mem[k]
    for t in f:
        q = np.sign(sv[t])
        if (q >= 0).all(): (q > 0).any() and o.append(list(t)); continue
        if (q <= 0).all(): continue
        r = []
        for k in range(3):
            a, b = t[k], t[(k + 1) % 3]
            if sv[a] >= 0: r.append(a)
            if sv[a] * sv[b] < 0: r.append(mid(a, b))
        o += [[r[0], r[k], r[k + 1]] for k in range(1, len(r) - 1)]
    if add: a, b, u = (np.array(x) for x in zip(*add)); a, b = a.astype(int), b.astype(int); mx = lambda x: np.concatenate([x, x[a] + (x[b] - x[a]) * (u if x.ndim == 1 else u[:, None])]).astype(x.dtype); near = np.where(u < .5, a, b); V, Y, C, v_, pq, D, SH = map(mx, (V, Y, C, v_, pq, D, SH)); I4, W4, bone = (np.concatenate([x, x[near]]) for x in (I4, W4, bone))
    return np.array(o)
UNDER = {'Left latissimus dorsi': 'erector', 'Left external oblique': 'rectus_abdominis'}       # where these turn into a tendon sheet (tint), the muscle under it shows its effort
HEAD = list(z['names']).index('head'); out = []       # 'kept': bones of head, hands and feet, which in the muscle view lie under skin that stays
for p in P:
    n = p['name']; i = np.arange(p['v0'], p['v1']); f = F[p['f0']:p['f1']]; sk = p['layer'] == 'skeleton'
    if not sk: m = far(i); f = f[~m[f - p['v0']].any(1)]
    if not len(f): print('nothing left of', n); continue
    kind = {'cartilage': 'cartilage', 'tooth': 'tooth'}[p['tissue']] if p.get('tissue') in ('cartilage', 'tooth') else 'bone' if sk else pas.get(n, 'muscle'); g = grp.get(n, -1); todo = [(n, f, g, kind)]
    if n == 'Left external oblique': todo = [(n, None, g, kind)]
    if 'thoracolumbar' in n: todo = [(n, f, g, 'tendon')]
    for n_, f_, g_, k_ in todo:
        if f_ is None:                      # cut along the outer edge of the straight muscle of the belly: its tendon sheet over that muscle goes, for the muscle with its cross bands is what one wants to see
            y = Y[i]; q = np.where(y[:, 1] < yb[edge > 0].max() - .004, np.interp(y[:, 1], yb[edge > 0], np.convolve(np.pad(edge[edge > 0], 3, 'edge'), np.ones(7) / 7, 'valid')) * np.clip((yb[edge > 0].max() - .004 - y[:, 1]) / .06, 0, 1) ** .5 - .004, 0); f_ = cut(i, f, y[:, 0] - q)
        out.append(dict(name=n_, f=f_, group=g_, kind=k_, layer='kept' if sk and (SMALL.search(n) or bone[i[0]] == HEAD) else 'bone' if sk else 'deep' if p['layer'][0] == 'd' else 'top', source=p['source'], under=GI[UNDER[n]] if n in UNDER else g_, fma=p.get('fma', ''), src=n))
order = {'top': 0, 'deep': 1, 'bone': 2, 'kept': 3}; out.sort(key=lambda o: (order[o['layer']], o['group'] if o['group'] >= 0 else 99, o['name']))
A_ = lambda p, f: np.linalg.norm(np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]]), axis=1).sum() / 2 * 1e6
K = {k: [] for k in ('pos', 'idx', 'wgt', 'share', 'v', 'pq', 'dir', 'tint', 'ao')}; T = []; meta = []; nv = nt = 0; dev = []
for o in out:
    u = np.unique(o['f']); m = np.zeros(len(V), int); m[u] = np.arange(len(u)); f = m[o['f']]; p = Y[u]; a = A_(p, f); e2 = EDGE2[o['layer'] if o['layer'] != 'kept' else 'small' if SMALL.search(o['name']) else 'inner' if INNER.search(o['name']) else 'skull']
    n = int(np.clip(a / e2, 60, len(f)))
    if n < len(f) * .98: p2, f2 = fs.simplify((p * 1e3).astype(np.float32), f.astype(np.int32), target_reduction=float(1 - n / len(f)), agg=5); p2 = p2.astype(float) / 1e3
    else: p2, f2 = p, f
    q = np.unique(f2); r = np.full(len(p2), -1); r[q] = np.arange(len(q)); p2, f2 = p2[q], r[f2]; f2 = f2[(f2[:, 0] != f2[:, 1]) & (f2[:, 1] != f2[:, 2]) & (f2[:, 0] != f2[:, 2])]
    e = np.sort(np.concatenate([f2[:, [0, 1]], f2[:, [1, 2]], f2[:, [2, 0]]]), 1); e, c = np.unique(e, axis=0, return_counts=True); rim = np.zeros(len(p2), bool); rim[e[c == 1]] = True; p2[(np.abs(p2[:, 0]) < 4e-4) | rim & (p2[:, 0] < .004), 0] = 0       # the cut along the middle stays exactly there, or a slit opens between the halves
    d, _, t, b = Surface(p, f)(p2); s = u[f[t]]; mix = lambda x: (x[s] * (b if x.ndim == 1 else b[..., None])).sum(1); dev.append(np.abs(d))
    w = np.zeros((len(p2), len(FULL))); np.add.at(w, (np.arange(len(p2))[:, None, None], I4[s]), W4[s] * b[..., None]); k = np.argsort(-w, 1)[:, :4]; w = np.take_along_axis(w, k, 1); w /= w.sum(1, keepdims=True); dr = mix(D); dr /= np.linalg.norm(dr, axis=1, keepdims=True) + 1e-9
    # direction lies in the source's pose; carried into ours by the turn of the surface around it
    if o['layer'] in ('top', 'deep'):
        e = np.einsum('nka,nk->na', V[s] - V[s].mean(1, keepdims=True), np.einsum('nka,na->nk', V[s] - V[s].mean(1, keepdims=True), dr)); g1, g2 = V[s[:, 1]] - V[s[:, 0]], V[s[:, 2]] - V[s[:, 0]]; h1, h2 = Y[s[:, 1]] - Y[s[:, 0]], Y[s[:, 2]] - Y[s[:, 0]]; aa, bb, cc = (g1 * g1).sum(1), (g1 * g2).sum(1), (g2 * g2).sum(1); x, y = (dr * g1).sum(1), (dr * g2).sum(1); de = aa * cc - bb * bb + 1e-18; dr = ((cc * x - bb * y) / de)[:, None] * h1 + ((aa * y - bb * x) / de)[:, None] * h2; dr /= np.linalg.norm(dr, axis=1, keepdims=True) + 1e-9
    for key, val in (('pos', p2), ('idx', k), ('wgt', w), ('share', mix(SH)), ('v', mix(v_)), ('pq', mix(pq)), ('dir', dr), ('tint', mix(C[:, 0])), ('ao', mix(C[:, 1]))): K[key].append(val)
    T.append(f2 + nv); meta.append(dict(name=o['name'].replace('left ', '').replace('Left ', ''), group=o['group'], under=o['under'], kind=o['kind'], layer=o['layer'], source=o['source'], fma=o['fma'], v=[nv, len(p2)], t=[nt, len(f2)])); nv += len(p2); nt += len(f2)
K = {k: np.concatenate(v) for k, v in K.items()}; T = np.concatenate(T); dev = np.concatenate(dev) * 1e3; np.savez(A + '/out/small.npz', tri=T, **K); json.dump(meta, open(A + '/out/small.json', 'w'), indent=0)
for l in order: q = [m for m in meta if m['layer'] == l]; print(l, len(q), 'parts', sum(m['v'][1] for m in q), 'vertices', sum(m['t'][1] for m in q), 'triangles')
print('half body:', nv, 'vertices', nt, 'triangles; off the full surface mm: mean %.2f, 99 %% %.2f, max %.2f' % (dev.mean(), np.quantile(dev, .99), dev.max()))
