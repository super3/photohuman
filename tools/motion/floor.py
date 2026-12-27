"""Down to the floor and up again: down (3.6 s, from standing into the push-up), up (4.3 s, back to where she stood).
usage: floor.py down|up out.npz [start.npz] [stand=stand.npz] [pushup=pushup.npz] [key=value ...]   |   floor.py save down|up out.npz down.json
Given: which foot goes when and where, when the palms stand, a dozen poses in between as a loose guide (POSES, set by us after our target, no recording). Found: the path of everything, forces, torques.
Down: hips back and trunk down over nearly straight knees, squat, palms down, a short rest, right leg back, left leg back. Up: hips up, left leg forward, a hold, right leg forward, legs straighten while the fingers still touch, back rolls up, head last."""
import sys, numpy as np
from hands import *
import pushup
rad=np.radians; nan=np.nan
DOWN=dict(T=3.6,palms=(1.66,9.),right=(2.12,2.80),left=(3.02,3.50)); UP=dict(T=4.3,palms=(-9,2.30),tips=(2.30,3.02),left=(.22,.80),right=(1.38,1.72))       # seconds: palms down from .. to; each foot in the air from .. to
def set_(q,o='rl',**k):
    """angles in degrees; o: which sides"""
    q=q.copy(); [q.__setitem__(i,rad(v)) for a,v in k.items() for i,n in enumerate(DOF2) if n==a or (base(n)==a and n!=a and n[-1] in o)]; return q
def poses(B,q0,feet,top,R):
    """the poses the way leads through, both ways: name -> angles"""
    P=pushup.places(B); hand={k:v for k,v in P.items() if k[:-2] in('palm','index','little')}; [hand.update({k:v for k,v in palm(pushup.HANDS['x'],pushup.HANDS['z']*(1 if o=='r' else -1),pushup.HANDS['out'],o).items() if k[:3]=='tip'}) for o in 'rl']; toe={k:v for k,v in P.items() if k not in hand}; foot={k:v for k,v in feet.items()}; r=lambda d:{k:v for k,v in d.items() if k[-1]=='r'}; l=lambda d:{k:v for k,v in d.items() if k[-1]=='l'}; ball=lambda d:{k:v for k,v in d.items() if k[:4]!='heel'}
    lo=dict(neck_ext=6,neck_bend=3,neck_rot=3,wrist=40,turn=60,wrist_side=8,collar_up=4,collar_fwd=4,elbow=20,arm_flex=40,arm_add=20,arm_rot=20,mtp=30,list=4,rot=4,lumbar_bend=4,lumbar_rot=4,hip_flex=25,knee=25,ankle=20,tilt=12,lumbar_ext=8,hip_add=8,hip_rot=8,subtalar=6); w=lambda x,y,z=0:((x,y,z),.01); K={}; mid=.012
    K['stand']=q0; q=set_(q0,tilt=-22,lumbar_ext=-10,neck_ext=8,hip_flex=22,knee=9,ankle=3,arm_flex=30,arm_add=-12,elbow=16); K['bow']=R(q,dict(foot,com=((mid,nan,0),.004)),lo)
    q=set_(q0,tilt=-62,lumbar_ext=-34,neck_ext=16,hip_flex=74,knee=24,ankle=4,arm_flex=104,arm_add=-16,elbow=14,collar_fwd=8,turn=-30,wrist=20); K['fold']=R(q,dict(foot,com=((mid,nan,0),.004)),lo)
    arms=dict(arm_flex=112,arm_add=-22,arm_rot=16,elbow=14,wrist=72,turn=-58,collar_fwd=12,collar_up=6)
    q=set_(q0,tilt=-58,lumbar_ext=-32,neck_ext=14,hip_flex=104,knee=98,ankle=24,**arms); K['squat']=R(q,dict(foot,**hand,hips=w(-.23,.46)),lo)
    q=set_(q0,tilt=-68,lumbar_ext=-24,neck_ext=16,hip_flex=100,knee=88,ankle=24,**dict(arms,arm_flex=98)); K['rest']=R(q,dict(foot,**hand,hips=w(-.18,.54)),lo)
    q=set_(q0,tilt=-72,lumbar_ext=-16,neck_ext=16,hip_flex=100,knee=88,ankle=22,**dict(arms,arm_flex=88)); q=set_(q,'r',hip_flex=62,knee=72,ankle=8,mtp=20); K['right in the air']=R(q,dict(l(foot),**hand,hips=w(-.20,.60),ankle_r=w(-.50,.20,.115),knee_r=((nan,.16,nan),.01)),lo)
    q=set_(q0,tilt=-74,lumbar_ext=-12,neck_ext=16,hip_flex=104,knee=100,ankle=24,**dict(arms,arm_flex=82)); q=set_(q,'r',hip_flex=22,knee=14,ankle=8,mtp=62); K['right back']=R(q,dict(l(ball(foot)),**hand,**r(toe),hips=w(-.20,.56)),lo)
    q=set_(q0,tilt=-74,lumbar_ext=-8,neck_ext=15,hip_flex=74,knee=84,ankle=2,mtp=20,**dict(arms,arm_flex=78)); q=set_(q,'r',hip_flex=12,knee=8,ankle=6,mtp=68); K['left in the air']=R(q,dict(**hand,**r(toe),hips=w(-.16,.54),ankle_l=w(-.52,.19,-.115),knee_l=((nan,.15,nan),.01)),lo)
    K['plank']=top; return K,dict(hand=hand,toe=toe,foot=foot)
