"""Bakes GNM (Apache 2.0, Google) into assets/human.{json,bin}: one merged body mesh with head-resolution face UVs.
   Rest pose = a person standing at ease (bodykit.stance). Vertex order: [moves with expressions][rest of head][body]. HE_OUT = other output folder."""
import os, sys, json, numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from gnmio import *
from gnm.shape import semantic_sampler
import bodykit as BK, bodyshape as S_
OUT=os.environ.get('HE_OUT') or os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets')
B,H,X,mp=body(),head(),xr(),h2b()
NB=len(B['template_vertex_positions']); HV=np.zeros(NB,bool); HV[mp]=True
JN=BK.JN; ctrl_parent=BK.PAR
# ---------- rest pose: the head as Google made it, a symmetric body, standing at ease ----------
SL=S_.sliders(); Wn=BK.neck_weight()[:,None]; Tv=B['template_vertex_positions'].astype(float); V0=Tv*(1-Wn)+S_.v0*Wn; J0=S_.j0.copy(); J0[4:8]=B['template_joint_positions'][4:8]
P0=BK.Pose(BK.stance()); pv,pj=P0(V0,J0); lift=-pv[BK.SOLE,1].min(); leg=np.clip(1-pv[:,1]/.85,0,1); leg=leg*leg*(3-2*leg); pv[:,1]+=lift*leg       # the millimetres won by closing the stance go into the legs, so the eyes keep their height
print('sole lift mm',round(lift*1e3,2),'eyes',pj[6])
def change(dv,dj,*st,**k):
    """Posed change of vertices and joints for a change of the body in the template pose, st = its extra stance angles; the feet stay on the floor."""
    v,j=BK.Pose(BK.stance(*st,**k))(V0+dv,J0+dj); v0_,j0_=P0(V0,J0); v=v-v0_; j=j-j0_; y=v[BK.SOLE,1].mean(); v[:,1]-=y; j[:,1]-=y; return v,j
# ---------- ordering ----------
E=X['expression_basis']; moving_h=np.abs(E).max((0,2))>2e-5
mv=np.zeros(NB,bool); mv[mp[moving_h]]=True
order=np.concatenate([np.where(mv)[0],np.where(HV&~mv)[0],np.where(~HV)[0]]); new=np.empty(NB,int); new[order]=np.arange(NB)
nMove,nHead=int(mv.sum()),int(HV.sum())
hb=new[mp]                                   # head-model vertex -> new index
# ---------- runtime joints: the first 16; bake_rig.py adds the others at the end ----------
KJ=['hips','spine_1','spine_2','spine_3','neck','head','left_eye','right_eye','left_shoulder','left_arm','left_elbow','left_hand','right_shoulder','right_arm','right_elbow','right_hand']
kp=[-1,0,1,2,3,4,5,5,3,8,9,10,3,12,13,14]
def keep(j):
    while JN[j] not in KJ: j=ctrl_parent[j]
    return KJ.index(JN[j])
D=B['deformation_rig/skinning_weights']; cj=B['deformation_rig/control_joint_indices']; W=np.zeros((NB,16),np.float32)
for d in range(88): W[:,keep(cj[d])]+=D[d]
W=W[order]; ti=np.argsort(-W,1)[:,:4]; tw=np.take_along_axis(W,ti,1); tw/=tw.sum(1,keepdims=True)
print('weight lost by top-4',float((1-np.take_along_axis(W,ti,1).sum(1)).max()))
KI=[JN.index(k) for k in KJ]; base=pv[order].astype(np.float32); joints=pj[KI]
print('height',base[:,1].max(),'hand y',base[new[np.where(group(B,'left_hand'))[0]]].mean(0),'joint left_hand',joints[11])
# ---------- quads, uvs, materials ----------
bq=new[B['quads']]; key={tuple(sorted(q)):i for i,q in enumerate(bq.tolist())}
uv=B['quad_uvs'].copy(); buv=B['quad_uvs']; ishead=np.zeros(len(bq),bool); buv2=np.zeros_like(uv)
hq=hb[H['quads']]
for i,q in enumerate(hq.tolist()):
    k=key[tuple(sorted(q))]; t=bq[k].tolist(); ishead[k]=True
    for a in range(4): uv[k,t.index(q[a])]=H['quad_uvs'][i,a]
g={n:group(B,n)[order] for n in B['vertex_group_names']}
def allin(n): return g[n][bq].all(1)
MAT=np.full(len(bq),1); MAT[ishead&allin('skin')]=0
for n in('left_eye','right_eye'):
    MAT[allin(n)&allin('eye_interiors')]=2 if n=='left_eye' else 3
    MAT[allin(n)&allin('eye_exteriors')]=4 if n=='left_eye' else 5
