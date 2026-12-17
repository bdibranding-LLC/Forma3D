"""Reversible motion fit on Blender copies of Forma's fitted zip top."""
import numpy as np
from mathutils.bvhtree import BVHTree


def _smooth(lo, hi, x):
    t = np.clip((x-lo)/(hi-lo), 0., 1.)
    return t*t*(3.-2.*t)


def _coordinates(obj):
    points = np.empty((len(obj.data.vertices), 3), dtype='f4')
    obj.data.vertices.foreach_get('co', points.ravel())
    return points


def _cut_armholes(obj):
    """Trim only the excess panel material buried inside the opposing panel."""
    xyz = _coordinates(obj)
    # Two sides, each a 121 x 104 bodice followed by a 129 x 68 sleeve.
    per_side = 121*104 + 129*68
    cover = np.zeros(len(xyz), dtype=np.float32)
    ids = np.empty((len(obj.data.loop_triangles), 3), dtype='i4')
    obj.data.loop_triangles.foreach_get('vertices', ids.ravel())
    for base in (0, per_side):
        split = base+121*104
        for start, stop, a, b in [(base, split, split, base+per_side), (split, base+per_side, base, split)]:
            tris = ids[(ids[:, 0] >= a) & (ids[:, 0] < b)] - a
            tree = BVHTree.FromPolygons(xyz[a:b].tolist(), tris.tolist(), all_triangles=True)
            pts = xyz[start:stop]
            region = np.flatnonzero((pts[:, 2] > 1.24) & (np.abs(pts[:, 0]) > .10) &
                                    (np.abs(pts[:, 0]) < .30) & (np.abs(pts[:, 1]) < .135))
            for i in region:
                nearest, normal, _, _ = tree.find_nearest(pts[i])
                d = normal.dot(nearest) - normal.dot(pts[i])
                # Retain an overlap allowance under the joined shoulder.
                allowance = .017 if start == split else .044
                cover[start+i] = min(1., max(0., .5 + (d-allowance)/.024))
    seam = obj.vertex_groups.new(name='Forma | Buried seam allowance')
    levels = np.rint(cover*64)
    for level in np.unique(levels):
        if level > 0:
            seam.add(np.flatnonzero(levels==level).tolist(), float(level)/64., 'REPLACE')
    cut = obj.modifiers.new('Forma | Armholes', 'MASK')
    cut.use_smooth = True
    cut.threshold = .5
    cut.vertex_group = seam.name
    cut.invert_vertex_group = True


def _waist_weights(obj, z, zone, front):
    # Keep all attached trim on the same deforming surface. Follow the lumbar
    # spine uniformly along the zip. Blend back to the garment's transferred
    # weights over the chest, back and shoulders to avoid a sharp hinge.
    ids = np.flatnonzero(zone)
    if not len(ids):
        return
    import hoodie_weights
    joints = ['DEF-spine.001', 'DEF-spine.003']
    bones = sorted(set(g.name for g in obj.vertex_groups if g.name.startswith('DEF-')).union(joints))
    w = hoodie_weights._read(obj, bones)
    blend = _smooth(1.38, 1.14, z) * zone
    blend *= 1.-_smooth(1.005,1.185,z)*_smooth(.06,-.055,front)
    height = np.clip((z-.997)/.26, 0., 1.)
    w *= (1.-blend)[:, None]
    for joint, part in zip(joints, (1.-height, height)):
        w[:, bones.index(joint)] += blend * part
    # Quantized batches avoid individual Blender calls per weight.
    batch = ids.tolist()
    for joint, values in zip(bones, w.T):
        group = obj.vertex_groups.get(joint)
        if group:
            group.remove(batch)
        levels = np.rint(values[ids]*1024).astype(int)
        if levels.max() > 0:
            group = group or obj.vertex_groups.new(name=joint)
            for n in np.unique(levels):
                if n:
                    group.add(ids[levels==n].tolist(), float(n)/1024., 'REPLACE')


