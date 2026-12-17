"""Export the locked, static v31 Meshy comparison head. Run with Blender 5.2.

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  --python blender/export_meshy_reference.py -- <verified-v31.blend> [output.glb]

Uses the original rest geometry, hair and beard, without the separate body.
The v48 A-pose preview supplies only the target coordinate system. The rigid
eye registration is shared by all parts. No rig, source file, or UVs are edited.
"""
import hashlib
import json
from pathlib import Path
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from export_preview import Asset, STUDIO, point_transform, unit, values

SOURCE_HASH = "033a8e48ad2fbd39beb43f79a6bc651826d428d5bceec2b7f8eeda676091191e"
HEAD = "Head_Meshy"
EYES = ("Eye_L", "Eye_R")
PARTS = (HEAD, *EYES, "Eyelids", "Mouth_Inside")
OUTPUT = STUDIO.parent / "reference" / "meshy-original.glb"


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def eye_positions(raw):
    length = int.from_bytes(raw[12:16], "little")
    doc = json.loads(raw[20:20+length])
    points = []
    for name in EYES:
        mesh = next(m for m in doc["meshes"] if m["name"] == name)
        accessor = doc["accessors"][mesh["primitives"][0]["attributes"]["POSITION"]]
        view = doc["bufferViews"][accessor["bufferView"]]
        assert accessor["componentType"] == 5126 and accessor["type"] == "VEC3"
        assert view.get("byteStride", 12) == 12
        start = 28 + length + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        points.append(np.frombuffer(raw, "<f4", count=3*accessor["count"], offset=start).reshape(-1, 3))
    return np.vstack(points).astype("f8")


def coordinates(ob):
    return point_transform(values(ob.data.vertices, "co", 3), np.array(ob.matrix_world, dtype="f8"))


def align(objects):
    # Use the center of each globe, independent of its gaze direction.
    # Preserve vertical in the rest pose, as in the editor's head centering.
    src = np.vstack([coordinates(objects[k]) for k in EYES])
    target = eye_positions((STUDIO / "brandon.glb").read_bytes())
    assert src.shape == target.shape == (2980, 3)
    src = src.reshape(2, -1, 3).mean(axis=1)
    target = target.reshape(2, -1, 3).mean(axis=1)
    a, b = src.mean(0), target.mean(0)
    dx, dy, _ = src[0]-src[1]
    tx, _, tz = target[0]-target[1]
    theta = np.arctan2(dy, dx) + np.arctan2(tz, tx)
    c, s = np.cos(theta), np.sin(theta)
    rotation = np.array([[c,s,0.], [0.,0.,1.], [s,-c,0.]])
    assert abs(np.linalg.det(rotation) - 1.) < 1e-10
    transform = np.column_stack([rotation, b - rotation @ a])
    error = np.linalg.norm(point_transform(src, transform)-target, axis=1).max()
    print("Maximum eye center error (mm)", error*1000.)
    assert error < 2.e-6, "Unexpected studio eye geometry"
    return transform


def original_texture(asset, node):
    # Embed the original packed PNG or JPEG byte for byte. Blender's image
    # save API would apply a second encode and could change the reference.
    image = node.image
    if image.name not in asset.images:
        raw = image.packed_file.data
        mime = {"PNG": "image/png", "JPEG": "image/jpeg"}[image.file_format]
        src = asset.append("images", dict(name=image.name, mimeType=mime,
                           bufferView=asset.view(raw), extras={"sha256": hashlib.sha256(raw).hexdigest()}))
        asset.images[image.name] = asset.append("textures", dict(source=src))
    return {"index": asset.images[image.name]}


def material(asset, part, slot, mat):
    nodes = mat.node_tree.nodes
    bsdf = nodes["Principled BSDF"].inputs
    color = bsdf["Base Color"]
    tint = [1., 1., 1.] if color.is_linked else list(color.default_value[:3])
    name = part if slot == 0 else mat.name
    index = asset.material(name, tint, roughness=bsdf["Roughness"].default_value)
    out = asset.doc["materials"][index]
    pbr = out["pbrMetallicRoughness"]
    if part == HEAD and slot == 0:
        # prepareMeshyReference supplies the two mask operations from the
        # source node graph. All 4K maps stay in their original UV layout.
        pbr["baseColorTexture"] = original_texture(asset, nodes["Image Texture"])
        pbr["metallicRoughnessTexture"] = original_texture(asset, nodes["Image Texture.001"])
        pbr["roughnessFactor"] = pbr["metallicFactor"] = 1.
        out["normalTexture"] = original_texture(asset, nodes["Image Texture.002"])
    elif color.is_linked:
        pbr["baseColorTexture"] = original_texture(asset, color.links[0].from_node)
    return index


