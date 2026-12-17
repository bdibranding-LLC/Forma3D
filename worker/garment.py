"""Fit isolated clothing meshes, then bind the fitted rest shape to Brandon."""
from pathlib import Path
import shutil
import subprocess

import bpy
import numpy as np
from mathutils import Matrix

_FITTER = Path(__file__).resolve().parents[1] / 'tools' / 'fit_garment.mjs'
_STOCK = {'top': ('Brandon | petrol crew neck',),
          'trousers': ('Human.male_casualsuit02', 'Waistband')}
_PIVOT = {'top': (0., -.015, 1.25), 'trousers': (0., -.020, .995)}
_POSE_KEYS = {'t': 'Forma_T', 'relaxed': 'Forma_Relaxed', 'rest': 'Forma_Rest'}


def _has_pose_set(obj):
    keys = obj.data.shape_keys
    if not keys or len(keys.key_blocks) != 4:
        return False
    return {key.name for key in list(keys.key_blocks)[1:]} == set(_POSE_KEYS.values())


def _world_points(obj, pose_key=None):
    # Blender's glTF importer has already added the deltas to Basis and
    # converted to Z-up. Read the absolute coordinates before clearing keys.
    points = obj.data.shape_keys.key_blocks[pose_key].data if pose_key else obj.data.vertices
    if len(points) != len(obj.data.vertices):
        raise ValueError('Invalid Forma garment pose geometry.')
    xyz = np.empty((len(obj.data.vertices), 3), dtype='f4')
    points.foreach_get('co', xyz.ravel())
    matrix = np.asarray(obj.matrix_world)
    world = xyz @ matrix[:3, :3].T + matrix[:3, 3]
    if not np.isfinite(world).all():
        raise ValueError('Invalid garment coordinates.')
    return world


