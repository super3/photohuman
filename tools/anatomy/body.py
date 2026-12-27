"""Our body: base mesh, sliders, joints and the pose matrices, exactly as src/core/human.js works them out."""
import json, os, numpy as np
from scipy.spatial.transform import Rotation as Ro
from place import A, ROOT
M = json.load(open(ROOT + '/assets/human.json')); _b = open(ROOT + '/assets/human.bin', 'rb').read()
def g(k): a = M['arrays'][k]; x = np.frombuffer(_b, a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']); return x * a['scale'] if 'scale' in a else x
JN = M['joints'] + M['rig']['joints']; PAR = M['parents'] + M['rig']['parents']; HLP = M['rig']['helpers']; X = JN.index; FULL = JN + [h['name'] for h in HLP]; NJ = len(JN)
BASE = g('base').astype(float); J0 = np.concatenate([g('joints'), g('joints2')]).astype(float); SI = g('skinIdx').astype(int); SW = g('skinWgt') / 255.; BD = g('bodyDelta').astype(float); FD = g('faceDelta'); BJ = np.concatenate([g('bodyJoint'), g('bodyJoint2')], 1).astype(float); MIR = g('mirror').astype(int)
SL = M['bodySliders']; MIXI = g('mixIdx').astype(int); MIXD = g('mixDelta').astype(float); FI = g('fitIdx').astype(int); FW = g('fitWgt').astype(float)
_r = g('rGeo').astype(int); FB = np.concatenate([_r[g('idx_skinHead')].reshape(-1, 3), _r[g('idx_skinBody')].reshape(-1, 3)]); NH = M['nHead']
def amount(n, v): return v * M['bodyGain'].get(n, 1) if v > 0 else v
def shape(sl={}, face={}, base=None, joints=None):
    """Rest mesh and joints of a person: sliders, plus the person's own mesh if given (base, 16 joints)."""
    P = (BASE if base is None else base).copy(); J = J0.copy()
    if joints is not None: J[:16] = joints; J[16:] = J0[16:] + np.einsum('nk,nkc->nc', FW, (P - BASE)[FI])
    for k, v in face.items(): P[:NH] += v * FD[M['faceSliders'].index(k)]
    for k, v in sl.items(): i = SL.index(k); a = amount(k, v); P += a * BD[i]; J += a * BJ[i]
    for m, d in zip(M['bodyMix'], MIXD):
        w = np.prod([max(0, s * amount(n, sl.get(n, 0))) for n, s in m['of'].items()])
        if w: P[MIXI, 2] += w * d
    return P, J
def mats(pose, J, root=(0, 0, 0)):
    T = []
    for j in range(NJ):
        r = Ro.from_rotvec(pose.get(JN[j], [0, 0, 0])).as_matrix(); L = np.eye(4); L[:3, :3] = r; L[:3, 3] = J[j] - r @ J[j]; T.append(L if PAR[j] < 0 else T[PAR[j]] @ L)
    for h in HLP:
        of, by = h['of'], h['by']; of = of if isinstance(of, int) else X(of); by = by if isinstance(by, int) else X(by)
        q = Ro.from_rotvec(pose.get(JN[by], [0, 0, 0])).as_quat(); a = np.array(h['axis']); w = 2 * np.arctan2(q[:3] @ a, q[3]); w = (w + np.pi) % (2 * np.pi) - np.pi
        r = Ro.from_rotvec(a * w * (h['share'] - (of == by))).as_matrix(); L = np.eye(4); p = J[of]; L[:3, :3] = r; L[:3, 3] = p - r @ p; T.append(T[of] @ L)
    T = np.array(T); T[:, :3, 3] += root; return T
def skin(P, I, W, T): G = np.einsum('vk,vkij->vij', W, T[I][:, :, :3]); return np.einsum('vij,vj->vi', G[:, :, :3], P) + G[:, :, 3]
_ext = np.ones(len(BASE), bool); _ext[:NH] = g('region')[:NH, 7] > 127
_all = np.concatenate([_r[g('idx_' + m)].reshape(-1, 3) for m in ('skinHead', 'skinBody')])
def skin_of(P):
    from geo import Skin; return Skin(P, _all, _ext)
EXT, ALL = _ext, _all
