"""Optical detail on Forma's working copy. The source mesh and pigments stay intact."""
import bpy


def _node(tree, kind, label, x, y):
    node = tree.nodes.new(kind)
    node.label, node.location = label, (x, y)
    return node


def refine_scalp(objects):
    """Balance anisotropic highlights and body color on studio and catalog curves."""
    materials = {o.data.materials[0] for o in objects if o.type == 'CURVES'}
    for mat in materials:
        tree = mat.node_tree
        nodes, link = tree.nodes, tree.links.new
        hair = nodes['Principled Hair BSDF']
        tint = nodes['Attribute'].outputs['Color']
        # The long material has a root ramp. The short material and its
        # diffuse lobe take FiberTint directly in the original studio file.
        if 'Color Ramp' in nodes:
            ramp = nodes['Color Ramp']
            pigment = nodes['Mix (Legacy)']
        else:
            info = _node(tree, 'ShaderNodeHairInfo', 'Strand distance', -1180, -350)
            ramp = _node(tree, 'ShaderNodeValToRGB', 'Root to tip', -960, -350)
            pigment = _node(tree, 'ShaderNodeMixRGB', 'Darker roots', -580, -140)
            pigment.blend_type = 'MULTIPLY'
            pigment.inputs[0].default_value = 1.
            link(info.outputs['Intercept'], ramp.inputs[0])
            link(tint, pigment.inputs[1])
            link(ramp.outputs[0], pigment.inputs[2])
            link(pigment.outputs[0], hair.inputs['Color'])
            link(pigment.outputs[0], nodes['Diffuse BSDF'].inputs['Color'])
            ramp.color_ramp.elements.new(.25)
        # Keep the dye hue, including neutral and very light custom colors.
        for stop, (t, gain) in zip(ramp.color_ramp.elements, ((0., .52), (.25, .85), (.84, 1.))):
            stop.position, stop.color = t, (gain, gain, gain, 1.)
        # Feed the same pigment to the fallback surface used in material preview.
        link(pigment.outputs[0], nodes['Principled BSDF'].inputs['Base Color'])
        hair.inputs['Roughness'].default_value = .42
        hair.inputs['Radial Roughness'].default_value = .48
        hair.inputs['Random Roughness'].default_value = .22
        nodes['Mix Shader'].inputs[0].default_value = .46


def _silver_group(mesh, dye=None):
    tree = bpy.data.node_groups.new('Forma | Silver fibers', 'ShaderNodeTree')
    tree.interface.new_socket(name='Pigment', in_out='INPUT', socket_type='NodeSocketColor')
    tree.interface.new_socket(name='Color', in_out='OUTPUT', socket_type='NodeSocketColor')
    link = tree.links.new
    source = _node(tree, 'NodeGroupInput', 'Scanned pigment', -1050, 300).outputs[0]
    out = _node(tree, 'NodeGroupOutput', 'Soft silver', 730, 270)
    # Compress highlights without flattening chestnut strands or changing
    # the hue. Gain = 1 / (1 + 1.25 * max(0, luminance - .14)).
    luma = _node(tree, 'ShaderNodeRGBToBW', 'Luminance', -800, 180)
    link(source, luma.inputs[0])
    knee = _node(tree, 'ShaderNodeMath', 'Silver roll-off', -570, 180)
    knee.operation = 'MULTIPLY_ADD'
    link(luma.outputs[0], knee.inputs[0])
    knee.inputs[1].default_value, knee.inputs[2].default_value = 1.25, .825
    divisor = _node(tree, 'ShaderNodeMath', 'Protect darker roots', -350, 180)
    divisor.operation = 'MAXIMUM'
    divisor.inputs[1].default_value = 1.
    link(knee.outputs[0], divisor.inputs[0])
    soft = _node(tree, 'ShaderNodeVectorMath', 'Keep silver hue', -100, 300)
    soft.operation = 'DIVIDE'
    link(source, soft.inputs[0])
    link(divisor.outputs[0], soft.inputs[1])
    # Generated coordinates stay attached when the jaw and lips move.
    # The donor beard's neutral frame is 231.46 mm per local unit.
    coords = _node(tree, 'ShaderNodeTexCoord', 'Rest position', -1050, -180)
    flow = _node(tree, 'ShaderNodeVectorMath', 'Downward growth', -800, -180)
    flow.operation = 'MULTIPLY'
    link(coords.outputs['Generated'], flow.inputs[0])
    flow.inputs[1].default_value = tuple(
        2 * size * .23146 * freq for size, freq in zip(mesh.texspace_size, (1610, 1180, 220)))
    fibers = _node(tree, 'ShaderNodeTexNoise', 'Fine clumps', -560, -180)
    link(flow.outputs[0], fibers.inputs['Vector'])
    fibers.inputs['Scale'].default_value = 1.
    fibers.inputs['Detail'].default_value = 1.2
    fibers.inputs['Distortion'].default_value = .18
    gain = _node(tree, 'ShaderNodeMapRange', 'Fiber contrast', -310, -180)
    link(fibers.outputs['Fac'], gain.inputs[0])
    for i, value in enumerate((.22, .78, .60, 1.34), start=1):
        gain.inputs[i].default_value = value
    texture = _node(tree, 'ShaderNodeVectorMath', 'Preserve scan detail', 380, 270)
    texture.operation = 'MULTIPLY'
    pigment = soft.outputs[0]
    if dye is not None:
        # Change only the hair input of the donor's skin feather. Use the
        # same variation curve as the strand pigments after silver roll-off.
        lum = _node(tree, 'ShaderNodeRGBToBW', 'Hair luminance', -100, 640)
        link(pigment, lum.inputs[0])
        value = lum.outputs[0]
        for i, (operation, amount) in enumerate((('DIVIDE', .13), ('POWER', .4),
                                                 ('MAXIMUM', .4), ('MINIMUM', 1.7))):
            op = _node(tree, 'ShaderNodeMath', 'Hair variation', 100 + i*180, 640)
            op.operation = operation
            link(value, op.inputs[0])
            op.inputs[1].default_value = amount
            value = op.outputs[0]
        tint = _node(tree, 'ShaderNodeVectorMath', 'Facial hair dye', 840, 640)
        tint.operation = 'SCALE'
        tint.inputs[0].default_value = dye
        link(value, tint.inputs['Scale'])
        pigment = tint.outputs[0]
        texture.location.x, out.location.x = 1060, 1280
    link(pigment, texture.inputs[0])
    link(gain.outputs[0], texture.inputs[1])
    link(texture.outputs[0], out.inputs[0])
    return tree


def refine_beard(scene, dye=None):
    """Layer detail before the matched perimeter skin and transparency masks."""
    from beard_fit import _BEARD, _INNER
    # Clean shaven has no fibers. Shorter cuts keep the hidden donor only
    # for expression drivers, so refine their visible ribbons alone.
    coat = scene.objects.get(_INNER)
    if coat is None or coat.hide_render:
        return
    coat.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .69
    donor = scene.objects[_BEARD]
    if donor.hide_render:
        return
    mesh = donor.data
    tree = mesh.materials[0].node_tree
    # The opposite input is matched cheek skin and must not be dyed.
    node = tree.nodes['Beard blend | feather beard skin color']
    target = node.inputs[1]
    layer = _node(tree, 'ShaderNodeGroup', 'Forma | Silver fibers',
                  node.location.x - 270, node.location.y + 310)
    layer.node_tree = _silver_group(mesh, dye)
    tree.links.new(target.links[0].from_socket, layer.inputs[0])
    tree.links.new(layer.outputs[0], target)
