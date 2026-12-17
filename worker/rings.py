"""Rigid finger jewelry with local, non-destructive clearance on Brandon."""
import json

import bpy
from mathutils import Matrix
import numpy as np

from catalog_hair import put_attribute
from groom_clearance import _Group
from jewelry_geometry import ROOT, geometry
from wristwear import _jewel, _xyz

FIT = json.loads((ROOT/'src/ringFit.json').read_text())
FINGERS = ('thumb','index','middle','ring','pinky')


def _anchor(scene, rig, spec, name):
    marker = bpy.data.objects.new('Forma | '+name,None)
    scene.collection.objects.link(marker)
    marker.parent = rig
    marker.parent_type = 'BONE'
    marker.parent_bone = spec['bone']
    marker.matrix_parent_inverse = Matrix.Identity(4)
    marker.matrix_basis = Matrix(np.reshape(spec['basis'],(4,4)))
    marker.empty_display_size = .001
    marker.hide_render = marker.hide_select = True
    marker.hide_set(True)
    return marker


def _space(target, neighbor, distance, influence=1.):
    c = target.constraints.new('LIMIT_DISTANCE')
    c.name = 'Forma | Band separation'
    c.target = neighbor
    c.limit_mode = 'LIMITDIST_OUTSIDE'
    c.distance = distance
    c.influence = influence


def _contact(skin, source, mount, key, fit, worn):
    # Use the original bone frame for pressure. Move that same patch with
    # the jewelry only if adjacent fingers would squeeze the bands together.
    g = _Group('Forma | Finger fit '+key.split('.')[-1])
    frame = g.node('GeometryNodeObjectInfo',0,1,source,transform_space='RELATIVE')
    target = g.node('GeometryNodeObjectInfo',0,2,mount,transform_space='RELATIVE')
    offset = g.vec('SUBTRACT',1,2,target.node.outputs['Location'],frame.node.outputs['Location'])
    if worn:
        inv = g.node('FunctionNodeInvertMatrix',1,1,frame)
        q = g.node('FunctionNodeTransformPoint',2,0,g.position,inv)
        radial = g.vec('MULTIPLY',3,0,q,(1/fit['rx'],0.,1/fit['rz']))
        r = g.vec('LENGTH',4,0,radial)
        excess = g.math('MAXIMUM',6,0,g.math('SUBTRACT',5,0,r,.985),0.)
        frac = g.math('DIVIDE',7,0,excess,r)
        inward = g.vec('MULTIPLY',6,-1,q,(-1.,0.,-1.))
        delta = g.vec('SCALE',8,0,inward,None,None,frac)
        pressure = g.node('FunctionNodeTransformDirection',9,0,delta,frame)
        offset = g.vec('ADD',10,1,offset,pressure)
    weight = g.node('GeometryNodeInputNamedAttribute',10,-1,key,data_type='FLOAT')
    graph = g.finish(12,g.vec('SCALE',11,0,offset,None,None,weight))
    skin.modifiers.new(graph.name,'NODES').node_group = graph


def _fold(skin,mount,key,spec):
    # In a closed fist the heel of the palm and the folded next joint approach
    # opposite edges of the shank. Let these slide past the lip, keeping the
    # central finger inside the bore. Only the near-band strip is affected.
    g = _Group('Forma | Knuckle clearance '+key.split('.')[-1])
    frame = g.node('GeometryNodeObjectInfo',0,1,mount,transform_space='RELATIVE')
    inv = g.node('FunctionNodeInvertMatrix',1,1,frame)
    p = g.node('FunctionNodeTransformPoint',2,0,g.position,inv)
    radial = g.vec('MULTIPLY',3,1,p,(1/spec['rx'],0.,1/spec['rz']))
    r = g.vec('LENGTH',4,1,radial)
    y = g.node('ShaderNodeSeparateXYZ',3,0,p,out=1)
    mask = g.node('GeometryNodeInputNamedAttribute',3,-1,key,data_type='FLOAT')
    end = g.node('GeometryNodeInputNamedAttribute',3,-2,key+'.edge',data_type='FLOAT')
    outside = g.math('LESS_THAN',4,-1,mask,.01)
    joint = g.math('MULTIPLY',5,-2,end,outside)
    dist = g.math('MULTIPLY',5,-1,y,end)

    def ramp(x,a,b,col,row):
        return g.node('ShaderNodeMapRange',col,row,x,a,b,0.,1.,
                      interpolation_type='SMOOTHSTEP',clamp=True)

    near = ramp(r,1.48,1.15,6,-2)
    lip = g.math('MAXIMUM',7,-1,0.,g.math('SUBTRACT',6,-1,.0048,dist))
    touch = g.math('MULTIPLY',7,-2,near,ramp(dist,-.008,-.002,6,-3))
    push = g.math('MULTIPLY',9,-2,joint,g.math('MULTIPLY',8,-2,lip,touch))
    along = g.vec('SCALE',10,-2,(0.,1.,0.),None,None,push)
    # Ease nearby skin outward only where it is outside this finger.
    # Inside the band use the same elliptical pressure as the moving patch.
    inside = g.math('SUBTRACT',5,2,1.,outside)
    edge = g.math('ABSOLUTE',6,1,joint)
    taper = g.math('MULTIPLY',7,1,edge,ramp(r,1.13,.86,6,2))
    out = g.math('MULTIPLY',8,1,outside,g.math('SUBTRACT',7,0,1.,taper))
    gap = g.math('MAXIMUM',7,3,0.,g.math('SUBTRACT',6,3,1.15,r))
    extra = g.math('MAXIMUM',7,4,0.,g.math('SUBTRACT',6,4,r,.983))
    change = g.math('SUBTRACT',10,2,g.math('MULTIPLY',9,2,gap,out),g.math('MULTIPLY',9,3,extra,inside))
    blend = ramp(g.math('ABSOLUTE',9,0,y),.010,.005,10,0)
    ratio = g.math('MULTIPLY',12,1,blend,g.math('DIVIDE',11,2,change,r))
    xz = g.vec('MULTIPLY',11,-1,p,(1.,0.,1.))
    cross = g.vec('SCALE',13,0,xz,None,None,ratio)
    shift = g.vec('ADD',14,0,cross,along)
    graph = g.finish(16,g.node('FunctionNodeTransformDirection',15,0,shift,frame))
    skin.modifiers.new(graph.name,'NODES').node_group = graph


