import * as T from 'three'

// Project one light-space depth field for the rig, including the moving jaw,
// and the cutout of the fitted hair. All coordinates are in millimeters.
const span = 480
// Shadow receivers use a soft penumbra. Reuse the moving skin vertices,
// but collapse short edges in the light pass only. Use the same index
// buffer for the duration of a take to prevent changes between frames.
function lightMesh(skin) {
  const g = new T.BufferGeometry()
  for (const [name, attribute] of Object.entries(skin.attributes)) g.setAttribute(name, attribute)
  const p = skin.attributes.canonical || skin.attributes.rest
  const indices = skin.index.array
  const output = [],
    cells = new Map(),
    alias = new Int32Array(p.count).fill(-1)
  const snap = (i) => {
    if (alias[i] >= 0) return alias[i]
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const near = Math.abs(x) < 52 && y > -79 && y < 19 && z > 59
    const d = near ? 3.2 : 6
    const cell =
      Math.round(x / d) +
      512 * (Math.round(y / d) + 512 * Math.round(z / d)) +
      (near ? 1073741824 : 0)
    if (!cells.has(cell)) cells.set(cell, i)
    return (alias[i] = cells.get(cell))
  }
  for (let k = 0; k < indices.length; k += 3) {
    const a = snap(indices[k]),
      b = snap(indices[k + 1]),
      c = snap(indices[k + 2])
    if (a !== b && a !== c && b !== c) output.push(a, b, c)
  }
  g.setIndex(output)
  return g
}

export class PortraitShadow {
  constructor(uniforms) {
    const size = 512
    this.camera = new T.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 1, 1 + span)
    this.focus = new T.Vector3(0, -47, 6)
    this.target = new T.WebGLRenderTarget(size, size, {
      depthTexture: new T.DepthTexture(size, size),
    })
    this.transform = new T.Matrix4()
    uniforms.keySpace = { value: this.transform }
    uniforms.keyDepth = { value: this.target.depthTexture }
    uniforms.castAmount = { value: 0 }
  }
  init(parts) {
    const scene = new T.Scene()
    const casters = []
    for (const part of [parts.skin, parts.matched]) {
      if (!part) continue
      const source = part.material
      const mat = new T.ShaderMaterial({
        vertexShader: source.vertexShader,
        defines: { ...source.defines },
        uniforms: source.uniforms,
        colorWrite: false,
        side: T.DoubleSide,
        fragmentShader: `
        varying vec3 R;
        #ifdef COIFFURE
          uniform sampler2D matte;
          uniform bool longHair;
          uniform vec2 trim;
          varying vec2 vUv;
          varying float viewSide;
        #endif
        void main(){
          #ifdef COIFFURE
          float border=-56.+74.*smoothstep(-83.,-8.,R.z)-12.*smoothstep(10.,32.,R.z)+28.*smoothstep(29.,68.,R.z);
          float shorter=mix(trim.x,trim.y,smoothstep(-54.,54.,R.x))*(1.-0.29*(1.-smoothstep(-68.,6.,R.z)));
          float rear=longHair?1.-smoothstep(189.,261.,-R.y+shorter):smoothstep(-9.,10.,R.y-border);
          float front=texture2D(matte,vUv).r;
          if(longHair){
            front=max(front,smoothstep(39.,64.,abs(R.x))*smoothstep(85.,127.,-R.y));
            float towardFace=smoothstep(23.,65.,R.z)*(1.-smoothstep(37.,56.,abs(R.x)));
            front*=1.-towardFace*smoothstep(74.,129.,-R.y);
            float tips=-R.y+shorter+smoothstep(21.,78.,shorter)*(11.-30.*smoothstep(72.,115.,abs(R.x)));
            front*=1.-smoothstep(184.+min(12.,shorter*.2),253.-min(12.,shorter*.2),tips);
            float separation=1.-.61*(1.-smoothstep(.012,.287,abs(viewSide)))*smoothstep(126.,229.,-R.y+10.);
            front*=separation;
            rear*=separation;
          }
          if(max(rear*(1.-smoothstep(.29,.63,viewSide)),front*smoothstep(-.12,.05,viewSide))<.57) discard;
          #else
          if(R.y+158.+.58*(R.z+14.)<0.) discard;
          #endif
          gl_FragColor=vec4(1.);
        }`,
      })
      const caster = new T.Mesh(part.geometry, mat)
      caster.frustumCulled = false
      scene.add(caster)
      casters.push({ caster, part, reduced: null })
    }
    return {
      scene,
      casters,
      dispose() {
        for (const { caster, reduced } of casters) {
          caster.material.dispose()
          reduced?.dispose()
        }
      },
    }
  }
  render(renderer, model, uniforms, enabled) {
    const { camera, focus, transform, target } = this
    uniforms.castAmount.value = enabled ? 1 : 0
    if (!enabled) return
    camera.position.copy(focus).addScaledVector(uniforms.keyDir.value, span / 2 + 1)
    camera.lookAt(focus)
    camera.updateMatrixWorld()
    transform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    for (const item of model.casters) {
      const { caster, part } = item
      caster.visible =
        part.visible &&
        (part.material.defines.SKIN ||
          (part.material.uniforms.build ?? uniforms.build).value >= 4.55)
      caster.geometry = part.geometry
      if (uniforms.quick.value && part.material.defines.SKIN && part.material.defines.PORTRAIT) {
        item.reduced ||= lightMesh(part.geometry)
        caster.geometry = item.reduced
      }
    }
    const saved = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(target)
      renderer.render(model.scene, camera)
    } finally {
      renderer.setRenderTarget(saved)
    }
  }
}
