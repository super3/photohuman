import * as T from 'three'

// Thirty-two channels describe the closest skin surface at each pixel.
// Use fixed precision for the photo coordinates, which can come from
// photographs with thousands of texels across the forehead.
const captureFragment = `
      uniform sampler2D pinnaMap,map;
      uint level(vec2 uv){
        vec2 pt=uv*vec2(textureSize(map,0));
        vec2 x=dFdx(pt),y=dFdy(pt);
        float area=max(dot(x,x),dot(y,y));
        return uint(clamp(10.*log2(max(1.,area))+.5,0.,255.));
      }
      in vec2 vUv;
      in vec3 P,N,R,sampleA,sampleB,sourceLight,pinnaCoord;
      in vec4 foldCoord;
      in float occ,localSilver,whiskerCover,roots,ear;
      layout(location=0) out uvec4 group0;
      layout(location=1) out uvec4 group1;
      layout(location=2) out uvec4 group2;
      layout(location=3) out uvec4 group3;
      uvec4 encodeSurface(vec4 a, vec4 b) {
        return uvec4(packHalf2x16(a.xy),packHalf2x16(a.zw),packHalf2x16(b.xy),packHalf2x16(b.zw));
      }
      void main(){
        group0=encodeSurface(vec4(P,occ),vec4(R,localSilver));
        group1=encodeSurface(vec4(N,whiskerCover),vec4(sourceLight,roots));
        group2.w=packHalf2x16(vec2(sampleB.z,vUv.x));
        uvec2 weights=uvec2(clamp(vec2(sampleA.z,ear),0.,1.)*255.+.5);
        group2.y=weights.x|(weights.y<<8u)|(level(sampleA.xy)<<16u)|(level(sampleB.xy)<<24u);
        group2.x=packUnorm2x16(.5*sampleA.xy+.25);
        group2.z=packUnorm2x16(.5*sampleB.xy+.25);
        group3=encodeSurface(vec4(pinnaCoord,vUv.y),foldCoord);
        // In the ear the lid parameters are zero. Reuse this space
        // to keep the normal change from folds in this triangle only.
        vec3 shell=texture(pinnaMap,pinnaCoord.xy).rgb;
        float mask=ear*smoothstep(.0,.68,pinnaCoord.z);
        float relief=11.42*(shell.r-.502)*mask;
        vec3 px=dFdx(P),py=dFdy(P);
        float rx=dFdx(relief),ry=dFdy(relief);
        if(R.y + 158. + .58*(R.z + 14.) < -3.) discard;
        if(ear>.0001){
          vec3 n=normalize(N);
          vec3 dx=cross(py,n),dy=cross(n,px);
          float det=dot(px,dx);
          vec3 grad=(dx*rx+dy*ry)*sign(det)/max(.005,abs(det));
          grad*=min(1.04,1.14/max(.001,length(grad)));
          uvec4 lobe=uvec4(clamp(vec4(sampleB.z,mask,shell.gb*mask),0.,1.)*255.+.5);
          group2.w=lobe.x|(lobe.y<<8u)|(lobe.z<<16u)|(lobe.w<<24u);
          uvec3 g=uvec3(clamp(grad*440.+512.5,0.,1023.));
          group3.y=0x80000000u|g.x|(g.y<<10u)|(g.z<<20u);
        }
      }
    `

