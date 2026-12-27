"""Arms alone, laid over another movement: arms_up (through the front), arms_out (through the sides).
usage: layer.py arms_up|arms_out out.json [stand=stand.npz]   |   layer.py side side.json out.json       the arms of the side bend put on a movement of side.py (its times), with collar bones, forearm and wrist
Drawn, not solved: a path for each hand (an arc round the shoulder, a little shorter half way, ROUTE), which way palm and elbow look, and the time. Elbow, shoulder and wrist follow by the shortest way (Reach), the collar bones by their rule (GIRDLE). The torques are then checked against the strength of the joints.
In the file: up from the start to hold[0], still until hold[1], then down. The player stays in the hold as long as it likes. Joints of the arms replace those of the walk, spine_3 is added to it."""
import sys, numpy as np
from hands import *
rad=np.radians
JOINTS=[s+j for s in('left_','right_') for j in('shoulder','arm','elbow','hand')]; ADD=['spine_3']
def path(t,k):
    from scipy.interpolate import PchipInterpolator; k=np.array(k,float); return PchipInterpolator(k[:,0],k[:,1])(np.clip(t,k[0,0],k[-1,0]))
# along the way, 0 hanging .. 1 over the head: how high (degrees from hanging), how far the wrist is from the shoulder (share of the straight arm), how far the arc is turned from the front to the side (degrees), hand off the middle beside that (m), turn of the forearm (degrees), elbow outwards (share)
ROUTE=dict(arms_up=dict(high=[(0,-3),(1,171)],reach=[(0,.988),(.45,.965),(1,.985)],side=[(0,8),(.5,2),(1,0)],off=[(0,.10),(.2,.075),(.5,.015),(1,.045)],turn=[(0,0),(.35,30),(1,62)],out=[(0,.15),(.5,.5),(1,.9)],up=.65,down=.70),
    arms_out=dict(high=[(0,8),(1,171)],reach=[(0,.988),(.5,.97),(1,.985)],side=[(0,56),(.2,62),(.8,62),(1,35)],off=[(0,.03),(.5,0),(1,.015)],turn=[(0,0),(.35,20),(1,65)],out=[(0,.1),(.5,.2),(1,.9)],up=.90,down=.90))
def girdle(lift): return np.clip((np.asarray(lift)-GIRDLE[0])*GIRDLE[1],0,GIRDLE[2])
def elbow(B,o,S,W,pole):
    """where the elbow is for a shoulder at S and a wrist at W, on the side of `pole`"""
    a,b=np.linalg.norm(B.off['forearm_'+o]),np.linalg.norm(B.off['hand_'+o]); l=np.linalg.norm(W-S); u=(W-S)/l; p=pole-u*(pole@u); p/=np.linalg.norm(p); c=(a*a+l*l-b*b)/(2*l); return S+u*c+p*np.sqrt(max(a*a-c*c,0))
def arm(B,q,o,k,s,last=None):
    """angles of one arm at place s (0..1) of the route k"""
    f=1 if o=='r' else -1; hi,re,sd,off,tu,ou=[float(path(s,k[n])) for n in('high','reach','side','off','turn','out')]; hi,sd=rad(hi),rad(sd); front=sd<rad(30); g=np.array([np.cos(sd),0,f*np.sin(sd)]); down,side,back=np.array([0,-1.,0]),np.array([0,0,f*1.]),np.array([-1.,0,0])
    r=np.sin(hi)*g+np.cos(hi)*down; under=np.sin(hi)*down-np.cos(hi)*g       # r: along the arm; under: across it, the side it comes from
    q=q.copy(); q[D2['collar_up_'+o]]=girdle(max(hi,0)); q[D2['collar_fwd_'+o]]=rad(5)*np.sin(np.clip(hi,0,np.pi))*front; S,_=shoulder(B,q,o); L=re*(np.linalg.norm(B.off['forearm_'+o])+np.linalg.norm(B.off['hand_'+o])); W=r*L+[0,0,f*off]; W=S+W*min(1,(L+.004)/np.linalg.norm(W))
    pole=under*(1-.5*ou)+side*ou if front else back*(1-ease(s,.55,1))+under*.4*(1-ou)+side*ou
    return aim(B,q,o,elbow(B,o,S,W,pole),W,rad(tu),last)
def drawn(B,q0,places,t):
    """places(o, t) -> route, s; angles for all times, both arms"""
    out=[]; last=None
    for x in t:
        q=q0.copy()
        for o in 'rl': q=arm(B,q,o,*places(o,x),last)
        out.append(q); last=q
    return np.array(out)
