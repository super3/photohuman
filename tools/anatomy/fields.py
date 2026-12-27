"""Step 3b: how everything inside our base body moves with the skeleton and with the shape of the body. Two smooth fields fill the body (harmonic functions on a lattice of 9 mm):
   skinning weights: those of the skin at the skin, one joint for each bone, everything between runs smoothly from one to the other, so muscle under the skin moves as the skin does and never comes through;
   share: 1 at the skin, 0 at the core of limbs and spine: how much of a change of the skin (sliders) reaches a point inside.
   Result out/fields.npz: at every vertex of the fitted source (left half) weights (n x 70) and share."""
import os, time; from body import *; from geo import *; from lattice import *; from left import load_left; from scipy.spatial import cKDTree; from draw import normals
H = .009; t0 = time.time(); V, F, C, P = load_left(); z = np.load(A + '/out/fit.npz'); Y = z['Y'].astype(float); bone, names = z['bone'], list(z['names']); SK = skin_of(BASE); NW = len(FULL)
W = np.zeros((len(BASE), NW)); np.add.at(W, (np.arange(len(BASE))[:, None], SI), SW); W /= W.sum(1, keepdims=True)
sw = lambda t, b: (W[SK.S.F[t]] * b[..., None]).sum(1)
MIRJ = [FULL.index(n.replace('left_', '§').replace('right_', 'left_').replace('§', 'right_')) for n in FULL]
# ---------- which joint carries a bone ----------
mid = (np.abs(BASE[:, 0]) < .03) & (BASE[:, 2] < BASE[:, 2].mean()) & (BASE[:, 1] > .8); c6 = [X(n) for n in ('hips', 'spine_1', 'spine_2', 'spine_3', 'neck', 'head')]; ys = np.linspace(.8, 1.6, 81); wy = np.array([(W[mid][:, c6] * np.exp(-((BASE[mid, 1] - y) / .012) ** 2)[:, None]).sum(0) for y in ys]); wy /= wy.sum(1, keepdims=True)
def spine(y): o = np.zeros((len(y), NW)); o[:, c6] = np.stack([np.interp(y, ys, wy[:, k]) for k in range(6)], 1); return o
def of_bone(n, p):
    """Weights of bone vertices p of segment n."""
    o = np.zeros((len(p), NW)); J_ = {'femur': 'left_leg', 'tibia': 'left_knee', 'foot': 'left_foot', 'toes': 'left_toe_base', 'humerus': 'left_arm', 'ulna': 'left_elbow', 'radius': 'left_elbow_t10', 'hand': 'left_hand', 'clavicle': 'left_shoulder', 'scapula': 'left_shoulder', 'pelvis': 'hips', 'head': 'head'}
    if n in J_: o[:, FULL.index(J_[n])] = 1
    elif '_' in n: o[:, X('left_hand_' + n)] = 1
    elif n in ('lumbar', 'neck'): return spine(p[:, 1] * 0 + p[:, 1].mean())     # one vertebra at a time: see below
    else: return spine(p[:, 1])
    return o
BW = np.zeros((len(V), NW), np.float32)
for p in P:
    if p['layer'] != 'skeleton': continue
    s = slice(p['v0'], p['v1']); n = names[bone[p['v0']]]; q = Y[s]; BW[s] = of_bone(n, np.repeat(q.mean(0)[None], len(q), 0) if 'vertebra' in p['name'] or 'disk' in p['name'] else q * [1, .5, 1] + q.mean(0) * [0, .5, 0] if p['name'].lower().endswith(' rib') else q)   # a rib bends half as much as the flesh beside it
    if 'patella' in p['name']: BW[s] = 0; BW[s, X('left_leg')] = .38; BW[s, X('left_knee')] = .62      # the kneecap turns with 0.62 of the knee
