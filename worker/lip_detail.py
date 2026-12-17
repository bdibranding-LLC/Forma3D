"""Small rest-pose correction shared by the editable preview and Blender file.

Coordinates are millimetres in the centred face frame. Move the two lips
together, retaining contact, expression deltas and the central chin profile.
"""
import numpy as np
from head_surface import _ramp
from clean_face import _ROT, _OFFSET


def photo_offset(frame):
    """Local displacement in the centred jaw frame (mm), after relaxation.

    The paired pupil alignment gave a 22 px vertical offset at the centre
    at about 7.7 px/mm, and about 30 px of extra width on either side.
    The corner offset was smaller. Use the same field for the lining,
    adjacent beard scan, and each facial hair strand.
    """
    x, y, z = frame.T
    side = np.abs(x)
    h = z - (1583.18 - 1.85*_ramp(side, 10., 22.))
    weight = (_ramp(side, 32., 20.5)*_ramp(-y, 92., 102.)*
              _ramp(z, 1569., 1576.)*_ramp(z, 1599.5, 1590.)*
              _ramp(h, -12., -5.))
    dx = .183*x*weight
    lift = 2.92 - 1.62*_ramp(side, 10.4, 21.5)
    # The lips stay together at the seam. Give a little extra roll to
    # the upper lip with a shallow dip between the two peaks of the bow.
    bow = np.exp(-((side-5.4)/3.5)**2)
    upper = _ramp(h, -.1, 3.3)*_ramp(h, 9.8, 5.)*_ramp(side, 22., 10.)
    rise = (lift + .42*upper)*weight
    fullness = (.78+.24*bow)*upper*weight
    # A wider corner follows the arc back towards the cheek.
    inset = .009*((x+dx)**2 - x*x)
    return np.column_stack((dx, inset-fullness, rise))


def match_lining(mesh):
    from clean_face import _move
    from head_surface import _read
    points = _read(mesh.vertices, 'co')
    mesh.calc_loop_triangles()
    tri = _read(mesh.loop_triangles, 'vertices', 3, 'i4')
    slots = _read(mesh.loop_triangles, 'material_index', 1, 'i4').ravel()
    rim = np.setdiff1d(tri[slots==0], tri[slots!=0])
    frame = points[rim].astype('f8')*1000. @ _ROT + _OFFSET
    delta = np.zeros_like(points)
    delta[rim] = photo_offset(frame) @ _ROT.T * .001
    _move(mesh,points,delta)


