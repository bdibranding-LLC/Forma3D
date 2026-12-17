"""Build the posed character viewer assets in Blender 5.2 background mode.

Run on a factory-startup instance with --disable-autoexec. The source is only
read in memory. No .blend file is saved and the viewport asset has no scripts.
By default rebuild all poses. Pass e.g. -- a t to rebuild individual poses.
"""
from pathlib import Path
import json
import struct
import sys
import tempfile

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parent / "worker"))
from display_pose import apply_display_pose
from head_surface import refine_head
from eyelid_detail import refine_lids
from ear_detail import refine_ears
from tear_detail import line_eyes, LINING, LINING_COLOR
from skin_detail import apply_skin_detail
from beard_fit import fit_beard, export_fibers
from pose_alignment import capture, aligned_pose, drape_parameters

SOURCE = HERE.parent / "studio" / "Brandon-Hair-v48" / "Brandon-hair-v48.blend"
if not SOURCE.is_file():
    SOURCE = HERE.parents[1] / "Brandon-Hair-v48" / "Brandon-hair-v48.blend"
STUDIO = HERE.parent / "public" / "studio"
DESTINATIONS = {"a": "brandon.glb", "t": "brandon-t.glb", "relaxed": "brandon-relaxed.glb"}
HEAD = "Brandon | unified head and neck"
BEARD = "Me3D beard | trimmed cosmetic perimeter"
HAIRSTYLES = ["Hair A | Swept straight", "Hair B | Long wavy",
              "Brandon | Long hair", "Brandon | swept-back groom"]


def values(collection, name, width, dtype="f4"):
    array = np.empty(len(collection) * width, dtype)
    collection.foreach_get(name, array)
    return array.reshape(-1, width)


def unit(array):
    return array / np.maximum(np.linalg.norm(array, axis=-1, keepdims=True), 1e-10)


def point_transform(points, matrix):
    return points @ matrix[:3, :3].T + matrix[:3, 3]


