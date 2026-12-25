"""Rebuilds Google's GNM Landmark Regressor "small" (glr_head_small_v4_0, Apache 2.0) as an ONNX graph for onnxruntime-web, and packs its weights.
usage: convert_glr.py glr_small.tflite out_folder 12 (weight bits: 8 loses accuracy, 16 is larger)   |   convert_glr.py face_landmarker.task out_folder        needs onnx, onnxruntime, ai-edge-litert (only to read the original), numpy
glr.onnx = graph with outside weights; glr.bin = those weights in a compact form that src/photo/glr.js expands to float32 (layout in glr.json)."""
import sys, os, json, numpy as np, onnx
from onnx import helper as h, TensorProto as TP, numpy_helper as nh
from ai_edge_litert import schema_py_generated as S
NM = {v: k for k, v in vars(S.BuiltinOperator).items() if not k.startswith('_')}
DT = {0: np.float32, 1: np.float16, 2: np.int32, 3: np.uint8, 4: np.int64, 6: bool, 9: np.int8}
def read(path):
    buf = open(path, 'rb').read(); m = S.ModelT.InitFromObj(S.Model.GetRootAs(buf, 0)); g = m.subgraphs[0]; C = {}
    for i, t in enumerate(g.tensors):
        b = m.buffers[t.buffer]; d = b.data; d = np.frombuffer(buf, np.uint8, b.size, b.offset) if d is None and getattr(b, 'size', 0) > 1 else d
        if d is not None: C[i] = np.frombuffer(bytes(d), DT[t.type]).reshape([] if t.shape is None else [int(x) for x in t.shape])
    ops_ = [(NM[max((c := m.operatorCodes[o.opcodeIndex]).builtinCode, c.deprecatedBuiltinCode)], [int(i) for i in o.inputs], [int(i) for i in o.outputs], vars(o.builtinOptions) if o.builtinOptions else {}) for o in g.operators]; ops = []
    for q in ops_:                                             # half-float weights
        if q[0] == 'DEQUANTIZE': C[q[2][0]] = C[q[1][0]].astype(np.float32)
        else: ops.append(q)
    return ops, C, [int(i) for i in g.inputs], [int(i) for i in g.outputs], {i: [int(x) for x in t.shape] if t.shape is not None else [] for i, t in enumerate(g.tensors)}
