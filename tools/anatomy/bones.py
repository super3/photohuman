"""Step 1: places the bones of the source in our base body. One stretch-similarity per segment, found by least squares from
   - places of our joints (weights per joint: some of them do not lie where the anatomical centre lies, e.g. the shoulder),
   - neighbouring segments meeting at their joint,
   - depth under our skin at places where bone lies right under it (shin, kneecap, malleoli, elbow, collarbone, breastbone, spine...).
   Left half and middle only; the right half is the mirror image. Result: out/bones.npz (per segment: 3x3 matrix and translation, source -> base body)."""
import os
from body import *; from sjoints import joints, load; from geo import *
from scipy.optimize import least_squares
V, F, C, P = load(); J = joints(); B = lambda n: V[(lambda q: slice(q['v0'], q['v1']))(next(p for p in P if p['name'] == n))]
SK = skin_of(BASE)
# segment: (axis from, axis to) in the source, for the direction of its stretch
SEG = {'pelvis': ('left_leg', 'L4'), 'lumbar': ('L5', 'L1'), 'thorax': ('T12', 'T1'), 'neck': ('C7', 'C1'), 'head': ('C1', 'C1'), 'clavicle': ('sc', 'ac'), 'scapula': ('ac', 'left_arm'), 'humerus': ('left_arm', 'left_elbow'), 'ulna': ('left_elbow', 'left_hand'), 'radius': ('left_elbow', 'left_hand'), 'hand': ('left_hand', 'left_hand_middle_1'),
       'femur': ('left_leg', 'left_knee'), 'tibia': ('left_knee', 'left_foot'), 'foot': ('left_foot', 'left_toe_base'), 'toes': ('left_toe_base', 'left_toe_tip')}
MID = ('pelvis', 'lumbar', 'thorax', 'neck', 'head'); NAMES = list(SEG)
for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
    for i in (1, 2, 3): SEG[f'{f}_{i}'] = (f'left_hand_{f}_{i}', f'left_hand_{f}_{i + 1}' if i < 3 else f'left_hand_{f}_tip')
J['skull'] = B('Occipital bone').mean(0) * [0, 1, 1]; J['skull_top'] = J['skull'] + [0, .1, 0]; SEG['head'] = ('C1', 'skull_top')
axis = {n: (lambda d: d / np.linalg.norm(d))((J[b] - J[a]) * ([0, 1, 1] if n in MID else [1, 1, 1])) for n, (a, b) in SEG.items()}; org = {n: J[a] * ([0, 1, 1] if n in MID else [1, 1, 1]) for n, (a, b) in SEG.items()}
S0 = 1.708 / 1.722
def affine(n, x):
    """x: [log width, log length, turn (3), place (3)]; middle segments: [width x, height, depth, turn about x, y, z]"""
    if n in MID: return Ro.from_rotvec([x[3], 0, 0]).as_matrix() @ np.diag(np.exp(x[:3])) * S0, org[n] + [0, x[4], x[5]]
    d = axis[n]; return Ro.from_rotvec(x[2:5]).as_matrix() @ (np.eye(3) * np.exp(x[0]) + np.outer(d, d) * (np.exp(x[1]) - np.exp(x[0]))) * S0, org[n] + x[5:8]
