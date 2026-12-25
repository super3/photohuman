"""GNM body posing for the offline tools: linear blend skinning with twist joints, and the relaxed standing pose everything is baked in."""
import numpy as np
from scipy.spatial.transform import Rotation as R
from gnmio import *
B = body(); JN = [str(s) for s in B['joint_names']]; IN = [str(s) for s in B['identity_names']]; PAR = B['joint_parent_indices']; O = B['bone_aligned_template_joint_orientations'].astype(float)
J_ = JN.index; MI = B['mirror_indices']; MJ = np.array([J_(n.replace('left', '#').replace('right', 'left').replace('#', 'right')) for n in JN]); FL = np.array([-1., 1, 1]); VB = B['vertex_identity_basis']; JB = B['joint_identity_basis']; HEAD = group(B, 'head'); SKIN = group(B, 'skin'); QUADS = B['quads']; TRI = B['triangles']
DW = B['deformation_rig/skinning_weights']; DC = B['deformation_rig/control_joint_indices']; DT = B['deformation_rig/twist_driver_indices']; DF = B['deformation_rig/twist_fractions']
mirror = lambda v: v[..., MI, :] * FL; mirrorJ = lambda j: j[..., MJ, :] * FL; sym = lambda v: .5 * (v + mirror(v)); symJ = lambda j: .5 * (j + mirrorJ(j))
unit = lambda v: v / np.linalg.norm(v); rv = lambda a, d: R.from_rotvec(unit(np.asarray(a, float)) * np.radians(d)).as_matrix()
def swing(a, b):                      # smallest rotation that turns direction a into b
    a, b = unit(a), unit(b); c = np.cross(a, b); s = np.linalg.norm(c); return np.eye(3) if s < 1e-9 else R.from_rotvec(c / s * np.arctan2(s, a @ b)).as_matrix()
def neck_weight():
    """1 on the body, 0 on the head: how much of a body change a vertex takes. Runs smoothly over the whole neck, from the rim of the head mesh on the shoulders to the jaw and the back of the skull, so the head itself never changes."""
    from scipy.spatial import cKDTree; p = B['template_vertex_positions']; D = B['skinning_weights']; h = D[J_('head')] + D[J_('left_eye')] + D[J_('right_eye')]; q = QUADS[SKIN[QUADS].all(1)]; m = HEAD[q]; rim = np.intersect1d(q[m.any(1) & ~m.all(1)], np.where(HEAD)[0])
    a, b = (cKDTree(p[i]).query(p)[0] for i in (rim, np.where(HEAD & SKIN & (h > .8))[0])); t = np.where(HEAD, (a / np.maximum(a + b, 1e-9)) ** 1.9, 0.); w = 1 - t * t * (3 - 2 * t); w[~SKIN] = 0; hard = (~SKIN) | ~HEAD | (h > .8)
    e = np.concatenate([q[:, [i, (i + 1) % 4]] for i in range(4)]); e = np.concatenate([e, e[:, ::-1]]); n = np.bincount(e[:, 0], minlength=len(p))
    for _ in range(12): w = np.where(hard, w, .5 * w + .5 * np.bincount(e[:, 0], w[e[:, 1]], len(p)) / np.maximum(n, 1))
    return w
class Pose:
    """Local joint rotations (64 matrices, world axes) turned into skinning transforms. Vertices and joints go through as v -> A v + b, linear in both."""
    def __init__(s, L):
        s.L = L; s.T = [None] * 64
        for k in range(64): s.T[k] = L[k] if PAR[k] < 0 else s.T[PAR[k]] @ L[k]
        s.D = []
        for d in range(len(DC)):
            c, t = DC[d], DT[d]; M = s.T[c]
            if t >= 0: a = O[c][:, 2]; q = R.from_matrix(L[t]).as_quat(); w = 2 * np.arctan2(q[:3] @ a, q[3]); M = M @ R.from_rotvec(a * w * (DF[d] - (1 if t == c else 0))).as_matrix()
            s.D.append(M)
        s.D = np.array(s.D); s.A = np.einsum('dv,dij->vij', DW, s.D)
    def joints(s, j):
        p = np.zeros_like(j)
        for k in range(64): p[k] = j[k] if PAR[k] < 0 else p[PAR[k]] + s.T[PAR[k]] @ (j[k] - j[PAR[k]])
        return p
    def __call__(s, v, j):            # -> posed vertices, posed joints
        p = s.joints(j); b = p[DC] - np.einsum('dij,dj->di', s.D, j[DC]); return np.einsum('vij,vj->vi', s.A, v) + DW.T @ b, p
