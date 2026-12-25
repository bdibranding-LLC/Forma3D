"""Open a continuous scanned lip seam on an aligned, neutral head.

The contact and depth curves are in the same 62 mm eye frame as FaceCoordinates.
Only a small patch of the front shell is eligible. An unsupported fit is an
error, never a request to cut through an arbitrary surface.
"""
from heapq import heappop, heappush
import numpy as np

STATIONS = [-24., -20., -15., -10., -5., 0., 5., 10., 15., 20., 24.]
CONTACT = [-71.8, -71.15, -71.25, -71.08, -71.42, -71.92, -71.62, -71.23, -71.6, -72.24, -72.5]
DEPTH = [5.75, 7.1, 13., 17., 18.9, 19.8, 19.1, 17.5, 13.75, 7.3, 5.]


def _smooth(t):
    t = np.clip(t, 0., 1.)
    return t*t*(3.-2.*t)


def _trace(v, t):
    """Follow the recessed commissure-to-commissure valley along real edges."""
    x, y, d = v.T
    h = y-np.interp(x, STATIONS, CONTACT)
    z = d-np.interp(x, STATIONS, DEPTH)
    patch = (abs(x)<26.) & (abs(h)<4.) & (abs(z)<7.)
    cost = 1.+1.8*h*h+.62*z*z
    graph, faces = {}, {}
    for k in np.flatnonzero(patch[t].any(axis=1)):
        a, b, c = t[k]
        for i, j, other in ((a,b,c),(b,c,a),(c,a,b)):
            if patch[i] and patch[j]:
                dist = np.linalg.norm(v[i]-v[j])*(cost[i]+cost[j])*.5
                graph.setdefault(i, []).append((j, dist))
                if (i,j) in faces:
                    raise ValueError('Overlapping faces on the lip seam.')
                faces[i,j] = k, other
    start, stop = [np.argmin(cost+4.*(x-at)**2) for at in (-23.25,23.25)]
    queue, visited = [(0.,start,-1)], {}
    while queue:
        dist, i, prev = heappop(queue)
        if i in visited:
            continue
        visited[i] = prev
        if i == stop:
            break
        for j, w in graph.get(i, ()):
            if j not in visited:
                heappush(queue,(dist+w,j,i))
    path = []
    if stop in visited:
        while stop >= 0:
            path.append(stop)
            stop = visited[stop]
    path = np.array(path[::-1],dtype=int)
    if (len(path)<25 or np.min(np.diff(x[path]))<=0 or
            np.ptp(x[path])<43. or abs(h[path]).max()>1. or abs(z[path]).max()>2.6):
        raise ValueError('Cannot resolve a continuous, aligned lip contact.')
    return path, faces, graph


def _split(v, t, path, faces, graph):
    # Traverse the two triangle fans around each contact vertex. The graph
    # is welded for this traversal only. Each UV island keeps its own indices.
    lower = np.zeros_like(t,dtype=bool)
    side = np.zeros(len(v))
    boundary = set(path)
    frontier = []
    for a,b,c in zip(path,path[1:],path[2:]):
        for sign,i,last in ((-1,a,c),(1,c,a)):
            seen = set()
            while i != last:
                if i in seen or (b,i) not in faces:
                    raise ValueError('Open or non-manifold triangles at the lip contact.')
                seen.add(i)
                k,i = faces[b,i]
                if sign < 0:
                    lower[k,t[k]==b] = True
                if i != last and i not in boundary:
                    if side[i] == -sign:
                        raise ValueError('The lips are already split or folded together.')
                    side[i] = sign
                    frontier.append(i)
    # Carry the classification into rolled-under tissue where height alone
    # would label points from the upper lip as part of the lower jaw.
    for i in frontier:
        for j,_ in graph.get(i, ()):
            if not side[j] and j not in boundary and abs(v[j,0])<22.8:
                side[j] = side[i]
                frontier.append(j)
    return lower, side


def _normals(p, t):
    a, b, c = p[t].transpose(1,0,2)
    n = np.zeros_like(p)
    w = np.cross(b-a,c-a)
    for axis in t.T:
        np.add.at(n,axis,w)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1.e-15)


def _lining(upper,lower):
    """Two wet lips curl away from contact into the vestibule."""
    n = len(upper)
    strips = []
    triangles = []
    for sign, rim in ((1,upper),(-1,lower)):
        base = len(strips)*n
        # The second row just overlaps its opposing lip in neutral. Keeping
        # this contact behind the textured rim avoids a visible hard seam.
        for j, (back,rise) in enumerate(((0.,0.),(.47,-.036),(1.,.08),
                                          (1.7,.4),(2.4,1.1),(3.,2.2),(3.45,4.2))):
            row = rim.copy()
            row[:,2] -= back
            row[:,1] += sign*rise*_smooth((23.-abs(row[:,0]))/2.5)
            strips.append(row)
            if j:
                i = np.arange(n-1)+base+(j-1)*n
                pair = np.vstack([np.column_stack([i,i+n,i+1]),np.column_stack([i+1,i+n,i+n+1])])
                triangles.append(pair if sign==1 else pair[:,::-1])
    return np.vstack(strips), np.vstack(triangles)


