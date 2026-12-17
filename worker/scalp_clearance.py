"""Reversible scalp clearance after the original shoulder drape."""
import json

import bpy
import numpy as np

from catalog_hair import SKULL, put_attribute
from ear_comb import Comb, envelope, pivot
from groom_clearance import _Group
from head_surface import _read

_LABEL = 'Forma | Earring clearance'
_FIELD = 'FormaEarOffset'
_TAPER = 'FormaEarRootTaper'
_STYLES = {'round','princess','pave','disc','bezel','slim','huggie','cross'}


def _boxes(scene, items):
    rig = scene.objects['BodyRig']
    pose = rig.data.pose_position
    boxes = {1:[], -1:[]}
    try:
        rig.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        for item,recipe in items:
            sign = 1 if json.loads(item['Forma anchor'])['side']=='left' else -1
            matrix = np.array(item.matrix_world)
            axis, shoulder, chest = pivot(recipe, sign, matrix)
            xyz = _read(item.data.vertices,'co')
            faces = _read(item.data.loop_triangles,'vertices',3,'i4')
            boxes[sign].extend(envelope(xyz, faces, matrix, axis, max(shoulder, chest)))
    finally:
        rig.data.pose_position = pose
        bpy.context.view_layer.update()
    return boxes


def _node_group(taper):
    g = _Group(_LABEL)
    distance = g.node('GeometryNodeInputNamedAttribute',0,1,_FIELD,data_type='FLOAT')
    offset = g.node('ShaderNodeCombineXYZ',1,1,distance,0.,0.)
    group = g.finish(2,offset)
    if taper:
        # Root centers are fixed. Narrow only the end of a fiber that
        # would graze the inside of the moving hinge.
        output = next(n for n in group.nodes if n.type=='GROUP_OUTPUT')
        geometry = output.inputs['Geometry'].links[0].from_socket
        mask = g.node('GeometryNodeInputNamedAttribute',1,-1,_TAPER,data_type='BOOLEAN')
        radius = g.node('GeometryNodeInputRadius',1,-2)
        tip = g.math('MULTIPLY',2,-2,radius,.1)
        curved = g.node('GeometryNodeSetCurveRadius',3,1,geometry,mask,tip)
        output.location.x += 204
        group.links.new(curved,output.inputs['Geometry'])
    return group


def part_scalp(scene, jewelry):
    """Fit all earrings on one side together. Never bake an evaluated pose."""
    if not scene.get('Hair style'):
        return
    items = [(o,json.loads(o['Forma piercing'])) for o in jewelry]
    items = [(o,r) for o,r in items if r['site'] in ('lobe','helix') and r['style'] in _STYLES]
    if not items:
        return
    boxes = _boxes(scene,items)
    nodes = {}
    for obj in scene.objects:
        if (obj.type!='CURVES' or obj.hide_render or obj.parent_bone!=SKULL or
                obj.modifiers.get(_LABEL)):
            continue
        cv = obj.data
        xyz = _read(cv.attributes['position'].data,'vector')
        radius = _read(cv.attributes['radius'].data,'value',1).ravel()
        offsets = _read(cv.curve_offset_data,'value',1,'i4').ravel()
        chest = (_read(cv.attributes['ChestInfluence'].data,'value',1).ravel()
                 if obj.modifiers.get('Drape over shoulders') else ())
        comb = Comb(xyz,radius,chest,offsets)
        dx = np.zeros(len(xyz),'f4')
        taper = np.zeros(len(xyz),bool)
        for sign,tiles in boxes.items():
            if tiles:
                change = comb.fit(tiles,sign)
                taper[comb.taper] = True
                if change is not None:
                    dx += change
        narrow = bool(np.any(taper))
        if not np.any(dx) and not narrow:
            continue
        if cv.users>1:
            obj.data = cv = cv.copy()
        put_attribute(cv,_FIELD,'FLOAT','POINT','value',dx)
        if narrow:
            mask = cv.attributes.new(_TAPER,'BOOLEAN','POINT')
            mask.data.foreach_set('value',taper)
        cv.update_tag()
        if narrow not in nodes:
            nodes[narrow] = _node_group(narrow)
        obj.modifiers.new(_LABEL,'NODES').node_group = nodes[narrow]
    bpy.context.view_layer.update()
