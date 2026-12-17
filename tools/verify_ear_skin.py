"""Check the earring faces, clasps and charms against the moving Brandon skin.

blender -b --factory-startup --disable-autoexec -t 3 --python-exit-code 1 \
  --python tools/verify_ear_skin.py -- dread.json worker0.json 0 1

Use a groom_fixture.mjs --earrings job. Requires the mesh_contact.cpp helper.
Only the skin surfaces and anchors are needed. No Blender file is saved.
"""
import argparse
import json
from pathlib import Path
import sys
from time import monotonic

import bpy
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'worker'), str(ROOT / 'tools')]
from mesh_contact import MeshTree
from head_surface import HEAD, _read
from piercings import attach_piercings, _solve, _surface
from scan_wardrobe import partition, select_move
import build


class ExposedEarrings:
    """Refit one BVH for all alternatives. Only query it with skin triangles."""
    def __init__(self, scene, head, jobs):
        self.pins = attach_piercings(scene, jobs)
        parts = _solve(jobs, {'head': _surface(head, True)})
        assert len(self.pins) == len(parts) == 2 * len(jobs) > 0
        self.tags, self.members, exposed = [], [], []
        offset = 0
        for obj, piece in zip(self.pins, parts):
            job, side = jobs[piece['recipe']], piece['anchor']['side']
            assert json.loads(obj['Forma piercing']) == job
            assert json.loads(obj['Forma anchor']) == piece['anchor']
            label = job['id'] + '-' + side[0].upper()
            names = {p['name'] for p in piece['parts']}
            assert {'Metal', 'Post'} <= names
            if job['site'] == 'lobe' and job['style'] not in ('huggie', 'cross', 'slim'):
                assert 'Back' in names
            mesh = obj.data
            ids = _read(mesh.loop_triangles, 'vertices', 3, 'i4')
            xyz = _read(mesh.vertices, 'co').astype('f8')
            # The Blender bridge combines part meshes in order. Exclude
            # only the intentional post, never the visible hoop or clasp.
            start = index = 0
            for part in piece['parts']:
                end = start + part['triangles']
                assert np.array_equal(ids[start:end], part['ids'] + index)
                if part['name'] != 'Post':
                    exposed.append(ids[start:end] + offset)
                    self.tags.extend([label + '/' + part['name']] * part['triangles'])
                index += part['vertices']
                start = end
            assert index == len(xyz) and start == len(ids)
            self.members.append((obj, xyz, ids, slice(offset, offset + index)))
            offset += index
        self.xyz = np.empty((offset, 3), dtype='f8')
        self.faces = np.vstack(exposed)
        self.tree = None

    def update(self, graph):
        for obj, coords, ids, section in self.members:
            evaluated = obj.evaluated_get(graph)
            mat = np.asarray(evaluated.matrix_world)
            if obj.modifiers or obj.data.shape_keys:
                coords = _read(evaluated.data.vertices, 'co')
                faces = _read(evaluated.data.loop_triangles, 'vertices', 3, 'i4')
                assert np.array_equal(ids, faces), obj.name
            self.xyz[section] = coords @ mat[:3, :3].T + mat[:3, 3]
        if self.tree is None:
            self.tree = MeshTree(self.xyz, self.faces)
        else:
            self.tree.refit(self.xyz)

    def contacts(self, graph, skins):
        self.update(graph)
        matches = {}
        for skin in skins:
            ev = skin.evaluated_get(graph)
            world = np.asarray(ev.matrix_world)
            xyz = _read(ev.data.vertices, 'co')
            ids = _read(ev.data.loop_triangles, 'vertices', 3, 'i4')
            assert len(ids) > 0, skin.name
            pairs = self.tree.hits(xyz, ids, matrix=world, first=False)
            for surface, face in pairs:
                tag = self.tags[surface] + '/' + skin.name
                matches.setdefault(tag, [int(surface), int(face)])
        return matches


def run(args):
    if not 0 <= args.worker < args.workers <= 46:
        raise ValueError('Invalid worker range')
    if args.report.exists():
        raise FileExistsError(args.report)
    job = json.loads(args.fixture.read_text(encoding='utf-8'))
    recipe = {k: job[k] for k in ['sculpt', 'relaxedLips', 'matchedLips', 'beard', 'mustache']}
    scene = build.brandon_scene(dict(recipe, hair=0, move=1))
    assert select_move.check_catalog() == 46
    head = scene.objects[HEAD]
    rig = scene.objects['BodyRig']
    original = _read(head.data.vertices, 'co')
    assert len(job['piercings']) == 18
    probes = ExposedEarrings(scene, head, job['piercings'])
    skins = [scene.objects[name] for name in (HEAD, 'Human', 'Torso_Skin')]
    for obj in scene.objects:
        if obj.type in ('MESH', 'CURVES', 'CURVE') and obj not in skins and obj not in probes.pins:
            obj.hide_viewport = True
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    results = dict(worker=args.worker, workers=args.workers, probe=args.probe, skin=[o.name for o in skins],
                   recipes=job['piercings'], sculpt=recipe, frames={}, expressions=[], hits={})
    seen = set()
    start = monotonic()

    def check(key):
        matches = probes.contacts(graph, skins)
        if matches:
            results['hits'][key] = matches
            for tag, hit in matches.items():
                if tag not in seen:
                    print('FIRST', key, tag, hit, flush=True)
                    seen.add(tag)

    for name in partition(args.workers)[args.worker]:
        action = bpy.data.actions[name]
        last = select_move.MOVES[name]
        drive.action, drive.action_slot = action, action.slots[0]
        frames = range(last + 1)
        if args.probe:
            frames = range(23, 35) if name == 'car_entry_get_in' else sorted({0, last // 2, last})
        for frame in frames:
            scene.frame_set(frame)
            check(f'{name}:{frame}')
        results['frames'][name] = len(frames)
        print('ACTION', name, len(frames), 'hits', len(results['hits']), round(monotonic()-start, 2), flush=True)
    if args.worker == 0:
        select_move.detach(rig)
        rig.data.pose_position = 'REST'
        keys = list(head.data.shape_keys.key_blocks)[1:]
        for key in keys:
            key.value = 0.
        for key in [None] + keys:
            label = key.name if key else 'Neutral'
            if key:
                key.value = 1.
            bpy.context.view_layer.update()
            check('expression:' + label)
            results['expressions'].append(label)
            if key:
                key.value = 0.
        assert len(set(results['expressions'])) == 19
    assert np.array_equal(original, _read(head.data.vertices, 'co'))
    total = sum(results['frames'].values())
    if args.workers == 1 and not args.probe:
        assert total == 5613
    with args.report.open('x', encoding='utf-8') as stream:
        json.dump(results, stream, separators=(',', ':'))
    print('DONE', total, 'frames, hits', len(results['hits']), flush=True)
    if seen:
        raise RuntimeError('Earring/skin contacts: ' + str(sorted(seen)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('fixture', type=Path)
    parser.add_argument('report', type=Path)
    parser.add_argument('worker', type=int, nargs='?', default=0)
    parser.add_argument('workers', type=int, nargs='?', default=1)
    parser.add_argument('--probe', action='store_true')
    run(parser.parse_args(sys.argv[sys.argv.index('--')+1:]))
