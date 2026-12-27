"""Our own person as a machine: joint places from the rig, masses and inertias from the volume of the skin.
usage: body.py out.npz [slider=value ...]     (no slider: the neutral body)
Axes of the solver (as in OpenSim): x forwards, y up, z to the person's RIGHT. Rig (app): X left, Y up, Z forwards -> solver = (Z, Y, -X)."""
import sys, json, numpy as np
from scipy.spatial import cKDTree
R='/home/user/photohuman'; RIG='/tmp/claude-0/s/648319228156/scratchpad/work2/legs/rig.npz'
def load(sl):
    meta=json.load(open(R+'/assets/human.json')); buf=open(R+'/assets/human.bin','rb').read()
    def g(k): a=meta['arrays'][k]; x=np.frombuffer(buf,a['dtype'],int(np.prod(a['shape'])),a['off']).reshape(a['shape']); return x*a['scale'] if 'scale' in a else x
    r=np.load(RIG); V=g('base').astype(float); J=r['joints'].copy()
    k=[n for n in meta['arrays'] if n.lower().startswith('bodyjoint')]
    bj=g(k[0]) if k else None; bd=g('bodyDelta')
    J16=g('joints').astype(float).copy()
    for n,v in sl.items():
        i=meta['bodySliders'].index(n); v=v*(meta['bodyGain'].get(n,1) if v>0 else 1); V=V+v*bd[i]
        if bj is not None: J16+=v*np.asarray(bj[i],float)
    for m in meta.get('bodyMix',[]):
        a=1.
        for n,s in m['of'].items(): a*=max(0,s*sl.get(n,0)*(meta['bodyGain'].get(n,1) if sl.get(n,0)>0 else 1))
        if a>0: print('note: shape',m['name'],'left out',round(a,2))
    J[:16]=J16; J[16:]=np.einsum('nk,nkc->nc',r['fitWgt'],V[r['fitIdx']])
    T=np.concatenate([g('rGeo')[g('idx_'+m)] for m in('skinHead','skinBody')]).reshape(-1,3).astype(int)
    names=[str(x) for x in r['names']]; W=np.zeros((len(V),70)); np.add.at(W,(np.arange(len(V))[:,None],r['idx'].astype(int)),r['wgt'])
    return V,J,names,[str(x) for x in r['twist']],T,W
def inside(V,T,h):
    """Grid points inside the skin: along each axis count how often a line crosses it, two of three votes win."""
    lo=V.min(0)-h; n=np.ceil((V.max(0)-lo)/h).astype(int)+2; vote=np.zeros(n,np.int8)
    for ax in range(3):
        a,b=[k for k in range(3) if k!=ax]; P=(V[T]-lo)/h; A=P[:,:,a]+1.234e-4; B=P[:,:,b]+2.345e-4; C=P[:,:,ax]
        cr=np.zeros((n[a],n[b],n[ax]),np.int32); a0=np.ceil(A.min(1)).astype(int); b0=np.ceil(B.min(1)).astype(int); na=(np.floor(A.max(1)).astype(int)-a0).max()+1; nb=(np.floor(B.max(1)).astype(int)-b0).max()+1
        d=(B[:,1]-B[:,2])*(A[:,0]-A[:,2])+(A[:,2]-A[:,1])*(B[:,0]-B[:,2]); ok=np.abs(d)>1e-12
        for i in range(na):
            for j in range(nb):
                x=a0+i; y=b0+j; u=((B[:,1]-B[:,2])*(x-A[:,2])+(A[:,2]-A[:,1])*(y-B[:,2]))/np.where(ok,d,1); v=((B[:,2]-B[:,0])*(x-A[:,2])+(A[:,0]-A[:,2])*(y-B[:,2]))/np.where(ok,d,1); w=1-u-v
                m=ok&(u>=0)&(v>=0)&(w>=0)&(x>=0)&(x<n[a])&(y>=0)&(y<n[b]); z=np.ceil(u*C[:,0]+v*C[:,1]+w*C[:,2]).astype(int); np.add.at(cr,(x[m],y[m],np.clip(z[m],0,n[ax]-1)),1)
        odd=np.cumsum(cr,2)&1; bad=(cr.sum(2)&1)==1; odd[bad]=0; vote+=np.moveaxis(odd,[0,1,2],[a,b,ax]).astype(np.int8)
    I=np.argwhere(vote>=2); return lo+I*h
