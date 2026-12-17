"""Write the pose correspondences used for Brandon's outfit fitting.

Run with Blender --background --factory-startup --disable-autoexec
--python-exit-code 1 --python blender/export_garment_reference.py.
The studio scene is only evaluated in memory. No preview or groom bake is needed.
"""
from pathlib import Path
import hashlib
import struct
import sys
import tempfile

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "worker"))
from display_pose import apply_display_pose

SOURCE = ROOT / "studio" / "Brandon-Hair-v48" / "Brandon-hair-v48.blend"
if not SOURCE.is_file():
    SOURCE = ROOT.parent / "Brandon-Hair-v48" / "Brandon-hair-v48.blend"
DEST = ROOT / "public" / "studio" / "garment-reference.bin"
# The order is part of the GRM1 file format. The leg pose is constant.
LAYOUT = (
    ("Shirt", "Brandon | petrol crew neck", ("a", "t", "relaxed", "rest")),
    ("Arms", "Human", ("a", "t", "relaxed", "rest")),
    ("Trousers", "Human.male_casualsuit02", ("a", "rest")),
)


def surface(obj, graph):
    posed = obj.evaluated_get(graph)
    mesh = posed.data
    # Check vertex order as well as count before reusing indices across poses.
    loops = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    topology = len(mesh.vertices), hashlib.sha256(loops).digest()
    xyz = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    mesh.vertices.foreach_get("co", xyz.ravel())
    world = np.asarray(posed.matrix_world)
    points = xyz @ world[:3, :3].T + world[:3, 3]
    # Same Blender world to Three.js conversion as export_preview.
    points = (points[:, [0, 2, 1]] * [1., 1., -1.]).astype("<f4")
    if not np.isfinite(points).all():
        raise ValueError(f"Invalid coordinates on {obj.name}")
    return points, topology


def sample_indices(label, points):
    indices = np.arange(len(points))
    if label == "Arms":
        indices = indices[(points[:, 1] > .98) & (np.abs(points[:, 0]) > .27)]
    # Keep a real surface vertex per six-millimetre voxel. Select only in
    # the A pose so seams, sleeves and trims have the same IDs in every pose.
    cells = np.floor(points[indices] / .006).astype(np.int32)
    _, first = np.unique(cells, axis=0, return_index=True)
    if not len(first):
        raise ValueError(f"Empty reference for {label}")
    return indices[np.sort(first)]


def build():
    bpy.ops.wm.open_mainfile(filepath=str(SOURCE), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    scene.frame_set(1)
    bpy.context.view_layer.update()
    indices, topology, samples = {}, {}, {}
    for pose in ("a", "t", "relaxed", "rest"):
        if pose == "rest":
            scene.objects["BodyRig"].data.pose_position = "REST"
        else:
            apply_display_pose(scene, pose)
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        for label, name, poses in LAYOUT:
            if pose not in poses:
                continue
            points, signature = surface(scene.objects[name], graph)
            if pose == "a":
                indices[label] = sample_indices(label, points)
                topology[label] = signature
            if topology[label] != signature:
                raise ValueError(f"Vertex order changed for {label} in {pose}")
            block = points[indices[label]]
            samples[label, pose] = block
            print("GRM1", label, pose, len(block), "of", len(points),
                  block.min(axis=0), block.max(axis=0), flush=True)

    counts = [len(indices[label]) for label, _, _ in LAYOUT]
    # Four uint32s followed by contiguous XYZ float32 blocks, all little endian.
    data = bytearray(struct.pack("<4I", 0x314D5247, *counts))
    for label, _, poses in LAYOUT:
        for pose in poses:
            data.extend(samples[label, pose].tobytes())
    DEST.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=DEST.parent, delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).replace(DEST)
    print("GRM1", DEST, len(data), "bytes", flush=True)


if __name__ == "__main__":
    build()
