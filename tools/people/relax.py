"""Takes the frown of the portrait out of somebody's resting face: opens the brows with the expression shapes of human.bin and softens the upright lines between them.
Once per fresh bake, never twice: python3 relax.py <in people dir> <out people dir>"""
import sys, os, json, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
A = os.path.dirname(os.path.abspath(__file__)) + '/../../assets/'; meta = json.load(open(A + 'human.json')); buf = open(A + 'human.bin', 'rb').read()
def g(k): a = meta['arrays'][k]; x = np.frombuffer(buf, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']); return x * a['scale'] if 'scale' in a else x
# share of each expression shape to add to the resting face; lines: how much of the lines between the brows goes; box: where they are in the 2048 picture (x0, x1, y0, y1)
WHO = {'samuel': dict(shape=dict(brow_lowerer=-.55, inner_brow_raiser=.12), lines=.72, box=(966, 1082, 600, 742)), 'tomas': dict(shape=dict(brow_lowerer=-.75, inner_brow_raiser=.1), lines=.8, box=(966, 1082, 600, 742))}
only = os.environ.get('WHO', '').split(',') if os.environ.get('WHO') else list(WHO)
off, idx, dl = g('exprOff'), g('exprIdx'), g('exprDelta')
for who in only:
    w = WHO[who]; src, dst = f'{sys.argv[1]}/{who}/', f'{sys.argv[2]}/{who}/'; os.makedirs(dst, exist_ok=True); m = open(src + 'mesh.bin', 'rb').read(); n = meta['nGeo'] * 3; s = json.load(open(src + 'scale.json'))['scale']; b = np.frombuffer(m, np.int16, n).astype(float).reshape(-1, 3) * s; rest = m[-(-n * 2 // 4) * 4:]
    for e, k in w['shape'].items():
        for side in '_l', '_r': i = meta['expressions'].index(e + side); q = slice(off[i], off[i + 1]); np.add.at(b, idx[q].astype(int), dl[q] * k)
    s = float(np.abs(b).max() / 32767); q = np.round(b / s).astype(np.int16).tobytes(); q += b'\0' * (-len(q) % 4); x0, x1, y0, y1 = w['box']; y, x = np.mgrid[:2048, :2048]; k = np.clip(np.minimum(np.minimum(x - x0, x1 - x), np.minimum(y - y0, y1 - y)) / 26, 0, 1); k = k * k * (3 - 2 * k) * w['lines']
    for f, Q in ('albedo', 90), ('relief', 96):
        im = Image.open(src + f + '.jpg'); a = np.asarray(im).astype(np.float32); a = a[..., None] if a.ndim == 2 else a.copy(); o = a.copy()
        for c in range(a.shape[2]): lo = G(a[..., c], 14); dark = np.minimum(0, G(a[..., c], .8) - lo); a[..., c] -= dark * k  # only what is darker than its surroundings: pores stay
        Image.fromarray(np.clip(a + .5, 0, 255).astype(np.uint8).squeeze()).save(dst + f + '.jpg', quality=Q)
    open(dst + 'mesh.bin', 'wb').write(q + rest); json.dump(dict(scale=s), open(dst + 'scale.json', 'w')); print(who, s, os.path.getsize(src + 'albedo.jpg'), os.path.getsize(dst + 'albedo.jpg'), os.path.getsize(src + 'relief.jpg'), os.path.getsize(dst + 'relief.jpg'))
