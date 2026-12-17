"""Additive rest-frame jaw, chin and neck offsets, see src/lowerFace.js."""
import numpy as np
from proportion import _smooth

LOWER_CONTROLS = ('jawWidth', 'jawAngle', 'jawDepth', 'chinWidth', 'chinHeight',
                  'chinDepth', 'neckWidth', 'neckDepth', 'neckLength')


def lower_mm(coords, settings):
    """Return local displacement in Blender mm (negative Y is forward)."""
    points = np.asarray(coords, dtype='f8')
    out = np.zeros_like(points)
    controls = np.array([(settings or {}).get(k, 0) for k in LOWER_CONTROLS], dtype='f8')
    if not np.isfinite(controls).all() or (abs(controls) > 100).any():
        raise ValueError('Invalid jaw, chin or neck setting')
    if not controls.any():
        return out
    jw, ja, jd, cw, ch, cd, nw, nd, length = controls
    mask = (points[:, 2] > 1484) & (points[:, 2] < 1614)
    x, back, y = points[mask].T
    z = -back
    side = abs(x)
    base = 1526-36*_smooth(0, 75, z)
    above = _smooth(base, base+38, y)
    lift = .085*length*(above-_smooth(1501, 1549, y))
    neck = above*_smooth(1600, 1552, y)*_smooth(73, 23, z)
    jaw = _smooth(1614, 1572, y)*_smooth(1522, 1556, y)*_smooth(5, 42, z)*_smooth(25, 56, side)
    chin = _smooth(1576, 1541, y)*_smooth(44, 90, z)*_smooth(60, 25, side)*_smooth(1484, 1507, y)
    out[mask, 0] = x*(.00115*nw*neck+.00112*jw*jaw+.0021*cw*chin)
    out[mask, 1] = -(.00115*nd*(z-3)*neck+.052*jd*jaw+.065*cd*chin)
    out[mask, 2] = lift+.059*ja*jaw-.058*ch*chin
    return out
