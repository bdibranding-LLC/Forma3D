"""Reopen the paired XL cross and pavé test export and check the moving pivots."""
from itertools import combinations, product
import json
from math import degrees
from pathlib import Path
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from scan_earrings import Check, select_move, surfaces
from head_surface import HEAD


def verify(path):
    bpy.ops.wm.open_mainfile(filepath=str(path.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    head, rig = scene.objects[HEAD], scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    hair, face, ears, worn = surfaces(scene, 4)
    pivots = []
    for item in ears:
        pin = item.obj
        recipe, anchor = (json.loads(pin[key]) for key in ('Forma piercing', 'Forma anchor'))
        item.label = recipe['style']+'-'+anchor['side']
        assert pin.parent == head and pin.parent_type == 'VERTEX_3'
        pivots.append((pin, list(pin.parent_vertices), np.array(anchor['weights'])))
        if recipe['style'] == 'cross':
            assert recipe['size'] == 24 and recipe['drop'] == 28
            assert pin.rotation_mode == 'AXIS_ANGLE'
            assert pin.animation_data.drivers[0].driver.is_simple_expression
    assert {p.label for p in ears} == {f'{kind}-{side}' for kind in ('cross','pave') for side in ('left','right')}
    check = Check(dict(hair=hair, face=face, worn=worn, ears=ears),
                  [*product(hair+face+worn, ears), *combinations(ears, 2)])
    count = 0
    worst = 0.
    for number, frames in [(1,[0]), (6,range(23,32)), (7,[8]), (8,range(7,23)),
                           (37,[0,8,30,64,120,130]), (38,[0,79,115,130])]:
        action = bpy.data.actions[select_move.resolve_move(number)]
        drive.action, drive.action_slot = action, action.slots[0]
        peak = 0.
        for frame in frames:
            scene.frame_set(frame)
            hits = check.frame(graph)
            assert not hits, (action.name, frame, hits)
            ev = head.evaluated_get(graph)
            assert len(ev.data.vertices) == len(head.data.vertices)
            for pin, indices, weights in pivots:
                tri = np.array([ev.matrix_world @ ev.data.vertices[i].co for i in indices])
                m = np.array(pin.matrix_world)
                error = np.linalg.norm(m[:3,3] - weights @ tri)
                assert error < 2.e-6, (pin.name, frame, error)
                assert np.allclose(m[:3,:3].T @ m[:3,:3], np.eye(3), atol=1.e-5)
                worst = max(worst, error)
                if pin.rotation_mode == 'AXIS_ANGLE':
                    assert pin.animation_data.drivers[0].is_valid
                    peak = max(peak, degrees(pin.rotation_axis_angle[0]))
            count += 1
        print(action.name, 'peak degrees', peak, flush=True)
        if number in (6,8,37):
            assert peak > 1., action.name
        if number == 1:
            assert peak == 0.
    print('Verified', count, 'frames. Maximum pivot error in mm', worst*1000, flush=True)


if __name__ == '__main__':
    verify(Path(sys.argv[-1]))
