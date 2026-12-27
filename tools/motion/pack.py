"""Packs solved movements (solver/out/*.json) into the files the app reads: index.json and one .bin.gz per movement. Format: see FORMAT below, reader: clip.js.
usage: pack.py outfolder folder name ..."""
import sys,json,gzip,csv,os; sys.dont_write_bytecode=True; sys.path.insert(0,'/tmp/claude-0/s/648319228156/scratchpad/work2/muscles/check'); HERE=os.path.dirname(os.path.abspath(__file__))
from lib import *
FPS=30; JOINTS=['hips','spine_1','spine_2','spine_3','neck','head']+[s+j for s in('left_','right_') for j in('shoulder','arm','elbow','hand','leg','knee','foot','toe_base')]
KEYS=[r['key'] for r in csv.DictReader(open(HERE+'/../anatomy/web/groups.csv'))]; SOLVED=None
def resample(x,n,loop,step):
    """x[frames,channels] at any rate -> n frames; loop: last frame = first + step"""
    from scipy.interpolate import CubicSpline
    m=len(x); y=x.copy(); 
    if loop: ramp=np.linspace(0,1,m)[:,None]*step; y=y-ramp; y[-1]=y[0]; s=CubicSpline(np.arange(m)/(m-1),y,bc_type='periodic'); t=np.arange(n)/n; return s(t)+t[:,None]*step
    s=CubicSpline(np.arange(m)/(m-1),y); return s(np.arange(n)/(n-1))
def planted(d,P,J):
    """for heel and ball of each foot: from when to when the skin there rests on the floor (4 mm) and the foot carries weight. In parts of the movement, 0 to 1; to < from = across the seam of a loop"""
    I=g('skinIdx').astype(int); W=g('skinWgt')/255.; F=d['frames']-(1 if d['loops'] else 0); bw=d['person']['mass_kg']*9.81; T=[mats(*(lambda p,r:(p,J,r))(*pose(d,f))) for f in range(F)]; o={}
    for s in('left','right'):
        own=np.isin(I,[IX[s+'_foot'],IX[s+'_toe_base']])*W; V=np.where((own.sum(1)>.6)&(P[:,1]<.03))[0]; z=P[V,2]; heel=V[z<np.percentile(z,25)]; ball=V[(z>np.percentile(z,55))&(z<np.percentile(z,80))]; load=np.array(d['floor'][s]['force'])[:F,1]>.04*bw
        for n,v in(('heel',heel),('ball',ball)):
            y=np.array([np.percentile(skin(P[v],I[v],W[v],t)[:,1],10) for t in T]); on=load&(y<np.percentile(y,3)+.006); e=[]; k=np.where(on&~np.roll(on,1))[0] if d['loops'] else np.where(on&~np.r_[False,on[:-1]])[0]
            for a in k:
                b=a
                while on[(b+1)%F if d['loops'] else min(b+1,F-1)] and b-a<F and (d['loops'] or b<F-1): b+=1
                if b-a>.04*F: e.append([round(a/F,3),round((b%F if d['loops'] else b+1)/F,3)])
            o[s+'_'+n]=[[0,1]] if on.all() else e
    return o
def code(x):
    """one channel: difference to the frame before, zigzag, low bytes then high bytes"""
    d=np.diff(np.r_[0,x]).astype(np.int64); d=(d+32768)%65536-32768; z=np.where(d<0,-2*d-1,2*d).astype(np.uint16); return (z&255).astype(np.uint8).tobytes()+(z>>8).astype(np.uint8).tobytes()
def pack(folder,name,out):
    d=json.load(open(f'{folder}/{name}.json')); P,J=shape(d['person']['sliders']); leg=float(np.linalg.norm(J[IX['left_leg']]-J[IX['left_knee']])+np.linalg.norm(J[IX['left_knee']]-J[IX['left_foot']])); loop=bool(d['loops']); n=max(8,round(d['seconds']*FPS)); n+=0 if loop else 1; F=d['frames']; st=d['stride_m']/leg
    A=np.concatenate([np.array(d['pose'].get(j,np.zeros((F,3)))) for j in JOINTS],1); R=np.array(d['root'])/leg; bw=d['person']['mass_kg']*9.81; lay=[['root',3,1e4],['pose',len(JOINTS)*3,1e4],['floor',10,1e4]]; step=np.zeros(3); step[2]=st
    fl=[]
    for s in('left','right'):
        f=np.array(d['floor'][s]['force'])/bw; w=np.array([x if x else [np.nan,np.nan] for x in d['floor'][s]['where']],float)/leg; r=np.array(d['root'])/leg; w=np.c_[w[:,0]-r[:,2],-w[:,1]-r[:,0]]; ok=~np.isnan(w[:,0]); w=np.stack([np.interp(np.arange(F),np.where(ok)[0],w[ok,k]) for k in(0,1)],1) if ok.any() else np.zeros((F,2)); fl.append(np.c_[-f[:,2],f[:,1],f[:,0],w[:,1],w[:,0]])  # force sideways, up, forwards in body weights; place sideways, forwards from the hips' root in leg lengths
    X=np.concatenate([resample(R,n,loop,step),resample(A,n,loop,0*A[0]),resample(np.concatenate(fl,1),n,loop,0)],1); Q=np.round(X*1e4).astype(int); assert abs(Q).max()<32768; b=b''.join(code(Q[:,k]) for k in range(Q.shape[1]))
    has=[k for k in KEYS if k in d['groups']]; E=np.concatenate([np.stack([np.array(d['groups'][k][s]['activity']) for s in('left','right')],1) for k in has],1); E=np.clip(np.round(resample(E,n,loop,0)*255),0,255).astype(int); 
    for k in range(E.shape[1]): v=np.diff(np.r_[0,E[:,k]]); v=(v+128)%256-128; b+=np.where(v<0,-2*v-1,2*v).astype(np.uint8).tobytes()
    with open(f'{out}/{name}.bin','wb') as f:
        with gzip.GzipFile(filename='',mode='wb',fileobj=f,compresslevel=9,mtime=0) as z: z.write(b)
    return dict(file=name+'.bin',bytes=os.path.getsize(f'{out}/{name}.bin'),loop=loop,seconds=d['seconds'],frames=n,stride=round(st,4),speed=round(st/d['seconds'],4) if loop and st else 0,groups=has,planted=planted(d,P,J))
if __name__=='__main__':
    out,folder,*names=sys.argv[1:]; os.makedirs(out,exist_ok=True); ix=dict(format=1,about='Movements solved by our own optimiser; averages of published measurements guided the walk, the run and the squat. No recording of a person is played back.',joints=JOINTS,groups=KEYS,leg='leg length = hip to knee + knee to ankle; root, stride, speed (per second) and places on the floor are in leg lengths, forces in body weights, turns in radians (axis times angle, as human.pose)',scale=1e4,moves={n:pack(folder,n,out) for n in names}); json.dump(ix,open(out+'/index.json','w'),separators=(',',':'))
    for n,m in ix['moves'].items(): print(n,{k:v for k,v in m.items() if k!='groups'},'groups',len(m['groups']))
    print('index.json',os.path.getsize(out+'/index.json'))
