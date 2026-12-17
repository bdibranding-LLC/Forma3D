"""Relate frame-1 hair files to an upright, body-centered editor pose."""
import numpy as np
import bpy
from catalog_hair import SKULL, studio_alignment

# The display pose centers the head over the body's x=0 symmetry plane.
# Keep that plane fixed as Blender +Z up becomes glTF +Y.
VIEW = np.array([[1., 0., 0., 0.], [0., 0., 1., 0.],
                 [0., -1., 0., 0.], [0., 0., 0., 1.]])


def _skull(scene):
    rig = scene.objects['BodyRig'].evaluated_get(bpy.context.evaluated_depsgraph_get())
    bone = rig.pose.bones[SKULL]
    return np.array(rig.matrix_world @ bone.matrix @ bone.bone.matrix_local.inverted()
                    @ rig.matrix_world.inverted(), dtype=np.float64)


def _drape(scene):
    graph = bpy.context.evaluated_depsgraph_get()
    anchor = scene.objects['Brandon | Upper back anchor'].evaluated_get(graph)
    shoulder = np.linalg.inv(_skull(scene)) @ np.array(anchor.matrix_world)
    sway = scene.objects['Brandon | Hair follow-through'].evaluated_get(graph)
    return (shoulder - np.eye(4))[:3].tolist(), list(sway.matrix_world.translation)


def capture(scene):
    """Snapshot original FHR2 to rest space before setting the editor pose."""
    alignment = np.eye(4)
    alignment[:3] = studio_alignment(scene)
    return {'rest': np.linalg.inv(VIEW @ alignment @ _skull(scene)), 'drape': _drape(scene)}


def aligned_pose(scene, before):
    """Return Blender-to-viewer and original-groom-to-viewer matrices."""
    bpy.context.view_layer.update()
    hair = VIEW @ _skull(scene) @ before['rest']
    if not np.allclose(hair[:3, :3].T @ hair[:3, :3], np.eye(3), atol=1e-5):
        raise ValueError('The editor skull transform contains non-rigid scaling.')
    return VIEW[:3].copy(), hair


def drape_parameters(scene, before):
    """Map each packed knot into skull-rest coordinates to update the shoulder blend."""
    return {'rest': before['rest'][:3].tolist(), 'source': before['drape'], 'target': _drape(scene)}
