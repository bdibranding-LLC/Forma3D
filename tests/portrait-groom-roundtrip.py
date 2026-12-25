"""Invoked by portrait-groom.test.mjs using generated, local hairstyles."""
import sys
from pathlib import Path

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from portrait_groom import _extract, export_groom


def roundtrip(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=False)
    hair = bpy.data.objects['Hair']
    assert hair.active_material.get('formaHair') == 'locks-v2'
    bpy.ops.mesh.primitive_cube_add()
    cube = bpy.context.object
    abc = path.with_suffix('.abc')
    scalp, edges, offsets = _extract(hair)
    if path.stem == 'crop':
        # Check the original mesh roots too. Projecting the Alembic root
        # onto the cap could otherwise hide floating locks in the editor.
        anchors = edges[offsets[:-1]].mean(axis=1)
        fringe = anchors[(anchors[:, 2] > 1.73) & (anchors[:, 1] < -.048) & (abs(anchors[:, 0]) < .03)]
        assert len(fringe) > 100
        for pt in fringe:
            nearest, normal, _, _ = scalp.find_nearest(pt)
            assert np.dot(pt - nearest, normal) < .00015
    meta = export_groom(hair, abc)
    assert bpy.context.selected_objects == [cube] and bpy.context.object == cube
    assert meta['locks'] == len(offsets) - 1
    assert meta['strands'] > meta['locks'] and meta['units'] == 'cm'
    try:
        export_groom(hair, abc)
        raise AssertionError('Existing output must be protected')
    except FileExistsError:
        pass
    try:
        export_groom(cube, path.with_suffix('.invalid.abc'))
        raise AssertionError('Expected rejection of non-Portrait mesh')
    except ValueError:
        pass
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.alembic_import(filepath=str(abc), as_background_job=False)
    (obj,) = bpy.context.scene.objects
    assert obj.type == 'CURVES' and obj.matrix_world.is_identity
    curves = obj.data
    assert len(curves.curves) == meta['strands'] and len(curves.points) == meta['points']
    p = np.empty(len(curves.points) * 3, dtype=np.float32)
    r = np.empty(len(curves.points), dtype=np.float32)
    offsets = np.empty(len(curves.curves) + 1, dtype=np.int32)
    curves.attributes['position'].data.foreach_get('vector', p)
    curves.attributes['radius'].data.foreach_get('value', r)
    curves.curve_offset_data.foreach_get('value', offsets)
    # Reconstruct raw Alembic cm from the Blender Y-up reader, then check
    # their placement against the same FBX root cap in Blender metres.
    xyz = p.reshape(-1, 3)[:, [0, 2, 1]] * [1, 1, -1]
    assert np.isfinite(xyz).all() and 150 < xyz[:, 2].max() < 190
    roots = xyz[offsets[:-1]] * [.01, -.01, .01]
    assert all(scalp.find_nearest(pt)[3] < 1e-6 for pt in roots)
    if path.stem == 'crop':
        # The first point pair of a tapered ribbon is much narrower than
        # the lock. Check that fibres within a lock come from distinct
        # follicles and stagger their ends after the Alembic round-trip.
        widths = np.linalg.norm(edges[:, 1] - edges[:, 0], axis=1).reshape(-1, 5).max(axis=1)
        counts = np.ceil(widths / .00015).astype(int)
        last = counts.cumsum() - 1
        broad = counts > 5
        ends = xyz[offsets[1:] - 1] * [.01, -.01, .01]
        for points in [roots, ends]:
            span = np.linalg.norm(points[last] - points[last - counts + 1], axis=1)
            assert np.median(span[broad]) > .00019
    assert (r > 0).all() and (r < .005).all()
    if path.stem != 'bob':
        forehead = (abs(roots[:, 0]) < .018) & (roots[:, 1] < -.055) & (roots[:, 2] < 1.725)
        # Radius in cm. Reimport must retain irregular fine hairline fibres
        # as well as full-width locks over the rest of the scalp.
        base = r[offsets[:-1]]
        assert (base[forehead] < .0028).sum() >= 10, path
        assert (base > .0035).any(), path
    assert (r[offsets[1:] - 1] < .2 * r[offsets[:-1]]).all()
    print('GROOM OK', path, meta)


for name in sys.argv[sys.argv.index('--') + 1:]:
    roundtrip(Path(name))
