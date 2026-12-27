# Photohuman

3D people who live in your browser, and any photo of a face can become one of them. WebGL2 and plain JavaScript modules: no framework, no build step, no server.

[![Try it in your browser: a smiling woman with long dark hair, gold hoop earrings and a yellow sweater in front of a blurred office, drawn by Photohuman](docs/media/portrait.jpg)](https://super3.github.io/photohuman/)

## What it does

- **Add any photo.** Google's GNM head model fits itself to the face, and skin, hair, beard, brows, glasses and earrings are matched to the picture. It all happens on the device; the photo is never uploaded.
- **Whole people.** Skin with light scattering under the surface, eyes with a refracting cornea, hair grown strand by strand, and clothes that swing and fold when they move. Everyone has their own build, with height in feet and inches.
- **More people behind one button.** Random brings in one of fourteen more invented people, each with their own face, skin, build, hair and clothes.
- **They act.** They blink, breathe, look around and show feelings. Type a line in English and they say it in one of eight voices, with matching lips.
- **Tattoos.** Eight drawings or your own picture, dragged over the skin of arms, hands, neck and, in a singlet, shoulders, with size, turn, ink and strength (Look → Skin).
- **Poses for fashion photos.** Fourteen poses to start from, and sliders for hips, trunk, head, legs and arms. Feet stay on the floor, also in high heels and flats.
- **Change everything.** Face, body, skin, eyes, 20 hair styles, clothes, glasses, earrings, and ten places to stand in, each with its own light.
- **Render photo.** Averages hundreds of passes with soft light and real lens blur into a still of up to 3200 pixels.
- **Export to Blender** (in the “…” menu). One `.glb` file with the person as they are on screen: shape, bones, 68 expressions, textures, hair, light and camera. See [tools/blender](tools/blender/README.md).
- **Save to a file, open a file** (in the “…” menu). Takes people made from photos, and their settings, to another device as one `.photohuman` file. No account and no server; you can also drop the file on the page.

| From a photo | Everyone has their own build |
|---|---|
| ![A made-up test photo and the person made from it](docs/media/from-photo.jpg) | ![Five people of different heights and builds side by side](docs/media/cast.jpg) |

| Hair and earrings that move | Clothes that swing and fold |
|---|---|
| ![The app with a red-haired woman, a ponytail and gold hoops, beside the clothes settings](docs/media/app.jpg) | ![A man in a yellow hoodie raising both arms, the fabric pulled into folds](docs/media/clothes.jpg) |

## Demo videos

| The app in 30 seconds | How a person comes together in 15 seconds |
|---|---|
| [![Play the demo: it opens with Samuel, who turns to you and smiles](docs/media/demo.jpg)](https://super3.github.io/photohuman/docs/media/demo.mp4) | [![Play the layers: base mesh, fitted shape, skin relief, skin, eyes, hair, clothing, light](docs/media/layers.jpg)](https://super3.github.io/photohuman/docs/media/layers.mp4) |

## Run it

Serve the folder with any static file server and open it in a current browser with WebGL2:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

The page itself is about 22 MB. The first photo loads about 55 MB more, the first spoken line about 50 MB. A graphics chip is strongly recommended. So far it has mostly been tried in Chromium-based browsers; reports from Safari, Firefox and phones are welcome.

To show it inside a sandboxed frame, the page around it needs `allow-same-origin` in the `sandbox` list, or a server that sends `Access-Control-Allow-Origin: *` with every file, because such a frame counts as a foreign site. Without `allow-downloads` the browser blocks the save button without a word, so the app then tells the visitor to save the picture by hand.

## Put it online

`.github/workflows/pages.yml` puts the app on GitHub Pages after every change to `main`. It needs one setting, once: **Settings → Pages → Source: GitHub Actions**. Any other static host works too: copy `index.html`, `LICENSE`, `assets`, `css`, `src`, `vendor` and `docs`.

## People from photos

**People → Add a photo** makes a person from a picture of a face. Use a photo of yourself, or of an adult who said yes. People made this way are kept in the browser's own storage on that device until you delete them. The app asks the browser not to clear them, but some do so anyway when the disk is full or, like Safari, when a site has not been opened for a while. The app never guesses whether somebody is a man or a woman: it asks which body belongs to the photo. The likeness is good but not exact: brown and dark skin can still come out too light, most of all in bright photos, and the jaw and neck of older people a little too young. Tied hair is guessed from the front: now and then a bun is missed, or short hair combed straight back gets one. Everyone gets the same well-kept teeth, and small earrings are sometimes misread. [`docs/PHOTO.md`](docs/PHOTO.md) describes the steps.

## Take people to another device

Browsers keep storage per address, so people made on one device, or on the online demo, do not show up anywhere else by themselves.

1. **… → Save to a file** writes one `.photohuman` file, with the person on screen or with all your people. A person takes less than 1 MB.
2. Copy the file to the other device.
3. **… → Open a file** there, or drop the file on the page. If somebody is there already in another version, the app asks whether to keep both or to use the one from the file.

The file holds the face, but not the photo it came from. It is not encrypted, so give it only to somebody who may have it. Devices are not kept in step automatically.

## Export to Blender

**… → Export to Blender** writes a `.glb` file of about 80 to 100 MB. Install `tools/blender/photohuman_import.py` once as an add-on in Blender 4.5 or later, then use **File → Import → Photohuman (.glb)**. Shape and expressions arrive as they are on screen; light on skin, hair and cloth comes close but is not identical. [`tools/blender/README.md`](tools/blender/README.md) has the details and a way to render without opening the window.

## How it works

1. **Shape.** The base mesh is Google's GNM head-and-body model. `tools/bake_geometry.py` packs it with 68 facial expressions, 27 face sliders and 18 body sliders. The browser morphs it on the CPU and bends it on the GPU.
2. **People.** The five built-in people are invented, and so are the fourteen behind the Random button. `tools/people/` makes flat-lit portraits with an image model, fits the mesh to them, and writes the shape and the skin maps with the photo's light and shine removed. Photos that visitors add go through the same skin code.
3. **Places.** Each place starts as a photographed panorama. `tools/bake_env.py` pulls out the windows and lamps as soft shadow-casting lights; the rest lights the person from every direction. For the camera, `tools/bake_rooms.py` turns the same panorama into a small solid room, so walls and furniture stay put when the view turns.
4. **Clothes.** Tops are draped once with a cloth simulation. While somebody moves, a small network ([NeDO](https://zhoujingyu.com/nedo/)) works out on the graphics chip how the cloth follows.
5. **Voice.** [Phonon](https://huggingface.co/gradium/phonon-31m-en), a small speech model, runs on the device. The lips follow the sounds found in the finished audio.
6. **Picture.** `src/core/renderer.js` draws shadows, ambient occlusion, materials, skin scattering, hair, lens blur, bloom and a film-like tone curve, and smooths over time.

| Folder | What |
|---|---|
| `src/` | the app: `core` (renderer), `materials`, `hair`, `acting`, `photo`, `export`, `ui` |
| `assets/` | everything it loads: mesh, people, clothes, rooms, voices |
| `vendor/` | ONNX Runtime Web, MediaPipe and the voice runtime |
| `tools/` | the scripts that made the assets, see [`tools/README.md`](tools/README.md), and the [Blender add-on](tools/blender/README.md) |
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

The code is under the [MIT License](LICENSE). The GNM model, the voices, the rooms and the libraries keep their own permissive licenses (Apache 2.0, MIT, CC0): see [`docs/CREDITS.md`](docs/CREDITS.md).
