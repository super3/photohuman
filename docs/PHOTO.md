# A person from a photo

Everything runs in the visitor's browser. The photo is never uploaded or stored: only the finished person (shape, skin pictures, settings, small thumbnail) is kept, in IndexedDB, and can be deleted.

## Ground rules (they hold for every part)
- One plain line beside the button: "Use a photo of yourself, or of an adult who said yes. It stays on this device."
- People made from a photo always wear a top and trousers: `clothes.top`/`bottom` = 'none' is ignored for them, and the build-up never shows their bare body (clay or cloth below the collar).
- Nothing names, identifies or labels the person: no guess of age, sex, origin or who it is. Hair, beard, skin, brow and eye colours are only measured. The body starts neutral; the visitor sets figure, build and height.
- Pictures saved of them carry the note "3D render made with Photohuman" in the PNG metadata.

## Files
| File | Job |
|---|---|
| `src/photo/detect.js`, `glr.js`, `fit.js`, `fit.worker.js`, `assets/photo/*` | find faces, 729 dense GNM points (Google GLR small on onnxruntime-web), solve GNM identity + expression + pose + lens |
| `src/photo/texture.js`, `texture.worker.js` | skin colour and relief pictures from the photo and the fit; also bakes the built-in cast through node (`tools/people/bake_person.mjs`) |
| `src/photo/folds.js` | folds, pouches and hollows that the fitted head does not have, as heights read from their shading |
| `src/photo/segment.js`, `look.js`, `person.js`, `src/people.js` | hair/skin mask, guess of hair style, colours, beard; runs all steps; stores people |
| `src/photo/worker.js` | `startWorker(url, classic)` for the skin, look and segment workers, see below |
| `src/readglasses.js`, `src/frames.js` | which of our frames comes closest to the glasses in the photo |
| `src/ui/*`, `css/*`, `index.html` | tile, drop, paste, face choice, progress, errors, delete |

## Data
```js
Photo   = { width, height, data /* RGBA Uint8ClampedArray, sRGB, EXIF rotation applied, longest side <= 2048 */ }
Face    = { box: [x, y, w, h], score, yaw }                                   // pixels, largest first
Fit     = {                                                                   // plain typed arrays, can cross worker borders
  identity: Float32Array(253), expression: Float32Array, rotations: Float32Array(12), translation: Float32Array(3),
  posed: Float32Array(17821*3),    // head vertices as in the photo, camera space, metres (same frame as `verts` + `w2c` in people/<id>_a.npz)
  K: [fx, fy, cx, cy], size: [w, h], lm2d: Float32Array(729*2), errorPx, faceSize, yaw, pitch,
  base: Float32Array(nBody*3), joints: Float32Array(48), eyes: [[x,y,z,r],[x,y,z,r]]   // the person at rest (see below) in the engine's frame, exactly what assets/people/*/mesh.bin holds after unpacking
}
Masks   = { width, height, hair, face, body, clothes, other }                 // Uint8Array 0..255 each, photo crop resolution, plus `box` = where the crop sits in the photo
Skin    = { size: 2048, albedo /* RGBA8 sRGB */, relief /* R8, 127.5 = flat, 0..255 = -.5..+.5 mm; or RGBA8 with the folds as colour, see "Folds" */, push /* metres outwards per head vertex, or null */, tone: [r,g,b] linear, quality: 0..1, notes: [],
            brows: { height, arch, width, depth, span } | null /* the brows as photographed (mm; depth = ln darkness), painted into albedo; null = too fair to find */ }
Look    = { hair, beard, brows, eyes, skin, ... }                             // same keys as `params` in assets/people/index.json
Entry   = { id: 'my-…', name, local: true, base, joints, eyes, albedo: Blob, relief: Blob, thumb: Blob, params, made: ISO date }
```
```js
findFaces(photo, { base }) -> Promise<Face[]>                fitFace(photo, face, { base, onProgress, signal }) -> Promise<Fit>
segment(photo, face, { base }) -> Promise<Masks>             bakeSkin(photo, fit, masks | null, { base, size, onProgress, signal }) -> Promise<Skin>
guessLook(photo, fit, masks, skin) -> Look                   // pure function
engine.people.fromPhoto(file | Blob | ImageBitmap, { onStep(step, info), choose(faces, photo) -> Promise<index>, signal }) -> Promise<Entry>   // also shows the person
engine.people.remove(id)   engine.people.rename(id, name)   engine.people.list   // local people come after the cast; load/blend/thumb work for them too
```
`onStep` names: 'read', 'find', 'shape', 'skin', 'hair', 'done'; `info` = { fraction, photo, face, fit } as known so far.
Errors are `PhotoError` (exported by person.js) with `code`: 'unreadable', 'no-face', 'too-small', 'too-turned', 'covered', 'model', 'cancelled'.
The code must run on the page when workers are not allowed. Paths come from `engine.base`; nothing is fetched from another host. In a frame without an origin of its own (`sandbox="allow-scripts"`) the browser refuses a worker from a file, but allows one made from a blob that then loads the file: `startWorker()` does that, so the heavy steps stay off the page there too. A classic worker started this way has no address of its own; it finds its neighbours from `self.src`. The host has to send `Access-Control-Allow-Origin`.