def _lift_hem(obj, markers, shirt):
    """Gather fabric above a bent thigh. Follow knee height, independent of the action."""
    p = _coordinates(obj)
    x, front, z = p[:, 0], -p[:, 1], p[:, 2]
    # Keep sleeves, cuffs and cords out of the hem correction.
    zone = (z < 1.38) & (abs(x) < .255)
    # Never rebind the inner sleeve and its seam to the spine.
    if obj.name == 'Jacket_Fleece':
        zone &= np.arange(len(p)) % 21356 < 121*104
    if obj.name == 'Jacket_Seams':
        zone &= np.arange(len(p)) % 7119 < 4122
    if not np.any(zone):
        return
    _waist_weights(obj, z, zone, front)
    if obj.name in ('Jacket_Fleece','Jacket_Rib'):
        center = np.flatnonzero(np.abs(x)<.0004)
        a, b = np.split(center, 2)
        p[a] = p[b] = (p[a]+p[b])*.5
        p[center, 0] = 0.
    if obj.name in ('Jacket_Drawcord', 'Zipper_Tip'):
        t = _smooth(1.468, 1.355, z)
        p[:, 1] -= .017*t + .014*_smooth(1.354, 1.285, z)
        # Stand the strand off the facing where it crosses the zipper teeth.
        p[:, 1] -= .009*np.exp(-.5*((z-1.414)/.021)**2)
        p[:, 2] += .019*_smooth(1.415, 1.316, z)
        p[:, 0] -= np.sign(x)*.055*t
    if obj.name == 'Jacket_Fleece':
        shell = np.arange(len(p)) % 21356 < 121*104
        # Room at the rear neckline for the turned collar. Dip the inside
        # corners of the facing where a tilted jaw passes the shoulder.
        p[:, 1] += .009*shell*_smooth(1.45, 1.51, z)*_smooth(-.025, -.09, front)
        corner = shell*_smooth(1.487, 1.538, z)*_smooth(.028,.065,front)*_smooth(.148,.09,abs(x))
        p[:, 2] -= .017*corner
        p[:, 0] += .012*np.sign(x)*corner
        p[:, 2] += .006*shell*_smooth(1.425, 1.49, z)*_smooth(.145,.20,abs(x))
        # Pull in the inside sleeve fold that sweeps over the zipper and cord.
        fold = ~shell * _smooth(1.18,1.24,z)*_smooth(1.34,1.28,z)*_smooth(.03,.085,front)*_smooth(.335,.278,abs(x))
        p[:, 1] += .017*fold
        p[:, 0] += .009*np.sign(x)*fold
    if obj.name in ('Jacket_Tape', 'Zipper_Track', 'Zipper_Teeth', 'Jacket_Seams'):
        corner = _smooth(1.487, 1.538, z)*_smooth(.028, .065, front)*_smooth(.148,.09,abs(x))
        p[:, 2] -= .017*corner
        p[:, 0] += .012*np.sign(x)*corner
    if not shirt:
        p[:, 1] += .008*_smooth(.0, -.09, front)*_smooth(1.045, 1.15, z)*_smooth(1.46, 1.375, z)*zone
    if shirt:
        p[:, 1] += .007*_smooth(.0, -.056, front)*_smooth(1.16, 1.085,z)*_smooth(.048, .111, abs(x))
        p[:, 1] += .002*_smooth(.025, -.075, front)*_smooth(1.08, 1.16, z)*_smooth(1.35, 1.265, z)
        p[:, 1] -= .006*_smooth(.02, .10, front)*_smooth(1.06, 1.16, z)*_smooth(1.36, 1.245, z)
    # Transfer more ease to the front facing where the zip and lining meet.
    extra = _smooth(1.235, .995, z) * zone
    p[:, 1] -= extra * _smooth(.03, .125, front) * (.011 if shirt else .019)
    p[:, 0] += extra * np.sign(x) * _smooth(.10, .175, abs(x)) * (.019 if shirt else .024)
    obj.data.vertices.foreach_set('co', p.ravel())
    obj.data.update()
    lower = np.clip((1.28-z)/.34, 0., 1.) * zone
    amount = lower * (.135+.865*_smooth(-.066, .054, front))
    for sign, side in [(1., 'L'), (-1., 'R')]:
        factor = amount * _smooth(-.04, .04, sign*x)
        if not np.any(factor):
            continue
        if obj.data.shape_keys is None:
            obj.shape_key_add(name='Basis', from_mix=False)
        key = obj.shape_key_add(name='Forma | Hem lift.'+side, from_mix=False)
        target = p.copy()
        target[:, 2] += factor * (.257 if shirt else .295)
        if not shirt:
            target[:, 2] += factor*.020*_smooth(.115,.19,abs(x))
        target[:, 1] -= factor * (.007 if shirt else .014)
        target[:, 0] += factor * sign*.009
        key.data.foreach_set('co', target.ravel())
        driver = key.driver_add('value').driver
        distance = driver.variables.new()
        distance.name = 'gap'
        distance.type = 'LOC_DIFF'
        for slot, marker in zip(distance.targets, markers[side]):
            slot.id = marker
        flex = driver.variables.new()
        flex.name = 'bend'
        flex.type = 'LOC_DIFF'
        for slot, joint in zip(flex.targets, ('DEF-spine.003', 'DEF-shin.'+side)):
            slot.id = markers[side][0].parent
            slot.bone_target = joint
        # Lift only as much as the thigh rises above the ribbing. A steeply
        # raised thigh reaches higher at the outer zipper than at the stomach.
        offset, height = (.544, .242) if shirt else (.579, .289)
        key.slider_max = 1.12
        minimum = .105 if shirt else .143
        driver.expression = f'min(1.10,max(0,min({minimum},(.661-bend)*1.36),{offset}-gap+min(.10,max(0,(.399-gap)*1.58)))/{height})'


