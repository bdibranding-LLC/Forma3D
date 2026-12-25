"""Local cinematic head capture. Only transient editor actors, no PIE or gameplay."""
import unreal as u
import sys, pathlib
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
from cinematic_controls import Face
import pathlib, json, traceback, math, time, re
root = pathlib.Path(u.Paths.convert_relative_path_to_full(u.Paths.project_dir()))
tag = root.name
match = re.search(r'-FormaJob=([\w-]+)',u.SystemLibrary.get_command_line())
job = match.group(1) if match else 'Review'
output = root / job
output.mkdir(exist_ok=False)
assets = json.loads((root/'FaceImport.json').read_text())
assert assets['state']=='done'
config = {'frames':64,'size':[1536,1792],'time':2.6,'bias':-4.69,'shots':[
    {'name':'front','fov':14.25,'dist':124,'pivot':0,'eye':166.8,'z':164.1,'time':5.2},
    {'name':'angle','fov':14.3,'dist':124,'angle':34,'pivot':1.3,'eye':167.2,'z':164.1},
    {'name':'profile','fov':14.45,'dist':124,'angle':76,'pivot':.15,'eye':166.8,'z':164.},
    {'name':'eyes','fov':6.6,'dist':105,'angle':-3,'pivot':9.,'eye':167.4,'z':167.05,'size':[1920,1080]}]}
front,angle,profile,eyes=config['shots']
express=dict(front,fov=10.9,z=164.6,time=2.)
smile=dict(smile=.87,squint=.16,browLeft=.72,browRight=.48)
focus=dict(angle=17.,pivot=4.,eye=176.,z=164.,fov=12.8,dist=108.,size=[1600,1600],
           light='training',pose=dict(gazeX=.52,gazeY=.44,browLeft=-.52,browRight=-.36,
                                      squint=.31,jawOpen=.19))
config['shots']=[front,angle,eyes,dict(eyes,name='optics_off',optics=0),
    dict(eyes,name='blink',pose=dict(blinkLeft=1,blinkRight=1)),profile,
    dict(front,name='interior',light='interior'),dict(front,name='night',light='night'),
    dict(express,name='rest'),dict(express,name='smile',pose=smile),
    dict(express,name='relief_off',pose=smile,wrinkles=0),
    dict(express,name='speech',pose=dict(jawOpen=.45,pucker=.72)),
    dict(express,name='gaze',pose=dict(gazeX=-.72,gazeY=.23,browLeft=.5)),
    dict(angle,name='facial_off',facial=False),
    dict(focus,name='dry'),dict(focus,name='exertion',exertion=1.)]
lightspec={
    'soft':[(24,5100),(54,5600),(66,4300),(3,4750),(6,6000),(8,3850)],
    'side':[(112,7100),(10,4000),(31,5300),(1,6900),(4,5800),(1,6300)],
    'training':[(67,6900),(13,6100),(93,4250),(2,4700),(7,7500),(5,4400)],
    'day':[(131,6000),(32,7200),(54,5300),(5,5200),(9,5700),(13,5400)],
    'interior':[(23,5200),(72,3750),(39,4300),(5,3300),(4,3950),(8,3600)],
    'night':[(22,10800),(9,3300),(91,9800),(1,4850),(5,8300),(3,8800)]}
override=root/(job+'.json')
if job=='Motion':
    from cinematic_motion import sequence
    config.update(sequence())
elif job=='Dialogue':
    # Exercise conversational and tense expressions from opposite eyelines.
    config.update(size=[1600,1520],shots=[
        dict(name='listening',angle=-28.,pivot=2.,eye=173.,z=164.,dist=120,fov=13.7,light='soft',
             pose=dict(smile=.42,squint=.10,gazeX=-.60,gazeY=-.24,browRight=.18)),
        dict(name='resolve',angle=23.,pivot=3.,eye=142.,z=164.,dist=111,fov=13.8,light='side',
             pose=dict(browLeft=-.58,browRight=-.51,squint=.13,gazeX=.41,gazeY=.35,pucker=.10))])
