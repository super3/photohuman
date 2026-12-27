"""The skeleton of the app, in one place: 54 joints that can be posed, how far each can go, and 16 helpers that spread a twist along thigh, shin, upper arm and forearm.
Joints 0-15 are the ones the app always had (`joints` in human.json); numbers, names and places never change, because saved people hold these 16. Legs and fingers come after them, then
the helpers, which nobody poses: src/core/human.js works them out. A vertex may hang on any of the 70. Only made() needs the GNM model; the rest is for whoever makes or reads weights."""
import numpy as np
KEPT = ['hips', 'spine_1', 'spine_2', 'spine_3', 'neck', 'head', 'left_eye', 'right_eye'] + [f'{s}_{p}' for s in ('left', 'right') for p in ('shoulder', 'arm', 'elbow', 'hand')]; SIDES = ('left', 'right')
_leg = dict(leg='hips', knee='leg', foot='knee', toe_base='foot'); FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')
NEW = [f'{s}_{p}' for s in SIDES for p in _leg] + [f'{s}_hand_{f}_{i}' for s in SIDES for f in FINGERS for i in (1, 2, 3)]; NAMES = KEPT + NEW
def _parent(n):
    if '_hand_' in n: h, i = n.rsplit('_', 1); return n.split('_')[0] + '_hand' if i == '1' else f'{h}_{int(i) - 1}'
    s, p = n.split('_', 1); return 'hips' if p == 'leg' else f'{s}_{_leg[p]}'
PARENTS = [-1, 0, 1, 2, 3, 4, 5, 5, 3, 8, 9, 10, 3, 12, 13, 14] + [NAMES.index(_parent(n)) for n in NEW]
# Thigh and upper arm twist by their own turn about their length: the skin at the top takes none of it, halfway down half, at the lower end all (that is the joint itself). Shin and forearm twist by the turn of foot and hand: none at the top (the joint itself), half, all.
HELPERS = [dict(name=f'{s}_{p}_t{round(f * 10)}', of=f'{s}_{p}', by=f'{s}_{by}', share=f) for s in SIDES for p, by, fs in (('leg', 'leg', (0, .5)), ('knee', 'foot', (.5, 1)), ('arm', 'arm', (0, .5)), ('elbow', 'hand', (.5, 1))) for f in fs]
ALL = NAMES + [h['name'] for h in HELPERS]; at = ALL.index
MAIN = np.array([*range(len(NAMES))] + [at(h['of']) for h in HELPERS])      # the joint whose place and bend each of them shares
_SHARE = np.array([0.] * len(NAMES) + [h['share'] for h in HELPERS])
# How far a joint goes from where it is in the standing pose, in degrees: bend, to the side, about its own length (what is meant for which joint: docs/DESIGN.md, "Skeleton"). Usual ranges of healthy adults, less what the standing pose has already used up; the trunk's are shared out among its joints. The hips carry the whole person, who may also lie down.
_O = 0, 0; LIMITS = dict(hips=((-180, 180),) * 3, spine_1=((-15, 30), (-12, 12), (-8, 8)), spine_2=((-15, 30), (-12, 12), (-12, 12)), spine_3=((-15, 25), (-15, 15), (-25, 25)), neck=((-40, 30), (-25, 25), (-40, 40)), head=((-30, 25), (-20, 20), (-40, 40)), eye=((-30, 40), _O, (-40, 40)),
    shoulder=((-15, 25), (-10, 35), (-15, 30)), arm=((-50, 170), (-35, 165), (-75, 80)), elbow=((-16, 130), _O, _O), hand=((-70, 75), (-30, 20), (-65, 110)), leg=((-25, 125), (-25, 50), (-45, 50)), knee=((-2, 145), _O, (-15, 25)), foot=((-50, 30), (-30, 20), (-20, 25)), toe_base=((-35, 65), _O, _O),
    hand_1=((-30, 80), (-8, 20), _O), hand_2=((-20, 90), _O, _O), hand_3=((-12, 65), _O, _O), hand_thumb_1=((-60, 40), (-25, 90), (-60, 45)), hand_thumb_2=((-20, 70), _O, _O), hand_thumb_3=((-25, 85), _O, _O))
