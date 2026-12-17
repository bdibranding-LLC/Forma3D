"""Counterpart of src/proportion.js, in the centred Blender frame (mm)."""
import numpy as np

PROPORTIONS = ('headSize', 'headWidth', 'headHeight', 'headDepth', 'craniumWidth',
               'earSize', 'earHeight', 'earFlare', 'earTilt', 'earLobe')


def _smooth(a, b, t):
    u = np.clip((t-a)/(b-a), 0., 1.)
    return u*u*(3.-2.*u)


def proportion_mm(coords, settings, ears=True):
    """Return offsets at the original samples. The collar never moves."""
    points = np.asarray(coords, dtype='f8')
    delta = np.zeros_like(points)
    controls = np.array([(settings or {}).get(k, 0) for k in PROPORTIONS], dtype='f8')
    if not np.isfinite(controls).all() or (abs(controls) > 100).any():
        raise ValueError('Invalid head or ear adjustment')
    scale, width, height, depth, cranium = controls[:5]
    if controls[:5].any():
        x, back, y = points.T
        w = _smooth(1526, 1582, y)
        scale *= .0008
        delta[:, 0] = w*x*(scale+.001*width+.001*cranium*_smooth(1655, 1720, y))
        delta[:, 1] = w*(back+12)*(scale+.001*depth)
        delta[:, 2] = w*(y-1610)*(scale+.00085*height)
    if settings and settings.get('neckLength'):
        delta[:, 2] += .085*settings['neckLength']*_smooth(1501, 1549, points[:, 2])
    if ears and controls[5:].any():
        x, back, y = points.T
        region = (abs(x) > 63) & (y > 1580) & (y < 1686) & (back < 42) & (back > -43)
        x, back, y = points[region].T
        size, lift, flare, tilt, lobe = controls[5:]
        size *= .00135
        tilt *= .0015
        u = y-1633
        v = -back-np.where(x < 0, 0., 4.)
        root = 63+np.where(x < 0, 9., 11.)*_smooth(1600, 1660, y)
        w = (_smooth(root, root+16, abs(x))*_smooth(1580, 1598, y)*_smooth(1686, 1667, y)
             *_smooth(-42, -21, v)*_smooth(39, 18, v))
        delta[region, 0] += np.sign(x)*w*(.04*flare+size*(abs(x)-77))
        delta[region, 1] -= w*(size*v-tilt*u)
        delta[region, 2] += w*(.05*lift+size*u+tilt*v-.032*lobe*_smooth(1621, 1600, y))
    return delta
