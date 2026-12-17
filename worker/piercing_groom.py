"""Part only the fitted facial strands which cross actual piercing surfaces.

The v48 beard uses 8-knot two-sided ribbons, the eye and lip guides use
8-knot five-sided tubes. A relative shape key preserves their topology,
materials, expression drivers and the unparted shape on the exported copy.
"""
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from head_surface import HEAD, _read, _unit

_KEY = 'Forma | Piercing clearance'
_RIBBONS = 'Forma | Inner chin fibers'


def _bvh(points, faces):
    return BVHTree.FromPolygons(points.reshape(-1, 3).tolist(), faces.reshape(-1, 3).tolist(),
                                all_triangles=True)


def _crossings(points, template, obstacle):
    """Indices of the crossed strands and the first knot of each cut segment."""
    faces = template + np.arange(len(points))[:, None, None] * points.shape[1]
    overlap = _bvh(points, faces).overlap(obstacle)
    if not overlap:
        return None
    face = np.fromiter((pair[0] for pair in overlap), dtype=int)
    return face // len(template), (face % len(template)) // (len(template) // 7)


def _sample(group, graph, pieces):
    """Use the evaluated jewelry and the actual triangulation in groom space."""
    obj = group['obj'].evaluated_get(graph)
    inv = np.linalg.inv(np.asarray(obj.matrix_world))
    points = _read(obj.data.vertices, 'co').reshape(-1, group['step'], 3)
    lower, upper = points.min(axis=1), points.max(axis=1)
    for item in pieces:
        mat = inv @ np.asarray(item.evaluated_get(graph).matrix_world)
        xyz = _read(item.data.vertices, 'co') @ mat[:3, :3].T + mat[:3, 3]
        reach = 0.005 / group['scale']
        lo, hi = xyz.min(0), xyz.max(0)
        possible = ((lower <= hi+reach) & (upper >= lo-reach)).all(axis=1)
        if not possible.any():
            continue
        ids = np.flatnonzero(possible)
        triangles = _read(item.data.loop_triangles, 'vertices', 3, 'i4')
        obstacle = _bvh(xyz, triangles)
        group['poses'].append((ids, points[ids], obstacle))
        near = np.flatnonzero(((lower <= hi) & (upper >= lo)).all(axis=1))
        if len(near):
            hit = _crossings(points[near], group['template'], obstacle)
            if hit:
                strand, knot = hit
                np.minimum.at(group['first'], near[strand], knot)


def _comb(group, skin):
    which = np.flatnonzero(group['first'] < 7)
    if not len(which):
        return 0
    obj, width = group['obj'], group['step']//8
    template = group['template']
    coords = _read(obj.data.vertices, 'co').reshape(-1, 8*width, 3)
    frame = np.asarray(obj.matrix_world)
    roots = coords[which, :width].mean(axis=1) @ frame[:3, :3].T + frame[:3, 3]
    # Keep roots seated. Comb around a post in the local tangent plane and
    # ease in the bend up to the first knot which needs to move.
    n = np.array([tuple(skin.find_nearest(p)[1]) for p in roots])
    lateral = _unit(np.cross(n, np.where((np.abs(n[:, 2]) < .95)[:, None],
                                         [0., 0., 1.], [0., 1., 0.])))
    up = np.cross(lateral, n)
    angles = np.arange(8)*np.pi/4.
    axes = (lateral[:, None, :]*np.cos(angles[:, None])
            + up[:, None, :]*np.sin(angles[:, None])) @ np.linalg.inv(frame[:3, :3]).T
    ease = np.minimum(1., np.arange(8)[None, :]/np.maximum(1., group['first'][which, None]))
    ease[group['first'][which] == 0] = 1.
    ease = np.repeat(ease, width, axis=1)
    delta = np.zeros_like(coords)
    pending = np.arange(len(which))
    # Reject each trial that still crosses any nearby piece in any sampled pose.
    distances = (.15, .3, .5, .75, 1., 1.3, 1.65, 2., 2.4, 2.8, 3.3, 3.8, 4.4)
    for i, radius in enumerate(distances[:8] + distances):
        if not len(pending):
            break
        # If a root sits behind the post, slide it along the skin, preserving
        # the entire strand's length and original bend.
        if i == 8:
            ease.fill(1.)
        trial = axes[pending, :, None, :]*ease[pending, None, :, None]*(radius*.001)
        valid = np.ones(trial.shape[:2], dtype=bool)
        for ids, sample, obstacle in group['poses']:
            _, idx, at = np.intersect1d(which[pending], ids, assume_unique=True, return_indices=True)
            si, d = np.nonzero(valid[idx])
            if not len(si):
                continue
            tested = sample[at[si]] + trial[idx[si], d]
            hit = _crossings(tested, template, obstacle)
            if hit:
                valid[idx[si[hit[0]]], d[hit[0]]] = False
        moved = valid.any(axis=1)
        delta[which[pending[moved]]] = trial[moved, np.argmax(valid[moved], axis=1)]
        pending = pending[~moved]
    count = len(which)-len(pending)
    if count:
        if not obj.data.shape_keys:
            obj.shape_key_add(name='Basis', from_mix=False)
        key = obj.shape_key_add(name=_KEY, from_mix=False)
        key.data.foreach_set('co', (coords+delta).ravel())
        key.value = 1.
        obj['Forma parted strands'] = count
        obj.data.update()
    return count


def part_facial_hair(scene, items):
    pieces = [item for item in items if item.parent and item.parent.name == HEAD]
    if not pieces:
        return {}
    rig, head = scene.objects['BodyRig'], scene.objects[HEAD]
    pose = rig.data.pose_position
    expressions = list(head.data.shape_keys.key_blocks)[1:]
    saved = [key.value for key in expressions]
    groups = []
    try:
        rig.data.pose_position = 'REST'
        for key in expressions:
            key.value = 0.
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        for obj in scene.objects:
            if obj.hide_render or obj.type != 'MESH':
                continue
            if obj.name != _RIBBONS and not obj.get('Forma strands'):
                continue
            if obj.data.shape_keys and _KEY in obj.data.shape_keys.key_blocks:
                continue
            step = 16 if obj.name == _RIBBONS else 40
            faces = _read(obj.data.loop_triangles, 'vertices', 3, 'i4')
            template = faces[:14 if step == 16 else 70]
            if template.max() >= step or len(obj.data.vertices) % step:
                raise ValueError('Unexpected facial strand layout on '+obj.name)
            groups.append(dict(obj=obj, step=step, template=template, poses=[],
                               scale=np.linalg.norm(np.asarray(obj.matrix_world)[:3, 0]),
                               first=np.full(len(obj.data.vertices)//step, 7)))
        skin = BVHTree.FromObject(head, graph)
        for key in [None]+expressions:
            if key:
                key.value = 1.
                bpy.context.view_layer.update()
            for group in groups:
                _sample(group, graph, pieces)
            if key:
                key.value = 0.
        return {group['obj'].name: _comb(group, skin) for group in groups}
    finally:
        for key, value in zip(expressions, saved):
            key.value = value
        rig.data.pose_position = pose
        bpy.context.view_layer.update()
