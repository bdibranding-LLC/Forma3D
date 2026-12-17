"""Check total and per-piece FHR2 geometry against the original fitted strand cache.

Use Blender's bundled Python (NumPy). Optional --source identifies another
Forma installation holding the geometry cache. Optional --tree chooses dist.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
from pathlib import Path
import struct
import numpy as np

APP = Path(__file__).resolve().parents[1]


def check(row, folder, cache, expected):
    root = row['root']
    blob = (folder/(root+'.hair')).read_bytes()
    magic, curves, knots, *bounds = struct.unpack_from('<4sII6f', blob)
    assert magic == b'FHR2' and row['strands'] == curves and curves > 0
    assert len(blob) == 36 + 4*curves + 7*knots
    assert all(math.isfinite(x) for x in bounds)
    assert min(bounds[3:]) > 0 and max(bounds[3:]) < 0.00002
    meta = np.frombuffer(blob, 'u1', offset=36, count=4*curves).reshape(-1,4)
    assert meta[:,0].sum() == knots and meta[:,1:].min() > 0
    positions = np.frombuffer(blob, '<u2', offset=36+4*curves, count=3*knots).reshape(-1,3)
    assert positions.min() == 0 and positions.max() == 65535
    radii = np.frombuffer(blob, 'u1', offset=36+4*curves+6*knots)
    ci, ki = 0, 0
    for p in row['pieces']:
        key = row['frame']+'-'+p
        entry = expected[key]
        n, k = entry['strands'], entry['knots']
        assert np.all(meta[ci:ci+n,0] == k)
        with np.load(cache/'pieces'/(key+'.npz'), allow_pickle=False) as archive:
            profile = archive['radius']
        assert profile.shape == (k,) and k >= 2
        gain = min(.000061 / np.percentile(profile[profile>0],80), 1.4)
        a = np.clip((np.linspace(0.,1.,k,dtype='f4')-.78)/.22,0.,1.)
        taper = 1.-.75*a*a*(3.-2.*a)
        microns = np.rint(np.minimum(.000095, profile*np.float32(gain)*taper)*1e6)
        assert np.abs(radii[ki:ki+n*k].reshape(-1,k)-microns).max() <= 1
        ci += n
        ki += n*k
    assert ci == curves and ki == knots and 0 < int(radii.max()) <= 95
    return dict(id=root, curves=curves, knots=knots, bytes=len(blob),
                sha256=hashlib.sha256(blob).hexdigest(), zeros=int((radii==0).sum()),
                maxRadius=int(radii.max()), maxHalfStepMicron=round(max(bounds[3:])*500000,4))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=APP)
    parser.add_argument('--tree', choices=['public','dist'], default='public')
    parser.add_argument('--receipts', type=Path)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    home = APP/args.tree/'hair'
    folder = home/'dense'
    cache = args.source/'studio/hair'
    expected = json.loads((cache/'piece-hashes.json').read_bytes())
    styles = json.loads((home/'catalog.json').read_bytes())['styles']
    catalog_roots = {r['root'] for r in styles}
    assert catalog_roots == {f.stem for f in folder.glob('*.hair') if len(f.stem) == 16}
    assert not any(f.stem in catalog_roots for f in folder.glob('*.part'))
    with ThreadPoolExecutor(max_workers=4) as pool:
        rows = list(pool.map(lambda row:check(row,folder,cache,expected),styles))
    if args.receipts:
        logs = {}
        for file in args.receipts.glob('worker-*.jsonl'):
            for line in file.read_text(encoding='utf8').splitlines():
                row = json.loads(line)
                logs[row['id']] = row
        for row in rows:
            assert logs[row['id']]['sha256'] == row['sha256']
    summary = dict(styles=len(rows),curves=sum(r['curves'] for r in rows),
                   knots=sum(r['knots'] for r in rows),bytes=sum(r['bytes'] for r in rows),
                   maxHalfStepMicron=max(r['maxHalfStepMicron'] for r in rows),
                   zeroRadiusKnots=sum(r['zeros'] for r in rows),
                   maxRadiusMicron=max(r['maxRadius'] for r in rows))
    print(json.dumps(summary, indent=2))
    if args.report:
        args.report.write_text(json.dumps(dict(summary=summary,files=rows),indent=2)+'\n',encoding='utf8')


if __name__ == '__main__':
    main()
