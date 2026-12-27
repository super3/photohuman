"""Joint centres of the source, from its bones (left side; right = mirror). Names as in our skeleton."""
import json, numpy as np, os
from place import A
def load(): z = np.load(A + '/out/source.npz'); return z['V'].astype(float), z['F'].astype(int), z['C'], json.load(open(A + '/out/source.json'))
def sphere(p, it=60):
    """Centre and radius of the best sphere, points far from it left out."""
    w = np.ones(len(p))
    for _ in range(it): B = np.c_[2 * p, np.ones(len(p))]; s = np.linalg.lstsq(B * w[:, None], (p ** 2).sum(1) * w, rcond=None)[0]; c = s[:3]; r = np.sqrt(s[3] + c @ c); e = np.abs(np.linalg.norm(p - c, axis=1) - r); w = 1 / (1 + (e / .0008) ** 2)
    return c, r
def joints():
    V, F, C, P = load(); B = lambda n: V[(lambda q: slice(q['v0'], q['v1']))(next(p for p in P if p['name'] == n))]; J = {}; top = lambda p, d: p[p[:, 1] > p[:, 1].max() - d]; low = lambda p, d: p[p[:, 1] < p[:, 1].min() + d]
    fe, ti, fi, hu, ra, ul = [B('Left ' + n) for n in ('femur', 'tibia', 'fibula', 'humerus', 'radius', 'ulna')]; h = top(fe, .05); h = h[h[:, 0] < h[:, 0].min() + .035]; J['left_leg'], r = sphere(h); print('femoral head radius mm', r * 1e3)
    k = low(fe, .035); J['left_knee'] = np.array([(k[:, 0].min() + k[:, 0].max()) / 2, k[:, 1].min() + .022, np.median(k[:, 2])]); m, l = low(ti, .012), low(fi, .012); a = (m.mean(0) + l.mean(0)) / 2; ta = B('Left talus'); c = top(ta, .012).mean(0); J['left_foot'] = np.array([(m.mean(0)[0] + l.mean(0)[0]) / 2, c[1] - .008, c[2]])
    mt = [B(f'Left {n} metatarsal bone') for n in ('first', 'second', 'third', 'fourth', 'fifth')]; e = [q[q[:, 2] > q[:, 2].max() - .012].mean(0) for q in mt]; J['left_toe_base'] = (e[0] + e[1]) / 2; print('metatarsal heads', np.round(e, 3).tolist())
    h = top(hu, .045); h = h[h[:, 0] < np.median(h[:, 0])]; J['left_arm'], r = sphere(h); print('humeral head radius mm', r * 1e3); k = low(hu, .022); i, o = k[k[:, 0].argmin()], k[k[:, 0].argmax()]; J['left_elbow'] = np.array([(i[0] + o[0]) / 2, np.median(low(hu, .012)[:, 1]) + .004, np.median(low(hu, .012)[:, 2])]); print('epicondyles', i, o)
    lu, sc = B('Left lunate'), B('Left scaphoid'); J['left_hand'] = (low(ra, .006).mean(0) * .5 + (lu.mean(0) + sc.mean(0)) / 2 * .5)
    for f, w in (('thumb', ('first', None)), ('index', ('second', 'index')), ('middle', ('third', 'middle')), ('ring', ('fourth', 'ring')), ('pinky', ('fifth', 'little'))):
        q = [B(f'Left {w[0]} metacarpal bone')] + [B(f'{s} phalanx of left {f if f == "thumb" else w[1] + " finger"}') for s in (('Proximal', 'Distal') if f == 'thumb' else ('Proximal', 'Middle', 'Distal'))]
        wr = J['left_hand']; far = lambda p: p[np.argsort(-np.linalg.norm(p - wr, axis=1))[:max(6, len(p) // 12)]].mean(0); near = lambda p: p[np.argsort(np.linalg.norm(p - wr, axis=1))[:max(6, len(p) // 12)]].mean(0); L = [near(q[0])] if f == 'thumb' else []
        for a, b in zip(q, q[1:]): L.append((far(a) + near(b)) / 2)
        for i, p in enumerate(L): J[f'left_hand_{f}_{i + 1}'] = p
        J[f'left_hand_{f}_tip'] = far(q[-1])
    T = B('Left third metatarsal bone'); J['left_toe_tip'] = B('Distal phalanx of left big toe')[:].max(0) * [0, 0, 1] + B('Distal phalanx of left big toe').mean(0) * [1, 1, 0]; J['left_heel'] = B('Left calcaneus')[B('Left calcaneus')[:, 2].argmin()]
    N = ['Atlas', 'Axis'] + [f'{n} cervical vertebra' for n in ('Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh')] + [f'{n} thoracic vertebra' for n in ('First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth')] + [f'{n} lumbar vertebra' for n in ('First', 'Second', 'Third', 'Fourth', 'Fifth')]
    for n, s in zip(N, ['C1', 'C2'] + [f'C{i}' for i in range(3, 8)] + [f'T{i}' for i in range(1, 13)] + [f'L{i}' for i in range(1, 6)]): p = B(n); f = p[p[:, 2] > np.quantile(p[:, 2], .6)]; J[s] = np.array([0, (f[:, 1].min() + f[:, 1].max()) / 2, np.median(f[:, 2])])
    s = B('Sacrum'); J['sacrum'] = np.array([0, top(s, .02)[:, 1].mean(), top(s, .02)[:, 2].mean()]); c = B('Left clavicle'); J['sc'] = c[c[:, 0] < c[:, 0].min() + .012].mean(0); J['ac'] = c[c[:, 0] > c[:, 0].max() - .012].mean(0)
    return J
if __name__ == '__main__':
    from body import JN, J0; J = joints()
    for n in J: print(n.ljust(20), J[n].round(4), ('ours ' + str(J0[JN.index(n)].round(4)) + '  diff mm ' + str(((J0[JN.index(n)] - J[n]) * 1e3).round(0))) if n in JN else '')
    for a, b in (('leg', 'knee'), ('knee', 'foot'), ('arm', 'elbow'), ('elbow', 'hand')): a, b = 'left_' + a, 'left_' + b; print(a, b, 'length source', np.linalg.norm(J[a] - J[b]).round(4), 'ours', np.linalg.norm(J0[JN.index(a)] - J0[JN.index(b)]).round(4))
