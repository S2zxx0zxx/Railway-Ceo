"""Aggregate, read-only C02 policy screen of actual PBF rail candidates.

This is a first-pass tag audit. It intentionally writes no source identities,
geography, names, tags, or candidate records. A passing result cannot establish
territory, civilian eligibility, reference closure, or MAP-02 acceptance.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys

import osmium

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "verification" / "railway" / "c04-fix-01"))
from c02_rail_prefilter import CivilianRailPrefilter  # noqa: E402
from audit_india_pbf_candidates import candidate_categories  # noqa: E402


def screen_tags(prefilter: CivilianRailPrefilter, kind: str, tags) -> str:
    """Apply the existing deny-first policy without claiming reference approval."""
    tag_dict = (
        {str(k): str(v) for k, v in tags.items()}
        if hasattr(tags, "items")
        else {str(tag.k): str(tag.v) for tag in tags}
    )
    denied = prefilter._check_exclusions(tag_dict)
    if denied:
        return denied
    unrelated = prefilter._unrelated_keys
    if kind == "way" and prefilter._is_track_candidate(tag_dict):
        if any(k in unrelated and k not in ("bridge", "tunnel") for k in tag_dict):
            return "DENY_MIXED_UNRELATED_INFRASTRUCTURE"
        usage = tag_dict.get("usage", "").strip().lower()
        if usage and usage not in prefilter._allowed_track_usage:
            return "DENY_UNAPPROVED_TRACK_USAGE"
        service = tag_dict.get("service", "").strip().lower()
        if service in prefilter._track_cfg["excludedServiceValues"]:
            return "DENY_EXCLUDED_OR_UNCERTAIN_SERVICE"
        if service and service not in ("main", "crossover"):
            return "DENY_UNCERTAIN_SERVICE"
    elif prefilter._is_station_candidate(tag_dict):
        if any(k in unrelated and k != "building" for k in tag_dict):
            return "DENY_MIXED_UNRELATED_INFRASTRUCTURE"
        if prefilter._station_cfg.get("requireNonEmptyName") and not tag_dict.get("name", "").strip():
            return "DENY_MISSING_STATION_NAME"
    elif kind == "relation" and prefilter._is_relation_candidate(tag_dict):
        if any(k in unrelated for k in tag_dict):
            return "DENY_MIXED_UNRELATED_INFRASTRUCTURE"
    return "TAG_SCREEN_ONLY_REFERENCE_AND_TERRITORY_UNVERIFIED"


def audit(path: Path, expected_sha256: str, policy_path: Path) -> dict:
    with path.open("rb") as stream:
        actual_sha = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual_sha != expected_sha256.lower():
        raise ValueError("PBF SHA-256 changed before policy audit")
    with policy_path.open("rb") as stream:
        policy_bytes = stream.read()
    policy_sha = hashlib.sha256(policy_bytes).hexdigest()
    prefilter = CivilianRailPrefilter(json.loads(policy_bytes))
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
    counts: Counter[str] = Counter()
    for obj in processor:
        kind = "node" if isinstance(obj, osmium.osm.Node) else (
            "way" if isinstance(obj, osmium.osm.Way) else "relation"
        )
        categories = candidate_categories(kind, obj.tags)
        for category in categories:
            reason = screen_tags(prefilter, kind, obj.tags)
            counts[f"{category}:{reason}"] += 1
    return {
        "mode": "READ_ONLY_TAG_POLICY_AUDIT",
        "sourceSha256": actual_sha,
        "policySha256": policy_sha,
        "reasonCounts": dict(sorted(counts.items())),
        "sourceIdentitiesOrGeographyWritten": False,
        "referenceClosureVerified": False,
        "territoryVerified": False,
        "civilianEligibilityEstablished": False,
        "map02Accepted": False,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--policy", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(audit(args.pbf, args.sha256, args.policy), indent=2))


if __name__ == "__main__":
    main()
