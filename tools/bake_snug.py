"""Clothes that fit like a second skin: a tank top and short sport shorts. They are not draped like the others but cut out of the body's own surface: a sheet is stretched over the
   neutral body so that it spans hollows (between the breasts, down the back, between the buttocks), seams are drawn on it, the pieces are laid flat for the weave, given an even mesh and bound to the skin.
   src/cloth/snug.js stretches them over every other body in the same way, so nothing here depends on a build. Folds are few and shallow: they come from a buckling sheet, worked out on the flat pieces, and are
   only in the picture (<id>.jpg). Output like bake_garments.py: assets/garments/<id>.bin, <id>.jpg, index.json; about a minute each.
   python3 tools/bake_snug.py [tank trunks] [--preview DIR]; `creases` makes assets/tex/cloth_creases.jpg, the creases that come and go while somebody moves."""
import sys, json, argparse, numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
import bake_garments as G
from bake_garments import norm, smooth, bez, join
PART=dict(main=0,band=1)

# ====================================================================== a sheet over the body
def region(B,keep):
    """Faces of the skin whose three corners pass, as a mesh of its own: (body vertices, faces)."""
    F=B.F[keep[B.F].all(1)]; v,i=np.unique(F,return_inverse=True); return v,i.reshape(-1,3)
def edges(F): return np.unique(np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1),axis=0)
def border(F):
    E=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); q,c=np.unique(E,axis=0,return_counts=True); return q[c==1]
def stretch(P,F,N,lo,rounds=1500,up=.35,soft=30,hold=None):
    """A sheet pulled tight round the body, mostly sideways: every point can only leave the skin (P, normals N) outwards, and by no less than lo. Gives directions M and heights h. The same as src/cloth/snug.js."""
    n=len(P); E=edges(F); b=np.unique(border(F)); d=P[E[:,0]]-P[E[:,1]]; l2=(d*d).sum(1)+1e-12; w=(up+(1-up)*(1-d[:,1]**2/l2))/np.sqrt(l2); W=sp.csr_matrix((np.r_[w,w],(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),(n,n))
    eb=border(F); Wb=sp.csr_matrix((np.ones(2*len(eb)),(np.r_[eb[:,0],eb[:,1]],np.r_[eb[:,1],eb[:,0]])),(n,n)); isb=np.zeros(n); isb[b]=1; W=sp.diags(1-isb)@W+Wb; W=sp.diags(1/np.asarray(W.sum(1)).ravel())@W; A=G.lap(n,F); M=N.copy()
    for _ in range(soft): M=.4*M+.6*(A@M)
    M=norm(M); lo=lo/np.maximum(.35,(M*N).sum(1)); h=lo.copy()
    for _ in range(rounds): x=P+M*h[:,None]; h=np.maximum(lo,h+.95*((W@x-x)*M).sum(1)*(1 if hold is None else 1-hold))
    return M,h
# ====================================================================== scissors
def halve(X,F):
    """Every triangle becomes four."""
    E=edges(F); k=E[:,0]*len(X)+E[:,1]; at=lambda a,b:len(X)+np.searchsorted(k,np.minimum(a,b)*len(X)+np.maximum(a,b)); a,b,c=F.T; p,q,r=at(a,b),at(b,c),at(c,a); return np.r_[X,(X[E[:,0]]+X[E[:,1]])/2],np.concatenate([np.c_[a,p,r],np.c_[p,b,q],np.c_[r,q,c],np.c_[p,q,r]])
def cut(X,F,f,tag,T,eps=1.5e-4):
    """Keeps what lies where f(points) > 0. T: marks of the cuts a vertex lies on, one bit each. A point almost on the line counts as on it, or there would be slivers."""
    v=f(X); s=np.sign(v)*(np.abs(v)>eps); T=np.where(s==0,T|(1<<tag),T); q=s[F]; p,m=(q>0).sum(1),(q<0).sum(1); keep=[F[(m==0)&(p>0)]]; mix=(p>0)&(m>0); n=len(X)
    E=np.concatenate([F[mix][:,[0,1]],F[mix][:,[1,2]],F[mix][:,[2,0]]]); E=np.unique(np.sort(E[s[E[:,0]]*s[E[:,1]]<0],1),axis=0); a,b=X[E[:,0]],X[E[:,1]]; lo,hi=np.zeros(len(E)),np.ones(len(E)); sa=s[E[:,0]]>0
    for _ in range(18): t=(lo+hi)/2; k=(f(a+(b-a)*t[:,None])>0)==sa; lo,hi=np.where(k,t,lo),np.where(k,hi,t)
    Y=a+(b-a)*((lo+hi)/2)[:,None]; key=E[:,0]*n+E[:,1]; at=lambda a,b:n+np.searchsorted(key,np.minimum(a,b)*n+np.maximum(a,b)); TY=(T[E[:,0]]&T[E[:,1]])|(1<<tag)
    turn=lambda g,r:g[np.arange(len(g))[:,None],(r[:,None]+np.arange(3))%3]
    o,a,b=turn(F[mix&(p+m==2)],np.argmax(q[mix&(p+m==2)]==0,1)).T; k=s[a]>0; keep.append(np.where(k[:,None],np.c_[o,a,at(a,b)],np.c_[o,at(a,b),b]))
    for one in (1,2):
        w=mix&(p==one)&(m==3-one); g=turn(F[w],np.argmax((q[w]>0)==(one==1),1)); a,b,c=g.T; keep+=[np.c_[a,at(a,b),at(c,a)]] if one==1 else [np.c_[at(a,b),b,c],np.c_[at(a,b),c,at(c,a)]]
    F=np.concatenate(keep); X=np.r_[X,Y]; T=np.r_[T,TY]; u,i=np.unique(F,return_inverse=True); return X[u],i.reshape(-1,3),T[u]
def biggest(X,F,T,near):
    """The connected part closest to a place."""
    from scipy.sparse.csgraph import connected_components; E=edges(F); c=connected_components(sp.csr_matrix((np.ones(len(E)),E.T),(len(X),len(X))),False)[1]; i=np.linalg.norm(X-near,axis=1).argmin(); F=F[c[F[:,0]]==c[i]]; u,j=np.unique(F,return_inverse=True); return X[u],j.reshape(-1,3),T[u]
def loop(F):
    """The border as one closed walk, counter-clockwise seen from outside."""
    H=np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]); n=F.max()+1; k=H[:,0]*n+H[:,1]; r=H[:,1]*n+H[:,0]; b=H[~np.isin(k,r)]; nx=dict(b.tolist()); assert len(nx)==len(b),'the border touches itself'; o=[b[0,0]]
    while nx[o[-1]]!=o[0]: o.append(nx[o[-1]])
    assert len(o)==len(b),('more than one border',len(o),len(b)); return np.array(o)
