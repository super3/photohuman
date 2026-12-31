# Two demo videos: how to render them

This folder draws the videos frame by frame from the app itself. No browser and no graphics card are needed: every frame is drawn on the processor, so more cores make it faster.

| Video | Length | Files to hand in |
|---|---|---|
| **Demo**: the 30 second tour at the top of the README, with the new look | 900 frames, 30 s, sound | `docs/media/demo.mp4`, `docs/media/demo.jpg`, `docs/media/app.jpg` (they replace the old ones) |
| **Before and after**: the same people before and after pull request 75, side by side | 576 frames, 19.2 s, silent | `docs/media/before-after.mp4`, `docs/media/before-after.jpg` (new) |

Both are 1920x1080 at 30 frames a second.

## What is tested and what is not

Tried on one machine with 4 cores: `run.mjs make`, single full size frames of the opening and the eyes, half size test frames of the comparison with their labels (Mei only), half size test frames of every demo scene, and `cut_demo.mjs` on twelve of them: titles, panel and cursor sit where they should.

**Not tried yet:**

- a complete render of either video, and `finish.mjs` (encoding, sound, posters, the search for jumps)
- the light of the demo with the new look (see "The light of the demo")
- the comparison of Ingrid, Marco and Frank
- these instructions from a fresh clone, and Node 24

**Known to be wrong:** `run.mjs make`, run at commit `e98cb64`, gave the person made from Mei's photo short hair (`frenchcrop`) in place of her bob, so she has the wrong hair in the scenes `build` and `talk`. The cause is not known; it may be the unfinished work on the faces. Before the final render run `node run.mjs make --fresh` on the newest commit and look at her hair in a test frame. If it is still short, say so and stop: don't draw those scenes.

So draw and look at the test frames before the final render, and mend what is wrong in this folder.

## Rules

- **Wait for the faces.** Work on them goes on in pull request 75. Set up and draw test frames whenever you like, but start the final render only when that work is in, and then use **the newest commit of pull request 75** (branch `nobody-realism`; `main` once it is merged). If the branch moves later, `git pull` and draw again with `--fresh`.
- The before side is always commit `ad94dd9`, also after pull request 75 is merged.
- Don't change the faces, nor anything else in `src/` or `assets/`. If something looks wrong there, say so and stop.
- The finished videos go in as a commit on pull request 75 if it is still open, otherwise in a new pull request. Fetch first, put your commit on top, never force push, and never merge: that is the owner's to do.
- The repository is public: no paths of your machine, no keys and nothing personal in files, commits or pull requests.
- No "v2" and no "photoreal" in on-screen text. The labels of the comparison are only "Before" and "After".

## Set up

Linux with Node 22 (24 should do too), git, curl, ffmpeg with x264, and the font Inter. Tried on Ubuntu, x64.

```bash
sudo apt-get install -y git curl ffmpeg fonts-inter
git clone https://github.com/super3/photohuman.git && cd photohuman
git checkout nobody-realism        # main, once pull request 75 is merged
cd tools/film && npm install
```

`npm install` gets three packages: `gl` (WebGL 2 on the processor), `@napi-rs/canvas` and `sharp`. If Inter is somewhere else, name its folder in `FILM_FONTS`.

All commands below run in `tools/film`. Everything they write goes into `tools/film/out/`, which git ignores.

## Cores and memory

`run.mjs` cuts the scenes into pieces of 30 frames and draws as many at once as there are cores, each in its own process.

- **Memory:** a process takes up to 1.8 GB. `run.mjs` plans 2.5 GB for each and starts fewer when there is less free. `--jobs N` sets the number yourself.
- **Speed:** one process per core is best. A frame of the opening scene took 24 s on one core and 9 s when one process had four cores, so four processes side by side draw more. The whole demo is 1,274 raw frames and the comparison 1,200.
- **Stopped halfway?** Run the same command again. It draws only what is missing, and tries a failed piece three times. Each piece has its log in `out/logs/`.
- A piece in the middle of a scene first plays the frames before it in a tiny picture, so hair and cloth move on without a jump. That costs about a second a frame, so don't make `--piece` much smaller.

## 1. Test frames

```bash
node run.mjs make                                  # once: Mei from her photo, the photo's measurements, the voice
node run.mjs demo --half --every 28                # a few frames of every scene, half size
node run.mjs compare --half --every 37             # the same for the comparison
RAW=out/test/demo/raw NEAR=1 node cut_demo.mjs out/test/demo/cut 40 120 200 300 380 450 580 700 790 880
RAW=out/test/compare/raw NEAR=1 node cut_compare.mjs out/test/compare/cut 37 74 111 179 216 253 321 358 395 463 500 537
```

Look at every picture in the two `cut` folders. `NEAR=1` takes the nearest frame there is, so the panel and the picture can be a little apart in a test. Tests stay in `out/test` and never mix with the final frames.

**After new commits on the faces, make everything again:** `node run.mjs make --fresh`, and `--fresh` once on each of the other commands too.

### The light of the demo

The current demo video was drawn with the office window turned 60 degrees towards the face and exposure 0.93 (`FILM_YAW=60 FILM_EXPOSURE=.93`). That was tuned for the old look. Pull request 75 gives each room its own exposure and contrast, so the defaults here are the app's own light: window at 0, exposure 1. **Which of the two suits the new look is not decided:** draw both and compare.

