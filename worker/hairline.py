"""Apply the viewport's millimetre hairline controls to editable Blender curves."""
import json
import os
from pathlib import Path

import numpy as np

SCALP = Path(os.environ.get('FORMA_LIBRARY', Path(__file__).resolve().parents[1])) / 'public' / 'hair' / 'scalp.json'
VIEW = np.array([[1., 0., 0.], [0., 0., 1.], [0., -1., 0.]])
LIMITS = {'height': (-15, 15), 'left': (-15, 15), 'right': (-15, 15), 'peak': (0, 12)}


def settings(raw):
    if raw is None:
        return None
    if not isinstance(raw, dict) or raw.keys() - LIMITS.keys():
        raise ValueError('Expected hairline adjustments in millimetres.')
    result = {}
    for key, (low, high) in LIMITS.items():
        value = raw.get(key, 0)
        if type(value) is not int or not low <= value <= high:
            raise ValueError(f'Expected hairline {key} in whole millimetres from {low} to {high}.')
        result[key] = value
    return result if any(result.values()) else None


def surface(scalp):
    """Bilinear radial distance to the preview scalp at two angles in radians."""
    step = scalp['stepsPerDegree']
    cols = (scalp['azMax'] - scalp['azMin']) * step + 1
    grid = np.asarray(scalp['radii']).reshape(-1, cols)

    def sample(az, polar):
        x = np.clip((np.degrees(az) - scalp['azMin']) * step, 0, cols-1)
        y = np.clip((np.degrees(polar) - scalp['polarMin']) * step, 0, len(grid)-1)
        i = np.minimum(x.astype(int), cols-2)
        j = np.minimum(y.astype(int), len(grid)-2)
        u, v = x-i, y-j
        top = grid[j,i]*(1-u) + grid[j,i+1]*u
        bottom = grid[j+1,i]*(1-u) + grid[j+1,i+1]*u
        return top*(1-v) + bottom*v

    return sample


def smoothstep(low, high, x):
    u = np.clip((x-low)/(high-low), 0., 1.)
    return u*u*(3.-2.*u)


def root_offsets(roots, line, origin, sample):
    """Match src/hairline.js. Preserve each root's original depth in the scalp."""
    relative = roots - origin
    x, y, z = relative.T
    horizontal = np.hypot(x, z)
    radius = np.hypot(y, horizontal)
    az = np.arctan2(x, z)
    polar = np.arctan2(horizontal, y)
    a, t = np.abs(np.degrees(az)), np.degrees(polar)
    f = smoothstep(15, 46, t)*(1-smoothstep(67, 81, t))
    front = (1-smoothstep(17, 46, a))*f
    peak = (1-smoothstep(0, 18, a))*f
    side = (smoothstep(14, 42, a)*(1-smoothstep(55, 75, a)) *
            smoothstep(20, 54, t)*(1-smoothstep(80, 99, t)))
    temple = side*np.where(az > 0, line['left'], line['right'])
    lift = line['height']*front + .65*temple - line['peak']*peak
    active = (lift != 0) | (temple != 0)
    delta = np.zeros_like(relative)
    if np.any(active):
        r, u, v = radius[active], az[active], polar[active]
        u2 = u + np.sign(u)*.00076*temple[active]/np.maximum(.06, horizontal[active])
        v2 = v - .001*lift[active]/r
        r2 = r + sample(u2, v2) - sample(u, v)
        h2 = r2*np.sin(v2)
        delta[active] = np.column_stack((h2*np.sin(u2), r2*np.cos(v2), h2*np.cos(u2))) - relative[active]
    return delta


def deform(local, posed, basis, line, origin, sample):
    """Return deltas to local space, blending by arc length along each fiber."""
    offsets = root_offsets(posed[:, 0], line, origin, sample) @ np.linalg.inv(basis).T
    active = np.flatnonzero(np.any(offsets != 0., axis=1))
    for start in range(0, len(active), 4096):
        idx = active[start:start+4096]
        distances = np.linalg.norm(np.diff(posed[idx], axis=1), axis=2)
        arc = np.zeros((len(idx), posed.shape[1]))
        np.cumsum(distances, axis=1, out=arc[:, 1:])
        weight = 1. - smoothstep(.012, .085, arc)
        local[idx] += offsets[idx, None, :] * weight[:, :, None]


def positions(curves):
    points = np.empty((len(curves.points), 3), 'f4')
    curves.attributes['position'].data.foreach_get('vector', points.ravel())
    return points


def _settle_crown(local, posed, basis):
    """Match denseGeometry.js on Wavy's two elevated loops above the part."""
    def fade(t):
        t = np.clip(t, 0., 1.)
        return t*t*(3.-2.*t)

    x, y, z = np.moveaxis(posed, 2, 0)
    x = np.abs(x+.006)
    d = np.maximum(y-1.753+2.9*np.maximum(0., z-.01)**2+.8*x*x, 0.)
    length = np.linalg.norm(posed-posed[:, :1], axis=2)
    bend = fade((length-.006)/.036)*fade((z+.033)/.040)*fade((.062-x)/.022)
    drop = np.where(y >= 1.712, .84*bend*d*d/(d+.010), 0.)
    local -= drop[..., None]*np.linalg.inv(basis)[:, 1]
    y -= drop


def apply(scene, objects, line, slot=None):
    """Edit the active style in the same frame as FHR2 before selecting a move."""
    import bpy
    from catalog_hair import studio_alignment

    scalp = json.loads(SCALP.read_bytes())
    sample = surface(scalp)
    pieces = [ob for ob in objects if ob.type == 'CURVES']
    if not pieces:
        raise ValueError('Could not locate the selected scalp hair.')
    for ob in pieces:
        if ob.data.users > 1:
            ob.data = ob.data.copy()
    if slot is not None:
        scene['Hair style'] = slot
        scene.update_tag()
        alignment = VIEW @ studio_alignment(scene)
        graph = bpy.context.evaluated_depsgraph_get()
    for ob in pieces:
        curves = ob.data
        offsets = np.empty(len(curves.curves) + 1, 'i4')
        curves.curve_offset_data.foreach_get('value', offsets)
        knots = offsets[1]
        if knots < 2 or not np.all(np.diff(offsets) == knots):
            raise ValueError('Expected fixed knot counts within each hair piece.')
        local = positions(curves)
        if slot is None:
            # Standalone pieces already use the centered basis. The parent
            # carries the user's position, rotation and scale independently.
            basis = VIEW
            posed = local @ basis.T
        else:
            evaluated = ob.evaluated_get(graph)
            transform = alignment @ np.asarray(evaluated.matrix_world)
            basis = transform[:, :3]
            posed = positions(evaluated.data) @ basis.T + transform[:, 3]
        # Carry only the change back into editable rest space. Baking the
        # evaluated positions would apply the shoulder drape twice.
        if slot == 2:
            _settle_crown(local.reshape(-1, knots, 3), posed.reshape(-1, knots, 3), basis)
        if line:
            deform(local.reshape(-1, knots, 3), posed.reshape(-1, knots, 3), basis,
                   line, scalp['origin'], sample)
        curves.attributes['position'].data.foreach_set('vector', local.ravel())
        curves.update_tag()
    if line:
        scene['Forma hairline mm'] = line
    bpy.context.view_layer.update()
