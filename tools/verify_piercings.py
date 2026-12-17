"""Check surface attachment on a disposable copy of Brandon.

From the Forma directory, use the fitted zip hoodie and shirt upload.

    blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tools/verify_piercings.py -- --save --all-frames --top data/assets/a0154f17-c446-481b-90bb-9673337a5d74.glb

Substitute the local fitted Top path as needed. The fixture has ten visible
mounts across seven sites, including mirrored ears and a custom OBJ. One
hidden piece checks that disabled jewelry stays out of the exported scene.

After reopening the copy, compare each mount's world origin with the point
reconstructed from the deformed triangle corners and stored barycentric
weights. Use the original vertex numbers to track the skin through the
hoodie's sleeve mask. Check the surface normal and rigid axes too. The
threshold for position error is 0.002 mm. Test every whole frame of the
46 catalog actions, then activate each non-basis expression separately.
Omit --all-frames for the first, middle and last frame of each action.
This checks attachment. It does not measure collisions or occlusion.
"""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker'))
import build
from head_surface import HEAD, _read
from piercings import attach_piercings


def recipes(folder):
    path = folder / 'stud.obj'
    path.write_text('v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\nf 1 2 4\n')
    def pin(site, side, style, **extra):
        return dict(id=site+style+side, enabled=True, site=site, side=side, style=style,
                    size=5 if style == 'stud' else 11, gauge=1.4, clearance=.2,
                    angle=17, x=1.2, y=-.3, metal='#edbe78', stone='#51aced',
                    gem=True, roughness=.19, **extra)
    return [
        pin('lobe', 'both', 'stud'), pin('helix', 'both', 'hoop'),
        pin('nostril', 'left', 'stud'), pin('septum', 'center', 'hoop'),
        pin('brow', 'right', 'barbell'),
        pin('lip', 'right', 'hoop', anchor=dict(triangle=70552, side='right', weights=[.52, .40, .08])),
        pin('navel', 'center', 'barbell'),
        pin('lobe', 'right', 'import', piercingFile=str(path), piercingKey='a'*36+'.obj'),
        dict(pin('lip', 'left', 'stud'), enabled=False)
    ]


def check(scene, full):
    import select_move
    pins = [o for o in scene.objects if 'Forma piercing' in o]
    assert len(pins) == 10
    head, torso = scene.objects[HEAD], scene.objects['Torso_Skin']
    for pin in pins:
        recipe = json.loads(pin['Forma piercing'])
        assert recipe['enabled'] and 'piercingFile' not in recipe
        assert pin.parent_type == 'VERTEX_3' and pin.parent in (head, torso)
        assert len(pin.data.materials) == (1 if recipe['style'] == 'import' else 2)
        assert np.max(np.abs(_read(pin.data.vertices, 'co'))) < .03
        assert pin.data.has_custom_normals
    # Trace original vertex numbers through optional sleeve masks.
    for obj in (head, torso):
        index = obj.data.attributes.new('verify_id', 'INT', 'POINT')
        index.data.foreach_set('value', np.arange(len(index.data), dtype='i4'))
    rig = scene.objects['BodyRig']
    # For a long scan only the skin and jewelry need full mesh evaluation.
    # Retain the rig, constraints, drivers, shape keys and sleeve mask.
    if full:
        for obj in scene.objects:
            if obj.type in {'MESH', 'CURVE', 'CURVES'} and obj not in [head, torso, *pins]:
                if obj.name != 'Jacket_Fleece':
                    obj.hide_viewport = True
    select_move.detach(rig)
    driver = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    targets = [(pin, list(pin.parent_vertices), np.array(json.loads(pin['Forma anchor'])['weights'])) for pin in pins]
    def verify():
        posed = {}
        for obj in (head, torso):
            ev = obj.evaluated_get(graph)
            indices = _read(ev.data.attributes['verify_id'].data, 'value', 1, 'i4').ravel()
            positions = np.full((len(obj.data.vertices), 3), np.nan)
            positions[indices] = _read(ev.data.vertices, 'co')
            posed[obj] = positions
        errors = []
        for pin, idx, weights in targets:
            tri = posed[pin.parent][idx]
            m = np.array(pin.matrix_world)
            n = np.cross(tri[1]-tri[0], tri[2]-tri[0])
            distance = np.linalg.norm(m[:3, 3] - weights @ tri)
            assert distance < 2e-6, (pin.name, distance, scene.frame_current)
            assert np.dot(n/np.linalg.norm(n), m[:3, 2]) > .999, pin.name
            assert np.allclose(m[:3, :3].T @ m[:3, :3], np.eye(3), atol=1e-5), pin.name
            errors.append(distance)
        return max(errors)
    frames = 0
    worst = 0.
    for name, last in select_move.MOVES.items():
        action = bpy.data.actions[name]
        driver.action, driver.action_slot = action, action.slots[0]
        for f in (range(last+1) if full else [0, last//2, last]):
            scene.frame_set(f)
            worst = max(worst, verify())
            frames += 1
        if full:
            print('PASS', name, 'through frame', last, 'cumulative', frames, flush=True)
    print('PASS', len(pins), 'mounts,', len(select_move.MOVES), 'actions,', frames,
          'frames, largest position error (mm)', round(worst*1000, 6), flush=True)
    keys = head.data.shape_keys
    moved = 0
    for block in keys.key_blocks:
        if block == keys.reference_key:
            continue
        start = np.stack([pin.matrix_world.translation for pin in pins])
        old = block.value
        block.value = 1.
        bpy.context.view_layer.update()
        verify()
        delta = np.stack([pin.matrix_world.translation for pin in pins]) - start
        moved += int(np.max(np.abs(delta)) > .0001)
        block.value = old
        bpy.context.view_layer.update()
    assert moved
    print('PASS', len(keys.key_blocks)-1, 'expression keys,', moved, 'moved piercing anchors', flush=True)


def run():
    args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    scratch = ROOT / 'backups' / 'piercing-blender'
    scratch.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=scratch) as path:
        folder = Path(path)
        scene = build.brandon_scene(dict(hair=0, move=2, beard='shaved',
              sculpt=dict(earSize=-51, lipWidth=100, jawWidth=73, neckWidth=-80)))
        if '--top' in args:
            top = Path(args[args.index('--top')+1]).resolve()
            build.add_part(scene, dict(file=str(top), fitBody='top',
                           name='Zip jacket and shirt - Brandon.glb'), brandon=True)
        before = _read(scene.objects[HEAD].data.vertices, 'co')
        attach_piercings(scene, recipes(folder))
        assert np.array_equal(before, _read(scene.objects[HEAD].data.vertices, 'co'))
        if '--save' in args:
            blend = folder / 'piercings.blend'
            build.save_new(blend)
            bpy.ops.wm.open_mainfile(filepath=str(blend), load_ui=False, use_scripts=False)
            scene = bpy.context.scene
            print('PASS saved and reopened', flush=True)
        check(scene, '--all-frames' in args)


if __name__ == '__main__':
    run()
