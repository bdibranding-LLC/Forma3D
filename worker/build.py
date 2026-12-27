"""Create a new local Blender project or rendered still from a Forma export job."""
import json
import hashlib
import math
import os
from pathlib import Path
import re
import struct
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

APP = Path(__file__).resolve().parents[1]
# Library settings may relocate the data, never the trusted helper code.
HELPERS = APP / 'studio' / 'Brandon-Hair-v48'
if not HELPERS.is_dir() and 'FORMA_LIBRARY' not in os.environ:
    HELPERS = APP.parent / 'Brandon-Hair-v48'
STUDIO = Path(os.environ['FORMA_LIBRARY']) / 'studio' / 'Brandon-Hair-v48' if 'FORMA_LIBRARY' in os.environ else HELPERS
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import hairline
import groom_material


def local_mesh(path):
    """Only accept self-contained assets. Never follow an external texture or MTL path."""
    if not path.is_absolute() or not path.is_file():
        raise ValueError('The imported part must be a local file with an absolute path.')
    with path.open('rb') as stream:
        if path.suffix.lower() == '.obj':
            for line in stream:
                if line.lstrip().lower().startswith(b'mtllib'):
                    raise ValueError('OBJ material libraries are external. Use a self-contained GLB instead.')
            return
        if path.suffix.lower() != '.glb':
            raise ValueError('Supported part types are GLB and OBJ.')
        magic, version, size, length, kind = struct.unpack('<4sIII4s', stream.read(20))
        if (magic, version, size, kind) != (b'glTF', 2, path.stat().st_size, b'JSON') or length > size - 20:
            raise ValueError('Invalid GLB header.')
        document = json.loads(stream.read(length))
        for key in ('buffers', 'images'):
            for item in document.get(key, []):
                if 'uri' in item and not item['uri'].startswith('data:'):
                    raise ValueError('Use a GLB with embedded buffers and images.')
        clips = document.get('animations', [])
        if len(clips) == 1 and document.get('skins'):
            name = clips[0].get('name')
            if (name in {f'{actor} • {move}' for actor in ('Juniper', 'Slate')
                         for move in ('At ease', 'Walk in place', 'Portrait')}
                    and document.get('asset', {}).get('extras', {}).get('scanMotion')):
                return 'Scan performance'
            if name == 'Forma Performance' and document.get('asset', {}).get('extras', {}).get('armMotion'):
                return name
            if name in ('Forma Walk', 'walk_forward_in_place', 'Video motion'):
                return name


def transform(part):
    values = [part.get(field, [0, 0, 0]) for field in ('position', 'rotation')]
    scale = part.get('scale', 1.)
    if any(len(v) != 3 for v in values) or not all(
            type(n) in (int, float) and math.isfinite(n) for n in [*values[0], *values[1], scale]) or scale <= 0:
        raise ValueError('Expected finite 3D position and rotation, and a positive scale.')
    # Three.js uses intrinsic XYZ rotations. The file importers already converted
    # the geometry to Z-up, so conjugate the outer transform by the same change of basis.
    axis = Matrix.Rotation(math.pi / 2, 4, 'X')
    matrix = Matrix.Translation(Vector(values[0]))
    for name, angle in zip('XYZ', values[1]):
        matrix @= Matrix.Rotation(math.radians(angle), 4, name)
    return axis @ matrix @ Matrix.Scale(scale, 4) @ axis.inverted()


def _hold_walk(scene, created, seconds):
    """Freeze only the new walk in this disposable still scene, including its parent motion."""
    action = next((obj.animation_data.action for obj in created if obj.type == 'ARMATURE'
                   and obj.animation_data and obj.animation_data.action), None)
    if not action or action.frame_range[1] <= action.frame_range[0]:
        raise ValueError('The walk has no playable frames. Rig the original body again.')
    start, end = action.frame_range
    sample = start + (seconds * scene.render.fps / scene.render.fps_base) % (end - start)
    scene.frame_set(math.floor(sample), subframe=sample % 1)
    # Each walk can have a different period. Leave its evaluated transforms
    # in place while other clips are sampled and the studio returns to frame 1.
    for obj in created:
        if obj.animation_data:
            obj.animation_data_clear()
        # The expression and moving lids are separate shape-key actions.
        # Keep their sampled values when a different actor is evaluated.
        keys = getattr(obj.data, 'shape_keys', None)
        if keys and keys.animation_data:
            keys.animation_data_clear()


