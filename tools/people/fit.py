"""Fits the GNM head to one or more photos of the same (invented) person.
usage: fit.py out.npz photo1.png [photo2.png ...] [-- next.npz photo.png ...]      models: see tools/README.md
Saves identity coefficients and, per photo, expression, joint rotations, translation, camera and the posed vertices."""
import sys, os, time, types, gc
sys.modules.setdefault('mediapy', types.ModuleType('mediapy'))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import numpy as np, dataclasses
from PIL import Image
from gnm.prediction import gnm_loader
from gnm.prediction.fitter import collection as C, first_order_fitter, forward, parameters as PM
from gnm.prediction.fitter.losses import face_losses
from gnm.prediction.fitter.processors import box, gmr as gmr_p, intrinsics, landmark_weights, landmarks as lm_p, pipeline, pnp_initializer, image_io
from gnm.prediction.fitter.scenarios import collection_builder, presets, scenario
from gnm.prediction.predictors import gmr, landmarks
from gnm.prediction.predictors.detectors import iterative_detector
from gnm.shape import gnm_jax, gnm_numpy
M = os.environ.get('HE_MODELS') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'models'); PRED = M + '/pred/ck/'; GNM = M + '/gnm'
def fit_all(jobs, steps=700, glr='glr_large', fov=24.):
    """jobs: {output.npz: [photos of one person]}. Models are loaded one at a time and dropped after use: together they need more than 8 GB."""
    t = time.time(); npg = gnm_numpy.GNM.from_custom_file(GNM + '/gnm_head.npz'); gnm_loader.register_fitter_vertex_groups(npg); jg = gnm_jax.GNM.from_gnm(npg); W = {}; say = lambda *a: print(*a, '%.0fs' % (time.time() - t), flush=True)
    lm = landmarks.LandmarkModel.from_custom_dir(PRED + glr)
    for o, paths in jobs.items():
        ims = [np.asarray(Image.open(p).convert('RGB')) for p in paths]; sc = scenario.Scenario.SINGLE_PERSON_IMAGE if len(paths) == 1 else scenario.Scenario.SINGLE_PERSON_IMAGES
        b = collection_builder.CollectionBuilder.from_scenario(sc, gnm_np=npg, image_processor=image_io.ImageProcessor.from_images(ims)); c, p = b.processors[0].process(C.Collection(), PM.FittingParameters())
        c, p = box.IndependentImageBoxProcessor(detector=iterative_detector.IterativeDetector(model=lm)).process(c, p); c, p = lm_p.DenseLandmarksProcessor(model=lm, refinement_steps=0).process(c, p)
        for q in [*b.processors[1:], landmark_weights.OutOfFrameWeightsProcessor(), intrinsics.IntrinsicsFromImageSizeProcessor(fov_degrees=fov)]: c, p = q.process(c, p)
        W[o] = (c, p, ims); say('landmarks', o)
    del lm; gc.collect(); gm = gmr.GMRModel.from_custom_dir(PRED + 'gmr', signature='inference_with_camera_to_image')
    for o, (c, p, ims) in W.items(): W[o] = (*gmr_p.GMRProcessor(model=gm, gnm_np=npg).process(c, p), ims); say('first guess', o)
    del gm; gc.collect()
    for o, (c, p, ims) in W.items():
        n = len(ims); st = (presets.single_image_preset() if n == 1 else presets.same_person_preset())[0]; st = dataclasses.replace(st, num_steps=steps, learning_rate=presets.warmup_cosine_schedule(steps))
        f = first_order_fitter.FirstOrderFitter(stages=(st,), forward_fn=lambda parameters, collection: forward.landmark_fitting_forward(gnm_jnp=jg, parameters=parameters, collection=collection), losses=face_losses.build_face_loss(gnm_np=npg), verbose=False)
        for q in (pnp_initializer.GNMPnPInitializer(gnm_np=npg), f): c, p = q.process(c, p)
        r = forward.landmark_fitting_forward(p, c, gnm_jnp=jg); A = np.asarray; g = p.gnm.broadcast_to((1, n, 1)); cam = r.camera; pts = A(c.landmarks.points.value if hasattr(c.landmarks.points, 'value') else c.landmarks.points)[0, :, 0]
        err = np.linalg.norm(A(r.landmarks_2d)[0, :, 0] - pts, axis=-1); say('fitted', o, 'error px (median, 90%)', [(round(float(np.median(e)), 2), round(float(np.percentile(e, 90)), 2)) for e in err])
        np.savez(o, identity=A(g.identity.value)[0, 0, 0], expression=A(g.expression.value)[0, :, 0], rotations=A(g.rotations.value)[0, :, 0], translation=A(g.translation.value)[0, :, 0], verts=A(r.gnm_output.vertices)[0, :, 0], w2c=A(cam.world_to_camera_matrix)[0, :, 0], K=A(cam.intrinsic_matrix)[0, :, 0], size=np.array(ims[0].shape[:2]), lm2d=pts)
if __name__ == '__main__':                                    # out1.npz photo... -- out2.npz photo...
    jobs, cur = {}, None
    for a in sys.argv[1:] + ['--']:
        if a == '--': cur = None
        elif cur is None: cur = a; jobs[a] = []
        else: jobs[cur].append(a)
    fit_all(jobs)
