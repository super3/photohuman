# anatomy.json + anatomy.bin.gz (gzip of what is called anatomy.bin here): bones and muscles in the resting base body

The data is under CC BY-SA 4.0 (see LICENSE.md in this folder). The reader, `src/muscles/anatomy.js`, is our own code (MIT). The way from the source to these files: `tools/anatomy/build.sh`.

**What is stored.** The left half, in the resting base body of `assets/human.bin` (metres, +X = the person's left, +Y up, +Z forwards). The right half is its mirror image: x turned round, joints swapped by `swap`, corners of the triangles in the other order. Parts in the middle (spine, breastbone, skull) are cut at x = 0; there both halves share their normals.

**anatomy.json**

| Key | Meaning |
|---|---|
| `n`, `triangles` | vertices and triangles of the half |
| `groups` | the 50 muscle groups of the panel, in its order: `key`, `name` |
| `parts` | one per mesh: `name`, `group` (number or -1), `under` (group whose effort shows where the part is a tendon sheet, i.e. where `tint` is high), `kind` (muscle, tendon, bone, cartilage, tooth), `layer` (top, deep, bone, kept), `source`, `fma`, `v` [first vertex, count], `t` [first triangle, count] |
| `ranges` | per layer [first index, count]; `deep` (18 % of the triangles) lies under others and shows only in gaps between them; `kept` are the bones of head, hands and feet, where the skin stays in the muscle view: of these it draws only what shows where the skin fades out (skull, wrist, ankle) |
| `format` | 2 |
| `joints`, `swap` | names of what `idx` counts: the 70 joints and helpers of the body (as in `human.names` + helpers), then 4 bones with matrices of their own: left_humerus, right_humerus, left_patella, right_patella; number of the same one on the other side |
| `stiff` | for those four: `head` = centre of the ball of the upper arm bone in the resting base body, `on` = vertices of its round surface (they carry the centre into another body), `patella` = [share of the knee's bend it turns with, metres per radian squared it moves towards the joint], `knee` = direction from the joint to the kneecap |
| `handles`, `touch` | skin vertices that carry changes of the body inwards; bit per skin vertex: belongs to the outside of the body (not mouth, not eye sockets), base64 |
| `give`, `giveMix` | per body slider: how much of what it does to the skin the muscles do as well, [outwards, inwards] (our estimate) |
| `arrays` | per array `off`, `len` in the .bin, `k` numbers per vertex, `bits`, `signed`, `scale`, `add` |

**anatomy.bin.** Every component by itself: k blocks of n numbers. Each number is the difference to the vertex before (wrapping), zigzag coded; 16-bit blocks hold all low bytes, then all high bytes. Value = number * `scale` + `add`.

| Array | Meaning |
|---|---|
| `pos` | place, 0.05 mm steps |
| `idx`, `wgt` | four joints, four weights that add up to 255 |
| `share` | 255 at the skin, 0 at the core of limbs and spine: how much of a change of the skin reaches the point |
| `v` | course along the muscle, 0 at its start, 255 at its end |
| `pq` | metres: where the fibre through this point crosses the middle of the muscle. Constant along a fibre |
| `dir` | direction of the fibre at rest, octahedron coded (xy of the folded octahedron, /127) |
| `tint` | 0 red muscle, 255 pale tendon |
| `ao` | shade from the muscles around it |
| `tri` | corners: `top - number`; where the number is 0, a new vertex begins and `top` rises by one. Low bytes, then high bytes |

**Fibres in a shader.** Streaks = noise(pq / 0.0022, v * 7) (three coordinates): long along the muscle, thin across it, fanning out where the muscle does, without a seam. `dir`, skinned like a normal, is the tangent for the silky highlight.

**Bones that must stay straight.** `stiff(human, an, seat)` after `human.update()` gives 8 matrices (128 numbers) for the shader, behind the 70 of the body: `mat4 bone(int i) { return i < 70 ? uJ[i] : uStiff[i - 70]; }`. The joint of the arm in the rig lies 27 mm below, 10 mm outside and 10 mm behind the centre of the real ball joint, so with the weights of the skin the upper arm bone broke off below its head as soon as the arm was raised. Now it runs straight from the elbow to the socket. `seat` .8 for the bones view, .2 for the muscle view (the socket is covered there). The two bones of the forearm (numbers 74 to 77, given to their points when the file is read) are held at both ends: at the elbow and at the wrist, which turns over with the hand. With the weights of the skin they were wrung like a cloth and stood up to 46 mm beside the wrist in curls.

**In another body.** `new Fit(plain(human), an)` and `bind()` once (about a second), `run(state(human))` whenever `human.shapeVersion` has changed; then upload `an.rest` and `an.normal` and skin them with the matrices of the body (`uJ[70]`) and the eight of `stiff()`.

**Muscles that work get thicker.** `fit.swell(human.flesh.data)`, once after `bind()` and as soon as somebody has moved, gives four bytes for each point: muscle (2 x group + side), lift, muscle, lift. The point goes out along its normal by the lifts times `human.flesh.lift` of those muscles, the same numbers that lift the skin (`src/motion/flesh.js`), so the muscles stay under it. Bones have none.

**Which mesh belongs to which muscle.** groups.csv: the 50 groups with their meshes in the source, left and right. Parts with group -1 are bones, cartilage and what no group of the panel names (tendons, tendon sheets, a few small muscles).

**Colours and surfaces** are in `src/materials/muscle.js`: `SCALE` turns effort into colour; where `under` differs from `group`, the effort shown slides from the one to the other between `tint` 0.25 and 0.75.
