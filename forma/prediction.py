"""Single-view GNM fit. All model inference runs locally via Google LiteRT."""

import base64
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent / ".runtime"
sys.path.insert(0, str(ROOT / "google"))
os.environ["OPENBLAS_NUM_THREADS"] = "1"

import cv2
import numpy as np
from ai_edge_litert.interpreter import Interpreter
from gnm.prediction.predictors import gmr, landmarks
from gnm.prediction.predictors.backends import base
from gnm.prediction.predictors.detectors import iterative_detector
from gnm.prediction.predictors.core import camera
from scipy.spatial import cKDTree
from appearance import HairModel, hair_volume, sample


class LiteRT(base.InferenceBackend):
    """Memory-map large weights and allocate just the signature we actually run."""

    @classmethod
    def from_path(cls, path, *, options=None):
        path = Path(path)
        instance = cls()
        instance.model = Interpreter(
            model_path=str(path / "model.tflite" if path.is_dir() else path), num_threads=3
        )
        instance.runners = {
            k: instance.model.get_signature_runner(k) for k in instance.model.get_signature_list()
        }
        return instance

    @property
    def signature_names(self):
        return tuple(self.runners)

    @staticmethod
    def specs(details):
        return {
            k: base.ArraySpec(shape=tuple(v["shape"]), dtype=np.dtype(v["dtype"]))
            for k, v in details.items()
        }

    def get_input_spec(self, *, signature):
        return self.specs(self.runners[signature].get_input_details())

    def get_output_spec(self, *, signature):
        return self.specs(self.runners[signature].get_output_details())

    def __call__(self, inputs, *, signature):
        return self.runners[signature](**inputs)


class PhotoError(ValueError):
    pass


NO_FACE = "No clear face found. Use a sharp, evenly lit portrait with both eyes visible."


def smooth(x, low, high):
    u = np.clip((x - low) / (high - low), 0.0, 1.0)
    return u * u * (3.0 - 2.0 * u)


def packed(array):
    return base64.b64encode(array.astype("<f4").tobytes()).decode("ascii")


def deform(weights, basis):
    return np.einsum("i,ijk->jk", weights, basis)


def source_gaze(ids, obs, sigma, groups, face, cam, rotation, focal, center, eye):
    """Fit a common gaze direction to GLR's two eight-point iris rims.

    GMR expression offsets do not rotate the eyeballs. Solve each image
    displacement in the tangent plane of the unrotated GNM globe. Reject
    small, occluded and inconsistent rims before combining the directions.
    """
    if not np.isfinite(obs).all() or not np.isfinite(sigma).all():
        return None
    directions = []
    for group in ("left_eye", "right_eye"):
        select = groups[group][ids]
        if select.sum() != 8:
            return None
        points = cam[ids[select]]
        if np.min(points[:, 2]) < 10:
            return None
        uv = points[:, :2] / points[:, 2:]
        expected = uv * focal + center
        pixels = obs[select]
        diameter = np.ptp(expected, axis=0).max()
        extent = np.ptp(pixels, axis=0)
        if (diameter < 8 or np.min(extent) < diameter * 0.44 or
                np.max(extent) > diameter * 1.45 or np.median(sigma[select]) > diameter * 0.15):
            return None
        shift = pixels - expected
        if np.median(np.linalg.norm(shift - np.median(shift, axis=0), axis=1)) > diameter * 0.21:
            return None
        # Derivative of the pinhole projection in the head's XY plane.
        jac = (rotation[None, :2, :2] - uv[:, :, None] * rotation[2, :2])
        jac *= focal / points[:, 2:, None]
        delta, _, rank, _ = np.linalg.lstsq(jac.reshape(-1, 2), shift.ravel(), rcond=None)
        if rank < 2:
            return None
        # Rest position and sphere radius match the procedural eye shader.
        ring = face[ids[select], :2].mean(axis=0)
        resting = np.array([np.sign(ring[0]) * (eye[0] + 0.022 * 13.1), eye[1] - 0.84 - 0.037 * 13.1])
        directions.append((delta + ring - resting) / 13.1)
    if np.linalg.norm(directions[0] - directions[1]) > 0.27:
        return None
    gaze = np.mean(directions, axis=0)
    return np.clip(gaze, -0.32, 0.32).tolist() if np.linalg.norm(gaze) < 0.55 else None