WAY=dict(down=[(0,'stand'),(.12,'stand'),(.62,'bow'),(1.12,'fold'),(1.68,'squat'),(2.08,'rest'),(2.46,'right in the air'),(2.80,'right back'),(3.0,'right back'),(3.27,'left in the air'),(3.50,'plank'),(3.6,'plank')],
    up=[(0,'plank'),(.12,'plank'),(.50,'left in the air'),(.80,'right back'),(1.36,'right back'),(1.56,'right in the air'),(1.74,'rest'),(2.05,'squat'),(3.0,'fold'),(3.62,'bow'),(4.15,'stand'),(4.3,'stand')])
def between(kind,K,t):
    from scipy.interpolate import PchipInterpolator; w=WAY[kind]; return PchipInterpolator([a for a,_ in w],np.array([K[n] for _,n in w]))(t)
def contacts(kind,S,t):
    """who stands where and when"""
    W=DOWN if kind=='down' else UP; t=np.asarray(t,float); n=len(t); o={}; a,b=W['palms']; on=(t>=a)&(t<=b); tip=(t>b)&(t<=W.get('tips',(0,-1))[1])
    for k,v in S['hand'].items(): o[k]=(np.tile(v,(n,1)),((on if k[:4]=='palm' else on|tip if k[:3]=='tip' else on|(tip&(t<b+.25)))*1.))
    for s,name in(('r','right'),('l','left')):
        a,b=W[name]; first,then=('foot','toe') if kind=='down' else('toe','foot'); m=(a+b)/2
        for k in('heel','in','out','toe'):
            k=k+'_'+s; p=np.where((t<m)[:,None],S[first].get(k,S['foot'][k]),S[then].get(k,S['foot'][k])); g=(t<=a)|(t>=b)
            if k[:4]=='heel': g=(t<=a-.10) if kind=='down' else (t>=b+.12)          # the heel leaves first and comes down last
            o[k]=(p,g*1.)
    return o
def way(B,kind,K,S,R,t):
    """a foot on its way: all its four points from where they stand to where they will stand, lifted in between"""
    W=DOWN if kind=='down' else UP; P={n:R.where(K[n]) for n in('plank','stand')}; first,then=('stand','plank') if kind=='down' else('plank','stand'); g={}
    for s,name in(('r','right'),('l','left')):
        a,b=W[name]
        if a<t<b:
            u=(t-a)/(b-a); go=float(ease(u,.04,.96)); up=LIFT*np.sin(np.pi*u)**1.5
            for k in('heel','in','out','toe'): k=k+'_'+s; g[k]=(tuple(P[first][k]*(1-go)+P[then][k]*go+[0,up*(1.25 if k[:4]=='heel' else 1),0]),.004)
    return g
LIFT=.08                                                 # m, how high a foot goes on its way
def guess(B,kind,K,S,R,n):
    """the poses joined, then every picture bent so that whatever stands stands, feet pass over the floor and the weight is over the feet while nothing else carries"""
    from scipy.ndimage import gaussian_filter1d
    W=DOWN if kind=='down' else UP; t=np.linspace(0,W['T'],n); Q=gaussian_filter1d(between(kind,K,t),.06/t[1],axis=0,mode='nearest'); C=contacts(kind,S,t); out=[]; last=None; pa,pb=W['palms']; alone=t<pa-.05 if kind=='down' else t>pb+.05; c0,c1=R.where(K['stand'])['com'][0],OVER; free=dict(neck_ext=6,collar_up=4,collar_fwd=4,wrist=40,turn=40,wrist_side=8,mtp=30,list=5,rot=5,lumbar_ext=8,lumbar_bend=4,lumbar_rot=4,hip_flex=22,knee=22,ankle=20,hip_rot=8,hip_add=8)
    for i,q in enumerate(Q):
        g={k:p[i] for k,(p,on) in C.items() if on[i]>.5}; g.update(way(B,kind,K,S,R,t[i])); e=float(ease(t[i],.1,1.) if kind=='down' else 1-ease(t[i],3.3,4.2))
        x=(pa-t[i] if kind=='down' else t[i]-W['tips'][1])/.45
        if 0<x<1: g.update({k:((v[0]-.06*x,v[1]+.30*x*x*(3-2*x)*(1 if k[:4]=='palm' else 1.15),v[2]),.002+.12*x*x) for k,v in S['hand'].items() if kind=='down' or k[:3]=='tip'})          # hands come down to their place, or leave it, steeply
        if alone[i]: g['com']=((c0*(1-e)+c1*e,nan,nan),.003)
        last=R(q,g,free,q if last is None else last,.03,.002,25); out.append(last)
    Q=gaussian_filter1d(np.array(out),.05/t[1],axis=0,mode='nearest')
    for i in range(n): g={k:p[i] for k,(p,on) in C.items() if on[i]>.5}; Q[i]=R(Q[i],g,free,None,0,.0005,15)          # smoothed; what stands is put back in its place
    Q[0],Q[-1]=K[WAY[kind][0][1]],K[WAY[kind][-1][1]]; return t,Q
def borders(kind):
    """where the pieces of the solve begin and end: a border wherever something lands or leaves, short pieces after a landing"""
    W=DOWN if kind=='down' else UP; T=W['T']; ev=[(0,.12)]
    if kind=='down': ev+=[(W['palms'][0]-.16,.08),(W['palms'][0],.06)]
    else: ev+=[(W['palms'][1],.1),(W['tips'][1],.12)]
    for n in('right','left'): a,b=W[n]; ev+=([(a-.10,.1),(a,.08)] if kind=='down' else [(a,.08)])+[(b-.10,.05),(b,.06)]+([(b+.12,.1)] if kind=='up' else [])
    ev=sorted(ev); E=[0.]
    for (a,h),b in zip(ev,[x for x,_ in ev[1:]]+[T]):
        E.append(a) if a>E[-1]+.02 else None; L=b-E[-1]
        if L<.03: continue
        w=[h] if L>h*1.5 else [L]
        if L-sum(w)>.02: r=L-w[0]; k=int(np.ceil(r/(.125 if L>.6 else .1)-.2)); w+=[r/k]*k
        E+=list(E[-1]+np.cumsum(w)[:-1])
    E=np.array(E+[T]); return E[np.r_[True,np.diff(E)>.02]]
def path(B,kind,K,S,R):
    """contacts, and in between a loose wish where the feet and hands are on their way: low over the floor, softly down"""
    def f(t):
        t=np.atleast_1d(np.asarray(t,float)); W=DOWN if kind=='down' else UP; C=contacts(kind,S,t)
        for i,x in enumerate(t):
            for k,(p,_) in way(B,kind,K,S,R,x).items():
                if C[k][1][i]<.5: a,b=W['right' if k[-1]=='r' else 'left']; C[k][0][i]=p; C[k][1][i]=1e-4 if min(x-a,b-x)>.1 else 4e-4
        for k,v in S['hand'].items():
            if kind=='up' and k[:4] in('palm','inde','litt'): continue
            u=(W['palms'][0]-t if kind=='down' else t-W['tips'][1])/.5; on=C[k][1]
            for i in np.where((u>0)&(u<1)&(on<.5))[0]: x=u[i]; C[k][0][i]=[v[0]-.05*x,v[1]+.34*x*x*(3-2*x),v[2]]; on[i]=3e-4*(1-x)**2
        return C
    return f
def soften(m,t,C):
    """a hand or a foot takes up its load over a tenth of a second and gives it back as slowly"""
    fine=np.linspace(0,m.T,int(m.T*400)+1); on=C(fine); k=m.pt.sl['s'].start
    for i,n in enumerate(m.sites):
        o=on[n][1]>.5; off=fine[~o]
        if not len(off): continue
        near=np.abs(t[:,None]-off[None]).min(1); j=m.pr.oZ+np.arange(m.pr.P)*m.pt.nz+k+3*i+1; m.ub[j]=np.minimum(m.ub[j],np.where(on_(C,n,t),.03+near*4,0)); m.x0[j]=np.minimum(m.x0[j],m.ub[j]*.9)
def on_(C,n,t): return C(t)[n][1]>.5
def tight(kind,t):
    """both ends are held more closely: a slow start and a soft arrival"""
    T=(DOWN if kind=='down' else UP)['T']; return 1+7*(1-ease(t,.05,.45)+ease(t,T-.35,T-.02))
