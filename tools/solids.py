"""Furniture and other single things of a room as solid models, for bake_rooms.py ("solid" in rooms.json). TripoSR sees the thing as if the panorama's camera had turned to it
and answers with a closed model of all sides; stand() puts that model on the floor so that it covers the thing in the panorama; dress() reduces it and paints it:
with the panorama where that sees it, with TripoSR's colours, matched to the panorama, on the other sides."""
import os, sys, types, hashlib, functools, cv2, numpy as np, trimesh, xatlas, fast_simplification
from scipy.optimize import minimize
from scipy.spatial import ConvexHull, cKDTree
from scipy import ndimage as ndi
D=np.pi/180; Y=np.array([0,1.,0]); GREY=.13                              # how bright the thing is in the picture the network gets
smooth=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))

def rays(z,n): g=((np.arange(n)+.5)/n*2-1)*z['t']; x,y=np.meshgrid(g,-g); return z['fw']+x[...,None]*z['r']+y[...,None]*z['up']
def seen(z,P): q=P-z['C']; d=q@z['fw']; return np.stack([q@z['r']/d/z['t'],-(q@z['up'])/d/z['t']],-1),d          # where points are in that picture (-1..1), and how far away
def photo(f,C,share,look,dec,paint,pan,n=512,fill=.85):
    """a picture of the cut-out alone, n x n (log-encoded) with its mask, as if the panorama's camera had turned to it; what "whole" outlines and others hide is painted"""
    m=f['mask'].astype(np.float32); H,W=m.shape; onto=lambda d:d*(((f['O']-C)@f['N'])/(d@f['N']))[...,None]+C-f['O']; whole=f['card'].get('whole')
    def turned(p): a,e=np.array(p,float).T*D; return np.stack([np.sin(a),np.tan(e),-np.cos(a)],-1)
    y,x=np.nonzero(m>.5); d=turned(whole) if whole else f['O']+np.stack([(x+.5)/W],1)*f['W']*f['U']+np.stack([1-(y+.5)/H],1)*f['H']*f['V']-C; q=d.mean(0); a,e=np.arctan2(q[0],-q[2]),np.arctan2(q[1],np.hypot(q[0],q[2]))
    for _ in range(5):                                                   # looks at its middle
        fw=np.array([np.cos(e)*np.sin(a),np.sin(e),-np.cos(e)*np.cos(a)]); r=np.cross(fw,Y); r/=np.linalg.norm(r); up=np.cross(r,fw); k=d@fw; X,V=d@r/k,d@up/k; a+=np.arctan((X.min()+X.max())/2)/np.cos(e); e+=np.arctan((V.min()+V.max())/2)
    z=dict(C=C,fw=fw,r=r,up=up,t=max(np.ptp(X),np.ptp(V))/2/fill); R=rays(z,n); I=look(pan,R).astype(np.float32)/255; A=np.clip(share(m,f,onto(R),borderMode=cv2.BORDER_CONSTANT,borderValue=0),0,1)
    if whole: q,_=seen(z,d+C); w=np.zeros((n,n),np.float32); cv2.fillPoly(w,[np.round(((q+1)*n/2-.5)*16).astype(np.int32)],1.,cv2.LINE_AA,4); known=(w>0)&ndi.binary_erosion(A>.8,iterations=3); I=paint(np.where((w>0)[...,None],I,np.median(I[known],0)).astype(np.float32),(w>0)&~known); A=cv2.GaussianBlur(w,(0,0),.7)
    lum=dec(I)@np.array([.2126,.7152,.0722]); return I,A,GREY/np.exp(np.mean(np.log(lum[A>.8]+1e-4))),z

# ---- the network
@functools.lru_cache(None)
def net(M):
    import torch, re; torch.set_num_threads(2); o=f'{M}/TripoSR'; sys.path.insert(0,o)
    for n in ('rembg','imageio','torchmcubes'): sys.modules.setdefault(n,types.ModuleType(n))                                      # only needed for parts that are not used here
    sys.modules['torchmcubes'].marching_cubes=None; from tsr.system import TSR; from omegaconf import OmegaConf
    c=OmegaConf.load(o+'/config.yaml'); OmegaConf.resolve(c); m=TSR(c); s=torch.load(o+'/model.ckpt',map_location='cpu',weights_only=True,mmap=True); own=m.state_dict()
    new=lambda k:re.sub(r'(layers\.\d+)\.output\.dense',r'\1.mlp.fc2',re.sub('intermediate.dense','mlp.fc1',re.sub('attention.output.dense','attention.o_proj',re.sub(r'attention\.attention\.(.)\w+',r'attention.\1_proj',k.replace('.encoder.layer.','.layers.')))))      # newer versions of transformers renamed the parts of ViT
    m.load_state_dict({k if k in own else new(k):v for k,v in s.items()}); return m.eval()
