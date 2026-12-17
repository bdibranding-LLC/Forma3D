"""Smooth weights across joined rows of the fitted zip hoodie's generated panels."""
import numpy as np
from mathutils.bvhtree import BVHTree

# Row counts and stitch counts from the original zip hoodie recipe. Each side
# contains a body and a sleeve grid with one repeated row at the rib seam.
_FLEECE = 121*104 + 129*68
_RIB = 12*104 + 13*68
_TRIM = ('Jacket_Welt', 'Jacket_Tape', 'Jacket_Drawcord', 'Zipper_Teeth',
         'Zipper_Track', 'Zipper_Pull', 'Zipper_Slider', 'Zipper_Tip')


def _points(obj):
    points = np.empty((len(obj.data.vertices), 3), dtype=np.float32)
    obj.data.vertices.foreach_get('co', points.ravel())
    return points


def _read(obj, bones):
    indices = {g.index: bones.index(g.name) for g in obj.vertex_groups if g.name in bones}
    weights = np.zeros((len(obj.data.vertices), len(bones)), dtype=np.float32)
    for v in obj.data.vertices:
        for entry in v.groups:
            if entry.group in indices:
                weights[v.index, indices[entry.group]] = entry.weight
    return weights


def _write(obj, weights, bones):
    # The fitted garment was just bound. Keep every existing group name and
    # create only the extra deform groups required by the shared panel.
    weights[weights < 1.e-5] = 0.
    sums = weights.sum(1, keepdims=True)
    if not np.all(sums > 0.):
        raise ValueError('Incomplete fitted hoodie weight data.')
    weights /= sums
    ids = list(range(len(weights)))
    for name, values in zip(bones, weights.T):
        group = obj.vertex_groups.get(name)
        if group:
            group.remove(ids)
        active = np.flatnonzero(values)
        if len(active):
            if not group:
                group = obj.vertex_groups.new(name=name)
            for index in active.tolist():
                group.add([index], float(values[index]), 'REPLACE')


def _smooth(panel, steps, closed=False):
    # Diffuse the rig weights along the knit rather than averaging neighboring
    # 3D points, which can accidentally mix a sleeve with the side seam.
    result = panel
    for _ in range(steps):
        p = np.pad(result, ((1, 1), (0, 0), (0, 0)), 'edge')
        p = (p[:-2] + 2 * p[1:-1] + p[2:]) * .25
        p = np.pad(p, ((0, 0), (1, 1), (0, 0)), 'wrap' if closed else 'edge')
        result = (p[:, :-2] + 2 * p[:, 1:-1] + p[:, 2:]) * .25
    return result


def _project(coords, weights, query):
    # Transfer from the nearest triangle on the *jacket*, never the underlying
    # body. Hardware originally acquired unrelated weights from the anatomy.
    idx = np.arange(len(coords)*coords.shape[1]).reshape(coords.shape[:2])[:-1, :-1].ravel()
    n = coords.shape[1]
    faces = np.vstack([np.stack((idx, idx+1, idx+n), 1),
                       np.stack((idx+1, idx+n+1, idx+n), 1)])
    vertices = coords.reshape(-1, 3)
    tree = BVHTree.FromPolygons(vertices.tolist(), faces.tolist(), all_triangles=True)
    hit = [tree.find_nearest(p) for p in query.tolist()]
    tri = faces[[i for _, _, i, _ in hit]]
    a, b, c = vertices[tri].transpose(1, 0, 2)
    d = np.array([q for q, _, _, _ in hit]) - a
    u, v = b-a, c-a
    normal = np.cross(u, v)
    denom = np.maximum(np.sum(normal*normal, axis=1), 1.e-18)
    wb = np.sum(normal*np.cross(d, v), axis=1) / denom
    wc = np.sum(normal*np.cross(u, d), axis=1) / denom
    factors = np.stack([1.-wb-wc, wb, wc], 1)
    field = weights.reshape(-1, weights.shape[-1])[tri]
    return np.einsum('ij,ijk->ik', factors, field).astype(np.float32)