def build(ops, C, ins, outs, shape):
    nodes, W, chw, n = [], {}, set(), [0]; T = lambda i: f't{i}'
    def K(a, name=None): name = name or f'k{len(W)}'; W[name] = np.ascontiguousarray(a); return name
    def E(op, i, o=None, **a):
        n[0] += 1; o = o or f'x{n[0]}'; nodes.append(h.make_node(op, i, [o], name=f'{op}_{n[0]}', **a)); return o
    def V(i, want=False):                                     # value of tensor i; want: channels-first
        if i in C: a = C[i]; return K(a.transpose(0, 3, 1, 2) if want and a.ndim == 4 else a, f'c{i}{"n" if want else ""}')
        if i in chw and not want: return E('Transpose', [T(i)], perm=[0, 2, 3, 1])
        if i not in chw and want: return E('Transpose', [T(i)], perm=[0, 3, 1, 2])
        return T(i)
    act = lambda a, x, o: E('Relu', [x], o) if a.get('fusedActivationFunction') == 1 else x
    prod = {o: k for k, (_, _, os_, _) in enumerate(ops) for o in os_}; use = {}
    for k, (_, i, _, _) in enumerate(ops): [use.setdefault(x, []).append(k) for x in i]
    ln = {}                                                   # (x - mean) / sqrt(var + 1e-6) * scale + bias is one LayerNormalization
    for k, (op, i, o, a) in enumerate(ops):
        if op != 'RSQRT': continue
        for m in use[o[0]]:
            s = next(x for x in ops[m][1] if x != o[0]); p = use[ops[m][2][0]][0]; d = next(x for x in ops[p][1] if x != ops[m][2][0]); q = use[ops[p][2][0]][0]; b = next(x for x in ops[q][1] if x != ops[p][2][0]); assert s in C and b in C and ops[prod[d]][0] == 'SUB' and ops[q][0] == 'ADD'
            ln[q] = (ops[prod[d]][1][0], s, b)
    for k, (op, i, o, a) in enumerate(ops):
        y = T(o[0]); fin = lambda x, a=a, y=y: E('Relu', [x], y) if a.get('fusedActivationFunction') == 1 else nodes[-1].output.__setitem__(0, y)
        if k in ln: x, s, b = ln[k]; E('LayerNormalization', [V(x), K(C[s].ravel(), f'c{s}'), K(C[b].ravel(), f'c{b}')], y, axis=-1, epsilon=1e-6)
        elif op in ('CONV_2D', 'DEPTHWISE_CONV_2D'):
            w = C[i[1]]; dw = op[0] == 'D'; w = w.transpose(3, 0, 1, 2) if dw else w.transpose(0, 3, 1, 2); st = [a['strideH'], a['strideW']]; ks = list(w.shape[2:]); pad = [0] * 4
            if a['padding'] == 0:
                for z in range(2): t = max((shape[o[0]][1 + z] - 1) * st[z] + ks[z] - shape[i[0]][1 + z], 0); pad[z] = t // 2; pad[2 + z] = t - t // 2
            x = V(i[0], True); chw.add(o[0]); E('Conv', [x, K(w, f'c{i[1]}'), V(i[2])], kernel_shape=ks, strides=st, pads=pad, group=w.shape[0] if dw else 1); fin(nodes[-1].output[0])
        elif op == 'RELU': (chw.add(o[0]) if i[0] in chw else 0); E('Relu', [T(i[0])], y)
        elif op == 'PAD': p = C[i[1]][[0, 3, 1, 2]]; chw.add(o[0]); E('Pad', [V(i[0], True), K(p.T.ravel().astype(np.int64), f'c{i[1]}n')], y)
        elif op == 'MAX_POOL_2D': assert a['filterWidth'] == a['strideW'] == 2; chw.add(o[0]); E('MaxPool', [V(i[0], True)], y, kernel_shape=[2, 2], strides=[2, 2])
        elif op == 'FULLY_CONNECTED': x = E('MatMul', [V(i[0]), K(C[i[1]].T, f'c{i[1]}')]); E('Add', [x, V(i[2])], y) if len(i) > 2 and i[2] >= 0 else fin(x)
        elif op == 'BATCH_MATMUL':
            p = lambda q, t: E('Transpose', [q], perm=[*range(len(shape[t]) - 2), len(shape[t]) - 1, len(shape[t]) - 2]); E('MatMul', [p(V(i[0]), i[0]) if a.get('adjX') else V(i[0]), p(V(i[1]), i[1]) if a.get('adjY') else V(i[1])], y)
        elif op == 'RESHAPE': E('Reshape', [V(i[0]), K(np.array(shape[o[0]], np.int64), f's{o[0]}')], y)
        elif op == 'TRANSPOSE': E('Transpose', [V(i[0])], y, perm=[int(x) for x in C[i[1]]])
        elif op == 'MEAN': E('ReduceMean', [V(i[0]), K(C[i[1]].astype(np.int64).ravel(), f'c{i[1]}l')], y, keepdims=int(len(shape[o[0]]) == len(shape[i[0]])))
        elif op == 'RSQRT': E('Reciprocal', [E('Sqrt', [V(i[0])])], y)
        elif op == 'SOFTMAX': assert a.get('beta', 1) == 1; E('Softmax', [V(i[0])], y, axis=-1)
        elif op == 'GELU': E('Gelu', [V(i[0])], y, approximate='tanh' if a.get('approximate') else 'none')
        elif op == 'CAST': E('Cast', [V(i[0])], y, to=TP.FLOAT)
        elif op == 'SELECT': E('Where', [V(j) for j in i], y)
        elif op == 'CONCATENATION': E('Concat', [V(j) for j in i], y, axis=a['axis'])
        elif op in ('ADD', 'SUB', 'MUL', 'DIV', 'MINIMUM', 'ABS', 'SIGN', 'EXP', 'LESS_EQUAL'):
            both = len(i) > 1 and any(j in chw for j in i); E({'ADD': 'Add', 'SUB': 'Sub', 'MUL': 'Mul', 'DIV': 'Div', 'MINIMUM': 'Min', 'ABS': 'Abs', 'SIGN': 'Sign', 'EXP': 'Exp', 'LESS_EQUAL': 'LessOrEqual'}[op], [V(j, both) for j in i]); both and chw.add(o[0]); fin(nodes[-1].output[0])
        else: raise SystemExit('unknown op ' + op)
    need, keep = {T(x) for x in outs}, []                      # drop what the fused parts no longer need
    for q in reversed(nodes):
        if q.output[0] in need: keep.append(q); need.update(q.input)
    keep = keep[::-1]; W = {k: v for k, v in W.items() if k in need}
    return h.make_model(h.make_graph(keep, 'g', [h.make_tensor_value_info(T(ins[0]), TP.UINT8 if ops[0][0] == 'CAST' else TP.FLOAT, shape[ins[0]])], [h.make_tensor_value_info(T(x), TP.FLOAT, shape[x]) for x in outs], [nh.from_array(v, k) for k, v in W.items()]), opset_imports=[h.make_opsetid('', 20)], ir_version=9)
