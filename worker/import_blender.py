"""Open and run in Blender 5.2 after extracting a trusted Forma3D scene ZIP."""
import hashlib
import json
import math
import re
from pathlib import Path

import bpy
import numpy as np
from mathutils import Quaternion, Vector


def sources(root, doc):
    if doc.get("schema") != "forma3d/scene/1" or doc.get("fps") not in (24, 25, 30, 60):
        raise ValueError("Check the Forma3D scene manifest.")
    result = {}
    for asset in doc["assets"]:
        path = (root / asset["file"]).resolve()
        if not path.is_relative_to(root) or path.suffix != ".glb" or path.stat().st_size != asset["bytes"]:
            raise ValueError("Check the extracted GLB files.")
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != asset["sha256"]:
            raise ValueError("Damaged GLB file: " + path.name)
        result[asset["id"]] = path
    return result


# Three uses Y up and Blender uses Z up. A glTF camera looks down local
# -Z in both tools. Mesh coordinates are already converted by the importer.
UP = Quaternion((1, 0, 0), math.pi / 2)


def transform(obj, row, frame=None, camera=False):
    x, y, z, qx, qy, qz, qw = row[:7]
    obj.location = Vector((x, -z, y))
    obj.rotation_mode = "QUATERNION"
    rotation = UP @ Quaternion((qw, qx, qy, qz))
    if not camera:
        rotation = rotation @ UP.conjugated()
    if obj.rotation_quaternion.dot(rotation) < 0:
        rotation.negate()
    obj.rotation_quaternion = rotation
    if frame is not None:
        for key in ("location", "rotation_quaternion"):
            obj.keyframe_insert(data_path=key, frame=frame)


def placement(pose):
    z, minus_x, y = pose["position"]
    minus_qz, qx, minus_qy, qw = pose["quaternion"]
    return [-minus_x / 100, y / 100, z / 100, qx, -minus_qy, -minus_qz, qw]


def offset_actions(objects, frames):
    seen = set()
    for obj in objects:
        for owner in (obj, getattr(obj.data, "shape_keys", None)):
            data = getattr(owner, "animation_data", None)
            if not data or not data.action or data.action in seen:
                continue
            seen.add(data.action)
            for layer in data.action.layers:
                for strip in layer.strips:
                    for bag in strip.channelbags:
                        for curve in bag.fcurves:
                            for point in curve.keyframe_points:
                                point.co.x += frames
                            curve.update()


def import_part(scene, title, path, component):
    original = set(bpy.data.objects)
    result = bpy.ops.import_scene.gltf(filepath=str(path), import_pack_images=True, disable_bone_shape=True)
    objects = set(bpy.data.objects) - original
    if "FINISHED" not in result or not any(o.type == "MESH" for o in objects):
        raise ValueError("Failed to import " + path.name)
    if component.get("startSeconds"):
        offset_actions(objects, scene.render.fps * component["startSeconds"])
    parent = bpy.data.objects.new(title, None)
    scene.collection.objects.link(parent)
    parent.empty_display_size = .08
    for obj in objects:
        if obj.parent not in objects:
            obj.parent = parent
    pose = component["unrealWorld"]
    parent.scale = (pose["scale"],) * 3
    transform(parent, placement(pose))
    for frame, row in enumerate(component.get("worldKeys", [])):
        transform(parent, row, frame)
    regions = {}
    for guide in component.get("guides", []):
        mesh = next((obj for obj in objects if obj.type == 'MESH' and obj.get('formaGuideNode') == guide['id']), None)
        if not mesh:
            raise ValueError("Could not attach the hair or clothing movement to " + title)
        # Multiple garment panels on the same skinned body frequently use
        # identical spring tracks. Share the 24 full-mesh shape keys.
        track = np.asarray(guide['keys'], np.int32).tobytes()
        regions.setdefault((mesh, guide['kind'], track), []).append(guide)
    for (mesh, _, _), group in regions.items():
        apply_guides(mesh, group)


