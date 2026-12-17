"""Extract full fitted scalp guides of all 634 Brandon hairstyles, including nape keys.

Run in Blender with a fresh output directory and the same fixture, hairline
settings and action tape used for the other wrist checks. The current 46
actions have no follow-through track, checked here and by the scanner.
"""
import argparse
import json
from pathlib import Path
import shutil
import sys
from unittest.mock import patch

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import catalog_ear_hair as source
from groom_clearance import _LOOSE, _BRAID, _prepare
from head_surface import _read


def run(cli):
    job = json.loads(cli.fixture.read_text(encoding='utf-8-sig'))
    with np.load(cli.motion, allow_pickle=False) as tape:
        assert not np.any(tape['sway'])
        recipe = json.loads(str(tape['recipe']))
        assert all(recipe[k] == job[k] for k in recipe)
    assert cli.out.parent.is_dir()
    rows = source.rows()
    catalog = json.loads((source.ROOT/'public/hair/catalog.json').read_bytes())
    rows.extend(s for s in catalog['styles'] if s['root'] in _LOOSE)
    assert len(rows) == len({s['root'] for s in rows}) == 634
    # Give the longest cuts to workers first. Stride subdivision still
    # guarantees each style is created once and each worker owns its scene.
    rows.sort(key=lambda s:-s.get('strands',200000))
    original = source.arrays

    def capture(objects, row):
        if shutil.disk_usage(cli.out).free < 5_750_000_000:
            raise OSError('Not enough free cache space')
        data = original(objects,row)
        del data['tip']
        if row['root'] in _LOOSE:
            special = {_LOOSE[row['root']],_BRAID}
            for i,ob in enumerate(objects):
                if str(data['pieces'][i]) not in special:
                    continue
                _prepare(ob)
                cv = ob.data
                for name in ('NapeRest','NapeBend'):
                    data[name+str(i)] = _read(cv.attributes[name].data,'vector')
                a,b = data['bounds'][i:i+2]
                np.testing.assert_array_equal(data['xyz'][a:b],
                    _read(cv.attributes['NapeBind'].data,'vector'))
            assert any(k.startswith('NapeRest') for k in data)
        return data

    # Reuse the exact exporter, sculpt and hairline sequence. The hooks
    # are confined to this single scratch Blender process and are restored.
    with patch.object(source,'rows',return_value=rows), patch.object(source,'arrays',side_effect=capture):
        source.run(cli)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('fixture',type=Path)
    parser.add_argument('motion',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('worker',type=int)
    parser.add_argument('workers',type=int)
    parser.add_argument('--lines',type=Path)
    parser.add_argument('--roots',nargs='+')
    parser.add_argument('--resume',action='store_true')
    run(parser.parse_args(sys.argv[sys.argv.index('--')+1:]))
