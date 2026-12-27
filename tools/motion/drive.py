"""What every solve shares: limits, first guess (or an older solution), the call of the optimiser, saving, and a short report."""
import sys, os, numpy as np, casadi as ca
from ocp import *
from scipy.interpolate import CubicSpline, PchipInterpolator
rad=np.radians
TX=dict(tx=(-.4,1.4),ty=(-.7,.4),tz=(-.3,.3),tilt=(-1.2,.6),list=(-.6,.6),rot=(-.5,.5),neck_ext=(-.7,.9),neck_bend=(-.6,.6),neck_rot=(-.5,.5),arm_flex=(-1.3,3.),arm_add=(-3.1,.6),arm_rot=(-1.6,1.6),elbow=(.03,2.4))
def side(n): return n[:-2] if n[-2:] in('_r','_l') else n
def args():
    """intervals out.npz [start.npz] [key=value ...]"""
    a=sys.argv[1:]; kv=dict(x.split('=') for x in a if '=' in x); f=[x for x in a if '=' not in x]; return f,kv,(lambda k,d: type(d)(kv[k]) if k in kv else d)
def preview(out,t,Q):
    """the guide alone as a file for mesh.py (key guide=1): look at it before solving"""
    import json; from export import rigpose; B=Body(); P={}; R=[]
    for q in Q: J,r=rigpose(B,q); [P.setdefault(k,[]).append(v.tolist()) for k,v in J.items()]; R.append(r.tolist())
    json.dump(dict(person=dict(sliders=dict(figure=-1.)),frames=len(t),time=t.tolist(),loops=False,pose=P,root=R),open(out,'w')); print(out)
