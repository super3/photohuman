"""Builds both rows of teeth with their gums, from code only, on the jaws of the GNM mesh in assets/human.* : GNM's own teeth are few-sided, taper towards each other and leave
gaps, and its identity shapes move every tooth for itself. These rows are one piece: neighbours share their contact, the gum fills the rest, and a person bends the whole row.
   python3 tools/bake_teeth.py        (about a minute on one core; needs numpy and scipy)
   assets/tex/mouth_teeth.bin   see pack() for the layout; read by src/materials/mouth.js
Everything is laid out along the arch first: s = millimetres along the row from the middle (+ = the person's left), h = height from the biting edge of the middle teeth towards the gum,
f = outwards from the line of the contacts. Then it is bent onto the arch, which was fitted to GNM's teeth."""
import os, sys, json, numpy as np
from scipy.interpolate import PchipInterpolator as Curve
from scipy.ndimage import gaussian_filter, distance_transform_edt
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets'); T=os.path.join(A,'tex')
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1)); mix=lambda a,b,t:a+(b-a)*t
# ---------------------------------------------------------------- the teeth, from the middle outwards. All mm.
#  w width | e biting edge | g gum line at its highest | c1,c2 contact with the next tooth from..to | cm,cd rounding of the mesial and distal corner: width left at the edge | n width at the gum
#  F, L how far the outer and inner face stand out, at the share of the way from the edge to the gum line in FT | q how square the outer face is (at the contacts, at the gum) | cusp: heights below the edge, see edge()
FT=[0,.05,.16,.34,.6,.82,1,1.3]
UPPER=dict(sign=1,mid=(1.2,5.5),teeth=[
 dict(k='I', w=8.5, e=0.0,g=10.4,c1=2.1,c2=5.3,cm=.90,cd=.80,n=.80,F=[.35,.85,1.3,1.62,1.7,1.35,.80,.2],L=[.55,.80,1.05,1.7,3.0,4.6,5.0,4.8],q=(3.5,2.4),cusp=(.02,.22)),
 dict(k='I', w=6.7, e=0.55,g=9.4,c1=2.9,c2=5.2,cm=.86,cd=.70,n=.76,F=[.30,.75,1.15,1.42,1.5,1.2,.65,.1],L=[.50,.75,1.0,1.6,2.8,4.2,4.6,4.4],q=(3.2,2.3),cusp=(.05,.35)),
 dict(k='C', w=7.6, e=0.05,g=10.6,c1=3.3,c2=5.0,cm=.66,cd=.58,n=.76,F=[.25,.80,1.45,2.05,2.3,1.95,1.3,.6],L=[.45,.85,1.5,2.6,4.2,5.4,5.7,5.4],q=(2.5,2.2),cusp=(1.1,1.45)),
 dict(k='P', w=7.0, e=0.8,g=9.3,c1=3.2,c2=4.8,cm=.74,cd=.74,n=.76,F=[1.3,1.9,2.5,2.95,3.05,2.7,2.2,1.6],L=[4.4,4.9,5.3,5.6,5.7,5.5,5.2,4.8],q=(2.6,2.3),cusp=(1.25,1.25,.5)),
 dict(k='P', w=6.8, e=0.95,g=9.0,c1=3.2,c2=4.7,cm=.76,cd=.76,n=.78,F=[1.3,1.9,2.5,2.9,3.0,2.7,2.2,1.6],L=[4.5,5.0,5.4,5.7,5.8,5.6,5.3,4.9],q=(2.7,2.3),cusp=(1.1,1.1,.3)),
 dict(k='M', w=10.2,e=1.2,g=8.8,c1=3.3,c2=4.8,cm=.88,cd=.86,n=.84,F=[2.2,2.9,3.5,3.95,4.1,3.8,3.2,2.6],L=[5.4,6.0,6.4,6.7,6.8,6.6,6.3,5.8],q=(3.3,2.6),cusp=(1.1,1.2,.3)),
 dict(k='M', w=9.6, e=1.8,g=8.8,c1=3.5,c2=5.0,cm=.86,cd=.82,n=.84,F=[2.0,2.7,3.3,3.75,3.9,3.6,3.0,2.4],L=[5.4,6.0,6.4,6.7,6.8,6.6,6.3,5.8],q=(3.1,2.6),cusp=(1.1,1.2,.4))])
