import { pupilEstimate } from './pupil.js'
import { inferLight } from './photoLight.js'
import { faceShading } from './dermis.js'
import { fiberField, lineField } from './hairFlow'
import { neutralBrow } from './calibration.js'
import { fitDentition, oralReturn } from './lips'
import { $, names, btn, ico, portraitThumbs, modelStyle, asset } from './ui'
import { expressions, evaluate } from './motion'
import { presets, defaults } from './engine'
import { download } from './render'

import { estimateField, skinDetail, reliefScale, contourField } from './reflectance'
import { inspectHair } from './follicles'
import { sourceView } from './hairFit.js'
import { browLight } from './arch'
import { decodeHair, findPart } from './portraitHair'
let current
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
const invalid = 'Unable to read that portrait. Choose a valid Forma character file.'
const unavailable =
  'Photo fitting needs the Forma prediction server. You can still open a saved .forma file.'

// Discard metadata, honor image orientation and bound the upload size.
async function prepareImage(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('Choose a JPG, PNG or WebP portrait.')
  if (file.size > 32 * 1024 * 1024) throw new Error('Choose a photo smaller than 32 MB.')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be read. Try a JPG or PNG.')
  })
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#888'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  if (Math.min(canvas.width, canvas.height) < 96)
    throw new Error('Choose a larger photo with a clear view of the face.')
  return canvas.toDataURL('image/jpeg', 0.96)
}

export async function decode(data) {
  const valid = (v, n, range) =>
    Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) <= range)
  if (
    data?.version !== 1 ||
    (data.hairline != null && (!Number.isInteger(data.hairline) || Math.abs(data.hairline) > 9)) ||
    (data.crown != null && (!Number.isInteger(data.crown) || data.crown < -9 || data.crown > 16)) ||
    !valid(data.eyeCenter, 2, 70) ||
    (data.sourceGaze != null && !valid(data.sourceGaze, 2, 0.32)) ||
    !valid(data.complexion, 3, 1) ||
    !Number.isFinite(data.lighting) ||
    Math.abs(data.lighting) > 0.5 ||
    !/^#[0-9a-f]{6}$/i.test(data.iris) ||
    typeof data.texture !== 'string' ||
    !data.texture.startsWith('data:image/jpeg;base64,/9j/')
  )
    throw new Error(invalid)
  function floats(key, n, range) {
    const value = data[key]
    if (typeof value !== 'string' || value.length !== Math.ceil((17821 * n * 4) / 3) * 4)
      throw new Error(invalid)
    const arr = new Float32Array(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)).buffer)
    if (arr.length !== 17821 * n || !arr.every((v) => Number.isFinite(v) && Math.abs(v) < range))
      throw new Error(invalid)
    return arr
  }
  const rest = floats('rest', 3, 450),
    source = floats('source', 3, 120),
    projection = floats('projection', 6, 25)
  const image = new Image()
  image.src = data.texture
  await image.decode()
  if (image.width > 2048 || image.height > 2048) throw new Error(invalid)
  const hairMesh = decodeHair(data.hairMesh)
  const canvas = document.createElement('canvas')
  const w = (canvas.width = image.width),
    h = (canvas.height = image.height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, w, h).data
  const frame = sourceView(rest, source, projection)
  if (hairMesh) {
    if (!hairMesh.long && frame) {
      const arch = foreheadArc(frame, hairMesh.mask, pixels, w, h)
      // Store the opponent color only, sampled on the same grid as the matte.
      // Avoid retaining another full resolution copy of the input after fitting.
      const warmth = new Int8Array(512 * 512)
      for (let y = 0; y < 512; ++y) {
        const row = Math.floor(((y + .5) * h) / 512) * w
        for (let x = 0; x < 512; ++x) {
          const k = 4 * (row + Math.floor(((x + .5) * w) / 512))
          const c = 255 * (pixels[k] - pixels[k+2]) / (24 + pixels[k] + pixels[k+1] + pixels[k+2])
          warmth[y * 512 + x] = Math.min(127, Math.max(-127, Math.round(c)))
        }
      }
      hairMesh.contour = { arch, warmth, streaks: crownStreaks(frame, hairMesh.mask, pixels, w, h), silver: silverSides(hairMesh.mask, pixels, w, h) }
    }
    hairMesh.view = frame
    hairMesh.scalp = rest
    hairMesh.field = (hairMesh.long ? lineField : fiberField)(hairMesh, pixels, w, h)
  }
  if (hairMesh?.long) hairMesh.part = findPart(hairMesh, pixels, w, h)
  const fibers = inspectHair(image, projection, rest, hairMesh, pixels, frame, source)
  const field = estimateField(rest, projection, pixels, w, h, data.lighting)
  const pixelDensity = reliefScale(rest, projection, w)
  const contours = contourField(pixels, w, h, pixelDensity)
  const grain = skinDetail(rest, projection, pixels, w, h)
  const dental = fitDentition(rest, source, projection, pixels, w, h)
  const browLift = neutralBrow(rest, source)
  return {
    ...data,
    sourceCamera: frame?.camera(w, h),
    pixels,
    garment: garmentColor(frame, pixels, w, h, hairMesh?.long),
    photoLight: inferLight(rest, projection, pixels, w, h, data.lighting),
    hairMesh,
    rest,
    source,
    projection,
    image,
    fibers,
    field,
    shading: faceShading(rest, projection, pixels, w, h, data.complexion, field),
    grain,
    pupilFit: pupilEstimate(projection, pixels, w, h).signal,
    dental,
    oral: oralReturn(rest, source, projection, pixels, w, h),
    calibrate: true,
    browLift,
    browSignal: browLight(rest, projection, pixels, w, h),
    pixelDensity,
    contours,
  }
}

