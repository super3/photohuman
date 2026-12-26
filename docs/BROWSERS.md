# Browsers and phones

What has been tried where, what is only known from reading, and a five-minute check for a real iPhone and a real Android phone. **Nobody has run this app on a real phone or in Apple's Safari for this document.** Two of its relatives were used instead; they find many faults, not all.

## What was tried

Software rendering on Linux, December 2026: 1 to 3 frames a second, so nothing here says how fast a real device is. "Without drawing" means that every drawing call was left out (`"draw":false`), which makes a visit quick; the picture is black then, everything else runs.

| | Firefox 162 | WebKitGTK 2.52 (relative of Safari 26) | Phone screens in Chromium |
|---|---|---|---|
| Start, everything loaded, no graphics error | yes | yes | yes, also on 320 x 454 |
| Other people | yes | yes, without drawing | covered by the button check |
| Hair, clothes, glasses | yes | yes | covered by the button check |
| A photo becomes a person, still there after a reload | yes, without drawing | yes, without drawing | yes, without drawing (a sideways JPEG of 11 megapixels) |
| Photos stored sideways, all 8 kinds | yes | yes | no |
| Speech: sound recorded, mouth moves | yes | yes | "Say it" only |
| Render a picture, copy, save | yes | yes | render only |
| Messages in the console | none | notices of the face finder | none |

*Phone screens* are the sizes 390 x 664 and 320 x 454 in Chromium, upright and on the side, with touch, notch and home bar, an on-screen keyboard of both kinds, and without the graphics extensions phones often lack. All nine tabs were searched for buttons that are hidden, covered or off the screen. One finger turns, two fingers zoom, the sheet follows its grip, the page itself stays put.

*Network*: with 4 Mbit/s and 200 ms the app is ready after 53 to 55 s (21.6 MB). A line that is cut while loading gives a message and a button that works once the line is back; later, another person who cannot be fetched gives a short note and the present one stays.

**Not solved**: the rare frozen page in Firefox on Linux, see the table.

**Not tried**: Safari itself, any real phone, Firefox and Chrome on Android, Windows and macOS, a real graphics chip, a HEIC photo, a call that interrupts speech.

## What was found and changed

| What went wrong | Where | Now |
|---|---|---|
| Eyebrows missing, skin waxy with hard edges. Skin, fabric and vertex maps use the alpha channel of a PNG as a fourth number. WebKit multiplies the colours by it in `createImageBitmap`, whatever options are given. On average `skin_verts.png` arrived 47 of 255 off, `skin_micro.png` 35, `skin_masks2.png` 29. No error is reported. By their source all Safari branches read below do the same; only WebKit's `main` is repaired. | WebKitGTK, measured | A test with one pixel; browsers that fail it load these files through an `<img>`. All PNGs arrive exactly (`picture()` in `src/core/gl.js`). |
| For a moment a small black ring or dot in the hair. A hair thinner than a pixel is often read a little beside its own edge, and there its colour ran on below zero: in every one of 25 frames looked at, once dark enough to show. | WebKitGTK and Chromium, so probably every browser | Hair colours stop at zero (`hair.glsl.js`), and so does the finished picture (`post.glsl.js`). In 45 frames in WebKitGTK and 25 in Chromium after that nothing was below zero. |
| The whole page froze for good when somebody was about to speak, in 2 of 7 visits with a sound card. The app asks for `AudioContext.outputLatency` in every frame; Firefox holds the lock of its sound graph while it waits for the sound process, and there PulseAudio waits for the callback that wants the same lock (`MediaTrackGraph.cpp`, `cubeb-pulse-rs`; seen in the stacks of the frozen process). | Firefox on Linux | There a fixed 40 ms are used and nothing is asked (`talk.js`). In 44 visits after that one more stopped around the same point; its cause was not found. |
| The bar at the start did not move and showed no megabytes while the 9.7 MB of the body arrived, 22 s at 4 Mbit/s: one number format was missing from a table, so the total was not a number. | every browser | It moves from the first second (`main.js`). |
| With the on-screen keyboard open the text box and "Say it" were both out of sight. | phone screens | While somebody types on a phone the panel makes room and both stay visible (`device.js`, class `typing`). |
| Safari moves the visible part of the page down to the text box; the app did not follow, so its top was cut off and a strip below stayed empty. | phone screens, WebKit's source | The app follows the visible part. |
| On its side with a camera notch the panel lost the width of the notch: sliders were stubs, the box "Render photo" was cut off on the left. The bar over the picture reached under the notch and into the home bar, the box "Render photo" down to the edge of the screen. On the smallest screens words stuck out of their buttons. | phone screens | The panel is wider by the notch, the bar, its menu and the box keep clear of both, "Render" stays in sight where the box has to scroll, the small screens have tighter rules (end of `app.css`). |
| After another app had been in front, the graphics memory was gone and a message asked to reload. | phone screens (loss forced) | The page loads again by itself, once in two minutes at most. The message stays when that would lose something: somebody made from a photo who could not be stored, a picture that is being made or is open and not yet saved, anything else that is open on top. It also stays when the graphics memory goes in full view. |
| Speech was silent on an iPhone with the ringer switched off. | read only | See "Silent switch" below. |
| The keyboard for numbers had no minus sign on an iPhone. | read only | Fields that may go below zero ask for the full keyboard. |
| Photos of 24 or 48 megapixels were opened twice at the same time, up to 200 MB each. | read only | On touch screens anything above 1.5 MB and every HEIC is opened once. |
| In Safari 16.4 to 16.6 the photo reader's cut-out failed on the page itself: `OffscreenCanvas` exists there without WebGL. | read only | On the page an ordinary canvas is used. |
| A long press on the picture marked text around it. | read only | Switched off for the picture. |

