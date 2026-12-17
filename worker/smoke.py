"""Run with Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python worker/smoke.py -- [--brandon]."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import math
import struct
import sys

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
from build import build


def fixtures(root):
    # Same triangle in OBJ and binary glTF, expressed in the editor's Y-up space.
    obj = root / 'one.obj'
    obj.write_text('v 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\n')
    glb = root / 'two.glb'
    data = struct.pack('<9f', 1, 0, 0, 0, 1, 0, 0, 0, 1)
    spec = {
        'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0}], 'meshes': [{'primitives': [{'attributes': {'POSITION': 0}}]}],
        'buffers': [{'byteLength': len(data)}],
        'bufferViews': [{'buffer': 0, 'byteLength': len(data)}],
        'accessors': [{'bufferView': 0, 'type': 'VEC3', 'componentType': 5126, 'count': 3,
                       'min': [0, 0, 0], 'max': [1, 1, 1]}],
    }
    chunk = json.dumps(spec).encode()
    chunk += b' ' * (-len(chunk) % 4)
    glb.write_bytes(struct.pack('<4s4I', b'glTF', 2, 28 + len(chunk) + len(data), len(chunk), 0x4e4f534a)
                    + chunk + struct.pack('<I4s', len(data), b'BIN\0') + data)
    return [{'name': p.stem, 'file': str(p), 'position': [1, 2, 3], 'rotation': [0, 90, 0], 'scale': 2}
            for p in (obj, glb)]


def verify(root, brandon=False):
    output = root / ('test-Brandon.blend' if brandon else 'test-import.blend')
    job = dict(source='brandon' if brandon else 'import', parts=fixtures(root), hair=4,
               move=2, shirt='#804020', hairColor='#2080E0', output=str(output))
    path = root / 'job.json'
    path.write_text(json.dumps(job))
    build(path)
    assert output.stat().st_size > 1000
    try:
        build(path)
    except FileExistsError:
        pass
    else:
        raise AssertionError('Existing output was accepted.')
    bpy.ops.wm.open_mainfile(filepath=str(output), load_ui=True, use_scripts=False)
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    expected = [(1, -1, 2), (1, -3, 4), (3, -3, 2)]
    for name in ('one', 'two'):
        root_object = scene.objects['Forma | ' + name]
        mesh, = [child for child in root_object.children_recursive if child.type == 'MESH']
        actual = [mesh.matrix_world @ vert.co for vert in mesh.data.vertices]
        assert all(min((v - Vector(q)).length for v in actual) < 1e-5 for q in expected), actual
    if brandon:
        assert scene['Hair style'] == 4
        assert scene.objects['BodyRig'].animation_data.action.name == 'walk_forward_in_place'
        assert scene.frame_start == 0 and scene.frame_end == 99
        shirt = scene.objects['Brandon | petrol crew neck'].data.materials[0]
        assert math.isclose(shirt.diffuse_color[0], .2158605, abs_tol=1e-5)
        assert scene['Forma hair color'] == job['hairColor']
        hair = scene.objects['Brandon | scalp sweep'].data
        assert math.isclose(hair.materials[0].diffuse_color[1], .2158605, abs_tol=1e-5)
        tints = [tuple(hair.attributes['FiberTint'].data[i].color) for i in range(64)]
        assert all(blue > green > red for red, green, blue, _ in tints)
        assert len(set(tints)) > 1
        assert scene.objects['Brandon | long front'].data.materials[0] != hair.materials[0]
        assert all(not item.hide_render for item in bpy.data.collections['Brandon | swept-back groom'].objects)
        assert all(item.hide_render for item in bpy.data.collections['Hair A | Swept straight'].objects)
        import select_move
        assert select_move.check_catalog() == 46
        catalog = json.loads((HERE.parent / 'public' / 'moves.json').read_text())
        assert catalog == [dict(id=i, name=k, frames=v+1) for i, (k, v) in enumerate(select_move.MOVES.items(), 1)]
    else:
        assert 'Forma hair color' not in scene
        assert not scene.objects.get('Cube')
        assert scene.camera is not None
    print('VERIFIED', job['source'], output.stat().st_size, flush=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)


with TemporaryDirectory(dir=HERE, prefix='test-') as folder:
    verify(Path(folder))
    if '--brandon' in sys.argv:
        verify(Path(folder), True)