LOWER=dict(sign=-1,mid=(.8,5.0),teeth=[
 dict(k='I', w=5.3, e=0.05,g=8.6,c1=1.0,c2=5.0,cm=.93,cd=.91,n=.74,F=[.30,.65,.95,1.15,1.3,1.2,.8,.2],L=[.45,.70,.95,1.5,2.6,4.0,4.6,4.6],q=(3.0,2.2),cusp=(.03,.08)),
 dict(k='I', w=5.9, e=0.0,g=8.8,c1=1.4,c2=5.0,cm=.92,cd=.84,n=.73,F=[.30,.65,.95,1.2,1.35,1.25,.85,.2],L=[.45,.70,.95,1.5,2.6,4.0,4.6,4.6],q=(3.0,2.2),cusp=(.03,.18)),
 dict(k='C', w=6.9, e=-.45,g=9.6,c1=2.0,c2=4.7,cm=.72,cd=.60,n=.80,F=[.20,.70,1.25,1.75,2.0,1.85,1.35,.7],L=[.45,.80,1.35,2.3,3.8,5.0,5.4,5.2],q=(2.5,2.2),cusp=(.9,1.35)),
 dict(k='P', w=7.0, e=-.1,g=8.0,c1=2.2,c2=4.4,cm=.74,cd=.72,n=.76,F=[.9,1.5,2.15,2.75,3.0,2.8,2.3,1.6],L=[3.1,3.6,4.0,4.3,4.5,4.4,4.2,4.0],q=(2.5,2.3),cusp=(1.2,1.2,1.3)),
 dict(k='P', w=7.1, e=.35,g=7.8,c1=2.2,c2=4.3,cm=.80,cd=.78,n=.79,F=[1.0,1.6,2.25,2.8,3.05,2.8,2.3,1.6],L=[3.6,4.1,4.5,4.8,5.0,4.9,4.7,4.5],q=(2.7,2.3),cusp=(1.0,1.0,.6)),
 dict(k='M', w=11.0,e=.3,g=7.5,c1=2.0,c2=4.2,cm=.88,cd=.88,n=.85,F=[1.5,2.2,3.0,3.7,4.0,3.8,3.3,2.7],L=[4.3,4.9,5.3,5.6,5.8,5.7,5.4,5.0],q=(3.4,2.6),cusp=(1.0,1.0,.2)),
 dict(k='M', w=10.4,e=-.3,g=7.0,c1=1.6,c2=3.8,cm=.87,cd=.85,n=.85,F=[1.4,2.1,2.9,3.6,3.9,3.7,3.2,2.6],L=[4.3,4.9,5.3,5.6,5.8,5.7,5.4,5.0],q=(3.3,2.6),cusp=(1.0,1.0,.2))])
PLANE={1:1532.3,-1:1532.0}; Z0=100.                                    # height of the biting edges, centre of the arch
lean=lambda s,h:-np.maximum(h-3,0)**1.3*mix(.082,.03,ss(18,36,np.abs(s)))              # front teeth stand out at the edge, not at the gum: outwards by height
# ---------------------------------------------------------------- GNM: jaws, arch, outline of the gums
def gnm():
    m=json.load(open(os.path.join(A,'human.json'))); b=open(os.path.join(A,'human.bin'),'rb').read(); a={}
    for k in ('base','region','rGeo','idx_teeth'): d=m['arrays'][k]; a[k]=np.frombuffer(b,d['dtype'],int(np.prod(d['shape'])),d['off']).reshape(d['shape'])
    P=a['base'].astype(float)*1e3; F=a['rGeo'].astype(int)[a['idx_teeth'].astype(int)].reshape(-1,3); par=np.arange(F.max()+1)
    while True:                                             # the two jaws are the two connected parts
        q=par.copy(); lo=par[F].min(1); [np.minimum.at(q,F[:,k],lo) for k in range(3)]; q=q[q]
        if (q==par).all(): break
        par=q
    c=par[F[:,0]]; u=np.unique(c); assert len(u)==2; u=sorted(u,key=lambda i:-P[F[c==i]][...,1].mean()); return P,{1:F[c==u[0]],-1:F[c==u[1]]},a['region'].reshape(-1,8)
def dense(P,F,n):                                           # points all over the triangles
    return np.concatenate([P[F[:,0]]*(i/n)+P[F[:,1]]*(j/n)+P[F[:,2]]*(1-(i+j)/n) for i in range(n+1) for j in range(n+1-i)])
