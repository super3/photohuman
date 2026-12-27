"""The person as equations (CasADi): 34 joint angles and shifts, 20 weighing bodies, 90 muscles, 16 points under the feet.
Axes: x forwards, y up, z to the person's right. Signs of the angles as in OpenSim."""
import os, json, numpy as np, casadi as ca
from app import AXES, IX, toS, DATA, HERE
SIDE=['hip_flex','hip_add','hip_rot','knee','ankle','subtalar','mtp']; ARM=['arm_flex','arm_add','arm_rot','elbow']
DOF=['tx','ty','tz','tilt','list','rot','lumbar_ext','lumbar_bend','lumbar_rot','neck_ext','neck_bend','neck_rot']+[a+'_r' for a in SIDE]+[a+'_l' for a in SIDE]+[a+'_r' for a in ARM]+[a+'_l' for a in ARM]
D={n:i for i,n in enumerate(DOF)}; ND=len(DOF)
LEG={s:[D[a+'_'+s] for a in SIDE] for s in 'rl'}; LUM=[6,7,8]; NECK=[9,10,11]; ARMS=list(range(26,34))
TORQUE=NECK+ARMS                                      # moved by plain torques; everything else by muscles
FLIP=np.ones(ND); FLIP[[2,4,5,7,8,10,11]]=-1           # what changes sign between left and right
SWAP=np.arange(ND); SWAP[12:19],SWAP[19:26],SWAP[26:30],SWAP[30:34]=np.arange(19,26),np.arange(12,19),np.arange(30,34),np.arange(26,30)
def mirror(q): return (q[...,SWAP]*FLIP) if isinstance(q,np.ndarray) else q[SWAP]*FLIP
# the bend of the back is shared out among the three joints of the app's spine, that of the neck among neck and head
W_EXT=(.40,.35,.25); W_BEND=(.35,.35,.30); W_ROT=(.15,.30,.55); W_NECK=(.5,.5)
# from the shoulders down 90 muscles: 40 per leg (OpenSim) and 5 per side of the trunk (ours)
TRUNK=['rectabd','extobl','intobl','erecspin','quadlumb']
def skew(a): return np.array([[0,-a[2],a[1]],[a[2],0,-a[0]],[-a[1],a[0],0]])
def rotm(axis,q):
    axis=np.asarray(axis,float); c,s=ca.cos(q),ca.sin(q)
    for k in range(3):
        if abs(abs(axis[k])-1)<1e-12:
            s=s*axis[k]; R=ca.SX.zeros(3,3) if isinstance(q,ca.SX) else np.zeros((3,3)); a,b=(k+1)%3,(k+2)%3; R[k,k]=1; R[a,a]=c; R[b,b]=c; R[a,b]=-s; R[b,a]=s; return R
    K=skew(axis); return ca.DM(np.eye(3))+s*ca.DM(K)+(1-c)*ca.DM(K@K) if isinstance(q,ca.SX) else np.eye(3)+float(s)*K+(1-float(c))*K@K
