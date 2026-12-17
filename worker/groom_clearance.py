"""Reversible nape and collar fit for the Brandon catalog's tied-back grooms.

Both modifiers act on the evaluated surface in skull space. Neither rewrites
a strand, rest mesh, rig or animation. Positions are metres in the v48 bind pose.
"""
import bpy
import numpy as np

from catalog_hair import put_attribute, smooth, SKULL
from necklace_motion import _marker

_LOOSE = {'0c24d4d891bb88bc': '68d611b19e2c4d94', 'dd6c6f3a01eeb4f6': 'd82a341409079d74'}
_BRAID = '3cd4e4cc2fa10dca'
_CENTRE = (-.007, 0., 1.655)
_SCALE = (1., 1., .92)
_LABEL = 'Forma | Nape clearance'
_PANELS = {'Jacket_Hood': 8856, 'Jacket_Fleece': 42712, 'Jacket_Seams': 13752,
           'shirt01_Shirt_M_0': 23013, 'Brandon | petrol crew neck': 14864}


class _Group:
    """Small shared Geometry Nodes graph. All sockets use native Blender nodes."""
    def __init__(self, name):
        g = self.group = bpy.data.node_groups.new(name, 'GeometryNodeTree')
        for io in ('INPUT', 'OUTPUT'):
            g.interface.new_socket(name='Geometry', in_out=io, socket_type='NodeSocketGeometry')
        self.position = self.node('GeometryNodeInputPosition', 0, 0)

    def node(self, kind, col, row, *args, out=0, **props):
        n = self.group.nodes.new(kind)
        n.location = (col * 204, row * 328)
        for key, value in props.items():
            setattr(n, key, value)
        for i, value in enumerate(args):
            if isinstance(value, bpy.types.NodeSocket):
                self.group.links.new(value, n.inputs[i])
            elif value is not None:
                n.inputs[i].default_value = value
        return n.outputs[out]

    def vec(self, op, col, row, *args):
        return self.node('ShaderNodeVectorMath', col, row, *args, operation=op,
                         out=1 if op == 'LENGTH' else 0)

    def math(self, op, col, row, *args):
        return self.node('ShaderNodeMath', col, row, *args, operation=op)

    def finish(self, col, delta):
        incoming = self.node('NodeGroupInput', col - 1, 2)
        geometry = self.node('GeometryNodeSetPosition', col, 1, incoming, None, None, delta)
        out = self.group.nodes.new('NodeGroupOutput')
        out.location = ((col + 1) * 204, 328)
        self.group.links.new(geometry, out.inputs['Geometry'])
        return self.group


def _panels(scene):
    # Keep the same continuous displacement at each layer and seam. Pressure
    # fades to zero before the ear and across the shoulder. There is no force
    # on the front opening or on the chain resting against the neck.
    origin = _marker(scene, scene.objects['BodyRig'], SKULL, _CENTRE, 'Nape centre')
    g = _Group('Forma | Flex collar behind head')
    frame = g.node('GeometryNodeObjectInfo', 0, 1, origin, transform_space='RELATIVE')
    inverse = g.node('FunctionNodeInvertMatrix', 1, 1, frame)
    q = g.node('FunctionNodeTransformPoint', 2, 0, g.position, inverse)
    dist = g.vec('LENGTH', 4, 1, g.vec('MULTIPLY', 3, 1, q, _SCALE))
    behind = g.node('ShaderNodeSeparateXYZ', 3, -1, q, out=1)
    rear = g.node('ShaderNodeMapRange', 4, -1, behind, .020, .065, 0., 1.,
                  interpolation_type='SMOOTHSTEP', clamp=True)
    pressure = g.node('ShaderNodeMapRange', 5, 1, dist, .141, .0001, 0., .1409 * .54, clamp=True)
    weight = g.math('MULTIPLY', 6, 0, rear, pressure)
    fraction = g.math('DIVIDE', 7, 0, weight, dist)
    centre = frame.node.outputs['Location']
    delta = g.vec('SUBTRACT', 7, -1, g.position, centre)
    return g.finish(9, g.vec('SCALE', 8, 0, delta, None, None, fraction))


