"""Movements on the spot, both sides alike: stand, squat (one of a series, arms level), squat_in, squat_out, jump.
usage: spot.py stand|squat|squat_in|squat_out|jump intervals out.npz [older.npz] [stand=stand.npz] [squat=squat.npz] [key=value ...]
All begin and end in exactly the state (angles, speeds, muscles) of the movement they join. The feet are held where they stand by a price (2 mm, half a degree) and by sticking friction, not by the law of sliding friction, which gives no force without a creep.
Guides, weak: squat: hip, knee and ankle after 12 people (Scherpereel et al. 2023), a little deeper as in our target; trunk, arms and all of the jump: a handful of angles chosen by us (KEYS below), no recording."""
from drive import *
TURN=np.radians(17.5); APART=.19                       # each foot turned out, middle of the feet apart (as in our target)
def stance(B):
    """where the toe joint of the right foot stands (x, z) and which way the foot points"""
    a=B.J['right_foot']; h=np.array([np.cos(TURN),0,np.sin(TURN)]); ank=np.array([a[0],0,APART/2])-.06*np.array([0,0,h[2]]); t=B.J['right_toe_base']-a; return ank[0]+h[0]*np.hypot(t[0],t[2]),ank[2]+h[2]*np.hypot(t[0],t[2]),h[2]
PX=('hold','x','z','head','flat','arm','armw','lean','leanw')
def extra(s,q,v,a,o,tau,p):
    """feet that stay: toe joint and heading; heel and ball on the floor; the arm against the room, the trunk against the vertical"""
    x=dict(zip(PX,ca.vertsplit(s.px))); t=o['K']['toes_r']['pos']; f=o['K']['foot_r']['R']; n=o['deep']['r']; up=q[D['tilt']]+q[D['lumbar_ext']]
    l=.05*x['hold']*(((t[0]-x['x'])/.002)**2+((t[2]-x['z'])/.002)**2+((f[2,0]-x['head'])/.01)**2)+.02*x['flat']*sum(((n[i]-.0015)/.004)**2 for i in(0,1,3,5))+x['armw']*((q[D['arm_flex_r']]+up-x['arm'])/rad(3))**2+x['leanw']*((-up-x['lean'])/rad(3))**2
    if s.skid: l=l+s.skid*o['skid']['r']          # nor skates while it lifts or lands
    return l,[(n[0]+n[1])*50,(n[3]+n[5])*50,(n[6]+n[7])*50],[-np.inf]*3
def path(t,k,still=False):
    """smooth curve through (seconds, value); still: it leaves the first value and reaches the last without speed"""
    k=np.array(k,float); k=np.r_[[k[0]-[.1,0]],k,[k[-1]+[.1,0]]] if still else k; return PchipInterpolator(k[:,0],k[:,1])(np.clip(t,k[0,0],k[-1,0]))
# (seconds, degrees) ... ; thigh: further forwards than when standing, where it leans 4.4 back (so 82.4 is 78 against the vertical); knee: 4 more than our target, because on our body the shins lean further and the thighs would not come down as far; lean: of the trunk; the hip follows from thigh and trunk, the ankle from the shin and the foot
def squat_keys(d,u,T): dn=lambda a,b:[(-9,a),(d[0],a),(d[0]+.5*(d[1]-d[0]),(a+b)/2),(d[1],b),(u[0]+.5*(u[1]-u[0]),(a+b)/2),(u[1],a),(T+9,a)]; return dict(thigh=dn(0,85),knee=dn(3,119),lean=dn(0,33),neck=dn(0,22),foot=[(0,0),(T,0)],share=.95)
JUMP=dict(knee=[(0,3),(.33,5),(.93,96.5),(1.13,62),(1.33,10),(1.5,17),(1.70,32),(1.77,60),(2.13,88),(2.5,45),(2.85,8),(3.21,3)],thigh=[(0,0),(.33,2),(.93,65),(1.13,42),(1.33,3),(1.5,-1),(1.70,20),(1.77,34),(2.13,61),(2.5,30),(2.85,4),(3.21,0)],
    lean=[(0,0),(.33,-1),(.93,37),(1.13,24),(1.33,1),(1.5,-3),(1.70,4),(2.13,14),(2.85,2),(3.21,0)],neck=[(0,0),(.93,22),(1.33,2),(1.5,-2),(2.13,8),(3.21,0)],foot=[(0,0),(1.13,-8),(1.33,-58),(1.5,-48),(1.70,-22),(1.76,0),(3.21,0)],
    arm=[(0,-3),(.33,62),(.62,5),(.93,-60),(1.05,-20),(1.17,75),(1.33,135),(1.5,155),(1.70,120),(2.13,32),(2.75,4),(3.21,-3)],elbow=[(0,15),(.33,85),(.62,25),(.93,10),(1.17,20),(1.5,28),(1.70,40),(2.13,50),(2.75,20),(3.21,15)],share=.95)
