"""The person of model.py with working arms: two angles for each collar bone, the turn of the forearm, two for the wrist, hands that can stand on the floor or hold a weight. 44 angles in all.
Movements with planned contacts are solved here (class Move): which heel, ball of the foot or palm rests where and when is given, everything else is found: angles, forces, torques, as little effort as possible against the strength of each joint.
Above the pelvis there are torques only; the muscles of legs and trunk come afterwards (static.py).
Axes as in model.py: x forwards, y up, z to the person's right."""
import json, os, time, numpy as np, casadi as ca, scipy.sparse as sp
from scipy.optimize import least_squares, nnls
from model import *
from ocp import SV,SA
HAND=['collar_up','collar_fwd','turn','wrist','wrist_side']; DOF2=DOF+[a+'_r' for a in HAND]+[a+'_l' for a in HAND]; D2={n:i for i,n in enumerate(DOF2)}; N2=len(DOF2)
# signs: collar_up + lifts the shoulder, collar_fwd + brings it forwards, turn + palm outwards and up (supination), wrist + bends back (away from the palm), wrist_side + towards the thumb
FLIP2=np.r_[FLIP,np.ones(10)]; SWAP2=np.r_[SWAP,np.arange(39,44),np.arange(34,39)]
def mirror2(q): return q[...,SWAP2]*FLIP2
GIRDLE=(np.radians(30),1/6.,np.radians(20))               # above 30 degrees of lift the collar bone takes a sixth of the rest, at most 20 degrees; the arm gives the turn back, so its direction stays what the angles say
# what the joints can give, Nm per kg of body weight, (against the +, with the + of the angle), women. From the strength table (estimate.json, sources there); 'own' = our own estimate
STRENGTH=dict(hip_flex=(2.2,1.6),hip_add=(1.35,1.15),hip_rot=(.6,.6),knee=(2.2,1.04),ankle=(2.7,.5),subtalar=(.5,.5),mtp=(.5,.3),lumbar_ext=(.85,2.7),lumbar_bend=(1.3,1.3),lumbar_rot=(.7,.7),neck_ext=(.25,.35),neck_bend=(.27,.27),neck_rot=(.1,.1),
    arm_flex=(.80,.70),arm_add=(.65,.85),arm_rot=(.35,.45),elbow=(.42,.59),collar_up=(.8,1.2),collar_fwd=(.8,.9),turn=(.12,.12),wrist=(.16,.10),wrist_side=(.13,.13))
# how far the joints go, degrees; bounds of the solve
RANGE=dict(tx=(-3,3),ty=(-1.2,.2),tz=(-.5,.5),tilt=(-125,35),list=(-35,35),rot=(-40,40),lumbar_ext=(-60,25),lumbar_bend=(-30,30),lumbar_rot=(-38,38),neck_ext=(-50,60),neck_bend=(-35,35),neck_rot=(-60,60),hip_flex=(-20,128),hip_add=(-40,25),hip_rot=(-40,40),knee=(0,145),ankle=(-50,42),subtalar=(-25,25),mtp=(-20,88),
    arm_flex=(-60,185),arm_add=(-110,45),arm_rot=(-95,95),elbow=(1,142),collar_up=(-8,25),collar_fwd=(-22,24),turn=(-80,100),wrist=(-70,95),wrist_side=(-32,32))
base=lambda n:n[:-2] if n[-2:] in('_r','_l') else n
class Person(Body):
    def __init__(s,file='body_w.npz',load=0.):
        super().__init__(file); s.file=data(file); b=np.load(s.file); seg=[str(x) for x in b['seg']]; M={n:(b['m'][i],b['c'][i],b['I'][i]) for i,n in enumerate(seg)}; J=s.J; un=lambda v:v/np.linalg.norm(v); z,x_,y=np.eye(3)[2],np.eye(3)[0],np.eye(3)[1]; s.load=load; order=[]
        for n in s.order:
            if n[:8]=='upperarm': order.append('collar_'+n[-1])
            order.append(n)
            if n[:7]=='forearm': order.append('hand_'+n[-1])
        s.order=order
        for sd,o,f in(('right','r',1),('left','l',-1)):
            h=J[sd+'_hand']; up=un(h-J[sd+'_hand_middle_1']); lit=un(J[sd+'_hand_pinky_1']-J[sd+'_hand_index_1']); lit=un(lit-up*(lit@up)); n=np.cross(up,lit) if f<0 else np.cross(lit,up)       # n: out of the palm; hand frame: x out of the palm, y to the wrist, z to the little finger (right) or thumb (left), right-handed on both sides
            if f<0: n=np.cross(up,lit)
            R=np.c_[n,up,np.cross(n,up)]; s.R['hand_'+o]=R; s.R['collar_'+o]=np.eye(3); s.at.update({'collar_'+o:sd+'_shoulder','hand_'+o:sd+'_hand'}); s.par.update({'collar_'+o:'chest','upperarm_'+o:'collar_'+o,'hand_'+o:'forearm_'+o})
            C=s.R['forearm_'+o].T@R; s.fix['hand_'+o]=C; th=C[:,2]*(-1 if (R[:,2]@lit)>0 else 1)       # th: towards the thumb
            s.rot['collar_'+o]=[(y*f,D2['collar_fwd_'+o],1),(-x_*f,D2['collar_up_'+o],1)]; s.rot['upperarm_'+o]=[(-x_*f,D2['collar_up_'+o],-1),(y*f,D2['collar_fwd_'+o],-1)]+s.rot['upperarm_'+o]
            Q=s.R['upperarm_'+o]@np.array(rotm(z,float(s.rest[D['elbow_'+o]])),float); s.fix['forearm_'+o]=Q.T@s.R['forearm_'+o]          # what the hinge of the elbow cannot do at rest is a fixed turn, as for the knee
            s.rot['hand_'+o]=[(-y*f,D2['turn_'+o],1),(np.cross(-C[:,1],th),D2['wrist_side_'+o],1),(np.cross(C[:,1],C[:,0]),D2['wrist_'+o],1)]       # sideways before backwards: a hand flat on the floor under a leaning forearm needs just that
            m,c,I=M['forearm_'+o]; F=s.R['forearm_'+o]; s.mci['forearm_'+o]=(m,F.T@(c-J[sd+'_elbow']),F.T@I@F); m,c,I=M['hand_'+o]; m,c,I=m,R.T@(c-h),R.T@I@R; s.mci['collar_'+o]=(0.,np.zeros(3),np.zeros((3,3)))
            if load:                                    # a dumbbell across the palm: heads 16 cm apart, as heavy discs
                g=GRIP; Il=load*np.diag([.0072,.0072,.0020]); mt=m+load; ct=(m*c+load*g)/mt; sh=lambda m,d:m*((d@d)*np.eye(3)-np.outer(d,d)); I=I+sh(m,c-ct)+Il+sh(load,g-ct); m,c=mt,ct
            s.mci['hand_'+o]=(m,c,I)
        s.off={n:(s.R[p].T@(J[s.at[n]]-J[s.at[p]]) if p else J['hips']) for n,p in ((n,s.par[n]) for n in s.order)}
        s.rest=np.r_[s.rest[:34],np.zeros(10)]; s.total=s.mass+2*load; s.sites()
    def sites(s):
        """Where the body meets the floor: name -> (body, middle of a small ball under the skin, its radius). Feet: heel, the two ends of the ball of the foot (they turn with the toes: a foot on its toes stands there), big toe. Hands: heel of the hand, ball of the index and of the little finger."""
        S={}; J=s.J
        for o,f in(('r',1),('l',-1)):
            sd='right' if f>0 else 'left'; h=J[sd+'_foot'][1]; r=.012; t=J[sd+'_toe_base'][1]; S['heel_'+o]=('foot_'+o,np.array([-.018,-h+r,.004*f]),r)
            for n,x,z in(('in',.0,-.028),('out',-.012,.034),('toe',.040,-.012)): S[n+'_'+o]=('toes_'+o,np.array([x,-t+r,z*f]),r)
            for n,p in zip(('palm','index','little','tip'),PALM+(TIP,)): S[n+'_'+o]=('hand_'+o,np.array(p if n!='tip' else END)*[1,1,f],0. if n!='tip' else .008)
        s.site=S
