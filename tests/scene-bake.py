"""Verify the packaged importer and saved Blender scene with a moving rig."""
import json
import math
from pathlib import Path
import runpy
import sys

import bpy
from mathutils import Vector

bundle = Path(sys.argv[-1])
doc = json.loads((bundle / 'Scene.forma.json').read_text())
package = runpy.run_path(str(bundle / 'ImportBlender.py'), run_name='__main__')
scene = bpy.context.scene
assert scene.frame_end == 47 and scene.render.fps == 24
path = str(bundle / 'test.blend')
bpy.ops.wm.save_as_mainfile(filepath=path)
bpy.ops.wm.open_mainfile(filepath=path)
scene = bpy.context.scene
assert [m.frame for m in scene.timeline_markers] == [0, 24]
actor = scene.objects['Actor']
gift = scene.objects['Gift']
armature = next(o for o in scene.objects if o.type == 'ARMATURE')
for f in (0, 12, 24, 30, 45):
    scene.frame_set(f)
    x, y, z = doc['instances'][1]['components'][0]['worldKeys'][f][:3]
    hand = armature.matrix_world @ armature.pose.bones['RightHand'].head
    assert abs(actor.location.x - f / 24) < 1.e-5
    assert (gift.location - Vector((x, -z, y))).length < 1.e-5
    if f in (12, 24, 30):
        assert (gift.location - hand).length < .002
    camera = doc['baked']['cameras'][f]
    assert abs(scene.camera.location.x - camera[0]) < 1.e-5
    assert abs(scene.camera.data.lens - 10.125 / math.tan(math.radians(camera[7]) / 2)) < 1.e-4
# Reusing a view across cuts must not smear between shots at subframes.
separate = bpy.data.scenes.new('Repeated shot')
doc['cameraCuts'][1]['cameraId'] = doc['cameraCuts'][0]['cameraId']
package['install_cameras'](separate, doc)
before, after = (m.camera for m in separate.timeline_markers)
assert before != after and before.data != after.data
separate.frame_set(23, subframe=.5)
assert abs(before.location.x - doc['baked']['cameras'][23][0]) < 1.e-5
assert abs(after.location.x - doc['baked']['cameras'][24][0]) < 1.e-5
print('BAKED SCENE OK')