def data(f): return f if os.path.exists(f) else DATA+os.path.basename(f)          # a file of ours: here or in data/
class Body:
    def __init__(s,file='body_w.npz'):
        b=np.load(data(file)); N=[str(x) for x in b['names']]; J={n:b['joints'][i] for i,n in enumerate(N)}; s.J=J; seg=[str(x) for x in b['seg']]; s.mass=float(b['m'].sum()); s.height=float(b['height'])
        M={n:(b['m'][i],b['c'][i],b['I'][i]) for i,n in enumerate(seg)}; F=lambda n: toS(AXES[IX[n]][0])       # F: the hinge of a knee or an elbow
        un=lambda v: v/np.linalg.norm(v)
        def frame(up,hinge): y=un(up); z=un(hinge-y*(hinge@y)); return np.c_[np.cross(y,z),y,z]
        R={n:np.eye(3) for n in('pelvis','spine_1','spine_2','chest','head')}          # how each body stands at rest, seen from where the solver calls it zero
        for sd,x in(('right','r'),('left','l')):
            k=F(sd+'_knee'); k=k if k[2]>0 else -k; e=F(sd+'_elbow'); e=e if e[2]>0 else -e
            R['thigh_'+x]=frame(J[sd+'_leg']-J[sd+'_knee'],k); R['shank_'+x]=frame(J[sd+'_knee']-J[sd+'_foot'],k); h=(J[sd+'_toe_base']-J[sd+'_foot'])*[1,0,1]; h=un(h); R['foot_'+x]=R['toes_'+x]=np.c_[h,[0,1,0],np.cross(h,[0,1,0])]
            R['upperarm_'+x]=frame(J[sd+'_arm']-J[sd+'_elbow'],e); R['forearm_'+x]=frame(J[sd+'_elbow']-J[sd+'_hand'],e)
        s.R=R; at={'pelvis':'hips','spine_1':'spine_1','spine_2':'spine_2','chest':'spine_3','head':'neck'}
        for sd,x in(('right','r'),('left','l')): at.update({'thigh_'+x:sd+'_leg','shank_'+x:sd+'_knee','foot_'+x:sd+'_foot','toes_'+x:sd+'_toe_base','upperarm_'+x:sd+'_arm','forearm_'+x:sd+'_elbow'})
        s.at=at; s.par={'pelvis':None,'spine_1':'pelvis','spine_2':'spine_1','chest':'spine_2','head':'chest'}
        for x in 'rl': s.par.update({'thigh_'+x:'pelvis','shank_'+x:'thigh_'+x,'foot_'+x:'shank_'+x,'toes_'+x:'foot_'+x,'upperarm_'+x:'chest','forearm_'+x:'upperarm_'+x})
        s.off={n:(R[p].T@(J[at[n]]-J[at[p]]) if p else J['hips']) for n,p in s.par.items()}
        s.mci={}
        for n in s.par:
            m,c,I=M[n]; 
            if n[:7]=='forearm':                        # the hand is held stiff on the forearm
                m2,c2,I2=M['hand_'+n[-1]]; mt=m+m2; ct=(m*c+m2*c2)/mt; sh=lambda m,d: m*((d@d)*np.eye(3)-np.outer(d,d)); I=I+sh(m,c-ct)+I2+sh(m2,c2-ct); m,c=mt,ct
            s.mci[n]=(m,R[n].T@(c-J[at[n]]),R[n].T@I@R[n])
        s.headjoint=J['head']-J['neck']
        s.ankle,s.sub=un(np.array([-.10501,-.17402,.97913])),un(np.array([.78718,.60475,-.12095]))   # right foot, from the OpenSim model
        # every body: list of (axis, dof, share), applied one after the other
        z,x_,y=np.eye(3)[2],np.eye(3)[0],np.eye(3)[1]; s.rot={'pelvis':[(z,D['tilt'],1),(x_,D['list'],1),(y,D['rot'],1)]}
        for i,n in enumerate(('spine_1','spine_2','chest')): s.rot[n]=[(z,6,W_EXT[i]),(x_,7,W_BEND[i]),(y,8,W_ROT[i])]
        s.rot['head']=[(z,9,1),(x_,10,1),(y,11,1)]
        for sd,f in(('r',1),('l',-1)):
            m=np.array([f,f,1]); L=LEG[sd]; A=[D[a+'_'+sd] for a in ARM]
            s.rot['thigh_'+sd]=[(z,L[0],1),(x_*f,L[1],1),(y*f,L[2],1)]; s.rot['shank_'+sd]=[(-z,L[3],1)]; s.rot['foot_'+sd]=[(s.ankle*m,L[4],1),(s.sub*m,L[5],1)]; s.rot['toes_'+sd]=[(z,L[6],1)]
            s.rot['upperarm_'+sd]=[(z,A[0],1),(x_*f,A[1],1),(y*f,A[2],1)]; s.rot['forearm_'+sd]=[(z,A[3],1)]
        s.order=list(s.par)
        # round points under the right foot, in the frame of the foot (from the ankle): x, z, centre above the sole less the radius, radius, stiffness N/m^1.5, body. Fitted (points.py) to the skin of the foot at every pitch from 28 up to 60 down, toes flat, within half a millimetre
        h=J['right_foot'][1]; t=s.off['toes_r']
        s.points=[('heel_in',(-.021,-.008),.0023,.037,8e5,'foot'),('heel_out',(-.019,.016),.0034,.042,8e5,'foot'),('side',(.059,.030),.0048,.020,5e5,'foot'),('ball_1',(.134,-.014),-.0005,.015,1.6e6,'foot'),('ball_3',(.118,.010),.0005,.018,1.2e6,'foot'),('ball_5',(.118,.033),.0010,.017,1.2e6,'foot'),('toe_1',(.169,-.014),-.0021,.0275,6e5,'toes'),('tip',(.184,-.015),.0008,.011,5e5,'toes')]
        s.touch={sd:[(nm,p+'_'+sd,np.array([x,-h+SINK+y+r,z*f])-(s.off['toes_'+sd] if p=='toes' else 0),r,K) for nm,(x,z),y,r,K,p in s.points] for sd,f in(('r',1),('l',-1))}
        s.fix={}; s.rest=s.restpose(); P=s.fk(s.rest)
        for n in s.order:                              # a knee is a hinge, the app's rest pose has a degree or two of knock-knee: what the hinges cannot do becomes a fixed turn
            if n[:5] in('shank','foot_'): p=s.par[n]; X=P[n][0]; Rp=s.R[p]; q=Rp
            else: continue
            for a,d,w in s.rot[n]: q=q@np.array(rotm(a,float(s.rest[d]*w)),float)
            s.fix[n]=q.T@s.R[n]
    def fk(s,q,num=True):
        """where every body is: turn and place in the world"""
        P={}
        for n in s.order:
            p=s.par[n]; Rp,op=P[p] if p else (np.eye(3) if num else ca.SX.eye(3),None); o=(op+Rp@s.off[n]) if p else s.off[n]+np.array(q[:3]) if num else s.off[n]+q[:3]
            for a,d,w in s.rot[n]: Rp=Rp@(rotm(a,q[d]*w) if not num else np.array(rotm(a,float(q[d]*w)),float))
            if n in s.fix: Rp=Rp@s.fix[n]
            P[n]=(Rp,o)
        return P
    def restpose(s):
        """the angles of the app's standing pose"""
        from scipy.spatial.transform import Rotation as Ro
        q=np.zeros(ND)
        for sd,f in(('r',1),('l',-1)):
            a=Ro.from_matrix(s.R['thigh_'+sd]).as_euler('ZXY'); q[LEG[sd][:3]]=a*[1,f,f]
            k=Ro.from_matrix(s.R['thigh_'+sd].T@s.R['shank_'+sd]).as_euler('ZXY'); q[LEG[sd][3]]=-k[0]
            A=s.R['shank_'+sd].T@s.R['foot_'+sd]; from scipy.optimize import least_squares
            m=np.array([f,f,1]); g=lambda v:(np.array(rotm(s.ankle*m,v[0]))@np.array(rotm(s.sub*m,v[1]))-A).ravel(); r=least_squares(g,[0,0]); q[LEG[sd][4:6]]=r.x
            a=Ro.from_matrix(s.R['upperarm_'+sd]).as_euler('ZXY'); i=[D[n+'_'+sd] for n in ARM]; q[i[:3]]=a*[1,f,f]; q[i[3]]=Ro.from_matrix(s.R['upperarm_'+sd].T@s.R['forearm_'+sd]).as_euler('ZXY')[0]
        return q
