"""Models and bakes the clothes: flat patterns -> triangle meshes -> cloth simulation (XPBD) on the GNM template body -> light render meshes,
   fold normal maps, skinning and body binding. Every garment is draped twice with the same mesh, on a man's body and, with a woman's cut, on a
   woman's (`pos` and `posF`); src/clothes.js goes from one to the other with the figure slider. The folds come from a much finer mesh than the
   one that is drawn: the difference is baked into <id>.jpg, man's drape in the upper half, woman's in the lower (red, green: normal, blue: how deep
   in a fold). Output: assets/garments/<id>.bin, <id>.jpg, index.json.
   Shoes come first, then trousers, then tops: each is laid over what is worn under it, which is kept in --cache along with the finished drapes
   (--sim drapes again instead of using those, some 4 to 8 minutes a garment on two cores; --only man|woman does one body; --on takes the drapes there are over to a body that has changed a little). --sheet writes only the coarse sheets on which tops move, from finished garments, in seconds.
   Needs numpy, scipy, Pillow and numba (pip install numba).
   python3 tools/bake_garments.py sweatshirt tee ...        (no names = everything; --preview DIR also writes quick shaded PNGs)"""
import os, sys, json, time, copy, argparse, numpy as np
from collections import defaultdict
from scipy.spatial import cKDTree, Delaunay
import numba as nb
import rig
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'); A=os.path.join(ROOT,'assets'); OUT=os.path.join(A,'garments')
rng=np.random.default_rng(7); B_META=json.load(open(f'{A}/human.json')); B_STANCE=B_META.get('stance',1); B_MIX=[q['name'] for q in B_META.get('bodyMix',[]) if [*q['of']]==['figure'] and not q.get('skin')]      # B_MIX: shapes the ordinary man has beyond the slider
def cr2(a,b): return a[...,0]*b[...,1]-a[...,1]*b[...,0]
def norm(v): return v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-12)
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)

# ====================================================================== body
def thin(P,h):
    """One point of each cell of size h."""
    q=np.floor(P/h).astype(np.int64)+4096; return np.sort(np.unique(q[:,0]<<28|q[:,1]<<14|q[:,2],return_index=True)[1])
class Body:
    def __init__(s):
        m=s.meta=json.load(open(f'{A}/human.json')); b=open(f'{A}/human.bin','rb').read()
        def g(k):
            a=m['arrays'][k]; x=np.frombuffer(b,a['dtype'],int(np.prod(a['shape'])),a['off']).reshape(a['shape']); return x*a['scale'] if 'scale' in a else x
        s.P=g('base').astype(float); s.J=np.concatenate([g('joints'),g('joints2')]).astype(float); s.JN,s.par=rig.NAMES,rig.PARENTS; assert m['joints']+m['rig']['joints']==s.JN,'bake_rig.py has not run'; s.axes=np.array([h['axis'] for h in m['rig']['helpers']]); rG=g('rGeo').astype(int); s.region=g('region')
        s.F=np.concatenate([rG[g('idx_skinHead')].reshape(-1,3),rG[g('idx_skinBody')].reshape(-1,3)]); s.F=s.F[s.region[s.F][:,:,7].min(1)>0] # outer skin only
        s.W=rig.spread(g('skinIdx'),g('skinWgt')); s.arm=s.W[:,rig.ARMS].sum(1); s.used=np.unique(s.F); s.bodyDelta=g('bodyDelta'); s.bodyJoint=np.concatenate([g('bodyJoint'),g('bodyJoint2')],1); s.mix=[(q['of'],d) for q,d in zip(m.get('bodyMix',[]),g('mixDelta')) if not q.get('skin')] if m.get('bodyMix') else []; s.mixIdx=g('mixIdx').astype(int) if s.mix else None
        F=s.F; s.sb=np.concatenate([np.c_[s.used,s.used,s.used],F,np.c_[F[:,0],F[:,1],F[:,1]],np.c_[F[:,1],F[:,2],F[:,2]],np.c_[F[:,2],F[:,0],F[:,0]]])  # collision samples: corners, centres, edge middles
        s.sb=np.unique(np.sort(s.sb,1),axis=0); s.sb=s.sb[thin(s.P[s.sb].mean(1),.0045)]; s.N=s.normals(s.P)
    def at(s,**k):
        """The same body with sliders moved, e.g. at(figure=-1)."""
        b=copy.copy(s); b.P,b.J=s.P.copy(),s.J.copy()
        for n,w in k.items(): i=s.meta['bodySliders'].index(n); b.P+=w*s.bodyDelta[i]; b.J+=w*s.bodyJoint[i]
        for of,d in s.mix: b.P[s.mixIdx,2]+=d*np.prod([max(0,q*k.get(n,0)) for n,q in of.items()])       # what several sliders together ask for: a man's chest
        b.N=b.normals(b.P); return b
    def normals(s,P):
        n=np.zeros_like(P); f=np.cross(P[s.F[:,1]]-P[s.F[:,0]],P[s.F[:,2]]-P[s.F[:,0]])
        for k in range(3): np.add.at(n,s.F[:,k],f)
        return norm(n)
    def pose(s,rot):
        """rot: {joint: axis-angle}. Returns posed vertices and the matrices of joints and helpers, as _rig() in src/core/human.js."""
        from scipy.spatial.transform import Rotation as R
        T=[None]*len(s.JN)
        for j in range(len(s.JN)):
            r=R.from_rotvec(rot.get(s.JN[j],[0,0,0])).as_matrix(); L=np.eye(4); L[:3,:3]=r; L[:3,3]=s.J[j]-r@s.J[j]; T[j]=L if s.par[j]<0 else T[s.par[j]]@L
        for h,x in zip(rig.HELPERS,s.axes):
            q=R.from_rotvec(rot.get(h['by'],[0,0,0])).as_quat(); o=s.JN.index(h['of']); r=R.from_rotvec(x*2*np.arctan2(q[:3]@x,q[3])*(h['share']-(h['of']==h['by']))).as_matrix(); L=np.eye(4); L[:3,:3]=r; L[:3,3]=s.J[o]-r@s.J[o]; T.append(T[o]@L)
        T=np.array(T); H=np.c_[s.P,np.ones(len(s.P))]; return np.einsum('ij,jkl,il->ik',s.W,T[:,:3],H),T
    def samples(s,P,span=None,bare=-9):
        """Points and normals of the skin and how much of each is arm; span=(low, high): only what lies between these heights in the rest pose, and below `bare` only the arms: the rest is under trousers, and cloth must not find itself between the two."""
        n=s.normals(P); b=s.sb; a=s.arm[b].mean(1)
        if span: y=s.P[b].mean(1)[:,1]; k=(y>span[0])&(y<span[1])&((y>bare)|(a>.4)); b,a=b[k],a[k]
        return P[b].mean(1),norm(n[b].mean(1)),a
def armless(p,n,a): k=a<.45; return p[k],n[k]      # Body.samples for a garment without sleeves: an arm that comes down would press the cloth under it into a fold; it lies on the ribs instead, and the skin of the arm rests on it
def sleeveless(pt): return any(c=='armL' for p in pt.panels for c,_ in p.curves or ()) and not any(p.name.startswith('sleeve') for p in pt.panels)

class Collider:
    """Closest-surface queries against sample points with normals. Arms and trunk are looked up apart: between them the nearest skin would flip from one to the other, and the cloth there would never come to rest."""
    def __init__(s,p,n,a=None,layers=()):
        a=np.zeros(len(p)) if a is None else a; p,n,a=(np.concatenate([x]+l) for x,l in ((p,[l[0] for l in layers]),(n,[l[1] for l in layers]),(a,[np.zeros(len(l[0])) for l in layers]))); s.part=[(p[k],n[k],cKDTree(p[k])) if k.any() else None for k in (a<.75,a>.25)]
    def near(s,x,part=0,k=4):
        p,n,t=s.part[part]; d,i=t.query(x,k=k,workers=2); w=1/(d*d+1e-7); w/=w.sum(1,keepdims=True); return (p[i]*w[...,None]).sum(1),norm((n[i]*w[...,None]).sum(1))
    def both(s,x,arm):
        """For every point the skin it lies on and the one it may touch: a sleeve goes with the arm, everything else with the trunk."""
        if s.part[1] is None: c,n=s.near(x); return c,n,c-n,n
        r=[np.zeros_like(x) for _ in range(4)]
        for m,o in ((~arm,0),(arm,2)):
            if m.any(): r[o][m],r[o+1][m]=s.near(x[m],0)
        q=(np.abs(x[:,0])>.10); 
        for m,o in ((~arm&q,2),(arm,0)):
            if m.any(): r[o][m],r[o+1][m]=s.near(x[m],1)
        m=(~arm&~q)|(np.linalg.norm(x-r[2],axis=1)>.022); r[2][m]=x[m]-r[1][m]; r[3][m]=r[1][m]; return r      # far away it is no wall
def moving(K,make):
    """A body in motion: f(0..1) -> Collider, smoothly between the key poses K = [(points, normals)]. Jumps would carry an arm through its sleeve."""
    def at(t): t=min(max(t,0),1)*(len(K)-1); i=min(int(t),len(K)-2); f=t-i; return make(K[i][0]*(1-f)+K[i+1][0]*f,norm(K[i][1]*(1-f)+K[i+1][1]*f),K[i][2])
    return at

# ====================================================================== patterns
def bez(p0,p1,p2,p3,n=64):
    t=np.linspace(0,1,n)[:,None]; p0,p1,p2,p3=map(np.array,(p0,p1,p2,p3)); return (1-t)**3*p0+3*(1-t)**2*t*p1+3*(1-t)*t*t*p2+t**3*p3
def poly(*p): return np.array(p,float)
def join(*c): return np.concatenate([c[0]]+[x[1:] for x in c[1:]])
def plen(c): return np.linalg.norm(np.diff(c,axis=0),axis=1).sum()
def resample(c,n):
    d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]; t=np.linspace(0,d[-1],n+1); return np.stack([np.interp(t,d,c[:,k]) for k in range(2)],1)
def flipx(c): return (c*[-1,1])[::-1]

class Panel:
    """A cut piece: curves = ordered [(name, polyline)] counter-clockwise seen from outside. strip=(n rows) makes a regular grid from curves[0] (u) and a height."""
    def __init__(s,name,curves=None,strip=None,part=0,shrink=None,lines=(),grade=None): s.name,s.curves,s.strip,s.part,s.shrink,s.lines=name,curves,strip,part,shrink,lines; s.off=np.zeros(2); s.grade=grade
class Pattern:
    def __init__(s): s.panels=[]; s.sew=[]; s.styles={}
    def add(s,p): s.panels.append(p); return p
    def p(s,n): return next(x for x in s.panels if x.name==n)

class Mesh:
    """One resolution of a pattern: panel vertices (uv, panel id), triangles, and the merged geometry vertices they map to."""
def build(pt,h,hs=None):
    M=Mesh(); M.names=[p.name for p in pt.panels]; uv=[];pid=[];tri=[];tp=[];curve={};shr=[];off=0; hs=hs or h; cnt={}
    lens={(p.name,n):plen(c) for p in pt.panels if p.curves for n,c in p.curves}
    # sewn curves get the same number of segments
    grp={}; 
    def root(k):
        while grp.get(k,k)!=k: k=grp[k]
        return k
    for a,b,_ in pt.sew:
        if isinstance(a,list) or isinstance(b,list): continue
        grp[root(a)]=root(b)
    mx=defaultdict(float)
    for k,l in lens.items(): mx[root(k)]=max(mx[root(k)],l)
    hc=getattr(pt,'h_curve',{}) if hs==1 else {}; hr=defaultdict(lambda:h)
    for k in lens: hr[root(k)]=min(hr[root(k)],hc.get(k,hc.get(k[1],h)))
    n_of=lambda k:max(2,int(round(mx[root(k)]/hr[root(k)])))
    for i,p in enumerate(pt.panels):
        if p.strip: continue
        B=[];
        for n,c in p.curves:
            q=resample(c,n_of((p.name,n))); curve[(p.name,n)]=off+len(B)+np.arange(len(q)); B.extend(q[:-1])
        B=np.array(B); nb_=len(B)
        for k,v in curve.items():
            if k[0]==p.name: v[v==off+nb_]=off
        lo,hi=B.min(0),B.max(0)
        if hc: X=poisson(p,B,lo,hi,h,lambda n:hr[root((p.name,n))])
        else: gx=np.arange(lo[0],hi[0]+h,h); gy=np.arange(lo[1],hi[1]+h,h*.8660254); X=np.array([(x+(j%2)*h/2,y) for j,y in enumerate(gy) for x in gx]); X=X[inside(B,X)]; d=segdist(np.r_[B,B[:1]],X)[0]; X=X[d>.62*h]
        Q=np.r_[B,X]; T=Delaunay(Q).simplices; c=Q[T].mean(1); ok=inside(B,c); a=cr2(Q[T[:,1]]-Q[T[:,0]],Q[T[:,2]]-Q[T[:,0]]); T=T[ok&(np.abs(a)>1e-9)]; a=a[ok&(np.abs(a)>1e-9)]; T[a<0]=T[a<0][:,::-1]
        # relax interior points a little for even triangles
        E=np.unique(np.sort(np.concatenate([T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]]),1),axis=0)
        for _ in range(20 if hc else 8):
            S=np.zeros_like(Q); c=np.zeros(len(Q)); np.add.at(S,E[:,0],Q[E[:,1]]); np.add.at(S,E[:,1],Q[E[:,0]]); np.add.at(c,E[:,0],1); np.add.at(c,E[:,1],1); R=S/np.maximum(c,1)[:,None]; Q[nb_:]=.5*Q[nb_:]+.5*R[nb_:]
        uv.append(Q); pid.append(np.full(len(Q),i)); tri.append(T+off); tp.append(np.full(len(T),i)); shr.append(np.ones(len(Q))); off+=len(Q)
    for i,p in enumerate(pt.panels):
        if not p.strip: continue
        # strip: sewn along edge v=0 to a chain of curves; rows of heights in p.strip['rows'](h)
        st=p.strip; chain=[]
        for a,rev in st['along']:
            c=curve[a]; c=c[::-1] if rev else c; chain.extend(c if not chain else c[1:])
        nx=len(chain); L=st['length']; H=st['height']; ny=max(3,int(round(abs(H)/hs)))+1; u=st.get('u0',0)+np.linspace(0,L,nx); v=np.linspace(0,H,ny)
        U,V=np.meshgrid(u,v); Q=np.stack([U.ravel(),V.ravel()],1); Q=st['warp'](Q) if 'warp' in st else Q; I=np.arange(nx*ny).reshape(ny,nx); T=[]
        for r in range(ny-1):
            for k in range(nx-1):
                a,b,c,d=I[r,k],I[r,k+1],I[r+1,k+1],I[r+1,k]; 
                if H<0: a,b,c,d=d,c,b,a
                T+=[(a,b,c),(a,c,d)] if (r+k)%2 else [(a,b,d),(b,c,d)]
        curve[(p.name,'seam')]=off+I[0]; curve[(p.name,'free')]=off+I[-1]; curve[(p.name,'start')]=off+I[:,0]; curve[(p.name,'end')]=off+I[:,-1]; p.grid=(ny,nx); s_=st.get('scale',(1,1)); shr.append(np.interp(np.abs(V.ravel()),[0,abs(H)],s_)); uv.append(Q); pid.append(np.full(len(Q),i)); tri.append(np.array(T)+off); tp.append(np.full(len(T),i)); M.__dict__.setdefault('strips',{})[p.name]=(off,ny,nx,np.array(chain)); off+=len(Q)
    M.uv=np.concatenate(uv); M.pid=np.concatenate(pid); M.tri=np.concatenate(tri); M.tp=np.concatenate(tp); M.curve=curve; M.shr=np.concatenate(shr); n=len(M.uv)
    up=np.arange(n)
    def fd(i):
        while up[i]!=i: up[i]=up[up[i]]; i=up[i]
        return i
    for a,b,rev in pt.sew:
        x,y=curve[a],curve[b]; y=y[::-1] if rev else y; assert len(x)==len(y),(a,b,len(x),len(y))
        for i,j in zip(x,y): up[fd(i)]=fd(j)
    for nme,(o,ny,nx,ch) in getattr(M,'strips',{}).items():
        for i,j in zip(o+np.arange(nx),ch): up[fd(i)]=fd(j)
        if pt.p(nme).strip.get('closed',True):
            for r in range(ny): up[fd(o+r*nx+nx-1)]=fd(o+r*nx)
    r=np.array([fd(i) for i in range(n)]); _,M.g=np.unique(r,return_inverse=True); M.ng=int(M.g.max())+1; M.T=M.g[M.tri]; M.cnt=np.bincount(M.g,minlength=M.ng)
    M.part=np.array([pt.panels[i].part for i in M.tp]); M.crease=getattr(pt,'crease',[]); M.hard=getattr(pt,'hard',None); return M
def poisson(p,B,lo,hi,h,hof):
    """Interior points whose spacing grows from the border's own segment length to h."""
    r=np.random.default_rng(5); X=r.uniform(lo,hi,(int(np.prod(hi-lo)/(h*h)*90),2)); X=X[inside(B,X)]; w=np.full(len(X),h)
    for n,c in p.curves: e=hof(n); d=segdist(c,X)[0]; w=np.minimum(w,e+.22*d)
    d=segdist(np.r_[B,B[:1]],X)[0]; ok=d>.6*w; X,w=X[ok],w[ok]; return X[dart(X,w)]
@nb.njit(cache=True)
def dart(X,w):
    keep=np.zeros(len(X),np.bool_); K=np.empty(len(X),np.int64); n=0
    for i in range(len(X)):
        ok=True; r=.80*w[i]
        for j in range(n-1,-1,-1):
            k=K[j]; a=X[i,0]-X[k,0]; b=X[i,1]-X[k,1]
            if a*a+b*b<r*r: ok=False; break
        if ok: K[n]=i; n+=1; keep[i]=True
    return keep
def inside(poly_,X):
    x,y=X[:,0],X[:,1]; c=np.zeros(len(X),bool); a=poly_; b=np.roll(poly_,-1,0)
    for (x0,y0),(x1,y1) in zip(a,b):
        if y0==y1: continue
        m=((y0>y)!=(y1>y)); c^=m&(x<(x1-x0)*(y-y0)/(y1-y0)+x0)
    return c
def segdist(c,X,extend=False):
    """Distance, arc position and signed side of points X to polyline c."""
    best=np.full(len(X),1e9); al=np.zeros(len(X)); sg=np.zeros(len(X)); s=0
    for k in range(len(c)-1):
        a,b=c[k],c[k+1]; d=b-a; l=np.linalg.norm(d); 
        if l<1e-9: continue
        d=d/l; t=(X-a)@d; lo=-1e9 if extend and k==0 else 0; hi=1e9 if extend and k==len(c)-2 else l; tc=np.clip(t,lo,hi); q=a+tc[:,None]*d; e=np.linalg.norm(X-q,axis=1); m=e<best-1e-12; best[m]=e[m]; al[m]=(s+tc)[m]; sg[m]=((X-a)[:,1]*d[0]-(X-a)[:,0]*d[1])[m]; s+=l
    return best,al,np.where(sg<0,-1.,1.)
def merge_mean(M,X,m=None): m=np.ones(len(X),bool) if m is None else m; S=np.zeros((M.ng,X.shape[1])); np.add.at(S,M.g[m],X[m]); return S/np.maximum(np.bincount(M.g[m],minlength=M.ng),1)[:,None]
def transfer(A_,xa,B_):
    """Geometry positions xa of mesh A_ sampled at the panel vertices of B_ (same pattern, other resolution)."""
    out=np.zeros((len(B_.uv),xa.shape[1])); ua=getattr(A_,'flat',A_.uv)
    for i in np.unique(B_.pid):
        a=np.where(A_.pid==i)[0]; b=np.where(B_.pid==i)[0]; t=A_.tri[A_.tp==i]; w,ti=locate(ua,t,B_.uv[b]); out[b]=(xa[A_.g[t[ti]]]*w[...,None]).sum(1)
    return merge_mean(B_,out)
def locate(uv,T,X):
    """Barycentric coordinates of points in the nearest of the given triangles."""
    c=cKDTree(uv[T].mean(1)); k=min(24,len(T)); _,I=c.query(X,k=k); I=I.reshape(len(X),k); a,b,d=uv[T[I,0]],uv[T[I,1]],uv[T[I,2]]; x=X[:,None]; cr=cr2
    D=cr(b-a,d-a); w1=cr(x-a,d-a)/D; w2=cr(b-a,x-a)/D; w=np.stack([1-w1-w2,w1,w2],-1); j=w.min(-1).argmax(1); r=np.arange(len(X)); w=np.clip(w[r,j],0,None); return w/w.sum(1,keepdims=True),I[r,j]

# ====================================================================== simulation
@nb.njit(cache=True,fastmath=True)
def solve(x,v,w,ei,el,es,ec,bi,bk,ba,pi,pt,cp,cn,gap,cp2,cn2,gap2,mu,n,dt,g,damp,wind):
    """n XPBD substeps. e*: edges (rest length, stretch and squash compliance); b*: hinges; pi, pt: self-contact pairs, thickness by vertex; cp/cn: nearest body point and normal, cp2/cn2 the same on the other part of the body."""
    N=len(x); p=np.empty_like(x); idt2=1./(dt*dt)
    for it in range(n):
        for i in range(N):
            if w[i]==0.:
                p[i]=x[i]; continue
            for k in range(3): p[i,k]=x[i,k]; 
            v[i,1]-=g*dt
            for k in range(3): v[i,k]*=damp; x[i,k]+=v[i,k]*dt
        for q in range(len(ei)):
            a=ei[q,0]; b=ei[q,1]; d0=x[a,0]-x[b,0]; d1=x[a,1]-x[b,1]; d2=x[a,2]-x[b,2]; l=np.sqrt(d0*d0+d1*d1+d2*d2)+1e-12; c=l-el[q]; al=(es[q] if c>0 else ec[q])*idt2; W=w[a]+w[b]+al
            if W==0.: continue
            s=-c/(W*l); s*=1.; d0*=s; d1*=s; d2*=s; x[a,0]+=w[a]*d0; x[a,1]+=w[a]*d1; x[a,2]+=w[a]*d2; x[b,0]-=w[b]*d0; x[b,1]-=w[b]*d1; x[b,2]-=w[b]*d2
        for q in range(len(bi)):
            b0=0.;b1=0.;b2=0.;W=ba[q]*idt2
            for k in range(4):
                i=bi[q,k]; c=bk[q,k]; b0+=c*x[i,0]; b1+=c*x[i,1]; b2+=c*x[i,2]; W+=w[i]*c*c
            s=-1./W
            for k in range(4):
                i=bi[q,k]; c=bk[q,k]*s*w[i]; x[i,0]+=c*b0; x[i,1]+=c*b1; x[i,2]+=c*b2
        for q in range(len(pi)):
            a=pi[q,0]; b=pi[q,1]; pd=min(pt[a],pt[b]); d0=x[a,0]-x[b,0]; d1=x[a,1]-x[b,1]; d2=x[a,2]-x[b,2]; l2=d0*d0+d1*d1+d2*d2
            if l2<pd*pd:
                l=np.sqrt(l2)+1e-9; W=w[a]+w[b]
                if W>0.: s=(pd-l)/(W*l)*.5; d0*=s;d1*=s;d2*=s; x[a,0]+=w[a]*d0; x[a,1]+=w[a]*d1; x[a,2]+=w[a]*d2; x[b,0]-=w[b]*d0; x[b,1]-=w[b]*d1; x[b,2]-=w[b]*d2
        for i in range(N):
            if w[i]==0.: continue
            d=(x[i,0]-cp2[i,0])*cn2[i,0]+(x[i,1]-cp2[i,1])*cn2[i,1]+(x[i,2]-cp2[i,2])*cn2[i,2]-gap2[i]
            if d<0.:
                m=min(-d,.004)
                for k in range(3): x[i,k]+=m*cn2[i,k]
            d=(x[i,0]-cp[i,0])*cn[i,0]+(x[i,1]-cp[i,1])*cn[i,1]+(x[i,2]-cp[i,2])*cn[i,2]-gap[i]
            if d<0.:
                m=min(-d,.004); 
                for k in range(3): x[i,k]+=m*cn[i,k]
                t0=x[i,0]-p[i,0];t1=x[i,1]-p[i,1];t2=x[i,2]-p[i,2]; tn=t0*cn[i,0]+t1*cn[i,1]+t2*cn[i,2]; t0-=tn*cn[i,0];t1-=tn*cn[i,1];t2-=tn*cn[i,2]; l=np.sqrt(t0*t0+t1*t1+t2*t2)+1e-12; f=min(1.,mu*(-d)/l); x[i,0]-=t0*f; x[i,1]-=t1*f; x[i,2]-=t2*f
        for i in range(N):
            if w[i]==0.: 
                for k in range(3): v[i,k]=0.
                continue
            s=0.
            for k in range(3): v[i,k]=(x[i,k]-p[i,k])/dt; s+=v[i,k]*v[i,k]
            if s>wind*wind:
                s=wind/np.sqrt(s)
                for k in range(3): v[i,k]*=s
def topo(M):
    """Unique edges per panel with rest lengths, and hinges (possibly across seams) with their bending coefficients from rest lengths alone."""
    uv,sh=M.uv,M.shr; E=np.concatenate([M.tri[:,[0,1]],M.tri[:,[1,2]],M.tri[:,[2,0]]]); d=uv[E[:,0]]-uv[E[:,1]]; d=np.stack([d[:,0]*(sh[E[:,0]]+sh[E[:,1]])/2,d[:,1]],1); L=np.linalg.norm(d,axis=1); G=np.sort(M.g[E],1); T3=np.concatenate([M.tri[:,2],M.tri[:,0],M.tri[:,1]]); tid=np.tile(np.arange(len(M.tri)),3)
    key=G[:,0]*M.ng+G[:,1]; o=np.argsort(key,kind='stable'); key,G,L,tid,T3,E=key[o],G[o],L[o],tid[o],T3[o],E[o]; first=np.r_[True,key[1:]!=key[:-1]]; idx=np.cumsum(first)-1; n=idx[-1]+1; l=np.zeros(n); c=np.zeros(n); np.add.at(l,idx,L); np.add.at(c,idx,1); l/=c; EG=G[first]
    el=lambda i,j:np.linalg.norm(np.stack([(uv[i,0]-uv[j,0])*(sh[i]+sh[j])/2,uv[i,1]-uv[j,1]],1),axis=1)
    s=np.where(first)[0]; pair=s[c==2]; a,b=pair,pair+1; x0,x1=G[a,0],G[a,1]; l0=l[c==2]
    # triangle a: edge (x0,x1), apex t; lengths to x0 and x1
    def side(q):
        e=E[q]; sw=M.g[e[:,0]]!=G[q,0]; p0=np.where(sw,e[:,1],e[:,0]); p1=np.where(sw,e[:,0],e[:,1]); t=T3[q]; return t,el(p0,t),el(p1,t)
    ta,a0,a1=side(a); tb,b0,b1=side(b)
    def ar(p,q,r): s=(p+q+r)/2; return np.sqrt(np.maximum(s*(s-p)*(s-q)*(s-r),1e-14))
    Aa,Ab=ar(l0,a0,a1),ar(l0,b0,b1); cot=lambda opp,p,q,A_:(p*p+q*q-opp*opp)/(4*A_)
    c01=cot(a1,l0,a0,Aa); c02=cot(b1,l0,b0,Ab); c03=cot(a0,l0,a1,Aa); c04=cot(b0,l0,b1,Ab)   # corner angles at x0 (a,b) and x1 (a,b)
    K=np.stack([c03+c04,c01+c02,-c01-c03,-c02-c04],1); H=np.stack([x0,x1,M.g[ta],M.g[tb]],1); return EG,l,H,K,(Aa+Ab)/3,tid[s],tid[a]
def vmass(M,rho):
    a=np.abs(cr2(M.uv[M.tri[:,1]]-M.uv[M.tri[:,0]],M.uv[M.tri[:,2]]-M.uv[M.tri[:,0]]))/2*rho[M.tp]; m=np.zeros(M.ng)
    for k in range(3): np.add.at(m,M.T[:,k],a/3)
    return m
def blocks(r,n,k=48):
    """Random order inside short runs, and of the runs: no direction is preferred, yet neighbours stay together in memory."""
    a=np.arange(n); b=[r.permutation(a[i:i+k]) for i in range(0,n,k)]; return np.concatenate([b[i] for i in r.permutation(len(b))])
