"""Gives the finished body and the finished clothes the skeleton of rig.py: legs, fingers and helpers against twisting. Changes weights in place and adds a few small arrays; no vertex moves and nothing is draped.
   python3 tools/bake_rig.py                body: assets/human.{json,bin} (needs the GNM model, see README.md). bake_geometry.py calls it at its end
   python3 tools/bake_rig.py --garments [ids]   clothes: weights in assets/garments/<id>.bin, from the body as it is now and what the garment had
Both may be run again at any time: the body comes out the same, clothes change by roundings. New drapes get their weights from bake_garments.py itself (bind)."""
import os, sys, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import rig
ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
class File:
    """A .bin with the description of its arrays."""
    def __init__(s, path, meta): s.path, s.meta, s.b = path, meta, bytearray(open(path, 'rb').read())
    def get(s, k): a = s.meta['arrays'][k]; x = np.frombuffer(bytes(s.b), a['dtype'], int(np.prod(a['shape'])), a['off']).reshape(a['shape']); return x * a['scale'] if 'scale' in a else x
    def put(s, k, x):
        """In its old place if it was there with the same size, otherwise at the end."""
        a = s.meta['arrays'].get(k); d = np.ascontiguousarray(x).tobytes()
        if not a or list(x.shape) != a['shape'] or str(x.dtype) != a['dtype']: s.b.extend(b'\0' * (-len(s.b) % 4)); s.meta['arrays'][k] = a = dict(shape=list(x.shape), dtype=str(x.dtype), off=len(s.b)); s.b.extend(d)
        s.b[a['off']:a['off'] + len(d)] = d
    def save(s): open(s.path + '.tmp', 'wb').write(s.b); os.replace(s.path + '.tmp', s.path)
def write(path, m): json.dump(m, open(path + '.tmp', 'w'), indent=0); os.replace(path + '.tmp', path)
def body(folder=ASSETS):
    m = json.load(open(folder + '/human.json')); f = File(folder + '/human.bin', m); assert m['joints'] == rig.KEPT and m['parents'] == rig.PARENTS[:16]
    g, n = f.get('headToGeo').astype(int), m['nGeo']; from_head = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'head_to_body.npy')).astype(int); order = np.empty(n, int); order[g] = from_head; order[m['nHead']:] = np.setdiff1d(np.arange(n), from_head)      # which vertex of GNM's body each of ours is
    A, m['rig'], old = rig.made(f.get('base').astype(float), f.get('joints').astype(float), order, rig.fold(rig.spread(f.get('skinIdx'), f.get('skinWgt')))); print('rig: movement of the first 16 joints with the sliders differs by', (np.abs(old - f.get('bodyJoint')).max() * 1e3).round(5), 'mm')
    for k, x in A.items(): f.put(k, x)
    f.save(); write(folder + '/human.json', m); print('human.bin', len(f.b), 'bytes,', len(rig.NEW), 'joints more,', len(rig.HELPERS), 'helpers')
def garments(folder=ASSETS, ids=()):
    h = json.load(open(folder + '/human.json')); b = File(folder + '/human.bin', h); skin = rig.spread(b.get('skinIdx'), b.get('skinWgt')); path = folder + '/garments/index.json'; J = json.load(open(path))
    for k in ids or [k for k in J if not J[k].get('snug')]:   # those take their joints from the skin when they are put on (src/cloth/snug.js)
        m = J[k]; f = File(f'{folder}/garments/{k}.bin', m); w = f.get('bindWgt').astype(float); own = (skin[f.get('bindIdx').astype(int)] * (w / w.sum(1, keepdims=True))[..., None]).sum(1); kept = rig.fold(rig.spread(f.get('skinIdx'), f.get('skinWgt'))); P = (f.get('pos') + (f.get('posF') if 'posF' in m['arrays'] else f.get('pos'))) / 2 + np.array(m['centre'])
        I, W = rig.soften('dress' if m.get('dress') else m['kind'], kept, own, f.get('ring'), P); f.put('skinIdx', I); f.put('skinWgt', W); f.save(); m['rig'] = h['rig']['version']; print(k.ljust(11), 'folded back to 16 joints the weights differ by', np.abs(rig.fold(rig.spread(I, W)) - kept).max().round(4), 'at most; joints used', len(np.unique(I[W > 0])))
    write(path, J)
if __name__ == '__main__': garments(ids=[a for a in sys.argv[1:] if a != '--garments']) if '--garments' in sys.argv else body()
