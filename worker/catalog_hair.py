"""Fit staged hair selections to the Brandon studio without changing the head mesh.

Coordinates are Blender rest-space metres. All fitting operations are per strand so
the same strand produces the same silhouette in the sampled viewer and full file.
"""
import json
import os
from pathlib import Path
import re
import time

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

APP = Path(os.environ.get('FORMA_LIBRARY', Path(__file__).resolve().parents[1]))
HEAD = 'Brandon | unified head and neck'
SKULL = 'DEF-spine.006'
BUILTINS = {'7639e2345883a720': 1, 'dad885c62fa83e03': 2}
SLOT = 5  # One external selection per exported scene. Keep the original four switches.


def smooth(x):
    x = np.clip(x, 0., 1.)
    return x*x*(3.-2.*x)


def apply_matrix(m, array):
    matrix = np.asarray(m, dtype='f4')
    return array @ matrix[:3, :3].T + matrix[:3, 3]


def scalp_surface(head):
    """Restrict root placement to crown, temples and nape, excluding ears and face."""
    mesh = head.data
    coords = np.empty((len(mesh.vertices), 3), 'f4')
    mesh.vertices.foreach_get('co', coords.ravel())
    points = apply_matrix(head.matrix_world, coords)
    mesh.calc_loop_triangles()
    triangles = np.empty((len(mesh.loop_triangles), 3), 'i4')
    mesh.loop_triangles.foreach_get('vertices', triangles.ravel())
    centroids = points[triangles].mean(axis=1)
    x, y, z = centroids.T
    radial = np.abs(x + .0074)
    angle = np.degrees(np.arctan2(radial, -y - .0078))
    lower = np.interp(angle, [0, 35, 55, 66, 77, 89, 101, 117, 140, 180],
                      [1.689, 1.681, 1.657, 1.631, 1.621, 1.656, 1.656, 1.602, 1.57, 1.56])
    pinna = (radial > .075) & (z < 1.68) & (y > -.041) & (y < .039)
    triangles = triangles[(z >= lower) & ~pinna]
    if not len(triangles):
        raise ValueError('Could not locate the rest scalp on the studio head.')
    return BVHTree.FromPolygons(points.tolist(), triangles.tolist(), all_triangles=True)


def arc_lengths(points):
    arc = np.zeros(points.shape[:2], 'f4')
    arc[:, 1:] = np.cumsum(np.linalg.norm(np.diff(points, axis=1), axis=2), axis=1)
    return arc


def forward_locks(points):
    x, y, z = points.transpose(2, 0, 1)
    index = np.arange(len(points)), np.argmin(np.abs(z - 1.57), axis=1)
    return ((y[index] < -.027) & (np.abs(x[index] + .007) > .050))[:, None]


def clear_jersey(points, arc):
    """Keep long ends on their side of the fitted studio shirt, blending past the collar."""
    if points[:, :, 2].min() >= 1.55:
        return
    x, y, z = points.transpose(2, 0, 1)
    front = forward_locks(points)
    side = np.where(front, -1., 1.).astype('f4')
    # Millimetre cross sections of the Brandon studio shirt (local-v46/long_groom.py).
    levels = [1230,1290,1320,1360,1380,1400,1420,1440,1460,1480,1500,1520,1540,1570]
    def limit(a, b, c):
        near, mid, far = [np.interp(z*1000, levels, row) for row in (a, b, c)]
        radius = np.abs(x)*1000
        return (near + (mid-near)*np.clip((radius-66)/34, 0, 1)
                + (far-mid)*np.clip((radius-100)/40, 0, 1)) * .001
    chest = limit([162,163,162,156,150,142,129,113,96,70,45,19,6,0],
                  [153,156,156,151,143,132,119,103,82,54,30,0,0,0],
                  [117,129,135,131,125,118,104,89,76,61,32,0,0,0])
    back = limit([104,110,112,114,113,112,108,102,96,96,95,89,59,52],
                 [95,100,103,107,107,107,103,95,87,78,69,62,25,10],
                 [61,77,81,89,92,93,90,84,76,61,43,0,0,0])
    amount = np.where(front, chest, back) + .008 - side*y
    fade = smooth((1.55-z)/.074)*smooth(arc/.085)*smooth((.237-np.abs(x))/.075)
    y += side*fade*(.5*(amount+np.sqrt(amount*amount+.000064))+.08*np.maximum(amount, 0))


