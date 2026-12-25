"""Synthetic, offline checks. Run with Blender's bundled Python, no model files."""
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from cinematic_rig import CONTROLS, FaceCoordinates, export_rigged_glb
from cinematic_mouth import open_lips, CONTACT, STATIONS, DEPTH


def head():
    """Two synthetic fitted grids, circular iris/pupil and a folded front plane."""
    x,y = np.meshgrid(np.arange(-70.,71.,2.),np.arange(-120.,40.))
    depth = 18.-5.*np.exp(-((y+68.)/1.2)**2)
    parts = {'Skin':np.column_stack([a.ravel() for a in (x,y,depth)]),
             'Restored scalp':np.array([[0.,18.,-110.],[1.,18.,-111.],[0.,14.,-105.]])}
    for s,sign in [('Left',1),('Right',-1)]:
        u = np.linspace(-1.,1.,73)
        d = 4.6*(1-u*u)+.08
        xx = sign*(31.+14.*u)
        grid = np.empty((23,73,3))
        grid[:,:,0] = xx
        grid[:,:,1] = np.linspace(-1.,1.,23)[:,None]*d
        grid[:,:,2] = 5.-3.*u*u-.046*grid[:,:,1]**2
        parts[s+' eye'] = grid.reshape(-1,3)
        rim = np.vstack([grid[0],grid[-1,::-1]])
        outer = rim.copy()
        outer[:,1] *= 2.3
        outer[:,2] += 3.
        parts[s+' lid margins'] = np.linspace(rim,outer,12).reshape(-1,3)
        theta = np.linspace(0,2*np.pi,18,endpoint=False)
        for key,radius in [(' iris',5.),(' pupil',2.)]:
            parts[s+key] = np.column_stack((31*sign+radius*np.cos(theta),
                                           radius*np.sin(theta),np.full(18,5.2)))
        # The builder emits 21 vertices per tapered lash.
        roots = np.vstack((grid[-1,np.linspace(9,66,95,dtype=int)],
                           grid[0,np.linspace(10,66,52,dtype=int)]))
        lash = np.repeat(roots[:,None,:],21,axis=1)
        lash[:,:,2] += np.linspace(0,2,21)
        parts[s+' eyelashes'] = lash.reshape(-1,3)
    return parts


def folded_lips():
    """Neutral synthetic valley, including a disconnected UV island."""
    x,h = np.meshgrid(np.arange(-30.,31.),np.arange(-12.,13.))
    y = h+np.interp(x,STATIONS,CONTACT)
    d = np.interp(x,STATIONS,DEPTH)+np.minimum(6.,abs(h))
    positions = np.column_stack([a.ravel() for a in (x,y,d)])
    uv = np.column_stack([x.ravel()/61.+.5,h.ravel()/50.+.25])
    width = x.shape[1]
    ids = np.arange(x.size).reshape(x.shape)
    i = ids[:-1,:-1].ravel()
    t = np.vstack([np.column_stack([i,i+1,i+width]),np.column_stack([i+width,i+1,i+width+1])])
    border = ids[:,30]
    east = positions[t][:,:,0].mean(1)>0.
    for j,k in enumerate(border):
        t[east[:,None] & (t==k)] = len(positions)+j
    uv = np.vstack([uv,uv[border]+[0.,.5]])
    positions = np.vstack([positions,positions[border]])
    return positions,np.tile([0.,0.,1.],(len(positions),1)),uv,t


