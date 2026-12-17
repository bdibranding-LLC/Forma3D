"""Check every frame of every loaded scalp style against individual earrings."""
import json
import sys
from pathlib import Path
from time import monotonic

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'worker'))
from ear_comb import Comb, envelope, pivot
from ear_segments import EarCheck


def configs(archive, fixture):
    labels = archive['labels'].tolist()
    assert len(labels)==36 and len(set(labels))==36
    recipes = json.loads(fixture.read_text(encoding='utf8'))['piercings']
    jobs = {r['id']:r for r in recipes}
    assert set(labels)=={k+'-'+side for k in jobs for side in ('L','R')}
    expected = [(a['name'],i) for a in json.loads((ROOT/'public/moves.json').read_bytes())
                for i in range(a['frames'])]
    assert list(zip(archive['action'],archive['frame'])) == expected and len(expected)==5613
    boxes = {}
    for i,label in enumerate(labels):
        j = jobs[label[:-2]]
        sign = 1 if label.endswith('-L') else -1
        matrix = archive['rest_ears'][i].astype('f8')
        axis,angle,extra = pivot(j,sign,matrix)
        boxes[i] = envelope(archive[f'xyz{i}'],archive[f'tri{i}'],matrix,axis,max(angle,extra))
    return labels,boxes


def scan(path, check, labels, boxes):
    with np.load(path,allow_pickle=False) as f:
        p,r,c,o = (f[k] for k in ('xyz','radius','chest','offsets'))
        pieces = f['pieces'].tolist()
    assert p.shape==(len(r),3) and len(c) in (0,len(r))
    assert o[0]==0 and o[-1]==len(p) and np.diff(o).min()>=2
    assert np.isfinite(p).all() and np.isfinite(c).all() and np.isfinite(r).all() and r.min()>=0.
    comb = Comb(p,r,c,o)
    valid = np.ones(len(p),bool)
    valid[o[1:]-1] = False
    segments = np.flatnonzero(valid).astype('i4')
    assert len(segments)==len(p)-len(o)+1
    # Reject only segments which cannot enter either earring's occupied
    # volume at any time. A later bend may change x, so reinsert every
    # adjacent segment of each changed knot before the final query.
    results = {}
    for site in ('lobe','helix'):
        for sign,suffix in [(1,'-L'),(-1,'-R')]:
            idx = [i for i,l in enumerate(labels) if l.startswith(site+'-') and l.endswith(suffix)]
            lo,hi = check.bounds[idx,0].min(0),check.bounds[idx,1].max(0)
            possible = check.region(p,r,c,segments,lo-.0001,hi+.0001)
            for i in idx:
                dx = comb.fit(boxes[i],sign)
                ids = possible
                moved,peak = 0,0.
                if dx is not None:
                    assert np.isfinite(dx).all() and not dx[o[:-1]].any()
                    moved,peak = int(np.count_nonzero(dx)),float(np.abs(dx).max())
                    changed = np.flatnonzero(valid[:-1]&((dx[:-1]!=0)|(dx[1:]!=0)))
                    ids = np.union1d(ids,changed).astype('i4')
                adjusted = r
                if len(comb.taper):
                    adjusted = r.copy()
                    adjusted[comb.taper] *= .1
                # Include two micrometers beyond the modeled strand radius to
                # cover measured differences from the evaluated drape nodes.
                hits = check.hits(i,p,adjusted+.000002,c,ids,dx)
                results[labels[i]] = dict(moved=moved, tapered=len(comb.taper), peak=peak, contacts=len(hits), samples=hits[:8].tolist())
    # Also fit two real paired sets, with both sites worn simultaneously.
    for tag,styles in [('long',('lobe-cross-xl','helix-huggie')),('stack',('lobe-cross','helix-pave'))]:
        dx = np.zeros(len(p),'f4')
        adjusted = r.copy()
        pairs = []
        for sign,suffix in [(1,'-L'),(-1,'-R')]:
            group = [labels.index(style+suffix) for style in styles]
            pairs.extend(group)
            part = comb.fit([tile for i in group for tile in boxes[i]],sign)
            if part is not None:
                dx += part
            adjusted[comb.taper] *= .1
        assert np.isfinite(dx).all() and not dx[o[:-1]].any()
        for i in pairs:
            lo,hi = check.bounds[i]
            ids = check.region(p,adjusted,c,segments,lo-.0001,hi+.0001,dx)
            hits = check.hits(i,p,adjusted+.000002,c,ids,dx)
            results[tag+'/'+labels[i]] = dict(contacts=len(hits), samples=hits[:8].tolist())
    assert len(results)==len(labels)+8
    return dict(root=path.stem, pieces=pieces, strands=len(o)-1, knots=len(p),
                frames=len(check.delta), extraMicrometers=2, tests=results)


def main(folder,work,worker,n,destination,fixture,*roots):
    archive = dict(np.load(work/'motion.npz',allow_pickle=False))
    labels,boxes = configs(archive, fixture)
    check = EarCheck(archive)
    out = work/destination
    out.mkdir(exist_ok=True)
    assert 0<=worker<n
    files = [folder/(r+'.npz') for r in roots] if roots else sorted(folder.glob('*.npz'))
    # Start with the largest styles to keep worker load balanced.
    files.sort(key=lambda f:-f.stat().st_size)
    start = monotonic()
    for path in files[worker::n]:
        result = scan(path,check,labels,boxes)
        with (out/(path.stem+'.json')).open('x') as f:
            json.dump(result,f,separators=(',',':'))
        hits = {k:x['contacts'] for k,x in result['tests'].items() if x['contacts']}
        print('STYLE',path.stem,'contacts',hits,'at',round(monotonic()-start,2),flush=True)


if __name__=='__main__':
    folder,work,w,n,dest,job,*roots = sys.argv[1:]
    main(Path(folder),Path(work),int(w),int(n),dest,Path(job),*roots)
