"""Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tests/blender_scene_export.py -- [--studio]"""
import json
import math
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
sys.dont_write_bytecode = True
from build import build


def animated_fixture(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.ops.mesh.primitive_cube_add(size=.2)
    cube = bpy.context.object
    for frame, x in [(0, 0.), (30, .6)]:
        cube.location.x = x
        cube.keyframe_insert(data_path='location', frame=frame)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_frame_range=False)


def place(point, settings):
    for axis, angle in zip('ZYX', reversed(settings['rotation'])):
        point = Matrix.Rotation(math.radians(angle), 3, axis) @ point
    return Vector(settings['position']) + settings['scale'] * point


def check_scene(items, fraction, fit):
    scene = bpy.context.scene
    for item in items:
        root = scene.objects['Forma | ' + item['name']]
        objects = bpy.data.collections[item['name']].objects
        assert all(o.parent or o == root for o in objects)
        mesh, = [o for o in objects if o.type == 'MESH']
        part, = item['project']['parts']
        points = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
        if 'objectEdits' in part:
            pivot = Vector(part['objectEdits']['pivot'])
            point = Vector((2, 0, 0)) - pivot
            point = Matrix.Rotation(math.tau * fraction, 3, 'Y') @ point
            x, y, z = place(place(point, part) + part['scale'] * pivot, item)
            assert min((p - Vector((x, -z, y))).length for p in points) < 1e-5, (
                item['name'], scene.frame_current, root.matrix_world, points, (x, -z, y))
        if fit:
            for point in points:
                u, v, depth = world_to_camera_view(scene, scene.camera, point)
                assert depth > 0 and 0 < u < 1 and 0 < v < 1, (item['name'], u, v)


def verify(folder):
    obj, model = folder / 'panel.obj', folder / 'clip.glb'
    obj.write_text('v 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\n')
    animated_fixture(model)
    edits = dict(size=[2, .75, 1], pivot=[.4, .2, -.1], spin='y', color='#308c12')
    door = dict(file=str(obj), name='Panel', position=[1, 2, -1], rotation=[12, -7, 30], scale=.8, objectEdits=edits)
    animated = dict(file=str(model), name='Cube', position=[0, 1, 0], rotation=[0, 0, 0], scale=1)
    items = [dict(name=name, position=[x, .1, -.3], rotation=[-5, x * 18, 22], scale=scale,
                  project=dict(source='import', parts=[part]))
             for name, x, scale, part in [('Door', 2, 1.2, door), ('Figure', -2, 1., animated),
                                          ('Second figure', 0, .5, animated), ('Second door', -1, .5, door)]]
    path, output = folder / 'job.json', folder / 'scene.blend'
    job = dict(mode='scene', source='import', instances=items)
    path.write_text(json.dumps(dict(job, output=str(output))))
    build(path)
    bpy.ops.wm.open_mainfile(filepath=str(output), use_scripts=False)
    scene = bpy.context.scene
    assert scene.frame_end >= 180
    for frame in [1, 46, 91, 136]:
        scene.frame_set(frame)
        check_scene(items, (frame - 1) / 180, True)
    for key in ['Figure', 'Second figure']:
        mesh, = [obj for obj in bpy.data.collections[key].objects if obj.type == 'MESH']
        scene.frame_set(1)
        before = mesh.matrix_world.translation.copy()
        scene.frame_set(30)
        assert (mesh.matrix_world.translation - before).length > .2
    camera = dict(position=[0, 1, 12], quaternion=[0, 0, 0, 1], fov=45)
    render = dict(camera=camera, width=128, height=160, quality='preview', preset='studio', exposure=0)
    for fit in [False, True]:
        output = folder / ('fitted.png' if fit else 'editor.png')
        path.write_text(json.dumps(dict(job, output=str(output), render=dict(render, fitObject=fit))))
        build(path)
        assert output.read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
        if not fit:
            assert (bpy.context.scene.camera.location - Vector((0, -12, 1))).length < 1e-5
        check_scene(items, 0., fit)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print('VERIFIED multi-project placement, duplicate animated imports, object edits and camera framing')


def verify_studio(folder):
    ring = dict(id='test-band', side='left', finger='ring', style='band', enabled=True,
                metal='#e6b660', stone='#f4fbff', roughness=.2, width=4)
    actor = dict(source='brandon', hair=2, move=2, parts=[], shirt='#aa3412', pose='a', rings=[ring])
    other = dict(actor, hair=4, shirt='#143abc', pose='t', rings=[])
    model = folder / 'panel.obj'
    model.write_text('v 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\n')
    prop = dict(source='import', parts=[dict(name='Panel', file=str(model), objectEdits=dict(color='#fac091'))])
    items = [dict(name='Left', position=[-1, 0, 0], rotation=[0, 30, 0], scale=1, project=actor),
             dict(name='Table', position=[0, 0, 0], rotation=[0, 0, 0], scale=.4, project=prop),
             dict(name='Right', position=[1, 0, 0], rotation=[0, -30, 0], scale=.95, project=other)]
    path, output = folder / 'job.json', folder / 'studio.blend'
    path.write_text(json.dumps(dict(mode='scene', source='import', instances=items, output=str(output))))
    build(path)
    bpy.ops.wm.open_mainfile(filepath=str(output), use_scripts=False)
    scene = bpy.context.scene
    assert len(bpy.data.scenes) == 1
    assert all(image.packed_file for image in bpy.data.images if image.source == 'FILE')
    assert len(bpy.data.collections['Table'].objects) >= 2
    graph = bpy.context.evaluated_depsgraph_get()
    for i, name in enumerate(['Left', 'Right']):
        group = bpy.data.collections[name]
        root = scene.objects['Forma | ' + name]
        assert all(obj.parent or obj == root for obj in group.objects)
        assert all(obj.type not in {'LIGHT', 'CAMERA'} for obj in group.objects)
        assert any(obj.get('Forma ring') == ring['id'] for obj in group.objects) == (i == 0)
        rig, = [o for o in group.objects if o.type == 'ARMATURE']
        assert rig.parent == root
        assert any(obj.type == 'CURVES' and not obj.hide_render for obj in group.objects)
        shirt = next(o for o in group.objects if o.name.startswith('Brandon | petrol crew neck'))
        color = shirt.data.materials[0].diffuse_color
        assert (color[0] > color[2]) == (i == 0)
        eye = next(o for o in group.objects if o.name.startswith('Eye_R')).evaluated_get(graph)
        center = sum([eye.matrix_world @ Vector(c) for c in eye.bound_box], Vector()) / 8
        assert abs(center.x - root.location.x) < .2 and 1.3 < center.z < 1.9
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print('VERIFIED independent studio actors, jewelry, packed textures and an imported object')


# Blender treats braces in the Windows sandbox's temp path as render variables.
with TemporaryDirectory(dir=Path(__file__).parent, prefix='forma-scene-test-') as folder:
    verify(Path(folder))
if '--studio' in sys.argv:
    with TemporaryDirectory(prefix='forma-studio-test-') as folder:
        verify_studio(Path(folder))
