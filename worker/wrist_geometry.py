"""Read the exact same indexed, material-separated wrist meshes as the viewer."""
import json
from jewelry_geometry import ROOT, geometry

import numpy as np

FIT = json.loads((ROOT/'src/wristFit.json').read_text())


def placement(piece):
    fit = FIT[piece['kind']]
    m = np.eye(4)
    m[:3,3] = [fit['x'] * (1 if piece['side']=='left' else -1), fit['y'], fit['z']]
    return m


def solve(pieces):
    jobs = [dict(piece=p, rx=FIT[p['kind']]['rx'], rz=FIT[p['kind']]['rz']) for p in pieces]
    return geometry('build_wrist.mjs', jobs)