class Arch:
    """Line of the outer faces of GNM's teeth as r(angle) around Z0, left and right averaged, shifted inwards to the contacts."""
    def __init__(s,P,F,reg,sign,depth):
        q=dense(P,F[(reg[F,4]>127).all(1)],8); h=(q[:,1]-PLANE[sign])*sign; q=q[(h>1.5)&(h<5)]; a=np.abs(np.arctan2(q[:,0],q[:,2]-Z0)); r=np.hypot(q[:,0],q[:,2]-Z0); b=(a/.06).astype(int); k=[i for i in range(32) if (b==i).sum()>5]
        am=np.array([(i+.5)*.06 for i in k]); rm=np.array([np.quantile(r[b==i],.995) for i in k]); B=lambda p:np.stack([p**e for e in (0,2,4,6,8)],1); w=np.ones(len(k))
        for _ in range(12): co=np.linalg.lstsq(B(am)*w[:,None],rm*w,rcond=None)[0]; w=np.where(rm>B(am)@co,1.,.35)      # gaps between the teeth pull less than the teeth
        a=np.linspace(0,2.1,3000); r=B(a)@co; x,z=r*np.sin(a),Z0+r*np.cos(a); n=lambda x,z:(lambda d:np.stack([d[1],-d[0]])/np.hypot(*d))(np.stack([np.gradient(x),-np.gradient(z)])[::-1]*np.array([[-1],[1]]))
        t=np.stack([np.gradient(x),np.gradient(z)]); t/=np.hypot(*t); l=np.concatenate([[0],np.cumsum(np.hypot(np.diff(x),np.diff(z)))]); d=gaussian_filter(np.interp(np.linspace(0,l[-1],3000),*depth),3.5/l[-1]*3000,mode='mirror'); d=np.interp(l,np.linspace(0,l[-1],3000),d); x,z=x+t[1]*d,z-t[0]*d; l=np.concatenate([[0],np.cumsum(np.hypot(np.diff(x),np.diff(z)))])
        t=np.stack([np.gradient(x),np.gradient(z)]); t/=np.hypot(*t); s.l,s.x,s.z,s.tx,s.tz=l,x,z,t[0],t[1]
    def __call__(s,S,f):                                    # along the row, outwards -> x, z
        g=np.sign(S)+(S==0); q=np.abs(S); i=lambda v:np.interp(q,s.l,v); tx,tz=i(s.tx),i(s.tz); return g*(i(s.x)-tz*f),i(s.z)+tx*f
    def back(s,x,z):                                        # x, z -> along the row, outwards
        from scipy.spatial import cKDTree
        i=cKDTree(np.stack([s.x,s.z],1)).query(np.stack([np.abs(x),z],1))[1]; dx,dz=np.abs(x)-s.x[i],z-s.z[i]; return (s.l[i]+dx*s.tx[i]+dz*s.tz[i])*np.sign(x),-dx*s.tz[i]+dz*s.tx[i]
# ---------------------------------------------------------------- shapes
def row(J,rng):
    """Teeth of both sides in order, each with its place, its contacts and a little character of its own."""
    o=[]
    for side in (-1,1):
        at=0; c=J['mid']
        for i,t in enumerate(J['teeth']):
            t=dict(t); own=rng.normal(size=6); t.update(side=side,i=i,a=at,b=at+t['w'],ma=c,mb=(t['c1'],t['c2']),dh=own[0]*.09*(i>0)+own[5]*.03,out=own[1]*.10,turn=own[2]*.022,hue=own[3],zen=.10+.03*own[4]); c=t['mb']; at=t['b']; o.append(t)
    return o
def half(t,h,u):
    """Half width (share of the full one) at height h: whole along the contact, rounded towards the edge, narrower at the gum. u<0 mesial."""
    d=u>0; c1=np.where(d,t['mb'][0],t['ma'][0]); c2=np.where(d,t['mb'][1],t['ma'][1]); w0=np.where(d,t['cd'],t['cm']); e=t['e']; k=np.clip((c1-h)/(c1-e),0,1); p=2.6 if t['k']=='I' else 2.0
    return (1-(1-w0)*k**p)*(1-(1-t['n'])*np.clip((h-c2)/(t['g']-c2),0,1.35)**1.5)
def gumline(t,u,inner=False):
    """Height of the gum edge across the tooth: highest a little behind the middle, down to the contacts at the sides."""
    a=np.abs(u-t['zen']*(1-u*u)); p=dict(I=3.6,C=3.6,P=4.,M=3.2)[t['k']]; a=a*(1-.25*a*(1-a)); q=np.where(u>0,t['mb'][1],t['ma'][1])-.15; return q+(t['g']-q)*np.where(inner,.6 if t['k'] in 'IC' else .85,1)*(1-np.clip(a,0,1)**p)
