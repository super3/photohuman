# Once per fresh bake, never twice: takes baked cheek stains out of skin pictures and softens Ingrid's few big freckles: python3 retouch.py <in people dir> <out people dir>
import sys, os, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
# centre x,y and half sizes in pixels of the 2048 picture
S={'kenji':[(1254,972,34,70),(1244,1122,34,40)],'samuel':[(1256,968,48,62),(806,985,44,60)],'tomas':[(1262,1072,34,62),(800,1072,34,62)]}
# x0,x1,y0,y1: small dark marks that look like dirt on the finished person, kept at 40 %
SOFT={'kenji':[(1185,1310,845,950),(1195,1275,662,722),(790,885,676,722)],'tomas':[(1085,1195,555,655),(880,930,590,645),(1212,1300,862,932),(740,820,872,925)],'samuel':[]}
for who in ('kenji','samuel','tomas','ingrid'):
    im=Image.open(f'{sys.argv[1]}/{who}/albedo.jpg').convert('RGB');a=np.asarray(im).astype(np.float32);y,x=np.mgrid[:2048,:2048]
    for cx,cy,rx,ry in S.get(who,[]):
        d=np.hypot((x-cx)/rx,(y-cy)/ry);m=np.clip((1.45-d)/.75,0,1);m=m*m*(3-2*m);w=((d>1.35)&(d<2.6)).astype(np.float32)+1e-4
        for c in range(3):
            lo=G(a[...,c],9);ring=G(a[...,c]*w,45)/G(w,45);a[...,c]*=(ring/np.maximum(lo,1))**m
    for x0,x1,y0,y1 in SOFT.get(who,[]):
        m=np.clip(np.minimum(np.minimum(x-x0+14,x1+14-x),np.minimum(y-y0+14,y1+14-y))/28,0,1);m=m*m*(3-2*m)*.62
        for c in range(3): a[...,c]-=(a[...,c]-G(a[...,c],9))*m
    if who=='ingrid':
        lum=a@np.float32([.3,.6,.1]);dark=G(lum,14)-G(lum,1.2)          # spots darker than their surroundings
        box=np.zeros_like(lum)
        for x0,x1,y0,y1 in ((740,880,810,1050),(1160,1310,810,1050),(900,1120,770,960)):
            box=np.maximum(box,np.clip(np.minimum(np.minimum(x-x0,x1-x),np.minimum(y-y0,y1-y))/24,0,1))
        m=np.clip((dark-3)/8,0,1)*box;m=np.minimum(1,G(m,2.5)*1.6)*.62
        for c in range(3):
            w=1-np.minimum(1,G((dark>3).astype(np.float32),2.5)*2)+1e-3;fill=G(a[...,c]*w,10)/G(w,10);a[...,c]+=(fill-G(a[...,c],1.))*m
    os.makedirs(f'{sys.argv[2]}/{who}',exist_ok=True);Image.fromarray(np.clip(a+.5,0,255).astype(np.uint8)).save(f'{sys.argv[2]}/{who}/albedo.jpg',quality=90);print(who,os.path.getsize(f'{sys.argv[1]}/{who}/albedo.jpg'),os.path.getsize(f'{sys.argv[2]}/{who}/albedo.jpg'))
