"""Check all posed segments around both ears in an actual saved Swept export."""
import bpy
from pathlib import Path
import sys
import json
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from scan_groom import read, select_move
from strand_contact import StrandTree


def verify(filename):
    bpy.ops.wm.open_mainfile(filepath=str(filename.resolve()),load_ui=False,use_scripts=False)
    scene=bpy.context.scene
    hair=[o for o in scene.objects if o.type=='CURVES' and not o.hide_render]
    pins=[o for o in scene.objects if o.get('Forma piercing')]
    assert hair and len(pins)==4
    modified=[o for o in hair if o.modifiers.get('Forma | Earring clearance')]
    assert modified
    rig=scene.objects['BodyRig']
    select_move.detach(rig)
    rig.data.pose_position='REST'
    scene.frame_set(0)
    graph=bpy.context.evaluated_depsgraph_get()
    tapered=changed=0
    for o in modified:
        cv=o.data
        evaluated=o.evaluated_get(graph).data
        offsets=read(cv.curve_offset_data,'value',1,'i4').ravel()
        delta=read(cv.attributes['FormaEarOffset'].data,'value',1).ravel()
        assert not np.any(delta[offsets[:-1]])
        changed+=np.count_nonzero(delta)
        r=read(cv.attributes['radius'].data,'value',1).ravel()
        if 'FormaEarRootTaper' in cv.attributes:
            select=np.empty(len(r),bool)
            cv.attributes['FormaEarRootTaper'].data.foreach_get('value',select)
            assert np.isin(np.flatnonzero(select),offsets[:-1]).all()
            r[select]*=.1
            tapered+=select.sum()
        assert np.allclose(r,read(evaluated.attributes['radius'].data,'value',1).ravel(),atol=1.e-9)
        if not o.modifiers.get('Drape over shoulders'):
            xyz=read(cv.attributes['position'].data,'vector')
            xyz[:,0]+=delta
            assert np.allclose(xyz,read(evaluated.attributes['position'].data,'vector'),atol=1.e-7)
    assert tapered>0
    print('Verified',len(hair),'hair parts,',len(modified),'modifiers,',changed,'bent knots,',tapered,'tapered roots',flush=True)
    rig.data.pose_position='POSE'
    drive=rig.animation_data_create()
    count=0
    geometry=[(o,read(o.data.vertices,'co'),read(o.data.loop_triangles,'vertices',3,'i4')) for o in pins]
    for number,frames in [(1,[0]),(6,range(23,32)),(7,[8]),(8,[10,15,17,19]),(37,[0,120]),(38,[114,115,116])]:
        act=bpy.data.actions[select_move.resolve_move(number)]
        drive.action,drive.action_slot=act,act.slots[0]
        for frame in frames:
            scene.frame_set(frame)
            for o in hair:
                ev=o.evaluated_get(graph)
                p=read(ev.data.attributes['position'].data,'vector')
                r=read(ev.data.attributes['radius'].data,'value',1).ravel()
                offsets=read(ev.data.curve_offset_data,'value',1,'i4').ravel()
                inv=np.linalg.inv(np.asarray(ev.matrix_world,dtype='f8'))
                for pin,verts,tri in geometry:
                    m=inv@np.array(pin.matrix_world)
                    v=verts@m[:3,:3].T+m[:3,3]
                    lo=v.min(0)-r.max()-.00001
                    hi=v.max(0)+r.max()+.00001
                    keep=np.ones(len(p)-1,bool)
                    keep[offsets[1:-1]-1]=False
                    for k in range(3):
                        x=p[:,k]
                        keep&=~(((x[:-1]<lo[k])&(x[1:]<lo[k]))|((x[:-1]>hi[k])&(x[1:]>hi[k])))
                    ix=np.flatnonzero(keep)
                    if len(ix):
                        ids=(ix[:,None]+np.arange(2)).ravel()
                        tree=StrandTree(p[ids],np.arange(0,len(ids)+1,2),r[ids]+.000002)
                        hit=tree.hits(verts,tri,matrix=m,first=True)
                        assert not hit.size,(o.name,pin.name,act.name,frame,ix[hit[0]//2])
            count+=1
        print('CLEAR',act.name,len(frames),flush=True)
    print('REOPENED',count,'poses',flush=True)


if __name__=='__main__':
    verify(Path(sys.argv[-1]))
