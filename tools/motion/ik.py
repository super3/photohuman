"""Start guesses that already stand properly: bends a rough movement as little as possible until the feet are where they should be.
feet(B,Q,stand): stand[sd] = list of (point name, share of time it must rest 0..1 per row, place or None)."""
import numpy as np
from scipy.optimize import least_squares
from model import *
USE=[0,1,2,3,4,5]+LEG['r']+LEG['l']
def limits():
    from ocp import STOP; lo=np.full(ND,-9.); hi=np.full(ND,9.)
    for i,n in enumerate(DOF):
        k=n[:-2] if n[-2:] in('_r','_l') else n
        if k in STOP: lo[i],hi[i]=np.radians(np.array(STOP[k])+[1,-1])
    return lo[USE],hi[USE]
def points(B,q):
    F=B.fk(q); return {sd:{n:(F[bd][0]@c+F[bd][1]-np.array([0,r,0])) for n,bd,c,r,_ in B.touch[sd]} for sd in 'rl'}
def com(B,q):
    F=B.fk(q); return sum(B.mci[n][0]*(F[n][0]@B.mci[n][1]+F[n][1]) for n in B.order)/B.mass
def feet(B,Q,on,place,smooth=3e-3,deep=-.0025,mass=None):
    """on[sd][name]: weight 0..1 per row that this point rests on the floor; place[sd]: name -> (x,z) it then has. Otherwise it must stay above the floor."""
    out=Q.copy(); last=Q[0].copy(); lo,hi=limits()
    for i in range(len(Q)):
        g=Q[i]; w=np.array([.02,.02,.02]+[.10]*3+[.12,.08,.10,.12,.12,.10,.12]*2)
        def res(x):
            q=g.copy(); q[USE]=x; P=points(B,q); r=[(x-g[USE])/w*.3,(x-last[USE])/w*(.1 if i else 0),np.maximum(x-hi,0)/.01,np.maximum(lo-x,0)/.01]
            for sd in 'rl':
                for n,p in P[sd].items():
                    o=on[sd].get(n,np.zeros(len(Q)))[i]
                    r.append([o*(p[1]-deep)/.0004,(1-o)*min(p[1]-.004*(1-o),0)/.0006]); pl=place[sd].get(n); pl=pl[i] if pl is not None and np.ndim(pl)==2 else pl
                    if pl is not None and o>0: r.append([o*(p[0]-pl[0])/.002,o*(p[2]-pl[1])/.002])
            if mass is not None: r.append((com(B,q)[[0,2]]-mass[i])/.002)          # the centre of mass goes where balance wants it
            return np.concatenate([np.ravel(a) for a in r])
        s=least_squares(res,g[USE],method='trf',max_nfev=60,x_scale=w,xtol=1e-5,ftol=1e-5); out[i,USE]=s.x; last=out[i]
    return out
