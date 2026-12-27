"""How a runner carries the arms: the guide for walk.py run=1. -> data/run_arms.json
Wanted, all at once: the wrist where it is on average (28 runners, Carter et al. 2024; averages.json: wrist_*), elbow and upper arm as on average, a smooth way (four waves a cycle), and hands that stay outside of hips, waist and thighs: on our own body with room to spare, on a full woman and a broad man (through.py) as far as that goes without leaving the average far behind.
usage: arms.py run.json speed [run_slow.json speed ...]       the files give trunk and legs, they hardly change with the arms"""
import sys, json, numpy as np
from scipy.optimize import least_squares
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Ro
import through as th, averages as av
from model import *
from app import mats,skin,shape,SKI,SKW,IX
from export import rigpose,C
WAVES,N=4,20; IDS=[D[k+'_r'] for k in ARM]
MARGIN=dict(own=(.010,1.),woman=(.004,.5),man=(.0,.25))          # m the skin of the hand should keep from the body, and how much that counts
def basis(x): x=np.asarray(x,float); return np.stack([np.ones_like(x)]+[f(2*np.pi*k*x) for k in range(1,WAVES+1) for f in(np.cos,np.sin)],-1)
def about(ax,q):
    """turns about a fixed axis, one for each q"""
    return Ro.from_rotvec(np.asarray(ax,float)*np.asarray(q)[:,None]).as_matrix()
class Arm:
    """The right arm at N moments of a movement, on several bodies at once"""
    def __init__(s,B,Q,bodies):
        s.B=B; s.n=len(Q); s.Q=Q; F=[B.fk(q) for q in Q]; s.chest=np.array([f['chest'][0] for f in F]); s.at=np.array([f['chest'][1] for f in F]); s.neck=np.array([f['head'][1] for f in F]); poses=[rigpose(B,q) for q in Q]; own=bodies['own'][1]; s.bodies={}
        for k,(P,J) in bodies.items():
            g=th.leg(J)/th.leg(own); V=np.r_[th.HAND['right'][::2],th.FORE['right'][::4]]; H=skin(P[V],SKI[V],SKW[V],mats(th.bent({},20),J,np.zeros(3))); L=[]
            for p,r in poses:
                T=mats(p,J,r*g); b=skin(P[th.BODY],SKI[th.BODY],SKW[th.BODY],T); m=np.zeros_like(b); K=th.SKINS; f=np.cross(b[K[:,1]]-b[K[:,0]],b[K[:,2]]-b[K[:,0]]); [np.add.at(m,K[:,a],f) for a in range(3)]; m/=np.linalg.norm(m,axis=1,keepdims=True)+1e-12; c=IX['spine_3']; L.append((b,m,cKDTree(b),T[c][:3,:3]@J[IX['right_arm']]+T[c][:3,3]))
            s.bodies[k]=(J,H,L)
    def turns(s,A):
        """upper arm and forearm in the room (axes of the solver); A: moments x 4 angles"""
        B=s.B; R=s.chest
        for (ax,d,w),q in zip(B.rot['upperarm_r'],A.T): R=R@about(ax,q*w)
        E=R@about(B.rot['forearm_r'][0][0],A[:,3]); return R,E
    def wrist(s,U,E):
        """from the neck, m; how far the upper arm points outwards, degrees"""
        B=s.B; o=s.at+s.chest@B.off['upperarm_r']+U@B.off['forearm_r']; w=o+E@(B.R['forearm_r'].T@(B.J['right_hand']-B.J['right_elbow'])); u=U[:,:,1]; return w-s.neck,np.degrees(np.arctan2(-u[:,2],np.hypot(u[:,0],u[:,1])))
    def gaps(s,k,U,E):
        """moments x points: how far each point of the hand is outside the body (below 0: inside)"""
        J,H,L=s.bodies[k]; B=s.B; X=lambda R,b:np.einsum('ij,njk,lk,ml->nim',C,R,B.R[b],C); u,f=X(U,'upperarm_r'),X(E,'forearm_r'); el=np.array([l[3] for l in L])+u@(J[IX['right_elbow']]-J[IX['right_arm']]); P=el[:,None]+np.einsum('nij,pj->npi',f,H-J[IX['right_elbow']]); o=[]
        for p,(b,m,t,_) in zip(P,L): d,i=t.query(p); o.append(np.where(d>.08,d,((p-b[i])*m[i]).sum(1)))          # far from all skin is outside
        return np.array(o)