class Asset:
    """Minimal GLB writer using aligned little-endian buffers and embedded textures."""
    def __init__(self, alignment, extras):
        self.alignment = alignment
        self.data = bytearray()
        self.doc = dict(asset=dict(version="2.0", generator="Local character preview"),
                        scene=0, scenes=[dict(name="Brandon", nodes=[], extras=extras)],
                        nodes=[], meshes=[], materials=[], textures=[], images=[],
                        bufferViews=[], accessors=[])
        self.images = {}

    def append(self, group, obj):
        self.doc[group].append(obj)
        return len(self.doc[group]) - 1

    def view(self, data):
        self.data.extend(bytes(-len(self.data) % 4))
        view = dict(buffer=0, byteOffset=len(self.data), byteLength=len(data))
        self.data.extend(data)
        return self.append("bufferViews", view)

    def accessor(self, array, bounds=False):
        assert np.isfinite(array).all() and len(array)
        kind = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}[array.shape[1]]
        t = {"float32": 5126, "uint16": 5123, "uint32": 5125, "uint8": 5121}[array.dtype.name]
        spec = dict(bufferView=self.view(array.tobytes()), componentType=t,
                    type=kind, count=len(array))
        if t == 5121:
            spec.update(normalized=True)
        if bounds:
            spec.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        return self.append("accessors", spec)

    def image(self, name, texture, resolution, lossless=False):
        if texture.name not in self.images:
            width, height = texture.size
            scale = min(1., resolution / max(width, height))
            if scale < 1.:
                texture.scale(round(width * scale), round(height * scale))
            with tempfile.TemporaryDirectory(dir=HERE) as folder:
                path = Path(folder) / ("map.png" if lossless else "map.jpg")
                texture.file_format = "PNG" if lossless else "JPEG"
                texture.save(filepath=str(path), quality=95)
                data = path.read_bytes()
            mime = "image/png" if lossless else "image/jpeg"
            assert data.startswith(b"\x89PNG" if lossless else b"\xff\xd8")
            source = self.append("images", dict(name=name, mimeType=mime,
                                                bufferView=self.view(data)))
            self.images[texture.name] = self.append("textures", dict(source=source))
        return dict(index=self.images[texture.name])

    def material(self, name, color=(1, 1, 1), roughness=.68, texture=None,
                 resolution=512, metallic=0., double=False):
        pbr = dict(baseColorFactor=[*color, 1.], metallicFactor=metallic,
                   roughnessFactor=roughness)
        if texture is not None:
            pbr["baseColorTexture"] = self.image(name, texture, resolution)
        return self.append("materials", dict(name=name, pbrMetallicRoughness=pbr,
                                             doubleSided=double))

    def mesh(self, name, positions, normals, parts, colors=None, uv=None, tangents=None):
        alignment = self.alignment
        points = point_transform(positions, alignment).astype("f4")
        normals = unit(normals @ alignment[:3, :3].T).astype("f4")
        assert np.all(np.linalg.norm(normals, axis=1) > .98), name
        attributes = dict(POSITION=self.accessor(points, True),
                          NORMAL=self.accessor(normals))
        if colors is not None:
            rgb = np.clip(np.round(colors[:, :3] * 255), 0, 255).astype("u1")
            rgba = np.column_stack((rgb, np.full(len(rgb), 255, "u1")))
            attributes["COLOR_0"] = self.accessor(rgba)
        if uv is not None:
            attributes["TEXCOORD_0"] = self.accessor(uv.astype("f4"))
        if tangents is not None:
            tangent = unit(tangents[:, :3] @ alignment[:3, :3].T)
            attributes["TANGENT"] = self.accessor(np.column_stack((tangent, tangents[:, 3])).astype("f4"))
        primitives = []
        for indices, material in parts:
            assert indices.max() < len(points) and indices.min() >= 0
            kind = "u2" if len(points) < 65536 else "u4"
            primitives.append(dict(attributes=attributes, material=material,
                                   indices=self.accessor(indices.reshape(-1, 1).astype(kind))))
        mesh = self.append("meshes", dict(name=name, primitives=primitives))
        node = self.append("nodes", dict(name=name, mesh=mesh))
        self.doc["scenes"][0]["nodes"].append(node)
        print(name, len(points), "vertices", sum(len(i) for i, _ in parts), "triangles",
              np.round([points.min(0), points.max(0)], 4).tolist(), flush=True)

    def write(self, path):
        self.data.extend(bytes(-len(self.data) % 4))
        self.doc["buffers"] = [dict(byteLength=len(self.data))]
        encoded = json.dumps(self.doc, separators=(",", ":")).encode()
        encoded += b" " * (-len(encoded) % 4)
        path.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.NamedTemporaryFile(dir=HERE, delete=False) as out:
            out.write(struct.pack("<4sII", b"glTF", 2, 28 + len(encoded) + len(self.data)))
            out.write(struct.pack("<I4s", len(encoded), b"JSON"))
            out.write(encoded)
            out.write(struct.pack("<I4s", len(self.data), b"BIN\0"))
            out.write(self.data)
        Path(out.name).replace(path)
        print("Wrote", path, path.stat().st_size, flush=True)


def bake_beard(ob):
    """Keep the original color and visibility mask on the dense beard scan."""
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    ob.hide_render = False
    mesh = ob.data
    def replace_bsdf(tree):
        shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        base = shader.inputs["Base Color"]
        emit = tree.nodes.new("ShaderNodeEmission")
        if base.is_linked:
            tree.links.new(base.links[0].from_socket, emit.inputs[0])
        else:
            emit.inputs[0].default_value = base.default_value
        for link in list(shader.outputs[0].links):
            tree.links.new(emit.outputs[0], link.to_socket)
        return emit

    for mat in mesh.materials:
        tree = mat.node_tree
        output = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output)
        emit = replace_bsdf(tree)
        tree.links.new(emit.outputs[0], output.inputs["Surface"])
    color = mesh.color_attributes.new(name="WebColor", type="FLOAT_COLOR", domain="POINT")
    mesh.color_attributes.active_color = color
    bpy.ops.object.bake(type="EMIT", target="VERTEX_COLORS")
    # The original donor scan includes patches of skin outside the hair.
    tree.links.new(tree.nodes["Mix Shader"].inputs[0].links[0].from_socket, emit.inputs[0])
    mask = mesh.color_attributes.new(name="Coverage", type="FLOAT_COLOR", domain="POINT")
    mesh.color_attributes.active_color = mask
    bpy.ops.object.bake(type="EMIT", target="VERTEX_COLORS")
    ob.hide_render = True


