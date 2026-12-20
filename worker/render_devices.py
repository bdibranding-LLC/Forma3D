"""Probe or select Cycles devices without saving Blender user preferences."""
from hashlib import sha256
import json
import os

import bpy

BACKENDS = ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI')


def key(device):
    # The label is not unique on machines with multiple identical GPUs.
    return device.type + ':' + sha256(device.id.encode()).hexdigest()[:16]


def available(prefs, backend):
    try:
        prefs.compute_device_type = backend
        return [d for d in prefs.get_devices_for_type(backend) if d.type == backend]
    except (RuntimeError, TypeError):
        return []


def select(scene):
    choice = os.environ.get('FORMA_DEVICE', 'auto')
    if choice != 'cpu':
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for backend in BACKENDS:
            if choice != 'auto' and not choice.startswith(backend + ':'):
                continue
            devices = available(prefs, backend)
            selected = {key(d) for d in devices if choice == 'auto' or choice == key(d)}
            if selected:
                for device in prefs.devices:
                    device.use = key(device) in selected
                scene.cycles.device = 'GPU'
                return backend
        if choice != 'auto':
            raise ValueError('Selected GPU unavailable. Test Blender again or choose Automatic in Settings.')
    scene.cycles.device = 'CPU'
    return 'CPU'


if __name__ == '__main__':
    preferences = bpy.context.preferences.addons['cycles'].preferences
    records = [dict(id=key(d), name=d.name, backend=backend)
               for backend in BACKENDS for d in available(preferences, backend)]
    print('FORMA_CYCLES', json.dumps(dict(version=bpy.app.version_string, devices=records)), flush=True)
