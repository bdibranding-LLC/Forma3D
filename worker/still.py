"""Render the 3D viewport camera with the original Blender meshes and hair."""
import math
import os
from pathlib import Path
import tempfile

import bpy
from mathutils import Matrix, Quaternion, Vector
from render_devices import select as enable_gpu

# Positions in camera right, up, backward coordinates relative to the subject.
# Power follows the square of the scene scale. Units are meters and watts.
LIGHTS = {
    'photo': [
        ((-1.50, 1.65, 1.15), (.94, 1.48), 73., (1., .90, .81)),
        ((1.35, .32, 1.55), (1.6, 1.9), 15., (.74, .84, 1.)),
        ((1.40, .40, -1.08), (.48, 1.68), 31., (.66, .81, 1.)),
        ((-.46, .50, 1.72), (.29, .22), 3.4, (1., .97, .92)),
    ],
    'studio': [
        ((-1.32, 1.30, 1.45), 1.2, 62., (1., .86, .76)),
        ((1.28, .40, 1.16), 1.6, 16., (.72, .84, 1.)),
        ((.60, 1.05, -1.16), 1.05, 40., (.68, .82, 1.)),
        ((-.15, .30, 1.30), .34, 2., (1., .97, .93)),
    ],
    'daylight': [
        ((-.92, 1.8, 1.24), 2.0, 85., (1., .95, .84)),
        ((1.25, .28, 1.45), 2.4, 32., (.80, .90, 1.)),
        ((.26, 1.45, -1.55), 1.5, 42., (.86, .94, 1.)),
    ],
    'dramatic': [
        ((-1.52, .92, .86), .94, 70., (1., .61, .38)),
        ((.68, .08, 1.55), 1.45, 8., (.48, .68, 1.)),
        ((1.16, .65, -.79), .74, 60., (.26, .55, 1.)),
        ((-.24, .66, -1.55), .68, 20., (1., .55, .25)),
    ],
}

# Diffuse skylight, backdrop center and edge, all in linear RGB.
PALETTES = {
    'photo': ((.119, .127, .14), (.179, .165, .154), (.041, .049, .066)),
    'studio': ((.095, .105, .12), (.080, .126, .175), (.028, .044, .068)),
    'daylight': ((.22, .25, .31), (.30, .42, .57), (.095, .155, .22)),
    'dramatic': ((.027, .036, .05), (.047, .076, .12), (.009, .012, .022)),
}


def studio_transform(scene, pose='a'):
    """Pose the in-memory rig and map the body-centered camera to Blender."""
    from display_pose import apply_display_pose
    from pose_alignment import capture, aligned_pose, VIEW
    before = capture(scene)
    apply_display_pose(scene, pose)
    alignment, _ = aligned_pose(scene, before)
    # light_scene and add_part already handle glTF Y-up to Blender Z-up.
    return Matrix(alignment.tolist()).to_4x4().inverted() @ Matrix(VIEW.tolist())


def camera_for(scene, spec, basis, scale, *, name='Forma | 3D view', activate=True):
    cam = spec['camera']
    x, y, z, w = cam['quaternion']
    matrix = Matrix.Translation(Vector(cam['position'])) @ Quaternion((w, x, y, z)).normalized().to_matrix().to_4x4()
    data = bpy.data.cameras.new(name)
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    obj.matrix_world = basis @ matrix
    data.type = 'PERSP'
    data.sensor_fit = 'VERTICAL'
    data.sensor_height = 24.
    data.lens = .5 * data.sensor_height / math.tan(math.radians(cam['fov']) / 2)
    data.clip_start, data.clip_end = .0001 * scale, 1000. * scale
    data.dof.use_dof = False
    if activate:
        for marker in scene.timeline_markers:
            marker.camera = None
        scene.camera = obj
    return obj


def saved_cameras(scene, views):
    """Render dimensions belong to a Blender scene, not a camera. Each
    framed view shares the original objects while keeping its own output gate.
    """
    basis = Matrix.Rotation(math.pi / 2, 4, 'X')
    cameras = []
    for view in views:
        distance = (Vector(view['position']) - Vector(view['target'])).length
        camera = camera_for(scene, {'camera': view}, basis, distance, name=view['name'], activate=False)
        camera['Forma camera id'] = view['id']
        camera['Forma name'] = view['name']
        camera['Forma width'] = view['width']
        camera['Forma height'] = view['height']
        cameras.append(camera)
    for view, camera in zip(views, cameras):
        shot = scene.copy()
        shot.use_fake_user = True  # Keep the shot even when no window displays it.
        shot.name = view['name']
        shot.camera = camera
        settings = shot.render
        settings.resolution_x, settings.resolution_y = view['width'], view['height']
        settings.resolution_percentage = 100
        settings.pixel_aspect_x = settings.pixel_aspect_y = 1.


