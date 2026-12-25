"""Reopen the packaged, generated Portrait FBX in a fresh Blender scene."""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

root = Path(sys.argv[-1])
meta = json.loads((root / 'Portrait.json').read_text(encoding='utf8'))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(root / 'SK_Portrait.fbx'), use_anim=False, colors_type='LINEAR')
body, = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
rig, = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
assert body.find_armature() == rig and len(rig.data.bones) == 52
for side in ('Right', 'Left'):
    for digit in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
        parent = side + 'Hand'
        for link in range(1, 4):
            joint = side + 'Hand' + digit + str(link)
            assert rig.data.bones[joint].parent.name == parent and joint in body.vertex_groups
            parent = joint
assert set(rig.data.bones.keys()) == set(meta['bones'])
assert [b.name for b in rig.data.bones if not b.parent] == ['Root']
mesh = body.data
assert mesh.uv_layers and mesh.color_attributes and mesh.has_custom_normals
assert set(mesh.materials.keys()) == set(meta['materials'])
assert {'FaceSkin', 'Iris', 'Sclera', 'Oral interior', 'Inner lip'} <= set(mesh.materials.keys())

# Check that the same control moves all relevant patches on the joined body.
slots = np.empty(len(mesh.polygons), dtype=np.int32)
mesh.polygons.foreach_get('material_index', slots)
indices = np.empty(3 * len(mesh.polygons), dtype=np.int32)
mesh.loops.foreach_get('vertex_index', indices)
parts = {name: np.unique(indices.reshape(-1, 3)[slots == i])
         for i, name in enumerate(mesh.materials.keys())}
# The pre-mask fixture uses one fallback weight for each skin material.
colors = mesh.color_attributes.active_color
rgba = np.empty((len(colors.data), 4), dtype=np.float32)
colors.data.foreach_get('color', rgba.ravel())
alpha = rgba[:, 3] if colors.domain == 'CORNER' else rgba[indices, 3]
for i, name in enumerate(mesh.materials.keys()):
    weights = alpha.reshape(-1, 3)[slots == i]
    if name not in meta['subsurfaceProfile']['materials']:
        assert np.allclose(weights, 1), name
    elif sys.argv[-2] in ('masked', 'mapped'):
        assert 0 < weights.min() < weights.max() < 1, name
        assert np.ptp(weights) > (.05 if name == 'Lips' else .25), name
    else:
        assert np.allclose(weights, {'FaceSkin': .48, 'Skin': .35, 'Lips': .76}[name], atol=.004), name
keys = mesh.shape_keys.key_blocks
assert len(keys) > 45 and set(keys.keys()) == {'Basis', *meta['morphTargets']}
neutral = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
mesh.vertices.foreach_get('co', neutral)
coords = np.empty_like(neutral)
keys['Basis'].data.foreach_get('co', coords)
assert np.allclose(neutral, coords, atol=1e-6, rtol=0)
checks = {'jawOpen': ['Lips', 'Inner lip', 'Oral interior'],
          'tongueOut': ['Oral interior'], 'mouthSmileLeft': ['Lips', 'FaceSkin'],
          'eyeBlinkRight': ['FaceSkin' if sys.argv[-2] == 'mapped' else 'Skin', 'Sclera', 'Brows'],
          'lipAperture': ['FaceSkin']}
assert checks.keys() <= set(meta['morphTargets'])
for name in meta['morphTargets']:
    key = keys[name]
    assert key.value == 0
    key.data.foreach_get('co', coords)
    delta = np.abs((coords - neutral).reshape(-1, 3)).max(axis=1)
    assert 1e-5 < delta.max() < .05, name
    assert delta[neutral.reshape(-1, 3)[:, 2] < 1.4].max() < 1e-6, name
    if 'Scalp' in parts:
        assert delta[parts['Scalp']].max() < 1e-6, name
    for part in checks.get(name, []):
        assert delta[parts[part]].max() > 1e-4, (name, part)
    if name == 'eyeBlinkRight' and sys.argv[-2] == 'mapped':
        # A full lid closure travels farther than the scalp or socket.
        assert delta[parts['FaceSkin']].max() > .004
print('PORTRAIT FBX OK', len(keys) - 1)
