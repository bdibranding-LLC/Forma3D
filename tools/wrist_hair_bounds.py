"""Conservative full-density strand bounds in Brandon's skull rest space.

Use after wrist_hair_cache.py. Stores a compact certificate per piece, so a
different set of wrist meshes can be checked without refitting the grooms.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT/'public/hair/catalog.json'


def rows():
    styles = json.loads(CATALOG.read_text(encoding='utf-8-sig'))['styles']
    styles += [dict(root=f'legacy{i}', id=i) for i in (3, 4)]
    assert len(styles) == len({s['root'] for s in styles}) == 634
    return styles


def bounds(p):
    return [[float(f(p[:, k])) for k in range(3)] for f in (np.min, np.max)]


def describe(data, indices, i):
    p = data['xyz'][indices]
    radius = data['radius'][indices]
    chest = data['chest'][indices]
    piece = dict(name=str(data['pieces'][i]), xyz=bounds(p),
                 radius=float(radius.max()),
                 chest=[float(chest.min()), float(chest.max())] if chest.size else [0., 0.])
    if 'NapeRest'+str(i) in data:
        a, b = data['bounds'][i:i+2]
        # Bound every permissible fold, including both endpoints of the
        # clamped map-range. Use both extrema, irrespective of tilt.
        shifts = data['NapeRest'+str(i)]
        tucks = shifts.astype('f8') + data['NapeBend'+str(i)]
        assert len(shifts) == b-a == len(tucks)
        piece.update(offset=bounds(np.vstack((shifts, tucks))))
    return piece


def read(style, folder):
    path = folder/(style['root']+'.npz')
    with np.load(path) as f:
        data = dict(f)
    offsets, bounds_ = data['offsets'], data['bounds']
    n, count = len(data['xyz']), len(offsets)-1
    assert n == offsets[-1] == bounds_[-1] == len(data['radius'])
    assert bounds_[0] == offsets[0] == 0 and np.diff(offsets).min() >= 2
    assert len(data['chest']) in (0, n) and data['radius'].min() >= 0
    assert np.isin(bounds_, offsets).all() and len(bounds_) == len(data['pieces'])+1
    assert style.get('strands', count) == count
    if 'pieces' in style:
        assert sorted(style['pieces']) == sorted(data['pieces'])
    h = sha256()
    for key, values in sorted(data.items()):
        h.update(key.encode('utf8'))
        h.update(values.tobytes())
    return dict(root=style['root'], id=style['id'], knots=n, strands=count,
                sha256=h.hexdigest(), bytes=path.stat().st_size,
                pieces=[describe(data, slice(a, b), i)
                        for i, (a, b) in enumerate(zip(bounds_, bounds_[1:]))])


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('folder', type=Path)
    cli.add_argument('out', type=Path)
    cli.add_argument('--workers', type=int, default=4)
    args = cli.parse_args()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        records = list(pool.map(lambda s: read(s, args.folder), rows()))
    args.out.write_text(json.dumps(records, allow_nan=False), encoding='utf-8')
    print(len(records), sum(r['knots'] for r in records), sum(r['strands'] for r in records))
