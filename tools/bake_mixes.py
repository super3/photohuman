"""What a face does when several controls act together, beyond the plain sum of their shapes: makes assets/mixes.json and assets/mixes.bin from the recipes in tools/mixes.json (used by src/core/flesh.js).
The sum of a smile and an open jaw, for example, is no laugh: the upper lip becomes a straight line and hard folds stand beside the mouth. Google's GNM comes with a sampler of whole expressions that was
trained on scans of real faces. For each recipe this script draws samples of the fitting classes, takes them as a normal distribution and asks for the most likely face among them that has chin, corners of
the mouth and other named points where our sum puts them. The difference between that face and the sum, round the mouth only, is the mix. Teeth, tongue and lids never move.
  python3 tools/bake_mixes.py [--out FOLDER] [--recipes FILE] [--check]        --check also measures how far the faces are from what the sampler finds likely, without and with the mixes
Needs numpy, models/gnm/gnm_head.npz and a checkout of GNM's code for the sampler (tools/README.md). The same files come out every time.
A recipe:
  set       the controls (a name without a side stands for all its sides), as they arrive after Face.finish() of src/acting/face.js
  from      classes of the sampler
  hold      points that stay where the sum has them: how exactly, in mm across, up and forwards, 0 = free. 'corner' and 'wing' stand for both sides. 'gap': how exactly the lips stay as far apart as they are,
            whatever their height. What is not held gets lost: a frown needs its upper lip held, or it turns flat
  of        when it comes in: [control, from, full, until] each, multiplied; between two numbers with soft flanks, until 9 = stays
  strength  (1) less for shapes that look overdone on thin lips. In any case a mix is weakened when the wish is more than 2.5 standard deviations from the samples
  spare     mm below the nose over which it comes in; nothing of it touches the nose. For mixes that would iron out a wrinkled nose
  twin      [name, control, control of the other side] for what moves to one side: the shape is learned for the person's left and used in the mirror for their right"""
import os, sys, json, argparse, numpy as np
from gnmio import HERE, M, head
SRC = os.environ.get('HE_GNM_SRC') or f'{M}/GNM'
CLASSES = 'SURPRISE DISGUST SUCK COMPRESS_FACE STRETCH_FACE HAPPY SQUINT PLATYSMA BLOW FUNNELER SMILE_WIDE CORNERS_DOWN PUCKER WINK_LEFT WINK_RIGHT MOUTH_LEFT MOUTH_RIGHT LIPS_ROLL_IN SNARL TONGUE_CENTER'.split()     # in the order of the network's input
POINTS = dict(corner_r=48, corner_l=54, chin=8, top=51, bottom=57, upper=62, lower=66, wing_r=31, wing_l=35, tip=33)     # of the 68 landmarks. top and bottom: outer edges of the lips, upper and lower: inner ones
GAP = [(61, 67), (62, 66), (63, 65)]     # inner edges that face each other
NEAR, FAR = .012, .067      # metres from the lips: up to here a mix acts in full, from there on not at all
SCALE = 1e-5                # metres per unit in the file
soft = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
class Face:
    """The parts of assets/human.* that matter here, for the vertices that move with expressions."""
    def __init__(s, folder):
        s.meta = m = json.load(open(f'{folder}/human.json')); raw = np.fromfile(f'{folder}/human.bin', np.uint8)
        def get(k): a = m['arrays'][k]; d = np.dtype(a['dtype']); x = raw[a['off']:a['off'] + int(np.prod(a['shape'])) * d.itemsize].view(d).reshape(a['shape']); return x.astype(float) * a['scale'] if 'scale' in a else x
        s.n = n = m['nMove']; s.names = m['expressions']; s.V = get('base')[:n].astype(float); s.region = get('region')[:n].astype(int); s.off, s.idx, s.delta = get('exprOff').astype(int), get('exprIdx').astype(int), get('exprDelta')
        q = get('mirror')[:n].astype(int); s.mirror = np.where(q < n, q, np.arange(n)); lm = get('lmIdx')[:, 0].astype(int); s.at = {k: lm[i] for k, i in POINTS.items()}; s.gap = [(lm[a], lm[b]) for a, b in GAP]
        h = get('headToGeo').astype(int); back = np.full(m['nGeo'], -1); back[h] = np.arange(len(h)); ok = back[:n] >= 0; B = head()['expression_basis']; s.basis = np.zeros((len(B), n, 3), np.float32); s.basis[:, ok] = B[:, back[:n][ok]]
        away = lambda k: np.array([np.linalg.norm(s.V[s.region[:, k] > 127] - p, axis=1).min() for p in s.V]); s.lips, s.nose = away(0), away(6)       # metres from the lips and from the nose
        s.still = (s.region[:, 3:6] > [60, 10, 10]).any(1) | (s.V[:, 2] < .03); g = get('rGeo').astype(int)       # eye sockets, teeth, gums and the back of the mouth
        for part in ('tongue', 'teeth', 'eyeInL', 'eyeInR'): v = np.unique(g[get('idx_' + part)]); s.still[v[v < n]] = True
    def controls(s, w):
        """Names, with or without a side -> all 68 weights."""
        o = np.zeros(68)
        for name, v in w.items():
            hit = [name] if name in s.names else [q for q in s.names if q in [name + e for e in ('_l', '_r', '_lt', '_rt', '_lb', '_rb')]]; assert hit, f'no control {name}'
            for q in hit: o[s.names.index(q)] += v
        return o
    def sum(s, w):
        """The plain sum of the shapes, as the app makes it."""
        o = np.zeros((s.n, 3))
        for k in np.flatnonzero(w): a, b = s.off[k], s.off[k + 1]; o[s.idx[a:b]] += s.delta[a:b] * w[k]
        return o
