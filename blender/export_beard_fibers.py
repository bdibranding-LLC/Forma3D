"""Bake fine facial fibers against the existing, masked Brandon preview scan.
Run from the project root with Blender in background factory mode.
"""
from pathlib import Path
import json
import struct
import numpy as np
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1] / 'public' / 'studio'
POSE = json.loads((ROOT / 'poses.json').read_bytes())['a']
AXES = np.array([[1., 0., 0., 0.], [0., 0., -1., 0.], [0., 1., 0., 0.], [0., 0., 0., 1.]])
VIEW = np.array(POSE['hairMatrix']).reshape(4, 4).T


def scan(name):
    raw = (ROOT / 'brandon.glb').read_bytes()
    n = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20+n])
    mesh = next(node['mesh'] for node in doc['nodes'] if node['name'] == name)
    part = doc['meshes'][mesh]['primitives'][0]

    def read(index):
        spec = doc['accessors'][index]
        view = doc['bufferViews'][spec['bufferView']]
        assert 'byteStride' not in view
        offset = 28+n+view.get('byteOffset', 0)+spec.get('byteOffset', 0)
        dtype = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[spec['componentType']]
        components = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[spec['type']]
        return np.frombuffer(raw, dtype, count=spec['count']*components, offset=offset).reshape(-1, components)

    p = read(part['attributes']['POSITION'])
    rgb = read(part['attributes']['COLOR_0'])[:, :3] / 255.
    faces = read(part['indices']).reshape(-1, 3)
    # Unwrap the jaw in its own frame so the same root coordinates can be
    # used by the Blender expression rig and every editor pose.
    frame = AXES
    p = (p @ frame[:3, :3].T + frame[:3, 3])*1000.
    tree = BVHTree.FromPolygons(p.tolist(), faces.tolist(), all_triangles=True)
    return tree, rgb[faces].mean(axis=1)


def sample_surface(tree, colors):
    # Cast radially, from outside the jaw. Empty cells stay empty, e.g. lips.
    angle = np.radians(np.arange(-81., 81.01, .25))
    rays = [(float(np.sin(a)), -float(np.cos(a))) for a in angle]
    grid = np.zeros((321, len(rays), 4))
    for j, row in enumerate(grid):
        z = 1490. + .5*j
        for i, (x, y) in enumerate(rays):
            _, _, face, d = tree.ray_cast((x*155., y*155., z), (-x, -y, 0.), 104.)
            if face is not None:
                row[i, 0] = 155. - d
                row[i, 1:] = colors[face]
    return grid

def face_surface(name='Head'):
    # Use spherical sections to follow the underside of the chin too.
    tree, _ = scan(name)
    grid = np.zeros((281, 641, 3))
    angle = np.deg2rad(np.arange(-80., 80.01, .25))
    horizontal = np.stack((np.sin(angle), -np.cos(angle)), axis=1)
    for j, row in enumerate(grid):
        phi = np.radians(j*.375 - 70.)
        for i, (x, y) in enumerate(horizontal*np.cos(phi)):
            axis = np.array((x, y, np.sin(phi)))
            pt = tree.ray_cast((0., -14., 1602.)+axis*155., -axis, 128.)[0]
            if pt is not None:
                row[i] = pt
    return grid

def sample_face(grid, u, v):
    i, j = u.astype(int), v.astype(int)
    dx, dy = (u-i)[..., None], (v-j)[..., None]
    return ((grid[j, i]*(1.-dx) + grid[j, i+1]*dx)*(1.-dy)
            + (grid[j+1, i]*(1.-dx) + grid[j+1, i+1]*dx)*dy)


