"""Full-motion earring tests. Build the helper as described in ear_segments.cpp.

Use one EarCheck per motion archive. Inputs are arrays of unposed, full-density
skull-space points, per-point radii and optional chest weights. The caller
supplies first-knot indices, excluding pairs that span two strands. dx is a
post-drape x displacement applied to each knot. The region query conservatively
keeps segments reaching the requested box on one or more frames.
"""
import ctypes as ct
import weakref
import numpy as np

if __package__:
    from .native_helpers import load_helper
else:
    from native_helpers import load_helper


def _ptr(a):
    return a.ctypes.data if a is not None and a.size else None


def _bounds(vertices,matrices):
    # For each axis find all possible support points. An interval over the
    # matrix rows bounds every point. Evaluate only the candidates exactly.
    bounds=np.empty((2,3))
    p=vertices.astype('f8')
    for k in range(3):
        m=matrices[:,k,:3]
        t=matrices[:,k,3]
        low,high=m.min(0),m.max(0)
        mid=p@((high+low)*.5)
        spread=np.abs(p)@((high-low)*.5)
        lo=mid-spread
        hi=mid+spread
        keep=(lo<=hi.min()+1.e-12)|(hi>=lo.max()-1.e-12)
        v=p[keep]
        bottom,top=np.inf,-np.inf
        for j in range(0,len(v),128):
            x=v[j:j+128]
            values=x[:,0,None]*m[:,0]+x[:,1,None]*m[:,1]+x[:,2,None]*m[:,2]+t
            bottom=min(bottom,values.min())
            top=max(top,values.max())
        bounds[:,k]=(bottom,top)
    return bounds


class EarCheck:
    def __init__(self,data):
        lib=self.lib=load_helper('ear_segments_v2.dll', 'catalog-ear-20261217')
        p,i=ct.c_void_p,ct.c_int32
        lib.ear_build.argtypes=[i,p,p,p,p,i,p,i]
        lib.ear_build.restype=p
        lib.ear_hits.argtypes=[p,p,p,p,p,p,i,p,p]
        lib.ear_hits.restype=i
        lib.ear_free.argtypes=[p]
        lib.ear_free.restype=None
        if np.any(data['sway']):
            raise ValueError('TipFlex is required for a nonzero follow-through action')
        inverse=np.linalg.inv(data['skull'].astype('f8'))
        self.delta=np.ascontiguousarray((inverse @ data['back']-np.eye(4))[:,:3,:])
        self.matrices=inverse[:,None] @ data['ears']
        if not len(inverse) or not np.isfinite(self.matrices).all() or not np.isfinite(self.delta).all():
            raise ValueError('Invalid motion transforms')
        self.geometry=[]
        self.bounds=[]
        self.trees={}
        for index in range(self.matrices.shape[1]):
            xyz=np.ascontiguousarray(data['xyz%d'%index],dtype='f4')
            tri=np.ascontiguousarray(data['tri%d'%index],dtype='i4')
            if (xyz.ndim!=2 or xyz.shape[1]!=3 or not np.isfinite(xyz).all()
                    or tri.ndim!=2 or tri.shape[1]!=3 or tri.min()<0 or tri.max()>=len(xyz)):
                raise ValueError('Invalid earring geometry')
            self.geometry.append((xyz,tri))
            self.bounds.append(_bounds(xyz,self.matrices[:,index,:3]))
        self.bounds=np.array(self.bounds)

    def _tree(self,index):
        if index not in self.trees:
            args=(None,None,None,0,None,0)
            if index is not None:
                if not 0<=index<len(self.geometry):
                    raise IndexError(index)
                vertices,faces=self.geometry[index]
                m=self.matrices[:,index]
                forward=np.ascontiguousarray(m[:,:3,:])
                inverse=np.ascontiguousarray(np.linalg.inv(m)[:,:3,:])
                args=(_ptr(forward),_ptr(inverse),_ptr(vertices),len(vertices),_ptr(faces),len(faces))
            tree=self.lib.ear_build(len(self.delta),_ptr(self.delta),*args)
            if not tree:
                raise MemoryError('Could not build motion tree')
            weakref.finalize(self,self.lib.ear_free,tree)
            self.trees[index]=tree
        return self.trees[index]

    def _query(self,index,points,radius,chest,ids,dx,box):
        indices=np.asarray(ids)
        if not indices.size:
            return np.empty((0,2),'i4')
        if (indices.ndim!=1 or indices.dtype.kind not in 'iu' or indices.min()<0
                or indices.max()>=len(points)-1 or len(points)>=2**31 or len(indices)>=2**31):
            raise ValueError('Invalid segment indices')
        indices=np.ascontiguousarray(indices,dtype='i4')
        xyz=np.ascontiguousarray(points,dtype='f4')
        r=np.ascontiguousarray(radius,dtype='f4')
        c=None if chest is None or not len(chest) else np.ascontiguousarray(chest,dtype='f4')
        d=None if dx is None else np.ascontiguousarray(dx,dtype='f4')
        if xyz.shape!=(len(points),3) or any(a is not None and a.size!=len(points) for a in (r,c,d)):
            raise ValueError('Expected N x 3 knots with matching radius, chest and dx arrays')
        out=np.empty((len(indices),2),'i4')
        count=self.lib.ear_hits(self._tree(index),_ptr(xyz),_ptr(r),_ptr(c),_ptr(d),
                                _ptr(indices),len(indices),_ptr(box),_ptr(out))
        if count<0:
            raise ValueError('Invalid earring query')
        return out[:count].copy()

    def region(self,points,radius,chest,ids,lo,hi,dx=None):
        box=np.array([lo,hi],dtype='f4')
        if box.shape!=(2,3) or not np.isfinite(box).all() or (box[0]>box[1]).any():
            raise ValueError('Expected a finite ordered box')
        return self._query(None,points,radius,chest,ids,dx,box)[:,0].copy()

    def hits(self,index,points,radius,chest,ids,dx=None):
        """Return (segment index, first motion frame index) per contacting segment."""
        return self._query(index,points,radius,chest,ids,dx,None)
