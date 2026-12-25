"""Synthetic two-triangle surface. No studio assets or external Python packages."""
import json
from pathlib import Path
import struct
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from reference_fit import surface_samples, train
from reference_pbr import Surface, encode_png
from reference_apply import bake, raster, synthesize
from reference_occlusion import visibility, occlusion_map
from reference_tile import finish_skin

folder = Path(sys.argv[-1])
corners = [(-16, -16), (16, -16), (16, 16), (-16, 16)]
triangles = [(0, 1, 2), (2, 3, 0)]


def solid(*rgba):
    return np.full((32, 32, 4), rgba, dtype='u1')


def profile():
    mesh = bpy.data.meshes.new('Plane in metres')
    mesh.from_pydata([(x/1000, 0, y/1000) for x, y in corners], [], triangles)
    obj = bpy.data.objects.new('Reference', mesh)
    bpy.context.scene.collection.objects.link(obj)
    uv = mesh.uv_layers.new()
    for loop in mesh.loops:
        x, y = corners[loop.vertex_index]
        uv.data[loop.index].uv = (.5+x/32, .5+y/32)
    cfg = dict(head=obj.name, slot=0, uv=uv.name, resolution=1, origin=[0, 0],
               regions={'test_region': [[-8, 0, 16, 16], [8, 0, 16, 16]]}, maps={})
    first, second = surface_samples(cfg)
    np.testing.assert_allclose(first[2][[0, -1]], [[.5/32, 23.5/32], [15.5/32, 8.5/32]], atol=1e-6)
    np.testing.assert_allclose(second[3][0], [1, 0])
    np.testing.assert_allclose(second[4][0], [0, 1])
    with np.testing.assert_raises_regex(ValueError, 'missing'):
        list(surface_samples(dict(cfg, regions={'outside': [[16, 0, 16, 16]]})))
    # A mirrored UV island reverses tangent X while retaining face-up.
    for loop in uv.data:
        loop.uv.x = 1-loop.uv.x
    mirrored = next(surface_samples(cfg))
    np.testing.assert_allclose(mirrored[3][0], [-1, 0])
    np.testing.assert_allclose(mirrored[4][0], [0, 1])
    for loop in uv.data:
        loop.uv.x = 1-loop.uv.x

    # The right half has more pigment variation and higher roughness.
    maps = dict(color=solid(194, 135, 101, 255), normal=solid(128, 128, 255, 255),
                roughness=solid(13, 106, 34, 255))
    noise = np.random.default_rng(157).integers(-14, 15, size=(32, 16))
    maps['color'][:, 16:, 0] = 194 + noise
    maps['normal'][:, 16:, 0] = 128 - noise
    maps['roughness'][:, 16:, 1] = 149 + noise
    for key, pixels in maps.items():
        path = folder / (key + '.png')
        path.write_bytes(encode_png(pixels))
        image = bpy.data.images.load(str(path))
        image.colorspace_settings.name = 'Non-Color'
        image.pack()
        cfg['maps'][key] = image.name
    report, bank = train(cfg)
    left, right = report['patches'].values()
    assert left['sampleCount'] == right['sampleCount'] == 256
    np.testing.assert_allclose(left['median'][:4], np.array([194, 135, 101, 106])/255, atol=1e-6)
    assert right['detailStd'][0] > .02 > left['detailStd'][0]
    assert right['median'][3] > left['median'][3] + .1
    detail = synthesize(bank, 'test_region_1', right['size'], np.random.default_rng(3))
    np.testing.assert_allclose(detail.mean((0, 1)), 0, atol=1e-6)
    np.testing.assert_allclose(detail[:, :, 4], -2*detail[:, :, 0], atol=1e-5)
    path = folder / 'profile.npz'
    np.savez_compressed(path, metadata=json.dumps(report), **bank)
    return path


def target():
    # In the target GLB, V=0 is the top row. Give packed and alpha channels
    # distinct values so a destructive RGB or opacity replacement is visible.
    vertices = np.array([(x, y, 0) for x, y in corners], '<f4')
    texcoords = np.array([(.5+x/32, .5-y/32) for x, y in corners], '<f4')
    data = bytearray()
    views, accessors = [], []

    def add(chunk):
        views.append(dict(buffer=0, byteOffset=len(data), byteLength=len(chunk)))
        data.extend(chunk)
        data.extend(bytes(-len(data) % 4))

    for values, kind in [(vertices, 'VEC3'), (texcoords, 'VEC2'), (np.array(triangles, '<u2').ravel(), 'SCALAR')]:
        accessors.append(dict(bufferView=len(views), count=len(values), type=kind,
                              componentType=5123 if kind == 'SCALAR' else 5126))
        add(values.tobytes())
    accessors[0].update(min=vertices.min(0).tolist(), max=vertices.max(0).tolist())
    pixels = dict(color=solid(196, 141, 102, 178), normal=solid(128, 128, 255, 255),
                  orm=solid(74, 128, 23, 255))
    pixels['color'][1:3, :, :3] = [27, 29, 30]
    for p in pixels.values():
        add(encode_png(p))
    primitive = dict(attributes=dict(POSITION=0, TEXCOORD_0=1), indices=2, material=0)
    pbr = dict(baseColorTexture=dict(index=0), metallicRoughnessTexture=dict(index=2))
    doc = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0)],
               buffers=[dict(byteLength=len(data))], bufferViews=views, accessors=accessors,
               meshes=[dict(name='Fixture', primitives=[primitive])],
               materials=[dict(pbrMetallicRoughness=pbr, normalTexture=dict(index=1))],
               textures=[dict(source=i) for i in range(3)],
               images=[dict(bufferView=i+3, mimeType='image/png') for i in range(3)])
    text = json.dumps(doc).encode()
    text += b' ' * (-len(text) % 4)
    path = folder / 'source.glb'
    path.write_bytes(struct.pack('<4sIIII', b'glTF', 2, 28+len(text)+len(data), len(text), 0x4e4f534a)
                     + text + struct.pack('<II', len(data), 0x004e4942) + data)
    return path, pixels


