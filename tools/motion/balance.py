"""The fallback for steps, lunges, stairs and push-ups, where the full solver does not find its way from nothing: no optimisation of the whole, but every law of motion is kept and checked.
  1 the footfalls are planned (which point of the foot stands when)            free.py: stand()
  2 a path of the centre of mass whose pressure point stays under the feet     small convex problem
  3 the body bends as little as possible to follow it                          ik.py
  4 forces under the feet: push only, inside the friction cone                 non-negative least squares
  5 joint torques, then muscles                                                static.py
usage: balance.py lunge frames out.npz [slow=1.25]"""
import sys, time, numpy as np, casadi as ca
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import nnls
from free import *
import ik, static
def massline(g,want,down,h,B,margin=.012,acc=2e-3):
    """centre of mass over the floor (n x 2) near want, so that its pressure point com - h/9.81 com'' lies inside the feet that stand (down: list of n x m points, nan = in the air)"""
    from scipy.spatial import ConvexHull
    n=len(g); dt=g[1]-g[0]; x=ca.SX.sym('x',n,2); A=ca.vertcat(2*x[1,:]-2*x[0,:],x[:-2,:]-2*x[1:-1,:]+x[2:,:],2*x[-2,:]-2*x[-1,:])/dt**2; z=x-ca.repmat(ca.DM(h/9.81),1,2)*A; c=[]; lo=[]; slack=ca.SX.sym('s',n)
    for i in range(n):
        p=down[i]; H=ConvexHull(p)
        for a,b,d in H.equations: m=min(margin,.35*2*H.area and margin); c.append(a*z[i,0]+b*z[i,1]+d+m-slack[i]); lo.append(-np.inf)
    J=ca.diff(A)/dt; f=ca.sumsqr(x-want)*(1/.03**2)+acc*ca.sumsqr(A)*10+1e-5*ca.sumsqr(J)+1e5*ca.sumsqr(slack); v=ca.vertcat(ca.vec(x),slack); lbx=np.r_[np.full(2*n,-np.inf),np.zeros(n)]
    S=ca.qpsol('S','highs',dict(x=v,f=f,g=ca.vertcat(*c)),{'highs.output_flag':False,'error_on_fail':False}) if ca.has_conic('highs') else ca.nlpsol('S','ipopt',dict(x=v,f=f,g=ca.vertcat(*c)),{'ipopt.print_level':0,'print_time':0})
    r=S(x0=np.r_[want.T.ravel(),np.zeros(n)],lbx=lbx,ubx=np.inf,lbg=-np.inf,ubg=0); y=np.array(r['x']).ravel(); return y[:2*n].reshape(2,n).T,y[2*n:]
def laws(B):
    q,v,a=[ca.SX.sym(k,ND) for k in 'qva']; f=ca.SX.sym('f',3,16); t,o=dynamics(B,q,v,a,force=dict(r=f[:,:8],l=f[:,8:])); J=ca.jacobian(t,ca.vec(f)); return ca.Function('F',[q,v,a,f],[t]),ca.Function('J',[q],[J])
def press(F,J,q,v,a,down,mu=.6,help=(1e-2,)):
    """forces at the 16 points (3 x 16) that carry the body, and the root forces and moments left over"""
    t0=np.array(F(q,v,a,np.zeros((3,16)))).ravel(); Jq=np.array(J(q)); k=np.where(down)[0]; s=mu/np.sqrt(2); E=np.array([[s,1,s],[s,1,-s],[-s,1,s],[-s,1,-s]]).T
    G=np.concatenate([Jq[:6,3*i:3*i+3]@E for i in k],1); w=np.r_[1,1,1,3,3,3.]; reg=.02; x,_=nnls(np.r_[G*w[:,None],reg*np.eye(G.shape[1])],np.r_[-t0[:6]*w,np.zeros(G.shape[1])]); f=np.zeros((3,16))
    for n,i in enumerate(k): f[:,i]=E@x[4*n:4*n+4]
    tau=t0+Jq@f.T.ravel(); return f,tau