MAT[allin('upper_teeth_and_gums')|allin('lower_teeth_and_gums')]=6; MAT[allin('tongue')]=7
MN=['skinHead','skinBody','eyeInL','eyeInR','corneaL','corneaR','teeth','tongue']
rv={}; RG=[];RU=[];idx={m:[] for m in range(8)}; lines=[]
def rid(gi,u,m):
    k=(gi,round(float(u[0]),5),round(float(u[1]),5),m)
    if k not in rv: rv[k]=len(RG); RG.append(gi); RU.append(u)
    return rv[k]
for m in range(8):
    for k in np.where(MAT==m)[0]:
        r=[rid(int(bq[k,a]),uv[k,a],m) for a in range(4)]; idx[m]+=[r[0],r[1],r[2],r[0],r[2],r[3]]
        if m==0:
            for a in range(4):
                if bq[k,a]<bq[k,(a+1)%4]: lines+=[int(bq[k,a]),int(bq[k,(a+1)%4])]
RG=np.array(RG,np.uint32); RU=np.array(RU,np.float32)
# body UV on head skin verts too, so the body skin texture can cross-fade over the neck
print('render verts',len(RG),{MN[m]:len(idx[m])//3 for m in idx})
# ---------- ordered one-rings for GPU normals ----------
nxt=[dict() for _ in range(NB)]
for q in bq.tolist():
    for a in range(4): nxt[q[a]][q[(a+1)%4]]=q[(a-1)%4]     # going round v: from next neighbour to previous neighbour
ring=np.zeros((NB,8),np.uint32); over=0
for v in range(NB):
    m=nxt[v]; starts=[a for a in m if a not in m.values()]; a=starts[0] if starts else next(iter(m)); L=[a]
    while a in m and len(L)<=12:
        a=m[a]
        if a==L[0]: break
        L.append(a)
    closed=not starts
    if len(L)>8 or (len(L)==8 and not closed): over+=1; L=L[:8] if closed else L[:7]
    # convention: pairs (i,i+1), wrapping at 8; unused slots repeat the vertex itself (zero area) unless closed
    if closed: ring[v]=(L+[L[0]]+[v]*8)[:8] if len(L)<8 else L
    else: ring[v]=(L+[v]*8)[:8]
print('valence overflow',over)
# ---------- expressions ----------
en=[str(s) for s in X['expression_names']]; ei=[];ev=[];eo=[0]
for i in range(68):
    d=E[i]; s=np.where(np.abs(d).max(1)>2e-5)[0]; k=hb[s]; o=np.argsort(k); ei.append(k[o]); ev.append(d[s][o]); eo.append(eo[-1]+len(s))
ei=np.concatenate(ei).astype(np.uint16); ev=np.concatenate(ev)
# ---------- landmarks ----------
lm=[]
for l in landmarks68().strip().splitlines():
    f=l.split(); lm.append(([int(f[0]),int(f[2]),int(f[4])],[float(f[1]),float(f[3]),float(f[5])]))
LI=np.array([a for a,_ in lm]); LW=np.array([b for _,b in lm],np.float32)
# ---------- face sliders: smallest identity change that moves one measurement and leaves the others alone ----------
BH=H['vertex_identity_basis']; TH=H['template_vertex_positions']; K=170
hg=lambda n:np.where(group(H,n))[0]
# Vertices each measurement needs
def measures(v):
    L=(v[LI]*LW[...,None]).sum(1); c=lambda n:v[hg(n)].mean(0); n=np.linalg.norm; mx=lambda a:0.5*(a[0]-a[1])
    ear=v[hg('ears')]; el,er=ear[ear[:,0]>0],ear[ear[:,0]<0]; f=c('forehead_region'); top=v[hg('skin')][:,1].max()
    eyeo=lambda a,b,c_,d:0.5*(n(L[a]-L[d])+n(L[b]-L[c_]))
    m={}
    m['faceWidth']=n(L[1]-L[15]); m['faceLength']=L[27,1]-L[8,1]; m['foreheadHeight']=top-0.5*(L[19,1]+L[24,1]); m['foreheadSlope']=f[2]-L[27,2]
    m['cheekbones']=mx([c('left_zygomatic_region')[0],c('right_zygomatic_region')[0]])+0.7*(c('left_zygomatic_region')[2]+c('right_zygomatic_region')[2])/2
    m['cheeks']=mx([c('left_cheek_region')[0],c('right_cheek_region')[0]])+0.6*(c('left_cheek_region')[2]+c('right_cheek_region')[2])/2
    m['jawWidth']=n(L[4]-L[12]); m['chinHeight']=L[57,1]-L[8,1]; m['chinWidth']=n(L[7]-L[9])+n(L[6]-L[10])*.5; m['chinForward']=L[8,2]-L[27,2]
    m['browHeight']=0.5*(L[19,1]+L[24,1]-L[37,1]-L[44,1]); m['browRidge']=0.5*(L[19,2]+L[24,2])-0.5*(L[36,2]+L[45,2])
    m['eyeSize']=eyeo(37,38,40,41)+eyeo(43,44,46,47)+.3*(n(L[36]-L[39])+n(L[42]-L[45])); m['eyeSpacing']=n(L[39]-L[42]); m['eyeTilt']=(L[45,1]-L[42,1])+(L[36,1]-L[39,1])
    m['noseLength']=L[27,1]-L[33,1]; m['noseWidth']=n(L[31]-L[35]); m['noseBridge']=L[28,2]-0.5*(L[39,2]+L[42,2]); m['noseTip']=L[30,2]-0.5*(L[31,2]+L[35,2]); m['noseTurn']=L[30,1]-L[33,1]
    m['mouthWidth']=n(L[48]-L[54]); m['upperLip']=n(L[51]-L[62]); m['lowerLip']=n(L[57]-L[66]); m['lipForward']=0.5*(L[51,2]+L[57,2])-L[33,2]
    m['earSize']=np.ptp(el[:,1])+np.ptp(er[:,1]); m['earAngle']=el[:,0].max()-er[:,0].min()
    return m
m0=measures(TH); names=list(m0); J=np.zeros((len(names),K))
for k in range(K):
    a=measures(TH+BH[k]*.5); b=measures(TH-BH[k]*.5); J[:,k]=[a[n]-b[n] for n in names]
sig=np.linalg.norm(J,axis=1); Jn=J/sig[:,None]
Z=Jn.T@np.linalg.inv(Jn@Jn.T+0.06*np.eye(len(names)))          # columns: one measurement up by about one sigma
amp=2.2/np.maximum(np.einsum('ij,ji->i',Jn,Z),1e-3); Z=Z*amp; nz=np.linalg.norm(Z,axis=0); Z*=np.minimum(1,6.5/nz)
print('slider sigma mm',{n:round(float(s*1e3),1) for n,s in zip(names,sig)}); print('|z|',nz.round(1))
S=semantic_sampler.IdentitySampler(); rng=np.random.default_rng(1)
zz={}
for gen in semantic_sampler.Gender: zz[gen]=np.concatenate([S.sample_identity(gen,e,num_samples=400,rng=rng) if 'rng' in S.sample_identity.__code__.co_varnames else S.sample_identity(gen,e,num_samples=400) for e in semantic_sampler.Ethnicity]).mean(0)
gd=zz[semantic_sampler.Gender.MALE]-zz[semantic_sampler.Gender.FEMALE]; gd=gd[:K]; print('gender dir norm',np.linalg.norm(gd)); gd=gd/np.linalg.norm(gd)*3.2
FN=['masculine']+names; FZ=np.concatenate([gd[None],Z.T]); Fd=np.einsum('sk,kvc->svc',FZ,BH[:K]).astype(np.float32)
Fall=np.zeros((len(FN),nHead,3),np.float32); Fall[:,hb]=Fd
# fade every face shape out down the neck, from the jaw to the rim where head skin meets body skin (it climbs over the shoulders), so there is no ledge
from rimfade import rim_fade; fade=np.where(g['skin'][:nHead],rim_fade(base[:nHead],np.intersect1d(bq[MAT==0],bq[MAT==1])),1).astype(np.float32); Fall*=fade[None,:,None]
# ---------- body sliders (bodyshape.py) ----------
BN=[];BD=[];BJ=[]
for n,(dv,dj,z,m) in SL.items(): v,j=change(dv,dj,*S_.STANCE.get(n,())); BN.append(n); BD.append(v[order]); BJ.append(j[KI])
BD=np.array(BD,np.float32); print('body slider max mm',{n:round(float(np.linalg.norm(d,axis=1).max()*1e3),1) for n,d in zip(BN,BD)}); hs=~BK.SKIN[order]|(Wn[order,0]==0); print('head only carried along, mm',float(max(np.ptp(d[hs],axis=0).max() for d in BD)*1e3))
# finger life: how the hands change when they close by half (human.fingers)
z0=np.zeros_like(V0); C=(change(z0,z0[:64],curl=1.5)[0]-change(z0,z0[:64],curl=.5)[0])[order]*.5; hx=np.where(np.abs(C).max(1)>5e-5)[0]
# ---------- region flags per geometry vertex ----------
R=np.zeros((NB,8),np.uint8)
def put(c,name,val=255): R[g[name],c]=val
put(0,'upper_lip');put(0,'lower_lip'); put(1,'ears'); put(2,'mouth_sock'); put(3,'eye_sockets'); put(4,'teeth'); put(5,'gums'); put(6,'nose_region'); put(7,'skin_exterior')
hs=np.zeros(NB); mi=np.empty(NB,int); mi[:]=new[B['mirror_indices'][order]]
eye=lambda n:base[g[n]&g['eye_interiors']]
eyes=[]
for n in('left_eye','right_eye'):
    ex=base[g[n]&g['scleras']&g['eye_interiors']]; A=np.c_[2*ex,np.ones(len(ex))]; s=np.linalg.lstsq(A,(ex**2).sum(1),rcond=None)[0]; c=s[:3]; r=float(np.sqrt(s[3]+c@c)); eyes.append([*c.tolist(),r])
print('eyes',eyes)
# ---------- write ----------
blob=bytearray(); man={}
def put_arr(name,a,q=None):
    a=np.asarray(a); e={'shape':list(a.shape)}
    if q: s=float(np.abs(a).max())/32767 or 1.; a=np.round(np.asarray(a,float)/s).astype(np.int16); e['scale']=s
    while len(blob)%4: blob.append(0)
    e['dtype']=str(a.dtype); e['off']=len(blob); blob.extend(np.ascontiguousarray(a).tobytes()); man[name]=e
put_arr('base',base.astype(np.float32)); put_arr('joints',joints.astype(np.float32)); put_arr('skinIdx',ti.astype(np.uint8)); put_arr('skinWgt',np.round(tw*255).astype(np.uint8))
put_arr('ring',ring.astype(np.uint16)); put_arr('region',R); put_arr('mirror',mi.astype(np.uint16))
put_arr('exprOff',np.array(eo,np.uint32)); put_arr('exprIdx',ei); put_arr('exprDelta',ev,1)
put_arr('faceDelta',Fall,1); put_arr('bodyDelta',BD,1); put_arr('bodyJoint',np.array(BJ,np.float32))
put_arr('rGeo',RG.astype(np.uint16)); put_arr('rUV',RU)
for m in range(8): put_arr('idx_'+MN[m],np.array(idx[m],np.uint32))
put_arr('lines',np.array(lines,np.uint16)); put_arr('lmIdx',hb[LI].astype(np.uint16)); put_arr('lmWgt',LW); put_arr('headToGeo',hb.astype(np.uint16)); put_arr('headFade',np.round(fade*65535).astype(np.uint16)); man['headFade']['scale']=1/65535
put_arr('curlIdx',hx.astype(np.uint16)); cs=float(np.abs(C).max())/127; put_arr('curlDelta',np.round(C[hx]/cs).astype(np.int8)); man['curlDelta']['scale']=cs
LEG=f'{M}/gnm/old_stance.npz'                 # only while garments draped on an earlier stance are in use: where the body was then (base), how its figure slider moved it (figure) and how each part has turned since (turn); human.js re-poses them
if os.path.exists(LEG): L=np.load(LEG); put_arr('oldBase',L['base'][order],1); put_arr('oldTurn',L['turn'][order],1); put_arr('oldFigure',L['figure'][order],1)
meta=dict(format=1,stance=3,rise=S_.RISE,bodyGain=S_.GAIN,source='Google GNM v4.0, Apache 2.0',nGeo=NB,nMove=nMove,nHead=nHead,joints=KJ,parents=kp,expressions=en,faceSliders=FN,bodySliders=BN,materials=MN,regions=['lips','ears','mouthSock','eyeSocket','teeth','gums','nose','exterior'],eyes=eyes,arrays=man)
open(f'{OUT}/human.bin.tmp','wb').write(blob); json.dump(meta,open(f'{OUT}/human.json.tmp','w'),indent=0); [os.replace(f'{OUT}/{f}.tmp',f'{OUT}/{f}') for f in('human.bin','human.json')]
import bake_rig; bake_rig.body(OUT)            # legs, fingers and helpers: new weights and the places of 38 more joints
import bodymix; bodymix.add(OUT)               # shapes that belong to several sliders together, e.g. a man's chest: worked out from what was just written
np.savez(f'{M}/gnm/bake_aux.npz',order=order,new=new,hb=hb,L=P0.L,fade=fade) if 'HE_OUT' not in os.environ else np.save(OUT+'/order.npy',order)
print('bytes',len(blob),{k:round(np.prod(v['shape'])*{'float32':4,'uint32':4,'int16':2,'uint16':2,'uint8':1,'int8':1}[v['dtype']]/1e6,2) for k,v in man.items()})
