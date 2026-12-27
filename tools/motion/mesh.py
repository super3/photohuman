"""A solved movement on the app's own skin: does the pose fit, do the feet stand on the floor? Plain shaded pictures side by side, needs numba and opencv.
usage: mesh.py x.json out.png pictures yaw [from to] [close=1: feet only] [travel=1: the floor lines pass as she walks] [across=6]
yaw: 0 from the front, 90 from her left side"""
import sys, numpy as np, numba as nb, cv2
from app import *
@nb.njit(cache=True)
def zb(S,C,w,h,img,z):
    for t in range(len(S)):
        x0,y0,z0=S[t,0];x1,y1,z1=S[t,1];x2,y2,z2=S[t,2]; d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(d)<1e-12: continue
        for y in range(max(0,int(min(y0,y1,y2))),min(h-1,int(max(y0,y1,y2))+1)+1):
            for x in range(max(0,int(min(x0,x1,x2))),min(w-1,int(max(x0,x1,x2))+1)+1):
                u=((x-x0)*(y2-y0)-(x2-x0)*(y-y0))/d;v=((x1-x0)*(y-y0)-(x-x0)*(y1-y0))/d
                if u<0 or v<0 or u+v>1: continue
                q=z0+u*(z1-z0)+v*(z2-z0)
                if q<z[y,x]:
                    z[y,x]=q
                    for k in range(3): img[y,x,k]=C[t,0,k]*(1-u-v)+C[t,1,k]*u+C[t,2,k]*v
def normals(P,F):
    n=np.zeros_like(P); f=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]); [np.add.at(n,F[:,k],f) for k in range(3)]; return n/(np.linalg.norm(n,axis=1,keepdims=True)+1e-12)
def draw(objs,yaw,pitch,c,size,w,h):
    a,b=np.radians(yaw),np.radians(pitch); d=np.array([np.sin(a)*np.cos(b),np.sin(b),np.cos(a)*np.cos(b)]); x=np.array([np.cos(a),0,-np.sin(a)]); y=np.cross(d,x); s=2*h/size; img=np.full((2*h,2*w,3),.93,np.float32); z=np.full((2*h,2*w),1e9); k=-.6*x+.8*y+.75*d; k/=np.linalg.norm(k); k2=x*.9+.1*y+.1*d
    for P,F,col in objs:
        n=normals(P,F); q=P-np.array(c); S=np.stack([q@x*s+w,-(q@y)*s+h,-(q@d)],1); sh=.18+.72*np.clip(n@k,0,1)+.22*np.clip(n@k2,0,1)+.1*np.clip(n@d,0,1); zb(S[F],(np.array(col)*sh[:,None])[F].astype(np.float32),2*w,2*h,img,z)
    return cv2.resize((np.clip(img,0,1)**(1/1.8)*255).astype(np.uint8)[:,:,::-1],(w,h),interpolation=cv2.INTER_AREA)
def floor(z0,x0,z1,half=.55):
    """floor with lines every quarter of a metre that belong to the world: feet that stand move with them"""
    q=[]; box=lambda a,b,c,d,y:(np.array([[a,y,c],[b,y,c],[b,y,d],[a,y,d]]),np.array([[0,2,1],[0,3,2]])); q.append((*box(x0-half,x0+half,z0,z1,-.002),(.60,.62,.64)))
    for k in range(int(np.ceil(z0*4)),int(np.floor(z1*4))+1): q.append((*box(x0-half,x0+half,k/4-.003,k/4+.003,-.0012),(.36,.38,.40)))
    for k in range(int(np.ceil((x0-half)*4)),int(np.floor((x0+half)*4))+1): q.append((*box(k/4-.003,k/4+.003,z0,z1,-.0012),(.36,.38,.40)))
    return q
def strip(J,frames,yaw,close=False,across=6,w=330,h=520,pitch=6,label=True):
    P,JT=shape(J['person']['sliders']); out=[]
    if close: w,h=360,300
    for f in frames:
        p,r=pose(J,f); T=mats(p,JT,r); S=skin(P,SKI,SKW,T); o=[(S,FACES,(.80,.58,.46))]+floor(r[2]-.6,0.,r[2]+.6); im=draw(o,yaw,16 if close else pitch,(0,.12,r[2]) if close else (r[0]*.5,.88,r[2]),.75 if close else 2.15,w,h)
        if label: cv2.putText(im,'%.2f s'%J['time'][f],(10,24),0,.6,(40,40,40),1,cv2.LINE_AA)
        out.append(im)
    R=[np.concatenate(out[i:i+across],1) for i in range(0,len(out),across)]; m=max(r.shape[1] for r in R); return np.concatenate([np.pad(r,((0,0),(0,m-r.shape[1]),(0,0)),constant_values=237) for r in R],0)
if __name__=='__main__':
    a=[x for x in sys.argv[1:] if '=' not in x]; kv=dict(x.split('=') for x in sys.argv[1:] if '=' in x); J=json.load(open(a[0])); n=int(a[2]); F=J['frames']; s,e=(float(a[4]),float(a[5])) if len(a)>5 else (0,1-(1/n if J['loops'] else 0)); cv2.imwrite(a[1],strip(J,np.linspace(s*(F-1),e*(F-1),n).round().astype(int),float(a[3]),bool(int(kv.get('close',0))),int(kv.get('across',6))))
