import { chords } from './segments.js'
import { skinPass, surfaceCapacity } from './surface.js'
import { calibrateLight, irradianceMap } from './photoLight.js'
import { eyeVector, lookDefaults } from './look.js'
import { foldTile } from './folds.js'
import { pinnaTile } from './anatomy.js'
import { portraitLens, previewSkin, softwarePreview } from './preview'
import { collarSurface } from './shoulders'
import { tileSize } from './reflectance'
import { PortraitShadow } from './shadows'
import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { loadGeometry, texture, crewneck, roomTexture } from './mesh.js'
import { material, backdrop, playFiber } from './shaders.js'
import { createHead } from './gnm.js'
import { groom, fitPonytail } from './groom.js'
import { lipAperture } from './lips'
import { lashes, aperture, lidCompression } from './lashes'
import { portraitHair } from './portraitHair'
export const presets = {
  Studio: [
    [0.098, 0.118, 0.135],
    [0.51, 0.556, 0.56],
    [1, 0.88, 0.77],
    [0.43, 0.5, 0.62],
    [0.94, 1.08, 1.19],
    -54,
    24,
    132,
    51,
    208,
  ],
  Daylight: [
    [0.28, 0.36, 0.46],
    [0.86, 0.88, 0.86],
    [1, 0.99, 0.97],
    [0.68, 0.75, 0.9],
    [1, 0.95, 0.83],
    42,
    27,
    120,
    90,
    140,
  ],
  Sunset: [
    [0.14, 0.067, 0.075],
    [0.82, 0.48, 0.31],
    [1.3, 0.69, 0.39],
    [0.48, 0.42, 0.6],
    [1.5, 0.68, 0.25],
    -62,
    16,
    144,
    74,
    174,
  ],
  Neon: [
    [0.044, 0.038, 0.132],
    [0.28, 0.23, 0.5],
    [0.39, 0.82, 1.4],
    [0.47, 0.32, 0.61],
    [1.52, 0.23, 1.01],
    -55,
    12,
    126,
    64,
    192,
  ],
  Noir: [
    [0.026, 0.03, 0.04],
    [0.295, 0.32, 0.35],
    [1, 0.95, 0.9],
    [0.32, 0.35, 0.4],
    [0.8, 0.87, 1],
    63,
    46,
    158,
    44,
    118,
  ],
  Rose: [
    [0.275, 0.153, 0.195],
    [0.84, 0.61, 0.62],
    [1, 0.8, 0.77],
    [0.69, 0.54, 0.61],
    [1, 0.93, 0.88],
    -30,
    28,
    118,
    96,
    121,
  ],
}
export const defaults = {
  channels: {},
  labels: true,
  source: 0,
  style: 'Curls',
  crown: 0,
  hairline: 0,
  width: 0,
  nose: 0,
  chin: 0,
  mouth: 0,
  cheek: 0,
  actor: 'malik',
  mode: 0,
  expression: 'Neutral',
  intensity: 70,
  motion: 'Natural idle',
  capture: null,
  driveStrength: 100,
  speed: 1,
  line: 'Welcome to Forma. Watch how my face moves as I speak.',
  blink: true,
  contact: true,
  ...lookDefaults,
  pan: 0,
  tilt: 0,
  roll: 0,
  jaw: 0,
  brows: 0,
  squint: 0,
  loft: true,
  room: 'Loft',
  environmentYaw: -66,
  blur: 31,
  light: 'Studio',
  azimuth: -54,
  elevation: 24,
  key: 132,
  fill: 51,
  rim: 208,
  exposure: 100,
  detail: 86,
  tone: 87,
  hair: '#271e1b',
  iris: '#734126',
  shirt: '#65684a',
  shoulderWidth: 100,
  gray: 6,
  beard: true,
  hairOn: true,
  flowing: false,
}
function releaseBindings(old) {
  old.dense?.dispose()
  old.surface?.dispose()
  old.surface = undefined
  old.shadow.dispose()
  old.lite?.dispose()
  for (const pair of old.plaster || []) pair.cast.dispose()
  for (const fiber of old.liveStrands) fiber.preview.dispose()
  for (const part of Object.values(old.parts)) {
    part.geometry.dispose()
    part.material.dispose()
  }
  for (const tex of old.maps) tex.dispose()
}

const rad = Math.PI / 180
const uniform = (value) => ({ value })
const color = (x) => new T.Color(x)
export class Engine {
  // The review link selects the same smaller interactive passes on
  // accelerated devices. Keep the reported driver independent of it.
  get usePreview() {
    return this.software || this.reviewPreview
  }

