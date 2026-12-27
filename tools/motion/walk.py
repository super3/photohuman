"""Walking and running: half a cycle is solved, the other half is its mirror image, and it ends where it began, one step further on. Phase 0 = the right heel lands.
usage: walk.py intervals out.npz [older.npz] speed=1.13 [run=1] [key=value ...]
Weak guides, all averages of many people (averages.py): joint angles; height of the hips; how strongly the muscles at the back and the front of the thigh work (keys ham, quad), which the least effort alone would leave out before and after the heel lands; in walking the torque at the ankle (key roll), so that the weight does not leave the heel too early. Given: speed, step length, when the toes leave.
Not given: floor forces, all other torques and muscles."""
import json
from drive import *
import averages as av
HIP0=-2.6                    # degrees: with it both feet of our body reach the floor at heel strike when the hips are as low as in the averages
WIDE=4.          # degrees: so much further out than when standing the arms of a walker hang, or the fingers brush through the thighs of broader people
RUN=dict(T=lambda v:60/(180+9.8*(v-2.64)),off=lambda v:.39-.028*(v-2.64))          # half a cycle in seconds (180 steps a minute at 2.64 m/s, as in our target; how it grows: Fukuchi et al. 2017), share of the cycle a foot is on the floor
HAM=('bflh','semimem','semiten'); QUAD=('vaslat','vasmed','vasint')
def lay(B,x,rows):
    """rows: name -> (curve in degrees over the right leg's cycle, how roughly in degrees); _r is laid over the left side half a cycle later. x: parts of the cycle"""
    Q=np.zeros((len(x),ND)); W=np.zeros_like(Q)
    for n,(y,sd) in rows.items():
        f=av.per(y) if np.ndim(y) else (lambda z,y=y:np.full(len(z),float(y)))
        for m,l in ((n,0),) if n in D else ((n+'_r',0),(n+'_l',.5)): Q[:,D[m]]=rad(f(x+l)); W[:,D[m]]=1/rad(sd)**2
    return Q,W
def toes(B,Q):
    """toes lie flat while the heel rises"""
    r=B.rest
    for sd in 'rl': q=lambda k:Q[:,D[k+'_'+sd]]; p=Q[:,D['tilt']]+q('hip_flex')-q('knee')+q('ankle')-(r[D['hip_flex_r']]-r[D['knee_r']]+r[D['ankle_r']]); Q[:,D['mtp_'+sd]]=np.clip(-p,0,rad(45))*(q('knee')<rad(48))
def low(B,v,_={}):
    """how low the hips go on average so that the standing sole is on the floor"""
    if v not in _: x=np.linspace(0,.499,20); _[v]=-.003-np.mean(soles(B,guide_walk(B,x,v,0.)[0]).min((1,2)))
    return _[v]
def guide_walk(B,x,v,deep=None):
    deg=np.degrees; r=lambda k:deg(B.rest[D[k+'_r']]); st=av.A['walk_131']['stand']; s=lambda y:y-np.mean(y[:-1]); d=lambda n:av.walk(v,n)-av.walk(1.31,n); L=av.walk0          # d: how the curve changes from 1.31 m/s to this speed
    turn=s(L('pelvis_turn'))+s(d('pelvis_rotation')); sh=s(L('shoulders_turn'))+s(d('shoulder_line_rotation')); drop=s(L('pelvis_drop'))-s(d('pelvis_obliquity')); arm=(L('arm_own')+av.other(L('arm_other')))/2+d('shoulder_flexion'); el=(L('elbow_own')+av.other(L('elbow_other')))/2+d('elbow_flexion')
    Q,W=lay(B,x,dict(hip_flex=(r('hip_flex')+L('hip_flexion')-st['hip_flexion']+HIP0+d('hip_flexion'),6),hip_add=(L('hip_adduction')+d('hip_adduction'),4),hip_rot=(r('hip_rot'),5),knee=(r('knee')+L('knee_flexion')-st['knee_flexion']+d('knee_flexion'),5.5),ankle=(r('ankle')+L('ankle_dorsiflexion')-st['ankle_dorsiflexion']+d('ankle_dorsiflexion'),4),
        tilt=(-2.,2),list=(drop,1.4),rot=(turn,2.8),lumbar_rot=(sh-s(L('hips_turn'))-s(d('pelvis_rotation')),3),lumbar_bend=(-drop,1.8),lumbar_ext=(-1.,2),
        arm_flex=(s(arm)+r('arm_flex'),4),elbow=(el-8,5),arm_add=(r('arm_add')-WIDE,2.5),arm_rot=(r('arm_rot'),4)))
    toes(B,Q); h=L('pelvis_height_mm')+d('pelvis_height'); f=av.per(h); Q[:,1]=f(x)/1000+(low(B,v) if deep is None else deep); W[:,1]=1/.008**2; return Q,W