def evaluate(ob):
    graph = bpy.context.evaluated_depsgraph_get()
    return ob.evaluated_get(graph)


def skin_atlas(ob):
    """Pack non-overlapping UVs without disturbing the shader's six source UV sets."""
    bpy.ops.object.select_all(action="DESELECT")
    mesh = ob.data
    # Weight the atlas towards the visible face. Only a disposable UV proxy
    # compresses the torso below the collar. The posed export stays untouched.
    proxy = mesh.copy()
    coords = values(evaluate(ob).data.vertices, "co", 3)
    weight = np.clip((1.47 - coords[:, 2]) / .08, 0, 1)
    coords[:, :2] *= (1. - .76 * weight[:, None])
    coords[:, 2] += .78 * np.maximum(1.47 - coords[:, 2], 0)
    proxy.vertices.foreach_set("co", coords.ravel())
    temp = bpy.data.objects.new("Temporary UV proxy", proxy)
    bpy.context.scene.collection.objects.link(temp)
    temp.select_set(True)
    bpy.context.view_layer.objects.active = temp
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.05, island_margin=.003, area_weight=.25,
                             margin_method="FRACTION", correct_aspect=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    assert np.array_equal(values(proxy.loops, "vertex_index", 1, "i4"),
                          values(mesh.loops, "vertex_index", 1, "i4"))
    active = mesh.uv_layers.active_index
    atlas = mesh.uv_layers.new(name="WebAtlas", do_init=False)
    atlas.data.foreach_set("uv", values(proxy.uv_layers.active.data, "uv", 2).ravel())
    mesh.uv_layers.active_index = active
    bpy.data.objects.remove(temp, do_unlink=True)
    bpy.data.meshes.remove(proxy)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    ob.hide_render = False
    bpy.context.view_layer.update()


