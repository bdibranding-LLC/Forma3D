"""Non-destructive attachment for the Me3D beard on Brandon's v48 jaw."""
import json
import os
from pathlib import Path
import struct

import bpy
import numpy as np

_BEARD = 'Me3D beard | trimmed cosmetic perimeter'
_KEY = 'Forma | Fit beard to jaw'
_FIBERS = {
    'full': 'beard.hair',
    'short': 'beard-short.hair',
    'goatee': 'beard-goatee.hair',
    'stubble': 'beard-stubble.hair',
    'mustache': 'beard-mustache.hair',
}
# blender/export_beard_fibers.py writes the upper-lip guides last. The full
# cut also has 880 downturned corner strands, and stubble uses a shorter set.
# Store the total too so a future rebake cannot silently trim the wrong guides.
_LIP_GUIDES = {
    'full': (19042, 1550 + 880),
    'short': (23591, 1550),
    'goatee': (6112, 1550),
    'stubble': (22764, 680),
}


def _dyed(pigment, dye):
    if dye is None:
        return pigment
    luma = pigment @ np.array([.2126, .7152, .0722])
    variation = np.clip((np.maximum(luma, 0.) / .13)**.4, .4, 1.7)
    return np.minimum(1., variation[..., None] * dye)


def _ramp(a, b, t):
    weight = np.clip((t - a) / (b - a), 0, 1)
    return weight * weight * (3 - 2 * weight)


def _coords(block):
    pts = np.empty((len(block), 3), dtype='f4')
    block.foreach_get('co', pts.ravel())
    return pts


# Neutral donor-to-jaw frame (mm), measured on the centered A pose.
_FRAME = np.array([[231.461, -.188, -1.234],
                      [.243, 231.238, 10.232],
                      [1.224, -10.233, 231.235]])
_ORIGIN = np.array([3.238, .704, 1552.459])


def _fit(points):
    # Work in the scan's own shape-key space, never a moving world transform.
    x, y, z = (points @ _FRAME.T + _ORIGIN).T
    side, depth = np.abs(x), -y

    # Follow the back edge of the donor chin. Only roll that edge up to
    # meet the skin. Keep the tip, front and lip completely stationary.
    edge = np.interp(side, [0, 12, 23, 34, 45, 55, 65], [63, 60, 58, 57, 47, 29, 20])
    lift = np.interp(side, [0, 7, 15, 23, 32, 40, 47, 55], [18, 17, 15, 12, 9, 6, 3, 0])
    inner = _ramp(31, 4, depth - edge) * _ramp(1570, 1542, z)
    rise = inner * lift

    # Ease the rear edge of each sideburn into the curved cheek. The
    # original cheek-follow and expression keys remain additive.
    rear = _ramp(57, 71, side) * _ramp(66, 33, depth) * _ramp(1554, 1584, z)
    inset = rear * np.interp(z, [1560, 1585, 1604, 1625, 1648, 1658],
                             [2, 6.6, 5.8, 4, 2, 0])
    # The temple projects farther out than the lower cheek, especially
    # above the right ear. Keep the upper scan intact there.
    inset *= _ramp(1623., 1596., z)
    # Retire the donor's few oversized pointed tips into the cheek where
    # the finer hairs below take over, without cutting the lower sideburn.
    tip = _ramp(1620., 1641., z) * _ramp(52., 43., depth) * _ramp(60., 69., side)
    inset += tip * np.where(x < 0., 5.9, 3.8)
    delta = np.column_stack((-np.sign(x) * inset, .16 * rise, rise))
    # The ear trim and the facial perimeter deliberately remain transparent.
    underside = _ramp(40, 22, side) * _ramp(1549, 1536, z) * _ramp(96, 78, depth)
    return delta @ np.linalg.inv(_FRAME.T), underside


def _cheek_line(angle):
    # Upper edge of the dense scan, in the jaw frame. The angle increases
    # from the chin to the ear. Stop before the separate sideburn blend.
    return np.interp(angle, [13, 16, 19, 23, 26, 29, 32, 36, 40, 45, 49, 54, 58, 62],
                     [1573, 1575, 1572, 1568, 1568, 1573, 1580, 1591, 1600, 1609, 1616, 1622, 1626, 1629])


