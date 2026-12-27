"""What test_moves.py asks of movements with hands: do planted palms stay, does the floor push inside them, is any skin (knees, chest and fingers too) in the floor, is the torque of the elbow what a second way of working it out gives, how much of the strength does it take, do layers leave the feet alone.
usage: test_hands.py assets/motion arms_up walk     lays a packed layer over a packed movement at eight moments of it"""
import sys
from app import *
# fingers of a hand flat on the floor (axis times angle, left hand; thumb, index .. little, base to end). They are not in the movement files: the app closes and opens hands itself
FLAT=[[-.71,.04,-.12],[-.07,.01,-.01],[-.14,.03,-.02],[-.15,.02,.35],[-.04,-.02,.28],[-.01,-.01,.1],[-.05,.02,.43],[-.04,.01,.35],[-.02,.01,.14],[.05,-.01,.51],[-.03,.06,.41],[-.01,.02,.17],[.22,-.04,.57],[.01,.08,.43],[.01,.03,.17]]
def stands(d,s,f): t=f/(d['frames']-1); return any(a-1e-4<=t<=b+1e-4 for a,b in d['hands'][s])
def fingers(p,d,f):
    """the pose with flat fingers while a palm stands; they are flat already .1 s before, and open in .15 s before that; while only their tips touch they are bent back a fifth further"""
    for s,m in(('left',1),('right',-1)):
        t=f/(d['frames']-1); w=max([0.]+[(1.2 if k=='tips' else 1)*float(np.clip(1-(max(a-t,t-b,0)*d['seconds']-.1)/.15,0,1)) for k in('hands','tips') for a,b in d.get(k,{}).get(s,[])])
        for i,v in enumerate(FLAT): p[f"{s}_hand_{('thumb','index','middle','ring','pinky')[i//3]}_{i%3+1}"]=np.array(v)*[1,m,m]*w
    return p
def elbow(d,B,Q,o):
    """Nm the elbow must give, by hand: weight, dumbbell and speeding up of all that is beyond it, less what the floor pushes, about its hinge"""
    from hands import carried; t=np.array(d['time']); i=np.arange(len(t)); push=[]; s='left' if o=='l' else 'right'
    if 'palms' in d: F=np.array(d['palms'][s]['force']); w=np.array([x or [0,0] for x in d['palms'][s]['where']],float); push=[(np.c_[w[:,0],0*w[:,0],w[:,1]],F)]
    M,P=carried(B,t,Q,'forearm_'+o,push); return np.array([m@p['upperarm_'+o][0][:,2] for m,p in zip(M,P)])
