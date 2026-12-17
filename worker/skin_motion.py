"""Keep the v48 skin touch-ups in their authored frame during motion."""
import bpy
from mathutils import Vector
import numpy as np
from head_surface import HEAD, _read
from clean_face import _ROT, _OFFSET
from necklace_motion import _marker


def correct(scene):
    head = scene.objects[HEAD]
    mesh = head.data
    attr = 'Forma | Undeformed skin position'
    if attr in mesh.attributes:
        return
    # The template's brow, ear and cheek masks are defined in bind-space
    # metres. World coordinates would slide across the skin on every turn.
    original = mesh.attributes.new(attr,'FLOAT_VECTOR','POINT')
    p = _read(mesh.vertices,'co') @ _ROT + .001*_OFFSET
    original.data.foreach_set('vector',np.ascontiguousarray(p,dtype='f4').ravel())
    marker = _marker(scene, scene.objects['BodyRig'], 'DEF-spine.006', (0,0,0), 'Skin orientation')
    # Head tangents are custom attributes. Unlike geometry normals, they do
    # not inherit the animated orientation from the Armature modifier.
    seen = set()

    def apply(tree):
        if tree in seen:
            return
        seen.add(tree)
        position = None
        for node in list(tree.nodes):
            if node.type == 'GROUP' and node.node_tree:
                apply(node.node_tree)
            if node.type == 'NEW_GEOMETRY':
                links = list(node.outputs['Position'].links)
                if not links:
                    continue
                if position is None:
                    position = tree.nodes.new('ShaderNodeAttribute')
                    position.attribute_name = attr
                    position.label = 'Forma | Rest coordinates'
                    position.location = node.location + Vector((0.,-300.))
                for link in links:
                    tree.links.new(position.outputs['Vector'], link.to_socket)
            if node.type == 'ATTRIBUTE' and node.attribute_name.startswith(('BrandonHeadTangent','BrandonHeadBitangent','BrandonHeadNormal','EarRimSmoothNormal')):
                links = list(node.outputs['Vector'].links)
                if not links:
                    continue
                turn = tree.nodes.new('ShaderNodeVectorRotate')
                turn.rotation_type = 'EULER_XYZ'
                turn.label = 'Forma | Follow skull'
                turn.location = node.location + Vector((220.,0.))
                for j, axis in enumerate('XYZ'):
                    drv = turn.inputs['Rotation'].driver_add('default_value',j).driver
                    drv.type = 'AVERAGE'
                    prop = drv.variables.new()
                    prop.type = 'TRANSFORMS'
                    prop.targets[0].id = marker
                    prop.targets[0].transform_space='WORLD_SPACE'
                    prop.targets[0].rotation_mode='XYZ'
                    prop.targets[0].transform_type='ROT_'+axis
                for link in links:
                    tree.links.new(turn.outputs['Vector'], link.to_socket)
                tree.links.new(node.outputs['Vector'],turn.inputs['Vector'])
    for index in (0,2,3):
        apply(mesh.materials[index].node_tree)
    bpy.context.view_layer.update()
