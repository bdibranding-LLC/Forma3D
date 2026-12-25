"""Validate Blender's actual skin node graph, including a pre-mask save."""
from pathlib import Path
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from portrait_skin import refine


def shader(obj):
    return next(node for node in obj.active_material.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[-1])
objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
head = bpy.data.objects['Head sculpt']
legacy = head.copy()
legacy.data = head.data.copy()
legacy.data.materials[0] = head.active_material.copy()
legacy.data.attributes.remove(legacy.data.attributes['_FORMA_SSS'])
normal = shader(head).inputs['Normal'].links[0].from_node
refine(objects + [legacy])
refine(objects)
assert shader(head).inputs['Normal'].links[0].from_node == normal
for name in ('Head sculpt', 'Upper lip', 'Left ear', 'Left lower eyelid'):
    obj = bpy.data.objects[name]
    bsdf = shader(obj)
    assert bsdf.subsurface_method == 'BURLEY'
    amount = bsdf.inputs['Subsurface Weight'].links[0].from_node
    assert amount.type == 'MAP_RANGE' and amount.clamp
    mask = amount.inputs['Value'].links[0].from_node
    assert mask.attribute_name == '_FORMA_SSS'
    assert obj.data.attributes[mask.attribute_name].domain == 'POINT'
    assert sum(n.label == 'Forma | Tissue mask' for n in obj.active_material.node_tree.nodes) == 1
    assert bsdf.inputs['Normal'].is_linked
    red, green, blue = bsdf.inputs['Subsurface Radius'].default_value
    assert red > green > blue > 0
assert not shader(legacy).inputs['Subsurface Weight'].is_linked
assert abs(shader(legacy).inputs['Subsurface Weight'].default_value - .19) < .0001
assert not shader(bpy.data.objects['Left iris']).inputs['Subsurface Weight'].is_linked
print('PORTRAIT DIFFUSION OK')
