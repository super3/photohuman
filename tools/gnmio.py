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
