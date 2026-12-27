"""A solved walk, run or squat beside the published averages (data/averages.json): numbers and three plots.
usage: compare.py x.npz tag [folder for the pictures]"""
import sys, numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from look import full
from model import *
from muscles import Muscles
import averages as av, walk
plt.rcParams.update({'font.size':9,'axes.edgecolor':'#c9c9c9','axes.labelcolor':'#666','xtick.color':'#666','ytick.color':'#666','text.color':'#191919','axes.spines.top':False,'axes.spines.right':False,'axes.grid':True,'grid.color':'#ececec','axes.axisbelow':True})
US,PUB='#257de0','#8a8a8a'; X=np.arange(101.); deg=np.degrees; up=lambda y:np.interp(X,np.linspace(0,100,len(y)),y)
def cycle(file):
    """everything over one cycle of the right leg, 101 values from heel strike to heel strike"""
    d=np.load(file,allow_pickle=True); B=Body(str(d['body'])); M=Muscles(str(d['mus'])); t,T,q,v,a,act,F,o=full(d,M); q=q.copy(); q[:,0]-=float(d['stride'])*t/T; tt=np.r_[t-T,t,t+T]; per=lambda y:np.array([np.interp(X/100*T,tt,np.r_[c,c,c]) for c in y.T]).T
    return d,B,M,T,dict(q=per(q),act=per(act),tau=per(o['tau']),grf=per(o['grf']))