def limits(n):
    n = n.replace('left_', '').replace('right_', ''); return LIMITS[n] if n in LIMITS else LIMITS['hand_' + n[-1]]
def part(side, *names): return [i for i, n in enumerate(ALL) if any(n == f'{side}_{k}' or n.startswith(f'{side}_{k}_') for k in names)]
ARM = {s: part(s, 'arm', 'elbow', 'hand') for s in SIDES}; LEG = {s: part(s, 'leg', 'knee', 'foot', 'toe_base') for s in SIDES}; ARMS = ARM['left'] + ARM['right']; LEGS = LEG['left'] + LEG['right']
def spread(I, W, n=len(ALL)):
    """Weights as they are stored, four numbers and four bytes per vertex -> one column per joint, adding up to 1."""
    o = np.zeros((len(I), n)); np.add.at(o, (np.arange(len(I))[:, None], np.asarray(I, int)), np.asarray(W, float)); return o / o.sum(1, keepdims=True)
_up = np.arange(len(ALL)); _up[[*LEGS]] = 0
for _s in SIDES: _up[[i for i in ARM[_s] if MAIN[i] >= len(KEPT)]] = at(_s + '_hand')
for _h in HELPERS: _up[at(_h['name'])] = 0 if 'leg' in _h['name'] or 'knee' in _h['name'] else at(_h['of'])
OLD = _up                                                                  # which of the first 16 each of the 70 used to be
def fold(W): o = np.zeros((len(W), 16)); [np.add(o[:, OLD[j]], W[:, j], out=o[:, OLD[j]]) for j in range(W.shape[1])]; return o
def four(W):
    """The four joints a vertex keeps, as bytes that add up to 255. Where there are more, two that differ only in twist become one, unless there is another that hardly counts and can be left out. Its share goes to the nearest joint of the same part, arm or not: how much of a vertex belongs to the arm decides which skin is hidden and how a top hangs."""
    W = np.where(W < 1 / 600, 0, W); I = np.argsort(-W, 1, kind='stable')[:, :4]
    for v in np.where((W > 0).sum(1) > 4)[0]:
        w = W[v]
        while True:
            j = np.where(w > 0)[0]
            if len(j) <= 4: break
            low = j[np.argmin(w[j])]; pairs = [(min(w[a], w[b]) * abs(_twist(a) - _twist(b)) / 10, a, b) for i, a in enumerate(j) for b in j[i + 1:] if MAIN[a] == MAIN[b]] + [(w[low], low, low)]      # a turn moves skin by a few centimetres at most, a bend by many
            _, a, b = min(pairs); a, b = (a, b) if w[a] >= w[b] else (b, a)
            if a == b: kin = [k for k in j if k != b and (k in ARMS) == (b in ARMS)]; a = min(kin, key=lambda k: (_steps(k, b), -w[k])) if kin else b
            w[a] += w[b] if a != b else 0; w[b] = 0
        I[v] = np.argsort(-w, kind='stable')[:4]
    q = np.zeros((len(W), 4), np.uint8)
    for v, (i, w) in enumerate(zip(I.tolist(), np.take_along_axis(W, I, 1).tolist())):      # what was one joint before is rounded first, so that its sum stays what it was, and then divided
        g = {}; [g.setdefault(OLD[a], []).append(k) for k, a in enumerate(i) if w[k] > 0]; b = _bytes([sum(w[k] for k in ks) for ks in g.values()], 255)
        for n, ks in zip(b, g.values()): q[v, ks] = _bytes([w[k] for k in ks], n)
    return np.where(q > 0, I, I[:, :1]).astype(np.uint8), q
def _steps(a, b):
    """How many bones lie between two joints."""
    u, v = [], []
    for j, l in ((MAIN[a], u), (MAIN[b], v)):
        while j >= 0: l.append(j); j = PARENTS[j]
    return len(set(u) ^ set(v))
def _bytes(w, n):
    """Whole numbers in the ratio of w that add up to n."""
    t = sum(w); x = [a * n / t for a in w]; q = [int(a + 1e-9) for a in x]
    for k in sorted(range(len(w)), key=lambda k: q[k] - x[k])[:n - sum(q)]: q[k] += 1
    return q
def _twist(j): return _SHARE[j] if j >= len(NAMES) else 1. if NAMES[j].endswith(('_leg', '_arm')) else 0.