## Shape: from points to a resting face (`src/photo/fit.js`)
- Points: the network looks until its square settles, then once mirrored and once from 15 % further away; the three answers are averaged and their disagreement widens each point's tolerance. `TUNE` holds the solver's weights (measured on renders with known shape).
- `posed`, `identity`, `expression`, `rotations`, `K` describe the head **as it is in the photo**: jaw, lips and lids lie within about 1 mm of the photo's.
- `base` is **the person at rest, not identity alone** (`resting()`, constants in `REST`): a mild friendly mouth stays, because that is what people recognise; laughing is reduced to it; the lips close along the whole seam; eyes narrowed by a smile, by sun (which also pulls the brows down) or by looking down open again to the person's own opening, a person's own hooded lids stay; brows pulled down by squinting or a frown go back up (`REST.frown`, `low`, `most`: how much of `brow_lowerer` is taken out), which matters more than any other part of the face for whether somebody looks angry. So `base` + the 68 engine expressions start from a face that already smiles a little if the photo does.
- To see somebody exactly as in the photo, add (`shape(identity + expression)` − what `base` holds) to the rest vertices; do not add `expression` on top of `base`.

## Skin: what is light and what is the person (`src/photo/texture.js`)
- The light is fitted, not blurred away: about 40 directions with the head's own shadows plus an even sky, all >= 0, robustly, and one sharp lamp or sun where the picture asks for it. `light.hard` (0..1) is how much hard or unexplained light is left; only then are broad tones, lines and local colour held back.
- What stays is the person's: cheeks, nose, under-eye tone, lips with their own border, freckles, moles, folds. Differences between the halves count as light, except detail; so does yellow without red (a lit wall or garden), and shine. Neck folds stay out of the colour (see "Folds"). Lines on **one half only** are loose hair or its shadow and are dropped. Folds that exist only because of the expression in the photo (skin pressed together between `posed` and `base`) are softened, and the redder light between their walls is not taken for colour. Red on the upper lids, tints round the eyes behind glasses and bright lines across the lower lid (`lidU`, `eyeW`, `lidL`) are held back, patches of colour on the forehead too (they are shine or shade); next to the eyes both halves get the mean, and where loose strands cross one lower lid (`lidL`) the patch comes from the other eye. When a head is turned so far that one half is a copy of the other (`away`), the copy also counts as clear of hair.
- Soft light: what is finer than about a centimetre is taken as it is (`T0`), the wide dark part of folds only partly, because the model has the same folds and shades them again. About a fifth of the even shading (`KEEP`) stays in the colour, more looks dirty, less looks flat. Round the eyes (`eyeZ`) the lash line, the crease and the shade of the lids are kept; between the brows (`glab`) frown lines are taken out almost completely, in colour and in relief, and so are the knots above the inner ends of the brows: a trace of a frown makes somebody look angry in every other expression.
- **Folds** (`folds.js`, only for people from photos: `job.folds`). The fitted head has the right proportions but is smooth: jowls, deep folds beside nose and mouth, bags under the eyes, crow's feet and neck bands exist only as shading, and shading that is taken out as light makes old people young. So what the smooth head does not explain is read as shape: the fitted light says how brightness changes when skin tilts (`light.turn`), hollows are darker whatever the light (`valley`), and `solveFolds()` finds the height that explains both, for all sizes from pores to 2 cm at once. Nothing is added that the photo does not show.
  - The broad part goes into the mesh: `Skin.push` moves the head's vertices along their normals (`pushed()`, called by person.js on `fit.base`). The mesh has a vertex every 2 to 5 mm, so the rest (`dent`) goes into the relief picture as **colour**: blue minus red, 110 steps = `FOLD_MM`; its brightness is the fine relief as before. Grey pictures (the cast, people saved earlier) have no folds and look as they always did. skin.js reads both (`FS_DETAIL`; strength `foldGain`).
  - The light found this way leaves the colour. `FOLD_INK` of the darkness that no tilt explains (the bottom of a groove) is painted back.
  - **Only what comes with creases is a fold** (`creases()`): dark lines at least half a centimetre long, brighter on both sides, on both halves of the face. Smooth faces have unexplained forms as well, but that is light the fit could not explain, and as relief it makes a man of 25 look 50. How much of all this is used (`lined`) depends on the lines beside the eyes and across the forehead, where no beard grows: 4 to 6 on the smooth test faces, 9 and more on the others (`say('creases', ...)`: across the forehead, beside the eyes; the first counts twice). In a photo of a laugh the lines beside the eyes count half (`job.folds.smile`).
  - Strength: a render keeps about two thirds of the light-dark contrast that folds have in the photo, so lined faces get up to a fifth more; photos with very strong contrast (phones sharpen faces) get up to 30 % less.
  - Kept out: lips, lids and lashes, nostrils, ears, brow hairs, brown spots (redder and yellower than skin, a groove is not), broad shade along the hair, upright lines on the forehead, the borders of what is seen of the neck, broad forms of nose and forehead (the fit has those). Frown lines, upper lids and the neck count half, folds of a smile less (`calm`). In hard light everything counts half or less, because shadow edges look like folds. The half of the face that is not seen gets the folds of the other.