// Estimate the diffuse crewneck color in the same projected shoulder
// patches on both sides. A close face crop, skin, hair and visible room
// can all occupy the bottom corners. Decline an ambiguous estimate.
export function garmentColor(view, rgba, width, height, longHair) {
  if (!view) return null
  const median = a => a.sort((a,b)=>a-b)[Math.floor(a.length / 2)]
  function patch(sign,top,bottom) {
    const samples=[[],[],[]]
    for (let y=top;y<=bottom;y+=2) for (let x=62;x<=99;x+=2) {
      const [u,v,d]=view.project(sign*x,-y,12)
      if (!(u>4 && u<508 && v>=0 && v<506 && d>.45 && d<2.6)) continue
      const offset=4*(Math.floor(u*width/512)+width*Math.floor(v*height/512))
      for(let i=0;i<3;i++) samples[i].push(rgba[offset+i])
    }
    if(samples[0].length<67)return null
    const rgb=samples.map(median)
    const mad=samples.map((a,c)=>median(a.map(t=>Math.abs(t-rgb[c]))))
    if(Math.max(...mad)>29)return null
    return rgb
  }
  const left=patch(-1,168,216),right=patch(1,168,216)
  if(!left||!right) return null
  const diff=left.map((t,i)=>t-right[i])
  // Prefer agreement in chroma to absolute brightness under a side key.
  if(Math.max(...diff)-Math.min(...diff)>27 || Math.max(...diff.map(Math.abs))>72)return null
  const rgb=left.map((t,i)=>(t+right[i])*.5)
  const [r,g,b]=rgb
  if (r>g+8 && g>b+5 || longHair && Math.max(...rgb)<100) return null
  if (Math.max(...rgb)<16) return null
  const upper=[patch(-1,101,142),patch(1,101,142)]
  if(upper.every((a,i)=>a && a.every((value,c)=>Math.abs(value-[left,right][i][c])<16)))return null
  return '#'+rgb.map(v=>Math.min(244,Math.round(v*.93)).toString(16).padStart(2,'0')).join('')
}

