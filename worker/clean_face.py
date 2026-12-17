"""Prepare a hair-free lip surface on Brandon's working mesh before skin detail.

The scanned moustache occupies the face material as well as its relief.
Both the studio atlas bake and the animated Blender copy use this pass.
All measurements below are in the centered jaw frame, in millimetres.
"""
import bpy
import numpy as np

from head_surface import HEAD, _read, _ramp, _smooth, _unit

# The centered rest transform of the head object, before any motion.
_ROT = np.array([[.99948376, -.03212565, 0.], [.03212568, .99948385, 0.], [0., 0., 1.]])
_OFFSET = np.array([8.72776, 4.73671, -8.96853])


def _lip_profile(points):
    x, y, z = (points.astype('f8')*1000. @ _ROT + _OFFSET).T
    side, depth = np.abs(x), -y
    # Follow the mouth opening down to the corners. Never project through
    # the head, into the oral cavity, or over the base of either nostril.
    line = np.interp(side, [0, 4, 8, 12, 16, 20, 23, 27, 35],
                     [1583.28, 1583.1, 1583., 1582.68, 1581.56, 1579.84, 1578.52, 1578., 1578.])
    h = z-line
    lip = _ramp(side, 24.5, 14.5)
    peak = 1.15*np.exp(-((side-4.7)/2.85)**2)
    top = (.35+.65*_ramp(side, 24.5, 6.)) * (4.36+peak)
    frame = _ramp(side, 36., 28.5)*_ramp(depth, 90., 98.)*_ramp(z, 1604., 1598.)
    coverage = frame*_ramp(z, 1563., 1570.)
    # Profile of the upper lip roll and the two columns below the nose.
    lateral = np.interp(side,[0, 4, 8, 12, 16, 20, 24, 28, 33],
                         [113.36, 113.16, 112.33, 110.84, 108.94, 107.1, 105.35, 103.35, 100.2])
    bow = np.exp(-((h-2.7)/2.8)**2)*(1.82+.46*peak)*lip
    pad = _ramp(h, 0., 6.)*_ramp(h, 19., 9.)
    columns = .52*np.exp(-((side-4.)/2.5)**2)-.42*np.exp(-(side/2.8)**2)
    target = lateral + bow + pad*(.48+1.17*lip+columns)
    # Most of the excess depth is at the corners. Ease the bulge into
    # the existing cheek without moving the lip opening or lower jaw.
    falloff = _ramp(h, -.18-3.*(1.-lip), 1.6)
    # Round the very small spikes left where the scan meets the lip line.
    crest = _ramp(depth-lateral, .25, 1.25)*_ramp(h, -.45, .58)
    falloff = np.maximum(falloff, crest)
    weight = frame*falloff*_ramp(z, 1602., 1596.)
    # Soften the scan ridge below the lip and blend the corners down
    # into the cheeks. Keep the line of contact between both lips free.
    corners = _ramp(side, 15., 23.)
    lower_pad = np.interp(side, [0, 4, 8, 12, 16, 20, 24, 28, 33],
                          [111.2, 111.1, 110.9, 110., 108.5, 107., 105.2, 103.2, 100.])
    roll = 4.83*np.exp(-((h+4.6)/6.2)**2)*_ramp(side, 22., 3.)
    bottom = lower_pad+roll
    target += (bottom-target)*_ramp(h, .6, -3.8)
    under = frame*_ramp(h,-16.,-9.)*np.maximum(corners, _ramp(h,-3.,-6.))
    weight = np.maximum(weight,under*_ramp(h, 5., 1.))
    delta = np.zeros_like(points, dtype='f8')
    delta[:, 1] = .987*weight*(depth-target)
    delta = (delta @ _ROT.T)*.001

    # Local pigment from the neighboring mouth and cheek sections.
    # Reintroduce the cupid's bow and inner lip seam under the hair layer.
    flush = _ramp(side, 30., 15.)*_ramp(h, 16., 5.)
    color = np.column_stack((.658-.023*flush, .466-.049*flush, .411-.020*flush))
    ridge = _ramp(h, top+1.5, top-.74)*_ramp(side, 24., 17.)
    upper = np.column_stack((.57+.025*lip, .325+.018*lip, .33+.018*lip))
    color += (upper-color)*ridge[:, None]
    seam = np.exp(-((h+.03)/.70)**2)*_ramp(side, 23.8, 19.)
    color *= (1.-.46*seam[:, None])
    # The scan also has a few wisps immediately below the lower lip.
    lower = _ramp(h, -8., -5.)*_ramp(side, 22., 11.)
    clear = np.column_stack((.644-.031*lower,.449-.114*lower,.396-.067*lower))
    color += (clear-color)*_ramp(h, -.65, -2.8)[:, None]
    # The studio atlas is sRGB. The BSDF expects scene-linear reflectance.
    return delta, coverage, ((color+.055)/1.055)**2.4


