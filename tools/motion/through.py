"""Do hands and forearms stay outside of trunk and legs? How deep a point of the hand lies in the body, measured along the normal of the nearest skin.
usage: through.py folder name ... [packed=assets/motion]     on the solved woman, a broad man and a full woman, hands at ease and with the fingers bent by 20 degrees more; ends with 1 if something is deeper than its limit.
packed: folder with index.json, the movements are read from there as the app reads them (layer+walk: a movement of the arms alone laid over another one); without it from the full files."""
import sys
from scipy.spatial import cKDTree
from app import *
LIMIT=dict(own=.5,other=1.5,bent=2.5)          # cm: on the body the movements were solved for; on the others, whose hips and arms no solve knows (clothes and what the player holds clear come on top); with bent fingers, which reach 1.7 cm in already where somebody just stands
OTHERS=dict(man=dict(height=.25,weight=.53,muscle=-.34,figure=1.,waist=.94,shoulders=-.19,legs=-.24),woman=dict(height=-.38,weight=.61,muscle=.11,figure=-1.,bust=.65,waist=.49,hips=.45,arms=.44))
MAIN=SKI[np.arange(len(SKI)),SKW.argmax(1)]; _of=[h['of'] if isinstance(h['of'],int) else IX[h['of']] for h in HELP]; MAIN=np.array([NAMES[i if i<len(NAMES) else _of[i-len(NAMES)]] for i in MAIN]); USED=np.unique(FACES)
part=lambda f:USED[[bool(f(n)) for n in MAIN[USED]]]; HAND={s:part(lambda n:n.startswith(s+'_hand')) for s in('left','right')}; FORE={s:part(lambda n:n==s+'_elbow') for s in('left','right')}
BODY=part(lambda n:n in('hips','spine_1','spine_2','spine_3') or n.split('_',1)[-1] in('leg','knee','foot')); _i=np.full(len(SKI),-1); _i[BODY]=np.arange(len(BODY)); SKINS=_i[FACES]; SKINS=SKINS[(SKINS>=0).all(1)]
def bent(p,deg):
    """fingers bent further at every joint"""
    q=dict(p)
    for s in('left','right'):
        for f in('index','middle','ring','pinky'):
            for k in(1,2,3): n=f'{s}_hand_{f}_{k}'; a=AXES[IX[n]][0]; q[n]=a/np.linalg.norm(a)*np.radians(deg)
    return q
def depth(P,J,p,root,near=.09):
    """cm: left hand, right hand, left forearm, right forearm"""
    T=mats(p,J,root); B=skin(P[BODY],SKI[BODY],SKW[BODY],T); n=np.zeros_like(B); f=np.cross(B[SKINS[:,1]]-B[SKINS[:,0]],B[SKINS[:,2]]-B[SKINS[:,0]]); [np.add.at(n,SKINS[:,k],f) for k in range(3)]; n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-12; t=cKDTree(B); o=[]
    for V in(HAND['left'],HAND['right'],FORE['left'],FORE['right']): x=skin(P[V],SKI[V],SKW[V],T); d,i=t.query(x,distance_upper_bound=near); k=np.isfinite(d); o.append(max(0.,float((-((x[k]-B[i[k]])*n[i[k]]).sum(1)).max(initial=0))*100))
    return o
def run(poses,roots,P,J,scale=1.,deg=0): return np.array([depth(P,J,bent(p,deg) if deg else p,np.asarray(r)*scale) for p,r in zip(poses,roots)])
def leg(J): return np.linalg.norm(J[IX['left_leg']]-J[IX['left_knee']])+np.linalg.norm(J[IX['left_knee']]-J[IX['left_foot']])
def say(D,t): k=np.unravel_index(D.argmax(),D.shape); return '%.1f cm (%s, %.2f s; over half a centimetre in %.0f %%)'%(D.max(),('left hand','right hand','left forearm','right forearm')[k[1]],t[k[0]],100*(D.max(1)>.5).mean()) if D.max()>.05 else 'clear'
def full(d,step):
    f=np.arange(0,d['frames'],step); return [pose(d,i)[0] for i in f],[pose(d,i)[1] for i in f],np.array(d['time'])[f]
def packed(folder,name):
    """a movement read from the packed files as the app does: poses, places of the hips (m), entry of the index"""
    import pack; ix=json.load(open(folder+'/index.json')); m=ix['moves'][name]; X,_=pack.unpack(f'{folder}/{name}.bin',m); return [{j:x[3+3*i:6+3*i] for i,j in enumerate(ix['joints'])} for x in X],X[:,:3]*ix['metres'],m
def over(p,a,L):
    """pose p with the arms of a layer's pose a"""
    q=dict(p); q.update({j:a[j] for j in L['joints']}); [q.__setitem__(j,(Ro.from_rotvec(p[j])*Ro.from_rotvec(a[j])).as_rotvec()) for j in L.get('add',[])]; return q
if __name__=='__main__':
    a=[x for x in sys.argv[1:] if '=' not in x]; kv=dict(x.split('=') for x in sys.argv[1:] if '=' in x); own=json.loads(str(np.load(DATA+'body_w.npz')['sliders'])); B={'own':shape(own),**{k:shape(v) for k,v in OTHERS.items()}}; bad=0
    for n in a[1:]:
        if 'packed' in kv:
            ps,rs,m=packed(kv['packed'],n.split('+')[-1]); t=np.arange(len(ps))/(len(ps)-(not m['loop']))*m['seconds']
            if '+' in n: A,_,L=packed(kv['packed'],n.split('+')[0]); k=round(L['hold'][0]*(len(A)-1)); ps=[over(p,A[round(k*min(1,i/len(ps)*2))],L) for i,p in enumerate(ps)]          # on its way up, then held
        else: d=json.load(open(f'{a[0]}/{n}.json')); ps,rs,t=full(d,2)
        r=[]; w=0
        for k,(P,J) in B.items():
            for deg in(0,20): D=run(ps,rs,P,J,leg(J)/leg(B['own'][1]),deg); w|=D.max()>LIMIT['bent' if deg else 'own' if k=='own' else 'other']; r.append('%s%s %s'%(k,', fingers bent' if deg else '',say(D,t)))
        bad+=w; print(('WRONG ' if w else 'RIGHT ')+n+': '+'; '.join(r),flush=True)
    sys.exit(int(bad>0))
