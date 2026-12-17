"""Bake companion strand files for the photo-fitted mouth on the editable rig.

Run with Blender --background --factory-startup --python blender/export_lip_groom.py.
Preserve the source FHR2 cuts and use one jaw-frame correction for all poses.
"""
import json
from pathlib import Path
import struct
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT/'worker'))
from beard_fit import _FIBERS
from lip_detail import photo_offset

STUDIO = ROOT/'public/studio'
HEADER = struct.Struct('<4sII6f')


def export(file, attachment):
    data = (STUDIO/file).read_bytes()
    magic, guides, n, *bounds = HEADER.unpack_from(data)
    start = HEADER.size + 4*guides
    if magic!=b'FHR2' or n!=guides*8 or len(data)!=start+7*n:
        raise ValueError('Unrecognized beard data')
    old = np.frombuffer(data, '<u2', n*3, start).reshape(n,3)
    xyz = old*bounds[3:]+bounds[:3]
    front = xyz @ attachment[:3,:3].T + attachment[:3,3]
    frame = front[:,[0,2,1]]*(1000.,-1000.,1000.)
    offset = photo_offset(frame)
    move = offset[:,[0,2,1]]*(.001,.001,-.001)
    result = xyz + move @ np.linalg.inv(attachment[:3,:3].T)
    lo, scale = np.asarray(bounds).reshape(2,3)
    quant = np.rint((result-lo)/scale)
    if quant.max()>65535 or quant.min()<0:
        lo = result.min(axis=0).astype('f4')
        scale = (np.ptp(result,axis=0)/65535).astype('f4')
        quant = np.rint((result-lo)/scale)
    packed = np.clip(quant,0,65535).astype('<u2')
    error = float(np.linalg.norm(packed*scale+lo-result,axis=1).max()*1000.)
    if error>.004 or not np.isfinite(error):
        raise ValueError('Insufficient precision for beard guide adjustment')
    output = HEADER.pack(magic,guides,n,*lo,*scale)+data[HEADER.size:start]+packed.tobytes()+data[-n:]
    (STUDIO/'photo-lips'/file).write_bytes(output)
    print(file, guides, 'strands, adjusted knots', np.count_nonzero(offset[:,2]), 'max error mm',error)


if __name__=='__main__':
    pose = json.loads((STUDIO/'poses.json').read_bytes())['a']
    attachment = np.asarray(pose['hairMatrix']).reshape(4,4).T
    (STUDIO/'photo-lips').mkdir(exist_ok=True)
    for file in _FIBERS.values():
        export(file,attachment)
