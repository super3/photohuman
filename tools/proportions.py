"""Body proportions against people measured with a tape, without the GNM source models: it changes assets/ in place.
usage: proportions.py figure                      what the `figure` slider does to shoulders and neck, in human.bin
       proportions.py person <id> <size> <longer> <lower>   one person's own: size of the head (1 = as it is), millimetres of longer neck and of lower shoulders, in people/<id>/mesh.bin; once per fresh mesh (Mei: .96 10 6 and then 1 11 12; Ingrid: .985 12 14)
Compared with ANSUR II (US Army 2012: 1986 women, 4082 men). At equal height a man's shoulder bones are 3.3 cm further apart than a woman's and at equal weight his neck is 4 to 5 cm thicker. `figure` had made it 5.4 and 6.4 cm, so women came out narrower and thinner-necked than real women of their weight and men the other way round.
bodyshape.py, WANT holds the same numbers for the next full bake; `figure` does nothing here once it has been done."""
import json, os, sys, numpy as np
A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets') + '/'; meta = json.load(open(A + 'human.json')); raw = bytearray(open(A + 'human.bin', 'rb').read()); J = meta['joints'].index
def arr(k): a = meta['arrays'][k]; return np.frombuffer(raw, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape'])
def save(f, b): open(f + '.tmp', 'wb').write(b); os.replace(f + '.tmp', f)
BIACROMIAL, NECK = 1.56, 2.2              # cm per unit of `figure`: half the difference between a woman and a man
def figure():
    s = meta['bodySliders'].index; D, B = arr('bodyDelta'), arr('bodyJoint'); f, w, n = s('figure'), s('shoulders'), s('neckSize'); x = lambda k: 2 * B[k].reshape(-1, 3)[J('left_arm'), 0] * 100
    a = (x(f) - BIACROMIAL * x(f) / 2.7) / x(w)  # the recipe asked for 2.7
    if x(f) < 2.5: return print('done before: joints of the arms', round(float(x(f)), 2), 'cm per unit')
    c = (3.2 - NECK) / 3.; D[f] = np.clip(np.round(D[f] - a * D[w].astype(float) - c * D[n].astype(float)), -32767, 32767); B[f] = B[f] - a * B[w] - c * B[n]; save(A + 'human.bin', raw); print(f'took {a:.3f} of `shoulders` and {c:.3f} of `neckSize` off `figure`')
def person(pid, size, longer, lower):
    d = A + 'people/' + pid + '/'; b = open(d + 'mesh.bin', 'rb').read(); s = json.load(open(d + 'scale.json'))['scale']; n = meta['nGeo'] * 3; o = -(-n * 2 // 4) * 4; v = np.frombuffer(b, np.int16, n).reshape(-1, 3) * float(s); f = np.frombuffer(b, np.float32, 56, o).astype(float); j, e = f[:48].reshape(16, 3), f[48:].reshape(2, 4)
    p, q = j[J('neck')].copy(), j[J('head')].copy(); u = q - p; t = np.clip(((v - p) @ u / (u @ u) - .1) / .7, 0, 1); arm = arr('skinWgt')[:, :] * np.isin(arr('skinIdx'), [i for i, k in enumerate(meta['joints']) if k.split('_')[-1] in ('shoulder', 'arm', 'elbow', 'hand')]); w = (t * t * (3 - 2 * t) * (1 - arm.sum(1) / 255.))[:, None]; up = np.array([0, longer / 1000, 0])
    v = v + w * ((size - 1) * (v - q) + up); g = lambda x: q + size * (x - q) + up; j[5] = g(q); e[:, :3] = g(e[:, :3]); e[:, 3] *= size; j[6:8] = e[:, :3]
    hang = np.clip(arm.sum(1) / 255., 0, 1); e01 = lambda x: (lambda c: c * c * (3 - 2 * c))(np.clip(x, 0, 1)); y = j[J('left_arm'), 1]; slope = e01((np.abs(v[:, 0]) - .05) / .11) * e01((v[:, 1] - y + .16) / .14) * (1 - w[:, 0])
    v[:, 1] -= np.maximum(hang * e01((np.abs(v[:, 0]) - .05) / .08), slope) * lower / 1000; j[[J(a + b) for a in ('left_', 'right_') for b in ('arm', 'elbow', 'hand')], 1] -= lower / 1000                                         # from the side of the neck outwards, the arms go along
    s = float(np.abs(v).max() / 32767); m = np.round(v / s).astype(np.int16).tobytes(); m += b'\0' * (-len(m) % 4); save(d + 'mesh.bin', m + j.astype(np.float32).tobytes() + e.astype(np.float32).tobytes()); save(d + 'scale.json', json.dumps(dict(scale=s)).encode()); print(pid, 'head x', size, 'neck +', longer, 'mm, shoulders -', lower, 'mm; run tools/people/cast.py next')
if __name__ == '__main__': figure() if sys.argv[1:] == ['figure'] else person(sys.argv[2], *map(float, sys.argv[3:6]))