class Cloth:
    """Simulation state for one resolution. fab: per panel dict(rho kg/m2, stretch, squash compliance m/N-ish, bend N m)."""
    def __init__(s,M,x,fabs,gap,thick=.0045):
        s.M=M; s.x=x.copy(); s.v=np.zeros_like(x); s.thick=thick; EG,l,H,K,ar,te,th=topo(M); r=np.random.default_rng(3); rho=np.array([f['rho'] for f in fabs]); m=vmass(M,rho); s.w=1/m; f=lambda k,t:np.array([q[k] for q in fabs])[M.tp[t]]
        o=blocks(r,len(EG)); s.ei=EG[o].astype(np.int64); s.el=l[o]; s.es=f('stretch',te)[o]; s.ec=f('squash',te)[o]; keep=np.ones(len(H),bool)
        for c in getattr(M,'crease',[]): on=np.zeros(M.ng,bool); on[M.g[M.curve[c]]]=True; keep&=~(on[H[:,0]]&on[H[:,1]])
        H,K,ar,th=H[keep],K[keep],ar[keep],th[keep]; ba=ar/f('bend',th)/(M.hard(M)[H].min(1) if M.hard else 1.); o=blocks(r,len(H)); s.bi=H[o].astype(np.int64); s.bk=K[o]; s.ba=ba[o]
        s.gap=np.zeros(M.ng); gp=np.array(gap)[M.pid]; np.maximum.at(s.gap,M.g,gp); s.pairs=np.zeros((0,2),np.int64); nr=np.concatenate([EG,H[:,2:4]]); nr=np.sort(nr,1); s.adj=np.unique(nr[:,0]*M.ng+nr[:,1]); sl=np.array([p.startswith(('sleeve','cuff')) for p in M.names])[M.pid]; s.arm=np.ones(M.ng,bool); s.arm[M.g[~sl]]=False; s.pull=s.cling=None
    def contacts(s):
        q=cKDTree(s.x).query_pairs(s.thick*2.2,output_type='ndarray'); 
        if len(q): q=np.sort(q,1); k=q[:,0]*s.M.ng+q[:,1]; q=q[~np.isin(k,s.adj)]; 
        if len(q): # neighbours on the same flat piece are not contacts
            d=s.rest(q); q=q[d>s.thick*2.6]
        s.pairs=q.astype(np.int64).reshape(-1,2)
    def rest(s,q):
        if not hasattr(s,'ruv'): s.ruv=np.zeros((s.M.ng,2)); s.rp=np.zeros(s.M.ng,int); s.ruv[s.M.g]=s.M.uv; s.rp[s.M.g]=s.M.pid
        d=np.linalg.norm(s.ruv[q[:,0]]-s.ruv[q[:,1]],axis=1); return np.where(s.rp[q[:,0]]==s.rp[q[:,1]],d,1.) if True else d
    def run(s,col,T,dt=1/8000,g=9.8,drag=8.,mu=.35,near=1/280,selfc=True,wind=3.,gapk=1.):
        """T seconds. The step has to be this short: a longer one leaves the cloth stretchy like rubber, and what can shrink never folds. drag: how fast swinging dies down, 1/s. col: Collider, or f(0..1) for a moving body."""
        n=int(round(T/dt)); every=max(1,int(round(near/dt))); damp=float(np.exp(-drag*dt))
        for i in range(0,n,every):
            c=col(i/n) if callable(col) else col; cp,cn,cp2,cn2=c.both(s.x,s.arm); r=((s.x-cp)*cn).sum(1)+((s.x-cp2)*cn2).sum(1); f=np.clip(r/(s.gap*gapk+.0015+s.thick),.1,1)      # where arm and trunk nearly touch, all layers get thinner
            if selfc and i%(every*3)==0: s.contacts()
            solve(s.x,s.v,s.w,s.ei,s.el,s.es,s.ec,s.bi,s.bk,s.ba,s.pairs if selfc else s.pairs[:0],s.thick*f,cp,cn,s.gap*gapk*f,cp2,cn2,.0015*f,mu,min(every,n-i),dt,g,damp,wind)
            if s.cling is not None: s.v[:,2]-=s.cling*dt*min(every,n-i)
            if s.pull: s.v[:,1]-=s.pull[0]*np.clip((s.x[:,1]-s.pull[1])/.015,0,1)*dt*min(every,n-i)
            if not np.isfinite(s.x).all(): raise SystemExit('simulation blew up')
        return s

# ====================================================================== preview (quick z-buffer picture)
@nb.njit(cache=True)
def zraster(S,T,C,w,h,img,zb):
    for t in range(len(T)):
        a=S[T[t,0]];b=S[T[t,1]];c=S[T[t,2]]; x0=max(0,int(min(a[0],b[0],c[0])));x1=min(w-1,int(max(a[0],b[0],c[0]))+1);y0=max(0,int(min(a[1],b[1],c[1])));y1=min(h-1,int(max(a[1],b[1],c[1]))+1); D=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
        if abs(D)<1e-12: continue
        for y in range(y0,y1+1):
            for x in range(x0,x1+1):
                px=x+.5;py=y+.5; u=((px-a[0])*(c[1]-a[1])-(py-a[1])*(c[0]-a[0]))/D; v=((b[0]-a[0])*(py-a[1])-(b[1]-a[1])*(px-a[0]))/D
                if u<0 or v<0 or u+v>1: continue
                z=a[2]*(1-u-v)+b[2]*u+c[2]*v
                if z>zb[y,x]:
                    zb[y,x]=z
                    for k in range(img.shape[2]): img[y,x,k]=C[T[t,0],k]*(1-u-v)+C[T[t,1],k]*u+C[T[t,2],k]*v
def vnormals(X,T):
    n=np.zeros_like(X); f=np.cross(X[T[:,1]]-X[T[:,0]],X[T[:,2]]-X[T[:,0]])
    for k in range(3): np.add.at(n,T[:,k],f)
    return norm(n)
def preview(path,objs,yaw=20,c=(0,1.2,0),size=.9,w=700,h=800):
    """objs: [(X,T,rgb)]"""
    from PIL import Image
    a=np.radians(yaw); R=np.array([[np.cos(a),0,-np.sin(a)],[0,1,0],[np.sin(a),0,np.cos(a)]]); img=np.full((h,w,3),.12); zb=np.full((h,w),-1e9); L1=norm(np.array([.6,.55,.6])); L2=norm(np.array([-.8,.2,.4]))
    for X,T,rgb in objs:
        N=vnormals(X,T)@R.T; Y=(X-np.array(c))@R.T; k=h/size; S=np.stack([w/2+Y[:,0]*k,h/2-Y[:,1]*k,Y[:,2]],1); C=np.array(rgb)*(.18+.75*np.clip(N@L1,0,1)+.3*np.clip(N@L2,0,1))[:,None]; zraster(S,T.astype(np.int64),C,w,h,img,zb)
    Image.fromarray((np.clip(img,0,1)**(1/2.2)*255).astype(np.uint8)).save(path)

# ====================================================================== garment patterns (metres; y = height on the body, x to the wearer's left on the front)
JERSEY,RIB=0,1                                  # material slots, see src/materials/cloth.js
SW=dict(rho=.32,stretch=1.5e-3,squash=3e-3,bend=2.6e-5); RB=dict(rho=.45,stretch=4e-3,squash=4e-3,bend=7e-5)   # kg/m2; give of one mesh edge in m/N when pulled and when pushed; bending stiffness in Nm
def top_pattern(o):
    """Set-in sleeve top. o: dimensions, see SWEAT."""
    pt=Pattern(); W,yH,yU=o['w'],o['hem'],o['under']; hx,hy=o['hps']; tx,ty=o['tip']; ax=o['arm_x']; wh=o.get('w_hem',W)
    def body_panel(neck,dy,back):
        s0=poly([hx,hy+dy],[tx,ty+dy]); armh=join(bez([W,yU],[W-.42*(W-ax),yU+.005],[ax,yU+.05],[ax,yU+.115],40),bez([ax,yU+.115],[ax,yU+.16],[tx-.006,ty+dy-.05],[tx,ty+dy],40)); side=bez([wh,yH],[wh+.3*(W-wh),yH+.1],[W,yU-.12],[W,yU],24); hem=poly([-wh,yH],[wh,yH]); nk=join(neck,flipx(neck))
        L,R=('R','L') if back else ('L','R')
        return [('hem',hem),('side'+L,side),('arm'+L,armh),('sh'+L,s0[::-1]),('neck',nk),('sh'+R,flipx(s0[::-1])),('arm'+R,flipx(armh)),('side'+R,flipx(side))]
    nf,nb_=o['neck_f'],o['neck_b']; ox=o.get('open',(0,0))[0]; fn=bez([hx,hy],[hx-.004,hy-.45*(hy-nf)],[ox+(hx-ox)*.62,nf],[ox,nf],48); bn=bez([hx,hy+o['back_dy']],[hx-.012,nb_+.004],[hx*.6,nb_],[0,nb_],48)
    fc=body_panel(fn,0,False)
    if ox: sl=bez([ox,nf],[ox*.9,nf-.3*o['open'][1]],[.004,nf-.8*o['open'][1]],[0,nf-o['open'][1]],16); j=[n for n,_ in fc].index('neck'); fc[j:j+1]=[('neckL',fn),('slitL',sl),('slitR',flipx(sl)),('neckR',flipx(fn))]
    bc=body_panel(bn,o['back_dy'],True)
    if o.get('hood'):
        for c_,a_,b_,q_ in ((fc,'neckL','neckR',fn),(bc,'neckR','neckL',bn)): j=[n for n,_ in c_].index('neck'); c_[j:j+1]=[(a_,q_),(b_,flipx(q_))]
    F=pt.add(Panel('front',fc)); Bk=pt.add(Panel('back',bc))
    for s in 'LR': pt.sew+=[(('front','side'+s),('back','side'+s),True),(('front','sh'+s),('back','sh'+s),True)]
    al=plen(dict(F.curves)['armL']); bl=plen(dict(Bk.curves)['armL']); bw,L,ww=o['bicep']/2,o['sleeve'],o['wrist']/2; want=(al+bl)/2*o.get('cap_ease',1.01)
    cap=lambda h:bez([bw,-h],[bw*.62,-h*.96],[bw*.45,0],[0,0],48); lo,hi=.02,.3
    for _ in range(40): m=(lo+hi)/2; lo,hi=(m,hi) if plen(cap(m))<want else (lo,m)
    h=o['cap_h']=lo; o['_cap']=h; under=bez([ww,-L],[ww+.15*(bw-ww),-L+.3*(L-h)],[bw-.25*(bw-ww),-h-.3*(L-h)],[bw,-h],32) if L>.3 else poly([ww,-L],[bw,-h])
    for s in 'LR':
        c=cap(h); pt.add(Panel('sleeve'+s,[('wrist',poly([-ww,-L],[ww,-L])),('under1',under),('cap1',c),('cap2',flipx(c)),('under2',flipx(under))])); n='sleeve'+s
        pt.sew+=[((n,'under1'),(n,'under2'),True)]
        if s=='L': pt.sew+=[((n,'cap1'),('back','armL'),True),((n,'cap2'),('front','armL'),True)]
        else: pt.sew+=[((n,'cap1'),('front','armR'),True),((n,'cap2'),('back','armR'),True)]
    if o.get('hem_rib'):
        hr=o['hem_rib']; k=hr['len']/(4*wh); pt.add(Panel('hemrib',strip=dict(along=[(('front','hem'),False),(('back','hem'),False)],length=4*wh,height=-hr['h'],scale=(min(1,k*1.12),k)),part=RIB))
    if o.get('cuff'):
        cf=o['cuff']; k=cf['len']/(2*ww)
        for s in 'LR': pt.add(Panel('cuff'+s,strip=dict(along=[(('sleeve'+s,'wrist'),False)],length=2*ww,height=-cf['h'],scale=(min(1,k*1.15),k)),part=RIB))
    if o.get('collar'):
        c=o['collar']; nl=2*plen(fn)+2*plen(bn); o['_neck_len']=nl; pt.add(Panel('collar',strip=dict(along=[(('front','neck'),True),(('back','neck'),True)],length=nl,height=c['h'],scale=c['scale'],closed=True),part=RIB))
    if o.get('hood'):
        c=o['hood']; lf,lb,H,Wt=plen(fn),plen(bn),c['h'],c['w']; o['_neck_len']=2*(lf+lb); q=join(bez([0,0],[.04,-.012],[lf-.05,-.004],[lf,0],24)); q*=np.array([lf/plen(q),1]); r_=bez([lf,0],[lf+.05,.004],[lf+lb-.03,.016],[lf+lb,.018],24); W0=r_[-1,0]
        cs=join(bez([W0,.018],[W0+.012,.1],[Wt+.02,.16],[Wt,.24],24),bez([Wt,.24],[Wt-.025,H-.012],[Wt-.10,H+.004],[.012,H-.004],32)); op_=bez([.012,H-.004],[.014,.24],[.006,.1],[0,0],32); hc_=[('nf',q),('nb',r_),('cs',cs),('open',op_)]
        for s_ in 'LR':
            pt.add(Panel('hood'+s_,hc_ if s_=='L' else [(n,flipx(k)) for n,k in hc_[::-1]],part=c.get('part',0))); pt.sew+=[(('hood'+s_,'nf'),('front','neck'+s_),True),(('hood'+s_,'nb'),('back','neck'+s_),True)]
        pt.sew+=[(('hoodL','cs'),('hoodR','cs'),True)]; o['_hood']=(lf,lb)
    if o.get('stand'):
        c=o['stand']; nl=2*plen(fn)+2*plen(bn); o['_neck_len']=nl; al_=[(('front','neckL'),True),(('back','neck'),True),(('front','neckR'),True)]; pt.add(Panel('stand',strip=dict(along=al_,length=nl,height=c['h'],scale=c['scale'],closed=False,profile=[(0,0),(.001,.8),(.004,1.),(c['h']*.5,1.),(c['h']-.0015,1.)]),part=2))
        lf=o['leaf']; H=lf['h']; pt_=lf['point']; def_w=lambda Q:np.c_[Q[:,0]+np.sign(Q[:,0]/nl-.5)*np.abs(2*Q[:,0]/nl-1)**14*lf['lean']*Q[:,1]/H, Q[:,1]*(1+(pt_/H-1)*np.abs(2*Q[:,0]/nl-1)**3.2)]
        pt.add(Panel('leaf',strip=dict(along=[(('stand','free'),False)],length=nl,height=H,scale=lf['scale'],closed=False,flip=True,warp=def_w,profile=[(0,0),(.0012,.6),(.004,1.),(H*.35,1.),(H*.7,1.),(H-.003,1.)]),part=2)); pt.crease=[('stand','free')]
    pt.o=o; return pt
SWEAT=dict(w=.272,w_hem=.268,hem=.878,under=1.216,hps=(.101,1.479),tip=(.221,1.446),arm_x=.206,neck_f=1.383,neck_b=1.452,back_dy=-.004,bicep=.385,sleeve=.512,wrist=.225,hem_rib=dict(h=.062,len=.95),cuff=dict(h=.062,len=.185),collar=dict(h=.033,scale=(.985,.845)))

ARM_UP=np.radians(38)
def raised(B,a): return {'left_shoulder':[0,0,a*.25],'left_arm':[0,0,a*.75],'right_shoulder':[0,0,-a*.25],'right_arm':[0,0,-a*.75]}
def place_top(pt,M,B,P,T):
    """First 3D position of every panel vertex, around the body with raised arms (P posed body, T joint matrices)."""
    o=pt.o; X=np.zeros((len(M.uv),3)); yU,yH=o['under'],o['hem']; hx,hy=o['hps']; tx,ty=o['tip']; xf=lambda j:(T[j]@np.r_[B.J[j],1])[:3]
    def torso(x,y,front):
        ysh=np.interp(np.abs(x),[hx,tx],[hy,ty]); t=np.clip((y-yU)/(ysh+.0-yU),0,1); half=np.interp(y,[yH,yU],[o.get('w_hem',o['w']),o['w']]); a=1.1*half/(np.pi*.5*np.sqrt((1+.72**2)/2)); b=a*.72; ang=np.clip(x/half,-1,1)*np.pi/2; ex,ez=a*np.sin(ang),b*np.cos(ang); f=smooth(0,1,t); zf=np.sqrt(np.clip(1-t**2.2,0,1)); X=ex*(1-f)+x*f; Z=ez*zf*(1-f)+f*.115*zf
        sg=1 if front else -1; return np.stack([X*sg,y+.03+.02*t,Z*sg+.03],1)
    for i,p in enumerate(pt.panels):
        m=M.pid==i; u=M.uv[m]
        if p.name=='front': X[m]=torso(u[:,0],u[:,1],True)
        elif p.name=='back': X[m]=torso(u[:,0],u[:,1],False)
        elif p.name.startswith('sleeve'):
            L=p.name[-1]=='L'; ja,je,jh=(9,10,11) if L else (13,14,15); a,e,h=xf(ja),xf(je),xf(jh); d0=norm(e-a); d1=norm(h-e); out=norm(np.cross(np.array([0,0,1.]),d0) if L else np.cross(d0,np.array([0,0,1.]))); bw,ww,hc,SL=o['bicep']/2,o['wrist']/2,o['_cap'],o['sleeve']; l0=np.linalg.norm(e-a); sq=min(1.,(l0+np.linalg.norm(h-e)+.012)/(SL+o.get('cuff',{'h':0})['h'])); s=(-u[:,1]+.02)*sq; ax=np.where((s<l0)[:,None],a+s[:,None]*d0,e+(s-l0)[:,None]*d1); w=np.where(s<hc,bw,np.interp(s/sq,[hc,SL],[bw,ww])); r=1.2*w/np.pi; phi=u[:,0]/w*np.pi; v=-d0; eu=np.cross(v,out); X[m]=ax+r[:,None]*(np.cos(phi)[:,None]*out+np.sin(phi)[:,None]*eu)+out*.012
        elif p.name.startswith('cuff'):
            L=p.name[-1]=='L'; je,jh=(10,11) if L else (14,15); ja=je-1; a,e,h=xf(ja),xf(je),xf(jh); d0=norm(e-a);d1=norm(h-e); out=norm(np.cross(np.array([0,0,1.]),d0) if L else np.cross(d0,np.array([0,0,1.]))); w=o['wrist']/2; sq=min(1.,(np.linalg.norm(e-a)+np.linalg.norm(h-e)+.012)/(o['sleeve']+o['cuff']['h'])); s=(o['sleeve']+.02-u[:,1])*sq-np.linalg.norm(e-a); eu=np.cross(-d0,out); phi=(u[:,0]/w-1)*np.pi; r=w/np.pi; X[m]=e+s[:,None]*d1+r*(np.cos(phi)[:,None]*out+np.sin(phi)[:,None]*eu)+out*.012
        elif p.name=='hemrib':
            w=o.get('w_hem',o['w']); fr=u[:,0]<=2*w; y=np.full(len(u),yH); A1=torso(u[:,0]-w,y,True); A2=torso(u[:,0]-3*w,y,False); X[m]=np.where(fr[:,None],A1,A2)+np.c_[0*u[:,0],u[:,1],0*u[:,0]]
        elif p.name=='collar':
            off,ny,nx,ch=M.strips['collar']; sm=np.zeros((M.ng,3)); 
            base=X[ch]; g=merge_mean(M,X,~m)[M.g[ch]]; c=g[:-1].mean(0); inn=(c-g)*[1,0,1]; inn=norm(inn); k=np.arange(len(u))%nx; X[m]=g[k]+np.abs(u[:,1])[:,None]*(inn[k]*.55+np.array([0,.75,0]))
        elif p.name.startswith('hood'):
            # shaped like a worn hood, then tipped backwards about the nape: a bag with its opening upwards, which gravity settles on the back
            sg=1 if p.name[-1]=='L' else -1; lf,lb=o['_hood']; H,Wt=o['hood']['h'],o['hood']['w']; kf,kb=(M.curve[(k,'neck'+p.name[-1])] for k in('front','back')); base=merge_mean(M,X,np.isin(M.pid,[k for k,z in enumerate(pt.panels) if z.name in('front','back')])); a_=base[M.g[kf]]; b_=base[M.g[kb]]
            if a_[0,2]<a_[-1,2]: a_=a_[::-1]
            if b_[0,2]<b_[-1,2]: b_=b_[::-1]
            N_=np.r_[a_,b_[1:]]; l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(N_,axis=0),axis=1))]; ux,uy=np.abs(u[:,0]),np.maximum(u[:,1],0); cs=M.uv[M.curve[(p.name,'cs')]]; cs=np.abs(cs[np.argsort(cs[:,1])]); wx=np.interp(uy,cs[:,1],cs[:,0]); q_=np.clip(ux/np.maximum(wx,.012),0,1); P0=np.stack([np.interp(q_*l[-1],l,N_[:,k]) for k in range(3)],1)
            S_=np.stack([sg*.115*np.sqrt(np.clip(1-q_**2.4,0,1))*np.sqrt(np.clip(1-(uy/H)**6,0,1)),uy,.10-ux*.85],1); th=np.radians(o['hood'].get('tip',82))*smooth(.015,.10,uy); Y_=S_[:,1]-.02; Z_=S_[:,2]+.055; S_=np.stack([S_[:,0],1.535+Y_*np.cos(th)+Z_*np.sin(th),-.085-Y_*np.sin(th)+Z_*np.cos(th)],1); k=smooth(0,.07,uy)[:,None]; X[m]=(P0+np.c_[0*uy,np.minimum(uy,.07),0*uy])*(1-k)+S_*k
        elif p.name in('stand','leaf'):
            off,ny,nx,ch=M.strips[p.name]; g=merge_mean(M,X,(M.pid<i)&(np.isin(M.pid,[k for k,z in enumerate(pt.panels) if z.name!='leaf'])))[M.g[ch]]; k=np.arange(len(u))%nx; c=np.array([0,0,-.005]); ou=norm((g-c)*[1,0,1])
            if p.name=='stand': X[m]=g[k]+np.abs(u[:,1])[:,None]*(np.array([0,.97,0])-ou[k]*.22)
            else: h_=np.abs(u[:,1])[:,None]; X[m]=g[k]+ou[k]*(np.minimum(h_,.008)*1.3+np.maximum(h_-.008,0)*.75)-np.array([0,1,0])*np.maximum(h_-.006,0)*.62
    return merge_mean(M,X)
def turned(pt,M,cut):
    """The same mesh cut for a woman: panel coordinates pass through cut(panel, uv), the topology stays."""
    W=copy.copy(M); W.uv=M.uv.copy(); W.flat=M.uv      # flat: the coordinates before the cut, in which meshes of different resolution match
    for i,p in enumerate(pt.panels): m=M.pid==i; W.uv[m]=cut(p,M.uv[m])
    return W
def layered(l,woman):
    """What is worn underneath, as points and normals. Inner sides of folds are left out: they would hold on to the cloth above and swallow it; so are upper edges, on which it would pile up."""
    p,n=(l['pF'],l['nF']) if woman else (l['p'],l['n']); t=cKDTree(p); m=norm(n[t.query(p,k=40,workers=2)[1]].sum(1)); k=((n*m).sum(1)>.5)&(n[:,1]<.5); return p[k],n[k]
def refine(pt,A_,x,h,cut):
    """The settled sheet on a finer mesh of the same pattern."""
    N=build(pt,h); W=turned(pt,N,cut) if cut else N; y=transfer(A_,x,N); return W,y
def sim_top(pt,B,fabs,gap,cut=None,h=(.014,.0090,.0046),layers=(),log='',thick=.0040,hang=1.,bend=.35,span=(.78,1.54),cling=0.):
    """A top on one body: sewn round raised arms, then the arms come down with bent elbows, straighten, and the cloth hangs out on finer and finer meshes. cut: the woman's version; cling: how strongly a light cloth lies against the front, in g (a wide one stands off like a bell otherwise)."""
    t0=time.time(); layers=[tuple(q[thin(l_[0],.0045)] for q in l_) for l_ in (layered(l,bool(cut)) for l in layers)]; lay=lambda *b:Collider(*(armless(*b) if sleeveless(pt) else b),layers=layers); say=lambda k,C:print(log,k,C.M.ng,round(time.time()-t0),'s speed',round(float(np.linalg.norm(C.v,axis=1).mean()),4),'strain',round(float((np.linalg.norm(C.x[C.ei[:,0]]-C.x[C.ei[:,1]],axis=1)/C.el).std()),4),flush=True)
    def arms(up,el): r=raised(B,ARM_UP*up); r.update(left_elbow=[-el*bend,0,0],right_elbow=[-el*bend,0,0]); return r
    pose=lambda up,el:B.samples(B.pose(arms(up,el))[0],span,1.03 if layers else -9)
    def cloth(M,x,thick):
        """Ribs start as long as what they are sewn to: C.rib(f) tightens them, once the garment hangs where it belongs."""
        C=Cloth(M,x,fabs,gap,thick=thick); L=copy.copy(M); L.shr=np.ones_like(M.shr); e0,e1=Cloth(L,x,fabs,gap).el,C.el; C.rib=lambda f:C.__setattr__('el',e0*(1-f)+e1*f); return C
    def tug(C,k):
        """Hands that pull the hem down to where the pattern has it, with k times its weight: without them it stays where it first caught, above the hips, and the back piles up."""
        M=C.M; q=np.zeros(M.ng); y=np.full(M.ng,9.)
        for i,p in enumerate(M.names):
            if p.startswith(('front','back')): m=M.pid==i; m&=M.uv[:,1]<M.uv[m,1].min()+.04; q[M.g[m]]=9.8*k; y[M.g[m]]=M.uv[m,1]
        z=np.zeros(M.ng); m=np.isin(M.pid,[i for i,p in enumerate(M.names) if p.startswith('front')]); z[M.g[m]]=9.8*cling*(1-smooth(1.05,1.22,M.uv[m,1])); C.cling=z; return C
    M=build(pt,h[0]); P,T=B.pose(arms(1,0)); x=place_top(pt,M,B,P,T); W=turned(pt,M,cut) if cut else M; C=cloth(W,x,.007); col0=lay(*pose(1,0)); C.rib(0)
    tug(C,20).run(col0,.35,dt=1/1500,g=0,drag=40,selfc=False,mu=0,wind=1.5); tug(C,14).run(col0,.6,dt=1/3000,drag=9,mu=.02,selfc=False)
    for f in (.35,.7,1.): C.rib(f); C.run(col0,.15,dt=1/3000,drag=12,mu=.05,selfc=False)
    say('sewn',C)
    W,y=refine(pt,M,C.x,h[1],cut); M=W; C=tug(Cloth(W,y,fabs,gap,thick=min(.0055,h[1]*.75)),10); C.run(col0,.1,dt=1/5000,drag=30,mu=.3)
    K=[pose(1-smooth(0,.55,t),smooth(.05,.5,t)*(1-smooth(.55,1,t))) for t in np.linspace(0,1,25)]; C.run(moving(K,lay),1.4,dt=1/5000,drag=9,mu=.08); col=lay(*K[-1]); tug(C,8 if cut else 2).run(col,.5*hang,dt=1/5000,drag=9,mu=.2); say('arms down',C)
    W,y=refine(pt,M,C.x,h[2],cut); M=W; C=tug(Cloth(W,y,fabs,gap,thick=thick),8 if cut else 0); C.run(col,.06,dt=1/8000,drag=40,mu=.4); C.run(col,.45*hang,dt=1/8000,drag=9,mu=.4); C.run(col,.10,dt=1/10000,drag=50,mu=.8); say('hung',C); return C.x
def sim_on(pt,B,fabs,gap,x,cut=None,h=(0,0,.0046),layers=(),log='',thick=.0040,span=(.78,1.54),cling=0.,**_):
    """The drape x taken over to a body that has changed by a centimetre or two (--on): the skin pushes the cloth where it has to go, then it hangs out. Three times as fast as sewing anew, and the folds stay the ones that were chosen."""
    t0=time.time(); M=build(pt,h[2]); W=turned(pt,M,cut) if cut else M; b=B.samples(B.pose({})[0],span,1.03 if layers else -9); col=Collider(*(armless(*b) if sleeveless(pt) else b),layers=[tuple(q[thin(l_[0],.0045)] for q in l_) for l_ in (layered(l,bool(cut)) for l in layers)]); C=Cloth(W,x,fabs,gap,thick=thick)
    z=np.zeros(M.ng); m=np.isin(M.pid,[i for i,p in enumerate(M.names) if p.startswith('front')]); z[M.g[m]]=9.8*cling*(1-smooth(1.05,1.22,M.uv[m,1])); C.cling=z; C.run(col,.15,drag=20,mu=.15); C.run(col,.3,drag=9,mu=.4); C.run(col,.10,dt=1/10000,drag=50,mu=.8); print(log,'taken over',round(time.time()-t0),'s',flush=True); return C.x
def drape(fn,Bs,cut,old=None,only=None):
    """fn(body, cut) on the man's and on the woman's body, side by side. only: 'man' or 'woman', the other is taken from `old`."""
    import multiprocessing as mp; q=mp.get_context('fork'); r=[]
    for b,c in ((Bs[1],None),(Bs[2],cut)):
        if only==('man' if c else 'woman'): r.append(old['xF' if c else 'x']); continue
        a,z=q.Pipe(False); p=q.Process(target=lambda z,b,c:z.send(fn(b,c)),args=(z,b,c)); p.start(); z.close(); r.append((p,a))
    return [k if isinstance(k,np.ndarray) else k[1].recv() for k in r]

# ====================================================================== render mesh
class Out:
    """Collects geometry vertices and render vertices of one garment."""
    def __init__(s): s.P=[];s.src=[];s.n=0; s.rv=[]; s.tri=[]; s.nr=0
def seam_lines(pt,M):
    """Per panel: [(polyline in panel uv, style)] taken from the mesh borders so that the lines sit exactly on the edges."""
    L={}
    for i,p in enumerate(pt.panels):
        l=[]
        if p.curves:
            for n,_ in p.curves: st=pt.styles.get((p.name,n),pt.styles.get(n.rstrip('LR12'),1)); l.append((M.uv[M.curve[(p.name,n)]],st))
            for c,st in p.lines: l.append((np.asarray(c,float),st))
        else:
            v=M.uv[M.curve[(p.name,'seam')]]; f=M.uv[M.curve[(p.name,'free')]]; l=[(v,pt.styles.get((p.name,'seam'),2)),(f,pt.styles.get((p.name,'free'),0))]
        L[i]=l
    return L
