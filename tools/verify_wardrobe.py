"""Run in Blender background mode with --python-exit-code 1 --python tools/verify_wardrobe.py -- fitted-top.glb [--save]."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker'))
import build
import necklace
from neck_balance import balance_neck
import outfit_colors
import still


def mixed_materials(scene):
    mesh = bpy.data.meshes.new('Mixed')
    mesh.from_pydata([(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)], [], [(0, 1, 2), (0, 2, 3)])
    obj = bpy.data.objects.new('Mixed', mesh)
    scene.collection.objects.link(obj)
    for layer in ('Zipper_Test', 'Shirt_Test'):
        mesh.materials.append(bpy.data.materials.new(layer))
    mesh.polygons[1].material_index = 1
    owners = outfit_colors.top_owners([obj], 'Mixed.glb')
    assert owners[obj] == ['jacket', 'shirt']
    outfit_colors.visible_top(owners, ['jacket'])
    assert len(mesh.polygons) == 1 and mesh.polygons[0].material_index == 1
    bpy.data.objects.remove(obj, do_unlink=True)


def check_rig(scene, layered=False):
    rig = scene.objects['BodyRig']
    assert rig.data.pose_position == 'POSE'
    assert any(o.name.startswith(('Jacket_', 'Zipper_')) for o in scene.objects) == layered
    assert scene.objects['Brandon | petrol crew neck'].hide_render
    shirt = scene.objects['shirt01_Shirt_M_0']
    pieces = [shirt]
    if layered:
        pieces.append(scene.objects['Jacket_Fleece'])
    for label in ('Chain', 'Bail', 'Bezel', 'Stone'):
        obj = scene.objects['Forma | '+label]
        assert obj.parent.name == 'Forma | Necklace'
        pieces.append(obj)
        assert all(v.groups and abs(sum(g.weight for g in v.groups)-1.) < 1e-5 for v in obj.data.vertices)
        if label == 'Chain':
            assert obj.data.materials[0].metallic > .5
        assert np.isfinite(np.array(obj.bound_box)).all()
    for obj in pieces:
        follow = [m for m in obj.modifiers if m.type == 'ARMATURE' and m.object == rig]
        assert len(follow) == 1 and follow[0].show_render and follow[0].show_viewport, obj.name
    chain = scene.objects['Forma | Chain']
    def sample(frame):
        scene.frame_set(frame)
        return np.array(chain.evaluated_get(bpy.context.evaluated_depsgraph_get()).bound_box)
    assert not np.allclose(sample(0), sample(12))
    scene.frame_set(0)


def _surface(obj, graph):
    evaluated = obj.evaluated_get(graph)
    matrix = np.asarray(evaluated.matrix_world)
    if np.array_equal(matrix, np.eye(4)):
        return BVHTree.FromObject(obj, graph)
    mesh = evaluated.data
    vertices = np.empty((len(mesh.vertices), 3), dtype='f4')
    faces = np.empty((len(mesh.loop_triangles), 3), dtype='i4')
    mesh.vertices.foreach_get('co', vertices.ravel())
    mesh.loop_triangles.foreach_get('vertices', faces.ravel())
    world = vertices @ matrix[:3, :3].T + matrix[:3, 3]
    return BVHTree.FromPolygons(world.tolist(), faces.tolist(), all_triangles=True)


def check_contacts(scene):
    """Exercise both collar correctives and their release on a disposable scene."""
    sys.path.insert(0, str(build.STUDIO))
    import select_move
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    select_move.neutral_face(scene)
    drive = rig.animation_data_create()
    shirt = scene.objects['shirt01_Shirt_M_0']
    chain = scene.objects['Forma | Chain']
    jewelry = [scene.objects['Forma | '+k] for k in ('Chain', 'Bail', 'Bezel', 'Stone')]
    surfaces = [scene.objects[k] for k in ('Human', 'Torso_Skin', 'Brandon | unified head and neck')]
    surfaces.extend([shirt, *(o for o in scene.objects if o.name.startswith(('Jacket_', 'Zipper_')))])
    for name, frame, chin, nape in [('car_entry_close_door', 8, 1., 1.),
                                     ('car_exit_start', 14, 0., 1.),
                                     ('walk_forward', 0, 0., None)]:
        action = bpy.data.actions[name]
        drive.action, drive.action_slot = action, action.slots[0]
        scene.frame_set(frame)
        graph = bpy.context.evaluated_depsgraph_get()
        for obj in (shirt, chain):
            keys = obj.data.shape_keys
            assert np.isclose(keys.key_blocks['Forma | Collar under chin'].value, chin), (name, obj.name)
            assert all(c.driver.is_valid for c in keys.animation_data.drivers), (name, obj.name)
        if nape is not None:
            assert np.isclose(shirt.data.shape_keys.key_blocks['Forma | Rear collar ease'].value, nape)
        trees = {obj: _surface(obj, graph) for obj in jewelry + surfaces}
        for part in jewelry:
            for other in surfaces:
                assert not trees[part].overlap(trees[other]), (name, frame, part.name, other.name)
        # Evaluate in the moving upper chest frame. A shoulder mask can change
        # triangle indices, so the undeformed shirt is not an index map.
        head = trees[scene.objects['Brandon | unified head and neck']]
        chest = rig.pose.bones['DEF-spine.004']
        evaluated = shirt.evaluated_get(graph)
        relative = chest.bone.matrix_local @ chest.matrix.inverted() @ rig.matrix_world.inverted() @ evaluated.matrix_world
        mesh = evaluated.data
        for face, _ in trees[shirt].overlap(head):
            assert max((relative @ mesh.vertices[i].co).z for i in mesh.loop_triangles[face].vertices) < 1.41, name
    print('PASS chin and nape drivers, release and evaluated jewelry contacts', flush=True)


def fresh_scene():
    # Match the editable neck used by brandon_scene before fitting the
    # necklace, including when no custom sculpt controls have been set.
    bpy.ops.wm.open_mainfile(filepath=str(build.STUDIO / 'Brandon-hair-v48.blend'),
                             load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    balance_neck(scene)
    return scene


def run():
    args = sys.argv[sys.argv.index('--')+1:]
    top = Path(args[0]).resolve()
    job = dict(file=str(top), name='Zip jacket and shirt - Brandon.glb', fitBody='top',
               outfitColors=dict(jacket='#3d6093', shirt='#efd29c'))
    settings = dict(enabled=True, surface='shirt', length=65, width=4, clearance=2,
                    metal='#e6b660', roughness=.24, pendant=True, shape='disc', size=18,
                    position=0, stone='#181822', bezel='#e6b660', loopX=0, loopY=0, turn=0)
    scene = fresh_scene()
    mixed_materials(scene)
    tops = {}
    build.add_part(scene, dict(job, hiddenLayers=['jacket']), brandon=True, top_surfaces=tops)
    assert len(tops) == 1 and list(tops.values()) == [['shirt']]
    necklace.attach_necklace(scene, settings, tops, [], True)
    check_rig(scene)
    print('PASS independent hoodie and moving chain', flush=True)
    scratch = ROOT / 'backups' / 'wardrobe-dev-test'
    scratch.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=scratch) as folder:
        for layered in (False, True):
            if layered:
                scene = fresh_scene()
                tops = {}
                build.add_part(scene, job, brandon=True, top_surfaces=tops)
                necklace.attach_necklace(scene, settings, tops, [], True)
                check_rig(scene, layered)
            if '--save' in args:
                path = Path(folder) / ('layered.blend' if layered else 'shirt.blend')
                build.save_new(path)
                bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
                scene = bpy.context.scene
                check_rig(scene, layered)
                print('PASS saved copy reopened', path.name, flush=True)
            check_contacts(scene)
        scene = fresh_scene()
        tops = {}
        alignment = still.studio_transform(scene, 'relaxed')
        clothes = build.add_part(scene, dict(job, hiddenLayers=['shirt']), alignment,
                                 brandon=True, pose='relaxed', top_surfaces=tops)
        assert any(o.name.startswith('Zipper_') for o in clothes)
        assert all('shirt' not in o.name.lower() for o in clothes)
        path = Path(folder) / 'charm.obj'
        path.write_text('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
        charm = build.add_part(scene, dict(file=str(path)))
        cfg = dict(settings, shape='import', surface='jacket', turn=10)
        necklace.attach_necklace(scene, cfg, tops, charm, False)
        assert np.isclose(charm[0].matrix_world.to_scale()[0], cfg['size']*.001, atol=.0001)
        assert 'Forma | Stone' not in scene.objects
        assert 'Forma | Bail' in scene.objects
        print('PASS hidden shirt, attached imported charm and visible hardware', flush=True)


if __name__ == '__main__':
    run()
