"""Place rigid upright footwear in Brandon's rest space, then follow each foot."""
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# Same reference as the editor in Blender coordinates (X right, -Y forward, Z up).
_LENGTH = .331211
_FLOOR = .000216


def _bounds(obj, matrix):
    points = np.empty((len(obj.data.vertices), 3), 'f4')
    obj.data.vertices.foreach_get('co', points.ravel())
    basis = np.asarray(matrix)
    points = points @ basis[:3, :3].T + basis[:3, 3]
    return np.stack((points.min(0), points.max(0)))


def _extent(items):
    boxes = np.stack([_bounds(obj, matrix) for obj, matrix in items])
    return boxes[:, 0].min(0), boxes[:, 1].max(0)


def _local_pair(meshes):
    if len(meshes) != 2:
        return False
    # Some GLBs store two already aligned shoes, then turn them separately
    # for display. Discard the node transforms only for an obvious local pair.
    boxes = np.stack([_bounds(ob, Matrix.Identity(4)) for ob in meshes])
    sizes = boxes[:, 1] - boxes[:, 0]
    separation = abs(np.diff(boxes[:, :, 0].mean(axis=1))[0])
    return separation > .6 * sizes[:, 0].max() and np.all(sizes[:, 1] > 1.15 * sizes[:, 0])


def _duplicate(obj):
    other = obj.copy()
    obj.users_collection[0].objects.link(other)
    return other


def _split(obj, matrix, midpoint):
    # Split disconnected shoes contained in one mesh at the gap between them.
    # Preserve material slots, UVs and vertex colors on the retained faces.
    for side, piece in ((-1, _duplicate(obj)), (1, obj)):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        remove = [f for f in bm.faces if ((matrix @ f.calc_center_median()).x < midpoint) == (side > 0)]
        if len(remove) == len(bm.faces):
            bm.free()
            bpy.data.objects.remove(piece, do_unlink=True)
            continue
        bmesh.ops.delete(bm, geom=remove, context='FACES')
        piece.data = obj.data.copy()
        bm.to_mesh(piece.data)
        bm.free()
        piece.data.update()
        yield side, piece


def _pair(meshes):
    local = _local_pair(meshes)
    items = [(ob, Matrix.Identity(4) if local else ob.matrix_world.copy()) for ob in meshes]
    low, high = _extent(items)
    width, length = (high - low)[:2]
    if not local and width <= .85 * length:
        mirror = Matrix.Diagonal((-1., 1., 1., 1.))
        return {1: items, -1: [(_duplicate(ob), mirror @ matrix) for ob, matrix in items]}
    midpoint = (low[0] + high[0]) * .5
    pair = {1: [], -1: []}
    for obj, matrix in items:
        lo, hi = _bounds(obj, matrix)[:, 0]
        if local or lo >= midpoint or hi <= midpoint:
            pair[1 if (lo + hi) * .5 >= midpoint else -1].append((obj, matrix))
        else:
            for side, piece in _split(obj, matrix, midpoint):
                pair[side].append((piece, matrix))
    return pair


def _fit(items, side, adjustment):
    if not items:
        raise ValueError('Could not separate the two shoes. Turn off Fit to feet for manual placement.')
    lo, hi = _extent(items)
    length = hi[1] - lo[1]
    if not np.isfinite([lo, hi]).all() or length <= 1.e-8:
        raise ValueError('Footwear needs a nonzero heel-to-toe length.')
    source = (lo + hi) * .5
    source[2] = lo[2]
    target = Vector((side * .187005, -.09346, _FLOOR))
    pivot = Vector((side * .1844, -.001, _FLOOR))
    return (Matrix.Translation(pivot) @ adjustment @ Matrix.Translation(target - pivot)
            @ Matrix.Scale(_LENGTH / length, 4) @ Matrix.Translation(Vector(-source)))


def attach(scene, root, meshes, adjustment):
    """Bind the fitted pair in rest space, independent of the current take."""
    if any(ob.find_armature() for ob in meshes):
        raise ValueError('Fit to feet expects rigid footwear. Turn it off to keep an imported skeleton.')
    rig = scene.objects['BodyRig']
    pair = _pair(meshes)
    fitted = []
    label = root.name
    for side, anchor in ((1, root), (-1, _duplicate(root))):
        suffix = 'L' if side > 0 else 'R'
        bone = rig.data.bones['DEF-foot.' + suffix]
        anchor.name = label + ' | ' + suffix
        anchor.parent = rig
        anchor.parent_type = 'BONE'
        anchor.parent_bone = bone.name
        # Blender's bone parent space starts at the tail of the bone.
        tail = rig.matrix_world @ bone.matrix_local @ Matrix.Translation((0., bone.length, 0.))
        anchor.matrix_parent_inverse = tail.inverted()
        anchor.matrix_basis = _fit(pair[side], side, adjustment)
        for obj, matrix in pair[side]:
            obj.animation_data_clear()
            obj.parent = anchor
            obj.parent_type = 'OBJECT'
            obj.matrix_parent_inverse = Matrix.Identity(4)
            obj.matrix_basis = matrix
            fitted.append(obj)
    for name in ('Shoe_L', 'Shoe_R'):
        scene.objects[name].hide_render = True
        scene.objects[name].hide_set(True)
    bpy.context.view_layer.update()
    return fitted
