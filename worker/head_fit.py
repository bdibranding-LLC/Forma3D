"""Local shaping for the Brandon studio rig, in the neutral centred pose."""
import numpy as np
from head_surface import _ramp


def scalp_offset(x, height):
    """Lateral metres. Keep this in sync with the strand and scalp shaders."""
    return .042*np.clip(x, -.080, .080)*_ramp(height, 1.654, 1.710)


def jaw_delta_mm(p):
    """Shared facial and beard field in jaw millimetres (x, -depth, height)."""
    x, y, z = np.moveaxis(p, -1, 0)
    side, d = np.abs(x), -y
    # The lower corners sit farther back than the central chin. Taper out
    # across the neck, below the ears, and just before the upper cheeks.
    corner = _ramp(side, 23., 58.)
    front = _ramp(d, 54.-40.*corner, 81.-46.*corner)
    lower = _ramp(z, 1569.+34.*corner, 1543.+27.*corner)
    active = front*lower*_ramp(z, 1490., 1514.)
    # Keep the lip opening fixed. A softened step lifts the centre more
    # than the two chin corners, flattening the lower arc without a point.
    shelf = _ramp(side, 1., 18.)
    lift = 5.1-1.15*shelf+1.1*_ramp(side, 20., 34.)-1.65*_ramp(side, 39., 55.)
    rise = lift*active
    taper = _ramp(side, 26., 55.)*_ramp(z, 1625., 1574.)
    taper *= _ramp(side, 71., 65.)
    lateral = .76*np.exp(-((side-18.)/9.)**2)*_ramp(side, 0., 12.)*active
    lateral -= 3.15*taper*front*_ramp(z, 1526., 1565.)
    # Deepen the turn under the jaw instead of adding projection to the
    # front of the chin. The neck itself and the back of the skull stay fixed.
    turn = 1.8*front*_ramp(d, 101.-39.*corner, 74.-39.*corner)
    back = turn*_ramp(z, 1548.+31.*corner, 1530.+28.*corner)*_ramp(z,1502.,1528.)
    return np.stack((np.sign(x)*lateral, back, rise),axis=-1)


def shape_head(points, triangles):
    delta = jaw_delta_mm(points)
    delta[:, 0] += 1000.*scalp_offset(points[:, 0]*.001, points[:, 2]*.001)
    # The scan has very slender triangles along the jaw. Interpolate
    # displacement at their middle vertex to maintain winding and prevent
    # pinched shading when a nonlinear fit crosses a long edge.
    changing = np.any(delta != 0., axis=1)
    tri = triangles[changing[triangles].any(axis=1)]
    a, b, c = points[tri].transpose(1,0,2)
    edges = np.stack([np.sum(e*e,axis=1) for e in (c-b,a-c,b-a)],axis=1)
    thin = np.linalg.norm(np.cross(b-a,c-a),axis=1) < .018*edges.max(axis=1)
    rows = tri[thin]
    opposite = edges[thin].argmax(axis=1)
    mid, first, last = (rows[np.arange(len(rows)), (opposite+k)%3] for k in range(3))
    edge = points[last]-points[first]
    t = np.sum((points[mid]-points[first])*edge,axis=1,keepdims=True)
    t /= np.maximum(np.sum(edge*edge,axis=1,keepdims=True), 1e-12)
    for _ in range(4):
        delta[mid] = delta[first]+t*(delta[last]-delta[first])
    return delta
