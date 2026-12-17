"""Replay full-catalogue wrist certificates against actual moving meshes.

Run wrist_hair.py for each tested arm motion first. For every frame, all mesh
triangles must fit in the certified pivot sphere. Check every segment retained
inside each sphere against the actual triangles, plus a separate conservative
lower bound for clearance (not the exact minimum visible gap).
"""
from argparse import ArgumentParser
from collections import Counter
import csv
import json
from pathlib import Path

import numpy as np

from strand_contact import StrandTree
from wrist_hair import digest, read_tape, rows, PAD
from wrist_hair_segments import nearest


def record(path, entries):
    with path.open('w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=entries[0].keys())
        writer.writeheader()
        writer.writerows(entries)


def run(args):
    actions, frames, sides, _, base = read_tape(args.motion, args.bases)
    _, _, labels, _, world = read_tape(args.motion, args.meshes)
    assert sides == ['L', 'R']
    with np.load(args.near) as f:
        archive = dict(f)
    cert = json.loads(str(archive.pop('summary')))
    assert cert['motion'] == digest(args.motion) and cert['bases'] == digest(args.bases)
    assert cert['pad'] == PAD
    styles, sphere = cert['styles'], cert['radius']
    assert [s['root'] for s in styles] == [s['root'] for s in rows()]
    assert {l for l in labels if l.startswith('left')} == {
        'left'+l[5:] for l in labels if l.startswith('right')}
    assert labels and all(l.startswith(('left','right')) for l in labels)
    # A convex ball containing all vertices encloses each triangle. Inflate
    # by the largest singular value of the true per-frame linear transform.
    with np.load(args.motion) as motion:
        skull = motion['skull'][:, :3, :3].astype('f8')
        min_scale = min(1., float(np.linalg.svd(skull, compute_uv=False).min()))
    checks = []
    geometry = []
    gaps = []
    with np.load(args.meshes) as f:
        for i, label in enumerate(labels):
            side = int(label.startswith('right'))
            p, t = f[f'xyz{i}'], f[f'tri{i}']
            assert len(p) and len(t) and np.isfinite(p).all()
            assert t.min() >= 0 and t.max() < len(p)
            m = world[:, i]
            scale = np.linalg.svd(m[:, :3, :3], compute_uv=False)[:, 0]
            radius = np.linalg.norm(p.astype('f8'), axis=1).max()*scale + PAD
            offset = np.linalg.norm(m[:, :3, 3]-base[:, side, :3, 3], axis=1)
            reach = float(np.max(radius+offset))
            if reach >= sphere:
                raise ValueError(f'{label} exceeds tested envelope. Regenerate with --sphere > {reach}.')
            checks.append(dict(label=label, vertices=len(p), triangles=len(t),
                               reachMm=reach*1000, cases=0, contacts=0,
                               tests=len(styles)*len(frames), lowerBoundMm=(sphere-reach)*1000))
            geometry.append((side, p, t, radius))
            gaps.append(sphere-reach)
    keys = [k for k in archive if not k.endswith('_ids')]
    assert len(archive) == 2*len(keys)
    evidence, collisions = [], []
    changed = 0
    for key in keys:
        root, part, side, f = key.split('_')
        side, f = int(side), int(f)
        endpoints, indices = archive[key], archive[key+'_ids']
        assert endpoints.shape == (len(indices), 2, 5) and len(indices)
        versions = [('bare', endpoints)]
        if np.any(endpoints[:, :, 4]):
            changed += 1
            shifted = endpoints.copy()
            shifted[:, :, 0] += shifted[:, :, 4]
            versions.append(('parted', shifted))
        for version, p in versions:
            # Repeated positions can share a query when the ear comb affects
            # only distant scalp sections. Retain the larger untapered radius.
            tree = StrandTree(p[:, :, :3].reshape(-1, 3),
                              np.arange(0, 2*len(p)+1, 2), p[:, :, 3].ravel()+PAD)
            pivot_gap = nearest(p, base[f, side, :3, 3], PAD)
            row = dict(root=root, piece=int(part), side=sides[side], action=str(actions[f]),
                       frame=int(frames[f]), hair=version if len(versions)>1 else 'both',
                       segments=len(p), pivotMm=float(pivot_gap.min())*1000,
                       nearestStart=int(indices[pivot_gap.argmin()]), contacts=0)
            for i, (hand, xyz, tri, radius) in enumerate(geometry):
                if side != hand:
                    continue
                m = world[f, i]
                gaps[i] = min(gaps[i], float(nearest(p, m[:3, 3], PAD).min()-radius[f]))
                ids = tree.hits(xyz, tri, matrix=m)
                checks[i]['cases'] += 1
                if len(ids):
                    checks[i]['contacts'] += len(ids)
                    row['contacts'] += len(ids)
                    collisions.append(dict(label=labels[i], start=indices[ids//2].tolist(), **row))
            evidence.append(row)
    for i, item in enumerate(checks):
        item['lowerBoundMm'] = 1000*min_scale*max(0., gaps[i])
    total = len(styles)*len(labels)*len(frames)
    result = dict(
        inputs={k: digest(getattr(args,k)) for k in ['motion','bases','near','meshes']},
        styles=len(styles), actions=len(set(actions)), frames=len(frames), meshes=checks,
        parting=dict(bothEars=cert['earrings'], stylesMoved=sum(bool(s['moved']) for s in styles),
                     knotsMoved=sum(s['moved'] for s in styles),
                     retainedCasesWithChangedKnots=changed),
        strands=sum(s['strands'] for s in styles), knots=sum(s['knots'] for s in styles),
        testsPerHairCondition=total, testsWithAndWithoutEarrings=2*total,
        conservativeLowerBoundMm=min(c['lowerBoundMm'] for c in checks),
        sphereMm=sphere*1000, evaluationPadMm=PAD*1000,
        retainedPieceFrameCases=len(keys), segmentFrameCases=sum(len(archive[k]) for k in keys),
        triangleMeshQueries=sum(c['cases'] for c in checks), collisions=collisions,
        closestPivot=min(evidence,key=lambda r:r['pivotMm']) if evidence else None,
        limits='Whole frames on this Brandon fit, standard settings and the recorded earring stack. '
               'The lower bound uses enclosing spheres and is not a measured contact distance.')
    args.out.mkdir(exist_ok=True, parents=True)
    (args.out/'result.json').write_text(json.dumps(result, indent=2, allow_nan=False),encoding='utf-8')
    if evidence:
        record(args.out/'near.csv', evidence)
    record(args.out/'styles.csv', [dict(**s, testsPerCondition=len(labels)*len(frames)) for s in styles])
    record(args.out/'actions.csv', [dict(action=a, frames=n, testsPerCondition=n*len(labels)*len(styles))
                                   for a,n in Counter(actions).items()])
    print(args.out.name, 'tests per condition', total, 'queries', result['triangleMeshQueries'],
          'contacts', len(collisions), 'lower bound mm', result['conservativeLowerBoundMm'])
    if collisions:
        raise SystemExit(1)


if __name__ == '__main__':
    cli = ArgumentParser()
    for name in ('motion','bases','near','meshes','out'):
        cli.add_argument(name,type=Path)
    run(cli.parse_args())