def guess(M,cache,I,n=224,level=25.):
    """corner points (x towards the camera, y to the right, z up), triangles and colours for a picture (0..1) on grey"""
    o=f"{cache}/{hashlib.md5((I*255+.5).astype(np.uint8).tobytes()).hexdigest()}.npz"
    if not os.path.exists(o):
        import torch; from skimage.measure import marching_cubes; m=net(M)
        with torch.no_grad():
            code=m([I],device='cpu')[0]; r=m.renderer.cfg.radius; g=torch.linspace(-r,r,n); e=np.stack([m.renderer.query_triplane(m.decoder,torch.stack(torch.meshgrid(x[None],g,g,indexing='ij'),-1).reshape(-1,3),code)['density_act'].reshape(n,n).numpy() for x in g])
            v,f,_,_=marching_cubes(e,level); v=(v/(n-1)*2*r-r).astype(np.float32); c=m.renderer.query_triplane(m.decoder,torch.from_numpy(v),code)['color'].numpy()
        np.savez_compressed(o,v=v,f=f[:,::-1].astype(np.int32),c=c.astype(np.float16))
    z=np.load(o); return z['v'].astype(np.float64),z['f'],z['c'].astype(np.float64)

# ---- the model
def lighter(v,f,n):
    """about n triangles, without crumbs and without the steps of the grid it was cut from"""
    q=trimesh.Trimesh(v,f,process=False); parts=trimesh.graph.connected_components(q.face_adjacency,min_len=60); q=trimesh.Trimesh(v,f[np.concatenate([p for p in parts if len(p)>.004*len(f)])]); trimesh.smoothing.filter_taubin(q,.5,-.53,8)
    q=trimesh.Trimesh(*fast_simplification.simplify(np.asarray(q.vertices,np.float32),np.asarray(q.faces,np.int32),target_count=n,agg=5)); q.update_faces(q.nondegenerate_faces()); q.remove_unreferenced_vertices(); return np.asarray(q.vertices),np.asarray(q.faces)
def stand(v,f,A,z,n=128):
    """The network guesses from how high the picture was taken, so its models lean. Tries every side the model could stand on and takes the one that, turned, scaled and moved (and leant a little, because its feet are not all equally long), covers the thing best. Returns a function for the corner points and the overlap"""
    A=cv2.resize(A,(n,n),interpolation=cv2.INTER_AREA)>.5; C,r,fw=z['C'],z['r'],z['fw']; ahead=np.array([fw[0],0,fw[2]])/np.hypot(fw[0],fw[2]); B=np.stack([-ahead,r,Y],1); lo,fo=lighter(v,f,1400)
    def put(p,T,v): a,b=np.cos(p[0]),np.sin(p[0]); q=v@T.T; q=q+np.cross([p[5],p[6],0],q); q=q@np.array([[a,b,0],[-b,a,0],[0,0,1]])*np.exp(p[3])*[1,1,np.exp(p[4])]; q[:,2]-=q[:,2].min(); return q@B.T+ahead*p[1]+r*p[2]
    def overlap(p,T):
        m=np.zeros((n,n),np.uint8)
        for t in np.round(((seen(z,put(p,T,lo))[0]+1)*n/2-.5)*16).astype(np.int32)[fo]: cv2.fillConvexPoly(m,t,1,cv2.LINE_8,4)
        return (A&(m>0)).sum()/(A|(m>0)).sum()
    def best(p,T,step,free,turns): x=np.array(p,float)[:free]; full=lambda q:[*q,*p[free:]]; c=minimize(lambda q:1-overlap(full(q),T)+.02*(q[0]/D/60)**2+.5*full(q)[4]**2+.02*(full(q)[5]**2+full(q)[6]**2)/(3*D)**2,x,method='Nelder-Mead',options=dict(maxiter=turns,initial_simplex=np.array([x]+[x+s for s in np.diag(step[:free])]))); return c.fun,full(c.x)
    h=ConvexHull(v[::7]); u=h.equations[:,:3]; w=h.points; area=np.array([np.linalg.norm(np.cross(w[s[1]]-w[s[0]],w[s[2]]-w[s[0]]))/2 for s in h.simplices]); sides=[]
    for i in np.argsort(-area):
        d=-u[i]*np.sign(u[i,2]); a=area[u@u[i]>.9986].sum()                # ... or a flat top that has to be level, for benches with a leg that came out too short
        if len(sides)<40 and d[2]<-.7 and (u[i,2]<0 or a>.3*area.max()) and not any(s[0]@d>.9986 for s in sides): sides.append((d,a))
    top=max(a for _,a in sides); sides=[(d,.02*min(1,a/top*3)) for d,a in sides]                                                              # on a tiny side it would fall over: only if it fits much better
    far=C[1]/np.tan(np.arctan(((np.nonzero(A)[0].max()+.5)/n*2-1)*z['t'])-np.arctan2(fw[1],np.hypot(fw[0],fw[2]))); high=np.ptp(np.nonzero(A)[0])/n*2*z['t']*far; L=[]
    for d,a in sides:
        c=np.cross(d,[0,0,-1.]); s=np.linalg.norm(c); T=np.eye(3) if s<1e-9 else trimesh.transformations.rotation_matrix(np.arctan2(s,-d[2]),c)[:3,:3]; e,p=best([0,far*1.12,0,np.log(high/np.ptp((lo@T.T)[:,2])),0,0,0],T,[.2,.2,.1,.12],4,60); L.append((e-a,p,T,a))
    L=[(e-a,p,T) for _,q,T,a in sorted(L,key=lambda l:l[0])[:5] for e,p in [best(q,T,[.12,.1,.05,.08,.08,.04,.04],7,400)]]; _,p,T=min(L,key=lambda l:l[0]); return lambda v:put(p,T,v),overlap(p,T)
