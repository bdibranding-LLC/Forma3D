"""Bind a generated Forma body to a private copy of Brandon's native BodyRig."""
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector


def _load_rig(scene, template, helpers):
    sys.path.insert(0, str(helpers))
    import select_move
    # Append only the rig, its dependencies and the catalog actions. All the
    # controls, targets, constraints and drivers remain on the original bones.
    with bpy.data.libraries.load(str(template), link=False) as (_, data):
        data.objects = ['BodyRig']
        data.actions = list(select_move.MOVES)
    rig = data.objects[0]
    scene.collection.objects.link(rig)
    select_move.check_catalog()
    for action in data.actions:
        action.use_fake_user = True
    drive = rig.animation_data_create()
    drive.use_nla = False
    action = bpy.data.actions['walk_forward_in_place']
    drive.action = action
    drive.action_slot = action.slots[0]
    rig.data.pose_position = 'POSE'
    rig.hide_viewport = False
    rig.hide_set(False)
    scene.render.fps = 30
    scene.frame_start, scene.frame_end = 0, select_move.MOVES[action.name]
    scene.frame_set(0)
    bpy.context.view_layer.update()
    return rig


def _load_body(path):
    initial = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path), import_pack_images=True, disable_bone_shape=True)
    imported = set(bpy.data.objects) - initial
    mesh, = [o for o in imported if o.type == 'MESH']
    source, = [o for o in imported if o.type == 'ARMATURE']
    if mesh.parent != source or len(source.data.bones) != 22 or len(imported) != 2:
        raise ValueError('Choose the original generated Forma body for rigging.')
    joints = {b.name: np.array(source.matrix_world @ b.head_local) for b in source.data.bones}
    scale = joints['Head'][2] / 1.585
    if not .84 < scale < 1.19:
        raise ValueError('Unexpected generated body height.')
    for name in joints:
        joints[name] /= scale
    # A-pose positions and normalized weights are independent of the active
    # action on the temporary armature. Never sample animated source vertices.
    count = len(mesh.data.vertices)
    xyz = np.empty((count, 3), dtype=np.float32)
    mesh.data.vertices.foreach_get('co', xyz.ravel())
    weights = {g.name: np.zeros(count) for g in mesh.vertex_groups}
    rows = list(weights.values())
    for v in mesh.data.vertices:
        for group in v.groups:
            rows[group.group][v.index] = group.weight
    if not np.allclose(sum(rows), 1., atol=1e-5) or set(weights) != set(joints):
        raise ValueError('Incomplete local skin weights.')
    mesh.parent = None
    mesh.modifiers.clear()
    mesh.vertex_groups.clear()
    bpy.data.objects.remove(source, do_unlink=True)
    if mesh.data.has_custom_normals:
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    return mesh, joints, xyz.astype(float) / scale, weights, scale


def _smooth(x, lo, hi):
    u = np.clip((x - lo) / (hi - lo), 0., 1.)
    return u * u * (3. - 2. * u)


def _segment(points, start, end, target, tip, stretch=True):
    # Match both pivots along the bone without scaling the cross section.
    a, b = end - start, tip - target
    rotation = Vector(a).rotation_difference(Vector(b))
    result = (points - start) @ np.array(rotation.to_matrix()).T
    if stretch:
        result += np.outer((points - start) @ a / (a @ a), b - np.array(rotation @ Vector(a)))
    return result + target


