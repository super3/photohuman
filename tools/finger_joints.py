"""assets/fingers.bin: the finger joints of a person in a 3D model file (src/export/stance.js reads it). The app moves fingers by joints of its own (tools/rig.py), which do for hanging hands.
Weights and joints start from the hands of the GNM body model, made for the very mesh in assets/human.bin. Taken as they are, they bend badly: the knuckles sit about a centimetre too far out,
so a finger folds in its own middle, and a finger's weights end all at once, so the palm and the web of the thumb crease. Hence the second half of this file:
- the four knuckles move towards the wrist and up under the skin of the back;
- around a knuckle the skin goes along little by little, and two neighbours share what lies between them by the distance to their lines;
- the ball of the thumb and its web go along with the thumb over their whole width.

  python tools/finger_joints.py        needs numpy and assets/human.*

File, little endian: uint32 vertices n, uint32 joints m (thumb, index, middle, ring, pinky with three each, left hand first); float32 [m,16] and uint16 [m,16]: each joint as a sum of 16 vertices, which
follows every body; uint16 [n]: the vertices that fingers move, uint8 [n,4] joints, uint8 [n,4] weights (of 255; what is missing stays with the hand)."""
import json, os, numpy as np
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
def load(j, b):
    m = json.load(open(j)); d = open(b, 'rb').read(); o = {}
    for k, a in m['arrays'].items(): x = np.frombuffer(d, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']); o[k] = x * a['scale'] if a.get('scale') else x
    return m, o
m, a = load(f'{HERE}/human.json', f'{HERE}/human.bin'); names = m['joints'] + m['rig']['joints']; main = np.array(list(range(len(names))) + [names.index(h['of']) for h in m['rig']['helpers']])   # the joint a helper against twisting belongs to
whole = np.array([names.index(names[j].split('_hand_')[0] + '_hand') if '_hand_' in names[j] else j for j in main]); a0, m0 = {**a, 'skinIdx': whole[a['skinIdx']]}, m   # the same body with hands in one piece
F = [names.index(f'{s}_hand_{f}_{k}') for s in ('left', 'right') for f in ('thumb', 'index', 'middle', 'ring', 'pinky') for k in (1, 2, 3)]
I, W = a['skinIdx'].astype(int), a['skinWgt'].astype(float); W = W * 255 / W.sum(1, keepdims=True); S = np.stack([(W * (I == j)).sum(1) for j in F], 1)
hand = sum((a0['skinWgt'].astype(float) * (a0['skinIdx'] == m0['joints'].index(f'{s}_hand'))).sum(1) for s in ('left', 'right')); v = np.where(S.sum(1) >= 1)[0]; assert (S[v].sum(1) <= hand[v] + 3).all(), 'fingers hold more than the hand does'
o = np.argsort(-S[v], 1)[:, :4]; w = np.round(np.take_along_axis(S[v], o, 1)).astype(np.uint8); o[w == 0] = 0; f = [names.index(n) - len(m['joints']) for n in (names[j] for j in F)]
fi, fw = a['fitIdx'][f].astype(int), a['fitWgt'][f].astype(np.float32).astype(float); P = a0['base'].astype(float); at = lambda i, w: (P[i] * w[..., None]).sum(1); J = at(fi, fw); print('joints from vertices, largest error in mm:', np.abs(J - a['joints2'][f]).max() * 1e3)
S = np.zeros((len(P), len(F))); [np.add.at(S, (v, o[:, q]), w[:, q] / 255) for q in range(4)]

T = a0['rGeo'][a0['idx_skinBody'].astype(int)].reshape(-1, 3).astype(int); skin = np.unique(T); E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.unique(np.concatenate([E, E[:, ::-1]]), axis=0); near = np.maximum(np.bincount(E[:, 0], minlength=len(P)), 1)
unit = lambda x: x / np.linalg.norm(x); length = lambda x: np.linalg.norm(x, axis=1)
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def smooth(z, times):
    for _ in range(times): z = .5 * z + .5 * (np.bincount(E[:, 0], z[E[:, 1]], minlength=len(P)) / near if z.ndim == 1 else np.stack([np.bincount(E[:, 0], c[E[:, 1]], minlength=len(P)) for c in z.T], 1) / near[:, None])
    return z
BACK = .010, .009, .008, .007                                                                    # how far the knuckles of index, middle, ring and pinky move towards the wrist, in metres
J0, S0, I0, W0 = J.copy(), S.copy(), a0['skinIdx'], a0['skinWgt'].astype(float)
for s, side in enumerate(('left', 'right')):
    first = s * 15; b = m0['joints'].index(f'{side}_hand'); wrist = a0['joints'][b]; hw = (W0 * (I0 == b)).sum(1) / W0.sum(1); K = [first + 3 + k * 3 for k in range(4)]
    dors = unit(np.cross(unit(J0[K[0]] - J0[K[3]]), J0[K[1]] - wrist)); dors *= np.sign(dors[0]) * (1 - 2 * s)                     # out of the back of the hand, which hangs with its palm to the thigh
    h = skin[(hw[skin] > 0) & (length(P[skin] - J0[K[1]]) < .13)]; X = P[h]; lat, flex = [], []
    for k, i in enumerate(K):
        d, hd = unit(J0[i + 1] - J0[i]), unit(J0[i] - wrist); j = J0[i] - unit(hd + .35 * d) * BACK[k]; up = unit(dors - d * (dors @ d)); e = np.cross(d, up)
        r = X - j; z = r[(abs(r @ d) < .004) & (abs(r @ e) < .006) & (length(r) < .035)] @ up; J[i] = j = j + up * (z.max() - .43 * (z.max() - z.min()))      # 43 % of the thickness under the back
        r = X - j; t = r @ d; x = r - np.clip(t, 0, None)[:, None] * d; D = length(x - up * (x @ up)[:, None] * .75)               # distance to the finger's line, mostly sideways
        lat.append(np.exp(-(D / .0085) ** 2) + 1e-9); flex.append(step(-.011, .010, t) * (step(.021, .0125, D) if k == 0 else step(.024, .015, D)))
    lat, flex = np.stack(lat, 1), np.stack(flex, 1); lat /= lat.sum(1, keepdims=True); rig = np.stack([S0[h][:, i:i + 3].sum(1) for i in K], 1); tot = rig.sum(1); thumb = S0[h][:, first:first + 3].sum(1)
    keep = step(.6, .98, tot)[:, None]; share = lat * (1 - keep) + keep * rig / np.maximum(tot, 1e-9)[:, None]                    # out on a finger the rig knows whose skin it is
    fin = share * np.minimum(np.maximum((share * flex).sum(1), tot * step(.75, 1, tot)), 1 - thumb)[:, None]
    for k, i in enumerate(K): part = S0[h][:, i + 1:i + 3] / np.maximum(rig[:, k], 1e-9)[:, None] * step(.3, .7, rig[:, k])[:, None]; S[h, i + 1:i + 3] = fin[:, [k]] * part; S[h, i] = fin[:, k] * (1 - part.sum(1))
    Z = smooth(S[:, first:first + 15].copy(), 4)
    # the thumb: one curve for all of it, one for its outer two bones, one for the last
    Y = S0[:, first:first + 3]; far = Y[:, 1:].sum(1); c = J[first]; d = J[first + 1] - c; L = np.linalg.norm(d); d = d / L; r = P - c; t = r @ d; full = np.zeros(len(P)); full[h] = (step(-.012, .022, t) * step(.036, .011, length(r - np.clip(t, 0, L)[:, None] * d)))[h]
    one = np.maximum(full, Y.sum(1) * step(.5, 1, far)); one[Z[:, 3:].sum(1) > .5] = 0
    for _ in range(12): one = np.where(far > .9, 1, smooth(one, 1))
    two = np.minimum(smooth(far, 5), one); three = np.minimum(smooth(two * np.where(far > .5, Y[:, 2] / np.maximum(far, 1e-9), 0), 2), two); fit = np.minimum(1, np.maximum(0, 1 - Z[:, 3:].sum(1)) / np.maximum(one, 1e-9))
    Z[:, :3] = np.stack([one - two, two - three, three], 1) * fit[:, None]; S[h, first:first + 15] = Z[h] * np.minimum(1, hw[h])[:, None]
turn = np.arange(16); tilt = np.arccos(1 - 2 * (turn + .5) / 16); rays = np.stack([np.cos(2.39996 * turn) * np.sin(tilt), np.sin(2.39996 * turn) * np.sin(tilt), np.cos(tilt)], 1)
for i in np.where(np.abs(J - J0).max(1) > 1e-6)[0]:                                               # a moved joint: 16 vertices all around it, with weights as even as they can be
    r = P[skin] - J[i]; L = length(r); c = []
    for D in rays: z = (r @ D) / L - L * 12; z[c] = -9; c.append(int(np.argmax(z)))
    M = np.vstack([P[skin[c]].T, np.ones(16)]); w0 = np.ones(16) / 16; fi[i] = skin[c]; fw[i] = w0 + np.linalg.pinv(M) @ (np.append(J[i], 1) - M @ w0)
print('moved joints from vertices, largest error in mm:', np.abs(at(fi, fw) - J).max() * 1e3)
W = np.round(S * 255); v = np.where(W.max(1) >= 1)[0]; o = np.argsort(-W[v], 1)[:, :4]; w = np.take_along_axis(W[v], o, 1); o[w == 0] = 0
b = np.array([len(v), len(F)], '<u4').tobytes() + fw.astype('<f4').tobytes() + fi.astype('<u2').tobytes() + v.astype('<u2').tobytes() + o.astype('u1').tobytes() + w.astype('u1').tobytes(); open(f'{HERE}/fingers.bin', 'wb').write(b); print(len(v), 'vertices,', len(b), 'bytes')
