"""Blender 5.2 background script. Arguments after -- are source.glb and new SourceArt directory."""
from pathlib import Path
import json, struct, sys
import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0,str(Path(__file__).resolve().parent))
sys.dont_write_bytecode=True
from cinematic_eye import prepare_eyes
from cinematic_rig import FaceCoordinates, export_rigged_glb, _controls
from cinematic_cage import write_cage
from cinematic_package import flat_map, write_package
from cinematic_basis import ensure_valid_basis
from cinematic_groom import generate
import cinematic_seam

args = sys.argv[sys.argv.index("--")+1:]
source, out = (Path(arg).resolve() for arg in args[:2])
settings = json.loads(Path(args[2]).read_text(encoding='utf-8-sig')) if len(args)>2 else {}
with source.open("rb") as stream:
    magic, version, total, length, tag = struct.unpack("<4sIII4s", stream.read(20))
    assert magic == b"glTF" and tag == b"JSON" and version == 2 and total == source.stat().st_size
    doc = json.loads(stream.read(length))
    assert not (doc.get("skins") or doc.get("animations"))
    assert not any("uri" in item for item in doc["buffers"] + doc["images"])
    count, tag = struct.unpack("<I4s", stream.read(8))
    assert tag == b"BIN\0"
    raw = stream.read(count)
if out.exists() and any(out.iterdir()):
    raise FileExistsError("Use a new or empty SourceArt folder")
out.mkdir(parents=True, exist_ok=True)
meta = {"source": source.name, "textures": {}, "materials": {}, "components": []}
slot_names = {}
vertex_materials = {prim.get("material") for mesh in doc["meshes"] for prim in mesh["primitives"]
                    if "COLOR_0" in prim["attributes"]}