def make_fitter(scene):
    """Build one reusable scalp BVH. Return a function taking N×K×3 rest points."""
    rig = scene.objects['BodyRig']
    prev_pose, prev_frame = rig.data.pose_position, scene.frame_current
    try:
        rig.data.pose_position = 'REST'
        scene.frame_set(1)
        bpy.context.view_layer.update()
        tree = scalp_surface(scene.objects[HEAD])
    finally:
        rig.data.pose_position = prev_pose
        scene.frame_set(prev_frame)
        bpy.context.view_layer.update()

    def fit(points):
        q = np.array(points, dtype='f4', order='C', copy=True)
        if q.ndim != 3 or q.shape[2] != 3 or q.shape[1] < 2 or not np.isfinite(q).all():
            raise ValueError('Expected finite N × K × 3 strand positions in metres.')
        # Preserve lock shapes away from the scalp. Very short fibers move as a unit.
        for start in range(0, len(q), 4096):
            locks = q[start:start+4096]
            arc = arc_lengths(locks)
            corrections = np.empty_like(locks[:, 0])
            for index, root in enumerate(locks[:, 0].tolist()):
                nearest, normal, _, _ = tree.find_nearest(Vector(root))
                if nearest is None:
                    raise ValueError('A strand root could not be fitted to the scalp.')
                if normal.dot(nearest - Vector((-.0074,-.0078,1.663))) < 0:
                    normal.negate()
                corrections[index] = nearest - normal*.00013
            corrections -= locks[:, 0]
            influence = 1. - smooth((arc-.012)/.07)
            locks += corrections[:, None, :] * influence[:, :, None]
            clear_jersey(locks, arc)
        return q
    return fit


def fiber_tint(points, piece_id):
    """Deterministic chestnut pigment and silver fibers, linear RGBA per curve."""
    roots = np.rint(points[:, 0] * 100000).astype('i8')
    key = (roots[:, 0]*73856093 ^ roots[:, 1]*19349663 ^ roots[:, 2]*83492791
           ^ (int(piece_id, 16) & 0x7fffffff))
    x, y, z = points[:, 0].T
    stripe = .21*np.sin(270*x+41*z) + .23*np.cos(170*y-170*x) + .185*np.sin(340*z+48*y)
    silver = ((key >> 6) & 1023)/1024. < (.055 + .05*smooth((np.abs(x+.007)-.04)/.033))
    intensity = np.exp(stripe + ((key & 63)/63.-.5)*1.38)
    tint = np.ones((len(points), 4), 'f4')
    tint[:, :3] = np.minimum(.55, intensity[:, None]*np.where(
        silver[:, None], [.253,.209,.171], [.075,.037,.019]))
    return tint


def drape_weights(points):
    x, _, z = points.transpose(2, 0, 1)
    # The first point of every strand must stay attached even for low nape roots.
    falloff = smooth(arc_lengths(points)/.070)
    chest = smooth((1.593-z)/.157)*falloff
    flex = smooth((1.505-z)/.235)*(.93+.07*np.sin(x*110.))*falloff
    tip = np.stack([flex, np.where(forward_locks(points), -flex, flex), flex*.82], axis=2)
    return chest, tip


def pose_points(scene, points):
    """Evaluate the same skull, upper back and damped-tip transforms as the node group."""
    rig = scene.objects['BodyRig']
    carrier = rig.matrix_world @ rig.pose.bones[SKULL].matrix @ rig.data.bones[SKULL].matrix_local.inverted() @ rig.matrix_world.inverted()
    skull = apply_matrix(carrier, points)
    if points[:, :, 2].min() >= 1.593:
        return skull
    chest, tip = drape_weights(points)
    shoulder = apply_matrix(scene.objects['Brandon | Upper back anchor'].matrix_world, points)
    sway = np.asarray(scene.objects['Brandon | Hair follow-through'].matrix_world.translation, 'f4')
    return skull + (shoulder-skull)*chest[:, :, None] + (tip*sway) @ np.asarray(carrier, 'f4')[:3,:3].T