def backdrop(tree, preset):
    _, center, edge = PALETTES[preset]
    node = tree.nodes.new
    link = tree.links.new
    coords = node('ShaderNodeTexCoord')
    distance = node('ShaderNodeVectorMath')
    distance.operation = 'DISTANCE'
    link(coords.outputs['Window'], distance.inputs[0])
    distance.inputs[1].default_value = (.5, .54, 0.)
    gradient = node('ShaderNodeValToRGB')
    ramp = gradient.color_ramp
    ramp.interpolation = 'EASE'
    ramp.elements[0].color = (*center, 1.)
    ramp.elements[1].color = (*edge, 1.)
    ramp.elements[1].position = .77
    link(distance.outputs['Value'], gradient.inputs[0])
    return gradient.outputs[0]


def studio_world(scene, preset):
    """Separate diffuse skylight from the seamless camera background."""
    scene.world = world = bpy.data.worlds.new('Forma | ' + preset)
    tree = world.node_tree
    tree.nodes.clear()
    node = tree.nodes.new
    link = tree.links.new
    light = node('ShaderNodeBackground')
    light.inputs[0].default_value = (*PALETTES[preset][0], 1.)
    background = node('ShaderNodeBackground')
    link(backdrop(tree, preset), background.inputs[0])
    mix = node('ShaderNodeMixShader')
    link(node('ShaderNodeLightPath').outputs['Is Camera Ray'], mix.inputs[0])
    link(light.outputs[0], mix.inputs[1])
    link(background.outputs[0], mix.inputs[2])
    link(mix.outputs[0], node('ShaderNodeOutputWorld').inputs['Surface'])


def shadow_plane(scene, floor, size, preset):
    """Match the world exactly, darkened only by nearby geometry underfoot."""
    plane = bpy.data.meshes.new('Forma | Ground')
    plane.from_pydata([(x*size, y*size, 0) for x, y in [(-1,-1),(1,-1),(1,1),(-1,1)]], [], [(0,1,2,3)])
    obj = bpy.data.objects.new(plane.name, plane)
    scene.collection.objects.link(obj)
    obj.location = floor
    obj.visible_diffuse = obj.visible_glossy = obj.visible_transmission = False
    obj.visible_volume_scatter = obj.visible_shadow = False
    material = bpy.data.materials.new('Forma | Ground contact')
    material.cycles.emission_sampling = 'NONE'
    plane.materials.append(material)
    tree = material.node_tree
    tree.nodes.clear()
    node, link = tree.nodes.new, tree.links.new
    ao = node('ShaderNodeAmbientOcclusion')
    ao.inputs['Distance'].default_value = .36
    ao.samples = 5
    power = node('ShaderNodeMath')
    power.operation = 'POWER'
    power.inputs[1].default_value = 3.0
    link(ao.outputs['AO'], power.inputs[0])
    emission = node('ShaderNodeEmission')
    link(backdrop(tree, preset), emission.inputs[0])
    link(power.outputs[0], emission.inputs[1])
    link(emission.outputs[0], node('ShaderNodeOutputMaterial').inputs[0])


def bounds(meshes):
    corners = [obj.matrix_world @ Vector(v) for obj in meshes for v in obj.bound_box]
    lo, hi = Vector(map(min, zip(*corners))), Vector(map(max, zip(*corners)))
    return (lo + hi) * .5, max(.001, (hi - lo).length * .5), lo.z


