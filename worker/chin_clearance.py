"""Let the lower beard give under pressure from the fitted crew neck."""
import bpy
import numpy as np

from necklace_motion import _marker
from beard_fit import _coords, _ramp

_KEY = 'Forma | Collar pressure'


def _probe(scene, shirt, x, suffix):
    # A pair of coincident markers in skull space. Only the second follows
    # the nearest cloth triangle, so their distance measures actual clearance.
    def mark(label):
        return _marker(scene, scene.objects['BodyRig'], 'DEF-spine.006',
                       (x, -.111, 1.561), label + suffix)
    source, target = mark('Jaw rest '), mark('Cloth contact ')
    wrap = target.constraints.new('SHRINKWRAP')
    wrap.target = shirt
    wrap.shrinkwrap_type = 'NEAREST_SURFACE'
    return source, target


def _offset(p):
    x, y, z = p.T * 1000
    width = abs(x+5)
    front = np.maximum(-y-111., 0)
    target = 1551. + np.maximum(width-16., 0)*.37 + front*.48
    pressure = _ramp(1577., 1555., z)*_ramp(-41., -80., y)*_ramp(78., 53., width)
    rise = pressure * np.maximum(0., target-z)*.94
    # As the chin turns into the roll of the collar, the two outer edges
    # fold slightly inwards as well. Keep the middle and upper lip free.
    cheek = np.exp(-((width-69.)/11.)**2 - ((y+65.)/14.)**2 - ((z-1579.)/12.)**2)
    corner = np.exp(-((width-48.)/12.)**2 - ((y+109.)/12.)**2 - ((z-1563.)/10.)**2)
    fold = np.sign(x+5) * (4.*cheek + 1.5*corner)
    return np.column_stack((-fold, .10*rise+corner, rise+2.*corner+2.*cheek))*.001


def fit(scene):
    shirt = scene.objects.get('shirt01_Shirt_M_0')
    if not shirt or shirt.hide_render or not shirt.modifiers.get('Forma | Follow body'):
        shirt = scene.objects.get('Brandon | petrol crew neck')
    if not shirt or shirt.hide_render:
        return
    objects = [o for o in scene.objects if not o.hide_render and
               o.name in ('Me3D beard | trimmed cosmetic perimeter','Forma | Inner chin fibers') and
               o.data.shape_keys and not o.data.shape_keys.key_blocks.get(_KEY)]
    if not objects:
        return
    rig = scene.objects['BodyRig']
    pose = rig.data.pose_position
    try:
        rig.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        probes = None
        for obj in objects:
            basis = _coords(obj.data.shape_keys.key_blocks[0].data)
            p = _coords(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices)
            m = np.asarray(obj.matrix_world)
            delta = _offset(p @ m[:3, :3].T + m[:3, 3])
            if np.max(delta[:, 2]) < .001:
                continue
            if probes is None:
                probes = [_probe(scene, shirt, x, s) for x, s in [(-.006,'middle'),(-.043,'R'),(.032,'L')]]
            key = obj.shape_key_add(name=_KEY, from_mix=False)
            key.data.foreach_set('co', np.ascontiguousarray(basis + delta @ np.linalg.inv(m[:3, :3]).T, dtype='f4').ravel())
            driver = key.driver_add('value').driver
            for (source, target), label in zip(probes, ('gap','right','left')):
                v = driver.variables.new()
                v.name = label
                v.type = 'LOC_DIFF'
                v.targets[0].id, v.targets[1].id = source, target
            driver.expression = 'min(1,max(0,(0.065-min(gap,right+.011,left+.011))/.042))'
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()
