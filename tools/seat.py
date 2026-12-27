"""Three body sliders for how clothes fall at the back: `seat` (how far it stands out), `seatHeight` (where it is fullest) and `hipLine` (upper hips against lower hips).
The hips slider of bodyshape.py mostly widens, and leaves the fullest point where it is. These are smooth outlines, the same right across the middle: what shows through cloth. The crease between the buttocks is `seatCleft` in bodymix.py.
python3 tools/seat.py [assets folder]     puts them into human.json / human.bin, or replaces them there, without touching anything else (bake_geometry.py does it at its end)."""
import os, sys, json, numpy as np
NAMES = ['seat', 'seatHeight', 'hipLine']
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def bell(x, m, below, above): return np.exp(-.5 * ((x - m) / np.where(x < m, below, above)) ** 2)
def shapes(P, T, arm):
    """P: skin of the neutral body in metres, T: its triangles, arm: share of the arms in each vertex -> movement [slider, vertex, xyz] for slider value 1."""
    n = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); c = np.maximum(np.bincount(e[:, 0], minlength=len(P)), 1)
    for k in range(3): np.add.at(n, T[:, k], f)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; soft = lambda q: np.bincount(e[:, 0], q[e[:, 1]], len(P)) / c
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; free = (1 - smooth(.05, .4, arm)) * smooth(.60, .72, y) * (1 - smooth(1.06, 1.16, y)); D = np.zeros((3, len(P), 3))
    back = free * smooth(-.15, .45, -n[:, 2]) * smooth(.01, -.05, z) * (1 - smooth(.09, .175, x))
    D[0, :, 2] = -.040 * back * bell(y, .885, .055, .065)                                      # out: fades into the small of the back and the thigh
    D[1, :, 2] = -back * (.024 * bell(y, .945, .030, .034) - .024 * bell(y, .826, .034, .028))  # fullest higher up: more above, less below
    D[2, :, 0] = np.sign(P[:, 0]) * free * smooth(.05, .15, x) * (.024 * bell(y, .985, .040, .045) - .020 * bell(y, .850, .060, .040))
    for _ in range(4): D = np.stack([np.stack([(soft(d[:, k]) + d[:, k]) / 2 for k in range(3)], 1) for d in D])
    return D
def add(folder):
    m = json.load(open(folder + '/human.json')); b = open(folder + '/human.bin', 'rb').read(); A = m['arrays']; blob = bytearray(); man = {}; keep = [i for i, n in enumerate(m['bodySliders']) if n not in NAMES]
    def raw(k): a = A[k]; return np.frombuffer(b, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape'])
    r = raw('rGeo').astype(int); T = np.concatenate([r[raw('idx_' + k)].reshape(-1, 3) for k in ('skinHead', 'skinBody')]); arms = [i for i, k in enumerate(m['joints'] + m.get('rig', {}).get('joints', []) + [h['name'] for h in m.get('rig', {}).get('helpers', [])]) if any(q in k for q in ('_arm', '_elbow', '_hand'))]
    D = shapes(raw('base').astype(float), T, (raw('skinWgt') / 255. * np.isin(raw('skinIdx'), arms)).sum(1)); new = {'bodyDelta': np.concatenate([raw('bodyDelta')[keep], np.round(D / A['bodyDelta']['scale']).astype(np.int16)]), 'bodyJoint': np.concatenate([raw('bodyJoint')[keep], np.zeros((3, *A['bodyJoint']['shape'][1:]), np.float32)])}
    for k in sorted(A, key=lambda k: A[k]['off']):
        x = new.get(k, raw(k)); blob.extend(b'\0' * (-len(blob) % 4)); man[k] = {**A[k], 'shape': list(x.shape), 'off': len(blob)}; blob.extend(np.ascontiguousarray(x).tobytes())
    m['arrays'] = man; m['bodySliders'] = [m['bodySliders'][i] for i in keep] + NAMES
    open(folder + '/human.bin.tmp', 'wb').write(blob); json.dump(m, open(folder + '/human.json.tmp', 'w'), indent=0); [os.replace(f'{folder}/{f}.tmp', f'{folder}/{f}') for f in ('human.bin', 'human.json')]; print('seat sliders', {n: round(float(np.abs(d).max() * 1e3), 1) for n, d in zip(NAMES, D)}, 'mm,', len(blob) - len(b), 'bytes more')
if __name__ == '__main__': add(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'))