at = lambda n, x, p: (p - org[n]) @ affine(n, x)[0].T + affine(n, x)[1]
MAIN = [n for n in SEG if '_' not in n]; size = {n: 6 if n in MID else 8 for n in MAIN}; o = 0; ofs = {}
for n in MAIN: ofs[n] = o; o += size[n]
# ---------- how deep bone lies under the skin (metres; assumed values for a slim adult) ----------
ex = lambda p, d, k=3: p[np.argsort(-(p @ np.array(d, float)))[:k]].mean(0)
band = lambda p, a, b, ax=1: p[(p[:, ax] > a) & (p[:, ax] < b)]
L = []
def lm(seg, p, depth, w=1.): L.append((seg, p, depth, w))
ti, fi, pa, fe, hu, ul, ra, cl, sca = [B('Left ' + n) for n in ('tibia', 'fibula', 'patella', 'femur', 'humerus', 'ulna', 'radius', 'clavicle', 'scapula')]
for y in np.linspace(.12, .40, 8): q = band(ti, y - .012, y + .012); lm('tibia', ex(q, [-.55, 0, .84]), .005); lm('tibia', ex(q, [.1, 0, 1]), .005)
lm('tibia', ex(ti[ti[:, 1] < .1], [-1, 0, 0]), .005, 2); lm('tibia', ex(fi[fi[:, 1] < .1], [1, 0, 0]), .005, 2); lm('tibia', ex(pa, [0, 0, 1], 8), .007, 2); lm('tibia', ex(fi[fi[:, 1] > .38], [1, 0, 0]), .012)
k = band(fe, .44, .52); lm('femur', ex(k, [-1, 0, 0]), .010, 1.5); lm('femur', ex(k, [1, 0, 0]), .010, 1.5); lm('femur', ex(fe[fe[:, 1] > .8], [1, 0, 0]), .028, .7)
ca = B('Left calcaneus'); lm('foot', ex(ca, [0, 0, -1]), .008, 2); lm('foot', ex(ca, [0, -1, 0]), .012, 2)
for n in ('first', 'fifth'): q = B(f'Left {n} metatarsal bone'); h = q[q[:, 2] > q[:, 2].max() - .015]; lm('foot', ex(h, [0, -1, 0]), .009, 2); lm('foot', ex(h, [-1 if n == 'first' else 1, 0, 0]), .006, 2)
q = B('Left second metatarsal bone'); lm('foot', ex(q[q[:, 2] > q[:, 2].max() - .015], [0, 1, 0]), .008); nv = B('Navicular bone of left foot'); lm('foot', ex(nv, [0, 1, .3]), .009)
q = B('Distal phalanx of left big toe'); lm('toes', ex(q, [0, 0, 1]), .006, 2); lm('toes', ex(q, [0, -1, 0]), .007, 2)
h = hu[hu[:, 1] < 1.16]; lm('humerus', ex(h, [-1, 0, 0]), .006, 2); lm('humerus', ex(h, [1, 0, 0]), .008, 2); lm('ulna', ex(ul[ul[:, 1] > 1.09], [0, .3, -1]), .006, 2); lm('humerus', ex(hu[hu[:, 1] > 1.34], [1, .2, 0]), .020, 1)
for t in (.25, .5, .75): c = 1.09 - t * .19; q = band(ul, c - .012, c + .012); lm('ulna', ex(q, [0, 0, -1]), .006, .7)
for t in (.1, .3, .5, .7, .9): c = cl[:, 0].min() + t * np.ptp(cl[:, 0]); q = band(cl, c - .008, c + .008, 0); lm('clavicle', ex(q, [0, .6, .8]), .007, 1.5)
ac = sca[sca[:, 0] > sca[:, 0].max() - .02]; lm('scapula', ex(ac, [.5, 1, 0]), .007, 2); lm('scapula', ex(sca[sca[:, 0] < sca[:, 0].min() + .02], [0, 0, -1]), .016); lm('scapula', ex(sca[sca[:, 1] < sca[:, 1].min() + .02], [0, 0, -1]), .015)
for t in (.3, .5, .7): c = sca[:, 0].min() + t * np.ptp(sca[:, 0]); q = band(sca[sca[:, 1] > 1.35], c - .008, c + .008, 0); lm('scapula', ex(q, [0, .3, -1]), .010)
bs, mn = B('Body of sternum'), B('Manubrium')
for y in (1.26, 1.29, 1.32): q = band(bs, y - .012, y + .012); lm('thorax', ex(q, [0, 0, 1]) * [0, 1, 1], .009, 1)
lm('thorax', ex(mn, [0, .3, 1]) * [0, 1, 1], .008, 1.5)
TN = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth']
for n in TN: lm('thorax', ex(B(f'{n} thoracic vertebra'), [0, -.2, -1]) * [0, 1, 1], .008, .7)
for n in TN[:5]: lm('lumbar', ex(B(f'{n} lumbar vertebra'), [0, 0, -1]) * [0, 1, 1], .010, 1)
lm('neck', ex(B('Seventh cervical vertebra'), [0, 0, -1]) * [0, 1, 1], .008, 1); lm('pelvis', ex(B('Sacrum')[B('Sacrum')[:, 1] > .93], [0, 0, -1]) * [0, 1, 1], .012, 1)
for n in ('Left seventh rib', 'Left eighth rib', 'Left ninth rib', 'Left tenth rib'): lm('thorax', ex(B(n), [1, 0, 0]), .014, .8)
hb = B('Left hip bone'); lm('pelvis', ex(hb[hb[:, 1] > .98], [1, .3, 0]), .018, 1); lm('pelvis', ex(hb[(hb[:, 1] > .94) & (hb[:, 0] > .09)], [0, 0, 1]), .014, 1); lm('pelvis', ex(hb[hb[:, 0] < .02], [0, 0, 1]), .040, .5); lm('pelvis', ex(hb[hb[:, 1] < .9], [0, -1, 0]), .035, .3)
pr, fr, oc = B('Left parietal bone'), B('Frontal bone'), B('Occipital bone'); lm('head', ex(pr, [0, 1, 0]) * [0, 1, 1], .007, 3); lm('head', ex(pr, [1, 0, 0]), .009, 2); lm('head', ex(fr, [0, .2, 1]) * [0, 1, 1], .006, 3); lm('head', ex(oc, [0, .1, -1]) * [0, 1, 1], .009, 3); lm('head', ex(B('Mandible'), [0, -.5, 1]) * [0, 1, 1], .012, 2); lm('head', ex(B('Left zygomatic bone'), [1, 0, .3]), .010)
st = ul[ul[:, 1] < .92]; lm('ulna', None, 0, 0) if False else None
LS, LP, LD, LW = [l[0] for l in L], np.array([l[1] for l in L]), np.array([l[2] for l in L]), np.array([l[3] for l in L]); idx = {n: np.array([i for i, s in enumerate(LS) if s == n], int) for n in MAIN}
# ---------- joints: (segment, source joint, our joint, weight) ----------
T = lambda n: J0[X(n)]
JP = [('pelvis', 'left_leg', T('left_leg'), .6), ('femur', 'left_leg', T('left_leg'), .6), ('femur', 'left_knee', T('left_knee'), 1), ('tibia', 'left_knee', T('left_knee'), 1), ('tibia', 'left_foot', T('left_foot'), .6), ('foot', 'left_foot', T('left_foot'), .6), ('foot', 'left_toe_base', T('left_toe_base'), .5), ('toes', 'left_toe_base', T('left_toe_base'), .5),
      ('humerus', 'left_arm', T('left_arm'), .15), ('humerus', 'left_elbow', T('left_elbow'), 1), ('ulna', 'left_elbow', T('left_elbow'), 1), ('hand', 'left_hand', T('left_hand'), .8), ('hand', 'left_hand_index_1', T('left_hand_index_1'), 1), ('hand', 'left_hand_middle_1', T('left_hand_middle_1'), 1), ('hand', 'left_hand_ring_1', T('left_hand_ring_1'), 1), ('hand', 'left_hand_pinky_1', T('left_hand_pinky_1'), 1), ('hand', 'left_hand_thumb_1', T('left_hand_thumb_1'), .4),
      ('head', 'C1', T('head'), .1), ('neck', 'C7', T('neck'), .02)]