def guide_run(B,x,v,fit=None):
    deg=np.degrees; r=lambda k:deg(B.rest[D[k+'_r']]); s=lambda y:y-np.mean(y[:-1]); R=lambda n:av.run(v,n); st=av.A['walk_131']['stand']; L=av.walk0
    zero=dict(hip_flex=np.mean(r('hip_flex')+L('hip_flexion')-st['hip_flexion']-av.walk(1.31,'hip_flexion')),knee=np.mean(r('knee')+L('knee_flexion')-st['knee_flexion']-av.walk(1.31,'knee_flexion')),ankle=np.mean(r('ankle')+L('ankle_dorsiflexion')-st['ankle_dorsiflexion']-av.walk(1.31,'ankle_dorsiflexion')),hip_add=np.mean(L('hip_adduction')-av.walk(1.31,'hip_adduction')))          # the zero of each laboratory is another one: laid over each other in walking
    f=dict(y=0.,hip_flex=0.,knee=0.,ankle=0.) if fit is None else fit; turn=s(R('pelvis_rotation')); tilt=-(R('pelvis_tilt')-np.mean(av.walk(1.31,'pelvis_tilt'))); up=s(R('pelvis_obliquity')); arm=run_arms(v); lean=-(R('trunk_lean')-1.)
    Q,W=lay(B,x,dict(hip_flex=(R('hip_flexion')+zero['hip_flex']+f['hip_flex'],6),hip_add=(R('hip_adduction')+zero['hip_add'],4),hip_rot=(r('hip_rot'),5),knee=(R('knee_flexion')+zero['knee']+f['knee'],7),ankle=(R('ankle_dorsiflexion')+zero['ankle']+f['ankle'],6),
        tilt=(tilt,2.5),list=(-up,2),rot=(turn,3),lumbar_rot=(s(R('shoulder_line_rotation'))-turn,4),lumbar_bend=(s(R('trunk_side_lean'))+up,3),lumbar_ext=(lean-tilt,2.5),
        arm_flex=(arm['arm_flex'],4),elbow=(arm['elbow'],5),arm_add=(arm['arm_add'],3),arm_rot=(arm['arm_rot'],5)))
    toes(B,Q); h=av.per(R('pelvis_height'))(x)/1000; Q[:,1]=h+f['y']; W[:,1]=1/.012**2; return Q,W
def run_arms(v):
    """the four angles of a runner's arm over the cycle, degrees, at av.G (arms.py): wrist, elbow and upper arm as on average, the hands clear of hips and waist"""
    from arms import basis; R=json.load(open(data('run_arms.json')))['runs']; s=[r['speed'] for r in R]; W=np.array([r['waves'] for r in R]); c=np.array([np.interp(v,s,y) for y in W.reshape(len(s),-1).T]).reshape(W[0].shape); return {n:y for n,y in zip(ARM,np.degrees(basis(av.G)@c).T)}
def soles(B,Q):
    """lowest point of heel, ball and toes over the floor, m: right, left"""
    o=[]
    for q in Q: F=B.fk(q); o.append([[min((F[b][0]@c+F[b][1])[1]-r for n,b,c,r,_ in B.touch[s] if n[:4] in k or n in k) for k in(('heel',),('ball','side'),('toe_','tip'))] for s in 'rl'])
    return np.array(o)
def settle(B,v,off):
    """published runners wore shoes: a few degrees at hip, knee and ankle, the same all the time, and the height bring our bare soles onto the floor while they stand and off it before they land"""
    from scipy.optimize import least_squares
    x=np.linspace(0,.5,26); K=('y','hip_flex','knee','ankle'); g=lambda p:dict(zip(K,p))
    def res(p):
        Q,_=guide_run(B,x,v,g(p)); Q[:,[0,2]]=0; h=soles(B,Q); R=h[:,0].min(1); L=h[:,1].min(1); on=(x>.03)&(x<off-.03); up=(x>off+.03)&(x<.49); return np.r_[(R[on]+.002)*160,np.minimum(R[up]-.01,0)*160,np.minimum(L[:-2]-.012,0)*160,(L[-1])*160,(h[-1,1,0]-h[-1,1,1]+.004)*80,np.array(p[1:])/4]
    r=least_squares(res,[0,0,0,0],diff_step=1e-3,x_scale=[.01,1,1,1]); print('guide for running moved by',{k:round(float(y),3) for k,y in zip(K,r.x)}); return g(r.x)
