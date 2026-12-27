"""Waving: right hand up, seven times out and in, down again. A path drawn by us, no recording: the upper arm goes up first and then stays, only the forearm swings, the hand a little late. The trunk leans a little to her left, the left arm hangs clear of the body, the hips go where the balance wants them (Reach), feet stay. Forces of the floor and torques afterwards (stood), checked against strength.
usage: wave.py out.npz wave.json [stand=stand.npz]"""
import sys, numpy as np
from hands import *
rad=np.radians
UP,DOWN,SWING,TIMES=.5,.5,2/3,7                          # seconds up, down, one swing out and in; how often
LOW,FRONT,OUT,IN=15,22,56,8                             # degrees: upper arm under level, turned to the front; forearm outwards and inwards of the vertical
def between(a,b,s):
    """the short way from direction a to direction b"""
    a,b=a/np.linalg.norm(a),b/np.linalg.norm(b); w=np.arccos(np.clip(a@b,-1,1)); return (np.sin((1-s)*w)*a+np.sin(s*w)*b)/np.sin(w)
def drawn(B,q0,feet,R,t):
    T=t[-1]; e=lambda a,b,c,d:float(ease(x,a,b)-ease(x,c,d)); P=B.fk(q0); y=lambda n:-P[n][0][:,1]; L1,L2=np.linalg.norm(B.off['forearm_r']),np.linalg.norm(B.off['hand_r']); un=lambda v:v/np.linalg.norm(v); a0=un(P['forearm_r'][1]-P['upperarm_r'][1]); f0=un(P['hand_r'][1]-P['forearm_r'][1]); p0=P['hand_r'][0][:,0]; c,s=np.cos,np.sin; Q=[]; last=None; loose=dict({n:.01 for n in RANGE},hip_flex=6,hip_add=8,hip_rot=3,knee=3,ankle=8,subtalar=8,list=.01,tilt=.01)
    mid=R.where(q0)['com']; a1=np.array([c(rad(LOW))*s(rad(FRONT)),-s(rad(LOW)),c(rad(LOW))*c(rad(FRONT))])
    for x in t:
        up=e(0,UP*.86,T-DOWN*.9,T); fo=e(UP*.12,UP,T-DOWN,T-DOWN*.1); body=e(0,UP*1.5,T-DOWN*1.4,T); u=x-UP; ph=lambda u:np.clip(u,0,SWING*TIMES)/SWING*2*np.pi; on=float(ease(u,0,.25)-ease(u,SWING*TIMES-.25,SWING*TIMES)); ang=rad((OUT-IN)/2-(OUT+IN)/2*c(ph(u))); late=-rad(11)*on*s(ph(u-.07))
        q=q0.copy(); [q.__setitem__(D2[k],q[D2[k]]+rad(v)*body) for k,v in dict(lumbar_bend=-6,lumbar_rot=-3,neck_bend=9,neck_rot=-10,neck_ext=-1,arm_add_l=-14).items()]; q[D2['collar_up_r']]=rad(11)*up; q[D2['collar_fwd_r']]=rad(3)*up
        q=R(q,dict(feet,com=((mid[0],nan,mid[2]),.001)),loose,q,.0,.0005,20)
        S=B.fk(q)['upperarm_r'][1]; f1=np.array([.10,c(ang),s(ang)]); E=S+L1*between(a0,a1,up); d=between(f0,un(f1),fo); q=aim(B,q,'r',E,E+L2*d,between(p0,np.array([1.,.0,-.12]),fo),last); hand0=(q[HANDS]-q0[HANDS]).copy() if last is None else hand0; q[HANDS]-=hand0*(1-fo); q[D2['wrist_side_r']]+=late; Q.append(q); last=q
    return np.array(Q)
nan=np.nan; HANDS=[D2[k+'_r'] for k in('turn','wrist_side','wrist')]
if __name__=='__main__':
    npz,out=sys.argv[1:3]; kv=dict(a.split('=') for a in sys.argv[3:]); B=Person(); q0,feet,R=standing(B,kv.get('stand','stand.npz')); T=round(UP+SWING*TIMES+DOWN,4); n=int(round(T*60)); t=np.arange(n+1)*T/n; Q=drawn(B,q0,feet,R,t)
    if 'show' in kv: glance(B,t,Q,out); sys.exit()
    bad,tau,F,at=stood(B,t,Q,npz); S=strength(B); print('balance: %.2f N or Nm missing at most'%bad); go=[i for i,k in enumerate(B.site) if k[:-2] in('heel','in','out','toe')]; print('feet move %.2f mm'%(np.linalg.norm(at[:,go]-at[:1,go],axis=2).max()*1000)); M={n:np.linalg.norm(carried(B,t,Q,b)[0],axis=1).max() for n,b in(('shoulder','upperarm_r'),('elbow','forearm_r'))}; print({k:'%.1f Nm = %.2f of strength'%(x,x/min(S[D[{'shoulder':'arm_flex_r','elbow':'elbow_r'}[k]]])) for k,x in M.items()}); a=np.abs(tau/np.where(tau>0,S[:,1],S[:,0])).max(0); print({k:round(float(a[i]),2) for i,k in enumerate(DOF2) if i>5 and k[:3] not in('arm','elb')})
    save(B,npz,out,'Waving','Drawn by us: the upper arm still, the forearm swinging; hips and feet by balance, torques checked against strength. No recording of a person.',fingers='open',notes='drawn: arm, head, lean; found: hips and legs (balance), forces, torques',more=dict(marks=dict(swing=[round(UP/T,4),round((T-DOWN)/T,4)])))
