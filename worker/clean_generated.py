"""Clean one self-contained GLB in an isolated background Blender process."""
import json
import math
from pathlib import Path
import re
import shutil
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
import numpy as np


def inspect_glb(path):
    with path.open('rb') as stream:
        magic, version, length, count, tag = struct.unpack('<4sIII4s', stream.read(20))
        if (magic, version, tag) != (b'glTF', 2, b'JSON') or length != path.stat().st_size or count > length - 20:
            raise ValueError('Invalid binary glTF.')
        doc = json.loads(stream.read(count))
    for item in doc.get('buffers', []) + doc.get('images', []):
        if 'uri' in item and not item['uri'].startswith('data:'):
            raise ValueError('Embed all geometry and textures.')
    if len(doc.get('scenes', [])) != 1:
        raise ValueError('Use one scene per model.')
    return bool(doc.get('skins') or doc.get('animations') or any(
        p.get('targets') for mesh in doc['meshes'] for p in mesh['primitives']))


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(path), import_pack_images=True, disable_bone_shape=True,
                                      import_scene_extras=False, import_point_as_pointcloud=False)
    if 'FINISHED' not in result:
        raise ValueError('Model import failed.')
    bpy.context.view_layer.update()
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not any(o.data.polygons for o in objects):
        raise ValueError('No triangle meshes.')
    return objects


def bounds(objects):
    # Transformed local bounding boxes overestimate the size of rotated meshes.
    low, high = np.full(3, np.inf), np.full(3, -np.inf)
    for obj in objects:
        if not obj.data.vertices:
            continue
        xyz = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
        obj.data.vertices.foreach_get('co', xyz)
        matrix = np.asarray(obj.matrix_world, dtype=np.float32)
        points = xyz.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]
        low = np.minimum(low, points.min(axis=0))
        high = np.maximum(high, points.max(axis=0))
    if not np.all(np.isfinite(high - low)):
        raise ValueError('Invalid mesh bounds.')
    return Vector(low), Vector(high)


def images():
    return [image for image in bpy.data.images if image.source == 'FILE' and image.packed_file]


def triangles(objects):
    return sum(len(o.data.loop_triangles) for o in objects)


def stats(objects):
    low, high = bounds(objects)
    x, y, z = high - low
    return dict(triangles=triangles(objects), size=[x, z, y],
                texture=max((max(i.size) for i in images()), default=0))


def tiny_islands(bm, threshold):
    # Protect large connected regions and retain at least one component per mesh.
    for v in bm.verts:
        v.tag = False
    remove = []
    for v in bm.verts:
        if v.tag or not v.link_faces:
            continue
        v.tag = True
        stack, small = [v], []
        tiny = True
        while stack:
            current = stack.pop()
            if tiny:
                small.append(current)
                tiny = len(small) <= 32 and (current.co - v.co).length < threshold
            for edge in current.link_edges:
                other = edge.other_vert(current)
                if not other.tag:
                    other.tag = True
                    stack.append(other)
        if tiny:
            remove.extend(small)
    if remove and len(remove) < len(bm.verts):
        bmesh.ops.delete(bm, geom=remove, context='VERTS')
        return True
    return False


def geometry(objects, settings, applied):
    if not any(settings.get(k) for k in ('weld', 'normals', 'loose', 'islands')):
        return
    for mesh in {obj.data for obj in objects}:
        bm = bmesh.new()
        try:
            bm.from_mesh(mesh)
            if settings.get('loose'):
                edges = [e for e in bm.edges if not e.link_faces]
                vertices = [v for v in bm.verts if not v.link_faces]
                if edges or vertices:
                    bmesh.ops.delete(bm, geom=edges, context='EDGES')
                    bmesh.ops.delete(bm, geom=[v for v in vertices if v.is_valid], context='VERTS')
                    applied.add('loose')
            if bm.faces:
                if settings.get('weld') or settings.get('islands'):
                    span = max(max(v.co[i] for v in bm.verts if v.link_faces)
                               - min(v.co[i] for v in bm.verts if v.link_faces) for i in range(3))
                if settings.get('weld'):
                    count = len(bm.verts)
                    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=span * 1e-6)
                    if len(bm.verts) < count:
                        applied.add('weld')
                if settings.get('islands') and tiny_islands(bm, span * .001):
                    applied.add('islands')
                if settings.get('normals'):
                    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
                    applied.add('normals')
                if not bm.faces:
                    raise ValueError('Cleanup would erase a mesh.')
            bm.to_mesh(mesh)
            mesh.update()
        finally:
            bm.free()
    if settings.get('normals'):
        for obj in objects:
            if obj.data.has_custom_normals:
                with bpy.context.temp_override(object=obj, active_object=obj):
                    bpy.ops.mesh.customdata_custom_splitnormals_clear()


