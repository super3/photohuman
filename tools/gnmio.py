"""Shared access to the GNM models for the offline tools. They look in models/ beside tools/, or in the folder HE_MODELS names (tools/README.md says what goes there)."""
import os, functools, numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); M=os.environ.get('HE_MODELS') or os.path.join(HERE,'..','models')
@functools.lru_cache(None)
def body(): return dict(np.load(f'{M}/gnm/gnm_body.npz'))
@functools.lru_cache(None)
def head(): return dict(np.load(f'{M}/gnm/gnm_head.npz'))
@functools.lru_cache(None)
def xr(): return dict(np.load(f'{M}/gnm/gnm_openxr_head.npz'))
@functools.lru_cache(None)
def h2b(): return np.load(f'{HERE}/head_to_body.npy').astype(np.int64)    # which vertex of the body model is which vertex of the head model
def group(d,name): return d['vertex_groups'][list(d['vertex_group_names']).index(name)]>0.5
def head_offset():
    """Translation from head-model space to body space (they share scale and axes)."""
    e=group(head(),'eyes'); m=h2b(); return (body()['template_vertex_positions'][m[e]]-head()['template_vertex_positions'][e]).mean(0)
def landmarks68():
    p=(os.environ.get('HE_GNM_SRC') or f'{M}/GNM')+'/gnm/shape/data/landmarks/head_sparse_68.txt'
    return open(p).read()
def pano(f):
    """A Poly Haven panorama, 2048 x 1024, linear RGB."""
    import cv2; return cv2.imread(f'{M}/hdri/{f}.hdr',cv2.IMREAD_UNCHANGED)[:,:,::-1].astype(np.float32)
def places():
    """The places of bake_env.py: id, file, which column of the panorama is behind the person (0..1), and the factor that brings it to the brightness of assets/env/<id>.bin."""
    import re
    for i,f,u in re.findall(r"\('(\w+)','(\w+)','[^']+',([\d.]+)",open(f'{HERE}/bake_env.py').read()): yield i,f,float(u),functools.partial(gain,f)
def gain(f):
    a=np.nan_to_num(pano(f),posinf=6e4); s=a.reshape(256,4,512,4,3).mean((1,3)); dw=np.cos(np.pi/2-(np.arange(256)+.5)/256*np.pi)[:,None]*(np.pi/256)*(2*np.pi/512); l=s@np.array([.2126,.7152,.0722])
    return .55/(.5*((np.minimum(l,np.percentile(l,99.5)*4)*dw).sum()/(4*np.pi)+(l*dw).sum()/(4*np.pi)))
