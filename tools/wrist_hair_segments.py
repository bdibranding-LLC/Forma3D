"""Drape the retained segment endpoints and bound their tapered distance."""
import numpy as np


def bend(data, k, idx, drape):
    p = data['xyz'][idx].astype('f8')
    if len(data['chest']):
        c = data['chest'][idx, None].astype('f8')
        delta = c*(p @ drape[:, :3].T + drape[:, 3] - p)
    else:
        delta = 0.
    if 'NapeRest'+str(k) in data:
        lift = np.clip((drape[2] @ [0., .06, 1.54, 1.] - 1.54)/.06, 0., 1.)
        local = idx - data['bounds'][k]
        return (p + .11*delta + data['NapeRest'+str(k)][local]
                + lift*data['NapeBend'+str(k)][local].astype('f8'))
    return p+delta


def nearest(endpoints, center, pad):
    a = endpoints[:, 0, :3]
    d = endpoints[:, 1, :3] - a
    t = np.clip(np.einsum('ij,ij->i', center-a, d) /
                np.maximum(np.einsum('ij,ij->i', d, d), 1.e-30), 0., 1.)
    delta = a + t[:, None]*d - center
    # Taking the larger radius over the entire segment can only reduce the
    # bound. Keep the individual radii in the archive for exact taper checks.
    return np.linalg.norm(delta, axis=1) - endpoints[:, :, 3].max(axis=1) - pad
