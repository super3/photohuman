"""Packs the parts of Google's GNM head model (v4.0, Apache 2.0) that the photo fit needs -> assets/photo/gnm.{json,bin} and points.json (the 729 points alone).
usage: bake_gnm.py gnm_head.npz glr_metadata.json out_folder
Identity: the first KI head directions plus the 3 eye directions; expression: the first directions of each region, right eye = mirrored left eye. Early directions are 16-bit, the rest 8-bit, each with its own scale."""
import sys, os, json, numpy as np
KI, WIDE, KE, KM, KT = 100, 12, 50, 100, 12          # identity, of those in 16 bit, per eye, lower face, tongue
def find(o, k):
    if isinstance(o, dict):
        if k in o: return o[k]
        o = list(o.values())
    if isinstance(o, list):
        for b in o:
            r = find(b, k)
            if r is not None: return r
def main(npz, meta, out):
    H = np.load(npz); T = H['template_vertex_positions']; B = H['vertex_identity_basis']; E = H['expression_basis']; W = H['skinning_weights']; n = len(T); li = np.array(find(json.load(open(meta)), 'landmark_indices')); names = [str(x) for x in H['vertex_group_names']]; g = lambda k: H['vertex_groups'][names.index(k)] > .5
    blob = bytearray(); man = {}
    def put(name, a, **kw):
        a = np.ascontiguousarray(a)
        while len(blob) % 4: blob.append(0)
        man[name] = dict(shape=list(a.shape), dtype=str(a.dtype), off=len(blob), **kw); blob.extend(a.tobytes())
    def basis(name, A, wide=0, on=None):                # (k, v, 3): per direction scale, v = the vertices that move
        if on is None: A8 = A
        else: put(name + 'On', np.where(on)[0].astype(np.uint16)); A8 = A[:, on]
        for part, a, bits in ((name + '16', A8[:wide], 16), (name + '8', A8[wide:], 8)):
            if not len(a): continue
            s = np.abs(a).max((1, 2)) / (2 ** (bits - 1) - 1); put(part, np.round(a / s[:, None, None]).astype(f'int{bits}')); put(part + 's', s.astype(np.float32))
    q = float(np.abs(T).max()) / 32767; put('tpl', np.round(T / q).astype(np.int16), scale=q); put('skin', np.round(W * 65535).astype(np.uint16)); put('joints', H['template_joint_positions'].astype(np.float32)); ids = np.r_[:KI, 170:173]; put('jointId', H['joint_identity_basis'][ids].astype(np.float32))
    put('lm', li.astype(np.uint16)); mir = H['mirror_indices']; d = np.linalg.norm((T[li] * [-1, 1, 1])[:, None] - T[li][None], axis=2); print('mirrored points at most mm apart', d.min(1).max() * 1e3); put('lmMirror', d.argmin(1).astype(np.uint16)); put('mirror', mir.astype(np.uint16))
    put('lmFace', (g('hockey_mask') | g('ears'))[li].astype(np.uint8)); put('lmTongue', g('tongue')[li].astype(np.uint8)); put('lmMask', g('hockey_mask')[li].astype(np.uint8))
    basis('id', B[:KI], WIDE); basis('iris', B[170:173], 0, np.abs(B[170:173]).max((0, 2)) > 0); e = E[:KE]; assert np.abs(E[100:200][:, mir] * [-1, 1, 1] - E[:100]).max() < 1e-4
    basis('eye', e, 4, np.abs(e).max((0, 2)) > 2e-6); m = E[200:200 + KM]; basis('mouth', m, 6, np.abs(m).max((0, 2)) > 2e-6); t = E[350:350 + KT]; basis('tongue', t, 2, np.abs(t).max((0, 2)) > 2e-6)
    os.makedirs(out, exist_ok=True); open(out + '/gnm.bin.tmp', 'wb').write(blob); json.dump(dict(source='Google GNM v4.0 head, Apache 2.0', nHead=n, identity=ids.tolist(), expression=[[0, KE], [100, KE], [200, KM], [350, KT]], arrays=man), open(out + '/gnm.json.tmp', 'w')); [os.replace(f'{out}/{f}.tmp', f'{out}/{f}') for f in ('gnm.bin', 'gnm.json')]
    json.dump(dict(tpl=[round(float(x), 5) for x in T[li].ravel()], face=''.join('1' if x else '0' for x in g('hockey_mask')[li]), mirror=d.argmin(1).tolist()), open(out + '/points.json', 'w'), separators=(',', ':'))   # enough for finding faces, without the big file
    print(len(blob) / 1e6, 'MB', {k: v['shape'] for k, v in man.items()})
if __name__ == '__main__': main(*sys.argv[1:4])
