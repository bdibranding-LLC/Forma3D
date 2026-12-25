"""Match fitted eyelid edges to the wearer's own adjacent skin in linear RGB."""
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
from mathutils import Vector


def _pixels(image):
    img = bpy.data.images.load(str(image),check_existing=False)
    try:
        img.colorspace_settings.name = 'Non-Color'
        w,h = img.size
        tex = np.empty((h,w,4),dtype='f')
        img.pixels.foreach_get(tex.ravel())
        return tex
    finally:
        bpy.data.images.remove(img)


def _sample(tex, uv):
    """Sample adjacent skin in its own UV island, with bilinear subpixel weights."""
    h,w = tex.shape[:2]
    q = np.clip(np.asarray(uv)*[w,h]-.5,[0.,0.],[w-1,h-1])
    x,y = q.astype(int).T
    dx,dy = (q-q.astype(int)).T
    x1,y1 = np.minimum(x+1,w-1),np.minimum(y+1,h-1)
    return ((tex[y,x]*(1.-dx[:,None])+tex[y,x1]*dx[:,None])*(1.-dy[:,None])+
            (tex[y1,x]*(1.-dx[:,None])+tex[y1,x1]*dx[:,None])*dy[:,None])


def edges(skin, meshes, image, tint, packed=None, roughness=1.):
    surface = skin.data
    triangles = np.empty(len(surface.loops),dtype='i')
    surface.loops.foreach_get('vertex_index',triangles)
    triangles = triangles.reshape(-1,3)
    xyz = [v.co.copy() for v in surface.vertices]
    tree = BVHTree.FromPolygons(xyz,triangles.tolist(),all_triangles=True)
    uv = surface.uv_layers.active.data
    tex = _pixels(image)
    # Only retain the green channel of the second atlas.
    surface_rough = _pixels(packed)[:,:,1:2].copy() if packed else None
    answer = {}
    for obj in meshes:
        if obj.name not in ('Left lid margins','Right lid margins'):
            continue
        coords, normals, distances = [], [], []
        if len(obj.data.vertices) != 146*12:
            continue
        for v in obj.data.vertices:
            p,n,i,d = tree.find_nearest(v.co)
            a,b,c = triangles[i]
            uvw = barycentric_transform(p,xyz[a],xyz[b],xyz[c],
                                         Vector((1,0,0)),Vector((0,1,0)),Vector((0,0,1)))
            q = sum((np.array(uv[3*i+j].uv)*uvw[j] for j in range(3)))
            coords.append(q)
            distances.append(d)
            normals.append(sum(np.array(surface.vertices[k].normal)*f for k,f in zip((a,b,c),uvw)))
        row = np.arange(len(coords))//146
        # Advance the blend where the skirt meets the face early, especially
        # near the corners. Keep the inner two rows as wet tissue.
        width = max(np.median(np.array(distances)[row == 3]),1.e-8)
        proximity = 1.-np.clip(np.array(distances)/width,0.,1.)
        edge = np.clip((row-2.25+1.25*proximity)/6.25,0.,1.)
        edge[row <= 2] = 0.
        edge = edge*edge*(3-2*edge)
        # Blender exposes the source bytes of an 8-bit PNG through foreach_get.
        # Vertex pigment and FBX use linear scene values.
        srgb = _sample(tex,coords)[:,:3]
        linear = np.where(srgb<=.04045,srgb/12.92,((srgb+.055)/1.055)**2.4)
        gloss = None
        if surface_rough is not None:
            gloss = np.clip(_sample(surface_rough,coords)[:,0]*roughness,.28,.79)
        answer[obj.name] = (linear*tint,np.array(normals),edge[:,None],gloss)
    return answer


def shade(mesh, rgb, indices, sampled):
    pigment, normals, mix, gloss = sampled
    rgb[:,:3] += (pigment[indices]-rgb[:,:3])*mix[indices]
    if gloss is not None:
        # Only the opaque FBX lid material reads this channel. GLB alpha is unchanged.
        rgb[:,3] = gloss[indices]
    src = np.empty_like(normals,dtype='f')
    mesh.vertices.foreach_get('normal',src.ravel())
    normal = src+(normals-src)*mix
    normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1.e-8)
    mesh.normals_split_custom_set_from_vertices(normal.tolist())