GRIP=np.array([.034,-.082,0.]); TIP=(-.0011,-.1719,-.0039); END=(-.0089,-.1704,-.0029); PALM=((.0284,-.0209,.0134),(.0168,-.0884,.0215),(.0132,-.0726,-.0343))       # in the frame of the hand: middle of a grip; heel of the hand, ball of the index and of the little finger, and the tip of the middle finger, measured on the skin of the flat hand; END: middle of the ball in that tip, 8 mm, on which a steep hand stands
FLAT=[40,11,0,-4,-8,-11,2,2,6,-11,2,2,0,-12,2,2,6,-14,2,2,14]          # fingers of a hand that lies flat on the floor, in the numbers of the plan's hand poses (degrees; thumb: out, front, roll, middle, end; fingers: base, middle, end, spread)
def laws(B,q,v,a,F,g=9.81):
    """Newton and Euler from the hips outwards and back. F: site -> force of the floor in the room (3). Returns the torque of every angle (the first six must be 0: nobody holds the hips) and where everything is."""
    X=type(q); K={}; f={}; n={}
    for nm in B.order:
        p=B.par[nm]
        if p is None: R=X.eye(3); w=X.zeros(3); al=X.zeros(3); ac=a[:3]+ca.DM([0,g,0]); pos=q[:3]+B.off[nm]; vel=v[:3]
        else: k=K[p]; r=ca.DM(B.off[nm]); w,al=k['w'],k['al']; ac=k['ac']+ca.cross(al,r)+ca.cross(w,ca.cross(w,r)); R=k['R']; pos=k['pos']+ca.mtimes(R,r); vel=k['vel']+ca.cross(w,r)
        st=[]
        for ax,d,sh in B.rot[nm]:
            r=rotm(ax,q[d]*sh); x=ca.DM(np.asarray(ax,float)); w1=ca.mtimes(r.T,w); al=ca.mtimes(r.T,al)+x*(a[d]*sh)+ca.cross(w1,x)*(v[d]*sh); w=w1+x*(v[d]*sh); ac=ca.mtimes(r.T,ac); vel=ca.mtimes(r.T,vel); R=ca.mtimes(R,r); st.append((r,ax,d,sh))
        if nm in B.fix: r=ca.DM(B.fix[nm]); w,al,ac,vel=[ca.mtimes(r.T,x) for x in(w,al,ac,vel)]; R=ca.mtimes(R,r); st.append((r,None,0,0))
        K[nm]=dict(w=w,al=al,ac=ac,R=R,pos=pos,vel=vel,st=st); m,c,I=B.mci[nm]; c=ca.DM(c); I=ca.DM(I); f[nm]=m*(ac+ca.cross(al,c)+ca.cross(w,ca.cross(w,c))); n[nm]=ca.cross(c,f[nm])+ca.mtimes(I,al)+ca.cross(w,ca.mtimes(I,w))
    at={}
    for nm,(bd,c,r) in B.site.items():
        k=K[bd]; P=k['pos']+ca.mtimes(k['R'],ca.DM(c))-ca.DM([0,r,0]); at[nm]=P
        if nm in F: Fb=ca.mtimes(k['R'].T,F[nm]); f[bd]=f[bd]-Fb; n[bd]=n[bd]-ca.cross(ca.mtimes(k['R'].T,P-k['pos']),Fb)
    tau=[X(0) for _ in range(N2)]
    for nm in reversed(B.order):
        f1,n1=f[nm],n[nm]
        for r,ax,d,sh in reversed(K[nm]['st']):
            if ax is not None: tau[d]=tau[d]+sh*ca.dot(ca.DM(np.asarray(ax,float)),n1)
            f1=ca.mtimes(r,f1); n1=ca.mtimes(r,n1)
        p=B.par[nm]
        if p is None: tau[0]+=f1[0]; tau[1]+=f1[1]; tau[2]+=f1[2]
        else: f[p]=f[p]+f1; n[p]=n[p]+n1+ca.cross(ca.DM(B.off[nm]),f1)
    return ca.vertcat(*tau),dict(K=K,at=at)
