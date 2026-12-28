import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision'
import { retarget, buildTrack } from './retarget'
import { $, asset, btn, ico } from './ui'

const unreadable = 'Cannot decode this video. Try an MP4 or WebM that plays in this browser.'
function waitFor(video, event, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timeout)
      video.removeEventListener(event, ready)
      video.removeEventListener('error', fail)
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    const ready = () => finish()
    const fail = () => finish(new Error(unreadable))
    const abort = () => finish(signal.reason)
    const timeout = setTimeout(fail, 15000)
    video.addEventListener(event, ready)
    video.addEventListener('error', fail)
    signal.addEventListener('abort', abort)
  })
}
export async function analyze(file, signal, progress) {
  const urls = []
  const local = (blob) => {
    const url = URL.createObjectURL(blob)
    urls.push(url)
    return url
  }
  const resource = async (name) => {
    const url = asset('vision/' + name)
    return url.startsWith('data:')
      ? local(await (await fetch(url)).blob())
      : new URL(url, document.baseURI).href
  }
  let tracker
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    const ready = waitFor(video, 'loadeddata', signal)
    video.src = local(file)
    await ready
    const duration = Math.min(10, video.duration)
    if (!video.videoWidth || !Number.isFinite(duration) || duration < 0.2)
      throw new Error('Choose a video of at least 0.2 seconds.')
    progress('Loading the local face tracker…')
    if (!(await FilesetResolver.isSimdSupported()))
      throw new Error('Face tracking needs a browser with WebAssembly SIMD.')
    const response = await fetch(asset('vision/face.task'), { signal })
    if (!response.ok) throw new Error('Unable to load the local face model.')
    const modelAssetBuffer = new Uint8Array(await response.arrayBuffer())
    const wasmLoaderPath = await resource('vision_wasm_internal.js')
    const wasmBinaryPath = await resource('vision_wasm_internal.wasm')
    signal.throwIfAborted()
    tracker = await FaceLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      {
        baseOptions: { modelAssetBuffer, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      },
    )
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const raw = [],
      n = Math.ceil(20 * duration)
    for (let i = 0; i <= n; i++) {
      signal.throwIfAborted()
      const t = (duration * i) / n
      if (i) {
        const ready = waitFor(video, 'seeked', signal)
        video.currentTime = Math.min(t, video.duration - 0.002)
        await ready
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      raw.push(retarget(tracker.detect(canvas), canvas.width / canvas.height, ctx))
      progress('Tracking face · ' + Math.round((100 * i) / n) + '%')
    }
    return buildTrack(raw, duration)
  } finally {
    video.removeAttribute('src')
    video.load()
    tracker?.close()
    urls.forEach((url) => URL.revokeObjectURL(url))
  }
}
export function driveDialog(modal, onReady) {
  const controller = new AbortController()
  const { signal } = controller
  modal.innerHTML = `<div class="heading"><h2>Drive from video</h2>${btn('close', 'X', 'Close')}</div>
 <p class="driveNote">Choose a clip with one well-lit face. Forma follows the head, eyes and expressions for up to 10 seconds.</p>
 <p class="driveNote">Your video stays in this browser. Only the motion is kept for this session. Audio is ignored.</p>
 <input type="file" id="driveFile" accept="video/*" hidden>
 <p id="result" aria-live="polite"></p>
 <button class="primary" id="pickDrive">${ico('Plus', 17)}Choose video</button>
 <button class="secondary" id="tryDrive">${ico('Film', 17)}Try a sample performance</button>`
  const input = $('#driveFile'),
    pick = $('#pickDrive'),
    result = $('#result')
  const progress = (message) => {
    result.textContent = message
  }
  pick.onclick = () => input.click()
  const example = $('#tryDrive')
  input.onchange = () => {
    const file = input.files[0]
    if (file) start(file)
    input.value = ''
  }
  example.onclick = () => start(null)
  async function start(file) {
    pick.disabled = example.disabled = true
    progress('Reading video…')
    try {
      if (!file) {
        const response = await fetch(asset('vision/performance.mp4'), { signal })
        if (!response.ok) throw new Error('Could not load the sample video.')
        file = await response.blob()
      }
      const track = await analyze(file, signal, progress)
      if (signal.aborted || !modal.open) return
      modal.close()
      onReady(track)
    } catch (error) {
      if (signal.aborted) return
      progress(
        error.message?.length < 120
          ? error.message
          : 'Unable to run the face tracker. Try a different video or browser.',
      )
      pick.disabled = example.disabled = false
    }
  }
  modal.addEventListener('close', () => controller.abort(), { once: true })
  modal.showModal()
}
