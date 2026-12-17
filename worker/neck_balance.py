"""Keep the v48 neck centred on the editable rig. See src/neckBalance.js."""

import numpy as np

from clean_face import _move, _OFFSET, _ROT
from head_surface import HEAD, _ramp, _read, _unit


def _shift(frame):
    """Lateral displacement in mm, independent of the selected animation."""
    x, back, h = frame.T
    # Only the upper neck follows the skull rigidly. Map the lateral surfaces
    # from neutral skull space into the upright preview for the falloffs.
    # These are the measured v48 shoulder-to-skull offsets at the two sides.
    # The centre is outside both masks. Do not pose the rig during export.
    left = x < 0
    shoulder = np.where(left, _ramp(h, 1570., 1540.), _ramp(h, 1545., 1520.))
    side = abs(x - shoulder * np.where(left, 9.8, 7.5))
    z = -back + shoulder * np.where(left, 6.5, 1.)
    height = h + shoulder * np.where(left, 10., 7.5)

    mask = (_ramp(side, 29., 53.) * _ramp(side, 104., 87.) *
            _ramp(z, -45., -22.) * _ramp(z, 28., 10.))
    base = 5.5 * _ramp(height, 1498., 1529.) * _ramp(height, 1557., 1522.)
    top = 2.4 * _ramp(height, 1550., 1569.) * _ramp(height, 1580., 1570.)
    return (base - top) * mask


def balance_neck(scene):
    """Apply once to the working copy before the user's sculpt offsets."""
    mesh = scene.objects[HEAD].data
    if mesh.get('Forma neck balance'):
        return
    points = _read(mesh.vertices, 'co')
    frame = points.astype('f8') * 1000. @ _ROT + _OFFSET
    shift = _shift(frame)
    moved = shift != 0.
    lateral = _ROT[:, 0]
    normals = None
    if mesh.has_custom_normals:
        # For a lateral translation field the Jacobian is a rank-one
        # update. Apply its inverse transpose only to affected corners.
        local = frame[moved]
        step = .01
        gradient = np.column_stack([
            (_shift(local + axis) - _shift(local - axis)) / (2 * step)
            for axis in np.eye(3) * step
        ]) @ _ROT.T
        normals = _read(mesh.corner_normals, 'vector')
        loops = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
        selected = moved[loops]
        g = gradient[np.searchsorted(np.flatnonzero(moved), loops[selected])]
        n = normals[selected]
        normals[selected] = _unit(n - g * ((n @ lateral) / (1 + g @ lateral))[:, None])
    _move(mesh, points, shift[:, None] * lateral * .001)
    if normals is not None:
        mesh.normals_split_custom_set(normals)
        mesh.update()
    mesh['Forma neck balance'] = True
