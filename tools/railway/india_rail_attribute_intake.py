"""Read-only, non-spatial candidate intake for the pinned India OSM export.

No geographic coordinates, track geometry, address, boundary or facility data
is queried or emitted. Candidate identities are NOT approved playable stations.
"""
from collections import Counter, defaultdict
from contextlib import closing
from itertools import groupby
import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

COLUMNS = ("id", "railway", "name", "name_en", "name_hi", "name_latin")
SOURCE_ID = re.compile(r"(?:node|way|relation)/[1-9][0-9]{0,18}\Z")
MAX_ROWS = 250_000
MAX_GROUP = 128
MAX_ALIAS = 512
EXPECTED_MEMBER_SHA256 = "17b73dfd513fb2c775924e4631555fa72ad08b5ee04b8f7f22c4b3c64b043a62"
EXPECTED_ROWS = 108_373


def alias_key(value):
    if not isinstance(value, str) or len(value) > MAX_ALIAS:
        return ""
    if any(unicodedata.category(c) in {"Cc", "Cs"} for c in value):
        return ""
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def stable_station_id(source_id):
    if not isinstance(source_id, str) or not SOURCE_ID.fullmatch(source_id):
        raise ValueError("invalid source identity")
    return "osm:" + source_id


class CandidateNameIndex:
    def __init__(self):
        self._aliases = defaultdict(set)
        self._ids = set()

    def add(self, source_id, names):
        sid = stable_station_id(source_id)
        keys = {key for name in names if (key := alias_key(name))}
        if not keys:
            return False
        if sid in self._ids:
            raise ValueError("duplicate candidate identity")
        self._ids.add(sid)
        for key in keys:
            self._aliases[key].add(sid)
        return True

    def find(self, name):
        key = alias_key(name)
        return tuple(sorted(self._aliases.get(key, ()))) if key else ()

    def aggregate(self):
        return {"namedSourceStationCandidates": len(self._ids),
                "normalizedAliasKeys": len(self._aliases),
                "ambiguousAliasKeys": sum(len(ids) > 1 for ids in self._aliases.values())}


def audit_ordered_rows(rows):
    """Attribute-projection dedup only; no geometry or operational claims."""
    counts = Counter()
    index = CandidateNameIndex()
    total = 0
    previous = None
    for source_id, group in groupby(rows, key=lambda r: r[0]):
        n = 0
        first = None
        conflict = False
        for record in group:
            total += 1
            n += 1
            if total > MAX_ROWS or n > MAX_GROUP:
                raise ValueError("input bound exceeded")
            if len(record) != len(COLUMNS):
                raise ValueError("invalid projection shape")
            if first is None:
                first = record
            elif record != first:
                conflict = True
        if source_id is not None and not isinstance(source_id, str):
            raise ValueError("invalid source identity type")
        if source_id is not None:
            if previous is not None and source_id <= previous:
                raise ValueError("source identity ordering violated")
            previous = source_id
        if not isinstance(source_id, str) or not SOURCE_ID.fullmatch(source_id):
            counts["invalid_identity_rows"] += n
            continue
        if conflict:
            counts["conflicting_projection_rows"] += n
            continue
        counts["duplicate_projection_rows"] += n - 1
        railway = first[1]
        if railway == "rail":
            counts["rail_identity_candidates_unreviewed"] += 1
        elif railway == "station":
            named = index.add(source_id, first[2:])
            counts["named_station_candidates_unreviewed" if named else "unnamed_station_candidates_unreviewed"] += 1
        else:
            counts["unsupported_tag"] += 1
    if sum(counts.values()) != total:
        raise AssertionError("row accounting mismatch")
    return {"inputRows": total, "counts": dict(sorted(counts.items())),
            **index.aggregate(), "geometryRead": False, "playableStationsApproved": 0,
            "trackAnchorsVerified": 0, "realGraphBuildAllowed": False,
            "mode": "NON_SPATIAL_CANDIDATE_AUDIT"}


def audit_gpkg(path):
    uri = Path(path).resolve(strict=True).as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as conn:
        conn.execute("PRAGMA query_only=ON")
        conn.execute("PRAGMA trusted_schema=OFF")
        tables = conn.execute("SELECT table_name,data_type,srs_id FROM gpkg_contents").fetchall()
        if tables != [("railways", "features", 4326)]:
            raise ValueError("unexpected GeoPackage layer")
        cols = {r[1] for r in conn.execute("PRAGMA table_info(railways)")}
        if not set(COLUMNS).issubset(cols):
            raise ValueError("missing required attribute columns")
        query = "SELECT " + ",".join(COLUMNS) + " FROM railways ORDER BY id COLLATE BINARY, fid"
        return audit_ordered_rows(conn.execute(query))


def file_sha256(path):
    with Path(path).open("rb") as stream:
        h = hashlib.sha256()
        for part in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(part)
        return h.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gpkg", type=Path, required=True)
    args = parser.parse_args()
    if file_sha256(args.gpkg) != EXPECTED_MEMBER_SHA256:
        raise SystemExit("GeoPackage member identity mismatch")
    result = audit_gpkg(args.gpkg)
    if result["inputRows"] != EXPECTED_ROWS:
        raise SystemExit("GeoPackage feature count mismatch")
    print(json.dumps(result, ensure_ascii=False, sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
