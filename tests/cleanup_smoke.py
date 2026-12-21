"""Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tests/cleanup_smoke.py"""
import json
import math
from pathlib import Path
import shutil
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from clean_generated import bounds, clean, images, load, stats


def fixture(path, morph=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, location=(5, 6, -4))
    obj = bpy.context.object
    obj.scale = (1, 2, 3)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # A stray triangle, two coincident vertices and an unconnected line.
    mesh = obj.data
    vertices = [v.co[:] for v in mesh.vertices]
    faces = [p.vertices[:] for p in mesh.polygons]
    n = len(vertices)
    vertices.extend([(5, 5, 5), (5.0001, 5, 5), (5, 5, 5.0001), (15, 15, 15), (16, 16, 16)])
    vertices.extend(vertices[i] for i in faces[0][:2])
    faces[0] = (n + 5, n + 6, faces[0][2])
    faces[10] = tuple(reversed(faces[10]))
    faces.append((n, n + 1, n + 2))
    mesh.clear_geometry()
    mesh.from_pydata(vertices, [(n + 3, n + 4)], faces)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project()
    bpy.ops.object.mode_set(mode='OBJECT')
    material = bpy.data.materials.new('Material')
    mesh.materials.append(material)
    tree = material.node_tree
    node = tree.nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.new('Paint', 128, 64)
    node.image.generated_color = (.8, .2, .4, 1.)
    node.image.pack()
    tree.links.new(node.outputs['Color'], tree.nodes['Principled BSDF'].inputs['Base Color'])
    if morph:
        obj.shape_key_add(name='Basis')
        obj.shape_key_add(name='Smile').data[0].co.z += .25
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_mesh_edges=True)


def run(source, name, **options):
    output = source.parent / (name + '.glb')
    settings, report = output.with_suffix('.options.json'), output.with_suffix('.json')
    settings.write_text(json.dumps(dict(kind='prop', **options)))
    clean(source, output, settings, report)
    return output, json.loads(report.read_text())


def check_lods(source, collision=False):
    objects = load(source)
    reference = bounds(objects)
    transforms = {obj.name: obj.matrix_world.copy() for obj in bpy.context.scene.objects}
    original = stats(objects)
    _, report = run(source, 'extras', lods=True, collision=collision)
    assert report['applied'] == (['collision', 'lods'] if collision else ['lods']), report
    previous = original['triangles']
    for level in (1, 2):
        meshes = load(source.with_name(f'lod{level}.glb'))
        reduced = stats(meshes)
        low, high = bounds(meshes)
        print('LOD', source.name, level, reduced['triangles'], 'bottom, top:', low.z, high.z, flush=True)
        assert 0 < reduced['triangles'] < previous
        previous = reduced['triangles']
        assert reduced['texture'] == original['texture']
        for actual, expected in zip((low, high), reference):
            assert (actual - expected).length < 1e-5, (actual, expected)
        # Keep the source nodes and their local pivots in place.
        for name, expected in transforms.items():
            actual = bpy.context.scene.objects[name].matrix_world
            assert all((a - b).length < 1e-5 for a, b in zip(actual, expected)), name


def check_transformed(root):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.object.empty_add(location=(2, -1, 8), rotation=(.12, -.31, .63))
    pivot = bpy.context.object
    pivot.name = 'Offset pivot'
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, location=(-2, -.4, 1))
    left = bpy.context.object
    left.parent = pivot
    left.scale = (.7, .8, 1.6)
    # Shared geometry with different rotations, both clear of the floor.
    right = left.copy()
    right.location = (1.5, 1.2, -.4)
    right.rotation_euler = (.8, .5, .3)
    bpy.context.scene.collection.objects.link(right)
    source = root / 'offset.glb'
    bpy.ops.export_scene.gltf(filepath=str(source), export_format='GLB')
    check_lods(source)


def check_scout(root):
    source = root / 'Scout.glb'
    shutil.copyfile(Path(__file__).resolve().parents[1] / 'examples' / 'Scout.glb', source)
    result, report = run(source, 'Scout-clean', height=1.75, ground=True, triangles=7000, loose=True,
                         normals=True, materials=True, texture=4096)
    assert math.isclose(report['after']['size'][1], 1.75, abs_tol=1e-5)
    assert 0 < report['after']['triangles'] <= 7000
    check_lods(result)