def clear_body(B,x,E,deg,least,reach=.022,cls=None):
    """Smoothing draws cloth into round shoulders: lift it to at least `least` off the skin, as a soft swell that carries the layers above along."""
    x=x.copy()
    for turn in range(4):
        f,w,p=closest_body(B,x,cls); n=norm((B.N[f]*w[...,None]).sum(1)); d=x-p; g=(d*n).sum(1); need=np.where((np.linalg.norm(d,axis=1)<.02)&(g<least),least-g,0.); bad=np.where(need>1e-4)[0]
        if not len(bad): break
        t=cKDTree(x[bad]); D,i=t.query(x,k=min(12,len(bad)),distance_upper_bound=reach); D,i=D.reshape(len(x),-1),i.reshape(len(x),-1); v=np.r_[need[bad],0.]; push=(v[i]*(1-np.minimum(D/reach,1)**2)**2).max(1)
        for _ in range(12): S=np.bincount(E[:,0],push[E[:,1]],len(x))+np.bincount(E[:,1],push[E[:,0]],len(x)); push=np.maximum(.5*push+.5*S/deg,need*.6)
        for _ in range(6): S=np.zeros_like(n); np.add.at(S,E[:,0],n[E[:,1]]); np.add.at(S,E[:,1],n[E[:,0]]); n=norm(n+S/deg[:,None])
        x+=n*push[:,None]
    print('   cleared, turns',turn,'left inside',int((need>1e-3).sum()),'worst mm',round(float(need.max())*1e3,2)); return x
def clear_layer(file,x,T,E,deg,least=.0042,most=.0085,woman=False):
    """The same against a garment worn below (points and normals), e.g. trouser hems over laces: a small, wide lift."""
    z=np.load(file); p,n=(z['pF'],z['nF']) if woman else (z['p'],z['n']); t=cKDTree(p); x0=x; x=x.copy(); N=vnormals(x,T)
    for _ in range(4): S=np.zeros_like(N); np.add.at(S,E[:,0],N[E[:,1]]); np.add.at(S,E[:,1],N[E[:,0]]); N=norm(N+S/deg[:,None])
    tot=np.zeros(len(x)); q=np.where(x[:,1]<.2)[0]
    for turn in range(4):
        D,i=t.query(x[q],k=24,distance_upper_bound=.009); ok=np.isfinite(D); i=np.where(ok,i,0); v=x[q][:,None]-p[i]; h=(v*n[i]).sum(-1); side=np.linalg.norm(v-h[...,None]*n[i],axis=-1); ok&=(side<.005)&(h>-.0065)&((n[i]*N[q][:,None]).sum(-1)>.75); need=np.zeros(len(x)); need[q]=np.where(ok,least-h,0).max(1).clip(0)
        if turn==0: print('   over the shoes: points too low',int((need>1e-4).sum()),'worst mm',round(need.max()*1e3,2))
        push=need.copy()
        for _ in range(20): S=np.bincount(E[:,0],push[E[:,1]],len(x))+np.bincount(E[:,1],push[E[:,0]],len(x)); push=np.maximum(.5*push+.5*S/deg,need*.5)
        tot=np.minimum(tot+push,most); x=x0+N*tot[:,None]
    print('   left',round(need.max()*1e3,2),'mm'); return x
def finish(pt,B,M2,x2,o,extra=None):
    """Turns the fine simulated sheet into the exported garment. o: h, fine, thick {part: metres}, map size, id."""
    pt.h_curve=o.get('fine',{}); R=build(pt,o['h'],hs=1); x2[:]=even_seams(pt,M2,x2,o.get('even',{})); N2=vnormals(x2,M2.T); xs=x2.copy(); E=np.unique(np.sort(np.concatenate([M2.T[:,[0,1]],M2.T[:,[1,2]],M2.T[:,[2,0]]]),1),axis=0); deg=np.bincount(E.ravel(),minlength=M2.ng)
    for _ in range(o.get('smooth',3)): S=np.zeros_like(xs); np.add.at(S,E[:,0],xs[E[:,1]]); np.add.at(S,E[:,1],xs[E[:,0]]); xs=.5*xs+.5*S/deg[:,None]
    xs=clear_body(B,even_seams(pt,M2,xs,o.get('even',{})),E,deg,o.get('clear',.0032),cls=np.zeros(len(xs)) if sleeveless(pt) else None); xs=clear_layer(o['over'],xs,M2.T,E,deg,woman=o.get('woman')) if o.get('over') else xs; Ns=vnormals(xs,M2.T); at=lambda i,uv,f:sample(M2,i,uv,f); P=np.zeros((R.ng,3)); done=np.zeros(R.ng); lines=seam_lines(pt,R); thick=o['thick']
    geoP=[];geoN=[];rows=[]; tris=[]; rv={'g':[],'uv':[],'pid':[],'sgn':[],'style':[],'dist':[],'along':[],'part':[]}
    # flat pieces: positions from the smoothed sheet, moved out by half the cloth thickness
    pan=[i for i,p in enumerate(pt.panels) if p.curves]; X=np.zeros((len(R.uv),3)); NX=np.zeros_like(X); m=np.isin(R.pid,pan)
    for i in pan: q=R.pid==i; X[q]=at(i,R.uv[q],xs); NX[q]=norm(at(i,R.uv[q],Ns))
    used=np.unique(R.g[m]); gi=np.full(R.ng,-1); gi[used]=np.arange(len(used)); G=merge_mean(R,X,m)[used]; GN=norm(merge_mean(R,NX,m)[used]); th=np.zeros(R.ng); np.maximum.at(th,R.g[m],np.array([thick[pt.panels[i].part] for i in R.pid[m]])); G=G+GN*th[used][:,None]/2
    geo=[G]; ng=len(G); local_g=np.where(R.g>=0,gi[R.g],-1); T=[];Tp=[];TG=[]; U=[R.uv.copy()]; Ug=[np.where(m,local_g,-1)]; Up=[R.pid]; Us=[np.ones(len(R.uv))]; nu=len(R.uv); tm=np.isin(R.tp,pan); T=[R.tri[tm]]; Tp=[R.tp[tm]]; Tin=[np.zeros(tm.sum(),bool)]
    def grid(g_ids,uv,pid,sg,wrap,flip,inner):
        """rows x columns of geometry ids -> render vertices + triangles"""
        nonlocal nu
        ny,nx=g_ids.shape; U.append(uv.reshape(-1,2)); Ug.append(g_ids.ravel()); Up.append(np.full(ny*nx,pid)); Us.append(np.repeat(sg,nx)); I=nu+np.arange(ny*nx).reshape(ny,nx); nu+=ny*nx; a,b,c,d=I[:-1,:-1],I[:-1,1:],I[1:,1:],I[1:,:-1]
        if flip: a,b,c,d=d,c,b,a
        k=(np.add.outer(np.arange(ny-1),np.arange(nx-1))%2).astype(bool); t1=np.where(k[...,None],np.stack([a,b,c],-1),np.stack([a,b,d],-1)); t2=np.where(k[...,None],np.stack([a,c,d],-1),np.stack([b,c,d],-1)); t=np.concatenate([t1.reshape(-1,3),t2.reshape(-1,3)]); T.append(t); Tp.append(np.full(len(t),pid)); Tin.append(np.tile(np.repeat(inner,nx-1),2))
    for i,p in enumerate(pt.panels):
        if not p.strip: continue
        st=p.strip; H=st['height']; sg=np.sign(H); W=abs(H); off,ny,nx,ch=R.strips[p.name]; u=R.uv[off:off+nx,0]; t=thick[p.part]; r=t/2; prof=st.get('profile') or [(0,.0),(.0012,.75),(.0035,1.),(W*.33,1.04),(W*.62,1.04),(W-.0035,1.02)]; Gs=[]; gid=[local_g[ch]]; uvs=[np.c_[u,0*u]]; 
        if st.get('closed',True): gid[0]=gid[0].copy()
        def put(pos):
            nonlocal ng
            if st.get('closed',True): geo.append(pos[:-1]); g=np.r_[ng+np.arange(nx-1),ng]; ng+=nx-1
            else: geo.append(pos); g=ng+np.arange(nx); ng+=nx
            gid.append(g)
        fl=-1. if st.get('flip') else 1.; warp=st.get('warp',lambda q:q); ends=np.ones(nx)
        if not st.get('closed',True): ends[[0,-1]]=.12; ends[[1,-2]]=.8
        ends=ends[:,None]; Q=lambda v:warp(np.c_[u,np.full(nx,sg*v)])
        if (gid[0]<0).any() or 'rows' in st: gid.clear(); put(at(i,uvs[0],xs))     # sewn to another strip: starts with its own row, tucked under
        if 'rows' in st:             # folded collar: explicit list of (v on the simulated strip, offset along the normal, texture v, faces inwards)
            inner=[]; sgn=[1]; gid0=gid; first=True
            from scipy.ndimage import gaussian_filter1d; soft=lambda a,s_: np.r_[(b_:=gaussian_filter1d(a[:-1],s_,axis=0,mode='wrap')),b_[:1]]
            for v,k,tv_,inn,*dn in st['rows']:   # dn: distance the row is carried on past v, down over the seam
                q=Q(v); q2=Q(np.clip(v+st.get('jig',lambda u,tv:0.)(u,tv_),0,W)); p,n=at(i,q2,xs),norm(at(i,q,Ns)); 
                if k>.002: p,n=soft(p,3.),norm(soft(n,4.))
                if dn: tg=norm(soft(at(i,Q(v+.012),xs)-at(i,Q(v),xs),4.)); p=p-tg*dn[0]
                put(p+fl*n*k); uvs.append(np.c_[u,np.full(nx,sg*tv_)]); inner.append(inn); sgn.append(-1 if inn else 1)
            grid(np.array(gid),np.array(uvs),i,np.array(sgn),True,(H<0)^(fl>0),np.array(inner)); continue   # the side that shows after folding is the front
        for v,k in prof[1:]: q=Q(v); put(at(i,q,xs)+fl*norm(at(i,q,Ns))*(k*r)*ends); uvs.append(q)
        q=Q(W-.0012); c=at(i,Q(W-r),xs); n=fl*norm(at(i,q,Ns)); tv=norm(at(i,q,xs)-at(i,Q(W-.0042),xs)); inner=[False]*(len(prof)-1)
        for a in (28,58,90,122,152): a=np.radians(a); put(c+n*(r*np.cos(a))*ends+tv*(r*np.sin(a))); uvs.append(Q(W-r+r*np.sin(a))); inner.append(a>np.radians(100))
        for v in (W-.004,W*.5,W*.12): q=Q(v); put(at(i,q,xs)-fl*norm(at(i,q,Ns))*r*.95*ends); uvs.append(q); inner.append(True)
        s_=np.array([1]*(len(prof)+3)+[-1]*(len(gid)-len(prof)-3)); grid(np.array(gid),np.array(uvs),i,s_,True,(H<0)^(fl<0),np.array(inner))
    # second layer for pieces whose inside shows
    ln=[i for i,p in enumerate(pt.panels) if any(p.name.startswith(k) for k in o.get('lining',()))]
    if ln:
        q=np.isin(R.pid,ln); u=np.unique(R.g[q]); li=np.full(R.ng,-1); li[u]=ng+np.arange(len(u)); X2=np.zeros((len(R.uv),3)); X2[q]=X[q]-NX[q]*o['lining_t']; geo.append(merge_mean(R,X2,q)[u]); ng+=len(u); U.append(R.uv.copy()); Ug.append(np.where(q,li[R.g],-1)); Up.append(R.pid); Us.append(-np.ones(len(R.uv))); t=R.tri[np.isin(R.tp,ln)][:,::-1]+nu; nu+=len(R.uv); T.append(t); Tp.append(R.tp[np.isin(R.tp,ln)]); Tin.append(np.ones(len(t),bool))
    # folded edges of cut pieces: rim and a short turned-in facing
    for (pn,cn),dep in o.get('hems',{}).items():
        i=next(k for k,p in enumerate(pt.panels) if p.name==pn); c=R.curve[(pn,cn)]; uv=R.uv[c]; d=norm(np.gradient(uv,axis=0)); inn=np.c_[-d[:,1],d[:,0]]; t=thick[pt.panels[i].part]*o.get('hem_k',1.5); r=t/2; n=GN[local_g[c]]; b=G[local_g[c]]-n*thick[pt.panels[i].part]/2; tv=norm(b-at(i,uv+inn*.004,xs)); gid=[local_g[c]]; uvs=[uv]; closed_with=o.setdefault('_hem',{})
        nx=len(c); key=cn; 
        def put2(pos,tag):
            nonlocal ng
            ids=np.empty(nx,int)
            for k in range(nx):   # columns shared between neighbouring pieces reuse the same vertices
                kk=(int(local_g[c[k]]),tag)
                if kk not in closed_with: closed_with[kk]=ng; geo.append(pos[k:k+1]); ng+=1
                ids[k]=closed_with[kk]
            gid.append(ids)
        inner=[]
        for a in (45,90,135): a=np.radians(a); put2(b+n*(r*np.cos(a))+tv*(r*np.sin(a)),('r',float(a))); uvs.append(uv+inn*(-.0006*np.sin(a))); inner.append(a>np.pi/2+.1)
        for v in (.003,dep*.55,dep): q=uv+inn*v; put2(at(i,q,xs)-n*r,('i',v)); uvs.append(q); inner.append(True)
        grid(np.array(gid),np.array(uvs),i,np.array([1,1,1,-1,-1,-1,-1]),False,True,np.array(inner))
    lines=dict(lines); xpart=[p.part for p in pt.panels]; xoff=None
    if extra:
        def add(P,uv,part):
            nonlocal ng
            ny,nx=P.shape[:2]; ids=ng+np.arange(ny*(nx-1)).reshape(ny,-1); geo.append(P[:,:-1].reshape(-1,3)); ng+=ny*(nx-1); k=len(xpart); xpart.append(part); lines[k]=[]; grid(np.c_[ids,ids[:,:1]],uv,k,np.ones(ny),True,False,np.zeros(ny-1,bool))
        extra(add,lambda i,uv:(at(i,uv,xs),norm(at(i,uv,Ns))))
    S=atlas(pt,o); xoff=[p.off for p in pt.panels]+[np.array([.02,.004])]*(len(xpart)-len(pt.panels)); out=assemble_(o['id'],np.concatenate(geo),np.concatenate(Ug),np.concatenate(U),np.concatenate(Up),np.concatenate(Us),np.concatenate(T),np.concatenate(Tp),np.concatenate(Tin),lines,xpart,xoff,S); sl=np.array([float(p.name.startswith(('sleeve','cuff'))) for p in pt.panels]+[0.]*(len(xpart)-len(pt.panels)))[out['pid']]; a_,b_=np.zeros(len(out['P'])),np.ones(len(out['P'])); np.maximum.at(a_,out['rg'],sl); np.minimum.at(b_,out['rg'],sl); out['cls']=(a_+b_)/2; return out,R
def assemble_(id,G,Ug,U,Up,Us,T,Tp,Tin,lines,parts,offs,S,pst=None):
    """Splits render vertices so that every triangle knows its nearest sewing line, drops unused and degenerate parts."""
    ct=U[T].mean(1); sid=np.zeros(len(T),int); best=np.full(len(T),1e9); npn=len(parts)
    for i in range(npn):
        q=np.where(Tp==i)[0]
        for k,(l,st) in enumerate(lines[i]):
            d=segdist(l,ct[q])[0]-{4:.0015,7:.0015,3:.020,6:.014,8:.012}.get(st,0); b_=d<best[q]; best[q[b_]]=d[b_]; sid[q[b_]]=k   # a hem runs on past the side seams
    sid[Tin|(best>.045)]=99; key=T.astype(np.int64)*128+sid[:,None]; uq,inv=np.unique(key.ravel(),return_inverse=True); v=uq//128; k=uq%128; I=inv.reshape(-1,3); dist=np.full(len(v),1.); al=np.zeros(len(v)); sty=np.zeros(len(v),int) if pst is None else np.asarray(pst)[Up[v]]; part=np.asarray(parts)[Up[v]]
    for i in range(npn):
        for kk,(l,st) in enumerate(lines[i]):
            q=np.where((Up[v]==i)&(k==kk))[0]
            if len(q): d,a,s=segdist(l,U[v[q]],extend=True); dist[q]=d*s; al[q]=a; sty[q]=st
    g=Ug[v]; assert (g>=0).all(); uqg,g2=np.unique(g,return_inverse=True); G=G[uqg]; F=g2[I]; a=np.linalg.norm(np.cross(G[F[:,1]]-G[F[:,0]],G[F[:,2]]-G[F[:,0]]),axis=1); ok=(a>1e-10)&(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,2]!=F[:,0]); I,F=I[ok],F[ok]
    out=dict(P=G,F=F,I=I,rg=g2,uv=U[v]+np.array(offs)[Up[v]],luv=U[v],pid=Up[v],sgn=Us[v],dist=dist,along=al,style=sty,part=part,size=S); print(id,'verts',len(G),'render verts',len(v),'tris',len(I),'atlas',round(S,3)); return out
def even_seams(pt,M,x,ev):
    """Straightens sewing lines: sewing takes up slack that the simulation leaves as zigzags. Each line is smoothed along its own length and takes the cloth beside it along. ev: {curve name or (panel, curve): (sigma m, reach m)}"""
    from scipy.ndimage import gaussian_filter1d
    x=x.copy(); seen=set(); ch=[((p.name,n),False) for p in pt.panels if p.curves for n,_ in p.curves]+[((p.name,n),p.strip.get('closed',True)) for p in pt.panels if p.strip and p.name!='leaf' for n in('seam','free')]
    for key,closed in ch:
        s,r=ev.get(key,ev.get(key[1],(.009,.014))); g=M.g[M.curve[key]]; q=x[g]; id=frozenset(g.tolist())
        if id in seen or s==0: continue
        seen.add(id); 
        if closed: g,q=g[:-1],q[:-1]
        sg=s/np.linalg.norm(np.diff(q,axis=0),axis=1).mean(); k=min(len(q)-1,int(4*sg)+1)
        n=gaussian_filter1d(q,sg,axis=0,mode='wrap') if closed else gaussian_filter1d(np.r_[2*q[0]-q[k:0:-1],q,2*q[-1]-q[-2:-k-2:-1]],sg,axis=0)[k:k+len(q)]
        d,i=cKDTree(q).query(x,k=4); w=1/(d+1e-5)**2; w/=w.sum(1,keepdims=True); mv=((n-q)[i]*w[...,None]).sum(1)*np.exp(-(d[:,0]/r)**2)[:,None]; mv[d[:,0]>3*r]=0; mv[g]=n-q; x+=mv
    return x
def sample(M,i,uv,f):
    c=M.__dict__.setdefault('_loc',{})
    if i not in c: c[i]=M.tri[M.tp==i]
    t=c[i]; w,ti=locate(M.uv,t,uv); return (f[M.g[t[ti]]]*w[...,None]).sum(1)
def atlas(pt,o):
    """Shelf-packs the pieces into a square; panel.off moves panel uv there. Returns the side length in metres."""
    pad=.014; bx=[]
    for p in pt.panels:
        if p.curves: q=np.concatenate([c for _,c in p.curves]); lo,hi=q.min(0),q.max(0)
        else: st=p.strip; u0=st.get('u0',0); lo=np.array([u0,min(0,st['height'])]); hi=np.array([u0+st['length'],max(0,st.get('tall',st['height'] if 'warp' not in st else st['height']*1.8))])
        bx.append((lo,hi))
    od=sorted(range(len(bx)),key=lambda i:-(bx[i][1]-bx[i][0])[1]); S=.4
    while True:
        S*=1.015; x=y=pad; row=0; ok=True; off=[None]*len(bx)
        for i in od:
            w,h=bx[i][1]-bx[i][0]
            if x+w+pad>S: x=pad; y+=row+pad; row=0
            if w+2*pad>S or y+h+pad>S: ok=False; break
            off[i]=np.array([x,y])-bx[i][0]; x+=w+pad; row=max(row,h)
        if ok: break
    for p,f in zip(pt.panels,off): p.off=f
    return S

def rings(n,F):
    """Eight ordered neighbours per vertex; borders are padded with the vertex itself."""
    nx=[dict() for _ in range(n)]
    for a,b,c in F.tolist(): nx[a][b]=c; nx[b][c]=a; nx[c][a]=b
    R=np.zeros((n,8),np.int64); bad=0
    for v in range(n):
        m=nx[v]
        if not m: R[v]=v; continue
        s=set(m)-set(m.values()); closed=not s; k=next(iter(s)) if s else next(iter(m)); r=[k]; 
        while r[-1] in m and len(r)<=len(m)+1:
            q=m[r[-1]]
            if q==r[0]: break
            r.append(q)
        if len(r)>8 or (not closed and len(r)>7): bad+=1; q=np.linspace(0,len(r)-1 if not closed else len(r)-len(r)/8,8 if closed else 7).round().astype(int); r=[r[j] for j in q]
        R[v]=(r+([r[-1]]*(8-len(r)) if closed else [v]*(8-len(r))))[:8]
    if bad: print('   high valence',bad)
    return R
def ring_normals(P,R): q=P[R]-P[:,None]; n=np.cross(q,np.roll(q,-1,1)).sum(1); return norm(n)
def lap(n,F):
    import scipy.sparse as sp
    e=np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]); e=np.concatenate([e,e[:,::-1]]); A=sp.csr_matrix((np.ones(len(e)),(e[:,0],e[:,1])),(n,n)); A.data[:]=1; d=np.asarray(A.sum(1)).ravel(); return sp.diags(1/np.maximum(d,1))@A
def closest_body(B,X,cls=None):
    """Nearest point on the outer skin: three corner vertices and weights. cls per point: 1 sleeve (arm skin only), 0 body and legs (never the arm, nor the other leg), .5 anywhere."""
    F=B.F; c=B.P[F].mean(1); arm=B.arm[F].mean(1); cls=np.full(len(X),.5) if cls is None else cls; low=X[:,1]<.80; out=[np.zeros((len(X),3),int),np.zeros((len(X),3)),np.zeros((len(X),3))]
    sets=[(cls==.5,arm>=0)]+[((cls==1)&(X[:,0]*s>0),(arm>.25)&(c[:,0]*s>0)) for s in(1,-1)]+[((cls==0)&~low,arm<.6)]+[((cls==0)&low&(X[:,0]*s>=0),(arm<.05)&(c[:,0]*s>0)) for s in(1,-1)]
    for m,f in sets:
        if not m.any(): continue
        F_=F[f]; x=X[m][:,None]; _,I=cKDTree(c[f]).query(X[m],k=24); a,b,d=B.P[F_[I,0]],B.P[F_[I,1]],B.P[F_[I,2]]; e0,e1=b-a,d-a; v=x-a; d00=(e0*e0).sum(-1);d01=(e0*e1).sum(-1);d11=(e1*e1).sum(-1);d20=(v*e0).sum(-1);d21=(v*e1).sum(-1); D=d00*d11-d01*d01+1e-18; w1=(d11*d20-d01*d21)/D; w2=(d00*d21-d01*d20)/D; w=np.stack([1-w1-w2,w1,w2],-1); w=np.clip(w,0,None); w/=w.sum(-1,keepdims=True); p=a*w[...,:1]+b*w[...,1:2]+d*w[...,2:]; e=np.linalg.norm(p-x,axis=-1); j=e.argmin(1); r=np.arange(len(j)); out[0][m]=F_[I[r,j]]; out[1][m]=w[r,j]; out[2][m]=p[r,j]
    return out
def bind(B,g,k=.6,kind='top'):
    """Skin weights (from the body, smoothed over the cloth), body binding and rest gap. Worked out for trunk and arms first; rig.soften() then divides them among legs and helpers."""
    n=len(g['P']); L=lap(n,g['F']); f,w,p=closest_body(B,g['P'],g.get('cls')); skin=(B.W[f]*w[...,None]).sum(1); W=rig.fold(skin); W[:,4]+=W[:,5]+W[:,6]+W[:,7]; W[:,5:8]=0
    nb_=norm((B.N[f]*w[...,None]).sum(1)); gap=((g['P']-p)*nb_).sum(1); up=g['P'][:,1]>1.28; near=(1-smooth(.007,.020,gap))*up; near=np.maximum(near,L@near); k=(k+(1-k)*near)[:,None]     # cloth lying on the shoulders is carried by the skin, cloth standing off follows the neck less
    W=np.c_[W[:,:3],W[:,3:4]+W[:,4:5]*(1-k),W[:,4:5]*k,W[:,5:]]; W0=W.copy()
    import scipy.sparse as sp; q=np.array(sorted(cKDTree(g['P']).query_pairs(.0042))).reshape(-1,2); q=q[np.abs(np.subtract(*g.get('cls',np.zeros(n))[q].T))<.6]; K=sp.csr_matrix((np.ones(2*len(q)+n),(np.r_[q[:,0],q[:,1],np.arange(n)],np.r_[q[:,1],q[:,0],np.arange(n)])),(n,n)); K=sp.diags(1/np.asarray(K.sum(1)).ravel())@K
    for _ in range(30): W=.5*W+.5*(L@W); W=K@W        # layers lying on each other share their weights
    n0=near.copy()
    for _ in range(6): n0=.5*n0+.5*(L@n0); W0=.5*W0+.5*(L@W0)
    n0=(K@n0)[:,None]; W=W+(K@W0-W)*n0; W=K@W
    i,q=rig.soften(kind,W,skin,g['ring'],g['P']); g.update(skinIdx=i,skinWgt=q,bindIdx=np.c_[f,f[:,:1]].astype(np.uint16),bindWgt=np.c_[w,0*w[:,:1]].astype(np.float32),gap=gap.astype(np.float32)); return g
@nb.njit(cache=True,parallel=False,fastmath=True)
def raycast(O,D,A,E1,E2,tmax,hit):
    for i in range(len(O)):
        o0,o1,o2=O[i];d0,d1,d2=D[i]; best=tmax
        for t in range(len(A)):
            e10,e11,e12=E1[t];e20,e21,e22=E2[t]; p0=d1*e22-d2*e21;p1=d2*e20-d0*e22;p2=d0*e21-d1*e20; det=e10*p0+e11*p1+e12*p2
            if abs(det)<1e-14: continue
            s0=o0-A[t,0];s1=o1-A[t,1];s2=o2-A[t,2]; u=(s0*p0+s1*p1+s2*p2)/det
            if u<0 or u>1: continue
            q0=s1*e12-s2*e11;q1=s2*e10-s0*e12;q2=s0*e11-s1*e10; v=(d0*q0+d1*q1+d2*q2)/det
            if v<0 or u+v>1: continue
            z=(e20*q0+e21*q1+e22*q2)/det
            if z>-.004 and z<best: best=z; hit[i]=1 if det<0 else 0   # only cloth seen from its inner side covers
def hidden(B,g,openings):
    """Body vertices certainly out of sight: covered by cloth along their normal and far enough from every opening. openings: [(points, margin)]"""
    c=np.zeros(len(B.P),np.uint8); u=B.used; lo,hi=g['P'].min(0)-.02,g['P'].max(0)+.02; u=u[((B.P[u]>lo)&(B.P[u]<hi)).all(1)]; A_=g['P'][g['F']]; h=np.zeros(len(u),np.uint8); raycast(B.P[u],B.N[u],A_[:,0],A_[:,1]-A_[:,0],A_[:,2]-A_[:,0],.12,h); c[u]=h
    for p,m in openings:
        d,i=cKDTree(p).query(B.P); off=cKDTree(B.P[B.used]).query(p)[0]; c[d<np.minimum(m,.010+1.6*off)[i]]=0      # where the edge hugs the skin there is nothing to look into, so the skin may end sooner
    return c
def tangents(g):
    """Per render vertex: a neighbour vertex and the angle from it to the true +u direction, plus the handedness of the uv map."""
    P,rg,uv,I,N=g['P'],g['rg'],g['luv'],g['I'],g['N']; n=len(rg); e=np.concatenate([I[:,[0,1]],I[:,[1,2]],I[:,[2,0]]]); e=np.concatenate([e,e[:,::-1]]); du=uv[e[:,1]]-uv[e[:,0]]; dp=P[rg[e[:,1]]]-P[rg[e[:,0]]]
    A_=np.zeros((n,2,2)); b=np.zeros((n,2,3)); np.add.at(A_,e[:,0],du[:,:,None]*du[:,None,:]); np.add.at(b,e[:,0],du[:,:,None]*dp[:,None,:]); A_+=np.eye(2)*1e-10; J=np.linalg.solve(A_,b); Nr=N[rg]; Tn=J[:,0]-(J[:,0]*Nr).sum(1,keepdims=True)*Nr; Tn=norm(Tn); s=np.sign((np.cross(Nr,Tn)*J[:,1]).sum(1)); s[s==0]=1
    d=dp-(dp*Nr[e[:,0]]).sum(1,keepdims=True)*Nr[e[:,0]]; l=np.linalg.norm(d,axis=1); sc=np.abs((norm(d)*Tn[e[:,0]]).sum(1))+.0*l; sc[l<5e-4]-=2; o=np.lexsort((-sc,e[:,0])); f=np.r_[True,e[o,0][1:]!=e[o,0][:-1]]; pick=o[f]; j=np.zeros(n,int); ang=np.zeros(n); j[e[pick,0]]=rg[e[pick,1]]; dd=norm(d[pick]); q=e[pick,0]; ang[q]=np.arctan2((np.cross(Nr[q],dd)*Tn[q]).sum(1),(dd*Tn[q]).sum(1)); g.update(tanIdx=j,tanAng=ang,hand=s,T3=Tn); return g