def head(asset, ob, name="Head"):
    """Capture the original layered color, surface detail and roughness per texel."""
    skin_atlas(ob)

    def bake(kind, size):
        image = bpy.data.images.new("Head " + kind, size, size, alpha=False, is_data=kind != "DIFFUSE")
        for mat in ob.data.materials:
            tree = mat.node_tree
            target = tree.nodes.new("ShaderNodeTexImage")
            target.image = image
            tree.nodes.active = target
        result = bpy.ops.object.bake(type=kind, target="IMAGE_TEXTURES", uv_layer="WebAtlas",
                                     margin_type="EXTEND", margin=12, normal_space="TANGENT",
                                     pass_filter={"COLOR"} if kind == "DIFFUSE" else set())
        assert "FINISHED" in result
        if kind in {"ROUGHNESS", "NORMAL"}:
            # Keep empty atlas texels from turning into shiny, slanted faces
            # when the viewer downsamples the map. Bound extreme scan normals
            # at the ears so a rim light cannot highlight inverted fragments.
            rgba = np.empty(size * size * 4, "f4")
            image.pixels.foreach_get(rgba)
            rgb = rgba.reshape(-1, 4)[:, :3]
            if kind == "ROUGHNESS":
                rgb[:] = np.maximum(rgb, .46)
            else:
                rgb[(rgb == 0).all(axis=1)] = (.5, .5, 1.)
                vector = rgb * 2. - 1.
                vector[:, 2] = np.maximum(vector[:, 2], .75)
                vector[:, :2] *= .45
                rgb[:] = .5 + .5 * unit(vector)
            image.pixels.foreach_set(rgba)
            image.update()
        return asset.image(image.name, image, size, lossless=kind == "NORMAL")

    material = asset.material("Head", roughness=1.)
    skin = asset.doc["materials"][material]
    pbr = skin["pbrMetallicRoughness"]
    pbr["baseColorTexture"] = bake("DIFFUSE", 4096)
    pbr["metallicRoughnessTexture"] = bake("ROUGHNESS", 2048)
    skin["normalTexture"] = bake("NORMAL", 4096)
    ob.hide_render = True

    evaluated = evaluate(ob)
    mesh = evaluated.data
    matrix = np.array(evaluated.matrix_world)
    mesh.calc_loop_triangles()
    mesh.calc_tangents(uvmap="WebAtlas")
    uv = values(mesh.uv_layers["WebAtlas"].data, "uv", 2)
    uv[:, 1] = 1. - uv[:, 1]
    # Preserve custom split normals and the tangent frame Cycles baked against.
    normals = unit(values(mesh.corner_normals, "vector", 3) @ np.linalg.inv(matrix[:3, :3]))
    tangent = values(mesh.loops, "tangent", 3) @ matrix[:3, :3].T
    tangent -= normals * (normals * tangent).sum(axis=1, keepdims=True)
    # Tiny degenerate UV triangles have no unique tangent direction.
    bad = np.linalg.norm(tangent, axis=1) < 1e-6
    basis = np.eye(3)[np.argmin(np.abs(normals[bad]), axis=1)]
    tangent[bad] = np.cross(normals[bad], basis)
    tangent = unit(tangent)
    signs = values(mesh.loops, "bitangent_sign", 1)
    vertices = values(mesh.loops, "vertex_index", 1, "i4").ravel()
    points = point_transform(values(mesh.vertices, "co", 3), matrix)
    loops = values(mesh.loop_triangles, "loops", 3, "i4")
    # Skip the same invalid scan fragments as the standard mesh path.
    ok = np.linalg.norm(values(mesh.vertices, "normal", 3), axis=1) > .8
    loops = loops[ok[vertices[loops]].all(axis=1)].ravel()
    keys = np.column_stack((vertices, np.round(uv * 1e6), np.round(normals * 1e4),
                            np.round(tangent * 1e4), signs)).astype("i4")
    _, ids, faces = np.unique(keys[loops], axis=0, return_index=True, return_inverse=True)
    ids = loops[ids]
    asset.mesh(name, points[vertices[ids]], normals[ids], [(faces.reshape(-1, 3), material)],
               np.ones((len(ids), 3)), uv[ids], np.column_stack((tangent[ids], signs[ids])))