def add_part(scene, part, alignment=None, *, brandon=False, pose='rest', top_surfaces=None, single_body=False,
             motion_bounds=None, scene_time=None):
    path = Path(part['file'])
    matrix = transform(part)
    if alignment is not None:
        matrix = alignment @ matrix
    clip = local_mesh(path)
    sample_walk = scene_time is not None and part.get('walkCycle')
    if sample_walk and clip not in ('Forma Walk', 'walk_forward_in_place', 'Scan performance', 'Forma Performance'):
        raise ValueError('Use a Forma3D walk or character performance for a scene still.')
    animated = bool(clip and (single_body or sample_walk))
    initial = set(bpy.data.objects)
    camera = scene.camera
    garment = part.get('fitBody') if brandon else None
    slots = None
    if path.suffix.lower() == '.glb':
        if animated:
            # Keep imported keys on the same time base as scene playback.
            scene.render.fps, scene.render.fps_base = 30, 1.
        # Bone display meshes would distort the fitted garment's bounds.
        options = dict(import_pack_images=True, disable_bone_shape=bool(garment or animated))
        overrides = part.get('objectEdits', {}).get('materials')
        if overrides:
            from object_edits import import_materials
            result, slots = import_materials(path, overrides, linear_color, **options)
        else:
            result = bpy.ops.import_scene.gltf(filepath=str(path), **options)
    else:
        result = bpy.ops.wm.obj_import(filepath=str(path), forward_axis='NEGATIVE_Z', up_axis='Y')
    created = set(bpy.data.objects) - initial
    if sample_walk:
        _hold_walk(scene, created, scene_time)
    elif animated:
        for obj in created:
            if obj.type == 'ARMATURE' and obj.animation_data and obj.animation_data.action:
                # Loops duplicate their first pose on the last key. Recorded takes hold their final pose.
                start, end = obj.animation_data.action.frame_range
                scene.frame_start = round(start)
                scene.frame_end = max(scene.frame_start, round(end) - (0 if clip == 'Video motion' else 1))
                scene.frame_set(scene.frame_start)
                break
    meshes = [ob for ob in created if ob.type == 'MESH' and len(ob.data.vertices)]
    if 'FINISHED' not in result or not meshes:
        raise ValueError(f'No mesh geometry in {path.name}.')
    if path.suffix.lower() == '.glb':
        from portrait_skin import refine
        refine(meshes)
    owners = None
    if part.get('hiddenLayers') or (garment == 'top' and top_surfaces is not None):
        from outfit_colors import top_owners
        owners = top_owners(meshes, part.get('name', ''))
    if part.get('outfitColors'):
        from outfit_colors import tint_outfit
        tint_outfit(meshes, part, linear_color)
    root = bpy.data.objects.new('Forma | ' + (part.get('name') or path.stem), None)
    scene.collection.objects.link(root)
    root.empty_display_size = .075
    fitting = brandon and part.get('fitFeet') is True
    if not fitting and not garment:
        root.matrix_world = matrix
    parent = root
    if part.get('objectEdits'):
        from object_edits import apply_edits, orbit_bounds
        parent = apply_edits(scene, root, meshes, part, linear_color, animate=motion_bounds is not None,
                             slots=slots, scene_time=scene_time, created=created)
    for ob in created:
        if ob.parent is None:
            ob.parent = parent
        if ob.type in {'CAMERA', 'LIGHT'} or (garment and ob.type == 'ARMATURE'):
            ob.hide_render = True
            ob.hide_set(True)
    scene.camera = camera
    bpy.context.view_layer.update()
    if motion_bounds is not None and part.get('objectEdits', {}).get('spin'):
        motion_bounds.extend(orbit_bounds(root, meshes, part['objectEdits']['spin']))
    if garment:
        from garment import attach
        meshes = attach(scene, root, meshes, garment, pose, matrix, part.get('hiddenLayers', ()))
    if fitting:
        from footwear import attach
        return attach(scene, root, meshes, matrix)
    if owners:
        # Authored poses and automatic fitting use the entire original Top.
        if part.get('hiddenLayers'):
            from outfit_colors import visible_top
            owners = visible_top(owners, part['hiddenLayers'])
            meshes = list(owners)
        if garment == 'top' and top_surfaces is not None:
            top_surfaces.update(owners)
    return meshes