if __name__=='__main__':
    kind,n,out=sys.argv[1],int(sys.argv[2]),sys.argv[3]; kv=dict(a.split('=') for a in sys.argv[4:]); slow=float(kv.get('slow',1.25)); T=1.0+2.17*slow; B=Body('data/body_w.npz'); M=Muscles('data/muscles.npz'); t0=time.time()
    g,Q,on,hold=stand(B,np.zeros(1),T,slow,n); names=[x[0] for x in B.touch['r']]; ON=np.stack([on[s].get(k,np.zeros(n)) for s in 'rl' for k in names],1); print('footfalls and first pose %.1f s'%(time.time()-t0))
    Q0=Q.copy(); Pt=lambda Q:np.array([[ik.points(B,q)[s][k][[0,2]] for s in 'rl' for k in names] for q in Q]); H=lambda Q:np.array([ik.com(B,q) for q in Q])
    P0=Pt(Q); c0=H(Q); down=ON>.5; down[:,8:]|=np.array([k[:4]in('ball','toe_') for k in names]);          # the whole front of the rear foot carries
    pl={s:{k:P0[:,8*(s=='l')+i] for i,k in enumerate(names) if k in(('ball_1','toe_1') if s=='l' else ('ball_1','ball_5'))} for s in 'rl'}
    want=c0[:,[0,2]]
    x,sl=massline(g,want,[P0[i][down[i]] for i in range(n)],c0[:,1],B); print('centre of mass moved by at most %.0f mm forwards, %.0f mm sideways; pressure point outside the feet by at most %.0f mm'%(*abs(x-want).max(0)*1e3,sl.max()*1e3))
    Q=ik.feet(B,Q0,on,pl,mass=x); Q=gaussian_filter1d(Q,1.,axis=0,mode='nearest'); print('second pose %.1f s'%(time.time()-t0))
    cs=CubicSpline(g,Q,bc_type='clamped'); F,J=laws(B); f=[];tau=[]
    for i in range(n): a,b=press(F,J,cs(g[i]),cs(g[i],1),cs(g[i],2),down[i]); f.append(a); tau.append(b)
    f,tau=np.array(f),np.array(tau); W=B.mass*9.81; print('left over at the root: rms %.1f N, %.1f Nm; most %.0f N, %.0f Nm (body weight %.0f N)'%(np.sqrt((tau[:,:3]**2).mean()),np.sqrt((tau[:,3:6]**2).mean()),abs(tau[:,:3]).max(),abs(tau[:,3:6]).max(),W))
    v,a=cs(g,1),cs(g,2); act,Fm,R=static.solve(M,Q,v,tau); print('muscles %.1f s; torque no muscle could give: most %.1f Nm'%(time.time()-t0,abs(R).max()))
    grf=np.zeros((n,12)); P=Pt(Q)
    for s,o in((0,0),(1,6)): ff=f[:,:,8*s:8*s+8]; grf[:,o:o+3]=ff.sum(2); grf[:,o+3:o+6]=sum(np.cross(np.c_[P[:,8*s+i,0],np.zeros(n),P[:,8*s+i,1]],ff[:,:,i]) for i in range(8))
    z=np.zeros((n,M.n)); np.savez(out,s_q=Q,s_v=v,s_a=a,s_tau=tau,s_act=act,s_F=Fm,s_grf=grf,s_pts=f[:,1],s_x=z,s_lT=z,s_L=z,s_t=g,s_T=T,mode='full',fd=np.arange(ND),x0=np.r_[Q[0],v[0]/5,Fm[0],act[0]],names=M.names,info='balance.py: planned footfalls, balanced, muscles afterwards',body='data/body_w.npz',mus='data/muscles.npz')
    pk=lambda y:y.max(); print('front foot carries at most %.2f body weights, rear %.2f; knee torque front %.2f, hip %.2f, ankle %.2f Nm/kg'%(pk(grf[:,1])/W,pk(grf[g>T*.4,7])/W,*[-tau[:,D[k]].min()/B.mass for k in('knee_r','hip_flex_r','ankle_r')]))
