"""Turns a solution into the file the app and other people can read: evenly spaced frames, every joint angle, the app's own pose numbers, every muscle's activity and force, the 50 groups of the panel as far as they lie in legs and trunk.
usage: export.py sol/x.npz out/x.json name [frames per second] [loop]   (loop: one of a series, the last frame equals the first)"""
import sys, json, numpy as np
from scipy.interpolate import CubicHermiteSpline
from scipy.spatial.transform import Rotation as Ro
from look import full, ahead
from model import *
from muscles import Muscles
CSV='../../anatomy/web/groups.csv'
C=np.array([[0,0,-1],[0,1,0],[1,0,0]],float)              # solver axes -> axes of the app
MESH=dict(iliacus='iliacus',psoas='psoas major',glmax='gluteus maximus',glmed='gluteus medius',glmin='gluteus minimus',tfl='tensor fasciae latae',piri='piriformis',recfem='rectus femoris',vasint='vastus intermedius',vaslat='vastus lateralis',vasmed='vastus medialis',sart='sartorius',addlong='adductor longus',addbrev='adductor brevis',grac='gracilis',addmag='adductor magnus',bflh='long head of biceps femoris',semimem='semimembranosus',semiten='semitendinosus',bfsh='short head of biceps femoris',gasmed='medial head of gastrocnemius',gaslat='lateral head of gastrocnemius',soleus='soleus',perbrev='fibularis brevis',perlong='fibularis longus',tibpost='tibialis posterior',fdl='flexor digitorum longus',fhl='flexor hallucis longus',tibant='tibialis anterior',edl='extensor digitorum longus',ehl='extensor hallucis longus',rectabd='rectus abdominis',extobl='external oblique',intobl='internal oblique',quadlumb='quadratus lumborum',erecspin='longissimus thoracis')   # our muscles -> meshes of the anatomy
def groups(names,csvfile):
    """key of the panel -> our muscles in it. The anatomy's groups.csv is the only list: colour and bar then count the same muscles."""
    import csv; of={}
    for x in csv.DictReader(open(csvfile)):
        for m in x['meshes left'].split(';'): of[m.lower().replace('left ','').strip()]=x['key']
    g={}
    for n in dict.fromkeys(n[:-2] for n in names):
        k=next((k for k in sorted(MESH,key=len,reverse=True) if n.startswith(k)),None)
        if k is None or MESH[k] not in of: raise SystemExit('no group for '+n)
        g.setdefault(of[MESH[k]],[]).append(n)
    return g
FULL=dict(addbrev='Adductor brevis',addlong='Adductor longus',addmagDist='Adductor magnus, lower part',addmagIsch='Adductor magnus, part from the sitting bone',addmagMid='Adductor magnus, middle part',addmagProx='Adductor magnus, upper part',bflh='Biceps femoris, long head',bfsh='Biceps femoris, short head',edl='Extensor digitorum longus',ehl='Extensor hallucis longus',fdl='Flexor digitorum longus',fhl='Flexor hallucis longus',gaslat='Gastrocnemius, outer head',gasmed='Gastrocnemius, inner head',glmax1='Gluteus maximus, upper part',glmax2='Gluteus maximus, middle part',glmax3='Gluteus maximus, lower part',glmed1='Gluteus medius, front part',glmed2='Gluteus medius, middle part',glmed3='Gluteus medius, back part',glmin1='Gluteus minimus, front part',glmin2='Gluteus minimus, middle part',glmin3='Gluteus minimus, back part',grac='Gracilis',iliacus='Iliacus',perbrev='Peroneus brevis',perlong='Peroneus longus',piri='Piriformis',psoas='Psoas',recfem='Rectus femoris',sart='Sartorius',semimem='Semimembranosus',semiten='Semitendinosus',soleus='Soleus',tfl='Tensor fasciae latae',tibant='Tibialis anterior',tibpost='Tibialis posterior',vasint='Vastus intermedius',vaslat='Vastus lateralis',vasmed='Vastus medialis',rectabd='Rectus abdominis',extobl='External oblique',intobl='Internal oblique',erecspin='Erector spinae',quadlumb='Quadratus lumborum')
def rigpose(B,q):
    """one row of 34 numbers -> what human.pose wants: axis times angle per joint (radians), in the axes of the app's rest pose, and human.root in metres"""
    P=B.fk(q); T={n:C@P[n][0]@B.R[n].T@C.T for n in B.order}; J={}
    for n,p in B.par.items():
        L=T[p].T@T[n] if p else T[n]; v=Ro.from_matrix(L).as_rotvec()
        if n=='head': J['neck']=v/2; J['head']=v/2
        else: J[B.at[n]]=v
    return J,C@(P['pelvis'][1]-B.J['hips'])
