"""One walking cycle: half of it is solved, the other half is its mirror image, and it ends where it began, one step further on.
usage: walk.py intervals out.npz [start.npz] [key=value ...]
Guide: average joint angles of 26 adults (Lencioni et al. 2019, CC0), softly. Not given to the solver: ground forces, joint torques, muscle timing. They are only half a test: the effort by volume (vol), the comfort term on floor force above body weight (land, cap), step width and hip offset were chosen while looking at them."""
import sys, numpy as np, casadi as ca
from ocp import *
from scipy.interpolate import CubicSpline
rad=np.radians
RUN0=(-.031,.45,3.1,10.)
HIP0=-2.6                    # degrees: with it both feet of our body are on the floor at heel strike when the hips are as low as in the averages (gap.py: without it the front heel hangs 18 mm high)
def averages(B):
    """angles of a whole cycle that begins with the right heel strike, in our signs and measured from the standing pose; mean and spread, 101 points"""
    a=np.load('data/walk_avg.npz'); st=np.load('data/stand_avg.npy'); A=a['ang']; S=a['ang_sd']; b=a['body']; bs=a['body_sd']; Q={}; hf=lambda x:np.r_[x[50:-1],x[:51]]   # the other leg is half a cycle later
    r={DOF[j]:B.rest[j] for j in range(ND)}
    dev=lambda i:rad(A[i]-st[i])
    Q['tilt']=(-(rad(A[0]-A[0].mean()))*-1,1.5); Q['list']=(None,2); Q['rot']=(rad(A[2]-A[2,:100].mean()),3.)
    out={}
    out['hip_flex']=(r['hip_flex_r']+dev(3)+rad(HIP0),6.); out['hip_add']=(rad(A[4]),4.); out['hip_rot']=(np.full(101,r['hip_rot_r']),5.); out['knee']=(r['knee_r']+dev(6),5.5); out['ankle']=(r['ankle_r']+dev(9)-0*A[9],4.)
    return out,Q,a
def guide(B,pt,tau):
    """tau 0..1 over half a cycle"""
    out,P,a=averages(B); x=tau*.5; G=np.linspace(0,1,101); per=lambda y:CubicSpline(G,np.r_[y[:-1],y[0]],bc_type='periodic'); Q=np.zeros((len(tau),ND)); W=np.zeros_like(Q)
    def put(n,y,sd,left=False): j=D[n]; Q[:,j]=per(y)((x+(.5 if left else 0))%1); W[:,j]=1/rad(sd)**2
    for k,(y,sd) in out.items(): put(k+'_r',y,sd); put(k+'_l',y,sd,True)
    b=a['body']; s=lambda y:y-y[:100].mean()
    # pelvis: which side is up or ahead; own side = right during the first half
    A=a['ang']; put('list',rad(s(A[1])),1.4); put('rot',rad(s(A[2])),2.8); put('tilt',np.zeros(101),2.)
    sh=rad(s(b[5])); hp=rad(s(b[6])); put('lumbar_rot',sh-hp,3.); put('lumbar_bend',-rad(s(A[1])),1.8); put('lumbar_ext',np.full(101,rad(-1.)),2.)
    arm=s((b[0]+np.r_[b[2][50:-1],b[2][:51]])/2); el=(b[1]+np.r_[b[3][50:-1],b[3][:51]])/2
    put('arm_flex_r',rad(arm)+B.rest[D['arm_flex_r']],4.); put('arm_flex_l',rad(arm)+B.rest[D['arm_flex_r']],4.,True); put('elbow_r',rad(el-8),5.); put('elbow_l',rad(el-8),5.,True)
    for sd in 'rl': put('arm_add_'+sd,np.full(101,B.rest[D['arm_add_'+sd]]),3.); put('arm_rot_'+sd,np.full(101,B.rest[D['arm_rot_'+sd]]),4.)
    toes(B,Q); Q[:,1]=per(b[7]/1000)(x)-.0235; W[:,1]=1/.008**2          # height of the hips over the standing height, metres
    return Q,W,a
