# How close is the person to the photo?

A percentage says how close the 3D person made from a photo comes to that photo. `tools/evaluate/` works it out for many photos at once: a yardstick for people who work on Photohuman. The app shows it too, for the person made from a visitor's photo, but only after somebody has switched on **People → Show likeness**. Both use the same code and the same scale; what is different in the app stands at the end, under [In the app](#in-the-app).

## What the percentage means

- **100 %**: as close as a second photo of the same person taken on the same occasion, with the same pose, expression and light.
- **0 %**: as far away as the average other person.

It is a place on a scale between these two points. It is **not** the chance that photo and person show the same human being, not a share of identical pixels, and not a verdict. 60 % does not mean that 40 % of the face is wrong. To get a feeling for it: two everyday snapshots of one real person reach about 80 % in the face match (one pair in ten stays below 61).

Three things to keep in mind when you read a number:

- **Compare versions, not photos.** Some photos are harder to measure than others, so 65 % on one photo can look better than 75 % on another.
- **Only the view of the photo is judged. A wrong profile is not noticed.** How far nose, chin and brow stand out and how deep the head is hardly counts in a photo from the front: a head squeezed to half its depth lost only about 7 points. The report shows every person from the side as well, without a score. Look at it.
- **Look at the pictures too.** Nobody has compared the number with the judgement of people yet.

A perfect run would still stay below 100: the app takes frown lines, shine and most neck folds out on purpose, puts on its own clothes, and draws hair strand by strand instead of copying it.

## What it is made of

| Part | Share | 100 % at | 0 % at | Measured as |
|---|---|---|---|---|
| **Face match** | 43 % | see below | see below | mean of three standard face matching networks |
| Face shape | 11 % | 0.6 mm | 2.57 mm | 383 face points laid over each other by shift, turn and size; typical distance |
| Eyes, brows, nose, mouth | 16 % | 0.5 mm | 2.2 mm | the same for these four alone, after the whole face was laid over |
| Hair outline | 15 % | 0.05 | 0.23 | share of the outline that differs, above the chin and with the forehead, without face, brows and beard |
| Hair colour | 7 % | 4 | 40 | distance of the two colours in CIE Lab |
| Lines and folds | 8 % | 0.9 | 0.29 | how much of the lines, folds and pores of the photo is found in the person at the same place and with the same strength (0.7 to 7 mm) |

A part that cannot be measured is left out and shown as "-", in the app as "Not measured" (hair colour of a bald man). A part can go down to −60, so that something that is plainly wrong costs more than something that is only not right; the headline stays between 0 and 100. On heads turned by more than 20 degrees shape and features count less, and half from 45 degrees on: there the points are read up to twice as inexactly.

**Face match.** SFace, AuraFace and dlib's face network each turn a face into a list of numbers; the closer two lists, the more alike the faces are to that network. The raw values mean different things for each network, so each gets its own scale:

| Network | 0 % | 100 % | any two snapshots of one person |
|---|---|---|---|
| SFace (cosine) | how alike this photo is on average to the 3D persons of other people | 0.75 | 0.66 |
| AuraFace (cosine) | the same | 0.72 | 0.58 |
| dlib (1 − distance) | the same | 0.63 | 0.55 |

Three networks and not one, because they disagree about one and the same person by 15 points on average (standard deviation), and because a change that pleases only one of them is no progress.

**Why not face matching alone?** Because it sees far too little. We changed nine photos on purpose and matched them with the originals: a face 12 or 25 % wider, a bigger nose, mouth and chin with smaller eyes, skin painted green or made far lighter or darker, and a strong blur. All of them still count as the same person and get 99 to 100 % from the three networks. The networks were built to recognise somebody in spite of such differences. The measured parts see the wrong shape: a face 12 % wider loses about a third of its score.

## Where the scale comes from

