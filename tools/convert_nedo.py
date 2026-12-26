#!/usr/bin/env python3
"""Turns the published weights of NeDO, the Neural Deformable Optimizer, into assets/cloth/nedo.bin for src/cloth/nedo.js.

  python3 tools/convert_nedo.py three-drape/public/nedo-48.bin            the network of width 48 that is used
  python3 tools/convert_nedo.py nedo/checkpoints/2026-12-05.pt out.bin    the original of width 96 (needs PyTorch), for comparisons

Sources: https://github.com/serdarozturk/three-drape (nedo-48.bin, trained there with NeDO's own code) and
https://github.com/zhojyu/nedo, both Apache 2.0. The numbers stay what they are, except that
 - scale and offset of every layer norm are multiplied into the matrix that follows it, so the shader only normalises,
 - all are stored as 16-bit floats, in the order in which the shader reads them: groups of four, matrices by columns.
File: "NEDO", length of the header, JSON {width, scale, at: {name: first group}}, then the numbers."""
import json, struct, sys
import numpy as np

def load(path):
    if path.endswith('.pt'):
        import torch
        c = torch.load(path, map_location='cpu', weights_only=True)
        return c['config']['network'], {k: v.double().numpy() for k, v in c['network'].items()}
    b = open(path, 'rb').read(); assert b[:4] == b'NEDO', 'not a three-drape weights file'
    n = struct.unpack('<I', b[4:8])[0]; h = json.loads(b[8:8 + n]); f = np.frombuffer(b, '<f4', offset=8 + n).astype(float)
    return h['config'], {k: f[t['offset']:t['offset'] + int(np.prod(t['shape']))].reshape(t['shape']) for k, t in h['tensors'].items()}

def layers(w):
    """name -> matrix and offset, with the layer norms multiplied in"""
    m = lambda k: (w[k + '.weight'], w[k + '.bias'])
    def after(norm, k): (a, b), (g, o) = m(k), m(norm); return a * g, b + a @ o
    return dict(in1=m('input_encoder.0'), in2=m('input_encoder.2'), mean=after('blocks.0.norm1', 'blocks.0.projection'), wide=after('blocks.0.norm2', 'blocks.0.mlp.0'), narrow=m('blocks.0.mlp.2'),
                dir1=after('output_norm', 'direction_head.0'), dir2=m('direction_head.2'), scale1=after('output_norm', 'scale_head.0'), scale2=m('scale_head.2'))

def columns(a):
    """matrix -> [groups of four outputs, inputs, 4]; short ones are filled up with zeros"""
    a = np.pad(a, ((0, -len(a) % 4), (0, 0))); return a.reshape(-1, 4, a.shape[1]).transpose(0, 2, 1)

def main(src, dst='assets/cloth/nedo.bin'):
    cfg, w = load(src); assert cfg['depth'] == 1; L = layers(w); at, out, n = {}, [], 0
    def put(name, a):
        nonlocal n
        a = np.asarray(a).reshape(-1, 4); at[name] = n; out.append(a); n += len(a)
    for k, (a, b) in L.items():
        if k in ('wide', 'narrow'): continue
        put(k, columns(a)); put(k + '_b', columns(b[:, None]))
    put('narrow_b', columns(L['narrow'][1][:, None]))
    # the widest layer is computed four numbers at a time: offset, then the way in, then the way out
    wide, b, narrow = columns(L['wide'][0]), columns(L['wide'][1][:, None]), columns(L['narrow'][0])
    put('mlp', np.concatenate([np.concatenate([b[k], wide[k], narrow[:, 4 * k:4 * k + 4].reshape(-1, 4)]) for k in range(len(wide))]))
    head = json.dumps({'width': cfg['width'], 'scale': cfg['initial_scale'], 'at': at}).encode(); head += b' ' * (-len(head) % 8)
    data = np.concatenate(out).astype('<f2'); assert np.isfinite(data).all()
    open(dst, 'wb').write(b'NEDO' + struct.pack('<I', len(head)) + head + data.tobytes()); print(dst, 8 + len(head) + data.nbytes, 'bytes, width', cfg['width'])

if __name__ == '__main__': main(*sys.argv[1:])
