"""Fit only the existing, rigged tear-duct lining before any eye edits."""
import numpy as np
from clean_face import _OFFSET, _ROT
from head_surface import _read, _ramp, _unit
from tear_detail import LINING


def fit_eye_corners(scene):
    lining = scene.objects.get(LINING)
    if lining is None or lining.data.get('Forma fitted eye corners'):
        return
    mesh = lining.data
    points = _read(mesh.vertices, 'co')
    # Centred rest frame in mm. Fill the pocket between the lower
    # lid and the globe, fading out toward the rear of the insert.
    x, y, z = (points.astype('f8') * 1000. @ _ROT + _OFFSET).T
    u = (abs(x) - 20.85) / 4.55
    v = (z - 1648.6) / 10.
    front = np.clip((-y - 89.) / 4.5, 0., 1.)
    lower = _ramp(z, 1649.6, 1643.) * np.exp(-((abs(x)-22.9)/2.8)**2)
    tuck = 1. - .35 * _ramp(abs(x), 20.7, 22.2) * np.exp(-((z-1649.6)/3.1)**2)
    upper = _ramp(z, 1649., 1656.) * np.exp(-((abs(x)-21.)/2.6)**2)
    delta = front * (.00295 * tuck * np.exp(-u*u - v*v) + .00195 * lower + .00058 * upper)
    points -= delta[:, None] * _ROT[:, 1]
    mesh.vertices.foreach_set('co', points.ravel())
    mesh.update()
    # Only the nasal tip should read pink. Match the sclera tint and
    # curvature over the overlap, just as in src/eyeCorner.js.
    color = mesh.color_attributes.new(name='Forma canthus', type='FLOAT_COLOR', domain='POINT')
    blend = _ramp(abs(x), 14.5, 20.5)[:, None]
    rgb = (.71, .36, .33) + blend * (.29, .64, .67)
    color.data.foreach_set('color', np.column_stack((rgb, np.ones(len(x)))).astype('f4').ravel())
    depth = -y + delta * 1000.
    normal = _read(mesh.corner_normals, 'vector')
    ids = _read(mesh.loops, 'vertex_index', 1, 'i4').ravel()
    sphere = np.column_stack((x-np.sign(x)*30.91, 88.07-depth, z-np.where(x<0, 1649.98, 1650.15)))
    target = _unit(sphere) @ _ROT.T
    normal = _unit(normal+(target[ids]-normal)*_ramp(depth, 92., 95.)[ids, None])
    mesh.normals_split_custom_set(normal.astype('f4'))
    mat = mesh.materials[0]
    mat.roughness = .34
    shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    tint = mat.node_tree.nodes.new('ShaderNodeVertexColor')
    tint.layer_name = color.name
    # Reuse the image, not the iris shader. UVs cover only the nasal white
    # margin. Blender's vertical UV axis is inverted relative to glTF.
    uv = mesh.uv_layers.new(name='Forma sclera')
    u = np.minimum(.185, .08 + np.abs(abs(x)-20.6)*.04)
    v = np.clip(.5 + (z-1650.)/24., .23, .77)
    uv.data.foreach_set('uv', np.column_stack((u,v))[ids].astype('f4').ravel())
    eye = scene.objects['Eye_L'].data.materials[0]
    source = next(n for n in eye.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    image = mat.node_tree.nodes.new('ShaderNodeTexImage')
    image.image = source.image
    mix = mat.node_tree.nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1.
    tint.location = (-650, -100)
    image.location = (-650, 240)
    mix.location = (-320, 80)
    link = mat.node_tree.links.new
    link(image.outputs['Color'], mix.inputs[1])
    link(tint.outputs['Color'], mix.inputs[2])
    link(mix.outputs[0], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .34
    mesh.update()
    mesh['Forma fitted eye corners'] = True
