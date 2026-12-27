"""Packs solved movements (json files of export.py) into what the app reads: assets/motion/index.json and one .bin per movement (gzip inside). Format: docs/DESIGN.md, Movements; reader: src/motion/clip.js.
usage: pack.py outfolder folder name ...      movements already in index.json stay, those named are added or replaced. What belongs together (family, ways in and out) stands in moves.json."""
import sys,json,gzip,os,numpy as np
from app import *
from groups import KEYS,TRUNK
FPS=30; JOINTS=['hips','spine_1','spine_2','spine_3','neck','head']+[s+j for s in('left_','right_') for j in('shoulder','arm','elbow','hand','leg','knee','foot','toe_base')]
MOVES=json.load(open(HERE+'/moves.json'))          # what belongs together; live: groups whose effort is left to the app's live estimate (the trunk always, see groups.py)
FADE=.15; DENSE=dict(run=60,walk=45,jump=60,down=35)          # pictures a second where 30 would cut the peaks
def resample(x,n,loop,step):
    """x[frames,channels] at any rate -> n frames; loop: last frame = first + step"""
    from scipy.interpolate import CubicSpline
    m=len(x); y=x.copy(); 
    if loop: ramp=np.linspace(0,1,m)[:,None]*step; y=y-ramp; y[-1]=y[0]; s=CubicSpline(np.arange(m)/(m-1),y,bc_type='periodic'); t=np.arange(n)/n; return s(t)+t[:,None]*step
    s=CubicSpline(np.arange(m)/(m-1),y); return s(np.arange(n)/(n-1))
def planted(d,P,J):
    """for heel and ball of each foot: from when to when the skin there rests on the floor (4 mm) and the foot carries weight. In parts of the movement, 0 to 1; to < from = across the seam of a walk or run"""
    round_=d['loops'] and d['stride_m']>0
    I,W=SKI,SKW; F=d['frames']-(1 if d['loops'] else 0); bw=d['person']['mass_kg']*9.81; T=[mats(*(lambda p,r:(p,J,r))(*pose(d,f))) for f in range(F)]; o={}
    for s in('left','right'):
        own=np.isin(I,[IX[s+'_foot'],IX[s+'_toe_base']])*W; V=np.where((own.sum(1)>.6)&(P[:,1]<.03))[0]; z=P[V,2]; heel=V[z<np.percentile(z,25)]; ball=V[(z>np.percentile(z,55))&(z<np.percentile(z,80))]; load=np.array(d['floor'][s]['force'])[:F,1]>.04*bw
        for n,v in(('heel',heel),('ball',ball)):
            y=np.array([np.percentile(skin(P[v],I[v],W[v],t)[:,1],10) for t in T]); on=load&(y<min(np.percentile(y,3)+.007,.02)); e=[]; k=np.where(on&~np.roll(on,1))[0] if round_ else np.where(on&~np.r_[False,on[:-1]])[0]
            for a in k:
                b=a
                while on[(b+1)%F if round_ else min(b+1,F-1)] and b-a<F and (round_ or b<F-1): b+=1
                if b-a>.04*F or not round_ and b>=F-1 and b>a: e.append([round(a/F,3),round((b%F if round_ else b+1)/F,3)])
            o[s+'_'+n]=[[0,1]] if on.all() else e
    return o
def code(x):
    """one channel: difference to the frame before, zigzag, low bytes then high bytes"""
    d=np.diff(np.r_[0,x]).astype(np.int64); d=(d+32768)%65536-32768; z=np.where(d<0,-2*d-1,2*d).astype(np.uint16); return (z&255).astype(np.uint8).tobytes()+(z>>8).astype(np.uint8).tobytes()
