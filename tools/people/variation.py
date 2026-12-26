"""How real faces vary, for the Random button: python3 tools/people/variation.py   (writes src/faces.js; run it again after a change of the cast or of the face sliders)
Google's identity sampler gives 300 women and 300 men of each of its groups. Their measurements (those of the sliders, bake_geometry.py) are brought to slider units; the main directions in which they
vary together, and where each of the cast stands from the average, go into the file. src/random.js draws from that: features that belong together change together, and nobody is odd in six ways at once."""
import os, sys, json, numpy as np
HOME = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HOME + '/..')
from gnmio import *
from gnm.shape import semantic_sampler as SS
KEEP = 12; H = head(); BH = H['vertex_identity_basis']; TH = H['template_vertex_positions']; hg = lambda n: np.where(group(H, n))[0]
lm = [l.split() for l in landmarks68().strip().splitlines()]; LI = np.array([[int(f[0]), int(f[2]), int(f[4])] for f in lm]); LW = np.array([[float(f[1]), float(f[3]), float(f[5])] for f in lm], np.float32)
src = open(HOME + '/../bake_geometry.py').read(); K = 170; exec(src[src.index('def measures(v):'):src.index("print('slider sigma mm'")])   # the measurements and the sliders exactly as baked: measures, names, J, Z
vec = lambda v: np.array([measures(v)[n] for n in names]); M0 = vec(TH); full = np.stack([vec(TH + b * .5) - vec(TH - b * .5) for b in BH], 1); toSlider = np.linalg.inv(J @ Z)
S = SS.IdentitySampler(); rng = np.random.default_rng(3); r3 = lambda a: [round(float(x), 3) for x in a]; mean, out = {}, {}
for key, g in (('women', SS.Gender.FEMALE), ('men', SS.Gender.MALE)):
    X = [np.asarray(S.sample_identity(g, e, num_samples=300, rng=rng)) @ full.T for e in SS.Ethnicity]; mean[key] = np.mean([x.mean(0) for x in X], 0)
    w, V = np.linalg.eigh(toSlider @ np.mean([np.cov(x.T) for x in X], 0) @ toSlider.T); o = np.argsort(-w)[:KEEP]; print(key, 'kept', round(float(w[o].sum() / w.sum()), 2)); out[key] = [r3(V[:, i] * np.sqrt(w[i])) for i in o]
at = {}
for p in json.load(open(HOME + '/../../assets/people/index.json')):
    at[p['id']] = r3(toSlider @ (full @ np.load(f"{HOME}/source/{p['id']}_a.npz")['identity'] - mean['men' if p['params']['body']['figure'] > 0 else 'women']))
line = lambda a: json.dumps(a, separators=(',', ':'))
with open(HOME + '/../../src/faces.js', 'w') as f:
    f.write('// Written by tools/people/variation.py: how real faces vary (Google GNM, Apache 2.0), in units of the face sliders.\n// women, men: directions in which features change together, one ordinary step each. at: where the cast stand from the average of their sex.\n')
    f.write(f"export const names = {line(names)};\n" + ''.join(f"export const {k} = [\n{chr(10).join('  ' + line(r) + ',' for r in v)}\n];\n" for k, v in out.items()) + 'export const at = {\n' + '\n'.join(f'  {k}: {line(v)},' for k, v in at.items()) + '\n};\n')
