"""MAP-02 synthetic-only screening contract; no real geographic input or output.

This models the required decisions, not a territorial or legal classifier.
No file reader, CLI, retained coordinates, or production approval switch exists.
"""
from collections import Counter, defaultdict
import re

MAX_ROWS = 10000
ID = re.compile(r"fixture:[a-z0-9_-]{1,64}\Z")
FIELDS = frozenset(("id", "kind", "geometry", "version", "civilian", "territory",
                    "attributes", "access", "provenance", "geometry_valid"))
EVIDENCE = ("civilian", "territory", "attributes", "access", "provenance", "geometry_valid")
GEOMETRY = {"rail": frozenset(("LineString",)),
            "station": frozenset(("Point", "Polygon"))}

def _shape(row):
    if type(row) is not dict or set(row) != FIELDS:
        return False
    return (type(row["id"]) is str and ID.fullmatch(row["id"]) is not None
            and type(row["kind"]) is str and len(row["kind"]) <= 32
            and type(row["geometry"]) is str and len(row["geometry"]) <= 32
            and type(row["version"]) is int and 0 <= row["version"] <= 2**31-1
            and all(row[k] is None or type(row[k]) is bool for k in EVIDENCE))

def _decision(row):
    # All evidence must be explicitly reviewed; generic railway tags are not proof.
    if row["kind"] not in GEOMETRY:
        return "unsupported_kind"
    if row["geometry"] not in GEOMETRY[row["kind"]]:
        return "unsupported_geometry"
    if any(row[k] is False for k in EVIDENCE):
        return "denied_evidence"
    if any(row[k] is not True for k in EVIDENCE):
        return "unknown_evidence"
    return "synthetic_eligible"

def screen_fixture_rows(rows):
    """Return aggregate counts only; conflict quarantine precedes eligibility.
    
    Duplicate count is only counted for identical, well-formed identity groups.
    Every conflicting or malformed sibling with a valid fixture ID quarantines
    the entire group. No coordinates, names, actual source IDs, or reason lists
    can be emitted. This bounded in-memory oracle is not a national ETL.
    """
    if type(rows) not in (list, tuple) or len(rows) > MAX_ROWS:
        raise ValueError("bounded synthetic fixture sequence required")
    groups = defaultdict(list)
    invalid = 0
    for row in rows:
        if (type(row) is dict and type(row.get("id")) is str
                and ID.fullmatch(row["id"])):
            groups[row["id"]].append(row)
        else:
            invalid += 1
    counts = Counter({"malformed": invalid})
    for group in groups.values():
        if not all(_shape(row) for row in group):
            counts["malformed_group"] += len(group)
            continue
        first = group[0]
        if any(row != first for row in group[1:]):
            counts["conflicting_identity"] += len(group)
            continue
        counts["exact_duplicates"] += len(group) - 1
        counts[_decision(first)] += 1
    if sum(counts.values()) != len(rows):
        raise AssertionError("row accounting invariant")
    return {"mode": "SYNTHETIC_ONLY", "inputRows": len(rows),
            "counts": dict(sorted(counts.items())),
            "realDataBuildAllowed": False, "releaseAllowed": False}