def toes(B,Q):
    """toes lie flat while the heel rises"""
    r=B.rest
    for sd in 'rl': q=lambda k:Q[:,D[k+'_'+sd]]; p=Q[:,D['tilt']]+q('hip_flex')-q('knee')+q('ankle')-(r[D['hip_flex_r']]-r[D['knee_r']]+r[D['ankle_r']]); Q[:,D['mtp_'+sd]]=np.clip(-p,0,rad(45))*(q('knee')<rad(48))
def guide_run(B,pt,tau,cond='easy'):
    """the same for running: averages of 31 runners at 2.5 m/s (Fukuchi et al. 2017; trunk and arms Carter et al. 2024), as gathered in ../reference/data/run.json"""
    import json; J=lambda f,c:next(x for x in json.load(open(f'../reference/data/{f}.json'))['conditions'] if x['id']==c)['curves']; R,K=J('run',cond),J('walk','normal'); G=np.linspace(0,1,101); m=lambda C,k,w='mean':np.interp(G*100,np.linspace(0,100,51),np.array(C[k][w],float))
    out,_,_=averages(B); x=tau*.5; per=lambda y:CubicSpline(G,np.r_[y[:-1],y[0]],bc_type='periodic'); Q=np.zeros((len(tau),ND)); W=np.zeros_like(Q); s=lambda y:y-y[:100].mean()
    def put(n,y,sd,left=False): j=D[n]; Q[:,j]=per(y)((x+(.5 if left else 0))%1); W[:,j]=1/rad(sd)**2
    for k,n,sd in(('hip_flex','hip_flexion',6.),('hip_add','hip_adduction',4.),('knee','knee_flexion',6.),('ankle','ankle_dorsiflexion',5.)):
        off=np.degrees(out[k][0][:100].mean())-m(K,n)[:100].mean(); y=rad(m(R,n)+off); put(k+'_r',y,sd); put(k+'_l',y,sd,True)          # the zero of each laboratory is another one: laid over each other in walking
    for sd in 'rl': put('hip_rot_'+sd,np.full(101,B.rest[D['hip_rot_r']]),5.)
    sh,hp=rad(s(m(R,'shoulder_line_rotation'))),rad(s(m(R,'pelvis_rotation'))); put('tilt',np.full(101,rad(-4.)),3.); put('list',-rad(s(m(R,'pelvis_obliquity'))),2.); put('rot',hp,3.); put('lumbar_rot',sh-hp,4.); put('lumbar_bend',rad(s(m(R,'trunk_side_lean'))+s(m(R,'pelvis_obliquity'))),3.); put('lumbar_ext',np.full(101,rad(-4.)),3.)
    for sd,l in(('r',False),('l',True)): put('arm_flex_'+sd,rad(m(R,'shoulder_flexion')+8),6.,l); put('elbow_'+sd,rad(np.minimum(m(R,'elbow_flexion')-8,100)),7.,l); put('arm_add_'+sd,np.full(101,rad(-13)),4.); put('arm_rot_'+sd,np.full(101,rad(12)),6.)
    for sd in 'rl':          # shoes against bare feet: these three turns and the height bring the soles onto the floor during the published standing phase (fitrun.py)
        for k,z in zip(('hip_flex','knee','ankle'),RUN0[1:]): Q[:,D[k+'_'+sd]]+=rad(z)
    toes(B,Q); h=per(m(R,'pelvis_height')/1000)(x); Q[:,1]=h+RUN0[0]; W[:,1]=1/.012**2; return Q,W,dict(height=h)
def extra(W,B):
    def f(s,q,v,a,o,tau,p):
        """feet near the middle line (published step width 9.6 cm, spread 3), no hard landings; the last four entries (right heel, right ball, left heel, left ball: depth in cm) let single moments be told whether a foot touches"""
        l=0; w=B.mass*9.81
        for sd,sg in(('r',1),('l',-1)):
            z=o['K']['foot_'+sd]['pos'][2]*sg; l=l+W['width']*((z-W['half'])/.02)**2; g=o['grf'][sd][1]/w-W['cap']; l=l+W['land']*(.5*(g+ca.sqrt(g*g+.0025)))**2
        n=o['deep']['r']; k=o['deep']['l']; return l,[(n[0]+n[1])*50,(n[3]+n[5])*50,(k[0]+k[1])*50,(k[3]+k[5])*50],[-np.inf]*4
    return f
