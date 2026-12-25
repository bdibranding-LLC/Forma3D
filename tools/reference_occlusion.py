"""Local, short-range ambient occlusion for fitted GLB assets. Run in Blender."""
import numpy as np
from reference_apply import raster, unit


def visibility(xyz, faces, radius=12., rays=64):
    """Area-weighted vertex normals, duplicate seam vertices welded for ray tests only."""
    from mathutils.bvhtree import BVHTree
    if radius <= 0 or rays < 1:
        raise ValueError("Use a positive radius and ray count")
    points, index = np.unique(np.asarray(xyz, dtype=float), axis=0, return_inverse=True)
    index = index.reshape(-1)
    triangles = index[faces]
    tree = BVHTree.FromPolygons(points.tolist(), triangles.tolist(), all_triangles=True)
    a, b, c = points[triangles].transpose(1, 0, 2)
    area = np.cross(b-a, c-a)
    normal = np.zeros_like(points)
    for j in range(3):
        np.add.at(normal, triangles[:, j], area)
    normal = unit(normal)
    tangent = unit(np.cross(np.eye(3)[np.argmin(abs(normal), axis=1)], normal))
    bitangent = np.cross(normal, tangent)
    origins = (points + normal * (radius * .004)).tolist()
    blocked = np.zeros(len(points))
    # Cosine-weighted Fibonacci hemisphere. Deterministic samples limit noise in folds.
    for i in range(rays):
        angle = 2.399963229728653 * i
        r = np.sqrt((i + .5) / rays)
        d = r * (np.cos(angle)*tangent + np.sin(angle)*bitangent) + np.sqrt(1-r*r)*normal
        for k, direction in enumerate(d.tolist()):
            dist = tree.ray_cast(origins[k], direction, radius)[3]
            if dist is not None:
                blocked[k] += (1.0 - (dist/radius)**2)**2
    return (1. - np.clip(blocked/rays, 0., 1.))[index]


def occlusion_map(mesh, size, mm_per_unit=1., radius=12., rays=64, margin=6):
    xyz = mesh.xyz * mm_per_unit
    weights = visibility(xyz, mesh.faces, radius, rays)
    extent = float(np.abs(xyz).max()) + 1.
    cfg = dict(mmPerUnit=mm_per_unit, origin=[0., 0., 0.], bounds=[extent, -extent, extent, -extent])
    ids, samples, _ = raster(mesh, cfg, size, attributes=weights[:, None])
    result = np.full((size,size), 255, dtype=np.uint8)
    result.flat[ids] = np.rint(samples[:,3] * 255).astype('u1')
    valid = np.zeros_like(result, dtype=bool)
    valid.flat[ids] = True
    # Grow each island into empty texels only. No wrapping across atlas edges.
    for _ in range(margin):
        next_mask = valid.copy()
        for axis in (0,1):
            for sign in (-1,1):
                mask = np.roll(valid, sign, axis) & ~next_mask
                mask[(0 if sign > 0 else -1) if axis == 0 else slice(None),
                     (0 if sign > 0 else -1) if axis == 1 else slice(None)] = False
                result[mask] = np.roll(result, sign, axis)[mask]
                next_mask |= mask
        valid = next_mask
    return result
