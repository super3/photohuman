"""Deepest point, closing of the loop and effort of a squat file. usage: depth.py file.json"""
import sys,json,numpy as np
d=json.load(open(sys.argv[1])); A={k:np.array(v) for k,v in d['angles'].items()}; r=np.array(d['root']); i=int(np.argmin(r[:,1])); print('seconds',round(d['time'][-1],3),'frames',d['frames'],'deepest at',round(d['time'][i],2),'s, hips down',round((r[0,1]-r[i,1])*100,1),'cm')
print({k:round(float(v[i]),1) for k,v in A.items() if k.endswith('_r') or k in('tilt','lumbar_ext','neck_ext')}); print('thigh against the vertical',round(float(A['hip_flex_r'][i]+A['tilt'][i]),1),'trunk forward',round(float(-(A['tilt'][i]+A['lumbar_ext'][i])),1))
print('first against last picture: angle',round(max(abs(v[-1]-v[0]) for v in A.values()),3),'degrees, place',round(float(np.abs(r[-1]-r[0]).max()*1000),2),'mm')
for g in sorted(d['groups'],key=lambda g:-max(d['groups'][g]['right']['activity'] or [0]))[:9]: a=d['groups'][g]['right']['activity']; print(g,'most',round(max(a),2),'at',round(d['time'][int(np.argmax(a))],2),'standing',round(a[0],2))
sys.path.insert(0,'/tmp/claude-0/s/648319228156/scratchpad/work2/muscles/check'); from lib import *
P,J=shape(d['person']['sliders'])
def at(f,*n):
    p,rt=pose(d,f); T=mats(p,J,rt)
    return [(T[IX[k]]@np.r_[J[IX[k]],1])[:3] for k in n]
def lean(f,a,b): x,y=at(f,a,b); v=y-x; return np.degrees(np.arctan2(v[2],v[1]))
i=int(np.argmin(r[:,1])); print('on our own joints, change from standing: trunk (hips to neck) %.1f forward, thigh %.1f from the vertical, shin %.1f forward'%(lean(i,'hips','neck')-lean(0,'hips','neck'),180-abs(lean(i,'left_leg','left_knee')),lean(i,'left_foot','left_knee')))
