# armpit (used after last.py by fit.py and relast.py): in the standing body the skin of the hanging arm runs into that of the trunk, so "inside the body" is not enough. What belongs to the trunk has to lie inside the skin of the trunk alone, what belongs to the upper arm inside the skin of the arm alone, or it would show in the gap as soon as the arm is lifted
W_ = np.zeros((len(BASE), len(FULL))); np.add.at(W_, (np.arange(len(BASE))[:, None], SI), SW); W_ /= W_.sum(1, keepdims=True); aw = W_[:, [i for i, n in enumerate(FULL) if n.startswith(('left_arm', 'left_elbow', 'left_hand'))]].sum(1); re_ = __import__('re'); FA = F0[(BASE[F0, 0] > -.03).all(1)] if 'F0' in globals() else ALL[EXT[ALL].all(1) & (BASE[ALL, 0] > -.03).all(1)]
lo = (BASE[:, 1] > 1.) & (BASE[:, 1] < 1.45) & (BASE[:, 0] > .05); print('skin between arm and trunk begins at height', BASE[lo & (aw > .35) & (aw < .65), 1].min().round(3))
LEV = (1.255, 1.300); st = lambda y: (lambda t: 1 - t * t * (3 - 2 * t))(np.clip((y - LEV[0]) / (LEV[1] - LEV[0]), 0, 1))
for who, fa, pat in (('trunk', FA[(aw[FA] < .5).all(1)], r'oblique|serratus|latissimus|intercostal'), ('arm', FA[(aw[FA] >= .5).all(1)], r'biceps brachii|triceps brachii|coracobrachialis|brachialis')):
    S1 = Surface(BASE, fa); ids = np.concatenate([np.arange(p['v0'], p['v1']) for p in P if p['layer'] != 'skeleton' and re_.search(pat, p['name'].lower())]); ids = ids[(Y[ids, 1] < LEV[1]) & (Y[ids, 1] > 1.0)]
    for k in range(8):
        d, q, t, b = S1(Y[ids]); nv = S1.F[t][np.arange(len(t)), b.argmax(1)]; need = np.clip(d + .0035, 0, .02); m = np.zeros(len(BASE)); np.maximum.at(m, nv, need); n0 = m.copy()
        if k == 0: d0_ = d
        for _ in range(5): m = np.maximum(n0, .5 * m + .5 * nb8(m))
        for _ in range(3): m = .5 * m + .5 * nb8(m)
        mv = (m[S1.F[t]] * b).sum(1) * np.exp(-np.clip(-d - .0035, 0, None) / .018) * st(Y[ids, 1]); Y[ids] -= S1.normal(t, b) * mv[:, None]
    d1 = S1(Y[ids])[0]; lw_ = Y[ids, 1] < LEV[0]; print(who, 'muscles outside their own skin below the armpit: before %d, worst mm %.1f, after %d of %d, worst %.1f' % ((d0_[lw_] > 0).sum(), d0_[lw_].max() * 1e3, (d1[lw_] > 0).sum(), lw_.sum(), d1[lw_].max() * 1e3))
# the lower tip of the trapezius lies on the latissimus: keep at least 2 mm between their outer faces (they meet within half a millimetre in the source, and fewer triangles would let one through the other)
N_ = normals(Y, F); tf = np.concatenate([F[p['f0']:p['f1']] for p in P if re_.search('ascending part of left trap|transverse part of left trap', p['name'].lower()) and 'descending' not in p['name'].lower()]); tf = tf[(N_[tf, 2] < -.3).all(1)]; S2 = Surface(Y, tf); ids = np.concatenate([np.arange(p['v0'], p['v1']) for p in P if re_.search('latissimus|thoracolumbar', p['name'].lower())])
for k in range(3):
    d, q, t, b = S2(Y[ids]); e = np.linalg.norm(q - Y[ids], axis=1); n_ = S2.normal(t, b); side = np.linalg.norm((Y[ids] - q) - ((Y[ids] - q) * n_).sum(1)[:, None] * n_, axis=1); mv = np.clip(d + .002, 0, .006) * np.clip(1 - side / .004, 0, 1) * (e < .008)
    if k == 0: print('latissimus less than 2 mm under the trapezius', (mv > 0).sum(), 'of', len(ids), 'most mm %.1f' % (mv.max() * 1e3))
    Y[ids] -= n_ * mv[:, None]
