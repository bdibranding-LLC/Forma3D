"""Render the local Portrait generator's marked, vertex-tinted skin in Blender."""
import re


def _relief(tree, shader, lip, mask=None):
    def node(kind, title, x):
        item = tree.nodes.new(kind)
        item.name = item.label = 'Forma | ' + title
        item.location = (shader.location.x + x, shader.location.y - 550)
        return item

    # Rest positions are in metres and stay attached through the armature.
    # Generated coordinates would resize pores on every separate face patch.
    link = tree.links.new
    position = node('ShaderNodeAttribute', 'Rest position', -1010)
    position.attribute_name = 'rest_position'
    if lip:
        stretch = node('ShaderNodeVectorMath', 'Lip grain', -800)
        stretch.operation = 'MULTIPLY'
        stretch.inputs[1].default_value = (3.8, 1., 1.)
        link(position.outputs['Vector'], stretch.inputs[0])
        ridges = node('ShaderNodeTexNoise', 'Lip creases', -550)
        ridges.inputs['Scale'].default_value = 550.
        ridges.inputs['Detail'].default_value = 2.
        link(stretch.outputs[0], ridges.inputs['Vector'])
        height = ridges.outputs['Fac']
    else:
        cells = node('ShaderNodeTexVoronoi', 'Skin pores', -800)
        cells.inputs['Scale'].default_value = 1900.
        link(position.outputs['Vector'], cells.inputs['Vector'])
        profile = node('ShaderNodeMapRange', 'Pore profile', -550)
        profile.interpolation_type = 'SMOOTHERSTEP'
        profile.inputs['From Min'].default_value = .035
        profile.inputs['From Max'].default_value = .28
        link(cells.outputs['Distance'], profile.inputs['Value'])
        height = profile.outputs['Result']
        # A second, larger scale breaks up the broad waxy highlight. Leave
        # the glTF color chain intact and vary only untextured roughness.
        roughness = shader.inputs['Roughness']
        if not roughness.is_linked:
            patches = node('ShaderNodeTexNoise', 'Skin variation', -800)
            patches.location.y -= 620
            patches.inputs['Scale'].default_value = 570.
            patches.inputs['Detail'].default_value = 3.
            link(position.outputs['Vector'], patches.inputs['Vector'])
            shine = node('ShaderNodeMapRange', 'Skin roughness', -440)
            shine.location.y -= 620
            shine.inputs['From Min'].default_value = .23
            shine.inputs['From Max'].default_value = .77
            shine.inputs['To Min'].default_value = roughness.default_value - .085
            shine.inputs['To Max'].default_value = roughness.default_value + .085
            link(patches.outputs['Fac'], shine.inputs['Value'])
            link(shine.outputs['Result'], roughness)
    bump = node('ShaderNodeBump', 'Portrait relief', -260)
    bump.inputs['Distance'].default_value = .000065 if lip else .000044
    bump.inputs['Strength'].default_value = .36 if lip else .32
    if mask is not None:
        bump.inputs['Distance'].default_value = .000013
        link(mask, bump.inputs['Strength'])
    link(height, bump.inputs['Height'])
    link(bump.outputs[0], shader.inputs['Normal'])


def _diffusion(obj, tree, shader, fallback, lip=False):
    # The face is split into patches for animation. Use a surface profile
    # that also works on the open lip and eyelid sheets. Distances in metres.
    shader.subsurface_method = 'BURLEY'
    weight = shader.inputs['Subsurface Weight']
    scale = shader.inputs['Subsurface Scale']
    radius = shader.inputs['Subsurface Radius']
    mask = obj.data.attributes.get('_FORMA_SSS')
    if not mask or mask.domain != 'POINT' or mask.data_type != 'FLOAT':
        # Previous Portraits have no per-vertex mask.
        weight.default_value = fallback
        scale.default_value = .0009 if lip else .0012
        radius.default_value = (1., .45, .25)
        return
    if weight.is_linked:
        return
    # The mask stays attached to the rest surface even when the head rotates
    # or smiles. Pigment and pore normals remain in the original PBR graph.
    attribute = tree.nodes.new('ShaderNodeAttribute')
    attribute.name = attribute.label = 'Forma | Tissue mask'
    attribute.attribute_name = mask.name
    attribute.location = (shader.location.x - 560, shader.location.y + 290)
    amount = tree.nodes.new('ShaderNodeMapRange')
    amount.name = amount.label = 'Forma | Skin diffusion'
    amount.location = (shader.location.x - 275, shader.location.y + 290)
    amount.clamp = True
    amount.inputs['To Min'].default_value = .04
    amount.inputs['To Max'].default_value = .88
    tree.links.new(attribute.outputs['Fac'], amount.inputs['Value'])
    tree.links.new(amount.outputs['Result'], weight)
    radius.default_value = (1., .38, .21)
    scale.default_value = .00125 if lip else .00215