def shared(S, kept):
    """kept (weights on the first 16 joints), each divided among the joints it has become in the ratio of S."""
    o = np.zeros((len(S), len(ALL)))
    for p in range(16): g = np.where(OLD == p)[0]; t = S[:, g].sum(1); q = S[:, g] / np.maximum(t, 1e-9)[:, None]; q[t < 1e-6] = g == p; o[:, g] = q * kept[:, p:p + 1]
    return o

# ---------- clothes ----------
ROUNDS = dict(top=20, bottom=24, shoes=6, dress=60); SLEEVES = 300; WAIST = .985; TOP = .6; SOCK = .095, .16      # metres up: where hips and spine take over; share of the thighs' way that a hem goes; where a sock changes from the foot to the skin it lies on. SLEEVES: the skin at the armpit turns from trunk to arm within a finger's breadth; cloth that did the same would fold sharply there when a raised arm turns
def soften(kind, kept, skin, ring, P):
    """Weights of a garment. kept: what it takes from the first 16 joints (bind() in bake_garments.py, or read from the finished garment); skin: the 70 weights of the skin each vertex is bound to; ring, P: its neighbours and places.
    Folded back to 16 joints the result is `kept` again, so whoever stands looks the same, and lifted arms differ only in how their turn is spread. What is new is how the share of hips and arms is divided among legs, helpers and joint, evened out along the cloth.
    bottom: a trouser leg goes with the shin, never with the foot, and the waistband with hips and spine only. shoes: all shin goes to the foot, except for the sock, which goes over to exactly what the skin under it does above the collar, or that would come through when the ankle bends; the toes stay, the sole bends at the ball. top: the hem takes part of what the thighs do. dress: all of it, and below the hips one cloth hangs round both legs."""
    import scipy.sparse as sp; from scipy.sparse.csgraph import connected_components; from scipy.spatial import cKDTree; n = len(P); S = skin.copy()
    ring = np.asarray(ring, int); i = np.repeat(np.arange(n), 8); j = ring.ravel(); k = i != j; L = sp.csr_matrix((np.ones(k.sum()), (i[k], j[k])), (n, n)); L.data[:] = 1; d = np.asarray(L.sum(1)).ravel(); piece = connected_components(L, False)[1]; L = sp.diags(1 / np.maximum(d, 1)) @ L + sp.diags((d == 0) * 1.)      # single points keep what they have
    high = np.zeros(piece.max() + 1); np.maximum.at(high, piece, P[:, 1]); sock = (high[piece] > SOCK[1]) * np.clip((P[:, 1] - SOCK[0]) / (SOCK[1] - SOCK[0]), 0, 1); sock = sock * sock * (3 - 2 * sock)
    for s in SIDES:
        f = [i for i in part(s, 'hand') if i != at(s + '_hand')]; S[:, at(s + '_hand')] += S[:, f].sum(1); S[:, f] = 0
        shin = part(s, 'knee'); foot = part(s, 'foot', 'toe_base')
        if kind == 'bottom': S[:, at(s + '_knee')] = S[:, shin + foot].sum(1); S[:, shin[1:] + foot] = 0; up = P[:, 1] > WAIST; S[up, 0] += S[up][:, LEG[s]].sum(1); S[np.ix_(up, LEG[s])] = 0
        if kind == 'shoes': t = part(s, 'leg') + shin; S[:, at(s + '_foot')] += S[:, t].sum(1); S[:, t] = 0
        if kind == 'top': S[:, 0] += S[:, LEG[s]].sum(1) * (1 - TOP); S[:, LEG[s]] *= TOP
    limb = np.stack([skin[:, g].sum(1) for g in (*ARM.values(), *LEG.values())], 1); q = np.array(sorted(cKDTree(P).query_pairs(.0042)), int).reshape(-1, 2); q = q[np.abs(limb[q[:, 0]] - limb[q[:, 1]]).max(1) < .6]; K = sp.csr_matrix((np.ones(2 * len(q) + n), (np.r_[q[:, 0], q[:, 1], np.arange(n)], np.r_[q[:, 1], q[:, 0], np.arange(n)])), (n, n)); K = sp.diags(1 / np.asarray(K.sum(1)).ravel()) @ K
    if kind == 'dress':
        sm = np.clip((P[:, 0] + .07) / .14, 0, 1); sm = sm * sm * (3 - 2 * sm); low = np.clip((.86 - P[:, 1]) / .14, 0, 1); A, B = (part(q, 'leg') + part(q, 'knee') + part(q, 'foot', 'toe_base') for q in ('left', 'right')); a, b = S[:, A].copy(), S[:, B].copy(); t = a + b
        for q in range(min(len(A), len(B))): S[:, A[q]] = a[:, q] * (1 - low) + low * t[:, q] * sm; S[:, B[q]] = b[:, q] * (1 - low) + low * t[:, q] * (1 - sm)      # one cloth round both legs: from left to right the share changes softly
    for _ in range(ROUNDS[kind]): S = K @ (.5 * S + .5 * (L @ S))        # layers that lie on each other share their weights
    if kind == 'shoes': S += (skin - S) * sock[:, None]        # only now: the rows of a sock lie 3 cm apart, evening them out would carry the foot far up the shin
    if kind == 'top':
        A = S[:, ARMS]
        for _ in range(SLEEVES - ROUNDS[kind]): A = K @ (.5 * A + .5 * (L @ A))
        S[:, ARMS] = A
    return four(shared(S, kept))

