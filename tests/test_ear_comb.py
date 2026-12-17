"""Run with Blender's bundled Python and NumPy."""
from pathlib import Path
import sys
import unittest
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'worker'))
from ear_comb import Comb, pivot, envelope


class TestEarComb(unittest.TestCase):
    def setUp(self):
        self.box = [(np.array([.071,-.004,1.610]),np.array([.076,.004,1.616]))]

    def test_long_segments_and_root(self):
        # Neither endpoint is in the obstacle. The two strands are separate.
        p=np.array([[.073,0,1.640],[.073,0,1.622],[.073,0,1.606],[.073,0,1.597],
                    [.073,.032,1.615],[.073,.032,1.601]],'f4')
        original=p.copy()
        c=Comb(p,np.full(6,.00005,'f4'),[],np.array([0,4,6]))
        dx=c.fit(self.box,1)
        self.assertTrue(np.all((p[:,0]+dx)[1:3]>.076))
        self.assertEqual(dx[0],0.)
        self.assertFalse(dx[4:].any())
        self.assertTrue(np.array_equal(p,original))
        self.assertIsNone(c.fit([(self.box[0][0]+1,self.box[0][1]+1)],1))

    def test_tuck_keeps_center_fixed_and_identifies_only_grazing_root(self):
        points=np.array([[.07097,0,1.613],[.073,0,1.614],[.074,0,1.619],
                         [.060,0,1.613],[.069,0,1.613],[.074,0,1.614]],'f4')
        for sign in (1,-1):
            p=points.copy()
            p[:,0]*=sign
            bounds=np.array(self.box)
            bounds[:,:,0]*=sign
            comb=Comb(p,np.full(6,.00005,'f4'),[],np.array([0,3,6]))
            dx=comb.fit(np.sort(bounds,axis=1),sign)
            self.assertFalse(dx[[0,3]].any())
            self.assertLess((p[1,0]+dx[1])*sign,.071)
            self.assertEqual(comb.taper.tolist(),[0])

    def test_pivot_intermediate_positions_are_bounded(self):
        xyz=np.array([[.003,.004,0],[-.002,.004,0],[0,-.002,-.052]])
        for side in (1,-1):
            axis,angle,chest=pivot(dict(site='lobe',style='cross',size=24,drop=28),side,np.eye(4))
            self.assertAlmostEqual(np.degrees(angle),22.)
            self.assertAlmostEqual(np.degrees(chest),18.)
            [(lo,hi)]=envelope(xyz,np.array([[0,1,2]]),np.eye(4),axis,angle)
            for t in np.linspace(0,angle,81):
                p=xyz*np.cos(t)+np.cross(axis,xyz)*np.sin(t)+(xyz@axis)[:,None]*axis*(1.-np.cos(t))
                self.assertTrue((p>=lo).all() and (p<=hi).all())


if __name__=='__main__':
    unittest.main()
