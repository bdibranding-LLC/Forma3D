"""Guide interpolation on the fitted face, in physical millimetres."""
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree


def _unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-9)


def _write(path, groups, scale):
    points = np.concatenate([p.reshape(-1,3) for p,r in groups])
    radii = np.concatenate([r.ravel() for p,r in groups])
    sizes = [p.shape[1] for p,r in groups for _ in range(len(p))]
    # Blender's Alembic exporter writes Y up. Unreal reads these as raw cm.
    xyz = (points[:,[0,2,1]]*[.1,-.1,-.1]*scale).astype('f')
    if not np.isfinite(xyz).all() or not np.all(radii>0):
        raise ValueError('Invalid facial guide')
    curves = bpy.data.hair_curves.new('Face')
    curves.add_curves(sizes)
    curves.set_types(type='POLY')
    curves.attributes['position'].data.foreach_set('vector',xyz.ravel())
    curves.attributes.new('radius','FLOAT','POINT').data.foreach_set('value',radii.astype('f'))
    obj = bpy.data.objects.new('Face',curves)
    bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    try:
        frame = bpy.context.scene.frame_current
        ok = bpy.ops.wm.alembic_export(filepath=str(path),selected=True,flatten=True,curves_as_mesh=False,
            start=frame,end=frame,init_scene_frame_range=False,check_existing=False,
            as_background_job=False,export_custom_properties=False,use_instancing=False)
        if 'FINISHED' not in ok or not path.stat().st_size:
            raise ValueError('Facial groom export failed')
    finally:
        bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.hair_curves.remove(curves)
    return dict(strands=len(sizes),points=len(points),units='cm',file=path.name)


def generate(bust, config, path):
    """Build skin-projected guide clusters. Coordinate origin is between the eyes."""
    rng = np.random.default_rng(int(config.get('seed',45217)))
    eyes = np.array([config['eyeLeftCm'],config['eyeRightCm']])*[10,-10,10]
    ratio = np.linalg.norm(eyes[0]-eyes[1])/62
    origin = eyes.mean(0)/ratio
    xyz = np.empty((len(bust.data.vertices),3),'f')
    bust.data.vertices.foreach_get('co',xyz.ravel())
    xyz = xyz.astype('d')*1000/ratio
    triangles = np.empty(len(bust.data.loops),np.int32)
    bust.data.loops.foreach_get('vertex_index',triangles)
    tree = BVHTree.FromPolygons(xyz.tolist(),triangles.reshape(-1,3).tolist(),all_triangles=True)
    groups, info = [], {}
    def field(name, roots, count, length, width, direction, spread, lift):
        if not len(roots):
            return
        # Each guide owns a small group of hairs. Reproject each follower so
        # clumping never introduces a rigid bundle or leaves the skin behind.
        index = np.repeat(np.arange(len(roots)),count)
        xz = roots[index]+rng.normal(0,spread,(len(index),2))
        hits = [tree.ray_cast((origin[0]+x,origin[1]-85,origin[2]+z),(0,1,0),135) for x,z in xz]
        ids = np.array([i for i,(p,n,f,d) in enumerate(hits) if p is not None and n.y<-.16 and d>42],int)
        if not len(ids):
            return
        base = np.asarray([tuple(hits[i][0]) for i in ids])
        normal = np.asarray([tuple(hits[i][1]) for i in ids])
        guide = index[ids]
        flow = direction[guide]+rng.normal(0,.17,base.shape)
        tangent = _unit(flow-(flow*normal).sum(1,keepdims=True)*normal)
        length_mm = length*rng.uniform(.65,1.36,len(roots))[guide]*rng.uniform(.72,1.18,len(base))
        t = np.linspace(0,1,6)[None,:,None]
        delta = (roots[guide]-xz[ids])[:,[0,0,1]]*[1,0,1]
        delta -= (delta*normal).sum(1,keepdims=True)*normal
        clump = np.clip(float(config.get('clump',.43)),0,1)
        curve = base[:,None]+length_mm[:,None,None]*(t*tangent[:,None]+
            ((lift+.23)*t-.23*t*t)*normal[:,None])+clump*delta[:,None]*t*t
        curve += np.cross(tangent,normal)[:,None]*rng.normal(0,.09,(len(base),1,1))*t*(1-t)
        radii = .05*width*rng.uniform(.7,1.16,(len(base),1))*(1-.94*t[0,:,0]**1.7)
        groups.append((curve,radii))
        info[name] = dict(guides=int(len(np.unique(guide))),strands=len(base))
    def amount(key,n,default):
        return int(n*np.clip(float(config.get(key,default)),0,2))
    for side,label in ((1,'Left'),(-1,'Right')):
        n = amount('fuzz',3100,1)
        x,z = rng.uniform([13,-75],[70,-9],(n,2)).T
        r2 = ((x-45)/32)**2+((z+41)/33)**2
        use = (rng.random(n)<np.clip((1.-r2)*1.3,0.,1.))&((x>23)|(z>-37))
        field('cheek'+label,np.c_[side*x[use],z[use]],4,.56,.012,
              np.tile([side*.5,0,-1],(sum(use),1)),1.12,.39)
        n = amount('stubble',2300,.25)
        x,z = rng.uniform([0,-102],[64,-38],(n,2)).T
        use = (z>-101+.009*x*x)&((z<-80)|(x>34+(z+65)*.32))
        field('jaw'+label,np.c_[side*x[use],z[use]],3,1.23,.052,
              np.tile([side*.18,0,-1],(sum(use),1)),.55,.72)
        n = amount('brows',133,1)
        t = rng.uniform(0,1,n)
        x = (12+42*t)*side
        z = 11+5*np.sin(t*3.35)+rng.normal(0,1.45-.7*t,n)
        field('brow'+label,np.c_[x,z],4,4.9,.051,np.c_[side*(.22+t),t*0,.86-1.38*t],.43,.16)
    if not groups:
        return None
    return dict(**_write(path,groups,ratio),regions=info)
