import { keyAt, lookAtTime, lookDefaults, withKey } from './look.js'

export const lookPanel = `
<div class="lookControls">
 <div class="lookLine"><span id="lookTime"></span><span id="lookReadout" aria-live="off"></span></div>
 <div id="aimPad" tabindex="0" role="group" aria-label="Eye direction. Drag or use arrow keys. Home centers the eyes.">
   <i class="lookH"></i><i class="lookV"></i>
   <b id="aimPoint"></b>
 </div>
 <div class="lookLine"><span>Gaze keys</span><span id="keyCount"></span></div>
 <div id="lookRuler"><div id="lookMarks"></div><input type="range" id="lookTimebar" aria-label="Gaze timeline" min="0" step="0.001" value="0" /></div>
 <div class="lookButtons">
   <button id="prevLook" aria-label="Previous gaze key" title="Previous key">‹</button>
   <button id="keyLook">Add key</button>
   <button id="nextLook" aria-label="Next gaze key" title="Next key">›</button>
   <select id="easeLook" aria-label="Eye movement">
     <option>Glance</option><option>Glide</option>
   </select>
 </div>
 <p class="lookHint">Drag to offset the gaze. Add a key, move the playhead, then drag again. Glance moves just before each key. Glide uses the full interval.</p>
 <div class="lookFoot"><button id="centerLook">Center</button><button id="clearLook">Reset gaze</button></div>
</div>`

const signed = (n) => (n > 0 ? '+' : '') + Math.round(n) + '°'
const clamp = (n) => Math.max(-1, Math.min(1, n))

export function mountLook(root, s, { clock, length, pause, seek, save, invalidate }) {
  if (!root) return null
  const q = (id) => root.querySelector('#' + id)
  const pad = q('aimPad'),
    dot = q('aimPoint'),
    bar = q('lookTimebar')
  const mark = q('lookMarks'),
    mode = q('easeLook')
  let lastKeys = null,
    drag = null
  function paint() {
    if (!root.open) return
    const t = clock(),
      d = length(),
      keys = s.gazeKeys
    const [x, y] = lookAtTime(s, t, d)
    const hit = keyAt(keys, t, d)
    q('lookTime').textContent = t.toFixed(2) + ' s'
    const label = signed(x) + ' horizontal, ' + signed(y) + ' vertical'
    q('lookReadout').textContent = signed(x) + ' H   /   ' + signed(y) + ' V'
    pad.title = label
    dot.style.left = 50 + (50 * x) / 28 + '%'
    dot.style.top = 50 - (50 * y) / 21 + '%'
    bar.max = d
    bar.value = t
    bar.style.setProperty('--value', (100 * t) / d + '%')
    q('keyLook').textContent = hit < 0 ? 'Add key' : 'Delete key'
    q('prevLook').disabled = !keys.some((k) => k.t * d < t - 0.0084)
    q('nextLook').disabled = !keys.some((k) => k.t * d > t + 0.0084)
    if (lastKeys !== keys) {
      lastKeys = keys
      q('keyCount').textContent = keys.length ? String(keys.length) : 'Static'
      mark.replaceChildren(
        ...keys.map((k) => {
          const tick = document.createElement('i')
          tick.style.left = 100 * k.t + '%'
          return tick
        }),
      )
    }
    mode.value = s.gazeEase
  }
  function edited() {
    paint()
    invalidate()
  }
  function setOffset(x, y) {
    if (s.gazeKeys.length) s.gazeKeys = withKey(s.gazeKeys, clock(), length(), x, y)
    else Object.assign(s, { lookX: x, lookY: y })
    edited()
  }
  function position(e) {
    const box = pad.getBoundingClientRect()
    setOffset(
      Math.round(28 * clamp((2 * (e.clientX - box.left)) / box.width - 1)),
      Math.round(21 * clamp(1 - (2 * (e.clientY - box.top)) / box.height)),
    )
  }
  function start() {
    if (s.gazeKeys.length) pause()
    save()
  }
  pad.onpointerdown = (e) => {
    if (e.button !== 0 || drag !== null) return
    drag = e.pointerId
    pad.setPointerCapture(drag)
    start()
    position(e)
  }
  pad.onpointermove = (e) => {
    if (drag === e.pointerId) position(e)
  }
  pad.onlostpointercapture = () => {
    drag = null
  }
  pad.onkeydown = (e) => {
    const actions = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowDown: [0, -1],
      ArrowUp: [0, 1],
      Home: [0, 0],
    }
    const step = actions[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    start()
    const [x, y] = lookAtTime(s, clock(), length())
    const delta = e.shiftKey ? 5 : 1
    if (e.key === 'Home') setOffset(0, 0)
    else
      setOffset(
        Math.round(28 * clamp((x + step[0] * delta) / 28)),
        Math.round(21 * clamp((y + step[1] * delta) / 21)),
      )
  }
  bar.oninput = () => {
    pause()
    seek(+bar.value)
    paint()
  }
  function jump(direction) {
    const t = clock(),
      d = length()
    const next = (direction > 0 ? s.gazeKeys : [...s.gazeKeys].reverse()).find(
      (k) => direction * (k.t * d - t) > 0.0084,
    )
    if (next) {
      pause()
      seek(next.t * d)
      paint()
    }
  }
  q('prevLook').onclick = () => jump(-1)
  q('nextLook').onclick = () => jump(1)
  q('keyLook').onclick = () => {
    pause()
    save()
    const keys = s.gazeKeys,
      d = length(),
      t = clock()
    const hit = keyAt(keys, t, d)
    if (hit < 0) s.gazeKeys = withKey(keys, t, d, ...lookAtTime(s, t, d))
    else {
      if (keys.length === 1) Object.assign(s, { lookX: keys[0].x, lookY: keys[0].y })
      s.gazeKeys = keys.filter((_, i) => i !== hit)
    }
    edited()
  }
  q('centerLook').onclick = () => {
    start()
    setOffset(0, 0)
  }
  q('clearLook').onclick = () => {
    save()
    Object.assign(s, lookDefaults)
    edited()
  }
  mode.onchange = () => {
    save()
    s.gazeEase = mode.value
    edited()
  }
  root.ontoggle = paint
  paint()
  return paint
}