def _fit(rig, joints, xyz, weights):
    # Coordinates are in Blender world space, Z up. The native rest pose has
    # bent elbows, wider ankles and a shorter torso than Forma's A-pose.
    rest = {b.name[4:]: np.array(rig.matrix_world @ b.head_local)
            for b in rig.data.bones if b.name.startswith('DEF-')}
    fitted = np.zeros_like(xyz)
    groups = {}

    def assign(name, weight):
        name = 'DEF-' + name
        if name not in groups:
            groups[name] = np.zeros(len(xyz))
        groups[name] += weight

    z = xyz[:, 2]
    hip = rest['thigh.L'][2]
    shoulder = rest['upper_arm.L'][2]
    trunk = xyz.copy()
    trunk[:, 2] += np.interp(z, [.915, 1.424], [hip - .915, shoulder - 1.424])
    for key in ['Hips', 'Spine', 'Chest', 'Neck', 'Head']:
        weight = weights[key]
        fitted += trunk * weight[:, None]
        if key == 'Hips':
            assign('spine', weight)
        elif key in ('Spine', 'Chest'):
            # Distribute the torso over Brandon's segmented spine.
            centers = [1.018, 1.092, 1.155, 1.258, 1.409]
            for i, center in enumerate(centers):
                left = _smooth(trunk[:, 2], centers[i-1], center) if i else 1.
                right = _smooth(trunk[:, 2], center, centers[i+1]) if i < 4 else 0.
                assign('spine' + ('.%03d' % i if i else ''), weight * (left - right))
        else:
            assign('spine.005' if key == 'Neck' else 'spine.006', weight)
    for side, suffix in [('Left', '.L'), ('Right', '.R')]:
        for source, child, target, tip in [
                ('UpperLeg', 'LowerLeg', 'thigh', 'shin'),
                ('LowerLeg', 'Foot', 'shin', 'foot'),
                ('UpperArm', 'LowerArm', 'upper_arm', 'forearm'),
                ('LowerArm', 'Hand', 'forearm', 'hand')]:
            weight = weights[side + source]
            a, b = joints[side + source], joints[side + child]
            d, e = rest[target + suffix], rest[tip + suffix]
            mask = weight > 0
            fitted[mask] += weight[mask, None] * _segment(xyz[mask], a, b, d, e)
            # Brandon's limbs have two deform bones per segment for twist.
            along = (xyz - a) @ (b - a) / np.dot(b - a, b - a)
            blend = _smooth(along, .30, .70)
            assign(target + suffix, weight * (1. - blend))
            assign(target + suffix + '.001', weight * blend)
        for source, target in [('Shoulder', 'shoulder'), ('Hand', 'hand'),
                               ('Foot', 'foot'), ('Toes', 'toe')]:
            weight = weights[side + source]
            mask = weight > 0
            points = xyz[mask]
            if source == 'Shoulder':
                anchor = joints[side + 'UpperArm']
                offset = rest['upper_arm' + suffix] - anchor
                positions = trunk[mask].copy()
                positions[:, :2] += offset[:2] * _smooth(abs(points[:, 0]), .075, abs(anchor[0]))[:, None]
            elif source == 'Hand':
                wrist = joints[side + 'Hand']
                axis = wrist - joints[side + 'LowerArm']
                axis[1] = 0.
                tip = rig.data.bones['DEF-hand' + suffix].tail_local
                positions = _segment(points, wrist, wrist + axis, rest['hand' + suffix],
                                     np.array(rig.matrix_world @ tip), False)
            else:
                # Translate the shoe as a unit. Its sole stays flat in rest.
                positions = points + rest['foot' + suffix] - joints[side + 'Foot']
            fitted[mask] += positions * weight[mask, None]
            assign(target + suffix, weight)
    if not np.isfinite(fitted).all() or not np.allclose(sum(groups.values()), 1., atol=1e-5):
        raise ValueError('Invalid fitted body.')
    return fitted, groups


def _bind(mesh, rig, fitted, groups):
    mesh.data.vertices.foreach_set('co', fitted.astype(np.float32).ravel())
    for name, values in groups.items():
        if not rig.data.bones[name].use_deform:
            raise ValueError('Invalid deform group ' + name)
        group = mesh.vertex_groups.new(name=name)
        # Batch the common rigid regions, retaining full precision at bends.
        group.add(np.flatnonzero(values >= 1.).tolist(), 1., 'REPLACE')
        for i in np.flatnonzero((values > 0.) & (values < 1.)):
            group.add([int(i)], float(values[i]), 'REPLACE')
    mesh.data.update()
    armature = mesh.modifiers.new('Brandon | BodyRig', 'ARMATURE')
    armature.object = rig
    mesh.parent = rig
    mesh.matrix_parent_inverse = rig.matrix_world.inverted()


def _ground(scene, mesh, parent):
    # Correct this shoe's contact in a separate, removable parent action.
    # Nothing is written to Brandon's control curves or rest transforms.
    heights = []
    for frame in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(frame)
        obj = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
        heights.append(-min((obj.matrix_world @ Vector(v)).z for v in obj.bound_box))
    for frame, height in enumerate(heights, scene.frame_start):
        parent.location.z = height
        parent.keyframe_insert(data_path='location', index=2, frame=frame)
    parent.animation_data.action.name = 'Sole contact'
    scene.frame_set(0)


def create(template, helpers, source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    rig = _load_rig(scene, template, helpers)
    mesh, joints, xyz, weights, scale = _load_body(Path(source))
    fitted, groups = _fit(rig, joints, xyz, weights)
    _bind(mesh, rig, fitted, groups)
    parent = bpy.data.objects.new('Forma | Height and floor', None)
    scene.collection.objects.link(parent)
    parent.scale = (scale,) * 3
    rig.parent = parent
    _ground(scene, mesh, parent)
    bpy.context.view_layer.update()
    scene['Forma rig'] = 'Brandon BodyRig v48'
    scene['Forma action'] = 'walk_forward_in_place'
    scene['Forma weighted groups'] = len(groups)
    print('FORMA RIG', len(rig.data.bones), 'bones,', len(groups), 'groups,', len(mesh.data.vertices), 'vertices')
    return scene, rig, mesh