def _locks(scene):
    # As the shoulders rise in head space, the ends settle over the roll of
    # the collar. Follow the existing drape and sway, with a shorter free end.
    g = _Group('Forma | Fold locks over collar')
    back = scene.objects['Brandon | Upper back anchor']
    frame = g.node('GeometryNodeObjectInfo', 0, 2, back, transform_space='RELATIVE')
    point = g.node('FunctionNodeTransformPoint', 1, 2, (0., .06, 1.54), frame)
    height = g.node('ShaderNodeSeparateXYZ', 2, 2, point, out=2)
    lift = g.node('ShaderNodeMapRange', 3, 2, height, 1.54, 1.60, 0., 1., clamp=True)

    def attr(name, row):
        return g.node('GeometryNodeInputNamedAttribute', 1, row, name, data_type='FLOAT_VECTOR')

    drape = g.vec('SUBTRACT', 2, 0, attr('NapeBind', 0), g.position)
    damped = g.vec('SCALE', 3, 0, drape, None, None, .89)
    folded = g.vec('SCALE', 4, 1, attr('NapeBend', 1), None, None, lift)
    rest = g.vec('ADD', 4, 0, damped, attr('NapeRest', -1))
    return g.finish(6, g.vec('ADD', 5, 0, rest, folded))


def _prepare(obj):
    cv = obj.data
    p = np.empty((len(cv.points), 3), dtype='f4')
    cv.attributes['position'].data.foreach_get('vector', p.ravel())
    roots = np.arange(0, len(p), len(p)//len(cv.curves))
    # Long ends and the short braid at the nape have different free lengths.
    # Leave the individual roots, the woven crown and the hairline fixed.
    q = p.copy()
    if obj['Catalog piece'] != _BRAID:
        free = smooth((1.635 - p[:, 2]) / .108) * smooth((p[:, 1] - .012) / .020)
        q[:, 1] += .035 * free
        q[:, 2] += .060 * free
    radial = q - _CENTRE
    distance = np.linalg.norm(radial * _SCALE, axis=1)
    def comb(radius):
        shift = .94 * np.maximum(0., distance - radius) / np.maximum(distance, 1.e-6)
        bend = q - p - radial * shift[:, None]
        if obj['Catalog piece'] == _BRAID:
            bend *= smooth((p[:, 1] - .035) / .04)[:, None]
        bend[roots] = 0.
        return bend
    rest, tucked = (comb(.126), comb(.106)) if obj['Catalog piece'] == _BRAID else (comb(.119), comb(.094))
    for key, data in [('NapeBind', p), ('NapeRest', rest), ('NapeBend', tucked - rest)]:
        put_attribute(cv, key, 'FLOAT_VECTOR', 'POINT', 'vector', data)


def _fitted_panel(obj, static_top):
    # Visible layers can be exported independently. Match each evaluated
    # layer's source topology and binding before installing the modifier.
    if not obj or obj.hide_render or obj.type != 'MESH' or len(obj.data.vertices) != _PANELS[obj.name]:
        return False
    if obj.name == 'Brandon | petrol crew neck':
        binding = obj.modifiers.get('Brandon | body deformation')
    elif static_top:
        # The fitted still renderer bakes the selected A/T/relaxed pose.
        return True
    else:
        binding = obj.modifiers.get('Forma | Follow body')
    return bool(binding and binding.type == 'ARMATURE' and binding.object and binding.object.name == 'BodyRig')


def clear_collar(scene, *, static_top=False):
    """Add the two corrections to a fitted export, once and only for matching pieces."""
    loose = _LOOSE.get(scene.get('Forma hair root'))
    if loose is None:
        return
    targets = [o for o in scene.objects if o.type == 'CURVES' and o.get('Catalog piece') in (loose, _BRAID)]
    if not targets or any(o.modifiers.get(_LABEL) for o in targets):
        return
    panels = [scene.objects.get(k) for k in _PANELS]
    panels = [o for o in panels if _fitted_panel(o, static_top)]
    if not panels:
        return
    collar = _panels(scene)
    for o in panels:
        o.modifiers.new(_LABEL, 'NODES').node_group = collar
    hair = _locks(scene)
    for o in targets:
        _prepare(o)
        o.modifiers.new(_LABEL, 'NODES').node_group = hair
    bpy.context.view_layer.update()
