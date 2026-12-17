"""Recessed inner corners for the Brandon v48 head, in the rest frame."""
import bmesh
import bpy
from math import copysign
from mathutils import Matrix, Vector

LINING = "Forma | Inner eyelid lining"
LINING_COLOR = (.40, .175, .15)


def line_eyes(scene):
    """Back the two small openings behind the tear ducts, following the skull."""
    if scene.objects.get(LINING):
        return
    bm = bmesh.new()
    # Midpoint and yaw from the two eye centers on the unposed scan. The
    # rounded inserts overlap the sclera on its nasal side, behind the lids
    # and existing ducts. No moving lid or eye vertices are welded to them.
    rest = Matrix.Translation((-.00575, -.09305, 1.659)) @ Matrix.Rotation(.03213, 4, 'Z')
    radii = Matrix.Diagonal((.0105, .00615, .013, 1.))
    for side in (-1, 1):
        offset = Matrix.Translation((side * .015, -.00055, -.00045))
        points = bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=18, radius=1.)['verts']
        # Flatten the face of the lining just behind the opening. Round its
        # shoulders so that it still fills the corner when viewed from below.
        frame = rest @ offset @ radii
        for vertex in points:
            vertex.co = frame @ Vector(tuple(copysign(abs(v)**.39, v) if abs(v) > 1e-5 else 0.
                                       for v in vertex.co))
    mesh = bpy.data.meshes.new(LINING)
    bm.to_mesh(mesh)
    bm.free()
    for face in mesh.polygons:
        face.use_smooth = True
    mat = bpy.data.materials.new(LINING)
    mat.diffuse_color = (*LINING_COLOR, 1.)
    mat.roughness = .5
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(LINING, mesh)
    scene.collection.objects.link(obj)
    group = obj.vertex_groups.new(name="DEF-spine.006")
    group.add(list(range(len(mesh.vertices))), 1., 'REPLACE')
    obj.modifiers.new("Follow head", "ARMATURE").object = scene.objects["BodyRig"]
    bpy.context.view_layer.update()