def strength(B,names=None):
    """Nm (against the +, with the +) of every angle for this person"""
    return np.array([[x*B.mass for x in STRENGTH[base(n)]] if base(n) in STRENGTH else [1e3,1e3] for n in DOF2])
class Moment:
    """What must hold and what it costs at one moment, in the form ocp.Problem wants it. sites: places that may carry weight (sym: right side only). extra(s,q,v,a,tau,o,p) -> cost, more conditions >= their lower bound."""
    def __init__(s,B,sym,sites,W,extra=None,nx=0):
        s.B,s.sym,s.sites=B,sym,sites; s.fd=np.array([0,1,3,6,9]+LEG['r']+list(range(26,30))+list(range(34,39))) if sym else np.arange(N2); s.S=np.zeros((N2,len(s.fd))); s.S[s.fd,range(len(s.fd))]=1
        if sym:
            for j in s.fd[5:]: s.S[SWAP2[j],list(s.fd).index(j)]=1
        nq=s.nq=len(s.fd); s.nm=0; ns=3*len(sites); z=ca.SX.sym('z',3*nq+ns); s.nz=3*nq+ns; c=[0,nq,2*nq,3*nq,3*nq,3*nq,3*nq,3*nq,3*nq+ns]; s.sl=dict(zip(('q','v','a','act','F','dF','e','s'),[slice(c[i],c[i+1]) for i in range(8)])); S=ca.DM(sp.csc_matrix(s.S)); qr,vr,ar=[z[s.sl[k]]*f for k,f in(('q',1.),('v',SV),('a',SA))]; q,v,a=[ca.mtimes(S,x) for x in(qr,vr,ar)]; bw=B.total*9.81; F={}
        for i,n in enumerate(sites): F[n]=z[s.sl['s']][3*i:3*i+3]*bw/2; 
        if sym: F.update({n[:-1]+'l':F[n]*ca.DM([1,1,-1]) for n in sites})
        tau,o=laws(B,q,v,a,F); p=ca.SX.sym('p',2*nq+4*len(sites)+nx); s.np=p.numel(); s.px=2*nq+4*len(sites); st=strength(B); eq=[tau[j]/50 for j in((0,1,3) if sym else range(6))]; eq=ca.vertcat(*eq); s.neq=eq.numel()
        l=0; nt=0
        for j in range(6,N2):
            k=base(DOF2[j]); w=W.get(k,1.)
            if k=='mtp' or (sym and j not in s.fd): continue
            x=tau[j]/ca.if_else(tau[j]>0,st[j,1],st[j,0]); u=(1 if j<12 or not sym else 2)*w; l+=W['effort']*u*(x**2+W.get('hard',0)*x**4); nt+=u
        l=l/nt+W['acc']*ca.sumsqr(z[s.sl['a']])/nq+W['force']*ca.sumsqr(z[s.sl['s']])+W['track']*ca.sum1(p[nq:2*nq]*(qr-p[:nq])**2)/nq; ineq=[]; s.ilo=[]
        for i,n in enumerate(sites):
            P=o['at'][n]; t=p[2*nq+4*i:2*nq+4*i+4]; l=l+W['stay']*t[3]*ca.sumsqr((P-t[:3])/.002); f=z[s.sl['s']][3*i:3*i+3]; ineq+=[P[1]*10,.6*f[1]-ca.sqrt(f[0]**2+f[2]**2+1e-6)+1e-3]; s.ilo+=[-.05,0.]      # above the floor (5 mm of flesh); inside the cone of friction, .6
        if not sym:
            for bd,d in(('foot',.085),('toes',.080),('shank',.095)): x=o['K'][bd+'_r']['pos']-o['K'][bd+'_l']['pos']; ineq.append(ca.sumsqr(x)*10); s.ilo.append(d*d*10)
            for k in 'rl': ineq.append(o['K']['shank_'+k]['pos'][1]*10); s.ilo.append(.62)       # a knee is 5 cm thick
        h=o['K']['head']; up=h['R'][:,1]; l=l+W.get('headrate',.01)*ca.sumsqr(h['w'])
        if extra: l2,i2,lo2=extra(s,q,v,a,tau,o,p[s.px:]); l=l+l2; ineq+=i2; s.ilo+=lo2
        s.nin=len(ineq); s.nc=s.neq+s.nin; con=ca.vertcat(eq,*ineq); lf=ca.SX.sym('lf'); lc=ca.SX.sym('lc',s.nc); t0=time.time(); Jc=ca.jacobian(con,z); s.f=ca.Function('f',[z,p],[l,con]); s.g=ca.Function('g',[z,p],[l,con,ca.gradient(l,z),Jc]); H=ca.triu(ca.hessian(lf*l+ca.dot(lc,con),z)[0]); s.h=ca.Function('h',[z,p,lf,lc],[H]); s.Jsp,s.Hsp=Jc.sparsity(),H.sparsity()
        s.out=ca.Function('out',[z],[q,v,a,tau,ca.horzcat(*[F[n] if n in F else ca.SX.zeros(3) for n in B.site]),ca.horzcat(*[o['at'][n] for n in B.site])],['z'],['q','v','a','tau','F','at']); print('moment: %d variables, %d conditions, %d %d %d nodes, %.0f s'%(s.nz,s.nc,s.f.n_instructions(),s.g.n_instructions(),s.h.n_instructions(),time.time()-t0),flush=True)
