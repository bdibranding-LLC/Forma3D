"""Static, individually tapered lashes for an imported head's new eyelids."""
import math
import random

import bpy
from mathutils import Vector


def _material():
    # Keep the two eyes on one opaque material, including after a GLB export.
    for material in bpy.data.materials:
        if material.get("forma_lashes") == 1:
            return material
    material = bpy.data.materials.new("Forma3D | Eyelashes")
    material["forma_lashes"] = 1
    material.diffuse_color = (.021, .012, .008, 1.)
    material.roughness = .54
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = material.diffuse_color
    shader.inputs["Roughness"].default_value = material.roughness
    return material


def _strand(vertices, faces, path, radius):
    # Transport a four-sided cross section along the changing tangent.
    # Five rings, closed root and single tip give 38 triangles per hair.
    start = len(vertices)
    axis = Vector((1., 0., 0.))
    for i, scale in enumerate((1., .95, .82, .61, .34)):
        tangent = (path[i+1] - path[max(0, i-1)]).normalized()
        across = tangent.cross(axis).normalized()
        axis = across.cross(tangent)
        ring = len(vertices)
        for direction in (axis, across, -axis, -across):
            vertices.append(path[i] + direction * (radius * scale))
        if i == 0:
            faces.append((start+3, start+2, start+1, start))
        else:
            for j in range(4):
                a, b = ring+j, ring+(j+1) % 4
                faces.append((a-4, b-4, b, a))
    tip = len(vertices)
    vertices.append(path[-1])
    for j in range(4):
        faces.append((tip-4+j, tip-4+(j+1) % 4, tip))


def add_lashes(side, bottom, top, width):
    """Fit both rows to world-space lid margins ordered from nose to temple."""
    if side not in (-1, 1) or not math.isfinite(width) or width <= 0 or min(len(top), len(bottom)) < 2:
        raise ValueError("Expected two lid margins, a positive aperture width and side +/-1.")
    vertices, faces = [], []
    mm = width / 30.
    rng = random.Random(9127 + side)
    for margin, sign, count in ((top, 1, 95), (bottom, -1, 52)):
        upper = sign > 0
        # Leave the tear duct bare. Neighbours share a little bend and
        # converge towards the centre of a small, irregular group of lashes.
        first = .125 if upper else .145
        step = (.967-first)/count
        end = 0
        for i in range(count):
            if i == end:
                end = min(count, i + rng.randint(2, 5 if upper else 4))
                middle = .5*(i+end)
                sweep = rng.uniform(-.075, .075)
                bend = rng.uniform(-.13, .13)
            position = i + rng.uniform(.17, .83)
            u = first + step*position
            k = u*(len(margin)-1)
            j = int(k)
            anchor = margin[j].lerp(margin[j+1], k-j)
            # Stagger follicles between two rows just inside the skin.
            row = i % 2
            inset = (.08 + .19*row + rng.uniform(-.06, .06)) * (1 if upper else .65)
            root = anchor + Vector((0., .165 + .13*row, sign*inset))*mm
            fullness = math.sin(math.pi*(position/count)**1.24)**.56
            length = (2.65 + 4.8*fullness) * rng.uniform(.76, 1.14)
            length *= 1. if upper else .59
            radius = (.044 + .023*fullness)*rng.uniform(.74, 1.1) * (1 if upper else .64)
            fan = .96*(u-.38) + sweep + rng.uniform(-.063, .063)
            gather = (middle-position)*step*30.*.66
            # The upper hairs emerge slightly downwards before curling up.
            # The lower hairs angle down from their roots with a gentler arc.
            angle = (-.16 if upper else .11) + rng.uniform(-.15, .15)
            curl = (1.38 if upper else .67) + bend + rng.uniform(-.1, .1)
            reach = length / math.hypot(1., fan)
            path = []
            for t in (0., .2, .4, .6, .8, 1.):
                arc = angle + curl*t
                forward = reach*(math.sin(arc)-math.sin(angle))/curl
                lift = reach*(math.cos(angle)-math.cos(arc))/curl
                outward = reach*fan*t + gather*t*t
                path.append(root + Vector((side*outward, -forward, sign*lift))*mm)
            _strand(vertices, faces, path, radius*mm)

    mesh = bpy.data.meshes.new("Left eyelashes" if side > 0 else "Right eyelashes")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.materials.append(_material())
    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj
