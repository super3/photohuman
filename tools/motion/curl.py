"""Curl with a dumbbell in each hand, one of a series, left and right alike. 1, 5 and 10 kg are three solves with the same rules: smallest effort of all joints, the feet stay, the forearm must reach the top and hang again at the given times; hips, trunk and upper arms are free.
usage: curl.py 1|5|10 pieces out.npz [start.npz] [stand=stand.npz] [key=value ...]   |   curl.py save kg out.npz curl_5.json
Phase 0: hanging, just before the lift. Times after our target: up, top, down, hanging."""
import sys, numpy as np, casadi as ca
from hands import *
rad=np.radians
TIMES={1:(1.15,.30,1.28,.40),5:(1.35,.30,1.45,.73),10:(1.75,.30,1.65,1.53)}; TOP,HANG=126,9       # elbow, degrees
HEAD={1:.030,5:.050,10:.065}                             # m, how thick the heads of the dumbbells are (half of it)
OUT={1:7,5:10,10:12}                                      # degrees the arms hang further out than when standing: the heads clear the thighs
def wave(kg,t):
    """1 at the top, 0 hanging; the lift begins at 0"""
    u,k,d,h=TIMES[kg]; T=u+k+d+h; t=np.asarray(t,float)%T; return ease(t,0,u)-ease(t,u+k,u+k+d)
def write(B,kg,npz,out):
    u,k,d,h=TIMES[kg]; T=u+k+d+h; return save(B,npz,out,'Curl %d kg'%kg,'Curl with %d kg in each hand, one of a series, solved by our own optimisation (movement and joint torques in one problem, leg and trunk muscles afterwards), no recording of a person.'%kg,fingers='grip',exits=[0,round((u+k+d)/T,3)],more=dict(marks=dict(top=[round(u/T,4),round((u+k)/T,4)],hang=[round((u+k+d)/T,4),1])),notes='given: times, elbow at the top and hanging, feet stay, palms turn up; found: trunk, hips, upper arms')