@nb.njit(cache=True)
def uvraster(S,T,C,w,h,img,cov):
    for t in range(len(T)):
        a=S[T[t,0]];b=S[T[t,1]];c=S[T[t,2]]; x0=max(0,int(min(a[0],b[0],c[0]))-1);x1=min(w-1,int(max(a[0],b[0],c[0]))+1);y0=max(0,int(min(a[1],b[1],c[1]))-1);y1=min(h-1,int(max(a[1],b[1],c[1]))+1); D=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
        if abs(D)<1e-12: continue
        for y in range(y0,y1+1):
            for x in range(x0,x1+1):
                px=x+.5;py=y+.5; u=((px-a[0])*(c[1]-a[1])-(py-a[1])*(c[0]-a[0]))/D; v=((b[0]-a[0])*(py-a[1])-(b[1]-a[1])*(px-a[0]))/D
                if u<-.001 or v<-.001 or u+v>1.001: continue
                cov[y,x]=1
                for k in range(C.shape[1]): img[y,x,k]=C[T[t,0],k]*(1-u-v)+C[T[t,1],k]*u+C[T[t,2],k]*v
def bake_map(pt,g,M,x,xF,size,path):
    """What the render mesh is too coarse for: tangent-space normals of the simulated sheet (RG) and how deep each point lies in a fold (B). The man's drape is the upper half of the picture, the woman's the lower."""
    from PIL import Image; from scipy.ndimage import distance_transform_edt, gaussian_filter
    S=g['size']; k=size/S; uvM=(M.uv+np.array([p.off for p in pt.panels])[M.pid])*k; flip=np.array([-1. if p.strip and p.strip.get('flip') else 1. for p in pt.panels])[M.pid][:,None]; t=g['I'][(g['sgn']>0)[g['I']].all(1)]; L=lap(M.ng,M.T); out=[]
    for P,X in ((g['P'],x),(g['PF'],xF)):
        N=ring_normals(P,g['ring'])[g['rg']]; e=P[g['tanIdx']]-P[g['rg']]; e=norm(e-(e*N).sum(1,keepdims=True)*N); a=g['tanAng'][:,None]; T_=np.cos(a)*e+np.sin(a)*np.cross(N,e); lo=np.zeros((size,size,6)); c1=np.zeros((size,size),np.uint8); uvraster(g['uv']*k,t,np.c_[N,T_],size,size,lo,c1)
        q=X.copy()
        for _ in range(2): q=.5*q+.5*(L@q)      # the last tremble of the simulation
        xm=q.copy()
        for _ in range(40): xm=.4*xm+.6*(L@xm)
        N2=vnormals(q,M.T); cav=((q-xm)*N2).sum(1)/.0065; hi=np.zeros((size,size,4)); c2=np.zeros((size,size),np.uint8); uvraster(uvM,M.tri,np.c_[N2,cav][M.g]*flip,size,size,hi,c2)
        N=norm(lo[...,:3]); T_=lo[...,3:6]; T_=norm(T_-(T_*N).sum(-1,keepdims=True)*N); Bt=np.cross(N,T_)*np.where(uv_hand(g,t,k,size)<0,-1.,1.)[...,None]; H=norm(hi[...,:3]); ok=(c1>0)&(c2>0); nz=np.maximum((H*N).sum(-1),.35); n=[np.where(ok,np.clip((H*q_).sum(-1)/nz,-1,1),0) for q_ in(T_,Bt)]
        I=np.stack([n[0]*.5+.5,n[1]*.5+.5,np.where(ok,np.clip(.5+.5*hi[...,3],0,1),.5)],-1); idx=distance_transform_edt(~ok,return_distances=False,return_indices=True); I=I[idx[0],idx[1]]; out.append(np.stack([gaussian_filter(I[...,c],.6) for c in range(3)],-1)[::-1])
    I=np.concatenate(out); Image.fromarray((np.clip(I,0,1)*255+.5).astype(np.uint8)).save(path,quality=92,subsampling=0); return I
def uv_hand(g,t,k,size):
    h=np.zeros((size,size,1)); c=np.zeros((size,size),np.uint8); uvraster(g['uv']*k,t,g['hand'][:,None].astype(float),size,size,h,c); return h[...,0]