OFF,LAND=1.335,1.695                                    # toes leave, balls land: .36 s of free fall
def pose(B,t,K,rest):
    """angles of the guide at times t from keys against the vertical; rest: the standing pose"""
    g=lambda k:rad(path(t,K[k],'arm' in K)) if k in K else 0*t; Q=np.tile(rest,(len(t),1)); r=lambda n:rest[D[n+'_r']]; lean=g('lean'); thigh=g('thigh'); kn=np.maximum(g('knee'),0); shin=kn-thigh; foot=g('foot'); sh=K.get('share',.8)          # so much of the lean comes from the pelvis, the rest from the spine
    Q[:,D['tilt']]=rest[D['tilt']]-sh*lean; Q[:,D['lumbar_ext']]=rest[D['lumbar_ext']]-(1-sh)*lean; Q[:,D['neck_ext']]=rest[D['neck_ext']]+g('neck'); k0=r('knee')-rad(3)*('knee' in K)
    for s in 'rl': Q[:,D['hip_flex_'+s]]=r('hip_flex')+thigh+sh*lean; Q[:,D['knee_'+s]]=k0+kn; Q[:,D['ankle_'+s]]=r('ankle')+shin+foot-(k0+rad(3)*('knee' in K)-r('knee')); Q[:,D['mtp_'+s]]=np.clip(-foot,0,rad(38))*(t<OFF)
    return Q
def place(B,Q,on):
    """hips where the standing foot stays: toe joint on its place, sole on the floor; in between a straight line forwards and free fall"""
    x,z,h=stance(B); Q=Q.copy()
    for q in Q:
        q[:3]=0; F=B.fk(q); low=min((F[b][0]@c+F[b][1])[1]-r for n,b,c,r,_ in B.touch['r']); q[0]=x-F['toes_r'][1][0]; q[1]=-low-.003
    if not on.all():
        i=np.where(~on)[0]; a,b=i[0]-1,i[-1]+1; w=np.linspace(0,1,b-a+1); y=(1-w)*Q[a,1]+w*Q[b,1]; Q[a:b+1,0]=(1-w)*Q[a,0]+w*Q[b,0]; Q[a:b+1,1]=y+4*w*(1-w)*.16
    return Q
def turned(B,q):
    """the app's standing pose with the feet of our stance: closer together, turned out"""
    from scipy.optimize import least_squares
    x,z,h=stance(B); q=q.copy(); i=[D[n+'_r'] for n in('hip_add','hip_rot','ankle','subtalar')]; j=[D[n+'_l'] for n in('hip_add','hip_rot','ankle','subtalar')]
    def f(p): q[i]=q[j]=p; F=B.fk(q); return np.r_[(F['toes_r'][1][2]-z)*300,(F['foot_r'][0][2,0]-h)*100,(F['foot_r'][0][1]@[0,1,0]-1)*300,F['foot_r'][0][1,2]*60,F['foot_r'][0][1,0]*60]
    f(least_squares(f,q[i]).x); return q
