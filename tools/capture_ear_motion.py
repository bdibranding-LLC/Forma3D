"""Record the actual Blender action transforms once for all scalp hair options.

    blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
        --python tools/capture_ear_motion.py -- dread.json motion.npz [--probe probe.npz]

Inputs use the --earrings fixture from groom_fixture.mjs. Geometry is unmodified
pin-local data. World matrices consume homogeneous column vectors. The hair
carrier has the same parent and inverse as catalog_hair.install. Upper back
and follow-through are read from the original drape graph's target empties.
With --sizes hoops or --sizes cross, capture the supplementary slider cases
from verify_earring_sizes.py in a separate archive. Use --test-drape to
compare an existing capture with the real slot 2 groom instead of writing.
"""
import argparse
import json
from pathlib import Path
import sys
from time import monotonic

import bpy
from mathutils import Matrix
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'worker'), str(ROOT / 'studio' / 'Brandon-Hair-v48'), str(ROOT / 'tools')]
import build
from catalog_hair import SKULL
from head_surface import HEAD, _read
from piercings import attach_piercings
import select_move


def carrier(scene, rig):
    bone = rig.data.bones[SKULL]
    rest = bone.matrix_local.copy()
    rest.translation = bone.tail_local
    marker = bpy.data.objects.new('Test | Hair carrier', None)
    scene.collection.objects.link(marker)
    marker.parent, marker.parent_type, marker.parent_bone = rig, 'BONE', SKULL
    marker.matrix_parent_inverse = (rig.matrix_world @ rest).inverted()
    marker.matrix_basis = Matrix.Identity(4)
    return marker