def body(asset, ob, name, ratio=1., image_node=None, color=None, rough=.68, resolution=512):
    if name == "Beard":
        modifier = ob.modifiers.new("Merge scan seams", "WELD")
        modifier.merge_threshold = .000012
    if ratio < 1:
        modifier = ob.modifiers.new("Web reduction", "DECIMATE")
        modifier.ratio = ratio
        modifier.use_collapse_triangulate = True
    bpy.context.view_layer.update()
    evaluated = evaluate(ob)
    mesh = evaluated.data
    matrix = np.asarray(evaluated.matrix_world)
    points = point_transform(values(mesh.vertices, "co", 3), matrix)
    normals = unit(values(mesh.vertices, "normal", 3) @ np.linalg.inv(matrix[:3, :3]))
    mesh.calc_loop_triangles()
    triangles = values(mesh.loop_triangles, "vertices", 3, "i4")
    keep = np.all(np.linalg.norm(normals, axis=1)[triangles] > .8, axis=1)
    uv = colors = None
    if name == "Beard":
        colors = values(mesh.color_attributes["WebColor"].data, "color", 4)
        for attribute in ("Trim below ear", "Sideburn falloff", "BeardEdgeSkinFade"):
            amount = values(mesh.attributes[attribute].data, "value", 1).ravel()
            keep &= amount[triangles].mean(1) < .58
        keep &= colors[triangles, 3].mean(1) > .5
        coverage = values(mesh.color_attributes["Coverage"].data, "color", 4)[:, 0]
        keep &= coverage[triangles].mean(1) > .41
        material = asset.material(name, roughness=rough, double=True)
    elif image_node:
        tex = ob.data.materials[0].node_tree.nodes[image_node].image
        material = asset.material(name, roughness=rough, texture=tex, resolution=resolution)
        loops = values(mesh.loop_triangles, "loops", 3, "i4")
        coords = values(mesh.uv_layers.active.data, "uv", 2)[loops].reshape(-1, 2)
        coords[:, 1] = 1. - coords[:, 1]
        keys = np.column_stack((triangles.ravel(), np.round(coords * 100000).astype("i4")))
        _, ids, ids2 = np.unique(keys, axis=0, return_index=True, return_inverse=True)
        points = points[triangles.ravel()[ids]]
        normals = normals[triangles.ravel()[ids]]
        uv = coords[ids]
        triangles = ids2.reshape(-1, 3)
    elif name != "Shirt":
        material = asset.material(name, color, roughness=rough, metallic=.65 if name == "Bracelet" else 0)
    used, new = np.unique(triangles[keep].ravel(), return_inverse=True)
    points, normals = points[used], normals[used]
    if colors is not None:
        colors = colors[used]
    if uv is not None:
        uv = uv[used]
    faces = new.reshape(-1, 3)
    if name == "Shirt":
        ids = values(mesh.loop_triangles, "material_index", 1, "i4").ravel()[keep]
        parts = []
        for i, label in enumerate(["Shirt", "ShirtTrim", "ShirtThread"]):
            if not (ids == i).any():
                continue
            knit = ob.data.materials[i].node_tree.nodes["Heathered cotton"]
            tint = np.mean([x.default_value[:3] for x in list(knit.inputs)[1:3]], axis=0)
            parts.append((faces[ids == i], asset.material(label, tint.tolist(), roughness=.8, double=True)))
    else:
        parts = [(faces, material)]
    asset.mesh(name, points, normals, parts, colors, uv)


