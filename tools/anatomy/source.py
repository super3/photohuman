"""Reads ecorche.glb into plain arrays: out/source.npz (V metres, F, C colours 0..255, part ranges) and out/source.json (names)."""
import json, struct, numpy as np, os
from place import A
def read(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); B = 20 + n + 8
    T = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}; K = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; d = np.dtype(T[a['componentType']]); k = K[a['type']]; st = v.get('byteStride', d.itemsize * k); o = B + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.lib.stride_tricks.as_strided(np.frombuffer(b, d, (a['count'] - 1) * st // d.itemsize + k, o), (a['count'], k), (st, d.itemsize)).copy()
    V, F, C, P = [], [], [], []; nv = nf = 0
    for nd in j['nodes']:
        if 'mesh' not in nd: continue
        p = j['meshes'][nd['mesh']]['primitives'][0]; v = acc(p['attributes']['POSITION']) * 1e-4; f = acc(p['indices']).reshape(-1, 3).astype(int); c = acc(p['attributes']['COLOR_0'])
        P.append(dict(nd['extras'], v0=nv, v1=nv + len(v), f0=nf, f1=nf + len(f))); V.append(v); F.append(f + nv); C.append(c); nv += len(v); nf += len(f)
    return np.concatenate(V), np.concatenate(F), np.concatenate(C), P
if __name__ == '__main__':
    V, F, C, P = read(A + '/src/ecorche/model/ecorche.glb'); np.savez_compressed(A + '/out/source.npz', V=V.astype(np.float32), F=F.astype(np.int32), C=C); json.dump(P, open(A + '/out/source.json', 'w'), indent=0)
    print(V.shape, F.shape, len(P), V.min(0), V.max(0)); print('alpha', np.unique(C[:, 3])[:9], 'welded?', len(np.unique(V, axis=0)))
    for l in ('skeleton', 'deep muscles', 'superficial muscles'): Q = [p for p in P if p['layer'] == l]; print(l, len(Q), 'verts', sum(p['v1'] - p['v0'] for p in Q), 'tris', sum(p['f1'] - p['f0'] for p in Q))