def _masks(skin, hand):
    # Classify the unposed hand once. A fingertip touching a ring in a fist
    # must never become part of the ring's underlying finger.
    v = _xyz(skin)
    points = v @ np.asarray(skin.matrix_world)[:3,:3].T + np.asarray(skin.matrix_world)[:3,3]
    points = points[:,[0,2,1]] * [1.,1.,-1.]
    scores, fades, edges = [],[],{}
    for name in FINGERS:
        fit = hand[name]
        inv = np.linalg.inv(np.reshape(fit['rest'],(4,4)))
        x,y,z = (points @ inv[:3,:3].T + inv[:3,3]).T
        radial = (x/fit['rx'])**2 + (z/fit['rz'])**2
        scores.append(radial + (y/.028)**2)
        t = np.clip(np.minimum((y+.016)/.008,(.021-y)/.013),0.,1.)
        fades.append(t*t*(3.-2.*t)*(radial<1.32**2))
        edges[name] = np.sign(y)*(np.abs(y)>.010)
    owner = np.argmin(scores,axis=0)
    return {name: fades[i]*(owner==i) for i,name in enumerate(FINGERS)}, edges


def _mounts(scene, side, worn):
    hand = FIT[side]
    rig,skin = scene.objects['BodyRig'],scene.objects['Human']
    masks,edges = _masks(skin,hand)
    raw,fit = {},{}
    # A thumb can be mounted by itself. The other fingers share the space
    # between knuckles, so distribute clearance across the whole row.
    fingers = (set(FINGERS[1:]) if worn-{'thumb'} else set()) | worn
    for name in FINGERS:
        if name not in fingers:
            continue
        label = name+'.'+side[0].upper()
        raw[name] = _anchor(scene,rig,hand[name],'Finger reference '+label)
        fit[name] = _anchor(scene,rig,hand[name],'Ring mount '+label)
    if 'middle' in fingers:
        # Acyclic order. Share the middle/ring correction, then separate
        # the two outer fingers. These limits are idle in the editor poses.
        _space(fit['ring'],raw['middle'],.02455,.29)
        _space(fit['middle'],fit['ring'],.02455)
        _space(fit['index'],fit['middle'],.0244)
        _space(fit['pinky'],fit['ring'],.02175)
    for name in fit:
        key = 'FormaRing.'+side[0].upper()+'-'+name
        put_attribute(skin.data,key,'FLOAT','POINT','value',masks[name])
        _contact(skin,raw[name],fit[name],key,hand[name],name in worn)
    for name in fit:
        if name in worn:
            key = 'FormaRing.'+side[0].upper()+'-'+name
            put_attribute(skin.data,key+'.edge','FLOAT','POINT','value',edges[name])
            _fold(skin,fit[name],key,hand[name])
    return fit


def attach_rings(scene, recipes):
    pieces = [p for p in recipes if p['enabled']]
    if not pieces:
        return []
    bpy.context.view_layer.update()
    mounts = {}
    for side in FIT:
        worn = {p['finger'] for p in pieces if p['side']==side}
        if worn:
            mounts[side] = _mounts(scene,side,worn)
    jobs = []
    for p in pieces:
        fit = FIT[p['side']][p['finger']]
        jobs.append(dict(piece=p,rx=fit['rx'],rz=fit['rz']))
    items = []
    for p,parts in zip(pieces,geometry('build_rings.mjs',jobs)):
        name = p['style'].title()+' ring | '+p['finger']+'.'+p['side'][0].upper()
        item = _jewel('Forma | '+name,parts)
        item['Forma ring'] = p['id']
        scene.collection.objects.link(item)
        item.parent = mounts[p['side']][p['finger']]
        item.matrix_parent_inverse = Matrix.Identity(4)
        item.matrix_basis = Matrix.Identity(4)
        items.append(item)
    bpy.context.view_layer.update()
    return items