def linear_color(color, part):
    if not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
        raise ValueError(f'Expected a {part} color in #rrggbb format.')

    def linear(c):
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4

    return tuple(linear(x / 255.) for x in bytes.fromhex(color[1:]))


def shirt_color(scene, color):
    rgb = linear_color(color, 'shirt')
    shirt = scene.objects['Brandon | petrol crew neck']
    for mat, gain in zip(shirt.data.materials, (1., .68, 1.48)):
        dye = mat.node_tree.nodes['Heathered cotton']
        base = [min(1., v * gain) for v in rgb]
        mat.diffuse_color = (*base, 1.)
        for idx, intensity in ((1, .72), (2, 1.27)):
            dye.inputs[idx].default_value = (*[min(1., v * intensity) for v in base], 1.)


def color_groom(scene, objects, color, rgb, slot=None):
    """Retain strand variation and the studio shader's root-to-tip ramp."""
    # Full-density FiberTint is linear, before the preview's sparse-coverage
    # adjustments. The short cut has a darker starting palette than other cuts.
    base = .019 if slot == 4 else .046
    dyed = {}
    for obj in objects:
        if obj.type != 'CURVES':
            continue
        curves = obj.data
        if curves.users > 1:
            curves = obj.data = curves.copy()
        attr = curves.attributes.get('FiberTint')
        if attr is None or attr.data_type != 'FLOAT_COLOR' or attr.domain != 'CURVE':
            raise ValueError('The selected hairstyle has no strand color data.')
        rgba = np.empty((len(attr.data), 4), dtype='f4')
        attr.data.foreach_get('color', rgba.ravel())
        luminance = rgba[:, :3] @ np.array([.2126, .7152, .0722], dtype='f4')
        variation = np.clip((np.maximum(luminance, 0.) / base) ** .6, .32, 2.1)
        rgba[:, :3] = np.minimum(1., variation[:, None] * rgb)
        attr.data.foreach_set('color', rgba.ravel())
        # The same source material is shared by several hidden scalp choices.
        # Each chosen groom gets its own viewport swatch and shader copy.
        source = curves.materials[0]
        if source not in dyed:
            mat = dyed[source] = source.copy()
            mat.name = 'Forma hair | ' + color
            mat.diffuse_color = (*rgb, 1.)
        curves.materials[0] = dyed[source]
        curves.update_tag()
    if not dyed:
        raise ValueError('Could not locate the selected scalp hair.')
    scene['Forma hair color'] = color


def verified_template():
    source = STUDIO / 'Brandon-hair-v48.blend'
    with source.open('rb') as base:
        if hashlib.file_digest(base, 'sha256').hexdigest() != 'f51d4b63f06acf2bd2d950045de443891ba95a7ccf36d5adab02074b0965ff66':
            raise ValueError('The approved Brandon source has changed. Restore the verified v48 template.')
    return source