def edge(t,u,inner):
    """How far the edge lies above its lowest point: rounded corners, one cusp, or two."""
    c=t['cusp']; d=np.where(u>0,c[1],c[0]); k=t['k']
    if k=='I': return d*np.abs(u)**2.5+np.where(u>0,.75,.5)*np.abs(u)**(8 if t['w']>6 else 9)*(1 if t['w']>6 else .75)
    if k=='C': return d*(np.sqrt((u+.06)**2+.09)-.3)/.8+.4*np.abs(u)**8
    if k=='P': return np.where(inner,c[2],0)+(d-np.where(inner,c[2],0)*.6)*(np.sqrt(u*u+.1)-.316)/.733+.3*np.abs(u)**8
    v=np.abs(np.abs(u+.04)-.46)/.5; return np.where(inner,c[2],0)+d*np.minimum(v,1)**1.6*np.where(np.abs(u)<.46,.5,1)
def face(t,h,u,inner,swell=True):
    """Outer (f>0) or inner face at height h for a point u = -1..1 of the full width."""
    k=(h-t['e'])/(t['g']-t['e']); F=Curve(FT,t['L' if inner else 'F'],extrapolate=True)(np.clip(k,0,1.6)); w=half(t,h,u); q=mix(t['q'][0],t['q'][1],ss(.45,1,k)) if not inner else mix(2.1,2.0,ss(0,1,k)); x=np.clip(np.abs(u)/w,0,1); y=F*(1-x**q)**(1/q)
    if not inner and t['k']=='I': y=y-.045*(np.cos((u+.05)*7.5)-.2)*ss(.95,.3,k)*(1-x**4)                      # faint lobes down the front of the incisors
    return y
def tooth(t,fine):
    """Rings from the edge up to just under the gum, closed by a cap with the cusps. Returns s,h,f, attributes, triangles."""
    nf,ni=fine; th=np.concatenate([np.linspace(0,np.pi,nf),np.linspace(np.pi,2*np.pi,ni+2)[1:-1]]); inner=np.arange(len(th))>=nf
    # angles spread evenly over the outline of a middle section, closer at the turn towards the neighbour
    def spread(n,q,D):
        a=np.linspace(0,np.pi,2001); X=np.sign(np.cos(a))*np.abs(np.cos(a))**(2/q)*t['w']/2; Y=np.abs(np.sin(a))**(2/q)*D; l=np.concatenate([[0],np.cumsum(np.hypot(np.diff(X),np.diff(Y))*(1+1.6*np.abs(X[1:]/t['w']*2)**6))]); return np.interp(np.linspace(0,l[-1],n),l,a)
    th[:nf]=spread(nf,t['q'][0],t['F'][3]); th[nf:]=np.pi+spread(ni+2,2.1,t['L'][3])[1:-1]
    P=len(th); lv=np.array([0,.012,.04,.09,.17,.28,.41,.54,.67,.79,.89,.96,1.]) if t['k']!='M' else np.array([0,.03,.09,.19,.32,.48,.65,.8,.92,1.]); S,H_,F_,Kp=[],[],[],[]; r=.55 if t['k'] in 'IC' else 1.0; W=t['w']/2
    c0=np.cos(th); q0=np.where(inner,2.1,t['q'][0]); ux=np.sign(c0)*np.abs(c0)**(2/q0)
    for l in lv:
        g=gumline(t,ux); hh=t['e']+edge(t,ux,inner); h=hh+(g+1.-hh)*l; k=(h-t['e'])/(t['g']-t['e']); w=half(t,np.maximum(h-edge(t,ux,inner)*(1-l)**2,t['e']),ux); q=np.where(inner,2.05,mix(t['q'][0],t['q'][1],ss(.45,1,k))); x=np.sign(c0)*np.abs(c0)**(2/q)*w
        s=np.where(inner,-1,1)*np.maximum(np.where(inner,face(t,h,x*.9999,True),face(t,h,x*.9999,False)),0)*(np.abs(np.sin(th))>1e-6); S.append(x); F_.append(s); H_.append(h); Kp.append(g)
    S,H_,F_,Kp=[np.array(v) for v in (S,H_,F_,Kp)]; n=len(lv); tri=[]
    for j in range(n-1):
        for i in range(P): a,b=j*P+i,j*P+(i+1)%P; tri+=[(a,b,a+P),(b,b+P,a+P)]
    v=[S.ravel(),H_.ravel(),F_.ravel(),Kp.ravel()]; m=F_[0].mean() if t['k'] in 'IC' else (F_[0].max()+F_[0].min())/2; rings=dict(P=[.84,.5],M=[.86,.6,.3]).get(t['k'],[]); base=0; depth=dict(P=1.5,M=1.3).get(t['k'],0)
    for q in rings:
        i0=len(v[0]); sq=S[0]*q; fq=m+(F_[0]-m)*q; hq=mix(H_[0].mean()+depth,H_[0],q**2)
        for c,x in zip(range(4),(sq,hq,fq,Kp[0])): v[c]=np.concatenate([v[c],x])
        for i in range(P): a,b=base+i,base+(i+1)%P; c,d=i0+i,i0+(i+1)%P; tri+=[(b,a,c),(d,b,c)]
        base=i0
    i0=len(v[0]); mid=np.array([0]) if rings else None
    if rings:
        v=[np.append(v[0],0),np.append(v[1],H_[0].mean()+depth),np.append(v[2],m),np.append(v[3],Kp[0].mean())]; tri+=[(base+(i+1)%P,base+i,i0) for i in range(P)]
    else:                                                   # a thin edge: bridge outer to inner side
        o=list(range(nf)); q=[0]+list(range(P-1,nf-1,-1))+[nf-1]; i=j=0
        while i<len(o)-1 or j<len(q)-1:
            if j==len(q)-1 or (i<len(o)-1 and S[0][o[i+1]]>=S[0][q[j+1]]): tri.append((o[i+1],o[i],q[j])); i+=1
            else: tri.append((q[j+1],o[i],q[j])); j+=1
        tri=[x for x in tri if len(set(x))==3]
    S,H_,F_,Kp=v; k=np.clip((Kp-H_)/(Kp-t['e']),0,1); at=np.stack([Kp-H_,k,S,np.full(len(S),t['id']),np.ones(len(S))],1)
    F_=F_+t['out']*(1-np.abs(S)**3)+S*W*t['turn']*(1-np.abs(S)**6); H_=H_+t['dh']*np.clip(1-(H_-t['e'])/(t['g']-t['e']),0,1); s=(t['a']+t['b'])/2+S*W*1.004; tri=np.array(tri); return s*t['side'],H_,F_,at,tri if t['side']>0 else tri[:,::-1]
