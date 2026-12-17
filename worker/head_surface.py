"""Refine the Brandon studio head in object space, before posing or baking."""
import bmesh
import bpy
import numpy as np

HEAD = 'Brandon | unified head and neck'


def _read(seq, field, count=3, dtype='f4'):
    result = np.empty((len(seq), count), dtype=dtype)
    seq.foreach_get(field, result.ravel())
    return result


def _unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-12)


def _ramp(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0., 1.)
    return t * t * (3. - 2. * t)


def _smooth(points, triangles, passes):
    """Share directions across coincident scan islands, never weld the UVs."""
    _, ids = np.unique(np.rint(points * 1e6).astype('i4'), axis=0, return_inverse=True)
    ids = ids.ravel()
    faces = ids[triangles]
    a, b, c = points[triangles].transpose((1, 0, 2))
    areas = np.cross(b - a, c - a)
    n = np.zeros((ids.max() + 1, 3))
    for corners in faces.T:
        np.add.at(n, corners, areas)
    n = _unit(n)
    # Bilateral averaging avoids smoothing through nostrils and folded rims.
    edges = np.vstack((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]))
    i, j = np.unique(np.sort(edges, axis=1), axis=0).T
    for _ in range(passes):
        w = _ramp(np.einsum('ij,ij->i', n[i], n[j]), .35, .75)[:, None]
        total = np.zeros_like(n)
        np.add.at(total, i, n[j] * w)
        np.add.at(total, j, n[i] * w)
        n = _unit(.36 * n + .64 * _unit(total))
    return n[ids]


def _refine(mesh, coords, loops):
    # Use the rest skull, not the current pose. Split both sides of a UV
    # seam by the same rule. The outer ear, eyelids and the jaw are excluded.
    edges = _read(mesh.edges, 'vertices', 2, 'i4')
    _, y, z = coords.T
    cap = (z > 1.689) | ((z > 1.595) & (y > .034)) | ((z > 1.664) & (y > .012))
    a, b = coords[edges].transpose((1, 0, 2))
    chosen = np.flatnonzero(cap[edges].all(axis=1) & (np.linalg.norm(b - a, axis=1) > .004))
    # Hermite midpoint correction for curved edges, bounded for hair clearance.
    before = _smooth(coords, loops.reshape(-1, 3), 1)
    ends = edges[chosen]
    n1, n2 = before[ends].transpose((1, 0, 2))
    height = np.einsum('ij,ij->i', (b - a)[chosen], n2 - n1) / 8.
    shift = _unit(n1 + n2) * np.clip(height, 0., .00024)[:, None]
    def key(v):
        return tuple(np.rint(v * 1e6).astype('i4'))
    offsets = {key(mid): delta for mid, delta in zip((a + b)[chosen] * .5, shift)}
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.edges.ensure_lookup_table()
        cuts = [bm.edges[int(index)] for index in chosen]
        bmesh.ops.subdivide_edges(bm, edges=cuts, cuts=1, use_grid_fill=True)
        ngons = [face for face in bm.faces if len(face.verts) > 3]
        if ngons:
            bmesh.ops.triangulate(bm, faces=ngons)
        bm.to_mesh(mesh)
    finally:
        bm.free()
    new = _read(mesh.vertices, 'co')
    if not np.array_equal(new[:len(coords)], coords):
        raise RuntimeError('Refinement unexpectedly changed the original head.')
    delta = np.zeros_like(new)
    delta[len(coords):] = [offsets.get(key(p), (0., 0., 0.)) for p in new[len(coords):]]
    # Collinear scan-edge triangles can reverse their face normals when
    # transformed by the armature. Give each middle vertex eight microns
    # of altitude in the surface tangent plane, respecting face winding.
    triangles = loops.reshape(-1, 3)
    a, b, c = coords[triangles].astype('f8').transpose((1, 0, 2))
    opposite = np.stack([np.linalg.norm(edge, axis=1) for edge in (c-b, a-c, b-a)], axis=1)
    altitude = np.linalg.norm(np.cross(b-a, c-a), axis=1) / opposite.max(1).clip(1e-10)
    thin = np.flatnonzero((altitude < 1e-6) & (a[:, 2] > 1.55))
    middle = opposite[thin].argmax(1)
    mid = triangles[thin, middle]
    edge = coords[triangles[thin, (middle+2) % 3]] - coords[triangles[thin, (middle+1) % 3]]
    delta[mid] = _unit(np.cross(before[mid], edge)) * .000008
    # Preserve the motion deltas on every expression, including the Basis.
    for block in mesh.shape_keys.key_blocks:
        co = _read(block.data, 'co')
        co += delta
        block.data.foreach_set('co', co.ravel())
    new += delta
    mesh.vertices.foreach_set('co', new.ravel())
    mesh.update()
    return new


def refine_head(scene):
    mesh = scene.objects[HEAD].data
    if mesh.get('Forma refined scalp'):
        return
    p = _read(mesh.vertices, 'co')
    indices = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
    # Retain original split normals for features outside the repair area.
    original = _read(mesh.corner_normals, 'vector')
    attr = mesh.attributes.new('Forma source normals', 'FLOAT_VECTOR', 'CORNER')
    attr.data.foreach_set('vector', original.ravel())
    points = _refine(mesh, p, indices)
    attr = mesh.attributes['Forma source normals']
    origin = _unit(_read(attr.data, 'vector'))
    mesh.attributes.remove(attr)
    indices = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
    target = _smooth(points, indices.reshape(-1, 3), 3)
    # Coordinates relative to the scan's rest center, before the head control.
    x, depth, z = points.T
    x, front, z = np.abs(x + .008), -depth - .008, z - .009
    crown = _ramp(z, 1.662, 1.686)
    nape = _ramp(.022 - front, 0., .045) * _ramp(z, 1.485, 1.545)
    cheeks = _ramp(x, .016, .038) * _ramp(front, .018, .052) * _ramp(z, 1.56, 1.60)
    # Keep sharp eye, brow, lip, and nasal details, including the blink keys.
    lids = _ramp(np.abs(z - 1.650), .002, .012) + _ramp(x, .045, .056)
    cheeks *= .25 + .75 * np.minimum(1., lids)
    temple = _ramp(z, 1.62, 1.674) * _ramp(x, .04, .062)
    weight = np.maximum.reduce((crown, nape, cheeks, temple))
    ear = _ramp(x, .069, .081) * _ramp(.04 - abs(front), 0., .025) * _ramp(1.68 - z, 0., .012)
    weight *= 1. - .85 * ear
    weight[np.linalg.norm(target, axis=1) < .9] = 0.
    mix = weight[indices, None]
    result = _unit((1. - mix) * origin + mix * target[indices])
    mesh.normals_split_custom_set(result.astype('f4'))
    mesh.update()
    mesh['Forma refined scalp'] = len(points) - len(p)
    bpy.context.view_layer.update()
