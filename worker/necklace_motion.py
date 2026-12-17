"""Pose correctives for the fitted Brandon crew neck and its curb chain."""
import bpy
import numpy as np
from mathutils import Matrix


_FRONT = 'Forma | Collar under chin'


def _marker(scene, rig, joint, point, label):
    """Follow a point offset from a joint, without touching the source rig."""
    bone = rig.data.bones[joint]
    marker = bpy.data.objects.new('Forma | ' + label, None)
    scene.collection.objects.link(marker)
    marker.empty_display_size = .002
    marker.hide_render = marker.hide_select = True
    marker.parent = rig
    marker.parent_type = 'BONE'
    marker.parent_bone = joint
    # A bone-parented object's origin lies at the tail.
    rest = rig.matrix_world @ bone.matrix_local @ Matrix.Translation((0., bone.length, 0.))
    marker.matrix_basis = rest.inverted() @ Matrix.Translation(point)
    marker.hide_set(True)
    return marker


def _positions(obj):
    p = np.empty((len(obj.data.vertices), 3), dtype='f4')
    obj.data.vertices.foreach_get('co', p.ravel())
    return p


def _falloff(points, center, radii):
    return np.exp(-.5 * np.sum(((points - center) / radii)**2, axis=1))


def _key(obj, name, target):
    if obj.data.shape_keys is None:
        obj.shape_key_add(name='Basis', from_mix=False)
    key = obj.shape_key_add(name=name, from_mix=False)
    key.data.foreach_set('co', np.ascontiguousarray(target, dtype='f4').ravel())
    return key.driver_add('value').driver


def _separation(driver, a, b, expression):
    gap = driver.variables.new()
    gap.name = 'gap'
    gap.type = 'LOC_DIFF'
    gap.targets[0].id, gap.targets[1].id = a, b
    driver.expression = expression


def fit_collar(scene, shirt):
    """Compress the front when the jaw drops and ease the back on a deep twist."""
    if shirt.data.shape_keys and _FRONT in shirt.data.shape_keys.key_blocks:
        return
    rig = scene.objects['BodyRig']
    p = _positions(shirt)
    front = _falloff(p, (.040, -.074, 1.490), (.049, .036, .038))
    driver = _key(shirt, _FRONT, p + front[:, None] * [.006, -.003, -.014])
    chin = _marker(scene, rig, 'DEF-spine.006', (0., -.115, 1.545), 'Chin contact')
    collar = _marker(scene, rig, 'DEF-spine.004', (.045, -.074, 1.494), 'Front collar contact')
    _separation(driver, chin, collar, 'min(1,max(0,(0.039-gap)/0.015))')

    # Measure shear between the head and base of neck at a common bind point.
    nape = (-.075, .020, 1.532)
    rear = _falloff(p, (-.078, .026, 1.525), (.030, .050, .030))
    driver = _key(shirt, 'Forma | Rear collar ease', p + rear[:, None] * [-.008, .007, 0.])
    high = _marker(scene, rig, 'DEF-spine.006', nape, 'Upper nape')
    low = _marker(scene, rig, 'DEF-spine.004', nape, 'Lower nape')
    _separation(driver, high, low, 'min(1,max(0,(gap-0.008)/0.020))')


def follow_collar(chain, tops, starts):
    """Move each complete link as the cloth compresses. Leave the bail attached."""
    shirt = next((o for o in tops if o.data.shape_keys and _FRONT in o.data.shape_keys.key_blocks), None)
    if shirt is None:
        return
    p = _positions(chain)
    lengths = np.diff([*starts, len(p)])
    centers = np.add.reduceat(p, starts, axis=0) / lengths[:, None]
    front = _falloff(centers, (.048, -.074, 1.494), (.058, .045, .050))
    distance = np.linalg.norm(centers - centers[0], axis=1)
    t = np.clip(distance / .075, 0., 1.)
    amount = np.repeat(front * t*t*(3.-2.*t), lengths)
    driver = _key(chain, _FRONT, p + amount[:, None] * [.006, -.003, -.012])
    driver.type = 'AVERAGE'
    follow = driver.variables.new()
    follow.type = 'SINGLE_PROP'
    target = follow.targets[0]
    target.id_type = 'KEY'
    target.id = shirt.data.shape_keys
    target.data_path = target.id.key_blocks[_FRONT].path_from_id('value')
