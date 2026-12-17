"""Derive descriptive silhouette tags from the fitted Forma preview centerlines.

Run with Python 3 and NumPy (Blender's bundled Python works). Coordinates
are in the portrait preview's Y-up head frame. These are appearance filters
for the sampled hair, not a fit or collision certification. A 0.5% trim at
either extent suppresses isolated, very long flyaways. All thresholds are
in millimetres. The reference head has a crown at Y=1753, shoulders near
Y=1480 and the facial midline at X=-5.
"""
from collections import Counter
import json
from pathlib import Path
import struct

import numpy as np

HAIR = Path(__file__).resolve().parents[1] / 'public/hair'


def measure(path):
    raw = path.read_bytes()
    magic, guides, points, *bounds = struct.unpack_from('<4sII6f', raw)
    if magic != b'FHR1' or len(raw) != 36 + 4*guides + 7*points:
        raise ValueError(f'Invalid hairstyle preview: {path}')
    counts = np.frombuffer(raw, 'u1', count=4*guides, offset=36)[::4]
    if counts.min() < 2 or counts.sum() != points:
        raise ValueError(f'Invalid strand layout: {path}')
    packed = np.frombuffer(raw, '<u2', count=3*points, offset=36+4*guides).reshape(points, 3)
    lower, scale = np.asarray(bounds, 'f4').reshape(2, 3) * 1000
    xyz = lower + scale * packed
    low, high = np.quantile(xyz, [.005, .995], axis=0)
    width, height, depth = high - low
    crown = high[1] - 1753
    x, y, z = xyz.T
    # Asymmetry is the difference in lateral reach or left/right drop.
    # Compare only the sides, so a centered ponytail cannot dominate the test.
    left = y[x < -35]
    right = y[x > 25]
    offset = abs(high[0] + low[0] + 10)
    delta = abs(np.quantile(left, .01) - np.quantile(right, .01)) if min(len(left),len(right)) > 40 else 0
    frontal = (z > 84) & (y < 1683) & (np.abs(x + 5) < 57)
    tags = ['Close fit' if width <= 172 and crown < 26 and low[1] > 1530
            else 'Wide silhouette' if width >= 222 else 'Medium width']
    if crown >= 29:
        tags.append('High crown')
    if low[1] <= 1480:
        tags.append('Shoulder length')
    if -low[2] >= 148:
        tags.append('Back volume')
    if frontal.mean() >= .012:
        tags.append('Forward fringe')
    if offset >= 16 or delta >= 42:
        tags.append('Asymmetric')
    # The knot array is packed consecutively. Exclude jumps between curves.
    starts = np.r_[0, counts.cumsum(dtype='i8')[:-1]]
    arc = np.linalg.norm(np.diff(xyz, axis=0, prepend=xyz[:1]), axis=1)
    arc[starts] = 0
    lengths = np.add.reduceat(arc, starts)
    return dict(tags=tags, widthMm=round(width), heightMm=round(height), depthMm=round(depth),
                crownMm=round(crown), lowPointMm=round(low[1]), medianStrandMm=round(np.median(lengths)),
                lateralDifferenceMm=round(offset), dropDifferenceMm=round(delta))


def main():
    catalog = json.loads((HAIR/'catalog.json').read_text(encoding='utf-8-sig'))
    roots = [s['root'] for s in catalog['styles']]
    if len(roots) != len(set(roots)):
        raise ValueError('The catalog contains duplicate IDs.')
    result = {root: measure(HAIR/'models'/f'{root}.hair') for root in roots}
    (HAIR/'measurements.json').write_text(json.dumps(result, separators=(',', ':'))+'\n', encoding='utf-8')
    print(len(result), 'styles', dict(Counter(tag for row in result.values() for tag in row['tags'])))


if __name__ == '__main__':
    main()