def _cheek_surface(scene):
    from mathutils.bvhtree import BVHTree

    # Place the neutral head (before the armature) in the same mm frame
    # as the donor. The surface is identical regardless of the selected move.
    mesh = scene.objects['Brandon | unified head and neck'].data
    p = _coords(mesh.vertices)
    transform = np.array([[999.48376, 32.12568, 0.],
                          [-32.12566, 999.48390, 0.],
                          [0., 0., 1000.]])
    points = p @ transform.T + [8.72776, 4.73665, -8.9686]
    mesh.calc_loop_triangles()
    tri = np.empty((len(mesh.loop_triangles), 3), 'i4')
    mesh.loop_triangles.foreach_get('vertices', tri.ravel())
    selected = (points[:, 2] > 1520.) & (points[:, 1] < -7.)
    tree = BVHTree.FromPolygons(points.tolist(), tri[selected[tri].all(axis=1)].tolist(),
                               all_triangles=True)

    def radius(direction, height):
        hits = [tree.ray_cast((x*150., y*150., z), (-x, -y, 0.))[3]
                for (x, y), z in zip(direction.reshape(-1, 2), height.ravel())]
        return 150. - np.asarray(hits, dtype=float).reshape(height.shape)
    return radius


def _feather_edges(points, radius):
    # Fold only the upper lip of the coarse beard surface into the cheek.
    # Hold the lower jaw, chin, moustache and previously fitted roots.
    p = points @ _FRAME.T + _ORIGIN
    x, y, z = p.T
    angle = np.degrees(np.arctan2(np.abs(x), -y))
    above = z - _cheek_line(angle)
    blend = _ramp(13., 17., angle) * _ramp(62., 55., angle)
    blend *= _ramp(-12., .0, above) * _ramp(1638., 1626., z)
    selected = blend > 0.
    xy = p[selected, :2]
    r = np.linalg.norm(xy, axis=1)
    outward = xy / r[:, None]
    gap = r - radius(outward, z[selected])
    distance = np.where(np.isfinite(gap), np.clip(gap + .65, 0., 8.), 0.)
    delta = np.zeros_like(p)
    delta[selected, :2] = -outward * (distance * blend[selected])[:, None]
    return delta @ np.linalg.inv(_FRAME.T)


def _cheek_fibers(radius, t):
    # Roots sink into actual cheek sections. Follow the beard's downward,
    # outward growth with a gentle curl, then taper into its thicker body.
    rng = np.random.default_rng(91754)
    n = 1600
    angle = rng.uniform(14., 57.5, (2*n, 1))
    side = np.repeat([1., -1.], n)[:, None]
    start = _cheek_line(angle) + rng.triangular(-6., 1.5, 7., angle.shape)
    length = rng.uniform(8., 18., angle.shape)
    height = start - length * t
    wave = np.sin(np.pi*t)
    rake = np.interp(angle, [15, 25, 36, 50, 58], [-1.5, .5, 2.5, 3., 1.5])
    az = angle + (rake + rng.normal(0., 1.1, angle.shape))*t
    az += wave*rng.normal(.25, .56, angle.shape) + np.sin(2*np.pi*t)*rng.normal(0., .18, angle.shape)
    rad = np.radians(az)
    direction = np.stack((side*np.sin(rad), -np.cos(rad)), axis=-1)
    dist = radius(direction, height)
    valid = np.isfinite(dist).all(axis=1)
    depth = np.maximum(0., _cheek_line(az) - height)
    pitch = np.interp(angle, [15, 25, 35, 43, 52, 58], [.45, .68, .33, .43, .49, .42])
    offset = depth * pitch + rng.uniform(.2, 1.6, angle.shape)*wave
    offset += np.sin(2*np.pi*t)*rng.normal(0., .24, angle.shape)
    offset = -1.5 + _ramp(0., .28, t)*(offset + 1.5)
    xy = (dist + offset)[..., None]*direction
    cheek = np.concatenate((xy, height[..., None]), axis=-1)[valid]

    # A small opening in the donor lies directly below the left ear.
    # Keep these short infill hairs below the lobe and behind the scan.
    n = 220
    az = rng.uniform(61., 67., (n, 1)) + rng.uniform(1., 3., (n, 1))*t
    az += rng.normal(0., .35, (n, 1))*wave
    height = rng.uniform(1599., 1603., (n, 1)) - rng.uniform(13., 17., (n, 1))*t
    rad = np.radians(az)
    direction = np.stack((np.sin(rad), -np.cos(rad)), axis=-1)
    dist = radius(direction, height)
    offset = -1.5 + _ramp(0., .31, t) * rng.uniform(2.5, 3.8, (n, 1))
    xy = (dist + offset)[..., None]*direction
    fill = np.concatenate((xy, height[..., None]), axis=-1)[np.isfinite(dist).all(axis=1)]
    return np.concatenate((cheek, fill))