def fixture(path,parts):
    blob = bytearray()
    doc = dict(asset={'version':'2.0'},scene=0,scenes=[{'nodes':list(range(len(parts)))}],
               nodes=[],meshes=[],accessors=[],bufferViews=[],materials=[{'name':'skin'}])
    def put(array,vector):
        data = np.asarray(array,dtype='<f4' if vector else '<u4').tobytes()
        doc['accessors'].append(dict(bufferView=len(doc['bufferViews']),count=len(array),
                                     type='VEC3' if vector else 'SCALAR',
                                     componentType=5126 if vector else 5125))
        doc['bufferViews'].append(dict(buffer=0,byteLength=len(data),byteOffset=len(blob)))
        blob.extend(data)
        return len(doc['accessors'])-1
    for name,p in parts.items():
        doc['nodes'].append({'mesh':len(doc['meshes']),'name':name})
        pos = put(p,True)
        doc['accessors'][pos].update(min=p.min(0).tolist(),max=p.max(0).tolist())
        normals = put(np.tile([0.,0.,1.],(len(p),1)),True)
        ids = put(np.arange(3*(len(p)//3)),False)
        prim = dict(attributes=dict(POSITION=pos,NORMAL=normals),indices=ids,material=0)
        doc['meshes'].append({'primitives':[prim]})
    doc['buffers'] = [{'byteLength':len(blob)}]
    meta = json.dumps(doc).encode()
    meta += b' '*(-len(meta)%4)
    path.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(meta)+len(blob),len(meta),b'JSON')+
                     meta+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
    return doc,blob


class CinematicRigTests(unittest.TestCase):
    def setUp(self):
        self.parts = head()
        self.rig = FaceCoordinates(self.parts)

    def test_blink_meets_and_lashes_move_without_scaling(self):
        closed = self.rig.sample({'blinkLeft':1.})
        lid = closed['Left lid margins'].reshape(12,146,3)
        bottom,top = lid[0,:73],lid[0,145:72:-1]
        self.assertLessEqual((top[:,1]-bottom[:,1]).max(),1.e-8)
        half = self.rig.sample({'blinkLeft':.5})['Left lid margins']
        start = self.parts['Left lid margins']
        np.testing.assert_allclose(half[:,1],(start[:,1]+closed['Left lid margins'][:,1])*.5)
        self.assertGreater(bottom[36,2],closed['Left iris'][:,2].max())
        lash = closed['Left eyelashes'].reshape(147,21,3)
        rest = self.parts['Left eyelashes'].reshape(147,21,3)
        self.assertLess(lash[40,0,1]-rest[40,0,1],-4.)
        np.testing.assert_allclose(np.linalg.norm(lash[:,0]-lash[:,-1],axis=1),2.)
        for layer in ('eye','iris','pupil','eyelashes','lid margins'):
            key = 'Right '+layer
            np.testing.assert_array_equal(closed[key],self.parts[key])

    def test_additive_gaze_midpoints_stay_above_cornea(self):
        # GLB playback interpolates target positions, without a procedural
        # reprojection. A curved surface can occlude a disk in mid-travel.
        def depth(p):
            return 5.-.08*((abs(p[:,0])-31.)**2+p[:,1]**2)
        for side,sign in [('Left',1),('Right',-1)]:
            for layer,clearance in [(' eye',0.),(' iris',.17),(' pupil',.26)]:
                p = self.parts[side+layer]
                if clearance:
                    p[:,:2] = .54*p[:,:2]+.46*np.array([31.*sign,0.])
                p[:,2] = depth(p)+clearance
        rig = FaceCoordinates(self.parts)
        for direction in (1.,-1.):
            horizontal = rig.sample({'gazeX':direction})
            vertical = rig.sample({'gazeY':-direction})
            for side in ('Left','Right'):
                for layer in (' iris',' pupil'):
                    part = side+layer
                    p = .5*(horizontal[part]+vertical[part])
                    self.assertGreater((p[:,2]-depth(p)).min(),.05)

    def test_controls_are_repeatable_and_fit_other_scales(self):
        moved = FaceCoordinates({name:p*.013+[12.,22.,-3.] for name,p in self.parts.items()})
        for key in CONTROLS:
            posed = self.rig.sample({key:1.})
            scaled = moved.sample({key:1.})
            self.assertTrue(any(np.linalg.norm(p-self.parts[n])>1.e-4 for n,p in posed.items()),key)
            for name,p in posed.items():
                self.assertTrue(np.isfinite(p).all())
                np.testing.assert_allclose(scaled[name],p*.013+[12.,22.,-3.],atol=1.e-7)
            outside = abs(self.parts['Skin'][:,0])>60.
            np.testing.assert_array_equal(posed['Skin'][outside],self.parts['Skin'][outside])
        for name,p in self.rig.sample({}).items():
            np.testing.assert_array_equal(p,self.parts[name])

    def test_diagonal_gaze_preserves_clearance_after_linear_export(self):
        from cinematic_rig import _depth
        for side in ('Left','Right'):
            grid = self.parts[side+' eye'].reshape(23,73,3)
            for layer in (' iris',' pupil'):
                p = self.parts[side+layer]
                p[:,:2] = .72*p[:,:2]+.28*np.mean(p[:,:2],axis=0)
                d,_ = _depth(grid,p[:,0],p[:,1])
                # A raised outer annulus makes the independent target
                # deltas too negative when added along both gaze axes.
                p[:,2] = d + np.linspace(.18,.91,len(p))
        rig = FaceCoordinates(self.parts)
        for sx,sy in [(1.,1.),(-1.,1.),(1.,-1.),(-1.,-1.)]:
            a,b = rig.sample({'gazeX':sx}),rig.sample({'gazeY':sy})
            for x,y in ((1.,1.),(.5,.75)):
                pose = rig.sample({'gazeX':x*sx,'gazeY':y*sy})
                for side in ('Left','Right'):
                    grid = self.parts[side+' eye'].reshape(23,73,3)
                    for layer in (' iris',' pupil'):
                        name = side+layer
                        p = self.parts[name]
                        result = p+x*(a[name]-p)+y*(b[name]-p)
                        np.testing.assert_allclose(pose[name],result,atol=1.e-7)
                        depth,hidden = _depth(grid,result[:,0],result[:,1])
                        self.assertGreater(np.min((result[:,2]-depth)[hidden<.001]),.04)

    def test_brow_motion_leaves_lash_bed_seated(self):
        lifted = self.rig.sample({'browLeft':1.,'browRight':.55})
        for side in ('Left','Right'):
            name = side+' lid margins'
            delta = (lifted[name]-self.parts[name]).reshape(12,146,3)
            np.testing.assert_allclose(delta[:3],0.,atol=1.e-8)
            self.assertGreater(delta[-1,:,1].max(),.5)
            np.testing.assert_allclose(lifted[side+' eyelashes'],self.parts[side+' eyelashes'])

    def test_gaze_and_lip_anchors(self):
        gaze = self.rig.sample({'gazeX':-1.,'gazeY':.8})
        for key in ('Right iris','Left pupil'):
            np.testing.assert_allclose((gaze[key]-self.parts[key]).mean(axis=0)[:2],[-2.65,1.12])
        np.testing.assert_allclose(self.rig.contact[1],-68.,atol=1.)
        lip = self.parts['Skin']
        corner = np.argmin(abs(lip[:,0]-24.)+abs(lip[:,1]+68.))
        chin = np.argmin(abs(lip[:,0])+abs(lip[:,1]+95.))
        self.assertGreater(self.rig.sample({'smile':1.})['Skin'][corner,1]-lip[corner,1],4.)
        self.assertLess(self.rig.sample({'jawOpen':1.})['Skin'][chin,1]-lip[chin,1],-5.)
        self.assertLess(self.rig.sample({'pucker':1.})['Skin'][corner,0],lip[corner,0]-1.)

    def test_invalid_pose_and_correspondence(self):
        for pose in ({'blinkLeft':np.nan},{'gazeY':float('inf')},{'unknown':1.},{'smile':'1'}):
            with self.assertRaises(ValueError):
                self.rig.sample(pose)
        self.parts['Left eye'] = self.parts['Left eye'][::-1]
        with self.assertRaises(ValueError):
            FaceCoordinates(self.parts)

    def test_physical_lip_split_uv_seams_and_mandible(self):
        src = folded_lips()
        snapshots = [a.copy() for a in src]
        skin = open_lips(*src,center=(0.,0.,0.),scale=1.)
        lining = skin['lining']
        self.assertGreater(len(skin['positions']),len(src[0]))
        np.testing.assert_array_equal(skin['uv'][skin['triangles']],src[2][src[3]])
        for before,after in zip(snapshots,src):
            np.testing.assert_array_equal(after,before)
        for m in (skin,lining):
            np.testing.assert_allclose(np.linalg.norm(m['normals'],axis=1),1.)
        upper = np.array([[-4.,-73.5,14.],[4.,-73.5,14.],[3.,-68.,12.]])
        lower = upper-[0.,1.2,2.]
        self.parts.update({'Skin':skin['positions'], 'Lip lining':lining['positions'],
                           'Upper teeth':upper,'Lower teeth':lower,'Lower gums':lower-2.,
                           'Tongue':lower-9.,'Oral cavity':np.vstack([upper,lower-6.])})
        rig = FaceCoordinates(self.parts)
        for pose,opening in [({},0.),({'smile':1.},3.),({'jawOpen':1.},16.),
                             ({'jawOpen':.6,'smile':.4,'pucker':.3},10.)]:
            result = rig.sample(pose)
            np.testing.assert_array_equal(result['Upper teeth'],upper)
            p = result['Lower teeth']
            # Distinct vertices of the lower dental arch travel together.
            np.testing.assert_allclose(np.linalg.norm(p-p[0],axis=1),
                                       np.linalg.norm(lower-lower[0],axis=1),atol=1.e-10)
            self.assertEqual(p[0,1]<lower[0,1],bool(pose.get('jawOpen')))
            rims = result['Lip lining'].reshape(2,7,-1,3)[:,0]
            seam = set(map(tuple,result['Skin']))
            for v in rims.reshape(-1,3):
                self.assertIn(tuple(v),seam)
            tip = rims[:,rims.shape[1]//2]
            gap = tip[0,1]-tip[1,1]
            if not pose:
                self.assertLess(gap,.05)
                wet = result['Lip lining'].reshape(2,7,-1,3)[:,1]
                self.assertLess((wet[0,1:-1,1]-wet[1,1:-1,1]).max(),0.)
            else:
                self.assertGreater(gap,opening)
                wet = result['Lip lining'].reshape(2,7,-1,3)[:,1]
                self.assertGreater(wet[0,len(wet[0])//2,1]-wet[1,len(wet[1])//2,1],opening-.2)
                # No triangles connect the two lips through the aperture.
                for layer,part in [('Skin',skin),('Lip lining',lining)]:
                    tri = result[layer][part['triangles']]
                    central = tri[np.max(abs(tri[:,:,0]),axis=1)<4.]
                    self.assertFalse(np.any((central[:,:,1].min(1)<tip[:,1].mean()) &
                                            (central[:,:,1].max(1)>tip[:,1].mean())))

    def test_do_not_cut_an_unfitted_surface(self):
        src = folded_lips()
        with self.assertRaises(ValueError):
            open_lips(*src,center=(0.,15.,0.),scale=1.)

    def test_glb_preserves_geometry_and_exports_position_and_normal_targets(self):
        with tempfile.TemporaryDirectory() as folder:
            source,out = Path(folder)/'in.glb',Path(folder)/'rig.glb'
            original,blob = fixture(source,self.parts)
            controls = export_rigged_glb(source,out)
            self.assertEqual(set(controls),set(CONTROLS)|{'gazeXNeg','gazeYNeg'})
            self.assertTrue(all(controls.values()))
            result = out.read_bytes()
            size,length = struct.unpack_from('<II',result,8)
            self.assertEqual(size,len(result))
            doc = json.loads(result[20:20+length])
            data = result[28+length:]
            self.assertEqual(blob,data[:len(blob)])
            for key in ('nodes','materials','scenes'):
                self.assertEqual(original[key],doc[key])
            for old,new in zip(original['meshes'],doc['meshes'],strict=True):
                src = old['primitives'][0]
                dst = new['primitives'][0]
                self.assertEqual(src['attributes'],dst['attributes'])
                self.assertEqual(src['indices'],dst['indices'])
                for target in dst.get('targets',[]):
                    self.assertEqual(set(target),{'POSITION','NORMAL'})
                    for idx in target.values():
                        attr = doc['accessors'][idx]
                        view = doc['bufferViews'][attr['bufferView']]
                        xyz = np.frombuffer(data,'<f4',attr['count']*3,view['byteOffset'])
                        self.assertTrue(np.isfinite(xyz).all())
            with self.assertRaises(FileExistsError):
                export_rigged_glb(source,out)


if __name__ == '__main__':
    unittest.main()
