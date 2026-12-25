"""Body sliders: a tape measure for GNM bodies in the template pose, the body everyone starts from, and for each slider the most likely body that changes its own measures and leaves the others alone.
sliders() must run before v0 and j0 are used: it moves them from GNM's average to our neutral body."""
import numpy as np
from scipy.spatial import ConvexHull
from bodykit import *
_seg = B['skinning_weights']; _p = lambda *k: sum(_seg[J_(n)] for n in k)
def _tris(m): t = TRI[SKIN[TRI].all(1)]; return t[m[t].all(1)]
_arm = {s: _p(f'{s}_arm', f'{s}_elbow', f'{s}_hand', *[n for n in JN if n.startswith(s + '_hand_')]) for s in ('left', 'right')}
T_TORSO = _tris((_arm['left'] + _arm['right']) < .5); T_NECK = _tris(_p('neck', 'head', 'spine_3') > .5); T_ARM = _tris(_arm['left'] > .4); T_LEG = _tris(_p('left_leg', 'left_knee', 'left_foot') > .3)
def cut(v, t, p, n):
    """Points where the triangles t cross the plane through p with normal n."""
    d = (v - p) @ n; s = d[t] > 0; m = s.any(1) & ~s.all(1); q = t[m]; dd = d[q]; o = []
    for a, b in ((0, 1), (1, 2), (2, 0)): c = (dd[:, a] > 0) != (dd[:, b] > 0); k = (dd[c, a] / (dd[c, a] - dd[c, b]))[:, None]; o.append(v[q[c, a]] * (1 - k) + v[q[c, b]] * k)
    return np.concatenate(o)
def tape(v, t, p, n, near=None):
    n = unit(n); q = cut(v, t, p, n); x = unit(np.cross(n, [0, 0, 1.] if abs(n[2]) < .9 else [1., 0, 0])); y = np.cross(n, x); u = np.stack([(q - p) @ x, (q - p) @ y], 1)
    if near: u = u[np.linalg.norm(u, axis=1) < near]
    return ConvexHull(u).area, q                      # .area of a 2D hull is its perimeter
Y = np.array([0, 1., 0])
def levels(j):
    """Heights of the tape lines, carried by the skeleton."""
    s1, s2, s3, nk, hp = (j[J_(k)] for k in ('spine_1', 'spine_2', 'spine_3', 'neck', 'hips')); f = lambda a, b, t: a + (b - a) * t
    return dict(bust=f(s3, nk, .26), under=f(s2, s3, .72), waist=f(s1, s2, .78), belly=f(s1, s2, .22), crest=f(s1, s2, -.35), hips=f(j[J_('left_leg')] * [0, 1, 1], hp, -.02))
def measure(v, j, full=False):
    L = levels(j); m = {}; P = lambda n: j[J_(n)]
    for k, p in L.items(): m[k], q = tape(v, T_TORSO, p, Y); m[k + 'W'] = np.ptp(q[:, 0]); m[k + 'D'] = np.ptp(q[:, 2]); m[k + 'F'] = q[:, 2].max()
    a, b = P('neck'), P('head'); n = unit(b - a); m['neck'] = tape(v, T_NECK, a + (b - a) * .5, unit(n + [0, 0, .25]))[0]
    a, b, c = P('left_arm'), P('left_elbow'), P('left_hand'); m['arm'] = tape(v, T_ARM, a + (b - a) * .52, b - a, .12)[0]; m['forearm'] = tape(v, T_ARM, b + (c - b) * .2, c - b, .12)[0]; m['wrist'] = tape(v, T_ARM, b + (c - b) * .93, c - b, .08)[0]
    a, b, c = P('left_leg'), P('left_knee'), P('left_foot'); m['thigh'] = tape(v, T_LEG, a + (b - a) * .27, Y, .2)[0]; m['knee'] = tape(v, T_LEG, b, Y, .13)[0]; m['calf'] = tape(v, T_LEG, b + (c - b) * .3, Y, .13)[0]; m['ankle'] = tape(v, T_LEG, b + (c - b) * .88, Y, .1)[0]
    m['biacromial'] = 2 * P('left_arm')[0]; d = v[_DELT]; m['shoulders'] = 2 * d[:, 0].max(); m['hipjoint'] = 2 * P('left_leg')[0]; m['trap'] = v[_TRAP, 1].mean() - P('left_arm')[1]
    m['stature'] = np.ptp(v[SKIN, 1]); m['crotch'] = v[_CROTCH, 1].mean(); m['bustOut'] = m['bustF'] - m['underF']
    return m
