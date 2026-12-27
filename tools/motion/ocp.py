"""HOW IT ALL FITS TOGETHER
  setup:  uv venv venv; pip install casadi numpy scipy matplotlib   (sample.py alone also needs opensim==4.6)
  1 body.py      our rig and skin -> joints, masses, inertias (data/body_w.npz)
  2 sample.py    OpenSim leg muscles -> lengths and lever arms in 4096 poses (data/legs_raw.npz)
  3 muscles.py   fit them, add ten trunk muscles (data/muscles.npz)
  4 squat.py / walk.py (also run=1) / free.py lunge    solve -> sol/*.npz. From nothing with obj=1 (default), then polish with the result as start (obj=1000 is the default then):
      squat.py 20 sol/a.npz vol=0 ; squat.py 20 sol/squat.npz sol/a.npz
      walk.py 14 sol/a.npz vol=0 ; walk.py 14 sol/b.npz sol/a.npz land=.3 cap=1 ; walk.py 24 sol/walk.npz sol/b.npz vt=.05 land=.3 cap=1
      walk.py 14 sol/a.npz run=1 speed=2.5 T=.371 Tmin=.36 Tmax=.385 half=.025 width=.003 ; the same with sol/a.npz as start -> sol/run.npz
      (squat and walk were run twice from nothing and gave the same result, the run once; free.py did not find a lunge from nothing)
  5 static.py    muscles afterwards, for any movement with known torques
    balance.py   the way for lunges, steps, push-ups: balance.py lunge 75 sol/lunge.npz
  6 compare_*.py numbers and plots against published averages; look.py stick figures; export.py the file for the app; mesh.sh the file on our own skin

Movement and muscles in one problem: direct collocation (Radau, 3 points per interval), handed to IPOPT with exact first and second derivatives.
Every point in time has the same small functions (SX); this file puts them together into the big sparse matrices."""
import time, numpy as np, scipy.sparse as sp, casadi as ca
from model import *
from muscles import Muscles
SQ,SV,SA,SF,SDF,SE=1.,5.,50.,1.,10.,10.                    # what one unit of a variable means: rad (m), rad/s, rad/s2, share of strength, 1/s, Nm of help
TA,TD=.015,.060                                          # a muscle switches on in 15 ms, off in 60 ms
MUS=LUM+LEG['r']+LEG['l']                                 # joints moved by muscles
# how far joints go before ligaments hold them, degrees, and how stiff they then are (own estimate after usual ranges of motion)
STOP=dict(hip_flex=(-14,118),hip_add=(-38,22),hip_rot=(-38,38),knee=(1,138),ankle=(-45,38),subtalar=(-22,22),mtp=(-35,60),lumbar_ext=(-50,22),lumbar_bend=(-28,28),lumbar_rot=(-38,38))
def passive(n,q,v):
    k=n[:-2] if n[-2:] in('_r','_l') else n; lo,hi=np.radians(STOP[k]); s=.05; K=150.; t=-K*s*(ca.log(1+ca.exp((q-hi)/s))-ca.log(1+ca.exp((lo-q)/s)))-.3*v
    return t-(25.*q+.2*v if k=='mtp' else 0)
