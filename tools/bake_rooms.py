"""The rooms behind the person as simple solid models. Reads tools/rooms.json (walls, furniture and cut-outs in metres) and the 8k panoramas, writes assets/env/<id>_room.webp
(the picture of every surface, side by side, log-encoded like the floors, alpha = cut-outs), <id>_room.bin (the mesh) and "room" in assets/env/index.json.
Each surface gets its picture once, projected from the point where the panorama was taken; what stands in front of it is painted out with LaMa. See "Rooms" in tools/README.md.
usage: bake_rooms.py [id ...] [--look folder] [--draft]   (--draft fills hidden places without the network; --look only draws the model over the panorama and shows the cut-outs, to check a description)"""
import os, sys, json, hashlib, functools, cv2, numpy as np
from scipy import ndimage as ndi
from PIL import Image
from gnmio import M, HERE, places
OUT=os.path.join(HERE,'..','assets','env'); CACHE=f'{M}/rooms'; AA,MM=16.,64.; D=np.pi/180
DENS=170.                                                            # texels per metre on a surface with "px": 1
EXT,RING=2.6,1.9                                                     # half the width of a floor picture, and where the ground around it begins, in camera heights
enc=lambda c,a=AA:np.log2(1+np.clip(c,0,MM)*a)/np.log2(1+MM*a)
dec=lambda e:(np.exp2(np.asarray(e,np.float32)*np.log2(1+MM*AA))-1)/AA
filed=lambda e:(np.clip(enc(dec(e),64.),0,1)*255+.5).astype(np.uint8)     # the files have finer steps in the dark ("enc" in index.json, written by bake_env.py), or dark walls show the squares of the WebP format

# ---- description -> faces. A face is a rectangle: corner O, unit vectors U (to the right) and V (up) as seen from its front, size W x H metres
X,Y,Z=np.eye(3); SIDES=('left','right','back','front')
def face(name,O,U,V,W,H,**k): O,U,V=(np.asarray(x,np.float64) for x in (O,U,V)); return dict(dict(px=1.,thing=None,behind=None,holes=[]),name=name,O=O,U=U,V=V,W=float(W),H=float(H),N=np.cross(U,V),**k)
def inner(n,b,**k):                                                  # the walls of a room, seen from inside
    x0,x1,y0,y1,z0,z1=b; w,h,d=x1-x0,y1-y0,z1-z0; return dict(left=face(n+'.left',(x0,y0,z1),-Z,Y,d,h,**k),right=face(n+'.right',(x1,y0,z0),Z,Y,d,h,**k),back=face(n+'.back',(x0,y0,z0),X,Y,w,h,**k),front=face(n+'.front',(x1,y0,z1),-X,Y,w,h,**k),floor=face(n+'.floor',(x0,y0,z1),X,-Z,w,d,**k),ceil=face(n+'.ceil',(x0,y1,z0),X,Z,w,d,**k))
def outer(n,b,**k):                                                  # a box, seen from outside
    x0,x1,y0,y1,z0,z1=b; w,h,d=x1-x0,y1-y0,z1-z0; return dict(left=face(n+'.left',(x0,y0,z0),Z,Y,d,h,**k),right=face(n+'.right',(x1,y0,z1),-Z,Y,d,h,**k),front=face(n+'.front',(x0,y0,z1),X,Y,w,h,**k),back=face(n+'.back',(x1,y0,z0),-X,Y,w,h,**k),top=face(n+'.top',(x0,y1,z1),X,-Z,w,d,**k),under=face(n+'.under',(x0,y0,z0),X,Z,w,d,**k))