# ====================================================================== laying flat
def flat(X,F,U,rounds=80):
    """Lays a piece flat, as rigidly as it goes (Liu and others 2008), from the first guess U."""
    n=len(X); a,b,c=(X[F[:,k]] for k in range(3)); e0,e1,e2=c-b,a-c,b-a; A2=np.linalg.norm(np.cross(e2,-e1),axis=1)+1e-14; cot=np.stack([-(e1*e2).sum(1),-(e2*e0).sum(1),-(e0*e1).sum(1)],1)/A2[:,None]; cot=np.clip(cot,.02,8)
    l=np.linalg.norm(e2,axis=1)+1e-9; ax=e2/l[:,None]; nz=norm(np.cross(e2,-e1)); ay=np.cross(nz,ax); L=np.zeros((len(F),3,2)); L[:,1,0]=l; L[:,2,0]=(-e1*ax).sum(1); L[:,2,1]=(-e1*ay).sum(1)
    I=np.concatenate([F[:,1],F[:,2],F[:,0]]); J=np.concatenate([F[:,2],F[:,0],F[:,1]]); w=np.concatenate(cot.T); K=sp.csr_matrix((np.r_[w,w],(np.r_[I,J],np.r_[J,I])),(n,n)); K=sp.diags(np.asarray(K.sum(1)).ravel())-K+sp.csr_matrix(([1.],([0],[0])),(n,n)); lu=splu(K.tocsc())
    for _ in range(rounds):
        S=np.zeros((len(F),2,2)); 
        for k in range(3): i,j=(k+1)%3,(k+2)%3; S+=cot[:,k,None,None]*np.einsum('ni,nj->nij',U[F[:,i]]-U[F[:,j]],L[:,i]-L[:,j])
        u,_,vt=np.linalg.svd(S); d=np.sign(np.linalg.det(u@vt)); u[:,:,1]*=d[:,None]; R=u@vt; q=np.zeros((n,2))
        for k in range(3): i,j=(k+1)%3,(k+2)%3; r=cot[:,k,None]*np.einsum('nij,nj->ni',R,L[:,i]-L[:,j]); np.add.at(q,F[:,i],r); np.add.at(q,F[:,j],-r)
        q[0]+=U[0]; U=lu.solve(q)
    s=np.linalg.norm(U[F[:,1]]-U[F[:,0]],axis=1)/l; print('   laid flat: stretch',np.percentile(s,[1,50,99]).round(3),flush=True); return U
