import * as T from 'three'

// The room is a distant panorama with two calibrated crops. The portrait
// camera approaches a finite subject, so its perspective changes with the
// focal length. Keep the room crop fixed during lens changes and dollies.
export function portraitLens(office, windowView, take, motion, nominal) {
  const room = windowView ? 29 : 24
  if (!office) return { room: nominal, fov: nominal, zoom: 1, rise: 0 }
  if (windowView && motion.build != null) return { room, fov: 37, zoom: 0.983, rise: 1.83 }
  if (take && motion.orbit != null) return { room, fov: 33, zoom: 0.97, rise: 0.2 }
  return { room, fov: room, zoom: 1, rise: 0 }
}

// Recover the camera orbit around the editor's resting target. Keep a
// comfortable head-and-shoulders framing even for a very tight input crop.
export function fittedOrbit(camera) {
  const view = { yaw: 0, pitch: 2, zoom: 1.025, dx: 0, dy: 1, distance: 0 }
  if (!camera) return { view, roll: 0 }
  const a = camera.matrix.elements
  const x = a[12],
    // Split the vertical offset between eye level and the lower editor
    // pivot so the larger framing does not force a downward look.
    y = a[13] + 22,
    z = a[14] - 15
  const degrees = 180 / Math.PI
  const limit = (v, n) => Math.max(-n, Math.min(n, v))
  view.yaw = limit(degrees * Math.atan2(x, z), 38)
  view.pitch = limit(degrees * Math.atan2(y, Math.hypot(x, z)), 23)
  view.distance = Math.max(425, Math.min(1080, Math.hypot(x, y, z)))
  return { view, roll: Math.round(limit(degrees * Math.atan2(a[4], a[5]), 16)) }
}

