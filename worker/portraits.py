"""Regenerate any missing short and bald studio portraits in Blender 5.2."""
from pathlib import Path
import math
import sys

import bpy
from mathutils import Vector

APP = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
STUDIO = APP / 'studio' / 'Brandon-Hair-v48'
if not STUDIO.is_dir():
    STUDIO = APP.parent / 'Brandon-Hair-v48'


def render():
    folder = APP / 'public' / 'portraits'
    folder.mkdir(parents=True, exist_ok=True)
    src = STUDIO / 'Brandon-hair-v48.blend'
    bpy.ops.wm.open_mainfile(filepath=str(src), load_ui=True, use_scripts=False)
    s = bpy.context.scene
    for marker in s.timeline_markers:
        marker.camera = None
    s.frame_set(1)
    cam = s.objects['Studio  |  Three quarter']
    s.camera = cam
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.lens = 101
    backdrop = s.objects['Studio | backdrop']
    backdrop.animation_data.action = None
    for key, energy in [('edge', 73.), ('softbox', 72.), ('cool fill', 38.), ('eyelight', 4.2)]:
        s.objects['Studio | ' + key].data.energy = energy
    s.objects['Studio | softbox'].data.size = 1.45
    s.view_settings.exposure = .08
    s.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    s.cycles.device = 'CPU'
    try:
        prefs.compute_device_type = 'OPTIX'
        prefs.get_devices()
        for device in prefs.devices:
            device.use = device.type == 'OPTIX'
        if any(device.use for device in prefs.devices):
            s.cycles.device = 'GPU'
    except (RuntimeError, TypeError):
        pass
    s.cycles.samples = 32
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 5
    s.cycles.diffuse_bounces = 2
    s.cycles.glossy_bounces = 2
    s.cycles.transparent_max_bounces = 8
    s.render.use_persistent_data = True
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGB'
    s.render.film_transparent = False
    if s.cycles.device == 'GPU':
        s.cycles.denoiser = 'OPTIX'
        s.cycles.denoising_use_gpu = True
    else:
        s.cycles.samples = 10
        s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.render.threads_mode = 'FIXED'
    s.render.threads = 6
    s.render.resolution_x, s.render.resolution_y = 900, 1050
    for az in (37, 82):
        a = math.radians(az)
        target = Vector((-.06, -.046, 1.506) if az == 37 else (-.05, -.007, 1.50))
        cam.location = target + Vector((1.65*math.sin(a), -1.65*math.cos(a), .065))
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        backdrop.rotation_euler.z = a
        for style in (4, 0):
            path = folder / f'{style}-{az}.png'
            if path.exists():
                continue
            s['Hair style'] = style
            s.update_tag()
            s.frame_set(1)
            bpy.context.view_layer.update()
            assert all(o.hide_render == (style == 0) for o in bpy.data.collections['Brandon | swept-back groom'].objects)
            s.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            print('RENDERED', path.name, flush=True)


if __name__ == '__main__':
    render()