def find_style(root):
    """Allow only known catalog ids; paths and mesh names never come from the job."""
    if not isinstance(root, str) or not re.fullmatch('[0-9a-f]{16}', root):
        raise ValueError('Expected a 16-digit catalog hairstyle id.')
    catalog = json.loads((APP / 'public' / 'hair' / 'catalog.json').read_text(encoding='utf-8-sig'))
    row = next((entry for entry in catalog['styles'] if entry['root'] == root), None)
    if not row or not row['pieces']:
        raise ValueError('This hairstyle has no local curves.')
    return row


def fitted_pieces(scene, row, full=True):
    from hair_source import pieces_for
    fit = make_fitter(scene)
    for piece_id, points, radius in pieces_for(APP, row, full=full):
        fitted = fit(points)
        # Match the studio widths while retaining the piece's relative taper and
        # any intentionally zero-width tips. Thin line-work stays thin.
        positive = radius[0][radius[0] > 0]
        representative = np.percentile(positive, 80)
        gain = min(.000061 / representative, 1.4)
        taper = 1. - .75*smooth((np.linspace(0.,1.,points.shape[1],dtype='f4')-.78)/.22)
        width = np.minimum(.000095, radius*np.float32(gain)*taper[None, :])
        yield piece_id, fitted, width, fiber_tint(fitted, piece_id)


def put_attribute(cv, name, kind, domain, field, values):
    attr = cv.attributes.get(name) or cv.attributes.new(name,kind,domain)
    attr.data.foreach_set(field, np.ascontiguousarray(values, dtype='f4').ravel())


def curve_object(collection, material, piece_id, points, width, colors):
    count, knots, _ = points.shape
    curves = bpy.data.hair_curves.new('Forma fibers | ' + piece_id)
    curves.add_curves([knots]*count)
    put_attribute(curves,'position','FLOAT_VECTOR','POINT','vector',points)
    put_attribute(curves,'radius','FLOAT','POINT','value',width)
    put_attribute(curves,'FiberTint','FLOAT_COLOR','CURVE','color',colors)
    curves.materials.append(material)
    obj = bpy.data.objects.new('Forma hair | ' + piece_id, curves)
    collection.objects.link(obj)
    obj['Catalog piece'] = piece_id
    return obj


def switch_driver(obj, scene, slot):
    for prop in ('hide_render', 'hide_viewport'):
        drv = obj.driver_add(prop).driver
        drv.type = 'SCRIPTED'
        var = drv.variables.new()
        var.name, var.type = 'choice', 'SINGLE_PROP'
        var.targets[0].id_type = 'SCENE'
        var.targets[0].id = scene
        var.targets[0].data_path = '["Hair style"]'
        drv.expression = 'choice != ' + str(slot)


def collection_for(scene, row):
    collection = bpy.data.collections.new('Forma hair | ' + row['label'])
    scene.collection.children.link(collection)
    collection['Catalog root'] = row['root']
    collection['Fit note'] = 'Check scalp and shoulder clearance in motion.'
    return collection


