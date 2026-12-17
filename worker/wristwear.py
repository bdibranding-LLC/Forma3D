"""Non-destructive forearm mounts, sleeve roll and flexion contact for Brandon."""
import bpy
from mathutils import Matrix
import numpy as np

from catalog_hair import put_attribute
from groom_clearance import _Group
from piercings import _finish
from wrist_geometry import FIT, placement, solve
from wrist_fit import axes, sleeve_mask, SLEEVES


def _mount(scene, rig, item, side, transform):
    scene.collection.objects.link(item)
    item.parent = rig
    item.parent_type = 'BONE'
    item.parent_bone = 'DEF-forearm.'+side+'.001'
    item.matrix_parent_inverse = Matrix.Identity(4)
    item.matrix_basis = Matrix(axes(side) @ transform)


def _jewel(name, parts):
    mesh = bpy.data.meshes.new(name)
    positions, normals, triangles, slots = [], [], [], []
    start = 0
    for i,part in enumerate(parts):
        mesh.materials.append(_finish(name, part))
        positions.append(part['xyz'])
        normals.append(part['normals'])
        triangles.append(part['ids']+start)
        slots.append(np.full(part['triangles'], i, dtype='i4'))
        start += part['vertices']
    mesh.from_pydata(np.vstack(positions).tolist(), [], np.vstack(triangles).tolist(), shade_flat=False)
    mesh.polygons.foreach_set('material_index', np.concatenate(slots))
    mesh.normals_split_custom_set_from_vertices(np.vstack(normals))
    mesh.update()
    return bpy.data.objects.new(name, mesh)


def _xyz(obj):
    xyz = np.empty((len(obj.data.vertices),3),'f4')
    obj.data.vertices.foreach_get('co',xyz.ravel())
    return xyz


def _frame(g, marker):
    return g.node('GeometryNodeObjectInfo', 0, 1, marker, transform_space='RELATIVE')


def _roll(marker, key, push):
    g = _Group('Forma | Push back sleeve.'+key[-1])
    frame = _frame(g, marker)
    tip = g.node('FunctionNodeTransformPoint', 1, 1, (0.,push,0.), frame)
    direction = g.vec('SUBTRACT', 2, 1, tip, frame.node.outputs['Location'])
    weight = g.node('GeometryNodeInputNamedAttribute', 2, 0, key, data_type='FLOAT')
    roll = g.vec('SCALE', 3, 0, direction, None, None, weight)
    # At deep wrist flexion the rib can fold in as it passes over the
    # thicker forearm. Ease only the compressed part, including its seam.
    inv = g.node('FunctionNodeInvertMatrix', 1, -1, frame)
    local = g.node('FunctionNodeTransformPoint', 2, -1, g.position, inv)
    radial = g.vec('MULTIPLY', 3, -1, local, (1.,0.,1.))
    r = g.vec('LENGTH', 4, -1, radial)
    gap = g.node('ShaderNodeMapRange', 5, -1, r, .046, .034, 0., .010, clamp=True)
    fraction = g.math('DIVIDE', 6, -1, gap, r)
    amount = g.math('MULTIPLY', 7, -1, fraction, weight)
    offset = g.vec('SCALE', 8, -1, radial, None, None, amount)
    ease = g.node('FunctionNodeTransformDirection', 9, -1, offset, frame)
    return g.finish(11, g.vec('ADD', 10, 0, roll, ease))


def _palm(marker, key):
    # When the hand folds back through the joint plane, let the heel slide
    # along the bracelet instead of squeezing the palm inside its bore.
    # The soft cap y/(1+y/.018) preserves the slope at the joint.
    g = _Group('Forma | Palm clearance.'+key[-1])
    frame = _frame(g, marker)
    inverse = g.node('FunctionNodeInvertMatrix',1,1,frame)
    q = g.node('FunctionNodeTransformPoint',2,0,g.position,inverse)
    r = g.vec('LENGTH',4,1,g.vec('MULTIPLY',3,1,q,(1.,0.,1.)))
    fade = g.node('ShaderNodeMapRange',5,1,r,.062,.042,0.,1.,
                  interpolation_type='SMOOTHSTEP',clamp=True)
    y = g.math('MAXIMUM',4,0,g.node('ShaderNodeSeparateXYZ',3,0,q,out=1),0.)
    lift = g.math('DIVIDE',6,0,g.math('MULTIPLY',5,0,y,y),g.math('ADD',5,-1,y,.018))
    mask = g.node('GeometryNodeInputNamedAttribute',5,2,key,data_type='FLOAT')
    amount = g.math('MULTIPLY',7,0,lift,g.math('MULTIPLY',6,1,fade,mask))
    local = g.vec('SCALE',8,0,(0.,-1.,0.),None,None,amount)
    return g.finish(10,g.node('FunctionNodeTransformDirection',9,0,local,frame))


