"""Three sliders for the shape of the bust: `bustHeight` (where the fullness sits), `bustWidth` (how far it reaches towards the arms) and `bustFirm` (fullness above against fullness below).
Size is the `bust` slider of bodyshape.py, which moves the whole chest; these only tilt and spread the skin of the breasts, so cloth still follows (fit()).
The fields cover the front of the breasts, from the breastbone to the side of the ribs; their middle is about half a shoulder (8.5 cm) from the breastbone, at 26% of the way from spine_3 to the neck: the level of the bust in the neutral body.
python3 tools/bust.py [assets folder]     puts them into human.json / human.bin, or replaces them there, without touching anything else (bake_geometry.py does it at its end)."""
import os, sys, json, numpy as np
NAMES = ['bustHeight', 'bustWidth', 'bustFirm']
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def bell(x, m, below, above): return np.exp(-.5 * ((x - m) / np.where(x < m, below, above)) ** 2)
def shapes(P, T, arm, cy):
    """P: skin of the neutral body in metres, T: its triangles, arm: share of the arms in each vertex, cy: height of the bust -> movement [slider, vertex, xyz] for slider value 1."""
    n = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); c = np.maximum(np.bincount(e[:, 0], minlength=len(P)), 1)
    for k in range(3): np.add.at(n, T[:, k], f)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; soft = lambda q: np.bincount(e[:, 0], q[e[:, 1]], len(P)) / c
    x, y = np.abs(P[:, 0]), P[:, 1]; free = (1 - smooth(.05, .4, arm)) * smooth(1.05, 1.14, y) * (1 - smooth(1.34, 1.41, y))
    # the front of the ribs only: off the arms, off the side of the chest, off the breastbone, from under the bust to the collarbone
    w = free * smooth(-.05, .45, n[:, 2]) * (1 - smooth(.125, .165, x)) * smooth(.015, .055, x)
    D = np.zeros((3, len(P), 3)); t = np.clip((y - cy) / .085, -1, 1) * bell(y, cy, .095, .095)
    D[0, :, 2] = .020 * w * t                                                            # up: the upper pole forwards, the lower pole back
    D[1, :, 0] = np.sign(P[:, 0]) * .018 * w * smooth(.025, .10, x)                      # out: the outer half of each breast
    D[2, :, 2] = .020 * w * (bell(y, cy + .048, .042, .034) - .85 * bell(y, cy - .058, .038, .050))  # firm: full above, tucked in below
    for _ in range(4): D = np.stack([np.stack([(soft(d[:, k]) + d[:, k]) / 2 for k in range(3)], 1) for d in D])
    return D
def add(folder):
    m = json.load(open(folder + '/human.json')); b = open(folder + '/human.bin', 'rb').read(); A = m['arrays']; blob = bytearray(); man = {}; keep = [i for i, n in enumerate(m['bodySliders']) if n not in NAMES]
    def raw(k): a = A[k]; return np.frombuffer(b, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape'])
    r = raw('rGeo').astype(int); T = np.concatenate([r[raw('idx_' + k)].reshape(-1, 3) for k in ('skinHead', 'skinBody')]); arms = [i for i, k in enumerate(m['joints'] + m.get('rig', {}).get('joints', []) + [h['name'] for h in m.get('rig', {}).get('helpers', [])]) if any(q in k for q in ('_arm', '_elbow', '_hand'))]
    J = raw('joints'); cy = float(J[3, 1] + .26 * (J[4, 1] - J[3, 1]))
    D = shapes(raw('base').astype(float), T, (raw('skinWgt') / 255. * np.isin(raw('skinIdx'), arms)).sum(1), cy); new = {'bodyDelta': np.concatenate([raw('bodyDelta')[keep], np.round(D / A['bodyDelta']['scale']).astype(np.int16)]), 'bodyJoint': np.concatenate([raw('bodyJoint')[keep], np.zeros((3, *A['bodyJoint']['shape'][1:]), np.float32)])}
    for k in sorted(A, key=lambda k: A[k]['off']):
        x = new.get(k, raw(k)); blob.extend(b'\0' * (-len(blob) % 4)); man[k] = {**A[k], 'shape': list(x.shape), 'off': len(blob)}; blob.extend(np.ascontiguousarray(x).tobytes())
    m['arrays'] = man; m['bodySliders'] = [m['bodySliders'][i] for i in keep] + NAMES
    open(folder + '/human.bin.tmp', 'wb').write(blob); json.dump(m, open(folder + '/human.json.tmp', 'w'), indent=0); [os.replace(f'{folder}/{f}.tmp', f'{folder}/{f}') for f in ('human.bin', 'human.json')]; print('bust sliders', {n: round(float(np.abs(d).max() * 1e3), 1) for n, d in zip(NAMES, D)}, 'mm, bust level', round(cy, 4), 'm,', len(blob) - len(b), 'bytes more')
if __name__ == '__main__': add(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'))
