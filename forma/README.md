# Forma 2955

Forma turns a portrait into a poseable Google GNM Head v4.0 character. Use the editor to turn the head, change expressions and lighting, or drive the face from a clip. Build 2955 includes fitted short curls, facial hair, and eye and skin shading. It runs separately from the [Photohuman site](../README.md).

## Try the editor

Use Node.js 22.12 or newer and a WebGL2 browser. Hardware acceleration helps, especially during playback. From the repository root, run

```sh
cd forma
npm ci
npm test
npm run build
npm run preview
```

Open the local URL printed by Vite. The built-in portraits and saved `.forma` files work without Python. Append one of these query strings to the local URL to play a study.

| Study | Query string |
| --- | --- |
| Studio turn | `?study=take&quality=review` |
| Window lighting and layer reveal | `?study=window&quality=review` |
| Brow motion | `?study=brows&quality=review` |

For a lighter preview, use `quality=fast`. To make a standalone viewer for the built-in characters and saved portraits, run `npm run offline` and open `Forma.html`. Study URLs require the served version.

## Fit a new photo

Build the editor as above, then run these commands inside `forma/`. The prediction service was tested on Linux x86-64 with Python 3.12. Allow about 2 GB for the Google source and model files in `.runtime/`. The setup script checks each download against a pinned SHA-256 digest.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python tools/setup_prediction.py
.venv/bin/python server.py
```

Open [the local studio](http://127.0.0.1:3000/) and choose **From photo**. Start with a well-lit front view showing the whole hairline. Choose a JPG, PNG, or WebP image up to 32 MB. After the fit, try changing the expression and rotating the head.

The browser sends a resized JPEG to the same server at `/api/predict`. The server listens on loopback by default and processes the image in memory. Keep this service local. A saved `.forma` portrait includes image data, so share it only with permission.

For live editing, run `.venv/bin/python server.py --port 3001` in one terminal and `npm run dev` in another. Vite proxies `/api` to that port.

## What to check

Run `npm test` to check GNM deformation, eye and mouth motion, fitted hair, framing, and playback. To check prediction manually, load [the synthetic sample](public/portrait.jpg) in **From photo**, save the portrait, and reopen it with **Open .forma**.

The Studio and Window studies share one fit from the 220 × 260 synthetic portrait inset in [the second reference](https://x.com/pveerina/status/2135950240700363128). Their poses and lighting were tuned against [the first recording](https://x.com/pveerina/status/2135850402503651509) and the second. The editor renders both studies in 3D. A single photo leaves the sides of the head, depth of the hair, and teeth uncertain. Check those areas in profile and during a smile.

See [model and asset notices](public/THIRD-PARTY.txt) and the [GNM license](GNM-LICENSE.txt) for sources, licenses, and modifications.
