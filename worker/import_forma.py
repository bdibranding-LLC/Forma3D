"""Forma3D • Execute in the Unreal Engine 5.7 Editor after extracting the ZIP."""
import hashlib
import json
import math
import re
from pathlib import Path


def require(ok, message):
    if not ok:
        raise ValueError("Forma3D: " + message)


def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def checked_file(root, name):
    path = (root / name).resolve()
    require(path.is_relative_to(root) and path.is_file(), "Missing or misplaced file: " + name)
    return path


def read_package(folder):
    """Validate manifests and sources before touching the editor."""
    root = Path(folder).resolve()
    portrait = (root / "Portrait.json").is_file()
    require(portrait != (root / "Scene.forma.json").is_file(), "Extract one complete ZIP into its own directory.")
    path = checked_file(root, "Portrait.json" if portrait else "Scene.forma.json")
    doc = json.loads(path.read_text(encoding="utf-8"))
    if portrait:
        require(doc.get("schema") == "forma3d/unreal-portrait/1" and "FaceSkin" in doc["materials"], "Invalid portrait.")
        files = ["SK_Portrait.fbx", "T_Face_BaseColor.png", "T_Face_Normal.png", "T_Face_ORM.png"]
        if doc.get("groom"):
            files.append("G_Portrait.abc")
        checksum = hashlib.sha256(path.read_bytes())
        for filename in files:
            checksum.update(bytes.fromhex(digest(checked_file(root, filename))))
        key = doc.get("importKey", checksum.hexdigest()[:24])
        require(re.fullmatch("[0-9a-f]{24}", key), "Invalid portrait identifier.")
        return doc, "Portrait_" + key, checksum.hexdigest()
    require(doc.get("schema") == "forma3d/scene/1" and doc["unreal"]["quaternion"] == "xyzw" and
            doc["unreal"]["units"] == "cm", "Expected a Forma3D scene with Unreal transforms.")
    keys = set()
    for item in doc["assets"]:
        require(re.fullmatch(r"(Assets|Characters)/[a-z]+-[0-9a-f]{32}\.glb", item["file"]), "Invalid GLB path.")
        source = checked_file(root, item["file"])
        require(item["id"] not in keys and source.stat().st_size == item["bytes"] and
                digest(source) == item["sha256"], "Damaged or duplicate asset: " + item["file"])
        keys.add(item["id"])
    require(doc["instances"] and keys, "No visible objects to import.")
    baked = doc.get("baked", {})
    frames = baked.get("frames", 0)
    if baked:
        require(isinstance(frames, int) and 1 <= frames <= 216000 and doc["fps"] in (24, 25, 30, 60)
                and frame(doc["durationSeconds"], doc["fps"]) == frames, "Invalid baked duration.")
        if doc.get("cameraCuts"):
            validate_samples(baked.get("cameras", []), frames, 10)
    for instance in doc["instances"]:
        for component in instance["components"]:
            require(component["assetId"] in keys, "Missing component asset.")
            validate_pose(component["unrealWorld"])
            if "worldKeys" in component:
                validate_samples(component["worldKeys"], frames, 7)
    cameras = set()
    for camera in doc.get("cameraViews", []):
        validate_pose(camera["unrealWorld"])
        require(camera["width"] > 0 and camera["height"] > 0 and 0 < camera["unrealWorld"]["horizontalFov"] < 180,
                "Invalid camera framing.")
        cameras.add(camera["id"])
    for cut in doc.get("cameraCuts", []):
        require(cut["cameraId"] in cameras and 0 <= cut["startSeconds"] < cut["endSeconds"] and
                cut["move"] in ("cut", "linear", "smooth"), "Invalid camera cut.")
    key = hashlib.sha256(doc["source"]["projectId"].encode()).hexdigest()[:24]
    return doc, "Scene_" + key, None


def validate_pose(pose):
    xyz, q = pose["position"], pose["quaternion"]
    require(len(xyz) == 3 and len(q) == 4 and all(math.isfinite(x) for x in xyz + q) and
            abs(math.hypot(*q) - 1) < .001 and 0 < pose.get("scale", 1) < 1.e12, "Invalid Unreal transform.")