- **Brightness** (`whitePoint()`): a photo does not say how light a skin is, only how light it came out. The usual exposure is assumed, corrected by the white of the eyes and teeth, by how contrasty the light is, and for faces that are a small part of the picture (the camera exposed for the rest). Colour moves towards ordinary skin only as far as the light's colour is unusual. Behind glasses the eyes are not used.
- Warm colour next to hair counts less (the hair throws it there), and what only one half of the face shows is left out, except on the lips, which are always filled from the lips.
- **Brows are painted into `albedo` as photographed** (place, width, density, colour); the hair module only lays a few hairs over them. `browSet()` in look.js turns `Skin.brows` into those settings. Giving somebody dense brow hairs on top draws the brows twice. A second dark band above the inner end, behind a gap, is a crease and is left out; sun on single hairs does not count as their colour; in small pictures both brows get the mean of the two.
- `albedo` is a little stronger in colour than the photo's skin and has the soft surface reflection taken out (.018 linear), because skin.js adds that reflection again and the film curve pulls bright colours towards white (`pale`: a constant step for fair skin, so that spots do not grow stronger; lips get more yellow instead). `tone` is without this.
- **The photo has been through a film curve once, and ours comes on top**: it would draw broad shade and brows a third too dark. `devel()` is our curve (core/post.glsl.js, `film`) the other way round; it is applied to the broad tones and to the depth of the brows, not to fine lines (they would fade, and old people lose years) and not to very black brows. Change it together with `film`.
- Lines beside the eyes and across the cheeks that are clearly there get a little more depth and relief (`lines`), because our light is more even than most photos; smooth faces get none. Faces with many clear lines (`seen` > 2.35) get up to three quarters more relief, because in our light old people otherwise lose years. Where folds were found (see "Folds") this seldom acts, because the lines have left the colour by then.
- **Lips**: dark fine detail counts by 70 %, because the lip surface in skin.js darkens it again; where they are bluer than the skin, 72 % of that is kept, or they turn purple. Behind glasses what is left of the rim's line and tint in the skin is softened (`eyeW`).
- **A neck is less red than the face above it** (`neckT`): from the jaw down `ln R/Y` drops by .065, with the blue kept in step so that it does not turn yellow. The body takes its colour from the neck, so it follows. The built-in cast has its own neck colour from its pictures and was not baked again.

## Under-hair colour
`engine.hair.under` = { tex, version } or null: a texture in head UV space (rgb = hair colour, linear in an sRGB texture; a = how much of the skin is covered by short hair, roots and their shadow) for scalp, beard, brows and the line of the lashes. skin.js mixes it into the skin colour and roughness before shading, so hair never stands on bare bright skin.

## Body
`engine.human.stature()` -> standing height in metres with the current sliders; `engine.human.setStature(metres)` moves the height slider; `engine.human.statureRange()` -> [min, max]. The interface shows feet and inches (5′ 10″).
Body sliders (`meta.bodySliders`, -1..1): height, weight, muscle, figure (-1 feminine … 1 masculine; 0 suits either and is where a new person starts), bust, shoulders, chest, waist, hips, neckSize, arms, legs.

## People made here (`src/people.js`)
```js
engine.people.list                    // cast first, then local people: { id: 'my-…', name, blurb, local: true, made, params, notes: [text], quality, saved }
engine.people.on(f) -> off()          // f(people) after every change of the list (added, renamed, removed, stored, new thumbnail); also `version`
engine.people.fromPhoto(source, { onStep, choose, signal, show })   // show(entry) -> Promise: optional, replaces people.load(entry.id) (e.g. so undo and defaults follow). A second call cancels the first with code 'cancelled'
engine.people.making                  // truthy while a photo is being worked on
engine.people.remove(id) -> entry     // shows a neighbour if that person was on screen      engine.people.restore(id) -> entry   // undo, until the page closes
engine.people.rename(id, name)        engine.people.thumb(entry) -> URL ('' while there is none yet)
engine.people.storage                 // 'ok' | 'blocked' (private window) | 'full'; entry.saved false = kept for this visit only; people.keep(id) tries again
```
The little picture (`portrait()`) is taken when this person's own hair has grown; if that takes longer than half a minute the person is shown first and the picture follows (`later()`). While a part cannot say how far it is, the reported fraction creeps on.

Somebody from a photo is first seen in `LIGHT` (person.js): the usual room with the window more in front and a little more exposure, near to how most photos are lit. add.js switches between `LIGHT` and `PLAIN` when people change, only while the place and its light are untouched.

`choose` is only called when several faces are large enough. PhotoError has a ready sentence in `message`. What a visitor changes on a local person is stored with that person when another one is chosen.

How hair, beard, brows and eyes are read (`src/photo/look.js`, all of it in `look.worker.js`, or in slices on the page where workers are blocked): `readLook(photo, fit, masks, skin, rig, { signal, onProgress, budget })` = `guessLook()` for colours, beard, brows, eyes and parting, then `hairmatch.js`, which grows each likely style on the fitted head and keeps the one whose outline covers the photo's hair best. The slider values come from renders of people with known hair (tables `DARK`, `WHITEHAIR`, `WHITEBEARD`, `CHINPATCH`, `BROWDARK` in look.js): **when hair.glsl.js or the slider curves in hair.js change, these must be measured again.** A new entry in `SCALP` takes part by itself.
- The search counts tries, not time, so a photo gives the same hair on every computer. Tight curls shade themselves, so white ones have their own table (`greyCoils`). Short white curls are often taken for a hat by the network: when it cannot decide (hair and "other" mixed over the scalp) and the colour is pale and neutral, it is hair. Hair that falls to one side says where the parting is, whatever the outline says. Tied hair (`measured.tied`) only tries styles with `tail`, tight long strands (`kinds[3]`) only those with `plait`; nobody else gets these. Where both ears are in full view (`measured.ears` < .4) styles that hide them (`ears` in styles.js) are out, and a clear parting (`partD`) speaks against tousled and slicked-back hair. Silver between darker strands counts by its bright strands (`hairHi`), as long as the dark ones are not black: shine on black hair is not grey.
- Beard: density and grey of moustache, chin, cheek and jaw come from how much skin each part hides and how white it is (`measured.hide`, `whiteZones`, through `beardGreys()` of hair.js); dark hair that hides little skin becomes `patchy`.
- A shaved beard: dark hair, no beard, but a grey shade on the upper lip and under the lower one (`zones.stache`, `soul`) gives `skin.stubble` (up to .42), a tint painted by skin.js without hairs. A beard on a thin stretch of jaw only (`thinJaw`) is a moustache with a chin beard, not a ring.
- Hair colour: gold in the light parts makes blonde golden instead of platinum; dark hair with sunlit ends counts by its dark parts and gets `variation`. Tied hair also gets `hair.temples` (0..1, how far the hair covers the temples) with a hairline height to suit, so that the forehead is round and not square.
- Irises: a light eye gets its own measured hue as a hex colour, at about .0375 + .65 × its measured brightness, because our eyes catch more light than the ring that is measured; dark ones stay presets, because reflections decide their measured colour. Under an orange lamp every eye looks green once the light is taken out, so there it is hazel or brown (`WARM`). Of irises narrower than 16 pixels only the middle counts, where the lids do not redden it.

Glasses (`src/readglasses.js`, called by `guessLook()`): the outline of every frame, fitted to this very head, is laid over the photo in several sizes and heights; a wire must stand out from both sides, a broad rim must show both of its edges. The best one counts as worn when it scores .6 (faces without glasses reach .55), or .45 where the segmentation has found something worn at the eyes. Rim width above and below, colour in the light of the photo (acetate: which of our colours plus a colourless shine explains the rim, `acetateColor()`; amber clouds on dark = tortoiseshell), and skin inside against outside the lens give style, colour and tint: `look.glasses = {style, color, size, height, tint}`. Rimless pairs are only found with the help of the segmentation. The lens reflections themselves are left out of the skin by `texture.js`.

`look.notes` holds sentences for the visitor (glasses, hat, unreadable eyes).