def check(d,P,J,bad,say,LIMIT):
    from hands import Person,DOF2,D2,strength; ok=lambda x,t:'' if x<=t else bad.append(1) or ' <<'; F=d['frames']; bw=d['person']['mass_kg']*9.81; flat=d.get('fingers')=='flat'; TT=[mats(fingers(*(pose(d,f)[:1]),d,f) if flat else pose(d,f)[0],J,pose(d,f)[1]) for f in range(F)]; deep=max((-skin(P,SKI,SKW,T)[:,1].min()*1e3,f) for f,T in enumerate(TT)); say.append('all skin %.1f mm in the floor at %.2f s%s'%(deep[0],d['time'][deep[1]],ok(deep[0],LIMIT['deep_mm'])))
    if 'hands' in d:
        from scipy.spatial import ConvexHull; n=out=0; far=travel=0.
        for s in('left','right'):
            h=IX[s+'_hand']; tip=[IX[f'{s}_hand_{x}_3'] for x in('index','middle','ring','pinky')]; own=((SKI==h)*SKW).sum(1); kn=np.isin(SKI,[IX[f'{s}_hand_{x}_1'] for x in('index','middle','ring','pinky')]); hand=np.where(((np.isin(SKI,[h]+[IX[f'{s}_hand_{x}_{k}'] for x in('thumb','index','middle','ring','pinky') for k in(1,2,3)]))*SKW).sum(1)>.6)[0]; fo=np.array(d['palms'][s]['force']); wh=d['palms'][s]['where']; pts=np.array([skin(P[hand],SKI[hand],SKW[hand],T) for T in TT]); st=np.array([stands(d,s,f) for f in range(F)]); palm=own[hand]>.6; start=np.full((len(hand),2),np.nan); go=np.zeros(len(hand))
            for f in range(F):
                low=pts[f][:,1]<.006; on=low&palm&st[f]; new=on&np.isnan(start[:,0]); start[new]=pts[f][new][:,[0,2]]; start[~on]=np.nan; go[on]=np.maximum(go[on],np.hypot(*(pts[f][on][:,[0,2]]-start[on]).T))
                if wh[f] and fo[f,1]>.04*bw and st[f]: c=pts[f][pts[f][:,1]<pts[f][:,1].min()+.012][:,[2,0]]; h_=ConvexHull(c); o=max(0,float((h_.equations[:,:2]@[wh[f][0],-wh[f][1]]+h_.equations[:,2]).max())*100); n+=1; out+=o>LIMIT['force_cm']; far=max(far,o)
            travel=max(travel,go.max()*100)
        say+=['planted palm travels %.2f cm%s'%(travel,ok(travel,LIMIT['travel_cm'])),'force outside the hand in %d of %d pictures (worst %.1f cm)%s'%(out,n,far,ok(out,0)),'on the hands %.0f to %.0f %% of the weight, at the start %.0f'%(*(lambda x:(x[x>.02].min()*100,x.max()*100,x[0]*100))(sum(np.array(d['palms'][s]['force'])[:,1] for s in('left','right'))/bw),)]
    Q=np.array([d['angles'][k] for k in DOF2]).T.copy(); Q[:,3:]=np.radians(Q[:,3:]); load=d.get('load') or 0; B=Person(load=load)
    if load:                                            # the heads of the dumbbell must not go into hips, legs or trunk
        from hands import GRIP; from curl import HEAD; r=HEAD[int(load)]; arm=np.isin(SKI,[i for n,i in IX.items() if any(a in n for a in('hand','elbow','arm','shoulder'))]); body=np.where((arm*SKW).sum(1)<.1)[0]; most=(0.,0)
        for f in range(0,F,2):
            S=skin(P[body],SKI[body],SKW[body],TT[f])@np.array([[0,0,-1.],[0,1,0],[1,0,0]]); K=B.fk(Q[f])
            for o in 'rl':
                R,p=K['hand_'+o]
                for e in(-.08,.08): u=(S-p)@R-GRIP-[0,0,e]; c=u[abs(u[:,2])<.02]; w=r-np.hypot(c[:,0],c[:,1]); most=max(most,(float(w.max(initial=0)),f))
        say.append('dumbbell %.1f cm in the body at %.2f s%s'%(most[0]*100,d['time'][most[1]],ok(most[0]*100,.5)))
    for o in('r','l') if not d['loops'] else('r',):
        a=np.array(d['torque']['elbow_'+o]); b=elbow(d,B,Q,o); far=np.array([min([1.]+[abs(f/(F-1)-x)*d['seconds'] for k in('hands','tips') for y in d.get(k,{}).get('left',[]) for x in y if 0<x<1]) for f in range(F)])>.06; m=np.where(far)[0][4:-4]; e=np.abs(a-b)[m].max()/max(np.abs(b[m]).max(),1e-9);          # not within .06 s of a hand that lands or leaves: there the file smooths the push of the floor
        S=strength(B)[D2['elbow_'+o]]; say.append('elbow %s: most %.1f Nm, by hand %.1f, apart at most %.0f %% of that%s; %.2f of its strength'%(o,np.abs(a[m]).max(),np.abs(b[m]).max(),e*100,ok(e if np.abs(a-b)[m].max()>.2 else 0,.10),max((a[m]/S[1]).max(),(-a[m]/S[0]).max())))
def packed(folder,name):
    """a movement read from the packed files as the app does: poses, places of the hips (m), entry of the index"""
    import pack; ix=json.load(open(folder+'/index.json')); m=ix['moves'][name]; X,_=pack.unpack(f'{folder}/{name}.bin',m); return [{j:x[3+3*i:6+3*i] for i,j in enumerate(ix['joints'])} for x in X],X[:,:3]*ix['metres'],m
def over(folder,layer,name):
    """feet with and without the layer on top, at eight moments of the packed movement"""
    A,_,L=packed(folder,layer); W,R,m=packed(folder,name); sl=json.loads(str(np.load(HERE+'/data/body_w.npz')['sliders'])); P,J=shape(sl); far=0; feet=[IX[s+'_'+k] for s in('left','right') for k in('foot','toe_base')]; own=(np.isin(SKI,feet)*SKW).sum(1)>.5; hi=[]; n=len(W)-(not m['loop'])
    for i in range(8):
        f=round(i*n/8)%n; p,r=W[f],R[f]; q=dict(p); g=round(L['hold'][0]*(1 if i%2 else .5)*(len(A)-1)); q.update({j:A[g][j] for j in L['joints']}); [q.__setitem__(j,(Ro.from_rotvec(p[j])*Ro.from_rotvec(A[g][j])).as_rotvec()) for j in L['add']]; a,b=[skin(P,SKI,SKW,mats(x,J,r)) for x in(p,q)]; far=max(far,np.linalg.norm(a[own]-b[own],axis=1).max()*100); hi.append(b[:,1].max())
    ok=far<.1; print(('RIGHT ' if ok else 'WRONG ')+f'{layer} over {name} at 8 moments: feet move {far:.3f} cm more than without; joints {" ".join(L["joints"]+L["add"])}; highest hand {max(hi):.2f} m'); return not ok
if __name__=='__main__': sys.exit(over(*sys.argv[1:4]))
