"""Pictures of a solved movement: skeleton strip with muscles coloured by activity."""
import sys, numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from model import *
from muscles import Muscles, TRUNK, trunkpoints
CM=LinearSegmentedColormap.from_list('effort',['#3a0f12','#8c1c1c','#e23b1a','#ff8c1a','#ffe14d'])
def heat(B,ax,P,col,view,lw=2.2):
    ax_=(0,1) if view=='side' else (2,1); p=lambda v:(v[ax_[0]]*(1 if view=='side' else 1),v[1])
    line=lambda *v,**k: ax.plot(*zip(*[p(x) for x in v]),**k)
    w=lambda b,x: P[b][0]@np.asarray(x)+P[b][1]
    for sd,c in(('l',.55),('r',1.)):
        f=1 if sd=='r' else -1; g=(.75*c,.78*c,.82*c); h,k,a,t=[P[n+'_'+sd][1] for n in('thigh','shank','foot','toes')]; k0=dict(color=g,lw=lw,solid_capstyle='round')
        line(h,k,**k0); line(k,a,**k0); heel=w('foot_'+sd,[-.045,-B.J['right_foot'][1]+.012,0]); line(a,heel,t,a,**k0); line(t,w('toes_'+sd,[.055,-.002,0]),**k0)
        s,e=[P[n+'_'+sd][1] for n in('upperarm','forearm')]; hd=w('forearm_'+sd,B.R['forearm_'+sd].T@(B.J[('right' if f>0 else 'left')+'_hand']-B.J[('right' if f>0 else 'left')+'_elbow'])*1.35); line(s,e,hd,**k0); line(P['chest'][1]*.3+P['head'][1]*.7,s,**k0); line(P['pelvis'][1],h,**k0)
    line(P['pelvis'][1],P['spine_1'][1],P['spine_2'][1],P['chest'][1],P['head'][1],color=(.8,.83,.87),lw=lw); q=w('head',B.headjoint+[.03,.05,0]); ax.add_patch(plt.Circle(p(q),.095,color=(.8,.83,.87),fill=False,lw=lw))
# straight stand-ins for the big muscles, only to show where the effort is (from body, point, to body, point; right side, solver axes in the frame of each body)
def simple(B):
    Lt=np.linalg.norm(B.off['shank_r']); Ls=np.linalg.norm(B.off['foot_r']); hip=B.off['thigh_r']
    return {'glmax2':[('pelvis',hip+[-.09,.06,-.03]),('pelvis',hip+[-.075,-.03,0]),('thigh',(-.02,-.13,.03))],'glmed2':[('pelvis',hip+[-.02,.11,.01]),('thigh',(-.01,-.02,.06))],'iliacus':[('pelvis',hip+[.02,.10,-.01]),('pelvis',hip+[.045,-.0,-.01]),('thigh',(0,-.06,-.01))],
      'recfem':[('pelvis',hip+[.045,.03,0]),('thigh',(.065,-Lt*.45,.01)),('shank',(.045,.035,0)),('shank',(.04,-.06,0))],'vaslat':[('thigh',(.02,-.1,.045)),('thigh',(.05,-Lt*.55,.05)),('shank',(.045,.03,.02)),('shank',(.04,-.06,0))],'vasmed':[('thigh',(.02,-.14,-.02)),('thigh',(.055,-Lt*.7,-.04)),('shank',(.045,.03,-.02)),('shank',(.04,-.06,0))],
      'bflh':[('pelvis',hip+[-.055,-.05,0]),('thigh',(-.055,-Lt*.5,.03)),('shank',(-.03,-.04,.035))],'semimem':[('pelvis',hip+[-.055,-.05,0]),('thigh',(-.055,-Lt*.5,-.03)),('shank',(-.03,-.04,-.03))],'addmagMid':[('pelvis',hip+[.0,-.05,-.05]),('thigh',(0,-Lt*.5,-.01))],
      'gasmed':[('thigh',(-.02,-Lt+.02,-.02)),('shank',(-.055,-.12,-.02)),('foot',(-.05,-.035,0))],'soleus':[('shank',(-.03,-.1,.01)),('shank',(-.05,-Ls*.55,0)),('foot',(-.05,-.035,0))],'tibant':[('shank',(.03,-.09,.02)),('shank',(.035,-Ls*.8,0)),('foot',(.05,-.03,-.02))]}