def crop(grid, style):
    """Seed on the face itself. Short cuts don't scale down the full scan."""
    rng = np.random.default_rng(628506)
    n = 79000
    a = rng.uniform(-72., 72., (n, 1))
    side = np.abs(a)
    phi = rng.uniform(-51., 30., (n, 1))
    u, v = a*4+320, (phi+70.)/.375
    roots = sample_face(grid, u, v)
    x, y, z = np.moveaxis(roots, 2, 0)
    # Keep the smile, the lip gap and the fronts of both ears unobstructed.
    line = np.interp(side, [0, 5, 9, 14, 18, 25, 35, 45, 56, 61, 69],
                     [1569, 1568, 1563, 1572, 1568, 1566, 1576, 1587, 1606, 1625, 1636])
    bottom = np.interp(side, [0, 25, 50, 69], [-48., -47., -43., -32.])
    edge = np.minimum(np.minimum(line-z, (phi-bottom)*1.5), (69.-side)*1.4)
    if style == 'goatee':
        edge = np.minimum(edge, 24.5 + (z-1553.)*.11 - np.abs(x))
    # Sampling a sphere otherwise places too many roots on narrow side
    # sections. Distribute by the scan's true surface area at each section.
    du = sample_face(grid, u+.5, v)-sample_face(grid, u-.5, v)
    dv = sample_face(grid, u, v+.5)-sample_face(grid, u, v-.5)
    area = np.linalg.norm(np.cross(du, dv), axis=2)
    density = np.clip(area/.285, .26, 1.) * np.clip(.45+edge*.12, .045, 1.)
    valid = (edge+rng.normal(0., 2.45, edge.shape) > 0.) & (z > 1526.)
    valid &= rng.random(edge.shape) < density
    select = valid[:, 0]
    a, phi, side = a[select], phi[select], side[select]
    n = len(a)
    rand = lambda x, y: rng.uniform(x, y, (n, 1))
    t = np.linspace(0., 1., 8)[None, :]
    chin = np.clip((24.-side)/12., 0., 1.)
    # Comb down and slightly toward the chin. A mix of longer and shorter
    # tips softens the perimeter; the last few millimeters spring outward.
    stubble = style == 'stubble'
    length = rand(1.1, 2.9) if stubble else rand(5.8, 10.5)*(1.+.35*chin)
    if style == 'goatee':
        length *= 1.35
    length *= np.interp(phi, [-49., -37., -25., -5., 25.], [.38, .71, 1., .92, .8])
    rake = np.interp(side, [0., 7., 18., 39., 59., 70.], [0., .38, -.48, -1.6, -1., .2])
    curl = rand(-.66, .66)*np.sin(t*3.14) + rand(-.12, .12)*np.sin(t*6.28)
    az = a + (t*(rake*np.sign(a) + rand(-1., 1.)) + curl)*length/6.
    angle = phi - length*t*rand(.32, .51)
    uv, vv = az*4+320, (angle+70.)/.375
    pts = sample_face(grid, uv, vv)
    dx = sample_face(grid, uv+.7, vv)-sample_face(grid, uv-.7, vv)
    dy = sample_face(grid, uv, vv+.7)-sample_face(grid, uv, vv-.7)
    normal = np.cross(dx, dy)
    normal /= np.maximum(1.e-7, np.linalg.norm(normal, axis=2, keepdims=True))
    sweep = np.clip((t-.45)/.55, 0., 1.)**2
    lift = -.31 + length*(rand(.30, .65)*t+.14*np.sin(t*np.pi))
    pts += lift[..., None]*normal
    pts[:, :, 2] -= sweep*length*.21
    valid = np.max(np.linalg.norm(np.diff(pts, axis=1), axis=2), 1) < 5.
    silver = rand(0., 1.) < (.135+.38*chin)
    pigment = np.where(silver, [.42, .38, .34], [.102, .046, .024])*rand(.33, 1.43)
    radius = rand(45., 86.) * (1.-.95*t**2.6)
    if stubble:
        pigment *= .64
        radius *= .98
    return pts[valid], pigment[valid], radius[valid]


