"""Pack fitted, sampled hair into small, self-contained 3D preview files.

Blender 5.2 --background --factory-startup --disable-autoexec --python-exit-code 1
    --python blender/export_catalog_hair.py -- [--limit 5] [--start 0] [--resume]

FHR1 little-endian layout (metres, glTF axes): 4-byte magic, two uint32
counts (guides, points), lower corner and quantization steps as 6 float32.
Per guide: uint8 knot count, linear RGB8. Then all uint16 XYZ centerlines
followed by a byte of viewport half-width (0.012 mm units) per knot.
"""
import argparse
from pathlib import Path
import json
import os
import struct
import sys
import time

import bpy
import numpy as np

sys.dont_write_bytecode = True
APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / 'worker'))
sys.path.insert(0, str(APP / 'blender'))
from hair_source import pieces_for
from catalog_hair import make_fitter, pose_points, fiber_tint
from export_preview import evaluate, values, unit, point_transform

DEST = APP / 'public/hair/models'
QA = APP / 'qa/viewer'


def align(scene):
    """Match the face basis in export_preview.py rather than the studio camera."""
    scene.objects['BodyRig'].data.pose_position = 'POSE'
    scene.frame_set(1)
    bpy.context.view_layer.update()
    eyes = []
    for key in ('Eye_R', 'Eye_L'):
        eye = evaluate(scene.objects[key])
        eyes.append(point_transform(values(eye.data.vertices, 'co', 3),
                                    np.asarray(eye.matrix_world)).mean(axis=0))
    center = np.mean(eyes, axis=0)
    center[1] += .075
    center[2] = 0
    right = eyes[1] - eyes[0]
    right[2] = 0
    up = np.array([0., 0., 1.])
    axes = np.stack((unit(right), up, np.cross(unit(right), up)))
    return np.column_stack((axes, -axes @ center)).astype('f4')


def pack(row, scene, fit, matrix):
    rng = np.random.default_rng(int(row['root'], 16))
    source = list(pieces_for(APP, row, full=False))
    count = sum(len(p) for _, p, _ in source)
    total = sum(len(p)*min(23, p.shape[1]) for _, p, _ in source)
    fraction = min(1., 5300/count, 62000/total)
    guides, coordinates, halfwidths = [], [], []
    for piece, points, radii in source:
        n, k = points.shape[:2]
        take = min(n, max(5, round(n*fraction)))
        if take < n:
            ids = np.sort(rng.choice(n, take, replace=False))
            points, radii = points[ids], radii[ids]
        rest = fit(points)
        color = fiber_tint(rest, piece)[:, :3]
        points = point_transform(pose_points(scene, rest), matrix)
        steps = min(k, 23)
        if steps != k:
            ids = np.rint(np.linspace(0, k-1, steps)).astype('i4')
            points, radii = points[:, ids], radii[:, ids]
        lengths = np.linalg.norm(np.diff(points, axis=1), axis=2).sum(axis=1)
        keep = lengths > .000035
        if not keep.any():
            continue
        points, radii, color, lengths = points[keep], radii[keep], color[keep], lengths[keep]
        # Compensate for sampling at the scalp, while keeping ends and flyaways fine.
        t = np.linspace(0, 1, steps)
        taper = np.interp(t, [0, .11, .58, .84, 1.], [.80, 1., .92, .62, .045])
        if steps == 2:
            taper = np.array([1., .22])
        radius_gain = np.clip((radii/.00009)**.45, .34, 1.18)
        density = np.clip((3600/(count*fraction))**.50, .80, 1.65)
        fine = np.clip((.050-lengths)/.035, 0., 1.)
        crown = np.clip((points[:, :, 1]-1.59)/.074, 0., 1.)
        width = (.00089 + .00045*fine) * rng.uniform(.66, 1.30, len(points)) * density
        width = width[:, None] * taper * radius_gain * (1. + .37*crown)
        widths = np.clip(np.rint(width / .000012), 1, 255).astype('u1')
        metadata = np.empty((len(points), 4), dtype='u1')
        metadata[:, 0] = steps
        metadata[:, 1:] = np.clip(np.rint(color * 212), 1, 255)
        guides.append(metadata)
        coordinates.append(points.reshape(-1, 3))
        halfwidths.append(widths.ravel())
    meta = np.concatenate(guides)
    xyz = np.concatenate(coordinates)
    width = np.concatenate(halfwidths)
    assert np.isfinite(xyz).all() and len(xyz) == len(width) == meta[:, 0].sum()
    low, high = xyz.min(axis=0), xyz.max(axis=0)
    unit_size = np.maximum((high-low)/65535., 1e-10).astype('f4')
    quantized = np.clip(np.rint((xyz-low)/unit_size), 0, 65535).astype('<u2')
    head = struct.pack('<4sII6f', b'FHR1', len(meta), len(xyz), *low, *unit_size)
    path = DEST / (row['root'] + '.hair')
    transient = path.with_suffix('.partial')
    with transient.open('wb') as output:
        for block in (head, meta, quantized, width):
            output.write(block)
    os.replace(transient, path)
    return dict(id=row['root'], guides=len(meta), points=len(xyz), source=count,
                pieces=len(source), low=low.tolist(), high=high.tolist(), bytes=path.stat().st_size)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--start', type=int, default=0)
    parser.add_argument('--limit', type=int, default=10000)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--studio', type=Path, default=APP/'studio/Brandon-Hair-v48/Brandon-hair-v48.blend')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    if not args.studio.is_file():
        parser.error(f'Studio template not found at {args.studio}. Use --studio to select a local .blend file.')
    rows = json.loads((APP/'public/hair/catalog.json').read_text(encoding='utf-8-sig'))['styles']
    DEST.mkdir(parents=True, exist_ok=True)
    QA.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(args.studio.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    matrix = align(scene)
    fit = make_fitter(scene)
    print('Coordinate matrix', matrix.tolist(), flush=True)
    (QA/'pose.json').write_text(json.dumps(matrix.tolist(), indent=2), encoding='utf-8')
    began = time.monotonic()
    with (QA/f'batch-{args.start:04d}.jsonl').open('a', encoding='utf-8') as log:
        for index, row in enumerate(rows[args.start:args.start+args.limit], args.start):
            if args.resume and (DEST/(row['root']+'.hair')).is_file():
                continue
            receipt = pack(row, scene, fit, matrix)
            receipt['index'] = index
            print(json.dumps(receipt), file=log, flush=True)
            if index % 10 == 0 or index < 4:
                print(index, row['label'], receipt['guides'], receipt['points'],
                      f'{time.monotonic()-began:.1f}s', flush=True)

if __name__ == '__main__':
    main()
