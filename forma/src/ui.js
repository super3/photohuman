import {
  createElement,
  Undo2,
  Redo2,
  Layers,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Maximize,
  Minimize,
  ScanFace,
  SlidersHorizontal,
  Sun,
  RotateCcw,
  Move3d,
  Orbit,
  Plus,
  Minus,
  Focus,
  StepBack,
  StepForward,
  Repeat2,
  Play,
  Pause,
  Check,
  X,
  Download,
  Box,
  AudioLines,
  UserRound,
  Clapperboard,
  Eye,
  EyeClosed,
  Rotate3d,
  Mouse,
  Move,
  Hand,
  Circle,
  Image,
  Film,
  Settings2,
  ArrowLeft,
  PersonStanding,
  Aperture,
  Axis3d,
  SunMedium,
} from 'lucide'
import { expressions, motions, layers } from './motion'
import { channelNames } from './gnm'
import { presets } from './engine'
const icons = {
  Undo2,
  Redo2,
  Layers,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Maximize,
  Minimize,
  ScanFace,
  SlidersHorizontal,
  Sun,
  RotateCcw,
  Move3d,
  Orbit,
  Plus,
  Minus,
  Focus,
  StepBack,
  StepForward,
  Repeat2,
  Play,
  Pause,
  Check,
  X,
  Download,
  Box,
  AudioLines,
  UserRound,
  Clapperboard,
  Eye,
  EyeClosed,
  Rotate3d,
  Mouse,
  Move,
  Hand,
  Circle,
  Image,
  Film,
  Settings2,
  ArrowLeft,
  PersonStanding,
  Aperture,
  Axis3d,
  SunMedium,
}
export const ico = (icon, n = 18) =>
  createElement(icons[icon], { width: n, height: n, 'stroke-width': 1.8, 'aria-hidden': true })
    .outerHTML
export const $ = (q) => document.querySelector(q)
export const $$ = (q) => [...document.querySelectorAll(q)]
export const names = { theo: 'Theo', sample: 'Evan', malik: 'Malik', nova: 'Nova' }
export const modes = ['Shaded', 'Clay', 'Wireframe']
export const portraitThumbs = {}
export const thumb = (actor, key = 'Neutral') =>
  actor === 'photo' ? portraitThumbs[key] : asset('thumbs/' + actor + '-' + key + '.webp')
