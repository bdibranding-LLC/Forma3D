"""Recess the v48 lining and seat the upper edge of the full beard."""
import numpy as np


def fit_lip_seal(scene):
    from clean_face import _clear_lining
    from head_surface import HEAD
    # The hair-free pass already tucked the rim away. Reuse that same
    # material selection to keep teeth, gums and all expression deltas.
    head = scene.objects[HEAD].data
    if 'Forma bare lip' in head or head.get('Forma lip seal'):
        return
    _clear_lining(scene.objects['Mouth_Inside'].data)
    head['Forma lip seal'] = True


def recess_mm(points, root=False):
    """Depth in the centred jaw frame. Keep in sync with src/lipSeal.js."""
    from head_surface import _ramp
    x, y, z = points.T
    weight = _ramp(z, 1557., 1566.) * _ramp(z, 1579., 1575.) * _ramp(abs(x), 31., 24.)
    clearance = 0. if root else 1.65*_ramp(z, 1560., 1569.)
    limit = 109.5 + 4.3*_ramp(z, 1564., 1574.) - .013*x*x - 2.*_ramp(abs(x), 11., 18.) - clearance
    center = weight * np.maximum(0., -y - limit + (.5 if root else 0.))
    if root:
        return center
    edge = _ramp(abs(x), 21., 28.)*_ramp(abs(x), 39., 34.)*_ramp(z, 1566., 1574.)*_ramp(z, 1587., 1582.)
    return np.maximum(center, edge*np.maximum(0., -y - (103.6-.515*(abs(x)-24.))))


def seat_roots(center):
    from head_surface import _ramp
    offset = recess_mm(center[:, 0], root=True)
    t = np.linspace(0., 1., center.shape[1])
    center[:, :, 1] += offset[:, None] * _ramp(t, 1., 0.)
