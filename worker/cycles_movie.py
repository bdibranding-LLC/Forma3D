"""Render a local baked Forma3D timeline as atomic numbered PNG files."""
import json
import math
import os
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_blender import import_scene
from render_devices import select


def environment(scene, directory, settings):
    tree = scene.world.node_tree
    create = tree.nodes.new
    link = tree.links.new
    coord = create('ShaderNodeTexCoord')
    mapping = create('ShaderNodeMapping')
    mapping.inputs['Rotation'].default_value[2] = -math.radians(settings['rotation'])
    link(coord.outputs['Generated'], mapping.inputs['Vector'])
    sky = create('ShaderNodeTexEnvironment')
    sky.image = bpy.data.images.load(str(directory / 'environment.hdr'), check_existing=False)
    if not all(sky.image.size):
        raise ValueError('Blender could not read the environment HDR.')
    link(mapping.outputs['Vector'], sky.inputs['Vector'])
    bg = create('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = settings['intensity']
    link(sky.outputs['Color'], bg.inputs['Color'])
    output = next(node for node in tree.nodes if node.type == 'OUTPUT_WORLD' and node.is_active_output)
    link(bg.outputs[0], output.inputs['Surface'])


def render(job):
    spec = json.loads(job.read_text(encoding='utf-8'))
    output = Path(spec['output'])
    options = spec['render']
    print('FORMA_STAGE preparing', flush=True)
    scene = import_scene(job.parent)
    if not scene.camera:
        raise ValueError('Save a camera view and try again.')
    print('FORMA_STAGE lighting', flush=True)
    if spec.get('environment'):
        environment(scene, job.parent, spec['environment'])
    render = scene.render
    render.engine = 'CYCLES'
    device = select(scene)
    render.resolution_x = options['width']
    render.resolution_y = options['height']
    render.resolution_percentage = 100
    render.image_settings.media_type = 'IMAGE'
    render.image_settings.file_format = 'PNG'
    render.image_settings.color_depth = '8'
    render.image_settings.color_mode = 'RGB'
    render.image_settings.compression = 20
    render.use_motion_blur = options['shutter'] > 0
    render.motion_blur_shutter = options['shutter'] / 360.
    render.use_persistent_data = True
    cycles = scene.cycles
    cycles.samples = options['samples']
    cycles.use_adaptive_sampling = True
    cycles.adaptive_min_samples = min(cycles.samples, 8)
    cycles.adaptive_threshold = {'draft': .075, 'standard': .02, 'final': .008}[options['quality']]
    cycles.max_bounces = 4 if options['quality'] == 'draft' else 8
    cycles.transparent_max_bounces = 12
    cycles.use_denoising = True
    cycles.denoiser = 'OPENIMAGEDENOISE'
    def metadata():
        (output / 'sequence.json').write_text(json.dumps(dict(
            format='frame-%06d.png', fps=render.fps, device=device,
            hdr=bool(spec.get('environment')), **options), indent=2), encoding='utf-8')
    metadata()
    print('FORMA_STAGE sampling', flush=True)
    # The scratch directory shares the export volume. Cancelling a render
    # never exposes a partial PNG, and completed frames remain usable.
    temporary = job.parent / 'pending.png'
    for index, frame in enumerate(range(options['first'], options['last'] + 1), 1):
        scene.frame_set(frame)
        try:
            status = bpy.ops.render.render(scene=scene.name)
        except RuntimeError:
            if device == 'CPU' or os.environ.get('FORMA_DEVICE', 'auto') != 'auto':
                raise
            device = cycles.device = 'CPU'
            metadata()
            status = bpy.ops.render.render(scene=scene.name)
        if 'FINISHED' not in status:
            raise RuntimeError(f'Cycles stopped at frame {frame}.')
        # save_render takes a literal filename. Scene output paths interpret
        # hashes and braces in ordinary directory names as template fields.
        bpy.data.images['Render Result'].save_render(filepath=str(temporary), scene=scene)
        os.replace(temporary, output / f'frame-{frame:06d}.png')
        print('FORMA_FRAME', index, flush=True)


if __name__ == '__main__':
    render(Path(sys.argv[-1]).resolve())