def check_drape(recipe, path):
    """Test the recorded transforms against all Long Wavy points on three frames per move."""
    with np.load(path) as data:
        s,b,v = [data[k].astype('f8') for k in ('skull','back','sway')]
        index = {(a,int(f)):i for i,(a,f) in enumerate(zip(data['action'],data['frame']))}
        assert len(index) == len(s) == 5613
        assert json.loads(str(data['recipe'])) == recipe
    scene = build.brandon_scene(dict(recipe, hair=2, move=1))
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    objects = [o for o in bpy.data.collections['Hair B | Long wavy'].objects if o.type=='CURVES']
    for obj in scene.objects:
        if obj.type in ('MESH','CURVES','CURVE') and obj not in objects:
            obj.hide_viewport = True
    parts = []
    for obj in objects:
        a = obj.data.attributes
        xyz = _read(a['position'].data,'vector').astype('f8')
        chest = _read(a['ChestInfluence'].data,'value',1).astype('f8')
        tip = _read(a['TipFlex'].data,'vector').astype('f8')
        x,y,z = xyz.T
        near = ((abs(x+.007)>.045) & (abs(x+.007)<.13) & (z>1.49) & (z<1.69) &
                (y>-.075) & (y<.09))
        parts.append((obj,xyz,chest,tip,near))
    assert len(parts) == 5 and sum(len(p[1]) for p in parts) == 701114
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    worst = local = 0.
    total = region = 0
    for label, last in select_move.MOVES.items():
        action = bpy.data.actions[label]
        drive.action, drive.action_slot = action, action.slots[0]
        for f in [0,last//2,last]:
            scene.frame_set(f)
            i = index[label,f]
            rel = np.linalg.inv(s[i]) @ b[i]
            for obj,xyz,chest,tip,near in parts:
                ev = obj.evaluated_get(graph)
                assert np.allclose(np.asarray(ev.matrix_world),s[i],atol=2.e-6,rtol=0.)
                actual = _read(ev.data.attributes['position'].data,'vector')
                predicted = xyz + (xyz @ rel[:3,:3].T + rel[:3,3] - xyz) * chest + tip * v[i]
                error = np.linalg.norm(predicted-actual,axis=1)
                assert np.isfinite(error).all()
                worst = max(worst,error.max())
                local = max(local,error[near].max(initial=0.))
                total += len(xyz)
                region += int(near.sum())
        print('ACTION',label,'peak (m)',worst,local,flush=True)
    print('CHECKED',total,'knots, near ears',region,'peak (m)',worst,local,flush=True)
    assert total == 96753732 and region and worst < 2.e-6


def capture(args):
    job = json.loads(args.fixture.read_text(encoding='utf-8'))
    recipe = {k: job[k] for k in ['sculpt', 'relaxedLips', 'matchedLips', 'beard', 'mustache']}
    if args.test_drape:
        return check_drape(recipe,args.output)
    for path in [args.output, args.probe]:
        if path:
            if path.exists():
                raise FileExistsError(path)
            path.parent.mkdir(parents=True, exist_ok=True)
    scene = build.brandon_scene(dict(recipe, hair=0, move=1))
    assert select_move.check_catalog() == 46
    catalog = json.loads((ROOT / 'public/moves.json').read_text(encoding='utf-8'))
    assert [(r['name'], r['frames']) for r in catalog] == [(k,v+1) for k,v in select_move.MOVES.items()]
    rig = scene.objects['BodyRig']
    head = scene.objects[HEAD]
    skull = carrier(scene, rig)
    back = scene.objects['Brandon | Upper back anchor']
    sway = scene.objects['Brandon | Hair follow-through']
    jobs = job['piercings']
    assert len(jobs) == 18
    if args.sizes:
        from verify_earring_sizes import variants
        jobs = list(variants(next(r for r in jobs if r['id']=='lobe-cross'), args.sizes))
    pins = [pin for i in range(0,len(jobs),18)
            for pin in attach_piercings(scene, jobs[i:i+18])]
    assert len(pins) == len(jobs)*2 > 0
    for obj in scene.objects:
        if obj.type in ('MESH','CURVES','CURVE') and obj != head and obj not in pins:
            obj.hide_viewport = True
    select_move.detach(rig)
    rig.data.pose_position = 'REST'
    scene.frame_set(0)
    graph = bpy.context.evaluated_depsgraph_get()

    def matrix(obj):
        return np.asarray(obj.evaluated_get(graph).matrix_world)

    data = dict(rest_ears=np.stack([matrix(o) for o in pins]), rest_skull=matrix(skull),
                rest_back=matrix(back), rest_sway=matrix(sway)[:3,3], recipe=json.dumps(recipe))
    labels, anchors, weights = [], [], []
    for i, pin in enumerate(pins):
        assert pin.parent == head and pin.parent_type == 'VERTEX_3'
        assert not pin.modifiers and not pin.data.shape_keys
        anchor = json.loads(pin['Forma anchor'])
        labels.append(json.loads(pin['Forma piercing'])['id'] + '-' + anchor['side'][0].upper())
        anchors.append(list(pin.parent_vertices))
        weights.append(anchor['weights'])
        data[f'xyz{i}'] = _read(pin.data.vertices, 'co')
        data[f'tri{i}'] = _read(pin.data.loop_triangles, 'vertices', 3, 'i4')
    assert len(set(labels)) == len(labels)
    data['labels'] = labels
    print('MOUNTS',labels,flush=True)
    indices, inverse = np.unique(anchors, return_inverse=True)
    inverse = inverse.reshape(-1,3)
    drive = rig.animation_data_create()
    rig.data.pose_position = 'POSE'
    start = monotonic()

    def sweep(path, reduced):
        rows = dict(action=[],frame=[],skull=[],back=[],sway=[],ears=[])
        peak_error = 0.
        for entry in catalog:
            label = entry['name']
            act = bpy.data.actions[label]
            drive.action, drive.action_slot = act, act.slots[0]
            frames = range(entry['frames'])
            if reduced:
                frames = {1:[0],6:[25,26,27,28],7:[8],8:[15,16,17,18,19],37:[0,120],38:[114,115,116]}.get(entry['id'],[])
            if not frames:
                continue
            for f in frames:
                scene.frame_set(f)
                m = np.stack([matrix(o) for o in pins])
                h = head.evaluated_get(graph)
                tri = np.array([h.matrix_world @ h.data.vertices[int(i)].co for i in indices])[inverse]
                error = np.linalg.norm(m[:,:3,3] - np.einsum('ij,ijk->ik', weights, tri), axis=1).max()
                assert error < 2.e-6, (label,f,error)
                peak_error = max(peak_error, error)
                rows['action'].append(label)
                rows['frame'].append(f)
                rows['skull'].append(matrix(skull))
                rows['back'].append(matrix(back))
                rows['sway'].append(matrix(sway)[:3,3])
                rows['ears'].append(m)
            print('ACTION',label,len(frames),len(rows['frame']),round(monotonic()-start,2),flush=True)
        for key in ('ears','skull','back'):
            a = np.asarray(rows[key])
            r = a[..., :3,:3]
            # The upper back may stretch slightly as the spine bends.
            assert np.isfinite(a).all() and np.all(np.linalg.det(r)>0.), key
            err = np.max(np.abs(r.swapaxes(-1,-2) @ r - np.eye(3)))
            print('TRANSFORM',key,'max orthogonality error',err,flush=True)
            if key != 'back':
                assert err < 2.e-5, key
        assert np.isfinite(rows['sway']).all()
        assert all(d.is_valid for o in pins if o.animation_data for d in o.animation_data.drivers)
        assert len(rows['frame']) == (16 if reduced else 5613)
        with path.open('xb') as dst:
            np.savez(dst, **data, **rows)
        print('DONE',path,'max anchor error (m)',peak_error,flush=True)

    if args.probe:
        sweep(args.probe, True)
    sweep(args.output, False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('fixture', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--probe', type=Path)
    parser.add_argument('--sizes', choices=('hoops','cross'))
    parser.add_argument('--test-drape', action='store_true')
    capture(parser.parse_args(sys.argv[sys.argv.index('--')+1:]))
