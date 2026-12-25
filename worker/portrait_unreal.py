"""Build a neutral Unreal skeletal mesh and a separate groom in one workspace."""
import json
import struct
from pathlib import Path
import sys
from zipfile import ZIP_STORED, ZipFile

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from portrait_groom import export_groom


# Pre-mask Portrait bodies still have separate skin, face and lip slots.
SKIN_WEIGHTS = {'FaceSkin': .48, 'Skin': .35, 'Lips': .76}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load(path):
    if 'FINISHED' not in bpy.ops.import_scene.gltf(filepath=str(path), import_pack_images=True):
        raise ValueError('Invalid Portrait source.')


def skin_alpha(mesh):
    # Each rig patch has one material before the join. FBX vertex colors
    # survive the trip to Unreal, unlike the custom glTF scalar attribute.
    name = mesh.materials[0].name
    if name not in SKIN_WEIGHTS:
        return
    color = mesh.color_attributes.active_color
    if not color or color.domain not in ('POINT', 'CORNER'):
        raise ValueError('Expected Portrait skin vertex colors.')
    rgba = np.empty((len(color.data), 4), dtype=np.float32)
    color.data.foreach_get('color', rgba.ravel())
    mask = mesh.attributes.get('_FORMA_SSS')
    if mask is None:
        rgba[:, 3] = SKIN_WEIGHTS[name]
    else:
        if mask.domain != 'POINT' or mask.data_type != 'FLOAT':
            raise ValueError('Expected one Portrait diffusion value per vertex.')
        weights = np.empty(len(mesh.vertices), dtype=np.float32)
        mask.data.foreach_get('value', weights)
        if not np.isfinite(weights).all() or weights.min() < 0 or weights.max() > 1:
            raise ValueError('Invalid Portrait diffusion weight.')
        if color.domain == 'CORNER':
            ids = np.empty(len(mesh.loops), dtype=np.int32)
            mesh.loops.foreach_get('vertex_index', ids)
            weights = weights[ids]
        rgba[:, 3] = weights
    color.data.foreach_set('color', rgba.ravel())


def join_body(armature):
    # The GLB keeps sparse expression patches separate to avoid duplicating
    # the body for every control. Blender joins like-named shape keys, using
    # the basis on unaffected vertices. Skip the importer’s bone widgets.
    meshes = [obj for obj in bpy.context.scene.objects
              if obj.type == 'MESH' and obj.find_armature() == armature]
    body = next((obj for obj in meshes if obj.name == 'Body'), None)
    if not body:
        raise ValueError('Missing skinned Portrait body.')
    bpy.ops.object.select_all(action='DESELECT')
    for obj in meshes:
        skin_alpha(obj.data)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = body
    if 'FINISHED' not in bpy.ops.object.join():
        raise ValueError('Could not combine Portrait expression patches.')
    mesh = body.data
    if 'FaceSkin' not in mesh.materials or not mesh.uv_layers or not mesh.color_attributes:
        raise ValueError('Missing mapped head material, UVs or colors.')
    keys = mesh.shape_keys.key_blocks[1:] if mesh.shape_keys else []
    targets = [key.name for key in keys]
    required = {'jawOpen', 'lipAperture', 'eyeBlinkLeft', 'eyeBlinkRight', 'tongueOut'}
    if not required.issubset(targets) or any(key.value for key in keys):
        raise ValueError('Expected neutral Portrait expression controls.')
    return targets