STRONG=dict(hip_flex=150,hip_add=110,hip_rot=50,knee=170,ankle=140,subtalar=35,mtp=20,lumbar_ext=180,lumbar_bend=120,lumbar_rot=80)      # Nm, what the joints can roughly do; weighs the effort of the torque stage (own estimate)
class Point:
    """What must hold and what it costs at one moment."""
    def __init__(s,B,M,mode,track,W,contact=Contact,extra=None,torque=False,stick=False):
        s.mode=mode; s.B,s.M=B,M; s.torque=torque         # torque=True: joints move by plain torques, no muscles (first stage of the two-stage way)
        if mode=='sym':
            s.fd=np.array([0,1,3,6,9]+LEG['r']+list(range(26,30))); SQm=np.zeros((ND,len(s.fd))); SQm[s.fd,range(len(s.fd))]=1
            for k in range(7): SQm[LEG['l'][k],5+k]=1
            for k in range(4): SQm[30+k,12+k]=1
            s.mi=M.right
        else: s.fd=np.arange(ND); SQm=np.eye(ND); s.mi=np.arange(M.n)
        if torque: s.mi=np.zeros(0,int)
        s.S=SQm; nq,nm=len(s.fd),len(s.mi); s.nq,s.nm=nq,nm; s.em=[j for j in s.fd if j in MUS]; ne=len(s.em); s.ne=ne
        ns=0 if not stick else 4 if mode=='sym' else 8; z=ca.SX.sym('z',3*nq+3*nm+ne+ns); s.nz=z.numel(); c=np.cumsum([0,nq,nq,nq,nm,nm,nm,ne,ns]); s.sl=dict(zip(('q','v','a','act','F','dF','e','s'),[slice(c[i],c[i+1]) for i in range(8)])); st=z[s.sl['s']]; m1=ca.DM([1,-1,1,-1]); stick=None if not stick else dict(r=st[:4],l=st[:4]*m1 if mode=='sym' else st[4:8])
        qr,vr,ar,act,F,dF,e=[z[s.sl[k]]*f for k,f in zip(('q','v','a','act','F','dF','e'),(SQ,SV,SA,1,SF,SDF,SE))]
        q,v,a=[ca.mtimes(ca.DM(sp.csc_matrix(SQm)),x) for x in(qr,vr,ar)]
        tau,o=dynamics(B,q,v,a,contact,stick=stick); L,A=([],[]) if torque else M.geometry(q,'r' if mode=='sym' else 'rl'); V=[0]*nm; Mo=[ca.SX(0)]*ND; f2=1
        for k,j,r in A: V[k]=V[k]-r*v[j]; Mo[j]=Mo[j]+r*F[k]*float(M.fmax[s.mi[k]])*(2 if mode=='sym' and j==6 else 1)
        none=ca.SX.zeros(0); res,info=(none,dict.fromkeys(('x','v','fl','fv','fp','lT'),none)) if torque else M.forces(ca.vertcat(*L),ca.vertcat(*V),act,F,dF,s.mi); eq=[]; pas=[]
        for i,j in enumerate(s.fd):
            if j<6: eq.append(tau[j]/100)
            elif j in MUS: t=passive(DOF[j],q[j],v[j]); pas.append(t); eq.append((tau[j]-Mo[j]-t-e[s.em.index(j)])/50)
        eq=ca.vertcat(*eq,res); p=ca.SX.sym('p',2*nq+1); w=W
        if torque: l=w['act']*ca.sum1((e/ca.DM([STRONG[DOF[j][:-2] if DOF[j][-2:] in('_r','_l') else DOF[j]] for j in s.em]))**2)/ne+w['acc']*ca.sumsqr(z[s.sl['a']])/nq
        else:
            vw=np.maximum(M.vol/M.vol.mean(),.3)**w.get('vol',0); vw=vw[s.mi]/vw[s.mi].mean()       # effort by volume: big muscles cost more, so the heads of a group share the work evenly
            l=w['act']*ca.dot(ca.DM(vw),act**2)/nm+w.get('act3',0)*ca.sum1(act**3)/nm+w['dF']*ca.sumsqr(z[s.sl['dF']])/nm+w['acc']*ca.sumsqr(z[s.sl['a']])/nq+w['e']*ca.sumsqr(e/10)/max(ne,1)
        arm=[tau[j]/(15. if j in NECK else 25.) for j in s.fd if j in TORQUE]; l=l+w['arm']*ca.sumsqr(ca.vertcat(*arm))/len(arm)+w['pas']*ca.sumsqr(ca.vertcat(*pas)/20)/len(pas)
        l=l+(1e-3*ca.sumsqr(st) if ns else 0)+w['track']*p[2*nq]*ca.sum1(p[nq:2*nq]*(qr-p[:nq])**2)/nq
        hd=o['K']['head']; up=hd['R'][:,1]; l=l+w['head']*((up[0]-.0)**2+up[2]**2+hd['R'][2,0]**2)*10+w['headrate']*ca.sumsqr(hd['w'])          # the head stays upright, looks ahead and turns slowly
        ineq=[]; s.ilo=[]
        if mode!='sym':
            for bd,d in(('foot',.092),('toes',.085),('shank',.105)):
                x=o['K'][bd+'_r']['pos']-o['K'][bd+'_l']['pos']; ineq.append((x[0]**2+x[2]**2)*10); s.ilo.append(d*d*10)
        if extra is not None: l2,i2,lo2=extra(s,q,v,a,o,tau,p); l=l+l2; ineq+=i2; s.ilo+=lo2
        s.neq=eq.numel(); s.nin=len(ineq); s.nc=s.neq+s.nin; con=ca.vertcat(eq,*ineq); s.np=p.numel()
        lf=ca.SX.sym('lf'); lc=ca.SX.sym('lc',s.nc); Jc=ca.jacobian(con,z); g=ca.gradient(l,z); s.f=ca.Function('f',[z,p],[l,con]); s.g=ca.Function('g',[z,p],[l,con,g,Jc])
        t=time.time(); Lg=lf*l+ca.dot(lc,con); H=ca.triu(ca.hessian(Lg,z)[0]); s.h=ca.Function('h',[z,p,lf,lc],[H]); s.Jsp,s.Hsp=Jc.sparsity(),H.sparsity()
        print('point: variables',s.nz,'conditions',s.nc,'nodes f/g/h',s.f.n_instructions(),s.g.n_instructions(),s.h.n_instructions(),'nonzeros J/H',Jc.nnz(),H.nnz(),'s %.0f'%(time.time()-t),flush=True)
        gp=ca.vertcat(*[ca.vertcat(o['grf'][k],o['mom'][k]) for k in 'rl']); pt=ca.vertcat(*[ca.vertcat(*o['pts'][k]) for k in 'rl'])
        s.out=ca.Function('out',[z],[q,v,a,tau,gp,pt,info['x'],info['v'],info['fl'],info['fv'],info['fp'],info['lT'],ca.vertcat(*L),ca.vertcat(*[passive(DOF[j],q[j],v[j]) for j in MUS]),ca.vertcat(*Mo)],['z'],['q','v','a','tau','grf','pts','x','vn','fl','fv','fp','lT','L','pas','Mo'])
