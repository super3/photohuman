"""Fits the round contact points under the foot (model.py) to the skin of our own foot: the lowest height at every pitch and roll, toes flat on the floor while the heel rises and up to 20 degrees off it. Prints how well the present ones fit, then better ones."""
from app import *; from model import Body, SINK, LEG, rotm
from scipy.optimize import least_squares
B=Body(); P,J=shape(dict(figure=-1.)); f=IX['right_foot']; tb=IX['right_toe_base']; own=(np.isin(SKI,[f,tb])*SKW).sum(1); V=np.where(own>.9)[0]; A=J[f]; Rf=B.R['foot_r']; h=A[1]
# app axes: rows; solver frame of the foot
Csa=np.array([[0,0,1],[0,1,0],[-1,0,0]],float) # app -> solver
def skinfoot(p,roll,m):
    """foot turned (toes up by p, sole inwards by roll) about the ankle, toes turned up by m; skin in solver axes from the ankle, foot heading along x"""
    Rx=np.array(rotm([1,0,0],np.radians(roll)),float); Rz=np.array(rotm([0,0,1],np.radians(p)),float); G=Rz@Rx              # in the frame of the foot
    Ga=Csa.T@Rf@G@Rf.T@Csa; Tt=Csa.T@Rf@np.array(rotm([0,0,1],np.radians(m)),float)@Rf.T@Csa
    T=np.tile(np.eye(4),(len(NAMES)+len(HELP),1,1)); a=np.eye(4); a[:3,:3]=Ga; a[:3,3]=A-Ga@A; T[f]=a; b=np.eye(4); b[:3,:3]=Tt; b[:3,3]=J[tb]-Tt@J[tb]; T[tb]=a@b
    for i,hh in enumerate(HELP):
        T[len(NAMES)+i]=a
    X=skin(P[V],SKI[V],SKW[V],T)-A; return toS(X)@Rf,G,np.array(rotm([0,0,1],np.radians(m)),float)
C=[(p,r,min(max(-p,0),45)) for p in(28,22,16,10,5,2,0,-3,-6,-10,-15,-20,-26,-32,-40,-50,-60) for r in(-6,0,6)]+[(p,r,-p+e) for p in(-6,-15,-26,-40) for r in(-5,5) for e in(-20,-10,10)]
S=[skinfoot(*c) for c in C]; reg=toS(P[V]-A)@Rf; heel=reg[:,0]<.03; ball=(reg[:,0]>.08)&(reg[:,0]<.145); toe=reg[:,0]>.15
low=[[X[k][:,1].min() for k in(heel,ball,toe)] for X,_,_ in S]; low=np.array(low); t=B.off['toes_r']
def model(PT):
    o=[]
    for (p,r,m),(X,G,M) in zip(C,S):
        y=[]
        for n,x,z,yy,rr,b in PT:
            c=np.array([x,-h+yy+rr,z]); c=G@c if b=='foot' else G@(t+M@(c-t)); y.append(c[1]-rr)
        o.append([min(y[0],y[1]),min(y[2:6]),min(y[6:])])
    return np.array(o)
PT0=[(n,x,z,y,r,b) for n,(x,z),y,r,K,b in B.points]
def show(PT,tag):
    m=model(PT); print(tag); i=[k for k,c in enumerate(C) if c[1]==0]; print(' pitch',[C[k][0] for k in i]); print(' lowest skin (mm)',(low[i].min(1)*1e3+h*1e3).round(1)); print(' lowest point',(m[i].min(1)*1e3+h*1e3).round(1)); print(' skin below points',((m.min(1)-low.min(1))[i]*1e3).round(1)); print(' heel',((m-low)[i,0]*1e3).round(1)[:9],'ball',((m-low)[i,1]*1e3).round(1),'toe',((m-low)[i,2]*1e3).round(1))
show(PT0,'now')
def un(v): return [(n,v[4*i],v[4*i+1],v[4*i+2],v[4*i+3],b) for i,(n,_,_,_,_,b) in enumerate(PT0)]
v0=np.array([[x,z,y,r] for n,x,z,y,r,b in PT0]).ravel()
def res(v):
    m=model(un(v)); e=(m-low)*1e3; near=np.array([abs(c[0])<=6 for c in C]); w=np.r_[e.min(1)*0]; return np.r_[(m.min(1)-low.min(1))*1e3*1.0,(e[near][:,:2].ravel())*.5,((v-v0)/np.tile([.006,.006,.002,.006],8))*.3]
r=least_squares(res,v0,diff_step=1e-4,x_scale=np.tile([.01,.01,.002,.01],8)); PT=un(r.x); show(PT,'fitted'); [print(p[0],np.round(p[1:5],4),p[5]) for p in PT]
