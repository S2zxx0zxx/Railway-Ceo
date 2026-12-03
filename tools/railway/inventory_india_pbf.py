"""Bounded, read-only PBF block and original object inventory.

Counts source nodes, ways and relations without loading national geography into
memory or emitting IDs, names, tags or coordinates. This is an identity and
integrity preflight, not civilian eligibility screening.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import struct
import zlib


def _varint(data: bytes, offset: int, end: int) -> tuple[int, int]:
    value = shift = 0
    while offset < end:
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, offset
        shift += 7
        if shift > 70:
            raise ValueError("PBF varint overflow")
    raise ValueError("Truncated PBF varint")


def _fields(data: bytes, start: int = 0, end: int | None = None):
    end = len(data) if end is None else end
    offset = start
    while offset < end:
        key, offset = _varint(data, offset, end)
        field, wire = key >> 3, key & 7
        if wire == 0:
            value, offset = _varint(data, offset, end)
            yield field, wire, value, None
        elif wire in (1, 2, 5):
            if wire == 2:
                length, offset = _varint(data, offset, end)
            else:
                length = 8 if wire == 1 else 4
            limit = offset + length
            if limit > end:
                raise ValueError("PBF field exceeds message")
            yield field, wire, offset, limit
            offset = limit
        else:
            raise ValueError("Unsupported PBF wire type")


def _group_counts(data: bytes, start: int, end: int) -> tuple[int, int, int]:
    nodes = ways = relations = 0
    for field, wire, a, z in _fields(data, start, end):
        if wire != 2:
            continue
        if field == 1:
            nodes += 1
        elif field == 2:
            for dense_field, dense_wire, begin, finish in _fields(data, a, z):
                if dense_field == 1 and dense_wire == 2:
                    nodes += sum(byte < 128 for byte in data[begin:finish])
        elif field == 3:
            ways += 1
        elif field == 4:
            relations += 1
    return nodes, ways, relations


def inventory(path: Path) -> dict:
    counts = [0, 0, 0]
    blocks = 0
    kinds = {}
    with path.open("rb") as stream:
        while True:
            offset = stream.tell()
            prefix = stream.read(4)
            if not prefix:
                break
            if len(prefix) != 4:
                raise ValueError(f"Truncated PBF block prefix at byte {offset}")
            header_size = struct.unpack(">I", prefix)[0]
            if not 0 < header_size <= 65536:
                raise ValueError(f"Invalid PBF header size at byte {offset}")
            header = stream.read(header_size)
            if len(header) != header_size:
                raise ValueError("Truncated PBF block header")
            kind = None
            blob_size = None
            for field, wire, a, z in _fields(header):
                if field == 1 and wire == 2:
                    kind = header[a:z].decode("ascii")
                elif field == 3 and wire == 0:
                    blob_size = a
            if kind not in ("OSMHeader", "OSMData") or not isinstance(blob_size, int) or not 0 < blob_size <= 32 * 1024 * 1024:
                raise ValueError(f"Invalid PBF block header at byte {offset}")
            blob = stream.read(blob_size)
            if len(blob) != blob_size:
                raise ValueError("Truncated PBF block")
            raw = None
            raw_size = None
            for field, wire, a, z in _fields(blob):
                if field == 1 and wire == 2:
                    raw = blob[a:z]
                elif field == 2 and wire == 0:
                    raw_size = a
                elif field == 3 and wire == 2:
                    raw = zlib.decompress(blob[a:z])
            if raw is None or (raw_size is not None and len(raw) != raw_size):
                raise ValueError(f"Invalid PBF block payload at byte {offset}")
            kinds[kind] = kinds.get(kind, 0) + 1
            if kind == "OSMData":
                for field, wire, a, z in _fields(raw):
                    if field == 2 and wire == 2:
                        group = _group_counts(raw, a, z)
                        for index in range(3):
                            counts[index] += group[index]
            blocks += 1
    if kinds.get("OSMHeader") != 1 or not kinds.get("OSMData"):
        raise ValueError("Missing or duplicate PBF header/data blocks")
    return {"nodes": counts[0], "ways": counts[1], "relations": counts[2],
            "blocks": blocks, "bytes": path.stat().st_size}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    args = parser.parse_args()
    print(json.dumps(inventory(args.pbf), indent=2))


if __name__ == "__main__":
    main()
