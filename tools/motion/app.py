"""The app's own body, read from assets/human.*: joints, skin, how sliders and poses move them. The same sums as src/core/human.js, in numpy.
Axes of the app: x the person's left, y up, z forwards. Axes of the solver (as in OpenSim): x forwards, y up, z the person's right; so solver = (z, y, -x)."""
import os, json, numpy as np
from scipy.spatial.transform import Rotation as Ro
HERE=os.path.dirname(os.path.abspath(__file__)); ASSETS=os.environ.get('PH_ASSETS',HERE+'/../../assets')+'/'; DATA=HERE+'/data/'
M=json.load(open(ASSETS+'human.json')); _b=open(ASSETS+'human.bin','rb').read()
def g(k):
    a=M['arrays'][k]; x=np.frombuffer(_b,a['dtype'],int(np.prod(a['shape'])),a['off']).reshape(a['shape']); return x*a['scale'] if 'scale' in a else x
NAMES=M['joints']+M['rig']['joints']; PAR=M['parents']+M['rig']['parents']; HELP=M['rig']['helpers']; IX={n:i for i,n in enumerate(NAMES)}
SKI=g('skinIdx').astype(int); SKW=g('skinWgt')/255.; AXES=g('axes').astype(float)           # AXES[joint] = rows: bend, side, turn
_r=g('rGeo').astype(int); FACES=np.concatenate([_r[g('idx_'+m)] for m in('skinHead','skinBody')]).reshape(-1,3)
toS=lambda v: np.stack([v[...,2],v[...,1],-v[...,0]],-1)
def shape(sl):
    """skin and joints of a body with these sliders"""
    amt=lambda n:(sl.get(n,0)*M['bodyGain'].get(n,1) if sl.get(n,0)>0 else sl.get(n,0)); P=g('base').astype(float).copy(); J=np.concatenate([g('joints'),g('joints2')]).astype(float); BJ=np.concatenate([g('bodyJoint'),g('bodyJoint2')],1)
    for k in sl: i=M['bodySliders'].index(k); P+=amt(k)*g('bodyDelta')[i]; J+=amt(k)*BJ[i]
    for m,d in zip(M['bodyMix'],g('mixDelta')):
        w=np.prod([max(0,s*amt(n)) for n,s in m['of'].items()])
        if w: P[g('mixIdx').astype(int),2]+=w*d
    return P,J
def mats(pose,J,root):
    """4 x 4 matrix per joint and helper, pose = {joint: axis times angle}"""
    T=[]; ref=lambda x: x if isinstance(x,int) else IX[x]
    for j,n in enumerate(NAMES): r=Ro.from_rotvec(pose.get(n,[0,0,0])).as_matrix(); L=np.eye(4); L[:3,:3]=r; L[:3,3]=J[j]-r@J[j]; T.append(L if PAR[j]<0 else T[PAR[j]]@L)
    for h in HELP:
        of,by=ref(h['of']),ref(h['by']); q=Ro.from_rotvec(pose.get(NAMES[by],[0,0,0])).as_quat(); a=np.array(h['axis']); w=2*np.arctan2(q[:3]@a,q[3]); w=(w+np.pi)%(2*np.pi)-np.pi; r=Ro.from_rotvec(a*w*(h['share']-(1 if of==by else 0))).as_matrix(); L=np.eye(4); L[:3,:3]=r; L[:3,3]=J[of]-r@J[of]; T.append(T[of]@L)
    T=np.array(T); T[:,:3,3]+=root; return T
def skin(P,I,W,T): G=np.einsum('vk,vkij->vij',W,T[I][:,:,:3]); return np.einsum('vij,vj->vi',G[:,:,:3],P)+G[:,:,3]
def places(T,J): return np.einsum('jab,jb->ja',T[:len(NAMES),:3,:3],J)+T[:len(NAMES),:3,3]
def pose(d,i): return {k:np.array(v[i]) for k,v in d['pose'].items()},np.array(d['root'][i])