// Software rasterizers pay the multisampling cost on every lit surface.
// Use a single sample for playback and suppress isolated high-contrast
// pixels in the final pass. Paused views and exports bypass this path.
export function softwarePreview(backdrop, cacheRoom = true) {
  // The room depends on camera orientation and the lighting preset.
  // Reuse this pass only while that view is stationary. Mesh shading,
  // reflections, shadows and all motion are still evaluated every frame.
  // The projection of the defocused office is band-limited. Sample
  // the panorama at half resolution while playing. This does not affect
  // the light probe or any samples on the head, hair and clothing.
  const room = new T.WebGLRenderTarget(1, 1, { samples: 0, depthBuffer: false })
  const copy = new T.ShaderMaterial({
    uniforms: { image: { value: room.texture } },
    depthTest: false,
    depthWrite: false,
    vertexShader: backdrop.material.vertexShader,
    fragmentShader: `uniform sampler2D image;
      varying vec2 st;
      void main(){gl_FragColor=texture2D(image,st);}`,
  })
  let previous, cached, connected
  function reset() {
    previous = cached = undefined
  }
  function stationary(renderer, view) {
    const u = backdrop.material.uniforms
    if (!u.roomOn.value || !backdrop.visible || !u.room.value) {
      reset()
      return false
    }
    const canvas = renderer.domElement
    const signature = [
      canvas.width,
      canvas.height,
      u.room.value.uuid,
      u.room.value.version,
      ...u.pano.value.toArray(),
      ...u.roomLens.value.toArray(),
      ...u.bgA.value.toArray(),
      ...u.bgB.value.toArray(),
      u.exposure.value,
      u.build.value,
    ].join(',')
    if (signature === cached) return true
    const half = u.roomLens.value.z > 0.5 && u.pano.value.w >= 0.24 && canvas.height >= 320
    if (!half && signature !== previous) {
      previous = signature
      return false
    }
    const scale = half ? 0.5 : 1
    room.setSize(Math.ceil(canvas.width * scale), Math.ceil(canvas.height * scale))
    renderer.setRenderTarget(room)
    renderer.render(backdrop, view)
    cached = signature
    return true
  }
  const target = new T.WebGLRenderTarget(1, 1, { samples: 0 })
  const scene = new T.Scene()
  const camera = new T.Camera()
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { frame: { value: target.texture }, depthFrame: { value: null }, outline: { value: false }, filterCurls: { value: false }, tile: { value: false } },
      depthTest: false,
      depthWrite: false,
      vertexShader: `void main(){gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `uniform sampler2D frame;
    uniform bool tile,outline,filterCurls;
    uniform highp sampler2D depthFrame;
    float emptyAt(ivec2 p,ivec2 hi){
      return step(.999999,texelFetch(depthFrame,clamp(p,ivec2(0),hi),0).r);
    }
    vec3 colorAt(ivec2 p,ivec2 hi){
      return texelFetch(frame,clamp(p,ivec2(0),hi),0).rgb;
    }
    void main(){
      ivec2 id=ivec2(gl_FragCoord.xy);
      // Tiny expression and light tiles use four real subpixel samples.
      // Preserve coverage at the silhouette, even on transparent tiles.
      if(tile){
        gl_FragColor=.25*(texelFetch(frame,id*2,0)+texelFetch(frame,id*2+ivec2(1,0),0)+
          texelFetch(frame,id*2+ivec2(0,1),0)+texelFetch(frame,id*2+ivec2(1),0));
        return;
      }
      ivec2 hi=textureSize(frame,0)-1;
      vec4 pixel=texelFetch(frame,id,0);
      vec3 mid=pixel.rgb;
      vec4 sampleA=texelFetch(frame,min(hi,id+ivec2(1,0)),0); vec3 a=sampleA.rgb;
      vec4 sampleB=texelFetch(frame,min(hi,id+ivec2(0,1)),0); vec3 b=sampleB.rgb;
      vec4 sampleC=texelFetch(frame,max(ivec2(0),id-ivec2(1,0)),0); vec3 c=sampleC.rgb;
      vec4 sampleD=texelFetch(frame,max(ivec2(0),id-ivec2(0,1)),0); vec3 d=sampleD.rgb;
      vec3 mean=.25*(a+b+c+d);
      vec3 spread=abs(mid-mean);
      float amount=smoothstep(.067,.31,dot(spread,vec3(.29,.59,.12)));
      vec3 result=mix(mid,mean,.1+.69*amount);
      // The opaque lid and cornea encode proximity to the rim in the
      // software target. Use the same four taps with a stronger weight
      // along the horizontal. Restore opaque output before presentation.
      // Lid attenuation lives in the upper 70% when tagging hair.
      float lid=filterCurls?clamp((1.-pixel.a)/.7,0.,1.):1.-pixel.a;
      vec3 horizontal=(a+c+2.*mid)*.25;
      result=mix(result,mix(mean,horizontal,.48),lid*.94);
      if (filterCurls && pixel.a<.295) {
        // Remove isolated one-pixel highlights while keeping the
        // contrast across groups of strands. Preserve a uniform field.
        vec3 farMean=.25*(colorAt(id+ivec2(2,0),hi)+colorAt(id-ivec2(2,0),hi)
                          +colorAt(id+ivec2(0,2),hi)+colorAt(id-ivec2(0,2),hi));
        vec3 band=mid+0.65*(mean-mid)-0.3*(farMean-mid);
        float deep=1.-smoothstep(.04,.295,pixel.a);
        float resolve=0.58;
        result=mix(result,mix(mix(mid,mean,.1+.69*amount),band,resolve),deep);
      }

      // A partially covered hair can share the same transmittance
      // as the rim of the eyelid. Look for an opaque bundle within
      // a few pixels before restoring contrast to the visible tip.
      if (filterCurls && pixel.a < .998) {
        vec2 scale=1./vec2(hi+1);
        vec2 centre=gl_FragCoord.xy*scale;
        vec4 east=texture2D(frame,centre+scale*vec2(2.5,.5));
        vec4 west=texture2D(frame,centre-scale*vec2(2.5,.5));
        vec4 north=texture2D(frame,centre+scale*vec2(-.5,2.5));
        vec4 south=texture2D(frame,centre-scale*vec2(-.5,2.5));
        float covered=min(pixel.a,min(min(east.a,west.a),min(north.a,south.a)));
        float marked=1.-smoothstep(.055,.285,covered);
        float tip=smoothstep(.02,.39,pixel.a);
        vec3 low=.25*(east.rgb+west.rgb+north.rgb+south.rgb);
        vec3 detail=.69*mid+.31*mean-low;
        result=mix(result,mid,marked*tip*0.37);
        result+=marked*mix(0.026,0.15,tip)*clamp(detail,vec3(-.21),vec3(.21));

        // Estimate the diffuse surround with the coverage samples already
        // used for tip detail. A sample across the edge of the cap must
        // not turn into the reference white of the neighboring curls.
        if (pixel.a<.26) {
          vec4 coverage=vec4(east.a,west.a,north.a,south.a);
          vec4 w=max(vec4(0.),1.-1.65*coverage);
          vec3 bundle=.46*mid+.54*mean;
          vec3 avg=(bundle*.5+mat4x3(east.rgb,west.rgb,north.rgb,south.rgb)*w)/(.5+dot(w,vec4(1.)));
          vec3 Y=vec3(.268,.622,.11);
          float density=1.-smoothstep(.03,.26,pixel.a);
          float y=dot(avg,Y);
          // Attenuate near isolated hairs. Their backdrop can be
          // much brighter than the neighboring material.
          float exposure=max(max(coverage.x,coverage.y),max(coverage.z,coverage.w));
          float interior=1.-smoothstep(.19,.83,exposure);
          float strength=interior*density*smoothstep(.16,.31,y);
          float diffuse=dot(bundle-avg,Y);
          float filament=dot(mid-mean,Y);
          // Roll off single hot reflections, keeping fine variation
          // on the wider bank of hairs. Fade out on dark material.
          float light=0.021-0.104*smoothstep(.009,0.132,abs(diffuse+0.008));
          result+=strength*(light+0.126*filament);
        }
      }
      // A large color change can be a real strand or an eyelid. Use
      // the far plane to detect transitions into the distant room.
      if(outline){
        float sky=emptyAt(id,hi);
        float nearSky=emptyAt(id+ivec2(1,0),hi)+emptyAt(id+ivec2(0,1),hi)
           +emptyAt(id-ivec2(1,0),hi)+emptyAt(id-ivec2(0,1),hi);
        float crossings=abs(nearSky-4.*sky);
        if(crossings>.5){
          vec3 diagonal=colorAt(id+ivec2(1,1),hi)+colorAt(id+ivec2(1,-1),hi)
             +colorAt(id+ivec2(-1,1),hi)+colorAt(id-ivec2(1,1),hi);
          vec3 footprint=.25*mid+.5*mean+.0625*diagonal;
          float span=length(a-c)+length(b-d);
          // A fine dark curve in front of a large bright source
          // has more energy above the sampling limit. Integrate
          // more strongly there, preserving lower contrast hairs.
          vec3 L=vec3(.25,.64,.11);
          float peak=max(dot(mid,L),max(max(dot(a,L),dot(b,L)),max(dot(c,L),dot(d,L))));
          float gain=(0.96)*(.09+.83*smoothstep(.61,.965,peak));
          result=mix(result,footprint,gain*smoothstep(.14,.90,span));
        }
      }

      if(filterCurls && outline){
        vec4 hints=vec4(sampleA.a,sampleB.a,sampleC.a,sampleD.a);
        float dense=min(pixel.a,min(min(hints.x,hints.y),min(hints.z,hints.w)));
        float thin=max(pixel.a,max(max(hints.x,hints.y),max(hints.z,hints.w)));
        float transition=(1.-smoothstep(.05,.29,dense))*smoothstep(.04,0.49,thin);
        if(transition>.0){
          vec3 rms=sqrt(.38*mid*mid+.155*(a*a+b*b+c*c+d*d));

          // Blend coverage crossings in approximately linear light.
          result=mix(result,rms,transition*0.95);
        }

        if(dense<.28){
          // Gather transmittance, including hair that is nearly opaque
          // in the immediate neighborhood of the center sample.
          vec2 du=1./vec2(hi+1);
          vec2 at=gl_FragCoord.xy*du;
          vec4 ne=texture2D(frame,at+du*vec2(1.5,1.5));
          vec4 nw=texture2D(frame,at+du*vec2(-1.5,1.5));
          vec4 se=texture2D(frame,at+du*vec2(1.5,-1.5));
          vec4 sw=texture2D(frame,at+du*vec2(-1.5,-1.5));
          vec4 i=texture2D(frame,at+du*vec2(4.5,0.));
          vec4 j=texture2D(frame,at+du*vec2(0.,4.5));
          vec4 k=texture2D(frame,at-du*vec2(4.5,0.));
          vec4 l=texture2D(frame,at-du*vec2(0.,4.5));
          float hair=min(min(ne.a,nw.a),min(se.a,sw.a));
          float farAir=max(max(i.a,j.a),max(k.a,l.a));
          float air=max(max(max(ne.a,nw.a),max(se.a,sw.a)),thin);
          float apert=max(smoothstep(.05,.73,air),smoothstep(.06,.78,farAir));
          float region=1.-smoothstep(.085,.278,min(dense,hair));
          if(region>0.){
            vec3 Y=vec3(.25,.65,.1);
            vec3 ring=.25*(ne+nw+se+sw).rgb;
            vec3 diagonal=.25*(colorAt(id+ivec2(1,1),hi)+colorAt(id+ivec2(1,-1),hi)
               +colorAt(id+ivec2(-1,1),hi)+colorAt(id-ivec2(1,1),hi));
            vec3 wide=.25*mid+.50*mean+.25*diagonal;
            vec3 filtered=wide+0.155*(wide-ring);
            float sky=max(max(dot(i.rgb,Y),dot(j.rgb,Y)),max(dot(k.rgb,Y),dot(l.rgb,Y)));
            float lamp=max(max(dot(ne.rgb,Y),dot(nw.rgb,Y)),max(dot(se.rgb,Y),dot(sw.rgb,Y)));
            float high=max(lamp,sky);
            float light=smoothstep(0.51,0.88,high);
            // A bright background increases contrast across partial coverage.
            float risk=light*mix(apert,1.,.17);
            result=mix(result,filtered,region*risk*0.92);
          }
        }
      }
      gl_FragColor=vec4(result,1.);
    }`,
    }),
  )
  quad.frustumCulled = false
  scene.add(quad)
  return (renderer, world, view, thumbnail = false, surface = null, filterCurls = false) => {
    const canvas = renderer.domElement
    if (!connected) {
      canvas.addEventListener('webglcontextlost', () => {
        reset()
        room.dispose()
        target.dispose()
        copy.dispose()
        quad.geometry.dispose()
        quad.material.dispose()
      })
      connected = true
    }
    const scale = thumbnail ? 2 : 1
    const dest = surface || target
    dest.setSize(scale * canvas.width, scale * canvas.height)
    quad.material.uniforms.frame.value = dest.texture
    // The opaque prepass keeps scene depth alive through transparent hair.
    // Ordinary single-sample targets and thumbnails use the original resolve.
    quad.material.uniforms.depthFrame.value = surface?.depthTexture || null
    quad.material.uniforms.outline.value = !!surface?.depthTexture && !thumbnail
    const clear = renderer.autoClearDepth
    quad.material.uniforms.tile.value = thumbnail
    quad.material.uniforms.filterCurls.value = filterCurls
    const original = renderer.getRenderTarget()
    const material = backdrop.material
    try {
      if (!thumbnail && cacheRoom && stationary(renderer, view)) backdrop.material = copy
      renderer.setRenderTarget(dest)
      if (surface) renderer.autoClearDepth = surface.samples > 0
      renderer.render(world, view)
    } finally {
      renderer.autoClearDepth = clear
      backdrop.material = material
      renderer.setRenderTarget(original)
    }
    renderer.render(scene, camera)
  }
}

// Compute a fixed index set for software playback. All vertex attributes
// still come from the fully animated head. Keep the lip and eyelid rims
// and avoid joining tissue across a crease or across an open seam.
export function previewSkin(g) {
  const pos = g.attributes.canonical
  const n = pos.count
  const uv = g.attributes.front
  const weight = new Float32Array(n)
  const xyz = new Array(n),
    fit = new Array(n)
  for (let i = 0; i < n; i++) {
    const p = (xyz[i] = new T.Vector3().fromBufferAttribute(pos, i))
    fit[i] = new T.Vector3().fromBufferAttribute(g.attributes.rest, i)
    const x = Math.abs(p.x),
      y = p.y,
      z = p.z
    // A smile raises the cheek into the lower lid and wraps the
    // nostril around the upper lip. Preserve the whole supporting area.
    const mobile = z > 35 && x < 60 && y > -129 && y < 19
    // Long edges can buckle where the jaw meets the neck.
    const hinge = y < -44 && y > -134 && z > -18 && z < 68
    const ear = g.attributes.earRegion?.getX(i)
    weight[i] = mobile || hinge ? 0 : ear ? 2.32 : z > 75 && y < 42 ? 3.55 : 7.3
  }
  let ix = g.index.array
  const p = new T.Vector3(),
    q = p.clone(),
    cross = q.clone(),
    after = q.clone()
  function normal(i, j, k, dir, coordinates) {
    p.subVectors(coordinates[j], coordinates[i])
    q.subVectors(coordinates[k], coordinates[i])
    return dir.crossVectors(p, q)
  }
  for (let pass = 0; pass < 4; pass++) {
    const star = Array.from({ length: n }, () => [])
    const neighbors = Array.from({ length: n }, () => new Set())
    const candidates = []
    for (let k = 0; k < ix.length; k += 3) {
      for (let d = 0; d < 3; d++) {
        const i = ix[k + d],
          j = ix[k + ((d + 1) % 3)]
        star[i].push(k)
        neighbors[i].add(j)
        neighbors[j].add(i)
        if (i >= j || !weight[i] || !weight[j]) continue
        const cost = xyz[i].distanceToSquared(xyz[j]) / Math.min(weight[i], weight[j]) ** 2
        if (cost <= 1) candidates.push({ i, j, cost })
      }
    }
    candidates.sort((a, b) => a.cost - b.cost)
    const locked = new Uint8Array(n),
      moved = new Map()
    for (let { i, j } of candidates) {
      if (locked[i] || locked[j]) continue
      if (star[i].length !== neighbors[i].size || star[j].length !== neighbors[j].size) continue
      if (star[j].length < star[i].length) [i, j] = [j, i]
      if (uv && Math.abs(uv.getZ(i) - uv.getZ(j)) > 0.3) continue
      let common = 0
      for (const k of neighbors[i]) if (neighbors[j].has(k)) common++
      if (common !== 2) continue
      let ok = true
      for (const k of star[i]) {
        const a = ix[k],
          b = ix[k + 1],
          c = ix[k + 2]
        if (a === j || b === j || c === j) continue
        for (const points of [xyz, fit]) {
          normal(a, b, c, cross, points)
          normal(a === i ? j : a, b === i ? j : b, c === i ? j : c, after, points)
          if (
            after.dot(cross) < 0.92 * after.length() * cross.length() ||
            after.lengthSq() < 0.12 * cross.lengthSq()
          ) {
            ok = false
            break
          }
        }
        if (!ok) break
      }
      if (!ok) continue
      moved.set(i, j)
      for (const k of neighbors[i]) locked[k] = 1
      locked[i] = locked[j] = 1
    }
    if (!moved.size) break
    const indices = []
    for (let k = 0; k < ix.length; k += 3) {
      const a = moved.get(ix[k]) ?? ix[k],
        b = moved.get(ix[k + 1]) ?? ix[k + 1],
        c = moved.get(ix[k + 2]) ?? ix[k + 2]
      if (a !== b && b !== c && a !== c) indices.push(a, b, c)
    }
    ix = indices
  }
  const mesh = new T.BufferGeometry()
  for (const [k, v] of Object.entries(g.attributes)) mesh.setAttribute(k, v)
  mesh.setIndex(ix)
  return mesh
}