export function photoStyle(photo) {
  return {
    ...(photo.garment ? {shirt: photo.garment} : {}),
    iris: photo.iris,
    hair: photo.hairMesh?.color || '#231c19',
    matched: !!photo.hairMesh,
    flowing: !!photo.hairMesh?.long,
    crown: photo.crown ?? 0,
    hairline: photo.hairline ?? 0,
    tone: 100,
    gray: photo.fibers.gray,
    beard: photo.fibers.beard,
    hairOn: photo.style !== 'None' && (photo.style !== 'Match photo' || !!photo.hairMesh),
    style:
      photo.style === 'Match photo' && photo.hairMesh
        ? 'Match photo'
        : photo.style === 'Ponytail'
          ? 'Ponytail'
          : 'Curls',
  }
}

// The synthetic example is an ordinary fitted portrait, cached for offline use.
export async function loadSample(engine, actor = 'sample') {
  const res = await fetch(asset('models/' + actor + '.pack'))
  if (!res.ok) throw new Error('Missing example portrait')
  const photo = await decode(
    await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json(),
  )
  modelStyle[actor] = photoStyle(photo)
  await engine.prepare(actor, photo)
}

// Render actual expression and lighting thumbnails with the newly fitted head.
export async function thumbnails(engine, style = modelStyle.photo) {
  const { s, view } = engine,
    saved = { ...s },
    camera = { ...view }
  const output = engine.renderer.domElement,
    width = output.width,
    height = output.height,
    live = engine.live,
    background = engine.bg.visible
  try {
    engine.live = engine.usePreview
    Object.assign(s, defaults, style, { actor: 'photo', motion: 'Still', intensity: 100 })
    engine.resize(174, 154, 1)
    Object.assign(s, engine.actors.photo.photoLight)
    for (const lighting of [false, true]) {
      engine.bg.visible = lighting
      s.loft = false
      Object.assign(view, {
        yaw: lighting ? 18 : 4,
        pitch: 2,
        zoom: lighting ? 0.91 : 1.13,
        dx: 0,
        dy: lighting ? 10 : 16,
      })
      for (const key of Object.keys(lighting ? presets : expressions)) {
        if (lighting) {
          const [, , , , , azimuth, elevation, k, fill, rim] = presets[key]
          Object.assign(s, {
            light: key,
            azimuth,
            elevation,
            key: k,
            fill,
            rim,
            expression: 'Neutral',
          })
        } else s.expression = key
        engine.render(...evaluate(s, 0), null, true)
        portraitThumbs[key] = output.toDataURL('image/webp', 0.9)
      }
      await nextFrame()
    }
  } finally {
    engine.bg.visible = background
    engine.live = live
    engine.resize(width, height, 1)
    Object.assign(s, saved)
    Object.assign(view, camera)
  }
  return portraitThumbs
}

async function bindPortrait(engine, photo, data, name, status, tiles) {
  await engine.prepare('photo', photo, !!tiles)
  modelStyle.photo = photoStyle(photo)
  names.photo = name
  current = data
  if (tiles) {
    Object.assign(portraitThumbs, tiles)
    return
  }
  status?.('Rendering expression previews…')
  await nextFrame()
  await thumbnails(engine)
}

// Only the six local synthetic examples can be selected by URL.
export const reviewHeads = {
  demo: 'Demo portrait',
  sage: 'Sage',
  theo: 'Theo',
  evan: 'Evan',
  five: 'Portrait 5',
  six: 'Portrait 6',
}
export async function loadReviewPortrait(engine, key = 'demo') {
  if (!Object.hasOwn(reviewHeads, key)) throw Error('Unknown portrait')
  // The example heads have pre-rendered inspector buttons, just like
  // Theo and Evan. Imported files always make their own previews.
  const [response, buttons] = await Promise.all([
    fetch('./review-assets/' + key + '.forma'),
    fetch(asset('study-tiles/' + key + '.json'))
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ])
  if (!response.ok) throw new Error('Missing study portrait')
  const data = await response.json()
  const valid = [...Object.keys(expressions), ...Object.keys(presets)].every(
    (k) => typeof buttons?.[k] === 'string' && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(buttons[k]),
  )
  await bindPortrait(engine, await decode(data), data, reviewHeads[key], null, valid ? buttons : null)
}

