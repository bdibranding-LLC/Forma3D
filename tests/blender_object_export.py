"""Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tests/blender_object_export.py"""
import json
import math
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
sys.dont_write_bytecode = True
from build import build, linear_color


def textured_fixture(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cube_add()
    material = bpy.data.materials.new('Glaze')
    bpy.context.object.data.materials.append(material)
    tree = material.node_tree
    source = tree.nodes.new('ShaderNodeTexImage')
    source.image = bpy.data.images.new('Glaze texture', 2, 2)
    source.image.pixels[:] = [.4, .7, .1, 1.] * 4
    source.image.pack()
    shader = tree.nodes['Principled BSDF']
    tree.links.new(source.outputs['Color'], shader.inputs['Base Color'])
    channels = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(source.outputs['Color'], channels.inputs[0])
    tree.links.new(channels.outputs['Green'], shader.inputs['Roughness'])
    tree.links.new(channels.outputs['Blue'], shader.inputs['Metallic'])
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB')


def unlit_copy(source, target):
    raw = source.read_bytes()
    end = 20 + struct.unpack_from('<I', raw, 12)[0]
    spec = json.loads(raw[20:end])
    spec.setdefault('extensionsUsed', []).append('KHR_materials_unlit')
    spec['materials'][0]['extensions'] = {'KHR_materials_unlit': {}}
    chunk = json.dumps(spec).encode()
    chunk += b' ' * (-len(chunk) % 4)
    header = struct.pack('<4s4I', b'glTF', 2, len(raw) - end + 20 + len(chunk), len(chunk), 0x4e4f534a)
    target.write_bytes(header + chunk + raw[end:])


def check_geometry(scene, part, fraction):
    root = scene.objects['Forma | ' + part['name']]
    mesh, = [child for child in root.children_recursive if child.type == 'MESH']
    actual = [mesh.matrix_world @ vert.co for vert in mesh.data.vertices]
    edits = part['objectEdits']
    # Compute points in the editor's Y-up coordinates before converting to Blender.
    for point in [(1, 0, 0), (0, 1, 0), (0, 0, 1)]:
        point = Vector(point) * Vector(edits['size']) - Vector(edits['pivot'])
        point = Matrix.Rotation(math.tau * fraction, 3, edits['spin'].upper()) @ point
        for axis, angle in zip('ZYX', reversed(part['rotation'])):
            point = Matrix.Rotation(math.radians(angle), 3, axis) @ point
        x, y, z = Vector(part['position']) + part['scale'] * (point + Vector(edits['pivot']))
        assert min((v - Vector((x, -z, y))).length for v in actual) < 1e-5, actual


def check_framing(scene):
    for obj in scene.objects:
        if obj.type == 'MESH':
            for vertex in obj.data.vertices:
                u, v, depth = world_to_camera_view(scene, scene.camera, obj.matrix_world @ vertex.co)
                assert depth > 0 and 0 < u < 1 and 0 < v < 1, (scene.frame_current, obj, u, v)


def verify(folder):
    obj, glb = folder / 'prop.obj', folder / 'painted.glb'
    obj.write_text('v 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\n')
    textured_fixture(glb)
    unlit = folder / 'unlit.glb'
    unlit_copy(glb, unlit)
    finish = dict(color='#ad4308', roughness=.2, metalness=.8)
    rotating = [dict(name=axis, file=str(obj), position=[1, 2, 3], rotation=[15, 25, 45], scale=1.5,
                     objectEdits=dict(size=[1.2, .8, 2], pivot=[.5, .3, -.1], spin=axis, **finish))
                for axis in 'xyz']
    rotating[0]['objectEdits']['pivot'] = [0, 8, 0]
    parts = rotating + [dict(name='painted', file=str(glb), objectEdits=finish),
                        dict(name='unlit', file=str(unlit), objectEdits=finish)]
    path, output = folder / 'job.json', folder / 'objects.blend'
    path.write_text(json.dumps(dict(source='import', parts=parts, output=str(output))))
    build(path)
    bpy.ops.wm.open_mainfile(filepath=str(output), use_scripts=False)
    scene = bpy.context.scene
    count = scene.frame_end - scene.frame_start + 1
    assert count == round(6 * scene.render.fps / scene.render.fps_base)
    for fraction in (0, .125, .25, .5, .75, 1, 1.25):
        scene.frame_set(scene.frame_start + round(count * fraction))
        for part in rotating:
            check_geometry(scene, part, fraction)
        check_framing(scene)
    for part in parts:
        root = scene.objects['Forma | ' + part['name']]
        mesh, = [child for child in root.children_recursive if child.type == 'MESH']
        shader = mesh.active_material.node_tree.nodes['Principled BSDF']
        for key, socket in [('roughness', 'Roughness'), ('metalness', 'Metallic')]:
            assert not shader.inputs[socket].is_linked
            assert math.isclose(shader.inputs[socket].default_value, finish[key], abs_tol=1e-6)
        mix = shader.inputs['Base Color'].links[0].from_node
        assert mix.blend_type == 'MULTIPLY'
        assert (Vector(mix.inputs[2].default_value[:3]) - Vector(linear_color(finish['color'], 'tint'))).length < 1e-6
        if part['name'] in ('painted', 'unlit'):
            assert mix.inputs[1].links[0].from_node.image.packed_file
    # A still should use the editor's rest transform even when the .blend spins.
    still = folder / 'objects.png'
    camera = dict(position=[0, 0, 8], quaternion=[0, 0, 0, 1], fov=45)
    render = dict(camera=camera, width=128, height=128, quality='preview', preset='studio', exposure=0)
    path.write_text(json.dumps(dict(source='import', parts=parts, render=render, output=str(still))))
    build(path)
    assert still.read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
    assert (bpy.context.scene.camera.location - Vector((0, -8, 0))).length < 1e-5
    assert not bpy.context.scene.objects.get('Forma | Spin')
    for part in rotating:
        check_geometry(bpy.context.scene, part, 0.)
    # MCP supplies no live viewport. Fit all visible parts at their original offsets.
    render.update(fitObject=True, width=128, height=160)
    still = folder / 'mcp.png'
    path.write_text(json.dumps(dict(source='import', parts=parts, render=render, output=str(still))))
    build(path)
    assert still.read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
    check_framing(bpy.context.scene)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print('VERIFIED object edits, textured material, three rotation axes, editor still and MCP framing')


# Blender treats braces in the Windows sandbox's temp path as render variables.
with TemporaryDirectory(dir=Path(__file__).parent, prefix='forma-object-test-') as folder:
    verify(Path(folder))