def upright(U,X,m):
    """Turns a flat piece so that the points m, which lie one above the other on the body, do so in the weave."""
    c=U[m]-U[m].mean(0); d=np.linalg.svd(c,full_matrices=False)[2][0]; d*=np.sign(((c@d)*(X[m,1]-X[m,1].mean())).sum()); U=np.c_[U@[d[1],-d[0]],U@d]; o=m[X[m,1].argmin()]; return U-U[o]+[X[o,0],X[o,1]]
def piece(name,X,F,U,T,who,part=0,lines=()):
    """A flat piece with its border cut into named curves. who(marks, middle of a border edge) gives the names."""
    o=loop(F); e=T[o]&np.roll(T[o],-1); mid=(X[o]+X[np.roll(o,-1)])/2; lab=np.array([who(int(t),p) for t,p in zip(e,mid)]); k0=np.where(lab!=np.roll(lab,1))[0]
    o,lab=np.roll(o,-k0[0]),np.roll(lab,-k0[0]); s=np.r_[np.where(lab!=np.roll(lab,1))[0],len(o)]; c=[(lab[a],np.r_[o,o[:1]][a:b+1]) for a,b in zip(s[:-1],s[1:])]; print('  ',name,[(str(n),len(i),round(float(G.plen(U[i]))*100,1)) for n,i in c],flush=True); assert len({n for n,_ in c})==len(c) and all(n for n,_ in c)
    p=G.Panel(name,[(str(n),U[i]) for n,i in c],part=part,lines=list(lines)); p.X,p.F,p.U=X,F,U; return p

# ====================================================================== from pieces to a garment
class Sheet:
    """The body with a sheet stretched over the part that a garment is cut from."""
    def __init__(s,B,keep,least=.0015,up=.35,soft=30):
        s.B=B; v,F=region(B,keep); s.v,s.F=v,F; P,N=B.P[v],B.N[v]; s.M,h=stretch(P,F,N,np.full(len(v),least),up=up,soft=soft); s.X=P+s.M*h[:,None]; s.h=h; print('   sheet:',len(v),'points, leaves the skin by up to',round(h.max()*1e3,1),'mm',flush=True)
    def fine(s,n=2):
        X,F=s.X,s.F
        for _ in range(n): X,F=halve(X,F)
        return X,F,np.zeros(len(X),int)
    def bind(s,x):
        """The place on the skin under each point of the sheet: three corners and weights."""
        import copy; b=copy.copy(s.B); b.P=s.B.P.copy(); b.P[s.v]=s.X; b.F=s.v[s.F]; b.arm=np.zeros(len(b.P)); f,w,p=G.closest_body(b,x,np.zeros(len(x))); print('   bound, farthest',round(np.linalg.norm(p-x,axis=1).max()*1e3,2),'mm'); return f,w
