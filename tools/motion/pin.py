"""Holds the standing feet of a solved movement in place, afterwards: pelvis and trunk stay, thigh, knee and ankle are bent a little so that each foot stays exactly where it stood in the first picture, flat on the floor. For movements where both feet stand all the time (squat). The effort stays as solved.
usage: pin.py in.json out.json"""
import sys; sys.dont_write_bytecode=True; sys.path.insert(0,'/tmp/claude-0/s/648319228156/scratchpad/work2/muscles/check'); from lib import *
src,dst=sys.argv[1:3]; d=json.load(open(src)); P,J=shape(d['person']['sliders']); I=g('skinIdx').astype(int); W=g('skinWgt')/255.; F=d['frames']; big=dict(leg=0,knee=0,foot=0); far=0
rot=lambda v: Ro.from_rotvec(v).as_matrix(); vec=lambda m: Ro.from_matrix(m).as_rotvec()
def turn(a,b):
    """smallest turn from direction a to b"""
    a=a/np.linalg.norm(a); b=b/np.linalg.norm(b); c=np.cross(a,b); s=np.linalg.norm(c); return np.eye(3) if s<1e-12 else rot(c/s*np.arctan2(s,a@b))
GOAL={}; drop=0.
def stretch(s):
    L,K,A=[J[IX[s+n]] for n in('_leg','_knee','_foot')]; ank=GOAL[s][:3,:3]@A+GOAL[s][:3,3]; o=[]
    for f in range(F): p,r=pose(d,f); H=mats({'hips':p.get('hips',np.zeros(3))},J,r)[0]; o.append(ank-(H[:3,:3]@L+H[:3,3]))
    return np.array(o),np.linalg.norm(K-L)+np.linalg.norm(A-K)
for part in(0,1):
  if part:
    # the hips a little lower, by the same amount all the time, until both legs reach the floor with a trace of bend
    for s in GOAL:
        D,l=stretch(s); 
        while np.linalg.norm(D+[0,drop,0],axis=1).max()>.9965*l: drop+=.0005
    for r in d['root']: r[1]=round(r[1]-drop,5)
  for s in('left','right'):
    L,K,A,TB=[J[IX[s+n]] for n in('_leg','_knee','_foot','_toe_base')]; own=np.isin(I,[IX[s+'_foot'],IX[s+'_toe_base']])*W; V=np.where((own.sum(1)>.98)&(P[:,1]<.03))[0]
    if part: G=None
    p,r=pose(d,0); M0=mats(p,J,r); G=M0[IX[s+'_foot']].copy() if not part else GOAL[s]; toe0=np.array(d['pose'][s+'_toe_base'][0])
    # flat: the sole's lowest skin at heel and ball on one height, 1 mm in the floor
    for _ in range(0 if part else 4):
        T=M0.copy(); T[IX[s+'_foot']]=G; rel=np.linalg.inv(M0[IX[s+'_foot']])@M0[IX[s+'_toe_base']]; T[IX[s+'_toe_base']]=G@rel; X=skin(P[V],I[V],W[V],T); z=P[V,2]; h=X[z<np.percentile(z,30)]; b=X[z>np.percentile(z,60)]; h=h[h[:,1].argsort()[:6]].mean(0); b=b[b[:,1].argsort()[:6]].mean(0); ax=np.cross(b-h,[0,1,0]); a=np.arctan2(b[1]-h[1],np.hypot(b[0]-h[0],b[2]-h[2])); R=rot(-ax/np.linalg.norm(ax)*a); q=np.eye(4); q[:3,:3]=R; q[:3,3]=h-R@h; q[1,3]-=h[1]+.001; G=q@G
    if not part: GOAL[s]=G; continue
    G=GOAL[s]; ankle=G[:3,:3]@A+G[:3,3]; l1,l2=np.linalg.norm(K-L),np.linalg.norm(A-K)
    for f in range(F):
        p,r=pose(d,f); H=mats({'hips':p.get('hips',np.zeros(3))},J,r)[0]; hip=H[:3,:3]@L+H[:3,3]; Rl,Rk=rot(p[s+'_leg']),rot(p[s+'_knee']); D=H[:3,:3].T@(ankle-hip); n=np.linalg.norm(D); far=max(far,n/(l1+l2)); axis=p[s+'_knee']; an=np.linalg.norm(axis); axis=axis/an if an>1e-6 else np.array([1.,0,0])
        reach=lambda k: np.linalg.norm((K-L)+rot(axis*k)@(A-K)); lo,hi=0.,2.6; base=an
        k=an
        for _ in range(12): e=1e-5; k=np.clip(k-(reach(k)-n)/((reach(k+e)-reach(k-e))/(2*e)-1e-9),.02,2.7)
        now=Rl@((K-L)+rot(axis*k)@(A-K)); R=turn(now,D)@Rl; big['leg']=max(big['leg'],np.degrees(np.linalg.norm(vec(R@Rl.T)))); big['knee']=max(big['knee'],np.degrees(abs(k-an))); S=H[:3,:3]@R@rot(axis*k); ft=S.T@G[:3,:3]; big['foot']=max(big['foot'],np.degrees(np.linalg.norm(vec(ft@rot(p[s+'_foot']).T)))); d['pose'][s+'_leg'][f]=[round(float(x),5) for x in vec(R)]; d['pose'][s+'_knee'][f]=[round(float(x),5) for x in axis*k]; d['pose'][s+'_foot'][f]=[round(float(x),5) for x in vec(ft)]; d['pose'][s+'_toe_base'][f]=[round(float(x),5) for x in toe0]
d['notes']['pose']+=' The feet were held in place afterwards (pin.py): thigh, knee and foot differ from "angles" by at most %.1f, %.1f and %.1f degrees, the hips stand %.1f mm lower.'%(big['leg'],big['knee'],big['foot'],drop*1e3); json.dump(d,open(dst,'w'),separators=(',',':')); print('hips lower by mm',round(drop*1e3,1)); print('largest change, degrees',{k:round(v,1) for k,v in big.items()},'; leg stretched to at most %.3f of its length'%far)
