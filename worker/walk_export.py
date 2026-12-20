"""Export only the locally skinned body and the active Brandon walk."""
from pathlib import Path
import bpy


def export_walk(scene, rig, mesh, path):
    """Bake the evaluated Rigify walk to one portable glTF skin and action."""
    action = rig.animation_data and rig.animation_data.action
    if not action or action.name != 'walk_forward_in_place' or tuple(action.frame_range) != (0., 99.):
        raise ValueError('Select the original 100-frame walk_forward_in_place action.')
    if mesh.type != 'MESH' or mesh.find_armature() != rig:
        raise ValueError('The walking body must be bound to the original armature.')

    scene.render.fps, scene.render.fps_base = 30, 1.
    scene.frame_start, scene.frame_end = 0, 99
    scene.frame_set(0)
    # Limit the glTF tree to one body and its rig. Rigify controls and drivers
    # still evaluate in Blender, but the player only needs skinning transforms.
    bpy.ops.object.select_all(action='DESELECT')
    objects = [rig, mesh]
    # The parent carries the generated height and optional sole-contact curve.
    # ACTIVE_ACTIONS merges that curve and the original walk into one clip.
    if rig.parent and rig.parent.type == 'EMPTY':
        objects.append(rig.parent)
    for obj in objects:
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    used = {g.group for v in mesh.data.vertices for g in v.groups if g.weight > 0}
    groups = {mesh.vertex_groups[i].name for i in used}
    unused = [b for b in rig.data.bones if b.use_deform and b.name not in groups]
    if not any(b.use_deform and b.name in groups for b in rig.data.bones):
        raise ValueError('No weighted deform bones on the walking body.')
    try:
        for bone in unused:
            bone.use_deform = False
        # Bake each weighted joint relative to BodyRig. Nested stretch and
        # twist constraints create shear, which glTF cannot store as local TRS.
        result = bpy.ops.export_scene.gltf(
            filepath=str(Path(path).resolve()), export_format='GLB', check_existing=False,
            use_selection=True, use_active_scene=True, export_yup=True,
            export_skins=True, export_def_bones=True, export_morph=False,
            export_hierarchy_flatten_bones=True,
            export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
            export_nla_strips_merged_animation_name=action.name, export_anim_single_armature=False,
            export_force_sampling=True, export_frame_range=True, export_frame_step=1,
            export_cameras=False, export_lights=False, export_extras=False,
        )
    finally:
        for bone in unused:
            bone.use_deform = True
    if 'FINISHED' not in result:
        raise RuntimeError('Could not export the walking model.')
