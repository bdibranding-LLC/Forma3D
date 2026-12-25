"""Standalone Blender smoke test for the physical look and compositor."""
import bpy
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from cycles_look import apply_look

scene = bpy.context.scene
scene.frame_start, scene.frame_end = 0, 36
scene.render.engine = 'CYCLES'
scene.cycles.samples = 1
scene.cycles.use_denoising = False
scene.render.resolution_x, scene.render.resolution_y = 320, 180
scene.render.resolution_percentage = 100
bpy.data.objects['Cube'].active_material.name = 'Window glass'
bpy.ops.mesh.primitive_plane_add(size=.15)
leaf = bpy.context.object
leaf.data.materials.append(bpy.data.materials.new('Fern leaves'))
a = dict(enabled=True, sky=True, animate=True, hour=9, endHour=18, seconds=1, clouds=.3,
         amount=.8, weather='rain', response=True, fog=.009, breeze=5,
         lights=[dict(position=[2, 3, -4], end=[1, 2, 3], color='#f4c519', power=5, endPower=1, moving=True)],
         cinema=dict(enabled=True, distortion=.2, grade='silver', grain=.2, vignette=.6, ev=.3))
apply_look(scene, dict(atmosphere=a, fps=24))
scene.frame_set(12)
sway = leaf.data.shape_keys.key_blocks['Sway']
assert abs(sway.value - .949) < .015
assert sum(abs(v.co.x - b.co.x) > .001 for v, b in zip(sway.data, leaf.data.vertices)) == 2
scene.frame_set(72)
assert abs(sway.value - .938) < .015
scene.frame_set(12)
assert abs(scene.objects['Practical'].location.z - 2.5) < .01
assert scene.objects['Forma mist'] and scene.objects['Rain streaks']
assert scene.compositing_node_group and scene.view_settings.exposure > .2
assert len(bpy.data.materials['Window glass'].node_tree.nodes)>7
if '--' in sys.argv:
    scene.render.filepath = sys.argv[-1]
    bpy.ops.render.render(write_still=True)
print('Cinema lights, rain, glass and lens verified')
