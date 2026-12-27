"""The 50 muscle groups of the panel, in its order, and which of the solver's muscles belong to each. The same keys as groups.csv of the anatomy: colour and bar must count the same muscles."""
KEYS='neck_back neck_front neck_side trapezius_upper supraspinatus deltoid_front deltoid_side deltoid_back infraspinatus teres_minor subscapularis teres_major coracobrachialis biceps brachialis triceps brachioradialis forearm_twist forearm_inner forearm_outer chest_upper chest_middle chest_lower serratus rhomboids trapezius_lower latissimus erector rectus_abdominis oblique_outer oblique_inner quadratus_lumborum iliopsoas gluteus_maximus gluteus_medius gluteus_minimus deep_rotators rectus_femoris vastus sartorius adductor_longus adductor_magnus hamstrings biceps_femoris_short gastrocnemius soleus peroneus tibialis_posterior tibialis_anterior toe_lifters'.split()
OF=dict(adductor_longus='addbrev addlong grac',adductor_magnus='addmagDist addmagIsch addmagMid addmagProx',hamstrings='bflh semimem semiten',biceps_femoris_short='bfsh',toe_lifters='edl ehl',tibialis_posterior='fdl fhl tibpost',gastrocnemius='gaslat gasmed',gluteus_maximus='glmax1 glmax2 glmax3',gluteus_medius='glmed1 glmed2 glmed3 tfl',gluteus_minimus='glmin1 glmin2 glmin3',iliopsoas='iliacus psoas',peroneus='perbrev perlong',deep_rotators='piri',rectus_femoris='recfem',sartorius='sart',soleus='soleus',tibialis_anterior='tibant',vastus='vasint vaslat vasmed',rectus_abdominis='rectabd',oblique_outer='extobl',oblique_inner='intobl',erector='erecspin',quadratus_lumborum='quadlumb')
OF={k:v.split() for k,v in OF.items()}
# left to the app's live estimate: groups whose solved effort is not good enough to be shown. The trunk's five muscles are an own rough model: in the side bend they work on the wrong side, in the push-up far too little
TRUNK=['erector','rectus_abdominis','oblique_outer','oblique_inner','quadratus_lumborum']
SHIN=dict(up=('tibant','edl','ehl'),down=('soleus','gasmed','gaslat','tibpost','perlong','perbrev','fdl','fhl'))
def free(M,q,A,F,least):
    """What is left of the shin's effort without the least activity every muscle has (least): 3 % of the strong calf pull as hard as 30 to 40 % of the small muscles in front of the shin, which must hold against it. frames x (right, left), 0 to 1"""
    import numpy as np; from model import D
    S=np.zeros((len(q),2)); ix={n:i for i,n in enumerate(M.names)}; w=M.lopt*np.sin(M.alpha)
    for i,x in enumerate(q):
        L,R=M.geometry(x); p=np.maximum(np.array(L,float)-M.lts*(np.log(np.maximum(F[i],0)/.2+1)/M.kT+1),.05*M.lopt); l=np.hypot(p,w); fp=(np.exp(M.kpe*(l/M.lopt-1)/M.e0)-np.exp(M.kpe*(.2-1)/M.e0))/(np.exp(M.kpe)-1)*p/l          # share of the pull that is only stretch
        for s,o in enumerate('rl'):
            r={k:float(a) for k,b,a in R if b==D['ankle_'+o]}; t=lambda n,f:abs(r[ix[n+'_'+o]])*M.fmax[ix[n+'_'+o]]*f(ix[n+'_'+o]); up=sum(t(n,lambda k:F[i,k]) for n in SHIN['up']); S[i,s]=max(0,up-sum(t(n,lambda k:max(0,F[i,k]-fp[k])*min(1,least/max(A[i,k],least))) for n in SHIN['down']))/max(up,1e-6)
    return S
def panel(M,q,A,F,least=.03,fps=60,loop=False):
    """effort (weighted by volume) and pull / greatest pull of every group, left and right. A, F: frames x muscles; loop: the last frame equals the first"""
    import numpy as np; from scipy.ndimage import gaussian_filter1d; r=lambda y:np.round(y,3).tolist()
    ix={m:i for i,m in enumerate(M.names)}; A=A.copy(); S=free(M,q,A,F,least); s=.035*fps; S=(lambda y:np.r_[y,y[:1]])(gaussian_filter1d(S[:-1],s,axis=0,mode='wrap')) if loop else gaussian_filter1d(S,s,axis=0,mode='nearest')          # no faster than a muscle switches r=lambda y:np.round(y,3).tolist()
    for s,o in enumerate('rl'):
        for n in SHIN['up']: k=ix[n+'_'+o]; A[:,k]=np.minimum(A[:,k],least)+np.maximum(A[:,k]-least,0)*S[:,s]
    return {k:{side:dict(force=r(sum(F[:,ix[m+'_'+s]]*M.fmax[ix[m+'_'+s]] for m in ms)/sum(M.fmax[ix[m+'_'+s]] for m in ms)),activity=r(sum(A[:,ix[m+'_'+s]]*M.vol[ix[m+'_'+s]] for m in ms)/sum(M.vol[ix[m+'_'+s]] for m in ms))) for side,s in(('left','l'),('right','r'))} for k,ms in OF.items()}
