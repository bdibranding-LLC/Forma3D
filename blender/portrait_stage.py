"""Generate the three shared Cycles color/depth plates for the offline groom thumbnails.
Use Blender 5.2 in background mode with scripts disabled, passing the Brandon v48 template after --.
"""
import json, math, sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
sys.dont_write_bytecode=True
APP=Path(__file__).resolve().parents[1]
out=APP/'qa'/'portraits'
out.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(APP/'blender'))
from export_catalog_hair import align
src=Path(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else APP/'studio/Brandon-Hair-v48/Brandon-hair-v48.blend'
bpy.ops.wm.open_mainfile(filepath=str(src),load_ui=False,use_scripts=False)
s=bpy.context.scene
for marker in s.timeline_markers:
    marker.camera=None
s['Hair style']=0
s.update_tag()
s.frame_set(0)
s.frame_set(1)
bpy.context.view_layer.update()
A=np.eye(4)
A[:3]=align(s)
M=np.linalg.inv(A)
cam=s.objects['Studio  |  Three quarter']
s.camera=cam
cam.animation_data_clear()
cam.data.animation_data_clear()
cam.data.type='ORTHO'
cam.data.ortho_scale=.48
cam.data.shift_x=cam.data.shift_y=0
cam.data.dof.use_dof=False
cam.data.clip_start=.001
cam.data.clip_end=10.
for c in cam.constraints:c.mute=True
backdrop=s.objects['Studio | backdrop']
backdrop.animation_data_clear()
for key,energy in [('edge',73.),('softbox',72.),('cool fill',38.),('eyelight',4.2)]:
    s.objects['Studio | '+key].data.energy=energy
s.objects['Studio | softbox'].data.size=1.45
s.view_settings.exposure=.08
s.render.engine='CYCLES'
prefs=bpy.context.preferences.addons['cycles'].preferences
s.cycles.device='CPU'
try:
    prefs.compute_device_type='OPTIX'
    prefs.get_devices()
    for device in prefs.devices:device.use=device.type=='OPTIX'
    if any(d.use for d in prefs.devices):s.cycles.device='GPU'
except (RuntimeError,TypeError):pass
s.cycles.samples=24 if s.cycles.device=='GPU' else 6
s.cycles.use_denoising=True
s.cycles.denoiser='OPTIX' if s.cycles.device=='GPU' else 'OPENIMAGEDENOISE'
s.cycles.max_bounces=4
s.cycles.diffuse_bounces=2
s.cycles.glossy_bounces=2
s.cycles.transparent_max_bounces=8
s.render.use_persistent_data=True
s.render.resolution_percentage=100
s.render.resolution_x=s.render.resolution_y=1536
s.render.pixel_aspect_x=s.render.pixel_aspect_y=1
s.render.image_settings.media_type='MULTI_LAYER_IMAGE'
s.render.image_settings.color_depth='32'
s.render.image_settings.exr_codec='ZIP'
s.render.film_transparent=False
s.render.threads_mode='FIXED'
s.render.threads=4
s.render.use_border=False
s.render.use_compositing=False
s.render.use_sequencer=False
bpy.context.view_layer.use_pass_z=True
print('PLATES',s.cycles.device, A.tolist(),flush=True)
for i,angle in enumerate((0,35,85)):
    a=math.radians(angle)
    world_dir=Vector(M[:3,:3] @ np.array([math.sin(a),.063,math.cos(a)]))
    target=Vector((M @ np.array([-.004,1.588,.00,1.]))[:3])
    cam.location=target+world_dir.normalized()*1.65
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    backdrop.rotation_euler.z=math.atan2(world_dir.x,-world_dir.y)
    bpy.context.view_layer.update()
    F=np.asarray(cam.matrix_world.inverted()) @ M
    F[0,3]+=.24
    F[1]*=-1
    F[1,3]+=.24
    F[2]*=-1
    F[:2]*=1536/.48
    s.render.filepath=str(out/f'base{i}.exr')
    bpy.ops.render.render(write_still=True)
    s.render.image_settings.media_type='IMAGE'
    s.render.image_settings.file_format='PNG'
    s.render.image_settings.color_mode='RGB'
    s.render.image_settings.color_depth='8'
    bpy.data.images['Render Result'].save_render(str(out/f'base{i}.png'),scene=s)
    s.render.image_settings.media_type='MULTI_LAYER_IMAGE'
    s.render.image_settings.color_depth='32'
    (out/f'camera{i}.json').write_text(json.dumps(F[:3].tolist()))
    print('PLATE',i,F[:3].tolist(),flush=True)