def _film_surface(obj, material):
    """Preserve the base colour, normal, roughness and original diffusion."""
    moisture = material.get('formaFilmMoisture')
    fibre = material.get('formaFilmFiber') == 1
    if not fibre and not (isinstance(moisture, (int, float)) and 0 < moisture <= 1):
        return
    tree = material.node_tree
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if tree else None
    if not shader:
        return
    if fibre:
        # The groom's U direction runs along every strand, including
        # sideburns and eyebrows. Reuse the animated mesh's UV tangent.
        tangent = shader.inputs.get('Tangent')
        amount = shader.inputs.get('Anisotropic IOR Level') or shader.inputs.get('Anisotropic')
        if not obj.data.uv_layers or not tangent or tangent.is_linked or not amount:
            return
        node = tree.nodes.new('ShaderNodeTangent')
        node.name = node.label = 'Forma | Growth direction'
        node.direction_type = 'UV_MAP'
        node.uv_map = obj.data.uv_layers.active.name
        node.location = (shader.location.x - 270, shader.location.y - 400)
        tree.links.new(node.outputs['Tangent'], tangent)
        amount.default_value = .68
    elif material.get('formaPortrait') in ('skin-v1', 'lip-v1'):
        # A thin surface film adds a second reflection over the diffuse
        # tissue. The base normal map already contains local microdroplets.
        shader.inputs['Coat Weight'].default_value = .37 * moisture
        shader.inputs['Coat IOR'].default_value = 1.333
        shader.inputs['Coat Roughness'].default_value = .29 - .15 * moisture
        coat = shader.inputs['Coat Normal']
        normal = shader.inputs['Normal']
        if normal.is_linked and not coat.is_linked:
            tree.links.new(normal.links[0].from_socket, coat)


def _eye_surface(obj, material):
    """Keep the Portrait iris fibres and pupil pigment below one wet reflection."""
    match = re.fullmatch(r'(Iris|Pupil|Sclera)(?:\.\d{3,})?', material.name)
    if not match or not obj.data.uv_layers or not material.node_tree:
        return
    tree = material.node_tree
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not shader or any(shader.inputs[key].is_linked for key in
                         ('Coat Weight', 'Coat IOR', 'Coat Roughness', 'Specular IOR Level')):
        return
    white = match[1] == 'Sclera'
    # Suppress the dry dielectric lobe beneath the smooth cornea. A second
    # full-strength reflection would double the glint from each light.
    shader.inputs['Specular IOR Level'].default_value = .06
    shader.inputs['Coat Weight'].default_value = 1.
    shader.inputs['Coat IOR'].default_value = 1.333 if white else 1.376
    coat = shader.inputs['Coat Roughness']
    if not white:
        coat.default_value = .065
        return

    def node(kind, label, x, y):
        n = tree.nodes.new(kind)
        n.name = n.label = 'Forma | ' + label
        n.location = (shader.location.x + x, shader.location.y + y)
        return n

    def math_node(label, op, x, y, *args):
        n = node('ShaderNodeMath', label, x, y)
        n.operation = op
        for socket, arg in zip(n.inputs, args):
            if hasattr(arg, 'node'):
                tree.links.new(arg, socket)
            else:
                socket.default_value = arg
        return n.outputs[0]

    # The sclera UVs travel with the lid opening during a blink. Blender
    # flips glTF V. The lower lid is V=1 and the inner corner is U=0.
    uv = node('ShaderNodeTexCoord', 'Tear UV', -1520, -650)
    axes = node('ShaderNodeSeparateXYZ', 'Eye opening', -1320, -650)
    tree.links.new(uv.outputs['UV'], axes.inputs[0])
    u, v = axes.outputs['X'], axes.outputs['Y']
    lower = math_node('Lower lid', 'SUBTRACT', -1110, -720, 1., v)
    upper = math_node('Upper lid', 'MULTIPLY', -1110, -930, 1.6, v)
    edge = math_node('Lid margin', 'MINIMUM', -900, -800, lower, upper)
    lake = node('ShaderNodeMapRange', 'Tear lake', -1110, -370)
    lake.interpolation_type = 'SMOOTHSTEP'
    lake.inputs['From Max'].default_value = .24
    lake.inputs['To Min'].default_value = 1.
    lake.inputs['To Max'].default_value = 0.
    tree.links.new(u, lake.inputs['Value'])
    width = math_node('Meniscus width', 'MULTIPLY_ADD', -870, -470, lake.outputs[0], .044, .075)
    wet = node('ShaderNodeMapRange', 'Tear film', -630, -720)
    wet.interpolation_type = 'SMOOTHSTEP'
    wet.inputs['From Min'].default_value = .012
    wet.inputs['To Min'].default_value = .085
    wet.inputs['To Max'].default_value = .222
    tree.links.new(edge, wet.inputs['Value'])
    tree.links.new(width, wet.inputs['From Max'])
    nasal = math_node('Inner corner', 'MULTIPLY_ADD', -630, -435, lake.outputs[0], -.092, .222)
    tree.links.new(math_node('Tear roughness', 'MINIMUM', -360, -620, wet.outputs[0], nasal), coat)