def make(pt,S,o):
    """o: id, h, fine {curve: metres}, least(points, place on the sheet) = metres off the skin, edges {curve: [(depth, share, less)]}: rows that turn in at a free edge, see src/cloth/snug.js."""
    pt.h_curve=o['fine']; R=G.build(pt,o['h'],hs=1); X=np.zeros((len(R.uv),3))
    for i,p in enumerate(pt.panels): q=R.pid==i; w,t=G.locate(p.U,p.F,R.uv[q]); X[q]=(p.X[p.F[t]]*w[...,None]).sum(1)
    P=G.merge_mean(R,X); n=R.ng; geo=[P]; mate=[]; U=[R.uv]; Ug=[R.g]; Up=[R.pid]; Us=[np.ones(len(R.uv))]; T=[R.tri]; Tp=[R.tp]; Tin=[np.zeros(len(R.tri),bool)]; nu=len(R.uv); ng=n; rims=[]; done={}
    for (pn,cn),i in [((p.name,c),i) for i,p in enumerate(pt.panels) for c,_ in p.curves if c in o['edges']]:
        c=R.curve[(pn,cn)]; uv=R.uv[c]; d=norm(np.gradient(uv,axis=0)); inn=np.c_[-d[:,1],d[:,0]]; t=R.tri[R.tp==i]; ids=[R.g[c]]; uvs=[uv]; rims.append(R.g[c]); inner=[]
        for k,(v,a,b) in enumerate(o['edges'][cn]):
            q=uv+inn*v; w,j=G.locate(R.uv,t,q); g=R.g[t[j]]; x=(P[g]*w[...,None]).sum(1); row=np.empty(len(c),int)
            for m in range(len(c)):
                key=(int(R.g[c[m]]),k)
                if key not in done: done[key]=ng; geo.append(x[m:m+1]); mate.append((g[m],w[m],a,b)); ng+=1
                row[m]=done[key]
            ids.append(row); uvs.append(q); inner.append(v>.0006)
        I=np.array(ids); Q=np.array(uvs); ny,nx=I.shape; U.append(Q.reshape(-1,2)); Ug.append(I.ravel()); Up.append(np.full(ny*nx,i)); Us.append(np.repeat(np.r_[1,np.where(inner,-1,1)],nx)); K=nu+np.arange(ny*nx).reshape(ny,nx); nu+=ny*nx; a,b,c_,d_=K[1:,:-1],K[1:,1:],K[:-1,1:],K[:-1,:-1]      # the rows go on from the border, seen from outside below it
        k=(np.add.outer(np.arange(ny-1),np.arange(nx-1))%2).astype(bool)[...,None]; tt=np.concatenate([np.where(k,np.stack([a,b,c_],-1),np.stack([a,b,d_],-1)).reshape(-1,3),np.where(k,np.stack([a,c_,d_],-1),np.stack([b,c_,d_],-1)).reshape(-1,3)]); T.append(tt); Tp.append(np.full(len(tt),i)); Tin.append(np.tile(np.repeat(inner,nx-1),2))
    size=G.atlas(pt,o); g=G.assemble_(o['id'],np.concatenate(geo),np.concatenate(Ug),np.concatenate(U),np.concatenate(Up),np.concatenate(Us),np.concatenate(T),np.concatenate(Tp),np.concatenate(Tin),G.seam_lines(pt,R),[p.part for p in pt.panels],[p.off for p in pt.panels],size); assert len(g['P'])==ng,'points without a triangle'
    f,w=S.bind(g['P']); g['bindIdx']=np.c_[f,f[:,:1]].astype(np.uint16); g['bindWgt']=np.c_[w,0*w[:,:1]].astype(np.float32); g['nMain']=n; g['least']=o['least'](P).astype(np.float32); g['mateIdx']=np.array([m[0] for m in mate],np.uint16); g['mateWgt']=np.array([m[1] for m in mate],np.float32); g['turn']=np.array([m[2:] for m in mate],np.float32)
    # the free edges as closed walks
    nx={}; [nx.update(zip(r[:-1].tolist(),r[1:].tolist())) for r in rims]; g['rims']=[]
    while nx:
        a=next(iter(nx)); r=[a]
        while nx[r[-1]] in nx and nx[r[-1]]!=a: r.append(nx[r[-1]])
        assert nx[r[-1]]==a,'an open edge'; [nx.pop(i) for i in r]; g['rims'].append(r)
    print('   edges',[len(r) for r in g['rims']]); return g,R
def settle(B,g,up=.35,rounds=1500):
    """Where it lies on a body: what src/cloth/snug.js does."""
    b,w=g['bindIdx'].astype(int),g['bindWgt'][...,None]; v,nn=B.P[b],B.N[b]; s=(v*w).sum(1); N=norm((nn*w).sum(1)); n=g['nMain']; F=g['F'][(g['F']<n).all(1)]
    M,h=stretch(s[:n],F,N[:n],g['least'],rounds,up); m,q=g['mateIdx'].astype(int),g['mateWgt']; h2=np.maximum(.0002,(h[m]*q).sum(1)*g['turn'][:,0]-g['turn'][:,1]); M2=norm((M[m]*q[...,None]).sum(1)); return np.r_[s[:n]+M*h[:,None],s[n:]+M2*h2[:,None]]

# ====================================================================== tank top
TANK=dict(hem=.895,neck=(bez([0,1.325],[.050,1.325],[.072,1.362],[.080,1.44]),bez([0,1.366],[.050,1.366],[.074,1.386],[.080,1.44])),      # front, back; lines as seen from the front, right half mirrored
    arm=(join(bez([.1300,1.45],[.131,1.395],[.1335,1.362],[.1385,1.332]),bez([.1385,1.332],[.1437,1.300],[.1535,1.2635],[.176,1.262])),join(bez([.1300,1.45],[.122,1.39],[.1140,1.352],[.1155,1.318]),bez([.1155,1.318],[.1172,1.280],[.138,1.264],[.176,1.262]))))      # high under the arm and far out in front: with the elbows out the skin there gets much longer. Not into the fold of the armpit, which bulges
def beside(c):
    """How far a place lies to the right of a line that is drawn in the view from the front, on both halves of the body."""
    def f(x): q=np.c_[np.abs(x[:,0]),x[:,1]]; d,_,s=G.segdist(c,q,extend=True); return d*s
    return f
