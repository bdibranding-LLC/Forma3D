"""Bound the fitted hair drape over the entire action library, in skull space.

The location of a point influenced by the upper back is affine before its
per-knot weight is applied. Interpolating minima at cell corners gives a
lower bound throughout each cell. Interpolated maxima give an upper bound.
"""
import json
from pathlib import Path
import sys
import numpy as np


def calibration(motion):
    data = np.load(motion, allow_pickle=False)
    assert len(data['frame']) == 5613 and not np.any(data['sway'])
    delta = (np.linalg.inv(data['skull'].astype('f8')) @ data['back'] - np.eye(4))[:,:3]
    axes = [[-200,-120,-80,-40,0,40,80,120,200],
            [-200,-120,-60,-30,0,30,60,120,200],
            [1100,1300,1400,1450,1500,1530,1550,1570,1600,1680]]
    grid = np.stack(np.meshgrid(*axes, indexing='ij'), axis=-1).reshape(-1,3)
    # Quantize outwards in tenths of a millimeter.
    extrema = []
    for p in grid:
        samples = delta @ np.r_[p*0.001,1.]
        extrema.append(np.r_[np.floor(10000*samples.min(0)),np.ceil(10000*samples.max(0))])
    slope = np.ceil(10000*np.abs(delta[:,:,:3]).max(0)).astype(int)
    return dict(axes=axes,slope=slope.tolist(),bounds=np.array(extrema,dtype=int).tolist())


if __name__ == '__main__':
    out = Path(__file__).resolve().parents[1] / 'worker' / 'ear_drape.json'
    out.write_text(json.dumps(calibration(sys.argv[1]),separators=(',',':'))+'\n',encoding='utf-8')
