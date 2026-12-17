"""Verify an installed Forma catalog and all full-resolution pieces. Standard Python 3."""
import hashlib,json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

app=Path(__file__).resolve().parents[1]
folder=app/'studio'/'hair'
def read(file):return json.loads(file.read_bytes())
def verify(entry):
    key,row=entry
    path=folder/'pieces'/(key+'.npz')
    if path.stat().st_size!=row['bytes'] or hashlib.sha256(path.read_bytes()).hexdigest()!=row['sha256']:
        raise RuntimeError('Mismatched file '+path.name)
    return row['strands']
def main():
    hashes=read(folder/'piece-hashes.json')
    styles=read(app/'public'/'hair'/'catalog.json')['styles']
    ids={s['root'] for s in styles}
    for tree in ('public','dist'):
        where=app/tree/'hair'
        rows=read(where/'forma-tags.json')['styles']
        assert ids=={s['root'] for s in rows} and len(rows)==len(styles)
        for key in ids:
            assert (where/'models'/(key+'.hair')).stat().st_size>36
            assert (where/'views'/(key+'.jpg')).stat().st_size>100
            assert (where/'portraits'/(key+'.jpg')).stat().st_size>100
        for key in list(ids)+['studio-'+str(i) for i in range(1,5)]:
            path=where/'dense'/(key+'.hair')
            with path.open('rb') as f:
                header=f.read(36)
            assert header[:4]==b'FHR2' and len(header)==36
            count=int.from_bytes(header[4:8],'little')
            points=int.from_bytes(header[8:12],'little')
            assert count>0 and points>=2*count and path.stat().st_size==36+4*count+7*points
    requested={s['frame']+'-'+p for s in styles for p in s['pieces']}
    assert requested==set(hashes)
    with ThreadPoolExecutor(max_workers=4) as pool:
        count=sum(pool.map(verify,hashes.items()))
    print(f'Checked {len(ids)} styles, {len(hashes)} full piece hashes and {count:,} unique strands.')
if __name__=='__main__':main()
