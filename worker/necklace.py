"""Build the same fitted necklace as the 3D viewer on the current Blender copy."""
import json
from pathlib import Path
import shutil
import subprocess

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.kdtree import KDTree

_BRIDGE = Path(__file__).resolve().parents[1] / 'tools' / 'build_necklace.mjs'
# GLB +Y up, +Z forward -> Blender +Z up, -Y forward
_AXIS = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def _viewer_xyz(obj):
    xyz = np.empty((len(obj.data.vertices), 3), dtype='f4')
    obj.data.vertices.foreach_get('co', xyz.ravel())
    world = np.asarray(_AXIS.inverted() @ obj.matrix_world)
    return np.ascontiguousarray(xyz @ world[:3, :3].T + world[:3, 3], dtype='<f4')


def _surfaces(scene, tops, rig):
    """Read evaluated poses for stills and undeformed surfaces for animated copies."""
    graph = bpy.context.evaluated_depsgraph_get()
    targets = dict(tops)
    for name in ('Brandon | unified head and neck', 'Torso_Skin'):
        targets[scene.objects[name]] = ['skin']
    shirt = scene.objects['Brandon | petrol crew neck']
    if not shirt.hide_render:
        targets[shirt] = ['shirt']
    surfaces, blocks, donors = [], [], []
    for source, owners in targets.items():
        obj = source.evaluated_get(graph)
        mesh = obj.data
        xyz = _viewer_xyz(obj)
        triangles = np.empty((len(mesh.loop_triangles), 3), dtype='i4')
        mesh.loop_triangles.foreach_get('vertices', triangles.ravel())
        layers = sorted(set(owners))
        if len(layers) > 1:
            slots = np.empty(len(triangles), dtype='i4')
            mesh.loop_triangles.foreach_get('material_index', slots)
            labels = np.asarray(owners)[slots]
        for layer in layers:
            ids = triangles if len(layers) == 1 else triangles[labels == layer]
            if len(ids):
                surfaces.append(dict(layer=layer, vertices=len(xyz), triangles=len(ids)))
                blocks.extend((xyz.tobytes(), ids.tobytes()))
                if rig and len(obj.vertex_groups):
                    donors.append((layer, obj, xyz, ids))
    return surfaces, blocks, donors


def _charm_bounds(charm):
    if not charm:
        return None
    xyz = np.concatenate([_viewer_xyz(obj) for obj in charm])
    return xyz.min(axis=0).tolist(), xyz.max(axis=0).tolist()