def extra(W,B,M):
    def f(s,q,v,a,o,tau,p):
        """feet near the middle line, no skating over the floor, no force far above body weight, muscles of the thigh near their average; the last six entries (depth in cm of heel, ball, toes, right and left) let single moments be told whether a foot touches"""
        l=0; w=B.mass*9.81
        for sd,sg in(('r',1),('l',-1)):
            z=o['K']['foot_'+sd]['pos'][2]*sg; l=l+W['width']*((z-W['half'])/.02)**2; g=o['grf'][sd][1]/w-W['cap']; l=l+W['land']*(.5*(g+ca.sqrt(g*g+.0025)))**2
        l=l+W['skid']*(o['skid']['r']+o['skid']['l'])
        h=[M.names.index(n+'_'+sd) for sd in 'rl' for n in HAM]
        for i,k in enumerate(h): l=l+W['ham']*(s.act[k]-s.px[i//3])**2
        for i,k in enumerate(M.names.index(n+'_'+sd) for sd in 'rl' for n in QUAD): l=l+W['quad']*(s.act[k]-s.px[2+i//3])**2
        if W['roll']: l=l+W['roll']*sum(((-tau[D['ankle_'+sd]]/B.mass-s.px[4+i])/.2)**2 for i,sd in enumerate('rl'))
        d=[(n[i]+n[j])*50 for n in(o['deep']['r'],o['deep']['l']) for i,j in((0,1),(3,5),(6,7))]; return l,d,[-np.inf]*6
    return f
if __name__=='__main__':
    f,kv,g=args(); N=int(f[0]); run='run' in kv; v=g('speed',2.64 if run else 1.13); B=Body(); M=Muscles(); T=g('T',RUN['T'](v) if run else av.step(v)/v); off=g('off',RUN['off'](v) if run else av.toe_off(v))
    W=dict(act=1.,vol=g('vol',1.),dF=.002,acc=g('acc',.05),e=1.,arm=.05,pas=g('pas',.05),track=g('track',.05),head=.05,headrate=.01,width=g('width',.003 if run else .005),half=g('half',.025 if run else .045),land=g('land',0. if run else .3),cap=g('cap',2.4 if run else 1.),jerk=g('jerk',.0),ham=g('ham',.05),quad=g('quad',.02 if run else .05),skid=g('skid',.2 if run else .05),roll=g('roll',0. if run else .01))
    Contact.vt=g('vt',.1); Contact.heel=g('heel',1.); pt=Point(B,M,'mirror',None,W,extra=extra(W,B,M),npx=6)
    d=Drive(pt,N,T,low=g('low',.03),rate=g('rate',6.)); x=d.tau/2; fit=settle(B,v,off) if run else None; gd=(lambda x:guide_run(B,x,v,fit)) if run else (lambda x:guide_walk(B,x,v)); Q,Wt=gd(x); W0=Wt.copy(); W0[:,[0,2]]=0
    # muscles at the back and the front of the thigh: average share of their largest activity (11 walkers, 7 runners; Scherpereel et al. 2023)
    ham,quad=[av.per(av.level(v,n,run)) for n in('biceps_femoris','vastus_lateralis')]; PX=np.maximum(np.c_[ham(x),ham(x+.5),quad(x),quad(x+.5)],g('low',.03))
    # how soon the weight rolls from the heel to the ball: average torque at the ankle, Nm per kg
    an=av.per((av.run if run else av.walk)(v,'ankle_moment')); PX=np.c_[PX,an(x),an(x+.5)]
    if len(f)>2: d.guess(old=f[2])
    else:
        fine=np.linspace(0,1,300); Qf,_=gd(fine/2); Qf[:,0]=fine*v*T; Qf[:,2]=0
        if not run:
            from scipy.ndimage import gaussian_filter1d
            Qf[:,1]=0; Qf[:,1]=gaussian_filter1d(-soles(B,Qf).min((1,2))-.003,12,mode='nearest')
        d.guess(CubicSpline(fine*T,Qf))
    d.loop(SWAP,FLIP,v*T); S=d.pr.special; NO,ANY=-np.inf,9.
    # when a foot touches: right heel at 0, sole flat soon after, the left toes leave in time
    S+=[(0,3,.0,.3),(0,4,NO,g('flat',.0))]; late=g('gap',.012)
    for k,z in enumerate(x):
        if run:
            if z>off+late: S+=[(k,i,NO,0) for i in(3,4,5)]
            if .05<z<off-.06: S.append((k,4,0.,ANY))
            if z<.12: S.append((k,3,NO,g('sink',.42)))          # cm in the floor: no hard heel
            if .03<z<off-late: S.append((k,5,0.,ANY))
            if z<.485: S+=[(k,i,NO,-.1 if z>.46 else -.9 if z>.42 else -1.5) for i in(6,7,8)]          # the coming foot stays clear of the floor until it lands
        else:
            if .02<z<.12: S.append((k,3,g('press',.2),g('sink',.6)))          # cm in the floor: no hard heel
            if .12<=z<g('heelup',.3): S.append((k,3,g('rest',.06),ANY))          # the heel stays down until the other foot has passed
            if .10<z<.42: S.append((k,4,0.,ANY))
            if .5+z<off-late: S.append((k,8,0.,g('toes',.5)))
            if .5+z>off+late: S+=[(k,i,NO,0) for i in(6,7,8)]
            if .72<.5+z<.96: S+=[(k,i,NO,-.8) for i in(6,7,8)]          # the swinging foot passes at least 8 mm high
    d.solve(Q,W0,PX,iter=g('iter',300),polish=len(f)>2,mu=g('mu',1e-3),obj=g('obj',0.) or None,out=f[1],stride=2*v*T,speed=v,run=run,off=off,weights=str(W),keys=str(kv))
