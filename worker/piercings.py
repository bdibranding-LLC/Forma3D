"""Attach rigid jewelry to the editable v48 surfaces without editing their shape."""

import json
from pathlib import Path
import shutil
import subprocess

import bpy
import numpy as np

from clean_face import _OFFSET, _ROT
from head_surface import HEAD, _read
from pose_alignment import VIEW


_BRIDGE = Path(__file__).resolve().parents[1] / 'tools' / 'build_piercings.mjs'
_SITES = {'lobe': 'Lobe', 'helix': 'Helix', 'nostril': 'Nostril', 'septum': 'Septum',
          'brow': 'Eyebrow', 'lip': 'Lip', 'navel': 'Navel'}


def _surface(obj, head):
    """Return split corners in the preview frame, preserving triangle order.

    Both GLB head variants split vertices at different UV seams. The triangle
    and corner order is identical to the Blender mesh in all display poses.
    Use the sculpted basis before masking clothes or evaluating a motion.
    """
    mesh = obj.data
    ids = _read(mesh.loop_triangles, 'vertices', 3, 'i4')
    if len(ids) != (80902 if head else 7852):
        raise ValueError('The studio mesh has changed. Refit piercings on the verified body.')
    loops = _read(mesh.loop_triangles, 'loops', 3, 'i4')
    coords = _read(mesh.vertices, 'co')
    normals = _read(mesh.corner_normals, 'vector')
    if head:
        coords = coords @ _ROT + .001 * _OFFSET
        normals = normals @ _ROT
    axis = VIEW[:3, :3].T
    return (ids, np.ascontiguousarray((coords @ axis)[ids], dtype='<f4'),
            np.ascontiguousarray((normals @ axis)[loops], dtype='<f4'))


