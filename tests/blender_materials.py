"""Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tests/blender_materials.py"""
import json
import math
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

app = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(app / 'worker'))
sys.dont_write_bytecode = True
from build import build, linear_color


def verify(folder):
    # Duplicate names force lookup by original slot, including shared surfaces.
    raw = (app / 'examples' / 'Scout.glb').read_bytes()
    end = 20 + struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:end])
    doc['materials'][0]['name'] = doc['materials'][1]['name'] = 'Paint'
    data = json.dumps(doc).encode()
    data += b' ' * (-len(data) % 4)
    source = folder / 'paint.glb'
    original = struct.pack('<4sIII4s', b'glTF', 2, len(raw) - end + len(data) + 20, len(data), b'JSON') + data + raw[end:]
    source.write_bytes(original)
    finish = dict(color='#41c425', emissive='#37aade', intensity=3., roughness=.21, metalness=.84)
    edits = dict(color='#000000', roughness=.77, materials={'0': finish, '1': {'roughness': .32}})
    job, output = folder / 'job.json', folder / 'paint.blend'
    job.write_text(json.dumps(dict(source='import', parts=[dict(file=str(source), name='Scout', objectEdits=edits)],
                                   output=str(output))))
    build(job)
    bpy.ops.wm.open_mainfile(filepath=str(output), use_scripts=False)
    assert original == source.read_bytes()
    mats = [obj.active_material for obj in bpy.context.scene.objects if obj.type == 'MESH']
    shaders = [mat.node_tree.nodes['Principled BSDF'] for mat in mats]
    slots = [shader.inputs for shader in shaders]
    painted = [s for s in slots if math.isclose(s['Roughness'].default_value, .21, abs_tol=1e-6)]
    graphite = [s for s in slots if math.isclose(s['Roughness'].default_value, .32, abs_tol=1e-6)]
    assert len(painted) > 1 and len(graphite) > 1 and len(slots) > len(painted) + len(graphite)
    for sockets in painted:
        for field, name in [('Base Color', 'color'), ('Emission Color', 'emissive')]:
            actual = Vector(sockets[field].default_value[:3])
            assert not sockets[field].is_linked
            assert (actual - Vector(linear_color(finish[name], name))).length < 1e-5
        assert math.isclose(sockets['Emission Strength'].default_value, 3., abs_tol=1e-6)
        assert math.isclose(sockets['Metallic'].default_value, .84, abs_tol=1e-6)
    for sockets in graphite:
        assert math.isclose(sockets['Metallic'].default_value, .45, abs_tol=1e-6)
        assert sockets['Base Color'].is_linked
    assert not any(k.startswith('forma_') for mat in bpy.data.materials for k in mat.keys())
    bpy.ops.wm.read_factory_settings(use_empty=True)
    print('VERIFIED shared material slots, duplicate names, tint precedence, emission and untouched source')


with TemporaryDirectory(prefix='forma-material-test-') as tmp:
    verify(Path(tmp))
