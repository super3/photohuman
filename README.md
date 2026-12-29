# Photohuman

3D people who live in your browser, and any photo of a face can become one of them. WebGL2 and plain JavaScript modules: no framework, no build step, no server.

[![Try it in your browser: a smiling woman with long dark hair, gold hoop earrings and a yellow sweater in front of a blurred office, drawn by Photohuman](docs/media/portrait.jpg)](https://super3.github.io/photohuman/)

## What it does

- **Add any photo.** Google's GNM head model fits itself to the face, and skin, hair, beard, brows, glasses and earrings are matched to the picture: a beard grows where it grows in the photo, and short sides stay short. Not quite right? The sliders that matter most are offered right away. It all happens on the device; the photo is never uploaded.
- **Whole people.** Skin with light scattering under the surface, eyes with a refracting cornea, hair grown strand by strand, and clothes that swing and fold when they move. Everyone has their own build, with height in feet and inches.
- **More people behind one button.** Random brings in one of fourteen more invented people, each with their own face, skin, build, hair and clothes.
- **They act.** They blink, breathe, look around and show feelings. Type a line in English and they say it in one of eight voices, with matching lips.
- **They move.** They walk, run, squat, jump, bend, do push-ups and lift dumbbells (tab Moves). Click the floor and they walk there. Every movement is worked out from body weight, joints and muscles, not recorded.
- **Look inside.** Two switches show the muscles or the bones under the skin. While somebody moves, each muscle glows brighter the harder it works, and a panel lists all of them. The effort is an estimate, not a medical measurement.
- **See how close it is.** Switch on "Show likeness" in the People tab and the app says in percent how close a person comes to the photo.
- **Tattoos.** Eight drawings or your own picture, dragged over the bare skin, with size, turn, ink and strength (Look → Skin). Your picture stays on the device. The face of people made from a photo stays free.
- **Change everything.** Face, body, skin, eyes, 24 hair styles, glasses, earrings, clothes from hoodie to singlet, shorts and high heels (two dresses for the made-up people), and ten places to stand in, each with its own light.
- **Render photo.** A frame over the live view shows exactly what will be in the picture. Then it averages hundreds of passes with soft light and real lens blur into a still of up to 3200 pixels.
- **Save as 3D model.** Anybody on screen can be saved as one `.glb` file with a skeleton and the 52 ARKit face shapes, for Blender, Godot, three.js and other programs that read glTF 2.0. See [below](#people-as-3d-models).

| From a photo | Everyone has their own build |
|---|---|
| ![Mei, made from the small photo in the corner](docs/media/from-photo.jpg) | ![Five people of different heights and builds side by side](docs/media/cast.jpg) |

| Hair and earrings that move | Clothes that swing and fold |
|---|---|
| ![The app with a red-haired woman, a ponytail and gold hoops, beside the clothes settings](docs/media/app.jpg) | ![A man in a yellow hoodie raising both arms, the fabric pulled into folds](docs/media/clothes.jpg) |

## Moves

![The app with the tab Moves open: a woman runs towards you, below the jaw her muscles show instead of the skin and glow where they work, and a panel on the left lists all of them](docs/media/moves.jpg)

Open the tab **Moves** and pick one: walk, run, squats, jump, side bends, push-ups, curls with 1, 5 or 10 kg, or a wave. Click the floor and they walk there. Meanwhile they wear a white tank top and shorts, so that one sees the body work, and the room gives way to a plain grey studio until they stand again. Their own clothes are back when you leave the tab, or at once with the switch "Sportswear".

- **No recordings.** A solver of our own works out every movement from body weight, joints and muscles, guided by published averages of how people walk, run and squat ([how](docs/DESIGN.md#movements-worked-out-in-advance-toolsmotion-assetsmotion)).
- **Every body moves in its own way.** Feet and palms stay where they are put down, hands keep clear of the hips, and soft parts swing with the step.
- **Not finished yet:** in a dress there are only the moves that leave the legs alone. A tank top over long trousers can sink into them in a deep bend, and in a loose singlet a trace of skin can show beside the shoulder strap. Loose shirts crumple in a squat or a jump.

## Demo videos

| The app in 30 seconds | How a person comes together in 15 seconds |
|---|---|
| [![Play the demo: it opens with Mei, who turns to you and smiles](docs/media/demo.jpg)](https://super3.github.io/photohuman/docs/media/demo.mp4) | [![Play the layers: Mei comes together from base mesh, fitted shape, skin relief, skin, eyes, hair, clothing and light](docs/media/layers.jpg)](https://super3.github.io/photohuman/docs/media/layers.mp4) |

## Run it

Serve the folder with any static file server and open it in a current browser with WebGL2:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

The page itself is about 22 MB. The first photo loads about 55 MB more, the first spoken line about 50 MB, and "Show likeness" 31 MB once it is switched on. A graphics chip is strongly recommended. So far it has mostly been tried in Chromium-based browsers; reports from Safari, Firefox and phones are welcome.

To show it inside a sandboxed frame, the page around it needs `allow-same-origin` in the `sandbox` list, or a server that sends `Access-Control-Allow-Origin: *` with every file, because such a frame counts as a foreign site. Without `allow-downloads` the browser blocks the save button without a word, so the app then tells the visitor to save the picture by hand.

## Put it online

`.github/workflows/pages.yml` puts the app on GitHub Pages after every change to `main`. It needs one setting, once: **Settings → Pages → Source: GitHub Actions**. Before that it opens the page once in a browser and stops if a part does not load; the picture is kept with the run. Each release lies in a folder of its own, next to the one before ([`tools/collect_site.sh`](tools/collect_site.sh)), so nobody gets old and new files mixed. Any other static host works too: copy `index.html`, `LICENSE`, `assets`, `css`, `src`, `vendor`, `docs` and `tools/blender`.

## People from photos

**People → Add a photo** makes a person from a picture of a face. Use a photo of yourself, or of an adult who said yes. People made this way are kept in the browser's own storage on that device until you delete them. The app asks the browser not to clear them, but some do so anyway when the disk is full or, like Safari, when a site has not been opened for a while. The app never guesses whether somebody is a man or a woman: it asks which body belongs to the photo. The likeness is good but not exact: brown and dark skin can still come out too light, most of all in bright photos, and the jaw and neck of older people a little too young. Tied hair is guessed from the front: now and then a bun is missed, or short hair combed straight back gets one. Mustaches come out a little too full, and brightly dyed hair is often missed. Right after a person was made, a small box at the top of the People tab offers the sliders that help most. Everyone gets the same well-kept teeth, and small earrings are sometimes misread. [`docs/PHOTO.md`](docs/PHOTO.md) describes the steps.

## People as 3D models

**More → Save as 3D model** makes one `.glb` file (glTF 2.0) of the person on screen: head, hands, clothes, hair, a skeleton with 54 joints, 30 of them in the fingers, and all 52 ARKit face shapes. It is made on the device and has about 20 to 30 MB. Tried in Blender 4.5, Godot 4.3 and three.js; reports from Unity and Unreal are welcome.

Good to know before you put somebody into a game:

- There is no skin under the clothes. Taking them off, or putting on others, shows holes.
- The person stands in a T-pose: arms straight out, palms down. Legs, feet and fingers have joints. There are no animations.
- Somebody with a lot of hair has up to 450,000 triangles, most of them in the hair.
- The eyeballs turn by the joints `LeftEye` and `RightEye`. The `eyeLook` shapes move only the lids, so face capture has to turn the joints as well.
- Hair is made of strips and simpler than in the app, clothes follow the skeleton without swinging, and skin loses its inner glow.
- For Blender there is a small [add-on](tools/blender/README.md), linked in the dialog. It brings back the glow of the skin and the wet eyes. With the switch "Every hair, light and camera" it also shows every single hair, in the light of the place.
- What comes from others in the file is under Apache 2.0 or MIT. Both allow use in work you sell, as long as the licence notes inside the file stay. The model of somebody made from a photo also needs that person's yes.

## How it works

1. **Shape.** The base mesh is Google's GNM head-and-body model. `tools/bake_geometry.py` packs it with 68 facial expressions, 27 face sliders and 12 body sliders. The browser morphs it on the CPU and bends it on the GPU.
2. **People.** The five built-in people are invented, and so are the fourteen behind the Random button. `tools/people/` makes flat-lit portraits with an image model, fits the mesh to them, and writes the shape and the skin maps with the photo's light and shine removed. Photos that visitors add go through the same skin code.
3. **Places.** Each place starts as a photographed panorama. `tools/bake_env.py` pulls out the windows and lamps as soft shadow-casting lights; the rest lights the person from every direction. For the camera, `tools/bake_rooms.py` turns the same panorama into a small solid room, so walls and furniture stay put when the view turns.
4. **Clothes.** Tops are draped once with a cloth simulation. While somebody moves, a small network ([NeDO](https://zhoujingyu.com/nedo/)) works out on the graphics chip how the cloth follows.
5. **Voice.** [Phonon](https://huggingface.co/gradium/phonon-31m-en), a small speech model, runs on the device. The lips follow the sounds found in the finished audio.
6. **Picture.** `src/core/renderer.js` draws shadows, ambient occlusion, materials, skin scattering, hair, lens blur, bloom and a film-like tone curve, and smooths over time.

| Folder | What |
|---|---|
| `src/` | the app: `core` (renderer), `materials`, `hair`, `acting`, `photo`, `ui` |
| `assets/` | everything it loads: mesh, people, clothes, rooms, voices |
| `vendor/` | ONNX Runtime Web, MediaPipe and the voice runtime |
| `tools/` | the scripts that made the assets, see [`tools/README.md`](tools/README.md) |
| `docs/` | [design and module contracts](docs/DESIGN.md), [photo to person](docs/PHOTO.md), [credits](docs/CREDITS.md) |

## Test it

This renders a still without a window. It needs Node and Playwright:

```bash
npm install --no-save playwright && npx playwright install chromium
```

```bash
node tools/shot.mjs out.png '{"w":640,"h":480,"photo":32}'
```

## License

The code is under the [MIT License](LICENSE). The GNM model, the voices, the rooms and the libraries keep their own permissive licenses (Apache 2.0, MIT, CC0): see [`docs/CREDITS.md`](docs/CREDITS.md). One folder is an exception: the bones and muscles in `assets/anatomy/` are under [CC BY-SA 4.0](assets/anatomy/LICENSE.md). Changed copies of them must stay under that license.