v0 = sym(B['template_vertex_positions'].astype(float)); j0 = symJ(B['template_joint_positions'].astype(float))
_a, _b = j0[J_('left_arm')], j0[J_('left_elbow')]; _r = (v0 - _a) @ unit(_b - _a); _DELT = np.where(SKIN & (v0[:, 0] > .1) & (_r > -.03) & (_r < .035) & (v0[:, 1] > 1.3))[0]
_TRAP = np.where(SKIN & (np.abs(v0[:, 0] - .1) < .012) & (v0[:, 1] > 1.38))[0]; _c = np.where(SKIN & (np.abs(v0[:, 0]) < .004) & (np.abs(v0[:, 2]) < .04) & (v0[:, 1] > .6) & (v0[:, 1] < .95))[0]; _CROTCH = _c[np.argsort(v0[_c, 1])[:4]]

# ---------- directions a body can change in: 100 soft-tissue modes, bone lengths, thickness round the bones ----------
W = neck_weight()[:, None]; Mp = B['skeletal_pca_mapping'].astype(float); CB = Mp.T @ Mp; SD = np.sqrt(np.diag(CB)); SOFT = [sym(VB[61 + k].astype(float)) for k in range(100)]
def bones(w):
    """Bone-length change {name without side: fraction} -> vertex and joint movement; the head only travels, it does not change."""
    v = np.zeros_like(v0); j = np.zeros_like(j0)
    for n, a in w.items():
        for s in ('left_', 'right_') if 'left_' + n in JN else ('',): i = IN.index('skel_' + s + n); v += a * VB[i]; j += a * JB[i]
    return sym(v), symJ(j)
def thick(pick, foot=False):
    """Thickness: every vertex away from the axis of the bones it hangs on. pick(joint name) -> amount."""
    o = np.zeros_like(v0); kids = {k: [c for c in range(64) if PAR[c] == k and 'eye' not in JN[c]] for k in range(64)}
    for k in range(64):
        a = pick(JN[k]); c = kids[k]
        if not a: continue
        t = {'hips': 'spine_1', 'spine_3': 'neck'}.get(JN[k]) or next((n for n in (JN[k] + '_middle_1',) if n in JN), None) or (JN[c[0]] if c else None); ax = unit(j0[J_(t)] - j0[k]) if t else unit(j0[k] - j0[PAR[k]])
        if 'toe' in JN[k] or 'foot' in JN[k]: d = (v0 - j0[k]) * [1, 0, 0]
        elif JN[k] in ('hips', 'spine_1', 'spine_2', 'spine_3'): d = (v0 - j0[k]) * [1, 0, 1]
        else: d = v0 - j0[k]; d = d - (d @ ax)[:, None] * ax
        o += a * _seg[k][:, None] * d
    return sym(o)
def on_body(v, j):
    """Takes the change off the head, which is carried along by the head joint."""
    return v * W + (1 - W) * j[J_('head')], j
