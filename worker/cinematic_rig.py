"""Facial controls for upright static imports fitted by head_eyes.py.

FaceRig caches an unposed Blender import. apply() always samples that rest
shape. FaceCoordinates performs the fit in NumPy using a shared eye frame
(X right, Y up, Z forward, eye separation normalized to 62). No donor mesh,
texture, hard-coded vertex IDs on the skin, or external files are required.
"""
from pathlib import Path
import json
import math
import re
import struct
import numpy as np

CONTROLS = ('blinkLeft', 'blinkRight', 'browLeft', 'browRight', 'smile',
            'jawOpen', 'pucker', 'squint', 'gazeX', 'gazeY')
SIDES = ('Left', 'Right')
MANDIBLE = {'Lower teeth','Lower gums','Tongue'}
ORAL = MANDIBLE | {'Upper teeth','Upper gums','Oral cavity'}


def _hinge(points,weight):
    """Rotate around a common condylar axis, shared by dentition and chin."""
    x,y,d = points.T
    angle = .173*weight
    sin,cos = np.sin(angle),np.cos(angle)
    return np.column_stack((x,(y+31.)*cos-(d+61.)*sin-31.,(y+31.)*sin+(d+61.)*cos-61.))


def _controls():
    for name in CONTROLS:
        yield name, {name: 1.}
        if name.startswith('gaze'):
            yield name+'Neg', {name: -1.}


def _pose(pose):
    if not isinstance(pose, dict) or set(pose).difference(CONTROLS):
        raise ValueError('Expected a dictionary of supported facial controls.')
    result = {}
    for key in CONTROLS:
        value = pose.get(key, 0.)
        if not isinstance(value, (float, int)) or not math.isfinite(value):
            raise ValueError(f'Invalid value for {key}.')
        result[key] = min(1., max(-1. if key.startswith('gaze') else 0., value))
    return result


def _ease(t):
    t = np.clip(t, 0., 1.)
    return t*t*(3.-2.*t)


def _gauss(x, y):
    return np.exp(-x*x-y*y)


def _lip_contact(p):
    """Find the trough between lip rolls in narrow strips of the front shell."""
    x, y, d = p.T
    stations = np.arange(-20., 21., 5.)
    slices = np.arange(-84., -55.)
    samples = []
    for u in stations:
        pick = (abs(x-u)<2.75) & (y>=slices[0]) & (y<slices[-1]+1) & (d>-14.)
        envelope = np.full(len(slices), -np.inf)
        # Stabilize points exactly on a bin edge after a scale/translation.
        bins = np.floor(np.round(y[pick]-slices[0],6)).astype(int)
        np.maximum.at(envelope, np.clip(bins,0,len(slices)-1), d[pick])
        known = np.isfinite(envelope)
        if known.sum() < 12:
            continue
        depth = np.interp(slices, slices[known], envelope[known])
        # A recessed contact has projecting tissue both above and below.
        score = np.minimum(depth[:-10], depth[10:])-depth[5:-5]
        height = slices[5:-5]+.5
        i = np.argmax(score-.038*(height+70.)**2)
        if score[i] > .15:
            samples.append((u, height[i]))
    if not samples:
        return stations, np.full_like(stations, -70.)
    xx, yy = np.array(samples).T
    line = np.interp(stations, xx, np.clip(yy, np.median(yy)-2., np.median(yy)+2.))
    return stations, np.convolve(np.pad(line,1,mode='edge'), [.2,.6,.2], mode='valid')


def _depth(grid, x, y):
    """Bilinear depth and distance outside the fitted aperture."""
    axis = grid[0,:,0]
    u = np.clip((x-axis[0])/(axis[-1]-axis[0])*72., 0., 72.)
    i = np.minimum(71, u.astype(int))
    t = (u-i)[None,:,None]
    rows = (1-t)*grid[:,i]+t*grid[:,i+1]
    j = np.clip((rows[:,:,1] <= y).sum(axis=0)-1, 0, 21)
    cols = np.arange(len(x))
    a, b = rows[j,cols], rows[j+1,cols]
    w = np.clip((y-a[:,1])/np.maximum(b[:,1]-a[:,1], 1.e-7), 0., 1.)
    hidden = np.maximum(0., np.maximum(rows[0,:,1]-y, y-rows[-1,:,1]))
    return a[:,2]+(b[:,2]-a[:,2])*w, hidden


