"""Writes assets/from<N>.bin, which carries people kept on a device or in a file over from body N to the present one (`renew` in src/people.js).
usage: carry_over.py folder     folder = human.json and human.bin of the earlier release, for example: git show v2:assets/human.bin > old/human.bin
Run it after every change of the neutral body or pose, once per earlier body that people can still have, and list the numbers in MOVES in src/people.js.
Contents: how far each vertex moved (int16, micrometres), padding to four bytes, how far each joint moved (float32, metres). The sliders are not touched: if they now mean something else, `renew` has to convert them."""
import sys, os, json, numpy as np
A = os.environ.get('HE_OUT') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
def body(d):
    m = json.load(open(f'{d}/human.json')); b = open(f'{d}/human.bin', 'rb').read(); return m, *(np.frombuffer(b, np.float32, int(np.prod(m['arrays'][k]['shape'])), m['arrays'][k]['off']) for k in ('base', 'joints'))
if len(sys.argv) != 2: sys.exit(__doc__)
(old, b0, j0), (new, b1, j1) = body(sys.argv[1]), body(A); n = old.get('stance', 0)
if n >= new.get('stance', 0): sys.exit(f'body {n} is not older than the present one ({new.get("stance", 0)}): raise `stance` in bake_geometry.py first')
if len(b0) != len(b1) or not np.allclose(old['eyes'], new['eyes'], atol=1e-6): sys.exit('another mesh, or eyes in another place: these differences are not enough')
d = np.rint((b1.astype(float) - b0) * 1e6)
if abs(d).max() > 32767: sys.exit(f'a vertex moved {abs(d).max() / 1e4:.1f} cm: too far for this format')
q = d.astype(np.int16).tobytes(); open(f'{A}/from{n}.bin', 'wb').write(q + b'\0' * (-len(q) % 4) + (j1 - j0).tobytes()); print(f'from{n}.bin: up to {abs(d).max() / 1e3:.1f} mm. Now add {n} to MOVES in src/people.js.')