S=dict(pelvis=['hips'],spine_1=['spine_1'],spine_2=['spine_2'],chest=['spine_3','left_shoulder','right_shoulder'],head=['neck','head','left_eye','right_eye'])
for s,z in(('left','l'),('right','r')):
    S['thigh_'+z]=[s+'_leg',s+'_leg_t0',s+'_leg_t5']; S['shank_'+z]=[s+'_knee',s+'_knee_t5',s+'_knee_t10']; S['foot_'+z]=[s+'_foot']; S['toes_'+z]=[s+'_toe_base']
    S['upperarm_'+z]=[s+'_arm',s+'_arm_t0',s+'_arm_t5']; S['forearm_'+z]=[s+'_elbow',s+'_elbow_t5',s+'_elbow_t10']; S['hand_'+z]=[s+'_hand']+[f'{s}_hand_{f}_{i}' for f in('thumb','index','middle','ring','pinky') for i in(1,2,3)]
# kg per litre; Dempster's values as printed in biomechanics textbooks (assumption: from memory, not looked up); the chest is light because of the lungs
RHO=dict(pelvis=1.01,spine_1=1.01,spine_2=1.0,chest=.92,head=1.11,thigh=1.05,shank=1.09,foot=1.10,toes=1.10,upperarm=1.07,forearm=1.13,hand=1.16)
if __name__=='__main__':
    out=sys.argv[1]; sl={k:float(v) for k,v in(a.split('=') for a in sys.argv[2:])}; h=.006
    V,J,names,tw,T,W=load(sl); full=names+tw; P=inside(V,T,h); seg=list(S); L=np.zeros((len(V),len(seg)))
    for i,s in enumerate(seg): L[:,i]=W[:,[full.index(n) for n in S[s]]].sum(1)
    skin=np.unique(T); d,k=cKDTree(V[skin]).query(P,k=6); w=1/(d+1e-3); w/=w.sum(1,keepdims=True); own=np.einsum('nk,nks->ns',w,L[skin][k]).argmax(1)
    toS=lambda p: np.stack([p[...,2],p[...,1],-p[...,0]],-1); Q=toS(P); jS=toS(J); m=[];c=[];I=[]
    for i,s in enumerate(seg):
        q=Q[own==i]; rho=RHO[s.split('_')[0] if s[:5]!='spine' else s]; mi=len(q)*h**3*rho*1000; ci=q.mean(0); r=q-ci; m.append(mi); c.append(ci); C=r.T@r/len(q)*mi; I.append(np.trace(C)*np.eye(3)-C)
    m=np.array(m);c=np.array(c);I=np.array(I)
    for i,s in enumerate(seg):                                # both sides alike
        if s.endswith('_l'):
            j=seg.index(s[:-1]+'r'); F=np.diag([1,1,-1]); mm=(m[i]+m[j])/2; cc=(c[i]*[1,1,-1]+c[j])/2; II=(F@I[i]@F+I[j])/2; m[i]=m[j]=mm; c[j]=cc; c[i]=cc*[1,1,-1]; I[j]=II; I[i]=F@II@F
        elif not s.endswith('_r'): c[i,2]=0; I[i][2,:2]=I[i][:2,2]=0
    vol=len(P)*h**3; y=V[skin,1]
    print('height %.3f m, volume %.1f l, mass %.1f kg, BMI %.1f'%(y.max()-y.min(),vol*1e3,m.sum(),m.sum()/(y.max()-y.min())**2))
    for i,s in enumerate(seg): print(s.ljust(12),'%6.2f kg %5.1f %%'%(m[i],100*m[i]/m.sum()),'centre',c[i].round(3),'I',np.diag(I[i]).round(4))
    # the sole: where the foot touches
    sole=skin[V[skin,1]<.012]; np.savez(out,seg=seg,m=m,c=c,I=I,joints=jS,names=names,rig_joints=J,sole=toS(V[sole]),height=y.max()-y.min(),sliders=json.dumps(sl),V=toS(V).astype(np.float32),T=T.astype(np.int32))
