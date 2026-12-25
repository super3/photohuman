"""Poly Haven HDRIs (CC0) -> assets/env/<id>.bin (512x256 RGBE for lighting), <id>.jpg (2048x1024 log-encoded backdrop), index.json."""
import os, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
from gnmio import pano
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets','env')
# id, file, label, u of the image column that should sit behind the subject, exposure trim
LIST=[('office','poly_haven_studio','Office by the window',.115,1.),('softbox','studio_small_08','Softbox studio',.30,1.),('loft','brown_photostudio_02','White loft',.60,1.),('manor','photo_studio_loft_hall','Green room',.45,1.),
 ('lodge','cayley_interior','Lodge at dusk',.10,1.),('neon','neon_photostudio','Neon studio',.47,1.),('harbor','venice_sunset','Harbour sunset',.72,1.),('plain','kloppenheim_06','Open sky',.30,1.),('forest','hochsal_forest','Overcast woods',.45,1.),('city','shanghai_bund','City at night',.62,1.)]
# whole-body views: metres from the person to the upright backdrop, height of the panorama's camera (judged from doors, chairs and counters), exposure correction where the light from the front is much brighter than the room
WALLS=dict(office=1.7,softbox=2.9,loft=1.9,manor=1.9,lodge=1.1,neon=2.,harbor=12,plain=8,forest=10,city=10)
HEIGHT=dict(office=1.15,softbox=1.5,loft=1.6,manor=1.5,lodge=1.12,neon=1.5,harbor=1.65,plain=1.6,forest=1.6,city=1.85)
LEVEL=dict(lodge=.72)
AA=16.; MM=64.
def dirs(h,w):
    v=(np.arange(h)+.5)/h; u=(np.arange(w)+.5)/w; lat=np.pi/2-v*np.pi; ph=(u-.5)*2*np.pi; c=np.cos(lat)[:,None]
    return np.stack([np.sin(ph)[None]*c,np.repeat(np.sin(lat)[:,None],w,1),-np.cos(ph)[None]*c],-1), np.repeat((np.cos(lat)*(np.pi/h)*(2*np.pi/w))[:,None],w,1)
def sh9(d): x,y,z=d[...,0],d[...,1],d[...,2]; return np.stack([.282095*np.ones_like(x),.488603*y,.488603*z,.488603*x,1.092548*x*y,1.092548*y*z,.315392*(3*z*z-1),1.092548*x*z,.546274*(x*x-y*y)],-1)
A_=np.array([np.pi]+[2*np.pi/3]*3+[np.pi/4]*5)
index=[]
for id_,f,label,ub,trim in LIST:
    a=pano(f); a=np.nan_to_num(a,posinf=6e4); H,W,_=a.shape
    s=a.reshape(256,4,512,4,3).mean((1,3)); D,dw=dirs(256,512)
    lum=s@np.array([.2126,.7152,.0722]); mean=(np.minimum(lum,np.percentile(lum,99.5)*4)*dw).sum()/(4*np.pi); full=(lum*dw).sum()/(4*np.pi); g=trim*.55/(.5*(mean+full)); s=s*g; a=a*g; lum=lum*g
    # pull out up to three compact light sources
    res=s.copy(); cand=[]
    for k in range(12):
        L=res@np.array([.2126,.7152,.0722]); pad=np.concatenate([L[:,-40:],L,L[:,:40]],1); B=ndi.gaussian_filter(pad,5)[:,40:-40]
        B2=B.copy(); B2[D[...,1]<-.25]=0; i=np.unravel_index(B2.argmax(),B2.shape); pk=B2[i]; amb=np.median(L)
        if pk<amb*4: break
        c=D[i]; ang=np.arccos(np.clip(D@c,-1,1)); m=(ang<np.radians(26))&(B>max(pk*.28,amb*2))
        lab,_n=ndi.label(m); m=lab==lab[i]
        ex=np.maximum(res-amb*1.2,0)*m[...,None]; E=(ex*dw[...,None]).sum((0,1)); El=E@np.array([.2126,.7152,.0722])
        w=(ex@np.array([.2126,.7152,.0722]))*dw; dr=(D*w[...,None]).sum((0,1)); dr/=np.linalg.norm(dr); rad=float(np.sqrt((w*np.arccos(np.clip(D@dr,-1,1))**2).sum()/w.sum()))
        cand.append((dict(dir=dr.round(4).tolist(),irr=E.round(4).tolist(),rad=round(max(rad*1.2,.01),4)),ex)); res=res-ex
    cand.sort(key=lambda l:-l[0]['irr'][1]); lights=[]
    for l,ex in cand:
        if len(lights)<3 and l['irr'][1]>.2: lights.append(l)
        else: res=res+ex
    Y=sh9(D)
    shr=np.einsum('hwc,hwk,hw->kc',res,Y,dw)*A_[:,None]/np.pi; shf=np.einsum('hwc,hwk,hw->kc',s,Y,dw)*A_[:,None]/np.pi
    m=np.maximum(s.max(-1),1e-9); e=np.ceil(np.log2(m)); q=np.zeros((256,512,4),np.uint8); q[...,:3]=np.clip(np.floor(s/np.exp2(e)[...,None]*256),0,255); q[...,3]=np.clip(e+128,0,255); q[m<1e-6]=0
    open(f'{OUT}/{id_}.bin','wb').write(q.tobytes())
    enc=np.log2(1+np.clip(a,0,MM)*AA)/np.log2(1+MM*AA); Image.fromarray((enc*255+.5).astype(np.uint8)).save(f'{OUT}/{id_}.jpg',quality=86,subsampling=0,optimize=True)
    index.append(dict(id=id_,label=label,source=f'https://polyhaven.com/a/{f}',behind=ub,lights=lights,sh=shr.round(5).tolist(),shFull=shf.round(5).tolist(),walls=WALLS.get(id_,7),height=HEIGHT[id_],**({'level':LEVEL[id_]} if id_ in LEVEL else {})))   # the floors come from bake_floor.py
    print(id_,'gain %.3f'%g,'lights',[(l['dir'],round(l['irr'][1],2),l['rad']) for l in lights],'amb',shr[0].round(2),os.path.getsize(f'{OUT}/{id_}.jpg')//1000,'KB')
json.dump(dict(enc=[AA,MM],size=[512,256],envs=index),open(f'{OUT}/index.json','w'))