def dress(V,F,c,I,A,k,z,n,dens,tone,untone):
    """V, F, c: the placed model; I, A, k, z: its picture. Returns corner points, places in the picture (0..1), triangles, picture (log-encoded)"""
    v,f=lighter(V,F,n); T=xatlas.Atlas(); T.add_mesh(v.astype(np.float32),f.astype(np.uint32)); o=xatlas.PackOptions(); o.texels_per_unit=dens; o.padding=3; o.bilinear=True; T.generate(xatlas.ChartOptions(),o); at,tri,uv=T[0]; w,h=T.width,T.height; P=v[at]; tri=tri.astype(np.int64); xy=uv*[w,h]
    q=trimesh.Trimesh(v,f,process=False).vertex_normals[at]; pos,nor,ok=np.zeros((h,w,3)),np.zeros((h,w,3)),np.zeros((h,w),bool)
    for t in tri:                                                        # every texel: where it is and which way it faces
        a,b,d=xy[t]; x0,y0=np.maximum(np.floor(xy[t].min(0)-1),0).astype(int); x1,y1=np.ceil(xy[t].max(0)+1).astype(int); gx,gy=np.meshgrid(np.arange(x0,min(x1,w))+.5,np.arange(y0,min(y1,h))+.5); s=(b[0]-a[0])*(d[1]-a[1])-(d[0]-a[0])*(b[1]-a[1])
        if abs(s)<1e-9: continue
        l1=((gx-a[0])*(d[1]-a[1])-(d[0]-a[0])*(gy-a[1]))/s; l2=((b[0]-a[0])*(gy-a[1])-(gx-a[0])*(b[1]-a[1]))/s; L=np.stack([1-l1-l2,l1,l2],-1); e=np.sqrt(abs(s)); m=(L>-.75/max(e,1.)).all(-1)&~(ok[y0:y1,x0:x1]&(L<0).any(-1)); L=np.clip(L,0,1); L/=L.sum(-1,keepdims=True); pos[y0:y1,x0:x1][m]=(L@P[t])[m]; nor[y0:y1,x0:x1][m]=(L@q[t])[m]; ok[y0:y1,x0:x1][m]=True
    p,u=pos[ok],nor[ok]; u/=np.linalg.norm(u,axis=1,keepdims=True)+1e-9; d,i=cKDTree(V).query(p,4,workers=2); g=1/(d+1e-4); own=(c[i]*g[...,None]).sum(1)/g.sum(1,keepdims=True)
    N=A.shape[0]; e=v[f]; a=np.linalg.norm(np.cross(e[:,1]-e[:,0],e[:,2]-e[:,0]),axis=1); r=np.random.default_rng(1); j=r.choice(len(f),2000000,p=a/a.sum()); b=r.random((len(j),2)); b=np.where(b.sum(1,keepdims=True)>1,1-b,b); S,dist=seen(z,e[j,0]+(e[j,1]-e[j,0])*b[:,:1]+(e[j,2]-e[j,0])*b[:,1:]); S=((S+1)*N/2).astype(int); m=((S>=0)&(S<N)).all(1); near=np.full((N,N),1e9); np.minimum.at(near,(S[m,1],S[m,0]),dist[m]); near=ndi.minimum_filter(near,5)
    S,dist=seen(z,p); S=((S+1)*N/2-.5)[:,::-1].T; get=lambda a:np.stack([ndi.map_coordinates(b,S,order=1,mode='nearest') for b in np.atleast_3d(a).astype(np.float32).transpose(2,0,1)],-1).squeeze(); to=z['C']-p; to/=np.linalg.norm(to,axis=1,keepdims=True); pic=tone(get(I),k)
    share=smooth(.15,.45,(u*to).sum(1))*(dist<get(near)+.03)*smooth(.6,1.,get(cv2.GaussianBlur(ndi.binary_erosion(A>.8,iterations=3).astype(np.float32),(0,0),1.5))); m=share>.7
    for x in range(3): own[:,x]=own[:,x]*(q:=np.clip(np.std(pic[m,x])/max(np.std(own[m,x]),1e-3),.7,1.5))+np.median(pic[m,x])-np.median(own[m,x])*q if m.sum()>50 else own[:,x]
    J=np.zeros((h,w,3),np.float32); J[ok]=untone(np.clip(own+(pic-own)*share[:,None],.004,.99),k); return P,uv,tri.reshape(-1),J[tuple(ndi.distance_transform_edt(~ok,return_distances=False,return_indices=True))]
