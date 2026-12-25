"""Lighting, physical surface response and lens finishing for local Cycles shots."""
import math
import random

import bpy
from mathutils import Vector


def _lamp(scene, name, kind, xyz, energy, rgb, aim=None, size=3.):
    data = bpy.data.lights.new(name, kind)
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = xyz
    data.color, data.energy = rgb, energy
    if aim is not None:
        obj.rotation_euler = (Vector(aim) - obj.location).to_track_quat('-Z', 'Y').to_euler()
    if kind == 'AREA':
        data.shape, data.size = 'DISK', size
    if kind == 'POINT':
        data.shadow_soft_size = .075
    return obj


def _connect(tree, src, dest):
    tree.links.new(src, dest)


def _mix(tree, a, b, factor, blend='MULTIPLY'):
    n = tree.nodes.new('ShaderNodeMix')
    n.data_type, n.blend_type = 'RGBA', blend
    n.clamp_result = False
    for socket, value in zip((n.inputs[6], n.inputs[7], n.inputs[0]), (a, b, factor)):
        if hasattr(value, 'node'):
            _connect(tree, value, socket)
        else:
            socket.default_value = value
    return n.outputs[2]


def _optic_finish(scene, c, fps):
    if not c.get('enabled'):
        return
    scene.view_settings.exposure += c['ev']
    scene.render.use_compositing = True
    tree = bpy.data.node_groups.new('Forma film', 'CompositorNodeTree')
    scene.compositing_node_group = tree
    tree.interface.new_socket(name='Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    node = tree.nodes.new
    image = node('CompositorNodeRLayers').outputs['Image']
    if c['distortion']:
        lens = node('CompositorNodeLensdist')
        lens.inputs['Distortion'].default_value = c['distortion'] * .18
        lens.inputs['Fit'].default_value = True
        _connect(tree, image, lens.inputs['Image'])
        image = lens.outputs['Image']
    rgb = {'amber': (1.14, .99, .83, 1), 'blue': (.83, .98, 1.16, 1),
           'silver': (.92, .99, 1.02, 1)}.get(c['grade'])
    if rgb:
        if c['grade'] == 'silver':
            bw = node('CompositorNodeRGBToBW')
            _connect(tree, image, bw.inputs[0])
            image = _mix(tree, image, bw.outputs[0], .84, 'MIX')
        image = _mix(tree, image, rgb, 1.)
    coord = node('CompositorNodeImageCoordinates')
    _connect(tree, image, coord.inputs['Image'])
    if c['vignette']:
        radial = node('ShaderNodeVectorMath')
        radial.operation = 'DISTANCE'
        _connect(tree, coord.outputs['Normalized'], radial.inputs[0])
        radial.inputs[1].default_value = (.5, .5, 0.)
        mask = node('ShaderNodeMath')
        mask.operation = 'POWER'
        _connect(tree, radial.outputs['Value'], mask.inputs[0])
        mask.inputs[1].default_value = 2.
        image = _mix(tree, image, (1 - c['vignette'],) * 3 + (1,), mask.outputs[0])
    if c['grain']:
        noise = node('ShaderNodeTexNoise')
        noise.noise_dimensions = '4D'
        _connect(tree, coord.outputs['Pixel'], noise.inputs[0])
        noise.inputs['Scale'].default_value = .6321
        noise.inputs['Detail'].default_value = .4
        for frame in [0, max(1, scene.frame_end)]:
            noise.inputs['W'].default_value = 2.37 * frame
            noise.inputs['W'].keyframe_insert(data_path='default_value', frame=frame)
        image = _mix(tree, image, noise.outputs[0], .28 * c['grain'], 'OVERLAY')
    out = node('NodeGroupOutput')
    _connect(tree, image, out.inputs[0])
    for i, n in enumerate(tree.nodes):
        n.location = (i * 265, 0)


def _wet_materials(scene, a, fps):
    amount = a['amount']
    materials = {m for o in scene.objects if o.type == 'MESH' for m in o.data.materials if m}
    for mat in materials:
        name = mat.name.lower()
        glass = any(s in name for s in ('window', 'glass', 'windscreen'))
        ground = any(s in name for s in ('meadow', 'asphalt', 'pavement', 'concrete', 'ground', 'granite', 'soil', 'rock', 'road'))
        fabric = any(s in name for s in ('pants', 'trouser', 'cloth', 'denim', 'shirt', 'hoodie', 'jacket', 'leather', 'dress', 'fabric', 'jersey'))
        if not mat.node_tree or not (glass or ground or fabric):
            continue
        tree = mat.node_tree
        node = tree.nodes.new
        skin = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not skin:
            continue
        coords = node('ShaderNodeTexCoord')
        noise = node('ShaderNodeTexNoise')
        _connect(tree, coords.outputs['Object'] if not fabric else coords.outputs['Generated'], noise.inputs[0])
        noise.inputs['Scale'].default_value = 94 if glass else 1.45 if ground else 6.
        noise.inputs['Detail'].default_value = 3.
        ramp = node('ShaderNodeValToRGB')
        _connect(tree, noise.outputs['Fac'], ramp.inputs[0])
        lo, hi = ramp.color_ramp.elements
        lo.position, hi.position = (.6, .685) if glass else (.44, .56)
        if not glass:
            lo.color = (.16, .16, .16, 1.)
        water = node('ShaderNodeMath')
        water.operation = 'MULTIPLY'
        _connect(tree, ramp.outputs[0], water.inputs[0])
        for t in (0, .1, .3, .6, 1):
            water.inputs[1].default_value = 1 - math.exp(-3 * amount * t)
            water.inputs[1].keyframe_insert(data_path='default_value', frame=t * a['seconds'] * fps)
        for slot, factor in [('Base Color', .68 if ground else .5), ('Roughness', .12 if ground else .45)]:
            socket = skin.inputs[slot]
            source = socket.links[0].from_socket if socket.is_linked else socket.default_value
            if isinstance(source, float):
                source = (source, source, source, 1.)
            _connect(tree, _mix(tree, source, (factor, factor, factor, 1.), water.outputs[0]), socket)
        if glass or ground:
            _connect(tree, water.outputs[0], skin.inputs['Coat Weight'])
            skin.inputs['Coat Roughness'].default_value = .06
            skin.inputs['Coat IOR'].default_value = 1.333
        if glass:
            bump = node('ShaderNodeBump')
            bump.inputs['Distance'].default_value = .001
            _connect(tree, water.outputs[0], bump.inputs['Height'])
            _connect(tree, bump.outputs[0], skin.inputs['Normal'])


def _breeze(scene, speed, fps):
    """Use two looping, phase-shifted keys to bend the plants around fixed roots."""
    import numpy as np
    seen = set()
    for obj in scene.objects:
        if obj.type != 'MESH' or obj.data in seen or obj.data.shape_keys:
            continue
        mesh = obj.data
        if not mesh.uv_layers.active or not any(
                m and m.name.split('.')[0] in ('Firs', 'Forest grasses', 'Fern leaves', 'Canopy')
                for m in mesh.materials):
            continue
        seen.add(mesh)
        # The procedural vegetation encodes bend weights in the second UV
        # component. Blender reverses this component during glTF import.
        count = len(mesh.vertices)
        uv = np.empty((len(mesh.loops), 2), dtype=np.float32)
        indices = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.uv_layers.active.data.foreach_get('uv', uv.ravel())
        mesh.loops.foreach_get('vertex_index', indices)
        flex = np.zeros(count, dtype=np.float32)
        flex[indices] = np.clip(1 - uv[:, 1], 0., 1.)
        if not flex.any():
            continue
        base = np.empty((count, 3), dtype=np.float32)
        mesh.vertices.foreach_get('co', base.ravel())
        phase = base[:, 0] * 1.2 - base[:, 1] * 1.35
        obj.shape_key_add(name='Basis', from_mix=False)
        for name, fn, weight in [('Sway', np.cos, math.sin), ('Bend', np.sin, math.cos)]:
            key = obj.shape_key_add(name=name, from_mix=False)
            key.slider_min = -1.
            co = base.copy()
            delta = .006 * speed * flex * fn(phase)
            co[:, 0] += delta
            co[:, 1] -= .44 * delta
            key.data.foreach_set('co', co.ravel())
            for step in range(13):
                angle = math.tau * step / 12
                key.value = weight(angle)
                key.keyframe_insert(data_path='value', frame=angle * fps / 2.5)
        for layer in mesh.shape_keys.animation_data.action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for curve in bag.fcurves:
                        curve.modifiers.new('CYCLES')


def _air(scene, a, center, fps):
    # A finite scattering volume prevents an infinite opaque world background.
    if a['fog'] > 0:
        extent = 35
        mesh = bpy.data.meshes.new('Mist volume')
        mesh.from_pydata([(x*extent, y*extent, z*extent) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)],
                         [], [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6)])
        obj = bpy.data.objects.new('Forma mist', mesh)
        scene.collection.objects.link(obj)
        obj.location, obj.display_type = center, 'WIRE'
        mat = bpy.data.materials.new('Airborne moisture')
        mesh.materials.append(mat)
        mat.use_nodes = True
        tree = mat.node_tree
        tree.nodes.clear()
        volume = tree.nodes.new('ShaderNodeVolumeScatter')
        volume.inputs['Density'].default_value = .63 * a['fog']
        volume.inputs['Anisotropy'].default_value = .42
        _connect(tree, volume.outputs[0], tree.nodes.new('ShaderNodeOutputMaterial').inputs['Volume'])
    if a['weather'] == 'clear' or not a['amount']:
        return
    wet = a['weather'] == 'rain'
    if wet and a.get('response'):
        _wet_materials(scene, a, fps)
    rand = random.Random(137)
    points, faces = [], []
    height = 12
    for i in range(round(a['amount'] * 4800)):
        x, y, z = rand.uniform(-10, 10), rand.uniform(-10, 10), rand.uniform(0, height)
        r = (.0015 if wet else .012) * rand.uniform(.6, 1.3)
        h = .088 if wet else .023
        dx = -.009 if wet else 0
        j = len(points)
        points.extend([(x-r, y, z), (x+r, y, z), (x+dx, y, z+h), (x, y-r, z), (x, y+r, z)])
        faces.extend([(j, j+1, j+2), (j+3, j+4, j+2)])
    mesh = bpy.data.meshes.new('Rain streaks' if wet else 'Snowflakes')
    mesh.from_pydata(points, [], faces)
    mat = bpy.data.materials.new('Precipitation')
    mat.use_nodes = True
    mesh.materials.append(mat)
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (.8, .89, 1., 1.)
    bsdf.inputs['Alpha'].default_value = .34 if wet else .92
    period = height / (12 if wet else 1.65) * fps
    for index in (-1, 0, 1):
        obj = bpy.data.objects.new(mesh.name, mesh)
        scene.collection.objects.link(obj)
        obj.visible_shadow = False
        obj.cycles.use_motion_blur = False
        for n in range(2):
            obj.location = center + Vector((0, 0, height * (index - n)))
            obj.keyframe_insert(data_path='location', frame=period * n)
        for layer in obj.animation_data.action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for curve in bag.fcurves:
                        for key in curve.keyframe_points:
                            key.interpolation = 'LINEAR'
                        curve.modifiers.new('CYCLES')


