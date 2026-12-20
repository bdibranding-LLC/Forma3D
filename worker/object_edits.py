"""Apply imported object transforms, material overrides and optional spin in Blender."""
import math

import bpy
from bpy_extras.anim_utils import animdata_get_channelbag_for_assigned_slot
from mathutils import Vector

from outfit_colors import _multiply

# Editor X, Y, Z correspond to Blender X, Z, -Y.
AXES = {'x': (0, 1), 'y': (2, 1), 'z': (1, -1)}


def _default_material(obj, is_obj, linear_color):
    material = bpy.data.materials.new('Forma | Object')
    tree = material.node_tree
    shader = tree.nodes['Principled BSDF']
    base = shader.inputs['Base Color']
    attr = obj.data.color_attributes.active_color
    if attr:
        vertex = tree.nodes.new('ShaderNodeVertexColor')
        vertex.layer_name = attr.name
        tree.links.new(vertex.outputs['Color'], base)
    else:
        color = '#b3becb' if is_obj else '#ffffff'
        base.default_value = (*linear_color(color, 'object'), 1.)
        material.diffuse_color = base.default_value
    if not is_obj:
        # glTF's defaults for a primitive with no material.
        shader.inputs['Roughness'].default_value = shader.inputs['Metallic'].default_value = 1.
    return material


def _light_unlit_material(tree):
    """Switch a glTF unlit base color to PBR when its finish is edited."""
    emission = next((node for node in tree.nodes if node.type == 'EMISSION'), None)
    if not emission or any(node.type == 'BSDF_PRINCIPLED' for node in tree.nodes):
        return
    shader = tree.nodes.new('ShaderNodeBsdfPrincipled')
    shader.location = emission.location
    color = emission.inputs['Color']
    base = shader.inputs['Base Color']
    if color.is_linked:
        tree.links.new(color.links[0].from_socket, base)
    else:
        base.default_value = color.default_value
    # Bypass the glTF importer's camera-only visibility mix, keeping the
    # original transparency mix downstream for materials with alpha.
    for link in list(emission.outputs[0].links):
        mix = link.to_node
        if mix.type == 'MIX_SHADER' and any(edge.from_node.type == 'LIGHT_PATH' for edge in mix.inputs[0].links):
            for edge in list(mix.outputs[0].links):
                tree.links.new(shader.outputs[0], edge.to_socket)
            tree.nodes.remove(mix)
        else:
            tree.links.new(shader.outputs[0], link.to_socket)
    tree.nodes.remove(emission)


def _finish(meshes, edits, is_obj, linear_color):
    color = linear_color(edits['color'], 'object') if 'color' in edits else None
    copies = {}
    for mesh in meshes:
        if not mesh.material_slots:
            mesh.data.materials.append(None)
        for slot in mesh.material_slots:
            source = slot.material
            # Instanced meshes can share both geometry and materials. Override per
            # object so a second instance never multiplies a tint applied earlier.
            slot.link = 'OBJECT'
            if source and source in copies:
                slot.material = copies[source]
                continue
            mat = source.copy() if source else _default_material(mesh, is_obj, linear_color)
            if source:
                copies[source] = mat
            slot.material = mat
            if color:
                mat.diffuse_color = (*[v * c for v, c in zip(mat.diffuse_color, color)], mat.diffuse_color[3])
            tree = mat.node_tree
            if 'roughness' in edits or 'metalness' in edits:
                _light_unlit_material(tree)
            for node in list(tree.nodes):
                if node.type == 'EMISSION' and color:
                    _multiply(tree, node.inputs['Color'], color, 'object tint')
                if node.type != 'BSDF_PRINCIPLED':
                    continue
                if color:
                    _multiply(tree, node.inputs['Base Color'], color, 'object tint')
                for key, socket in [('roughness', 'Roughness'), ('metalness', 'Metallic')]:
                    if key in edits:
                        target = node.inputs[socket]
                        for link in list(target.links):
                            tree.links.remove(link)
                        target.default_value = edits[key]


def _child(scene, parent, name):
    child = bpy.data.objects.new('Forma | ' + name, None)
    scene.collection.objects.link(child)
    child.parent = parent
    child.empty_display_size = .05
    return child


def _spin(scene, parent, axis):
    spin = _child(scene, parent, 'Spin')
    index, sign = AXES[axis]
    frames = round(6 * scene.render.fps / scene.render.fps_base)
    scene.frame_start, scene.frame_end = 1, frames
    for frame, angle in [(1, 0.), (frames + 1, sign * math.tau)]:
        spin.rotation_euler[index] = angle
        spin.keyframe_insert(data_path='rotation_euler', index=index, frame=frame)
    spin.animation_data.action.name = parent.name + ' spin'
    curve, = animdata_get_channelbag_for_assigned_slot(spin.animation_data).fcurves
    for key in curve.keyframe_points:
        key.interpolation = 'LINEAR'
    curve.modifiers.new(type='CYCLES')
    scene.frame_set(scene.frame_start)
    return spin


def front_camera(meshes, render):
    """Fit a front-facing MCP still in the absence of an interactive camera."""
    corners = [mesh.matrix_world @ Vector(p) for mesh in meshes for p in mesh.bound_box]
    lo, hi = Vector(map(min, zip(*corners))), Vector(map(max, zip(*corners)))
    x, y, z = (lo + hi) * .5
    size = hi - lo
    fov = render['camera']['fov']
    height = max(size.z, size.x * render['height'] / render['width'], size.length * .01, .001)
    distance = .6 * height / math.tan(math.radians(fov) / 2)
    # Blender looks toward +Y from the front. Three.js looks toward -Z.
    return dict(position=[x, z, distance - lo.y], target=[x, z, -y], quaternion=[0, 0, 0, 1], fov=fov)


def orbit_bounds(root, meshes, axis):
    """Include the full orbit of every bounding-box corner in the Blender camera fit."""
    pivot = root.matrix_world.translation
    direction = root.matrix_world.to_3x3().col[AXES[axis][0]].normalized()
    # Each corner travels on a circle perpendicular to the spin axis. Its
    # radius projects onto each world coordinate by this factor.
    factors = Vector(math.sqrt(max(0., 1. - v*v)) for v in direction)
    for mesh in meshes:
        for corner in mesh.bound_box:
            point = mesh.matrix_world @ Vector(corner)
            center = pivot + direction * (point - pivot).dot(direction)
            extent = factors * (point - center).length
            yield center - extent
            yield center + extent


def apply_edits(scene, root, meshes, part, linear_color, *, animate):
    edits = part['objectEdits']
    if any(key in edits for key in ('color', 'roughness', 'metalness')):
        _finish(meshes, edits, part['file'].lower().endswith('.obj'), linear_color)
    # Place the editable root at the scaled pivot, then take the spin and
    # stretch in local coordinates without altering the imported hierarchy.
    x, y, z = edits.get('pivot', (0, 0, 0))
    pivot = Vector((x, -z, y))
    root.location += part.get('scale', 1.) * pivot
    if animate and 'spin' in edits:
        root = _spin(scene, root, edits['spin'])
    if 'pivot' in edits or 'size' in edits:
        root = _child(scene, root, 'Local shape')
        root.location = -pivot
        sx, sy, sz = edits.get('size', (1, 1, 1))
        root.scale = (sx, sz, sy)
    return root