# ---------------------------------------------------------------- the gums
def field(x,y,v,x0,y0,n,m,step,how,blur):                   # scattered points -> smooth grid without holes
    i=np.clip(((x-x0)/step).astype(int),0,n-1); j=np.clip(((y-y0)/step).astype(int),0,m-1); g=np.full((n,m),np.nan)
    if how=='max': g=np.full((n,m),-1e9); np.maximum.at(g,(i,j),v); g[g<-1e8]=np.nan
    else: s=np.zeros((n,m)); c=np.zeros((n,m)); np.add.at(s,(i,j),v); np.add.at(c,(i,j),1); g=np.where(c>0,s/np.maximum(c,1),np.nan)
    k=distance_transform_edt(np.isnan(g),return_distances=False,return_indices=True); g=gaussian_filter(g[tuple(k)],blur,mode='nearest')
    def at(a,b):
        a,b=np.clip((a-x0)/step-.5,0,n-1.001),np.clip((b-y0)/step-.5,0,m-1.001); i,j=a.astype(int),b.astype(int); a,b=a-i,b-j; return (g[i,j]*(1-b)+g[i,j+1]*b)*(1-a)+(g[i+1,j]*(1-b)+g[i+1,j+1]*b)*a
    return at
OUT=[(0.,-.18),(-.03,.10),(.08,.24),(.32,.34),(.9,.40),(2.,.42),(3.6,.42),(6.,.42),(11.,.42)]    # rows of the outer gum: mm past its edge, mm in front of the tooth
INN=[(0.,-.18),(-.03,.12),(.2,.36),(.9,.8)]
def gums(J,R,arch,P,F,reg,nid):
    sg=J['sign']; G=F[(reg[F,5]>127).all(1)&(reg[F,4]<=127).any(1)]; q=dense(P,G,7); s,f=arch.back(q[:,0],q[:,2]); h=(q[:,1]-PLANE[sg])*sg; o=f>-1; env=field(s[o],h[o],f[o],-70,-4,280,60,.5,'max',(7,2)); o=f<-2
    pal=field(np.abs(q[o,0]),q[o,2],h[o],0,70,100,150,.5,'mean',3); top=h.max()
    # columns: tooth and place across it, one contact shared by two teeth, from right to left
    col=[]
    for t in R:
        u=np.array([-.95,-.87,-.74,-.5,-.25,0,.25,.5,.74,.87,.95,1]) if t['i']<4 else np.array([-.92,-.74,-.4,0,.4,.74,.92,1]); col+=[(t['side']*((t['a']+t['b'])/2+x*t['w']/2),t,x) for x in ([-1,*u] if t['i']==0 and t['side']>0 else u)]
    col.sort(key=lambda c:c[0]); S=np.array([c[0] for c in col]); col=[c[1:] for c in col]
    n=len(S); pad=[1.2,3,6,10]; wd=np.gradient(S)
    def blur(v,mm): K=np.exp(-.5*((S[:,None]-S)/mm)**2)*wd; return v@(K/K.sum(1)[:,None]).T
    def shape(rows,inner):                                  # the gum follows the tooth at its edge; between two teeth it fills the groove
        H_=np.zeros((len(rows),n)); F_=np.zeros((len(rows),n)); g=-1 if inner else 1
        for c,(t,u) in enumerate(col):
            h0=gumline(t,np.array(u),inner); v=np.array(np.clip(u,-.8,.8)); m=ss(.74,1,abs(u))
            for r,(d,off) in enumerate(rows):
                h=h0+min(d,.4); H_[r,c]=h0+d; F_[r,c]=face(t,h,v*half(t,np.array(h),v),inner)+g*(t['out']*(1-abs(v)**3)+v*t['w']/2*t['turn'])+off*(1-.5*m)-m*(1.5 if inner else .62)*(1-ss(0,3,d))-.1*m*(d==0)
        near=np.array([ss(.5 if inner else .7,1,abs(u)) for t,u in col]); F_=np.stack([mix(f,blur(f,.9 if inner else .35+.45*d),near if inner else np.maximum(near,ss(.3,2.,d))) for f,(d,o) in zip(F_,rows)]); return H_,F_+g*lean(S[None],np.minimum(H_,12))
    Ho,Fo=shape(OUT,False); d=np.array([r[0] for r in OUT])[:,None]; E=env(np.broadcast_to(S,Ho.shape),np.maximum(Ho,max(t['g'] for t in R)+1)); w=ss(.6,5.,d); Fo=mix(Fo,E,w); Fo=np.stack([mix(f,blur(f,min(.3+.7*o[0],2.8)),ss(.25,1.4,o[0])) for f,o in zip(Fo,OUT)]); Ho=np.minimum(mix(Ho,d+np.mean([t['g'] for t in R])-.6,ss(1,6,d)),top-.2)
    Hi,Fi=shape(INN,True); x,z=arch(np.broadcast_to(S,Hi.shape),-Fi); rows=[(x,Hi,z)]; b=Fi[-1]; hb=Hi[-1]
    for e,k in ((1.6,1.3),(4.5,3)):
        b=blur(b,k); hb=blur(hb,k); x,z=arch(S,-(b+e)); h=mix(hb+e*.8,pal(np.abs(x),z),ss(0,4.5,e)); rows.append((x[None],h[None],z[None]))
    x0,z0=rows[-1][0][0],rows[-1][2][0]; zt=np.minimum(z0,z0*0+116.)
    for e in (.45,1.): x,z=x0*(1-e),mix(z0,zt,e**.7); rows.append((x[None],pal(np.abs(x),z)[None],z[None]))
    xo,zo=arch(np.broadcast_to(S,Fo.shape),Fo); outer=np.stack([xo,Ho,zo],-1); inner=np.stack([np.concatenate([r[i] for r in rows]) for i in range(3)],-1)
    # behind the last tooth the ridge closes: both sides run together
    def close(M,first):
        o=[]
        for side in (0,-1):
            e=M[:,side]; L=[]
            for p in pad: t=ss(-.5,2.5,p); s_=S[side]+np.sign(S[side])*p; cx,cz=arch(np.array([s_]),np.array([0.])); bx,bz=arch(np.array([S[side]]),np.array([0.])); m=e+np.array([cx[0]-bx[0],0,cz[0]-bz[0]]); m[:first,0]=mix(m[:first,0],cx[0],t); m[:first,2]=mix(m[:first,2],cz[0],t); m[:first,1]=mix(m[:first,1],m[0,1],t); L.append(m)
            o.append(np.stack(L,1))
        return np.concatenate([o[0][:,::-1],M,o[1]],1)
    outer,inner=close(outer,3),close(inner,2); inner[-1][:,0]=0; V=[];tri=[];at=[];uv=[]; b=0; Sp=np.concatenate([S[0]-np.array(pad[::-1]),S,S[-1]+np.array(pad)])
    for M,flip in ((outer,False),(inner,True)):
        r,c=M.shape[:2]; i=(np.arange(r-1)[:,None]*c+np.arange(c-1)).ravel()+b; q=np.concatenate([np.stack([i,i+1,i+c],1),np.stack([i+1,i+c+1,i+c],1)]); tri.append(q[:,::-1] if flip else q); V.append(M.reshape(-1,3)); dd=np.concatenate([[max(x[0],0) for x in (INN if flip else OUT)],[2.5,5,8,8] if flip else []]); at.append(np.stack([np.repeat(dd,c),np.full(r*c,0.),np.zeros(r*c),np.full(r*c,float(nid)),np.zeros(r*c)],1)); uv.append(np.stack([np.tile(Sp,r),np.repeat(dd,c)*(-1 if flip else 1)],1)); b+=r*c
    V=np.concatenate(V); return V,np.concatenate(at),np.concatenate(tri),np.concatenate(uv)
