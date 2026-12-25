"""Packs the pronunciation dictionaries of misaki (hexgrad, Apache 2.0) into assets/voice/words_{us,gb}.txt and trains the small
   letter-to-sound network that guesses words the dictionaries do not have.   python3 tools/bake_voice.py <folder with us_gold.json ...> [us|gb]
   words_*.txt: lines "word<TAB>sounds" (alternatives by word class as TAG=sounds separated by |), silver words after a line with "~".
   guess_*.bin: header JSON (length in the first 4 bytes) + int8 weights: letters window + last outputs -> embedding -> one hidden layer -> sound group."""
import sys, os, json, re, numpy as np
SRC = sys.argv[1]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'voice'); os.makedirs(OUT, exist_ok=True)
WIN, PREV, EL, EP, HID = 6, 3, 14, 12, 320
def pack(r):
    g, s = (json.load(open(f'{SRC}/{r}_{q}.json')) for q in ('gold', 'silver'))
    enc = lambda v: v if isinstance(v, str) else '|'.join(f'{k}={x or ""}' for k, x in v.items())
    s = {k: v for k, v in s.items() if k not in g}
    t = '\n'.join(f'{k}\t{enc(v)}' for k, v in sorted(g.items())) + '\n~\n' + '\n'.join(f'{k}\t{enc(v)}' for k, v in sorted(s.items()))
    b = t.encode(); open(f'{OUT}/words_{r}.txt', 'wb').write(b); print(r, 'words', len(g) + len(s), 'bytes', len(b)); return g, s
def align(words, V):
    """Splits each pronunciation over the letters of its word (0 to 3 sounds per letter) by expectation-maximisation with hard counts."""
    from collections import Counter
    C = {}; tot = Counter()
    def cost(l, c): return -np.log((C.get((l, c), 0) + .01) / (tot[l] + 5)) if tot else (1.2 * abs(len(c) - 1) + (0 if c and (c[0] in V) == (l in 'aeiouy') else 1.5) + (0 if c else .6))
    for it in range(6):
        N = Counter(); T = Counter(); out = []; memo = {}
        for w, p in (words if it == 5 else words[:25000]):
            n, m = len(w), len(p); D = {(0, 0): 0.}; B = {}
            for i in range(n):
                for j in range(max(0, m - 3 * (n - i)), min(m, 3 * i) + 1):
                    d = D.get((i, j))
                    if d is None: continue
                    for k in range(0, min(3, m - j) + 1):
                        c = ''.join(p[j:j + k]); key = (w[i], c); q = memo.get(key)
                        if q is None: q = memo[key] = cost(w[i], c) + .0 * k
                        if d + q < D.get((i + 1, j + k), 1e9): D[i + 1, j + k] = d + q; B[i + 1, j + k] = k
            if (n, m) not in D: continue
            j = m; a = []
            for i in range(n, 0, -1): k = B[i, j]; a.append(''.join(p[j - k:j])); j -= k
            a.reverse(); out.append((w, a))
            for l, c in zip(w, a): N[l, c] += 1; T[l] += 1
        C, tot = N, T
    return out, C
