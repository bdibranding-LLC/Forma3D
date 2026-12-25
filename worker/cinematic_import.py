"""UE 5.7 offline cinematic head import into a fresh review project."""
import json, pathlib, traceback, sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
from cinematic_eye import build_eye
from cinematic_skin import build_skin
import unreal as u

root = pathlib.Path(u.Paths.convert_relative_path_to_full(u.Paths.project_dir()))
inputs = root / "SourceArt"
meta = json.loads((inputs/"Bust.json").read_text(encoding="utf-8"))
dest = "/Game/BustReview"
if (root/"FaceImport.json").exists() or (root/"Content"/"BustReview").exists():
    raise RuntimeError("Extract into a fresh review project to avoid replacing previously imported content.")
if any(pathlib.Path(v).name!=v or not v.startswith('T_Bust_') for v in meta['textures'].values()):
    raise ValueError('Unexpected source texture name')
tools = u.AssetToolsHelpers.get_asset_tools()
ea = u.EditorAssetLibrary
mel = u.MaterialEditingLibrary
result = {"state":"importing","version":u.SystemLibrary.get_engine_version(),"paths":[],
          "source":meta["source"], "sourceTriangles":meta["triangles"], "materials":{}}

def flush():
    (root/"FaceImport.json").write_text(json.dumps(result, indent=2, default=str))

def save(obj):
    assert ea.save_loaded_asset(obj, False), obj.get_path_name()

def task(path, cls, op=None, factory=None):
    existing_path = dest+"/"+path.stem
    if ea.does_asset_exist(existing_path):
        existing = u.load_asset(existing_path)
        assert isinstance(existing, cls)
        result["paths"].append(existing.get_path_name())
        flush()
        return existing
    t = u.AssetImportTask()
    t.filename = str(path)
    t.destination_path = dest
    t.save = True
    t.automated = True
    t.replace_existing = False
    if op:
        t.factory = factory if factory is not None else u.FbxFactory()
        t.options = op
    tools.import_asset_tasks([t])
    imported = t.get_objects()
    result["paths"].extend(a.get_path_name() for a in imported)
    flush()
    return next(a for a in imported if isinstance(a, cls))

def face_mesh():
    opts = u.FbxImportUI()
    opts.automated_import_should_detect_type = False
    opts.mesh_type_to_import = u.FBXImportType.FBXIT_SKELETAL_MESH
    opts.import_as_skeletal = True
    opts.create_physics_asset = False
    opts.import_mesh = True
    opts.import_materials = False
    opts.import_textures = False
    opts.import_animations = False
    data = opts.skeletal_mesh_import_data
    data.set_editor_property('import_morph_targets',True)
    data.convert_scene = True
    data.convert_scene_unit = True
    data.force_front_x_axis = False
    data.vertex_color_import_option = u.VertexColorImportOption.REPLACE
    data.normal_import_method = u.FBXNormalImportMethod.FBXNIM_IMPORT_NORMALS_AND_TANGENTS
    result["normalImport"] = str(data.normal_import_method)
    if hasattr(u, "CoordinateSystemPolicy") and hasattr(data, "coordinate_system_policy"):
        data.set_editor_property("coordinate_system_policy",u.CoordinateSystemPolicy.MATCH_UP_AXIS)
    mesh = task(inputs/"SK_Bust.fbx", u.SkeletalMesh, opts)
    save(mesh.skeleton)
    result["mesh"] = mesh.get_path_name()
    result["morphs"] = [str(n) for n in mesh.get_all_morph_target_names()]
    result["config"] = meta["config"]
    flush()
    assert sorted(result['morphs'])==sorted(meta['channels']),result['morphs']
    return mesh

def texture(key):
    tex = task(inputs/meta["textures"][key], u.Texture2D)
    if key == "Normal":
        tex.set_editor_property("compression_settings",u.TextureCompressionSettings.TC_NORMALMAP)
        tex.set_editor_property("flip_green_channel",True)
    elif key in ("ORM","AO"):
        tex.set_editor_property("compression_settings",u.TextureCompressionSettings.TC_MASKS)
    tex.set_editor_property("srgb",key == "Albedo")
    save(tex)
    result[key] = {"size":[tex.blueprint_get_size_x(),tex.blueprint_get_size_y()],
                   "compression":str(tex.get_editor_property("compression_settings")),
                   "sRGB":tex.get_editor_property("srgb"),
                   "flipGreen":tex.get_editor_property("flip_green_channel")}
    flush()
    return tex