if override.is_file():
    config.update(json.loads(override.read_text(encoding='utf-8-sig')))
report = {'project':tag,'version':u.SystemLibrary.get_engine_version(), 'job':job, 'shots':[], 'notes':[], 'state':'setup'}
def flush():
    (output/'report.json').write_text(json.dumps(report,indent=2,default=str))
def info(msg):
    u.log('BUST GPU ' + str(msg))
    report['notes'].append(str(msg))
    flush()
def opt(obj,k,v):
    try:
        obj.set_editor_property(k,v)
    except Exception as exc:
        info(str(exc)[:260])
def console(s):
    u.SystemLibrary.execute_console_command(world,s)
def aim(pos,dst):
    return u.MathLibrary.find_look_at_rotation(pos,dst)
v = u.Vector
target = v(0,4,164.0)
def put(actor, pos, dst=target):
    actor.set_actor_location_and_rotation(pos,aim(pos,dst),False,True)
def spawn(cls,pos,dst=target):
    actor=sub.spawn_actor_from_class(cls,pos,aim(pos,dst),True)
    if not actor: raise RuntimeError('Unable to spawn '+str(cls))
    return actor
def rect(x,y,z,w,h,cd,temp,shadows=True,focus=target):
    pos=v(x,y,z)
    actor=spawn(u.RectLight,pos,focus)
    comp=actor.get_component_by_class(u.RectLightComponent)
    comp.set_mobility(u.ComponentMobility.MOVABLE)
    comp.set_editor_property('intensity_units',u.LightUnits.CANDELAS)
    comp.set_intensity(cd)
    comp.set_editor_property('use_temperature',True)
    comp.set_temperature(temp)
    comp.set_source_width(w)
    comp.set_source_height(h)
    comp.set_attenuation_radius(450.)
    comp.set_cast_shadows(shadows)
    opt(comp,'cast_deep_shadow',shadows)
    return actor
