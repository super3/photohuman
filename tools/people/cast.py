"""Writes assets/people/index.json: names, short descriptions and each person's default look."""
import json, os
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'people') + '/'
CAST = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cast.json')))
out = []
for c in CAST:
    if not os.path.exists(R + c['id'] + '/mesh.bin'): continue
    scale = json.load(open(R + c['id'] + '/scale.json'))['scale']; out.append(dict(id=c['id'], name=c['name'], blurb=c['blurb'], scale=scale, **{k: f"{c['id']}/{f}" for k, f in dict(thumb='thumb.jpg', mesh='mesh.bin', albedo='albedo.jpg', relief='relief.jpg').items()}, params=c['params']))
json.dump(out, open(R + 'index.json', 'w'), indent=1); print([p['id'] for p in out])
