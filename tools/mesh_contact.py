"""Triangle surface intersections in the tree's local coordinates.

Build the Windows x64 helper using the command in mesh_contact.cpp. Suitable
for repeated queries of rigid meshes. Refit moved vertices or rebuild when
topology changes. Do not mutate the tree during a query.
"""
import ctypes as ct
from functools import lru_cache
import weakref

import numpy as np

if __package__:
    from .native_helpers import load_helper
    from .strand_contact import _indices
else:
    from native_helpers import load_helper
    from strand_contact import _indices


@lru_cache(maxsize=1)
def _library():
    lib = load_helper('mesh_contact_refit.dll')
    ptr, num = ct.c_void_p, ct.c_int32
    lib.mesh_tree.argtypes = [ptr, num, ptr, num]
    lib.mesh_tree.restype = ptr
    lib.mesh_refit.argtypes = [ptr, ptr, num]
    lib.mesh_refit.restype = num
    lib.mesh_hits.argtypes = [ptr, ptr, num, ptr, num, ptr, num, ptr, ptr]
    lib.mesh_hits.restype = ptr
    lib.mesh_release.argtypes = [ptr]
    lib.mesh_release.restype = None
    lib.mesh_free.argtypes = [ptr]
    lib.mesh_free.restype = None
    return lib


def _mesh(vertices, triangles):
    v = np.require(vertices, dtype='f8', requirements=['C', 'A'])
    if v.ndim != 2 or v.shape[1] != 3 or len(v) >= 2**31 or not np.isfinite(v).all():
        raise ValueError('Expected finite N x 3 positions.')
    t = _indices(triangles, len(v)-1)
    if t.ndim != 2 or t.shape[1] != 3 or len(t) >= 2**31:
        raise ValueError('Expected T x 3 triangles.')
    return v, t


class MeshTree:
    """Cache a BVH for a fixed triangle mesh. Includes coplanar contacts."""

    def __init__(self, vertices, triangles):
        v, t = _mesh(vertices, triangles)
        self._lib = _library()
        self._tree = self._lib.mesh_tree(v.ctypes.data, len(v), t.ctypes.data, len(t))
        if not self._tree:
            raise MemoryError('Could not build mesh tree.')
        weakref.finalize(self, self._lib.mesh_free, self._tree)

    def refit(self, vertices):
        """Update all positions in place. Triangle indices stay unchanged."""
        v = np.require(vertices, dtype='f8', requirements=['C', 'A'])
        if (v.ndim != 2 or v.shape[1] != 3 or len(v) >= 2**31
                or not np.isfinite(v).all()
                or not self._lib.mesh_refit(self._tree, v.ctypes.data, len(v))):
            raise ValueError('Expected finite positions with unchanged point count.')
        return self

    def hits(self, vertices, triangles, *, matrix=None, first=True):
        """Return an N x 2 array of (tree triangle ID, query triangle ID).

        Optional 3x4 or 4x4 matrix transforms vertices into the tree's space.
        Pass first=False to collect every intersecting triangle pair.
        """
        v, t = _mesh(vertices, triangles)
        transform = None
        if matrix is not None:
            m = np.require(matrix, dtype='f8', requirements=['C', 'A'])
            if m.shape not in ((3, 4), (4, 4)) or not np.isfinite(m).all():
                raise ValueError('Expected a finite affine matrix.')
            transform = m.ctypes.data
        data, size = ct.POINTER(ct.c_int32)(), ct.c_size_t()
        pairs = self._lib.mesh_hits(self._tree, v.ctypes.data, len(v), t.ctypes.data, len(t),
                                    transform, int(bool(first)), ct.byref(data), ct.byref(size))
        if not pairs:
            raise MemoryError('Could not query mesh tree.')
        try:
            if not size.value:
                return np.empty((0, 2), 'i4')
            return np.ctypeslib.as_array(data, shape=(size.value,)).reshape(-1, 2).copy()
        finally:
            self._lib.mesh_release(pairs)
