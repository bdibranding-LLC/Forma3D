"""Procedural adult dentition in the eye-relative frame of cinematic_rig.

All dimensions are millimetres at 62 mm interocular spacing. X points right
in the frontal view, Y up and Z toward the viewer. No external data required.
"""
import numpy as np


def _v(x, y, z):
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def _unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


def _power(x, p):
    return np.sign(x) * abs(x)**p


def _loft(p, color, inward=False):
    """Join adjacent closed rings, capping the ends at their centroids."""
    rows, cols = p.shape[:2]
    rgba = np.broadcast_to(color, p.shape)
    pos = np.vstack((p.reshape(-1, 3), p[0].mean(0), p[-1].mean(0)))
    rgb = np.vstack((rgba.reshape(-1, 3), rgba[0].mean(0), rgba[-1].mean(0)))
    ids = np.arange(rows*cols).reshape(rows, cols)
    a = ids[:-1].ravel()
    b = np.roll(ids[:-1], -1, axis=1).ravel()
    tri = np.vstack((_v(a, b, b+cols), _v(a, b+cols, a+cols),
                     _v(ids[0], rows*cols, np.roll(ids[0], -1)),
                     _v(ids[-1], np.roll(ids[-1], -1), rows*cols+1)))
    x, y, z = pos[tri].transpose(1, 0, 2)
    if (np.sum(x * np.cross(y, z)) < 0) != inward:
        tri = tri[:, [0, 2, 1]]
    return pos, tri, rgb


def _part(name, pieces, roughness, center, scale, mouth):
    points, faces, colors = zip(*pieces)
    offsets = np.cumsum([0]+[len(p) for p in points[:-1]])
    tri = np.concatenate([f+i for f, i in zip(faces, offsets)]).astype('i4')
    p = np.concatenate(points)
    a, b, c = p[tri].transpose(1, 0, 2)
    area = np.cross(b-a, c-a)
    n = np.zeros_like(p)
    for k in range(3):
        np.add.at(n, tri[:, k], area)
    rgb = np.clip(np.concatenate(colors), 0., 1.)
    return dict(name=name, positions=((p+mouth)/scale+center).astype('f4'),
                normals=_unit(n).astype('f4'), triangles=tri, roughness=roughness,
                color=[1., 1., 1.], colors=np.column_stack((rgb, np.ones(len(p)))).astype('f4'))


