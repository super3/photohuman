import { btn, ico } from './ui'
import { defaults } from './engine'

// A fresh draw from the current head. The original image is displayed by
// its own <img> beside the renderer and never composited over the canvas.
export function comparePortrait(engine, modal) {
  const { s, view, renderer } = engine
  const actor = engine.actors[s.actor]
  if (!actor?.sourceCamera) return
  const source = actor.maps[0].image
  const choices = (name, list) =>
    '<div class="choice" role="group" aria-label="' +
    name +
    '">' +
    list
      .map(([key, label]) => '<button type="button" data-pick="' + key + '">' + label + '</button>')
      .join('') +
    '</div>'
  modal.innerHTML = `<div id="match">
    <div class="heading"><h2>Compare portrait</h2>${btn('close', 'X', 'Close')}</div>
    <div class="matchPair">
      <figure><figcaption>${ico('Image', 15)}Input photo</figcaption><img alt="Source photograph"></figure>
      <figure><figcaption>${ico('Box', 15)}GNM reconstruction</figcaption><img alt="Rendered 3D head"><span role="status">Rendering…</span></figure>
    </div>
    <div class="matchBar">
      ${choices('Preview lighting', [
        ['Photo', 'Photo light'],
        ['Studio', 'Studio'],
        ['current', 'Current'],
      ])}
      ${choices('Camera position', [
        ['left', 'Left'],
        ['front', 'Photo view'],
        ['right', 'Right'],
      ])}
    </div>
    <p>Uses the expression from the photo. Preview changes stay in this window.</p>
  </div>`
  const root = modal.firstElementChild
  const [input, result] = root.querySelectorAll('img')
  input.src = source.src
  const status = root.querySelector('[role=status]')
  const ratio = source.width / source.height
  root.style.setProperty('--match-aspect', ratio)
  let light = 'Photo',
    angle = 'front'
  let revision = 0
  const cache = new Map()
  function show() {
    const id = ++revision
    const key = light + angle
    for (const b of root.querySelectorAll('[data-pick]'))
      b.setAttribute('aria-pressed', String([light, angle].includes(b.dataset.pick)))
    status.hidden = cache.has(key)
    if (cache.has(key)) {
      result.src = cache.get(key)
      return
    }
    status.textContent = 'Rendering…'
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!modal.open || root !== modal.firstElementChild || id !== revision) return
        const saved = { ...s },
          savedView = { ...view },
          live = engine.live
        const canvas = renderer.domElement
        const width = canvas.width,
          height = canvas.height,
          aspect = engine.camera.aspect
        try {
          const scale = Math.min(1, 1440 / Math.max(source.width, source.height))
          engine.live = false
          engine.resize(source.width * scale, source.height * scale, 1)
          if (light === 'Studio') {
            for (const k of ['light', 'key', 'fill', 'rim', 'azimuth', 'elevation', 'exposure'])
              s[k] = defaults[k]
          } else if (light === 'Photo') Object.assign(s, actor.photoLight)
          Object.assign(s, {
            motion: 'Still',
            source: 100,
            mode: 0,
            contact: false,
            pan: 0,
            tilt: 0,
            roll: 0,
            loft: light === 'current' && saved.loft,
          })
          Object.assign(view, {
            distance: 0,
            yaw: angle === 'left' ? -38 : 38,
            pitch: 2,
            dx: 0,
            dy: 0,
            zoom: 1.18,
          })
          engine.render({}, {}, 7, angle === 'front' ? actor.sourceCamera : null)
          if (engine.gl.isContextLost()) throw Error('WebGL context lost')
          result.src = canvas.toDataURL('image/jpeg', 0.98)
          cache.set(key, result.src)
          status.hidden = true
        } catch (err) {
          console.warn(err)
          status.textContent = 'Preview unavailable'
        } finally {
          Object.assign(s, saved)
          Object.assign(view, savedView)
          engine.live = live
          engine.resize(width, height, 1)
          engine.camera.aspect = aspect
          engine.camera.updateProjectionMatrix()
        }
      }),
    )
  }
  root.onclick = (e) => {
    const value = e.target.closest('[data-pick]')?.dataset.pick
    if (!value) return
    if (['left', 'front', 'right'].includes(value)) angle = value
    else light = value
    show()
  }
  modal.addEventListener(
    'close',
    () => {
      revision++
      root.remove()
    },
    { once: true },
  )
  modal.showModal()
  show()
}