class Predictor:
    def __init__(self):
        cv2.setNumThreads(1)
        self.glr = landmarks.LandmarkModel.from_custom_dir(ROOT / "glr", backend_cls=LiteRT)
        self.hair = HairModel(ROOT / "hair.tflite")
        self.detector = iterative_detector.IterativeDetector(model=self.glr)
        self.gmr = gmr.GMRModel.from_custom_dir(
            ROOT / "gmr", backend_cls=LiteRT, signature="inference_with_camera_to_image"
        )
        tasks = json.loads((ROOT / "glr/metadata.json").read_text())["signatures"][0]["tasks"]
        self.ids = np.asarray(tasks[0]["landmarks"]["landmark_indices"])
        # Same topology and neutral template as the OpenXR pack in the viewer.
        with np.load(ROOT / "gnm_head.npz", allow_pickle=False) as d:
            joints = d["template_joint_positions"] * 1000
            delta = d["joint_identity_basis"] * 1000
            self.origin = joints[2:4].mean(0) - [0, 1, 78]
            self.joints = joints - self.origin
            self.dj = delta - delta[:, 2:4].mean(1)[:, None]
            self.mean = d["template_vertex_positions"] * 1000 - self.origin
            self.identity = d["vertex_identity_basis"] * 1000 - delta[:, 2:4].mean(1)[:, None]
            self.expression = d["expression_basis"] * 1000
            self.groups = dict(zip(d["vertex_group_names"], d["vertex_groups"] > 0.5))
            self.tris = d["triangles"]
            self.mirror = d["mirror_indices"]

    def predict(self, rgb):
        h, w = rgb.shape[:2]
        boxes = self.detector.predict_from_image(rgb)
        if not boxes:
            raise PhotoError(NO_FACE)
        box = boxes[0]
        result = self.glr.predict_from_image(rgb, roi=self.glr.roi_from_box(box))
        if not np.median(result.normalized_sigmas) < 0.012 or min(box.size) < 74:
            raise PhotoError(NO_FACE)
        intrinsics = camera.PinholeIntrinsics.from_image_sizes([(w, h)])
        roi = self.gmr.roi_from_box(box)
        pred = self.gmr.predict_from_rois([rgb], [roi], camera_to_image=intrinsics.crop([roi]))
        return self.fit(
            rgb,
            result.image_coordinates[0],
            result.image_sigmas[0].ravel(),
            pred.identity[0],
            pred.expression[0],
        )

    def fit(self, img, xy, sigma, identity, expression):
        """Refine the regressed head with robust, regularized landmark reprojection."""
        h, w = img.shape[:2]
        all_sigmas = sigma
        f = np.hypot(w, h) * np.sqrt(0.75)
        K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
        # A portrait often hides the dentition or part of the eye. Limit
        # outliers on those components while retaining the facial identity.
        identity = identity.copy()
        identity[170:173] = np.clip(identity[170:173], -5.0, 5.0)
        identity[173:] = np.clip(identity[173:], -3.0, 3.0)
        neutral = self.mean + deform(identity, self.identity)
        offset = deform(expression, self.expression)
        face = neutral + offset
        mask = (
            self.groups["skin_exterior"][self.ids]
            & (face[self.ids, 2] > 48)
            & (sigma < 4 * np.median(sigma))
            & np.all((xy > 0) & (xy < [w, h]), axis=1)
        )
        if mask.sum() < 240:
            raise PhotoError(NO_FACE)
        ids = self.ids[mask]
        target = xy[mask].astype(float)
        scale = np.ptp(target[:, 0]) / 132
        if scale < 0.58:
            raise PhotoError("Face too small. Crop closer and try again.")
        sigma = np.clip(sigma[mask] / scale, 0.65, 4)
        ok, r, t = cv2.solvePnP(face[ids], target, K, None)
        if not ok or t[2, 0] < 190:
            raise PhotoError(NO_FACE)
        # Jointly adjust six extrinsics, perspective and low-order shape parameters.
        # Keep high-frequency GMR features in both the fitted and source heads.
        ni, ne = 80, 100
        dirs = np.concatenate([self.identity[:ni, ids], self.expression[:ne, ids]]).astype(float)
        coeff = np.zeros(ni + ne)
        prior = np.r_[np.full(ni, 2.0), np.full(ne, 0.72)]
        for _ in range(7):
            points = face[ids] + deform(coeff, dirs)
            proj, jac = cv2.projectPoints(points, r, t, K, None)
            err = target - proj[:, 0]
            R = cv2.Rodrigues(r)[0]
            # The translation columns are also the derivatives w.r.t. camera-space XYZ.
            xyz = jac[:, 3:6].reshape(-1, 2, 3) @ R
            basis = (xyz @ dirs.transpose(1, 2, 0)).reshape(len(ids) * 2, -1)
            A = np.column_stack([jac[:, :6], jac[:, 6] + jac[:, 7], basis])
            weights = (1 + np.sum((err / (2 * scale)) ** 2, axis=1)) ** (-0.25) / (sigma * scale)
            b = (err * weights[:, None]).ravel()
            A *= weights.repeat(2)[:, None]
            penalties = np.r_[np.zeros(6), 6 / f, prior]
            x = np.r_[np.zeros(6), K[0, 0] - f, coeff]
            step = np.linalg.solve(A.T @ A + np.diag(penalties**2), A.T @ b - penalties**2 * x)
            r[:, 0] += step[:3]
            t[:, 0] += step[3:6]
            K[0, 0] = K[1, 1] = np.clip(K[0, 0] + step[6], f * 0.65, f * 2)
            coeff += step[7:]
        neutral += deform(coeff[:ni], self.identity[:ni])
        offset += deform(coeff[ni:], self.expression[:ne])
        eyes = self.joints + deform(identity, self.dj) + deform(coeff[:ni], self.dj[:ni])
        face = neutral + offset
        R = cv2.Rodrigues(r)[0]
        cam = face @ R.T + t.T
        px = cam[:, :2] / cam[:, 2:] * K[0, 0] + [w / 2, h / 2]
        residual = target - px[ids]
        if not np.median(np.linalg.norm(residual, axis=1)) < 3.5 * scale:
            raise PhotoError(NO_FACE)
        if R[2, 2] > -0.78 or np.abs(R[2, 0]) > 0.53:
            raise PhotoError("Please use a straighter view with both eyes facing the camera.")
        # Transfer the remaining small registration error in 3D neighborhoods.
        # Keeping the coordinates on vertices lets the skin move with the rig.
        dist, idx = cKDTree(face[ids]).query(face, k=12)
        weights = np.exp(-0.5 * (dist / 9.0) ** 2) / ((dist**2 + 2) * sigma[idx])
        px += (weights[..., None] * residual[idx]).sum(1) / (0.001 + weights.sum(1, keepdims=True))
        matte = self.hair.segment(img)
        skull = self.groups["skin_exterior"] & ~self.groups["ears"] & (face[:, 1] > -65)
        hair = hair_volume(img, matte, R, t, K[0, 0], cam[skull])
        uv, skin, iris, lighting = self.texture(face, cam, px, img, matte)
        return dict(
            version=1,
            hairMesh=hair,
            rest=packed(neutral),
            source=packed(offset),
            projection=packed(uv),
            eyeCenter=eyes[2, :2].tolist(),
            sourceGaze=source_gaze(self.ids, xy, all_sigmas, self.groups, face, cam, R,
                                   K[0, 0], [w / 2, h / 2], eyes[2, :2]),
            complexion=skin,
            iris=iris,
            lighting=lighting,
        )

    def texture(self, face, cam, px, img, matte):
        h, w = img.shape[:2]
        x, y, z = face.T
        a, b, c = self.tris.T
        normal = np.cross(cam[b] - cam[a], cam[c] - cam[a])
        N = np.zeros_like(cam)
        for k in (a, b, c):
            np.add.at(N, k, normal)
        facing = -np.sum(N * cam, axis=1) / np.maximum(
            np.linalg.norm(N, axis=1) * np.linalg.norm(cam, axis=1), 1e-6
        )
        uv = (px + 0.5) / [w, h]
        edge = np.minimum(uv, 1 - uv).min(1)
        # Fade to a matched diffuse base at silhouette, hairline and neck.
        hair = sample(matte, uv[:, None, :]).ravel()
        core = smooth(z, 21, 56) * smooth(y, -144, -120) * (1 - smooth(y, 83, 102))
        core = np.maximum(core, self.groups["ears"] * 0.78)
        core *= 1 - smooth(hair, 0.15, 0.85)
        core *= self.groups["skin_exterior"]
        feature = self.groups["nose_region"] | self.groups["upper_lip"] | self.groups["lower_lip"]
        confidence = np.maximum(smooth(facing, 0.02, 0.39), 0.97 * feature)
        confidence *= smooth(edge, 0.002, 0.035)
        mirror = self.mirror
        weight = core * confidence
        other = (1 - confidence) * core * confidence[mirror] * core[mirror] * 0.93
        texcoords = np.column_stack([uv, weight, uv[mirror], other])
        colors = (
            img[
                np.clip(np.rint(px[:, 1]).astype(int), 0, h - 1),
                np.clip(np.rint(px[:, 0]).astype(int), 0, w - 1),
            ]
            / 255.0
        )
        cheeks = (np.abs(x) > 26) & (np.abs(x) < 53) & (y < -18) & (y > -43) & (weight > 0.6)
        if cheeks.sum() < 24:
            raise PhotoError("Could not recover facial color. Try a well-lit, frontal portrait.")
        skin = np.median(colors[cheeks], axis=0)
        sides = [colors[cheeks & lr] for lr in (x < 0, x > 0)]
        lighting = 0.0
        if min(map(len, sides)) > 10:
            l, r = [np.median(v, axis=0) for v in sides]
            skin = (l + r) * 0.5
            lighting = np.clip((r - l).mean() / max(0.2, (l + r).mean()), -0.32, 0.32)
        iris = self.groups["irises"] & (np.abs(y - 1) < 3) & (z > 85)
        color = np.median(colors[iris], axis=0) if iris.any() else np.array([0.31, 0.18, 0.10])
        color = np.clip(color * 1.22, 0.05, 0.58)
        return (
            texcoords,
            skin.tolist(),
            "#" + bytes(np.rint(color * 255).astype("uint8")).hex(),
            float(lighting),
        )