def relaxed_profile(points, delta, mask, pigment, bare, matched=False):
    x, y, z = (points.astype('f8') * 1000. @ _ROT + _OFFSET).T
    side = np.abs(x)
    # Trace the lip contact in the original mesh, rather than imposing a
    # horizontal cut. Ease the last few millimetres at each corner upwards.
    mid = np.interp(side, [0, 4, 8, 12, 16, 20, 23, 27, 35],
                    [1583.28, 1583.1, 1583., 1582.68, 1581.56, 1579.84, 1578.52, 1578., 1578.])
    h = z - mid
    region = (_ramp(side, 30., 23.) * _ramp(-y, 95., 103.) *
              _ramp(z, 1569., 1575.) * _ramp(z, 1598., 1592.))
    roll = _ramp(side, 24., 15.)
    center = np.exp(-(x/3.35)**2)
    bow = np.exp(-((side-5.)/3.25)**2)
    corner = _ramp(side, 9., 23.)
    bend = 2.88*corner - .31*center + .21*bow
    falloff = _ramp(h, -10., -3.) * _ramp(h, 11., 2.)
    lift = region * falloff * bend
    # Preserve the natural roll in the centre. Ease out the flattened outer
    # section and diffuse the small scanned ridge beneath the lower lip.
    lower = np.exp(-((h+4.1)/2.95)**2) * _ramp(h, 0., -2.5)
    if bare:
        push = lower*(.12+.48*_ramp(side, 8., 16.))*_ramp(side, 23., 18.)
        push += (.08+.27*bow)*roll*np.exp(-((h-3.5)/2.4)**2)
    else:
        # Keep the original moustache relief where the facial hair is rooted.
        # Only reduce the secondary ridge beneath the exposed lower lip.
        delta *= (_ramp(h, -1., -6.) * region * .46)[:, None]
        push = .10*lower*roll
    shift = np.column_stack((np.zeros_like(x), -push*region, lift))
    delta += (shift @ _ROT.T)*.001
    if matched:
        frame = (points.astype('f8')+delta)*1000. @ _ROT + _OFFSET
        delta += photo_offset(frame) @ _ROT.T * .001

    top = (4.35+1.26*bow-.42*center)*_ramp(side, 24., 7.)
    if matched:
        top = (5.64+1.02*bow-.48*center)*_ramp(side, 23.8, 8.8)
    bottom = (6.35+.15*center)*_ramp(side, 23., 5.)
    upper = _ramp(h, top+1.3, top-.55)
    lower = _ramp(h, -bottom-1.65, -bottom+.9)
    outline = upper*lower*_ramp(side, 23., 17.5)
    seam = np.exp(-((h+.08)/.60)**2)*_ramp(side, 23., 18.)
    # The crease already catches a shadow. Avoid a second dark stripe.
    low = _ramp(h, .3, -2.7)
    lip = np.column_stack((.568+.071*low, .295+.044*low, .304+.033*low))
    lip += (.016*bow*upper + .022*center*low - .012*corner)[:, None]
    lip *= (1.-.16*seam[:, None])
    # Blend through the vermilion border and keep the natural fine detail
    # on the hairless part of the lower roll.
    flush = _ramp(side, 29., 14.) * _ramp(h, 11., 4.)
    skin = np.column_stack((.658-.013*flush, .466-.041*flush, .411-.029*flush))
    rgb = skin+(lip-skin)*outline[:, None]
    linear = ((rgb+.055)/1.055)**2.4
    tint = region * _ramp(h, -12., -8.) * _ramp(h, 10. if matched else 9., 7. if matched else 6.)
    pigment += (linear-pigment)*tint[:, None]
    native = .15*outline*_ramp(h, -.7, -2.4)*_ramp(h, -6.7, -4.7)
    if bare:
        mask *= 1.-native
        normals = np.maximum(mask, region*falloff)
    else:
        mask = tint * _ramp(h, 1.1, -.65) * _ramp(side, 22., 17.) * (1.-native)
        normals = np.maximum(mask, region*falloff*corner*.82)
    return delta, mask, pigment, normals


def lip_seams(points,triangles):
    """Pair the almost coincident midpoints of isolated T-junctions.

    Each pinhole has two short paths between the same endpoints. The scan
    split the midpoint into two vertices only microns apart. Unfolding them
    independently exposes a crack. Do not bridge the real mouth opening.
    """
    frame = points.astype('f8') * 1000. @ _ROT + _OFFSET
    x, y, z = frame.T
    near = (abs(x)<31.) & (y<-96.) & (z>1569.) & (z<1601.)
    tri = triangles[near[triangles].any(axis=1)]
    edges = np.vstack([tri[:,[0,1]], tri[:,[1,2]], tri[:,[2,0]]])
    edges, counts = np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
    adj = {}
    for a,b in edges[counts==1]:
        adj.setdefault(a,set()).add(b)
        adj.setdefault(b,set()).add(a)
    pairs = []
    done = set()
    for v in adj:
        if v in done:
            continue
        island, pending = set(), [v]
        while pending:
            j = pending.pop()
            if j not in island:
                island.add(j)
                pending.extend(adj[j])
        done.update(island)
        if len(island) not in (4,7) or not all(near[j] for j in island):
            continue
        for a in sorted(island):
            for b in sorted(island):
                if a>=b or len(adj[a])!=2 or adj[a]!=adj[b]:
                    continue
                if np.linalg.norm(frame[a]-frame[b])<.045:
                    pairs.append((a,b))
    return np.asarray(pairs,dtype='i4').reshape(-1,2)


def align_seams(points, delta, pairs):
    # Match only the named duplicates in the rest pose. Both copies keep
    # their UVs, animation offsets, vertex groups and material assignment.
    a, b = pairs.T
    target = (points[a].astype('f8')+delta[a]+points[b]+delta[b])*.5
    delta[a] = target-points[a]
    delta[b] = target-points[b]