def radau3():
    r6=np.sqrt(6); c=np.array([0,(4-r6)/10,(4+r6)/10,1]); D=np.zeros((4,4))
    for r in range(4):
        P=np.poly1d([1.]); 
        for k in range(4):
            if k!=r: P*=np.poly1d([1,-c[k]])/(c[r]-c[k])
        D[:,r]=np.polyder(P)(c)
    return c[1:],D[1:]                                 # points, derivative at the three points from the four values
class Problem:
    def __init__(s,pt,N,threads=4):
        s.pt,s.N=pt,N; s.c,s.D=radau3(); s.P=3*N; nq,nm=pt.nq,pt.nm; s.nx0=2*nq+2*nm; s.o0=1; s.oU=1+s.nx0; s.oZ=s.oU+N*nm; s.n=s.oZ+s.P*pt.nz; s.lin=[]; s.thr=threads
        sl=pt.sl; s.st=np.r_[np.arange(*sl['q'].indices(pt.nz)),np.arange(*sl['v'].indices(pt.nz)),np.arange(*sl['F'].indices(pt.nz)),np.arange(*sl['act'].indices(pt.nz))]
        s.rate=np.r_[np.arange(*sl['v'].indices(pt.nz)),np.arange(*sl['a'].indices(pt.nz)),np.arange(*sl['dF'].indices(pt.nz))]; s.rs=np.r_[np.full(nq,SV/SQ),np.full(nq,SA/SV),np.full(nm,SDF/SF)]
    def iz(s,k,i): return s.oZ+k*s.pt.nz+np.asarray(i)      # number of variable i at point k
    def state(s,k):                                        # variables of the state at interval border k (0..N): q v F act
        return s.o0+np.arange(s.nx0) if k==0 else s.iz(3*k-1,s.st)
    def tau(s): return ((np.arange(s.N)[:,None]+s.c)/s.N).ravel()
    def linear(s,rows,cols,vals,lo,hi): s.lin.append((np.asarray(rows),np.asarray(cols),np.asarray(vals,float),np.atleast_1d(np.asarray(lo,float)),np.atleast_1d(np.asarray(hi,float))))
    def build(s,scale_u=5.):
        pt,N,P,nz=s.pt,s.N,s.P,s.pt.nz; nq,nm=pt.nq,pt.nm; s.su=scale_u; nc=pt.nc
        # collocation: sum D x - h rate = 0
        R,C,V=[],[],[]; Rh,Ch,ih,sh=[],[],[],[]; m0=P*nc; row=m0; nd=len(s.rate); na=nm
        for i in range(N):
            nodes=[s.state(i)]+[s.iz(3*i+j,s.st) for j in range(3)]
            for j in range(3):
                r=row+np.arange(s.nx0)
                for k in range(4): R.append(r); C.append(nodes[k]); V.append(np.full(s.nx0,s.D[j,k]))
                Rh.append(r[:nd]); Ch.append(s.iz(3*i+j,s.rate)); sh.append(s.rs); Rh.append(r[nd:]); Ch.append(s.oU+i*nm+np.arange(nm)); sh.append(np.full(nm,s.su)); row+=s.nx0
        ncol=row-m0; s.ncol=ncol
        # switching on and off takes its time: u + a/TD >= 0, u + a/TA <= 1/TA, at the end of each interval
        if nm:
            r1=row+np.arange(N*nm); r2=r1[-1]+1+np.arange(N*nm); row=r2[-1]+1; iu=s.oU+np.arange(N*nm); ia=np.concatenate([s.state(k)[-nm:] for k in range(1,N+1)]); k=TA
            R+=[r1,r1,r2,r2]; C+=[iu,ia,iu,ia]; V+=[np.full(N*nm,s.su*TD),np.ones(N*nm),np.full(N*nm,s.su*TA),np.ones(N*nm)]
        L=np.zeros((P,nc)); H=np.zeros((P,nc)); L[:,pt.neq:]=pt.ilo; H[:,pt.neq:]=np.inf
        for k,i,l_,h_ in getattr(s,'special',[]): L[k,pt.neq+i],H[k,pt.neq+i]=l_,h_
        lo=[L.ravel(),np.zeros(ncol),np.zeros(N*nm),np.full(N*nm,-np.inf)]; hi=[H.ravel(),np.zeros(ncol),np.full(N*nm,np.inf),np.ones(N*nm)]
        for rr,cc,vv,l_,h_ in s.lin: R.append(row+rr); C.append(cc); V.append(vv); lo.append(l_); hi.append(h_); row+=len(l_)
        s.m=row; R,C,V=np.concatenate(R),np.concatenate(C),np.concatenate(V); Rh,Ch,sh=np.concatenate(Rh),np.concatenate(Ch),np.concatenate(sh); s.lbg,s.ubg=np.concatenate(lo),np.concatenate(hi)
        jr,jc=np.array(pt.Jsp.row()),np.array(pt.Jsp.get_col()); k=np.arange(P)[:,None]; Rp=(k*nc+jr).ravel(); Cp=(s.oZ+k*nz+jc).ravel(); hc=np.zeros(len(Rh),int)
        allR=np.concatenate([Rp,R,Rh,Rh]); allC=np.concatenate([Cp,C,Ch,hc]); order=np.lexsort((allR,allC)); assert len(np.unique(allR.astype(np.int64)*s.n+allC))==len(allR); s.Jac=ca.Sparsity.triplet(s.m,s.n,allR[order].tolist(),allC[order].tolist()); assert s.Jac.nnz()==len(allR)
        x=ca.MX.sym('x',s.n); p=ca.MX.sym('p',pt.np*P); T=x[0]; h=T/N; Z=ca.reshape(x[s.oZ:],nz,P); PP=ca.reshape(p,pt.np,P); par='thread' if s.thr>1 else 'serial'; m=lambda f:f.map(P,par,s.thr) if s.thr>1 else f.map(P)
        A=ca.DM(sp.csc_matrix((V,(R-m0,C)),shape=(s.m-m0,s.n))); Ph=ca.DM(sp.csc_matrix((sh,(Rh-m0,Ch)),shape=(s.m-m0,s.n))); vh=ca.mtimes(Ph,x); g2=ca.mtimes(A,x)-h*vh
        l,c=m(pt.f)(Z,PP); f=ca.sum2(l)/P; g=ca.vertcat(ca.vec(c),g2)
        l_,c_,gl,J=m(pt.g)(Z,PP); Jn=ca.vec(ca.reshape(J.nz[:],-1,1)); vals=ca.vertcat(Jn,ca.DM(V),-h*ca.DM(sh),-(x[Ch.tolist()]*ca.DM(sh))/N); Jx=ca.MX(s.Jac,vals[order.tolist()])
        gf=ca.vertcat(ca.MX.zeros(s.oZ),ca.vec(gl)/P)
        lf=ca.MX.sym('lf'); lg=ca.MX.sym('lg',s.m); LC=ca.reshape(lg[:P*nc],nc,P); Hb=m(pt.h)(Z,PP,ca.repmat(lf/P,1,P),LC); hr,hcol=np.array(pt.Hsp.row()),np.array(pt.Hsp.get_col())
        HR=np.concatenate([(s.oZ+k*nz+hr).ravel(),np.zeros(len(Ch),int)]); HC=np.concatenate([(s.oZ+k*nz+hcol).ravel(),Ch]); u,inv=np.unique(Ch,return_inverse=True)
        # the time couples with every rate; u (activation rates) appears in three rows each: add up
        S=ca.DM(sp.csc_matrix((-sh/N,(inv,np.arange(len(Ch)))),shape=(len(u),len(Ch)))); hv=ca.mtimes(S,lg[Rh.tolist()]); HR=np.concatenate([(s.oZ+k*nz+hr).ravel(),np.zeros(len(u),int)]); HC=np.concatenate([(s.oZ+k*nz+hcol).ravel(),u]); oh=np.lexsort((HR,HC))
        s.Hes=ca.Sparsity.triplet(s.n,s.n,HR[oh].tolist(),HC[oh].tolist()); Hx=ca.MX(s.Hes,ca.vertcat(ca.vec(Hb.nz[:]),hv)[oh.tolist()])
        s.Fg=ca.Function('nlp_grad_f',[x,p],[f,gf],['x','p'],['f','grad_f_x']); s.Fj=ca.Function('nlp_jac_g',[x,p],[g,Jx],['x','p'],['g','jac_g_x']); s.Fh=ca.Function('nlp_hess_l',[x,p,lf,lg],[Hx],['x','p','lam_f','lam_g'],['triu_hess_gamma_x_x']); s.nlp=dict(x=x,p=p,f=f,g=g); s.Fv=ca.Function('v',[x,p],[f,g])
        print('problem: %d unknowns, %d conditions, %d + %d nonzeros'%(s.n,s.m,s.Jac.nnz(),s.Hes.nnz()),flush=True)
    def solve(s,x0,p,lb,ub,opts={},lam=None):
        o={'ipopt.obj_scaling_factor':1000.,'grad_f':s.Fg,'jac_g':s.Fj,'hess_lag':s.Fh,'ipopt.linear_solver':'mumps','ipopt.mumps_pivtol':1e-6,'ipopt.mumps_mem_percent':100,'ipopt.max_iter':300,'ipopt.tol':1e-4,'ipopt.constr_viol_tol':1e-5,'ipopt.acceptable_tol':1e-3,'ipopt.acceptable_constr_viol_tol':1e-4,'ipopt.acceptable_iter':8,'ipopt.dual_inf_tol':1.,'ipopt.compl_inf_tol':1e-3,'ipopt.print_frequency_iter':5,'ipopt.nlp_scaling_method':'none','ipopt.mu_strategy':'adaptive','print_time':True,'ipopt.fixed_variable_treatment':'make_parameter'}
        o.update(opts); S=ca.nlpsol('S','ipopt',s.nlp,o); kw=dict(x0=x0,p=p,lbx=lb,ubx=ub,lbg=s.lbg,ubg=s.ubg)
        if lam: kw.update(lam_x0=lam[0],lam_g0=lam[1])
        t=time.time(); r=S(**kw); st=S.stats(); s.info=dict(status=st['return_status'],iter=st['iter_count'],sec=time.time()-t,f=float(r['f'])); print(s.info,flush=True); return np.array(r['x']).ravel(),(np.array(r['lam_x']).ravel(),np.array(r['lam_g']).ravel())
    def series(s,x):
        """every quantity at the points in time"""
        Z=x[s.oZ:].reshape(s.P,s.pt.nz); r=s.pt.out.map(s.P)(z=Z.T); d={k:np.array(v).T for k,v in r.items()}; sl=s.pt.sl; d.update(t=s.tau()*x[0],T=x[0],act=Z[:,sl['act']],F=Z[:,sl['F']],e=Z[:,sl['e']]*SE,dF=Z[:,sl['dF']]*SDF); return d
