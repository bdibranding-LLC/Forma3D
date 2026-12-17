"""Capture actual per-piece ear parting for the wrist animation fixture.

Use the original guide radii in the wrist checks even on the few roots
tapered by the live ear modifier. This is deliberately conservative.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import sys

import numpy as np

from wrist_hair_bounds import rows, ROOT
sys.path.insert(0, str(ROOT/'worker'))
from ear_comb import Comb
from scan_hair_earrings import configs


def initialize(args):
    global boxes, folder, out
    with np.load(args.motion) as archive:
        labels, tiles = configs(archive, args.fixture)
    boxes = {sign: [tile for key in args.earrings
                    for tile in tiles[labels.index(key+'-'+suffix)]]
             for sign, suffix in [(1, 'L'), (-1, 'R')]}
    folder, out = args.folder, args.out


def process(style):
    root = style['root']
    with np.load(folder/(root+'.npz')) as f:
        p, r, c, o, b = (f[k] for k in ('xyz','radius','chest','offsets','bounds'))
    dx = np.zeros(len(p), 'f4')
    for a, end in zip(b, b[1:]):
        offsets = o[(o >= a) & (o <= end)] - a
        comb = Comb(p[a:end], r[a:end], c[a:end], offsets)
        for sign, tiles in boxes.items():
            shift = comb.fit(tiles, sign)
            if shift is not None:
                dx[a:end] += shift
    assert np.isfinite(dx).all() and not dx[o[:-1]].any()
    ids = np.flatnonzero(dx).astype('i4')
    np.savez(out/(root+'.npz'), ids=ids, dx=dx[ids])
    return dict(root=root, moved=len(ids), offsets=[
        [float(dx[a:end].min()), float(dx[a:end].max())] for a, end in zip(b, b[1:])])


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    for name in ('motion','fixture','folder','out'):
        cli.add_argument(name, type=Path)
    cli.add_argument('--earrings', nargs='+', default=['lobe-cross-xl','helix-pave'])
    cli.add_argument('--workers', type=int, default=5)
    args = cli.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(args.workers, initializer=initialize, initargs=(args,)) as pool:
        data = list(pool.map(process, rows()))
    (args.out/'parting.json').write_text(json.dumps(dict(
        earrings=args.earrings, styles=data), allow_nan=False), encoding='utf-8')
    print(len(data), sum(s['moved'] for s in data), flush=True)