def _gaze_surfaces(grid, disk, pupil):
    """Fit the four independent shape targets to the curved aperture.

    GLB and FBX add target deltas. Fitting each axis in isolation can
    bury an arc of the iris when both controls are active. Sample their
    combined travel and share any missing clearance across the axes.
    """
    x,y,z = disk.T
    axes = ((2.65,0.),(-2.65,0.),(0.,1.4),(0.,-1.4))
    endpoints = []
    extra = np.zeros((4,len(x)))
    for dx,dy in axes:
        depth,hidden = _depth(grid,x+dx,y+dy)
        clearance = (.32 if pupil else .205)+(.18 if dx else .09)
        endpoints.append(depth+clearance-.45*hidden)
    clearance = .195 if pupil else .080
    for i in (0,1):
        for j in (2,3):
            for a,b in ((1.,1.),(.5,.5),(1.,.5),(.5,1.),(.5,0.),(0.,.5),
                        (1.,.75),(.75,1.),(.75,.75),(.25,.25)):
                depth,hidden = _depth(grid,x+a*axes[i][0],y+b*axes[j][1])
                current = z+a*(endpoints[i]-z)+b*(endpoints[j]-z)
                gap = (depth+clearance-.45*hidden-current)/(a+b)
                if a:
                    np.maximum(extra[i],gap,out=extra[i])
                if b:
                    np.maximum(extra[j],gap,out=extra[j])
    return np.array(endpoints)+extra


def _lids(grid, margins, blink, squint):
    """Slide both rims over the globe and join them on a single lower arc."""
    out = margins.copy()
    arch = np.sin(np.linspace(0., np.pi, 73))**.7
    floor, roof = grid[0,:,1], grid[-1,:,1]
    height = roof-floor
    seam = floor+height*(.21+.083*arch)
    strength = blink+(1-blink)*squint
    # Weights follow the twelve construction rings. The skirt stays seated
    # on the cheek. A small overlap at the wet edge avoids a bright slit.
    falloff = np.array([1., 1., .973, .918, .814, .62, .41, .265, .152, .071, .022, 0.])
    for upper in (False, True):
        rim = out[:,145:72:-1] if upper else out[:,:73]
        start = rim[0,:,1].copy()
        close = seam+(-.067 if upper else .067)*arch
        squeeze = (-.118 if upper else .225)*height
        travel = (close-start)*blink+squeeze*squint*(1.-blink)
        rim[:,:,1] += falloff[:,None]*travel
        d, _ = _depth(grid, rim[0,:,0], rim[0,:,1])
        skin = d+(.56 if upper else .43)
        rim[:,:,2] += falloff[:,None]*(skin-rim[0,:,2])*(strength*arch)
        if upper:
            # As the tarsal plate unfolds its curvature gets flatter. The
            # apex stays in front of the iris right up to full closure.
            w = np.linspace(0.,1.,len(rim))[:,None]
            profile = (1.-w)*skin+w*rim[-1,:,2]+.72*np.sin(np.pi*w)
            rim[:,:,2] += (profile-rim[:,:,2])*(blink*arch)
    return out


def _lashes(points, rest, posed, blink):
    # eye_lashes.py emits 95 upper and 52 lower fibres with 21 vertices
    # each. Move a whole fibre with its own follicle and rotate its tangent.
    out = points.copy()
    strands = out.reshape(147,21,3)
    for top, hairs in ((True,strands[:95]), (False,strands[95:])):
        cols = slice(145,72,-1) if top else slice(0,73)
        t = .68 if top else .43
        anchor = rest[1,cols]*(1.-t)+rest[2,cols]*t
        shift = posed[1,cols]*(1.-t)+posed[2,cols]*t-anchor
        root = hairs[:,:4].mean(axis=1)
        order = np.argsort(anchor[:,0])
        movement = np.column_stack([np.interp(root[:,0], anchor[order,0], axis[order])
                                    for axis in shift.T])
        angle = (.83 if top else -.14)*blink
        c, s = math.cos(angle), math.sin(angle)
        rotation = np.array([[1,0,0],[0,c,-s],[0,s,c]])
        hairs[:] = (hairs-root[:,None])@rotation.T+(root+movement)[:,None]
    return out


