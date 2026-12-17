"""Spatially group full strand segments for the moving wrist check."""
import numpy as np


def clusters(data, i, width=.025):
    """Partition by starting voxel, enclosing BOTH endpoints in every leaf."""
    a, b = data['bounds'][i:i+2]
    valid = np.ones(b-a-1, bool)
    ends = data['offsets']
    valid[ends[(ends>a) & (ends<b)]-a-1] = False
    p = data['xyz'][a:b]
    c = data['chest'][a:b]
    assert len(valid) == len(p)-1
    grid = np.floor(p[:-1]/width).astype('i4')
    assert np.max(np.abs(grid)) < 512
    key = grid[:, 0]*1024**2 + grid[:, 1]*1024 + grid[:, 2]
    key[~valid] = np.iinfo(key.dtype).max
    ids = np.argsort(key, kind='stable')[:valid.sum()]
    starts = np.r_[0, np.flatnonzero(np.diff(key[ids]))+1]
    lo = np.zeros((len(starts), 4), 'f4')
    hi = np.zeros_like(lo)
    for k, values in enumerate([*p.T, c]):
        if len(values):
            v0, v1 = values[ids], values[ids+1]
            lo[:, k] = np.minimum.reduceat(np.minimum(v0, v1), starts)
            hi[:, k] = np.maximum.reduceat(np.maximum(v0, v1), starts)
    return np.stack((lo, hi), axis=1), ids+a, np.r_[starts, len(ids)]