def _cover(obj, covered, shell, label):
    group = obj.vertex_groups.new(name='Forma | '+label)
    group.add(np.flatnonzero(covered).tolist(), 1., 'REPLACE')
    trim = obj.modifiers.new('Forma | '+label, 'MASK')
    trim.vertex_group = group.name
    trim.invert_vertex_group = True
    for flag in ('show_render', 'show_viewport'):
        curve = trim.driver_add(flag)
        var = curve.driver.variables.new()
        var.name = 'hidden'
        var.targets[0].id = shell
        var.targets[0].data_path = 'hide_render' if flag == 'show_render' else 'hide_viewport'
        curve.driver.expression = '1-hidden'


def _covered_arms(scene, shell):
    # Only suppress skin deep inside the long sleeves. Keep the hands, wrists
    # and shoulder silhouette intact. These modifiers live on the export only.
    shoulder = np.array([.1877, -.0141, 1.4268])
    elbow = np.array([.3589, -.0183, 1.2343])
    wrist = np.array([.4915, -.2071, 1.1079])
    for name in ('Torso_Skin', 'Human'):
        skin = scene.objects[name]
        xyz = _coordinates(skin)
        xyz[:, 0] = np.abs(xyz[:, 0])
        covered = np.zeros(len(xyz), dtype=bool)
        for start, end, a, b in [(shoulder, elbow, .17, 1.), (elbow, wrist, 0., .79)]:
            axis = end-start
            t = np.clip((xyz-start)@axis/(axis@axis), a, b)
            radius = np.linalg.norm(xyz-start-t[:, None]*axis, axis=1)
            covered |= (radius < .096) & (xyz[:, 0] > .155) & (xyz[:, 0] < .457)
        _cover(skin, covered, shell, 'Covered by sleeves')


