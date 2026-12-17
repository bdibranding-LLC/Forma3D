"""Editable colour for the two v48 iris maps, matching src/irisColor.js."""
import re

import bpy

_NAME = 'Forma | Iris tint'
_UV = 'Forma | Iris UV'
_LUMA = (.2126, .7152, .0722)


def _linear(hex_color):
    if not isinstance(hex_color, str) or not re.fullmatch('#[0-9a-fA-F]{6}', hex_color):
        raise ValueError('Choose a valid eye color.')
    rgb = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    rgb = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055)**2.4 for c in rgb]
    luminance = sum(a*b for a, b in zip(rgb, _LUMA))
    scale = .28 / max(.28, luminance)
    return (*[c * scale for c in rgb], 1.)


def _iris_group():
    tree = bpy.data.node_groups.new(_NAME, 'ShaderNodeTree')
    for name, socket in [('Texture', 'Color'), ('UV', 'Vector'), ('Iris', 'Color')]:
        tree.interface.new_socket(name=name, in_out='INPUT', socket_type='NodeSocket'+socket)
    tree.interface.new_socket(name='Color', in_out='OUTPUT', socket_type='NodeSocketColor')

    def add(kind, label, x, y, operation=None):
        n = tree.nodes.new(kind)
        n.label = label
        n.location = (x, y)
        if operation:
            n.operation = operation
        return n

    link = tree.links.new
    inputs = add('NodeGroupInput', 'Source', -1150, 0).outputs
    output = add('NodeGroupOutput', 'Tinted eye', 430, 0)
    radial = add('ShaderNodeVectorMath', 'Radius', -930, 420, 'DISTANCE')
    link(inputs['UV'], radial.inputs[0])
    radial.inputs[1].default_value = (.5, .5, 0.)
    luma = add('ShaderNodeVectorMath', 'Iris fibres', -930, -300, 'DOT_PRODUCT')
    link(inputs['Texture'], luma.inputs[0])
    luma.inputs[1].default_value = _LUMA

    def ramp(source, label, y, start, end, a, b):
        n = add('ShaderNodeMapRange', label, -690, y)
        n.interpolation_type = 'SMOOTHSTEP'
        link(source.outputs['Value'], n.inputs[0])
        for i, value in enumerate([start, end, a, b], 1):
            n.inputs[i].default_value = value
        return n.outputs[0]

    inner = ramp(radial, 'Protect pupil', 680, .061, .076, 0., 1.)
    outer = ramp(radial, 'Protect rim and sclera', 350, .217, .239, 1., 0.)
    highlights = ramp(luma, 'Protect highlights', 20, .32, .60, .92, 0.)
    ring = add('ShaderNodeMath', 'Iris only', -450, 460, 'MULTIPLY')
    link(inner, ring.inputs[0])
    link(outer, ring.inputs[1])
    amount = add('ShaderNodeMath', 'Colour mask', -220, 240, 'MULTIPLY')
    link(ring.outputs[0], amount.inputs[0])
    link(highlights, amount.inputs[1])
    normalized = add('ShaderNodeMath', 'Texture contrast', -450, -330, 'DIVIDE')
    link(luma.outputs['Value'], normalized.inputs[0])
    normalized.inputs[1].default_value = .115
    dyed = add('ShaderNodeVectorMath', 'Keep radial texture', -220, -210, 'SCALE')
    link(inputs['Iris'], dyed.inputs[0])
    link(normalized.outputs[0], dyed.inputs['Scale'])
    mix = add('ShaderNodeMixRGB', 'Iris colour', 80, 60)
    link(amount.outputs[0], mix.inputs[0])
    link(inputs['Texture'], mix.inputs[1])
    link(dyed.outputs[0], mix.inputs[2])
    link(mix.outputs[0], output.inputs[0])
    return tree


def apply_iris_color(scene, hex_color):
    """Only replace the base colour link on the working rig, never a packed map."""
    tint = _linear(hex_color) if hex_color is not None else None
    group = None
    for eye in ('Eye_L', 'Eye_R'):
        tree = scene.objects[eye].data.materials[0].node_tree
        nodes = tree.nodes
        node = nodes.get(_NAME)
        if node is None and tint is None:
            continue
        texture = nodes['Image Texture']
        surface = nodes['Principled BSDF']
        if tint is None:
            tree.links.new(texture.outputs['Color'], surface.inputs['Base Color'])
            nodes.remove(node)
            nodes.remove(nodes[_UV])
            continue
        if node is None:
            if group is None:
                group = _iris_group()
            node = nodes.new('ShaderNodeGroup')
            node.name = node.label = _NAME
            node.node_tree = group
            node.location = (surface.location.x-260, surface.location.y)
            texture.location.x = min(texture.location.x, node.location.x-340)
            uv = nodes.new('ShaderNodeTexCoord')
            uv.name = _UV
            uv.location = (texture.location.x, texture.location.y-440)
            tree.links.new(uv.outputs['UV'], node.inputs['UV'])
            tree.links.new(texture.outputs['Color'], node.inputs['Texture'])
            tree.links.new(node.outputs[0], surface.inputs['Base Color'])
        node.inputs['Iris'].default_value = tint