if __name__=='__main__':
    if sys.argv[1]=='save': kg=int(sys.argv[2]); write(Person(load=kg),kg,*sys.argv[3:5]); sys.exit()
    kg,N,out=int(sys.argv[1]),int(sys.argv[2]),sys.argv[3]; rest=sys.argv[4:]; kv=dict(a.split('=') for a in rest if '=' in a); ini=[a for a in rest if '=' not in a]; g_=lambda k,d:float(kv.get(k,d))
    B=Person(load=kg); q0,feet,R=standing(B,kv.get('stand','stand.npz')); T=sum(TIMES[kg]); at=lambda k:[i for i,n in enumerate(DOF2) if base(n)==k]
    hang=q0.copy(); hang[at('elbow')]=rad(HANG); hang[at('arm_add')]=q0[D['arm_add_r']]-rad(OUT[kg])
    def guide(t):
        s=wave(kg,t); Q=np.tile(hang,(len(t),1)); el=rad(HANG)+s*rad(TOP-HANG); turn=s
        for o in 'rl': Q[:,D['elbow_'+o]]=el; Q[:,D2['turn_'+o]]=turn*rad(86); Q[:,D2['wrist_'+o]]=-rad(4)*s
        sd=dict({n:10. for n in RANGE},tilt=g_('sd',4.5),lumbar_ext=g_('sd',4.5),neck_ext=6,hip_flex=g_('sd',4.5),hip_add=4,hip_rot=4,knee=5,ankle=5,arm_flex=g_('sda',5),arm_add=4,arm_rot=7,elbow=g_('sde',3),collar_up=4,collar_fwd=4,turn=6,wrist=4,wrist_side=4); w=np.array([0 if n in('tx','ty','tz') else 1/rad(sd[base(n)])**2 for n in DOF2]); u,k,d,h=TIMES[kg]; x=np.asarray(t)%T; still=ease(x,u+k+d+.15,u+k+d+.45)*(1-ease(x,T-.35,T-.05)); return Q,np.tile(w,(len(t),1))*(1+3*still)[:,None]          # hanging between two lifts she is still
    stand=lambda t:{k:(np.tile(v,(len(t),1)),np.ones(len(t))) for k,v in feet.items()}
    def extra(s,q,v,a,tau,o,p):
        """eyes ahead; both heads of the dumbbell stay outside of hips and chest, two upright ovals"""
        K=o['K']; hd=K['head']['R'][:,0]; h=K['hand_r']
        if kg<5: return .05*(hd[1]/.08)**2,[],[]          # small heads clear the body by themselves
        g=h['pos']+ca.mtimes(h['R'],ca.DM(GRIP)); r=1.1*HEAD[kg]; far=[]
        for bone,x0,x1,z1 in(('pelvis',0.,.14,.185),('chest',.035,.12,.16)):
            for e in(-.08,.08): u=ca.mtimes(K[bone]['R'].T,g+e*h['R'][:,2]-K[bone]['pos']); far.append(((u[0]-x0)/(x1+r))**2+(u[2]/(z1+r))**2)
        return .05*(hd[1]/.08)**2,far,[1.]*4
    x=np.linspace(0,T,2001); c=np.r_[0,np.cumsum(np.where((x[1:]>sum(TIMES[kg][:3])+.3)&(x[1:]<T-.2),1.,1.6))]; mesh=np.diff(np.interp(np.linspace(0,c[-1],N+1),c,x))          # shorter pieces while the weight moves
    m=Move(B,T,N,guide,stand,sym=True,W=dict(track=g_('track',.02),acc=g_('acc',.03),stay=2.,hard=g_('hard',0),mtp=0,wrist=.3,wrist_side=.3,turn=.3,neck_ext=.3),extra=extra,loop=True,mesh=mesh); u,k,d_,h=TIMES[kg]; j=list(m.pt.fd).index(D['elbow_r']); pr=m.pr
    for i,t in enumerate(m.t):                          # the only orders for the forearm: up there for the top, hanging in between
        x=pr.iz(i,j); w=float(np.degrees(guide(np.array([t]))[0][0,D['elbow_r']])); m.lb[x],m.ub[x]=max(m.lb[x],rad(w-g_('band',30))),min(m.ub[x],rad(w+g_('band',30)))       # the pace of the forearm is ours (sde): left alone it throws the weight up in .2 s and rests
        if u-.02<=t<=u+k+.02: m.lb[x]=rad(TOP-4)
        if t>=u+k+d_+(.0 if kg<10 else .05) and t<=T-(.0 if kg<10 else .1): m.ub[x]=rad(HANG+7)
    j=np.arange(pr.P)[:,None]*m.pt.nz+pr.oZ+np.arange(*m.pt.sl['a'].indices(m.pt.nz)); m.lb[j]=np.maximum(m.lb[j],-g_('amax',30)/SA); m.ub[j]=np.minimum(m.ub[j],g_('amax',30)/SA)          # rad/s2: a calm movement; without it single points of the solve take a hundred and more
    if ini: m.start(ini[0])
    d=m.solve(out,int(g_('iter',250))); q=np.degrees(d['q']); trunk=-(q[:,D['tilt']]+q[:,D['lumbar_ext']]); trunk-=-np.degrees(q0[D['tilt']]+q0[D['lumbar_ext']]); f=lambda y:y[::max(1,len(y)//24)].round(1).tolist(); K=[B.fk(x) for x in d['q']]; sh=np.array([(k['upperarm_r'][1]-k['thigh_r'][1])[0] for k in K]); ua=np.array([np.degrees(np.arctan2(*(k['forearm_r'][1]-k['upperarm_r'][1])[[0,1]]*[1,-1])) for k in K])
    print('time',f(d['t'])); print('elbow',f(q[:,D['elbow_r']])); print('trunk forward',f(trunk),'range %.1f'%np.ptp(trunk)); print('upper arm forward of the vertical',f(ua),'range %.1f'%np.ptp(ua)); print('shoulders against hips, cm',f(sh*100),'range %.1f'%(np.ptp(sh)*100)); S=strength(B); e=d['tau'][:,D['elbow_r']]; print('elbow torque Nm most %.1f = %.2f of strength; shoulder %.2f; hip %.2f; back %.2f'%(e.max(),e.max()/S[D['elbow_r'],1],abs(d['tau'][:,D['arm_flex_r']]).max()/S[D['arm_flex_r'],1],abs(d['tau'][:,D['hip_flex_r']]).max()/S[D['hip_flex_r'],0],abs(d['tau'][:,D['lumbar_ext']]).max()/S[D['lumbar_ext'],1]))
