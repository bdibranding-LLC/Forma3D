"""Turn Forma3D Portrait hair ribbons into a static Unreal Alembic groom."""
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree


# src/portraitHair.js emits a capped scalp grid followed by pairs of
# triangles per ribbon segment. Validate the pattern before pairing edges.
_COLUMNS, _ROWS = 246, 17
_CAP_VERTICES = _COLUMNS * (_ROWS + 1) + 1
_CAP_FACES = _COLUMNS * (_ROWS * 2 + 1)


def _extract(hair):
    mesh = hair.data
    error = 'Expected an unmodified Forma3D Portrait hairstyle.'
    count = len(mesh.vertices) - _CAP_VERTICES
    faces = len(mesh.polygons) - _CAP_FACES
    if (count <= 0 or count % 2 or faces <= 0 or faces % 2
            or len(mesh.loops) != len(mesh.polygons) * 3):
        raise ValueError(error)
    tri = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('vertex_index', tri)
    cap = tri[:_CAP_FACES * 3].reshape(-1, 3)
    strips = tri[_CAP_FACES * 3:].reshape(-1, 6)
    ids = strips[:, 0]
    if (cap.max() >= _CAP_VERTICES or ids[0] != _CAP_VERTICES or ids[-1] + 4 != len(mesh.vertices)
            or not np.isin(np.diff(ids), [2, 4]).all()
            or not (strips - ids[:, None] == [0, 1, 2, 2, 1, 3]).all()):
        raise ValueError(error)
    starts = np.r_[0, (ids[1:][np.diff(ids) == 4] - _CAP_VERTICES) // 2, count // 2]
    if not np.isin(np.diff(starts), [5, 9, 10, 15, 17]).all():
        raise ValueError(error)
    points = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', points)
    transform = np.asarray(hair.matrix_world)
    world = points.reshape(-1, 3) @ transform[:3, :3].T + transform[:3, 3]
    if not np.isfinite(world).all():
        raise ValueError(error)
    scalp = BVHTree.FromPolygons(world[:_CAP_VERTICES].tolist(), cap.tolist(), all_triangles=True)
    return scalp, world[_CAP_VERTICES:].reshape(-1, 2, 3), starts


def _fan(paths, delta, width, t, rng):
    # Derive a frame from each ribbon so the groom follows the part, curls
    # and knot even where the direction of growth changes. Distances in m.
    def unit(a):
        return a / np.maximum(np.linalg.norm(a, axis=2, keepdims=True), 1e-10)

    across = unit(delta)
    tangent = np.gradient(paths, axis=1)
    outward = unit(np.cross(across, tangent))
    total = len(paths)
    # Neighbouring follicles fan out from the narrow base and gather
    # along the lock. Use one smooth bend per fibre instead of perturbing
    # control points independently, which kinks the shorter cuts.
    phase = rng.uniform(0., 2 * np.pi, (total, 1))
    envelope = np.minimum(width[:, None] * .37, .00053)
    turn = phase + t * rng.uniform(1.8, 4.8, (total, 1))
    spread = envelope * (.98 - .72 * np.sin(np.pi * t))
    paths += across * (spread * np.cos(turn))[:, :, None]
    # A few hairs separate from the clump, at varying lengths and heights.
    escape = rng.random((total, 1)) ** 12 * np.minimum(width[:, None], .0012)
    lift = np.sin(turn) * envelope * .64 + escape * t**2
    paths += outward * lift[:, :, None]
    paths += tangent * (rng.uniform(-.31, .13, (total, 1)) * t**2)[:, :, None]


def _strands(hair):
    scalp, edges, starts = _extract(hair)
    rng = np.random.default_rng(42717)
    sizes, positions, radii = [], [], []
    # Work in batches of equal resolution. Spread individual fibres within
    # the width of each original lock, preserving its part, curls and taper.
    lengths = np.diff(starts)
    for n in np.unique(lengths):
        indices = starts[:-1][lengths == n]
        ribbon = edges[indices[:, None] + np.arange(n)]
        left, right = ribbon[:, :, 0], ribbon[:, :, 1]
        width = np.linalg.norm(right - left, axis=2).max(axis=1)
        counts = np.clip(np.ceil(width / .00015), 1, 22).astype(int)
        band = np.repeat(np.arange(len(indices)), counts)
        total = len(band)
        lane = np.arange(total) - (np.cumsum(counts) - counts)[band]
        u = (lane + rng.uniform(.15, .85, total)) / counts[band]
        t = np.linspace(0., 1., n)
        delta = (right - left)[band]
        paths = left[band] + delta * u[:, None, None]
        if hair.active_material and hair.active_material.get('formaHair') == 'locks-v2':
            _fan(paths, delta, width[band], t, rng)
        else:
            # Older Portrait projects keep the same strand placement.
            paths += rng.uniform(-1, 1, paths.shape) * (.000038 + .00018 * t**2)[None, :, None]
        for i, p in enumerate(paths[:, 0]):
            paths[i, 0] = scalp.find_nearest(p)[0]
        diameter = rng.uniform(.006, .009, size=(total, 1)) * (1. - .86 * t**2.4)
        # Fine hairline wisps stay finer than terminal hairs after the
        # ribbon is expanded into individual strands. Width is in metres.
        diameter *= np.clip(width[band, None] / .00027, .50, 1.)
        # UE's FBX basis is (X, -Y, Z) in cm. Blender's Alembic writer
        # converts (x,y,z) to (x,z,-y), so precompose the inverse here.
        positions.append(paths[:, :, [0, 2, 1]].reshape(-1, 3) * [100., -100., -100.])
        radii.append(diameter.flatten() * .5)
        sizes.extend([int(n)] * total)
    return (sizes, np.concatenate(positions).astype(np.float32),
            np.concatenate(radii).astype(np.float32), len(lengths))


def export_groom(hair, output):
    """Export just the strands. The matching FBX retains the root cap."""
    output = Path(output)
    if output.suffix.lower() != '.abc' or not output.is_absolute():
        raise ValueError('Expected an absolute Alembic groom path.')
    if output.exists():
        raise FileExistsError(output)
    sizes, positions, radii, locks = _strands(hair)
    context = bpy.context
    selected, active = list(context.selected_objects), context.view_layer.objects.active
    curves = bpy.data.hair_curves.new('Forma3D_Scalp')
    obj = bpy.data.objects.new(curves.name, curves)
    try:
        curves.add_curves(sizes)
        curves.set_types(type='POLY')
        curves.attributes['position'].data.foreach_set('vector', positions.ravel())
        curves.attributes.new('radius', 'FLOAT', 'POINT').data.foreach_set('value', radii)
        context.scene.collection.objects.link(obj)
        for item in selected:
            item.select_set(False)
        obj.select_set(True)
        context.view_layer.objects.active = obj
        frame = context.scene.frame_current
        result = bpy.ops.wm.alembic_export(
            filepath=str(output), selected=True, flatten=True, curves_as_mesh=False,
            start=frame, end=frame, init_scene_frame_range=False, check_existing=False,
            as_background_job=False, export_custom_properties=False, use_instancing=False)
        if 'FINISHED' not in result or not output.is_file() or not output.stat().st_size:
            raise RuntimeError('Blender could not export the Portrait groom.')
    finally:
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.hair_curves.remove(curves)
        for item in selected:
            item.select_set(True)
        context.view_layer.objects.active = active
    return {'strands': len(sizes), 'locks': locks, 'points': len(radii), 'units': 'cm',
            'widths': 'per vertex', 'up': '+Z', 'forward': '+Y',
            'rotation': [0, 0, 0], 'scale': [1, 1, 1]}
