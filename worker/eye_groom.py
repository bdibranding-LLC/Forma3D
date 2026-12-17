"""Tapered facial strands shared with the viewer, attached to the editable rig."""
import json
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

from clean_face import _OFFSET, _ROT
from face_sculpt import offset_mm
from head_surface import HEAD, _read, _unit
from proportion import proportion_mm
from upper_face import upper_mm


def _path(rows, settings, name, stubble, refit=False, matched=False):
    # The guide table uses 0.01 mm, Y-up, relative to eye height.
    p = rows[:, 2:].reshape(-1, 8, 3)[:, :, [0, 2, 1]] * [.01, -.01, .01]
    p[:, :, 2] += 1650.
    if refit:
        from mouth_corners import seat_ends
        seat_ends(p, matched, variation=rows[:, :1]*.01)
    points = p.reshape(-1, 3)
    if name == 'Mustache':
        delta = offset_mm(points, settings, lips_only=True).reshape(p.shape)
        length = -.74 if stubble else 0.
    elif name == 'Eyebrows':
        delta = offset_mm(points, settings).reshape(p.shape)
        length = 0.
    else:
        delta = proportion_mm(points, settings, ears=False).reshape(p.shape)
        delta += upper_mm(p[:, 0], settings)[:, None, :]
        length = settings.get('lashLength', 0)*.005
    return p + delta + (p-p[:, :1])*length


def _tubes(p, radii):
    # Parallel transport of a five-sided cross section along each strand.
    tangent = _unit(np.gradient(p, axis=1))
    axis = np.zeros_like(tangent)
    axis[:, 0, 2] = 1.
    side = np.zeros_like(axis)
    for i in range(8):
        direction = tangent[:, i]
        up = axis[:, max(i-1, 0)]
        side[:, i] = _unit(np.cross(direction, up))
        axis[:, i] = np.cross(side[:, i], direction)
    angle = np.arange(5)[:, None]*2.*np.pi/5.
    ring = np.cos(angle)*axis[:, :, None] + np.sin(angle)*side[:, :, None]
    radius = .001*radii[:, None]*(1.-.96*np.linspace(0., 1., 8)**1.65)
    pts = p[:, :, None] + ring*radius[:, :, None, None]
    index = np.arange(len(pts)*40).reshape(-1, 8, 5)[:, :-1]
    adj = np.roll(index, -1, axis=2)
    faces = np.stack([index, adj, adj+5, index+5], axis=-1).reshape(-1, 4)
    return ((pts.reshape(-1, 3)-_OFFSET) @ _ROT.T)*.001, faces