def refine(meshes, rig):
    objects = {obj.name: obj for obj in meshes}
    fleece = objects.get('Jacket_Fleece')
    rib = objects.get('Jacket_Rib')
    if not (fleece and rib and len(fleece.data.vertices) == 2*_FLEECE and
            len(rib.data.vertices) == 2*_RIB and all(k in objects for k in _TRIM) and
            'Jacket_Seams' in objects and len(objects['Jacket_Seams'].data.vertices) == 13752):
        return False
    fp, rp = _points(fleece), _points(rib)
    def parts(f, r, side):
        f = f[side*_FLEECE:(side+1)*_FLEECE]
        r = r[side*_RIB:(side+1)*_RIB]
        return (f[:121*104].reshape(121,104,-1), r[:12*104].reshape(12,104,-1),
                f[121*104:].reshape(129,68,-1), r[12*104:].reshape(13,68,-1))
    panels = []
    for i in range(2):
        body, hem, sleeve, cuff = parts(fp, rp, i)
        if not (np.allclose(body[0], hem[-1], atol=1.e-5) and
                np.allclose(sleeve[-1], cuff[0], atol=1.e-5)):
            return False
        panels.append(np.concatenate((hem[:-1], body)))
    bones = sorted({g.name for obj in (fleece, rib) for g in obj.vertex_groups
                    if g.name in rig.data.bones and rig.data.bones[g.name].use_deform})
    if not {'DEF-spine.004', 'DEF-elbow-helper.L', 'DEF-elbow-helper.R',
            'DEF-shoulder-helper.L', 'DEF-shoulder-helper.R'}.issubset(bones):
        return False
    fw, rw = _read(fleece, bones), _read(rib, bones)
    # Stitch rows lie on the grid edge, the sleeve hem and the hood. Keep the
    # hood's own skinning. The first half additionally has a center-back cord.
    seams = objects['Jacket_Seams']
    seam_weights = _read(seams, bones)
    panel_weights = []
    for i in range(2):
        body, hem, sleeve, cuff = parts(fw, rw, i)
        weights = _smooth(np.concatenate((hem[:-1], body)), 20)
        # The bodice should not get dragged over the zip by a raised upper arm.
        limb = [j for j, name in enumerate(bones) if 'arm.' in name or 'elbow' in name]
        weights[:, :, bones.index('DEF-spine.004')] += weights[:, :, limb].sum(2)
        weights[:, :, limb] = 0.
        panel_weights.append(weights)
        body[:], hem[:] = weights[11:], weights[:12]
        arm = _smooth(np.concatenate((sleeve, cuff[1:])), 8, True)
        # Transfer the inner elbow crease toward the rig's bending helper,
        # with a smooth falloff along and around the sleeve.
        idx = np.arange(len(arm))[:,None]
        a = np.arange(68)[None,:]
        h = .85*np.exp(-.5*((idx-74.)/9)**2-.5*((a-16.)/5.)**2)
        arm *= 1.-h[:, :, None]
        arm[:, :, bones.index('DEF-elbow-helper.'+('R' if i else 'L'))] += h
        # Support the inner armhole from the shoulder while reaching forward,
        # without pinning the elbow or stretching the outer sleeve.
        reach = np.exp(-.5*((idx[:129]-44.)/16.)**2 - .5*((a-34.)/11.)**2)
        reach *= np.clip((57.-idx[:129])/6., 0., 1.)
        arm[:129] *= 1. - reach[:, :, None]
        arm[:129, :, bones.index('DEF-shoulder-helper.'+('R' if i else 'L'))] += reach
        sleeve[:], cuff[:] = arm[:129], arm[128:]
        start = 7119*i + 4122
        for row in (41, 128, 135):
            ring = np.vstack((arm[row], arm[row, :1]))
            seam_weights[start:start+69*9] = np.repeat(ring, 9, axis=0)
            start += 69*9
    _write(fleece, fw, bones)
    _write(rib, rw, bones)
    attachments = [objects[name] for name in _TRIM]
    seam_ids = np.r_[0:4122, 7119:7119+4122]
    query = np.concatenate([_points(o) for o in attachments] + [_points(seams)[seam_ids]])
    coords = np.concatenate((panels[0], panels[1][:, -2::-1]), 1)
    weights = np.concatenate((panel_weights[0], panel_weights[1][:, -2::-1]), 1)
    result = _project(coords, weights, query)
    start = 0
    for obj in attachments:
        end = start + len(obj.data.vertices)
        _write(obj, result[start:end], bones)
        start = end
    seam_weights[seam_ids] = result[start:]
    _write(seams, seam_weights, bones)
    return True