SIDE=dict(lift=164,elbow=38,hang=10,fold=62,passing=8,front=.10)          # degrees: arm over the head along the ear, its elbow; elbow hanging; how much more the rising arm folds, and the sinking one; how far in front of the body (share)
def side_arm(B,q,o,u,rising,last=None,chest=None):
    """one arm of the side bend: u 0 hangs straight down in the room (whatever the trunk does), 1 lies along the ear, elbow bent over the head, palm down. The rising arm folds and goes up close to the body, the sinking one comes down wide."""
    f=1 if o=='r' else -1; R,_=chest or B.fk(q)['chest']; e=float(u); un=lambda v:v/np.linalg.norm(v); side=f*R[:,2]; h=un(np.array([0,-1.,0])+.05*side); top=-np.cos(rad(SIDE['lift']))*R[:,1]+np.sin(rad(SIDE['lift']))*side; s=un(side-h*(side@h)); most=np.arctan2(top@s,top@h)%(2*np.pi); th=most*e; mid=4*e*(1-e); fw=un(R[:,0]-h*(R[:,0]@h)-s*(R[:,0]@s))
    at=lambda x:np.cos(x)*h+np.sin(x)*s; tan=lambda x:np.cos(x)*s-np.sin(x)*h; el=rad(SIDE['hang']*(1-e)+SIDE['elbow']*e+mid*(SIDE['fold'] if rising else SIDE['passing'])); w=float(ease(e,0,.4)); a=un(at(th)+fw*SIDE['front']*mid*(2.5 if rising else 1)); b=un((1-w)*fw+w*tan(th)); b=un(b-a*(a@b)); d=np.cos(el)*a+np.sin(el)*b
    lift=np.arccos(np.clip(-a@R[:,1],-1,1)); q=q.copy(); q[D2['collar_up_'+o]]=girdle(lift); q[D2['collar_fwd_'+o]]=0; S,_=shoulder(B,q,o,chest); E=S+a*np.linalg.norm(B.off['forearm_'+o]); W=E+d*np.linalg.norm(B.off['hand_'+o]); g=np.pi*float(ease(e,.05,.95)); palm=np.sin(g)*fw-np.cos(g)*tan(th+el*w);          # looks to the body, then forwards, then down on the head
    return aim(B,q,o,E,W,palm,last,chest)
def side(B,file,out):
    """the arms on a movement of side.py: only their joints change"""
    from app import mats,shape,pose,IX; from export import C; J=json.load(open(file)); P,JT=shape(J['person']['sliders']); t=np.array(J['time']); import importlib; k=importlib.import_module('side').keys(J.get('kind','side'),np.r_[t,t+1e-3]); n=len(t); U=dict(l=k[2],r=k[3]); last=None; new={}
    for i in range(n):
        T=mats(*(lambda p,r:(p,JT,r))(*pose(J,i))); j=IX[B.at['chest']]; X=C.T@T[j][:3,:3]@C; chest=(X@B.R['chest'],C.T@(T[j][:3,:3]@JT[j]+T[j][:3,3])); q=(B.rest if last is None else last).copy()
        for o in 'rl': q=side_arm(B,q,o,U[o][i],U[o][n+i]>=U[o][i],last,chest)
        last=q; F={'chest':chest}
        for o in 'rl':
            for b in('collar_','upperarm_','forearm_','hand_'):
                b+=o; Rp,op=F[B.par[b]]; p=op+Rp@B.off[b]
                for a,d,w in B.rot[b]: Rp=Rp@np.array(rotm(a,float(q[d]*w)),float)
                if b in B.fix: Rp=Rp@B.fix[b]
                F[b]=(Rp,p)
        G={b:C@F[b][0]@B.R[b].T@C.T for b in F}
        from scipy.spatial.transform import Rotation as Ro
        for b in list(F)[1:]: new.setdefault(B.at[b],[]).append(np.round(Ro.from_matrix(G[B.par[b]].T@G[b]).as_rotvec(),5).tolist())
    J['pose'].update(new); J['collar']=True; json.dump(J,open(out,'w'),separators=(',',':')); return J
def check(B,t,Q):
    """what shoulder and elbow must hold, Nm, against the weaker of their directions: the angles of a lifted arm pass a pole, so this is reckoned in the room (carried)"""
    S=strength(B); r={}
    for n,b,js in(('shoulder','upperarm_r',('arm_flex_r','arm_add_r')),('elbow','forearm_r',('elbow_r',))): M,_=carried(B,t,Q,b); r[n]=np.linalg.norm(M,axis=1),min(S[D[j]].min() for j in js)
    return r
if __name__=='__main__':
    if sys.argv[1]=='side': side(Person(),*sys.argv[2:4]); sys.exit()
    kind,out=sys.argv[1:3]; kv=dict(a.split('=') for a in sys.argv[3:]); B=Person(); q0,_,R=standing(B,kv.get('stand','stand.npz')); k=ROUTE[kind]; H=1.; T=round(k['up']+H+k['down'],3); n=int(round(T*60)); t=np.arange(n+1)*T/n; place=lambda o,x:(k,float(ease(x,0,k['up'])-ease(x,k['up']+H,T))); Q=drawn(B,q0,place,t); [print(x.ljust(12),'%.0f to %.0f'%(np.degrees(Q[:,D2[x+'_r']]).min(),np.degrees(Q[:,D2[x+'_r']]).max())) for x in ARM+HAND]
    held=check(B,t,Q); [print(n.ljust(9),'holds at most %.1f Nm = %.2f of its strength'%(x.max(),x.max()/c)) for n,(x,c) in held.items()]
    s=np.array([place('r',x)[1] for x in t]); glance(B,t,Q,out,joints=JOINTS,add=ADD,collar=True,hold=[round(k['up']/T,4),round((k['up']+H)/T,4)]); J=json.load(open(out)); J.update(name=dict(arms_up='Arms overhead, through the front',arms_out='Arms overhead, through the sides')[kind],about='Drawn by us: a path for each hand, the joints by the shortest way, torques checked. No recording of a person.',pose={**{a:J['pose'][a] for a in JOINTS},'spine_3':[[round(-rad(4)*float(x),5),0,0] for x in s]},root=[[0,0,0]]*len(t),frames_per_second=60,stride_m=0,torque={n:np.round(x,2).tolist() for n,(x,_) in held.items()}); json.dump(J,open(out,'w'),separators=(',',':')); w=np.array([np.linalg.norm(np.diff(np.array(J['pose'][a]),axis=0),axis=1).max()*60 for a in JOINTS]); print('fastest turn of a joint: %.1f rad/s (%s)'%(w.max(),JOINTS[w.argmax()]))