def _fit(slot, pose, points):
    """Use the viewer's exact placement in Three.js Y-up coordinates."""
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node.js is required for automatic clothing fit.')
    data = np.ascontiguousarray(points, dtype='<f4')
    result = subprocess.run(
        [node, str(_FITTER), slot, pose], input=data.tobytes(), capture_output=True,
        timeout=120, cwd=_FITTER.parents[1], creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        msg = result.stderr.decode('utf-8', 'replace').strip()[:480]
        raise ValueError('Automatic garment fit failed. ' + msg)
    if len(result.stdout) != data.nbytes:
        raise ValueError('Unexpected number of fitted garment vertices.')
    fitted = np.frombuffer(result.stdout, dtype='<f4').reshape(-1, 3)
    if not np.isfinite(fitted).all():
        raise ValueError('Automatic garment fit returned invalid positions.')
    return fitted[:, [0, 2, 1]] * [1., -1., 1.]


def _donor(scene, name):
    # Evaluate a copy in rest space. Preserve the shirt's subdivision without
    # changing the pose or animation of the rig even for a single frame.
    donor = scene.objects[name].copy()
    scene.collection.objects.link(donor)
    for modifier in list(donor.modifiers):
        if modifier.type == 'ARMATURE':
            donor.modifiers.remove(modifier)
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(donor.evaluated_get(graph),
                                          preserve_all_data_layers=True, depsgraph=graph)
    donor.modifiers.clear()
    donor.data = mesh
    return donor


def _bind(scene, meshes, slot):
    rig = scene.objects['BodyRig']
    names = (_STOCK[slot][0], 'Human') if slot == 'top' else _STOCK[slot]
    # Include the arms for long sleeves and the waistband for high-rise trousers.
    donor, extra = (_donor(scene, name) for name in names)
    bpy.context.view_layer.update()
    with bpy.context.temp_override(active_object=donor, object=donor,
                                   selected_objects=[donor, extra], selected_editable_objects=[donor, extra]):
        if 'FINISHED' not in bpy.ops.object.join():
            raise RuntimeError('Could not prepare garment weights.')
    try:
        bpy.context.view_layer.update()
        targets = [donor, *meshes]
        with bpy.context.temp_override(active_object=donor, object=donor,
                                       selected_objects=targets, selected_editable_objects=targets):
            status = bpy.ops.object.data_transfer(data_type='VGROUP_WEIGHTS', use_create=True,
                vert_mapping='POLYINTERP_NEAREST', layers_select_src='ALL', layers_select_dst='NAME')
            if 'FINISHED' not in status:
                raise RuntimeError('Could not transfer garment weights.')
        for obj in meshes:
            for group in reversed(list(obj.vertex_groups)):
                if group.name not in rig.data.bones:
                    obj.vertex_groups.remove(group)
            if not obj.vertex_groups or any(not v.groups for v in obj.data.vertices):
                raise RuntimeError('Incomplete garment binding. Check the imported mesh.')
            obj.modifiers.new('Forma | Follow body', 'ARMATURE').object = rig
    finally:
        data = donor.data
        bpy.data.objects.remove(donor, do_unlink=True)
        bpy.data.meshes.remove(data)


def attach(scene, root, meshes, slot, pose, adjustment, hidden_layers=()):
    """Fit the whole assembly as one piece, retaining its UVs and materials."""
    if slot not in _STOCK or pose not in ('a', 't', 'relaxed', 'rest'):
        raise ValueError('Unsupported garment slot or body pose.')
    authored = all(_has_pose_set(obj) for obj in meshes)
    key = _POSE_KEYS.get(pose) if authored else None
    parts = [_world_points(obj, key) for obj in meshes]
    if authored and slot == 'top':
        indices = {o.name: i for i, o in enumerate(meshes)}
        shell, shirt = indices.get('Jacket_Fleece'), indices.get('shirt01_Shirt_M_0')
        hood, seams = indices.get('Jacket_Hood'), indices.get('Jacket_Seams')
        if shell is not None and shirt is not None:
            eased_pair = len(parts[shell]) == 42712 and len(parts[shirt]) == 23013
            if 'jacket' in hidden_layers or eased_pair:
                # Release the refitted shirt's compression with the viewport's own correction.
                parts[shirt] = _fit('standalone-shirt', pose, parts[shirt][:, [0, 2, 1]] * [1., 1., -1.])
            if eased_pair and 'jacket' not in hidden_layers and hood is not None and seams is not None:
                fold = np.concatenate((parts[hood], parts[seams]))
                fitted_fold = _fit('hood-fold', pose, fold[:, [0, 2, 1]] * [1., 1., -1.])
                parts[hood], parts[seams] = np.split(fitted_fold, [len(parts[hood])])
    mirrored = [obj.matrix_world.determinant() < 0. for obj in meshes]
    fitted = np.concatenate(parts)
    if not authored:
        fitted = _fit(slot, pose, fitted[:, [0, 2, 1]] * [1., 1., -1.])
    pivot = Matrix.Translation(_PIVOT[slot])
    placement = np.asarray(pivot @ adjustment @ pivot.inverted())
    fitted = np.ascontiguousarray(fitted @ placement[:3, :3].T + placement[:3, 3], dtype='f4')
    if not np.isfinite(fitted).all():
        raise ValueError('Invalid adjusted garment coordinates.')
    start = 0
    for obj, part, flip in zip(meshes, parts, mirrored):
        # Work on the imported base geometry, including for a foreign skin.
        # Replace its animation with Brandon's rig on the exported copy only.
        obj.animation_data_clear()
        obj.parent = root
        obj.parent_type = 'OBJECT'
        obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.matrix_basis = Matrix.Identity(4)
        obj.modifiers.clear()
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        obj.shape_key_clear()
        obj.vertex_groups.clear()
        mesh = obj.data
        if mesh.has_custom_normals:
            with bpy.context.temp_override(active_object=obj, object=obj):
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        stop = start + len(part)
        mesh.vertices.foreach_set('co', fitted[start:stop].ravel())
        if flip:
            mesh.flip_normals()
        mesh.update()
        start = stop
    bpy.context.view_layer.update()
    if pose == 'rest':
        _bind(scene, meshes, slot)
        if authored and slot == 'top' and ('jacket' not in hidden_layers or 'shirt' not in hidden_layers):
            from hoodie_motion import apply
            apply(scene, meshes, hidden_layers)
    for name in _STOCK[slot]:
        scene.objects[name].hide_render = True
        scene.objects[name].hide_set(True)
    bpy.context.view_layer.update()
    return meshes