def reduce_meshes(objects, ratio):
    # Collapse each unique mesh once, preserving instances and tiny meshes.
    graph = bpy.context.evaluated_depsgraph_get()
    replacements = {}
    for obj in objects:
        mesh = obj.data
        if mesh in replacements:
            obj.data = replacements[mesh]
            continue
        count = len(mesh.loop_triangles)
        if count <= 4:
            continue
        modifier = obj.modifiers.new('Forma3D reduction', 'DECIMATE')
        modifier.ratio = max(4 / count, ratio)
        modifier.use_collapse_triangulate = True
        graph.update()
        evaluated = obj.evaluated_get(graph)
        if evaluated.data.polygons and len(evaluated.data.loop_triangles) < count:
            result = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=graph)
            replacements[mesh] = result
            obj.data = result
        obj.modifiers.remove(modifier)


def bake_origin(obj):
    # A single-mesh importer may discard the root node transform.
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()


def place(objects, settings, applied, skipped):
    height, yaw = settings.get('height', 0), settings.get('yaw', 0)
    if not (height or yaw or settings.get('ground')):
        return
    transform = Matrix.Rotation(math.radians(yaw), 4, 'Z')
    if yaw:
        applied.add('yaw')
    if height:
        low, high = bounds(objects)
        if high.z - low.z > 1e-8:
            transform @= Matrix.Scale(height / (high.z - low.z), 4)
            applied.add('height')
        else:
            skipped.add('height')
    roots = [obj for obj in bpy.context.scene.objects if obj.parent is None]
    for obj in roots:
        obj.matrix_world = transform @ obj.matrix_world
    bpy.context.view_layer.update()
    if settings.get('ground'):
        low, high = bounds(objects)
        base = (low + high) / 2
        base.z = low.z
        for obj in roots:
            obj.location -= base
        bpy.context.view_layer.update()
        if len(objects) == 1 and objects[0].parent is None and objects[0].matrix_world.determinant() > 0:
            bake_origin(objects[0])
        else:
            pivot = bpy.data.objects.new('Forma3D Origin', None)
            bpy.context.scene.collection.objects.link(pivot)
            for obj in roots:
                obj.parent = pivot
            bpy.context.view_layer.update()
        applied.add('ground')


def surfaces(objects, settings, applied):
    if settings.get('materials'):
        seen = set()
        for obj in objects:
            if not obj.data.polygons:
                continue
            slots = obj.data.materials
            if not slots:
                slots.append(None)
            for index, mat in enumerate(slots):
                if mat is None:
                    # Match the implicit glTF metallic-roughness defaults.
                    mat = bpy.data.materials.new('Material')
                    shader = mat.node_tree.nodes['Principled BSDF']
                    shader.inputs['Base Color'].default_value = (1, 1, 1, 1)
                    shader.inputs['Roughness'].default_value = shader.inputs['Metallic'].default_value = 1
                    slots[index] = mat
                if mat not in seen:
                    seen.add(mat)
                    if not mat.name.strip() or re.fullmatch(r'Material(?:[._ ]?\d+)*', mat.name, re.I):
                        mat.name = f"Forma3D_{settings['kind']}_{len(seen):02}"
                        applied.add('materials')
    limit = settings.get('texture', 0)
    for image in images():
        if limit and max(image.size) > limit:
            factor = limit / max(image.size)
            image.scale(*(max(1, round(d * factor)) for d in image.size))
            image.pack()
            applied.add('texture')


def export(path, selection=False, loose=False):
    if path.exists():
        raise FileExistsError('Output already exists.')
    result = bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_animations=False,
        export_extras=False, export_yup=True, use_active_scene=True, use_selection=selection,
        use_mesh_edges=loose, use_mesh_vertices=loose, export_attributes=True)
    if 'FINISHED' not in result or inspect_glb(path):
        raise ValueError('Could not export static model.')