def guide_basis(obj, points, guide, basis):
    data = obj.data
    slot = guide['slot']
    if len(data.materials) > 1:
        indices = np.empty(len(data.loops), np.int32)
        materials = np.empty(len(data.polygons), np.int32)
        counts = np.empty(len(data.polygons), np.int32)
        data.polygons.foreach_get('material_index', materials)
        data.polygons.foreach_get('loop_total', counts)
        data.loops.foreach_get('vertex_index', indices)
        ids = np.unique(indices[np.repeat(materials == slot, counts)])
        if not len(ids):
            raise ValueError("A moving material slot is missing on " + obj.name)
    else:
        ids = np.arange(len(points))
    p = points[ids]
    lo, hi = p.min(axis=0), p.max(axis=0)
    center = (lo + hi) * .5
    sector = (np.arctan2(center[1] - p[:, 1], p[:, 0] - center[0]) / math.tau + 1) * 8
    down = np.clip((hi[2] - p[:, 2]) / max(.0001, hi[2] - lo[2]), 0, 1)
    weight = down * down * (3 - 2 * down)
    if guide['kind'] == 'hair':
        flex = data.attributes.get('_FORMA_FLEX') or data.attributes.get('_forma_flex')
        if flex and flex.data_type == 'FLOAT' and flex.domain == 'POINT':
            values = np.empty(len(points), np.float32)
            flex.data.foreach_get('value', values)
            weight = np.clip(values[ids], 0, 1)
        else:
            material = data.materials[slot] if slot < len(data.materials) else None
            weight *= .12 if material and re.search('crop|bun|sweep', material.name, re.I) else .56
    for i in range(8):
        # One full shape unit is 10 cm, the excitation never exceeds 8 cm.
        distance = np.abs((sector - i + 4) % 8 - 4)
        basis[i, ids] = np.maximum(0, 1 - distance) * weight * (.1 / guide['scale'])


