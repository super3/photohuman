"""Prints NAILS and KNUCKLES for src/materials/skin.js: where the fingernails and the folds over the finger joints lie in the picture of the body. For the thumb, index, middle, ring and little finger of the
left hand: a point u, v near the middle, then six numbers each for x and y as c + d.(du, dv) + e.(du^2, du dv, dv^2), du and dv in hundredths from that point. On a nail x runs from the root (-1) to the tip (1),
over a joint in centimetres towards the tip; y goes across, -1..1. The right hand mirrors them at u = .75.

  python tools/nails.py        needs numpy, assets/human.* and assets/fingers.bin"""
import json, os, struct, numpy as np
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets'); m = json.load(open(f'{HERE}/human.json')); d = open(f'{HERE}/human.bin', 'rb').read()
def get(k): a = m['arrays'][k]; x = np.frombuffer(d, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']); return x * a['scale'] if a.get('scale') else x
P, geo, uv, I = get('base').astype(float), get('rGeo').astype(int), get('rUV').astype(float), get('idx_skinBody').reshape(-1, 3).astype(int); T, used = geo[I], np.unique(I)
b = open(f'{HERE}/fingers.bin', 'rb').read(); n, k = struct.unpack('<II', b[:8]); at = 8 # see finger_joints.py
def part(t, *s): global at; x = np.frombuffer(b, t, int(np.prod(s)), at).reshape(s); at += x.nbytes; return x
w16, i16, v, bone, weight = part('<f4', k, 16), part('<u2', k, 16).astype(int), part('<u2', n).astype(int), part('u1', n, 4), part('u1', n, 4) / 255; J = (P[i16] * w16[..., None]).sum(1); S = np.zeros((len(P), k)); [np.add.at(S, (v, bone[:, q]), weight[:, q]) for q in range(4)]
N = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); [np.add.at(N, T[:, q], f) for q in range(3)]; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; unit = lambda x: x / np.linalg.norm(x)
names = m['joints'] + m['rig']['joints']; h = P[np.isin(get('skinIdx')[:, 0], [j for j, n in enumerate(names) if n.startswith('left_hand')]) & (P[:, 0] > 0)]; wrist = h[h[:, 1] > np.percentile(h[:, 1], 97)].mean(0); across = unit(J[3] - J[12]); back = unit(np.cross(across, J[6] - wrist))
def row(U, x, y, q, near): # numbers for one place: U, points in the picture; q, how far each is from the middle, about 1 at the edge
    c = U[np.argmin(q)]; on = np.linalg.norm(U - c, axis=1) < near; x, y, q, e = x[on], y[on], q[on], (U[on] - c) * 100; A = np.c_[np.ones(len(e)), e, e[:, 0] ** 2, e[:, 0] * e[:, 1], e[:, 1] ** 2]; g = np.exp(-q / 2.5)[:, None]; C = np.linalg.lstsq(A * g, np.c_[x, y] * g, rcond=None)[0]
    off = (A @ C - np.c_[x, y])[q < 1.3]; return '  ' + ', '.join(f'{z:.5g}' for z in [*np.round(c, 5), *np.round(C.T.ravel(), 3)]) + ',', np.sqrt((off ** 2).mean(0)).round(2)
nails, folds = [], []
for i in range(5): # sizes in metres: half the width, the length, and how far the free edge stays behind the fingertip
    end = P[S[:, 3 * i + 2] > .5]; tip = end[np.argmax((end - J[3 * i + 2]) @ unit(J[3 * i + 2] - J[3 * i + 1]))]; along = unit(tip - J[3 * i + 2]); up0 = back if i else .55 * back + .8 * across; up = unit(up0 - along * (up0 @ along)); half = (.0048 if i else .0060) * (.85 if i == 4 else 1); long = .0118 if i else .0138
    r = P[geo[used]] - tip + along * (long / 2 + .0022); on = (N[geo[used]] @ up > -.2) & (np.linalg.norm(r, axis=1) < .012); r = r[on]; x, y = r @ along / long * 2, r @ unit(np.cross(along, up)) / half; nails.append(row(uv[used[on]], x, y, x * x + y * y, .014))
    for k in (1, 2): # the middle joint and the last one; of the thumb its knuckle and the only joint after it
        at, a = J[3 * i + k], unit(unit(J[3 * i + k] - J[3 * i + k - 1]) + unit((J[3 * i + 2] if k == 1 else tip) - J[3 * i + k])); up = unit(up0 - a * (up0 @ a)); side = unit(np.cross(a, up)); r = P[geo[used]] - at; ring = (S[geo[used]][:, 3 * i:3 * i + 3].sum(1) > .5) & (np.abs(r @ a) < .004); wide = np.abs(r[ring] @ side).max()
        on = (N[geo[used]] @ up > -.1) & (np.abs(r @ a) < .011) & (S[geo[used]][:, 3 * i:3 * i + 3].sum(1) > .3) & (np.linalg.norm(r, axis=1) < .018); r = r[on]; x, y = r @ a * 100, r @ side / wide; folds.append(row(uv[used[on]], x, y, (x / .8) ** 2 + y * y, .03))
for name, rows in (('NAILS', nails), ('KNUCKLES', folds)): print(name, *[f'{r}  // {e[0]} {e[1]}' for r, e in rows], sep='\n')
