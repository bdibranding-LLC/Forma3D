"""Validate a complete styled motion scan and write results per style and action."""
from pathlib import Path
import sys
import csv
import json


ROOT = Path(__file__).resolve().parents[1]
PREVIOUS = {'0c24d4d891bb88bc','dd6c6f3a01eeb4f6'}
SITES = ['round','princess','pave','disc','bezel','slim','huggie']


def unique(items):
    record = dict(items)
    if len(record)!=len(items):
        raise ValueError('Duplicate key in scan')
    return record


def summarize(source, destination):
    catalog = json.loads((ROOT/'public/hair/catalog.json').read_bytes())['styles']
    catalog = {s['root']:s for s in catalog if s['root'] not in PREVIOUS}
    catalog.update(legacy3=dict(label='Studio long'),legacy4=dict(label='Short'))
    if len(catalog)!=632 or set(catalog)!={f.stem for f in source.glob('*.json')}:
        raise ValueError('Missing or extra hairstyle results')
    actions = json.loads((ROOT/'public/moves.json').read_bytes())
    frames = sum(a['frames'] for a in actions)
    assert len(actions)==46 and frames==5613
    mounts = {f'{site}-{style}-{side}' for side in 'LR' for site in ('lobe','helix')
              for style in SITES+(['cross','cross-8','cross-28','cross-xl'] if site=='lobe' else [])}
    paired = {f'{tag}/{name}-{side}' for side in 'LR'
              for tag,names in [('long',['lobe-cross-xl','helix-huggie']),('stack',['lobe-cross','helix-pave'])]
              for name in names}
    rows = []
    for root,style in sorted(catalog.items(),key=lambda kv:kv[1]['label']):
        data = json.loads((source/(root+'.json')).read_bytes(),object_pairs_hook=unique)
        assert data['root']==root and data['frames']==frames and data['extraMicrometers']==2
        assert data['knots']>=2*data['strands']>0 and data['pieces']
        if 'strands' in style:
            assert style['strands']==data['strands']
            assert sorted(style['pieces'])==sorted(data['pieces'])
        tests = data['tests']
        assert set(tests)==mounts|paired
        for label,record in tests.items():
            if record['contacts']!=0 or record['samples']!=[]:
                raise ValueError(f'Contact in {root} {label}: {record}')
        status = ' / '.join(label for label,flag in [
            ('missing pieces',style.get('missingPieces')),
            ('unverified attachment frame','Unsupported attachment frame' in style.get('flags',[])),
            ('fallback widths',style.get('approxWidths'))] if flag)
        rows.append([root,style['label'],len(data['pieces']),data['strands'],data['knots'],status,
                     len(actions),frames,len(mounts),len(paired),frames*len(tests),
                     sum(tests[k]['moved']>0 for k in mounts),sum(tests[k]['tapered'] for k in mounts),
                     round(max(tests[k]['peak'] for k in mounts)*1000,3),0])
    destination.mkdir(exist_ok=True,parents=True)
    with (destination/'hairstyles.csv').open('x',encoding='utf-8',newline='') as f:
        table = csv.writer(f)
        table.writerow(['styleId','catalogLabel','pieces','strands','knots','sourceNotes',
                        'actions','frames','individualMounts','mountsInPairedSets','mountFrames',
                        'individualMountsWithBends','rootTapersAcrossIndividualMounts','peakBendMm','contacts'])
        table.writerows(rows)
    with (destination/'animations.csv').open('x',encoding='utf-8',newline='') as f:
        table = csv.writer(f)
        table.writerow(['action','frames','styles','styleFrames','mountFrames','contacts'])
        for a in actions:
            count = a['frames']*len(rows)
            table.writerow([a['name'],a['frames'],len(rows),count,count*(len(mounts)+len(paired)),0])
    print(len(rows),'styles',sum(r[3] for r in rows),'strands',sum(r[4] for r in rows),'points',
          sum(r[10] for r in rows),'mount frames',sum(r[12] for r in rows),'root tapers',
          max(r[13] for r in rows),'max bend mm')


if __name__=='__main__':
    summarize(Path(sys.argv[1]),Path(sys.argv[2]))