SINK=-.0005                                             # how deep the points sit under the skin, so that the skin rests on the floor when somebody stands
class Contact: mu=.8; vt=.10; soft=.0015; damp=1.2; heel=1.; near=.004          # heel: softness of the heel pad, share of the stiffness of the other points
def dynamics(B,q,v,a,C=Contact,g=9.81,force=None,stick=None):
    """What the joints must do for this movement (inverse dynamics with the floor under the feet). Returns torque per dof and a dict. force: dict r, l of 3 x 8 forces at the points, instead of the law of contact.
    stick: dict r, l of 4 numbers for feet that are held in place by conditions: sideways force over weight on the heel (x, z) and on the ball (x, z). The law of sliding friction needs a creep to give any force at all; this does not."""
    K={}; f={}; n={}; out=dict(foot={}); W={}
    for nm in B.order:                                   # outwards
        p=B.par[nm]
        if p is None: Rw=ca.SX.eye(3); w=ca.SX.zeros(3); al=ca.SX.zeros(3); ac=a[:3]+ca.DM([0,g,0]); pos=q[:3]+B.off[nm]; vel=v[:3]
        else:
            K0=K[p]; r=ca.DM(B.off[nm]); w,al=K0['w'],K0['al']; ac=K0['ac']+ca.cross(al,r)+ca.cross(w,ca.cross(w,r)); Rw=K0['R']; pos=K0['pos']+ca.mtimes(Rw,r); vel=K0['vel']+ca.cross(w,r)
        steps=[]
        for ax,d,sh in B.rot[nm]:
            R=rotm(ax,q[d]*sh); x=ca.DM(ax); w1=ca.mtimes(R.T,w); al=ca.mtimes(R.T,al)+x*(a[d]*sh)+ca.cross(w1,x)*(v[d]*sh); w=w1+x*(v[d]*sh); ac=ca.mtimes(R.T,ac); vel=ca.mtimes(R.T,vel); Rw=ca.mtimes(Rw,R); steps.append((R,ax,d,sh))
        if nm in B.fix: R=ca.DM(B.fix[nm]); w,al,ac,vel=[ca.mtimes(R.T,x) for x in(w,al,ac,vel)]; Rw=ca.mtimes(Rw,R); steps.append((R,None,0,0))
        K[nm]=dict(w=w,al=al,ac=ac,R=Rw,pos=pos,vel=vel,steps=steps)
        m,c,I=B.mci[nm]; c=ca.DM(c); I=ca.DM(I); F=m*(ac+ca.cross(al,c)+ca.cross(w,ca.cross(w,c))); f[nm]=F; n[nm]=ca.cross(c,F)+ca.mtimes(I,al)+ca.cross(w,ca.mtimes(I,w))
    grf={}; mom={}; pts={}; deep={}; skid={}
    for sd in 'rl':
        G=ca.SX.zeros(3); M=ca.SX.zeros(3); pts[sd]=[]; deep[sd]=[]; skid[sd]=0
        for i,(pn,bd,c,r,k) in enumerate(B.touch[sd]):
            b=K[bd]; c=ca.DM(c); P=b['pos']+ca.mtimes(b['R'],c); V=ca.mtimes(b['R'],b['vel']+ca.cross(b['w'],c)); ww=ca.mtimes(b['R'],b['w']); V=V+ca.cross(ww,ca.DM([0,-r,0])); dep=r-P[1]
            s=C.soft; pen=s*ca.log(1+ca.exp(dep/s)); N=k*(C.heel if pn[:4]=='heel' else 1.)*(pen+1e-8)**1.5; dv=-V[1]; N=N*(.5*(1+C.damp*dv+ca.sqrt((1+C.damp*dv)**2+.01)))
            T=C.mu*N/ca.sqrt(V[0]**2+V[2]**2+C.vt**2); Fw=ca.vertcat(-T*V[0],N,-T*V[2]); Fw=Fw if stick is None else ca.vertcat(N*stick[sd][0 if pn[:4] in('heel','side') else 2],N,N*stick[sd][1 if pn[:4] in('heel','side') else 3]); Pc=ca.vertcat(P[0],0,P[2]); Fw=Fw if force is None else force[sd][:,i]; G+=Fw; M+=ca.cross(Pc,Fw); pts[sd].append(N); deep[sd].append(dep); skid[sd]+=(V[0]**2+V[2]**2)*.5*(1+ca.tanh((dep+C.near)/.002))/len(B.touch[sd])          # speed squared of what is on the floor or less than 4 mm above it
            Fb=ca.mtimes(b['R'].T,Fw); arm=c+ca.mtimes(b['R'].T,ca.DM([0,-r,0])); f[bd]=f[bd]-Fb; n[bd]=n[bd]-ca.cross(arm,Fb)
        grf[sd]=G; mom[sd]=M
    tau=[ca.SX(0) for _ in range(ND)]
    for nm in reversed(B.order):                          # inwards
        F,N=f[nm],n[nm]
        for R,ax,d,sh in reversed(K[nm]['steps']):
            if ax is not None: tau[d]=tau[d]+sh*ca.dot(ca.DM(ax),N)
            F=ca.mtimes(R,F); N=ca.mtimes(R,N)
        p=B.par[nm]
        if p is None: tau[0]+=F[0]; tau[1]+=F[1]; tau[2]+=F[2]
        else: f[p]=f[p]+F; n[p]=n[p]+N+ca.cross(ca.DM(B.off[nm]),F)
    out.update(grf=grf,mom=mom,pts=pts,deep=deep,skid=skid,K=K); return ca.vertcat(*tau),out