# ---------- lattice over the inside of the body ----------
hi = BASE.max(0) + H; o = np.array([-np.ceil(hi[0] / H) * H, BASE[:, 1].min() - H, BASE[:, 2].min() - H]); dim = np.ceil((hi - o) / H).astype(int); dim[0] = round(-o[0] / H) * 2; cc = np.stack(np.meshgrid(*[np.arange(n) for n in dim], indexing='ij'), -1).reshape(-1, 3); inside = np.zeros(len(cc), bool)
for q in np.array([[a, b, c] for a in (.15, .85) for b in (.15, .85) for c in (.15, .85)] + [[.5, .5, .5]]): inside |= SK.wind(o + (cc + q) * H) > 0
occ = inside.reshape(dim); lab, k = nd.label(occ, np.ones((3, 3, 3))); print('pieces', np.bincount(lab.ravel())[1:]); lat = Lattice(occ, o, H); print('nodes', lat.n, 's', round(time.time() - t0, 1), flush=True)
d, q, t, b = SK(lat.X); sk = d > -.55 * H; bv = np.flatnonzero(bone >= 0); Yb = np.r_[Y[bv], Y[bv] * [-1, 1, 1]]; Wb = np.r_[BW[bv], BW[bv][:, MIRJ]]; r, i = cKDTree(Yb).query(lat.X, workers=2); Z = np.load(A + '/out/bones.npz'); head = Z['J_left_arm'] @ Z['humerus'][:, :3].T + Z['humerus'][:, 3]; free = np.minimum(np.linalg.norm(lat.X - head, axis=1), np.linalg.norm(lat.X - head * [-1, 1, 1], axis=1)) < .05        # the arm of our skeleton turns about a point 27 mm below the middle of the shoulder joint: the top of the bone must not go with it all the way, or it would come out at the back
bn = ~sk & (r < .7 * H) & ~free; fx = np.flatnonzero(sk | bn); val = np.where(sk[fx, None], sw(t[fx], b[fx]), Wb[i[fx]]); use = np.flatnonzero(val.max(0) > 0); print('fixed: skin', sk.sum(), 'bone', bn.sum(), 'columns', len(use), flush=True)
G = np.zeros((lat.n, NW)); G[:, use] = np.clip(diffuse(lat, fx, val[:, use]), 0, 1); G /= G.sum(1, keepdims=True); print('weights done s', round(time.time() - t0, 1), flush=True)
# ---------- share ----------
at = lambda s, j: Z['J_' + j] @ Z[s][:, :3].T + Z[s][:, 3]
ln = [(at('femur', 'left_leg'), at('femur', 'left_knee')), (at('tibia', 'left_knee'), at('tibia', 'left_foot')), (at('foot', 'left_foot'), at('foot', 'left_toe_base')), (at('humerus', 'left_arm'), at('humerus', 'left_elbow')), (at('ulna', 'left_elbow'), (at('hand', 'left_hand'))), (at('hand', 'left_hand'), at('hand', 'left_hand_middle_1'))]
sp_ = [at('pelvis', 'sacrum')] + [at('lumbar', f'L{k}') for k in range(5, 0, -1)] + [at('thorax', f'T{k}') for k in range(12, 0, -1)] + [at('neck', f'C{k}') for k in range(7, 0, -1)]; ln += list(zip(sp_, sp_[1:])) + [(at('pelvis', 'sacrum'), at('femur', 'left_leg') * [.6, 1, 1])]; ln += [(np.array([0, 1.58, .03]), np.array([0, 1.64, .03]))]
D = np.full(lat.n, 9.); Xm = lat.X * [1, 1, 1]
for a, e in ln:
    for m in ([1, 1, 1], [-1, 1, 1]): a_, e_ = a * m, e * m; u = np.clip(((Xm - a_) @ (e_ - a_)) / max((e_ - a_) @ (e_ - a_), 1e-9), 0, 1); D = np.minimum(D, np.linalg.norm(Xm - a_ - u[:, None] * (e_ - a_), axis=1))
