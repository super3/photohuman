# Photohuman in your own page

Two ways, both without a server, an account or a build step:

- **A module** (`src/photohuman.js`): your script puts a person into any element and talks to them directly. For pages that lie next to Photohuman's files, or on any site if those files are served with `Access-Control-Allow-Origin: *` (GitHub Pages does that).
- **A frame** (`embed.html`): an `<iframe>` with options in its address, and messages for everything else. Your page and Photohuman stay apart.

Copy `embed.html`, `LICENSE`, `assets`, `src`, `vendor`, `docs/CREDITS.md` and `docs/licenses` to your server, each in the same place as here. `docs/CREDITS.md` says who has to be named. Types for editors and TypeScript are in `src/photohuman.d.ts`.

Working examples: [page.html](examples/page.html) and [frame.html](examples/frame.html).

`src/photohuman.js`, `embed.html` and what is written here keep their names and meaning when Photohuman changes; calls may be added. Every other file may change at any time, so do not import it.

## The module

```html
<div id="person" style="width: 400px; height: 500px"></div>
<script type="module">
  import { create } from './photohuman/src/photohuman.js';

  const person = await create('#person', { person: 'ingrid', feeling: 'Smile' });
  document.getElementById('person').onclick = () => person.say('Hello! I live in this page.');
</script>
```

The person fills the element and follows its size. An element without a height gets one: four wide, five high. It needs a width, though: an empty item of a flex row has none, and nobody would be seen. The element has to be able to hold others, so a `<div>` and not a `<canvas>` or an `<img>`.

### With Vite, webpack or another bundler

Do not bundle Photohuman: it finds its parts, workers and files by their place beside each other. Put the folder where your site serves plain files (`public/` in Vite) and import the module by its address, so that the bundler leaves it alone:

```js
const { create } = await import(/* @vite-ignore */ /* webpackIgnore: true */ location.origin + '/photohuman/src/photohuman.js');
```

### create(where, options)

`where` is an element or a selector. Resolves with a `Person` once they can be seen, which takes about 20 MB of downloads the first time.

| Option | |
|---|---|
| `person` | Who, by id. `people()` lists them. |
| `settings` | Settings to start with, see below. |
| `camera` | For example `{ view: 'chest', yaw: 20 }`. |
| `feeling` | `'Neutral'`, `'Smile'`, `'Laugh'`, `'Surprise'`, `'Sad'`, `'Angry'`, `'Disgust'` or `'Doubt'`. |
| `controls` | `true`: visitors turn, zoom and move the view with mouse, fingers or keys. `'turn'`: they can only turn it, with one finger, the mouse or the arrow keys; wheel, second finger, right button and double click stay with your page. Default: nothing. |
| `quality` | `'auto'` (default) follows the speed of the device; `'low'`, `'medium'`, `'high'`; or a number: this share of the element's pixels. |
| `label` | What screen readers say. Default: the person's name. |
| `assets` | Address of the `assets` folder if it is not beside `src`. |
| `onProgress` | Called with 0 to 1. |
| `signal` | An `AbortSignal` that calls the creation off. |

### Who

```js
import { create, people } from './photohuman/src/photohuman.js';

const list = await people();               // [{ id, name, about, picture }], loads nothing heavy
const person = await create('#person', { person: list[0].id });
await person.choose(list[1].id);           // somebody else, in their own hair and clothes
console.log(person.current);               // { id, name }
```

If you call `choose()` again before the last one is done, the newest choice wins. Those before it are dropped and end as the newest does: with `{ id, name }` of whoever is shown then, or with its error. So a visitor can go through a list quickly.

People that a visitor has made from photos in the app stay out of this: a page can neither list nor show them.

### Settings

Everything the app's panel changes has a name.

```js
await person.set({ 'hair.length': 1.3, 'clothes.top': 'hoodie', 'face.jawWidth': -0.4, env: 'loft' });
await person.set({ hair: { length: 1.3 } });   // the same, written as groups
person.get('hair.length');                     // 1.3

const mine = person.settings();                // only what you changed
await person.set(mine);                        // or create('#person', { settings: mine })
```

`person.options()` lists all of them: `{ key, label, type, value, min, max, choices }`. Colours are texts like `'#8e2f2b'`; for the eyes there are names in `choices` as well. The text that **Copy settings** in the app's menu gives works in both places as well: choose somebody and change them there, then paste the text into your page.

`set()` resolves when hair, clothes and place have arrived. If one key or value is wrong, it rejects and changes nothing; a number outside its range moves to the end of the range. Which settings exist can change with a new version of Photohuman. Names that `options()` no longer lists are errors in `set()`, while a text or object from `settings()` or the app always loads and skips what is unknown.

### Speech, feeling, eyes, movement

```js
button.onclick = async () => {
  const how = await person.say('Good morning.', { voice: person.voices[0].id });
  console.log(how);                        // 'spoken', 'silent' or 'stopped'
};
person.stop();
person.feel('Surprise', 0.7);              // strength 0 to 1.5
person.look(document.querySelector('h1')); // or 'viewer', 'around', 'ahead', or { x, y } in the window
person.move('nod');                        // person.moves lists them all
```

- The voices read English only, up to 2,000 characters at a time. The voice runs on the device; the first `say()` downloads it, so expect a wait of seconds to minutes. Without a voice (blocked, offline) the lips move silently and the answer is `'silent'`.
- Browsers allow sound only after a click or key press in your page. Call the first `say()` from there.
- `say()` stops whatever is being said. It also goes on and ends in a tab in the background or when the person is scrolled out of sight.
- `look()` follows an element while it moves. To follow the pointer: `onpointermove = e => person.look({ x: e.clientX, y: e.clientY })`.

### Camera