# ---------------------------------------------------------------- normals, occlusion, file
def normals(V,F):
    N=np.zeros_like(V); f=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); [np.add.at(N,F[:,k],f) for k in range(3)]; return N/(np.linalg.norm(N,axis=1)[:,None]+1e-12)
def occlusion(V,N,F,rng,dirs=96,cell=.14,reach=14.):
    """Share of the sky (weighted by the angle) each point sees past its own jaw: depth maps from many sides."""
    a=np.linalg.norm(np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]),axis=1)/2; k=np.maximum((a/(cell*cell)*2.2).astype(int),1); t=np.repeat(np.arange(len(F)),k); r=np.sqrt(rng.random(len(t))); u=rng.random(len(t)); q=V[F[t,0]]*(1-r)[:,None]+V[F[t,1]]*(r*(1-u))[:,None]+V[F[t,2]]*(r*u)[:,None]
    i=np.arange(dirs)+.5; ph=np.arccos(1-2*i/dirs); g=np.pi*(1+5**.5)*i; D=np.stack([np.cos(g)*np.sin(ph),np.sin(g)*np.sin(ph),np.cos(ph)],1); s=np.zeros(len(V)); w=np.zeros(len(V)); p=V+N*.10
    for d in D:
        a=np.cross(d,[0,1,0] if abs(d[1])<.9 else [1,0,0]); a/=np.linalg.norm(a); b=np.cross(d,a); lo=np.array([(q@a).min(),(q@b).min()])-.5; at=lambda X:(((X@a-lo[0])/cell).astype(int),((X@b-lo[1])/cell).astype(int)); i,j=at(q); m=np.full((i.max()+4,j.max()+4),-1e9); z=q@d; np.maximum.at(m,(i,j),z)
        c=N@d; on=c>.02; i,j=at(p[on]); i=np.clip(i,0,m.shape[0]-1); j=np.clip(j,0,m.shape[1]-1); far=m[i,j]-p[on]@d; free=1-ss(.05,.25,far)*(far<reach+20); s[on]+=c[on]*free; w[on]+=c[on]
    return s/np.maximum(w,1e-6)