class FaceCoordinates:
    """Reusable landmark correspondence on the standard fitted eye topology."""
    def __init__(self, coordinates):
        centres = []
        for side in SIDES:
            for layer,n in (('eye',1679),('lid margins',1752),('iris',None),('pupil',None)):
                name = side+' '+layer
                if name not in coordinates or (n and len(coordinates[name]) != n):
                    raise ValueError('Fit both Forma3D eye openings on the static head first.')
            lash = coordinates.get(side+' eyelashes')
            if lash is not None and len(lash) != 3087:
                raise ValueError('Unsupported lash topology.')
            iris = coordinates[side+' iris']
            centres.append((iris.max(axis=0)+iris.min(axis=0))/2.)
        span = centres[0][0]-centres[1][0]
        if not np.isfinite(span) or span <= 1.e-9:
            raise ValueError('Expected front-facing eyes in left and right order.')
        self.scale = 62./span
        self.centre = np.mean(centres, axis=0)
        self.original = coordinates
        self.rest = {k:(p-self.centre)*self.scale for k,p in coordinates.items()}
        self.eyes = {}
        self._gaze_cache = {}
        for side in SIDES:
            grid = self.rest[side+' eye'].reshape(23,73,3)
            lid = self.rest[side+' lid margins'].reshape(12,146,3)
            if (np.ptp(grid[:,:,0], axis=0).max() > .01 or
                    np.min(np.diff(grid[:,12:60,1],axis=0)) < -.01 or
                    np.max(abs(lid[0,:73,:2]-grid[0,:,:2])) > .1 or
                    np.max(abs(lid[0,145:72:-1,:2]-grid[-1,:,:2])) > .1):
                raise ValueError('The fitted eye vertex order or lid contacts changed.')
            self.eyes[side] = grid,lid
        parts = {s+' '+k for s in SIDES for k in ('eye','iris','pupil','eyelashes','lid margins')}
        self.split = 'Lip lining' in self.rest
        if self.split:
            parts.update(ORAL)
        self.skin = [name for name in self.rest if name not in parts and
                     not any(word in name.lower() for word in ('scalp','groom','hair','lash','earring'))]
        candidates = [self.rest[k] for k in self.skin if 'brow' not in k.lower()]
        if not candidates:
            raise ValueError('Missing facial surface.')
        if self.split:
            if __package__:
                from .cinematic_mouth import STATIONS, CONTACT
            else:
                from cinematic_mouth import STATIONS, CONTACT
            self.contact = np.array(STATIONS),np.array(CONTACT)
        else:
            self.contact = _lip_contact(np.concatenate(candidates))

    def _tissue(self, p, c, lining=False):
        x,y,d = p.T
        a = abs(x)
        # Limit all motion to the frontal shell. Never catch ears, crown
        # or the back of a second surface sharing the same XY projection.
        support = _ease((59.-a)/11.)*_ease((d+45.)/24.)*_ease((y+142.)/31.)*_ease((64.-y)/19.)
        h = y-np.interp(x,*self.contact)
        smile,jaw,pucker = c['smile'],c['jawOpen'],c['pucker']
        corner = _gauss((a-25.)/11.8,h/13.)
        roll = _gauss(x/23.,h/10.)
        cheek = _gauss((a-35.)/17.,(y+24.)/17.)
        brow = np.where(x>=0,c['browLeft'],c['browRight'])*_ease(a/12.)
        lift = brow*_gauss((a-29.)/24.,(y-14.)/10.)
        eye = _gauss((a-32.)/17.,(y+9.)/7.)
        dx = 3.1*smile*corner*np.tanh(x/9.)-.265*pucker*x*_gauss(x/26.,h/12.)
        dy = 4.65*lift+1.6*c['squint']*eye+smile*(5.2*corner+.99*roll+2.5*cheek)
        dd = .53*lift+.83*c['squint']*eye+smile*(1.65*cheek-3.35*corner-.63*roll)
        # Pull tissue into a short, curved nasolabial fold under load.
        crease = _gauss((a-20.+.35*(h-10.))/3.5,(h-10.)/12.)
        dd -= .81*smile*crease
        dy += pucker*(.52 if self.split else 1.05)*np.tanh(h/3.)*roll
        dd += pucker*4.8*roll
        if self.split:
            # The two leaves have opposite signed distances from the wet
            # edge. A neutral jaw preserves their contact. Both sides blend
            # continuously back into one attached commissure at the ends.
            aperture = np.clip(1.-(a/22.85)**2.55,0.,1.)**1.31
            # The generated strip stores the upper and lower sets in
            # equal halves. Their innermost wet edges overlap at rest.
            top = np.arange(len(p)) < len(p)//2 if lining else h>=0.
            pad = aperture*np.exp(-(h/12.)**2)
            # Follow the tilt of the fitted lip line as the corners draw
            # back. Gather the cheek outside each corner under load.
            tilt = np.clip((self.contact[1][1]-self.contact[1][-2])*.5,-.75,.75)
            pull = smile*tilt*np.tanh(-x/11.)*corner
            dy += 1.5*pull
            dx += .46*pull*np.tanh(x/11.)
            dd -= .76*smile*_gauss((a-26.9+.16*h)/3.7,(h-1.2)/5.1)
            dd += .68*smile*_gauss((a-31.8+.25*h)/7.,(h-8.)/10.)
            # Depress and evert the lower roll as the mandible drops.
            # The lower incisors should just clear the lip in open speech.
            dy += pad*np.where(top,3.1*jaw+3.05*smile,-.48*smile-2.71*jaw)
            dx -= (jaw*1.6+pucker*3.05)*corner*np.tanh(x/11.)
            dd += pad*np.where(top,-.73*jaw-.5*smile,1.6*jaw)
            # As the commissures draw inward they sweep forward around
            # the canines. Keep the inner roll clear of the upper gingiva.
            sweep = _gauss((a-20.)/9.5,h/11.)
            dd += (5.28*pucker+1.6*jaw)*sweep
            # Keep the tucked corners outside the canines even when the
            # smile and jaw targets are added to a full pucker.
            dd += .86*pucker*_gauss((a-23.)/4.5,h/7.)
            if lining:
                dd += _ease((h-.04)/3.56)*(1.45*smile+.65*jaw)
            hinge = _ease((12.-h)/29.)
            blend = aperture*_ease((25.-abs(h))/16.)
            weight = (1.-blend)*hinge+blend*(~top)
            travel = _hinge(p,jaw*weight)-p if jaw else 0.
            return p+support[:,None]*(np.column_stack((dx,dy,dd))+travel)
        # A cleaned single shell has no throat or teeth. Hinge the chin
        # and roll the two lip pads back into its existing contact line.
        centre = _ease((28.-a)/15.)
        lower = centre*_ease((1.1-h)/1.82)+(1.-centre)*_ease((14.-h)/30.)
        angle = .082*jaw*(.76*lower+.24*_ease((7.-h)/18.))
        dy -= (d+61.)*np.sin(angle)+(y+31.)*(1.-np.cos(angle))
        dd += (y+31.)*np.sin(angle)-(d+61.)*(1.-np.cos(angle))
        dd += jaw*centre*(1.04*np.exp(-((h+3.)/3.1)**2)-7.7*np.exp(-((h-.18)/.84)**2))
        return p+support[:,None]*np.column_stack((dx,dy,dd))

    def sample(self, pose):
        """Return deformed coordinates, leaving the cached neutral unchanged."""
        c = _pose(pose)
        out = {name:self._tissue(self.rest[name],c,name=='Lip lining') for name in self.skin}
        if self.split:
            for name in ORAL.intersection(self.rest):
                p = self.rest[name]
                out[name] = p
                if c['jawOpen'] and name in MANDIBLE:
                    out[name] = _hinge(p,c['jawOpen'])
                elif c['jawOpen'] and name=='Oral cavity':
                    out[name] = _hinge(p,c['jawOpen']*_ease((-68.-p[:,1])/11.))
        for side,(grid,lid) in self.eyes.items():
            prefix = side+' '
            blink = c['blink'+side]
            squeeze = min(1., c['squint']+.22*c['smile'])
            margins = _lids(grid,lid,blink,squeeze)
            # Keep the contact and lash bed on the fitted cap. Brow and
            # cheek displacement belongs on the outer part of the lid.
            outer = _ease((np.arange(12)-2.)/5.)[:,None,None]
            tissue = self._tissue(margins.reshape(-1,3),c).reshape(margins.shape)
            out[prefix+'lid margins'] = (margins+(tissue-margins)*outer).reshape(-1,3)
            if prefix+'eyelashes' in self.rest:
                lashes = _lashes(self.rest[prefix+'eyelashes'],lid,margins,blink)
                out[prefix+'eyelashes'] = lashes
            for layer in ('iris','pupil'):
                disk = self.rest[prefix+layer].copy()
                gx,gy = c['gazeX'],c['gazeY']
                if gx or gy:
                    disk[:,0] += 2.65*gx
                    disk[:,1] += 1.4*gy
                    name = prefix+layer
                    if name not in self._gaze_cache:
                        self._gaze_cache[name] = _gaze_surfaces(grid,self.rest[name],layer=='pupil')
                    target = self._gaze_cache[name]
                    z = self.rest[name][:,2]
                    disk[:,2] += (abs(gx)*(target[0 if gx>0 else 1]-z)
                                  +abs(gy)*(target[2 if gy>0 else 3]-z))
                out[prefix+layer] = disk
            # The aperture is a cap, not a sphere. Recess the wet layers
            # behind the moving skin during closure without changing slots.
            out[prefix+'eye'] = grid.reshape(-1,3).copy()
            for layer in ('eye','iris','pupil'):
                out[prefix+layer][:,2] -= .89*blink
        return {name:self.original[name]+(p-self.rest[name])/self.scale for name,p in out.items()}