def hairstyle(asset, scene, number, collection, budget, scalp_center, rng):
    """Approximate the groom with tapered, two-sided ribbons from sampled guides."""
    scene["Hair style"] = number
    scene.update_tag()
    # Changing styles should not reevaluate any frame of the movement reel.
    bpy.context.view_layer.update()
    objects = list(bpy.data.collections[collection].objects)
    total = sum(len(ob.data.curves) for ob in objects)
    points, normals, colors, faces = [], [], [], []
    offset = 0
    for source in objects:
        ob = evaluate(source)
        cv = ob.data
        count = len(cv.curves)
        take = min(count, max(3, round(budget * count / total)))
        choice = rng.choice(count, take, replace=False)
        per = len(cv.points) // count
        assert per * count == len(cv.points)
        steps = min(per, 17 if number != 4 else 13)
        ids = np.round(np.linspace(0, per - 1, steps)).astype(int)
        all_points = values(cv.attributes["position"].data, "vector", 3)
        guides = all_points.reshape(count, per, 3)[choice][:, ids]
        guides = point_transform(guides, np.asarray(ob.matrix_world))
        tint = values(cv.attributes["FiberTint"].data, "color", 4)[choice, :3]
        tangent = unit(np.gradient(guides, axis=1))
        # Some exported guide curves repeat the last sample. Use the nearest
        # nonzero tangent so the tapered end still has a valid surface normal.
        for row in np.flatnonzero(np.any(np.linalg.norm(tangent, axis=2) < .98, axis=1)):
            good = np.flatnonzero(np.linalg.norm(tangent[row], axis=1) > .98)
            if len(good):
                nearest = np.abs(np.arange(steps)[:, None] - good).argmin(1)
                tangent[row] = tangent[row, good[nearest]]
            else:
                tangent[row] = [0, 0, -1]
        radial = guides - scalp_center
        radial[:, :, 2] = np.maximum(radial[:, :, 2], -.025)
        side = unit(np.cross(tangent, unit(radial)))
        for i in range(1, steps):
            flip = (side[:, i - 1] * side[:, i]).sum(-1) < 0
            side[flip, i] *= -1
        normal = unit(np.cross(side, tangent))
        thickness = (.00120 if number < 4 else .00104) * rng.uniform(.55, 1.36, (take, 1))
        if "flyaway" in source.name.lower():
            thickness *= .30
        t = np.linspace(0., 1., steps)
        width = thickness * np.interp(t, [0, .07, .54, .84, 1.], [.45, 1., 1., .70, .04])
        if number in (1, 2, 4):
            # At the scalp the sparse guide set needs more coverage than it
            # does at the loose ends. Keep the very fine flyaways tapered.
            scalp = np.clip((radial[:, :, 2] + .009) / .055, 0., 1.)
            width *= 1. + {1: .76, 2: .42, 4: .36}[number] * scalp
            tint *= .8
        strip = guides[:, :, None, :] + side[:, :, None, :] * width[:, :, None, None] * np.array([-1., 1.])[None, None, :, None]
        points.append(strip.reshape(-1, 3))
        normals.append(np.repeat(normal.reshape(-1, 3), 2, axis=0))
        fiber = tint[:, None, :] * np.interp(t, [0, .2, .7, 1.], [.52, .91, 1., .94])[None, :, None]
        colors.append(np.repeat(fiber.reshape(-1, 3), 2, axis=0))
        ends = np.arange(take * steps).reshape(take, steps)[:, :-1].ravel() * 2 + offset
        faces.append((ends[:, None] + [0, 1, 2, 1, 3, 2]).reshape(-1, 3))
        offset += len(points[-1])
    name = "Hair_" + str(number)
    material = asset.material(name, roughness=.73, double=True)
    asset.mesh(name, np.vstack(points), np.vstack(normals),
               [(np.vstack(faces), material)], np.vstack(colors))


