"""Run on a fully dressed, reopened Brandon copy with a watch and bracelet per side.
blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
    --python tools/scan_wrists.py -- out worker workers copy.blend [watch|bracelet]
"""
from pathlib import Path
import itertools
import json
import sys
import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path[:0] = [str(Path(__file__).resolve().parent),str(Path(__file__).resolve().parents[1]/'worker')]
from scan_wardrobe import select_move, partition, name
from scan_groom import surfaces, Surface, read
from mesh_contact import MeshTree
from wrist_geometry import placement, solve, FIT
from wrist_fit import wrist_matrix, SLEEVES

STYLES = {'watch': ('classic','digital','diver'), 'bracelet': ('chain','beads','cuff')}


class Item:
    def __init__(self, piece, parts):
        self.p = piece
        self.label = piece['id']
        self.k = int(piece['side']=='right')
        self.placement = placement(piece)
        offset, ids = 0,[]
        for part in parts:
            ids.append(part['ids']+offset)
            offset += len(part['xyz'])
        self.xyz = np.vstack([part['xyz'] for part in parts])
        self.ids = np.vstack(ids)
        self.tree = MeshTree(self.xyz,self.ids)
        assert np.linalg.norm(self.xyz+self.placement[:3,3],axis=1).max() < .087

    def at(self, pair):
        self.world = pair[self.k] @ self.placement
        self.inv = np.linalg.inv(self.world)


def items(mode):
    pieces = [dict(id=side+'-'+style,kind=kind,style=style,side=side,enabled=True,metal='#888888',
                   dial='#101010',band='#777777',roughness=.3)
              for side in ('left','right') for kind,styles in STYLES.items()
              if mode in ('stack',kind) for style in styles]
    return [Item(p,g) for p,g in zip(pieces,solve(pieces))]


def outfit(scene, mode, graph, jewels):
    jacket = scene.objects.get('Jacket_Fleece')
    hoodie = jacket is not None and not jacket.hide_render
    hair, facial, pins, worn = surfaces(scene,4,expected_worn=(22,) if hoodie else (9,))
    for part in hair:
        part.obj.hide_viewport = True  # handled by the entire catalog pass
    skin = [Surface(scene.objects[label],label) for label in
            ('Human','Torso_Skin','Brandon | unified head and neck')]
    mounted = [o for o in scene.objects if 'Forma wristwear' in o]
    assert len(mounted)==4 and scene.objects['Bracelet'].hide_render
    if mode!='stack':
        # Emulate a single piece. Use the same contact graph and the
        # bracelet-only sleeve excursion as the worker would create.
        other = 'Watch' if mode=='bracelet' else 'Bracelet'
        for mod in scene.objects['Human'].modifiers:
            if other+' contact.' in mod.name or (mode=='watch' and 'Palm clearance.' in mod.name):
                mod.show_viewport = False
        if mode=='bracelet' and hoodie:
            for mod in jacket.modifiers:
                if 'Push back sleeve.' in mod.name:
                    node = next(n for n in mod.node_group.nodes if n.bl_idname=='FunctionNodeTransformPoint')
                    node.inputs[0].default_value = (0.,FIT['bracelet']['push'],0.)
    references = []
    for o in mounted:
        for j in jewels:
            if o.name.endswith(j.p['style'].title()+' '+j.p['kind']+'.'+'LR'[j.k]):
                assert np.allclose(read(o.data.vertices,'co'),j.xyz,atol=2e-7)
                assert np.array_equal(read(o.data.loop_triangles,'vertices',3,'i4'),j.ids)
                references.append((o,j))
    assert len(references)==(4 if mode=='stack' else 2)
    return skin+worn+pins+facial,references


