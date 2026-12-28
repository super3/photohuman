"""Estimate a photo-textured hair volume in the fitted GNM camera."""

import base64

import cv2
import numpy as np
from ai_edge_litert.interpreter import Interpreter
from scipy.ndimage import gaussian_filter1d, map_coordinates
from scipy.spatial import cKDTree


def smooth(x, a, b):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


class HairModel:
    def __init__(self, path):
        self.net = Interpreter(model_path=str(path), num_threads=2)
        self.net.allocate_tensors()

    def segment(self, img):
        # MediaPipe's fourth input channel is the previous frame's matte.
        x = np.zeros((1, 512, 512, 4), np.float32)
        x[0, :, :, :3] = cv2.resize(img, (512, 512), interpolation=cv2.INTER_AREA) / 255.0
        self.net.set_tensor(self.net.get_input_details()[0]["index"], x)
        self.net.invoke()
        out = self.net.get_tensor(self.net.get_output_details()[0]["index"])[0]
        matte = 1 / (1 + np.exp(np.clip(out[:, :, 0] - out[:, :, 1], -40, 40)))
        return matte


def sample(mask, uv):
    return cv2.remap(mask, (uv * 512 - 0.5).astype("f"), None, cv2.INTER_LINEAR)


def hair_volume(img, matte, R, t, focal, cam):
    """Sweep rings about the head, with the front registered to the image.

    X and Y are expressed on the plane through the model origin in mm.
    Ring depth follows the skull. Their lateral extents and crown follow
    the segmented silhouette. Backproject into rig space only at the end.
    """
    h, w = img.shape[:2]
    tx, ty, d = t.ravel()
    scale = focal / d
    center = np.array([w / 2 + 0.5 + scale * tx, h / 2 + 0.5 + scale * ty])
    right = R[:2, 0] / np.linalg.norm(R[:2, 0])
    basis = np.array([right, [right[1], -right[0]]])

    def uv(x, y):
        return (center + scale * (x[..., None] * basis[0] + y[..., None] * basis[1])) / [w, h]

    # Exclude disconnected hair detections beyond the subject.
    sx, sy = ((cam[:, :2] * d / cam[:, 2:] - [tx, ty]) @ basis.T).T
    image_y, image_x = np.mgrid[200:-201:-1, -186:187]
    field = sample(matte, uv(image_x, image_y))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(np.uint8(field > 0.4))
    keep = np.unique(labels[(abs(image_x) < 110) & (image_y > 12) & (image_y < 161)])
    keep = keep[(keep > 0) & (stats[keep, cv2.CC_STAT_AREA] > 100)]
    seg = np.isin(labels, keep)
    if seg.sum() < 380 or not seg[:155].any():
        return None
    # A crop at the image edge is a lower bound on hair length.
    long = bool(seg[245:].sum() > 630)
    hair_y = image_y[seg]
    crown = max(float(hair_y.max()) - 1.5, sy.max() + 3)
    end = min(-82.0, np.percentile(hair_y, 0.15) - 4) if long else -81.0
    rows, cols = 144, 224
    ys = np.linspace(crown, end, rows)
    angle = np.arange(cols) * 2 * np.pi / cols

    # Slightly round the measured outline without removing larger tufts.
    def profile(left):
        extent = (image_x * (-1 if left else 1) * seg).max(axis=1)
        within = extent > 3
        if not within.any():
            return np.zeros(rows)
        raw = np.interp(ys, image_y[within, 0][::-1], extent[within][::-1])
        return gaussian_filter1d(raw, 3.6)

    # Match the curvature of the fitted head behind the fringe. Warp
    # the upper rows to the new crown, preserving the lower hairline.
    local_y = ys - (crown - sy.max()) * smooth(ys, 8, crown)
    near = np.clip(local_y, -28, sy.max() - 4)

    def bound(values):
        return gaussian_filter1d(
            np.array([np.max(values - 0.053 * (sy - y) ** 2) for y in near]), 1.7
        )

    left, right = bound(-sx), bound(sx)
    hair_left, hair_right = profile(True), profile(False)
    height = np.sqrt(np.clip((crown - ys) / 16, 0, 1))
    sides = []
    for extent, skin in ((hair_left, left), (hair_right, right)):
        width = gaussian_filter1d(np.maximum(skin + 2, extent - 2.3), 2.2)
        if long:
            width = width * (1 - 0.15 * smooth(-ys, 132, 203))
        sides.append(width * np.minimum(np.sqrt(np.maximum(crown - ys, 0) / 9), 1))
    l, r = sides
    width = (r + l) * 0.5
    center_x = (r - l) * 0.5
    front = bound(d - cam[:, 2])
    back = bound(cam[:, 2] - d)
    volume = gaussian_filter1d(np.clip(width - (left + right) * 0.5, 0, 42), 5)
    # The silhouette tangent sits in front of the origin under perspective.
    tangent = gaussian_filter1d((front + back) ** 2 / (4 * d), 4)
    forward = gaussian_filter1d(front - tangent + 3 + volume * 0.19, 3) * height
    rear = gaussian_filter1d(back + tangent + 6 + volume * 0.51, 3) * height
    cosine = np.cos(angle)
    x = center_x[:, None] + width[:, None] * np.sin(angle)
    y = np.broadcast_to(ys[:, None], x.shape)
    depth = tangent[:, None] + np.where(cosine >= 0, forward[:, None], rear[:, None]) * cosine
    if not long:
        depth += smooth(-y, 0, 74) * smooth(-cosine, 0, 0.9) * 30
        x *= 1 - smooth(-y, 17, 85) * 0.27
    if long:
        hang = smooth(-y, -18, 98)
        depth -= hang * (26 + 8 * cosine)
    # Vary thickness along locks, retaining source registration.
    strand_wave = (
        np.sin(17 * angle + 0.036 * y)
        + 0.55 * np.cos(31 * angle - 0.041 * y)
        + 0.24 * np.cos(79 * angle + 0.03 * y)
    )
    depth += strand_wave * (2.5 if long else 0.75) * height[:, None]
    x += strand_wave * np.sin(angle) * (1.55 if long else 0.39) * height[:, None]
    tex = uv(x, y)
    alpha = sample(cv2.GaussianBlur(matte, (0, 0), 4.2), tex)
    # Projected hair can hide the forehead, but cannot sit far above
    # the bone at the roots. Pull the inner boundary back toward skin.
    central = np.clip(
        (x - ((right - left) * 0.5)[:, None]) / ((right + left) * 0.5)[:, None], -1, 1
    )
    skin_depth = tangent[:, None] + (front - tangent)[:, None] * np.sqrt(1 - central**2)
    root = (1 - smooth(alpha, 0.15, 0.95)) * smooth(cosine, 0.18, 0.56) * smooth(y, 0, 60)
    depth -= root * np.maximum(depth - skin_depth - 3, 0) * 0.48
    z = d - depth
    camera_xy = (tex * [w, h] - [w / 2 + 0.5, h / 2 + 0.5]) * z[..., None] / focal
    pos = (np.dstack([camera_xy, z]) - t.ravel()) @ R
    # Break up the outline in 3-D. Sample noise on the surface, not
    # in screen coordinates, so clumps remain stable during animation.
    rng = np.random.default_rng(71)

    def relief(size):
        return map_coordinates(
            rng.normal(size=(48, 48, 48)),
            (pos / size).transpose(2, 0, 1),
            order=3,
            mode="grid-wrap",
        )

    axis = pos - [0, 15, -3]
    radii = np.linalg.norm(axis, axis=2, keepdims=True)
    axis /= np.maximum(np.linalg.norm(axis, axis=2, keepdims=True), 1)
    # Enforce clearance in head space even when perspective, ears or
    # an asymmetric haircut make the visible outline smaller than the skull.
    skull = (cam - t.ravel()) @ R - [0, 15, -3]
    radius = np.linalg.norm(skull, axis=1)
    dist, idx = cKDTree(skull / radius[:, None]).query(axis, k=6)
    weights = 1 / (dist**2 + 0.0003)
    bone = (radius[idx] * weights).sum(-1) / weights.sum(-1)
    scalp = smooth(pos[:, :, 1], -68, -24)
    pad = 4 + 4 * smooth(pos[:, :, 1], 14, 94)
    pad *= 1 - 0.63 * root
    pos += axis * (scalp * np.maximum(bone + pad - radii[:, :, 0], 0))[:, :, None]
    curl = (
        relief([9, 32, 10] if long else [6, 6, 6]) * 1.25
        + relief([3, 14, 4] if long else [2.5] * 3) * 0.58
    )
    pos += axis * curl[..., None]
    if not long:
        # Lower the roots into the surface and vary the curl silhouette.
        pos -= axis * root[..., None] * 0.68
        pos += axis * (relief([3.1, 3.1, 3.1]) * 0.95 * smooth(y, 44, 90))[..., None]
    if not long:
        # Taper the nape into the neck.
        pos[:, :, 2] += smooth(-pos[:, :, 1], 18, 66) * smooth(-pos[:, :, 2], 26, 72) * 16
    if long:
        tips = smooth(-y, 95, 154)
        pos[:, :, 1] -= (14 + 11 * strand_wave) * tips
        # Let the front locks drape over the garment.
        pos[:, :, 2] += tips * smooth(cosine, 0.04, 0.56) * (36 + 6 * strand_wave)
    # Propagate the inner edge toward the rear so missing mask pixels
    # along the outside of curls cannot punch holes through the crown.
    frontness = np.broadcast_to(cosine, x.shape) * height[:, None]
    frontness = np.minimum(frontness, 1.0 - smooth(y, crown - 36, crown - 9))
    grid = np.dstack([pos, tex, frontness])
    # Use a robust midtone for the extrapolated strands.
    region = field > 0.85
    color = cv2.remap(
        img, (uv(image_x, image_y) * [w, h] - 0.5).astype("f"), None, cv2.INTER_LINEAR
    )
    pixels = color[seg & region]
    if len(pixels) < 36:
        return None
    base = np.clip(np.percentile(pixels, 48, axis=0), 14, 238).astype("uint8")
    if not np.isfinite(grid).all() or np.abs(pos).max() > 550:
        return None
    # A high-confidence crop supplies high-frequency detail for the
    # unobserved side. Avoid sampling the face or the background.
    certainty = cv2.distanceTransform(np.uint8(seg & region), cv2.DIST_L2, 5)
    cy, cx = np.unravel_index(certainty.argmax(), certainty.shape)
    half = max(0.5, certainty[cy, cx] * 0.66)
    patch = uv(
        image_x[cy, cx] + np.linspace(-half, half, 64)[None, :],
        image_y[cy, cx] + np.linspace(-half, half, 64)[:, None],
    )
    patch = cv2.remap(img, (patch * [w, h] - 0.5).astype("f"), None, cv2.INTER_LINEAR)
    luma = cv2.cvtColor(patch, cv2.COLOR_RGB2GRAY).astype("f")
    grain = np.clip(
        128 + (luma - cv2.GaussianBlur(luma, (0, 0), 5)) * 48 / max(5, luma.std()), 0, 255
    )
    return dict(
        long=long,
        grain=base64.b64encode(grain.astype("uint8").tobytes()).decode("ascii"),
        color="#" + base.tobytes().hex(),
        mask=base64.b64encode(np.uint8(matte * 255).tobytes()).decode("ascii"),
        grid=base64.b64encode(grid.astype("<f4").tobytes()).decode("ascii"),
    )