class Keep(ca.Callback):
    """puts the state of a long solve on disk every 15 rounds (<out>.part.npz, a start like any other), so that nothing is lost when the machine stops"""
    def __init__(s,m,out):
        ca.Callback.__init__(s); s.m,s.out,s.n=m,out,0; s.construct('keep',{})
    def get_n_in(s): return ca.nlpsol_n_out()
    def get_n_out(s): return 1
    def get_name_in(s,i): return ca.nlpsol_out(i)
    def get_name_out(s,i): return 'ret'
    def get_sparsity_in(s,i):
        k=ca.nlpsol_out(i); pr=s.m.pr; return ca.Sparsity.dense(*{'f':(1,1),'x':(pr.n,1),'lam_x':(pr.n,1),'g':(pr.m,1),'lam_g':(pr.m,1),'lam_p':(s.m.p.size,1)}[k])
    def eval(s,a):
        s.n+=1
        if s.n%15==0: x=np.array(a[0]).ravel(); pr=s.m.pr; np.savez(s.out,Z=x[pr.oZ:].reshape(pr.P,s.m.pt.nz),x0=x[pr.o0:pr.o0+pr.nx0],tau=pr.tau(),x=x)
        return [0]
class Move:
    """One movement: T seconds in N pieces. guide(t) -> angles (n x 44), how tightly (n x 44, 1/rad2); stand(t) -> {site: (place n x 3, on n)} with on 1 where it carries weight, 0 in the air."""
    def __init__(s,B,T,N,guide,stand,sym=False,W={},extra=None,xp=None,nx=0,loop=False,ends=None,threads=1,mesh=None):
        from ocp import Problem
        s.B,s.T,s.N,s.loop=B,T,N,loop; W=dict(dict(effort=1.,acc=.02,force=.002,track=.02,stay=1.,hard=0.),**W); one=stand(np.array([0.])); sites=[n for n in B.site if n in one and (not sym or n[-1]=='r')]; pt=s.pt=Moment(B,sym,sites,W,extra,nx); pr=s.pr=Problem(pt,N,threads,mesh); t=s.t=pr.tau()*T; nq,nz,P=pt.nq,pt.nz,pr.P; Q,Wt=guide(t); pin=np.linalg.pinv(pt.S); red=lambda Q:Q@pin.T; p=np.zeros((P,pt.np)); p[:,:nq]=red(Q); p[:,nq:2*nq]=Wt[:,pt.fd]; fine=np.linspace(0,T,int(T*60)+1); from scipy.interpolate import CubicSpline
        cs=CubicSpline(fine,red(guide(fine)[0]),bc_type='periodic' if loop else 'clamped'); lo=np.zeros(nz); hi=np.zeros(nz); lo[pt.sl['v']],hi[pt.sl['v']]=-12/5.,12/5.; lo[pt.sl['a']],hi[pt.sl['a']]=-250/50.,250/50.
        for i,j in enumerate(pt.fd): k=base(DOF2[j]); r=RANGE[k]; lo[i],hi[i]=r if k in('tx','ty','tz') else np.radians(r)
        lo,hi=np.tile(lo,(P,1)),np.tile(hi,(P,1)); pr.special=[]; C=stand(t); near=stand(np.clip(t+.02,0,T)); back=stand(np.clip(t-.02,0,T)); Z=np.zeros((P,nz)); Z[:,pt.sl['q']]=cs(t); Z[:,pt.sl['v']]=cs(t,1)/5.; Z[:,pt.sl['a']]=cs(t,2)/50.; n_on=sum(C[n][1]>.5 for n in sites)
        for i,n in enumerate(sites):
            pl,on=C[n]; j=pt.sl['s'].start+3*i; p[:,2*nq+4*i:2*nq+4*i+3]=pl; p[:,2*nq+4*i+3]=on; off=on<.5; lo[:,j:j+3]=[-2,0,-2]; hi[:,j:j+3]=[2,3,2]; lo[off,j:j+3]=hi[off,j:j+3]=0; Z[:,j+1]=np.where(off,0,1/np.maximum(n_on,1)*(1 if sym else 2))
        if xp is not None: p[:,pt.px:]=xp(t)
        lb=np.full(pr.n,-np.inf); ub=np.full(pr.n,np.inf); x0=np.zeros(pr.n); x0[0]=lb[0]=ub[0]=T; o=pr.o0; m=pr.nx0; lb[o:o+m],ub[o:o+m]=lo[0][pr.st],hi[0][pr.st]; x0[o:o+m]=np.r_[cs(0),cs(0,1)/5.]; lb[pr.oZ:]=lo.ravel(); ub[pr.oZ:]=hi.ravel(); x0[pr.oZ:]=np.clip(Z,lo,hi).ravel(); a,b=pr.state(0),pr.state(N); k=np.arange(m)
        if loop: pr.linear(np.r_[k,k],np.r_[a,b],np.r_[np.ones(m),-np.ones(m)],0*k,0*k)
        if ends:                                        # first and last picture given: (angles, speeds) or None
            for i,e in zip((a,b),ends):
                if e is not None: x=np.r_[red(e[0]),red(e[1])/5.]; lb[i]=ub[i]=x; x0[i]=x
        s.opt={}; s.sites=sites; s.lean(Z,lo,hi); x0[pr.oZ:]=Z.ravel(); s.p,s.lb,s.ub,s.x0=p,lb,ub,x0
    def lean(s,Z,lo,hi):
        """first guess of the forces: what the floor must push so that nothing else holds the hips, as evenly as it goes"""
        from scipy.optimize import lsq_linear; pt=s.pt; j=pt.sl['s']; z=ca.SX.sym('z',pt.nz); con=pt.f(z,ca.DM.zeros(pt.np))[1][:pt.neq]; f=ca.Function('r',[z],[con,ca.jacobian(con,z[j])])
        for i in range(len(Z)):
            Z[i]=np.clip(Z[i],lo[i],hi[i]); F=Z[i,j].copy(); Z[i,j]=0; b,A=[np.array(x) for x in f(Z[i])]; on=np.where(hi[i,j]>lo[i,j])[0]; Z[i,j]=F
            if len(on): l=np.where(on%3==1,.01,-.25); r=lsq_linear(np.r_[A[:,on],.05*np.eye(len(on))],np.r_[-b.ravel(),.05*F[on]],(l,np.where(on%3==1,2.5,.25))); Z[i,j.start+on]=r.x
    def start(s,file):
        """an earlier solution of the same kind as the start"""
        d=np.load(file,allow_pickle=True); pr=s.pr; tt=d['tau']; Z=np.array([np.interp(pr.tau(),tt,c) for c in d['Z'].T]).T
        if Z.shape[1]==s.pt.nz: s.x0[pr.oZ:]=Z.ravel(); s.x0[pr.o0:pr.o0+pr.nx0]=d['x0']; s.x0=np.clip(s.x0,s.lb,s.ub); s.warm=True
    def solve(s,out,iter=300,opt={}):
        s.pr.build(); f,g=s.pr.Fv(s.x0,s.p.ravel()); g=np.array(g).ravel(); print('start: cost %.3g, largest miss %.3g'%(float(f),np.maximum(np.maximum(s.pr.lbg-g,g-s.pr.ubg),0).max()),flush=True); o={'ipopt.max_iter':iter,'ipopt.obj_scaling_factor':1.,'ipopt.acceptable_tol':1e-3}; warm=getattr(s,'warm',0); o.update(s.opt)
        if warm: o.update({'ipopt.mu_init':1e-5,'ipopt.mu_strategy':'monotone',**{'ipopt.'+k:1e-6 for k in('bound_push','bound_frac','slack_bound_push','slack_bound_frac')}})          # near the end of the way already: with a high barrier the solver first runs away from it
        keep=Keep(s,out+'.part.npz'); x,_=s.pr.solve(s.x0,s.p.ravel(),s.lb,s.ub,dict(o,iteration_callback=keep,**opt)); f,g=s.pr.Fv(x,s.p.ravel()); g=np.array(g).ravel(); miss=np.maximum(np.maximum(s.pr.lbg-g,g-s.pr.ubg),0).max(); pr,pt=s.pr,s.pt; Z=x[pr.oZ:].reshape(pr.P,pt.nz); r={k:np.array(v) for k,v in pt.out.map(pr.P)(z=Z.T).items()}; n=len(s.B.site)
        d=dict(t=s.t,T=s.T,q=r['q'].T,v=r['v'].T,a=r['a'].T,tau=r['tau'].T,F=r['F'].T.reshape(pr.P,n,3),at=r['at'].T.reshape(pr.P,n,3),q0=pt.S@x[pr.o0:pr.o0+pt.nq],v0=pt.S@x[pr.o0+pt.nq:pr.o0+2*pt.nq]*5.)
        np.savez(out,x=x,Z=Z,x0=x[pr.o0:pr.o0+pr.nx0],tau=pr.tau(),info=str(pr.info),miss=miss,cost=float(f),loop=s.loop,sites=list(s.B.site),load=s.B.load,**{'s_'+k:v for k,v in d.items()}); print('cost %.4g, largest miss %.2g'%(float(f),miss)); return d
