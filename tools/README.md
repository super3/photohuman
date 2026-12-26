# Tools

The app needs none of this: everything these scripts make is already in `assets/`. They are here so the assets can be changed and made again.

## What they need

Python 3.12 or newer with `numpy scipy pillow opencv-python`, and for single tools `numba` (clothes), `trimesh embreex` (skin), `onnx ai-edge-litert` (photo models), `torch diffusers transformers` (new faces), `torch transformers scipy huggingface_hub` (`bake_sounds.py`) and Google's own [`google-gnm`](https://github.com/google/GNM) (`bake_geometry.py`; with its prediction extras also for fitting faces, `people/fit.py`). The `.mjs` tools need Node; `shot.mjs` and `people/thumbs.mjs` also need Playwright, `bake_voice.mjs` also ffmpeg with MP3 support.

Downloads go into `models/` in the root of the repository (git ignores it), or into the folder that `HE_MODELS` names. Get only what your tool needs:

| Folder | What | From |
|---|---|---|
| `models/gnm/` | `gnm_head.npz`, `gnm_body.npz`, `gnm_openxr_head.npz` | [google/gnm-v4](https://huggingface.co/google/gnm-v4/tree/main/v4_0) |
| `models/GNM/` | a checkout of the code (one list of landmarks is read from it). On macOS and Windows that would be the same folder as `models/gnm/`: put it elsewhere and set `HE_GNM_SRC` to it | [google/GNM](https://github.com/google/GNM) |
| `models/pred/ck/glr_large/` | `model.tflite`, `metadata.json` | [google/glr-v4](https://huggingface.co/google/glr-v4/tree/main/v4_0/tflite/glr_head_large) |
| `models/pred/ck/gmr/` | `model.tflite`, `metadata.json` | [google/gmr-v4](https://huggingface.co/google/gmr-v4/tree/main/v4_0/tflite/gmr_head) |
| `models/hdri/` | `<name>.hdr`, 2K | [Poly Haven](https://polyhaven.com), names in `../docs/CREDITS.md` |
| `models/hdri8k/` | `<name>.hdr`, 8K, for the floors (`bake_floor.py` needs the 2K file as well) | Poly Haven |
| `models/klein/` | the whole model, only for inventing new faces | [FLUX.2-klein-4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) |
| any folder | `model.tflite` and `metadata.json` of the small face network, for `photo/convert_glr.py` and `photo/bake_gnm.py` (paths are arguments) | [google/glr-v4](https://huggingface.co/google/glr-v4/tree/main/v4_0/tflite/glr_head_small) |
| any folder | for `bake_voice.mjs`: the packed voice model as `model.bin` | `phonon-31m-en-webgpu`, link in `../docs/CREDITS.md` |
| the same folder | `tokenizer.json` (there `tokenizer.5.0.0.json`) and the voices as `<Name>.safetensors` | `phonon-31m-en` and `phonon-voices`, links there |
| any folder | the dictionaries for `bake_voice.py` (paths are arguments) | links there |

## What makes what

| Tool | Makes |
|---|---|
| `bake_geometry.py` (with `bodykit.py`, `bodyshape.py`, `rimfade.py`, `gnmio.py`) | `assets/human.*`: mesh, skeleton, expressions, face and body sliders |
| `bodymix.py` | adds to `assets/human.*` the shapes that belong to several sliders together: a man's chest, also a heavy and a strong one. Its tables are centimetres at given places; it needs only numpy and scipy, changes nothing else in the files and may be run again at any time. `bake_geometry.py` runs it by itself |
| `bake_skin.py`, `bake_eyes.py`, `bake_teeth.py` | `assets/tex/skin_*`, `eye_*`, `mouth_*` |
| `bake_garments.py` | `assets/garments/*` and the fabric tiles; `--sheet` makes only the coarse sheets for moving cloth (`<id>_sim.bin`) from the finished tops, in seconds |
| `bake_env.py`, `bake_floor.py` | `assets/env/*`: rooms, their lights and floors |
| `bake_voice.mjs` | `assets/voice/`: the voice model in parts, the voices, the recorded speeches |
| `bake_voice.py` | `assets/voice/words_*`, `guess_*`: how words are pronounced |
| `bake_sounds.mjs`, `bake_sounds.py` | `assets/voice/sounds.bin`: how to find each speech sound, for the lips |
| `phonon.ts` | `vendor/phonon/phonon.js`, from the sources of the voice runtime (steps at its top) |
| `photo/bake_gnm.py`, `photo/convert_glr.py` | `assets/photo/*`: the parts of GNM and the face networks that run in the browser |
| `convert_nedo.py` | `assets/cloth/nedo.bin`: the network that moves the cloth, from the file `public/nedo-48.bin` of [three-drape](https://github.com/serdarozturk/three-drape) |
| `people/*` | `assets/people/*`: the built-in people |
| `shot.mjs` | a still of the app without a window, for tests |
| `test_cloth.py` (with `cloth_ref.py`, `run_cloth.mjs`) | checks of the cloth solver against an exact solution, and pictures of them if `CLOTH_PICTURES` names a folder. `stages` and `count` take seconds, the falling and hanging sheets minutes, `sweatshirt` and `long` up to an hour without a graphics chip |

Not made by any of these: `assets/photo/seg.tflite` (Google's model with 16-bit weights, see `../docs/CREDITS.md`), the small pictures in `assets/env/thumbs/` and `assets/from2.bin` (carries over people saved with an earlier body).

`head_to_body.npy` says which vertex of GNM's body model matches which vertex of its head model.

## The built-in people

`people/source/` holds what each of them was made from: a portrait of somebody who does not exist (`<id>_front.png`, made by `people/scan.py`) and the GNM head fitted to it (`<id>_a.npz`, made by `people/fit.py`).

```bash
python3 tools/people/bake_person.py mei tools/people/source/mei_a.npz tools/people/source/mei_front.png
```

Then run `people/cast.py`, which writes names and looks from `cast.json` into `index.json`. Three faces were touched up afterwards: `people/retouch.py <in> <out>` (Samuel, Tomas, Ingrid), then `people/relax.py <in> <out>` (Samuel, Tomas; `WHO=tomas` for one of them). Both take a folder of people and a folder for the result. Run them once on a fresh bake, never twice; `retouch.py` always does all three, so copy back only the face you baked again. `people/thumbs.mjs` makes the little portraits and comes last.

After a change of a man's chest (`chestMan` in `bodymix.py`): `python3 tools/bodymix.py`, then `python3 tools/bake_garments.py sweatshirt hoodie turtleneck shirt tee --sim --only man --cache DIR`, with the folder of the last full bake: the women's drapes are taken from there. Add `--on` to take the men's drapes there over to the new chest instead of sewing them anew; after a change of a few millimetres that is enough and keeps the folds. The present ones were made in two steps: sewn anew on a first version of the chest (only shirt and tee with `--on` even then, because the shirt sewn anew stood off at the front like a bell), then all five with `--on`; a last change of the table under cloth that stands off there needed only the export. The other tables of `bodymix.py` need no new drape.

After a change of the body itself, run in this order: `bake_geometry.py`, `people/shape.py`, `people/cast.py`, `bake_skin.py masks zones body`, `bake_garments.py --sim`. `people/shape.py` starts from `people/source/` again and so brings back the frown of Samuel and Tomas. Right after it run `python3 tools/people/relax.py assets/people /tmp/relaxed` and copy only `mesh.bin` and `scale.json` of these two back to `assets/people/`; their pictures are already done.