def _solve(recipes, surfaces):
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node.js is required to fit piercings.')
    counts = {key: 3 * len(ids) for key, (ids, _, _) in surfaces.items()}
    header = json.dumps(dict(recipes=recipes, counts=counts), allow_nan=False)
    body = b''.join(block.tobytes() for _, xyz, normals in surfaces.values() for block in (xyz, normals))
    result = subprocess.run([node, str(_BRIDGE)], input=(header+'\n').encode()+body,
                            capture_output=True, timeout=120, cwd=_BRIDGE.parents[1],
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        raise ValueError('Could not fit piercing. ' + result.stderr.decode('utf-8', 'replace')[:480])
    line, data = result.stdout.split(b'\n', 1)
    pieces = json.loads(line)
    offset = 0
    for piece in pieces:
        for part in piece['parts']:
            for key, count in [('xyz', part['vertices']), ('normals', part['vertices']), ('ids', part['triangles'])]:
                dtype = '<u4' if key == 'ids' else '<f4'
                values = np.frombuffer(data, dtype=dtype, count=count*3, offset=offset).reshape(-1, 3)
                if not count or not np.isfinite(values).all() or (key == 'ids' and values.max() >= part['vertices']):
                    raise ValueError('Invalid piercing geometry.')
                part[key] = values
                offset += values.nbytes
    if offset != len(data):
        raise ValueError('Unexpected piercing output size.')
    return pieces


def _mount(source, vertices, weights, item):
    # Blender's three-vertex parent follows the deformed triangle frame
    # rigidly. A weighted target replaces the default triangle centroid with
    # the user's actual point, including shape keys and skin deformation.
    item.parent = source
    item.parent_type = 'VERTEX_3'
    item.parent_vertices = vertices.tolist()
    group = source.vertex_groups.new(name=item.name)
    for vertex, weight in zip(vertices, weights):
        if weight > 0:
            group.add([int(vertex)], float(weight), 'REPLACE')
    follow = item.constraints.new('COPY_LOCATION')
    follow.name = 'Forma | Surface anchor'
    follow.target = source
    follow.subtarget = group.name


def _finish(name, part):
    mat = bpy.data.materials.new(name + ' | ' + part['name'])
    mat.diffuse_color = (*part['color'], 1.)
    mat.metallic = part['metalness']
    mat.roughness = part['roughness']
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = mat.diffuse_color
    bsdf.inputs['Metallic'].default_value = mat.metallic
    bsdf.inputs['Roughness'].default_value = mat.roughness
    if part.get('cut'):
        bsdf.inputs['IOR'].default_value = 2.42
        bsdf.inputs['Transmission Weight'].default_value = .68
    return mat


def _jewelry(name, parts, corners, weights):
    # Express everything in the local axes of Blender's VERTEX_3 parent.
    # A pair gets two distinct rigid meshes so either side can be edited.
    origin = weights @ corners
    x = corners[1] - corners[0]
    z = np.cross(x, corners[2] - corners[0])
    if np.linalg.norm(z) < 1e-12:
        raise ValueError('Move the piercing slightly to a wider skin triangle.')
    x /= np.linalg.norm(x)
    z /= np.linalg.norm(z)
    frame = np.column_stack((x, np.cross(z, x), z))
    coordinates, normals, faces, slots = [], [], [], []
    mesh = bpy.data.meshes.new(name)
    materials = {}
    offset = 0
    for part in parts:
        key = (*part['color'], part['metalness'], part['roughness'])
        if key not in materials:
            materials[key] = len(mesh.materials)
            mesh.materials.append(_finish(name, part))
        coordinates.append((part['xyz'] - origin) @ frame)
        normals.append(part['normals'] @ frame)
        faces.append(part['ids'] + offset)
        slots.append(np.full(part['triangles'], materials[key], dtype='i4'))
        offset += part['vertices']
    mesh.from_pydata(np.vstack(coordinates).tolist(), [], np.vstack(faces).tolist(), shade_flat=False)
    mesh.polygons.foreach_set('material_index', np.concatenate(slots))
    mesh.normals_split_custom_set_from_vertices(np.vstack(normals).astype('f4'))
    mesh.update()
    return bpy.data.objects.new(name, mesh)


def attach_piercings(scene, recipes):
    recipes = [p for p in recipes if p.get('enabled')]
    if not recipes:
        return []
    needed = {'body' if p['site'] == 'navel' else 'head' for p in recipes}
    objects = {key: scene.objects[HEAD if key == 'head' else 'Torso_Skin'] for key in sorted(needed)}
    surfaces = {key: _surface(obj, key == 'head') for key, obj in objects.items()}
    pieces = _solve(recipes, surfaces)
    collection = bpy.data.collections.new('Forma | Piercings')
    scene.collection.children.link(collection)
    items = []
    for piece in pieces:
        recipe = recipes[piece['recipe']]
        key = 'body' if recipe['site'] == 'navel' else 'head'
        ids, coords, _ = surfaces[key]
        anchor = piece['anchor']
        triangle = anchor['triangle']
        weights = np.clip(np.array(anchor['weights'], dtype='f8'), 0., 1.)
        if weights.shape != (3,) or not np.isclose(weights.sum(), 1.) or not 0 <= triangle < len(ids):
            raise ValueError('Invalid piercing surface anchor.')
        weights /= weights.sum()
        suffix = {'left': ' L', 'right': ' R', 'center': ''}[anchor['side']]
        label = 'Forma | ' + _SITES[recipe['site']] + suffix + ' | ' + recipe['style'].capitalize()
        item = _jewelry(label, piece['parts'], coords[triangle].astype('f8'), weights)
        collection.objects.link(item)
        _mount(objects[key], ids[triangle], weights, item)
        item['Forma piercing'] = json.dumps({k: v for k, v in recipe.items() if k != 'piercingFile'})
        item['Forma anchor'] = json.dumps(anchor)
        items.append(item)
    bpy.context.view_layer.update()
    for item in items:
        if item.parent.name == 'Torso_Skin':
            _trouser_room(scene, item)
    _ear_clearance(scene, items)
    return items


def _ear_clearance(scene, items):
    """Let lobe hoops pivot at the post as a shoulder rises to the ear."""
    from ear_comb import pivot
    from necklace_motion import _marker, _separation
    hoops = []
    for item in items:
        recipe = json.loads(item['Forma piercing'])
        band = recipe['style'] in ('huggie', 'cross')
        wide_wire = recipe['style'] == 'slim' and recipe['size'] > 16.
        if recipe['site'] == 'lobe' and (band or wide_wire):
            hoops.append((item, recipe))
    if not hoops:
        return
    rig = scene.objects['BodyRig']
    pose = rig.data.pose_position
    try:
        rig.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        collar, chest = {}, {}
        for item, recipe in hoops:
            left = json.loads(item['Forma anchor'])['side'] == 'left'
            sign = 1 if left else -1
            suffix = ' L' if left else ' R'
            # Measure the approach in the rig's frame. Markers have no
            # dependency on the jewelry rotation or on a particular action.
            if sign not in collar:
                collar[sign] = _marker(scene, rig, 'DEF-spine.004', (.095*sign, -.05, 1.52),
                                       'Shoulder near ear'+suffix)
            basis = np.array(item.matrix_world)
            ear = _marker(scene, rig, 'DEF-spine.006', tuple(basis[:3, 3]), 'Lobe pivot'+suffix)
            # Turn around the post and roll slightly so its broad hinge
            # stays outside the ear. The axis is mirrored in skull space
            # and then expressed in the local frame of the skin triangle.
            axis, amount, reach = pivot(recipe, sign, basis)
            item.rotation_mode = 'AXIS_ANGLE'
            item.rotation_axis_angle = (0., *axis)
            driver = item.driver_add('rotation_axis_angle', 0).driver
            _separation(driver, ear, collar[sign], f'{amount:.8f}*smoothstep(0.0,0.018,0.057-gap)')
            # A deep crouch can bring the upper chest up beside the neck
            # even while the neck itself extends. Only long drops reach it.
            if reach:
                if sign not in chest:
                    chest[sign] = _marker(scene, rig, 'DEF-spine.003', (.095*sign, -.05, 1.52),
                                          'Upper chest near ear'+suffix)
                distance = driver.variables.new()
                distance.name, distance.type = 'chest', 'LOC_DIFF'
                distance.targets[0].id = ear
                distance.targets[1].id = chest[sign]
                driver.expression += (f'+{reach:.8f}*smoothstep(0.076,0.100,gap)'
                                      '*smoothstep(0.0,0.020,0.068-chest)')
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()


def _trouser_room(scene, item):
    """Compress the fitted trouser leg where a high knee meets body jewelry."""
    pants = scene.objects.get('pants01_Pants_M_0')
    if not pants or pants.hide_render or len(pants.data.vertices) != 23770:
        return
    bind = pants.modifiers.get('Forma | Follow body')
    if not bind or bind.type != 'ARMATURE' or bind.object != scene.objects['BodyRig']:
        return
    from groom_clearance import _Group
    # The upper thigh approaches the abdomen obliquely. Follow the moving
    # skin anchor and indent the cloth along its own normal, keeping the
    # rigid bar and the rig's knee trajectory intact.
    radius = min(.018, max(.009, np.linalg.norm(_read(item.data.vertices, 'co'), axis=1).max()+.002))
    g = _Group('Forma | Navel clearance')
    center = g.node('GeometryNodeObjectInfo', 0, 1, item, transform_space='RELATIVE').node.outputs['Location']
    normal = g.node('GeometryNodeInputNormal', 1, -1)
    delta = g.vec('SUBTRACT', 1, 0, g.position, center)
    dist = g.vec('LENGTH', 2, 1, delta)
    fac = g.node('ShaderNodeMapRange', 3, 1, dist, radius+.004, radius+.026, 1., 0.,
                 interpolation_type='SMOOTHSTEP', clamp=True)
    depth = g.node('ShaderNodeVectorMath', 2, 0, delta, normal, operation='DOT_PRODUCT', out=1)
    move = g.math('MINIMUM', 4, 0, 0., g.math('SUBTRACT', 3, 0, -float(radius), depth))
    offset = g.vec('SCALE', 6, 0, normal, None, None, g.math('MULTIPLY', 5, 0, move, fac))
    pants.modifiers.new('Forma | Navel clearance', 'NODES').node_group = g.finish(7, offset)
