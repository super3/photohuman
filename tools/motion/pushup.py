"""One push-up of a series, 2.80 s, left and right alike: 34 pictures down, 2 to 3 below, 26 up, 22 at the top. It begins and ends at the top, at the first moment of the way down.
usage: pushup.py pieces out.npz [start.npz] [key=value ...]   |   pushup.py save out.npz pushup.json
Given: the four places on the floor, the times, how far the shoulders sink, that the body stays one line, 45 degrees between upper arm and trunk below. Found: every angle, the forces of the floor, the torques."""
import sys, numpy as np, casadi as ca
from hands import *
rad=np.radians; T=2.80; DOWN,LOW,UP=34/30,2.5/30,26/30
HANDS=dict(x=.330,z=.265,out=14); FEET=dict(x=-.895,z=.112)       # under the wrist; under the toe joint
DROP=.29                                                 # how far the shoulders sink, m
FLARE=45
def deep(t): t=np.asarray(t,float)%T; return ease((np.clip(t,0,DOWN)/DOWN)**1.12*DOWN,0,DOWN)-ease((np.clip(t-DOWN-LOW,0,UP)/UP)**.92*UP,0,UP)
def toes(B,x,z,o):
    """a foot on its toes: they lie flat, pointing forwards, their joint over x, z"""
    f=1 if o=='r' else -1; r={}
    for n in('in','out','toe'): bd,c,rd=B.site[n+'_'+o]; r[n+'_'+o]=c*[1,0,1]+[x,-SINK2,z*f]
    return r
BELLY=(.1353,.0674,0)                                    # front of the belly from the hips: stays 12 mm over the floor
def places(B): return {**{k:v for o,f in(('r',1),('l',-1)) for k,v in {**{k:v for k,v in palm(HANDS['x'],HANDS['z']*f,HANDS['out'],o).items() if k[:3]!='tip'},**toes(B,FEET['x'],FEET['z'],o)}.items()}}
def poses(B,R=None):
    """top and bottom, as a guide: bent as little as possible so that hands and toes are in their places"""
    R=R or Reach(B); P=places(B); q=B.rest.copy(); set_=lambda **k:[q.__setitem__([i for i,n in enumerate(DOF2) if base(n)==a],rad(v)) for a,v in k.items()]
    set_(tilt=-74,hip_flex=-3,hip_add=-1,hip_rot=2,knee=3,ankle=6,subtalar=0,mtp=72,lumbar_ext=-3,neck_ext=14,arm_flex=74,arm_add=-8,arm_rot=14,elbow=9,wrist=78,turn=-62,collar_fwd=6,collar_up=6); q[:3]=[-.33,-.40,0]; nan=np.nan
    keep=dict(tx=.5,ty=.5,hip_flex=2.5,lumbar_ext=2,knee=2,mtp=6,hip_add=3,hip_rot=3,neck_ext=4,wrist=40,turn=60,wrist_side=5,arm_flex=30,arm_add=20,arm_rot=12,elbow=3,ankle=25,tilt=8,collar_fwd=3,collar_up=3,subtalar=5)
    top=R(q,P,keep); w=R.where(top); y=w['shoulder_r'][1]; b=top.copy(); f=rad(30); q=top.copy(); q[1]-=.17; q[D['tilt']]=rad(-88); [q.__setitem__(D[k+'_'+s],rad(v)) for s in 'rl' for k,v in(('arm_flex',25),('arm_add',-42),('arm_rot',35),('elbow',115))]; [q.__setitem__(D2[k+'_'+s],rad(v)) for s in 'rl' for k,v in(('collar_fwd',-10),('collar_up',2))]; x=w['shoulder_r'][0]+.085
    g=dict(P,**{'shoulder_r':((nan,y-DROP,nan),.002),'shoulder_l':((nan,y-DROP,nan),.002)}); fl=lambda f:((nan,nan,f*(abs(w['shoulder_r'][2])+.25*np.sin(rad(FLARE)))),.004); low=R(q,dict(g,elbow_r=fl(1),elbow_l=fl(-1)),dict(keep,arm_flex=60,arm_add=40,arm_rot=60,elbow=25,mtp=20)); return top,low,R