def start(B,Q,tau,stride):
    """hips over the feet: the foot that stands does not move, and no foot below the floor"""
    Q=Q.copy(); n=len(tau); Q[:,0]=tau*stride/2
    for i in range(0 if abs(Q[:,1]).max()>0 else n):
        P=B.fk(Q[i]); low=min((P[bd][0]@c+P[bd][1])[1]-r for sd in 'rl' for _,bd,c,r,_ in B.touch[sd]); Q[i,1]=-low-.003
    return Q
if __name__=='__main__':
    N=int(sys.argv[1]); out=sys.argv[2]; rest=sys.argv[3:]; kv=dict(a.split('=') for a in rest if '=' in a); ini=[a for a in rest if '=' not in a]; g=lambda k,d:float(kv.get(k,d))
    speed=g('speed',1.31); B=Body(kv.get('body','data/body_w.npz')); M=Muscles(kv.get('mus','data/muscles.npz')); W=dict(act=g('act',1),vol=g('vol',1),act3=g('act3',0),dF=g('dF',.002),acc=g('acc',.05),e=g('e',1),arm=.05,pas=g('pas',.05),track=g('track',.05),head=.05,headrate=.01,width=g('width',.005),half=g('half',.052),land=g('land',0),cap=g('cap',1.2))
    Contact.vt=g('vt',.1); Contact.heel=g('heel',1.); pt=Point(B,M,'mirror',None,W,extra=extra(W,B)); pr=Problem(pt,N,int(kv.get('threads',2))); nq,nm,nz=pt.nq,pt.nm,pt.nz; T=g('T',.5425); tau=pr.tau(); run='run' in kv; gd=guide_run if run else guide; Q,Wt,avg=gd(B,pt,tau); fine=np.linspace(0,1,300); Qf,_,av=gd(B,pt,fine); Qf=start(B,Qf,fine,speed*2*T)
    if 0: k=int(.33*300); Qf[:,1]=av['height']-av['height'][k]+Qf[k,1]                # in the air the feet say nothing about the height
    from scipy.ndimage import gaussian_filter1d
    Qf[:,1]=gaussian_filter1d(Qf[:,1],12,mode='nearest'); cs=CubicSpline(fine*T,Qf); t=tau*T
    x0=np.zeros(pr.n); lb=np.full(pr.n,-np.inf); ub=np.full(pr.n,np.inf); sl=pt.sl; x0[0]=T; lb[0],ub[0]=g('Tmin',.53),g('Tmax',.56); lo=np.zeros(nz); hi=np.zeros(nz)
    for i,j in enumerate(pt.fd):
        n=DOF[j]; k=n[:-2] if n[-2:] in('_r','_l') else n
        a,b=dict(tx=(-.3,1.2),ty=(-.16,.10),tz=(-.08,.08),tilt=(-.3,.3),list=(-.25,.25),rot=(-.35,.35),neck_ext=(-.4,.4),neck_bend=(-.3,.3),neck_rot=(-.4,.4),arm_flex=(-1.,1.),arm_add=(-.6,.1),arm_rot=(-.8,.8),elbow=(.05,2.2)).get(k) or rad(np.array(STOP[k])+[-12,12]); lo[i],hi[i]=a,b
    lo[sl['v']],hi[sl['v']]=-20/SV,20/SV; lo[sl['a']],hi[sl['a']]=-600/SA,600/SA; lo[sl['act']],hi[sl['act']]=.01,1; lo[sl['F']],hi[sl['F']]=0.,1.8; lo[sl['dF']],hi[sl['dF']]=-20,20; r=g('help',60); lo[sl['e']],hi[sl['e']]=-r/SE,r/SE
    lb[pr.oZ:]=np.tile(lo,pr.P); ub[pr.oZ:]=np.tile(hi,pr.P); lb[pr.oU:pr.oZ]=-20/5.; ub[pr.oU:pr.oZ]=70/5.; o=pr.o0; lb[o:o+pr.nx0]=lo[pr.st]; ub[o:o+pr.nx0]=hi[pr.st]
    Z=np.zeros((pr.P,nz)); Z[:,sl['q']]=cs(t); Z[:,sl['v']]=cs(t,1)/SV; Z[:,sl['a']]=cs(t,2)/SA; Z[:,sl['act']]=.08; Z[:,sl['F']]=.08; s0=np.r_[cs(0),cs(0,1)/SV,np.full(nm,.08),np.full(nm,.08)]
    if ini:
        old=np.load(ini[0]); x0[0]=T=old['x'][0]; X=np.r_[old['x0'][None],old['Z'][:,pr.st]]; tt=np.r_[0,old['tau']]; Z=np.array([np.interp(tau,old['tau'],c) for c in old['Z'].T]).T; Z[:,pr.st]=np.array([np.interp(tau,tt,c) for c in X.T]).T; s0=old['x0']
        if len(old['tau'])==len(tau): Z=old['Z'].copy()
    Z=np.clip(Z,lo+1e-4,hi-1e-4); x0[pr.oZ:]=Z.ravel(); x0[o:o+pr.nx0]=np.clip(s0,lb[o:o+pr.nx0],ub[o:o+pr.nx0]); A=np.r_[s0[None,-nm:],Z[2::3][:,sl['act']]]; x0[pr.oU:pr.oZ]=(np.diff(A,axis=0)/(T/N)/5.).ravel()
    # the end is the mirror image of the beginning, one step on
    a=pr.state(0); b=pr.state(N); rows=[];cols=[];vals=[]; n=0; m=np.arange(nq)
    for off,(perm,sign) in((0,(SWAP,FLIP)),(nq,(SWAP,FLIP)),(2*nq,(M.swap,np.ones(nm))),(2*nq+nm,(M.swap,np.ones(nm)))):
        k=len(perm); rows+=[n+np.arange(k)]*2; cols+=[b[off:off+k],a[off+perm]]; vals+=[np.ones(k),-sign]; n+=k
    rows.append([0]); cols.append([0]); vals.append([-speed]); pr.linear(np.concatenate(rows),np.concatenate(cols),np.concatenate(vals),np.zeros(n),np.zeros(n)); lb[a[0]]=ub[a[0]]=0
    P=np.zeros((pr.P,pt.np)); P[:,:nq]=Q; P[:,nq:2*nq]=Wt; P[:,2*nq]=1; P[:,[nq,nq+2]]=0
    pr.special=[(0,3,.0,.3),(0,4,-np.inf,.0)]        # the cycle begins when the right heel touches (0 to 3 mm deep), the ball of the foot still in the air
    if not run: pr.special+=[(k,3,g('press',.2),2.) for k,z in enumerate(tau/2) if .02<z<.12]           # and then carries: the heel stays pressed in while the body rolls over it
    if run:           # feet in the air when runners are in the air (published: toes leave at 39 % of the cycle), on the floor when they stand
        for k,z in enumerate(tau/2):
            if .41<z: pr.special+=[(k,3,-np.inf,0),(k,4,-np.inf,0)]
            if z<.495: pr.special+=[(k,5,-np.inf,0),(k,6,-np.inf,0)]
            if .06<z<.33: pr.special.append((k,4,0,2.))
    pr.build(); print('start: cost %s, largest miss %.3g'%tuple((lambda f,g:(float(f),np.maximum(np.maximum(pr.lbg-np.array(g).ravel(),np.array(g).ravel()-pr.ubg),0).max()))(*pr.Fv(x0,P.ravel()))),flush=True)
    opt={'ipopt.max_iter':int(kv.get('iter',300))}
    opt['ipopt.obj_scaling_factor']=float(kv.get('obj',1000 if ini else 1))          # loose from nothing, tight when polishing
    if ini: opt.update({'ipopt.mu_init':g('mu',1e-3),'ipopt.mu_strategy':'monotone'})
    x,lam=pr.solve(x0,P.ravel(),lb,ub,opt); d=pr.series(x); np.savez(out,x=x,x0=x[o:o+pr.nx0],Z=x[pr.oZ:].reshape(pr.P,nz),tau=pr.tau(),fd=pt.fd,mode='mirror',stride=2*speed*x[0],speed=speed,info=str(pr.info),weights=str(W),names=M.names,guide=Q,guidew=Wt,body=kv.get('body','data/body_w.npz'),mus=kv.get('mus','data/muscles.npz'),**{'s_'+k:v for k,v in d.items()})
    print('T half %.3f s'%x[0],'largest help Nm',np.abs(d['e']).max(0).round(1),[DOF[j] for j in pt.em])