def whiskers(grid, stubble=False):
    """Comb short whiskers along the upper lip, following the scan's moustache."""
    rng = np.random.default_rng(21067)
    n = 680 if stubble else 1550
    rand = lambda lo, hi: rng.uniform(lo, hi, (n, 1))
    t = np.linspace(0., 1., 8)[None, :]
    a = rand(-12.5, 12.5)
    side = np.abs(a)
    start = 1594.3 - side*.51 + rand(-2.4, .75)
    end = 1585.6 - side*.38 + rand(-.5, 1.75)
    if stubble:
        start += rand(-3.6, 1.6)+rng.normal(.0, 1.1, (n, 1))
        start = np.maximum(start, end+1.2)
        end = np.maximum(start-rand(1.1, 2.8), end)
    height = start + (end-start)*t
    az = a + (rand(.18, 2.25)*t + rand(-.33, .33)*np.sin(t*np.pi))*np.sign(a)
    if stubble:
        az = a+(az-a)*.28+rand(-.32,.32)*t
    v = ((height-1602.)*.56+70.)/.375
    for _ in range(3):
        pts = sample_face(grid, az*4+320, v)
        v += (height-pts[:, :, 2])*1.55
    lift = -.38 + rand(.74, 1.6)*np.sin(t*2.35) + t*.72
    pts[:, :, 1] -= lift*(.60 if stubble else 1.)
    tint = np.where(rand(0., 1.) < .15, [.36, .28, .20], [.125, .052, .021])*rand(.33, 1.23)
    return pts, tint, rand(39., 69.)*(1.-.96*t**2.4)


def beard_corners(grid):
    """Follow the two downturned edges of the full Meshy moustache.

    Keep the taper in the removable groom rather than painting over the
    mouth corners. The neutral lip and expression shapes stay untouched.
    """
    rng = np.random.default_rng(3185)
    n = 880
    t = np.linspace(0., 1., 8)[None, :]
    rand = lambda lo, hi: rng.uniform(lo, hi, (n, 1))
    sign = np.sign(rand(-1., 1.))
    side = rng.normal(13.6, 2., (n, 1)).clip(8.5, 19.)
    top = 1590. - (side-10.)*1.36 + rng.normal(0., 1.7, (n, 1))
    start = top-rand(.0, 1.)*np.clip((side-10.)*2.5, 1., 10.)
    end = start-rand(6.2, 12.3)
    height = start+(end-start)*t
    angle = side+rand(.35, 3.4)*t+rand(-.63, .63)*np.sin(t*np.pi)
    angle = np.maximum(angle, rand(9.5, 11.)+np.clip((1586.-height)*.28, 0., 3.8))
    v = ((height-1602.)*.56+70.)/.375
    for _ in range(4):
        pts = sample_face(grid, sign*angle*4.+320., v)
        v += (height-pts[:, :, 2])*1.55
    pts[:, :, 1] -= -.46+rand(1.1, 2.2)*np.sin(t*2.4)+t*.75
    tint = np.where(rand(0., 1.) < .20, [.38,.31,.24], [.112,.053,.028])*rand(.35, 1.25)
    return pts, tint, rand(37., 66.)*(1.-.94*t**2.4)


def combine(first, second):
    return tuple(np.concatenate((x, y)) for x, y in zip(first, second))

def soften(values, count):
    for _ in range(count):
        for axis in (0, 1):
            values = .5*values + .25*(np.roll(values, -1, axis) + np.roll(values, 1, axis))
    return values