def save(file,out,name,fps=60,cyclic=None):
    d=np.load(file,allow_pickle=True); B=Body(str(d['body'])); M=Muscles(str(d['mus'])); t,T,q,v,a,act,F,o=full(d,M); mode=str(d['mode']); n=int(round(T*fps)); g=np.arange(n+1)*T/n; walk=mode=='mirror'
    if walk: s=float(d['stride']); q0=q.copy(); add=lambda k:np.r_[[s*k]+[0]*(ND-1)]; tt=np.r_[t-T,t,t+T]; qq=np.r_[q-add(1),q,q+add(1)]; vv=np.r_[v,v,v]; w=lambda y:np.r_[y,y,y]; o['grf']=[ahead(o['grf'].copy(),k*s) for k in(-1,0,1)]
    else:
        nq=len(d['fd']); x0=d['x0']; S=np.zeros((ND,nq)); S[d['fd'],range(nq)]=1
        if mode=='sym':
            for k in range(7): S[LEG['l'][k],5+k]=1
            for k in range(4): S[30+k,12+k]=1
        nm=len(d['x0'])//2-nq; q00=S@x0[:nq]; v00=S@x0[nq:2*nq]*5.; f0=x0[2*nq:2*nq+nm]; a0=x0[2*nq+nm:]; dup=(lambda y:np.r_[y,y]) if mode=='sym' else (lambda y:y); zero=t[0]<=1e-9; tt,qq,vv=(t,q,v) if zero else (np.r_[0,t],np.r_[q00[None],q],np.r_[v00[None],v]); F,act=(F,act) if zero else (np.r_[dup(f0)[None],F],np.r_[dup(a0)[None],act]); w=lambda y:y if zero else np.r_[y[:1],y]
    Q=CubicHermiteSpline(tt,qq,vv)(g); V=CubicHermiteSpline(tt,qq,vv)(g,1); ip=lambda y:np.array([np.interp(g,tt,c) for c in y.T]).T; A=ip(w(act) if walk else act); Fr=ip(w(F) if walk else F); G=ip(np.concatenate(o['grf']) if walk else w(o['grf'])); tau=ip(w(o['tau'])); r=lambda y,k:np.round(np.asarray(y,float),k).tolist()
    pose={};root=[]
    for q_ in Q: J,rt=rigpose(B,q_); [pose.setdefault(k,[]).append(x) for k,x in J.items()]; root.append(rt)
    idx={m:i for i,m in enumerate(M.names)}; grp={}
    for k,ms in groups(M.names,CSV).items(): grp[k]={side:dict(force=r(sum(Fr[:,idx[m+'_'+s]]*M.fmax[idx[m+'_'+s]] for m in ms)/sum(M.fmax[idx[m+'_'+s]] for m in ms),3),activity=r(sum(A[:,idx[m+'_'+s]]*M.vol[idx[m+'_'+s]] for m in ms)/sum(M.vol[idx[m+'_'+s]] for m in ms),3)) for side,s in(('left','l'),('right','r'))}
    cop=lambda s:np.where(G[:,s+1:s+2]>20,np.c_[G[:,s+5],-G[:,s+3]]/np.maximum(G[:,s+1:s+2],1),np.nan)
    deg=np.degrees(Q); deg[:,:3]=Q[:,:3]
    J=dict(name=name,about=('Balanced by our own calculation (planned footfalls, muscles worked out afterwards), no recording of a person.' if 'balance' in str(d['info']) else 'Solved by our own optimisation (movement and muscles in one problem), no recording of a person.')+' Muscle effort is an estimate, not a medical measurement.',
      person=dict(height_m=round(B.height,3),mass_kg=round(B.mass,1),sliders=json.loads(str(np.load(str(d['body']))['sliders']))),seconds=round(T,4),frames=n+1,frames_per_second=round(n/T,3),loops=bool(walk) or sys.argv[-1]=="loop",stride_m=round(float(d['stride']),4) if walk else 0,
      notes=dict(time='seconds of each frame; the last frame equals the first (a walk: one stride further on)',angles='degrees, first three in metres. Axes of the solver: x forwards, y up, z to the right. Signs: tilt + backwards, list + right side down, rot + right side forwards, lumbar_ext + backwards, lumbar_bend + to the right, lumbar_rot + right side forwards, neck the same; hip_flex + thigh forwards, hip_add + inwards, hip_rot + inwards, knee + bent, ankle + toes up, subtalar + sole inwards, mtp + toes up; arm_flex + forwards, arm_add + inwards, arm_rot + inwards, elbow + bent. Zero = straight and upright; "rest" is what the app calls the standing pose.',
        pose='what human.pose wants: per joint three numbers per frame, axis times angle in radians in the axes of the rest pose; joints not listed stay 0. root = human.root in metres.',activity='0 to 1, how strongly the muscle is switched on',force='newton, pull of the tendon',floor='force on each foot in newton (forwards, up, right) and where it acts (forwards, right; metres), null = foot in the air',torque='Nm the muscles and ligaments give at each joint, same signs as the angles',groups='the muscle groups of the panel that lie in legs and trunk; force = pull / greatest pull, activity = average weighted by volume'),
      time=r(g,4),rest={k:round(float(np.degrees(x)),2) for k,x in zip(DOF,B.rest)},angles={k:r(deg[:,i],4 if i<3 else 2) for i,k in enumerate(DOF)},pose={k:r(x,4) for k,x in pose.items()},root=r(root,4),
      muscles={m:dict(name=FULL[m[:-2]],side='left' if m[-1]=='l' else 'right',strength_N=round(float(M.fmax[i])),activity=r(A[:,i],3),force=r(Fr[:,i]*M.fmax[i],1)) for i,m in enumerate(M.names)},groups=grp,
      floor={side:dict(force=r(G[:,s:s+3],1),where=[None if np.isnan(x[0]) else [round(float(y),3) for y in x] for x in cop(s)]) for side,s in(('left',6),('right',0))},torque={k:r(tau[:,i],1) for i,k in enumerate(DOF) if i>2})
    json.dump(J,open(out,'w'),separators=(',',':')); import os; print(out,os.path.getsize(out)//1024,'KB',n+1,'frames')
if __name__=='__main__': save(sys.argv[1],sys.argv[2],sys.argv[3],float(sys.argv[4]) if len(sys.argv)>4 else 60)