export const asset = (name) => window.FORMA_ASSETS?.[name] || import.meta.env.BASE_URL + name
export function btn(id, icon, title, cls = '', size = 18) {
  return `<button type="button" id="${id}" aria-label="${title}" title="${title}" class="ib ${cls}">${ico(icon, size)}</button>`
}
export const tabs = ['Animate', 'Appearance', 'Lighting']
export function skeleton() {
  return `<header>
    <div class="brand"><img src="${asset('forma.svg')}" alt="">Forma</div><span class="vr brandDiv"></span><span class="tag" title="Google GNM Head v4.0 · OpenXR">Hair Lab · 2955</span>
    <div class="grow"></div>
    <div class="history">${btn('undo', 'Undo2', 'Undo (Ctrl Z)')}${btn('redo', 'Redo2', 'Redo (Ctrl Shift Z)')}</div>
    <span class="vr toolsDiv"></span>
    <button id="photo" class="secondary" aria-label="From photo" title="Create or load a portrait">${ico('ScanFace', 18)}<span>${window.FORMA_ASSETS ? 'Portrait' : 'From photo'}</span></button>
    <button id="demo" class="textbtn">${ico('Layers', 17)}<span>Layer demo</span></button>
    <button id="render" class="primary">${ico('Camera', 17)}Render</button>
  </header>
  <main>
    <section id="stage" aria-label="3D viewport">
      <div id="loader"><img src="${asset('forma.svg')}" alt=""><span>Preparing character…</span></div>
      <div class="topbar">
        <div class="dropdown">
          <button id="actor" class="glass" data-menu="actors" aria-haspopup="true"></button><div id="actors" class="menu" hidden></div>
        </div>
        <div class="grow"></div>
        <div class="dropdown">
          <button id="mode" class="glass" data-menu="modes" aria-haspopup="true"></button><div id="modes" class="menu right" hidden></div>
        </div>
        ${btn('full', 'Maximize', 'Expand viewport (F)', 'glass', 17)}
      </div>
      <div class="camTools glass">
        ${btn('zoomIn', 'Plus', 'Zoom in (+)')}${btn('zoomOut', 'Minus', 'Zoom out (−)')}<i></i>${btn('center', 'Focus', 'Reset camera (R)')}
      </div>
      <div id="layerTitle" hidden></div>
      <div class="glass" id="frameMeter" hidden aria-label="Preview frame rate"></div>
      <div class="transport glass">
        ${btn('play', 'Pause', 'Pause (Space)', 'play', 18)}
        <time id="clock">00:00</time>
        <input type="range" id="seek" min="0" max="10" step=".01" value="0" aria-label="Timeline">
        <time class="end">00:10</time><span class="vr"></span>
        <button id="reviewMotion" class="ib" title="Review motion frame by frame (M)" aria-label="Review motion" aria-haspopup="dialog">${ico('Film', 17)}<span>Review</span></button>
        ${btn('loop', 'Repeat2', 'Loop playback', 'on', 18)}
        <div class="dropdown">
          <button id="speed" data-menu="rates" aria-label="Playback speed" aria-haspopup="true">1×</button>
          <div id="rates" class="menu above" hidden></div>
        </div>
      </div>
      ${btn('help', 'CircleHelp', 'Controls and shortcuts', 'help', 19)}
    </section>
    <aside>
      <nav aria-label="Inspector">${tabs.map((n, i) => `<button data-tab="${i}">${ico(['ScanFace', 'UserRound', 'Sun'][i], 17)}${n}</button>`).join('')}</nav>
      <div id="panel"></div>
    </aside>
  </main>
  <dialog id="modal"></dialog><div id="notice" role="status"></div>`
}
export function menus(s, playing, loop) {
  $('#actor').innerHTML =
    `<img class="avatar" alt="" src="${thumb(s.actor)}">${names[s.actor]}${ico('ChevronDown', 15)}`
  $('#actors').innerHTML =
    Object.entries(names)
      .map(
        ([id, name]) =>
          `<button data-actor="${id}"><img alt="" class="avatar" src="${thumb(id)}">${name}${id === s.actor ? ico('Check', 15) : ''}</button>`,
      )
      .join('') +
    '<button id="newPortrait">' +
    ico('ScanFace', 17) +
    (window.FORMA_ASSETS ? 'Load portrait' : 'From photo') +
    '</button>'
  const ball = (i) => `<span class="sphere s${i}"></span>`
  $('#mode').innerHTML = ball(s.mode) + modes[s.mode] + ico('ChevronDown', 14)
  $('#modes').innerHTML =
    modes
      .map(
        (n, i) =>
          `<button data-mode="${i}">${ball(i)}${n}${i === s.mode ? ico('Check', 15) : ''}</button>`,
      )
      .join('') +
    `<button id="showFPS" aria-pressed="${!$('#frameMeter').hidden}">Frame rate ${$('#frameMeter').hidden ? '' : ico('Check', 15)}</button>`
  const smooth = $('#modes').dataset.smooth
  if (smooth !== undefined) {
    $('#modes').insertAdjacentHTML('beforeend',
      `<button id="smoothEdges" title="Use four visibility samples during preview playback" aria-pressed="${smooth}">Smooth edges ${smooth === 'true' ? ico('Check', 15) : ''}</button>`)
  }
  $('#rates').innerHTML = [0.25, 0.5, 0.75, 1, 1.5, 2]
    .map((n) => `<button data-rate="${n}">${n}×${s.speed === n ? ico('Check', 15) : ''}</button>`)
    .join('')
  $('#speed').textContent = s.speed + '×'
  playState(playing, loop)
}
export function playState(playing, loop) {
  $('#play').innerHTML = ico(playing ? 'Pause' : 'Play', 17)
  $('#play').title = (playing ? 'Pause' : 'Play') + ' (Space)'
  $('#play').setAttribute('aria-label', $('#play').title)
  $('#loop').classList.toggle('on', loop)
  $('#loop').setAttribute('aria-pressed', loop)
}
const reset = (target) =>
  `<button class="ib reset" data-reset="${target}" title="Reset ${target}" aria-label="Reset ${target}">${ico('RotateCcw', 15)}</button>`
