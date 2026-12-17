"""Apply the live editor's facial offsets to Brandon's editable rest rig."""

import bpy
import numpy as np

from clean_face import _move, _OFFSET, _ROT
from head_surface import HEAD, _ramp, _read, _unit
from proportion import PROPORTIONS, proportion_mm
from lower_face import LOWER_CONTROLS, lower_mm
from upper_face import UPPER_CONTROLS, upper_mm


_LIPS = ('lipHeight', 'lipWidth', 'upperLip')
_NOSE = ('noseHeight', 'noseWidth')
_HEAD = PROPORTIONS[:5] + ('neckLength',)


def _level(settings, key):
    value = float(settings.get(key, 0))
    if not np.isfinite(value) or not -100 <= value <= 100:
        raise ValueError('Invalid facial adjustment: ' + key)
    return value * .01


def offset_mm(coords, settings, lips_only=False):
    """Evaluate the same displacement as the viewport in centred jaw mm.

    X is lateral, negative Y is forward, Z is height. The soft mouth
    lining and beard omit nose, ear and eye edits. Only the skin
    uses the full upper face field. Beard fit adds its cheek offsets.
    """
    points = np.asarray(coords, dtype='f8')
    settings = settings or {}
    x, y, z = points.T
    side, depth = abs(x), -y
    delta = np.zeros_like(points)
    height, width, fullness = (_level(settings, key) for key in _LIPS)
    if height or width or fullness:
        h = z - (1585.5 - 3. * _ramp(side, 11., 25.))
        lips = (_ramp(side, 37., 23.) * _ramp(depth, 88., 103.) *
                _ramp(z, 1567., 1578.) * _ramp(z, 1601., 1591.))
        upper = _ramp(h, -.3, 3.) * _ramp(h, 10., 5.3) * _ramp(side, 24., 10.)
        spread = .145 * width * x * lips
        roll = 1.35 * fullness * upper * lips
        delta[:, 0] = spread
        delta[:, 1] = .007 * ((x + spread)**2 - x**2) - roll
        delta[:, 2] = 3.5 * height * lips + roll
    if not lips_only:
        height, width = (_level(settings, key) for key in _NOSE)
        if height or width:
            nose = (_ramp(side, 31., 17.) * _ramp(depth, 92., 107.) *
                    _ramp(z, 1597., 1606.) * _ramp(z, 1654., 1622.))
            delta[:, 0] += .24 * width * x * nose
            delta[:, 2] += 4.2 * height * nose
    if any(settings.get(k) for k in (_HEAD if lips_only else PROPORTIONS + ('neckLength',))):
        delta += proportion_mm(points, settings, ears=not lips_only)
    if any(settings.get(k) for k in LOWER_CONTROLS):
        delta += lower_mm(points, settings)
    if not lips_only and any(settings.get(k) for k in UPPER_CONTROLS):
        delta += upper_mm(points, settings)
    return delta


def _normal_matrices(frame, settings, lips_only):
    # Use the local inverse transpose to retain the scan's split normals,
    # including custom smoothing across UV borders and the repaired lips.
    step = .01
    derivatives = []
    for axis in np.eye(3) * step:
        plus = offset_mm(frame + axis, settings, lips_only)
        minus = offset_mm(frame - axis, settings, lips_only)
        derivatives.append((plus - minus) / (2. * step))
    gradient = np.stack(derivatives, axis=2)
    jacobian = np.eye(3) + _ROT @ gradient @ _ROT.T
    return np.linalg.inv(jacobian).transpose(0, 2, 1)


