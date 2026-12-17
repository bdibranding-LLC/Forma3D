"""Tint imported clothing independently while preserving its original shading."""
import re

import bpy


def _channel(label, filename, colors):
    # A fitted top can contain both a jacket and an undershirt. Classify each
    # slot even when only one of the two colors has been selected.
    if 'shoes' in colors:
        return 'shoes'
    label = label.lower()
    if re.search('zipper|button|hardware|buckle', label):
        return None
    if 'pants' in colors:
        return 'pants'
    if re.search('shirt|tee', label):
        return 'shirt'
    if re.search('jacket|hoodie|coat|layer', label):
        return 'jacket'
    name = filename.lower()
    if re.search('jacket|hoodie|coat|layer', name) and not re.search('shirt|tee', name):
        return 'jacket'
    return 'shirt'


def _hierarchy_label(obj):
    names = [obj.name]
    parent = obj.parent
    while parent:
        names.append(parent.name)
        parent = parent.parent
    return ' '.join(names)


def top_owners(meshes, filename):
    """Classify material slots before fitting flattens the source hierarchy."""
    owners = {}
    for obj in meshes:
        label = _hierarchy_label(obj)
        materials = [s.material.name if s.material else '' for s in obj.material_slots] or ['']
        # Hardware belongs to the shell, even though it takes no fabric dye.
        owners[obj] = [_channel(f'{label} {m}', filename, {}) or 'jacket' for m in materials]
    return owners


def visible_top(owners, hidden):
    """Remove excluded objects or material regions from the export copy only."""
    import bmesh
    visible = {}
    for obj, layers in owners.items():
        excluded = {i for i, layer in enumerate(layers) if layer in hidden}
        if excluded and len(excluded) < len(layers):
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            bm = bmesh.new()
            try:
                bm.from_mesh(obj.data)
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in excluded],
                                 context='FACES')
                bm.to_mesh(obj.data)
            finally:
                bm.free()
            obj.data.update()
        if len(excluded) == len(layers) or not obj.data.polygons:
            for child in obj.children:
                world = child.matrix_world.copy()
                child.parent = obj.parent
                child.matrix_world = world
            bpy.data.objects.remove(obj, do_unlink=True)
        else:
            visible[obj] = layers
    if not visible:
        raise ValueError('No visible material remains on this Top. Check the shirt and jacket layers.')
    return visible


def _multiply(tree, socket, color, channel):
    # The incoming signal already includes glTF base color factors, vertex
    # colors and textures. Leave normal, alpha and roughness wiring alone.
    mix = tree.nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.label = 'Forma | ' + channel.title()
    mix.location = (socket.node.location.x - 225, socket.node.location.y + 180)
    mix.inputs[0].default_value = 1.
    if socket.is_linked:
        tree.links.new(socket.links[0].from_socket, mix.inputs[1])
    else:
        mix.inputs[1].default_value = socket.default_value
    mix.inputs[2].default_value = (*color, 1.)
    tree.links.new(mix.outputs[0], socket)


def tint_outfit(meshes, part, linear_color):
    """Apply once on import, before garment fitting or duplicating a shoe."""
    colors = {key: linear_color(value, key) for key, value in part['outfitColors'].items()}
    filename = part.get('name', '')
    dyes = {}
    for obj in meshes:
        label = _hierarchy_label(obj)
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        if not obj.material_slots:
            obj.data.materials.append(None)
        for slot in obj.material_slots:
            source = slot.material
            material_name = source.name if source else ''
            channel = _channel(f'{label} {material_name}', filename, colors)
            if channel not in colors:
                continue
            # A material can be shared by meshes with different channels.
            key = (source, channel)
            if source and key in dyes:
                slot.material = dyes[key]
                continue
            mat = source.copy() if source else bpy.data.materials.new('Forma | ' + channel.title())
            tree = mat.node_tree
            if not source:
                base = tree.nodes['Principled BSDF'].inputs['Base Color']
                attr = obj.data.color_attributes.active_color
                if attr:
                    vertex = tree.nodes.new('ShaderNodeVertexColor')
                    vertex.layer_name = attr.name
                    tree.links.new(vertex.outputs['Color'], base)
                else:
                    # Match the default colors of Forma's OBJ and glTF loaders.
                    neutral = '#b3becb' if part['file'].lower().endswith('.obj') else '#ffffff'
                    base.default_value = (*linear_color(neutral, channel), 1.)
                mat.diffuse_color = base.default_value
            color = colors[channel]
            for node in list(tree.nodes):
                if node.type == 'BSDF_PRINCIPLED':
                    _multiply(tree, node.inputs['Base Color'], color, channel)
                elif node.type == 'EMISSION':
                    _multiply(tree, node.inputs['Color'], color, channel)
            mat.diffuse_color = (*[v * c for v, c in zip(mat.diffuse_color, color)], mat.diffuse_color[3])
            slot.material = dyes[key] = mat
