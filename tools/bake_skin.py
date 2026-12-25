"""Bakes the skin module's static maps from the GNM mesh (Apache 2.0) into assets/tex/skin_*.png. Needs numpy, scipy, opencv, trimesh + embreex.
   skin_masks.png   head UV 1024: R lips, G oily zones, B thin tissue (light passes through), A sky visibility (mouth taken with the jaw open)
   skin_masks2.png  head UV 1024: R wet lid rims, G eyelids and eye surround, B scalp hair zone, A beard zone
   skin_verts.png   per geometry vertex, 512 wide, three blocks of 74 rows: [cos,sin of the angle round the neck rim, distance to it /.2 m, mouth lining] [eye socket, flushed areas, inner lip, -] [open directions: visibility of w = a + b.w, stored b.xyz,a as (x+2)/4]
   skin_micro.png   tiling 512, about 15 mm: RG slope *.5+.5, B height, A slope^2 * 4
   skin_wrinkles.png head UV window WIN, 1024: height layers R brow raise (upper part) / nose scrunch (lower part), G frown, B squint, A smile; .5 = flat, full range +-.6 mm
   skin_bake.bin    what src/photo/texture.js must know about each of the first nHead vertices, 10 bytes: lips, sky visibility, oily, lid, beard, scalp, flushed, brow, nostril, distance to the neck rim /.2 m (made from masks and verts, so run it after them)
   skin_body.png    body UV 2048: R relief (.5 flat, +-1 mm), G palms and soles up to .45, nails above, B warmth (knuckles, palms, elbows, knees, soles), A sky visibility
   usage: python bake_skin.py [masks|micro|wrinkles|body|zones ...]"""
import os, sys, json, numpy as np, cv2
from scipy.ndimage import gaussian_filter as G, distance_transform_edt as edt, map_coordinates
from scipy.spatial import cKDTree
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
AS=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets'); OUT=AS+'/tex/skin_'
WIN=(.2,.8,.36,.96)                          # u0,u1,v0,v1 of the wrinkle window (also in skin.js)
meta=json.load(open(AS+'/human.json')); blob=open(AS+'/human.bin','rb').read()
def A(n):
    a=meta['arrays'][n]; r=np.frombuffer(blob,a['dtype'],int(np.prod(a['shape'])),a['off']).reshape(a['shape']); return r*a['scale'] if 'scale' in a else r
P=A('base').astype(np.float64); rg=A('rGeo').astype(int); ruv=A('rUV').astype(np.float64); Rg=A('region')>0; NG=len(P)
IH,IB=A('idx_skinHead').reshape(-1,3),A('idx_skinBody').reshape(-1,3); LM=(P[A('lmIdx')]*A('lmWgt')[...,None]).sum(1); EYE=np.array(meta['eyes'])
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
rng=np.random.default_rng(7)
def tri_all(): return rg[np.concatenate([A('idx_'+m).reshape(-1,3) for m in ('skinHead','skinBody','eyeInL','eyeInR','teeth','tongue')])]
def vnormals(V,T):
    n=np.cross(V[T[:,1]]-V[T[:,0]],V[T[:,2]]-V[T[:,0]]); o=np.zeros_like(V); [np.add.at(o,T[:,k],n) for k in range(3)]; return o/np.maximum(np.linalg.norm(o,axis=1,keepdims=True),1e-12)
def raster(idx,attr,S,win=(0,1,0,1)):
    """attr: (render vertex, C). Returns image (row 0 = v max) and coverage."""
    C=attr.shape[1]; im=np.zeros((S,S,C),np.float32); cov=np.zeros((S,S),bool); q=np.stack([(ruv[:,0]-win[0])/(win[1]-win[0])*S-.5,(win[3]-ruv[:,1])/(win[3]-win[2])*S-.5],1)
    for t in idx:
        a,b,c=q[t]; x0,y0=np.floor(np.minimum(np.minimum(a,b),c)).astype(int); x1,y1=np.ceil(np.maximum(np.maximum(a,b),c)).astype(int)
        if x1<0 or y1<0 or x0>=S or y0>=S: continue
        x0,y0,x1,y1=max(x0,0),max(y0,0),min(x1,S-1),min(y1,S-1); d=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(d)<1e-12: continue
        X,Y=np.meshgrid(np.arange(x0,x1+1),np.arange(y0,y1+1)); v=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/d; w=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/d; u=1-v-w; e=-.01; m=(u>=e)&(v>=e)&(w>=e)
        if m.any(): im[Y[m],X[m]]=u[m,None]*attr[t[0]]+v[m,None]*attr[t[1]]+w[m,None]*attr[t[2]]; cov[Y[m],X[m]]=True
    return im,cov
def dilate(im,cov):                          # fills outside the islands with the nearest inside value
    i=edt(~cov,return_distances=False,return_indices=True); return im[i[0],i[1]]
