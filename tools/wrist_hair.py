"""Certify all full-density fitted scalp styles against both moving wrists.

Run wrist_hair_cache.py, wrist_hair_bounds.py and wrist_hair_earrings.py
first. Run this once for each arm motion archive, then wrist_hair_report.py
for the corresponding actual wristwatch and bracelet meshes. The reduced
geometry archive is reusable for any wrist mesh inside the tested spheres.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

from wrist_hair_bounds import rows, ROOT
from wrist_hair_cells import clusters
from wrist_hair_segments import bend, nearest


# Tolerance for single-precision Blender evaluation, per direction in metres.
PAD = .00001


def digest(path):
    h = sha256()
    with path.open('rb') as stream:
        while chunk := stream.read(2**20):
            h.update(chunk)
    return h.hexdigest()


def read_tape(motion, accessories):
    with np.load(motion) as f:
        assert not np.any(f['sway']), 'TipFlex needed for follow-through actions'
        action, frame = f['action'], f['frame']
        inverse = np.linalg.inv(f['skull'].astype('f8'))
        drape = (inverse @ f['back'])[:, :3, :]
    with np.load(accessories) as f:
        np.testing.assert_array_equal(f['action'], action)
        np.testing.assert_array_equal(f['frame'], frame)
        weights = inverse[:, None] @ f['matrices']
        names = list(map(str, f['labels'])) if 'labels' in f else ['L', 'R']
    assert weights.shape == (len(action), len(names), 4, 4)
    assert len(names) == len(set(names)) and len(action) == 5613
    assert np.isfinite(weights).all() and np.isfinite(drape).all()
    assert len(np.unique(action)) == 46
    for a in np.unique(action):
        seq = frame[action == a]
        np.testing.assert_array_equal(seq, np.arange(len(seq)))
    expected = [(a['name'], i) for a in json.loads((ROOT/'public/moves.json').read_bytes())
                for i in range(a['frames'])]
    assert list(zip(action, frame)) == expected
    return action, frame, names, drape, weights


def scalp(piece, drape):
    """Enclose a complete piece including strand thickness for each frame.

    q = ((1-c)I + cR)p + ct + d.  For fixed p, q is affine in c, so at
    least one chest-influence endpoint is extremal. At each endpoint use
    interval matrix multiplication to bound all p. All intervening segments
    and their linearly varying radii lie inside these same convex bounds.
    """
    lo, hi = np.array(piece['xyz'])
    center, extents = .5*(hi+lo), .5*(hi-lo)
    radius = piece['radius'] + PAD
    min_shift, max_shift = piece.get('offset', [0., 0.])
    lo, hi = np.inf, -np.inf
    for weight in set(piece['chest']):
        if 'offset' in piece:
            # 89% attenuation in the two nape groups.
            weight *= .11
        if weight:
            rot = weight*drape[:, :, :3] + (1.-weight)*np.eye(3)
            pos = rot @ center + weight*drape[:, :, 3]
            half = np.abs(rot) @ extents
        else:
            pos, half = center, extents
        lo = np.minimum(lo, pos-half)
        hi = np.maximum(hi, pos+half)
    return lo + min_shift - radius, hi + max_shift + radius


def sphere_distance(lo, hi, origins):
    d = np.maximum(np.maximum(0., lo-origins), origins-hi)
    return np.sqrt(np.einsum('ij,ij->i', d, d))


def leaves(piece, drape, cells):
    """Enclose every segment in each cell over the specified frame subset.

    At any weight, an interpolation of the two endpoint bounds still
    encloses the interpolant. This evaluates both weight endpoints per cell.
    """
    lo, hi = cells[:, 0, :3].astype('f8'), cells[:, 1, :3].astype('f8')
    c0, c1 = cells[:, 0, 3:4], cells[:, 1, 3:4]
    assert c0.min() >= 0 and c1.max() <= 1
    if 'offset' in piece:
        c0, c1 = .11*c0.astype('f8'), .11*c1.astype('f8')
    min_shift, max_shift = piece.get('offset', [0., 0.])
    center, extents = .5*(hi+lo), .5*(hi-lo)
    radius = piece['radius'] + PAD
    rotation = drape[:, :, :3].transpose(0, 2, 1)
    pos = center @ rotation + drape[:, None, :, 3]
    half = extents @ np.abs(rotation)
    lower = pos-half-lo
    upper = pos+half-hi
    return (lo + np.minimum(lower*c0, lower*c1) + min_shift - radius,
            hi + np.maximum(upper*c0, upper*c1) + max_shift + radius)


def initialize(args):
    global cfg, drape, origins
    cfg = args
    _, _, names, drape, wrists = read_tape(args.motion, args.bases)
    assert names == ['L', 'R']
    origins = wrists[:, :, :3, 3]


def scan(pair):
    style, comb = pair
    root = style['root']
    assert root == comb['root'] and len(style['pieces']) == len(comb['offsets'])
    data, dx = None, None
    result = {}
    coarse = detailed = tested = 0
    for k, piece in enumerate(style['pieces']):
        # Both the untouched and earring-parted hair lie in this interval.
        low, high = comb['offsets'][k]
        low, high = np.array([min(0., low), 0, 0]), np.array([max(0., high), 0, 0])
        a, b = scalp(piece, drape)
        bounds = None
        for side in (0, 1):
            distances = sphere_distance(a+low, b+high, origins[:, side])
            frames = np.flatnonzero(distances <= cfg.sphere)
            if not len(frames):
                continue
            coarse += len(frames)
            if data is None:
                with np.load(cfg.folder/(root+'.npz')) as file:
                    data = dict(file)
                with np.load(cfg.ears/(root+'.npz')) as file:
                    dx = np.zeros(len(data['xyz']), 'f4')
                    dx[file['ids']] = file['dx']
                assert len(data['xyz']) == style['knots'] and len(data['offsets'])-1 == style['strands']
            if bounds is None:
                bounds, indices, starts = clusters(data, k)
                x, y = data['bounds'][k:k+2]
                assert dx[x:y].min() >= low[0] and dx[x:y].max() <= high[0]
                # Tighter per-cell offsets keep distant tips from inheriting
                # the adjustments made at the ear.
                delta = dx[indices]
                after = dx[indices+1]
                left = np.minimum(0., np.minimum.reduceat(np.minimum(delta, after), starts[:-1]))
                right = np.maximum(0., np.maximum.reduceat(np.maximum(delta, after), starts[:-1]))
            for j in range(0, len(frames), 48):
                group = frames[j:j+48]
                lo, hi = leaves(piece, drape[group], bounds)
                lo[:, :, 0] += left
                hi[:, :, 0] += right
                c = origins[group, side, None]
                delta = np.maximum(np.maximum(0., lo-c), c-hi)
                near = np.einsum('ijk,ijk->ij', delta, delta) <= cfg.sphere**2
                for i in np.flatnonzero(near.any(axis=1)):
                    detailed += 1
                    f = group[i]
                    ids = np.concatenate([indices[starts[t]:starts[t+1]]
                                          for t in np.flatnonzero(near[i])])
                    tested += len(ids)
                    knots = np.column_stack((ids, ids+1))
                    p = bend(data, k, knots, drape[f])
                    endpoints = np.concatenate((p, data['radius'][knots, None],
                                                dx[knots, None]), axis=2)
                    d = nearest(endpoints, c[i], PAD)
                    if np.any(dx[knots]):
                        parted = endpoints.copy()
                        parted[:, :, 0] += parted[:, :, 4]
                        d = np.minimum(d, nearest(parted, c[i], PAD))
                    keep = d <= cfg.sphere
                    if keep.any():
                        key = f'{root}_{k}_{side}_{f}'
                        result[key] = endpoints[keep]
                        result[key+'_ids'] = ids[keep]
    return dict(root=root, pieces=len(style['pieces']), knots=style['knots'],
                strands=style['strands'], moved=comb['moved'], coarse=coarse,
                detailed=detailed, tested=tested), result


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    for name in ('motion', 'bases', 'bounds', 'ears', 'folder', 'out'):
        cli.add_argument(name, type=Path)
    cli.add_argument('--sphere', type=float, default=.11)
    cli.add_argument('--workers', type=int, default=4)
    args = cli.parse_args()
    assert args.sphere > 0
    styles = json.loads(args.bounds.read_bytes())
    comb = json.loads((args.ears/'parting.json').read_bytes())
    assert [s['root'] for s in styles] == [s['root'] for s in rows()]
    assert len(comb['styles']) == len(styles)
    with ProcessPoolExecutor(args.workers, initializer=initialize, initargs=(args,)) as pool:
        results = list(pool.map(scan, zip(styles, comb['styles'])))
    coverage = [r for r, _ in results]
    reduced = {key: arr for _, archive in results for key, arr in archive.items()}
    summary = dict(radius=args.sphere, pad=PAD, styles=coverage, earrings=comb['earrings'],
                   motion=digest(args.motion), bases=digest(args.bases),
                   bounds=digest(args.bounds), comb=digest(args.ears/'parting.json'))
    np.savez(args.out, summary=json.dumps(summary), **reduced)
    print('Retained', len(reduced)//2, 'piece-frame-side cases,',
          sum(len(a) for k, a in reduced.items() if k.endswith('_ids')), 'segment-frame-side pairs')
