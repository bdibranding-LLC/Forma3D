"""Clean the scanned pinnae in the working copy of the Brandon head."""
import bpy
from skin_detail import feather_tint
import numpy as np

from head_surface import HEAD, _ramp, _read, _unit


def _folds(points, faces):
    """Angle-weighted shading across coincident ear seams, retaining creases."""
    _, welded = np.unique(np.rint(points * 1e6).astype('i4'), axis=0, return_inverse=True)
    welded = welded.ravel()
    tri = welded[faces]
    p = points[faces].astype('f8')
    normal = np.zeros((welded.max()+1, 3))
    for i in range(3):
        a = _unit(p[:, (i+1) % 3] - p[:, i])
        b = _unit(p[:, (i+2) % 3] - p[:, i])
        angle = np.arccos(np.clip((a * b).sum(1), -1., 1.))
        np.add.at(normal, tri[:, i], _unit(np.cross(a, b)) * angle[:, None])
    normal = _unit(normal)
    edges = tri[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2)
    u, v = np.unique(np.sort(edges, axis=1), axis=0).T
    # Do not smooth through the helix or average the back into the bowl.
    weight = _ramp((normal[u] * normal[v]).sum(1), .28, .77)[:, None]
    adjacent = np.zeros_like(normal)
    np.add.at(adjacent, u, weight * normal[v])
    np.add.at(adjacent, v, weight * normal[u])
    return _unit(normal + .62 * _unit(adjacent))[welded]


def refine_ears(scene):
    mesh = scene.objects[HEAD].data
    if mesh.get('Forma ear finish'):
        return
    p = _read(mesh.vertices, 'co')
    loops = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
    # Millimetres in the undeformed head, relative to the neutral skull.
    x, y, z = p.T * 1000.
    x, y, z = np.abs(x + 8.), y + 8., z - 9.
    region = (_ramp(x, 59., 69.) * _ramp(y, -36., -19.) *
              _ramp(y, 40., 22.) * _ramp(z, 1585., 1602.) * _ramp(z, 1702., 1682.))
    ear = _ramp(x, 67., 80.) * _ramp(z, 1672., 1663.)
    rim = _ramp(z, 1622., 1646.) * _ramp(z, 1675., 1663.)
    # Retain the scan at the lobe and the dark inner fold, and give the
    # area above the ear a gradual fade into the existing scalp shader.
    amount = region * (.43 + .19*ear + .31*rim)
    bowl = np.exp(-((y + 5.)/9.)**2 - ((z - 1628.)/13.)**2)
    tone = np.column_stack((.542 - .059*ear, .284 - .048*ear, .194 - .021*ear))
    tone *= (1. - .16*bowl[:, None])
    feather_tint(mesh, 2, "Ear", amount, tone)

    src = _read(mesh.corner_normals, 'vector')
    tri = loops.reshape(-1, 3)
    # A one-ring apron keeps the weights complete at the fade-out.
    sel = (region[tri] > 0.).any(axis=1)
    dst = _folds(p, tri[sel])
    alpha = region * (.85 + .15*ear)
    alpha[np.linalg.norm(dst, axis=1) < .9] = 0.
    a = alpha[loops, None]
    result = _unit((1. - a) * src + a * dst[loops])
    mesh.normals_split_custom_set(result.astype('f4'))
    mesh.update()
    mesh['Forma ear finish'] = True
    bpy.context.view_layer.update()
