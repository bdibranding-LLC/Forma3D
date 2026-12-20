"""Assemble project instances in a fresh Blender scene without modifying their source projects."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy


def _studio_objects(collection):
    """Transfer the active look, rig and helper empties, excluding the template's portrait studio."""
    if collection.hide_render:
        return
    for obj in collection.objects:
        if obj.type in {'CAMERA', 'LIGHT'} or obj.name.startswith('Studio | '):
            continue
        if obj.type == 'CURVE' and obj.name.startswith('Meshy '):
            continue
        if not obj.hide_render or obj.type == 'EMPTY':
            yield obj
    for child in collection.children:
        yield from _studio_objects(child)


def _stage(project, target, prepare):
    # Each template opens its own Blender file and resolves parts by their
    # original names. Complete all fitting before bringing actors together.
    scene, _, alignment, _ = prepare({**project, 'render': {'pose': project.get('pose', 'a')}})
    objects = set(_studio_objects(scene.collection))
    for obj in list(objects):
        while obj.parent:
            obj = obj.parent
            objects.add(obj)
    group = bpy.data.collections.new('Forma | Prepared actor')
    for obj in objects:
        # Groom visibility belongs to the template's scene. Keep the selected
        # strands without carrying the global style driver into the assembly.
        if obj.animation_data:
            paths = {curve.data_path for curve in obj.animation_data.drivers}
            for key in paths.intersection({'hide_render', 'hide_viewport'}):
                value = getattr(obj, key)
                obj.driver_remove(key)
                setattr(obj, key, value)
        group.objects.link(obj)
    # Blender's partial library writer can encounter a loopback through the
    # studio's shape-key drivers. Save an isolated copy and append just this
    # named collection, retaining all dependencies without the studio scene.
    scene.collection.children.link(group)
    result = bpy.ops.wm.save_as_mainfile(filepath=str(target), copy=True, compress=True, relative_remap=False)
    if 'FINISHED' not in result or not target.stat().st_size:
        raise RuntimeError('Could not prepare the studio character.')
    return group.name, alignment.inverted() if alignment is not None else None


def _append_studio(path, name):
    previous = set(bpy.data.images)
    with bpy.data.libraries.load(str(path), link=False) as (_, payload):
        payload.collections = [name]
    group, = payload.collections
    if group is None:
        raise RuntimeError('Could not load the prepared studio character.')
    # The template textures are embedded. Keep their unpack paths portable
    # when the scene is saved on a different drive.
    for image in set(bpy.data.images) - previous:
        if image.packed_file:
            image.filepath_raw = '//textures/' + Path(image.filepath_raw).name
    return group


def _import_group(scene, project, prepare, rendering):
    objects = set(bpy.data.objects)
    collections = set(bpy.data.collections)
    if rendering:
        project = {**project, 'render': {}}
    _, _, _, motion_bounds = prepare(project, scene)
    group = bpy.data.collections.new('Forma | Imported project')
    for obj in set(bpy.data.objects) - objects:
        group.objects.link(obj)
        for owner in list(obj.users_collection):
            if owner != group:
                owner.objects.unlink(obj)
    for collection in set(bpy.data.collections) - collections - {group}:
        if not collection.objects and not collection.children:
            bpy.data.collections.remove(collection)
    return group, motion_bounds or []


def _place(scene, group, name, matrix):
    group.name = name
    scene.collection.children.link(group)
    root = bpy.data.objects.new('Forma | ' + name, None)
    root.empty_display_size = .1
    root.matrix_world = matrix
    # Keep relative object transforms, bone parenting and local actions intact.
    for obj in group.objects:
        if obj.parent is None:
            obj.parent = root
    group.objects.link(root)


def assemble(job, prepare, transform):
    instances = job['instances']
    rendering = job.get('render') is not None
    meshes, motion_bounds = [], []
    with TemporaryDirectory(prefix='forma-scene-', dir=os.environ.get('FORMA_SCENE_TEMP')) as folder:
        staged = {}
        for i, item in enumerate(instances):
            project = item['project']
            if project['source'] == 'brandon' or isinstance(project.get('hair'), str):
                path = Path(folder) / f'actor-{i}.blend'
                staged[i] = (path, *_stage(project, path, prepare))

        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.fps, scene.render.fps_base = 30, 1.
        ranges = []
        for i, item in enumerate(instances):
            matrix = transform(item)
            if i in staged:
                path, name, alignment = staged[i]
                group = _append_studio(path, name)
                if alignment is not None:
                    matrix = matrix @ alignment
            else:
                group, orbit = _import_group(scene, item['project'], prepare, rendering)
                motion_bounds.extend(matrix @ corner for corner in orbit)
                if orbit:
                    ranges.append((1, 180))
                for obj in group.objects:
                    # A facial close-up may animate shape keys alone.
                    for owner in (obj, getattr(obj.data, 'shape_keys', None)):
                        action = owner and owner.animation_data and owner.animation_data.action
                        if action and not obj.name.startswith('Forma | Spin'):
                            start, end = action.frame_range
                            ranges.append((round(start), round(end)))
            _place(scene, group, item['name'], matrix)
            meshes.extend(obj for obj in group.objects if not obj.hide_render and
                          obj.type in {'MESH', 'CURVE', 'CURVES'})
        if not meshes:
            raise ValueError('The scene has no visible geometry.')
        if ranges:
            scene.frame_start = min(start for start, _ in ranges)
            scene.frame_end = max(end for _, end in ranges)
        scene.frame_set(1 if rendering else scene.frame_start)
        bpy.context.view_layer.update()
    return scene, meshes, motion_bounds
