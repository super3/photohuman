import './style.css'
import { reviewMotion } from './motionReview.js'
import { interactionPreview } from './gesture.js'
import { mountLook } from './lookEditor.js'
import { comparePortrait } from './compare.js'
import { studySetup, takeSetup } from './studies'
import { fittedOrbit } from './preview'
import { photoExpression, leavePhoto, performsFace } from './motion'
import { Engine, defaults, presets } from './engine'
import { evaluate, layers, cues, duration } from './motion'
import {
  skeleton,
  panel,
  menus,
  playState,
  progress,
  modelStyle,
  $,
  $$,
  ico,
  btn,
  names,
} from './ui'
import { photoDialog, loadSample, loadReviewPortrait, reviewHeads } from './photo'
import { driveDialog } from './capture'
import { showRender } from './render'

$('#app').innerHTML = skeleton()
const stage = $('#stage'),
  modal = $('#modal')
let engine
try {
  engine = new Engine(stage)
} catch (err) {
  $('#loader').innerHTML =
    '<strong>WebGL 2 is unavailable</strong><span>Enable hardware acceleration or try another modern browser.</span>'
  throw err
}
const s = engine.s,
  view = engine.view,
  home = { ...view },
  canvas = engine.renderer.domElement
const photoView = { yaw: 16, pitch: 2, zoom: 0.96, dy: 1 }
if (engine.canSmooth) {
  engine.setSmoothEdges(new URLSearchParams(location.search).get('quality') !== 'fast')
  $('#modes').dataset.smooth = String(engine.smoothEdges)
}
s.actor = 'theo'
Object.assign(view, photoView)
let tab = 0,
  playing = true,
  loop = true,
  time = 0,
  last = 0,
  starting = true,
  dirty = true,
  demo = false,
  previous,
  opening = true,
  ready = false,
  busy = false
let fence
let back = [],
  forward = [],
  before,
  noticeTimer,
  previousLayer = -1
const length = () => duration(s, demo)
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const invalidate = () => {
  dirty = true
}
function notify(message) {
  $('#notice').textContent = message
  $('#notice').classList.add('show')
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => $('#notice').classList.remove('show'), 2400)
}
let budget = 0
function previewLimit(live) {
  return engine.usePreview && live ? (playing ? 269000 : 420000) : 0
}
const manipulating =
  engine.usePreview &&
  interactionPreview(canvas, () => {
    if (!playing && budget) invalidate()
  })
