"""Sample the editable, centered v48 glTF skin in millimeters to fit the small eye grooms.
Run from the Forma folder with Python and numpy. No source assets are changed.
"""
from pathlib import Path
import json
import numpy as np

from strand_surface import surface, SCALE

rng = np.random.default_rng(90364)
rand = rng.uniform


skin = surface(Path("public/studio/photo-lips/brandon.glb").read_bytes(), "Head", 66, 1640)
t = np.linspace(0., 1., 8)


def profile(x, y):
    z = skin[np.rint((y-1640)*SCALE).astype(int), np.rint((x+66)*SCALE).astype(int)]
    assert z.min() > 50.
    return z


def encode(radius, x, y, z):
    # Radius in microns, reflectance %, then 8 XYZ knots in 0.01mm
    # relative to the eye plane. Order is the density ranking.
    xyz = np.stack([x, y-1650., z], 1)
    return [round(radius), round(rand(66, 139)), *np.rint(xyz.ravel()*100).astype(int).tolist()]


def brow(side):
    # Profiles follow the scan pigment, not an exactly mirrored stencil.
    centers = ([1661, 1661, 1661.5, 1662.2, 1663, 1663, 1662, 1660, 1657.8]
               if side < 0 else [1661.6, 1661.7, 1661.7, 1662.2, 1662.9, 1662.8, 1661.7, 1659.5, 1657.4])
    span = [11, 17, 23, 28, 33, 38, 43, 49, 55]
    q = rand()
    x = np.interp(q, [0, .10, .45, .75, .92, 1], [11, 16, 27, 37, 45, 51])
    breadth = np.interp(x, span, [2., 3.4, 3.6, 3.6, 3., 2.4, 1.95, 1.5, .6])
    row = np.clip(rng.normal(-.12, .578), -1.15, 1.06)
    angle = np.interp(x, [11, 16, 22, 30, 40, 51], [1.33, 1.1, .72, .43, .12, -.15])
    angle += -.50*row + rng.normal(0, .17)
    angle = np.clip(angle, -.63, 1.42)
    length = rand(2.8, 6.9) * (.75 + .25*np.sin(q*np.pi))
    dx = length*np.cos(angle)*t + .7*t*t
    y = np.interp(x+dx, span, centers)+row*breadth+length*np.sin(angle)*t
    y -= (1.2+.24*row)*t*t
    xx = side*(x+dx)
    depth = profile(xx, y)
    # Lift smoothly from below the surface, then lie back down.
    z = depth + np.interp(t, [0, .23, .59, 1], [-.14, .43, .96, .62])*rand(.6, 1.5)
    z[1:-1] = (z[:-2]+2*z[1:-1]+z[2:])*.25
    return encode(rand(48, 87), xx, y, z)


def lash(side, upper):
    u = rand(.017, .99)
    x = 21.9 + u*19.25
    k = round((66+side*x)*SCALE)
    heights = np.arange(330)/SCALE+1640
    r = 144-(x-30.91)**2-(heights-(1649.98 if side < 0 else 1650.15))**2
    visible = (r > 0) & (88.07+np.sqrt(np.maximum(0, r)) > skin[:330, k])
    limits = heights[visible]
    # Stagger the rows just above and below the eye opening.
    y = (limits.max()+rand(.24, .64)) if upper else (limits.min()-rand(.26, .59))
    z = profile(side*x, y)
    length = (.48+.52*np.sin(u*2.83))* (rand(5.0, 8.5) if upper else rand(2.8, 5.0))
    fan = .95*(u-.33)+rng.normal(0, .125)
    lift = (rand(.30, .76) if upper else -rand(.62, .98))
    curl = rand(.26, .48) if upper else -.19
    xx = side*(x+length*t*fan)
    yy = y + length*t*(lift+curl*(t-1))
    zz = z - .12 + length*t*(1.-.24*t-.31*fan)
    return encode(rand(48, 79) if upper else rand(35, 58), xx, yy, zz)


guides = {}
for key, count, fn in [('brows', 620, brow), ('upper', 196, lambda s: lash(s, True)),
                       ('lower', 98, lambda s: lash(s, False))]:
    guides[key] = [fn(s) for _ in range(count) for s in (-1, 1)]
Path('worker/eye_guides.json').write_text(json.dumps(guides, separators=(',', ':'))+'\n')
