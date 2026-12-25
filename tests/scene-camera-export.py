"""Compare actual Blender projections to landmarks measured by a Three camera."""
import json
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from build import build

path = Path(sys.argv[-1])
job = json.loads(path.read_text())
build(path)
bpy.ops.wm.open_mainfile(filepath=job['output'])
main = bpy.context.scene
assert main.camera.name == 'Forma inspection', main.camera.name
assert (main.render.resolution_x, main.render.resolution_y) == (1080, 1080)
mesh, = [o for o in main.objects if o.type == 'MESH']
for view, expected in zip(job['cameraViews'], job['expected']):
    shot = bpy.data.scenes[view['name']]
    camera = shot.camera
    assert shot.objects[mesh.name] == mesh
    assert camera == main.objects[view['name']]
    assert camera['Forma camera id'] == view['id']
    assert (shot.render.resolution_x, shot.render.resolution_y) == (view['width'], view['height'])
    for (x, y, z), (u, v) in zip(job['points'], expected):
        p = world_to_camera_view(shot, camera, Vector((x, -z, y)))
        assert p.z > 0 and max(abs(p.x - u), abs(p.y - v)) < 1e-5, (shot.name, p, u, v)
print('SCENE CAMERAS OK')
