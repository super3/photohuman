"""Bakes everything the eye and mouth materials sample, from code only (no third-party input besides the GNM mesh in assets/human.*).
   python3 tools/bake_eyes.py [iris|sclera|light|data|detail ...]   (default: all; about two minutes on one core)
   assets/tex/eye_iris.jpg     1024 disc: r fibre brightness, g height, b zone (0 = pupil side tone, 1 = outer tone, mottled)
   assets/tex/eye_sclera.jpg   2048 azimuthal map around the gaze axis (edge = 100 degrees): r fine vessels, g deep vessels + mottling, b relief
   assets/tex/eye_light.png    8x4 atlas of 64x64: light on the iris after refraction in the cornea, light angle 0..100 deg from the gaze axis, light toward +x
   assets/tex/eye_data.json    vertex loops of the lids and lips
   assets/tex/mouth_teeth.bin  per render vertex of the teeth: mm to the gum line, crown height 0..1, across -1..1, baked occlusion, tooth number, kind, height along the tooth (0 edge, 1 top of the gum arch)
   assets/tex/mouth_detail.jpg 512 tile: r enamel ripples, g gum stipple, b tongue papillae"""
import os, sys, json, numpy as np, cv2
from collections import defaultdict
from PIL import Image
cv2.setNumThreads(1)
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets'); T=os.path.join(A,'tex'); os.makedirs(T,exist_ok=True)
# Eye model in millimetres for an eyeball of 14.5 mm: shell sphere, corneal sphere and its centre, iris plane and radius. Same numbers in src/materials/eyes.js.
RS,RC,ZC,ZI,RI=14.6,7.95,8.27,12.95,5.85
def jpg(name,a,q): Image.fromarray(np.clip(a*255+.5,0,255).astype(np.uint8)).save(os.path.join(T,name),quality=q,subsampling=0,optimize=True); print(name,os.path.getsize(os.path.join(T,name))//1024,'KB')
sm=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def noise1(rng,n,per):                                  # periodic smooth noise, about -1..1
    k=rng.normal(size=per); x=np.arange(n)/n*per; i=np.floor(x).astype(int); f=x-i; f=f*f*(3-2*f); return (k[i%per]*(1-f)+k[(i+1)%per]*f)
def noise2(rng,h,w,ph,pw,oct=4):                         # tileable value noise 0..1
    o=np.zeros((h,w),np.float32); s=0; a=1.
    for _ in range(oct):
        g=rng.random((ph,pw)).astype(np.float32); g=np.pad(g,((2,2),(2,2)),'wrap'); y=(np.arange(h)+.5)/h*ph+1.5; x=(np.arange(w)+.5)/w*pw+1.5
        mx,my=np.meshgrid(x.astype(np.float32),y.astype(np.float32)); o+=a*cv2.remap(g,mx,my,cv2.INTER_CUBIC); s+=a; a*=.55; ph=min(ph*2,h//2); pw=min(pw*2,w//2)
    return o/s
# ---------------------------------------------------------------- iris
def iris():
    rng=np.random.default_rng(11); W,H=4096,820; pad=0          # columns = angle, rows = radius from pupil edge (0) to root (1)
    ang=lambda a:a/W*2*np.pi; r=(np.arange(H)+.5)/H; val=np.zeros((H,W),np.float32); hgt=np.zeros((H,W),np.float32)
    col=.30+.028*noise1(rng,W,13)+.016*noise1(rng,W,37)+.010*noise1(rng,W,90)          # collarette radius by angle
    # deep layer: dark, faintly streaked
    st=noise2(rng,H,W,3,420,3); val[:]=.13+.16*st; hgt[:]=.18+.10*st
    # crypts: lens-shaped holes the strands bend around
    C=[]; n=17
    for i in range(n): a=(i+rng.uniform(-.8,.8))/n*W; C.append((a,col[int(a)%W]+rng.uniform(.03,.20),rng.choice([rng.uniform(9,20),rng.uniform(24,58)]),rng.uniform(.04,.13),rng.uniform(.45,1.)))
    for i in range(34): C.append((rng.uniform(0,W),rng.uniform(.5,.95),rng.uniform(6,15),rng.uniform(.03,.10),.7))
    C=np.array(C)
    def bend(a,rr):                                      # pushes strands sideways around every crypt
        d=(a[:,None]-C[None,:,0]+W/2)%W-W/2; g=np.exp(-((rr[:,None]-C[None,:,1])/C[None,:,3])**2); return a+(np.sign(d)*C[None,:,2]*np.exp(-np.abs(d)/(C[None,:,2]*1.5))*g*C[None,:,4]).sum(1)
    def strands(N,r0,r1,w0,w1,v0,v1,h0,h1,wob,batch,shade,colr=False,fade=.0):
        nonlocal val,hgt
        for b in range(0,N,batch):
            k=min(batch,N-b); body=np.zeros((H,W),np.uint8); core=np.zeros((H,W),np.uint8); dark=np.zeros((H,W),np.uint8); lv=np.zeros((H,W),np.uint8)
            for _ in range(k):
                a0=rng.uniform(0,W); s=(col[int(a0)%W]+rng.uniform(-.015,.02)) if colr else rng.uniform(*r0); e=rng.uniform(*r1); rr=np.linspace(s,e,26)
                f=rng.uniform(1.5,4.5); ph=rng.uniform(0,6.28); drift=rng.normal(0,14)
                x=a0+drift*(rr-s)+wob*rng.uniform(.3,1)*np.sin(ph+f*6.28*(rr-s))*np.clip((rr-s)*6,0,1)+wob*.16*np.sin(ph*2+f*12*(rr-s)); x=bend(x,rr)
                w=rng.uniform(w0,w1); lum=int(255*rng.uniform(.62,1)); pts=np.stack([x,rr*H],1)
                for o in ((-W,0,W) if x.min()<60 or x.max()>W-60 else (0,)):
                    p=((pts+[o,0])*16).round().astype(np.int32)[None]
                    cv2.polylines(dark,p,False,255,int(round(w*1.0+7)),cv2.LINE_AA,4); cv2.polylines(body,p,False,255,max(1,int(round(w))),cv2.LINE_AA,4); cv2.polylines(core,p,False,255,max(1,int(round(w*.42))),cv2.LINE_AA,4); cv2.polylines(lv,p,False,lum,max(1,int(round(w+2))),cv2.LINE_AA,4)
            D=cv2.GaussianBlur(dark,(0,0),2.2).astype(np.float32)/255; B=body.astype(np.float32)/255; K=cv2.GaussianBlur(core,(0,0),1.1).astype(np.float32)/255; L=lv.astype(np.float32)/255
            z=np.interp(r,[0,1-fade,1],[1,1,.55])[:,None].astype(np.float32)
            val*=1-shade*D*(1-B); v=(v0+(v1-v0)*(.45*L+.55*K))*z; val+=(v-val)*B*np.minimum(1,L*1.1); hgt*=1-.25*shade*D*(1-B); h=h0+(h1-h0)*(.4*L+.6*K); hgt+=(np.maximum(h,hgt*.92)-hgt)*B
    strands(900,(0,.1),(.9,1.02),3,7,.20,.40,.25,.45,7,150,.35)
    strands(800,(-.02,.05),(.24,.36),2.5,5.5,.26,.58,.3,.55,3,100,.45)           # pupillary zone: fine straight strands
    strands(620,(0,0),(.85,1.04),4,9,.26,.52,.4,.7,7,31,.5,True,.3)
    strands(560,(0,0),(.6,1.04),2.6,6,.30,.68,.5,.85,8,28,.5,True,.3)
    strands(420,(.32,.7),(.8,1.04),2.4,5.5,.32,.74,.5,.95,9,30,.45,False,.3)
    strands(170,(0,0),(.4,1.0),2.4,5,.42,.92,.6,1.,9,24,.45,True,.3)
    # collarette: overlapping arcs that hop from crypt to crypt
    for k in range(3):
        L=np.zeros((H,W),np.uint8); D=L.copy()
        for i in range(60):
            a0=rng.uniform(0,W); ln=rng.uniform(60,260); x=np.linspace(a0,a0+ln,24); y=(col[(x.astype(int))%W]+rng.uniform(-.012,.02)+rng.uniform(-.02,.045)*np.sin(np.linspace(0,np.pi,24)))*H; p=np.stack([x,y],1); w=rng.uniform(3,8)
            for o in (-W,0): q=((p+[o,0])*16).round().astype(np.int32)[None]; cv2.polylines(D,q,False,255,int(w+7),cv2.LINE_AA,4); cv2.polylines(L,q,False,int(rng.uniform(70,220)),int(w),cv2.LINE_AA,4)
        L=cv2.GaussianBlur(L,(0,0),1.3).astype(np.float32)/255; D=cv2.GaussianBlur(D,(0,0),3).astype(np.float32)/255; val*=1-.35*D*(1-L); val+=(np.maximum(.62,val)-val)*L*.7; hgt+=(np.maximum(.85,hgt)-hgt)*L*.7
    # crypt floors, contraction furrows (partial concentric folds), pupil ruff, dark root
    ca=np.arange(W)[None,:]; R=r[:,None]
    fl=np.zeros((H,W),np.float32)
    for a,rr,w,l,s in C[:n]: d=(ca-a+W/2)%W-W/2; fl=np.maximum(fl,(s*np.exp(-((d/(w*.62))**2+((R-rr)/(l*.72))**2)**1.6)).astype(np.float32))
    val*=1-.45*fl; hgt*=1-.7*fl
    for k in range(6):
        c=.50+.075*k+.012*noise1(rng,W,9)+.006*noise1(rng,W,40); amp=np.clip(noise1(rng,W,7)*.8+.35,0,1); f=np.exp(-((R-c[None,:])/.011)**2)*amp; val*=(1-.30*f).astype(np.float32); hgt*=(1-.28*f).astype(np.float32); f2=np.exp(-((R-c[None,:]-.02)/.012)**2)*amp; val*=(1+.12*f2).astype(np.float32); hgt+=(.06*f2).astype(np.float32)
    bead=.5+.5*np.sin(ca*2*np.pi*58/W+3.*noise1(rng,W,30)[None,:]); ruff=.018+.006*bead; k=sm(ruff*1.6,ruff*.8,R); val=val*(1-k)+.05*k; hgt=hgt*(1-k)+(.35+.35*bead)*k
    fine=noise2(rng,H,W,90,900,2)-.5; big=noise2(rng,H,W,5,44,3)-.5; val=val*(1+.35*fine)*(1+1.0*big)*(1+.75*(noise2(rng,H,W,2,96,3)-.5)+.55*(noise2(rng,H,W,2,260,2)-.5)); val*=1-.55*sm(.88,1.,R); hgt*=1-.35*sm(.9,1.,R)
    zone=sm(-.05,.24,R-col[None,:]-.16*(noise2(rng,H,W,6,60,4)-.5))*.8+.2*noise2(rng,H,W,5,26,4); zone=zone+.25*(noise2(rng,H,W,8,34,3)-.5)
    # to a disc: texture radius .25 is the pupil edge, 1 the root
    N=2048; y,x=np.mgrid[0:N,0:N].astype(np.float32); x=(x+.5)/N*2-1; y=(y+.5)/N*2-1; q=np.hypot(x,y); t=(q-.25)/.75; an=(np.arctan2(y,x)/(2*np.pi))%1
    P=np.stack([val,hgt,zone],2).astype(np.float32); P=np.concatenate([P[:,-2:],P,P[:,:2]],1); o=cv2.remap(P,(an*W+1.5).astype(np.float32),np.clip(t*H-.5,0,H-1).astype(np.float32),cv2.INTER_LINEAR)
    s=.985; o[...,0]=np.where(t<0,.05*np.exp(t*20),o[...,0]); o=cv2.resize(np.clip(o,0,1),(1024,1024),interpolation=cv2.INTER_AREA); jpg('eye_iris.jpg',o*s,93)
# ---------------------------------------------------------------- sclera
def sclera():
    rng=np.random.default_rng(5); S=2; N=2048*S; ppm=N/(2*np.radians(100)*RS)            # pixels per mm of arc
    lay=[np.zeros((N,N),np.uint8) for _ in range(3)]
    def draw(l,p,w,v):                                   # tapered polyline
        n=len(p); q=((p*ppm+N/2)*16).round().astype(np.int32); tmp=lay[l]
        for i in range(n-1):
            ww=w*(1-.75*i/n)*ppm; t=1; vv=v*(1-.55*i/n)
            if ww<1: vv*=max(ww,.25)
            c=int(255*min(1,vv)); a,b=q[i],q[i+1]; cv2.line(tmp,tuple(int(z) for z in a),tuple(int(z) for z in b),max(c,int(tmp[min(N-1,max(0,b[1]>>4)),min(N-1,max(0,b[0]>>4))])),max(1,int(round(ww))),cv2.LINE_AA,4)
    lim=RS*np.radians(26)
    def grow(p,h,w,v,left,depth,l,tort):
        P=[p.copy()]; k=0; ph=rng.uniform(0,6.28); f=rng.uniform(.5,1.3); h0=h
        while left>0 and k<260:
            k+=1; st=.16; r=np.hypot(*p); to=np.arctan2(-p[1],-p[0]); d=(to-h0+np.pi)%(2*np.pi)-np.pi; h0+=.012*d+rng.normal(0,.035); h=h0+tort*np.sin(ph+f*k*st*2.6)+rng.normal(0,.10*tort)
            if r<lim+1.2: h0+=(.10 if np.sin(h0-to)>0 else -.10)
            if r<lim: break
            p=p+st*np.array([np.cos(h),np.sin(h)]); P.append(p.copy()); left-=st
            if depth<4 and rng.random()<.030+.012*depth: s=rng.choice([-1,1]); grow(p.copy(),h0+s*rng.uniform(.35,.95),w*rng.uniform(.45,.72),v*rng.uniform(.6,.95),left*rng.uniform(.35,.9),depth+1,l,tort*rng.uniform(.9,1.3))
        if len(P)>2: draw(l,np.array(P),w,v)
    R0=RS*np.radians(92)
    def root(side,l,w,v,ln,tort):                          # most vessels enter from the corners, some from above and below
        a=(0 if side>0 else np.pi)+rng.normal(0,.42) if side else rng.uniform(0,2*np.pi); r=R0*rng.uniform(.62,1.); grow(r*np.array([np.cos(a),np.sin(a)]),a+np.pi+rng.normal(0,.3),w,v,ln,0,l,tort)
    for i in range(34): root(rng.choice([-1,1]),0,rng.uniform(.055,.13),rng.uniform(.5,1),rng.uniform(7,18),rng.uniform(.35,.8))
    for i in range(46): root(0,0,rng.uniform(.035,.08),rng.uniform(.3,.7),rng.uniform(5,14),rng.uniform(.3,.8))
    for i in range(90): root(rng.choice([-1,1]) if i%3 else 0,1,rng.uniform(.03,.06),rng.uniform(.3,.7),rng.uniform(4,12),.7)
    for i in range(24): root(0,2,rng.uniform(.18,.38),rng.uniform(.35,.8),rng.uniform(8,16),.3)
    dn=lambda a,s:cv2.resize(cv2.GaussianBlur(a,(0,0),s),(2048,2048),interpolation=cv2.INTER_AREA).astype(np.float32)/255
    fine=dn(lay[0],1.1)+.55*dn(lay[1],1.); deep=.55*dn(lay[2],14)*1.6+.8*dn(lay[0],9)+.6*dn(lay[1],7); mot=noise2(rng,2048,2048,14,14,5); deep=np.clip(deep*.75+.5*(mot-.35),0,1)
    bump=.5+.35*(noise2(rng,2048,2048,46,46,3)-.5)+.22*cv2.GaussianBlur(np.clip(fine,0,1),(0,0),2.)
    jpg('eye_sclera.jpg',np.stack([np.clip(fine,0,1),deep,np.clip(bump,0,1)],2),88)
# ---------------------------------------------------------------- light on the iris
def light():
    """Traces a parallel beam through the cornea (n = 1.336) onto the iris disc. Value = irradiance there / irradiance across the beam, stored as sqrt(v/6)."""
    n,S=64,32; out=np.zeros((4*n,8*n),np.float32); rng=np.random.default_rng(1); rim=np.sqrt(RC**2-(ZI+.25-ZC)**2); zr=ZI+.25
    for s in range(S):
        th=np.radians(100*s/(S-1)); L=np.array([np.sin(th),0,np.cos(th)]); M=1500000; r=RC*1.0*np.sqrt(rng.random(M)); a=rng.random(M)*2*np.pi; u=np.array([np.cos(th),0,-np.sin(th)]); w=np.array([0,1,0.]); area=np.pi*RC**2
        o=np.array([0,0,ZC])+(r*np.cos(a))[:,None]*u+(r*np.sin(a))[:,None]*w; h=np.sqrt(np.maximum(RC**2-r*r,0)); p=o+h[:,None]*L; k=p[:,2]>zr; p=p[k]            # first hit of the corneal sphere, only the exposed cap
        N=(p-[0,0,ZC])/RC; c=(N@L); e=1/1.336; ct=np.sqrt(1-e*e*(1-c*c)); d=-e*L+(e*c-ct)[:,None]*N; F=.021+.979*(1-c)**5; t=(ZI-p[:,2])/d[:,2]; q=p+t[:,None]*d; g=(d[:,2]<-1e-3)&(np.hypot(q[:,0],q[:,1])<RI*1.08)
        H,_,_=np.histogram2d(q[g,1],q[g,0],bins=n,range=[[-RI*1.08]*1+[RI*1.08]]*2,weights=(1-F[g])); cell=(2*RI*1.08/n)**2; E=H*(area/M)/cell
        # outside the disc copy the nearest inside value so filtering does not darken the rim
        y,x=np.mgrid[0:n,0:n]; x=(x+.5)/n*2-1; y=(y+.5)/n*2-1; m=(np.hypot(x,y)<.96).astype(np.float32); G=cv2.GaussianBlur((E*m).astype(np.float32),(0,0),1.1)/np.maximum(cv2.GaussianBlur(m,(0,0),1.1),1e-4)
        from scipy.ndimage import distance_transform_edt as edt
        i=edt(m<.5,return_distances=False,return_indices=True); G=G[i[0],i[1]]; out[(s//8)*n:(s//8+1)*n,(s%8)*n:(s%8+1)*n]=G
        if s%6==0: print('light %3.0f deg  mean %.2f max %.2f'%(np.degrees(th),G[m>.5].mean(),G.max()))
    Image.fromarray(np.clip(np.sqrt(out/6)*255+.5,0,255).astype(np.uint8)).save(os.path.join(T,'eye_light.png'),optimize=True)
# ---------------------------------------------------------------- mesh data
def load():
    m=json.load(open(os.path.join(A,'human.json'))); b=open(os.path.join(A,'human.bin'),'rb').read(); o={}
    for k,a in m['arrays'].items():
        r=np.frombuffer(b,dtype=a['dtype'],count=int(np.prod(a['shape'])),offset=a['off']).reshape(a['shape']); o[k]=r*a['scale'] if a.get('scale') else r
    return m,o
def data():
    m,a=load(); P=a['base'].astype(float); g=a['rGeo'].astype(int); reg=a['region']; mir=a['mirror'].astype(int); tri=g[a['idx_skinHead']].reshape(-1,3); Q=np.stack([tri[0::2,0],tri[0::2,1],tri[0::2,2],tri[1::2,2]],1)
    adj=defaultdict(set); eq=defaultdict(list)
    for qi,q in enumerate(Q.tolist()):
        for i in range(4): x,y=q[i],q[(i+1)%4]; adj[x].add(y); adj[y].add(x); eq[(min(x,y),max(x,y))].append(q)
    def loop(S):
        S=set(S); L=[min(S)]; seen=set(L)
        while (n:=[v for v in sorted(adj[L[-1]]) if v in S and v not in seen]): L.append(n[0]); seen.add(n[0])
        assert len(L)==len(S); return L
    def ring(L,inside):                                    # the next edge loop on the side that is not in `inside`
        n=len(L); o=[None]*n
        for i in range(n):
            x,y=L[i],L[(i+1)%n]
            for q in eq[(min(x,y),max(x,y))]:
                ix,iy=q.index(x),q.index(y); s=(iy-ix)%4; p,r=q[(ix-s)%4],q[(iy+s)%4]
                if not inside(p) and not inside(r): o[i]=p; o[(i+1)%n]=r
        assert None not in o; return o
    out={}
    sock=reg[:,3]>127; C=np.array(m['eyes'][0][:3]); L=loop([v for v in np.where(sock)[0] if P[v,0]>0 and any(not sock[n] for n in adj[v])])
    # walk from the inner corner over the upper lid
    p=(P[L]-C)*1e3; i0=int(np.argmin(p[:,0])); L=L[i0:]+L[:i0]
    if P[L[4],1]<P[L[-4],1]: L=[L[0]]+L[:0:-1]
    o1=ring(L,lambda v:sock[v] and v not in L or v in L); s1=set(L)|set(o1); inn=set(ring(L,lambda v:v in s1)); o2=ring(o1,lambda v:v in s1); o3=ring(o2,lambda v:v in s1|set(o2))
    if np.linalg.norm(P[o1]-C,axis=1).mean()<np.linalg.norm(P[list(inn)]-C,axis=1).mean(): raise SystemExit('lid rings are inside out')
    lat=int(np.argmax((P[L]-C)[:,0])); out['lidL']={'loop':[L,o1,o2,o3],'outer':lat}; out['lidR']={'loop':[[int(mir[v]) for v in r] for r in (L,o1,o2,o3)],'outer':lat}
    ms=reg[:,2]>127; M=loop([v for v in np.where(ms)[0] if any(not ms[n] for n in adj[v])]); i0=int(np.argmin(P[M][:,0])); M=M[i0:]+M[:i0]
    if P[M[6],1]<P[M[-6],1]: M=[M[0]]+M[:0:-1]
    l1=ring(M,lambda v:ms[v]); l2=ring(l1,lambda v:v in set(M)|set(l1)); l3=ring(l2,lambda v:v in set(M)|set(l1)|set(l2)); out['lips']={'loop':[M,l1,l2,l3],'outer':int(np.argmax(P[M][:,0]))}
    print('lips',len(M),'ring z',[round(float(P[r][:,2].max()*1e3),1) for r in (M,l1,l2,l3)])
    json.dump(out,open(os.path.join(T,'eye_data.json'),'w'),default=int,separators=(',',':'))
    # ---- teeth
    ix=a['idx_teeth'].astype(int); rv=np.unique(ix); n0,n1=rv.min(),rv.max()+1; assert n1-n0==len(rv); par=np.arange(n1)
    def find(i):
        while par[i]!=i: par[i]=par[par[i]]; i=par[i]
        return i
    for t in ix.reshape(-1,3):
        r=[find(i) for i in t]; par[r[1]]=r[0]; par[find(r[2])]=r[0]
    comp=np.array([find(i) for i in rv]); geo=g[rv]; X=P[geo]*1e3; gum=reg[geo,5]>127; tooth=reg[geo,4]>127
    ids=np.unique(comp); K=np.zeros((len(rv),7),np.float32); k=0; teeth=[]
    for c in ids:
        s=comp==c
        if (tooth[s]).all(): teeth.append(c)
    up=lambda s:X[s][:,1].mean()>1533.5
    allT=np.isin(comp,teeth); gumv=np.where(~allT)[0]
    teeth.sort(key=lambda c:(not up(comp==c),X[comp==c][:,0].mean())); print('teeth',len(teeth))
    for j,c in enumerate(teeth):
        s=np.where(comp==c)[0]; q=X[s]; b=q[gum[s]]; u=1 if up(s) else -1; d=np.linalg.norm(q[:,None]-b[None],axis=2).min(1); ce=b.mean(0); tip=q[np.argsort(q[:,1]*u)[:max(3,len(q)//10)]].mean(0); ax=(tip-ce)/np.linalg.norm(tip-ce); hh=(q-ce)@ax
        h=d/(d+np.maximum(hh.max()-hh,0)*.9+1e-3); r=q.mean(0); tan=np.array([-(r[2]-85),0,r[0]]) if abs(r[0])>1 else np.array([1.,0,0]); tan=np.array([r[2]-88,0,-r[0]]); tan/=np.linalg.norm(tan); uu=(q-r)@tan; uu/=np.abs(uu).max()
        K[s,0]=d; K[s,1]=h; K[s,2]=uu; K[s,4]=j; K[s,5]=1; K[s,6]=(hh.max()-hh)/(hh.max()-hh.min())
    tv=X[allT]; tj=X[allT][:,1]>1533.5
    for i in gumv: K[i,0]=np.linalg.norm(tv-X[i],axis=1).min(); K[i,4]=X[i,1]>1533.5
    # occlusion of each vertex by its own jaw
    ti=ix.reshape(-1,3)-n0; N=np.zeros((len(rv),3)); fn=np.cross(X[ti[:,1]]-X[ti[:,0]],X[ti[:,2]]-X[ti[:,0]])
    gn=defaultdict(lambda:np.zeros(3))
    for t,f in zip(ti,fn):
        for i in t: gn[geo[i]]+=f
    N=np.array([gn[v] for v in geo]); N/=np.linalg.norm(N,axis=1)[:,None]+1e-9; rng=np.random.default_rng(3); V0=X[ti[:,0]];E1=X[ti[:,1]]-V0;E2=X[ti[:,2]]-V0; upT=X[ti][:,:,1].mean(1)>1533.5; S=48; D=rng.normal(size=(S,3)); D/=np.linalg.norm(D,axis=1)[:,None]
    ao=np.zeros(len(rv)); ju=np.array([X[i,1]>1533.5 for i in range(len(rv))])
    for jaw in (True,False):
        f=upT==jaw; v0,e1,e2=V0[f],E1[f],E2[f]; vi=np.where(ju==jaw)[0]
        for d in D:
            h=np.cross(d,e2); de=(e1*h).sum(1); ok=np.abs(de)>1e-9; inv=np.where(ok,1/np.where(ok,de,1),0)
            for c in np.array_split(vi,8):
                w=N[c]@d; dd=np.where(w>0,1.,-1.)            # flip rays into the hemisphere of each vertex
                o=X[c]+N[c]*.08; s=o[:,None]-v0[None]; uu=(s*h).sum(2)*inv; q=np.cross(s,e1[None]); vv=(q@d)*inv; t=(q*e2[None]).sum(2)*inv; hit=((uu>=0)&(vv>=0)&(uu+vv<=1)&(t*dd[:,None]>.02)&(t*dd[:,None]<14)).any(1); ao[c]+=np.abs(w)*(~hit)
    wsum=np.abs(N@D.T).sum(1); K[:,3]=ao/wsum; print('teeth ao',K[allT,3].min(),K[allT,3].mean(),'gum',K[gumv,3].mean())
    K.astype(np.float32).tofile(os.path.join(T,'mouth_teeth.bin'))
# ---------------------------------------------------------------- mouth detail tile
def detail():
    rng=np.random.default_rng(9); n=512; en=.55*noise2(rng,n,n,64,10,3)+.45*noise2(rng,n,n,14,14,4)
    def bumps(cnt,r0,r1):                                    # tileable field of domes
        o=np.zeros((n,n),np.float32); y,x=np.mgrid[0:n,0:n]
        for _ in range(cnt):
            cx,cy,r=rng.uniform(0,n),rng.uniform(0,n),rng.uniform(r0,r1); w=int(r*2)+2; ys=(np.arange(int(cy)-w,int(cy)+w+1)); xs=(np.arange(int(cx)-w,int(cx)+w+1)); d=np.exp(-(((xs[None]-cx)**2+(ys[:,None]-cy)**2)/(r*r))); I=np.ix_(ys%n,xs%n); o[I]=np.maximum(o[I],d*rng.uniform(.6,1))
        return o
    gu=1-.8*bumps(900,3,6); gu=.7*gu+.3*noise2(rng,n,n,20,20,3); to=bumps(2600,2.6,4.6)*.85+.15*noise2(rng,n,n,40,40,2); to=np.maximum(to,bumps(46,6,9))
    jpg('mouth_detail.jpg',np.stack([en,gu,to],2),88)
if __name__=='__main__':
    for f in sys.argv[1:] or ['iris','sclera','light','data','detail']: globals()[f]()