_seen = {}
def samples(kind, n, seed):
    """n expressions of one class from GNM's sampler, as weights of its own directions."""
    if (kind, n, seed) not in _seen:
        d = np.load(f'{SRC}/gnm/shape/data/semantic_sampler/expression_decoder_model.npz'); k = CLASSES.index(kind); x = np.concatenate([np.random.default_rng([seed, k]).normal(size=(n, 64)), np.tile(np.eye(20)[k], (n, 1))], 1)
        for i in range(5):
            x = x @ d[f'kernel_{i}'] + d[f'bias_{i}']
            if 'linear' not in str(d['activations'][i]): x = np.maximum(x, 0)
        _seen[kind, n, seed] = x
    return _seen[kind, n, seed]
def likely(f, y, kinds, hold, n=600, seed=1):
    """The most likely face of these classes that has the points of `hold` where y has them, and how far that wish is from the samples in standard deviations."""
    Z = np.concatenate([samples(k, n, seed) for k in kinds]); mu = Z.mean(0); Z = (Z - mu) / np.sqrt(len(Z) - 1); rows, want, tol = [], [], []
    def ask(row, now, t): rows.append(row); want.append(now - mu @ row); tol.append(t * 1e-3)
    for p, t in hold.items():
        if p == 'gap': [ask(f.basis[:, a, 1] - f.basis[:, b, 1], y[a, 1] - y[b, 1], t) for a, b in f.gap]
        else: [ask(f.basis[:, f.at[p + e], k], y[f.at[p + e], k], v) for e in ('', '_l', '_r') if p + e in f.at for k, v in enumerate(t) if v]
    G = Z @ np.array(rows).T; q = np.array(want); s = np.linalg.solve(G.T @ G + np.diag(np.square(tol)), q); return np.tensordot(mu + (G @ s) @ Z, f.basis, 1), float(np.sqrt(q @ s))
def learn(f, r):
    y = f.sum(f.controls(r['set'])); x, sigma = likely(f, y, r['from'], r['hold']); d = x - y; k = min(1, 2.5 / sigma) * r.get('strength', 1)
    if 'twin' in r: d[:, 0] *= soft(f.V[:, 0] / .012)       # the other half gets the mirror image: in the middle both have to agree
    else: d = np.where((f.mirror == np.arange(f.n))[:, None] & (np.abs(f.V[:, :1]) > .001), d, (d + d[f.mirror] * [-1, 1, 1]) / 2)
    d *= (k * soft((FAR - f.lips) / (FAR - NEAR)) * ~f.still)[:, None]
    if 'spare' in r: d *= soft((f.nose * 1e3 - 2) / r['spare'])[:, None]
    skin = f.region[:, 2] <= 127; print(f"{r['name']:<14} {sigma:4.1f} sigma, strength {k:.2f}, largest change {np.linalg.norm(d[skin], axis=1).max() * 1e3:4.1f} mm, inside the mouth {np.linalg.norm(d[~skin], axis=1).max() * 1e3:4.1f} mm"); return d
