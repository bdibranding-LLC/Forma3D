"""Bake Brandon's scalp radii in the same metre coordinates as the FHR2 grooms.

Blender 5.2 --background --factory-startup --disable-autoexec --python-exit-code 1
    --python blender/export_hairline_surface.py
"""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

sys.dont_write_bytecode = True
APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / 'blender'))
from export_catalog_hair import align
from export_preview import HEAD, SOURCE, evaluate, point_transform, values

DEST = APP / 'public' / 'hair' / 'scalp.json'
QA = APP / 'qa' / 'scalp'
ORIGIN = [-.005, 1.651, -.007]
STEPS = 2
AZ_MIN, AZ_MAX = -110, 110
POLAR_MIN, POLAR_MAX = 0, 120


def head_surface():
    bpy.ops.wm.open_mainfile(filepath=str(SOURCE), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    matrix = align(scene)
    head = evaluate(scene.objects[HEAD])
    mesh = head.data
    xyz = point_transform(values(mesh.vertices, 'co', 3), np.asarray(head.matrix_world))
    xyz = point_transform(xyz, matrix)
    mesh.calc_loop_triangles()
    triangles = values(mesh.loop_triangles, 'vertices', 3, 'i4')
    # First hit from inside the skull avoids projecting roots onto the outer ear.
    return BVHTree.FromPolygons(xyz.tolist(), triangles.tolist(), all_triangles=True)


def sample(tree, az, polar):
    a, p = np.radians(az), np.radians(polar)
    dirs = np.stack((np.sin(p)*np.sin(a), np.cos(p), np.sin(p)*np.cos(a)), axis=-1)
    start = Vector(ORIGIN)
    radii = [tree.ray_cast(start, Vector(d), .18)[3] for d in dirs.reshape(-1, 3).tolist()]
    return np.array(radii, dtype='f8').reshape(az.shape)


def fill_holes(radii):
    """Interpolate missing scan hits from neighboring samples beyond the hairline."""
    missing = ~np.isfinite(radii)
    for _ in range(50):
        if not missing.any():
            return
        y, x = np.where(missing)
        pad = np.pad(radii, 1, constant_values=np.nan)
        ring = np.array([pad[y+i, x+j] for i, j in [(0, 1), (1, 0), (1, 2), (2, 1)]])
        n = np.isfinite(ring).sum(axis=0)
        valid = n > 0
        radii[y[valid], x[valid]] = np.nansum(ring, axis=0)[valid] / n[valid]
        missing = ~np.isfinite(radii)
    raise ValueError('Head scan does not cover the hairline')


def quality(tree, radii):
    """Compare bilinear interpolation with fresh rays away from grid vertices."""
    random = np.random.default_rng(4807)
    az = random.uniform(AZ_MIN, AZ_MAX, 50000)
    polar = random.uniform(POLAR_MIN, POLAR_MAX, 50000)
    x, y = (az - AZ_MIN)*STEPS, (polar - POLAR_MIN)*STEPS
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    tx, ty = x-i, y-j
    a = radii[j, i]*(1-tx) + radii[j, i+1]*tx
    b = radii[j+1, i]*(1-tx) + radii[j+1, i+1]*tx
    error = np.abs(sample(tree, az, polar) - (a*(1-ty) + b*ty))*1000
    side = np.abs(az)
    sectors = {
        'front': (side <= 45) & (polar >= 10) & (polar <= 80),
        'temples': (side > 45) & (side <= 75) & (polar >= 40) & (polar <= 99),
        'full': np.ones(len(az), dtype=bool),
    }
    result = {}
    for sector, mask in sectors.items():
        peak = np.nanargmax(np.where(mask, error, np.nan))
        e = error[mask]
        result[sector] = dict(
            count=len(e), missed=int(np.isnan(e).sum()),
            medianP95P99MaxMm=np.nanpercentile(e, [50, 95, 99, 100]).round(5).tolist(),
            worstAzPolarDeg=np.round([az[peak], polar[peak]], 2).tolist())
    return result


def main():
    tree = head_surface()
    az, polar = np.meshgrid(np.arange(AZ_MIN*STEPS, AZ_MAX*STEPS+1)/STEPS,
                            np.arange(POLAR_MIN*STEPS, POLAR_MAX*STEPS+1)/STEPS)
    radii = sample(tree, az, polar)
    holes = np.isnan(radii)
    # The head object has openings for two separate eyeballs. Reject any
    # missing data outside those openings, especially around the hairline.
    eye_sockets = (np.abs(az) < 30) & (polar > 90) & (polar < 102)
    if np.any(holes & ~eye_sockets):
        raise ValueError('Missing head surface outside the eye sockets')
    fill_holes(radii)
    radii = radii.round(7)
    QA.mkdir(parents=True, exist_ok=True)
    report = dict(
        origin=ORIGIN, rowsColumns=list(radii.shape), filled=int(holes.sum()),
        missingAzPolarDeg=np.stack((az[holes], polar[holes]), axis=1).tolist(),
        minMaxMm=[float(np.nanmin(radii)*1000), float(np.nanmax(radii)*1000)],
        interpolation=quality(tree, radii))
    print(report['interpolation'])
    (QA / 'surface.json').write_text(json.dumps(report, indent=2), encoding='utf8')
    for sector in ('front', 'temples'):
        stats = report['interpolation'][sector]
        if stats['missed'] or stats['medianP95P99MaxMm'][2] > .1:
            raise ValueError(f'Unreliable interpolation at {sector}')
    payload = dict(origin=ORIGIN, stepsPerDegree=STEPS, azMin=AZ_MIN, azMax=AZ_MAX,
                   polarMin=POLAR_MIN, polarMax=POLAR_MAX, radii=radii.ravel().tolist())
    DEST.parent.mkdir(parents=True, exist_ok=True)
    DEST.write_text(json.dumps(payload, separators=(',', ':'), allow_nan=False), encoding='utf8')


if __name__ == '__main__':
    main()