def scan(scene, output, worker, count, mode):
    select_move.check_catalog()
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    jewels = items(mode)
    parts, refs = outfit(scene,mode,graph,jewels)
    pairs = [(a,b) for a,b in itertools.combinations(jewels,2)
             if a.k!=b.k or a.p['kind']!=b.p['kind']]
    labels = [p.label for p in parts]
    print('SURFACES',labels,flush=True)
    for label in partition(count)[worker]:
        action = bpy.data.actions[label]
        drive.action = action
        drive.action_slot = action.slots[0]
        hits, frames, error = [],[],0.
        for f in range(select_move.MOVES[label]+1):
            scene.frame_set(f)
            pair = np.array([wrist_matrix(rig,s) for s in 'LR'])
            frames.append(pair)
            for j in jewels:
                j.at(pair)
            for o,j in refs:
                error = max(error,float(np.max(abs(np.asarray(o.evaluated_get(graph).matrix_world)-j.world))))
            assert error < 5.e-5,error
            far = np.linalg.norm(pair[0,:3,3]-pair[1,:3,3]) > .19
            for a,b in pairs:
                if far and a.k!=b.k or f and a.k==b.k:
                    continue
                if len(a.tree.hits(b.xyz,b.ids,matrix=a.inv@b.world)):
                    hits.append([f,a.label,b.label])
            inv = np.linalg.inv(pair)
            skin = {}
            for p in parts:
                obj = p.obj.evaluated_get(graph)
                box = np.array(obj.bound_box)
                transform = inv @ np.asarray(obj.matrix_world)
                center = transform[:,:3,:3] @ ((box[0]+box[6])*.5)+transform[:,:3,3]
                extent = abs(transform[:,:3,:3]) @ (abs(box[6]-box[0])*.5)
                possible = np.all(abs(center-[0,.036,0]) <= extent+[.05,.041,.05],axis=1)
                if not possible.any():
                    continue
                p.evaluate(graph)
                for k in np.flatnonzero(possible):
                    m = inv[k] @ p.world
                    xyz = p.xyz @ m[:3,:3].T + m[:3,3]
                    x,y,z = xyz.T
                    if 'Fleece' in labels and (p.label=='Human' or p.label in SLEEVES):
                        # The two single-piece passes exercise both possible
                        # cuff excursions. Include the newly exposed forearm.
                        code = ((x<-.06).astype('u1')+(x>.06)*2+(y<-.01)*4+
                                (y>.12)*8+(z<-.06)*16+(z>.06)*32).astype('u1')
                        a,b,c = p.ids.T
                        ids = p.ids[(code[a]&code[b]&code[c])==0]
                        if len(ids):
                            ix, remap = np.unique(ids.ravel(),return_inverse=True)
                            v, t = xyz[ix],remap.reshape(-1,3).astype('i4')
                            if p.label=='Human':
                                skin[k] = MeshTree(v,t)
                            elif k in skin:
                                q = skin[k].hits(v,t)
                                if len(q):
                                    point = v[t[q[0,1]]].mean(axis=0)
                                    hits.append([f,'forearm-'+'LR'[k],p.label,(point*1000).round(2).tolist()])
                    code = ((x<-.05).astype('u1')+(x>.05)*2+(y<-.005)*4+
                            (y>.077)*8+(z<-.05)*16+(z>.05)*32).astype('u1')
                    a,b,c = p.ids.T
                    ids = p.ids[(code[a]&code[b]&code[c])==0]
                    if not len(ids):
                        continue
                    ix, remap = np.unique(ids.ravel(),return_inverse=True)
                    v, t = xyz[ix], remap.reshape(-1,3).astype('i4')
                    for j in jewels:
                        if j.k!=k:
                            continue
                        q = j.tree.hits(v-j.placement[:3,3],t)
                        if len(q):
                            point = v[t[q[0,1]]].mean(axis=0)
                            hits.append([f,j.label,p.label,(point*1000).round(2).tolist()])
        record = dict(action=label,mode=mode,frames=len(frames),surfaces=labels,
                      items=[j.label for j in jewels],maxTransformError=error,hits=hits)
        np.save(output/(label+'.npy'),frames)
        (output/(label+'.json')).write_text(json.dumps(record))
        print('DONE',label,len(frames),len(hits),flush=True)


if __name__=='__main__':
    out, worker, count, fixture, *rest = sys.argv[sys.argv.index('--')+1:]
    bpy.ops.wm.open_mainfile(filepath=fixture,load_ui=False,use_scripts=False)
    output = Path(out)
    output.mkdir(exist_ok=True,parents=True)
    scan(bpy.context.scene,output,int(worker),int(count),rest[0] if rest else 'stack')