export function photoDialog({ modal, engine, onChange, notify }) {
  const offline = !!window.FORMA_ASSETS
  const controller = new AbortController()
  let texture,
    working = false,
    applying = false
  modal.innerHTML = `<div id="portrait">
    <div class="heading"><h2>${offline ? 'Saved portraits' : 'Create from photo'}</h2>${btn('close', 'X', 'Close')}</div>
    <div class="photoCaption">${ico('ScanFace', 16)}Google GNM Head Prediction · v4.0</div>
    <div ${offline ? 'hidden' : ''}>
    <p class="guidance">Use a close, front-facing portrait with even light, open eyes and a relaxed mouth. Include the entire hairline and crown. Depth and hidden areas are estimated.</p>
    <input id="pickPhoto" type="file" accept="image/jpeg,image/png,image/webp" hidden>
    <button id="dropPhoto"><img hidden alt="Selected portrait" id="chosen">
      <span class="pickText">${ico('Image', 24)}<b>Choose a photo or drop it here</b><small>JPG, PNG or WebP · Up to 32 MB</small></span>
    </button>
    <div id="pickOptions">
    <button id="sample"><img src="${offline ? '' : asset('portrait.jpg')}" alt="">Try a sample</button>
    <label>Hair<select id="groom"><option>Match photo</option><option>Curls</option><option>Ponytail</option><option>None</option></select></label>
    </div>
    <p class="guidance fine">Creating a head sends a resized photo to this workspace’s prediction server. The app processes it in memory and keeps the character in this tab.</p>
    ${current && !current.hairMesh ? '<button id="reuse" class="secondary">Use saved photo for a new fit</button>' : ''}
    <button id="fit" class="primary" disabled>${ico('ScanFace', 18)}${current ? 'Replace portrait' : 'Create 3D head'}</button>
    </div>
    ${offline ? '<p class="guidance">Open a .forma character saved from the studio. Fitting a new photo requires the prediction server.</p>' : ''}
    <div id="fitStatus" role="status"></div>
    <div class="fileActions">
    <input id="pickFile" type="file" accept=".forma" hidden>
    <button id="openFile" class="secondary">${ico('Box', 16)}Open .forma</button>
    ${current ? '<button id="saveFile" class="secondary">' + ico('Download', 16) + 'Save portrait</button>' + btn('removeFile', 'X', 'Remove portrait from this tab') : ''}
    </div>${current ? '<p class="fine guidance">Saved portraits include the resized photo, fitted mesh and original expression. Replacing a portrait clears its edits.</p>' : ''}
  </div>`
  const status = $('#fitStatus'),
    fit = $('#fit'),
    pick = $('#pickPhoto'),
    input = $('#pickFile'),
    drop = $('#dropPhoto')
  function message(text, error = false) {
    status.textContent = text
    status.classList.toggle('error', error)
  }
  function lock(value) {
    working = value
    for (const el of modal.querySelectorAll('button:not(#close),select,input')) el.disabled = value
    fit.disabled = value || !texture
    status.classList.toggle('fitting', value)
  }
  async function select(file) {
    if (!file || working) return
    lock(true)
    message('Reading portrait…')
    texture = null
    $('#chosen').hidden = true
    drop.classList.remove('chosen')
    drop.querySelector('b').textContent = 'Choose a photo or drop it here'
    try {
      const src = await prepareImage(file)
      if (controller.signal.aborted) return
      texture = src
      $('#chosen').src = src
      $('#chosen').hidden = false
      drop.classList.add('chosen')
      drop.querySelector('b').textContent = 'Change photo'
      message('')
    } catch (e) {
      message(e.message, true)
    } finally {
      lock(false)
    }
  }
  pick.onchange = () => {
    select(pick.files[0])
    pick.value = ''
  }
  drop.onclick = () => pick.click()
  drop.ondragover = (e) => {
    e.preventDefault()
    drop.classList.add('over')
  }
  drop.ondragleave = () => drop.classList.remove('over')
  drop.ondrop = (e) => {
    e.preventDefault()
    drop.classList.remove('over')
    select(e.dataTransfer.files[0])
  }
  $('#sample').onclick = async () => {
    try {
      const res = await fetch(asset('portrait.jpg'), { signal: controller.signal })
      if (!res.ok) throw new Error()
      await select(await res.blob())
    } catch {
      message('Could not load the sample portrait.', true)
    }
  }
  async function build(file) {
    if (working || (!texture && !file)) return
    lock(true)
    let loading
    try {
      let data
      if (file) {
        message('Loading saved head…')
        if (file.size > 13 * 1024 * 1024) throw new Error(invalid)
        data = JSON.parse(await file.text())
      } else {
        message('Fitting landmarks and facial geometry…')
        loading = setTimeout(
          () => message('Loading Google’s mesh model. The first fit can take a little longer…'),
          5000,
        )
        const blob = await (await fetch(texture)).blob()
        const response = await fetch('/api/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg', 'X-Forma': '1' },
          body: blob,
          signal: controller.signal,
        }).catch(() => {
          throw new Error(unavailable)
        })
        if (!response.headers.get('Content-Type')?.includes('application/json'))
          throw new Error(unavailable)
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || unavailable)
        data = { ...result, texture, style: $('#groom').value }
      }
      clearTimeout(loading)
      const photo = await decode(data)
      if (controller.signal.aborted) return
      applying = true
      $('#close').disabled = true
      message('Binding the portrait to 68 expression channels…')
      await nextFrame()
      await bindPortrait(engine, photo, data, 'Portrait', message)
      onChange('photo')
      modal.close()
      notify(
        !photo.hairMesh && photo.style === 'Match photo'
          ? 'No clear hair detected · Choose a style in Appearance'
          : 'Portrait ready · Choose an expression to animate',
      )
    } catch (error) {
      if (controller.signal.aborted) return
      message(file ? invalid : error.message, true)
      applying = false
      $('#close').disabled = false
      lock(false)
    } finally {
      clearTimeout(loading)
    }
  }
  if ($('#reuse'))
    $('#reuse').onclick = () => {
      texture = current.texture
      $('#chosen').src = texture
      $('#chosen').hidden = false
      drop.classList.add('chosen')
      drop.querySelector('b').textContent = 'Change photo'
      $('#groom').value = 'Match photo'
      fit.disabled = false
      message('Ready to fit the saved image. Replacing clears portrait edits.')
    }
  fit.onclick = () => build()
  $('#openFile').onclick = () => input.click()
  input.onchange = () => {
    if (input.files[0]) build(input.files[0])
    input.value = ''
  }
  if (current) {
    $('#saveFile').onclick = () => {
      const s = engine.s
      const style = s.actor === 'photo' ? (s.hairOn ? s.style : 'None') : current.style
      const adjustments = s.actor === 'photo' ? { hairline: s.hairline, crown: s.crown } : {}
      download(
        new Blob([JSON.stringify({ ...current, style, ...adjustments })], {
          type: 'application/octet-stream',
        }),
        'Portrait.forma',
      )
    }
    $('#removeFile').onclick = async () => {
      if ($('#removeFile').dataset.confirm !== 'yes') {
        $('#removeFile').dataset.confirm = 'yes'
        message('Click × again to remove this portrait and clear edits.')
        return
      }
      // A direct study link starts without loading the default actor.
      if (!engine.actors.theo) {
        lock(true)
        applying = true
        $('#close').disabled = true
        message('Loading Theo…')
        try {
          await loadSample(engine, 'theo')
        } catch {
          message('Unable to load Theo. Your current portrait is still open.', true)
          applying = false
          $('#close').disabled = false
          lock(false)
          return
        }
      }
      engine.disposePortrait()
      current = null
      delete names.photo
      delete modelStyle.photo
      for (const k in portraitThumbs) delete portraitThumbs[k]
      onChange('theo')
      modal.close()
      notify('Portrait removed')
    }
  }
  modal.oncancel = (e) => {
    if (applying) e.preventDefault()
  }
  const preventClose = (e) => {
    if (applying && e.target === modal) e.stopImmediatePropagation()
  }
  modal.addEventListener('click', preventClose, { capture: true, signal: controller.signal })
  modal.addEventListener(
    'close',
    () => {
      controller.abort()
      modal.oncancel = null
      modal.replaceChildren()
      texture = null
    },
    { once: true },
  )
  modal.showModal()
}

