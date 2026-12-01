"""MAP-06 offline PMTiles build preflight; not a tile decoder or release gate.

Checks a local archive against independently supplied graph identity and the
existing C04 manifest. Uses bounded reads; does not create or export geography.
PMTiles v3 format: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import struct

HEADER_BYTES = 127
ROOT_LIMIT = 16384
CHUNK_BYTES = 1024 * 1024
MANIFEST_LIMIT = 65536

def _sha(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value) or value == "0" * 64:
        raise ValueError("invalid nonzero SHA-256")
    return value

def _id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}", value):
        raise ValueError("invalid identity")
    return value

def _integer(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValueError("invalid bounded integer")
    return value

def inspect_header(header, size):
    if len(header) != HEADER_BYTES or header[:8] != b"PMTiles\x03":
        raise ValueError("invalid PMTiles v3 header")
    values = struct.unpack_from("<11Q", header, 8)
    sections = [(values[i], values[i+1]) for i in range(0,8,2)]
    root, metadata, leaves, tiles = sections
    if not root[1] or not metadata[1] or not tiles[1]:
        raise ValueError("empty required section")
    if root[0] < HEADER_BYTES or sum(root) > ROOT_LIMIT:
        raise ValueError("root directory exceeds initial range")
    active = []
    for offset,length in sections:
        if offset > size or length > size-offset:
            raise ValueError("section outside archive")
        if length:
            if offset < HEADER_BYTES:
                raise ValueError("section overlaps header")
            active.append((offset,offset+length))
    active.sort()
    if any(a[1] > b[0] for a,b in zip(active,active[1:])):
        raise ValueError("overlapping archive sections")
    addressed, entries, contents = values[8:]
    if not 0 < contents <= entries <= addressed:
        raise ValueError("invalid tile counts")
    clustered, internal, compression, tile_type, zmin, zmax = header[96:102]
    # Existing runtime stack supports the uncompressed/gzip MVT profile.
    # Other legal PMTiles profiles are outside this project preflight.
    if clustered not in (0,1) or internal not in (1,2) or compression not in (1,2) or tile_type != 1:
        raise ValueError("unsupported offline MVT profile")
    if not 0 <= zmin <= zmax <= 16:
        raise ValueError("invalid project zoom range")
    west,south,east,north = struct.unpack_from("<4i",header,102)
    if not (-1800000000 <= west < east <= 1800000000 and -900000000 <= south < north <= 900000000):
        raise ValueError("invalid header bounds")
    return {"minZoom":zmin,"maxZoom":zmax,"addressedTiles":addressed,
            "tileEntries":entries,"tileContents":contents,
            "bounds":[x/1e7 for x in (west,south,east,north)]}

def verify_archive(path, manifest, *, expected_region, expected_graph_sha, expected_style):
    if type(manifest) is not dict or type(manifest.get("schemaVersion")) is not int or manifest["schemaVersion"] != 1:
        raise ValueError("invalid manifest schema")
    if (manifest.get("regionId") != _id(expected_region)
        or _sha(manifest.get("graphSha256")) != _sha(expected_graph_sha)
        or manifest.get("styleVersion") != _id(expected_style)):
        raise ValueError("independent graph/region/style mismatch")
    if manifest.get("boundaryLayersExcluded") is not True or type(manifest.get("syntheticOnly")) is not bool:
        raise ValueError("missing boundary exclusion or source-mode declaration")
    if not isinstance(manifest.get("attribution"),str) or not manifest["attribution"].strip():
        raise ValueError("missing attribution")
    if manifest.get("pmtilesFile") != Path(path).name:
        raise ValueError("archive name mismatch")
    expected_sha = _sha(manifest.get("pmtilesSha256"))
    size = _integer(manifest.get("pmtilesBytes"), HEADER_BYTES+1, 2**53-1)
    zmin = _integer(manifest.get("minZoom"),0,16)
    zmax = _integer(manifest.get("maxZoom"),zmin,16)
    bounds = manifest.get("bounds")
    if (type(bounds) is not list or len(bounds)!=4 or any(type(v) not in (float,int) for v in bounds)
        or not (-180<=bounds[0]<bounds[2]<=180 and -90<=bounds[1]<bounds[3]<=90)):
        raise ValueError("invalid manifest bounds")
    with Path(path).open("rb") as stream:
        before = os.fstat(stream.fileno())
        if before.st_size != size:
            raise ValueError("archive size mismatch")
        header = stream.read(HEADER_BYTES)
        info = inspect_header(header,size)
        if info["minZoom"] < zmin or info["maxZoom"] > zmax:
            raise ValueError("archive zoom outside declared range")
        # Header bounds must be within the manifest's allowed build extent
        # with one E7 quantization unit of tolerance.
        hb = info["bounds"]
        if hb[0]<bounds[0]-1e-7 or hb[1]<bounds[1]-1e-7 or hb[2]>bounds[2]+1e-7 or hb[3]>bounds[3]+1e-7:
            raise ValueError("archive bounds outside manifest")
        digest = hashlib.sha256(header)
        count = len(header)
        while chunk := stream.read(CHUNK_BYTES):
            count += len(chunk)
            if count > size:
                raise ValueError("archive grew during audit")
            digest.update(chunk)
        after = os.fstat(stream.fileno())
        if count != size or before.st_mtime_ns != after.st_mtime_ns or before.st_size != after.st_size:
            raise ValueError("archive changed during audit")
        if digest.hexdigest() != expected_sha:
            raise ValueError("archive SHA-256 mismatch")
    # Shareable aggregate only; do not print bounds or tile coordinates.
    return {"mode":"HEADER_AND_IDENTITY_PREFLIGHT", "bytes":size,"sha256":expected_sha,
            "graphSha256":expected_graph_sha,"syntheticOnly":manifest["syntheticOnly"],
            "minZoom":info["minZoom"],"maxZoom":info["maxZoom"],
            "addressedTiles":info["addressedTiles"],"maxReadBytes":CHUNK_BYTES,
            "tilePayloadsVerified":False,"releaseAllowed":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive",type=Path,required=True)
    p.add_argument("--manifest",type=Path,required=True)
    p.add_argument("--region",required=True)
    p.add_argument("--graph-sha256",required=True)
    p.add_argument("--style",required=True)
    a=p.parse_args()
    with a.manifest.open("rb") as f:
        raw=f.read(MANIFEST_LIMIT+1)
    if len(raw)>MANIFEST_LIMIT:
        raise ValueError("manifest exceeds byte limit")
    print(json.dumps(verify_archive(a.archive,json.loads(raw),
        expected_region=a.region,expected_graph_sha=a.graph_sha256,expected_style=a.style),sort_keys=True))

if __name__=="__main__":
    main()