def _sleeve_room(rig):
    for side in 'LR':
        ctrl = rig.pose.bones['hand_ik.'+side]
        for target, radius in (('ORG-spine', .366), ('ORG-spine.001', .391),
                               ('ORG-spine.002', .35), ('ORG-spine.003', .34)):
            lim = ctrl.constraints.new('LIMIT_DISTANCE')
            lim.name = 'Forma | Cuff clearance'
            lim.target = rig
            lim.subtarget = target
            lim.distance = radius
            lim.limit_mode = 'LIMITDIST_OUTSIDE'
        for target in (['ORG-thigh.'+side, 'hand_ik.L'] if side == 'R' else ['ORG-thigh.'+side]):
            lim = ctrl.constraints.new('LIMIT_DISTANCE')
            lim.name = 'Forma | Cuff separation'
            lim.target = rig
            lim.subtarget = target
            lim.head_tail = .51 if target.startswith('ORG') else 0.
            lim.distance = .251 if target.startswith('ORG') else .234
            lim.limit_mode = 'LIMITDIST_OUTSIDE'
        thigh = ctrl.constraints.new('LIMIT_DISTANCE')
        thigh.name = 'Forma | Sleeve above knee'
        thigh.target = rig
        thigh.subtarget = 'ORG-thigh.'+side
        thigh.head_tail = .72
        thigh.distance = .237
        thigh.limit_mode = 'LIMITDIST_OUTSIDE'
        if side == 'R':
            for bone, fraction, radius in (('ORG-forearm.L', .68, .21), ('ORG-hand.L', 1., .26)):
                lim = ctrl.constraints.new('LIMIT_DISTANCE')
                lim.name = 'Forma | Pass opposite sleeve'
                lim.target = rig
                lim.subtarget = bone
                lim.head_tail = fraction
                lim.distance = radius
                lim.limit_mode = 'LIMITDIST_OUTSIDE'
        # Keep the free hand clear of the opposite folded sleeve.
        if side == 'R':
            lim = ctrl.constraints.new('LIMIT_LOCATION')
            lim.name = 'Forma | Wrist crossing'
            lim.owner_space = 'CUSTOM'
            lim.space_object = rig
            lim.space_subtarget = 'ORG-spine.003'
            lim.use_max_x = True
            lim.max_x = -.078
        # A crossing hand can be deflected toward the other knee by the
        # wrist constraints above. Retest both thighs after separation.
        for thigh_side in 'LR':
            thigh = ctrl.constraints.new('LIMIT_DISTANCE')
            thigh.name = 'Forma | Knee clearance'
            thigh.target = rig
            thigh.subtarget = 'ORG-thigh.'+thigh_side
            thigh.head_tail = .738
            thigh.distance = .183
            thigh.limit_mode = 'LIMITDIST_OUTSIDE'
        pole = rig.pose.bones['upper_arm_ik_target.'+side]
        lim = pole.constraints.new('LIMIT_LOCATION')
        lim.name = 'Forma | Sleeve clearance'
        lim.owner_space = 'CUSTOM'
        lim.space_object = rig
        lim.space_subtarget = 'ORG-spine.003'
        if side == 'L':
            lim.use_min_x = True
            lim.min_x = .71
        else:
            lim.use_max_x = True
            lim.max_x = -.71


def arm_clearance(rig):
    """Give sleeve ends and wrist jewelry room on the exported rig."""
    if 'Forma sleeve clearance' in rig:
        return
    _sleeve_room(rig)
    # A single switch restores the authored hand and elbow trajectories
    # without removing any constraints, editing actions or retargeting.
    rig['Forma sleeve clearance'] = 1.
    rig.id_properties_ui('Forma sleeve clearance').update(min=0., max=1., default=1.)
    for side in 'LR':
        for control in ('hand_ik.', 'upper_arm_ik_target.'):
            for c in rig.pose.bones[control+side].constraints:
                if c.name.startswith('Forma |'):
                    d = c.driver_add('influence').driver
                    v = d.variables.new()
                    v.name = 'fit'
                    v.targets[0].id = rig
                    v.targets[0].data_path = '["Forma sleeve clearance"]'
                    d.expression = 'fit'