- **Weights.** They lean on a study of what drives people's judgement of how alike two faces are: [AlignFace](https://arxiv.org/abs/2608.14130) (Huang, Zhang and Lim, 2026, table 7 of the appendix). Grouped by us and averaged over its two groups of raters: eyes, brows, nose, mouth and their distances 33 %; hair 27 %; face shape 21 %; colours of eyes, lips and skin 14 %; skin texture 5 %. We gave lines and folds a little more, because looking too young is a known fault of this app, and left the colours out, because they cannot be told from the light. That 43 % come from face matching is our own choice. The weights were set before the first run and have not been changed since, except that they now add up to 100 (they were 40, 10, 15, 14, 6 and 7). The marks below were measured again once, after a review found the first ones too easy, and the parts for hair and lines were made stricter. That took about 6 points off the averages. The answer to the question that matters stayed the same: the version with the work on likeness was 5.7 points better than the one before on the old scale and is 5.5 points better on this one.
- **Two fixed points instead of a raw value.** As in [MYSTIQUE](https://arxiv.org/abs/2611.32232) (Cheng and others, 2026), which sets its results against what a real photo of the same person gets, and which also reports that such networks can score a face highly although its mouth and lower half differ.
- **100 % of the face match.** From photos of real people in the public [LFW](https://huggingface.co/datasets/logasja/lfw) test pairs. Of 595 pairs of the same person, 31 show nearly the same pose, expression, light and clothes, so they come from the same occasion; their average is the mark (standard error 0.02). 65 pairs taken as they come give the last column. Only the values were kept. The first version of this tool used that last column as its 100 %, which was too easy: our picture copies pose, expression and light of the very same photo.
- **0 % of the face match.** The photo is compared with the 3D persons of the invented people in `tools/evaluate/cohort.json` (numbers only, no pictures); a person made from the same photo is left out. So others average about 0 by construction; what counts as proof is how rarely they come near the right person.
- **0 % of the other parts.** What 25 strangers get who were drawn in the pose and light of the photo and measured in the same way (`--controls`): so these too average about 0 by construction. They were drawn for our own test photos, so the marks come from the same photos that are scored. On the 8 photos that nobody had worked with before, the strangers gave 2.9 and 2.4 mm for shape and features, on the 17 others 2.4 and 2.1.
- **100 % of the other parts is what careful measuring can reach, not a second photo.** For shape and features it is what remains between the photo and the head when the app's own solver has done its best on our test photos (0.59 and 0.51 mm). For hair and lines it is our own judgement; a photo against its own second copy gets 0.01, 0 and 0.93.

These marks should be measured again when there are more photos, and best with second photos of the same invented people. Never move a weight or a mark to make a result look better: every change makes old numbers worthless (`compare.mjs` refuses to compare across it).

## How photo and person are made comparable

- **Pose, camera, expression, gaze:** the person is pictured exactly as in the photo. All of these come from the app's own fit. The photo is re-projected into the same camera, so both pictures can be laid over each other. When the drawn head does not stand where the fit has it, there is no score.
- **Light:** worked out from the head's shape and the plain skin in the photo by `src/photo/light.js`, not taken from what the app reads from the photo when it makes the person, so two versions of the app are judged in the same light. Brightness and tint are then set so that plain skin comes out as in the photo.
- **Because of that the score cannot say whether the skin is too light or too dark.** In one photo skin and light cannot be told apart. A dark-skinned man made almost white lost only 4 points. But two versions stand in the same light, so a *change* of the skin can be seen: every result shows how much light the skin needed, and `compare.mjs` gives a warning when somebody's skin became more than 1.3 times lighter, darker or of another colour. Whether the first version was right has to be judged by eye or with a photo of known light.
- **Style:** pictures are drawn by the app's own renderer (512 x 512, 8 passes, 0.36 m across, no grain, no vignette, everything in focus, plain grey wall). For a small face the picture is softened to the photo's own resolution. Nothing else is done to make a render look like a photo: what a network dislikes about our skin and hair counts.

## How to run it

```bash
node tools/evaluate/models.mjs                            # once: fetches the third face network (66 MB, checked) into models/face/; the others are in assets/likeness/
node tools/evaluate/check.mjs                             # is the ruler in order? one minute
node tools/evaluate/evaluate.mjs                          # the invented portraits that come with the repository
node tools/evaluate/evaluate.mjs me.jpg group.jpg#1 folder/      # your photos; #1 = the second largest face
node tools/evaluate/compare.mjs --before ../main --after . folder/      # two working copies on the same photos
node tools/evaluate/app.mjs me.jpg folder/               # does the app show the same as the tool? (see In the app)
```

The portraits in the repository are easy ones: shaved heads, even light, straight view. In one and the same version they averaged 68 % and the everyday photos 57 %, so never compare results from different sets. It needs Node and Playwright, no Python. Results go to `models/evaluate/<name>/` (git ignores it): `report.html` (one file with all pictures, opens offline), `report.json`, and a folder with the pictures of each photo. Useful options: `--controls` and `--again` (below), `--root` (another working copy), `--out`, `--rescore` (measure again without drawing).

Drawing one person (from the photo's place and from the side) takes 40 to 90 seconds of one processor without a graphics card, up to 165 on a computer that is overloaded; long or very full hair takes longest. Measuring it adds 10 to 20 seconds. That is about a minute per photo when nothing else is running. Making a person that is not in the cache comes on top; that is the app's own work, 40 to 180 seconds there. `--controls` adds a drawing for each control.

Finished people and pictures are kept and used again as long as photo, code, data and settings are the same, so a run that was interrupted goes on where it stopped.

**It fails loudly.** No face, a covered face, a face that is too small, a page that broke, black skin: such a photo gets no number, is named with its reason in the table and in the report, does not enter the average, and the command ends with 1. Black skin is seen in the skin picture itself: it counts as broken when it returns less than 1.5 % of the light at cheeks and jaw. The darkest skin the app can give returns 3 %, the darkest of 340 finished skin pictures 5.8 %, and a broken one 0. How much light the skin needs is not enough to tell: black skin on a dark photo needs less than ten times as much, which is where the line was drawn before, and got a number. When somebody changes the working copy while it is being measured, the whole run stops without a result, because it would mix two versions; measure a copy that stands still (`git worktree add --detach ../measure`).

**Comparing versions.** `compare.mjs` measures both versions with the same finder, segmenter, light, scale and settings and refuses results that were not. For one photo a change counts only when it is larger than twice what a second copy of the same photo changes; an average counts when the 95 % interval of the paired differences leaves out zero. Below the likeness it lists six parts and three networks. With nine such lines, one false alarm in about four comparisons is normal, so trust the likeness and use the lines to find out why.

## Can it be trusted?

Tested on 25 people in 23 photos of invented adults. 17 of them (window light, hard sun, lamp, flash, laughing, glasses, turned by up to 50 degrees, a group, a small face in a holiday photo) are the **development photos**: the app was improved while looking at them, so progress on them is flattering. 8 more are **new photos** that were not used while the likeness was improved; they are reported separately. (The earrings of the app were made with two of them in view, and the work on tied and very short hair, which is not in these versions, uses the other six: for later versions they are not new any more.) Three versions were measured: `00aedfd` ("before"), `c44e3b9` ("likeness work": age, folds and shiny skin, by itself) and the main version that contains it ("now": `9110224` for the development photos, `319728e` for the new ones). From `319728e` to `d31817f`, the main version when this was written, nothing was changed in how photos are read, and two of the development people drawn again with it moved by less than 1 point (60 instead of 59 % and 54 instead of 53 %). The wrong people below were drawn with these or with versions in between, always together with the right person of the same version.

**Is the right person always the best match?** Every photo was compared with every person of its set, by the face networks alone (version now):

| | right person is the best match, development / new | right person | others | highest other |
|---|---|---|---|---|
| SFace, raw | 16 of 17 / 8 of 8 | 0.45 | 0.15 | 0.46 |
| AuraFace, raw | 17 of 17 / 8 of 8 | 0.45 | 0.10 | 0.30 |
| dlib, raw | 17 of 17 / 8 of 8 | 0.53 | 0.18 | 0.49 |
| together, in % | 17 of 17 / 8 of 8 | 62 | 1 | 41 |

**Do wrong people score badly?** They were made and pictured in the same way (`--controls`):

| Instead of the right person | Likeness | right person | Face match | Shape | Eyes, brows, nose, mouth | Lines | lower in |
|---|---|---|---|---|---|---|---|
| Somebody else | **6 %** (highest 26) | 61 % | 3 | −1 | −2 | 1 | 23 of 23 |
| **Somebody else with the right hair, beard and glasses** | **22 %** (highest 41) | 64 % | 12 | 0 | 2 | 3 | 25 of 25 |
| The right head with somebody else’s skin | **40 %** (highest 49) | 55 % | 23 | 65 | 62 | −1 | 7 of 7 |
| The right skin and hair on the average head | **36 %** (highest 54) | 54 % | 37 | 21 | 25 | 8 | 8 of 8 |

The first row is the easy test: a stranger brings other hair, and often another sex, age or skin colour. **The second row is the hard one, and the honest one: somebody else who wears the right hair, beard and glasses.** That one reaches 22 % on average and 41 % at most, while the right people lie between 46 and 78 %: a gap, but a narrow one. The right person was higher in 25 of 25 cases on the same photo. **The highest values are those of these particular pairs, not a limit:** two later rounds with other pairs on seven and seven photos gave up to 35 % for somebody else and up to 48 % with the right hair, which is above the lowest right people. On the same photo the right person was higher every time (14 of 14). The half wrong ones in the last two rows get up to 54 %, more than 4 of the 25 right people, and the closest of them came within 2 points of the right person on the same photo. That is why photos must not be ranked against each other.

**Does the ruler agree with itself?** A photo against a second copy of itself (a little smaller, cut at two sides, saved once more as a JPEG), each found, cut out and measured on its own, gets 100 % (lowest 98).

**How much is chance?** The same photo and the same code give the same picture, byte for byte; people who were made anew on other occasions got the same number everywhere. For that the tool stops the clock of one step: in older versions the app's search for the hair gave up after 24 seconds, so a busy computer found other hair than a free one. But the second copy of a photo gives a slightly different person: the likeness then moves by 3.1 points (typical size, 23 photos), the face match by 4, shape by 6, features by 5, hair outline by 13, lines by 4. So for one photo only a difference of more than 6 points means something. Over many photos much smaller changes can be seen.

**Is the shape only measured with the app's own eyes?** The points come from the network that also guides the fit, which could make our shapes look better than they are. So a second network (MediaPipe Face Landmarker, which has no part in the fit) measures the shape once more. It says the same: 1.2 mm for the right person, 2.2 mm for somebody else. It does not count in the score, because it is less steady on turned heads, and is shown beside each photo.

**Do lines count only where they belong?** In four photos of older people the lines were replaced by those of the other half of the face, or by noise of the same strength. An earlier version of this part, which only compared how much goes on in the skin, gave them 69 to 100 %. Now they get −2 to 37 %. Moderate smoothing costs 15 to 43 points, strong smoothing everything.

**Does it notice real faults and real progress?** The same photos, measured with the same ruler:

| Photos | change | average | difference (95 % interval) | better / worse / only noise |
|---|---|---|---|---|
| development, 16 people | before to likeness work | 57 % to 63 % | +5.5 (+1.6 to +9.4): better | 5 / 0 / 11 |
| development, 16 people | before to now | 57 % to 63 % | +5.5 (+1.5 to +9.5): better | 5 / 0 / 11 |
| **new**, 6 people | before to now | 60 % to 65 % | +4.5 (−1.1 to +10.1): no difference shown | 3 / 0 / 3 |

Read it with care: the development photos are the ones the app was improved with, and there the gain is clear. On the new photos it points the same way, but with the six people that both versions could score it is not proven. (One more had black skin before and has a score now; for the eighth the computer ran out of memory with the old version, which says nothing about the app.) In both sets the gain comes from the face match and the lines, not from the measured shape, which on the new photos even looks a little worse. In the version "before" it named, without being told: the black skin of one woman (no score), black hair on a man whose white hair the app took for a hat (hair colour −60), snow-white hair on a woman with grey hair (−28), and a 60-year-old man whose skin had lost its lines (−2).

## What it cannot do

- **Too few test photos.** 25 people from one image model, which resemble each other more than real people do. The scale may sit differently for real photos.
- **No people were asked yet.** The weights lean on published research, but nobody has compared our numbers with what people see. An AI reviewer (not a person) put 16 of our pairs in order without the numbers beside them, and its order agreed only partly with the first version of the score (0.56, where 1 is the same order). Ten people rating the same pairs would settle it.
- **100 % is borrowed.** For the face match it comes from real press photos, because there are no second photos of our invented people. For the other parts it is what careful measuring can reach.
- **A wrong profile is not noticed**, and nothing behind the ears is. See the picture from the side.
- **Skin tone is not judged**, only whether it is broken (black) and whether it changed between two versions.
- **Colours of the eyes and lips, make-up and moles hardly count.** Brown instead of light eyes cost 1 point. **Glasses** count only through the networks: a man without his glasses lost 6 points. A beard counts through the networks and, where it covers the skin, through the lines.
- **Hair is judged by its outline and its middle colour.** How it is combed inside the outline is not seen: grey hair tied back and a grey fringe of the same outline come out nearly alike. The same goes for bald and shaved heads: seen from the front, a bald crown and one with short hair on it have nearly the same outline. A man with a bald crown who was given a full hairline still gets 91 % for the outline, and a shaved head that became grey stubble 95 %. Look at the pictures there.
- **Darker skin.** The 7 people with darker skin average 63 %, the 18 others 64 %; in the face match alone it is 63 and 61, and SFace alone gives 49 and 53. The networks are known to judge some groups less well, and these few people cannot settle it. Do not compare groups of people with this number.
- **Turned heads and beards** score lower on shape: the points are read less exactly there, and a chin under a full beard is a guess. That is why shape counts less on turned heads. Leaving out the points on the far side was tried and changed nothing.
- **Lines and folds** are found by contrast: hard shadows and shine count as lines too, and strangers already share about a quarter of them, because everybody has a nose and eye sockets.
- **It leans on the app's fit** for pose, camera and light. If the fit is wrong, picture and light are wrong with it, which costs points but does not say why.
- **It can be gamed.** Whoever tunes the app until one network is pleased raises the number and not the likeness. SFace was also used while the likeness was improved, so its own gain proves little. Look at all three networks, the parts and the pictures, and keep some photos aside that nobody works with.

## Privacy

The tool compares a photo with the person made from it and with nothing else. It looks nobody up, gives no name and no verdict, and guesses no age, sex or origin. What the networks make of a face is biometric data: it stays in memory and is never written down. Only `cohort.json` and `assets/likeness/strangers.json` hold such numbers, of invented people. The reports contain the photos, so treat them like the photos.

## In the app

**People → Show likeness** is off until a visitor switches it on, and then remembered like the other settings. While it is off, nothing of it is loaded, not even its code. It only concerns people made from a photo; the built-in people have no number.

**What it shows.** The percentage, the six parts as bars, and a line about what it means, where most people come out and what is not judged. A part below zero is shown as 0 %, one that could not be measured says so. `EDITION` in `src/ui/likeness.js` has to be raised whenever people are drawn or measured in another way, so that numbers from before count as old.

**Two networks instead of three.** The app compares with **SFace and dlib** (`APP` in `src/photo/likeness.js`); AuraFace would be 65 MB more. The two follow all three closely (correlation 0.98): on our 25 people they give those with darker skin 65 and the others 64, and their best impostor gets 46 (all three: 63, 61 and 40), 50 in a later round with other pairs. SFace alone would be a bad choice, although it is the obvious one: it gives 49 and 53, and takes some invented people for each other. The result therefore differs by a few points from the headline of the tools. Every report of `evaluate.mjs` also has the number for these two, "in the app", so that both can be compared. `app.mjs` makes that check: it brings the same people into the real app, switches the likeness on and lays the numbers side by side. On seven photos, three of them of people with dark skin, they were at most 0.4 points apart, in an earlier round on seven photos at most 1.0 (two points are allowed).

**How it is measured.** `src/photo/likeness.worker.js` does everything away from the page:

1. It loads the two networks, YuNet and `strangers.json` (31 MB, `assets/likeness/`), from the app's own address.
2. It starts a second engine on a canvas nobody sees, brings the person into it as they look now, and stands them as in the photo (`src/photo/stand.js`, used by the tools as well).
3. It works out the light of the photo, draws the person (512 x 512, 8 passes) and lets go of the engine.
4. It compares the two pictures and answers with the finished numbers.

Then the worker is ended, which gives back all of its memory. The picture on screen, the pose, the settings and the movement of the person are not touched. Switching off, choosing somebody else, adding a photo or Render photo stops it at once.

**What it costs.** While it runs, the browser takes about 1 GB more memory (measured without a graphics chip, where the pictures count too); afterwards it is back where it was. On a busy computer without a graphics chip it took from 75 seconds to several minutes, and the picture on the page went on moving, but waited up to a dozen frames at one point. On a real graphics chip and on phones none of this has been measured yet.

**What is kept.** With the person: the percentage and its parts, for the last four looks they were measured with, and a short sign of the settings of that look, which says nothing about the photo. In memory, while the page is open: which file the person was made from, and how the head stands in it. The photo is read again from the file and dropped. What the networks make of the faces never leaves the worker.

**When a number is old.** The percentage belongs to the look it was measured with: face sliders, skin, eyes, hair, brows, beard, lashes, glasses and earrings. After a change it turns grey, is labelled "from before a change", and a button measures again; Undo or Reset make it valid once more. Body and clothes are not judged, so they may change.

**When the photo is gone** (the page was loaded again), the saved number stays. To measure again the app asks for the photo, looks at every face in it that can be picked, and refuses a photo the person was not made from (`src/photo/again.js`). It asks whether this is the photo, not who is in it:

- **The skin picture came from the photo**, so the fine detail of plain skin has to lie in the same places in both. Of 1 for the same, the right photo gets 0.45 to 0.68, also as a copy of a third of the size, cut at all sides, saved again as a small JPEG, or stuck into a picture with seven others; the photos of other people get 0.34 at most (more than 500 pairs). The line is at 0.4.
- **Or the head that is fitted again is the same one**: the same file gives it back within 0.2 mm, other people start at 0.95 mm; the line is at 0.6 mm. This is for photos in a very hard light, where the skin picture keeps little of the photo: there a smaller or cut copy is refused although it is the right one (0.21 to 0.23 on our one photo in a low evening sun), so the app says "This does not seem to be the photo" and asks for the original file.

The head alone would not do. Two women in our test photos have heads that lie only 1 mm apart, while a cut copy of one and the same photo moves the head by up to 1.6 mm.

**When there is no number.** No network, too little memory, a browser that cannot draw outside the page (Safari before 17), no face in one of the pictures, black skin, too little bare skin to work out the light, or a head that does not lie over the photo: the panel says so in one sentence, and never shows a number instead. When the light of the photo could only be matched roughly, a line beside the number says so.
