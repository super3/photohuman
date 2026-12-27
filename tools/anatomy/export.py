"""out/small.npz -> out/small.raw + .hdr, plain arrays that pack.mjs can read without numpy. Here the anatomy also gets the places on the skin that its fitting in other bodies hangs on (src/muscles/anatomy.js), and the upper arm bone and the kneecap matrices of their own (numbers 70 to 73, stiff() there)."""
import json, os; from body import *; from draw import normals; from groups import GROUPS
# share of a slider's work on the skin that muscles do as well: [skin moves outwards, skin moves inwards]
GIVE = dict(height=[1, 1], weight=[.30, .55], muscle=[1., 1.], figure=[.75, .55], bust=[0, .1], shoulders=[.9, .9], chest=[.8, .8], waist=[.35, .5], hips=[.40, .6], neckSize=[.8, .9], arms=[.6, .8], legs=[.6, .8]); GIVEMIX = dict(chestMan=.6, chestHeavy=.3, chestStrong=1., chestRound=.3)
LIMB = np.array([[n.startswith(tuple(f'{s}_{q}' for q in part)) for n in FULL] for s in ('left', 'right') for part in (('arm', 'elbow', 'hand'), ('leg', 'knee', 'foot', 'toe'))]).T * .05
def limb(I, W): return np.einsum('nk,nkl->nl', W / W.sum(1, keepdims=True), LIMB[I])
def handles(nh=500):
    """Handles spread evenly over the skin one can touch, those of the right half mirrored; nearest means near and of the same limb (four more numbers, 5 cm between limb and trunk)."""
    e = np.flatnonzero(EXT & (BASE[:, 0] >= -1e-6)); B7 = np.c_[BASE, limb(SI, SW)]; touch = np.zeros(len(BASE), bool); touch[np.unique(ALL[EXT[ALL].all(1)])] = True; e = e[touch[e]]; h = [e[BASE[e, 1].argmax()]]; d = np.full(len(e), 9.)
    for _ in range(nh - 1): d = np.minimum(d, np.linalg.norm(B7[e] - B7[h[-1]], axis=1)); h.append(e[d.argmax()])
    return np.unique(np.r_[h, MIR[h]]), touch
z = np.load(A + '/out/small.npz'); parts = json.load(open(A + '/out/small.json')); b = bytearray(); H = {}
def put(k, x): x = np.ascontiguousarray(x); b.extend(b'\0' * (-len(b) % 4)); H[k] = dict(off=len(b), n=int(x.size), dtype=str(x.dtype)); b.extend(x.tobytes())
w = np.floor(z['wgt'] * 255 + .5).astype(int); w[:, 0] += 255 - w.sum(1); idx = np.where(w > 0, z['idx'], 0); d = z['dir'].astype(float); d /= np.abs(d).sum(1, keepdims=True) + 1e-12; o = np.where(d[:, 2:] < 0, (1 - np.abs(d[:, [1, 0]])) * np.where(d[:, :2] < 0, -1, 1), d[:, :2])
part = {p['name']: slice(p['v'][0], sum(p['v'])) for p in parts if p['kind'] == 'bone'}; own = {70: 'humerus', 72: 'patella'}
for j, n in own.items(): idx[part[n]] = [j, 0, 0, 0]; w[part[n]] = [255, 0, 0, 0]
put('pos', np.floor((z['pos'] - [0, 0, -.2]) / 5e-5 + .5).clip(0, 65535).astype(np.uint16))
put('tri', z['tri'].astype(np.uint32)); put('idx', idx.astype(np.uint8)); put('wgt', w.astype(np.uint8)); put('share', np.floor(z['share'] * 255 + .5).clip(0, 255).astype(np.uint8)); put('v', np.floor(z['v'] * 255 + .5).clip(0, 255).astype(np.uint8)); put('pq', np.floor(z['pq'] / 1e-4 + .5).astype(np.int16)); put('dir', np.floor(o * 127 + .5).clip(-127, 127).astype(np.int8)); put('tint', np.floor(z['tint'] * 255 + .5).clip(0, 255).astype(np.uint8)); put('ao', np.floor(z['ao'] * 255 + .5).clip(0, 255).astype(np.uint8))
def sphere(p, it=60):
    """Best sphere, points far from it left out: the head of the upper arm bone, about which it turns."""
    w = np.ones(len(p))
    for _ in range(it): B = np.c_[2 * p, np.ones(len(p))]; s = np.linalg.lstsq(B * w[:, None], (p ** 2).sum(1) * w, rcond=None)[0]; c = s[:3]; r = np.sqrt(s[3] + c @ c); w = 1 / (1 + ((np.abs(np.linalg.norm(p - c, axis=1) - r)) / .0008) ** 2)
    return c, r
q = z['pos'][part['humerus']].astype(float); q = q[q[:, 1] > q[:, 1].max() - .045]; c, r = sphere(q[q[:, 0] < np.median(q[:, 0])]); print('head of the upper arm bone', c.round(4), 'radius mm', round(r * 1e3, 1)); kn = z['pos'][part['patella']].mean(0) - J0[X('left_knee')]
h, touch = handles(); put('handles', h.astype(np.uint16))
open(A + '/out/small.raw', 'wb').write(b); json.dump(dict(arrays=H, parts=parts, groups=[dict(key=k, name=t) for k, t, *_ in GROUPS], give={k: v for k, v in GIVE.items()}, giveMix=GIVEMIX, joints=FULL + ['left_humerus', 'right_humerus', 'left_patella', 'right_patella'], swap=[FULL.index(n.replace('left_', '§').replace('right_', 'left_').replace('§', 'right_')) for n in FULL] + [71, 70, 73, 72], stiff=dict(head=c.round(5).tolist(), radius=round(float(r), 5), patella=[.5, .0044], knee=(kn / np.linalg.norm(kn)).round(4).tolist()), touch=__import__('base64').b64encode(np.packbits(touch, bitorder='little').tobytes()).decode()), open(A + '/out/small.hdr', 'w')); print('handles', len(h), 'bytes', len(b))