def validate_samples(samples, frames, width):
    require(frames > 0 and len(samples) == frames + 1, "Incorrect number of animation keys.")
    for row in samples:
        require(len(row) == width and all(math.isfinite(n) for n in row) and
                abs(math.hypot(*row[3:7]) - 1) < .001, "Invalid baked transform.")
        if width == 10:
            require(0 < row[7] < 180 and min(row[8:]) >= 0, "Invalid baked lens settings.")


def interchange(u, path, destination, portrait=False, animated=False):
    pipeline = u.InterchangeGenericAssetsPipeline()
    pipeline.asset_type_sub_folders = False
    pipeline.scene_name_sub_folder = False
    mesh = pipeline.mesh_pipeline
    mesh.combine_static_meshes = True
    mesh.import_morph_targets = True
    mesh.create_physics_asset = True
    common = pipeline.common_meshes_properties
    common.bake_meshes = True
    common.vertex_color_import_option = u.InterchangeVertexColorImportOption.IVCIO_REPLACE
    pipeline.animation_pipeline.import_animations = animated
    pipeline.material_pipeline.import_materials = not portrait
    if portrait:
        common.recompute_normals = False
    else:
        # UE 5.7 glTF imports (x,z,y) in cm. Forma's world assumes (z,-x,y).
        pipeline.import_offset_rotation = u.Rotator(yaw=-90)
        if animated:
            pipeline.common_skeletal_meshes_and_animations_properties.convert_statics_with_morph_targets_to_skeletals = True
    params = u.ImportAssetParameters()
    params.is_automated = True
    params.replace_existing = False
    params.override_pipelines = [u.SoftObjectPath(pipeline.get_path_name())]
    manager = u.InterchangeManager.get_interchange_manager_scripted()
    source = manager.create_source_data(str(path))
    assets = manager.import_asset(destination, source, params)
    require(assets, "Interchange failed to import " + path.name + ". Check the Output Log.")
    return list(assets)