def _sculpt_mesh(mesh, settings, lining=False):
    points = _read(mesh.vertices, 'co')
    frame = points.astype('f8') * 1000. @ _ROT + _OFFSET
    x, y, z = frame.T
    # Include symmetry-plane points with zero lateral displacement but
    # non-zero normal derivatives. Exclude teeth, gums and shared vertices.
    region = (abs(x) < 37.) & (y < -88.) & (z > 1567.) & (z < 1654.)
    if lining:
        mesh.calc_loop_triangles()
        tri = _read(mesh.loop_triangles, 'vertices', 3, 'i4')
        slots = _read(mesh.loop_triangles, 'material_index', 1, 'i4').ravel()
        region &= z < 1601.
        region[tri[slots != 0]] = False
    elif any(settings.get(key) for key in PROPORTIONS + LOWER_CONTROLS + UPPER_CONTROLS):
        region |= z > 1484.
    active = np.flatnonzero(region)
    delta = np.zeros_like(frame)
    delta[active] = offset_mm(frame[active], settings, lining) @ _ROT.T * .001
    if lining and any(settings.get(key) for key in _HEAD + LOWER_CONTROLS):
        # The teeth and gums should scale with the head but never with the lip.
        delta[~region] = (proportion_mm(frame[~region], settings, ears=False) +
                          lower_mm(frame[~region], settings)) @ _ROT.T * .001
    if not np.any(delta):
        return
    normals = None
    if mesh.has_custom_normals:
        normals = _read(mesh.corner_normals, 'vector')
        loops = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
        selected = region[loops]
        local = np.searchsorted(active, loops[selected])
        matrices = _normal_matrices(frame[active], settings, lining)
        normals[selected] = _unit(np.einsum('nij,nj->ni', matrices[local], normals[selected]))
    # The same rest-space delta goes to the Basis and every expression.
    _move(mesh, points, delta)
    if normals is not None:
        mesh.normals_split_custom_set(normals)
        mesh.update()


def _attachment_delta(points, matrix, settings, *, eye_surface=None):
    """Object space -> neutral skull -> centred mm. Return local displacement."""
    m = np.asarray(matrix)
    basis = m[:3, :3].T @ _ROT
    origin = m[:3, 3] @ _ROT * 1000. + _OFFSET
    frame = points @ basis * 1000. + origin
    delta = proportion_mm(frame, settings, ears=False)
    if eye_surface is not None and any(settings.get(key) for key in UPPER_CONTROLS):
        # Carry each globe with its socket, without stretching the iris as
        # the eyelid aperture changes. Leave the existing skull bind intact.
        delta += upper_mm(frame, settings, eyeball=eye_surface in ('Eye_L', 'Eye_R'))
    return delta @ np.linalg.inv(basis) * .001


def _sculpt_eyes(scene, settings):
    from tear_detail import LINING

    for name in ('Eye_L', 'Eye_R', 'Eyelids', LINING):
        ob = scene.objects[name]
        mesh = ob.data
        points = _read(mesh.vertices, 'co')
        delta = _attachment_delta(points, ob.matrix_world, settings, eye_surface=name)
        if not np.any(delta):
            continue
        if mesh.shape_keys:
            _move(mesh, points, delta)
        else:
            points += delta
            mesh.vertices.foreach_set('co', points.ravel())
            mesh.update()


def _sculpt_groom(groom, settings):
    from hairline import positions

    for ob in groom:
        if ob.type != 'CURVES':
            continue
        # Resolve the bone-parent transform at rest. Keep the original
        # shoulder-drape modifier live and never bake the current action.
        bone = ob.parent.data.bones[ob.parent_bone]
        rest = bone.matrix_local.copy()
        rest.translation = bone.tail_local
        matrix = ob.parent.matrix_world @ rest @ ob.matrix_parent_inverse @ ob.matrix_basis
        if ob.data.users > 1:
            ob.data = ob.data.copy()
        points = positions(ob.data)
        for start in range(0, len(points), 131072):
            chunk = points[start:start + 131072]
            chunk += _attachment_delta(chunk, matrix, settings)
        ob.data.attributes['position'].data.foreach_set('vector', points.ravel())
        ob.data.update_tag()


def apply_sculpt(scene, settings, groom=()):
    """Run once on the working copy, after the lip preset and before posing."""
    from eye_corner import fit_eye_corners
    fit_eye_corners(scene)
    if not settings or not any(settings.get(key) for key in
                               _LIPS + _NOSE + PROPORTIONS + LOWER_CONTROLS + UPPER_CONTROLS):
        return
    head = scene.objects[HEAD].data
    if head.get('Forma face sculpt'):
        return
    _sculpt_mesh(head, settings)
    if any(settings.get(key) for key in _LIPS + _HEAD + LOWER_CONTROLS):
        _sculpt_mesh(scene.objects['Mouth_Inside'].data, settings, lining=True)
    if any(settings.get(key) for key in _HEAD + UPPER_CONTROLS):
        _sculpt_eyes(scene, settings)
    if any(settings.get(key) for key in _HEAD):
        _sculpt_groom(groom, settings)
    head['Forma face sculpt'] = True
    bpy.context.view_layer.update()
