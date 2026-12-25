"""Fit an ordered facial surface to an upright Forma3D head.

The neutral correspondence is sampled once. Every target interpolates the
same source triangles, including the lid shells and two movable iris patches.
Coordinates stay in the unscaled source GLB frame. The cage is a separate
control surface and does not replace the textured render mesh.
"""
import json
from pathlib import Path
import struct

import numpy as np


class _Surface:
    def __init__(self, name, xyz):
        import bpy
        from mathutils.bvhtree import BVHTree

        mesh = bpy.data.objects[name].data
        if len(xyz) != len(mesh.vertices):
            raise ValueError('Cage must be fitted before joining the input meshes.')
        mesh.calc_loop_triangles()
        tri = np.empty((len(mesh.loop_triangles), 3), dtype='i')
        mesh.loop_triangles.foreach_get('vertices', tri.ravel())
        self.name, self.xyz, self.faces = name, xyz, tri
        self.surface = BVHTree.FromPolygons(xyz.tolist(), tri.tolist(), all_triangles=True)
        self.max_depth = float(xyz[:, 2].max()) + 1.
        self.incident = np.full(len(xyz), -1, dtype='i')
        self.incident[tri.ravel()] = np.repeat(np.arange(len(tri)), 3)

    def vertex(self, i):
        """Sample a known landmark on the standard eye shells."""
        face = self.incident[i]
        if face < 0:
            raise ValueError('Unattached eye landmark.')
        tri = self.faces[face]
        return tri, (tri == i).astype(float)

    def project(self, x, y):
        # glTF +Z faces the viewer. Do not bind to the back of an open head.
        hit, _, face, _ = self.surface.ray_cast((x, y, self.max_depth), (0., 0., -1.))
        if hit is None or hit.z < -58.:
            raise ValueError(f'No front surface on {self.name} at ({x:.2f}, {y:.2f}).')
        tri = self.faces[face]
        a, b, c = self.xyz[tri]
        uv = np.linalg.solve(np.column_stack((b-a, c-a))[:2], np.array([x,y])-a[:2])
        weight = np.clip([1.-uv.sum(), *uv], 0., 1.)
        return tri, weight/weight.sum()


def _rectangle(left, right, bottom, top):
    """Counterclockwise rim, starting below the horizontal midline."""
    mid = (bottom + top)//2
    lower = ([(left, j) for j in range(mid, bottom, -1)]
             + [(i, bottom) for i in range(left, right+1)]
             + [(right, j) for j in range(bottom+1, mid+1)])
    return lower + [(left+right-i, bottom+top-j) for i, j in lower]


