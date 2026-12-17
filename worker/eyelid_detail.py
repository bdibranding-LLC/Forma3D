"""Localized shading cleanup on the studio head, keeping lid motion intact."""
import bpy
from skin_detail import feather_tint
import numpy as np
from head_surface import HEAD, _read, _ramp, _unit


def _soft_normals(p, tri, centers, ids):
    # A millimetre grid in undeformed scan space keeps the smoothing radius
    # independent of the irregular and changing density of scan triangles.
    f = np.any(ids[tri], axis=1)
    a, b, c = p[tri[f]].transpose(1, 0, 2)
    area = np.cross(b - a, c - a)
    valid = _ramp(-_unit(area)[:, 1], -.1, .45)
    # Limit the influence of long, narrow triangles beside the tear duct.
    area = area * (valid / np.maximum(1., np.linalg.norm(area, axis=1) / 1.8))[:, None]
    samples = np.vstack(((a + b + c) / 3, (a*4 + b + c)/6,
                          (a + b*4 + c)/6, (a + b + c*4)/6))
    field = np.zeros((80, 60, 60, 3), 'f4')
    def locate(points):
        xyz = (points - centers + [40, 30, 30]).clip(.01, [78.99, 58.99, 58.99])
        i = xyz.astype('i4')
        return i, xyz-i
    # Filter each eye separately, without crossing the lash margin to
    # the eyeball, lid interior or adjacent, independently animated parts.
    i, w = locate(samples)
    vectors = np.tile(area, (4, 1))
    for corner in np.ndindex((2, 2, 2)):
        fac = np.where(corner, w, 1-w).prod(axis=1)
        np.add.at(field, tuple((i + corner).T), vectors * fac[:, None])
    for _ in range(4):
        for axis in (0, 1, 2):
            field = .5*field + .25*(np.roll(field, 1, axis) + np.roll(field, -1, axis))
    i, w = locate(p[ids])
    out = np.zeros((len(i), 3))
    for corner in np.ndindex((2, 2, 2)):
        out += np.where(corner, w, 1-w).prod(axis=1)[:, None] * field[tuple((i + corner).T)]
    return _unit(out)


def refine_lids(scene):
    mesh = scene.objects[HEAD].data
    if mesh.get("Forma lid shading"):
        return
    p = _read(mesh.vertices, 'co').astype('f8') * 1000.
    loops = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
    normals = _read(mesh.corner_normals, 'vector')
    out = normals.copy()
    tint = np.zeros(len(p))
    for side in (-1, 1):
        # Eye centers in the v48 scan's rest frame (mm).
        center = np.array([side * 30.89 - 5.75, -93.05 + side*1., 1659.])
        u, v, h = (p - center).T
        across = np.abs(u)
        # Short dark imprints in the skin texture below the lower lashes.
        # Follow the curved lid in rest space, fading before the cheek.
        crease = h + 6.3 - .012 * u**2
        marks = np.exp(-(crease / 3.1)**2) * _ramp(across, 16., 7.)
        tint += .61 * marks * _ramp(v, .5, -3.)
        # Skip the inner tear duct, opening and lashes. Fade out below the
        # cheekbone, before the brows and across the bridge of the nose.
        feather = _ramp(across, 27., 18.) * _ramp(v, 9., -.5) * _ramp(v, -30., -16.)
        lower = _ramp(h, -23., -15.) * _ramp(h, -2.8, -6.1)
        upper = _ramp(h, 2.8, 5.4) * _ramp(h, 12., 8.)
        corners = _ramp(across, 10., 16.) * _ramp(abs(h), 11., 5.)
        weight = feather * np.maximum.reduce((lower, upper, corners))
        zone = (across < 29.) & (abs(h) < 26.) & (v < 10.) & (v > -27.)
        target = np.zeros_like(p)
        target[zone] = _soft_normals(p, loops.reshape(-1, 3), center, zone)
        replace = weight[loops] > .001
        current = normals[replace]
        proposed = target[loops[replace]]
        # Preserve backfacing lid folds and keep the original crease.
        strength = _ramp(-current[:, 1], -.25, .4)
        strength *= _ramp((proposed*current).sum(axis=1), -.2, .35)
        alpha = .96 * weight[loops[replace]] * strength
        out[replace] = _unit(current + (proposed-current)*alpha[:, None])
    mesh.normals_split_custom_set(out)
    feather_tint(mesh, 0, "Lower lid", tint, np.broadcast_to((.48, .231, .17), p.shape))
    mesh.update()
    mesh['Forma lid shading'] = True
    bpy.context.view_layer.update()
