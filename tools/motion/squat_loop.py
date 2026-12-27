"""One squat of a series: the arms stay stretched forwards, it ends exactly as it began, and the feet are held where they stand (conditions, no creeping friction). 3.8 s: 1.6 down, 1.6 up, 0.6 standing, as in the recording.
usage: squat.py intervals out.npz [start.npz] [key=value ...]"""
import sys, numpy as np, casadi as ca
from ocp import *
from scipy.interpolate import CubicSpline
rad=np.radians
def ease(t,a,b): x=np.clip((t-a)/(b-a),0,1); return x**3*(10-15*x+6*x*x)
DEEP=dict(tilt=-20,lumbar_ext=-2,neck_ext=16,hip_flex=99,hip_add=-10,hip_rot=-4,knee=115,ankle=38,subtalar=0,mtp=0)       # deepest point, degrees (guide, softly): hip, knee and ankle after the average of 12 people (Scherpereel et al. 2023, CC BY 4.0), the trunk our own choice
TRUNK=dict(tilt=2.5,lumbar_ext=2.5)       # how closely the trunk follows the guide, degrees: with 12 as for the others it folded 53 degrees forwards (27 December)
T0=dict(T=3.8,arms=(-2.,-1.),down=(.3,1.9),up=(1.9,3.5),armsdown=(9.,10.))
def guide(B,pt,t,armf=88):
    """what the movement should roughly look like; sd says how roughly"""
    s=ease(t,*T0['down'])-ease(t,*T0['up']); a=ease(t,*T0['arms'])-ease(t,*T0['armsdown']); Q=np.zeros((len(t),pt.nq)); W=np.zeros_like(Q)
    for i,j in enumerate(pt.fd):
        n=DOF[j]; k=n[:-2] if n[-2:]=='_r' else n; r=B.rest[j]
        if k in DEEP: Q[:,i]=r+s*(rad(DEEP[k])-r); W[:,i]=1/rad({'hip_add':6,'hip_rot':6,'mtp':6,'subtalar':6,**TRUNK}.get(k,12))**2
        elif k=='arm_flex': Q[:,i]=r+a*(rad(armf)-r)          # measured against the room, not the trunk: see extra()
        elif k=='elbow': Q[:,i]=r+a*(rad(6)-r); W[:,i]=1/rad(4)**2
        elif k in('arm_add','arm_rot'): Q[:,i]=r+a*(rad(-2 if k=='arm_add' else 0)-r); W[:,i]=1/rad(4)**2
    return Q,W,s
FOOT=[0,0,0,0]
def extra(s,q,v,a,o,tau,p):
    """the arms stay level whatever the trunk does; heels and balls of the feet stay on the floor"""
    i=list(s.fd).index(D['arm_flex_r']); l=.02*((q[D['arm_flex_r']]+q[D['tilt']]+q[D['lumbar_ext']]-p[i])/rad(3))**2; n=o['deep']['r']; f=o['K']['foot_r']; away=[(f['pos'][0]-FOOT[0])/.002,(f['pos'][2]-FOOT[2])/.002,(f['R'][2,0]-FOOT[3])/.01]; return l+.02*sum(((n[i]-.0015)/.004)**2 for i in (0,1,3,5))+.05*sum(x*x for x in away),[],[]      # the feet are held by a price (2 mm, half a degree), not by conditions: with these IPOPT ran into a corner (first try, 27 December: largest miss still 7.6 after 115 rounds)
def start(B,pt,Q):
    """hips where the feet stay in place"""
    Q=Q.copy(); f0=B.J['right_foot']; ix,iy=[list(pt.fd).index(k) for k in(0,1)]
    for r in Q:
        r[ix]=r[iy]=0; j=[list(pt.fd).index(D[k]) for k in('tilt','hip_flex_r','knee_r','ankle_r')]; b=B.rest; r[j[3]]=b[D['ankle_r']]+b[D['hip_flex_r']]-b[D['knee_r']]-(r[j[0]]+r[j[1]]-r[j[2]])      # soles flat
        q=pt.S@r; P=B.fk(q); d=f0-P['foot_r'][1]; r[ix],r[iy]=d[0],d[1]
    return Q