def brandon_scene(job, hair_rgb=None):
    sys.path.insert(0, str(HELPERS))
    import select_move
    hair, move = job.get('hair', 2), job.get('move', 2)
    if type(move) is not int or move not in range(1, 47):
        raise ValueError('Choose a move from 1–46.')
    selected = None
    if isinstance(hair, str):
        import catalog_hair
        if hair in catalog_hair.BUILTINS:
            hair = catalog_hair.BUILTINS[hair]
        else:
            selected = catalog_hair.find_style(hair)
            hair = catalog_hair.SLOT
    elif type(hair) is not int or hair not in range(5):
        raise ValueError('Choose an available hairstyle.')
    line = hairline.settings(job.get('hairline'))
    # Never export a silent replacement of the approved editable head.
    # All edits and job saves happen on a separate in-memory Blender copy.
    bpy.ops.wm.open_mainfile(filepath=str(verified_template()), load_ui=True, use_scripts=False)
    scene = bpy.context.scene
    from head_surface import refine_head
    from eyelid_detail import refine_lids
    from ear_detail import refine_ears
    from tear_detail import line_eyes
    from skin_detail import apply_skin_detail
    from beard_fit import fit_beard
    refine_head(scene)
    refine_lids(scene)
    refine_ears(scene)
    line_eyes(scene)
    beard = job.get('beard', 'full')
    mustache = job.get('mustache', beard != 'shaved')
    if not isinstance(mustache, bool):
        raise ValueError('Choose whether to include the mustache.')
    color = job.get('beardColor')
    dye = linear_color(color, 'facial hair') if color is not None else None
    # Remove the scan's baked pigment under a dyed or absent mustache.
    # The editable upper-lip guides are independent of the jaw layers.
    bare = beard in ('shaved', 'stubble') or not mustache or dye is not None
    matched = bool(job.get('matchedLips'))
    from clean_face import clean_face
    clean_face(scene, relaxed=bool(job.get('relaxedLips')), bare=bare, matched=matched,
               shaved=beard == 'shaved')
    from lip_seal import fit_lip_seal
    fit_lip_seal(scene)
    from face_sculpt import apply_sculpt
    from iris_color import apply_iris_color
    settings = job.get('sculpt') or {}
    apply_iris_color(scene, settings.get('eyeColor'))
    apply_skin_detail(scene)
    fit_beard(scene, detail=True, style=beard, matched=matched, sculpt=settings,
              mustache=mustache, dye=dye)
    groom_material.refine_beard(scene, dye)
    scene['Forma mustache'] = mustache and beard != 'shaved'
    if dye is not None and beard != 'shaved':
        scene['Forma facial hair color'] = color
    if selected:
        groom = catalog_hair.install(scene, selected)
    elif hair:
        collections = ('', 'Hair A | Swept straight', 'Hair B | Long wavy',
                       'Brandon | Long hair', 'Brandon | swept-back groom')
        groom = bpy.data.collections[collections[hair]].objects
    if hair and (line or hair == 2):
        hairline.apply(scene, groom, line, slot=hair)
    # Both cheek rays and catalog roots are fitted against the neutral scan.
    # Carry the fitted attachments with the head only once, after hairline edits.
    from skin_tone import apply_skin_tone
    from eye_groom import add_face_hair
    apply_skin_tone(scene, settings.get('skinTone'))
    from neck_balance import balance_neck
    balance_neck(scene)
    apply_sculpt(scene, settings, groom if hair else ())
    add_face_hair(scene, settings, beard, mustache, dye, matched, linear_color)
    if hair and hair_rgb is not None:
        color_groom(scene, groom, job['hairColor'], hair_rgb, hair)
    if hair:
        groom_material.refine_scalp(groom)
    # Shape the groom in its original frame before adjusting the body for stills.
    # A Blender project export continues to select the requested motion.
    rendering = job.get('render') is not None
    if not rendering:
        select_move.select(scene, move)
    scene['Hair style'] = hair
    scene.update_tag()
    scene.frame_set(0)
    if rendering:
        scene.frame_set(1)
    bpy.context.view_layer.update()
    if job.get('shirt') is not None:
        shirt_color(scene, job['shirt'])
    return scene


def frame_assembly(scene, meshes, motion_bounds=()):
    corners = [ob.matrix_world @ Vector(p) for ob in meshes for p in ob.bound_box]
    corners.extend(motion_bounds)
    lo = Vector(map(min, zip(*corners)))
    hi = Vector(map(max, zip(*corners)))
    center, radius = (lo + hi) / 2, max((hi - lo).length / 2, .001)
    data = bpy.data.cameras.new('Forma inspection')
    cam = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(cam)
    cam.location = center + Vector((.32, -1., .14)).normalized() * radius * 4.
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_start = radius * .001
    cam.data.clip_end = radius * 100.
    cam.data.lens = 50.
    scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = 1080
    for name, offset, power in [('Key', (-2., -2., 3.), 320), ('Fill', (2., -1., 1.), 95),
                                ('Rim', (.5, 2., 2.), 200)]:
        lamp = bpy.data.lights.new('Forma ' + name, 'AREA')
        lamp.energy, lamp.size = power * radius ** 2, radius * 2.
        obj = bpy.data.objects.new(lamp.name, lamp)
        scene.collection.objects.link(obj)
        obj.location = center + Vector(offset) * radius
        obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.camera = cam
                space.region_3d.view_perspective = 'CAMERA'
                space.region_3d.view_camera_zoom = 0.
                space.overlay.show_overlays = False
                space.shading.color_type = 'TEXTURE'