def tank(B):
    y=B.P[:,1]; S=Sheet(B,(y>.84)&(y<1.47)&(B.arm<.62)&~((y<1.27)&(B.arm>.3)),soft=30); zs=lambda x:.018-.046*smooth(1.27,1.40,x[:,1]); pt=G.Pattern(); pt.o={}; pt.styles={'side':1,'shoulder':1,'neck':14,'arm':14,'hem':3}
    for back in (0,1):
        X,F,T=S.fine(); nk,ar=beside(TANK['neck'][back]),beside(TANK['arm'][back]); sg=1-2*back
        for f,t in ((lambda x:sg*(x[:,2]-zs(x)),0),(lambda x:-nk(x),1),(lambda x:-ar(x),2),(lambda x:x[:,1]-TANK['hem'],3)): X,F,T=cut(X,F,f,t,T)
        X,F,T=biggest(X,F,T,[0,1.15,.15*sg]); a=np.arctan2(X[:,0]*sg,(X[:,2]-.03)*sg); U=flat(X,F,np.c_[a*.14,X[:,1]]); m=np.where(np.abs(X[:,0])<.006)[0]; U=upright(U,X,m)
        who=lambda t,p:('neck' if t>>1&1 else ('arm' if t>>2&1 else 'hem' if t>>3&1 else 'shoulder' if p[1]>1.33 else 'side')+('' if t>>3&1 else 'R' if p[0]<0 else 'L')); pt.add(piece(('front','back')[back],X,F,U,T,who))
    for s in 'LR': pt.sew+=[(('front',k+s),('back',k+s),True) for k in ('side','shoulder')]
    lay=[(0,1,.0006),(.0005,1,.0011),(.010,1,.0012)]; e={'neck':lay,'armL':lay,'armR':lay,'hem':[(0,1,.0006),(.0005,1,.0012),(.006,1,.0013),(.022,1,.0013)]}
    def least(P): d=np.minimum(np.abs(np.where(P[:,2]>zs(P),beside(TANK['neck'][0])(P),beside(TANK['neck'][1])(P))),np.abs(np.where(P[:,2]>zs(P),beside(TANK['arm'][0])(P),beside(TANK['arm'][1])(P)))); return .0012+.0008*smooth(.004,.03,d)*smooth(1.28,1.20,P[:,1])+.0022*smooth(1.16,1.05,P[:,1])+.0022*smooth(.135,.155,np.abs(P[:,0]))*smooth(1.232,1.258,P[:,1])      # looser right under the arm, where raised arms push the skin out
    return pt,S,dict(id='tank',h=.0092,fine={'neck':.0058,'armL':.0058,'armR':.0058,'hem':.0085,'shoulderL':.007,'shoulderR':.007},least=least,edges=e,clear=.032,neck=.06,meta=dict(kind='top',hem=TANK['hem']))

# ====================================================================== sport shorts
TRUNKS=dict(waist=lambda x:.985-.004*smooth(-.05,.12,x[:,2]),band=.034,hem=.645)
def trunks(B):
    y=B.P[:,1]; S=Sheet(B,(y>.54)&(y<1.06)&(B.arm<.3),soft=30); zs=lambda x:.014+.0*x[:,2]; pt=G.Pattern(); pt.o={}; pt.styles={'side':1,'inner':1,'middle':1,'hem':3,'waist':0,'join':2}
    leg=lambda x:x[:,1]-TRUNKS['hem']-.010*smooth(.02,.17,np.abs(x[:,0])); top=lambda x:TRUNKS['waist'](x)-x[:,1]; low=lambda x:top(x)-TRUNKS['band']
    for back in (0,1):
        sg=1-2*back; split=lambda x:sg*(x[:,2]-zs(x)); s0='LR' if not back else 'RL'
        X,F,T=S.fine(); 
        for f,t in ((split,0),(top,1),(lambda x:-low(x),2)): X,F,T=cut(X,F,f,t,T)
        X,F,T=biggest(X,F,T,[0,.97,.12*sg]); X,F,T=cut_mark(X,F,T,lambda x:x[:,0],4); a=np.arctan2(X[:,0]*sg,(X[:,2]-.02)*sg); U=upright(flat(X,F,np.c_[a*.14,X[:,1]]),X,np.where(np.abs(X[:,0])<.006)[0]); pt.add(piece(('bandF','bandB')[back],X,F,U,T,lambda t,p:'waist' if t>>1&1 else 'join'+('L' if p[0]>0 else 'R') if t>>2&1 else ('side' if t&1 else '?')+('L' if p[0]>0 else 'R'),part=1))
        for s in (1,-1):
            X,F,T=S.fine(); 
            for f,t in ((split,0),(low,2),(lambda x:s*x[:,0],3),(leg,5)): X,F,T=cut(X,F,f,t,T)
            X,F,T=biggest(X,F,T,[.09*s,.85,.12*sg]); a=np.arctan2((X[:,0]-.09*s)*sg,(X[:,2]-.02)*sg); U=flat(X,F,np.c_[a*.10,X[:,1]]); i=np.where((T>>2&1)>0)[0]; j=np.where((T>>5&1)>0)[0]; U=straight(U,i,j)
            who=lambda t,p:'join' if t>>2&1 else 'middle' if t>>3&1 else 'hem' if t>>5&1 else 'side' if abs(p[0])>.1 else 'inner'; pt.add(piece(('f','b')[back]+('L' if s>0 else 'R'),X,F,U,T,who))
    for s in 'LR': pt.sew+=[(('f'+s,k),('b'+s,k),True) for k in ('side','inner')]+[(('bandF','join'+s),('f'+s,'join'),True),(('bandB','join'+s),('b'+s,'join'),True),(('bandF','side'+s),('bandB','side'+s),True)]
    pt.sew+=[(('fL','middle'),('fR','middle'),True),(('bL','middle'),('bR','middle'),True)]
    e={'waist':[(0,.5,0),(.0005,0,0)],'hem':[(0,1,.0006),(.0005,1,.0012),(.006,1,.0013),(.016,1,.0013),(.030,1,.0013)]}
    def least(P): return .0014+.0006*smooth(.95,.90,P[:,1])+.0030*smooth(.80,.655,P[:,1])*smooth(-.01,.03,np.abs(P[:,0])-.02)
    return pt,S,dict(id='trunks',h=.0105,fine={'hem':.0085,'waist':.0105,'joinL':.0105,'joinR':.0105,'join':.0105},least=least,edges=e,clear=.018,meta=dict(kind='bottom'))