def _contact(marker, key, piece):
    # Limit only tissue pressing into the band's inner ellipse at extreme
    # flexion. Keep the rigid case, bones and underlying mesh data unchanged.
    kind = piece['kind']
    fit = FIT[kind]
    width = .015 if kind=='watch' else .007
    g = _Group('Forma | '+kind.title()+' contact.'+key[-1])
    frame = _frame(g, marker)
    inverse = g.node('FunctionNodeInvertMatrix', 1, 1, frame)
    local = g.node('FunctionNodeTransformPoint', 2, 0, g.position, inverse)
    delta = g.vec('SUBTRACT',3,0,local,tuple(placement(piece)[:3,3]))
    radial = g.vec('MULTIPLY',4,1,delta,(1/fit['rx'],0.,1/fit['rz']))
    r = g.vec('LENGTH',5,1,radial)
    amount = g.node('ShaderNodeMapRange',6,1,r,.987,2.,0.,1.013,clamp=True)
    ratio = g.math('DIVIDE',7,1,amount,r)
    h = g.node('ShaderNodeSeparateXYZ',4,-1,delta,out=1)
    dist = g.math('ABSOLUTE',5,-1,h)
    fade = g.node('ShaderNodeMapRange',6,-1,dist,width,width+.011,1.,0.,
                  interpolation_type='SMOOTHSTEP',clamp=True)
    mask = g.node('GeometryNodeInputNamedAttribute',6,-2,key,data_type='FLOAT')
    pressure = g.math('MULTIPLY',8,0,ratio,g.math('MULTIPLY',7,-1,mask,fade))
    shift = g.vec('SCALE',9,0,g.vec('MULTIPLY',8,-1,delta,(-1.,0.,-1.)),None,None,pressure)
    vec = g.node('FunctionNodeTransformDirection',10,0,shift,frame)
    return g.finish(11, vec)


def _add(obj, graph):
    obj.modifiers.new(graph.name,'NODES').node_group = graph


def _fit_arm(scene, rig, side, pieces, pose):
    marker = bpy.data.objects.new('Forma | Wrist.'+side,None)
    marker.empty_display_size = .002
    marker.hide_render = marker.hide_select = True
    _mount(scene,rig,marker,side,np.eye(4))
    marker.hide_set(True)
    # Pose-independent masks use original point indices, never a proximity
    # test on the animated body (the hands can cross in the driving clips).
    where = 'left' if side=='L' else 'right'
    to_blender = np.array([[1,0,0,0],[0,0,-1,0],[0,1,0,0],[0,0,0,1]])
    inverse = np.linalg.inv(to_blender @ np.reshape(FIT['poses']['rest'][where],(4,4)))
    skin = scene.objects['Human']
    m = inverse @ np.asarray(skin.matrix_world)
    x,y,z = (_xyz(skin) @ m[:3,:3].T + m[:3,3]).T
    arm = (x*x+z*z < .105**2) & (y > -.065) & (y < .15)
    cover = skin.vertex_groups.get('Forma | Covered by sleeves')
    if cover:
        cover.remove(np.flatnonzero(arm & (y<.123)).tolist())
    key = 'FormaWrist.'+side
    distal = np.clip((-.006-y)/.010,0.,1.)
    distal = distal*distal*(3-2*distal)
    put_attribute(skin.data,key,'FLOAT','POINT','value',arm*(1-distal))
    if any(p['kind']=='bracelet' for p in pieces):
        palm = 'FormaPalm.'+side
        put_attribute(skin.data,palm,'FLOAT','POINT','value',arm*distal)
        _add(skin,_palm(marker,palm))
    # Keep the same deformation order even when the bracelet was added first.
    for piece in sorted(pieces,key=lambda p: p['kind']!='watch'):
        _add(skin, _contact(marker,key,piece))

    shell = scene.objects.get('Jacket_Fleece')
    if not shell or shell.hide_render or len(shell.data.vertices)!=42712:
        return
    push = max(FIT[p['kind']]['push'] for p in pieces)
    key = 'FormaCuff.'+side
    roll = _roll(marker,key,push)
    inverse = np.linalg.inv(to_blender @ np.reshape(FIT['poses'][pose][where],(4,4)))
    for name in SLEEVES:
        obj = scene.objects['Jacket_'+name]
        panel = FIT['sleeves'][obj.name]
        if len(obj.data.vertices)!=panel['count']:
            raise ValueError('The fitted hoodie topology has changed.')
        weight = sleeve_mask(_xyz(obj),inverse @ np.asarray(obj.matrix_world))
        start,end = panel[where]
        weight[:start] = 0.
        weight[end:] = 0.
        put_attribute(obj.data,key,'FLOAT','POINT','value',weight)
        _add(obj,roll)


def attach_wristwear(scene, recipes, pose='rest'):
    pieces = [p for p in recipes if p['enabled']]
    if not pieces:
        return []
    rig = scene.objects['BodyRig']
    if pose == 'rest':
        # With the hoodie hidden the authored hands can pass through the
        # shirt, trousers and each other. Reuse the existing reversible IK.
        from hoodie_motion import arm_clearance
        arm_clearance(rig)
    stock = scene.objects.get('Bracelet')
    if stock and any(p['side']=='right' for p in pieces):
        stock.hide_render = True
        stock.hide_set(True)
    bpy.context.view_layer.update()
    items = []
    for p,parts in zip(pieces,solve(pieces)):
        side = p['side'][0].upper()
        item = _jewel('Forma | '+p['style'].title()+' '+p['kind']+'.'+side,parts)
        item['Forma wristwear'] = p['id']
        _mount(scene,rig,item,side,placement(p))
        items.append(item)
    for side in 'LR':
        worn = [p for p in pieces if p['side'][0].upper()==side]
        if worn:
            _fit_arm(scene,rig,side,worn,pose)
    bpy.context.view_layer.update()
    return items