def skeletal_mesh(folder):
    reset()
    load(folder / 'rig.glb')
    armature, = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
    digits = {side + 'Hand' + digit + str(link) for side in ('Left', 'Right')
              for digit in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky') for link in range(1, 4)}
    if len(armature.data.bones) != 52 or not (digits | {'Head'}).issubset(armature.data.bones.keys()):
        raise ValueError('Expected the Forma3D body skeleton.')
    armature.name = 'Armature'
    armature.data.pose_position = 'REST'
    targets = join_body(armature)
    armature.select_set(True)
    # Unreal's FBX importer removes the conventional Armature wrapper.
    # Keep the actual Root bone, bind matrices and the original A-pose.
    result = bpy.ops.export_scene.fbx(
        filepath=str(folder / 'SK_Portrait.fbx'), object_types={'ARMATURE', 'MESH'},
        axis_forward='-Y', axis_up='Z', apply_unit_scale=True, apply_scale_options='FBX_SCALE_UNITS',
        use_selection=True, add_leaf_bones=False, mesh_smooth_type='FACE', use_mesh_modifiers=False,
        use_custom_props=False, bake_anim=False, path_mode='STRIP', colors_type='LINEAR')
    if 'FINISHED' not in result:
        raise ValueError('FBX export failed.')
    # Blender's viewport diffuse_color is often a grey placeholder for a
    # node-based material. Read the original linear factors from the rig.
    with (folder / 'rig.glb').open('rb') as stream:
        stream.seek(12)
        length, tag = struct.unpack('<I4s', stream.read(8))
        if tag != b'JSON':
            raise ValueError('Expected a glTF material table.')
        document = json.loads(stream.read(length))
    materials = {}
    for mat in document['materials']:
        pbr = mat['pbrMetallicRoughness']
        materials[mat['name']] = {
            'linearRGB': pbr.get('baseColorFactor', [1., 1., 1.])[:3],
            'roughness': pbr.get('roughnessFactor', 1.),
            'doubleSided': mat.get('doubleSided', False),
            'multiplyVertexColor': mat['name'] != 'FaceSkin',
        }
    return [bone.name for bone in armature.data.bones], materials, targets


def package(folder, hair):
    bones, materials, targets = skeletal_mesh(folder)
    files = ['SK_Portrait.fbx', 'T_Face_BaseColor.png', 'T_Face_Normal.png', 'T_Face_ORM.png']
    metadata = {'schema': 'forma3d/unreal-portrait/1', 'bones': bones,
                'morphTargets': targets, 'faceMaterial': 'FaceSkin', 'materials': materials, 'groom': None}
    if (folder / 'import-key.txt').exists():
        metadata['importKey'] = (folder / 'import-key.txt').read_text(encoding='ascii')
    metadata['subsurfaceProfile'] = {
        'name': 'SSP_Portrait', 'shadingModel': 'Subsurface Profile',
        'blendMode': 'Opaque', 'materials': list(SKIN_WEIGHTS),
        'opacityInput': 'Vertex Color A',
        'surfaceAlbedo': [max(.01, min(1., c)) for c in materials['Skin']['linearRGB']],
        'meanFreePathColor': [1., .42, .21], 'meanFreePathDistanceCm': .16, 'worldUnitScale': 1.,
    }
    if hair:
        reset()
        load(folder / 'source.glb')
        hair_obj = bpy.context.scene.objects.get('Hair')
        if not hair_obj or hair_obj.type != 'MESH':
            raise ValueError('Missing Portrait hair.')
        metadata['groom'] = export_groom(hair_obj, folder / 'G_Portrait.abc')
        files.append('G_Portrait.abc')
    readme = (Path(__file__).parent / 'portrait_import.txt').read_text(encoding='utf-8')
    if (folder / 'Cornea.hlsl').is_file() and (folder / 'TearFilm.hlsl').is_file():
        files.extend(['Cornea.hlsl', 'TearFilm.hlsl'])
        metadata['eyeOptics'] = {
            'version': 1, 'apertureMM': 11.8, 'cornealIOR': 1.376, 'aqueousIOR': 1.336,
            'slots': ['Iris', 'Pupil'], 'irisTint': materials['Iris']['linearRGB'],
            'wetSlot': 'Sclera', 'uvChannel': 0,
        }
    if not hair:
        readme = readme.partition('Groom setup')[0] + 'This character is bald. No groom is included.\n'
    with ZipFile(folder / 'Portrait.zip', 'x', compression=ZIP_STORED) as bundle:
        for name in files:
            bundle.write(folder / name, name)
        bundle.writestr('Portrait.json', json.dumps(metadata, indent=2) + '\n')
        bundle.writestr('Import.txt', readme)
        bundle.write(Path(__file__).with_name('import_forma.py'), 'ImportForma.py')


if __name__ == '__main__':
    root, style = sys.argv[sys.argv.index('--')+1:]
    package(Path(root), style == 'hair')