def muscles(B,M,ax,P,act,view,sides='lr',lw=3.2):
    T=simple(B); tp=trunkpoints(B)
    for sd in sides:
        f=np.array([1,1,1 if sd=='r' else -1])
        for n,pts in list(T.items())+[(n,[(b,B.R[b].T@(np.array(v)-B.J[B.at[b]])) for b,v in tp[n]]) for n in TRUNK]:
            i=M.names.index(n+'_'+sd); a=float(act[i]); c=CM(min(1,(a/.8)**.75)); V=[]
            for b,v in pts: b=b if b in P else b+'_'+sd; V.append(P[b][0]@(np.asarray(v)*f)+P[b][1])
            V=np.array(V); x=V[:,0 if view=='side' else 2]; ax.plot(x,V[:,1],color=c,lw=lw*(1 if sd=='r' else .8),alpha=.95 if sd=='r' else .6,solid_capstyle='round',zorder=5 if sd=='r' else 1)
def ahead(g,x):
    """moves floor forces x metres forwards: their moments are about the origin of the world, M = P x F"""
    for s in(0,6): g[:,s+4]-=x*g[:,s+2]; g[:,s+5]+=x*g[:,s+1]
    return g
def full(d,M):
    """all 34 angles and 90 muscles of a solution, whatever the symmetry it was solved with; one whole cycle for a walk"""
    q=d['s_q'];v=d['s_v'];a=d['s_a'];act=d['s_act'];F=d['s_F'];t=d['s_t']; T=float(d['s_T']); mode=str(d['mode']); o=dict(tau=d['s_tau'],grf=d['s_grf'],pts=d['s_pts'],x=d['s_x'],lT=d['s_lT'],L=d['s_L'])
    if mode=='sym':
        for k in('x','lT','L'): o[k]=np.c_[o[k],o[k]]
        return t,T,q,v,a,np.c_[act,act],np.c_[F,F],o
    if mode=='mirror':
        q2=mirror(q); q2[:,0]=q[:,0]+(q[-1,0]-q[0,0])*0+float(d['stride'])/2; sw=M.swap; g=o['grf'][:,[6,7,8,9,10,11,0,1,2,3,4,5]].copy(); g[:,[2,8]]*=-1; g[:,[3,4,9,10]]*=-1; ahead(g,float(d['stride'])/2)       # the mirrored half happens half a stride further on, so do its forces
        o2=dict(tau=mirror(o['tau']),grf=g,pts=o['pts'][:,list(range(8,16))+list(range(8))],x=o['x'][:,sw],lT=o['lT'][:,sw],L=o['L'][:,sw]); c=lambda x,y:np.concatenate([x,y])
        return c(t,t+T),2*T,c(q,q2),c(v,mirror(v)),c(a,mirror(a)),c(act,act[:,sw]),c(F,F[:,sw]),{k:c(o[k],o2[k]) for k in o}
    return t,T,q,v,a,act,F,o
def strip(file,out,n=9,view='side',step=.0,times=None,bg='#14181b',arrows=True,front=False):
    d=np.load(file,allow_pickle=True); B=Body(str(d['body'])); M=Muscles(str(d['mus'])); t,T,q,v,a,act,F,o=full(d,M); times=np.linspace(0,T,n) if times is None else times; W=2.6*n if step==0 else 2.6*n
    fig,ax=plt.subplots(1,1,figsize=(max(14,1.9*n),6.2 if not front else 6.2)); fig.patch.set_facecolor(bg); ax.set_facecolor(bg); dx=0
    for i,tt in enumerate(times):
        k=int(np.argmin(np.abs(t-tt))); Q=q[k].copy(); P=B.fk(Q); sh=np.array([i*step-(Q[0] if step else 0),0,i*step if view!='side' else 0]); P={n_:(R,p+sh) for n_,(R,p) in P.items()}
        muscles(B,M,ax,P,act[k],view); heat(B,ax,P,None,view)
        if arrows:
            for s in(0,6):
                g=o['grf'][k,s:s+3]; m=o['grf'][k,s+3:s+6]
                if g[1]>20: x=m[2]/g[1]; z=-m[0]/g[1]; p0=np.array([x,0,z])+sh; e=p0+g/(B.mass*9.81)*.55; j=0 if view=='side' else 2; ax.annotate('',xy=(e[j],e[1]),xytext=(p0[j],0),arrowprops=dict(arrowstyle='->',color='#7fd4ff',lw=1.6),zorder=9)
        ax.text((P['pelvis'][1])[0 if view=='side' else 2],-.14,('%.2f s'%tt),color='#aab4bb',ha='center',fontsize=10)
    ax.axhline(0,color='#4a555c',lw=1); ax.set_aspect('equal'); ax.axis('off'); ax.set_ylim(-.2,1.85); fig.tight_layout(pad=.3); fig.savefig(out,dpi=110,facecolor=bg); plt.close(fig)
if __name__=='__main__': strip(sys.argv[1],sys.argv[2],int(sys.argv[3]),'side' if len(sys.argv)<6 else sys.argv[5],float(sys.argv[4]))
