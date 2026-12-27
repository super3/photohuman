# Photohuman in Blender

1. In Photohuman, open the “…” menu and choose **Export to Blender**. It saves `photohuman-<name>.glb`.
2. In Blender 4.5 or newer: Edit > Preferences > Add-ons > Install from Disk, choose `photohuman_import.py` and switch it on.
3. File > Import > **Photohuman (.glb)**, then press F12.

Or from a terminal: `blender -P tools/blender/photohuman_import.py -- person.glb --save person.blend --render picture.png --samples 128`

Blender's ordinary glTF import opens the file too, but without hair, light and backdrop.

**The same as in the app:** shape, pose, expression keys, camera, backdrop, film curve. **Close, but not equal:** light on skin, eyes, cloth and hair, because Cycles follows light and the app estimates it. Lamps from behind shine more strongly on dark hair, and red hair looks a little darker. **Not included:** the fine down on the skin, single yarns of the cloth below about 0.3 mm, movement and moving cloth.

If the app says “Not in the file: …” after an export, that kind of object has a shader of its own that the exporter does not know; add it in `src/export/blender.js`.

The backdrop is a finished picture for the exported camera. For another view, show the object `Room` (hidden at first) and disconnect the backdrop in the world's nodes. Long hair takes much longer to render than short hair; fewer samples help.