# ---- places on the floor and poses that reach them
SINK2=.0015                                              # so deep the points lie under the floor, so that soft skin rests on it
def palm(x,z,out,o):
    """where the three points of a flat hand lie: x, z = under the wrist, out = degrees the fingers point outwards"""
    f=1 if o=='r' else -1; P=np.array(PALM+(TIP,))*[1,1,f]; n=np.cross(P[1]-P[0],P[2]-P[0]); n/=np.linalg.norm(n); n=n*np.sign(n[0]); y=np.array([0,1.,0])-n*n[1]; y/=np.linalg.norm(y); A=np.c_[n,y,np.cross(n,y)]; a=np.radians(out)*f; F=np.array([np.cos(a),0,np.sin(a)]); R=np.c_[[0,-1.,0],-F,np.cross([0,-1.,0],-F)]@A.T; p=P@R.T; p+=[x,-SINK2-p[0,1],z]; return {k+'_'+o:v for k,v in zip(('palm','index','little','tip'),p)}
def sole(B,x,z,out,o):
    """places of heel, ball and big toe of a foot flat on the floor, ankle over x, z, turned outwards by so many degrees"""
    f=1 if o=='r' else -1; h=B.J[('right' if f>0 else 'left')+'_foot'][1]; t=B.J[('right' if f>0 else 'left')+'_toe_base'][1]; a=np.radians(out)*f; R=np.array([[np.cos(a),0,-np.sin(a)],[0,1,0],[np.sin(a),0,np.cos(a)]]); T=B.off['toes_'+o]; r={}
    for n in('heel','in','out','toe'): bd,c,rad=B.site[n+'_'+o]; r[n+'_'+o]=R@((c if n=='heel' else c+T)*[1,0,1])+[x,-SINK2,z]
    return r