def prepare_pose(pose, bare=False, relaxed_lips=False, matched=False):
    bpy.ops.wm.open_mainfile(filepath=str(SOURCE), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    scene.frame_set(1)
    bpy.context.view_layer.update()
    objects = scene.objects
    refine_head(scene)
    refine_lids(scene)
    refine_ears(scene)
    line_eyes(scene)
    if bare or relaxed_lips or matched:
        from clean_face import clean_face
        clean_face(scene, relaxed=relaxed_lips, bare=bare, matched=matched)
    apply_skin_detail(scene)
    if not bare:
        fit_beard(scene, matched=matched)
    before = capture(scene)
    apply_display_pose(scene, pose)
    alignment, hair_matrix = aligned_pose(scene, before)
    alignment, hair_matrix = np.asarray(alignment), np.asarray(hair_matrix)
    assert alignment.shape == (3, 4) and hair_matrix.shape == (4, 4)
    assert np.isfinite(hair_matrix).all() and np.isfinite(alignment).all()
    assert np.allclose(hair_matrix[:3, :3].T @ hair_matrix[:3, :3], np.eye(3), atol=1e-5)
    # The live grooms and scalp lookup stay in their original head frame.
    # Embed the frame change with the GLB for a single atomic model load.
    extras = {"pose": pose, "hairMatrix": hair_matrix.flatten(order="F").tolist(),
              "drape": drape_parameters(scene, before)}
    center = point_transform(np.array([-.005, 1.651, -.007]), hair_matrix)
    scalp_center = np.linalg.solve(alignment[:, :3], center - alignment[:, 3])
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 10
    for ob in objects:
        if ob.type in ["MESH", "CURVES"] and not ob.hide_render:
            ob.hide_render = True
    return scene, alignment, extras, scalp_center


def build(pose, relaxed_lips=False, matched=False):
    rng = np.random.default_rng(4816)
    scene, alignment, extras, scalp_center = prepare_pose(pose, relaxed_lips=relaxed_lips, matched=matched)
    objects = scene.objects
    asset = Asset(alignment, extras)
    head(asset, objects[HEAD])
    bake_beard(objects[BEARD])
    body(asset, objects[BEARD], "Beard", ratio=.24, rough=.84)
    export_fibers(asset, scene)
    body(asset, objects[LINING], "InnerEyelids", color=LINING_COLOR, rough=.5)
    for side in ["L", "R"]:
        body(asset, objects["Eye_" + side], "Eye_" + side, image_node="Image Texture", rough=.22, resolution=1024)
        body(asset, objects["Shoe_" + side], "Shoe_" + side, image_node="Image Texture.001")
    body(asset, objects["Eyelids"], "Eyelids", image_node="Image Texture", resolution=1024)
    body(asset, objects["Mouth_Inside"], "Mouth", ratio=.05, color=(.135, .036, .028))
    body(asset, objects["Brandon | petrol crew neck"], "Shirt")
    body(asset, objects["Human"], "Arms", image_node="Image Texture.005", resolution=2048)
    body(asset, objects["Human.male_casualsuit02"], "Trousers", color=(.028, .036, .05), rough=.86)
    body(asset, objects["Torso_Skin"], "Torso", image_node="Image Texture.002")
    body(asset, objects["Waistband"], "Waistband", image_node="band_colour")
    body(asset, objects["Nails"], "Nails", ratio=.3, image_node="Image Texture")
    body(asset, objects["Bracelet"], "Bracelet", color=(.71, .72, .74), rough=.29)
    for number, label in enumerate(HAIRSTYLES, 1):
        hairstyle(asset, scene, number, label, [1930, 1710, 1590, 1430][number - 1], scalp_center, rng)
    # The native face is the default glTF scene. Keep the bare-lip variant
    # separate so standard glTF viewers never draw two overlapping faces.
    # Reload the untouched rig so skin layers and shape keys are applied once.
    bare, frame, meta, _ = prepare_pose(pose, bare=True, relaxed_lips=relaxed_lips, matched=matched)
    assert np.allclose(frame, alignment) and np.allclose(meta["hairMatrix"], extras["hairMatrix"])
    asset.images.clear()  # image names repeat when Blender reloads the rig
    first = len(asset.doc["nodes"])
    head(asset, bare.objects[HEAD], "BareHead")
    body(asset, bare.objects["Mouth_Inside"], "BareMouth", ratio=.05, color=(.135, .036, .028))
    nodes = asset.doc["scenes"][0]["nodes"]
    asset.doc["scenes"].append(dict(name="BareLip", nodes=nodes[first:]))
    del nodes[first:]
    if relaxed_lips or matched:
        # Separate files keep saved appearances and the original poses intact.
        folder = STUDIO / ("photo-lips" if matched else "relaxed-lips")
        folder.mkdir(exist_ok=True)
        asset.write(folder / DESTINATIONS[pose])
        return
    asset.write(STUDIO / DESTINATIONS[pose])
    # Keep a small manifest for diagnostics without decoding the full GLBs.
    path = STUDIO / "poses.json"
    manifest = json.loads(path.read_text()) if path.exists() else {}
    manifest[pose] = extras
    path.write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    poses = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(DESTINATIONS)
    relaxed_lips = "--relaxed-lips" in poses
    matched = "--photo-lips" in poses
    if matched:
        poses.remove("--photo-lips")
        poses = poses or list(DESTINATIONS)
    if relaxed_lips:
        poses.remove("--relaxed-lips")
        poses = poses or list(DESTINATIONS)
    if not poses or not set(poses).issubset(DESTINATIONS):
        raise ValueError("Choose a, t, or relaxed.")
    for pose in poses:
        build(pose, relaxed_lips, matched)