def make_hair_material():
    path = dest+"/M_Strands"
    if ea.does_asset_exist(path):
        return u.load_asset(path)
    m = tools.create_asset("M_Strands",dest,u.Material,u.MaterialFactoryNew())
    assert m
    mel.set_material_usage(m,u.MaterialUsage.MATUSAGE_HAIR_STRANDS)
    m.set_editor_property("shading_model",u.MaterialShadingModel.MSM_HAIR)
    def node(kind,x,y,**props):
        n = mel.create_material_expression(m,getattr(u,"MaterialExpression"+kind),x,y)
        assert n, kind
        for key,value in props.items():
            n.set_editor_property(key,value)
        return n
    def connect(a,out,b,label):
        assert mel.connect_material_expressions(a,out,b,label),(out,label)
    def emit(n,label):
        assert mel.connect_material_property(n,"",getattr(u.MaterialProperty,"MP_"+label)),label
    # Seed is constant across one curve. Let pigment and sheen vary between
    # adjacent espresso hairs without painting angular stripes along them.
    attributes = node("HairAttributes",-1080,75)
    low = node("VectorParameter",-1060,-480,parameter_name="Dark",default_value=u.LinearColor(.016,.009,.0065,1.))
    high = node("VectorParameter",-1060,-225,parameter_name="Light",default_value=u.LinearColor(.032,.019,.013,1.))
    tint = node("LinearInterpolate",-450,-205)
    connect(low,"",tint,"A")
    connect(high,"",tint,"B")
    connect(attributes,"Seed",tint,"Alpha")
    emit(tint,"BASE_COLOR")
    finish = node("LinearInterpolate",-450,155,const_a=.41,const_b=.49)
    connect(attributes,"Seed",finish,"Alpha")
    emit(finish,"ROUGHNESS")
    emit(node("Constant",-450,380,r=.41),"SPECULAR")
    mel.recompile_material(m)
    save(m)
    assert m.get_editor_property("shading_model")==u.MaterialShadingModel.MSM_HAIR
    return m

def import_hair(key, stem, expected):
    op = u.GroomImportOptions()
    op.conversion_settings = u.GroomConversionSettings(rotation=u.Vector(0,0,0),scale=u.Vector(1,1,1))
    groom = task(inputs/(stem+'.abc'),u.GroomAsset,op,u.HairStrandsFactory())
    keys = ["num_curves","num_guides","num_curve_vertices","num_guide_vertices","max_curve_length"]
    groups = [{key:group.get_editor_property(key) for key in keys}
              for group in groom.get_editor_property("hair_groups_info")]
    total = sum(row["num_curves"] for row in groups)
    result[key] = {"groom":groom.get_path_name(),"groups":groups,
                      "roots":total,"expected":expected,"scale":[1,1,1],"rotation":[0,0,0]}
    flush()
    assert total > 0 and (not expected or total == expected), (total,expected)
    result[key]['expected']=total
    if key=='facial':
        binding=u.GroomLibrary.create_new_groom_binding_asset_with_path(dest+'/GB_Facial',groom,mesh)
        assert binding
        save(binding)
        result[key]['binding']=binding.get_path_name()
    result[key]["material"] = make_hair_material().get_path_name()
    result[key]["shading"] = "MSM_HAIR"
    flush()

