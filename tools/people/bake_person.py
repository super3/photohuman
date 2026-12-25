"""One member of the cast, from a fitted portrait of an invented person: assets/people/<id>/{mesh.bin, scale.json, albedo.jpg, relief.jpg}.
usage: bake_person.py <id> fit.npz photo.png          fit.npz from fit.py; run cast.py afterwards
The shape is written by shape.py, the skin by bake_person.mjs, which runs the same code as photos people add in the browser (src/photo/texture.js)."""
import os, subprocess, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__))
def bake(pid, fit, photo):
    with tempfile.TemporaryDirectory() as t:                                                    # shape.py looks for <id>_a.npz in one folder
        os.symlink(os.path.abspath(fit), f'{t}/{pid}_a.npz'); subprocess.run([sys.executable, H + '/shape.py', pid], check=True, env={**os.environ, 'HE_FITS': t})
    subprocess.run(['node', H + '/bake_person.mjs', pid, fit, photo], check=True)
if __name__ == '__main__': bake(*sys.argv[1:4])
