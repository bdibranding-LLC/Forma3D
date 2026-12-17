"""Read self-contained Brandon REST grooms, with an offline sample mode for packing.

Full-density data lives under studio/hair/pieces. The development-only sample
mode reads the original local try-on ZIPs when present. Installed builds can
also sample the finished cache without access to the authoring workspace.
"""
from functools import lru_cache
from io import BytesIO
import json
from pathlib import Path
import re
import struct
import zipfile

import numpy as np


def cache_path(app, frame, piece):
    if frame not in ("mr1", "fr1", "mk1", "mi1") or not re.fullmatch(r"[0-9a-f]{16}", piece):
        raise ValueError("Invalid hairstyle frame or piece ID")
    return Path(app) / "studio" / "hair" / "pieces" / f"{frame}-{piece}.npz"


def source_paths(app):
    work = Path(app).resolve().parent.parent / "brandon-native-player" / "work"
    complete = work / "complete"
    return (complete / "brandon-hairstyles-preview-v1",
            complete / "brandon-hairstyles-rounded-preview-v1",
            work / "binding" / "head-fit" / "report.json")


def rest_matrix(alignment_file):
    alignment = json.loads(Path(alignment_file).read_text(encoding="utf-8-sig"))["alignment"]
    matrix = np.eye(4, dtype=np.float64)
    matrix[:3, :3] = np.asarray(alignment["rotation"]) * alignment["scale"]
    matrix[:3, 3] = alignment["translation"]
    return np.linalg.inv(matrix)


def read_npz(archive, key):
    with np.load(BytesIO(archive.read(key + ".npz")), allow_pickle=False) as data:
        return dict(data)


def radius_profile(system, knots):
    """The historical rounded-head study supplies a visible fallback for zero radii."""
    width = struct.unpack_from("<e", system, 0xf0)[0]
    taper = np.frombuffer(system, dtype="u1", count=16, offset=0x110)
    if not 0 < width < .01 or not taper.any():
        return np.linspace(.000065, .0000273, knots, dtype="f4"), True
    radius = width * .5 * np.interp(np.linspace(0, 15, knots), np.arange(16), taper / 255.)
    return radius.astype("f4"), False


def placed_points(data, delta, transform):
    """Apply weighted root offsets once, then invert native head alignment."""
    if len(data["points"]):
        shift = (delta[data["guide_ids"]] * data["weights"][:, :, None]).sum(1)
        points = data["points"] + shift[:, None]
    else:
        points = data["guides"] + delta[:, None]
    result = points.reshape(-1, 3) @ transform[:3, :3].T + transform[:3, 3]
    return np.ascontiguousarray(result.reshape(points.shape), dtype="f4")


@lru_cache(maxsize=1)
def _sample_source(app):
    original, rounded, alignment = source_paths(app)
    if not (original / "grown-samples.zip").is_file():
        return None
    return (zipfile.ZipFile(original / "grown-samples.zip"),
            zipfile.ZipFile(rounded / "attachments.zip"),
            zipfile.ZipFile(original / "original-pages.zip"), rest_matrix(alignment))


def pieces_for(APP, row, full=True):
    """Yield (piece_id, xyz_metres[n,k,3], radius_metres[n,k]) in catalog order."""
    frame = row["frame"]
    source = None if full else _sample_source(Path(APP).resolve())
    for piece in row["pieces"]:
        path = cache_path(APP, frame, piece)
        if source is not None:
            samples, attachments, pages, transform = source
            raw = read_npz(samples, piece)
            record = read_npz(attachments, frame + "-" + piece)
            xyz = placed_points(raw, record["delta"], transform)
            radius, _ = radius_profile(pages.read(piece + "/sys.bin"), xyz.shape[1])
        else:
            with np.load(path, allow_pickle=False) as data:
                xyz, radius = data["points"], data["radius"]
            if not full and len(xyz) > 1100:
                xyz = xyz[np.arange(1100) * len(xyz) // 1100]
        if (xyz.ndim != 3 or xyz.shape[-1] != 3 or len(xyz) == 0
                or radius.shape != (xyz.shape[1],) or xyz.dtype != np.float32
                or radius.dtype != np.float32 or not np.isfinite(xyz).all()
                or not np.isfinite(radius).all() or radius.min() < 0 or radius.max() <= 0):
            raise ValueError(f"Invalid local geometry for {frame}-{piece}")
        yield piece, xyz, np.broadcast_to(radius, xyz.shape[:2]).copy()