def over_feet(kind,t): return 1-ease(t,.9,1.3) if kind=='down' else ease(t,3.1,3.5)          # the knees stay nearly straight while the trunk folds or comes up
OVER=.045                                                # m before the ankles: where the weight is while she bends down
def write(B,kind,npz,out):
    W=DOWN if kind=='down' else UP; T=W['T']; h=[[round(max(0,W['palms'][0])/T,4),round(min(T,W['palms'][1])/T,4)]]; return save(B,npz,out,dict(down='Down to the floor',up='Up from the floor')[kind],'Solved by our own optimisation (movement and joint torques in one problem, leg and trunk muscles afterwards), no recording of a person.',hands=dict(left=h,right=h),fingers='flat',more=dict(tips={o:[[h[0][1],round(W['tips'][1]/T,4)]] for o in('left','right')}) if 'tips' in W else {},notes='given: which foot and hand goes when and where, and a dozen poses as a loose guide',deep=True)
if __name__=='__main__':
    if sys.argv[1]=='save': write(Person(),*sys.argv[2:5]); sys.exit()
    kind,out=sys.argv[1:3]; rest=sys.argv[3:]; kv=dict(a.split('=') for a in rest if '=' in a); ini=[a for a in rest if '=' not in a]; g_=lambda k,d:float(kv.get(k,d)); W=DOWN if kind=='down' else UP; T=W['T']
    B=Person(); q0,feet,R=standing(B,kv.get('stand','stand.npz')); d=np.load(kv.get('pushup','pushup.npz')); top,vtop=d['s_q0'],d['s_v0']; K,S=poses(B,q0,feet,top,R)
    t,Q=guess(B,kind,K,S,R,int(T*20)+1)
    if 'show' in kv: glance(B,t,Q,kv['show']); [print(n.ljust(18),{a:round(float(np.degrees(q[D2[a]]))) for a in('tilt','lumbar_ext','hip_flex_r','hip_flex_l','knee_r','knee_l','ankle_r','ankle_l','arm_flex_r','elbow_r','wrist_r')},R.where(q)['hips'].round(2),'com',R.where(q)['com'].round(2)) for n,q in K.items()]; sys.exit()
    from scipy.interpolate import CubicSpline; cs=CubicSpline(t,Q,bc_type='clamped'); sd=dict({n:14. for n in RANGE},neck_ext=7,neck_bend=4,neck_rot=4,list=5,rot=5,lumbar_ext=9,lumbar_bend=5,lumbar_rot=5,hip_rot=8,hip_add=8,subtalar=6,wrist_side=8,collar_up=4,collar_fwd=5,mtp=25,arm_rot=16)
    knees=[D['knee_r'],D['knee_l']]; wt=np.array([(1/.15 if n in('tx','ty','tz') else 1/rad(sd[base(n)]))**2 for n in DOF2]); E=borders(kind); C=path(B,kind,K,S,R); m=Move(B,T,len(E)-1,lambda t:(cs(t),tight(kind,t)[:,None]*np.tile(wt,(len(t),1))*np.where(np.isin(np.arange(N2),knees)[None],1+4*over_feet(kind,t)[:,None],1.)),C,W=dict(track=g_('track',.02),acc=g_('acc',.03),stay=g_('stay',1.),hard=g_('hard',1.),neck_ext=3.,headrate=.02),ends=((q0,0*q0),(top,vtop)) if kind=='down' else ((top,vtop),(q0,0*q0)),mesh=np.diff(E)); soften(m,m.t,C)
    for i,x in enumerate(m.t):                          # a foot on its way stays clear of the floor
        for s,name in(('r','right'),('l','left')):
            a,b=W[name]
            if a+.13<x<b-.13: m.pr.special+=[(i,2*m.sites.index(k+'_'+s),.25,np.inf) for k in('heel','in','out','toe')]
    j=m.pr.oZ+(np.arange(m.pr.P-1)[:,None]*m.pt.nz+np.arange(3,N2)).ravel(); m.lb[j]-=rad(6); m.ub[j]+=rad(6)          # a little more room than the poses take: from the very edge the solver cannot start
    m.opt.update({'ipopt.mu_strategy':'monotone','ipopt.mu_init':1e-2,'ipopt.acceptable_tol':4e-3,'ipopt.acceptable_iter':3,'ipopt.bound_push':1e-3,'ipopt.bound_frac':1e-3})
    if ini: m.start(ini[0])
    m.opt.update({k.replace('_','.',1):(v if v[0].isalpha() else float(v)) for k,v in kv.items() if k[:6]=='ipopt_'}); d=m.solve(out,int(g_('iter',250))); bw=B.mass*9.81; n=list(B.site); up=lambda ks,o:(d['F'][:,[n.index(k+'_'+o) for k in ks],1].sum(1)/bw*100).round().astype(int)[::3].tolist(); print('time',d['t'][::3].round(2).tolist()); [print(a,o,up(k,o)) for a,k in(('hand',('palm','index','little','tip')),('foot',('heel','in','out','toe'))) for o in 'rl']
    a=np.abs(d['tau']/np.where(d['tau']>0,strength(B)[:,1],strength(B)[:,0])).max(0); print('largest share of strength:',{x:round(float(a[i]),2) for i,x in enumerate(DOF2) if i>5})
