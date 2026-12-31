"""Side bend in a wide stand: side (a loop: to her right with the left arm over the head, then the mirror image), side_in (from standing, the left foot steps out), side_out_right and side_out_left (from either side back to standing, the left foot steps in again, so that she ends where she began).
usage: side.py side|side_in|side_out_right|side_out_left intervals out.npz [older.npz] [stand=stand.npz] [side=side.npz] [key=value ...]
Phase 0 of the loop is the first deep point to her right. Guides: a handful of angles chosen by us after our target (KEYS), no recording."""
from drive import *
from spot import stance, path, turned, rest0, APART
WIDE=.38; T1=3.7; SHIFT=-(WIDE-APART)/2               # middle of the feet apart; seconds a side; the loop stands this far to her left of where she stood (solver: z to the right)
FT=('hold','x','z','head','flat'); PX=[a+s for s in 'rl' for a in FT]+['tz','tzw']
def extra(s,q,v,a,o,tau,p):
    x=dict(zip(PX,ca.vertsplit(s.px))); l=x['tzw']*((q[2]-x['tz'])/.02)**2; l=l+s.skid*(o['skid']['r']+o['skid']['l']) if s.skid else l; d=[]
    for k in 'rl':
        t=o['K']['toes_'+k]['pos']; f=o['K']['foot_'+k]['R']; n=o['deep'][k]; l=l+.05*x['hold'+k]*(((t[0]-x['x'+k])/.002)**2+((t[2]-x['z'+k])/.002)**2+((f[2,0]-x['head'+k])/.01)**2)+.02*x['flat'+k]*sum(((n[i]-.0015)/.004)**2 for i in(0,1,3,5)); d+=[(n[i]+n[j])*50 for i,j in((0,1),(3,5),(6,7))]
    return l,d,[-np.inf]*6
# seconds, degrees. bend: chest against the vertical to her right (the whole spine shares it); hips: centimetres to her right; for each arm: how far it is lifted sideways, bend of the elbow, turn outwards
UP=dict(lift=166,elbow=38,out=78); LOW=dict(lift=0,elbow=12,out=0)
def arm(t,up,down):
    """1 while the arm is over the head, 0 while it hangs; elbow: folds more while passing"""
    e=lambda a,b:(lambda x:x**3*(10-15*x+6*x*x))(np.clip((t-a)/(b-a),0,1)); return e(*up)-e(*down)
def keys(kind,t):
    """bend, hips, left arm, right arm at times t"""
    B1=[(0,33),(.77,29),(1.533,33),(2.5,0),(3.7,-33)]; H1=[(0,-9),(.77,-8),(1.533,-9),(2.5,0),(3.7,9)]
    if kind=='side': return path(t,B1),path(t,H1),arm(t,(-9,-8),(1.55,3.3)),arm(t,(1.75,3.55),(9,10))
    if kind=='side_in': return path(t,[(0,0),(1.0,0),(2.35,33)]),path(t,[(0,0),(.42,6.5),(.85,5),(1.1,-3),(2.35,-9)]),arm(t,(.95,2.3),(9,10)),0*t
    s=1 if kind=='side_out_right' else -1; b=path(t,[(0,33),(.95,0),(2.2,0)])*s; h=path(t,[(0,-9*s),(.55,3 if s>0 else 12),(1.0,9.5+6.5),(1.55,9.5+4),(2.2,9.5)]); a=arm(t,(-9,-8),(.05,1.25)); return b,h,(a if s>0 else 0*t),(0*t if s>0 else a)