MEET = [('femur', 'pelvis', 'left_leg', 3), ('femur', 'tibia', 'left_knee', 2), ('tibia', 'foot', 'left_foot', 3), ('foot', 'toes', 'left_toe_base', 3), ('pelvis', 'lumbar', 'L5', 2), ('lumbar', 'thorax', 'T12', 3), ('thorax', 'neck', 'C7', 3), ('neck', 'head', 'C1', 3), ('clavicle', 'scapula', 'ac', 3), ('thorax', 'clavicle', 'sc', 3), ('scapula', 'humerus', 'left_arm', 3), ('humerus', 'ulna', 'left_elbow', 3), ('humerus', 'radius', 'rh', 3), ('hand', 'radius', 'rs', 3), ('hand', 'ulna', 'us', 1.5), ('thorax', 'scapula', 'sm', 1.)]
J['rh'] = ra[ra[:, 1] > ra[:, 1].max() - .008].mean(0); J['rs'] = ra[ra[:, 1] < ra[:, 1].min() + .008].mean(0); J['us'] = ul[ul[:, 1] < ul[:, 1].min() + .008].mean(0); J['sm'] = sca.mean(0)
for k, a in (('hx', [.02, 0, 0]), ('hz', [0, 0, .02])): J['rs' + k] = J['rs'] + a; MEET.append(('hand', 'radius', 'rs' + k, 1.5))
for k, a in (('kx', [.03, 0, 0]), ('kz', [0, 0, .03])): J['kn' + k] = J['left_knee'] + a; MEET.append(('femur', 'tibia', 'kn' + k, 1))
for k, a in (('ex', [.03, 0, 0]),): J['el' + k] = J['left_elbow'] + a; MEET.append(('humerus', 'ulna', 'el' + k, 2))
def res(x, q, n):
    r = []; X_ = {s: x[ofs[s]:ofs[s] + size[s]] for s in MAIN}
    for s in MAIN:
        i = idx[s]
        if len(i): r.append(LW[i] * (((at(s, X_[s], LP[i]) - q[i]) * n[i]).sum(1) + LD[i]) / .004)
        v = X_[s]; r.append(v[:3] / ([.06, .04, .05 if s == 'pelvis' else .08] if s in MID else 1) if s in MID else np.r_[v[0] / .05, v[1] / .15, (v[0] - v[1]) / .1]); r.append([v[3] / .15] if s in MID else (v[2:5] - x0[ofs[s] + 2:ofs[s] + 5]) / {'scapula': .12, 'clavicle': .15}.get(s, .6))
    for s, j, t, w in JP: r.append(w * (at(s, X_[s], J[j]) - t) / .006)
    for a, b, j, w in MEET: r.append(w * (at(a, X_[a], J[j]) - at(b, X_[b], J[j])) / .006)
    return np.concatenate(r)
