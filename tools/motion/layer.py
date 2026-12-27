"""Arms alone, laid over another movement: arms_up (through the front), arms_out (through the sides).
usage: layer.py arms_up|arms_out out.json [stand=stand.npz]
Drawn, not solved: a path for each hand (an arc round the shoulder, a little shorter half way, ROUTE), which way palm and elbow look, and the time. Elbow, shoulder and wrist follow by the shortest way (Reach), the collar bones by their rule (GIRDLE). The torques are then checked against the strength of the joints.
In the file: up from the start to hold[0], still until hold[1], then down. The player stays in the hold as long as it likes. Joints of the arms replace those of the walk, spine_3 is added to it."""
import sys, numpy as np
from hands import *
rad=np.radians
JOINTS=[s+j for s in('left_','right_') for j in('shoulder','arm','elbow','hand')]; ADD=['spine_3']
def path(t,k):
    from scipy.interpolate import PchipInterpolator; k=np.array(k,float); return PchipInterpolator(k[:,0],k[:,1])(np.clip(t,k[0,0],k[-1,0]))
# along the way, 0 hanging .. 1 over the head: how high (degrees from hanging), how far the wrist is from the shoulder (share of the straight arm), how far the arc is turned from the front to the side (degrees), hand off the middle beside that (m), turn of the palm about the arm (degrees), elbow outwards (share)
ROUTE=dict(arms_up=dict(high=[(0,-3),(1,171)],reach=[(0,.988),(.45,.93),(1,.975)],side=[(0,8),(.5,2),(1,0)],off=[(0,.03),(.5,.0),(1,.01)],palm=[(0,0),(1,0)],out=[(0,.15),(.5,.5),(1,.9)],up=.65,down=.70),
    arms_out=dict(high=[(0,8),(1,171)],reach=[(0,.988),(.5,.965),(1,.975)],side=[(0,56),(.2,62),(.8,62),(1,35)],off=[(0,.03),(.5,0),(1,-.02)],palm=[(0,0),(.3,-10),(.8,-150),(1,-90)],out=[(0,.1),(.5,.2),(1,.9)],up=.90,down=.90))
def girdle(lift): return np.clip((np.asarray(lift)-GIRDLE[0])*GIRDLE[1],0,GIRDLE[2])
def hand_at(B,W,fingers,palm,o):
    """places of the three points of the palm and of the fingertip for a wrist at W, fingers and palm looking that way"""
    y=-fingers/np.linalg.norm(fingers); x=palm-y*(palm@y); x/=np.linalg.norm(x); R=np.c_[x,y,np.cross(x,y)]; return {n:W+R@B.site[n][1] for n in(k+'_'+o for k in('palm','index','little'))}
def turned(v,axis,a): axis=axis/np.linalg.norm(axis); return v*np.cos(a)+np.cross(axis,v)*np.sin(a)+axis*(axis@v)*(1-np.cos(a))
def arm(B,R,q,o,k,s,last):
    """one arm at place s (0..1) of the route k: goals and guess"""
    f=1 if o=='r' else -1; hi,re,sd,off,pt,ou=[float(path(s,k[n])) for n in('high','reach','side','off','palm','out')]; hi,sd=rad(hi),rad(sd); g=np.array([np.cos(sd),0,f*np.sin(sd)]); down=np.array([0,-1.,0]); r=np.sin(hi)*g+np.cos(hi)*down; under=-(np.cos(hi)*g-np.sin(hi)*down)       # r: along the arm; under: across it, the side it comes from
    up=girdle(max(hi,0)); q=q.copy(); q[D2['collar_up_'+o]]=up; q[D2['collar_fwd_'+o]]=rad(5)*np.sin(np.clip(hi,0,np.pi))*(1 if np.degrees(sd)<30 else 0); S=R.where(q)['shoulder_'+o]; L=(np.linalg.norm(B.off['forearm_'+o])+np.linalg.norm(B.off['hand_'+o]))*re; W=S+r*L+np.array([0,0,f*off]); inn=np.array([0,0,-f*1.]); palm=inn if k is ROUTE['arms_up'] else turned(under,r,-rad(pt)*f)
    if k is ROUTE['arms_out'] : palm=(1-ease(s,0,.25))*inn+ease(s,0,.25)*palm; palm=palm*(1-ease(s,.8,1))+inn*ease(s,.8,1)
    side=np.array([0,0,f*1.]); pole=under*(1-.5*ou)+side*ou if k is ROUTE['arms_up'] else np.array([-1.,0,0])*(1-ease(s,.55,1))+under*.4*(1-ou)+side*ou; pole-=r*(pole@r); pole/=np.linalg.norm(pole); a,b=np.linalg.norm(B.off['forearm_'+o]),np.linalg.norm(B.off['hand_'+o]); D_=np.linalg.norm(W-S); u=(W-S)/D_; c=(a*a+D_*D_-b*b)/(2*D_); E=S+u*c+pole*np.sqrt(max(a*a-c*c,0))
    return q,dict(hand_at(B,W,W-E,palm,o),          # the hand goes on in the line of the forearm
        **{'elbow_'+o:(tuple(E),.004)})