def straight(U,i,j):
    """Turns a trouser piece so that its hem lies level below its waist."""
    c=U[j]-U[j].mean(0); d=np.linalg.svd(c,full_matrices=False)[2][0]; n=np.array([-d[1],d[0]]); n*=np.sign((U[i].mean(0)-U[j].mean(0))@n); return np.c_[U@[n[1],-n[0]],U@n]-[0,U[j].mean(0)@n]
def cut_mark(X,F,T,f,tag):
    """Lays a row of points along f = 0 without taking anything away."""
    a,b=cut(X,F,f,tag,T),cut(X,F,lambda x:-f(x),tag,T); X=np.r_[a[0],b[0]]; T=np.r_[a[2],b[2]]; F=np.r_[a[1],b[1]+len(a[0])]; k=np.round(X/1e-7).astype(np.int64); _,u,i=np.unique(k,axis=0,return_index=True,return_inverse=True); F=i.ravel()[F]; return X[u],F[(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,2]!=F[:,0])],T[u]
MAKERS=dict(tank=tank,trunks=trunks)
# ====================================================================== folds
def buckle(r,dx,dy,cell,wave,seed,time=60,dt=.15,c=1.3):
    """Folds of a thin sheet that has a little too much cloth: they come up where r > 0, about `wave` apart, along the direction (dx, dy), end and branch by themselves and die out where r < 0. A pattern equation (Swift and Hohenberg 1977) that also dislikes change along the fold."""
    w=np.random.default_rng(seed).normal(0,.05,r.shape); f=2*np.pi*np.fft.fftfreq(len(r)); k2=(2*np.pi/wave*cell)**2; q=(2-2*np.cos(f)); K=(q[:,None]+q[:r.shape[1]//2+1])/k2; low=1/(1+dt*((1-K)**2+c*K))
    def along(a): p=np.pad(a,1,mode='wrap'); xx=p[1:-1,2:]+p[1:-1,:-2]-2*a; yy=p[2:,1:-1]+p[:-2,1:-1]-2*a; xy=(p[2:,2:]+p[:-2,:-2]-p[2:,:-2]-p[:-2,2:])/4; return dx*dx*xx+dy*dy*yy+2*dx*dy*xy-xx-yy
    for _ in range(int(time/dt)): w=np.fft.irfft2(np.fft.rfft2(w+dt*(r*w-w**3+c*along(w)/k2))*low,r.shape)
    return w
def soft_noise(shape,scale,seed):
    from scipy.ndimage import gaussian_filter; a=gaussian_filter(np.random.default_rng(seed).normal(size=shape),scale,mode='reflect'); return a/a.std()
def fold_map(g,id,zones,size=1024,cell=2):
    """Draws the folds into the picture that the shader reads: normals (red, green) and how deep in a fold (blue). zones(places, sheet coordinates) -> (how much cloth is too much, direction of the folds, wave, height in metres)."""
    from PIL import Image; from scipy.ndimage import distance_transform_edt, gaussian_filter, zoom, map_coordinates
    n=size//cell; k=n/g['size']; t=g['I'][(g['sgn']>0)[g['I']].all(1)]; img=np.zeros((n,n,5)); c=np.zeros((n,n),np.uint8); G.uvraster(g['uv']*k,t,np.c_[g['P'][g['rg']],np.eye(int(g['pid'].max())+1)[g['pid']]@np.arange(int(g['pid'].max())+1),g['dist']],n,n,img,c); ok=c>0; i=distance_transform_edt(~ok,return_distances=False,return_indices=True); far=distance_transform_edt(~ok); img=img[i[0],i[1]]; mm=1000*g['size']/n; z=np.zeros((n,n))
    for m,(r,ang,wave,high,seed) in enumerate(zones(img[...,:3],np.round(img[...,3]).astype(int),lambda s,q:soft_noise((n,n),s/mm,q))): N=lambda s,q:soft_noise((n,n),s/mm,seed+q); w=buckle(np.where(far<6,r,-1.),np.cos(ang),np.sin(ang),mm/1000,wave,seed+m); a=230*wave; w=map_coordinates(w,np.indices((n,n))+np.stack([N(900*wave,7),N(900*wave,8)])*a/mm,order=1,mode='nearest'); w=np.tanh(1.1*w); z+=high*(w-.35*w*w)*np.clip(.62+.5*N(1100*wave,9),0,1.5); print('   folds',id,m,'height',round(float(np.abs(z[ok]).max())*1e3,2),'mm',flush=True)
    z+=.00028*soft_noise((n,n),14/mm,5); z=zoom(z,cell,order=3); gx,gy=np.gradient(gaussian_filter(z,1.2))[::-1]; e=g['size']/size; N=np.stack([-gx/e,-gy/e],-1)/1.3; deep=(z-gaussian_filter(z,9))/.0065
    I=np.dstack([np.clip(N*.5+.5,0,1),np.clip(.5+.5*deep,0,1)])[::-1]; Image.fromarray((np.concatenate([I,I])*255+.5).astype(np.uint8)).save(f'{G.OUT}/{id}.jpg',quality=90,subsampling=0); return z
def creases(size=512,wide=.24,wave=.0165,seed=5):
    """Creases of knitted cloth that is pushed together along v, as a tile without edges: slope (red, green; 1 = as steep as they get) and height (blue). The shader lays it across whichever way the cloth is pushed together, see src/materials/cloth.js."""
    from PIL import Image; from scipy.ndimage import gaussian_filter, map_coordinates
    n=size; mm=1000*wide/n; N=lambda s,q:(lambda a:a/a.std())(gaussian_filter(np.random.default_rng(seed+q).normal(size=(n,n)),s/mm,mode='wrap')); w=0
    for a,k,q in ((1.,1.,1),(.45,.62,2)): w=w+a*buckle(.42+.5*N(16,q),np.cos(.0),np.sin(.0),wide/n,wave*k,seed+q,time=36)
    d=np.stack([5.5*N(24,7)+1.4*N(9,9),3.*N(26,8)])/mm; w=map_coordinates(w,np.indices((n,n))+d,order=3,mode='grid-wrap'); w=w/w.std(); w=np.tanh(.8*w)*1.1-.28*np.clip(w,-2,2)**2*.35; w=gaussian_filter(w,1.1/mm,mode='wrap')
    gx,gy=[(np.roll(w,-1,a)-np.roll(w,1,a))/2 for a in (1,0)]; k=1/np.percentile(np.hypot(gx,gy),97); h=(w-w.min())/(w.max()-w.min()); print('creases: steepest 3 % from',round(1/k/mm*1e3),', height',np.percentile(h,[5,50,95]).round(2))
    I=np.dstack([np.clip(-gx*k*.5+.5,0,1),np.clip(-gy*k*.5+.5,0,1),h])[::-1]; f=G.OUT+'/../tex/cloth_creases.jpg'; Image.fromarray((I*255+.5).astype(np.uint8)).save(f,quality=88,subsampling=0); print(f)
def tank_folds(X,part,noise):
    x,y,z=X[...,0],X[...,1],X[...,2]; back=part==1; side=smooth(.05,.13,np.abs(x)); waist=np.exp(-((y-1.075)/.050)**2); hips=np.exp(-((y-.955)/.03)**2); u=np.where(back,-x,x)
    r=np.where(back,1.5*waist*(1-.5*side)+.5*hips*side,1.2*waist*(.3+.7*side)+.8*hips*(1-.7*side))-.62; turn=np.where(back,.10*np.sign(u)*side,-.34*np.sign(u)*side); yield r+.45*noise(26,11),turn+.22*noise(30,12),.026,.0009,21      # across the waist, at the sides rising outwards; at the small of the back
    yield r+.1+.4*noise(40,17),turn*1.6+.3*noise(45,18),.050,.0014,25
    arm=np.exp(-((np.abs(x)-.13)/.024)**2-((y-1.215)/.035)**2)*(~back); yield 1.5*arm-.5+.3*noise(15,14),np.where(u>0,.85,np.pi-.85)+.25*noise(20,15),.020,.0007,31      # from the armhole towards the chest
def trunks_folds(X,part,noise):
    x,y,z=X[...,0],X[...,1],X[...,2]; back=z<.014; band=y>.952; a=np.abs(x); lap=np.exp(-((y-(.795+.75*(a-.03)))/.030)**2)*smooth(.02,.05,a)*(1-smooth(.12,.16,a)); seat=np.exp(-((y-.775)/.022)**2)*smooth(.02,.05,a); r=np.where(band,-1,np.where(back,1.35*seat,1.45*lap))-.62+.38*noise(20,41); u=np.where(back,-x,x); yield r,np.where(back,.12,.62)*np.sign(u)+.25*noise(25,42),.024,.0008,51      # from the crotch towards the hip; under the seat
    yield np.where(band,1.2,1.3*smooth(.915,.945,y))-.5+.2*noise(12,43),np.full(x.shape,np.pi/2),.0075,.00022,61      # gathered by the elastic
def save(g,meta,id):
    blob=bytearray(); man={}
    def put(k,a,q=False):
        a=np.asarray(a); e={'shape':list(a.shape)}
        if q: s=float(np.abs(a).max())/32767 or 1.; a=np.round(a/s).astype(np.int16); e['scale']=s
        while len(blob)%4: blob.append(0)
        e['dtype']=str(a.dtype); e['off']=len(blob); blob.extend(np.ascontiguousarray(a).tobytes()); man[k]=e
    c=np.array([0,.9,0]); u2=lambda a:np.asarray(a).astype(np.uint16); put('pos',g['P']-c,1); put('ring',u2(g['ring'])); put('bindIdx',u2(g['bindIdx'])); put('bindWgt',u2(np.round(g['bindWgt']*65535))); put('least',g['least'],1); put('mateIdx',u2(g['mateIdx'])); put('mateWgt',u2(np.round(g['mateWgt']*65535))); put('turn',g['turn'],1); put('rims',u2(sum([[len(r)]+r for r in g['rims']],[])))
    put('rGeo',u2(g['rg'])); put('rUV',(g['uv']/g['size']).astype(np.float32)); put('rTan',u2(g['tanIdx'])); put('rAng',np.c_[g['tanAng'],g['hand']*3.],1); put('rSeam',np.clip(np.c_[g['dist'],g['along']],-3,3),1); put('rInfo',np.c_[g['part'],g['style']].astype(np.uint8)); put('idx',u2(g['I'])); put('hidden',np.packbits(g['hidden']>0,bitorder='little')); open(f'{G.OUT}/{id}.bin','wb').write(blob)
    ix=f'{G.OUT}/index.json'; J=json.load(open(ix)); J[id]=dict(meta,snug=1,stance=G.B_STANCE,main=g['nMain'],n=len(g['P']),nr=len(g['rg']),centre=c.tolist(),size=g['size'],arrays=man); json.dump(J,open(ix,'w'),indent=0); print(id,'saved',len(blob)//1024,'KB')
def bake(id,B,preview=None):
    pt,S,o=MAKERS[id](B); g,R=make(pt,S,o); g['ring']=G.rings(len(g['P']),g['F']); g['P']=settle(B,g); g['N']=G.ring_normals(g['P'],g['ring']); G.tangents(g); print('   tight on the neutral body',flush=True)
    g['hidden']=G.hidden(B,g,[(g['P'][r],o['clear']) for r in g['rims']])
    for r in g['rims']: c=g['P'][r]; g['hidden'][cKDTree(c).query(B.P)[0]<(o.get('neck',0) if abs(c[:,0].mean())<.02 and c[:,1].mean()>1.3 else 0)]=0      # leaning forwards one looks a little way into the neck
    fold_map(g,id,dict(tank=tank_folds,trunks=trunks_folds)[id]); save(g,dict(o['meta'],map=id+'.jpg'),id); return g,pt,R,o
if __name__=='__main__':
    q=argparse.ArgumentParser(); q.add_argument('ids',nargs='*'); q.add_argument('--preview'); a=q.parse_args()
    if a.ids==['creases']: creases(); sys.exit()
    B=G.Body()
    for id in a.ids or MAKERS: bake(id,B,a.preview)
