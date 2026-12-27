"""Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tests/blender_modifiers.py"""
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
sys.dont_write_bytecode = True
from build import build
from object_edits import modifier_copies


def verify(folder):
    # The same cases as tests/modifiers.test.mjs, so both sides stay in step.
    lo, hi = [0, 0, -1], [2, 1, 1]
    copies = modifier_copies([dict(type='pattern', axis='x', count=3, gap=.5)], lo, hi)
    assert [offset[0] for _, offset in copies] == [0, 2.5, 5], copies
    copies = modifier_copies([dict(type='mirror', axis='x', at='min', keep=True)], lo, hi)
    assert copies[1] == ([-1, 1, 1], [0, 0, 0]), copies
    copies = modifier_copies([dict(type='pattern', axis='x', count=2, gap=1), dict(type='stretch', size=[2, 1, 1]),
                              dict(type='align', x='center', y='max'), dict(type='pattern', axis='z', count=4, gap=0, off=True)],
                             lo, hi)
    assert [offset for _, offset in copies] == [[-5, -1, 0], [1, -1, 0]], copies

    obj = folder / 'prop.obj'
    obj.write_text('v 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\n')
    stack = [dict(type='pattern', axis='x', count=3, gap=.5), dict(type='mirror', axis='z', at='min', keep=True)]
    part = dict(name='row', file=str(obj), position=[1, 2, 3], rotation=[0, 0, 0], scale=2,
                objectEdits=dict(modifiers=stack, size=[1, 3, 1]))
    path, output = folder / 'job.json', folder / 'row.blend'
    path.write_text(json.dumps(dict(source='import', parts=[part], output=str(output))))
    build(path)
    bpy.ops.wm.open_mainfile(filepath=str(output), use_scripts=False)
    root = bpy.context.scene.objects['Forma | row']
    meshes = [child for child in root.children_recursive if child.type == 'MESH']
    assert len(meshes) == 6, meshes
    assert len({mesh.data for mesh in meshes}) == 1, 'copies should share one mesh'
    actual = [mesh.matrix_world @ vert.co for mesh in meshes for vert in mesh.data.vertices]
    for n in range(3):
        for flip in (1, -1):
            for point in [(1, 0, 0), (0, 1, 0), (0, 0, 1)]:
                # Editor space: copy, then the older overall stretch, then the placement.
                x, y, z = point[0] + n * 1.5, point[1] * 3, point[2] * flip
                x, y, z = 1 + 2 * x, 2 + 2 * y, 3 + 2 * z
                assert min((v - Vector((x, -z, y))).length for v in actual) < 1e-5, (n, flip, point)
    # A GLB arrives as a hierarchy. Each copy needs its own parent chain.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.object.empty_add(location=(0, 0, 1))
    holder = bpy.context.object
    bpy.ops.mesh.primitive_cube_add()
    bpy.context.object.parent = holder
    glb = folder / 'crate.glb'
    bpy.ops.export_scene.gltf(filepath=str(glb), export_format='GLB')
    part = dict(name='crates', file=str(glb), position=[0, 0, 0], rotation=[0, 0, 0], scale=1,
                objectEdits=dict(modifiers=[dict(type='pattern', axis='x', count=2, gap=1),
                                            dict(type='mirror', axis='y', at='min', keep=True)]))
    output = folder / 'crates.blend'
    path.write_text(json.dumps(dict(source='import', parts=[part], output=str(output))))
    build(path)
    bpy.ops.wm.open_mainfile(filepath=str(output), use_scripts=False)
    root = bpy.context.scene.objects['Forma | crates']
    meshes = [child for child in root.children_recursive if child.type == 'MESH']
    assert len(meshes) == 4, meshes
    points = [mesh.matrix_world @ Vector(corner) for mesh in meshes for corner in mesh.bound_box]
    low, high = Vector(map(min, zip(*points))), Vector(map(max, zip(*points)))
    # The crate spans x -1..1 and height 0..2. Two across with a 1 m gap, mirrored below the floor.
    assert (low - Vector((-1, -1, -2))).length < 1e-5 and (high - Vector((4, 1, 2))).length < 1e-5, (low, high)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print('VERIFIED modifier copies: pattern, mirror, stretch and align match the editor')


with TemporaryDirectory(dir=Path(__file__).parent, prefix='forma-modifier-test-') as folder:
    verify(Path(folder))
