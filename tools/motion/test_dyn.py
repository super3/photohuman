import numpy as np, casadi as ca, sys, time
from model import *
import model as M
np.set_printoptions(precision=2,suppress=True,linewidth=200)
B=Body(DATA+'body_w.npz'); print('mass',B.mass,'sum',sum(m for m,_,_ in B.mci.values()))
print('rest angles (deg)'); print({n:round(float(np.degrees(x)),1) for n,x in zip(DOF,B.rest) if abs(x)>1e-3})
# rest pose joints come back?
P=B.fk(B.rest); print('joints of the rest pose, error mm',max(np.abs(P[n][1]-B.J[B.at[n]]).max() for n in B.order)*1e3,'fixed turns deg',{n:round(float(np.degrees(np.arccos((np.trace(R)-1)/2))),2) for n,R in B.fix.items()})
q=ca.SX.sym('q',ND);v=ca.SX.sym('v',ND);a=ca.SX.sym('a',ND); t=time.time(); tau,o=dynamics(B,q,v,a); f=ca.Function('f',[q,v,a],[tau,o['grf']['r'],o['mom']['r'],o['grf']['l'],o['mom']['l'],ca.vertcat(*o['pts']['r'])]); print('nodes',f.n_instructions(),'s',time.time()-t)
# Newton check: total momentum change = outer forces, with places found by a separate path (fk + finite differences)
rng=np.random.default_rng(0); q0=B.rest+rng.normal(0,.3,ND); q0[1]=.3; v0=rng.normal(0,1,ND); a0=rng.normal(0,3,ND); h=1e-4
def mom(t):
    e=1e-6; f=lambda u:{n:(R,o+R@B.mci[n][1]) for n,(R,o) in B.fk(q0+v0*u+a0*u*u/2).items()}; A,C=f(t-e),f(t+e); X=f(t); p=np.zeros(3);L=np.zeros(3)
    for n in B.order:
        m,_,I=B.mci[n]; vc=(C[n][1]-A[n][1])/2/e; W=(C[n][0]-A[n][0])/2/e@X[n][0].T; w=np.array([W[2,1]-W[1,2],W[0,2]-W[2,0],W[1,0]-W[0,1]])/2; p+=m*vc; L+=np.cross(X[n][1],m*vc)+X[n][0]@I@X[n][0].T@w
    return p,L
(p1,L1),(p2,L2)=mom(-h),mom(h); dp=(p2-p1)/2/h; dL=(L2-L1)/2/h
t_,gr,mr,gl,ml,_=[np.array(x).ravel() for x in f(q0,v0,a0)]
com=sum(m*(R@c+o_) for (m,c,I),(R,o_) in zip([B.mci[n] for n in B.order],[B.fk(q0)[n] for n in B.order]))
need=dp+np.array([0,B.mass*9.81,0])-gr-gl; print('force the root must give',need,'model',t_[:3])
# moment about the world origin: root force acts at pelvis origin
o0=B.fk(q0)['pelvis'][1]; needM=dL+np.cross(com,[0,9.81,0])-mr-ml-np.cross(o0,need)
z=np.eye(3); R1=np.array(rotm(z[2],q0[3])); R2=R1@np.array(rotm(z[0],q0[4])); print('moment about the pelvis axes',[needM@z[2],needM@R1[:,0],needM@R2[:,1]],'model',t_[3:6])
# standing: settle the height
from scipy.optimize import brentq
def up(y): q1=B.rest.copy(); q1[1]=y; return float(f(q1,np.zeros(ND),np.zeros(ND))[1][1]+f(q1,np.zeros(ND),np.zeros(ND))[3][1])-B.mass*9.81
y=brentq(up,-.02,.02); q1=B.rest.copy(); q1[1]=y; r=f(q1,np.zeros(ND),np.zeros(ND)); print('standing sinks by mm',y*1e3,'floor right',np.array(r[1]).ravel(),'points',np.array(r[5]).ravel())
print('torques standing',{n:round(float(x),1) for n,x in zip(DOF,np.array(r[0]).ravel()) if abs(x)>.2}); print('root moment shows how far the weight is before the ankles: x com',float((sum(m*(R@c+o_) for (m,c,I),(R,o_) in zip([B.mci[n] for n in B.order],[B.fk(q1)[n] for n in B.order]))/B.mass)[0]),'ankle',B.J['right_foot'][0])