core = (D < .8 * H) & ~sk; fx = np.flatnonzero(sk | core); sh = np.clip(diffuse(lat, fx, sk[fx].astype(float)[:, None]), 0, 1)[:, 0]
B = lat.embed(Y); w = B @ G; q = bone >= 0; soft = np.where(bone == names.index('humerus'), 1 - (lambda t: t * t * (3 - 2 * t))(np.clip((np.linalg.norm(Y - head, axis=1) - .03) / .045, 0, 1)), 0)[:, None]; w[q] = BW[q] * (1 - soft[q]) + w[q] * soft[q]; share = B @ sh
# beside the hanging arm its skin is as near to the trunk as the trunk's own: what belongs to the trunk must not go with the arm; the latissimus follows the skin of the back over it until it reaches for the arm
arm = [i for i, n in enumerate(FULL) if n.split('_')[1:2] and n.split('_')[1] in ('arm', 'elbow', 'hand')]; vf = np.load(A + '/out/fibres.npz')['v']; re_ = __import__('re'); TRUNK = re_.compile(r'oblique|serratus|intercostal|transversus|rectus abd|trapezius|rhomboid|iliocostalis|longissimus|spinalis|multifidus|rotatores|fascia|quadratus lumb|psoas|splenius|scalen|linea alba|\brib\b|\bcostal|vertebra')
for p in P:
    n = p['name'].lower(); s = slice(p['v0'], p['v1']); top_ = 0 if TRUNK.search(n) and 'capitis' not in n else None
    if top_ is not None: u = w[s][:, arm]; a_ = u.sum(1); f = np.minimum(1, top_ / np.maximum(a_, 1e-6)); u = u * f[:, None]; rest_ = np.delete(np.arange(NW), arm); x_ = w[s]; x_[:, arm] = u; x_[:, rest_] *= ((1 - u.sum(1)) / np.maximum(x_[:, rest_].sum(1), 1e-6))[:, None]; w[s] = x_
p = next(p for p in P if 'latissimus' in p['name']); s = slice(p['v0'], p['v1']); y = Y[s]; ax_ = np.array([0, 0, .02]); dr = (y - ax_) * [1, 0, 1]; dr /= np.linalg.norm(dr, axis=1, keepdims=True); tv = np.unique(SK.S.F); tv = tv[(BASE[tv, 0] > -.02) & (BASE[tv, 1] > .9) & (BASE[tv, 1] < 1.5)]; N = normals(BASE, ALL); lw = np.zeros((len(y), NW))
for i in range(0, len(y), 500): q = y[i:i + 500]; d2 = ((q[:, None] - BASE[tv][None]) ** 2).sum(-1); d2 = np.where(np.einsum('ac,bc->ab', dr[i:i + 500], N[tv]) > .35, d2, 1.); u = np.exp(-(d2 - d2.min(1, keepdims=True)) / (.008 ** 2)); lw[i:i + 500] = u @ W[tv] / u.sum(1, keepdims=True)
f = F[p['f0']:p['f1']] - p['v0']; M_ = sp.coo_matrix((np.ones(len(f) * 3), (f.ravel(), f[:, [1, 2, 0]].ravel())), (len(y), len(y))).tocsr(); M_ = ((M_ + M_.T) > 0).astype(float); dg = np.asarray(M_.sum(1)).ravel()[:, None]
for _ in range(25): lw = .5 * lw + .5 * (M_ @ lw) / dg
t = np.clip((vf[s] - .80) / .2, 0, 1)[:, None]; t = t * t * (3 - 2 * t); w[s] = lw * (1 - t) + w[s] * t
# these two hang on the shoulder blade: their upper ends stay there when the arm goes up, instead of going with its flesh
for p in P:
    if re_.search('short head of left biceps brachii|left coracobrachialis', p['name'].lower()): s = slice(p['v0'], p['v1']); t = np.clip(1 - vf[s] / .3, 0, 1)[:, None]; t = t * t * (3 - 2 * t); w[s] *= 1 - t; w[s, X('left_shoulder')] += t[:, 0]
k = np.argsort(-w, 1)[:, :4]; v4 = np.take_along_axis(w, k, 1); print('lost by keeping four joints: mean %.4f, 99 %% %.3f, max %.3f' % ((1 - v4.sum(1)).mean(), np.quantile(1 - v4.sum(1), .99), (1 - v4.sum(1)).max())); v4 /= v4.sum(1, keepdims=True)
np.savez_compressed(A + '/out/fields.npz', idx=k.astype(np.uint8), wgt=v4.astype(np.float32), share=share.astype(np.float32)); print('share of bones / muscles', share[bone >= 0].mean().round(2), share[bone < 0].mean().round(2), 's', round(time.time() - t0, 1))