def save(g,meta,id):
    """Writes one garment: arrays are described in index.json the same way as in human.json."""
    blob=bytearray(); man={}
    def put(k,a,q=False):
        a=np.asarray(a); e={'shape':list(a.shape)}
        if q: s=float(np.abs(a).max())/32767 or 1.; a=np.round(a/s).astype(np.int16); e['scale']=s
        while len(blob)%4: blob.append(0)
        e['dtype']=str(a.dtype); e['off']=len(blob); blob.extend(np.ascontiguousarray(a).tobytes()); man[k]=e
    c=np.array([0,.9,0]); put('pos',g['P']-c,1); 'PF' in g and put('posF',g['PF']-c,1); put('ring',g['ring'].astype(np.uint16)); put('skinIdx',g['skinIdx']); put('skinWgt',g['skinWgt']); put('bindIdx',g['bindIdx']); put('bindWgt',np.round(g['bindWgt']*65535).astype(np.uint16)); put('gap',g['gap'],1); put('rGeo',g['rg'].astype(np.uint16)); put('rUV',(g['uv']/g['size']).astype(np.float32)); put('rTan',g['tanIdx'].astype(np.uint16)); put('rAng',np.c_[g['tanAng'],g['hand']*3.],1); put('rSeam',np.clip(np.c_[g['dist'],g['along']],-3,3),1); put('rInfo',np.c_[g['part'],g['style']].astype(np.uint8)); put('idx',g['I'].astype(np.uint16)); 
    h=g['hidden']; put('hidden',np.packbits(h>0,bitorder='little')); open(f'{OUT}/{id}.bin','wb').write(blob); ix=f'{OUT}/index.json'; J=json.load(open(ix)) if os.path.exists(ix) else {}; J[id]=dict(meta,stance=B_STANCE,rig=B_META['rig']['version'],mixed=B_MIX,n=len(g['P']),nr=len(g['rg']),centre=c.tolist(),size=g['size'],arrays=man); json.dump(J,open(ix,'w'),indent=0); print(id,'saved',len(blob)//1024,'KB'); return g

def complete(g,B,openings,neck=.6,kind='top'):
    g['ring']=rings(len(g['P']),g['F']); g['N']=ring_normals(g['P'],g['ring']); tangents(g); bind(B,g,neck,kind); g['hidden']=hidden(B,g,openings); return g
def both(pt,B,M,x,xF,o,openings,extra=None,neck=.6,kind='top'):
    """Render mesh on the man's body and the same vertices on the woman's; skin is hidden only where both cover it."""
    g,R=finish(pt,B[1],M,x,dict(o),extra); w,_=finish(pt,B[2],M,xF,dict(o,woman=True),extra); assert len(g['P'])==len(w['P']); complete(g,B[1],openings(x),neck,kind); g['PF']=w['P']; h=dict(P=w['P'],F=g['F'],cls=g['cls']); n=norm((B[2].N[g['bindIdx'].astype(int)]*g['bindWgt'][...,None]).sum(1)); q=(B[2].P[g['bindIdx'].astype(int)]*g['bindWgt'][...,None]).sum(1)
    g['gap']=np.minimum(g['gap'],((w['P']-q)*n).sum(1)).astype(np.float32); g['hidden']=g['hidden']&hidden(B[2],h,openings(xF)); return g
def top_done(pt,B,M,x,xF,o,op,extra=None,neck=.6):
    g=both(pt,B,M,x,xF,o,op,extra=extra,neck=neck); id=o['id']; bake_map(pt,g,M,x,xF,1024,f'{OUT}/{id}.jpg'); save(g,dict(kind='top',hem=lowest(op(x),op(xF)),map=id+'.jpg'),id); sheet(id); return g
def opened(pt,M,x,lo=.62,hi=.86):
    """Creases sharper than the render mesh can show are opened a little, or their two sides cut through each other."""
    L=lap(M.ng,M.T); fix=np.zeros(M.ng,bool); fix[M.g[~np.isin(M.pid,[i for i,p in enumerate(pt.panels) if p.name in('front','back')])]]=True; y=x.copy()
    for _ in range(4):
        n=vnormals(y,M.T)
        for _ in range(6): n=.4*n+.6*(L@n)
        w=1-smooth(lo,hi,np.linalg.norm(n,axis=1)); w[fix]=0
        for _ in range(7): w=np.maximum(w,.9*(L@w))
        w[fix]=0
        for _ in range(40): y+=(L@y-y)*(.6*w)[:,None]
    return y
def settled(pt,M,x,B,under,keep=.35,slope=.12,gap=.0055,level=.6,top=1.24):
    """How a worn top comes to lie, after the simulation: folds that friction has piled up in the hollow of the back melt down to `keep` of their depth, the length they held lets the back hem down (level: how far the hem line becomes level), and below the bust the cloth falls inwards by `slope` until it rests on belly, hips and trousers, `gap` off them, instead of standing out like a bell."""
    from scipy.ndimage import gaussian_filter, gaussian_filter1d, maximum_filter
    yH=pt.o['hem']; ids={p.name:i for i,p in enumerate(pt.panels)}; v=M.uv[:,1]+np.where(M.pid==ids.get('hemrib',-1),yH,0); tor=np.isin(M.pid,[ids[n] for n in('front','back','hemrib') if n in ids]); V=np.zeros(M.ng); V[M.g]=v; on=np.zeros(M.ng,bool); on[M.g[tor]]=True; on[M.g[~tor]]=False; bk=np.zeros(M.ng); bk[M.g[M.pid==ids['back']]]=1; L=lap(M.ng,M.T); low=V[on].min(); rib='hemrib' in ids      # a rib holds the cloth in: it goes on blousing over it
    for _ in range(25): bk=np.where(on,L@bk,0)
    def melt(y,w,n):
        for _ in range(n): y=y+(L@y-y)*(.9*w)[:,None]
        return y
    w=bk*(1-smooth(1.15,1.25,V))*(smooth(yH+.04,yH+.16,V) if rib else smooth(yH-.01,yH+.05,V))*on; y=x+(melt(x,w,320)-x)*(1-keep); w=on*(1-smooth(yH+.02,yH+.12,V)); y=y if rib else y+(melt(y,w,70)-y)*.6
    # the hem line, by direction
    cz=.02; ang=lambda q:np.arctan2(q[:,0],q[:,2]-cz); e=on&(V<low+.004); a=ang(y[e]); o=np.argsort(a); a,h=a[o],y[e][o,1]; t=np.linspace(-np.pi,np.pi,181)[:-1]; H=gaussian_filter1d(np.interp(t,a,h,period=2*np.pi),7,mode='wrap'); H1=H+(np.percentile(H,30)-H)*level; y[:,1]+=np.interp(ang(y),t,H1,period=2*np.pi)*0+on*(1-smooth(low,low+.20,V))**1*(np.interp(ang(y),t,H1,period=2*np.pi)-np.interp(ang(y),a,h,period=2*np.pi)*(1-smooth(low,low+.05,V))-np.interp(ang(y),t,H,period=2*np.pi)*smooth(low,low+.05,V))
    # how far out the body and the trousers reach, and the cloth, by direction and height
    NA,dy=96,.01; y0=y[on,1].min()-.03; NY=int((top+.05-y0)/dy)+1; skin=B.P[B.used][B.arm[B.used]<.2]; q=np.r_[skin,under]; q=q[(q[:,1]>y0-.02)&(q[:,1]<top+.06)]
    cell=lambda q:((ang(q)/(2*np.pi)+.5)*NA,(q[:,1]-y0)/dy); rad=lambda q:np.hypot(q[:,0],q[:,2]-cz)
    def fill(G,ok):
        from scipy.ndimage import distance_transform_edt; k=np.concatenate([ok]*3,1); i=distance_transform_edt(~k,return_distances=False,return_indices=True); return np.concatenate([G]*3,1)[i[0],i[1]][:,NA:2*NA]
    I=np.zeros((NY,NA)); u,h=cell(q); k=(h>=0)&(h<NY); np.maximum.at(I,(h[k].astype(int),u[k].astype(int)%NA),rad(q)[k]); I=fill(I,I>0); I0=gaussian_filter(I,(1,1),mode=('nearest','wrap'))+.0045; I=np.maximum(I0,gaussian_filter(maximum_filter(I,(3,3),mode=('nearest','wrap')),(3,2),mode=('nearest','wrap'))+gap)
    z=melt(y,on*1.,110); z=z[on]; u,h=cell(z); R=np.zeros((NY,NA)); c=np.zeros((NY,NA)); k=(h>=0)&(h<NY); np.add.at(R,(h[k].astype(int),u[k].astype(int)%NA),rad(z)[k]); np.add.at(c,(h[k].astype(int),u[k].astype(int)%NA),1); R=fill(R/np.maximum(c,1),c>0); R=gaussian_filter(R,(1.5,1.5),mode=('nearest','wrap')); T=R.copy()
    for j in range(NY-2,-1,-1): T[j]=np.where((y0+j*dy)<top,np.maximum(I[j],np.minimum(R[j],T[j+1]-slope*dy)),R[j])
    D=gaussian_filter(np.minimum(T-R,0),(3.,2.5),mode=('nearest','wrap')); D=np.maximum(D,gaussian_filter(I0-R,(.7,.7),mode=('nearest','wrap'))); D=np.concatenate([D[:,-1:],D,D[:,:1]],1); from scipy.ndimage import map_coordinates; u,h=cell(y); d=map_coordinates(D,[np.clip(h-.5,0,NY-1),u+.5],order=1,mode='nearest')*on*(1-smooth(1.17,1.25,V)); d=np.where(d<0,d*smooth(yH+.04,yH+.16,V),d) if rib else d
    for _ in range(12): d=np.where(on,.5*d+.5*(L@d),0)
    r=rad(y); f=map_coordinates(np.concatenate([I0[:,-1:],I0,I0[:,:1]],1),[np.clip(h-.5,0,NY-1),u+.5],order=1,mode='nearest')-r-d; k=.004; d+=k*np.logaddexp(0,np.clip(f/k,-40,40))*on*(1-smooth(1.10,1.20,V))*(d<0)      # the bottom of a fold rests on what is under it
    for _ in range(4): d=np.where(on,.5*d+.5*(L@d),0)
    y[:,[0,2]]+=np.c_[y[:,0],y[:,2]-cz]*(d/np.maximum(r,.03))[:,None]; print('   settled: hem',H.min().round(3),H.max().round(3),'->',H1.min().round(3),H1.max().round(3),' in cm in/out',(D.min()*100).round(1),(D.max()*100).round(1)); return y
def draped(a,id,B):
    S=TOPS[id]; pt=S['pattern'](); was=np.load(f'{a.cache}/{id}.npz') if a.on else None; fabs,gap,kw=S['fabs'](pt),S['gap'](pt),S.get('sim',{}); M,x,xF=sim_cached(a,id,lambda **k:drape(lambda b,c:(sim_on if a.on else sim_top)(*(pt,b,fabs,gap)+((was['xF' if c else 'x'],) if a.on else ()),cut=c,layers=under(a),log=id+(' woman' if c else ' man'),**kw),B,S['cut'],**k),pt,kw.get('h',(0,0,.0046))[2]); return pt,M,opened(pt,M,x),settled(pt,M,opened(pt,M,xF),B[2],under(a)[0]['pF'],**S['lie'])
def lowest(*op): return float(max(o[-1][0][:,1].min() for o in op))
def loop(pt,M,x,p,c): return x[M.g[M.curve[(p,c)]]]

# ====================================================================== the sheet that moves
MOVING=('front','back','hemrib','sleeveL','cuffL','sleeveR','cuffR')
def sheet(id,h=.018):
    """The coarse single-ply sheet on which src/cloth/* lets a top move: assets/garments/<id>_sim.bin. Made from the pattern and the finished garment, nothing is draped again.
    Collar, shirt leaf and hood are left out: they stay with the body, and so does the cloth next to them. Arrays: tri; at, atWgt: where each sheet vertex sits on the garment (three
    garment vertices, weights); on, onWgt: the sheet triangle that carries each garment vertex (65535 = none) and two of its weights; kind: 0 trunk, 1 left sleeve, 2 right sleeve;
    hold: 1 = goes with the body, 0 = free; bend: stiffness, 1 = plain cloth."""
    ix=f'{OUT}/index.json'; J=json.load(open(ix)); m=J[id]; b=open(f'{OUT}/{id}.bin','rb').read(); a={k:np.frombuffer(b,e['dtype'],int(np.prod(e['shape'])),e['off']).reshape(e['shape'])*e.get('scale',1) for k,e in m['arrays'].items()}
    pt=TOPS[id]['pattern'](); M=build(pt,h); assert abs(atlas(pt,{})-m['size'])<1e-6,'pattern and garment do not belong together'
    names=np.array([p.name for p in pt.panels]); off=np.array([p.off for p in pt.panels]); keep=np.isin(names,MOVING); t=keep[M.tp]; used=np.unique(M.T[t]); new=np.full(M.ng,-1); new[used]=np.arange(len(used)); T=new[M.T[t]]; n=len(used); q=keep[M.pid]&(new[M.g]>=0)
    # sheet vertices on the garment: looked up in the pattern, on the outer face
    P,PF=a['pos'],a['posF']; X=(P+PF)/2; uv,rg,I=a['rUV']*m['size'],a['rGeo'].astype(int),a['idx'].astype(int); I=I[(a['rAng'][:,1]>0)[I].all(1)]; w,i=locate(uv,I,(M.uv+off[M.pid])[q]); e=np.linalg.norm((uv[I[i]]*w[...,None]).sum(1)-(M.uv+off[M.pid])[q],axis=1); o=np.argsort(e,kind='stable'); g=new[M.g[q]][o]; _,f=np.unique(g,return_index=True); f=o[f]; at,atw=rg[I[i[f]]],w[f]; S=(X[at]*atw[...,None]).sum(1)
    # garment vertices on the sheet: by pattern where they belong to one of its pieces, otherwise (buttons, cords) the nearest point of the front
    U=(M.uv+off[M.pid]); K=M.tri[t]; w,i=locate(U,K,uv); e=np.linalg.norm((U[K[i]]*w[...,None]).sum(1)-uv,axis=1); o=np.argsort(e,kind='stable'); vg,f=np.unique(rg[o],return_index=True); f=o[f]; assert len(vg)==m['n']; on,onw,miss=i[f],w[f],e[f]; info=np.zeros(m['n'],int); info[rg]=a['rInfo'][:,0]; loose=np.isin(info,{'shirt':[3],'hoodie':[2]}.get(id,[])); rigid=(miss>.004)&~loose
    front=np.where(M.tp[t]==list(names).index('front'))[0]
    if loose.any():
        F=T[front]; x=X[loose][:,None]; k=cKDTree(S[F].mean(1)).query(x[:,0],k=16)[1]; A_,B_,C_=S[F[k,0]],S[F[k,1]],S[F[k,2]]; e0,e1,v=B_-A_,C_-A_,x-A_; d=lambda u,v:(u*v).sum(-1); D=d(e0,e0)*d(e1,e1)-d(e0,e1)**2; w1=(d(e1,e1)*d(v,e0)-d(e0,e1)*d(v,e1))/D; w2=(d(e0,e0)*d(v,e1)-d(e0,e1)*d(v,e0))/D; w=np.clip(np.stack([1-w1-w2,w1,w2],-1),0,None); w/=w.sum(-1,keepdims=True); r=np.arange(len(x)); j=np.linalg.norm(A_*w[...,:1]+B_*w[...,1:2]+C_*w[...,2:]-x,axis=-1).argmin(1); on[loose]=front[k[r,j]]; onw[loose]=w[r,j]
    on=np.where(rigid,65535,on); y=S[:,1]+m['centre'][1]; hold=smooth(1.35,1.41,y)
    if rigid.any(): hold=np.maximum(hold,1-smooth(.012,.05,cKDTree(X[rigid]).query(S)[0]))
    pn=names[M.pid[q]]; kind=np.zeros(n,np.uint8); bend=np.ones(n); gq=new[M.g[q]]
    for s,k in (('L',1),('R',2)): kind[gq[np.isin(pn,('sleeve'+s,'cuff'+s))]]=k
    kind[gq[np.isin(pn,('front','back','hemrib'))]]=0; bend[gq[np.isin(pn,('hemrib','cuffL','cuffR'))]]=4
    for p,k,lo,hi,a0,a1 in (('front',.8,1.1,1.38,.09,.18),('back',.5,1.18,1.4,.08,.17)):   # fades out down the middle of chest and back: with a short edge, what raised arms push up would fold over the collar in one hard step
        i=np.unique(gq[pn==p]); hold[i]=np.maximum(hold[i],k*smooth(lo,hi,y[i])*(1-smooth(a0,a1,np.abs(S[i,0]))))
    for k in (1,2) if 'sleeveL' in names else ():   # the shoulder goes with the skeleton as well: raised arms fold the cloth over the tip of it, and a layer that does not feel itself would stay folded when they come down
        i=np.intersect1d(gq[np.isin(pn,('front','back'))],gq[np.isin(pn,('sleeve'+'LR'[k-1],))]); hold=np.maximum(hold,.95*(1-smooth(.11,.24,np.linalg.norm(S-S[i[S[i,1].argmax()]],axis=1))))
    ends=[('front','hem'),('back','hem')]*('hemrib' not in names)+[(c,'wrist') for c in('sleeveL','sleeveR')]*('sleeveL' in names and 'cuffL' not in names)
    for c in ends: bend[new[M.g[M.curve[c]]]]=5
    if id=='shirt': r=(pn=='front')&(np.abs(M.uv[q][:,0])<.02); bend[gq[r]]=np.maximum(bend[gq[r]],3)
    blob=bytearray(); man={}
    for k,v,dt,sc in (('tri',T,np.uint16,1),('at',at,np.uint16,1),('atWgt',atw,np.uint16,65535),('on',on,np.uint16,1),('onWgt',onw[:,:2],np.uint16,65535),('kind',kind,np.uint8,1),('hold',hold,np.uint8,255),('bend',bend,np.uint8,16)):
        while len(blob)%4: blob.append(0)
        v=np.round(np.asarray(v)*sc).astype(dt); man[k]=dict(shape=list(v.shape),dtype=str(v.dtype),off=len(blob),**({'scale':1/sc} if sc!=1 else {})); blob.extend(np.ascontiguousarray(v).tobytes())
    open(f'{OUT}/{id}_sim.bin','wb').write(blob); m['sim']=dict(n=n,arrays=man); json.dump(J,open(ix,'w'),indent=0); L=np.linalg.norm(S[T]-S[np.roll(T,-1,1)],axis=-1)*1e3
    print(id,'sheet',n,'vertices',len(T),'triangles, edges mm',L.mean().round(1),'(',L.min().round(1),'-',L.max().round(1),'), with the body',int(rigid.sum()),'garment vertices, carried apart',int(loose.sum()),len(blob)//1024,'KB'); return S,T,on,onw,X,hold,kind,bend

# ====================================================================== recipes
def top_cut(o,W,tip,sleeve=.9,cuff=.9,rib=1.,front=.044,seat=.012,dart=.014,sway=.034,long=.96,neck=.95,short=0.,arm=0.):
    """A woman's version of a top. W: half width of a panel at some heights, m (the man's block is replaced from the hem to the armpit); tip: where the shoulder seam ends;
       front: how much wider the front is than the back at the bust; dart: extra length over the bust, or the front hem would ride up; seat: how much wider the back is at the hips; sway: less length in the hollow of the back; neck: width of the neckline; short: how much is taken off the length below the waist; arm: how much further out a full chest carries the front of an armhole without a sleeve, as a share of its width."""
    yU=o['under']; Y=np.array([p[0] for p in W]); V=np.array([p[1] for p in W]); man=lambda y:np.interp(y,[o['hem'],o['hem']+.1,yU-.12,yU],[o.get('w_hem',o['w']),o.get('w_hem',o['w'])+.3*(o['w']-o.get('w_hem',o['w'])),o['w'],o['w']]); hx=o['hps'][0]; tx=o['tip'][0]; ks=(tip-hx*neck)/(tx-hx)
    from scipy.interpolate import PchipInterpolator; wide=PchipInterpolator(Y,V)
    def f(p,u):
        u=u.copy(); n=p.name; x,y=u[:,0].copy(),u[:,1].copy()
        if n in('front','back'):
            sg=1. if n=='front' else -1.; k=wide(np.clip(y,Y[0],yU))/man(y)+sg*(front/2*smooth(1.02,1.18,y)-seat*smooth(1.06,.94,y))/o['w']; up=smooth(yU-.01,yU+.10,y); a=np.abs(x); b=np.where(a>hx,hx*neck+(a-hx)*ks,a*neck); u[:,0]=np.sign(x)*(a*k*(1-up)+b*up)*(1+(n=='front')*arm*smooth(hx,tx,a)*smooth(yU-.01,yU+.045,y)*smooth(yU+.20,yU+.09,y))
            mid=np.cos(np.clip(a/o['w'],0,1)*np.pi/2)**2; u[:,1]=y+short*smooth(1.10,.86,y)+mid*(-dart*smooth(1.27,1.17,y) if n=='front' else sway*smooth(1.17,1.05,y))
        elif n.startswith('sleeve'): u[:,0]*=sleeve; u[:,1]*=long
        elif n.startswith('cuff'): u[:,0]*=cuff
        elif n=='hemrib': u[:,0]*=rib
        elif n in('collar','stand','leaf'): u[:,0]*=neck
        return u
    return f
def make_sweatshirt(B,a):
    pt,M,x,xF=draped(a,'sweatshirt',B)
    o=dict(id='sweatshirt',h=.0108,even={('collar','seam'):(.016,.02),('collar','free'):(.012,.012)},fine={'neck':.0062,'wrist':.0075},thick={JERSEY:.0022,RIB:.0036}); op=lambda x:[(loop(pt,M,x,'collar','free'),.03),(loop(pt,M,x,'cuffL','free'),.035),(loop(pt,M,x,'cuffR','free'),.035),(loop(pt,M,x,'hemrib','free'),.05)]; return top_done(pt,B,M,x,xF,o,op)
TEE=dict(w=.268,w_hem=.262,hem=.838,under=1.224,hps=(.092,1.480),tip=(.212,1.450),arm_x=.198,neck_f=1.396,neck_b=1.455,back_dy=-.004,bicep=.350,sleeve=.225,wrist=.325,collar=dict(h=.020,scale=(.985,.86),profile=[(0,.0),(.001,.8),(.003,1.),(.0095,1.03),(.017,1.)]))
TS_=dict(rho=.19,stretch=2.5e-3,squash=5e-3,bend=1.5e-5); TR=dict(rho=.24,stretch=4e-3,squash=4e-3,bend=3e-5)
def make_tee(B,a):
    pt,M,x,xF=draped(a,'tee',B); pt.styles={(p,'hem'):3 for p in('front','back')}|{('sleeveL','wrist'):3,('sleeveR','wrist'):3}
    o=dict(id='tee',h=.0108,even={('collar','seam'):(.016,.02),('collar','free'):(.012,.01)},fine={'neck':.0062,'wrist':.009,'hem':.0105},thick={JERSEY:.0012,RIB:.0022},hem_k=1.7,hems={('front','hem'):.02,('back','hem'):.02,('sleeveL','wrist'):.02,('sleeveR','wrist'):.02}); op=lambda x:[(loop(pt,M,x,'collar','free'),.017),(loop(pt,M,x,'sleeveL','wrist'),.12),(loop(pt,M,x,'sleeveR','wrist'),.12),(np.concatenate([loop(pt,M,x,p,'hem') for p in('front','back')]),.05)]; return top_done(pt,B,M,x,xF,o,op)

SINGLET=dict(w=.254,w_hem=.254,hem=.842,under=1.218,hps=(.084,1.480),tip=(.130,1.466),arm_x=(.148,.112),neck_f=1.350,neck_b=1.425,back_dy=-.004)
SG=dict(rho=.15,stretch=2.5e-3,squash=5e-3,bend=1.1e-5)
def singlet_pattern(o):
    """A running singlet: front and back only, narrow shoulders, the back cut in further behind the arms than the front. Its edges are turned in and stitched, there are no ribs."""
    pt=Pattern(); pt.o=o; W,yH,yU=o['w'],o['hem'],o['under']; hx,hy=o['hps']; tx,ty=o['tip']
    for back in (False,True):
        dy=o['back_dy']*back; ax=o['arm_x'][back]; low=o['neck_b' if back else 'neck_f']; up=lambda k:yU+k*(ty-yU); L,R=('R','L') if back else ('L','R'); sh=poly([tx,ty+dy],[hx,hy+dy]); neck=bez([hx,hy+dy],[hx-.006,hy+dy-.62*(hy-low)],[hx*.72,low],[0,low],48)
        arm=join(bez([W,yU],[W-.45*(W-ax),up(.02)],[ax,up(.15)],[ax,up(.45)],40),bez([ax,up(.45)],[ax,up(.70)],[tx-.004,up(.79)+dy],[tx,ty+dy],40)); side=poly([W,yH],[W,yU])
        pt.add(Panel('back' if back else 'front',[('hem',poly([-W,yH],[W,yH])),('side'+L,side),('arm'+L,arm),('sh'+L,sh),('neck',join(neck,flipx(neck))),('sh'+R,flipx(sh)),('arm'+R,flipx(arm)),('side'+R,flipx(side))]))
    for s in 'LR': pt.sew+=[(('front','side'+s),('back','side'+s),True),(('front','sh'+s),('back','sh'+s),True)]
    return pt
def make_singlet(B,a):
    pt,M,x,xF=draped(a,'singlet',B); E=[(p,c) for p in('front','back') for c in('neck','armL','armR','hem')]; pt.styles={k:3 for k in E}
    o=dict(id='singlet',h=.0108,fine={'neck':.0062,'armL':.007,'armR':.007,'hem':.0105},thick={JERSEY:.0012},hem_k=1.7,hems={(p,c):.02 if c=='hem' else .008 for p,c in E}); both_=lambda x,c:np.concatenate([loop(pt,M,x,p,c) for p in('front','back')]); op=lambda x:[(both_(x,'neck'),.03),(both_(x,'armL'),.045),(both_(x,'armR'),.045),(both_(x,'hem'),.05)]; return top_done(pt,B,M,x,xF,o,op)

# ---- halter dresses. They are not sewn round raised arms like a top: stretch cloth starts wrapped round the body, a little too tight across and too long downwards (ruched), and only has to settle
MINI=dict(hem=.640,flare=[(.64,1.)],v=[(1.435,.068),(1.40,.068),(1.365,.064),(1.33,.052),(1.303,.034),(1.288,.017),(1.283,0)],ruche=1.03,folds=.0030)
GOWN=dict(hem=.045,flare=[(.045,1.62),(.20,1.36),(.36,1.14),(.50,1.),(.64,1.)],v=[(1.435,.068),(1.40,.070),(1.365,.064),(1.33,.050),(1.30,.030),(1.273,0)],ruche=1.02,folds=.0018)
ST=dict(rho=.17,stretch=4e-3,squash=6e-3,bend=1.4e-5); D_ARM=[(1.252,.250),(1.266,.224),(1.290,.193),(1.322,.162),(1.355,.136),(1.392,.112),(1.435,.088)]; D_BACK=1.165; D_W=.25; D_NAPE=.110      # front edge at the arm: height, width (ends below the ridge of a woman's shoulder, from there on it is the strap that lies on the skin; starts well below the armpit); top of the back; half width of a panel; half length of the strap behind the neck
def dress_pattern(o):
    """Two panels and a strap round the nape. Panel coordinates: y is the height on the body, x the share of the way from the middle to the side seam (times D_W); above the armpit x is simply the width."""
    pt=Pattern(); pt.o=o; yH=o['hem']; yU=D_ARM[0][0]
    from scipy.interpolate import PchipInterpolator as Q; v=np.array(o['v'][::-1]); t=np.r_[0,np.cumsum(np.hypot(*np.diff(v,axis=0).T))]; k=np.linspace(0,t[-1],60); nk=np.c_[Q(t,v[:,1])(k),Q(t,v[:,0])(k)]; nk[0,0]=0; nk=nk[::-1]      # from the strap down to the middle
    a=np.array(D_ARM); k=np.linspace(yU,a[-1,0],50); arm=np.c_[Q(a[:,0],a[:,1])(k),k]; side=poly([D_W,yH],[D_W,yU]); sh=poly(arm[-1],nk[0])
    pt.add(Panel('front',[('hem',poly([-D_W,yH],[D_W,yH])),('sideL',side),('armL',arm),('shL',sh),('neck',join(nk,flipx(nk))),('shR',flipx(sh)),('armR',flipx(arm)),('sideR',flipx(side))]))
    top=bez([D_W,yU],[D_W*.72,yU-.012],[D_W*.45,D_BACK],[0,D_BACK],40); pt.add(Panel('back',[('hem',poly([-D_W,yH],[D_W,yH])),('sideR',side),('top',join(top,flipx(top))),('sideL',flipx(side))]))
    w=plen(sh)/2; l=D_NAPE; pt.add(Panel('strap',[('low',poly([-l,-w],[l,-w])),('endR',poly([l,-w],[l,w])),('up',poly([l,w],[-l,w])),('endL',poly([-l,w],[-l,-w]))]))
    pt.sew+=[(('front','sideL'),('back','sideL'),True),(('front','sideR'),('back','sideR'),True),(('front','shL'),('strap','endL'),True),(('front','shR'),('strap','endR'),True)]; return pt
def dress_place(pt,M,B,gap=.0045):
    """Where every panel vertex lies on this body to begin with."""
    from scipy.spatial import ConvexHull; from scipy.ndimage import gaussian_filter1d; from scipy.interpolate import LinearNDInterpolator,NearestNDInterpolator
    o=pt.o; u=B.used; P=B.P[u]; arm=B.W[u][:,[9,10,11,13,14,15]].sum(1); body=P[arm<.25]; NA=240; an=np.linspace(-np.pi,np.pi,NA+1)[:-1]; D=np.c_[np.sin(an),np.cos(an)]; ys=np.arange(.02,1.302,.01); F=B.F[(B.W[B.F][:,:,[9,10,11,13,14,15]].sum(-1)<.25).all(1)]; H=[]; c0=np.array([0.,.01])
    for y in ys:      # outline of the body as cloth spans it, at every height: a convex curve, as distance from an axis by direction
        q=[]
        for i,j in ((0,1),(1,2),(2,0)): a,b=B.P[F[:,i]],B.P[F[:,j]]; k=(a[:,1]-y)*(b[:,1]-y)<0; t=((y-a[k,1])/(b[k,1]-a[k,1]))[:,None]; q.append((a[k]*(1-t)+b[k]*t)[:,[0,2]])
        q=np.concatenate(q)-c0; h=q[ConvexHull(q).vertices]; h2=np.roll(h,-1,0); e=h2-h; n=np.c_[e[:,1],-e[:,0]]; d=(n*h).sum(1); H.append(np.min(np.where(D@n.T>1e-9,d/np.maximum(D@n.T,1e-9),9),axis=1))
    H=gaussian_filter1d(gaussian_filter1d(np.array(H),1.0,axis=0,mode='nearest'),1.2,axis=1,mode='wrap')+gap; knee=np.argmin(abs(ys-.52)); fl=np.interp(ys,*np.array(o['flare']).T)
    for j in range(knee): H[j]=(.5*H[knee]+.5*np.maximum(H[j],H[knee]*.8))*fl[j] if o['hem']<.4 else H[j]
    C=np.stack([H*D[:,0]+c0[0],np.broadcast_to(ys[:,None],H.shape),H*D[:,1]+c0[1]],-1); s=np.linalg.norm(np.roll(C,-1,1)-C,axis=-1); X=np.zeros((len(M.uv),3)); names=[p.name for p in pt.panels]
    f0=NA//2; quarter=NA//4      # direction 0 is the front; the side seams sit at plus and minus 90 degrees
    def ring(side,x,y):      # share x of the way from the middle (front or back) to the side seam, along the curve
        r=np.zeros((len(x),3)); fy=np.clip((y-ys[0])/.01,0,len(ys)-1.001); j0=fy.astype(int); w=fy-j0
        for j,wj in ((j0,1-w),(j0+1,w)):
            for jj in np.unique(j):
                m=j==jj; ii=(f0+np.arange(-quarter,quarter+1)) if side else np.arange(-quarter,quarter+1)%NA; c=C[jj][ii]; L=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]; mid=L[quarter]; xx=x[m]; t=np.where(xx<0,mid*(1+xx),mid+(L[-1]-mid)*xx); r[m]+=wj[m][:,None]*np.stack([np.interp(t,L,c[:,k]) for k in range(3)],1)
        return r
    fr=B.N[u][:,2]>.05; fs=P[fr&(P[:,1]>1.15)&(P[:,2]>-.03)]; lin,ner=LinearNDInterpolator(fs[:,:2],fs[:,2]),NearestNDInterpolator(fs[:,:2],fs[:,2])
    for i,n in enumerate(names):
        m=M.pid==i; x,y=M.uv[m,0],M.uv[m,1]
        if n in('front','back'):
            A_=ring(n=='front',x/D_W,np.minimum(y,1.30))
            if n=='front':
                x=np.sign(x)*np.where(abs(x)>.11,.11+(abs(x)-.11)*.35,abs(x)); z=lin(x,y); z=np.where(np.isfinite(z),z,ner(x,y))+.008; w=smooth(1.255,1.315,y)[:,None]; A_=A_*(1-w)+np.c_[x,y,z]*w
            X[m]=A_
        else:      # round the back of the neck, from one end of the front to the other
            e=X[M.curve[('front','shL')]].mean(0); nk=P[(abs(P[:,1]-1.495)<.012)&(P[:,2]<.06)]; back=nk[abs(nk[:,0])<.02,2].min()-.004; K=61; th=np.linspace(-1,1,K)*np.pi/2; c=np.c_[-np.sin(th)*e[0],e[1]+(1.495-e[1])*np.cos(th),e[2]+(back-e[2])*np.cos(th)]; near=u[(P[:,1]>1.38)&(P[:,1]<1.58)]; T_=cKDTree(B.P[near])
            def lift(c,g):      # out of the skin along its normal, g above it
                d,q=T_.query(c,k=4); w_=1/(d+1e-4); w_/=w_.sum(1,keepdims=True); n_=norm((B.N[near[q]]*w_[...,None]).sum(1)); h_=((c-(B.P[near[q]]*w_[...,None]).sum(1))*n_).sum(1); return c+n_*np.maximum(g-h_,0)[:,None],n_
            for _ in range(600):      # a string pulled tight round the neck: it lies on the skin and leaves the shoulder without a corner
                c[1:-1]=.5*c[1:-1]+.25*(c[:-2]+c[2:]); c[K//2,1]=1.495; c[1:-1]=lift(c,.0035)[0][1:-1]
            n_=lift(c,.0035)[1]
            for _ in range(8): n_[1:-1]=norm(n_[1:-1]*.5+.25*(n_[:-2]+n_[2:]))
            t_=norm(np.gradient(c,axis=0)); wd=norm(np.cross(n_,t_)); wd*=np.where((wd*wd[K//2]).sum(1)<0,-1,1)[:,None]*np.sign(wd[K//2,1]); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]; at=(x/D_NAPE+1)/2*l[-1]; f_=lambda a:np.stack([np.interp(at,l,a[:,k]) for k in range(3)],1)
            for side,k in (('shL',l/l[-1]),('shR',1-l/l[-1])): q=X[M.curve[('front',side)]]; q=q[np.argmin(abs(q[:,0]))]-q[np.argmax(abs(q[:,0]))]; w_=smooth(0,.42,k)[:,None]; wd=norm(wd*w_+norm(q)*(1-w_))      # it leaves the front lying flat on the shoulder and turns upright along the neck
            X[m]=lift(f_(c)+norm(f_(wd))*y[:,None],.003)[0]; print('strap',round(l[-1],3),'m round',flush=True)
    # Below the armpit the front is placed round the body, above it straight in front of it, and in between it would crumple beside the edge round the arm. There every vertex goes where a curved surface through the cloth about 2 cm around it has it.
    F_=M.pid==0; a,b=abs(M.uv[:,0]),M.uv[:,1]; T_=cKDTree(M.uv[F_]); Q=X[F_].copy(); k=smooth(.06,.10,a)*smooth(1.17,1.22,b)*smooth(1.42,1.37,b)
    for i in np.where(F_&(k>0))[0]:
        n=np.array(T_.query_ball_point(M.uv[i],.065)); n=n[T_.data[n,0]*M.uv[i,0]>0]; d=(T_.data[n]-M.uv[i])/.022; w=np.exp(-(d*d).sum(1)/2)[:,None]; X[i]+=k[i]*(np.linalg.lstsq(np.c_[np.ones(len(d)),d,d*d,d[:,0]*d[:,1]]*w,Q[n]*w,rcond=None)[0][0]-X[i])
    return merge_mean(M,X)
def sim_dress(pt,B,h=(.0095,.0050),log=''):
    t0=time.time(); o=pt.o; fabs=[ST]*3; gap=[.0030]*3; col=Collider(*armless(*B.samples(B.P,(.02,1.54)))); M=build(pt,h[0]); x=dress_place(pt,M,B); x0=x
    def cloth(M,x,ref,thick):
        """Rest lengths come from the body: tight across, long downwards where it is ruched, most at the side seams."""
        C=Cloth(M,x,fabs,gap,thick=thick); d=ref[C.ei[:,0]]-ref[C.ei[:,1]]; l=np.linalg.norm(d,axis=1); v=np.abs(d[:,1])/np.maximum(l,1e-9); uv=np.zeros((M.ng,2)); uv[M.g]=M.uv; st=np.zeros(M.ng,bool); st[M.g[M.pid==2]]=True; mid=uv[C.ei].mean(1); y=ref[C.ei].mean(1)[:,1]
        r=(o['ruche']-1)*(.45+.55*smooth(.2,1.,np.abs(mid[:,0])/D_W))*smooth(.52,.68,y if o['hem']<.4 else y+.2)*(1-smooth(1.20,1.27,y)); tight=.955+(.045*(1-smooth(.42,.56,y)) if o['hem']<.4 else 0); up=1+(tight-1); k=np.sqrt((v*(1+r))**2+(1-v*v)*up**2); k=np.where(y>1.24,.975,k); k=np.where(st[C.ei].any(1),.96,k); C.el=l*k
        for c in (('front','neck'),('front','armL'),('front','armR'),('back','top')): C.w[M.g[M.curve[c]]]=0      # the edges are cut to stay where they are (tape, boning): left free, the neckline slides off sideways and the back curls away from the skin
        return C
    C=cloth(M,x,x0,.006); C.run(col,.12,dt=1/5000,drag=40,g=0,mu=.1,selfc=False); C.run(col,.35,dt=1/5000,drag=10,mu=.5); print(log,'coarse',C.M.ng,round(time.time()-t0),'s',flush=True)
    N=build(pt,h[1]); y=transfer(M,C.x,N); C=cloth(N,y,dress_place(pt,N,B),.0036); C.run(col,.08,dt=1/8000,drag=40,mu=.5); C.run(col,.40,dt=1/8000,drag=9,mu=.55); C.run(col,.10,dt=1/10000,drag=50,mu=.8); print(log,'hung',C.M.ng,round(time.time()-t0),'s, height',C.x[:,1].min().round(3),C.x[:,1].max().round(3),'speed',round(float(np.linalg.norm(C.v,axis=1).mean()),4),flush=True); return C.x
def ruched(pt,M,x,a):
    """Gathers: soft folds across the body, deepest at the side seams, where the cloth is drawn together. a: depth, m."""
    u=np.zeros((M.ng,2)); u[M.g]=M.uv; s=np.abs(u[:,0])/D_W; y=u[:,1]; bk=np.zeros(M.ng); bk[M.g[M.pid==1]]=1.; t=np.zeros(M.ng,bool); t[M.g[M.pid==2]]=True; f=np.zeros(M.ng)
    for k,(l,q,b) in enumerate(((.034,.9,1.),(.021,1.7,.8),(.013,2.6,.4))): p=2*np.pi*(y+.010*np.sin(q*6*u[:,0]+k*2+bk*(1-s)*3)+.006*np.sin(y*31+k))/l; f+=b*(np.abs(np.cos(p/2))**.7*2-1.2)*(.6+.4*np.sin(y*23*q+k*1.7))
    lo=pt.o['hem']; w=(.25+.75*smooth(.25,1.,s))*(1-smooth(1.13,1.20,y))*(smooth(lo+.015,lo+.05,y) if lo>.4 else smooth(.56,.70,y))*~t; return x+vnormals(x,M.T)*(a*.5*(f+.6)*w)[:,None]
def even_hem(P,top=.15,far=.27):
    """The hem of a long dress touched the floor while it was draped and curls outwards at the sides. Below `top` the cloth goes on as straight as it comes down from `far`, and the hem runs level."""
    P=P.copy(); m=np.where(P[:,1]<far)[0]; Q=P[m]; cz=Q[:,2].mean(); a=np.arctan2(Q[:,0],Q[:,2]-cz); r=np.hypot(Q[:,0],Q[:,2]-cz); y=Q[:,1]; low=np.where(y<top)[0]; band=np.where(y>=top)[0]; gap=lambda i,J:np.abs((a[J]-a[i]+np.pi)%(2*np.pi)-np.pi)
    d=np.zeros(len(m)); dy=np.zeros(len(m)); rim=np.where(y<y.min()+.03)[0]; rim=np.array([i for i in rim if y[i]<=y[rim[gap(i,rim)<.05]].min()+.004]); h=lambda i,s:np.average(y[rim],weights=np.exp(-(gap(i,rim)/s)**2/2)+1e-12)
    for i in low:
        w=np.exp(-(gap(i,band)/.07)**2/2); X=np.c_[np.ones(len(band)),y[band]-top]; c=np.linalg.solve((X*w[:,None]).T@X,(X*w[:,None]).T@r[band]); u=np.exp(-(gap(i,low)/.05)**2/2-((y[low]-y[i])/.006)**2/2)
        k=smooth(top,top-.05,y[i]); d[i]=k*(c[0]+c[1]*(y[i]-top)-(u*r[low]).sum()/u.sum()); dy[i]=(h(i,.7)-h(i,.05))*np.clip((top-y[i])/(top-h(i,.05)),0,1)
    for _ in range(2): d[low]=[(u:=np.exp(-(gap(i,low)/.09)**2/2-((y[low]-y[i])/.005)**2/2))@d[low]/u.sum() for i in low]      # inner and outer side of the hem go the same way
    q=(r+d)/r; P[m]=np.c_[Q[:,0]*q,y+dy,cz+(Q[:,2]-cz)*q]; return P
def plain_hem(I,uv,y,free=.24,full=.36):
    """Takes the dents of the curled hem (even_hem) out of a picture of bake_map too: `free` above the hem there are no folds, from `full` on all of them. uv: places in the picture, 0..1, y: heights of the same vertices."""
    n=I.shape[1]; low=y<full+.02; u0,u1=(uv[low,0].min()*n-16,uv[low,0].max()*n+16); v=(1-(np.arange(n)+.5)/n); k=np.polyfit(uv[low,1],y[low],1); w=smooth(free,full,np.polyval(k,v))[:,None,None]; x=np.arange(n); m=(x>u0)&(x<u1); I=I.copy()
    for h in (I[:n],I[n:]): h[:,m]=.5+(h[:,m]-.5)*w
    return I
def make_dress(id,o,B,a):
    pt=dress_pattern(o); M,x,xF=sim_cached(a,id,lambda **k:drape(lambda b,c:sim_dress(pt,b,log=id+(' woman' if c else ' man')),B,True,**k),pt,.0050); x,xF=(ruched(pt,M,q,o['folds']) for q in (x,xF)); E=[('front','neck'),('front','armL'),('front','armR'),('front','hem'),('back','hem'),('back','top'),('strap','low'),('strap','up')]; pt.styles={k:3 for k in E}|{'shL':0,'shR':0,'endL':0,'endR':0}
    q=dict(id=id,h=.0125 if o['hem']>.4 else .0165,smooth=2,clear=.0026,fine={'neck':.0062,'armL':.007,'armR':.007,'top':.008,'low':.007,'up':.007,'hem':.0115},thick={JERSEY:.0012},hem_k=1.7,hems={(p,c):.016 if c=='hem' else .007 for p,c in E}); L=lambda x,*k:np.concatenate([loop(pt,M,x,*i) for i in k])
    op=lambda x:[(L(x,('front','neck')),.022),(L(x,('front','armL'),('front','armR'),('back','top')),.024),(L(x,('strap','low'),('strap','up')),.03),(L(x,('front','hem'),('back','hem')),.05)]; g=both(pt,B,M,x,xF,q,op,kind='dress'); I=bake_map(pt,g,M,x,xF,1536,f'{OUT}/{id}.jpg')
    if o['hem']<.4: from PIL import Image; g.update({k:even_hem(even_hem(g[k])) for k in('P','PF')}); Image.fromarray((np.clip(plain_hem(I,g['uv']/g['size'],g['P'][g['rg'],1]),0,1)*255+.5).astype(np.uint8)).save(f'{OUT}/{id}.jpg',quality=92,subsampling=0)
    save(g,dict(kind='top',dress=1,hem=lowest(op(x),op(xF)),map=id+'.jpg'),id); return g
def make_minidress(B,a): return make_dress('minidress',MINI,B,a)
def make_gown(B,a): return make_dress('gown',GOWN,B,a)

KNIT=dict(w=.262,w_hem=.254,hem=.876,under=1.226,hps=(.082,1.482),tip=(.214,1.449),arm_x=.200,neck_f=1.385,neck_b=1.458,back_dy=-.004,bicep=.355,sleeve=.520,wrist=.20,hem_rib=dict(h=.055,len=.92),cuff=dict(h=.06,len=.175),collar=dict(h=.066,scale=(1.,.90)))
KN=dict(rho=.27,stretch=3e-3,squash=5e-3,bend=2.2e-5); KR=dict(rho=.32,stretch=5e-3,squash=4e-3,bend=4e-5)
def make_turtleneck(B,a):
    o_=KNIT; H=o_['collar']['h']; r=.0042; g_=.0034; o2=2*g_+.0012
    rows=[(.004,.0010,.004,False),(.020,.0012,.02,False),(.040,.0012,.04,False),(.055,.0012,.055,False),(H-.004,.0014,H-.002,False)]       # stand, then roll over the top and come down outside
    roll=[(H-.0015+.0030*np.sin(x),.0014+(o2-.0014)*(1-np.cos(x))/2+.0,H+.004*x,False) for x in np.radians((35,75,110,150))]; down=[(H-.006,o2+.0008,H+.018,False),(H*.72,o2+.0016,H+.032,False),(H*.52,o2+.0022,H+.046,False),(H*.32,o2+.0030,H+.060,False),(H*.14,o2+.0042,H+.072,False),(H*.04,o2+.0052,H+.0785,False)]
    low=[(H*.04,o2+.0050,H+.084,False,.0065)]+[(H*.04,o2+.0048-.0013*x,H+.0885+.001*x,x>2,.0115+[0,.0008,.0008,0][x]) for x in range(4)]; back=[(H*.06,o2+.0002,H+.084,True,.004),(H*.55,o2-.0008,H+.045,True)]
    pt,M,x,xF=draped(a,'turtleneck',B); st=pt.p('collar').strip; st['rows']=rows+roll+down+low+back; st['tall']=2*H+.032; st['jig']=lambda u,tv:np.clip((tv-H)/.07,0,1)*(tv<H+.066)*(.0030*np.sin(u/.53*2*np.pi*2+.7)+.0018*np.sin(u/.53*2*np.pi*5+2.))
    o=dict(id='turtleneck',h=.0112,even={('collar','seam'):(.016,.02)},fine={'neck':.0068,'wrist':.0075},thick={JERSEY:.002,RIB:.003}); op=lambda x:[(loop(pt,M,x,'collar','free'),.035),(loop(pt,M,x,'cuffL','free'),.035),(loop(pt,M,x,'cuffR','free'),.035),(loop(pt,M,x,'hemrib','free'),.05)]; return top_done(pt,B,M,x,xF,o,op,neck=1.)

SHIRT=dict(w=.278,w_hem=.274,hem=.806,under=1.216,hps=(.086,1.480),tip=(.217,1.449),arm_x=.203,neck_f=1.392,neck_b=1.457,back_dy=.012,bicep=.390,sleeve=.528,wrist=.245,open=(.012,.085),cuff=dict(h=.062,len=.215),stand=dict(h=.030,scale=(1.,.955)),leaf=dict(h=.043,point=.072,lean=.012,scale=(1.0,1.07)))
PO=dict(rho=.13,stretch=6e-4,squash=1.5e-3,bend=1.4e-5); PS=dict(rho=.30,stretch=4e-4,squash=6e-4,bend=4e-4)
def make_shirt(B,a):
    pt,M,x,xF=draped(a,'shirt',B); o_=SHIRT
    f=pt.p('front'); y0,y1=o_['hem'],o_['neck_f']-o_['open'][1]-.004; f.lines=[(poly([.0165,y0],[.0165,y1]),9),(poly([-.0125,y0],[-.0125,y1]),7),(np.array([[.075,1.262],[.075,1.165],[.128,1.148],[.181,1.165],[.181,1.262]]),4)]; pt.p('back').lines=[(poly([-.225,1.385],[.225,1.385]),5)]
    pt.styles={('front','hem'):8,('back','hem'):8,('stand','seam'):5,('stand','free'):0,('leaf','seam'):0,('leaf','free'):5,'slitL':5,'slitR':5,('cuffL','seam'):5,('cuffR','seam'):5,('cuffL','free'):5,('cuffR','free'):5}
    o=dict(id='shirt',h=.0114,even={'slitL':(.012,.014),'slitR':(.012,.014),('stand','seam'):(.012,.014)},fine={'neck':.0062,'neckL':.0062,'neckR':.0062,'slitL':.007,'slitR':.007,'wrist':.0085},thick={JERSEY:.0009,2:.0022},hem_k=1.5,hems={('front','hem'):.012,('back','hem'):.012,('front','slitL'):.022,('front','slitR'):.022}); op=lambda x:[(loop(pt,M,x,'stand','free'),.07),(loop(pt,M,x,'front','slitL'),.05),(loop(pt,M,x,'cuffL','free'),.035),(loop(pt,M,x,'cuffR','free'),.035),(np.concatenate([loop(pt,M,x,p,'hem') for p in('front','back')]),.05)]; return top_done(pt,B,M,x,xF,o,op,extra=lambda add,at:shirt_buttons(o_,add,at,pt))
def shirt_buttons(o,add,at,pt):
    """Four-hole buttons as small lathed discs sitting on the placket."""
    i=0; y=o['neck_f']-o['open'][1]-.012
    while y>o['hem']+.05:
        c,n=at(i,np.array([[0,y]])); e=at(i,np.array([[0,y+.01]]))[0]-c; e=norm(e-(e*n).sum()*n); r=np.cross(e,n); k=13; an=np.linspace(0,2*np.pi,k); rows=[]; uv=[]
        for rr,h in ((.0056,.0004),(.0058,.0016),(.0052,.0024),(.0040,.0021),(.0036,.0017),(.0004,.0017)): rows.append(c+n*(h+.0006)+r*(rr*np.cos(an))[:,None]+e*(rr*np.sin(an))[:,None]); uv.append(np.c_[rr*np.cos(an),rr*np.sin(an)])
        add(np.array(rows),np.array(uv),3); y-=.088
HOODIE=dict(SWEAT,w=.280,w_hem=.276,hem=.872,hps=(.092,1.480),tip=(.224,1.445),neck_f=1.375,neck_b=1.455,back_dy=.004,bicep=.400,sleeve=.516,hood=dict(h=.345,w=.262)); del HOODIE['collar']
def mirrored(pt,M,x,names,reach=.08):
    """Gives the wearer's left half of the named pieces the shape of the right half, fading out over `reach`."""
    ix={p.name:i for i,p in enumerate(pt.panels)}; y=np.zeros((len(M.uv),3)); ok=np.zeros(len(M.uv),bool); other=lambda n:n[:-1]+{'L':'R','R':'L'}[n[-1]] if n[-1] in 'LR' else n
    for n,i in ix.items():
        if not(n in('front','back') or n in names): continue
        q=np.where(M.pid==i)[0]; y[q]=sample(M,ix[other(n)],M.uv[q]*[-1,1],x)*[-1,1,1]; ok[q]=True
    d=cKDTree(x[np.unique(M.g[np.isin(M.pid,[ix[n] for n in names])])]).query(x)[0]; c=np.bincount(M.g[ok],minlength=M.ng)>0; w=(1-smooth(0,reach,d))*c*smooth(-.004,.004,x[:,0]); return x+(merge_mean(M,y,ok)-x)*w[:,None]
HD=dict(SW,rho=.48,bend=8e-5)
def carried(pt,M,x,xF,names,seams,gap=.0045):
    """The same pieces lying on the woman's shoulders as on the man's: they move along with the seam they hang from and give way to what is under them. (A hood of its own flops to one side.)"""
    on=np.isin(M.pid,[i for i,p in enumerate(pt.panels) if p.name in names]); H=np.zeros(M.ng,bool); H[M.g[on]]=True; S=np.unique(np.concatenate([M.g[M.curve[k]] for k in seams])); H[S]=False; h=np.where(H)[0]; D=xF[S]-x[S]; m=D.mean(0)
    d,i=cKDTree(x[S]).query(x[h],k=24); w=np.exp(-(d-d[:,:1])**2/.02**2); w/=w.sum(1,keepdims=True); y=xF.copy(); e=m+((D-m)[i]*w[...,None]).sum(1)*np.exp(-(d[:,:1]/.07)**2); n=vnormals(xF,M.T); b=np.unique(M.g[~on]); t=cKDTree(xF[b]); L=lap(M.ng,M.T); q=np.zeros_like(xF); q[S]=D; q[h]=e
    for _ in range(12):
        y[h]=x[h]+q[h]; k=b[t.query(y[h])[1]]; r=((y[h]-xF[k])*n[k]).sum(1); near=np.linalg.norm(y[h]-xF[k],axis=1)<.03; q[h]+=n[k]*(np.clip(gap-r,0,None)*near)[:,None]; z=L@q; q[h]=.5*q[h]+.5*z[h]
    y[h]=x[h]+q[h]; return y
def hooded(pt,M,x,y):
    """The hood of drape x on drape y. A hood falls differently every time; when only one body is draped again it keeps the shape that everybody knows."""
    return carried(pt,M,x,y,('hoodL','hoodR'),[(p,'neck'+s) for p in('front','back') for s in 'LR'])
def make_hoodie(B,a):
    pt,M,x,xF=draped(a,'hoodie',B); d=np.load(f'{a.cache}/hoodie.npz'); own,x=(mirrored(pt,M,q,('hoodL','hoodR')) for q in(opened(pt,M,d['hood']) if 'hood' in d.files else x,x)); xF=hooded(pt,M,own,xF)
    yb=HOODIE['hem']; pk=np.array([[-.150,yb],[-.150,yb+.045],[-.092,yb+.165],[.092,yb+.165],[.150,yb+.045],[.150,yb]]); pt.p('front').lines=[(pk,4)]; pt.styles={('hoodL','open'):3,('hoodR','open'):3}
    o=dict(id='hoodie',h=.0122,even={'neckL':(.014,.018),'neckR':(.014,.018)},fine={'open':.0085,'nf':.0085,'nb':.0085,'neckL':.0085,'neckR':.0085,'wrist':.0085},thick={JERSEY:.0022,RIB:.0036},hem_k=1.6,lining=('hood',),lining_t=.0013,hems={('hoodL','open'):.022,('hoodR','open'):.022}); op=lambda x:[(np.r_[loop(pt,M,x,'hoodL','open'),loop(pt,M,x,'hoodR','open')],.05),(loop(pt,M,x,'cuffL','free'),.035),(loop(pt,M,x,'cuffR','free'),.035),(loop(pt,M,x,'hemrib','free'),.05)]; return top_done(pt,B,M,x,xF,o,op,extra=lambda add,at:cords(add,at,pt))
def cords(add,at,pt):
    """Two drawstrings hanging down the chest from the front of the hood."""
    i=[p.name for p in pt.panels].index('front'); nf=HOODIE['neck_f']
    for sg,L in ((1,.205),(-1,.185)):
        y=np.linspace(0,1,30); q=np.c_[sg*(.020+.012*y+.004*np.sin(y*5+sg)),nf-.004-L*y]; p,n=at(i,q); h=.0030+.005*np.exp(-y*12); C_=p+n*h[:,None]; t=norm(np.gradient(C_,axis=0)); b=norm(np.cross(n,t)); m=np.cross(t,b)*-1; m=norm(np.cross(b,t)); b=-b; r=np.full(30,.0024); r[-5:]=[.0026,.0028,.0028,.0027,.0008]; r[0]=.0012; k=9; an=np.linspace(0,2*np.pi,k); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(C_,axis=0),axis=1))]
        add(C_[:,None]+(np.cos(an)[None,:,None]*b[:,None]+np.sin(an)[None,:,None]*m[:,None])*r[:,None,None],np.stack([np.repeat(l[:,None],k,1),np.repeat(an[None]*.0013,30,0)],-1),2)
# ---- trousers
DENIM=dict(rho=.42,stretch=4e-4,squash=9e-4,bend=1.3e-4); TWILL=dict(rho=.27,stretch=5e-4,squash=1e-3,bend=5e-5); BAND=dict(rho=.6,stretch=6e-4,squash=8e-4,bend=6e-4)
JEANS=dict(fc=[(0,1.012),(0,.858),(-.044,.762)],bc=[(.022,1.034),(.004,.868),(-.084,.755)],side=[(.217,1.012),(.237,.840),(.203,.48),(.208,.068)],bside=[(.235,1.012),(.244,.840),(.214,.48),(.224,.068)],fin=[(-.044,.762),(.009,.48),(.007,.068)],bin=[(-.084,.755),(-.004,.48),(-.002,.068)],band=.034,ring=(3.,60.),slant=(.012,-.012))   # slant: the hem rises over the instep and drops at the heel
CHINOS=dict(JEANS,side=[(.217,1.012),(.237,.840),(.203,.48),(.203,.066)],bside=[(.235,1.012),(.244,.840),(.214,.48),(.219,.066)],ring=(7.,160.))
SHORTS=dict(fc=[(0,1.012),(0,.858),(-.044,.762)],bc=[(.022,1.034),(.004,.868),(-.084,.755)],side=[(.217,1.012),(.237,.840),(.247,.735),(.258,.640)],bside=[(.235,1.012),(.244,.840),(.254,.735),(.266,.640)],fin=[(-.044,.762),(-.030,.690),(-.026,.612)],bin=[(-.084,.755),(-.068,.685),(-.062,.607)],band=.034,ring=(0.,12.),slant=(.0,.0),ease=.05,fall=.03,grip=.68)   # to the middle of the thigh; the hem rises at the side seam
SHELL=dict(rho=.14,stretch=6e-4,squash=1.5e-3,bend=2.2e-5)
def trouser_pattern(o):
    pt=Pattern(); pt.o=o; low=o['side'][-1][1]
    def hard(M):
        """A turned and stitched hem is a stiff ring, and heavy cloth keeps a leg round on its way there: how much harder it is to bend, by height."""
        u=getattr(M,'flat',M.uv); m=M.pid<len(pt.panels)-1; k=np.full(M.ng,1e9); np.minimum.at(k,M.g[m],1+o['ring'][0]*(1-smooth(low+.10,low+.32,u[m,1]))+o['ring'][1]*(1-smooth(low+.018,low+.034,u[m,1]))); k[k>1e8]=1; return k
    pt.hard=hard
    def leg(front):
        c,sd,ins=(o['fc'],o['side'],o['fin']) if front else (o['bc'],o['bside'],o['bin']); cr=join(poly(c[0],[c[1][0]+(c[0][0]-c[1][0])*.25,c[1][1]+.02]),bez([c[1][0]+(c[0][0]-c[1][0])*.25,c[1][1]+.02],[c[1][0],c[1][1]-.045],[c[2][0]*.45,c[2][1]+(.004 if front else .008)],c[2],24)); w,h,k,b=map(np.array,sd); side=join(bez(b,b+(k-b)*.4,k-(k-b)*.3,k,16),bez(k,k+(k-b)*.3+[0,0],h-[0,o.get('ease',.14)],h,24),bez(h,h+[0,.065],w-[(w-h)[0]*.35,.06],w,16)); p0,k1,b1=map(np.array,ins); inn=join(bez(p0,p0+[.018,-o.get('fall',.09)],k1+(k1-b1)*.35,k1,24),bez(k1,k1+(b1-k1)*.35,b1-(b1-k1)*.35,b1,16)); r=o['slant'][0 if front else 1]*4/3; return cr,inn,side,poly(w,c[0]),bez(b1,b1+(b-b1)*.3+[0,r],b-(b-b1)*.3+[0,r],b,24)
    for s in 'LR':
        for front in (True,False):
            cr,inn,side,waist,hem=leg(front); cu=[('crotch',cr),('inseam',inn),('hem',hem),('side',side),('waist',waist)]
            if (s=='R')==front: cu=[(n,flipx(c)) for n,c in cu][::-1]     # mirrored pieces
            pt.add(Panel(('f' if front else 'b')+s,cu))
    for s in 'LR': pt.sew+=[(('f'+s,'side'),('b'+s,'side'),True),(('f'+s,'inseam'),('b'+s,'inseam'),True)]
    pt.sew+=[(('fL','crotch'),('fR','crotch'),True),(('bL','crotch'),('bR','crotch'),True)]
    L=2*(plen(dict(pt.p('fL').curves)['waist'])+plen(dict(pt.p('bL').curves)['waist'])); pt.add(Panel('band',strip=dict(along=[(('fR','waist'),True),(('fL','waist'),True),(('bL','waist'),True),(('bR','waist'),True)],length=L,height=o['band'],scale=(1.,.975),profile=[(0,.0),(.001,.9),(.004,1.),(.017,1.),(.030,1.)]),part=1)); return pt
def leg_axis(B,y):
    """Centre and half circumference of the left leg by height, measured on the body."""
    P=B.P[B.used]; W=(B.arm+B.W[:,8]+B.W[:,12])[B.used]; P=P[(P[:,0]>0)&(W<.3)]; Y=np.linspace(.03,.76,30); c=[]
    for q in Y: k=P[np.abs(P[:,1]-q)<.014]; c.append([(k[:,0].min()+k[:,0].max())/2,(k[:,2].min()+k[:,2].max())/2] if q>.10 else None)
    k=next(i for i,v in enumerate(c) if v); c=np.array([c[k]]*k+c[k:]); return np.interp(y,Y,c[:,0]),np.interp(y,Y,c[:,1])
def spread(P,k): Q=P.copy(); Q[:,0]+=np.sign(P[:,0])*k*smooth(.90,.55,P[:,1])*smooth(0,.02,np.abs(P[:,0])); return Q
def place_trousers(pt,M,B,k):
    X=np.zeros((len(M.uv),3))
    for i,p in enumerate(pt.panels):
        m=M.pid==i; u=M.uv[m]
        if p.name=='band': continue
        front,L=p.name[0]=='f',p.name[1]=='L'; mir=(not L)==front; x=u[:,0]*(-1 if mir else 1); y=u[:,1]; cu=dict(p.curves); f=lambda n:(lambda c:(c*[-1,1] if mir else c))(cu[n]); sd=f('side'); inn=f('inseam'); sd=sd[np.argsort(sd[:,1])]; inn=inn[np.argsort(inn[:,1])]; cr=f('crotch'); cr=cr[np.argsort(cr[:,1])]; xs=np.interp(y,sd[:,1],sd[:,0]); xi=np.where(y<inn[-1,1],np.interp(y,inn[:,1],inn[:,0]),np.interp(y,cr[:,1],cr[:,0])); w=np.maximum(xs-xi,.05); q=(x-xi)/w   # 0 inner edge .. 1 side seam
        cx,cz=leg_axis(B,np.minimum(y,.76)); R=np.maximum(w*2/np.pi/2*1.12,.055); ph=(q-.5)*np.pi; Lx=cx+k*smooth(.90,.55,y)+R*np.sin(ph); Lz=cz+R*np.cos(ph)*(1 if front else -1); th=q*np.pi/2; Ux=.212*np.sin(th); Uz=.018+.168*np.cos(th)*(1 if front else -1); t=smooth(.70,.89,y); X[m]=np.stack([(Lx*(1-t)+Ux*t)*(1 if L else -1),y,Lz*(1-t)+Uz*t],1)
    m=M.pid==len(pt.panels)-1; off,ny,nx,ch=M.strips['band']; g=merge_mean(M,X,~m)[M.g[ch]]; kk=np.arange(m.sum())%nx; X[m]=g[kk]+M.uv[m][:,1:]*[[0,1,0]]; return merge_mean(M,X)
def sim_trousers(pt,B,fabs,gap,cut=None,h=(.015,.009,.0058),layers=(),log='',hang=1.,pull=10.):
    """Trousers on one body without its arms, standing with its feet apart at first; the band is fastened at its height, then the legs close and the cloth hangs."""
    t0=time.time(); layers=[tuple(q[thin(l_[0],.0045)] for q in l_) for l_ in (layered(l,bool(cut)) for l in layers)]; cut=cut or trouser_man; lay=lambda *b:Collider(*b,layers=layers); say=lambda k,C:print(log,k,C.M.ng,round(time.time()-t0),'s speed',round(float(np.linalg.norm(C.v,axis=1).mean()),4),flush=True)
    def tug(C,k):
        """A hand at each hem that draws the leg down straight, no further than the pattern has it, with k times its weight: what is caught on the calf or the shoe would stay there and bulge over the shin."""
        M=C.M; m=(M.pid<len(pt.panels)-1)&(M.uv[:,1]<pt.o.get('grip',.13)); q=np.zeros(M.ng); y=np.full(M.ng,9.); q[M.g[m]]=9.8*k; y[M.g[m]]=M.uv[m,1]; C.pull=(q,y); return C
    sp=.055; span=(-.1,1.15); legs=lambda k:(lambda b:tuple(q[b[2]<.3] for q in b))(B.samples(spread(B.P,k),span)); band=len(pt.panels)-1; M=build(pt,h[0]); W=turned(pt,M,cut) if cut else M; C=Cloth(W,place_trousers(pt,M,B,sp),fabs,gap,thick=.007); on=np.unique(M.g[M.pid==band]); yb=C.x[on,1].copy(); open_=Collider(*legs(sp))
    tug(C,pull)
    for i in range(10): C.run(open_,.05,dt=1/2000,g=0,drag=30,selfc=False,mu=0,wind=1.5); C.x[on,1]=yb; C.v[on,1]=0
    pin=lambda C:C.w.__setitem__(np.unique(C.M.g[C.M.pid==band]),0.); pin(C); C.run(open_,.5,dt=1/3000,drag=12,mu=.03,selfc=False); C.run(moving([legs(sp*(1-smooth(0,1,t))) for t in np.linspace(0,1,8)],Collider),.6,dt=1/3000,drag=9,mu=.04); col=lay(*legs(0)); C.run(col,.8,dt=1/3000,drag=9,mu=.02); say('fastened',C)
    for i,(h_,T) in enumerate(((h[1],.7*hang),(h[2],.5*hang))):
        W,y=refine(pt,M,C.x,h_,cut); M=W; C=tug(Cloth(W,y,fabs,gap,thick=min(.0055,h_*.75)),pull*(i==0)); on=np.unique(M.g[M.pid==band]); yb=C.x[on,1].copy(); dt=1/(5000 if i==0 else 8000)
        for _ in range(6): C.run(col,.015,dt=dt,drag=40,mu=.05); C.x[on,1]=yb; C.v[on,1]=0      # the band lies down evenly again
        pin(C); C.run(col,T,dt=dt,drag=9,mu=.3)
    C.run(col,.10,dt=1/8000,drag=50,mu=.5); say('hung',C); return C.x
def pocket(cx,cy,w,h): return [[cx-w/2,cy+h/2],[cx-w/2,cy-h*.38],[cx,cy-h/2],[cx+w/2,cy-h*.38],[cx+w/2,cy+h/2]]   # sides and bottom; the top edge is a line of its own, so that the corners stay crisp
def hip_dart(u,d):
    """Takes d out of the length of the side seam above the hip, or it lies there in a pleat."""
    u[:,1]-=d*smooth(.12,.21,np.abs(u[:,0]))*smooth(.86,.99,u[:,1]); return u
def trouser_man(p,u):
    if p.name=='band': return u
    y=u[:,1]; u=hip_dart(u.copy(),.009); u[:,1]+=.004*(1-smooth(.12,.40,y))*(p.name[0]=='f'); return u
def trouser_cut(p,u):
    """A woman's trousers: a smaller waist, more room at hip and thigh, a slimmer lower leg."""
    u=u.copy()
    if p.name=='band': u[:,0]*=.985; return u
    y=u[:,1]; k=np.interp(y,[.05,.30,.48,.66,.77,.86,.93,1.012],[.905,.905,.925,1.005,1.065,1.035,.995,.965]); m=-1. if (p.name[1]=='R')==(p.name[0]=='f') else 1.; c=m*np.interp(y,[.76,.95],[.10,0]); u=hip_dart(u,.018); u[:,0]=c+(u[:,0]-c)*k
    u[:,1]+=.007*(1-smooth(.12,.45,y))+(.006*(1-smooth(.12,.40,y)) if p.name[0]=='f' else .015*(smooth(.12,.40,y)-smooth(.46,.74,y)))      # less over the shin, and in the hollow of the knee, where it would gather in a pleat
    return u
def make_jeans(B,a,id='jeans'):
    J=id=='jeans'; pt=trouser_pattern(JEANS if J else CHINOS); cloth=DENIM if J else TWILL; fabs=[BAND if p.part else cloth for p in pt.panels]; gap=[.0035]*len(pt.panels); ly=under(a,('sneakers',)); M,x,xF=sim_cached(a,id,lambda **k:drape(lambda b,c:sim_trousers(pt,b,fabs,gap,cut=c,layers=ly,log=id+(' woman' if c else ' man')),B,trouser_cut,**k),pt,.0058)
    for p in pt.panels[:4]:
        mir=(p.name[1]=='R')==(p.name[0]=='f'); f=lambda c:np.array(c,float)*([-1,1] if mir else [1,1])
        fly=lambda e:(f(join(poly([.036-e,1.012],[.036-e,.90]),bez([.036-e,.90],[.036-e,.872+e],[.02,.860+e],[.002,.856+e],8))),7)
        if p.name[0]=='f': p.lines=[(f(bez([.115,1.012],[.120,.950],[.17,.915],[.2605,.905],20) if J else poly([.165,1.012],[.252,.875])),4 if J else 5)]+([fly(0),fly(.006)] if p.name=='fL' else [])
        else: p.lines=[(f(pocket(.131,.866,.138,.150)),4),(f(poly([.062,.941],[.200,.941])),4),(f(poly([.018,.978],[.250,1.000])),4)] if J else [(f(poly([.070,.925],[.200,.930])),5),(f(poly([.070,.913],[.200,.918])),7)]
        if not J: p.lines.append((f(poly([.105,.066],[.106,.48],[.112,.80]) if p.name[0]=='f' else poly([.108,.066],[.106,.48],[.114,.74])),13))      # pressed crease
    pt.styles={'inseam':4 if J else 1,'crotch':4 if J else 1,'side':1,'hem':6 if J else 8,('band','seam'):4 if J else 1,'waist':4 if J else 1}
    o=dict(id=id,h=.0165,fine={'hem':.011,'waist':.012},thick={0:.0016 if J else .0012,1:.0034},hem_k=1.8,hems={(p,'hem'):.02 for p in('fL','bL','fR','bR')},over=f'{a.cache}/sneakers_layer.npz'); op=lambda x:[(np.concatenate([loop(pt,M,x,p+s,'hem') for p in 'fb']),.03) for s in 'LR']+[(loop(pt,M,x,'band','free'),.03)]; g=both(pt,B,M,x,xF,o,op,kind='bottom'); bake_map(pt,g,M,x,xF,1024,f'{OUT}/{id}.jpg'); save(g,dict(kind='bottom',map=id+'.jpg'),id); layer(a,id,x,xF,M.T); return g
def make_chinos(B,a): return make_jeans(B,a,'chinos')

# ---- shoes: lofted, not simulated. Every piece is closed or ends inside another one, so there is nothing to see through from any side.
def closed_spline(p,n):
    from scipy.interpolate import CubicSpline
    p=np.asarray(p,float); q=np.r_[p,p[:1]]; t=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q,axis=0),axis=1)**.5)]; c=CubicSpline(t,q,bc_type='periodic')(np.linspace(0,t[-1],1200)); d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]; u=np.linspace(0,d[-1],n+1); return np.stack([np.interp(u,d,c[:,k]) for k in range(2)],1)