function size() {
  resizeStage(playing || (manipulating && manipulating()))
  invalidate()
}
function resizeStage(live) {
  if (busy) return
  const w = stage.clientWidth,
    h = stage.clientHeight
  budget = previewLimit(live)
  const ratio = budget ? Math.min(1, Math.sqrt(budget / (w * h))) : undefined
  engine.resize(w, h, ratio)
  if (!meter.hidden) {
    resetMeter()
    updateMeter(playing ? 'Measuring…' : budget ? 'Preview' : 'Paused')
  }
}
new ResizeObserver(size).observe(stage)
function history() {
  $('#undo').disabled = !back.length || demo
  $('#redo').disabled = !forward.length || demo
}
function save(prior = { ...s }) {
  back.push(prior)
  if (back.length > 60) back.shift()
  forward = []
  history()
}
let syncLook = null
function inspect(scroll = false) {
  const end = length()
  time = Math.min(time, end)
  $('#seek').max = end
  syncTransport()
  $('.transport .end').textContent = '00:' + String(Math.round(end)).padStart(2, '0')
  const open = $$('details[open]').map((e) => e.id)
  const node = $('#panel'),
    pos = node.scrollTop
  node.innerHTML = panel(s, tab, demo, engine.actors[s.actor])
  if (!scroll) for (const id of open) if ($('#' + id)) $('#' + id).open = true
  syncLook = mountLook($('#eyeDirection'), s, {
    clock: () => time,
    length,
    pause: () => setPlay(false),
    seek,
    save,
    invalidate,
  })
  node.scrollTop = scroll ? 0 : pos
  if ($('textarea')) $('textarea').value = s.line
  $$('#panel input[type=range]').forEach(progress)
  previousLayer = -1
}
function refresh(scroll = false) {
  inspect(scroll)
  menus(s, playing, loop)
  history()
  invalidate()
}
function update(patch) {
  if (!demo) save()
  Object.assign(s, patch)
  refresh()
}
function stepHistory(undo) {
  if (demo) return
  const [source, target] = undo ? [back, forward] : [forward, back]
  if (!source.length) return
  target.push({ ...s })
  Object.assign(s, source.pop())
  refresh()
}
function setPlay(next) {
  playing = next
  starting = next
  if (playing && time >= length()) time = 0
  last = performance.now()
  if (!meter.hidden) {
    resetMeter()
    updateMeter(playing ? 'Measuring…' : 'Paused')
  }
  playState(playing, loop)
  invalidate()
}
function seek(t) {
  time = clamp(t, 0, length())
  syncTransport()
  invalidate()
}
function draw(edit = false) {
  const params = evaluate(s, time, demo)
  engine.live = playing || edit
  if (previewLimit(engine.live) !== budget) resizeStage(engine.live)
  engine.render(...params)
  const layer = params[2]
  if (demo && layer !== previousLayer) {
    const source = engine.actors[s.actor].maps[0].image
    const label = $('#layerTitle')
    label.innerHTML = `<span class="layerCaption"><small>0${layer + 1} / 08</small>${layers[layer]}</span>`
    if (engine.actors[s.actor].fibers) {
      const img = new Image()
      img.src = source.src
      img.alt = 'Source portrait'
      label.prepend(img)
    }
    label.hidden = !s.labels
    $$('[data-layer]').forEach((e, i) => e.setAttribute('aria-pressed', i === layer))
    previousLayer = layer
  }
  syncTransport()
}
function syncTransport() {
  syncLook?.()
  $('#clock').textContent = '00:' + String(Math.floor(time)).padStart(2, '0')
  $('#seek').value = time
  progress($('#seek'))
}
// Count completions of the playback GL fences, excluding tab inactivity,
// still renders and encoder work. Keep the counter out of canvas exports.
const meter = $('#frameMeter')
let since = null,
  frames = 0
