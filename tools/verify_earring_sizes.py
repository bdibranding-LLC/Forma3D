"""Recheck slider combinations near the shoulder, neck and chain in a saved outfit."""
from itertools import product
import json
from pathlib import Path
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from scan_earrings import Check, select_move, surfaces
from scan_groom import Surface
from verify_ear_skin import ExposedEarrings
from head_surface import HEAD


def variants(base, group):
    # Both ears, half-mm increments along the principal sliders, plus
    # combinations either side of the shoulder and chest driver thresholds.
    if group == 'hoops':
        for i in range(16, 57):
            yield dict(base, id=f'drop-{i}', size=16, drop=i/2)
        for i in range(33, 49):
            yield dict(base, id=f'short-{i}', size=i/2, drop=8)
            for style in ('slim', 'huggie'):
                job = dict(base, id=f'{style}-{i}', size=i/2, style=style,
                           gauge=1.4 if style=='slim' else 1.6)
                del job['drop']
                yield job
    elif group == 'cross':
        for size in range(17, 25):
            lengths = {10,12,14,16,18,24,26,28,44.5-size, *range(44-size,29)}
            for drop in sorted(lengths):
                yield dict(base, id=f'cross-{size}-{int(drop*2)}', size=size, drop=drop)
    else:
        raise ValueError('Expected hoops or cross')


def verify(fixture, filename, group):
    bpy.ops.wm.open_mainfile(filepath=str(filename.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    hair, face, _, worn = surfaces(scene, 4)
    assert len(worn) == 22
    rig.data.pose_position = 'REST'
    scene.frame_set(0)
    skin = [scene.objects[n] for n in (HEAD, 'Human', 'Torso_Skin')]
    recipes = json.loads(fixture.read_text(encoding='utf-8'))['piercings']
    jobs = list(variants(next(r for r in recipes if r['id']=='lobe-cross'), group))
    tests = [ExposedEarrings(scene, skin[0], jobs[i:i+18]) for i in range(0,len(jobs),18)]
    ears = []
    for test in tests:
        for pin in test.pins:
            label = json.loads(pin['Forma piercing'])['id']+'-'+json.loads(pin['Forma anchor'])['side']
            ears.append(Surface(pin, label))
    check = Check(dict(hair=hair, face=face, worn=worn, ears=ears), list(product(hair+face+worn, ears)))
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    count = flagged = 0
    for number,frames in [(1,[0]), (6,range(21,37)), (8,range(6,23)),
                          (37,[0,8,12,23,32,44,58,63,72,115,132]), (38,range(111,125))]:
        act = bpy.data.actions[select_move.resolve_move(number)]
        drive.action, drive.action_slot = act, act.slots[0]
        for frame in frames:
            scene.frame_set(frame)
            row = check.frame(graph)
            for test in tests:
                row.update(test.contacts(graph, skin))
            count += 1
            if row:
                flagged += 1
            print('CHECK',act.name,frame,len(row),row,flush=True)
    print(group,len(jobs),'settings',len(ears),'mounts',count,'frames',flagged,'flagged',flush=True)
    assert count == 59 and not flagged


if __name__ == '__main__':
    verify(Path(sys.argv[-3]),Path(sys.argv[-2]),sys.argv[-1])
