# last millimetres: where anything is still too near the skin, everything under that spot goes in together, less the deeper it lies, so layers stay in order (used by fit.py)
rg = g('ring').astype(int); body_ = np.flatnonzero(bone != list(names).index('head')); nb8 = lambda m: m[rg].mean(1)
for k in range(8):
    d, q, t, b = SK(Y[body_]); nv = SK.S.F[t][np.arange(len(t)), b.argmax(1)]; need = np.clip(d + .0035, 0, .02); m = np.zeros(len(BASE)); np.maximum.at(m, nv, need); n0 = m.copy()
    for _ in range(5): m = np.maximum(n0, .5 * m + .5 * nb8(m))
    for _ in range(3): m = .5 * m + .5 * nb8(m)
    mv = (m[SK.S.F[t]] * b).sum(1) * np.exp(-np.clip(-d - .0035, 0, None) / .018); Y[body_] -= SK.normal(t, b) * mv[:, None]; Y[V[:, 0] == 0, 0] = 0