_hand = lambda n: 1. if '_hand' in n else 0.
BASIS = [(s, np.zeros_like(j0)) for s in SOFT] + [bones({n: SD[IN.index('skel_left_' + n)]}) for n in ('shoulder', 'arm', 'leg')] + [(thick(_hand) * .06, np.zeros_like(j0))]
BASIS = [on_body(*b) for b in BASIS]
KEYS = ['bust', 'under', 'waist', 'belly', 'hips', 'neck', 'arm', 'forearm', 'wrist', 'thigh', 'knee', 'calf', 'ankle', 'bustOut', 'underW', 'waistW', 'bellyW', 'crestW', 'hipsW', 'hipsD', 'bustF', 'waistF', 'bellyF', 'crestF', 'shoulders', 'biacromial', 'hipjoint', 'trap', 'stature', 'hand']
_h = np.where(SKIN & ((B['skinning_weights'][J_('left_hand')] > .55)))[0]; _k = unit(j0[J_('left_hand_index_1')] - j0[J_('left_hand_pinky_1')])
def vec(v, j): m = measure(v, j); m['hand'] = np.ptp(v[_h] @ _k); return np.array([m[k] for k in KEYS]) * 100
TIGHT = dict(neck=.2, wrist=.12, ankle=.15, bustOut=.2, shoulders=.25, biacromial=.2, hipjoint=.15, trap=.2, stature=.1, underW=.35, waistW=.25, bellyW=.35, crestW=.3, hipsW=.3, hipsD=.35, bustF=.25, waistF=.25, bellyF=.25, crestF=.25, hand=.08, knee=.3, calf=.3, forearm=.2, arm=.25)   # cm; anything else .35
SKELETAL = slice(100, 103)
def solve(want, free=(), at=None, steps=4, hold=2.):
    """Smallest (in standard deviations) change of the body that moves the measures by `want` centimetres. Everything not in `want` or `free` should stay."""
    v1, j1 = at or (v0, j0); m0 = vec(v1, j1); t = np.array([want.get(k, 0.) for k in KEYS]); tol = np.array([TIGHT.get(k, .35) * (1 if k in want else hold) if k not in free else 1e3 for k in KEYS]); z = np.zeros(len(BASIS))
    for _ in range(steps):
        dv = sum(a * b[0] for a, b in zip(z, BASIS)); dj = sum(a * b[1] for a, b in zip(z, BASIS)); m = vec(v1 + dv, j1 + dj); Jm = np.stack([(vec(v1 + dv + b[0] * .5, j1 + dj + b[1] * .5) - m) / .5 for b in BASIS], 1); A = Jm / tol[:, None]; r = (t - (m - m0) + Jm @ z) / tol
        z = A.T @ np.linalg.solve(A @ A.T + np.eye(len(KEYS)), r); z = np.clip(z, -2.5, 2.5)
    dv = sum(a * b[0] for a, b in zip(z, BASIS)); dj = sum(a * b[1] for a, b in zip(z, BASIS)); return dv, dj, z, vec(v1 + dv, j1 + dj) - m0

# ---------- the body everyone starts from: GNM's average person is heavy for the head on it, so it is a slimmer one, half way between a woman and a man ----------
NEUTRAL = dict(bust=-7.6, under=-6.5, waist=-9.2, belly=-9.6, hips=-7, neck=-2.4, arm=-1.8, forearm=-.6, wrist=-.4, thigh=-4.6, knee=-1.4, calf=-.9, ankle=-.5, shoulders=-1.6, bustOut=.9, underW=-1.7, waistW=-2.6, bellyW=-2.6, crestW=-2.6, hipsW=-3.3, bustF=-.4, waistF=-2.7, bellyF=-2.5, crestF=-2.)
# ---------- the sliders: what +1 does to the tape measure (girths) and in front view (names in W: widths), in centimetres; `free` measures may follow ----------
WANT = {
    'height': None,
    'weight': dict(bust=11, under=11.5, waist=14.5, belly=15.5, hips=10, neck=2.2, arm=4, forearm=1.8, wrist=.7, thigh=6.5, knee=2.3, calf=3.1, ankle=.9, shoulders=2.2, underW=3.2, waistW=4.4, bellyW=4.4, hipsW=2.6),
    'muscle': dict(bust=5, under=2, waist=-3, belly=-3.5, neck=1.4, shoulders=3.2, biacromial=.8, arm=4, forearm=2.2, wrist=.2, thigh=3.2, calf=2, trap=.8, waistW=-.7, bellyW=-.7),
    'figure': dict(bust=3.2, under=6, waist=4, belly=1.6, hips=-3, bustOut=-1.9, underW=2.3, waistW=2.5, bellyW=0, crestW=-1.1, hipsW=-1.7, bustF=-.7, waistF=.5, bellyF=.4, neck=3.2, shoulders=4.2, biacromial=2.7, arm=2.1, forearm=1.9, wrist=1., thigh=-3.2, knee=-.2, ankle=.2, hand=.45, trap=.6, hipjoint=-.5),
    'bust': dict(bustOut=3.8, bustF=3.5, bust=8.5), 'shoulders': dict(shoulders=4.8, biacromial=3.8), 'chest': dict(bust=7, under=7, underW=2., shoulders=.8), 'waist': dict(waist=10.5, belly=9.5, under=2, waistW=3.5, bellyW=2.4, waistF=2.8, bellyF=2.6, crestF=1.2), 'hips': dict(hips=8, hipsW=2.8, bellyW=1.2, thigh=3, hipjoint=.4),
    'neckSize': dict(neck=3., trap=.2), 'arms': dict(arm=4.5, forearm=3, wrist=.9, shoulders=1.2), 'legs': dict(thigh=6.5, knee=2.6, calf=4, ankle=1.2, hips=1.5)}