def install(scene, row, full=True):
    """Append one selected groom to the four existing studio options, then activate it."""
    rig = scene.objects['BodyRig']
    previous = rig.data.pose_position, scene.frame_current
    rig.data.pose_position = 'REST'
    scene.frame_set(1)
    bpy.context.view_layer.update()
    collection = collection_for(scene, row)
    ref = scene.objects['Brandon | long front']
    material = ref.data.materials[0]
    drape = ref.modifiers['Drape over shoulders'].node_group
    bone = rig.data.bones[SKULL]
    rest = bone.matrix_local.copy()
    rest.translation = bone.tail_local
    inverse = (rig.matrix_world @ rest).inverted()
    objects = []
    start = time.monotonic()
    try:
        for key, points, width, tint in fitted_pieces(scene, row, full):
            obj = curve_object(collection, material, key, points, width, tint)
            obj.parent, obj.parent_type, obj.parent_bone = rig, 'BONE', SKULL
            obj.matrix_parent_inverse = inverse
            obj.matrix_basis = Matrix.Identity(4)
            if np.min(points[:, :, 2]) < 1.593:
                chest, tip = drape_weights(points)
                put_attribute(obj.data,'ChestInfluence','FLOAT','POINT','value',chest)
                put_attribute(obj.data,'TipFlex','FLOAT_VECTOR','POINT','vector',tip)
                obj.modifiers.new('Drape over shoulders','NODES').node_group = drape
            switch_driver(obj, scene, SLOT)
            objects.append(obj)
        if not objects:
            raise ValueError('No curves were installed.')
        scene.id_properties_ui('Hair style').update(
            min=0, max=SLOT, soft_min=0, soft_max=SLOT, default=SLOT,
            description='0 Bald, 1 Swept, 2 Wavy, 3 Studio long, 4 Short, 5 ' + row['label'])
        scene['Hair style'] = SLOT
        scene['Forma hair root'] = row['root']
        scene['Forma hair label'] = row['label']
        scene.update_tag()
    finally:
        rig.data.pose_position = previous[0]
        scene.frame_set(previous[1])
        bpy.context.view_layer.update()
    count = sum(len(ob.data.curves) for ob in objects)
    print('FORMA HAIR', row['root'], count, 'strands in', round(time.monotonic()-start, 2), 'seconds', flush=True)
    if any(o.hide_render or o.hide_viewport or not o.visible_get() for o in objects):
        raise RuntimeError('The selected groom could not be made visible.')
    return objects


def studio_alignment(scene):
    """Map the original frame-1 studio to the centered preview basis, in Z-up."""
    scene.objects['BodyRig'].data.pose_position = 'POSE'
    scene.frame_set(1)
    bpy.context.view_layer.update()
    # Same reference as blender/export_catalog_hair.py:align. Transform the
    # frame-1 studio into the centered viewport basis, expressed here as Z-up.
    eyes = []
    graph = bpy.context.evaluated_depsgraph_get()
    for key in ('Eye_R', 'Eye_L'):
        ob = scene.objects[key].evaluated_get(graph)
        coords = np.empty((len(ob.data.vertices),3), 'f4')
        ob.data.vertices.foreach_get('co',coords.ravel())
        matrix = np.asarray(ob.matrix_world)
        eyes.append((coords @ matrix[:3,:3].T + matrix[:3,3]).mean(axis=0))
    center = np.mean(eyes, axis=0)
    center[1] += .075
    center[2] = 0
    right = eyes[1] - eyes[0]
    right[2] = 0
    right /= np.linalg.norm(right)
    up = np.array([0.,0.,1.])
    axes = np.stack([right, np.cross(up,right), up])
    return np.column_stack((axes, -axes @ center))


def standalone_parts(source, row):
    """Fit in a read-only copy of v48. Retain only arrays, not its rig or scene."""
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    aligned = studio_alignment(scene)
    material_name = scene.objects['Brandon | long front'].data.materials[0].name
    pieces = []
    for key, points, width, tint in fitted_pieces(scene,row,full=True):
        local = apply_matrix(aligned, pose_points(scene, points))
        pieces.append((key, local, width, tint))
    return material_name, pieces


def standalone(source, row, matrix):
    """Create a clean assembly containing an editable, static full-density groom."""
    name, pieces = standalone_parts(source, row)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    with bpy.data.libraries.load(str(source), link=False) as (_, payload):
        payload.materials = [name]
    material = payload.materials[0]
    group = collection_for(scene, row)
    root = bpy.data.objects.new('Forma | ' + row['label'], None)
    scene.collection.objects.link(root)
    root.empty_display_size = .05
    root.matrix_world = matrix
    objects = []
    for piece in pieces:
        obj = curve_object(group, material, *piece)
        obj.parent = root
        objects.append(obj)
    if not objects:
        raise ValueError('No standalone hair curves were created.')
    bpy.context.view_layer.update()
    return scene, objects
