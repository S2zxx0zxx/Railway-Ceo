"""Read-only aggregate audit of actual rail-tagged PBF source objects.

No IDs, coordinates, names, tags or retained geography are written. The native
pyosmium filters keep Python callbacks limited to tagged objects. Candidate
counts do not establish civilian eligibility or a completed MAP-02 extraction.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

import osmium


TRACK_VALUES = frozenset(("rail", "narrow_gauge", "light_rail", "subway"))
STATION_VALUES = frozenset(("station", "halt"))
ROUTE_VALUES = frozenset(("train", "railway", "light_rail", "subway"))


def candidate_categories(kind: str, tags) -> tuple[str, ...]:
    railway = tags.get("railway")
    result = []
    if kind == "way" and railway in TRACK_VALUES:
        result.append("track_way_unreviewed")
    if kind in ("node", "way", "relation") and (
        railway in STATION_VALUES or
        (tags.get("public_transport") == "station" and tags.get("train") == "yes")
    ):
        result.append(f"station_{kind}_unreviewed")
    if kind == "relation" and (
        (tags.get("type") == "route" and tags.get("route") in ROUTE_VALUES) or
        (tags.get("type") == "public_transport" and tags.get("public_transport") == "stop_area" and tags.get("train") == "yes")
    ):
        result.append("rail_relation_unreviewed")
    return tuple(result)


def _sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def audit(path: Path, expected_sha256: str) -> dict:
    if _sha256(path) != expected_sha256:
        raise ValueError("PBF SHA-256 changed before candidate audit")
    processor = osmium.FileProcessor(
        str(path), entities=osmium.osm.NODE | osmium.osm.WAY | osmium.osm.RELATION
    )
    processor.with_filter(
        osmium.filter.KeyFilter("railway", "public_transport")
        .enable_for(osmium.osm.NODE | osmium.osm.WAY)
    )
    processor.with_filter(
        osmium.filter.KeyFilter("type", "railway", "public_transport")
        .enable_for(osmium.osm.RELATION)
    )
    counts = Counter()
    for obj in processor:
        if isinstance(obj, osmium.osm.Node):
            kind = "node"
        elif isinstance(obj, osmium.osm.Way):
            kind = "way"
        elif isinstance(obj, osmium.osm.Relation):
            kind = "relation"
        else:
            raise ValueError("Unexpected PBF object type")
        counts["tagged_objects_examined"] += 1
        counts[f"tagged_{kind}_objects_examined"] += 1
        for category in candidate_categories(kind, obj.tags):
            counts[category] += 1
    return {
        "mode": "READ_ONLY_UNREVIEWED_CANDIDATE_AUDIT",
        "sourceSha256": expected_sha256,
        "counts": dict(sorted(counts.items())),
        "geographicOutputCreated": False,
        "civilianEligibilityEstablished": False,
        "map02Accepted": False,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("--sha256", required=True)
    args = parser.parse_args()
    print(json.dumps(audit(args.pbf, args.sha256), indent=2))


if __name__ == "__main__":
    main()