const heading = (title, id) => `<div class="heading"><h2>${title}</h2>${reset(id)}</div>`
export function progress(r) {
  r.style.setProperty('--value', ((r.value - r.min) / (r.max - r.min)) * 100 + '%')
}
function slider(s, key, title, min = 0, max = 100, suffix = '%') {
  return `<div class="slider"><label for="${key}">${title}</label>
    <input type="range" id="${key}" data-setting="${key}" min="${min}" max="${max}" value="${s[key]}">
    <output for="${key}" data-unit="${suffix}">${s[key]}${suffix}</output></div>`
}
function toggle(s, key, title, icon = '') {
  return `<label class="toggle">${icon ? ico(icon, 16) : ''}${title}<input type="checkbox" role="switch" data-setting="${key}" ${s[key] ? 'checked' : ''}><span></span></label>`
}
function cards(s, k, items) {
  return `<div class="cards ${k}">${Object.keys(items)
    .map(
      (n) => `<button data-${k}="${n}" aria-pressed="${s[k] === n}">
    <img src="${thumb(s.actor, n)}" draggable="false" alt=""><span>${n}</span></button>`,
    )
    .join('')}</div>`
}
function swatches(s, key, title, options) {
  return `<div class="palette"><label>${title}</label><div>${Object.entries(options)
    .map(
      ([hex, name]) => `
    <button class="chip" aria-label="${name}" title="${name}" data-color="${key}" data-value="#${hex}" aria-pressed="${s[key] === '#' + hex}" style="--c:#${hex}"></button>`,
    )
    .join('')}
    <label class="chip rainbow" title="Custom color">${ico('Plus', 14)}<input type="color" value="${s[key]}" data-setting="${key}" aria-label="Custom ${title.toLowerCase()}"></label></div></div>`
}
export const modelStyle = {
  malik: { hair: '#271e1b', iris: '#734126', tone: 87, gray: 6, hairOn: true, beard: true },
  nova: { hair: '#462215', iris: '#416960', tone: 79, gray: 0, hairOn: true, beard: false },
}
import { lookPanel } from './lookEditor.js'
export function panel(s, tab, demo, actor) {
  $$('[data-tab]').forEach((x, i) => x.setAttribute('aria-pressed', !demo && i === tab))
  if (demo)
    return `<section class="demoPanel"><div class="heading"><h2>Layer demo</h2>${btn('exitDemo', 'X', 'Exit demo')}</div>
    ${layers.map((n, i) => `<button data-layer="${i}"><span>0${i + 1}</span>${n}${ico('ChevronRight', 15)}</button>`).join('')}
    <label class="toggle">Include layer labels<input id="labels" type="checkbox" role="switch" ${s.labels ? 'checked' : ''}><span></span></label>
    <button class="secondary" id="return">${ico('ArrowLeft', 16)}Back to editor</button></section>`
  if (tab === 0)
    return `<section>
    ${heading('Expression', 'expression')}
    ${cards(s, 'expression', expressions)}
    ${s.actor === 'photo' ? `<div class="driveRow"><button id="photoExpression" class="secondary" aria-pressed="${s.expression === 'Photo'}" title="Use the fitted expression. Returns face performances to Natural idle.">${ico(s.expression === 'Photo' ? 'Check' : 'Image', 16)}Photo expression</button><button class="secondary" data-expression="Grin" aria-pressed="${s.expression === 'Grin'}" title="A broader smile using the Studio jaw, cheeks and lip stretch. Adjust with Intensity.">${s.expression === 'Grin' ? ico('Check', 16) : ''}Studio smile</button></div>` : ''}
    ${s.expression === 'Photo' ? '' : slider(s, 'intensity', 'Intensity')}
    ${['photo', 'sample', 'theo'].includes(s.actor) ? slider(s, 'source', s.expression === 'Photo' ? 'Strength' : 'From photo') : ''}
  </section>
  <section>
    ${heading('Performance', 'performance')}
    <div class="select">${ico('AudioLines', 17)}
      <select data-setting="motion" aria-label="Motion preset">${(s.capture ? [...motions, 'Face video'] : motions).map((n) => `<option ${s.motion === n ? 'selected' : ''}>${n}</option>`).join('')}</select>${ico('ChevronDown', 15)}</div>
    ${s.motion === 'Conversation' ? `<label class="line">Dialogue <span>Silent lip sync</span></label><textarea data-setting="line" rows="2" maxlength="96" aria-label="Dialogue"></textarea>` : ''}
    ${s.motion === 'Face video' ? slider(s, 'driveStrength', 'Tracking') : `<div class="toggles">${toggle(s, 'blink', 'Auto blink')}${toggle(s, 'contact', 'Eye contact')}</div>`}
    <div class="driveRow"><button class="secondary" id="drive">${ico('ScanFace', 16)}${s.capture ? 'Replace video' : 'Drive from video'}</button>${s.capture ? btn('removeDrive', 'X', 'Remove video motion') : ''}</div>
  </section>
  <section class="studies"><div class="heading"><h2>Portrait studies</h2></div>
    <div class="studyChoices">
      <button class="secondary" id="deskStudy" title="Play the portrait turn and speech in a white shirt by the desk">${ico('Clapperboard', 16)}Desk portrait</button>
      <button class="secondary" id="windowStudy" title="Reveal the layers of this portrait in window light">${ico('Layers', 16)}Window layers</button>
      <button class="secondary" id="browStudy" title="Watch a lift, frown, single raised brow and smile on this portrait">${ico('Play', 16)}Brow study <span>10 s</span></button>
      <button class="secondary" id="studioTake" title="Play the full sequence of reactions, camera moves and silent speech">${ico('Play', 16)}Studio take <span>27 s</span></button>
    </div>
  </section>
  <section class="more"><details id="eyeDirection"><summary>Eye direction${ico('ChevronDown', 17)}</summary>${lookPanel}</details></section>
  <section class="more"><details id="head"><summary>Head pose${ico('ChevronDown', 17)}</summary>
    ${slider(s, 'pan', 'Yaw', -42, 42, '°')}${slider(s, 'tilt', 'Pitch', -23, 23, '°')}${slider(s, 'roll', 'Roll', -20, 20, '°')}
    <button data-reset="pose" class="minor">Reset head pose</button>
  </details></section>
  <section class="more"><details id="face"><summary>Facial controls${ico('ChevronDown', 17)}</summary>
    ${slider(s, 'jaw', 'Jaw open')}${slider(s, 'brows', 'Brows', -100, 100)}${slider(s, 'squint', 'Squint')}
    <button data-reset="face" class="minor">Reset facial controls</button>
  </details></section>
  <section class="more"><details id="xr"><summary>OpenXR channels${ico('ChevronDown', 17)}</summary>
    <div class="channelInfo">Add to the current expression using the 68 native channels in Google GNM Head v4.</div>
    <input id="filterChannels" type="search" placeholder="Filter channels" aria-label="Filter channels">
    <button data-reset="channels" class="minor">Reset all channels</button>
    <div class="native">${channelNames
      .map(
        (k) => `<div class="slider"><label for="xr_${k}">${k.replaceAll('_', ' ')}</label>
      <input type="range" id="xr_${k}" data-setting="channels" data-channel="${k}" min="0" max="100" value="${s.channels[k] || 0}"><output data-unit="%" for="xr_${k}">${s.channels[k] || 0}%</output></div>`,
      )
      .join('')}</div>
  </details></section>`
  if (tab === 1)
    return `<section>${heading('Face shape', 'shape')}
    ${slider(s, 'width', 'Jaw width', -100, 100, '')}${slider(s, 'chin', 'Chin height', -100, 100, '')}${slider(s, 'nose', 'Nose depth', -100, 100, '')}${slider(s, 'mouth', 'Mouth width', -100, 100, '')}${slider(s, 'cheek', 'Cheek width', -100, 100, '')}</section>
  <section>${heading('Skin', 'skin')}${slider(s, 'tone', 'Brightness', 45, 135)}${slider(s, 'detail', 'Skin detail', 0, 150)}</section>
  <section>${heading('Eyes', 'eyes')}${swatches(s, 'iris', 'Iris color', { '39221c': 'Espresso', 734126: 'Brown', '98672e': 'Hazel', 416960: 'Jade', 417198: 'Blue', '878e8d': 'Gray' })}</section>
  <section>${heading('Hair', 'hair')}${['photo', 'sample', 'theo'].includes(s.actor) ? '<label class="formrow">Hairstyle<select data-setting="style">' + (s.matched ? '<option ' + (s.style === 'Match photo' ? 'selected' : '') + '>Match photo</option>' : '') + '<option ' + (s.style === 'Curls' ? 'selected' : '') + '>Curls</option><option ' + (s.style === 'Ponytail' ? 'selected' : '') + '>Ponytail</option></select></label>' : ''}${toggle(s, 'hairOn', 'Show hair')}${s.actor !== 'nova' ? toggle(s, 'beard', 'Facial hair') : ''}
    ${['photo', 'sample', 'theo'].includes(s.actor) && s.matched && s.style === 'Match photo' ? slider(s, 'hairline', 'Hairline', -9, 9, ' mm') + slider(s, 'crown', 'Crown height', -9, 16, ' mm') : ''}
    ${swatches(s, 'hair', 'Hair color', { 171618: 'Black', '271e1b': 'Dark brown', 462215: 'Chestnut', 854733: 'Copper', bd9768: 'Blond', a09b93: 'Silver' })}
    ${s.actor !== 'nova' ? slider(s, 'gray', 'Graying') : ''}
  </section><section>${heading('Clothing', 'shirt')}${slider(s, 'shoulderWidth', 'Shoulder width', 88, 112)}${swatches(s, 'shirt', 'Shirt color', { 232629: 'Charcoal', '65684a': 'Olive', a57650: 'Camel', '952f39': 'Crimson', 314667: 'Navy', f4f2ec: 'Ivory' })}</section>`
  const photoLights = actor?.photoLight
    ? `<div class="photoLights">
   <button class="secondary" data-light="Photo" aria-pressed="${s.light === 'Photo'}" title="Restore the estimated light from this photograph">${ico('SunMedium', 17)}Photo light</button>
   ${actor.sourceCamera ? `<button id="comparePhoto" class="secondary" title="Compare the input with this head at the fitted camera">${ico('Image', 16)}Compare photo</button>` : ''}</div>`
    : ''
  return `<section>${heading('Environment', 'light')}${photoLights}${cards(s, 'light', presets)}${slider(s, 'exposure', 'Exposure', 30, 180)}</section>
    <section>${heading('Backdrop', 'background')}${toggle(s, 'loft', 'Show room')}
      ${s.loft ? '<label class="formrow">Interior<select data-setting="room">' + ['Loft', 'Desk', 'Window'].map((name) => '<option ' + (s.room === name ? 'selected' : '') + '>' + name + '</option>').join('') + '</select></label>' + slider(s, 'environmentYaw', 'Rotation', -180, 180, '°') + slider(s, 'blur', 'Blur') : ''}
    </section>
    <section>${heading('Light direction', 'direction')}${slider(s, 'azimuth', 'Azimuth', -180, 180, '°')}${slider(s, 'elevation', 'Elevation', -45, 90, '°')}</section>
    <section>${heading('Light strength', 'lights')}${slider(s, 'key', 'Key', 0, 250)}${slider(s, 'fill', 'Fill', 0, 220)}${slider(s, 'rim', 'Rim', 0, 250)}</section>`
}