def material(name, props):
    existing = dest+"/M_"+name
    if ea.does_asset_exist(existing):
        return u.load_asset(existing)
    mat = tools.create_asset("M_"+name,dest,u.Material,u.MaterialFactoryNew())
    assert mat
    mel.set_material_usage(mat,u.MaterialUsage.MATUSAGE_SKELETAL_MESH)
    mel.set_material_usage(mat,u.MaterialUsage.MATUSAGE_MORPH_TARGETS)
    mat.set_editor_property("two_sided",props.get("doubleSided",False))
    def node(kind,x,y,**args):
        n = mel.create_material_expression(mat,getattr(u,"MaterialExpression"+kind),x,y)
        assert n,kind
        for k,value in args.items():
            n.set_editor_property(k,value)
        return n
    def wire(n,key,pin=""):
        assert mel.connect_material_property(n,pin,getattr(u.MaterialProperty,"MP_"+key)),key
    def product(a,b,x,y,pin=""):
        n = node("Multiply",x,y)
        assert mel.connect_material_expressions(a,pin,n,"A")
        assert mel.connect_material_expressions(b,"",n,"B")
        return n
    def sample(key,mode,y):
        return node("TextureSample",-1050,y,texture=textures[key],
                    sampler_type=getattr(u.MaterialSamplerType,"SAMPLERTYPE_"+mode))
    color = node("VectorParameter",-1080,-640,parameter_name="BaseColor",
                 default_value=u.LinearColor(*props["color"],1.))
    if props.get("textured"):
        build_skin(mat,props,node,wire,product,sample,color,meta["config"])
        # Skin ORM.r carries scatter coverage. Occlusion uses a separate linear map.
        if props.get("occlusion") and "AO" in textures:
            ao = node("LinearInterpolate",-390,840,const_a=1.0,
                      const_alpha=max(0.,min(1.,props.get("aoStrength",1.))))
            assert mel.connect_material_expressions(sample("AO","MASKS",820),"R",ao,"B")
            wire(ao,"AMBIENT_OCCLUSION")
    elif not build_eye(mat,props,node,wire,product,color,meta["config"]):
        wire(node("ScalarParameter",-530,100,parameter_name="Roughness",default_value=props["roughness"]),"ROUGHNESS")
        wire(node("Constant",-530,230,r=props["metallic"]),"METALLIC")
        if props.get("vertex"):
            color = product(color,node("VertexColor",-730,-130),-360,-310)
        wire(color,"BASE_COLOR")
    mel.recompile_material(mat)
    save(mat)
    return mat

def blueprint():
    factory=u.BlueprintFactory()
    factory.set_editor_property('parent_class',u.Actor)
    bp=tools.create_asset('BP_CinematicHead',dest,u.Blueprint,factory)
    assert bp
    sub=u.get_engine_subsystem(u.SubobjectDataSubsystem)
    lib=u.SubobjectDataBlueprintFunctionLibrary
    handles=sub.k2_gather_subobject_data_for_blueprint(bp)
    parent=next((h for h in handles if lib.is_root_component(lib.get_data(h))),handles[0])
    def component(cls,name,parent):
        h,reason=sub.add_new_subobject(u.AddNewSubobjectParams(parent_handle=parent,new_class=cls,blueprint_context=bp))
        assert lib.is_handle_valid(h),str(reason)
        sub.rename_subobject(h,u.Text(name))
        obj=lib.get_object_for_blueprint(lib.get_data(h),bp)
        assert obj,name
        return h,obj
    handle,body=component(u.SkeletalMeshComponent,'Face',parent)
    body.set_skeletal_mesh_asset(mesh)
    body.set_editor_property('skin_cache_usage',[u.SkinCacheUsage.ENABLED])
    for key in ('facial','hair'):
        if key not in result:
            continue
        row=result[key]
        _,strand=component(u.GroomComponent,key.title()+'Strands',handle)
        strand.set_groom_asset(u.load_asset(row['groom']))
        if row.get('binding'):
            strand.set_binding_asset(u.load_asset(row['binding']))
        strand.set_material(0,u.load_asset(row['material']))
        strand.set_cast_shadow(True)
    u.BlueprintEditorLibrary.compile_blueprint(bp)
    save(bp)
    result['blueprint']=bp.get_path_name()

try:
    flush()
    mesh = face_mesh()
    textures = {key:texture(key) for key in ("Albedo","ORM","Normal","AO") if key in meta["textures"]}
    slots = list(mesh.materials)
    assert len(slots)==len(meta["materials"])
    for i,slot in enumerate(slots):
        name = str(slot.get_editor_property("material_slot_name"))
        if name not in meta["materials"]:
            name = str(slot.get_editor_property("imported_material_slot_name"))
        assert name in meta["materials"], name
        props = meta["materials"][name]
        mat = material(name,props)
        slot.set_editor_property("material_interface",mat)
        result["materials"][name] = {"slot":i,"asset":mat.get_path_name(),**props}
        flush()
    assert set(result["materials"]) == set(meta["materials"])
    mesh.set_editor_property("materials",slots)
    save(mesh)
    material("Backdrop",{"color":[.068,.082,.099],"roughness":1.,"metallic":0.})
    if meta.get('facial'):
        import_hair('facial','G_Facial',meta['facial']['strands'])
    if (inputs/'G_Scalp.abc').is_file():
        import_hair('hair','G_Scalp',0)
    blueprint()
    result["state"]="done"
    u.log("BUST_IMPORT_OK "+str(result['morphs']))
except Exception:
    result["state"]="error"
    result["error"]=traceback.format_exc()
    raise
finally:
    flush()