def write(B,npz,out): return save(B,npz,out,'Push-up','One push-up of a series, solved by our own optimisation (movement and joint torques in one problem, leg and trunk muscles afterwards), no recording of a person.',hands=dict(left=[[0,1]],right=[[0,1]]),fingers='flat',exits=[0,.75],notes='given: places of hands and feet, times, 29 cm of depth, a straight body, elbows 45 degrees off the trunk below')
if __name__=='__main__':
    if sys.argv[1]=='save': write(Person(),*sys.argv[2:4]); sys.exit()
    N=int(sys.argv[1]); out=sys.argv[2]; rest=sys.argv[3:]; kv=dict(a.split('=') for a in rest if '=' in a); ini=[a for a in rest if '=' not in a]; g_=lambda k,d:float(kv.get(k,d))
    B=Person(); top,low,R=poses(B); P=places(B); w0,w1=R.where(top),R.where(low); np.savez(out+'.poses.npz',top=top,low=low)
    show=lambda q:{n:round(float(np.degrees(q[i])),1) for i,n in enumerate(DOF2) if i>2 and n[-2:]!='_l'}; lean=lambda w:np.degrees(np.arctan2(w['shoulder_r'][1]-w['ankle_r'][1],w['shoulder_r'][0]-w['ankle_r'][0]))
    for q,w in((top,w0),(low,w1)): print(show(q)); print('miss %.4f'%R.miss,R.worst,'line shoulder to ankle %.1f degrees'%lean(w),'shoulder',w['shoulder_r'].round(3),'wrist',w['wrist_r'].round(3),'elbow',w['elbow_r'].round(3),'hips',w['hips'].round(3))
    if 'poses' in kv: sys.exit()
    # between the two: shoulders sink as deep() says, every picture bent into place again
    fine=np.linspace(0,T,57)[:-1]; s=deep(fine); y0=w0['shoulder_r'][1]; Q=[]; last=None
    for k in s: q=top+(low-top)*k; last=R(q,dict(P,shoulder_r=((np.nan,y0-DROP*k,np.nan),.002),shoulder_l=((np.nan,y0-DROP*k,np.nan),.002),elbow_r=((np.nan,np.nan,w0['elbow_r'][2]*(1-k)+w1['elbow_r'][2]*k),.01),elbow_l=((np.nan,np.nan,w0['elbow_l'][2]*(1-k)+w1['elbow_l'][2]*k),.01)),dict(arm_flex=60,arm_add=40,arm_rot=60,turn=60,collar_fwd=3,collar_up=3,hip_flex=3,lumbar_ext=3),last,.01); Q.append(last)
    from scipy.interpolate import CubicSpline; cs=CubicSpline(np.r_[fine,T],np.r_[Q,[Q[0]]],bc_type='periodic')
    sd={n:12. for n in RANGE}; sd.update(tx=.2,ty=.2,tilt=6,lumbar_ext=2.,hip_flex=3.,hip_add=3,hip_rot=3,knee=3,neck_ext=4,collar_fwd=2.5,collar_up=2.5,mtp=20,subtalar=4,wrist_side=8)
    wt=np.array([1/(sd[base(n)] if base(n) in('tx','ty','tz') else rad(sd[base(n)]))**2 for n in DOF2]); guide=lambda t:(cs(np.asarray(t)%T),np.tile(wt,(len(t),1))); stand=lambda t:{k:(np.tile(v,(len(t),1)),np.ones(len(t))) for k,v in P.items()}
    def extra(s_,q,v,a,tau,o,p):
        """the depth, and how far the elbows stand off"""
        K=o['K']; sh=K['upperarm_r']['pos']; u=K['forearm_r']['pos']-sh; u=u/ca.norm_2(u); hip=K['thigh_r']['pos']; d=hip-sh; d=d/ca.norm_2(d); hd=K['head']['R'][:,0]; look=(hd[1]-p[2])
        return g_('depth',.1)*((sh[1]-p[0])/.01)**2+g_('flare',.02)*p[1]*((ca.dot(u,d)-np.cos(rad(FLARE)))/.05)**2+.05*(look/.1)**2,[(K['pelvis']['pos'][1]+ca.dot(K['pelvis']['R'][1,:].T,ca.DM(BELLY)))*10],[.12]
    xp=lambda t:np.c_[y0-DROP*deep(t),deep(t)**2,np.full(len(t),-.50)]
    m=Move(B,T,N,guide,stand,sym=True,W=dict(track=g_('track',.02),effort=g_('effort',1),acc=g_('acc',.02),stay=g_('stay',2)),extra=extra,xp=xp,nx=3,loop=True)
    if ini: m.start(ini[0])
    d=m.solve(out,int(g_('iter',200))); W=B.mass*9.81; R_=lambda d:np.array([R.where(q)['shoulder_r'][1] for q in d['q']]); n=list(B.site); hand=2*d['F'][:,[n.index(k+'_r') for k in('palm','index','little')],1].sum(1)/W; i=int(np.argmin(d['at'][:,0,1]*0+d['q'][:,D['elbow_r']]*-1)); g=lambda k,j:round(float(np.degrees(d['q'][j,D2[k]])),1)
    print('weight on the hands: start of the way down %.0f %%, below %.0f, least %.0f, most %.0f'%(hand[0]*100,hand[i]*100,hand.min()*100,hand.max()*100))
    print('weight on the hands through the loop, %:',(hand*100).round().astype(int).tolist()); print('shoulders lower, cm:',((y0-R_(d))*100).round(1).tolist()); print('below:',{k:g(k,i) for k in('tilt','lumbar_ext','hip_flex_r','knee_r','elbow_r','arm_flex_r','arm_add_r','arm_rot_r','wrist_r','collar_fwd_r')}); print('elbow torque Nm: most %.1f, top %.1f'%(-d['tau'][:,D['elbow_r']].min(),-d['tau'][0,D['elbow_r']]))
    a=np.abs(d['tau']/np.where(d['tau']>0,strength(B)[:,1],strength(B)[:,0])).max(0); print('largest share of strength:',{n:round(float(a[i]),2) for i,n in enumerate(DOF2) if i>5 and n[-2:]!='_l'}); m_=np.ptp(d['at'],axis=0); print('largest travel of a point on the floor, mm:',round(float(m_[[n.index(k) for k in P]].max()*1e3),2))
