"""Sample the actual v48 body actions for the lightweight in-browser joint preview."""
from pathlib import Path
import json
import sys

import bpy
from mathutils import Vector
import numpy as np

APP = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
STUDIO = APP / 'studio' / 'Brandon-Hair-v48'
if not STUDIO.is_dir():
    STUDIO = APP.parent / 'Brandon-Hair-v48'
sys.path.insert(0, str(STUDIO))
import select_move


def sample():
    bpy.ops.wm.open_mainfile(filepath=str(select_move.DEFAULT_INPUT), load_ui=False, use_scripts=False)
    select_move.check_catalog()
    scene = bpy.context.scene
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    # Only armature transforms are needed. Skip dense head, clothing and strand deformation.
    for ob in scene.objects:
        if ob.type in {'MESH', 'CURVES'}:
            ob.hide_viewport = True
    scene['Hair style'] = 0
    scene.update_tag()
    bpy.context.view_layer.update()
    pb = rig.pose.bones
    points = [(f'spine.{i}', pb['DEF-spine' + (f'.{i:03}' if i else '')], 'head') for i in range(7)]
    points.append(('crown', pb['DEF-spine.006'], 'tail'))
    for side in ('L', 'R'):
        for label, source, end in [
                ('shoulder','upper_arm','head'), ('elbow','forearm','head'),
                ('wrist','hand','head'), ('palm','hand','tail'),
                ('hip','thigh','head'), ('knee','shin','head'),
                ('ankle','foot','head'), ('foot','toe','head'), ('toe','toe','tail')]:
            points.append((label + side, pb['DEF-' + source + '.' + side], end))
    skull = pb['DEF-spine.006']
    local_front = skull.bone.matrix_local.to_3x3().inverted() @ Vector((0., -.10, 0.))
    names = [p[0] for p in points] + ['facing']
    tracks = []
    output = APP / 'public' / 'studio'
    clips = []
    for i, (name, last) in enumerate(select_move.MOVES.items(), start=1):
        action = bpy.data.actions[name]
        drive = rig.animation_data_create()
        drive.action = action
        drive.action_slot = action.slots[0]
        samples = np.empty((last + 1, len(names), 3), dtype='f4')
        for frame in range(last + 1):
            scene.frame_set(frame)
            matrix = rig.matrix_world
            joints = [matrix @ getattr(bone, end) for _, bone, end in points]
            joints.append(matrix @ (skull.head + skull.matrix.to_3x3() @ local_front))
            for j, vec in enumerate(joints):
                samples[frame, j] = (vec.x, vec.z, -vec.y)
        if not np.isfinite(samples).all():
            raise ValueError('Nonfinite samples in ' + name)
        if i == 2:
            for label, xyz in zip(names, samples[0]):
                print(label, xyz, flush=True)
        assert np.ptp(samples, axis=0).max() > 1e-4, name
        tracks.append(samples)
        clips.append(last + 1)
        print('SAMPLED', i, name, last + 1, 'frames', flush=True)
    # Coordinates are in Y-up metres, with the character facing +Z. Half-millimetre precision.
    all_frames = np.concatenate(tracks)
    print('BOUNDS', all_frames.min(axis=(0, 1)), all_frames.max(axis=(0, 1)), flush=True)
    units = min(2000, int(32766 / np.max(np.abs(all_frames))))
    assert units >= 500
    raw = np.rint(all_frames * units).astype('<i2')
    (output / 'motions.bin').write_bytes(raw.tobytes())
    (output / 'motions.json').write_text(json.dumps(dict(joints=names, frames=clips, units=units, fps=30)))
    print('MOTIONS', raw.shape, units, raw.nbytes, flush=True)


if __name__ == '__main__':
    sample()