// Estimate the curvature of the first dense curls in the source. A central
// rise is only supported if both flanks remain visible and the measured
// hair-to-skin color transitions agree on direction. Units are millimeters
// in a frontal plane near the front of the fitted head.

// Estimate a relative side-to-crown pigment gradient. Suppress skin,
// background and one-sided highlights. Require evidence from both sides.
// This is a resting material property, independent of the current light.
export function silverSides(mask, pixels, w, h) {
  if(!mask || Math.min(w,h)<158) return [0,0]
  const xCount=new Uint32Array(512),yCount=new Uint32Array(512)
  let count=0
  for(let i=0;i<mask.length;i++){
    if(mask[i]<219)continue
    xCount[i%512]++;yCount[i>>9]++;count++
  }
  function quantile(hist,size,p){
    let run=0
    for(let j=0;j<hist.length;j++){
      run+=hist[j]
      if(run>=p*size)return j
    }
    return 0
  }
  if(count<960)return [0,0]
  const left=quantile(xCount,count,.01),right=quantile(xCount,count,.99)
  const top=quantile(yCount,count,.01)
  const span=right-left
  if(span<92 || left<4 || right>507 || xCount[0]>6 || xCount[511]>6)return [0,0]
  const group=Array.from({length:3},()=>({hist:new Uint32Array(256),n:0,total:0}))
  for(let i=0;i<mask.length;i++){
    if(mask[i]<227)continue
    const x=i%512,y=i>>9
    const u=(x-(left+right)*.5)/span,v=(y-top)/span
    const zone=v<.235 && Math.abs(u)<.27 ? 0 : v>.26 && v<.59 && Math.abs(u)>.31 ? (u<0?1:2) : -1
    if(zone<0)continue
    const at=4*(Math.floor((x+.5)*w/512)+w*Math.floor((y+.5)*h/512))
    const g=group[zone]
    g.total++
    if(Math.abs(pixels[at]-pixels[at+2])>42)continue
    g.hist[pixels[at+1]]++
    g.n++
  }
  if(group.some(g=>g.n<95 || g.n<.31*g.total))return [0,0]
  const [crown,a,b]=group.map(g=>quantile(g.hist,g.n,.62))
  const support=Math.min(a,b)-crown
  const gain=Math.min(1,Math.max(0,(support-5)/14))
  const strength=value=>gain*Math.min(1,Math.max(0,(value-crown-5)/45))
  return [strength(a),strength(b)]
}

