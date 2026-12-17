"""Local material overrides on the editable v48 scene. Match src/skinTone.js."""
import re
import numpy as np
from clean_face import _OFFSET, _ROT
from head_surface import HEAD, _ramp, _read


def _linear(hex_color):
    srgb = np.array(list(bytes.fromhex(hex_color[1:])), dtype=np.float64) / 255.
    return np.where(srgb <= .04045, srgb / 12.92, ((srgb + .055) / 1.055)**2.4)


def _face_multiplier(mesh, gain):
    # Sample the neutral rest points before any sliders move the lips.
    x, depth, height = (_read(mesh.vertices, 'co').astype('f8') * 1000. @ _ROT + _OFFSET).T
    h = height - (1585.5 - 3. * _ramp(abs(x), 11., 25.))
    mask = _ramp(abs(x), 27., 17.) * _ramp(abs(h), 11., 4.) * _ramp(-depth, 88., 102.)
    rgb = gain + (gain**.72 - gain) * mask[:, None]
    layer = mesh.color_attributes.new(name='Forma skin multiplier', type='FLOAT_COLOR', domain='POINT')
    layer.data.foreach_set('color', np.column_stack((rgb, np.ones(len(rgb)))).astype('f4').ravel())
    return layer.name


def _multiply(tree, dest, gain, attribute=None):
    bsdf = dest.node
    multiply = tree.nodes.new('ShaderNodeVectorMath')
    multiply.operation = 'MULTIPLY'
    multiply.label = 'Forma | Skin tone'
    multiply.location = (bsdf.location.x - 240, bsdf.location.y + 195)
    if dest.is_linked:
        tree.links.new(dest.links[0].from_socket, multiply.inputs[0])
    else:
        multiply.inputs[0].default_value = dest.default_value[:3]
    if attribute:
        attr = tree.nodes.new('ShaderNodeAttribute')
        attr.attribute_name = attribute
        attr.label = 'Skin tone with lip falloff'
        attr.location = (multiply.location.x - 220, multiply.location.y)
        tree.links.new(attr.outputs['Color'], multiply.inputs[1])
    else:
        multiply.inputs[1].default_value = gain
    tree.links.new(multiply.outputs[0], dest)


def apply_skin_tone(scene, color):
    if color is None or scene.get('Forma skin tone'):
        return
    if not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
        raise ValueError('Expected a skin tone in #rrggbb format.')
    gain = _linear(color) / _linear('#e7c8b7')
    face = scene.objects[HEAD].data
    attribute = _face_multiplier(face, gain)
    seen = set()
    for mesh in (face, *(scene.objects[name].data for name in ('Human', 'Torso_Skin', 'Eyelids'))):
        for mat in mesh.materials:
            if mat is None or mat in seen:
                continue
            tree = mat.node_tree
            # The face is a mix of the scan and the reconstructed crown.
            # Color both shaders, including the nested jaw/crown node group.
            # Do not recolor bump, roughness or the procedural detail groups.
            mask = attribute if mesh == face else None
            for node in list(tree.nodes):
                if node.type == 'BSDF_PRINCIPLED':
                    _multiply(tree, node.inputs['Base Color'], gain, mask)
                elif node.type == 'GROUP' and any(o.type == 'SHADER' and o.is_linked for o in node.outputs):
                    if node.node_tree.users > 1:
                        node.node_tree = node.node_tree.copy()
                    for nested in list(node.node_tree.nodes):
                        if nested.type == 'BSDF_PRINCIPLED':
                            _multiply(node.node_tree, nested.inputs['Base Color'], gain, mask)
            seen.add(mat)
    # Tint the exposed skin around the beard's perimeter, leaving its
    # independent fiber pigment and facial hair dye on the first input.
    from beard_fit import _BEARD
    beard = scene.objects.get(_BEARD)
    if beard is not None and not beard.hide_render:
        tree = beard.data.materials[0].node_tree
        blend = tree.nodes.get('Beard blend | feather beard skin color')
        if blend:
            _multiply(tree, blend.inputs[2], gain)
    scene['Forma skin tone'] = color.lower()