# the hanging hand keeps clear of the thigh while the hips go over and the feet stand apart: how far that arm is held out then (degrees more than hanging)
CLEAR=dict(side_in=[(-.1,0),(0,0),(.38,11),(1.3,14),(1.75,9),(2.35,0),(2.4,0)],side_out_right=[(-.1,0),(0,0),(.7,12),(1.4,14),(2.2,0),(2.3,0)],side_out_left=[(-.1,0),(0,0),(.4,13),(1.4,14),(2.2,0),(2.3,0)])
STEP=dict(side_in=(.52,.95,.03,'out'),side_out_right=(1.05,1.55,.05,'in'),side_out_left=(1.05,1.55,.05,'in'))          # left foot: lifts, lands, how high (m)
def guess(B,q,feet,last=None):
    """hips stay, both legs bend until the feet are where they should be: feet[side] = (x, y, z of the toe joint, sine of the heading). Knees never quite straight, there the leg could snap to either side. last: the moment before"""
    from scipy.optimize import least_squares
    q=q.copy(); ids=[D['ty']]+[D[n+'_'+s] for s in 'rl' for n in('hip_flex','hip_add','hip_rot','knee','ankle','subtalar')]; q0=q[ids].copy(); q0[0]-=.008; k=[ids.index(D['knee_'+s]) for s in 'rl']; lo=np.full(len(ids),-9.); q0[k]=rad(5); lo[k]=rad(3)
    def f(p):
        q[ids]=p; F=B.fk(q); r=[(p-q0)*.6]
        for s in 'rl': X,O=F['toes_'+s][1],F['foot_'+s][0]; r.append(np.r_[(X-np.array(feet[s][:3]))*200,(O[2,0]-feet[s][3])*40,O[1,2]*40,O[1,0]*40])
        return np.concatenate(r)
    f(least_squares(f,q0 if last is None else np.maximum(last[ids],lo+1e-3),bounds=(lo,9.)).x); return q