def _material(mesh, name, rows, color):
    mat = bpy.data.materials.new('Forma | '+name)
    mat.diffuse_color = (*color, 1.)
    mat.use_nodes = True
    tree = mat.node_tree
    rgb = np.ones((len(rows), 8, 5, 4), dtype='f4')
    gain = rows[:, 1, None]*.01 * np.linspace(.68, 1.1, 8)
    rgb[:, :, :, :3] = gain[:, :, None, None]*np.array(color)
    pigment = mesh.color_attributes.new('Strand color', 'FLOAT_COLOR', 'POINT')
    pigment.data.foreach_set('color', rgb.ravel())
    attr = tree.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = pigment.name
    shader = tree.nodes['Principled BSDF']
    attr.location = (shader.location.x-260., shader.location.y)
    tree.links.new(attr.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .66
    mesh.materials.append(mat)


def _expressions(ob, head, tree, triangles, basis, roots, coords):
    # Interpolate each surface expression at the closest point on the
    # sculpted head. One motion per strand keeps the free tip out of the lid.
    hits = [tree.find_nearest(tuple(r)) for r in roots]
    ix = triangles[[h[2] for h in hits]]
    v = basis[ix]
    p = np.array([list(h[0]) for h in hits])
    a, b = v[:, 1]-v[:, 0], v[:, 2]-v[:, 0]
    cross = np.cross(a, b)
    n = cross/np.maximum((cross*cross).sum(1, keepdims=True), 1e-25)
    u = (np.cross(p-v[:, 0], b)*n).sum(1)
    w = (np.cross(a, p-v[:, 0])*n).sum(1)
    weights = np.stack([1-u-w, u, w], axis=1)
    ob['Forma root clearance mm'] = float(max(h[3] for h in hits)*1000)
    source = head.shape_keys
    if not source:
        return
    ob.shape_key_add(name='Basis', from_mix=False)
    for key in source.key_blocks[1:]:
        change = _read(key.data, 'co')[ix]-v
        shift = np.sum(weights[:, :, None]*change, axis=1)
        if np.max(np.abs(shift)) < 1.e-7:
            continue
        pose = ob.shape_key_add(name=key.name, from_mix=False)
        pos = coords.reshape(-1, 40, 3) + shift[:, None]
        pose.data.foreach_set('co', pos.astype('f4').ravel())
        pose.slider_min, pose.slider_max = key.slider_min, key.slider_max
        driver = pose.driver_add('value').driver
        driver.type = 'AVERAGE'
        variable = driver.variables.new()
        variable.type = 'SINGLE_PROP'
        target = variable.targets[0]
        target.id_type = 'KEY'
        target.id = source
        target.data_path = key.path_from_id('value')


def add_face_hair(scene, settings, beard, mustache, dye, matched, linear):
    files = Path(__file__).resolve().parent
    eyes = json.loads((files / 'eye_guides.json').read_text())
    brows = linear(settings.get('browColor') or '#422c20', 'brow')
    lashes = linear(settings.get('lashColor') or '#281d18', 'lash')
    jobs = [('Eyebrows', eyes['brows'], settings.get('browDensity', 72), brows),
            ('Upper lashes', eyes['upper'], settings.get('lashDensity', 65), lashes),
            ('Lower lashes', eyes['lower'], settings.get('lashDensity', 65), lashes)]
    thickness = settings.get('mustacheThickness', 55)
    stubble = beard == 'stubble'
    if mustache and beard != 'shaved' and thickness:
        variants = json.loads((files / 'mustache_guides.json').read_text())
        key = 'mustache' + ('Bare' if stubble or dye is not None else '') + ('' if matched else 'Previous')
        jobs.append(('Mustache', variants[key], thickness*(.44 if stubble else 1.),
                     dye if dye is not None else linear('#54301b', 'mustache')))
    if not any(job[2] for job in jobs):
        return
    head = scene.objects[HEAD].data
    head.calc_loop_triangles()
    triangles = _read(head.loop_triangles, 'vertices', 3, 'i4')
    basis = _read(head.vertices, 'co').astype('f8')
    tree = BVHTree.FromPolygons(basis.tolist(), triangles.tolist(), all_triangles=True)
    for name, guides, density, tint in jobs:
        step = 1 if name == 'Mustache' else 2
        count = int(len(guides)*density/(100*step)+.5)*step
        if count <= 0:
            continue
        rows = np.asarray(guides[:count], dtype='f8')
        path = _path(rows, settings, name, stubble, name=='Mustache' and dye is None and not stubble, matched)
        width = .45+.01*thickness if name == 'Mustache' else 1.
        coords, faces = _tubes(path, rows[:, 0]*width)
        mesh = bpy.data.meshes.new('Forma | '+name)
        mesh.from_pydata(coords.tolist(), [], faces.tolist(), shade_flat=False)
        mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
        _material(mesh, name, rows, tint)
        ob = bpy.data.objects.new(mesh.name, mesh)
        scene.collection.objects.link(ob)
        ob['Forma strands'] = count
        group = ob.vertex_groups.new(name='DEF-spine.006')
        group.add(list(range(len(coords))), 1., 'REPLACE')
        ob.modifiers.new('Follow skull', 'ARMATURE').object = scene.objects['BodyRig']
        roots = (path[:, 0]-_OFFSET) @ _ROT.T*.001
        _expressions(ob, head, tree, triangles, basis, roots, coords)
        mesh.update()
    bpy.context.view_layer.update()
