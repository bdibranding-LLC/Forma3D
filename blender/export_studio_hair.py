"""Export all four v48 scalp grooms in the viewer's FHR2 format.

Run Blender 5.2 in background with --factory-startup --disable-autoexec
--python-exit-code 1 --python blender/export_studio_hair.py,
optionally followed by -- --studio PATH. Does not save or alter the studio.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / "blender"))
from export_preview import HAIRSTYLES, evaluate, point_transform, values
from export_catalog_hair import align

HEADER = struct.Struct("<4sII6f")
DEFAULT_STUDIO = APP / "studio" / "Brandon-Hair-v48" / "Brandon-hair-v48.blend"
GLB = APP / "public" / "studio" / "brandon.glb"
DEST = APP / "public" / "hair" / "dense"
REPORT = APP / "qa" / "studio-groom"
# Only used to locate the midpoint of each older sampled preview ribbon for QA.
REFERENCE_BUDGET = (1930, 1710, 1590, 1430)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def glb_midpoints():
    """Read strip centers without loading any textures or modifying the GLB."""
    buf = GLB.read_bytes()
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", buf)
    require((magic, version, size, kind) == (b"glTF", 2, len(buf), b"JSON"),
            "Invalid reference GLB")
    gltf = json.loads(buf[20:20+length])
    begin = 28 + length
    require(buf[begin-4:begin] == b"BIN\0", "Missing reference GLB binary")
    result = {}
    for mesh in gltf["meshes"]:
        if mesh["name"] not in ("Hair_1", "Hair_2", "Hair_3", "Hair_4"):
            continue
        attribute = mesh["primitives"][0]["attributes"]["POSITION"]
        spec = gltf["accessors"][attribute]
        view = gltf["bufferViews"][spec["bufferView"]]
        require(spec["componentType"] == 5126 and spec["type"] == "VEC3" and
                view.get("byteStride", 12) == 12, "Unexpected ribbon format")
        offset = begin + view.get("byteOffset", 0) + spec.get("byteOffset", 0)
        raw = np.frombuffer(buf, "<f4", spec["count"] * 3, offset)
        result[mesh["name"]] = raw.reshape(-1, 2, 3).mean(1)
    require(len(result) == 4, "Expected four GLB scalp grooms")
    return result


def gather(scene, slot, name, matrix, rng):
    scene["Hair style"] = slot
    scene.update_tag()
    scene.frame_set(1)
    bpy.context.view_layer.update()
    sources = list(bpy.data.collections[name].objects)
    require(sources and all(ob.type == "CURVES" for ob in sources), name)
    total = sum(len(ob.data.curves) for ob in sources)
    metadata, positions, radii, old_indices, pieces = [], [], [], [], []
    base = 0
    for source in sources:
        ob = evaluate(source)
        curves = ob.data
        n = len(curves.curves)
        require(n == len(source.data.curves) and n > 0 and not ob.hide_render,
                f"Inactive or incomplete hair collection: {source.name}")
        offsets = values(curves.curve_offset_data, "value", 1, "i4").ravel()
        knots = np.diff(offsets)
        require(len(knots) == n and offsets[0] == 0 and offsets[-1] == len(curves.points) and
                knots.min() >= 2 and knots.max() <= 255, f"Invalid topology: {source.name}")
        local = values(curves.attributes["position"].data, "vector", 3)
        world = np.asarray(ob.matrix_world, dtype="f8")
        positions.append(point_transform(point_transform(local, world), matrix))
        scale = np.linalg.norm(world[:3, :3], axis=0)
        require(np.ptp(scale) < 1e-5, f"Expected uniform scale: {source.name}")
        radius = values(curves.attributes["radius"].data, "value", 1).ravel()
        radii.append(radius * (float(scale.mean()) * 1e6))
        tint = values(curves.attributes["FiberTint"].data, "color", 4)[:, :3]
        require(len(tint) == n and np.isfinite(tint).all(), "Invalid strand colors")
        meta = np.empty((n, 4), "u1")
        meta[:, 0] = knots
        meta[:, 1:] = np.clip(np.rint(tint * 212.), 1, 255)
        metadata.append(meta)
        pieces.append(dict(name=source.name, strands=n, points=len(local)))

        # Reproduce the reference GLB's choice of curves purely for validation.
        # The actual FHR2 positions above include every knot of every strand.
        require(knots.min() == knots.max(), "Reference GLB expects fixed-size pieces")
        k = int(knots[0])
        take = min(n, max(3, round(REFERENCE_BUDGET[slot-1] * n / total)))
        chosen = rng.choice(n, take, replace=False)
        columns = np.rint(np.linspace(0, k-1, min(k, 13 if slot == 4 else 17))).astype("i4")
        old_indices.append((base + offsets[chosen, None] + columns).ravel())
        rng.uniform(.55, 1.36, (take, 1))  # reference ribbon widths
        base += len(local)
    return tuple(np.concatenate(a) for a in (metadata, positions, radii, old_indices)), pieces


def publish(slot, packed, reference):
    meta, xyz, micron, old_indices = packed
    require(np.isfinite(xyz).all() and len(xyz) == len(micron) == meta[:, 0].sum(),
            "Invalid strand arrays")
    require(np.isfinite(micron).all() and micron.min() >= 0 and micron.max() <= 255,
            "Radius outside FHR2 range")
    low = xyz.min(0).astype("<f4")
    step = np.maximum((xyz.max(0) - low) / 65535., 1e-10).astype("<f4")
    coords = np.clip(np.rint((xyz - low) / step), 0, 65535).astype("<u2")
    radius = np.rint(micron).astype("u1")
    header = HEADER.pack(b"FHR2", len(meta), len(xyz), *low, *step)
    path = DEST / f"studio-{slot}.hair"
    pending = path.with_suffix(".partial")
    with pending.open("wb") as stream:
        for item in (header, meta, coords, radius):
            stream.write(item)

    # Re-read the actual file, using float32 coordinate math like the viewer.
    data = pending.read_bytes()
    magic, count, points, *bounds = HEADER.unpack_from(data)
    require((magic, count, points, len(data)) ==
            (b"FHR2", len(meta), len(xyz), 36 + 4*len(meta) + 7*len(xyz)),
            "Header did not round-trip")
    check = np.frombuffer(data, "u1", 4 * count, 36).reshape(-1, 4)
    require(np.array_equal(check, meta), "Knot count or pigment mismatch")
    raw = np.frombuffer(data, "<u2", 3 * points, 36 + 4*count).reshape(-1, 3)
    origin, delta = np.asarray(bounds, dtype="f4").reshape(2, 3)
    decoded = origin + raw * delta
    widths = np.frombuffer(data, "u1", points, 36 + 4*count + 6*points)
    max_radius_error = float(np.max(np.abs(widths - micron)))
    require(max_radius_error <= .50001, "Radius round-trip mismatch")
    max_error = float(np.linalg.norm(xyz - decoded, axis=1).max())
    require(max_error <= np.linalg.norm(delta)*.5 + 3e-7, "Position round-trip mismatch")
    require(len(reference) == len(old_indices), "Reference GLB topology changed")
    glb_error = float(np.linalg.norm(reference - decoded[old_indices], axis=1).max())
    require(glb_error < .00002, f"Studio {slot} is misaligned by {glb_error*1e3:.5f} mm")
    pending.replace(path)
    return dict(slot=slot, file=path.name, bytes=len(data), strands=count, points=points,
                minRadiusUm=int(widths.min()), maxRadiusUm=int(widths.max()),
                maxRadiusErrorUm=max_radius_error, maxPositionErrorUm=max_error*1e6,
                referenceMidpoints=len(reference), maxReferenceErrorUm=glb_error*1e6,
                min=decoded.min(0).tolist(), max=decoded.max(0).tolist(),
                sha256=hashlib.sha256(data).hexdigest())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--studio", type=Path, default=DEFAULT_STUDIO)
    opts = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    aliases = {s["id"]: s for s in json.loads((APP / "public/hair/catalog.json").read_bytes())["styles"]
               if s["id"] in (1, 2)}
    reference = glb_midpoints()
    DEST.mkdir(parents=True, exist_ok=True)
    REPORT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(opts.studio), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    matrix = align(scene)
    rng = np.random.default_rng(4816)
    result = []
    for slot, name in enumerate(HAIRSTYLES, 1):
        packed, pieces = gather(scene, slot, name, matrix, rng)
        if slot in aliases:
            alias = aliases[slot]
            require(len(packed[0]) == alias["strands"] and
                    all(alias["root"] in p["name"] for p in pieces), "Catalog alias mismatch")
        entry = publish(slot, packed, reference["Hair_" + str(slot)])
        print("VERIFIED", json.dumps(entry), flush=True)
        entry.update(collection=name, pieces=pieces)
        result.append(entry)
    (REPORT / "verified.json").write_text(json.dumps(result, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