class Reach:
    """Poses that put chosen points of the body where they should be and else stay near a guess (least squares)."""
    def __init__(s,B):
        q=ca.SX.sym('q',N2); z=ca.SX.zeros(N2); _,o=laws(B,q,z,z,{}); K=o['K']; s.names=list(B.site); com=sum(m*(K[n]['pos']+ca.mtimes(K[n]['R'],ca.DM(c))) for n,(m,c,I) in B.mci.items())/B.total; s.more=['com','head','shoulder_r','shoulder_l','knee_r','knee_l','ankle_r','ankle_l','elbow_r','elbow_l','wrist_r','wrist_l','hips']; bd=dict(shoulder='upperarm',knee='shank',ankle='foot',elbow='forearm',wrist='hand')
        s.idx={n:i for i,n in enumerate(s.names+s.more+['look'])}; at=[o['at'][n] for n in s.names]+[com]+[K['head']['pos'],*[K[bd[n[:-2]]+n[-2:]]['pos'] for n in s.more[2:12]],K['pelvis']['pos'],K['head']['R'][:,0]]; X=ca.horzcat(*at).T; s.f=ca.Function('k',[q],[X]); s.J=ca.Function('J',[q],[ca.jacobian(ca.vec(X.T),q)]); s.B=B; r=np.array([RANGE[base(n)] for n in DOF2],float); r[3:]=np.radians(r[3:]); s.lo,s.hi=r.T
    def __call__(s,q0,goals,loose=None,last=None,step=.0,sure=.001,rounds=60,still=False):
        """goals: name -> (x,y,z) with nan = free, or ((x,y,z), how closely in m). loose: angle -> degrees it may stray from q0 (default 15). still: the hips stay where the guess has them"""
        w=np.full(N2,np.radians(15)); w[:3]=.3
        for k,x in (loose or {}).items(): w[[i for i,n in enumerate(DOF2) if n==k or base(n)==k]]=x if k in('tx','ty','tz') else np.radians(x)
        I=[];T=[];S=[]
        for k,g in goals.items():
            g,e=(g,sure) if len(g)==3 else g
            for c in range(3):
                if np.isfinite(g[c]): I.append(3*s.idx[k]+c); T.append(g[c]); S.append(e)
        I=np.array(I); T=np.array(T); S=np.array(S); q=np.clip(q0,s.lo+1e-6,s.hi-1e-6); last=q0 if last is None else last; at=(np.array(s.f(q)).ravel()[I]-T)/S; ax=I%3; q[:3]-=0 if still else [np.average((at*S)[ax==c],weights=1/S[ax==c]**2) if (ax==c).any() else 0 for c in range(3)]; q0=q0.copy(); q0[:3]=q[:3]; q=np.clip(q,s.lo,s.hi)          # first the whole body to where most of it belongs
        cost=lambda q:.5*(((np.array(s.f(q)).ravel()[I]-T)/S1)**2).sum()+.5*((k*(q-q0)/w)**2).sum()+.5*((step*(q-last)/w)**2).sum()
        for S1,k in((S*10,.03),(S*2,.03),(S,.03)):        # Levenberg and Marquardt, at most 11 degrees at once: scipy's jumped to the ends of the wrist and stayed there
            lam=1e-3; c=cost(q)
            for _ in range(rounds):
                X=(np.array(s.f(q)).ravel()[I]-T)/S1; G=np.array(s.J(q))[I]/S1[:,None]; g=G.T@X+(k/w)**2*(q-q0)+(step/w)**2*(q-last); H=G.T@G+np.diag((k/w)**2+(step/w)**2); free=np.where(~(((q<=s.lo+1e-9)&(g>0))|((q>=s.hi-1e-9)&(g<0))))[0]; ok=False
                for _ in range(12):
                    A=H[np.ix_(free,free)]; d=np.zeros(N2); d[free]=-np.linalg.solve(A+lam*np.diag(np.diag(A)+1e-6),g[free]); d*=min(1,.2/max(abs(d).max(),1e-12)); n=np.clip(q+d,s.lo,s.hi); c1=cost(n)
                    if c1<c: ok=True; lam=max(lam/5,1e-9); break
                    lam*=6
                if not ok: break
                q=n; end=c-c1<1e-7*c; c=c1
                if end: break
        e=np.abs((np.array(s.f(q)).ravel()[I]-T)); s.miss=e.max(); s.worst=list(s.idx)[I[e.argmax()]//3]; return q
    def where(s,q): X=np.array(s.f(q)); return {n:X[i] for n,i in s.idx.items()}
def ease(t,a,b): x=np.clip((np.asarray(t,float)-a)/(b-a),0,1); return x**3*(10-15*x+6*x*x)
# ---- from a solution to the full file (the same fields as export.py, and: palms, hands, load, fingers)
def series(d):
    """angles, speeds, torques, forces of a solution at its points in time, with the first moment"""
    t=np.r_[0,d['s_t']]; first=lambda k,x0:np.r_[x0[None],d[k]]; loop=bool(d['loop']); q=first('s_q',d['s_q0']); v=first('s_v',d['s_v0']); w=lambda k:np.r_[d[k][-1:] if loop else d[k][:1],d[k]]; return t,q,v,w('s_tau'),w('s_F')
def save(B,file,out,name,about,fps=60,hands=None,fingers=None,exits=None,smooth=.022,more={},notes='',deep=False):
    """solution (npz) -> json. hands: {side: [[from, to]]} in parts of the movement; fingers: 'flat' or 'grip' or None. deep: the body folds further than the muscles of the legs were measured for: there their lengths and levers stay as at the edge, what they cannot give is let go, and effort is smoothed more"""
    from scipy.interpolate import CubicHermiteSpline; from scipy.ndimage import gaussian_filter1d; import static; from export import rigpose, FULL; from groups import OF; from muscles import Muscles
    d=np.load(file,allow_pickle=True); T=float(d['s_T']); loop=bool(d['loop']); t,q,v,tau,F=series(d); n=int(round(T*fps)); g=np.arange(n+1)*T/n; s=CubicHermiteSpline(t,q,v); Q,V=s(g),s(g,1); ip=lambda y:np.stack([np.interp(g,t,c) for c in y.reshape(len(y),-1).T],1).reshape((n+1,)+y.shape[1:]); sm=lambda y,s=smooth:(lambda z:np.r_[z,z[:1]])(gaussian_filter1d(y[:-1],s*fps,axis=0,mode='wrap')) if loop else gaussian_filter1d(y,s*fps,axis=0,mode='nearest'); Tq,F=sm(ip(tau)),sm(ip(F)); names=list(d['sites'])
    M=Muscles(); Tl=Tq[:,:34].copy()
    for o in 'rl': j=D['mtp_'+o]; Tl[:,j]=[float(static.passive('mtp_'+o,a,b)) for a,b in zip(Q[:,j],V[:,j])]       # bent toes are held by the sole and the floor, not by muscles
    Qm=Q.copy(); soft={}
    if deep:
        for k,(a,b) in dict(hip_flex=(-20,110),ankle=(-50,35),mtp=(-20,40),lumbar_ext=(-45,25)).items(): j=[i for i in range(34) if base(DOF2[i])==k]; Qm[:,j]=np.clip(Q[:,j],np.radians(a),np.radians(b))
        for o in 'rl': j=D['mtp_'+o]; Tl[:,j]=[float(static.passive('mtp_'+o,a,b)) for a,b in zip(Qm[:,j],V[:,j])]
        soft=dict(h={'':3.,'hip_rot':1.,'subtalar':2.})
    A,Fr,Rest=static.solve(M,Qm[:,:34],V[:,:34],Tl,**soft); w=.065 if deep else .03; A,Fr=np.clip(sm(A,w),0,1),sm(Fr,w); r=lambda y,k:np.round(np.asarray(y,float),k).tolist(); pose={}; root=[]
    for q_ in Q: J,rt=rigpose(B,q_); [pose.setdefault(k,[]).append(x) for k,x in J.items()]; root.append(rt)
    ix={m:i for i,m in enumerate(M.names)}; grp={k:{side:dict(force=r(sum(Fr[:,ix[m+'_'+s]]*M.fmax[ix[m+'_'+s]] for m in ms)/sum(M.fmax[ix[m+'_'+s]] for m in ms),3),activity=r(sum(A[:,ix[m+'_'+s]]*M.vol[ix[m+'_'+s]] for m in ms)/sum(M.vol[ix[m+'_'+s]] for m in ms),3)) for side,s in(('left','l'),('right','r'))} for k,ms in OF.items()}
    at=np.array([[P[b][0]@c+P[b][1] for b,c,_ in B.site.values()] for P in map(B.fk,Q)])
    def under(o,kinds):
        k=[names.index(x+'_'+o) for x in kinds if x+'_'+o in names]; f=F[:,k].sum(1); w=[None if f_[1]<8 else [round(float((F[i,k,1]*at[i,k,0]).sum()/f_[1]),4),round(float((F[i,k,1]*at[i,k,2]).sum()/f_[1]),4)] for i,f_ in enumerate(f)]; return dict(force=r(f,1),where=w)
    deg=np.degrees(Q); deg[:,:3]=Q[:,:3]; J=dict(name=name,about=about+' Muscle effort is an estimate, not a medical measurement.',person=dict(height_m=round(B.height,3),mass_kg=round(B.mass,1),sliders=json.loads(str(np.load(B.file)['sliders']))),seconds=round(T,4),frames=n+1,frames_per_second=fps,loops=loop,stride_m=0,
      notes=dict(angles='as export.py; more: collar_up + lifts the shoulder, collar_fwd + forwards, turn + palm outwards and up, wrist + bends back, wrist_side + towards the thumb. Zero of these five = the standing pose.',palms='force of the floor on each palm, newton, and where, as floor',how=notes),time=r(g,4),rest={k:round(float(np.degrees(x)),2) for k,x in zip(DOF2,B.rest)},angles={k:r(deg[:,i],4 if i<3 else 2) for i,k in enumerate(DOF2)},pose={k:r(x,5) for k,x in pose.items()},root=r(root,5),
      muscles={m:dict(name=FULL[m[:-2]],side='left' if m[-1]=='l' else 'right',strength_N=round(float(M.fmax[i])),activity=r(A[:,i],3),force=r(Fr[:,i]*M.fmax[i],1)) for i,m in enumerate(M.names)},groups=grp,floor={side:under(o,('heel','in','out','toe')) for side,o in(('left','l'),('right','r'))},torque={k:r(Tq[:,i],1) for i,k in enumerate(DOF2) if i>2},load=B.load,collar=True,**({'palms':{side:under(o,('palm','index','little','tip')) for side,o in(('left','l'),('right','r'))},'hands':hands} if hands else {}),**({'fingers':fingers} if fingers else {}),**({'exits':exits} if exits else {}),**more)
    json.dump(J,open(out,'w'),separators=(',',':')); print(out,os.path.getsize(out)//1024,'KB',n+1,'frames; torque no muscle could give: most %.1f Nm (%s)'%(abs(Rest).max(),[DOF[j] for j in range(6,34) if j in static.MUS][int(np.unravel_index(abs(Rest).argmax(),Rest.shape)[1])])); return J
def standing(B,file='stand.npz'):
    """the standing pose of spot.py with five more angles a side (0: as the app stands), and where its feet are"""
    from spot import rest0; q=np.r_[rest0(B,file),np.zeros(10)]; q[2]=0; w=(R:=Reach(B)).where(q); return q,{n:w[n] for n in B.site if n[:-2] in('heel','in','out','toe')},R
def glance(B,t,Q,out,**more):
    """angles only, for pictures of a guess"""
    from export import rigpose; pose={}; root=[]
    for q in Q: J,rt=rigpose(B,q); [pose.setdefault(k,[]).append(np.round(x,4).tolist()) for k,x in J.items()]; root.append(np.round(rt,4).tolist())
    json.dump(dict(name='guess',person=dict(sliders=json.loads(str(np.load(B.file)['sliders'])),mass_kg=B.mass),seconds=float(t[-1]),frames=len(t),loops=False,time=np.round(t,3).tolist(),pose=pose,root=root,load=B.load,**more),open(out,'w'))
def carried(B,t,Q,body,push=None):
    """Moment (Nm, in the room) that the joint at the upper end of `body` holds, worked out by hand for each time: every part further out, its place differenced twice, its turning, and what the floor pushes (push: list of (places n x 3, forces n x 3)). A second way beside laws(), without its equations."""
    P=[B.fk(q) for q in Q]; h=t[1]-t[0]; out=[n for n in B.order if n==body or B.par[n]==body or B.par.get(B.par[n])==body]; J=np.array([p[body][1] for p in P]); M=np.zeros_like(J); d=lambda x:np.gradient(x,h,axis=0)
    for n in out:
        m,c,I=B.mci[n]; R=np.array([p[n][0] for p in P]); X=np.array([p[n][1] for p in P])+R@c; w=np.zeros_like(X); D_=np.gradient(R,h,axis=0)@R.transpose(0,2,1); w=np.stack([D_[:,2,1]-D_[:,1,2],D_[:,0,2]-D_[:,2,0],D_[:,1,0]-D_[:,0,1]],1)/2; L=np.einsum('nij,jk,nlk,nl->ni',R,I,R,w); M+=np.cross(X-J,m*(d(d(X))+[0,9.81,0]))+d(L)
    for X,F in push or []: M-=np.cross(X-J,F)
    return M,P
def shoulder(B,q,o,chest=None):
    """place of the shoulder of side o and the turn its angles start from; chest: (turn, place) if that is known already"""
    if chest is None: chest=B.fk(q)['chest']
    R,p=chest; up='upperarm_'+o; p=p+R@B.off['collar_'+o]
    for a,d,w in B.rot['collar_'+o]: R=R@np.array(rotm(a,float(q[d]*w)),float)
    p=p+R@B.off[up]
    for a,d,w in B.rot[up][:2]: R=R@np.array(rotm(a,float(q[d]*w)),float)
    return p,R
def aim(B,q,o,elbow,wrist,palm,last=None,chest=None):
    """arm of side o straight from places, no search: elbow and wrist where they should be, palm looking that way, the hand in the line of the forearm (palm a number: the turn of the forearm instead, the wrist as at rest). Needs the right lengths. The three angles of the shoulder may run past their bounds near the pole (arm out to the side): there only the place counts."""
    from scipy.spatial.transform import Rotation as Ro
    f=1 if o=='r' else -1; q=q.copy(); un=lambda v:v/np.linalg.norm(v); n=lambda a,x:np.array(rotm(a[0],float(x)*a[2]),float); S,Rp=shoulder(B,q,o,chest); X=B.fix['forearm_'+o]; ho=B.off['hand_'+o]
    y=un(S-elbow); u=X@un(ho); d=un(wrist-elbow); m=d-y*(d@y); l=np.linalg.norm(m); m/=l; s=np.clip(u[2]/l,-.9,.9); z=np.sqrt(1-s*s)*np.cross(m,y)+s*m; Ru=np.c_[np.cross(y,z),y,z]; v=Ru.T@d; el=np.arctan2(v[1],v[0])-np.arctan2(u[1],u[0]); el=(el+np.pi)%(2*np.pi)-np.pi
    e=Ro.from_matrix(Rp.T@Ru).as_euler('ZXY'); i=[D2[k+'_'+o] for k in('arm_flex','arm_add','arm_rot')]; q[i]=e*[1,f,f]; q[D2['elbow_'+o]]=el
    if last is not None: q[i]=last[i]+(q[i]-last[i]+np.pi)%(2*np.pi)-np.pi
    if np.ndim(palm)==0: q[D2['turn_'+o]]=palm; q[D2['wrist_side_'+o]]=q[D2['wrist_'+o]]=0; return q
    Rf=Ru@np.array(rotm(np.eye(3)[2],float(el)),float)@X; Y=-d; x=un(palm-Y*(palm@Y)); G=Rf.T@np.c_[x,Y,np.cross(x,Y)]; ax=B.rot['hand_'+o]; j=[a[1] for a in ax]; w=np.array([(last if last is not None else B.rest)[k] for k in j],float)
    H=lambda w:n(ax[0],w[0])@n(ax[1],w[1])@n(ax[2],w[2])@B.fix['hand_'+o]
    for _ in range(12):                                 # three turns of the hand, Newton
        r=Ro.from_matrix(H(w).T@G).as_rotvec()
        if np.abs(r).max()<1e-7: break
        A=np.stack([Ro.from_matrix(H(w).T@H(w+h)).as_rotvec()/1e-5 for h in np.eye(3)*1e-5],1); w=w+np.clip(np.linalg.solve(A,r),-.6,.6)
    q[j]=w; return q
def stood(B,t,Q,out,sites=None,even=.03):
    """A drawn movement on feet that stay: the forces of the floor that carry it, spread as evenly as they can be, and from them all torques. Saved in the form of a solution. Returns the largest force and moment that no floor could give (N, Nm: 0 when she keeps her balance) and the torques."""
    from scipy.interpolate import CubicSpline; from scipy.optimize import lsq_linear
    sites=sites or [n for n in B.site if n[:-2] in('heel','in','out','toe')]; q,v,a=[ca.SX.sym(k,N2) for k in 'qva']; X=ca.SX.sym('F',3*len(sites)); tau,o=laws(B,q,v,a,{n:X[3*i:3*i+3] for i,n in enumerate(sites)}); f=ca.Function('f',[q,v,a,X],[tau,ca.horzcat(*[o['at'][n] for n in B.site])]); J=ca.Function('J',[q,v,a],[ca.jacobian(tau[:6],X)]); cs=CubicSpline(t,Q,bc_type='clamped'); bw=B.total*9.81; T=[];F=[];At=[];bad=0; y=np.arange(3*len(sites))%3==1; k=list(B.site)
    for x in t:
        s=(cs(x),cs(x,1),cs(x,2)); b=np.array(f(*s,0*y)[0]).ravel()[:6]; A=np.array(J(*s)); r=lsq_linear(np.r_[A*bw,even*bw/len(sites)*np.eye(len(y))]/50,np.r_[-b,even*bw/len(sites)*np.where(y,1/len(sites),0)]/50,(np.where(y,0,-.1),np.where(y,1.,.1)),tol=1e-12); Fx=r.x*bw; tx,at=[np.array(z) for z in f(*s,Fx)]; bad=max(bad,abs(tx[:6]).max()); T.append(tx.ravel()); At.append(at.T); G=np.zeros((len(k),3)); G[[k.index(n) for n in sites]]=Fx.reshape(-1,3); F.append(G)
    T,F,At=map(np.array,(T,F,At)); V=cs(t,1); np.savez(out,s_t=t[1:],s_T=t[-1],s_q=Q[1:],s_v=V[1:],s_q0=Q[0],s_v0=V[0],s_tau=T[1:],s_F=F[1:],s_at=At[1:],loop=False,load=B.load,info='drawn',miss=bad,sites=k); return bad,T,F,At