```js
await person.camera({ view: 'body', yaw: -30 });          // glides there; seconds: 0 jumps
await person.camera({ target: [0, 1.6, 0.1], span: 0.2 }); // metres: a close look at the eyes
const place = person.camera();                            // { view, yaw, pitch, span, lens, target }
await person.camera(place);                               // back to there
```

Angles are degrees, `span` is how many metres fit into the picture, `lens` the focal length in millimetres (24 to 135). `view` is `null` when the picture is none of the three, for example after a visitor has zoomed. Limits move a value to the nearest that is possible. While nobody can see the person (another tab, scrolled away), the camera jumps instead of gliding.

### Pictures

```js
const blob = await person.picture({ width: 1200, height: 1500, quality: 'fine' });
image.src = URL.createObjectURL(blob);
```

`'quick'`, `'fine'` (default) and `'finest'` average 96, 256 or 600 passes and take seconds to minutes; meanwhile the person holds still. `'live'` returns the present frame at once. `type` may be `'image/jpeg'` or `'image/webp'`; `signal` and `onProgress` work as in `create()`.

### Events

```js
const off = person.on('speech', s => { caption.textContent = s.text; });
off();                                     // stops listening
```

| Event | When | Detail |
|---|---|---|
| `person` | Somebody else is shown | `{ id, name }` |
| `speech` | The voice loads, speaks, stops or fails | `{ state, text, progress }`, `text` is a sentence you can show |
| `camera` | A visitor has let go of the view | as `person.camera()` |
| `error` | Something failed outside a call | `{ code, message, fatal }`. `fatal: true`: the picture has stopped, and only `destroy()` is left. `fatal: false`: a part that this graphics chip cannot draw, such as the hair, was left out, and the rest goes on |

### The end

```js
person.destroy();
```

This gives back memory, graphics chip, sound and workers; a `say()` that is still running answers `'stopped'`, every other waiting call is rejected. You can create the next one at once. Several people at the same time work too, but each one costs as much as the first, and browsers allow about 16 pictures of this kind in a page (8 on some phones).

### Errors

Every error is a `PhotohumanError` with a `code` and a sentence in `message`. Only a call that you stop with your own `signal` rejects with that signal's reason.

| Code | |
|---|---|
| `no-element` | The element was not found, or it cannot hold others. |
| `no-webgl2`, `no-float-targets`, `no-shaders` | This browser or graphics chip cannot show a person. Show a picture instead: `people()` has one for each. |
| `network` | A file could not be downloaded. Trying again is worth it. |
| `unknown-person`, `bad-setting`, `bad-value` | A wrong argument; the message says what would be right. |
| `speech` | This text could not be spoken. |
| `lost` | The graphics chip dropped the picture. `destroy()` and `create()` again. |
| `destroyed` | The person is gone. |
| `failed` | Anything else; `cause` has the original error. |

## The frame

```html
<iframe src="https://example.org/photohuman/embed.html?person=ingrid&feeling=Smile" allow="autoplay"
        title="Photohuman" style="width: 400px; height: 500px; border: 0"></iframe>
```

Options in the address: `person`, `feeling`, `view`, `yaw`, `pitch`, `span`, `lens`, `controls` (`1` or `turn`), `quality`, `label`, `settings` (the copied text, encoded) and `origin`. They mean the same as above. `allow="autoplay"` lets a click in your page start the voice in the frame.

### Messages

The frame listens to nobody unless you say to whom: put the origin of your page into the address, `&origin=https://my-site.example`, more than once if there are several. Then only a page from there, and only the one directly around the frame, may call, and only such a page gets answers and events.

```js
const frame = document.querySelector('iframe'), photohuman = 'https://example.org';

addEventListener('message', e => {
  if (e.source !== frame.contentWindow || e.origin !== photohuman) return;   // always check both
  if (e.data.photohuman === 'event' && e.data.type === 'ready')
    frame.contentWindow.postMessage({ photohuman: 'call', id: 1, name: 'feel', args: ['Laugh'] }, photohuman);
  if (e.data.photohuman === 'answer') console.log(e.data.id, e.data.error ?? e.data.value);
});
```

- **You send** `{ photohuman: 'call', id, name, args }`. `name` is any call or list from above except `on` and `destroy`: `choose`, `set`, `get`, `settings`, `options`, `say`, `stop`, `feel`, `look`, `move`, `camera`, `picture`, `current`, `people`, `voices`, `feelings`, `moves`, `missing`. `id` is yours, to find the answer.
- **You get** `{ photohuman: 'answer', id, value }` or `{ photohuman: 'answer', id, error: { code, message } }`, and `{ photohuman: 'event', type, detail }` for `ready`, `progress`, `person`, `speech`, `camera` and `error`.
- `ready` comes when the person can be seen, with `{ current, people, voices, feelings, moves }`. It comes again if the visitor reloads the frame, so make the calls that set the scene in answer to it. Calls sent earlier than that, but after the frame's `load` event, wait for it.
- Functions, elements and signals do not fit into messages: `look` takes a word or `{ x, y }` within the frame, and `picture` has no progress.
- To end it, remove the frame.
- When something fails, visitors read a short sentence in the frame and get a button to reload it; the `error` event has the technical one for you.

The origin protects your page and the frame from third parties. It does not decide who may show the frame: anybody can. If only your own pages should, let your server send `Content-Security-Policy: frame-ancestors https://my-site.example`; GitHub Pages cannot do that.

A frame with a `sandbox` attribute needs `allow-scripts`, and `allow-same-origin` unless the server sends `Access-Control-Allow-Origin: *`. With `allow-scripts` alone its messages come from the origin `"null"`, and you have to send to `"*"`.

## Privacy

Nothing leaves the visitor's device: no picture, no text, no statistics. Every file comes from the folder you copied. Microphone and camera are not used.