function resetMeter() {
  since = null
  frames = 0
}
function updateMeter(rate) {
  const device = engine.software ? 'Software · ' : engine.reviewPreview ? 'Review · ' : ''
  meter.textContent = device + canvas.width + ' × ' + canvas.height + ' · ' + rate
}
function toggleMeter() {
  meter.hidden = !meter.hidden
  resetMeter()
  updateMeter(playing ? 'Measuring…' : 'Paused')
  menus(s, playing, loop)
}
function recordFrame(now) {
  if (since === null) {
    since = now
    return
  }
  frames++
  if (now - since < 1200) return
  const rate = (frames * 1000) / (now - since)
  updateMeter(rate.toFixed(1) + ' fps')
  since = now
  frames = 0
}
function tick(now) {
  requestAnimationFrame(tick)
  if (!ready || busy || modal.open || document.hidden) {
    resetMeter()
    last = now
    return
  }
  if (fence) {
    if (engine.gl.clientWaitSync(fence, 0, 0) === engine.gl.TIMEOUT_EXPIRED) return
    if (playing && !meter.hidden) recordFrame(now)
    engine.gl.deleteSync(fence)
    fence = null
  }
  if (opening && !dirty) {
    // Keep the loader above the canvas through the first real draw.
    // Its completion starts the clock. Let the opening pose paint
    // before scheduling another, even after a long shader compile.
    opening = false
    $('#loader').hidden = true
    document.body.dataset.ready = 'true'
    last = now
    return
  }
  if (playing) {
    // Submit the requested pose first. A cold shader can block the GL
    // thread for several seconds. Keep that pause out of the animation
    // clock while the meter continues to measure actual fence intervals.
    const elapsed = starting ? 0 : Math.max(0, now - last)
    starting = false
    time += (Math.min(elapsed, 400) * s.speed) / 1000
    if (time >= length()) {
      if (loop) time %= length()
      else {
        time = length()
        setPlay(false)
      }
    }
    dirty = true
  }
  last = now
  if (dirty) {
    // Hold at most one frame in flight. A slow software draw can span
    // many pointer moves. Always consume the latest state when it finishes.
    draw(manipulating && manipulating())
    dirty = false
    if (engine.live) {
      fence = engine.gl.fenceSync(engine.gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      engine.gl.flush()
    }
  }
}
async function prepare(name) {
  if (engine.actors[name]) return true
  ready = false
  $('#loader').hidden = false
  try {
    if (name === 'sample' || name === 'theo') await loadSample(engine, name)
    else await engine.prepare(name)
    ready = true
    $('#loader').hidden = !opening
    return true
  } catch (e) {
    console.error(e)
    $('#loader').innerHTML =
      '<span>Could not load the character.</span><button class="secondary" id="retry">Reload</button>'
    return false
  }
}
function playStudy(layers, take = false, brows = false) {
  const setup = take ? takeSetup() : studySetup(layers)
  if (layers) {
    const restore = { ...s }
    toggleDemo()
    previous.settings = restore
  } else {
    save()
    time = 0
  }
  if (take) loop = false
  if (brows) {
    Object.assign(setup.settings, { motion: 'Brow study', intensity: 0 })
    loop = true
  }
  Object.assign(s, setup.settings)
  Object.assign(view, setup.view)
  setPlay(true)
  refresh()
}
function toggleDemo() {
  demo = !demo
  if (demo) {
    previous = { time, loop, playing, mode: s.mode, view: { ...view }, speed: s.speed }
    if (s.expression === 'Photo') {
      previous.settings = { ...s }
      Object.assign(s, leavePhoto(s))
    }
    s.mode = 0
    s.speed = 1
    Object.assign(view, home, { yaw: 0, zoom: 0.974 })
    time = 0
    loop = false
    setPlay(true)
  } else {
    if (previous.settings) Object.assign(s, previous.settings, { labels: s.labels })
    time = previous.time
    loop = previous.loop
    s.mode = previous.mode
    s.speed = previous.speed
    Object.assign(view, previous.view)
    setPlay(previous.playing)
  }
  $('#layerTitle').hidden = !demo || !s.labels
  $('#mode').hidden = demo
  $('#actor').hidden = demo
  $('#demo').classList.toggle('active', demo)
  $('#demo').innerHTML =
    ico(demo ? 'X' : 'Layers', 17) + '<span>' + (demo ? 'Exit demo' : 'Layer demo') + '</span>'
  refresh(true)
}
function lightSettings(name, actor = s.actor) {
  if (name === 'Photo') return engine.actors[actor]?.photoLight || lightSettings('Studio')
  const [, , , , , azimuth, elevation, key, fill, rim] = presets[name]
  return { light: name, azimuth, elevation, key, fill, rim }
}
function reset(group) {
  const d = { ...defaults, ...modelStyle[s.actor], ...lightSettings(s.light) }
  const keys = {
    background: 'loft room environmentYaw blur',
    channels: 'channels',
    shape: 'width chin nose mouth cheek',
    expression: 'expression intensity source',
    performance: 'motion blink contact line capture driveStrength',
    pose: 'pan tilt roll',
    face: 'jaw brows squint',
    skin: 'detail tone',
    eyes: 'iris',
    hair: 'hair hairOn gray beard style crown hairline',
    shirt: 'shirt shoulderWidth',
    direction: 'azimuth elevation',
    lights: 'key fill rim',
  }
  update(
    group === 'light'
      ? { ...lightSettings('Studio'), exposure: 100 }
      : Object.fromEntries(keys[group].split(' ').map((k) => [k, d[k]])),
  )
}
function closeMenus() {
  $$('.menu').forEach((x) => (x.hidden = true))
  $$('[data-menu]').forEach((x) => x.setAttribute('aria-expanded', 'false'))
}
function expand() {
  const full = document.body.classList.toggle('expanded')
  $('#full').innerHTML = ico(full ? 'Minimize' : 'Maximize', 17)
  $('#full').title = full ? 'Exit expanded view (Esc)' : 'Expand viewport (F)'
  $('#full').setAttribute('aria-label', $('#full').title)
}
function zoom(factor) {
  view.zoom = clamp(view.zoom * factor, 0.72, 2.25)
  invalidate()
}
function center() {
  Object.assign(
    view,
    s.actor === 'photo' && view.distance
      ? fittedOrbit(engine.actors.photo.sourceCamera).view
      : home,
  )
  invalidate()
}
function help() {
  modal.innerHTML = `<div class="heading"><h2>Viewport controls</h2>${btn('close', 'X', 'Close')}</div>
    <p id="result">Powered by Google GNM Head v4 · OpenXR</p><div class="shortcuts">${[
      ['Orbit', 'Drag'],
      ['Pan', 'Shift + drag'],
      ['Zoom', 'Scroll or pinch'],
      ['Reset camera', 'R'],
      ['Play or pause', 'Space'],
      ['Expand viewport', 'F'],
      ['Preview frame rate', 'P'],
      ['Review motion', 'M'],
      ['Exit view or demo', 'Esc'],
    ]
      .map(([label, k]) => `<div>${label}<kbd>${k}</kbd></div>`)
      .join('')}</div>`
  modal.showModal()
}
function changeTab(i) {
  if (demo) toggleDemo()
  tab = i
  refresh(true)
}
function openPhotoView() {
  const { view: orbit, roll } = fittedOrbit(engine.actors.photo.sourceCamera)
  Object.assign(s, lightSettings('Photo'), photoExpression, { roll })
  Object.assign(view, orbit)
}
function openPortrait() {
  if (demo) toggleDemo()
  photoDialog({
    modal,
    engine,
    notify,
    onChange: (actor) => {
      back = []
      forward = []
      before = null
      Object.assign(s, defaults, { actor }, modelStyle[actor])
      if (actor === 'photo') openPhotoView()
      else Object.assign(view, home, photoView)
      time = 0
      loop = true
      setPlay(true)
      size()
      changeTab(0)
    },
  })
}
function openReview() {
  busy = true
  reviewMotion({
    engine,
    modal,
    time,
    demo,
    finish(jump) {
      busy = false
      if (jump !== undefined) {
        setPlay(false)
        seek(jump)
      }
      size()
      last = performance.now()
    },
  })
}
function renderDialog() {
  draw()
  showRender({
    engine,
    modal,
    time,
    demo,
    notify,
    lock: (value) => {
      busy = value
      if (!busy) {
        size()
        last = performance.now()
      }
    },
  })
}
document.addEventListener('click', async (ev) => {
  const button = ev.target.closest('button')
  const menu = button?.dataset.menu
  const wasHidden = menu && $('#' + menu).hidden
  closeMenus()
  if (!button || busy) return
  if (button.id === 'retry') {
    location.reload()
    return
  }
  if (button.id === 'close') {
    modal.close()
    return
  }
  if (!ready || opening) return
  if (menu && wasHidden) {
    $('#' + menu).hidden = false
    button.setAttribute('aria-expanded', 'true')
    return
  }
  const {
    actor,
    mode,
    rate,
    tab,
    expression,
    light,
    reset: group,
    color,
    value,
    layer,
  } = button.dataset
  if (actor && actor !== s.actor) {
    if (await prepare(actor)) {
      const light = s.light === 'Photo' ? lightSettings('Photo', actor) : {}
      update({ actor, ...leavePhoto(s), ...modelStyle[actor], ...light })
    }
  }
  if (mode) update({ mode: +mode })
  if (rate) {
    s.speed = +rate
    menus(s, playing, loop)
  }
  if (tab) changeTab(+tab)
  if (expression) update({ ...leavePhoto(s), expression })
  if (light) update(lightSettings(light))
  if (group) reset(group)
  if (color) update({ [color]: value })
  if (layer) {
    setPlay(false)
    seek(cues[+layer] + [0.45, 0.76, 0.74, 0.61, 0.44, 1, 0.63, 1.82][+layer])
  }
  const actions = {
    undo: () => stepHistory(true),
    redo: () => stepHistory(false),
    full: expand,
    showFPS: toggleMeter,
    smoothEdges: () => {
      engine.setSmoothEdges(!engine.smoothEdges)
      $('#modes').dataset.smooth = String(engine.smoothEdges)
      menus(s, playing, loop)
      notify(engine.smoothEdges ? 'Smoother edges during playback' : 'Faster preview during playback')
      resetMeter()
      invalidate()
    },
    center,
    play: () => setPlay(!playing),
    loop: () => {
      loop = !loop
      playState(playing, loop)
    },
    zoomIn: () => zoom(1.15),
    zoomOut: () => zoom(1 / 1.15),
    help,
    deskStudy: () => playStudy(false),
    studioTake: () => playStudy(false, true),
    browStudy: () => playStudy(false, false, true),
    windowStudy: () => playStudy(true),
    demo: toggleDemo,
    exitDemo: toggleDemo,
    return: toggleDemo,
    reviewMotion: openReview,
    render: renderDialog,
    photo: openPortrait,
    photoExpression: () => {
      const restart = performsFace(s.motion)
      if (restart) time = 0
      update({
        ...photoExpression,
        ...(restart ? { motion: defaults.motion, intensity: defaults.intensity } : {}),
      })
    },
    comparePhoto: () => comparePortrait(engine, modal),
    newPortrait: openPortrait,
    drive: () =>
      driveDialog(modal, (capture) => {
        time = 0
        update({
          ...leavePhoto(s),
          capture,
          motion: 'Face video',
          driveStrength: 100,
          intensity: 0,
          source: 0,
        })
        setPlay(true)
        notify(
          'Tracking complete · ' + capture.valid + ' of ' + capture.samples.length + ' samples',
        )
      }),
    removeDrive: () => {
      time = 0
      update({
        capture: null,
        motion: defaults.motion,
        intensity: defaults.intensity,
        driveStrength: 100,
      })
    },
  }
  actions[button.id]?.()
})
modal.addEventListener('click', (e) => {
  if (e.target === modal && !busy) {
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      modal.close()
  }
})
modal.addEventListener('close', () => {
  last = performance.now()
  invalidate()
})
document.addEventListener('input', (e) => {
  const r = e.target,
    k = r.dataset.setting
  if (r.id === 'seek') {
    seek(+r.value)
    progress(r)
    return
  }
  if (r.id === 'filterChannels') {
    const q = r.value.toLowerCase().trim().replaceAll('_', ' ')
    $$('.native .slider').forEach((x) => (x.hidden = !x.textContent.toLowerCase().includes(q)))
    return
  }
  if (!k) return
  if (!before) before = { ...s }
  if (r.type === 'range') {
    if (r.dataset.channel) s.channels = { ...s.channels, [r.dataset.channel]: +r.value }
    else s[k] = +r.value
    progress(r)
    r.nextElementSibling.textContent = r.value + r.nextElementSibling.dataset.unit
  } else s[k] = r.type === 'checkbox' ? r.checked : r.value
  if (k === 'motion' && performsFace(s.motion)) Object.assign(s, leavePhoto(s))
  if (k === 'line') {
    time = 0
    setPlay(true)
  }
  invalidate()
})
document.addEventListener('change', (e) => {
  if (e.target.id === 'labels') {
    s.labels = e.target.checked
    $('#layerTitle').hidden = !s.labels
    invalidate()
    return
  }
  const k = e.target.dataset.setting
  if (!k) return
  if (before) {
    save(before)
    before = null
  }
  if (k === 'style') {
    s.hairOn = true
    inspect()
  }
  if (k === 'motion') {
    time = 0
    setPlay(s.motion !== 'Still')
    inspect()
  }
  if (e.target.type === 'color' || k === 'loft') inspect()
})
let scrub = false
$('#seek').onpointerdown = (e) => {
  scrub = playing
  setPlay(false)
  e.target.setPointerCapture(e.pointerId)
}
$('#seek').onlostpointercapture = () => {
  if (scrub && time < length()) setPlay(true)
  scrub = false
}
document.addEventListener('keydown', (e) => {
  if (modal.open || busy || !ready || opening) return
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.key !== 'Escape') return
  if (e.key === 'Escape') {
    if ($('.menu:not([hidden])')) closeMenus()
    else if (document.body.classList.contains('expanded')) expand()
    else if (demo) toggleDemo()
    return
  }
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === 'z') {
      e.preventDefault()
      stepHistory(!e.shiftKey)
    }
    return
  }
  const fn = {
    ' ': () => setPlay(!playing),
    f: expand,
    p: toggleMeter,
    m: openReview,
    r: center,
    '+': () => zoom(1.1),
    '=': () => zoom(1.1),
    '-': () => zoom(1 / 1.1),
    '?': help,
  }[e.key.toLowerCase()]
  if (fn) {
    e.preventDefault()
    fn()
  }
})
const pointers = new Map()
function distance() {
  const [a, b] = [...pointers.values()]
  return Math.hypot(a.x - b.x, a.y - b.y)
}
canvas.oncontextmenu = (e) => e.preventDefault()
canvas.onpointerdown = (e) => {
  closeMenus()
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  canvas.classList.add('drag')
}
canvas.onpointermove = (e) => {
  const o = pointers.get(e.pointerId)
  if (!o) return
  const dx = e.clientX - o.x,
    dy = e.clientY - o.y
  const pinch = pointers.size === 2 ? distance() : 0
  o.x = e.clientX
  o.y = e.clientY
  if (pinch) {
    zoom(distance() / pinch)
    return
  }
  if (e.shiftKey || e.buttons === 2 || e.buttons === 4) {
    view.dx = clamp(view.dx - (dx * 0.43) / view.zoom, -100, 100)
    view.dy = clamp(view.dy + (dy * 0.43) / view.zoom, -100, 100)
  } else {
    view.yaw -= dx * 0.32
    view.pitch = clamp(view.pitch + dy * 0.27, -27, 43)
  }
  invalidate()
}
canvas.onlostpointercapture = (e) => {
  pointers.delete(e.pointerId)
  if (!pointers.size) canvas.classList.remove('drag')
}
canvas.onwheel = (e) => {
  e.preventDefault()
  zoom(Math.exp(-0.0012 * e.deltaY))
}

