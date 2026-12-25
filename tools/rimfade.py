"""Weight that brings every face shape back to the template where the head skin meets the body skin: 0 at the rim (it climbs over the shoulders), 1 from the jaw and the back of the skull up."""
import numpy as np
from scipy.spatial import cKDTree
def rim_fade(p, rim, near=.001, far=.076):
    t = np.clip((cKDTree(p[rim]).query(p)[0] - near) / (far - near), 0, 1); return t * t * (3 - 2 * t)
