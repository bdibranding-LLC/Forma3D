"""Measure exported piercing, groom and garment contacts on a disposable copy.

See docs/groom-animation.md for the fixture, compiler and Blender invocation.
Each output row is a whole frame, storing the first witness per intersecting pair.
"""
import argparse
from itertools import combinations, product
import json
from pathlib import Path
import sys
from time import monotonic

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from scan_wardrobe import partition, name, select_move
from strand_contact import StrandTree
from mesh_contact import MeshTree


def read(block, prop, size=3, dtype='f4'):
    a = np.empty((len(block), size), dtype)
    block.foreach_get(prop, a.ravel())
    return a


class Surface:
    def __init__(self, obj, label):
        self.obj, self.label = obj, label
        self.hair = obj.type == 'CURVES'
        self.tree = self.xyz = self.ids = None
        self.bound = None
        self.fixed = not obj.modifiers and not getattr(obj.data, 'shape_keys', None)
        self.revision = 0
        self.patch = {}
        self.ribbon = label in ('Fibers','Eyebrows','Upper lashes','Lower lashes')

    def evaluate(self, graph):
        ev = self.obj.evaluated_get(graph)
        self.world = np.array(ev.matrix_world)
        self.inverse = np.linalg.inv(self.world)
        if not self.fixed or self.xyz is None:
            if self.hair:
                self.curves(ev.data)
            else:
                self.mesh(ev.data)
        c, d = self.bound
        center = self.world[:3,:3] @ c + self.world[:3,3]
        extent = np.abs(self.world[:3,:3]) @ d
        self.lo, self.hi = center - extent, center + extent

    def coords(self, xyz, pad=0.):
        if self.xyz is not None and np.array_equal(self.xyz, xyz):
            return
        self.xyz = xyz
        self.revision += 1
        x, y, z = xyz.T
        lo = np.array([x.min(),y.min(),z.min()])
        hi = np.array([x.max(),y.max(),z.max()])
        self.bound = ((lo+hi)*.5, (hi-lo)*.5+pad+1.e-6)
        if self.tree is not None:
            self.tree.refit(xyz)

    def curves(self, data):
        p = read(data.attributes['position'].data, 'vector')
        if self.tree is None:
            self.radius = read(data.attributes['radius'].data, 'value', 1).ravel()
            self.offsets = read(data.curve_offset_data, 'value', 1, 'i4').ravel()
            self.coords(p, self.radius.max())
            self.tree = StrandTree(p, self.offsets, self.radius)
        else:
            self.coords(p, self.radius.max())

    def mesh(self, data):
        xyz = read(data.vertices, 'co')
        if self.xyz is not None and np.array_equal(self.xyz, xyz):
            return
        # Re-read diagonal choices on deformed quads, including the beard.
        if self.ids is None or (not self.ribbon and len(data.polygons) != len(data.loop_triangles)):
            if self.ribbon:
                # Test both possible diagonals of the facial ribbon quads.
                if len(data.loops) != 4*len(data.polygons):
                    raise ValueError('Unexpected strand faces.')
                q = read(data.loops, 'vertex_index', 1, 'i4').reshape(-1,4)
                tri = np.ascontiguousarray(q[:,[0,1,2,2,3,0,0,1,3,1,2,3]].reshape(-1,3))
            else:
                tri = read(data.loop_triangles, 'vertices', 3, 'i4')
            if self.ids is None or not np.array_equal(tri, self.ids):
                self.ids = tri
                self.tree = None
        self.coords(xyz)

    def overlaps(self, other):
        if self.tree is None:
            self.tree = MeshTree(self.xyz, self.ids)
        v, ids = other.xyz, other.ids
        m = self.inverse @ other.world
        if self.hair and other.label in ('Beard', 'Fibers'):
            # The only intended groom overlap is the sideburn transition in
            # front of either ear. Keep all strands elsewhere, including tips.
            v, ids, m = self.face_patch(other, m)
            if not len(ids):
                return []
        result = self.tree.hits(v, ids, matrix=m, first=True)
        return result[0].reshape(-1).tolist() if result.size else []

    def face_patch(self, other, m):
        c, d = self.bound
        if other in self.patch:
            lo, hi, original, v, ids = self.patch[other]
            if (np.all(c-d>=lo) and np.all(c+d<=hi)
                    and np.max(np.abs(original-m)) < .00005):
                return v, ids, m
        p = other.xyz @ m[:3,:3].T + m[:3,3]
        x,y,z = p.T
        blend = (np.abs(x+.007) > .057) & (y>-.052) & (z>1.585)
        l, h = c-d-.001, c+d+.001
        codes = ((x<l[0]).astype('u1') + (x>h[0])*2 + (y<l[1])*4 +
                 (y>h[1])*8 + (z<l[2])*16 + (z>h[2])*32 + blend*64).astype('u1')
        a,b,c = other.ids.T
        keep = (codes[a] & codes[b] & codes[c]) == 0
        tri = other.ids[keep]
        # The collar key acts exclusively below the upper sideburn patch.
        # Only cache skull-rigid triangles. Conservative padding accounts for
        # floating-point jitter of the bone and three-vertex transforms.
        if (l[2]>1.578 or l[1]>-.030) and (not len(tri) or z[tri].min()>1.577):
            ix, inv = np.unique(tri.ravel(),return_inverse=True)
            v = other.xyz[ix]
            ids = np.asarray(inv.reshape(-1,3),dtype='i4')
            self.patch[other] = (l+.0003,h-.0003,m,v,ids)
            return v, ids, m
        return p, tri, None


