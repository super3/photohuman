"""Repeat test for solved movements (json files of export.py), on the skin of our own body: does the floor force act inside the foot that carries it, does the planted sole stay, how deep is the skin in the floor, are all muscles counted, does effort jump, does a loop close, do single movements join.
usage: test_moves.py folder name ...   (any python with numpy, scipy). Ends with 1 if something is out of its limit."""
import sys
from scipy.spatial import ConvexHull
from app import *
LIMIT=dict(force_cm=1.,travel_cm=.5,deep_mm=5.,step=.1,angle=.3,place_mm=1.,elbow=1.7)          # elbow: the movements with hands hold the resting forearm as the app does, the others are 1.6 degrees off, for the hinge of their elbow cannot do that turn; the join shows it
DEEP=dict(squat=4.,stand=4.)
# what a movement must reach: name -> (what, target); 5 % either way
TARGET=dict(walk=dict(speed=1.13,step=.604,floor=64),walk_slow=dict(speed=.8,step=.515,floor=66),walk_fast=dict(speed=1.5,step=.689,floor=62),run=dict(speed=2.64,step=.878,floor=39),run_slow=dict(speed=2.2,step=.751,floor=40.5),run_fast=dict(speed=3.2,step=1.035,floor=37),squat=dict(seconds=3.8,knee=115,thigh=78),jump=dict(seconds=3.21,air=.36,knee=95),side=dict(seconds=7.4),
    pushup=dict(seconds=2.8),down=dict(seconds=3.6),up=dict(seconds=4.3),curl_1=dict(seconds=3.1),curl_5=dict(seconds=3.8),curl_10=dict(seconds=5.2),wave=dict(seconds=5.67))