  constructor(node) {
    this.renderer = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    this.gl = this.renderer.getContext()
    const ext = this.gl.getExtension('WEBGL_debug_renderer_info')
    this.software =
      !!ext &&
      /swiftshader|llvmpipe|software rasterizer/i.test(
        this.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      )
    this.reviewPreview = new URLSearchParams(globalThis.location?.search).get('quality') === 'review'
    this.canSmooth = this.usePreview && this.gl.getParameter(this.gl.MAX_SAMPLES) >= 4
    this.smoothEdges = this.canSmooth
    this.surfaceBudget = this.usePreview ? surfaceCapacity(this.gl, this.smoothEdges) : 0
    // Dispose bindings while they still belong to the old GL context.
    // The scene and its CPU-side mesh and texture data remain reusable.
    this.renderer.domElement.addEventListener('webglcontextlost', () => {
      this.surfaceBudget = 0
      this.shadows.target.dispose()
      this.bg.geometry.dispose()
      this.bg.material.dispose()
      this.cartilage?.dispose()
      for (const actor of Object.values(this.actors)) releaseBindings(actor)
    })
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.surfaceBudget = this.usePreview ? surfaceCapacity(this.gl, this.smoothEdges) : 0
    })
    this.renderer.setClearColor(0, 0)
    node.appendChild(this.renderer.domElement)
    this.scene = new T.Scene()
    this.camera = new T.PerspectiveCamera(27, 1, 5, 4000)
    this.s = { ...defaults }
    this.live = false
    this.u = {}
    for (const name of [
      'keyDir',
      'keyColor',
      'fillColor',
      'rimColor',
      'bgA',
      'bgB',
      'shirt',
      'iris',
      'hair',
    ])
      this.u[name] = uniform(new T.Vector3())
    Object.assign(this.u, {
      turn: uniform(new T.Matrix3()),
      fastLag: uniform(new T.Vector3()),
      slowLag: uniform(new T.Vector3()),
      inertia: uniform(new T.Vector3()),
      gaze: uniform(new T.Vector2()),
      section: uniform(new T.Vector3()),
      furrow: uniform(new T.Vector2()),
      pupilFit: uniform(new T.Vector3(.43, 0, 0)),
      eyeCenter: uniform(new T.Vector2()),
      lids: uniform(new Float32Array(33 * 4)),
      lidGap: uniform(new T.Vector2()),
      lidCompression: uniform(new T.Vector2()),
      rimDepth: uniform(new Float32Array(33 * 4)),
      rimHeight: uniform(new Float32Array(33 * 4)),
      lipFront: uniform(105),
      lowerChin: uniform(new T.Vector3()),
      lipExposure: uniform(0),
      lipDrive: uniform(0),
      sourceMouth: uniform(0),
      returnTop: uniform(new T.Vector3()),
      returnLower: uniform(new T.Vector3()),
      lipEdges: uniform(new Float32Array(33 * 2)),
    })
    for (const name of [
      'stage',
      'build',
      'groomFill',
      'torso',
      'shoulderRise',
      'shoulderLean',
      'chestSlide',
      'exposure',
      'detail',
      'melanin',
      'gray',
      'breath',
      'mode',
      'male',
      'beard',
      'curls',
      'hasGroom',
      'cropEdge',
      'quick',
      'curlCoverage',
      'frameHeight',
      'incidentAmount',
      'beardMatch',
      'beardSilver',
      'crown',
      'hairline',
    ])
      this.u[name] = uniform(0)
    Object.assign(this.u, {
      room: uniform(null),
      irradiance: uniform(new Float32Array(27)),
      roomTurn: uniform(new T.Vector2()),
      roomOn: uniform(false),
      pano: uniform(new T.Vector4()),
      roomLens: uniform(new T.Vector3()),
    })
    this.shadows = new PortraitShadow(this.u)
    this.bg = backdrop(this.u)
    this.scene.add(this.bg)
    this.actors = {}
    this.view = { distance: 0, yaw: 13, pitch: 3, zoom: 0.93, dx: 0, dy: 0 }
    this.resize(node.clientWidth, node.clientHeight)
  }
  setSmoothEdges(enabled) {
    const next = !!enabled && this.canSmooth
    if (this.smoothEdges === next) return
    for (const actor of Object.values(this.actors)) {
      actor.surface?.dispose()
      actor.surface = undefined
    }
    this.smoothEdges = next
    this.surfaceBudget = this.usePreview ? surfaceCapacity(this.gl, next) : 0
  }
  resize(w, h, ratio = Math.min(window.devicePixelRatio, 1.6)) {
    this.renderer.setSize(
      Math.max(1, Math.round(w * ratio)),
      Math.max(1, Math.round(h * ratio)),
      false,
    )
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
  disposePortrait() {
    const old = this.actors.photo
    if (!old) return
    this.scene.remove(old.actor)
    releaseBindings(old)
    delete this.actors.photo
  }
  async prepare(name, photo, deferLight = false) {
    if (!photo && this.actors[name]) return this.actors[name]
    const male = name === 'malik'
    const portrait = photo && new T.Texture(photo.image)
    if (portrait) {
      portrait.flipY = false
      portrait.anisotropy = 4
      portrait.needsUpdate = true
    }
    const [head, maps, hair, room, office] = await Promise.all([
      createHead(photo ? 'nova' : name, photo),
      photo
        ? Promise.all([portrait, texture('hair')])
        : Promise.all([name, ...(male ? ['normal'] : ['skin', 'hair'])].map(texture)),
      male ? null : loadGeometry('nova-hair'),
      (this.room ||= roomTexture(HDRLoader)),
      (this.office ||= roomTexture(HDRLoader, 'office.hdr')),
    ])
    let grain, contour, incident
    let wrinkles
    function mipTexture({ rgba, w, h }) {
      const tex = new T.DataTexture(rgba, w, h)
      tex.generateMipmaps = true
      tex.magFilter = T.LinearFilter
      tex.minFilter = T.LinearMipmapLinearFilter
      tex.needsUpdate = true
      return tex
    }
    if (photo) {
      wrinkles = mipTexture(foldTile(photo, head.skin))
      maps.push(wrinkles)
      this.cartilage ||= mipTexture(pinnaTile())
    }
    if (photo) {
      grain = new T.DataTexture(photo.grain, tileSize, tileSize)
      grain.wrapS = grain.wrapT = T.RepeatWrapping
      grain.generateMipmaps = true
      grain.magFilter = T.LinearFilter
      grain.minFilter = T.LinearMipmapLinearFilter
      grain.needsUpdate = true
      contour = new T.DataTexture(photo.contours, photo.image.width, photo.image.height)
      contour.generateMipmaps = true
      contour.magFilter = T.LinearFilter
      contour.minFilter = T.LinearMipmapLinearFilter
      contour.needsUpdate = true
      incident = irradianceMap()
      maps.push(grain, contour, incident)
    }
    this.environments = { loft: room, office }
    this.u.room.value = room
    this.u.irradiance.value = room.userData.irradiance
    const actor = new T.Group(),
      parts = {}
    function add(kind, geo, mat) {
      const mesh = kind === 'wire' ? new T.LineSegments(geo, mat) : new T.Mesh(geo, mat)
      mesh.frustumCulled = false
      actor.add(mesh)
      parts[kind] = mesh
      return mesh
    }
    add(
      'skin',
      head.skin,
      material(
        'skin',
        this.u,
        photo
          ? {
              map: uniform(portrait),
              pores: uniform(grain),
              incident: uniform(incident),

              foldMapTex: uniform(wrinkles),
              pinnaMap: uniform(this.cartilage),
              contourMap: uniform(contour),
              photoScale: uniform(photo.pixelDensity || 2),
              browLift: uniform(photo.browLift || 0),
              longLocks: uniform(!!photo.hairMesh?.long),
              shading: uniform(new T.Vector4().fromArray(photo.shading || [1, 1, 1, 1])),
              complexion: uniform(new T.Vector3().fromArray(photo.complexion)),
              hairShadow: uniform(null),
              contactOffset: uniform(new Float32Array(62)),
            }
          : {
              map: uniform(maps[0]),
              relief: uniform(maps[1]),
              baseSkin: uniform(maps[1]),
            },
      ),
    )
    for (const key of ['eyes', 'mouth', 'brows']) add(key, head[key], material(key, this.u))
    if (photo) {
      const strand = parts.brows.material
      strand.defines.ARCH = 1
      strand.transparent = true
      strand.depthWrite = false
      strand.forceSinglePass = true
      parts.brows.renderOrder = 1
    }
    const lashMaterial = material('lashes', this.u)
    lashMaterial.transparent = true
    lashMaterial.forceSinglePass = true
    lashMaterial.depthWrite = false
    add('lashes', lashes(head.skin), lashMaterial).renderOrder = 1
    if (photo) {
      if (photo.hairMesh) {
        portraitHair(photo.hairMesh, maps, this.u, add, this.usePreview, head.skin)
        const travel = parts.roots.geometry.userData.contactOffset
        if (travel) parts.skin.material.uniforms.contactOffset.value.set(travel)
        parts.skin.material.uniforms.hairShadow.value = parts.matched.material.uniforms.matte.value
      }
      const reference = await createHead('nova')
      fitPonytail(hair, reference.skin, head.skin)
      parts.skin.material.defines.PORTRAIT = 1
      add('longHair', hair, material('hair', this.u, { map: uniform(maps[1]) }))
    }
    if (male || photo) {
      add('hair', groom(head.skin, false, this.usePreview), material('fiber', this.u))
      const facial = material('fiber', this.u)
      facial.defines.WHISKER = 1
      facial.transparent = true
      facial.depthWrite = false
      facial.forceSinglePass = true
      add(
        'beard',
        groom(
          head.skin,
          true,
          this.usePreview,
          photo?.fibers.beard,
          photo?.fibers.frost,
          photo?.fibers.outline,
          photo?.fibers.opening,
        ),
        facial,
      )
    } else add('hair', hair, material('hair', this.u, { map: uniform(maps[2]) }))
    add(
      'cloth',
      crewneck(head.skin, male),
      material('cloth', this.u, { longLocks: uniform(!!photo?.hairMesh?.long) }),
    )
    const shoulder = photo?.hairMesh?.long ? collarSurface() : null
    if (shoulder) {
      shoulder.fit(parts.cloth.geometry)
      maps.push(shoulder.texture)
    }
    if (parts.matched)
      for (const part of [parts.matched, parts.roots, parts.wisps])
        part.material.uniforms.garment = uniform(shoulder?.texture || null)
    const wire = material('wire', this.u)
    wire.transparent = true
    wire.depthWrite = false
    wire.fragmentShader = `uniform int mode; uniform float build; varying vec3 R,P; uniform vec3 section;
    void main(){
      if(R.y+158.+.58*(R.z+14.)<0.)discard;
      if(mode==2)gl_FragColor=vec4(.50,.74,.74,1.);
      else if(section.z>0.) {
        float x=(mat3(viewMatrix)*P).x;
        gl_FragColor=vec4(.015,.018,.023,.31*smoothstep(-3.,3.,x-section.x));
      }
      else gl_FragColor=vec4(.015,.018,.023,.266*(1.-smoothstep(1.08,1.86,build)));
    }`
    add('wire', head.wire, wire).renderOrder = 3
    parts.skin.material.polygonOffset = true
    parts.skin.material.polygonOffsetFactor = 1
    parts.skin.material.polygonOffsetUnits = 1
    actor.visible = false
    if (name === 'photo') this.disposePortrait()
    this.scene.add(actor)
    const scalpBuild = uniform(7)
    for (const part of [parts.hair, parts.longHair, parts.matched, parts.roots, parts.wisps])
      if (part) part.material.uniforms.build = scalpBuild
    const liveStrands = []
    if (this.usePreview) {
      for (const part of [parts.beard, parts.wisps]) {
        if (photo && part && !part.material.uniforms.longHair?.value) {
          chords(part.geometry, !!part.material.defines.WHISKER)
        }
        if (part) liveStrands.push({ part, full: part.material, preview: playFiber(part.material) })
      }
    }
    this.actors[name] = {
      liveStrands,
      scalpBuild,
      lite: this.usePreview && photo ? previewSkin(head.skin) : null,
      actor,
      parts,
      head,
      maps,
      shoulder,
      shadow: this.shadows.init(parts),
      fibers: photo?.fibers,
      pupilFit: photo?.pupilFit,
      sourceGaze: photo?.sourceGaze,
      oral: photo?.oral,
      photoLight: photo?.photoLight,
      sourceCamera: photo?.sourceCamera,
    }
    if (photo?.pixels) {
      if (deferLight) this.actors[name].pendingLight = photo
      else calibrateLight(this, name, photo, defaults)
    }
    return this.actors[name]
  }
  render(pose = {}, motion = {}, stage = 7, sourceCamera = null, thumbnail = false) {
    const { s, u, camera, view } = this
    const current = this.actors[s.actor]
    if (!current || this.gl.isContextLost()) return
    // Studio and Window use relit material throughout. Calibrate with
    // the source camera the first time Photo light actually needs it.
    if (current.pendingLight && s.light === 'Photo') {
      const photo = current.pendingLight
      current.pendingLight = null
      calibrateLight(this, s.actor, photo, defaults)
    }
    for (const a of Object.values(this.actors)) a.actor.visible = a === current
    const { parts } = current
    const build = motion.build ?? stage
    const wire = s.mode === 2 || build < 1.86
    if (motion.gridCut != null) u.section.value.set(motion.gridCut, motion.skinCut, 1)
    else u.section.value.set(0, 0, 0)
    parts.wire.visible = wire
    current.scalpBuild.value = motion.scalpBuild ?? build
    parts.hair.visible = s.hairOn && stage >= 5 && !wire && current.scalpBuild.value > 4
    if (parts.matched) {
      parts.roots.visible =
        parts.wisps.visible =
        parts.matched.visible =
          parts.hair.visible && s.style === 'Match photo'
      parts.hair.visible = parts.hair.visible && !parts.matched.visible
    }
    if (parts.longHair) {
      parts.longHair.visible = parts.hair.visible && s.style === 'Ponytail'
      parts.hair.visible = parts.hair.visible && !parts.longHair.visible
    }
    if (parts.beard) parts.beard.visible = s.beard && stage >= 5 && !wire
    parts.lashes.visible = stage >= 4 && !wire
    parts.brows.visible = stage >= 4 && !wire && !!parts.brows.geometry.index.count
    if (
      current.head.animate(s, pose, build, motion.y || 0, motion.lookY || 0, motion.lidFollow || 0)
    ) {
      parts.lashes.geometry.follow()
      parts.beard?.geometry.follow(this.live && this.usePreview)
    }
    // The shirt can be resized while the face is paused. Only re-fit the
    // hair bases if the underlying head geometry changed.
    const fit = [s.width, s.chin, s.nose, s.mouth, s.cheek, Math.min(1, build)].join()
    const resize = current.fit !== fit
    if (resize || current.shoulderWidth !== s.shoulderWidth) {
      parts.cloth.geometry.fit(s.shoulderWidth)
      current.shoulder?.fit(parts.cloth.geometry)
      current.shoulderWidth = s.shoulderWidth
      if (resize) {
        parts.hair.geometry.follow?.()
        parts.longHair?.geometry.follow()
        current.fit = fit
      }
    }
    if (current.pupilFit) u.pupilFit.value.fromArray(current.pupilFit)
    else u.pupilFit.value.set(.43, 0, 0)
    u.eyeCenter.value.copy(current.head.center)
    aperture(
      current.head.skin,
      current.head.center,
      u.lids.value,
      false,
      u.rimDepth.value,
      u.rimHeight.value,
    )
    const lids = u.lids.value
    // Central opening of each eye, in posed millimetres. A wink
    // changes one component independently of the other.
    u.lidGap.value.set(lids[64] - lids[65], lids[66] - lids[67])
    lipAperture(current.head.skin, u.lipEdges.value)
    u.lipDrive.value = s.actor === 'photo' ? Math.min(1, build) * (1 - (s.source || 0) / 100) : 0
    u.lidCompression.value.set(
      lidCompression(pose, '_l', u.lipDrive.value),
      lidCompression(pose, '_r', u.lipDrive.value),
    )
    u.sourceMouth.value = current.oral
      ? (current.oral.weight * Math.min(1, build) * (s.source || 0)) / 100
      : 0
    if (u.sourceMouth.value > 0) {
      u.returnTop.value.fromArray(current.oral.top)
      u.returnLower.value.fromArray(current.oral.lower)
    }
    const oral = current.head.skin.attributes.position
    u.lipFront.value = oral.getZ(12275)
    // Front underside of the fitted GNM mandible in the current expression.
    u.lowerChin.value.fromBufferAttribute(oral, 12345)
    // Distance from the upper lip to the cutting edge of the front incisors.
    u.lipExposure.value = oral.getY(12275) - 0.5 * (oral.getY(16297) + oral.getY(16464))
    u.stage.value = stage
    u.build.value = build
    u.furrow.value.set(pose.brow_lowerer_r || 0, pose.brow_lowerer_l || 0)
    u.fastLag.value.set(motion.fastX || 0, motion.fastY || 0, motion.fastZ || 0)
    u.slowLag.value.set(motion.slowX || 0, motion.slowY || 0, motion.slowZ || 0)
    u.inertia.value.set(motion.lagX || 0, motion.lagY || 0, motion.lagZ || 0)
    u.torso.value = (motion.yaw || 0) * rad * 0.18
    u.frameHeight.value = this.renderer.domElement.height
    u.quick.value = this.live && this.usePreview && !thumbnail
    u.hasGroom.value = !!parts.matched?.visible
    // Carry the continuous coverage to the skin under the strands.
    // hasGroom alone switches at the first visible strand.
    u.groomFill.value = u.hasGroom.value
      ? T.MathUtils.smoothstep(current.scalpBuild.value, 4, 4.95)
      : 0
    const cut = parts.matched?.material.uniforms
    u.cropEdge.value =
      u.hasGroom.value && !cut.longHair.value ? cut.shortness.value * (1 - cut.combed.value) : 0
    // The offscreen preview can share its alpha channel with the
    // opaque portion of the hair. Leave ordinary views and exports alone.
    u.curlCoverage.value = u.quick.value && u.cropEdge.value > .05 &&
      cut.combed.value < .7 && s.mode === 0 && (s.source || 0) < 90
    u.crown.value = s.crown
    u.hairline.value = s.hairline
    u.curls.value = parts.hair.visible && s.style === 'Curls'
    u.beard.value = s.beard && stage >= 5
    u.beardMatch.value = !!current.fibers?.beard
    u.beardSilver.value = current.fibers?.silver || 0
    u.male.value = s.actor === 'malik'
    u.mode.value = s.mode
    u.detail.value = (s.detail / 100) * T.MathUtils.clamp(build - 1, 0, 1)
    u.melanin.value = s.tone / 100
    u.shirt.value.fromArray(color(s.shirt).toArray())
    u.hair.value.fromArray(color(s.hair).toArray())
    u.iris.value.fromArray(color(s.iris).toArray())
    u.gray.value = s.gray / 100
    const lit = T.MathUtils.clamp(build - 6, 0, 1)
    const mix = (a, b) => T.MathUtils.lerp(a, b, lit)
    const look =
      s.light === 'Photo'
        ? [
            [0.098, 0.118, 0.135],
            [0.51, 0.556, 0.56],
            [1, 0.945, 0.9],
            [0.54, 0.56, 0.62],
            [0.94, 0.99, 1],
          ]
        : presets[s.light]
    u.bgA.value.fromArray(look[0])
    u.bgB.value.fromArray(look[1])
    const reveal = s.room === 'Window' && motion.build != null
    const el = mix(reveal ? 13 : 25, s.elevation) * rad,
      az = mix(reveal ? -16 : -40, s.azimuth) * rad
    u.keyDir.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
    u.keyColor.value
      .fromArray(look[2])
      .multiplyScalar(s.key * 0.015)
      .lerp(reveal ? new T.Vector3(0.87, 0.84, 0.815) : new T.Vector3(1.28, 1.27, 1.24), 1 - lit)
    u.fillColor.value
      .fromArray(look[3])
      .multiplyScalar(s.fill * 0.01)
      .lerp(reveal ? new T.Vector3(0.48, 0.46, 0.45) : new T.Vector3(0.34, 0.35, 0.36), 1 - lit)
    u.rimColor.value
      .fromArray(look[4])
      .multiplyScalar(s.rim * 0.01)
      .lerp(reveal ? new T.Vector3(0.071, 0.086, 0.099) : new T.Vector3(0.32, 0.35, 0.39), 1 - lit)
    u.exposure.value = s.exposure / 100
    const yaw = (view.yaw + (motion.orbit || 0)) * rad,
      pitch = (view.pitch + (motion.lift || 0)) * rad
    // Select the room material family before the first colored surface.
    // Radiance and the visible room still fade in together in stage seven.
    u.roomOn.value = s.loft && (stage === 7 || motion.gridCut != null)
    const office = s.loft && (s.room === 'Desk' || s.room === 'Window')
    const windowView = s.room === 'Window'
    const dome = office ? this.environments.office : this.environments.loft
    u.room.value = dome
    u.irradiance.value = dome.userData.irradiance
    const rotation = (s.environmentYaw + (office ? (windowView ? 179 : 189) : 0)) * rad
    u.roomTurn.value.set(Math.cos(rotation), Math.sin(rotation))
    // The panoramas have their own camera calibration. Apply it to
    // the recorded camera travel only. A manual orbit still turns the
    // room and the reflections by the same angle as the face.
    const track = office && !windowView && motion.orbit != null && s.motion === 'Studio take'
    const calibration = windowView ? 0.37 : 0.82
    const roomYaw = office ? (windowView ? 1.12 : 0.78) + (track ? 0.066 * motion.orbit : 0) : 0
    const roomPitch = office
      ? (windowView ? 0.26 : 0.14) + (track ? 0.077 * (motion.lift || 0) : 0)
      : 0
    u.pano.value.set(
      yaw + rotation + roomYaw * rad,
      pitch + roomPitch * rad,
      camera.aspect,
      s.blur / 100,
    )
    // Reserve space for tall styles throughout the whole reveal. Never
    // follow the moving flyaways, which would shake the framing. Keep
    // the manual and source cameras independent of this composition.
    const apex = parts.matched?.geometry.userData.crownHeight
    const allowance =
      office &&
      windowView &&
      motion.build != null &&
      s.hairOn &&
      s.style === 'Match photo' &&
      Number.isFinite(apex)
        ? T.MathUtils.clamp(apex + s.crown - 121, 0, 70)
        : 0
    const portrait = !!parts.longHair
    const nominal = portrait ? 35 : 27
    const lens = portraitLens(office, windowView, s.motion === 'Studio take', motion, nominal)
    let { fov } = lens
    const zoom =
      (view.zoom * lens.zoom * (motion.dolly || 1) * Math.min(1, camera.aspect * 1.42)) /
      (1 + allowance / 410)
    // Preserve the photographic perspective through the orbit. Zoom
    // optically at a fixed subject distance. The reference plane is
    // near the cheek surface, 65 mm in front of the rotation target.
    const distance = s.actor === 'photo' && !office && !thumbnail && !sourceCamera && view.distance
    if (distance) {
      const magnification = ((portrait ? 663 : 835) / zoom - 65) / (distance - 65)
      fov = (2 * Math.atan(Math.tan(fov * rad * 0.5) * magnification)) / rad
    }
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    // Off-axis projection leaves the camera pivot and gaze unchanged.
    const shift =
      motion.build != null && s.labels
        ? (0.12 + (motion.labelOffset || 0)) * T.MathUtils.smoothstep(camera.aspect, 1.1, 1.55)
        : (motion.offsetX || 0) / Math.max(1.05, camera.aspect)
    if (shift) camera.setViewOffset(camera.aspect, 1, -shift * camera.aspect, 0, camera.aspect, 1)
    else if (camera.view?.enabled) camera.clearViewOffset()
    // Compensate for the portrait focal length at the rotation pivot.
    const extent = 2 * Math.tan(0.5 * fov * rad)
    u.roomLens.value.set(
      office ? 2 * Math.tan(0.5 * (lens.room + calibration) * rad) : 1.12,
      office && motion.build != null ? shift : 0,
      office ? (windowView ? 2 : 1) : 0,
    )
    const focal = office ? (2 * Math.tan(0.5 * nominal * rad)) / extent : 1
    const dist = distance || ((portrait ? 663 : 835) * focal) / zoom
    const center = new T.Vector3(
      view.dx,
      -44 +
        Math.max(0, 1 - 1 / zoom) * 72 +
        view.dy +
        (motion.raise || 0) +
        0.806 * allowance +
        lens.rise,
      15,
    )
    camera.position
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(dist)
      .add(center)
    if (sourceCamera) {
      sourceCamera.matrix.decompose(camera.position, camera.quaternion, camera.scale)
      camera.fov = sourceCamera.fov
      camera.updateProjectionMatrix()
    } else camera.lookAt(center)
    const turn = new T.Euler(
      (s.tilt + (motion.pitch || 0)) * rad,
      (s.pan + (motion.yaw || 0)) * rad,
      (s.roll + (motion.roll || 0)) * rad,
      'YXZ',
    )
    u.turn.value.setFromMatrix4(new T.Matrix4().makeRotationFromEuler(turn))
    if (s.light === 'Photo' && current.photoLight) {
      const phi = current.photoLight.azimuth * rad,
        theta = current.photoLight.elevation * rad
      const source = new T.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.sin(theta),
        Math.cos(phi) * Math.cos(theta),
      )
      const angle = source.applyMatrix3(u.turn.value).dot(u.keyDir.value)
      u.incidentAmount.value = lit * T.MathUtils.smoothstep(angle, 0.26, 0.99)
    } else u.incidentAmount.value = 0
    const eye = camera.position
      .clone()
      .sub(new T.Vector3(0, 0, 84))
      .normalize()
      .applyMatrix3(u.turn.value.clone().transpose())
    const focus = s.contact ? (motion.focus ?? 1) : 0
    const fromPhoto =
      current.sourceGaze && !s.contact && s.motion !== 'Face video' && motion.build == null
        ? s.source / 100
        : 0
    // Weak vertical evidence is particularly sensitive to lid occlusion.
    // Downweight small offsets, retaining deliberate off-axis glances.
    const [xPhoto, yPhoto] = current.sourceGaze || [0, 0]
    const gx = fromPhoto * xPhoto * T.MathUtils.smoothstep(Math.abs(xPhoto), 0, 0.055)
    const gy = fromPhoto * yPhoto * T.MathUtils.smoothstep(Math.abs(yPhoto), 0.047, 0.17)
    eyeVector(
      u.gaze.value,
      gx + eye.x * focus + (motion.x || 0),
      gy + eye.y * focus + (motion.y || 0),
      motion,
      s.motion === 'Studio take',
    )
    u.breath.value = motion.breath || 0
    u.chestSlide.value = motion.chestSlide || 0
    u.shoulderRise.value = motion.shoulderRise || 0
    u.shoulderLean.value = motion.shoulderLean ?? 0.82 * Math.abs(u.shoulderRise.value)
    // Software playback and tiny browser tiles share a smaller fiber budget.
    // Reset draw ranges on every frame, including paused and exported views.
    for (const key of ['wisps', 'beard', 'hair']) {
      const part = parts[key]
      if (!part?.visible || !part.material.defines.FIBER) continue
      const g = part.geometry
      if (g.preview) {
        g.preview(this.live && this.usePreview)
        continue
      }
      const count =
        this.live && this.usePreview
          ? Math.floor(
              (g.index.count *
                (key === 'wisps' ? 0.19 : key === 'beard' && u.beardMatch.value ? 0.28 : 0.53)) /
                6,
            ) * 6
          : Infinity
      g.setDrawRange(0, count)
    }
    parts.matched?.geometry.preview?.(this.live && this.usePreview)
    this.shadows.render(this.renderer, current.shadow, u, !wire && s.key > 0)
    if (wire && s.mode === 0 && motion.gridCut != null && parts.skin.material.defines.PORTRAIT) {
      // At this point the colour wipe lies above the entire mesh. Keep
      // multisampling for the grid. Let the compiler discard the unused
      // pigment and reflection work in the unpainted model underneath.
      current.plaster ||= ['skin', 'eyes', 'mouth', 'cloth'].map((key) => {
        const part = parts[key]
        const full = part.material
        const cast = material(key, full.uniforms)
        cast.defines = { ...full.defines, PLASTER: 1 }
        cast.polygonOffset = full.polygonOffset
        cast.polygonOffsetFactor = full.polygonOffsetFactor
        cast.polygonOffsetUnits = full.polygonOffsetUnits
        return { part, full, cast }
      })
      try {
        for (const { part, cast } of current.plaster) part.material = cast
        this.renderer.render(this.scene, camera)
      } finally {
        for (const { part, full } of current.plaster) part.material = full
      }
    } else if (this.live && this.usePreview && !wire) {
      this.preview ||= softwarePreview(this.bg)
      const { liveStrands } = current
      const original = parts.skin.geometry
      // In room light an opaque crop may bypass the photographed
      // lighting and source-view paths altogether. Leave a margin at
      // the edges of the smoothstep ramps to allow for float rounding.
      const fullCap = parts.matched?.material
      const dense = parts.matched?.visible && fullCap?.defines.CURL_VOLUME &&
        u.roomOn.value && u.mode.value === 0 && u.incidentAmount.value === 0 &&
        u.gray.value > .074 && current.scalpBuild.value >= 7 &&
        Math.max(cut.shortness.value,cut.coilEvidence.value)*(1-cut.combed.value) > .862
      if (dense && !current.dense) {
        const fast = material('coiffure',fullCap.uniforms)
        fast.defines = { ...fullCap.defines, BUNDLE_ONLY: 1 }
        fast.transparent = fullCap.transparent
        fast.side = fullCap.side
        fast.depthWrite = fullCap.depthWrite
        current.dense = fast
        current.curlBlend = undefined
      }
      const mark = u.curlCoverage.value
      // Keep the RGB blend as usual. The shell writes transmittance,
      // then fine strands leave the marker intact. Cache blend states
      // on the actor, and restore these same materials after playback.
      if (mark && !current.curlBlend) {
        const shell = parts.matched.material
        const strands = liveStrands.find(x => x.part === parts.wisps)?.preview
        current.curlBlend = [shell, current.dense, strands].filter(Boolean).map(m => {
          const tagged = {
            blending: T.CustomBlending, blendEquation: T.AddEquation,
            blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor,
            blendEquationAlpha: T.AddEquation, blendSrcAlpha: T.ZeroFactor,
            blendDstAlpha: m === shell || m === current.dense ? T.OneMinusSrcAlphaFactor : T.OneFactor,
          }
          const normal = Object.fromEntries(Object.keys(tagged).map(k => [k, m[k]]))
          return { m, normal, tagged }
        })
      }
      try {
        if (!thumbnail && parts.skin.material.defines.PORTRAIT && s.mode === 0) {
          parts.skin.geometry = current.lite
        }
        if (dense) parts.matched.material = current.dense
        for (const { part, preview } of liveStrands) part.material = preview
        if (mark) for (const { m, tagged } of current.curlBlend) Object.assign(m, tagged)
        const preview = (surface) =>
          this.preview(this.renderer, this.scene, camera, thumbnail, surface, mark)
        const canvas = this.renderer.domElement
        if (
          parts.skin.geometry === current.lite &&
          parts.skin.visible &&
          canvas.width * canvas.height <= this.surfaceBudget
        ) {
          current.surface ||= skinPass(parts.skin.material, this.smoothEdges)
          if (current.surface.render(this.renderer, camera, parts.skin, preview)) return
          // Incomplete framebuffer. Release its attachments and stay
          // with the original shading path until the context changes.
          current.surface.dispose()
          current.surface = undefined
          this.surfaceBudget = 0
        }
        preview()
      } finally {
        if (mark) for (const { m, normal } of current.curlBlend) Object.assign(m, normal)
        if (dense) parts.matched.material = fullCap
        parts.skin.geometry = original
        for (const { part, full } of liveStrands) part.material = full
      }
    } else this.renderer.render(this.scene, camera)
  }
}
