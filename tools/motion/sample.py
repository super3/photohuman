"""Muscle lengths and lever arms of the right leg, asked of OpenSim's own model (RajagopalLaiUhlrich2023, MIT), scaled to our leg. -> data/legs_raw.npz"""
import sys, numpy as np, opensim as o, time
o.Logger.setLevelString('Error')
b=np.load(sys.argv[2]); N=[str(x) for x in b['names']]; J=b['joints']; j=lambda n:J[N.index(n)]
Lt=np.linalg.norm(j('right_leg')-j('right_knee')); Ls=np.linalg.norm(j('right_knee')-j('right_foot')); Lf=np.linalg.norm((j('right_toe_base')-j('right_foot'))[[0,2]])
m=o.Model(sys.argv[1]); s=m.initSystem()
G=lambda n: np.array([m.getBodySet().get(n).getPositionInGround(s).get(i) for i in range(3)])
lt=np.linalg.norm(G('femur_r')-G('tibia_r')); ls=np.linalg.norm(G('tibia_r')-G('talus_r')); lf=np.linalg.norm((G('toes_r')-G('talus_r'))[[0,2]])
print('thigh %.3f -> %.3f, shank %.3f -> %.3f, foot %.3f -> %.3f'%(lt,Lt,ls,Ls,lf,Lf))
ss=o.ScaleSet()
def add(n,f):
    c=o.Scale(); c.setSegmentName(n); c.setScaleFactors(o.Vec3(*f)); c.setApply(True); ss.cloneAndAppend(c)
kt,ks,kf=Lt/lt,Ls/ls,Lf/lf
for x in 'rl':
    add('femur_'+x,(kt,)*3); add('patella_'+x,(kt,)*3); add('tibia_'+x,(ks,)*3)
    for n in('talus_','calcn_','toes_'): add(n+x,(kf,)*3)
add('pelvis',(1,1,1.06)); add('torso',(1,1,1))
for n in ('subtalar_angle_r','mtp_angle_r'): m.updCoordinateSet().get(n).setDefaultLocked(False)
m.scale(s,ss,True,float(b['m'].sum())); s=m.initSystem()
C=['hip_flexion_r','hip_adduction_r','hip_rotation_r','knee_angle_r','ankle_angle_r','subtalar_angle_r','mtp_angle_r']; co=[m.getCoordinateSet().get(c) for c in C]
for c in co: c.setLocked(s,False)
# axes of the joints in the neutral pose
def rot(n): R=m.getBodySet().get(n).getTransformInGround(s).R(); return np.array([[R.get(i,k) for k in range(3)] for i in range(3)])
ax=[]
for c,bd in zip(co,['femur_r']*3+['tibia_r','calcn_r','calcn_r','toes_r']):
    m.realizePosition(s); R0=rot(bd); c.setValue(s,.02); m.assemble(s); m.realizePosition(s); D=rot(bd)@R0.T; a=np.array([D[2,1]-D[1,2],D[0,2]-D[2,0],D[1,0]-D[0,1]])/2; ax.append(a/np.linalg.norm(a)); c.setValue(s,0); m.assemble(s)
ax=np.array(ax); print(ax.round(4))
mu=[x for x in m.getMuscles() if x.getName().endswith('_r')]; names=[x.getName() for x in mu]
rng=np.random.default_rng(3); lo=np.radians([-30,-30,-35,0,-45,-25,-60]); hi=np.radians([122,25,35,135,35,25,25])
n=int(sys.argv[4]); from scipy.stats import qmc
q=qmc.scale(qmc.Sobol(7,seed=1).random(n),lo,hi); k=n//3     # a third close to walking
q[:k]=qmc.scale(qmc.Sobol(7,seed=2).random(k),np.radians([-25,-15,-15,0,-28,-15,-45]),np.radians([50,12,15,75,20,12,10]))
q[0]=0; L=np.zeros((n,len(mu))); D=np.zeros((n,len(mu),7)); t=time.time()
dep=np.zeros((len(mu),7),bool)
for i in range(6):                                       # which joints does a muscle cross?
    for c,v in zip(co,q[k+i]): c.setValue(s,float(v),False)
    m.assemble(s); m.realizePosition(s)
    for a,x in enumerate(mu):
        for d,c in enumerate(co): dep[a,d]|=abs(x.computeMomentArm(s,c))>1e-5
for i in range(n):
    for c,v in zip(co,q[i]): c.setValue(s,float(v),False)
    m.assemble(s); m.realizePosition(s)
    for a,x in enumerate(mu):
        L[i,a]=x.getLength(s)
        for d in range(7):
            if dep[a,d]: D[i,a,d]=x.computeMomentArm(s,co[d])
    if i in(50,): print('s per sample',(time.time()-t)/51,flush=True)
P={k:np.array([getattr(x,f)() for x in mu]) for k,f in dict(fmax='getMaxIsometricForce',lopt='getOptimalFiberLength',lts='getTendonSlackLength',alpha='getPennationAngleAtOptimalFiberLength').items()}
kp=[];e0=[]
for x in mu:
    y=o.Millard2012EquilibriumMuscle.safeDownCast(x); f=y.getFiberForceLengthCurve(); kp.append(f.getStrainAtOneNormForce()); e0.append(y.getTendonForceLengthCurve().getStrainAtOneNormForce())
print('passive strain at full force',np.round(kp,2)); print('tendon strain at full force',np.round(e0,3))
np.savez(sys.argv[3],q=q,L=L,D=D,dep=dep,names=names,axes=ax,coords=C,fpe=kp,tendon=e0,**P); print('s',time.time()-t)
