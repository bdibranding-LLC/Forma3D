"""Local-space, thickness-aware collision queries for Blender curve grooms.

Build the native helper with the MSVC command at the top of strand_contact.cpp.
Use one tree per rigid group of evaluated curves. Refit moved vertices and
rebuild after radius or topology changes. Do not mutate the tree during a query.
Each consecutive segment sweeps a sphere with linearly varying
radius. Supply subdivided positions for curves with non-linear interpolation.
"""
import ctypes as ct
from functools import lru_cache
import weakref

import numpy as np

if __package__:
    from .native_helpers import load_helper
else:
    from native_helpers import load_helper


@lru_cache(maxsize=1)
def _library():
    lib = load_helper('strand_contact_refit.dll')
    ptr, num = ct.c_void_p, ct.c_int32
    lib.strand_tree.argtypes = [ptr, ptr, ptr, num]
    lib.strand_tree.restype = ptr
    lib.strand_refit.argtypes = [ptr, ptr, num]
    lib.strand_refit.restype = num
    lib.strand_hits.argtypes = [ptr, ptr, num, ptr, num, ptr, num, ptr]
    lib.strand_hits.restype = num
    lib.strand_free.argtypes = [ptr]
    lib.strand_free.restype = None
    return lib


def _coords(points):
    array = np.require(points, dtype='f4', requirements=['C', 'A'])
    if (array.ndim != 2 or array.shape[1] != 3 or len(array) >= 2**31
            or not np.isfinite(array).all()):
        raise ValueError('Expected finite N x 3 positions.')
    return array


def _indices(values, limit):
    arr = np.asarray(values)
    if arr.dtype.kind not in 'iu' or (arr.size and (arr.min() < 0 or arr.max() > limit)):
        raise ValueError('Expected integer indices within point array bounds.')
    return np.require(arr, dtype='i4', requirements=['C', 'A'])


class StrandTree:
    """Snapshot of local points, curve offsets including sentinel, radii."""

    def __init__(self, points, offsets, radii):
        p = _coords(points)
        i = _indices(offsets, len(p))
        if (i.ndim != 1 or not 1 <= len(i) < 2**31 or i[0] != 0 or i[-1] != len(p)
                or np.any(i[1:] < i[:-1])):
            raise ValueError('Expected nondecreasing offsets from zero through point count.')
        r = np.require(radii, dtype='f4', requirements=['C', 'A'])
        if r.ndim == 0:
            r = np.full(len(p), r, dtype='f4')
        if r.shape != (len(p),) or not np.isfinite(r).all() or (r < 0).any():
            raise ValueError('Expected a nonnegative radius per point.')
        self._size = len(p)
        self._lib = _library()
        self._tree = self._lib.strand_tree(p.ctypes.data, i.ctypes.data, r.ctypes.data, len(i)-1)
        if not self._tree:
            raise MemoryError('Could not build strand tree.')
        weakref.finalize(self, self._lib.strand_free, self._tree)

    def refit(self, vertices):
        """Update all positions in place. Topology and radii stay unchanged."""
        v = _coords(vertices)
        if not self._lib.strand_refit(self._tree, v.ctypes.data, len(v)):
            raise ValueError('Expected finite positions with unchanged point count.')
        return self

    def hits(self, vertices, triangles, *, matrix=None, first=False):
        """Return sorted unique indices of contacting segment start points.

        Optional 3x4 or 4x4 matrix transforms vertices into the tree's space.
        With first=True return at most one hit in traversal order.
        """
        v = _coords(vertices)
        t = _indices(triangles, len(v)-1)
        if t.ndim != 2 or t.shape[1] != 3 or len(t) >= 2**31:
            raise ValueError('Expected T x 3 triangles.')
        transform = None
        if matrix is not None:
            m = np.require(matrix, dtype='f8', requirements=['C', 'A'])
            if m.shape not in ((3, 4), (4, 4)) or not np.isfinite(m).all():
                raise ValueError('Expected a finite affine matrix.')
            transform = m.ctypes.data
        out = np.empty(1 if first else self._size, 'i4')
        count = self._lib.strand_hits(self._tree, v.ctypes.data, len(v), t.ctypes.data, len(t),
                                      transform, int(bool(first)), out.ctypes.data)
        if count < 0:
            raise MemoryError('Could not query strand tree.')
        return out[:count].copy()