def align_lod(objects, low, high):
    # Edge collapses can lift the feet, shorten the top and shift the
    # silhouette. Fit the whole level to the same world bounds as the base.
    start, end = bounds(objects)
    tolerance = max(1e-7, max(high - low) * 1e-6)
    if (start - low).length <= tolerance and (end - high).length <= tolerance:
        return True
    scale = []
    for target, reduced in zip(high - low, end - start):
        if min(target, reduced) <= tolerance:
            # Preserve flat props. Never squash a solid or stretch a collapsed
            # axis back into a solid from floating point noise.
            if abs(target - reduced) > tolerance:
                return False
            scale.append(1.)
        else:
            scale.append(target / reduced)
    correction = Matrix.Diagonal((*scale, 1.))
    correction.translation = (low + high - correction @ (start + end)) * .5

    # Apply that same world correction in each mesh's local coordinates.
    # This keeps node transforms and off-centre pivots intact, even under
    # rotated parents. Shared geometry may need different local corrections.
    for obj in objects:
        world = obj.matrix_world
        try:
            local = world.inverted() @ correction @ world
        except ValueError:
            return False
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        obj.data.transform(local)
    return all((actual - expected).length <= tolerance
               for actual, expected in zip(bounds(objects), (low, high)))


def companions(source, folder, objects, settings, applied, skipped):
    low, high = bounds(objects)
    if settings.get('collision'):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(low + high) / 2)
        box = bpy.context.object
        box.name = box.data.name = 'Collision'
        box.scale = [max(.001, d) for d in high - low]
        bpy.context.view_layer.update()
        bake_origin(box)
        export(folder / 'collision.glb', selection=True)
        bpy.data.objects.remove(box, do_unlink=True)
        applied.add('collision')
    if settings.get('lods'):
        previous = triangles(objects)
        for level, ratio in enumerate((.5, .25), 1):
            if level == 2:
                objects = load(source)
            # UVs and hard normals can split a closed GLB into separate faces.
            # Keep the distance meshes connected while collapsing their edges.
            try:
                geometry(objects, {'weld': True}, set())
                reduce_meshes(objects, ratio)
                current = triangles(objects)
                valid = 0 < current < previous and align_lod(objects, low, high)
            except ValueError:
                # Invalid bounds or a mesh lost during welding.
                valid = False
            if not valid:
                if level == 2:
                    # Only reached after this worker created the first level.
                    (folder / 'lod1.glb').unlink()
                skipped.add('lods')
                return
            previous = current
            export(folder / f'lod{level}.glb')
        applied.add('lods')


def clean(source, output, options, report):
    settings = json.loads(options.read_text(encoding='utf-8'))
    extras = settings.get('lods') or settings.get('collision')
    protected = inspect_glb(source)
    if extras and (protected or settings['kind'] != 'prop'):
        raise ValueError('Companion files require a static prop.')
    if output.exists() or report.exists():
        raise FileExistsError('Use new output paths.')
    objects = load(source)
    before = after = stats(objects)
    applied, skipped = set(), set()
    if protected:
        # A Blender round trip can change skin bind matrices and morph ordering.
        shutil.copyfile(source, output)
        skipped.add('protected')
    elif extras:
        companions(source, output.parent, objects, settings, applied, skipped)
    else:
        geometry(objects, settings, applied)
        target = settings.get('triangles', 0)
        count = triangles(objects)
        if target and target < count:
            reduce_meshes(objects, target / count)
            current = triangles(objects)
            if current < count:
                applied.add('triangles')
            if current > target:
                skipped.add('triangles')
        place(objects, settings, applied, skipped)
        surfaces(objects, settings, applied)
        if 'eyes' in settings:
            # Only load the extra geometry for a reviewed static import.
            sys.path.insert(0, str(Path(__file__).resolve().parent))
            from head_eyes import FitError, replace_eyes
            try:
                if settings['kind'] != 'head':
                    raise FitError('Eye fitting requires a head.')
                parts = json.loads(options.with_name('eyes.json').read_text(encoding='utf-8'))
                replace_eyes(objects, bounds(objects), settings['eyes']['boxes'], parts)
            except FitError:
                report.write_text(json.dumps({'error': 'eyes'}), encoding='utf-8')
                return
            applied.add('eyes')
        after = stats(objects)
        if target and after['triangles'] > target:
            skipped.add('triangles')
        if not after['triangles']:
            raise ValueError('Empty result.')
        if applied:
            export(output, loose=not settings.get('loose'))
        else:
            after = before
            shutil.copyfile(source, output)
    report.write_text(json.dumps(dict(before=before, after=after, applied=sorted(applied),
                                     skipped=sorted(skipped)), allow_nan=False), encoding='utf-8')


if __name__ == '__main__':
    clean(*(Path(arg).resolve() for arg in sys.argv[sys.argv.index('--') + 1:]))
