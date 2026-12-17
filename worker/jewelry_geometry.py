"""Decode indexed material groups shared by the viewport and Blender."""
import json
from pathlib import Path
import shutil
import subprocess

import numpy as np

ROOT = Path(__file__).resolve().parents[1]


def geometry(bridge, jobs):
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node.js is required to build jewelry.')
    result = subprocess.run([node, str(ROOT/'tools'/bridge)], cwd=ROOT,
                            input=json.dumps(jobs, allow_nan=False).encode(), capture_output=True,
                            timeout=120, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if result.returncode:
        raise ValueError('Could not build jewelry. '+result.stderr.decode('utf8','replace')[:480])
    header, data = result.stdout.split(b'\n',1)
    groups = json.loads(header)
    offset = 0
    for group in groups:
        for part in group:
            for key in ('xyz','normals','ids'):
                faces = key == 'ids'
                count = part['triangles' if faces else 'vertices']
                a = np.frombuffer(data, '<u4' if faces else '<f4', count*3, offset).reshape(-1,3)
                if not count or not np.isfinite(a).all() or (faces and a.max() >= part['vertices']):
                    raise ValueError('Invalid jewelry geometry.')
                part[key] = a
                offset += a.nbytes
    if len(groups)!=len(jobs) or offset != len(data):
        raise ValueError('Unexpected jewelry output size.')
    return groups