def save_new(output):
    """Publish a complete copy. A competing writer cannot replace an existing project."""
    # Keep the staging file next to the destination, so Blender remaps any relative
    # file references to the same directory the user will open the project from.
    fd, name = tempfile.mkstemp(dir=output.parent, prefix='.forma-', suffix='.blend')
    os.close(fd)
    staged = Path(name)
    prefs = bpy.context.preferences.filepaths
    old_versions = prefs.save_version
    try:
        prefs.save_version = 0
        result = bpy.ops.wm.save_as_mainfile(filepath=str(staged), copy=True, compress=True, relative_remap=True)
        if 'FINISHED' not in result or not staged.stat().st_size:
            raise RuntimeError('Blender did not finish saving the project.')
        if os.name == 'nt':
            os.rename(staged, output)
        else:
            os.link(staged, output)
    finally:
        prefs.save_version = old_versions
        staged.unlink(missing_ok=True)


def record_hairstyle(scene, job):
    """Keep the project-facing name and tags separate from the stable source id."""
    info = job.get('hairInfo')
    if info is None:
        return
    if not isinstance(info, dict) or not isinstance(info.get('label'), str):
        raise ValueError('Expected a hairstyle name.')
    tags = info.get('tags', [])
    if not isinstance(tags, list) or not all(isinstance(t, str) for t in tags):
        raise ValueError('Expected a list of hairstyle tags.')
    scene['Forma hair label'] = info['label'].strip()
    scene['Forma hair tags'] = ', '.join(tag.strip() for tag in tags if tag.strip())
    if isinstance(job.get('hair'), str):
        scene['Forma hair root'] = job['hair']
    elif job['source'] == 'brandon':
        from catalog_hair import BUILTINS
        for root, slot in BUILTINS.items():
            if slot == job.get('hair', 2):
                scene['Forma hair root'] = root
                break


def build(job_path):
    job = json.loads(Path(job_path).read_text(encoding='utf-8-sig'))
    output = Path(job['output'])
    rendering = job.get('render') is not None
    extension = '.png' if rendering else '.blend'
    if not output.is_absolute() or output.suffix.lower() != extension or not output.parent.is_dir():
        raise ValueError(f'Expected an absolute {extension} output path in an existing directory.')
    if os.path.lexists(output):
        raise FileExistsError('Existing project preserved. Choose a new export name.')
    if rendering:
        print('FORMA_STAGE preparing', flush=True)
    parts = job.get('parts', [])
    if job.get('walkOutput'):
        if rendering or job['source'] != 'import' or len(parts) != 1:
            raise ValueError('Choose one local Forma body for the walk.')
        source = Path(parts[0]['file'])
        local_mesh(source)
        import brandon_walk
        scene, rig, mesh = brandon_walk.create(verified_template(), HELPERS, source)
        frame_assembly(scene, [mesh])
        save_new(output)
        from walk_export import export_walk
        export_walk(scene, rig, mesh, Path(job['walkOutput']))
        print('FORMA SAVED', str(output), flush=True)
        return
    if job.get('mode') == 'scene':
        from scene_assembly import assemble
        scene, meshes, motion_bounds = assemble(job, prepare_project, transform)
        alignment = None
    else:
        scene, meshes, alignment, motion_bounds = prepare_project(job)
    if rendering:
        import still
        if job['source'] == 'import' and job['render'].get('fitObject'):
            from object_edits import front_camera
            job['render']['camera'] = front_camera(meshes, job['render'])
        still.render(scene, job['render'], alignment, meshes, output)
    else:
        if job['source'] == 'import':
            frame_assembly(scene, meshes, motion_bounds)
        if job.get('mode') == 'scene' and job.get('cameraViews'):
            from still import saved_cameras
            saved_cameras(scene, job['cameraViews'])
        save_new(output)
    print('FORMA SAVED', str(output), flush=True)


