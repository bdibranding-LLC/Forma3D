"""Brandon's skin material for the Blender session and the glTF atlas bake."""
import bpy
import numpy as np


def feather_tint(mesh, slot, label, mask, tint):
    """Fade discoloration and baked normal artifacts into the adjacent skin tone."""
    tree = mesh.materials[slot].node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    color = mesh.color_attributes.new(name='Forma ' + label + ' tint', type='FLOAT_COLOR', domain='POINT')
    color.data.foreach_set('color', np.column_stack((tint, mask)).astype('f4').ravel())
    attr = tree.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = color.name
    attr.label = label
    attr.location = (bsdf.location.x - 740, bsdf.location.y + 1040)
    for i, (name, target) in enumerate((('Base Color', attr.outputs['Color']),
                                       ('Normal', None))):
        socket = bsdf.inputs[name]
        source = socket.links[0].from_socket
        mix = tree.nodes.new('ShaderNodeMixRGB')
        mix.label = label + ' ' + name
        mix.location = (bsdf.location.x - 490, bsdf.location.y + 1080 - 265*i)
        if target is None:
            geo = tree.nodes.new('ShaderNodeNewGeometry')
            geo.location = (attr.location.x, attr.location.y - 250)
            target = geo.outputs['Normal']
        tree.links.new(attr.outputs['Alpha'], mix.inputs[0])
        tree.links.new(source, mix.inputs[1])
        tree.links.new(target, mix.inputs[2])
        tree.links.new(mix.outputs[0], socket)


def _skin_group(mesh):
    # Keep the pattern continuous across the scan's UV seams. Generated
    # coordinates follow the rest surface, even when the rig is animated.
    g = bpy.data.node_groups.new("Forma | Skin detail", "ShaderNodeTree")
    for name, kind in (("Color", "Color"), ("Roughness", "Float"), ("Normal", "Vector")):
        for direction in ("INPUT", "OUTPUT"):
            g.interface.new_socket(name=name, in_out=direction, socket_type="NodeSocket" + kind)
    blend = g.interface.new_socket(name="Scan detail", in_out="INPUT", socket_type="NodeSocketFloat")
    blend.min_value, blend.max_value = 0., 1.

    def node(kind, name, x, y):
        n = g.nodes.new(kind)
        n.label, n.location = name, (x, y)
        return n

    def connect(src, dest):
        if isinstance(src, bpy.types.NodeSocket):
            g.links.new(src, dest)
        else:
            dest.default_value = src

    def op(operation, name, x, y, *args, vector=False):
        n = node("ShaderNodeVectorMath" if vector else "ShaderNodeMath", name, x, y)
        n.operation = operation
        for src, dest in zip(args, n.inputs):
            connect(src, dest)
        return n.outputs[0]

    inputs = node("NodeGroupInput", "Authored skin", -1450, -300).outputs
    outputs = node("NodeGroupOutput", "Surface", 1100, 300).inputs
    tex = node("ShaderNodeTexCoord", "Undeformed skin", -1450, 550)
    scale = tuple(2 * v for v in mesh.texspace_size)
    pos = op("MULTIPLY", "Metres", -1240, 550, tex.outputs["Generated"], scale, vector=True)

    def noise(name, y, frequency, detail):
        n = node("ShaderNodeTexNoise", name, -1000, y)
        connect(pos, n.inputs["Vector"])
        n.inputs["Scale"].default_value = frequency
        n.inputs["Detail"].default_value = detail
        return n.outputs["Fac"]

    tone = noise("Broad skin tone", 940, 54., 3.)
    fine = noise("Fine skin grain", 530, 540., 1.6)
    cells = node("ShaderNodeTexVoronoi", "Pore centres", -1000, 120)
    connect(pos, cells.inputs["Vector"])
    cells.inputs["Scale"].default_value = 1450.
    falloff = node("ShaderNodeMapRange", "Soft pore edges", -770, 120)
    falloff.interpolation_type = "SMOOTHSTEP"
    connect(cells.outputs["Distance"], falloff.inputs[0])
    for i, value in enumerate((.045, .32, 1., 0.), 1):
        falloff.inputs[i].default_value = value
    pores = falloff.outputs[0]

    # Modulate the original pigment gently around unity. Slightly greater
    # green/blue variation retains warmth in the darker patches.
    tint = op("MULTIPLY_ADD", "Skin tone", -530, 940, tone,
              (.24, .33, .37), (.88, .835, .815), vector=True)
    grain = op("MULTIPLY_ADD", "Fine contrast", -530, 670, fine, .115, -.0575)
    grain = op("MULTIPLY_ADD", "Pore tint", -300, 670, pores, -.09, grain)
    tint = op("ADD", "Surface tint", -70, 940, tint, grain, vector=True)
    color = op("MULTIPLY", "Preserve scan color", 430, 940, inputs["Color"], tint, vector=True)
    connect(color, outputs["Color"])

    rough = op("MULTIPLY_ADD", "Preserve oil variation", -530, 400, inputs["Roughness"], .72, -.024)
    rough = op("MULTIPLY_ADD", "Skin sheen", -300, 400, tone, .20, rough)
    rough = op("MULTIPLY_ADD", "Micro sheen", -70, 400, fine, .17, rough)
    rough = op("MULTIPLY_ADD", "Pore roughness", 160, 400, pores, .065, rough)
    connect(rough, outputs["Roughness"])

    # The crown scan stores normals from an earlier surface. Keep its fine
    # relief, but let the repaired smooth mesh set the lighting direction.
    geom = node("ShaderNodeNewGeometry", "Posed surface", -1000, -390)
    normal = geom.outputs["Normal"]
    delta = op("SUBTRACT", "Scan relief", -530, -390, inputs["Normal"], normal, vector=True)
    mixed = op("MULTIPLY_ADD", "Detail blend", -300, -390, delta, inputs["Scan detail"], normal, vector=True)
    mixed = op("NORMALIZE", "Unit normal", -70, -390, mixed, vector=True)
    height = op("MULTIPLY_ADD", "Inset pores", 160, -90, pores, -.62, fine)
    bump = node("ShaderNodeBump", "Skin microrelief", 430, -100)
    bump.inputs["Strength"].default_value = .72
    bump.inputs["Distance"].default_value = .000032
    connect(height, bump.inputs["Height"])
    connect(mixed, bump.inputs["Normal"])
    connect(bump.outputs["Normal"], outputs["Normal"])
    return g


def apply_skin_detail(scene):
    """Layer the three dedicated head materials, leaving lids and torso alone."""
    mesh = scene.objects["Brandon | unified head and neck"].data
    if mesh.get("forma_skin_detail"):
        return
    group = _skin_group(mesh)
    for slot, detail in ((0, .40), (2, .095), (3, .14)):
        tree = mesh.materials[slot].node_tree
        surface = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        layer = tree.nodes.new("ShaderNodeGroup")
        layer.node_tree = group
        layer.label = "Forma | Skin detail"
        layer.location = (surface.location.x - 260, surface.location.y + 530)
        layer.inputs["Scan detail"].default_value = detail
        for source, name in (("Base Color", "Color"), ("Roughness", "Roughness"), ("Normal", "Normal")):
            dest = surface.inputs[source]
            tree.links.new(dest.links[0].from_socket, layer.inputs[name])
            tree.links.new(layer.outputs[name], dest)
        # A shallow scattering layer for close-up stills. Retain the nape's
        # authored falloff into the neck and body material.
        if slot != 3:
            surface.inputs["Subsurface Weight"].default_value = .075
            surface.inputs["Subsurface Scale"].default_value = .0018
    mesh["forma_skin_detail"] = True