# ---------- from the model ----------
def axes(BK, T):
    """Three unit axes per joint in the standing pose, along which it bends, goes to the side and turns about its own length; positive means the same on both sides of the body. In GNM's own frames (T: how the pose turned them) y is the hinge and z the length of the bone. Foot and hand turn about shin and forearm, as their helpers do."""
    F = {n: T[BK.JN.index(n)] @ BK.O[BK.JN.index(n)] for n in NAMES}; un = lambda v: v / np.linalg.norm(v); out = np.zeros((len(NAMES), 3, 3))
    for j, n in enumerate(NAMES):
        if n.startswith('right_'): continue
        x, y, z = F[n].T; p = n.replace('left_', ''); a = (y, -x, z)                                        # trunk, arms and most fingers: forwards or closing; to their left, away from the body; to their left, outwards
        if 'eye' in p: a = (np.eye(3)[0], -np.eye(3)[2], np.eye(3)[1])
        if p in ('leg', 'toe_base'): a = (-y, x, z)                                                          # thigh forwards, toes up
        if p == 'knee': a = (y, x, z)
        if p == 'foot': z = F['left_knee'][:, 2]; y = un(y - z * (y @ z)); a = (-y, np.cross(z, -y), z)       # toes up; the sole looks outwards; the toes point outwards
        if p == 'hand': z = F['left_elbow'][:, 2]; y = F['left_hand_middle_1'][:, 1]; y = un(y - z * (y @ z)); a = (y, np.cross(z, y), z)      # towards the palm; towards the thumb; the palm to the front
        if '_hand_' in n and 'thumb' not in n:
            f, i = p.split('_')[1:]; q = np.radians(BK.FINGER[f][1]) if i == '1' else 0; a = (F[n] @ [0, np.cos(q), -np.sin(q)], x if f in ('ring', 'pinky') else -x, z)      # away from the middle finger
        out[j] = a
    for j, n in enumerate(NAMES):
        if n.startswith('right_'): out[j] = out[at(n.replace('right', 'left'))] * [1, -1, -1]
    return out