SD=dict(tilt=4,lumbar_ext=4,neck_ext=6,hip_flex=9,hip_add=6,hip_rot=6,knee=7,ankle=8,subtalar=6,mtp=8,arm_flex=8,arm_add=1,arm_rot=1.5,elbow=2)          # the arms tight, or they shake to help the legs
def rest0(B,f): return B.rest if not f else (lambda d:(lambda q:(q.__setitem__(d['fd'],d['x0'][:len(d['fd'])]),[q.__setitem__(LEG['l'][k],q[LEG['r'][k]]) for k in range(7)],[q.__setitem__(30+k,q[26+k]) for k in range(4)],q)[-1])(np.zeros(ND)))(np.load(f,allow_pickle=True))
if __name__=='__main__':
    f,kv,g=args(); kind,N,out=f[0],int(f[1]),f[2]; old=f[3] if len(f)>3 else None; B=Body(); M=Muscles(); x,z,h=stance(B); st=g('stand',''); mesh=None; T=dict(stand=1.,squat=3.8,squat_in=.7667,squat_out=1.7,jump=3.21)[kind]
    rest=turned(B,B.rest) if kind=='stand' else rest0(B,st); W=dict(act=1.,vol=g('vol',1.),dF=.002,acc=g('acc',.05),e=1.,arm=.1,pas=.05,track=g('track',.02),head=.05,headrate=.01,jerk=g('jerk',.006 if kind=='jump' else 0.)); Contact.heel=g('heel',1.)
    if kind=='jump': mesh=np.r_[[.115]*3,[.1]*6,[.05]*7,[.0367]*1,[.06]*6,[.0225]*8,[.06]*5,[.1]*5,[.1286]*3]; N=len(mesh)
    pt=Point(B,M,'sym',None,W,extra=extra,stick=True,npx=len(PX),skid=g('skid',1.*(kind=='jump'))); jump=kind=='jump'; dr=Drive(pt,N,T,mesh,low=g('low',.03),rate=g('rate',6. if jump else 3.),vmax=25. if jump else 10.,amax=900. if jump else 200.,help=g('help',60.),lim=dict(tx=(-.4,.4),ankle=rad(np.array([-62,40])) if jump else None)); fd=list(pt.fd); fi=lambda n:fd.index(D[n]); t=dr.tau*T; fine=np.linspace(0,T,500)
    LOOP=np.load(g('squat','squat.npz'),allow_pickle=True) if kind in('squat_in','squat_out') else None; CUT=int(LOOP['cut']) if LOOP is not None else int(g('cut',2))          # border of the loop at which the way in ends: the knees have just begun to bend
    KEYS=dict(stand={},squat=squat_keys((.3,1.9),(1.9,3.5),3.8),jump=JUMP,squat_out={},squat_in={})[kind]
    if kind=='squat_in': tc=float(LOOP['s_T'])*(LOOP['tau'][3*CUT-1]); KEYS=squat_keys((.3+T-tc,1.9+T-tc),(9,10),9)
    def gd(t):
        Q=pose(B,t,KEYS,rest); on=np.ones(len(t),bool) if not jump else (t<OFF)|(t>LAND); arm=np.full(len(t),rest[D['arm_flex_r']]+rest[D['tilt']]+rest[D['lumbar_ext']]); el=np.full(len(t),rest[D['elbow_r']]); f=0*t; e=lambda a,b:(lambda x:x**3*(10-15*x+6*x*x))(np.clip((t-a)/(b-a),0,1))
        if kind=='squat': f=1+0*t
        if kind=='squat_in': f=e(0,.76)
        if kind=='squat_out': f=1-e(.03,1.5)
        if jump: arm=rad(path(t,JUMP['arm'],True)); el=rad(path(t,JUMP['elbow'],True))+0*t
        else: arm=arm+f*(rad(88)-arm); el=el+f*(rad(6)-el)
        for s in 'rl':
            Q[:,D['arm_flex_'+s]]=arm-Q[:,D['tilt']]-Q[:,D['lumbar_ext']]; Q[:,D['elbow_'+s]]=el; Q[:,D['arm_add_'+s]]=rest[D['arm_add_r']]+f*(rad(-2)-rest[D['arm_add_r']])+(rad(-8)*np.clip(np.sin((t-1)*2),0,1) if jump else 0); Q[:,D['arm_rot_'+s]]=rest[D['arm_rot_r']]*(1-f)
        Q=place(B,Q,on); w=np.array([0 if j<3 else 1/rad(SD[side(DOF[j])])**2 for j in fd]); w=np.tile(w,(len(t),1)); w[:,fi('arm_flex_r')]=0; w[:,[fi('tilt'),fi('lumbar_ext')]]*=.3
        if jump:          # the dip and the landing as deep as wanted, or least effort makes both shallow
            for n in('knee_r','hip_flex_r','ankle_r'): w[:,fi(n)]*=1+g('deep',40.)*(np.exp(-((t-.93)/.15)**2)+np.exp(-((t-2.13)/.2)**2))
        P=np.zeros((len(t),len(PX))); c=lambda n:P[:,PX.index(n)]; hold=np.where(on,1.,0.); flat=np.where(on,1.,0.)
        if jump: hold=np.where((t<OFF)|(t>LAND-.01),1.,0.); flat=np.where((t<OFF-.23)|(t>LAND+.08),1.,0.)
        c('hold')[:]=hold; c('x')[:]=x; c('z')[:]=z; c('head')[:]=h; c('flat')[:]=flat*(.05 if kind=='stand' else 1); c('arm')[:]=arm; c('armw')[:]=.02 if not jump else .006; c('lean')[:]=-(Q[:,D['tilt']]+Q[:,D['lumbar_ext']]); c('leanw')[:]=g('lean',.02) if kind in('squat','squat_in') else .008
        return Q[:,fd],w,P,Q
    if 'guide' in kv: preview(out,fine[::5],gd(fine[::5])[3]); raise SystemExit
    Q,Wt,P,_=gd(t)
    if old: dr.guess(old=old)
    else: Qf=gd(fine)[0]; dr.guess(CubicSpline(fine,Qf,bc_type='clamped' if kind!='squat_in' else 'not-a-knot'))
    pr=dr.pr; nq=pt.nq; s0=pr.state(0)
    if kind=='stand': dr.ub[np.concatenate([pr.iz(k,np.arange(*pt.sl['act'].indices(pt.nz))) for k in range(pr.P)]+[s0[-pt.nm:]])]=g('most',.07); dr.loop(); k0=fi('knee_r'); dr.lb[s0[k0]],dr.ub[s0[k0]]=rad(2),rad(g('knee',5.)); [dr.lb.__setitem__(np.concatenate([pr.iz(k,np.arange(*pt.sl[c].indices(pt.nz))) for k in range(pr.P)]),0) or dr.ub.__setitem__(np.concatenate([pr.iz(k,np.arange(*pt.sl[c].indices(pt.nz))) for k in range(pr.P)]),0) for c in('v','a','dF')]; dr.lb[s0[nq:2*nq]]=dr.ub[s0[nq:2*nq]]=0; dr.lb[s0[0]],dr.ub[s0[0]]=-.4,.4
    elif kind=='squat':
        dr.loop(); dr.lb[s0[0]],dr.ub[s0[0]]=-.4,.4; dr.lb[s0[nq:2*nq]]=dr.ub[s0[nq:2*nq]]=0; k0=fi('knee_r'); s=Q[:,k0]
        for k in np.where(s>s.min()+.9*np.ptp(s))[0]: dr.lb[pr.iz(k,k0)]=s[k]-rad(2)                # this deep at least, along the whole bottom
    else:
        S=np.load(st,allow_pickle=True)['x0']; a=S if kind!='squat_out' else LOOP['x0']; b=S if kind!='squat_in' else LOOP['Z'][3*CUT-1][pr.st]; dr.pin(0,a); dr.pin(N,b)
        if jump:
            for k,y in enumerate(t):
                if OFF<y<LAND: pr.special+=[(k,i,-np.inf,-.05) for i in(0,1,2)]
                if y<OFF-.02: pr.special+=[(k,2,0.,.32),(k,1,-np.inf,.35)]          # cm in the floor
                if LAND+.03<y: pr.special+=[(k,1,0.,.45),(k,2,-np.inf,.38),(k,0,-np.inf,.36)]
    dr.solve(Q,Wt,P,iter=g('iter',300),polish=bool(old) and 'obj' not in kv,mu=g('mu',1e-3),obj=g('obj',0.) or None,out=out,kind=kind,cut=CUT if kind=='squat' else 0,stride=0.,weights=str(W),keys=str(kv))