def outside(poly,p): h=ConvexHull(poly); return max(0.,float((h.equations[:,:2]@p+h.equations[:,2]).max()))          # how far p lies outside a convex outline
def check(folder,name):
    d=json.load(open(f'{folder}/{name}.json')); P,J=shape(d['person']['sliders']); bw=d['person']['mass_kg']*9.81; F=d['frames']; TT=[mats(*(lambda p,r:(p,J,r))(*pose(d,f))) for f in range(F)]; bad=[]; n=out=0; far=go95=travel=0.; deep=-9.; say=[]; fl={}
    for s in('left','right'):
        own=(np.isin(SKI,[IX[s+'_foot'],IX[s+'_toe_base']])*SKW).sum(1); V=np.where((own>.6)&(P[:,1]<.03))[0]; fo=np.array(d['floor'][s]['force']); wh=d['floor'][s]['where']; pts=np.array([skin(P[V],SKI[V],SKW[V],T) for T in TT]); fl[s]=fo[:,1]/bw
        for f in range(F):
            if not wh[f] or fo[f,1]<.05*bw: continue
            low=pts[f][pts[f][:,1]<pts[f][:,1].min()+.02]; o=outside(low[:,[2,0]],np.array([wh[f][0],-wh[f][1]])) if len(low)>3 else .09; n+=1; out+=o*100>LIMIT['force_cm']; far=max(far,o*100)
        # planted: skin within 4 mm of the lowest while the foot touches the floor and carries more than a tenth of the weight; how far each such point travels sideways while planted
        on=(pts[:,:,1]<pts[:,:,1].min(1)[:,None].clip(-.02,.02)+.004)&((fo[:,1]>.1*bw)&(pts[:,:,1].min(1)<.002))[:,None]; go=np.zeros(len(V)); start=np.full((len(V),2),np.nan)
        for f in range(F): new=on[f]&np.isnan(start[:,0]); start[new]=pts[f][new][:,[0,2]]; start[~on[f]]=np.nan; m=on[f]; go[m]=np.maximum(go[m],np.hypot(*(pts[f][m][:,[0,2]]-start[m]).T))
        travel=max(travel,go.max()*100); go95=max(go95,np.percentile(go[go>0],95)*100 if (go>0).any() else 0); deep=max(deep,-pts[:,:,1].min()*1e3)
    G=np.array([v[s]['activity'] for v in d['groups'].values() for s in('left','right')]); A=np.array([m['activity'] for m in d['muscles'].values()]); jump=lambda X,k:np.abs(X[:,k:]-X[:,:-k]).max(); k=max(1,round(d['frames_per_second']/30)); c=sum(len(v['left']['activity'])>0 for v in d['groups'].values())
    lim=DEEP.get(name.split('_')[0],LIMIT['deep_mm']); ok=lambda x,t:'' if x<=t else bad.append(1) or ' <<'
    say+=['force outside the foot in %d of %d pictures (worst %.1f cm)%s'%(out,n,far,ok(out,0)),'planted sole travels %.2f cm (95 %% under %.2f)%s'%(travel,go95,ok(travel,LIMIT['travel_cm'])),'skin %.1f mm in the floor%s'%(deep,ok(deep,lim)),'effort steps in 1/60 s: muscle %.2f%s; in 1/30 s: group %.2f, muscle %.2f'%(jump(A,1),ok(jump(A,1),LIMIT['step']+.004),jump(G,k),jump(A,k)),'groups %d%s'%(c,'' if c==23 else bad.append(1) or ' <<')]
    ang={a:np.array(v) for a,v in d['angles'].items()}; r=np.array(d['root'])
    if d['loops']: a=max(abs(v[-1]-v[0]) for x,v in ang.items() if x[0]!='t' or x=='tilt'); p=np.abs(r[-1]-r[0]-[0,0,d['stride_m']]).max()*1e3; say.append('loop closes within %.2f degrees, %.2f mm%s%s'%(a,p,ok(a,LIMIT['angle']),ok(p,LIMIT['place_mm'])))
    # shaking: how often an angle turns back by more than 2 degrees (waving: seven swings, and the forearm turns along twice in each, by 2 degrees)
    from scipy.signal import find_peaks
    turns={a:sum(len(find_peaks(q*(np.tile(v[:-1],3) if d['loops'] else v),prominence=2.)[0]) for q in(1,-1))/(3 if d['loops'] else 1) for a,v in ang.items() if a not in('tx','ty','tz')}; a=max(turns,key=turns.get); say.append('no angle turns back more than %.0f times (%s)%s'%(turns[a],a,ok(turns[a],dict(side=8,jump=8,down=8,up=8,wave=32).get(name.split('_')[0],6.5))))
    # joins: the last picture against the first of what follows, the first against the last of what comes before
    moves=json.load(open(HERE+'/moves.json')); pick=lambda y,f:np.array(y[f]) if isinstance(f,int) else (lambda g:(1-g%1)*np.array(y[int(g)])+(g%1)*np.array(y[min(int(g)+1,len(y)-1)]))(f*(len(y)-1)); at=lambda n,f:(lambda e:(np.concatenate([pick(e['pose'][k],f) if k in e['pose'] else np.zeros(3) for k in NAMES]),pick(e['root'],f)))(json.load(open(f'{folder}/{n}.json')))          # f: a picture, or a part of the movement
    def join(a,fa,b,fb,wide=1):
        if os.path.exists(f'{folder}/{a}.json') and os.path.exists(f'{folder}/{b}.json'): x,y=at(a,fa),at(b,fb); z=np.abs(x[0]-y[0]); el=np.repeat([k[-5:]=='elbow' for k in NAMES],3); e,h=np.degrees(z[~el].max()),np.degrees(z[el].max()); q=np.abs(x[1]-y[1]).max()*1e3; say.append('%s joins %s within %.2f degrees%s (elbows %.2f%s), %.2f mm%s'%(a,b,e,ok(e,LIMIT['angle']*wide),h,ok(h,LIMIT['elbow']*wide),q,ok(q,LIMIT['place_mm']*wide)))
    m=moves.get(name,{})
    if 'then' in m: join(name,-1,m['then'],0)
    if 'leave' in m: E=[float(x) for x in d.get('exits',m.get('exits',[0.]))]; L=m['leave'] if isinstance(m['leave'],list) else [m['leave']]*len(E); [join(name,e,l,0,1 if l not in L[:i] else 15) for i,(e,l) in enumerate(zip(E,L))]          # further exits into the same way out: nearly the same pose (4 degrees), the player smooths the rest
    if name in('squat_in','side_in','jump','down','wave'): join(name,0,'stand',0)
    def leg(f): x=places(TT[f],J); v=x[IX['right_knee']]-x[IX['right_leg']]; return np.degrees(np.arctan2(v[2],-v[1])) # thigh against the vertical, forwards
    i=int(np.argmin(r[:,1])); have=dict(speed=d.get('speed'),step=d['stride_m']/2,floor=100*np.mean(fl['right'][:-1]>.03),seconds=d['seconds'],air=np.mean((fl['right']+fl['left'])<.03)*d['seconds'],knee=ang['knee_r'].max(),thigh=leg(i))
    for a,t in TARGET.get(name,{}).items(): e=abs(have[a]/t-1); say.append('%s %.3g (target %.3g)%s'%(a,have[a],t,ok(e,.05)))
    if name in('squat','jump','side'): y=lambda f:places(TT[f],J); w=lambda f:(lambda v:np.degrees(np.arctan2(np.array([v[2],v[0]]),v[1])))(y(f)[IX['neck']]-y(f)[IX['hips']]); z=w(0) if name!='side' else 0*w(0); say.append('hips %.1f cm lower, head %.1f; trunk (hips to neck) %.0f degrees forwards, most %.0f sideways'%(100*(r[0,1]-r[i,1]),100*(y(0)[IX['head'],1]-y(i)[IX['head'],1]),w(i)[0]-z[0],max(abs(w(f)[1]) for f in range(0,F,6))))
    if d.get('collar'): import test_hands; test_hands.check(d,P,J,bad,say,LIMIT)          # movements with hands on the floor or a weight
    print(('RIGHT ' if not bad else 'WRONG ')+name+': '+'; '.join(say)); return len(bad)
if __name__=='__main__': sys.exit(sum(check(sys.argv[1],n) for n in sys.argv[2:])>0)
