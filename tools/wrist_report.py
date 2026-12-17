"""Check motion and hairstyle coverage, then emit per-action wrist results.
Run with Blender's bundled Python and a path to the scan directory.
"""
from collections import Counter
import csv
from hashlib import sha256
import json
from pathlib import Path
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'worker'))
from wrist_geometry import placement, solve

PASSES = {'rolledStack':'stack','finalShirt':'stack','rolledBracelet':'bracelet','rolledWatch':'watch'}


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def report(folder):
    catalog = read(ROOT/'public/moves.json')
    frames = {a['name']:a['frames'] for a in catalog}
    base = np.load(folder/'bases.npz')
    archive = np.load(folder/'wrists.npz')
    assert len(frames)==46 and sum(frames.values())==5613
    labels, poses = base['action'], base['matrices']
    assert np.array_equal(archive['frame'],base['frame'])
    assert np.array_equal(archive['action'],labels)
    hair = read(folder/'hair/hoodie/result.json')
    assert hair['styles']==634 and not hair['collisions']
    for path,key in [('bases.npz','bases'),('wrists.npz','meshes')]:
        assert sha256((folder/path).read_bytes()).hexdigest()==hair['inputs'][key]
    recipes = [dict(id=side+'-'+s,side=side,kind=kind,style=s,enabled=True,metal='#eeeeee',
                    band='#444444',dial='#101010',roughness=.23)
               for side in ('left','right') for kind,styles in
               [('watch',['classic','digital','diver']),('bracelet',['chain','beads','cuff'])]
               for s in styles]
    mounts = archive['matrices']
    for j,(p,group) in enumerate(zip(recipes,solve(recipes))):
        assert archive['labels'][j]==p['id'].replace('-','')
        assert np.array_equal(mounts[:,j], poses[:,j//6] @ placement(p))
        offset,tri = 0,[]
        for g in group:
            tri.append(g['ids']+offset)
            offset += len(g['xyz'])
        assert np.array_equal(np.vstack(tri),archive['tri'+str(j)])
        assert np.array_equal(np.vstack([g['xyz'] for g in group]),archive['xyz'+str(j)])
    assert hair['testsPerHairCondition']==634*len(labels)*len(recipes)
    total = Counter()
    rows = []
    for action,count in frames.items():
        selected = labels==action
        assert np.array_equal(base['frame'][selected],np.arange(count))
        for name,mode in PASSES.items():
            result = read(folder/name/(action+'.json'))
            assert result['mode']==mode and result['frames']==count and result['action']==action
            assert np.array_equal(poses[selected],np.load(folder/name/(action+'.npy'))), (name,action)
            expected = [p['id'] for p in recipes if mode in ('stack',p['kind'])]
            assert expected==result['items']
            assert {'Human','Beard','Fibers','Chain','Bail','Bezel','Stone','Shirt','Pants',
                    'Helix L','Helix R','Lobe L','Lobe R'} <= set(result['surfaces'])
            assert ('Fleece' in result['surfaces'])==(name!='finalShirt')
            assert result['maxTransformError'] < .00005
            total.update(str(hit[2]) for hit in result['hits'])
            rows.append(dict(action=action,outfit='shirt' if name=='finalShirt' else 'hoodie over shirt',
                             mode=mode,frames=count,items=len(expected),surfaces=len(result['surfaces']),
                             contacts=len(result['hits']),maxTransformError=result['maxTransformError']))
    with (folder/'wrist-actions.csv').open('w',newline='') as file:
        writer = csv.DictWriter(file,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    summary = dict(actions=len(frames),wholeFrames=len(labels),passes=list(PASSES),
                   itemFrames=sum(r['items']*r['frames'] for r in rows),
                   maxTransformError=max(r['maxTransformError'] for r in rows),
                   contacts=dict(total),hairStyles=hair['styles'],
                   hairCombinations=hair['testsWithAndWithoutEarrings'],
                   hairMinimumBoundMm=hair['conservativeLowerBoundMm'],
                   hairContacts=len(hair['collisions']))
    (folder/'wrist-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary))
    if total:
        raise SystemExit('Contacts remain')


if __name__=='__main__':
    report(Path(sys.argv[1]))