def _solve(settings, surfaces, blocks, charm):
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node.js is required to fit a necklace.')
    recipe = {k: v for k, v in settings.items() if k != 'pendantFile'}
    header = json.dumps(dict(settings=recipe, surfaces=surfaces, bounds=_charm_bounds(charm)), allow_nan=False)
    result = subprocess.run([node, str(_BRIDGE)], input=(header+'\n').encode() + b''.join(blocks),
                            capture_output=True, timeout=120, cwd=_BRIDGE.parents[1],
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        raise ValueError('Could not fit necklace. ' + result.stderr.decode('utf-8', 'replace')[:480])
    line, raw = result.stdout.split(b'\n', 1)
    fit = json.loads(line)
    offset = 0
    for part in fit['meshes']:
        n, t = part['vertices'], part['triangles']
        xyz = np.frombuffer(raw, dtype='<f4', count=3*n, offset=offset).reshape(-1, 3)
        ids = np.frombuffer(raw, dtype='<u4', count=3*t, offset=offset+12*n).reshape(-1, 3)
        if not n or not t or not np.isfinite(xyz).all() or ids.max() >= n:
            raise ValueError('Invalid necklace geometry.')
        part.update(xyz=xyz, ids=ids)
        offset += 12*(n+t)
    if offset != len(raw):
        raise ValueError('Unexpected necklace output size.')
    return fit, recipe


def _weights(donors, rig, surface):
    """Use one skin sample per link to keep metal rigid as the torso moves."""
    samples = []
    for layer, obj, xyz, ids in donors:
        if layer not in ('skin', surface):
            continue
        near = (np.abs(xyz[:, 0]) < .25) & (xyz[:, 1] > 1.) & (xyz[:, 1] < 1.69)
        selected = np.unique(ids)
        for i in selected[near[selected]]:
            samples.append((obj, int(i), xyz[i]))
    if not samples:
        raise ValueError('Missing weighted necklace support surfaces.')
    tree = KDTree(len(samples))
    for index, (_, _, pos) in enumerate(samples):
        tree.insert(pos, index)
    tree.balance()

    def at(point):
        _, index, _ = tree.find(point)
        obj, i, _ = samples[index]
        weights = {obj.vertex_groups[g.group].name: g.weight for g in obj.data.vertices[i].groups}
        valid = {n: w for n, w in weights.items() if n in rig.data.bones and rig.data.bones[n].use_deform and w > 0.}
        total = sum(valid.values())
        if total <= 0:
            raise ValueError('No usable neck or chest weights at the necklace anchor.')
        return {n: w/total for n, w in valid.items()}
    return at


def _binding(fit, donors, rig, surface):
    # Read all evaluated donor data before touching the dependency graph.
    at = _weights(donors, rig, surface)
    chain = next(p for p in fit['meshes'] if p['name'] == 'Chain')
    starts = [*fit['linkStarts'], chain['vertices']]
    if starts[0] != 0 or any(a >= b for a, b in zip(starts, starts[1:])):
        raise ValueError('Invalid necklace link offsets.')
    spans = list(zip(starts, starts[1:]))
    centers = np.asarray([chain['xyz'][a:b].mean(axis=0) for a, b in spans])
    # Crossing from the neck to a different donor (shirt) can suddenly change
    # which bones move adjacent links. Blend along 12 mm of the closed path.
    samples = [at(center) for center in centers]
    bones = sorted(set().union(*samples))
    weights = np.asarray([[row.get(name, 0.) for name in bones] for row in samples])
    arc = np.cumsum(np.linalg.norm(centers - np.roll(centers, 1, axis=0), axis=1))
    distance = np.abs(arc[:, None] - arc)
    kernel = np.exp(-.5 * (np.minimum(distance, arc[-1] - distance) / .012)**2)
    smooth = kernel @ weights
    smooth[smooth < 1e-6] = 0.
    smooth /= smooth.sum(axis=1, keepdims=True)
    chain['weights'] = [(a, b, {n: float(w) for n, w in zip(bones, row) if w})
                        for (a, b), row in zip(spans, smooth)]
    # Link zero always passes through the bail. They must move together.
    return chain['weights'][0][2]


def _bind(obj, rig, weights):
    obj.vertex_groups.clear()
    for a, b, influence in weights:
        indices = list(range(a, b))
        for name, factor in influence.items():
            group = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
            group.add(indices, factor, 'REPLACE')
    obj.modifiers.new('Forma | Follow neckline', 'ARMATURE').object = rig


def _piece(scene, root, part):
    name = 'Forma | ' + part['name']
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*part['color'], 1.)
    mat.metallic = part['metalness']
    mat.roughness = part['roughness']
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = mat.diffuse_color
    bsdf.inputs['Metallic'].default_value = mat.metallic
    bsdf.inputs['Roughness'].default_value = mat.roughness
    mesh = bpy.data.meshes.new(name)
    xyz = part['xyz'][:, [0, 2, 1]] * [1., -1., 1.]
    mesh.from_pydata(xyz.tolist(), [], part['ids'].tolist(), shade_flat=False)
    mesh.update()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = root
    return obj


def attach_necklace(scene, settings, tops, charm, animated):
    rig = scene.objects['BodyRig'] if animated else None
    if rig:
        original = rig.data.pose_position
        rig.data.pose_position = 'REST'
    try:
        bpy.context.view_layer.update()
        surfaces, blocks, donors = _surfaces(scene, tops, rig)
        fit, recipe = _solve(settings, surfaces, blocks, charm)
        pendant = _binding(fit, donors, rig, settings['surface']) if rig else None
    finally:
        if rig:
            rig.data.pose_position = original
            bpy.context.view_layer.update()

    root = bpy.data.objects.new('Forma | Necklace', None)
    scene.collection.objects.link(root)
    root.empty_display_size = .02
    root['Forma necklace'] = json.dumps(recipe)
    result = []
    for part in fit['meshes']:
        obj = _piece(scene, root, part)
        if rig:
            _bind(obj, rig, part.get('weights') or [(0, part['vertices'], pendant)])
            if part['name'] == 'Chain' and settings['surface'] == 'shirt':
                from necklace_motion import follow_collar
                follow_collar(obj, tops, fit['linkStarts'])
        result.append(obj)
    if charm:
        local = Matrix(np.asarray(fit['charm']).reshape(4, 4).T.tolist())
        placement = _AXIS @ local @ _AXIS.inverted()
        transforms = [placement @ obj.matrix_world for obj in charm]
        for obj, world in zip(charm, transforms):
            obj.animation_data_clear()
            obj.modifiers.clear()
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            obj.parent = root
            obj.parent_type = 'OBJECT'
            obj.matrix_parent_inverse = Matrix.Identity(4)
            obj.matrix_world = world
            if rig:
                _bind(obj, rig, [(0, len(obj.data.vertices), pendant)])
            result.append(obj)
    bpy.context.view_layer.update()
    return result
