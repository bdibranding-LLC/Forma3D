"""Check actual finger meshes after reopening a ten-ring Brandon copy.

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
    --python tools/scan_rings.py -- output worker workers example.blend
"""
from itertools import combinations
from pathlib import Path
import json
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from scan_wardrobe import partition, select_move
from scan_groom import read
from mesh_contact import MeshTree


def run(scene, dest, index, count):
    select_move.check_catalog()
    rig = scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position = 'POSE'
    drive = rig.animation_data_create()
    graph = bpy.context.evaluated_depsgraph_get()
    rings = [o for o in scene.objects if 'Forma ring' in o]
    assert len(rings)==10 and len({o.parent.parent_bone for o in rings})==10
    for obj in scene.objects:
        # Keep the sleeve mask driver and evaluate only hand-related geometry.
        if obj.type in ('MESH','CURVES','CURVE') and obj not in rings and obj.name not in ('Human','Nails','Jacket_Fleece') and 'Forma wristwear' not in obj:
            obj.hide_viewport = True
    skin = scene.objects['Human']
    nails = scene.objects['Nails']
    wrist = [o for o in scene.objects if 'Forma wristwear' in o]
    jewels = rings+wrist
    meshes = [(read(o.data.vertices,'co'),read(o.data.loop_triangles,'vertices',3,'i4')) for o in jewels]
    trees = [MeshTree(*entry) for entry in meshes]
    radius = np.array([np.linalg.norm(v,axis=1).max() for v,t in meshes])
    assert radius[:len(rings)].max() < .017
    # Bound all jewelry, including the transformed watch cases and hands.
    pairs = [(i,j) for i,j in combinations(range(len(jewels)),2) if i<len(rings)]
    ids, v0 = {}, {}
    for obj in [skin,nails]:
        assert np.allclose(np.asarray(obj.matrix_world),np.eye(4),atol=1e-7)
        v0[obj] = None
    for action in partition(count)[index]:
        act = bpy.data.actions[action]
        drive.action = act
        drive.action_slot = act.slots[0]
        hits = []
        frames = select_move.MOVES[action]+1
        for f in range(frames):
            scene.frame_set(f)
            matrices = np.stack([np.asarray(o.evaluated_get(graph).matrix_world) for o in jewels])
            assert np.isfinite(matrices).all()
            inv = np.linalg.inv(matrices)
            centers = matrices[:,:3,3]
            extent = radius*np.linalg.svd(matrices[:,:3,:3],compute_uv=False)[:,0]+1e-6
            distances = np.linalg.norm(centers[:,None]-centers[None,:],axis=2)
            for i,j in pairs:
                if distances[i,j]<=extent[i]+extent[j] and len(trees[i].hits(*meshes[j],matrix=inv[i]@matrices[j])):
                    hits.append([f,rings[i].name,jewels[j].name])
            for obj in (skin,nails):
                data = obj.evaluated_get(graph).data
                xyz = read(data.vertices,'co')
                if v0[obj] is None:
                    v0[obj] = len(xyz)
                assert len(xyz)==v0[obj]
                if obj not in ids or len(data.polygons)!=len(data.loop_triangles):
                    ids[obj] = read(data.loop_triangles,'vertices',3,'i4')
                a,b,c = ids[obj].T
                x,y,z = xyz.T
                for i,ring in enumerate(rings):
                    lo = centers[i]-extent[i]
                    hi = centers[i]+extent[i]
                    code = ((x<lo[0]).astype('u1')+(x>hi[0])*2+(y<lo[1])*4+
                            (y>hi[1])*8+(z<lo[2])*16+(z>hi[2])*32).astype('u1')
                    tri = ids[obj][(code[a]&code[b]&code[c])==0]
                    if not len(tri):
                        continue
                    ix,r = np.unique(tri.ravel(),return_inverse=True)
                    hit = trees[i].hits(xyz[ix],r.reshape(-1,3),matrix=inv[i])
                    if len(hit):
                        indices = tri[hit[0,1]]
                        point = inv[i] @ np.r_[xyz[indices].mean(0),1.]
                        hits.append([f,ring.name,obj.name,indices.tolist(),(1000*point[:3]).round(3).tolist()])
        result = dict(action=action,frames=frames,pieces=[o.name for o in jewels],hits=hits)
        (dest/(action+'.json')).write_text(json.dumps(result))
        print('DONE',action,frames,len(hits),flush=True)


if __name__=='__main__':
    out,worker,workers,fixture = sys.argv[sys.argv.index('--')+1:]
    bpy.ops.wm.open_mainfile(filepath=fixture,load_ui=False,use_scripts=False)
    path = Path(out)
    path.mkdir(exist_ok=True,parents=True)
    run(bpy.context.scene,path,int(worker),int(workers))