class Drive:
    def __init__(s,pt,N,T,mesh=None,low=.03,rate=6.,help=60.,vmax=20.,amax=600.,lim={},dF=20.):
        """low: least activity of every muscle; rate: most a muscle may be switched up or down in a second; help: torque that may come from nowhere (Nm), for the way there: the solution must not use it"""
        s.pt=pt; s.pr=pr=Problem(pt,N,1,mesh); s.nq,s.nm,s.nz=pt.nq,pt.nm,pt.nz; sl=pt.sl; s.T=T; s.tau=pr.tau(); lo=np.zeros(s.nz); hi=np.zeros(s.nz)
        for i,j in enumerate(pt.fd): k=side(DOF[j]); x=lim.get(k); x=TX.get(k) if x is None else x; lo[i],hi[i]=rad(np.array(STOP[k])+[-12,12]) if x is None else x
        for k,x in(('v',vmax/SV),('a',amax/SA),('dF',dF),('e',help/SE),('s',.5)): lo[sl[k]],hi[sl[k]]=-x,x
        lo[sl['act']],hi[sl['act']]=low,1; lo[sl['F']],hi[sl['F']]=0,1.8; s.lo,s.hi=lo,hi; s.lb=np.full(pr.n,-np.inf); s.ub=np.full(pr.n,np.inf); s.lb[0]=s.ub[0]=T
        s.lb[pr.oZ:]=np.tile(lo,pr.P); s.ub[pr.oZ:]=np.tile(hi,pr.P); s.lb[pr.oU:pr.oZ]=-rate/5.; s.ub[pr.oU:pr.oZ]=rate/5.; o=pr.o0; s.lb[o:o+pr.nx0]=lo[pr.st]; s.ub[o:o+pr.nx0]=hi[pr.st]; pr.special=[]
    def guess(s,cs=None,old=None,a0=.08):
        """cs: spline of the solved angles over the seconds; old: file of an earlier solution (other speed, other mesh)"""
        pr,sl,nq,nm=s.pr,s.pt.sl,s.nq,s.nm; t=s.tau*s.T
        if old is None:
            Z=np.zeros((pr.P,s.nz)); Z[:,sl['q']]=cs(t); Z[:,sl['v']]=cs(t,1)/SV; Z[:,sl['a']]=cs(t,2)/SA; Z[:,sl['act']]=a0; Z[:,sl['F']]=a0; x0=np.r_[cs(0),cs(0,1)/SV,np.full(nm,a0),np.full(nm,a0)]
        else:
            d=np.load(old,allow_pickle=True); x0=d['x0']; To=float(d['x'][0]) if 'x' in d.files else float(d['s_T']); tt=np.r_[0,d['tau']]; X=np.r_[x0[None],d['Z'][:,pr.st]]; Z=np.array([np.interp(s.tau,d['tau'],c) for c in d['Z'].T]).T; Z[:,pr.st]=np.array([np.interp(s.tau,tt,c) for c in X.T]).T; f=To/s.T
            if len(d['tau'])==len(s.tau) and abs(d['tau']-s.tau).max()<1e-9: Z=d['Z'].copy()
            Z[:,sl['v']]*=f; Z[:,sl['a']]*=f*f; Z[:,sl['dF']]*=f; x0=x0.copy(); x0[nq:2*nq]*=f
        s.fill(x0,Z)
    def fill(s,x0,Z):
        pr,nm,o=s.pr,s.nm,s.pr.o0; Z=np.clip(Z,s.lo+1e-4,s.hi-1e-4); x=np.zeros(pr.n); x[0]=s.T; x[pr.oZ:]=Z.ravel(); x[o:o+pr.nx0]=np.clip(x0,s.lb[o:o+pr.nx0],s.ub[o:o+pr.nx0]); x=np.clip(x,s.lb,s.ub)
        A=np.r_[x[o:o+pr.nx0][None,-nm:],Z[2::3][:,s.pt.sl['act']]] if nm else np.zeros((pr.N+1,0)); x[pr.oU:pr.oZ]=np.clip((np.diff(A,axis=0)/(s.T*pr.w[:,None]/pr.N)/5.).ravel(),s.lb[pr.oU:pr.oZ],s.ub[pr.oU:pr.oZ]); s.x0=x
    def loop(s,perm=None,sign=None,ahead=0.):
        """ends as it began; with perm and sign (mirror image), and so many metres further on"""
        pr,nq,nm=s.pr,s.nq,s.nm; a,b=pr.state(0),pr.state(pr.N); R=[];C=[];V=[]; n=0
        P=[(np.arange(nq),np.ones(nq))]*2+[(np.arange(nm),np.ones(nm))]*2 if perm is None else [(perm,sign)]*2+[(s.pt.M.swap,np.ones(nm))]*2
        for (p,f),off in zip(P,(0,nq,2*nq,2*nq+nm)): k=len(p); R+=[n+np.arange(k)]*2; C+=[b[off:off+k],a[off+p]]; V+=[np.ones(k),-f]; n+=k
        c=np.zeros(n); c[0]=ahead; pr.linear(np.concatenate(R),np.concatenate(C),np.concatenate(V),c,c); s.lb[a[0]]=s.ub[a[0]]=0
    def pin(s,k,state,only=None):
        """state at interval border k (0 or N) is given: exactly this"""
        i=s.pr.state(k); m=np.arange(len(i)) if only is None else only; s.lb[i[m]]=s.ub[i[m]]=state[m]
    def solve(s,Q,W,PX=None,iter=300,obj=None,mu=None,polish=False,out=None,**keep):
        pr,pt,nq=s.pr,s.pt,s.nq; P=np.zeros((pr.P,pt.np)); P[:,:nq]=Q; P[:,nq:2*nq]=W; P[:,2*nq]=1
        if PX is not None: P[:,2*nq+1:]=PX
        pr.build(); s.x0=np.clip(s.x0,s.lb,s.ub); f,g=pr.Fv(s.x0,P.ravel()); g=np.array(g).ravel(); print('start: cost %.4g, largest miss %.3g'%(float(f),np.maximum(np.maximum(pr.lbg-g,g-pr.ubg),0).max()),flush=True)
        o={'ipopt.max_iter':iter,'ipopt.obj_scaling_factor':obj or (1000. if polish else 1.)}
        if polish: o.update({'ipopt.mu_init':mu or 1e-3,'ipopt.mu_strategy':'monotone'})
        x,_=pr.solve(s.x0,P.ravel(),s.lb,s.ub,o); d=pr.series(x); o=pr.o0; g=np.array(pr.Fv(x,P.ravel())[1]).ravel(); miss=np.maximum(np.maximum(pr.lbg-g,g-pr.ubg),0); s.miss=float(miss.max())
        s.d=dict(x=x[:1],x0=x[o:o+pr.nx0],Z=x[pr.oZ:].reshape(pr.P,s.nz),tau=pr.tau(),mesh=pr.w,fd=pt.fd,mode=pt.mode,info=str(pr.info),miss=s.miss,names=pt.M.names,guide=Q,guidew=W,body=keep.pop('body','body_w.npz'),mus=keep.pop('mus','muscles.npz'),**keep,**{'s_'+k:v for k,v in d.items()})
        if out: np.savez_compressed(out,**s.d)
        nc=pt.nc
        if s.miss>1e-3: w=np.argsort(-miss)[:10]; print('worst misses:',[(('t=%.2f row %d'%(s.tau[i//nc]*s.T,i%nc)) if i<pr.P*nc else 'between points %d'%(i-pr.P*nc),round(float(miss[i]),3)) for i in w])
        A=d['act']; u=np.abs(np.diff(np.r_[s.d['x0'][None,-s.nm:],A[2::3]],axis=0)/(s.T*pr.w[:,None]/pr.N)).max() if s.nm else 0
        print('T %.3f s, cost %.5f, miss %.1e; largest help %.1f Nm; fastest switching %.1f a second; most active %s'%(x[0],pr.info['f'],s.miss,np.abs(d['e']).max(),u,', '.join('%s %.2f'%(pt.M.names[pt.mi[i]],A[:,i].max()) for i in np.argsort(-A.max(0))[:6]) if s.nm else '')); return s.d