def drawn(B,R,q0,places,t):
    """places(o, t) -> s; angles for all times, both arms"""
    out=[]; last=None; ID=[i for i,n in enumerate(DOF2) if n[-2:] in('_r','_l') and base(n) in ARM+HAND]; lo={n:.001 for n in RANGE}; lo.update(arm_flex=60,arm_add=60,arm_rot=60,elbow=60,turn=60,wrist=30,wrist_side=15,collar_up=.05,collar_fwd=.05)
    for i,x in enumerate(t):
        q=(last if last is not None else q0).copy(); G={}
        for o in 'rl': k,s=places(o,x); q1,g=arm(B,R,q,o,k,s,last); q=q1; G.update(g)
        root={k:v for k,v in R.where(q0).items() if k in('hips',)}; last=R(q,G,lo,q,.0,.002,40,still=True); out.append(last)
    return np.array(out)
def check(B,t,Q):
    """what shoulder and elbow must hold, Nm, against the weaker of their directions: the angles of a lifted arm pass a pole, so this is reckoned in the room (carried)"""
    S=strength(B); r={}
    for n,b,js in(('shoulder','upperarm_r',('arm_flex_r','arm_add_r')),('elbow','forearm_r',('elbow_r',))): M,_=carried(B,t,Q,b); r[n]=np.linalg.norm(M,axis=1),min(S[D[j]].min() for j in js)
    return r
if __name__=='__main__':
    kind,out=sys.argv[1:3]; kv=dict(a.split('=') for a in sys.argv[3:]); B=Person(); q0,_,R=standing(B,kv.get('stand','stand.npz')); k=ROUTE[kind]; H=1.; T=round(k['up']+H+k['down'],3); n=int(round(T*60)); t=np.arange(n+1)*T/n; place=lambda o,x:(k,float(ease(x,0,k['up'])-ease(x,k['up']+H,T))); Q=drawn(B,R,q0,place,t); print('largest miss %.4f m'%R.miss,R.worst)
    held=check(B,t,Q); [print(n.ljust(9),'holds at most %.1f Nm = %.2f of its strength'%(x.max(),x.max()/c)) for n,(x,c) in held.items()]
    s=np.array([place('r',x)[1] for x in t]); glance(B,t,Q,out,layer=dict(joints=JOINTS,add=ADD),hold=[round(k['up']/T,4),round((k['up']+H)/T,4)]); J=json.load(open(out)); J.update(name=dict(arms_up='Arms overhead, through the front',arms_out='Arms overhead, through the sides')[kind],about='Drawn by us: a path for each hand, the joints by the shortest way, torques checked. No recording of a person.',pose={**{a:J['pose'][a] for a in JOINTS},'spine_3':[[round(-rad(4)*float(x),5),0,0] for x in s]},root=[[0,0,0]]*len(t),frames_per_second=60,stride_m=0,torque={n:np.round(x,2).tolist() for n,(x,_) in held.items()}); json.dump(J,open(out,'w'),separators=(',',':')); w=np.array([np.linalg.norm(np.diff(np.array(J['pose'][a]),axis=0),axis=1).max()*60 for a in JOINTS]); print('fastest turn of a joint: %.1f rad/s (%s)'%(w.max(),JOINTS[w.argmax()]))