def rail(c,n):
    """A curve through points, evenly resampled to n points."""
    from scipy.interpolate import CubicSpline
    c=np.asarray(c,float); t=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1)**.5)]; q=CubicSpline(t,c)(np.linspace(0,t[-1],400)); d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q,axis=0),axis=1))]; return np.stack([np.interp(np.linspace(0,d[-1],n),d,q[:,k]) for k in range(q.shape[1])],1)
# left foot, seen in its own frame: a towards the outer side, b forwards, h up. Outline of the sole, from the heel round the outer side to the toe and back.
SHOE=[(-.003,-.1715),(.022,-.164),(.0365,-.137),(.0415,-.095),(.048,-.045),(.0535,.005),(.050,.047),(.037,.087),(.015,.114),(-.013,.122),(-.036,.113),(-.0515,.085),(-.0555,.045),(-.0505,.004),(-.0465,-.045),(-.0475,-.095),(-.0435,-.137),(-.028,-.164)]
CROWN=([-.075,-.06,-.045,-.03,-.01,.01,.03,.05,.07,.09,.122],[.108,.100,.0905,.0805,.0690,.0605,.0550,.0515,.0490,.0470,.0455])
LEA,LIN,SOL,LAC,ACC,OUT_,SOCK,METAL,SUEDE=range(9)
def make_sneakers(B,a):
    Bs,B=B,B[0]
    from scipy.interpolate import LinearNDInterpolator; from scipy.ndimage import map_coordinates
    NX,NR=48,13; G=[];Ug=[];U=[];Up=[];Us=[];T=[];Tp=[];Tin=[];lines=[];parts=[];pst=[];tag=[]; ng=nu=0
    def grid(P,uv,part,nref,li=(),wrap=True,inner=0,style=0,first=None,name=''):
        """P rows x columns x 3 with outward directions nref (same shape): turns the triangles to face that way. first: geometry ids to reuse for row 0; inner: number of last rows that face inwards"""
        nonlocal ng,nu
        ny,nx=P.shape[:2]; ids=np.zeros((ny,nx),int); r0=0
        if first is not None: ids[0]=first; r0=1
        m=nx-1 if wrap else nx; ids[r0:,:m]=ng+np.arange((ny-r0)*m).reshape(-1,m)
        if wrap: ids[r0:,m]=ids[r0:,0]
        G.append(P[r0:,:m].reshape(-1,3)); ng+=(ny-r0)*m; I=np.arange(ny*nx).reshape(ny,nx); a_,b,c,d=I[:-1,:-1],I[:-1,1:],I[1:,1:],I[1:,:-1]; k=(np.add.outer(np.arange(ny-1),np.arange(nx-1))%2).astype(bool)[...,None]
        t=np.concatenate([np.where(k,np.stack([a_,b,c],-1),np.stack([a_,b,d],-1)).reshape(-1,3),np.where(k,np.stack([a_,c,d],-1),np.stack([b,c,d],-1)).reshape(-1,3)]); q=P.reshape(-1,3); f=np.cross(q[t[:,1]]-q[t[:,0]],q[t[:,2]]-q[t[:,0]])
        if (f*np.broadcast_to(nref,P.shape).reshape(-1,3)[t[:,0]]).sum()<0: t=t[:,::-1]
        k=len(parts); T.append(t+nu); nu+=ny*nx; Tp.append(np.full(len(t),k)); inn=np.repeat(np.arange(ny-1)>=ny-1-inner,nx-1); Tin.append(np.r_[inn,inn]); U.append(np.asarray(uv,float).reshape(-1,2)); Ug.append(ids.ravel()); Up.append(np.full(ny*nx,k)); Us.append(np.where(np.repeat(np.arange(ny)>=ny-inner,nx),-1,1)); lines.append(list(li)); parts.append(part); pst.append(style); tag.append(name); return ids
    arc=lambda Q,ax:np.concatenate([np.zeros_like(Q.take([0],ax)[...,0]),np.cumsum(np.linalg.norm(np.diff(Q,axis=ax),axis=-1),ax)],ax)
    fp=B.P[B.used]; cp_,cn_=B.samples(B.P)[:2]
    for sd in (1,-1):
        foot=fp[(fp[:,0]*sd>0)&(fp[:,1]<.25)]*[sd,1,1]; low=foot[foot[:,1]<.05][:,[0,2]]; c0=low.mean(0); d=np.linalg.svd(low-c0)[2][0]; d*=np.sign(d[1]); R=np.array([[d[1],-d[0]],[d[0],d[1]]]); loc=lambda P:np.c_[(P[:,[0,2]]-c0)@R.T,P[:,1]]
        def wld(L): L=np.asarray(L); w=L[...,:2]@R+c0; return np.stack([w[...,0]*sd,L[...,2],w[...,1]],-1)
        def dirw(L): L=np.asarray(L); w=L[...,:2]@R; return np.stack([w[...,0]*sd,L[...,2],w[...,1]],-1)
        fm=((cp_[:,0]*sd>0)&(cp_[:,1]<.3)); skin=Collider(np.stack([*(lambda q:(q[:,0],q[:,1],q[:,2]))(loc(cp_[fm]*[sd,1,1]))],1),(lambda n:np.c_[(n[:,[0,2]]*[sd,1])@R.T,n[:,1]])(cn_[fm]))
        O=closed_spline(SHOE,NX); s=arc(O,0); front=smooth(-.085,-.025,O[:,1]); toe=smooth(.05,.12,O[:,1]); heel=smooth(-.10,-.165,O[:,1])
        # ---- upper: from the sole line up to the collar, column by column
        cc=np.array([-.0105,-.1035]); ph=np.arctan2((O[:,1]-cc[1])/.062,(O[:,0]-cc[0])/.0425); fr=np.sin(ph); C=cc+np.c_[np.cos(ph)*.0425,np.sin(ph)*.0600]; yc=.0665+.0235*np.clip(fr,0,1)**2.4+.0195*np.clip(-fr,0,1)**3.; ys=np.full(NX+1,.001)+.003*toe
        am=-.012; bb=O[:,1]; Of=O[:-1]; L_=Of[Of[:,0]>am]; M_=Of[Of[:,0]<=am]; L_=L_[np.argsort(L_[:,1])]; M_=M_[np.argsort(M_[:,1])]; wL=lambda b:np.interp(b,L_[:,1],L_[:,0]-am); wM=lambda b:np.interp(b,M_[:,1],am-M_[:,0])
        def crown(a_,b_,y0):
            w=np.where(a_>am,wL(b_),wM(b_)); e=np.abs(a_-am)/np.maximum(w,1e-4); p=1.9+.8*smooth(-.02,.07,b_); f=np.clip((b_-.070)/(.1225-.070),0,1); return y0+(np.interp(b_,*CROWN)-y0)*np.clip(1-np.clip(e,0,1)**p,0,1)**(1/2.1)*np.clip(1-f**2.2,0,1)**(1/2.2)
        X=np.zeros((NR,NX+1,3)); h=np.linspace(0,1,400)**1.6
        for k in range(NX+1):
            q=O[k]+(C[k]-O[k])*h[:,None]; y1=crown(q[:,0],q[:,1],ys[k]); y1=np.maximum.accumulate(y1); u=np.linspace(0,1,400); bz=lambda p0,p1,p2,p3:(1-u)**3*p0+3*(1-u)**2*u*p1+3*(1-u)*u*u*p2+u**3*p3; hb=bz(0,-.10-.08*heel[k],.55-.25*heel[k],1.); yb=bz(ys[k],ys[k]+.028,yc[k]-.030,yc[k]); f=front[k]; H=h*f+hb*(1-f); Y=y1*f+yb*(1-f)
            Y=Y+(yc[k]-Y[-1])*smooth(.55,1.,np.linspace(0,1,400)); cu=np.c_[O[k]+(C[k]-O[k])*H[:,None],Y]; l=arc(cu,0); z=np.linspace(0,1,NR)**1.12*l[-1]; X[:,k]=np.stack([np.interp(z,l,cu[:,j]) for j in range(3)],1)
        X[:,-1]=X[:,0]; base=X.copy(); 
        def nrm(P):
            g0=np.gradient(P,axis=0); g1=np.empty_like(P); g1[:,1:-1]=P[:,2:]-P[:,:-2]; g1[:,0]=g1[:,-1]=P[:,1]-P[:,-2]; n=norm(np.cross(g1,g0)); return n if (n*(P-np.array([cc[0],-.02,.02]))).sum()>0 else -n
        for it in range(16):      # keep clear of the foot, softly
            q=X.reshape(-1,3); cp,cn=skin.near(q); e=((q-cp)*cn).sum(1); push=np.clip(.0040-e,0,.012)*(cp[:,2]>.004); Z=(q+cn*push[:,None]).reshape(X.shape); D=Z-base
            Ds=D.copy(); Ds[1:-1]=.5*D[1:-1]+.25*(D[:-2]+D[2:]); r=np.roll(Ds[:,:-1],1,1)+np.roll(Ds[:,:-1],-1,1); Ds[:,:-1]=.5*Ds[:,:-1]+.25*r; Ds[:,-1]=Ds[:,0]; X=base+Ds; X[0]=base[0]
        for it in range(3): Z=X.copy(); Z[1:-1]=.6*X[1:-1]+.2*(X[:-2]+X[2:]); r=np.roll(Z[:,:-1],1,1)+np.roll(Z[:,:-1],-1,1); Z[1:-1,:-1]=(.6*Z[:,:-1]+.2*r)[1:-1]; Z[:,-1]=Z[:,0]; Z[0]=X[0]; Z[-1]=X[-1]; X=Z
        N=nrm(X); ln=arc(X,0); uv=np.dstack([np.broadcast_to(s,ln.shape),ln]); W=wld(X); lref=dirw(N)
        def S(c,r,h=0.,what=0):   # point on the upper at grid position (column, row), h above it
            c,r=np.broadcast_arrays(np.asarray(c,float)%NX,np.clip(np.asarray(r,float),0,NR-1)); at=np.stack([r.ravel(),c.ravel()]); g=lambda F:np.stack([map_coordinates(F[...,k],at,order=1) for k in range(F.shape[-1])],-1).reshape(c.shape+(-1,)); p,n=g(X),norm(g(N)); return (p+n*np.asarray(h)[...,None] if np.ndim(h) else p+n*h),n
        rowat=lambda c,l:np.array([np.interp(l_,[*map_coordinates(ln,np.stack([np.arange(NR),np.full(NR,c_%NX)]),order=1)],np.arange(NR)) for c_,l_ in zip(np.ravel(c),np.ravel(np.broadcast_to(l,np.shape(c))))]).reshape(np.shape(c))   # row that lies l metres above the sole line
        fr_=(X[...,1]>-.075)&(np.arange(NX+1)<NX)[None]; pl=LinearNDInterpolator(X[fr_][:,:2],np.stack(np.meshgrid(np.arange(NR),np.arange(NX+1),indexing='ij'),-1)[fr_].astype(float))
        def onp(ab,h=0.):       # point above a plan position (a, b) on the front of the shoe
            ab=np.asarray(ab,float); q=pl(ab[...,:2]).reshape(ab.shape[:-1]+(2,)); assert np.isfinite(q).all(),(sd,ab[~np.isfinite(q).all(-1)][:3]); return S(q[...,1],q[...,0],h)
        up_=grid(W,uv,LEA,lref,[(uv[0],1)],name='upper')
        # padded collar, lining and the floor inside, which meets the sock
        rim=X[-1]; ou=norm((rim-np.r_[cc,0])*[1,1,0]); r_=.0048; sk=np.stack([cc[0]+np.cos(ph)*.030,cc[1]+np.sin(ph)*.046,np.full(NX+1,.046)],1)
        rows=[rim]+[rim-ou*r_+ou*(r_*np.cos(x))+np.array([0,0,1.])*(r_*np.sin(x)*1.25) for x in np.radians((40,80,120,160))]+[rim-ou*r_*2.05-[0,0,z] for z in (.010,.022)]+[sk*.35+(rim-ou*r_*2.)*.65*[1,1,0]+[0,0,.65*.048],sk]; Z=np.array(rows); l2=arc(Z,0); grid(wld(Z),np.dstack([np.broadcast_to(s*.45,l2.shape),l2]),LIN,dirw(np.concatenate([np.repeat(ou[None]+[0,0,.5],2,0),np.repeat(0*ou[None]+[0,0,1.],3,0),np.repeat(-ou[None]+[0,0,.3],4,0)])),[(np.c_[s*.45,0*s+.0012],1)],first=up_[-1],name='collar')
        # ---- raised pieces, sewn on: edge rows run into the upper
        def patch(c,r,h,part=SUEDE,li=(),name='patch'):
            """c, r: rows x columns of grid positions; the outer ring is sunk into the upper, everything else stands h above it."""
            H=np.full(np.shape(c),h,float); H[0]=H[-1]=-.0007; H[:,0]=H[:,-1]=-.0007; p,n=S(c,r,H); l=arc(p,0); q=np.zeros_like(p[...,:2]); q[...,1]=l; q[...,0]=arc(p[p.shape[0]//2][None],1)[0][None]; grid(wld(p),q,part,dirw(n),[(f(q),st) for f,st in li],wrap=False,name=name); return p
        ed=lambda n,e:np.r_[0,e,np.linspace(e,1-e,n)[1:-1],1-e,1]; cols=lambda a_,b_,e=.09:np.r_[a_,a_+e,[k for k in range(int(np.floor(a_)),int(np.ceil(b_))+1) if a_+.35<k<b_-.35],b_-e,b_]   # follows the columns of the upper, so that the piece lies flat on it
        kt=int(np.argmax(O[:,1])); c1=float(np.interp(-.012,O[:kt,1],np.arange(kt))); c2=float(np.interp(-.012,O[kt:-1,1][::-1],np.arange(kt,NX)[::-1])); c=cols(c1,c2); v=(c-c1)/(c2-c1); H_=.019*np.sin(np.pi*v)**.55+.021*np.exp(-((v-.5)/.17)**2)+.0045; w=ed(5,.05)[:,None]     # mudguard and toe cap in one
        patch(np.broadcast_to(c,(len(w),len(c))),np.stack([rowat(c,.0015+(H_-.0015)*x) for x in w[:,0]]),.0013,li=[(lambda q:np.c_[q[-1,2:-2,0],q[-1,2:-2,1]-.0028],7),(lambda q:np.c_[q[-1,2:-2,0],q[-1,2:-2,1]-.0050],7)],name='toe')
        c=cols(-10.6,10.6); v=c/21.2+.5; H_=.0065+.0375*(1-np.abs(2*v-1)**1.7)**.9; H_=np.minimum(H_,ln[-1][np.round(c).astype(int)%NX]*.80); w=ed(5,.05)[:,None]
        patch(np.broadcast_to(c,(len(w),len(c))),np.stack([rowat(c,.0015+(H_-.0015)*x) for x in w[:,0]]),.0013,li=[(lambda q:np.c_[q[-1,2:-2,0],q[-1,2:-2,1]-.0028],7),(lambda q:np.c_[q[-1,2:-2,0],q[-1,2:-2,1]-.0050],7)],name='counter')
        c=np.array([-1.36,-1.27,-1,0,1,1.27,1.36]); w=ed(5,.05); c=np.broadcast_to(c,(len(w),7)); patch(c,np.stack([rowat(c[0],.031+(ln[-1,0]*.985-.031)*x) for x in w]),.0027,part=ACC,li=[(lambda q:np.c_[q[1:-1,1,0]+.0020,q[1:-1,3,1]],7),(lambda q:np.c_[q[1:-1,-2,0]-.0020,q[1:-1,3,1]],7)],name='tab')
        # ---- tongue: a padded slab lying in the throat and standing up in front of the ankle
        g=lambda b_:.0085+.0055*smooth(.045,-.05,b_)   # half width of the opening
        bs=np.array([.052,.046,.036,.022,.006,-.010,-.026,-.040]); mid=np.stack([onp(np.array([am,b_]),.0006)[0] for b_ in bs]); topn=np.array([[am,-.0490,.0995],[am,-.0530,.1080],[am,-.0550,.1155],[am,-.0545,.1210]]); axis=np.r_[mid,topn]; hw=np.r_[g(bs)+.0085,[.0235,.0240,.0215,.0150]]; hw[0]=.006; th_=np.r_[[.0012,.0016,.0018,.0020,.0022,.0026,.0032,.0042],[.0056,.0068,.0068,.0052]]; tn=norm(np.gradient(axis,axis=0)); ac=np.array([1.,0,0]); un=norm(np.cross(tn,ac)); un*=np.where((un*np.array([0,1,1])).sum(1,keepdims=True)>0,1,-1)
        e=np.linspace(-1,1,9); bend=np.r_[np.full(8,np.nan),[.0095,.0115,.0125,.0125]]; topf=np.zeros((len(axis),9,3))
        for i in range(len(axis)):
            aa=am+e*hw[i]
            if i<8: topf[i]=onp(np.c_[aa,np.full(9,bs[i])],.0008+0*aa)[0]
            else: topf[i]=axis[i]+ac*(e*hw[i])[:,None]-np.array([0,1,0])*(bend[i]*np.abs(e)**2.2)[:,None]
        pad=th_[:,None]*(1-np.abs(e)[None]**4)**.5; nt=np.zeros_like(topf)
        for i in range(len(axis)): nt[i]=onp(np.c_[am+e*hw[i],np.full(9,bs[i])])[1] if i<8 else norm(un[i]*.9+np.array([.35,0,0])*e[:,None])
        F_=topf+nt*(pad+.0006)[...,None]; K_=topf-nt*(np.where(np.arange(12)<8,.0010,.0022)[:,None]*(1-np.abs(e)[None]**6)+.0003)[...,None]; loopP=np.concatenate([F_,K_[:,::-1][:,1:-1],F_[:,:1]],1); loopN=np.concatenate([nt,-nt[:,::-1][:,1:-1],nt[:,:1]],1); cap0=np.repeat(loopP[:1].mean(1,keepdims=True),loopP.shape[1],1); cen=(F_[-1]+K_[-1])/2; tip=np.concatenate([cen,cen[::-1][1:-1],cen[:1]])+np.array([0,.0008,.0030]); Z=np.concatenate([cap0,loopP,(loopP[-1:]*.55+tip[None]*.45)+[0,0,.0014],tip[None]]); Nn=np.concatenate([loopN[:1]*0+[0,1.,0],loopN,np.repeat(loopN[-1:]*.5+[0,0,1.],2,0)]); l3=arc(Z,0); a3=arc(Z,1); m9=8
        grid(wld(Z),np.dstack([a3[8:9].repeat(len(Z),0),l3[:,m9//2:m9//2+1].repeat(Z.shape[1],1)]),LIN,dirw(Nn),[(np.c_[np.linspace(.004,a3[8,8]-.004,12),np.full(12,l3[-3,4]-.004)],7)],name='tongue')
        # ---- lacing panels either side of the opening, joined in front
        U_=np.r_[np.linspace(-.046,.034,12)]; ang=np.radians(np.linspace(0,180,9))[1:-1]; inn=np.r_[np.c_[am+g(U_),U_],np.c_[am+np.cos(ang)*g(.034),.034+np.sin(ang)*.0095],np.c_[am-g(U_),U_][::-1]]; tz=norm(np.gradient(inn,axis=0)); oz=np.c_[tz[:,1],-tz[:,0]]; oz*=np.sign((oz*(inn-[am,-.005])).sum(1).mean()); wd=.0165; ny_=len(inn); vv=np.array([0,.0009,.004,.0125,.0157,.0165]); hh=np.array([.0002,.0024,.0026,.0021,.0016,-.0007]); P_=np.zeros((6,ny_,3)); Nq=np.zeros_like(P_)
        for j in range(6): z_=np.minimum(vv[j]/wd,1)*wd; ab=inn+oz*z_; h_=np.full(ny_,hh[j]); P_[j],Nq[j]=onp(ab,h_)
        P_[:,0]=onp(inn[0]+oz[0]*vv[:,None]-[0,.0004],np.full(6,-.0007))[0]; P_[:,-1]=onp(inn[-1]+oz[-1]*vv[:,None]-[0,.0004],np.full(6,-.0007))[0]; al=arc(P_[2],0); uvf=np.dstack([np.broadcast_to(al,(6,ny_)),np.broadcast_to(vv[:,None],(6,ny_))])
        Pc=np.concatenate([onp(inn+oz*.0004,np.full(ny_,-.0008))[0][None],P_]); grid(wld(Pc),np.concatenate([uvf[:1]-[0,.002],uvf]),LEA,dirw(np.concatenate([-np.c_[oz,0*oz[:,:1]][None]+Nq[:1]*.3,Nq])),[(np.c_[al[1:-1],0*al[1:-1]+.0024],7),(np.c_[al[1:-1],0*al[1:-1]+.0138],7)],wrap=False,name='facing')
        # ---- eyelets and laces
        rowsb=np.linspace(.0275,-.0415,6); ey=lambda k,q:np.array([am+q*(g(rowsb[k])+.0072),rowsb[k]])
        for k in range(6):
            for q in (1,-1):
                p,n=onp(ey(k,q),.0022); t1=norm(np.cross(n,[0,1.,0])); t2=np.cross(n,t1); an=np.linspace(0,2*np.pi,9); ringp=lambda r,h_:p+n*h_+t1*(np.cos(an)*r)[:,None]+t2*(np.sin(an)*r)[:,None]; Z=np.array([ringp(.0041,-.0004),ringp(.0037,.0008),ringp(.0025,.0009),ringp(.0019,-.0008),ringp(.0002,-.0009)]); grid(wld(Z),np.dstack([np.broadcast_to(an*.003,(5,9)),np.broadcast_to(np.arange(5)[:,None]*.001,(5,9))]),METAL,dirw(np.broadcast_to(n,Z.shape)),name='eyelet')
        def tube(path,up,w=.0066,t=.0015,n=6,part=LAC,close=False,name='lace'):
            path=np.asarray(path); m=len(path); tg=norm(np.gradient(path,axis=0)); up=np.broadcast_to(up,path.shape); sv=norm(np.cross(tg,up)); uu=np.cross(sv,tg); an=np.linspace(0,2*np.pi,n+1)+np.pi/n; w,t=np.broadcast_to(w,m)[:,None],np.broadcast_to(t,m)[:,None]; ca=np.sign(np.cos(an))*np.abs(np.cos(an))**.6; sa=np.sign(np.sin(an))*np.abs(np.sin(an))**.75
            P=np.array([path+sv*(w/2*x)+uu*(t/2*y) for x,y in zip(ca,sa)]).transpose(1,0,2); P=np.concatenate([np.repeat(path[:1,None],n+1,1),P,np.repeat(path[-1:,None],n+1,1)]); Nn=np.concatenate([np.repeat(-tg[:1,None],n+1,1),np.array([sv*x+uu*y for x,y in zip(ca,sa)]).transpose(1,0,2),np.repeat(tg[-1:,None],n+1,1)]); l=arc(P[:,0],0); grid(wld(P),np.dstack([np.broadcast_to(an*.003,(m+2,n+1)),np.broadcast_to(l[:,None],(m+2,n+1))]),part,dirw(Nn),name=name)
        def span(e0,e1,lift):
            """Lace from eyelet to eyelet: out of the hole, over the panel edge and straight across the tongue."""
            p0,n0=onp(e0,.0022); p1,n1=onp(e1,.0022); u=np.array([0,.045,.15,.32,.5,.68,.85,.955,1.]); q=e0+(e1-e0)*u[:,None]; pa,na=onp(q,0.); bow=np.array([-.0006,.0016,.0024,.0020,.0018,.0020,.0024,.0016,-.0006]); ch=p0+(p1-p0)*u[:,None]; ch[:,2]=np.maximum(ch[:,2]+.0010*np.sin(np.pi*u),pa[:,2]+np.array([.0022,.0022,.0024,.0050,.0058,.0050,.0024,.0022,.0022])); ch[:,2]+=bow+lift*np.exp(-((u-.5)/.2)**2); return ch,norm(na+[0,0,.4])
        tube(*span(ey(0,1),ey(0,-1),0.))
        for k in range(5): tube(*span(ey(k,1),ey(k+1,-1),0.0002)); tube(*span(ey(k,-1),ey(k+1,1),.0016))
        tube(*span(ey(5,1),ey(5,-1),.0006))
        kn=np.array([am,-.0335]); zt=lambda ab,h_:onp(ab)[0]+np.stack([0*np.asarray(h_),0*np.asarray(h_),h_],-1) if np.ndim(h_) else onp(ab)[0]+[0,0,h_]
        kp=zt(kn,.0105); tube(np.array([kp+[-.0058,.0005,-.0008],kp+[-.003,.0003,.0006],kp+[0,0,.0010],kp+[.003,-.0003,.0006],kp+[.0058,-.0005,-.0008]]),[0,.2,1.],w=np.array([.0050,.0072,.0078,.0072,.0050]),t=np.array([.003,.0046,.0050,.0046,.003]),n=8,name='knot')
        for q in (1,-1):
            lp=rail(np.array([[0,.0005],[.012,.0060],[.022,.0130],[.0285,.0150],[.0275,.0085],[.018,.0010],[.008,-.0025],[0,-.0005]])*[q,1]+kn,15); hz=np.interp(np.linspace(0,1,15),[0,.2,.45,.55,.8,1],[.0105,.0120,.0072,.0062,.0085,.0100]); tube(zt(lp,hz),[0,.15,1.],name='bow')
            en=rail(np.array([[.001,.001],[.010,.012],[.0175,.026],[.0225+.002*q,.040]])*[q,1]+kn,10); hz=np.interp(np.linspace(0,1,10),[0,.25,.7,1],[.0095,.0088,.0052,.0036]); w=np.full(10,.0062); w[-3:]=[.0034,.0030,.0028]; t_=np.full(10,.0014); t_[-3:]=[.0024,.0026,.0024]; tube(zt(en,hz),[0,.15,1.],w=w,t=t_,name='end')
        # ---- sole: cup with a rounded lip, a groove, a darker tread edge; closed underneath
        tn=norm(np.r_[O[1:],O[1:2]]-np.r_[O[-2:-1],O[:-1]]); nO=np.c_[tn[:,1],-tn[:,0]]; nO*=np.sign((nO*(O-[0,-.02])).sum()); sp=.0085*smooth(.045,.123,O[:,1])**1.6+.0035*smooth(-.135,-.172,O[:,1])**1.5; lip=.0085+.0050*toe+.0030*heel; H0=-.0190
        prof=[(-.0085,lip-.006,0),(-.0040,lip-.0004,0),(-.0002,lip,0),(.0026,lip-.0016,0),(.0034,lip-.0050,0),(.0030,.5*(lip-.0050)+.5*(H0+.0085),.4),(.0040,H0+.0080,.8),(.0032,H0+.0070,.85),(.0032,H0+.0064,.9)]; tre=[(.0032,H0+.0064,.9),(.0044,H0+.0056,.9),(.0040,H0+.0016,1),(.0016,H0,1)]
        def ring(l): return np.array([np.c_[O+nO*o_,np.broadcast_to(y,NX+1)+sp*k] for o_,y,k in l])
        Z=ring(prof); l4=arc(Z,0); nr=np.repeat(np.c_[nO,0*s][None],len(prof),0); nr[:2]=[0,0,1.]; grid(wld(Z),np.dstack([np.broadcast_to(s,l4.shape),-l4]),SOL,dirw(nr),[(np.c_[s,-l4[4]-.0012],1),(np.c_[s,-l4[6]+.0005],12)],name='sole')
        Z=ring(tre); l4=arc(Z,0); nr=np.repeat(np.c_[nO,0*s][None],len(tre),0); ids=grid(wld(Z),np.dstack([np.broadcast_to(s,l4.shape),-l4]),OUT_,dirw(nr),style=10,name='edge')
        cm=np.array([-.004,-.020]); un_=[np.c_[(O+nO*.0018-cm)*[1-k,1-k*.62]+cm,np.full(NX+1,H0)+sp*max(0,1-k*1.9)] for k in (0,.12,.4,.72,1)]; Z=np.array(un_); grid(wld(Z),Z[...,:2],OUT_,dirw(np.broadcast_to([0,0,-1.],Z.shape)),first=ids[-1],style=11,name='tread')
        # ---- sock: follows the leg, starts inside the shoe
        an=np.linspace(0,2*np.pi,25); hs=[.046,.058,.070,.084,.100,.120,.142,.166,.186,.2,.206,.2065]; Z=[]
        fa=B.P[(B.P[:,0]*sd>0)&(B.P[:,1]<.32)]*[sd,1,1]; fl=loc(fa)
        for i,y in enumerate(hs):
            if y<.09: Z.append(np.c_[cc[0]+np.cos(an)*(.029 if i else .031),cc[1]+np.sin(an)*(.043 if i else .047),np.full(25,y)]); continue     # inside the shoe
            sl=fl[(np.abs(fl[:,2]-y)<.010)&(fl[:,1]<np.interp(y,[.05,.085,.11],[-.025,-.045,-.03]))][:,:2]; mc=np.array([(sl[:,0].min()+sl[:,0].max())/2,(sl[:,1].min()+sl[:,1].max())/2]); u=np.stack([np.cos(an),np.sin(an)],1); r=((sl-mc)@u.T).max(0)
            # support function -> convex outline around the leg
            dr=np.gradient(np.r_[r[-2],r,r[1]],an[1])[1:-1]; pt_=mc+u*r[:,None]+np.stack([-np.sin(an),np.cos(an)],1)*dr[:,None]; Z.append(np.c_[pt_+u*.0022,np.full(25,y)])
        Z=np.array(Z); Z[:,-1]=Z[:,0]; o_=norm((Z-Z.mean(1,keepdims=True))*[1,1,0]); Z[-1]-=o_[-1]*.0040; l5=arc(Z,0); a5=arc(Z,1)[5]; grid(wld(Z),np.dstack([np.broadcast_to(a5,l5.shape),l5.mean(1,keepdims=True).repeat(25,1)]),SOCK,dirw(o_),name='sock')
    g=assemble_('sneakers',np.concatenate(G),np.concatenate(Ug),np.concatenate(U),np.concatenate(Up),np.concatenate(Us),np.concatenate(T),np.concatenate(Tp),np.concatenate(Tin),lines,parts,np.zeros((len(parts),2)),1.,pst); g['tag']=np.array(tag)[g['pid']]
    complete(g,B,[],kind='shoes'); h=B.P[:,1]; g['hidden']=(h<.19).astype(np.uint8); save(g,dict(kind='shoes'),'sneakers')
    r=[np.r_[P,P[g['F']].mean(1)] for P in (shoe_fit(Bs[0],b,g) for b in Bs[1:])]; n=[np.r_[ring_normals(P[:len(g['P'])],g['ring']),norm(np.cross(P[g['F'][:,1]]-P[g['F'][:,0]],P[g['F'][:,2]]-P[g['F'][:,0]]))] for P in r]; P=np.r_[g['P'],g['P'][g['F']].mean(1)]; k=np.ones(len(P),bool)
    for s in (1,-1): m=P[:,0]*s>0; c=P[m&(P[:,1]>.14)].mean(0); k[m]=((P[m]-c)*n[0][m])[:,[0,2]].sum(1)>-.004      # only what faces outwards can hold cloth up
    k|=P[:,1]<.05; np.savez(f'{a.cache}/sneakers_layer.npz',p=r[0][k],n=n[0][k],pF=r[1][k],nF=n[1][k]); return g
def make_pumps(B,a,id='pumps',long=.082,tip=.0052,point=.026,slim=.45,throat=.026,power=3.2):
    """Low-cut shoes on the bare foot. They are made round the foot as it stands in the model, flat, heel and all: the app then tilts the foot until heel and ball both touch the floor (src/core/heel.js).
    long: height of the heel, tip: its radius at the floor, point: how far the toe runs on past the toes, slim: 0 round toe .. 1 pointed, throat: where the opening ends in front (from the middle of the foot), power: how quickly the heel narrows."""
    B=B[0]; NX,NR=72,11; UP,LI,SO,HE,TI=range(5); G=[];Ug=[];U=[];Up=[];Us=[];T=[];Tp=[];Tin=[];lines=[];parts=[];tag=[]; ng=nu=0; tops=[]; hide=np.zeros(len(B.P),bool)
    arc=lambda Q,ax:np.concatenate([np.zeros_like(Q.take([0],ax)[...,0]),np.cumsum(np.linalg.norm(np.diff(Q,axis=ax),axis=-1),ax)],ax)
    def grid(P,uv,part,nref,li=(),first=None,inner=0,name=''):
        """Rows x columns x 3, closed round the columns; nref: which way it faces."""
        nonlocal ng,nu
        ny,nx=P.shape[:2]; m=nx-1; ids=np.zeros((ny,nx),int); r0=0
        if first is not None: ids[0]=first; r0=1
        ids[r0:,:m]=ng+np.arange((ny-r0)*m).reshape(-1,m); ids[r0:,m]=ids[r0:,0]; G.append(P[r0:,:m].reshape(-1,3)); ng+=(ny-r0)*m; I=np.arange(ny*nx).reshape(ny,nx); p,b,c,d=(q.ravel() for q in (I[:-1,:-1],I[:-1,1:],I[1:,1:],I[1:,:-1])); t=np.concatenate([np.stack([p,b,c],-1),np.stack([p,c,d],-1)]); q=P.reshape(-1,3); f=np.cross(q[t[:,1]]-q[t[:,0]],q[t[:,2]]-q[t[:,0]])
        if (f*np.broadcast_to(nref,P.shape).reshape(-1,3)[t[:,0]]).sum()<0: t=t[:,::-1]
        k=len(parts); T.append(t+nu); nu+=ny*nx; Tp.append(np.full(len(t),k)); inn=np.repeat(np.arange(ny-1)>=ny-1-inner,m); Tin.append(np.r_[inn,inn]); U.append(np.asarray(uv,float).reshape(-1,2)); Ug.append(ids.ravel()); Up.append(np.full(ny*nx,k)); Us.append(np.where(np.repeat(np.arange(ny)>=ny-inner,nx),-1,1)); lines.append(list(li)); parts.append(part); tag.append(name); return ids
    cp_,cn_=B.samples(B.P)[:2]; fp=B.P[B.used]
    for sd in (1,-1):
        foot=fp[(fp[:,0]*sd>0)&(fp[:,1]<.25)]*[sd,1,1]; low=foot[foot[:,1]<.05][:,[0,2]]; c0=low.mean(0); d=np.linalg.svd(low-c0)[2][0]; d*=np.sign(d[1]); R=np.array([[d[1],-d[0]],[d[0],d[1]]]); loc=lambda P:np.c_[(P[:,[0,2]]-c0)@R.T,P[:,1]]
        def dirw(L): L=np.asarray(L); w=L[...,:2]@R; return np.stack([w[...,0]*sd,L[...,2],w[...,1]],-1)
        def wld(L): return dirw(L)+[c0[0]*sd,0,c0[1]]
        fm=(cp_[:,0]*sd>0)&(cp_[:,1]<.3); n_=cn_[fm]*[sd,1,1]; skin=Collider(loc(cp_[fm]*[sd,1,1]),np.c_[n_[:,[0,2]]@R.T,n_[:,1]]); L=loc(foot); F_=L[L[:,2]<.034]; b0,b1=F_[:,1].min(),F_[:,1].max()
        # ---- outline of the sole: the foot itself, up to where the toe takes its own shape
        bs=np.linspace(b0+.012,b1-.052,11); ex=np.array([[F_[np.abs(F_[:,1]-b)<.009][:,0].min(),F_[np.abs(F_[:,1]-b)<.009][:,0].max()] for b in bs]); ex[1:-1]=.5*ex[1:-1]+.25*(ex[:-2]+ex[2:]); ex+=np.array([.0012,-.0012])*smooth(.0,-.05,bs)[:,None]; e0,e1=ex[-1]; ta=(e0+e1)/2-.009*(1-slim*.4); tb=b1+point; bz=bs[-1]; k_=np.array([.30,.56,.78,.93]); w_=(1-k_**(2.3-.75*slim))**(1/(2.2-1.05*slim)); med=[(ta+(e0-ta)*w,bz+(tb-bz)*k) for k,w in zip(k_,w_)]; lat=[(ta+(e1-ta)*w,bz+(tb-bz)*k) for k,w in zip(k_,w_)]
        hc=ex[0].mean(); O=closed_spline([(hc,b0+.0045),(hc+.0165,b0+.0095)]+[(x,b) for x,b in zip(ex[:,1],bs)]+lat+[(ta,tb)]+med[::-1]+[(x,b) for x,b in zip(ex[::-1,0],bs[::-1])]+[(hc-.0165,b0+.0095)],1200); w=np.r_[0,np.cumsum(1+2.6*smooth(b0+.045,b0+.012,O[1:,1])+1.*smooth(b1-.03,tb,O[1:,1]))]; w=np.interp(np.linspace(0,w[-1],NX+1),w,np.arange(1201)); O=np.stack([np.interp(w,np.arange(1201),O[:,k]) for k in range(2)],1); s=arc(O,0);     # closer together round heel and toe, or skin would show between two columns
        kt=int(np.argmax(O[:,1])); mid=lambda b:np.interp(b,np.r_[bs,tb],np.r_[ex.mean(1),ta])
        # ---- edge of the opening: q runs from the toe (0) back to the heel (1) on either side
        q=np.where(np.arange(NX+1)<=kt,1-s/s[kt],(s-s[kt])/(s[-1]-s[kt])); side=np.where(np.arange(NX+1)<=kt,1.,-1.); cb=throat+(b0-throat)*(.12*q+.88*q**1.35); wide=lambda b,z:np.interp(b,bs,ex[:,1]-ex.mean(1))*np.sqrt(np.clip(1-np.clip((bs[1]-b)/(bs[1]-b0),0,1)**2.2,0,1)); C=np.c_[mid(cb)+side*wide(cb,0)*np.clip(1-(1-np.minimum(q/.50,1))**2.1,0,1)**.5,cb,np.interp(q,[0,.12,.3,.55,.78,.92,1],[.040,.034,.029,.030,.041,.054,.058])]
        def snap(P,g):
            c,n=skin.near(P); return c+n*g
        for _ in range(4):
            h=C[:,2].copy(); C=snap(C,.0016); C[:,2]=np.where(q>.25,.3*C[:,2]+.7*h,C[:,2])
            for _ in range(3): r=C[:-1]; C[:-1]=.5*r+.25*(np.roll(r,1,0)+np.roll(r,-1,0)); C[-1]=C[0]
        for _ in range(10): r=C[:-1]; C[:-1]=C[:-1]+(.5*r+.25*(np.roll(r,1,0)+np.roll(r,-1,0))-r)*smooth(.75,.5,q[:-1])[:,None]; C[-1]=C[0]
        c,n=skin.near(C); e=((C-c)*n).sum(1); C+=n*np.maximum(.0015+.0005*smooth(.8,.95,q)-e,0)[:,None]; C[-1]=C[0]
        # ---- upper
        O3=np.c_[O,np.zeros(NX+1)]; front=smooth(.30,.05,q)[:,None]; Q=O3+(C-O3)*(-.05+.31*front)*[1,1,0]; Q[:,2]=np.maximum(C[:,2]*(.55+.42*front[:,0]),.016); z=np.linspace(0,1,200)[:,None,None]; cu=(1-z)**2*O3+2*z*(1-z)*Q+z*z*C; dome=O3+(C-O3)*z; dome[...,2]=C[:,2]*(1-(1-z[...,0])**1.45)**.5; k=smooth(.52,.30,q)[:,None]; cu=cu*(1-k)+dome*k; l=arc(cu,0);      # in front one plain dome, whatever the toes do
        X=np.zeros((NR,NX+1,3))
        for k in range(NX+1): X[:,k]=np.stack([np.interp(np.linspace(0,1,NR)*l[-1,k],l[:,k],cu[:,k,j]) for j in range(3)],1)
        free=smooth(throat+.004,throat-.030,X[...,1])     # the toes lie inside whatever shape the shoe has; they are hidden
        for it in range(14):
            v=X.reshape(-1,3); c,n=skin.near(v); e=((v-c)*n).sum(1); g=.0016+.0016*(1-np.linspace(0,1,NR)**.7)[:,None]*np.ones(NX+1); Z=X+(n*np.clip(g.ravel()-e,0,.006)[:,None]).reshape(X.shape)*free[...,None]; Y=Z.copy(); r=np.roll(Z[:,:-1],1,1)+np.roll(Z[:,:-1],-1,1); Y[1:-1,:-1]=(.5*Z[:,:-1]+.12*r)[1:-1]+.13*(Z[:-2,:-1]+Z[2:,:-1]); Y[:,-1]=Y[:,0]; Y[0]=X[0]; Y[-1]=X[-1]; X=Y
        for it in range(24):      # no trace of bones and tendons along the sides
            Y=X.copy(); r=np.roll(X[:,:-1],1,1)+np.roll(X[:,:-1],-1,1); Y[1:-1,:-1]=(.4*X[:,:-1]+.15*r)[1:-1]+.15*(X[:-2,:-1]+X[2:,:-1]); Y[:,-1]=Y[:,0]; X=X+(Y-X)*smooth(-.085,-.045,X[...,1])[...,None]
        for it in range(5):       # room for the foot beside the opening, given softly so that no bone shows
            c,n=skin.near(X.reshape(-1,3)); D=(n*np.clip(.0016-((X.reshape(-1,3)-c)*n).sum(1),0,.008)[:,None]).reshape(X.shape)*smooth(throat+.012,throat-.004,X[...,1])[...,None]; D[0]=D[-1]=0
            for _ in range(5): r=np.roll(D[:,:-1],1,1)+np.roll(D[:,:-1],-1,1); Z=D.copy(); Z[1:-1,:-1]=(.4*D[:,:-1]+.15*r)[1:-1]+.15*(D[:-2,:-1]+D[2:,:-1]); Z[:,-1]=Z[:,0]; D=Z
            X=X+D
        g1=np.empty_like(X); g1[:,1:-1]=X[:,2:]-X[:,:-2]; g1[:,0]=g1[:,-1]=X[:,1]-X[:,-2]; N=norm(np.cross(g1,np.gradient(X,axis=0))); N*=np.sign((N*(X-[hc,-.04,.01])).sum()); ln=arc(X,0); uv=np.dstack([np.broadcast_to(s,ln.shape),ln]); up=grid(wld(X),uv,UP,dirw(N),[(np.c_[s,ln[-1]-.0022],7)],name='upper'); tops.append(wld(C))
        inw=norm(g1[-1]); inw=np.cross(inw,N[-1]); inw*=np.sign((inw*(X[-1]-X[-2])).sum(1))[:,None]; rows=np.array([C,C+N[-1]*.0002+inw*.0007,C-N[-1]*.0004+inw*.0009,C-N[-1]*.0010+inw*.0003,C-N[-1]*.0016-inw*.0012,C-N[-1]*.0026-inw*.0022]); l2=arc(rows,0); grid(wld(rows),np.dstack([np.broadcast_to(s,l2.shape),l2]),LI,dirw(np.concatenate([(N[-1]+inw)[None].repeat(3,0),-N[-1][None].repeat(3,0)])),first=up[-1],name='lining')
        # ---- inner sole, and the thin sole under it
        tn=norm(np.r_[O[1:],O[1:2]]-np.r_[O[-2:-1],O[:-1]]); nO=np.c_[tn[:,1],-tn[:,0]]; nO*=np.sign((nO*(O-[0,-.02])).sum()); cm=np.stack([mid(O[:,1]*.86),O[:,1]*.86],1); fan=lambda h,o:np.array([np.c_[(O+nO*o)*(1-k)+cm*k,np.full(NX+1,h)] for k in (0,.1,.35,.7,1)])
        Z=fan(.0006,-.0012); grid(wld(Z),Z[...,:2],LI,dirw(np.broadcast_to([0,0,1.],Z.shape)),name='insole'); Z=np.array([np.c_[O+nO*o,np.full(NX+1,h)] for o,h in((-.0006,.0010),(.0004,.0004),(.0007,-.0010),(.0003,-.0026),(-.0006,-.0032))]); l3=arc(Z,0); e_=grid(wld(Z),np.dstack([np.broadcast_to(s,l3.shape),-l3]),SO,dirw(np.repeat(np.c_[nO,0*s][None],5,0)),name='welt'); Z=fan(-.0032,-.0004); grid(wld(Z),Z[...,:2],SO,dirw(np.broadcast_to([0,0,-1.],Z.shape)),first=e_[-1],name='sole')
        # ---- heel: plumb once the foot is tilted, so here it leans forwards by that angle
        an=np.linspace(0,2*np.pi,29); bf=b0+(.046 if long>.03 else .056); bc=(b0+.0052+bf)/2; hb=(bf-b0-.0052)/2; ball=float((np.array([.150,.075])-c0)@R[1]); th=np.arcsin(np.clip(long/(ball-b0-.022),0,.9)); v=np.array([0,np.sin(th),-np.cos(th)]); f_=np.array([0,np.cos(th),np.sin(th)]); wd=np.interp(bc+hb*np.sin(an),np.r_[b0,bs],np.r_[.012,(ex[:,1]-ex[:,0])/2]); cs=np.sign(np.cos(an))*np.abs(np.cos(an))**.8; seat=np.stack([np.interp(bc+hb*np.sin(an),bs,ex.mean(1))+cs*wd*.97,bc+hb*np.sin(an),np.full(29,-.0026)],1); hub=np.array([hc,b0+(.021 if long>.03 else hb),-.0026]); small=np.stack([cs*(tip if long>.03 else .024),np.sin(an)*(tip*1.1 if long>.03 else hb*.94)],1)
        rows=[seat*[1,1,0]+[0,0,-.0005]]
        for t in np.r_[0,.05,.12,.2,.3,.42,.56,.7,.85,.955] if long>.03 else (0,.5): w=(1-t)**power if long>.03 else 1-t; rows.append(seat*w+(1-w)*(hub+small[:,:1]*[1,0,0]+small[:,1:]*f_)+v*long*t)
        Z=np.array(rows); l4=arc(Z,0); a4=arc(Z,1)[2]; o_=Z-Z.mean(1,keepdims=True); e_=grid(wld(Z),np.dstack([np.broadcast_to(a4,l4.shape),-l4]),HE,dirw(o_),name='heel'); last=Z[-1]; cn=last.mean(0); st=long*(.045 if long>.03 else .5); Z=np.array([last,cn+(last-cn)*1.03+v*.0004,cn+(last-cn)*1.03+v*st,cn+(last-cn)*.9+v*st,cn+(last-cn)*.02+v*st]); l5=arc(Z,0); grid(wld(Z),np.dstack([np.broadcast_to(a4,l5.shape),-l5]),TI,dirw(np.concatenate([(last-cn)[None].repeat(3,0)*50,np.broadcast_to(v,(2,29,3))])),name='tip')
        if long<.03:      # a small flat bow in front: it lies on the upper, just before the edge
            m_=np.arange(kt-9,kt+10); Y=np.stack([[np.interp(ln[-1,c]-.0052,ln[:,c],V[:,c,j]) for j in range(3)] for V in (X,N) for c in m_]).reshape(2,-1,3); a_=arc(Y[0],0); a_-=a_[9]; a_*=np.sign((Y[0,-1]-Y[0,0])[0]); o_=np.argsort(a_); u=np.linspace(0,2*np.pi,13)
            def on(x): p,n=(np.stack([np.interp(x,a_[o_],V[o_,j]) for j in range(3)],-1) for V in Y); n=norm(n); t=norm(np.gradient(p,x,axis=0)); return p[:,None],n[:,None],np.cross(n,t)[:,None]
            for q_ in (1,-1): w=np.array([.0012,.0030,.0052,.0058,.0050,.0008]); x_=np.array([.0005,.004,.009,.014,.0165,.0175]); hh=np.array([.0014,.0022,.0024,.0020,.0016,.0004]); p,n,t2=on(x_*q_); Z=p+t2*(np.cos(u)*w[:,None])[...,None]+n*(np.sin(u)*hh[:,None]+hh[:,None]+.0002)[...,None]; grid(wld(Z),np.dstack([np.broadcast_to(u*.003,(6,13)),np.broadcast_to(x_[:,None],(6,13))]),UP,dirw(Z-Z.mean(1,keepdims=True)),name='bow')
            w=np.array([.0002,.0030,.0034,.0030,.0002]); x_=np.array([-.0036,-.0026,0,.0026,.0036]); p,n,t2=on(x_); Z=p+t2*(np.cos(u)*w[:,None])[...,None]+n*(np.sin(u)*w[:,None]*.75+.0024)[...,None]; grid(wld(Z),np.dstack([np.broadcast_to(u*.003,(5,13)),np.broadcast_to(x_[:,None],(5,13))]),UP,dirw(Z-Z.mean(1,keepdims=True)),name='knot')
        lb=loc(B.P*[sd,1,1]); hide|=(B.P[:,0]*sd>0)&(B.P[:,1]<.07)&((lb[:,1]>throat+.0015)|(lb[:,2]<.012)|(((lb-C[(e_:=cKDTree(C).query(lb)[1])])*inw[e_]).sum(1)<-.0018))
    g=assemble_(id,*(np.concatenate(x) for x in (G,Ug,U,Up,Us,T,Tp,Tin)),lines,parts,np.zeros((len(parts),2)),1.); g['tag']=np.array(tag)[g['pid']]; complete(g,B,[(np.concatenate(tops),.0045)],kind='bottom'); g['hidden']=(g['hidden'].astype(bool)|hide).astype(np.uint8); save(g,dict(kind='shoes'),id); return g
def make_flats(B,a): return make_pumps(B,a,'flats',long=.009,point=.010,slim=.12,throat=.034)
def shoe_fit(B,b,g):
    """Shoes on another body, as src/clothes.js does it: the shoe grows as one piece with its foot, the sock follows the leg."""
    P=g['P']; O=P.copy(); D=((b.P-B.P)[g['bindIdx'].astype(int)]*g['bindWgt'][...,None]).sum(1); w=smooth(.055,.10,P[:,1])[:,None]
    for s in (1,-1): f=B.used[(B.P[B.used,0]*s>0)&(B.P[B.used,1]<.09)]; X=np.c_[B.P[f],np.ones(len(f))]; A_=np.linalg.lstsq(X,(b.P-B.P)[f],rcond=None)[0]; m=P[:,0]*s>0; O[m]+=(np.c_[P[m],np.ones(m.sum())]@A_)*(1-w[m])+D[m]*w[m]
    return O
def make_shorts(B,a):
    pt=trouser_pattern(SHORTS); fabs=[BAND if p.part else SHELL for p in pt.panels]; gap=[.0035]*len(pt.panels); M,x,xF=sim_cached(a,'shorts',lambda **k:drape(lambda b,c:sim_trousers(pt,b,fabs,gap,cut=c,log='shorts'+(' woman' if c else ' man')),B,trouser_cut,**k),pt,.0058)
    pt.styles={'inseam':1,'crotch':1,'side':1,'hem':3,('band','seam'):1,'waist':1}; o=dict(id='shorts',h=.0145,fine={'hem':.010,'waist':.012},thick={0:.0011,1:.0030},hem_k=1.7,hems={(p,'hem'):.02 for p in('fL','bL','fR','bR')}); op=lambda x:[(np.concatenate([loop(pt,M,x,p+s,'hem') for p in 'fb']),.045) for s in 'LR']+[(loop(pt,M,x,'band','free'),.03)]
    g=both(pt,B,M,x,xF,o,op); y=B[1].P[:,1]; g['hidden'][B[0].used[(y[B[0].used]>.69)&(y[B[0].used]<.98)&(B[0].W[B[0].used][:,8:].sum(1)<.3)]]=1      # where the thighs touch they press through the inner seam
    bake_map(pt,g,M,x,xF,1024,f'{OUT}/shorts.jpg'); save(g,dict(kind='bottom',map='shorts.jpg'),'shorts'); return g
def under(a,ids=('jeans',)):
    """Already finished garments that the next one has to lie over: points and normals on the man's and the woman's body."""
    r=[]
    for k in ids:
        f=f'{a.cache}/{k}_layer.npz'
        if os.path.exists(f): r.append(dict(np.load(f)))
        else: raise SystemExit(f'bake {k} first (needs --cache)')
    return r
def layer(a,id,x,xF,T): np.savez(f'{a.cache}/{id}_layer.npz',p=x,n=vnormals(x,T),pF=xF,nF=vnormals(xF,T))
def sim_cached(a,id,fn,pt,h2):
    """Keeps the last simulation in --cache so that the export can be tuned without repeating it."""
    f=f'{a.cache}/{id}.npz'
    if os.path.exists(f) and not a.sim: d=np.load(f); return build(pt,float(d['h'])),d['x'],d['xF']
    old=np.load(f) if a.only else None; x,xF=fn(only=a.only,old=old); M=build(pt,h2)
    if id=='hoodie' and a.only=='man': own=dict(hood=old['hood' if 'hood' in old.files else 'x']); x=hooded(pt,M,own['hood'],x)       # the drape that its hood comes from is kept, too: the woman's hood is made from the same one
    else: own={}
    np.savez(f,x=x,xF=xF,h=h2,**own); return M,x,xF
ribs=lambda main,rib:lambda pt:[rib if p.part==RIB else main for p in pt.panels]
def shirt_pattern():
    pt=top_pattern(SHIRT)
    for p in pt.panels: p.part=2 if p.name.startswith('cuff') else p.part
    return pt
TOPS=dict(   # what each top is cut from and how the woman's version differs: half width of a panel at some heights, end of the shoulder seam
    sweatshirt=dict(lie=dict(keep=.25,slope=.05,level=.3),pattern=lambda:top_pattern(SWEAT),fabs=ribs(SW,RB),gap=ribs(.0035,.0045),cut=top_cut(SWEAT,[(.878,.274),(.95,.258),(1.10,.220),(1.216,.254)],tip=.188,sleeve=.88,cuff=.90,rib=1.03,sway=.044)),
    singlet=dict(lie=dict(keep=.3,slope=.05,level=.6,top=1.20),pattern=lambda:singlet_pattern(SINGLET),fabs=lambda pt:[SG]*2,gap=lambda pt:[.0035]*2,cut=top_cut(SINGLET,[(.842,.262),(.95,.246),(1.10,.212),(1.218,.238)],tip=.120,sway=.03,arm=.18),sim=dict(cling=.15)),
    tee=dict(lie=dict(keep=.25,slope=.12,level=.6),pattern=lambda:top_pattern(TEE),fabs=ribs(TS_,TR),gap=ribs(.0034,.0040),sim=dict(cling=.16),cut=top_cut(TEE,[(.838,.268),(.93,.261),(1.10,.223),(1.224,.251)],front=.060,seat=.028,tip=.180,sleeve=.86,long=1.,sway=.024,short=.034)),
    turtleneck=dict(lie=dict(keep=.25,slope=.05,level=.3),pattern=lambda:top_pattern(KNIT),fabs=ribs(KN,KR),gap=ribs(.0032,.0042),cut=top_cut(KNIT,[(.876,.274),(.95,.257),(1.10,.220),(1.226,.249)],tip=.182,sleeve=.88,cuff=.92,rib=1.04,sway=.048,short=.012)),
    shirt=dict(lie=dict(keep=.25,slope=.12,level=.6),pattern=shirt_pattern,fabs=lambda pt:[PS if p.part==2 else PO for p in pt.panels],gap=lambda pt:[.004 if p.part==2 else .003 for p in pt.panels],sim=dict(cling=.28),cut=top_cut(SHIRT,[(.806,.276),(.93,.262),(1.10,.226),(1.216,.256)],tip=.186,sleeve=.89,cuff=.92,seat=.022,sway=.030,short=.035,front=.050)),
    hoodie=dict(lie=dict(keep=.25,slope=.05,level=.3),pattern=lambda:top_pattern(dict(HOODIE)),fabs=lambda pt:[RB if p.part==RIB else HD if p.name.startswith('hood') else SW for p in pt.panels],gap=lambda pt:[.0045 if p.part==RIB else .0055 if p.name.startswith('hood') else .0035 for p in pt.panels],sim=dict(thick=.0052,hang=1.2),cut=top_cut(HOODIE,[(.872,.282),(.95,.266),(1.10,.231),(1.216,.260)],tip=.192,sleeve=.88,cuff=.90,rib=1.04,neck=1.,sway=.044)))
MAKERS={k:globals()['make_'+k] for k in 'sneakers pumps flats jeans chinos shorts sweatshirt tee singlet turtleneck shirt hoodie minidress gown'.split()}   # from the inside out

# ====================================================================== fabric tiles: RG tangent normal, B height, A yarn colour variation (denim: white weft showing)
TS=512
@nb.njit(cache=True)
def splat(Z,U,V,px,py,pz,ps,pid,r):
    """Draws yarn as overlapping spheres into a periodic height field; U keeps the arc position, V the position across."""
    n=Z.shape[0]; R=int(r)+2
    for i in range(len(px)):
        cx=int(np.floor(px[i])); cy=int(np.floor(py[i])); j=(i+1)%len(px); tx=px[j]-px[i]; ty=py[j]-py[i]; l=np.sqrt(tx*tx+ty*ty)+1e-9
        if l>4: tx=0.;ty=1.;l=1.
        for dy in range(-R,R+1):
            for dx in range(-R,R+1):
                X=cx+dx+.5-px[i]; Y=cy+dy+.5-py[i]; d=X*X+Y*Y
                if d<r*r:
                    z=pz[i]+np.sqrt(r*r-d); a=(cy+dy)%n; b=(cx+dx)%n
                    if z>Z[a,b]: Z[a,b]=z; U[a,b]=ps[i]; V[a,b]=(X*ty-Y*tx)/l/r+4*pid[i]
def tile_noise(n,f,seed,sx=1.,sy=1.):
    """Periodic band-limited noise, about unit variance. f: cycles per tile."""
    r=np.random.default_rng(seed); w=np.fft.fft2(r.normal(size=(n,n))); k=np.fft.fftfreq(n)*n; kx,ky=np.meshgrid(k,k); d=np.hypot(kx*sx,ky*sy); a=np.real(np.fft.ifft2(w*np.exp(-((d-f)/(f*.45))**2))); return a/a.std()
def tile_blur(a,s):
    from scipy.ndimage import gaussian_filter; return gaussian_filter(a,s,mode='wrap')
def knit(T,nx,ny,r,seed=0,rib=None,twist=.16,wob=.03,h=.80,a=.21,d=.55):
    """Plain knit seen from the front. T tile size mm, nx wales, ny courses, r yarn radius mm. rib(x mm)->(lift mm, face 1/-1)."""
    k=TS/T; w,c=T/nx,T/ny; g=np.random.default_rng(seed); Z=np.full((TS,TS),-9.);U=np.zeros((TS,TS));V=np.zeros((TS,TS)); m=int(2*w*4*k*1.3); wx=tile_noise(TS,nx*.35,seed+1)*wob*w; 
    for j in range(ny):
        t=np.linspace(0,2*np.pi*nx,m*nx,endpoint=False); x=w*t/(2*np.pi)+a*w*np.sin(2*t); y=(j+.5)*c-h*c*np.cos(t); z=-d*r*np.cos(2*t)
        if rib is not None: L,F=rib(x); z=z*F+L
        ix,iy=(x*k).astype(int)%TS,(y*k).astype(int)%TS; x=x+wx[iy,ix]; y=y+wx[ix,iy]; s=np.r_[0,np.cumsum(np.hypot(np.diff(x),np.diff(y)))]; n_=round(s[-1]/(r*3.2)); splat(Z,U,V,(x*k),(y*k),(z*k),s/s[-1]*n_,np.full(len(x),j),r*k)
    Z/=k; hole=Z<-5; Z[hole]=np.median(Z)-2.2*r; Z=np.maximum(Z,np.percentile(Z,2)); yid=np.round(V/4).astype(int); v=V-4*yid; ply=np.sin(2*np.pi*(U+v*.45)); fib=np.sin(2*np.pi*(U*5+v*2.2)+tile_noise(TS,30,seed+5)*1.5); Z=Z+r*twist*(ply*.55+fib*.22)*np.sqrt(np.clip(1-v*v,0,1)); col=.5+.16*g.normal(size=ny)[yid%ny]*.35+.05*tile_noise(TS,nx*1.5,seed+7)+.05*ply; return Z,col
def encode(Z,col,T,name,soft=.7,gain=1.):
    """Height in mm on a T mm tile -> PNG (row 0 is v = 0)."""
    from PIL import Image
    Z=tile_blur(Z,soft); px=T/TS; gx=(np.roll(Z,-1,1)-np.roll(Z,1,1))/(2*px)*gain; gy=(np.roll(Z,-1,0)-np.roll(Z,1,0))/(2*px)*gain; l=np.sqrt(1+gx*gx+gy*gy); lo,hi=np.percentile(Z,.5),np.percentile(Z,99.7); H=np.clip((Z-lo)/(hi-lo),0,1); I=np.stack([-gx/l*.5+.5,-gy/l*.5+.5,H,np.clip(col,0,1)],-1); q=np.array([4,4,4,8]); Image.fromarray(np.clip(np.round(I*255/q)*q,0,255).astype(np.uint8)).save(f'{A}/tex/cloth_{name}.png',optimize=True); print('tile',name,'depth',round(hi-lo,3),'mm',os.path.getsize(f'{A}/tex/cloth_{name}.png')//1024,'KB',flush=True)
def fibres(n,seed,length,r,amp=1.,curl=1.2):
    """Loose fibres lying in random directions."""
    g=np.random.default_rng(seed); Z=np.zeros((TS,TS))
    X=[];Y=[];H=[]
    for i in range(n):
        m=int(length); a=g.uniform(0,2*np.pi)+np.cumsum(g.normal(0,curl/np.sqrt(m),m))+np.linspace(0,g.normal(0,curl),m); X.append(g.uniform(0,TS)+np.cumsum(np.cos(a))); Y.append(g.uniform(0,TS)+np.cumsum(np.sin(a))); H.append(g.uniform(.2,1)*np.sin(np.linspace(0,np.pi,m)))
    X,Y,H=map(np.concatenate,(X,Y,H)); U=np.zeros_like(Z);V=np.zeros_like(Z); splat(Z,U,V,X,Y,H*r*amp,X*0,X*0,r); return Z
def weave(T,nx,ny,over,rx,ry,seed,slub=.08):
    """Woven cloth. over(i,j) true where warp i passes over weft j. Returns height mm and the weft-on-top mask."""
    x=(np.arange(TS)+.5)*T/TS; X,Y=np.meshgrid(x,x); px,py=T/nx,T/ny; X=X+tile_noise(TS,nx*.12,seed,sy=2.)*px*.10; Y=Y+tile_noise(TS,ny*.12,seed+1,sx=2.)*py*.10; i=np.floor(X/px).astype(int)%nx; j=np.floor(Y/py).astype(int)%ny; fx=X/px-np.floor(X/px)-.5; fy=Y/py-np.floor(Y/py)-.5; g=np.random.default_rng(seed); tx=(1+slub*g.normal(size=nx))[i]*(1+slub*.8*tile_noise(TS,4,seed+2,sx=.05)); ty=(1+slub*g.normal(size=ny))[j]*(1+slub*.8*tile_noise(TS,4,seed+3,sy=.05))
    O=np.array([[over(a,b) for a in range(nx)] for b in range(ny)],float)
    # crimp: height of each thread is a smooth blend of its state at the neighbouring crossings
    def along(M,j,f,ax): n=M.shape[ax]; s=np.sign(f).astype(int); s[s==0]=1; k=(j+s)%n; a=M[j,i] if ax==0 else M[j,i]; b=M[k,i] if ax==0 else M[j,k]; t=smooth(.18,.5,np.abs(f))*.5; return a*(1-t)+b*t
    zw=along(O,j,fy,0)*2-1; 
    def al2(): n=nx; s=np.sign(fx).astype(int); s[s==0]=1; k=(i+s)%n; a=O[j,i]; b=O[j,k]; t=smooth(.18,.5,np.abs(fx))*.5; return a*(1-t)+b*t
    zf=1-al2()*2; hw=zw*ry*.55+rx*np.sqrt(np.clip(1-(fx/.52)**2,0,1))*tx; hf=zf*rx*.55+ry*np.sqrt(np.clip(1-(fy/.52)**2,0,1))*ty; tw=np.sin(2*np.pi*(Y/(px*2.6)+fx*.9))*rx*.05; tf=np.sin(2*np.pi*(X/(py*2.6)+fy*.9))*ry*.05; Z=np.maximum(hw+tw,hf+tf); return Z,(hf+tf>hw+tw).astype(float),i,j
def make_tiles():
    n=lambda f,s,**k:tile_noise(TS,f,s,**k)
    fz=fibres(2600,3,60,1.6); fz2=fibres(1500,9,110,1.3)
    Z,c=knit(12.8,14,18,.27,1); encode(Z+fz*.012,c+.02*n(6,4),12.8,'jersey',1.0,.8)
    def ribf(x): p=2.8; u=(x%p)/p; L=(.5+.5*np.cos(2*np.pi*(u-.30)))**.8*1.45-.32; return L,np.where(u<.60,1.,-1.)
    Z,c=knit(11.2,12,13,.36,2,rib=ribf,h=.82); encode(Z+fz*.012,c,11.2,'rib',1.1,.75)
    Z,c=knit(14.4,8,10,.52,5,twist=.2,wob=.05); encode(Z+fz2*.03+fz*.02,c+.05*n(20,6),14.4,'wool',1.0,.75)
    f=fibres(5200,21,46,2.2,2.); encode(f*.05+n(9,22)*.02,.5+.05*n(14,23)+.06*(f/f.max()-.4),12.8,'fleece',.9,.9)
    Z,m,i,j=weave(9.6,40,32,lambda a,b:(a+b)%2==0,.085,.10,31); encode(Z,.5+.05*np.random.default_rng(1).normal(size=40)[i]*(1-m)+.05*np.random.default_rng(2).normal(size=32)[j]*m,9.6,'poplin',.8,.8)
    Z,m,i,j=weave(11.52,32,24,lambda a,b:(a+b)%4!=0,.17,.13,41,slub=.13); s=np.random.default_rng(3).normal(size=32)[i]; encode(Z+n(60,44)*.006,np.clip(m*.80+(1-m)*(.13+.012*s+.03*n(5,45,sy=.08)),0,1),11.52,'denim',.8,.8)
    Z,m,i,j=weave(9.6,36,30,lambda a,b:(a+b)%3!=0,.105,.10,51,slub=.06); encode(Z,.5+.06*np.random.default_rng(4).normal(size=36)[i]*(1-m)-.05*m,9.6,'twill',.8,.8)
    P=np.random.default_rng(6).uniform(0,TS,(900,2)); Q=np.concatenate([P+[a*TS,b*TS] for a in(-1,0,1) for b in(-1,0,1)]); y,x=np.mgrid[:TS,:TS]+.5; d,_=cKDTree(Q).query(np.stack([x.ravel(),y.ravel()],1),k=2); e=(d[:,1]-d[:,0]).reshape(TS,TS); Z=smooth(0,7,e)*.06+n(24,61)*.006+n(70,62)*.004; encode(Z,.5+.03*n(5,63)-.10*(1-smooth(0,6,e)),16.,'leather',1.,1.)
MAKERS['tiles']=lambda B,a:make_tiles()
if __name__=='__main__':
    q=argparse.ArgumentParser(); q.add_argument('ids',nargs='*'); q.add_argument('--preview'); q.add_argument('--cache',default='/tmp/garments'); q.add_argument('--sim',action='store_true'); q.add_argument('--only',choices=['man','woman'],help='with --sim: drape on this body only'); q.add_argument('--on',action='store_true',help='with --sim, for tops: go on from the drape in --cache instead of sewing anew, after a small change of the body'); q.add_argument('--sheet',action='store_true',help='only the coarse sheets on which tops move (<id>_sim.bin), from the finished garments'); a=q.parse_args(); os.makedirs(OUT,exist_ok=True); os.makedirs(a.cache,exist_ok=True)
    if a.sheet: [sheet(k) for k in a.ids or TOPS]; sys.exit()
    B=Body(); B=(B,B.at(figure=1),B.at(figure=-1))
    for k in a.ids or MAKERS:
        t=time.time(); g=MAKERS[k](B,a); print(k,round(time.time()-t),'s',flush=True)
        if a.preview and g:
            for y in (0,35,150): preview(f'{a.preview}/{k}_{y}.png',[(B[1].P,B[0].F[g['hidden'][B[0].F].min(1)==0],(.8,.5,.4)),(g['P'],g['F'],(.5,.6,.5))],yaw=y,c=(0,g['P'][:,1].mean(),0),size=max(.5,np.ptp(g['P'][:,1])*1.25))