def turned(deg,about=(0,0,0)): c,s=np.cos(deg*D),np.sin(deg*D); T=np.array([[c,0,-s],[0,1,0],[s,0,c]]); m=np.asarray(about,float); return lambda f:f.update(O=T@(f['O']-m)+m,U=T@f['U'],V=T@f['V'],N=T@f['N'])
def build(R):
    """All faces of a place in room space: x to the right, y up from the floor, z towards the viewer. The panorama was taken at (0, height, 0)."""
    h=R['height']; F=[]; S={}; opp=dict(front='back',back='front',left='right',right='left'); beyond=lambda b:S[b['in']]['gate'] if b.get('in') else None
    for s in R.get('spaces',[]):
        b=[*s['x'],*s['y'],*s['z']]; w=inner(s['name'],b,px=s.get('px',1.),behind=None); w['ceil']['px']*=.4; gate=None
        if s.get('of'):
            p=S[s.get('in') or R['spaces'][0]['name']]; P=p[s['of']]; gate=p['gate'] or P; del w[opp[s['of']]]
            for q in s.get('panes') or [s.get('door') or [*(s['x'] if s['of'] in('front','back') else s['z']),*s['y']]]: e=sorted(P['U']@(v*np.abs(P['U'])-P['O']) for v in q[:2]); P['holes'].append([*e,q[2]-P['O'][1],q[3]-P['O'][1]])
            for f in w.values(): f['behind']=gate
        for c in s.get('no',[]): del w[c]
        for c,v in s.get('density',{}).items(): w[c]['px']=v
        if not s.get('of') and 'floor' in w: w['floor']['ground']=True                    # has a picture of its own, see ground()
        S[s['name']]=dict(w,gate=gate); F+=w.values()
    for b in R.get('boxes',[]):
        w=outer(b['name'],[*b['x'],*b['y'],*b['z']],px=b.get('px',1.),thing=None if b.get('fixed') else b.get('thing',b['name']),behind=beyond(b))
        for c in b.get('no',[])+(['under'] if b['y'][0]<h else [])+(['top'] if b['y'][1]>h else []): w.pop(c,None)
        if b.get('turn'): [turned(b['turn'],(np.mean(b['x']),0,np.mean(b['z'])))(f) for f in w.values()]
        for f in w.values(): f['fixed']=b.get('fixed'); f['colour']=b.get('colour'); f['pair']=w.get(dict(opp,top='',under='')[f['name'].split('.')[-1]])
        F+=w.values()
    for b in R.get('walls',[]):
        a,c=np.array(b['from'],float),np.array(b['to'],float); L=np.linalg.norm(c-a); u=(c-a)/L; F.append(face(b['name'],(a[0],b['y'][0],a[1]),(u[0],0,u[1]),Y,L,b['y'][1]-b['y'][0],px=b.get('px',1.),thing=b.get('thing'),behind=beyond(b))); F[-1]['holes']=[list(q) for q in b.get('holes',[])]
        if 'like' in b: F[-1]['like']=face('like',(b['like'][0][0],0,b['like'][0][1]),(b['like'][1][0]-b['like'][0][0],0,b['like'][1][1]-b['like'][0][1]),Y,1,1)      # looks like this part of another wall, to and fro
    [turned(R.get('turn',0))(q) for f in F for q in (f,f.get('like')) if q]; C=np.array([0,h,0.]); c,q=np.cos(R.get('turn',0)*D),np.sin(R.get('turn',0)*D); T0=np.array([[c,0,-q],[0,1,0],[q,0,c]])
    for f in F: f['seen']=(C-f['O'])@f['N']>1e-3 and not f.get('like')                                          # does the panorama see its front?
    F=[f for f in F if f['seen'] or not f.get('fixed')]                                   # the back of what belongs to the building could only be seen from outside
    for b in R.get('cards',[]):                                                           # an upright cut-out that faces the panorama
        if 'from' in b:                                                                   # ... or one that stands where it is told to, seen from both sides
            a,c=(T0@np.array([q[0],0,q[1]]) for q in (b['from'],b['to'])); f=None
            for a,c in ((a,c),(c,a)):
                L=np.linalg.norm(c-a); g=face(b['name'],a+[0,b['y'][0],0],(c-a)/L,Y,L,b['y'][1]-b['y'][0],px=b.get('px',1.),thing=b.get('thing',b['name']),behind=beyond(b),card=b,seen=True)
                if (C-g['O'])@g['N']>0: f=g
            F.append(f); continue
        a0,a1,e0,e1=b['at']; m=(a0+a1)/2*D; w=(a1-a0)/2*D; d=b.get('far') or h/np.tan(-b['foot']*D); U=np.array([np.cos(m),0,np.sin(m)]); y=[h+d*np.tan(e*D)/(np.cos(w) if (e<0)==(k==0) else 1) for k,e in enumerate((e0,e1))]
        F.append(face(b['name'],np.array([np.sin(m)*d,y[0],-np.cos(m)*d])-U*d*np.tan(w),U,Y,2*d*np.tan(w),y[1]-y[0],px=b.get('px',1.),thing=None if b.get('fixed') else b.get('thing',b['name']),behind=beyond(b),card=b,seen=True))
    if R.get('outline'): F.append(ring(R,h))
    return F,C
def ring(R,h):
    """Open country: level ground that ends in an upright backdrop. "outline" lists where the ground ends, as [direction, height] in degrees seen from the panorama; between two points the backdrop is flat."""
    a,e=np.array(R['outline'],float).T; a,e=np.append(a,a[0]+360),np.append(e,e[0]); d=h/np.tan(-e*D); foot=np.stack([np.sin(a*D)*d,-np.cos(a*D)*d],1)
    def end(az):                                                     # distance of the backdrop in the direction az
        i=np.clip(np.searchsorted(a,(az-a[0])%360+a[0],'right')-1,0,len(a)-2); p,q=foot[i],foot[i+1]-foot[i]; s=np.stack([np.sin(az*D),-np.cos(az*D)],-1); return (p[...,0]*q[...,1]-p[...,1]*q[...,0])/(s[...,0]*q[...,1]-s[...,1]*q[...,0])
    lo=-np.degrees(np.arctan(1/RING)); return dict(name='ring',thing=None,behind=None,holes=[],seen=True,px=R.get('px',.75),end=end,lo=lo,hi=R.get('top',48.),h=h,corners=a[:-1],N=Y,O=0*Y)
def around(f,az,el):                                                 # the point of the ring in a direction
    d=np.minimum(f['end'](az),f['h']/np.tan(np.maximum(-el,1e-3)*D)); return np.stack([np.sin(az*D)*d,f['h']+np.tan(el*D)*d,-np.cos(az*D)*d],-1)