def apply_look(scene, doc):
    a = doc.get('atmosphere') or {}
    fps = doc.get('fps', 24)
    center = Vector((0., 0., 1.))
    if doc.get('cameraViews'):
        x, y, z = doc['cameraViews'][0]['target']
        center = Vector((x, -z, y))
    world = scene.world = bpy.data.worlds.new('Forma sky')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = (.68, .78, .96, 1)
    bg.inputs[1].default_value = .36
    if not a.get('enabled') or not a['sky']:
        preset = doc.get('lighting', {}).get('preset')
        warm = preset in ('sunset', 'warm')
        _lamp(scene, 'Key', 'AREA', center + Vector((-2, -3, 3.5)), 510,
              (1., .74, .5) if warm else (1., .93, .86), center)
        _lamp(scene, 'Fill', 'AREA', center + Vector((3, -2, .8)), 120, (.75, .86, 1.), center)
        _lamp(scene, 'Rim', 'AREA', center + Vector((1, 2, 2)), 320, (.85, .92, 1.), center, 2.)
    else:
        sun = _lamp(scene, 'Sun', 'SUN', (0, 0, 8), 2, (1, .93, .8))
        sun.data.angle = .009 + a['clouds'] * .32
        count = 96 if a['animate'] else 0
        for i in range(count + 1):
            u = i / max(1, count)
            hour = a['hour'] + u * ((a['endHour'] - a['hour']) % 24 or 24)
            angle = math.pi * (hour - 6) / 12
            day = max(0., min(1., 2 * math.sin(angle) + .23))
            gold = 1 - min(1., abs(math.sin(angle)) * 2.9)
            sun.rotation_euler = Vector((-math.cos(angle), -.36, -math.sin(angle))).to_track_quat('-Z', 'Y').to_euler('XYZ', sun.rotation_euler)
            sun.data.energy = (4.4 - 3.3 * a['clouds']) * day
            sun.data.color = (1., .94 - .52 * gold, .82 - .66 * gold)
            bg.inputs[1].default_value = .018 + .75 * day
            if count:
                frame = fps * a['seconds'] * u
                sun.keyframe_insert(data_path='rotation_euler', frame=frame)
                for key in ('color', 'energy'):
                    sun.data.keyframe_insert(data_path=key, frame=frame)
                bg.inputs[1].keyframe_insert(data_path='default_value', frame=frame)
    if a.get('enabled'):
        for light in a['lights']:
            rgb = tuple((int(light['color'][i:i+2], 16)/255) ** 2.2 for i in (1, 3, 5))
            bulb = _lamp(scene, 'Practical', 'POINT', (0, 0, 0), 0, rgb)
            bulb.data.shadow_soft_size = light.get('radius', .075)
            for step in range(2 if light['moving'] else 1):
                x, y, z = light['end' if step else 'position']
                bulb.location = (x, -z, y)
                bulb.data.energy = light['endPower' if step else 'power'] * 4 * math.pi
                if light['moving']:
                    frame = step * fps * a['seconds']
                    bulb.keyframe_insert(data_path='location', frame=frame)
                    bulb.data.keyframe_insert(data_path='energy', frame=frame)
        if a.get('response') and a.get('breeze'):
            _breeze(scene, a['breeze'], fps)
        _air(scene, a, center, fps)
    _optic_finish(scene, a.get('cinema') or {}, fps)
    scene.frame_set(scene.frame_current)