```bash
FILM_YAW=0 FILM_EXPOSURE=1 node run.mjs demo --half --every 40 --only open,people,talk,ingrid,end --fresh
```

What to look for: skin with form (one side a little darker), no burnt patches on forehead, nose or cheeks, white text still easy to read, and the same brightness from one office scene to the next. Set the same two values for the final render, or change the defaults at the top of `demo.mjs`.

The comparison has no such setting on purpose: both sides use the office as the app has it (window at 0, exposure 1).

## 2. The final render

```bash
node run.mjs demo && node finish.mjs demo              # out/demo.mp4, out/demo.jpg, out/app.jpg
node run.mjs compare && node finish.mjs compare        # out/before-after.mp4, out/before-after.jpg
```

`run.mjs compare` checks out the before side by itself (`git worktree`, in `out/before`). `finish.mjs` encodes (H.264 high, CRF 23, at most 4 Mbit/s, BT.709, fast start; the demo with AAC sound), makes the posters, and lists frames where the encoded picture jumps outside the cuts.

## What the demo shows

Frames of the finished video. Neighbouring scenes overlap by a few frames and cross-fade. `plan.mjs` holds this list, `demo.mjs` what happens in each scene, `cut_demo.mjs` the titles, the app's panel and the cursor, `ui.mjs` how the panel is drawn.

| Scene | Frames | Picture | Text on screen |
|---|---|---|---|
| `open` | 0 to 84 | Mei turns to the viewer; Smile is clicked | Photohuman / 3D people in your browser |
| `eyes` | 79 to 165 | close to her eyes, then back | Eyes that mirror the room and look back at you |
| `body` | 160 to 243 | five people head to toe, turning, in the bright studio (`softbox`) | Everyone has their own build; names and heights |
| `people` | 238 to 334 | Random is clicked twice: Joel, Ellen | Random: somebody new with every press / Add any photo |
| `scan` | 335 to 406 | Mei's photo is read | the app's own steps / Google's GNM head model fits itself to the face / Test photo: AI-generated, not a real person. Sped up. |
| `build` | 405 to 494 | Mei, made from that photo, comes together layer by layer | the names of the layers / Head and body shape: Google GNM, an open model. Made on this device from a photo. |
| `talk` | 495 to 660 | the same Mei speaks | Type a line, and they say it |
| `ingrid` | 655 to 744 | earrings are picked, she nods | Hair and earrings that move |
| `tomas` | 739 to 831 | raises his arms in a hoodie (`softbox`) | Clothes that swing and fold |
| `end` | 826 to 899 | Rosa smiles; black from 891 | Photohuman / Runs in the browser. Photos stay on your device. / Recorded frame by frame from the app, not in real time. Everyone is made up. |

- **Room:** the office, set by hand. Pull request 75 opens the app in a dark studio instead, but the demo stays in the office: its captions speak of a room that the eyes mirror.
- **Sound:** only the spoken line, "Hi! A minute ago, I was just a photo.", in the voice Harper, from 18.07 s. The lips follow the same track. `make` creates it with the app's own voice.
- **Panel:** drawn from the app's sizes and texts. Names, ages, small pictures and heights are read from the app. If the app's panel changed, `ui.mjs` has to follow.
- **Posters:** `demo.jpg` is frame 0 with a play button, `app.jpg` is frame 722.

## What the comparison shows

Mei, Ingrid, Marco and Frank, 150 frames each, with a cross-fade of 8 frames between them. Left "Before", right "After", the name at the bottom left. Both halves are drawn by the same scene (`compare.mjs`) on both versions of the app: same person, room, light, camera, movement and frame.

1. Frames 0 to 95 of each person: a slow turn from one side to the other, with a smile from frame 36.
2. Frames 92 to 128: the smile goes and the camera moves in.
3. To frame 149: the skin of nose and cheek, close up.

## Check before you hand in

1. Compare Mei and Ingrid with their photos, `tools/people/references/mei.jpg` and `ingrid.jpg`. Not with `tools/people/source/*_front.png`: those are old pictures without hair.
2. Before and after: the same face, pose and part of the room on both sides in at least one frame of each person, and the labels on the right sides.
3. Watch both encoded files from start to end, or go through them as sheets of small pictures (`ffmpeg -i out/demo.mp4 -vf "fps=4,scale=480:-1,tile=5x6" out/sheet%d.jpg`). Look at every frame that `finish.mjs` names, and at each boundary between pieces (every 30th frame of a scene) for hair or cloth that jumps.
4. The lips move with the sound at 18 s.
5. All text is readable and spelled as in the table.
6. `demo.mp4` stays under about 10 MB.

Then copy the files and commit:

```bash
cp out/demo.mp4 out/demo.jpg out/app.jpg out/before-after.mp4 out/before-after.jpg ../../docs/media/
```

Say in the pull request which commit the after side and the demo were drawn from. Afterwards `git worktree remove --force out/before` tidies up.

Not part of this: the 15 second layers video (`docs/media/layers.mp4`) and the other pictures in the README. They still show the old look.