def twelve(q): q = np.append(q, [0] * (len(q) % 2)).astype(np.int32) & 4095; a, b = q[::2], q[1::2]; return np.stack([a & 255, a >> 8 | (b & 15) << 4, b >> 4], 1).astype(np.uint8).tobytes()      # two numbers in three bytes
def pack(m, bits):
    """Takes the big weights out of the graph. 16: half floats. 8, 12: whole numbers with one float32 scale per output channel (thin per-channel filters stay half floats).
    Returns (compact bytes, layout [[kind, channels, per channel, channels last]] or [[16, count]], graph that expects float32 weights beside it, graph with the rounded weights inside for tests)."""
    data, lay, at, full = [], [], 0, onnx.ModelProto(); full.CopyFrom(m)
    for t, u in zip(m.graph.initializer, full.graph.initializer):
        a = nh.to_array(t)
        if a.dtype != np.float32 or a.size < 1024: continue
        conv = next(q for q in m.graph.node if t.name in q.input).op_type == 'Conv'; ax = 0 if conv else a.ndim - 1
        if bits < 16 and a.ndim > 1 and a.size > 4096 and not (conv and a.shape[1] == 1):
            n = 2 ** (bits - 1) - 1; v = np.moveaxis(a, ax, 0).reshape(a.shape[ax], -1); top = np.maximum(np.abs(v).max(1) / n, 1e-12); best, err = top.copy(), np.full(len(top), np.inf)
            for f in np.linspace(.7, 1, 13): s = top * f; e = ((np.clip(np.round(v / s[:, None]), -n, n) * s[:, None] - v) ** 2).sum(1); k = e < err; err[k] = e[k]; best[k] = s[k]
            s = best.astype(np.float32); q = np.clip(np.round(v / s[:, None]), -n, n).astype(np.int8 if bits == 8 else np.int16); r = np.moveaxis((q * s[:, None]).reshape([a.shape[ax]] + [x for j, x in enumerate(a.shape) if j != ax]), 0, ax); b = s.tobytes() + (q.tobytes() if bits == 8 else twelve(q.ravel())); L = [bits, a.shape[ax], v.shape[1], int(ax != 0)]
        else: f = a.astype(np.float16); r = f.astype(np.float32); b = f.tobytes(); L = [16, a.size]
        lay.append(L); data.append(b + b'\0' * (-len(b) % 4)); r = np.ascontiguousarray(r, np.float32); u.CopyFrom(nh.from_array(r, t.name)); t.ClearField('raw_data'); t.data_location = TP.EXTERNAL
        for k, v in (('location', 'w'), ('offset', at), ('length', a.size * 4)): e = t.external_data.add(); e.key, e.value = k, str(v)
        at += a.size * 4
    return b''.join(data), lay, at, m, full
def half(m):
    """Small models: all weights stay inside, as half floats."""
    for t in list(m.graph.initializer):
        a = nh.to_array(t)
        if a.dtype == np.float32: n = t.name; t.CopyFrom(nh.from_array(a.astype(np.float16), n + 'h')); m.graph.node.insert(0, h.make_node('Cast', [n + 'h'], [n], to=TP.FLOAT))
    return m
if __name__ == '__main__':
    if sys.argv[1].endswith('.task'):                          # the face finder inside vendor/mediapipe/face_landmarker.task (BlazeFace short range, Apache 2.0) -> faces.onnx
        import zipfile, tempfile; d = tempfile.mkdtemp(); zipfile.ZipFile(sys.argv[1]).extract('face_detector.tflite', d); m = half(build(*read(d + '/face_detector.tflite'))); onnx.checker.check_model(m, full_check=True); onnx.save(m, sys.argv[2] + '/faces.onnx'); sys.exit()
    src, out, bits = sys.argv[1], sys.argv[2], int((sys.argv[3:] or ['16'])[0]); os.makedirs(out, exist_ok=True); m = build(*read(src)); onnx.checker.check_model(m, full_check=True)
    if os.environ.get('HE_DBG'): onnx.save(m, os.environ['HE_DBG'] + '_f32.onnx')
    data, lay, size, m, full = pack(m, bits)
    if os.environ.get('HE_DBG'): onnx.save(full, os.environ['HE_DBG'] + f'_{bits}.onnx')
    open(out + '/glr.onnx', 'wb').write(m.SerializeToString()); open(out + '/glr.bin', 'wb').write(data)
    json.dump({'size': size, 'layout': lay}, open(out + '/glr.json', 'w'), separators=(',', ':')); print(len(m.graph.node), 'nodes,', len(data) / 1e6, 'MB')
