"""The fallback: muscle forces afterwards, one moment at a time (static optimisation), from a movement whose angles and joint torques are known.
Least effort (activity squared, weighted by muscle volume) that gives the joint torques; tendons do not stretch, no switching time. Cheap, works for any movement with known torques.
usage: static.py sol/x.npz [tag]   compares with the muscles of the full solution"""
import sys, time, numpy as np, casadi as ca
from scipy.optimize import lsq_linear
from look import full
from ocp import passive, MUS
from model import *
from muscles import Muscles
def solve(M,q,v,tau,cyc=None,h=30.):
    """rows of 34 angles, speeds and torques -> activity, force / strength, rest torque that no muscle gives (Nm). h: how dear a missing Nm is, one number or {joint: number}"""
    js=[j for j in range(6,ND) if j in MUS]; h=np.array([h.get(DOF[j].rsplit('_',1)[0] if DOF[j][-2:] in('_l','_r') else DOF[j],h['']) if isinstance(h,dict) else h for j in js])/20; vw=np.maximum(M.vol/M.vol.mean(),.3); vw=vw/vw.mean(); A_=[];F_=[];R_=[]
    for x,y,t in zip(q,v,tau):
        L,A=M.geometry(x); L=np.array(L,float); R=np.zeros((ND,M.n)); 
        for k,j,r in A: R[j,k]+=float(r)
        V=-(R.T@y); lt=M.lts*1.02; p=np.maximum(L-lt,.2*M.lopt); w=M.lopt*np.sin(M.alpha); lM=np.hypot(p,w); c=p/lM; n=lM/M.lopt; vn=np.clip(V*c/(M.vmax*M.lopt),-.95,.95); d1,d2,d3,d4=M.d; z=d2*vn+d3
        fl=sum(b1*np.exp(-.5*((n-b2)/(b3+b4*n))**2) for b1,b2,b3,b4 in(M.a1,M.a2,M.a3)); fv=np.maximum(d1*np.log(z+np.sqrt(z*z+1))+d4,0); fp=np.minimum(np.maximum((np.exp(M.kpe*(n-1)/M.e0)-np.exp(M.kpe*(.2-1)/M.e0))/(np.exp(M.kpe)-1),0),1)
        gain=fl*fv*c; pas=np.array([float(passive(DOF[j],x[j],y[j])) for j in js]); b=t[js]-pas-R[js]@(fp*c*M.fmax); G=R[js]*(gain*M.fmax)
        s=lsq_linear(np.r_[h[:,None]*G,np.diag(np.sqrt(vw))],np.r_[h*b,np.zeros(M.n)],bounds=(.01,1),method='bvls' if 0 else 'trf',tol=1e-6); A_.append(s.x); F_.append(gain*s.x+fp*c); R_.append(b-G@s.x)
    return np.array(A_),np.array(F_),np.array(R_)
if __name__=='__main__':
    d=np.load(sys.argv[1],allow_pickle=True); M=Muscles(str(d['mus'])); t,T,q,v,a,act,F,o=full(d,M); t0=time.time(); A,Fr,R=solve(M,q,v,o['tau']); sec=time.time()-t0
    print('%d moments in %.1f s; torque no muscle could give: largest %.1f Nm, rms %.2f Nm'%(len(q),sec,abs(R).max(),np.sqrt((R**2).mean())))
    big=[i for i in range(M.n//2) if Fr[:,i].max()-Fr[:,i].min()>.05 or F[:,i].max()-F[:,i].min()>.05]; cc=lambda x,y:np.corrcoef(x,y)[0,1]
    print('muscle       force: r, largest ours / fallback    activity: r')
    for i in big: print(M.names[i].ljust(12),'%5.2f   %.2f / %.2f     %5.2f'%(cc(F[:,i],Fr[:,i]),F[:,i].max(),Fr[:,i].max(),cc(act[:,i],A[:,i])))
    w=M.fmax[big]; print('median r of the forces %.2f, of the activities %.2f, all forces together r %.2f'%(np.median([cc(F[:,i],Fr[:,i]) for i in big]),np.median([cc(act[:,i],A[:,i]) for i in big]),cc((F[:,big]*w).ravel(),(Fr[:,big]*w).ravel())))