x0 = np.zeros(o)
def solve():
    x = np.zeros(o)
    # start: segments moved to our joints
    for s, (a, b) in SEG.items():
        if s in ('femur', 'tibia', 'foot', 'humerus', 'ulna', 'radius', 'hand'):
            u, v = J[b] - J[a], T(b) - T(a); h = np.cross(u, v); h = h / np.linalg.norm(h) * np.arccos(np.clip(u @ v / np.linalg.norm(u) / np.linalg.norm(v), -1, 1)); x[ofs[s] + 2:ofs[s] + 5] = h; x[ofs[s] + 5:ofs[s] + 8] = T(a) - J[a]
    u = [J['left_hand_middle_1'] - J['left_hand'], J['left_hand_index_1'] - J['left_hand_pinky_1']]; v = [T('left_hand_middle_1') - T('left_hand'), T('left_hand_index_1') - T('left_hand_pinky_1')]; r = Ro.align_vectors(np.array(v), np.array(u))[0].as_rotvec(); print('hand turned by', np.degrees(np.linalg.norm(r)).round(1), 'degrees'); x[ofs['hand'] + 2:ofs['hand'] + 5] = r; x[ofs['radius'] + 2:ofs['radius'] + 5] = r
    x[ofs['clavicle'] + 5:ofs['clavicle'] + 8] = [0, -.012, 0]
    x0[:] = x
    for it in range(14):
        p = np.zeros_like(LP)
        for s in MAIN:
            if len(idx[s]): p[idx[s]] = at(s, x[ofs[s]:ofs[s] + size[s]], LP[idx[s]])
        d, q, t, b = SK(p); n = SK.normal(t, b); x1 = least_squares(res, x, args=(q, n), method='trf', loss='soft_l1', max_nfev=8).x; e = np.abs(x1 - x).max(); x = x1
        if e < 1e-4: break
    print('rounds', it, 'step', e); return x, d
if __name__ == '__main__':
    x, d = solve(); out = {}
    for s in MAIN: v = x[ofs[s]:ofs[s] + size[s]]; M_, t = affine(s, v); out[s] = np.c_[M_, t - M_ @ org[s]]; print(s.ljust(9), 'stretch', (np.exp(v[:3 if s in MID else 2]) * S0).round(3), 'turn deg', np.degrees(v[3] if s in MID else np.linalg.norm(v[2:5])).round(1))
    print('--- depth under the skin, mm: wanted / got'); [print(f'{s}:' + ' '.join(f'{LD[i] * 1e3:.0f}/{-d[i] * 1e3:.0f}' for i in idx[s])) for s in MAIN if len(idx[s])]
    print('--- our joint minus anatomical centre, mm'); [print(s, j, ((t - at(s, x[ofs[s]:ofs[s] + size[s]], J[j])) * 1e3).round(1)) for s, j, t, w in JP]
    print('--- gaps between segments, mm'); [print(a, b, j, (np.linalg.norm(at(a, x[ofs[a]:ofs[a] + size[a]], J[j]) - at(b, x[ofs[b]:ofs[b] + size[b]], J[j])) * 1e3).round(1)) for a, b, j, w in MEET]
    # fingers: each phalanx from its two joints, twisted with the hand
    H = out['hand'][:, :3]
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        prev = H / np.cbrt(np.linalg.det(H))
        for i in (1, 2, 3):
            a, b = SEG[f'{f}_{i}']; pa_ = T(a); u = J[b] - J[a]
            if i < 3: v = T(b) - T(a); sc = np.linalg.norm(v) / np.linalg.norm(u)
            else: q = BASE[(SI[np.arange(len(BASE)), SW.argmax(1)] == X(a))]; w = prev @ u; w /= np.linalg.norm(w); v = w * max(.01, ((q - pa_) @ w).max() - .006); sc = np.linalg.norm(v) / np.linalg.norm(u)
            w = prev @ u; h = np.cross(w, v); s_ = np.linalg.norm(h); r = Ro.from_rotvec(h / s_ * np.arctan2(s_, w @ v)).as_matrix() if s_ > 1e-9 else np.eye(3); prev = r @ prev; d_ = u / np.linalg.norm(u); wd = np.cbrt(np.linalg.det(H)); M_ = prev @ (np.eye(3) * wd + np.outer(d_, d_) * (sc - wd)); out[f'{f}_{i}'] = np.c_[M_, pa_ - M_ @ J[a]]
    np.savez(A + '/out/bones.npz', **out, **{'J_' + k: v for k, v in J.items()})