def configure():
    global world,sub,actor,body,camera,cap,rt,lights,back,bg,face
    # A prebuilt review project may already have a saved stage. Switch
    # away from it only for a fresh command-line capture with no edits.
    editor=u.get_editor_subsystem(u.UnrealEditorSubsystem)
    if editor.get_editor_world().get_path_name().startswith('/Game/BustReview/'):
        if ('-ExecutePythonScript=' not in u.SystemLibrary.get_command_line() or
                u.EditorLoadingAndSavingUtils.get_dirty_map_packages()):
            raise RuntimeError('Start a fresh command-line capture or open an empty level first')
        assert u.get_editor_subsystem(u.LevelEditorSubsystem).load_level('/Engine/Maps/Entry')
    world=u.get_editor_subsystem(u.UnrealEditorSubsystem).get_editor_world()
    sub=u.get_editor_subsystem(u.EditorActorSubsystem)
    assert u.get_editor_subsystem(u.UnrealEditorSubsystem).get_game_world() is None
    report['pie']=False
    report['world']=world.get_path_name()
    info('editor '+tag+' '+job)
    for s in ['t.MaxFPS 45','sg.ShadowQuality 4','sg.TextureQuality 4','sg.PostProcessQuality 4',
              'sg.EffectsQuality 4','sg.ShadingQuality 4','r.MotionBlurQuality 0','r.DepthOfFieldQuality 0',
              'r.SSS.Quality 1','r.SSS.HalfRes 0','r.SSS.SampleSet 2','r.SSS.Checkerboard 0',
              'r.HairStrands.Strands 1','r.HairStrands.Visibility.MSAA.SamplePerPixel 8',
              'r.HairStrands.SkyLighting.IntegrationType 1','r.AntiAliasingMethod 2',
              'r.TemporalAA.Quality 2','r.ScreenPercentage 100','r.Streaming.FullyLoadUsedTextures 1',
              'r.Shadow.Virtual.SMRT.RayCountLocal 8','r.Shadow.Virtual.SMRT.SamplesPerRayLocal 8']:
        console(s)
    cls=assets['blueprint'].rsplit('.',1)[0]
    blueprint=u.EditorAssetLibrary.load_blueprint_class(cls)
    left,right=(assets['config'][key] for key in ('eyeLeftCm','eyeRightCm'))
    location=v(-.5*(left[0]+right[0]),8.86-.5*(left[1]+right[1]),166.91-.5*(left[2]+right[2]))
    actor=sub.spawn_actor_from_class(blueprint,location,u.Rotator(),True)
    face=Face(actor,assets)
    body=face.mesh
    mesh=body.get_skeletal_mesh_asset()
    assert mesh.get_path_name()==assets['mesh']
    report['morphs']=[str(n) for n in mesh.get_all_morph_target_names()]
    assert set(report['morphs'])==set(assets['morphs'])
    report['mesh']=mesh.get_path_name()
    report['source']=assets['source']
    report['bounds']=str(actor.get_actor_bounds(False))
    report['materials']=[str(x.get_name()) for x in body.get_materials()]
    assert len(report['materials'])==len(assets['materials'])
    report['strands']={key:assets[key]['roots'] for key in face.grooms}
    info('spawned '+report['bounds'])
    lights=[
        rect(-88,90,217,77,102,131,6000),
        rect(65,73,192,126,140,32,7200),
        rect(58,-83,213,53,102,54,5300),
        rect(-19,38,116,75,80,5,5200,False),
        rect(-28,108,190,18,21,9,5700,False),
    ]
    for i,scale in enumerate([.38,.13,.65,.1,.76]):
        opt(lights[i].get_component_by_class(u.RectLightComponent),'specular_scale',scale)
    back=sub.spawn_actor_from_class(u.StaticMeshActor,v(0,-160,164),u.Rotator(),True)
    cb=back.get_component_by_class(u.StaticMeshComponent)
    cb.set_mobility(u.ComponentMobility.MOVABLE)
    cb.set_static_mesh(u.load_asset('/Engine/BasicShapes/Cube.Cube'))
    back.set_actor_scale3d(v(12,.05,8))
    cb.set_cast_shadow(False)
    parent=u.load_asset('/Game/BustReview/M_Backdrop')
    bg=cb.create_dynamic_material_instance(0,parent)
    bg.set_vector_parameter_value('BaseColor',u.LinearColor(.067,.082,.10,1.0))
    bg.set_scalar_parameter_value('Roughness',1.)
    lights.append(rect(0,-66,172,100,125,13,5400,False,v(0,-160,165)))
    info('lit')
    camera=spawn(u.SceneCapture2D,v(0,95,165))
    cap=camera.get_component_by_class(u.SceneCaptureComponent2D)
    w,h=config.get('size',[864,1080])
    rt=u.RenderingLibrary.create_render_target2d(world,w,h,u.TextureRenderTargetFormat.RTF_RGBA8,u.LinearColor(0,0,0,1))
    cap.set_editor_property('texture_target',rt)
    cap.set_editor_property('capture_source',u.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
    cap.set_editor_property('capture_every_frame',False)
    cap.set_editor_property('capture_on_movement',False)
    cap.set_editor_property('always_persist_rendering_state',True)
    cap.set_editor_property('post_process_blend_weight',1.)
    opt(rt,'target_gamma',2.2)
    pp=cap.get_editor_property('post_process_settings')
    for key,val in [('auto_exposure_method',u.AutoExposureMethod.AEM_MANUAL),
            ('auto_exposure_apply_physical_camera_exposure',False),('auto_exposure_bias',config.get('bias',-4.5)),
            ('vignette_intensity',.27),('bloom_intensity',.16),('motion_blur_amount',0.),('film_grain_intensity',0.),
            ('ambient_occlusion_intensity',.65),('ambient_occlusion_radius',8.)]:
        opt(pp,'override_'+key,True)
        opt(pp,key,val)
    cap.set_editor_property('post_process_settings',pp)
    flags=[]
    for key,b in [('AntiAliasing',True),('TemporalAA',True),('PostProcessing',True),('Tonemapper',True),('SubsurfaceScattering',True),('HairStrands',True),('MotionBlur',False),('DepthOfField',False),('SelectionOutline',False)]:
        flag=u.EngineShowFlagsSetting()
        flag.set_editor_property('show_flag_name',key)
        flag.set_editor_property('enabled',b)
        flags.append(flag)
    opt(cap,'show_flag_settings',flags)
    info('camera ready')

def stage():
    global frames,epoch,shot,rt
    shot=config['shots'][index]
    w,h = shot.get('size',config['size'])
    if (int(rt.get_editor_property('size_x')),int(rt.get_editor_property('size_y')))!=(w,h):
        rt=u.RenderingLibrary.create_render_target2d(world,w,h,u.TextureRenderTargetFormat.RTF_RGBA8,u.LinearColor(0,0,0,1))
        opt(rt,'target_gamma',2.2)
        cap.set_editor_property('texture_target',rt)
    a=math.radians(shot.get('angle',0))
    sn,cs=math.sin(a),math.cos(a)
    center=shot.get('pivot',3*cs)
    d=shot.get('dist',105)
    put(camera,v(shot.get('x',0)+sn*d,center+cs*d,shot.get('eye',165.7)),v(shot.get('x',0),center,shot.get('z',164)))
    back.set_actor_location_and_rotation(v(-sn*180,-cs*180,164),u.Rotator(roll=0,pitch=0,yaw=-shot.get('angle',0)),False,True)
    put(lights[-1],v(-sn*92,-cs*92,172),v(-sn*180,-cs*180,165))
    cap.set_editor_property('fov_angle',float(shot.get('fov',15.7)))
    opt(cap,'camera_cut_this_frame',True)
    pp=cap.get_editor_property('post_process_settings')
    pp.set_editor_property('auto_exposure_bias',float(shot.get('bias',config.get('bias',-4.5))))
    cap.set_editor_property('post_process_settings',pp)
    mode=shot.get('light','day')
    for actor_light,(amount,temp) in zip(lights,lightspec[mode]):
        lamp=actor_light.get_component_by_class(u.RectLightComponent)
        lamp.set_intensity(amount)
        lamp.set_temperature(temp)
    console('r.SSS.Scale '+str(shot.get('sss',1)))
    shot['regions']=face.apply(shot.get('pose',{}),shot.get('wrinkles',1.),shot.get('facial',True),
                              shot.get('optics',1.),shot.get('exertion',0.))
    frames=0
    epoch=time.monotonic()
    report['state']=shot['name']
    info('shot '+shot['name'])
def finish():
    u.unregister_slate_post_tick_callback(handle)
    cap.set_editor_property('capture_every_frame',False)
    u.EditorPythonScripting.set_keep_python_script_alive(False)
def tick(dt):
    global frames,index
    try:
        if frames in (2,5,9,13,17,21): face.refresh()
        if frames%3==0: u.get_editor_subsystem(u.LevelEditorSubsystem).editor_invalidate_viewports()
        cap.capture_scene()
        frames+=1
        elapsed=time.monotonic()-epoch
        if frames<shot.get('frames',config.get('frames',55)) or elapsed<shot.get('time',config.get('time',2.5)): return
        assert re.fullmatch(r'[a-zA-Z0-9_-]+',shot['name'])
        path=output/(shot['name']+'.png')
        u.RenderingLibrary.export_render_target(world,rt,str(output),path.name)
        if not path.is_file(): raise RuntimeError('Missing capture at '+str(path))
        item={'shot':shot,'frames':frames,'elapsed':elapsed,'size':path.stat().st_size,
              'visible':{k:c.is_visible() for k,c in face.grooms.items()}}
        report['shots'].append(item)
        info('saved '+str(item))
        index+=1
        if index==len(config['shots']):
            report['state']='done'
            info('complete')
            finish()
        else: stage()
    except Exception:
        report['state']='error'
        info(traceback.format_exc())
        finish()
try:
    configure()
    index=0
    stage()
    u.EditorPythonScripting.set_keep_python_script_alive(True)
    handle=u.register_slate_post_tick_callback(tick)
except Exception:
    report['state']='error'
    info(traceback.format_exc())
    u.EditorPythonScripting.set_keep_python_script_alive(False)
    raise