def open_lips(positions,normals,uv,triangles, *,
              center=(-.000957,.16178868,.49742021),scale=187.46018058354312):
    """Return a split textured shell and separate untextured Lip lining.

    Arrays are in glTF axes. Supply the midpoint of the two irises and the
    conversion factor to 62 mm interocular distance for another alignment.
    The input arrays and all original texture coordinates are preserved.
    """
    src = np.asarray(positions,dtype=float)
    normals,uv,t = map(np.asarray,(normals,uv,triangles))
    if (src.ndim!=2 or src.shape[1]!=3 or normals.shape!=src.shape or
            uv.shape!=(len(src),2) or t.ndim!=2 or t.shape[1]!=3 or
            t.dtype.kind not in 'iu' or not len(t) or t.min()<0 or t.max()>=len(src) or
            not np.isfinite(src).all() or not np.isfinite(scale) or scale<=0):
        raise ValueError('Expected a finite triangulated skin mesh and calibration.')
    p = (src-center)*scale
    v, ids = np.unique(p,axis=0,return_inverse=True)
    welded = ids[t]
    path, faces, graph = _trace(v,welded)
    lower, side = _split(v,welded,path,faces,graph)
    # Each source corner is duplicated only if used on both sides of the cut.
    indexes, inverse = np.unique(t.astype(np.int64)+lower*len(p),return_inverse=True)
    t = inverse.reshape(-1,3)
    order = indexes%len(p)
    pi = ids[order]
    new = p[order].copy()
    x,y,d = new.T
    h = y-np.interp(x,STATIONS,CONTACT)
    depth = d-np.interp(x,STATIONS,DEPTH)
    region = _smooth((28.-abs(x))/7.)*_smooth((d+5.)/9.)
    seam = np.isin(pi,path)
    # Soften the upper roll at the centre, leaving two small Cupid's peaks.
    peaks = np.exp(-((abs(x)-5.5)/3.3)**2)
    roll = np.exp(-((h-7.6)/5.4)**2)*_smooth(h/3.)*region
    y -= (.91-.57*peaks+.56*np.exp(-(x/3.3)**2))*roll
    d -= (.67-.35*peaks)*roll
    # Ease the upper and lower contact into the same fitted, curved seam.
    delta = np.interp(x,v[path,0],v[path,1]-np.interp(v[path,0],STATIONS,CONTACT))
    y -= delta*_smooth((2.3-abs(h))/2.)*_smooth((5.-abs(depth))/3.)*region
    sign = side[pi]
    fix = (sign!=0)&(abs(h)<1.2)&(abs(x)<23.)
    line = np.interp(x,STATIONS,CONTACT)
    y[fix] = line[fix]+sign[fix]*np.maximum((y-line)[fix]*sign[fix],.055+.056*abs(depth[fix]))
    width = .017*_smooth((23.-abs(x))/2.5)
    y[seam] = (line+np.where(indexes>=len(p),-width,width))[seam]
    # Both material borders are exactly coincident with the skin, including
    # at the two unsplit corners. The inner wet edge seals the neutral pose.
    lips = []
    for bottom in (False,True):
        rim = np.empty_like(v)
        keep = seam & (((indexes>=len(p))==bottom)|np.isin(pi,path[[0,-1]]))
        rim[pi[keep]] = new[keep]
        lips.append(rim[path])
    lining, lining_t = _lining(*lips)
    # Smooth over duplicated UVs but keep the cut itself discontinuous.
    shared = pi+(indexes>=len(p))*len(v)
    buf = np.zeros((len(v)*2,3))
    buf[shared] = new
    generated = _normals(buf,shared[t])[shared]
    mix = (_smooth((28.-abs(x))/4.)*_smooth((17.-abs(h))/6.)*_smooth((d+2.)/5.))[:,None]
    result = normals[order].copy().astype(float)
    updated = (mix[:,0]>0)&(np.linalg.norm(generated,axis=1)>.9)
    blended = result*(1.-mix)+generated*mix
    result[updated] = blended[updated]/np.maximum(np.linalg.norm(blended[updated],axis=1,keepdims=True),1.e-10)
    return dict(positions=new/scale+center, normals=result, uv=uv[order], triangles=t,
                lining=dict(name='Lip lining',positions=lining/scale+center,
                            normals=_normals(lining,lining_t), triangles=lining_t))
