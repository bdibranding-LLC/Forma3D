"""Exercise the imported glTF node graph and existing Alembic conversion."""
import sys
from pathlib import Path
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from portrait_skin import refine
from portrait_groom import _strands

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[-1], merge_vertices=False)
objects = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
unmarked = bpy.data.objects['Left iris'].copy()
unmarked.data = unmarked.data.copy()
unmarked.data.materials[0] = unmarked.active_material.copy()
del unmarked.active_material['formaOptics']
refine(objects + [unmarked])
refine(objects)


def inputs(name):
    tree = bpy.data.objects[name].active_material.node_tree
    return next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs


face = inputs('Head sculpt')
for side in ('Left ', 'Right '):
    for part in ('iris', 'pupil'):
        cornea = inputs(side + part)
        assert abs(cornea['Coat IOR'].default_value - 1.376) < .001
        assert cornea['Coat Weight'].default_value == 1.
        assert cornea['Coat Roughness'].default_value < .08
        assert cornea['Specular IOR Level'].default_value < .1
    assert inputs(side + 'iris')['Base Color'].is_linked
    tear = inputs(side + 'eye')['Coat Roughness'].links[0].from_node
    assert tear.name == 'Forma | Tear roughness'
    tree = tear.id_data
    assert sum(n.label == 'Forma | Tear film' for n in tree.nodes) == 1
    assert tree.nodes['Forma | Eye opening'].inputs[0].links[0].from_socket.name == 'UV'
    assert tree.nodes['Forma | Lower lid'].inputs[1].links[0].from_socket.name == 'Y'
    assert tree.nodes['Forma | Tear lake'].inputs['Value'].links[0].from_socket.name == 'X'
old = next(n for n in unmarked.active_material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
assert old.inputs['Coat Weight'].default_value == 0.
assert face['Subsurface Weight'].is_linked
assert face['Coat Weight'].default_value > .2
assert face['Coat Normal'].links[0].from_node == face['Normal'].links[0].from_node
for obj in ('Hair', 'Left brow', 'Right beard'):
    shader = inputs(obj)
    assert shader['Tangent'].links[0].from_node.type == 'TANGENT'
    assert shader['Anisotropic'].default_value > .5
hair = bpy.data.objects['Hair']
assert hair.data.attributes['_FORMA_FLEX'].domain == 'POINT'
sizes, positions, radii, locks = _strands(hair)
assert locks > 10000 and len(sizes) > locks and len(positions) == len(radii)
print('FILM SURFACES OK')