export function foreheadArc(frame, mask, pixels, w, h) {
  if (!frame || !mask || !pixels || Math.min(w,h) < 158) return 0
  const a = frame.projection.elements
  const camera = frame.camera(w,h)
  if (!camera || Math.abs(camera.matrix.elements[12]) > .34 * camera.matrix.elements[14]) return 0
  const [cx,cy] = frame.origin
  function trace(x) {
    const warmth = [], matte = []
    for (let j=0; j<=60; j++) {
      const y = (45+j)*.01, z = .67
      const d = 1 + a[2]*x + a[5]*y + a[8]*z
      const u = (cx + a[0]*x + a[3]*y + a[6]*z) / d
      const v = (cy + a[1]*x + a[4]*y + a[7]*z) / d
      if (!(d>.1 && u>0 && v>0 && u<1 && v<1)) break
      const k = 4 * (Math.floor(u*w) + Math.floor(v*h)*w)
      warmth.push(255*(pixels[k]-pixels[k+2])/(24+pixels[k]+pixels[k+1]+pixels[k+2]))
      matte.push(mask[Math.floor(u*512)+Math.floor(v*512)*512])
    }
    const start = matte.findIndex((value,i)=>value>150 && matte[i+2]>150)
    if (start<6 || start+7>=matte.length) return null
    let weight=0, height=0, peak=0
    for (let j=Math.max(4,start-10); j<=Math.min(matte.length-5,start+10); j++) {
      const gap = .5*(warmth[j-4]+warmth[j-2]-warmth[j+2]-warmth[j+4])
      const energy = Math.max(0,gap-3)**2 * Math.exp(-((j-start)**2)/64)
      height += j*energy
      weight += energy
      peak = Math.max(peak,gap)
    }
    return weight>120 && peak>11 ? height/weight : null
  }
  function group(x) {
    const values=[]
    for(let i=-5;i<=5;i++) {
      const y=trace((x+i)*.01)
      if(y!==null) values.push(y)
    }
    if(values.length<8) return null
    values.sort((a,b)=>a-b)
    return values.slice(2,-2).reduce((a,b)=>a+b,0)/(values.length-4)
  }
  const left=group(-18),mid=group(0),right=group(18)
  if(left===null||mid===null||right===null||Math.abs(left-right)>7) return 0
  const rise=mid-.5*(left+right)
  return Math.max(-4.5,Math.min(4.5,rise))
}

