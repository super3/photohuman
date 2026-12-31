"""Writes assets/people/<id>/mesh.bin and scale.json: the fitted face on the body of human.bin, standing the way this person stands.
usage: shape.py [id ...]     without ids: everybody who has a fit there; the others get their shape from more.py. HE_FITS = folder with <id>_a.npz (GNM head identity from fit.py) if not source/, HE_OUT = other assets folder. `stoop` in cast.json = degrees of rounded upper back.
The face goes on exactly as neutral() in src/photo/fit.js does it for people from photos."""
import sys, os, json, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from gnmio import *
A = (os.environ.get('HE_OUT') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets')) + '/'; FITS = (os.environ.get('HE_FITS') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'source')) + '/'; CAST = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cast.json')))
meta = json.load(open(A + 'human.json')); _b = open(A + 'human.bin', 'rb').read()
def g(k): a = meta['arrays'][k]; x = np.frombuffer(_b, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']); return x * a['scale'] if 'scale' in a else x.copy()
def dress(z):
    """Head identity -> rest vertices of the whole person, joints, eyes."""
    T = g('base').astype(float); n = meta['nHead']; F = g('headFade')[:, None]; h = g('headToGeo').astype(int); rg = g('rGeo').astype(int); d = np.zeros((n, 3)); d[h] = np.tensordot(z, head()['vertex_identity_basis'][:len(z)].astype(float), 1); b = T.copy(); b[:n] += d * F
    parts = [rg[g('idx_eyeIn' + s).astype(int)] for s in 'LR']; b[:n] -= np.mean([b[p].mean(0) - T[p].mean(0) for p in parts], 0) * F                    # everyone's eyes sit where the rig has them
    li, lw = g('lmIdx').astype(int)[61:64], g('lmWgt')[61:64]; tz = np.unique(rg[g('idx_teeth').astype(int)]); gap = lambda v: (v[li] * lw[..., None]).sum(1)[:, 2].mean() - np.sort(v[tz, 2])[-40:].mean()
    back = np.clip(gap(T) * .9 - gap(b), 0, .004); b[np.union1d(tz, rg[g('idx_tongue').astype(int)]), 2] -= back                                          # teeth stay behind the lips
    J = g('joints').astype(float); ey = []
    for e, p in enumerate(parts): c = np.array(meta['eyes'][e]); a0, a1 = T[p] - T[p].mean(0), b[p] - b[p].mean(0); s = (a0 * a1).sum() / (a0 * a0).sum(); ey.append([*(b[p].mean(0) - s * (T[p].mean(0) - c[:3])), c[3] * s]); J[6 + e] = ey[-1][:3]
    return b, J, np.array(ey)
def stoop(b, J, ey, deg):
    """Rounds the upper back; the head stays level and moves forward and down with it."""
    import bodykit as K, bodyshape as S; order = np.load(M + '/gnm/bake_aux.npz')['order'] if not os.environ.get('HE_OUT') else np.load(os.environ['HE_OUT'] + '/order.npy'); S.sliders(); ki = [K.JN.index(k) for k in meta['joints']]; v = np.empty_like(b); v[order] = b - g('base')
    P, Q = K.Pose(K.stance()), K.Pose(K.stance(stoop=deg)); a, ja = P(S.v0 + v, S.j0); c, jc = Q(S.v0 + v, S.j0); dj = (jc - ja)[ki]; e = ey.copy(); e[:, :3] += dj[6:8]; return b + (c - a)[order], J + dj, e
def write(pid, b, J, ey):
    s = float(np.abs(b).max() / 32767); q = np.round(b / s).astype(np.int16).tobytes(); q += b'\0' * (-len(q) % 4); o = A + 'people/' + pid + '/'; os.makedirs(o, exist_ok=True)
    open(o + 'mesh.tmp', 'wb').write(q + J.astype(np.float32).tobytes() + ey.astype(np.float32).tobytes()); json.dump(dict(scale=s), open(o + 'scale.tmp', 'w')); os.replace(o + 'mesh.tmp', o + 'mesh.bin'); os.replace(o + 'scale.tmp', o + 'scale.json')
def person(c):
    b, J, ey = dress(np.load(FITS + c['id'] + '_a.npz')['identity'].astype(float)); return stoop(b, J, ey, c['stoop']) if c.get('stoop') else (b, J, ey)
if __name__ == '__main__':
    for c in CAST:
        if c['id'] in sys.argv[1:] if len(sys.argv) > 1 else os.path.exists(FITS + c['id'] + '_a.npz'): b, J, ey = person(c); write(c['id'], b, J, ey); print(c['id'], 'height without sliders', round(np.ptp(b[:, 1]), 3), 'eyes', ey.round(4).tolist())
