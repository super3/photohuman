"""90 muscles. Legs: length of every muscle as a polynomial of the joint angles it crosses, fitted to OpenSim's model (lengths and lever arms together).
Trunk: five muscles a side, straight lines between points on our own body (own work). -> data/muscles.npz
Then the muscle itself: Hill model with an elastic tendon, curves of De Groote et al. 2016 (doi 10.1007/s10439-016-1591-9)."""
import sys, itertools, numpy as np, casadi as ca
from model import *
def exps(n,deg): return np.array([e for e in itertools.product(range(deg+1),repeat=n) if sum(e)<=deg])
def fit(q,l,r,deg,wt=None):
    """l(q) ~ sum c q^e with -dl/dq ~ r"""
    n=q.shape[1]; E=exps(n,deg); P=[np.stack([q[:,j]**k for k in range(deg+1)],1) for j in range(n)]; A=np.prod([P[j][:,E[:,j]] for j in range(n)],0); rows=[A]; rhs=[l]
    for j in range(n):
        d=np.where(E[:,j]>0,E[:,j],0)*np.prod([P[k][:,np.maximum(E[:,k]-(k==j),0)] for k in range(n)],0); rows.append(-d); rhs.append(r[:,j])
    w=np.ones(len(l)) if wt is None else wt; A=np.concatenate([x*w[:,None] for x in rows]); b=np.concatenate([x*w for x in rhs]); s=np.abs(A).max(0)+1e-12; c=np.linalg.lstsq(np.r_[A/s,1e-3*np.eye(A.shape[1])],np.r_[b,np.zeros(A.shape[1])],rcond=None)[0]/s
    e=[(rows[i]@c-rhs[i]) for i in range(n+1)]; return E,c,e
CUT=['knee','ankle','subtalar','mtp']
def trunkpoints(B):
    """origin and insertion on our body, (body, point in the axes of the solver at rest, right side); by eye from anatomy, kept inside the skin of this body (own estimate)"""
    J=B.J; hip=J['right_leg']; y=lambda f: hip[1]+f*(J['neck'][1]-hip[1]); w=hip[2]/.10      # f: 0 hip .. 1 neck
    return dict(rectabd=[('pelvis',(.105,y(.03),.020*w)),('spine_1',(.128,y(.33),.045)),('chest',(.118,y(.66),.050))],
                extobl=[('pelvis',(.085,y(.17),.105*w)),('spine_2',(.070,y(.46),.128)),('chest',(.045,y(.62),.125))],
                intobl=[('pelvis',(-.005,y(.27),.125*w)),('spine_1',(.085,y(.36),.105)),('chest',(.105,y(.55),.050))],
                erecspin=[('pelvis',(-.062,y(.14),.030*w)),('spine_1',(-.038,y(.32),.035)),('spine_2',(-.040,y(.48),.035)),('chest',(-.052,y(.70),.040))],
                quadlumb=[('pelvis',(-.040,y(.25),.085*w)),('spine_2',(-.030,y(.47),.060))])
# strength N at 65 kg, best fibre length m, slack part of the length outside the fibre: own estimates from general anatomy, not looked up in a source: check before anybody relies on the trunk numbers
TP=dict(rectabd=(850,.24),extobl=(1300,.13),intobl=(1100,.10),erecspin=(2600,.13),quadlumb=(450,.085))
def build(body,raw,out):
    B=Body(body); R=np.load(raw); q=R['q'].copy(); r=R['D'].copy(); q[:,6]*=-1; r[:,:,6]*=-1        # OpenSim's toe angle counts the other way round
    names=[str(x)[:-2] for x in R['names']]; dep=np.abs(r).max(0)>.003; rows=[]; strong=(B.mass/75.337)**(2/3); rep=[]
    w=np.where((q[:,0]>np.radians(118))|(q[:,3]>np.radians(130)),.3,1.)
    for i,n in enumerate(names):
        j=np.where(dep[i])[0]; deg={1:7,2:6,3:6,4:5,5:4}[len(j)]
        E,c,e=fit(q[:,j],R['L'][:,i],r[:,i][:,j],deg,w); k=len(q)//3
        rep.append((n,len(j),len(c),np.std(e[0])*1e3,max(np.sqrt((x**2).mean()) for x in e[1:])*1e3,max(np.sqrt((x[:k]**2).mean()) for x in e[1:])*1e3,max(np.percentile(np.abs(x),99) for x in e[1:])*1e3))
        rows.append(dict(name=n,dofs=[SIDE[a] for a in j],E=E,c=c,fmax=float(R['fmax'][i])*strong,lopt=float(R['lopt'][i]),lts=float(R['lts'][i]),alpha=float(R['alpha'][i]),e0=float(R['fpe'][i]),kT=20. if n in('soleus','gasmed','gaslat') else 35.))
    # trunk
    rng=np.random.default_rng(1); T=trunkpoints(B); Q=rng.uniform(np.radians([-55,-35,-45]),np.radians([25,35,45]),(3000,3)); Q[0]=0
    def length(n,x):
        q=np.zeros(ND); q[6:9]=x; P=B.fk(q); p=[P[b][0]@(np.array(v)-B.J[B.at[b]])+P[b][1] for b,v in T[n]]; return sum(np.linalg.norm(p[a+1]-p[a]) for a in range(len(p)-1))
    for n in TRUNK:
        L=np.array([length(n,x) for x in Q]); h=1e-5; r_=np.stack([-(np.array([length(n,x+h*np.eye(3)[k]) for x in Q])-np.array([length(n,x-h*np.eye(3)[k]) for x in Q]))/2/h for k in range(3)],1); E,c,e=fit(Q,L,r_,5)
        rep.append((n,3,len(c),np.std(e[0])*1e3,max(np.sqrt((x**2).mean()) for x in e[1:])*1e3,0,max(np.percentile(np.abs(x),99) for x in e[1:])*1e3)); f,lo=TP[n]
        print(n.ljust(9),'length %.3f lever arms mm (bend back, to the right, turn left)'%L[0],(r_[0]*1e3).round(1)); rows.append(dict(name=n,dofs=['lumbar_ext','lumbar_bend','lumbar_rot'],E=E,c=c,fmax=f*(B.mass/65)**(2/3),lopt=lo,lts=(L[0]-lo)*1.0,alpha=0.,e0=.6,kT=35.))
    print('muscle      joints terms  length rms  lever rms  near walking  99% (mm)')
    for a in rep: print(a[0].ljust(10),a[1],str(a[2]).rjust(6),*('%9.2f'%x for x in a[3:]))
    np.savez(out,rows=np.array(rows,object))
