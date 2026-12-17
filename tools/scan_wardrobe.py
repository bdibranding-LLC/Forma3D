"""Check the evaluated Blender copy, never the open project or the source files.

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
    --python tools/scan_wardrobe.py -- report 0 1 path/to/dressed.blend

For a parallel run use distinct zero-based worker numbers and the same total.
The fixture is a Forma Blender copy with the fitted Top, trousers and curb chain.
"""
from pathlib import Path
import sys
import json
from itertools import combinations
from time import monotonic

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'studio' / 'Brandon-Hair-v48'))
sys.path.insert(0, str(ROOT / 'tools'))
import select_move
from wardrobe_visibility import exposed


def name(obj):
    return (obj.name.replace('Brandon | unified head and neck', 'Neck')
            .replace('Forma | ', '').replace('pants01_Pants_M_0', 'Pants')
            .replace('shirt01_Shirt_M_0', 'Shirt').replace('Jacket_', '')
            .replace('pants01_buttons_0', 'Buttons'))


def pairs_for(scene):
    # Test the whole hoodie, including the zipper, pocket trim, cords and cuffs.
    # Attached seams, stones seated in bezels and adjacent chain links are not
    # separate garment layers. Include loose drawstrings against the shell.
    meshes = [o for o in scene.objects if o.type == 'MESH' and not o.hide_render]
    skin = [o for o in meshes if name(o) in ('Human', 'Torso_Skin', 'Neck')]
    pants = [o for o in meshes if name(o) in ('Pants', 'Buttons')]
    jewelry = [o for o in meshes if name(o) in ('Chain', 'Bezel', 'Stone', 'Bail')]
    top = [o for o in meshes if o.name.startswith(('Jacket_', 'Zipper_')) or name(o) == 'Shirt']
    hoodie = [o for o in top if name(o) != 'Shirt']
    if (len(skin), len(pants), len(jewelry), len(top)) != (3, 2, 4, 14):
        raise ValueError('Incomplete fixture: ' + repr([o.name for o in skin+pants+jewelry+top]))
    parts = sorted(skin+top+jewelry+pants, key=lambda o: o.name)
    pairs = []
    for a, b in combinations(parts, 2):
        if (a in skin+pants and b in skin+pants) or (a in jewelry and b in jewelry):
            continue
        if a in hoodie and b in hoodie:
            group = {name(a), name(b)}
            if not (group & {'Drawcord', 'Zipper_Tip'} and group & {'Fleece', 'Zipper_Track', 'Zipper_Teeth'}):
                continue
        pairs.append((a, b))
    return parts, pairs


def partition(workers):
    # Balance the unusually long driving action against several shorter takes.
    todo, loads = [[] for _ in range(workers)], [0]*workers
    for label, last in sorted(select_move.MOVES.items(), key=lambda item: -item[1]):
        i = loads.index(min(loads))
        todo[i].append(label)
        loads[i] += last+1
    return todo


def scan(out, worker, workers, source):
    if not (0 <= worker < workers <= len(select_move.MOVES)):
        raise ValueError('Invalid worker range.')
    bpy.ops.wm.open_mainfile(filepath=str(source.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    select_move.check_catalog()
    rig = scene.objects['BodyRig']
    parts, pairs = pairs_for(scene)
    # Exclude hair, guides and other unrelated geometry from the obstacle set.
    for obj in scene.objects:
        if obj.type in {'MESH', 'CURVES', 'CURVE'} and obj not in parts:
            obj.hide_viewport = True
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    out.mkdir(parents=True, exist_ok=True)
    print('Pairs per frame:', len(pairs), flush=True)
    start = monotonic()
    for label in partition(workers)[worker]:
        action = bpy.data.actions[label]
        drive.action = action
        drive.action_slot = action.slots[0]
        rows = []
        for f in range(select_move.MOVES[label]+1):
            scene.frame_set(f)
            for obj in parts:
                ev = obj.evaluated_get(graph)
                if not len(ev.data.polygons) or not np.allclose(np.asarray(ev.matrix_world), np.eye(4), atol=1e-7):
                    raise ValueError('Expected nonempty, identity-space geometry: '+obj.name)
            trees = {o: BVHTree.FromObject(o, graph) for o in parts}
            hits = {(a,b): overlap for a,b in pairs if (overlap := trees[a].overlap(trees[b]))}
            visible = exposed(graph, trees, hits)
            rows.append({name(a)+'/'+name(b): [len(values), visible[a,b]]
                         for (a,b), values in hits.items()})
        with (out / (label+'.json')).open('x', encoding='utf-8') as dest:
            json.dump(rows, dest, separators=(',', ':'))
        print('DONE', label, len(rows), round(monotonic()-start, 2), flush=True)


if __name__ == '__main__':
    dest, index, count, path = sys.argv[sys.argv.index('--')+1:]
    scan(Path(dest), int(index), int(count), Path(path))