def save(n,im): cv2.imwrite(OUT+n+'.png',cv2.cvtColor(np.clip(np.round(im*255),0,255).astype(np.uint8),cv2.COLOR_RGBA2BGRA),[cv2.IMWRITE_PNG_COMPRESSION,9]); print(n,os.path.getsize(OUT+n+'.png')//1024,'KB')
def expr(**w):
    o=A('exprOff'); x=A('exprIdx').astype(int); d=A('exprDelta'); V=P.copy()
    for n,k in w.items(): s=meta['expressions'].index(n); V[x[o[s]:o[s+1]]]+=k*d[o[s]:o[s+1]]
    return V
def both(n,k): return {n+'_l':k,n+'_r':k}
def rays(V,T,N,n=256,reach=.6):              # cosine-weighted visibility per vertex
    import trimesh; mesh=trimesh.Trimesh(V,T,process=False); s=np.arange(n); r=np.sqrt((s+.5)/n); a=s*2.399963; L=np.stack([r*np.cos(a),r*np.sin(a),np.sqrt(1-r*r)],1); vis=np.zeros(len(V))
    t=np.cross(N,np.where(np.abs(N[:,1:2])<.9,[[0,1,0]],[[1,0,0]])); t/=np.linalg.norm(t,axis=1,keepdims=True)+1e-12; b=np.cross(N,t); use=np.unique(T)
    for l in L: d=l[0]*t[use]+l[1]*b[use]+l[2]*N[use]; vis[use]+=~mesh.ray.intersects_any(V[use]+N[use]*4e-4+d*2e-4,d)
    return vis/n
def view(V,T,N,n=320):                      # which directions are open: least-squares fit a + b.w to visibility over the upper hemisphere
    import trimesh; mesh=trimesh.Trimesh(V,T,process=False); i=np.arange(n)+.5; ph=i*2.399963; c=1-2*i/n; sn=np.sqrt(1-c*c); L=np.stack([sn*np.cos(ph),c,sn*np.sin(ph)],1); use=np.unique(T); M=np.zeros((len(V),4,4)); q=np.zeros((len(V),4)); f=lambda l:np.concatenate([[1],l])
    for l in L:
        k=use[N[use]@l>.03]; h=mesh.ray.intersects_any(V[k]+N[k]*1.2e-3+l*3e-4,np.repeat(l[None],len(k),0)); p=f(l); M[k]+=np.outer(p,p); q[k]+=p*(~h)[:,None]
    o=np.zeros((len(V),4)); o[:,0]=1; o[use]=np.linalg.solve(M[use]+np.diag([.05,2.5,2.5,2.5]),q[use][...,None])[...,0]; return o
def blob3(p,c,r): return np.exp(-(((p-np.asarray(c))/np.asarray(r))**2).sum(-1))

def masks():
    import trimesh
    T=tri_all(); N=vnormals(P,T); S=1024; ao=rays(P,T,N); J=expr(jaw_drop=.9,**both('upper_lip_raiser',.4),**both('lower_lip_depressor',.4)); ao2=rays(J,T,vnormals(J,T)); inner=Rg[:,2]|Rg[:,0]; ao=np.where(inner,np.maximum(ao,ao2),ao); see=view(P,T,N); see2=view(J,T,vnormals(J,T)); see=np.where(Rg[:,2][:,None],see2,see)
    TH=[]; th=np.full(NG,.02); m=trimesh.Trimesh(P,rg[IH],process=False); u=np.unique(rg[IH]); 
    for jx,jy in((0,0),(.35,0),(-.35,0),(0,.35),(0,-.35)):   # thickness: shortest way out through the back, two shortest of five rays
        t=np.cross(N,[0,1,.01]); t/=np.linalg.norm(t,axis=1,keepdims=True); d=-(N+jx*t+jy*np.cross(N,t)); d/=np.linalg.norm(d,axis=1,keepdims=True); loc,ri,_=m.ray.intersects_location(P[u]+d[u]*3e-4,d[u],multiple_hits=False); q=np.full(len(u),.02); q[ri]=np.minimum(.02,np.linalg.norm(loc-P[u][ri],axis=1)); TH.append(q)
    th[u]=np.sort(TH,0)[:2].mean(0); at=lambda x:np.asarray(x,np.float64).reshape(NG,-1)[rg]
    im,cov=raster(IH,np.concatenate([at(P),at(ao),at(th),at(Rg[:,0]),at(Rg[:,2]),at(Rg[:,3]),at(Rg[:,1]),at(Rg[:,6])],1).astype(np.float32),S); im=dilate(im,cov); p=im[...,:3].astype(np.float64); ex=im[...,5:]
    sd=lambda f:(edt(f>.5)-edt(f<=.5))*.40/S*1e3        # signed distance in mm (positive inside)
    lips=G(ss(-1.,1.4,sd(ex[...,0])),1.); lips=np.where(p[...,1]>1.4,lips,0); sock=ex[...,1]
    L=LM; x,y,z=p[...,0],p[...,1],p[...,2]; ax=np.abs(x); mid=lambda i,j:.5*(np.array([abs(L[i][0]),L[i][1],L[i][2]])+[abs(L[j][0]),L[j][1],L[j][2]]); pa=np.stack([ax,y,z],-1)
    brow=mid(19,24); tip=L[30]; al=mid(31,35); chin=L[8]; ch=mid(1,15)
    oil=.95*blob3(pa,[0,brow[1]+.032,brow[2]+.002],[.036,.026,.04])+.55*blob3(pa,[.03,brow[1]+.02,brow[2]-.01],[.02,.02,.03])+1.05*blob3(pa,[0,tip[1]-.002,tip[2]],[.015,.013,.03])+.9*blob3(pa,[0,(tip[1]+L[27][1])/2,tip[2]-.01],[.010,.026,.03])+.8*blob3(pa,[al[0],al[1]+.004,al[2]],[.008,.008,.02])+.6*blob3(pa,[0,chin[1]+.017,chin[2]+.004],[.017,.013,.03])+.55*blob3(pa,[.043,L[29][1]+.002,L[29][2]-.022],[.02,.014,.025])
    print('thickness mm: ear',np.percentile(th[Rg[:,1]],[5,25,50,75,95])*1e3,'nose',np.percentile(th[Rg[:,6]],[2,10,25,50])*1e3); ear_=np.clip(G(ex[...,3],3)*1.6,0,1); thin=np.maximum(G(ss(.013,.004,im[...,4]),2.5)*ear_,G(ss(.0095,.0035,im[...,4])*np.clip(ex[...,4]*1.2,0,1),1.5)*ss(.004,.009,np.abs(x))*ss(tip[1]+.012,tip[1]+.004,y)); thin=np.where(sock>.3,0,thin)
    vis=np.clip(G(im[...,3],1.0),0,1); save('masks',np.stack([lips,np.clip(G(oil,2),0,1),np.clip(thin,0,1),vis],-1))
    # lid rims: distance to the socket border, just outside the eyeball
    dE=np.minimum(*[np.linalg.norm(p-e[:3],axis=-1) for e in EYE])*1e3; near=(np.abs(np.abs(x)-.031)<.019)&(np.abs(y-EYE[0,1])<.012)&(z>.108); so=ex[...,2]
    bd=np.abs(sd(np.where(near|(so>.5),so,0))); rim=np.where(near,ss(1.1,.35,np.abs(bd)),0); rim=np.maximum(rim,np.where(near&(dE<14.75),1,0)*ss(3,.5,bd)); inner=np.array([.0172,EYE[0,1]-.002,.114])
    rim=np.maximum(rim,ss(.0042,.0018,np.linalg.norm(pa-inner,axis=-1))*near)
    lid=np.exp(-((ax-.031)/.021)**2-((y-EYE[0,1]-.001)/np.where(y>EYE[0,1],.0115,.0135))**2)*(z>.075); lid=np.where(so>.5,1,np.clip(lid*1.25,0,1))
    # hair zones: scalp above the hairline curve, beard below cheek line
    th_=np.arctan2(ax,z-.02); hy=np.interp(th_,[0,.35,.75,1.05,1.35,1.75,2.2,3.15],[1.668,1.666,1.655,1.628,1.575,1.555,1.515,1.495]); ear=ex[...,3]; sc=ss(-.006,.007,y-hy)*(1-ear)
    mc=mid(48,54); jawy=np.interp(ax,[0,.02,.045,.065,.08,.12],[L[33][1]-.004,L[33][1]-.006,mc[1]+.004,mc[1]+.022,1.60,1.60]); bot=np.interp(z,[-.02,.02,.06,.11,.15],[1.50,1.49,1.462,1.462,1.462]); side=ss(.0,.012,z-.012)
    be=ss(-.006,.004,jawy-y)*ss(-.012,.006,y-bot)*side*(1-lips)*(1-ear); under=ss(L[57][1]-.0035,L[57][1]-.012,y)+ss(.010,.017,ax)+ss(L[57][1],L[57][1]+.004,y); be*=np.clip(under,.25,1); be=np.where(sock>.2,0,be)
    save('masks2',np.stack([np.clip(G(rim,.6),0,1),G(lid,2),np.clip(G(sc,2),0,1),np.clip(G(be,2),0,1)],-1))
    # per-vertex data
    rim_=np.array(sorted(set(rg[IH].ravel())&set(rg[IB].ravel()))); isv=np.zeros(len(rg),bool); isv[np.unique(IH)]=True; ru={}
    rs=set(rim_.tolist()); [ru.setdefault(rg[i],ruv[i,0]) for i in np.where(isv)[0] if rg[i] in rs]; U=np.array([ru[k] for k in rim_]); o=np.argsort(U); U,RP=U[o],P[rim_][o]
    q=np.linspace(0,1,8,endpoint=False)[:,None,None]; RP2=(RP*(1-q)+np.roll(RP,-1,0)*q).reshape(-1,3); U2=np.append(U[1:],U[0]+.98); Us=(U*(1-q[...,0])+U2*q[...,0]).ravel(); an=(Us-.0104)/.9802*2*np.pi; tr=cKDTree(RP2); k=min(120,len(RP2)); dd,ii=tr.query(P,k=k); w=np.exp(-(dd-dd[:,:1])/(.004+.35*dd[:,:1])); c,s=(w*np.cos(an[ii])).sum(1),(w*np.sin(an[ii])).sum(1); n=np.hypot(c,s)+1e-9
    V=np.zeros((222,512,4)); put=lambda b,ch,a:V[b*74:(b+1)*74].reshape(-1,4).__setitem__((slice(0,NG),ch),a); pv=np.stack([np.abs(P[:,0]),P[:,1],P[:,2]],1); f=lambda c_,r:blob3(pv,c_,r)
    red=.9*f([.045,L[29][1]-.006,.1],[.02,.017,.035])+.95*f([0,tip[1]-.002,tip[2]],[.014,.011,.02])+.7*f([al[0],al[1],al[2]],[.007,.007,.015])+.45*f([0,chin[1]+.015,chin[2]+.004],[.018,.012,.02])+.55*Rg[:,1]+.25*f([0,brow[1]+.004,brow[2]],[.014,.009,.02])+.35*f([0,1.40,.09],[.05,.05,.05])
    il=[v for v in np.where(Rg[:,0])[0]]; lineY=np.interp(np.abs(P[il,0]),[0,abs(L[60][0])],[.5*(L[62][1]+L[66][1]),L[60][1]]); inn=np.zeros(NG); inn[il]=ss(.0032,.0004,np.abs(P[il,1]-lineY)); inn[Rg[:,2]]=1
    for b,ch,a in((0,0,c/n*.5+.5),(0,1,s/n*.5+.5),(0,2,np.clip(dd[:,0]/.2,0,1)),(0,3,Rg[:,2]),(1,0,Rg[:,3]),(1,1,np.clip(red,0,1)),(1,2,inn)): put(b,ch,a)
    V[74:148,:,3]=1; [put(2,c,np.clip((see[:,(c+1)%4]+2)/4,0,1)) for c in range(4)]; save('verts',V)

def micro(S=512):
    """Skin micro relief: a net of fine furrows round plump cells, finer secondary lines, stretched pores where furrows meet."""
    yy,xx=np.mgrid[0:S,0:S]/S; per=lambda a:a-np.round(a)
    def noise(f,s): # periodic smooth noise
        g=rng.normal(size=(S,S)); F=np.fft.fft2(g); k=np.hypot(*np.meshgrid(np.fft.fftfreq(S)*S,np.fft.fftfreq(S)*S)); n=np.real(np.fft.ifft2(F*np.exp(-((k-f)/s)**2))); return n/n.std()
    wx,wy=noise(5,3)*.006+noise(14,6)*.0022,noise(5,3)*.006+noise(14,6)*.0022
    def cells(n,jit,sx=1.,ang=0.):          # worley F1,F2 on a torus with anisotropic metric; sample points on a jittered grid
        gx,gy=np.meshgrid(np.arange(n),np.arange(n)); pts=np.stack([(gx+.5*(gy%2)+.5+rng.uniform(-jit,jit,(n,n)))/n,(gy+.5+rng.uniform(-jit,jit,(n,n)))/n],-1).reshape(-1,2); pts%=1; q=np.stack([(xx+wx)%1,(yy+wy)%1],-1).reshape(-1,2)
        al=np.concatenate([pts+[i,j] for i in(-1,0,1) for j in(-1,0,1)]); M=np.array([[sx,0],[0,1/sx]])@np.array([[np.cos(ang),np.sin(ang)],[-np.sin(ang),np.cos(ang)]]); d,i=cKDTree(al@M.T).query(q@M.T,k=3); return d.reshape(S,S,3)*n,i.reshape(S,S,3)%len(pts),pts
    d,i,_=cells(17,.36,1.12); e=d[...,1]-d[...,0]; v=d[...,2]-d[...,0]; h=1.0*(1-np.exp(-(e/.20)))-.25*np.exp(-(v/.22)**2)        # furrow net
    hv=rng.uniform(.75,1.15,17*17)[i[...,0]]; h*=hv; h+=.10*(1-d[...,0])                                                       # each cell bulges a little differently
    d2,_,_=cells(41,.4,1.25,.6); h+=.30*(1-np.exp(-((d2[...,1]-d2[...,0])/.22)))                                               # secondary lines
    d3,_,_=cells(9,.42); po=np.zeros((S,S))
    for _ in range(54):                                                                                                       # pores: tear shaped pits
        c=rng.uniform(0,1,2); a=rng.normal(1.45,.35); r=rng.uniform(.0085,.0155); X,Y=per(xx+wx*.5-c[0]),per(yy+wy*.5-c[1]); u,w=X*np.cos(a)+Y*np.sin(a),-X*np.sin(a)+Y*np.cos(a); po=np.maximum(po,rng.uniform(.5,1)*np.exp(-((u/(r*1.55))**2+(w/r)**2)**1.3))
    h=h-1.15*po+.05*noise(60,25); f=np.fft.fft2(h); k=np.hypot(*np.meshgrid(np.fft.fftfreq(S),np.fft.fftfreq(S))); h=np.real(np.fft.ifft2(f*np.exp(-(k/.30)**4))); h-=h.mean(); 
    px=15./S; hmm=h*.030; gx=(np.roll(hmm,-1,1)-np.roll(hmm,1,1))/(2*px); gy=-(np.roll(hmm,-1,0)-np.roll(hmm,1,0))/(2*px); s2=gx**2+gy**2; print('micro slope rms',np.sqrt(s2.mean()),'max',np.abs(gx).max()); B=np.clip(.62+h*.30,0,1)
    save('micro',np.stack([np.clip(gx,-1,1)*.5+.5,np.clip(gy,-1,1)*.5+.5,B,np.clip(s2*4,0,1)],-1))

def wrinkles(S=1024):
    im,cov=raster(IH,P[rg].astype(np.float32),S,WIN); im=dilate(im,cov); p=G(im.astype(np.float64),(1.2,1.2,0))*1e3; x,y,z=p[...,0],p[...,1],p[...,2]; L=LM*1e3; ax=np.abs(x); side=np.where(x>0,1,0)
    ux=np.linalg.norm(np.gradient(p,axis=1),axis=-1); vy=np.linalg.norm(np.gradient(p,axis=0),axis=-1); mpp=G(np.clip(.5*(ux+vy),.05,.6),6)           # mm per pixel
    def sm(f,seed): # smooth noise -1..1 at f pixels
        r=np.random.default_rng(seed); n=G(r.normal(size=(S,S)),f); return n/n.std()*.5
    def crease(d,w,dp): return -dp*(np.exp(-np.abs(d)/(w*.45))*.55+np.exp(-(d/w)**2)*.45)+dp*.32*np.exp(-((np.abs(d)-1.9*w)/(1.1*w))**2)                # sharp valley with rolled shoulders
    def curve(pts,q=None):                   # distance in mm (image space scaled) and position 0..1 along a poly-curve through uv-space pixel points
        c=np.array(pts,float); from_=np.linspace(0,1,len(c)); t=np.linspace(0,1,160); 
        from scipy.interpolate import CubicSpline; cc=CubicSpline(from_,c)(t); tr=cKDTree(cc); d,i=tr.query(np.stack([X_.ravel(),Y_.ravel()],1)); d=d.reshape(S,S); i=i.reshape(S,S); tg=np.gradient(cc,axis=0); sg=np.sign((X_-cc[i,0])*tg[i,1]-(Y_-cc[i,1])*tg[i,0]); return d*sg*mpp,t[i]
    Y_,X_=np.mgrid[0:S,0:S].astype(float); tree=cKDTree(p[::2,::2].reshape(-1,3)); 
    def px(q): _,i=tree.query(np.asarray(q)); return np.array([(i%(S//2))*2,(i//(S//2))*2],float)
    skin=ss(0,6,edt(cov)); fore=np.zeros((S,S)); by=.5*(L[19][1]+L[24][1])
    # brow raise: rolling horizontal lines that arch over each brow and break up
    for k,(h0,dp,w,x0,x1) in enumerate([(12,.26,1.6,-34,41),(20,.46,2.0,-47,44),(28,.55,2.2,-44,50),(36.5,.46,2.1,-50,40),(45.5,.26,1.8,-33,37),(16.3,.14,1.1,-40,-12),(24.6,.16,1.1,6,36),(32.4,.14,1.1,-30,-4),(40.6,.13,1.1,2,33)]):
        yk=by+h0+1.6*np.exp(-((ax-27)/17)**2)-.5*np.exp(-(ax/11)**2)-.0040*np.maximum(ax-36,0)**2+2.3*sm(75,10+k)+1.1*sm(26,20+k)+.5*sm(9,30+k); d=y-yk
        am=np.clip(.62+1.25*sm(34,50+k),.0,1.1)*ss(x0-8,x0+9,x)*ss(x1+8,x1-9,x); fore+=crease(d+.3*sm(4,70+k),w*(1+.35*sm(40,80+k)),dp*am)
    N1=np.random.default_rng(5).normal(size=(S,S)); fine=G(N1,(2.3,26)); fine/=fine.std(); mk=ss(6,14,y-by)*ss(62,46,y-by)*ss(56,40,ax); fore+=-.075*np.exp(-(fine/.33)**2)*mk+.02*fine*mk
    # nose scrunch: oblique lines down the side of the nose and across its root
    nose=np.zeros((S,S)); nas=L[27]; 
    for k,(a,b,dp) in enumerate([((3.5,nas[1]+1),(13.5,nas[1]-12),.34),((3.,nas[1]-5),(14,nas[1]-19),.40),((3.5,nas[1]-11),(13,nas[1]-25),.26)]):
        for s in(1,-1):
            zq=lambda q:[s*q[0],q[1],np.interp(q[1],[nas[1]-28,nas[1]+4],[nas[2]+4,nas[2]-3])-q[0]*.55]; m=((a[0]+b[0])/2-1.2,(a[1]+b[1])/2+1.2); d,t=curve([px(zq(a)),px(zq(m)),px(zq(b))]); nose+=crease(d+.2*sm(5,90+k+3*s),1.05,dp*np.clip(np.sin(np.pi*np.clip(t,0,1))**.6,0,1)*ss(2.2,0,np.maximum(np.abs(d)-2,0)))
    d=y-(nas[1]+4.5+.8*sm(30,97)); nose+=crease(d,1.2,.42*ss(13,6,ax)); d=y-(nas[1]-.5+.8*sm(30,98)); nose+=crease(d,1.0,.25*ss(10,4,ax))
    split=ss(nas[1]+7,nas[1]+9.5,y); R=fore*split+nose*(1-split)
    # frown: two uneven vertical lines, a shallow middle one, bulging skin between
    F_=np.zeros((S,S))
    for k,(cx,top,bot,dp,w,ln,cv) in enumerate(((8.6,17,-10,.60,2.1,.10,-.006),(-9.6,14,-11,.54,1.95,-.12,.005),(1.0,10,-5,.12,1.6,.0,.002),(14.5,11,-3,.13,1.4,.22,-.004),(-15.2,10,-3,.12,1.4,-.20,.004))):
        yr=y-by; d=x-(cx+ln*yr+cv*yr*yr+1.3*sm(24,110+k)+.4*sm(8,116+k)); am=ss(top,top-15,yr)*ss(bot,bot+9,yr)*np.clip(.85+.6*sm(16,120+k),.2,1.1); F_+=crease(d,w*np.clip(1-.02*yr,.6,1.3),dp*am)
    F_+=.10*np.exp(-(x/6.)**2)*ss(16,4,y-by)*ss(-12,-2,y-by); d=y-(nas[1]+5.5); F_+=crease(d,1.3,.3*ss(12,5,ax))
    # squint: fan of crow's feet plus lines under the eye
    C=np.zeros((S,S))
    for e,(o,i) in enumerate(((45,42),(36,39))):
        oc=px(L[o]); ic=px(L[i]); dr=oc-ic; dr/=np.linalg.norm(dr); s=np.sign(dr[0]); lo=1/float(mpp[int(oc[1]),int(oc[0])])
        for k,(a,l,dp,st) in enumerate(((-44,15,.18,6),(-24,22,.30,5.5),(-6,27,.38,5),(12,26,.36,5),(30,21,.28,5.5),(47,15,.17,7))):
            an=np.radians(a+rng.uniform(-3,3)); D=np.array([s*np.cos(an),np.sin(an)]); n=np.array([-D[1],D[0]]); bend=rng.uniform(-.8,1.6)*(1 if a>0 else -1); pts=[oc+lo*(D*r+n*s*bend*((r-st)/l)**2) for r in(st,st+l*.33,st+l*.66,st+l)]; d,t=curve(pts); en=(t>0)&(t<1); f=np.clip(np.minimum(t/.18,(1-t)/.45),0,1); f=np.where(np.abs(d)>7,0,f*f*(3-2*f)); C+=crease(d+.18*sm(4,120+k+e*9),1.0,dp*f)
        c0=EYE[e,:3]*1e3; low=px(c0+[0,-9.5,12])
        for k,(dy,dp) in enumerate(((1.0,.20),(4.2,.22),(8.2,.15))):
            a_,b_,m_=ic+(oc-ic)*.12,ic+(oc-ic)*1.02,.5*(ic+oc); q=[a_+[0,lo*(4+dy)],m_+[0,lo*(6.6+dy*1.12)],b_+[0,lo*(2.4+dy*.9)]]; d,t=curve(q); f=np.clip(np.minimum(t/.25,(1-t)/.25),0,1); f=np.where(np.abs(d)>6,0,f*f*(3-2*f)); C+=crease(d+.2*sm(5,150+k),.95,dp*f*np.clip(.8+.5*sm(25,160+k),.2,1.2))
    # smile: fold from the nose wing round the mouth corner, a second cheek line, small lines beside the lips
    M_=np.zeros((S,S))
    for s,(w_,c_) in((1,(35,54)),(-1,(31,48))):
        a,c=L[w_],L[c_]; an=[[a[0]+s*2.6,a[1]+7.5,a[2]-2],[a[0]+s*9.5,a[1]-2,a[2]-4],[c[0]+s*8.5,c[1]+9,c[2]-1],[c[0]+s*11.5,c[1]-2,c[2]-4],[c[0]+s*9,c[1]-13,c[2]-7]]; d,t=curve([px(q) for q in an]); f=np.clip(np.minimum(t/.16,(1-t)/.42),0,1); f=np.where(np.abs(d)>9,0,f*f*(3-2*f)); M_+=crease(d,1.9,.62*f)
        an=[[c[0]+s*17,c[1]+15,c[2]-8],[c[0]+s*20,c[1]+4,c[2]-12],[c[0]+s*18.5,c[1]-8,c[2]-15]]; d,t=curve([px(q) for q in an]); f=np.clip(np.minimum(t/.35,(1-t)/.35),0,1); f=np.where(np.abs(d)>7,0,f*f*(3-2*f)); M_+=crease(d+.3*sm(9,171),1.5,.26*f)
        an=[[c[0]+s*3.6,c[1]+4,c[2]],[c[0]+s*4.8,c[1]-.5,c[2]-1],[c[0]+s*3.8,c[1]-5.5,c[2]-1.5]]; d,t=curve([px(q) for q in an]); f=np.clip(np.minimum(t/.35,(1-t)/.35),0,1); f=np.where(np.abs(d)>4,0,f*f*(3-2*f)); M_+=crease(d,.95,.24*f)
    fin=G(np.random.default_rng(9).normal(size=(S,S)),(11,1.7)); fin/=fin.std(); ck=np.exp(-((ax-50)/11)**2-((y-(L[29][1]-6))/16)**2); M_+=-.05*np.exp(-(fin/.35)**2)*ck; C+=-.055*np.exp(-(fin/.35)**2)*np.exp(-((ax-52)/9)**2-((y-L[29][1]-3)/9)**2)
    skin=skin*ss(-20,25,z); out=np.stack([G(c,.55)*skin for c in(R,F_,C,M_)],-1); print('range mm',[(round(float(c.min()),2),round(float(c.max()),2)) for c in np.moveaxis(out,-1,0)]); out=out/1.2+.5; out+=np.random.default_rng(3).uniform(-.5,.5,out.shape)/255*np.where(np.abs(out-.5)>.004,1,0)
    save('wrinkles',out)

def body(S=2048):
    """Hands get knuckle folds, tendons and nails, joints get warmth; everything is placed from the skinning weights, so it needs the GNM body model."""
    from gnmio import body as GB, M as MD
    T=tri_all(); N=vnormals(P,T); ao=rays(P,T,N,128); B=GB(); order=np.load(f'{MD}/gnm/bake_aux.npz')['order']; JN=[str(j) for j in B['joint_names']]; cj=B['deformation_rig/control_joint_indices']; W=np.zeros((NG,64)); [np.add.at(W,(slice(None),cj[d]),B['deformation_rig/skinning_weights'][d][order]) for d in range(len(cj))]
    im,cov=raster(IB,np.concatenate([P,N,ao[:,None]],1)[rg].astype(np.float32),S); im=dilate(im,cov); p=im[...,:3].astype(np.float64); n=im[...,3:6].astype(np.float64); H=np.zeros((S,S)); nail=np.zeros((S,S)); warm=np.zeros((S,S)); pale=np.zeros((S,S))
    joint=lambda a,b:(lambda w:(P*w[:,None]).sum(0)/w.sum())(W[:,JN.index(a)]*W[:,JN.index(b)]+1e-12); u=lambda v:v/np.linalg.norm(v); nz=G(rng.normal(size=(S,S)),5); nz/=nz.std(); nf=G(rng.normal(size=(S,S)),1.3); nf/=nf.std()
    for sd in('left','right'):
        h=p[...,0]*(1 if sd=='left' else -1)>.2; hand=h&(p[...,1]<1.0)&(p[...,1]>.55); ys,xs=np.where(hand); q=p[ys,xs]; qn=n[ys,xs]; dH=np.zeros(len(q)); dN=np.zeros(len(q)); dW=np.zeros(len(q)); dP=np.zeros(len(q)); kn=[]
        # back of the hand = normal of the palm plane (wrist, index and little-finger knuckles), pointing away from the thigh
        mc=lambda f:joint(f'{sd}_hand',f'{sd}_hand_{f}_1'); wr=joint(f'{sd}_hand',f'{sd}_elbow'); acr0=u(mc('index')-mc('pinky')); dors=u(np.cross(acr0,mc('middle')-wr))*(1 if sd=='left' else -1)
        for f in('index','middle','ring','pinky','thumb'):
            nm_=[f'{sd}_hand']+[f'{sd}_hand_{f}_{k}' for k in(1,2,3)]; J=[joint(nm_[k],nm_[k+1]) for k in range(3)]; last=P[W[:,JN.index(nm_[3])]>.5];  # base, middle and end joint; bone 4 is only a marker at the tip
            d=u(J[2]-J[1]); tip=last[np.argmax((last-J[2])@d)]; sg=np.min([np.linalg.norm(q-a-np.clip((q-a)@(b-a)/((b-a)@(b-a)),0,1)[:,None]*(b-a),axis=1) for a,b in((J[0]+.3*(J[1]-J[0]),J[1]),(J[1],J[2]),(J[2],tip))],0); onf=ss(.016,.012,sg)
            dl=u(tip-J[2]); do=dors if f!='thumb' else .55*dors+.8*acr0; do=u(do-dl*(do@dl))
            dP=np.where(onf>0,np.maximum(dP*(1-onf),ss(.0,.55,-(qn@do))*onf),dP); kn.append(J[0]); dW=np.maximum(dW,.8*np.exp(-(np.linalg.norm(q-(J[0]+do*.008),axis=1)/.009)**2))
            for k,(c,r) in enumerate(((J[1],.0085),(J[2],.0075))):
                ax=u(J[2]-J[1]) if k==0 else dl; r3=q-c; t=r3@ax*1e3; rad=np.linalg.norm(r3-np.outer(r3@ax,ax),axis=1); m=(rad<.0125)&(np.abs(t)<11); dor=ss(-.1,.5,qn@do)*m; pal=ss(.1,.6,-(qn@do))*m; wob=.35*nz[ys,xs]
                for o_,a_ in((-3.6,.6),(-2.1,.9),(-.7,1.),(.8,1.),(2.2,.85),(3.8,.5)): dH+=-.13*a_*np.exp(-((t-o_+wob)/.42)**2)*dor
                dH+=.16*np.exp(-(t/4.5)**2)*dor; dW=np.maximum(dW,.75*np.exp(-(t/5)**2)*dor)
                for o_ in(-.9,1.1): dH+=-.22*np.exp(-((t-o_+.5*wob)/.55)**2)*pal
            if f!='thumb': ax=u(J[1]-J[0]); r3=q-(J[0]+.55*(J[1]-J[0])); dH+=-.24*np.exp(-((r3@ax*1e3+.6*nz[ys,xs])/.6)**2)*ss(.0,.5,-(qn@do))*(np.linalg.norm(r3,axis=1)<.0135)
            wd=u(np.cross(dl,do)); hw=.0057 if f!='thumb' else .0073; hw*=.85 if f=='pinky' else 1; ln=.0125 if f!='thumb' else .0145; c=tip-dl*(ln*.5+.0024); r3=q-c; a_=(r3@dl)/(ln*.5); b_=(r3@wd)/hw; on=(qn@do>.05)&(np.linalg.norm(r3,axis=1)<.016); rr=(np.abs(a_)**2.8+np.abs(b_)**2.8)**(1/2.8); nm=ss(1.03,.93,rr)*on; dN=np.maximum(dN,nm); dH=np.where(on,dH*(1-nm)+.30*nm*(1-.35*b_**2)-.22*np.exp(-((rr-1.07)/.07)**2)*(1+.4*(a_<0)),dH); dW=np.maximum(dW,.35*ss(.02,.004,np.linalg.norm(q-tip,axis=1))); print(sd,f,'phalanges mm',[round(float(np.linalg.norm(a-b)*1e3)) for a,b in((J[0],J[1]),(J[1],J[2]),(J[2],tip))],'back',do.round(2),'tip off the palm plane mm %.0f'%((tip-J[0])@dors*1e3),'nail px',int((nm>.5).sum()))
        fw=u(kn[1]-wr); acr=u(np.cross(fw,dors)); r3=q-wr; along=r3@fw; back=ss(.1,.6,qn@dors); palm=ss(.2,.7,-(qn@dors)); L_=np.linalg.norm(kn[1]-wr)
        td=np.zeros(len(q))
        for k in range(4): s_=(q-wr)@fw/((kn[k]-wr)@fw); off=(r3@acr)-s_*((kn[k]-wr)@acr); td=np.maximum(td,.36*np.exp(-(off/.0023)**2)*back*ss(.15,.6,s_)*ss(1.05,.8,s_))
        dH+=td
        for a0,sl,cv in((.66,.32,.4),(.86,-.10,-.35)): x_=(r3@acr)/.04; dH+=-.24*np.clip(.8+.5*nz[ys,xs],.3,1.1)*np.exp(-(((along/L_)-a0-sl*x_*.35-cv*x_**2*.25+.006*nz[ys,xs])/.0085)**2)*palm*ss(1.1,.75,np.abs(x_))
        dW=np.maximum(dW,.45*palm*(along>.01)); dP=np.maximum(dP,ss(.0,.5,-(qn@dors))*ss(-.014,.020,along)*ss(1.4,1.1,along/L_)); wrd=(r3@fw)*1e3; pr=np.linalg.norm(r3-np.outer(r3@fw,fw),axis=1)<.045
        for o_ in(-4,-.5,3.): dH+=-.16*np.exp(-((wrd-o_+.8*nz[ys,xs])/.6)**2)*ss(0,.5,-(qn@dors))*pr
        print(sd,'palm length mm %.0f'%(L_*1e3)); H[ys,xs]=dH; nail[ys,xs]=dN; warm[ys,xs]=dW; pale[ys,xs]=dP
        el=(P*W[:,[JN.index(f'{sd}_elbow')]]*W[:,[JN.index(f'{sd}_arm')]]).sum(0)/(W[:,JN.index(f'{sd}_elbow')]*W[:,JN.index(f'{sd}_arm')]).sum(); r=np.linalg.norm(p-(el+[0,0,-.03]),axis=-1); warm=np.maximum(warm,.5*np.exp(-(r/.025)**2)); H+=-.10*np.exp(-((p[...,1]-el[1]+.004*np.sin(p[...,0]*400))%.0045-.002)**2/.0006**2)*np.exp(-(r/.022)**2)
        kn_=(P*W[:,[JN.index(f'{sd}_knee')]]*W[:,[JN.index(f'{sd}_leg')]]).sum(0)/(W[:,JN.index(f'{sd}_knee')]*W[:,JN.index(f'{sd}_leg')]).sum(); warm=np.maximum(warm,.4*np.exp(-(np.linalg.norm(p-(kn_+[0,0,.05]),axis=-1)/.04)**2))
    warm=np.maximum(warm,.4*ss(.03,.0,p[...,1])); H+=.05*nz*.4; out=np.stack([G(H,.7)/2+.5,G(nail,.6)*.55+.45*np.maximum(G(nail,.6),G(np.maximum(pale,ss(.03,.012,p[...,1])*ss(.1,-.4,n[...,1])),2.5)),G(warm,3),im[...,6]],-1); print('relief mm',H.min(),H.max()); save('body',dilate(out,cov))
def zones():
    n=meta['nHead']; rd=lambda f:cv2.cvtColor(cv2.imread(OUT+f+'.png',-1),cv2.COLOR_BGRA2RGBA).astype(np.float64)/255; m1,m2,V=rd('masks'),rd('masks2'),rd('verts'); vt=lambda b:V[b*74:(b+1)*74].reshape(-1,4)[:n]
    q=np.zeros((NG,2)); u=np.unique(IH); q[rg[u][::-1]]=ruv[u][::-1]; q=q[:n]; at=lambda im,c:map_coordinates(im[...,c],[(1-q[:,1])*im.shape[0]-.5,q[:,0]*im.shape[1]-.5],order=1,mode='nearest'); p=P[:n].copy(); p[:,0]=np.abs(p[:,0]); vis=at(m1,3)
    L=[.5*(LM[22+i]*[1,1,1]+LM[21-i]*[-1,1,1]) for i in range(5)]; L=[L[0]-[.005,0,0],*L,L[-1]+[.006,-.003,-.005]]; d=np.full(n,9.)
    for a,b in zip(L[:-1],L[1:]): ab=b-a; t=np.clip((p-a)@ab/(ab@ab),0,1)[:,None]; r=p-a-t*ab; d=np.minimum(d,np.sqrt((r*r).sum(1)))
    o=np.stack([at(m1,0)*Rg[:n,0],vis,at(m1,1),at(m2,1),at(m2,3),at(m2,2),vt(1)[:,1],ss(.017,.007,d),ss(.60,.42,vis)*Rg[:n,6],vt(0)[:,2]],1); (np.clip(o,0,1)*255+.5).astype(np.uint8).tofile(OUT+'bake.bin'); print('bake.bin',o.shape,o.mean(0).round(3))
if __name__=='__main__':
    for f in sys.argv[1:] or ['masks','micro','wrinkles','body','zones']: globals()[f]()