for i, mat in enumerate(doc["materials"]):
    pbr = mat.get("pbrMetallicRoughness", {})
    mapped = "baseColorTexture" in pbr
    name = mat["name"]
    slot = ("Bust" if mapped else "Detail") + f"{i:02d}"
    assert name not in slot_names
    slot_names[name] = slot
    meta["materials"][slot] = {
        "name": name, "textured": mapped, "vertex": i in vertex_materials,
        "color": pbr.get("baseColorFactor", [1.]*4)[:3],
        "roughness": pbr.get("roughnessFactor", 1.), "metallic": pbr.get("metallicFactor", 1.),
        "doubleSided": mat.get("doubleSided", False),
        "occlusion": "occlusionTexture" in mat,
        "normalScale": mat.get("normalTexture", {}).get("scale", 1.)
    }
    if not mapped:
        continue
    assert not meta["textures"], "Only one mapped bust material is expected"
    for key, texture in [("Albedo",pbr["baseColorTexture"]),
                         ("Normal",mat.get("normalTexture")), ("ORM",pbr.get("metallicRoughnessTexture")),
                         ("AO",mat.get("occlusionTexture"))]:
        if key == "AO":
            if not texture:
                continue
            meta["materials"][slot]["aoStrength"] = float(texture.get("strength", 1.0))
        if not texture:
            path = out / ("T_Bust_" + key + ".png")
            flat_map(path,(128,128,255) if key=='Normal' else (190,143,0))
            meta["textures"][key]=path.name
            meta.setdefault("fallback",[]).append(key)
            continue
        assert texture.get("texCoord", 0) == 0
        image = doc["images"][doc["textures"][texture["index"]]["source"]]
        view = doc["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        path = out / ("T_Bust_" + key + {"image/jpeg":".jpg","image/png":".png"}[image["mimeType"]])
        assert path.write_bytes(raw[start:start+view["byteLength"]]) == view["byteLength"]
        meta["textures"][key] = path.name
assert meta["textures"]
glb = {}
for node in doc["nodes"]:
    if "mesh" not in node: continue
    a=doc["accessors"][doc["meshes"][node["mesh"]]["primitives"][0]["attributes"]["NORMAL"]]
    b=doc["bufferViews"][a["bufferView"]]
    normals=np.ndarray((a["count"],3), dtype="<f4", buffer=raw,offset=b.get("byteOffset",0)+a.get("byteOffset",0), strides=(b.get("byteStride",12),4))
    glb[node["name"]]=normals[:,[0,2,1]] * [1.,-1.,1.]
del raw

bpy.ops.wm.read_factory_settings(use_empty=True)
result = bpy.ops.import_scene.gltf(filepath=str(source), import_pack_images=True, merge_vertices=False)
assert "FINISHED" in result
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bust = max((o for o in meshes if any(meta['materials'][slot_names[m.name]]['textured'] for m in o.data.materials)),
           key=lambda obj: len(obj.data.polygons))
bpy.context.view_layer.update()
extra=prepare_eyes(meshes)
skin_props=next(m for m in meta['materials'].values() if m['textured'])
packed = None if 'ORM' in meta.get('fallback',[]) else out/meta['textures']['ORM']
seams=cinematic_seam.edges(bust,meshes,out/meta['textures']['Albedo'],skin_props['color'],
                           packed,skin_props['roughness'])
for obj in meshes:
    if obj.name in seams and packed is not None:
        name = obj.data.materials[0].name
        if extra.get(name,{}).get('waterlineUV'):
            extra[name]['edgeRoughness'] = True
for props in meta['materials'].values():
    props.update(extra.get(props['name'],{}))
rest={}
for obj in meshes:
    if not np.allclose(np.array(obj.matrix_world),np.eye(4),atol=1e-6):
        raise ValueError('Apply transforms to the fitted GLB before export.')
    coords=np.empty((len(obj.data.vertices),3),dtype='f')
    obj.data.vertices.foreach_get('co',coords.ravel())
    rest[obj.name]=coords[:,[0,2,1]]*[1.,1.,-1.]
rig = FaceCoordinates(rest)
def centre(side):
    p=rest[side+' eye']
    return (p.min(axis=0)+p.max(axis=0))/2
spacing=float(settings.get('spacing',63))
if not 48<=spacing<=80:
    raise ValueError('Eye separation must be between 48 and 80 mm.')
factor=spacing*.001/(centre('Left')[0]-centre('Right')[0])
for side in ('Left','Right'):
    settings['eye'+side+'Cm']=(centre(side)[[0,2,1]]*(factor*100)).tolist()
meta['config']=settings
meta['scale']=float(factor)
# Store a rest-independent set of positive channels. Bipolar gaze has
# separate inward/outward controls so standard Unreal sliders can drive it.
shapes={name:rig.sample(pose) for name,pose in _controls()}
meta['channels']=list(shapes)
meta['cage']=write_cage(out/'FaceCage.glb',rig,bust.name,rest,shapes)
meta['targets']=export_rigged_glb(source,out/'Rigged.glb')
original_uv = bust.data.uv_layers.active.name
meta["UV"] = {"layer":original_uv, "triangles":{}}
# Unify layer type and name before joining. Otherwise Blender can export
# only the bust's attribute and silently lose every eye's vertex pigment.
for obj in meshes:
    g = obj.data
    if g.users > 1:
        obj.data = g = g.copy()
    world = obj.matrix_world.copy()
    obj.parent = None
    g.transform(Matrix.Scale(factor, 4) @ world)
    obj.matrix_world = Matrix.Identity(4)
    n = len(g.loops)
    ids = np.empty(n, dtype=np.int32)
    g.loops.foreach_get("vertex_index", ids)
    nraw=glb[obj.name]
    assert len(nraw)==len(g.vertices)
    origattr=g.attributes.new(name="referenceNormal",type="FLOAT_VECTOR",domain="CORNER")
    origattr.data.foreach_set("vector",nraw[ids].astype("f4").ravel())
    rgba = np.ones((n, 4), dtype=np.float32)
    src = g.color_attributes.active_color
    has_color = src is not None
    if has_color:
        original = np.empty((len(src.data), 4), dtype=np.float32)
        src.data.foreach_get("color", original.ravel())
        rgba[:] = original[ids] if src.domain == "POINT" else original
    if obj.name in seams:
        cinematic_seam.shade(g, rgba, ids, seams[obj.name])
    while len(g.color_attributes):
        g.color_attributes.remove(g.color_attributes[0])
    attr = g.color_attributes.new(name="Tint", type="FLOAT_COLOR", domain="CORNER")
    attr.data.foreach_set("color", rgba.ravel())
    g.color_attributes.active_color = attr
    xyz = np.empty((len(g.vertices),3),dtype=np.float32)
    g.vertices.foreach_get("co", xyz.ravel())
    assert np.isfinite(xyz).all() and np.isfinite(rgba).all()
    assert len(g.polygons)*3==n, "Only original triangles are expected here"
    missing = not g.uv_layers
    uv = g.uv_layers.new(name=original_uv) if missing else g.uv_layers.active
    assert len(g.uv_layers) == 1 and uv.name == original_uv
    g.uv_layers.active = uv
    uv.active_render = True
    if missing:
        assert all(not meta["materials"][slot_names[m.name]]["textured"] for m in g.materials)
        # These triangles use color attributes only. A full rank per-corner
        # basis avoids the end-on projection of tiny cylindrical hair meshes.
        new_uv = np.tile(np.array([[.25,.25],[.75,.25],[.25,.75]],dtype="f4"),(n//3,1))
        uv.data.foreach_set("uv", new_uv.ravel())
    def uvdata():
        values = np.empty((n//3,3,2),dtype=np.float32)
        uv.data.foreach_get("uv",values.ravel())
        return values
    def area(values):
        f = values.astype(np.float64)
        a, b = f[:,1]-f[:,0], f[:,2]-f[:,0]
        return .5*np.abs(a[:,0]*b[:,1] - a[:,1]*b[:,0])
    orig = uvdata()
    bad = area(orig) < 1e-12
    repaired = 0
    if bad.any() and obj == bust:
        # Move only the tip of a sliver along the normal to its longest UV
        # edge. A fully collapsed texel gets two tiny orthogonal offsets.
        revised = orig.copy()
        for idx in np.flatnonzero(bad):
            v = revised[idx]
            a,b,c = max(((0,1,2),(1,2,0),(2,0,1)),key=lambda p:np.linalg.norm(v[p[1]]-v[p[0]]))
            d = v[b]-v[a]
            if np.linalg.norm(d)<1e-5:
                v[b] = v[a]+[1/32768.,0.]
                d = v[b]-v[a]
            v[c] += np.array([-d[1],d[0]]) / (32768.*np.linalg.norm(d))
        uv.data.foreach_set("uv", revised.ravel())
        assert np.array_equal(uvdata()[~bad],orig[~bad])
        repaired = int(bad.sum())
    meta["UV"]["triangles"][obj.name]={"added":n//3 if missing else 0,
        "repaired":repaired,"remaining":int((area(uvdata())<1e-12).sum())}
    assert len(g.loops) == n
    after = np.empty_like(xyz)
    g.vertices.foreach_get("co",after.ravel())
    indices = np.empty_like(ids)
    g.loops.foreach_get("vertex_index",indices)
    assert np.array_equal(xyz,after) and np.array_equal(indices,ids)
    meta["components"].append({"name":obj.name,"triangles":len(g.loop_triangles),
                               "colors":has_color,"lowCm":(100*xyz.min(axis=0)).tolist(),
                               "highCm":(100*xyz.max(axis=0)).tolist()})
    for m in g.materials:
        assert m.name in slot_names, (m.name, slot_names)
        slot = slot_names[m.name]
        if meta["materials"][slot]["vertex"]:
            assert has_color, "Missing vertex pigment on "+obj.name
    obj.shape_key_add(name='Basis',from_mix=False)
    for key,coords in shapes.items():
        pose=coords.get(obj.name,rest[obj.name])
        new=(pose[:,[0,2,1]]*[factor,-factor,factor]).astype('f')
        assert np.isfinite(new).all()
        obj.shape_key_add(name=key,from_mix=False).data.foreach_set('co',new.ravel())
meta['facial']=generate(bust,settings,out/'G_Facial.abc')
for name, slot in slot_names.items():
    mat = bpy.data.materials[name]
    mat.name = slot
    # UE assigns the source GLB materials explicitly, without FBX sidecars.
    if mat.node_tree:
        mat.node_tree.nodes.clear()
bpy.ops.object.select_all(action="DESELECT")
for obj in meshes:
    obj.select_set(True)
bpy.context.view_layer.objects.active = bust
if len(meshes)>1:
    assert "FINISHED" in bpy.ops.object.join()
bust.name = bust.data.name = "SM_Bust"
bpy.context.view_layer.update()
meta["triangles"] = len(bust.data.loop_triangles)
meta["sizeCm"] = [100.*v for v in bust.dimensions]
assert sum(c["triangles"] for c in meta["components"]) == meta["triangles"]
assert np.isfinite(meta["sizeCm"]).all() and min(meta["sizeCm"])>0
assert set(m.name for m in bust.data.materials) == set(meta["materials"])
g=bust.data
assert len(g.uv_layers)==1 and g.uv_layers.active.name==original_uv
seed=np.empty((len(g.loops),3),dtype="f4")
g.attributes["referenceNormal"].data.foreach_get("vector",seed.ravel())
g.attributes.remove(g.attributes["referenceNormal"])
g.calc_tangents(uvmap=original_uv)
meta["basis"]={}
for key in ("normal","tangent","bitangent"):
    v = np.empty((len(g.loops),3),dtype=np.float32)
    g.loops.foreach_get(key,v.ravel())
    l = np.linalg.norm(v,axis=1)
    assert np.isfinite(l).all()
    meta["basis"][key]={"minLength":float(l.min()),"short":int((l<1e-4).sum())}
g.free_tangents()
print("BASIS",meta["basis"],"UV",meta["UV"],flush=True)
fbx = out/"SK_Bust.fbx"
assert len(g.shape_keys.key_blocks)==len(shapes)+1
bpy.ops.object.armature_add(enter_editmode=True,location=(0,0,0))
arm=bpy.context.object
arm.name='Armature'
bone=arm.data.edit_bones[0]
bone.name='Head'
bone.tail=(0,0,.1)
bpy.ops.object.mode_set(mode='OBJECT')
bust.parent=arm
bust.modifiers.new(name='Skin',type='ARMATURE').object=arm
bust.vertex_groups.new(name='Head').add(list(range(len(g.vertices))),1.,'REPLACE')
bust.name=bust.data.name='SK_Bust'
bust.select_set(True)
assert "FINISHED" in bpy.ops.export_scene.fbx(
    filepath=str(fbx), use_selection=True, object_types={"MESH","ARMATURE"},add_leaf_bones=False,
    axis_forward="-Y", axis_up="Z", apply_unit_scale=True, apply_scale_options="FBX_SCALE_UNITS",
    use_mesh_modifiers=False, mesh_smooth_type="FACE", use_tspace=True, use_custom_props=False, bake_anim=False,
    path_mode="STRIP", colors_type="LINEAR", prioritize_active_color=True)
meta["basisRecovery"]=ensure_valid_basis(fbx,seed)
bpy.ops.wm.read_factory_settings(use_empty=True)
assert "FINISHED" in bpy.ops.import_scene.fbx(filepath=str(fbx), colors_type="LINEAR")
check, = [o for o in bpy.context.scene.objects if o.type == "MESH"]
g = check.data
assert len(g.loop_triangles) == meta["triangles"]
assert len(g.uv_layers)==1 and g.uv_layers.active.name==original_uv
assert set(m.name for m in g.materials) == set(meta["materials"])
assert np.allclose(np.array(check.dimensions)*100.,meta["sizeCm"],atol=.005) and g.uv_layers
attr = g.color_attributes.active_color
assert attr
rgba = np.empty((len(attr.data), 4), dtype=np.float32)
attr.data.foreach_get("color", rgba.ravel())
if vertex_materials:
    assert np.ptp(rgba[:,:3])>.01
meta["roundtrip"] = {"triangles":len(g.loop_triangles), "colors":len(rgba), "uv":len(g.uv_layers),
                     "minRGB":rgba[:,:3].min(axis=0).tolist(),"maxRGB":rgba[:,:3].max(axis=0).tolist()}
(out/"Bust.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
assert len(g.shape_keys.key_blocks)==len(shapes)+1
print('BUST_OK',meta['roundtrip'],meta['channels'],flush=True)
write_package(out,meta)