class Muscles:
    """Lengths, lever arms and forces of all 90, right side first."""
    a1=(.8150671134243542,1.055033428970575,.162384573599574,.063303448465465); a2=(.433004984392647,.716775413397760,-.029947116970696,.200356847296188); a3=(.1,1.,.353553390593274,0.)   # three bells of the force-length curve
    d=(-.3211346127989808,-8.149,-.374,.8825327733249912); c=(.2,1.,.2); kpe=4.; vmax=10.; beta=.01
    def __init__(s,file='muscles.npz'):
        s.rows=list(np.load(data(file),allow_pickle=True)['rows']); s.names=[r['name']+'_r' for r in s.rows]+[r['name']+'_l' for r in s.rows]; s.n=len(s.names); g=lambda k:np.array([r[k] for r in s.rows]*2); s.fmax,s.lopt,s.lts,s.alpha,s.e0,s.kT=[g(k) for k in('fmax','lopt','lts','alpha','e0','kT')]
        s.vol=s.fmax*s.lopt; s.right=np.arange(s.n//2); s.left=s.right+s.n//2; s.swap=np.r_[s.left,s.right]
    def geometry(s,q,sides='rl'):
        """lengths (n) and lever arms: list of (muscle, dof, arm)"""
        L=[];A=[]; k=0
        for sd in sides:
            for r in s.rows:
                trunk=r['dofs'][0][:3]=='lum'; j=[D[d] if trunk else D[d+'_'+sd] for d in r['dofs']]; x=[(-q[a] if trunk and sd=='l' and i>0 else q[a]) for i,a in enumerate(j)]; E=r['E']; dg=E.max(); P=[]
                for y in x:
                    p=[ca.SX(1) if isinstance(y,ca.SX) else 1.]; [p.append(p[-1]*y) for _ in range(dg)]; P.append(p)
                l=0; d=[0]*len(j)
                for e,c in zip(E,r['c']):
                    t=c
                    for i,ei in enumerate(e):
                        if ei: t=t*P[i][ei]
                    l=l+t
                    for i,ei in enumerate(e):
                        if ei:
                            u=c*ei*P[i][ei-1] if ei>1 else c
                            for m,em in enumerate(e):
                                if em and m!=i: u=u*P[m][em]
                            d[i]=d[i]+u
                L.append(l); A+= [(k,a,-(d[i]*(-1 if trunk and sd=='l' and i>0 else 1))) for i,a in enumerate(j)]; k+=1
        return L,A
    def forces(s,L,V,a,F,dF,idx=None,log=ca.log,exp=ca.exp,sqrt=ca.sqrt):
        """balance between tendon and fibre (0 when it holds); F: tendon force / strength. All vectors over idx."""
        i=np.arange(s.n) if idx is None else idx; lo,lt,al,e0,kT,fm=[ca.DM(x[i]) if not isinstance(L,np.ndarray) else x[i] for x in(s.lopt,s.lts,s.alpha,s.e0,s.kT,s.fmax)]; c1,c2,c3=s.c
        lT=lt*(log((F+c3)/c1)/kT+c2); w=lo*np.sin(s.alpha[i]) if isinstance(L,np.ndarray) else lo*ca.sin(al); p=L-lT; p=.5*(p+sqrt(p*p+1e-6)); lM=sqrt(p*p+w*w); cosa=p/lM; vT=lt*dF/((F+c3)*kT); vM=(V-vT)*cosa/(s.vmax*lo); x=lM/lo; xs=.25+.5*((x-.25)+sqrt((x-.25)**2+1e-4))
        fl=sum(b1*exp(-.5*((xs-b2)/(b3+b4*xs))**2) for b1,b2,b3,b4 in(s.a1,s.a2,s.a3)); d1,d2,d3,d4=s.d; z=d2*vM+d3; fv=d1*log(z+sqrt(z*z+1))+d4; fp=(exp(s.kpe*(x-1)/e0)-exp(s.kpe*(.2-1)/e0))/(np.exp(s.kpe)-1)
        return F-(a*fl*fv+fp+s.beta*vM)*cosa,dict(x=x,v=vM,fl=fl,fv=fv,fp=fp,lT=lT,cos=cosa)
if __name__=='__main__': build(*sys.argv[1:4])
