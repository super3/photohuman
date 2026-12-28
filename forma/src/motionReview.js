import { evaluate, duration } from './motion.js'
import { btn, ico, progress } from './ui.js'
import { layerOutput } from './render.js'
import { reviewPlan, reviewFrame } from './reviewPlan.js'

const timestamp = (t) =>
  String(Math.floor(t / 60)).padStart(2, '0') + ':' + (t % 60).toFixed(3).padStart(6, '0')

export function reviewMotion({ engine, demo, time, modal, finish }) {
  const source = engine.renderer.domElement
  const fps = demo && engine.s.room === 'Window' ? 30 : 24
  const seconds = duration(engine.s, demo)
  // The stage keeps its CSS dimensions when the playback canvas is resized.
  const scale = Math.min(2, window.devicePixelRatio || 1)
  const width = Math.max(1, Math.round(source.clientWidth * scale))
  const height = Math.max(1, Math.round(source.clientHeight * scale))
  const compact = window.matchMedia('(max-width: 740px)').matches
  const bytes = (compact ? 54 : 112) * 1024 * 1024
  const wasLive = engine.live
  const planAt = (start, span) => reviewPlan({ seconds, fps, start, span, width, height, bytes })
  let plan = planAt(time - 1, 2)
  // The modal keeps the actor, pose track, view and lights fixed.
  // Keep one bounded range, indexed by absolute source frame. A new
  // range can reuse exact overlaps, including completed work on cancel.
  const frames = new Map()
  const signature = () => [plan.w, plan.h, plan.fps, get('Quality').value].join('/')
  let format
  function contains(k) {
    return k >= plan.first && k < plan.first + plan.count
  }
  function overlap() {
    if (format !== signature()) return 0
    let n = 0
    for (const k of frames.keys()) if (contains(k)) n++
    return n
  }
  let cache = [],
    current = -1,
    raf,
    running = false,
    anchor,
    epoch,
    jump
  let phase = 'setup'
  modal.oncancel = null
  modal.innerHTML = `<section class="motion-review">
    <div class="heading"><h2>Motion review</h2><span id="reviewTag"></span>${btn('reviewClose', 'X', 'Close motion review')}</div>
    <div class="review-viewport"><canvas id="reviewImage" aria-label="Rendered animation"></canvas></div>
    <div id="reviewSetup">
      <div class="review-options">
        <label for="reviewStart">Start <output id="reviewTime"></output></label>
        <label>Length <select id="reviewLength" aria-label="Loop length"><option value="1">1 s</option><option value="2" selected>2 s</option><option value="4">4 s</option></select></label>
        <label>Detail <select id="reviewQuality"><option value="live">Playback</option><option value="full">Full</option></select></label>
      </div>
      <input id="reviewStart" type="range" min="0" step="1" aria-label="First frame">
      <div class="review-bottom"><p id="reviewInfo"></p><button class="primary" id="reviewBuild">${ico('Film', 16)}Prepare loop</button></div>
    </div>
    <div id="reviewLoading" hidden>
      <progress id="reviewProgress" aria-label="Rendering progress"></progress>
      <div class="review-bottom"><p id="reviewStatus" role="status"></p><button class="secondary" id="reviewCancel">Cancel</button></div>
    </div>
    <div id="reviewPlayer" hidden>
      <div class="review-controls">
        ${btn('reviewPrev', 'StepBack', 'Previous frame')}${btn('reviewPlay', 'Play', 'Play loop')}${btn('reviewNext', 'StepForward', 'Next frame')}
        <input id="reviewScrub" type="range" min="0" step="1" aria-label="Review frame">
        <span id="reviewCount"></span>
        <select id="reviewSpeed" aria-label="Review speed"><option value=".25">¼×</option><option value=".5">½×</option><option selected value="1">1×</option></select>
      </div>
      <div class="review-bottom"><button class="secondary" id="reviewAgain">New loop</button><time id="reviewStamp"></time><button class="primary" id="reviewEdit">Edit this pose</button></div>
    </div>
  </section>`
  const get = (k) => modal.querySelector('#review' + k)
  const canvas = get('Image')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  function screen(next) {
    phase = next
    for (const k of ['Setup', 'Loading', 'Player']) get(k).hidden = k !== next
    get('Tag').textContent = (next === 'Player' ? 'Cached · ' : '') + plan.fps + ' fps target'
  }
  function display(index) {
    if (index === current) return
    current = index
    ctx.putImageData(cache[index], 0, 0)
    get('Scrub').value = index
    if (plan.count > 1) progress(get('Scrub'))
    get('Count').textContent = index + 1 + ' / ' + plan.count
    get('Stamp').textContent = timestamp((plan.first + index) / fps)
    get('Scrub').setAttribute('aria-valuetext', get('Stamp').textContent)
  }
  function play(next) {
    cancelAnimationFrame(raf)
    running = next
    const button = get('Play')
    button.innerHTML = ico(next ? 'Pause' : 'Play', 17)
    button.title = next ? 'Pause loop' : 'Play loop'
    button.setAttribute('aria-label', button.title)
    if (!next) return
    anchor = current
    epoch = performance.now()
    function advance(now) {
      if (!running || !modal.open) return
      display(reviewFrame(plan, now - epoch, anchor, +get('Speed').value))
      raf = requestAnimationFrame(advance)
    }
    raf = requestAnimationFrame(advance)
  }
  function updatePlan(start) {
    plan = planAt(start, +get('Length').value)
    const input = get('Start')
    input.max = plan.total - plan.count
    input.value = plan.first
    input.disabled = plan.count === plan.total
    if (!input.disabled) progress(input)
    else input.style.setProperty('--value', '0%')
    get('Time').value = timestamp(plan.first / fps)
    input.setAttribute('aria-valuetext', get('Time').value)
    const shared = overlap()
    get('Info').textContent =
      plan.count +
      ' frames · ' +
      plan.w +
      ' × ' +
      plan.h +
      ' · ' +
      (shared
        ? shared + ' already rendered.'
        : get('Quality').value === 'full'
          ? 'Full detail takes longer.'
          : 'Rendered locally.')
  }
  function draw(index) {
    const t = (plan.first + index) / fps
    engine.render(...evaluate(engine.s, t, demo))
    // Include the same optional layer titles as the exported frame.
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(output(t), 0, 0)
  }
  let output
  function configure(previewing = false) {
    engine.live = previewing || get('Quality').value === 'live'
    engine.resize(plan.w, plan.h, 1)
    canvas.width = plan.w
    canvas.height = plan.h
    output = layerOutput(engine, demo)
  }
  function setup() {
    play(false)
    cache = []
    current = -1
    screen('Setup')
    get('Build').focus({ preventScroll: true })
    updatePlan(plan.first / fps)
    preview()
  }
  function preview() {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      if (phase !== 'Setup' || !modal.open) return
      try {
        const found = format === signature() && frames.get(plan.first)
        if (found) {
          canvas.width = plan.w
          canvas.height = plan.h
          ctx.putImageData(found, 0, 0)
        } else {
          configure(true)
          draw(0)
        }
      } catch {
        get('Info').textContent = 'Could not draw this pose.'
      }
    })
  }
  function build() {
    cancelAnimationFrame(raf)
    screen('Loading')
    get('Progress').max = plan.count
    if (format !== signature()) frames.clear()
    format = signature()
    for (const k of frames.keys()) if (!contains(k)) frames.delete(k)
    const pending = []
    for (let i = 0; i < plan.count; i++) if (!frames.has(plan.first + i)) pending.push(i)
    const kept = frames.size
    let completed = 0
    get('Progress').value = kept
    get('Status').textContent = 'Preparing frames…'
    get('Cancel').focus()
    const start = performance.now()
    function capture() {
      if (!modal.open || phase !== 'Loading') return
      try {
        if (!completed) configure()
        if (completed < pending.length) {
          const i = pending[completed]
          draw(i)
          if (engine.gl.isContextLost()) throw new Error('WebGL context lost')
          frames.set(plan.first + i, ctx.getImageData(0, 0, plan.w, plan.h))
          completed++
          get('Progress').value = frames.size
          const remaining = Math.round(
            ((performance.now() - start) / 1000) * (pending.length / completed - 1),
          )
          get('Status').textContent =
            'Rendering ' +
            completed +
            ' / ' +
            pending.length +
            (kept ? ' · ' + kept + ' reused' : '') +
            (completed >= 3 ? ' · about ' + remaining + ' s left' : '')
          if (completed < pending.length) {
            raf = requestAnimationFrame(capture)
            return
          }
        }
        cache = Array.from({ length: plan.count }, (_, i) => frames.get(plan.first + i))
        get('Scrub').max = plan.count - 1
        get('Scrub').disabled = plan.count === 1
        screen('Player')
        display(0)
        get('Play').focus()
        play(plan.count > 1)
      } catch (error) {
        setup()
        get('Info').textContent = 'Could not prepare this loop. Try a shorter range.'
        console.warn('Motion review', error)
      }
    }
    raf = requestAnimationFrame(capture)
  }
  function step(delta) {
    play(false)
    display((current + delta + plan.count) % plan.count)
  }
  get('Start').oninput = () => {
    updatePlan(+get('Start').value / fps)
    preview()
  }
  get('Length').onchange = () => {
    updatePlan(plan.first / fps)
    preview()
  }
  get('Quality').onchange = () => {
    updatePlan(plan.first / fps)
    preview()
  }
  get('Build').onclick = build
  get('Again').onclick = get('Cancel').onclick = setup
  get('Close').onclick = () => modal.close()
  get('Play').onclick = () => play(!running)
  get('Prev').onclick = () => step(-1)
  get('Next').onclick = () => step(1)
  get('Speed').onchange = () => {
    if (running) play(true)
  }
  get('Scrub').oninput = () => {
    play(false)
    display(+get('Scrub').value)
  }
  get('Edit').onpointerdown = () => play(false)
  get('Scrub').onpointerdown = () => play(false)
  get('Edit').onclick = () => {
    jump = (plan.first + current) / fps
    modal.close()
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      modal.close()
      return
    }
    if (phase !== 'Player' || e.target.tagName === 'SELECT') return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      step(e.key === 'ArrowLeft' ? -1 : 1)
    } else if (e.key === ' ') {
      e.preventDefault()
      if (!e.repeat) play(!running)
    }
  }
  modal.addEventListener('keydown', onKey)
  modal.addEventListener(
    'close',
    () => {
      cancelAnimationFrame(raf)
      running = false
      frames.clear()
      cache = []
      modal.removeEventListener('keydown', onKey)
      modal.replaceChildren()
      engine.live = wasLive
      finish(jump)
    },
    { once: true },
  )
  modal.showModal()
  setup()
}
