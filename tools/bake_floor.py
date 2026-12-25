"""Floors of the places, seen straight from above, for whole-body views: assets/env/<id>_floor.webp (log-encoded like the backdrop, alpha = really floor there).
Things that stand on the floor are painted out with floor from elsewhere in the same picture. Needs the 8k panoramas: https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/8k/<file>_8k.hdr in $HE_MODELS/hdri8k/<file>.hdr
usage: bake_floor.py [id ...]"""
import os, sys, json, cv2, numpy as np
from scipy import ndimage as ndi
from gnmio import M, pano
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets','env')
AA,MM,N,EXT=16.,64.,1024,2.6                                        # encoding as in bake_env.py; picture size; half its width in camera heights
# outline of the free floor in camera heights (HEIGHT in bake_env.py): x to the right, z towards the viewer, behind the person is negative
FREE=dict(
 office=[(-2.05,-.5),(-1.95,-.85),(-1.3,-1.02),(-1.25,-1.42),(-.45,-1.42),(-.1,-1.33),(.15,-1.26),(.5,-1.38),(1.05,-1.3),(1.2,-1.24),(1.9,-1.1),(2.2,-1.),(2.2,-.55),(1.75,-.42),(1.55,-.22),(1.55,.3),(1.45,.5),(1.3,.93),(.04,.93),(0,.78),(-.3,.6),(-.72,.48),(-1.05,.62),(-1.7,.62),(-2.1,.6),(-2.1,.4),(-1.72,.18),(-1.72,-.4)],
 softbox=[(-2.6,-2.6),(2.3,-2.6),(1.66,-1.4),(1.8,-.6),(2.2,1.),(2.2,1.1),(1.1,1.6),(.1,1.8),(-.1,1.8),(-1.,1.2),(-1.9,1.5),(-2.6,1.8)],
 loft=[(-.4,-1.2),(1.6,-.22),(1.6,0),(1.15,.05),(1.05,.45),(1.,.65),(.42,1.75),(.1,1.8),(-.1,1.33),(-.75,1.57),(-1.,1.65),(-1.3,1.55),(-1.45,.9),(-1.45,.3),(-1.3,.07),(-1.05,-.12),(-.58,-.9)],
 manor=[(-.62,-1.2),(1.,-1.15),(.92,-1.),(1.3,-.4),(1.35,-.2),(1.05,.25),(1.35,.6),(1.5,1.28),(-1.3,1.28),(-1.35,.65),(-1.68,.62),(-1.65,.13),(-.7,.13),(-.6,-.3),(-.62,-.8)],
 lodge=[(-.97,-.02),(-1.02,-.42),(-1.65,-.48),(-1.8,-1.3),(-1.2,-1.45),(-.95,-1.5),(-.6,-1.),(-.25,-.52),(.2,-.45),(.33,-.18),(.6,-.25),(1.9,-.28),(1.75,.02),(1.8,.18),(.18,.6),(-.18,.52)],
 neon=[(-.5,-1.8),(1.05,-1.3),(.92,-1.02),(1.6,-.52),(1.8,-.48),(1.05,1.9),(.9,2.2),(.25,2.),(.12,1.28),(-.38,1.28),(-.5,1.8),(-1.5,1.3),(-1.45,.75),(-1.95,.5),(-1.5,.25),(-1.9,0),(-1.65,-.5),(-1.55,-.8),(-1.35,-1.02),(-1.35,-1.35),(-.5,-1.52)],
 harbor=[(-2.6,-2.6),(2.6,-2.6),(2.6,2.6),(-.55,2.6),(-.52,1.6),(-.75,1.45),(-1.05,1.6),(-1.55,2.6),(-2.6,2.6)])
