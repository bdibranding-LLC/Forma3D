"""Symmetric editor poses. Only use on the in-memory copy of the Brandon rig."""
from math import atan2, radians, sin, cos

import bpy
import numpy as np
from mathutils import Matrix, Vector

# (degrees down from horizontal, forward slope) for shoulder, elbow and wrist.
# A slight outward angle keeps the relaxed fingers away from the trousers.
_ARM_DIRECTIONS = {
    'a': ((45., 0.),) * 3,
    't': ((0., 0.),) * 3,
    'relaxed': ((78., 0.), (87., -.13), (87., -.04)),
}


def _detach(obj):
    if obj.animation_data:
        obj.animation_data.action = None
        obj.animation_data.use_nla = False


def _direct(bone, direction):
    swing = (bone.tail - bone.head).rotation_difference(direction)
    rot = swing @ bone.matrix.to_quaternion()
    bone.matrix = Matrix.LocRotScale(bone.head, rot, (1., 1., 1.))


def _center_head(scene, rig):
    """Align the scanned face with the spine without altering the camera or scan."""
    graph = bpy.context.evaluated_depsgraph_get()
    bones = rig.pose.bones
    world = rig.matrix_world

    def eye_center(name):
        eye = scene.objects[name].evaluated_get(graph)
        vertices = np.empty((len(eye.data.vertices), 3), dtype='f4')
        eye.data.vertices.foreach_get('co', vertices.ravel())
        return eye.matrix_world @ Vector(vertices.mean(axis=0, dtype=np.float64))

    # The skull joint is centered in the neutral rig, but the attached scan
    # is offset and turned slightly. Keep the eye height and profile depth.
    left, right = eye_center('Eye_L'), eye_center('Eye_R')
    pivot, across = (left + right) * .5, left - right
    target = pivot.copy()
    target.x = (world @ bones['DEF-spine'].head).x
    yaw = Matrix.Rotation(-atan2(across.y, across.x), 4, 'Z')
    correction = Matrix.Translation(target) @ yaw @ Matrix.Translation(-pivot)

    # Rigify stretches the neck toward the head control. Account for its
    # rest length so the deform bone receives the requested displacement.
    neck, control = bones['ORG-spine.005'], bones['head']
    stretch = next(c for c in neck.constraints if c.type == 'STRETCH_TO')
    skull = world @ bones['DEF-spine.006'].matrix
    goal = correction @ skull
    initial = world @ control.matrix
    pose = correction @ initial
    pose.translation = initial.translation + (goal.translation - skull.translation) * (
        stretch.rest_length / neck.bone.length)
    control.matrix = world.inverted() @ pose
    bpy.context.view_layer.update()


def apply_display_pose(scene, pose='a'):
    """Return the rig to neutral, then set the arm controls in FK mode."""
    if pose not in _ARM_DIRECTIONS:
        raise ValueError('Expected A, T or relaxed display pose.')
    rig = scene.objects['BodyRig']
    _detach(rig)
    rig.data.pose_position = 'POSE'
    bones = rig.pose.bones
    for bone in bones:
        bone.matrix_basis = Matrix.Identity(4)
    for side in ('L', 'R'):
        bones['upper_arm_parent.' + side]['IK_FK'] = 1.
    sway = scene.objects['Brandon | Hair follow-through']
    _detach(sway)
    sway.location = (0., 0., 0.)
    rig.update_tag()
    bpy.context.view_layer.update()

    # Pose bones in armature space, not mirrored local Euler angles.
    chain = ('upper_arm_fk', 'forearm_fk', 'hand_fk')
    for segment, (down, forward) in zip(chain, _ARM_DIRECTIONS[pose]):
        angle = radians(down)
        for suffix, sign in (('.L', 1.), ('.R', -1.)):
            direction = Vector((sign * cos(angle), forward, -sin(angle))).normalized()
            _direct(bones[segment + suffix], direction)
        # The next bone inherits the newly solved parent matrix.
        bpy.context.view_layer.update()
    _center_head(scene, rig)
