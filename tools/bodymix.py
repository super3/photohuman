"""Body shapes that only some sliders together ask for: a man's chest. The sliders of bodyshape.py are straight lines through both sexes, so what they give a man, and what weight puts on him, keeps the outline of a bust.
Each shape is a table of centimetres by which the skin of the chest comes forwards, and belongs to a product of sliders: human.js adds it times max(0, figure), times max(0, weight) and so on. At figure 0 and below nothing is added, so women stay as they are.
python3 tools/bodymix.py [assets folder]     puts them into human.json / human.bin as they are there, without touching anything else (bake_geometry.py does it at its end)."""
import os, sys, json, numpy as np
from scipy.interpolate import RectBivariateSpline
X = np.array([-6, -4, -2, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18.])        # cm from the middle; both sides alike
def table(t):
    """Rows 'height: values from the middle outwards' (cm, on the ordinary man of 1.71 m) -> smooth function of place. Zero outside."""
    r = sorted((float(a), [float(x) for x in b.split()]) for a, b in (l.split(':') for l in t.strip().splitlines())); y = np.array([a for a, _ in r]); v = np.array([b[3:0:-1] + b + [0] * (10 - len(b)) for _, b in r]); f = RectBivariateSpline(y, X, v, kx=3, ky=3)
    def f_(p): h, x = p[:, 1] * 100, np.abs(p[:, 0]) * 100; e = np.clip((140.8 - h) / 2.4, 0, 1); return np.where((h > y[0]) & (x < 18), f.ev(np.clip(h, y[0], y[-1]), np.minimum(x, 18)), 0) * e * e * (3 - 2 * e)       # nothing at all from the pit of the neck upwards: collars and the neck stay where they are
    return f_
# ---------- the shapes. Read them like a map seen from the front: top row under the collarbone, first column the breastbone, last the fold of the armpit ----------
MAN = table("""
142:  0     0     0     0     0     0     0     0     0
140:  0     0     0     0     0     0     0     0     0
138:  .2    .25   .45   .65   .75   .8    .7    .55   .25
136:  .55   .65   .95   1.25  1.4   1.4   1.35  1.1   .6
134:  .65   .75   1.05  1.25  1.35  1.35  1.3   1.15  .6
132:  .55   .65   .9    1     1.1   1.1   1     .9    .5
130:  .4    .5    .6    .7    .8    .8    .8    .7    .4
128:  .2    .25   .3    .4    .5    .5    .6    .6    .3
126:  0     0     0     .1    .2    .3    .5    .6    .3
124: -.1   -.1   -.1   -.05   .15   .3    .6    .7    .3
122: -.15  -.2   -.2   -.1    .1    .3    .5    .6    .2
120: -.25  -.3   -.3   -.25  -.1    0     .1    .2    .1
118: -.5   -.55  -.55  -.55  -.55  -.45  -.35  -.2    0
116: -.85  -.85  -.85  -.8   -.8   -.65  -.5   -.3   -.1
114: -.95  -.95  -.9   -.85  -.8   -.65  -.45  -.25  -.1
112: -.9   -.9   -.85  -.75  -.65  -.5   -.35  -.2    0
110: -.7   -.7   -.65  -.55  -.45  -.35  -.25  -.1    0
108: -.4   -.4   -.35  -.3   -.25  -.2   -.1    0     0
106: -.15  -.15  -.1   -.1   -.1    0     0     0     0
104:  0     0     0     0     0     0     0     0     0
102:  0     0     0     0     0     0     0     0     0""")
HEAVY = table("""
142:  0     0     0     0     0     0     0     0     0
140:  0     0     0     0     0     0     0     0     0
138:  .35   .35   .4    .45   .5    .5    .4    .3    .1
136:  .6    .6    .65   .7    .8    .8    .8    .7    .3
134:  .6    .6    .65   .7    .8    .9    .9    .8    .4
132:  .2    .2    .25   .3    .45   .55   .7    .6    .3
130: -.25  -.25  -.25  -.15   0     .1    .25   .3    .1
128: -.55  -.55  -.6   -.65  -.6   -.45  -.3   -.3   -.1
126: -.45  -.45  -.55  -.7   -.75  -.85  -.95  -.8   -.4
124: -.2   -.2   -.3   -.55  -.8   -1    -1.2  -1.1  -.5
122:  .15   .15   .15   0    -.4   -.85  -1.15 -1.1  -.4
120:  .5    .5    .6    .55   .2   -.25  -.7   -.7   -.3
118:  .75   .75   .85   .9    .75   .35   0    -.2   -.1
116:  .9    .9    1     .95   .9    .65   .35   .1    0
114:  .7    .7    .8    .8    .75   .65   .4    .2    0
112:  .6    .6    .6    .6    .5    .4    .3    .2    0
110:  .3    .3    .3    .3    .3    .2    .2    .1    0
108:  .1    .1    .1    .1    .1    0     0     0     0
106:  0     0     0     0     0     0     0     0     0
104:  0     0     0     0     0     0     0     0     0""")
STRONG = table("""
142:  0     0     0     0     0     0     0     0     0
140:  0     0     0     0     0     0     0     0     0
138:  .6    .6    .65   .7    .7    .6    .45   .3    .15
136:  .95   1     1.05  1.1   1.2   1.2   1.1   .75   .4
134:  1     1.05  1.15  1.2   1.3   1.3   1.2   .9    .5
132:  .8    .85   1     1.1   1.2   1.2   1.1   .9    .5
130:  .45   .5    .65   .8    .9    1     1     .8    .4
128:  .1    .2    .4    .6    .7    .8    .9    .8    .4
126:  0     .2    .45   .55   .6    .7    .8    .8    .4
124:  .1    .2    .4    .45   .5    .7    .8    .8    .4
122:  .1    .1    .25   .35   .3    .4    .5    .4    .2
120:  .2    .2    .15   .15   .1    .1    0     0     0
118:  .3    .3    .25   .15   .1    0     0     0     0
116:  .2    .2    .2    .2    .1    .1    0     0     0
114:  .1    .1    .1    .1    .1    0     0     0     0
112:  0     0     0     0     0     0     0     0     0
110:  0     0     0     0     0     0     0     0     0""")
ROUND = table("""
134:  0     0     0     0     0     0     0     0     0
132: -.1   -.1   -.1   -.1   -.05  -.05   0     0     0
130: -.2   -.2   -.2   -.2   -.15  -.1   -.05   0     0
128: -.1   -.1   -.1   -.1   -.05  -.05   0     0     0
126:  .25   .25   .25   .25   .2    .1    .05   0     0
124:  .5    .5    .5    .45   .4    .25   .05   0     0
122:  .7    .7    .7    .65   .6    .35   .25   .1    0
120:  .8    .8    .85   .85   .8    .6    .45   .2    0
118:  .8    .8    .85   .85   .8    .65   .5    .3    .1
116:  .5    .5    .5    .5    .5    .5    .4    .2    0
114:  .3    .3    .3    .3    .3    .3    .2    .1    0
112:  .1    .1    .1    .1    .1    .1    .1    0     0
110:  0     0     0     0     0     0     0     0     0""")
MIX = [('chestMan', dict(figure=1), 1., MAN), ('chestHeavy', dict(figure=1, weight=1), 1.6, HEAVY), ('chestStrong', dict(figure=1, muscle=1), 1., STRONG), ('chestRound', dict(figure=1, waist=1), 1., ROUND)]      # name; sliders whose product it follows (-1: counts below zero instead); for how much of that the table is meant (bodyGain included); table
def shapes(P, T, arm):
    """P: skin of the ordinary man, T: its triangles, arm: share of the arms in each vertex -> forward movement in metres [shape, vertex]."""
    n = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); c = np.maximum(np.bincount(e[:, 0], minlength=len(P)), 1)
    for k in range(3): np.add.at(n, T[:, k], f)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; soft = lambda x: np.stack([np.bincount(e[:, 0], q[e[:, 1]], len(P)) / c for q in x.T], 1)
    w = np.clip((n[:, 2:] + .05) / .45, 0, 1) * np.clip(1 - (arm[:, None] - .15) / .6, 0, 1)
    for _ in range(6): w = soft(w)
    w = np.where(P[:, 2:] > -.02, w, 0); w = w * w * (3 - 2 * w); return np.array([.01 / a * t(P) * w[:, 0] for _, _, a, t in MIX])