def _unfold(points, triangles):
    # The scanned whiskers fold back on themselves above the mouth. Relax
    # those little overhangs in the frontal projection before fitting depth.
    p = points.astype('f8')*1000. @ _ROT + _OFFSET
    original = p.copy()
    x, y, z = p.T
    region = (np.abs(x)<30.) & (y<-97.) & (z>1572.) & (z<1596.)
    tri = triangles[region[triangles].any(axis=1)]
    i, j, k = tri.T
    src = np.concatenate((i,j,k,j,k,i))
    dst = np.concatenate((j,k,i,i,j,k))
    count = np.bincount(src, minlength=len(p)).clip(1)
    for _ in range(18):
        area = (x[j]-x[i])*(z[k]-z[i])-(z[j]-z[i])*(x[k]-x[i])
        bad = np.unique(tri[area < .001])
        bad = bad[region[bad]]
        if not len(bad):
            break
        for axis in (x, z):
            mean = np.bincount(src, axis[dst], minlength=len(p))/count
            axis[bad] += .55*(mean[bad]-axis[bad])
    return points + (p-original) @ _ROT.T*.001


def _move(mesh, points, delta):
    # Preserve each expression delta by applying the same correction to its basis.
    active = np.flatnonzero(np.any(delta != 0., axis=1))
    for key in mesh.shape_keys.key_blocks:
        coords = _read(key.data, 'co')
        coords[active] += delta[active]
        key.data.foreach_set('co', coords.ravel())
    points[active] += delta[active]
    mesh.vertices.foreach_set('co', points.ravel())
    mesh.update()
    return len(active)


def _clear_lining(mesh):
    # The front rim of the oral lining followed the moustache's old volume.
    # Tuck just that rim inside the new lip roll, leaving teeth and gums fixed.
    points = _read(mesh.vertices, 'co')
    mesh.calc_loop_triangles()
    tri = _read(mesh.loop_triangles, 'vertices', 3, 'i4')
    slots = _read(mesh.loop_triangles, 'material_index', 1, 'i4').ravel()
    lining = np.setdiff1d(tri[slots==0], tri[slots!=0])
    x, y, _ = (points[lining].astype('f8')*1000. @ _ROT + _OFFSET).T
    limit = 109.6-.0175*x*x
    delta = np.zeros_like(points)
    delta[lining, 1] = .94*np.maximum(0., -y-limit)
    _move(mesh, points, (delta @ _ROT.T)*.001)


def _profile(points, triangles, relaxed, bare, matched):
    unfolded = _unfold(points, triangles).astype('f4') if bare else points
    delta, mask, pigment = _lip_profile(unfolded)
    normal_mask = mask
    if relaxed:
        from lip_detail import relaxed_profile
        delta, mask, pigment, normal_mask = relaxed_profile(unfolded, delta, mask, pigment, bare, matched)
    elif not bare:
        # Original shape with the scanned mustache. Only the lower band below
        # may change. Keep the whisker relief, pigment and the mouth line.
        delta = np.zeros_like(delta)
        normal_mask = mask = np.zeros_like(mask)
    delta += unfolded-points
    return delta, mask, pigment, normal_mask


def _match_lower_lip(points, worn, clean):
    """Transfer the same part of BareHead as src/lowerLip.js, before posing."""
    delta, mask, pigment, normals = worn
    target, coverage, tint, smooth = clean
    x, y, z = ((points+delta)*1000. @ _ROT + _OFFSET).T
    side = abs(x)
    stop = 1581.5-3.8*_ramp(side, 11., 23.)
    w = _ramp(side, 22., 14.)*_ramp(-y, 95., 104.)*_ramp(z, 1565., 1571.)*_ramp(z, stop, stop-4.)
    from mouth_corners import corner_weight
    w = np.maximum(w, corner_weight(x, z, -y))
    # Interpolate pigment in premultiplied form. Near the outer feather a
    # fully masked source must not contribute stale color to the new lip.
    alpha = mask*(1.-w) + coverage*w
    fraction = coverage*w/np.maximum(1.e-12, alpha)
    return (delta + (target-delta)*w[:, None], alpha, pigment + (tint-pigment)*fraction[:, None],
            normals + (smooth-normals)*w)


