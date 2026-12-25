"""Read embedded material channels of a single, front-facing static GLB with Blender."""
from pathlib import Path
import hashlib
import json
import struct
import tempfile
import zlib

import numpy as np


class Surface:
    def __init__(self, source, mesh):
        raw = Path(source).read_bytes()
        self.digest = hashlib.sha256(raw).hexdigest()
        magic, version, total, size, kind = struct.unpack_from('<4sIIII', raw)
        if (magic, version, total, kind) != (b'glTF', 2, len(raw), 0x4e4f534a):
            raise ValueError('Expected a GLB 2 file')
        self.doc = doc = json.loads(raw[20:20+size])
        count, kind = struct.unpack_from('<II', raw, 20+size)
        if kind != 0x004e4942 or size+28+count != total or len(doc['buffers']) != 1:
            raise ValueError('Expected one embedded buffer')
        self.data = memoryview(raw)[size+28:]
        if doc.get('animations') or doc.get('skins') or 'uri' in doc['buffers'][0]:
            raise ValueError('Use an unrigged, self-contained static mesh')
        if isinstance(mesh, str):
            mesh, = [i for i, m in enumerate(doc['meshes']) if m.get('name') == mesh]
        self.mesh = mesh
        prim, = doc['meshes'][mesh]['primitives']
        if prim.get('mode', 4) != 4 or 'targets' in prim:
            raise ValueError('Use a single triangle primitive without morphs')
        self.xyz = self.attribute(prim['attributes']['POSITION'], 'VEC3')
        self.uv = self.attribute(prim['attributes']['TEXCOORD_0'], 'VEC2')
        self.faces = self.attribute(prim['indices'], 'SCALAR').reshape(-1, 3)
        if len(self.xyz) != len(self.uv) or self.faces.max() >= len(self.xyz):
            raise ValueError('Invalid UV or position indices')
        mat = doc['materials'][prim['material']]
        pbr = mat['pbrMetallicRoughness']
        self.views = {}
        for key, tex in [('color', pbr['baseColorTexture']), ('normal', mat['normalTexture']),
                         ('orm', pbr['metallicRoughnessTexture'])]:
            if tex.get('texCoord', 0) or tex.get('extensions'):
                raise ValueError('Expected untransformed UV0')
            im = doc['images'][doc['textures'][tex['index']]['source']]
            if im['mimeType'] not in ('image/jpeg', 'image/png'):
                raise ValueError('Expected embedded JPEG or PNG')
            self.views[key] = im['bufferView']
        if len(set(self.views.values())) != 3:
            raise ValueError('Use three distinct PBR maps')

    def attribute(self, index, kind):
        a = self.doc['accessors'][index]
        v = self.doc['bufferViews'][a['bufferView']]
        if a['type'] != kind or 'sparse' in a or a.get('normalized'):
            raise ValueError('Unexpected attribute format')
        dt = np.dtype(({5121:'u1', 5123:'<u2', 5125:'<u4'} if kind == 'SCALAR'
                       else {5126:'<f4'})[a['componentType']])
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[kind]
        ret = np.ndarray((a['count'], n), dt, buffer=self.view(a['bufferView']),
                         offset=a.get('byteOffset', 0), strides=(v.get('byteStride', n*dt.itemsize), dt.itemsize))
        if not np.isfinite(ret).all():
            raise ValueError('Non-finite data')
        return ret

    def view(self, index):
        v = self.doc['bufferViews'][index]
        start = v.get('byteOffset', 0)
        return self.data[start:start+v['byteLength']]

    def read_map(self, key, scratch):
        import bpy
        data = self.view(self.views[key])
        suffix = '.png' if data[0] == 137 else '.jpg'
        with tempfile.TemporaryDirectory(dir=scratch) as folder:
            file = Path(folder)/('pixels'+suffix)
            file.write_bytes(data)
            im = bpy.data.images.load(str(file), check_existing=False)
            try:
                # Sample encoded sRGB values and raw linear data channels alike.
                im.colorspace_settings.name = 'Non-Color'
                width, height = im.size
                if not 0 < width*height <= 8192**2 or im.channels != 4:
                    raise ValueError('Map must decode to RGBA and be at most 64 Mi pixels')
                a = np.empty((height, width, 4), 'f4')
                im.pixels.foreach_get(a.ravel())
                # Convert Blender's bottom-up rows back to the GLB pixel origin.
                return (a[::-1]*255+.5).astype('u1')
            finally:
                bpy.data.images.remove(im)

    def bake(self, output, maps):
        # Change embedded texture storage only. Keep every mesh buffer as received.
        if maps.keys() != self.views.keys():
            raise ValueError('Expected one color, normal and packed map')
        replacements = {self.views[k]: encode_png(v) for k, v in maps.items()}
        doc = dict(self.doc)
        doc['images'] = [dict(im, mimeType='image/png') if im.get('bufferView') in replacements else im
                         for im in self.doc['images']]
        doc['bufferViews'] = []
        data = bytearray()
        for i, v in enumerate(self.doc['bufferViews']):
            chunk = replacements.get(i, self.view(i))
            doc['bufferViews'].append(dict(v, byteOffset=len(data), byteLength=len(chunk)))
            data.extend(chunk)
            data.extend(bytes(-len(data) % 4))
        doc['buffers'] = [dict(doc['buffers'][0], byteLength=len(data))]
        js = json.dumps(doc, separators=(',', ':'), allow_nan=False).encode()
        js += b' '*(-len(js) % 4)
        with Path(output).open('xb') as f:
            f.write(struct.pack('<4sIIII', b'glTF', 2, len(data)+len(js)+28, len(js), 0x4e4f534a))
            f.write(js)
            f.write(struct.pack('<II', len(data), 0x004e4942))
            f.write(data)


def encode_png(a):
    if a.dtype != np.uint8 or a.shape[-1] != 4:
        raise ValueError('Expected RGBA8')
    def chunk(k, b):
        return struct.pack('>I', len(b))+k+b+struct.pack('>I', zlib.crc32(k+b))
    h,w,_ = a.shape
    alpha = np.any(a[:,:,3] != 255)
    raw = np.ascontiguousarray(a[:,:,:4 if alpha else 3])
    # Sub filter, one byte per channel.
    raw = raw.copy()
    raw[:,1:] -= raw[:,:-1]
    rows = np.ones((h,1+raw.shape[2]*w), 'u1')
    rows[:,1:] = raw.reshape(h,-1)
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,6 if alpha else 2,0,0,0))
            +chunk(b'IDAT',zlib.compress(rows,3))+chunk(b'IEND',b''))
