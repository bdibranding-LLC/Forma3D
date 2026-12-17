"""Read a centered preview skin to fit 3D hair roots."""
import json
import struct
import numpy as np

SCALE = 20  # 50 micron sampling


def surface(data, name, x_radius, height):
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20+size])

    def read(index, components):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        start = 28+size+view.get('byteOffset', 0)+a.get('byteOffset', 0)
        dtype = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        return np.frombuffer(data, dtype=dtype, offset=start,
                             count=components*a['count']).reshape(-1, components)

    node = next(n for n in doc['nodes'] if n['name'] == name)
    mesh = doc['meshes'][node['mesh']]['primitives'][0]
    points = read(mesh['attributes']['POSITION'], 3).astype(float)*1000
    faces = read(mesh['indices'], 1).reshape(-1, 3)
    # Keep the front surface under an orthographic camera, in millimeters.
    depth = np.zeros((40*SCALE+1, 2*x_radius*SCALE+1))
    for ids in faces:
        if not (height-10 < points[ids[0], 1] < height+53 and points[ids[0], 2] > 30):
            continue
        a, b, c = points[ids]
        x, y = a[:2]
        u, h = b[:2]-a[:2]
        w, g = c[:2]-a[:2]
        det = u*g-w*h
        if abs(det) < .0001:
            continue
        bounds = (points[ids, :2]-[-x_radius, height])*SCALE
        i, j = np.maximum(0, np.floor(bounds.min(0))).astype(int)
        m, n = np.minimum(depth.shape[::-1], np.ceil(bounds.max(0))+1).astype(int)
        if m <= i or n <= j:
            continue
        xx = np.arange(i, m)[None, :]/SCALE-x_radius-x
        yy = np.arange(j, n)[:, None]/SCALE+height-y
        f, r = (xx*g-yy*w)/det, (yy*u-xx*h)/det
        z = depth[j:n, i:m]
        d = a[2]+(b[2]-a[2])*f+(c[2]-a[2])*r
        hit = (f >= -1e-7) & (r >= -1e-7) & (f+r <= 1.0000001) & (d > z)
        z[hit] = d[hit]
    return depth