def _fit(rig, skin):
    sources = [skin, 'Left lid margins', 'Right lid margins', 'Left iris', 'Right iris']
    surfaces = {s:_Surface(s, rig.rest[s]) for s in sources}
    bindings, faces, loops = [], [], {}

    def add(name, sample):
        bindings.append((sources.index(name), *sample))
        return len(bindings)-1

    def sample(x, y):
        return add(skin, surfaces[skin].project(x, y))

    def quad(a,b,c,d):
        faces.extend(((a,b,c), (a,c,d)))

    def bridge(outer, inner, contact=False):
        if len(outer) != len(inner):
            raise ValueError('Mismatched facial ring sizes.')
        for i in range(len(inner)):
            if contact and i==1:
                # Orient the first sliver along the lid's raised waterline.
                quad(outer[i], inner[i], inner[i-1], outer[i-1])
            else:
                quad(outer[i-1], outer[i], inner[i], inner[i-1])

    # Eye separation is 62 in FaceCoordinates. Use the measured lip contact
    # and chin envelope for the lower face rather than a fixed head height.
    xs = np.array([0,4,8,13,18,23,28,33,38,43,48,54,58], float)
    xs = np.r_[-xs[:0:-1], xs]
    lip = np.interp(xs, *rig.contact)
    x,y,z = rig.rest[skin].T
    chin = y[(abs(x)<12.) & (z > -10.) & (y < lip[12]-10.)]
    if not len(chin):
        raise ValueError('No facial skin under lip contact.')
    bottom = np.percentile(chin, 1.) + 3.
    rows = [np.full_like(xs, b) for b in np.linspace(bottom, lip[12]-23., 4)]
    rows += [lip + h for h in (-18.,-12.,-6.,-2.,2.,6.,12.,18.)]
    rows += [np.full_like(xs,h) for h in (-48.,-42.,-36.,-30.,-24.,-18.,-11.,-4.,4.,11.,18.,26.,34.,42.)]
    # The rectangle rims are shared by the grid and the annular patches.
    # Keep this connectivity independent of the source triangulation.
    mouth = (4,20,4,11)
    orbits = {'Left':(14,23,17,22), 'Right':(1,10,17,22)}
    openings = [mouth,*orbits.values()]
    grid = {}
    for j, row in enumerate(rows):
        for i, (x0,y0) in enumerate(zip(xs,row)):
            if any(l<i<r and b<j<t for l,r,b,t in openings):
                continue
            # Round the lower border up into the angle of the mandible.
            taper = np.clip((15.-j)/15., 0., 1.)
            u = abs(x0)/58.
            a = x0*(1.-.22*taper)
            h = y0 + (32.*taper**2)*u**2
            grid[i,j] = sample(a,h)
    for i in range(len(xs)-1):
        for j in range(len(rows)-1):
            corners = [(i,j),(i+1,j),(i+1,j+1),(i,j+1)]
            if all(c in grid for c in corners):
                quad(*(grid[c] for c in corners))
    loops['jaw'] = [grid[i,0] for i in range(25)]
    loops['chin'] = [grid[i,2] for i in range(5,20)]
    loops['forehead'] = [grid[i,24] for i in range(25)]
    loops['bridge'] = [grid[12,j] for j in range(22,11,-1)]

    # Each pair of half-loops runs nasal to temporal, independently of side.
    for side, box in orbits.items():
        lid = side+' lid margins'
        left = side=='Left'
        loops[side+' cheek'] = [grid[i,15] for i in (range(14,25) if left else range(10,-1,-1))]
        outside = [grid[p] for p in _rectangle(*box)]
        # Stay one segment inside the nearly coincident canthus vertices.
        stations = np.rint(np.linspace(1,71,len(outside)//2)).astype(int)
        for label, row in (('socket',8), ('fold',5), ('margin',2), ('contact',0)):
            bands = []
            for upper, cols in (('lower',stations),('upper',145-stations)):
                band = [add(lid, surfaces[lid].vertex(row*146+i)) for i in cols]
                loops[f'{side} {upper} {label}'] = band
                bands.append(band if left else band[::-1])
            ring = bands[0]+bands[1][::-1]
            bridge(outside, ring, contact=row==0)
            outside = ring

        # The gaze controls act on the optical disks, not on facial skin.
        iris = side+' iris'
        surface = surfaces[iris]
        xy = surface.xyz[:,:2]
        center = (xy.max(0)+xy.min(0))*.5
        radius = np.ptp(xy[:,0])*.34
        mid = add(iris, surface.vertex(np.argmin(np.linalg.norm(xy-center,axis=1))))
        rim = [add(iris,surface.project(*(center+radius*np.array([np.cos(a),np.sin(a)]))))
               for a in np.arange(12)*np.pi/6.]
        loops[side+' iris'] = [mid]+rim
        faces.extend((mid,rim[k-1],rim[k]) for k in range(len(rim)))

    # From perioral skin to vermilion, then the contact edges.
    outside = [grid[p] for p in _rectangle(*mouth)]
    angle = np.linspace(.075,np.pi-.075,len(outside)//2)
    for label, width, low, high in (('perioral',29.,14.,14.),('outline',26.,10.,9.),
                                    ('roll',24.,6.,5.5),('edge',23.,1.7,1.7)):
        xx = -width*np.cos(angle)
        hh = np.interp(xx,*rig.contact)
        lower = [sample(x,h) for x,h in zip(xx,hh-low*np.sin(angle))]
        arch = high*np.sin(angle)*(1.-.15*np.exp(-(xx/3.6)**2))
        upper = [sample(x,h) for x,h in zip(xx,hh+arch)]
        loops['mouth lower '+label], loops['mouth upper '+label] = lower, upper
        ring = lower + upper[::-1]
        bridge(outside, ring)
        outside = ring
    xx[[0,-1]] *= .995
    if rig.split:
        # Bind to the skin just above and below the incision. A ray on
        # the centre line can pass between both lips and hit the throat.
        hh = np.interp(xx,*rig.contact)
        line = [sample(x,h+.06) for x,h in zip(xx,hh)]
        bottom = [line[0], *[sample(x,h-.06) for x,h in zip(xx[1:-1],hh[1:-1])], line[-1]]
        loops['mouth upper contact'] = line
        loops['mouth lower contact'] = bottom
    else:
        line = [sample(x,h) for x,h in zip(xx,hh)]
        bottom = loops['mouth contact'] = line
    for a,b in ((lower,bottom),(line,upper)):
        for i in range(1,len(a)):
            quad(a[i-1],a[i],b[i],b[i-1])
    faces.extend(((lower[0],line[0],upper[0]), (upper[-1],line[-1],lower[-1])))
    source, vertices, weights = map(np.asarray,zip(*bindings))
    return sources,source,vertices,weights,np.array(faces),loops


def write_cage(path, rig, skin, rest, shapes):
    """Write an independent indexed GLB, with ordered landmarks in mesh.extras."""
    path = Path(path)
    if path.suffix.lower() != '.glb':
        raise ValueError('Expected a GLB cage destination.')
    names,src,tri,w,faces,loops = _fit(rig,skin)
    if len(shapes)!=12 or not np.allclose(w.sum(axis=1),1.) or np.min(w)<0:
        raise ValueError('Expected twelve facial controls and valid surface weights.')

    def sample(coords):
        out = np.empty((len(w),3))
        for i,name in enumerate(names):
            mask = src==i
            out[mask] = np.einsum('ij,ijk->ik',w[mask],coords[name][tri[mask]])
        if not np.isfinite(out).all():
            raise ValueError('Non-finite facial cage samples.')
        return out

    data, views, accessors = bytearray(), [], []
    def accessor(array, dtype='<f4', bounds=False):
        value = np.ascontiguousarray(array, dtype=dtype)
        size = 1 if value.ndim==1 else value.shape[1]
        views.append(dict(buffer=0,byteOffset=len(data),byteLength=value.nbytes))
        data.extend(value.tobytes())
        data.extend(bytes(-len(data)%4))
        entry = dict(bufferView=len(views)-1,componentType=5126 if dtype=='<f4' else 5123,
                     count=len(value),type='SCALAR' if size==1 else 'VEC'+str(size))
        if bounds:
            entry.update(min=value.min(0).tolist(),max=value.max(0).tolist())
        accessors.append(entry)
        return len(accessors)-1

    neutral = sample(rest)
    targets = []
    for shape in shapes.values():
        delta = sample(shape)-neutral
        targets.append({'POSITION':accessor(delta,bounds=True)})
    attrs = {'POSITION':accessor(neutral,bounds=True)}
    # The correspondence is separate from the render attributes. Source
    # vertex indices are relative to each original, unjoined mesh.
    binding = dict(sources=names, source=accessor(src,'<u2'),
                   vertices=accessor(tri,'<u2' if tri.max()<65536 else '<f4'), weights=accessor(w))
    primitive = dict(attributes=attrs, indices=accessor(faces.ravel(),'<u2'),targets=targets)
    extras = dict(targetNames=list(shapes), schema='Forma3D.FaceCage.1',loops=loops,binding=binding)
    mesh = dict(name='FaceCage', primitives=[primitive],weights=[0.]*len(targets),extras=extras)
    doc = dict(asset={'version':'2.0','generator':'Forma3D'},scene=0,scenes=[{'nodes':[0]}],
               nodes=[dict(mesh=0,name='FaceCage')], meshes=[mesh],accessors=accessors,
               bufferViews=views,buffers=[{'byteLength':len(data)}])
    raw = json.dumps(doc,separators=(',',':'),allow_nan=False).encode()
    raw += b' '*(-len(raw)%4)
    length = 28 + len(raw)+len(data)
    with path.open('xb') as f:
        f.write(struct.pack('<4sIII4s',b'glTF',2,length,len(raw),b'JSON'))
        f.write(raw)
        f.write(struct.pack('<I4s',len(data),b'BIN\0'))
        f.write(data)
    return dict(file=path.name,schema=extras['schema'],vertices=len(src),triangles=len(faces),
                loops=len(loops),targets=list(shapes),bytes=length)