// Estimate the position and width of pale locks near each side of the part.
// Pool samples along the depth of the hair strip so a single bright edge
// against the background is insufficient evidence for a light streak.
export function crownStreaks(frame, mask, pixels, w, h) {
  if (!frame || !mask || !pixels || Math.min(w, h) < 150) return null
  const camera = frame.camera(w, h)
  if (!camera || Math.abs(camera.matrix.elements[12]) > 0.31 * camera.matrix.elements[14]) return null
  const cols = new Uint32Array(512)
  let total = 0
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 219) continue
    cols[i % 512]++
    total++
  }
  if (total < 960) return null
  function quantile(p) {
    let sum = 0
    for (let j = 0; j < cols.length; j++) {
      sum += cols[j]
      if (sum >= p * total) return j
    }
    return 511
  }
  const left = quantile(.008), right = quantile(.992)
  const radius = (right - left) * .5
  if (radius < 53 || left < 4 || right > 507) return null
  const centre = (left + right) * .5
  const values = Array.from({ length: 41 }, () => [])
  for (let x = Math.ceil(centre - .61 * radius); x <= centre + .61 * radius; x++) {
    let y = 1
    while (y < 328 && mask[512 * y + x] < 220) y++
    if (y >= 328 || y < 4) continue
    let end = y
    while (end < 406 && mask[512 * end + x] > 188) end++
    if (end - y < 12 || end - y > .66 * radius) continue
    const group = values[20 + Math.round((x - centre) * 32 / radius)]
    for (let j = Math.ceil(y + (end-y)*.15); j < end - (end-y)*.09; j++) {
      const k = 4 * (Math.floor((x+.5)*w/512) + w * Math.floor((j+.5)*h/512))
      const warm = pixels[k] - pixels[k+2]
      if (Math.abs(warm) < 39) group.push(pixels[k+1] - .72 * Math.max(0, warm))
    }
  }
  function quant(g, p) { return g[Math.floor(p * (g.length - 1))] }
  const sample = values.map(g => {
    if (g.length < 15) return null
    g.sort((a, b) => a - b)
    return .42 * quant(g,.57) + .58 * quant(g,.83)
  })
  const mid = sample.slice(17,24).filter(x => x !== null)
  if (mid.length < 5) return null
  const centreTone = quant(mid.sort((a,b)=>a-b),.4)
  const fit = sign => {
    let m = 0, x = 0, xx = 0, highest = 0
    let n = 0
    for (let i = 4; i < 17; i++) {
      const j = 20 + sign*i
      const taps = sample.slice(j-1,j+2)
      if (taps.includes(null)) continue
      const v = (taps[0]+2*taps[1]+taps[2])/4
      const gain = Math.min(1, Math.max(0,(v-centreTone-3)/(.24*centreTone+9)))
      const p = gain * gain
      m += p
      x += p * i / 32
      xx += p * (i/32)**2
      highest = Math.max(highest,gain)
      n++
    }
    if (n < 8 || m < .02) return [.3,.1,0]
    const width = Math.sqrt(Math.max(.0049, xx/m - (x/m)**2))
    return [x/m, Math.min(.165,width+.031),highest * Math.min(1,m/.83)]
  }
  return [...fit(-1), ...fit(1)]
}
