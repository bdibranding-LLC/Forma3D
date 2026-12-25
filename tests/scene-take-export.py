"""Check the saved Blender file, including two placements of the same GLB."""
import json
import sys
from pathlib import Path

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from build import build

path = Path(sys.argv[-1])
job = json.loads(path.read_text())
build(path)
bpy.ops.wm.open_mainfile(filepath=job['output'])
scene = bpy.context.scene
assert (scene.frame_start, scene.frame_end) == (0, 107), (scene.frame_start, scene.frame_end)
for frame in (0, 15, 40, 70, 92, 107, 20):
    scene.frame_set(frame)
    for item in job['instances']:
        objects = bpy.data.collections[item['name']].objects
        expected = min(1, max(0, frame / 30 - item.get('startSeconds', 0)))
        mesh, = [o for o in objects if o.type == 'MESH']
        weight = mesh.data.shape_keys.key_blocks[1].value
        assert abs(weight - expected) < 1e-4, (item['name'], frame, weight, expected)
        if item['name'] != 'Close-up':
            rig, = [o for o in objects if o.type == 'ARMATURE']
            height = rig.pose.bones['Hips'].head.z
            assert abs(height - expected) < 1e-4, (item['name'], frame, height, expected)

job['instances'] = job['instances'][-1:]
job['instances'][0]['startSeconds'] = 1048574 / 30 - .5
job['output'] = str(path.with_name('overflow.blend'))
path.write_text(json.dumps(job))
try:
    build(path)
except ValueError as error:
    assert 'beyond the Blender timeline' in str(error), error
else:
    raise AssertionError('A take that ends beyond the last frame should not be truncated.')
assert not Path(job['output']).exists()
print('SCENE TAKES OK')