def build(seed=5):
    P,jaw,reg=gnm(); rng=np.random.default_rng(seed); out=[]; nid=0
    for J in (UPPER,LOWER):
        sg=J['sign']; arch=Arch(P,jaw[sg],reg,sg,([0,8,15,19,24,30,38,60],[1.72,1.6,1.7,2.2,2.7,3.1,4.0,4.1] if sg>0 else [1.3,1.35,1.5,1.9,2.5,3.0,3.8,3.9])); R=row(J,rng); parts=[]
        for t in sorted(R,key=lambda t:t['side']*(t['a']+1)):
            t['id']=nid; nid+=1; s,h,f,a,tri=tooth(t,(17,5) if t['i']<3 else (15,8)); x,z=arch(s,f+lean(s,h)); a[:,2]*=t['side']; parts.append((np.stack([x,h,z],1),a,tri,np.stack([s,h],1)))
        parts.append(gums(J,R,arch,P,jaw[sg],reg,30+(sg<0))); b=0; V,At,Tr,U=[],[],[],[]
        for v,a,tri,uv in parts: V.append(v); At.append(a); Tr.append(tri+b); U.append(uv); b+=len(v)
        V,At,Tr,U=[np.concatenate(k) for k in (V,At,Tr,U)]; V=V*[1,sg,1]+[0,PLANE[sg],0]; Tr=Tr if sg<0 else Tr[:,::-1]; N=normals(V,Tr); N[(np.abs(V[:,0])<1e-6)&(At[:,4]<1),0]=0; ao=occlusion(V,N,Tr,rng)
        for _ in range(4):                                  # what the gum covers takes the light of the last ring in sight, or its darkness would creep down the tooth
            hid=(At[:,4]>0)&(At[:,0]<.3); e=np.concatenate([Tr[:,[0,1]],Tr[:,[1,2]],Tr[:,[2,0]]]); e=np.concatenate([e,e[:,::-1]]); k=hid[e[:,0]]&(At[e[:,1],0]>At[e[:,0],0]+.05)&(At[e[:,1],4]>0); s_=np.zeros(len(V)); c_=np.zeros(len(V)); np.add.at(s_,e[k,0],ao[e[k,1]]); np.add.at(c_,e[k,0],1); ao=np.where(c_>0,s_/np.maximum(c_,1),ao)
        out.append((V,N,At,Tr,ao,U,sg))
    return out,P,jaw,reg