def apply(scene, meshes, hidden=()):
    parts = {o.name: o for o in meshes}
    fleece = parts.get('Jacket_Fleece')
    shirt = parts.get('shirt01_Shirt_M_0')
    if not fleece or len(fleece.data.vertices) != 42712 or not shirt or len(shirt.data.vertices) != 23013:
        return
    rig = scene.objects['BodyRig']
    if 'jacket' not in hidden:
        import hoodie_weights
        hoodie_weights.refine(meshes, rig)
        # Clip only the inside of the upper sleeve stitching that would
        # otherwise continue across the cut armhole and enter the torso.
        seam = parts['Jacket_Seams']
        inner = np.arange(len(seam.data.vertices)) % 7119
        inner = (inner-4122)//9
        _cover(seam, (inner >= 22) & (inner <= 46), fleece, 'Inside armhole')
        # The folded-in cuff return extends into the wrist at full flexion.
        # Keep the rounded lip and release the buried lining behind it.
        cuff = parts['Jacket_Rib']
        lining = np.arange(len(cuff.data.vertices)) % (12*104 + 13*68)
        _cover(cuff, lining >= 12*104+9*68, fleece, 'Cuff return')
        _cut_armholes(fleece)
        # Clear the heel of the hand when the wrist bends over the cuff.
        for obj in (fleece, parts['Jacket_Seams'], parts['Jacket_Rib']):
            p = _coordinates(obj)
            side = np.sign(p[:, 0])
            axis = np.stack([side*.505, np.full(len(p), -.719), np.full(len(p), -.479)], axis=1)
            delta = p - np.stack([side*.359, np.full(len(p), -.018), np.full(len(p), 1.234)], axis=1)
            shift = _smooth(.175, .251, (delta*axis).sum(1)) * _smooth(.33,.385,abs(p[:,0]))
            radial = delta-axis*(delta*axis).sum(1)[:, None]
            p += (.342*radial-.002*axis)*shift[:, None]
            obj.data.vertices.foreach_set('co', p.ravel())
            obj.data.update()
        for panel in (fleece, parts['Jacket_Rib']):
            center = panel.vertex_groups.new(name='Forma | Center back')
            points = _coordinates(panel)
            center.add(np.flatnonzero(abs(points[:, 0]) < .0004).tolist(), 1., 'REPLACE')
            weld = panel.modifiers.new('Forma | Stitch center back', 'WELD')
            weld.vertex_group = center.name
            weld.merge_threshold = .0033
            panel.modifiers.move(len(panel.modifiers)-1, 0)
        arm_clearance(rig)
        _covered_arms(scene, fleece)
        if 'shirt' not in hidden:
            x, depth, height = _coordinates(shirt).T
            # Keep the opening, neckline and hem. Avoid stacked material in
            # the enclosed side seams and inside the extended armhole.
            # Follow the widening zipper opening across the upper chest.
            # Keep the narrow cut at the waist and inside the armholes.
            edge = .112 + .046 * _smooth(1.355, 1.430, height) * _smooth(.008, .055, -depth)
            panel = (height > 1.045) & (abs(x) > edge) & (height < 1.515)
            _cover(shirt, panel, fleece, 'Under the shoulder panels')
    from necklace_motion import _marker
    markers = {}
    for side, x in (('L', .13), ('R', -.13)):
        markers[side] = (
            _marker(scene, rig, 'DEF-spine.001', (x, -.21, 1.48), 'Hem reference.'+side),
            _marker(scene, rig, 'DEF-thigh.'+side, (x, -.112, .723), 'Thigh clearance.'+side))
    for obj in meshes:
        if ('shirt' if obj == shirt else 'jacket') not in hidden:
            _lift_hem(obj, markers, obj == shirt)

    if 'shirt' not in hidden:
        import necklace_motion
        necklace_motion.fit_collar(scene, shirt)
