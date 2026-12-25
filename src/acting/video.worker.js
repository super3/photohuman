// Finds the face in video frames (MediaPipe Face Landmarker, Apache 2.0) away from the page's thread. A classic worker, because the library loads its program with importScripts.
for (const k of ['log', 'info', 'warn', 'error']) { const f = console[k].bind(console); console[k] = (...a) => { if (!/^(INFO:|[IW]\d{4} |Graph success)/.test(String(a[0]))) f(...a); }; } // the library reports its normal start-up as errors
let lm, last = -1; onmessage = async ({ data: d }) => {
  try {
    if (d.init) { const { FaceLandmarker } = await import(d.init + 'vision_bundle.mjs'); lm = await FaceLandmarker.createFromOptions({ wasmLoaderPath: d.init + 'vision_wasm_internal.js', wasmBinaryPath: d.init + 'vision_wasm_internal.wasm' }, { baseOptions: { modelAssetPath: d.init + 'face_landmarker.task', delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true, minFaceDetectionConfidence: .4, minTrackingConfidence: .4 }); postMessage({ ready: true }); return; }
    const ts = Math.max(last + 1, d.ms); last = ts; const r = lm.detectForVideo(d.frame, ts); d.frame.close?.(); const s = r.faceBlendshapes?.[0]?.categories, m = r.facialTransformationMatrixes?.[0]?.data; postMessage({ t: d.t, found: !!(s && m), shapes: s && Float32Array.from(s, c => c.score), names: d.names && s ? s.map(c => c.categoryName) : null, m: m && Float32Array.from(m) });
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};