def _arch(upper):
    # Arc length, rather than a fixed angular step, gives each crown its
    # mesiodistal width and lets the posterior teeth turn into the cheek.
    t = np.linspace(0., 1., 1025)
    u = 1.-t
    x = (61.5*t*u*u + 81*t*t*u + 29*t**3) * (1. if upper else .935)
    z = -4.65 - 76*t*t*u - 61*t**3 - (0 if upper else 1.84)
    s = np.r_[0., np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
    tangent = np.arctan2(np.gradient(z), np.gradient(x))

    def at(distance, height, inset):
        angle = np.sign(distance)*np.interp(abs(distance), s, tangent)
        side = np.sign(distance)*np.interp(abs(distance), s, x)
        front = np.interp(abs(distance), s, z)
        return _v(side + inset*np.sin(angle), height, front - inset*np.cos(angle))

    return at


def _row(upper):
    arch = _arch(upper)
    direction = 1. if upper else -1.
    # Central and lateral incisors, canine, two premolars and two molars.
    widths = np.array([8.53, 6.62, 7.64, 7.01, 6.83, 10.22, 9.72] if upper else
                      [5.59, 6.13, 6.93, 7.17, 7.45, 10.75, 10.22])
    heights = np.array([10.1, 8.96, 10.12, 8.25, 7.75, 7.25, 6.75] if upper else
                       [8.43, 8.66, 9.55, 8.18, 7.83, 7.3, 6.92])
    depths = [5.15, 5.21, 6.44, 7.62, 7.89, 8.68, 8.28]
    start = np.r_[0., widths.cumsum()[:-1]]
    phase = np.arange(32)[None, :]*(2*np.pi/32)
    t = np.array([0., .018, .052, .107, .19, .31, .45, .61, .74, .84, .927, 1.04, 1.14])[:, None]
    crowns = []
    gum_s, gum_y, gum_tone = [], [], []
    for sign in (-1., 1.):
        for i, (width, height, depth) in enumerate(zip(widths, heights, depths)):
            shift = np.sin(7.71*i+2.17*sign+direction)
            edge = (-1.52 if upper else -2.63) + direction*[0., .93, .11, .32, .4, .25, .11][i]
            edge += .126*shift + .042*sign
            # Flattened labial faces and rounded contact corners. The edge
            # of an incisor is narrow in depth, while molars have a table.
            exponent = [.44, .63, .72, .79, .78, .71, .72][i]
            side, outward = _power(np.sin(phase), exponent), _power(np.cos(phase), exponent)
            w = np.interp(t, [0., .018, .052, .107, .19, .31, .61, .84, 1.14],
                          [.67, .82, .915, .963, .988, .994, .953, .847, .759])
            if i == 1:
                w -= .109*np.exp(-13.*t)
            local = .5*width*w*side
            # Approach the midline nearly vertically and round off only
            # the very tip, retaining a narrow, continuous interdental seam.
            if i == 0:
                local -= .5*width*np.maximum(-side, 0.)**3*(1.-w)*(.93-.31*np.exp(-45.*t))
            along = sign*np.maximum(.013, start[i]+.5*width+local+.16*shift*(t-.39))
            breadth = np.interp(t, [0., .052, .19, .45, .84, 1.14],
                                [.13, .35, .59, .82, .98, .91] if i<3 else
                                [.76, .89, .96, 1., .969, .9])
            inset = depth*breadth*(1.-outward)*.5 + .47*(t-.34)**2
            inset += .15*side**2 + .14*shift*side + .072*shift
            # Subtle vertical enamel fluting, convex incisal shoulders and a
            # progressively more pronounced distal slope on the canines.
            inset += (.04*np.cos(side*8.+shift)*np.sin(np.pi*t)+.09*side**2)*np.maximum(0., outward)
            if i < 2:
                cusp = (.24+.45*i)*side**4+.134*side+.057*np.cos(8.9*side)
            elif i == 2:
                cusp = 1.65*(np.sqrt((side+.09)**2+.055)-.235)+.12*side
            else:
                cusp = .74-.68*np.sin((2 if i<5 else 3)*phase+.65)**2
            y = edge+direction*(t*height+cusp*np.exp(-t*6.)+.117*shift*side)
            # Natural ivory with a warmer cervical band, darker contacts,
            # slight incisal translucency and darker posterior occlusion.
            depth_tone = (1.-.033*i-.025*shift) * (.59+.41*np.clip(outward+.35, 0., 1.))
            shade = depth_tone*(1.-.23*side**6-.21*t-.12*np.exp(-t*18.))
            enamel = _v(.672-.049*t, .585-.079*t, .469-.103*t+.041*np.exp(-t*15.))
            crowns.append(_loft(arch(along, y, inset), enamel*shade[..., None]))

            f = np.linspace(-1., 1., 13, endpoint=False)
            gum_s.extend(sign*(start[i]+.5*width*(1.+f)))
            gum_y.extend(edge+direction*(height*(.954-.252*abs(f)**2.4)+.091*shift*f))
            gum_tone.extend(.85+.12*np.cos(np.pi*f)+.026*shift)
    # Make the gingival margin descend in small papillae between crowns.
    order = np.argsort(gum_s)
    s = np.asarray(gum_s)[order, None]
    keep = np.r_[True, np.diff(s[:, 0])>1e-6]
    s = s[keep]
    margin = np.asarray(gum_y)[order, None][keep]
    tone = np.asarray(gum_tone)[order, None][keep]
    angle = np.arange(16)[None, :]*(2*np.pi/16.)
    root = .5+.5*np.sin(angle)
    thickness = 6.65+.027*abs(s)
    gum_depth = .5*thickness*(1.-np.cos(angle)) + .095+(.65 if upper else 2.9)*root**2
    gum_depth -= (.61 if upper else .92)*np.exp(-((root-.32)/.24)**2)
    gum_height = margin+direction*(7.9*root)
    gum_color = _v(.37-.12*root, .088-.05*root, .076-.034*root)*tone[..., None]
    gum = _loft(arch(s, gum_height, gum_depth), gum_color)
    return crowns, gum


def _tongue():
    # Three-dimensional tongue dorsum, shallow median sulcus and rounded tip.
    t = np.linspace(0., 1., 40)[:, None]
    a = np.arange(44)[None, :]*(2*np.pi/44.)
    width = np.interp(t, [0., .065, .18, .41, .72, 1.], [1., 7.5, 12., 15., 16.7, 11.])
    depth = 4.7+1.6*np.sin(2.7*t)
    x = np.sin(a)*width
    z = -15.8 - 38.*t
    top = np.maximum(0., np.cos(a))
    y = -8.7 + np.cos(a)*depth*(.25+.75*np.sin(t*np.pi)**.57)
    y -= .8*top*np.exp(-(x/2.1)**2)*np.sin(t*3.3)
    grain = .025*np.sin(2.72*x+.6*z)*np.cos(3.8*z-1.22*x)
    y += grain*top
    color = _v(.358-.11*t, .079-.029*t, .082-.031*t)*((.68+.31*top+grain)*(1.-.53*t))[..., None]
    return _loft(_v(x, y, z), color)


def _lining():
    # A dark, recessed curved back and side walls. Open the entire front
    # by cutting away the anterior cap of this inward-facing surface.
    a = np.arange(64)[None, :]*(2*np.pi/64.)
    t = np.linspace(0., np.pi*.5, 24, endpoint=False)[:, None]
    x = 31.4*np.cos(t)*np.sin(a)
    y = -2.1+19.*np.cos(t)*np.cos(a)
    z = -13.2-47.*np.sin(t)-.008*x*x
    color = _v(.031, .0056, .0051)*(1.-.88*np.sin(t))[..., None]
    p, tri, rgb = _loft(_v(x, y, z), color, inward=True)
    # Drop the unused front center as well so every vertex has a normal.
    tri = tri[~np.any(tri==len(p)-2, axis=1)]
    tri[tri==len(p)-1] -= 1
    return np.delete(p, -2, axis=0), tri, np.delete(rgb, -2, axis=0)


def build(centre, scale, mouth=(0., -71.9, 19.8)):
    """Create six local-space mesh records, ready for the GLB packager."""
    center, origin = np.asarray(centre, dtype=float), np.asarray(mouth, dtype=float)
    if center.shape != (3,) or origin.shape != (3,) or not np.isfinite([center, origin]).all():
        raise ValueError('Expected three-component eye and lip centers.')
    if not np.isfinite(scale) or scale <= 0.:
        raise ValueError('Expected a positive eye scale.')
    parts = []
    for upper in (True, False):
        label = 'Upper' if upper else 'Lower'
        teeth, gum = _row(upper)
        parts.append(_part(label+' teeth', teeth, .34, center, scale, origin))
        parts.append(_part(label+' gums', [gum], .47, center, scale, origin))
    parts.append(_part('Tongue', [_tongue()], .42, center, scale, origin))
    parts.append(_part('Oral cavity', [_lining()], .68, center, scale, origin))
    return parts