refresh()
requestAnimationFrame(tick)
// The layer study begins with the wire grid. A software driver can
// spend seconds compiling the shaded passes at each material change.
// Prime them behind the loading screen and discard the small draw
// before revealing the editor. Do not advance the animation clock.
async function prepareReveal() {
  const label = $('#loader span')
  const title = label.textContent
  label.textContent = 'Preparing materials…'
  await new Promise(requestAnimationFrame)
  const live = engine.live
  try {
    engine.live = true
    engine.resize(160, 90, 1)
    engine.render(...evaluate(s, 8, true))
    engine.gl.flush()
  } finally {
    engine.live = live
    resizeStage(playing)
    label.textContent = title
  }
}
async function start() {
  const query = new URLSearchParams(location.search)
  const study = query.get('study'),
    head = query.get('portrait')
  const isStudy = ['desk', 'window', 'take', 'brows'].includes(study)
  if (!window.FORMA_ASSETS && (isStudy || Object.hasOwn(reviewHeads, head))) {
    ready = false
    $('#loader').hidden = false
    try {
      const customBrow = study === 'brows' && Object.hasOwn(reviewHeads, head)
      await loadReviewPortrait(engine, isStudy && !customBrow ? 'demo' : head)
      Object.assign(s, { actor: 'photo' }, modelStyle.photo)
      if (isStudy) {
        playStudy(study === 'window', study === 'take', study === 'brows')
        if (study === 'window' && engine.usePreview) await prepareReveal()
      } else {
        openPhotoView()
        tab = 2
      }
    } catch (error) {
      console.warn(error)
      notify('Demo portrait unavailable · Showing Theo')
    }
  }
  if (s.actor === 'theo') {
    if (!(await prepare('theo'))) return
    Object.assign(s, modelStyle.theo)
  }
  $('#loader span').textContent = 'Rendering first frame…'
  ready = true
  refresh()
  last = performance.now()
}
start()