def _read(items, prop, width=3, dtype='f'):
    data = np.empty((len(items),width),dtype=dtype)
    items.foreach_get(prop,data.ravel())
    return data


def _normals(p, triangles):
    a,b,c = p[triangles].transpose(1,0,2)
    area = np.cross(b-a,c-a)
    normals = np.zeros_like(p,dtype=float)
    for k in range(3):
        np.add.at(normals,triangles[:,k],area)
    return normals/np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1.e-20)


class FaceRig:
    """A repeatable pose sampler. Keep the imported objects alive while sampling."""
    def __init__(self, meshes):
        self.objects = {}
        self.original = {}
        self.normals = {}
        self.transforms = {}
        coords = {}
        axes = np.array([[1.,0.,0.],[0.,0.,-1.],[0.,1.,0.]])
        for obj in meshes:
            if obj.type != 'MESH':
                continue
            name = re.sub(r'\.\d{3}$','',obj.name)
            mesh = obj.data
            if name in coords or mesh.users>1 or mesh.shape_keys or obj.find_armature():
                raise ValueError('Use a fresh, static, single-user head import.')
            matrix = np.asarray(obj.matrix_world,dtype=float)
            self.transforms[name] = matrix[:3,:3].T@axes, matrix[:3,3]@axes
            linear,offset = self.transforms[name]
            p = _read(mesh.vertices,'co')
            self.objects[name] = obj
            self.original[name] = p
            coords[name] = p@linear+offset
        self.fit = FaceCoordinates(coords)

    def sample(self, pose):
        """Local Blender positions keyed by the original mesh names."""
        result = {}
        for name,points in self.fit.sample(pose).items():
            linear,offset = self.transforms[name]
            result[name] = np.ascontiguousarray((points-offset)@np.linalg.inv(linear),dtype='f')
        return result

    def apply(self, pose):
        """Pose or reset the imported neutral mesh without accumulating motion."""
        for name,p in self.sample(pose).items():
            mesh = self.objects[name].data
            original = self.original[name]
            changed = not np.array_equal(original,p)
            if not changed and name not in self.normals:
                continue
            if name not in self.normals:
                mesh.calc_loop_triangles()
                tri = _read(mesh.loop_triangles,'vertices',3,'i')
                loops = _read(mesh.loops,'vertex_index',1,'i').ravel()
                self.normals[name] = (tri,loops,_normals(original,tri),_read(mesh.corner_normals,'vector'))
            triangles,loops,base,custom = self.normals[name]
            normals = custom
            if changed:
                # Preserve authored split normals. Only add the geometric
                # change in orientation, avoiding recomputation at UV seams.
                normals = custom+(_normals(p,triangles)-base)[loops]
                normals /= np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1.e-12)
            mesh.vertices.foreach_set('co',p.ravel())
            mesh.update()
            mesh.normals_split_custom_set(normals.tolist())
        return self

    def add_shape_keys(self):
        """Bake independent positive GLB morphs. Signed gaze uses opposing pairs."""
        if any(obj.data.shape_keys for obj in self.objects.values()):
            raise ValueError('This head already has shape keys.')
        self.apply({})
        targets = {}
        for label,pose in _controls():
            targets[label] = []
            for name,p in self.sample(pose).items():
                if np.array_equal(p,self.original[name]):
                    continue
                obj = self.objects[name]
                if not obj.data.shape_keys:
                    obj.shape_key_add(name='Basis',from_mix=False)
                block = obj.shape_key_add(name=label,from_mix=False)
                block.data.foreach_set('co',p.ravel())
                block.value = 0.
                targets[label].append(name)
        return targets


