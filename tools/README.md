# Tools

The app needs none of this: everything these scripts make is already in `assets/`. They are here so the assets can be changed and made again.

## What they need

Python 3.12 or newer with `numpy scipy pillow opencv-python`, and for single tools `numba` (clothes, bent knees), `trimesh embreex` (skin), `onnx ai-edge-litert` (photo models), `torch diffusers transformers` (new faces), `torch transformers onnxruntime scikit-image trimesh xatlas fast-simplification omegaconf einops` (rooms), `torch transformers scipy huggingface_hub` (`bake_sounds.py`) and Google's own [`google-gnm`](https://github.com/google/GNM) (`bake_geometry.py`; with its prediction extras also for fitting faces, `people/fit.py`). The `.mjs` tools need Node; `shot.mjs`, `people/thumbs.mjs` and `evaluate/` also need Playwright, `bake_voice.mjs` also ffmpeg with MP3 support.

Downloads go into `models/` in the root of the repository (git ignores it), or into the folder that `HE_MODELS` names. Get only what your tool needs:

| Folder | What | From |
|---|---|---|
| `models/gnm/` | `gnm_head.npz`, `gnm_body.npz`, `gnm_openxr_head.npz` | [google/gnm-v4](https://huggingface.co/google/gnm-v4/tree/main/v4_0) |
| `models/GNM/` | a checkout of the code (one list of landmarks is read from it). On macOS and Windows that would be the same folder as `models/gnm/`: put it elsewhere and set `HE_GNM_SRC` to it | [google/GNM](https://github.com/google/GNM) |
| `models/pred/ck/glr_large/` | `model.tflite`, `metadata.json` | [google/glr-v4](https://huggingface.co/google/glr-v4/tree/main/v4_0/tflite/glr_head_large) |
| `models/pred/ck/gmr/` | `model.tflite`, `metadata.json` | [google/gmr-v4](https://huggingface.co/google/gmr-v4/tree/main/v4_0/tflite/gmr_head) |
| `models/hdri/` | `<name>.hdr`, 2K | [Poly Haven](https://polyhaven.com), names in `../docs/CREDITS.md` |
| `models/hdri8k/` | `<name>.hdr`, 8K, for the rooms (`bake_rooms.py` needs the 2K file as well) | Poly Haven |
| `models/sam2.1-hiera-small/`, `models/lama_fp32.onnx` | cuts out furniture, paints what stood behind it (`bake_rooms.py`) | [facebook/sam2.1-hiera-small](https://huggingface.co/facebook/sam2.1-hiera-small), [Carve/LaMa-ONNX](https://huggingface.co/Carve/LaMa-ONNX) |
| `models/TripoSR/` | `config.yaml`, `model.ckpt` and the folder `tsr/` of the code: turns a cut-out into a solid model (`solids.py`, for `bake_rooms.py`) | [stabilityai/TripoSR](https://huggingface.co/stabilityai/TripoSR), [VAST-AI-Research/TripoSR](https://github.com/VAST-AI-Research/TripoSR) |
| `models/klein/` | the whole model, only for inventing new faces | [FLUX.2-klein-4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) |
| `models/face/` | the third face matching network, only for `evaluate/`; `node tools/evaluate/models.mjs` fetches and checks it. The other two and the face finder are in `../assets/likeness/`, because the app uses them too | links in `../docs/CREDITS.md` |
| any folder | `model.tflite` and `metadata.json` of the small face network, for `photo/convert_glr.py` and `photo/bake_gnm.py` (paths are arguments) | [google/glr-v4](https://huggingface.co/google/glr-v4/tree/main/v4_0/tflite/glr_head_small) |
| any folder | for `bake_voice.mjs`: the packed voice model as `model.bin` | `phonon-31m-en-webgpu`, link in `../docs/CREDITS.md` |
| the same folder | `tokenizer.json` (there `tokenizer.5.0.0.json`) and the voices as `<Name>.safetensors` | `phonon-31m-en` and `phonon-voices`, links there |
| any folder | the dictionaries for `bake_voice.py` (paths are arguments) | links there |

## What makes what

| Tool | Makes |
|---|---|
| `bake_geometry.py` (with `bodykit.py`, `bodyshape.py`, `rimfade.py`, `gnmio.py`) | `assets/human.*`: mesh, skeleton, expressions, face and body sliders. It also writes `models/gnm/bake_aux.npz`, which `bake_skin.py body` and `people/shape.py` need |
| `bake_rig.py` (with `rig.py`) | adds to `assets/human.*` the joints of legs and fingers, axes and limits of all joints and helpers against twisting, with new skin weights; no vertex moves. Needs `models/gnm/` but not Google's package. `bake_geometry.py` runs it by itself. `--garments [ids]` gives finished clothes the weights that go with it, in seconds and without draping; it needs only `assets/`. `rig.py` has the list of joints and the rules by which clothes follow them, also for `bake_garments.py` |
| `bake_bend.py` | `assets/bend.*`: the shape of a bent knee, which turning the joints does not give, and a smooth seam between raised thighs. It bends the neutral body's leg as soft flesh round bones; needs `numba` besides numpy and scipy, only `assets/`, and about two minutes |
| `bake_arms.py`, `relief.py` | `assets/arms.*`: the shape of raised arms and bent elbows, worked out like that of a bent knee, and the bones that show under the skin of a body in motion (kneecap, collar bones; places and sizes by hand in `relief.py`). Only for movements. Needs `numba` besides numpy and scipy, only `assets/`, and about ten minutes; with a name it keeps the solved skin, so that a second run takes seconds |
| `bake_folds.py` | `assets/garments/*_bend.bin`: how trousers and tops lie when the legs bend. The garments in `assets/` hang as cloth while hips and knees go through their angles; needs `numba` besides numpy and scipy, only `assets/`, and about a quarter of an hour. `--cache DIR` keeps what is done |
| `motion/bake_flesh.py` | `assets/anatomy/flesh.bin`: which skin a tensed muscle lifts and which swings with the steps. Rays through the muscles in `assets/anatomy`; needs `numba` besides numpy and scipy, only `assets/`, and one or two minutes |
| `bodymix.py` | adds to `assets/human.*` the shapes that belong to several sliders together: a man's chest, also a heavy and a strong one. Its tables are centimetres at given places; it needs only numpy and scipy, changes nothing else in the files and may be run again at any time. `bake_geometry.py` runs it by itself |
| `proportions.py` | body proportions held against people measured with a tape (ANSUR II), without the GNM models: `figure` sets how far apart the `figure` slider puts a man's and a woman's shoulders and neck (a full `bake_geometry.py` has it already, from `bodyshape.py`), `person <id> …` the size of one person's head and the length of the neck. After `people/shape.py` has made Mei again: `proportions.py person mei .96 10 6`, then `people/cast.py` |
| `finger_joints.py` | `assets/fingers.bin`: the finger joints that "Save as 3D model" adds to the skeleton |
| `nails.py` | the numbers in `NAILS` and `KNUCKLES` in `src/materials/skin.js`: where the fingernails and the folds over the finger joints lie. Needs `assets/fingers.bin` |
| `bake_skin.py`, `bake_eyes.py`, `bake_teeth.py` | `assets/tex/skin_*`, `eye_*`, `mouth_*` |
| `bake_fine.py` | `assets/tex/skin_fine.webp`, `skin_lips.webp`, `skin_lines.png`: pores, fine lines, uneven colour, the grooves of the lips, and which of it lies where on the head. `--look folder` also writes the tiles as one would see them |
| `bake_garments.py` | `assets/garments/*` and the fabric tiles; `--sheet` makes only the coarse sheets for moving cloth (`<id>_sim.bin`) from the finished tops, in seconds |
| `bake_snug.py` | `tank` and `trunks` in `assets/garments/`: clothes cut out of the surface of the body itself, one to two minutes each; needs only `assets/` and what `bake_garments.py` needs. `creases`: only the picture of creases, `assets/tex/cloth_creases.jpg` |
| `bake_env.py` | `assets/env/<id>.bin`, `index.json`: the light of the rooms |
| `bake_rooms.py`, `solids.py`, `rooms.json` | `assets/env/<id>_room.*`, `<id>_floor.webp`: what the camera sees of the rooms |
| `anatomy/build.sh` | `assets/anatomy/`: bones and muscles, from [Écorché](https://github.com/Charleeh/ecorche) (CC BY-SA 4.0, about 14 MB) into our resting body. The first lines of the script say what it needs. `test_anatomy.mjs` checks the result: do bones stay straight, does anything come through the skin, do the bones of the forearm reach the wrist in curls and push-ups, also in movements and on people the muscles were not fitted to. `--arms`: only curls and push-ups, on everybody |
| `bake_voice.mjs` | `assets/voice/`: the voice model in parts, the voices, the recorded speeches |
| `bake_voice.py` | `assets/voice/words_*`, `guess_*`: how words are pronounced |
| `bake_sounds.mjs`, `bake_sounds.py` | `assets/voice/sounds.bin`: how to find each speech sound, for the lips |
| `phonon.ts` | `vendor/phonon/phonon.js`, from the sources of the voice runtime (steps at its top) |
| `photo/bake_gnm.py`, `photo/convert_glr.py` | `assets/photo/*`: the parts of GNM and the face networks that run in the browser |
| `convert_nedo.py` | `assets/cloth/nedo.bin`: the network that moves the cloth, from the file `public/nedo-48.bin` of [three-drape](https://github.com/serdarozturk/three-drape) |
| `motion/*` (first `motion/make.sh`) | `assets/motion/*`: the movements of the whole body with their floor forces and the effort of the muscles, worked out by a solver. Needs `casadi` and a few hours; how it works stands in `../docs/DESIGN.md` |
| `people/*` | `assets/people/*`: the built-in people |
| `people/make_portraits.mjs` | nothing yet: it makes test portraits in `portrait-tests/`, to find better source pictures, see [below](#the-built-in-people) |
| `blender/photohuman_import.py` | nothing: it is the add-on that opens people saved with "Save as 3D model" in Blender, see [`blender/README.md`](blender/README.md). The app links to it, so it is published with the site |
| `shot.mjs` | a still of the app without a window, for tests; ends with an error when a part did not load |
| `check_src.mjs` | nothing: it finds files in `src/` that import something that is not there |
| `collect_site.sh` | the folder that goes online, see `.github/workflows/pages.yml` |
| `test_rig.mjs` (with `nogl.mjs`) | checks of the skeleton in a second and without a browser: what the angles of a joint mean, limits, mirror images, weights of body and clothes. `nogl.mjs` is the body in plain Node, without a graphics chip, for other tests as well |
| `test_legs.mjs` | the same for standing on two feet: legs reach their feet from wherever the pelvis is, a standing foot does not move by a tenth of a millimetre in a minute of idle life or while somebody turns once round, steps, and what is held from outside |
| `test_bend.mjs` | checks of the corrections for bent legs, in a few seconds and without a browser: files, blending, when they are fetched, what clothes take over; raised arms, elbows, kneecap and collar bones as well |
| `test_folds.mjs` | the same for clothes at bent legs, with the real wardrobe: sizes and contents of the files, how far trousers stay off the skin and tops off trousers on six builds in nine poses; four minutes, `--all` takes twenty |
| `evaluate/models.mjs --all`, `evaluate/evaluate.mjs --write-cohort` | `assets/likeness/*`: the networks behind "Show likeness" in the app, and what strangers score |
| `evaluate/evaluate.mjs`, `evaluate/compare.mjs` | how close people made from photos come to their photos, in percent, and what a change did to it: [`../docs/LIKENESS.md`](../docs/LIKENESS.md) |
| `evaluate/app.mjs` | does "Show likeness" in the app come to the same percentage as the tool, and does it leave the picture alone? |
| `test_effort.mjs` (with `effort_check.json`) | checks of the muscle effort in a few seconds and without a browser: worked examples, turning forces of the legs against those the movements were made with, a push-up, evenness at 30, 60 and 144 pictures a second, mirror, time, memory. `effort_page.js` is the test page `dev.html?effort`. After new movements: `--renew <folder>` with the output of the solver |
| `test_motion.mjs` | the same for walking, running and exercises on five bodies: feet that stand do not slide, nothing goes into the floor, no joint jumps when movements change at any moment (2,000 times), 200 places are reached. Two minutes; `short` takes seconds, `only=rosa` one body |
| `test_starts.mjs` | the same for what happens between movements in the app, with breath, gaze and posture on top: 216 times one movement, another in the middle of it and one more, and 1,200 wishes at any moment, on five bodies. A standing foot moves at most half a centimetre in a picture, the pelvis never hops, whoever is paused is still. Half an hour; `short` takes a few minutes, `only=rosa` one body, `list` shows every place. `alive.mjs` is its body, for other tests too |
| `test_clear.mjs` | do hands and forearms stay outside of trunk and legs in every movement, on five bodies, with and without what the player holds them clear. Names of movements after it: only these |
| `test_grip.mjs` | do fingers and thumb lie on the bar of a dumbbell without sinking in, and do its heads stay out of thighs, chest and clothes through whole curls with 1, 5 and 10 kg |
| `test_floor.mjs` | push-ups the way the app does them, on five bodies: do the hands stay where they came down, do the elbows bend, does anything of body or clothes go into the floor |
| `test_camera.mjs` | is there room beside the list of muscles: whoever stands or lies on the floor is whole, right of the long list and below the short one, in pictures of nine sizes |
| `test_creases.mjs` | creases of tank top and sport shorts: none on somebody who stands, some in every movement, and how strong; under two minutes. Names of people or movements after it: only these |
| `test_sport.mjs` | does skin come through tank top and sport shorts in any movement, on five bodies; some minutes. Names of people or movements after it: only these; `singlet`: singlet and shorts instead |
| `test_cloth.py` (with `cloth_ref.py`, `run_cloth.mjs`) | checks of the cloth solver against an exact solution, and pictures of them if `CLOTH_PICTURES` names a folder. `stages` and `count` take seconds, the falling and hanging sheets minutes, `sweatshirt` and `long` up to an hour without a graphics chip |

Not made by any of these: `assets/photo/seg.tflite` (Google's model with 16-bit weights, see `../docs/CREDITS.md`), the small pictures in `assets/env/thumbs/` and `assets/from2.bin` (carries over people saved with an earlier body).

`head_to_body.npy` says which vertex of GNM's body model matches which vertex of its head model.

## The rooms

`rooms.json` describes each place in metres and `bake_rooms.py` turns that into a model with pictures. Distances in the room are x to the right, y up from the floor, z towards the viewer, with the person at 0, 0; they turn with `turn` (degrees). Directions are `[a, e]` in degrees as seen from the panorama: `a` 0 behind the person and 90 to the right, `e` up.

- `spaces`: the first is the room. The others are niches, doorways and further rooms `of` one of its walls (or `in` another space); `door` or `panes` say where the wall is open (only the glass itself: handles and reflections in it are `gone` cards just outside, or they would appear in the view). `walls`: single walls that stand at an angle; with `like` (two points on another wall) a wall nobody could see takes its picture from there, to and fro, and with `thing` it steps aside like furniture when it would come between camera and person.
- `boxes`: furniture with straight sides. `turn` turns a box, `fixed` means part of the building (with `in` it disappears together with the wall of that space, when the camera is outside), `colour` (linear red, green, blue) is for one the panorama hardly shows, boxes and cards with the same `thing` belong together.
- `cards`: everything else, cut out of the panorama inside `at` (left, right, bottom, top). `foot` is the direction of the point where it touches the floor, `far` its distance if it hangs. SAM finds the outline in `at` or in each of the `parts` (with points `yes` and `no`); `poly`, `lines` (first number: width) and `cut` are drawn by hand. `solid` (how many triangles) makes a real model of it with TripoSR instead of a flat picture: for everything that stands free on the floor, because a flat or bent picture of a chair falls apart when the camera goes round it. The network must see the whole thing; where something else hides part of it, outline it with `whole` and the rest is painted first. The tool then finds how the model has to stand on the floor to cover the cut-out and prints the overlap: below about 0.8 look for the reason. `gone` paints it away and does not show it. `from`, `to`, `y` stand it on a line of the room instead.
- `clean`: outlines of what else lies on the floor and has to be painted away, such as cables and the feet of removed chairs.
- `outline`: open country; where the level ground ends, all the way round. Things in front of it are cards.

To check a description, `bake_rooms.py <id> --look <folder>` draws it over the panorama and shows the cut-outs; `--draft` bakes without painting. A full run takes some minutes per room and a few more for each solid, a repeated one far less, because the answers of the networks are kept in `models/rooms/`. Things to know: a line that is straight in the picture of a wall is straight in the app only if the wall is where it says, so fit walls to window frames and skirting first; a wall must not end in the plane of another one but 2 cm before it, or its edge shines through (`door` spaces keep away by themselves); look at rooms in a wide window, all the way round; whatever the panorama did not see (the far side of a box, the inside of a doorway) shows the opposite side, the side next to it or a painted guess.

## The built-in people

`people/source/` holds what each of them was made from: a portrait of somebody who does not exist (`<id>_front.png`, made by `people/scan.py`) and the GNM head fitted to it (`<id>_a.npz`, made by `people/fit.py`).

```bash
python3 tools/people/bake_person.py mei tools/people/source/mei_a.npz tools/people/source/mei_front.png
```

To try another image model for such portraits, `people/make_portraits.mjs` asks the app of MiniMax H3 Image on Hugging Face for one portrait of an invented man like Samuel. It needs only Node 18 or newer and a Hugging Face token of yours, read from `HF_TOKEN`. The token goes to this app and is saved nowhere.

```bash
node tools/people/make_portraits.mjs
```

The picture goes into `portrait-tests/` in the root of the repository, which git ignores. Each run uses a new seed; it is in the file name.

`people/references/` holds eight portraits made with the same app, and each of these people from four sides, as better starting pictures for the people in the app, with their prompts and seeds. Mei and Ingrid are made from two of them, see the [note beside them](people/references/README.md).

The fourteen people behind the Random button (`more` in `cast.json`) came out of the app's own photo code (`src/photo/`), from portraits of people who do not exist; `people/more.py` turns its result into `assets/people/<id>/`, and their hair, build and clothes were set by hand. Seven of them have small stains, scars and strokes taken out of their skin pictures by `people/clean.py <in> <out> [ids]`, at places written down in it (already done, never twice).

Then run `people/cast.py`, which writes names and looks from `cast.json` into `index.json`. `far` and `pitch` there say how far away the camera of the photo was and how far the head looks down past it, as with anybody made from a photo ([docs/PHOTO.md](../docs/PHOTO.md)).

**Mei and Ingrid** came out of the photo code as well, from `people/references/mei.jpg` and `ingrid.jpg`: `python3 tools/people/more.py <folder> mei=mei ingrid=ingrid`. Their hair, lips, build and clothes were then set by hand in `cast.json`, starting from what the photo code had read. `people/touch.py <in> <out>` then gave Ingrid's brows their red (already done, never twice). The older faces of the two are still in `people/source/`.

Three faces were touched up afterwards, among them the Ingrid of before: `people/retouch.py <in> <out>` (Samuel, Tomas, Ingrid), then `people/relax.py <in> <out>` (Samuel, Tomas; `WHO=tomas` for one of them). Both take a folder of people and a folder for the result. Run them once on a fresh bake, never twice; without names, `retouch.py` does all three, so add the id of the face you baked again (`retouch.py <in> <out> tomas`). `people/thumbs.mjs` makes the little portraits and comes last.

`people/retouch.py --mend <in> <out> [ids]` is a second, separate job and already done: it took leftovers of brows, lashes, stubble and shadows out of the present pictures, at places written down in `mend()`. A fresh bake has few of them, so look before you use any of it there; keep the pictures of before, because a second run on finished ones changes them again.

After a change of a man's chest (`chestMan` in `bodymix.py`): `python3 tools/bodymix.py`, then `python3 tools/bake_garments.py sweatshirt hoodie turtleneck shirt tee --sim --only man --cache DIR`, with the folder of the last full bake: the women's drapes are taken from there. Add `--on` to take the men's drapes there over to the new chest instead of sewing them anew; after a change of a few millimetres that is enough and keeps the folds. The present ones were made in two steps: sewn anew on a first version of the chest (only shirt and tee with `--on` even then, because the shirt sewn anew stood off at the front like a bell), then all five with `--on`; a last change of the table under cloth that stands off there needed only the export. The other tables of `bodymix.py` need no new drape.

After a change of the body itself, run in this order: `bake_geometry.py`, `bake_bend.py`, `bake_arms.py`, `motion/bake_flesh.py`, `people/shape.py`, `people/cast.py`, `bake_skin.py masks zones body`, `bake_garments.py --sim`, `bake_folds.py --again`. After a change of skin weights alone: `bake_rig.py`, `bake_rig.py --garments`, `bake_bend.py`, `bake_arms.py`, `bake_folds.py --again`. After new or changed clothes: `bake_folds.py --again` with their names, trousers first. `people/shape.py` starts from `people/source/` again and so brings back the frown of Samuel and Tomas. Right after it run `python3 tools/people/relax.py assets/people /tmp/relaxed` and copy only `mesh.bin` and `scale.json` of these two back to `assets/people/`; their pictures are already done.
