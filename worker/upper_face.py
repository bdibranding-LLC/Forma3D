"""Upper-face rest offsets in Blender mm, matching src/upperFace.js."""
import numpy as np
from proportion import _smooth

UPPER_CONTROLS = ('cheekHeight', 'cheekFullness', 'eyeSpacing', 'eyeWidth', 'eyeOpening',
                  'eyeTilt', 'browHeight', 'browArch', 'browTilt', 'browThickness')


def upper_mm(coords, settings, cheeks_only=False, eyeball=False):
    points = np.asarray(coords, dtype='f8')
    out = np.zeros_like(points)
    sliders = np.array([(settings or {}).get(k, 0) for k in UPPER_CONTROLS], dtype='f8')
    if not np.isfinite(sliders).all() or (abs(sliders) > 100).any():
        raise ValueError('Invalid cheek, eye or eyebrow adjustment')
    if not sliders.any():
        return out
    height, fullness, spacing, width, opening, tilt, lift, peak, slope, thickness = sliders
    if eyeball:
        # Preserve spherical eyes and the round iris maps.
        out[:, 0] = np.sign(points[:, 0])*.035*spacing
        return out
    mask = ((points[:, 2] >= 1580) & (points[:, 2] <= 1693) &
            (points[:, 1] <= -23) & (abs(points[:, 0]) >= 2))
    if not mask.any():
        return out
    x, back, y = points[mask].T
    side, sign, z = abs(x), np.sign(x), -back
    if height or fullness:
        cheek = _smooth(19, 42, side)*_smooth(78, 60, side)*_smooth(23, 72, z)
        pad = cheek*_smooth(1591, 1611, y)*_smooth(1636, 1614, y)*fullness
        bone = cheek*_smooth(1597, 1620, y)*_smooth(1643, 1627, y)*height
        ridge = bone*np.clip((y-1620)/11, -1, 1)
        out[mask, 0] = sign*(.035*pad+.012*ridge)
        out[mask, 2] = .046*bone
        out[mask, 1] = -(.046*pad+.016*ridge)
    if cheeks_only or not sliders[2:].any():
        return out
    u = side-30.91
    v = y-np.where(x < 0, 1649.98, 1650.15)
    d = z-88.07
    socket = _smooth(2, 18, side)*_smooth(68, 45, side)*_smooth(49, 76, z)
    out[mask, 0] += sign*.035*spacing*socket*_smooth(1623, 1637, y)*_smooth(1686, 1660, y)
    if width or opening or tilt:
        # Tangent motion followed by projection back onto the rest radius.
        lid = socket*_smooth(14, 5, abs(v))*_smooth(25, 11, abs(u))*_smooth(113, 103, z)
        a = .00165*width*u*lid/12
        b = .21*np.tanh((.0031*opening*(v+.85)+.00175*tilt*(u+2))/2.52)*lid
        dx, dy, dz = a*d, b*d, -a*u-b*v
        r2 = u*u+v*v+d*d
        ratio = np.sqrt(r2/np.maximum(1e-8, r2+dx*dx+dy*dy+dz*dz))
        out[mask, 0] += sign*((u+dx)*ratio-u)
        out[mask, 2] += (v+dy)*ratio-v
        out[mask, 1] -= (d+dz)*ratio-d
    if lift or peak or slope or thickness:
        brow_y = y+out[mask, 2]
        brow = (_smooth(4, 14, side)*_smooth(64, 50, side)*_smooth(54, 88, z) *
                _smooth(1655, 1666, brow_y)*_smooth(1693, 1672, brow_y))
        arch = _smooth(12, 34, side)*_smooth(56, 36, side)
        t = np.clip(u/19, -1, 1)
        h = brow_y-(1663+3*arch-1.2*t)
        motion = .038*lift+.027*peak*arch+.025*slope*t+.017*thickness*np.tanh(h/4)
        out[mask, 2] += brow*4.9*np.tanh(motion/4.9)
    return out