if __name__=='__main__':
    f,kv,g=args(); kind,N,out=f[0],int(f[1]),f[2]; old=f[3] if len(f)>3 else None; B=Body(); M=Muscles(); x,z,h=stance(B); rest=rest0(B,g('stand','stand.npz')); loop=kind=='side'; T=T1 if loop else dict(side_in=2.35).get(kind,2.2); Contact.heel=g('heel',1.)
    W=dict(act=1.,vol=g('vol',1.),dF=.002,acc=g('acc',.05),e=1.,arm=.05,pas=.05,track=g('track',.03),head=0.,headrate=.01); pt=Point(B,M,'mirror' if loop else 'full',None,W,extra=extra,stick=True,npx=len(PX),skid=g('skid',0. if loop else .5)); mesh=None
    if not loop: a,b,_,_=STEP[kind]; c=np.unique(np.round(np.r_[np.linspace(0,a,max(2,round(a/.15))+1),np.linspace(a,b,5),np.linspace(b,b+.15,4),np.linspace(b+.15,T,max(2,round((T-b-.15)/.16))+1)],5)); mesh=np.diff(c); N=len(mesh)
    dr=Drive(pt,N,T,mesh,low=g('low',.03),rate=g('rate',3.),vmax=12.,amax=300.,help=g('help',60.),lim=dict(arm_rot=(-1.6,1.6),lumbar_bend=(-.75,.75))); t=dr.tau*T; fine=np.linspace(0,T,60); y0=B.fk(rest)['toes_r'][1][1]; w0=-WIDE/2+APART/2
    far=-(WIDE-APART) # how far out the left foot goes
    def foot(t):
        """left toe joint: sideways and height"""
        if loop: return np.full(len(t),-z+far)-SHIFT,0*t
        a,b,hi,way=STEP[kind]; u=np.clip((t-a)/(b-a),0,1); v=np.clip((u-.12)/.74,0,1); s=v**3*(10-15*v+6*v*v); s=s if way=='out' else 1-s; return -z+far*s,hi*np.sin(np.pi*u)**2
    def gd(t):
        bend,hips,al,ar=keys(kind,t); Q=np.tile(rest,(len(t),1)); zl,yl=foot(t); zr=z-(SHIFT if loop else 0); hip0=0 if loop else (hips*0 if kind=='side_in' else 0*hips)
        Q[:,D['list']]=rad(bend)*.22; Q[:,D['lumbar_bend']]=rad(bend)*.86;          # the pelvis tilts with the shift of the hips, so that both legs stay straight
        Q[:,D['neck_bend']]=rad(bend)*.24; base=(0*t if loop else (np.interp(t,[0,.6,1.2],[0,0,SHIFT]) if kind=='side_in' else np.full(len(t),SHIFT))); Q[:,2]=base+hips/100
        out=0*t if loop else rad(path(t,CLEAR[kind]))
        for s,u in(('l',al),('r',ar)):
            sg=1 if s=='r' else -1; hang=rad(np.clip(sg*bend,0,99))*1.02+out; Q[:,D['arm_add_'+s]]=rest[D['arm_add_r']]-(1-u)*hang-u*rad(UP['lift']-10); Q[:,D['elbow_'+s]]=rest[D['elbow_r']]+u*rad(UP['elbow']-15)+rad(45)*4*u*(1-u)*(1 if s=='l' or not loop else .6); Q[:,D['arm_rot_'+s]]=rest[D['arm_rot_r']]-u*rad(UP['out'])
        w=np.tile([0 if j<3 else 1/rad(dict(list=3,rot=3,lumbar_bend=4,lumbar_rot=3,lumbar_ext=3,tilt=3,neck_bend=4,neck_rot=3,neck_ext=4,hip_flex=8,knee=5,arm_flex=5,arm_add=5,arm_rot=8,elbow=6).get(side(DOF[j]),8))**2 for j in range(ND)],(len(t),1))
        if not loop:          # the trunk stays upright while the foot steps
            y=(t<STEP[kind][1]) if kind=='side_in' else (t>STEP[kind][0]-.25); w[:,D['lumbar_bend']]*=1+8*y; w[:,D['neck_bend']]*=1+3*y
        P=np.zeros((len(t),len(PX))); c=lambda n:P[:,PX.index(n)]; on=np.ones(len(t),bool) if loop else (t<STEP[kind][0]+.01)|(t>STEP[kind][1]-.01)
        c('holdr')[:]=1; c('xr')[:]=x; c('zr')[:]=zr; c('headr')[:]=h; c('flatr')[:]=1; c('holdl')[:]=on; c('xl')[:]=x; c('zl')[:]=zl; c('headl')[:]=-h; c('flatl')[:]=on; c('tz')[:]=Q[:,2]; c('tzw')[:]=g('tzw',.01); return Q,w,P,zl,yl,zr
    def start(t):
        Q,_,_,zl,yl,zr=gd(t); o=[]
        for i,q in enumerate(Q): o.append(guess(B,q,dict(r=(x,y0,zr,h),l=(x,y0+yl[i],zl[i],-h)),o[-1] if o else None))
        return np.array(o)
    if 'guide' in kv: preview(out,fine,start(fine)); raise SystemExit
    Q,Wt,P=gd(t)[:3]; Q[:]=start(t)
    if old: dr.guess(old=old)
    else: dr.guess(CubicSpline(fine,start(fine),bc_type='natural'))
    pr=dr.pr; nq,nm=pt.nq,pt.nm; s0=pr.state(0)
    if loop: dr.loop(SWAP,FLIP,0.); dr.lb[s0[0]],dr.ub[s0[0]]=-.3,.3
    else:
        S=np.load(g('stand','stand.npz'),allow_pickle=True)['x0']; L=np.load(g('side','side.npz'),allow_pickle=True)['x0']; m=nm//2; k=16; assert len(S)==2*k+2*m,len(S)
        # the standing state is that of one side: spread it over both
        fd=[0,1,3,6,9]+LEG['r']+list(range(26,30)); SQm=np.zeros((ND,k)); SQm[fd,range(k)]=1
        for i in range(7): SQm[LEG['l'][i],5+i]=1
        for i in range(4): SQm[30+i,12+i]=1
        stand=np.r_[SQm@S[:k],SQm@S[k:2*k],np.tile(S[2*k:2*k+m],2),np.tile(S[2*k+m:],2)]
        if kind=='side_out_left': L=np.r_[L[:nq][SWAP]*FLIP,L[nq:2*nq][SWAP]*FLIP,L[2*nq:2*nq+nm][M.swap],L[2*nq+nm:][M.swap]]
        L=L.copy(); L[2]+=SHIFT; dr.pin(0,stand if kind=='side_in' else L); dr.pin(N,L if kind=='side_in' else stand); a,b,hi,_=STEP[kind]
        for k_,y in enumerate(t):
            if a+.02<y<b-.02: pr.special+=[(k_,i,-np.inf,-.05-(hi*60 if a+.12<y<b-.12 else 0)) for i in(6,7,8)]
            else: pr.special.append((k_,7,0.,.9))
            pr.special.append((k_,4,0.,.9))
    dr.solve(Q,Wt,P,iter=g('iter',300),polish=bool(old) and 'obj' not in kv,mu=g('mu',1e-3),obj=g('obj',0.) or None,out=out,kind=kind,stride=0.,shift=SHIFT if loop else 0.,weights=str(W),keys=str(kv))
