"""Evaluate alternative earrings on the same rig without saving a Blender file."""
import argparse
from itertools import product
import json
from pathlib import Path
import sys
from time import monotonic
from unittest.mock import patch

import bpy
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'worker'), str(ROOT/'tools')]
import build
from scan_groom import surfaces, partition, select_move


def setup(job):
    # Invoke the actual export path through its final evaluated modifiers.
    # Leave the scene in memory. No project writes or temporary .blend copies.
    with patch.object(build, 'save_new') as save:
        build.build(str(job))
        save.assert_called_once()
    scene = bpy.context.scene
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    hair, face, ears, worn = surfaces(scene, 36)
    for item in ears:
        recipe = json.loads(item.obj['Forma piercing'])
        anchor = json.loads(item.obj['Forma anchor'])
        item.label = recipe['id']+'-'+{'left':'L','right':'R'}[anchor['side']]
    for part in face:
        if part.obj.get('Forma parted strands'):
            raise ValueError('Run this design separately. It affected the facial groom.')
    groups = dict(hair=hair, face=face, worn=worn, ears=ears)
    pairs = [*product(hair, face+worn+ears), *product(face, worn+ears), *product(worn, ears)]
    labels = {k:[s.label for s in g] for k,g in groups.items()}
    print('SURFACES', labels, flush=True)
    return scene, groups, pairs, labels


class Check:
    def __init__(self, groups, pairs):
        self.parts = [p for group in groups.values() for p in group]
        self.pairs = pairs
        self.a, self.b = np.array([(self.parts.index(a),self.parts.index(b)) for a,b in pairs]).T
        if len(set(p.label for p in self.parts)) != len(self.parts):
            raise ValueError('Duplicate surface labels')

    def frame(self, graph):
        for p in self.parts:
            p.evaluate(graph)
        lo = np.array([p.lo for p in self.parts])
        hi = np.array([p.hi for p in self.parts])
        if not np.isfinite(lo).all() or not np.isfinite(hi).all():
            raise ValueError('Nonfinite surface')
        a,b = self.a,self.b
        candidates = np.all((hi[a]>=lo[b]) & (hi[b]>=lo[a]),axis=1)
        result = {}
        for i in np.flatnonzero(candidates):
            first,second = self.pairs[i]
            hit = first.overlaps(second)
            if hit:
                result[first.label+'/'+second.label] = hit
        return result


def scan(args):
    if not 0 <= args.worker < args.workers <= 46:
        raise ValueError('Invalid worker')
    scene, groups, pairs, labels = setup(args.job)
    if select_move.check_catalog()!=46:
        raise ValueError('Unexpected action library')
    drive = scene.objects['BodyRig'].animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    check = Check(groups, pairs)
    start = monotonic()
    args.out.mkdir(exist_ok=True, parents=True)
    print('PAIRS',len(pairs),flush=True)
    for label in partition(args.workers)[args.worker]:
        action = bpy.data.actions[label]
        frames = range(select_move.MOVES[label]+1)
        if args.probe:
            frames = [f for i,f in [(1,0),(6,25),(6,26),(6,27),(6,28),(7,8),(8,6),(8,16),
                                    (8,17),(8,18),(8,19),(8,20),(8,21),(8,22),(37,0),(37,120),(38,79)]
                      if select_move.resolve_move(i)==label]
        if not frames:
            continue
        drive.action = action
        drive.action_slot = action.slots[0]
        rows = {}
        for f in frames:
            scene.frame_set(f)
            rows[f] = check.frame(graph)
            if args.probe or f%100==0 or (rows[f] and rows[f].keys()!=rows.get(f-1,{}).keys()):
                print('FRAME',label,f,rows[f],round(monotonic()-start,2),flush=True)
        with (args.out/(label+'.json')).open('x', encoding='utf-8') as file:
            json.dump(dict(pairs=len(pairs),mode='probe' if args.probe else 'all',fixture=args.job.stem,
                           action=label,surfaces=labels,frames=rows),file,separators=(',',':'))
        print('DONE',label,len(rows),'flagged',sum(bool(r) for r in rows.values()),
              round(monotonic()-start,2),flush=True)


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('job',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('worker',type=int)
    cli.add_argument('workers',type=int)
    cli.add_argument('--probe',action='store_true')
    scan(cli.parse_args(sys.argv[sys.argv.index('--')+1:]))