def configure_collision(u, mesh, kind):
    tools = u.get_editor_subsystem(u.StaticMeshEditorSubsystem)
    if kind in ("room", "terrain") or not tools:
        # A solid bounding box would block the door and the entire room.
        mesh.get_editor_property("body_setup").set_editor_property(
            "collision_trace_flag", u.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
    else:
        if not tools.get_simple_collision_count(mesh) and not tools.get_convex_collision_count(mesh):
            tools.add_simple_collisions(mesh, u.ScriptingCollisionShapeType.BOX)


def source_assets(u, root, base, record, portrait=None):
    library = u.EditorAssetLibrary
    key = record["sha256"]
    path = base + "/Asset_" + key[:16]
    existing = library.does_directory_exist(path)
    if existing:
        assets = [library.load_asset(p) for p in library.list_assets(path)]
    else:
        assets = interchange(u, root / record["file"], path, bool(portrait), bool(record.get("animations")))
    meshes = [a for a in assets if isinstance(a, (u.StaticMesh, u.SkeletalMesh))]
    require(meshes, "No usable mesh in " + path + ". Check the source or choose a clean destination.")
    if existing:
        require(all(library.get_metadata_tag(m, "Forma3D.Source") == key for m in meshes),
                "An incomplete or unrelated folder exists at " + path + ". Move it before retrying.")
    else:
        if portrait:
            require(len(meshes) == 1 and isinstance(meshes[0], u.SkeletalMesh), "Portrait requires one skeletal mesh.")
            portrait_materials(u, root, path, meshes[0], portrait)
        for mesh in meshes:
            if isinstance(mesh, u.StaticMesh):
                configure_collision(u, mesh, record.get("kind"))
            library.set_metadata_tag(mesh, "Forma3D.Source", key)
        require(library.save_directory(path, only_if_is_dirty=False), "Could not save imported assets in " + path)
    animations = [a for a in assets if isinstance(a, u.AnimSequence)]
    if record.get("animations") and not animations:
        u.log_warning("Forma3D: Interchange produced no skeletal clips for " + record["file"] +
                      ". Check embedded node animation in the original GLB.")
    if len(animations) > 1:
        first = record["animations"][0]["name"].lower()
        animations.sort(key=lambda a: (first not in a.get_name().lower(), a.get_name()))
        u.log_warning("Forma3D: Sequencer uses the first clip. The other imported clips remain in " + path)
    return meshes, animations


def camera_lens(camera):
    return 18.0 / math.tan(math.radians(camera["unrealWorld"]["horizontalFov"]) / 2)


def set_camera(u, actor, camera):
    component = actor.get_cine_camera_component()
    film = component.get_editor_property("filmback")
    film.sensor_width = 36
    film.sensor_height = 36.0 * camera["height"] / camera["width"]
    component.set_editor_property("filmback", film)
    component.set_editor_property("constrain_aspect_ratio", True)
    lens = component.get_editor_property("lens_settings")
    lens.min_focal_length = .01
    lens.max_focal_length = 30000
    lens.min_f_stop = .1
    lens.max_f_stop = 100
    component.set_editor_property("lens_settings", lens)
    component.set_editor_property("current_focal_length", camera_lens(camera))
    settings = component.get_editor_property("focus_settings")
    settings.focus_method = u.CameraFocusMethod.MANUAL
    settings.manual_focus_distance = math.dist(camera["unrealWorld"]["position"], camera["unrealWorld"]["target"])
    settings.smooth_focus_changes = False
    component.set_editor_property("focus_settings", settings)
    return component


def frame(seconds, fps):
    return math.floor(seconds * fps + .5)


def pose_for(u, camera, cut, targets):
    world = camera["unrealWorld"]
    position = u.Vector(*world["position"])
    target = targets.get(cut.get("trackId"))
    if target:
        aim = target.get_actor_bounds(False)[0]
        rotation = u.MathLibrary.find_look_at_rotation(position, aim)
        distance = (aim - position).length()
    else:
        rotation = u.Quat(*world["quaternion"]).rotator()
        distance = math.dist(world["position"], world["target"])
    focal = camera_lens(camera)
    # Forma records entrance pupil diameter in mm. CineCamera expects f/N.
    aperture = cut.get("aperture")
    f_stop = max(.1, min(100., focal / aperture)) if aperture else 100.
    return [*world["position"], rotation.roll, rotation.pitch, rotation.yaw,
            focal, cut.get("focus", 0) * 100 or distance, f_stop]


def shot_keys(start, end, source, target, move):
    """Sample the same smoothstep ramp used by the Forma director."""
    moving = move != "cut" and target is not None
    if not moving:
        yield start, source
        return
    end_pose = list(target)
    for axis in (3, 4, 5):
        end_pose[axis] = source[axis] + (target[axis] - source[axis] + 180) % 360 - 180
    steps = min(32, end-start) if move == "smooth" else 1
    for i in range(steps+1):
        key = start + round(i * (end-start) / steps)
        t = (key-start) / (end-start)
        weight = t*t*(3-2*t) if move == "smooth" else t
        yield key, [a + (b-a)*weight for a, b in zip(source, end_pose)]


def baked_pose(u, row, view=None):
    x, y, z, a, b, c, w = row[:7]
    q = u.Quat(a, c, w, b) if view else u.Quat(-c, a, -b, w)
    r = q.rotator()
    values = [100*z, -100*x, 100*y, r.roll, r.pitch, r.yaw]
    if view:
        fov, distance, aperture = row[7:]
        focal = 18. * view["height"] / view["width"] / math.tan(math.radians(fov) / 2)
        values += [focal, 100*distance, max(.1, min(100., focal / aperture)) if aperture else 100.]
    return values


def key_pose(u, channels, time, values):
    for channel, value in zip(channels, values):
        channel.add_key(u.FrameNumber(time), value, interpolation=u.MovieSceneKeyInterpolation.LINEAR)


def sequence_cameras(u, sequence, cuts, views, actors, targets, fps, samples=None):
    if not cuts:
        return
    cut_track = sequence.add_track(u.MovieSceneCameraCutTrack)
    bindings = {}
    poses = [] if samples else [pose_for(u, views[c["cameraId"]], c, targets) for c in cuts]
    for i, cut in enumerate(cuts):
        key = cut["cameraId"]
        start = frame(cut["startSeconds"], fps)
        end = max(start+1, frame(cut["endSeconds"], fps))
        if samples:
            start = math.ceil(cut["startSeconds"] * fps - 1.e-8)
            end = math.ceil(cut["endSeconds"] * fps - 1.e-8) if i + 1 < len(cuts) else len(samples) - 1
        if key not in bindings:
            actor = actors[key]
            camera = sequence.add_possessable(actor)
            component = sequence.add_possessable(actor.get_cine_camera_component())
            component.set_parent(camera)
            transform = camera.add_track(u.MovieScene3DTransformTrack)
            floats = []
            for name, path in [("CurrentFocalLength", "CurrentFocalLength"),
                               ("ManualFocusDistance", "FocusSettings.ManualFocusDistance"),
                               ("CurrentAperture", "CurrentAperture")]:
                track = component.add_track(u.MovieSceneFloatTrack)
                track.set_property_name_and_path(name, path)
                floats.append(track)
            bindings[key] = camera, transform, floats
        camera, transform, floats = bindings[key]
        section = cut_track.add_section()
        section.set_range(start, end)
        binding_id = u.MovieSceneObjectBindingID()
        binding_id.set_editor_property("guid", camera.get_id())
        section.set_editor_property("camera_binding_id", binding_id)
        movement = transform.add_section()
        movement.set_range(start, end)
        movement.set_editor_property("use_quaternion_interpolation", True)
        channels = list(movement.get_all_channels())[:6]
        for track in floats:
            param = track.add_section()
            param.set_range(start, end)
            channels.append(param.get_all_channels()[0])
        if samples:
            for time in range(start, end):
                key_pose(u, channels, time, baked_pose(u, samples[time], views[key]))
        else:
            next_pose = poses[i+1] if i+1 < len(poses) else None
            for time, values in shot_keys(start, end, poses[i], next_pose, cut["move"]):
                key_pose(u, channels, time, values)


def make_sequence(u, doc, base, animated, cameras, targets, moving):
    views = {v["id"]: v for v in doc.get("cameraViews", [])}
    cuts = doc.get("cameraCuts", [])
    if not animated and not cuts and not moving:
        return None
    fps = doc.get("fps", 30)
    require(fps in (24, 25, 30, 60), "Invalid shot frame rate.")
    tools = u.AssetToolsHelpers.get_asset_tools()
    _, name = tools.create_unique_asset_name(base + "/LS_Forma", "")
    sequence = tools.create_asset(name, base, u.LevelSequence, u.LevelSequenceFactoryNew())
    require(sequence, "Unable to create the Level Sequence.")
    sequence.set_display_rate(u.FrameRate(fps, 1))
    end = max(1, frame(doc.get("durationSeconds", 0), fps))
    for actor, clip, component in animated:
        start = frame(component.get("startSeconds", 0), fps)
        duration = component.get("durationSeconds") or clip.get_play_length()
        end = max(end, start + max(1, frame(duration, fps)))
    sequence.set_playback_start(0)
    sequence.set_playback_end(end)
    bindings = {}
    for actor, keys, scale in moving:
        binding = bindings[id(actor)] = sequence.add_possessable(actor)
        section = binding.add_track(u.MovieScene3DTransformTrack).add_section()
        section.set_range(0, end)
        section.set_editor_property("use_quaternion_interpolation", True)
        channels = list(section.get_all_channels())
        key_pose(u, channels[6:9], 0, [scale] * 3)
        for time, row in enumerate(keys):
            key_pose(u, channels, time, baked_pose(u, row))
    for actor, clip, component in animated:
        binding = bindings.get(id(actor)) or sequence.add_possessable(actor)
        track = binding.add_track(u.MovieSceneSkeletalAnimationTrack)
        section = track.add_section()
        params = u.MovieSceneSkeletalAnimationParams()
        params.animation = clip
        section.set_editor_property("params", params)
        section.set_completion_mode(u.MovieSceneCompletionMode.KEEP_STATE)
        start = frame(component.get("startSeconds", 0), fps)
        length = component.get("durationSeconds")
        section.set_range(start, start + max(1, frame(length, fps)) if length else end)
    sequence_cameras(u, sequence, cuts, views, cameras, targets, fps, doc.get("baked", {}).get("cameras"))
    require(u.EditorAssetLibrary.save_loaded_asset(sequence, only_if_is_dirty=False), "Unable to save Level Sequence.")
    return sequence


def install(u, doc, base, tag, assets):
    editor = u.get_editor_subsystem(u.EditorActorSubsystem)
    old = [a for a in editor.get_all_level_actors() if tag in map(str, a.get_editor_property("tags"))]
    created, cameras, targets, animated, moving = [], {}, {}, [], []

    def spawn(cls, label, pose):
        actor = editor.spawn_actor_from_class(cls, u.Vector(*pose["position"]), u.Quat(*pose["quaternion"]).rotator())
        require(actor, "Open a writable level before placing actors.")
        created.append(actor)
        actor.set_actor_label(label)
        actor.set_folder_path("Forma3D/" + tag)
        actor.set_editor_property("tags", [u.Name(tag)])
        actor.set_actor_scale3d(u.Vector(*([pose.get("scale", 1)] * 3)))
        return actor

    with u.ScopedEditorTransaction("Import Forma3D"):
        try:
            for instance in doc["instances"]:
                for component in instance["components"]:
                    meshes, animations = assets[component["assetId"]]
                    for mesh in meshes:
                        label = instance["name"]
                        if len(meshes) > 1 or len(instance["components"]) > 1:
                            label += " - " + mesh.get_name()
                        if isinstance(mesh, u.StaticMesh):
                            actor = spawn(u.StaticMeshActor, label, component["unrealWorld"])
                            if component.get("worldKeys"):
                                actor.static_mesh_component.set_mobility(u.ComponentMobility.MOVABLE)
                            actor.static_mesh_component.set_static_mesh(mesh)
                            actor.static_mesh_component.set_collision_profile_name("BlockAll")
                        else:
                            actor = spawn(u.SkeletalMeshActor, label, component["unrealWorld"])
                            actor.skeletal_mesh_component.set_skeletal_mesh_asset(mesh)
                            clip = next((clip for clip in animations if clip.get_editor_property("skeleton") ==
                                         mesh.get_editor_property("skeleton")), None)
                            if clip:
                                animated.append((actor, clip, component))
                        if component.get("worldKeys"):
                            moving.append((actor, component["worldKeys"], component["unrealWorld"]["scale"]))
                        targets.setdefault(instance["id"], actor)
            for view in doc.get("cameraViews", []):
                actor = spawn(u.CineCameraActor, view["name"], view["unrealWorld"])
                set_camera(u, actor, view)
                cameras[view["id"]] = actor
            sequence = make_sequence(u, doc, base, animated, cameras, targets, moving)
        except Exception:
            for actor in reversed(created):
                editor.destroy_actor(actor)
            raise
        # Leave unrelated actors alone. Only replace an earlier generated set
        # after importing and placing this entire revision successfully.
        for actor in old:
            if actor.get_level() == created[0].get_level():
                editor.destroy_actor(actor)
    u.log("Forma3D: {} actors, {} cameras, {} animation tracks. Assets in {}. Review and save your level.".format(
        len(created), len(cameras), len(animated), base))
    if sequence:
        u.log("Forma3D: Open " + sequence.get_path_name() + " in Sequencer.")
    return created, sequence


def import_package(folder):
    import unreal as u
    root = Path(folder).resolve()
    doc, identity, portrait_hash = read_package(root)
    base = "/Game/Forma3D/" + identity
    assets = {}
    if portrait_hash:
        record = {"file": "SK_Portrait.fbx", "sha256": portrait_hash}
        assets["portrait"] = source_assets(u, root, base, record, doc)
        doc = {"instances": [{"id": "portrait", "name": "Portrait", "components": [
            {"assetId": "portrait", "unrealWorld": {"position": [0, 0, 0], "quaternion": [0, 0, 0, 1]}}]}]}
    else:
        for asset in doc["assets"]:
            assets[asset["id"]] = source_assets(u, root, base, asset)
    return install(u, doc, base, "Forma3D_" + identity, assets)


def portrait_materials(u, root, path, mesh, doc):
    tools = u.AssetToolsHelpers.get_asset_tools()
    edits = u.MaterialEditingLibrary
    textures = {}
    for key, compression in [("BaseColor", "TC_DEFAULT"), ("Normal", "TC_NORMALMAP"), ("ORM", "TC_MASKS")]:
        source = root / ("T_Face_" + key + ".png")
        imported = interchange(u, source, path, portrait=True)
        obj = next((item for item in imported if isinstance(item, u.Texture2D)), None)
        require(obj, "Could not import " + source.name)
        obj.set_editor_property("compression_settings", getattr(u.TextureCompressionSettings, compression))
        obj.set_editor_property("srgb", key == "BaseColor")
        if key == "Normal":
            obj.set_editor_property("flip_green_channel", True)
        textures[key] = obj

    profile = None
    info = doc.get("subsurfaceProfile")
    if info:
        profile = tools.create_asset("SSP_Portrait", path, u.SubsurfaceProfile, u.SubsurfaceProfileFactory())
        settings = profile.get_editor_property("settings")
        settings.set_editor_property("surface_albedo", u.LinearColor(*info["surfaceAlbedo"], 1))
        settings.set_editor_property("mean_free_path_color", u.LinearColor(*info["meanFreePathColor"], 1))
        settings.set_editor_property("mean_free_path_distance", info["meanFreePathDistanceCm"])
        settings.set_editor_property("world_unit_scale", info["worldUnitScale"])
        profile.set_editor_property("settings", settings)

    table = {k.replace(" ", "_"): v for k, v in doc["materials"].items()}
    slots = mesh.get_editor_property("materials")
    for index, slot in enumerate(slots):
        name = str(slot.material_slot_name)
        values = table.get(name)
        if not values:
            u.log_warning("Forma3D: Unmatched Portrait material " + name)
            continue
        material = tools.create_asset("M_" + re.sub(r"[^a-zA-Z0-9_]", "_", name), path,
                                      u.Material, u.MaterialFactoryNew())
        require(material, "Could not create material " + name)
        material.set_editor_property("two_sided", values["doubleSided"] or name in ("Scalp", "Brows"))
        material.set_editor_property("used_with_skeletal_mesh", True)
        edits.set_material_usage(material, u.MaterialUsage.MATUSAGE_MORPH_TARGETS)

        def node(cls, x, y):
            return edits.create_material_expression(material, cls, x, y)

        def connect(expression, output, prop):
            require(edits.connect_material_property(expression, output, getattr(u.MaterialProperty, "MP_"+prop)),
                    "Could not connect " + name + " to " + prop)

        if name == "FaceSkin":
            for row, (key, sampler) in enumerate([("BaseColor", "COLOR"), ("Normal", "NORMAL"), ("ORM", "MASKS")]):
                sample = node(u.MaterialExpressionTextureSample, -500, row * 340)
                sample.set_editor_property("texture", textures[key])
                sample.set_editor_property("sampler_type", getattr(u.MaterialSamplerType, "SAMPLERTYPE_" + sampler))
                if key == "ORM":
                    connect(sample, "R", "AMBIENT_OCCLUSION")
                    connect(sample, "G", "ROUGHNESS")
                    connect(sample, "B", "METALLIC")
                else:
                    connect(sample, "RGB", "BASE_COLOR" if key == "BaseColor" else "NORMAL")
        else:
            tint = node(u.MaterialExpressionConstant3Vector, -700, 0)
            tint.set_editor_property("constant", u.LinearColor(*values["linearRGB"], 1))
            vertex = node(u.MaterialExpressionVertexColor, -700, 200)
            multiply = node(u.MaterialExpressionMultiply, -370, 60)
            require(edits.connect_material_expressions(tint, "", multiply, "A") and
                    edits.connect_material_expressions(vertex, "", multiply, "B"), "Could not connect vertex colors.")
            connect(multiply, "", "BASE_COLOR")
            amount = node(u.MaterialExpressionConstant, -370, 300)
            amount.set_editor_property("r", values["roughness"])
            connect(amount, "", "ROUGHNESS")
        if profile and name in info["materials"]:
            material.set_editor_property("shading_model", u.MaterialShadingModel.MSM_SUBSURFACE_PROFILE)
            material.set_editor_property("subsurface_profile", profile)
            alpha = node(u.MaterialExpressionVertexColor, -260, 500)
            connect(alpha, "A", "OPACITY")
        edits.recompile_material(material)
        slot.material_interface = material
        slots[index] = slot
    mesh.set_editor_property("materials", slots)
    morphs = {str(n) for n in mesh.get_all_morph_target_names()}
    if not set(doc["morphTargets"]).issubset(morphs):
        u.log_warning("Forma3D: Check morph names in the Skeletal Mesh Editor after import.")
    u.log("Forma3D: {} Portrait material slots and {} facial morphs imported.".format(len(slots), len(morphs)))
    if doc.get("groom"):
        u.log_warning("Forma3D: Finish the optional groom and binding using the steps in Import.txt.")
    if doc.get("eyeOptics"):
        u.log_warning("Forma3D: Optional custom eye shaders require the finishing steps in Import.txt.")


if __name__ == "__main__":
    import_package(Path(__file__).resolve().parent)