def export_part(asset, name, ob):
    mesh = ob.data
    mesh.calc_loop_triangles()
    loops = values(mesh.loop_triangles, "loops", 3, "i4")
    vertex = values(mesh.loops, "vertex_index", 1, "i4").ravel()
    slot = values(mesh.loop_triangles, "material_index", 1, "i4").ravel()
    uv = values(mesh.uv_layers.active.data, "uv", 2)
    uv[:, 1] = 1. - uv[:, 1]
    mat = np.array(ob.matrix_world, dtype="f8")[:3, :3]
    normal = unit(values(mesh.corner_normals, "vector", 3) @ np.linalg.inv(mat))
    # The scan includes tiny zero-area fragments. Preserve those triangles
    # and assign a unit direction only to the undefined corner normals.
    missing = np.linalg.norm(normal, axis=1) < .9
    normal[missing] = (0., -1., 0.)
    # Use triangle corners throughout. The original head contains n-gons,
    # for which Blender can only compute Mikk tangents after tessellation.
    vertex = vertex[loops.ravel()]
    uv = uv[loops.ravel()]
    normal = normal[loops.ravel()]
    key = [vertex, uv, normal]
    tangents = None
    if name == HEAD:
        tmp = bpy.data.meshes.new("Reference tangent space")
        try:
            tmp.from_pydata(coordinates(ob).tolist(), [], vertex.reshape(-1, 3).tolist())
            tmp.update()
            atlas = tmp.uv_layers.new()
            atlas.data.foreach_set("uv", values(mesh.uv_layers.active.data, "uv", 2)[loops.ravel()].ravel())
            tmp.polygons.foreach_set("use_smooth", np.ones(len(tmp.polygons), dtype=bool))
            tmp.normals_split_custom_set(normal.tolist())
            tmp.calc_tangents(uvmap=atlas.name)
            tangent = values(tmp.loops, "tangent", 3).astype("f8")
            sign = values(tmp.loops, "bitangent_sign", 1)
        finally:
            bpy.data.meshes.remove(tmp)
        # A double cross avoids cancellation on almost collinear scan edges.
        tangent = np.cross(normal, np.cross(tangent, normal))
        bad = np.linalg.norm(tangent, axis=1) < 1e-6
        tangent[bad] = np.cross(normal[bad], np.eye(3)[np.abs(normal[bad]).argmin(1)])
        tangents = np.column_stack([unit(tangent), np.where(sign < 0, -1., 1.)])
        key.append(tangents)
    # One glTF index addresses all attributes. Split only at actual UV,
    # tangent and normal discontinuities, preserving every face corner.
    _, ids, inverse = np.unique(np.column_stack(key), axis=0, return_index=True, return_inverse=True)
    triangles = inverse.reshape(-1, 3)
    assert np.array_equal(vertex[ids][triangles], values(mesh.loop_triangles, "vertices", 3, "i4"))
    assert np.array_equal(uv[ids][triangles.ravel()], uv)
    parts = [(triangles[slot == i], material(asset, name, i, m)) for i, m in enumerate(mesh.materials)]
    asset.mesh(name, coordinates(ob)[vertex[ids]], normal[ids], parts, uv=uv[ids],
               tangents=tangents[ids] if tangents is not None else None)
    if name == HEAD:
        mask = mesh.color_attributes["Skin_cleanup_mask"]
        assert mask.domain == "POINT"
        rg = values(mask.data, "color", 4)[vertex[ids], :2]
        attr = asset.doc["meshes"][-1]["primitives"][0]["attributes"]
        attr["_SKIN_CLEANUP"] = asset.accessor(rg)
    print("Preserved", name, len(mesh.vertices), "original vertices,", missing.sum(), "undefined normals")


def main():
    args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    source = Path(args[0]).resolve() if args else HERE.parents[1] / "meshy-baseline-v31/Brandon-original-Meshy-baseline.blend"
    output = Path(args[1]).resolve() if len(args) > 1 else OUTPUT
    if digest(source) != SOURCE_HASH:
        raise ValueError("Expected the verified, unmodified v31 Meshy reference.")
    if output.suffix.lower() != ".glb" or output.exists():
        raise ValueError("Choose a new .glb path. Existing references are protected.")
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    graph = bpy.context.evaluated_depsgraph_get()
    objects = {name: bpy.context.scene.objects[name].evaluated_get(graph) for name in PARTS}
    alignment = align(objects)
    meta = dict(source="Meshy v31", sourceSHA256=SOURCE_HASH, sourceToStudio=alignment.tolist())
    asset = Asset(alignment, meta)
    asset.doc["scenes"][0]["name"] = "Meshy original"
    for name, ob in objects.items():
        export_part(asset, name, ob)
    asset.write(output)
    print("SHA-256", digest(output))


if __name__ == "__main__":
    main()
