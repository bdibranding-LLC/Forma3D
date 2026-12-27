"""Apply imported object transforms, material overrides and optional spin in Blender."""
import json
import math
import shutil
import struct
import tempfile
import uuid
from pathlib import Path

import bpy
from bpy_extras.anim_utils import animdata_get_channelbag_for_assigned_slot
from mathutils import Vector

from outfit_colors import _multiply

# Editor X, Y, Z correspond to Blender X, Z, -Y.
AXES = {'x': (0, 1), 'y': (2, 1), 'z': (1, -1)}


def import_materials(path, overrides, linear_color, **options):
    """Keep glTF slot IDs through Blender's renaming and instancing.

    Only the JSON header changes. Let the importer build the correct base
    color and emission graph around the original UVs, textures and alpha.
    """
    tag = 'forma_' + uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix='forma-material-') as folder:
        target = Path(folder) / 'model.glb'
        with path.open('rb') as src, target.open('wb') as dest:
            magic, version, size, old, kind = struct.unpack('<4sIII4s', src.read(20))
            doc = json.loads(src.read(old))
            for index, edit in overrides.items():
                if int(index) >= len(doc.get('materials', [])):
                    raise ValueError('The GLB no longer has the selected material.')
                material = doc['materials'][int(index)]
                if not isinstance(material.get('extras'), dict):
                    material['extras'] = {}
                material['extras'][tag] = index
                pbr = material.setdefault('pbrMetallicRoughness', {})
                if 'color' in edit:
                    alpha = pbr.get('baseColorFactor', [1., 1., 1., 1.])[3]
                    pbr['baseColorFactor'] = [*linear_color(edit['color'], 'material'), alpha]
                if 'emissive' in edit or 'intensity' in edit:
                    extensions = material.setdefault('extensions', {})
                    if 'KHR_materials_unlit' in extensions:
                        del extensions['KHR_materials_unlit']
                        pbr.update(roughnessFactor=.5, metallicFactor=0.)
                        pbr.pop('metallicRoughnessTexture', None)
                    if 'emissive' in edit:
                        material['emissiveFactor'] = linear_color(edit['emissive'], 'emissive')
                    if 'intensity' in edit:
                        key = 'KHR_materials_emissive_strength'
                        extensions[key] = {'emissiveStrength': edit['intensity']}
                        if key not in doc.setdefault('extensionsUsed', []):
                            doc['extensionsUsed'].append(key)
            data = json.dumps(doc, separators=(',', ':')).encode()
            data += b' ' * (-len(data) % 4)
            dest.write(struct.pack('<4sIII4s', magic, version, size - old + len(data), len(data), kind))
            dest.write(data)
            shutil.copyfileobj(src, dest)
        result = bpy.ops.import_scene.gltf(filepath=str(target), **options)
    slots = {}
    for mat in bpy.data.materials:
        if tag in mat:
            slots[mat] = overrides[mat[tag]]
            del mat[tag]
    return result, slots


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


def _finish(meshes, edits, is_obj, linear_color, slots):
    tint = linear_color(edits['color'], 'object') if 'color' in edits else None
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
            local = slots.get(source, {})
            color = None if 'color' in local else tint
            finish = {**edits, **local}
            if color:
                mat.diffuse_color = (*[v * c for v, c in zip(mat.diffuse_color, color)], mat.diffuse_color[3])
            tree = mat.node_tree
            if 'roughness' in finish or 'metalness' in finish:
                _light_unlit_material(tree)
            for node in list(tree.nodes):
                if node.type == 'EMISSION' and color:
                    _multiply(tree, node.inputs['Color'], color, 'object tint')
                if node.type != 'BSDF_PRINCIPLED':
                    continue
                if color:
                    _multiply(tree, node.inputs['Base Color'], color, 'object tint')
                for key, socket in [('roughness', 'Roughness'), ('metalness', 'Metallic')]:
                    if key in finish:
                        target = node.inputs[socket]
                        for link in list(target.links):
                            tree.links.remove(link)
                        target.default_value = finish[key]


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


def _bounds(copies, lo, hi):
    low, high = [math.inf] * 3, [-math.inf] * 3
    for scale, offset in copies:
        for i in range(3):
            a, b = lo[i] * scale[i] + offset[i], hi[i] * scale[i] + offset[i]
            low[i], high[i] = min(low[i], a, b), max(high[i], a, b)
    return low, high