def rows(n,data,png,title,ref):
    """data: (name, ours, mean, sd, unit); prints and draws"""
    k=len(data); f,ax=plt.subplots(-(-k//4),4,figsize=(13,2.75*-(-k//4)+.5),squeeze=False); R={}
    for p,(name,y,m,s,x) in zip(ax.flat,data):
        e=y-m; ok=abs(e)<=2*s; R[name]=100*ok.mean(); p.fill_between(x,m-s,m+s,color='#dcdcdc',lw=0); p.fill_between(x,m-2*s,m+2*s,color='#dcdcdc',alpha=.35,lw=0); p.plot(x,m,color=PUB,lw=1.6); p.plot(x,y,color=US,lw=2); p.set_title(name,fontsize=10,loc='left'); p.margins(x=0); print('  %-34s inside 1 sd %3.0f %%, 2 sd %3.0f %%   r %.2f   range %.2f (%.2f)   rms %.2f'%(name,100*np.mean(abs(e)<=s),R[name],np.corrcoef(y,m)[0,1],np.ptp(y),np.ptp(m),np.sqrt((e**2).mean())))
    for p in ax.flat[k:]: p.axis('off')
    ax[0,0].plot([],[],color=US,lw=2,label='ours'); ax[0,0].plot([],[],color=PUB,lw=1.6,label=ref+', bands 1 and 2 sd'); f.legend(*ax[0,0].get_legend_handles_labels(),loc='lower center',ncol=2,frameon=False); f.suptitle(title,x=.01,ha='left',fontsize=12); f.tight_layout(rect=(0,.05,1,.98)); f.savefig(png,dpi=100); plt.close(f); return R
EMG=dict(tibialis_anterior=['tibant'],soleus=['soleus'],gastrocnemius=['gasmed'],peroneus_longus=['perlong'],rectus_femoris=['recfem'],vastus_medialis=['vasmed'],biceps_femoris=['bflh'],semitendinosus=['semiten'],gluteus_maximus=['glmax1','glmax2','glmax3'],gluteus_medius=['glmed1','glmed2','glmed3'])
def gait(file,tag,dst):
    d,B,M,T,r=cycle(file); v=float(d['speed']); run=bool(d['run']); W=B.mass*9.81; Q=lambda n:deg(r['q'][:,D[n]]); x=X/100; P=(lambda n,k='mean':av.run(v,n,k)) if run else (lambda n,k='mean':av.walk(v,n,k)); G0,_=(walk.guide_run(B,x,v) if run else walk.guide_walk(B,x,v)); G=walk.guide_run(B,x,v,walk.settle(B,v,float(d['off'])))[0] if run else G0; s=lambda y:y-y[:-1].mean(); g=lambda n:deg(G[:,D[n]])
    on=r['grf'][:,1]/W>.03; off=float(np.argmax(~on[5:])+5) if (~on[5:]).any() else 100.; F=r['grf'][:,1]/W
    print('%s: %.2f m/s, step %.3f m, %.1f steps a minute, foot on the floor %.0f %% (published %.0f)'%(tag,v,float(d['stride'])/2,120/T,off,100*(walk.RUN['off'](v) if run else av.toe_off(v))),str(d['info'])[:60])
    A=[(l,o,m,np.maximum(up(P(k,'sd')),1.),x*100) for l,o,m,k in (('Hip bend (degrees)',Q('hip_flex_r'),g('hip_flex_r'),'hip_flexion'),('Knee bend',Q('knee_r'),g('knee_r'),'knee_flexion'),('Ankle, toes up',Q('ankle_r'),g('ankle_r'),'ankle_dorsiflexion'),('Hip inwards',Q('hip_add_r'),g('hip_add_r'),'hip_adduction'),('Pelvis, right side down',s(Q('list')),s(g('list')),'pelvis_obliquity'),('Pelvis turned',s(Q('rot')),s(g('rot')),'pelvis_rotation'),('Shoulders against pelvis',s(Q('lumbar_rot')),s(g('lumbar_rot')),'shoulder_line_rotation'),('Upper arm forwards',s(Q('arm_flex_r')),s(g('arm_flex_r')),'shoulder_flexion'),('Elbow bend',Q('elbow_r'),g('elbow_r'),'elbow_flexion'))]
    a=rows(4,A,f'{dst}/{tag}_angles.png','Joint angles. These averages guided the solver weakly; the zero of each laboratory is laid on our standing pose.','average'); leg=[a[k[0]] for k in A[:4]]; print('  LEGS: %.0f %% of all angles inside 2 sd'%np.mean(leg))
    if run: print('  (hip, knee and ankle of the averages moved as printed above, all the time by the same angle, so that bare soles meet the floor; not moved: %.0f %%)'%np.mean([100*np.mean(abs(Q(n)-deg(G0[:,D[n]]))<=2*np.maximum(up(P(k,'sd')),1.)) for n,k in (('hip_flex_r','hip_flexion'),('knee_r','knee_flexion'),('ankle_r','ankle_dorsiflexion'),('hip_add_r','hip_adduction'))]))
    t=lambda n:-r['tau'][:,D[n]]/B.mass; sd=lambda n,m:np.maximum(up(P(n,'sd')),m); K=[('Floor pushes up (body weights)',F,'force_up',.02),('Floor pushes forwards',r['grf'][:,0]/W,'force_forward',.01),('Floor pushes inwards',-r['grf'][:,2]/W,'force_inward',.01),('Hip torque, stretching (Nm/kg)',t('hip_flex_r'),'hip_moment',.03),('Hip torque, outwards',t('hip_add_r'),'hip_abduction_moment',.03),('Knee torque, stretching',t('knee_r'),'knee_moment',.03),('Ankle torque, pushing',t('ankle_r'),'ankle_moment',.03)]
    b=rows(4,[(l,y,up(P(k)),sd(k,m),x*100) for l,y,k,m in K],f'{dst}/{tag}_forces.png',('Floor forces and torques. Not given to the solver.' if run or "'roll': 0.01" not in str(d['weights']) else 'Floor forces and torques. Only the torque at the ankle guided the solver, weakly.'),'average'); n=int(off); m,e=up(P('force_up')),sd('force_up',.02); p1=int(np.argmax(F[:30])); print('  FORCE UP while the foot is down: %.0f %% inside 2 sd; first peak %.2f at %d %% (%.2f at %d %%), low %.2f (%.2f), second peak %.2f (%.2f)'%(100*np.mean(abs(F-m)[:n]<=2*e[:n]),F[p1],p1,m[:30].max(),np.argmax(m[:30]),F[20:45].min(),m[20:45].min(),F[35:].max(),m[35:].max()))
    E=[]
    for k,ms in EMG.items():
        y=np.mean([r['act'][:,M.names.index(i+'_r')] for i in ms],0)
        if run:
            if k not in av.A['muscles']['run'][0]['curves']: continue
            m,s_=up(av.level(v,k,True)),up(av.level(v,k,True,'sd'))
        else: m,s_=up(av.timing(v,k)),up(av.timing(v,k,'sd'))
        c=m.max(); c0=m.min(); m,s_=(m-c0)/(c-c0),s_/(c-c0); yy=(y-y.min())/max(np.ptp(y),1e-6); lag=(np.argmax(yy)-np.argmax(m)+50)%100-50; E.append((k.replace('_',' ')+', ours at most %.0f %%'%(100*y.max()),yy,m,s_,x*100)); print('    %-20s most %.2f at %3d %%, measured at %3d %%, difference %3d; r %.2f'%(k,y.max(),np.argmax(yy),np.argmax(m),lag,np.corrcoef(yy,m)[0,1]))
    rows(4,E,f'{dst}/{tag}_muscles.png','When the muscles work, each between its least and its most.'+(' Only hamstrings and vasti were guided, weakly.' if not run else ''),'electric activity (EMG)')
def squat(file,tag,dst):
    d=np.load(file,allow_pickle=True); B=Body(str(d['body'])); M=Muscles(str(d['mus'])); t,T,q,v,a,act,F,o=full(d,M); C=av.A['squat']['self_chosen_depth']['curves']; W=B.mass*9.81; kn=deg(q[:,D['knee_r']]); g=np.linspace(0,T,4001); k=np.interp(g,t,kn); m=int(np.argmax(k)); K=C['knee_flexion']['mean']; i0=np.where(k[:m]<K[0])[0][-1]; i1=m+np.where(k[m:]<K[-1])[0][0]; x=np.linspace(0,100,51); gt=np.r_[np.linspace(g[i0],g[m],26),np.linspace(g[m],g[i1],26)[1:]]; at=lambda y:np.interp(gt,t,y); L=[]          # same marks as the data: begins to bend, lowest, upright
    for l,n,y in (('Hip bend (degrees)','hip_flexion',deg(q[:,D['hip_flex_r']])),('Knee bend','knee_flexion',kn),('Ankle, toes up','ankle_dorsiflexion',deg(q[:,D['ankle_r']])),('Floor under one foot (body weights)','force_up',o['grf'][:,1]/W),('Hip torque, stretching (Nm/kg)','hip_moment',-o['tau'][:,D['hip_flex_r']]/B.mass),('Knee torque, stretching','knee_moment',-o['tau'][:,D['knee_r']]/B.mass),('Ankle torque, pushing','ankle_moment',-o['tau'][:,D['ankle_r']]/B.mass)): L.append((l,at(y),np.array(C[n]['mean'],float),np.maximum(np.array(C[n]['sd'],float),.02),x))
    for n,ms in (('vastus_lateralis',['vaslat']),('gluteus_maximus',['glmax1','glmax2','glmax3']),('rectus_femoris',['recfem']),('biceps_femoris',['bflh']),('tibialis_anterior',['tibant'])): c=C['emg_'+n]; f=.01 if max(c['mean'])>1.5 else 1.; L.append((n.replace('_',' ')+' (share of most)',at(np.mean([act[:,M.names.index(i+'_r')] for i in ms],0)),np.array(c['mean'],float)*f,np.maximum(np.array(c['sd'],float)*f,.02),x))
    print(tag); rows(4,L,f'{dst}/{tag}_check.png','The squat beside 12 people. Hip, knee and ankle guided it weakly, the rest did not.','average')
if __name__=='__main__':
    f,tag=sys.argv[1:3]; dst=sys.argv[3] if len(sys.argv)>3 else '.'; d=np.load(f,allow_pickle=True); (gait if str(d['mode'])=='mirror' and float(d['stride'] if 'stride' in d.files else 0)>0 else squat)(f,tag,dst)