STEP=np.tile([2e-3,2e-3,2e-3,5e-4,5e-4],2)
def pack(folder,name,out):
    d=json.load(open(f'{folder}/{name}.json')); P,J=shape(d['person']['sliders']); leg=float(np.linalg.norm(J[IX['left_leg']]-J[IX['left_knee']])+np.linalg.norm(J[IX['left_knee']]-J[IX['left_foot']])); loop=bool(d['loops']); n=max(8,round(d['seconds']*DENSE.get(name.split('_')[0],FPS))); n+=0 if loop else 1; F=d['frames']; st=d['stride_m']/leg
    A=np.concatenate([np.array(d['pose'].get(j,np.zeros((F,3)))) for j in JOINTS],1); R=np.array(d['root'])/leg; bw=d['person']['mass_kg']*9.81; lay=[['root',3,1e4],['pose',len(JOINTS)*3,1e4],['floor',10,1e4]]; step=np.zeros(3); step[2]=st
    def push(D,d=d):                                        # what the floor gives feet or palms, left and right
      fl=[]
      for s in('left','right'):
        f=np.array(D[s]['force'])/bw; w=np.array([x if x else [np.nan,np.nan] for x in D[s]['where']],float)/leg; r=np.array(d['root'])/leg; w=np.c_[w[:,0]-r[:,2],-w[:,1]-r[:,0]]; ok=~np.isnan(w[:,0]); w=np.stack([np.interp(np.arange(d['frames']),np.where(ok)[0],w[ok,k]) for k in(0,1)],1) if ok.any() else np.zeros((d['frames'],2)); fl.append(np.c_[-f[:,2],f[:,1],f[:,0],w[:,1],w[:,0]])
      return np.concatenate(fl,1)                       # force sideways, up, forwards in body weights; place sideways, forwards from the hips' root in leg lengths
    coarse=lambda Y,s=STEP:np.round(Y/s)*s if 'palms' in d and not loop else Y          # down and up are long and full: turns to .02 degrees, floor forces to a fifth of a percent of the body weight, effort to 1.6 percent
    def meet(Y,of):                                     # a push-up and the ways to it are three solves: what floor and muscles do goes over into each other within FADE seconds; pose and place fit anyway
        for k,at in((MOVES.get(name,{}).get('then'),-1),(next((m for m in MOVES if MOVES[m].get('leave')==name),None),0)):
            if 'palms' not in d or loop or not k or not os.path.exists(f'{folder}/{k}.json'): continue
            o=json.load(open(f'{folder}/{k}.json'))
            if 'palms' in o: u=np.abs(np.array(d['time'])-d['time'][at])/FADE; w=np.clip(1-u,0,1)[:,None]; w=w*w*(3-2*w); Y=Y+w*(of(o)[0]-Y[at])
        return Y
    X=np.concatenate([resample(R,n,loop,step),coarse(resample(A,n,loop,0*A[0]),4e-4),coarse(resample(meet(push(d['floor']),lambda o:push(o['floor'],o)) if 'floor' in d else np.zeros((F,10)),n,loop,0))],1); Q=np.round(X*1e4).astype(int); assert abs(Q).max()<32768; b=b''.join(code(Q[:,k]) for k in range(Q.shape[1]))
    live=set(TRUNK)|set(MOVES.get(name,{}).get('live',[])); has=[k for k in KEYS if k in d.get('groups',{}) and k not in live and 'all' not in live]; of=lambda d:np.concatenate([np.zeros((d['frames'],0))]+[np.stack([np.array(d['groups'][k][s]['activity']) for s in('left','right')],1) for k in has],1); E=meet(of(d),of); E=np.clip(np.round(coarse(resample(E,n,loop,0),4/255)*255),0,255).astype(int); 
    for k in range(E.shape[1]): v=np.diff(np.r_[0,E[:,k]]); v=(v+128)%256-128; b+=np.where(v<0,-2*v-1,2*v).astype(np.uint8).tobytes()
    if 'palms' in d: Y=np.round(coarse(resample(meet(push(d['palms']),lambda o:push(o['palms'],o)),n,loop,0))*1e4).astype(int); b+=b''.join(code(Y[:,k]) for k in range(10))        # the palms last: a reader that does not know them stops before
    with open(f'{out}/{name}.bin','wb') as f:
        with gzip.GzipFile(filename='',mode='wb',fileobj=f,compresslevel=9,mtime=0) as z: z.write(b)
    return dict(_leg=leg,file=name+'.bin',bytes=os.path.getsize(f'{out}/{name}.bin'),loop=loop,seconds=d['seconds'],frames=n,stride=round(st,4),speed=round(st/d['seconds'],4) if loop and st else 0,groups=has,planted=planted(d,P,J) if 'floor' in d else {})