// Shared with the forward shader. This code is only enabled on the
// screen rectangle that covers the nearest samples of the moving skin.
export const surfaceReader = `
      vec3 storedNormal,storedShell;
      // Keep implicit filtering inside a chart. Near a discontinuity
      // only the camera footprint measured on this triangle is usable.
      vec3 surfaceSample(sampler2D inputMap, vec2 uv, float original) {
        vec2 px=uv*vec2(textureSize(inputMap,0));
        vec2 x=dFdx(px),y=dFdy(px);
        vec3 c=texture(inputMap,uv).rgb;
        float area=max(dot(x,x),dot(y,y));
        if(area>2.4*exp2(2.*original))c=textureLod(inputMap,uv,original).rgb;
        return c;
      }
      uniform highp usampler2D layer0,layer1,layer2,layer3;
      vec4 decodeSurface(uvec2 pair) {
        return vec4(unpackHalf2x16(pair.x),unpackHalf2x16(pair.y));
      }

    float mipPrimary,mipMirror;
    void readSurface(){
      ivec2 pt=ivec2(gl_FragCoord.xy);
      uvec4 pack0=texelFetch(layer0,pt,0);
      // A pixel can hit the boundary on a subset of samples even if its
      // centre missed. Recover the nearest visible surface from a neighbour.
      if (all(equal(pack0,uvec4(0u)))) {
        const ivec2 taps[8]=ivec2[8](ivec2(1,0),ivec2(0,1),ivec2(-1,0),ivec2(0,-1),
          ivec2(1,1),ivec2(-1,1),ivec2(-1,-1),ivec2(1,-1));
        for(int i=0;i<8;i++) {
          ivec2 t=clamp(pt+taps[i],ivec2(0),textureSize(layer0,0)-1);
          uvec4 nearby=texelFetch(layer0,t,0);
          if(any(notEqual(nearby,uvec4(0u)))){pt=t; pack0=nearby;break;}
        }
      }
      uvec4 pack1=texelFetch(layer1,pt,0);
      uvec4 pack2=texelFetch(layer2,pt,0);
      uvec4 pack3=texelFetch(layer3,pt,0);
      vec4 aa=decodeSurface(pack0.xy),bb=decodeSurface(pack0.zw);
      vec4 cc=decodeSurface(pack1.xy),dd=decodeSurface(pack1.zw);

      P=aa.xyz;occ=aa.w;R=bb.xyz;localSilver=bb.w;
      N=cc.xyz;whiskerCover=cc.w; sourceLight=dd.xyz;roots=dd.w;

      mipPrimary=float((pack2.y>>16u)&255u)*.05;
      mipMirror=float(pack2.y>>24u)*.05;
      sampleA.z=float(pack2.y&255u)/255.;
      ear=float((pack2.y>>8u)&255u)/255.;
      sampleA.xy=2.*unpackUnorm2x16(pack2.x)-.5;
      sampleB.xy=2.*unpackUnorm2x16(pack2.z)-.5;
      pinnaCoord.xy=unpackHalf2x16(pack3.x);
      foldCoord=decodeSurface(pack3.zw);
      storedNormal=vec3(0.);storedShell=vec3(0.);
      if((pack3.y & 0x80000000u)!=0u){
        uint g=pack3.y;
        storedNormal=(vec3(uvec3(g,g>>10u,g>>20u)&uvec3(1023u))-512.)/440.;
        uint l=pack2.w;
        storedShell=vec3(uvec3(l>>8u,l>>16u,l>>24u)&uvec3(255u))/255.;
        vUv=vec2(0.);
        sampleB.z=float(l&255u)/255.;
        pinnaCoord.z=0.;
      }else{
        vec2 uvX=unpackHalf2x16(pack2.w),uvY=unpackHalf2x16(pack3.y);
        sampleB.z=uvX.x;
        pinnaCoord.z=uvY.x;
        vUv=vec2(uvX.y,uvY.y);
      }
    }
`

// On a CPU rasterizer, wide lighting programs can run on every lane
// of many partially covered pixel quads. Resolve coverage before lighting.
// Keep the extra attachments within 48 MiB, including the shared depth
// and presentation target. Larger outputs still use forward rendering.
export function surfaceCapacity(gl, smooth = true) {
  if (
    gl.getParameter(gl.MAX_DRAW_BUFFERS) < 4 ||
    gl.getParameter(gl.MAX_COLOR_ATTACHMENTS) < 4 ||
    gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) < 16
  )
    return 0
  return Math.floor(smooth ? (48 * 1024 * 1024) / 112 : (40 * 1024 * 1024) / 72)
}

