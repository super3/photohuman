"""Repeat test for solved movements: does the floor force act inside the foot that carries it, does the planted foot stay, are all muscles counted, does effort jump.
usage: test_moves.py folder name ...   (any python with numpy, scipy)"""
import sys; sys.path.insert(0,'/tmp/claude-0/s/648319228156/scratchpad/work2/muscles/check'); sys.dont_write_bytecode=True
from lib import *
def outside(poly,p):
    """how far p lies outside a convex outline (0 = inside)"""
    from scipy.spatial import ConvexHull
    h=ConvexHull(poly); return max(0.,float((h.equations[:,:2]@p+h.equations[:,2]).max()))
def check(folder,name):
    d=json.load(open(f'{folder}/{name}.json')); P,J=shape(d['person']['sliders']); I=g('skinIdx').astype(int); W=g('skinWgt')/255.; dt=d['time'][1]; bw=d['person']['mass_kg']*9.81; TT=[mats(*(lambda p,r:(p,J,r))(*pose(d,f))) for f in range(d['frames'])]; bad=0; n=0; far=0.; lines=[]
    for s in('left','right'):
        j=[IX[s+'_foot'],IX[s+'_toe_base']]; own=np.isin(I,j)*W; V=np.where((own.sum(1)>.6)&(P[:,1]<.03))[0]; fo=np.array(d['floor'][s]['force']); wh=d['floor'][s]['where']; k=0; pts=np.array([skin(P[V],I[V],W[V],T) for T in TT])
        for f in range(d['frames']):
            if not wh[f] or fo[f,1]<.05*bw: continue
            low=pts[f][pts[f][:,1]<pts[f][:,1].min()+.02]; o=outside(low[:,[2,0]],np.array([wh[f][0],-wh[f][1]])) if len(low)>3 else 9; n+=1; bad+=o>.01; far=max(far,o)
        # planted: skin of the sole within 4 mm of the floor in two frames running, foot carries more than a tenth of the weight; how far each such point travels sideways while planted
        on=(pts[:,:,1]<pts[:,:,1].min(1)[:,None].clip(-.02,.02)+.004)&(fo[:,1]>.1*bw)[:,None]; go=np.zeros(len(V)); best=0; start=np.full((len(V),2),np.nan)
        for f in range(d['frames']):
            new=on[f]&np.isnan(start[:,0]); start[new]=pts[f][new][:,[0,2]]; start[~on[f]]=np.nan; m=on[f]; go[m]=np.maximum(go[m],np.hypot(*(pts[f][m][:,[0,2]]-start[m]).T))
        lines.append('%s sole travels %.1f cm at most while planted (95 %% of points under %.1f), deepest skin %.1f mm under the floor'%(s,go.max()*100,np.percentile(go[go>0],95)*100 if (go>0).any() else 0,-pts[:,:,1].min()*1000))
    A=np.array([m['activity'] for m in d['muscles'].values()]); j=np.abs(np.diff(A,axis=1)); c=sum(len(v['left']['activity'])>0 for v in d['groups'].values())
    print(f'{name}: floor force outside the foot in {bad} of {n} loaded frames (worst {far*100:.1f} cm); {"; ".join(lines)}; steps of activity over 0.1 between frames {int((j>.1).sum())}, largest {j.max():.2f}; groups {c}')
    return bad
if __name__=='__main__': sys.exit(sum(check(sys.argv[1],n) for n in sys.argv[2:])>0)
