# Credits and licences

The people who come with Photohuman are invented. No real person was scanned or photographed for them. Photos that visitors add stay on their device.

The code written for this project is under the MIT License (`LICENSE`). What comes from others keeps its own licence, listed here. The text of the Apache License 2.0 is in `docs/licenses/GNM.txt`, `assets/voice/LICENSE`, `vendor/phonon/LICENSE` and `vendor/mediapipe/LICENSE`.

| What | Source | Licence | How it is used |
|---|---|---|---|
| Head and body mesh, expressions, identity space | [Google GNM v4](https://github.com/google/GNM) (tongue: Salvador Medina, MIT, text below) | Apache 2.0 | `assets/human.*`, made by `tools/bake_geometry.py`; `assets/fingers.bin` (finger joints), made by `tools/finger_joints.py`; `assets/bend.*`, the shape of bent knees, worked out from that body by `tools/bake_bend.py`, with bones that are simple solids of our own; `tools/head_to_body.npy`; `assets/from2.bin` (differences to an earlier neutral body) |
| Photo-to-mesh fitting | [Google GNM Prediction](https://github.com/google/GNM) (GLR v4, GMR v4) | Apache 2.0 | Offline only, `tools/people/fit.py` |
| Head points in visitors' photos | GNM Landmark Regressor (GLR small) from [Google GNM Prediction](https://github.com/google/GNM) | Apache 2.0 | `assets/photo/glr.*`: the published network rebuilt as ONNX with 12-bit weights by `tools/photo/convert_glr.py`; runs on the device |
| Finding faces in photos | BlazeFace (short range) by Google, taken from the MediaPipe Face Landmarker model in `vendor/mediapipe/` | Apache 2.0 | `assets/photo/faces.onnx`, converted by `tools/photo/convert_glr.py`; runs on the device |
| Test photo in the pictures and videos under `docs/media/` | Mei's portrait from [`tools/people/references/`](../tools/people/references/README.md) (MiniMax H3 Image), not a real person | Made for this project | Documentation only |
| Head shapes and expressions for photo fitting | [Google GNM v4](https://github.com/google/GNM) (tongue: Salvador Medina, MIT) | Apache 2.0 | `assets/photo/gnm.*`, `points.json`: the leading directions in 8 and 16 bits, made by `tools/photo/bake_gnm.py`. `src/photo/fit.js` is our own solver, with loss terms modelled on GNM Prediction's landmark fitter |
| Comparing a person with their photo, for "Show likeness" in the app: two face matching networks and a finder of the five points they need | [SFace](https://huggingface.co/opencv/face_recognition_sface) by Yaoyao Zhong and [YuNet](https://huggingface.co/opencv/face_detection_yunet) by Shiqi Yu, both from OpenCV Zoo · dlib's [face recognition ResNet](https://github.com/davisking/dlib-models) by Davis King, as the 8-bit copy in [@vladmandic/face-api](https://github.com/vladmandic/face-api) | Apache 2.0 · MIT · public domain (CC0), copy MIT | `assets/likeness/*.onnx`, loaded only when a visitor switches the likeness on; run on the device by `src/photo/likeness.worker.js`. YuNet is unchanged; SFace and dlib are rewritten to 16-bit weights by `tools/evaluate/models.mjs`, which also says where every file comes from. Licence texts: `docs/licenses/SFace.txt`, `YuNet.txt`, `dlib-models.txt`, `face-api.txt`. Code and trained weights are both free for any use, checked at the source. What they were trained on: dlib's author names FaceScrub and VGG Face for about half of his 3 million pictures, the rest he collected from the web; SFace's page does not name its sets; YuNet only finds faces and compares nobody. We found no condition on the use of the weights that comes from these pictures, but nobody has cleared them one by one. The five places of a dlib face are averages from dlib's own mean face (Boost Software License, `docs/licenses/dlib.txt`) |
| A third face matching network for the likeness score, only for tests: fetched by `tools/evaluate/models.mjs`, not in this repository and not in the app | [AuraFace v1](https://huggingface.co/fal/AuraFace-v1) by fal, as the [8-bit copy](https://huggingface.co/dapplesecurity/auraface-v1-int8-weights) by dapplesecurity | Apache 2.0 | `models/face/`. A sample of the 8-bit weights was compared with fal's original: every value is the original rounded to 8 bits. fal speaks of a commercial training set from various sources; what is said above about such sets holds here too |
| The marks for 100 % in `src/photo/likeness.js` | Average values of the networks above on pairs of photos of the public test set [Labeled Faces in the Wild](https://huggingface.co/datasets/logasja/lfw) (Huang, Ramesh, Berg and Learned-Miller, 2007) | Only averages, no pictures and no values of a single person | [`LIKENESS.md`](LIKENESS.md) says how they were measured |
| Numbers of invented faces in `tools/evaluate/cohort.json` and `assets/likeness/strangers.json` | Made by the networks above from the 3D persons made from our FLUX.2 portraits | MIT (this project) | Tells the likeness score what a stranger scores; no pictures |
| Portraits of invented people | Made with [FLUX.2 [klein] 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | Apache 2.0 | Source of `assets/people/*`, except Mei and Ingrid, who are made from two of the portraits in [`tools/people/references/`](../tools/people/references/README.md) (MiniMax H3 Image); the portraits of the five and the heads fitted to them are in `tools/people/source/`. Their shapes (`mesh.bin`, `*.npz`) are GNM heads, Apache 2.0 |
| Room panoramas | [Poly Haven](https://polyhaven.com): poly_haven_studio, studio_small_08, brown_photostudio_02, photo_studio_loft_hall, cayley_interior, neon_photostudio, venice_sunset, kloppenheim_06, hochsal_forest, shanghai_bund | CC0 | `assets/env/*`: the light by `tools/bake_env.py`, the rooms `*_room.*` and floors `*_floor.webp` from the 8K versions by `tools/bake_rooms.py` |
| Cutting out furniture and painting what stood behind it | [SAM 2.1](https://github.com/facebookresearch/sam2) small by Meta, [LaMa](https://github.com/advimman/lama) by Samsung as [ONNX](https://huggingface.co/Carve/LaMa-ONNX) | Apache 2.0 | Offline only, `tools/bake_rooms.py` |
| Turning furniture in the panoramas into solid models | [TripoSR](https://github.com/VAST-AI-Research/TripoSR) by Tripo AI and Stability AI, [weights](https://huggingface.co/stabilityai/TripoSR) | MIT | Offline only, `tools/solids.py`; the chairs, bags and stones in `assets/env/*_room.*` started as its answers |
| Voice model | [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) and eight voices of [Phonon Voices](https://huggingface.co/gradium/phonon-voices) (Harper, Zoey, Delia, Maeve, Easton, Preston, Hugh, Spencer) by Gradium, which build on Pocket TTS and Mimi by Kyutai; weights as packed by Blixt in [phonon-31m-en-webgpu](https://huggingface.co/blixt/phonon-31m-en-webgpu) | Apache 2.0 | `assets/voice/phonon_*.bin` (split, otherwise unchanged), `tokenizer.json`, `*.safetensors` (renamed), recordings `assets/voice/speech_*.mp3` made by `tools/bake_voice.mjs`; `assets/voice/sounds.bin` (where speech sounds begin and end) was trained on speech of these voices with the help of the phoneme recogniser [wav2vec2-lv-60-espeak-cv-ft](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft) by Facebook AI (Apache 2.0, offline only) |
| Voice runtime | [Phonon in the browser](https://github.com/blixt/phonon), folder `phonon-31m`, commit 592d1985b760, by Blixt | Apache 2.0 | `vendor/phonon/`: bundled from the sources with only the parts used here, without downloading; the two WebAssembly files are unchanged. Licence and notice are beside it |
| Word pronunciations and rules | Dictionaries and parts of `en.py` of [misaki](https://github.com/hexgrad/misaki) by hexgrad | Apache 2.0 | Repacked as `assets/voice/words_*.txt` by `tools/bake_voice.py`; the small unknown-word networks `guess_*.bin` were trained on them. In `src/acting/g2p.js` the stress rule, the sounds of the endings -s, -ed and -ing, the spelling of abbreviations and the special readings of short words (a, an, am, I, in, the, to, used) are ported from misaki's `en.py` to JavaScript and changed; the rest of that file was written for this project. No espeak or phonemizer code is used |
| Model runner | [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 by Microsoft | MIT | `vendor/onnxruntime/` (WebAssembly build, unchanged). It contains Eigen (MPL 2.0, source at https://gitlab.com/libeigen/eigen), Protocol Buffers, RE2, Abseil, FlatBuffers and nlohmann/json; their notices are in `vendor/onnxruntime/ThirdPartyNotices.txt` |
| Face follower for videos | [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) 0.10.21 and its Face Landmarker model, by Google | Apache 2.0 | `vendor/mediapipe/` (unchanged except that the source-map comment was removed), the runtime also finds hair and skin in photos, the face follower is loaded only when a video is chosen; works on the device, sends nothing. The WebAssembly file as published by Google contains TensorFlow Lite, OpenCV, Abseil, ruy, gemmlowp (Apache 2.0), XNNPACK, Protocol Buffers (BSD 3-Clause) and Eigen (MPL 2.0, source at https://gitlab.com/libeigen/eigen) |
| Skin maps (pores, masks, wrinkles) | Procedural, placed with the mesh, regions and skinning weights of [Google GNM v4](https://github.com/google/GNM) | Apache 2.0 | `assets/tex/skin_*`, made by `tools/bake_skin.py` and `tools/bake_fine.py` |
| Tiles of skin without visible repeats | [Practical Real-Time Hex-Tiling](https://jcgt.org/published/0011/03/05/) by Morten S. Mikkelsen, with his [sample code](https://github.com/mmikk/hextile-demo) | MIT, text below | the grid of hexagons and the blend of three neighbours in `fineSkin()` in `src/materials/skin.js`, written anew |
| Eye and mouth maps | Procedural, placed with the mesh of [Google GNM v4](https://github.com/google/GNM) | Apache 2.0 (mesh) | `assets/tex/eye_*`, `assets/tex/mouth_*`, made by `tools/bake_eyes.py` |
| Which leg muscle pulls how hard and at what lever | The model RajagopalLaiUhlrich2023 of [OpenSim](https://github.com/opensim-org/opensim-models) by Stanford University (Rajagopal et al. 2016; Lai, Arnold, Wakeling 2017; Uhlrich et al. 2022) | MIT, text below | `LEG` in `src/motion/strength.js`: fitted to our own body, added up to the groups of the panel and rounded |
| How strong people are | Single numbers from published studies, listed under "Muscle effort" below | facts, with their sources | `src/motion/strength.js` |
| Which muscle lifts which skin | Thicknesses measured in the muscles of [Écorché](https://github.com/Charleeh/ecorche), based on [BodyParts3D](https://lifesciencedb.jp/bp3d/) © The Database Center for Life Science (CC BY 4.0) and [Z-Anatomy](https://www.z-anatomy.com/) by Gauthier Kervyn (CC BY-SA 4.0) | **CC BY-SA 4.0** | `assets/anatomy/flesh.bin`, made by `tools/motion/bake_flesh.py`; see `flesh.txt` there |
| Two noise functions for the shaders | [Hash without Sine](https://www.shadertoy.com/view/4djSRW) by David Hoskins | MIT, text below | `hash2` and `hash33` in `src/shaders/common.glsl.js`, renamed and shortened |
| Tattoo drawings | Lines worked out in code for this project by NandaIda ([pull request 24](https://github.com/super3/photohuman/pull/24)) | MIT | `src/tattoo.js` |
| Clothes, shoes and fabric tiles | Sewing patterns, cloth simulation and procedural yarn made for this project (singlet, shorts, dresses, flats and high heels: patterns by NandaIda, [pull request 24](https://github.com/super3/photohuman/pull/24)) on the body of [Google GNM v4](https://github.com/google/GNM) | Apache 2.0 (body) | `assets/garments/*`, `assets/tex/cloth_*.png`, made by `tools/bake_garments.py` (needs numpy, scipy, Pillow and numba) |
| Moving cloth: solver | [three-drape](https://github.com/serdarozturk/three-drape) by Serdar Öztürk, after [NeDO](https://github.com/zhojyu/nedo), the Neural Deformable Optimizer by Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin and Anka He Chen ([paper](https://zhoujingyu.com/nedo/)) | Apache 2.0, notice below | `src/cloth/nedo.js`: energies, network and step control rewritten as WebGL2 fragment passes. Changed: folds rest at the angle they were draped with and get harder the sharper they are, vertices can be held partly, contact planes move within a step, the first guess can go along with the body, a sheet torn far apart is taken back, no contact of cloth with itself. `tools/cloth_ref.py` is the same in Python, for tests |
| Moving cloth: network | `public/nedo-48.bin` of three-drape, a network half as wide as NeDO's (29,142 weights instead of 113,574), trained by its author with NeDO's code and data (clothes of HOOD and ContourCraft, movements of VTO-Dataset, bodies of SMPL) | Apache 2.0, notice below | `assets/cloth/nedo.bin`, made by `tools/convert_nedo.py`: 16-bit instead of 32-bit numbers in another order, layer norms multiplied into the matrices behind them, otherwise unchanged |
| Bones and muscles | [Écorché](https://github.com/Charleeh/ecorche), based on [BodyParts3D](https://lifesciencedb.jp/bp3d/) © The Database Center for Life Science (CC BY 4.0) and [Z-Anatomy](https://www.z-anatomy.com/) by Gauthier Kervyn (CC BY-SA 4.0) | **CC BY-SA 4.0** | `assets/anatomy/`: changed, see `LICENSE.md` there. Made by `tools/anatomy/`. The one folder of this project that is not under a permissive licence: whoever changes these files and passes them on must do so under the same licence, with this credit. The code that reads them is MIT |
| Hair and skin finder for photos | [Selfie Multiclass Segmentation](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) (256 x 256) by Google, model card of 10 May 2023 | Apache 2.0 | `assets/photo/seg.tflite`, weights stored as 16-bit instead of 32-bit numbers, otherwise unchanged; run by `src/photo/segment.js` with the MediaPipe runtime above, on the device, sends nothing |
| Muscles of the legs for the movement solver: paths, strengths, tendons | [OpenSim model RajagopalLaiUhlrich2023](https://github.com/opensim-org/opensim-models) (Rajagopal et al. 2016; Lai, Arnold, Wakeling 2017; Uhlrich et al. 2022), Stanford University | MIT, text below | `tools/motion/data/muscles.npz`: fitted and scaled to our own body. The muscles of the trunk in the same file are our own. Used only while the movements in `assets/motion/` are worked out |
| Averages of published measurements of walking, running and squatting | Seven open data sets, listed below | CC BY 4.0 each | `tools/motion/data/averages.json`: means and spreads over many people, worked out by us. They guide the solver weakly and are what its results are compared with; no recording of a person is contained or played back |

## 3D models people save

A file from "Save as 3D model" contains the head, the hands and other skin that shows, the expressions and the skeleton of Google GNM v4 (Apache 2.0) and its tongue (MIT) in changed form. Both notices and the full text of the Apache licence are written into every file (`asset.copyright` and `asset.extras.licences`) and must stay when the model is passed on. The face shapes carry the names Apple's ARKit uses for them, so that other programs recognise them; nothing else in the file comes from Apple. The Blender add-on in `tools/blender` and the idea of taking hair, light and camera along are by NandaIda ([pull request 24](https://github.com/super3/photohuman/pull/24)), MIT.

## Tongue of the GNM head

The tongue meshes in GNM were adapted from work by Salvador Medina under the MIT License:

Copyright (c) 2022 Salvador Medina

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## TripoSR

Copyright (c) 2024 Tripo AI & Stability AI. The MIT License, with the same permission text as above.

## NeDO and three-drape

The notice that comes with three-drape:

three-drape, Copyright 2026 Serdar Öztürk

This product includes software derived from NeDO, the reference implementation of the
Neural Deformable Optimizer (https://github.com/zhojyu/nedo), licensed under the Apache
License, Version 2.0. Copyright Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin and
Anka He Chen.

Changes from NeDO: the inference path (energies, network, contact) was ported from
PyTorch / Warp / Triton to TypeScript and WGSL compute shaders for Three.js on WebGPU.
Added on top of it: triangle-mesh and skinned-mesh colliders with a bounding-volume
hierarchy, a divergence guard, collision margins, contact rules for cloth between two
parts of a collider, and the demos.

(What Photohuman changed is in the table above. The collider, the self-contact and the demos of three-drape are not used.)

## Muscle effort

Numbers in `src/motion/strength.js` and where they were read. "Assumed" in that file means that nobody was found who measured it.

| Source | Licence of the paper | What it gave |
|---|---|---|
| Barrue-Belou S et al. (2024), PMC10823066 | see there | knee, trained women and men |
| Alvarenga G et al. (2019), PMC6442714 | CC BY | hip of women, forwards and back |
| PMC6405087 | CC BY 4.0 | hip of women, to the side |
| Avin KG et al. (2010), PMC2917609 | see there | ankle, elbow |
| Moreno Catalá M et al. (2018) Front Neurosci 12:436, [doi](https://doi.org/10.3389/fnins.2018.00436) | CC BY 4.0 | trunk, 5 women and 9 men |
| Anders C et al. (2026) J Funct Morphol Kinesiol 11(2):212, [doi](https://doi.org/10.3390/jfmk11020212) | CC BY 4.0 | back, standing |
| Lecoq L et al. (2021) Maximum isometric strength of the trunk muscles, poster, Belgian Back Society, [hdl](https://hdl.handle.net/2268/267839) | none stated | trunk of 23 women |
| Vasavada AN et al. (2001) | publisher | neck |
| Aronis G et al. (2026) J Funct Morphol Kinesiol 11(1):20, [doi](https://doi.org/10.3390/jfmk11010020) | CC BY 4.0 | raised arm, 90 to 160 degrees |
| Kritzer TD et al. (2024) PeerJ 12:e16968 | see there | arms of women against men |
| Holzbaur KRS et al. (2005) and (2007) | publisher | pull and levers of the arm muscles, shoulder, wrist |
| Donkers MJ et al. (1993) J Biomech 26:625 | publisher | elbow in the push-up |
| Muyor JM et al. (2020) PLoS One 15(4):e0230841 | CC BY 4.0 | way down against way up |
| de Leva P (1996) J Biomech 29:1223 | publisher | weights of the parts of a body (only for bodies without a shape) |
| Scherpereel K, Molinaro D, Inan O, Shepherd M, Young A (2023) Sci Data 10:924, [data](https://doi.org/10.35090/gatech/70296) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | how active leg muscles are in walking, running and squatting, averaged by us: only to set how high the estimate for the legs is (`LEGS`), no curve is stored |
| Deering RE et al. (2017), PMC5393031 | CC BY 4.0 | for comparison |
| Hodges PW et al. (2003) Muscle Nerve 27:682, [doi](https://doi.org/10.1002/mus.10375) | publisher (abstract read) | a muscle changes its shape mostly below 30 % of its force: `rise()` in `src/motion/flesh.js` |
| Gibson TM et al. (2019) Int J Exerc Sci 12:402, [doi](https://doi.org/10.70252/BFXI5607) | [PMC6413842](https://pmc.ncbi.nlm.nih.gov/articles/PMC6413842/) | how far a chest moves against the trunk in a walk and a run in sports tops: a check of the springs in `src/motion/flesh.js`, no data taken over |

## OpenSim leg model

Copyright (c) 2015, 2016, 2020, Stanford University. The MIT License, with the same permission text as above ("Tongue of the GNM head").

## Hash without Sine

Copyright (c) 2014 David Hoskins. The MIT License, with the same permission text as above.

## Muscles of the legs

Copyright (c) 2015, 2016, 2020, Stanford University. The MIT License, with the same permission text as above. The full notice is in `tools/motion/data/MUSCLES-LICENSE.txt`.

## Averages of measured movements

All seven are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed by us: averaged over the people of each study, brought to one length of the cycle and to our own zero of each joint.

- Fukuchi CA, Fukuchi RK, Duarte M (2018) A public dataset of overground and treadmill walking kinematics and kinetics in healthy individuals. PeerJ 6:e4640. [Data](https://doi.org/10.6084/m9.figshare.5722711). Used for walking: joint angles, joint torques, floor forces (42 people).
- Fukuchi RK, Fukuchi CA, Duarte M (2017) A public dataset of running biomechanics and the effects of running speed on lower extremity kinematics and kinetics. PeerJ 5:e3298. [Data](https://doi.org/10.6084/m9.figshare.4543435). Used for running: legs and floor forces (28 to 39 people).
- Lencioni T, Carpinella I, Rabuffetti M, Marzegan A, Ferrarin M (2019) Human kinematic, kinetic and EMG data during different walking and stair ascending and descending tasks. Sci Data 6:309. [Data](https://doi.org/10.6084/m9.figshare.c.4494755). Used for walking: step length and rhythm by speed, when muscles work (29 people).
- Schreiber C, Moissenet F (2019) A multimodal dataset of human gait at different walking speeds established on injury-free adult participants. Sci Data 6:111. [Data](https://doi.org/10.6084/m9.figshare.7734767). Used for walking: trunk, arms and pelvis, when muscles work (49 people).
- Scherpereel K, Molinaro D, Inan O, Shepherd M, Young A (2023) A human lower-limb biomechanics and wearable sensors dataset during cyclic and non-cyclic activities. Sci Data 10:924. [Data](https://doi.org/10.35090/gatech/70296). Used for squat, how strongly muscles work (12 people).
- Reimer LM, Kapsecker M, Fukushima T, Jonas SM (2022) Evaluating 3D human motion capture on mobile devices. Appl Sci 12(10):4806 (data: ARKit-Vicon). [Data](https://doi.org/10.5281/zenodo.6527283). Used for posture in the squat (9 to 10 people).
- Carter J et al. (2024) Dataset of full-body running and walking markers. University of Bath, BATH-01341. [Data](https://doi.org/10.15125/BATH-01341). Used for running: arms (angles, and where the wrist is), trunk and pelvis (29 people).

## Practical Real-Time Hex-Tiling

Copyright (c) 2022 mmikk. The MIT License, with the same permission text as above.