def _blend_cheeks(points, mask, pigment, normal_mask):
    """Feather the face, crown and jaw scans into the same shaved skin layer."""
    x, y, z = (points.astype('f8')*1000. @ _ROT + _OFFSET).T
    side = abs(x)
    # The seam rises toward the temples. Keep the eyes, mouth, nose, ears
    # and underside of the jaw outside the correction in the neutral frame.
    upper = np.interp(side, [20., 30., 42., 51., 63., 68.],
                      [1592., 1597., 1604., 1613., 1639., 1642.])
    cheek = _ramp(side, 14., 27.)*_ramp(-y, 39., 58.)*_ramp(z, 1561., 1580.)
    cheek *= np.maximum(_ramp(z, upper+23., upper), _ramp(side, 49., 61.)*_ramp(z, 1662., 1641.))
    # Match the jaw at the bottom, with a gentle flush over the cheekbone.
    # The shared skin shader adds pores and the user's tint afterwards.
    blush = _ramp(z, 1574., 1604.)*_ramp(side, 67., 44.)
    rgb = np.column_stack((.71+.008*blush, .554-.013*blush, .49-.01*blush))
    # Three UV islands meet beside the nose on the +X cheek only. Soften
    # their diagonal edges without muting the freckles on the other cheek.
    seam = _ramp(x, 16., 26.)*_ramp(x, 44., 31.)*_ramp(-y, 60., 96.)
    seam *= _ramp(z, 1590., 1608.)*_ramp(z, 1639., 1625.)
    rgb += ((.73, .567, .51)-rgb)*seam[:, None]
    cheek += .81*seam*(1.-cheek)
    tint = ((rgb+.055)/1.055)**2.4
    # The existing lip pass stays on top of this layer. Preserve its
    # premultiplied pigment and its smoothed directions where they overlap.
    add = cheek*(1.-mask)
    alpha = mask + add
    pigment = pigment + (tint-pigment)*(add/np.maximum(1.e-12, alpha))[:, None]
    return alpha, pigment, np.maximum(cheek, normal_mask)


def clean_face(scene, *, relaxed=False, bare=True, matched=False, shaved=False):
    relaxed = relaxed or matched
    mesh = scene.objects[HEAD].data
    if mesh.get('Forma bare lip') or mesh.get('Forma lip detail'):
        return
    points = _read(mesh.vertices, 'co')
    loops = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
    src = _read(mesh.corner_normals, 'vector')
    triangles = loops.reshape(-1, 3)
    profile = _profile(points, triangles, relaxed, bare, matched)
    if not bare:
        profile = _match_lower_lip(points, profile, _profile(points, triangles, relaxed, True, matched))
    delta, mask, pigment, normal_mask = profile
    from lip_detail import lip_seams, align_seams
    pairs = lip_seams(points, triangles)
    if not relaxed:
        # Also close the Original preset's split midpoints in the repaired
        # lower band. Preserve its upper lip and corners exactly.
        x, y, z = (points[pairs[:, 0]].astype('f8')*1000. @ _ROT + _OFFSET).T
        pairs = pairs[(abs(x)<21.) & (z>1572.) & (z<1578.) & (y<-101.)]
    align_seams(points, delta, pairs)
    mesh['Forma lip seams'] = len(pairs)
    count = _move(mesh, points, delta)
    if shaved:
        mask, pigment, normal_mask = _blend_cheeks(points, mask, pigment, normal_mask)
    # The border shader uses a second skin scan. Suppress that old
    # pigmentation precisely where the clean skin material takes over.
    join = mesh.attributes['OriginalCrownJoinBlend']
    weight = _read(join.data, 'value', 1).ravel()
    join.data.foreach_set('value', (weight*(1.-mask)).astype('f4'))
    if bare:
        _clear_lining(scene.objects['Mouth_Inside'].data)
    if matched:
        from lip_detail import match_lining
        match_lining(scene.objects['Mouth_Inside'].data)
    target = _smooth(points.astype('f8'), loops.reshape(-1,3), 5)
    blend = normal_mask[loops, None]
    normals = _unit(src + (target[loops]-src)*blend)
    mesh.normals_split_custom_set(normals.astype('f4'))
    tint = mesh.color_attributes.new(name='Forma bare skin', type='FLOAT_COLOR', domain='POINT')
    tint.data.foreach_set('color', np.column_stack((pigment,mask)).astype('f4').ravel())
    for i in (0, 2, 3):
        tree = mesh.materials[i].node_tree
        surface = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
        attr = tree.nodes.new('ShaderNodeAttribute')
        attr.attribute_name = tint.name
        attr.location = (surface.location.x-1230, surface.location.y+1690)
        geo = tree.nodes.new('ShaderNodeNewGeometry')
        geo.location = (attr.location.x, attr.location.y-230)
        channels = [('Base Color', attr.outputs['Color']), ('Normal', geo.outputs['Normal']),
                    ('Roughness', .62)]
        if i == 0:
            channels.append(('Metallic', 0.))
        if i == 3:
            channels.extend([('Subsurface Weight', .075), ('Subsurface Scale', .0018)])
        for j, (key, to) in enumerate(channels):
            dest = surface.inputs[key]
            mix = tree.nodes.new('ShaderNodeMixRGB')
            mix.label = 'Clean skin | '+key
            mix.location = (attr.location.x+320, attr.location.y-245*j)
            tree.links.new(attr.outputs['Alpha'],mix.inputs[0])
            if dest.is_linked:
                tree.links.new(dest.links[0].from_socket,mix.inputs[1])
            else:
                mix.inputs[1].default_value = (dest.default_value,)*3+(1.,)
            if isinstance(to, float):
                mix.inputs[2].default_value = (to,)*3+(1.,)
            else:
                tree.links.new(to,mix.inputs[2])
            tree.links.new(mix.outputs[0],dest)
    mesh['Forma bare lip' if bare else 'Forma lip detail'] = count
    mesh.update()
    bpy.context.view_layer.update()
