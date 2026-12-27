# Photohuman in Blender

1. In Photohuman, open the "More" menu and choose **Save as 3D model**. Turn on **Every hair, light and camera** if you want the picture as it is in the app. The dialog also links to the add-on.
2. In Blender 4.5 or newer: Edit > Preferences > Add-ons > Install from Disk, choose `photohuman_import.py` and switch it on.
3. File > Import > **Photohuman (.glb)**, then press F12.

Or from a terminal: `blender -P tools/blender/photohuman_import.py -- person.glb --save person.blend --render picture.png --samples 128`

Blender's ordinary glTF import opens the file too: with the same shape, skeleton and face shapes, but plainer skin and eyes.

| | Every file | Saved with "Every hair, light and camera" |
|---|---|---|
| Skin, eyes, mouth, cloth, glasses | light travels inside the skin, eyes are wet, lenses are clear | the same |
| Hair on the head | strips | every hair as a curve; the strips are there too, hidden |
| Scene | the person is added to the open one | a new one with the light of the place, lamps, camera and film curve of the app |

**Good to know.** The person stands at rest and looks ahead; pose and expression are yours to set, with the bones and the shape keys. Hair curves follow the head as one piece, so long hair does not bend at the shoulders. Brows, lashes and beards stay strips, because they follow the face. Cycles follows light and the app estimates it, so the two pictures are close, not equal: lamps from behind shine more strongly on dark hair. The room is a finished picture for this camera; if you move the camera, take it out of the nodes of the world, and the panorama that lights the person is behind them. Long hair takes much longer to render than short hair; fewer samples help. If Blender is set up to use the graphics card, the new scene uses it.

Written by NandaIda ([pull request 24](https://github.com/super3/photohuman/pull/24)) and adapted since. MIT License.
