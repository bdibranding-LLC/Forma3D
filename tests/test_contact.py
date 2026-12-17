r"""Run with Blender's bundled Python after compiling tools/*_contact.cpp.

From the Forma directory in PowerShell:
    & 'C:\Program Files\Blender Foundation\Blender 5.2\5.2\python\bin\python.exe' -B tests/test_contact.py -v
"""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from strand_contact import StrandTree
from mesh_contact import MeshTree


TRI = np.array([[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]])
IND = np.array([[0, 1, 2]])


def dot(a, b):
    return np.sum(a*b, axis=-1)


def intersects_segments(s, e, triangle):
    # Independent barycentric segment/triangle crossing for generic random
    # inputs with no coplanar or degenerate faces.
    a, b, c = np.moveaxis(triangle, -2, 0)
    u, v, w = b-a, c-a, s-a
    h = np.cross(e-s, v)
    inverse = 1 / dot(u, h)
    r = inverse*dot(w, h)
    q = np.cross(w, u)
    l = inverse*dot(e-s, q)
    t = inverse*dot(v, q)
    return (r >= 0) & (l >= 0) & (r+l <= 1) & (t >= 0) & (t <= 1)


def reference_strands(p, r, tri):
    # Minimize distance to a closed triangle minus affine radius via a
    # convex scalar search. This avoids reusing any swept-feature logic.
    n = np.cross(tri[1]-tri[0], tri[2]-tri[0])
    n /= np.linalg.norm(n)

    def clearance(t):
        x = p[:, 0] + t[:, None]*(p[:, 1]-p[:, 0])
        outside = np.zeros(len(x), bool)
        edge_dist = np.full(len(x), np.inf)
        for i, a in enumerate(tri):
            edge = tri[(i+1) % 3]-a
            outside |= dot(np.cross(edge, x-a), n) < 0
            along = np.clip(dot(x-a, edge)/dot(edge, edge), 0, 1)
            d = np.linalg.norm(x-a-along[:, None]*edge, axis=1)
            edge_dist = np.minimum(edge_dist, d)
        dist = np.where(outside, edge_dist, np.abs(dot(x-tri[0], n)))
        return dist - (r[:, 0]+t*(r[:, 1]-r[:, 0]))

    lo, hi = np.zeros(len(p)), np.ones(len(p))
    for _ in range(56):
        a, b = (2*lo+hi)/3, (lo+2*hi)/3
        left = clearance(a) <= clearance(b)
        lo, hi = np.where(left, lo, a), np.where(left, b, hi)
    return np.flatnonzero(clearance((lo+hi)/2) <= 0)*2


