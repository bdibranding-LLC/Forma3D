"""Fit the Portrait eye surfaces to two manually marked eye openings.

Projection is orthographic along glTF -Z (Blender +Y). Local coordinates
are in units of one eye width, centered on a box with positive Y up.
"""
from math import cos, pi, sin
from mathutils import Vector, geometry
from mathutils.bvhtree import BVHTree
import numpy as np
import bmesh
import bpy

from eye_lashes import add_lashes
from eye_detail import fit_disk, lid_fold, wet_surface


class FitError(ValueError):
    pass


def check(condition):
    if not condition:
        raise FitError('Use two unobstructed, front-facing openings in a dense head.')


def front_meshes(objects):
    # A linked duplicate must never acquire the cut of another instance.
    for obj in objects:
        if not obj.data.polygons:
            continue
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        mesh = obj.data
        check(len(mesh.loops) == 3 * len(mesh.polygons))
        xyz = np.empty((len(mesh.vertices), 3), np.float32)
        mesh.vertices.foreach_get('co', xyz.ravel())
        matrix = np.asarray(obj.matrix_world, dtype=np.float32)
        points = xyz @ matrix[:3, :3].T + matrix[:3, 3]
        points = points[:, [0, 2, 1]]
        points[:, 2] *= -1
        faces = np.empty((len(mesh.polygons), 3), np.int32)
        mesh.polygons.foreach_get('vertices', faces.ravel())
        yield mesh, points, faces


class SkinSampler:
    """Cache just one small color map. Blender's byte pixels are sRGB."""
    def __init__(self):
        self.image = self.data = None

    def read(self, img, u, v):
        w, h = img.size
        if self.image != img:
            self.image, self.data = img, None
            if w*h <= 4096**2:
                self.data = np.empty(4*w*h, np.float32)
                img.pixels.foreach_get(self.data)
        k = 4 * (int((v % 1) * h) * w + int((u % 1) * w))
        color = (self.data if self.data is not None else img.pixels)[k:k+3]
        if not img.is_float and img.colorspace_settings.name == 'sRGB':
            return [v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in color]
        return color


def front_patch(meshes, origin, width, height, skin):
    # Build a small ray-casting tree for the marked area only, before
    # touching either eye. Keep the original face numbers for UV sampling.
    vertices, triangles, sources = [], [], []
    for mesh, points, faces in meshes:
        close = ((abs(points[:, 0] - origin[0]) < .8 * width) &
                 (abs(points[:, 1] - origin[1]) < 1.4 * height * width))
        ids = np.flatnonzero(close[faces].any(axis=1))
        if not len(ids):
            continue
        selected = faces[ids]
        indices = np.unique(selected)
        local = (points[indices] - origin) / width
        triangles.extend(np.searchsorted(indices, selected) + len(vertices))
        vertices.extend(local)
        sources.extend((mesh, int(i)) for i in ids)
    check(len(triangles) >= 70)
    tree = BVHTree.FromPolygons(vertices, triangles, all_triangles=True)
    high = float(max(p[2] for p in vertices)) + 1

    def sample(x, y, tint=False):
        hit, _, face, _ = tree.ray_cast((x, y, high), (0, 0, -1))
        check(hit is not None)
        if not tint:
            return hit.z
        mesh, index = sources[face]
        poly = mesh.polygons[index]
        color = (.55, .26, .17)
        if mesh.materials:
            mat = mesh.materials[poly.material_index]
            if mat and mat.node_tree:
                shader = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
                if shader:
                    base = shader.inputs['Base Color']
                    color = base.default_value[:3]
                    if base.links and mesh.uv_layers.active:
                        node = base.links[0].from_node
                        if node.type == 'TEX_IMAGE' and node.image and node.image.has_data:
                            uv = mesh.uv_layers.active.data
                            coords = [Vector((*uv[j].uv, 0)) for j in poly.loop_indices]
                            u, v, _ = geometry.barycentric_transform(hit, *[Vector(vertices[j]) for j in triangles[face]], *coords)
                            color = skin.read(node.image, u, v)
        return hit.z, color
    return sample