def _scan_surface(obj, material):
    # The atlas spans the entire outfit and head. Keep the photographic
    # pigment and the imported normals, varying only the tissue response.
    tree = material.node_tree
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if tree else None
    if not shader or 'Forma | Scan skin' in tree.nodes or shader.inputs['Normal'].is_linked:
        return
    for key in ('_FORMA_SKIN', '_FORMA_ROUGHNESS'):
        attr = obj.data.attributes.get(key)
        if not attr or attr.domain != 'POINT' or attr.data_type != 'FLOAT':
            return
    def sample(key, label, y):
        a = tree.nodes.new('ShaderNodeAttribute')
        a.name = a.label = 'Forma | Scan ' + label
        a.attribute_name = key
        a.location = (shader.location.x - 700, shader.location.y + y)
        return a.outputs['Fac']
    mask = sample('_FORMA_SKIN', 'skin', 490)
    rough = sample('_FORMA_ROUGHNESS', 'roughness', 120)
    tree.links.new(rough, shader.inputs['Roughness'])
    shader.subsurface_method = 'BURLEY'
    shader.inputs['Subsurface Scale'].default_value = .0017
    shader.inputs['Subsurface Radius'].default_value = (1., .42, .23)
    amount = tree.nodes.new('ShaderNodeMath')
    amount.operation = 'MULTIPLY'
    amount.location = (shader.location.x - 270, shader.location.y + 310)
    amount.inputs[1].default_value = .29
    tree.links.new(mask, amount.inputs[0])
    tree.links.new(amount.outputs[0], shader.inputs['Subsurface Weight'])
    obj.add_rest_position_attribute = True
    _relief(tree, shader, False, mask)


def refine(meshes):
    for obj in meshes:
        for material in obj.data.materials:
            if not material:
                continue
            if material.get('formaPortrait') == 'scan-v1':
                _scan_surface(obj, material)
                continue
            if material.get('formaOptics') == 'eye-v1':
                _eye_surface(obj, material)
            _film_surface(obj, material)
            # The UV atlas supplies the head's albedo, tangent normals and
            # roughness. Keep those texture links when adding diffusion.
            if (material.get('formaAtlas') == 1 and obj.data.uv_layers and
                    re.fullmatch(r'FaceSkin(?:\.\d{3,})?', material.name)):
                tree = material.node_tree
                shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if tree else None
                if shader and shader.inputs['Normal'].is_linked:
                    _diffusion(obj, tree, shader, .19)
                continue
            if not obj.data.color_attributes:
                continue
            marker = material.get('formaPortrait')
            if marker not in ('skin-v1', 'lip-v1'):
                continue
            lip = marker == 'lip-v1'
            # Blender adds a numeric suffix for repeated imports of a character.
            if not re.fullmatch(('Lips' if lip else 'Skin') + r'(?:\.\d{3,})?', material.name):
                continue
            tree = material.node_tree
            if not tree or not any(n.type == 'VERTEX_COLOR' for n in tree.nodes):
                continue
            shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if not shader:
                continue
            if lip and material.get('formaLipSurface') == 1 and shader.inputs['Normal'].is_linked:
                _diffusion(obj, tree, shader, .2, True)
                continue
            if not shader.inputs['Normal'].is_linked:
                _relief(tree, shader, lip)
            if 'Forma | Portrait relief' in tree.nodes:
                _diffusion(obj, tree, shader, .2 if lip else .16, lip)
                obj.add_rest_position_attribute = True