def add(folder):
    m = json.load(open(folder + '/human.json')); b = open(folder + '/human.bin', 'rb').read(); A = {k: a for k, a in m['arrays'].items() if not k.startswith('mix')}; blob = bytearray(); man = {}
    def raw(k): a = A[k]; return np.frombuffer(b, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape'])
    def g(k): return raw(k) * A[k].get('scale', 1)
    def put(k, x, **more): blob.extend(b'\0' * (-len(blob) % 4)); man[k] = dict(shape=list(x.shape), **more, dtype=str(x.dtype), off=len(blob)); blob.extend(np.ascontiguousarray(x).tobytes())
    r = raw('rGeo').astype(int); T = np.concatenate([r[raw('idx_' + k)].reshape(-1, 3) for k in ('skinHead', 'skinBody')]); rig = m.get('rig', {}); arms = [i for i, k in enumerate(m['joints'] + rig.get('joints', []) + [h['name'] for h in rig.get('helpers', [])]) if any(q in k for q in ('_arm', '_elbow', '_hand'))]
    P = g('base').astype(float) + g('bodyDelta')[m['bodySliders'].index('figure')]; arm = (raw('skinWgt') / 255. * np.isin(raw('skinIdx'), arms)).sum(1); D = shapes(P, T, arm); i = np.where(np.abs(D).max(0) > 4e-5)[0]; D = D[:, i]; s = float(np.abs(D).max()) / 32767
    for k in sorted(A, key=lambda k: A[k]['off']): put(k, raw(k), **({'scale': A[k]['scale']} if 'scale' in A[k] else {}))
    old = len(blob); put('mixIdx', i.astype(np.uint16)); put('mixDelta', np.round(D / s).astype(np.int16), scale=s); m['arrays'] = man; m['bodyMix'] = [dict(name=n, of=o) for n, o, *_ in MIX]
    open(folder + '/human.bin.tmp', 'wb').write(blob); json.dump(m, open(folder + '/human.json.tmp', 'w'), indent=0); [os.replace(f'{folder}/{f}.tmp', f'{folder}/{f}') for f in ('human.bin', 'human.json')]; print('body mixes', {n: round(float(np.abs(d).max() * a * 1e3), 1) for (n, _, a, _), d in zip(MIX, D)}, 'mm,', len(i), 'vertices,', round((len(blob) - old) / 1e3, 1), 'KB more')
if __name__ == '__main__': add(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'))
