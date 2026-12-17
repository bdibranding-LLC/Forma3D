"""Cache Brandon's full fitted scalp curves and live drape attributes per style.

Run in headless Blender. See docs for the collision scan and input fixture.
Uses the exporter's neutral fitting stage and applies the original per-style
hairline and sculpt once, before any motion. Each cache remains in rig rest
coordinates. No styles are sampled, pruned or shortened by this extractor.
"""
import argparse
import json
from pathlib import Path
import sys
from time import monotonic
from unittest.mock import patch

import bpy
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker'))
import build
import catalog_hair
import face_sculpt
import hairline
from head_surface import _read

# These two have an extra nape deformation and a separate full Blender sweep.
NAPE = {'0c24d4d891bb88bc', 'dd6c6f3a01eeb4f6'}
STUDIO = ('', 'Hair A | Swept straight', 'Hair B | Long wavy',
          'Brandon | Long hair', 'Brandon | swept-back groom')


def prepare(job):
    # All selections fit against the same, as yet unsculpted, rest scalp.
    class Ready(Exception):
        pass
    with patch.object(catalog_hair, 'install', side_effect=Ready):
        try:
            build.brandon_scene(dict(job, hair='c9b2e65a84ed2ed0'))
        except Ready:
            return bpy.context.scene
    raise RuntimeError('Expected the catalog fitting stage.')


def arrays(objects, row):
    data = {name: [] for name in ['xyz','radius','chest','tip','pieces']}
    bounds = [0]
    starts = []
    for ob in objects:
        cv = ob.data
        assert ob.type == 'CURVES' and ob.parent_bone == catalog_hair.SKULL
        bone = ob.parent.data.bones[ob.parent_bone]
        rest = bone.matrix_local.copy()
        rest.translation = bone.tail_local
        transform = ob.parent.matrix_world @ rest @ ob.matrix_parent_inverse @ ob.matrix_basis
        assert np.allclose(np.asarray(transform), np.eye(4), atol=1.e-6), ob.name
        xyz = hairline.positions(cv)
        radius = _read(cv.attributes['radius'].data, 'value', 1).ravel()
        offsets = _read(cv.curve_offset_data, 'value', 1, 'i4').ravel()
        assert offsets[0] == 0 and offsets[-1] == len(xyz) and np.diff(offsets).min() >= 2
        if ob.modifiers:
            assert len(ob.modifiers)==1 and ob.modifiers[0].node_group.name=='Brandon | Long hair drape'
            chest = _read(cv.attributes['ChestInfluence'].data, 'value', 1).ravel()
            tip = _read(cv.attributes['TipFlex'].data, 'vector')
        else:
            chest,tip = np.zeros(len(xyz),'f4'),np.zeros_like(xyz)
        key = ob.get('Catalog piece', ob.name.split(' | ')[-1])
        data['pieces'].append(key)
        for key,arr in [('xyz',xyz),('radius',radius),('chest',chest),('tip',tip)]:
            assert np.isfinite(arr).all() and len(arr)==len(xyz)
            data[key].append(arr)
        starts.append(offsets[:-1]+bounds[-1])
        bounds.append(bounds[-1]+len(xyz))
    if 'pieces' in row:
        assert sorted(row['pieces']) == sorted(data['pieces']), (row['root'],data['pieces'])
    starts.append(np.array(bounds[-1:], dtype='i4'))
    offsets = np.concatenate(starts)
    if 'strands' in row:
        assert len(offsets)==row['strands']+1, (row['root'],len(offsets)-1,row['strands'])
    pieces = np.asarray(data.pop('pieces'))
    result = {k:np.concatenate(v) for k,v in data.items()}
    if not result['chest'].any() and not result['tip'].any():
        result['chest'] = np.empty(0,'f4')
        result['tip'] = np.empty((0,3),'f4')
    return dict(result,offsets=offsets,pieces=pieces,bounds=np.array(bounds,'i4'))


def rows():
    cat = json.loads((ROOT/'public/hair/catalog.json').read_text(encoding='utf-8-sig'))
    styles = [dict(id=n,root='legacy'+str(n)) for n in (3,4)]
    styles.extend(r for r in cat['styles'] if r['root'] not in NAPE)
    priority = ('c9b2e65a84ed2ed0','af0d878fdd09d7d4','legacy3','legacy4',*catalog_hair.BUILTINS)
    return sorted(styles, key=lambda r: priority.index(r['root']) if r['root'] in priority else len(priority))


def run(args):
    assert 0 <= args.worker < args.workers
    job = json.loads(args.fixture.read_text(encoding='utf-8-sig'))
    lines = json.loads(args.lines.read_text(encoding='utf-8-sig')) if args.lines else {}
    todo = rows()[args.worker::args.workers]
    if args.roots:
        todo = [r for r in todo if r['root'] in args.roots]
    args.out.mkdir(exist_ok=True, parents=True)
    start = monotonic()
    scene = prepare(job)
    fit = catalog_hair.make_fitter(scene)
    print('PREPARED',len(todo),monotonic()-start,flush=True)
    for index,row in enumerate(todo):
        root = row['root']
        file = args.out / (root+'.npz')
        if file.exists():
            if args.resume:
                continue
            raise FileExistsError(file)
        slot = row['id'] if isinstance(row['id'],int) else catalog_hair.SLOT
        if slot == catalog_hair.SLOT:
            with patch.object(catalog_hair,'make_fitter',return_value=fit):
                objects = catalog_hair.install(scene,row)
        else:
            objects = [o for o in bpy.data.collections[STUDIO[slot]].objects if o.type=='CURVES']
        line = hairline.settings(lines.get(str(row['id'])))
        if line or slot==2:
            hairline.apply(scene,objects,line,slot=slot)
        if any(job['sculpt'].get(key) for key in face_sculpt._HEAD):
            face_sculpt._sculpt_groom(objects, job['sculpt'])
        result = arrays(objects,row)
        stage = file.with_suffix('.part')
        with stage.open('wb') as stream:
            np.savez(stream,**result)
        stage.rename(file)
        print('CACHED',root,index+1,len(result['offsets'])-1,len(result['xyz']),len(result['chest']),
              round(monotonic()-start,2),flush=True)
        del result
        if slot == catalog_hair.SLOT:
            # Unlink the temporary ID blocks created in this private scene.
            collection = objects[0].users_collection[0]
            assert collection.get('Catalog root') == root
            bpy.data.batch_remove([collection,*objects,*(obj.data for obj in objects)])


if __name__=='__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('fixture',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('worker',type=int)
    cli.add_argument('workers',type=int)
    cli.add_argument('--lines',type=Path)
    cli.add_argument('--roots',nargs='+')
    cli.add_argument('--resume',action='store_true')
    run(cli.parse_args(sys.argv[sys.argv.index('--')+1:]))