def modifier_copies(stack, lo, hi):
    """Work out each copy's stretch and offset in editor axes. Mirrors src/modifiers.js."""
    copies = [([1., 1., 1.], [0., 0., 0.])]
    for step in stack:
        if step.get('off'):
            continue
        kind = step['type']
        i = 'xyz'.index(step['axis']) if 'axis' in step else 0
        if kind == 'stretch':
            size = step['size']
            copies = [([s * k for s, k in zip(scale, size)], [o * k for o, k in zip(offset, size)])
                      for scale, offset in copies]
            continue
        low, high = _bounds(copies, lo, hi)
        if kind == 'mirror':
            plane = {'origin': 0., 'min': low[i], 'max': high[i]}.get(step['at'], (low[i] + high[i]) / 2)
            mirrored = [([-s if k == i else s for k, s in enumerate(scale)],
                         [2 * plane - o if k == i else o for k, o in enumerate(offset)])
                        for scale, offset in copies]
            copies = copies + mirrored if step['keep'] else mirrored
        elif kind == 'pattern':
            distance = high[i] - low[i] + step['gap']
            copies = [(scale, [o + n * distance if k == i else o for k, o in enumerate(offset)])
                      for n in range(step['count']) for scale, offset in copies]
        elif kind == 'align':
            move = [{'min': -low[k], 'max': -high[k], 'center': -(low[k] + high[k]) / 2}.get(step.get(a), 0.)
                    for k, a in enumerate('xyz')]
            copies = [(scale, [o + m for o, m in zip(offset, move)]) for scale, offset in copies]
    return copies


def _copies(scene, root, meshes, created, stack):
    """Place the import once per copy. Later copies share the mesh data."""
    bpy.context.view_layer.update()
    corners = [mesh.matrix_world @ Vector(p) for mesh in meshes for p in mesh.bound_box]
    # Blender X, Y, Z correspond to editor X, -Z, Y.
    points = [(p.x, p.z, -p.y) for p in corners]
    lo, hi = [min(v) for v in zip(*points)], [max(v) for v in zip(*points)]
    first = None
    members = [ob for ob in created if ob.type not in {'CAMERA', 'LIGHT'}]
    for n, ((sx, sy, sz), (x, y, z)) in enumerate(modifier_copies(stack, lo, hi)):
        holder = _child(scene, root, 'Copy %d' % (n + 1))
        holder.location = (x, -z, y)
        holder.scale = (sx, sz, sy)
        if first is None:
            first = holder
            continue
        twins = {}
        for ob in members:
            twin = twins[ob] = ob.copy()
            for collection in ob.users_collection:
                collection.objects.link(twin)
        for ob, twin in twins.items():
            if ob.parent in twins:
                twin.parent = twins[ob.parent]
                twin.matrix_parent_inverse = ob.matrix_parent_inverse.copy()
            elif ob.parent is None:
                twin.parent = holder
            for modifier in twin.modifiers:
                if getattr(modifier, 'object', None) in twins:
                    modifier.object = twins[modifier.object]
            if ob in meshes:
                meshes.append(twin)
    return first


def apply_edits(scene, root, meshes, part, linear_color, *, animate, slots=None, scene_time=None, created=()):
    edits = part['objectEdits']
    if any(key in edits for key in ('color', 'roughness', 'metalness', 'materials')):
        _finish(meshes, edits, part['file'].lower().endswith('.obj'), linear_color, slots or {})
    # Place the editable root at the scaled pivot, then take the spin and
    # stretch in local coordinates without altering the imported hierarchy.
    x, y, z = edits.get('pivot', (0, 0, 0))
    pivot = Vector((x, -z, y))
    root.location += part.get('scale', 1.) * pivot
    if animate and 'spin' in edits:
        root = _spin(scene, root, edits['spin'])
    elif scene_time is not None and 'spin' in edits:
        root = _child(scene, root, 'Spin')
        index, sign = AXES[edits['spin']]
        root.rotation_euler[index] = sign * math.tau * ((scene_time % 6.) / 6.)
    if 'pivot' in edits or 'size' in edits:
        root = _child(scene, root, 'Local shape')
        root.location = -pivot
        sx, sy, sz = edits.get('size', (1, 1, 1))
        root.scale = (sx, sz, sy)
    if edits.get('modifiers'):
        root = _copies(scene, root, meshes, created, edits['modifiers'])
    return root