def prepare_project(job, scene=None):
    """Build one project, optionally adding ordinary imported parts to an open scene."""
    parts = job.get('parts', [])
    rendering = job.get('render') is not None
    hair_rgb = linear_color(job['hairColor'], 'hair') if job.get('hairColor') is not None else None
    meshes = []
    if job['source'] == 'brandon':
        scene = brandon_scene(job, hair_rgb)
    elif job['source'] == 'import' and isinstance(job.get('hair'), str):
        import catalog_hair
        line = hairline.settings(job.get('hairline'))
        selection = catalog_hair.find_style(job['hair'])
        scene, meshes = catalog_hair.standalone(
            verified_template(), selection, transform(job.get('hairFit') or {}))
        if line:
            hairline.apply(scene, meshes, line)
        if hair_rgb is not None:
            color_groom(scene, meshes, job['hairColor'], hair_rgb)
        groom_material.refine_scalp(meshes)
    elif job['source'] == 'import' and parts:
        if scene is None:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            scene = bpy.context.scene
    else:
        raise ValueError('Choose Brandon or import at least one GLB or OBJ mesh.')
    alignment = None
    if rendering:
        import still
        if job['source'] == 'brandon':
            alignment = still.studio_transform(scene, job['render'].get('pose', 'a'))
    pose = job['render'].get('pose', 'a') if rendering else 'rest'
    necklace = job.get('necklace')
    surfaces = {} if necklace and necklace.get('enabled') else None
    motion_bounds = [] if not rendering and job['source'] == 'import' else None
    for part in parts:
        meshes.extend(add_part(scene, part, alignment, brandon=job['source'] == 'brandon',
                               single_body=job['source'] == 'import' and len(parts) == 1,
                               scene_time=job['render'].get('sceneTime') if rendering else None,
                               pose=pose, top_surfaces=surfaces, motion_bounds=motion_bounds))
    if surfaces is not None:
        if job['source'] != 'brandon':
            raise ValueError('This necklace requires the Brandon rig.')
        from necklace import attach_necklace
        charm = []
        if necklace['pendant'] and necklace['shape'] == 'import':
            charm = add_part(scene, dict(file=necklace['pendantFile'], name='Imported pendant'))
        meshes.extend(attach_necklace(scene, necklace, surfaces, charm, pose == 'rest'))
    if job.get('piercings'):
        if job['source'] != 'brandon':
            raise ValueError('Piercing anchors require the Brandon rig.')
        from piercings import attach_piercings
        from piercing_groom import part_facial_hair
        jewelry = attach_piercings(scene, job['piercings'])
        meshes.extend(jewelry)
        part_facial_hair(scene, jewelry)
    record_hairstyle(scene, job)
    if job.get('wristwear') and job['source'] != 'brandon':
        raise ValueError('Watches and bracelets require the Brandon rig.')
    if job.get('rings') and job['source'] != 'brandon':
        raise ValueError('Rings require the Brandon rig.')
    if job['source'] == 'brandon':
        import groom_clearance
        import chin_clearance
        import skin_motion
        skin_motion.correct(scene)
        groom_clearance.clear_collar(scene, static_top=rendering and
                                     any(p.get('fitBody') == 'top' for p in parts))
        if job.get('piercings'):
            from scalp_clearance import part_scalp
            part_scalp(scene, jewelry)
        chin_clearance.fit(scene)
        if job.get('wristwear'):
            from wristwear import attach_wristwear
            meshes.extend(attach_wristwear(scene, job['wristwear'], pose if rendering else 'rest'))
        if job.get('rings'):
            from rings import attach_rings
            meshes.extend(attach_rings(scene, job['rings']))
    bpy.context.view_layer.update()
    return scene, meshes, alignment, motion_bounds


if __name__ == '__main__':
    build(sys.argv[sys.argv.index('--') + 1])