def check_flat(root):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_plane_add(location=(1, 2, 3))
    model = root / 'flat.glb'
    bpy.ops.export_scene.gltf(filepath=str(model), export_format='GLB')
    result, report = run(model, 'flat-clean', height=2, triangles=1, materials=True, ground=True)
    assert report['skipped'] == ['height', 'triangles'], report
    assert report['applied'] == ['ground', 'materials'], report
    mesh, = load(result)
    assert mesh.active_material.name.startswith('Forma3D_prop')
    assert mesh.matrix_world == Matrix.Identity(4)
    assert all(abs(v.co.z) < 1e-6 for v in mesh.data.vertices)
    _, simple = run(model, 'flat-extras', lods=True, collision=True)
    assert simple['skipped'] == ['lods'] and simple['applied'] == ['collision'], simple
    assert not list(root.glob('lod*.glb'))


def check_small(root):
    # The second reduction hits the same four-triangle limit as the first.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cone_add(vertices=4)
    small = root / 'pyramid.glb'
    bpy.ops.export_scene.gltf(filepath=str(small), export_format='GLB')
    _, report = run(small, 'pyramid-extras', lods=True, collision=True)
    assert report['skipped'] == ['lods'] and report['applied'] == ['collision'], report
    assert not list(root.glob('lod*.glb'))
    assert stats(load(root / 'collision.glb'))['triangles'] == 12


def verify(root):
    source = root / 'model.glb'
    fixture(source)
    original = source.read_bytes()
    unchanged, report = run(source, 'unchanged')
    assert not report['applied'] and unchanged.read_bytes() == original
    opts = dict(height=2.5, ground=True, yaw=90, loose=True, weld=True, islands=True,
                normals=True, materials=True, texture=32, triangles=160)
    result, report = run(source, 'clean', **opts)
    print('CLEAN', report, flush=True)
    assert source.read_bytes() == original
    assert report['before']['triangles'] == 321 and report['before']['texture'] == 128
    assert set(report['applied']) == set(opts) and not report['skipped'], report
    objects = load(result)
    assert objects[0].matrix_world == Matrix.Identity(4)
    measured = stats(objects)
    assert 140 <= measured['triangles'] <= 160 and measured['triangles'] == report['after']['triangles']
    center = Vector((0, 0, 1.25))
    assert all((face.center - center).dot(face.normal) > 0 for face in objects[0].data.polygons)
    assert measured['texture'] == 32 and all(tuple(image.size) == (32, 16) for image in images()), measured
    assert any(m.name.startswith('Forma3D_prop') for m in bpy.data.materials)
    assert math.isclose(measured['size'][1], 2.5, abs_tol=1e-5)
    assert measured['size'][0] > 1.5 * measured['size'][2], measured
    low, high = bounds(objects)
    assert max(abs(low.z), abs(low.x + high.x), abs(low.y + high.y)) < 1e-5
    check_lods(result, collision=True)
    collision = load(root / 'collision.glb')
    assert stats(collision)['triangles'] == 12 and stats(collision)['texture'] == 0
    assert collision[0].matrix_world == Matrix.Identity(4)
    for a, b in zip((low, high), bounds(collision)):
        assert (a - b).length < 1e-5, (a, b)
    original_low, original_high = bounds(load(source))
    turn, _ = run(source, 'turn', yaw=90)
    rot_low, rot_high = bounds(load(turn))
    assert (rot_low - Vector((-original_high.y, original_low.x, original_low.z))).length < 1e-5
    assert (rot_high - Vector((-original_low.y, original_high.x, original_high.z))).length < 1e-5
    for test in (check_flat, check_small, check_transformed, check_scout):
        folder = root / test.__name__
        folder.mkdir()
        test(folder)
    try:
        run(source, 'clean', **opts)
    except FileExistsError:
        pass
    else:
        raise AssertionError('Overwrote previous output')
    morph = root / 'morph.glb'
    fixture(morph, morph=True)
    saved, report = run(morph, 'protected', **opts)
    assert saved.read_bytes() == morph.read_bytes() and report['skipped'] == ['protected']
    external = root / 'external.glb'
    doc = json.dumps({'buffers': [{'uri': '../file.bin'}]}).encode()
    external.write_bytes(struct.pack('<4sIII4s', b'glTF', 2, len(doc) + 20, len(doc), b'JSON') + doc)
    try:
        run(external, 'invalid', **opts)
    except ValueError as error:
        assert 'Embed' in str(error)
    else:
        raise AssertionError('Accepted external reference')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print('VERIFIED static cleanup, size, floor, yaw, packed textures, LODs, collision and protected models')


with TemporaryDirectory(prefix='forma-cleanup-') as folder:
    verify(Path(folder))