def made(base, joints, order, kept, rounds=200):
    """Weights, joints and what sliders do to them, for the body in human.bin (base: its neutral vertices, joints: its 16 joints, order: which vertex of GNM each is, kept: its weights folded back to them, which stay exactly what they are). Needs the GNM model (gnmio.py)."""
    import bodykit as BK, bodyshape as S; from scipy.optimize import nnls
    SL = S.sliders(); JN = BK.JN; ix = [JN.index(n) for n in NAMES]; Wn = BK.neck_weight()[:, None]; V0 = BK.B['template_vertex_positions'].astype(float) * (1 - Wn) + S.v0 * Wn; J0 = S.j0.copy(); J0[4:8] = BK.B['template_joint_positions'][4:8]
    P0 = BK.Pose(BK.stance()); v0, j0 = P0(V0, J0); lift = -v0[BK.SOLE, 1].min(); up = lambda y: (lambda q: q * q * (3 - 2 * q))(np.clip(1 - y / .85, 0, 1)) * lift; pv = v0.copy(); pv[:, 1] += up(v0[:, 1]); pj = j0.copy(); pj[:, 1] += up(j0[:, 1])      # as in bake_geometry.py
    e = np.abs(pv[order] - base).max() * 1e3, np.abs(j0[ix[:16]] - joints).max() * 1e3; print('rig: body made again differs by', e[0].round(5), 'mm, the first 16 joints by', e[1].round(5), 'mm'); assert max(e) < .01, 'this human.bin was made from another body'
    # weights: GNM has helpers at 0, 1/4, 1/2 and 3/4 of the twist, the app at 0, 1/2 and 1; what lies between two of ours is shared out
    W = np.zeros((len(base), len(ALL)))
    for w, n, c, t, f in zip(BK.DW, map(str, BK.B['deformation_rig/joint_names']), BK.DC, BK.DT, BK.DF):
        if not w.max(): continue
        n = JN[c]
        if t < 0: W[:, at(n)] += w[order]; continue
        a, b, x = (0, .5, f * 2) if f <= .5 else (.5, 1, f * 2 - 1); own = c == t; name = lambda q: at(n if q == (1 if own else 0) else f'{n}_t{round(q * 10)}'); W[:, name(a)] += w[order] * (1 - x); W[:, name(b)] += w[order] * x
    print('rig: largest difference to the weights it had', np.abs(fold(W) - kept).max().round(4)); W = shared(W, kept); I, V = four(W.copy()); Q = spread(I, V); print('rig: largest share of a vertex that four joints cannot hold', np.abs(fold(Q) - fold(W)).sum(1).max().round(4) / 2)
    along = [(P0.T[JN.index(h['of'])] @ BK.O[JN.index(h['of'])])[:, 2] for h in HELPERS]
    # what the sliders do
    d2 = []
    for n, (dv, dj, *_) in SL.items():
        v, j = BK.Pose(BK.stance(*S.STANCE.get(n, ())))(V0 + dv, J0 + dj); d2.append((j - j0 - [0, (v - v0)[BK.SOLE, 1].mean(), 0])[ix])
    # people whose own mesh differs from the template (a rounded back): each new joint as a sum of 16 vertices around it that follows every shift, turn and stretch exactly
    new = range(16, len(NAMES)); fi = np.zeros((len(new), 16), int); fw = np.zeros((len(new), 16)); M = np.zeros((len(base), len(NAMES))); [np.add(M[:, m], W[:, a], out=M[:, m]) for a, m in enumerate(MAIN)]; jp = pj[ix]
    for i, j in enumerate(new):
        c = np.where((M[:, j] > .15) & (M[:, PARENTS[j]] > .15))[0]; d = np.linalg.norm(base[c] - jp[j], axis=1); c = c[d <= np.sort(d)[min(len(d) - 1, rounds)]]; X = base[c] - jp[j]; s = np.abs(X).mean(); q = nnls(np.r_[X.T / s, np.full((1, len(c)), 3.), np.eye(len(c)) * .02], np.r_[0, 0, 0, 3., np.zeros(len(c))])[0]; k = np.argsort(-q)[:16]
        A = np.r_[X[k].T / s, np.ones((1, 16))]; q = q[k]; q += np.linalg.pinv(A) @ (np.r_[0, 0, 0, 1] - A @ q); fi[i] = c[k]; fw[i] = q
    print('rig: joints from vertices, error on the neutral body', max(np.abs(fw[i] @ base[fi[i]] - jp[j]).max() for i, j in enumerate(new)) * 1e3, 'mm')
    return dict(skinIdx=I, skinWgt=V, joints2=jp[16:].astype(np.float32), bodyJoint2=np.array(d2)[:, 16:].astype(np.float32), fitIdx=fi.astype(np.uint16), fitWgt=fw.astype(np.float32), axes=axes(BK, P0.T).astype(np.float32), limits=np.array([limits(n) for n in NAMES], np.int16)), dict(version=1, joints=NEW, parents=PARENTS[16:], helpers=[dict(h, axis=[round(float(x), 6) for x in a]) for h, a in zip(HELPERS, along)]), np.array(d2)[:, :16]