def cyc(t,T,Y): return CubicSpline(t,Y,bc_type='natural')
if __name__=='__main__':
    N=int(sys.argv[1]); out=sys.argv[2]; rest=sys.argv[3:]; kv=dict(a.split('=') for a in rest if '=' in a); ini=[a for a in rest if '=' not in a]
    B=Body(kv.get('body','data/body_w.npz')); M=Muscles(kv.get('mus','data/muscles.npz')); W=dict(act=float(kv.get('act',1)),vol=float(kv.get('vol',1)),dF=.002,acc=float(kv.get('acc',.05)),e=float(kv.get('e',1)),arm=.1,pas=.05,track=float(kv.get('track',.02)),head=.05,headrate=.01)
    P0=B.fk(B.rest); FOOT[:]=list(B.J['right_foot'])+[float(P0['foot_r'][0][2,0])]; pt=Point(B,M,'sym',None,W,extra=extra,stick=True); pr=Problem(pt,N,int(kv.get('threads',2))); T=T0['T']; t=pr.tau()*T; nq,nm,nz=pt.nq,pt.nm,pt.nz
    Q,Wt,s=guide(B,pt,t); Q0=start(B,pt,Q); fine=np.linspace(0,T,400); Qf,_,_=guide(B,pt,fine); Qf=start(B,pt,Qf); cs=CubicSpline(fine,Qf,bc_type='clamped')
    x0=np.zeros(pr.n); lb=np.full(pr.n,-np.inf); ub=np.full(pr.n,np.inf); sl=pt.sl; x0[0]=T; lb[0]=ub[0]=T
    lo=np.zeros(nz); hi=np.zeros(nz)
    for i,j in enumerate(pt.fd):
        n=DOF[j]; k=n[:-2] if n[-2:]=='_r' else n
        a,b=dict(tx=(-.4,.4),ty=(-.7,.1),tilt=(-1.2,.6),neck_ext=(-.6,.9),arm_flex=(-.8,2.6),arm_add=(-1.,.6),arm_rot=(-1,1),elbow=(0,2.)).get(k) or rad(np.array(STOP[k])+[-12,12]); lo[i],hi[i]=a,b
    lo[sl['v']],hi[sl['v']]=-10/SV,10/SV; lo[sl['a']],hi[sl['a']]=-150/SA,150/SA; lo[sl['act']],hi[sl['act']]=.01,1; lo[sl['F']],hi[sl['F']]=0.,1.8; lo[sl['dF']],hi[sl['dF']]=-10,10; r=float(kv.get('help',60)); lo[sl['e']],hi[sl['e']]=-r/SE,r/SE; lo[sl['s']],hi[sl['s']]=-.5,.5
    lb[pr.oZ:]=np.tile(lo,pr.P); ub[pr.oZ:]=np.tile(hi,pr.P); lb[pr.oU:pr.oZ]=-20/5.; ub[pr.oU:pr.oZ]=70/5.; o=pr.o0; lb[o:o+pr.nx0]=np.r_[lo[pr.st]]; ub[o:o+pr.nx0]=np.r_[hi[pr.st]]
    Z=np.zeros((pr.P,nz)); Z[:,sl['q']]=cs(t); Z[:,sl['v']]=cs(t,1)/SV; Z[:,sl['a']]=cs(t,2)/SA; Z[:,sl['act']]=.08; Z[:,sl['F']]=.08
    if ini:
        old=np.load(ini[0]); To=old['x'][0]; n0=old['Z'].shape[0]; tt=np.r_[0,old['tau']]; full=np.r_[old['x0'][None],old['Z'][:,pr.st]]; X=CubicSpline(tt,full)(pr.tau()); Z=np.array([np.interp(pr.tau(),old['tau'],c) for c in old['Z'].T]).T; Z[:,pr.st]=X; s0=old['x0']
    else: s0=np.r_[cs(0),np.zeros(nq),np.full(nm,.08),np.full(nm,.08)]
    Z=np.clip(Z,lo+1e-4,hi-1e-4); x0[pr.oZ:]=Z.ravel(); x0[o:o+pr.nx0]=s0; A=np.r_[s0[None,-nm:],Z[2::3][:,sl['act']]]; x0[pr.oU:pr.oZ]=(np.diff(A,axis=0)/(T/N)/5.).ravel()
    # begins and ends standing still, with the same muscles at work
    a=pr.state(0); b=pr.state(N); pr.linear(np.r_[np.arange(pr.nx0),np.arange(pr.nx0)],np.r_[a,b],np.r_[np.ones(pr.nx0),-np.ones(pr.nx0)],np.zeros(pr.nx0),np.zeros(pr.nx0))
    lb[a[nq:2*nq]]=ub[a[nq:2*nq]]=0; lb[a[0]]=ub[a[0]]=0
    kn=list(pt.fd).index(D['knee_r'])
    for k in np.where(s>.9)[0]: lb[pr.iz(k,kn)]=rad(float(kv.get('knee',114)))-(rad(DEEP['knee'])-B.rest[D['knee_r']])*(1-s[k])-rad(1)     # this deep at least, along the whole bottom (one single moment made a spike there)
    P=np.zeros((pr.P,pt.np)); P[:,:nq]=Q; P[:,nq:2*nq]=Wt; P[:,2*nq]=1
    pr.build(); print('start: cost %s, largest miss %.3g'%tuple((lambda f,g:(float(f),np.maximum(np.maximum(pr.lbg-np.array(g).ravel(),np.array(g).ravel()-pr.ubg),0).max()))(*pr.Fv(x0,P.ravel()))),flush=True)
    opt={'ipopt.max_iter':int(kv.get('iter',300))}
    opt['ipopt.obj_scaling_factor']=float(kv.get('obj',1000 if ini else 1))          # loose from nothing, tight when polishing
    if ini: opt.update({'ipopt.mu_init':1e-3,'ipopt.mu_strategy':'monotone'})
    x,lam=pr.solve(x0,P.ravel(),lb,ub,opt); d=pr.series(x); np.savez(out,x=x,x0=x[o:o+pr.nx0],Z=x[pr.oZ:].reshape(pr.P,nz),tau=pr.tau(),fd=pt.fd,mode='sym',info=str(pr.info),weights=str(W),names=M.names,guide=Q,body=kv.get('body','data/body_w.npz'),mus=kv.get('mus','data/muscles.npz'),**{'s_'+k:v for k,v in d.items()})
    f_,g_=pr.Fv(x,P.ravel()); g_=np.array(g_).ravel(); viol=np.maximum(np.maximum(pr.lbg-g_,g_-pr.ubg),0); w=np.argsort(-viol)[:12]; nc=pt.nc; names=['root x','root y','tilt']+[DOF[j] for j in pt.fd if j in MUS]+['muscle '+M.names[i] for i in pt.mi]+['ineq %d'%i for i in range(pt.nin)]
    if viol.max()>1e-3: print('worst misses:',[(('t=%.2f '%t[i//nc]+names[i%nc]) if i<pr.P*nc else 'collocation/linear %d'%(i-pr.P*nc),round(float(viol[i]),3)) for i in w])
    print('largest help Nm',np.abs(d['e']).max(0).round(1),[DOF[j] for j in pt.em])