def unpack(path,m):
    """the file read again, as the app does: channels, effort"""
    b=np.frombuffer(gzip.open(path).read(),np.uint8).astype(int); n=m['frames']; a=3+len(JOINTS)*3+10; g=len(m['groups'])*2; X=b[:2*n*a].reshape(a,2,n); z=X[:,0]|X[:,1]<<8; X=np.cumsum((z>>1)^-(z&1),1); X=((X+32768)%65536-32768)/1e4; z=b[2*n*a:2*n*a+g*n].reshape(g,n); return X.T,((np.cumsum((z>>1)^-(z&1),1)&255)/255).T
def error(d,m,path):
    """largest difference to the full file at its own moments: degrees, millimetres, effort"""
    X,E=unpack(path,m); n=m['frames']; F=d['frames']; L=m['loop']; t=np.arange(F)/(F-1)*(n if L else n-1); i=np.minimum(np.floor(t).astype(int),n-(1 if L else 2)); f=(t-i)[:,None]; st=np.zeros(X.shape[1]); st[2]=m['stride']; at=lambda Y,s,j:(Y[j%n]+(j//n)[:,None]*s if L else Y[np.clip(j,0,n-1)]); w=(-f**3+2*f**2-f)/2,(3*f**3-5*f**2+2)/2,(-3*f**3+4*f**2+f)/2,(f**3-f**2)/2; mix=lambda Y,s:sum(w[k]*at(Y,s,i+k-1) for k in range(4)); x,e=mix(X,st),np.clip(mix(E,0),0,1)
    P=np.concatenate([np.array(d['pose'].get(j,np.zeros((F,3)))) for j in JOINTS],1); G=np.concatenate([np.zeros((F,0))]+[np.stack([np.array(d['groups'][k][s]['activity']) for s in('left','right')],1) for k in m['groups']],1); return np.degrees(np.linalg.norm((x[:,3:3+P.shape[1]]-P).reshape(F,-1,3),axis=2).max()),np.linalg.norm(x[:,:3]*m['_leg']-np.array(d['root']),axis=1).max()*1e3,np.abs(e-G).max(initial=0)
if __name__=='__main__':
    out,folder,*names=sys.argv[1:]; os.makedirs(out,exist_ok=True); path=out+'/index.json'; old=json.load(open(path))['moves'] if os.path.exists(path) else {}; new={}
    for n in names: m=pack(folder,n,out); d=json.load(open(f'{folder}/{n}.json')); e=error(d,m,f'{out}/{n}.bin'); LEG=round(m.pop('_leg'),4); m.update({k:v for k,v in MOVES.get(n,{}).items() if k not in('loop','live')}); m.update({k:d[k] if k!='palms' else 1 for k in('exits','hands','tips','free','load','joints','add','hold','marks','fingers','palms','collar') if k in d}); new[n]=m; print('%-15s %5d bytes, %3d pictures, %.2f s; error %.2f degrees, %.2f mm, effort %.3f; planted %s'%(n,m['bytes'],m['frames'],m['seconds'],*e,json.dumps(m['planted'])))
    old.update(new); order=[n for n in MOVES if n in old]+sorted(n for n in old if n not in MOVES); ix=dict(format=1,about='Movements worked out by our own solver from body weight, joints and muscles. Averages of published measurements guided walk, run and squat weakly. No recording of a person is played back.',joints=JOINTS,groups=KEYS,leg='leg length = hip to knee + knee to ankle (metres: of the body it was solved for); root, stride, speed (per second) and places on the floor are in leg lengths, forces in body weights, turns in radians (axis times angle, as human.pose)',metres=LEG,scale=1e4,moves={n:old[n] for n in order}); json.dump(ix,open(path,'w'),separators=(',',':')); print('index.json',os.path.getsize(path),'bytes; all together',sum(m['bytes'] for m in ix['moves'].values()))