def check():
    bank = profile()
    source, before = target()
    variants = [dict(name=name, seed=seed, pigment=1, relief=1, roughness=.05, tint=[1, 0, -1])
                for name, seed in [('One', 19), ('Repeat', 19), ('Another', 21)]]
    cfg = dict(mesh='Fixture', origin=[0, 0, 0], mmPerUnit=1, bounds=[30, -32, 32, -30],
               weights={'test_region': [[0, 0, 30, 30, 1]]}, exclude=[[0, 0, 6, 6]], variants=variants)
    mesh = Surface(source, cfg['mesh'])
    ids, points, frame = raster(mesh, cfg, 32)
    np.testing.assert_array_equal(ids, np.arange(1024))
    np.testing.assert_allclose(points[[0, -1]], [[-15.5, 15.5, 0], [15.5, -15.5, 0]])
    np.testing.assert_allclose(frame[0], np.eye(2))
    # Interpolate additional channels without changing the authored UVs or tangents.
    ids2, extended, basis = raster(mesh, cfg, 32, attributes=mesh.xyz[:,:1])
    np.testing.assert_array_equal(ids2, ids)
    np.testing.assert_array_equal(basis, frame)
    np.testing.assert_allclose(extended[:,3], points[:,0])
    np.testing.assert_array_equal(occlusion_map(mesh,32,rays=12), np.full((32,32),255))
    # A second plane above the surface only occludes rays within the chosen radius.
    p = np.vstack([mesh.xyz,mesh.xyz+[0,0,1]])
    f = np.vstack([mesh.faces,mesh.faces[:,::-1]+4])
    assert np.all(visibility(p,f,8,64) < .95)
    np.testing.assert_array_equal(visibility(p,f,.5,64), np.ones(8))
    tile = folder/'fixture.tile'
    header = json.dumps(dict(version=1,kind='skin',name='Patch',scale=.012,size=8,
                             maps=['color','roughness'])).encode()
    tile.write_bytes(struct.pack('<I',len(header))+header+bytes(range(256)))
    treated = {k:v.copy() for k,v in before.items()}
    assert finish_skin(mesh,treated,tile,cfg) > 0
    assert np.any(treated['color'] != before['color'])
    np.testing.assert_array_equal(treated['orm'][:,:,[0,2,3]],before['orm'][:,:,[0,2,3]])
    np.testing.assert_array_equal(treated['color'][:,:,3],before['color'][:,:,3])
    # Both triangles span the window despite all three vertices lying outside it.
    crossing, _, _ = raster(mesh, dict(cfg, bounds=[8, -32, 32, -30]), 32)
    np.testing.assert_array_equal(crossing, ids)
    with np.testing.assert_raises_regex(ValueError, 'No non-degenerate triangles'):
        raster(mesh, dict(cfg, bounds=[8, -32, 32, 1]), 32)
    config = folder / 'apply.json'
    config.write_text(json.dumps(cfg))
    bake(source, config, bank, folder)
    out = Surface(folder / 'One.glb', 'Fixture')
    assert out.digest == Surface(folder / 'Repeat.glb', 0).digest
    assert out.digest != Surface(folder / 'Another.glb', 0).digest
    stats = json.loads((folder / 'One.json').read_text())
    assert stats['source'] == mesh.digest and 0 < stats['texels'] < 1024
    assert stats['roughnessAfter'] > stats['roughnessBefore']
    assert all(out.view(i) == mesh.view(i) for i in range(3))
    assert Surface(source, 0).digest == mesh.digest
    for key, original in before.items():
        actual = out.read_map(key, folder)
        assert np.any(actual != original), key
        np.testing.assert_array_equal(actual[13:19, 13:19], original[13:19, 13:19])
        np.testing.assert_array_equal(actual[1:3], original[1:3])
        keep = [0, 2, 3] if key == 'orm' else [3]
        np.testing.assert_array_equal(actual[:, :, keep], original[:, :, keep])
    print('REFERENCE SKIN OK', flush=True)


check()