export function skinPass(source, smooth = true) {
  const buffer = new T.WebGLRenderTarget(1, 1, {
    count: 4,
    format: T.RGBAIntegerFormat,
    type: T.UnsignedIntType,
    magFilter: T.NearestFilter,
    minFilter: T.NearestFilter,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  const visible = new T.WebGLRenderTarget(1, 1, smooth ? {
    samples: 4, depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType)
  } : { depthTexture: buffer.depthTexture })
  // Record coverage with the original moving mesh. A separate depth
  // attachment leaves the four integer buffers single sampled.
  const depth = new T.ShaderMaterial({
    vertexShader: source.vertexShader,
    defines: { ...source.defines },
    uniforms: source.uniforms,
    fragmentShader: 'varying vec3 R; void main(){if(R.y+158.+.58*(R.z+14.) < -3.) discard; gl_FragColor=vec4(1.);}',
    polygonOffset: source.polygonOffset,
    polygonOffsetFactor: source.polygonOffsetFactor,
    polygonOffsetUnits: source.polygonOffsetUnits,
    colorWrite: false
  })
  const contour = new T.Mesh(undefined,depth)
  contour.geometry.dispose()
  contour.renderOrder=-7
  contour.frustumCulled=false
  const capture = new T.ShaderMaterial({
    defines: { ...source.defines },
    uniforms: source.uniforms,
    vertexShader: source.vertexShader,
    glslVersion: T.GLSL3,
    polygonOffset: source.polygonOffset,
    polygonOffsetFactor: source.polygonOffsetFactor,
    polygonOffsetUnits: source.polygonOffsetUnits,
    fragmentShader: captureFragment,
  })
  const screen = new T.PlaneGeometry(2, 2)
  // A far-plane rectangle with strict greater depth misses background
  // pixels. Keep the mesh's projected depth for the eyes, mouth and hair.
  const shade = new T.ShaderMaterial({
    depthFunc: T.GreaterDepth,
    depthWrite: false,
    defines: { ...source.defines, DEFERRED_SKIN: 1 },
    uniforms: {
      ...source.uniforms,
      layer0: { value: buffer.textures[0] },
      layer1: { value: buffer.textures[1] },
      layer2: { value: buffer.textures[2] },
      layer3: { value: buffer.textures[3] },
    },
    vertexShader: 'void main(){gl_Position=vec4(position.xy,1.,1.);}',
    fragmentShader: source.fragmentShader,
  })

  // On a software renderer shade each pixel once, then apply the
  // coverage of the original moving triangles. Keep reflection,
  // photo sampling and skin normal derivatives on the pixel grid.
  const colorPlate = smooth ? new T.WebGLRenderTarget(1, 1, {
    depthTexture: buffer.depthTexture,
  }) : null
  const skinCopy = smooth ? new T.ShaderMaterial({
      vertexShader: shade.vertexShader,
      depthWrite: false,
      depthFunc: T.GreaterDepth,
      uniforms: { litSurface: { value: colorPlate.texture } },
      // A grazing sample can hit the head when the centre is outside
      // it. Fill only those holes from nearby covered skin samples.
      fragmentShader:`
        uniform sampler2D litSurface;
        void main(){
          ivec2 uv=ivec2(gl_FragCoord.xy);
          vec4 pixel=texelFetch(litSurface,uv,0);
          if(!any(greaterThan(pixel,vec4(0.)))){
            const ivec2 steps[8]=ivec2[8](ivec2(1,0),ivec2(0,1),ivec2(-1,0),ivec2(0,-1),
              ivec2(-1,1),ivec2(1,1),ivec2(1,-1),ivec2(-1,-1));
            vec4 sum=vec4(0.);
            float count=0.;
            ivec2 end=textureSize(litSurface,0)-1;
            for(int j=0;j<8;j++){
              vec4 tap=texelFetch(litSurface,clamp(uv+steps[j],ivec2(0),end),0);
              if(any(greaterThan(tap,vec4(0.)))){
                float w=j<4?1.:.43;
                sum+=w*tap;
                count+=w;
              }
            }
            if(count<.01)discard;
            pixel=sum/count;
          }
          gl_FragColor=pixel;
        }`
    }) : null
  const empty = new Uint32Array(4)
  let ready = false
  return {
    samples: visible.samples,
    render(renderer, view, mesh, draw) {
      const original = renderer.getRenderTarget()
      const { renderOrder, material, geometry } = mesh
      const { width, height } = renderer.domElement
      try {
        if (!ready || buffer.width !== width || buffer.height !== height) {
          ready = false
          buffer.setSize(width, height)
          visible.setSize(width, height)
          colorPlate?.setSize(width, height)
          const gl = renderer.getContext()
          for (const target of [colorPlate, visible, buffer].filter(Boolean)) {
            renderer.setRenderTarget(target)
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false
          }
          ready = true
        } else renderer.setRenderTarget(buffer)
        // Three clears only attachment zero on integer targets. Derivatives
        // near the silhouette also read the uncovered members of a pixel
        // quad, so the other three must never retain a previous pose.
        const gl = renderer.getContext()
        for (let i = 1; i < 4; i++) gl.clearBufferuiv(gl.COLOR, i, empty)
        mesh.material = capture
        renderer.render(mesh, view)
        renderer.setRenderTarget(original)
        mesh.material = shade
        mesh.geometry = screen
        mesh.renderOrder = -5
        if (smooth) {
          contour.geometry = geometry
          mesh.parent.add(contour)
        }
        if (smooth) {
          const clear = renderer.autoClearDepth
          try{
            renderer.setRenderTarget(colorPlate)
            renderer.autoClearDepth = false
            renderer.render(mesh,view)
          }finally{
            renderer.autoClearDepth = clear
          }
          mesh.material = skinCopy
        }
        renderer.setRenderTarget(original)
        draw(visible)
        return true
      } finally {
        renderer.setRenderTarget(original)
        contour.removeFromParent()
        mesh.renderOrder = renderOrder
        mesh.material = material
        mesh.geometry = geometry
      }
    },
    dispose() {
      visible.dispose()
      buffer.dispose()
      screen.dispose()
      shade.dispose()
      capture.dispose()
      depth.dispose()
      colorPlate?.dispose()
      skinCopy?.dispose()
    },
  }
}
