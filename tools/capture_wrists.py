"""Capture wrist-local triangles from the evaluated Brandon animation fixture.
Run in background Blender. See docs/wrist-animation.md.
"""
from pathlib import Path
import sys
import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1]/'worker')]
from scan_wardrobe import partition, select_move, name
from scan_groom import read, surfaces, Surface
from wrist_fit import wrist_matrix, sleeve_mask, SLEEVES


def capture(scene, rig, graph, output, worker, count):
    hair, facial, pins, worn = surfaces(scene, 4)
    skin = [Surface(o, name(o)) for o in scene.objects if o.type == 'MESH'
            and name(o) in ('Human', 'Neck', 'Torso_Skin') and not o.hide_render]
    assert len(skin) == 3
    parts = skin + worn + pins + facial
    for p in hair:
        p.obj.hide_viewport = True  # Tested separately against the full catalog.
    rig.data.pose_position = 'REST'
    scene.frame_set(0)
    for p in parts:
        p.masks = None
        if p.label in SLEEVES:
            p.evaluate(graph)
            p.masks = np.stack([sleeve_mask(p.xyz, np.linalg.inv(wrist_matrix(rig, s)) @ p.world)
                                for s in 'LR'], axis=1)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    labels = [p.label for p in parts]
    print('SURFACES', labels, flush=True)
    for action in partition(count)[worker]:
        act = bpy.data.actions[action]
        drive.action = act
        drive.action_slot = act.slots[0]
        vertices, triangles, offsets, matrices = [], [], [], []
        for f in range(select_move.MOVES[action]+1):
            scene.frame_set(f)
            pair = np.array([wrist_matrix(rig, s) for s in 'LR'])
            matrices.append(pair)
            inv = np.linalg.inv(pair)
            for i,p in enumerate(parts):
                ev = p.obj.evaluated_get(graph)
                bound = np.array(ev.bound_box)
                box = inv @ np.asarray(ev.matrix_world)
                c = box[:,:3,:3] @ ((bound[0]+bound[6])*.5) + box[:,:3,3]
                d = np.abs(box[:,:3,:3]) @ (np.abs(bound[6]-bound[0])*.5)
                pad = .09 if p.masks is not None else .001
                possible = np.all(np.abs(c-[0,.036,0]) < d + [.053,.043,.053] + np.array(pad), axis=1)
                if not possible.any():
                    continue
                p.evaluate(graph)
                for k in np.nonzero(possible)[0]:
                    m = inv[k] @ p.world
                    xyz = p.xyz @ m[:3,:3].T + m[:3,3]
                    # Enclose both exposed and pushed sleeves, including the
                    # opposite arm. Reject only on a shared separating plane.
                    x,y,z = xyz.T
                    pad = 0. if p.masks is None else .09*p.masks.sum(axis=1)
                    codes = ((x < -.053-pad).astype('u1') + (x > .053+pad)*2 +
                             (y < -.007-pad)*4 + (y > .079+pad)*8 +
                             (z < -.053-pad)*16 + (z > .053+pad)*32).astype('u1')
                    a,b,c = p.ids.T
                    tri = p.ids[(codes[a]&codes[b]&codes[c]) == 0]
                    if not len(tri):
                        continue
                    ix, remap = np.unique(tri.ravel(),return_inverse=True)
                    assert len(ix)<65535
                    v = np.zeros((len(ix),5),'f4')
                    v[:,:3] = xyz[ix]
                    if p.masks is not None:
                        v[:,3:] = p.masks[ix]
                    offsets.append([f,k,i,len(ix),len(tri)])
                    vertices.append(v)
                    triangles.append(remap.reshape(-1,3).astype('u2'))
        np.savez(output/(action+'.npz'), labels=labels, rows=offsets, vertices=np.concatenate(vertices),
                 triangles=np.concatenate(triangles), matrices=matrices)
        print('DONE', action, len(matrices), flush=True)


if __name__ == '__main__':
    out, worker, count, fixture = sys.argv[sys.argv.index('--')+1:]
    bpy.ops.wm.open_mainfile(filepath=fixture, load_ui=False, use_scripts=False)
    sc = bpy.context.scene
    rig = sc.objects['BodyRig']
    select_move.check_catalog()
    select_move.detach(rig)
    output = Path(out)
    output.mkdir(exist_ok=True, parents=True)
    capture(sc, rig, bpy.context.evaluated_depsgraph_get(), output, int(worker), int(count))