def surfaces(scene, expected_pins=12, expected_worn=(5,22)):
    hair, facial, pins, worn = [], [], [], []
    for o in scene.objects:
        if o.hide_render:
            continue
        label = name(o)
        if o.type == 'CURVES':
            hair.append(Surface(o, 'Hair-'+o.name[-6:]))
        if o.type != 'MESH':
            continue
        if 'Forma piercing' in o:
            pins.append(Surface(o,label.split(' | ')[0]))
        elif label.startswith('Me3D beard |') or label == 'Inner chin fibers':
            facial.append(Surface(o,'Fibers' if label.startswith('Inner') else 'Beard'))
        elif label in ('Eyebrows','Upper lashes','Lower lashes'):
            facial.append(Surface(o,label))
        elif (o.name.startswith(('Jacket_','Zipper_','hash_CF7B2BF4')) or label in
              ('Shirt','Pants','Buttons','Chain','Bail','Bezel','Stone','Brandon | petrol crew neck')):
            worn.append(Surface(o, label))
    if len(hair)!=5 or len(pins)!=expected_pins or len(facial)!=5 or len(worn) not in expected_worn:
        raise ValueError('Incomplete test outfit: '+ repr([o.label for o in hair+facial+pins+worn]))
    return hair, facial, pins, worn


def scan(args):
    bpy.ops.wm.open_mainfile(filepath=str(args.blend.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    select_move.check_catalog()
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    hair, facial, pins, worn = surfaces(scene)
    checks = []
    if args.mode != 'mesh':
        checks.extend(product(hair, pins+facial+worn))
    if args.mode != 'hair':
        checks.extend(product(facial,pins+worn))
        checks.extend(product(pins,worn))
        checks.extend(combinations(pins,2))
    parts = list(dict.fromkeys(o for pair in checks for o in pair))
    matrix_pairs = [(parts.index(a),parts.index(b)) for a,b in checks]
    start = monotonic()
    args.out.mkdir(exist_ok=True,parents=True)
    print('PAIRS',len(checks),'parts',[o.label for o in parts],flush=True)
    for label in partition(args.workers)[args.worker]:
        action = bpy.data.actions[label]
        drive.action = action
        drive.action_slot = action.slots[0]
        last = select_move.MOVES[label]
        frames = range(last+1)
        if args.probe:
            frames = [f for i,f in [(1,0),(6,25),(6,26),(6,27),(6,28),(7,8),(8,6),(8,16),
                                    (8,17),(8,18),(8,19),(8,20),(8,21),(8,22),(37,0),(37,120),(38,79)]
                      if select_move.resolve_move(i)==label]
        if not frames:
            continue
        rows = {}
        for frame in frames:
            scene.frame_set(frame)
            for part in parts:
                part.evaluate(graph)
            lo = np.array([p.lo for p in parts])
            hi = np.array([p.hi for p in parts])
            overlaps = np.all(hi[:,None,:] >= lo[None,:,:],axis=2)
            visible = overlaps & overlaps.T
            row = {}
            for (a,b),(i,j) in zip(checks,matrix_pairs):
                if visible[i,j]:
                    witness = a.overlaps(b)
                    if witness:
                        row[a.label+'/'+b.label] = witness
            rows[frame] = row
            if args.probe or frame%100==0:
                print('FRAME',label,frame,row,round(monotonic()-start,2),flush=True)
        with (args.out/(label+'.json')).open('x',encoding='utf-8') as f:
            json.dump(dict(pairs=len(checks),mode=args.mode,frames=rows),f,separators=(',',':'))
        print('DONE',label,len(rows),'flagged',sum(bool(r) for r in rows.values()),
              round(monotonic()-start,2),flush=True)


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('blend',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('worker',type=int)
    cli.add_argument('workers',type=int)
    cli.add_argument('--mode',choices=['all','hair','mesh'],default='all')
    cli.add_argument('--probe',action='store_true')
    scan(cli.parse_args(sys.argv[sys.argv.index('--')+1:]))