# ---- looking
def at(f,u,v): return f['O']+np.asarray(u)[...,None]*f['U']+np.asarray(v)[...,None]*f['V']
def grid(f,w,h,mu=0,mv=0): u=((np.arange(w)+.5)/w*(1+2*mu)-mu)*f['W']; v=(1-((np.arange(h)+.5)/h*(1+2*mv)-mv))*f['H']; return at(f,*np.meshgrid(u,v))
def look(pan,d):
    """panorama (behind the person in the middle) in the directions d"""
    h,w=pan.shape[:2]; mx=((np.arctan2(d[...,0],-d[...,2])/(2*np.pi)+.5)*w+7.5).astype(np.float32); my=(np.arccos(np.clip(d[...,1]/np.linalg.norm(d,axis=-1),-1,1))/np.pi*h-.5).astype(np.float32)
    return cv2.remap(np.concatenate([pan[:,-8:],pan,pan[:,:8]],1),mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
def share(m,f,q,**k): H,W=m.shape[:2]; return cv2.remap(m,((q@f['U'])/f['W']*W-.5).astype(np.float32),((1-(q@f['V'])/f['H'])*H-.5).astype(np.float32),cv2.INTER_LINEAR,**k)
def meets(f,C,P,soft=.12):
    """how far along the way from C to P face f is met (2 = not before P)"""
    d=P-C; n=d@f['N']; t=(f['O']-C)@f['N']/np.where(np.abs(n)<1e-9,1e-9,n); q=C+d*t[...,None]-f['O']; u,v=q@f['U'],q@f['V']; ok=(t>0)&(t<.995)&(u>=0)&(u<=f['W'])&(v>=0)&(v<=f['H'])
    for a,b,c,e in f['holes']: ok&=~((u>a)&(u<b)&(v>c)&(v<e))
    if f.get('mask') is not None and ok.any(): ok&=share(f['mask'],f,q,borderValue=0)>soft
    return np.where(ok,t,2.)
def azel(d): return np.degrees(np.arctan2(d[...,0],-d[...,2])),np.degrees(np.arctan2(d[...,1],np.hypot(d[...,0],d[...,2])))

# ---- networks
@functools.lru_cache(None)
def sam():
    from transformers import Sam2Model, Sam2Processor; import torch; torch.set_num_threads(2); return Sam2Processor.from_pretrained(f'{M}/sam2.1-hiera-small'),Sam2Model.from_pretrained(f'{M}/sam2.1-hiera-small').eval()
@functools.lru_cache(None)
def dav():
    from transformers import AutoModelForDepthEstimation; import torch; torch.set_num_threads(2); return AutoModelForDepthEstimation.from_pretrained(f'{M}/Depth-Anything-V2-Small-hf').eval()
def tone(e,k=1.6): c=dec(e)*k; return np.clip(c/(1+c),0,1)**(1/2.2)
def untone(t,k=1.6): c=np.clip(t,0,.996)**2.2; return enc(c/(1-c)/k)
def lama(a,m):
    """512 x 512 picture (0..1) with the marked part painted in; answers are kept, because one takes from a few seconds to a minute"""
    import onnxruntime as o; k=f"{CACHE}/{hashlib.md5((a*255).astype(np.uint8).tobytes()+m.astype(np.uint8).tobytes()).hexdigest()}.webp"
    if not os.path.exists(k):
        if not hasattr(lama,'net'): q=o.SessionOptions(); q.intra_op_num_threads=2; lama.net=o.InferenceSession(f'{M}/lama_fp32.onnx',q,providers=['CPUExecutionProvider'])
        r=lama.net.run(None,dict(image=a.transpose(2,0,1)[None],mask=m[None,None]))[0][0].transpose(1,2,0); cv2.imwrite(k,np.clip(r[...,::-1]+.5,0,255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,101])
    return cv2.imread(k)[...,::-1].astype(np.float32)/255
def spread(I,hid):
    """smooth filling from the edges, for places too small to matter and for drafts"""
    w=(~hid).astype(np.float32); P=[(I*w[...,None],w)]
    while min(P[-1][1].shape)>2: a,b=P[-1]; z=(max(1,a.shape[1]//2),max(1,a.shape[0]//2)); P.append((cv2.resize(a,z,interpolation=cv2.INTER_AREA),cv2.resize(b,z,interpolation=cv2.INTER_AREA)))
    o=P[-1][0]/np.maximum(P[-1][1],1e-6)[...,None]
    for a,b in P[-2::-1]: k=np.clip(b,0,1)[...,None]; o=a/np.maximum(b,1e-6)[...,None]*k+cv2.resize(o,a.shape[1::-1],interpolation=cv2.INTER_LINEAR)*(1-k)
    return o
DRAFT='--draft' in sys.argv
def paint(I,hid):
    """fills the marked part of a picture (log-encoded, 0..1) from what is around it"""
    I=np.where(hid[...,None],spread(I,hid),I).astype(np.float32); h,w=hid.shape; lab,_=ndi.label(ndi.binary_dilation(hid,iterations=16)); todo=sorted(ndi.find_objects(lab),key=lambda s:(s[0].stop-s[0].start)*(s[1].stop-s[1].start)); left=hid.copy()
    for s in todo:
        if DRAFT or left[s].sum()<150: continue
        L=int(min(max(200,1.6*max(s[0].stop-s[0].start,s[1].stop-s[1].start)),max(h,w)*1.05)); y0,x0=(int(np.clip((q.start+q.stop-L)/2,min(0,n-L),max(0,n-L))) for q,n in zip(s,(h,w))); yy,xx=np.arange(y0,y0+L),np.arange(x0,x0+L)
        back=lambda a,n:np.clip(np.where(a<0,-a-1,np.where(a>=n,2*n-1-a,a)),0,n-1); W=np.ix_(back(yy,h),back(xx,w)); a,m=I[W],left[W].astype(np.float32); k=512/L          # beyond the edge the picture is mirrored
        a5=np.round(np.clip(cv2.resize(tone(a).astype(np.float32),(512,512),interpolation=cv2.INTER_AREA if k<1 else cv2.INTER_LINEAR),0,1)*255).astype(np.float32)/255; m5=(cv2.resize(m,(512,512),interpolation=cv2.INTER_AREA)>.01).astype(np.float32)
        o=cv2.resize(lama(a5,m5),(L,L),interpolation=cv2.INTER_LINEAR if k<1 else cv2.INTER_AREA); inside=(yy>=0)&(yy<h),(xx>=0)&(xx<w); G=np.ix_(yy[inside[0]],xx[inside[1]]); I[G]=np.where(left[G][...,None],untone(o)[np.ix_(*inside)],I[G]); left[G]=False
    return I

# ---- pictures
def cutout(pan,C,f):
    """mask of a cut-out, about 340 texels per metre: what SAM finds in the boxes (or around the points), polygons and thick lines by hand; and the picture it was found in"""
    b=f['card']; mu=.25; k=1+2*mu; n=1024; I=(tone(look(pan,grid(f,n,n,mu,mu)-C)/255.)*255).astype(np.uint8); m=np.zeros((n,n),np.float32); key={q:b[q] for q in ('at','far','foot','parts','yes','no','poly','lines') if q in b}; o=f"{CACHE}/{hashlib.md5((json.dumps(key)+str(I[::64,::64].tolist())).encode()).hexdigest()}.png"
    def spot(a,e): d=np.array([np.sin(a*D),np.tan(e*D),-np.cos(a*D)]); q=C+d*((f['O']-C)@f['N']/(d@f['N']))-f['O']; return [((q@f['U'])/f['W']+mu)/k*n,((1-(q@f['V'])/f['H'])+mu)/k*n]
    pts=lambda q:np.round(np.array([spot(*p) for p in q])*16).astype(np.int32); parts=b.get('parts',[] if 'poly' in b or 'lines' in b else [b])
    if parts and os.path.exists(o): m=cv2.imread(o,0)/np.float32(255)
    elif parts:
        import torch; P,S=sam(); seen=None
        for part in parts:
            a0,a1,e0,e1=part.get('at') or b['at']; q=np.array([spot(a,e) for a in (a0,(a0+a1)/2,a1) for e in (e0,e1)]); box=[[[*q.min(0),*q.max(0)]]] if 'at' in part or 'yes' not in part else None; L=[(spot(*p),1) for p in part.get('yes',[])]+[(spot(*p),0) for p in part.get('no',[])]
            i=P(images=I,input_boxes=box,**(dict(input_points=[[[p for p,_ in L]]],input_labels=[[[l for _,l in L]]]) if L else {}),return_tensors='pt')
            with torch.no_grad(): px=i.pop('pixel_values'); seen=seen or S.get_image_embeddings(px); r=S(image_embeddings=seen,multimask_output=False,**{k:v for k,v in i.items() if k.startswith('input_')})
            m=np.maximum(m,1/(1+np.exp(-1.5*np.clip(P.post_process_masks(r.pred_masks,i['original_sizes'],binarize=False)[0][0,0].numpy(),-20,20))))
        cv2.imwrite(o,(m*255+.5).astype(np.uint8))
    for q in b.get('poly',[]): t=np.zeros((n,n),np.float32); cv2.fillPoly(t,[pts(q)],1.,cv2.LINE_8,4); m=np.maximum(m,cv2.GaussianBlur(t,(0,0),1.2))
    for q in b.get('lines',[]): t=np.zeros((n,n),np.float32); cv2.polylines(t,[pts(q[1:])],False,1.,max(2,round(q[0]*D*abs((f['O']-C)@f['N'])/f['W']/k*n)),cv2.LINE_8,4); m=np.maximum(m,cv2.GaussianBlur(t,(0,0),1.))
    for q in b.get('cut',[]): t=np.zeros((n,n),np.float32); cv2.fillPoly(t,[pts(q)],1.,cv2.LINE_8,4); m=m*(1-t)
    lab,c=ndi.label(m>.5)
    if c>1: z=ndi.sum(m>.5,lab,range(1,c+1)); m=m*(np.isin(lab,1+np.flatnonzero(z>max(60,z.max()*.004)))|(m<.5))
    c=slice(int(mu/k*n),int((1+mu)/k*n+.5)); return cv2.resize(m[c,c],(max(64,round(f['W']*2*DENS*f['px'])),max(64,round(f['H']*2*DENS*f['px']))),interpolation=cv2.INTER_AREA),I[c,c]
def texel(f):
    if f['name']=='ring': return 6*round(4096*f['px']/6)-12,round((f['hi']-f['lo'])/360*4096*f['px'])
    k=DENS*f['px']; return max(6,round(f['W']*k)),max(6,round(f['H']*k))
def picture(pan,C,f,F):
    """what the panorama shows on face f, the rest painted. Returns colour (encoded, 0..1) and alpha"""
    w,h=texel(f)
    if f.get('colour'): return np.full((h,w,3),enc(np.array(f['colour'])),np.float32),np.ones((h,w),np.float32),np.zeros((h,w),bool)
    P=around(f,*np.meshgrid((np.arange(w)+.5)/w*360-180,f['hi']-(np.arange(h)+.5)/h*(f['hi']-f['lo']))) if f['name']=='ring' else grid(f,w,h)
    if f.get('like'): q=f['like']; u=(P[...,[0,2]]-f['O'][[0,2]])@f['U'][[0,2]]/np.linalg.norm(q['U']); P=q['O']+(1-np.abs(u%2-1))[...,None]*q['U']+P[...,1:2]*Y
    I=look(pan,P-C).astype(np.float32)/255.; hid=np.zeros((h,w),bool)
    for g in F:
        if g is not f and g['seen'] and g['name']!='ring' and not (f.get('card') and not g.get('card') and g['thing'] is None): hid|=meets(g,C,P)<.995
    al=np.ones((h,w),np.float32); own=f.get('mask')
    if own is not None:
        al=cv2.resize(own,(w,h),interpolation=cv2.INTER_AREA); hid=ndi.binary_dilation(hid,iterations=2); vis=(al>.5)&~hid
        if vis.any() and hid.any(): p=np.argwhere(vis)[:,::-1].astype(np.int32); hull=np.zeros((h,w),np.uint8); cv2.fillConvexPoly(hull,cv2.convexHull(p),1); al=np.maximum(al*~hid,hid*hull)
        else: al=al*~hid
        back=~(ndi.binary_erosion(al>.9,iterations=1)|((al>.9)&~ndi.binary_dilation(al<.5,iterations=1))); i=ndi.distance_transform_edt(back|hid,return_distances=False,return_indices=True); J=I[tuple(i)]; I=np.where((back&~hid)[...,None],J,I); hid=hid&(al>.02)
        I=np.where((hid)[...,None],J,I)
    else: hid=ndi.binary_dilation(hid,iterations=max(2,round(.018*DENS*f['px'])))
    for a,b,c,e in f['holes']: k=.05; U,V=(np.arange(w)+.5)/w*f['W'],(1-(np.arange(h)+.5)/h)*f['H']; hid[np.ix_((V>c+k)&(V<e-k),(U>a+k)&(U<b-k))]=False      # nobody sees what is cut out
    if f['name']=='ring': E=(np.arange(h)+.5)/h; al*=(np.clip(E/.08,0,1)*np.clip((1-E)*(f['hi']-f['lo'])/5,0,1))[:,None]; k=64; J,m=(np.concatenate([a[:,-k:],a,a[:,:k]],1) for a in (I,hid)); return paint(J,m)[:,k:-k],al,hid
    if hid.mean()>.985: I[:]=np.median(I[~hid],0) if (~hid).any() else np.nan; return I,al,hid
    return (paint(I,hid) if hid.any() else I),al,hid

def ground(id_,R,F,C,file,behind,gain):
    """assets/env/<id>_floor.webp: the free floor seen straight from above, x to the right, z downwards, EXT camera heights in each direction"""
    n=1024; h=C[1]; a=np.nan_to_num(cv2.imread(f'{M}/hdri8k/{file}.hdr',cv2.IMREAD_UNCHANGED),posinf=6e4)[:,:,::-1]; H,W,_=a.shape; r0=int(H*.55); e=enc(np.minimum(a[r0:],6e4)*gain()).astype(np.float32); del a      # filtered as logarithms, so that small lamps in polished floors stay small
    q=((np.arange(2*n)+.5)/n-1)*EXT*h; X_,Z_=np.meshgrid(q,q); T=R.get('turn',0)*D; c,s=np.cos(T),np.sin(T); inside=None
    if not R.get('outline'):                                         # beyond the walls the floor is mirrored
        b=R['spaces'][0]; x,z=c*X_+s*Z_,c*Z_-s*X_; flip=lambda v,lo,hi:lo+np.abs((v-lo+hi-lo)%(2*(hi-lo))-(hi-lo)); x,z=flip(x,b['x'][0]+.015,b['x'][1]-.015),flip(z,b['z'][0]+.015,b['z'][1]-.015); X_,Z_=c*x-s*z,s*x+c*z
    u=(behind+np.arctan2(X_,-Z_)/(2*np.pi))%1; v=np.arccos(-1/np.sqrt((X_**2+Z_**2)/h**2+1))/np.pi; e=np.pad(np.concatenate([e[:,-8:],e,e[:,:8]],1),((0,2),(0,0),(0,0)),'edge'); I=cv2.resize(np.clip(cv2.remap(e,(u*W-.5+8).astype(np.float32),(v*H-.5-r0).astype(np.float32),cv2.INTER_CUBIC),0,1),(n,n),interpolation=cv2.INTER_AREA)
    P=np.stack([X_,0*X_,Z_],-1)[::2,::2]; hid=np.zeros((n,n),bool)
    for g in F:
        if g['seen'] and g['name']!='ring' and not (g['name'].split('.')[0]==(R.get('spaces') or [dict(name='')])[0]['name']): hid|=meets(g,C,P)<.999
    m=np.zeros((900,3600),np.uint8); [cv2.fillPoly(m,[np.round([[a*10+o,-e*10] for a,e in q]).astype(np.int32)],1) for q in R.get('clean',[]) for o in (-1800,1800)]; a,e=azel(P-C); hid|=m[np.clip(-e*10,0,899).astype(int),((a*10+1800)%3600).astype(int)]>0      # what else lies on the floor
    hid=ndi.binary_dilation(hid,iterations=3); I=paint(I,hid) if hid.any() else I; o=f'{OUT}/{id_}_floor.webp'; Image.fromarray(filed(I)).save(o,'WEBP',quality=90,method=6); print('   floor',round(float(hid.mean()),3),'painted',os.path.getsize(o)//1000,'KB',flush=True)

# ---- checks
def outlines(pan,C,F,o,w=3000):
    t=cv2.cvtColor((tone(cv2.resize(pan,(w,w//2),interpolation=cv2.INTER_AREA)/255.)*255).astype(np.uint8),cv2.COLOR_RGB2BGR); r=np.random.default_rng(3)
    for f in F:
        if not f['seen']: continue
        if f['name']=='ring': A=np.arange(-180,180,.1); q=np.degrees(np.arctan(f['h']/f['end'](A))); [cv2.circle(t,(int((x/360+.5)*w),int((.5+y/180)*w/2)),1,(0,0,255),-1) for x,y in zip(A,q)]; continue
        c=(0,0,255) if f['thing'] is None else tuple(int(x) for x in r.integers(80,255,3)); rects=[[0,f['W'],0,f['H']],*f['holes']]
        for a,b,q,e in rects:
            k=np.linspace(0,1,60); L=np.concatenate([np.stack(p,1) for p in ((a+(b-a)*k,0*k+q),(0*k+b,q+(e-q)*k),(b+(a-b)*k,0*k+e),(0*k+a,e+(q-e)*k))]); P=at(f,L[:,0],L[:,1]); vis=np.ones(len(P),bool); P2=P+(C-P)*.004
            for g in F:
                if g is not f and g['seen'] and not g.get('card') and not f.get('card') and g['name']!='ring': vis&=meets(g,C,P2)>1.5
            A,E=azel(P-C); x,y=(A/360+.5)*w,(.5-E/180)*w/2
            for i in range(len(P)-1):
                if abs(x[i+1]-x[i])<w/3: cv2.line(t,(int(x[i]),int(y[i])),(int(x[i+1]),int(y[i+1])),c if vis[i] else (150,150,150),2 if vis[i] else 1,cv2.LINE_AA)
    cv2.imwrite(o,t[int(w*.06):int(w*.44)],[1,88])
def relief(pan,C,f,F):
    """how far the points of a cut-out lie in front of or behind its plane (factor on the way from the panorama's camera), from a depth network that is fitted to the known walls and floor around it"""
    import torch; mu=mv=.5; w=518; h=int(np.clip(round(w*f['H']/f['W']/14),20,60))*14; P=grid(f,w,h,mu,mv); I=tone(look(pan,P-C)/255.).astype(np.float32); x=((I-[.485,.456,.406])/[.229,.224,.225]).transpose(2,0,1)[None].astype(np.float32)
    with torch.no_grad(): n=dav()(torch.from_numpy(x)).predicted_depth[0].numpy()
    n=cv2.resize(n,(w,h)); far=np.full((h,w),9.); thing=np.zeros((h,w),bool)
    for g in F:
        if not g['seen']: continue
        if g['name']=='ring': d=P-C; far=np.minimum(far,np.where(d[...,1]<0,-C[1]/np.minimum(d[...,1],-1e-6),9)); continue
        if g.get('card'): thing|=meets(g,C,C+(P-C)*8)<1.9
        else: far=np.minimum(far,meets(g,C,C+(P-C)*8)*8)
    far=np.where(far>8,9,far); ok=(far<8.5)&~ndi.binary_dilation(thing,iterations=5); A=np.stack([n[ok],np.ones(ok.sum())],1); b=1/far[ok]; W=np.ones(len(b))
    for _ in range(25): k=np.linalg.lstsq(A*W[:,None],b*W,rcond=None)[0]; r=np.abs(A@k-b); W=1/np.sqrt(1+(r/.03)**2)
    s=1/np.clip(n*k[0]+k[1],1/8,3.); c=slice(round(h*mv/(1+2*mv)),round(h*(1+mv)/(1+2*mv))),slice(round(w*mu/(1+2*mu)),round(w*(1+mu)/(1+2*mu))); s,far=np.minimum(s,far)[c],far[c]; m=cv2.resize(f['mask'],s.shape[::-1],interpolation=cv2.INTER_AREA)>.5; m=ndi.binary_erosion(m,iterations=2)|(m&~ndi.binary_opening(m,iterations=2))
    i=ndi.distance_transform_edt(~m,return_distances=False,return_indices=True); s=s[tuple(i)]; g=f['card'].get('smooth',.03)/f['W']*s.shape[1]; s=1/ndi.gaussian_filter(1/s,g); s=np.where(m,np.minimum(s,far*.995),s); z=max(2,round(f['W']/.05)),max(2,round(f['H']/.05)); print(f"   relief {f['name']}: fit {np.median(r):.3f}, {s[m].min():.2f} .. {s[m].max():.2f}",flush=True)
    return cv2.remap(s.astype(np.float32),*(q.astype(np.float32) for q in np.meshgrid(np.linspace(0,s.shape[1]-1,z[0]+1),np.linspace(0,s.shape[0]-1,z[1]+1))),cv2.INTER_LINEAR)

# ---- output
def mesh(f,C):
    """corner points, their place in the picture (0..1, from the top left) and triangles"""
    r=f.get('relief')
    if f['name']=='ring':                                            # columns every 3 degrees and at the corners; rows on the ground and up the backdrop
        a=np.unique(np.round(np.concatenate([np.arange(-180,180.1,3),(f['corners']+180)%360-180]),3)); e=-np.degrees(np.arctan(f['h']/f['end'](a))); g=f['lo']*(e/f['lo'])[:,None]**np.linspace(0,1,15); up=e[:,None]+(f['hi']-e)[:,None]*np.linspace(0,1,9)[1:]; E=np.concatenate([g,up],1).T; A=np.broadcast_to(a,E.shape); n=len(a)
        T=[(k+n,k,k+1,k+n,k+1,k+n+1) for j in range(len(E)-1) for k in range(j*n,j*n+n-1)]; return around(f,A,np.minimum(E,f['hi'])).reshape(-1,3),np.stack([A/360+.5,(f['hi']-E)/(f['hi']-f['lo'])],-1).reshape(-1,2),np.array(T,np.int64).reshape(-1)
    if f.get('card') and 'from' not in f['card'] and f['O'][1]<0 and r is None:   # what reaches below the foot lies on the floor in front of it
        y=-f['O'][1]; us=np.linspace(0,f['W'],5); vs=np.array([f['H'],y,*np.linspace(y,0,6)[1:]]); U,V=np.meshgrid(us,vs); P=at(f,U,V); low=P[...,1]<0; k=(C[1]-.004)/np.maximum(C[1]-P[...,1],1e-6); P=np.where(low[...,None],C+(P-C)*k[...,None],P); n=len(us)
        T=[(k,k+n,k+1,k+1,k+n,k+n+1) for j in range(len(vs)-1) for i in range(n-1) for k in [j*n+i]]; return P.reshape(-1,3),np.stack([U/f['W'],1-V/f['H']],-1).reshape(-1,2),np.array(T,np.int64).reshape(-1)
    if r is None:
        us=sorted({0,f['W'],*(np.clip(q,0,f['W']) for h in f['holes'] for q in h[:2])}); vs=sorted({0,f['H'],*(np.clip(q,0,f['H']) for h in f['holes'] for q in h[2:])})[::-1]; full=lambda i,j:not any(h[0]<(us[i]+us[i+1])/2<h[1] and h[2]<(vs[j]+vs[j+1])/2<h[3] for h in f['holes'])
    else: us,vs=np.linspace(0,f['W'],r.shape[1]),np.linspace(f['H'],0,r.shape[0]); a=f['alpha']; H,W=a.shape; full=lambda i,j:a[int(j*H/(len(vs)-1)):int((j+1)*H/(len(vs)-1))+2,int(i*W/(len(us)-1)):int((i+1)*W/(len(us)-1))+2].max()>.03
    U,V=np.meshgrid(us,vs); P=at(f,U,V); P=P if r is None else C+(P-C)*r[...,None]; n=len(us); T=[(k,k+n,k+1,k+1,k+n,k+n+1) for j in range(len(vs)-1) for i in range(n-1) if full(i,j) for k in [j*n+i]]; T+=[t[::-1] for t in T] if f.get('card') and 'from' in f['card'] else []
    return P.reshape(-1,3),np.stack([U/f['W'],1-V/f['H']],-1).reshape(-1,2),np.array(T,np.int64).reshape(-1)
def pack(S,pad=6):
    """places pictures of the given sizes in rows on a sheet that is about as high as wide"""
    best=None
    for W in (1024,1536,2048,3072,4096):
        if max(w for w,_ in S)+2*pad>W: continue
        x=y=row=0; at_=[None]*len(S)
        for i in sorted(range(len(S)),key=lambda i:-S[i][1]):
            w,h=S[i][0]+2*pad,S[i][1]+2*pad
            if x+w>W: x=0; y+=row; row=0
            at_[i]=(x+pad,y+pad); x+=w; row=max(row,h)
        H=-(-(y+row)//64)*64
        if best is None or W*H*max(W,H)**.5<best[0]: best=(W*H*max(W,H)**.5,W,H,at_)
    return best[1:]
def load(id_,file,behind,gain):
    """the panorama at 4096 x 2048, log-encoded in 8 bits, turned so that what is behind the person is in the middle"""
    o=f'{CACHE}/{id_}.npy'
    if not os.path.exists(o):
        a=np.minimum(np.nan_to_num(cv2.imread(f'{M}/hdri8k/{file}.hdr',cv2.IMREAD_UNCHANGED),posinf=6e4),6e4); h=a.shape[0]//2; e=np.empty((h,2*h,3),np.uint8); g=gain()
        for y in range(0,h,256): e[y:y+256]=cv2.resize(enc(a[2*y:2*y+512,:,::-1]*g),(2*h,min(256,h-y)),interpolation=cv2.INTER_AREA)*255+.5
        os.makedirs(CACHE,exist_ok=True); np.save(o,np.roll(e,round((.5-behind)*2*h),1))
    return np.load(o)
def bake(R,pan):
    F,C=build(R); cards=[f for f in F if f.get('card')]
    for f in cards: f['mask'],_=cutout(pan,C,f)
    for f in cards:
        if f['card'].get('relief'): f['relief']=relief(pan,C,f,F)
    ok=[]
    for f in F:
        if f.get('ground') or f.get('card',{}).get('gone'): continue                                # has a picture of its own; is only painted over
        if not f['seen'] and not f.get('like') and not f.get('colour') and not (f.get('pair') and f['pair']['seen']): continue                    # neither it nor its opposite was in the picture
        ok.append(f)
        if f['seen'] or f.get('like') or f.get('colour'): f['rgb'],f['alpha'],_=picture(pan,C,f,F); print('  ',f['name'],f['rgb'].shape[:2],flush=True)
    for f in ok:
        if 'rgb' not in f: f['rgb'],f['alpha']=f['pair']['rgb'][:,::-1],f['pair']['alpha'][:,::-1]   # the side the panorama did not see looks like the other one
    known=[f['rgb'] for f in ok if np.isfinite(f['rgb']).all()]; mean=np.mean([k.mean((0,1)) for k in known],0)
    for f in ok: f['rgb']=np.where(np.isfinite(f['rgb']),f['rgb'],mean)
    return F,ok,C
def write(id_,R,F,ok,C):
    pad=6; W,H,P=pack([f['alpha'].shape[::-1] for f in ok],pad); sheet=np.zeros((H,W,4),np.float32); sheet[...,3]=1; sheet[...,:3]=np.mean([f['rgb'].mean((0,1)) for f in ok],0)
    for f,(x,y) in zip(ok,P):
        h,w=f['alpha'].shape; f['spot']=(x,y,w,h); sheet[y-pad:y+h+pad,x-pad:x+w+pad]=cv2.copyMakeBorder(np.dstack([f['rgb'],f['alpha']]),pad,pad,pad,pad,cv2.BORDER_REPLICATE)
        if f['name']=='ring': q=sheet[y-pad:y+h+pad]; q[:,x-pad:x],q[:,x+w:x+w+pad]=q[:,x+w-pad:x+w].copy(),q[:,x:x+pad].copy()      # goes all the way round
    order=sorted(ok,key=lambda f:(f['thing'] is not None,f['thing'] or '',f['behind'] is not None,f['behind']['name'] if f['behind'] else '')); pos,uv,tri,parts=[],[],[],[]; n=0
    for f in order:
        p,q,t=mesh(f,C); x,y,w,h=f['spot']; key=(f['thing'],f['behind']['name'] if f['behind'] else None); pos.append(p); uv.append((q*[w,h]+[x,y])/[W,H]); tri.append(t+n); n+=len(p)
        if not parts or parts[-1]['key']!=key: parts.append(dict(key=key,n=0,pts=[],b=f['behind'],cut=False,flat=True))
        parts[-1]['n']+=len(t); parts[-1]['pts'].append(p); parts[-1]['cut']|=f['alpha'].min()<.98; parts[-1]['flat']&='card' in f and 'from' not in f['card'] and f.get('relief') is None; parts[-1]['pts'][-1]=f['O'][None]+f['U']*f['W']/2 if parts[-1]['flat'] else p
    pos,uv,tri=np.concatenate(pos),np.concatenate(uv),np.concatenate(tri); assert n<65536; k=max(.001,np.abs(pos).max()/32000); flat=lambda f:[round(float(v),4) for v in (f['N'][0],f['N'][2],-(f['O']@f['N']))]                                   # a wall as x, z, distance: positive inside
    out=[dict(n=p['n'],**({'at':[round(float(v),2) for v in np.concatenate(p['pts'])[:,[0,2]].mean(0)]} if p['key'][0] else {}),**({'behind':flat(p['b'])} if p['b'] else {}),**({'cut':1} if p['cut'] else {}),**({'flat':1} if p['flat'] else {})) for p in parts]
    v=np.empty((len(pos),5),np.uint16); v[:,:3]=np.round(pos/k).astype(np.int16).view(np.uint16); v[:,3:]=np.round(uv*65535); open(f'{OUT}/{id_}_room.bin','wb').write(v.tobytes()+tri.astype(np.uint16).tobytes())
    o=f'{OUT}/{id_}_room'; Image.fromarray(np.dstack([filed(sheet[...,:3]),(np.clip(sheet[...,3],0,1)*255+.5).astype(np.uint8)])).save(o+'.webp','WEBP',quality=R.get('quality',90),method=6,exact=True,alpha_quality=70)
    ix=json.load(open(f'{OUT}/index.json')); e=next(e for e in ix['envs'] if e['id']==id_); e['height']=R['height']; e['room']=dict(scale=round(k,6),verts=len(pos),floor=[flat(f) for f in F if R.get('spaces') and f['name'].split('.')[0]==R['spaces'][0]['name'] and f['name'].split('.')[-1] in SIDES],parts=out); json.dump(ix,open(f'{OUT}/index.json','w')); print(id_,f'{W}x{H}',len(pos),'corners',len(tri)//3,'triangles',os.path.getsize(o+'.webp')//1000,'KB',flush=True)

if __name__=='__main__':
    A=sys.argv[1:]; show=A[A.index('--look')+1] if '--look' in A else None; ids=[a for a in A if not a.startswith('--') and a!=show]; ROOMS=json.load(open(f'{HERE}/rooms.json'))
    for id_,file,ub,gain in places():
        if id_ not in ROOMS or ids and id_ not in ids: continue
        pan=load(id_,file,ub,gain); R=ROOMS[id_]
        if show:
            F,C=build(R); outlines(pan,C,F,f'{show}/{id_}.jpg')
            for f in F:
                if f.get('card'): m,I=cutout(pan,C,f); m=cv2.resize(m,(I.shape[1],I.shape[0]))[...,None]; cv2.imwrite(f"{show}/{id_}_{f['name']}.jpg",np.concatenate([I,(I*m+[255,0,255]*(1-m)).astype(np.uint8)],1)[...,::-1])
            continue
        F,ok,C=bake(R,pan); write(id_,R,F,ok,C); ground(id_,R,F,C,file,ub,gain)