def light_scene(scene, spec, alignment, meshes):
    # Blender cameras and Three.js cameras both look along local -Z.
    basis = Matrix.Rotation(math.pi / 2, 4, 'X')
    if alignment is not None:
        basis = alignment @ basis
        scene.objects['Studio | backdrop'].hide_render = True
        for obj in scene.objects:
            if obj.type == 'CURVE' and obj.name.startswith('Meshy '):
                obj.hide_render = True
        center = basis @ Vector((0., 1.27, 0.))
        scale = 1.
        floor = bounds([scene.objects[key] for key in ('Shoe_L', 'Shoe_R')])[2]
    else:
        center, scale, floor = bounds(meshes)
    for obj in scene.objects:
        if obj.type == 'LIGHT':
            obj.hide_render = True
    cam = camera_for(scene, spec, basis, scale)
    studio_world(scene, spec['preset'])
    if spec['preset'] == 'photo':
        # Light the subject the user framed. A face can be almost a metre
        # above the centre of a standing character. Ignore distant pan targets.
        focus = basis @ Vector(spec['camera']['target'])
        if (focus - center).length <= 1.18 * scale:
            center = focus
    rotation = cam.matrix_world.to_3x3()
    for i, (offset, width, power, color) in enumerate(LIGHTS[spec['preset']]):
        data = bpy.data.lights.new('Forma | Softbox ' + str(i+1), 'AREA')
        if isinstance(width, tuple):
            data.shape = 'RECTANGLE'
            data.size, data.size_y = width[0] * scale, width[1] * scale
        else:
            data.shape, data.size = 'DISK', width * scale
        data.energy, data.color = power * scale**2, color
        obj = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(obj)
        obj.location = center + (rotation @ Vector(offset)) * scale
        obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
    if cam.location.z > floor + .01 * scale and alignment is not None:
        shadow_plane(scene, (center.x, center.y, floor - .001), .95 * scale, spec['preset'])
    bpy.context.view_layer.update()


def configure(scene, spec):
    settings = scene.render
    settings.engine = 'CYCLES'
    settings.resolution_x, settings.resolution_y = spec['width'], spec['height']
    settings.resolution_percentage = 100
    settings.pixel_aspect_x = settings.pixel_aspect_y = 1.
    settings.image_settings.media_type = 'IMAGE'
    settings.image_settings.file_format = 'PNG'
    settings.image_settings.color_mode = 'RGB'
    settings.image_settings.color_depth = '8'
    settings.image_settings.compression = 35
    settings.film_transparent = False
    settings.use_border = settings.use_compositing = settings.use_sequencer = False
    settings.use_motion_blur = settings.use_simplify = False
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = spec['exposure']
    scene.view_settings.gamma = 1.
    scene.view_settings.use_curve_mapping = False
    engine = enable_gpu(scene)
    gpu = engine != 'CPU'
    final = spec['quality'] == 'final'
    c = scene.cycles
    c.samples = (72 if final else 24) if gpu else (32 if final else 8)
    if spec['preset'] == 'photo':
        c.samples *= 2
    c.use_adaptive_sampling = True
    c.adaptive_threshold = .014 if final else .045
    if spec['preset'] == 'photo':
        c.adaptive_threshold *= .65
    c.adaptive_min_samples = 8 if final else 4
    c.max_bounces = 6 if final else 4
    c.diffuse_bounces = c.glossy_bounces = 2
    c.transparent_max_bounces = 8
    c.use_denoising = True
    c.denoiser = 'OPENIMAGEDENOISE'
    print('FORMA_RENDER', engine, settings.resolution_x, settings.resolution_y, c.samples, flush=True)


def render(scene, spec, alignment, meshes, output):
    print('FORMA_STAGE lighting', flush=True)
    configure(scene, spec)
    light_scene(scene, spec, alignment, meshes)
    fd, name = tempfile.mkstemp(dir=os.environ.get('FORMA_RENDER_TEMP') or output.parent,
                               prefix='.forma-', suffix='.png')
    os.close(fd)
    staged = Path(name)
    scene.render.filepath = str(staged)
    try:
        print('FORMA_STAGE sampling', flush=True)
        try:
            result = bpy.ops.render.render(write_still=True)
        except RuntimeError:
            if scene.cycles.device != 'GPU' or os.environ.get('FORMA_DEVICE', 'auto') != 'auto':
                raise
            print('FORMA_RENDER GPU failed, retrying on CPU', flush=True)
            scene.cycles.device = 'CPU'
            scene.cycles.denoiser = 'OPENIMAGEDENOISE'
            scene.cycles.samples //= 2
            result = bpy.ops.render.render(write_still=True)
        if 'FINISHED' not in result or not staged.stat().st_size:
            raise RuntimeError('Blender did not finish rendering the image.')
        if os.name == 'nt':
            os.rename(staged, output)
        else:
            os.link(staged, output)
    finally:
        staged.unlink(missing_ok=True)