def deform(meshes, pose):
    """One shot helper for a fresh, unposed head. Returns a reusable sampler."""
    return FaceRig(meshes).apply(pose)


def export_rigged_glb(source_path, output_path):
    """Append portable morphs to a baked Forma3D head, preserving original buffers.

    A second Blender glTF export can split vertices at normal seams. Use the
    same shape sampler directly in glTF coordinates to preserve correspondence,
    image bytes, indices, material IDs and all original neutral vertex data.
    """
    path = Path(output_path)
    if path.exists():
        raise FileExistsError(path)
    if path.suffix.lower() != '.glb':
        raise ValueError('Choose a .glb destination.')
    raw = Path(source_path).read_bytes()
    magic, version, size, length, tag = struct.unpack_from('<4sIII4s',raw)
    if (magic,version,size,tag) != (b'glTF',2,len(raw),b'JSON'):
        raise ValueError('Expected a GLB 2.0 file.')
    doc = json.loads(raw[20:20+length])
    size,tag = struct.unpack_from('<I4s',raw,20+length)
    data = memoryview(raw)[28+length:]
    if (tag != b'BIN\0' or size != len(data) or size%4 or len(doc['buffers']) != 1 or
            'uri' in doc['buffers'][0] or doc.get('skins') or doc.get('animations')):
        raise ValueError('Use a static, embedded Forma3D GLB.')
    views, accessors = doc['bufferViews'],doc['accessors']
    additions = bytearray()

    def get(index, vector):
        attr = accessors[index]
        view = views[attr['bufferView']]
        dtype = {5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[attr['componentType']]
        if ('sparse' in attr or 'byteStride' in view or
                (vector and (attr['type'] != 'VEC3' or dtype != '<f4')) or
                (not vector and (attr['type'] != 'SCALAR' or dtype == '<f4'))):
            raise ValueError('Use the packed attributes from a cleaned head.')
        start = view.get('byteOffset',0)+attr.get('byteOffset',0)
        n = attr['count']*(3 if vector else 1)
        return np.frombuffer(data,dtype=dtype,count=n,offset=start).reshape(-1,3)

    def put(delta, bounds):
        values = np.asarray(delta,dtype='<f4')
        if not np.isfinite(values).all():
            raise ValueError('Morph target produced invalid coordinates.')
        attr = dict(bufferView=len(views),componentType=5126,count=len(values),type='VEC3')
        if bounds:
            attr.update(min=values.min(axis=0).tolist(),max=values.max(axis=0).tolist())
        views.append(dict(buffer=0,byteOffset=size+len(additions),byteLength=values.nbytes,target=34962))
        accessors.append(attr)
        additions.extend(values.tobytes())
        return len(accessors)-1

    parts,rest,triangles = {},{},{}
    for node in doc['nodes']:
        if 'mesh' not in node:
            continue
        name = node['name']
        mesh = doc['meshes'][node['mesh']]
        if (name in parts or len(mesh['primitives']) != 1 or
                any(k in node for k in ('matrix','translation','rotation','scale','skin'))):
            raise ValueError('Use a baked static head with unique named parts.')
        prim = mesh['primitives'][0]
        if 'targets' in prim or prim.get('mode',4) != 4:
            raise ValueError('A static triangulated head is required.')
        parts[name] = mesh,prim
        rest[name] = get(prim['attributes']['POSITION'],True).astype(float)
        triangles[name] = get(prim['indices'],False)

    fit = FaceCoordinates(rest)
    history,base = {},{}
    for label,pose in _controls():
        history[label] = []
        for name,p in fit.sample(pose).items():
            if np.array_equal(p.astype('f'),rest[name]):
                continue
            mesh,prim = parts[name]
            tri = triangles[name]
            if name not in base:
                base[name] = _normals(rest[name],tri)
            normal = get(prim['attributes']['NORMAL'],True)
            target = normal+(_normals(p,tri)-base[name])
            target /= np.maximum(1.e-12,np.linalg.norm(target,axis=1,keepdims=True))
            prim.setdefault('targets',[]).append(dict(POSITION=put(p-rest[name],True),
                                                       NORMAL=put(target-normal,False)))
            mesh.setdefault('extras',{}).setdefault('targetNames',[]).append(label)
            mesh.setdefault('weights',[]).append(0.)
            history[label].append(name)
    doc['buffers'][0]['byteLength'] = size+len(additions)
    meta = json.dumps(doc,separators=(',',':'),allow_nan=False).encode()
    meta += b' ' * (-len(meta)%4)
    with path.open('xb') as stream:
        stream.write(struct.pack('<4sIII4s',b'glTF',2,28+len(meta)+size+len(additions),len(meta),b'JSON'))
        stream.write(meta)
        stream.write(struct.pack('<I4s',size+len(additions),b'BIN\0'))
        stream.write(data)
        stream.write(additions)
    return history