_F = ('bustF', 'waistF', 'bellyF', 'crestF', 'crestW'); FREE = dict(weight=('bustOut', 'hipsD', 'trap', *_F), muscle=('hipsD', 'underW', *_F), figure=('hipsD',), shoulders=('trap',), chest=('waistW', 'bustF', 'waistF'), waist=('bustF', 'crestW'), hips=('hipsD', 'crestF', 'crestW'), legs=('hipsD', 'hipsW', 'crestW'), NEUTRAL=('hipsD',))
STANCE = dict(height=(.9, -1.6, -2.5, 0), weight=(1.7, 4.6, -2.4, 0), muscle=(.8, .6, .5, -.3), figure=(0, -1., -4., -3.), bust=(.2, 0, 0, 0), shoulders=(0, -2.1, -2.4, 0), chest=(0, .5, -.6, 0), waist=(.2, 2., -1.7, 0), hips=(.2, 1.3, .7, 0), arms=(.3, 1., -.7, 0), legs=(1.4, 0, 1.5, 0))   # extra degrees at hips, shoulders, elbows and collarbones that keep the limbs clear of the body: from the measured gaps between hand and hip, forearm and waist, thigh and thigh
GAIN = dict(weight=1.6)                 # sliders that reach further upwards than downwards: +1 means this much of the shape (human.js: amount)
RISE = .278                            # metres of height slider at 1: GNM's own bone statistics for a taller person (2.9 standard deviations), thickness growing half as fast
def tall():
    g = np.array([np.ptp((v0 + VB[i])[SKIN, 1]) - np.ptp(v0[SKIN, 1]) for i in range(61)]) * [.5 if 'left' in n or 'right' in n else 1 for n in IN[:61]]; d = CB @ g; w = {n[5:].replace('left_', ''): d[i] for i, n in enumerate(IN[:61]) if 'right' not in n}
    for k in ('shoulder', 'arm'): w[k] *= .55       # GNM mixes the sexes here; within one sex shoulders widen more slowly, and `figure` does the rest
    v, j = bones(w); f = RISE / np.ptp(v0[SKIN, 1]); a = 1 / (np.ptp((v + v0)[SKIN, 1]) - np.ptp(v0[SKIN, 1])) * RISE; return v * a + thick(lambda n: 0 if n in ('head', 'left_eye', 'right_eye') else .5 * f), j * a
def slider(n):
    if n == 'height': v, j = on_body(*tall()); return n, v, j, None, vec(v0 + v, j0 + j) - vec(v0, j0)
    v, j, z, m = solve(WANT[n], FREE.get(n, ())); return n, v, j, z, m
def sliders():
    """The starting body (v0, j0 move there) and all sliders, solved once and kept beside the models until their recipe changes."""
    import hashlib, inspect, pickle, os; global v0, j0; src = open(os.path.abspath(__file__)).read(); key = hashlib.sha1((inspect.getsource(neck_weight) + '\n'.join(l for l in src.split('\n') if not l.startswith('STANCE'))).encode()).hexdigest()[:12]; f = os.environ.get('HE_SLIDERS', f'{M}/gnm/body_sliders.pkl')
    k, first, r = pickle.load(open(f, 'rb')) if os.path.exists(f) else (0, 0, 0)
    if k != key: first = solve(NEUTRAL, FREE['NEUTRAL'])
    v0, j0 = v0 + first[0], j0 + first[1]
    if k != key:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor(3) as ex: r = {n: x for n, *x in ex.map(slider, WANT)}
        pickle.dump((key, first, r), open(f + '.tmp', 'wb')); os.replace(f + '.tmp', f)
    return r
if __name__ == '__main__':
    print(' ' * 10, *[k[:6].rjust(6) for k in KEYS]); m0 = vec(v0, j0); print('template  ', *[f'{x:6.1f}' for x in m0]); r = sliders(); print('neutral   ', *[f'{x:6.1f}' for x in vec(v0, j0)])
    for n, (v, j, z, m) in r.items(): print(n.ljust(10), *[f'{x:6.1f}' for x in m], '' if z is None else f' |z| {np.linalg.norm(z):.1f} max {np.abs(z).max():.1f}')