MID,UNIT=np.array([0,1533.,105.]),600.                                  # points are stored as whole 1/600 mm from here
def basis(q): x,y,z=q.T; return np.stack([np.ones(len(q)),x,y,z,x*x,z*z,x*z,x*y,y*z,y*y],1)
def hold(P,F,reg,n=128):
    """How a row follows a person: n vertices of GNM's teeth on that jaw, and the matrix that turns their positions into the bend (10 vectors for basis()) that fits them best. Smooth by
    construction, so neighbours stay together whatever the identity, the sliders or the jaw do."""
    v=np.unique(F[(reg[F,4]>127).all(1)]); v=v[P[v][:,2]>92]; k=[int(np.argmax(P[v][:,2]))]; d=np.full(len(v),1e9)
    for _ in range(n-1): d=np.minimum(d,np.linalg.norm(P[v]-P[v[k[-1]]],axis=1)); k.append(int(np.argmax(d)))
    v=np.sort(v[k]); q=(P[v]-MID)/20; B=basis(q); w=ss(85,125,P[v][:,2])*.8+.2; M=np.linalg.solve((B*w[:,None]).T@B+np.diag([0,0,0,0]+[.05]*6),(B*w[:,None]).T); return v,M
def pack(B,P,jaw,reg):
    """Uint32 points, indices (3 per triangle), n of hold(), 0 | per point 20 bytes: Int16 x y z (from MID in 1/UNIT mm), Uint16 number of the tooth (0-27 from right to left, upper row first; 30, 31 upper, lower gum),
    Int8 normal x y z, Int8 across the tooth -1..1, Uint8 mm from the gum edge * 20, height 0 gum .. 1 edge, light, 0, Int16 place on the gum in 1/UNIT mm: along, up | Uint16 indices | Uint16 vertices, Float32 matrix 10 x n in metres, for the upper, then the lower jaw"""
    n=sum(len(b[0]) for b in B); o=np.zeros(n,np.dtype([('p','<i2',3),('id','<u2'),('n','i1',4),('a','u1',4),('uv','<i2',2)])); idx=[]; b=0; r=lambda v,lo,hi:np.clip(np.round(v),lo,hi)
    for V,N,At,Tr,ao,uv,sg in B:
        q=o[b:b+len(V)]; q['p']=r((V-MID)*UNIT,-32767,32767); q['id']=At[:,3]; q['n'][:,:3]=r(N*127,-127,127); q['n'][:,3]=r(At[:,2]*127,-127,127); q['a'][:,0]=r(At[:,0]*20,0,255); q['a'][:,1]=r(At[:,1]*255,0,255); q['a'][:,2]=r(ao*255,0,255); q['uv']=r(uv*UNIT,-32767,32767); idx.append(Tr+b); b+=len(V)
    i=np.concatenate(idx).astype('<u2').ravel(); i=np.append(i,[0]*(len(i)%2)) if len(i)%2 else i; H=[hold(P,jaw[s],reg) for s in (1,-1)]
    return np.array([n,len(i),128,0],'<u4').tobytes()+o.tobytes()+i.astype('<u2').tobytes()+b''.join(v.astype('<u2').tobytes() for v,M in H)+b''.join(M.astype('<f4').tobytes() for v,M in H)
if __name__=='__main__':
    B,P,jaw,reg=build()
    for V,N,At,Tr,ao,uv,sg in B: print('upper' if sg>0 else 'lower',len(V),'points',len(Tr),'triangles, light on the teeth from',ao[At[:,4]>0].min().round(2),'mean',ao[At[:,4]>0].mean().round(2))
    d=pack(B,P,jaw,reg); open(os.path.join(T,'mouth_teeth.bin'),'wb').write(d); print('mouth_teeth.bin',len(d)//1024,'KB')