def stance(wide=0., arms=0., fore=0., drop=0., curl=1., stoop=0.):
    """How people stand when nobody tells them how: feet under the hips and a little turned out, arms hanging, elbows soft, hands half closed.
    wide, arms, fore, drop: extra degrees at hips, shoulders and elbows (outwards; other bodies need them) and at the collarbones (down). curl: 1 = relaxed fingers, 0 = straight. stoop: degrees of rounded upper back; the head stays level."""
    j = symJ(B['template_joint_positions'].astype(float)); I = np.eye(3); T = [I] * 64; G = {}; q = np.radians      # G: wanted rotation of a joint in the world; joints without one follow their parent
    if stoop: X = [1, 0, 0]; G[J_('spine_2')] = rv(X, stoop * .35); G[J_('spine_3')] = rv(X, stoop * .9); G[J_('neck')] = rv(X, stoop * 1.2); G[J_('head')] = I
    for s, x in (('left', 1.), ('right', -1.)):
        m = np.array([x, 1, 1]); n = lambda t: J_(f'{s}_{t}'); d = lambda a, b: unit(j[n(b)] - j[n(a)]); Rz = lambda a: rv([0, 0, 1], a * x)
        # legs: closer together, soles flat on the floor
        G[n('leg')] = Rz(wide - 3.1); G[n('foot')] = I
        # arms: directions of upper arm, forearm and hand in the world (out, down, forward)
        g = G.get(J_('spine_3'), I) @ rv([0, 1, 0], -x * stoop * .5) @ Rz(-CLAV - drop); G[n('shoulder')] = g; o = q(ARM[0] + arms); u1 = np.array([np.sin(o), -np.cos(o), -.045]) * m
        A = rv(u1, 8 * x) @ swing(g @ d('arm', 'elbow'), u1) @ g; G[n('arm')] = A
        f = q(ARM[1] + fore); f1 = unit(np.array([np.sin(f), -1, .235])) * m; F = swing(A @ d('elbow', 'hand'), f1) @ A; G[n('elbow')] = F
        h0 = d('hand', 'hand_middle_1'); h1 = unit(np.array([.02, -1, .15])) * m; H = rv(h1, 24 * x) @ swing(F @ h0, h1) @ F; G[n('hand')] = H
        # fingers: hinge = local y of each bone, sideways = local x; side by side, a little more closed towards the little finger
        for k, (c, side) in FINGER.items():
            g = H
            for i in range(3): b = O[n(f'hand_{k}_{i + 1}')]; g = g @ b @ rv([0, 1, 0], c[i] * curl) @ rv([1, 0, 0], side if i == 0 else 0) @ b.T; G[n(f'hand_{k}_{i + 1}')] = g
        # thumb: beside the index finger. Directions in the hand's frame (along, towards the thumb side, towards the palm), then a roll of the nail
        pn = O[n('hand_middle_1')][:, 0] * -x; rd = np.cross(h0, pn) * -x; rd = unit(rd - h0 * (rd @ h0))
        for i, (al, ra, pa, roll) in enumerate(THUMB): k = n(f'hand_thumb_{i + 1}'); d1 = unit(h0 * al + rd * ra + pn * (pa + (curl - 1) * .12 * (i + 1))); G[k] = H @ rv(d1, roll * x) @ swing(unit(j[k + 1] - j[k]), d1)
    L = np.zeros((64, 3, 3))
    for k in range(64): P = T[PAR[k]] if PAR[k] >= 0 else I; T[k] = G.get(k, P); L[k] = P.T @ T[k]
    return L
ARM = (8.8, 7.4); CLAV = 8.5; FINGER = dict(index=((10, 18, 8), 5.5), middle=((14, 22, 10), 0.), ring=((17, 26, 12), -8.), pinky=((18, 27, 12), -15.)); THUMB = [(.87, .43, .20, 6), (.95, .20, .17, 8), (.96, .02, .22, 8)]
SOLE = np.where(SKIN & (B['template_vertex_positions'][:, 1] < .004))[0]