def apply_guides(obj, guides):
    """Rebuild the eight-direction spring basis in Blender's Z-up bind space."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    data = obj.data
    if not data.shape_keys:
        obj.shape_key_add(name='Basis', from_mix=False)
    points = np.empty((len(data.vertices), 3), np.float32)
    data.shape_keys.reference_key.data.foreach_get('co', points.ravel())
    basis = np.zeros((8, len(points)), np.float32)
    for region in guides:
        guide_basis(obj, points, region, basis)
    guide = guides[0]
    slot = guide['slot']
    tracks = np.asarray(guide['keys'], np.float32) / 100000.0
    for i, influence in enumerate(basis):
        if not influence.any():
            continue
        for axis, (coord, sign) in enumerate(((0, 1), (2, 1), (1, -1))):
            values = tracks[:, i * 3 + axis]
            if not values.any():
                continue
            key = obj.shape_key_add(name=f"Forma {guide['kind']} {slot} {i} {'XYZ'[axis]}", from_mix=False)
            key.slider_min = -1
            target = points.copy()
            target[:, coord] += sign * influence
            key.data.foreach_set('co', target.ravel())
            key.value = values[0]
            key.keyframe_insert(data_path='value', frame=0)
            anim = data.shape_keys.animation_data
            bag = anim.action.layers[0].strips[0].channelbag(anim.action_slot)
            curve = bag.fcurves.find(key.path_from_id('value'))
            curve.keyframe_points.add(len(values) - 1)
            coordinates = np.column_stack((np.arange(len(values), dtype=np.float32), values))
            curve.keyframe_points.foreach_set('co', coordinates.ravel())
            for point in curve.keyframe_points:
                point.interpolation = 'LINEAR'
            curve.update()


def prepare_look(scene, doc):
    # The download embeds the two shipped modules here. Local rendering
    # imports them from the installed worker directory only.
    from portrait_skin import refine
    from cycles_look import apply_look
    refine([obj for obj in scene.objects if obj.type == 'MESH'])
    scene.render.engine = 'CYCLES'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = doc.get('lighting', {}).get('exposure', 0)
    scene.render.use_motion_blur = True
    scene.render.motion_blur_shutter = .5
    apply_look(scene, doc)


def camera_sample(camera, row, frame=None):
    transform(camera, row, frame, camera=True)
    data = camera.data
    fov, focus, aperture = row[7:10]
    data.lens = data.sensor_height / (2 * math.tan(math.radians(fov) / 2))
    data.dof.focus_distance = max(.001, focus)
    data.dof.use_dof = bool(aperture)
    data.dof.aperture_fstop = max(.1, data.lens / aperture) if aperture else 128
    if frame is not None:
        for key in ("lens", "dof.focus_distance", "dof.use_dof", "dof.aperture_fstop"):
            data.keyframe_insert(data_path=key, frame=frame)


def install_cameras(scene, doc):
    views = {v["id"]: v for v in doc.get("cameraViews", [])}
    if not views:
        return
    cuts, cameras = doc.get("cameraCuts", []), {}
    first = views[cuts[0]["cameraId"]] if cuts else next(iter(views.values()))
    scene.render.resolution_x, scene.render.resolution_y = first["width"], first["height"]
    scene.render.resolution_percentage = 100
    def make_camera(view):
        data = bpy.data.cameras.new(view["name"])
        cam = bpy.data.objects.new(view["name"], data)
        scene.collection.objects.link(cam)
        data.sensor_fit = "VERTICAL"
        data.sensor_height = 36 * view["height"] / view["width"]
        data.clip_start, data.clip_end = .001, 10000
        focus = math.dist(view["position"], view["target"])
        camera_sample(cam, view["position"] + view["quaternion"] + [view["fov"], focus, 0])
        return cam

    for key, view in views.items():
        cameras[key] = make_camera(view)
    samples = doc.get("baked", {}).get("cameras", [])
    used = set()
    for i, cut in enumerate(cuts):
        # The same saved view can track different subjects on consecutive
        # shots. Separate actions avoid interpolating through a cut during
        # the shutter interval, including focus and aperture changes.
        key = cut["cameraId"]
        camera = make_camera(views[key]) if key in used and samples else cameras[key]
        used.add(key)
        start = math.ceil(cut["startSeconds"] * doc["fps"] - 1.e-8)
        end = math.ceil(cut["endSeconds"] * doc["fps"] - 1.e-8) if i + 1 < len(cuts) else len(samples)
        marker = scene.timeline_markers.new(camera.name, frame=start)
        marker.camera = camera
        for frame in range(start, min(end, len(samples))):
            camera_sample(camera, samples[frame], frame)
    scene.camera = cameras[first["id"]]


def import_scene(directory):
    root = Path(directory).resolve()
    doc = json.loads((root / "Scene.forma.json").read_text(encoding="utf-8"))
    paths = sources(root, doc)
    previous = bpy.context.window.scene
    scene = bpy.data.scenes.new(doc["name"])
    bpy.context.window.scene = scene
    try:
        scene.render.fps, scene.render.fps_base = doc["fps"], 1.
        scene.frame_start = 0
        scene.frame_set(0)
        for instance in doc["instances"]:
            for part in instance["components"]:
                import_part(scene, instance["name"], paths[part["assetId"]], part)
        end = doc.get("durationSeconds") or max((a.get("duration", 0) for asset in doc["assets"]
                                                for a in asset["animations"]), default=0)
        scene.frame_end = max(0, math.ceil(end * doc["fps"] - 1.e-8) - 1)
        install_cameras(scene, doc)
        scene.frame_set(0)
        prepare_look(scene, doc)
        print("Forma3D imported", scene.name, "at", doc["fps"], "fps. Review and save as a new file.")
        return scene
    except Exception:
        bpy.context.window.scene = previous
        bpy.data.scenes.remove(scene)
        raise


if __name__ == "__main__":
    # The Text Editor can report a virtual __file__ inside a .blend.
    text = getattr(bpy.context.space_data, "text", None)
    script = bpy.path.abspath(text.filepath) if text and text.filepath else __file__
    import_scene(Path(script).resolve().parent)