def entries(R, D):
    """What the app reads: a twin counts twice."""
    for r, d in zip(R, D):
        yield {'name': r['name'], 'of': r['of'], 'sided': True}, d
        if 'twin' in r: name, a, b = r['twin']; yield {'name': name, 'of': [[b if c == a else c, *h] for c, *h in r['of']], 'sided': True}, d
def mixed(f, E, w):
    """What the mixes add for these 68 weights, as src/core/flesh.js does it."""
    def hat(v, a, b, c): return 0 if v <= a or v >= c else soft((v - a) / (b - a)) if v < b else 1 if c > 8 else soft((c - v) / (c - b))
    def value(c, side): return w[f.names.index(c)] if c in f.names else np.mean([w[f.names.index(c + side + e)] for e in ('', 't', 'b') if c + side + e in f.names])
    k = np.array([[np.prod([hat(value(c, s), *h) for c, *h in m['of']]) for s in ('_l', '_r')] for m, _ in E], float); k /= np.maximum(1, k.sum(0)); t = soft(f.V[:, :1] / .024 + .5); o = np.zeros((f.n, 3))
    for (l, r), (_, d) in zip(k, E): o += (r + (l - r) * t) * np.where(t < .5, d[f.mirror] * [-1, 1, 1], d)
    return o
def check(f, R, E):
    """rms distance in mm between our faces and the likely ones that have the same chin and corners of the mouth: on all skin within 18 mm of the lips, and only where the mix may act (10 mm from a nose that it spares; the side the mouth moves to)."""
    near = ((f.region[:, [0, 7]] > 127).any(1)) & (f.lips < .018); rms = lambda d, m: np.sqrt((d[m] ** 2).sum(1).mean()) * 1e3; print(f"\n{'':<26}round the mouth      where it acts\n{'':<26}  sum  mixed          sum  mixed")
    for r in R:
        for part in (1, .5):
            w = f.controls({c: v * (1 if c == 'jaw_drop' else part) for c, v in r['set'].items()}); y = f.sum(w); x, _ = likely(f, y, r['from'], {'corner': [1.5, 1.5, 0], 'chin': [0, 1, 0]}, 300, 5); z = y + mixed(f, E, w); on = near & (f.nose > (.01 if 'spare' in r else 0)) & (f.V[:, 0] > (.008 if 'twin' in r else -1))
            a = [rms(x - q, m) for m in (near, on) for q in (y, z)]; print(f"{r['name'] + (', half' if part < 1 else ''):<26}{a[0]:5.1f} {a[1]:6.1f}        {a[2]:5.1f} {a[3]:6.1f}   {'halved' if a[3] <= a[2] / 2 else ''}")
if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--out', default=f'{HERE}/../assets'); p.add_argument('--recipes', default=f'{HERE}/mixes.json'); p.add_argument('--check', action='store_true'); o = p.parse_args()
    f = Face(f'{HERE}/../assets'); R = json.load(open(o.recipes)); E = list(entries(R, [learn(f, r) for r in R])); I = np.arange(f.n)
    far = np.max([np.linalg.norm(d, axis=1) for _, d in E], axis=0); use = np.flatnonzero((np.maximum(far, far[f.mirror]) > 5e-5) & ((f.mirror == I) | (f.V[:, 0] > f.V[f.mirror, 0])))       # the person's left half and the middle; the other half is its mirror image
    with open(f'{o.out}/mixes.bin', 'wb') as b: b.write(use.astype('<u2').tobytes()); [b.write(np.round(np.clip(d[use] / SCALE, -32767, 32767)).astype('<i2').tobytes()) for _, d in E]
    json.dump({'nMove': f.n, 'entries': len(f.idx), 'points': len(use), 'scale': SCALE, 'list': [m for m, _ in E]}, open(f'{o.out}/mixes.json', 'w'), separators=(',', ':'))
    print(f'{len(E)} shapes, {len(use)} points, {sum(os.path.getsize(f"{o.out}/mixes.{e}") for e in ("json", "bin")) / 1024:.0f} KB')
    if o.check: check(f, R, E)
