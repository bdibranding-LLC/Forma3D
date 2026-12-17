"""Estimate line of sight to mesh intersections in wardrobe animation scans.

Use evaluated object-local meshes with identity transforms, like BVHTree.FromObject.
Counts are contacted polygon pairs with at least one clear ray, not pixel counts or
a proof of invisibility. The probe uses both sides of open clothing panels.
"""
from collections import defaultdict

import numpy as np


def _triangles(graph, objects):
    """Collect only contacting faces. Expand evaluated quads/ngons using Blender's tessellation."""
    result = {}
    for obj, face_ids in objects.items():
        mesh = obj.evaluated_get(graph).data
        xyz = np.empty((len(mesh.vertices), 3), dtype=np.float32)
        mesh.vertices.foreach_get('co', xyz.ravel())
        faces = {i: tuple(mesh.polygons[i].vertices) for i in face_ids}
        extra = {i: [] for i, indices in faces.items() if len(indices) != 3}
        if extra:
            loops = mesh.loop_triangles
            ids = np.empty(len(loops), dtype=np.int32)
            loops.foreach_get('polygon_index', ids)
            for j in np.flatnonzero(np.isin(ids, list(extra))).tolist():
                extra[ids[j]].append(tuple(loops[j].vertices))
        result[obj] = {i: xyz[list(extra.get(i, (indices,)))]
                       for i, indices in faces.items()}
    return result


def _unit(vec):
    length = np.linalg.norm(vec, axis=-1, keepdims=True)
    return vec / np.maximum(length, 1.e-20)


def _dot(a, b):
    return np.einsum('...i,...i->...', a, b)


def _interval(tri, origin, normal, direction):
    """Endpoints of a triangle-plane cut, ordered by distance along the intersection line."""
    delta = _dot(tri - origin[:, None], normal[:, None])
    following = np.roll(delta, -1, axis=1)
    cuts = ((delta <= 1.e-8) & (following >= -1.e-8)) | ((following <= 1.e-8) & (delta >= -1.e-8))
    denom = delta - following
    t = np.divide(delta, denom, out=np.zeros_like(delta), where=np.abs(denom) > 1.e-14)
    p = tri + np.clip(t, 0., 1.)[:, :, None] * (np.roll(tri, -1, axis=1) - tri)
    s = _dot(p, direction[:, None])
    lo = np.where(cuts, s, np.inf).min(axis=1)
    hi = np.where(cuts, s, -np.inf).max(axis=1)
    return lo, hi, p[np.arange(len(p)), np.where(cuts, s, np.inf).argmin(axis=1)]


def _contacts(a, b):
    na = _unit(np.cross(a[:, 1]-a[:, 0], a[:, 2]-a[:, 0]))
    nb = _unit(np.cross(b[:, 1]-b[:, 0], b[:, 2]-b[:, 0]))
    tangent = _unit(np.cross(na, nb))
    start, end, anchor = _interval(a, b[:, 0], nb, tangent)
    left, right, _ = _interval(b, a[:, 0], na, tangent)
    lo, hi = np.maximum(start, left), np.minimum(end, right)
    good = (lo <= hi + 2.e-7) & (np.abs(_dot(na, nb)) < 1.-1.e-12)
    mid = np.empty_like(anchor)
    mid[good] = anchor[good] + (((lo[good] + hi[good])*.5 - start[good])[:, None] * tangent[good])
    # BVH overlap can report nearly coplanar contacts. Estimate their location
    # near the closest vertices instead of probing either polygon's distant center.
    if not np.all(good):
        aa, bb = a[~good], b[~good]
        d = aa[:, :, None] - bb[:, None, :]
        nearest = _dot(d, d).reshape(len(d), 9).argmin(1)
        rows = np.arange(len(d))
        mid[~good] = (aa[rows, nearest//3] + bb[rows, nearest%3])*.5
    # The four open wedges around the contact line. Oblique directions catch
    # exposed gaps between folds even when the normal bisectors are occluded.
    u, v = _unit(na+nb), _unit(na-nb)
    rays = np.stack((u, -u, v, -v, u+tangent, u-tangent, -u+tangent, -u-tangent), axis=1)
    return mid, _unit(rays), good


def exposed(graph, trees, collisions, positions=None):
    """Return estimated visible polygon-pair counts for each key in collisions."""
    counts = dict.fromkeys(collisions, 0)
    objects = defaultdict(set)
    for (a, b), hits in collisions.items():
        for i, j in hits:
            objects[a].add(i)
            objects[b].add(j)
    if not objects:
        return counts
    faces = _triangles(graph, objects)
    lhs, rhs, indices = [], [], []
    for pair, hits in collisions.items():
        a, b = pair
        for n, (i, j) in enumerate(hits):
            for x in faces[a][i]:
                for y in faces[b][j]:
                    lhs.append(x)
                    rhs.append(y)
                    indices.append((pair, n))
    if not indices:
        return counts
    mid, rays, exact = _contacts(np.asarray(lhs, dtype=float), np.asarray(rhs, dtype=float))
    # A hit on a polygon is a hit on at least one, not necessarily all, of
    # its component triangles. Retain approximate contacts only when the pair
    # has no resolved cut (near-parallel faces).
    resolved = {key for key, ok in zip(indices, exact) if ok} if not exact.all() else set()
    # Check large surfaces first. BVH ray_cast rejects rays outside the tree
    # bounds and returns immediately on misses. Stop once any surface occludes.
    casts = [trees[o].ray_cast for o in sorted(trees, key=lambda obj: -len(obj.data.polygons))]
    seen = set()
    for key, origin, directions, ok in zip(indices, mid.tolist(), rays.tolist(), exact):
        if key in seen or (not ok and key in resolved):
            continue
        for x, y, z in directions:
            if x == y == z == 0.:
                continue
            start = (origin[0]+x*.00015, origin[1]+y*.00015, origin[2]+z*.00015)
            direction = (x, y, z)
            for cast in casts:
                if cast(start, direction)[0] is not None:
                    # Adjacent triangles tend to lie behind the same layer.
                    if cast is not casts[0]:
                        casts.remove(cast)
                        casts.insert(0, cast)
                    break
            else:
                counts[key[0]] += 1
                if positions is not None:
                    positions.setdefault(key[0], []).append(origin)
                seen.add(key)
                break
    return counts