def solve(B,file,v,bodies):
    d=json.load(open(file)); Q=np.array([d['angles'][k] for k in DOF]).T; Q[:,3:]=np.radians(Q[:,3:]); x=np.arange(N)/N; Q=CubicSpline(np.linspace(0,1,len(Q)),Q)(x); a=Arm(B,Q,bodies); R=lambda n,k='mean':av.per(av.run(v,n,k))(x); goal=np.c_[R('wrist_forward'),-R('wrist_down'),R('wrist_out')]/1000; sd=np.c_[R('wrist_forward','sd'),R('wrist_down','sd'),R('wrist_out','sd')]/1000; el=np.minimum(R('elbow_flexion')-6,112); ab=R('shoulder_abduction'); F=basis(x)
    def each(A):
        """what is wished at every moment by itself: moments x wishes"""
        U,E=a.turns(A); w,out=a.wrist(U,E); r=[(w-goal)/sd,((out-ab)/6)[:,None],((np.degrees(A[:,3])-el)/8)[:,None],(np.degrees(A[:,2])/30*.3)[:,None]]
        for k,(m,wt) in MARGIN.items(): z=np.maximum(0,m-a.gaps(k,U,E)); r.append((wt*np.sqrt((np.sort(z,1)[:,-12:]**2).mean(1)+1e-8)*200)[:,None])
        return np.concatenate(r,1)
    calm=lambda c:(c.reshape(-1,4)[5:]*4).ravel(); res=lambda c:np.r_[each(F@c.reshape(-1,4)).ravel(),calm(c)]
    def slope(c):
        A=F@c.reshape(-1,4); r=each(A); G=np.stack([(each(A+1e-4*np.eye(4)[j])-r)/1e-4 for j in range(4)],-1); return np.r_[np.einsum('nij,nk->nikj',G,F).reshape(r.size,-1),np.eye(len(c))[20:]*4]          # a moment knows only its own four angles
    c0=np.linalg.lstsq(F,Q[:,IDS]+np.radians([-20,-14,0,8]),rcond=None)[0].ravel(); s=least_squares(res,c0,jac=slope,max_nfev=60); c=s.x.reshape(-1,4); U,E=a.turns(F@c); w,out=a.wrist(U,E); print('%s %.2f m/s: cost %.2f'%(file,v,s.cost)); f=lambda y:' '.join('%4.0f'%i for i in y[::2])
    for i,n in enumerate(('forwards','up','out')): print('  wrist from the neck, mm,',n.ljust(9),f(w[:,i]*1000),' average',f(goal[:,i]*1000),' +-',f(sd[:,i]*1000))
    print('  upper arm outwards',f(out),' average',f(ab)); print('  elbow',f(np.degrees(F@c)[:,3]),' average',f(el)); [print('  %-5s most inside, cm, fingers bent:'%k,f(np.maximum(0,-a.gaps(k,U,E).min(1))*1000),'mm') for k in bodies]; return c
if __name__=='__main__':
    B=Body(); own=json.loads(str(np.load(DATA+'body_w.npz')['sliders'])); bodies={'own':shape(own),**{k:shape(s) for k,s in th.OTHERS.items()}}; a=sys.argv[1:]; o=[]
    for f,v in zip(a[::2],a[1::2]): o.append(dict(speed=float(v),angles=ARM,waves=np.round(solve(B,f,float(v),bodies),4).tolist()))
    json.dump(dict(about='right arm of a runner: average height, then cosine and sine of 1 to %d waves a cycle, radians, one column for each angle (arms.py); the left arm half a cycle later'%WAVES,runs=sorted(o,key=lambda r:r['speed'])),open(DATA+'run_arms.json','w'),separators=(',',':'))
