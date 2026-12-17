"""Fit the ends of the mustache to the clean cheek. See src/mouthCorners.js."""
import numpy as np
from head_surface import _ramp


def corner_weight(x, height, depth):
    side = np.abs(x)
    return (_ramp(side, 12., 21.) * _ramp(side, 36., 31.) * _ramp(depth, 91., 98.) *
            _ramp(height, 1567., 1575.) * _ramp(height, 1600., 1593.))


def seat_ends(center, matched, stubble=False, variation=None):
    """Bend only the outer whiskers in the neutral jaw frame, in millimetres."""
    x, y, z = np.moveaxis(center, -1, 0)
    side = np.abs(x)
    weight = corner_weight(x, z, -y)
    pad = _ramp(z, 1576., 1585.) * _ramp(z, 1599., 1590.)
    cheek = 105.2-.515*(side-24.) + pad*(.57+.12*np.maximum(0., 24.-side))
    if matched:
        cheek += 1.35*_ramp(side, 27., 18.)*_ramp(z, 1573., 1579.)*_ramp(z, 1598., 1590.)
    ribbon = variation is None
    if ribbon:
        variation = side[:, :1] % 1.
    t = np.linspace(0., 1., center.shape[1])
    lift = 1.1*t if stubble else 1.55*t + (1.4+1.4*variation)*np.sin(np.pi*t)
    y -= weight*(cheek-.48+lift+y)
    if ribbon:
        # The coarse outer ribbons can turn sharply on the widened preset.
        for _ in range(3):
            weight = corner_weight(x, z, -y)
            mean = (center[:, :-2]+center[:, 2:])*.5
            center[:, 1:-1] += .58*weight[:, 1:-1, None]*(mean-center[:, 1:-1])
