"""Reopen the preview in an isolated factory scene. Add -- --render for local QA."""
from pathlib import Path
import sys
import json
import struct

import bpy
from mathutils import Vector

here = Path(__file__).resolve().parent
path = here.parent / "public" / "studio" / "brandon.glb"
raw = path.read_bytes()
magic, version, size, length, kind = struct.unpack_from("<4sIII4s", raw)
assert (magic, version, size, kind) == (b"glTF", 2, len(raw), b"JSON")
doc = json.loads(raw[20:20 + length])
assert len(doc["buffers"]) == 1 and "uri" not in doc["buffers"][0]
assert all("bufferView" in item and "uri" not in item for item in doc["images"])
for view in doc["bufferViews"]:
    assert view["byteOffset"] % 4 == 0
    assert view["byteOffset"] + view["byteLength"] <= doc["buffers"][0]["byteLength"]
assert not any(k in doc for k in ("skins", "animations", "extensionsRequired"))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(path))
scene = bpy.context.scene
objects = scene.objects
hair = [f"Hair_{i}" for i in range(1, 5)]
assert set(hair + ["Head", "Beard", "Shirt", "Eye_L", "Eye_R", "Shoe_L", "Shoe_R"]).issubset(objects.keys())
assert set(["Shirt", "ShirtTrim", "ShirtThread"]).issubset(bpy.data.materials.keys())
for key in ["Head", "Beard", *hair]:
    assert objects[key].data.color_attributes
for key in ["Eye_L", "Eye_R", "Arms", "Shoe_L", "Shoe_R"]:
    assert objects[key].data.uv_layers
assert all(not ob.data.validate(verbose=True) for ob in objects if ob.type == "MESH")
print("Valid GLB:", len(raw), "bytes,", len(doc["images"]), "textures,",
      len(objects), "nodes,", sum(len(ob.data.polygons) for ob in objects), "triangles", flush=True)

if "--render" in sys.argv:
    def place(name, data, pos, target):
        ob = bpy.data.objects.new(name, data)
        scene.collection.objects.link(ob)
        ob.location = pos
        ob.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        return ob

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 4
    scene.cycles.max_bounces = 2
    scene.cycles.use_denoising = True
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 10
    scene.world = bpy.data.worlds.new("Slate")
    scene.world.color = (.092, .117, .17)
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 510
    scene.render.resolution_y = 580
    scene.render.image_settings.file_format = "PNG"
    for pos, energy, tint, radius in [
        ((-.7, -1.2, 2.35), 53, (1., .93, .90), 1.25),
        ((.9, -.8, 1.95), 28, (.78, .85, 1.), 1.),
        ((.5, .86, 2.2), 70, (.8, .9, 1.), .8)
    ]:
        lamp = bpy.data.lights.new("Softbox", "AREA")
        lamp.energy, lamp.color, lamp.size = energy, tint, radius
        place("Lamp", lamp, pos, (0., 0., 1.53))
    camera = bpy.data.cameras.new("Camera")
    camera.lens = 87
    scene.camera = place("Camera", camera, (.42, -1.1, 1.6), (0, -.025, 1.565))
    for style in [1, 2, 3, 4, 0]:
        for index, key in enumerate(hair, 1):
            objects[key].hide_render = index != style
        scene.render.filepath = str(here / f"qa-{style}.png")
        bpy.ops.render.render(write_still=True)
    objects["Hair_3"].hide_render = False
    camera.type = "ORTHO"
    camera.ortho_scale = 1.985
    scene.render.resolution_x = 430
    scene.render.resolution_y = 850
    for label, eye in [("front", (.03, -3., .95)), ("back", (.03, 3., .95))]:
        scene.camera.location = eye
        scene.camera.rotation_euler = (Vector((.03, -.03, .9)) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(here / f"qa-{label}.png")
        bpy.ops.render.render(write_still=True)