def _hide_beard(ob):
    # Detach only visibility drivers on the export copy. Keep expression
    # channels intact for styles that use the scan as an invisible donor.
    for path in ('hide_render', 'hide_viewport'):
        ob.driver_remove(path)
        setattr(ob, path, True)


def fit_beard(scene, detail=False, style='full', matched=False, sculpt=None, *, mustache=True, dye=None):
    """Fit the scan on the working copy, once, preserving its source mesh."""
    if style == 'shaved' or (style == 'mustache' and not mustache):
        # No surface file, fitted scan, or generated undercoat for this cut.
        _hide_beard(scene.objects[_BEARD])
        if _INNER in scene.objects:
            _hide_beard(scene.objects[_INNER])
        bpy.context.view_layer.update()
        return
    if not isinstance(style, str) or style not in _FIBERS:
        raise ValueError('Choose an available facial hair style.')
    ob = scene.objects[_BEARD]
    keys = ob.data.shape_keys.key_blocks
    if _KEY in keys:
        return
    basis = _coords(keys[0].data)
    neutral = _coords(keys['Cheek edge fit | v46'].data)
    delta, underside = _fit(neutral)
    cheek = _cheek_surface(scene)
    delta += _feather_edges(neutral + delta, cheek)
    if matched:
        from lip_detail import photo_offset
        fitted = (neutral+delta) @ _FRAME.T + _ORIGIN
        delta += photo_offset(fitted) @ np.linalg.inv(_FRAME.T)
    if style == 'full':
        from lip_seal import recess_mm
        fitted = (neutral+delta) @ _FRAME.T + _ORIGIN
        delta += recess_mm(fitted)[:, None] * np.linalg.inv(_FRAME.T)[1]
    if sculpt:
        from face_sculpt import offset_mm
        from upper_face import upper_mm
        fitted = (neutral+delta) @ _FRAME.T + _ORIGIN
        change = offset_mm(fitted, sculpt, lips_only=True) + upper_mm(fitted, sculpt, cheeks_only=True)
        delta += change @ np.linalg.inv(_FRAME.T)
    fit = ob.shape_key_add(name=_KEY, from_mix=False)
    fit.data.foreach_set('co', np.ascontiguousarray(basis + delta, dtype='f4').ravel())
    fit.value = 1.

    # The donor's skin-rejection mask also drops much of the scanned
    # underside. Retain that existing surface only behind the chin.
    attr = ob.data.attributes.new('Forma jaw attachment', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', underside.astype('f4'))
    tree = ob.data.materials[0].node_tree
    mask = tree.nodes['Mix Shader'].inputs[0]
    weight = tree.nodes.new('ShaderNodeAttribute')
    weight.attribute_name = attr.name
    merge = tree.nodes.new('ShaderNodeMath')
    merge.operation = 'MAXIMUM'
    tree.links.new(mask.links[0].from_socket, merge.inputs[0])
    tree.links.new(weight.outputs['Fac'], merge.inputs[1])
    tree.links.new(merge.outputs[0], mask)
    if style == 'full':
        _inner_chin(ob, neutral + delta, cheek, detail, matched, sculpt, mustache, dye)
    else:
        # The donor still drives expressions, but its full silhouette and
        # undercoat would project through the shorter standalone cuts.
        corners, rgb = _surface_fibers(np.linspace(0., 1., 8)[None, :], style, matched, sculpt,
                                       mustache, dye)
        mesh, _, _ = _bind_ribbons(ob, neutral + delta, corners)
        _tint_ribbons(mesh, rgb)
        _hide_beard(ob)
    ob.data.update()
    bpy.context.view_layer.update()


_INNER = 'Forma | Inner chin fibers'


def _sideburns(rng, sign, t):
    """Feather the donor's sparse transition in front of each ear."""
    n = 940
    # A softly sloped transition into the temple with sparse, shorter
    # growth around the edges. Vary the rake rather than combing vertically.
    u = rng.uniform(-1., 1., (n, 1))
    start = rng.triangular(1630., 1641., 1659., (n, 1)) - 4.*u*u + 1.7*u
    end = np.minimum(rng.uniform(1609., 1631., (n, 1)), start-10.)
    z = start * (1. - t) + end * t
    depth = 38. + (10. if sign < 0 else 8.5)*u
    depth = depth - t * rng.uniform(1., 8., (n, 1))
    depth += np.sin(t * np.pi) * rng.normal(1., 1.75, (n, 1))
    depth += np.sin(t * 2*np.pi) * rng.normal(0., .45, (n, 1))
    # Lateral cheek sections sampled at 36 mm depth in the neutral frame.
    section = ([69.6, 70.6, 73.2, 73.9, 74.7, 73.6, 71.9, 71.4, 70.8, 70.2] if sign < 0 else
               [70., 70.1, 70.3, 70.6, 71.1, 71.5, 72.3, 73.2, 72.2, 71.1])
    x = np.interp(z, np.arange(1610., 1660., 5.), section) + (36. - depth)*.14
    x -= 2.7 * (1. - _ramp(0., .23, t))
    x += _ramp(.02, .34, t) * rng.uniform(1.3, 4., (n, 1))
    return np.stack((sign*x, -depth, z), axis=-1)


def _surface_fibers(t, style='full', matched=False, sculpt=None, mustache=True, dye=None):
    """Build lit ribbons from the same FHR2 facial guides as the viewer."""
    studio = Path(os.environ.get('FORMA_LIBRARY', Path(__file__).resolve().parents[1])) / 'public' / 'studio'
    data = (studio / ('photo-lips' if matched else '') / _FIBERS[style]).read_bytes()
    header = struct.Struct('<4sII6f')
    magic, count, knots, *bounds = header.unpack_from(data)
    if (magic != b'FHR2' or not count or knots != count * t.size
            or len(data) != header.size + 4 * count + 7 * knots):
        raise ValueError('Invalid facial strand data.')
    meta = np.frombuffer(data, 'u1', 4 * count, header.size).reshape(count, 4)
    if not np.all(meta[:, 0] == t.size):
        raise ValueError('Unexpected facial strand length.')
    packed = np.frombuffer(data, '<u2', 3 * knots, header.size + 4 * count)
    xyz = packed.reshape(count, t.size, 3) * bounds[3:] + bounds[:3]
    radius = np.frombuffer(data, 'u1', knots, len(data) - knots).reshape(count, t.size, 1) * .001
    if mustache:
        tail = count if style == 'mustache' else _LIP_GUIDES[style][1]
        radius[-tail:] *= .45 + .01 * (sculpt or {}).get('mustacheThickness', 55)
    if not mustache:
        expected, tail = _LIP_GUIDES[style]
        if count != expected:
            raise ValueError('Unexpected facial hair layout. Check the upper-lip guides.')
        xyz, radius, meta = xyz[:-tail], radius[:-tail], meta[:-tail]
    # _FRAME is the donor's *centered A pose*, not its skull rest frame.
    # Apply the same column-major attachment as the viewer, then rotate
    # glTF (X, Z, -Y) into Blender jaw millimetres for the shared binding.
    pose = json.loads((studio / 'poses.json').read_bytes())['a']
    attachment = np.asarray(pose['hairMatrix']).reshape(4, 4).T
    viewed = xyz @ attachment[:3, :3].T + attachment[:3, 3]
    center = viewed[..., [0, 2, 1]] * (1000., -1000., 1000.)
    if mustache:
        from mouth_corners import seat_ends
        seat_ends(center[-tail:], matched, stubble=style=='stubble')
    if style == 'full':
        from lip_seal import seat_roots
        seat_roots(center[:-_LIP_GUIDES[style][1]] if mustache else center)
    if sculpt:
        from face_sculpt import offset_mm
        from upper_face import upper_mm
        points = center.reshape(-1, 3)
        change = offset_mm(points, sculpt, lips_only=True) + upper_mm(points, sculpt, cheeks_only=True)
        center += change.reshape(center.shape)
    # Face each ribbon toward the local cheek or chin, also supporting
    # horizontal moustache hairs. Fall back to the guide chord at flat tips.
    tangent = np.gradient(center, axis=1)
    tangent = np.where(np.linalg.norm(tangent, axis=2, keepdims=True) < 1.e-5,
                       center[:, -1:] - center[:, :1], tangent)
    outward = center * (1.5, 1., 0.)
    across = np.cross(tangent, outward)
    across /= np.maximum(np.linalg.norm(across, axis=2, keepdims=True), 1.e-8)
    offset = across * radius
    corners = np.stack((center - offset, center + offset), axis=2)
    rgb = _dyed(meta[:, None, 1:] / 255., dye) * (.55 + .45 * t[..., None])
    return corners, rgb


def _inner_chin(parent, fitted, cheek, detail, matched=False, sculpt=None, mustache=True, dye=None):
    """Fit the interior layer and the fine perimeter to the original rig."""
    rng = np.random.default_rng(18271)
    count, steps = 1680, 8
    x = rng.uniform(-24, 24, (count, 1))
    t = np.linspace(0., 1., steps)[None, :]
    wave = np.sin(t * np.pi)
    root = rng.uniform(69., 83., (count, 1))
    # Roots buried in the underside of the jaw, tips embedded in the
    # existing beard. The opening narrows towards the downward tip.
    end = rng.uniform(102., 109., (count, 1)) - .014 * x*x
    tx = x * (1. - .14*t) + rng.normal(0., 1.6, (count, 1)) * t
    tx += wave * rng.normal(0., 1.9, (count, 1))
    depth = root * (1.-t) + end*t - rng.uniform(3., 7., (count, 1))*wave
    z = (1534. + .014*x*x)*(1.-t) + (1506. + .022*x*x)*t
    z += wave * rng.uniform(-1.8, 1., (count, 1))
    center = np.stack((tx, -depth, z), axis=-1)
    chin_count = count
    center = np.concatenate([center, _sideburns(rng, -1, t), _sideburns(rng, 1, t)])
    edge_start = len(center)
    center = np.concatenate([center, _cheek_fibers(cheek, t)])
    count = len(center)
    # These procedural ribbons are independent of the scan and surface guides.
    # Shape them once in the same centred frame, before attaching to the donor.
    if sculpt:
        from proportion import proportion_mm
        from lower_face import lower_mm
        from upper_face import upper_mm
        points = center.reshape(-1, 3)
        center += (proportion_mm(points, sculpt, ears=False) + lower_mm(points, sculpt)
                   + upper_mm(points, sculpt, cheeks_only=True)).reshape(center.shape)
    # Give the new perimeter its own variations. Changing the cheek
    # density must never alter the original chin or sideburn fibers.
    edge_rng = np.random.default_rng(38121)

    def variation(lo, hi, start=0):
        return np.concatenate((rng.uniform(lo, hi, (edge_start-start, 1, 1)),
                                edge_rng.uniform(lo, hi, (count-edge_start, 1, 1))))

    tangent = np.gradient(center, axis=1)
    direction = np.zeros_like(center)
    direction[..., 0] = 1
    direction[..., 1] = variation(-1.1, 1.1)[..., 0]
    direction[chin_count:, :, :2] = direction[chin_count:, :, 1::-1]
    shaft = center[edge_start:]
    lateral = np.stack((-shaft[..., 1], shaft[..., 0]), axis=2)
    direction[edge_start:, :, :2] = lateral / np.linalg.norm(lateral, axis=2, keepdims=True)
    across = np.cross(tangent, np.cross(direction, tangent))
    across /= np.linalg.norm(across, axis=2, keepdims=True)
    radius = variation(.068, .112)[..., 0] * (1. - .88*t**3)
    radius[chin_count:] *= .74
    radius[edge_start:] *= .88
    corners = center[:, :, None] + across[:, :, None] * radius[:, :, None, None] * np.array([-1., 1.])[None, None, :, None]
    # Preview exports bake only the undercoat. The web viewer draws the
    # surface separately, whereas Blender needs both bound into the rig.
    if detail:
        surface, surface_rgb = _surface_fibers(t, matched=matched, sculpt=sculpt, mustache=mustache, dye=dye)
        corners = np.concatenate((corners, surface))
    mesh, ix, w = _bind_ribbons(parent, fitted, corners)

    # Pick neighboring color samples already matched to the underside.
    tint = parent.data.color_attributes['BeardUndersideHairColor']
    color = np.empty((len(tint.data), 4), 'f4')
    tint.data.foreach_get('color', color.ravel())
    base = slice(0, count*steps)
    rgb = (color[ix[base], :3] * w[base, :, None]).sum(axis=1).reshape(count, steps, 3)
    rgb = np.clip(rgb.mean(axis=1, keepdims=True), .04, .6)
    # Mix chestnut and grey as in the upper cheek. A small amount of
    # silver breaks up the solid band where hairs overlap at the temple.
    grey = variation(0., 1., chin_count)[..., 0] ** 4
    rgb[chin_count:, 0] = (1. - grey)*(.37, .183, .102) + grey*(.78, .72, .66)
    # Blend into the paler hair on either side of the mouth.
    light = _ramp(52., 24., np.abs(shaft[:, :1, 0]))
    rgb[edge_start:, 0] *= 1. - .82*light
    rgb[edge_start:, 0] += .82*light*(.75, .70, .64)
    rgb = rgb * variation(.58, 1.25) * (.55 + .45*t[..., None])
    rgb[chin_count:] *= 1.24
    np.minimum(rgb, 1., out=rgb)
    rgb = _dyed(rgb, dye)
    if detail:
        rgb = np.concatenate((rgb, surface_rgb))
    _tint_ribbons(mesh, rgb)


def _bind_ribbons(parent, fitted, corners):
    from mathutils.kdtree import KDTree

    steps = corners.shape[1]
    local = (corners.reshape(-1, 3) - _ORIGIN) @ np.linalg.inv(_FRAME.T)
    ids = (2 * np.arange(len(corners)*steps)).reshape(-1, steps)[:, :-1].ravel()
    faces = ids[:, None] + np.array([[0, 1, 3, 2]])
    mesh = bpy.data.meshes.new(_INNER)
    mesh.from_pydata(local.tolist(), [], faces.tolist())
    obj = bpy.data.objects.new(_INNER, mesh)
    parent.users_collection[0].objects.link(obj)
    obj.parent = parent

    # Interpolate expression displacements from the fitted donor, sharing
    # its skull parent. New shape keys follow the donor's animated values.
    near = KDTree(len(fitted))
    for i, vertex in enumerate(fitted):
        near.insert(vertex, i)
    near.balance()
    # Stream directly into packed arrays, avoiding a Python list of four
    # mathutils vectors and distances per knot for the dense surface.
    samples = np.fromiter(((k, d) for p in local[::2] for _, k, d in near.find_n(p, 4)),
                          dtype=[('index', 'i4'), ('distance', 'f8')],
                          count=len(local)*2).reshape(-1, 4)
    ix, dist = samples['index'], samples['distance']
    w = 1. / (dist + .001)
    w /= w.sum(axis=1, keepdims=True)
    obj.shape_key_add(name='Basis')
    source = parent.data.shape_keys
    for key in source.key_blocks:
        if key == key.relative_key or key.name in (_KEY, 'Cheek edge fit | v46'):
            continue
        offsets = _coords(key.data) - _coords(key.relative_key.data)
        weighted = (offsets[ix] * w[..., None]).sum(axis=1)
        kb = obj.shape_key_add(name=key.name, from_mix=False)
        kb.data.foreach_set('co', (local + np.repeat(weighted, 2, 0)).astype('f4').ravel())
        driver = kb.driver_add('value').driver
        driver.type = 'AVERAGE'
        var = driver.variables.new()
        var.type = 'SINGLE_PROP'
        var.targets[0].id_type = 'KEY'
        var.targets[0].id = source
        var.targets[0].data_path = key.path_from_id('value')
    return mesh, ix, w


def _tint_ribbons(mesh, rgb):
    rgba = np.column_stack((np.repeat(rgb.reshape(-1, 3), 2, 0), np.ones(len(mesh.vertices))))
    col = mesh.color_attributes.new(name='FiberTint', type='FLOAT_COLOR', domain='POINT')
    col.data.foreach_set('color', rgba.astype('f4').ravel())
    material = bpy.data.materials.new(_INNER)
    material.use_nodes = True
    tree = material.node_tree
    bsdf = tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = .84
    attr = tree.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = col.name
    tree.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    mesh.materials.append(material)
    mesh.update()


def export_fibers(asset, scene):
    """Write the same interior strands with the donor's displayed pose."""
    obj = scene.objects[_INNER].evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = obj.data
    m = np.asarray(obj.matrix_world)
    points = _coords(mesh.vertices) @ m[:3, :3].T + m[:3, 3]
    normals = np.empty(points.shape, 'f4')
    mesh.vertices.foreach_get('normal', normals.ravel())
    normals = normals @ np.linalg.inv(m[:3, :3])
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    mesh.calc_loop_triangles()
    faces = np.empty((len(mesh.loop_triangles), 3), 'i4')
    mesh.loop_triangles.foreach_get('vertices', faces.ravel())
    colors = np.empty((len(points), 4), 'f4')
    mesh.color_attributes['FiberTint'].data.foreach_get('color', colors.ravel())
    mat = asset.material('BeardUndercoat', roughness=.84, double=True)
    asset.mesh('BeardUndercoat', points, normals, [(faces, mat)], colors)
