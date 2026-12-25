"""Native fixture driven by FORMA_TEST_BLENDER=1 and scene-frame.test.mjs."""
import json
import math
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from build import build


def verify(folder, checks):
    images = []
    for index, case in enumerate(checks):
        job = case['job']
        job['render'].update(width=160, height=120)
        output = folder / f'frame-{index}.png'
        path = folder / 'job.json'
        path.write_text(json.dumps(dict(job, output=str(output))))
        build(path)
        data = output.read_bytes()
        assert data.startswith(b'\x89PNG\r\n\x1a\n')
        image = bpy.data.images.load(str(output))
        images.append(tuple(image.pixels))
        for actor, pose in case['poses'].items():
            rig, = [obj for obj in bpy.data.collections[actor].objects if obj.type == 'ARMATURE']
            for name, (x, y, z) in pose.items():
                expected = Vector((x, -z, y))
                actual = rig.matrix_world @ rig.pose.bones[name].head
                assert (actual - expected).length < .002, (index, actor, name, actual, expected)
        mesh, = [obj for obj in bpy.data.collections['Rotor'].objects if obj.type == 'MESH']
        angle = job['render'].get('sceneTime', 0) * math.tau / 6
        point = Vector((.8 + .4 * math.cos(angle), .4 * math.sin(angle), 1))
        assert min((mesh.matrix_world @ v.co - point).length for v in mesh.data.vertices) < 1e-5
    assert len(set(images)) == 3
    print('SCENE FRAME OK')


fixtures = Path(sys.argv[-1])
# Blender treats braces in Windows sandbox temp paths as render variables.
base = fixtures.parent if '{' not in str(fixtures) else Path(__file__).parent
with TemporaryDirectory(dir=base, prefix='forma-frame-') as folder:
    verify(Path(folder), json.loads(fixtures.read_text()))