class ContactTests(unittest.TestCase):
    def test_real_thickness_and_indices(self):
        p = np.array([
            [[.25, .25, 1], [.25, .25, -1]],       # through face
            [[.25, -.25, .1], [.25, .25, .1]],      # grazing inside
            [[-.05, .25, .2], [-.05, .25, -.2]],    # outside edge
            [[-.05, -.05, .2], [-.05, -.05, -.2]],  # outside vertex
            [[-.09, -.09, .2], [-.09, -.09, -.2]],  # misses vertex
            [[.25, .25, .2], [.25, .25, .2]],       # zero length
            [[0, -1, .1], [0, .25, .1]],            # radius shrinks before reaching edge
        ])
        radii = np.array([[0, 0], [.11, .11], [.1, .1], [.1, .1], [.1, .1], [.1, .25], [.25, 0]])
        tree = StrandTree(p.reshape(-1, 3), np.arange(0, len(p)*2+1, 2), radii.ravel())
        self.assertEqual(tree.hits(TRI, np.tile(IND, (3, 1))).tolist(), [0, 2, 4, 6, 10])
        self.assertEqual(tree.hits(TRI, IND, first=True).shape, (1,))
        self.assertEqual(StrandTree(p[0], [0, 1, 2], 0.).hits(TRI, IND).size, 0)

    def test_zero_radius_coplanar_crossing(self):
        rng = np.random.default_rng(0)
        a = rng.uniform([-.8, .01, 0], [-.001, .25, 0], (5000, 3))
        b = rng.uniform([1.01, .01, 0], [1.9, .25, 0], (5000, 3))
        p = np.stack([a, b], axis=1).reshape(-1, 3)
        tree = StrandTree(p, np.arange(0, len(p)+1, 2), 0)
        np.testing.assert_array_equal(tree.hits(TRI, IND), np.arange(0, len(p), 2))

    def test_local_transforms(self):
        offset = np.eye(4)
        offset[2, 3] = -3
        s = StrandTree([[.2, .2, -1], [.2, .2, 1]], [0, 2], 0)
        t = MeshTree(TRI, IND)
        for obj in (s, t):
            self.assertEqual(len(obj.hits(TRI+[0, 0, 3], IND)), 0)
            self.assertEqual(len(obj.hits(TRI+[0, 0, 3], IND, matrix=offset)), 1)
            self.assertEqual(len(obj.hits(TRI+[0, 0, 3], IND, matrix=offset[:3])), 1)
            self.assertEqual(obj.hits(TRI, IND).dtype, np.dtype(np.int32))
            self.assertEqual(len(obj.hits(TRI, np.empty((0, 3), 'i4'))), 0)

    def test_coplanar_parallel_near_parallel(self):
        tree = MeshTree(TRI, IND)
        for eps in (0., 1.e-10, 1.e-7):
            other = TRI.copy()
            other[:, 2] = [-eps, eps, eps]
            self.assertEqual(tree.hits(other, IND).tolist(), [[0, 0]])
            self.assertEqual(tree.hits(other + [.6, .6, 0], IND).shape, (0, 2))
            self.assertEqual(tree.hits(other + [0, 0, 2*eps+1.e-13], IND).shape, (0, 2))
        self.assertEqual(tree.hits(TRI+[1, 0, 0], IND).tolist(), [[0, 0]])
        self.assertEqual(tree.hits(TRI, np.tile(IND, (3, 1))).shape, (1, 2))
        self.assertEqual(tree.hits(TRI, np.tile(IND, (3, 1)), first=False).shape, (3, 2))

    def test_refit(self):
        rng = np.random.default_rng(7)
        p = rng.normal(size=(300, 3))
        t = np.arange(300).reshape(-1, 3)
        offsets = np.arange(0, 301, 3)
        for create in (lambda v: MeshTree(v, t), lambda v: StrandTree(v, offsets, .1)):
            obj = create(p)
            self.assertTrue(len(obj.hits(TRI, IND)))
            self.assertEqual(len(obj.refit(p+100).hits(TRI, IND)), 0)
            new = rng.normal(size=(300, 3))
            updated = obj.refit(new).hits(TRI, IND, first=False)
            rebuilt = create(new).hits(TRI, IND, first=False)
            self.assertEqual(sorted(updated.tolist()), sorted(rebuilt.tolist()))
            with self.assertRaises(ValueError):
                obj.refit(new[:-1])

    def test_invalid_buffers(self):
        for bad in ([0, 1], [0, 4], [0, -1, 3], [0, 2, 1, 3], [0, 2**32, 3]):
            with self.assertRaises(ValueError):
                StrandTree(TRI, bad, .1)
        with self.assertRaises(ValueError):
            StrandTree(TRI, [0, 3], -1.)
        for obj in (StrandTree(TRI, [0, 3], .1), MeshTree(TRI, IND)):
            for bad in ([[1, 2, 3]], [[0, 1, -1]], [[0, 1, 2**35]], [[0, 1]]):
                with self.assertRaises(ValueError):
                    obj.hits(TRI, bad)
            with self.assertRaises(ValueError):
                obj.hits(TRI, IND, matrix=np.eye(3))

    def test_random_thickness(self):
        rng = np.random.default_rng(228)
        p = rng.normal(size=(1500, 2, 3)).astype('f4')
        r = (rng.random((len(p), 2))*.2).astype('f4')
        tree = StrandTree(p.reshape(-1, 3), np.arange(0, len(p)*2+1, 2), r.ravel())
        for tri in rng.normal(size=(4, 3, 3)).astype('f4'):
            reference = reference_strands(p.astype(float), r.astype(float), tri.astype(float))
            np.testing.assert_array_equal(tree.hits(tri, IND), reference)

    def test_random_triangles(self):
        rng = np.random.default_rng(224)
        a, b = rng.normal(size=(2, 200, 3, 3))
        faces = np.arange(600).reshape(-1, 3)
        tree = MeshTree(a.reshape(-1, 3), faces)
        result = tree.hits(b.reshape(-1, 3), faces, first=False)
        expected = np.zeros((len(a), len(b)), bool)
        for i in range(3):
            expected |= intersects_segments(a[:, None, i-1], a[:, None, i], b)
            expected |= intersects_segments(b[:, None, i-1], b[:, None, i], a).T
        self.assertEqual(len(result), int(expected.sum()))
        self.assertTrue(expected[result[:, 0], result[:, 1]].all())


if __name__ == '__main__':
    unittest.main()
