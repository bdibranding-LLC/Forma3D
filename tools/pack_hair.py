"""Offline authoring utility for the already-exported Brandon hair archives.

Run with Blender's bundled Python. The installed player only needs the cached
NPZ files. No source archive, extractor, DCC program or game is bundled here.
"""
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import time
import zipfile

sys.dont_write_bytecode = True
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / "worker"))
from hair_source import (cache_path, pieces_for, placed_points, radius_profile,
                         read_npz, rest_matrix, source_paths)

OUT = APP / "studio" / "hair"
ARCHIVE_PROJECT = Path(os.environ.get("FORMA_HAIR_ARCHIVE_PROJECT", APP.parent.parent.parent))
READER = (ARCHIVE_PROJECT / ".superpowers/sdd/2026-12-02-brandon-face-fidelity-repair"
          / "task-3do-src" / "strand_reader.exe")
READER_HASH = "9b59b1f447a53625a8025d81c8238af734738d030e807357d949d8be5a0f7bcb"


def require(ok, label):
    if not ok:
        raise ValueError(label)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, obj):
    temporary = path.with_suffix(".part")
    temporary.write_text(json.dumps(obj, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def grow(proc, system, graphics, geometry, expected):
    proc.stdin.write(struct.pack("<4I", len(system), len(graphics), 0, 0))
    proc.stdin.write(system)
    proc.stdin.write(graphics)
    proc.stdin.flush()
    header = struct.unpack("<6I", proc.stdout.read(24))
    s, k, stored, count, shown, settled = header
    require(header == (geometry["guides"], geometry["knots"], expected, expected,
                       expected, 0), f"Unexpected density header {header}")
    guides = np.frombuffer(proc.stdout.read(s * k * 12), "<f4").reshape(s, k, 3)
    row = np.dtype([("ids", "<u4", 3), ("weights", "<f4", 3), ("xyz", "<f4", (k, 3))])
    fibers = np.frombuffer(proc.stdout.read(shown * row.itemsize), row, count=shown)
    require(fibers["ids"].max() < s and np.isfinite(fibers["weights"]).all()
            and np.isfinite(fibers["xyz"]).all(), "Invalid source fibers")
    return dict(guides=guides, guide_ids=fibers["ids"], weights=fibers["weights"],
                points=fibers["xyz"])


def pack_piece(proc, frame, piece, sy, gx, samples, attachments, transform, meta, count):
    data = grow(proc, sy, gx, meta["geometry"], count)
    sample = read_npz(samples, piece)
    selection = np.arange(len(sample["points"])) * count // len(sample["points"])
    require(np.array_equal(sample["guides"], data["guides"]), "Guide mismatch")
    for key in ("points", "weights", "guide_ids"):
        require(np.array_equal(sample[key], data[key][selection]), f"Sample mismatch in {key}")
    delta = read_npz(attachments, frame + "-" + piece)["delta"]
    require(delta.shape == (len(data["guides"]), 3) and np.isfinite(delta).all(),
            "Invalid attachments")
    xyz = placed_points(data, delta, transform)
    knots = meta["geometry"]["knots"]
    rr, fallback = radius_profile(sy, knots)
    require(xyz.shape == (count, knots, 3) and np.isfinite(xyz).all(), "Invalid fitted points")
    require(np.isfinite(rr).all() and 0 <= rr.min() <= rr.max() < .01 and rr.max() > 0,
            "Invalid radius")
    path = cache_path(APP, frame, piece)
    temporary = path.with_suffix(".part")
    with temporary.open("wb") as handle:
        np.savez(handle, points=xyz, radius=rr)
    with np.load(temporary, allow_pickle=False) as check:
        require(np.array_equal(check["points"], xyz) and np.array_equal(check["radius"], rr),
                "Cache roundtrip failed")
    digest = sha(temporary.read_bytes())
    temporary.replace(path)
    return dict(strands=count, knots=knots, samples=len(sample["points"]), fallback=fallback,
                bytes=path.stat().st_size, sha256=digest,
                system=meta["sys_sha256"], graphics=meta["gfx_sha256"])


def run():
    start = time.monotonic()
    require(READER.is_file(), "Set FORMA_HAIR_ARCHIVE_PROJECT to the original project containing the exported hair studies and offline reader.")
    require(sha(READER.read_bytes()) == READER_HASH, "Offline reader has changed")
    original, rounded, alignment_file = source_paths(ARCHIVE_PROJECT / 'outputs' / 'brandon-head-body-preview' / 'authoring')
    transform = rest_matrix(alignment_file)
    source = read(original / "catalog.json")
    growth = read(original / "growth.json")
    catalog = read(APP / "public/hair/catalog.json")["styles"]
    roots = {r["root"]: r for r in read(rounded / "styles.json")}
    require(len(roots) == 634 and len(growth) == 2975, "Unexpected source catalog version")
    require(set(r["root"] for r in catalog) == {k for k, r in roots.items() if r["displayed"]},
            "Dashboard catalog does not match the exported geometry")
    order = {}
    for row in catalog:
        key = row["root"]
        source_keys = [k for k in source["roots"][key]["pieces"] if k in growth]
        require(row["pieces"] == source_keys and row["frame"] == roots[key]["frame"], key)
        require(row["strands"] == roots[key]["full_grown"]
                == sum(growth[k]["full_grown"] for k in source_keys), key)
        for piece in row["pieces"]:
            order[(row["frame"], piece)] = None
    require({k for _, k in order} == set(growth), "Missing pieces")
    (OUT / "pieces").mkdir(parents=True, exist_ok=True)
    records, failures = {}, []
    with zipfile.ZipFile(original / "original-pages.zip") as archive, \
            zipfile.ZipFile(original / "grown-samples.zip") as samples, \
            zipfile.ZipFile(rounded / "attachments.zip") as attachments:
        verified = set()
        for piece, meta in source["pieces"].items():
            for file, digest in [("sys", "sys_sha256"), ("gfx", "gfx_sha256")]:
                require(sha(archive.read(f"{piece}/{file}.bin")) == meta[digest],
                        f"Original {file} hash mismatch {piece}")
            verified.add(piece)
        print(f"Verified {len(verified) * 2} original page hashes", flush=True)
        proc = subprocess.Popen([str(READER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            for i, (frame, piece) in enumerate(order, 1):
                key = frame + "-" + piece
                try:
                    item = pack_piece(proc, frame, piece, archive.read(piece + "/sys.bin"),
                                      archive.read(piece + "/gfx.bin"), samples, attachments,
                                      transform, source["pieces"][piece], growth[piece]["full_grown"])
                    records[key] = item
                except Exception as err:
                    failures.append({"piece": key, "error": str(err)})
                    print(key, repr(err), flush=True)
                    if proc.poll() is not None:
                        break
                if i in (5, 10, 20, 50) or i % 100 == 0:
                    print(i, "/", len(order), "pieces", len(failures), "invalid",
                          round(time.monotonic() - start, 1), "s", flush=True)
        finally:
            proc.stdin.close()
            exit_code = proc.wait()
    if failures or len(records) != len(order) or exit_code:
        write(OUT / "failures.json", dict(failures=failures, valid=len(records), exit=exit_code))
        raise RuntimeError(f"{len(records)} of {len(order)} valid pieces, see failures.json")
    totals = []
    for row in catalog:
        entries = [records[row["frame"] + "-" + k] for k in row["pieces"]]
        n = sum(r["strands"] for r in entries)
        approx = sum(r["fallback"] for r in entries)
        require(n == row["strands"] and approx == row["approxWidths"]
                and sum(r["samples"] for r in entries) == row["samples"], row["root"])
        totals.append(n)
    # Exercise the same API Blender will use, with both supported and fallback frames.
    tested = {}
    for frame in ("mr1", "fr1", "mk1", "mi1"):
        row = next(r for r in catalog if r["frame"] == frame)
        count = 0
        for piece, xyz, rr in pieces_for(APP, row):
            require(xyz.shape[:2] == rr.shape, piece)
            count += len(xyz)
        require(count == row["strands"], row["root"])
        tested[frame] = row["root"]
    report = dict(version=1, units="metres", coordinateSystem="Brandon rest pose, Blender Z up",
                  sourceRows=len(roots), styles=len(catalog), missingGeometry=sorted(
                      k for k, r in roots.items() if not r["displayed"]),
                  unsupportedAttachmentFrames=sum(r["frame"] not in ("mr1", "fr1") for r in catalog),
                  sourcePageHashesChecked=len(verified) * 2, sourcePageHashesInvalid=0,
                  geometryPieces=len(records), pieceReferences=sum(len(r["pieces"]) for r in catalog),
                  uniqueStrands=sum(r["strands"] for r in records.values()),
                  strandsAcrossStyles=sum(totals), archiveSampleMatches=len(records),
                  cacheRoundtrips=len(records), invalidPieces=0, droppedStrands=0,
                  missingWidthPieces=sum(r["fallback"] for r in records.values()),
                  stylesWithFallbackWidth=sum(r["approxWidths"] > 0 for r in catalog),
                  widthFallback="Zero width or all-zero taper uses illustrative linear radius 0.065 to 0.0273 mm.",
                  fit="The historical rounded-head guide offsets are retained. Check head and clothing clearance.",
                  loaderSmokeTests=tested, readerSha256=READER_HASH, cachedBytes=sum(
                      r["bytes"] for r in records.values()))
    write(OUT / "piece-hashes.json", records)
    write(OUT / "coverage.json", report)
    print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    run()