def piece(name, points, colors, faces, roughness, uv=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=bool))
    attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='POINT')
    rgba = np.ones((len(points), 4), dtype=np.float32)
    rgba[:, :3] = np.reshape(colors, (-1, 3))
    attr.data.foreach_set('color', rgba.ravel())
    if uv is not None:
        layer = mesh.uv_layers.new()
        layer.data.foreach_set('uv', np.array(uv, np.float32).reshape(-1, 2)[np.ravel(faces)].ravel())
    mat = bpy.data.materials.new('Forma3D ' + name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = roughness
    node = tree.nodes.new('ShaderNodeVertexColor')
    node.layer_name = 'Color'
    tree.links.new(node.outputs[0], shader.inputs['Base Color'])
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def fit_eye(meshes, origin, width, height, side, records, remove, skin):
    sample = front_patch(meshes, origin, width, height, skin)
    center = np.median([sample(x, y*height) for x in (-.16, 0, .16) for y in (-.1, 0, .1)])
    # Reject openings that have no supporting surface or are too coarse to
    # bridge. Restrict removal to the front shell, clear of the back of the head.
    check(abs(center - sample(0, 0)) < .13)
    count = 0
    for mesh, points, faces in meshes:
        near = np.flatnonzero((abs(points[:, 0]-origin[0]) <= .622*width) &
                              (abs(points[:, 1]-origin[1]) <= .86*height*width))
        q = (points[near] - origin) / width
        vertical = np.where(q[:, 1] < 0, .802, .675)
        # Catch the last triangles of sculpted lashes past the outer
        # canthus, leaving the inner corner next to the nose undisturbed.
        horizontal = np.where(side*q[:, 0] > 0, .586, .55)
        radius = (q[:, 0]/horizontal)**2 + (q[:, 1]/(vertical*height))**2
        mask = np.zeros(len(points), bool)
        mask[near] = (radius < 1) & (q[:, 2] > center-.46) & (q[:, 2] < center+.52)
        ids = np.flatnonzero(mask[faces].any(axis=1))
        if len(ids):
            edge = (points[faces[ids]] - origin) / width
            extent = (edge[:, :, 0]/.69)**2 + (edge[:, :, 1]/(1.04*height))**2
            check(np.max(extent) < 1)
            check(np.max(abs(edge[:, :, 2]-center)) < .62)
            remove.setdefault(mesh, set()).update(ids.tolist())
            count += len(ids)
    check(count >= 40)

    name = 'Right' if side < 0 else 'Left'
    eye = records[name + ' eye']
    neutral = np.reshape(eye['positions'], (-1, 3))
    y0, y1 = np.min(neutral[:, 1]), np.max(neutral[:, 1])
    z0 = np.max(neutral[:, 2])
    def world(p):
        x, y, z = origin + p * width
        return Vector((x, -z, y))

    result = []
    globe = None
    for layer in ('eye', 'iris', 'pupil'):
        part = records[name + ' ' + layer]
        data = np.reshape(part['positions'], (-1, 3)).copy()
        data[:, 0] = (data[:, 0] - side*32) / 30
        data[:, 1] = ((data[:, 1] - y0)/(y1-y0)-.5) * height
        data[:, 2] = center + .031 + (data[:, 2]-z0)/30
        colors = np.array(part['colors'], dtype=float).reshape(-1, 3)
        if layer == 'eye':
            wet_surface(data, colors)
            globe = data
            # Both 73-point rims come from the exported Portrait aperture.
            rim = np.vstack((data[:73], data[-73:][::-1]))
        else:
            fit_disk(data, colors, globe, layer == 'pupil')
        result.append(piece(part['name'], [world(p) for p in data], colors,
                            np.reshape(part['indices'], (-1, 3)).tolist(), part['roughness'], part['uv']))

    # Blend the inside wet edge into the remaining skin. Do not project the
    # old eye texture onto the new margin. Read adjacent skin outside the cut.
    around = []
    for i in range(len(rim)):
        u = ((i if i < 73 else 145-i)+.5) / 73
        theta = pi * (1-u)
        x = .691 * side * cos(theta)
        y = ((-1.086 if i < 73 else .971)*sin(theta) + .062*cos(theta)**3) * height
        z, tint = sample(x, y, True)
        check(abs(z-center) < .6)
        around.append([x, y, z, *tint])
    outer = np.array(around)
    smooth = sum(np.roll(outer, s, axis=0) for s in range(-3, 4)) / 7
    outer[:, 2:] = smooth[:, 2:]
    # The inner corners are at x = -side * .5.
    check(np.sign(outer[0, 0]) == -side)
    vertices, colors, faces, normals = [], [], [], []
    n = len(rim)
    margins = []
    for j, (t, raised) in enumerate(((0,-.009), (.014,.008), (.073,.031), (.16,.043),
                                     (.29,.036), (.45,.02), (.6,.012), (.72,.009),
                                     (.81,.006), (.89,.003), (.96,.0004), (1,-.002))):
        for i, p in enumerate(rim):
            v = (1-t)*p + t*outer[i,:3]
            fold, pigment = lid_fold(j, i, n, p[0], side)
            v[2] += raised + fold
            if t >= .45:
                # Seat the outside skirt on the surviving surface. Extend
                # the cheek's shading normal through the overlap so the
                # opening doesn't leave a second hard rim at the cut.
                x, y = v[:2]
                depth = sample(x, y)
                # One stray spike on a sculpted lash can otherwise pull a
                # corner forward through the new skin.
                if abs(x) > .45:
                    depth = float(np.median([depth, sample(x-.016,y), sample(x+.016,y),
                                             sample(x,y-.016), sample(x,y+.016)]))
                v[2] = max(v[2], depth+raised) if t < .72 else depth+raised
                r = .026
                slope = Vector((sample(x-r,y)-sample(x+r,y), -2*r, sample(x,y-r)-sample(x,y+r)))
                normals.append((min(1, (t-.36)*2.3), slope.normalized()))
            else:
                normals.append((0, None))
            vertices.append(world(v))
            if j == 2:
                margins.append(vertices[-1-n].lerp(world(v), .68 if i >= 73 else .43))
            tint = outer[i,3:]
            warm = np.array([1, .57, .54]) if j < 3 else np.array([1, .92, .91])
            colors.append(tint * (t + (1-t)*warm) * (.68 if j < 2 else 1) * pigment)
            if j:
                a, b = (j-1)*n+i, (j-1)*n+(i+1)%n
                face = [a, a+n, b+n, b]
                faces.append(face if side == 1 else face[::-1])
    lids = piece(name+' lid margins', vertices, colors, faces, .69)
    shading = []
    for vertex, (weight, _) in zip(lids.data.vertices, normals):
        normal = vertex.normal
        if weight:
            row, index = divmod(vertex.index, n)
            smooth = sum((normals[row*n+(index+k)%n][1] for k in range(-3, 4)), Vector()).normalized()
            normal = normal.lerp(smooth, weight).normalized()
        shading.append(normal.copy())
    lids.data.normals_split_custom_set_from_vertices(shading)
    result.append(lids)
    result.append(add_lashes(side, margins[:73], margins[73:][::-1], width))
    return result


def replace_eyes(objects, bounds, boxes, parts):
    low, high = bounds
    dx, _, dy = high-low
    check(dx > 0 and dy > 0)
    meshes = list(front_meshes(objects))
    records = {part['name']:part for part in parts}
    added, remove, skin = [], {}, SkinSampler()
    for side, (left, top, right, bottom) in zip((-1, 1), boxes, strict=True):
        width, height = (right-left)*dx, (bottom-top)*dy
        check(width > 0 and height > 0 and 1.4 <= width/height <= 6)
        origin = np.array([low.x+(left+right)*.5*dx, high.z-(top+bottom)*.5*dy, -low.y])
        added.extend(fit_eye(meshes, origin, width, height/width, side, records, remove, skin))
    for mesh, ids in remove.items():
        bm = bmesh.new()
        try:
            bm.from_mesh(mesh)
            bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[bm.faces[i] for i in ids], context='FACES')
            bm.to_mesh(mesh)
            mesh.update()
        finally:
            bm.free()
    objects.extend(added)
    bpy.context.view_layer.update()
