"""Compile every source strand into FHR2 using the Blender export fitter.

Run via Blender 5.2 background with --factory-startup --disable-autoexec.
Optional arguments after -- are --source <Forma app root>, --shards N,
--shard I (zero based), --resume, --roots <space separated root IDs>.
Little-endian layout: 36-byte FHR2 header {magic, curves, knots, low xyz,
step xyz}, four bytes per curve {knot count, linear rgb * 212}, then XYZ
uint16 triplets for all knots followed by radius bytes in micrometres.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import sys
import time

import bpy
import numpy as np

sys.dont_write_bytecode = True
APP = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(APP/'worker'), str(APP/'blender')]
import catalog_hair as groom
from export_catalog_hair import align
from export_preview import point_transform

OUT = APP/'public/hair/dense'
QA = APP/'qa/dense'
FIRST = ['e57cb348aaf0c430', 'f0f1eec47fc2525f', 'c9b2e65a84ed2ed0',
         '7639e2345883a720', 'dad885c62fa83e03', '8ea021c5a8bfae9d']


def pack(row, scene, matrix, expected):
    root = row['root']
    curves = row['strands']
    knots = sum(expected[row['frame']+'-'+p]['strands'] * expected[row['frame']+'-'+p]['knots'] for p in row['pieces'])
    xyz = np.empty((knots, 3), dtype='f4')
    rad = np.empty(knots, dtype='u1')
    meta = np.empty((curves, 4), dtype='u1')
    ci, ki = 0, 0
    for piece, fitted, widths, rgba in groom.fitted_pieces(scene, row, full=True):
        n, k = fitted.shape[:2]
        assert 2 <= k <= 255 and n > 0 and np.isfinite(widths).all()
        meta[ci:ci+n, 0] = k
        meta[ci:ci+n, 1:] = np.clip(np.rint(rgba[:, :3] * 212), 1, 255)
        posed = point_transform(groom.pose_points(scene, fitted), matrix)
        xyz[ki:ki+n*k] = posed.reshape(-1, 3)
        rad[ki:ki+n*k] = np.clip(np.rint(widths.ravel()*1e6), 0, 255)
        ci += n
        ki += n*k
    assert ci == curves and ki == knots and meta[:,0].sum() == knots
    assert np.isfinite(xyz).all() and rad.max() <= 95 and rad.max() > 0
    low, high = xyz.min(axis=0), xyz.max(axis=0)
    step = np.maximum((high-low)/65535., 1e-10).astype('f4')
    xyz -= low
    xyz /= step
    np.rint(xyz, out=xyz)
    np.clip(xyz, 0, 65535, out=xyz)
    quantized = xyz.astype('<u2')
    header = struct.pack('<4sII6f', b'FHR2', curves, knots, *low, *step)
    target = OUT/(root+'.hair')
    temp = target.with_suffix('.part')
    digest = hashlib.sha256()
    with temp.open('wb') as stream:
        for block in (header, meta, quantized, rad):
            stream.write(block)
            digest.update(block)
    assert temp.stat().st_size == 36 + 4*curves + 7*knots
    os.replace(temp, target)
    return dict(id=root, curves=curves, knots=knots, bytes=target.stat().st_size, sha256=digest.hexdigest(),
                maxRadius=int(rad.max()), maxHalfStepMicron=round(float(step.max())*500000, 4))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=APP)
    parser.add_argument('--shards', type=int, default=1)
    parser.add_argument('--shard', type=int, default=0)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--roots', nargs='+')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    assert 0 <= args.shard < args.shards
    groom.APP = args.source.resolve()
    rows = json.loads((APP/'public/hair/catalog.json').read_bytes())['styles']
    expected = json.loads((groom.APP/'studio/hair/piece-hashes.json').read_bytes())
    by_root = {r['root']:r for r in rows}
    order = args.roots or ([k for k in FIRST if k in by_root] + [k for k in by_root if k not in FIRST])
    selected = order[args.shard::args.shards]
    OUT.mkdir(parents=True, exist_ok=True)
    QA.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(groom.APP/'studio/Brandon-Hair-v48/Brandon-hair-v48.blend'),
                            load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    matrix = align(scene)
    # The head is immutable across the batch. Reuse one nearest-surface index.
    fitter = groom.make_fitter(scene)
    groom.make_fitter = lambda current: fitter
    began = time.monotonic()
    with (QA/f'worker-{args.shard}.jsonl').open('a', encoding='utf-8') as log:
        for i, root in enumerate(selected):
            row = by_root[root]
            if args.resume and (OUT/(root+'.hair')).is_file():
                continue
            record = pack(row, scene, matrix, expected)
            record['duration'] = round(time.monotonic()-began, 2)
            print(json.dumps(record), file=log, flush=True)
            if i % 10 == 0:
                print(i+1, len(selected), root, record['duration'], flush=True)
    print('Complete', args.shard, len(selected), flush=True)


if __name__ == '__main__':
    main()
