"""The people behind the Random button: python3 tools/people/more.py <folder> <id>=<name>...   turns finished people into assets/people/<id>/.
<folder>/<name>_albedo.jpg, _relief.jpg, _base.bin (float32 x y z of the body mesh) and _je.json ({joints, eyes}) are what the photo code (src/photo) makes of a portrait; here the portraits are of people who do not exist.
Their looks and names are in cast.json (`more`); afterwards run people/cast.py, which writes index.json."""
import json, os, shutil, sys, numpy as np
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'people'); src, *who = sys.argv[1:]
for w in who:
    i, n = w.split('='); o = f'{R}/{i}'; os.makedirs(o, exist_ok=True); b = np.fromfile(f'{src}/{n}_base.bin', np.float32); je = json.load(open(f'{src}/{n}_je.json')); s = float(np.abs(b).max() / 32767)
    q = np.round(b / s).astype(np.int16).tobytes(); q += b'\0' * (-len(q) % 4); open(f'{o}/mesh.bin', 'wb').write(q + np.concatenate([je['joints'], *je['eyes']]).astype(np.float32).tobytes()); json.dump(dict(scale=s), open(f'{o}/scale.json', 'w'))
    for f in ('albedo', 'relief'): shutil.copyfile(f'{src}/{n}_{f}.jpg', f'{o}/{f}.jpg')
    print(i, len(b) // 3, 'points', round(s * 1e3, 5), 'mm a step')