def fill(D,filled,known):
    """Fills detail D (h,w,3) where filled is 0 with whole shifted copies of the floor marked in known, the best match along the border first."""
    n=D.shape[0]; src=D.copy(); D=D.copy(); K=filled.copy(); lim=int(n*.7); B=lambda a,s:np.stack([ndi.gaussian_filter(a[...,c],s) for c in range(3)],-1); G2,G1=B(src,2.),B(src,.8); r=np.random.default_rng(1); t=0
    def score(dy,dx,g,G,ys,xs,yu,xu):
        y,x=yu-dy,xu-dx; ok=(y>=0)&(y<n)&(x>=0)&(x<n); cov=(known[np.clip(y,0,n-1),np.clip(x,0,n-1)]*ok>.5).mean()
        if cov<.05: return 1e9
        y,x=ys-dy,xs-dx; ok=(y>=0)&(y<n)&(x>=0)&(x<n); y,x=np.clip(y,0,n-1),np.clip(x,0,n-1); w=(known[y,x]>.5)&ok; c=w.sum(); return 1e9 if c<120 else (((g[ys,xs]-G[y,x])**2).sum(-1)*w).sum()/c/(cov+.15)
    while (K<.5).mean()>.001 and t<24:
        t+=1; un=K<.5; band=(ndi.distance_transform_edt(K>.5)<12)&(K>.5); pick=lambda m,k:(lambda q:(q//n,q%n))(r.permutation(np.flatnonzero(m))[:k]); A=(*pick(band,1500),*pick(un,1000)); g2=B(D,2.); L=[]
        for dy in range(-lim,lim+1,4):
            for dx in range(-lim,lim+1,4):
                if abs(dy)+abs(dx)>14: L.append((score(dy,dx,g2,G2,*A),dy,dx))
        L.sort(); g1=B(D,.8); A=(*pick(band,5000),*pick(un,2000)); q,dy,dx=min((score(dy+i,dx+j,g1,G1,*A),dy+i,dx+j) for _,dy,dx in L[:8] for i in range(-3,4) for j in range(-3,4))
        if q>1e8: break
        S=ndi.shift(src,(dy,dx,0),order=0,mode='constant'); sm=ndi.shift(known,(dy,dx),order=0,mode='constant')>.5; new=sm&un; near=ndi.distance_transform_edt(~new); w=np.where(new,1.,np.where(sm,np.clip(1-near/8,0,1),0))[...,None]; D=D*(1-w)+S*w; K=np.where(new,1,K)
    print('   copies',t,'left',round(float((K<.5).mean()),4),flush=True); return D
def bake(id_,behind,gain,f):
    a=cv2.imread(f'{M}/hdri8k/{f}.hdr',cv2.IMREAD_UNCHANGED)[:,:,::-1]; h,w,_=a.shape; r0=int(h*.55); a=np.minimum(a[r0:],6e4)*gain; e=np.log2(1+np.clip(a,0,MM)*AA)/np.log2(1+MM*AA)   # filter in the encoded domain: small lamps in polished floors stay small
    n=N*2; q=((np.arange(n)+.5)/n*2-1)*EXT; X,Z=np.meshgrid(q,q); u=(behind+np.arctan2(X,-Z)/(2*np.pi))%1; v=np.arccos(-1/np.sqrt(X*X+Z*Z+1))/np.pi
    e=np.concatenate([e[:,-8:],e,e[:,:8]],1).astype(np.float32); e=np.pad(e,((0,2),(0,0),(0,0)),'edge'); p=cv2.remap(e,(u*w-.5+8).astype(np.float32),(v*h-.5-r0).astype(np.float32),cv2.INTER_CUBIC); p=cv2.resize(np.clip(p,0,1),(N,N),interpolation=cv2.INTER_AREA)
    k=np.ones((N,N),np.uint8)
    if id_ in FREE: k[:]=0; cv2.fillPoly(k,[np.round((np.array(FREE[id_])/EXT+1)/2*N).astype(np.int32)],1); k=ndi.binary_erosion(k,iterations=8,border_value=1).astype(np.uint8)
    al=np.clip(ndi.distance_transform_edt(np.pad(k,1))[1:-1,1:-1]/(N*.03),0,1); al=al*al*(3-2*al)
    if k.min()==0:
        l=p.mean(-1); m=k.astype(np.float32); b=ndi.gaussian_filter(l*m,N*.1)/np.maximum(ndi.gaussian_filter(m,N*.1),1e-4)
        for _ in range(3): u=((l-b)<.09)&(k>0); b=ndi.gaussian_filter(l*u,N*.1)/np.maximum(ndi.gaussian_filter(u.astype(np.float32),N*.1),1e-4)
        m=(k*~ndi.binary_dilation(ndi.binary_opening((l-b>.09)&(k>0),iterations=2),iterations=10)).astype(np.float32); low=lambda s:(np.stack([ndi.gaussian_filter(p[...,c]*m,s) for c in range(3)],-1),ndi.gaussian_filter(m,s)[...,None]); L=None
        for s in (N*.25,N*.12,N*.05,N*.02): A,B=low(s); t=np.clip(B/.25,0,1); L=A/np.maximum(B,1e-6) if L is None else L*(1-t)+A/np.maximum(B,1e-6)*t       # soft light and colour: known part spreads outwards
        d=(p-L)*k[...,None]; q=lambda a:cv2.resize(a,(N//2,N//2),interpolation=cv2.INTER_NEAREST).astype(np.float32); d2=fill(cv2.resize(d,(N//2,N//2),interpolation=cv2.INTER_AREA),q(k),q(m)); 
        d=np.where(k[...,None]>.5,d,cv2.resize(d2,(N,N),interpolation=cv2.INTER_CUBIC)); p=np.clip(L+d,0,1)
    o=np.concatenate([p,al[...,None]],-1); return (o*255+.5).astype(np.uint8)

if __name__=='__main__':
    import re; LIST=[(m[0],m[1],float(m[2])) for m in re.findall(r"\('(\w+)','(\w+)','[^']+',([\d.]+)",open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'bake_env.py')).read())]; from PIL import Image
    for id_,f,ub in LIST:
        if sys.argv[1:] and id_ not in sys.argv[1:]: continue
        a=np.nan_to_num(pano(f),posinf=6e4); s=a.reshape(256,4,512,4,3).mean((1,3)); dw=np.cos(np.pi/2-(np.arange(256)+.5)/256*np.pi)[:,None]*(np.pi/256)*(2*np.pi/512); l=s@np.array([.2126,.7152,.0722]); g=.55/(.5*((np.minimum(l,np.percentile(l,99.5)*4)*dw).sum()+(l*dw).sum())/(4*np.pi))   # same exposure as bake_env.py
        im=bake(id_,ub,g,f); o=f'{OUT}/{id_}_floor'; Image.fromarray(im).save(o+'.tmp','WEBP',quality=90,method=6,exact=True,alpha_quality=80); os.replace(o+'.tmp',o+'.webp'); print(id_,'gain %.3f'%g,os.path.getsize(o+'.webp')//1000,'KB',flush=True)