## Only read, not tried

Each line was checked in the source of WebKit (branches `safari-7618` = Safari 17.4 to `safari-7626` and `main`, December 2026) or in the place named.

- **Graphics limits of iPhones**: 16 textures in one shader stage, 32 for both together, 8 render targets, 4 on old chips (`mtl_common.h` in ANGLE's Metal part). The largest material, the skin, uses 17: 5 in the vertex stage and 12 in the fragment stage (counted in the shaders as the browser translates them). So four more fit into the fragment stage. The software renderer used for tests allows 32 in each stage and does not complain; `tools/visit.mjs` prints the count.
- **Pictures with four channels of numbers**: see the table. The `<img>` way out has been in WebKit for years (`GraphicsContextGLCG.cpp`, `AlphaOption::NotPremultiplied`).
- **Silent switch**: sound a page makes with Web Audio belongs to the category "ambient", which iOS mutes with the switch (`MediaSessionManagerCocoa.mm`). `navigator.audioSession.type = 'playback'` changes that (Safari 16.4 and newer). It is set only while somebody speaks, because it also stops other music on the phone.
- **Sound needs a tap** (`AudioContext.cpp`): the context is made and started inside the click on "Say it" and on a performance. After a call or a locked screen the context is `interrupted`; it is asked to go on once, then the mouth goes on without sound and says so.
- **Keyboard**: up to iOS 26 only the visual viewport shrinks and Safari moves it; newer WebKit follows `interactive-widget=resizes-content` (`UnifiedWebPreferences.yaml`), as Chrome and Firefox on Android do. `src/ui/device.js` handles the first kind, the second needs nothing. Some versions of iOS 26 leave `visualViewport.offsetTop` above zero after the keyboard has gone ([forum thread](https://developer.apple.com/forums/thread/800125)); then the app sits a little too high until the page is touched again.
- **Memory**: iOS gives no number for what a page may use and simply reloads or closes it. Counted here: 300 MB of graphics memory after the start with a small picture, about 200 bytes more for each pixel drawn (0.9 megapixels: 180 MB), at most 630 MB while a photo of 1600 pixels is made and 1.6 GB for one of 3200. The last is likely to end the page on an iPhone.
- **Lost picture**: WebGL lives in a process of its own; when iOS ends it, every context is lost (`RemoteGraphicsContextGLProxy.cpp`).
- **Stored people**: Safari deletes everything a page has stored after seven days of using Safari without a visit to that page ([WebKit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)). A page put on the Home Screen is exempt, and only there `navigator.storage.persist()` is usually granted ([WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/)). People made from photos are therefore not safe for ever on an iPhone. The app does not say so yet.
- **Private windows**: `localStorage` and IndexedDB are inside try/catch everywhere; without them everything lasts until the page is closed, and the People tab says so. Pictures are stored as bytes, not as Blobs.
- **Photos from the camera**: iPhones hand over JPEG or HEIC; Safari 17 opens both. In other browsers a HEIC gets its own message.
- **Oldest version that can work**: Safari 16.4 and Firefox 121. Below that the voice and the photo reader cannot start (WebAssembly SIMD, module workers), in Firefox also buttons with an icon lose their layout (`:has()`). Nothing tests for this; the parts fail one by one with their own messages.
- **32-bit float targets** (`EXT_color_buffer_float`) are required; the start screen says so where they are missing. 32-bit textures that cannot be smoothed (`OES_texture_float_linear`, missing on many phones) are not needed.
- **Speed**: no frame timer in Safari and Firefox (`EXT_disjoint_timer_query_webgl2`), so the quality control goes by the frame rate alone. In low power mode an iPhone draws 30 frames a second whatever the load; the control notices that less resolution does not help and gives it back.

## Five minutes with a real phone

Open the app's address in Safari (iPhone) and in Chrome (Android). Write down the phone, its system version and the number of the first step that goes wrong, with a screenshot.

1. **Start** (1 min). The bar fills, a face appears. *Wrong:* grey clay instead of skin, black or pink patches, small black dots or rings, a skin that looks flat or blotchy on lips, nose and ears, a message.
2. **Look** (30 s). One finger turns the person, two fingers zoom and move, a double tap goes closer. The page itself must not zoom or scroll. Press "Whole body". Note the frames a second at the top.
3. **Panel** (30 s). Pull the panel up and down by its grip. Move a slider under Face with a finger on its knob; tap beside the knob: it jumps there. Tap the number and type `-0.5`: the keyboard needs a minus sign.
4. **People, hair, clothes** (45 s). Tap two other people, a long hair style, a hoodie, round glasses.
5. **Voice** (45 s). On the iPhone switch the ringer **off** first. Acting, tap the text box: box and "Say it" must stay visible above the keyboard. Type a line, tap "Say it". *Wrong:* no sound, or lips clearly early or late. Close the keyboard: no empty strip at the bottom.
6. **Turn the phone** on its side and back (15 s). Nothing sits under the camera notch or the home bar.
7. **Photo** (1 min). People, Add a photo, choose one from the library with **one** upright face, taken with the phone in portrait. *Wrong:* the photo lies on its side, the page reloads, a message.
8. **Leave and come back** (20 s). Go to another app for ten seconds, also lock the screen once. The person is there again, at worst after loading by itself.
9. **Picture** (30 s). Render photo, Portrait, 1600, Quick, Render. Press and hold the result: "Save to Photos" (iPhone), "Download image" (Android).
10. **Reload** the page. The same person with the same clothes is back, and so is the one from the photo.

## Trying it again here

```bash
node tools/visit.mjs firefox out        # real Firefox, real clicks: start, save a picture, people, hair, clothes, speech, reload
node tools/visit.mjs webkit out         # WebKitGTK, the nearest thing to Safari on Linux
node tools/visit.mjs firefox out start,photo '{"photo":"face.jpg"}'
```

Each writes a log and a picture per step. Without a graphics chip a visit takes many minutes; `'{"draw":false}'` leaves the drawing out and is much quicker. The pictures must be looked at: a wrong skin gives no error. Sound needs a sound card or a virtual one; the frozen page in Firefox was only seen with one.