def train(r, g, s):
    V = 'AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻᵊ'; W = {}
    for d in (s, g):
        for k, v in d.items():
            v = v if isinstance(v, str) else v['DEFAULT']; k = k.lower() if k[1:] == k[1:].lower() else ''
            if re.fullmatch("[a-z']{3,18}", k) and v and "'" not in k: W[k] = v
    rng = np.random.default_rng(3); ks = sorted(W); rng.shuffle(ks); sym = lambda p: re.findall('[ˈˌ]?.ː?', p); words = [(k, sym(W[k])) for k in ks]
    al, C = align(words, V + 'ˈˌ'); from collections import Counter
    cnt = Counter(c for _, a in al for c in a); classes = [c for c, n in cnt.most_common() if n >= 12]; ci = {c: i for i, c in enumerate(classes)}; al = [(w, a) for w, a in al if all(c in ci for c in a)]; nc = len(classes); print('aligned', len(al), 'classes', nc)
    test, tr = al[:3000], al[3000:]; L = lambda ch: ord(ch) - 96
    def feats(data):
        X, P, Y = [], [], []
        for w, a in data:
            z = [0] * WIN + [L(c) for c in w] + [0] * WIN; q = [nc] * PREV
            for i, c in enumerate(a): X.append(z[i:i + 2 * WIN + 1]); P.append(q[-PREV:]); q.append(ci[c]); Y.append(ci[c])
        return np.array(X, np.int32), np.array(P, np.int32), np.array(Y, np.int32)
    X, P, Y = feats(tr); print('samples', len(Y)); nin = (2 * WIN + 1) * EL + PREV * EP
    prm = dict(E=rng.normal(0, .3, (28, EL)), Q=rng.normal(0, .3, (nc + 1, EP)), A=rng.normal(0, 1 / np.sqrt(nin), (nin, HID)), a=np.zeros(HID), B=rng.normal(0, 1 / np.sqrt(HID), (HID, nc)), b=np.zeros(nc)); prm = {k: v.astype(np.float32) for k, v in prm.items()}
    M = {k: np.zeros_like(v) for k, v in prm.items()}; S = {k: np.zeros_like(v) for k, v in prm.items()}; st = 0; EPO = 9; BS = 1024; total = EPO * (len(Y) // BS)
    def fwd(x, p, prm): h0 = np.concatenate([prm['E'][x].reshape(len(x), -1), prm['Q'][p].reshape(len(p), -1)], 1); h = np.maximum(0, h0 @ prm['A'] + prm['a']); return h0, h, h @ prm['B'] + prm['b']
    for ep in range(EPO):
        o = rng.permutation(len(Y)); tl = 0
        for k in range(0, len(o) - BS, BS):
            i = o[k:k + BS]; x, p, y = X[i], P[i], Y[i]; h0, h, z = fwd(x, p, prm); z -= z.max(1, keepdims=True); e = np.exp(z); e /= e.sum(1, keepdims=True); tl -= np.log(e[np.arange(BS), y] + 1e-9).mean(); e[np.arange(BS), y] -= 1; e /= BS
            G = dict(B=h.T @ e, b=e.sum(0)); dh = (e @ prm['B'].T) * (h > 0); G['A'] = h0.T @ dh; G['a'] = dh.sum(0); d0 = dh @ prm['A'].T; ne = (2 * WIN + 1) * EL
            GE = np.zeros_like(prm['E']); np.add.at(GE, x.ravel(), d0[:, :ne].reshape(-1, EL)); GQ = np.zeros_like(prm['Q']); np.add.at(GQ, p.ravel(), d0[:, ne:].reshape(-1, EP)); G['E'] = GE; G['Q'] = GQ
            st += 1; lr = 3e-3 * .5 * (1 + np.cos(np.pi * st / total)) + 2e-5
            for n in prm: M[n] += .1 * (G[n] - M[n]); S[n] += .001 * (G[n] ** 2 - S[n]); prm[n] -= (lr * M[n] / (1 - .9 ** st) / (np.sqrt(S[n] / (1 - .999 ** st)) + 1e-8)).astype(np.float32)
        print('epoch', ep, 'loss', round(tl / (len(o) // BS), 4), flush=True)
    q = {}; sc = {}
    for n, v in prm.items(): sc[n] = float(np.abs(v).max() / 127); q[n] = np.round(v / sc[n]).astype(np.int8)
    pq = {n: q[n].astype(np.float32) * sc[n] for n in q}; ok = oks = 0; bare = lambda s: s.replace('ˈ', '').replace('ˌ', '')
    for w, a in test:
        z = [0] * WIN + [L(c) for c in w] + [0] * WIN; h = [nc] * PREV; o = ''
        for i in range(len(w)): c = int(fwd(np.array([z[i:i + 2 * WIN + 1]]), np.array([h[-PREV:]]), pq)[2].argmax()); h.append(c); o += classes[c]
        ok += o == ''.join(a); oks += bare(o) == bare(''.join(a))
    print('held-out words right', ok / len(test), 'ignoring stress', oks / len(test))
    H = dict(win=WIN, prev=PREV, el=EL, ep=EP, hid=HID, classes=classes, arrays={n: dict(shape=list(q[n].shape), scale=sc[n]) for n in q}); hb = json.dumps(H, ensure_ascii=False).encode(); hb += b' ' * (-len(hb) % 4)
    open(f'{OUT}/guess_{r}.bin', 'wb').write(np.uint32(len(hb)).tobytes() + hb + b''.join(q[n].tobytes() for n in q)); print('bytes', os.path.getsize(f'{OUT}/guess_{r}.bin'))
for r in (sys.argv[2:] or ['us', 'gb']): train(r, *pack(r))