def trace(grid):
    # A smoothed envelope keeps the strands flowing over the scan's chiseled
    # microfacets. Never sample through an opening or extend a tip past the jaw.
    rng = np.random.default_rng(4783195)
    hit = grid[..., 0] > 0
    weight = soften(hit.astype(float), 9)
    field = soften(grid, 9) / np.maximum(weight[:, :, None], .001)
    y, x = np.where(hit & (weight > .64))
    surface_count = 24500
    sample = rng.choice(len(x), size=surface_count, replace=False)
    # The original scan has a darker tuft just below the lower lip. Sample
    # the existing beard surface here without raising its upper boundary.
    tuft = (np.abs(x-324) < 23) & (y > 136) & (y < 169)
    sample = np.concatenate([sample, rng.choice(np.flatnonzero(tuft), size=970)])
    u, v = x[sample, None], y[sample, None]
    n = len(u)
    rand = lambda a, b: rng.uniform(a, b, (n, 1))
    t = np.linspace(0., 1., 8)[None, :]
    angle = (u-324)*.25 + rand(-.115, .115)
    start = 1490. + v*.5 + rand(-.21, .21)
    side = np.abs(angle)
    length = rand(4.8, 13.2)
    above = (start > 1562.) & (side < 13.)
    length *= np.where(above, .68, 1.)
    height = start - t*length
    # Flow outward under the lip, inward around the mandible. Gentle curves
    # break up the parallel strokes without changing the contour of the scan.
    rake = np.interp(side, [0, 6, 13, 21, 34, 52, 72], [0, .43, -.6, -1.8, -3.1, -2.1, .2])
    rake = np.where(above, .68, rake)*np.sign(angle)
    az = angle + t*(rake*length/9. + rand(-1.15, 1.15))
    az += np.sin(np.pi*t)*rand(-.8, .8) + np.sin(2*np.pi*t)*rand(-.21, .21)
    i = (az*4+324).round().astype(int).clip(0, grid.shape[1]-1)
    j = ((height-1490)*2).round().astype(int).clip(0, grid.shape[0]-1)
    depth = field[j, i, 0]
    valid = (weight[j, i].min(1) > .26) & (np.ptp(depth, axis=1) < length[:, 0]*.96)
    valid &= np.abs(depth[:, 0] - grid[v[:, 0], u[:, 0], 0]) < 1.5
    valid &= (depth[:, 0] > 62.) & (side[:, 0] < 64.)
    line = np.interp(side, [0, 9, 14, 20, 26, 35, 47, 55, 65],
                     [1569, 1566, 1574, 1569, 1569, 1589, 1607, 1621, 1635])
    chin = np.arange(n)[:, None] >= surface_count
    edge = np.where(chin, 1573.5-.18*side**2, line+rand(-9., 2.6))
    valid &= (start < edge)[:, 0]
    # Keep small surface changes but smooth out quantization along the shaft.
    r = depth.copy()
    for _ in range(3):
        r[:, 1:-1] = (r[:, :-2]+2*r[:, 1:-1]+r[:, 2:])*.25
    r += np.sin(np.pi*t)*rand(.36, 1.58) + t*rand(.12, 1.38)
    r[:, 0] = grid[v[:, 0], u[:, 0], 0] - .58
    r[:, 1] = .3*r[:, 0]+.7*r[:, 1]
    rad = np.deg2rad(az)
    pts = np.stack((r*np.sin(rad), -r*np.cos(rad), height), axis=-1)
    # Sample a local mix of cool silver, chestnut and dark intermediate fibers.
    tone = field[j, i, 1:].mean(axis=1)
    silver = np.clip((tone[:, 1:2]-.105)/.34, 0., 1.)
    grey = rand(0., 1.) < (.12+.70*silver)
    pigment = np.where(grey, [.52, .475, .434], [.124, .061, .037])
    pigment = (.73*pigment+.27*tone) * rand(.35, 1.32)
    pigment *= np.where(above, .78, 1.)
    pigment = np.where(chin, [.124,.061,.037]*rand(.42, 1.65), pigment)
    radius = rand(36., 70.) * (1.-.94*t**2.55)
    return pts[valid], pigment[valid], radius[valid]


def save(name, pts, pigment, radius):
    frame = np.linalg.inv(AXES @ VIEW)
    xyz = (pts @ frame[:3, :3].T*.001+frame[:3, 3]).reshape(-1, 3)
    assert np.isfinite(xyz).all() and len(pts) > 1200
    low = xyz.min(0)
    step = (xyz.max(0)-low)/65535.
    meta = np.column_stack((np.full(len(pts), 8), np.clip(np.rint(pigment*255.), 1, 255)))
    with (ROOT / name).open('wb') as out:
        out.write(struct.pack('<4sII6f', b'FHR2', len(pts), len(xyz), *low, *step))
        out.write(meta.astype('u1').tobytes())
        out.write(np.rint((xyz-low)/step).astype('<u2').tobytes())
        out.write(np.rint(radius).astype('u1').tobytes())
    print(name, 'Facial fibers:', len(pts), 'knots:', len(xyz), 'median pigment:', np.median(pigment, axis=0))


if __name__ == '__main__':
    face = face_surface()
    lip = whiskers(face)
    save('beard-mustache.hair', *lip)
    for choice in ('goatee', 'short'):
        save('beard-'+choice+'.hair', *combine(crop(face, choice), lip))
    bare = face_surface('BareHead')
    save('beard-stubble.hair', *combine(crop(bare, 'stubble'), whiskers(bare, stubble=True)))
    full = combine(lip, beard_corners(face))
    save('beard.hair', *combine(trace(sample_surface(*scan('Beard'))), full))
