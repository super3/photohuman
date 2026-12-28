import { Muxer, ArrayBufferTarget } from 'webm-muxer'
import { evaluate, layers, layerAt, duration } from './motion'
import { $, btn, ico, names } from './ui'
export function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
// Draw the same stage name and source reference on the exported frame.
// Ordinary portrait renders go directly from WebGL to the encoder.
export function layerOutput(engine, demo) {
  const source = engine.renderer.domElement
  if (!demo || !engine.s.labels) return () => source
  const out = document.createElement('canvas')
  const w = (out.width = source.width),
    h = (out.height = source.height)
  const ctx = out.getContext('2d')
  const actor = engine.actors[engine.s.actor]
  const photo = actor.fibers ? actor.maps[0].image : null
  const size = Math.min(h, w * 0.84)
  const x = 0.046 * w,
    y = 0.09 * h
  const d = 0.142 * size
  return (time) => {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(source, 0, 0)
    ctx.save()
    const compact = w / h < 1.1
    let top = y
    if (photo && !compact) {
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(x, y, d, d * 1.23, d * 0.105)
      ctx.clip()
      ctx.drawImage(photo, x, y, d, d * 1.23)
      ctx.lineWidth = 0.004 * size
      ctx.strokeStyle = '#ffffffbe'
      ctx.stroke()
      ctx.restore()
      top += d * 1.23 + 0.048 * size
    }
    const stage = layerAt(time)
    ctx.textBaseline = 'top'
    const fontSize = size * (compact ? 0.037 : 0.052)
    ctx.font = '540 ' + fontSize + 'px InterVariable,sans-serif'
    const labelWidth = Math.max(ctx.measureText(layers[stage]).width, size * 0.112)
    ctx.fillStyle = 'rgba(14,17,19,.79)'
    ctx.beginPath()
    ctx.roundRect(
      x - 0.014 * size,
      top - 0.014 * size,
      labelWidth + 0.028 * size,
      fontSize + 0.063 * size,
      0.014 * size,
    )
    ctx.fill()
    ctx.shadowColor = '#000b'
    ctx.shadowBlur = size * 0.017
    ctx.fillStyle = '#d3ff85'
    ctx.font = 'bold ' + size * 0.021 + 'px InterVariable,sans-serif'
    ctx.fillText('0' + (stage + 1) + '  /  08', x, top)
    ctx.fillStyle = 'white'
    ctx.font = '540 ' + size * (compact ? 0.037 : 0.052) + 'px InterVariable,sans-serif'
    ctx.fillText(layers[stage], x, top + 0.033 * size)
    ctx.restore()
    return out
  }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
async function video(engine, demo, w, h, fps, cancel) {
  const frameCount = Math.ceil(fps * duration(engine.s, demo))
  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: 'V_VP9', width: w, height: h, frameRate: fps },
  })
  let error
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      error = e
    },
  })
  try {
    const output = layerOutput(engine, demo)
    const bitrate = Math.round(6500000 * (Math.max(w, h) / 1280) ** 1.66 * (fps / 24) ** 0.74)
    const config = { codec: 'vp09.00.10.08', width: w, height: h, bitrate, framerate: fps }
    // Prefer a profile level with headroom for a square 1920-pixel viewport.
    // Some browser builds expose only a restricted set of VP9 strings.
    if (fps > 24 || Math.max(w, h) > 1280) {
      const high = { ...config, codec: 'vp09.00.51.08' }
      if ((await VideoEncoder.isConfigSupported(high)).supported) config.codec = high.codec
    }
    encoder.configure(config)
    for (let n = 0; n < frameCount; n++) {
      if (cancel()) return
      if (error) throw error
      while (encoder.encodeQueueSize > 5) {
        if (cancel()) return
        if (error) throw error
        await nextFrame()
      }
      engine.render(...evaluate(engine.s, (n / fps) * engine.s.speed, demo))
      const frame = new VideoFrame(output(n / fps), {
        timestamp: Math.round((n / fps) * 1e6),
      })
      try {
        encoder.encode(frame, { keyFrame: n % (fps * 2) === 0 })
      } finally {
        frame.close()
      }
      $('#result').textContent = 'Rendering frame ' + (n + 1) + ' of ' + frameCount
      await nextFrame()
    }
    await encoder.flush()
    muxer.finalize()
    return new Blob([target.buffer], { type: 'video/webm' })
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
export function showRender({ engine, modal, time, demo, notify, lock }) {
  const possible = 'VideoEncoder' in window && 'VideoFrame' in window
  modal.innerHTML = `<div class="heading"><h2>Render</h2>${btn('close', 'X', 'Close')}</div>
    <canvas id="preview"></canvas>
    <label class="formrow">Format<select id="format"><option value="png">PNG image</option>${possible ? '<option value="webm">WebM animation</option>' : ''}</select></label>
    <label class="formrow">Long edge<select id="resolution"><option>1280</option><option selected>1920</option><option>2560</option><option>3840</option></select></label>
    <label class="formrow" id="rateRow" hidden>Frame rate<select id="filmRate"><option value="24">24 fps</option><option value="30">30 fps</option><option value="60">60 fps</option></select></label>
    <label class="toggle" id="trans">Transparent background<input id="alpha" type="checkbox" role="switch"><span></span></label>
    <p id="result"></p>
    <button class="primary" id="save">${ico('Download', 17)}Render & download</button>`
  const source = engine.renderer.domElement
  const preview = $('#preview')
  preview.width = source.width
  preview.height = source.height
  preview.getContext('2d').drawImage(layerOutput(engine, demo)(time), 0, 0)
  let cancel = false,
    working = false
  const format = $('#format'),
    resolution = $('#resolution'),
    rate = $('#filmRate')
  const previousSizes = { png: '1920', webm: '1280' }
  function describe() {
    $('#result').textContent =
      format.value === 'png'
        ? 'Current frame · ' + names[engine.s.actor]
        : Number(duration(engine.s, demo).toFixed(2)) +
          ' s · ' +
          Math.ceil(duration(engine.s, demo) * Number(rate.value)) +
          ' frames · Silent · 1× speed'
  }
  function options() {
    const still = format.value === 'png'
    const sizes = still ? [1280, 1920, 2560, 3840] : [960, 1280, 1920]
    resolution.replaceChildren(...sizes.map((x) => new Option(String(x), String(x))))
    resolution.value = previousSizes[format.value]
    $('#trans').hidden = !still
    $('#rateRow').hidden = still
    describe()
  }
  resolution.onchange = () => {
    previousSizes[format.value] = resolution.value
  }
  rate.onchange = describe
  format.onchange = options
  options()
  modal.oncancel = (e) => {
    if (working) {
      e.preventDefault()
      cancel = true
    }
  }
  $('#save').onclick = async () => {
    if (working) {
      cancel = true
      return
    }
    cancel = false
    working = true
    lock(true)
    const still = format.value === 'png',
      size = +$('#resolution').value
    const ratio = size / Math.max(source.width, source.height)
    const w = 2 * Math.round((source.width * ratio) / 2),
      h = 2 * Math.round((source.height * ratio) / 2)
    const oldSpeed = engine.s.speed
    $('#save').textContent = still ? 'Rendering…' : 'Cancel render'
    $('dialog #close').disabled = true
    for (const control of modal.querySelectorAll('select,input')) control.disabled = true
    try {
      engine.live = false
      engine.resize(w, h, 1)
      let blob
      if (still) {
        engine.bg.visible = !$('#alpha').checked
        engine.render(...evaluate(engine.s, time, demo))
        blob = await new Promise((ok) => layerOutput(engine, demo)(time).toBlob(ok, 'image/png'))
      } else {
        engine.s.speed = 1
        blob = await video(engine, demo, w, h, Number(rate.value), () => cancel)
      }
      if (!cancel) {
        if (!blob) throw new Error('Unable to encode file')
        download(blob, 'Forma-' + names[engine.s.actor] + '.' + format.value)
        notify('Render downloaded')
        modal.close()
      }
    } catch (error) {
      console.error(error)
      $('#result').textContent = still
        ? 'Render failed. Try a smaller PNG or another browser.'
        : 'Video encoding failed. Try 1280 at 24 fps or another browser.'
    } finally {
      engine.bg.visible = true
      engine.s.speed = oldSpeed
      working = false
      lock(false)
      $('#save').innerHTML = ico('Download', 17) + 'Render & download'
      $('dialog #close').disabled = false
      for (const control of modal.querySelectorAll('select,input')) control.disabled = false
      if (cancel) options()
    }
  }
  modal.showModal()
}
